// Latent: Develop module. Navigator, presets, snapshots and history on the left; the photo with crop, white balance and targeted tools in the centre.
import {html, useRef, useEffect, useState, useMemo, signal} from './h.js';
import {Icon} from './icons.js';
import {Panel, Slider, Select, Stars, FlagIcon, openMenu, prompt} from './widgets.js';
import {t} from './i18n.js';
import {dev, setLive, commit, goHistory, clearHistory, setSnapshot, applySnapshot, updateSnapshot, deleteSnapshot, renameSnapshot, hoverPreset, hoverSettings,
  applyPresetToCurrent, setPresetAmount, sampleWB, tatStart, tatMove, syncViewMode, presetSettings, applyPresetTo} from './devstate.js';
import {view, viewState} from './devview.js';
import {DevelopView} from './devview.js';
import {byId, activeRow, previewUrl, setRating, setFlag, setLabel, targetIds, prefs, setUi, dialog, api, toast, LABELS, LABEL_KEYS, fmtExif, deviceName, fmtDate, bigMsg, infoOverlay, selectedIds, visible, active} from './store.js';
import {presets, loadPresets} from './presetstore.js';

export const zoomMode = signal('fit');

function Navigator() {
  const row = dev.row.value;
  const vs = viewState.value;
  const z = zoomMode.value;
  const ref = useRef(null);
  const reg = vs.frame?.region || [0, 0, 1, 1];
  const zoomed = reg[2] - reg[0] < 0.999 || reg[3] - reg[1] < 0.999;
  const pan = e => {
    if (!zoomed) return;
    const r = ref.current.getBoundingClientRect();
    view.panTo((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  const setZ = m => {zoomMode.value = m; view.setZoom(m);};
  return html`<${Panel} id="nav" title=${t('Navigator')} side="left">
    <div class="nav" style="padding:0">
      <div class="zooms">${[['fit', t('Fit')], ['fill', t('Fill')], ['1', '1:1'], ['2', '2:1']].map(([m, l]) => html`<button class=${z === m ? 'on' : ''} onClick=${() => setZ(m)}>${l}</button>`)}</div>
      <div class="box" ref=${ref} onPointerDown=${e => {pan(e); ref.current.setPointerCapture(e.pointerId);}} onPointerMove=${e => e.buttons && pan(e)}>
        ${row ? html`<img src=${previewUrl(row, 'p') || ''} draggable="false"/>` : html`<div style="aspect-ratio:1.5"></div>`}
        ${zoomed ? html`<i class="vp" style=${`left:${reg[0] * 100}%;top:${reg[1] * 100}%;width:${(reg[2] - reg[0]) * 100}%;height:${(reg[3] - reg[1]) * 100}%`}></i>` : null}
      </div>
    </div>
  <//>`;
}

export function PresetsPanel({side = 'left', onApply}) {
  const ui = prefs.value.ui || {};
  const groups = useMemo(() => {
    const m = new Map();
    for (const p of presets.value) {if (!m.has(p.group)) m.set(p.group, []); m.get(p.group).push(p);}
    const userFirst = [...m.entries()].sort((a, b) => (a[1][0].builtin ? 1 : 0) - (b[1][0].builtin ? 1 : 0));
    return userFirst;
  }, [presets.value]);
  const open = ui.presetGroups || {};
  const toggle = g => setUi({presetGroups: {...open, [g]: !(open[g] ?? false)}});
  const hoverT = useRef(0);
  const enter = p => {clearTimeout(hoverT.current); hoverT.current = setTimeout(() => hoverPreset(p), 70);};
  const leave = () => {clearTimeout(hoverT.current); hoverT.current = setTimeout(() => hoverPreset(null), 60);};
  const apply = p => {clearTimeout(hoverT.current); hoverPreset(null); (onApply || applyPresetToCurrent)(p);};
  const menu = (e, p) => openMenu(e, [
    {label: t('Apply'), action: () => apply(p)},
    selectedIds.value.length > 1 ? {label: t('Apply to all selected'), action: () => applyPresetTo(selectedIds.value, p)} : null,
    ...(p.user ? ['-',
      {label: t('Update with current settings'), action: async () => {if (!dev.settings.value) return; const keys = Object.keys(p.settings); const s = Object.fromEntries(keys.map(k => [k, dev.settings.value[k]])); await api.invoke('presets:save', {name: p.name, group: p.group, settings: s, replaceId: p.id}); loadPresets(); toast(t('Preset saved'));}},
      {label: t('Rename'), action: async () => {const n = await prompt({title: t('Rename Preset'), label: t('Name'), value: p.name}); if (n) {await api.invoke('presets:save', {name: n, group: p.group, settings: p.settings, replaceId: p.id}); loadPresets();}}},
      {label: t('Delete'), action: async () => {await api.invoke('presets:delete', p.id); loadPresets();}},
    ] : []),
  ]);
  const lp = dev.lastPreset.value;
  return html`<${Panel} id="presets" title=${t('Presets')} side=${side} acts=${html`
      <button class="ib" onClick=${() => {dialog.value = {type: 'newPreset'};}} data-tip=${t('New Preset')}><${Icon} n="plus"/></button>
      <button class="ib" onClick=${e => openMenu(e, [
        {label: t('Import Presets…'), action: importPresetFiles},
        {label: t('Show Preset Folder'), action: () => api.invoke('presets:reveal')},
      ])}><${Icon} n="dots"/></button>`}>
    ${lp && side === 'left' ? html`<div class="amount"><div style="flex:1"><${Slider} label=${t('Amount')} value=${dev.presetAmount.value} min=${0} max=${200} step=${1} def=${100} fmt=${v => v + '%'}
      onInput=${v => setPresetAmount(v)} onCommit=${v => setPresetAmount(v, true)} tip=${t('Amount for this preset') + ': ' + lp.preset.name}/></div></div>` : null}
    <div class="list" onMouseLeave=${leave}>
      ${groups.map(([g, items]) => {
        const isOpen = open[g] ?? !items[0].builtin;
        return html`<div class=${'grp' + (isOpen ? ' open' : '')} onClick=${() => toggle(g)}><span class="tri"><${Icon} n="tri"/></span>${g}<span class="v" style="margin-left:auto;padding-right:6px">${items.length}</span></div>
          ${isOpen ? items.map(p => html`<div class=${'it preset' + (lp?.preset.id === p.id ? ' cur' : '')} onMouseEnter=${() => enter(p)} onClick=${() => apply(p)} onContextMenu=${e => menu(e, p)}><span class="n">${p.name}</span></div>`) : null}`;
      })}
    </div>
  <//>`;
}

export async function importPresetFiles() {
  const files = await api.invoke('dialog:files', {title: t('Import Presets…'), filters: [{name: 'Lightroom presets', extensions: ['xmp', 'lrtemplate']}], dirs: true});
  if (!files?.length) return;
  const r = await api.invoke('presets:import', files);
  await loadPresets();
  toast(`${t('Presets imported')}: ${r.ok}${r.errors.length ? ` (${r.errors.length} ✕)` : ''}`);
}

function SnapshotsPanel() {
  const snaps = dev.snapshots.value;
  const add = async () => {
    const d = new Date();
    const n = await prompt({title: t('New Snapshot'), label: t('Name'), value: d.toLocaleString()});
    if (n) setSnapshot(n);
  };
  return html`<${Panel} id="snapshots" title=${t('Snapshots')} side="left" defOpen=${false} acts=${html`<button class="ib" onClick=${add} data-tip=${t('New Snapshot')}><${Icon} n="plus"/></button>`}>
    <div class="list" onMouseLeave=${() => hoverSettings(null)}>
      ${snaps.length ? snaps.map(sn => html`<div class="it" onMouseEnter=${() => hoverSettings(sn.settings)} onClick=${() => {hoverSettings(null); applySnapshot(sn);}}
        onContextMenu=${e => openMenu(e, [
          {label: t('Update with current settings'), action: () => updateSnapshot(sn)},
          {label: t('Rename'), action: async () => {const n = await prompt({title: t('Rename'), label: t('Name'), value: sn.name}); if (n) renameSnapshot(sn, n);}},
          {label: t('Delete'), action: () => deleteSnapshot(sn)},
        ])}><span class="n">${sn.name}</span></div>`) : html`<div class="it muted" style="pointer-events:none">—</div>`}
    </div>
  <//>`;
}

function histValue(name) {
  const m = name.match(/^(.*?)\s([+−-]?[\d.]+%?°?)$/);
  return m ? [m[1], m[2]] : [name, ''];
}

function HistoryPanel() {
  const h = dev.history.value;
  const pos = dev.histPos.value;
  const items = h.map((e, i) => [e, i]).reverse();
  return html`<${Panel} id="history" title=${t('History')} side="left" acts=${html`<button class="ib" onClick=${clearHistory} data-tip=${t('Clear History')}><${Icon} n="trash"/></button>`}>
    <div class="list" style="max-height:340px;overflow:auto" onMouseLeave=${() => hoverSettings(null)}>
      ${items.map(([e, i]) => {
        const [n, v] = histValue(e.name);
        return html`<div class=${'it hist-it' + (i === pos ? ' cur' : '') + (i > pos ? ' muted' : '')} onMouseEnter=${() => hoverSettings(e.settings)} onClick=${() => {hoverSettings(null); goHistory(i);}}>
          <span class="n">${n}</span><span class="v">${v}</span></div>`;
      })}
    </div>
  <//>`;
}

export function DevelopLeft() {
  return html`<div class="left"><div class="scroll">
    <${Navigator}/>
    <${PresetsPanel}/>
    <${SnapshotsPanel}/>
    <${HistoryPanel}/>
  </div></div>`;
}

const ASPECTS = [['original', 'Original'], ['free', 'Custom'], ['1:1', '1 × 1'], ['4:5', '4 × 5 / 8 × 10'], ['5:7', '5 × 7'], ['2:3', '2 × 3 / 4 × 6'], ['3:4', '3 × 4'], ['16:9', '16 × 9'], ['16:10', '16 × 10'], ['8.5:11', '8.5 × 11']];
function aspectRatio(mode, f) {
  if (mode === 'free') return null;
  if (mode === 'original') return f.W / f.H;
  const [a, b] = mode.split(':').map(Number);
  return a / b;
}

function CropOverlay() {
  const s = dev.settings.value;
  const vs = viewState.value;
  const drag = useRef(null);
  const [line, setLine] = useState(null);
  if (!s || !vs.rect || !view.r?.src) return null;
  const f = view.cropFrame(s);
  const k = vs.rect.w / f.Wv;
  const ox = vs.rect.x, oy = vs.rect.y;
  const [x0, y0, x1, y1] = [f.rect[0] * k + ox, f.rect[1] * k + oy, f.rect[2] * k + ox, f.rect[3] * k + oy];
  const tool = dev.tool.value;
  const lock = dev.cropLock.value;
  const applyRect = (rect, a = f.a) => setLive(view.cropFromRect(s, rect, a, f.W, f.H));
  const down = (e, h) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (tool === 'straighten') {drag.current = {h: 'line', sx: e.clientX, sy: e.clientY}; return;}
    drag.current = {h, sx: e.clientX, sy: e.clientY, rect: [...f.rect], a: f.a, ratio: (f.rect[2] - f.rect[0]) / (f.rect[3] - f.rect[1]), cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, el: e.currentTarget};
  };
  const move = e => {
    const d = drag.current;
    if (!d) return;
    if (d.h === 'line') {const b = e.currentTarget.getBoundingClientRect(); setLine([d.sx - b.left, d.sy - b.top, e.clientX - b.left, e.clientY - b.top]); return;}
    const dx = (e.clientX - d.sx) / k, dy = (e.clientY - d.sy) / k;
    if (d.h === 'rotate') {
      const b = d.el.getBoundingClientRect();
      const a0 = Math.atan2(d.sy - (d.cy + b.top), d.sx - (d.cx + b.left)), a1 = Math.atan2(e.clientY - (d.cy + b.top), e.clientX - (d.cx + b.left));
      let a = d.a + (a1 - a0);
      a = Math.max(-Math.PI / 4, Math.min(Math.PI / 4, a));
      rotateTo(a);
      return;
    }
    let [l, t2, r, b] = d.rect;
    const minS = 24;
    if (d.h === 'move') {l += dx; r += dx; t2 += dy; b += dy;}
    else {
      if (d.h.includes('w')) l = Math.min(r - minS, l + dx);
      if (d.h.includes('e')) r = Math.max(l + minS, r + dx);
      if (d.h.includes('n')) t2 = Math.min(b - minS, t2 + dy);
      if (d.h.includes('s')) b = Math.max(t2 + minS, b + dy);
      const ratio = lock ? (aspectRatio(dev.cropAspect.value, f) ? (d.ratio >= 1) === (aspectRatio(dev.cropAspect.value, f) >= 1) ? aspectRatio(dev.cropAspect.value, f) : 1 / aspectRatio(dev.cropAspect.value, f) : d.ratio) : null;
      if (ratio) {
        let w = r - l, hgt = b - t2;
        if (d.h.length === 2) {if (Math.abs(dx) > Math.abs(dy)) hgt = w / ratio; else w = hgt * ratio;}
        else if (d.h === 'e' || d.h === 'w') hgt = w / ratio;
        else w = hgt * ratio;
        if (d.h.includes('w')) l = r - w; else if (d.h.includes('e')) r = l + w; else {const c = (d.rect[0] + d.rect[2]) / 2; l = c - w / 2; r = c + w / 2;}
        if (d.h.includes('n')) t2 = b - hgt; else if (d.h.includes('s')) b = t2 + hgt; else {const c = (d.rect[1] + d.rect[3]) / 2; t2 = c - hgt / 2; b = c + hgt / 2;}
      }
    }
    let target = [l, t2, r, b];
    if (!DevelopView.insideImage(target, f.a, f.W, f.H, f.Wv, f.Hv)) {
      let lo = 0, hi = 1;
      for (let i = 0; i < 18; i++) {
        const m = (lo + hi) / 2;
        const c = d.rect.map((v, j) => v + (target[j] - v) * m);
        if (DevelopView.insideImage(c, f.a, f.W, f.H, f.Wv, f.Hv)) lo = m; else hi = m;
      }
      target = d.rect.map((v, j) => v + (target[j] - v) * lo);
    }
    applyRect(target);
  };
  const rotateTo = a => {
    const cur = dev.settings.value;
    const tmp = {...cur, CropAngle: a * 180 / Math.PI};
    const nf = view.cropFrame(tmp);
    const fitted = DevelopView.fitRect(nf.rect, a, nf.W, nf.H, nf.Wv, nf.Hv);
    setLive(view.cropFromRect(tmp, fitted, a, nf.W, nf.H));
  };
  const up = e => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.h === 'line') {
      setLine(null);
      const b = e.currentTarget.getBoundingClientRect();
      const ddx = e.clientX - d.sx, ddy = e.clientY - d.sy;
      if (Math.hypot(ddx, ddy) < 10) return;
      let th = Math.atan2(ddy, ddx);
      if (th > Math.PI / 2) th -= Math.PI; if (th < -Math.PI / 2) th += Math.PI;
      if (Math.abs(th) > Math.PI / 4) th = th > 0 ? th - Math.PI / 2 : th + Math.PI / 2;
      rotateTo(Math.max(-Math.PI / 4, Math.min(Math.PI / 4, f.a + th)));
      dev.tool.value = 'crop';
      commit(t('Straighten'));
      return;
    }
    commit(d.h === 'rotate' ? `${t('Angle')} ${(dev.settings.value.CropAngle || 0).toFixed(2)}°` : t('Crop'));
  };
  const W = vs.rect.w + vs.rect.x * 2, H = vs.rect.h + vs.rect.y * 2;
  const ov = dev.cropOverlay.value;
  const gx = [], gy = [];
  const cw = x1 - x0, chh = y1 - y0;
  if (ov === 'thirds') {gx.push(1 / 3, 2 / 3); gy.push(1 / 3, 2 / 3);}
  else if (ov === 'golden') {gx.push(0.382, 0.618); gy.push(0.382, 0.618);}
  else if (ov === 'grid') for (let i = 1; i < 8; i++) {gx.push(i / 8); gy.push(i / 8);}
  const hs = 7;
  const handles = [['nw', x0, y0], ['n', (x0 + x1) / 2, y0], ['ne', x1, y0], ['e', x1, (y0 + y1) / 2], ['se', x1, y1], ['s', (x0 + x1) / 2, y1], ['sw', x0, y1], ['w', x0, (y0 + y1) / 2]];
  const cursors = {nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize'};
  return html`<div class="crop">
    <svg onPointerMove=${move} onPointerUp=${up}>
      <path class="shade" fill-rule="evenodd" d=${`M0 0H${W}V${H}H0Z M${x0} ${y0}V${y1}H${x1}V${y0}Z`}/>
      <rect class="hit" x="0" y="0" width=${W} height=${H} style=${`cursor:${tool === 'straighten' ? 'crosshair' : 'alias'}`} onPointerDown=${e => down(e, 'rotate')}/>
      <rect class="hit" x=${x0} y=${y0} width=${cw} height=${chh} style=${`cursor:${tool === 'straighten' ? 'crosshair' : 'move'}`} onPointerDown=${e => down(e, 'move')}/>
      <rect class="frame" x=${x0} y=${y0} width=${cw} height=${chh}/>
      ${ov === 'diagonal' ? html`<path class="guide" d=${`M${x0} ${y0}L${x1} ${y1}M${x1} ${y0}L${x0} ${y1}`}/>` : null}
      ${gx.map(g => html`<line class="guide" x1=${x0 + cw * g} x2=${x0 + cw * g} y1=${y0} y2=${y1}/>`)}
      ${gy.map(g => html`<line class="guide" y1=${y0 + chh * g} y2=${y0 + chh * g} x1=${x0} x2=${x1}/>`)}
      ${tool !== 'straighten' ? handles.map(([h, hx, hy]) => html`<rect class="handle hit" style=${`fill:#fff;cursor:${cursors[h]}`} x=${hx - hs / 2} y=${hy - hs / 2} width=${hs} height=${hs} onPointerDown=${e => down(e, h)}/>`) : null}
      ${line ? html`<line class="straight" x1=${line[0]} y1=${line[1]} x2=${line[2]} y2=${line[3]}/>` : null}
    </svg>
  </div>`;
}

export function setCropAspect(mode) {
  dev.cropAspect.value = mode;
  const s = dev.settings.value;
  if (!s || !view.r?.src) return;
  const f = view.cropFrame(s);
  const ratio0 = aspectRatio(mode, f);
  if (!ratio0) return;
  const w0 = f.rect[2] - f.rect[0], h0 = f.rect[3] - f.rect[1];
  const ratio = (w0 >= h0) === (ratio0 >= 1) ? ratio0 : 1 / ratio0;
  const cx = (f.rect[0] + f.rect[2]) / 2, cy = (f.rect[1] + f.rect[3]) / 2;
  let w = w0, h = w0 / ratio;
  if (h > h0) {h = h0; w = h * ratio;}
  const big = Math.max(f.Wv, f.Hv);
  const scale = Math.min(f.Wv / w, f.Hv / h);
  let rect = [cx - w * scale / 2, cy - h * scale / 2, cx + w * scale / 2, cy + h * scale / 2];
  rect = DevelopView.fitRect(rect, f.a, f.W, f.H, f.Wv, f.Hv);
  setLive(view.cropFromRect(s, rect, f.a, f.W, f.H));
  commit(t('Crop') + ' ' + mode);
}
export function swapCropOrientation() {
  const s = dev.settings.value;
  if (!s || !view.r?.src) return;
  const f = view.cropFrame(s);
  const cx = (f.rect[0] + f.rect[2]) / 2, cy = (f.rect[1] + f.rect[3]) / 2, w = f.rect[2] - f.rect[0], h = f.rect[3] - f.rect[1];
  let rect = [cx - h / 2, cy - w / 2, cx + h / 2, cy + w / 2];
  rect = DevelopView.fitRect(rect, f.a, f.W, f.H, f.Wv, f.Hv);
  setLive(view.cropFromRect(s, rect, f.a, f.W, f.H));
  commit(t('Crop'));
}
export function resetCrop() {
  commit(t('Reset') + ' ' + t('Crop'), {CropLeft: 0, CropTop: 0, CropRight: 1, CropBottom: 1, CropAngle: 0});
}

function SplitBar() {
  const vs = viewState.value;
  const sp = dev.split.value;
  if (sp == null || !vs.rect) return null;
  const down = e => {
    e.stopPropagation();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const stage = el.parentElement.getBoundingClientRect();
    const mv = ev => {
      const v = Math.max(0.02, Math.min(0.98, (ev.clientX - stage.left - vs.rect.x) / vs.rect.w));
      dev.split.value = v;
      syncViewMode();
    };
    const upf = () => {el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', upf);};
    el.addEventListener('pointermove', mv);
    el.addEventListener('pointerup', upf);
  };
  return html`<div class="splitbar" style=${`left:${vs.rect.x + vs.rect.w * sp}px;top:${vs.rect.y}px;height:${vs.rect.h}px;bottom:auto`} onPointerDown=${down}>
    <span class="b">${t('Before')}</span><span class="a">${t('After')}</span></div>`;
}

function InfoBox({row}) {
  const lvl = infoOverlay.value;
  if (!lvl || !row) return null;
  const s = dev.settings.value;
  const [cw, ch] = view.r?.src && s ? view.r.cropSize(s) : [row.width, row.height];
  return html`<div class="infobox">
    <b>${row.name}${row.copy_name ? ` · ${row.copy_name}` : ''}</b><br/>
    ${lvl === 1 ? html`${fmtDate(row.captured)}<br/>${cw} × ${ch}` : html`${deviceName(row)}${row.lens ? ` · ${row.lens}` : ''}<br/>${fmtExif(row).join('  ')}`}
  </div>`;
}

export function DevelopCenter() {
  const stageRef = useRef(null);
  const row = dev.row.value;
  const vs = viewState.value;
  const tool = dev.tool.value;
  const st = useRef({});
  const [cursor, setCursor] = useState(null);
  const space = prefs.value.displaySpace === 'p3' || (prefs.value.displaySpace === 'auto' && matchMedia('(color-gamut: p3)').matches) ? 'p3' : 'srgb';
  useEffect(() => {
    view.attach(stageRef.current, space);
    const bg = getComputedStyle(document.body).getPropertyValue('--stage').trim();
    const m = bg.match(/^#([0-9a-f]{6})$/i);
    if (m) {const n = parseInt(m[1], 16); const lin = c => c / 255; view.bg = [lin(n >> 16 & 255), lin(n >> 8 & 255), lin(n & 255)];}
    view.request(false);
    return () => view.detach();
  }, [space, document.body.dataset.theme]);
  useEffect(() => {syncViewMode();}, [tool, dev.before.value, dev.split.value, dev.clip.value]);
  const down = e => {
    if (e.button !== 0 || !vs.ready) return;
    const pos = view.toImage(e.clientX, e.clientY);
    if (!pos) return;
    const inside = pos[0] >= 0 && pos[0] <= 1 && pos[1] >= 0 && pos[1] <= 1;
    if (tool === 'wb') {if (inside) {sampleWB(pos[0], pos[1]); dev.tool.value = null;} return;}
    if (tool === 'tat') {
      if (!inside) return;
      const tst = tatStart(pos[0], pos[1]);
      if (!tst) return;
      st.current = {tat: tst, y0: e.clientY};
      stageRef.current.setPointerCapture(e.pointerId);
      return;
    }
    const reg = vs.frame.region;
    const zoomed = reg[2] - reg[0] < 0.999 || reg[3] - reg[1] < 0.999;
    st.current = {x0: e.clientX, y0: e.clientY, lx: e.clientX, ly: e.clientY, moved: false, zoomed, pos};
    stageRef.current.setPointerCapture(e.pointerId);
  };
  const move = e => {
    const c = st.current;
    if (c.tat) {tatMove(c.tat, (c.y0 - e.clientY) * 0.6); return;}
    if (c.x0 == null) return;
    if (Math.hypot(e.clientX - c.x0, e.clientY - c.y0) > 3) c.moved = true;
    if (c.zoomed && c.moved) {view.pan(e.clientX - c.lx, e.clientY - c.ly); c.lx = e.clientX; c.ly = e.clientY;}
  };
  const up = e => {
    const c = st.current;
    st.current = {};
    if (c.tat) {commit(t('Targeted Adjustment')); return;}
    if (c.x0 == null || c.moved) {if (c.moved) view.request(false); return;}
    const b = stageRef.current.getBoundingClientRect();
    const anchor = [e.clientX - b.left, e.clientY - b.top];
    if (c.zoomed) {zoomMode.value = 'fit'; view.setZoom('fit');}
    else {const m = prefs.value.ui?.clickZoom || '1'; zoomMode.value = m; view.setZoom(m, anchor);}
  };
  const reg = vs.frame?.region || [0, 0, 1, 1];
  const zoomed = reg[2] - reg[0] < 0.999 || reg[3] - reg[1] < 0.999;
  const cur = tool === 'wb' || tool === 'tat' ? 'crosshair' : zoomed ? 'grab' : 'zoom-in';
  const prev = row ? previewUrl(row, 'p') : null;
  return html`<div class="center">
    <div class="stage" ref=${stageRef} style=${`cursor:${tool === 'crop' || tool === 'straighten' ? 'default' : cur}`} onPointerDown=${down} onPointerMove=${move} onPointerUp=${up}>
      ${row && !vs.ready && prev ? html`<img class="ph-img" src=${prev} style="inset:6px;width:calc(100% - 12px);height:calc(100% - 12px)"/>` : null}
      ${tool === 'crop' || tool === 'straighten' ? html`<${CropOverlay}/>` : null}
      <${SplitBar}/>
      <${InfoBox} row=${row}/>
      ${dev.before.value && dev.split.value == null ? html`<span class="badge" style="right:12px">${t('Before')}</span>` : null}
      <div class=${'loading' + (vs.loading ? ' on' : '')}>${t('Loading…')}</div>
      ${vs.error ? html`<div class="empty"><h2>${vs.error === 'missing' ? t('Photo is missing') : t('Could not open this photo')}</h2><span>${row?.path}</span><span class="small muted">${vs.error !== 'missing' ? vs.error : ''}</span></div>` : null}
      ${!row ? html`<div class="empty"><h2>${t('Select a photo to develop')}</h2></div>` : null}
      ${tool === 'wb' ? html`<span class="badge" style="left:50%;transform:translateX(-50%);bottom:12px;top:auto">${t('WB Picker hint')}</span>` : null}
      ${tool === 'tat' ? html`<span class="badge" style="left:50%;transform:translateX(-50%);bottom:12px;top:auto">${t('TAT hint')}</span>` : null}
      ${tool === 'straighten' ? html`<span class="badge" style="left:50%;transform:translateX(-50%);bottom:12px;top:auto">${t('Straighten hint')}</span>` : null}
    </div>
    <${DevelopToolbar} row=${row ? byId.value.get(row.id) || row : null}/>
  </div>`;
}

function DevelopToolbar({row}) {
  const tool = dev.tool.value;
  const s = dev.settings.value;
  if ((tool === 'crop' || tool === 'straighten') && s) {
    return html`<div class="toolbar cropbar">
      <span class="lab">${t('Aspect')}</span>
      <${Select} value=${dev.cropAspect.value} options=${ASPECTS.map(([v, l]) => [v, v === 'original' ? t('Original') : v === 'free' ? t('Custom') : l])} onChange=${setCropAspect}/>
      <button class=${'ib' + (dev.cropLock.value ? ' on' : '')} onClick=${() => {dev.cropLock.value = !dev.cropLock.value;}} data-tip=${t('Lock')}><${Icon} n=${dev.cropLock.value ? 'lock' : 'unlock'}/></button>
      <button class="ib" onClick=${swapCropOrientation} data-tip=${t('Swap orientation') + ' (X)'}><${Icon} n="rotR"/></button>
      <span class="lab">${t('Angle')}</span>
      <div style="width:200px"><${Slider} label="" value=${s.CropAngle || 0} min=${-45} max=${45} step=${0.01} def=${0} fmt=${v => (v > 0 ? '+' : '') + v.toFixed(2) + '°'}
        onInput=${v => {const a = v * Math.PI / 180; const tmp = {...dev.settings.value, CropAngle: v}; const nf = view.cropFrame(tmp); const fitted = DevelopView.fitRect(nf.rect, a, nf.W, nf.H, nf.Wv, nf.Hv); setLive(view.cropFromRect(tmp, fitted, a, nf.W, nf.H));}}
        onCommit=${() => commit(t('Angle'))}/></div>
      <button class=${'ib' + (tool === 'straighten' ? ' on' : '')} onClick=${() => {dev.tool.value = tool === 'straighten' ? 'crop' : 'straighten';}} data-tip=${t('Straighten')}><${Icon} n="level"/></button>
      <${Select} value=${dev.cropOverlay.value} options=${[['thirds', t('Thirds')], ['golden', t('Golden ratio')], ['grid', t('Grid overlay')], ['diagonal', t('Diagonal')], ['none', t('None')]]} onChange=${v => {dev.cropOverlay.value = v;}}/>
      <span class="sp"></span>
      <span class="lab muted">${view.r?.src ? view.r.cropSize(s).join(' × ') : ''}</span>
      <button class="btn" onClick=${resetCrop}>${t('Reset')}</button>
      <button class="btn primary" onClick=${() => {dev.tool.value = null;}}>${t('Done')}</button>
    </div>`;
  }
  const z = zoomMode.value;
  return html`<div class="toolbar">
    <button class=${'ib' + (!dev.before.value && dev.split.value == null ? ' on' : '')} onClick=${() => {dev.before.value = false; dev.split.value = null;}} data-tip=${t('Loupe')}><${Icon} n="loupe"/></button>
    <button class=${'ib' + (dev.before.value && dev.split.value == null ? ' on' : '')} onClick=${() => {dev.split.value = null; dev.before.value = !dev.before.value;}} data-tip=${t('Before / After') + ' (\\)'}><${Icon} n="before"/></button>
    <button class=${'ib' + (dev.split.value != null ? ' on' : '')} onClick=${() => {dev.split.value = dev.split.value == null ? 0.5 : null;}} data-tip=${t('Before / After') + ' (Y)'}><${Icon} n="split"/></button>
    <span class="lab">${t('Zoom')}</span>
    <${Select} value=${z} options=${[['fit', t('Fit')], ['fill', t('Fill')], ['0.25', '1:4'], ['0.5', '1:2'], ['1', '1:1'], ['2', '2:1'], ['3', '3:1'], ['4', '4:1']]} onChange=${v => {zoomMode.value = v; view.setZoom(v);}}/>
    <button class=${'ib' + (dev.clip.value ? ' on' : '')} onClick=${() => {dev.clip.value = !dev.clip.value;}} data-tip=${t('Show clipping') + ' (J)'}><${Icon} n="sun"/></button>
    <span class="sp"></span>
    ${row ? html`
      <${FlagIcon} flag=${row.flag} onClick=${() => setFlag([row.id], row.flag === 1 ? 0 : 1)}/>
      <${Stars} value=${row.rating} onSet=${n => setRating([row.id], n)}/>
      <span style="display:flex;gap:3px">${LABEL_KEYS.map(l => html`<i class="lbldot" style=${`background:${LABELS[l]};opacity:${row.label === l ? 1 : 0.3};cursor:default`} onClick=${() => setLabel([row.id], l)} data-tip=${t(l)}></i>`)}</span>` : null}
  </div>`;
}

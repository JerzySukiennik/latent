// Latent: the app shell. Top bar, module layout, keyboard shortcuts, menu actions, tooltips, drag and drop, lights out.
import {html, useEffect, useState, useRef, signal, batch} from './h.js';
import {Icon} from './icons.js';
import {ContextMenu, sliderKey, prompt, rightTab} from './widgets.js';
import {t, lang} from './i18n.js';
import {
  api, cat, info, prefs, setPrefs, setUi, module, libView, source, filterOn, filterBar, filter, selection, active, thumbSize, infoOverlay, panels, lights, fullscreen,
  toasts, progress, dialog, updateState, isMac, mod, images, visible, activeRow, targetIds, selectedIds, selectAll, selectNone, selectFlagged, invertSelection, step, ensureActive,
  selectOnly, setRating, setFlag, setLabel, toggleQuick, removePhotos, refreshRows, toast, flash, LABEL_KEYS, sep, bigMsg, fullSettings,
} from './store.js';
import {dev, undo, redo, rotate, autoTone, autoWB, toggleBW, pasteSettings, pastePrevious, resetAll, setSnapshot, commit} from './devstate.js';
import {view} from './devview.js';
import {DevelopLeft, DevelopCenter, zoomMode, setCropAspect, swapCropOrientation, importPresetFiles} from './develop.js';
import {DevelopRight} from './panels.js';
import {LibraryLeft, LibraryCenter, LibraryRight, Filmstrip, grid, makeVirtualCopy, revealPhoto, syncFolder, modifyMany, flipSettings} from './library.js';
import {Dialogs} from './dialogs.js';
import {exportPhotos} from './exporter.js';
import {enqueue} from './previews.js';

const tip = signal(null);
const dropping = signal(false);
const menuLabels = signal([]);

const ZOOMS = ['fit', '0.25', '0.5', '1', '2', '3', '4'];
function zoomBy(dir) {
  const cur = zoomMode.value === 'fill' ? 'fit' : zoomMode.value;
  const i = Math.max(0, ZOOMS.indexOf(cur));
  const n = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + dir))];
  zoomMode.value = n;
  view.setZoom(n);
}
function zoomToggle() {
  const n = zoomMode.value === 'fit' || zoomMode.value === 'fill' ? (prefs.value.ui?.clickZoom || '1') : 'fit';
  zoomMode.value = n;
  view.setZoom(n);
}

function goModule(m) {
  if (m === 'develop') {
    ensureActive();
    if (active.value == null) {toast(t('Import photos to get started')); return;}
  }
  module.value = m;
}

function setTool(n) {
  if (module.value !== 'develop') goModule('develop');
  if (module.value !== 'develop') return;
  dev.tool.value = dev.tool.value === n ? null : n;
}

const typingIn = el => !!el?.closest?.('input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select, [contenteditable=true]');

export function runAction(a) {
  const ids = targetIds();
  const typing = typingIn(document.activeElement);
  if (a.startsWith('flag:')) return setFlag(ids, +a.slice(5));
  if (a.startsWith('rating:')) return setRating(ids, +a.slice(7));
  if (a.startsWith('label:')) {const l = a.slice(6); return l ? setLabel(ids, l) : setLabel(ids, '').then(() => {});}
  if (a.startsWith('theme:')) return setPrefs({theme: a.slice(6)});
  switch (a) {
    case 'about': dialog.value = {type: 'about'}; break;
    case 'prefs': dialog.value = {type: 'prefs'}; break;
    case 'checkUpdates': api.invoke('update:check', true).then(s => {if (s?.status === 'none') toast(t('You have the latest version'));}).catch(() => toast(t('Could not check for updates'), {err: true})); break;
    case 'import': dialog.value = {type: 'import'}; break;
    case 'export': if (ids.length) dialog.value = {type: 'export'}; break;
    case 'exportPrevious': if (ids.length && prefs.value.lastExport) exportPhotos(ids, prefs.value.lastExport); else if (ids.length) dialog.value = {type: 'export'}; break;
    case 'reveal': revealPhoto(); break;
    case 'importPresets': importPresetFiles(); break;
    case 'openCatalogFolder': api.invoke('shell:reveal', info.value?.catalogFile); break;
    case 'undo': if (typing) document.execCommand('undo'); else if (module.value === 'develop') undo(); break;
    case 'redo': if (typing) document.execCommand('redo'); else if (module.value === 'develop') redo(); break;
    case 'selectAll': if (typing) document.execCommand('selectAll'); else selectAll(); break;
    case 'selectNone': if (!typing) selectNone(); break;
    case 'selectFlagged': selectFlagged(); break;
    case 'invertSelection': invertSelection(); break;
    case 'newCollection': dialog.value = {type: 'collection', props: {kind: 'collection', ids: selectedIds.value}}; break;
    case 'newSmartCollection': dialog.value = {type: 'collection', props: {kind: 'smart'}}; break;
    case 'find': module.value = 'library'; filterBar.value = true; filterOn.value = true; setTimeout(() => document.getElementById('filter-text')?.focus(), 50); break;
    case 'filterBar': if (module.value === 'library') filterBar.value = !filterBar.value; else {dev.split.value = null; dev.before.value = !dev.before.value;} break;
    case 'toggleFilters': filterOn.value = !filterOn.value; flash(filterOn.value ? t('Filters on') : t('Filters off')); break;
    case 'quickCollection': toggleQuick(ids); break;
    case 'syncFolder': {const s = source.value; if (s.type === 'folder') syncFolder(s.path); else {const r = activeRow.value; if (r) syncFolder(r.path.slice(0, r.path.lastIndexOf(sep)));} break;}
    case 'findMissing': api.invoke('catalog:checkMissing').then(async ch => {if (ch.length) await refreshRows(ch); const n = images.value.filter(r => r.missing).length; toast(n ? `${t('Missing Photos')}: ${n}` : t('No missing photos')); if (n) source.value = {type: 'missing'};}); break;
    case 'rebuildPreviews': enqueue(ids.length > 1 ? ids : visible.value.map(r => r.id), {standard: true, front: true}); toast(t('Building standard previews in the background')); break;
    case 'rotateLeft': rotate(-1, ids); break;
    case 'rotateRight': rotate(1, ids); break;
    case 'flipH':
      if (module.value === 'develop' && dev.settings.value) commit('Flip Horizontal', flipSettings(dev.settings.value));
      else modifyMany(ids, cur => flipSettings(cur), 'Flip Horizontal');
      break;
    case 'virtualCopy': makeVirtualCopy(ids); break;
    case 'remove': if (!typing) removePhotos(ids); break;
    case 'trash': if (!typing) removePhotos(ids, true); break;
    case 'autoTone': if (module.value === 'develop') autoTone(); break;
    case 'autoWB': if (module.value === 'develop') autoWB(); break;
    case 'bw': toggleBW(); break;
    case 'copySettings': dialog.value = {type: 'copy', props: {mode: 'copy'}}; break;
    case 'pasteSettings': if (!typing) pasteSettings(ids); break;
    case 'pastePrevious': pastePrevious(); break;
    case 'syncSettings': if (selectedIds.value.length > 1) dialog.value = {type: 'copy', props: {mode: 'sync'}}; break;
    case 'newSnapshot': if (dev.row.value) prompt({title: t('New Snapshot'), label: t('Name'), value: new Date().toLocaleString()}).then(n => n && setSnapshot(n)); break;
    case 'newPreset': if (active.value != null) dialog.value = {type: 'newPreset'}; break;
    case 'crop': setTool('crop'); break;
    case 'wbPicker': setTool('wb'); break;
    case 'reset': if (module.value === 'develop') resetAll(); else modifyMany(ids, (cur, r) => fullSettings(r, {Orientation: cur.Orientation}, null), 'Reset'); break;
    case 'grid': module.value = 'library'; libView.value = 'grid'; break;
    case 'loupe': ensureActive(); module.value = 'library'; libView.value = 'loupe'; break;
    case 'compare': ensureActive(); module.value = 'library'; libView.value = 'compare'; break;
    case 'survey': ensureActive(); module.value = 'library'; libView.value = 'survey'; break;
    case 'develop': goModule('develop'); break;
    case 'library': module.value = 'library'; break;
    case 'before': if (module.value === 'develop') {dev.split.value = null; dev.before.value = !dev.before.value;} break;
    case 'split': if (module.value === 'develop') {dev.before.value = false; dev.split.value = dev.split.value == null ? 0.5 : null;} break;
    case 'clipping': dev.clip.value = !dev.clip.value; break;
    case 'info': infoOverlay.value = (infoOverlay.value + 1) % 3; break;
    case 'zoomIn': if (module.value === 'develop') zoomBy(1); else thumbSize.value = Math.min(420, thumbSize.value + 30); break;
    case 'zoomOut': if (module.value === 'develop') zoomBy(-1); else thumbSize.value = Math.max(110, thumbSize.value - 30); break;
    case 'zoomToggle': if (module.value === 'develop') zoomToggle(); else libView.value = libView.value === 'grid' ? 'loupe' : 'grid'; break;
    case 'lightsOut': lights.value = (lights.value + 1) % 3; break;
    case 'togglePanels': {const p = panels.value; const on = !(p.left && p.right); panels.value = {...p, left: on, right: on}; break;}
    case 'toggleAllPanels': {const p = panels.value; const on = !(p.left && p.right && p.film && p.top); panels.value = {left: on, right: on, film: on, top: on}; break;}
    case 'fullscreen': api.invoke('win:fullscreen'); break;
    case 'shortcuts': dialog.value = {type: 'keys'}; break;
    case 'guide': dialog.value = {type: 'guide'}; break;
    case 'site': api.invoke('shell:site'); break;
  }
}

function afterMark(e) {
  if (e.shiftKey || e.getModifierState?.('CapsLock')) step(1);
}

function onKey(e) {
  if (dialog.value) return;
  if (typingIn(e.target)) return;
  if (sliderKey(e)) {e.preventDefault(); return;}
  if (e.metaKey || e.ctrlKey) return;
  const k = e.key;
  const lower = k.length === 1 ? k.toLowerCase() : k;
  const ids = targetIds();
  const tool = dev.tool.value;
  const inDev = module.value === 'develop';
  const cropping = inDev && (tool === 'crop' || tool === 'straighten');
  const done = () => e.preventDefault();
  if (cropping) {
    if (lower === 'x') {swapCropOrientation(); return done();}
    if (lower === 'o') {const o = ['thirds', 'golden', 'grid', 'diagonal', 'none']; dev.cropOverlay.value = o[(o.indexOf(dev.cropOverlay.value) + 1) % o.length]; return done();}
    if (lower === 'a') {dev.cropLock.value = !dev.cropLock.value; flash(dev.cropLock.value ? t('Aspect locked') : t('Aspect unlocked')); return done();}
    if (k === 'Enter' || k === 'Escape' || lower === 'r') {dev.tool.value = null; return done();}
  }
  if (e.altKey) return;
  if (/^[0-5]$/.test(k) || /^Digit[0-5]$/.test(e.code) && e.shiftKey) {const n = +(k.match(/\d/) ? k : e.code.slice(5)); setRating(ids, n); afterMark(e); return done();}
  if (/^[6-9]$/.test(k) || /^Digit[6-9]$/.test(e.code) && e.shiftKey) {const n = +(k.match(/\d/) ? k : e.code.slice(5)); setLabel(ids, LABEL_KEYS[n - 6]); afterMark(e); return done();}
  switch (lower) {
    case 'p': setFlag(ids, 1); afterMark(e); return done();
    case 'x': setFlag(ids, -1); afterMark(e); return done();
    case 'u': setFlag(ids, 0); afterMark(e); return done();
    case '`': {const r = activeRow.value; if (r) setFlag(ids, r.flag === 1 ? 0 : 1); return done();}
    case 'b': toggleQuick(ids); return done();
    case 'g': runAction('grid'); return done();
    case 'e': runAction('loupe'); return done();
    case 'c': if (!inDev) runAction('compare'); return done();
    case 'n': if (!inDev) runAction('survey'); return done();
    case 'd': runAction('develop'); return done();
    case 'r': runAction('crop'); return done();
    case 'w': runAction('wbPicker'); return done();
    case 't': if (inDev) setTool('tat'); return done();
    case 'v': toggleBW(); return done();
    case '\\': runAction('filterBar'); return done();
    case 'y': runAction('split'); return done();
    case 'j': runAction('clipping'); return done();
    case 'i': runAction('info'); return done();
    case 'l': runAction('lightsOut'); return done();
    case 'f': runAction('fullscreen'); return done();
    case 'z': runAction('zoomToggle'); return done();
    case ' ': runAction('zoomToggle'); return done();
  }
  switch (k) {
    case 'ArrowRight': step(1, e.shiftKey); return done();
    case 'ArrowLeft': step(-1, e.shiftKey); return done();
    case 'ArrowDown': if (!inDev && libView.value === 'grid') {step(grid.cols, e.shiftKey); return done();} return;
    case 'ArrowUp': if (!inDev && libView.value === 'grid') {step(-grid.cols, e.shiftKey); return done();} return;
    case 'Home': {const v = visible.value; if (v.length) selectOnly(v[0].id); return done();}
    case 'End': {const v = visible.value; if (v.length) selectOnly(v[v.length - 1].id); return done();}
    case 'Tab': runAction(e.shiftKey ? 'toggleAllPanels' : 'togglePanels'); return done();
    case 'Enter': if (!inDev && libView.value === 'grid' && active.value != null) libView.value = 'loupe'; return done();
    case 'Escape':
      if (lights.value) {lights.value = 0; return done();}
      if (inDev && tool) {dev.tool.value = null; return done();}
      if (fullscreen.value) {api.invoke('win:fullscreen', false); return done();}
      if (!inDev && libView.value !== 'grid') {libView.value = 'grid'; return done();}
      return;
    case 'Backspace': case 'Delete': if (!inDev) runAction('remove'); return done();
  }
}

function Tip() {
  const tp = tip.value;
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  useEffect(() => {
    if (!tp || !ref.current) {setPos(null); return;}
    const r = ref.current.getBoundingClientRect();
    let x = tp.x - r.width / 2, y = tp.y + 8;
    if (y + r.height > innerHeight - 6) y = tp.top - r.height - 8;
    x = Math.max(6, Math.min(innerWidth - r.width - 6, x));
    setPos([x, y]);
  }, [tp]);
  if (!tp) return null;
  const m = tp.text.match(/^(.*?)\s*\(([^)]{1,12})\)$/);
  return html`<div class="tip" ref=${ref} style=${pos ? `left:${pos[0]}px;top:${pos[1]}px` : 'left:-999px;top:-999px'}>${m ? html`${m[1]}<kbd>${m[2]}</kbd>` : tp.text}</div>`;
}

function useTooltips() {
  useEffect(() => {
    let timer = 0, cur = null;
    const over = e => {
      const el = e.target.closest?.('[data-tip]');
      if (el === cur) return;
      cur = el;
      clearTimeout(timer);
      tip.value = null;
      if (!el) return;
      timer = setTimeout(() => {
        if (!el.isConnected) return;
        const r = el.getBoundingClientRect();
        tip.value = {text: el.dataset.tip, x: r.left + r.width / 2, y: r.bottom, top: r.top};
      }, 650);
    };
    const hide = () => {clearTimeout(timer); tip.value = null; cur = null;};
    document.addEventListener('mouseover', over);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('wheel', hide, {passive: true});
    return () => {document.removeEventListener('mouseover', over); document.removeEventListener('pointerdown', hide, true); document.removeEventListener('wheel', hide);};
  }, []);
}

function useDrop() {
  useEffect(() => {
    let depth = 0;
    const hasFiles = e => e.dataTransfer?.types?.includes('Files');
    const enter = e => {if (!hasFiles(e)) return; depth++; dropping.value = true; e.preventDefault();};
    const leave = e => {if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) dropping.value = false;};
    const over = e => {if (hasFiles(e)) {e.preventDefault(); e.dataTransfer.dropEffect = 'copy';}};
    const drop = e => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      dropping.value = false;
      const paths = [...e.dataTransfer.files].map(f => api.pathForFile(f)).filter(Boolean);
      if (!paths.length) return;
      if (paths.length === 1 && /\.(xmp|lrtemplate)$/i.test(paths[0])) {api.invoke('presets:import', paths).then(r => toast(`${t('Presets imported')}: ${r.ok}`)); return;}
      dialog.value = {type: 'import', props: {sources: paths, mode: 'add'}};
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {window.removeEventListener('dragenter', enter); window.removeEventListener('dragleave', leave); window.removeEventListener('dragover', over); window.removeEventListener('drop', drop);};
  }, []);
}

function Status() {
  const p = [...progress.value.entries()];
  const u = updateState.value;
  return html`<div class="status">
    ${p.slice(0, 2).map(([k, v]) => html`<span class="lbl">${v.label}</span><span class="bar"><i style=${`width:${Math.round((v.value || 0) * 100)}%`}></i></span>`)}
    ${u.status === 'ready' ? html`<button class="upd" onClick=${() => api.invoke('update:install')}>${t('Restart to update')} ${u.version || ''}</button>` : null}
    ${u.status === 'downloading' ? html`<span class="lbl">${t('Downloading update')} ${Math.round((u.progress || 0) * 100)}%</span>` : null}
  </div>`;
}

function TopBar() {
  const m = module.value;
  const theme = prefs.value.theme;
  const labels = menuLabels.value;
  return html`<div class="top">
    ${!isMac && labels.length ? html`<div class="winmenu">${labels.map((l, i) => html`<button onClick=${e => {const r = e.currentTarget.getBoundingClientRect(); api.invoke('menu:popup', i, r.left, r.bottom);}}>${l}</button>`)}</div>` : null}
    <div class="brand">${theme === 'A' ? html`<b>Latent</b> Classic` : 'Latent'}</div>
    <div class="mods">
      <button class=${m === 'library' ? 'on' : ''} onClick=${() => {module.value = 'library';}}>${t('Library')}</button><i>|</i>
      <button class=${m === 'develop' ? 'on' : ''} onClick=${() => goModule('develop')}>${t('Develop')}</button>
    </div>
    <div class="spacer"></div>
    <${Status}/>
    <button class="ib" onClick=${() => {dialog.value = {type: 'import'};}} data-tip=${t('Import…') + (isMac ? ' (⇧⌘I)' : ' (Ctrl+Shift+I)')}><${Icon} n="import"/></button>
    <button class="ib" onClick=${() => runAction('export')} disabled=${!targetIds().length} data-tip=${t('Export…') + (isMac ? ' (⇧⌘E)' : ' (Ctrl+Shift+E)')}><${Icon} n="export"/></button>
    <button class="ib" onClick=${() => {dialog.value = {type: 'prefs'};}} data-tip=${t('Settings')}><${Icon} n="gear"/></button>
  </div>`;
}

function Rail() {
  const m = module.value;
  const tool = dev.tool.value;
  const ib = (icon, tipText, on, act) => html`<button class=${'ib' + (on ? ' on' : '')} onClick=${act} data-tip=${tipText}><${Icon} n=${icon}/></button>`;
  if (m === 'library') return html`<div class="rail">
    ${ib('grid', t('Grid') + ' (G)', libView.value === 'grid', () => runAction('grid'))}
    ${ib('loupe', t('Loupe') + ' (E)', libView.value === 'loupe', () => runAction('loupe'))}
    ${ib('compare', t('Compare') + ' (C)', libView.value === 'compare', () => runAction('compare'))}
    ${ib('survey', t('Survey') + ' (N)', libView.value === 'survey', () => runAction('survey'))}
    <span class="sep"></span>
    ${ib('filter', t('Show Filter Bar') + ' (\\)', filterBar.value, () => {filterBar.value = !filterBar.value;})}
    ${ib('info', t('Cycle Info Overlay') + ' (I)', infoOverlay.value > 0, () => runAction('info'))}
  </div>`;
  return html`<div class="rail">
    ${ib('tone', t('Basic'), rightTab.value === 'edit' && !tool, () => {rightTab.value = 'edit'; dev.tool.value = null;})}
    ${ib('hsl', t('Color'), rightTab.value === 'color' && !tool, () => {rightTab.value = 'color'; dev.tool.value = null;})}
    ${ib('detail', t('Detail'), rightTab.value === 'optics' && !tool, () => {rightTab.value = 'optics'; dev.tool.value = null;})}
    <span class="sep"></span>
    ${ib('crop', t('Crop & Straighten') + ' (R)', tool === 'crop' || tool === 'straighten', () => setTool('crop'))}
    ${ib('picker', t('White Balance Selector') + ' (W)', tool === 'wb', () => setTool('wb'))}
    ${ib('target', t('Targeted Adjustment') + ' (T)', tool === 'tat', () => setTool('tat'))}
    ${ib('before', t('Before / After') + ' (\\)', dev.before.value || dev.split.value != null, () => runAction('before'))}
    <span class="sep"></span>
    ${ib('info', t('Cycle Info Overlay') + ' (I)', infoOverlay.value > 0, () => runAction('info'))}
  </div>`;
}

export function App() {
  useTooltips();
  useDrop();
  useEffect(() => {
    window.addEventListener('keydown', onKey);
    const offMenu = api.on('menu', a => runAction(a));
    const offUpd = api.on('update:state', s => {updateState.value = s || {status: 'idle'};});
    const offFs = api.on('win:fullscreen', v => {fullscreen.value = !!v; document.body.classList.toggle('fullscreen', !!v);});
    api.invoke('update:state').then(s => {if (s) updateState.value = s;}).catch(() => {});
    return () => {window.removeEventListener('keydown', onKey); offMenu(); offUpd(); offFs();};
  }, []);
  useEffect(() => {
    if (!isMac) api.invoke('menu:labels').then(l => {menuLabels.value = l;});
    const cs = getComputedStyle(document.body);
    api.invoke('win:titlebar', {color: cs.getPropertyValue('--top').trim() || '#1e1e1e', symbol: cs.getPropertyValue('--tx').trim() || '#cfcfcf', height: parseInt(cs.getPropertyValue('--th')) || 40});
  }, [prefs.value.lang, prefs.value.theme]);
  const m = module.value;
  const p = panels.value;
  const cls = [p.left ? '' : 'noleft', p.right ? '' : 'noright', p.film ? '' : 'nofilm', p.top ? '' : 'notop', lights.value ? 'lo' : ''].filter(Boolean).join(' ');
  return html`<div id="app" class=${cls}>
    <${TopBar}/>
    ${m === 'develop' ? html`<${DevelopLeft}/><${DevelopCenter}/><${DevelopRight}/>` : html`<${LibraryLeft}/><${LibraryCenter}/><${LibraryRight}/>`}
    <${Rail}/>
    <${Filmstrip}/>
  </div>
  <div class=${'lights' + (lights.value ? ' on' + lights.value : '')}></div>
  ${bigMsg.value ? html`<div class="bigmsg">${bigMsg.value}</div>` : null}
  <div class="toasts">${toasts.value.map(x => html`<div class=${'toast' + (x.err ? ' err' : '')} key=${x.id}>${x.msg}</div>`)}</div>
  ${dropping.value ? html`<div class="drop-hint">${t('Drop to import')}</div>` : null}
  <${ContextMenu}/>
  <${Dialogs}/>
  <${Tip}/>`;
}

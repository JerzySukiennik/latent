// Latent: Develop right-hand panels. Histogram, tools, Basic, Tone Curve, Color Mixer, Color Grading, Detail, Lens, Transform, Effects, Calibration.
import {html, useRef, useEffect, useState} from './h.js';
import {Slider, Panel, Seg, Check, Select, sgn, fmtExposure, rightTab} from './widgets.js';
import {Icon} from './icons.js';
import {t} from './i18n.js';
import {dev, isRawDev, setLive, commit, resetGroup, autoTone, wbPreset, applyPrevious, resetAll, hoverFull} from './devstate.js';
import {hist} from './devview.js';
import {SCHEMA, HUES} from '../engine/develop.js';
import {PROFILE_NAMES} from '../engine/tone.js';
import {CurveEditor, SplitHandles, CURVE_CHANNELS, CURVE_PRESETS} from './curve.js';
import {selectedIds, dialog, prefs, setUi, fmtExif, activeRow, module} from './store.js';

const TEMP_GRAD = 'linear-gradient(90deg,#4a7bd6,#c9c9c9 50%,#e2b23f)';
const TINT_GRAD = 'linear-gradient(90deg,#3fa34d,#c9c9c9 50%,#c24fc9)';
const HUECOL = ['#e0453b', '#ec8a2f', '#e8cf3a', '#4fb14a', '#3fc1c6', '#3a6fe0', '#8a4ee0', '#d04ab5'];

export function S({k, label, s, fmt, grad, map, def, min, max, step, disabled, tip}) {
  const sc = SCHEMA[k];
  const v = s[k] ?? sc.def;
  const d = def ?? sc.def;
  return html`<${Slider} label=${label} value=${v} min=${min ?? sc.min} max=${max ?? sc.max} step=${step ?? sc.step} def=${d} fmt=${fmt} grad=${grad} map=${map} disabled=${disabled} tip=${tip}
    onInput=${x => setLive({[k]: x})} onCommit=${x => commit(`${label} ${k === 'Exposure2012' ? fmtExposure(x) : (sc.min < 0 && x > 0 ? '+' : '') + (Math.round(x * 100) / 100)}`)}/>`;
}

const ZONES = [['Blacks2012', 'Blacks', 0.12], ['Shadows2012', 'Shadows', 0.36], ['Exposure2012', 'Exposure', 0.64], ['Highlights2012', 'Highlights', 0.88], ['Whites2012', 'Whites', 1]];

export function Histogram({data, interactive = false, row}) {
  const ref = useRef(null);
  const [zone, setZone] = useState(null);
  const drag = useRef(null);
  const h = data !== undefined ? data : hist.value;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = devicePixelRatio || 1;
    const W = Math.round(c.clientWidth * dpr), H = Math.round(c.clientHeight * dpr);
    if (c.width !== W || c.height !== H) {c.width = W; c.height = H;}
    const x = c.getContext('2d');
    x.clearRect(0, 0, W, H);
    if (!h) return;
    const chans = [[h.r, 'rgba(235,70,60,.6)'], [h.g, 'rgba(70,200,90,.6)'], [h.b, 'rgba(70,120,240,.65)']];
    let mx = 1;
    for (const [a] of chans) for (let i = 3; i < 253; i++) mx = Math.max(mx, a[i]);
    x.globalCompositeOperation = 'lighter';
    for (const [a, col] of chans) {
      x.beginPath();
      x.moveTo(0, H);
      for (let i = 0; i < 256; i++) x.lineTo(i / 255 * W, H - Math.min(1, Math.sqrt(a[i] / mx)) * H);
      x.lineTo(W, H);
      x.closePath();
      x.fillStyle = col;
      x.fill();
    }
    x.globalCompositeOperation = 'source-over';
    if (zone && interactive) {
      const zi = ZONES.findIndex(z => z[0] === zone);
      const x0 = zi ? ZONES[zi - 1][2] : 0, x1 = ZONES[zi][2];
      x.fillStyle = 'rgba(255,255,255,.07)';
      x.fillRect(x0 * W, 0, (x1 - x0) * W, H);
    }
  });
  const zoneAt = e => {
    const r = ref.current.getBoundingClientRect();
    const f = (e.clientX - r.left) / r.width;
    return ZONES.find(z => f <= z[2])?.[0] || 'Whites2012';
  };
  const down = e => {
    if (!interactive || !dev.settings.value) return;
    const k = zoneAt(e);
    drag.current = {k, x0: e.clientX, v0: dev.settings.value[k] || 0, w: ref.current.clientWidth};
    ref.current.setPointerCapture(e.pointerId);
  };
  const move = e => {
    if (!interactive) return;
    const d = drag.current;
    if (!d) {setZone(zoneAt(e)); return;}
    const dx = (e.clientX - d.x0) / d.w;
    const v = d.k === 'Exposure2012' ? Math.round((d.v0 + dx * 5) * 100) / 100 : Math.round(d.v0 + dx * 200);
    setLive({[d.k]: Math.max(SCHEMA[d.k].min, Math.min(SCHEMA[d.k].max, v))});
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d) {const v = dev.settings.value[d.k]; commit(`${ZONES.find(z => z[0] === d.k)[1]} ${d.k === 'Exposure2012' ? fmtExposure(v) : sgn(v)}`);}
  };
  const clip = dev.clip.value;
  const exif = fmtExif(row);
  return html`<div class="histo-wrap">
    <div class="histo">
      <canvas ref=${ref} onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerLeave=${() => !drag.current && setZone(null)}></canvas>
      <i class=${'clip l' + (h && h.clipLow > 0.0005 ? ' hot' : '') + (clip ? ' forced' : '')} onClick=${() => {dev.clip.value = !clip;}} data-tip=${t('Show clipping') + ' (J)'}></i>
      <i class=${'clip r' + (h && h.clipHigh > 0.0005 ? ' hot' : '') + (clip ? ' forced' : '')} onClick=${() => {dev.clip.value = !clip;}} data-tip=${t('Show clipping') + ' (J)'}></i>
      ${zone && interactive ? html`<span class="zone">${t(ZONES.find(z => z[0] === zone)[1])}</span>` : null}
    </div>
    <div class="exif">${exif.length ? exif.map(e => html`<span>${e}</span>`) : html`<span> </span>`}</div>
  </div>`;
}

export function ToolStrip() {
  const tool = dev.tool.value;
  const set = n => {dev.tool.value = tool === n ? null : n;};
  return html`<div class="tools">
    <button class=${'ib' + (tool === 'crop' ? ' on' : '')} onClick=${() => set('crop')} data-tip=${t('Crop & Straighten') + ' (R)'}><${Icon} n="crop"/></button>
    <button class=${'ib' + (tool === 'wb' ? ' on' : '')} onClick=${() => set('wb')} data-tip=${t('White Balance Selector') + ' (W)'}><${Icon} n="picker"/></button>
    <button class=${'ib' + (tool === 'tat' ? ' on' : '')} onClick=${() => set('tat')} data-tip=${t('Targeted Adjustment') + ' (T)'}><${Icon} n="target"/></button>
    <button class=${'ib' + (dev.before.value || dev.split.value != null ? ' on' : '')} onClick=${() => {dev.split.value = null; dev.before.value = !dev.before.value;}} data-tip=${t('Before / After') + ' (\\)'}><${Icon} n="before"/></button>
  </div>`;
}

function ProfileBrowser({s}) {
  const [open, setOpen] = useState(false);
  const cur = s.CameraProfile || 'Color';
  return html`<div class="row"><span class="k">${t('Profile')}</span>
      <${Select} value=${cur} options=${PROFILE_NAMES.map(p => [p, t(p)])} onChange=${v => commit('Profile: ' + v, {CameraProfile: v, ...(v === 'Monochrome' ? {ConvertToGrayscale: true} : s.CameraProfile === 'Monochrome' ? {ConvertToGrayscale: false} : {})})}/>
      <button class=${'ib' + (open ? ' on' : '')} onClick=${() => setOpen(!open)} data-tip=${t('Profile Browser')}><${Icon} n="profile"/></button>
    </div>
    ${open ? html`<div class="prof-grid" onMouseLeave=${() => hoverFull(null)}>
      ${PROFILE_NAMES.map(p => {
        const patch = {CameraProfile: p, ConvertToGrayscale: p === 'Monochrome' ? true : cur === 'Monochrome' ? false : !!s.ConvertToGrayscale};
        return html`<button class=${p === cur ? 'on' : ''} onMouseEnter=${() => hoverFull({...s, ...patch})} onClick=${() => {hoverFull(null); commit('Profile: ' + p, patch);}}><span>${t(p)}</span></button>`;
      })}
    </div>` : null}`;
}

function resetAct(group, title) {
  return html`<button class="ib" onClick=${e => {e.stopPropagation(); resetGroup(group);}} data-tip=${t('Reset') + ' ' + title}><${Icon} n="undo"/></button>`;
}

export function BasicPanel({s}) {
  const raw = isRawDev.value;
  const bw = !!s.ConvertToGrayscale;
  const wbOpts = raw ? ['As Shot', 'Auto', 'Daylight', 'Cloudy', 'Shade', 'Tungsten', 'Fluorescent', 'Flash', 'Custom'] : ['As Shot', 'Auto', 'Custom'];
  const as = dev.asShot.value;
  return html`<${Panel} id="basic" title=${t('Basic')} tab="edit" acts=${resetAct('basicTone', t('Basic'))}>
    <div class="row"><span class="k">${t('Treatment')}</span><${Seg} options=${[[false, t('Color')], [true, t('Black & White')]]} value=${bw} onChange=${v => commit(v ? 'Black & White' : 'Color', {ConvertToGrayscale: v})}/></div>
    <${ProfileBrowser} s=${s}/>
    <div class="row"><span class="k">${t('WB')}</span><${Select} value=${wbOpts.includes(s.WhiteBalance) ? s.WhiteBalance : 'Custom'} options=${wbOpts.map(o => [o, t(o)])} onChange=${wbPreset}/>
      <button class=${'ib' + (dev.tool.value === 'wb' ? ' on' : '')} onClick=${() => {dev.tool.value = dev.tool.value === 'wb' ? null : 'wb';}} data-tip=${t('White Balance Selector') + ' (W)'}><${Icon} n="picker"/></button></div>
    <div class="slg">
    ${raw ? html`
      <${S} k="Temperature" label=${t('Temp')} s=${s} grad=${TEMP_GRAD} map="mired" def=${as?.temp ?? 5500} fmt=${v => Math.round(v)}/>
      <${S} k="Tint" label=${t('Tint')} s=${s} grad=${TINT_GRAD} def=${as?.tint ?? 0}/>` : html`
      <${S} k="IncrementalTemperature" label=${t('Temp')} s=${s} grad=${TEMP_GRAD}/>
      <${S} k="IncrementalTint" label=${t('Tint')} s=${s} grad=${TINT_GRAD}/>`}
    </div>
    <div class="sub">${t('Tone')}<span class="acts"><button class="btn sm" onClick=${autoTone} data-tip=${t('Auto Tone') + ` (${navigator.platform.includes('Mac') ? '⌘' : 'Ctrl+'}U)`}>${t('Auto')}</button></span></div>
    <div class="slg">
      <${S} k="Exposure2012" label=${t('Exposure')} s=${s} fmt=${fmtExposure}/>
      <${S} k="Contrast2012" label=${t('Contrast')} s=${s}/>
      <${S} k="Highlights2012" label=${t('Highlights')} s=${s}/>
      <${S} k="Shadows2012" label=${t('Shadows')} s=${s}/>
      <${S} k="Whites2012" label=${t('Whites')} s=${s}/>
      <${S} k="Blacks2012" label=${t('Blacks')} s=${s}/>
    </div>
    <div class="sub">${t('Presence')}</div>
    <div class="slg">
      <${S} k="Texture" label=${t('Texture')} s=${s}/>
      <${S} k="Clarity2012" label=${t('Clarity')} s=${s}/>
      <${S} k="Dehaze" label=${t('Dehaze')} s=${s}/>
      <${S} k="Vibrance" label=${t('Vibrance')} s=${s} disabled=${bw}/>
      <${S} k="Saturation" label=${t('Saturation')} s=${s} disabled=${bw}/>
    </div>
  <//>`;
}

export function ToneCurvePanel({s}) {
  const ui = prefs.value.ui || {};
  const mode = ui.curveMode || 'parametric';
  const [ch, setCh] = useState(0);
  const channel = mode === 'parametric' ? 0 : ch;
  const set = p => setLive(p);
  return html`<${Panel} id="curve" title=${t('Tone Curve')} tab="edit" acts=${resetAct('toneCurve', t('Tone Curve'))}>
    <div class="chs">
      <${Seg} options=${[['parametric', t('Parametric')], ['point', t('Point')]]} value=${mode} onChange=${v => setUi({curveMode: v})}/>
      <span class="sp"></span>
      ${mode === 'point' ? CURVE_CHANNELS.map((c, i) => html`<button class=${ch === i ? 'on' : ''} style=${i ? `color:${c[2]}` : ''} onClick=${() => setCh(i)}>${c[1] === 'RGB' ? '●' : c[1]}</button>`) : null}
    </div>
    <${CurveEditor} s=${s} mode=${mode} channel=${channel} onInput=${set} onCommit=${n => commit(n)}/>
    ${mode === 'parametric' ? html`
      <${SplitHandles} s=${s} onInput=${set} onCommit=${n => commit(n)}/>
      <div class="sub">${t('Region')}</div>
      <div class="slg">
      <${S} k="ParametricHighlights" label=${t('Highlights')} s=${s}/>
      <${S} k="ParametricLights" label=${t('Lights')} s=${s}/>
      <${S} k="ParametricDarks" label=${t('Darks')} s=${s}/>
      <${S} k="ParametricShadows" label=${t('Shadows')} s=${s}/>
      </div>` : html`
      <div class="row"><span class="k">${t('Point Curve')}</span><${Select} value="" options=${[['', '—'], ...Object.keys(CURVE_PRESETS).map(k => [k, k])]} onChange=${v => v && commit('Point Curve: ' + v, {ToneCurvePV2012: CURVE_PRESETS[v]})}/></div>`}
  <//>`;
}

export function ColorMixerPanel({s}) {
  const ui = prefs.value.ui || {};
  const bw = !!s.ConvertToGrayscale;
  const mode = ui.hslMode || 'Saturation';
  const [sel, setSel] = useState(0);
  const tat = html`<button class=${'ib' + (dev.tool.value === 'tat' ? ' on' : '')} onClick=${e => {e.stopPropagation(); dev.tatMode.value = bw ? 'bw' : mode === 'Hue' ? 'hue' : mode === 'Luminance' ? 'lum' : 'sat'; dev.tool.value = dev.tool.value === 'tat' ? null : 'tat';}} data-tip=${t('Targeted Adjustment') + ' (T)'}><${Icon} n="target"/></button>`;
  if (bw) {
    return html`<${Panel} id="hsl" title=${t('B&W Mix')} tab="color" acts=${html`${tat}${resetAct('treatment', t('B&W Mix'))}`}>
      <div class="slg">${HUES.map((h, i) => html`<${S} k=${'GrayMixer' + h} label=${t(h)} s=${s} grad=${`linear-gradient(90deg,#111,${HUECOL[i]} 50%,#eee)`}/>`)}</div>
    <//>`;
  }
  const keyOf = m => m === 'Hue' ? 'HueAdjustment' : m === 'Luminance' ? 'LuminanceAdjustment' : 'SaturationAdjustment';
  const gradOf = (m, i) => {
    const c = HUECOL[i], n = HUECOL[(i + 1) % 8], p = HUECOL[(i + 7) % 8];
    return m === 'Hue' ? `linear-gradient(90deg,${p},${c} 50%,${n})` : m === 'Saturation' ? `linear-gradient(90deg,#888,${c})` : `linear-gradient(90deg,#151515,${c} 50%,#f0f0f0)`;
  };
  const group = m => html`<div class="slg">${HUES.map((h, i) => html`<${S} k=${keyOf(m) + h} label=${t(h)} s=${s} grad=${gradOf(m, i)}/>`)}</div>`;
  return html`<${Panel} id="hsl" title=${t('Color Mixer')} tab="color" acts=${html`${tat}${resetAct('hsl', t('Color Mixer'))}`}>
    <div class="row"><${Seg} options=${[['Hue', t('Hue')], ['Saturation', t('Saturation')], ['Luminance', t('Luminance')], ['All', t('All')], ['Color', t('Color')]]} value=${mode} onChange=${v => setUi({hslMode: v})}/></div>
    ${mode === 'All' ? ['Hue', 'Saturation', 'Luminance'].map(m => html`<div class="sub">${t(m)}</div>${group(m)}`)
      : mode === 'Color' ? html`
        <div class="row" style="justify-content:space-between;margin:6px 0 8px">${HUECOL.map((c, i) => html`<button onClick=${() => setSel(i)} style=${`width:18px;height:18px;border-radius:50%;background:${c};box-shadow:${sel === i ? '0 0 0 2px var(--panel),0 0 0 3.5px var(--tx)' : 'none'}`} data-tip=${t(HUES[i])}></button>`)}</div>
        <div class="slg">
        <${S} k=${'HueAdjustment' + HUES[sel]} label=${t('Hue')} s=${s} grad=${gradOf('Hue', sel)}/>
        <${S} k=${'SaturationAdjustment' + HUES[sel]} label=${t('Saturation')} s=${s} grad=${gradOf('Saturation', sel)}/>
        <${S} k=${'LuminanceAdjustment' + HUES[sel]} label=${t('Luminance')} s=${s} grad=${gradOf('Luminance', sel)}/>
        </div>`
      : group(mode)}
  <//>`;
}

function Wheel({label, hueKey, satKey, lumKey, s}) {
  const ref = useRef(null);
  const hue = s[hueKey] || 0, sat = s[satKey] || 0;
  const a = hue * Math.PI / 180;
  const px = 50 + Math.cos(a) * sat / 2, py = 50 - Math.sin(a) * sat / 2;
  const fromEvent = (e, fine) => {
    const r = ref.current.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    let hh = Math.atan2(-y, x) * 180 / Math.PI;
    if (hh < 0) hh += 360;
    const ss = Math.min(100, Math.hypot(x, y) * 200);
    return {[hueKey]: Math.round(hh) % 360, [satKey]: Math.round(ss)};
  };
  const down = e => {
    if (e.detail === 2) {commit(label + ' reset', {[hueKey]: 0, [satKey]: 0}); return;}
    ref.current.setPointerCapture(e.pointerId);
    ref.current._drag = true;
    setLive(fromEvent(e));
  };
  const move = e => {if (ref.current._drag) setLive(fromEvent(e));};
  const up = () => {if (ref.current._drag) {ref.current._drag = false; commit(label);}};
  return html`<div class="wheel">
    <span>${label}</span>
    <div class="w" ref=${ref} onPointerDown=${down} onPointerMove=${move} onPointerUp=${up}><i style=${`left:${px}%;top:${py}%`}></i></div>
    <span class="vals">H ${Math.round(hue)}  S ${Math.round(sat)}</span>
    <div class="lum"><${S} k=${lumKey} label="" s=${s} tip=${t('Luminance')}/></div>
  </div>`;
}

export function ColorGradingPanel({s}) {
  const ui = prefs.value.ui || {};
  const mode = ui.gradeMode || '3way';
  const W = (k, l) => html`<${Wheel} label=${l} hueKey=${`ColorGrade${k}Hue`} satKey=${`ColorGrade${k}Sat`} lumKey=${`ColorGrade${k}Lum`} s=${s}/>`;
  return html`<${Panel} id="grade" title=${t('Color Grading')} tab="color" acts=${resetAct('colorGrading', t('Color Grading'))}>
    <div class="row"><${Seg} options=${[['3way', t('3-Way')], ['Shadow', t('Shadows')], ['Midtone', t('Midtones')], ['Highlight', t('Highlights')], ['Global', t('Global')]]} value=${mode} onChange=${v => setUi({gradeMode: v})}/></div>
    ${mode === '3way' ? html`<div class="wheels">${W('Shadow', t('Shadows'))}${W('Midtone', t('Midtones'))}${W('Highlight', t('Highlights'))}</div>
      <div class="wheels one">${W('Global', t('Global'))}</div>`
      : html`<div class="wheels one">${W(mode, t(mode === 'Shadow' ? 'Shadows' : mode === 'Midtone' ? 'Midtones' : mode === 'Highlight' ? 'Highlights' : 'Global'))}</div>`}
    <div class="slg">
    <${S} k="ColorGradeBlending" label=${t('Blending')} s=${s}/>
    <${S} k="SplitToningBalance" label=${t('Balance')} s=${s}/>
    </div>
  <//>`;
}

export function DetailPanel({s}) {
  return html`<${Panel} id="detail" title=${t('Detail')} tab="optics" acts=${resetAct(['Sharpness', 'SharpenRadius', 'SharpenDetail', 'SharpenEdgeMasking', 'LuminanceSmoothing', 'LuminanceNoiseReductionDetail', 'LuminanceNoiseReductionContrast', 'ColorNoiseReduction', 'ColorNoiseReductionDetail', 'ColorNoiseReductionSmoothness'], t('Detail'))}>
    <div class="sub">${t('Sharpening')}</div>
    <div class="slg">
    <${S} k="Sharpness" label=${t('Amount')} s=${s}/>
    <${S} k="SharpenRadius" label=${t('Radius')} s=${s}/>
    <${S} k="SharpenDetail" label=${t('Detail')} s=${s}/>
    <${S} k="SharpenEdgeMasking" label=${t('Masking')} s=${s}/>
    </div>
    <div class="sub">${t('Noise Reduction')}</div>
    <div class="slg">
    <${S} k="LuminanceSmoothing" label=${t('Luminance')} s=${s}/>
    <${S} k="LuminanceNoiseReductionDetail" label=${t('Detail')} s=${s} disabled=${!s.LuminanceSmoothing}/>
    <${S} k="ColorNoiseReduction" label=${t('Color')} s=${s}/>
    <${S} k="ColorNoiseReductionDetail" label=${t('Detail')} s=${s} disabled=${!s.ColorNoiseReduction}/>
    <${S} k="ColorNoiseReductionSmoothness" label=${t('Smoothness')} s=${s} disabled=${!s.ColorNoiseReduction}/>
    </div>
  <//>`;
}

export function LensPanel({s}) {
  return html`<${Panel} id="lens" title=${t('Lens Corrections')} tab="optics" acts=${resetAct(['LensManualDistortionAmount', 'VignetteAmount', 'VignetteMidpoint'], t('Lens Corrections'))}>
    <div class="sub">${t('Manual')}</div>
    <div class="slg">
    <${S} k="LensManualDistortionAmount" label=${t('Distortion')} s=${s}/>
    <${S} k="VignetteAmount" label=${t('Vignetting')} s=${s}/>
    <${S} k="VignetteMidpoint" label=${t('Midpoint')} s=${s} disabled=${!s.VignetteAmount}/>
    </div>
  <//>`;
}

export function TransformPanel({s}) {
  return html`<${Panel} id="transform" title=${t('Transform')} tab="optics" acts=${resetAct('transform', t('Transform'))}>
    <div class="slg">
    <${S} k="PerspectiveVertical" label=${t('Vertical')} s=${s}/>
    <${S} k="PerspectiveHorizontal" label=${t('Horizontal')} s=${s}/>
    <${S} k="PerspectiveRotate" label=${t('Rotate')} s=${s} fmt=${v => (v > 0 ? '+' : '') + v.toFixed(1) + '°'}/>
    <${S} k="PerspectiveAspect" label=${t('Aspect')} s=${s}/>
    <${S} k="PerspectiveScale" label=${t('Scale')} s=${s} fmt=${v => Math.round(v)}/>
    <${S} k="PerspectiveX" label=${t('X Offset')} s=${s} fmt=${v => (v > 0 ? '+' : '') + v.toFixed(1)}/>
    <${S} k="PerspectiveY" label=${t('Y Offset')} s=${s} fmt=${v => (v > 0 ? '+' : '') + v.toFixed(1)}/>
    </div>
    <div class="row"><${Check} label=${t('Constrain Crop')} checked=${s.CropConstrainToWarp !== false} onChange=${v => commit(t('Constrain Crop'), {CropConstrainToWarp: v})}/></div>
  <//>`;
}

export function EffectsPanel({s}) {
  return html`<${Panel} id="effects" title=${t('Effects')} tab="optics" acts=${resetAct('effects', t('Effects'))}>
    <div class="sub">${t('Post-Crop Vignetting')}</div>
    <div class="slg">
    <${S} k="PostCropVignetteAmount" label=${t('Amount')} s=${s}/>
    <${S} k="PostCropVignetteMidpoint" label=${t('Midpoint')} s=${s} disabled=${!s.PostCropVignetteAmount}/>
    <${S} k="PostCropVignetteRoundness" label=${t('Roundness')} s=${s} disabled=${!s.PostCropVignetteAmount}/>
    <${S} k="PostCropVignetteFeather" label=${t('Feather')} s=${s} disabled=${!s.PostCropVignetteAmount}/>
    <${S} k="PostCropVignetteHighlightContrast" label=${t('Highlights')} s=${s} disabled=${!(s.PostCropVignetteAmount < 0)}/>
    </div>
    <div class="sub">${t('Grain')}</div>
    <div class="slg">
    <${S} k="GrainAmount" label=${t('Amount')} s=${s}/>
    <${S} k="GrainSize" label=${t('Size')} s=${s} disabled=${!s.GrainAmount}/>
    <${S} k="GrainFrequency" label=${t('Roughness')} s=${s} disabled=${!s.GrainAmount}/>
    </div>
  <//>`;
}

export function CalibrationPanel({s}) {
  return html`<${Panel} id="calib" title=${t('Calibration')} tab="color" defOpen=${false} acts=${resetAct('calibration', t('Calibration'))}>
    <div class="slg"><${S} k="ShadowTint" label=${t('Shadows Tint')} s=${s} grad=${TINT_GRAD}/></div>
    <div class="sub">${t('Red Primary')}</div>
    <div class="slg">
    <${S} k="RedHue" label=${t('Hue')} s=${s} grad="linear-gradient(90deg,#e0458a,#e04a3b 50%,#e8a03a)"/>
    <${S} k="RedSaturation" label=${t('Saturation')} s=${s} grad="linear-gradient(90deg,#888,#e04a3b)"/>
    </div>
    <div class="sub">${t('Green Primary')}</div>
    <div class="slg">
    <${S} k="GreenHue" label=${t('Hue')} s=${s} grad="linear-gradient(90deg,#c9d13a,#4fb14a 50%,#3fc1a6)"/>
    <${S} k="GreenSaturation" label=${t('Saturation')} s=${s} grad="linear-gradient(90deg,#888,#4fb14a)"/>
    </div>
    <div class="sub">${t('Blue Primary')}</div>
    <div class="slg">
    <${S} k="BlueHue" label=${t('Hue')} s=${s} grad="linear-gradient(90deg,#3fb8c6,#3a6fe0 50%,#8a4ee0)"/>
    <${S} k="BlueSaturation" label=${t('Saturation')} s=${s} grad="linear-gradient(90deg,#888,#3a6fe0)"/>
    </div>
  <//>`;
}

const TABS = [['edit', 'Basic'], ['color', 'Color'], ['optics', 'Detail']];
export function RightTabs() {
  const cur = rightTab.value;
  const ref = useRef(null);
  const [ind, setInd] = useState(null);
  useEffect(() => {
    const b = ref.current?.querySelector('button.on');
    if (b) setInd({left: b.offsetLeft + b.offsetWidth * 0.2, width: b.offsetWidth * 0.6});
  }, [cur]);
  return html`<div class="tabs" ref=${ref}>${TABS.map(([k, l]) => html`<button class=${cur === k ? 'on' : ''} onClick=${() => {rightTab.value = k;}}>${t(l)}</button>`)}${ind ? html`<i class="ind" style=${`left:${ind.left}px;width:${ind.width}px`}></i>` : null}</div>`;
}

export function DevelopRight() {
  const s = dev.settings.value;
  const row = dev.row.value;
  const multi = selectedIds.value.length > 1;
  return html`<div class="right">
    <${Histogram} interactive=${true} row=${row}/>
    <${ToolStrip}/>
    <${RightTabs}/>
    <div class="scroll">
      ${s ? html`
        <${BasicPanel} s=${s}/>
        <${ToneCurvePanel} s=${s}/>
        <${ColorMixerPanel} s=${s}/>
        <${ColorGradingPanel} s=${s}/>
        <${DetailPanel} s=${s}/>
        <${LensPanel} s=${s}/>
        <${TransformPanel} s=${s}/>
        <${EffectsPanel} s=${s}/>
        <${CalibrationPanel} s=${s}/>` : html`<div class="center-note">${t('Select a photo to develop')}</div>`}
    </div>
    <div class="foot">
      ${multi ? html`
        <button class="btn" onClick=${() => {dialog.value = {type: 'copy', props: {mode: 'sync'}};}}>${t('Sync…')}</button>
        <button class=${'btn' + (dev.autoSync.value ? ' primary' : '')} onClick=${() => {dev.autoSync.value = !dev.autoSync.value;}}>${t('Auto Sync')}</button>` : html`
        <button class="btn" onClick=${applyPrevious} disabled=${!s}>${t('Previous')}</button>
        <button class="btn" onClick=${resetAll} disabled=${!s}>${t('Reset')}</button>`}
    </div>
  </div>`;
}

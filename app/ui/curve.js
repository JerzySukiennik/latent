// Latent: tone curve editor. Point curves per channel and the parametric region curve, drawn over the histogram.
import {html, useRef, useEffect, useState} from './h.js';
import {monotoneCurve, parametricCurve} from '../engine/tone.js';
import {hist} from './devview.js';

const CH = [['ToneCurvePV2012', 'RGB', '#d8d8d8'], ['ToneCurvePV2012Red', 'R', '#ff6a5a'], ['ToneCurvePV2012Green', 'G', '#5fd36a'], ['ToneCurvePV2012Blue', 'B', '#5a8cff']];
const IDENT = [[0, 0], [255, 255]];
export const CURVE_PRESETS = {
  Linear: IDENT,
  'Medium Contrast': [[0, 0], [64, 56], [128, 128], [192, 196], [255, 255]],
  'Strong Contrast': [[0, 0], [64, 48], [128, 128], [192, 208], [255, 255]],
  Matte: [[0, 26], [64, 70], [128, 128], [192, 190], [255, 240]],
};

export function CurveEditor({s, mode, channel, onInput, onCommit}) {
  const ref = useRef(null);
  const st = useRef({drag: -1, moved: false});
  const [hover, setHover] = useState(null);
  const key = CH[channel][0];
  const pts = s[key] || IDENT;
  const h = hist.value;

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = devicePixelRatio || 1;
    const W = c.clientWidth * dpr, H = c.clientHeight * dpr;
    if (c.width !== W || c.height !== H) {c.width = W; c.height = H;}
    const x = c.getContext('2d');
    const css = getComputedStyle(document.body);
    x.clearRect(0, 0, W, H);
    x.fillStyle = css.getPropertyValue('--inbg') || '#222';
    x.fillRect(0, 0, W, H);
    if (h) {
      const arr = channel === 0 ? h.l : channel === 1 ? h.r : channel === 2 ? h.g : h.b;
      let mx = 1;
      for (let i = 2; i < 254; i++) mx = Math.max(mx, arr[i]);
      x.beginPath();
      x.moveTo(0, H);
      for (let i = 0; i < 256; i++) x.lineTo(i / 255 * W, H - Math.min(1, Math.sqrt(arr[i] / mx)) * H * 0.9);
      x.lineTo(W, H);
      x.fillStyle = 'rgba(128,128,128,.22)';
      x.fill();
    }
    x.strokeStyle = 'rgba(128,128,128,.28)';
    x.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      x.beginPath(); x.moveTo(i * W / 4, 0); x.lineTo(i * W / 4, H); x.stroke();
      x.beginPath(); x.moveTo(0, i * H / 4); x.lineTo(W, i * H / 4); x.stroke();
    }
    x.beginPath(); x.moveTo(0, H); x.lineTo(W, 0); x.strokeStyle = 'rgba(128,128,128,.4)'; x.stroke();
    if (mode === 'parametric' && channel === 0) {
      const sp = [s.ParametricShadowSplit ?? 25, s.ParametricMidtoneSplit ?? 50, s.ParametricHighlightSplit ?? 75];
      x.setLineDash([3 * dpr, 3 * dpr]);
      x.strokeStyle = 'rgba(160,160,160,.45)';
      for (const v of sp) {x.beginPath(); x.moveTo(v / 100 * W, 0); x.lineTo(v / 100 * W, H); x.stroke();}
      x.setLineDash([]);
      const par = parametricCurve(s);
      const lo = parametricCurve({ParametricShadows: -100, ParametricDarks: -100, ParametricLights: -100, ParametricHighlights: -100, ParametricShadowSplit: sp[0], ParametricMidtoneSplit: sp[1], ParametricHighlightSplit: sp[2]});
      const hi = parametricCurve({ParametricShadows: 100, ParametricDarks: 100, ParametricLights: 100, ParametricHighlights: 100, ParametricShadowSplit: sp[0], ParametricMidtoneSplit: sp[1], ParametricHighlightSplit: sp[2]});
      x.beginPath();
      for (let i = 0; i <= 128; i++) {const v = i / 128; x.lineTo(v * W, H - hi(v) * H);}
      for (let i = 128; i >= 0; i--) {const v = i / 128; x.lineTo(v * W, H - lo(v) * H);}
      x.fillStyle = 'rgba(160,160,160,.12)';
      x.fill();
      x.beginPath();
      for (let i = 0; i <= 256; i++) {const v = i / 256; const y = par(v); i ? x.lineTo(v * W, H - y * H) : x.moveTo(0, H - y * H);}
      x.strokeStyle = CH[0][2]; x.lineWidth = 1.5 * dpr; x.stroke();
    } else {
      const f = monotoneCurve(pts);
      x.beginPath();
      for (let i = 0; i <= 256; i++) {const v = i / 256; const y = Math.min(1, Math.max(0, f(v))); i ? x.lineTo(v * W, H - y * H) : x.moveTo(0, H - y * H);}
      x.strokeStyle = CH[channel][2]; x.lineWidth = 1.5 * dpr; x.stroke();
      for (let i = 0; i < pts.length; i++) {
        const [px, py] = pts[i];
        x.beginPath(); x.arc(px / 255 * W, H - py / 255 * H, (st.current.drag === i ? 4.5 : 3.5) * dpr, 0, Math.PI * 2);
        x.fillStyle = st.current.drag === i ? '#fff' : CH[channel][2]; x.fill();
        x.strokeStyle = 'rgba(0,0,0,.6)'; x.lineWidth = 1 * dpr; x.stroke();
      }
    }
  });

  const toVal = e => {
    const r = ref.current.getBoundingClientRect();
    return [Math.max(0, Math.min(255, (e.clientX - r.left) / r.width * 255)), Math.max(0, Math.min(255, (1 - (e.clientY - r.top) / r.height) * 255))];
  };
  const down = e => {
    if (mode === 'parametric' && channel === 0) {
      const [vx] = toVal(e);
      const sp = [s.ParametricShadowSplit ?? 25, s.ParametricMidtoneSplit ?? 50, s.ParametricHighlightSplit ?? 75];
      const region = vx / 2.55 < sp[0] ? 'ParametricShadows' : vx / 2.55 < sp[1] ? 'ParametricDarks' : vx / 2.55 < sp[2] ? 'ParametricLights' : 'ParametricHighlights';
      st.current = {param: region, y0: e.clientY, v0: s[region] || 0};
      ref.current.setPointerCapture(e.pointerId);
      return;
    }
    const [vx, vy] = toVal(e);
    const r = ref.current.getBoundingClientRect();
    let idx = pts.findIndex(([px, py]) => Math.hypot((px - vx) / 255 * r.width, (py - vy) / 255 * r.height) < 8);
    let next = pts.map(p => [...p]);
    if (e.detail === 2 && idx > 0 && idx < pts.length - 1) {
      next.splice(idx, 1);
      onInput({[key]: next}); onCommit('Tone Curve');
      return;
    }
    if (idx < 0) {
      next.push([Math.round(vx), Math.round(vy)]);
      next.sort((a, b) => a[0] - b[0]);
      idx = next.findIndex(p => p[0] === Math.round(vx) && p[1] === Math.round(vy));
      onInput({[key]: next});
    }
    st.current = {drag: idx, moved: false, pts: next};
    ref.current.setPointerCapture(e.pointerId);
  };
  const move = e => {
    const [vx, vy] = toVal(e);
    setHover([Math.round(vx), Math.round(vy)]);
    const c = st.current;
    if (c.param) {
      const v = Math.max(-100, Math.min(100, Math.round(c.v0 + (c.y0 - e.clientY) * 0.8)));
      onInput({[c.param]: v});
      c.moved = true;
      return;
    }
    if (c.drag == null || c.drag < 0) return;
    const p = c.pts;
    const i = c.drag;
    const lo = i > 0 ? p[i - 1][0] + 1 : 0, hi = i < p.length - 1 ? p[i + 1][0] - 1 : 255;
    const r = ref.current.getBoundingClientRect();
    const out = (e.clientY < r.top - 24 || e.clientY > r.bottom + 24) && i > 0 && i < p.length - 1;
    c.out = out;
    const np = p.map(q => [...q]);
    if (out) np.splice(i, 1);
    else np[i] = [i === 0 ? Math.min(Math.round(vx), hi) : i === p.length - 1 ? Math.max(Math.round(vx), lo) : Math.max(lo, Math.min(hi, Math.round(vx))), Math.round(vy)];
    c.moved = true;
    c.cur = np;
    onInput({[key]: np});
  };
  const up = e => {
    const c = st.current;
    try {ref.current.releasePointerCapture(e.pointerId);} catch {}
    if (c.param) {if (c.moved) onCommit(c.param.replace('Parametric', ''));}
    else if (c.drag >= 0) onCommit('Tone Curve');
    st.current = {drag: -1};
  };
  return html`<div class="curvebox">
    <canvas ref=${ref} onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerLeave=${() => setHover(null)}></canvas>
    <div class="exif" style="padding:4px 2px 0"><span>${hover ? `In ${hover[0]}` : ''}</span><span>${hover ? `Out ${hover[1]}` : ''}</span></div>
  </div>`;
}

export function SplitHandles({s, onInput, onCommit}) {
  const ref = useRef(null);
  const keys = ['ParametricShadowSplit', 'ParametricMidtoneSplit', 'ParametricHighlightSplit'];
  const vals = [s.ParametricShadowSplit ?? 25, s.ParametricMidtoneSplit ?? 50, s.ParametricHighlightSplit ?? 75];
  const start = (i, e) => {
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const mv = ev => {
      const r = ref.current.getBoundingClientRect();
      let v = Math.round((ev.clientX - r.left) / r.width * 100);
      const lo = i === 0 ? 10 : vals[i - 1] + 5, hi = i === 2 ? 90 : vals[i + 1] - 5;
      v = Math.max(lo, Math.min(hi, v));
      vals[i] = v;
      onInput({[keys[i]]: v});
    };
    const up = () => {el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); onCommit('Tone Curve Split');};
    el.addEventListener('pointermove', mv);
    el.addEventListener('pointerup', up);
  };
  return html`<div class="splits" ref=${ref}>${vals.map((v, i) => html`<i style=${`left:${v}%`} onPointerDown=${e => start(i, e)} onDblClick=${() => {onInput({[keys[i]]: [25, 50, 75][i]}); onCommit('Tone Curve Split');}}></i>`)}</div>`;
}

export const CURVE_CHANNELS = CH;

// Latent: tone curves and camera profiles baked into lookup tables for the GPU.
export const PROFILES = {
  Color: {s: 0.0, sat: 1.0, bands: [0.03, 0.02, 0, 0, 0, 0.03, 0, 0.02]},
  Neutral: {s: -0.14, sat: 0.93, bands: [0, 0, 0, 0, 0, 0, 0, 0]},
  Vivid: {s: 0.16, sat: 1.18, bands: [0.05, 0.04, 0.02, 0.04, 0.04, 0.06, 0.03, 0.04]},
  Landscape: {s: 0.08, sat: 1.05, bands: [0, 0.02, 0.06, 0.14, 0.12, 0.12, 0, 0]},
  Portrait: {s: -0.05, sat: 0.97, bands: [-0.02, -0.06, -0.02, 0, 0, 0.02, 0, 0]},
  Standard: {s: 0.13, sat: 1.06, bands: [0.03, 0.02, 0.01, 0.02, 0.02, 0.04, 0.02, 0.02]},
  Flat: {s: -0.3, sat: 0.85, bands: [0, 0, 0, 0, 0, 0, 0, 0]},
  Monochrome: {s: 0.05, sat: 1.0, bands: [0, 0, 0, 0, 0, 0, 0, 0], gray: true},
};
export const PROFILE_NAMES = Object.keys(PROFILES);

export const RAW_BASELINE_EV = -0.9;

const RAW_CURVE = [[-16, 0], [-12, 0.0015], [-9.9, 0.006], [-7.9, 0.022], [-6.4, 0.056], [-5.4, 0.092], [-4.4, 0.15], [-3.9, 0.2], [-3.4, 0.268],
  [-2.9, 0.358], [-2.4, 0.47], [-1.9, 0.63], [-1.4, 0.8], [-0.9, 0.95], [-0.4, 0.99], [0.6, 1], [4, 1]];

const toS = c => c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
const toL = v => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);

export function baseCurveLUT(name, isRaw = true) {
  const p = PROFILES[name] || PROFILES.Color;
  const out = new Float32Array(1024);
  const spline = isRaw ? monotoneXY(RAW_CURVE) : null;
  for (let i = 0; i < 1024; i++) {
    const l = (i / 1023) * 20 - 16;
    const v = isRaw ? spline(l) : toS(Math.min(1, Math.pow(2, l)));
    out[i] = toL(sCurve(Math.min(Math.max(v, 0), 1), p.s));
  }
  return out;
}
function sCurve(v, s) {
  if (s === 0) return v;
  const t = v + s * v * (1 - v) * (2 * v - 1) * 1.6;
  return Math.min(Math.max(t, 0), 1);
}

export function profileUniform(name) {
  const p = PROFILES[name] || PROFILES.Color;
  return [...p.bands, p.sat, 0, 0, 0, 0, 0, 0, 0];
}

export function monotoneCurve(points) {
  return monotoneXY(points.map(([x, y]) => [x / 255, y / 255]));
}
export function monotoneXY(points) {
  const P = [...points].sort((a, b) => a[0] - b[0]);
  const n = P.length;
  const xs = P.map(p => p[0]), ys = P.map(p => p[1]);
  if (n < 2) return x => x;
  const d = [], m = [];
  for (let i = 0; i < n - 1; i++) d[i] = (ys[i + 1] - ys[i]) / Math.max(xs[i + 1] - xs[i], 1e-6);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {m[i] = m[i + 1] = 0; continue;}
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) {const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i];}
  }
  return x => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

export function parametricCurve(s) {
  const a = [s.ParametricShadows, s.ParametricDarks, s.ParametricLights, s.ParametricHighlights].map(v => (v || 0) / 100);
  if (a.every(v => v === 0)) return x => x;
  const s1 = (s.ParametricShadowSplit ?? 25) / 100, s2 = (s.ParametricMidtoneSplit ?? 50) / 100, s3 = (s.ParametricHighlightSplit ?? 75) / 100;
  const regions = [[0, s1], [s1, s2], [s2, s3], [s3, 1]];
  const bump = (x, lo, hi) => {
    const c = (lo + hi) / 2, w = (hi - lo) / 2 + Math.min(hi - lo, 0.25) * 0.6;
    const t = (x - c) / w;
    return Math.abs(t) >= 1 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * t);
  };
  return x => {
    let y = x;
    for (let i = 0; i < 4; i++) {
      if (!a[i]) continue;
      const [lo, hi] = regions[i];
      const env = x * (1 - x) * 4;
      const e = i === 0 ? Math.min(1, x / Math.max(s1 * 0.5, 0.02)) * (1 - x) : i === 3 ? Math.min(1, (1 - x) / Math.max((1 - s3) * 0.5, 0.02)) * x : env;
      y += a[i] * 0.2 * bump(x, lo, hi) * Math.max(e, 0);
    }
    return Math.min(1, Math.max(0, y));
  };
}

const isIdentity = c => !c || (c.length === 2 && c[0][0] === 0 && c[0][1] === 0 && c[1][0] === 255 && c[1][1] === 255);

export function curvesLUT(s) {
  const out = new Float32Array(1024 * 4);
  const par = parametricCurve(s);
  const pm = isIdentity(s.ToneCurvePV2012) ? x => x : monotoneCurve(s.ToneCurvePV2012);
  const ch = [s.ToneCurvePV2012Red, s.ToneCurvePV2012Green, s.ToneCurvePV2012Blue].map(c => isIdentity(c) ? x => x : monotoneCurve(c));
  for (let i = 0; i < 1024; i++) {
    const x = i / 1023;
    out[i] = Math.min(1, Math.max(0, pm(par(x))));
    for (let k = 0; k < 3; k++) out[(k + 1) * 1024 + i] = Math.min(1, Math.max(0, ch[k](x)));
  }
  return out;
}

export function curveKey(s) {
  return JSON.stringify([s.ToneCurvePV2012, s.ToneCurvePV2012Red, s.ToneCurvePV2012Green, s.ToneCurvePV2012Blue, s.ParametricShadows, s.ParametricDarks, s.ParametricLights, s.ParametricHighlights, s.ParametricShadowSplit, s.ParametricMidtoneSplit, s.ParametricHighlightSplit]);
}

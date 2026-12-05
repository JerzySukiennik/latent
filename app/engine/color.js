// Latent: colour science helpers. Matrices, Planckian locus, white balance <-> camera multipliers.
export const M = {
  mul(a, b) {
    const r = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i][j] += a[i][k] * b[k][j];
    return r;
  },
  vec(m, v) {return [0, 1, 2].map(i => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]);},
  inv(m) {
    const [a, b, c] = m[0], [d, e, f] = m[1], [g, h, i] = m[2];
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const det = a * A + b * B + c * C;
    if (Math.abs(det) < 1e-12) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    return [[A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
            [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
            [C / det, -(a * h - b * g) / det, (a * e - b * d) / det]];
  },
  diag(v) {return [[v[0], 0, 0], [0, v[1], 0], [0, 0, v[2]]];},
  id() {return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];},
  flat(m) {return [m[0][0], m[1][0], m[2][0], m[0][1], m[1][1], m[2][1], m[0][2], m[1][2], m[2][2]];},
};

export const XYZ = {
  srgb: [[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]],
  p3: [[0.4865709, 0.2656677, 0.1982173], [0.2289746, 0.6917385, 0.0792869], [0.0000000, 0.0451134, 1.0439444]],
  rec2020: [[0.6369580, 0.1446169, 0.1688810], [0.2627002, 0.6779981, 0.0593017], [0.0000000, 0.0280727, 1.0609851]],
  adobergb: [[0.5767309, 0.1855540, 0.1881852], [0.2973769, 0.6273491, 0.0752741], [0.0270343, 0.0706872, 0.9911085]],
};
export const toXYZ = s => XYZ[s];
export const fromXYZ = s => M.inv(XYZ[s]);
export const convert = (from, to) => M.mul(fromXYZ(to), toXYZ(from));
export const REC2020_LUMA = [0.2627002, 0.6779981, 0.0593017];

export function planckXY(T) {
  T = Math.min(Math.max(T, 1667), 60000);
  const t = 1e3 / T, t2 = t * t, t3 = t2 * t;
  const x = T <= 4000
    ? -0.2661239 * t3 - 0.2343589 * t2 + 0.8776956 * t + 0.179910
    : -3.0258469 * t3 + 2.1070379 * t2 + 0.2226347 * t + 0.240390;
  const x2 = x * x, x3 = x2 * x;
  const y = T <= 2222
    ? -1.1063814 * x3 - 1.34811020 * x2 + 2.18555832 * x - 0.20219683
    : T <= 4000
      ? -0.9549476 * x3 - 1.37418593 * x2 + 2.09137015 * x - 0.16748867
      : 3.0817580 * x3 - 5.87338670 * x2 + 3.75112997 * x - 0.37001483;
  return [x, y];
}
const xyToUV = ([x, y]) => {const d = -2 * x + 12 * y + 3; return [4 * x / d, 6 * y / d];};
const uvToXY = ([u, v]) => {const d = 2 * u - 8 * v + 4; return [3 * u / d, 2 * v / d];};
const TINT_SCALE = 3000;

function locusFrame(T) {
  const uv = xyToUV(planckXY(T));
  const m = 1e6 / T;
  const uv2 = xyToUV(planckXY(1e6 / (m - 0.5)));
  let tx = uv2[0] - uv[0], ty = uv2[1] - uv[1];
  const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
  let nx = -ty, ny = tx;
  if (ny < 0) {nx = -nx; ny = -ny;}
  return {uv, n: [nx, ny]};
}

export function tempTintToXY(T, tint) {
  const {uv, n} = locusFrame(T);
  const duv = tint / TINT_SCALE;
  return uvToXY([uv[0] + n[0] * duv, uv[1] + n[1] * duv]);
}

export function xyToTempTint(xy) {
  const uv = xyToUV(xy);
  const dist = m => {const p = xyToUV(planckXY(1e6 / m)); return Math.hypot(p[0] - uv[0], p[1] - uv[1]);};
  let a = 1e6 / 50000, b = 1e6 / 1700;
  const g = (Math.sqrt(5) - 1) / 2;
  let c = b - g * (b - a), d = a + g * (b - a);
  for (let i = 0; i < 80; i++) {
    if (dist(c) < dist(d)) b = d; else a = c;
    c = b - g * (b - a); d = a + g * (b - a);
  }
  const T = 1e6 / ((a + b) / 2);
  const {uv: p, n} = locusFrame(T);
  const duv = (uv[0] - p[0]) * n[0] + (uv[1] - p[1]) * n[1];
  return {temp: Math.round(T), tint: Math.round(duv * TINT_SCALE)};
}

export const xyToXYZ = ([x, y]) => [x / y, 1, (1 - x - y) / y];
export const XYZtoxy = ([X, Y, Z]) => {const s = X + Y + Z || 1; return [X / s, Y / s];};

export class CameraColor {
  constructor(meta) {
    this.ok = false;
    const cx = meta?.cam_xyz, rc = meta?.rgb_cam;
    if (cx && cx.length >= 3 && cx.slice(0, 3).some(r => r.some(v => Math.abs(v) > 1e-6))) {
      this.camXyz = cx.slice(0, 3).map(r => r.slice(0, 3));
      this.ok = true;
    }
    if (rc && rc.length >= 3 && rc.some(r => r.some(v => Math.abs(v) > 1e-6))) this.rgbCam = rc.slice(0, 3).map(r => r.slice(0, 3));
    else if (this.ok) {
      const camRgb = M.mul(this.camXyz, XYZ.srgb);
      for (const row of camRgb) {const s = row[0] + row[1] + row[2]; for (let j = 0; j < 3; j++) row[j] /= s || 1;}
      this.rgbCam = M.inv(camRgb);
    } else this.rgbCam = M.id();
    const used = (meta?.mul_used || [1, 1, 1]).slice(0, 3);
    const g = used[1] || 1;
    this.mulUsed = used.map(v => v / g);
    this.camToRec2020 = M.mul(convert('srgb', 'rec2020'), this.rgbCam);
  }
  neutralForXY(xy) {
    if (!this.ok) {
      const rgb = M.vec(fromXYZ('srgb'), xyToXYZ(xy));
      return rgb.map(v => v / rgb[1]);
    }
    const cam = M.vec(this.camXyz, xyToXYZ(xy));
    return cam.map(v => v / cam[1]);
  }
  mulFor(temp, tint) {
    const n = this.neutralForXY(tempTintToXY(temp, tint));
    const m = n.map(v => 1 / Math.max(v, 1e-6));
    return m.map(v => v / m[1]);
  }
  tempTintForMul(mul) {
    const neutral = mul.slice(0, 3).map(v => 1 / Math.max(v, 1e-9));
    let XYZv;
    if (this.ok) XYZv = M.vec(M.inv(this.camXyz), neutral);
    else XYZv = M.vec(XYZ.srgb, neutral);
    return xyToTempTint(XYZtoxy(XYZv));
  }
  asShot() {return this.tempTintForMul(this.mulUsed);}
  relativeGains(temp, tint) {
    const m = this.mulFor(temp, tint);
    return [m[0] / this.mulUsed[0], 1, m[2] / this.mulUsed[2]];
  }
}

export function incrementalGains(incTemp, incTint) {
  const base = 6500;
  const mired = 1e6 / base - incTemp * 0.9;
  const T = 1e6 / Math.max(mired, 20);
  const toRGB = xy => {const v = M.vec(fromXYZ('srgb'), xyToXYZ(xy)); return v.map(x => x / v[1]);};
  const n0 = toRGB(tempTintToXY(base, 0)), n1 = toRGB(tempTintToXY(T, incTint));
  const g = n0.map((v, i) => v / n1[i]);
  return g.map(v => v / g[1]);
}

export const WB_PRESETS = {Daylight: [5500, 10], Cloudy: [6500, 10], Shade: [7500, 10], Tungsten: [2850, 0], Fluorescent: [3800, 21], Flash: [5500, 0]};

export function hsvToRgb(h, s, v) {
  const f = n => {const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));};
  return [f(5), f(3), f(1)];
}

const srgbToLin = c => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
export function oklabFromLinearSrgb([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}
export function gradeVector(hueDeg, sat) {
  const rgb = hsvToRgb(hueDeg % 360, 1, 1).map(srgbToLin);
  const [, a, b] = oklabFromLinearSrgb(rgb);
  const l = Math.hypot(a, b) || 1;
  return [a / l * sat, b / l * sat];
}

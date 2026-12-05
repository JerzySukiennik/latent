// Latent: geometry of a develop. Orientation, perspective transform, lens distortion and the rotated crop.
import {M} from './color.js';

export const ORIENT_ROT = {1: 0, 6: 90, 3: 180, 8: 270};
export function orientOf(s) {return s.Orientation && s.Orientation > 0 ? s.Orientation : 1;}
export function rotateOrientation(o, dir) {
  const flipped = [2, 4, 5, 7].includes(o);
  if (flipped) o = ({2: 1, 4: 3, 5: 6, 7: 8})[o];
  const order = [1, 6, 3, 8];
  const i = order.indexOf(o);
  return order[(i + (dir > 0 ? 1 : 3)) % 4];
}

export function orientedSize(src, s) {
  const o = orientOf(s);
  return o >= 5 ? [src.height, src.width] : [src.width, src.height];
}

function rotX(a) {const c = Math.cos(a), s = Math.sin(a); return [[1, 0, 0], [0, c, -s], [0, s, c]];}
function rotY(a) {const c = Math.cos(a), s = Math.sin(a); return [[c, 0, s], [0, 1, 0], [-s, 0, c]];}

export function homography(s, aspect) {
  const v = (s.PerspectiveVertical || 0) / 100, h = (s.PerspectiveHorizontal || 0) / 100;
  const rot = (s.PerspectiveRotate || 0) * Math.PI / 180;
  const asp = (s.PerspectiveAspect || 0) / 100, sc = (s.PerspectiveScale ?? 100) / 100;
  const tx = (s.PerspectiveX || 0) / 100 * 0.5 * aspect, ty = (s.PerspectiveY || 0) / 100 * 0.5;
  const f = 1.25;
  const K = [[f, 0, 0], [0, f, 0], [0, 0, 1]], Ki = M.inv(K);
  let H = M.mul(K, M.mul(M.mul(rotX(-v * 0.42), rotY(h * 0.42)), Ki));
  const c = Math.cos(rot), sn = Math.sin(rot);
  H = M.mul([[c, -sn, 0], [sn, c, 0], [0, 0, 1]], H);
  const ax = Math.pow(2, asp * 0.35), ay = Math.pow(2, -asp * 0.35);
  H = M.mul([[ax * sc, 0, tx], [0, ay * sc, ty], [0, 0, 1]], H);
  return H;
}

export function distortionCoeffs(s, lensProfile) {
  let k1 = 0, k2 = 0, k3 = 0;
  if (s.LensProfileEnable && lensProfile?.dist) {
    const sc = (s.LensProfileDistortionScale ?? 100) / 100;
    k1 += lensProfile.dist[0] * sc; k2 += lensProfile.dist[1] * sc; k3 += (lensProfile.dist[2] || 0) * sc;
  }
  k1 += -(s.LensManualDistortionAmount || 0) / 100 * 0.22;
  return [k1, k2, k3];
}

export function vignetteCoeffs(s, lensProfile) {
  let v = [0, 0, 0];
  if (s.LensProfileEnable && lensProfile?.vig) {
    const sc = (s.LensProfileVignettingScale ?? 100) / 100;
    v = lensProfile.vig.map(x => x * sc);
  }
  return [...v, (s.VignetteAmount || 0) / 100];
}

export function caScales(s, lensProfile) {
  if (s.AutoLateralCA && lensProfile?.tca) return lensProfile.tca;
  return [1, 1];
}

export function geometry(src, s, lensProfile = null) {
  const [W, H] = orientedSize(src, s);
  const aspect = W / H;
  const L = s.CropLeft ?? 0, T = s.CropTop ?? 0, R = s.CropRight ?? 1, B = s.CropBottom ?? 1;
  let cx = ((L + R) / 2 - 0.5) * W, cy = ((T + B) / 2 - 0.5) * H;
  let cw = Math.max(8, (R - L) * W), ch = Math.max(8, (B - T) * H);
  const angle = (s.CropAngle || 0) * Math.PI / 180;
  const Hm = homography(s, aspect);
  const Hinv = M.inv(Hm);
  const dist = distortionCoeffs(s, lensProfile);
  const g = {W, H, aspect, cx, cy, cw, ch, angle, Hm, Hinv, dist, vig: vignetteCoeffs(s, lensProfile), ca: caScales(s, lensProfile), orient: orientOf(s)};
  if (s.CropConstrainToWarp !== false) {
    const f = fitScale(g);
    if (f < 1) {g.cw *= f; g.ch *= f;}
  }
  return g;
}

export function toSource(g, rx, ry) {
  const lx = (rx - 0.5) * g.cw, ly = (ry - 0.5) * g.ch;
  const c = Math.cos(g.angle), s = Math.sin(g.angle);
  const qx = g.cx + c * lx - s * ly, qy = g.cy + s * lx + c * ly;
  const v = M.vec(g.Hinv, [qx / g.H, qy / g.H, 1]);
  const ux = v[0] / v[2] * g.H, uy = v[1] / v[2] * g.H;
  const hd2 = 0.25 * (g.W * g.W + g.H * g.H);
  const r2 = (ux * ux + uy * uy) / hd2;
  const k = 1 + g.dist[0] * r2 + g.dist[1] * r2 * r2 + g.dist[2] * r2 * r2 * r2;
  return [ux * k, uy * k];
}

function insideAt(g, f) {
  const save = [g.cw, g.ch];
  g.cw = save[0] * f; g.ch = save[1] * f;
  let ok = true;
  for (let i = 0; i <= 8 && ok; i++) {
    const t = i / 8;
    for (const [x, y] of [[t, 0], [t, 1], [0, t], [1, t]]) {
      const [sx, sy] = toSource(g, x, y);
      if (Math.abs(sx) > g.W / 2 + 0.5 || Math.abs(sy) > g.H / 2 + 0.5) {ok = false; break;}
    }
  }
  g.cw = save[0]; g.ch = save[1];
  return ok;
}
function fitScale(g) {
  if (insideAt(g, 1)) return 1;
  let lo = 0.05, hi = 1;
  for (let i = 0; i < 24; i++) {const m = (lo + hi) / 2; if (insideAt(g, m)) lo = m; else hi = m;}
  return lo;
}

export function cropPixelSize(g) {return [Math.round(g.cw), Math.round(g.ch)];}

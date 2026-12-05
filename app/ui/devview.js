// Latent: the Develop canvas. Decodes and caches sources, fits or zooms the photo, renders interactively at reduced resolution and settles at full quality.
import {signal} from './h.js';
import {Renderer} from '../engine/renderer.js';
import {decodeFile} from '../engine/decode.js';
import {geometry} from '../engine/geometry.js';
import {fileUrl, isRawRow} from './store.js';

export const viewState = signal({w: 0, h: 0, rect: null, frame: null, loading: false, error: null, ready: false, zoomScale: 1});
export const hist = signal(null);

const decodeCache = new Map();
const pending = new Map();
const CACHE_MAX = 2;

async function fetchBytes(path) {
  const r = await fetch(fileUrl(path));
  if (!r.ok) throw new Error(r.status === 404 ? 'missing' : 'HTTP ' + r.status);
  return r.arrayBuffer();
}

export async function decodeRow(row, {half = false} = {}) {
  const key = row.path + (half ? '#h' : '');
  if (decodeCache.has(key)) {const v = decodeCache.get(key); decodeCache.delete(key); decodeCache.set(key, v); return v;}
  if (pending.has(key)) return pending.get(key);
  const p = (async () => {
    const bytes = await fetchBytes(row.path);
    const src = await decodeFile(bytes, row.name, {half});
    if (src.kind === 'raw' || src.kind === 'rgb16') {
      decodeCache.set(key, src);
      while (decodeCache.size > CACHE_MAX) decodeCache.delete(decodeCache.keys().next().value);
    }
    return src;
  })();
  pending.set(key, p);
  try {return await p;} finally {pending.delete(key);}
}
export function dropDecoded(path) {decodeCache.delete(path); decodeCache.delete(path + '#h');}

function rotate(x, y, a) {const c = Math.cos(a), s = Math.sin(a); return [c * x - s * y, s * x + c * y];}

export class DevelopView {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'view';
    this.r = null;
    this.row = null;
    this.loadedPath = null;
    this.loadToken = 0;
    this.settings = null;
    this.mode = {};
    this.zoom = {mode: 'fit', cx: 0.5, cy: 0.5};
    this.raf = 0;
    this.settleT = 0;
    this.interactive = false;
    this.lastCost = 16;
    this.bg = [0.29, 0.29, 0.29];
    this.onRendered = null;
    this.stage = null;
  }

  ensureRenderer(space) {
    if (this.r && this.space === space) return;
    if (this.r) {this.canvas.remove(); const c = document.createElement('canvas'); c.className = 'view'; this.canvas = c; if (this.stage) this.stage.prepend(c);}
    this.space = space;
    this.r = new Renderer(this.canvas, {displaySpace: space});
  }

  attach(stage, space) {
    this.stage = stage;
    this.ensureRenderer(space);
    if (!this.canvas.isConnected) stage.prepend(this.canvas);
    this.ro?.disconnect();
    this.ro = new ResizeObserver(() => this.request(false));
    this.ro.observe(stage);
  }
  detach() {this.ro?.disconnect(); this.ro = null;}

  async load(row, onReady) {
    const token = ++this.loadToken;
    this.row = row;
    if (this.loadedPath === row.path && this.r?.src) {
      viewState.value = {...viewState.value, loading: false, error: null, ready: true};
      onReady?.(this.r.src);
      this.request(false);
      return;
    }
    viewState.value = {...viewState.value, loading: true, error: null, ready: false};
    try {
      const src = await decodeRow(row);
      if (token !== this.loadToken) return;
      const keep = src.kind === 'raw' || src.kind === 'rgb16';
      this.r.setSource(src);
      if (!keep) dropDecoded(row.path);
      this.loadedPath = row.path;
      viewState.value = {...viewState.value, loading: false, error: null, ready: true};
      onReady?.(this.r.src);
      this.request(false);
    } catch (e) {
      if (token !== this.loadToken) return;
      console.error(e);
      viewState.value = {...viewState.value, loading: false, error: String(e.message || e), ready: false};
    }
  }

  prefetch(row) {
    if (!row || !isRawRow(row) || decodeCache.has(row.path) || pending.has(row.path)) return;
    const idle = window.requestIdleCallback || (f => setTimeout(f, 300));
    idle(() => decodeRow(row).catch(() => {}), {timeout: 3000});
  }

  set(settings, {interactive = false} = {}) {
    this.settings = settings;
    this.request(interactive);
  }
  setMode(mode) {this.mode = {...this.mode, ...mode}; this.request(false);}

  request(interactive = false) {
    this.interactive = interactive || this.interactive;
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      const inter = this.interactive;
      this.interactive = false;
      this.draw(inter);
      clearTimeout(this.settleT);
      if (inter) this.settleT = setTimeout(() => this.draw(false), 140);
    });
  }

  viewSettings() {
    const s = this.mode.hover || this.settings;
    if (!s) return null;
    if (!this.mode.crop) return s;
    const src = this.r.src;
    const o = s.Orientation && s.Orientation > 0 ? s.Orientation : 1;
    const [W, H] = o >= 5 ? [src.height, src.width] : [src.width, src.height];
    const a = (s.CropAngle || 0) * Math.PI / 180;
    const Wv = W * Math.abs(Math.cos(a)) + H * Math.abs(Math.sin(a)), Hv = W * Math.abs(Math.sin(a)) + H * Math.abs(Math.cos(a));
    return {...s, CropLeft: 0.5 - Wv / W / 2, CropRight: 0.5 + Wv / W / 2, CropTop: 0.5 - Hv / H / 2, CropBottom: 0.5 + Hv / H / 2, CropConstrainToWarp: false, PostCropVignetteAmount: 0};
  }

  layoutFor(vs) {
    const stage = this.stage;
    const sw = stage.clientWidth, sh = stage.clientHeight;
    const g = geometry(this.r.src, vs, this.r.lens);
    const cw = g.cw, ch = g.ch;
    const pad = this.mode.crop ? 28 : 6;
    const fit = Math.min((sw - pad * 2) / cw, (sh - pad * 2) / ch);
    const fill = Math.max(sw / cw, sh / ch);
    const z = this.zoom;
    let scale = z.mode === 'fit' || this.mode.crop ? fit : z.mode === 'fill' ? fill : Number(z.mode) || 1;
    if (z.mode !== 'fit' && !this.mode.crop && scale <= fit) scale = fit;
    const iw = cw * scale, ih = ch * scale;
    let x, y, w, h, region;
    if (iw <= sw && ih <= sh) {
      w = iw; h = ih; x = (sw - w) / 2; y = (sh - h) / 2; region = [0, 0, 1, 1];
    } else {
      w = Math.min(iw, sw); h = Math.min(ih, sh);
      x = (sw - w) / 2; y = (sh - h) / 2;
      const hw = w / iw / 2, hh = h / ih / 2;
      z.cx = Math.min(1 - hw, Math.max(hw, z.cx)); z.cy = Math.min(1 - hh, Math.max(hh, z.cy));
      region = [z.cx - hw, z.cy - hh, z.cx + hw, z.cy + hh];
    }
    return {x, y, w, h, region, scale, fit, g, cw, ch, sw, sh};
  }

  draw(interactive) {
    if (!this.r?.src || !this.stage) return;
    const vs = this.viewSettings();
    if (!vs) return;
    const L = this.layoutFor(vs);
    const dpr = window.devicePixelRatio || 1;
    const bw = Math.max(16, Math.round(L.w * dpr)), bh = Math.max(16, Math.round(L.h * dpr));
    const c = this.canvas;
    if (c.width !== bw || c.height !== bh) {c.width = bw; c.height = bh;}
    c.style.left = L.x + 'px'; c.style.top = L.y + 'px'; c.style.width = L.w + 'px'; c.style.height = L.h + 'px';
    const px = bw * bh;
    let quality = 1;
    if (interactive) {
      const budget = 22;
      const est = this.lastCost * (1 / (this.lastQ || 1)) ** 2;
      if (est > budget) quality = Math.max(0.35, Math.min(1, Math.sqrt(budget / est)));
      if (px > 2.2e6) quality = Math.min(quality, Math.sqrt(1.4e6 / px));
    }
    const t0 = performance.now();
    const before = this.mode.before && this.mode.beforeSettings ? this.mode.beforeSettings : null;
    try {
      this.r.render(vs, {region: L.region, ow: bw, oh: bh, clip: !!this.mode.clip, before: before ? {...before, Orientation: vs.Orientation, CropLeft: vs.CropLeft, CropTop: vs.CropTop, CropRight: vs.CropRight, CropBottom: vs.CropBottom, CropAngle: vs.CropAngle, CropConstrainToWarp: vs.CropConstrainToWarp} : null,
        split: before && this.mode.split != null ? this.mode.split : null, histogram: !interactive, quality, bg: this.bg});
    } catch (e) {console.error(e);}
    if (!interactive) {this.r.gl.finish?.(); hist.value = this.r.hist;}
    const cost = performance.now() - t0;
    if (interactive) {this.lastCost = cost; this.lastQ = quality;}
    viewState.value = {...viewState.value, rect: {x: L.x, y: L.y, w: L.w, h: L.h}, frame: {cw: L.cw, ch: L.ch, region: L.region, scale: L.scale, fit: L.fit, sw: L.sw, sh: L.sh}, zoomScale: L.scale};
    this.onRendered?.(interactive);
  }

  setZoom(mode, anchor = null) {
    const vs = this.viewSettings();
    if (anchor && this.r?.src && vs) {
      const L = this.layoutFor(vs);
      const rx = L.region[0] + (anchor[0] - L.x) / L.w * (L.region[2] - L.region[0]);
      const ry = L.region[1] + (anchor[1] - L.y) / L.h * (L.region[3] - L.region[1]);
      this.zoom = {mode, cx: rx, cy: ry};
    } else this.zoom = {...this.zoom, mode};
    this.request(false);
  }
  pan(dx, dy) {
    const f = viewState.value.frame;
    if (!f) return;
    this.zoom.cx -= dx / (f.cw * f.scale);
    this.zoom.cy -= dy / (f.ch * f.scale);
    this.request(true);
  }
  panTo(cx, cy) {this.zoom.cx = cx; this.zoom.cy = cy; this.request(false);}

  toImage(clientX, clientY) {
    const st = viewState.value;
    if (!st.rect || !this.stage) return null;
    const b = this.stage.getBoundingClientRect();
    const x = clientX - b.left - st.rect.x, y = clientY - b.top - st.rect.y;
    const reg = st.frame.region;
    return [reg[0] + x / st.rect.w * (reg[2] - reg[0]), reg[1] + y / st.rect.h * (reg[3] - reg[1])];
  }

  cropFrame(s) {
    const src = this.r?.src;
    if (!src) return null;
    const o = s.Orientation && s.Orientation > 0 ? s.Orientation : 1;
    const [W, H] = o >= 5 ? [src.height, src.width] : [src.width, src.height];
    const a = (s.CropAngle || 0) * Math.PI / 180;
    const Wv = W * Math.abs(Math.cos(a)) + H * Math.abs(Math.sin(a)), Hv = W * Math.abs(Math.sin(a)) + H * Math.abs(Math.cos(a));
    const L = s.CropLeft ?? 0, T = s.CropTop ?? 0, R = s.CropRight ?? 1, B = s.CropBottom ?? 1;
    const cx = ((L + R) / 2 - 0.5) * W, cy = ((T + B) / 2 - 0.5) * H;
    const [vx, vy] = rotate(cx, cy, -a);
    const cw = (R - L) * W, ch = (B - T) * H;
    return {W, H, a, Wv, Hv, rect: [vx - cw / 2 + Wv / 2, vy - ch / 2 + Hv / 2, vx + cw / 2 + Wv / 2, vy + ch / 2 + Hv / 2]};
  }

  cropFromRect(s, rect, a, W, H) {
    const Wv = W * Math.abs(Math.cos(a)) + H * Math.abs(Math.sin(a)), Hv = W * Math.abs(Math.sin(a)) + H * Math.abs(Math.cos(a));
    const vx = (rect[0] + rect[2]) / 2 - Wv / 2, vy = (rect[1] + rect[3]) / 2 - Hv / 2;
    const cw = rect[2] - rect[0], ch = rect[3] - rect[1];
    const [cx, cy] = rotate(vx, vy, a);
    const ccx = cx / W + 0.5, ccy = cy / H + 0.5;
    return {CropLeft: ccx - cw / W / 2, CropRight: ccx + cw / W / 2, CropTop: ccy - ch / H / 2, CropBottom: ccy + ch / H / 2, CropAngle: Math.round(a * 180 / Math.PI * 100) / 100};
  }

  static insideImage(rect, a, W, H, Wv, Hv) {
    const pts = [[rect[0], rect[1]], [rect[2], rect[1]], [rect[0], rect[3]], [rect[2], rect[3]]];
    for (const [x, y] of pts) {
      const [ix, iy] = rotate(x - Wv / 2, y - Hv / 2, a);
      if (Math.abs(ix) > W / 2 + 0.5 || Math.abs(iy) > H / 2 + 0.5) return false;
    }
    return true;
  }

  static fitRect(rect, a, W, H, Wv, Hv) {
    if (DevelopView.insideImage(rect, a, W, H, Wv, Hv)) return rect;
    const cx = (rect[0] + rect[2]) / 2, cy = (rect[1] + rect[3]) / 2, hw = (rect[2] - rect[0]) / 2, hh = (rect[3] - rect[1]) / 2;
    const at = (f, ox, oy) => [ox - hw * f, oy - hh * f, ox + hw * f, oy + hh * f];
    let ox = cx, oy = cy;
    if (!DevelopView.insideImage(at(0.02, ox, oy), a, W, H, Wv, Hv)) {ox = Wv / 2; oy = Hv / 2;}
    let lo = 0.02, hi = 1;
    for (let i = 0; i < 22; i++) {const m = (lo + hi) / 2; if (DevelopView.insideImage(at(m, ox, oy), a, W, H, Wv, Hv)) lo = m; else hi = m;}
    return at(lo, ox, oy);
  }

  sampleColor(rx, ry) {
    if (!this.r?.src || !this.settings) return null;
    const {data, w, h} = this.r.readProxy(this.settings);
    const x = Math.round(rx * (w - 1)), y = Math.round(ry * (h - 1));
    if (x < 0 || y < 0 || x >= w || y >= h) return null;
    let acc = [0, 0, 0], n = 0;
    for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) {
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const i = (yy * w + xx) * 4;
      acc[0] += data[i]; acc[1] += data[i + 1]; acc[2] += data[i + 2]; n++;
    }
    return acc.map(v => v / n);
  }

  async renderPreview(s, longEdge = 2048) {
    if (!this.r?.src) return null;
    const g = geometry(this.r.src, s, this.r.lens);
    const k = Math.min(1, longEdge / Math.max(g.cw, g.ch));
    const W = Math.max(1, Math.round(g.cw * k)), H = Math.max(1, Math.round(g.ch * k));
    const out = await this.r.exportPixels(s, {width: W, height: H, bits: 8, space: 'srgb'});
    this.request(false);
    return out;
  }
}

export const view = new DevelopView();

// Latent: export. Full-resolution tiled render, resize, output sharpening, frames, watermark, ICC and EXIF, JPEG / PNG / TIFF.
import {api, cat, byId, fullSettings, fileUrl, setProgress, toast, deviceName, fmtShutter, sep, prefs, setPrefs, isRawRow, addRows} from './store.js';
import {t, photosCount} from './i18n.js';
import {decodeFile} from '../engine/decode.js';
import {geometry, cropPixelSize} from '../engine/geometry.js';
import {withRenderer, enqueue} from './previews.js';
import {iccProfile, exifBlock, canvasToJpeg, encodePNG, encodeTIFF16} from '../engine/encode.js';

export const EXPORT_DEFAULT = {
  name: 'Custom',
  location: {where: 'folder', folder: '', sub: true, subName: 'Latent Export', exists: 'unique', addToCatalog: false},
  naming: {pattern: 'filename', custom: 'Photo', start: 1},
  file: {format: 'jpeg', quality: 88, limit: 0, space: 'srgb', bits: 8},
  size: {resize: false, mode: 'long', w: 2048, h: 2048, long: 2048, short: 1080, mp: 12, pct: 50, noEnlarge: true, ppi: 240},
  sharpen: {on: false, for: 'screen', amount: 'standard'},
  meta: {level: 'all', artist: '', copyright: ''},
  watermark: {on: false, text: '', pos: 'br', size: 3, opacity: 70, color: 'white'},
  frame: {style: 'plain', dark: false, note: ''},
  after: 'reveal',
};

export const BUILTIN_EXPORTS = [
  {id: 'builtin:full', name: 'Full Size JPEG', cfg: {}},
  {id: 'builtin:web', name: 'Web 2048 px', cfg: {size: {resize: true, mode: 'long', long: 2048}, sharpen: {on: true, for: 'screen', amount: 'standard'}, meta: {level: 'copyright'}}},
  {id: 'builtin:insta', name: 'Instagram 1080 px', cfg: {size: {resize: true, mode: 'short', short: 1080}, sharpen: {on: true, for: 'screen', amount: 'standard'}, meta: {level: 'copyright'}, file: {quality: 92}}},
  {id: 'builtin:frame', name: 'Frame “Shot on”', cfg: {size: {resize: true, mode: 'long', long: 2400}, sharpen: {on: true, for: 'screen', amount: 'standard'}, frame: {style: 'frame'}}},
  {id: 'builtin:ba', name: 'Before / After', cfg: {size: {resize: true, mode: 'long', long: 2400}, frame: {style: 'compare'}}},
  {id: 'builtin:tiff', name: 'TIFF 16-bit', cfg: {file: {format: 'tiff', bits: 16, space: 'adobergb'}}},
  {id: 'builtin:png', name: 'PNG', cfg: {file: {format: 'png', bits: 8}}},
];

export function mergeCfg(base, patch) {
  const out = structuredClone(base);
  for (const [k, v] of Object.entries(patch || {})) out[k] = v && typeof v === 'object' && !Array.isArray(v) ? {...(out[k] || {}), ...v} : v;
  return out;
}

const SHARP = {screen: {low: 12, standard: 25, high: 40}, matte: {low: 20, standard: 35, high: 55}, glossy: {low: 16, standard: 30, high: 45}};

function targetScale(cw, ch, size) {
  if (!size.resize) return 1;
  let k = 1;
  if (size.mode === 'long') k = size.long / Math.max(cw, ch);
  else if (size.mode === 'short') k = size.short / Math.min(cw, ch);
  else if (size.mode === 'wh') k = Math.min(size.w / cw, size.h / ch);
  else if (size.mode === 'mp') k = Math.sqrt(size.mp * 1e6 / (cw * ch));
  else if (size.mode === 'pct') k = size.pct / 100;
  if (size.noEnlarge) k = Math.min(1, k);
  return Math.max(0.01, k);
}

const pad = (n, w = 2) => String(n).padStart(w, '0');
const clean = s => String(s || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 150);

export function exportBaseName(row, cfg, index, aiName = null) {
  const base = row.name.replace(/\.[^.]+$/, '');
  const n = cfg.naming;
  const seq = pad((n.start || 1) + index, 3);
  const d = String(row.captured || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  const date = d ? `${d[1]}-${d[2]}-${d[3]}` : '';
  switch (n.pattern) {
    case 'filename-seq': return `${base}-${seq}`;
    case 'custom-seq': return `${clean(n.custom) || 'Photo'}-${seq}`;
    case 'custom': return clean(n.custom) || base;
    case 'date-filename': return date ? `${date}_${base}` : base;
    case 'title': return clean(row.title) || base;
    case 'ai': return clean(aiName) || base;
    default: return base + (row.copy_name ? `-${clean(row.copy_name)}` : '');
  }
}

export function settingsLine(row) {
  if (/iphone/i.test(row.model || '')) return '';
  const parts = [];
  if (row.focal) parts.push(`${Math.round(row.focal)} mm`);
  if (row.aperture) parts.push(`f/${Math.round(row.aperture * 10) / 10}`);
  if (row.shutter) parts.push(fmtShutter(row.shutter));
  if (row.iso) parts.push(`ISO ${row.iso}`);
  return parts.join('  ·  ');
}

const FONT = '-apple-system, "SF Pro Display", "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif';

export function composeFrame(photos, {dark = false, device = '', settings = '', note = ''} = {}) {
  const e = photos[photos.length - 1];
  const long = Math.max(e.width, e.height);
  const margin = Math.round(long * 0.045), band = Math.round(long * 0.135), gap = Math.round(long * 0.06);
  const n = photos.length;
  const W = e.width + margin * 2, H = margin + n * e.height + (n - 1) * gap + band;
  const c = new OffscreenCanvas(W, H);
  const x = c.getContext('2d');
  const bg = dark ? 'rgb(9,9,10)' : '#fff', primary = dark ? 'rgb(245,245,247)' : 'rgb(18,18,20)', secondary = dark ? 'rgb(158,158,166)' : 'rgb(115,115,122)';
  x.fillStyle = bg;
  x.fillRect(0, 0, W, H);
  x.imageSmoothingQuality = 'high';
  let top = margin;
  const bottoms = [];
  for (const p of photos) {
    x.drawImage(p, margin, top, e.width, e.height);
    bottoms.push(top + e.height);
    top += e.height + gap;
  }
  const big = long * 0.0215, small = long * 0.0145, tiny = long * 0.0105;
  const right = margin + e.width;
  const bandMid = H - band * 0.5;
  x.textBaseline = 'alphabetic';
  if (device) {
    const a = 'Shot on ', b = device;
    x.font = `400 ${big}px ${FONT}`;
    const wa = x.measureText(a).width;
    x.font = `600 ${big}px ${FONT}`;
    const wb = x.measureText(b).width;
    const y = settings ? bandMid - small * 0.25 : bandMid + big * 0.35;
    x.font = `400 ${big}px ${FONT}`; x.fillStyle = secondary; x.fillText(a, right - wa - wb, y);
    x.font = `600 ${big}px ${FONT}`; x.fillStyle = primary; x.fillText(b, right - wb, y);
    if (settings) {
      x.font = `400 ${small}px ${FONT}`;
      x.fillStyle = secondary;
      x.fillText(settings, right - x.measureText(settings).width, bandMid + small * 1.25);
    }
  }
  if (note) {
    x.font = `400 ${big}px ${FONT}`;
    x.fillStyle = primary;
    x.fillText(note, margin, bandMid + big * 0.35);
  }
  if (n === 2) {
    x.font = `600 ${tiny}px ${FONT}`;
    x.fillStyle = secondary;
    x.letterSpacing = `${tiny * 0.14}px`;
    ['BEFORE', 'AFTER'].forEach((l, i) => x.fillText(l, margin, bottoms[i] + tiny * 2.1));
    x.letterSpacing = '0px';
  }
  return c;
}

export function drawWatermark(canvas, wm) {
  if (!wm?.on || !wm.text?.trim()) return;
  const x = canvas.getContext('2d');
  const s = Math.min(canvas.width, canvas.height);
  const size = Math.max(8, s * (wm.size || 3) / 100);
  const m = s * 0.03;
  x.save();
  x.font = `500 ${size}px ${FONT}`;
  x.globalAlpha = (wm.opacity ?? 70) / 100;
  x.fillStyle = wm.color === 'black' ? '#000' : '#fff';
  x.shadowColor = wm.color === 'black' ? 'rgba(255,255,255,.25)' : 'rgba(0,0,0,.35)';
  x.shadowBlur = size * 0.15;
  const w = x.measureText(wm.text).width;
  const pos = wm.pos || 'br';
  const px = pos.includes('l') ? m : pos === 'c' || pos === 't' || pos === 'b' ? (canvas.width - w) / 2 : canvas.width - m - w;
  const py = pos.includes('t') ? m + size : pos === 'c' ? canvas.height / 2 + size / 3 : canvas.height - m;
  x.fillText(wm.text, px, py);
  x.restore();
}

function toCanvas(px) {
  const c = new OffscreenCanvas(px.width, px.height);
  const d = px.data;
  for (let i = 3; i < d.length; i += 4) d[i] = 255;
  c.getContext('2d').putImageData(new ImageData(d, px.width, px.height), 0, 0);
  return c;
}
function fitCanvas(c, maxW, maxH) {
  const k = Math.min(1, maxW / c.width, maxH / c.height);
  if (k >= 1) return c;
  const o = new OffscreenCanvas(Math.max(1, Math.round(c.width * k)), Math.max(1, Math.round(c.height * k)));
  const x = o.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(c, 0, 0, o.width, o.height);
  return o;
}

function finalLimits(size, w, h) {
  if (!size.resize) return [Infinity, Infinity];
  if (size.mode === 'long') return w >= h ? [size.long, Infinity] : [Infinity, size.long];
  if (size.mode === 'short') return w <= h ? [size.short * 10, Infinity] : [Infinity, size.short * 10];
  if (size.mode === 'wh') return [size.w, size.h];
  return [Infinity, Infinity];
}

async function readBytes(path) {
  const r = await fetch(fileUrl(path));
  if (!r.ok) throw new Error(r.status === 404 ? t('Photo is missing') : 'HTTP ' + r.status);
  return r.arrayBuffer();
}

function beforeOf(row, hist, after, asShot) {
  const first = hist.length && /^Import/.test(hist[0].name) ? hist[0].settings : {};
  const b = fullSettings(row, first, asShot);
  for (const k of ['Orientation', 'CropLeft', 'CropTop', 'CropRight', 'CropBottom', 'CropAngle', 'CropConstrainToWarp']) b[k] = after[k];
  return b;
}

async function exportOne(id, cfg, dir, index, onTile) {
  const row = byId.value.get(id);
  if (!row) throw new Error('Unknown photo');
  const ai = cfg.naming.pattern === 'ai' ? await api.invoke('ai:name', id).catch(() => null) : null;
  const base = exportBaseName(row, cfg, index, ai);
  const f = cfg.file;
  if (f.format === 'original') {
    const bytes = await readBytes(row.path);
    return writeOut(dir, `${base}.${row.ext}`, new Uint8Array(bytes), cfg);
  }
  const bytes = await readBytes(row.path);
  const src = await decodeFile(bytes, row.name);
  const diff = await cat('getSettings', id);
  const s = fullSettings(row, diff, src.asShot || null);
  if (cfg.sharpen.on) s.Sharpness = Math.min(150, (s.Sharpness || 0) + (SHARP[cfg.sharpen.for]?.[cfg.sharpen.amount] ?? 25));
  const space = f.space || 'srgb';
  const bits = f.format === 'jpeg' ? 8 : f.bits === 16 ? 16 : 8;
  const framed = cfg.frame.style !== 'plain';
  const wm = cfg.watermark.on && cfg.watermark.text?.trim();
  const hist = framed && cfg.frame.style === 'compare' ? await cat('history', id) : [];
  const out = await withRenderer(async r => {
    r.setSource(src);
    const g = geometry(r.src, s, r.lens);
    const [cw, ch] = cropPixelSize(g);
    const k = targetScale(cw, ch, framed ? {...cfg.size, resize: false} : cfg.size);
    const W = Math.max(1, Math.round(cw * k)), H = Math.max(1, Math.round(ch * k));
    const renderBits = framed || wm ? 8 : bits;
    const after = await r.exportPixels(s, {width: W, height: H, space, bits: renderBits, onProgress: p => onTile?.(framed && cfg.frame.style === 'compare' ? p / 2 : p)});
    let before = null;
    if (framed && cfg.frame.style === 'compare') before = await r.exportPixels(beforeOf(row, hist, s, src.asShot || null), {width: W, height: H, space, bits: 8, onProgress: p => onTile?.(0.5 + p / 2)});
    return {after, before};
  });
  let canvas = null, data16 = null, w, h;
  if (framed || wm || bits === 8) {
    if (out.after.bits === 16) {
      const d = out.after.data, rgba = new Uint8ClampedArray(out.after.width * out.after.height * 4);
      for (let i = 0, j = 0; i < d.length; i += 3, j += 4) {rgba[j] = d[i] >> 8; rgba[j + 1] = d[i + 1] >> 8; rgba[j + 2] = d[i + 2] >> 8; rgba[j + 3] = 255;}
      out.after = {...out.after, data: rgba, bits: 8};
    }
    canvas = toCanvas(out.after);
    if (wm) drawWatermark(canvas, cfg.watermark);
    if (framed) {
      const photos = out.before ? [toCanvas(out.before), canvas] : [canvas];
      if (out.before && wm) drawWatermark(photos[0], cfg.watermark);
      canvas = composeFrame(photos, {dark: cfg.frame.dark, device: deviceName(row), settings: settingsLine(row), note: cfg.frame.note || ''});
      const [mw, mh] = finalLimits(cfg.size, canvas.width, canvas.height);
      canvas = fitCanvas(canvas, mw, mh);
      if (cfg.size.resize && cfg.size.mode === 'short') {
        const k = cfg.size.short / Math.min(canvas.width, canvas.height);
        if (k < 1) canvas = fitCanvas(canvas, Math.round(canvas.width * k), Math.round(canvas.height * k));
      }
    }
    w = canvas.width; h = canvas.height;
  } else {
    data16 = out.after.data; w = out.after.width; h = out.after.height;
  }
  const icc = iccProfile(space);
  const m = cfg.meta;
  const meta = m.level === 'none' ? null : {
    level: m.level, make: row.make, model: row.model, lens: row.lens, iso: row.iso, shutter: row.shutter, aperture: row.aperture, focal: row.focal,
    captured: row.captured, gps_lat: row.gps_lat, gps_lon: row.gps_lon, artist: m.artist, copyright: m.copyright, dpi: cfg.size.ppi || 240, software: 'Latent',
  };
  const exif = meta ? exifBlock(meta, {width: w, height: h, space}) : null;
  let bytesOut, ext;
  if (f.format === 'jpeg') {
    ext = 'jpg';
    let q = (f.quality ?? 88) / 100;
    bytesOut = await canvasToJpeg(canvas, q, {icc, exif});
    if (f.limit > 0 && bytesOut.length > f.limit * 1024) {
      let lo = 0.2, hi = q, best = null;
      for (let i = 0; i < 7; i++) {
        const mid = (lo + hi) / 2;
        const b = await canvasToJpeg(canvas, mid, {icc, exif});
        if (b.length <= f.limit * 1024) {best = b; lo = mid;} else hi = mid;
      }
      bytesOut = best || await canvasToJpeg(canvas, 0.2, {icc, exif});
    }
  } else if (f.format === 'png') {
    ext = 'png';
    if (data16) bytesOut = await encodePNG(data16, w, h, 16, {icc, exif});
    else bytesOut = await encodePNG(canvas.getContext('2d').getImageData(0, 0, w, h).data, w, h, 8, {icc, exif});
  } else {
    ext = 'tif';
    if (!data16) {
      const d = canvas.getContext('2d').getImageData(0, 0, w, h).data;
      data16 = new Uint16Array(w * h * 3);
      for (let i = 0, j = 0; i < d.length; i += 4, j += 3) {data16[j] = d[i] * 257; data16[j + 1] = d[i + 1] * 257; data16[j + 2] = d[i + 2] * 257;}
    }
    bytesOut = await encodeTIFF16(data16, w, h, {icc, meta: meta || {}, space, compress: true});
  }
  return writeOut(dir, `${base}.${ext}`, bytesOut, cfg);
}

async function writeOut(dir, name, bytes, cfg) {
  const p = dir + sep + name;
  const policy = cfg.location.exists;
  if (policy === 'skip' && await api.invoke('fs:exists', p)) return null;
  return api.invoke('fs:write', p, bytes, {unique: policy !== 'overwrite'});
}

export function exportDir(cfg, row) {
  const L = cfg.location;
  let dir = L.where === 'same' ? row.path.slice(0, row.path.lastIndexOf(sep)) : L.folder;
  if (L.sub && L.subName?.trim()) dir += sep + clean(L.subName);
  return dir;
}

let running = false;
export async function exportPhotos(ids, cfg) {
  if (running) {toast(t('An export is already running')); return;}
  if (!ids.length) return;
  cfg = mergeCfg(EXPORT_DEFAULT, cfg);
  if (cfg.location.where === 'ask') {
    const p = await api.invoke('dialog:folder', {title: t('Export To'), button: t('Export')});
    if (!p?.[0]) return;
    cfg.location = {...cfg.location, where: 'folder', folder: p[0]};
  }
  if (cfg.location.where === 'folder' && !cfg.location.folder) cfg.location.folder = (await api.invoke('app:info')).desktop;
  running = true;
  const written = [], errors = [];
  const total = ids.length;
  const t0 = performance.now();
  try {
    for (let i = 0; i < total; i++) {
      const row = byId.value.get(ids[i]);
      const label = `${t('Exporting')} ${i + 1}/${total}`;
      setProgress('export', {label, value: i / total});
      try {
        const p = await exportOne(ids[i], cfg, exportDir(cfg, row), i, v => setProgress('export', {label, value: (i + v) / total}));
        if (p) written.push(p);
      } catch (e) {
        console.error(e);
        errors.push(`${row?.name}: ${e.message || e}`);
      }
    }
  } finally {
    running = false;
    setProgress('export', null);
  }
  await setPrefs({lastExport: cfg});
  const secs = Math.round((performance.now() - t0) / 100) / 10;
  if (errors.length) toast(`${t('Export finished with errors')}: ${errors.length}. ${errors[0]}`, {err: true, ms: 7000});
  else toast(`${t('Exported')} ${photosCount(written.length)} · ${secs} s`);
  if (cfg.location.addToCatalog && written.length) {
    const r = await api.invoke('import:run', {mode: 'add', files: written, skipDuplicates: false});
    if (r.ids.length) {await addRows(r.ids); enqueue(r.ids);}
  }
  if (cfg.after === 'reveal' && written.length) api.invoke('shell:reveal', written[0]);
  return {written, errors};
}

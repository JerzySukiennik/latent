// Latent: preview builder. Fast embedded previews first, then standard previews rendered by the engine in the background.
import {Renderer} from '../engine/renderer.js';
import {rawThumbnail, decodeFile} from '../engine/decode.js';
import {images, byId, cat, api, patchRows, isRawRow, fullSettings, fileUrl, setProgress, prefs} from './store.js';
import {t} from './i18n.js';
import {geometry} from '../engine/geometry.js';

let off = null;
let lock = Promise.resolve();
export function withRenderer(fn) {
  const run = lock.then(async () => {
    if (!off) off = new Renderer(new OffscreenCanvas(64, 64), {displaySpace: 'srgb'});
    return fn(off);
  });
  lock = run.catch(() => {});
  return run;
}

export const busy = {until: 0};
export function holdBackground(ms = 1500) {busy.until = Math.max(busy.until, performance.now() + ms);}

function drawOriented(bmp, orient, maxEdge) {
  const rot = orient === 6 || orient === 8 || orient === 5 || orient === 7;
  const sw = bmp.width, sh = bmp.height;
  const k = Math.min(1, maxEdge / Math.max(sw, sh));
  const w = Math.round(sw * k), h = Math.round(sh * k);
  const cw = rot ? h : w, ch = rot ? w : h;
  const c = new OffscreenCanvas(cw, ch);
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.translate(cw / 2, ch / 2);
  if (orient === 6) x.rotate(Math.PI / 2); else if (orient === 8) x.rotate(-Math.PI / 2); else if (orient === 3) x.rotate(Math.PI);
  if (orient === 2 || orient === 4 || orient === 5 || orient === 7) x.scale(-1, 1);
  if (orient === 4) x.rotate(Math.PI);
  x.drawImage(bmp, -w / 2, -h / 2, w, h);
  return c;
}

function downscale(canvas, maxEdge) {
  let c = canvas;
  while (Math.max(c.width, c.height) > maxEdge * 2) {
    const n = new OffscreenCanvas(Math.round(c.width / 2), Math.round(c.height / 2));
    const x = n.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(c, 0, 0, n.width, n.height);
    c = n;
  }
  const k = Math.min(1, maxEdge / Math.max(c.width, c.height));
  if (k === 1) return c;
  const n = new OffscreenCanvas(Math.round(c.width * k), Math.round(c.height * k));
  const x = n.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(c, 0, 0, n.width, n.height);
  return n;
}

async function jpeg(canvas, q) {
  const b = await canvas.convertToBlob({type: 'image/jpeg', quality: q});
  return new Uint8Array(await b.arrayBuffer());
}

export async function writePreviews(id, canvas, ver) {
  const p = downscale(canvas, 2048);
  const tt = downscale(p, 512);
  await api.invoke('previews:write', id, 'p', await jpeg(p, 0.86));
  await api.invoke('previews:write', id, 't', await jpeg(tt, 0.8));
  await cat('update', [id], {preview_ver: ver});
  patchRows([id], {preview_ver: ver});
}

export function pixelsToCanvas(px) {
  const c = new OffscreenCanvas(px.width, px.height);
  const d = px.data;
  for (let i = 3; i < d.length; i += 4) d[i] = 255;
  c.getContext('2d').putImageData(new ImageData(d, px.width, px.height), 0, 0);
  return c;
}

const queue = {embedded: [], standard: [], running: false, total: 0, done: 0};
const nowVer = () => Math.max(2, Math.floor(Date.now() / 1000));

export function enqueue(ids, {standard = false, front = false} = {}) {
  const list = standard ? queue.standard : queue.embedded;
  const set = new Set(list);
  const add = ids.filter(id => !set.has(id));
  if (front) list.unshift(...add); else list.push(...add);
  queue.total += add.length;
  pump();
}

export function enqueueMissing() {
  const rows = images.value;
  const emb = rows.filter(r => !r.preview_ver && !r.missing).map(r => r.id);
  if (emb.length) enqueue(emb);
  if (prefs.value.standardPreviews !== false) {
    const std = rows.filter(r => r.preview_ver === 1 && !r.missing).map(r => r.id);
    if (std.length) enqueue(std, {standard: true});
  }
}

export function prioritize(ids) {
  const want = new Set(ids);
  const front = queue.embedded.filter(id => want.has(id));
  if (!front.length) return;
  queue.embedded = [...front, ...queue.embedded.filter(id => !want.has(id))];
}

async function pump() {
  if (queue.running) return;
  queue.running = true;
  try {
    for (;;) {
      let id, standard = false;
      if (queue.embedded.length) id = queue.embedded.shift();
      else if (queue.standard.length) {
        const wait = busy.until - performance.now();
        if (wait > 0) {await new Promise(r => setTimeout(r, Math.min(wait, 1500))); continue;}
        id = queue.standard.shift(); standard = true;
      } else break;
      const row = byId.value.get(id);
      queue.done++;
      setProgress('previews', {label: t('Rendering previews'), value: queue.done / Math.max(queue.total, 1)});
      if (!row || row.missing) continue;
      try {
        if (standard) await buildStandard(row);
        else await buildEmbedded(row);
      } catch (e) {
        console.warn('preview failed', row.name, e);
        if (!standard && !row.preview_ver) try {await buildStandard(row);} catch {}
      }
      await new Promise(r => setTimeout(r, standard ? 40 : 0));
    }
  } finally {
    queue.running = false;
    queue.total = 0; queue.done = 0;
    setProgress('previews', null);
  }
}

async function fetchBytes(path) {
  const r = await fetch(fileUrl(path));
  if (!r.ok) {
    if (r.status === 404) throw Object.assign(new Error('missing'), {missing: true});
    throw new Error('HTTP ' + r.status);
  }
  return r.arrayBuffer();
}

async function buildEmbedded(row) {
  const diff = row.edited ? await cat('getSettings', row.id) : null;
  if (diff && Object.keys(diff).length) {await buildStandard(row, diff); return;}
  let bytes;
  try {bytes = await fetchBytes(row.path);}
  catch (e) {if (e.missing) {await cat('update', [row.id], {missing: 1}); patchRows([row.id], {missing: 1});} throw e;}
  if (isRawRow(row)) {
    const th = await rawThumbnail(bytes);
    const fw = th.info?.fullWidth, fh = th.info?.fullHeight;
    if (!th.jpeg || Math.max(th.width || 0, th.height || 0) < 900) {await buildStandard(row, null, bytes); return;}
    const bmp = await createImageBitmap(new Blob([th.jpeg], {type: 'image/jpeg'}), {imageOrientation: 'none'});
    const canvas = drawOriented(bmp, th.info?.orientation || 1, 2048);
    bmp.close();
    await writePreviews(row.id, canvas, 1);
    if (!row.width && fw) {
      const rot = [5, 6, 7, 8].includes(th.info?.orientation);
      const w = rot ? fh : fw, h = rot ? fw : fh;
      await cat('update', [row.id], {width: w, height: h});
      patchRows([row.id], {width: w, height: h});
    }
    if (prefs.value.standardPreviews !== false) enqueue([row.id], {standard: true});
    return;
  }
  if (/^(jpe?g|png|webp|avif|gif|bmp)$/.test(row.ext)) {
    const bmp = await createImageBitmap(new Blob([bytes]), {imageOrientation: 'from-image'});
    const w = bmp.width, h = bmp.height;
    const c = new OffscreenCanvas(w, h);
    c.getContext('2d').drawImage(bmp, 0, 0);
    bmp.close();
    await writePreviews(row.id, c, nowVer());
    if (!row.width) {await cat('update', [row.id], {width: w, height: h}); patchRows([row.id], {width: w, height: h});}
    return;
  }
  await buildStandard(row, null, bytes);
}

async function buildStandard(row, diff = undefined, bytes = null) {
  if (diff === undefined) diff = row.edited ? await cat('getSettings', row.id) : null;
  if (!bytes) bytes = await fetchBytes(row.path);
  const src = await decodeFile(bytes, row.name, {half: isRawRow(row)});
  bytes = null;
  await withRenderer(async r => {
    r.setSource(src);
    const s = fullSettings(row, diff, r.src.asShot);
    const px = await r.exportPixels(s, {...sizeFor(r, s, 2048), bits: 8, space: 'srgb'});
    await writePreviews(row.id, pixelsToCanvas(px), nowVer());
    if (!row.width) {
      const w = isRawRow(row) ? r.src.width * 2 : r.src.width, h = isRawRow(row) ? r.src.height * 2 : r.src.height;
      await cat('update', [row.id], {width: w, height: h});
      patchRows([row.id], {width: w, height: h});
    }
  });
}

export function sizeFor(r, s, longEdge) {
  const g = geometry(r.src, s, r.lens);
  const k = Math.min(1, longEdge / Math.max(g.cw, g.ch));
  return {width: Math.max(1, Math.round(g.cw * k)), height: Math.max(1, Math.round(g.ch * k))};
}

export async function rotatePreview(row, dir) {
  if (!row.preview_ver) return;
  try {
    const r = await fetch(`latent://app/@preview/p/${row.id}.jpg?v=${row.preview_ver}`);
    const bmp = await createImageBitmap(await r.blob());
    const c = drawOriented(bmp, dir > 0 ? 6 : 8, 4096);
    bmp.close();
    await writePreviews(row.id, c, Math.max(row.preview_ver + 1, nowVer()));
  } catch {}
}

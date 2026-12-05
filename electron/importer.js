// Latent: import. Finds camera cards, scans folders, reads EXIF, adds photos in place or copies them into dated folders.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import ExifReader from 'exifreader';
import {parseXMP} from '../app/engine/xmp.js';
import {RAW_EXT, IMG_EXT, extOf} from '../app/engine/formats.js';

export async function listVolumes() {
  const out = [];
  if (process.platform === 'darwin') {
    let names = [];
    try {names = await fsp.readdir('/Volumes');} catch {}
    for (const n of names) {
      const root = path.join('/Volumes', n);
      try {
        const real = await fsp.realpath(root);
        if (real === '/') continue;
        const dcim = path.join(root, 'DCIM');
        const has = fs.existsSync(dcim);
        out.push({name: n, path: root, dcim: has ? dcim : null, camera: has});
      } catch {}
    }
  } else if (process.platform === 'win32') {
    for (const l of 'DEFGHIJKLMNOPQRSTUVWXYZ') {
      const root = l + ':\\';
      try {
        await fsp.access(root);
        const dcim = path.join(root, 'DCIM');
        const has = fs.existsSync(dcim);
        out.push({name: l + ':', path: root, dcim: has ? dcim : null, camera: has});
      } catch {}
    }
  }
  return out;
}

async function walk(dir, recursive, out, depth = 0) {
  let ents;
  try {ents = await fsp.readdir(dir, {withFileTypes: true});} catch {return;}
  for (const e of ents) {
    if (e.name.startsWith('.') || e.name.startsWith('$')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (recursive && depth < 12 && !/^(Previews|node_modules|Latent Previews)$/i.test(e.name) && !p.endsWith('.app')) await walk(p, recursive, out, depth + 1);
    } else if (e.isFile()) {
      const ext = extOf(e.name);
      if (RAW_EXT.has(ext) || IMG_EXT.has(ext)) out.push(p);
    }
  }
}

export async function scan(sources, {recursive = true, catalog} = {}) {
  const files = [];
  for (const s of sources) {
    try {
      const st = await fsp.stat(s);
      if (st.isDirectory()) await walk(s, recursive, files);
      else files.push(s);
    } catch {}
  }
  const uniq = [...new Set(files)];
  const out = [];
  for (const p of uniq) {
    try {
      const st = await fsp.stat(p);
      const name = path.basename(p);
      const dup = catalog?.findDuplicate(name, st.size) || null;
      out.push({path: p, name, ext: extOf(name), size: st.size, mtime: st.mtimeMs, date: new Date(st.mtimeMs).toISOString(), inCatalog: catalog?.hasPath(p) || false, duplicate: dup ? dup.path : null});
    } catch {}
  }
  const pairs = new Map();
  for (const f of out) {
    const key = path.join(path.dirname(f.path), path.parse(f.name).name).toLowerCase();
    if (!pairs.has(key)) pairs.set(key, []);
    pairs.get(key).push(f);
  }
  for (const group of pairs.values()) {
    if (group.length < 2) continue;
    const raw = group.find(f => RAW_EXT.has(f.ext));
    if (raw) for (const f of group) if (f !== raw && /^(jpg|jpeg|heic)$/.test(f.ext)) f.pairOf = raw.path;
  }
  out.sort((a, b) => a.mtime - b.mtime || a.name.localeCompare(b.name));
  return out;
}

async function readHead(p, n) {
  const fh = await fsp.open(p, 'r');
  try {
    const b = Buffer.alloc(n);
    const {bytesRead} = await fh.read(b, 0, n, 0);
    return b.subarray(0, bytesRead);
  } finally {await fh.close();}
}

function exifDate(s, offset) {
  if (!s) return null;
  const m = String(s).match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${offset && /^[+-]\d{2}:\d{2}$/.test(offset) ? offset : ''}`;
}

function num(v) {
  if (v == null) return null;
  if (Array.isArray(v)) {
    if (v.length === 2 && typeof v[0] === 'number') return v[1] ? v[0] / v[1] : null;
    return num(v[0]);
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export async function readExif(p) {
  let tags = null;
  for (const n of [768 * 1024, 4 * 1024 * 1024]) {
    try {
      const buf = await readHead(p, n);
      tags = ExifReader.load(buf, {expanded: true, includeUnknown: false});
      if (tags?.exif?.DateTimeOriginal || tags?.exif?.Make || n > 1e6) break;
    } catch {if (n > 1e6) tags = null;}
  }
  const e = tags?.exif || {};
  const val = k => e[k]?.value;
  const desc = k => e[k]?.description;
  const cleanStr = v => (Array.isArray(v) ? v[0] : v || '').toString().replace(/\0/g, '').trim();
  const make = cleanStr(desc('Make'));
  let model = cleanStr(desc('Model'));
  const lens = cleanStr(desc('LensModel') || desc('Lens') || tags?.xmp?.Lens?.description || '');
  const fileW = tags?.file?.['Image Width']?.value, fileH = tags?.file?.['Image Height']?.value;
  const w = num(val('PixelXDimension')) || fileW || null, h = num(val('PixelYDimension')) || fileH || null;
  const gps = tags?.gps;
  return {
    captured: exifDate(desc('DateTimeOriginal') || desc('DateTimeDigitized') || desc('DateTime'), desc('OffsetTimeOriginal')),
    make, model, lens,
    iso: num(val('ISOSpeedRatings')) || num(val('PhotographicSensitivity')),
    shutter: num(val('ExposureTime')),
    aperture: num(val('FNumber')),
    focal: num(val('FocalLength')),
    width: w, height: h,
    orientation: num(val('Orientation')) || 1,
    gps_lat: Number.isFinite(gps?.Latitude) ? gps.Latitude : null,
    gps_lon: Number.isFinite(gps?.Longitude) ? gps.Longitude : null,
  };
}

function pad(n) {return String(n).padStart(2, '0');}
function destFolder(base, date, structure) {
  const d = date ? new Date(date) : new Date();
  const Y = d.getFullYear(), M = pad(d.getMonth() + 1), D = pad(d.getDate());
  if (structure === 'flat') return base;
  if (structure === 'ymd') return path.join(base, String(Y), `${Y}-${M}-${D}`);
  if (structure === 'ym') return path.join(base, String(Y), `${Y}-${M}`);
  if (structure === 'day') return path.join(base, `${Y}-${M}-${D}`);
  return path.join(base, String(Y), `${Y}-${M}-${D}`);
}

async function uniquePath(p, size) {
  if (!fs.existsSync(p)) return {path: p, exists: false};
  const st = await fsp.stat(p);
  if (st.size === size) return {path: p, exists: true};
  const {dir, name, ext} = path.parse(p);
  for (let i = 1; i < 1000; i++) {
    const c = path.join(dir, `${name}-${i}${ext}`);
    if (!fs.existsSync(c)) return {path: c, exists: false};
  }
  throw new Error('No free file name for ' + p);
}

export function sidecarPath(p, ext) {
  const {dir, name} = path.parse(p);
  return RAW_EXT.has(ext) ? path.join(dir, name + '.xmp') : p + '.xmp';
}

async function readSidecar(p, ext) {
  for (const c of [sidecarPath(p, ext), path.join(path.dirname(p), path.parse(p).name + '.xmp'), path.join(path.dirname(p), path.parse(p).name + '.XMP')]) {
    try {
      const xml = await fsp.readFile(c, 'utf8');
      return parseXMP(xml);
    } catch {}
  }
  return null;
}

export async function runImport(plan, catalog, onProgress) {
  const {mode = 'add', files = [], dest, structure = 'ymd', skipDuplicates = true, settings = null, keywords = [], historyName = 'Import', meta = {}} = plan;
  const importId = catalog.beginImport();
  const ids = [], skipped = [], failed = [];
  let i = 0;
  for (const f of files) {
    i++;
    onProgress?.({done: i - 1, total: files.length, name: path.basename(f)});
    try {
      const st = await fsp.stat(f);
      const name = path.basename(f);
      const ext = extOf(name);
      if (skipDuplicates && catalog.findDuplicate(name, st.size)) {skipped.push(f); continue;}
      if (mode === 'add' && catalog.hasPath(f)) {skipped.push(f); continue;}
      const ex = await readExif(f);
      let target = f;
      if (mode === 'copy' || mode === 'move') {
        const folder = destFolder(dest, ex.captured || new Date(st.mtimeMs).toISOString(), structure);
        await fsp.mkdir(folder, {recursive: true});
        const u = await uniquePath(path.join(folder, name), st.size);
        target = u.path;
        if (!u.exists) {
          await fsp.copyFile(f, target, fs.constants.COPYFILE_FICLONE);
          await fsp.utimes(target, st.atime, st.mtime).catch(() => {});
        }
        const sc = sidecarPath(f, ext);
        if (fs.existsSync(sc)) await fsp.copyFile(sc, sidecarPath(target, ext)).catch(() => {});
        if (catalog.hasPath(target)) {skipped.push(f); continue;}
      }
      const side = await readSidecar(target, ext);
      let s = settings ? {...settings} : null;
      if (side?.hasSettings && Object.keys(side.settings).length) s = {...side.settings, ...(settings || {})};
      const row = {
        path: target, name: path.basename(target), ext, size: st.size, mtime: st.mtimeMs,
        captured: ex.captured || new Date(st.mtimeMs).toISOString().slice(0, 19),
        import_id: importId, ...ex,
        rating: meta.rating ?? side?.meta?.rating ?? 0, flag: side?.meta?.flag ?? 0, label: side?.meta?.label || '',
        title: side?.meta?.title || '', caption: side?.meta?.caption || '',
        settings: s && Object.keys(s).length ? s : null, historyName: side?.hasSettings ? 'Import (XMP)' : historyName,
        keywords: [...new Set([...(keywords || []), ...(side?.meta?.keywords || [])])],
      };
      if (!RAW_EXT.has(ext)) row.orientation = 1;
      else if (row.orientation >= 5 && row.width && row.height && row.width > row.height) [row.width, row.height] = [row.height, row.width];
      ids.push(catalog.addImage(row));
    } catch (err) {
      failed.push({path: f, error: String(err.message || err)});
    }
  }
  catalog.finishImport(importId, ids.length);
  onProgress?.({done: files.length, total: files.length, name: ''});
  return {importId: ids.length ? importId : null, ids, skipped, failed};
}

export async function synchronizeFolder(catalog, folderPath) {
  const files = [];
  await walk(folderPath, false, files);
  const fresh = files.filter(p => !catalog.hasPath(p));
  const rows = catalog.all().filter(r => path.dirname(r.path) === folderPath);
  const missing = [];
  for (const r of rows) {
    const gone = !fs.existsSync(r.path);
    if (gone !== !!r.missing) catalog.update([r.id], {missing: gone ? 1 : 0});
    if (gone) missing.push(r.id);
  }
  return {fresh, missing};
}

export async function checkMissing(catalog) {
  const rows = catalog.all();
  const changed = [];
  for (const r of rows) {
    const gone = !fs.existsSync(r.path);
    if (gone !== !!r.missing) {catalog.update([r.id], {missing: gone ? 1 : 0}); changed.push(r.id);}
  }
  return changed;
}

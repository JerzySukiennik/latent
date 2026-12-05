// Latent: file writers for export. JPEG, PNG and 16-bit TIFF with embedded ICC profiles and EXIF.
import {XYZ, M} from './color.js';

const BRADFORD_D65_D50 = [[1.0478112, 0.0228866, -0.0501270], [0.0295424, 0.9904844, -0.0170491], [-0.0092345, 0.0150436, 0.7521316]];
const SPACE_NAME = {srgb: 'sRGB IEC61966-2.1', p3: 'Display P3', adobergb: 'Adobe RGB (1998)', rec2020: 'Rec. 2020'};
const iccCache = new Map();

class Buf {
  constructor() {this.a = []; this.n = 0;}
  u8(v) {this.a.push(v & 255); this.n++;}
  u16(v, le = false) {if (le) {this.u8(v); this.u8(v >> 8);} else {this.u8(v >> 8); this.u8(v);}}
  u32(v, le = false) {if (le) {this.u8(v); this.u8(v >> 8); this.u8(v >> 16); this.u8(v >>> 24);} else {this.u8(v >>> 24); this.u8(v >> 16); this.u8(v >> 8); this.u8(v);}}
  s15(v) {this.u32(Math.round(v * 65536) | 0);}
  str(s) {for (let i = 0; i < s.length; i++) this.u8(s.charCodeAt(i));}
  bytes(b) {for (const x of b) this.u8(x);}
  pad4() {while (this.n % 4) this.u8(0);}
  out() {return new Uint8Array(this.a);}
}

export function iccProfile(space = 'srgb') {
  if (iccCache.has(space)) return iccCache.get(space);
  const m = M.mul(BRADFORD_D65_D50, XYZ[space] || XYZ.srgb);
  const col = i => [m[0][i], m[1][i], m[2][i]];
  const tags = [];
  const desc = new Buf();
  const name = SPACE_NAME[space] || space;
  desc.str('desc'); desc.u32(0); desc.u32(name.length + 1); desc.str(name); desc.u8(0); desc.u32(0); desc.u32(0); desc.u16(0); desc.u8(0);
  for (let i = 0; i < 67; i++) desc.u8(0);
  tags.push(['desc', desc.out()]);
  const cprt = new Buf(); cprt.str('text'); cprt.u32(0); cprt.str('No copyright, use freely'); cprt.u8(0);
  tags.push(['cprt', cprt.out()]);
  const xyz = v => {const b = new Buf(); b.str('XYZ '); b.u32(0); v.forEach(x => b.s15(x)); return b.out();};
  tags.push(['wtpt', xyz([0.9642, 1, 0.8249])]);
  tags.push(['rXYZ', xyz(col(0))], ['gXYZ', xyz(col(1))], ['bXYZ', xyz(col(2))]);
  const trc = new Buf(); trc.str('curv'); trc.u32(0);
  if (space === 'adobergb') {trc.u32(1); trc.u16(0x0233);}
  else if (space === 'rec2020') {
    trc.u32(1024);
    for (let i = 0; i < 1024; i++) {const v = i / 1023; const l = v < 0.08124 ? v / 4.5 : Math.pow((v + 0.0993) / 1.0993, 1 / 0.45); trc.u16(Math.round(Math.min(1, l) * 65535));}
  } else {
    trc.u32(1024);
    for (let i = 0; i < 1024; i++) {const v = i / 1023; const l = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); trc.u16(Math.round(l * 65535));}
  }
  const trcData = trc.out();
  const entries = [];
  const data = new Buf();
  let offset = 128 + 4 + (tags.length + 3) * 12;
  const place = bytes => {const o = offset + data.n; data.bytes(bytes); data.pad4(); return o;};
  for (const [sig, bytes] of tags) entries.push([sig, place(bytes), bytes.length]);
  const to = place(trcData);
  for (const sig of ['rTRC', 'gTRC', 'bTRC']) entries.push([sig, to, trcData.length]);
  const total = offset + data.n;
  const b = new Buf();
  b.u32(total); b.str('Ltnt'); b.u32(0x02100000); b.str('mntr'); b.str('RGB '); b.str('XYZ ');
  const d = new Date(); [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 0, 0, 0].forEach(x => b.u16(x));
  b.str('acsp'); b.str('APPL'); b.u32(0); b.u32(0); b.u32(0); b.u32(0); b.u32(0); b.u32(0);
  b.s15(0.9642); b.s15(1); b.s15(0.8249); b.str('Ltnt');
  for (let i = 0; i < 44; i++) b.u8(0);
  b.u32(entries.length);
  for (const [sig, o, len] of entries) {b.str(sig); b.u32(o); b.u32(len);}
  b.bytes(data.out());
  const out = b.out();
  iccCache.set(space, out);
  return out;
}

const TYPE_SIZE = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1};

function entryBytes(type, value) {
  const b = new Buf();
  if (type === 2) {b.str(String(value)); b.u8(0);}
  else if (type === 1 || type === 7) b.bytes(value);
  else if (type === 3) [].concat(value).forEach(v => b.u16(v, true));
  else if (type === 4) [].concat(value).forEach(v => b.u32(v, true));
  else if (type === 5) [].concat(value).forEach(([n, d]) => {b.u32(n, true); b.u32(d, true);});
  return b.out();
}

function ifdSize(entries) {
  let n = 2 + entries.length * 12 + 4;
  for (const e of entries) {const len = entryBytes(e.type, e.value).length; if (len > 4) n += len + (len % 2);}
  return n;
}

function writeIFD(b, entries, start, next = 0) {
  entries.sort((x, y) => x.tag - y.tag);
  const blobs = entries.map(e => entryBytes(e.type, e.value));
  let dataOff = start + 2 + entries.length * 12 + 4;
  b.u16(entries.length, true);
  const pending = [];
  entries.forEach((e, i) => {
    const bytes = blobs[i];
    const count = e.type === 2 ? bytes.length : e.type === 5 ? bytes.length / 8 : bytes.length / TYPE_SIZE[e.type];
    b.u16(e.tag, true); b.u16(e.type, true); b.u32(count, true);
    if (bytes.length <= 4) {b.bytes(bytes); for (let k = bytes.length; k < 4; k++) b.u8(0);}
    else {b.u32(dataOff, true); pending.push(bytes); dataOff += bytes.length + (bytes.length % 2);}
  });
  b.u32(next, true);
  for (const p of pending) {b.bytes(p); if (p.length % 2) b.u8(0);}
}

function rational(v, den = 10000) {
  if (!Number.isFinite(v) || v <= 0) return [0, 1];
  if (v < 1) {const inv = Math.round(1 / v); if (Math.abs(1 / inv - v) / v < 0.01) return [1, inv];}
  return [Math.round(v * den), den];
}
function exifDate(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (isNaN(d)) return null;
  const p = n => String(n).padStart(2, '0');
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/);
  if (m) return `${m[1]}:${m[2]}:${m[3]} ${m[4]}:${m[5]}:${m[6]}`;
  return `${d.getFullYear()}:${p(d.getMonth() + 1)}:${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
function dms(v) {
  const a = Math.abs(v), d = Math.floor(a), mf = (a - d) * 60, m = Math.floor(mf), s = (mf - m) * 60;
  return [[d, 1], [m, 1], [Math.round(s * 1000), 1000]];
}

function metaEntries(meta, {width, height, space}) {
  const ifd0 = [], exif = [], gps = [];
  const asc = (arr, tag, v) => {if (v) arr.push({tag, type: 2, value: String(v).replace(/[^\x20-\x7e]/g, '?')});};
  if (meta.level !== 'copyright') {asc(ifd0, 0x010F, meta.make); asc(ifd0, 0x0110, meta.model);}
  ifd0.push({tag: 0x0112, type: 3, value: 1});
  ifd0.push({tag: 0x011A, type: 5, value: [[meta.dpi || 240, 1]]}, {tag: 0x011B, type: 5, value: [[meta.dpi || 240, 1]]}, {tag: 0x0128, type: 3, value: 2});
  asc(ifd0, 0x0131, meta.software || 'Latent');
  asc(ifd0, 0x0132, exifDate(new Date().toISOString().slice(0, 19)));
  asc(ifd0, 0x013B, meta.artist);
  asc(ifd0, 0x8298, meta.copyright);
  if (meta.level !== 'copyright') {
    if (meta.shutter) exif.push({tag: 0x829A, type: 5, value: [rational(meta.shutter, 1000000)]});
    if (meta.aperture) exif.push({tag: 0x829D, type: 5, value: [rational(meta.aperture, 10)]});
    if (meta.iso) exif.push({tag: 0x8827, type: 3, value: Math.min(65535, Math.round(meta.iso))});
    if (meta.focal) exif.push({tag: 0x920A, type: 5, value: [rational(meta.focal, 10)]});
    asc(exif, 0xA434, meta.lens);
  }
  exif.push({tag: 0x9000, type: 7, value: [0x30, 0x32, 0x33, 0x31]});
  const dto = exifDate(meta.captured);
  if (dto) {asc(exif, 0x9003, dto); asc(exif, 0x9004, dto);}
  exif.push({tag: 0xA001, type: 3, value: space === 'srgb' ? 1 : 0xFFFF});
  if (width) exif.push({tag: 0xA002, type: 4, value: width}, {tag: 0xA003, type: 4, value: height});
  if (meta.level === 'all' && Number.isFinite(meta.gps_lat) && Number.isFinite(meta.gps_lon)) {
    gps.push({tag: 0, type: 1, value: [2, 3, 0, 0]}, {tag: 1, type: 2, value: meta.gps_lat >= 0 ? 'N' : 'S'}, {tag: 2, type: 5, value: dms(meta.gps_lat)},
      {tag: 3, type: 2, value: meta.gps_lon >= 0 ? 'E' : 'W'}, {tag: 4, type: 5, value: dms(meta.gps_lon)});
  }
  return {ifd0, exif, gps};
}

function tiffWithIfds(ifd0, exif, gps, extraTail = null) {
  const b = new Buf();
  b.str('II'); b.u16(42, true); b.u32(8, true);
  const ptr0 = [...ifd0, {tag: 0x8769, type: 4, value: 0}];
  if (gps.length) ptr0.push({tag: 0x8825, type: 4, value: 0});
  const s0 = ifdSize(ptr0);
  const exifStart = 8 + s0 + (s0 % 2);
  const sExif = ifdSize(exif);
  const gpsStart = exifStart + sExif + (sExif % 2);
  ptr0.find(e => e.tag === 0x8769).value = exifStart;
  if (gps.length) ptr0.find(e => e.tag === 0x8825).value = gpsStart;
  writeIFD(b, ptr0, 8);
  while (b.n < exifStart) b.u8(0);
  writeIFD(b, exif, exifStart);
  if (gps.length) {while (b.n < gpsStart) b.u8(0); writeIFD(b, gps, gpsStart);}
  return b.out();
}

export function exifBlock(meta, dims) {
  const {ifd0, exif, gps} = metaEntries(meta, dims);
  return tiffWithIfds(ifd0, exif, gps);
}

function segment(marker, payload) {
  const len = payload.length + 2;
  const out = new Uint8Array(len + 2);
  out[0] = 0xFF; out[1] = marker; out[2] = len >> 8; out[3] = len & 255;
  out.set(payload, 4);
  return out;
}
const ascii = s => Uint8Array.from(s, c => c.charCodeAt(0));
const concat = parts => {const n = parts.reduce((a, p) => a + p.length, 0); const o = new Uint8Array(n); let i = 0; for (const p of parts) {o.set(p, i); i += p.length;} return o;};

export function injectJpeg(jpeg, {icc, exif}) {
  let i = 2;
  const parts = [jpeg.subarray(0, 2)];
  if (exif && exif.length < 65000) parts.push(segment(0xE1, concat([ascii('Exif\0\0'), exif])));
  if (icc && icc.length < 65000) parts.push(segment(0xE2, concat([ascii('ICC_PROFILE\0'), Uint8Array.of(1, 1), icc])));
  while (i < jpeg.length && jpeg[i] === 0xFF && (jpeg[i + 1] === 0xE0 || jpeg[i + 1] === 0xE1 || jpeg[i + 1] === 0xE2)) {
    const len = (jpeg[i + 2] << 8) | jpeg[i + 3];
    i += 2 + len;
  }
  parts.push(jpeg.subarray(i));
  return concat(parts);
}

export async function canvasToJpeg(canvas, quality, {icc, exif}) {
  const blob = canvas.convertToBlob ? await canvas.convertToBlob({type: 'image/jpeg', quality}) : await new Promise(r => canvas.toBlob(r, 'image/jpeg', quality));
  return injectJpeg(new Uint8Array(await blob.arrayBuffer()), {icc, exif});
}

let crcTable = null;
function crc32(bytes, crc = 0xFFFFFFFF) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0;}
  }
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
  return crc;
}

async function zlib(bytes) {
  const cs = new CompressionStream('deflate');
  const stream = new Blob([bytes]).stream().pipeThrough(cs);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function pngChunk(type, data) {
  const b = new Uint8Array(12 + data.length);
  const dv = new DataView(b.buffer);
  dv.setUint32(0, data.length);
  b.set(ascii(type), 4);
  b.set(data, 8);
  dv.setUint32(8 + data.length, (crc32(b.subarray(4, 8 + data.length)) ^ 0xFFFFFFFF) >>> 0);
  return b;
}

export async function encodePNG(data, width, height, bits, {icc, exif} = {}) {
  const ch = bits === 16 ? 3 : 4;
  const bpp = ch * (bits / 8);
  const stride = width * bpp;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const o = y * (stride + 1);
    raw[o] = 1;
    const row = new Uint8Array(stride);
    if (bits === 16) {
      for (let x = 0; x < width * 3; x++) {const v = data[y * width * 3 + x]; row[x * 2] = v >> 8; row[x * 2 + 1] = v & 255;}
    } else row.set(data.subarray(y * stride, (y + 1) * stride));
    for (let x = 0; x < stride; x++) raw[o + 1 + x] = (row[x] - (x >= bpp ? row[x - bpp] : 0)) & 255;
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width); dv.setUint32(4, height); ihdr[8] = bits; ihdr[9] = bits === 16 ? 2 : 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), pngChunk('IHDR', ihdr)];
  if (icc) parts.push(pngChunk('iCCP', concat([ascii('ICC\0'), Uint8Array.of(0), await zlib(icc)])));
  if (exif) parts.push(pngChunk('eXIf', exif));
  parts.push(pngChunk('IDAT', await zlib(raw)));
  parts.push(pngChunk('IEND', new Uint8Array(0)));
  return concat(parts);
}

export async function encodeTIFF16(rgb16, width, height, {icc, meta = {}, space = 'srgb', compress = true} = {}) {
  let strip;
  if (compress) {
    const pred = new Uint16Array(rgb16.length);
    for (let y = 0; y < height; y++) {
      const o = y * width * 3;
      pred[o] = rgb16[o]; pred[o + 1] = rgb16[o + 1]; pred[o + 2] = rgb16[o + 2];
      for (let x = 3; x < width * 3; x++) pred[o + x] = (rgb16[o + x] - rgb16[o + x - 3]) & 0xFFFF;
    }
    strip = await zlib(new Uint8Array(pred.buffer));
  } else strip = new Uint8Array(rgb16.buffer, rgb16.byteOffset, rgb16.byteLength);
  const {ifd0, exif} = metaEntries(meta, {width, height, space});
  const base = ifd0.filter(e => e.tag !== 0x0112 && e.tag !== 0x011A && e.tag !== 0x011B && e.tag !== 0x0128);
  const dpi = [[meta.dpi || 240, 1]];
  const entries = [...base,
    {tag: 256, type: 4, value: width}, {tag: 257, type: 4, value: height}, {tag: 258, type: 3, value: [16, 16, 16]},
    {tag: 259, type: 3, value: compress ? 8 : 1}, {tag: 262, type: 3, value: 2}, {tag: 273, type: 4, value: 0}, {tag: 274, type: 3, value: 1},
    {tag: 277, type: 3, value: 3}, {tag: 278, type: 4, value: height}, {tag: 279, type: 4, value: strip.length},
    {tag: 282, type: 5, value: dpi}, {tag: 283, type: 5, value: dpi}, {tag: 284, type: 3, value: 1}, {tag: 296, type: 3, value: 2},
    ...(compress ? [{tag: 317, type: 3, value: 2}] : []), {tag: 0x8769, type: 4, value: 0},
  ];
  if (icc) entries.push({tag: 34675, type: 7, value: icc});
  const s0 = ifdSize(entries);
  const exifStart = 8 + s0 + (s0 % 2);
  const sExif = ifdSize(exif);
  const stripStart = exifStart + sExif + (sExif % 2);
  entries.find(e => e.tag === 273).value = stripStart;
  entries.find(e => e.tag === 0x8769).value = exifStart;
  const b = new Buf();
  b.str('II'); b.u16(42, true); b.u32(8, true);
  writeIFD(b, entries, 8);
  while (b.n < exifStart) b.u8(0);
  writeIFD(b, exif, exifStart);
  while (b.n < stripStart) b.u8(0);
  return concat([b.out(), strip]);
}

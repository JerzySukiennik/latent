// Latent: decodes RAW (LibRaw WASM), JPEG/PNG/WebP/AVIF (browser), HEIC (libheif WASM) and TIFF (UTIF) into a linear source.
import LibRaw from '../vendor/libraw/index.js';
import {RAW_EXT, IMG_EXT, extOf, isRaw, isSupported} from './formats.js';
export {RAW_EXT, IMG_EXT, extOf, isRaw, isSupported};

const RAW_OPTS = {useCameraWb: true, outputColor: 0, outputBps: 16, gamm: [1, 1], noAutoBright: true, highlight: 0, userQual: 3, useCameraMatrix: 1};

function flipOrient(flip) {
  return ({0: 1, 3: 3, 5: 8, 6: 6})[flip] || 1;
}

export async function decodeRaw(bytes, {half = false, quality = 3} = {}) {
  const raw = new LibRaw();
  try {
    await raw.open(new Uint8Array(bytes), {...RAW_OPTS, halfSize: half, userQual: quality});
    const img = await raw.imageData();
    const meta = await raw.metadata(true);
    const c = meta.color_data || {};
    if (img.colors !== 3 || img.bits !== 16) throw new Error(`Unsupported RAW layout (${img.colors} colours, ${img.bits} bits)`);
    return {
      kind: 'raw',
      width: img.width,
      height: img.height,
      data: img.data,
      encoding: 'linear',
      primaries: 'camera',
      camera: {mul_used: (c.pre_mul || [1, 1, 1]).slice(0, 3), cam_mul: c.cam_mul, rgb_cam: c.rgb_cam, cam_xyz: c.cam_xyz, black: c.black, maximum: c.maximum},
      info: rawInfo(meta),
    };
  } finally {
    raw.dispose();
  }
}

function rawInfo(meta) {
  return {
    make: (meta.camera_make || '').trim(), model: (meta.camera_model || '').trim(),
    iso: meta.iso_speed || null, shutter: meta.shutter || null, aperture: meta.aperture || null, focal: meta.focal_len || null,
    lens: meta.lens?.Lens || '', time: meta.timestamp ? new Date(meta.timestamp).toISOString() : null,
    orientation: flipOrient(meta.flip), artist: meta.artist || '', fullWidth: meta.width, fullHeight: meta.height,
  };
}

export async function rawThumbnail(bytes) {
  const raw = new LibRaw();
  try {
    await raw.open(new Uint8Array(bytes), {...RAW_OPTS, halfSize: true});
    const meta = await raw.metadata(true);
    const th = await raw.thumbnailData();
    return {jpeg: th.format === 'jpeg' ? th.data : null, width: th.width, height: th.height, info: rawInfo(meta), camera: {mul_used: [1, 1, 1], cam_mul: meta.color_data?.cam_mul, rgb_cam: meta.color_data?.rgb_cam, cam_xyz: meta.color_data?.cam_xyz}};
  } finally {
    raw.dispose();
  }
}

export async function decodeBitmap(bytes, type) {
  const blob = new Blob([bytes], {type});
  const bmp = await createImageBitmap(blob, {imageOrientation: 'from-image', colorSpaceConversion: 'none', premultiplyAlpha: 'none'});
  return {kind: 'bitmap', width: bmp.width, height: bmp.height, bitmap: bmp, encoding: 'srgb', primaries: 'srgb', info: {}};
}

let heifPromise = null;
async function heif() {
  if (!heifPromise) heifPromise = import('../vendor/libheif/libheif-bundle.mjs').then(m => m.default());
  return heifPromise;
}
export async function decodeHeic(bytes) {
  const lib = await heif();
  const dec = new lib.HeifDecoder();
  const imgs = dec.decode(new Uint8Array(bytes));
  if (!imgs.length) throw new Error('HEIC: no image');
  const im = imgs[0];
  const w = im.get_width(), h = im.get_height();
  const data = await new Promise((res, rej) => im.display({data: new Uint8ClampedArray(w * h * 4), width: w, height: h}, d => d ? res(d) : rej(new Error('HEIC decode failed'))));
  for (const i of imgs) i.free?.();
  const bmp = await createImageBitmap(new ImageData(data.data, w, h), {colorSpaceConversion: 'none'});
  return {kind: 'bitmap', width: w, height: h, bitmap: bmp, encoding: 'srgb', primaries: 'p3', info: {}};
}

let utifPromise = null;
export async function decodeTiff(bytes) {
  if (!utifPromise) utifPromise = import('../vendor/utif.mjs').then(m => m.default);
  const UTIF = await utifPromise;
  const ifds = UTIF.decode(bytes);
  const ifd = ifds.find(i => (i.t256?.[0] || 0) > 0) || ifds[0];
  UTIF.decodeImage(bytes, ifd);
  const w = ifd.width, h = ifd.height;
  const bps = ifd.t258?.[0] || 8, spp = ifd.t277?.[0] || 1;
  const icc = ifd.t34675 ? new TextDecoder('latin1').decode(new Uint8Array(ifd.t34675).slice(0, 400)) : '';
  const primaries = /P3/.test(icc) ? 'p3' : /Adobe RGB|AdobeRGB/i.test(icc) ? 'adobergb' : /2020/.test(icc) ? 'rec2020' : 'srgb';
  const linear = /linear/i.test(icc);
  if (bps === 16 && (spp === 3 || spp === 4)) {
    const src = new Uint8Array(ifd.data.buffer, ifd.data.byteOffset, ifd.data.byteLength);
    const le = !bytesBigEndian(bytes);
    const out = new Uint16Array(w * h * 3);
    const dv = new DataView(src.buffer, src.byteOffset, src.byteLength);
    for (let i = 0, j = 0; j < out.length; i += spp, j += 3) {
      out[j] = dv.getUint16(i * 2, le); out[j + 1] = dv.getUint16(i * 2 + 2, le); out[j + 2] = dv.getUint16(i * 2 + 4, le);
    }
    return {kind: 'rgb16', width: w, height: h, data: out, encoding: linear ? 'linear' : (primaries === 'adobergb' ? 'gamma22' : 'srgb'), primaries, info: {}};
  }
  const rgba = UTIF.toRGBA8(ifd);
  const bmp = await createImageBitmap(new ImageData(new Uint8ClampedArray(rgba.buffer), w, h), {colorSpaceConversion: 'none'});
  return {kind: 'bitmap', width: w, height: h, bitmap: bmp, encoding: 'srgb', primaries, info: {}};
}
function bytesBigEndian(b) {const u = new Uint8Array(b, 0, 2); return u[0] === 0x4d;}

const MIME = {jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif', bmp: 'image/bmp'};

export async function decodeFile(bytes, name, opts = {}) {
  const ext = extOf(name);
  if (RAW_EXT.has(ext)) return decodeRaw(bytes, opts);
  if (ext === 'heic' || ext === 'heif' || ext === 'hif') return decodeHeic(bytes);
  if (ext === 'tif' || ext === 'tiff') return decodeTiff(bytes);
  return decodeBitmap(bytes, MIME[ext] || 'image/jpeg');
}

export async function decodeJpegBytes(jpeg) {
  return decodeBitmap(jpeg, 'image/jpeg');
}

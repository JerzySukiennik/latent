// Latent: supported file formats, shared by the app and the main process.
export const RAW_EXT = new Set(['nef', 'nrw', 'arw', 'srf', 'sr2', 'cr2', 'cr3', 'crw', 'raf', 'orf', 'rw2', 'pef', 'ptx', 'dng', 'srw', 'x3f', '3fr', 'fff', 'iiq', 'mrw', 'erf', 'kdc', 'dcr', 'mos', 'mef', 'raw', 'rwl', 'gpr', 'nksc']);
export const IMG_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif', 'bmp', 'heic', 'heif', 'hif', 'tif', 'tiff']);
export const extOf = name => (String(name).split('.').pop() || '').toLowerCase();
export const isRaw = name => RAW_EXT.has(extOf(name));
export const isSupported = name => RAW_EXT.has(extOf(name)) || IMG_EXT.has(extOf(name));

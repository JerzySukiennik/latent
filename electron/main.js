// Latent: Electron main process. Window, menus, the latent:// protocol, catalog, import, presets, sidecars and updates.
import {app, BrowserWindow, Menu, ipcMain, protocol, net, dialog, shell, screen, nativeImage} from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {Catalog} from './catalog.js';
import {listVolumes, scan, runImport, readExif, sidecarPath, synchronizeFolder, checkMissing} from './importer.js';
import {buildMenu} from './menu.js';
import {Updater} from './updater.js';
import {aiAvailable, aiName} from './ai.js';
import {toXMP, presetXMP, parseXMP, parseLrTemplate} from '../app/engine/xmp.js';
import {extOf} from '../app/engine/formats.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.join(__dirname, '..', 'app');
const isMac = process.platform === 'darwin';
const SITE = 'https://latent.gzowo.fun';

protocol.registerSchemesAsPrivileged([{scheme: 'latent', privileges: {standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true, corsEnabled: true}}]);
app.setName('Latent');
if (process.env.LATENT_PROFILE) app.setPath('userData', process.env.LATENT_PROFILE);
if (!app.requestSingleInstanceLock()) app.quit();

const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.icc': 'application/vnd.iccprofile', '.md': 'text/markdown; charset=utf-8'};

let win = null, catalog = null, prefs = null, updater = null;
let libraryRoot = '', previewDir = '', presetDir = '';
const scanned = new Set();
const sidecarTimers = new Map();

const PREF_DEFAULTS = {
  theme: 'C', lang: process.platform === 'win32' ? 'pl' : 'en', autoXmp: true, bounds: null, maximized: false,
  libraryRoot: null, ui: {}, exportPresets: [], lastExport: null, importOpts: {}, checkUpdates: true, displaySpace: 'auto',
};

function prefsFile() {return path.join(app.getPath('userData'), 'prefs.json');}
function loadPrefs() {
  try {prefs = {...PREF_DEFAULTS, ...JSON.parse(fs.readFileSync(prefsFile(), 'utf8'))};} catch {prefs = {...PREF_DEFAULTS};}
}
let prefsTimer = null;
function savePrefs(now = false) {
  clearTimeout(prefsTimer);
  const write = () => {try {fs.mkdirSync(path.dirname(prefsFile()), {recursive: true}); fs.writeFileSync(prefsFile(), JSON.stringify(prefs, null, 1));} catch {}};
  if (now) write(); else prefsTimer = setTimeout(write, 400);
}

function openCatalog() {
  libraryRoot = prefs.libraryRoot || (process.env.LATENT_PROFILE ? path.join(process.env.LATENT_PROFILE, 'Library') : path.join(app.getPath('pictures'), 'Latent'));
  fs.mkdirSync(libraryRoot, {recursive: true});
  previewDir = path.join(libraryRoot, 'Latent Catalog Previews');
  for (const d of ['t', 'p']) fs.mkdirSync(path.join(previewDir, d), {recursive: true});
  presetDir = path.join(app.getPath('userData'), 'Develop Presets');
  fs.mkdirSync(presetDir, {recursive: true});
  catalog = new Catalog(path.join(libraryRoot, 'Latent Catalog.latcat'));
  catalog.onSettings = id => scheduleSidecar(id);
  catalog.onMeta = id => scheduleSidecar(id);
}

function scheduleSidecar(id) {
  if (!prefs.autoXmp) return;
  clearTimeout(sidecarTimers.get(id));
  sidecarTimers.set(id, setTimeout(() => {sidecarTimers.delete(id); writeSidecar(id).catch(() => {});}, 1200));
}

async function writeSidecar(id) {
  const r = catalog.sidecarInfo(id);
  if (!r || r.master_id) return null;
  const xml = toXMP(r.settings || {}, {version: app.getVersion(), rating: r.rating, flag: r.flag, label: r.label, title: r.title, caption: r.caption, keywords: r.keywords});
  const p = sidecarPath(r.path, extOf(r.path));
  await fsp.writeFile(p, xml, 'utf8');
  return p;
}

function flushSidecars() {
  for (const [id, t] of sidecarTimers) {
    clearTimeout(t);
    try {
      const r = catalog.sidecarInfo(id);
      if (r && !r.master_id) fs.writeFileSync(sidecarPath(r.path, extOf(r.path)), toXMP(r.settings || {}, {version: app.getVersion(), rating: r.rating, flag: r.flag, label: r.label, title: r.title, caption: r.caption, keywords: r.keywords}), 'utf8');
    } catch {}
  }
  sidecarTimers.clear();
}

function send(ch, ...a) {if (win && !win.isDestroyed()) win.webContents.send(ch, ...a);}

function rebuildMenu() {
  const menu = buildMenu({lang: prefs.lang, send: action => send('menu', action), state: {theme: prefs.theme}});
  Menu.setApplicationMenu(menu);
  return menu;
}

function allowedFile(p) {
  return scanned.has(p) || catalog.hasPath(p) || p.startsWith(libraryRoot);
}

async function handleProtocol(req) {
  const u = new URL(req.url);
  const pathname = decodeURIComponent(u.pathname);
  let file;
  let cache = 'no-cache';
  if (pathname.startsWith('/@file/')) {
    file = u.searchParams.get('p');
    if (!file || !allowedFile(file)) return new Response('Forbidden', {status: 403});
  } else if (pathname.startsWith('/@preview/')) {
    file = path.join(previewDir, pathname.slice(10));
    if (!file.startsWith(previewDir)) return new Response('Forbidden', {status: 403});
    cache = 'max-age=31536000, immutable';
  } else {
    file = path.normalize(path.join(APP_DIR, pathname === '/' ? 'index.html' : pathname));
    if (!file.startsWith(APP_DIR)) return new Response('Forbidden', {status: 403});
  }
  try {
    const res = await net.fetch(pathToFileURL(file).toString());
    if (!res.ok) return new Response('Not found', {status: 404});
    const headers = new Headers(res.headers);
    const type = MIME[path.extname(file).toLowerCase()];
    if (type) headers.set('Content-Type', type);
    headers.set('Cache-Control', cache);
    return new Response(res.body, {status: 200, headers});
  } catch {
    return new Response('Not found', {status: 404});
  }
}

function createWindow() {
  const b = prefs.bounds;
  const area = screen.getPrimaryDisplay().workAreaSize;
  const opts = {
    width: b?.width || Math.min(1600, area.width), height: b?.height || Math.min(1000, area.height), x: b?.x, y: b?.y,
    minWidth: 1000, minHeight: 620, show: false, backgroundColor: '#141414', title: 'Latent',
    titleBarStyle: 'hidden',
    ...(isMac ? {trafficLightPosition: {x: 16, y: 15}} : {titleBarOverlay: {color: '#141414', symbolColor: '#cfcfcf', height: 40}}),
    webPreferences: {preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false, v8CacheOptions: 'code'},
  };
  if (b && !screen.getAllDisplays().some(d => b.x >= d.bounds.x - 50 && b.y >= d.bounds.y - 50 && b.x < d.bounds.x + d.bounds.width && b.y < d.bounds.y + d.bounds.height)) {delete opts.x; delete opts.y;}
  win = new BrowserWindow(opts);
  if (prefs.maximized) win.maximize();
  if (!process.env.LATENT_TEST) win.once('ready-to-show', () => win.show());
  win.loadURL('latent://app/index.html');
  win.webContents.setWindowOpenHandler(({url}) => {if (/^https:\/\//.test(url)) shell.openExternal(url); return {action: 'deny'};});
  win.webContents.on('will-navigate', (e, url) => {if (!url.startsWith('latent://')) e.preventDefault();});
  const saveBounds = () => {if (!win.isMaximized() && !win.isFullScreen()) prefs.bounds = win.getBounds(); prefs.maximized = win.isMaximized(); savePrefs();};
  win.on('resize', saveBounds);
  win.on('move', saveBounds);
  win.on('enter-full-screen', () => send('win:fullscreen', true));
  win.on('leave-full-screen', () => send('win:fullscreen', false));
  win.on('closed', () => {win = null;});
}

const CATALOG_METHODS = new Set(['all', 'one', 'byIds', 'folders', 'lastImport', 'update', 'getSettings', 'setSettings', 'setSettingsMany', 'history', 'truncateHistory', 'clearHistory',
  'snapshots', 'addSnapshot', 'renameSnapshot', 'deleteSnapshot', 'virtualCopy', 'remove', 'removeFolder', 'collections', 'collectionMembers', 'createCollection', 'updateCollection',
  'deleteCollection', 'addToCollection', 'removeFromCollection', 'keywords', 'imageKeywords', 'keywordsOf', 'setKeywords', 'renameKeyword', 'deleteKeyword', 'meta', 'setMeta', 'relocateFolder']);

async function listPresets() {
  const out = [];
  const walk = async (dir) => {
    let ents = [];
    try {ents = await fsp.readdir(dir, {withFileTypes: true});} catch {return;}
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) await walk(p);
      else if (/\.xmp$/i.test(e.name)) {
        try {
          const x = parseXMP(await fsp.readFile(p, 'utf8'));
          out.push({id: path.relative(presetDir, p), name: x.name || path.parse(e.name).name, group: x.group || path.basename(path.dirname(p)) || 'User Presets', settings: x.settings, user: true});
        } catch {}
      }
    }
  };
  await walk(presetDir);
  return out;
}

const safeName = s => String(s || 'Preset').replace(/[\\/:*?"<>|]/g, '-').trim().slice(0, 120) || 'Preset';

async function savePreset({name, group = 'User Presets', settings, replaceId = null}) {
  const dir = path.join(presetDir, safeName(group));
  await fsp.mkdir(dir, {recursive: true});
  let file = path.join(dir, safeName(name) + '.xmp');
  if (replaceId) {try {await fsp.unlink(path.join(presetDir, replaceId));} catch {}}
  for (let i = 2; fs.existsSync(file) && !replaceId; i++) file = path.join(dir, `${safeName(name)} ${i}.xmp`);
  await fsp.writeFile(file, presetXMP({name, group, settings}), 'utf8');
  return path.relative(presetDir, file);
}

async function importPresets(paths) {
  let ok = 0;
  const errors = [];
  const handle = async (p) => {
    const st = await fsp.stat(p);
    if (st.isDirectory()) {for (const n of await fsp.readdir(p)) await handle(path.join(p, n)); return;}
    if (/\.xmp$/i.test(p)) {
      const x = parseXMP(await fsp.readFile(p, 'utf8'));
      if (!Object.keys(x.settings).length) {errors.push(path.basename(p)); return;}
      await savePreset({name: x.name || path.parse(p).name, group: x.group || 'Imported', settings: x.settings});
      ok++;
    } else if (/\.lrtemplate$/i.test(p)) {
      const x = parseLrTemplate(await fsp.readFile(p, 'utf8'));
      if (!Object.keys(x.settings).length) {errors.push(path.basename(p)); return;}
      await savePreset({name: x.name || path.parse(p).name, group: path.basename(path.dirname(p)) || 'Imported', settings: x.settings});
      ok++;
    }
  };
  for (const p of paths) {try {await handle(p);} catch {errors.push(path.basename(p));}}
  return {ok, errors};
}

async function uniqueFile(p) {
  if (!fs.existsSync(p)) return p;
  const {dir, name, ext} = path.parse(p);
  for (let i = 2; i < 10000; i++) {const c = path.join(dir, `${name}-${i}${ext}`); if (!fs.existsSync(c)) return c;}
  return p;
}

function registerIpc() {
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(), platform: process.platform, arch: process.arch, packaged: app.isPackaged, libraryRoot, previewDir, presetDir,
    catalogFile: catalog.file, home: app.getPath('home'), pictures: app.getPath('pictures'), desktop: app.getPath('desktop'), locale: app.getLocale(), site: SITE, smoke: process.env.LATENT_SMOKE || null,
  }));
  ipcMain.handle('smoke:done', async (e, result) => {
    const dir = process.env.LATENT_SMOKE;
    if (!dir) return;
    try {const img = await Promise.race([win.webContents.capturePage(), new Promise((_, rej) => setTimeout(() => rej(new Error('capture timeout')), 6000))]); fs.writeFileSync(path.join(dir, 'smoke.png'), img.toPNG());} catch (err) {result = {...result, capture: String(err.message || err)};}
    fs.writeFileSync(path.join(dir, 'smoke.json'), JSON.stringify(result, null, 2));
    app.exit(result?.ok ? 0 : 1);
  });
  ipcMain.handle('prefs:get', () => prefs);
  ipcMain.handle('prefs:set', (e, patch) => {
    const relang = patch.lang && patch.lang !== prefs.lang, retheme = patch.theme && patch.theme !== prefs.theme;
    prefs = {...prefs, ...patch};
    savePrefs();
    if (relang || retheme) rebuildMenu();
    return prefs;
  });
  ipcMain.handle('cat', (e, method, ...args) => {
    if (!CATALOG_METHODS.has(method)) throw new Error('Unknown catalog method ' + method);
    return catalog[method](...args);
  });
  ipcMain.handle('previews:write', async (e, id, kind, bytes) => {
    if (!/^[tp]$/.test(kind)) throw new Error('bad kind');
    await fsp.writeFile(path.join(previewDir, kind, `${Number(id)}.jpg`), Buffer.from(bytes));
    return true;
  });
  ipcMain.handle('previews:delete', async (e, ids) => {
    for (const id of ids) for (const k of ['t', 'p']) await fsp.unlink(path.join(previewDir, k, `${Number(id)}.jpg`)).catch(() => {});
    return true;
  });
  ipcMain.handle('import:volumes', () => listVolumes());
  ipcMain.handle('import:scan', async (e, sources, opts = {}) => {
    const list = await scan(sources, {recursive: opts.recursive !== false, catalog});
    for (const f of list) scanned.add(f.path);
    return list;
  });
  ipcMain.handle('import:run', async (e, plan) => {
    const res = await runImport(plan, catalog, p => send('import:progress', p));
    return res;
  });
  ipcMain.handle('import:exif', (e, p) => readExif(p));
  ipcMain.handle('import:thumb', async (e, p) => {
    if (!scanned.has(p) && !catalog.hasPath(p)) return null;
    try {
      const img = await nativeImage.createThumbnailFromPath(p, {width: 260, height: 260});
      if (img.isEmpty()) return null;
      return img.toJPEG(80);
    } catch {return null;}
  });
  ipcMain.handle('ai:available', () => aiAvailable());
  ipcMain.handle('ai:name', async (e, id) => {
    const row = catalog.one(Number(id));
    if (!row) return null;
    const file = path.join(previewDir, 'p', `${Number(id)}.jpg`);
    if (!fs.existsSync(file)) return null;
    const keywords = (catalog.imageKeywords?.() || []).filter(k => k.image_id === row.id).map(k => catalog.keywords().find(x => x.id === k.keyword_id)?.name).filter(Boolean);
    try {return await aiName(await fsp.readFile(file), {title: row.title, caption: row.caption, keywords});}
    catch (err) {console.error('ai:name', err.message); return null;}
  });
  ipcMain.handle('folder:sync', async (e, folderPath) => {
    const r = await synchronizeFolder(catalog, folderPath);
    for (const f of r.fresh) scanned.add(f);
    return r;
  });
  ipcMain.handle('catalog:checkMissing', () => checkMissing(catalog));
  ipcMain.handle('dialog:folder', async (e, opts = {}) => {
    const r = await dialog.showOpenDialog(win, {properties: ['openDirectory', 'createDirectory', ...(opts.multi ? ['multiSelections'] : [])], defaultPath: opts.defaultPath, title: opts.title, buttonLabel: opts.button});
    return r.canceled ? null : r.filePaths;
  });
  ipcMain.handle('dialog:files', async (e, opts = {}) => {
    const r = await dialog.showOpenDialog(win, {properties: ['openFile', 'multiSelections', ...(opts.dirs ? ['openDirectory'] : [])], filters: opts.filters, title: opts.title, defaultPath: opts.defaultPath});
    if (r.canceled) return null;
    for (const p of r.filePaths) scanned.add(p);
    return r.filePaths;
  });
  ipcMain.handle('dialog:confirm', async (e, {message, detail, buttons, cancelId = 1, defaultId = 0, type = 'question'}) => {
    const r = await dialog.showMessageBox(win, {message, detail, buttons, cancelId, defaultId, type});
    return r.response;
  });
  ipcMain.handle('shell:reveal', (e, p) => {if (p && fs.existsSync(p)) shell.showItemInFolder(p); else if (p) shell.openPath(path.dirname(p));});
  ipcMain.handle('shell:openPath', (e, p) => shell.openPath(p));
  ipcMain.handle('shell:site', (e, sub = '') => shell.openExternal(SITE + sub));
  ipcMain.handle('shell:trash', async (e, ids) => {
    const rows = catalog.byIds(ids);
    const done = [];
    for (const r of rows) {
      if (r.master_id) {done.push(r.id); continue;}
      try {
        await shell.trashItem(r.path);
        const sc = sidecarPath(r.path, r.ext);
        if (fs.existsSync(sc)) await shell.trashItem(sc).catch(() => {});
        done.push(r.id);
      } catch {}
    }
    catalog.remove(done);
    return done;
  });
  ipcMain.handle('fs:write', async (e, p, bytes, {unique = true} = {}) => {
    await fsp.mkdir(path.dirname(p), {recursive: true});
    const target = unique ? await uniqueFile(p) : p;
    await fsp.writeFile(target, Buffer.from(bytes));
    return target;
  });
  ipcMain.handle('fs:exists', (e, p) => fs.existsSync(p));
  ipcMain.handle('fs:readText', async (e, rel) => {
    const p = path.normalize(path.join(APP_DIR, rel));
    if (!p.startsWith(APP_DIR)) throw new Error('Forbidden');
    return fsp.readFile(p, 'utf8');
  });
  ipcMain.handle('presets:list', () => listPresets());
  ipcMain.handle('presets:save', (e, p) => savePreset(p));
  ipcMain.handle('presets:delete', async (e, id) => {const p = path.join(presetDir, id); if (p.startsWith(presetDir)) await fsp.unlink(p).catch(() => {}); return true;});
  ipcMain.handle('presets:import', (e, paths) => importPresets(paths));
  ipcMain.handle('presets:reveal', () => shell.openPath(presetDir));
  ipcMain.handle('xmp:write', async (e, ids) => {let n = 0; for (const id of ids) {try {if (await writeSidecar(id)) n++;} catch {}} return n;});
  ipcMain.handle('xmp:read', async (e, id) => {
    const r = catalog.one(id);
    if (!r) return null;
    try {return parseXMP(await fsp.readFile(sidecarPath(r.path, r.ext), 'utf8'));} catch {return null;}
  });
  ipcMain.handle('win:titlebar', (e, {color, symbol, height}) => {
    if (!win) return;
    if (isMac) win.setWindowButtonPosition?.({x: 16, y: Math.round((height - 16) / 2)});
    else win.setTitleBarOverlay?.({color, symbolColor: symbol, height});
  });
  ipcMain.handle('win:fullscreen', (e, on) => {if (win) win.setFullScreen(on == null ? !win.isFullScreen() : !!on); return win?.isFullScreen();});
  ipcMain.handle('menu:popup', (e, index, x, y) => {
    const m = Menu.getApplicationMenu();
    const it = m?.items[index];
    it?.submenu?.popup({window: win, x: Math.round(x), y: Math.round(y)});
  });
  ipcMain.handle('menu:labels', () => (Menu.getApplicationMenu()?.items || []).map(i => i.label));
  ipcMain.handle('update:check', (e, manual) => updater.check(manual));
  ipcMain.handle('update:install', () => updater.install());
  ipcMain.handle('update:state', () => updater.state);
}

app.whenReady().then(() => {
  if (process.env.LATENT_TEST && isMac) app.dock?.hide();
  if (process.env.LATENT_SMOKE) setTimeout(() => {try {fs.writeFileSync(path.join(process.env.LATENT_SMOKE, 'smoke.json'), JSON.stringify({ok: false, error: 'timeout'}));} catch {} app.exit(2);}, 240000);
  loadPrefs();
  openCatalog();
  protocol.handle('latent', handleProtocol);
  registerIpc();
  rebuildMenu();
  updater = new Updater(s => send('update:state', s));
  createWindow();
  if (prefs.checkUpdates) setTimeout(() => updater.check(false), 8000);
});

app.on('second-instance', () => {if (win) {if (win.isMinimized()) win.restore(); win.focus();}});
app.on('window-all-closed', () => {app.quit();});
app.on('activate', () => {if (!win && app.isReady()) createWindow();});
app.on('before-quit', () => {flushSidecars(); savePrefs(true);});
app.on('will-quit', () => {catalog?.close();});

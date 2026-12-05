// Latent: dialogs. Import, export, settings, shortcuts, copy and sync, presets, collections, the quick guide and about.
import {html, useState, useEffect, useMemo, useRef} from './h.js';
import {Icon} from './icons.js';
import {Modal, Select, Check, Seg, Slider, PromptDialog, prompt} from './widgets.js';
import {t, lang, photosCount, plural} from './i18n.js';
import {
  api, cat, info, prefs, setPrefs, setUi, dialog, images, byId, collections, lastImport, module, libView, source, selection, active, selectOnly, targetIds, selectedIds,
  addRows, reloadCollections, setProgress, toast, sep, isMac, mod, alt, fmtSize, fmtDate, isRawRow, LABEL_KEYS, keywordsOf,
} from './store.js';
import {dev, COPY_GROUPS, COPY_DEFAULT, copySettings, syncSettings, settingsOf, applyPresetTo} from './devstate.js';
import {GROUPS, pick} from '../engine/develop.js';
import {presets, loadPresets, savePreset} from './presetstore.js';
import {enqueue} from './previews.js';
import {rawThumbnail} from '../engine/decode.js';
import {RAW_EXT} from '../engine/formats.js';
import {EXPORT_DEFAULT, BUILTIN_EXPORTS, mergeCfg, exportPhotos, exportBaseName} from './exporter.js';

const close = () => {dialog.value = null;};

const thumbCache = new Map();
const thumbQueue = [];
let thumbActive = 0;
function pumpThumbs() {
  while (thumbActive < 3 && thumbQueue.length) {
    const job = thumbQueue.pop();
    if (!job.alive()) {job.done(null); continue;}
    thumbActive++;
    makeThumb(job.path, job.ext).then(u => {thumbCache.set(job.path, u); job.done(u);}).catch(() => job.done(null)).finally(() => {thumbActive--; pumpThumbs();});
  }
}
async function makeThumb(path, ext) {
  try {
    const b = await api.invoke('import:thumb', path);
    if (b && b.length > 200) return URL.createObjectURL(new Blob([b], {type: 'image/jpeg'}));
  } catch {}
  const r = await fetch(`latent://app/@file/x?p=${encodeURIComponent(path)}`);
  const bytes = await r.arrayBuffer();
  let blob;
  if (RAW_EXT.has(ext)) {
    const th = await rawThumbnail(bytes);
    if (!th?.jpeg) return null;
    blob = new Blob([th.jpeg], {type: 'image/jpeg'});
  } else blob = new Blob([bytes]);
  const bmp = await createImageBitmap(blob, {resizeWidth: 260, resizeQuality: 'medium', imageOrientation: 'from-image'});
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  c.getContext('2d').drawImage(bmp, 0, 0);
  bmp.close();
  return URL.createObjectURL(await c.convertToBlob({type: 'image/jpeg', quality: 0.8}));
}
function clearThumbs() {
  for (const u of thumbCache.values()) if (u) URL.revokeObjectURL(u);
  thumbCache.clear();
  thumbQueue.length = 0;
}

function ImportThumb({f}) {
  const ref = useRef(null);
  const [url, setUrl] = useState(thumbCache.get(f.path) || null);
  useEffect(() => {
    if (url) return;
    let alive = true, queued = false;
    const io = new IntersectionObserver(es => {
      if (!es.some(e => e.isIntersecting) || queued) return;
      queued = true;
      thumbQueue.push({path: f.path, ext: f.ext, alive: () => alive, done: u => alive && setUrl(u)});
      pumpThumbs();
    }, {rootMargin: '200px'});
    io.observe(ref.current);
    return () => {alive = false; io.disconnect();};
  }, [f.path]);
  return html`<span ref=${ref} style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none">${url ? html`<img src=${url} draggable="false"/>` : html`<span style="width:60%;height:45%;background:var(--line);border-radius:2px"></span>`}</span>`;
}

function ImportDialog({files: givenFiles, sources: givenSources, mode: givenMode}) {
  const io = prefs.value.importOpts || {};
  const inf = info.value || {};
  const [vols, setVols] = useState([]);
  const [src, setSrc] = useState(null);
  const [recursive, setRecursive] = useState(io.recursive ?? true);
  const [list, setList] = useState(null);
  const [checked, setChecked] = useState(new Set());
  const [mode, setMode] = useState(givenMode || 'add');
  const [dest, setDest] = useState(io.dest || inf.libraryRoot || '');
  const [structure, setStructure] = useState(io.structure || 'ymd');
  const [skipDup, setSkipDup] = useState(io.skipDup ?? true);
  const [newOnly, setNewOnly] = useState(true);
  const [skipTwins, setSkipTwins] = useState(io.skipTwins ?? true);
  const [presetId, setPresetId] = useState(io.presetId || '');
  const [kw, setKw] = useState('');
  const [previews, setPreviews] = useState(io.previews || 'embedded');
  const [scanning, setScanning] = useState(false);
  useEffect(() => () => clearThumbs(), []);
  useEffect(() => {
    api.invoke('import:volumes').then(v => {
      setVols(v);
      if (givenFiles?.length) setSrc({type: 'files', paths: givenFiles, label: photosCount(givenFiles.length)});
      else if (givenSources?.length) setSrc({type: 'folder', path: givenSources[0], paths: givenSources, label: givenSources.length > 1 ? `${givenSources.length} ${t('items')}` : givenSources[0].split(sep).pop()});
      else {
        const card = v.find(x => x.camera);
        if (card) {setSrc({type: 'volume', path: card.dcim, label: card.name}); setMode('copy');}
        else if (io.lastSource) setSrc({type: 'folder', path: io.lastSource, label: io.lastSource.split(sep).pop()});
      }
    });
  }, []);
  useEffect(() => {
    if (!src) return;
    let dead = false;
    setScanning(true);
    setList(null);
    api.invoke('import:scan', src.paths || [src.path], {recursive}).then(l => {
      if (dead) return;
      setList(l);
      setScanning(false);
    });
    return () => {dead = true;};
  }, [src, recursive]);
  const shown = useMemo(() => (list || []).filter(f => !(newOnly && f.inCatalog)), [list, newOnly]);
  useEffect(() => {
    setChecked(new Set(shown.filter(f => !f.inCatalog && !(skipDup && f.duplicate) && !(skipTwins && f.pairOf)).map(f => f.path)));
  }, [shown, skipDup, skipTwins]);
  const days = useMemo(() => {
    const m = new Map();
    for (const f of shown) {
      const d = new Date(f.mtime);
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(f);
    }
    return [...m.entries()];
  }, [shown]);
  const sel = shown.filter(f => checked.has(f.path));
  const bytes = sel.reduce((a, f) => a + f.size, 0);
  const toggle = p => {const s = new Set(checked); s.has(p) ? s.delete(p) : s.add(p); setChecked(s);};
  const setMany = (fs, on) => {const s = new Set(checked); for (const f of fs) on ? s.add(f.path) : s.delete(f.path); setChecked(s);};
  const chooseFolder = async () => {
    const p = await api.invoke('dialog:folder', {title: t('Choose a folder to import from'), multi: false});
    if (p?.[0]) setSrc({type: 'folder', path: p[0], label: p[0].split(sep).pop()});
  };
  const chooseDest = async () => {
    const p = await api.invoke('dialog:folder', {title: t('Destination'), defaultPath: dest});
    if (p?.[0]) setDest(p[0]);
  };
  const recent = (io.recent || []).filter(Boolean).slice(0, 6);
  const run = async () => {
    const files = sel.map(f => f.path);
    if (!files.length) return;
    const nextRecent = src?.type === 'folder' && src.path ? [src.path, ...recent.filter(r => r !== src.path)].slice(0, 6) : recent;
    await setPrefs({importOpts: {...io, recursive, dest, structure, skipDup, skipTwins, presetId, previews, recent: nextRecent, lastSource: src?.type === 'folder' ? src.path : io.lastSource}});
    close();
    await runImportPlan({mode, files, dest, structure, skipDuplicates: skipDup, keywords: kw.split(',').map(s => s.trim()).filter(Boolean)}, {presetId, previews});
  };
  const vol = v => html`<div class=${'vol' + (src?.type === 'volume' && src.label === v.name ? ' cur' : '')} onClick=${() => {setSrc({type: 'volume', path: v.dcim || v.path, label: v.name}); if (v.camera) setMode('copy');}}>
    <${Icon} n=${v.camera ? 'card' : 'drive'}/><span>${v.name}</span></div>`;
  const place = (p, label, icon) => p ? html`<div class=${'vol' + (src?.type === 'folder' && src.path === p ? ' cur' : '')} onClick=${() => setSrc({type: 'folder', path: p, label})} title=${p}><${Icon} n=${icon}/><span>${label}</span></div>` : null;
  return html`<div class="overlay"><div class="dialog import">
    <div class="import-top" style="display:flex;align-items:center;gap:16px;padding:12px 18px">
      <div style="flex:1;min-width:0"><div class="muted small">${t('From')}</div><div style="font-size:13px;color:var(--tx);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${src?.label || t('Choose a source')}</div></div>
      <${Seg} cls="modeseg" value=${mode} onChange=${setMode} options=${[['copy', t('Copy'), t('Copy photos to a new folder and add them to the catalog')], ['add', t('Add'), t('Add photos to the catalog without moving them')]]}/>
      <div style="flex:1;min-width:0;text-align:right"><div class="muted small">${t('To')}</div><div style="font-size:13px;color:var(--tx);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${mode === 'copy' ? dest.split(sep).pop() : t('Catalog (files stay in place)')}</div></div>
    </div>
    <div class="main">
      <div class="src">
        ${vols.length ? html`<div class="muted small" style="padding:4px 8px">${t('Devices')}</div>${vols.map(vol)}` : null}
        <div class="muted small" style="padding:10px 8px 4px">${t('Folders')}</div>
        ${place(inf.pictures, isMac ? t('Pictures') : t('Pictures'), 'pics')}
        ${place(inf.desktop, t('Desktop'), 'desk')}
        ${place(inf.home, t('Home'), 'home')}
        ${recent.length ? html`<div class="muted small" style="padding:10px 8px 4px">${t('Recent')}</div>${recent.map(r => place(r, r.split(sep).pop(), 'folder'))}` : null}
        <div style="padding:10px 4px"><button class="btn wide" onClick=${chooseFolder}>${t('Choose Folder…')}</button></div>
        <div style="padding:0 8px"><${Check} label=${t('Include subfolders')} checked=${recursive} onChange=${setRecursive}/></div>
      </div>
      <div class="mid">
        <div class="ihead">
          <button class="btn sm" onClick=${() => setMany(shown, true)}>${t('Check All')}</button>
          <button class="btn sm" onClick=${() => setMany(shown, false)}>${t('Uncheck All')}</button>
          <span>${scanning ? t('Looking for photos…') : `${photosCount(sel.length)} · ${fmtSize(bytes)}`}</span>
          <span style="flex:1"></span>
          <${Check} label=${t('New photos only')} checked=${newOnly} onChange=${setNewOnly}/>
        </div>
        <div class="igrid">
          ${!src ? html`<div class="empty" style="position:static;grid-column:1/-1;padding-top:80px"><h2>${t('Choose a memory card or a folder on the left')}</h2></div>` : null}
          ${src && list && !shown.length ? html`<div class="empty" style="position:static;grid-column:1/-1;padding-top:80px"><h2>${list.length ? t('All photos here are already in the catalog') : t('No photos found here')}</h2></div>` : null}
          ${days.map(([d, fs]) => html`
            <div class="day"><input type="checkbox" checked=${fs.every(f => checked.has(f.path))} onChange=${e => setMany(fs, e.target.checked)}/>${fmtDate(d, false)} <span class="muted">${fs.length}</span></div>
            ${fs.map(f => html`<div class=${'ic' + (checked.has(f.path) ? '' : ' off') + (f.duplicate || f.inCatalog || f.pairOf ? ' dup' : '')} data-dup=${f.inCatalog ? t('In catalog') : f.duplicate ? t('Duplicate') : f.pairOf ? 'RAW+JPEG' : ''} onClick=${() => toggle(f.path)} title=${f.path}>
              <${ImportThumb} f=${f}/>
              <input type="checkbox" checked=${checked.has(f.path)} onClick=${e => e.stopPropagation()} onChange=${() => toggle(f.path)}/>
              <span class="nm">${f.name}</span>
            </div>`)}`)}
        </div>
      </div>
      <div class="opts">
        <h3>${t('File Handling')}</h3>
        <div class="field"><span>${t('Build Previews')}</span><${Select} value=${previews} onChange=${setPreviews} options=${[['embedded', t('Embedded (fastest)')], ['standard', t('Standard (sharper, slower)')]]}/></div>
        <${Check} label=${t("Don't import suspected duplicates")} checked=${skipDup} onChange=${setSkipDup}/>
        <${Check} label=${t('Skip JPEGs that have a RAW twin')} checked=${skipTwins} onChange=${setSkipTwins}/>
        <h3>${t('Apply During Import')}</h3>
        <div class="field"><span>${t('Develop Settings')}</span><${Select} value=${presetId} onChange=${setPresetId}
          options=${[['', t('None')], ...groupOptions()]}/></div>
        <div class="field"><span>${t('Keywords')}</span><input type="text" value=${kw} placeholder=${t('Comma separated')} onInput=${e => setKw(e.target.value)} onKeyDown=${e => e.stopPropagation()}/></div>
        ${mode === 'copy' ? html`
          <h3>${t('Destination')}</h3>
          <div class="field"><div class="path">${dest}</div><button class="btn sm" onClick=${chooseDest}>${t('Choose…')}</button></div>
          <div class="field"><span>${t('Organize')}</span><${Select} value=${structure} onChange=${setStructure} options=${[['ymd', t('By date: 2026/2026-12-05')], ['ym', t('By month: 2026/2026-12')], ['day', t('By day: 2026-12-05')], ['flat', t('Into one folder')]]}/></div>` : null}
      </div>
    </div>
    <div class="btns">
      <span class="muted">${mode === 'copy' ? t('Originals stay on the card. Copies go to the destination.') : t('Photos stay where they are.')}</span>
      <span class="sp"></span>
      <button class="btn" onClick=${close}>${t('Cancel')}</button>
      <button class="btn primary" disabled=${!sel.length} onClick=${run}>${t('Import')} ${sel.length ? `(${sel.length})` : ''}</button>
    </div>
  </div></div>`;
}

function groupOptions() {
  const m = new Map();
  for (const p of presets.value) {if (!m.has(p.group)) m.set(p.group, []); m.get(p.group).push(p);}
  return [...m.entries()].map(([g, items]) => ({group: g, options: items.map(p => [p.id, p.name])}));
}

export async function runImportPlan(plan, {presetId = '', previews = 'embedded'} = {}) {
  const off = api.on('import:progress', p => setProgress('import', {label: `${t('Importing')} ${Math.min(p.done + 1, p.total)}/${p.total}`, value: p.total ? p.done / p.total : 0}));
  setProgress('import', {label: t('Importing'), value: 0});
  let res;
  try {res = await api.invoke('import:run', {historyName: 'Import', ...plan});}
  catch (e) {toast(String(e.message || e), {err: true}); return;}
  finally {off(); setProgress('import', null);}
  if (res.ids.length) {
    await addRows(res.ids);
    lastImport.value = await cat('lastImport');
    source.value = {type: 'import'};
    module.value = 'library';
    libView.value = 'grid';
    selectOnly(res.ids[0]);
    const p = presetId && presets.value.find(x => x.id === presetId);
    if (p) await applyPresetTo(res.ids, p);
    enqueue(res.ids, {standard: previews === 'standard'});
  }
  const parts = [`${t('Imported')} ${photosCount(res.ids.length)}`];
  if (res.skipped.length) parts.push(`${t('skipped')} ${res.skipped.length}`);
  if (res.failed.length) parts.push(`${t('failed')} ${res.failed.length}`);
  toast(parts.join(' · '), {err: !!res.failed.length && !res.ids.length, ms: 4000});
}

const SPACES = [['srgb', 'sRGB'], ['p3', 'Display P3'], ['adobergb', 'Adobe RGB (1998)'], ['rec2020', 'Rec. 2020']];

function ExportDialog({ids: givenIds}) {
  const ids = useMemo(() => givenIds || targetIds(), []);
  const user = prefs.value.exportPresets || [];
  const [aiOk, setAiOk] = useState(false);
  const [cfg, setCfg] = useState(() => mergeCfg(EXPORT_DEFAULT, prefs.value.lastExport || {}));
  const [presetSel, setPresetSel] = useState(null);
  const inf = info.value || {};
  useEffect(() => {api.invoke('ai:available').then(setAiOk).catch(() => {});}, []);
  useEffect(() => {if (!cfg.location.folder) up('location', {folder: inf.desktop || ''});}, []);
  const up = (sec, patch) => {setCfg(c => ({...c, [sec]: {...c[sec], ...patch}})); setPresetSel(null);};
  const row0 = byId.value.get(ids[0]);
  const f = cfg.file;
  const choose = async () => {const p = await api.invoke('dialog:folder', {title: t('Export To'), defaultPath: cfg.location.folder}); if (p?.[0]) up('location', {folder: p[0]});};
  const loadPreset = p => {setCfg(mergeCfg(EXPORT_DEFAULT, {...p.cfg, location: {...cfg.location, ...(p.cfg.location || {})}})); setPresetSel(p.id);};
  const savePresetX = async () => {
    const n = await prompt({title: t('Save Export Preset'), label: t('Name'), value: ''});
    if (!n) return;
    const list = [...user.filter(p => p.name !== n), {id: 'user:' + Date.now(), name: n, cfg}];
    await setPrefs({exportPresets: list});
  };
  const example = row0 ? exportBaseName(row0, cfg, 0, cfg.naming.pattern === 'ai' ? 'AI name' : null) + '.' + (f.format === 'jpeg' ? 'jpg' : f.format === 'png' ? 'png' : f.format === 'tiff' ? 'tif' : row0.ext) : '';
  const go = () => {close(); exportPhotos(ids, cfg);};
  const g2 = (label, el) => html`<span>${label}</span><div style="display:flex;gap:8px;align-items:center;min-width:0">${el}</div>`;
  const num = (v, on, w = 70, min = 1, max = 99999) => html`<input type="number" value=${v} min=${min} max=${max} style=${`width:${w}px`} onInput=${e => on(Math.max(min, Math.min(max, +e.target.value || min)))} onKeyDown=${e => e.stopPropagation()}/>`;
  return html`<div class="overlay" onPointerDown=${e => {if (e.target === e.currentTarget) close();}}><div class="dialog export">
    <h1>${t('Export {0}', photosCount(ids.length))}</h1>
    <div class="body">
      <div class="presets">
        <div class="list">
          <div class="grp open">${t('Latent Presets')}</div>
          ${BUILTIN_EXPORTS.map(p => html`<div class=${'it' + (presetSel === p.id ? ' cur' : '')} onClick=${() => loadPreset(p)}><span class="n">${t(p.name)}</span></div>`)}
          <div class="grp open" style="margin-top:8px">${t('User Presets')}</div>
          ${user.length ? user.map(p => html`<div class=${'it' + (presetSel === p.id ? ' cur' : '')} onClick=${() => loadPreset(p)}
              onContextMenu=${e => {e.preventDefault(); setPrefs({exportPresets: user.filter(x => x.id !== p.id)});}} title=${t('Right-click to delete')}><span class="n">${p.name}</span></div>`)
            : html`<div class="it muted" style="pointer-events:none">—</div>`}
        </div>
        <button class="btn wide" style="margin-top:10px" onClick=${savePresetX}>${t('Save Preset…')}</button>
      </div>
      <div class="secs">
        <div class="sec"><h3>${t('Export Location')}</h3><div class="grid2">
          ${g2(t('Export To'), html`<${Select} value=${cfg.location.where} onChange=${v => up('location', {where: v})} options=${[['folder', t('Specific folder')], ['same', t('Same folder as original photo')], ['ask', t('Choose folder later')]]}/>`)}
          ${cfg.location.where === 'folder' ? g2(t('Folder'), html`<span class="path" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title=${cfg.location.folder}>${cfg.location.folder}</span><button class="btn sm" onClick=${choose}>${t('Choose…')}</button>`) : null}
          ${g2('', html`<${Check} label=${t('Put in subfolder')} checked=${cfg.location.sub} onChange=${v => up('location', {sub: v})}/>${cfg.location.sub ? html`<input type="text" value=${cfg.location.subName} onInput=${e => up('location', {subName: e.target.value})} onKeyDown=${e => e.stopPropagation()} style="flex:1"/>` : null}`)}
          ${g2(t('Existing Files'), html`<${Select} value=${cfg.location.exists} onChange=${v => up('location', {exists: v})} options=${[['unique', t('Choose a new name')], ['overwrite', t('Overwrite')], ['skip', t('Skip')]]}/>`)}
          ${g2('', html`<${Check} label=${t('Add to this catalog')} checked=${cfg.location.addToCatalog} onChange=${v => up('location', {addToCatalog: v})}/>`)}
        </div></div>
        <div class="sec"><h3>${t('File Naming')}</h3><div class="grid2">
          ${g2(t('Rename To'), html`<${Select} value=${cfg.naming.pattern} onChange=${v => up('naming', {pattern: v})} options=${[['filename', t('Filename')], ['filename-seq', t('Filename - Sequence')], ['custom-seq', t('Custom Name - Sequence')], ['custom', t('Custom Name')], ['date-filename', t('Date - Filename')], ['title', t('Title')], ...(aiOk ? [['ai', t('Name from AI (Claude)')]] : [])]}/>`)}
          ${/custom/.test(cfg.naming.pattern) ? g2(t('Custom Text'), html`<input type="text" value=${cfg.naming.custom} onInput=${e => up('naming', {custom: e.target.value})} onKeyDown=${e => e.stopPropagation()} style="flex:1"/>`) : null}
          ${/seq/.test(cfg.naming.pattern) ? g2(t('Start Number'), num(cfg.naming.start, v => up('naming', {start: v}))) : null}
          ${g2(t('Example'), html`<span class="muted">${example}</span>`)}
        </div></div>
        <div class="sec"><h3>${t('File Settings')}</h3><div class="grid2">
          ${g2(t('Image Format'), html`<${Select} value=${f.format} onChange=${v => up('file', {format: v, bits: v === 'tiff' ? 16 : v === 'png' ? f.bits : 8})} options=${[['jpeg', 'JPEG'], ['png', 'PNG'], ['tiff', 'TIFF'], ['original', t('Original')]]}/>`)}
          ${f.format === 'jpeg' ? g2(t('Quality'), html`<div style="flex:1"><${Slider} label="" value=${f.quality} min=${10} max=${100} step=${1} def=${88} onInput=${v => up('file', {quality: v})}/></div>`) : null}
          ${f.format === 'jpeg' ? g2('', html`<${Check} label=${t('Limit File Size To')} checked=${f.limit > 0} onChange=${v => up('file', {limit: v ? 2000 : 0})}/>${f.limit > 0 ? html`${num(f.limit, v => up('file', {limit: v}))} KB` : null}`) : null}
          ${f.format !== 'original' ? g2(t('Color Space'), html`<${Select} value=${f.space} onChange=${v => up('file', {space: v})} options=${SPACES}/>`) : null}
          ${f.format === 'png' ? g2(t('Bit Depth'), html`<${Select} value=${String(f.bits)} onChange=${v => up('file', {bits: +v})} options=${[['8', '8 bits/component'], ['16', '16 bits/component']]}/>`) : null}
          ${f.format === 'tiff' ? g2(t('Bit Depth'), html`<span class="muted">16 bits/component, ZIP</span>`) : null}
        </div></div>
        ${f.format !== 'original' ? html`
        <div class="sec"><h3>${t('Image Sizing')}</h3><div class="grid2">
          ${g2('', html`<${Check} label=${t('Resize to Fit')} checked=${cfg.size.resize} onChange=${v => up('size', {resize: v})}/>`)}
          ${cfg.size.resize ? html`
            ${g2(t('Mode'), html`<${Select} value=${cfg.size.mode} onChange=${v => up('size', {mode: v})} options=${[['long', t('Long Edge')], ['short', t('Short Edge')], ['wh', t('Width & Height')], ['mp', t('Megapixels')], ['pct', t('Percentage')]]}/>`)}
            ${cfg.size.mode === 'long' ? g2(t('Long Edge'), html`${num(cfg.size.long, v => up('size', {long: v}))} px`) : null}
            ${cfg.size.mode === 'short' ? g2(t('Short Edge'), html`${num(cfg.size.short, v => up('size', {short: v}))} px`) : null}
            ${cfg.size.mode === 'wh' ? g2(t('Width & Height'), html`${num(cfg.size.w, v => up('size', {w: v}))} × ${num(cfg.size.h, v => up('size', {h: v}))} px`) : null}
            ${cfg.size.mode === 'mp' ? g2(t('Megapixels'), html`${num(cfg.size.mp, v => up('size', {mp: v}), 70, 1, 200)} MP`) : null}
            ${cfg.size.mode === 'pct' ? g2(t('Percentage'), html`${num(cfg.size.pct, v => up('size', {pct: v}), 70, 1, 100)} %`) : null}
            ${g2('', html`<${Check} label=${t("Don't Enlarge")} checked=${cfg.size.noEnlarge} onChange=${v => up('size', {noEnlarge: v})}/>`)}` : null}
          ${g2(t('Resolution'), html`${num(cfg.size.ppi, v => up('size', {ppi: v}), 70, 1, 2400)} ppi`)}
        </div></div>
        <div class="sec"><h3>${t('Output Sharpening')}</h3><div class="grid2">
          ${g2('', html`<${Check} label=${t('Sharpen For')} checked=${cfg.sharpen.on} onChange=${v => up('sharpen', {on: v})}/>
            <${Select} value=${cfg.sharpen.for} onChange=${v => up('sharpen', {for: v})} options=${[['screen', t('Screen')], ['matte', t('Matte Paper')], ['glossy', t('Glossy Paper')]]}/>
            <${Select} value=${cfg.sharpen.amount} onChange=${v => up('sharpen', {amount: v})} options=${[['low', t('Low')], ['standard', t('Standard')], ['high', t('High')]]}/>`)}
        </div></div>
        <div class="sec"><h3>${t('Metadata')}</h3><div class="grid2">
          ${g2(t('Include'), html`<${Select} value=${cfg.meta.level} onChange=${v => up('meta', {level: v})} options=${[['all', t('All Metadata')], ['nogps', t('All Except Location')], ['copyright', t('Copyright Only')], ['none', t('None')]]}/>`)}
          ${cfg.meta.level !== 'none' ? html`
            ${g2(t('Author'), html`<input type="text" value=${cfg.meta.artist} onInput=${e => up('meta', {artist: e.target.value})} onKeyDown=${e => e.stopPropagation()} style="flex:1"/>`)}
            ${g2(t('Copyright'), html`<input type="text" value=${cfg.meta.copyright} placeholder="© 2026" onInput=${e => up('meta', {copyright: e.target.value})} onKeyDown=${e => e.stopPropagation()} style="flex:1"/>`)}` : null}
        </div></div>
        <div class="sec"><h3>${t('Frame')}</h3><div class="grid2">
          ${g2(t('Style'), html`<${Seg} value=${cfg.frame.style} onChange=${v => up('frame', {style: v})} options=${[['plain', t('Plain')], ['frame', t('Frame “Shot on”')], ['compare', t('Before / After')]]}/>`)}
          ${cfg.frame.style !== 'plain' ? html`
            ${g2('', html`<${Check} label=${t('Dark border')} checked=${cfg.frame.dark} onChange=${v => up('frame', {dark: v})}/>`)}
            ${g2(t('Note'), html`<input type="text" value=${cfg.frame.note} placeholder=${t('Optional, left of the caption')} onInput=${e => up('frame', {note: e.target.value})} onKeyDown=${e => e.stopPropagation()} style="flex:1"/>`)}
            ${g2('', html`<span class="muted">${row0 ? `Shot on ${row0.make || ''} ${row0.model || ''}`.trim() : ''}</span>`)}` : null}
        </div></div>
        <div class="sec"><h3>${t('Watermark')}</h3><div class="grid2">
          ${g2('', html`<${Check} label=${t('Add watermark')} checked=${cfg.watermark.on} onChange=${v => up('watermark', {on: v})}/>`)}
          ${cfg.watermark.on ? html`
            ${g2(t('Text'), html`<input type="text" value=${cfg.watermark.text} placeholder="© Name" onInput=${e => up('watermark', {text: e.target.value})} onKeyDown=${e => e.stopPropagation()} style="flex:1"/>`)}
            ${g2(t('Position'), html`<${Select} value=${cfg.watermark.pos} onChange=${v => up('watermark', {pos: v})} options=${[['br', t('Bottom right')], ['bl', t('Bottom left')], ['b', t('Bottom centre')], ['tr', t('Top right')], ['tl', t('Top left')], ['c', t('Centre')]]}/>
              <${Select} value=${cfg.watermark.color} onChange=${v => up('watermark', {color: v})} options=${[['white', t('White')], ['black', t('Black')]]}/>`)}
            ${g2(t('Size'), html`<div style="flex:1"><${Slider} label="" value=${cfg.watermark.size} min=${1} max=${12} step=${0.5} def=${3} fmt=${v => v + ' %'} onInput=${v => up('watermark', {size: v})}/></div>`)}
            ${g2(t('Opacity'), html`<div style="flex:1"><${Slider} label="" value=${cfg.watermark.opacity} min=${10} max=${100} step=${1} def=${70} fmt=${v => v + ' %'} onInput=${v => up('watermark', {opacity: v})}/></div>`)}` : null}
        </div></div>` : null}
        <div class="sec"><h3>${t('Post-Processing')}</h3><div class="grid2">
          ${g2(t('After Export'), html`<${Select} value=${cfg.after} onChange=${v => setCfg(c => ({...c, after: v}))} options=${[['nothing', t('Do nothing')], ['reveal', isMac ? t('Show in Finder') : t('Show in Explorer')]]}/>`)}
        </div></div>
      </div>
    </div>
    <div class="btns">
      <span class="sp"></span>
      <button class="btn" onClick=${close}>${t('Cancel')}</button>
      <button class="btn primary" onClick=${go} disabled=${!ids.length}>${t('Export')}</button>
    </div>
  </div></div>`;
}

const THEMES = [['C', 'Console', ['#141414', '#0f0f0f', '#141414']], ['A', 'Classic', ['#2c2c2c', '#4a4a4a', '#2c2c2c']], ['B', 'Graphite', ['#1c1d1f', '#141516', '#1c1d1f']], ['D', 'Studio', ['#3a3a3a', '#585858', '#3a3a3a']]];

function PrefsDialog() {
  const p = prefs.value;
  const inf = info.value || {};
  const [upd, setUpd] = useState(null);
  const set = patch => setPrefs(patch);
  const writeAll = async () => {
    const ids = images.value.filter(r => !r.master_id).map(r => r.id);
    const n = await api.invoke('xmp:write', ids);
    toast(`${t('Wrote XMP for')} ${photosCount(n)}`);
  };
  return html`<${Modal} title=${t('Settings')} onClose=${close} cls="prefs" buttons=${html`<span class="muted">Latent ${inf.version || ''}</span><span class="sp"></span><button class="btn primary" onClick=${close}>${t('Done')}</button>`}>
    <div class="sec"><h3>${t('Appearance')}</h3>
      <div class="themes">${THEMES.map(([k, n, c]) => html`<button class=${p.theme === k ? 'on' : ''} onClick=${() => set({theme: k})}>
        <span class="sw"><i style=${`background:${c[0]}`}></i><i style=${`background:${c[1]}`}></i><i style=${`background:${c[2]}`}></i></span>${n}</button>`)}</div>
      <div class="grid2" style="margin-top:8px">
        <span>${t('Language')}</span><div><${Seg} value=${p.lang} onChange=${v => set({lang: v})} options=${[['en', 'English'], ['pl', 'Polski']]}/></div>
        <span>${t('Display')}</span><div><${Select} value=${p.displaySpace} onChange=${v => set({displaySpace: v})} options=${[['auto', t('Automatic')], ['srgb', 'sRGB'], ['p3', 'Display P3']]}/></div>
        <span>${t('Click to zoom')}</span><div><${Seg} value=${p.ui?.clickZoom || '1'} onChange=${v => setUi({clickZoom: v})} options=${[['1', '1:1'], ['2', '2:1']]}/></div>
      </div>
    </div>
    <div class="sec"><h3>${t('Catalog')}</h3>
      <div class="grid2">
        <span>${t('Location')}</span><div style="display:flex;gap:8px;align-items:center;min-width:0"><span class="path" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title=${inf.catalogFile}>${inf.libraryRoot}</span>
          <button class="btn sm" onClick=${() => api.invoke('shell:reveal', inf.catalogFile)}>${isMac ? t('Show in Finder') : t('Show in Explorer')}</button></div>
        <span></span><div><${Check} label=${t('Automatically write changes into XMP')} checked=${p.autoXmp} onChange=${v => set({autoXmp: v})}/></div>
        <span></span><div><button class="btn sm" onClick=${writeAll}>${t('Write XMP for all photos now')}</button></div>
        <span></span><div><button class="btn sm" onClick=${() => {enqueue(images.value.map(r => r.id), {standard: true}); toast(t('Building standard previews in the background'));}}>${t('Build standard previews for all photos')}</button></div>
      </div>
    </div>
    <div class="sec"><h3>${t('Updates')}</h3>
      <div class="grid2">
        <span></span><div><${Check} label=${t('Check for updates automatically')} checked=${p.checkUpdates} onChange=${v => set({checkUpdates: v})}/></div>
        <span></span><div style="display:flex;gap:10px;align-items:center"><button class="btn sm" onClick=${async () => {setUpd('…'); const s = await api.invoke('update:check', true).catch(e => ({status: 'error', error: String(e)})); setUpd(s?.status === 'none' ? t('You have the latest version') : s?.status === 'error' ? t('Could not check for updates') : s?.version ? `${t('Update available')}: ${s.version}` : '');}}>${t('Check Now')}</button><span class="muted">${upd || ''}</span></div>
      </div>
    </div>
  <//>`;
}

const KEYS = () => [
  [t('Modules'), [['G', t('Grid')], ['E', t('Loupe')], ['C', t('Compare')], ['N', t('Survey')], ['D', t('Develop')], [`${alt}${isMac ? '' : ''}${mod}1 / 2`, `${t('Library')} / ${t('Develop')}`]]],
  [t('Rating & Flags'), [['0 – 5', t('Rating')], ['6 – 9', t('Color label')], ['P', t('Picked')], ['X', t('Rejected')], ['U', t('Unflagged')], ['`', t('Toggle pick')], ['B', t('Quick Collection')], [t('Caps Lock'), t('Auto Advance')]]],
  [t('Navigation'), [['← →', t('Previous / next photo')], ['↑ ↓', t('Row up / down (grid)')], ['Space', t('Toggle zoom')], ['Z', t('Toggle zoom')], [`${mod}= / ${mod}-`, t('Zoom in / out')], ['Home / End', t('First / last photo')]]],
  [t('Develop'), [['R', t('Crop & Straighten')], ['W', t('White Balance Selector')], ['T', t('Targeted Adjustment')], ['V', t('Black & White')], ['\\', t('Before / After')], ['Y', t('Before / After Split')], ['J', t('Show clipping')], [`${mod}U`, t('Auto Tone')], [`${isMac ? '⇧' : 'Shift+'}${mod}U`, t('Auto White Balance')], [`${isMac ? '⇧' : 'Shift+'}${mod}C / V`, t('Copy / Paste Settings')], [`${alt}${mod}V`, t('Paste from Previous')], [`${isMac ? '⇧' : 'Shift+'}${mod}S`, t('Sync Settings…')], [`${mod}'`, t('Create Virtual Copy')], [`${isMac ? '⇧' : 'Shift+'}${mod}N`, t('New Snapshot…')], [t('Double-click slider'), t('Reset slider')], [`${alt}${t('drag slider')}`, t('Fine adjustment')], [t('Hover slider + ↑ ↓'), t('Nudge value')]]],
  [t('Crop'), [['X', t('Swap orientation')], ['O', t('Cycle overlay')], ['A', t('Lock aspect ratio')], ['Enter', t('Done')], ['Esc', t('Cancel')]]],
  [t('Edit'), [[`${mod}Z`, t('Undo')], [`${isMac ? '⇧' : 'Shift+'}${mod}Z`, t('Redo')], [`${mod}A`, t('Select All')], [`${mod}D`, t('Select None')], [`${mod}[ / ]`, t('Rotate Left / Right')], [isMac ? '⌫' : 'Delete', t('Remove from Catalog')]]],
  [t('View'), [['Tab', t('Hide Side Panels')], [isMac ? '⇧Tab' : 'Shift+Tab', t('Hide All Panels')], ['L', t('Lights Out')], ['F', t('Full Screen')], ['I', t('Cycle Info Overlay')], ['\\', t('Show Filter Bar') + ` (${t('Library')})`], [`${mod}F`, t('Find')], [`${mod}L`, t('Enable Filters')]]],
  [t('Files'), [[`${isMac ? '⇧' : 'Shift+'}${mod}I`, t('Import…')], [`${isMac ? '⇧' : 'Shift+'}${mod}E`, t('Export…')], [`${mod}R`, isMac ? t('Show in Finder') : t('Show in Explorer')], [`${mod},`, t('Settings')], [`${mod}/`, t('Keyboard Shortcuts')]]],
];

function KeysDialog() {
  return html`<${Modal} title=${t('Keyboard Shortcuts')} onClose=${close} cls="keys" buttons=${html`<button class="btn primary" onClick=${close}>${t('Done')}</button>`}>
    ${KEYS().map(([g, items]) => html`<div class="grpk"><h3>${g}</h3>${items.map(([k, v]) => html`<div class="kv"><span>${v}</span><kbd>${k}</kbd></div>`)}</div>`)}
  <//>`;
}

function GroupChecks({value, onChange}) {
  return html`<div class="cols">${COPY_GROUPS.map(([k, l]) => html`<${Check} label=${t(l)} checked=${value.includes(k)} onChange=${on => onChange(on ? [...value, k] : value.filter(x => x !== k))}/>`)}</div>
    <div style="display:flex;gap:8px;margin-top:10px">
      <button class="btn sm" onClick=${() => onChange(COPY_GROUPS.map(g => g[0]))}>${t('Check All')}</button>
      <button class="btn sm" onClick=${() => onChange([])}>${t('Check None')}</button>
    </div>`;
}

function CopyDialog({mode = 'copy'}) {
  const [groups, setGroups] = useState(prefs.value.ui?.copyGroups || COPY_DEFAULT);
  const n = selectedIds.value.length - 1;
  const ok = async () => {
    setUi({copyGroups: groups});
    close();
    if (mode === 'sync') await syncSettings(groups);
    else await copySettings(groups);
  };
  return html`<${Modal} title=${mode === 'sync' ? t('Synchronize Settings') : t('Copy Settings')} onClose=${close} width=${520} buttons=${html`
      ${mode === 'sync' ? html`<span class="muted">${t('From the active photo to {0}', photosCount(Math.max(0, n)))}</span>` : null}<span class="sp"></span>
      <button class="btn" onClick=${close}>${t('Cancel')}</button>
      <button class="btn primary" disabled=${!groups.length} onClick=${ok}>${mode === 'sync' ? t('Synchronize') : t('Copy')}</button>`}>
    <${GroupChecks} value=${groups} onChange=${setGroups}/>
  <//>`;
}

function NewPresetDialog() {
  const userGroups = [...new Set(presets.value.filter(p => p.user).map(p => p.group))];
  const [name, setName] = useState('');
  const [group, setGroup] = useState(userGroups[0] || 'User Presets');
  const [newGroup, setNewGroup] = useState('');
  const [groups, setGroups] = useState(prefs.value.ui?.presetGroupsSel || COPY_DEFAULT);
  const ok = async () => {
    const id = active.value;
    if (id == null) return;
    const s = await settingsOf(id);
    const row = byId.value.get(id);
    let keys = groups.flatMap(g => GROUPS[g] || []);
    if (groups.includes('whiteBalance')) {
      if (!isRawRow(row)) keys = keys.filter(k => k !== 'Temperature' && k !== 'Tint');
      else if (s.WhiteBalance !== 'Custom') keys = keys.filter(k => !k.startsWith('Incremental') && k !== 'Temperature' && k !== 'Tint');
      else keys = keys.filter(k => !k.startsWith('Incremental'));
    }
    setUi({presetGroupsSel: groups});
    close();
    await savePreset({name: name.trim(), group: group === '__new' ? (newGroup.trim() || 'User Presets') : group, settings: pick(s, keys)});
  };
  return html`<${Modal} title=${t('New Develop Preset')} onClose=${close} width=${540} buttons=${html`
      <span class="sp"></span><button class="btn" onClick=${close}>${t('Cancel')}</button>
      <button class="btn primary" disabled=${!name.trim() || !groups.length || active.value == null} onClick=${ok}>${t('Create')}</button>`}>
    <div class="grid2">
      <span>${t('Preset Name')}</span><input type="text" value=${name} onInput=${e => setName(e.target.value)} onKeyDown=${e => {e.stopPropagation(); if (e.key === 'Enter' && name.trim()) ok();}} ref=${el => el && !el.dataset.f && (el.dataset.f = 1, setTimeout(() => el.focus(), 30))}/>
      <span>${t('Group')}</span><div style="display:flex;gap:8px"><${Select} value=${group} onChange=${setGroup} options=${[...(userGroups.length ? userGroups : ['User Presets']).map(g => [g, g]), ['__new', t('New Group…')]]}/>
        ${group === '__new' ? html`<input type="text" value=${newGroup} placeholder=${t('Group name')} onInput=${e => setNewGroup(e.target.value)} onKeyDown=${e => e.stopPropagation()} style="flex:1"/>` : null}</div>
    </div>
    <div class="sec"><h3>${t('Settings to include')}</h3><${GroupChecks} value=${groups} onChange=${setGroups}/></div>
  <//>`;
}

const RULE_FIELDS = [
  ['rating', 'Rating', ['>=', '<=', '='], 'stars'], ['flag', 'Flag', ['is', 'is not'], 'flag'], ['label', 'Label', ['is', 'is not'], 'label'],
  ['camera', 'Camera', ['contains', 'is not'], 'text'], ['lens', 'Lens', ['contains', 'is not'], 'text'], ['filename', 'File Name', ['contains', 'is not'], 'text'],
  ['folder', 'Folder', ['contains', 'is not'], 'text'], ['keyword', 'Keyword', ['contains', 'is not'], 'text'], ['kind', 'File Type', ['is', 'is not'], 'kind'],
  ['edited', 'Edited', ['is'], 'yesno'], ['captured', 'Capture Date', ['after', 'before'], 'date'], ['iso', 'ISO', ['>=', '<='], 'num'],
];
const OP_LABEL = {'>=': '≥', '<=': '≤', '=': '=', is: 'is', 'is not': 'is not', contains: 'contains', after: 'after', before: 'before'};

function RuleRow({rule, onChange, onRemove}) {
  const def = RULE_FIELDS.find(f => f[0] === rule.field) || RULE_FIELDS[0];
  const val = () => {
    switch (def[3]) {
      case 'stars': return html`<${Select} value=${String(rule.value)} onChange=${v => onChange({...rule, value: +v})} options=${[0, 1, 2, 3, 4, 5].map(n => [String(n), n ? '★'.repeat(n) : t('None')])}/>`;
      case 'flag': return html`<${Select} value=${String(rule.value)} onChange=${v => onChange({...rule, value: +v})} options=${[['1', t('Picked')], ['0', t('Unflagged')], ['-1', t('Rejected')]]}/>`;
      case 'label': return html`<${Select} value=${rule.value} onChange=${v => onChange({...rule, value: v})} options=${[...LABEL_KEYS.map(l => [l, t(l)]), ['', t('None')]]}/>`;
      case 'kind': return html`<${Select} value=${rule.value} onChange=${v => onChange({...rule, value: v})} options=${[['raw', 'RAW'], ['jpeg', 'JPEG'], ['heic', 'HEIC'], ['tiff', 'TIFF'], ['other', t('Other')]]}/>`;
      case 'yesno': return html`<${Select} value=${rule.value} onChange=${v => onChange({...rule, value: v})} options=${[['yes', t('Yes')], ['no', t('No')]]}/>`;
      case 'date': return html`<input type="date" value=${rule.value} onInput=${e => onChange({...rule, value: e.target.value})} onKeyDown=${e => e.stopPropagation()}/>`;
      case 'num': return html`<input type="number" value=${rule.value} style="width:90px" onInput=${e => onChange({...rule, value: +e.target.value})} onKeyDown=${e => e.stopPropagation()}/>`;
      default: return html`<input type="text" value=${rule.value} style="flex:1" onInput=${e => onChange({...rule, value: e.target.value})} onKeyDown=${e => e.stopPropagation()}/>`;
    }
  };
  return html`<div class="row">
    <${Select} value=${rule.field} onChange=${f => {const d = RULE_FIELDS.find(x => x[0] === f); onChange({field: f, op: d[2][0], value: d[3] === 'stars' ? 3 : d[3] === 'flag' ? 1 : d[3] === 'label' ? 'Red' : d[3] === 'kind' ? 'raw' : d[3] === 'yesno' ? 'yes' : d[3] === 'num' ? 800 : d[3] === 'date' ? new Date().toISOString().slice(0, 10) : ''});}} options=${RULE_FIELDS.map(f => [f[0], t(f[1])])}/>
    <${Select} value=${rule.op} onChange=${op => onChange({...rule, op})} options=${def[2].map(o => [o, t(OP_LABEL[o])])}/>
    ${val()}
    <span class="sp"></span>
    <button class="ib" onClick=${onRemove}><${Icon} n="minus"/></button>
  </div>`;
}

function CollectionDialog({kind = 'collection', ids = [], parent_id = null, edit = null}) {
  const isSmart = edit ? edit.kind === 'smart' : kind === 'smart';
  const sets = collections.value.filter(c => c.kind === 'set');
  const [name, setName] = useState(edit?.name || (isSmart ? t('Smart Collection') : t('Collection')));
  const [parent, setParent] = useState(String(edit?.parent_id ?? parent_id ?? ''));
  const [include, setInclude] = useState(ids.length > 0);
  const [match, setMatch] = useState(edit?.rules?.match || 'all');
  const [rules, setRules] = useState(edit?.rules?.rules || [{field: 'rating', op: '>=', value: 3}]);
  const ok = async () => {
    const pid = parent ? +parent : null;
    if (edit) await cat('updateCollection', edit.id, {name, rules: isSmart ? {match, rules} : undefined, parent_id: pid});
    else {
      const id = await cat('createCollection', {name, parent_id: pid, kind: isSmart ? 'smart' : 'collection', rules: isSmart ? {match, rules} : null, ids: include ? ids : []});
      source.value = {type: 'collection', id};
    }
    await reloadCollections();
    close();
  };
  return html`<${Modal} title=${edit ? t('Edit Smart Collection') : isSmart ? t('New Smart Collection') : t('New Collection')} onClose=${close} width=${isSmart ? 620 : 420} buttons=${html`
      <span class="sp"></span><button class="btn" onClick=${close}>${t('Cancel')}</button>
      <button class="btn primary" disabled=${!name.trim()} onClick=${ok}>${edit ? t('Save') : t('Create')}</button>`}>
    <div class="grid2">
      <span>${t('Name')}</span><input type="text" value=${name} onInput=${e => setName(e.target.value)} onKeyDown=${e => {e.stopPropagation(); if (e.key === 'Enter' && !isSmart) ok();}} ref=${el => el && !el.dataset.f && (el.dataset.f = 1, setTimeout(() => {el.focus(); el.select();}, 30))}/>
      ${sets.length ? html`<span>${t('Inside')}</span><${Select} value=${parent} onChange=${setParent} options=${[['', t('None')], ...sets.map(s => [String(s.id), s.name])]}/>` : null}
      ${!isSmart && ids.length ? html`<span></span><${Check} label=${t('Include selected photos') + ` (${ids.length})`} checked=${include} onChange=${setInclude}/>` : null}
    </div>
    ${isSmart ? html`<div class="sec"><h3>${t('Match')} <${Select} value=${match} onChange=${setMatch} options=${[['all', t('all of the following rules')], ['any', t('any of the following rules')]]}/></h3>
      ${rules.map((r, i) => html`<${RuleRow} rule=${r} onChange=${nr => setRules(rules.map((x, j) => j === i ? nr : x))} onRemove=${() => setRules(rules.filter((_, j) => j !== i))}/>`)}
      <button class="btn sm" onClick=${() => setRules([...rules, {field: 'flag', op: 'is', value: 1}])}><${Icon} n="plus"/></button>
    </div>` : null}
  <//>`;
}

function GuideDialog() {
  const pl = lang.value === 'pl';
  return html`<${Modal} title=${pl ? 'Latent: krótka instrukcja' : 'Latent: quick guide'} onClose=${close} cls="guide" buttons=${html`<button class="btn primary" onClick=${close}>${t('Done')}</button>`}>
    ${pl ? html`
      <h2>1. Import</h2><ul><li>Włóż kartę SD albo kliknij <b>Importuj…</b> (lewy dół). Karta: tryb <b>Kopiuj</b> kopiuje zdjęcia do folderów z datą. Folder na dysku: tryb <b>Dodaj</b> zostawia pliki tam, gdzie są.</li><li>Możesz też przeciągnąć folder na okno.</li></ul>
      <h2>2. Biblioteka (G)</h2><ul><li>Strzałki przechodzą między zdjęciami. <b>P</b> wybrane, <b>X</b> odrzucone, <b>1-5</b> gwiazdki, <b>6-9</b> kolory.</li><li>Po lewej foldery i kolekcje, po prawej szybkie wywołanie, słowa kluczowe i metadane. <b>\\</b> pokazuje pasek filtrów.</li></ul>
      <h2>3. Wywołanie (D)</h2><ul><li>Po prawej panele jak w Lightroomie: Podstawowe, Krzywa, Mieszacz kolorów, Gradacja, Szczegóły, Obiektyw, Efekty. Podwójne kliknięcie suwaka go resetuje, Alt przy przeciąganiu daje precyzję.</li><li>Po lewej presety: najedź, żeby zobaczyć podgląd, kliknij, żeby nałożyć, suwak <b>Ilość</b> zmienia siłę. Historia i migawki są niżej.</li><li><b>R</b> kadrowanie, <b>W</b> pipeta balansu bieli, <b>\\</b> przed / po, <b>J</b> przepalenia.</li></ul>
      <h2>4. Eksport</h2><ul><li><b>Eksportuj…</b> (Shift+Ctrl+E): format, rozmiar, wyostrzenie, znak wodny i ramka „Shot on”. Gotowe ustawienia po lewej, np. Instagram.</li></ul>
      <h2>Bezpieczeństwo zdjęć</h2><ul><li>Oryginały nigdy nie są zmieniane. Edycje leżą w katalogu i w plikach .xmp obok zdjęć, więc Lightroom też je odczyta.</li></ul>
      <p class="muted">${t('All shortcuts')}: ${mod}/</p>` : html`
      <h2>1. Import</h2><ul><li>Insert an SD card or click <b>Import…</b> (bottom left). Cards use <b>Copy</b> into dated folders. Folders on disk use <b>Add</b> and stay where they are.</li><li>You can also drop a folder onto the window.</li></ul>
      <h2>2. Library (G)</h2><ul><li>Arrow keys move between photos. <b>P</b> pick, <b>X</b> reject, <b>1-5</b> stars, <b>6-9</b> colour labels.</li><li>Folders and collections on the left; quick develop, keywords and metadata on the right. <b>\\</b> shows the filter bar.</li></ul>
      <h2>3. Develop (D)</h2><ul><li>Panels on the right work like Lightroom. Double-click a slider to reset it, hold Alt while dragging for fine steps.</li><li>Presets on the left: hover to preview, click to apply, <b>Amount</b> scales them. History and snapshots sit below.</li><li><b>R</b> crop, <b>W</b> white balance picker, <b>\\</b> before / after, <b>J</b> clipping.</li></ul>
      <h2>4. Export</h2><ul><li><b>Export…</b> (⇧⌘E): format, size, sharpening, watermark and the “Shot on” frame. Ready presets on the left.</li></ul>
      <h2>Your originals are safe</h2><ul><li>Originals are never changed. Edits live in the catalog and in .xmp sidecars, so Lightroom can read them too.</li></ul>
      <p class="muted">${t('All shortcuts')}: ${mod}/</p>`}
  <//>`;
}

function AboutDialog() {
  const inf = info.value || {};
  return html`<${Modal} onClose=${close} width=${360} buttons=${html`<button class="btn" onClick=${() => api.invoke('shell:site')}>${t('Website')}</button><span class="sp"></span><button class="btn primary" onClick=${close}>OK</button>`}>
    <div style="text-align:center;padding:14px 0 6px">
      <div style="font-size:26px;font-weight:300;letter-spacing:.02em;color:var(--tx)">Latent</div>
      <div class="muted" style="margin-top:4px">${t('Version')} ${inf.version || ''} · ${inf.platform === 'darwin' ? 'macOS' : 'Windows'} ${inf.arch || ''}</div>
      <div class="muted" style="margin-top:14px">gzowo labs</div>
    </div>
  <//>`;
}

export function Dialogs() {
  const d = dialog.value;
  if (!d) return null;
  const p = d.props || {};
  switch (d.type) {
    case 'import': return html`<${ImportDialog} ...${p}/>`;
    case 'export': return html`<${ExportDialog} ...${p}/>`;
    case 'prefs': return html`<${PrefsDialog}/>`;
    case 'keys': return html`<${KeysDialog}/>`;
    case 'copy': return html`<${CopyDialog} ...${p}/>`;
    case 'newPreset': return html`<${NewPresetDialog}/>`;
    case 'collection': return html`<${CollectionDialog} ...${p}/>`;
    case 'guide': return html`<${GuideDialog}/>`;
    case 'about': return html`<${AboutDialog}/>`;
    case 'prompt': return html`<${PromptDialog} ...${p}/>`;
    default: return null;
  }
}

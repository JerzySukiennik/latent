// Latent: Library module. Catalog, folders and collections on the left; grid, loupe, compare and survey in the centre; quick develop, keywords and metadata on the right; the shared filmstrip.
import {html, useRef, useEffect, useState, useMemo, batch} from './h.js';
import {Icon} from './icons.js';
import {Panel, Select, Stars, FlagIcon, openMenu, prompt} from './widgets.js';
import {t, photosCount} from './i18n.js';
import {Histogram} from './panels.js';
import {
  api, cat, images, byId, folders, collections, members, keywords, imageKw, lastImport, module, libView, source, filterOn, filterBar, FILTER0, filter, sort, selection, active,
  thumbSize, infoOverlay, dialog, isRawRow, LABELS, LABEL_KEYS, sep, isMac, mod, toast, setUi, prefs, sourceRows, visible, filterActive, activeRow, selectedIds, targetIds,
  selectOnly, clickSelect, setRating, setFlag, setLabel, toggleQuick, setMetaField, removePhotos, setKeywords, addToCollection, removeFromCollection, reloadFolders,
  reloadCollections, reloadKeywords, keywordsOf, sourceLabel, previewUrl, fmtExif, fmtDate, fmtSize, fmtShutter, deviceName, fullSettings, diffSettings, patchRows, addRows, refreshRows, setProgress,
} from './store.js';
import {dev, rotate, copySettings, pasteSettings, applyPresetTo, toggleBW} from './devstate.js';
import {decodeRow} from './devview.js';
import {enqueue, withRenderer, prioritize} from './previews.js';
import {presets, presetGroups} from './presetstore.js';
import {WB_PRESETS} from '../engine/color.js';
import {SCHEMA} from '../engine/develop.js';

export const grid = {cols: 1};

const histCache = new Map();
function useThumbHist(row) {
  const url = previewUrl(row, 't');
  const [h, setH] = useState(null);
  useEffect(() => {
    if (!url) {setH(null); return;}
    if (histCache.has(url)) {setH(histCache.get(url)); return;}
    let dead = false;
    const img = new Image();
    img.onload = () => {
      if (dead) return;
      const k = Math.min(1, 180 / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * k)), hh = Math.max(1, Math.round(img.height * k));
      const c = new OffscreenCanvas(w, hh);
      const x = c.getContext('2d');
      x.drawImage(img, 0, 0, w, hh);
      const d = x.getImageData(0, 0, w, hh).data;
      const r = new Float32Array(256), g = new Float32Array(256), b = new Float32Array(256), l = new Float32Array(256);
      let lo = 0, hi = 0;
      for (let i = 0; i < d.length; i += 4) {
        r[d[i]]++; g[d[i + 1]]++; b[d[i + 2]]++;
        l[Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])]++;
        if (Math.max(d[i], d[i + 1], d[i + 2]) >= 254) hi++;
        if (Math.min(d[i], d[i + 1], d[i + 2]) <= 1) lo++;
      }
      const res = {r, g, b, l, clipLow: lo / (w * hh), clipHigh: hi / (w * hh)};
      histCache.set(url, res);
      if (histCache.size > 300) histCache.delete(histCache.keys().next().value);
      setH(res);
    };
    img.src = url;
    return () => {dead = true;};
  }, [url]);
  return h;
}

export function invalidateDev(ids) {
  const r = dev.row.value;
  if (r && ids.includes(r.id)) dev.settings.value = null;
}

export async function modifyMany(ids, fn, name) {
  const items = [];
  for (const id of ids) {
    const row = byId.value.get(id);
    if (!row) continue;
    const cur = fullSettings(row, await cat('getSettings', id), null);
    const n = await fn(cur, row);
    if (!n) continue;
    items.push({id, settings: diffSettings(row, n), name});
  }
  if (!items.length) return;
  await cat('setSettingsMany', items);
  const m = new Map(items.map(i => [i.id, i]));
  patchRows([...m.keys()], r => ({edited: Object.keys(m.get(r.id).settings).length ? 1 : 0, edited_at: new Date().toISOString()}));
  invalidateDev([...m.keys()]);
  enqueue([...m.keys()], {standard: true, front: true});
}

const FLIP = {1: 2, 2: 1, 3: 4, 4: 3, 5: 6, 6: 5, 7: 8, 8: 7};
export function flipSettings(s) {
  const o = s.Orientation && s.Orientation > 0 ? s.Orientation : 1;
  return {...s, Orientation: FLIP[o], CropLeft: 1 - (s.CropRight ?? 1), CropRight: 1 - (s.CropLeft ?? 0), CropAngle: -(s.CropAngle || 0)};
}

export async function makeVirtualCopy(ids = targetIds()) {
  const made = [];
  for (const id of ids) {
    const nid = await cat('virtualCopy', id);
    if (nid) made.push(nid);
  }
  if (!made.length) return;
  await addRows(made);
  enqueue(made, {standard: true, front: true});
  selectOnly(made[made.length - 1]);
  toast(t('Virtual copy created'));
}

export function revealPhoto(id = active.value) {
  const r = byId.value.get(id);
  if (r) api.invoke('shell:reveal', r.path);
}

export function photoMenu(e, id) {
  if (!selection.value.has(id)) selectOnly(id);
  else active.value = id;
  const ids = targetIds();
  const row = byId.value.get(id);
  const n = ids.length;
  const cols = collections.value.filter(c => c.kind === 'collection');
  openMenu(e, [
    {label: t('Open in Develop'), action: () => {module.value = 'develop';}, key: 'D'},
    {label: t('Open in Loupe'), action: () => {module.value = 'library'; libView.value = 'loupe';}, key: 'E'},
    '-',
    {label: t('Picked'), action: () => setFlag(ids, 1), key: 'P'},
    {label: t('Unflagged'), action: () => setFlag(ids, 0), key: 'U'},
    {label: t('Rejected'), action: () => setFlag(ids, -1), key: 'X'},
    '-',
    ...[0, 1, 2, 3, 4, 5].map(r => ({label: r ? '★'.repeat(r) : t('No rating'), action: () => setRating(ids, r), key: String(r)})),
    '-',
    ...LABEL_KEYS.map((l, i) => ({label: t(l), action: () => setLabel(ids, l), key: i < 4 ? String(6 + i) : ''})),
    '-',
    {label: t('Rotate Left'), action: () => rotate(-1, ids), key: mod + '['},
    {label: t('Rotate Right'), action: () => rotate(1, ids), key: mod + ']'},
    {label: t('Create Virtual Copy'), action: () => makeVirtualCopy(ids)},
    {label: t('Convert to Black & White'), action: () => toggleBW(), key: 'V'},
    '-',
    {label: t('Copy Settings…'), action: () => {dialog.value = {type: 'copy', props: {mode: 'copy'}};}},
    {label: t('Paste Settings'), action: () => pasteSettings(ids)},
    {label: t('Reset All Settings'), action: () => modifyMany(ids, (cur, r) => fullSettings(r, {Orientation: cur.Orientation}, null), 'Reset')},
    '-',
    {label: row?.quick ? t('Remove from Quick Collection') : t('Add to Quick Collection'), action: () => toggleQuick(ids), key: 'B'},
    ...cols.slice(0, 12).map(c => ({label: `${t('Add to')} „${c.name}”`, action: () => addToCollection(c.id, ids).then(() => toast(t('Added to collection')))})),
    source.value.type === 'collection' && collections.value.find(c => c.id === source.value.id)?.kind === 'collection'
      ? {label: t('Remove from this Collection'), action: () => removeFromCollection(source.value.id, ids)} : null,
    {label: t('New Collection…'), action: () => {dialog.value = {type: 'collection', props: {kind: 'collection', ids}};}},
    '-',
    {label: isMac ? t('Show in Finder') : t('Show in Explorer'), action: () => revealPhoto(id), key: mod + 'R'},
    {label: n > 1 ? t('Export {0} Photos…', n) : t('Export…'), action: () => {dialog.value = {type: 'export'};}},
    '-',
    {label: t('Remove from Catalog'), action: () => removePhotos(ids)},
    {label: t('Move to Trash'), action: () => removePhotos(ids, true)},
  ]);
}

let dragIds = null;
function dragStart(e, id) {
  const ids = selection.value.has(id) ? selectedIds.value : [id];
  dragIds = ids;
  e.dataTransfer.effectAllowed = 'copy';
  e.dataTransfer.setData('text/x-latent', JSON.stringify(ids));
}
const isPhotoDrag = e => e.dataTransfer?.types?.includes('text/x-latent');

function CatalogPanel() {
  const all = images.value;
  const src = source.value;
  const counts = useMemo(() => {
    let quick = 0, missing = 0, edited = 0, imp = 0;
    const li = lastImport.value?.id;
    for (const r of all) {if (r.quick) quick++; if (r.missing) missing++; if (r.edited) edited++; if (li != null && r.import_id === li) imp++;}
    return {quick, missing, edited, imp};
  }, [all, lastImport.value]);
  const item = (type, label, icon, n, extra = {}) => html`<div class=${'it' + (src.type === type ? ' cur' : '')} onClick=${() => {source.value = {type};}} ...${extra}>
    <${Icon} n=${icon}/><span class="n">${label}</span><span class="v">${n}</span></div>`;
  return html`<${Panel} id="catalog" title=${t('Catalog')} side="left">
    <div class="list">
      ${item('all', t('All Photographs'), 'all', all.length)}
      ${item('quick', t('Quick Collection') + ' +', 'quick', counts.quick, {
        onDragOver: e => {if (isPhotoDrag(e)) e.preventDefault();},
        onDrop: e => {e.preventDefault(); const ids = JSON.parse(e.dataTransfer.getData('text/x-latent') || '[]'); cat('update', ids, {quick: 1}).then(() => patchRows(ids, {quick: 1}));},
        onContextMenu: e => openMenu(e, [{label: t('Clear Quick Collection'), action: async () => {const ids = all.filter(r => r.quick).map(r => r.id); await cat('update', ids, {quick: 0}); patchRows(ids, {quick: 0});}}]),
      })}
      ${lastImport.value ? item('import', t('Previous Import'), 'import', counts.imp) : null}
      ${item('edited', t('Edited'), 'edited', counts.edited)}
      ${counts.missing ? item('missing', t('Missing Photos'), 'info', counts.missing) : null}
    </div>
  <//>`;
}

function buildFolderTree(list, missingFolders) {
  const root = {name: '', path: '', kids: new Map(), folder: null};
  for (const f of list) {
    const segs = f.path.split(sep);
    let n = root;
    for (let i = 0; i < segs.length; i++) {
      if (i === 0 && segs[0] === '') continue;
      const p = segs.slice(0, i + 1).join(sep) || sep;
      if (!n.kids.has(segs[i])) n.kids.set(segs[i], {name: segs[i], path: p, kids: new Map(), folder: null});
      n = n.kids.get(segs[i]);
    }
    n.folder = f;
  }
  const total = n => {n.total = (n.folder?.count || 0) + [...n.kids.values()].reduce((a, k) => a + total(k), 0); n.missing = n.folder && missingFolders.has(n.folder.id); return n.total;};
  total(root);
  let top = root;
  while (top.kids.size === 1 && !top.folder) top = [...top.kids.values()][0];
  return top === root ? [...root.kids.values()] : [top];
}

function FolderNode({n, depth, open, setOpen}) {
  const src = source.value;
  const isOpen = open[n.path] ?? depth === 0;
  const kids = [...n.kids.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric: true}));
  const cur = src.type === 'folder' && src.path === n.path;
  const menu = e => openMenu(e, [
    n.folder ? {label: t('Synchronize Folder…'), action: () => syncFolder(n.path)} : null,
    {label: isMac ? t('Show in Finder') : t('Show in Explorer'), action: () => api.invoke('shell:openPath', n.path)},
    n.folder ? {label: t('Update Folder Location…'), action: () => relocate(n)} : null,
    '-',
    {label: t('Remove…'), action: () => removeFolderNode(n)},
  ]);
  return html`<div class=${'it' + (cur ? ' cur' : '') + (n.missing ? ' miss' : '')} style=${`padding-left:${8 + depth * 12}px`} onClick=${() => {source.value = {type: 'folder', path: n.path, recursive: true};}} onContextMenu=${menu}
      onDragOver=${e => isPhotoDrag(e) && e.preventDefault()} title=${n.path}>
    ${kids.length ? html`<span class="tri" style=${`transform:rotate(${isOpen ? 90 : 0}deg);transition:transform .15s;flex:none`} onClick=${e => {e.stopPropagation(); setOpen({...open, [n.path]: !isOpen});}}><${Icon} n="tri"/></span>` : html`<span style="width:8px;flex:none"></span>`}
    <${Icon} n="folder"/><span class="n">${n.name || n.path}</span><span class="v">${n.total}</span>
  </div>
  ${isOpen ? kids.map(k => html`<${FolderNode} n=${k} depth=${depth + 1} open=${open} setOpen=${setOpen}/>`) : null}`;
}

async function relocate(n) {
  const p = await api.invoke('dialog:folder', {title: t('Update Folder Location…'), defaultPath: n.path});
  if (!p?.[0]) return;
  await cat('relocateFolder', n.folder.id, p[0]);
  const ids = images.value.filter(r => r.folder_id === n.folder.id).map(r => r.id);
  await refreshRows(ids);
  await reloadFolders();
  enqueue(ids);
}

async function removeFolderNode(n) {
  const ids = [];
  const walk = x => {if (x.folder) ids.push(x.folder.id); for (const k of x.kids.values()) walk(k);};
  walk(n);
  const r = await api.invoke('dialog:confirm', {message: t('Remove this folder and its photos from the catalog? The files stay on disk.'), detail: n.path, buttons: [t('Remove'), t('Cancel')], type: 'warning'});
  if (r !== 0) return;
  let gone = [];
  for (const fid of ids) gone = gone.concat(await cat('removeFolder', fid));
  await api.invoke('previews:delete', gone);
  const g = new Set(gone);
  images.value = images.value.filter(x => !g.has(x.id));
  await reloadFolders();
  if (source.value.type === 'folder' && source.value.path.startsWith(n.path)) source.value = {type: 'all'};
}

export async function syncFolder(p) {
  const r = await api.invoke('folder:sync', p);
  const ids = images.value.filter(x => x.path.startsWith(p + sep) && x.path.lastIndexOf(sep) === p.length).map(x => x.id);
  await refreshRows(ids);
  if (r.fresh.length) dialog.value = {type: 'import', props: {files: r.fresh, mode: 'add'}};
  else toast(r.missing.length ? `${t('Missing Photos')}: ${r.missing.length}` : t('Folder is up to date'));
}

function FoldersPanel() {
  const fl = folders.value;
  const missingFolders = useMemo(() => new Set(images.value.filter(r => r.missing).map(r => r.folder_id)), [images.value]);
  const tree = useMemo(() => buildFolderTree(fl, missingFolders), [fl, missingFolders]);
  const open = prefs.value.ui?.folderOpen || {};
  const setOpen = o => setUi({folderOpen: o});
  return html`<${Panel} id="folders" title=${t('Folders')} side="left" acts=${html`<button class="ib" onClick=${() => {dialog.value = {type: 'import'};}} data-tip=${t('Import…')}><${Icon} n="plus"/></button>`}>
    <div class="list">
      ${tree.length ? tree.map(n => html`<${FolderNode} n=${n} depth=${0} open=${open} setOpen=${setOpen}/>`) : html`<div class="it muted" style="pointer-events:none">${t('No folders yet')}</div>`}
    </div>
  <//>`;
}

function CollectionNode({c, depth, all}) {
  const src = source.value;
  const [drop, setDrop] = useState(false);
  const kids = all.filter(x => x.parent_id === c.id);
  const isSet = c.kind === 'set';
  const open = prefs.value.ui?.collOpen || {};
  const isOpen = open[c.id] ?? true;
  const count = c.kind === 'smart' ? null : (members.value.get(c.id)?.size || 0);
  const cur = src.type === 'collection' && src.id === c.id;
  const menu = e => openMenu(e, [
    isSet ? {label: t('New Collection…'), action: () => {dialog.value = {type: 'collection', props: {kind: 'collection', parent_id: c.id}};}} : null,
    isSet ? {label: t('New Smart Collection…'), action: () => {dialog.value = {type: 'collection', props: {kind: 'smart', parent_id: c.id}};}} : null,
    c.kind === 'smart' ? {label: t('Edit Smart Collection…'), action: () => {dialog.value = {type: 'collection', props: {edit: c}};}} : null,
    {label: t('Rename'), action: async () => {const n = await prompt({title: t('Rename'), label: t('Name'), value: c.name}); if (n) {await cat('updateCollection', c.id, {name: n}); reloadCollections();}}},
    {label: t('Delete'), action: async () => {
      const r = await api.invoke('dialog:confirm', {message: t('Delete this collection? Photos stay in the catalog.'), detail: c.name, buttons: [t('Delete'), t('Cancel')]});
      if (r === 0) {await cat('deleteCollection', c.id); await reloadCollections(); if (cur) source.value = {type: 'all'};}
    }},
  ]);
  const smartCount = c.kind === 'smart' && cur ? sourceRows.value.length : null;
  return html`<div class=${'it' + (cur ? ' cur' : '') + (drop ? ' drop' : '')} style=${`padding-left:${8 + depth * 12}px`}
      onClick=${() => {if (isSet) setUi({collOpen: {...open, [c.id]: !isOpen}}); else source.value = {type: 'collection', id: c.id};}}
      onContextMenu=${menu}
      onDragOver=${e => {if (c.kind === 'collection' && isPhotoDrag(e)) {e.preventDefault(); setDrop(true);}}} onDragLeave=${() => setDrop(false)}
      onDrop=${e => {e.preventDefault(); setDrop(false); const ids = JSON.parse(e.dataTransfer.getData('text/x-latent') || '[]'); if (ids.length) addToCollection(c.id, ids).then(() => toast(`${t('Added to collection')}: ${photosCount(ids.length)}`));}}>
    ${isSet ? html`<span class="tri" style=${`transform:rotate(${isOpen ? 90 : 0}deg);flex:none`}><${Icon} n="tri"/></span>` : null}
    <${Icon} n=${isSet ? 'folder' : c.kind === 'smart' ? 'smart' : 'coll'}/><span class="n">${c.name}</span><span class="v">${count ?? smartCount ?? ''}</span>
  </div>
  ${isSet && isOpen ? kids.map(k => html`<${CollectionNode} c=${k} depth=${depth + 1} all=${all}/>`) : null}`;
}

function CollectionsPanel() {
  const all = collections.value;
  const roots = all.filter(c => !c.parent_id || !all.some(x => x.id === c.parent_id));
  const add = e => openMenu(e, [
    {label: t('New Collection…'), action: () => {dialog.value = {type: 'collection', props: {kind: 'collection', ids: selectedIds.value}};}},
    {label: t('New Smart Collection…'), action: () => {dialog.value = {type: 'collection', props: {kind: 'smart'}};}},
    {label: t('New Collection Set…'), action: async () => {const n = await prompt({title: t('New Collection Set…'), label: t('Name'), value: t('Collection Set')}); if (n) {await cat('createCollection', {name: n, kind: 'set'}); reloadCollections();}}},
  ]);
  return html`<${Panel} id="collections" title=${t('Collections')} side="left" acts=${html`<button class="ib" onClick=${add} data-tip=${t('New Collection…')}><${Icon} n="plus"/></button>`}>
    <div class="list">
      ${roots.length ? roots.map(c => html`<${CollectionNode} c=${c} depth=${0} all=${all}/>`) : html`<div class="it muted" style="pointer-events:none">${t('No collections yet')}</div>`}
    </div>
  <//>`;
}

function LibNavigator() {
  const row = activeRow.value;
  const url = previewUrl(row, 'p') || previewUrl(row, 't');
  return html`<${Panel} id="lnav" title=${t('Navigator')} side="left">
    <div class="nav" style="padding:0"><div class="box">${url ? html`<img src=${url} draggable="false"/>` : html`<div style="aspect-ratio:1.5"></div>`}</div></div>
  <//>`;
}

export function LibraryLeft() {
  return html`<div class="left">
    <div class="scroll">
      <${LibNavigator}/>
      <${CatalogPanel}/>
      <${FoldersPanel}/>
      <${CollectionsPanel}/>
    </div>
    <div class="foot">
      <button class="btn" onClick=${() => {dialog.value = {type: 'import'};}}>${t('Import…')}</button>
      <button class="btn" onClick=${() => {dialog.value = {type: 'export'};}} disabled=${!targetIds().length}>${t('Export…')}</button>
    </div>
  </div>`;
}

function FilterBar() {
  const f = filter.value;
  const set = p => {filter.value = {...filter.value, ...p}; filterOn.value = true;};
  return html`<div class="filterbar">
    <div class="grp"><span class="lbl">${t('Text')}</span>
      <input type="search" placeholder=${t('Search')} value=${f.text} onInput=${e => set({text: e.target.value})} onKeyDown=${e => {e.stopPropagation(); if (e.key === 'Escape') e.target.blur();}} id="filter-text"/></div>
    <div class="grp"><span class="lbl">${t('Flag')}</span>
      <${Select} value=${f.flag} options=${[['any', t('Any')], ['picked', t('Picked')], ['unflagged', t('Unflagged')], ['notRejected', t('Not rejected')], ['rejected', t('Rejected')]]} onChange=${v => set({flag: v})}/></div>
    <div class="grp"><span class="lbl">${t('Rating')}</span>
      <${Select} value=${f.ratingOp} options=${[['>=', '≥'], ['=', '='], ['<=', '≤']]} onChange=${v => set({ratingOp: v})}/>
      <${Stars} value=${f.rating} onSet=${n => set({rating: n})}/></div>
    <div class="grp"><span class="lbl">${t('Label')}</span>
      <div class="lbls">${[...LABEL_KEYS, 'none'].map(l => html`<button class=${f.labels.includes(l) ? 'on' : ''} style=${`background:${LABELS[l] || 'transparent'};${l === 'none' ? 'border:1px solid var(--line2)' : ''}`}
        onClick=${() => set({labels: f.labels.includes(l) ? f.labels.filter(x => x !== l) : [...f.labels, l]})} data-tip=${l === 'none' ? t('No label') : t(l)}></button>`)}</div></div>
    <div class="grp"><span class="lbl">${t('Edits')}</span>
      <${Select} value=${f.edited} options=${[['any', t('Any')], ['yes', t('Edited')], ['no', t('Unedited')]]} onChange=${v => set({edited: v})}/></div>
    <div class="grp"><span class="lbl">${t('Type')}</span>
      <${Select} value=${f.kind} options=${[['any', t('Any')], ['raw', 'RAW'], ['jpeg', 'JPEG'], ['heic', 'HEIC'], ['tiff', 'TIFF'], ['other', t('Other')]]} onChange=${v => set({kind: v})}/></div>
    <span style="flex:1"></span>
    <button class="btn sm" onClick=${() => {filter.value = {...FILTER0};}} disabled=${!filterActive.value}>${t('None')}</button>
    <button class=${'ib' + (filterOn.value ? ' on' : '')} onClick=${() => {filterOn.value = !filterOn.value;}} data-tip=${t('Enable Filters') + ` (${mod}L)`}><${Icon} n="filter"/></button>
  </div>`;
}

function useBox(ref) {
  const [box, setBox] = useState({w: 0, h: 0, top: 0, left: 0});
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const upd = () => setBox(b => (b.w === el.clientWidth && b.h === el.clientHeight && b.top === el.scrollTop && b.left === el.scrollLeft) ? b : {w: el.clientWidth, h: el.clientHeight, top: el.scrollTop, left: el.scrollLeft});
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    el.addEventListener('scroll', upd, {passive: true});
    upd();
    return () => {ro.disconnect(); el.removeEventListener('scroll', upd);};
  }, []);
  return box;
}

let pendingSelect = null;
function cellDown(e, id) {
  if (e.button !== 0) return;
  pendingSelect = null;
  if (!e.shiftKey && !e.metaKey && !e.ctrlKey && selection.value.has(id) && selection.value.size > 1) {pendingSelect = id; active.value = id; return;}
  clickSelect(id, e);
}
function cellClick(e, id) {
  if (pendingSelect === id) {pendingSelect = null; selectOnly(id);}
}

function Cell({r, i, x, y, w, h}) {
  const sel = selection.value.has(r.id);
  const act = active.value === r.id;
  const url = previewUrl(r, 't');
  return html`<div class=${'cell' + (sel ? ' sel' : '') + (act ? ' act' : '') + (r.flag === -1 ? ' rej' : '') + (r.missing ? ' missing' : '')}
      style=${`left:${x}px;top:${y}px;width:${w}px;height:${h}px`} draggable="true" onDragStart=${e => {pendingSelect = null; dragStart(e, r.id);}}
      onMouseDown=${e => cellDown(e, r.id)} onClick=${e => cellClick(e, r.id)} onDblClick=${() => {selectOnly(r.id); libView.value = 'loupe';}} onContextMenu=${e => photoMenu(e, r.id)}>
    ${url ? html`<img src=${url} loading="lazy" decoding="async" draggable="false"/>` : html`<div class="ph0"></div>`}
    <span class="n">${i + 1}</span>
    <span class="nm">${r.name}${r.copy_name ? ` · ${r.copy_name}` : ''}</span>
    <span class="tr">${r.master_id ? html`<span data-tip=${t('Virtual copy')}><${Icon} n="vcopy"/></span>` : null}${r.edited ? html`<span data-tip=${t('Edited')}><${Icon} n="edited"/></span>` : null}${r.quick ? html`<span data-tip=${t('Quick Collection')}><${Icon} n="quick"/></span>` : null}</span>
    <div class="bot">
      <${FlagIcon} flag=${r.flag} onClick=${e => {e.stopPropagation(); setFlag(selection.value.has(r.id) ? targetIds() : [r.id], r.flag === 1 ? 0 : 1);}}/>
      <${Stars} value=${r.rating} onSet=${n => setRating(selection.value.has(r.id) ? targetIds() : [r.id], n)}/>
      <span class="sp"></span><span class="ext">${r.ext.toUpperCase()}</span>
    </div>
    ${r.label ? html`<i class="lab" style=${`background:${LABELS[r.label]}`}></i>` : null}
  </div>`;
}

function Grid() {
  const ref = useRef(null);
  const box = useBox(ref);
  const rows = visible.value;
  const size = thumbSize.value;
  const pad = 8;
  const cols = Math.max(1, Math.floor((box.w - pad * 2) / size));
  const cw = Math.floor((box.w - pad * 2) / cols);
  const chh = Math.round(cw * 0.92);
  grid.cols = cols;
  const nrows = Math.ceil(rows.length / cols);
  const r0 = Math.max(0, Math.floor(box.top / chh) - 2), r1 = Math.min(nrows, Math.ceil((box.top + box.h) / chh) + 2);
  const act = active.value;
  useEffect(() => {
    const el = ref.current;
    if (!el || act == null) return;
    const idx = rows.findIndex(r => r.id === act);
    if (idx < 0) return;
    const top = pad + Math.floor(idx / cols) * chh;
    if (top < el.scrollTop) el.scrollTop = top - pad;
    else if (top + chh > el.scrollTop + el.clientHeight) el.scrollTop = top + chh - el.clientHeight + pad;
  }, [act, cols, chh]);
  useEffect(() => {
    const ids = [];
    for (let i = r0 * cols; i < Math.min(rows.length, r1 * cols); i++) if (!rows[i].preview_ver) ids.push(rows[i].id);
    if (ids.length) prioritize(ids);
  }, [r0, r1, cols, rows]);
  const cells = [];
  for (let i = r0 * cols; i < Math.min(rows.length, r1 * cols); i++) {
    const rr = Math.floor(i / cols), cc = i % cols;
    cells.push(html`<${Cell} key=${rows[i].id} r=${rows[i]} i=${i} x=${pad + cc * cw} y=${pad + rr * chh} w=${cw - 4} h=${chh - 4}/>`);
  }
  return html`<div class="gridwrap" ref=${ref} onMouseDown=${e => {if (e.target === e.currentTarget || e.target.classList.contains('gridin')) selectOnly(null);}}>
    <div class="gridin" style=${`height:${pad * 2 + nrows * chh}px`}>${cells}</div>
  </div>`;
}

function Loupe() {
  const r = activeRow.value;
  const [z, setZ] = useState(null);
  useEffect(() => setZ(null), [r?.id]);
  if (!r) return html`<div class="empty"><h2>${t('No photo selected')}</h2></div>`;
  const url = previewUrl(r, 'p') || previewUrl(r, 't');
  const lvl = infoOverlay.value;
  const click = e => {
    const im = e.currentTarget.querySelector('img');
    if (!im) return;
    if (z) {setZ(null); return;}
    const b = im.getBoundingClientRect();
    const k = Math.max(1, (im.naturalWidth || b.width) / b.width);
    setZ({k, ox: (e.clientX - b.left) / b.width * 100, oy: (e.clientY - b.top) / b.height * 100});
  };
  const move = e => {
    if (!z) return;
    const b = e.currentTarget.getBoundingClientRect();
    setZ({...z, ox: (e.clientX - b.left) / b.width * 100, oy: (e.clientY - b.top) / b.height * 100});
  };
  return html`<div class="loupe" style=${`cursor:${z ? 'zoom-out' : 'zoom-in'}`} onClick=${click} onMouseMove=${move} onContextMenu=${e => photoMenu(e, r.id)}>
    ${url ? html`<img src=${url} draggable="false" style=${z ? `transform:scale(${z.k});transform-origin:${z.ox}% ${z.oy}%` : ''}/>` : html`<span class="muted">${t('Building preview…')}</span>`}
    ${lvl ? html`<div class="stage" style="position:absolute;inset:0;background:none;pointer-events:none"><div class="infobox"><b>${r.name}${r.copy_name ? ` · ${r.copy_name}` : ''}</b><br/>
      ${lvl === 1 ? html`${fmtDate(r.captured)}<br/>${r.width && r.height ? `${r.width} × ${r.height}` : ''}` : html`${deviceName(r)}${r.lens ? ` · ${r.lens}` : ''}<br/>${fmtExif(r).join('  ')}`}</div></div>` : null}
  </div>`;
}

function Compare() {
  const sel = selectedIds.value;
  const a = active.value;
  const vis = visible.value;
  let b = sel.find(id => id !== a);
  if (b == null) {const i = vis.findIndex(r => r.id === a); b = vis[i + 1]?.id ?? vis[i - 1]?.id;}
  const pane = (id, cap) => {
    const r = byId.value.get(id);
    if (!r) return html`<div></div>`;
    return html`<div class=${id === a ? 'act' : ''} onClick=${() => {active.value = id;}} onContextMenu=${e => photoMenu(e, id)}>
      ${previewUrl(r, 'p') || previewUrl(r, 't') ? html`<img src=${previewUrl(r, 'p') || previewUrl(r, 't')} draggable="false"/>` : null}
      <span class="cap">${cap} · ${r.name} ${'★'.repeat(r.rating)}</span></div>`;
  };
  if (a == null) return html`<div class="empty"><h2>${t('Select two photos to compare')}</h2></div>`;
  return html`<div class="compare">${pane(a, t('Select'))}${pane(b, t('Candidate'))}</div>`;
}

function Survey() {
  const sel = selectedIds.value;
  const ids = sel.length > 1 ? sel : visible.value.slice(0, 1).map(r => r.id);
  const n = ids.length;
  const ref = useRef(null);
  const box = useBox(ref);
  let best = 1, bestS = 0;
  for (let c = 1; c <= n; c++) {
    const rows = Math.ceil(n / c);
    const s = Math.min((box.w - 32) / c / 1.5, (box.h - 32) / rows);
    if (s > bestS) {bestS = s; best = c;}
  }
  return html`<div class="survey" ref=${ref} style=${`grid-template-columns:repeat(${best},1fr);grid-auto-rows:1fr`}>
    ${ids.map(id => {
      const r = byId.value.get(id);
      if (!r) return null;
      return html`<div class=${id === active.value ? 'act' : ''} onClick=${() => {active.value = id;}} onContextMenu=${e => photoMenu(e, id)}>
        ${previewUrl(r, 'p') || previewUrl(r, 't') ? html`<img src=${previewUrl(r, 'p') || previewUrl(r, 't')} draggable="false"/>` : null}
        <span class="cap">${r.name} ${'★'.repeat(r.rating)}</span>
        ${n > 1 ? html`<button class="ib" style="position:absolute;right:4px;top:4px;background:rgba(0,0,0,.5);color:#fff" onClick=${e => {e.stopPropagation(); const s = new Set(selection.value); s.delete(id); batch(() => {selection.value = s; if (active.value === id) active.value = [...s][0] ?? null;});}} data-tip=${t('Deselect')}><${Icon} n="close"/></button>` : null}
      </div>`;
    })}
  </div>`;
}

function EmptyLibrary() {
  const none = !images.value.length;
  return html`<div class="empty">
    <h2>${none ? t('Import photos to get started') : filterActive.value ? t('No photos match the filter') : t('No photos here')}</h2>
    ${none ? html`<span>${t('Pick a memory card or a folder. You can also drop a folder onto this window.')}</span>
      <button class="btn primary" onClick=${() => {dialog.value = {type: 'import'};}}>${t('Import…')}</button>` : filterActive.value ? html`<button class="btn" onClick=${() => {filter.value = {...FILTER0};}}>${t('Clear filter')}</button>` : null}
  </div>`;
}

function LibToolbar() {
  const v = libView.value;
  const r = activeRow.value;
  const s = sort.value;
  const ids = targetIds();
  const vb = (k, icon, tip) => html`<button class=${'ib' + (v === k ? ' on' : '')} onClick=${() => {libView.value = k;}} data-tip=${tip}><${Icon} n=${icon}/></button>`;
  return html`<div class="toolbar">
    ${vb('grid', 'grid', t('Grid') + ' (G)')}${vb('loupe', 'loupe', t('Loupe') + ' (E)')}${vb('compare', 'compare', t('Compare') + ' (C)')}${vb('survey', 'survey', t('Survey') + ' (N)')}
    ${v === 'grid' ? html`<span class="lab">${t('Sort')}</span>
      <${Select} value=${s.key} options=${[['captured', t('Capture Time')], ['added', t('Added Order')], ['name', t('File Name')], ['rating', t('Rating')], ['edited', t('Edit Time')]]} onChange=${k => {sort.value = {...s, key: k};}}/>
      <button class="ib" onClick=${() => {sort.value = {...s, dir: -s.dir};}} data-tip=${t('Sort direction')}><${Icon} n=${s.dir > 0 ? 'sortUp' : 'sortDown'}/></button>` : null}
    <span class="sp"></span>
    ${r ? html`
      <${FlagIcon} flag=${r.flag} onClick=${() => setFlag(ids, r.flag === 1 ? 0 : 1)}/>
      <${Stars} value=${r.rating} onSet=${n => setRating(ids, n)}/>
      <span style="display:flex;gap:3px">${LABEL_KEYS.map(l => html`<i class="lbldot" style=${`background:${LABELS[l]};opacity:${r.label === l ? 1 : 0.3}`} onClick=${() => setLabel(ids, l)} data-tip=${t(l)}></i>`)}</span>
      <button class="ib" onClick=${() => rotate(-1, ids)} data-tip=${t('Rotate Left') + ` (${mod}[)`}><${Icon} n="rotL"/></button>
      <button class="ib" onClick=${() => rotate(1, ids)} data-tip=${t('Rotate Right') + ` (${mod}])`}><${Icon} n="rotR"/></button>` : null}
    ${v === 'grid' ? html`<span class="lab">${t('Thumbnails')}</span>
      <input type="range" min="110" max="420" value=${thumbSize.value} onInput=${e => {thumbSize.value = +e.target.value;}} onChange=${e => setUi({thumbSize: +e.target.value})}/>` : null}
  </div>`;
}

export function LibraryCenter() {
  const v = libView.value;
  const has = visible.value.length > 0;
  return html`<div class="center">
    ${filterBar.value ? html`<${FilterBar}/>` : null}
    <div class="stage" style="background:var(--stage)">
      ${!has ? html`<${EmptyLibrary}/>` : v === 'grid' ? html`<${Grid}/>` : v === 'loupe' ? html`<${Loupe}/>` : v === 'compare' ? html`<${Compare}/>` : html`<${Survey}/>`}
    </div>
    <${LibToolbar}/>
  </div>`;
}

function QDRow({label, onStep, big = 20, small = 5, unitBig, unitSmall}) {
  return html`<div class="row"><span class="k">${label}</span><span class="sp"></span>
    <span class="pm">
      <button onClick=${() => onStep(-big)} data-tip=${'−' + (unitBig || big)}>«</button>
      <button onClick=${() => onStep(-small)} data-tip=${'−' + (unitSmall || small)}>‹</button>
      <button onClick=${() => onStep(small)} data-tip=${'+' + (unitSmall || small)}>›</button>
      <button onClick=${() => onStep(big)} data-tip=${'+' + (unitBig || big)}>»</button>
    </span></div>`;
}

async function qdAdjust(key, delta, label) {
  const ids = targetIds();
  if (!ids.length) return;
  await modifyMany(ids, async (cur, row) => {
    const sc = SCHEMA[key];
    if (key === 'Temperature' || key === 'Tint') {
      if (!isRawRow(row)) {
        const ik = key === 'Temperature' ? 'IncrementalTemperature' : 'IncrementalTint';
        return {...cur, [ik]: Math.max(-100, Math.min(100, (cur[ik] || 0) + delta / (key === 'Temperature' ? 50 : 1))), WhiteBalance: 'Custom'};
      }
      let temp = cur.Temperature, tint = cur.Tint;
      if (cur.WhiteBalance === 'As Shot') {
        try {const src = await decodeRow(row, {half: true}); if (src.asShot) {temp = src.asShot.temp; tint = src.asShot.tint;}} catch {}
      }
      if (key === 'Temperature') temp = Math.max(SCHEMA.Temperature.min, Math.min(SCHEMA.Temperature.max, temp + delta));
      else tint = Math.max(SCHEMA.Tint.min, Math.min(SCHEMA.Tint.max, tint + delta));
      return {...cur, Temperature: Math.round(temp), Tint: Math.round(tint), WhiteBalance: 'Custom'};
    }
    return {...cur, [key]: Math.max(sc.min, Math.min(sc.max, Math.round(((cur[key] || 0) + delta) * 100) / 100))};
  }, label);
}

async function qdAutoTone() {
  const ids = targetIds();
  if (!ids.length) return;
  setProgress('autotone', {label: t('Auto Tone'), value: 0});
  let k = 0;
  await modifyMany(ids, async (cur, row) => {
    try {
      const src = await decodeRow(row, {half: true});
      const a = await withRenderer(async r => {r.setSource(src); return r.autoTone(cur);});
      setProgress('autotone', {label: t('Auto Tone'), value: ++k / ids.length});
      return {...cur, ...a};
    } catch (e) {console.warn(e); return null;}
  }, 'Auto Tone');
  setProgress('autotone', null);
}

function QuickDevelop() {
  const ids = targetIds();
  const dis = !ids.length;
  const groups = presetGroups();
  const pOpts = [['', t('Choose a preset…')], ...groups.map(([g, items]) => ({group: g, options: items.map(p => [p.id, p.name])}))];
  const wbOpts = [['', t('White Balance')], ['As Shot', t('As Shot')], ...Object.keys(WB_PRESETS).map(k => [k, t(k)])];
  return html`<${Panel} id="qd" title=${t('Quick Develop')} side="right">
    <div class="qd" style=${dis ? 'opacity:.4;pointer-events:none' : ''}>
      <div class="row"><span class="k">${t('Preset')}</span><${Select} value="" options=${pOpts} onChange=${id => {const p = presets.value.find(x => x.id === id); if (p) applyPresetTo(targetIds(), p);}}/></div>
      <div class="row"><span class="k">${t('Treatment')}</span><${Select} value="" options=${[['', '—'], ['color', t('Color')], ['bw', t('Black & White')]]}
        onChange=${v => v && modifyMany(targetIds(), cur => ({...cur, ConvertToGrayscale: v === 'bw'}), v === 'bw' ? 'Black & White' : 'Color')}/></div>
      <div class="row"><span class="k">${t('WB')}</span><${Select} value="" options=${wbOpts}
        onChange=${v => v && modifyMany(targetIds(), (cur, row) => {
          if (!isRawRow(row)) return v === 'As Shot' ? {...cur, WhiteBalance: 'As Shot', IncrementalTemperature: 0, IncrementalTint: 0} : null;
          if (v === 'As Shot') return {...cur, WhiteBalance: 'As Shot'};
          return {...cur, WhiteBalance: v, Temperature: WB_PRESETS[v][0], Tint: WB_PRESETS[v][1]};
        }, 'White Balance: ' + v)}/></div>
      <${QDRow} label=${t('Temperature')} big=${500} small=${100} onStep=${d => qdAdjust('Temperature', d, 'Temperature')}/>
      <${QDRow} label=${t('Tint')} big=${10} small=${2} onStep=${d => qdAdjust('Tint', d, 'Tint')}/>
      <div class="row"><span class="k">${t('Tone')}</span><button class="btn sm" onClick=${qdAutoTone}>${t('Auto')}</button></div>
      <${QDRow} label=${t('Exposure')} big=${1} small=${0.33} unitBig="1 EV" unitSmall="⅓ EV" onStep=${d => qdAdjust('Exposure2012', d, 'Exposure')}/>
      <${QDRow} label=${t('Contrast')} onStep=${d => qdAdjust('Contrast2012', d, 'Contrast')}/>
      <${QDRow} label=${t('Highlights')} onStep=${d => qdAdjust('Highlights2012', d, 'Highlights')}/>
      <${QDRow} label=${t('Shadows')} onStep=${d => qdAdjust('Shadows2012', d, 'Shadows')}/>
      <${QDRow} label=${t('Whites')} onStep=${d => qdAdjust('Whites2012', d, 'Whites')}/>
      <${QDRow} label=${t('Blacks')} onStep=${d => qdAdjust('Blacks2012', d, 'Blacks')}/>
      <${QDRow} label=${t('Texture')} onStep=${d => qdAdjust('Texture', d, 'Texture')}/>
      <${QDRow} label=${t('Clarity')} onStep=${d => qdAdjust('Clarity2012', d, 'Clarity')}/>
      <${QDRow} label=${t('Vibrance')} onStep=${d => qdAdjust('Vibrance', d, 'Vibrance')}/>
      <div class="row" style="margin-top:8px"><span class="sp"></span><button class="btn sm" onClick=${() => modifyMany(targetIds(), (cur, r) => fullSettings(r, {Orientation: cur.Orientation}, null), 'Reset')}>${t('Reset All')}</button></div>
    </div>
  <//>`;
}

function Keywording() {
  const ids = targetIds();
  const r = activeRow.value;
  const [txt, setTxt] = useState('');
  const kw = r ? keywordsOf(r.id) : [];
  const top = useMemo(() => [...keywords.value].sort((a, b) => b.count - a.count).slice(0, 9), [keywords.value]);
  const add = async names => {
    const list = names.split(/[,;]/).map(s => s.trim()).filter(Boolean);
    if (!list.length || !ids.length) return;
    await setKeywords(ids, list, 'add');
    setTxt('');
  };
  return html`<${Panel} id="keywording" title=${t('Keywording')} side="right">
    <div class="kwtags">${kw.length ? kw.map(k => html`<span>${k}<button onClick=${() => setKeywords(ids, [k], 'remove')} data-tip=${t('Remove')}>×</button></span>`) : html`<span class="muted" style="background:none;padding:0">${ids.length ? t('No keywords') : ''}</span>`}</div>
    <input type="text" placeholder=${t('Add keywords, separated by commas')} value=${txt} disabled=${!ids.length} style="width:100%"
      onInput=${e => setTxt(e.target.value)} onKeyDown=${e => {e.stopPropagation(); if (e.key === 'Enter') add(txt);}}/>
    ${top.length ? html`<div class="sub" style="margin-top:8px"><span class="muted">${t('Keyword suggestions')}</span></div>
      <div class="kwtags">${top.map(k => html`<span style="padding-right:8px;cursor:default;background:var(--btn)" onClick=${() => add(k.name)}>${k.name}</span>`)}</div>` : null}
  <//>`;
}

function KeywordList() {
  const r = activeRow.value;
  const own = r ? imageKw.value.get(r.id) || new Set() : new Set();
  const [q, setQ] = useState('');
  const list = keywords.value.filter(k => !q || k.name.toLowerCase().includes(q.toLowerCase()));
  return html`<${Panel} id="kwlist" title=${t('Keyword List')} side="right" defOpen=${false}>
    <input type="search" placeholder=${t('Filter keywords')} value=${q} onInput=${e => setQ(e.target.value)} onKeyDown=${e => e.stopPropagation()} style="width:100%;margin-bottom:6px"/>
    <div class="list">
      ${list.length ? list.map(k => html`<div class="it" onContextMenu=${e => openMenu(e, [
          {label: t('Rename'), action: async () => {const n = await prompt({title: t('Rename'), label: t('Name'), value: k.name}); if (n) {await cat('renameKeyword', k.id, n); reloadKeywords();}}},
          {label: t('Delete'), action: async () => {await cat('deleteKeyword', k.id); reloadKeywords();}},
        ])}>
        <input type="checkbox" checked=${own.has(k.id)} disabled=${!r} onChange=${e => setKeywords(targetIds(), [k.name], e.target.checked ? 'add' : 'remove')}/>
        <span class="n">${k.name}</span>
        <span class="v" style="cursor:pointer" onClick=${() => {filter.value = {...FILTER0, text: k.name}; filterOn.value = true; filterBar.value = true; source.value = {type: 'all'};}} data-tip=${t('Show photos with this keyword')}>${k.count} ›</span>
      </div>`) : html`<div class="it muted" style="pointer-events:none">${t('No keywords')}</div>`}
    </div>
  <//>`;
}

function MetaField({ids, field, value, multi, area}) {
  const [v, setV] = useState(value || '');
  useEffect(() => setV(value || ''), [value, ids.join(',')]);
  const save = () => {if ((value || '') !== v) setMetaField(ids, field, v);};
  const props = {value: v, placeholder: multi ? t('<mixed>') : '', onInput: e => setV(e.target.value), onBlur: save,
    onKeyDown: e => {e.stopPropagation(); if (e.key === 'Enter' && !area) {save(); e.target.blur();} if (e.key === 'Escape') {setV(value || ''); e.target.blur();}}};
  return area ? html`<textarea rows="2" ...${props}></textarea>` : html`<input type="text" ...${props}/>`;
}

function MetadataPanel() {
  const r = activeRow.value;
  const ids = targetIds();
  if (!r) return html`<${Panel} id="meta" title=${t('Metadata')} side="right"><div class="muted">${t('No photo selected')}</div><//>`;
  const rows = ids.map(id => byId.value.get(id)).filter(Boolean);
  const mixed = f => rows.some(x => (x[f] || '') !== (r[f] || ''));
  const kv = (k, v) => v ? html`<div class="kv"><span>${k}</span><span title=${String(v)}>${v}</span></div>` : null;
  const folder = r.path.slice(0, r.path.lastIndexOf(sep));
  return html`<${Panel} id="meta" title=${t('Metadata')} side="right">
    <div class="meta">
      ${ids.length > 1 ? html`<div class="muted" style="margin-bottom:6px">${t('Editing {0}', photosCount(ids.length))}</div>` : null}
      ${kv(t('File Name'), r.name)}
      ${kv(t('Copy Name'), r.copy_name)}
      <div class="kv"><span>${t('Folder')}</span><span title=${folder} style="cursor:pointer;text-decoration:underline dotted" onClick=${() => {source.value = {type: 'folder', path: folder, recursive: false};}}>${folder.split(sep).pop()}</span></div>
      <div class="kv"><span>${t('Rating')}</span><span><${Stars} value=${r.rating} onSet=${n => setRating(ids, n)}/></span></div>
      <div class="kv"><span>${t('Label')}</span><span style="display:flex;gap:3px;align-items:center">${LABEL_KEYS.map(l => html`<i class="lbldot" style=${`background:${LABELS[l]};opacity:${r.label === l ? 1 : 0.3}`} onClick=${() => setLabel(ids, l)} data-tip=${t(l)}></i>`)}</span></div>
      <div class="kv"><span>${t('Title')}</span><span style="white-space:normal;overflow:visible"><${MetaField} ids=${ids} field="title" value=${r.title} multi=${mixed('title')}/></span></div>
      <div class="kv"><span>${t('Caption')}</span><span style="white-space:normal;overflow:visible"><${MetaField} ids=${ids} field="caption" value=${r.caption} multi=${mixed('caption')} area/></span></div>
      <div style="height:6px"></div>
      ${kv(t('Capture Time'), fmtDate(r.captured))}
      ${kv(t('Dimensions'), r.width && r.height ? `${r.width} × ${r.height}` : '')}
      ${kv(t('Camera'), deviceName(r))}
      ${kv(t('Lens'), r.lens)}
      ${kv(t('Exposure'), [r.shutter ? fmtShutter(r.shutter) + ' s' : '', r.aperture ? `f/${Math.round(r.aperture * 10) / 10}` : ''].filter(Boolean).join(' · '))}
      ${kv('ISO', r.iso)}
      ${kv(t('Focal Length'), r.focal ? `${Math.round(r.focal)} mm` : '')}
      ${r.gps_lat != null && r.gps_lon != null ? html`<div class="kv"><span>GPS</span><span>${r.gps_lat.toFixed(5)}, ${r.gps_lon.toFixed(5)}</span></div>` : null}
      ${kv(t('File Size'), fmtSize(r.size))}
      ${kv(t('Imported'), fmtDate(r.imported))}
    </div>
  <//>`;
}

export function LibraryRight() {
  const r = activeRow.value;
  const h = useThumbHist(r);
  return html`<div class="right">
    <${Histogram} data=${h} row=${r}/>
    <div class="scroll">
      <${QuickDevelop}/>
      <${Keywording}/>
      <${KeywordList}/>
      <${MetadataPanel}/>
    </div>
    <div class="foot">
      <button class="btn" disabled=${selectedIds.value.length < 2} onClick=${() => {dialog.value = {type: 'copy', props: {mode: 'sync'}};}}>${t('Sync Settings…')}</button>
      <button class="btn" disabled=${!targetIds().length} onClick=${() => {dialog.value = {type: 'copy', props: {mode: 'copy'}};}}>${t('Copy Settings…')}</button>
    </div>
  </div>`;
}

function Thumb({r, x, w}) {
  const sel = selection.value.has(r.id);
  const act = active.value === r.id;
  const url = previewUrl(r, 't');
  return html`<div class=${'th' + (sel ? ' sel' : '') + (act ? ' act' : '')} style=${`left:${x}px;width:${w}px;${r.flag === -1 ? 'opacity:.35' : ''}`} draggable="true"
      onDragStart=${e => {pendingSelect = null; dragStart(e, r.id);}} onMouseDown=${e => cellDown(e, r.id)} onClick=${e => cellClick(e, r.id)}
      onDblClick=${() => {selectOnly(r.id); if (module.value === 'library') libView.value = 'loupe';}} onContextMenu=${e => photoMenu(e, r.id)} title=${r.name}>
    ${url ? html`<img src=${url} loading="lazy" decoding="async" draggable="false"/>` : null}
    ${r.rating ? html`<span class="st">${'★'.repeat(r.rating)}</span>` : null}
    ${r.flag ? html`<span class="fl"><${Icon} n=${r.flag === 1 ? 'flag' : 'reject'}/></span>` : null}
    ${r.edited ? html`<i class="ed"></i>` : null}
    ${r.label ? html`<i class="lab" style=${`background:${LABELS[r.label]}`}></i>` : null}
  </div>`;
}

export function Filmstrip() {
  const ref = useRef(null);
  const box = useBox(ref);
  const rows = visible.value;
  const h = Math.max(30, box.h - 10);
  const w = Math.round(h * 1.32);
  const gap = 4, pad = 6;
  const i0 = Math.max(0, Math.floor((box.left - pad) / (w + gap)) - 3), i1 = Math.min(rows.length, Math.ceil((box.left + box.w) / (w + gap)) + 3);
  const act = active.value;
  useEffect(() => {
    const el = ref.current;
    if (!el || act == null) return;
    const idx = rows.findIndex(r => r.id === act);
    if (idx < 0) return;
    const x = pad + idx * (w + gap);
    if (x < el.scrollLeft) el.scrollTo({left: x - pad - (w + gap), behavior: 'smooth'});
    else if (x + w > el.scrollLeft + el.clientWidth) el.scrollTo({left: x + w - el.clientWidth + pad + (w + gap), behavior: 'smooth'});
  }, [act, w]);
  useEffect(() => {
    const el = ref.current;
    const wheel = e => {if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {e.preventDefault(); el.scrollLeft += e.deltaY;}};
    el.addEventListener('wheel', wheel, {passive: false});
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  const thumbs = [];
  for (let i = i0; i < i1; i++) thumbs.push(html`<${Thumb} key=${rows[i].id} r=${rows[i]} x=${pad + i * (w + gap)} w=${w}/>`);
  const nsel = selectedIds.value.length;
  const ar = activeRow.value;
  const f = filter.value;
  return html`<div class="film">
    <div class="filmbar">
      <button class=${'ib' + (module.value === 'library' && libView.value === 'grid' ? ' on' : '')} onClick=${() => {module.value = 'library'; libView.value = 'grid';}} data-tip=${t('Grid') + ' (G)'}><${Icon} n="grid"/></button>
      <span class="src">${sourceLabel()}</span>
      <span>${photosCount(rows.length)}${nsel > 1 ? ` · ${t('{0} selected', nsel)}` : ''}${ar ? ` · ${ar.name}` : ''}</span>
      <span class="sp"></span>
      <span>${t('Filter')}</span>
      <button class=${'ib' + (filterOn.value && f.flag === 'picked' ? ' on' : '')} onClick=${() => {filter.value = {...f, flag: f.flag === 'picked' ? 'any' : 'picked'}; filterOn.value = true;}} data-tip=${t('Picked')}><${Icon} n="flag"/></button>
      <button class=${'ib' + (filterOn.value && f.flag === 'notRejected' ? ' on' : '')} onClick=${() => {filter.value = {...f, flag: f.flag === 'notRejected' ? 'any' : 'notRejected'}; filterOn.value = true;}} data-tip=${t('Hide rejected')}><${Icon} n="reject"/></button>
      <${Select} value=${String(f.rating)} options=${[['0', t('Any rating')], ...[1, 2, 3, 4, 5].map(n => [String(n), '≥ ' + '★'.repeat(n)])]} onChange=${v => {filter.value = {...f, rating: +v, ratingOp: '>='}; filterOn.value = true;}}/>
      <button class=${'ib' + (filterBar.value ? ' on' : '')} onClick=${() => {filterBar.value = !filterBar.value; if (module.value !== 'library') module.value = 'library';}} data-tip=${t('Show Filter Bar') + ' (\\)'}><${Icon} n="filter"/></button>
    </div>
    <div class="strip" ref=${ref}>
      <div class="stripin" style=${`width:${pad * 2 + rows.length * (w + gap)}px`}>${thumbs}</div>
    </div>
  </div>`;
}

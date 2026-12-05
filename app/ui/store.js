// Latent: app state. Catalog rows, sources, filters, selection and the library actions.
import {signal, computed, batch} from './h.js';
import {t, lang, photosCount} from './i18n.js';
import {RAW_EXT} from '../engine/formats.js';
import {defaults, SCHEMA} from '../engine/develop.js';
import {WB_PRESETS} from '../engine/color.js';

export const api = window.latent;
export const cat = (m, ...a) => api.invoke('cat', m, ...a);
export const isMac = api.platform === 'darwin';
export const mod = isMac ? '⌘' : 'Ctrl+';
export const alt = isMac ? '⌥' : 'Alt+';

export const info = signal(null);
export const prefs = signal({ui: {}});
export const images = signal([]);
export const byId = computed(() => new Map(images.value.map(r => [r.id, r])));
export const folders = signal([]);
export const collections = signal([]);
export const members = signal(new Map());
export const keywords = signal([]);
export const imageKw = signal(new Map());
export const lastImport = signal(null);
export const targetCollection = signal(null);

export const module = signal('library');
export const libView = signal('grid');
export const source = signal({type: 'all'});
export const filterOn = signal(true);
export const filterBar = signal(false);
export const FILTER0 = {text: '', flag: 'any', rating: 0, ratingOp: '>=', labels: [], edited: 'any', kind: 'any'};
export const filter = signal({...FILTER0});
export const sort = signal({key: 'captured', dir: 1});
export const selection = signal(new Set());
export const active = signal(null);
export const candidate = signal(null);
export const thumbSize = signal(200);
export const infoOverlay = signal(0);
export const panels = signal({left: true, right: true, film: true, top: true});
export const lights = signal(0);
export const fullscreen = signal(false);

export const toasts = signal([]);
export const progress = signal(new Map());
export const dialog = signal(null);
export const ctxMenu = signal(null);
export const updateState = signal({status: 'idle'});
export const bigMsg = signal(null);

export const isRawRow = r => !!r && RAW_EXT.has(r.ext);
export const LABELS = {Red: '#d84a3f', Yellow: '#e0c23a', Green: '#4caf50', Blue: '#3f7fd8', Purple: '#8f5ad8'};
export const LABEL_KEYS = ['Red', 'Yellow', 'Green', 'Blue', 'Purple'];
export const sep = api.platform === 'win32' ? '\\' : '/';

export function toast(msg, {err = false, ms = 2600} = {}) {
  const id = Math.random();
  toasts.value = [...toasts.value, {id, msg, err}];
  setTimeout(() => {toasts.value = toasts.value.filter(x => x.id !== id);}, ms);
}
export function flash(msg) {
  bigMsg.value = msg;
  clearTimeout(flash.t);
  flash.t = setTimeout(() => {bigMsg.value = null;}, 700);
}
export function setProgress(key, v) {
  const m = new Map(progress.value);
  if (v == null) m.delete(key); else m.set(key, v);
  progress.value = m;
}

export async function setPrefs(patch) {
  prefs.value = await api.invoke('prefs:set', patch);
}
let uiTimer = null;
export function setUi(patch) {
  const ui = {...(prefs.value.ui || {}), ...patch};
  prefs.value = {...prefs.value, ui};
  clearTimeout(uiTimer);
  uiTimer = setTimeout(() => api.invoke('prefs:set', {ui}), 500);
}

export async function loadCatalog() {
  const [rows, fl, cols, mem, kws, ikw, li] = await Promise.all([cat('all'), cat('folders'), cat('collections'), cat('collectionMembers'), cat('keywords'), cat('imageKeywords'), cat('lastImport')]);
  const m = new Map();
  for (const {collection_id, image_id} of mem) {if (!m.has(collection_id)) m.set(collection_id, new Set()); m.get(collection_id).add(image_id);}
  const k = new Map();
  for (const {image_id, keyword_id} of ikw) {if (!k.has(image_id)) k.set(image_id, new Set()); k.get(image_id).add(keyword_id);}
  batch(() => {
    images.value = rows; folders.value = fl; collections.value = cols; members.value = m; keywords.value = kws; imageKw.value = k; lastImport.value = li;
  });
}

export async function reloadFolders() {folders.value = await cat('folders');}
export async function reloadCollections() {
  const [cols, mem] = await Promise.all([cat('collections'), cat('collectionMembers')]);
  const m = new Map();
  for (const {collection_id, image_id} of mem) {if (!m.has(collection_id)) m.set(collection_id, new Set()); m.get(collection_id).add(image_id);}
  batch(() => {collections.value = cols; members.value = m;});
}
export async function reloadKeywords() {
  const [kws, ikw] = await Promise.all([cat('keywords'), cat('imageKeywords')]);
  const k = new Map();
  for (const {image_id, keyword_id} of ikw) {if (!k.has(image_id)) k.set(image_id, new Set()); k.get(image_id).add(keyword_id);}
  batch(() => {keywords.value = kws; imageKw.value = k;});
}

export function patchRows(ids, fields) {
  const set = new Set(ids);
  images.value = images.value.map(r => set.has(r.id) ? {...r, ...(typeof fields === 'function' ? fields(r) : fields)} : r);
}
export async function addRows(ids) {
  const rows = await cat('byIds', ids);
  const have = new Set(images.value.map(r => r.id));
  images.value = [...images.value, ...rows.filter(r => !have.has(r.id))];
  await reloadFolders();
}
export async function refreshRows(ids) {
  const rows = await cat('byIds', ids);
  const m = new Map(rows.map(r => [r.id, r]));
  images.value = images.value.map(r => m.get(r.id) || r);
}

const kwNameMap = computed(() => new Map(keywords.value.map(k => [k.id, k.name])));
export function keywordsOf(id) {
  const s = imageKw.value.get(id);
  if (!s) return [];
  const names = kwNameMap.value;
  return [...s].map(k => names.get(k)).filter(Boolean).sort((a, b) => a.localeCompare(b));
}

function kindOf(r) {
  if (RAW_EXT.has(r.ext)) return 'raw';
  if (r.ext === 'jpg' || r.ext === 'jpeg') return 'jpeg';
  if (r.ext === 'heic' || r.ext === 'heif' || r.ext === 'hif') return 'heic';
  if (r.ext === 'tif' || r.ext === 'tiff') return 'tiff';
  return 'other';
}

export function ruleMatch(r, rule) {
  const v = rule.value;
  const s = x => String(x ?? '').toLowerCase();
  switch (rule.field) {
    case 'rating': return rule.op === '>=' ? r.rating >= v : rule.op === '<=' ? r.rating <= v : r.rating === +v;
    case 'flag': return rule.op === 'is not' ? r.flag !== +v : r.flag === +v;
    case 'label': return rule.op === 'is not' ? r.label !== v : r.label === v;
    case 'camera': return (rule.op === 'is not' ? !s(`${r.make} ${r.model}`).includes(s(v)) : s(`${r.make} ${r.model}`).includes(s(v)));
    case 'lens': return s(r.lens).includes(s(v)) !== (rule.op === 'is not');
    case 'filename': return s(r.name).includes(s(v)) !== (rule.op === 'is not');
    case 'folder': return s(r.path).includes(s(v)) !== (rule.op === 'is not');
    case 'keyword': return keywordsOf(r.id).some(k => s(k).includes(s(v))) !== (rule.op === 'is not');
    case 'kind': return (kindOf(r) === v) !== (rule.op === 'is not');
    case 'edited': return !!r.edited === (v === 'yes');
    case 'captured': return rule.op === 'after' ? String(r.captured || '') >= v : String(r.captured || '') <= v + 'T99';
    case 'iso': return rule.op === '>=' ? (r.iso || 0) >= +v : (r.iso || 0) <= +v;
    default: return true;
  }
}
export function smartMatch(r, rules) {
  if (!rules?.rules?.length) return true;
  return rules.match === 'any' ? rules.rules.some(x => ruleMatch(r, x)) : rules.rules.every(x => ruleMatch(r, x));
}

export const sourceRows = computed(() => {
  const src = source.value;
  const all = images.value;
  switch (src.type) {
    case 'folder': {
      const p = src.path;
      return all.filter(r => r.path.startsWith(p + sep) && (src.recursive !== false || r.path.lastIndexOf(sep) === p.length));
    }
    case 'collection': {
      const c = collections.value.find(x => x.id === src.id);
      if (c?.kind === 'smart') return all.filter(r => smartMatch(r, c.rules));
      const set = members.value.get(src.id) || new Set();
      return all.filter(r => set.has(r.id));
    }
    case 'import': return all.filter(r => r.import_id === lastImport.value?.id);
    case 'quick': return all.filter(r => r.quick);
    case 'missing': return all.filter(r => r.missing);
    case 'edited': return all.filter(r => r.edited);
    default: return all;
  }
});

export const visible = computed(() => {
  let list = sourceRows.value;
  const f = filter.value;
  if (filterOn.value) {
    if (f.text) {
      const q = f.text.toLowerCase().split(/\s+/).filter(Boolean);
      list = list.filter(r => {
        const hay = `${r.name} ${r.title} ${r.caption} ${r.make} ${r.model} ${r.lens} ${keywordsOf(r.id).join(' ')} ${r.copy_name || ''}`.toLowerCase();
        return q.every(w => hay.includes(w));
      });
    }
    if (f.flag === 'picked') list = list.filter(r => r.flag === 1);
    else if (f.flag === 'unflagged') list = list.filter(r => r.flag === 0);
    else if (f.flag === 'rejected') list = list.filter(r => r.flag === -1);
    else if (f.flag === 'notRejected') list = list.filter(r => r.flag !== -1);
    if (f.rating > 0) list = list.filter(r => f.ratingOp === '>=' ? r.rating >= f.rating : f.ratingOp === '<=' ? r.rating <= f.rating : r.rating === f.rating);
    if (f.labels?.length) list = list.filter(r => f.labels.includes(r.label || 'none'));
    if (f.edited === 'yes') list = list.filter(r => r.edited);
    else if (f.edited === 'no') list = list.filter(r => !r.edited);
    if (f.kind !== 'any') list = list.filter(r => kindOf(r) === f.kind);
  }
  const {key, dir} = sort.value;
  const cmp = {
    captured: (a, b) => String(a.captured || '').localeCompare(String(b.captured || '')) || a.name.localeCompare(b.name),
    added: (a, b) => (a.master_id || a.id) - (b.master_id || b.id),
    name: (a, b) => a.name.localeCompare(b.name, undefined, {numeric: true}),
    rating: (a, b) => a.rating - b.rating || String(a.captured || '').localeCompare(String(b.captured || '')),
    edited: (a, b) => String(a.edited_at || '').localeCompare(String(b.edited_at || '')),
  }[key] || (() => 0);
  const map = byId.value;
  const out = [...list].sort((a, b) => {
    const ma = a.master_id || a.id, mb = b.master_id || b.id;
    if (ma === mb) return (a.master_id ? a.id : 0) - (b.master_id ? b.id : 0);
    const A = a.master_id ? map.get(a.master_id) || a : a;
    const B = b.master_id ? map.get(b.master_id) || b : b;
    return cmp(A, B) * dir || ma - mb;
  });
  return out;
});

export const filterActive = computed(() => {
  const f = filter.value;
  return filterOn.value && (f.text || f.flag !== 'any' || f.rating > 0 || f.labels.length || f.edited !== 'any' || f.kind !== 'any');
});

export const activeRow = computed(() => byId.value.get(active.value) || null);
export const selectedIds = computed(() => {
  const vis = visible.value;
  const sel = selection.value;
  return vis.filter(r => sel.has(r.id)).map(r => r.id);
});
export const targetIds = () => {
  const s = selectedIds.value;
  return s.length ? s : active.value != null ? [active.value] : [];
};

export function selectOnly(id) {batch(() => {selection.value = new Set(id == null ? [] : [id]); active.value = id;});}
export function toggleSelect(id) {
  const s = new Set(selection.value);
  if (s.has(id)) {
    s.delete(id);
    batch(() => {selection.value = s; if (active.value === id) active.value = [...s][0] ?? null;});
  } else batch(() => {s.add(id); selection.value = s; active.value = id;});
}
export function rangeSelect(id) {
  const vis = visible.value;
  const a = vis.findIndex(r => r.id === active.value), b = vis.findIndex(r => r.id === id);
  if (a < 0 || b < 0) return selectOnly(id);
  const [lo, hi] = a < b ? [a, b] : [b, a];
  const s = new Set(selection.value);
  for (let i = lo; i <= hi; i++) s.add(vis[i].id);
  selection.value = s;
}
export function clickSelect(id, e) {
  if (e?.shiftKey) rangeSelect(id);
  else if (e?.metaKey || e?.ctrlKey) toggleSelect(id);
  else if (selection.value.has(id) && selection.value.size > 1 && module.value === 'develop') active.value = id;
  else selectOnly(id);
}
export function selectAll() {batch(() => {selection.value = new Set(visible.value.map(r => r.id)); if (active.value == null) active.value = visible.value[0]?.id ?? null;});}
export function selectNone() {selection.value = new Set(active.value != null && module.value === 'develop' ? [active.value] : []);}
export function selectFlagged() {const ids = visible.value.filter(r => r.flag === 1).map(r => r.id); selection.value = new Set(ids); if (ids.length) active.value = ids[0];}
export function invertSelection() {const s = selection.value; selection.value = new Set(visible.value.filter(r => !s.has(r.id)).map(r => r.id));}
export function step(dir, extend = false) {
  const vis = visible.value;
  if (!vis.length) return;
  let i = vis.findIndex(r => r.id === active.value);
  i = i < 0 ? 0 : Math.max(0, Math.min(vis.length - 1, i + dir));
  const id = vis[i].id;
  if (extend) {const s = new Set(selection.value); s.add(id); batch(() => {selection.value = s; active.value = id;});}
  else selectOnly(id);
}
export function ensureActive() {
  const vis = visible.value;
  if (!vis.length) return;
  if (active.value == null || !vis.some(r => r.id === active.value)) selectOnly(vis[0].id);
}

export async function setRating(ids, rating) {
  if (!ids.length) return;
  await cat('update', ids, {rating});
  patchRows(ids, {rating});
  flash(rating ? '★'.repeat(rating) : t('None'));
}
export async function setFlag(ids, flag) {
  if (!ids.length) return;
  await cat('update', ids, {flag});
  patchRows(ids, {flag});
  flash(flag === 1 ? t('Picked') : flag === -1 ? t('Rejected') : t('Unflagged'));
}
export async function setLabel(ids, label) {
  if (!ids.length) return;
  const rows = ids.map(id => byId.value.get(id));
  const same = rows.every(r => r?.label === label);
  const v = same ? '' : label;
  await cat('update', ids, {label: v});
  patchRows(ids, {label: v});
  flash(v ? t(v === 'Purple' ? 'Purple' : v) : t('None'));
}
export async function toggleQuick(ids) {
  if (!ids.length) return;
  const on = !ids.every(id => byId.value.get(id)?.quick);
  await cat('update', ids, {quick: on ? 1 : 0});
  patchRows(ids, {quick: on ? 1 : 0});
  flash(on ? t('Add to Quick Collection') : t('Quick Collection') + ' −');
}
export async function setMetaField(ids, field, value) {
  await cat('update', ids, {[field]: value});
  patchRows(ids, {[field]: value});
}

export async function removePhotos(ids, trash = false) {
  if (!ids.length) return;
  const msg = trash ? t('Move the selected photos to the Trash? This also removes them from the catalog.') : t('Remove the selected photos from the catalog? The files stay on disk.');
  const r = await api.invoke('dialog:confirm', {message: msg, detail: photosCount(ids.length), buttons: [trash ? t('Move to Trash') : t('Remove from Catalog'), t('Cancel')], type: 'warning'});
  if (r !== 0) return;
  const vis = visible.value;
  const idx = vis.findIndex(x => x.id === ids[0]);
  let done = ids;
  if (trash) done = await api.invoke('shell:trash', ids);
  else await cat('remove', ids);
  const gone = new Set(done);
  for (const r of images.value) if (r.master_id && gone.has(r.master_id)) gone.add(r.id);
  await api.invoke('previews:delete', [...gone]);
  images.value = images.value.filter(r => !gone.has(r.id));
  await reloadFolders();
  const next = visible.value[Math.min(idx, visible.value.length - 1)];
  selectOnly(next?.id ?? null);
  toast(trash ? t('Moved to trash') : t('Removed from catalog'));
}

export async function setKeywords(ids, names, mode = 'add') {
  if (!ids.length || !names.length) return;
  await cat('setKeywords', ids, names, mode);
  await reloadKeywords();
}

export async function addToCollection(cid, ids) {
  await cat('addToCollection', cid, ids);
  await reloadCollections();
}
export async function removeFromCollection(cid, ids) {
  await cat('removeFromCollection', cid, ids);
  await reloadCollections();
}

export function sourceLabel(src = source.value) {
  switch (src.type) {
    case 'folder': return src.path.split(sep).pop();
    case 'collection': return collections.value.find(c => c.id === src.id)?.name || t('Collections');
    case 'import': return t('Previous Import');
    case 'quick': return t('Quick Collection');
    case 'missing': return t('Missing Photos');
    case 'edited': return t('Edited');
    default: return t('All Photographs');
  }
}

export function previewUrl(r, kind = 't') {
  if (!r || !r.preview_ver) return null;
  return `latent://app/@preview/${kind}/${r.id}.jpg?v=${r.preview_ver}`;
}
export function fileUrl(path) {return `latent://app/@file/x?p=${encodeURIComponent(path)}`;}

export function fmtShutter(v) {
  if (!v) return '';
  if (v >= 1) return `${Math.round(v * 10) / 10}s`;
  return `1/${Math.round(1 / v)}`;
}
export function fmtExif(r) {
  if (!r) return [];
  const out = [];
  if (r.iso) out.push(`ISO ${r.iso}`);
  if (r.focal) out.push(`${Math.round(r.focal)} mm`);
  if (r.aperture) out.push(`f/${Math.round(r.aperture * 10) / 10}`);
  if (r.shutter) out.push(fmtShutter(r.shutter));
  return out;
}
export function fmtDate(iso, withTime = true) {
  if (!iso) return '';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
  if (!m) return iso;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
  return d.toLocaleDateString(lang.value === 'pl' ? 'pl-PL' : 'en-GB', {day: 'numeric', month: 'short', year: 'numeric'}) + (withTime && m[4] ? ` ${m[4]}:${m[5]}` : '');
}
export function fmtSize(b) {
  if (!b) return '';
  if (b > 1e9) return (b / 1e9).toFixed(2) + ' GB';
  if (b > 1e6) return (b / 1e6).toFixed(1) + ' MB';
  return Math.round(b / 1e3) + ' KB';
}
export function deviceName(r) {
  if (!r) return '';
  let make = (r.make || '').replace(/\b(CORPORATION|CORP\.?|COMPANY|CO\.,? LTD\.?|IMAGING|OPTICAL)\b/gi, '').trim();
  let model = (r.model || '').trim();
  if (make && model.toUpperCase().startsWith(make.toUpperCase())) make = '';
  const cap = w => w.length > 3 && w === w.toUpperCase() && !/\d/.test(w) ? w[0] + w.slice(1).toLowerCase() : w;
  return [make, model].filter(Boolean).join(' ').split(/\s+/).map(cap).join(' ');
}

export function baseDefaults(row, asShot = null) {return defaults(isRawRow(row), asShot);}
export function fullSettings(row, diff, asShot = null) {
  const s = {...baseDefaults(row, asShot), ...(diff || {})};
  if (isRawRow(row)) {
    if (s.WhiteBalance === 'As Shot' && asShot) {s.Temperature = asShot.temp; s.Tint = asShot.tint;}
    else if (WB_PRESETS[s.WhiteBalance]) [s.Temperature, s.Tint] = WB_PRESETS[s.WhiteBalance];
  }
  return s;
}
export function diffSettings(row, s) {
  const base = baseDefaults(row);
  const out = {};
  for (const [k, v] of Object.entries(s)) {
    if (!SCHEMA[k]) continue;
    if ((k === 'Temperature' || k === 'Tint') && s.WhiteBalance !== 'Custom' && s.WhiteBalance !== 'Auto') continue;
    if (JSON.stringify(v) !== JSON.stringify(base[k])) out[k] = v;
  }
  return out;
}

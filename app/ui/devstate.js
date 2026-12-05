// Latent: Develop state and actions. Live settings, history, snapshots, undo, copy and paste, sync, presets and auto adjustments.
import {signal, computed, batch} from './h.js';
import {cat, api, byId, active, activeRow, selection, selectedIds, patchRows, isRawRow, fullSettings, diffSettings, toast, flash, module, prefs, targetIds} from './store.js';
import {view, viewState} from './devview.js';
import {t} from './i18n.js';
import {GROUPS, pick, applyPreset, SCHEMA, HUES, defaults} from '../engine/develop.js';
import {rotateOrientation} from '../engine/geometry.js';
import {oklabFromLinearSrgb, convert, M} from '../engine/color.js';
import {enqueue, writePreviews, pixelsToCanvas, holdBackground, rotatePreview} from './previews.js';
import {fmtExposure} from './widgets.js';

export const dev = {
  row: signal(null),
  settings: signal(null),
  asShot: signal(null),
  history: signal([]),
  histPos: signal(-1),
  snapshots: signal([]),
  tool: signal(null),
  before: signal(false),
  split: signal(null),
  clip: signal(false),
  hover: signal(null),
  autoSync: signal(false),
  cropAspect: signal('original'),
  cropLock: signal(true),
  cropOverlay: signal('thirds'),
  tatMode: signal('sat'),
  presetAmount: signal(100),
  lastPreset: signal(null),
};
export const isRawDev = computed(() => isRawRow(dev.row.value));
export const beforeSettings = computed(() => {
  const r = dev.row.value;
  if (!r) return null;
  const h = dev.history.value;
  const first = h.length && /^Import/.test(h[0].name) ? h[0].settings : {};
  return fullSettings(r, first, dev.asShot.value);
});

let clipboard = null;
let lastDeveloped = null;
let previewTimer = 0;
let dirtyPreview = false;

export async function openImage(id) {
  const row = byId.value.get(id);
  if (!row) return;
  const prev = dev.row.value;
  if (prev && prev.id !== id) {
    await flushPreview();
    lastDeveloped = dev.settings.value;
  }
  if (prev?.id === id && dev.settings.value) return;
  const [diff, hist, snaps] = await Promise.all([cat('getSettings', id), cat('history', id), cat('snapshots', id)]);
  batch(() => {
    dev.row.value = row;
    dev.asShot.value = null;
    dev.settings.value = fullSettings(row, diff, null);
    dev.history.value = hist;
    dev.histPos.value = hist.length - 1;
    dev.snapshots.value = snaps;
    dev.hover.value = null;
    if (dev.tool.value === 'crop' || dev.tool.value === 'straighten') dev.tool.value = null;
  });
  view.mode = {...view.mode, hover: null, crop: false};
  view.set(dev.settings.value);
  view.load(row, src => {
    if (dev.row.value?.id !== row.id) return;
    if (src.asShot) {
      dev.asShot.value = src.asShot;
      const s = fullSettings(row, diffSettings(row, dev.settings.value), src.asShot);
      dev.settings.value = s;
      view.set(s);
    }
    syncViewMode();
  });
}

export function syncViewMode() {
  view.setMode({before: dev.before.value || dev.split.value != null, beforeSettings: beforeSettings.value, split: dev.split.value, clip: dev.clip.value, crop: dev.tool.value === 'crop' || dev.tool.value === 'straighten', hover: dev.hover.value});
}

export function setLive(patch) {
  const s = dev.settings.value;
  if (!s) return;
  const n = {...s, ...patch};
  if (('Temperature' in patch || 'Tint' in patch) && isRawDev.value) n.WhiteBalance = 'Custom';
  dev.settings.value = n;
  holdBackground(2000);
  view.set(n, {interactive: true});
}

function describe(patch, label) {
  const keys = Object.keys(patch);
  if (label) return label;
  if (keys.length === 1) {
    const k = keys[0], v = patch[k];
    const name = k.replace(/2012$/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
    if (typeof v === 'number') return `${name} ${k === 'Exposure2012' ? fmtExposure(v) : (v > 0 ? '+' : '') + Math.round(v * 100) / 100}`;
    return name;
  }
  return 'Edit';
}

export async function commit(name, patch = null) {
  const row = dev.row.value;
  if (!row) return;
  if (patch) setLive(patch);
  const s = dev.settings.value;
  const diff = diffSettings(row, s);
  const pos = dev.histPos.value, h = dev.history.value;
  if (pos >= 0 && pos < h.length - 1) {
    await cat('truncateHistory', row.id, h[pos].id);
    dev.history.value = h.slice(0, pos + 1);
  }
  const prevS = dev.history.value[dev.history.value.length - 1]?.settings;
  if (prevS && JSON.stringify(prevS) === JSON.stringify(diff)) return;
  const entry = await cat('setSettings', row.id, diff, name || 'Edit');
  batch(() => {
    dev.history.value = [...dev.history.value, entry];
    dev.histPos.value = dev.history.value.length - 1;
  });
  const edited = Object.keys(diff).length ? 1 : 0;
  patchRows([row.id], {edited, edited_at: new Date().toISOString()});
  schedulePreview();
  if (dev.autoSync.value) {
    const others = selectedIds.value.filter(id => id !== row.id);
    if (others.length) {
      const changed = changedBetween(prevS || {}, diff);
      if (changed.length) await applyKeysTo(others, pick(s, changed), name || 'Sync');
    }
  }
}

function changedBetween(a, b) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k]) && SCHEMA[k]);
}

export function schedulePreview() {
  dirtyPreview = true;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(flushPreview, 1600);
}

export async function flushPreview() {
  clearTimeout(previewTimer);
  if (!dirtyPreview) return;
  dirtyPreview = false;
  const row = dev.row.value;
  const s = dev.settings.value;
  if (!row || !s || !viewState.value.ready || view.loadedPath !== row.path) return;
  try {
    const px = await view.renderPreview(s, 2048);
    if (px) await writePreviews(row.id, pixelsToCanvas(px), Math.max(2, Math.floor(Date.now() / 1000), (byId.value.get(row.id)?.preview_ver || 0) + 1));
  } catch (e) {console.warn(e);}
}

export async function goHistory(i) {
  const row = dev.row.value;
  const h = dev.history.value;
  if (!row || i < 0 || i >= h.length) return;
  const s = fullSettings(row, h[i].settings, dev.asShot.value);
  batch(() => {dev.settings.value = s; dev.histPos.value = i;});
  view.set(s);
  await cat('setSettings', row.id, h[i].settings, null);
  patchRows([row.id], {edited: Object.keys(h[i].settings).length ? 1 : 0});
  schedulePreview();
}
export function undo() {
  if (dev.histPos.value > 0) {goHistory(dev.histPos.value - 1); flash(t('Undo'));}
}
export function redo() {
  if (dev.histPos.value < dev.history.value.length - 1) {goHistory(dev.histPos.value + 1); flash(t('Redo'));}
}
export async function clearHistory() {
  const row = dev.row.value;
  if (!row) return;
  await cat('clearHistory', row.id);
  const entry = await cat('setSettings', row.id, diffSettings(row, dev.settings.value), 'History cleared');
  dev.history.value = [entry];
  dev.histPos.value = 0;
}

export async function resetAll() {
  const row = dev.row.value;
  if (!row) return;
  const s = fullSettings(row, {}, dev.asShot.value);
  dev.settings.value = s;
  view.set(s);
  await commit('Reset');
}

export function resetGroup(group) {
  const row = dev.row.value;
  if (!row) return;
  const d = defaults(isRawRow(row), dev.asShot.value);
  const patch = pick(d, GROUPS[group] || group);
  if (group === 'whiteBalance' && dev.asShot.value) {patch.WhiteBalance = 'As Shot'; patch.Temperature = dev.asShot.value.temp; patch.Tint = dev.asShot.value.tint;}
  commit('Reset ' + group, patch);
}

export async function applyPrevious() {
  if (!lastDeveloped || !dev.row.value) return;
  const keep = pick(dev.settings.value, ['Orientation']);
  dev.settings.value = {...lastDeveloped, ...keep};
  view.set(dev.settings.value);
  await commit('Previous');
}

export async function setSnapshot(name) {
  const row = dev.row.value;
  if (!row) return;
  await cat('addSnapshot', row.id, name, diffSettings(row, dev.settings.value));
  dev.snapshots.value = await cat('snapshots', row.id);
}
export async function applySnapshot(sn) {
  const row = dev.row.value;
  dev.settings.value = fullSettings(row, sn.settings, dev.asShot.value);
  view.set(dev.settings.value);
  await commit('Snapshot: ' + sn.name);
}
export async function updateSnapshot(sn) {
  const row = dev.row.value;
  await cat('deleteSnapshot', sn.id);
  await cat('addSnapshot', row.id, sn.name, diffSettings(row, dev.settings.value));
  dev.snapshots.value = await cat('snapshots', row.id);
}
export async function deleteSnapshot(sn) {
  await cat('deleteSnapshot', sn.id);
  dev.snapshots.value = await cat('snapshots', dev.row.value.id);
}
export async function renameSnapshot(sn, name) {
  await cat('renameSnapshot', sn.id, name);
  dev.snapshots.value = await cat('snapshots', dev.row.value.id);
}

export function presetSettings(p, amount = dev.presetAmount.value / 100) {
  const s = dev.settings.value;
  return applyPreset(s, p.settings, amount);
}
export function hoverPreset(p) {
  if (!dev.settings.value) return;
  dev.hover.value = p ? presetSettings(p, 1) : null;
  view.mode.hover = dev.hover.value;
  view.request(!!p);
}
export function hoverSettings(s) {
  const row = dev.row.value;
  if (!row) return;
  dev.hover.value = s ? fullSettings(row, s, dev.asShot.value) : null;
  view.mode.hover = dev.hover.value;
  view.request(!!s);
}
export function hoverFull(s) {
  dev.hover.value = s;
  view.mode.hover = s;
  view.request(!!s);
}
export async function applyPresetToCurrent(p) {
  if (module.value !== 'develop') return applyPresetTo(targetIds(), p);
  dev.hover.value = null;
  view.mode.hover = null;
  dev.lastPreset.value = {preset: p, base: dev.settings.value};
  dev.presetAmount.value = 100;
  dev.settings.value = presetSettings(p, 1);
  view.set(dev.settings.value);
  await commit('Preset: ' + p.name);
  const others = selectedIds.value.filter(id => id !== dev.row.value.id);
  if (others.length && dev.autoSync.value) await applyPresetTo(others, p);
}
export function setPresetAmount(v, commitNow = false) {
  const lp = dev.lastPreset.value;
  if (!lp) return;
  dev.presetAmount.value = v;
  dev.settings.value = applyPreset(lp.base, lp.preset.settings, v / 100);
  view.set(dev.settings.value, {interactive: !commitNow});
  if (commitNow) commit(`Preset: ${lp.preset.name} ${v}%`);
}

export async function applyPresetTo(ids, p, amount = 1) {
  const items = [];
  for (const id of ids) {
    const row = byId.value.get(id);
    if (!row) continue;
    const cur = fullSettings(row, await cat('getSettings', id), null);
    const n = applyPreset(cur, p.settings, amount);
    items.push({id, settings: diffSettings(row, n), name: 'Preset: ' + p.name});
  }
  await cat('setSettingsMany', items);
  patchRows(items.map(i => i.id), r => ({edited: 1, edited_at: new Date().toISOString()}));
  enqueue(items.map(i => i.id), {standard: true, front: true});
  if (dev.row.value && ids.includes(dev.row.value.id)) await reloadCurrent();
  toast(`${t('Apply')}: ${p.name}`);
}

async function applyKeysTo(ids, patch, name) {
  const items = [];
  for (const id of ids) {
    const row = byId.value.get(id);
    if (!row) continue;
    const cur = fullSettings(row, await cat('getSettings', id), null);
    const n = {...cur, ...structuredClone(patch)};
    if (!isRawRow(row) && ('Temperature' in patch || 'WhiteBalance' in patch)) {delete n.Temperature; delete n.Tint; n.WhiteBalance = cur.WhiteBalance;}
    items.push({id, settings: diffSettings(row, n), name});
  }
  if (!items.length) return;
  await cat('setSettingsMany', items);
  patchRows(items.map(i => i.id), {edited: 1, edited_at: new Date().toISOString()});
  enqueue(items.map(i => i.id), {standard: true});
}

async function reloadCurrent() {
  const row = dev.row.value;
  if (!row) return;
  const [diff, hist] = await Promise.all([cat('getSettings', row.id), cat('history', row.id)]);
  batch(() => {
    dev.settings.value = fullSettings(row, diff, dev.asShot.value);
    dev.history.value = hist;
    dev.histPos.value = hist.length - 1;
  });
  view.set(dev.settings.value);
}

export const COPY_GROUPS = [
  ['whiteBalance', 'White Balance'], ['basicTone', 'Tone'], ['presence', 'Presence'], ['toneCurve', 'Tone Curve'], ['hsl', 'Color Mixer'], ['treatment', 'B&W Mix'],
  ['colorGrading', 'Color Grading'], ['sharpening', 'Sharpening'], ['noise', 'Noise Reduction'], ['lens', 'Lens Corrections'], ['transform', 'Transform'],
  ['effects', 'Effects'], ['calibration', 'Calibration'], ['profile', 'Profile'], ['crop', 'Crop'],
];
export const COPY_DEFAULT = COPY_GROUPS.map(g => g[0]).filter(g => g !== 'crop' && g !== 'transform');

export async function settingsOf(id) {
  if (dev.row.value?.id === id && dev.settings.value) return dev.settings.value;
  const row = byId.value.get(id);
  return fullSettings(row, await cat('getSettings', id), null);
}

export async function copySettings(groups) {
  const id = active.value;
  if (id == null) return;
  const s = await settingsOf(id);
  const keys = groups.flatMap(g => GROUPS[g] || []);
  clipboard = {settings: pick(s, keys), from: id};
  toast(t('Copied settings'));
}
export async function pasteSettings(ids = targetIds()) {
  if (!clipboard) {toast(t('Nothing to paste')); return;}
  const cur = dev.row.value?.id;
  const others = ids.filter(id => id !== cur);
  if (module.value === 'develop' && ids.includes(cur)) {
    const s = {...dev.settings.value, ...structuredClone(clipboard.settings)};
    if (!isRawDev.value) {s.WhiteBalance = dev.settings.value.WhiteBalance; s.Temperature = dev.settings.value.Temperature; s.Tint = dev.settings.value.Tint;}
    dev.settings.value = s;
    view.set(s);
    await commit('Paste Settings');
  } else if (cur != null && ids.includes(cur)) others.push(cur);
  if (others.length) await applyKeysTo(others, clipboard.settings, 'Paste Settings');
  toast(t('Pasted settings'));
}
export async function pastePrevious() {
  if (!lastDeveloped) {toast(t('Nothing to paste')); return;}
  const keys = COPY_DEFAULT.flatMap(g => GROUPS[g]);
  clipboard = {settings: pick(lastDeveloped, keys)};
  await pasteSettings();
}
export async function syncSettings(groups) {
  const id = active.value;
  const ids = selectedIds.value.filter(x => x !== id);
  if (id == null || !ids.length) return;
  const s = await settingsOf(id);
  await applyKeysTo(ids, pick(s, groups.flatMap(g => GROUPS[g] || [])), 'Sync Settings');
  toast(t('Synced settings'));
}

export async function rotate(dir, ids = targetIds()) {
  for (const id of ids) {
    const row = byId.value.get(id);
    if (!row) continue;
    if (module.value === 'develop' && dev.row.value?.id === id) {
      const s = dev.settings.value;
      const o = rotateOrientation(s.Orientation || 1, dir);
      const sw = {...s, Orientation: o};
      if (s.CropLeft || s.CropTop || s.CropRight !== 1 || s.CropBottom !== 1) {
        const L = s.CropLeft, T = s.CropTop, R = s.CropRight, B = s.CropBottom;
        Object.assign(sw, dir > 0 ? {CropLeft: 1 - B, CropRight: 1 - T, CropTop: L, CropBottom: R} : {CropLeft: T, CropRight: B, CropTop: 1 - R, CropBottom: 1 - L});
      }
      dev.settings.value = sw;
      view.set(sw);
      await commit(dir > 0 ? 'Rotate Right' : 'Rotate Left');
    } else {
      const cur = fullSettings(row, await cat('getSettings', id), null);
      const o = rotateOrientation(cur.Orientation || 1, dir);
      await cat('setSettings', id, diffSettings(row, {...cur, Orientation: o}), dir > 0 ? 'Rotate Right' : 'Rotate Left');
      patchRows([id], {edited: 1});
      await rotatePreview(byId.value.get(id), dir);
      if (row.width && row.height) patchRows([id], {width: row.height, height: row.width});
      enqueue([id], {standard: true});
    }
  }
}

export async function toggleBW() {
  if (module.value === 'develop' && dev.settings.value) {
    const on = !dev.settings.value.ConvertToGrayscale;
    await commit(on ? 'Black & White' : 'Color', {ConvertToGrayscale: on});
  } else {
    const ids = targetIds();
    for (const id of ids) {
      const row = byId.value.get(id);
      const cur = fullSettings(row, await cat('getSettings', id), null);
      await cat('setSettings', id, diffSettings(row, {...cur, ConvertToGrayscale: !cur.ConvertToGrayscale}), 'Black & White');
    }
    patchRows(ids, {edited: 1});
    enqueue(ids, {standard: true, front: true});
  }
}

export async function autoTone() {
  if (!view.r?.src || !dev.settings.value) return;
  const a = view.r.autoTone(dev.settings.value);
  await commit('Auto Tone', a);
}
export async function autoWB() {
  if (!view.r?.src || !dev.settings.value) return;
  const wb = view.r.autoWhiteBalance(dev.settings.value);
  if (!wb) return;
  if (isRawDev.value) await commit('White Balance: Auto', {WhiteBalance: 'Auto', Temperature: Math.round(wb.temp), Tint: Math.round(wb.tint)});
  else await commit('White Balance: Auto', {IncrementalTemperature: wb.temp, IncrementalTint: wb.tint, WhiteBalance: 'Auto'});
}
export async function wbPreset(name) {
  const s = dev.settings.value;
  if (!s) return;
  if (name === 'Auto') return autoWB();
  if (name === 'As Shot') {
    const a = dev.asShot.value;
    if (isRawDev.value) return commit('White Balance: As Shot', {WhiteBalance: 'As Shot', ...(a ? {Temperature: a.temp, Tint: a.tint} : {})});
    return commit('White Balance: As Shot', {WhiteBalance: 'As Shot', IncrementalTemperature: 0, IncrementalTint: 0});
  }
  if (name === 'Custom') return commit('White Balance: Custom', {WhiteBalance: 'Custom'});
  const {WB_PRESETS} = await import('../engine/color.js');
  const p = WB_PRESETS[name];
  if (p) await commit('White Balance: ' + name, {WhiteBalance: name, Temperature: p[0], Tint: p[1]});
}
export async function sampleWB(rx, ry) {
  if (!view.r?.src) return;
  const s = dev.settings.value;
  const wb = view.r.sampleWhiteBalance(s, rx, ry);
  if (!wb) return;
  if (isRawDev.value) await commit('White Balance', {WhiteBalance: 'Custom', Temperature: Math.round(wb.temp), Tint: Math.round(wb.tint)});
  else await commit('White Balance', {WhiteBalance: 'Custom', IncrementalTemperature: Math.max(-100, Math.min(100, (s.IncrementalTemperature || 0) + wb.temp)), IncrementalTint: Math.max(-100, Math.min(100, (s.IncrementalTint || 0) + wb.tint))});
}

const HC = [0.48, 0.92, 1.70, 2.45, 3.40, 4.55, 5.20, 5.75];
export function hueWeights(rgbRec2020) {
  const lin = M.vec(convert('rec2020', 'srgb'), rgbRec2020);
  const [L, a, b] = oklabFromLinearSrgb(lin.map(v => Math.max(0, v)));
  let h = Math.atan2(b, a);
  if (h < 0) h += Math.PI * 2;
  const w = new Array(8).fill(0);
  for (let i = 0; i < 8; i++) {
    const c0 = HC[i], c1 = HC[(i + 1) % 8] + (i === 7 ? Math.PI * 2 : 0);
    let hh = h;
    if (i === 7 && hh < c0) hh += Math.PI * 2;
    if (hh >= c0 && hh <= c1) {const f = (hh - c0) / (c1 - c0); w[i] += 1 - f; w[(i + 1) % 8] += f;}
  }
  return {w, chroma: Math.hypot(a, b), L};
}
export function tatStart(rx, ry) {
  const c = view.sampleColor(rx, ry);
  if (!c) return null;
  const {w} = hueWeights(c);
  const mode = dev.tatMode.value;
  const prefix = mode === 'hue' ? 'HueAdjustment' : mode === 'lum' ? 'LuminanceAdjustment' : mode === 'bw' ? 'GrayMixer' : 'SaturationAdjustment';
  const base = Object.fromEntries(HUES.map(h => [prefix + h, dev.settings.value[prefix + h] || 0]));
  return {w, prefix, base};
}
export function tatMove(st, dy) {
  const patch = {};
  HUES.forEach((h, i) => {
    if (st.w[i] < 0.02) return;
    patch[st.prefix + h] = Math.max(-100, Math.min(100, Math.round(st.base[st.prefix + h] + dy * st.w[i])));
  });
  setLive(patch);
}

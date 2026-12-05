// Latent: preset list. The user's presets from disk first, then the built-in pack.
import {signal} from './h.js';
import {api, toast} from './store.js';
import {t} from './i18n.js';
import {BUILTIN_PRESETS} from '../presets/builtin.js';

export const presets = signal(BUILTIN_PRESETS);

export async function loadPresets() {
  let user = [];
  try {user = await api.invoke('presets:list');} catch (e) {console.warn(e);}
  user.sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name, undefined, {numeric: true}));
  presets.value = [...user, ...BUILTIN_PRESETS];
}

export async function savePreset({name, group, settings, replaceId = null}) {
  await api.invoke('presets:save', {name, group, settings, replaceId});
  await loadPresets();
  toast(t('Preset saved'));
}

export function presetGroups() {
  const m = new Map();
  for (const p of presets.value) {if (!m.has(p.group)) m.set(p.group, []); m.get(p.group).push(p);}
  return [...m.entries()];
}

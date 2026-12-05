// Latent: XMP sidecars and Lightroom presets. Writes crs: settings, reads .xmp sidecars, .xmp presets and .lrtemplate presets.
import {SCHEMA, HUES} from './develop.js';

const PROFILE_TO_ADOBE = {Color: 'Adobe Color', Neutral: 'Adobe Neutral', Vivid: 'Adobe Vivid', Landscape: 'Adobe Landscape', Portrait: 'Adobe Portrait', Standard: 'Adobe Standard', Flat: 'Camera Flat', Monochrome: 'Adobe Monochrome'};
const ADOBE_TO_PROFILE = {
  'adobe color': 'Color', 'adobe neutral': 'Neutral', 'adobe vivid': 'Vivid', 'adobe landscape': 'Landscape', 'adobe portrait': 'Portrait', 'adobe standard': 'Standard',
  'adobe monochrome': 'Monochrome', 'camera standard': 'Standard', 'camera neutral': 'Neutral', 'camera vivid': 'Vivid', 'camera landscape': 'Landscape',
  'camera portrait': 'Portrait', 'camera flat': 'Flat', 'camera monochrome': 'Monochrome', 'camera faithful': 'Neutral', 'camera natural': 'Neutral',
  'camera st': 'Standard', 'camera vv': 'Vivid', 'camera ls': 'Landscape', 'camera pt': 'Portrait', 'camera fl': 'Flat', 'camera mc': 'Monochrome', 'camera nl': 'Neutral',
};

const LEGACY = {
  Exposure: 'Exposure2012', Clarity: 'Clarity2012', SplitToningShadowHue: 'ColorGradeShadowHue', SplitToningShadowSaturation: 'ColorGradeShadowSat',
  SplitToningHighlightHue: 'ColorGradeHighlightHue', SplitToningHighlightSaturation: 'ColorGradeHighlightSat',
};

const LATENT_ONLY = new Set(['Orientation', 'CropAspect', 'ProfileAmount', 'PerspectiveUpright', 'UprightGuides', 'IncrementalTemperature', 'IncrementalTint']);

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = s => String(s).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#xA;/gi, '\n').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');

function fmtNum(k, v) {
  const step = SCHEMA[k]?.step || 1;
  if (k === 'Exposure2012') return (v >= 0 ? '+' : '') + v.toFixed(2);
  if (step < 1) return String(Math.round(v / step) * step).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  const n = Math.round(v);
  return SCHEMA[k]?.min < 0 && n > 0 ? '+' + n : String(n);
}

function serializeSettings(settings) {
  const attrs = [], elems = [], latent = [];
  for (const [k, v] of Object.entries(settings)) {
    if (!SCHEMA[k] || v == null) continue;
    if (LATENT_ONLY.has(k)) {latent.push([k, v]); continue;}
    if (k === 'CameraProfile') {attrs.push(['CameraProfile', PROFILE_TO_ADOBE[v] || v]); latent.push(['Profile', v]); continue;}
    if (SCHEMA[k].kind === 'curve') {
      elems.push(`<crs:${k}><rdf:Seq>${v.map(([x, y]) => `<rdf:li>${Math.round(x)}, ${Math.round(y)}</rdf:li>`).join('')}</rdf:Seq></crs:${k}>`);
      continue;
    }
    if (typeof v === 'boolean') {attrs.push([k, k === 'LensProfileEnable' || k === 'AutoLateralCA' ? (v ? '1' : '0') : (v ? 'True' : 'False')]); continue;}
    if (typeof v === 'number') {attrs.push([k, fmtNum(k, v)]); continue;}
    if (typeof v === 'object') {latent.push([k, JSON.stringify(v)]); continue;}
    attrs.push([k, v]);
  }
  if ('CropLeft' in settings || 'CropAngle' in settings) {
    const s = settings;
    const has = (s.CropLeft || 0) > 0 || (s.CropTop || 0) > 0 || (s.CropRight ?? 1) < 1 || (s.CropBottom ?? 1) < 1 || (s.CropAngle || 0) !== 0;
    attrs.push(['HasCrop', has ? 'True' : 'False']);
  }
  return {attrs, elems, latent};
}

export function toXMP(settings, meta = {}) {
  const {attrs, elems, latent} = serializeSettings(settings);
  const lines = [
    '<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>',
    '<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Latent">',
    ' <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
    '  <rdf:Description rdf:about=""',
    '    xmlns:xmp="http://ns.adobe.com/xap/1.0/"',
    '    xmlns:dc="http://purl.org/dc/elements/1.1/"',
    '    xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"',
    '    xmlns:latent="https://latent.gzowo.fun/ns/1.0/"',
    `    xmp:CreatorTool="Latent ${esc(meta.version || '')}"`,
    `    xmp:MetadataDate="${new Date().toISOString()}"`,
  ];
  if (meta.rating != null) lines.push(`    xmp:Rating="${meta.flag === -1 ? -1 : meta.rating}"`);
  if (meta.label) lines.push(`    xmp:Label="${esc(meta.label)}"`);
  if (meta.flag != null) lines.push(`    latent:Flag="${meta.flag}"`);
  lines.push('    crs:Version="16.0"', '    crs:ProcessVersion="11.0"', '    crs:HasSettings="True"');
  for (const [k, v] of attrs) lines.push(`    crs:${k}="${esc(v)}"`);
  for (const [k, v] of latent) lines.push(`    latent:${k}="${esc(typeof v === 'object' ? JSON.stringify(v) : v)}"`);
  lines[lines.length - 1] += '>';
  if (meta.title) lines.push(`   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${esc(meta.title)}</rdf:li></rdf:Alt></dc:title>`);
  if (meta.caption) lines.push(`   <dc:description><rdf:Alt><rdf:li xml:lang="x-default">${esc(meta.caption)}</rdf:li></rdf:Alt></dc:description>`);
  if (meta.keywords?.length) lines.push(`   <dc:subject><rdf:Bag>${meta.keywords.map(k => `<rdf:li>${esc(k)}</rdf:li>`).join('')}</rdf:Bag></dc:subject>`);
  for (const e of elems) lines.push('   ' + e);
  lines.push('  </rdf:Description>', ' </rdf:RDF>', '</x:xmpmeta>', '<?xpacket end="w"?>', '');
  return lines.join('\n');
}

export function presetXMP(preset) {
  const {attrs, elems, latent} = serializeSettings(preset.settings);
  const uuid = preset.uuid || randomUUID();
  const lines = [
    '<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Latent">',
    ' <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
    '  <rdf:Description rdf:about=""',
    '    xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"',
    '    xmlns:latent="https://latent.gzowo.fun/ns/1.0/"',
    '    crs:PresetType="Normal"',
    `    crs:UUID="${uuid}"`,
    '    crs:SupportsAmount="True"',
    '    crs:SupportsColor="True"',
    '    crs:SupportsMonochrome="True"',
    '    crs:SupportsHighDynamicRange="True"',
    '    crs:SupportsNormalDynamicRange="True"',
    '    crs:SupportsSceneReferred="True"',
    '    crs:SupportsOutputReferred="True"',
    '    crs:Version="16.0"',
    '    crs:ProcessVersion="11.0"',
    '    crs:HasSettings="True"',
  ];
  for (const [k, v] of attrs) lines.push(`    crs:${k}="${esc(v)}"`);
  for (const [k, v] of latent) lines.push(`    latent:${k}="${esc(typeof v === 'object' ? JSON.stringify(v) : v)}"`);
  lines[lines.length - 1] += '>';
  lines.push(`   <crs:Name><rdf:Alt><rdf:li xml:lang="x-default">${esc(preset.name)}</rdf:li></rdf:Alt></crs:Name>`);
  lines.push(`   <crs:Group><rdf:Alt><rdf:li xml:lang="x-default">${esc(preset.group || 'User Presets')}</rdf:li></rdf:Alt></crs:Group>`);
  for (const e of elems) lines.push('   ' + e);
  lines.push('  </rdf:Description>', ' </rdf:RDF>', '</x:xmpmeta>', '');
  return lines.join('\n');
}

function randomUUID() {
  const h = '0123456789ABCDEF';
  let s = '';
  for (let i = 0; i < 32; i++) s += h[Math.floor(Math.random() * 16)];
  return s;
}

function coerce(k, raw) {
  const s = SCHEMA[k];
  const v = unesc(raw).trim();
  if (!s) return v;
  if (s.kind === 'bool' || typeof s.def === 'boolean') return /^(true|1)$/i.test(v);
  if (s.min != null) {const n = parseFloat(v); return Number.isFinite(n) ? Math.min(s.max, Math.max(s.min, n)) : undefined;}
  return v;
}

function altText(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}>\\s*<rdf:Alt>([\\s\\S]*?)</rdf:Alt>\\s*</${tag}>`));
  if (m) {const li = m[1].match(/<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/); return li ? unesc(li[1]) : '';}
  const a = xml.match(new RegExp(`\\b${tag}="([^"]*)"`));
  return a ? unesc(a[1]) : '';
}

export function parseXMP(xml) {
  const settings = {};
  const meta = {};
  const desc = xml;
  const attrRe = /\b(crs|latent):([A-Za-z0-9]+)="([^"]*)"/g;
  let m;
  const latent = {};
  while ((m = attrRe.exec(desc))) {
    const [, ns, key, val] = m;
    if (ns === 'latent') {latent[key] = unesc(val); continue;}
    applyKey(settings, key, val);
  }
  const elRe = /<crs:([A-Za-z0-9]+)>([\s\S]*?)<\/crs:\1>/g;
  while ((m = elRe.exec(desc))) {
    const [, key, body] = m;
    if (/^ToneCurvePV2012(Red|Green|Blue)?$/.test(key)) {
      const pts = [...body.matchAll(/<rdf:li>\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*<\/rdf:li>/g)].map(x => [+x[1], +x[2]]);
      if (pts.length >= 2) settings[key] = pts;
    } else if (key === 'Look') {
      const nm = body.match(/crs:Name="([^"]*)"/) || body.match(/<crs:Name>([^<]*)<\/crs:Name>/);
      if (nm) {const p = ADOBE_TO_PROFILE[unesc(nm[1]).toLowerCase()]; if (p) settings.CameraProfile = p;}
    } else if (!/^(Name|Group|ShortName|SortName|Description|Cluster|Contexts|Copyright|ContactInfo)$/.test(key) && !/<rdf:/.test(body)) {
      applyKey(settings, key, body);
    }
  }
  const lookAttr = xml.match(/<crs:Look[^>]*crs:Name="([^"]*)"/);
  if (lookAttr) {const p = ADOBE_TO_PROFILE[unesc(lookAttr[1]).toLowerCase()]; if (p) settings.CameraProfile = p;}
  for (const [k, v] of Object.entries(latent)) {
    if (k === 'Profile') settings.CameraProfile = v;
    else if (k === 'Flag') meta.flag = +v;
    else if (SCHEMA[k]) {
      if (SCHEMA[k].kind === 'json') {try {settings[k] = JSON.parse(v);} catch {}}
      else if (SCHEMA[k].kind === 'enum' && /^-?\d+$/.test(v)) settings[k] = +v;
      else settings[k] = coerce(k, v);
    }
  }
  if (settings.HasCrop === false) for (const k of ['CropLeft', 'CropTop', 'CropRight', 'CropBottom', 'CropAngle']) delete settings[k];
  delete settings.HasCrop;
  const rating = xml.match(/\bxmp:Rating="(-?\d+)"/);
  if (rating) {const r = +rating[1]; if (r < 0) meta.flag = -1; else meta.rating = Math.min(5, r);}
  const label = xml.match(/\bxmp:Label="([^"]*)"/);
  if (label) meta.label = unesc(label[1]);
  meta.title = altText(xml, 'dc:title');
  meta.caption = altText(xml, 'dc:description');
  const subj = xml.match(/<dc:subject>\s*<rdf:Bag>([\s\S]*?)<\/rdf:Bag>/);
  if (subj) meta.keywords = [...subj[1].matchAll(/<rdf:li>([\s\S]*?)<\/rdf:li>/g)].map(x => unesc(x[1]));
  const name = altText(xml, 'crs:Name');
  const group = altText(xml, 'crs:Group');
  const presetType = (xml.match(/crs:PresetType="([^"]*)"/) || [])[1];
  const hasSettings = /crs:HasSettings="True"/i.test(xml) || Object.keys(settings).length > 0;
  return {settings, meta, name, group, presetType, hasSettings, uuid: (xml.match(/crs:UUID="([^"]*)"/) || [])[1]};
}

function applyKey(settings, key, val) {
  if (key === 'CameraProfile') {
    const p = ADOBE_TO_PROFILE[unesc(val).trim().toLowerCase()];
    if (p) settings.CameraProfile = p;
    return;
  }
  if (key === 'HasCrop') {settings.HasCrop = /true/i.test(val); return;}
  if (LEGACY[key] && !SCHEMA[key]) key = LEGACY[key];
  if (!SCHEMA[key]) return;
  if (key === 'WhiteBalance') {settings.WhiteBalance = unesc(val); return;}
  if (key === 'CameraProfile') return;
  const v = coerce(key, val);
  if (v !== undefined && v !== '') settings[key] = v;
}

export function parseLrTemplate(text) {
  let i = 0;
  const src = text.replace(/^﻿/, '');
  const ws = () => {
    for (;;) {
      while (i < src.length && /\s/.test(src[i])) i++;
      if (src.startsWith('--', i)) {while (i < src.length && src[i] !== '\n') i++; continue;}
      break;
    }
  };
  const str = () => {
    const q = src[i++];
    let out = '';
    while (i < src.length && src[i] !== q) {
      if (src[i] === '\\') {i++; const c = src[i++]; out += c === 'n' ? '\n' : c === 't' ? '\t' : c;}
      else out += src[i++];
    }
    i++;
    return out;
  };
  const longStr = () => {
    const m = src.slice(i).match(/^\[(=*)\[/);
    const close = ']' + m[1] + ']';
    i += m[0].length;
    const end = src.indexOf(close, i);
    const out = src.slice(i, end);
    i = end + close.length;
    return out;
  };
  const value = () => {
    ws();
    const c = src[i];
    if (c === '{') return table();
    if (c === '"' || c === "'") return str();
    if (c === '[' && /^\[=*\[/.test(src.slice(i))) return longStr();
    const m = src.slice(i).match(/^(-?\d+(\.\d+)?([eE][-+]?\d+)?|true|false|nil|[A-Za-z_][\w.]*)/);
    if (!m) throw new Error('Unexpected token in preset at ' + i);
    i += m[0].length;
    if (m[0] === 'true') return true;
    if (m[0] === 'false') return false;
    if (m[0] === 'nil') return null;
    if (/^-?\d/.test(m[0])) return +m[0];
    if (src[i] === '(' || src[i] === '"') {ws(); return value();}
    return m[0];
  };
  const table = () => {
    i++;
    const obj = {}, arr = [];
    for (;;) {
      ws();
      if (src[i] === '}') {i++; break;}
      let key = null;
      const km = src.slice(i).match(/^([A-Za-z_]\w*)\s*=(?!=)/);
      if (km) {key = km[1]; i += km[0].length;}
      else if (src[i] === '[' && !/^\[=*\[/.test(src.slice(i))) {i++; key = value(); ws(); i++; ws(); i++;}
      const v = value();
      if (key == null) arr.push(v); else obj[key] = v;
      ws();
      if (src[i] === ',' || src[i] === ';') i++;
    }
    return arr.length && !Object.keys(obj).length ? arr : Object.assign(arr.length ? {_: arr} : {}, obj);
  };
  ws();
  const eq = src.indexOf('=');
  i = eq >= 0 && /^\s*s\s*=/.test(src) ? eq + 1 : 0;
  const root = value();
  const raw = root?.value?.settings || root?.settings || {};
  const settings = {};
  for (let [k, v] of Object.entries(raw)) {
    if (/^ToneCurvePV2012(Red|Green|Blue)?$/.test(k) && Array.isArray(v)) {
      const pts = [];
      for (let j = 0; j + 1 < v.length; j += 2) pts.push([v[j], v[j + 1]]);
      if (pts.length >= 2) settings[k] = pts;
      continue;
    }
    if (k === 'CameraProfile') {const p = ADOBE_TO_PROFILE[String(v).toLowerCase()]; if (p) settings.CameraProfile = p; continue;}
    if (k === 'Look' && v?.Name) {const p = ADOBE_TO_PROFILE[String(v.Name).toLowerCase()]; if (p) settings.CameraProfile = p; continue;}
    if (LEGACY[k] && !SCHEMA[k]) k = LEGACY[k];
    if (!SCHEMA[k]) continue;
    if (typeof v === 'number' && SCHEMA[k].min != null) settings[k] = Math.min(SCHEMA[k].max, Math.max(SCHEMA[k].min, v));
    else if (typeof v === 'boolean' || typeof v === 'string') settings[k] = SCHEMA[k].kind === 'bool' ? !!v : v;
  }
  const title = root?.title || root?.internalName || 'Imported preset';
  return {name: String(title).replace(/^\$\$\$\/[^=]*=/, ''), group: 'Imported', settings};
}

export const HUE_KEYS = HUES;

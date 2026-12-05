// Latent: develop settings model. Keys follow Adobe Camera Raw XMP (crs:) names so presets and sidecars interoperate.
export const HUES = ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'];

const R = (min, max, def = 0, step = 1) => ({min, max, def, step});

export const SCHEMA = {
  WhiteBalance: {def: 'As Shot', kind: 'enum'},
  Temperature: R(2000, 50000, 5500, 1),
  Tint: R(-150, 150, 0, 1),
  IncrementalTemperature: R(-100, 100, 0, 1),
  IncrementalTint: R(-100, 100, 0, 1),
  Exposure2012: R(-5, 5, 0, 0.01),
  Contrast2012: R(-100, 100),
  Highlights2012: R(-100, 100),
  Shadows2012: R(-100, 100),
  Whites2012: R(-100, 100),
  Blacks2012: R(-100, 100),
  Texture: R(-100, 100),
  Clarity2012: R(-100, 100),
  Dehaze: R(-100, 100),
  Vibrance: R(-100, 100),
  Saturation: R(-100, 100),

  ParametricShadows: R(-100, 100),
  ParametricDarks: R(-100, 100),
  ParametricLights: R(-100, 100),
  ParametricHighlights: R(-100, 100),
  ParametricShadowSplit: R(10, 70, 25),
  ParametricMidtoneSplit: R(20, 80, 50),
  ParametricHighlightSplit: R(30, 90, 75),
  ToneCurvePV2012: {def: [[0, 0], [255, 255]], kind: 'curve'},
  ToneCurvePV2012Red: {def: [[0, 0], [255, 255]], kind: 'curve'},
  ToneCurvePV2012Green: {def: [[0, 0], [255, 255]], kind: 'curve'},
  ToneCurvePV2012Blue: {def: [[0, 0], [255, 255]], kind: 'curve'},

  ConvertToGrayscale: {def: false, kind: 'bool'},

  ColorGradeShadowHue: R(0, 359), ColorGradeShadowSat: R(0, 100), ColorGradeShadowLum: R(-100, 100),
  ColorGradeMidtoneHue: R(0, 359), ColorGradeMidtoneSat: R(0, 100), ColorGradeMidtoneLum: R(-100, 100),
  ColorGradeHighlightHue: R(0, 359), ColorGradeHighlightSat: R(0, 100), ColorGradeHighlightLum: R(-100, 100),
  ColorGradeGlobalHue: R(0, 359), ColorGradeGlobalSat: R(0, 100), ColorGradeGlobalLum: R(-100, 100),
  ColorGradeBlending: R(0, 100, 50),
  SplitToningBalance: R(-100, 100),

  Sharpness: R(0, 150, 40),
  SharpenRadius: R(0.5, 3, 1, 0.1),
  SharpenDetail: R(0, 100, 25),
  SharpenEdgeMasking: R(0, 100, 0),
  LuminanceSmoothing: R(0, 100, 0),
  LuminanceNoiseReductionDetail: R(0, 100, 50),
  LuminanceNoiseReductionContrast: R(0, 100, 0),
  ColorNoiseReduction: R(0, 100, 25),
  ColorNoiseReductionDetail: R(0, 100, 50),
  ColorNoiseReductionSmoothness: R(0, 100, 50),

  LensProfileEnable: {def: true, kind: 'bool'},
  AutoLateralCA: {def: true, kind: 'bool'},
  LensProfileDistortionScale: R(0, 200, 100),
  LensProfileVignettingScale: R(0, 200, 100),
  LensManualDistortionAmount: R(-100, 100),
  VignetteAmount: R(-100, 100),
  VignetteMidpoint: R(0, 100, 50),
  DefringePurpleAmount: R(0, 20),
  DefringeGreenAmount: R(0, 20),

  PerspectiveUpright: {def: 0, kind: 'enum'},
  PerspectiveVertical: R(-100, 100),
  PerspectiveHorizontal: R(-100, 100),
  PerspectiveRotate: R(-10, 10, 0, 0.1),
  PerspectiveAspect: R(-100, 100),
  PerspectiveScale: R(50, 150, 100),
  PerspectiveX: R(-100, 100, 0, 0.1),
  PerspectiveY: R(-100, 100, 0, 0.1),
  UprightGuides: {def: null, kind: 'json'},

  CropLeft: R(0, 1, 0, 0.0001), CropTop: R(0, 1, 0, 0.0001), CropRight: R(0, 1, 1, 0.0001), CropBottom: R(0, 1, 1, 0.0001),
  CropAngle: R(-45, 45, 0, 0.01),
  CropConstrainToWarp: {def: true, kind: 'bool'},
  CropAspect: {def: 'original', kind: 'enum'},

  PostCropVignetteAmount: R(-100, 100),
  PostCropVignetteMidpoint: R(0, 100, 50),
  PostCropVignetteRoundness: R(-100, 100),
  PostCropVignetteFeather: R(0, 100, 50),
  PostCropVignetteHighlightContrast: R(0, 100),
  PostCropVignetteStyle: {def: 1, kind: 'enum'},
  GrainAmount: R(0, 100),
  GrainSize: R(0, 100, 25),
  GrainFrequency: R(0, 100, 50),

  ShadowTint: R(-100, 100),
  RedHue: R(-100, 100), RedSaturation: R(-100, 100),
  GreenHue: R(-100, 100), GreenSaturation: R(-100, 100),
  BlueHue: R(-100, 100), BlueSaturation: R(-100, 100),

  CameraProfile: {def: 'Color', kind: 'enum'},
  ProfileAmount: R(0, 200, 100),
  Orientation: {def: 0, kind: 'enum'},
};
for (const h of HUES) {
  SCHEMA['HueAdjustment' + h] = R(-100, 100);
  SCHEMA['SaturationAdjustment' + h] = R(-100, 100);
  SCHEMA['LuminanceAdjustment' + h] = R(-100, 100);
  SCHEMA['GrayMixer' + h] = R(-100, 100);
}

export const RAW_ONLY_DEFAULTS = {Sharpness: 40, ColorNoiseReduction: 25};
export const NONRAW_DEFAULTS = {Sharpness: 0, ColorNoiseReduction: 0, LensProfileEnable: false};

export function defaults(isRaw = true, asShot = null) {
  const d = {};
  for (const [k, v] of Object.entries(SCHEMA)) d[k] = structuredClone(v.def);
  Object.assign(d, isRaw ? RAW_ONLY_DEFAULTS : NONRAW_DEFAULTS);
  if (isRaw && asShot) {d.Temperature = asShot.temp; d.Tint = asShot.tint;}
  return d;
}

export function isDefault(key, value, base) {
  const d = base ? base[key] : SCHEMA[key]?.def;
  return JSON.stringify(value) === JSON.stringify(d);
}

export function clampValue(key, v) {
  const s = SCHEMA[key];
  if (!s || s.min == null) return v;
  const step = s.step || 1;
  v = Math.min(s.max, Math.max(s.min, v));
  return Math.round(v / step) * step;
}

export function changedKeys(settings, base) {
  return Object.keys(settings).filter(k => SCHEMA[k] && !isDefault(k, settings[k], base));
}

export const GROUPS = {
  whiteBalance: ['WhiteBalance', 'Temperature', 'Tint', 'IncrementalTemperature', 'IncrementalTint'],
  basicTone: ['Exposure2012', 'Contrast2012', 'Highlights2012', 'Shadows2012', 'Whites2012', 'Blacks2012'],
  presence: ['Texture', 'Clarity2012', 'Dehaze', 'Vibrance', 'Saturation'],
  toneCurve: ['ParametricShadows', 'ParametricDarks', 'ParametricLights', 'ParametricHighlights', 'ParametricShadowSplit', 'ParametricMidtoneSplit', 'ParametricHighlightSplit', 'ToneCurvePV2012', 'ToneCurvePV2012Red', 'ToneCurvePV2012Green', 'ToneCurvePV2012Blue'],
  hsl: HUES.flatMap(h => ['HueAdjustment' + h, 'SaturationAdjustment' + h, 'LuminanceAdjustment' + h]),
  treatment: ['ConvertToGrayscale', ...HUES.map(h => 'GrayMixer' + h)],
  colorGrading: Object.keys(SCHEMA).filter(k => k.startsWith('ColorGrade') || k === 'SplitToningBalance'),
  sharpening: ['Sharpness', 'SharpenRadius', 'SharpenDetail', 'SharpenEdgeMasking'],
  noise: ['LuminanceSmoothing', 'LuminanceNoiseReductionDetail', 'LuminanceNoiseReductionContrast', 'ColorNoiseReduction', 'ColorNoiseReductionDetail', 'ColorNoiseReductionSmoothness'],
  lens: ['LensProfileEnable', 'AutoLateralCA', 'LensProfileDistortionScale', 'LensProfileVignettingScale', 'LensManualDistortionAmount', 'VignetteAmount', 'VignetteMidpoint', 'DefringePurpleAmount', 'DefringeGreenAmount'],
  transform: ['PerspectiveUpright', 'PerspectiveVertical', 'PerspectiveHorizontal', 'PerspectiveRotate', 'PerspectiveAspect', 'PerspectiveScale', 'PerspectiveX', 'PerspectiveY', 'UprightGuides'],
  crop: ['CropLeft', 'CropTop', 'CropRight', 'CropBottom', 'CropAngle', 'CropConstrainToWarp', 'CropAspect'],
  effects: Object.keys(SCHEMA).filter(k => k.startsWith('PostCropVignette') || k.startsWith('Grain')),
  calibration: ['ShadowTint', 'RedHue', 'RedSaturation', 'GreenHue', 'GreenSaturation', 'BlueHue', 'BlueSaturation'],
  profile: ['CameraProfile', 'ProfileAmount'],
};

export function pick(settings, keys) {
  const o = {};
  for (const k of keys) if (k in settings) o[k] = structuredClone(settings[k]);
  return o;
}

export function applyPreset(settings, preset, amount = 1) {
  const out = structuredClone(settings);
  for (const [k, v] of Object.entries(preset)) {
    if (k.startsWith('__rel_')) {
      const key = k.slice(6);
      if (!SCHEMA[key]) continue;
      out[key] = clampValue(key, (settings[key] ?? SCHEMA[key].def) + v * amount);
      if ((key === 'Temperature' || key === 'Tint') && !('WhiteBalance' in preset)) out.WhiteBalance = 'Custom';
      continue;
    }
    if ((k === 'Temperature' || k === 'Tint') && !('WhiteBalance' in preset)) out.WhiteBalance = 'Custom';
    const s = SCHEMA[k];
    if (!s) continue;
    if (amount !== 1 && typeof v === 'number' && s.min != null && !/Hue$/.test(k)) {
      const base = settings[k] ?? s.def;
      out[k] = clampValue(k, base + (v - base) * amount);
    } else out[k] = structuredClone(v);
  }
  return out;
}

export function geometryKey(s) {
  return JSON.stringify(pick(s, [...GROUPS.lens, ...GROUPS.transform, ...GROUPS.crop, 'Orientation']));
}

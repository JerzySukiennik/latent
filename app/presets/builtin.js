// Latent: built-in develop presets. Settings use crs: names, so they behave like Lightroom presets.
const C = (a, b, c, d) => [[0, a], [64, b], [192, c], [255, d]].filter(Boolean);
const curve = (...pts) => pts;

const GROUPS = {
  'Latent · Color': {
    'Natural Pop': {Contrast2012: 12, Highlights2012: -20, Shadows2012: 18, Clarity2012: 8, Vibrance: 22, Saturation: 2},
    'Warm Afternoon': {IncrementalTemperature: 14, Temperature: '+600', Vibrance: 14, Highlights2012: -15, ColorGradeHighlightHue: 45, ColorGradeHighlightSat: 18, ColorGradeBlending: 60},
    'Cool Morning': {Temperature: '-500', IncrementalTemperature: -12, Tint: '+4', Vibrance: 10, Shadows2012: 12, ColorGradeShadowHue: 215, ColorGradeShadowSat: 14},
    'Soft Pastel': {Contrast2012: -25, Highlights2012: -30, Shadows2012: 30, Whites2012: 12, Blacks2012: 18, Vibrance: -8, Saturation: -12, Clarity2012: -10, ParametricShadows: 18},
    'Rich Contrast': {Contrast2012: 30, Highlights2012: -25, Shadows2012: 10, Whites2012: 10, Blacks2012: -18, Clarity2012: 14, Vibrance: 15, ToneCurvePV2012: curve([0, 0], [64, 54], [128, 128], [192, 200], [255, 255])},
    'Muted Matte': {Contrast2012: -10, Saturation: -18, Vibrance: -6, ToneCurvePV2012: curve([0, 30], [70, 72], [128, 128], [190, 188], [255, 240]), GrainAmount: 10},
    'Bright & Airy': {Exposure2012: 0.35, Contrast2012: -18, Highlights2012: -40, Shadows2012: 35, Whites2012: 15, Vibrance: 8, Saturation: -6, Clarity2012: -6, LuminanceAdjustmentBlue: 10, LuminanceAdjustmentAqua: 10},
    'Moody': {Exposure2012: -0.3, Contrast2012: 18, Highlights2012: -45, Shadows2012: -10, Blacks2012: -12, Vibrance: -10, Saturation: -12, Clarity2012: 12, PostCropVignetteAmount: -18, ColorGradeShadowHue: 205, ColorGradeShadowSat: 12},
  },
  'Latent · Film': {
    'Faded Film': {Contrast2012: -8, ToneCurvePV2012: curve([0, 34], [64, 76], [128, 132], [192, 192], [255, 238]), Saturation: -14, ColorGradeShadowHue: 200, ColorGradeShadowSat: 10, ColorGradeHighlightHue: 40, ColorGradeHighlightSat: 12, GrainAmount: 22, GrainSize: 30},
    'Warm Film': {Temperature: '+400', IncrementalTemperature: 8, Contrast2012: 10, ToneCurvePV2012: curve([0, 18], [64, 62], [128, 132], [192, 200], [255, 248]), HueAdjustmentGreen: -12, SaturationAdjustmentGreen: -15, SaturationAdjustmentBlue: -10, ColorGradeHighlightHue: 48, ColorGradeHighlightSat: 16, GrainAmount: 18},
    'Chrome': {Contrast2012: 22, Clarity2012: 10, Vibrance: -8, Saturation: 6, SaturationAdjustmentRed: 12, SaturationAdjustmentBlue: 12, LuminanceAdjustmentBlue: -12, HueAdjustmentGreen: 10, ToneCurvePV2012: curve([0, 0], [64, 56], [128, 126], [192, 198], [255, 255])},
    'Teal & Orange': {Contrast2012: 12, HueAdjustmentOrange: -4, SaturationAdjustmentOrange: 10, HueAdjustmentAqua: 12, HueAdjustmentBlue: -18, SaturationAdjustmentGreen: -40, SaturationAdjustmentYellow: -20, ColorGradeShadowHue: 195, ColorGradeShadowSat: 26, ColorGradeHighlightHue: 35, ColorGradeHighlightSat: 22, ColorGradeBalance: 0},
    'Vintage 70s': {Temperature: '+700', IncrementalTemperature: 16, Tint: '+6', Contrast2012: -12, ToneCurvePV2012: curve([0, 40], [64, 80], [128, 134], [192, 190], [255, 232]), Saturation: -20, ColorGradeShadowHue: 30, ColorGradeShadowSat: 15, GrainAmount: 30, GrainSize: 40, PostCropVignetteAmount: -15},
    'Bleach Bypass': {Contrast2012: 40, Saturation: -45, Clarity2012: 25, Highlights2012: -20, Blacks2012: -15, ToneCurvePV2012: curve([0, 0], [64, 50], [128, 128], [192, 206], [255, 255])},
    'Cross Process': {ToneCurvePV2012Red: curve([0, 0], [64, 50], [192, 210], [255, 255]), ToneCurvePV2012Blue: curve([0, 40], [128, 120], [255, 210]), ToneCurvePV2012Green: curve([0, 0], [64, 70], [192, 200], [255, 255]), Contrast2012: 10, Saturation: 8},
  },
  'Latent · Black & White': {
    'B&W Neutral': {ConvertToGrayscale: true, Contrast2012: 10, Clarity2012: 6},
    'B&W High Contrast': {ConvertToGrayscale: true, Contrast2012: 45, Highlights2012: -20, Whites2012: 20, Blacks2012: -30, Clarity2012: 22, ToneCurvePV2012: curve([0, 0], [64, 46], [128, 128], [192, 210], [255, 255])},
    'B&W Soft': {ConvertToGrayscale: true, Contrast2012: -20, Highlights2012: -25, Shadows2012: 25, Clarity2012: -12, ToneCurvePV2012: curve([0, 18], [128, 130], [255, 245])},
    'B&W Red Filter': {ConvertToGrayscale: true, GrayMixerRed: 30, GrayMixerOrange: 25, GrayMixerYellow: 10, GrayMixerBlue: -45, GrayMixerAqua: -30, Contrast2012: 20},
    'B&W Selenium': {ConvertToGrayscale: true, Contrast2012: 18, ColorGradeShadowHue: 285, ColorGradeShadowSat: 12, ColorGradeHighlightHue: 40, ColorGradeHighlightSat: 4},
    'B&W Sepia': {ConvertToGrayscale: true, Contrast2012: 8, ColorGradeMidtoneHue: 38, ColorGradeMidtoneSat: 22, ColorGradeHighlightHue: 45, ColorGradeHighlightSat: 10},
    'B&W Film Grain': {ConvertToGrayscale: true, Contrast2012: 25, Clarity2012: 10, GrainAmount: 40, GrainSize: 35, GrainFrequency: 60, PostCropVignetteAmount: -12},
  },
  'Latent · Night & Sky': {
    'Night City': {Exposure2012: 0.2, Highlights2012: -50, Shadows2012: 30, Blacks2012: -10, Clarity2012: 12, Dehaze: 10, Vibrance: 18, LuminanceSmoothing: 25, ColorNoiseReduction: 40, Temperature: '-300', IncrementalTemperature: -6},
    'Astro': {Temperature: 3900, WhiteBalance: 'Custom', Tint: 8, Contrast2012: 20, Highlights2012: -20, Shadows2012: -10, Blacks2012: -25, Clarity2012: 30, Dehaze: 25, Vibrance: 30, LuminanceSmoothing: 20, ColorNoiseReduction: 50},
    'Moon Detail': {Exposure2012: -0.4, Highlights2012: -60, Whites2012: -10, Blacks2012: -40, Texture: 40, Clarity2012: 35, Dehaze: 15, Sharpness: 70, SharpenRadius: 0.8, SharpenDetail: 40, Saturation: -60},
    'Golden Hour': {Temperature: '+900', IncrementalTemperature: 18, Tint: '+6', Highlights2012: -25, Shadows2012: 12, Vibrance: 20, SaturationAdjustmentOrange: 10, ColorGradeHighlightHue: 40, ColorGradeHighlightSat: 20, ColorGradeShadowHue: 250, ColorGradeShadowSat: 8},
    'Blue Hour': {Temperature: '-700', IncrementalTemperature: -16, Tint: '+6', Contrast2012: 10, Highlights2012: -30, Shadows2012: 20, Vibrance: 18, SaturationAdjustmentBlue: 15, ColorGradeShadowHue: 225, ColorGradeShadowSat: 16},
    'Sunset Boost': {Highlights2012: -40, Shadows2012: 15, Vibrance: 28, SaturationAdjustmentOrange: 18, SaturationAdjustmentRed: 12, SaturationAdjustmentPurple: 10, Dehaze: 12, ColorGradeHighlightHue: 30, ColorGradeHighlightSat: 15},
  },
  'Latent · Landscape': {
    'Landscape Vivid': {CameraProfile: 'Landscape', Contrast2012: 15, Highlights2012: -35, Shadows2012: 25, Clarity2012: 15, Dehaze: 8, Vibrance: 25},
    'Foliage Pop': {HueAdjustmentYellow: -10, SaturationAdjustmentYellow: 12, SaturationAdjustmentGreen: 20, LuminanceAdjustmentGreen: 8, Vibrance: 12, Clarity2012: 10},
    'Haze Cut': {Dehaze: 30, Contrast2012: 8, Vibrance: 10, Highlights2012: -15},
    'Big Sky': {Highlights2012: -55, Whites2012: -5, LuminanceAdjustmentBlue: -18, SaturationAdjustmentBlue: 15, Dehaze: 12, Clarity2012: 10, Texture: 8},
  },
  'Latent · Portrait': {
    'Soft Skin': {CameraProfile: 'Portrait', Texture: -25, Clarity2012: -12, Highlights2012: -15, Shadows2012: 10, LuminanceAdjustmentOrange: 8, SaturationAdjustmentOrange: -6},
    'Warm Glow': {Temperature: '+400', IncrementalTemperature: 8, Exposure2012: 0.15, Contrast2012: -8, Highlights2012: -20, Texture: -10, ColorGradeHighlightHue: 38, ColorGradeHighlightSat: 14, PostCropVignetteAmount: -10},
    'Clean Portrait': {Contrast2012: 8, Highlights2012: -12, Shadows2012: 8, Texture: -8, Vibrance: 8, SaturationAdjustmentOrange: -4, LuminanceAdjustmentOrange: 6, Sharpness: 45},
  },
  'Latent · Fixes': {
    'Lift Shadows': {Shadows2012: 45, Blacks2012: 10},
    'Recover Highlights': {Highlights2012: -70, Whites2012: -15},
    'High ISO Clean': {LuminanceSmoothing: 40, LuminanceNoiseReductionDetail: 45, ColorNoiseReduction: 45, Sharpness: 30, SharpenEdgeMasking: 40},
    'Sharpen More': {Sharpness: 70, SharpenRadius: 1.0, SharpenDetail: 35, SharpenEdgeMasking: 20},
    'Add Vignette': {PostCropVignetteAmount: -25, PostCropVignetteMidpoint: 40, PostCropVignetteFeather: 70},
    'Fine Grain': {GrainAmount: 20, GrainSize: 20, GrainFrequency: 50},
    'Straighten Verticals': {PerspectiveVertical: -20},
    'Reset Color': {Vibrance: 0, Saturation: 0, ...Object.fromEntries(['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'].flatMap(h => [['HueAdjustment' + h, 0], ['SaturationAdjustment' + h, 0], ['LuminanceAdjustment' + h, 0]]))},
  },
};

function normalize(settings) {
  const out = {};
  for (const [k, v] of Object.entries(settings)) {
    if (k === 'ColorGradeBalance') {out.SplitToningBalance = v; continue;}
    if (typeof v === 'string' && /^[+-]\d+$/.test(v)) {out['__rel_' + k] = +v; continue;}
    out[k] = v;
  }
  return out;
}

export const BUILTIN_PRESETS = Object.entries(GROUPS).flatMap(([group, items]) => Object.entries(items).map(([name, settings]) => ({id: `builtin:${group}/${name}`, name, group, settings: normalize(settings), builtin: true})));

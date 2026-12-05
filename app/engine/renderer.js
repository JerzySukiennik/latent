// Latent: the develop renderer. Uploads a decoded source and runs the GPU passes with per-stage caching.
import {GPU} from './gpu.js';
import * as SH from './shaders.js';
import {CameraColor, convert, incrementalGains, M, gradeVector, WB_PRESETS} from './color.js';
import {baseCurveLUT, profileUniform, curvesLUT, curveKey, RAW_BASELINE_EV, PROFILES} from './tone.js';
import {geometry, cropPixelSize} from './geometry.js';
import {HUES} from './develop.js';

const OUT_SPACE = {srgb: ['srgb', 0], p3: ['p3', 0], adobergb: ['adobergb', 1], rec2020: ['rec2020', 0]};

export class Renderer {
  constructor(canvas, {displaySpace = 'srgb'} = {}) {
    this.gpu = new GPU(canvas, {colorSpace: displaySpace === 'p3' ? 'display-p3' : 'srgb'});
    this.gl = this.gpu.gl;
    this.displaySpace = displaySpace;
    this.src = null;
    this.cache = new Map();
    this.lens = null;
    this.baseLUT = null; this.baseKey = '';
    this.curveTex = null; this.curveKeyStr = '';
    this.grain = this.makeGrain();
    this.hist = null;
  }

  makeGrain() {
    const gl = this.gl, n = 512;
    const d = new Uint8Array(n * n * 4);
    let s = 1234567;
    const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
    const g = () => (rnd() + rnd() + rnd() + rnd()) / 4;
    for (let i = 0; i < n * n; i++) {d[i * 4] = g() * 255; d[i * 4 + 1] = g() * 255; d[i * 4 + 2] = 128; d[i * 4 + 3] = 255;}
    const coarse = new Uint8Array(d.length);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let a = 0; for (let k = 0; k < 4; k++) a += d[(((y + (k >> 1)) % n) * n + (x + (k & 1)) % n) * 4 + 1];
      coarse[(y * n + x) * 4 + 1] = a / 4;
    }
    for (let i = 0; i < n * n; i++) d[i * 4 + 1] = Math.min(255, Math.max(0, (coarse[i * 4 + 1] - 128) * 1.9 + 128));
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    return {tex: t, w: n, h: n};
  }

  setSource(src) {
    const gpu = this.gpu, gl = this.gl;
    if (this.src?.tex) gpu.freeTexture(this.src.tex);
    for (const v of this.cache.values()) gpu.release(...Object.values(v.t || {}));
    this.cache.clear();
    let w = src.width, h = src.height;
    if (Math.max(w, h) > gpu.maxTex) throw new Error(`Image is larger than this graphics card supports (${gpu.maxTex}px)`);
    const out = gpu.texture(w, h, 'rgba16f', {mip: true});
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out.tex, 0);
    const prim = src.primaries === 'camera' ? M.id() : convert(src.primaries || 'srgb', 'srgb');
    let tmp;
    if (src.data) {
      tmp = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tmp);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB16UI, w, h, 0, gl.RGB_INTEGER, gl.UNSIGNED_SHORT, src.data);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    } else {
      tmp = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tmp);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src.bitmap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    }
    const mode = src.encoding === 'srgb' ? 1 : src.encoding === 'gamma22' ? 2 : 0;
    const p = gpu.program('convert', SH.CONVERT);
    gl.useProgram(p.prog);
    gl.bindVertexArray(gpu.vao);
    gl.activeTexture(gl.TEXTURE0 + p.uniforms.uSrcU.unit);
    gl.bindTexture(gl.TEXTURE_2D, src.data ? tmp : null);
    gl.uniform1i(p.uniforms.uSrcU.loc, p.uniforms.uSrcU.unit);
    gl.activeTexture(gl.TEXTURE0 + p.uniforms.uSrcF.unit);
    gl.bindTexture(gl.TEXTURE_2D, src.data ? null : tmp);
    gl.uniform1i(p.uniforms.uSrcF.loc, p.uniforms.uSrcF.unit);
    gl.uniform1i(p.uniforms.uMode.loc, mode);
    gl.uniform1i(p.uniforms.uUint.loc, src.data ? 1 : 0);
    gl.uniform1f(p.uniforms.uScale.loc, 1 / 65535);
    gl.uniformMatrix3fv(p.uniforms.uPrim.loc, false, M.flat(prim));
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, w, h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(tmp);
    gl.bindTexture(gl.TEXTURE_2D, out.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
    if (src.bitmap?.close) src.bitmap.close();
    this.src = {width: w, height: h, tex: out, isRaw: src.kind === 'raw', id: Math.random(), info: src.info || {}};
    this.cam = new CameraColor(src.kind === 'raw' ? src.camera : null);
    this.src.asShot = src.kind === 'raw' ? this.cam.asShot() : null;
    this.analysisKey = '';
  }

  setLensProfile(p) {this.lens = p; this.cache.clear();}

  wbGains(s) {
    if (!this.src.isRaw) return incrementalGains(s.IncrementalTemperature || 0, s.IncrementalTint || 0);
    let t = s.Temperature, n = s.Tint;
    if (s.WhiteBalance === 'As Shot' && this.src.asShot) {t = this.src.asShot.temp; n = this.src.asShot.tint;}
    else if (WB_PRESETS[s.WhiteBalance]) [t, n] = WB_PRESETS[s.WhiteBalance];
    return this.cam.relativeGains(t, n);
  }

  camMatrix(s) {
    let m = this.src.isRaw ? this.cam.camToRec2020 : convert('srgb', 'rec2020');
    const cal = [[s.RedHue, s.RedSaturation], [s.GreenHue, s.GreenSaturation], [s.BlueHue, s.BlueSaturation]];
    if (cal.some(([h, v]) => h || v)) {
      const T = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      const w = [1 / 3, 1 / 3, 1 / 3];
      for (let i = 0; i < 3; i++) {
        const [hue, sat] = cal[i].map(x => (x || 0) / 100);
        const next = (i + 1) % 3, prev = (i + 2) % 3;
        const p = [0, 0, 0]; p[i] = 1;
        if (hue > 0) {p[i] -= hue * 0.35; p[next] += hue * 0.35;} else if (hue < 0) {p[i] += hue * 0.35; p[prev] -= hue * 0.35;}
        for (let k = 0; k < 3; k++) T[k][i] = w[k] + (p[k] - w[k]) * (1 + sat * 0.6);
      }
      const row = M.vec(T, [1, 1, 1]);
      for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) T[k][j] /= row[k] || 1;
      m = M.mul(T, m);
    }
    return m;
  }

  geomUniforms(g, s, region, ow, oh, dh) {
    return {
      uSrc: this.src.tex, uSrcSize: [this.src.width, this.src.height], uImgSize: [g.W, g.H], uOut: [ow, oh], uRegion: region,
      uCropC: [g.cx, g.cy], uCropS: [g.cw, g.ch], uCropAng: g.angle, uHinv: M.flat(g.Hinv), uDist: g.dist, uCA: g.ca, uVig: g.vig, uVigMid: (s.VignetteMidpoint ?? 50) / 100,
      uWB: this.wbGains(s), uCam: M.flat(this.camMatrix(s)), uGain: 1, uOrient: g.orient,
      uDehaze: dh ? (s.Dehaze || 0) / 100 : 0, uAir: dh ? dh.air : [1, 1, 1], uDH: dh ? dh.tex : null, uHasDH: dh ? 1 : 0,
    };
  }

  geomKey(s) {
    return JSON.stringify([this.src.id, s.Orientation, s.CropLeft, s.CropTop, s.CropRight, s.CropBottom, s.CropAngle, s.CropConstrainToWarp,
      s.PerspectiveVertical, s.PerspectiveHorizontal, s.PerspectiveRotate, s.PerspectiveAspect, s.PerspectiveScale, s.PerspectiveX, s.PerspectiveY,
      s.LensProfileEnable, s.LensProfileDistortionScale, s.LensProfileVignettingScale, s.LensManualDistortionAmount, s.VignetteAmount, s.VignetteMidpoint, s.AutoLateralCA,
      this.wbGains(s), s.RedHue, s.RedSaturation, s.GreenHue, s.GreenSaturation, s.BlueHue, s.BlueSaturation, !!this.lens]);
  }

  slot(name) {
    let c = this.cache.get(name);
    if (!c) {c = {k: {}, t: {}}; this.cache.set(name, c);}
    return c;
  }
  stage(c, name, key, make) {
    if (c.k[name] === key && c.t[name]) return c.t[name];
    if (c.t[name]) this.gpu.release(c.t[name]);
    c.t[name] = make();
    c.k[name] = key;
    return c.t[name];
  }

  analysis(s, g) {
    const gpu = this.gpu;
    const key = this.geomKey(s);
    const c = this.slot('analysis:' + (s.__slot || 'main'));
    const pw = g.cw >= g.ch ? 1024 : Math.round(1024 * g.cw / g.ch), ph = g.cw >= g.ch ? Math.round(1024 * g.ch / g.cw) : 1024;
    const full = [0, 0, 1, 1];
    const base = this.stage(c, 'lum0', key, () => {
      const proxy = gpu.run('geom', SH.GEOM, this.geomUniforms(g, s, full, pw, ph, null), gpu.target(pw, ph, 'rgba16f', 'proxy'));
      const t = gpu.run('loglum', SH.LOGLUM, {uImg: proxy, uOut: [pw, ph]}, gpu.target(pw, ph, 'rgba16f', 'lum0'));
      c.proxyColor = proxy;
      return t;
    });
    const dh = this.stage(c, 'dh', key, () => this.dehazeMaps(base, c.proxyColor, pw, ph, c));
    const dhAmt = s.Dehaze || 0;
    const lum = dhAmt === 0 ? base : this.stage(c, 'lum1', key + dhAmt, () => {
      const proxy = gpu.run('geom', SH.GEOM, this.geomUniforms(g, s, full, pw, ph, dh), gpu.target(pw, ph, 'rgba16f', 'proxy2'));
      const t = gpu.run('loglum', SH.LOGLUM, {uImg: proxy, uOut: [pw, ph]}, gpu.target(pw, ph, 'rgba16f', 'lum1'));
      gpu.release(proxy);
      return t;
    });
    const k2 = key + '|' + dhAmt;
    const tb = this.stage(c, 'tb', k2, () => this.guided(lum, pw, ph, 256, 9, 0.32, 'tb'));
    const cb = this.stage(c, 'cb', k2, () => this.guided(lum, pw, ph, 512, 6, 0.06, 'cb'));
    return {tb, cb, dh, proxy: c.proxyColor, lum: base, pw, ph};
  }

  down(src, iw, ih, ow, oh, tag) {
    return this.gpu.run('down', SH.DOWN, {uImg: src, uOut: [ow, oh], uIn: [iw, ih]}, this.gpu.target(ow, oh, 'rgba16f', tag));
  }
  box(src, w, h, r, tag) {
    const gpu = this.gpu;
    const a = gpu.run('box', SH.BOX, {uImg: src, uOut: [w, h], uDir: [1, 0], uR: r}, gpu.target(w, h, 'rgba16f', tag + 'a'));
    const b = gpu.run('box', SH.BOX, {uImg: a, uOut: [w, h], uDir: [0, 1], uR: r}, gpu.target(w, h, 'rgba16f', tag + 'b'));
    gpu.release(a);
    return b;
  }
  guided(lum, pw, ph, size, r, eps, tag) {
    const gpu = this.gpu;
    const w = pw >= ph ? size : Math.max(8, Math.round(size * pw / ph)), h = pw >= ph ? Math.max(8, Math.round(size * ph / pw)) : size;
    const I = this.down(lum, pw, ph, w, h, tag + 'I');
    const prep = gpu.run('gfprep', SH.GF_PREP, {uImg: I, uOut: [w, h], uMode: 0}, gpu.target(w, h, 'rgba16f', tag + 'p'));
    const m = this.box(prep, w, h, r, tag + 'm');
    const ab = gpu.run('gfab', SH.GF_AB, {uImg: m, uOut: [w, h], uEps: eps, uMode: 0}, gpu.target(w, h, 'rgba16f', tag + 'ab'));
    const out = this.box(ab, w, h, r, tag + 'o');
    gpu.release(I, prep, m, ab);
    return out;
  }
  dehazeMaps(lum, proxy, pw, ph, c) {
    const gpu = this.gpu;
    const w = pw >= ph ? 160 : Math.round(160 * pw / ph), h = pw >= ph ? Math.round(160 * ph / pw) : 160;
    const L = this.down(lum, pw, ph, w, h, 'dhL');
    const C = this.down(proxy, pw, ph, w, h, 'dhC');
    const m1 = gpu.run('minf', SH.MINF, {uImg: L, uOut: [w, h], uDir: [1, 0], uR: 5}, gpu.target(w, h, 'rgba16f', 'dhm1'));
    const m2 = gpu.run('minf', SH.MINF, {uImg: m1, uOut: [w, h], uDir: [0, 1], uR: 5}, gpu.target(w, h, 'rgba16f', 'dhm2'));
    const dark = gpu.readFloat(m2), col = gpu.readFloat(C);
    const idx = [];
    for (let i = 0; i < w * h; i++) idx.push(i);
    idx.sort((a, b) => dark[b * 4 + 1] - dark[a * 4 + 1]);
    const top = idx.slice(0, Math.max(4, Math.round(w * h * 0.002)));
    const air = [0, 0, 0];
    for (const i of top) for (let k = 0; k < 3; k++) air[k] += col[i * 4 + k] / top.length;
    const airMax = Math.max(...air, 0.05);
    const T = gpu.run('trans', SH.TRANS, {uImg: m2, uOut: [w, h], uAirMax: airMax}, gpu.target(w, h, 'rgba16f', 'dhT'));
    const prep = gpu.run('gfprep', SH.GF_PREP, {uImg: L, uP: T, uOut: [w, h], uMode: 1}, gpu.target(w, h, 'rgba16f', 'dhp'));
    const m = this.box(prep, w, h, 6, 'dhb');
    const ab = gpu.run('gfab', SH.GF_AB, {uImg: m, uOut: [w, h], uEps: 0.05, uMode: 1}, gpu.target(w, h, 'rgba16f', 'dhab'));
    const out = this.box(ab, w, h, 6, 'dho');
    gpu.release(L, C, m1, m2, T, prep, m, ab);
    out.air = air.map(v => Math.max(v, 0.02));
    return {tex: out, air: out.air};
  }

  ensureLUTs(s) {
    const gpu = this.gpu;
    const bk = (s.CameraProfile || 'Color') + this.src.isRaw;
    if (bk !== this.baseKey) {this.baseLUT = gpu.lut(baseCurveLUT(s.CameraProfile, this.src.isRaw), 1024, 1, this.baseLUT); this.baseKey = bk;}
    const ck = curveKey(s);
    if (ck !== this.curveKeyStr) {this.curveTex = gpu.lut(curvesLUT(s), 1024, 4, this.curveTex); this.curveKeyStr = ck;}
  }

  mainUniforms(s, g, region, ow, oh, maps, tx, scale) {
    const hsl = [];
    for (const h of HUES) hsl.push((s['HueAdjustment' + h] || 0) / 100, (s['SaturationAdjustment' + h] || 0) / 100, (s['LuminanceAdjustment' + h] || 0) / 100);
    const gray = s.ConvertToGrayscale || PROFILES[s.CameraProfile]?.gray;
    const mix = HUES.map(h => (s['GrayMixer' + h] || 0) / 100);
    const gv = (hk, sk) => [...gradeVector(s[hk] || 0, (s[sk] || 0) / 100 * 0.075), 0];
    const exp = (s.Exposure2012 || 0) + (this.src.isRaw ? RAW_BASELINE_EV : 0);
    return {
      uImg: maps.img, uTB: maps.tb, uCB: maps.cb, uTX: tx || maps.tb, uHasTX: tx ? 1 : 0, uBase: this.baseLUT, uCurves: this.curveTex, uGrain: this.grain,
      uOut: [ow, oh], uRegion: region, uCropPx: [g.cw, g.ch], uE: exp, uGain: Math.pow(2, exp), uAspect: g.cw / g.ch,
      uContrast: (s.Contrast2012 || 0) / 100, uHighlights: (s.Highlights2012 || 0) / 100, uShadows: (s.Shadows2012 || 0) / 100,
      uWhites: (s.Whites2012 || 0) / 100, uBlacks: (s.Blacks2012 || 0) / 100, uClarity: (s.Clarity2012 || 0) / 100, uTexture: (s.Texture || 0) / 100,
      uVib: (s.Vibrance || 0) / 100, uSat: (s.Saturation || 0) / 100, uHSL: hsl, uProf: profileUniform(s.CameraProfile), uGray: gray ? 1 : 0, uMix: mix,
      uGS: gv('ColorGradeShadowHue', 'ColorGradeShadowSat'), uGM: gv('ColorGradeMidtoneHue', 'ColorGradeMidtoneSat'), uGH: gv('ColorGradeHighlightHue', 'ColorGradeHighlightSat'), uGG: gv('ColorGradeGlobalHue', 'ColorGradeGlobalSat'),
      uGLum: [s.ColorGradeShadowLum, s.ColorGradeMidtoneLum, s.ColorGradeHighlightLum, s.ColorGradeGlobalLum].map(v => (v || 0) / 100 * 0.12),
      uGBal: [(s.SplitToningBalance || 0) / 100, (s.ColorGradeBlending ?? 50) / 100], uShadowTint: (s.ShadowTint || 0) / 100,
      uPCV: [(s.PostCropVignetteAmount || 0) / 100, (s.PostCropVignetteMidpoint ?? 50) / 100, (s.PostCropVignetteRoundness || 0) / 100, (s.PostCropVignetteFeather ?? 50) / 100],
      uPCV2: [(s.PostCropVignetteHighlightContrast || 0) / 100, 0],
      uGrainP: [(s.GrainAmount || 0) / 100, (s.GrainSize ?? 25) / 100, (s.GrainFrequency ?? 50) / 100],
    };
  }

  pipeline(s, {region, ow, oh, slot = 'main'}) {
    const gpu = this.gpu;
    const g = geometry(this.src, s, this.lens);
    const sl = {...s, __slot: slot};
    const an = this.analysis(sl, g);
    const c = this.slot(slot);
    const scale = ow / ((region[2] - region[0]) * g.cw);
    const gk = this.geomKey(s) + JSON.stringify([region, ow, oh, s.Dehaze]);
    const img = this.stage(c, 'geom', gk, () => gpu.run('geom', SH.GEOM, this.geomUniforms(g, s, region, ow, oh, s.Dehaze ? an.dh : null), gpu.target(ow, oh, 'rgba16f', slot + 'geom')));
    let src = img;
    const lAmt = Math.min(1, (s.LuminanceSmoothing || 0) / 55), cAmt = Math.min(1, (s.ColorNoiseReduction || 0) / 35);
    const lStep = 0.55 * scale * (1 + (s.LuminanceSmoothing || 0) / 60), cStep = scale * (1.2 + (s.ColorNoiseReduction || 0) / 100 * 3.5) * (0.6 + (s.ColorNoiseReductionSmoothness ?? 50) / 100);
    const doL = lAmt > 0 && lStep > 0.2, doC = cAmt > 0 && cStep > 0.25;
    if (doL || doC) {
      const nk = gk + JSON.stringify([s.LuminanceSmoothing, s.LuminanceNoiseReductionDetail, s.ColorNoiseReduction, s.ColorNoiseReductionDetail, s.ColorNoiseReductionSmoothness]);
      src = this.stage(c, 'nr', nk, () => {
        const u = {uOut: [ow, oh], uLStep: Math.max(lStep, 0.5), uCStep: Math.max(cStep, 0.5), uLSigma: 0.004 + (s.LuminanceSmoothing || 0) / 100 * 0.05 * (1.2 - (s.LuminanceNoiseReductionDetail ?? 50) / 100 * 0.6),
          uLAmt: doL ? lAmt : 0, uCAmt: doC ? cAmt : 0, uCEdge: 0.02 + (1 - (s.ColorNoiseReductionDetail ?? 50) / 100) * 0.12};
        const a = gpu.run('nr', SH.NR, {...u, uImg: img, uDir: [1, 0]}, gpu.target(ow, oh, 'rgba16f', slot + 'nra'));
        const b = gpu.run('nr', SH.NR, {...u, uImg: a, uDir: [0, 1]}, gpu.target(ow, oh, 'rgba16f', slot + 'nrb'));
        gpu.release(a);
        return b;
      });
    }
    let tx = null;
    if (s.Texture) {
      const sig = Math.max(0.8, 2.6 * scale);
      tx = this.stage(c, 'tx', gk + 'tx' + sig + (src === img ? 0 : 1) + JSON.stringify([s.LuminanceSmoothing, s.ColorNoiseReduction]), () => {
        const a = gpu.run('gauss', SH.GAUSS, {uImg: src, uOut: [ow, oh], uDir: [1, 0], uSigma: sig, uChan: 0}, gpu.target(ow, oh, 'r16f', slot + 'txa'));
        const b = gpu.run('gauss', SH.GAUSS, {uImg: a, uOut: [ow, oh], uDir: [0, 1], uSigma: sig, uChan: 2}, gpu.target(ow, oh, 'r16f', slot + 'txb'));
        gpu.release(a);
        return b;
      });
    }
    this.ensureLUTs(s);
    if (c.t.main) gpu.release(c.t.main);
    const main = gpu.run('main', SH.MAIN, this.mainUniforms(s, g, region, ow, oh, {img: src, tb: an.tb, cb: an.cb}, tx, scale), gpu.target(ow, oh, 'rgba16f', slot + 'main'));
    c.t.main = main;
    let sb = null;
    const sharp = (s.Sharpness || 0) / 150;
    const sharpAmt = sharp * 1.35 * Math.min(1, 0.35 + scale * 0.65);
    if (sharpAmt > 0.001) {
      const sig = Math.max(0.55, (s.SharpenRadius || 1) * scale * 0.9);
      if (c.t.sb) gpu.release(c.t.sb);
      const a = gpu.run('gauss', SH.GAUSS, {uImg: main, uOut: [ow, oh], uDir: [1, 0], uSigma: sig, uChan: 1}, gpu.target(ow, oh, 'r16f', slot + 'sba'));
      sb = gpu.run('gauss', SH.GAUSS, {uImg: a, uOut: [ow, oh], uDir: [0, 1], uSigma: sig, uChan: 2}, gpu.target(ow, oh, 'r16f', slot + 'sbb'));
      gpu.release(a);
      c.t.sb = sb;
    }
    return {main, sb, sharpAmt, g, scale, analysis: an};
  }

  outUniforms(space, s, p) {
    const [sp, tr] = OUT_SPACE[space] || OUT_SPACE.srgb;
    return {uImg: p.main, uSB: p.sb || p.main, uHasSB: p.sb ? 1 : 0, uSharp: p.sharpAmt, uDetail: (s.SharpenDetail ?? 25) / 100, uMask: (s.SharpenEdgeMasking || 0) / 100,
      uOutMat: M.flat(convert('rec2020', sp)), uTransfer: tr, uSrcRect: [0, 0, 1, 1]};
  }

  render(s, view) {
    const gpu = this.gpu, gl = this.gl;
    const {region = [0, 0, 1, 1], ow, oh, viewport, clip = false, before = null, split = null, histogram = true, quality = 1, bg = [0, 0, 0]} = view;
    const pw = Math.max(16, Math.round(ow * quality)), ph = Math.max(16, Math.round(oh * quality));
    const p = this.pipeline(s, {region, ow: pw, oh: ph, slot: 'main'});
    let pb = null;
    if (before) pb = this.pipeline(before, {region, ow: pw, oh: ph, slot: 'before'});
    const u = this.outUniforms(this.displaySpace, s, p);
    if (pb && split == null) {u.uImg = pb.main; u.uHasSB = 0;}
    gpu.run('output', SH.OUTPUT, {...u, uOut: [ow, oh], uFlip: 1, uClip: clip ? 1 : 0, uDither: 1 / 255, uBg: bg, uSplit: pb && split != null ? [1, split, 0, 0] : [0, 0, 0, 0], uImgB: pb ? pb.main : p.main, uHasB: pb && split != null ? 1 : 0}, null, viewport || [0, 0, ow, oh]);
    if (histogram) this.hist = this.histogram(p.main, pw, ph);
    gl.flush();
    return p;
  }

  histogram(main, ow, oh) {
    const gpu = this.gpu;
    const w = 240, h = Math.max(1, Math.round(240 * oh / ow));
    const t = gpu.run('hist', SH.HIST, {uImg: main, uOut: [w, h], uOutMat: M.flat(convert('rec2020', this.displaySpace))}, gpu.target(w, h, 'rgba8', 'hist'));
    const px = gpu.readBytes(t);
    gpu.release(t);
    const r = new Uint32Array(256), g = new Uint32Array(256), b = new Uint32Array(256), l = new Uint32Array(256);
    let lo = 0, hi = 0;
    for (let i = 0; i < px.length; i += 4) {
      r[px[i]]++; g[px[i + 1]]++; b[px[i + 2]]++;
      l[(px[i] * 54 + px[i + 1] * 183 + px[i + 2] * 19) >> 8]++;
      if (px[i] < 2 && px[i + 1] < 2 && px[i + 2] < 2) lo++;
      if (px[i] > 253 || px[i + 1] > 253 || px[i + 2] > 253) hi++;
    }
    const n = px.length / 4;
    return {r, g, b, l, n, clipLow: lo / n, clipHigh: hi / n};
  }

  cropSize(s) {return cropPixelSize(geometry(this.src, s, this.lens));}

  async exportPixels(s, {width, height, space = 'srgb', bits = 8, onProgress} = {}) {
    const gpu = this.gpu;
    const g = geometry(this.src, s, this.lens);
    const [cw, ch] = cropPixelSize(g);
    const W = width || cw, H = height || ch;
    const tile = 1536, margin = 40;
    const fmt = bits === 16 ? 'rgba16f' : 'rgba8';
    const out = bits === 16 ? new Uint16Array(W * H * 3) : new Uint8ClampedArray(W * H * 4);
    const tilesX = Math.ceil(W / tile), tilesY = Math.ceil(H / tile);
    let done = 0;
    for (let ty = 0; ty < tilesY; ty++) for (let tx = 0; tx < tilesX; tx++) {
      const x0 = tx * tile, y0 = ty * tile, x1 = Math.min(W, x0 + tile), y1 = Math.min(H, y0 + tile);
      const ex0 = Math.max(0, x0 - margin), ey0 = Math.max(0, y0 - margin), ex1 = Math.min(W, x1 + margin), ey1 = Math.min(H, y1 + margin);
      const ow = ex1 - ex0, oh = ey1 - ey0;
      const region = [ex0 / W, ey0 / H, ex1 / W, ey1 / H];
      const p = this.pipeline(s, {region, ow, oh, slot: 'export'});
      const u = this.outUniforms(space, s, p);
      const t = gpu.run('output', SH.OUTPUT, {...u, uOut: [ow, oh], uFlip: 0, uClip: 0, uBg: [1, 1, 1], uDither: bits === 8 ? 1 / 255 : 0, uSplit: [0, 0, 0, 0], uImgB: p.main, uHasB: 0}, gpu.target(ow, oh, fmt, 'exportOut'));
      const rx = x0 - ex0, ry = y0 - ey0, rw = x1 - x0, rh = y1 - y0;
      if (bits === 16) {
        const f = gpu.readFloat(t, rx, ry, rw, rh);
        for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
          const si = (y * rw + x) * 4, di = ((y0 + y) * W + x0 + x) * 3;
          out[di] = Math.round(Math.min(1, Math.max(0, f[si])) * 65535);
          out[di + 1] = Math.round(Math.min(1, Math.max(0, f[si + 1])) * 65535);
          out[di + 2] = Math.round(Math.min(1, Math.max(0, f[si + 2])) * 65535);
        }
      } else {
        const b = gpu.readBytes(t, rx, ry, rw, rh);
        for (let y = 0; y < rh; y++) out.set(b.subarray(y * rw * 4, (y + 1) * rw * 4), ((y0 + y) * W + x0) * 4);
      }
      gpu.release(t);
      done++;
      onProgress?.(done / (tilesX * tilesY));
      await new Promise(r => setTimeout(r, 0));
    }
    this.cache.delete('export');
    gpu.trim(0);
    return {data: out, width: W, height: H, bits, space};
  }

  readProxy(s) {
    const g = geometry(this.src, s, this.lens);
    const an = this.analysis({...s, __slot: 'main'}, g);
    return {data: this.gpu.readFloat(an.proxy), w: an.pw, h: an.ph};
  }

  autoWhiteBalance(s) {
    const {data} = this.readProxy({...s, WhiteBalance: 'As Shot'});
    const gains = this.wbGains({...s, WhiteBalance: 'As Shot'});
    const camInv = M.inv(this.camMatrix(s));
    let acc = [0, 0, 0], n = 0;
    for (let i = 0; i < data.length; i += 4) {
      const c = [data[i], data[i + 1], data[i + 2]];
      const y = c[0] * 0.2627 + c[1] * 0.678 + c[2] * 0.0593;
      if (y < 0.02 || Math.max(...c) > 0.92) continue;
      const cam = M.vec(camInv, c);
      const w = Math.sqrt(y);
      for (let k = 0; k < 3; k++) acc[k] += cam[k] / gains[k] / y * w;
      n += w;
    }
    if (!n) return null;
    const neutral = acc.map(v => v / n);
    return this.wbFromNeutral(neutral);
  }

  wbFromNeutral(neutralCamUsed) {
    if (this.src.isRaw) {
      const mul = neutralCamUsed.map((v, i) => this.cam.mulUsed[i] / Math.max(v, 1e-6));
      return this.cam.tempTintForMul(mul.map(v => v / mul[1]));
    }
    const n = neutralCamUsed.map(v => v / neutralCamUsed[1]);
    const t = Math.max(-100, Math.min(100, Math.round((n[2] - n[0]) * 160)));
    const tint = Math.max(-100, Math.min(100, Math.round(((n[0] + n[2]) / 2 - 1) * -180)));
    return {temp: t, tint};
  }

  sampleWhiteBalance(s, rx, ry) {
    const sp = {...s};
    const {data, w, h} = this.readProxy(sp);
    const gains = this.wbGains(sp);
    const camInv = M.inv(this.camMatrix(sp));
    const px = Math.round(rx * (w - 1)), py = Math.round(ry * (h - 1));
    let acc = [0, 0, 0], n = 0;
    for (let y = py - 2; y <= py + 2; y++) for (let x = px - 2; x <= px + 2; x++) {
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const i = (y * w + x) * 4;
      const cam = M.vec(camInv, [data[i], data[i + 1], data[i + 2]]);
      for (let k = 0; k < 3; k++) acc[k] += cam[k] / gains[k];
      n++;
    }
    if (!n) return null;
    return this.wbFromNeutral(acc.map(v => v / n));
  }

  autoTone(s) {
    const {data} = this.readProxy(s);
    const exp0 = (s.Exposure2012 || 0) + (this.src.isRaw ? RAW_BASELINE_EV : 0);
    const ls = [];
    for (let i = 0; i < data.length; i += 4) ls.push(Math.log2(Math.max(1e-7, (data[i] * 0.2627 + data[i + 1] * 0.678 + data[i + 2] * 0.0593))));
    ls.sort((a, b) => a - b);
    const q = p => ls[Math.min(ls.length - 1, Math.floor(p * ls.length))];
    const median = q(0.5), p02 = q(0.02), p98 = q(0.985);
    const target = -2.45;
    const base = this.src.isRaw ? RAW_BASELINE_EV : 0;
    let exposure = Math.max(-3, Math.min(3, target - median - base + 0.15));
    const hiStops = p98 + base + exposure + 2.47;
    const loStops = p02 + base + exposure + 2.47;
    const highlights = Math.round(Math.max(-90, Math.min(0, -(hiStops - 1.8) * 32)));
    const shadows = Math.round(Math.max(0, Math.min(70, -(loStops + 4.5) * 14)));
    const range = p98 - p02;
    const contrast = Math.round(Math.max(-20, Math.min(30, (7.5 - range) * 6)));
    const whites = Math.round(Math.max(-30, Math.min(40, (1.6 - hiStops) * 18)));
    const blacks = Math.round(Math.max(-40, Math.min(15, (loStops + 5.2) * 6)));
    return {Exposure2012: Math.round(exposure * 100) / 100, Contrast2012: contrast, Highlights2012: highlights, Shadows2012: shadows, Whites2012: whites, Blacks2012: blacks, Vibrance: 12, Saturation: 3};
  }
}

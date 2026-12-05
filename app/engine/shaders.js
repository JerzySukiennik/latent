// Latent: GLSL passes of the develop pipeline (scene-linear Rec.2020 working space).
const HEAD = `#version 300 es
precision highp float;
precision highp int;
const vec3 LW = vec3(0.2627002, 0.6779981, 0.0593017);
const float MID = -2.4739312;
float luma(vec3 c){return dot(c, LW);}
vec3 oetf(vec3 c){c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));}
vec3 eotf(vec3 v){v = max(v, 0.0); return mix(v / 12.92, pow((v + 0.055) / 1.055, vec3(2.4)), step(0.04045, v));}
float oetf1(float c){c = max(c, 0.0); return c < 0.0031308 ? c * 12.92 : 1.055 * pow(c, 1.0 / 2.4) - 0.055;}
float eotf1(float v){v = max(v, 0.0); return v < 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4);}
`;

export const CONVERT = HEAD + `
uniform highp usampler2D uSrcU;
uniform sampler2D uSrcF;
uniform int uMode;
uniform int uUint;
uniform float uScale;
uniform mat3 uPrim;
out vec4 o;
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 c = uUint == 1 ? vec3(texelFetch(uSrcU, p, 0).rgb) * uScale : texelFetch(uSrcF, p, 0).rgb;
  if (uMode == 1) c = eotf(c);
  else if (uMode == 2) c = pow(max(c, 0.0), vec3(2.19921875));
  o = vec4(uPrim * c, 1.0);
}`;

export const GEOM = HEAD + `
uniform sampler2D uSrc;
uniform vec2 uSrcSize;
uniform vec2 uImgSize;
uniform vec2 uOut;
uniform vec4 uRegion;
uniform vec2 uCropC;
uniform vec2 uCropS;
uniform float uCropAng;
uniform mat3 uHinv;
uniform vec3 uDist;
uniform vec2 uCA;
uniform vec4 uVig;
uniform float uVigMid;
uniform vec3 uWB;
uniform mat3 uCam;
uniform float uGain;
uniform float uDehaze;
uniform vec3 uAir;
uniform sampler2D uDH;
uniform int uHasDH;
uniform int uOrient;
out vec4 o;

vec2 orient(vec2 q){
  if (uOrient == 3) return vec2(-q.x, -q.y);
  if (uOrient == 6) return vec2(q.y, -q.x);
  if (uOrient == 8) return vec2(-q.y, q.x);
  if (uOrient == 2) return vec2(-q.x, q.y);
  if (uOrient == 4) return vec2(q.x, -q.y);
  if (uOrient == 5) return vec2(q.y, q.x);
  if (uOrient == 7) return vec2(-q.y, -q.x);
  return q;
}
vec3 tap(vec2 q, float lod){
  vec2 uv = orient(q) / uSrcSize + 0.5;
  if (lod > 0.7){
    vec2 dx = dFdx(uv) * 0.25, dy = dFdy(uv) * 0.25;
    float l = lod - 1.0;
    return (textureLod(uSrc, uv + dx + dy, l).rgb + textureLod(uSrc, uv + dx - dy, l).rgb + textureLod(uSrc, uv - dx + dy, l).rgb + textureLod(uSrc, uv - dx - dy, l).rgb) * 0.25;
  }
  return textureLod(uSrc, uv, max(lod, 0.0)).rgb;
}
void main(){
  vec2 r = mix(uRegion.xy, uRegion.zw, gl_FragCoord.xy / uOut);
  vec2 loc = (r - 0.5) * uCropS;
  float s = sin(uCropAng), c = cos(uCropAng);
  vec2 qT = uCropC + vec2(c * loc.x - s * loc.y, s * loc.x + c * loc.y);
  vec3 h = uHinv * vec3(qT / uImgSize.y, 1.0);
  vec2 qL = h.xy / h.z * uImgSize.y;
  float hd2 = 0.25 * dot(uImgSize, uImgSize);
  float rn2 = dot(qL, qL) / hd2;
  vec2 qD = qL * (1.0 + uDist.x * rn2 + uDist.y * rn2 * rn2 + uDist.z * rn2 * rn2 * rn2);
  vec2 lim = uImgSize * 0.5 + 0.5;
  float inside = step(abs(qD.x), lim.x) * step(abs(qD.y), lim.y);
  float lod = log2(max(length(dFdx(qD)), length(dFdy(qD))));
  vec3 col;
  if (uCA.x != 1.0 || uCA.y != 1.0) col = vec3(tap(qD * uCA.x, lod).r, tap(qD, lod).g, tap(qD * uCA.y, lod).b);
  else col = tap(qD, lod);
  float rd2 = dot(qD, qD) / hd2;
  float vg = 1.0 + uVig.x * rd2 + uVig.y * rd2 * rd2 + uVig.z * rd2 * rd2 * rd2;
  float mv = uVig.w;
  vg *= 1.0 + mv * smoothstep(mix(-0.6, 0.7, uVigMid), 1.0, rd2) * (mv > 0.0 ? 1.4 : 0.85);
  col = uCam * (col * uWB) * max(vg, 0.0);
  if (uHasDH == 1 && uDehaze != 0.0){
    vec2 ab = texture(uDH, r).rg;
    float l = log2(max(luma(max(col, 0.0)), 1e-7));
    float t = clamp(ab.x * l + ab.y, 0.0, 1.0);
    if (uDehaze > 0.0){
      float te = max(mix(1.0, t, uDehaze), 0.08);
      col = max(col - uAir * (1.0 - te), 0.0) / te;
    } else {
      col = mix(col, uAir * 0.85 + 0.01, -uDehaze * 0.55 * (1.0 - 0.6 * t));
    }
  }
  o = vec4(col * uGain, inside);
}`;

export const NR = HEAD + `
uniform sampler2D uImg;
uniform vec2 uOut;
uniform vec2 uDir;
uniform float uLStep;
uniform float uCStep;
uniform float uLSigma;
uniform float uLAmt;
uniform float uCAmt;
uniform float uCEdge;
out vec4 o;
vec3 enc(vec3 c){vec3 e = sqrt(max(c, 0.0)); float y = dot(e, vec3(0.299, 0.587, 0.114)); return vec3(y, e.b - y, e.r - y);}
vec3 dec(vec3 y){float r = y.z + y.x, b = y.y + y.x; float g = (y.x - 0.299 * r - 0.114 * b) / 0.587; vec3 e = vec3(r, g, b); return e * abs(e);}
void main(){
  vec2 uv = gl_FragCoord.xy / uOut;
  vec2 px = uDir / uOut;
  vec4 s0 = texture(uImg, uv);
  vec3 c0 = enc(s0.rgb);
  float wl = 1.0, wc = 1.0;
  float yl = c0.x;
  vec2 cc = c0.yz;
  for (int i = -4; i <= 4; i++){
    if (i == 0) continue;
    float fi = float(i);
    if (uLAmt > 0.0){
      vec3 e = enc(texture(uImg, uv + px * fi * uLStep).rgb);
      float d = (e.x - c0.x) / uLSigma;
      float w = exp(-0.5 * d * d - fi * fi / 18.0);
      yl += e.x * w; wl += w;
    }
    if (uCAmt > 0.0){
      vec3 e = enc(texture(uImg, uv + px * fi * uCStep).rgb);
      float d = (e.x - c0.x) / uCEdge;
      float w = exp(-0.5 * d * d - fi * fi / 22.0);
      cc += e.yz * w; wc += w;
    }
  }
  vec3 r = vec3(mix(c0.x, yl / wl, uLAmt), mix(c0.yz, cc / wc, uCAmt));
  o = vec4(dec(r), s0.a);
}`;

export const LOGLUM = HEAD + `
uniform sampler2D uImg;
uniform vec2 uOut;
out vec4 o;
void main(){
  vec2 uv = gl_FragCoord.xy / uOut;
  vec3 c = max(texture(uImg, uv).rgb, 0.0);
  o = vec4(log2(max(luma(c), 1e-7)), min(c.r, min(c.g, c.b)), 0.0, 1.0);
}`;

export const DOWN = HEAD + `
uniform sampler2D uImg;
uniform vec2 uOut;
uniform vec2 uIn;
out vec4 o;
void main(){
  vec2 f = uIn / uOut;
  vec2 base = gl_FragCoord.xy * f - f * 0.5;
  vec4 s = vec4(0.0);
  float n = 0.0;
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++){
    vec2 p = base + (vec2(x, y) + 0.5) / 4.0 * f;
    s += texture(uImg, p / uIn); n += 1.0;
  }
  o = s / n;
}`;

export const GF_PREP = HEAD + `
uniform sampler2D uImg;
uniform vec2 uOut;
uniform int uMode;
uniform sampler2D uP;
out vec4 o;
void main(){
  vec2 uv = gl_FragCoord.xy / uOut;
  float I = texture(uImg, uv).r;
  if (uMode == 0) o = vec4(I, I * I, 0.0, 1.0);
  else { float p = texture(uP, uv).r; o = vec4(I, I * I, p, I * p); }
}`;

export const BOX = HEAD + `
uniform sampler2D uImg;
uniform vec2 uOut;
uniform vec2 uDir;
uniform int uR;
out vec4 o;
void main(){
  vec2 uv = gl_FragCoord.xy / uOut;
  vec2 px = uDir / uOut;
  vec4 s = vec4(0.0);
  for (int i = -40; i <= 40; i++){
    if (i < -uR || i > uR) continue;
    s += texture(uImg, uv + px * float(i));
  }
  o = s / float(2 * uR + 1);
}`;

export const MINF = HEAD + `
uniform sampler2D uImg;
uniform vec2 uOut;
uniform vec2 uDir;
uniform int uR;
out vec4 o;
void main(){
  vec2 uv = gl_FragCoord.xy / uOut;
  vec2 px = uDir / uOut;
  vec4 c = texture(uImg, uv);
  float m = c.g;
  for (int i = -20; i <= 20; i++){
    if (i < -uR || i > uR) continue;
    m = min(m, texture(uImg, uv + px * float(i)).g);
  }
  o = vec4(c.r, m, c.ba);
}`;

export const GF_AB = HEAD + `
uniform sampler2D uImg;
uniform vec2 uOut;
uniform float uEps;
uniform int uMode;
out vec4 o;
void main(){
  vec4 m = texture(uImg, gl_FragCoord.xy / uOut);
  float varI = max(m.g - m.r * m.r, 0.0);
  if (uMode == 0){
    float a = varI / (varI + uEps);
    o = vec4(a, m.r - a * m.r, 0.0, 1.0);
  } else {
    float cov = m.a - m.r * m.b;
    float a = cov / (varI + uEps);
    o = vec4(a, m.b - a * m.r, 0.0, 1.0);
  }
}`;

export const TRANS = HEAD + `
uniform sampler2D uImg;
uniform vec2 uOut;
uniform float uAirMax;
out vec4 o;
void main(){
  vec4 c = texture(uImg, gl_FragCoord.xy / uOut);
  o = vec4(clamp(1.0 - 0.95 * c.g / max(uAirMax, 1e-4), 0.0, 1.0), 0.0, 0.0, 1.0);
}`;

export const GAUSS = HEAD + `
uniform sampler2D uImg;
uniform vec2 uOut;
uniform vec2 uDir;
uniform float uSigma;
uniform int uChan;
out vec4 o;
float val(vec2 uv){vec4 c = texture(uImg, uv); return uChan == 0 ? log2(max(luma(max(c.rgb, 0.0)), 1e-7)) : uChan == 1 ? luma(c.rgb) : c.r;}
void main(){
  vec2 uv = gl_FragCoord.xy / uOut;
  vec2 px = uDir / uOut;
  float st = max(uSigma / 3.0, 1.0);
  float s = 0.0, w = 0.0;
  for (int i = -9; i <= 9; i++){
    float x = float(i) * st;
    float k = exp(-0.5 * x * x / (uSigma * uSigma));
    s += val(uv + px * x) * k; w += k;
  }
  o = vec4(s / w, 0.0, 0.0, 1.0);
}`;

export const MAIN = HEAD + `
uniform sampler2D uImg;
uniform sampler2D uTB;
uniform sampler2D uCB;
uniform sampler2D uTX;
uniform sampler2D uBase;
uniform sampler2D uCurves;
uniform sampler2D uGrain;
uniform vec2 uOut;
uniform vec4 uRegion;
uniform vec2 uCropPx;
uniform float uE;
uniform float uGain;
uniform float uContrast, uHighlights, uShadows, uWhites, uBlacks, uClarity, uTexture, uHasTX;
uniform float uVib, uSat;
uniform float uHSL[24];
uniform float uProf[16];
uniform float uGray;
uniform float uMix[8];
uniform vec3 uGS, uGM, uGH, uGG;
uniform vec4 uGLum;
uniform vec2 uGBal;
uniform float uShadowTint;
uniform vec4 uPCV;
uniform vec2 uPCV2;
uniform vec3 uGrainP;
uniform float uAspect;
out vec4 o;

const float HC[8] = float[8](0.48, 0.92, 1.70, 2.45, 3.40, 4.55, 5.20, 5.75);
vec3 toLab(vec3 c){
  vec3 s = mat3(1.6604910, -0.1245505, -0.0181508, -0.5876411, 1.1328999, -0.1005789, -0.0728499, -0.0083494, 1.1187297) * c;
  vec3 lms = mat3(0.4122214708, 0.2119034982, 0.0883024619, 0.5363325363, 0.6806995451, 0.2817188376, 0.0514459929, 0.1073969566, 0.6299787005) * s;
  lms = sign(lms) * pow(abs(lms), vec3(1.0 / 3.0));
  return mat3(0.2104542553, 1.9779984951, 0.0259040371, 0.7936177850, -2.4285922050, 0.7827717662, -0.0040720468, 0.4505937099, -0.8086757660) * lms;
}
vec3 fromLab(vec3 L){
  vec3 lms = mat3(1.0, 1.0, 1.0, 0.3963377774, -0.1055613458, -0.0894841775, 0.2158037573, -0.0638541728, -1.2914855480) * L;
  lms = lms * lms * lms;
  vec3 s = mat3(4.0767416621, -1.2684380046, -0.0041960863, -3.3077115913, 2.6097574011, -0.7034186147, 0.2309699292, -0.3413193965, 1.7076147010) * lms;
  return mat3(0.6274040, 0.0690970, 0.0163916, 0.3292820, 0.9195400, 0.0880132, 0.0433136, 0.0113612, 0.8955950) * s;
}
float baseCurve(float x){
  float t = clamp((log2(max(x, 1e-7)) + 16.0) / 20.0, 0.0, 1.0);
  return texture(uBase, vec2(t * 1023.0 / 1024.0 + 0.5 / 1024.0, 0.5)).r;
}
vec3 rgbTone(vec3 c){
  c = max(c, 0.0);
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  float tx = baseCurve(mx), tn = baseCurve(mn);
  if (mx - mn < 1e-7) return vec3(tx);
  return tn + (tx - tn) * (c - mn) / (mx - mn);
}
float curve(float v, float row){
  return texture(uCurves, vec2(clamp(v, 0.0, 1.0) * 1023.0 / 1024.0 + 0.5 / 1024.0, (row + 0.5) / 4.0)).r;
}
vec3 bands(float h, int off){
  float a = mod(h, 6.2831853);
  int i0 = 7;
  for (int i = 0; i < 8; i++) if (a >= HC[i]) i0 = i;
  int i1 = (i0 + 1) % 8;
  float h0 = HC[i0], h1 = HC[i1];
  if (i0 == 7){ h1 += 6.2831853; if (a < HC[0]) a += 6.2831853; }
  float t = clamp((a - h0) / (h1 - h0), 0.0, 1.0);
  t = t * t * (3.0 - 2.0 * t);
  vec3 v0, v1;
  if (off == 0){ v0 = vec3(uHSL[i0 * 3], uHSL[i0 * 3 + 1], uHSL[i0 * 3 + 2]); v1 = vec3(uHSL[i1 * 3], uHSL[i1 * 3 + 1], uHSL[i1 * 3 + 2]); }
  else { v0 = vec3(uProf[i0], uProf[i0], 0.0); v1 = vec3(uProf[i1], uProf[i1], 0.0); }
  return mix(v0, v1, t);
}
float mixBand(float h){
  float a = mod(h, 6.2831853);
  int i0 = 7;
  for (int i = 0; i < 8; i++) if (a >= HC[i]) i0 = i;
  int i1 = (i0 + 1) % 8;
  float h0 = HC[i0], h1 = HC[i1];
  if (i0 == 7){ h1 += 6.2831853; if (a < HC[0]) a += 6.2831853; }
  float t = clamp((a - h0) / (h1 - h0), 0.0, 1.0);
  t = t * t * (3.0 - 2.0 * t);
  return mix(uMix[i0], uMix[i1], t);
}
void main(){
  vec2 uv = gl_FragCoord.xy / uOut;
  vec2 ua = mix(uRegion.xy, uRegion.zw, uv);
  vec4 src = texture(uImg, uv);
  vec3 c = max(src.rgb, 0.0) * uGain;
  float L = max(luma(c), 1e-7);
  float l = log2(L);
  vec2 tb = texture(uTB, ua).rg;
  float base = tb.x * (l - uE) + tb.y + uE;
  float d = l - base;
  float bs = base - MID;
  float ws = (1.0 - smoothstep(-4.8, 0.9, bs)) * smoothstep(-13.0, -8.0, bs);
  float wh = smoothstep(-1.0, 2.9, bs);
  float hiAmt = uHighlights < 0.0 ? uHighlights * 1.75 : uHighlights * 1.1;
  float baseN = base + uShadows * 1.75 * ws + hiAmt * wh;
  if (uClarity != 0.0){
    vec2 cb = texture(uCB, ua).rg;
    float cbase = cb.x * (l - uE) + cb.y + uE;
    float mw = exp(-pow((cbase - MID - 0.6) / 2.7, 2.0));
    d += uClarity * (uClarity > 0.0 ? 1.15 : 0.9) * (l - cbase) * mw;
  }
  if (uHasTX > 0.5 && uTexture != 0.0){
    float tl = texture(uTX, uv).r;
    float dt = clamp(l - tl, -1.5, 1.5);
    d += uTexture * 1.1 * dt * smoothstep(-9.0, -5.0, l - MID - 4.0 + 4.0);
  }
  float ln = baseN + d;
  float z = ln - MID;
  float k = uContrast > 0.0 ? uContrast * 0.62 : uContrast * 0.5;
  z = z * (1.0 + k);
  ln = MID + z;
  ln += uWhites * 1.15 * smoothstep(-0.2, 2.6, z);
  ln += uBlacks * 1.35 * (1.0 - smoothstep(-6.8, -1.6, z)) * smoothstep(-15.0, -9.0, z);
  c *= exp2(ln - l);

  c = rgbTone(c);

  vec3 v = oetf(c);
  v = vec3(curve(v.r, 0.0), curve(v.g, 0.0), curve(v.b, 0.0));
  v = vec3(curve(v.r, 1.0), curve(v.g, 2.0), curve(v.b, 3.0));
  c = eotf(v);

  vec3 lab = toLab(c);
  float C = length(lab.yz);
  float h = atan(lab.z, lab.y);
  if (h < 0.0) h += 6.2831853;
  float cw = smoothstep(0.004, 0.05, C);
  vec3 pa = bands(h, 1);
  C *= max(0.0, 1.0 + pa.y * cw);
  vec3 adj = bands(h, 0);
  h += adj.x * 0.42 * cw;
  C *= max(0.0, 1.0 + adj.y * cw);
  lab.x *= exp2(adj.z * 0.85 * smoothstep(0.01, 0.12, C));
  float skin = exp(-pow((h - 0.95) / 0.38, 2.0));
  float vib = uVib * (1.0 - smoothstep(0.0, 0.2, C));
  if (uVib > 0.0) vib *= 1.0 - 0.55 * skin;
  C *= max(0.0, 1.0 + vib * 1.3) * max(0.0, 1.0 + uSat) * uProf[8];
  lab.yz = C * vec2(cos(h), sin(h));

  if (uGray > 0.5){
    float m = mixBand(h);
    lab.x *= exp2(m * 1.15 * smoothstep(0.0, 0.16, C));
    lab.yz = vec2(0.0);
  }

  float Y = clamp(lab.x, 0.0, 1.0);
  float bal = uGBal.x * 0.22;
  float bl = mix(0.12, 0.42, uGBal.y);
  float gS = 1.0 - smoothstep(0.08 + bal - bl * 0.3, 0.55 + bal + bl * 0.3, Y);
  float gH = smoothstep(0.45 + bal - bl * 0.3, 0.92 + bal + bl * 0.3, Y);
  float gM = clamp(1.0 - gS - gH, 0.0, 1.0);
  lab.yz += uGS.xy * gS + uGM.xy * gM + uGH.xy * gH + uGG.xy;
  lab.x += uGLum.x * gS + uGLum.y * gM + uGLum.z * gH + uGLum.w;
  lab.y += uShadowTint * 0.03 * gS;

  c = fromLab(lab);

  if (uPCV.x != 0.0){
    vec2 q = (ua - 0.5) * 2.0;
    float rnd = uPCV.z;
    q *= mix(vec2(1.0), vec2(uAspect, 1.0) / max(uAspect, 1.0), clamp(rnd, 0.0, 1.0));
    float p = mix(2.0, 7.0, clamp(-rnd, 0.0, 1.0));
    float rr = pow(pow(abs(q.x), p) + pow(abs(q.y), p), 1.0 / p) / pow(2.0, 1.0 / p);
    float mid = mix(0.1, 1.05, uPCV.y);
    float f = smoothstep(mid - 0.02, mid + 0.04 + uPCV.w * 1.1, rr);
    vec3 e = oetf(c);
    if (uPCV.x < 0.0){
      float hp = uPCV2.x * smoothstep(0.55, 1.0, max(e.r, max(e.g, e.b)));
      c = eotf(e * (1.0 + uPCV.x * f * (1.0 - hp)));
    } else c = eotf(mix(e, vec3(1.0), uPCV.x * f));
  }
  if (uGrainP.x > 0.0){
    vec2 p = ua * uCropPx / mix(0.9, 4.0, uGrainP.y);
    float g1 = texture(uGrain, p / 512.0).r;
    float g2 = texture(uGrain, p / 512.0 * 0.5 + 0.37).g;
    float g = mix(g2, g1, 0.35 + 0.65 * uGrainP.z) - 0.5;
    vec3 e = oetf(c);
    float y = dot(e, vec3(0.2627, 0.678, 0.0593));
    e += g * uGrainP.x * 0.32 * (0.35 + 0.65 * (1.0 - abs(y * 2.0 - 1.0)));
    c = eotf(e);
  }
  o = vec4(oetf(c), src.a);
}`;

export const OUTPUT = HEAD + `
uniform sampler2D uImg;
uniform sampler2D uSB;
uniform vec2 uOut;
uniform vec4 uSrcRect;
uniform float uSharp;
uniform float uDetail;
uniform float uMask;
uniform float uHasSB;
uniform mat3 uOutMat;
uniform int uTransfer;
uniform int uFlip;
uniform int uClip;
uniform float uDither;
uniform vec4 uSplit;
uniform sampler2D uImgB;
uniform int uHasB;
uniform vec3 uBg;
out vec4 o;
float enc(float c){
  c = clamp(c, 0.0, 1.0);
  if (uTransfer == 1) return pow(c, 1.0 / 2.19921875);
  if (uTransfer == 2) return c;
  return c < 0.0031308 ? c * 12.92 : 1.055 * pow(c, 1.0 / 2.4) - 0.055;
}
float h21(vec2 p){p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x);}
void main(){
  vec2 fc = gl_FragCoord.xy;
  if (uFlip == 1) fc.y = uOut.y - fc.y;
  vec2 uv0 = fc / uOut;
  vec2 uv = mix(uSrcRect.xy, uSrcRect.zw, uv0);
  bool useB = uHasB == 1 && (uSplit.x > 0.5 ? uv0.x < uSplit.y : false);
  vec4 s = useB ? texture(uImgB, uv) : texture(uImg, uv);
  vec3 v = s.rgb;
  if (!useB && uSharp > 0.0 && uHasSB > 0.5){
    vec2 px = 1.0 / vec2(textureSize(uSB, 0));
    float yb = texture(uSB, uv).r;
    float y = luma(v);
    float hp = y - yb;
    float lim = mix(0.02, 0.35, uDetail);
    hp = clamp(hp, -lim, lim) * (0.4 + 0.6 * uDetail) + hp * 0.25 * (1.0 - uDetail) * step(abs(hp), lim);
    float gx = texture(uSB, uv + vec2(px.x, 0.0)).r - texture(uSB, uv - vec2(px.x, 0.0)).r;
    float gy = texture(uSB, uv + vec2(0.0, px.y)).r - texture(uSB, uv - vec2(0.0, px.y)).r;
    float edge = length(vec2(gx, gy));
    float m = mix(1.0, smoothstep(0.004, 0.04 + uMask * 0.06, edge), uMask);
    v += hp * uSharp * m;
  }
  vec3 c = uOutMat * eotf(v);
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float mn = min(c.r, min(c.g, c.b));
  if (mn < 0.0){ float t = lum / max(lum - mn, 1e-6); c = lum + (c - lum) * clamp(t, 0.0, 1.0); }
  float mx = max(c.r, max(c.g, c.b));
  if (mx > 1.0 && lum < 1.0){ float t = (1.0 - lum) / max(mx - lum, 1e-6); c = lum + (c - lum) * clamp(t, 0.0, 1.0); }
  vec3 outc = vec3(enc(c.r), enc(c.g), enc(c.b));
  if (uClip == 1){
    if (max(v.r, max(v.g, v.b)) >= 0.999) outc = vec3(0.95, 0.12, 0.1);
    else if (max(v.r, max(v.g, v.b)) <= 0.0015) outc = vec3(0.15, 0.35, 1.0);
  }
  if (s.a < 0.5) outc = uBg;
  if (uDither > 0.0) outc += (h21(gl_FragCoord.xy) - 0.5) * uDither;
  o = vec4(outc, s.a > 0.5 ? 1.0 : 0.0);
}`;

export const HIST = HEAD + `
uniform sampler2D uImg;
uniform vec2 uOut;
uniform mat3 uOutMat;
out vec4 o;
void main(){
  vec3 v = texture(uImg, gl_FragCoord.xy / uOut).rgb;
  vec3 c = clamp(uOutMat * eotf(v), 0.0, 1.0);
  o = vec4(oetf(c), 1.0);
}`;

// Latent: thin WebGL2 layer. Programs, float render targets with pooling, full-screen passes, readback.
const VS = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`;

const FMT = {
  rgba16f: ['RGBA16F', 'RGBA', 'HALF_FLOAT'],
  rg16f: ['RG16F', 'RG', 'HALF_FLOAT'],
  r16f: ['R16F', 'RED', 'HALF_FLOAT'],
  rgba32f: ['RGBA32F', 'RGBA', 'FLOAT'],
  rgba8: ['RGBA8', 'RGBA', 'UNSIGNED_BYTE'],
  srgb8: ['SRGB8_ALPHA8', 'RGBA', 'UNSIGNED_BYTE'],
};

export class GPU {
  constructor(canvas, {colorSpace = 'srgb'} = {}) {
    const gl = canvas.getContext('webgl2', {alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: true, powerPreference: 'low-power'});
    if (!gl) throw new Error('WebGL 2 is not available');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('Float render targets are not supported by this graphics card');
    gl.getExtension('OES_texture_float_linear');
    if ('drawingBufferColorSpace' in gl) try {gl.drawingBufferColorSpace = colorSpace;} catch {}
    this.gl = gl;
    this.canvas = canvas;
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.vao = gl.createVertexArray();
    this.progs = new Map();
    this.pool = [];
    this.lost = false;
    canvas.addEventListener('webglcontextlost', e => {e.preventDefault(); this.lost = true;});
  }

  program(name, fs) {
    let p = this.progs.get(name);
    if (p) return p;
    const gl = this.gl;
    const sh = (t, s) => {
      const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x);
      if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(`${name}: ${gl.getShaderInfoLog(x)}`);
      return x;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`${name}: ${gl.getProgramInfoLog(prog)}`);
    const uniforms = {};
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    let unit = 0;
    for (let i = 0; i < n; i++) {
      const a = gl.getActiveUniform(prog, i);
      const key = a.name.replace(/\[0\]$/, '');
      const sampler = [gl.SAMPLER_2D, gl.UNSIGNED_INT_SAMPLER_2D, gl.INT_SAMPLER_2D].includes(a.type);
      uniforms[key] = {loc: gl.getUniformLocation(prog, a.name), type: a.type, size: a.size, unit: sampler ? unit++ : -1};
    }
    p = {prog, uniforms, name};
    this.progs.set(name, p);
    return p;
  }

  texture(w, h, fmt = 'rgba16f', {filter = 'linear', mip = false, data = null} = {}) {
    const gl = this.gl;
    const [ifmt, f, type] = FMT[fmt];
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl[ifmt], w, h, 0, gl[f], gl[type], data);
    const lin = filter === 'linear';
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : lin ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, lin ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return {tex: t, w, h, fmt};
  }

  target(w, h, fmt = 'rgba16f', tag = '') {
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    const key = `${w}x${h}:${fmt}:${tag}`;
    let t = this.pool.find(x => x.key === key && !x.busy);
    if (!t) {
      const gl = this.gl;
      t = this.texture(w, h, fmt);
      t.fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      t.key = key;
      this.pool.push(t);
    }
    t.busy = true;
    t.used = performance.now();
    return t;
  }
  release(...ts) {for (const t of ts) if (t && t.key) t.busy = false;}
  trim(maxAgeMs = 20000) {
    const now = performance.now(), gl = this.gl;
    this.pool = this.pool.filter(t => {
      if (!t.busy && now - t.used > maxAgeMs) {gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); return false;}
      return true;
    });
  }
  freeTexture(t) {if (t?.tex) this.gl.deleteTexture(t.tex);}

  run(name, fs, uniforms, out, viewport) {
    const gl = this.gl;
    const p = this.program(name, fs);
    gl.useProgram(p.prog);
    gl.bindVertexArray(this.vao);
    for (const [k, u] of Object.entries(p.uniforms)) {
      const v = uniforms[k];
      if (v === undefined) continue;
      if (u.unit >= 0) {
        gl.activeTexture(gl.TEXTURE0 + u.unit);
        gl.bindTexture(gl.TEXTURE_2D, v && v.tex ? v.tex : v);
        gl.uniform1i(u.loc, u.unit);
        continue;
      }
      this.setUniform(u, v);
    }
    if (out && out.fbo) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
      gl.viewport(0, 0, out.w, out.h);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const vp = viewport || [0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight];
      gl.viewport(...vp);
    }
    gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return out;
  }

  setUniform(u, v) {
    const gl = this.gl;
    const a = typeof v === 'number' || typeof v === 'boolean' ? [+v] : v.flat ? v.flat(2) : Array.from(v);
    switch (u.type) {
      case gl.FLOAT: u.size > 1 ? gl.uniform1fv(u.loc, a) : gl.uniform1f(u.loc, a[0]); break;
      case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, a); break;
      case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, a); break;
      case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, a); break;
      case gl.INT: case gl.BOOL: gl.uniform1i(u.loc, a[0]); break;
      case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.loc, false, a); break;
      case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.loc, false, a); break;
    }
  }

  readFloat(t, x = 0, y = 0, w = t.w, h = t.h) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    const out = new Float32Array(w * h * 4);
    gl.readPixels(x, y, w, h, gl.RGBA, gl.FLOAT, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return out;
  }
  readBytes(t, x = 0, y = 0, w = t.w, h = t.h) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    const out = new Uint8Array(w * h * 4);
    gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return out;
  }

  lut(data, w, h, existing) {
    const gl = this.gl;
    const t = existing || this.texture(w, h, 'r16f');
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, w, h, 0, gl.RED, gl.FLOAT, data);
    return t;
  }
}

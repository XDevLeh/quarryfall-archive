// WebGL2 renderer: a procedural sky, chunk meshes with baked light, the target outline,
// block-break particles and the block held in hand.
import { BLOCKS } from './config.js';
import { buildChunkGeometry, buildCubeGeometry } from './mesher.js';
import { perspective, cameraBasis, viewMatrix, multiply, translation, rotationX, rotationY, scaling } from './math.js';

const WORLD_VERT = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aUV;
layout(location=2) in float aLight;
layout(location=3) in float aGlow;
uniform mat4 uVP;
uniform vec3 uEye;
out vec2 vUV;
out float vLight;
out float vGlow;
out float vDist;
void main() {
  gl_Position = uVP * vec4(aPos, 1.0);
  vUV = aUV;
  vLight = aLight;
  vGlow = aGlow;
  vDist = length(aPos - uEye);
}`;

const WORLD_FRAG = `#version 300 es
precision mediump float;
uniform sampler2D uAtlas;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uDay;
uniform float uNight;
uniform vec3 uSunTint;
in vec2 vUV;
in float vLight;
in float vGlow;
in float vDist;
out vec4 outColor;
void main() {
  vec3 base = texture(uAtlas, vUV).rgb;
  float daylight = mix(0.3, 1.0, uDay);
  vec3 col = base * (0.26 + 0.86 * vLight * daylight * uSunTint);
  col += base * vGlow * (0.95 + 0.35 * uNight);
  float fog = 1.0 - exp(-vDist * vDist * uFogDensity * uFogDensity);
  col = mix(col, uFogColor, clamp(fog, 0.0, 0.94));
  outColor = vec4(col, 1.0);
}`;

const SKY_VERT = `#version 300 es
precision highp float;
out vec2 vNdc;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vNdc = p * 2.0 - 1.0;
  gl_Position = vec4(vNdc, 1.0, 1.0);
}`;

const SKY_FRAG = `#version 300 es
precision highp float;
in vec2 vNdc;
uniform vec3 uForward;
uniform vec3 uRight;
uniform vec3 uUp;
uniform float uTanHalf;
uniform float uAspect;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uAbyss;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uNight;
uniform float uDawn;
uniform float uTime;
out vec4 outColor;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

void main() {
  vec3 dir = normalize(uForward + uRight * (vNdc.x * uTanHalf * uAspect) + uUp * (vNdc.y * uTanHalf));
  float up = clamp(dir.y, -1.0, 1.0);
  vec3 skyUp = mix(uHorizon, uZenith, pow(clamp(up, 0.0, 1.0), 0.48));
  vec3 skyDown = mix(uHorizon, uAbyss, pow(clamp(-up, 0.0, 1.0), 0.38));
  vec3 col = up >= 0.0 ? skyUp : skyDown;

  // stars, only on the night side and thinning near the horizon
  float starSeed = hash13(floor(dir * 340.0));
  float stars = smoothstep(0.9972, 0.9995, starSeed) * uNight * smoothstep(-0.12, 0.4, dir.y);
  float twinkle = 0.62 + 0.38 * sin(uTime * 1.7 + starSeed * 91.0);
  col += vec3(0.82, 0.9, 1.0) * stars * twinkle * 1.4;

  // a soft band of galactic dust
  float band = exp(-pow((dir.y - 0.24 + 0.35 * dir.x) / 0.14, 2.0));
  col += vec3(0.16, 0.2, 0.34) * band * uNight * 0.5;

  float sunDot = max(dot(dir, uSunDir), 0.0);
  col += uSunColor * pow(sunDot, 1100.0) * 2.6;
  col += uSunColor * pow(sunDot, 9.0) * 0.16 * (0.35 + uDawn);
  float halo = exp(-pow((dir.y) / 0.22, 2.0));
  col += uSunColor * halo * uDawn * 0.12;

  // moon opposite the sun
  float moonDot = max(dot(dir, -uSunDir), 0.0);
  float moonDisc = smoothstep(0.99955, 0.99975, moonDot) * (1.0 - uNight * 0.2);
  float moonShade = 0.65 + 0.35 * hash13(floor(dir * 900.0));
  col += vec3(0.78, 0.84, 0.92) * moonDisc * moonShade * 0.9;
  col += vec3(0.2, 0.26, 0.4) * pow(moonDot, 60.0) * 0.25;

  outColor = vec4(col, 1.0);
}`;

const LINE_VERT = `#version 300 es
layout(location=0) in vec3 aPos;
uniform mat4 uVP;
uniform vec3 uOffset;
uniform float uExpand;
void main() {
  vec3 p = uOffset + (aPos - 0.5) * (1.0 + uExpand) + 0.5;
  gl_Position = uVP * vec4(p, 1.0);
}`;

const LINE_FRAG = `#version 300 es
precision mediump float;
uniform vec3 uColor;
uniform float uAlpha;
out vec4 outColor;
void main() { outColor = vec4(uColor, uAlpha); }`;

const OVERLAY_VERT = `#version 300 es
layout(location=0) in vec3 aPos;
uniform mat4 uVP;
uniform vec3 uOffset;
uniform float uExpand;
out vec3 vPos;
void main() {
  vPos = aPos;
  gl_Position = uVP * vec4(uOffset + (aPos - 0.5) * (1.0 + uExpand) + 0.5, 1.0);
}`;

const OVERLAY_FRAG = `#version 300 es
precision mediump float;
uniform float uProgress;
uniform vec3 uColor;
in vec3 vPos;
out vec4 outColor;
void main() {
  float stripe = fract((vPos.x + vPos.y + vPos.z) * 5.0);
  float crack = step(stripe, uProgress * 0.9 + 0.08);
  float alpha = (0.08 + 0.4 * uProgress) * (0.3 + 0.7 * crack);
  outColor = vec4(uColor, alpha);
}`;

const PART_VERT = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aColor;
layout(location=2) in float aSize;
uniform mat4 uVP;
uniform float uScale;
out vec3 vColor;
void main() {
  gl_Position = uVP * vec4(aPos, 1.0);
  gl_PointSize = clamp(uScale * aSize / max(gl_Position.w, 0.35), 1.0, 26.0);
  vColor = aColor;
}`;

const PART_FRAG = `#version 300 es
precision mediump float;
in vec3 vColor;
out vec4 outColor;
void main() { outColor = vec4(vColor, 1.0); }`;

function smoothstep(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function mix3(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function hex(r, g, b) {
  return [r / 255, g / 255, b / 255];
}

const PALETTE = {
  dayZenith: hex(46, 118, 186),
  dayHorizon: hex(178, 218, 240),
  dayAbyss: hex(58, 92, 122),
  nightZenith: hex(6, 10, 22),
  nightHorizon: hex(15, 25, 44),
  nightAbyss: hex(6, 10, 18),
  dawnHorizon: hex(246, 152, 92),
  dawnZenith: hex(70, 74, 120),
  sunDay: [1.0, 0.97, 0.9],
  sunDawn: [1.0, 0.72, 0.46],
  sunTintDay: [1.0, 0.99, 0.96],
  sunTintDawn: [1.08, 0.88, 0.72],
};

export class Renderer {
  constructor(canvas, world, atlasCanvas) {
    this.canvas = canvas;
    this.world = world;
    this.gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!this.gl) throw new Error('WebGL2 is not available in this browser.');
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    this.resize();
    this.worldProgram = this.program(WORLD_VERT, WORLD_FRAG);
    this.skyProgram = this.program(SKY_VERT, SKY_FRAG);
    this.lineProgram = this.program(LINE_VERT, LINE_FRAG);
    this.overlayProgram = this.program(OVERLAY_VERT, OVERLAY_FRAG);
    this.partProgram = this.program(PART_VERT, PART_FRAG);
    this.atlas = this.texture(atlasCanvas);
    this.lineVAO = this.makeLineBox();
    this.cubeVAO = this.makeCube();
    this.particleBuffer = this.gl.createBuffer();
    this.particleVAO = this.gl.createVertexArray();
    const gl = this.gl;
    gl.bindVertexArray(this.particleVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, 7 * 4 * 512, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24);
    gl.bindVertexArray(null);
    this.handMeshes = new Map();
    this.meshCount = 0;
    this.time = 0;
    this.setTime(0.44);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.clearColor(0.02, 0.04, 0.07, 1);
  }

  program(vs, fs) {
    const gl = this.gl;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(s);
        gl.deleteShader(s);
        throw new Error('shader: ' + log);
      }
      return s;
    };
    const p = gl.createProgram();
    const v = sh(gl.VERTEX_SHADER, vs);
    const f = sh(gl.FRAGMENT_SHADER, fs);
    gl.attachShader(p, v);
    gl.attachShader(p, f);
    gl.linkProgram(p);
    gl.deleteShader(v);
    gl.deleteShader(f);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
    return p;
  }

  texture(canvas) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    return tex;
  }

  resize() {
    const dpr = this.pixelRatio;
    const w = Math.max(1, Math.floor(window.innerWidth * dpr));
    const h = Math.max(1, Math.floor(window.innerHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.gl.viewport(0, 0, w, h);
  }

  setTime(t) {
    this.time = ((t % 1) + 1) % 1;
    const angle = this.time * Math.PI * 2;
    const sun = [Math.cos(angle), Math.sin(angle), 0.3];
    const sl = Math.hypot(sun[0], sun[1], sun[2]);
    this.sunDir = [sun[0] / sl, sun[1] / sl, sun[2] / sl];
    const e = this.sunDir[1];
    const day = smoothstep(-0.06, 0.3, e);
    const night = smoothstep(0.08, -0.3, e);
    const dawn = Math.exp(-Math.pow((e - 0.02) / 0.16, 2));
    const zenith = mix3(PALETTE.nightZenith, PALETTE.dayZenith, day);
    const horizon = mix3(PALETTE.nightHorizon, PALETTE.dayHorizon, day);
    this.zenith = mix3(zenith, PALETTE.dawnZenith, dawn * 0.42);
    this.horizon = mix3(horizon, PALETTE.dawnHorizon, dawn * 0.78);
    this.abyss = mix3(PALETTE.nightAbyss, PALETTE.dayAbyss, day * 0.75);
    this.fogColor = this.horizon;
    this.sunColor = mix3(PALETTE.sunDawn, PALETTE.sunDay, day);
    this.sunTint = mix3(PALETTE.sunTintDawn, PALETTE.sunTintDay, day);
    this.dayFactor = 0.06 + 0.94 * day;
    this.nightFactor = night;
    this.dawnFactor = dawn;
  }

  buildMeshes(onProgress) {
    const gl = this.gl;
    let done = 0;
    const total = 7 * 7;
    for (let cz = 0; cz < 7; cz++) {
      for (let cx = 0; cx < 7; cx++) {
        const chunk = this.world.ensureChunk(cx, cz);
        this.uploadChunk(chunk);
        done++;
        if (onProgress) onProgress(done / total);
      }
    }
    this.meshCount = done;
  }

  uploadChunk(chunk) {
    const gl = this.gl;
    const data = buildChunkGeometry(this.world, chunk);
    if (chunk.mesh) {
      gl.deleteVertexArray(chunk.mesh.vao);
      gl.deleteBuffer(chunk.mesh.vbo);
      chunk.mesh = null;
    }
    chunk.dirty = false;
    if (data.length === 0) return;
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const stride = 7 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 20);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 24);
    gl.bindVertexArray(null);
    chunk.mesh = { vao, vbo, count: data.length / 7 };
  }

  rebuildDirty(limit = 3, eye = null) {
    let dirty = [];
    for (const chunk of this.world.chunks.values()) if (chunk.dirty) dirty.push(chunk);
    if (dirty.length === 0) return;
    if (eye) {
      dirty.sort((a, b) => {
        const ax = a.cx * 16 + 8 - eye[0], az = a.cz * 16 + 8 - eye[2];
        const bx = b.cx * 16 + 8 - eye[0], bz = b.cz * 16 + 8 - eye[2];
        return ax * ax + az * az - (bx * bx + bz * bz);
      });
    }
    for (let i = 0; i < Math.min(limit, dirty.length); i++) this.uploadChunk(dirty[i]);
  }

  makeLineBox() {
    const gl = this.gl;
    const v = [];
    const edges = [
      [0, 0, 0, 1, 0, 0], [1, 0, 0, 1, 0, 1], [1, 0, 1, 0, 0, 1], [0, 0, 1, 0, 0, 0],
      [0, 1, 0, 1, 1, 0], [1, 1, 0, 1, 1, 1], [1, 1, 1, 0, 1, 1], [0, 1, 1, 0, 1, 0],
      [0, 0, 0, 0, 1, 0], [1, 0, 0, 1, 1, 0], [1, 0, 1, 1, 1, 1], [0, 0, 1, 0, 1, 1],
    ];
    for (const e of edges) v.push(...e);
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    gl.bindVertexArray(null);
    return vao;
  }

  makeCube() {
    const gl = this.gl;
    const v = [];
    const faces = [
      [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
    ];
    for (const n of faces) {
      const axis = n[0] !== 0 ? 0 : n[1] !== 0 ? 1 : 2;
      const t1 = [0, 0, 0];
      const t2 = [0, 0, 0];
      t1[(axis + 1) % 3] = 1;
      t2[(axis + 2) % 3] = 1;
      const corners = [[0, 0], [1, 0], [1, 1], [0, 1]];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        const [a, b] = corners[k];
        v.push(
          (n[0] > 0 ? 1 : 0) + t1[0] * a + t2[0] * b,
          (n[1] > 0 ? 1 : 0) + t1[1] * a + t2[1] * b,
          (n[2] > 0 ? 1 : 0) + t1[2] * a + t2[2] * b,
        );
      }
    }
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    gl.bindVertexArray(null);
    return vao;
  }

  handMesh(id) {
    const key = id;
    if (this.handMeshes.has(key)) return this.handMeshes.get(key);
    const def = BLOCKS[id];
    if (!def) return null;
    const data = buildCubeGeometry(def.tile, def.glow, 1);
    const gl = this.gl;
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const stride = 7 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 20);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 24);
    gl.bindVertexArray(null);
    const mesh = { vao, count: data.length / 7 };
    this.handMeshes.set(key, mesh);
    return mesh;
  }

  drawSky(camera, aspect) {
    const gl = this.gl;
    const p = this.skyProgram;
    gl.useProgram(p);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.uniform3fv(gl.getUniformLocation(p, 'uForward'), camera.forward);
    gl.uniform3fv(gl.getUniformLocation(p, 'uRight'), camera.right);
    gl.uniform3fv(gl.getUniformLocation(p, 'uUp'), camera.up);
    gl.uniform1f(gl.getUniformLocation(p, 'uTanHalf'), Math.tan((camera.fov * Math.PI) / 360));
    gl.uniform1f(gl.getUniformLocation(p, 'uAspect'), aspect);
    gl.uniform3fv(gl.getUniformLocation(p, 'uZenith'), this.zenith);
    gl.uniform3fv(gl.getUniformLocation(p, 'uHorizon'), this.horizon);
    gl.uniform3fv(gl.getUniformLocation(p, 'uAbyss'), this.abyss);
    gl.uniform3fv(gl.getUniformLocation(p, 'uSunDir'), this.sunDir);
    gl.uniform3fv(gl.getUniformLocation(p, 'uSunColor'), this.sunColor);
    gl.uniform1f(gl.getUniformLocation(p, 'uNight'), this.nightFactor);
    gl.uniform1f(gl.getUniformLocation(p, 'uDawn'), this.dawnFactor);
    gl.uniform1f(gl.getUniformLocation(p, 'uTime'), performance.now() / 1000);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }

  drawWorld(vp, eye) {
    const gl = this.gl;
    const p = this.worldProgram;
    gl.useProgram(p);
    gl.enable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.uniform1i(gl.getUniformLocation(p, 'uAtlas'), 0);
    gl.uniformMatrix4fv(gl.getUniformLocation(p, 'uVP'), false, vp);
    gl.uniform3fv(gl.getUniformLocation(p, 'uEye'), eye);
    gl.uniform3fv(gl.getUniformLocation(p, 'uFogColor'), this.fogColor);
    gl.uniform1f(gl.getUniformLocation(p, 'uFogDensity'), 0.0105);
    gl.uniform1f(gl.getUniformLocation(p, 'uDay'), this.dayFactor);
    gl.uniform1f(gl.getUniformLocation(p, 'uNight'), this.nightFactor);
    gl.uniform3fv(gl.getUniformLocation(p, 'uSunTint'), this.sunTint);
    for (const chunk of this.world.chunks.values()) {
      if (!chunk.mesh) continue;
      gl.bindVertexArray(chunk.mesh.vao);
      gl.drawArrays(gl.TRIANGLES, 0, chunk.mesh.count);
    }
    gl.bindVertexArray(null);
  }

  drawSelection(vp, target, progress) {
    if (!target) return;
    const gl = this.gl;
    const offset = [target.x, target.y, target.z];
    gl.useProgram(this.lineProgram);
    gl.bindVertexArray(this.lineVAO);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.lineProgram, 'uVP'), false, vp);
    gl.uniform3fv(gl.getUniformLocation(this.lineProgram, 'uOffset'), offset);
    gl.uniform1f(gl.getUniformLocation(this.lineProgram, 'uExpand'), 0.004);
    gl.uniform3f(gl.getUniformLocation(this.lineProgram, 'uColor'), 0.62, 0.98, 0.92);
    gl.uniform1f(gl.getUniformLocation(this.lineProgram, 'uAlpha'), 0.5 + progress * 0.45);
    gl.drawArrays(gl.LINES, 0, 24);
    if (progress > 0.001) {
      gl.useProgram(this.overlayProgram);
      gl.bindVertexArray(this.cubeVAO);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.overlayProgram, 'uVP'), false, vp);
      gl.uniform3fv(gl.getUniformLocation(this.overlayProgram, 'uOffset'), offset);
      gl.uniform1f(gl.getUniformLocation(this.overlayProgram, 'uExpand'), 0.012);
      gl.uniform1f(gl.getUniformLocation(this.overlayProgram, 'uProgress'), progress);
      gl.uniform3f(gl.getUniformLocation(this.overlayProgram, 'uColor'), 0.02, 0.03, 0.04);
      gl.drawArrays(gl.TRIANGLES, 0, 36);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
  }

  drawParticles(vp, particles) {
    if (!particles || particles.length === 0) return;
    const gl = this.gl;
    const data = new Float32Array(particles.length * 7);
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      data[i * 7] = p.x;
      data[i * 7 + 1] = p.y;
      data[i * 7 + 2] = p.z;
      data[i * 7 + 3] = p.r;
      data[i * 7 + 4] = p.g;
      data[i * 7 + 5] = p.b;
      data[i * 7 + 6] = p.size;
    }
    gl.useProgram(this.partProgram);
    gl.bindVertexArray(this.particleVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.partProgram, 'uVP'), false, vp);
    gl.uniform1f(gl.getUniformLocation(this.partProgram, 'uScale'), this.canvas.height * 0.42);
    gl.drawArrays(gl.POINTS, 0, particles.length);
    gl.bindVertexArray(null);
  }

  drawHand(projection, selected, bob, swing) {
    const gl = this.gl;
    const mesh = this.handMesh(selected);
    if (!mesh) return;
    const p = this.worldProgram;
    gl.useProgram(p);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    const model = multiply(
      multiply(translation(0.42 + bob[0], -0.38 + bob[1], -0.78), rotationY(-0.62)),
      multiply(rotationX(0.34 + swing), scaling(0.3)),
    );
    const mvp = multiply(projection, model);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.uniform1i(gl.getUniformLocation(p, 'uAtlas'), 0);
    gl.uniformMatrix4fv(gl.getUniformLocation(p, 'uVP'), false, mvp);
    gl.uniform3fv(gl.getUniformLocation(p, 'uEye'), [0, 0, 0]);
    gl.uniform3fv(gl.getUniformLocation(p, 'uFogColor'), [0, 0, 0]);
    gl.uniform1f(gl.getUniformLocation(p, 'uFogDensity'), 0);
    gl.uniform1f(gl.getUniformLocation(p, 'uDay'), 1);
    gl.uniform1f(gl.getUniformLocation(p, 'uNight'), this.nightFactor);
    gl.uniform3fv(gl.getUniformLocation(p, 'uSunTint'), [1, 1, 1]);
    gl.bindVertexArray(mesh.vao);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    gl.bindVertexArray(null);
  }

  render(scene) {
    const gl = this.gl;
    this.resize();
    const aspect = this.canvas.width / this.canvas.height;
    const camera = cameraBasis(scene.yaw, scene.pitch);
    camera.fov = scene.fov || 74;
    const proj = perspective((camera.fov * Math.PI) / 180, aspect, 0.05, 420);
    const view = viewMatrix(scene.eye, camera.forward, camera.right, camera.up);
    const vp = multiply(proj, view);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.drawSky(camera, aspect);
    this.drawWorld(vp, scene.eye);
    this.drawSelection(vp, scene.target, scene.progress || 0);
    if (scene.particles && scene.particles.length > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      this.drawParticles(vp, scene.particles);
      gl.disable(gl.BLEND);
    }
    if (scene.hand !== false) {
      this.drawHand(proj, scene.selected, scene.handBob || [0, 0], scene.swing || 0);
    }
  }
}

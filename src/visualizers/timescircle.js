import * as THREE from 'three';
import { Visualizer } from './base.js';

// Dots sit on a circle. Dot k is joined to (k × multiplier) mod DOTS,
// wrapping around the circle. ×2 is the heart. Past DOTS the pattern repeats,
// so the slider stops there. Fractional multipliers morph the chords.
const DOTS = 360;
const RADIUS = 1;
const TAU = Math.PI * 2;

const GRAD = `
vec3 grad(float t) {
  float x = fract(t) * 3.0;
  float i = floor(x);
  float f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  if (i < 0.5) return mix(uAccent, uPrimary, f);
  if (i < 1.5) return mix(uPrimary, uSecondary, f);
  return mix(uSecondary, uAccent, f);
}
`;

const lineVert = `
attribute vec2 aStart;
attribute vec2 aEnd;
attribute float aSide;
attribute float aAlong;
attribute float aHue0;
attribute float aHue1;
uniform float uWidth;

varying float vSide;
varying float vAlong;
varying float vHue0;
varying float vHue1;
varying vec2 vStart;
varying vec2 vEnd;

void main() {
  vec2 dir = aEnd - aStart;
  float len = length(dir);
  vec2 n = len > 1e-4 ? vec2(-dir.y, dir.x) / len : vec2(1.0, 0.0);
  vec2 p = mix(aStart, aEnd, aAlong) + n * aSide * uWidth;
  vSide = aSide;
  vAlong = aAlong;
  vHue0 = aHue0;
  vHue1 = aHue1;
  vStart = aStart;
  vEnd = aEnd;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
}
`;

const lineFrag = `
precision highp float;
varying float vSide;
varying float vAlong;
varying float vHue0;
varying float vHue1;
varying vec2 vStart;
varying vec2 vEnd;
uniform float uIntensity;
uniform float uFlare;
uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform vec3 uAccent;
uniform float uShockR[3];
uniform float uShockA[3];
${GRAD}
void main() {
  float across = abs(vSide);
  float glow = exp(-across * across * 8.0);
  float core = exp(-across * across * 52.0);
  vec3 col = mix(grad(vHue0), grad(vHue1), vAlong);
  col = mix(col, vec3(1.0), uFlare * 0.12);
  vec2 center = mix(vStart, vEnd, vAlong);
  float rad = length(center);
  float ring = 0.0;
  for (int i = 0; i < 3; i++) {
    float d = (rad - uShockR[i]) * 20.0;
    ring += exp(-d * d) * uShockA[i];
  }
  float body = glow * 0.14 + core * 0.72;
  float light = body * uIntensity + ring * (glow * 0.4 + core * 0.85);
  vec3 rgb = col * light + vec3(1.0) * core * uFlare * 0.08 + vec3(1.0) * ring * 0.14;
  if (light < 0.004) discard;
  gl_FragColor = vec4(rgb, 1.0);
}
`;

const dotVert = `
attribute float aHue;
attribute float aPhase;
uniform float uSize;
uniform float uTime;
uniform float uTreble;
varying float vHue;
void main() {
  vHue = aHue;
  float tw = 0.5 + 0.5 * sin(uTime * (5.0 + uTreble * 24.0) + aPhase * 6.2831853);
  float s = mix(1.0, 0.55 + 0.9 * tw, clamp(uTreble, 0.0, 1.0));
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * s;
}
`;

const dotFrag = `
precision highp float;
varying float vHue;
uniform float uBright;
uniform float uFlare;
uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform vec3 uAccent;
${GRAD}
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d);
  float halo = smoothstep(0.5, 0.0, r);
  float core = smoothstep(0.2, 0.0, r);
  if (halo < 0.012) discard;
  vec3 col = mix(grad(vHue), vec3(1.0), uFlare * 0.16 + core * 0.28);
  float light = (halo * 0.32 + core * 0.85) * uBright;
  gl_FragColor = vec4(col * light, 1.0);
}
`;

const ringVert = `
attribute float aAngle;
attribute float aSide;
uniform float uR;
uniform float uWidth;
varying float vSide;
void main() {
  vec2 dir = vec2(cos(aAngle), sin(aAngle));
  vec2 p = dir * (uR + aSide * uWidth);
  vSide = aSide;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
}
`;

const ringFrag = `
precision highp float;
varying float vSide;
uniform float uAmp;
uniform vec3 uColor;
void main() {
  float across = abs(vSide);
  float glow = exp(-across * across * 5.0);
  float core = exp(-across * across * 36.0);
  vec3 rgb = uColor * glow * uAmp * 0.65 + vec3(1.0) * core * uAmp * 0.55;
  if (glow * uAmp < 0.004) discard;
  gl_FragColor = vec4(rgb, 1.0);
}
`;

function angleOf(index) {
  // Index 0 is at the top of the circle. The ×2 cusp sits opposite that,
  // so the heart's point lands at the bottom, the way the reference does.
  return Math.PI / 2 + (index / DOTS) * TAU;
}

function hueFromAngle(ang) {
  let t = (ang + Math.PI / 2) / TAU;
  t -= Math.floor(t);
  return t;
}

function wrapIndex(k, mult) {
  const t = (k * mult) % DOTS;
  return t < 0 ? t + DOTS : t;
}

function writeEnds(mult, end, hue1) {
  for (let k = 0; k < DOTS; k++) {
    const t = wrapIndex(k, mult);
    const ang = angleOf(t);
    const x = Math.cos(ang) * RADIUS;
    const y = Math.sin(ang) * RADIUS;
    const hue = hueFromAngle(ang);
    const o = k * 4;
    for (let v = 0; v < 4; v++) {
      const i = o + v;
      end[i * 2] = x;
      end[i * 2 + 1] = y;
      hue1[i] = hue;
    }
  }
}

function createChordGeometry() {
  const vCount = DOTS * 4;
  const start = new Float32Array(vCount * 2);
  const end = new Float32Array(vCount * 2);
  const side = new Float32Array(vCount);
  const along = new Float32Array(vCount);
  const hue0 = new Float32Array(vCount);
  const hue1 = new Float32Array(vCount);
  const index = new Uint16Array(DOTS * 6);
  const sides = [-1, 1, -1, 1];
  const alongs = [0, 0, 1, 1];

  for (let k = 0; k < DOTS; k++) {
    const ang = angleOf(k);
    const x = Math.cos(ang) * RADIUS;
    const y = Math.sin(ang) * RADIUS;
    const o = k * 4;
    for (let v = 0; v < 4; v++) {
      const i = o + v;
      start[i * 2] = x;
      start[i * 2 + 1] = y;
      side[i] = sides[v];
      along[i] = alongs[v];
      hue0[i] = hueFromAngle(ang);
    }
    const b = k * 6;
    index[b] = o;
    index[b + 1] = o + 1;
    index[b + 2] = o + 2;
    index[b + 3] = o + 2;
    index[b + 4] = o + 1;
    index[b + 5] = o + 3;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('aStart', new THREE.BufferAttribute(start, 2));
  geo.setAttribute('aEnd', new THREE.BufferAttribute(end, 2));
  geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
  geo.setAttribute('aAlong', new THREE.BufferAttribute(along, 1));
  geo.setAttribute('aHue0', new THREE.BufferAttribute(hue0, 1));
  geo.setAttribute('aHue1', new THREE.BufferAttribute(hue1, 1));
  geo.setIndex(new THREE.Uint16BufferAttribute(index, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.25);
  return {
    geo,
    end,
    hue1,
    endAttr: geo.getAttribute('aEnd'),
    hue1Attr: geo.getAttribute('aHue1'),
  };
}

function createRingGeometry(segments) {
  const vCount = segments * 4;
  const angle = new Float32Array(vCount);
  const side = new Float32Array(vCount);
  const index = new Uint16Array(segments * 6);
  const sides = [-1, 1, -1, 1];
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * TAU;
    const a1 = ((i + 1) / segments) * TAU;
    const o = i * 4;
    const angs = [a0, a0, a1, a1];
    for (let v = 0; v < 4; v++) {
      angle[o + v] = angs[v];
      side[o + v] = sides[v];
    }
    const b = i * 6;
    index[b] = o;
    index[b + 1] = o + 1;
    index[b + 2] = o + 2;
    index[b + 3] = o + 2;
    index[b + 4] = o + 1;
    index[b + 5] = o + 3;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('aAngle', new THREE.BufferAttribute(angle, 1));
  geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
  geo.setIndex(new THREE.Uint16BufferAttribute(index, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.45);
  return geo;
}

function lineUniforms(colors, shocks) {
  return {
    uWidth: { value: 0.012 },
    uIntensity: { value: 0.7 },
    uFlare: { value: 0 },
    uPrimary: { value: colors.primary },
    uSecondary: { value: colors.secondary },
    uAccent: { value: colors.accent },
    uShockR: { value: shocks.r },
    uShockA: { value: shocks.a },
  };
}

function ribbonMaterial(uniforms, vertexShader, fragmentShader) {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

export class TimesCircle extends Visualizer {
  build() {
    this.interactive = false;
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
    this.camera.position.set(0, 0, 5);
    this.camera.lookAt(0, 0, 0);
    this.scene.background = new THREE.Color('#07060d');

    this.colors = {
      primary: new THREE.Color('#22d3ee'),
      secondary: new THREE.Color('#2dd4bf'),
      accent: new THREE.Color('#ffffff'),
    };

    this.multiplier = 2;
    this.sliderValue = 2;
    this.auto = false;
    this.gliding = false;
    this.glideFrom = 2;
    this.glideTo = 2;
    this.glideT = 0;
    this.glideDur = 0.5;
    this.ghostAlpha = 0;
    this.scale = 1;
    this.spinBase = 0.16;
    this.shapeSensitivity = 1;
    this.time = 0;
    this._arm = true;
    this._shapeArm = true;
    this._micFloor = 0;
    this._drawn = NaN;
    this.shocks = [];
    this._shockR = new Float32Array(3);
    this._shockA = new Float32Array(3);
    this._viewW = window.innerWidth;
    this._viewH = window.innerHeight;

    this.group = new THREE.Group();
    this.group.position.y = 0.3;
    this.scene.add(this.group);

    const liveShocks = { r: this._shockR, a: this._shockA };
    const deadShocks = { r: new Float32Array(3), a: new Float32Array(3) };

    const live = createChordGeometry();
    this.liveEnd = live.end;
    this.liveHue1 = live.hue1;
    this.liveEndAttr = live.endAttr;
    this.liveHue1Attr = live.hue1Attr;
    this.lineUniforms = lineUniforms(this.colors, liveShocks);
    const lines = new THREE.Mesh(live.geo, ribbonMaterial(this.lineUniforms, lineVert, lineFrag));
    lines.frustumCulled = false;
    lines.renderOrder = 2;
    this.group.add(lines);

    const ghost = createChordGeometry();
    this.ghostEnd = ghost.end;
    this.ghostHue1 = ghost.hue1;
    this.ghostEndAttr = ghost.endAttr;
    this.ghostHue1Attr = ghost.hue1Attr;
    this.ghostUniforms = lineUniforms(this.colors, deadShocks);
    this.ghost = new THREE.Mesh(ghost.geo, ribbonMaterial(this.ghostUniforms, lineVert, lineFrag));
    this.ghost.frustumCulled = false;
    this.ghost.renderOrder = 1;
    this.ghost.visible = false;
    this.group.add(this.ghost);

    writeEnds(this.multiplier, this.liveEnd, this.liveHue1);
    this.liveEndAttr.needsUpdate = true;
    this.liveHue1Attr.needsUpdate = true;
    this._drawn = this.multiplier;

    this._buildDots();
    this._buildRings();
    this._buildDust();
    this._showReadout(true);
    this.resize(this._viewW, this._viewH);
  }

  _buildDots() {
    const pos = new Float32Array(DOTS * 3);
    const hue = new Float32Array(DOTS);
    const phase = new Float32Array(DOTS);
    for (let k = 0; k < DOTS; k++) {
      const ang = angleOf(k);
      pos[k * 3] = Math.cos(ang) * RADIUS;
      pos[k * 3 + 1] = Math.sin(ang) * RADIUS;
      hue[k] = hueFromAngle(ang);
      phase[k] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aHue', new THREE.BufferAttribute(hue, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    this.dotUniforms = {
      uSize: { value: 4 },
      uTime: { value: 0 },
      uTreble: { value: 0 },
      uBright: { value: 0.7 },
      uFlare: { value: 0 },
      uPrimary: { value: this.colors.primary },
      uSecondary: { value: this.colors.secondary },
      uAccent: { value: this.colors.accent },
    };
    const dots = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({
        uniforms: this.dotUniforms,
        vertexShader: dotVert,
        fragmentShader: dotFrag,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    dots.frustumCulled = false;
    dots.renderOrder = 4;
    this.group.add(dots);
  }

  _buildRings() {
    this.rings = [];
    this.ringU = [];
    for (let i = 0; i < 2; i++) {
      const uniforms = {
        uR: { value: 0.2 },
        uWidth: { value: 0.014 },
        uAmp: { value: 0 },
        uColor: { value: this.colors.accent },
      };
      const mesh = new THREE.Mesh(
        createRingGeometry(160),
        ribbonMaterial(uniforms, ringVert, ringFrag)
      );
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
      mesh.visible = false;
      this.group.add(mesh);
      this.rings.push(mesh);
      this.ringU.push(uniforms);
    }
  }

  _buildDust() {
    const n = 70;
    const pos = new Float32Array(n * 3);
    const hue = new Float32Array(n);
    const phase = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() * 2 - 1) * 2.4;
      pos[i * 3 + 1] = (Math.random() * 2 - 1) * 1.7;
      hue[i] = Math.random();
      phase[i] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aHue', new THREE.BufferAttribute(hue, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    this.dustUniforms = {
      uSize: { value: 2 },
      uTime: { value: 0 },
      uTreble: { value: 0 },
      uBright: { value: 0.1 },
      uFlare: { value: 0 },
      uPrimary: { value: this.colors.primary },
      uSecondary: { value: this.colors.secondary },
      uAccent: { value: this.colors.accent },
    };
    this.dust = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({
        uniforms: this.dustUniforms,
        vertexShader: dotVert,
        fragmentShader: dotFrag,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.dust.frustumCulled = false;
    this.dust.renderOrder = 0;
    this.scene.add(this.dust);
  }

  setMultiplier(value) {
    const n = Number(value);
    const m = Math.min(DOTS, Math.max(1, Number.isFinite(n) ? n : 2));
    this.sliderValue = m;
    if (this.auto) return;
    this.gliding = false;
    this.multiplier = m;
  }

  setShapeSensitivity(value) {
    const n = Number(value);
    this.shapeSensitivity = Math.min(1, Math.max(0, Number.isFinite(n) ? n : 1));
  }

  setAuto(on) {
    const next = !!on;
    if (next === this.auto) return;
    this.auto = next;
    if (next) {
      this.gliding = false;
      return;
    }
    if (Math.abs(this.multiplier - this.sliderValue) < 0.02) {
      this.multiplier = this.sliderValue;
      this.gliding = false;
      return;
    }
    this._snapshotGhost();
    this._beginGlide(this.sliderValue, 0.45);
  }

  onPalette(palette) {
    this.colors.primary.copy(palette.primary);
    this.colors.secondary.copy(palette.secondary);
    this.colors.accent.copy(palette.accent);
    const bg = palette.primary.clone().multiplyScalar(0.05);
    bg.lerp(new THREE.Color('#07060d'), 0.78);
    this.scene.background = bg;
    const el = this._readout();
    if (!el) return;
    const ink = palette.accent.clone().lerp(new THREE.Color('#ffffff'), 0.62);
    el.style.color = ink.getStyle();
    const c = palette.accent;
    el.style.textShadow =
      `0 0 22px rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, 0.45)`;
  }

  resize(w, h) {
    this._viewW = w;
    this._viewH = h;
    const aspect = w / Math.max(1, h);
    let halfH = 1.52;
    let halfW = halfH * aspect;
    if (halfW < 1.2) {
      halfW = 1.2;
      halfH = halfW / Math.max(0.01, aspect);
    }
    this.camera.left = -halfW;
    this.camera.right = halfW;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.camera.updateProjectionMatrix();
  }

  frame(reactor, dt) {
    const bass = reactor.bass || 0;
    const treble = reactor.treble || 0;
    const beat = reactor.beat || 0;
    const pulse = Math.max(beat, reactor.kick || 0);

    this.time += dt;
    this._detectBeat(reactor, pulse, dt);
    this._advanceGlide(dt);
    this._advanceShocks(dt);

    const targetScale = 1 + bass * 0.045 + beat * 0.12;
    this.scale += (targetScale - this.scale) * (1 - Math.exp(-dt * 9));
    this.group.scale.setScalar(this.scale);

    this.group.rotation.z += this.spinBase * dt;

    const width = 0.0072 + bass * 0.0025 + beat * 0.003;
    const intensity = 0.32 + bass * 0.42 + beat * 0.28;
    this.lineUniforms.uWidth.value = width;
    this.lineUniforms.uIntensity.value = intensity;
    this.lineUniforms.uFlare.value = beat;

    this.ghostAlpha *= Math.exp(-dt * 2.5);
    this.ghost.visible = this.ghostAlpha > 0.03;
    this.ghostUniforms.uWidth.value = width * 1.25;
    this.ghostUniforms.uIntensity.value = intensity * 0.28 * this.ghostAlpha;
    this.ghostUniforms.uFlare.value = 0;

    if (this._drawn !== this.multiplier) {
      writeEnds(this.multiplier, this.liveEnd, this.liveHue1);
      this.liveEndAttr.needsUpdate = true;
      this.liveHue1Attr.needsUpdate = true;
      this._drawn = this.multiplier;
    }

    const pr = this.renderer.getPixelRatio ? this.renderer.getPixelRatio() : 1;
    const pixel = Math.max(1, pr);
    this.dotUniforms.uSize.value = (2.6 + treble * 4.2 + beat * 1.4) * pixel;
    this.dotUniforms.uBright.value = 0.38 + treble * 0.7 + beat * 0.22;
    this.dotUniforms.uTreble.value = treble;
    this.dotUniforms.uFlare.value = beat;
    this.dotUniforms.uTime.value = this.time;

    this.dust.rotation.z += dt * 0.025;
    this.dustUniforms.uSize.value = (1.7 + treble * 1.2) * pixel;
    this.dustUniforms.uBright.value = 0.07 + bass * 0.05 + treble * 0.1;
    this.dustUniforms.uTreble.value = treble * 0.45;
    this.dustUniforms.uFlare.value = beat * 0.25;
    this.dustUniforms.uTime.value = this.time;

    for (let i = 0; i < 2; i++) {
      const s = this.shocks[i];
      const liveShock = !!(s && s.a > 0.03);
      this.rings[i].visible = liveShock;
      if (!liveShock) continue;
      this.ringU[i].uR.value = s.r;
      this.ringU[i].uAmp.value = s.a;
      this.ringU[i].uWidth.value = 0.013 + beat * 0.01;
    }

    this._placeReadout();
  }

  dispose() {
    this._showReadout(false);
    super.dispose();
  }

  _detectBeat(reactor, pulse, dt) {
    if (pulse > 0.58 && this._arm) {
      this._arm = false;
      this.shocks.unshift({ r: 0.05, a: Math.min(1, 0.45 + Math.min(1, pulse) * 0.7) });
      if (this.shocks.length > 3) this.shocks.length = 3;
    } else if (pulse < 0.2) {
      this._arm = true;
    }

    const sens = Math.min(1, Math.max(0, this.shapeSensitivity));
    if (!this.auto || sens <= 0) {
      this._shapeArm = true;
      this._micFloor = pulse;
      return;
    }

    const follow = pulse < this._micFloor ? 4 : 0.8;
    this._micFloor += (pulse - this._micFloor) * (1 - Math.exp(-dt * follow));
    const rise = pulse - this._micFloor;
    const need = 0.62 - sens * 0.52;
    if (rise >= need && this._shapeArm) {
      this._shapeArm = false;
      this._micFloor = pulse;
      this._snapshotGhost();
      this._beginGlide(this._randomTarget(), this._beatDuration(reactor));
    } else if (rise < need * 0.4) {
      this._shapeArm = true;
    }
  }

  _beatDuration(reactor) {
    const bpm = reactor.bpm || 0;
    const conf = reactor.tempoConfidence || 0;
    const beatLen = bpm > 50 && conf > 0.3 ? 60 / bpm : 0.52;
    return Math.min(1.05, Math.max(0.28, beatLen));
  }

  _randomTarget() {
    let pick = 1 + Math.random() * (DOTS - 1);
    for (let i = 0; i < 8; i++) {
      const c = 1 + Math.random() * (DOTS - 1);
      if (Math.abs(c - this.multiplier) > 2) return c;
      pick = c;
    }
    return pick;
  }

  _beginGlide(target, duration) {
    this.glideFrom = this.multiplier;
    this.glideTo = Math.min(DOTS, Math.max(1, target));
    this.glideDur = Math.max(0.16, duration);
    this.glideT = 0;
    this.gliding = true;
  }

  _advanceGlide(dt) {
    if (!this.gliding) return;
    this.glideT += dt;
    const u = Math.min(1, this.glideT / this.glideDur);
    const e = u * u * (3 - 2 * u);
    this.multiplier = this.glideFrom + (this.glideTo - this.glideFrom) * e;
    if (u >= 1) {
      this.multiplier = this.glideTo;
      this.gliding = false;
    }
  }

  _advanceShocks(dt) {
    let w = 0;
    for (let i = 0; i < this.shocks.length; i++) {
      const s = this.shocks[i];
      s.r += dt * (0.95 + s.a * 0.55);
      s.a *= Math.exp(-dt * 2.05);
      if (s.a >= 0.03 && s.r <= 1.28) this.shocks[w++] = s;
    }
    this.shocks.length = w;
    for (let i = 0; i < 3; i++) {
      const s = this.shocks[i];
      if (!s) {
        this._shockR[i] = 0;
        this._shockA[i] = 0;
      } else {
        this._shockR[i] = s.r;
        this._shockA[i] = s.a;
      }
    }
  }

  _snapshotGhost() {
    writeEnds(this.multiplier, this.ghostEnd, this.ghostHue1);
    this.ghostEndAttr.needsUpdate = true;
    this.ghostHue1Attr.needsUpdate = true;
    this.ghostAlpha = 0.95;
    this.ghost.visible = true;
  }

  _readout() {
    return document.getElementById('times-readout');
  }

  _showReadout(on) {
    const el = this._readout();
    if (!el) return;
    el.classList.toggle('hidden', !on);
    el.style.left = '';
    el.style.top = '';
  }

  _placeReadout() {
    const el = this._readout();
    if (!el) return;
    const shown = Math.round(this.multiplier * 100) / 100;
    const text = '×' + shown.toFixed(2);
    if (el.textContent !== text) el.textContent = text;
  }
}

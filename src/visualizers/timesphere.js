import * as THREE from 'three';
import { Visualizer } from './base.js';

// Same rule as Times Circle, lifted onto a sphere. Dot k joins dot
// (k × multiplier) mod DOTS. Both ends sit on the sphere, so the
// straight chord runs through the interior.
const DOTS = 360;
const RADIUS = 1.55;
const TAU = Math.PI * 2;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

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
attribute vec3 aStart;
attribute vec3 aEnd;
attribute float aSide;
attribute float aAlong;
attribute float aHue0;
attribute float aHue1;
uniform float uWidth;
uniform vec2 uResolution;

varying float vSide;
varying float vAlong;
varying float vHue0;
varying float vHue1;
varying vec3 vStart;
varying vec3 vEnd;

void main() {
  vec4 cs = projectionMatrix * modelViewMatrix * vec4(aStart, 1.0);
  vec4 ce = projectionMatrix * modelViewMatrix * vec4(aEnd, 1.0);
  vec2 s = cs.xy / max(cs.w, 1e-4);
  vec2 e = ce.xy / max(ce.w, 1e-4);
  vec2 dpx = (e - s) * uResolution * 0.5;
  float len = length(dpx);
  vec2 n = len > 0.5 ? vec2(-dpx.y, dpx.x) / len : vec2(0.0, 1.0);
  vec4 clip = mix(cs, ce, aAlong);
  vec2 ndcOff = (n * aSide * uWidth) / (uResolution * 0.5);
  clip.xy += ndcOff * clip.w;
  vSide = aSide;
  vAlong = aAlong;
  vHue0 = aHue0;
  vHue1 = aHue1;
  vStart = aStart;
  vEnd = aEnd;
  gl_Position = clip;
}
`;

const lineFrag = `
precision highp float;
varying float vSide;
varying float vAlong;
varying float vHue0;
varying float vHue1;
varying vec3 vStart;
varying vec3 vEnd;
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
  vec3 center = mix(vStart, vEnd, vAlong);
  float rad = length(center);
  float ring = 0.0;
  for (int i = 0; i < 3; i++) {
    float d = (rad - uShockR[i]) * 14.0;
    ring += exp(-d * d) * uShockA[i];
  }
  float body = glow * 0.14 + core * 0.72;
  float light = body * uIntensity + ring * (glow * 0.35 + core * 0.7);
  vec3 rgb = col * light + vec3(1.0) * core * uFlare * 0.08 + vec3(1.0) * ring * 0.12;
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
  gl_PointSize = uSize * s * (4.8 / max(0.35, -mv.z));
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

const shellVert = `
varying vec3 vN;
varying vec3 vV;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const shellFrag = `
precision highp float;
varying vec3 vN;
varying vec3 vV;
uniform float uAmp;
uniform vec3 uColor;
void main() {
  float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
  float light = fres * uAmp * 0.8;
  if (light < 0.02) discard;
  gl_FragColor = vec4(uColor * light + vec3(1.0) * fres * uAmp * 0.12, 1.0);
}
`;

const _p = [0, 0, 0];

function spherePoint(index) {
  const y = 1 - (2 * index + 1) / DOTS;
  const ring = Math.sqrt(Math.max(0, 1 - y * y));
  const theta = GOLDEN * index;
  _p[0] = Math.cos(theta) * ring * RADIUS;
  _p[1] = y * RADIUS;
  _p[2] = Math.sin(theta) * ring * RADIUS;
}

function hueOf(x, y, z) {
  const lat = y / RADIUS * 0.5 + 0.5;
  const lon = (Math.atan2(z, x) + Math.PI) / TAU;
  let t = lat * 0.72 + lon * 0.28;
  t -= Math.floor(t);
  return t;
}

function wrapIndex(k, mult) {
  const t = (k * mult) % DOTS;
  return t < 0 ? t + DOTS : t;
}

function writeEnds(mult, end, hue1) {
  for (let k = 0; k < DOTS; k++) {
    spherePoint(wrapIndex(k, mult));
    const hue = hueOf(_p[0], _p[1], _p[2]);
    const o = k * 4;
    for (let v = 0; v < 4; v++) {
      const i = o + v;
      end[i * 3] = _p[0];
      end[i * 3 + 1] = _p[1];
      end[i * 3 + 2] = _p[2];
      hue1[i] = hue;
    }
  }
}

function createChordGeometry() {
  const vCount = DOTS * 4;
  const start = new Float32Array(vCount * 3);
  const end = new Float32Array(vCount * 3);
  const side = new Float32Array(vCount);
  const along = new Float32Array(vCount);
  const hue0 = new Float32Array(vCount);
  const hue1 = new Float32Array(vCount);
  const index = new Uint16Array(DOTS * 6);
  const sides = [-1, 1, -1, 1];
  const alongs = [0, 0, 1, 1];

  for (let k = 0; k < DOTS; k++) {
    spherePoint(k);
    const hue = hueOf(_p[0], _p[1], _p[2]);
    const o = k * 4;
    for (let v = 0; v < 4; v++) {
      const i = o + v;
      start[i * 3] = _p[0];
      start[i * 3 + 1] = _p[1];
      start[i * 3 + 2] = _p[2];
      side[i] = sides[v];
      along[i] = alongs[v];
      hue0[i] = hue;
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
  geo.setAttribute('aStart', new THREE.BufferAttribute(start, 3));
  geo.setAttribute('aEnd', new THREE.BufferAttribute(end, 3));
  geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
  geo.setAttribute('aAlong', new THREE.BufferAttribute(along, 1));
  geo.setAttribute('aHue0', new THREE.BufferAttribute(hue0, 1));
  geo.setAttribute('aHue1', new THREE.BufferAttribute(hue1, 1));
  geo.setIndex(new THREE.Uint16BufferAttribute(index, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), RADIUS + 0.2);
  return {
    geo,
    end,
    hue1,
    endAttr: geo.getAttribute('aEnd'),
    hue1Attr: geo.getAttribute('aHue1'),
  };
}

function lineUniforms(colors, shocks) {
  return {
    uWidth: { value: 1.7 },
    uIntensity: { value: 0.45 },
    uFlare: { value: 0 },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uPrimary: { value: colors.primary },
    uSecondary: { value: colors.secondary },
    uAccent: { value: colors.accent },
    uShockR: { value: shocks.r },
    uShockA: { value: shocks.a },
  };
}

function ribbonMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: lineVert,
    fragmentShader: lineFrag,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

export class TimesSphere extends Visualizer {
  build() {
    this.interactive = true;
    this.camera.position.set(0.28, 0.22, 4.7);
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
    this.scene.add(this.group);

    const liveShocks = { r: this._shockR, a: this._shockA };
    const deadShocks = { r: new Float32Array(3), a: new Float32Array(3) };

    const live = createChordGeometry();
    this.liveEnd = live.end;
    this.liveHue1 = live.hue1;
    this.liveEndAttr = live.endAttr;
    this.liveHue1Attr = live.hue1Attr;
    this.lineUniforms = lineUniforms(this.colors, liveShocks);
    const lines = new THREE.Mesh(live.geo, ribbonMaterial(this.lineUniforms));
    lines.frustumCulled = false;
    lines.renderOrder = 2;
    this.group.add(lines);

    const ghost = createChordGeometry();
    this.ghostEnd = ghost.end;
    this.ghostHue1 = ghost.hue1;
    this.ghostEndAttr = ghost.endAttr;
    this.ghostHue1Attr = ghost.hue1Attr;
    this.ghostUniforms = lineUniforms(this.colors, deadShocks);
    this.ghost = new THREE.Mesh(ghost.geo, ribbonMaterial(this.ghostUniforms));
    this.ghost.frustumCulled = false;
    this.ghost.renderOrder = 1;
    this.ghost.visible = false;
    this.group.add(this.ghost);

    writeEnds(this.multiplier, this.liveEnd, this.liveHue1);
    this.liveEndAttr.needsUpdate = true;
    this.liveHue1Attr.needsUpdate = true;
    this._drawn = this.multiplier;

    this._buildDots();
    this._buildShells();
    this._showReadout(true);
    this.resize(this._viewW, this._viewH);
  }

  _buildDots() {
    const pos = new Float32Array(DOTS * 3);
    const hue = new Float32Array(DOTS);
    const phase = new Float32Array(DOTS);
    for (let k = 0; k < DOTS; k++) {
      spherePoint(k);
      pos[k * 3] = _p[0];
      pos[k * 3 + 1] = _p[1];
      pos[k * 3 + 2] = _p[2];
      hue[k] = hueOf(_p[0], _p[1], _p[2]);
      phase[k] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aHue', new THREE.BufferAttribute(hue, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    this.dotUniforms = {
      uSize: { value: 8 },
      uTime: { value: 0 },
      uTreble: { value: 0 },
      uBright: { value: 0.45 },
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

  _buildShells() {
    this.shells = [];
    this.shellU = [];
    for (let i = 0; i < 2; i++) {
      const uniforms = {
        uAmp: { value: 0 },
        uColor: { value: this.colors.accent },
      };
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(1, 48, 32),
        new THREE.ShaderMaterial({
          uniforms,
          vertexShader: shellVert,
          fragmentShader: shellFrag,
          transparent: true,
          depthTest: false,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.FrontSide,
        })
      );
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
      mesh.visible = false;
      this.group.add(mesh);
      this.shells.push(mesh);
      this.shellU.push(uniforms);
    }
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
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    const res = new THREE.Vector2(w, h);
    if (this.lineUniforms) this.lineUniforms.uResolution.value.copy(res);
    if (this.ghostUniforms) this.ghostUniforms.uResolution.value.copy(res);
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

    const targetScale = 1 + bass * 0.04 + beat * 0.1;
    this.scale += (targetScale - this.scale) * (1 - Math.exp(-dt * 9));
    this.group.scale.setScalar(this.scale);

    const width = 2.0 + bass * 0.35 + beat * 0.45;
    const intensity = 0.4 + bass * 0.28 + beat * 0.2;
    this.lineUniforms.uWidth.value = width;
    this.lineUniforms.uIntensity.value = intensity;
    this.lineUniforms.uFlare.value = beat;

    this.ghostAlpha *= Math.exp(-dt * 2.5);
    this.ghost.visible = this.ghostAlpha > 0.03;
    this.ghostUniforms.uWidth.value = width * 1.2;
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
    this.dotUniforms.uSize.value = (7.5 + treble * 6 + beat * 2.2) * pixel;
    this.dotUniforms.uBright.value = 0.4 + treble * 0.65 + beat * 0.2;
    this.dotUniforms.uTreble.value = treble;
    this.dotUniforms.uFlare.value = beat;
    this.dotUniforms.uTime.value = this.time;

    for (let i = 0; i < 2; i++) {
      const s = this.shocks[i];
      const liveShock = !!(s && s.a > 0.03);
      this.shells[i].visible = liveShock;
      if (!liveShock) continue;
      this.shells[i].scale.setScalar(Math.max(0.04, s.r));
      this.shellU[i].uAmp.value = s.a;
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
      this.shocks.unshift({ r: 0.08, a: Math.min(1, 0.4 + Math.min(1, pulse) * 0.6) });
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
    const limit = RADIUS * 1.12;
    let w = 0;
    for (let i = 0; i < this.shocks.length; i++) {
      const s = this.shocks[i];
      s.r += dt * (1.35 + s.a * 0.45);
      s.a *= Math.exp(-dt * 1.7);
      if (s.a >= 0.03 && s.r <= limit) this.shocks[w++] = s;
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

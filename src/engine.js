import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Reactor } from './audio/reactor.js';
import { getVisualizer } from './visualizers/registry.js';
import { Debug } from './ui/debug.js';
import { ColorController } from './ui/colors.js';

export class Engine {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);

    this.reactor = new Reactor();
    this.colors = new ColorController();
    this.palette = this.colors.current();
    this.active = null;
    this.controls = null;
    this.meshMode = 'wire';
    this.chladniSensitivity = 1;
    this.timesMultiplier = 2;
    this.timesAuto = false;
    this.timesShapeSensitivity = 1;
    this.rotationSpeed = 0.4;
    this._last = performance.now();
    this._running = false;
    this.debug = new Debug();

    window.addEventListener('resize', () => this._onResize());
    window.addEventListener('keydown', (e) => {
      if (e.key === 'd' || e.key === 'D') this.debug.toggle();
    });
  }

  setVisualizer(id) {
    if (this.controls) {
      this.controls.dispose();
      this.controls = null;
    }
    if (this.active) {
      this.active.dispose();
      this.active = null;
    }
    const def = getVisualizer(id);
    const vis = def.create(this.renderer);
    vis.build();
    vis.setPalette(this.palette);
    vis.resize(window.innerWidth, window.innerHeight);
    if (typeof vis.setMode === 'function') vis.setMode(this.meshMode);
    if (typeof vis.setSensitivity === 'function') vis.setSensitivity(this.chladniSensitivity);
    if (typeof vis.setMultiplier === 'function') vis.setMultiplier(this.timesMultiplier);
    if (typeof vis.setAuto === 'function') vis.setAuto(this.timesAuto);
    if (typeof vis.setShapeSensitivity === 'function') vis.setShapeSensitivity(this.timesShapeSensitivity);
    this.active = vis;

    if (vis.interactive) {
      this.controls = new OrbitControls(vis.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.08;
      this.controls.enablePan = false;
      this.controls.autoRotate = true;
      this.controls.autoRotateSpeed = 0.5;
      this.controls.minDistance = 3;
      this.controls.maxDistance = 40;
      this.controls.target.set(0, 0, 0);
      this.controls.update();
    }
  }

  setPalette(palette) {
    this.palette = palette;
    if (this.active) this.active.setPalette(palette);
  }

  setChladniSensitivity(value) {
    const n = Number(value);
    this.chladniSensitivity = Math.min(1, Math.max(0, Number.isFinite(n) ? n : 1));
    if (this.active && typeof this.active.setSensitivity === 'function') {
      this.active.setSensitivity(this.chladniSensitivity);
    }
    return this.chladniSensitivity;
  }

  setTimesMultiplier(value) {
    const n = Number(value);
    this.timesMultiplier = Math.min(360, Math.max(1, Number.isFinite(n) ? n : 2));
    if (this.active && typeof this.active.setMultiplier === 'function') {
      this.active.setMultiplier(this.timesMultiplier);
    }
    return this.timesMultiplier;
  }

  setTimesAuto(on) {
    this.timesAuto = !!on;
    if (this.active && typeof this.active.setAuto === 'function') {
      this.active.setAuto(this.timesAuto);
    }
    return this.timesAuto;
  }

  setTimesShapeSensitivity(value) {
    const n = Number(value);
    this.timesShapeSensitivity = Math.min(1, Math.max(0, Number.isFinite(n) ? n : 1));
    if (this.active && typeof this.active.setShapeSensitivity === 'function') {
      this.active.setShapeSensitivity(this.timesShapeSensitivity);
    }
    return this.timesShapeSensitivity;
  }

  supportsMeshMode() {
    return !!(this.active && typeof this.active.setMode === 'function');
  }

  setMeshMode(mode) {
    this.meshMode = mode === 'dots' ? 'dots' : 'wire';
    if (this.supportsMeshMode()) this.active.setMode(this.meshMode);
    return this.meshMode;
  }

  toggleMeshMode() {
    return this.setMeshMode(this.meshMode === 'wire' ? 'dots' : 'wire');
  }

  setRotationSpeed(slider0to100) {
    this.rotationSpeed = Number(slider0to100) / 50;
  }

  setPlaying(isPlaying) {
    this.reactor.setPlaying(isPlaying);
  }

  setAnalysisPreset(id) {
    return this.reactor.setPreset(id);
  }

  getAnalysisPreset() {
    return this.reactor.getPreset();
  }

  start() {
    if (this._running) return;
    this._running = true;
    this._last = performance.now();
    const loop = (now) => {
      if (!this._running) return;
      const dt = Math.min(0.05, (now - this._last) / 1000);
      this._last = now;

      this.reactor.update(dt);

      const pal = this.colors.tick(dt);
      if (pal) this.setPalette(pal);

      if (this.controls) {
        this.controls.autoRotateSpeed =
          (0.25 + this.reactor.activity * 1.6) * this.rotationSpeed;
        this.controls.update();
      }

      if (this.active) {
        this.active.rotationSpeed = this.rotationSpeed;
        this.active.frame(this.reactor, dt);
        this.active.render();
      }
      this.debug.draw(this.reactor);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  stop() {
    this._running = false;
  }

  _onResize() {
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    if (this.active) this.active.resize(window.innerWidth, window.innerHeight);
  }
}

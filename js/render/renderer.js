// 3D presentation layer. Reads the simulation every frame, drains its event
// queue into VFX, and draws the scene through a bloom + screen-FX pipeline.
// It never changes game state.
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ScaledBloomPass } from "./ScaledBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { Guidance } from "./guidance.js";
import { Assets } from "./assets.js";
import { FinalShader, SanitizeShader, HDR_MAX, MAX_RIPPLES } from "./post.js";

// Cap what the built-in materials write (per MSAA sample, before the resolve)
// so a mirror-like highlight can't overflow the half-float buffer to Infinity.
if (!THREE.ShaderChunk.opaque_fragment.includes("HDR clamp")) {
  THREE.ShaderChunk.opaque_fragment += `
  // HDR clamp
  gl_FragColor.rgb = min(max(gl_FragColor.rgb, vec3(0.0)), vec3(${HDR_MAX}.0));`;
}
import { Particles, Debris, Rings, Trail, rand } from "./vfx.js";
import { LevelView, PALETTES, wx, wy, FRONT } from "./levelview.js";
import { TILE, COLS, ROWS, T, isSolid } from "../tiles.js";
import { spinFor } from "../orientation.js";

const FOV = 34;
const BLOOM = 0.22;
const CYAN = 0x5cf2ff, MAGENTA = 0xff5cf2, RED = 0xff5c6b, GOLD = 0xffd35c, GREEN = 0xa3ff5c, WHITE = 0xffffff;
const CONFETTI = [0xff5c6b, 0xffd35c, 0x5cf2ff, 0xa3ff5c, 0xff5cf2, 0xffffff];
const _v = new THREE.Vector3();
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const U = 1 / TILE;   // px -> world units
const TAU = Math.PI * 2;
// The turning room swings round like a heavy door: 90% of the way in about 0.23 s, settled by 0.4 s.
const SPIN_RATE = 17;

export class Renderer3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.ready = false;
    this.time = 0;
    this.view = null;
    this.viewDef = null;
    this.objs = [];
    this.trauma = 0;
    this.roll = 0; this.rollVel = 0;
    this.punch = 0;
    this.aberration = 0;
    this.flash = new THREE.Vector4(1, 1, 1, 0);
    this.danger = 0;
    this.slow = 0;
    this.warp = new THREE.Vector3();
    this.ripples = Array.from({ length: MAX_RIPPLES }, () => ({ x: 0.5, y: 0.5, age: 99, strength: 0 }));
    this.rippleCursor = 0;
    this.gravityAngle = 0; this.gravityAngleTarget = 0;
    this.menuBlend = 1;
    this.camPos = new THREE.Vector3(0, 0, 30);
    this.camLook = new THREE.Vector3();
    this.camCenter = new THREE.Vector3();
    // The turning room: the camera rolls until the wall you fall towards is at
    // the bottom of the screen. `spin` is that roll; it chases `spinTarget`.
    this.rotateView = false;
    this.spin = 0; this.spinVel = 0; this.spinTarget = 0;
    this.camDistSide = 30;      // camera distance that fits the room lying on its side
    // For the interface: where the room's four walls are on screen (down, left, up, right).
    this.room = { on: false, turned: false, floor: 0, marks: [0, 1, 2, 3].map(() => new THREE.Vector2()) };
    this.spawnT = 1; this.winT = 0; this.dead = false;
    this.blinkT = 2; this.look = new THREE.Vector2();
    this.lowPower = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || "");
    this.pixelRatio = this._maxPixelRatio();
    this._slowFrames = 0; this._fastFrames = 0;
    this._qualityCooldown = 0;
    this.onFx = null;       // (event) => void, for audio / haptics
  }

  // Stage 1: the GL context, the empty scene and the post chain. After this
  // the interface can already draw (it shows the loading screen).
  initGL() {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: "high-performance" });
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.info.autoReset = false;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(PALETTES[1].bg);
    this.scene.fog = new THREE.Fog(PALETTES[1].bg, 28, 44);
    const pmrem = new THREE.PMREMGenerator(r);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.22;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 1, 120);

    // --- lights
    this.hemi = new THREE.HemisphereLight(0xcfdcff, 0x1a2036, 0.75);
    this.key = new THREE.DirectionalLight(0xffffff, 3.4);
    this.key.position.set(-9, 13, 17);
    this.key.castShadow = true;
    const sc = this.key.shadow.camera;
    sc.left = -21; sc.right = 21; sc.top = 14; sc.bottom = -14; sc.near = 4; sc.far = 50;
    this.key.shadow.mapSize.set(this.lowPower ? 512 : 1024, this.lowPower ? 512 : 1024);
    this.key.shadow.bias = -0.0006; this.key.shadow.normalBias = 0.03;
    this.fillA = new THREE.PointLight(CYAN, 26, 40, 1.6); this.fillA.position.set(-13, 6, 5);
    this.fillB = new THREE.PointLight(MAGENTA, 26, 40, 1.6); this.fillB.position.set(13, -6, 5);
    this.playerLight = new THREE.PointLight(CYAN, 3, 6.5, 2);
    this.scene.add(this.hemi, this.key, this.key.target, this.fillA, this.fillB, this.playerLight);

    this._initPost();
    this.glReady = true;
  }

  // Stage 2: the Blender-built models and everything made from them.
  async loadAssets(assetUrl) {
    const r = this.renderer;
    this.assets = await new Assets().load(assetUrl);
    this._buildBackdrop();
    this._buildPlayer();

    // --- VFX pools
    this.particles = new Particles(this.lowPower ? 1400 : 2600);
    this.rings = new Rings(16);
    this.trail = new Trail(26, 0.3);
    const shards = ["shard_a", "shard_b", "shard_c"].map(n => this.assets.parts(n)[0].geometry);
    this.debris = new Debris(shards, new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.3, metalness: 0.1, emissive: 0xffffff, emissiveIntensity: 0.28,
    }), this.lowPower ? 120 : 220);
    this.debris.solidAt = (x, y) => this._solidAt(x, y);
    this.fxGroup = new THREE.Group();
    this.fxGroup.add(this.particles.points, this.rings.group, this.trail.mesh, this.debris.group);
    this.scene.add(this.fxGroup);
    this.dynGroup = new THREE.Group();
    this.scene.add(this.dynGroup);
    this.guidance = new Guidance(this.scene);

    this.resize();
    this.ready = true;
  }

  // The interface is a second scene drawn into the same HDR buffer, before
  // bloom, so menus and HUD glow and ripple with the rest of the picture.
  setUI(ui) {
    this.ui = ui;
    ui.setEnvironment(this.scene.environment);
    this.uiPass.scene = ui.scene; this.uiPass.camera = ui.camera; this.uiPass.enabled = true;
    this.resize();
  }

  _initPost() {
    const r = this.renderer;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: this.lowPower ? 0 : 2 });
    this.composer = new EffectComposer(r, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.uiPass = new RenderPass(new THREE.Scene(), this.camera);
    this.uiPass.clear = false; this.uiPass.clearDepth = true; this.uiPass.enabled = false;
    this.composer.addPass(this.uiPass);
    this.composer.addPass(new ShaderPass(SanitizeShader));
    this.bloom = new ScaledBloomPass(new THREE.Vector2(size.x, size.y), BLOOM, 0.22, 1.15);
    this.composer.addPass(this.bloom);
    this.final = new ShaderPass(FinalShader);
    this.composer.addPass(this.final);
    this.composer.addPass(new OutputPass());

    this.resize();
    window.addEventListener("resize", () => this.resize());
    window.addEventListener("orientationchange", () => this.resize());
  }

  // ------------------------------------------------------------ construction
  _buildBackdrop() {
    const a = this.assets, g = this.backdrop = new THREE.Group();
    const m4 = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
    const panels = [];
    for (let i = -7; i <= 7; i++) for (let j = -5; j <= 5; j++) panels.push(m4(i * 4, j * 4, -3.1));
    this.bgMats = [];
    g.add(a.instanced("bg_panel", panels, { shadow: false, materialOverride: (m) => { const c = m.clone(); c.envMapIntensity = 0.15; this.bgMats.push(c); return c; } }));
    // The gravity gyroscope: three nested rings that swing to the new "down".
    this.gyro = ["bg_ring_a", "bg_ring_b", "bg_ring_c"].map((n, i) => {
      const ring = a.make(n, { shadow: false });
      ring.position.set(0, 0, -2.5 + i * 0.22);
      g.add(ring);
      return ring;
    });
    const pipes = [];
    for (const [x, y] of [[-10, 6.2], [-6, 6.2], [8, -5.6], [12, -5.6], [-12, -3.2], [10, 3.4], [14, 3.4]]) pipes.push(m4(x, y, -2.75));
    g.add(a.instanced("bg_pipe", pipes, { shadow: false }));
    const girders = [m4(-9, 0.6, -2.8), m4(9, -1.4, -2.8), m4(0, 7.4, -2.8), m4(0, -7.4, -2.8)];
    g.add(a.instanced("bg_girder", girders, { shadow: true }));
    this.scene.add(g);
  }

  _buildPlayer() {
    const a = this.assets;
    this.player = new THREE.Group();
    this.playerTilt = new THREE.Group();
    this.playerBody = a.make("player_body", { cloneMaterials: true });
    this.antenna = a.make("player_antenna");
    this.eyeL = a.make("player_eye_l"); this.eyeR = a.make("player_eye_r"); this.mouth = a.make("player_mouth");
    this.face = new THREE.Group(); this.face.add(this.eyeL, this.eyeR, this.mouth);
    this.playerTilt.add(this.playerBody, this.antenna, this.face);
    this.player.add(this.playerTilt);
    this.shellMat = this.playerBody.children.find(c => c.material.name === "player_shell").material;
    this.scene.add(this.player);
  }

  _solidAt(x, y) {
    const lvl = this.view && this.view.level;
    if (!lvl) return false;
    const gx = Math.floor(x + COLS / 2), gy = Math.floor(ROWS / 2 - y);
    return isSolid(lvl.getTile(gx, gy));
  }

  _setLevel(game) {
    if (this.view) this.view.dispose();
    this.view = new LevelView(this.assets, game.level, game.def);
    this.viewDef = game.def;
    this.scene.add(this.view.group);
    const pal = this.pal = this.view.pal;
    this.scene.background.set(pal.bg);
    this.scene.fog.color.set(pal.bg);
    this.fillA.color.set(pal.a); this.fillB.color.set(pal.b);
    this.key.color.set(pal.key);
    for (const m of this.bgMats) m.color.set(pal.wall).multiplyScalar(0.3);
    this.resize();
    const k = this.key.shadow.camera, bb = this.view.bounds;
    this.key.position.set(bb.cx - 9, bb.cy + 13, 17); this.key.target.position.set(bb.cx, bb.cy, 0);
    k.left = -bb.w / 2 - 6; k.right = bb.w / 2 + 6; k.top = bb.h / 2 + 6; k.bottom = -bb.h / 2 - 6;
    k.updateProjectionMatrix();
    this.particles.clear(); this.debris.clear(); this.rings.clear();
    // seed the air with dust so the room never starts empty
    for (let i = 0; i < 90; i++) this._mote(true);
  }

  _syncObjects(game) {
    for (const o of this.objs) o.mesh.removeFromParent();
    this.objs = game.dynObjs.map((o) => {
      const name = o.kind === "sphere" ? "sphere" : (o.props.weight > 1 ? "crate_heavy" : "crate");
      const mesh = this.assets.make(name);
      this.dynGroup.add(mesh);
      return { o, mesh, speed: 0, spin: 0, wob: 0 };
    });
  }

  resize() {
    if (!this.renderer) return;
    const w = Math.max(1, this.canvas.clientWidth), h = Math.max(1, this.canvas.clientHeight);
    const changed = this.w !== w || this.h !== h;
    this.w = w; this.h = h;
    this.pixelRatio = Math.min(this.pixelRatio, this._maxPixelRatio());
    if (changed) { this._slowFrames = 0; this._fastFrames = 0; this._qualityCooldown = 1; }
    if (changed || this.bufferRatio !== this.pixelRatio) {
      this.renderer.setDrawingBufferSize(w, h, this.pixelRatio);
      this.bufferRatio = this.pixelRatio;
      // Composer uses physical pixels at ratio 1: resize its targets just once.
      const bw = Math.floor(w * this.pixelRatio), bh = Math.floor(h * this.pixelRatio);
      if (this.bufferWidth !== bw || this.bufferHeight !== bh) {
        this.composer.setSize(bw, bh);
        this.bufferWidth = bw; this.bufferHeight = bh;
      }
    }
    this.camera.aspect = w / h;
    // Pull the camera back until the open part of the room (plus a border
    // of plating) fits. Small rooms get a closer, more dramatic view.
    const t = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const b = this.view ? this.view.bounds : { cx: 0, cy: 0, w: COLS, h: ROWS };
    const fit = (w, h) => {
      const fw = Math.max(w + 3.2, 16), fh = Math.max(h + 3.2 + 1.6, 9);   // extra headroom for the HUD
      return Math.max(fh / 2 / t, fw / 2 / (t * this.camera.aspect)) + FRONT;
    };
    this.camDist = fit(b.w, b.h);
    this.camDistSide = fit(b.h, b.w);     // the same room turned a quarter of the way round
    this.camCenter.set(b.cx, b.cy + 0.5, 0);
    this.scene.fog.near = this.camDist + 0.5; this.scene.fog.far = this.camDist + 16;
    this.camera.updateProjectionMatrix();
    if (this.particles) this.particles.material.uniforms.uScale.value = h * this.pixelRatio / (2 * t);
    this.final.uniforms.uAspect.value = w / h;
    if (this.ui) this.ui.resize(w, h);
  }

  _maxPixelRatio() {
    const pixels = Math.max(1, this.canvas.clientWidth * this.canvas.clientHeight);
    const budget = this.lowPower ? 700000 : 1600000;
    return Math.min(window.devicePixelRatio || 1, this.lowPower ? 1.5 : 2, Math.sqrt(budget / pixels));
  }

  // Sustained slow frames reduce resolution. Recovery needs ten stable seconds.
  _adaptQuality(dt) {
    this._qualityCooldown = Math.max(0, this._qualityCooldown - dt);
    if (dt > 1 / 50) {
      this._slowFrames += Math.min(4, dt * 60);
      this._fastFrames = 0;
    } else if (dt < 1 / 58) {
      this._fastFrames++;
      this._slowFrames = Math.max(0, this._slowFrames - 1);
    }
    if (this._qualityCooldown > 0) return;
    const top = this._maxPixelRatio(), floor = Math.min(0.65, top * 0.65);
    if (this._slowFrames > 30 && this.pixelRatio > floor + 0.01) {
      this.pixelRatio = Math.max(floor, this.pixelRatio * 0.85);
      this._slowFrames = 0; this._fastFrames = 0; this._qualityCooldown = 2;
      this.resize();
    } else if (this._fastFrames > 600 && this.pixelRatio < top - 0.01) {
      this.pixelRatio = Math.min(top, this.pixelRatio + 0.1);
      this._fastFrames = 0; this._qualityCooldown = 5;
      this.resize();
    }
  }

  // ------------------------------------------------------------ helpers
  shake(amount) { this.trauma = Math.min(1, this.trauma + amount); }

  ripple(x, y, strength = 1) {
    _v.set(x, y, 0).project(this.camera);
    const r = this.ripples[this.rippleCursor]; this.rippleCursor = (this.rippleCursor + 1) % MAX_RIPPLES;
    r.x = _v.x * 0.5 + 0.5; r.y = _v.y * 0.5 + 0.5; r.age = 0; r.strength = strength;
  }

  _mote(anywhere) {
    const p = this.pal || PALETTES[1];
    this.particles.spawn(rand(-COLS / 2, COLS / 2), rand(-ROWS / 2, ROWS / 2), rand(-1.6, 1.4),
      rand(-0.15, 0.15), rand(-0.15, 0.15), 0, anywhere ? rand(2, 9) : rand(6, 10),
      Math.random() < 0.5 ? p.a : p.b, rand(0.05, 0.13), { kind: 2, drag: 0.4, grav: 0.012 });
  }

  // ------------------------------------------------------------ events
  _handle(e, game) {
    const P = this.particles, x = e.x !== undefined ? wx(e.x) : 0, y = e.y !== undefined ? wy(e.y) : 0;
    switch (e.type) {
      case "load": {
        if (this.viewDef !== game.def || this.view.level !== game.level && !e.restart) this._setLevel(game);
        else this.view.level = game.level;
        this._syncObjects(game);
        this.particles.clear(); this.rings.clear(); this.debris.clear();
        const p = game.player, px = wx(p.x + p.w / 2), py = wy(p.y + p.h / 2);
        this.trail.reset(px, py);
        this.spawnT = 0; this.winT = 0; this.dead = false;
        this.player.visible = true;
        this.gravityAngleTarget = 0;
        // a new room starts the right way up; a retry or an undo swings back into place
        if (!e.restart) { this.spin = this.spinTarget = this.spinVel = 0; }
        P.gravity.set(0, -1); this.debris.gravity.set(0, -1);
        this.rings.spawn(px, py, 0.3, 1.5, 0.5, CYAN, { thick: 0.2 });
        P.burst(px, py, 0, 22, 4, 0.5, [CYAN, WHITE], 0.14);
        if (this.view.exit) this.view.exit.burst = 0;
        break;
      }
      case "flip": {
        const dx = e.to.x, dy = -e.to.y;
        P.gravity.set(dx, dy); this.debris.gravity.set(dx, dy);
        this.gravityAngleTarget = Math.atan2(dx, -dy);
        this.rings.spawn(x, y, 0.35, 2.6, 0.45, CYAN, { thick: 0.16 });
        this.rings.spawn(x, y, 0.3, 1.5, 0.3, MAGENTA, { thick: 0.3, square: true });
        P.burst(x, y, 0.2, 30, 7, 0.5, [CYAN, MAGENTA, WHITE], 0.15);
        // loose dust across the room lurches toward the new "down"
        for (let i = 0; i < 40; i++) {
          P.spawn(x + rand(-7, 7), y + rand(-5, 5), rand(-1, 1), dx * rand(2, 9), dy * rand(2, 9), 0,
            rand(0.3, 0.7), Math.random() < 0.5 ? this.pal.a : this.pal.b, rand(0.05, 0.1), { drag: 0.8, grav: 0.5 });
        }
        this.ripple(x, y, 1);
        this.aberration = Math.max(this.aberration, 0.75);
        // the screen warp is in screen space: turn the pull by however far the room has turned
        const cs = Math.cos(this.spin), sn = Math.sin(this.spin);
        this.warp.set(dx * cs + dy * sn, dy * cs - dx * sn, 1);
        this.rollVel += (dx !== 0 ? -dx : (dy > 0 ? 1 : -1) * (Math.random() < 0.5 ? 1 : -1)) * 0.5;
        this.punch = 1;
        break;
      }
      case "land": {
        const k = Math.min(1, (e.speed - 380) / 420);
        const nx = -e.g.x, ny = e.g.y;                      // surface normal in world space
        const fx = x - nx * 0.34, fy = y - ny * 0.34;
        for (let i = 0; i < 6 + k * 12; i++) {
          const s = (Math.random() < 0.5 ? -1 : 1) * rand(1.5, 5);
          P.spawn(fx, fy, rand(-0.3, 0.3), -ny * s + nx * rand(0, 1.5), nx * s + ny * rand(0, 1.5), rand(-1, 1), rand(0.3, 0.6),
            0x9fb4d8, rand(0.25, 0.5), { kind: 1, drag: 3.5 });
        }
        P.cone(fx, fy, 0, nx, ny, 2.6, 6 + k * 10, 5, 0.3, [CYAN, WHITE], 0.1);
        this.rings.spawn(fx, fy, 0.2, 1.1 + k, 0.3, this.pal.rim, { thick: 0.1, rotX: ny !== 0 ? 1.1 : 0, rotY: nx !== 0 ? 1.1 : 0 });
        this.shake(0.12 + k * 0.3);
        break;
      }
      case "bounce": {
        P.burst(x, y, 0, 24, 8, 0.45, [GREEN, WHITE], 0.14);
        this.rings.spawn(x, y, 0.2, 2.2, 0.4, GREEN, { thick: 0.2 });
        this.ripple(x, y, 0.5);
        this.shake(0.2);
        const b = this.view.bounces.reduce((best, c) => (!best || Math.hypot(c.x - x, c.y - y) < Math.hypot(best.x - x, best.y - y)) ? c : best, null);
        if (b) b.kick = 1;
        break;
      }
      case "objBounce": this.rings.spawn(x, y, 0.2, 1.6, 0.35, GREEN); break;
      case "shard": {
        P.burst(x, y, 0.2, 60, 8, 0.7, [GOLD, WHITE, 0xfff0b0], 0.14);
        this.rings.spawn(x, y, 0.3, 3.2, 0.5, GOLD, { thick: 0.09 });
        this.rings.spawn(x, y, 0.3, 1.6, 0.3, WHITE, { thick: 0.16 });
        this.ripple(x, y, 0.6);
        this.aberration = Math.max(this.aberration, 0.35);
        break;
      }
      case "glass": {
        const gx = e.gx + 0.5 - COLS / 2, gy = ROWS / 2 - e.gy - 0.5;
        const vx = e.vx * U, vy = -e.vy * U;
        for (let i = 0; i < 22; i++) {
          this.debris.spawn(gx + rand(-0.1, 0.1), gy + rand(-0.45, 0.45), rand(-0.4, 0.4),
            vx * rand(0.15, 0.7) + rand(-3, 3), vy * rand(0.15, 0.7) + rand(-3, 3), rand(-4, 4), rand(0.7, 1.5),
            Math.random() < 0.3 ? 0xffffff : 0x9aeeff, rand(0.07, 0.2), { flat: true, grav: 0.8 });
        }
        P.burst(gx, gy, 0, 46, 9, 0.5, [0xbff4ff, WHITE, CYAN], 0.13);
        this.rings.spawn(gx, gy, 0.3, 2.2, 0.35, 0xbff4ff, { thick: 0.1, rotY: 1.2 });
        this.ripple(gx, gy, 0.7);
        this.aberration = Math.max(this.aberration, 0.5);
        this.shake(0.35);
        break;
      }
      case "die": {
        this.dead = true;
        this.player.visible = false;
        const vx = e.vx * U * 0.25, vy = -e.vy * U * 0.25;
        for (let i = 0; i < 18; i++) {
          const a = rand(Math.PI * 2), s = rand(4, 13);
          this.debris.spawn(x + rand(-0.2, 0.2), y + rand(-0.2, 0.2), rand(-0.2, 0.2), Math.cos(a) * s + vx, Math.sin(a) * s + vy, rand(-5, 5),
            rand(0.8, 1.4), i % 5 === 0 ? 0x10202c : (i % 3 === 0 ? 0x5cf2ff : 0xc8f7ff), rand(0.1, 0.22));
        }
        const hot = e.cause === "laser" ? [0xff3d6e, 0xffb0a0, WHITE] : [RED, 0xff9a7a, WHITE];
        P.burst(x, y, 0, 70, 12, 0.7, hot, 0.17);
        P.burst(x, y, 0, 14, 3, 0.9, 0x8090a8, 0.6, { kind: 1, drag: 2 });
        this.rings.spawn(x, y, 0.4, 4.5, 0.55, RED, { thick: 0.22 });
        this.rings.spawn(x, y, 0.4, 2.4, 0.35, WHITE, { thick: 0.3 });
        this.ripple(x, y, 1.6);
        this.flash.set(1, 0.8, 0.8, 0.28);
        this.danger = 1; this.aberration = 1;
        this.shake(0.75);
        break;
      }
      case "win": {
        const ex = this.view.exit ? this.view.exit.x : x, ey = this.view.exit ? this.view.exit.y : y;
        if (this.view.exit) this.view.exit.burst = 1;
        P.burst(ex, ey, 0.3, 80, 11, 0.9, [GOLD, WHITE, 0xffe9a8], 0.17);
        for (let i = 0; i < 3; i++) this.rings.spawn(ex, ey, 0.4 + i * 0.05, 3 + i * 2.2, 0.5 + i * 0.22, i === 1 ? WHITE : GOLD, { thick: 0.16 });
        const n = this.lowPower ? 50 : 100;
        for (let i = 0; i < n; i++) {
          const a = rand(Math.PI * 2), s = rand(5, 16);
          this.debris.spawn(ex, ey, rand(-0.3, 0.3), Math.cos(a) * s, Math.sin(a) * s + 3, rand(-6, 6), rand(1.4, 2.8),
            CONFETTI[i % CONFETTI.length], rand(0.14, 0.24), { flat: true, grav: 0.3, bounce: 0.3 });
        }
        this.ripple(ex, ey, 1.2);
        this.flash.set(1, 0.93, 0.7, 0.2);
        this.aberration = Math.max(this.aberration, 0.6);
        this.shake(0.25);
        break;
      }
      // Circuit changes use restrained guidance outlines, with no particle burst or shake.
      case "plate": case "door": break;
      case "laserOn": case "laserOff": {
        const lv = this.view.lasers.find(l => l.def === e.laser || (l.def.x1 === e.laser.x1 && l.def.y1 === e.laser.y1 && l.def.x2 === e.laser.x2 && l.def.y2 === e.laser.y2));
        if (!lv) break;
        if (e.type === "laserOn") {
          P.cone(lv.x1, lv.y1, 0, lv.cos, lv.sin, 1.6, 16, 9, 0.3, [0xff3d6e, 0xffb0a0, WHITE], 0.12);
          this.rings.spawn(lv.x1 + lv.cos * 0.4, lv.y1 + lv.sin * 0.4, 0.4, 1.3, 0.25, 0xff3d6e, { thick: 0.25 });
        } else {
          for (let i = 0; i < 14; i++) {
            const t = Math.random() * lv.len;
            P.spawn(lv.x1 + lv.cos * t, lv.y1 + lv.sin * t, 0, rand(-1, 1), rand(-1, 1), rand(-1, 1), rand(0.25, 0.6), 0xff7a90, rand(0.06, 0.12), { drag: 1.5 });
          }
        }
        break;
      }
    }
  }

  // ------------------------------------------------------------ per-frame
  frame(game, alpha, dtReal, draw = true) {
    if (draw && this.renderer) this.renderer.info.reset();
    if (!this.ready || !game.level) {
      // still loading: only the interface has anything to show
      if (this.glReady && draw) { if (this.ui) this.ui.update(Math.min(dtReal, 0.05)); this.composer.render(dtReal); }
      return;
    }
    const dtR = Math.min(dtReal, 0.05);
    if (draw) this._adaptQuality(dtReal);
    const menu = game.state === "menu";
    const slow = game.slow && !menu;
    const dt = dtR * (slow ? 0.4 : 1);
    this.time += dt;

    // (re)build if the sim swapped levels without us seeing the event
    if (!this.view || this.viewDef !== game.def) { this._setLevel(game); this._syncObjects(game); }
    for (const e of game.fx) { this._handle(e, game); if (this.onFx) this.onFx(e); }
    game.fx.length = 0;

    this.guidance.update(game, dtR);
    if (this.ui) this.ui.preview = game.previewDir ? this.guidance.prediction : null;
    const view = this.view, P = this.particles, p = game.player;

    // --- the turning room: roll towards the wall that is now the floor, the short way round
    const turning = this.rotateView && !menu;
    let dSpin = (turning ? spinFor(p.gravity) : 0) - this.spinTarget;
    dSpin -= Math.round(dSpin / TAU) * TAU;
    this.spinTarget += dSpin;
    if (Math.abs(this.spinTarget) > TAU) { const k = Math.trunc(this.spinTarget / TAU) * TAU; this.spinTarget -= k; this.spin -= k; }
    // a critically damped spring, solved exactly so the turn takes the same time at any frame rate
    const off = this.spin - this.spinTarget, ease = Math.exp(-SPIN_RATE * dtR), step = (this.spinVel + SPIN_RATE * off) * dtR;
    this.spinVel = (this.spinVel - SPIN_RATE * step) * ease;
    this.spin = this.spinTarget + (off + step) * ease;
    if (Math.abs(this.spinTarget - this.spin) < 1e-4 && Math.abs(this.spinVel) < 1e-3) { this.spin = this.spinTarget; this.spinVel = 0; }
    for (const u of view.timeUniforms) u.value = this.time;

    // --- player
    const lerpA = game.state === "play" && !game.paused ? alpha : 1;
    const ppx = p.px + (p.x - p.px) * lerpA, ppy = p.py + (p.y - p.py) * lerpA;
    const px = wx(ppx + p.w / 2), py = wy(ppy + p.h / 2);
    const vx = p.vx * U, vy = -p.vy * U, speed = Math.hypot(vx, vy);
    this.spawnT = Math.min(1, this.spawnT + dtR * 3.2);
    const rotZ = THREE.MathUtils.degToRad(p.visualRot);
    this.player.position.set(px, py, 0);
    // In the turning room the cube keeps its feet towards the bottom of the screen and the room swings round it.
    this.player.rotation.z = this.rotateView ? THREE.MathUtils.degToRad(p.visualRotTarget) + this.spin - this.spinTarget : rotZ;
    // local frame: +x right, +y "up" relative to the player's feet
    const c = Math.cos(-rotZ), s = Math.sin(-rotZ);
    const lvx = vx * c - vy * s, lvy = vx * s + vy * c;
    this.playerTilt.rotation.y = damp(this.playerTilt.rotation.y, THREE.MathUtils.clamp(lvx * 0.05, -0.55, 0.55), 10, dtR);
    this.playerTilt.rotation.x = damp(this.playerTilt.rotation.x, THREE.MathUtils.clamp(lvy * 0.025, -0.3, 0.3), 10, dtR);
    // squash & stretch: impact squash from the sim, stretch from speed
    let sx = 1, sy = 1;
    if (p.squashT > 0) {
      const k = Math.sin((p.squashT / 0.13) * Math.PI) * 0.32;
      const along = (p.squashAxis === "y") === (Math.abs(Math.cos(rotZ)) > 0.5);
      if (along) { sy -= k; sx += k * 0.6; } else { sx -= k; sy += k * 0.6; }
    } else if (!p.grounded) {
      const st = Math.min(0.2, speed * 0.008);
      if (Math.abs(lvy) > Math.abs(lvx)) { sy += st; sx -= st * 0.5; } else { sx += st; sy -= st * 0.5; }
    }
    const pop = this.spawnT < 1 ? 1 + Math.sin(this.spawnT * Math.PI) * 0.35 : 1;
    let scale = (0.2 + 0.8 * this.spawnT) * pop;
    if (game.state === "win" && view.exit) {
      // spiral into the portal
      this.winT = Math.min(1, this.winT + dtR * 2.2);
      const k = this.winT * this.winT;
      this.player.position.set(px + (view.exit.x - px) * k, py + (view.exit.y - py) * k, 0);
      this.player.rotation.z = rotZ + k * 9;
      scale *= Math.max(0, 1 - k);
    }
    this.playerTilt.scale.set(sx * scale, sy * scale, scale);
    // face: eyes lead the motion, and blink
    this.look.x = damp(this.look.x, THREE.MathUtils.clamp(lvx * 0.02, -1, 1), 12, dtR);
    this.look.y = damp(this.look.y, THREE.MathUtils.clamp(lvy * 0.02, -1, 1), 12, dtR);
    this.face.position.set(this.look.x * 0.07, this.look.y * 0.05, 0);
    this.blinkT -= dtR;
    const blink = this.blinkT < 0.1 ? Math.max(0.1, Math.abs(this.blinkT - 0.05) / 0.05) : 1;
    if (this.blinkT < 0) this.blinkT = rand(1.6, 4.5);
    const wide = 1 + Math.min(0.5, speed * 0.02);
    this.eyeL.scale.set(1, blink * wide, 1); this.eyeR.scale.set(1, blink * wide, 1);
    this.shellMat.emissiveIntensity = 0.22 + p.flipFlash * 5;
    this.antenna.position.x = -this.look.x * 0.03;
    this.playerLight.position.set(px, py, 1.1);
    this.playerLight.intensity = (this.dead ? 0 : 3 + p.flipFlash * 30) * this.spawnT;

    // motion ribbon + exhaust
    const fast = THREE.MathUtils.clamp((speed - 5) / 14, 0, 1);
    this.trail.material.uniforms.uAlpha.value = damp(this.trail.material.uniforms.uAlpha.value, this.dead || menu ? 0 : 0.85, 8, dtR);
    this.trail.push(this.player.position.x, this.player.position.y, this.dead ? 0 : 0.35 + fast * 0.65);
    if (!this.dead && !menu && fast > 0.3 && Math.random() < dt * 90 * fast) {
      P.spawn(px + rand(-0.25, 0.25), py + rand(-0.25, 0.25), rand(-0.25, 0.25), -vx * 0.1, -vy * 0.1, 0, rand(0.2, 0.45),
        Math.random() < 0.6 ? CYAN : MAGENTA, rand(0.05, 0.1), { drag: 2 });
    }

    // --- crates / spheres
    for (const it of this.objs) {
      const o = it.o;
      const ox = o.px + (o.x - o.px) * lerpA, oy = o.py + (o.y - o.py) * lerpA;
      const X = wx(ox + o.w / 2), Y = wy(oy + o.h / 2);
      const sp = Math.hypot(o.vx, o.vy) * U;
      if (it.speed > 6 && sp < 1.5) {                           // came to a stop: thud
        const k = Math.min(1, it.speed / 22) * (o.props.weight > 1 ? 1.6 : 1);
        const gx = o.gravity.x, gy = -o.gravity.y;
        for (let i = 0; i < 10 * k + 4; i++) {
          const sgn = Math.random() < 0.5 ? -1 : 1;
          P.spawn(X + gx * 0.5, Y + gy * 0.5, rand(-0.4, 0.4), -gy * sgn * rand(1, 4), gx * sgn * rand(1, 4), rand(-1, 1), rand(0.35, 0.7),
            0xa8b4c8, rand(0.3, 0.55), { kind: 1, drag: 3 });
        }
        this.shake(0.1 * k);
        it.wob = 1;
        if (this.onFx) this.onFx({ type: "thud", k });
      }
      it.speed = sp;
      it.wob = Math.max(0, it.wob - dtR * 5);
      const w = Math.sin(it.wob * 18) * it.wob * 0.06;
      it.mesh.position.set(X, Y, 0);
      if (o.kind === "sphere") {
        it.spin -= o.vx * U * dt * 2.1;
        it.mesh.rotation.set(0, 0, it.spin);
      } else {
        it.mesh.rotation.set(0, 0, w);
        it.mesh.scale.set(1 + w, 1 - w, 1);
      }
    }

    // --- lasers
    for (const lv of view.lasers) {
      const l = game.lasers.find(g => g.x1 === lv.def.x1 && g.y1 === lv.def.y1 && g.x2 === lv.def.x2 && g.y2 === lv.def.y2);
      if (!l) continue;
      const eff = l.active ? game._effectiveLaserEnd(l) : null;
      const len = eff ? Math.max(0.05, lv.len * eff.t) : lv.len;
      lv.power = damp(lv.power, l.active ? 1 : 0, l.active ? 40 : 14, dt);
      lv.mat.uniforms.uPower.value = lv.power;
      lv.mat.uniforms.uWarn.value = l.warn ? l.warnT : 0;
      lv.mat.uniforms.uLen.value = len;
      lv.beam.position.set(lv.x1 + lv.cos * len / 2, lv.y1 + lv.sin * len / 2, 0);
      lv.beam.scale.set(len, 0.6, 0.6);
      const ex = lv.x1 + lv.cos * len, ey = lv.y1 + lv.sin * len;
      const flick = 0.85 + 0.15 * Math.sin(this.time * 50);
      lv.lightA.intensity = (lv.power * 5 + (l.warn ? l.warnT * 2.5 : 0)) * flick;
      lv.lightB.intensity = lv.power * 7 * flick;
      lv.lightB.position.set(ex - lv.cos * 0.4, ey - lv.sin * 0.4, 0.5);
      if (l.active && Math.random() < dt * 70) {
        // molten spray where the beam lands (on the far emitter or a crate)
        P.cone(ex, ey, 0, -lv.cos, -lv.sin, 2.4, 1, 7, 0.35, eff && eff.blocked ? [0xffc070, WHITE, 0xff3d6e] : [0xff3d6e, 0xffb0a0], 0.1, { grav: 0.25 });
        if (Math.random() < 0.35) P.cone(lv.x1, lv.y1, 0, lv.cos, lv.sin, 2.2, 1, 4, 0.25, 0xff7a90, 0.08);
      } else if (l.warn && Math.random() < dt * 40 * l.warnT) {
        // charge-up: sparks get sucked into the emitter
        const a = rand(Math.PI * 2), r = rand(0.5, 1.1);
        P.spawn(lv.x1 + Math.cos(a) * r, lv.y1 + Math.sin(a) * r, 0, -Math.cos(a) * r * 3.5, -Math.sin(a) * r * 3.5, 0, 0.28, 0xff7a90, 0.09, { drag: 0 });
      }
    }

    // --- mechanisms
    for (const pl of view.plates) {
      const on = game._activePlates.has(pl.i);
      pl.press = damp(pl.press, on ? 1 : 0, 18, dt);
      pl.button.position.y = pl.y - pl.press * 0.05;
      pl.glow.emissive.setHex(on ? (game.doorAnimTarget ? 0x7cebde : 0xffd16d) : 0x925a8c);
      pl.glow.emissiveIntensity = 1.4 + pl.press * 1.1;
    }
    const da = game.doorAnim;
    for (const d of view.doors) {
      const k = 1 - da * 0.94;
      if (d.horiz) { d.mesh.scale.set(1, 1, 1); d.mesh.scale.y = k; d.mesh.position.x = d.x - (1 - k) * 0.5; }
      else { d.mesh.scale.set(1, k, 1); d.mesh.position.y = d.y + (1 - k) * 0.5; }
      d.mesh.position.z = -da * 0.2;
      for (const g of d.glow) g.emissiveIntensity = 2 - da * 1.2;
    }
    for (const sh of view.shards) {
      sh.group.visible = game.level.grid[sh.i] === T.SHARD;
      if (!sh.group.visible) continue;
      const t = this.time + sh.phase;
      sh.group.position.y = sh.y + Math.sin(t * 2.2) * 0.07;
      sh.gem.rotation.set(0.25, t * 1.8, 0.2);
      sh.ring.rotation.set(Math.sin(t * 0.9) * 0.9, t * 1.1, 0);
      if (Math.random() < dt * 5) P.spawn(sh.x + rand(-0.3, 0.3), sh.y + rand(-0.3, 0.3), 0.2, rand(-0.3, 0.3), rand(0.2, 0.8), 0, rand(0.4, 0.8), GOLD, rand(0.05, 0.1), { kind: 0, drag: 1.5 });
    }
    for (const g of view.glass) {
      const there = game.level.grid[g.i] === T.GLASS;
      g.pane.visible = there; g.frame.visible = true;
    }
    for (const b of view.bounces) {
      b.kick = Math.max(0, b.kick - dt * 4);
      b.pad.position.y = b.y + Math.sin(b.kick * Math.PI) * 0.22 + Math.sin(this.time * 5) * 0.012;
    }
    for (const z of view.zones) {
      const dx = z.dir.x, dy = -z.dir.y;
      for (const a of z.arrows) {
        const t = (this.time * 0.22 + a.phase) % 1;
        const along = (t - 0.5) * z.along, fade = Math.sin(t * Math.PI);
        a.mesh.position.set(z.cx + dx * along + (-dy) * a.lane * z.across, z.cy + dy * along + dx * a.lane * z.across, 0);
        a.mesh.scale.setScalar(Math.min(0.8, z.across * 0.42) * (0.4 + 0.6 * fade));
        a.mesh.visible = fade > 0.05;
      }
      if (Math.random() < dt * 5 * z.w * z.h / 10) {
        P.spawn(z.cx + rand(-z.w / 2, z.w / 2), z.cy + rand(-z.h / 2, z.h / 2), rand(-0.5, 0.5), dx * rand(2, 4.5), dy * rand(2, 4.5), 0,
          rand(0.5, 1.1), Math.random() < 0.7 ? 0xff90ec : WHITE, rand(0.05, 0.11), { drag: 0.2 });
      }
      // the field hums brighter while the player is inside it
      const inside = p.effGravity !== p.gravity && Math.abs(px - z.cx) < z.w / 2 && Math.abs(py - z.cy) < z.h / 2;
      z.mat.uniforms.uAlpha.value = damp(z.mat.uniforms.uAlpha.value, inside ? 1.9 : 1, 8, dt);
    }
    if (view.exit) {
      const ex = view.exit;
      ex.burst = Math.max(0, ex.burst - dtR * 0.9);
      const near = Math.max(0, 1 - Math.hypot(px - ex.x, py - ex.y) / 6);
      ex.ringA.rotation.set(this.time * 1.3, this.time * 0.9, 0);
      ex.ringB.rotation.set(this.time * -1.7, 0, this.time * 1.1);
      ex.group.scale.setScalar(1 + Math.sin(this.time * 3) * 0.03 + ex.burst * 0.5);
      ex.mat.uniforms.uPower.value = 1 + near * 0.8 + ex.burst * 3;
      ex.light.intensity = 4 + near * 5 + ex.burst * 40;
      if (Math.random() < dt * (10 + near * 22)) {
        const a = rand(Math.PI * 2), r = rand(0.5, 1.2);
        P.spawn(ex.x + Math.cos(a) * r, ex.y + Math.sin(a) * r, rand(-0.3, 0.3), -Math.cos(a) * r * 1.6 - Math.sin(a) * 1.5, -Math.sin(a) * r * 1.6 + Math.cos(a) * 1.5, 0,
          0.6, Math.random() < 0.7 ? GOLD : WHITE, rand(0.06, 0.12), { drag: 0 });
      }
    }
    if (view.ice.length && Math.random() < dt * 5) {
      const c2 = view.ice[(Math.random() * view.ice.length) | 0];
      P.spawn(c2.x + rand(-0.5, 0.5), c2.y + rand(-0.5, 0.5), FRONT + 0.05, 0, 0, 0, rand(0.3, 0.7), WHITE, rand(0.1, 0.2), { drag: 0 });
    }
    if (Math.random() < dt * 14) this._mote(false);

    // --- backdrop: the gyroscope swings to the new gravity
    let dAng = this.gravityAngleTarget - this.gravityAngle;
    while (dAng > Math.PI) dAng -= Math.PI * 2;
    while (dAng < -Math.PI) dAng += Math.PI * 2;
    this.gravityAngle += dAng * (1 - Math.exp(-7 * dt));
    this.gyro[0].rotation.z = this.gravityAngle + this.time * 0.05;
    this.gyro[1].rotation.z = -this.gravityAngle * 2 - this.time * 0.08;
    this.gyro[2].rotation.z = this.gravityAngle * 3 + this.time * 0.13;

    P.update(dt, this.time);
    this.debris.update(dt);
    this.rings.update(dt);

    // --- camera
    this.menuBlend = damp(this.menuBlend, menu ? 1 : 0, 4, dtR);
    this.rollVel += -this.roll * 130 * dtR; this.rollVel *= Math.exp(-11 * dtR); this.roll += this.rollVel * dtR;
    this.trauma = Math.max(0, this.trauma - dtR * 1.7);
    this.punch = Math.max(0, this.punch - dtR * 5);
    const sh = this.trauma * this.trauma, t = this.time * 38;
    const g = p.gravity, lean = 0.55;
    const mb = this.menuBlend, orbit = Math.sin(this.time * 0.25) * 0.22 * mb;
    // A room on its side needs a different distance to fit; the HUD's headroom stays at the top of the screen.
    const sinS = Math.sin(this.spin), cosS = Math.cos(this.spin), bounds = view.bounds;
    const fitDist = this.camDist + (this.camDistSide - this.camDist) * sinS * sinS;
    this.scene.fog.near = fitDist + 0.5; this.scene.fog.far = fitDist + 16;
    const dist = fitDist * (1 - mb * 0.22 - this.punch * 0.012);
    const cc = this.camCenter.set(bounds.cx - sinS * 0.5, bounds.cy + cosS * 0.5, 0), rx = px - cc.x, ry = py - cc.y;
    const tx = cc.x + rx * (0.07 + mb * 0.6) - g.x * lean * (1 - mb) + Math.sin(orbit) * dist;
    const ty = cc.y + ry * (0.07 + mb * 0.6) + g.y * lean * (1 - mb) + mb * 1.2;
    this.camPos.x = damp(this.camPos.x, tx, 5, dtR);
    this.camPos.y = damp(this.camPos.y, ty, 5, dtR);
    this.camPos.z = damp(this.camPos.z, Math.cos(orbit) * dist, 5, dtR);
    this.camLook.x = damp(this.camLook.x, cc.x + rx * (0.03 + mb * 0.55), 5, dtR);
    this.camLook.y = damp(this.camLook.y, cc.y + ry * (0.03 + mb * 0.55), 5, dtR);
    this.camera.position.set(
      this.camPos.x + (Math.sin(t * 1.1) + Math.sin(t * 2.3)) * sh * 0.22,
      this.camPos.y + (Math.cos(t * 1.3) + Math.sin(t * 1.9)) * sh * 0.22,
      this.camPos.z);
    this.camera.lookAt(this.camLook.x, this.camLook.y, 0);
    this.camera.rotateZ(this.spin + this.roll * 0.05 + Math.sin(t * 0.9) * sh * 0.02);
    // The lab behind the room does not turn with it (it pivots about the point the camera
    // looks at, cancelling the roll), so what you see is the room swinging round, not the screen.
    const lx = this.camLook.x, ly = this.camLook.y;
    this.backdrop.rotation.z = this.spin;
    this.backdrop.position.set(lx - (lx * cosS - ly * sinS), ly - (lx * sinS + ly * cosS), 0);
    // Tell the interface where the room's walls are on screen, so it can name them.
    if (this.ui) {
      const R = this.room, hw = bounds.w / 2 + 0.5, hh = bounds.h / 2 + 0.5, g0 = p.gravity;
      this.camera.updateMatrixWorld();
      R.marks[0].copy(_v.set(bounds.cx, bounds.cy - hh, FRONT).project(this.camera));
      R.marks[1].copy(_v.set(bounds.cx - hw, bounds.cy, FRONT).project(this.camera));
      R.marks[2].copy(_v.set(bounds.cx, bounds.cy + hh, FRONT).project(this.camera));
      R.marks[3].copy(_v.set(bounds.cx + hw, bounds.cy, FRONT).project(this.camera));
      R.on = turning;
      R.turned = Math.abs(Math.sin(this.spinTarget / 2)) > 0.01;
      R.floor = g0.y > 0 ? 0 : g0.x < 0 ? 1 : g0.y < 0 ? 2 : 3;
      this.ui.room = R;
    }

    // --- screen FX
    const u = this.final.uniforms;
    this.aberration = Math.max(0, this.aberration - dtR * 2.8);
    this.flash.w = Math.max(0, this.flash.w - dtR * 2.6);
    this.danger = Math.max(0, this.danger - dtR * 1.5);
    this.slow = damp(this.slow, slow ? 1 : 0, 10, dtR);
    this.warp.z = Math.max(0, this.warp.z - dtR * 4);
    u.uTime.value = this.time;
    u.uAberration.value = this.aberration + this.slow * 0.15;
    u.uFlash.value.copy(this.flash);
    u.uDanger.value = this.danger;
    u.uSlow.value = this.slow;
    u.uWarp.value.copy(this.warp);
    for (let i = 0; i < MAX_RIPPLES; i++) {
      const r = this.ripples[i];
      r.age += dtR * 1.5;
      u.uRipples.value[i].set(r.x, r.y, r.age, r.age < 0.8 ? r.strength : 0);
    }
    this.bloom.strength = BLOOM + this.aberration * 0.1 + this.slow * 0.08;

    if (this.ui) this.ui.update(dtR);
    if (draw) this.composer.render(dtR);
  }
}

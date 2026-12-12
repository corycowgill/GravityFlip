// The whole interface, drawn in WebGL by three.js: title, menus, level select,
// pause, settings, win screen and HUD. It lives in its own scene with its own camera and is
// rendered into the same HDR buffer as the game, so it gets the same bloom and
// screen effects. Layout is in "units": the view is always 10 units tall.
import * as THREE from "three";
import { objective, nextStarLevel, replayAdvice } from "./objectives.js";
import { gravityCue, previewLabel } from "./gravity-cue.js";
import { circuitState } from "./circuit.js";
import { worldCompletion } from "./worlds.js";
import { HINTS } from "./hints.js";
import { unlockedLevels } from "./progression.js";
import {
  loadFont, Text, Panel, Icon, Button, Slider, ICON, word3D, star3D, neonMaterials, clock, damp, sat, easeOut, easeBack,
  CYAN, MAGENTA, GOLD, RED, INK, DIM,
} from "./ui/kit.js";

const VH = 10, FOV = 30;
const CAM_Z = VH / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
const _v = new THREE.Vector3(), _buttonPoint = new THREE.Vector3();

// One screen: a set of items that animate in with a stagger and fade out together.
class Screen {
  constructor(name, o = {}) {
    this.name = name;
    this.root = new THREE.Group();
    this.root.visible = false;
    this.items = []; this.buttons = [];
    this.on = false; this.t = 0; this.vis = 0;
    this.dim = o.dim ?? 0;                 // how much the game behind is darkened
    this.back = o.back || null;            // what Escape does
    this.modal = o.modal ?? true;
    this.layout = o.layout || (() => {});
  }
  add(obj, delay = 0, kind = "rise") {
    this.root.add(obj);
    this.items.push({ obj, delay, kind });
    if (obj instanceof Button || obj.isSlider) this.buttons.push(obj);
    obj.userData.b = obj.userData.b || new THREE.Vector3();
    return obj;
  }
  show() { this.on = true; this.t = 0; this.root.visible = true; }
  hide() { this.on = false; }
  update(dt) {
    if (this.on) { this.t += dt; this.vis = 1; } else this.vis = Math.max(0, this.vis - dt * 7);
    this.root.visible = this.on || this.vis > 0;
    if (!this.root.visible) return;
    for (const it of this.items) {
      const o = it.obj, b = o.userData.b;
      const a = this.on ? easeOut((this.t - it.delay) / 0.34) : 1;
      const hold = o.userData.gone ? 0 : 1;
      if (it.kind === "pop") {
        o.scale.setScalar(Math.max(1e-4, easeBack((this.t - it.delay) / 0.5) * this.vis * hold) * (o.userData.s ?? 1));
        o.position.copy(b);
        continue;
      }
      o.position.set(b.x, b.y - (it.kind === "rise" ? (1 - a) * 0.4 : 0), b.z);
      if (it.kind === "flip") o.rotation.x = (1 - a) * -1.45;
      o.alpha = a * this.vis * hold * (o.userData.a ?? 1);
    }
  }
}
const place = (obj, x, y, z = 0) => { (obj.userData.b = obj.userData.b || new THREE.Vector3()).set(x, y, z); obj.position.set(x, y, z); return obj; };

export class UI {
  constructor({ engine, game, audio, save, levels, canvas }) {
    this.engine = engine; this.game = game; this.audio = audio; this.save = save; this.levels = levels; this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 1, 80);
    this.camera.position.set(0, 0, CAM_Z);
    this.vw = VH * 16 / 9; this.pxH = 720;
    this.ptr = new THREE.Vector2(0, 0); this.ptrS = new THREE.Vector2(0, 0);   // pointer in NDC, raw and smoothed
    this.hoverBtn = null; this.pressed = null; this.focus = null; this.focusVisible = false;
    this.screens = {}; this.screen = null;
    this.dim = 0;
    this.ready = false;
    this.debugText = "";
  }

  async init() {
    this.font = await loadFont();
    this._lights();
    this._buildBackdrop();
    this._buildLoading();
    this._buildMenu();
    this._buildLevels();
    this._buildHow();
    this._buildWin();
    this._buildWorldComplete();
    this._buildPause();
    this._buildSettings();
    this._buildReset();
    this._buildHud();
    this.screenList = Object.values(this.screens);
    for (const s of this.screenList) this.scene.add(s.root);
    this._wireInput();
    this.game.onWin = (info) => this.showWin(info);
    this.ready = true;
    this.resize(this.canvas.clientWidth || 1280, this.canvas.clientHeight || 720);
    this.screens.loading.show();
    return this;
  }

  // ------------------------------------------------------------ scene dressing
  _lights() {
    this.scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x20264a, 1.0));
    const key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.set(-4, 6, 9); this.scene.add(key);
    this.sweep = new THREE.PointLight(0xffffff, 22, 16, 1.8); this.scene.add(this.sweep);
  }
  setEnvironment(tex) { this.scene.environment = tex; this.scene.environmentIntensity = 0.45; }

  _buildBackdrop() {
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uAlpha: { value: 0 }, uTime: clock, uAspect: { value: 16 / 9 } },
      vertexShader: /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`
        uniform float uAlpha, uTime, uAspect; varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
          float r = length(p);
          vec3 c = mix(vec3(0.010, 0.016, 0.045), vec3(0.030, 0.010, 0.050), vUv.y);
          vec2 g = p * 11.0 + vec2(0.0, uTime * 0.12);
          vec2 f = abs(fract(g) - 0.5);
          float line = smoothstep(0.475, 0.5, max(f.x, f.y));
          float cross = smoothstep(0.44, 0.5, min(f.x, f.y)) * line;      // brighter where grid lines meet
          c += vec3(0.10, 0.55, 0.70) * (line * 0.16 + cross * 0.2) * smoothstep(0.15, 0.85, r);
          float sweep = exp(-pow((vUv.y - fract(uTime * 0.06)) * 16.0, 2.0));
          c += vec3(0.08, 0.30, 0.45) * sweep * 0.10;
          float a = uAlpha * (0.90 + 0.10 * smoothstep(0.1, 0.75, r));
          // viewfinder brackets in the four corners
          vec2 q = vec2(uAspect, 1.0) * 0.5 / 1.1 - abs(p) - 0.03;   // the plane overhangs the view by 10%
          float px = fwidth(p.y) * 1.5;
          float br = max(smoothstep(px, 0.0, abs(q.x)) * step(0.0, q.y) * step(q.y, 0.09), smoothstep(px, 0.0, abs(q.y)) * step(0.0, q.x) * step(q.x, 0.09));
          c = mix(c, vec3(0.36, 0.95, 1.0) * 1.3, br);
          a = max(a, br * uAlpha);
          if (a < 0.003) discard;
          gl_FragColor = vec4(c, a);
        }`,
    });
    this.backdrop = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    this.backdrop.position.z = -8; this.backdrop.renderOrder = 0; this.backdrop.frustumCulled = false;
    this.scene.add(this.backdrop);
  }

  _buildLoading() {
    const s = this.screens.loading = new Screen("loading", { dim: 0.0, modal: false });
    this.loadRings = [0.95, 0.72, 0.5].map((r, i) => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.035, 10, 64), neonMaterials([CYAN, MAGENTA, GOLD][i], { rim: 2.2 })[1]);
      return m;
    });
    const g = this.loadGyro = new THREE.Group(); g.add(...this.loadRings);
    s.add(place(g, 0, 0.6), 0, "pop");
    s.add(place(new Text(this.font, { face: "display", size: 0.3, text: "CALIBRATING GRAVITY", color: CYAN, boost: 1.4, track: 0.22, shimmer: 0.5 }), 0, -1.25), 0.1);
  }

  _buildMenu() {
    const f = this.font;
    const s = this.screens.menu = new Screen("menu", { dim: 0.8, layout: (vw, p) => this._layoutMenu(vw, p) });
    const t = this.title = new THREE.Group();
    this.wGrav = word3D(f, "GRAVITY", { size: 1.5, depth: 0.34, materials: neonMaterials(CYAN) });
    this.wFlip = word3D(f, "FLIP", { size: 1.5, depth: 0.34, materials: neonMaterials(MAGENTA) });
    this.wLab = word3D(f, "LAB", { size: 1.5, depth: 0.34, materials: neonMaterials(0xdfe9ff, { rim: 1.05 }) });
    const gap = 0.6, total = this.wFlip.w + gap + this.wLab.w;
    this.wGrav.position.y = 0.78;
    this.wFlip.position.set(-total / 2 + this.wFlip.w / 2, -0.78, 0);
    this.wLab.position.set(total / 2 - this.wLab.w / 2, -0.78, 0);
    t.add(this.wGrav, this.wFlip, this.wLab);
    this.flipTarget = 0; this.flipClock = 0;
    s.add(t, 0, "pop");
    this.tagline = s.add(new Text(f, { size: 0.36, text: "Flip gravity. Every wall is a floor.", color: 0xb9c7e6 }), 0.18);
    this.menuStars = new THREE.Group();
    this.menuStarIcon = new Icon(ICON.star, { size: 0.34, color: GOLD, boost: 1.6 });
    this.menuStarText = new Text(f, { face: "display", size: 0.24, color: GOLD, boost: 1.4, align: "left", track: 0.08 });
    this.menuStars.add(this.menuStarIcon, this.menuStarText);
    Object.defineProperty(this.menuStars, "alpha", { set: (v) => { this.menuStarIcon.alpha = v; this.menuStarText.alpha = v; } });
    s.add(this.menuStars, 0.24);
    this.btnPlay = s.add(new Button(f, { w: 5.2, h: 1.15, label: "PLAY", size: 0.5, primary: true, track: 0.18, textBoost: 1.2, onClick: () => this.startLevel(this._firstUncleared() || nextStarLevel(this.levels, this.save) || this.levels[0]) }), 0.28, "flip");
    this.btnLevels = s.add(new Button(f, { w: 3.4, h: 0.9, label: "LEVELS", size: 0.25, edge: MAGENTA, onClick: () => this.showLevels() }), 0.36, "flip");
    this.btnHow = s.add(new Button(f, { w: 3.4, h: 0.9, label: "HOW TO PLAY", size: 0.25, edge: MAGENTA, onClick: () => this.showHow() }), 0.42, "flip");
    this.btnSettings = s.add(new Button(f, { w: 3.4, h: 0.9, label: "SETTINGS", size: 0.25, edge: MAGENTA, onClick: () => this.showSettings() }), 0.48, "flip");
    this.footer = s.add(new Text(f, { size: 0.26, text: "Swipe to flip gravity  ·  Arrow keys / WASD on desktop", color: DIM }), 0.6, "fade");
  }
  _layoutMenu(vw, portrait) {
    if (!portrait) {
      this.title.userData.s = 1;
      place(this.title, 0, 2.55); place(this.tagline, 0, 0.62); place(this.menuStars, 0, 0.02);
      place(this.btnPlay, 0, -1.2); this.btnPlay.resize(5.2, 1.15);
      place(this.btnLevels, -3.7, -2.5); place(this.btnHow, 0, -2.5); place(this.btnSettings, 3.7, -2.5);
      for (const b of [this.btnLevels, this.btnHow, this.btnSettings]) b.resize(3.4, 0.9);
      this.footer.maxWidth = 0; this.footer._str = null; this.footer.set("Swipe to flip gravity  ·  Arrow keys / WASD on desktop");
      place(this.footer, 0, -3.75);
    } else {
      this.title.userData.s = 0.78;
      place(this.title, 0, 4.75); place(this.tagline, 0, 2.75); place(this.menuStars, 0, 2.05);
      place(this.btnPlay, 0, 0.45); this.btnPlay.resize(6.6, 1.4);
      place(this.btnLevels, 0, -1.25); place(this.btnHow, 0, -2.55); place(this.btnSettings, 0, -3.85);
      for (const b of [this.btnLevels, this.btnHow, this.btnSettings]) b.resize(6.6, 1.05);
      this.footer.maxWidth = 6.5; this.footer._str = null; this.footer.set("Swipe to flip gravity");
      place(this.footer, 0, -5.25);
    }
  }

  _buildLevels() {
    const f = this.font;
    const s = this.screens.levels = new Screen("levels", { dim: 1, back: () => this.showMenu(), layout: (vw, p) => this._layoutLevels(vw, p) });
    this.lvHead = s.add(new Text(f, { face: "display", size: 0.5, text: "SELECT LAB", color: INK, boost: 1.3, align: "left", track: 0.12 }), 0);
    this.lvTotalIcon = s.add(new Icon(ICON.star, { size: 0.36, color: GOLD, boost: 1.6 }), 0.05);
    this.lvTotal = s.add(new Text(f, { face: "display", size: 0.26, color: GOLD, boost: 1.4, align: "right", track: 0.08 }), 0.05);
    this.worldRows = [];
    const worlds = [...new Set(this.levels.map((l) => l.world))];
    worlds.forEach((w, wi) => {
      const lv = this.levels.filter((l) => l.world === w);
      const num = s.add(new Text(f, { face: "display", size: 0.2, text: "WORLD " + w, color: DIM, align: "left", track: 0.2 }), 0.06 + wi * 0.05);
      const name = s.add(new Text(f, { face: "display", size: 0.22, text: (lv[0].worldName || "").toUpperCase(), color: CYAN, boost: 1.4, align: "left", track: 0.1 }), 0.06 + wi * 0.05);
      const cells = lv.map((def, ci) => {
        const b = new Button(f, { w: 1.46, h: 0.96, label: def.shortName, size: 0.25, labelY: 0.15, cut: 0.2, track: 0.04, onClick: () => this.startLevel(def) });
        b.def = def;
        b.stars = b.add2(new Icon(ICON.stars3, { size: 0.2, color: GOLD, boost: 1.6, off: 0x4a5878 }));
        b.stars.position.set(0, -0.2, 0.02);
        b.lock = b.add2(new Icon(ICON.lock, { size: 0.4, color: 0x5a6a8c }));
        b.lock.position.set(0, 0, 0.02);
        s.add(b, 0.1 + wi * 0.05 + ci * 0.03, "flip");
        return b;
      });
      this.worldRows.push({ num, name, cells });
    });
    this.lvInfo = s.add(new Text(f, { size: 0.32, color: 0xb9c7e6, accent: GOLD, accentBoost: 1.4 }), 0.45, "fade");
    this.btnFindStar = s.add(new Button(f, { w: 3.4, h: 0.82, label: "FIND A STAR", size: 0.22, edge: GOLD, onClick: () => { const level = nextStarLevel(this.levels, this.save); if (level) this.startLevel(level); } }), 0.3, "flip");
    this.lvBack = s.add(new Button(f, { w: 2.8, h: 0.82, label: "BACK", size: 0.24, labelX: 0.22, icon: ICON.back, iconX: -0.75, iconSize: 0.34, edge: MAGENTA, onClick: () => this.showMenu() }), 0.3, "flip");
  }
  _layoutLevels(vw, portrait) {
    const rows = this.worldRows;
    if (!portrait) {
      place(this.lvHead, -7.3, 4.2); place(this.lvTotal, 7.3, 4.2); place(this.lvTotalIcon, 7.3 - this.lvTotal.w - 0.4, 4.22);
      const rowGap = Math.min(1.08, 6.48 / rows.length);
      rows.forEach((r, i) => {
        const y = 3.0 - i * rowGap;
        place(r.num, -7.3, y + 0.24); place(r.name, -7.3, y - 0.16);
        r.cells.forEach((c, j) => { c.resize(1.46, rowGap - 0.12); place(c, -3.75 + j * 1.63, y); });
      });
      this.lvInfo.maxWidth = 10.5; place(this.lvInfo, 1.2, -3.85);
      this.btnFindStar.resize(3.4, 0.82); place(this.btnFindStar, 1.2, 4.2);
      this.lvBack.resize(2.8, 0.82);
      place(this.lvBack, -5.9, -3.85);
    } else {
      place(this.lvHead, -4.2, 8.1); place(this.lvTotal, 4.2, 8.1); place(this.lvTotalIcon, 4.2 - this.lvTotal.w - 0.4, 8.12);
      rows.forEach((r, i) => {
        const y = 7.0 - i * Math.min(2.1, 12.0 / rows.length);
        place(r.num, -4.2, y); place(r.name, -4.2 + r.num.w + 0.3, y);
        r.cells.forEach((c, j) => { c.resize(1.12, 0.96); place(c, -3.72 + j * 1.24, y - 0.92); });
      });
      this.lvInfo.maxWidth = 8.2; place(this.lvInfo, 0, -5.75);
      this.lvBack.resize(3.7, 0.82); place(this.lvBack, -2.2, -7.2);
      this.btnFindStar.resize(3.9, 0.82); place(this.btnFindStar, 2.0, -7.2);
    }
    this.lvInfo._str = null; this._levelInfo(this._infoCell || null);
  }
  _refreshLevels() {
    const sv = this.save;
    const available = unlockedLevels(this.levels, sv);
    let next = null;
    for (const r of this.worldRows) for (const c of r.cells) {
      const id = c.def.id, cleared = sv.isCleared(id), unlocked = available.has(id);
      const shard = !!sv.data.shard[id], par = !!sv.data.par[id];
      c.enabled = unlocked;
      c.label.dim = unlocked ? 1 : 0; c.stars.dim = unlocked ? 1 : 0; c.lock.dim = unlocked ? 0 : 1;
      c.stars.setOn(cleared, shard, par);
      const all = cleared && shard && par;
      c.panel.setEdge(!unlocked ? 0x2c3650 : all ? GOLD : cleared ? CYAN : INK, !unlocked ? 1 : all ? 1.7 : 1.4);
      c.panel.material.uniforms.uFillA.value = unlocked ? 0.74 : 0.5;
      c.label.setColor(all ? GOLD : INK, 1.25);
      c.panel.pulse = 0;
      if (unlocked && !cleared && !next) next = c;
    }
    if (next) next.panel.pulse = 1;
    this.nextCell = next;
    this.btnFindStar.enabled = !!nextStarLevel(this.levels, sv);
    this.btnFindStar.label.set(this.btnFindStar.enabled ? "FIND A STAR" : "ALL STARS");
    const have = sv.totalStars(), all = this.levels.length * 3;
    this.lvTotal.set(`${have} / ${all}`);
  }
  _levelInfo(cell) {
    this._infoCell = cell;
    if (!cell) { this.lvInfo.set("Choose an open lab. Later groups open after two clears."); return; }
    const d = cell.def;
    if (!cell.enabled) { this.lvInfo.set(`${d.name.toUpperCase()}  ·  locked`); return; }
    this.lvInfo.set(`${d.name.toUpperCase()}  |  PAR ^${d.par}^\n${objective(d, this.save)}`);
  }

  _buildHow() {
    const f = this.font;
    const s = this.screens.how = new Screen("how", { dim: 1, back: () => this.showMenu(), layout: (vw, p) => this._layoutHow(vw, p) });
    this.howHead = s.add(new Text(f, { face: "display", size: 0.5, text: "HOW TO PLAY", color: INK, boost: 1.3, track: 0.12 }), 0);
    const lines = [
      "^GOAL^   Reach the glowing exit.",
      "^PREVIEW^   Hold Shift + a direction, then release to flip. Drag on touch.",
      "^UNDO^   Z / Backspace, gamepad X or the UNDO button. Restart for par.",
      "^HINTS^   H or HINT reveals one clue at a time. Ghost replay is in pause.",
      "^NO JUMPING^   You flip gravity, then fall until something stops you.",
      "^MID-AIR^   Flips preserve momentum. Amber tail = motion; cyan/purple arrow = force.",
      "^THREE STARS^   Clear earns one. Bring the shard home for two. Do both within par, without undo, for three.",
      "^CONTROLS^   Swipe or press (arrow keys / WASD) towards the wall you want as your floor. The room turns to put it under you. R restarts, Esc pauses.",
      "^SLOW-MO^   Hold a tap, or hold Space.",
      "^DANGER^   Spikes, lasers and the void all kill you.",
    ];
    this.howLines = lines.map((str, i) => {
      const bullet = s.add(new Icon(ICON.shard, { size: 0.26, color: [CYAN, MAGENTA][i % 2], boost: 1.6 }), 0.08 + i * 0.05);
      const text = s.add(new Text(f, { size: 0.37, text: str, align: "left", valign: "top", color: 0xd4def5, accent: [CYAN, MAGENTA][i % 2], accentBoost: 1.5, leading: 1.38 }), 0.08 + i * 0.05);
      return { bullet, text, str };
    });
    this.howBack = s.add(new Button(f, { w: 2.8, h: 0.82, label: "BACK", size: 0.24, labelX: 0.22, icon: ICON.back, iconX: -0.75, iconSize: 0.34, edge: MAGENTA, onClick: () => this.showMenu() }), 0.45, "flip");
  }
  _layoutHow(vw, portrait) {
    const width = portrait ? 7.3 : 12.4, left = -width / 2 + 0.3;
    let y = portrait ? 6.3 : 2.95;
    place(this.howHead, 0, portrait ? 7.6 : 4.1);
    for (const l of this.howLines) {
      l.text.size = portrait ? 0.31 : 0.29;
      l.text.maxWidth = width; l.text._str = null; l.text.set(l.str);
      place(l.bullet, left - 0.45, y - 0.13); place(l.text, left, y);
      y -= l.text.h + (portrait ? 0.26 : 0.22);
    }
    place(this.howBack, 0, Math.min(y - 0.35, portrait ? -6.6 : -3.9));
  }

  _buildWin() {
    const f = this.font;
    const s = this.screens.win = new Screen("win", { dim: 0.72, back: () => this.showLevels(), layout: (vw, p) => this._layoutWin(vw, p) });
    this.winTitle = s.add(word3D(f, "CLEARED", { size: 1.2, depth: 0.3, materials: neonMaterials(GOLD, { rim: 1.5 }) }), 0, "pop");
    this.winGold = neonMaterials(GOLD, { face: 0.5, faceGlow: 0.35, rim: 1.8 });
    this.winDull = neonMaterials(0x7286b0, { face: 0.08, faceGlow: 0.0, rim: 0.22 });
    this.winStars = [0, 1, 2].map((i) => {
      const star = star3D({ r: 0.62, materials: this.winDull });
      const holder = s.add(new THREE.Group(), 0.3 + i * 0.26, "pop"); holder.add(star);
      const head = s.add(new Text(f, { face: "display", size: 0.25, color: INK, boost: 1.3, track: 0.1 }), 0.4 + i * 0.26);
      const sub = s.add(new Text(f, { size: 0.28, color: DIM }), 0.45 + i * 0.26, "fade");
      return { star, holder, head, sub, rang: true };
    });
    this.winStats = s.add(new Text(f, { size: 0.38, color: 0xb9c7e6, accent: INK, accentBoost: 1.35 }), 1.1, "fade");
    this.winAdvice = s.add(new Text(f, { size: 0.23, color: INK }), 1.1, "fade");
    this.btnNext = s.add(new Button(f, { w: 4.6, h: 1.05, label: "NEXT LAB", size: 0.32, primary: true, track: 0.16, onClick: () => this._next() }), 1.15, "flip");
    this.btnReplay = s.add(new Button(f, { w: 3.1, h: 0.9, label: "REPLAY", size: 0.24, edge: MAGENTA, onClick: () => this._replay() }), 1.22, "flip");
    this.btnWinLevels = s.add(new Button(f, { w: 3.1, h: 0.9, label: "LEVELS", size: 0.24, edge: MAGENTA, onClick: () => this.showLevels() }), 1.28, "flip");
  }
  _layoutWin(vw, portrait) {
    if (!portrait) {
      this.winTitle.userData.s = 1; place(this.winTitle, 0, 3.35);
      this.winStars.forEach((w, i) => { const x = (i - 1) * 3.4; w.holder.userData.s = 1; place(w.holder, x, 1.3, 0.2); place(w.head, x, 0.15); place(w.sub, x, -0.3); });
      place(this.winStats, 0, -1.3);
      this.winAdvice.maxWidth = 12; place(this.winAdvice, 0, -1.85);
      this.btnNext.resize(4.6, 1.05); this.btnReplay.resize(3.1, 0.9); this.btnWinLevels.resize(3.1, 0.9);
      place(this.btnReplay, -4.2, -2.75); place(this.btnNext, 0, -2.75); place(this.btnWinLevels, 4.2, -2.75);
    } else {
      this.winTitle.userData.s = 0.74; place(this.winTitle, 0, 5.7);
      this.winStars.forEach((w, i) => { const x = (i - 1) * 2.7; w.holder.userData.s = 0.9; place(w.holder, x, 3.4, 0.2); place(w.head, x, 2.35); place(w.sub, x, 1.9); });
      place(this.winStats, 0, 0.6);
      this.winAdvice.maxWidth = 7.4; place(this.winAdvice, 0, -0.2);
      this.btnNext.resize(6.8, 1.3); this.btnReplay.resize(6.8, 1.05); this.btnWinLevels.resize(6.8, 1.05);
      place(this.btnNext, 0, -1.2); place(this.btnReplay, 0, -2.75); place(this.btnWinLevels, 0, -4.1);
    }
  }

  _buildWorldComplete() {
    const f = this.font;
    const s = this.screens.worldComplete = new Screen("worldComplete", { dim: 0.85, back: () => this.showLevels(), layout: (vw, p) => this._layoutWorldComplete(p) });
    this.worldTitle = s.add(word3D(f, "WORLD CLEAR", { size: 0.95, depth: 0.25, materials: neonMaterials(GOLD, { rim: 1.5 }) }), 0, "pop");
    this.worldName = s.add(new Text(f, { face: "display", size: 0.3, color: INK, track: 0.08 }), 0.15, "fade");
    this.worldTrophy = s.add(star3D({ r: 0.65, materials: this.winGold }), 0.25, "pop");
    this.worldStats = s.add(new Text(f, { size: 0.35, color: GOLD }), 0.5, "fade");
    this.worldPreview = s.add(new Text(f, { size: 0.29, color: INK }), 0.7, "fade");
    this.btnWorldNext = s.add(new Button(f, { w: 6, h: 1.05, label: "NEXT WORLD", size: 0.28, primary: true, onClick: () => this._continueWorld() }), 0.9, "flip");
    this.btnWorldLevels = s.add(new Button(f, { w: 6, h: 0.9, label: "REVISIT LABS", size: 0.24, edge: MAGENTA, onClick: () => this.showLevels() }), 1, "flip");
  }
  _layoutWorldComplete(portrait) {
    this.worldTitle.userData.s = portrait ? 0.78 : 1;
    place(this.worldTitle, 0, portrait ? 5.2 : 3.7);
    place(this.worldName, 0, portrait ? 3.95 : 2.7);
    place(this.worldTrophy, 0, portrait ? 2.2 : 1.45);
    place(this.worldStats, 0, portrait ? 0.6 : 0.15);
    this.worldPreview.maxWidth = portrait ? 7 : 11;
    this.worldPreview._str = null;
    this.worldPreview.set(this.completion?.preview || "");
    place(this.worldPreview, 0, portrait ? -1.25 : -1.1);
    place(this.btnWorldNext, 0, portrait ? -3.35 : -2.6);
    place(this.btnWorldLevels, 0, portrait ? -4.75 : -3.8);
  }
  _showWorldComplete() {
    const c = this.completion;
    this.worldName.set(`WORLD ${c.world}   ${c.name.toUpperCase()}`);
    this.worldStats.set(`LABS ${c.labs}/${c.labs}    STARS ${c.stars}/${c.maxStars}`);
    this.btnWorldNext.label.set(c.nextId ? "NEXT WORLD" : c.campaignComplete ? "MAIN MENU" : "FINISH LABS");
    this._layoutWorldComplete(this.portrait);
    this._set("worldComplete");
    this.engine.input.setEnabled(false);
    this.audio.star(2);
  }
  _continueWorld() {
    const next = this.levels.find(l => l.id === this.completion?.nextId);
    if (next) this.startLevel(next); else if (this.completion?.campaignComplete) this.showMenu(); else this.showLevels();
  }

  _buildPause() {
    const f = this.font;
    const s = this.screens.pause = new Screen("pause", { dim: 0.84, back: () => this.resume(), layout: (vw, p) => this._layoutPause(vw, p) });
    this.pauseTitle = s.add(word3D(f, "PAUSED", { size: 1.15, depth: 0.28, materials: neonMaterials(CYAN) }), 0, "pop");
    this.pauseName = s.add(new Text(f, { face: "display", size: 0.26, color: INK, accent: CYAN, boost: 1.15, track: 0.08 }), 0.1);
    this.btnResume = s.add(new Button(f, { w: 5.2, h: 1.1, label: "RESUME", size: 0.42, primary: true, track: 0.24, textBoost: 1.2, onClick: () => this.resume() }), 0.14, "flip");
    const small = (label, onClick, delay) => s.add(new Button(f, { w: 3.4, h: 0.9, label, size: 0.25, edge: MAGENTA, onClick }), delay, "flip");
    this.btnPRestart = small("RESTART", () => this._replay(), 0.2);
    this.btnPSettings = small("SETTINGS", () => this.showSettings(), 0.24);
    this.btnPLevels = small("LEVELS", () => this.showLevels(), 0.28);
    this.btnPMenu = small("MAIN MENU", () => this.showMenu(), 0.32);
    this.btnPUndo = small("UNDO", () => { if (this.game.undo()) this.resume(); }, 0.2);
    this.btnPHint = small("HINT", () => this.showHint(), 0.24);
    this.btnPGhost = small("GHOST OFF", () => {
      this.save.setSetting("ghost", !this.save.setting("ghost", false));
      this.btnPGhost.label.set(this.save.setting("ghost", false) ? "GHOST ON" : "GHOST OFF");
    }, 0.28);
    this.btnPStats = small("PLAYTEST STATS", () => this.showPlaytest(), 0.32);
    this.pauseHint = s.add(new Text(f, { size: 0.28, color: INK, maxWidth: 10 }), 0.1);
  }
  _layoutPause(vw, portrait) {
    const sm = [this.btnPUndo, this.btnPHint, this.btnPGhost, this.btnPRestart, this.btnPSettings, this.btnPLevels, this.btnPMenu, this.btnPStats];
    if (!portrait) {
      this.pauseTitle.userData.s = 1; place(this.pauseTitle, 0, 3.8); place(this.pauseName, 0, 2.65);
      place(this.btnResume, 0, 1.65); this.btnResume.resize(5.2, 1.1);
      sm.forEach((b, i) => { b.resize(3.4, 0.9); place(b, i % 2 ? 1.85 : -1.85, 0.25 - Math.floor(i / 2) * 1.0); });
    } else {
      this.pauseTitle.userData.s = 0.8; place(this.pauseTitle, 0, 7.6); place(this.pauseName, 0, 6.4);
      place(this.btnResume, 0, 5.15); this.btnResume.resize(6.6, 1.35);
      sm.forEach((b, i) => { b.resize(6.6, 0.95); place(b, 0, 3.7 - i * 1.12); });
    }
    this._layoutHint(portrait);
  }

  showPlaytest() {
    const g = this.game, stats = this.save.playtest(g.def.id, g.def.revision || 1);
    const top = Object.entries(stats.hotspots).sort((a, b) => b[1] - a[1])[0];
    this.pauseHintText = `LOCAL PLAYTEST   ${stats.attempts} attempts, ${stats.restarts} restarts, ${stats.deaths} deaths, ${stats.undos} undos, ${stats.hints} hints, ${stats.clears} clears, ${Math.round(stats.seconds)}s active.${top ? " Most deaths: " + top[0] + " (" + top[1] + ")." : ""}`;
    this._layoutPause(this.vw, this.portrait);
  }

  _layoutHint(portrait) {
    this.pauseHint.maxWidth = portrait ? 7.2 : 11.8;
    this.pauseHint._str = null;
    this.pauseHint.set(this.pauseHintText || "");
    place(this.pauseHint, 0, portrait ? -6.0 : -3.8);
  }

  showHint() {
    if (!this.inLevel || !this.game.def) return;
    if (!this.game.paused) this.pause();
    const hints = HINTS[this.game.def.id];
    if (!hints) return;
    const step = Math.min(this.game.hintStep, hints.length - 1);
    this.pauseHintText = `HINT ${step + 1} / ${hints.length}   ${hints[step]}`;
    // hints call the walls by where they started; in the turning room those names are marked on the walls
    if (this.save.setting("rotate", true) && /\b(RIGHT|LEFT|UP|DOWN)\b/.test(hints[step])) {
      this.pauseHintText += "\nDirections name the room's walls, which are marked. Press towards the wall you mean.";
    }
    this.game.recordPlaytest("hints");
    this.game.hintStep = Math.min(step + 1, hints.length - 1);
    this._layoutPause(this.vw, this.portrait);
  }

  _buildSettings() {
    const f = this.font, au = this.audio;
    const s = this.screens.settings = new Screen("settings", { dim: 1, back: () => this._settingsBack(), layout: (vw, p) => this._layoutSettings(vw, p) });
    this.setHead = s.add(new Text(f, { face: "display", size: 0.5, text: "SETTINGS", color: INK, boost: 1.3, track: 0.12 }), 0);
    this.slMusic = s.add(new Slider(f, { label: "MUSIC", value: au.vol.music, onChange: (v) => { au.setVolume("music", v); au.tick(v); } }), 0.08, "flip");
    this.slSfx = s.add(new Slider(f, { label: "EFFECTS", value: au.vol.sfx, edge: MAGENTA, onChange: (v) => { au.setVolume("sfx", v); au.tick(v); } }), 0.14, "flip");
    // phones and tablets only: desktops have nothing to shake
    this.hasHaptics = typeof navigator !== "undefined" && typeof navigator.vibrate === "function" && matchMedia("(pointer: coarse)").matches;
    this.btnHaptics = s.add(new Button(f, { w: 8, h: 0.95, cut: 0.22, label: "", size: 0.25, track: 0.1, fillA: 0.55, border: 0.02, onClick: () => {
      const on = !this.save.setting("haptics", true);
      this.save.setSetting("haptics", on); this._hapticsLabel();
      if (on) this.engine.input.vibrate(20);
    } }), 0.2, "flip");
    this.btnHaptics.userData.gone = !this.hasHaptics; this.btnHaptics.enabled = this.hasHaptics;
    this._hapticsLabel();
    // the turning room: on by default, off restores the fixed view with map-relative controls
    this.btnRotate = s.add(new Button(f, { w: 8, h: 0.95, cut: 0.22, label: "", size: 0.25, track: 0.1, fillA: 0.55, border: 0.02, onClick: () => {
      this.save.setSetting("rotate", !this.save.setting("rotate", true)); this._rotateLabel();
    } }), 0.22, "flip");
    this._rotateLabel();
    this.btnReset = s.add(new Button(f, { w: 8, h: 0.85, label: "RESET PROGRESS", size: 0.23, edge: RED, onClick: () => this._set("reset") }), 0.24, "flip");
    this.setNow = s.add(new Text(f, { face: "display", size: 0.22, color: DIM, accent: GOLD, accentBoost: 1.4, track: 0.14 }), 0.26, "fade");
    this.setCredit = s.add(new Text(f, { size: 0.24, color: DIM, text: "Soundtrack generated for this game with ACE-Step 1.5, an open-source music model." }), 0.3, "fade");
    this.setBack = s.add(new Button(f, { w: 2.8, h: 0.82, label: "BACK", size: 0.24, labelX: 0.22, icon: ICON.back, iconX: -0.75, iconSize: 0.34, edge: MAGENTA, onClick: () => this._settingsBack() }), 0.34, "flip");
  }
  _buildReset() {
    const f = this.font;
    const s = this.screens.reset = new Screen("reset", { dim: 1, back: () => this._set("settings") });
    const title = s.add(new Text(f, { face: "display", size: 0.45, text: "RESET PROGRESS?", color: RED }), 0);
    const detail = s.add(new Text(f, { size: 0.3, maxWidth: 7.4, text: "Delete completed labs, stars, best times, replays and playtest stats on this device.\n\nSound and vibration settings stay. This cannot be undone." }), 0.05);
    this.btnResetCancel = s.add(new Button(f, { w: 6, h: 0.95, label: "KEEP MY PROGRESS", size: 0.25, onClick: () => this._set("settings") }), 0.1);
    this.btnResetConfirm = s.add(new Button(f, { w: 6, h: 0.95, label: "DELETE PROGRESS", size: 0.25, edge: RED, onClick: () => {
      clearTimeout(this._winTimer);
      this.game.tracking = false;
      this.save.resetProgress();
      this.game.def = null;
      this.game.load(this.levels[0]);
      this.audio.pause(false);
      this._settingsFrom = "menu";
      this.showMenu();
    } }), 0.15);
    place(title, 0, 3); place(detail, 0, 1);
    place(this.btnResetCancel, 0, -1.4); place(this.btnResetConfirm, 0, -2.65);
  }
  _rotateLabel() {
    const on = this.save.setting("rotate", true);
    this.btnRotate.label.set(on ? "TURNING ROOM    ON" : "TURNING ROOM    OFF");
    this.btnRotate.label.setColor(on ? INK : DIM, on ? 1.25 : 1);
    this.btnRotate.panel.setEdge(on ? CYAN : 0x4a5878, on ? 1.4 : 1);
  }
  _hapticsLabel() {
    const on = this.save.setting("haptics", true);
    this.btnHaptics.label.set(on ? "VIBRATION    ON" : "VIBRATION    OFF");
    this.btnHaptics.label.setColor(on ? INK : DIM, on ? 1.25 : 1);
    this.btnHaptics.panel.setEdge(on ? GOLD : 0x4a5878, on ? 1.4 : 1);
  }
  _layoutSettings(vw, portrait) {
    const w = portrait ? 7.6 : 8.4;
    let y = portrait ? 5.0 : (this.hasHaptics ? 2.95 : 2.75);
    place(this.setHead, 0, portrait ? 6.5 : 4.05);
    const rowH = portrait ? 0.98 : (this.hasHaptics ? 0.86 : 0.94), rowGap = portrait ? 1.22 : (this.hasHaptics ? 0.96 : 1.04);
    for (const row of [this.slMusic, this.slSfx, this.btnRotate, this.btnHaptics]) {
      if (row.userData.gone) continue;
      row.resize(w, rowH); place(row, 0, y); y -= rowGap;
    }
    y -= portrait ? 0 : 0.25;
    this.btnReset.resize(w, 0.85); place(this.btnReset, 0, y - 0.05);
    y -= 1.1;
    place(this.setNow, 0, y - 0.05);
    this.setCredit.maxWidth = portrait ? 7.2 : 11; this.setCredit._str = null; this.setCredit.set("Soundtrack generated for this game with ACE-Step 1.5, an open-source music model.");
    place(this.setCredit, 0, y - 0.85 - this.setCredit.h / 2);
    place(this.setBack, 0, portrait ? Math.min(y - 3.2, -3.4) : -3.75);
  }

  _buildHud() {
    const f = this.font;
    const s = this.screens.hud = new Screen("hud", { modal: false });
    this.hudPlate = s.add(new Panel({ w: 3.3, h: 1.5, cut: 0.34, fillA: 0.5, boost: 0.9, glow: 0.25, border: 0.022 }), 0, "fade");
    this.hudDirection = s.add(new Text(f, { face: "display", size: 0.4, text: "DOWN", color: INK, boost: 1.35, mono: true, track: 0.04 }), 0, "fade");
    this.hudGravityLabel = s.add(new Text(f, { face: "display", size: 0.13, text: "GRAVITY", color: CYAN, track: 0.12 }), 0, "fade");
    this.hudFlips = s.add(new Text(f, { face: "display", size: 0.2, text: "FLIPS 0 / 0", color: 0xa9b8d8, mono: true, track: 0.12 }), 0, "fade");
    this.hudShard = s.add(new Icon(ICON.shard, { size: 0.3, color: 0x7a8aa8, solid: 0 }), 0, "fade");
    this.hudBest = s.add(new Text(f, { face: "display", size: 0.16, color: DIM, mono: true, track: 0.16 }), 0, "fade");
    this.hudName = s.add(new Text(f, { face: "display", size: 0.24, color: INK, accent: CYAN, boost: 1.15, align: "left", track: 0.08 }), 0, "fade");
    this.btnMenu = s.add(new Button(f, { w: 0.9, h: 0.9, cut: 0.2, icon: ICON.pause, iconSize: 0.4, fillA: 0.55, onClick: () => this.pause() }), 0, "fade");
    this.btnRestart = s.add(new Button(f, { w: 0.9, h: 0.9, cut: 0.2, icon: ICON.restart, iconSize: 0.46, fillA: 0.55, onClick: () => this.game.restart() }), 0, "fade");
    this.btnUndo = s.add(new Button(f, { w: 1.8, h: 0.8, label: "UNDO", size: 0.2, fillA: 0.7, onClick: () => this.game.undo() }), 0, "fade");
    this.btnHint = s.add(new Button(f, { w: 1.8, h: 0.8, label: "HINT", size: 0.2, fillA: 0.7, onClick: () => this.showHint() }), 0, "fade");
    this.btnRetry = s.add(new Button(f, { w: 2.4, h: 0.8, label: "RETRY", size: 0.22, fillA: 0.8, onClick: () => this.game.restart() }), 0, "fade");
    this.btnRetry.userData.gone = true; this.btnRetry.enabled = false;
    this.failurePanel = s.add(new Panel({ w: 7.4, h: 1.25, cut: 0.2, fillA: 0.85, edge: RED, glow: 0.2 }), 0, "fade");
    this.failureText = s.add(new Text(f, { size: 0.23, color: INK, boost: 1.1 }), 0, "fade");
    this.previewText = s.add(new Text(f, { size: 0.19, color: INK, maxWidth: 8 }), 0, "fade");
    this.previewText.userData.gone = true;
    // In the turning room the walls keep their names ("RIGHT" is the wall that started on the right).
    // They are shown while the room is turned, or once a hint has used them. Order: down, left, up, right.
    this.room = null;            // set by the renderer each frame: where those walls are on screen
    this.wallNameK = 0;
    this.wallNames = ["DOWN", "LEFT", "UP", "RIGHT"].map((name) => {
      const label = s.add(new Text(f, { face: "display", size: 0.17, text: name, color: 0xa9b8d8, track: 0.16 }), 0, "fade");
      label.userData.a = 0;
      return label;
    });
    this.machineText = s.add(new Text(f, { face: "display", size: 0.17, color: GOLD, mono: true }), 0, "fade");
    this.failurePanel.userData.gone = this.failureText.userData.gone = true;
    this.debug = new Text(f, { size: 0.22, color: 0x9dffb0, align: "left", valign: "bottom" });
    this.debug.alpha = 0; this.scene.add(this.debug);
    this.shardPop = 0; this.hudScale = 1;
  }
  _layoutHud(vw) {
    const portrait = vw < 9.5;
    const k = this.hudScale = THREE.MathUtils.clamp(vw / 13, 0.62, 1);
    const top = VH / 2 - this.safeTop, L = -vw / 2 + this.safeSide, R = vw / 2 - this.safeSide;
    const sc = (o) => { o.scale.setScalar(k); return o; };
    place(sc(this.hudPlate), 0, top - 0.52 * k);
    place(sc(this.hudGravityLabel), 0, top - 0.19 * k);
    place(sc(this.hudDirection), 0, top - 0.55 * k);
    place(sc(this.hudFlips), -0.2 * k, top - 0.97 * k);
    place(sc(this.hudShard), 0, top - 0.97 * k);
    place(sc(this.hudBest), 0, top - 1.47 * k);
    place(sc(this.btnMenu), L + 0.7 * k, top - 0.68 * k);
    place(sc(this.btnRestart), R - 0.7 * k, top - 0.68 * k);
    this.hudName.align = portrait ? "center" : "left"; this.hudName._str = null; this.hudName.set(this._nameStr || "");
    if (portrait) place(sc(this.hudName), 0, top - 1.95 * k); else place(sc(this.hudName), L + 1.4 * k, top - 0.68 * k);
    place(sc(this.btnUndo), L + 1.05 * k, -VH / 2 + 0.62 * k);
    place(sc(this.btnHint), R - 1.05 * k, -VH / 2 + 0.62 * k);
    place(sc(this.btnRetry), 0, -VH / 2 + 0.62 * k);
    this.failureText.maxWidth = Math.min(vw - 1, 8 * k) / k;
    this.failureText._str = null;
    sc(this.failureText); sc(this.failurePanel); sc(this.machineText);
    place(this.failurePanel, 0, -VH / 2 + 1.85 * k);
    place(this.failureText, 0, -VH / 2 + 1.85 * k, 0.01);
    place(this.machineText, 0, -VH / 2 + 1.35 * k);
    this.previewText.maxWidth = Math.min(vw - 1, 10 * k) / k;
    this.previewText._str = null;
    sc(this.previewText); place(this.previewText, 0, -VH / 2 + 2.65 * k);
    for (const label of this.wallNames) sc(label);
    place(this.debug, L + 0.3, -VH / 2 + 0.3);
  }
  // ------------------------------------------------------------ layout
  resize(wPx, hPx) {
    if (!this.ready) return;
    const aspect = wPx / hPx;
    this.pxW = wPx; this.pxH = hPx;
    this.vw = VH * aspect;
    this.camera.aspect = aspect; this.camera.updateProjectionMatrix();
    const far = (CAM_Z + 8) / CAM_Z;
    this.backdrop.scale.set(this.vw * far * 1.1, VH * far * 1.1, 1);
    this.backdrop.material.uniforms.uAspect.value = aspect;
    // notches and rounded corners
    const inset = this._insets();
    this.safeTop = inset.top / hPx * VH; this.safeSide = Math.max(inset.left, inset.right) / hPx * VH;
    const portrait = this.portrait = aspect < 1;
    const fit = {
      menu: portrait ? [8, 13.4] : [13.5, 10.2], levels: portrait ? [9.2, 17.6] : [15.6, 9.6], how: portrait ? [8.6, 16.6] : [14, 9.6], win: portrait ? [8.2, 14] : [13.6, 9.2],
      pause: portrait ? [8.2, 18.6] : [13.5, 10], settings: portrait ? [8.6, 14.5] : [13.5, 9.6], reset: portrait ? [8.6, 10] : [13.5, 9.6], worldComplete: portrait ? [8.6, 13] : [13.5, 9.6],
    };
    for (const [name, [dw, dh]] of Object.entries(fit)) {
      const s = this.screens[name];
      s.root.scale.setScalar(Math.min(this.vw / dw, (VH - this.safeTop) / dh, 1.15));
      s.root.position.y = -this.safeTop / 2;
      s.layout(this.vw, portrait);
    }
    this._layoutHud(this.vw);
  }
  _insets() {
    if (!this._probe) {
      const d = this._probe = document.createElement("div");
      d.style.cssText = "position:fixed;visibility:hidden;pointer-events:none;top:0;left:0;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) 0 env(safe-area-inset-left,0px)";
      document.body.appendChild(d);
    }
    const cs = getComputedStyle(this._probe);
    return { top: parseFloat(cs.paddingTop) || 0, left: parseFloat(cs.paddingLeft) || 0, right: parseFloat(cs.paddingRight) || 0 };
  }

  // ------------------------------------------------------------ input
  _wireInput() {
    const c = this.canvas, inp = this.engine.input;
    const setPtr = (e) => {
      const r = c.getBoundingClientRect();
      this.ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
    };
    // The game's own input asks us first: a press on a button never becomes a swipe.
    inp.pointerFilter = (e) => {
      this.audio.resume();
      setPtr(e);
      this.focusVisible = false;
      const hit = this._hit(e.pointerType === "touch" ? 0.18 : 0);
      if (hit) {
        this.pressed = hit; hit.down = true; this._setHover(hit);
        if (hit.isSlider) {                      // a press on the bars sets the level and starts a drag
          const x = this._localX(hit);
          hit.dragging = x > hit.x0 - 0.45 && x < hit.x1 + 0.45;
          if (hit.dragging) hit.dragTo(x);
        }
        try { c.setPointerCapture(e.pointerId); } catch {}
        return true;
      }
      return !!(this.screen && this.screen.modal);
    };
    c.addEventListener("pointermove", (e) => {
      setPtr(e);
      if (this.pressed && this.pressed.isSlider) { if (this.pressed.dragging) this.pressed.dragTo(this._localX(this.pressed)); return; }
      if (e.pointerType === "touch" && !this.pressed) return;
      this.focusVisible = false;
      this._setHover(this._hit(e.pointerType === "touch" ? 0.18 : 0));
    });
    const up = (e, cancel) => {
      if (e.clientX !== undefined) setPtr(e);
      const b = this.pressed;
      this.pressed = null;
      if (b) {
        b.down = false;
        if (!cancel && !b.isSlider && this._hit(e.pointerType === "touch" ? 0.3 : 0.05) === b) this._activate(b);
      }
      if (e.pointerType === "touch") this._setHover(null);
    };
    c.addEventListener("pointerup", (e) => up(e, false));
    c.addEventListener("pointercancel", (e) => up(e, true));
    c.addEventListener("pointerleave", () => { if (!this.pressed) this._setHover(null); });

    inp.on("nav", (dir) => this._nav(dir));
    inp.on("accept", () => { const b = this.focus && this._buttons().includes(this.focus) ? this.focus : this._default(); if (b) { this.focus = b; this.focusVisible = true; this._activate(b); } });
    inp.on("back", () => { if (this.screen && this.screen.back) { this.audio.click(); this.screen.back(); } });
    inp.on("escape", () => this.pause());
    inp.on("hint", () => this.showHint());
  }
  // Pointer x in an item's own frame, in units.
  _localX(obj) {
    obj.updateWorldMatrix(true, false);
    return obj.worldToLocal(_v.set(this.ptr.x * this.vw / 2, this.ptr.y * VH / 2, 0)).x;
  }

  _buttons() {
    const list = [];
    if (this.screen) list.push(...this.screen.buttons);
    else if (this.screens.hud.on) list.push(...this.screens.hud.buttons);
    return list.filter((b) => !b.userData.gone && (b.enabled || b.def));
  }
  _default() {
    if (this.screen === this.screens.menu) return this.btnPlay;
    if (this.screen === this.screens.win) return this.btnNext;
    if (this.screen === this.screens.levels) return this.nextCell || this.lvBack;
    if (this.screen === this.screens.how) return this.howBack;
    if (this.screen === this.screens.pause) return this.btnResume;
    if (this.screen === this.screens.settings) return this.slMusic;
    if (this.screen === this.screens.reset) return this.btnResetCancel;
    if (this.screen === this.screens.worldComplete) return this.btnWorldNext;
    return null;
  }
  // Which button is under the pointer? `pad` grows the target, in units.
  _hit(pad = 0) {
    let found = null;
    for (const b of this._buttons()) {
      if (b.alpha < 0.5) continue;
      b.updateWorldMatrix(true, false);
      let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
      for (let i = 0; i < 4; i++) {
        _v.set((i & 1 ? 0.5 : -0.5) * b.w + (i & 1 ? pad : -pad), (i & 2 ? 0.5 : -0.5) * b.h + (i & 2 ? pad : -pad), 0).applyMatrix4(b.matrixWorld).project(this.camera);
        x0 = Math.min(x0, _v.x); x1 = Math.max(x1, _v.x); y0 = Math.min(y0, _v.y); y1 = Math.max(y1, _v.y);
      }
      if (this.ptr.x >= x0 && this.ptr.x <= x1 && this.ptr.y >= y0 && this.ptr.y <= y1) found = b;
    }
    return found;
  }
  _setHover(b) {
    if (b === this.hoverBtn) return;
    this.hoverBtn = b;
    this.canvas.style.cursor = b && b.enabled ? "pointer" : "";
    if (b && b.enabled) this.audio.hover();
    if (this.screen === this.screens.levels) this._levelInfo(b && b.def ? b : null);
  }
  _activate(b) {
    if (!b.enabled) return;
    this.audio.resume();
    if (b.isSlider) { b.set(b.value > 0 ? 0 : 0.7); return; }      // Enter on a level: mute / unmute
    this.audio.click();
    if (b.onClick) b.onClick();
  }
  _nav(dir) {
    const list = this._buttons().filter((b) => b.enabled);
    if (!list.length) return;
    if (!this.focusVisible || !list.includes(this.focus)) {
      this.focus = (this.hoverBtn && list.includes(this.hoverBtn)) ? this.hoverBtn : (this._default() || list[0]);
      this.focusVisible = true;
    } else if (this.focus.isSlider && (dir === "left" || dir === "right")) {
      this.focus.nudge(dir === "left" ? -1 : 1);
    } else {
      const d = { up: [0, 1], down: [0, -1], left: [-1, 0], right: [1, 0] }[dir];
      const from = this.focus.getWorldPosition(new THREE.Vector3());
      let best = null, bestScore = Infinity;
      for (const b of list) {
        if (b === this.focus) continue;
        const p = b.getWorldPosition(_v), dx = p.x - from.x, dy = p.y - from.y;
        const along = dx * d[0] + dy * d[1], across = Math.abs(dx * d[1]) + Math.abs(dy * d[0]);
        if (along < 0.15) continue;
        const score = along + across * 2.5;
        if (score < bestScore) { bestScore = score; best = b; }
      }
      if (best) { this.focus = best; this.audio.hover(); }
    }
    if (this.screen === this.screens.levels) this._levelInfo(this.focus.def ? this.focus : null);
  }

  // ------------------------------------------------------------ flow
  _set(name) {
    for (const s of Object.values(this.screens)) if (s.name !== "hud" && s.on && s.name !== name) s.hide();
    this.screen = name ? this.screens[name] : null;
    if (this.screen) this.screen.show();
    this.hoverBtn = null; this.pressed = null; this.focus = null;
    this.canvas.style.cursor = "";
  }
  _hud(on) { const h = this.screens.hud; if (on && !h.on) h.show(); else if (!on) h.hide(); }
  _firstUncleared() {
    const available = unlockedLevels(this.levels, this.save);
    return this.levels.find(level => available.has(level.id) && !this.save.isCleared(level.id)) || null;
  }
  _nextAvailable(id) {
    const available = unlockedLevels(this.levels, this.save);
    const index = this.levels.findIndex(level => level.id === id);
    return this.levels.slice(index + 1).find(level => available.has(level.id) && !this.save.isCleared(level.id)) || this._firstUncleared();
  }

  // True while a level is in progress (playing, paused, or just cleared).
  get inLevel() {
    const n = this.screen && this.screen.name;
    return (!n && this.screens.hud.on) || n === "pause" || n === "win" || n === "worldComplete" || (n === "settings" && this._settingsFrom === "pause");
  }
  _leaveLevel() {
    this.save.flush();
    this.game.tracking = false;
    this.game.paused = false;
    if (this.game.state === "play" || this.game.state === "dead") this.game.state = "menu";
  }

  pause() {
    const g = this.game;
    if (this.screen || !this.screens.hud.on || g.paused || (g.state !== "play" && g.state !== "dead")) return;
    g.paused = true;
    this.engine.input.setEnabled(false);
    this._hud(false); this._set("pause");
    this.pauseName.set(this._nameStr || "");
    this.btnPUndo.enabled = this.game.history.length > 0;
    this.btnPGhost.label.set(this.save.setting("ghost", false) ? "GHOST ON" : "GHOST OFF");
    this.pauseHintText = this.game.usedUndo ? "Practice run. Restart to earn the par star or a personal best." : "Undo restores your last flip. Hints reveal one step at a time.";
    this._layoutPause(this.vw, this.portrait);
    this.save.flush();
    this.audio.pause(true);
  }
  resume() {
    if (!this.game.paused) return;
    this.game.paused = false;
    this._set(null); this._hud(true);
    this.engine.input.setEnabled(true);
    this.audio.pause(false);
  }
  showSettings() {
    this._settingsFrom = this.screen === this.screens.pause ? "pause" : "menu";
    this._hud(false); this._set("settings");
    this.slMusic.set(this.audio.vol.music, true); this.slSfx.set(this.audio.vol.sfx, true);
  }
  _settingsBack() {
    if (this._settingsFrom === "pause" && this.game.paused) this._set("pause"); else this.showMenu();
  }

  showMenu() {
    this._leaveLevel();
    this._hud(false); this._set("menu");
    const have = this.save.totalStars(), all = this.levels.length * 3;
    this.menuStarText.set(`${have} / ${all}`);
    const w = 0.34 + 0.18 + this.menuStarText.w;
    this.menuStarIcon.position.x = -w / 2 + 0.17; this.menuStarText.position.x = -w / 2 + 0.52;
    this.menuStars.userData.gone = !have;
    this.btnPlay.label.set(this.levels.every(l => this.save.isCleared(l.id)) ? (nextStarLevel(this.levels, this.save) ? "HUNT STARS" : "REPLAY") : have ? "CONTINUE" : "PLAY");
    this.engine.input.setEnabled(false);
    this.game.state = "menu";
    const next = this._firstUncleared() || nextStarLevel(this.levels, this.save) || this.levels[0];
    this.audio.preloadWorld(next.world);
  }
  showHow() { this._hud(false); this._set("how"); }
  showLevels() {
    this._leaveLevel();
    this._hud(false);
    this._refreshLevels();
    this._set("levels");
    this.resize(this.pxW, this.pxH);
    this._levelInfo(null);
    this.engine.input.setEnabled(false);
  }
  startLevel(def) {
    this.completion = null;
    this._set(null); this._hud(true);
    this._nameStr = def.name.toUpperCase().replace(/^LAB (\S+)\s*\S\s*/, "^LAB $1^   ");
    this.hudName._str = null; this.hudName.set(this._nameStr);
    this.engine.input.setEnabled(true);
    this.game.load(def);
    this.game.startTracking();
    this.pauseHintText = "";
  }
  _replay() { this._set(null); this._hud(true); this.engine.input.setEnabled(true); this.game.restart(); }
  _next() {
    if (this.completion) { this._showWorldComplete(); return; }
    const next = this._nextAvailable(this.game.def.id);
    if (next) this.startLevel(next); else this.showLevels();
  }
  onShard() { this.shardPop = 1; }

  showWin(info) {
    clearTimeout(this._winTimer);
    this._winTimer = setTimeout(() => {
      if (this.game.state !== "win") return;
      this._hud(false);
      const best = this.save.getBest(info.id, this.game.def.revision || 1);
      const rows = [
        [true, "CLEARED", "lab complete"],
        [info.allShards, "SHARD", info.allShards ? "collected" : "missed"],
        [info.underPar, `PAR ${info.par}`, info.usedUndo ? "practice run" : !info.allShards ? "bring the shard" : `shard in ${info.flips} flips`],
      ];
      this.winStars.forEach((w, i) => {
        const [on, head, sub] = rows[i];
        w.on = on; w.rang = false;
        w.star.material = on ? this.winGold : this.winDull;
        w.head.set(head); w.head.setColor(on ? GOLD : 0x8794b4, on ? 1.4 : 1);
        w.sub.set(sub);
      });
      this.winStats.set(`TIME ^${info.time.toFixed(2)}s^      BEST ^${best != null ? best.toFixed(2) + "s" : "—"}^      FLIPS ^${info.flips}^`);
      this.winAdvice.set(replayAdvice(this.game.def, this.save, info));
      this.completion = worldCompletion(this.levels, this.save, info);
      const after = this._nextAvailable(info.id);
      const last = !after;
      if (after) this.audio.preloadWorld(after.world);
      this.btnNext.label.set(this.completion ? "WORLD COMPLETE" : last ? "ALL LABS" : "NEXT LAB");
      this._set("win");
      this.engine.input.setEnabled(false);
    }, 600);
  }

  loaded() { this.screens.loading.hide(); }

  // ------------------------------------------------------------ per frame
  update(dt) {
    if (!this.ready) return;
    clock.value += dt;
    const t = clock.value, g = this.game;
    this.ptrS.x = damp(this.ptrS.x, this.ptr.x, 6, dt); this.ptrS.y = damp(this.ptrS.y, this.ptr.y, 6, dt);
    const scr = this.screen;
    this.dim = damp(this.dim, scr ? scr.dim : 0, 7, dt);
    this.backdrop.material.uniforms.uAlpha.value = this.dim;
    this.backdrop.visible = this.dim > 0.004;
    this.sweep.position.set(Math.sin(t * 0.7) * 7, 2.5 + Math.cos(t * 0.9) * 2, 4.5);

    for (const s of this.screenList) s.update(dt);

    // buttons: hover / focus / press
    const activeScreen = this.screen || (this.screens.hud.on ? this.screens.hud : null);
    _v.set(this.ptr.x * this.vw / 2, this.ptr.y * VH / 2, 0);
    for (const s of this.screenList) {
      if (!s.root.visible) continue;
      for (const b of s.buttons) {
        const live = s === activeScreen && !b.userData.gone && (b.enabled || b.def);
        b.hovered = live && (b === this.hoverBtn || (this.focusVisible && b === this.focus));
        if (!live) b.down = false;
        // Only pointer tilt needs a local-space conversion. Cold controls still
        // tick so press/hover transitions settle; sliders do not use pointer tilt.
        if (!b.isSlider && (b.hovered || b.down || b.hot > 0.001)) {
          const p = b.worldToLocal(_buttonPoint.copy(_v));
          b.tick(dt, p.x, p.y);
        } else b.tick(dt, 0, 0);
      }
    }

    const L = this.screens.loading;
    if (L.root.visible) {
      this.loadRings[0].rotation.set(t * 1.3, t * 0.7, 0);
      this.loadRings[1].rotation.set(t * -0.9, 0, t * 1.6);
      this.loadRings[2].rotation.set(0, t * 2.1, t * -1.2);
    }

    const M = this.screens.menu;
    if (M.root.visible) {
      // the title leans with the pointer; FLIP lives up to its name
      this.title.rotation.y = this.ptrS.x * 0.22 + Math.sin(t * 0.5) * 0.05;
      this.title.rotation.x = -this.ptrS.y * 0.14 + Math.sin(t * 0.37) * 0.03;
      this.wGrav.letters.forEach((m, i) => { m.position.y = Math.sin(t * 1.5 - i * 0.55) * 0.06; m.rotation.x = Math.sin(t * 1.5 - i * 0.55 + 1) * 0.09; });
      this.wLab.letters.forEach((m, i) => { m.position.y = Math.sin(t * 1.5 - 2 - i * 0.55) * 0.05; });
      this.flipClock += dt;
      const upsideDown = Math.round(this.flipTarget / Math.PI) % 2 === 1;
      if (this.flipClock > (upsideDown ? 1.3 : 3.8)) { this.flipClock = 0; this.flipTarget += Math.PI; }
      this.wFlip.letters.forEach((m, i) => { m.rotation.x = damp(m.rotation.x, this.flipTarget, 9 - i * 1.3, dt); });
    }

    const P = this.screens.pause;
    if (P.root.visible) {
      this.pauseTitle.rotation.y = this.ptrS.x * 0.18 + Math.sin(t * 0.5) * 0.04;
      this.pauseTitle.rotation.x = -this.ptrS.y * 0.1;
      this.pauseTitle.letters.forEach((m, i) => { m.position.y = Math.sin(t * 1.3 - i * 0.6) * 0.045; });
    }
    const S = this.screens.settings;
    if (S.root.visible) {
      const tr = this.audio.nowPlaying;
      this.setNow.set(this.audio.vol.music <= 0 ? "MUSIC OFF" : tr ? `NOW PLAYING   ^${tr.title.toUpperCase()}^` : "");
    }

    const W = this.screens.win;
    if (W.root.visible) {
      this.winTitle.rotation.y = this.ptrS.x * 0.18;
      this.winTitle.rotation.x = -this.ptrS.y * 0.1 + (1 - easeOut(W.t / 0.6)) * -1.6;
      this.winTitle.letters.forEach((m, i) => { m.position.y = Math.sin(t * 2 - i * 0.6) * 0.05; });
      this.winStars.forEach((w, i) => {
        const a = sat((W.t - (0.3 + i * 0.26)) / 0.55);
        w.star.rotation.y = (1 - easeOut(a)) * -7 + Math.sin(t * 1.4 + i) * (w.on ? 0.35 : 0.12);
        w.star.rotation.x = Math.sin(t * 1.1 + i * 2) * 0.12;
        if (W.on && !w.rang && a > 0.45) { w.rang = true; if (w.on) this.audio.star(i); }
      });
    }

    const C = this.screens.worldComplete;
    if (C.root.visible) {
      this.worldTrophy.rotation.y = Math.sin(t * 1.3) * 0.4;
      this.worldTrophy.rotation.z = Math.sin(t * 0.9) * 0.08;
      this.worldTitle.letters.forEach((m, i) => { m.position.y = Math.sin(t * 1.6 - i * 0.5) * 0.035; });
    }

    const H = this.screens.hud;
    if (H.root.visible && g.def) {
      const gravity = gravityCue(g);
      this.hudDirection.set(gravity.selected);
      this.hudGravityLabel.set(g.player.flipFlash > 0 ? "GRAVITY SET" : "GRAVITY");
      this.hudDirection.setColor(g.player.flipFlash > 0 ? CYAN : INK, 1.15);
      // wall names ride round with the room
      const room = this.room, named = !!room && room.on && (room.turned || g.hintStep > 0) && g.state !== "win";
      this.wallNameK = damp(this.wallNameK, named ? 1 : 0, 7, dt);
      this.wallNames.forEach((label, i) => {
        const floor = !!room && i === room.floor, ks = this.hudScale;
        let x = 0, y = 0, clear = 1;
        if (room) {
          x = room.marks[i].x * this.vw / 2; y = room.marks[i].y * VH / 2;
          // stay out of the readout at the top of the screen, and off the status line at the bottom
          if (Math.abs(x) < 2 * ks && y > VH / 2 - this.safeTop - 1.8 * ks) clear = 0;
          const status = -VH / 2 + 1.35 * ks;
          if (Math.abs(x) < 2.6 * ks && Math.abs(y - status) < 0.3 * ks) y = status - 0.38 * ks;
          label.userData.b.set(x, y, 0);
        }
        label.userData.a = this.wallNameK * (floor ? 1 : 0.55) * clear;
        label.setColor(floor ? CYAN : 0xa9b8d8, floor ? 1.5 : 1);
      });
      this.previewText.userData.gone = !g.previewDir || !this.preview;
      if (!this.previewText.userData.gone) this.previewText.set("PREVIEW: " + previewLabel(this.preview.outcome));
      const dead = g.state === "dead";
      this.btnRetry.enabled = dead;
      this.btnRetry.userData.gone = !dead;
      this.failurePanel.userData.gone = this.failureText.userData.gone = !dead;
      this.machineText.userData.gone = dead;
      if (dead) {
        const cause = { laser: "LASER HIT", spike: "SPIKE HIT", void: "OUT OF BOUNDS" }[g.deathInfo?.cause] || "TRY AGAIN";
        const detail = g.history.length ? "Undo the last flip, or retry. Enter / A: retry" : "Retrying...";
        this.failureText.set(cause + "\n" + detail);
        this.failurePanel.resize(Math.min(this.vw / this.hudScale - 0.8, this.failureText.w + 0.8), this.failureText.h + 0.5);
      } else {
        const circuit = circuitState(g);
        let status = circuit?.text || "";
        this.machineText.setColor(circuit?.ready ? 0x7cebde : GOLD, 1);
        let delay = 0;
        for (const o of g.dynObjs) if (o.pendingGravity) delay = Math.max(delay, o.desyncTimer);
        if (delay > 0) status += (status ? "\n" : "") + `OBJECT FLIP IN ${(Math.ceil(delay * 10) / 10).toFixed(1)}s`;
        this.machineText.set(status);
      }
      this.btnUndo.enabled = g.history.length > 0 && ["play", "dead"].includes(g.state);
      const over = g.usedUndo || g.flips > g.def.par;
      this.hudFlips.set(g.usedUndo ? `PRACTICE  ${g.flips} FLIPS` : `FLIPS ${g.flips} / ${g.def.par}`);
      this.hudFlips.setColor(over ? RED : 0xa9b8d8, over ? 1.3 : 1);
      const k = this.hudScale, has = g.shardsTotal > 0, got = has && g.shards >= g.shardsTotal;
      const nameSpace = this.vw < 9.5 ? this.vw - this.safeSide * 2 : -this.hudName.userData.b.x - 1.8 * k;
      this.hudName.scale.setScalar(Math.min(k, Math.max(0.1, nameSpace) / Math.max(0.1, this.hudName.w)));
      const fw = this.hudFlips.w * k, gapW = has ? 0.42 * k : 0;
      this.hudFlips.userData.b.x = -gapW / 2; this.hudShard.userData.b.x = fw / 2 + gapW / 2 - 0.02;
      this.hudShard.userData.gone = !has;
      this.hudShard.solid = got ? 1 : 0;
      this.hudShard.setColor(got ? GOLD : 0x7a8aa8, got ? 1.8 : 1);
      this.shardPop = Math.max(0, this.shardPop - dt * 2.5);
      this.hudShard.scale.setScalar(k * (1 + Math.sin(this.shardPop * Math.PI) * 0.9));
      this.hudShard.rotation.z = this.shardPop * 3;
      const best = this.save.getBest(g.def.id, g.def.revision || 1);
      const run = this.save.getRun(g.def.id, g.def.revision || 1);
      this.hudBest.set((gravity.field ? `FIELD ${gravity.effective} | ` : "") + `${g.elapsed.toFixed(1)}s` + (run ? ` | BEST ${run.flips}` : ""));
      this.hudBest.setColor(gravity.field ? 0xe388ff : DIM, 1);
    }

    const dbg = this.engine.debug && this.debugText;
    this.debug.alpha = dbg ? 1 : 0;
    if (dbg) this.debug.set(this.debugText);
  }
}

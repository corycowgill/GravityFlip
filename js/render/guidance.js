// Readable machinery cues and optional practice aids.
import * as THREE from "three";
import { TILE, COLS } from "../tiles.js";
import { wx, wy } from "./levelview.js";

export class Guidance {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.matrix = new THREE.Matrix4();
    this.amber = new THREE.Color(0xffd16d);
    this.green = new THREE.Color(0x7cebde);
    this.dim = new THREE.Color(0x40506a);
    this.circle = Array.from({ length: 33 }, (_, i) => {
      const angle = Math.PI / 2 + i * Math.PI / 16;
      return [Math.cos(angle), Math.sin(angle)];
    });
    this.dots = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.055, 6, 4),
      new THREE.MeshBasicMaterial({ color: 0x7cebde, depthTest: false, transparent: true, opacity: 0.8 }),
      48,
    );
    this.dots.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dots.count = 0;
    this.dots.frustumCulled = false;
    this.group.add(this.dots);
    this.end = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.25, 24),
      new THREE.MeshBasicMaterial({ color: 0x7cebde, depthTest: false }));
    this.group.add(this.end);
    this.ghost = new THREE.Mesh(new THREE.BoxGeometry(0.69, 0.69, 0.69),
      new THREE.MeshBasicMaterial({ color: 0xffd16d, transparent: true, opacity: 0.28, wireframe: true, depthTest: false }));
    this.group.add(this.ghost);
    this.lines = new THREE.LineSegments(new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.6, depthTest: false }));
    this.positions = new Float32Array(12288);
    this.colors = new Float32Array(12288);
    this.lines.geometry.setAttribute("position", new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.lines.geometry.setAttribute("color", new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage));
    this.lines.frustumCulled = false;
    this.group.add(this.lines);
    this.previewClock = 0;
    this.wires = [];
  }

  _segment(ax, ay, bx, by, color, z = 0.8) {
    let offset = this.count * 3;
    if (offset + 6 > this.positions.length) return;
    this.positions[offset] = ax; this.positions[offset + 1] = ay; this.positions[offset + 2] = z;
    this.positions[offset + 3] = bx; this.positions[offset + 4] = by; this.positions[offset + 5] = z;
    for (let i = 0; i < 2; i++, offset += 3) {
      this.colors[offset] = color.r; this.colors[offset + 1] = color.g; this.colors[offset + 2] = color.b;
    }
    this.count += 2;
  }

  _ring(x, y, radius, fraction, color, z = 0.8) {
    const last = Math.ceil(fraction * 32);
    for (let i = 0; i < last; i++) {
      const a = this.circle[i], b = this.circle[i + 1];
      const partial = i + 1 > fraction * 32;
      const angle = Math.PI / 2 + fraction * Math.PI * 2;
      const bx = partial ? Math.cos(angle) : b[0], by = partial ? Math.sin(angle) : b[1];
      this._segment(x + a[0] * radius, y + a[1] * radius, x + bx * radius, y + by * radius, color, z);
    }
  }

  update(game, dt) {
    this.group.visible = game.state === "play" || game.state === "dead";
    if (!this.group.visible) return;
    this.previewClock -= dt;
    const dir = game.previewDir, p = game.player;
    const staticWorld = !game.lasers.length && !game.dynObjs.length && !game.level.doors?.length;
    const stationary = staticWorld && p.grounded && !p.bufferDir && Math.abs(p.vx) < 0.01 && Math.abs(p.vy) < 0.01;
    const sameStart = stationary && this.previewX === p.x && this.previewY === p.y && this.previewGravity === p.gravity;
    if (dir && (dir !== this.lastDir || game.level !== this.lastLevel || (this.previewClock <= 0 && !sameStart))) {
      this.prediction = game.preview(dir);
      this.previewClock = 0.08;
      this.previewX = p.x; this.previewY = p.y; this.previewGravity = p.gravity;
      this.dots.count = Math.min(48, this.prediction.points.length);
      for (let i = 0; i < this.dots.count; i++) {
        const point = this.prediction.points[i];
        this.matrix.makeTranslation(wx(point[0]), wy(point[1]), 0.8);
        this.dots.setMatrixAt(i, this.matrix);
      }
      this.dots.instanceMatrix.needsUpdate = true;
      const end = this.prediction.points.at(-1);
      this.end.position.set(wx(end[0]), wy(end[1]), 0.8);
      const color = this.prediction.danger ? 0xff5c6b : 0x7cebde;
      this.end.material.color.setHex(color);
      this.dots.material.color.setHex(color);
    }
    this.lastDir = dir; this.lastLevel = game.level;
    this.end.visible = !!dir && !!this.prediction;
    this.dots.visible = this.end.visible;

    const run = game.ghost;
    this.ghost.visible = !!run?.samples?.length && !!game.save?.setting("ghost", false) && game.state === "play";
    if (this.ghost.visible) {
      const samples = run.samples;
      let low = 0, high = samples.length - 1;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (samples[mid][0] <= game.elapsed) low = mid;
        else high = mid - 1;
      }
      const a = samples[low], b = samples[Math.min(low + 1, samples.length - 1)];
      const k = b[0] > a[0] ? THREE.MathUtils.clamp((game.elapsed - a[0]) / (b[0] - a[0]), 0, 1) : 0;
      this.ghost.position.set(wx(a[1] + (b[1] - a[1]) * k + p.w / 2), wy(a[2] + (b[2] - a[2]) * k + p.h / 2), 0.8);
      this.ghost.rotation.z = THREE.MathUtils.degToRad(a[3] + (b[3] - a[3]) * k);
      this.ghost.visible = game.elapsed <= samples.at(-1)[0] + 0.15;
    }

    // Circuit geometry is static for a room. Its active color changes with the plates.
    if (this.wireLevel !== game.level || this.plateCount !== game.level.plates?.length) {
      this.wireLevel = game.level; this.plateCount = game.level.plates?.length;
      this.wires.length = 0;
      for (const plate of game.level.plates || []) {
        const ax = wx((plate % COLS + 0.5) * TILE), ay = wy((Math.floor(plate / COLS) + 0.5) * TILE);
        for (const door of game.level.doors || []) {
          const bx = wx((door % COLS + 0.5) * TILE), by = wy((Math.floor(door / COLS) + 0.5) * TILE);
          this.wires.push({ plate, ax, ay, bx, by });
        }
      }
    }
    this.count = 0;
    for (const wire of this.wires) {
      const color = game._activePlates.has(wire.plate) ? this.green : this.dim;
      this._segment(wire.ax, wire.ay, wire.ax, wire.by, color);
      this._segment(wire.ax, wire.by, wire.bx, wire.by, color);
    }
    for (const o of game.dynObjs) {
      if (!o.pendingGravity || o.desyncTimer <= 0) continue;
      const fraction = THREE.MathUtils.clamp(o.desyncTimer / (game.level.desync?.delay || 0.35), 0, 1);
      this._ring(wx(o.x + o.w / 2), wy(o.y + o.h / 2), 0.7, fraction, this.amber);
    }
    for (const laser of game.lasers) {
      if (!laser.active) continue;
      const end = game._effectiveLaserEnd(laser);
      if (end.blocked) this._ring(wx(end.x), wy(end.y), 0.3, 1, this.green, 0.9);
    }
    this.lines.visible = this.count > 0;
    this.lines.geometry.setDrawRange(0, this.count);
    for (const attribute of Object.values(this.lines.geometry.attributes)) {
      attribute.clearUpdateRanges();
      if (this.count) attribute.addUpdateRange(0, this.count * 3);
      attribute.needsUpdate = true;
    }
  }
}

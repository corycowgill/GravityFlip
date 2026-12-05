// Readable machinery cues and optional practice aids.
import * as THREE from "three";
import { TILE, COLS, ROWS } from "../tiles.js";

const position = (x, y, z = 0.8) => new THREE.Vector3(x / TILE - COLS / 2, ROWS / 2 - y / TILE, z);

export class Guidance {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.matrix = new THREE.Matrix4();
    this.dots = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.055, 6, 4),
      new THREE.MeshBasicMaterial({ color: 0x7cebde, depthTest: false, transparent: true, opacity: 0.8 }),
      48,
    );
    this.dots.count = 0;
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
    this.lines.geometry.setAttribute("position", new THREE.BufferAttribute(this.positions, 3));
    this.lines.geometry.setAttribute("color", new THREE.BufferAttribute(this.colors, 3));
    this.group.add(this.lines);
    this.previewClock = 0;
  }

  update(game, dt) {
    this.group.visible = game.state === "play" || game.state === "dead";
    if (!this.group.visible) return;
    this.previewClock -= dt;
    const dir = game.previewDir;
    if (dir && (this.previewClock <= 0 || dir !== this.lastDir || game.level !== this.lastLevel)) {
      this.prediction = game.preview(dir);
      this.previewClock = 0.08;
    }
    this.lastDir = dir;
    this.lastLevel = game.level;
    this.end.visible = !!dir && !!this.prediction;
    this.dots.count = dir && this.prediction ? Math.min(48, this.prediction.points.length) : 0;
    for (let i = 0; i < this.dots.count; i++) {
      const [x, y] = this.prediction.points[i];
      this.matrix.makeTranslation(...position(x, y).toArray());
      this.dots.setMatrixAt(i, this.matrix);
    }
    this.dots.instanceMatrix.needsUpdate = true;
    if (this.end.visible) {
      const [x, y] = this.prediction.points.at(-1);
      this.end.position.copy(position(x, y));
      const color = this.prediction.danger ? 0xff5c6b : 0x7cebde;
      this.end.material.color.setHex(color);
      this.dots.material.color.setHex(color);
    }

    const run = game.ghost;
    this.ghost.visible = !!run?.samples?.length && !!game.save?.setting("ghost", false) && game.state === "play";
    if (this.ghost.visible) {
      const samples = run.samples;
      // Binary search keeps long replays cheap.
      let low = 0, high = samples.length - 1;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (samples[mid][0] <= game.elapsed) low = mid;
        else high = mid - 1;
      }
      const a = samples[low], b = samples[Math.min(low + 1, samples.length - 1)];
      const k = b[0] > a[0] ? THREE.MathUtils.clamp((game.elapsed - a[0]) / (b[0] - a[0]), 0, 1) : 0;
      this.ghost.position.copy(position(a[1] + (b[1] - a[1]) * k + game.player.w / 2, a[2] + (b[2] - a[2]) * k + game.player.h / 2));
      this.ghost.rotation.z = THREE.MathUtils.degToRad(a[3] + (b[3] - a[3]) * k);
      this.ghost.visible = game.elapsed <= samples.at(-1)[0] + 0.15;
    }

    let count = 0;
    const segment = (a, b, color) => {
      if ((count + 2) * 3 > this.positions.length) return;
      for (const p of [a, b]) {
        this.positions.set(p.toArray(), count * 3);
        this.colors.set(color.toArray(), count * 3);
        count++;
      }
    };
    const amber = new THREE.Color(0xffd16d), green = new THREE.Color(0x7cebde), dim = new THREE.Color(0x40506a);
    // Every plate belongs to the shared door circuit in the simulation.
    for (const plate of game.level.plates || []) {
      const a = position((plate % COLS + 0.5) * TILE, (Math.floor(plate / COLS) + 0.5) * TILE);
      const color = game._activePlates.has(plate) ? green : dim;
      for (const door of game.level.doors || []) {
        const b = position((door % COLS + 0.5) * TILE, (Math.floor(door / COLS) + 0.5) * TILE);
        const corner = new THREE.Vector3(a.x, b.y, a.z);
        segment(a, corner, color); segment(corner, b, color);
      }
    }
    for (const o of game.dynObjs) {
      if (!o.pendingGravity || o.desyncTimer <= 0) continue;
      const center = position(o.x + o.w / 2, o.y + o.h / 2);
      const fraction = THREE.MathUtils.clamp(o.desyncTimer / (game.level.desync?.delay || 0.35), 0, 1);
      for (let i = 0; i < Math.ceil(32 * fraction); i++) {
        const a = Math.PI / 2 + i * Math.PI / 16, b = Math.min(Math.PI / 2 + (i + 1) * Math.PI / 16, Math.PI / 2 + fraction * Math.PI * 2);
        segment(center.clone().add(new THREE.Vector3(Math.cos(a) * 0.7, Math.sin(a) * 0.7, 0)),
          center.clone().add(new THREE.Vector3(Math.cos(b) * 0.7, Math.sin(b) * 0.7, 0)), amber);
      }
    }
    // A bright ring identifies the physical end of a shielded beam.
    for (const laser of game.lasers) {
      if (!laser.active) continue;
      const end = game._effectiveLaserEnd(laser);
      if (!end.blocked) continue;
      const center = position(end.x, end.y, 0.9);
      for (let i = 0; i < 16; i++) {
        const a = i * Math.PI / 8, b = (i + 1) * Math.PI / 8;
        segment(center.clone().add(new THREE.Vector3(Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0)),
          center.clone().add(new THREE.Vector3(Math.cos(b) * 0.3, Math.sin(b) * 0.3, 0)), green);
      }
    }
    this.lines.geometry.setDrawRange(0, count);
    this.lines.geometry.attributes.position.needsUpdate = true;
    this.lines.geometry.attributes.color.needsUpdate = true;
    this.lines.frustumCulled = false;
    this.dots.frustumCulled = false;
  }
}

// Readable machinery cues and optional practice aids.
import * as THREE from "three";
import { gravityCue, motionCue } from "../gravity-cue.js";
import { T } from "../tiles.js";
import { GeometryCache } from "./geometry-cache.js";
import { CircuitFeedback } from "../circuit.js";
import { TILE, COLS, ROWS } from "../tiles.js";
import { wx, wy } from "./levelview.js";

// Fixed marker shapes share one small buffer; no geometry allocation during previews.
const PREVIEW_MARKERS = {
  landing: [[-.25,0,.25,0],[-.25,0,-.25,.15],[.25,0,.25,.15]],
  bounce: [[-.25,-.1,0,.2],[0,.2,.25,-.1],[-.25,.15,0,.45],[0,.45,.25,.15]],
  "glass-break": [[0,.3,.25,0],[.25,0,0,-.3],[0,-.3,-.25,0],[-.25,0,0,.3],[-.3,-.3,.3,.3]],
  "glass-block": [[0,.3,.25,0],[.25,0,0,-.3],[0,-.3,-.25,0],[-.25,0,0,.3],[-.3,-.3,.3,.3],[-.3,.3,.3,-.3]],
  cutoff: [[-.3,0,-.2,0],[-.05,0,.05,0],[.2,0,.3,0]],
  danger: [[-.25,-.25,.25,.25],[-.25,.25,.25,-.25]],
  win: [[-.25,0,-.05,-.2],[-.05,-.2,.3,.25]],
};

export class Guidance {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.matrix = new THREE.Matrix4();
    this.amber = new THREE.Color(0xffd16d);
    this.green = new THREE.Color(0x7cebde);
    this.red = new THREE.Color(0xff5c6b);
    this.field = new THREE.Color(0xe388ff);
    this.dim = new THREE.Color(0x40506a);
    this.trace = new THREE.Color();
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
    this.endMark = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({color:0x7cebde,depthTest:false}));
    this.endMark.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(48),3));
    this.endMark.frustumCulled = false;
    this.group.add(this.endMark);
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
    this.circuit = new CircuitFeedback();
    this.geometryCache = new GeometryCache();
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

  _arrow(x, y, dx, dy, size, color) {
    const tx = x + dx * size, ty = y + dy * size;
    this._segment(x - dx * size, y - dy * size, tx, ty, color);
    this._segment(tx, ty, x + dy * size * 0.6, y - dx * size * 0.6, color);
    this._segment(tx, ty, x - dy * size * 0.6, y + dx * size * 0.6, color);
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
      this.endMark.position.copy(this.end.position);
      this.endMark.material.color.setHex(this.prediction.outcome === "glass-block" ? 0xffd16d : color);
      const lines = PREVIEW_MARKERS[this.prediction.outcome] || PREVIEW_MARKERS.landing;
      const positions=this.endMark.geometry.attributes.position;
      lines.forEach(([ax,ay,bx,by],i)=>{positions.setXYZ(i*2,ax,ay,0);positions.setXYZ(i*2+1,bx,by,0)});
      positions.needsUpdate=true;this.endMark.geometry.setDrawRange(0,lines.length*2);
    }
    this.lastDir = dir; this.lastLevel = game.level;
    this.end.visible = !!dir && !!this.prediction;
    this.dots.visible = this.end.visible;
    this.endMark.visible = this.end.visible;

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

    // A brief trace explains changes; steady brackets show the shared gate state.
    const circuit = this.circuit.update(game, dt);
    if (!this.geometryCache.dirty(game, circuit, this.circuit.pulse)) return;
    this.count = 0;
    const gravity = gravityCue(game), direction = gravity.vector;
    const px = wx(p.x + p.w / 2), py = wy(p.y + p.h / 2);
    this._arrow(px + direction.x * .95, py - direction.y * .95,
      direction.x, -direction.y, .28, gravity.field ? this.field : this.green);
    const motion = motionCue(p);
    if (motion && game.state === "play") {
      // An amber tail points along actual motion; the cyan/purple arrow is force.
      this._segment(px-motion.x*(motion.length+.45),py-motion.y*(motion.length+.45),px-motion.x*.45,py-motion.y*.45,this.amber);
      this._arrow(px-motion.x*.65,py-motion.y*.65,motion.x,motion.y,.18,this.amber);
    }
    // In the opening lessons, mark which solid wall is currently the floor.
    if (game.def.world === 1) for (let y=0;y<ROWS;y++) for (let x=0;x<COLS;x++) {
      if (game.level.getTile(x,y)!==T.SOLID) continue;
      const nx=x-p.gravity.x, ny=y-p.gravity.y;
      const tile=game.level.getTile(nx,ny);
      if (tile!==T.EMPTY && tile!==T.SHARD && tile!==T.EXIT) continue;
      const cx=wx((x+.5-p.gravity.x*.51)*TILE), cy=wy((y+.5-p.gravity.y*.51)*TILE);
      this._segment(cx-p.gravity.y*.4,cy-p.gravity.x*.4,cx+p.gravity.y*.4,cy+p.gravity.x*.4,this.green);
    }
    if (circuit) {
      for (const plate of circuit.plates) {
        const x = wx((plate % COLS + .5) * TILE), y = wy((Math.floor(plate / COLS) + .5) * TILE);
        const active = game._activePlates.has(plate);
        const color = active ? (circuit.ready ? this.green : this.amber) : this.dim;
        this._ring(x, y, .34, 1, color);
        if (active) {
          this._segment(x - .16, y, x - .03, y - .12, color);
          this._segment(x - .03, y - .12, x + .2, y + .15, color);
        }
        if (this.circuit.pulse > 0) for (const door of circuit.doors) {
          const dx = (door.left + door.right) / 2 - COLS / 2;
          const dy = ROWS / 2 - (door.top + door.bottom) / 2;
          this.trace.copy(color).multiplyScalar(this.circuit.pulse / .8);
          this._segment(x, y, x, dy, this.trace);
          this._segment(x, dy, dx, dy, this.trace);
        }
      }
      for (const door of circuit.doors) {
        const left = door.left - COLS / 2 - .12, right = door.right - COLS / 2 + .12;
        const top = ROWS / 2 - door.top + .12, bottom = ROWS / 2 - door.bottom - .12;
        const color = circuit.ready ? this.green : circuit.pressed ? this.amber : this.dim;
        const arm = .2 + .1 * this.circuit.pulse / .8;
        for (const [x,sx] of [[left,1],[right,-1]]) for (const [y,sy] of [[top,-1],[bottom,1]]) {
          this._segment(x, y, x + sx * arm, y, color);
          this._segment(x, y, x, y + sy * arm, color);
        }
        // One slot per plate. Filled slots match pressed plates; empty slots are outlines.
        circuit.plates.forEach((plate,i) => {
          const x = (left + right) / 2 + (i - (circuit.total - 1) / 2) * .3, y = top + .2;
          this._segment(x - .1, y - .06, x + .1, y - .06, color);
          this._segment(x - .1, y + .06, x + .1, y + .06, color);
          if (game._activePlates.has(plate)) this._segment(x - .1, y, x + .1, y, color);
          else { this._segment(x - .1, y - .06, x - .1, y + .06, color); this._segment(x + .1, y - .06, x + .1, y + .06, color); }
        });
      }
    }
    for (const o of game.dynObjs) {
      if (!o.pendingGravity || o.desyncTimer <= 0) continue;
      const fraction = THREE.MathUtils.clamp(o.desyncTimer / (game.level.desync?.delay || 0.35), 0, 1);
      const x = wx(o.x + o.w / 2), y = wy(o.y + o.h / 2);
      this._ring(x, y, 0.7, fraction, this.amber);
      if (o.commandFlash > 0) this._ring(x, y, .83, 1, this.green);
      this._arrow(x, y, o.pendingGravity.x, -o.pendingGravity.y, 0.3, this.amber);
    }
    for (const laser of game.lasers) {
      if (!laser.active) continue;
      const end = game._effectiveLaserEnd(laser);
      if (end.blocked) this._ring(wx(end.x), wy(end.y), 0.3, 1, this.green, 0.9);
    }
    for (const zone of game.level.gravityZones || []) {
      const left = zone.x - COLS / 2, top = wy(zone.y * TILE);
      const right = left + zone.w, bottom = top - zone.h;
      this._segment(left, top, right, top, this.field);
      this._segment(right, top, right, bottom, this.field);
      this._segment(right, bottom, left, bottom, this.field);
      this._segment(left, bottom, left, top, this.field);
      this._arrow((left + right) / 2, (top + bottom) / 2, zone.dir.x, -zone.dir.y,
        Math.min(0.45, zone.w * 0.3, zone.h * 0.3), this.field);
    }
    if (game.state === "dead" && game.deathInfo) {
      const x = Math.max(-COLS / 2 + 0.4, Math.min(COLS / 2 - 0.4, wx(game.deathInfo.x)));
      const y = Math.max(wy(ROWS * TILE) + 0.4, Math.min(wy(0) - 0.4, wy(game.deathInfo.y)));
      this._ring(x, y, 0.6, 1, this.red, 1.1);
      this._segment(x - 0.2, y - 0.2, x + 0.2, y + 0.2, this.red, 1.1);
      this._segment(x - 0.2, y + 0.2, x + 0.2, y - 0.2, this.red, 1.1);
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

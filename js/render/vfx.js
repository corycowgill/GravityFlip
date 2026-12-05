// VFX building blocks: GPU point particles, tumbling debris, shock rings and
// a motion ribbon. All are fixed-size pools — nothing allocates during play.
import * as THREE from "three";
import { GLSL_SAFE } from "./post.js";

const _c = new THREE.Color();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const PARTICLE_STREAMS = [["position", 3], ["misc", 4]];
export const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const randSign = () => (Math.random() < 0.5 ? -1 : 1);

// ---------------------------------------------------------------- particles
export class Particles {
  constructor(max = 2600) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.misc = new Float32Array(max * 4);   // size, life01, kind, seed
    this.age = new Float32Array(max);
    this.life = new Float32Array(max).fill(0);
    this.drag = new Float32Array(max);
    this.grav = new Float32Array(max);       // how strongly world gravity pulls it
    this.size = new Float32Array(max);
    this.cursor = 0;
    this.colorsDirty = false;
    this.gravity = new THREE.Vector2(0, -1);

    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("color", new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("misc", new THREE.BufferAttribute(this.misc, 4).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 }, uTime: { value: 0 } },
      vertexShader: /* glsl */`
        attribute vec4 misc;
        attribute vec3 color;
        uniform float uScale, uTime;
        varying vec3 vCol; varying float vLife; varying float vKind;
        void main() {
          vCol = color; vLife = misc.y; vKind = misc.z;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float tw = 1.0;
          if (misc.z > 1.5) tw = 0.65 + 0.35 * sin(uTime * 3.0 + misc.w * 40.0);   // motes shimmer
          float s = misc.x * tw * (misc.z < 0.5 ? (1.0 - misc.y * 0.7) : 1.0);
          gl_PointSize = misc.y >= 1.0 ? 0.0 : max(1.0, s * uScale / -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        ${GLSL_SAFE}
        varying vec3 vCol; varying float vLife; varying float vKind;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p) * 2.0;
          if (d > 1.0) discard;
          float a;
          if (vKind < 0.5) {            // spark: hot core + halo
            a = sstep(1.0, 0.0, d); a = a * a + sstep(0.35, 0.0, d) * 1.5;
            a *= 1.0 - vLife * vLife;
          } else if (vKind < 1.5) {     // smoke / dust puff: soft, fades in and out
            a = sstep(1.0, 0.2, d) * 0.35 * sin(3.14159 * min(1.0, vLife * 1.02));
          } else {                      // mote
            a = sstep(1.0, 0.0, d); a *= a * 0.9 * sin(3.14159 * vLife);
          }
          gl_FragColor = vec4(scrub(vCol * a, 8.0), scrub(a));
        }`,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 20;
  }

  // kind: 0 spark, 1 puff, 2 mote
  spawn(x, y, z, vx, vy, vz, life, color, size = 0.12, { kind = 0, drag = 2.5, grav = 0 } = {}) {
    let i = this.cursor;
    // Prefer a dead slot; otherwise overwrite the oldest (ring buffer).
    for (let n = 0; n < 8; n++) { if (this.age[i] >= this.life[i]) break; i = (i + 1) % this.max; }
    this.cursor = (i + 1) % this.max;
    const i3 = i * 3, i4 = i * 4;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    _c.set(color);
    this.col[i3] = _c.r; this.col[i3 + 1] = _c.g; this.col[i3 + 2] = _c.b;
    this.misc[i4] = size; this.misc[i4 + 1] = 0; this.misc[i4 + 2] = kind; this.misc[i4 + 3] = Math.random();
    this.colorsDirty = true;
    this.age[i] = 0; this.life[i] = life; this.drag[i] = drag; this.grav[i] = grav; this.size[i] = size;
  }

  burst(x, y, z, n, speed, life, color, size, opts = {}) {
    const flat = opts.flat ?? 0.35;      // how much the burst is squashed in depth
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1;
      const s = speed * (0.35 + Math.random() * 0.65), r = Math.sqrt(1 - u * u);
      const col = Array.isArray(color) ? color[(Math.random() * color.length) | 0] : color;
      this.spawn(x, y, z, Math.cos(a) * r * s, Math.sin(a) * r * s, u * s * flat,
        life * (0.6 + Math.random() * 0.6), col, size * (0.6 + Math.random() * 0.8), opts);
    }
  }

  // Sparks thrown in a cone around direction (dx, dy).
  cone(x, y, z, dx, dy, spread, n, speed, life, color, size, opts = {}) {
    const base = Math.atan2(dy, dx);
    for (let k = 0; k < n; k++) {
      const a = base + (Math.random() - 0.5) * spread;
      const s = speed * (0.3 + Math.random() * 0.7);
      const col = Array.isArray(color) ? color[(Math.random() * color.length) | 0] : color;
      this.spawn(x, y, z + (Math.random() - 0.5) * 0.3, Math.cos(a) * s, Math.sin(a) * s, (Math.random() - 0.5) * s * 0.5,
        life * (0.6 + Math.random() * 0.6), col, size * (0.6 + Math.random() * 0.8), opts);
    }
  }

  update(dt, time) {
    const { pos, vel, misc, age, life, drag, grav, max } = this;
    const gx = this.gravity.x * 26, gy = this.gravity.y * 26;
    let lastAlive = -1;
    for (let i = 0; i < max; i++) {
      if (age[i] >= life[i]) continue;
      age[i] += dt;
      const i3 = i * 3;
      if (age[i] >= life[i]) { misc[i * 4 + 1] = 1; continue; }
      lastAlive = i;
      const k = Math.max(0, 1 - drag[i] * dt);
      vel[i3] = (vel[i3] + gx * grav[i] * dt) * k;
      vel[i3 + 1] = (vel[i3 + 1] + gy * grav[i] * dt) * k;
      vel[i3 + 2] *= k;
      pos[i3] += vel[i3] * dt; pos[i3 + 1] += vel[i3 + 1] * dt; pos[i3 + 2] += vel[i3 + 2] * dt;
      misc[i * 4 + 1] = age[i] / life[i];
    }
    const g = this.points.geometry;
    const count = lastAlive + 1;
    g.setDrawRange(0, count);
    this.points.visible = count > 0;
    for (const [name, width] of PARTICLE_STREAMS) {
      const attribute = g.attributes[name];
      attribute.clearUpdateRanges();
      if (count) attribute.addUpdateRange(0, count * width);
      attribute.needsUpdate = true;
    }
    if (this.colorsDirty) {
      g.attributes.color.clearUpdateRanges();
      if (count) g.attributes.color.addUpdateRange(0, count * 3);
      g.attributes.color.needsUpdate = true;
      this.colorsDirty = false;
    }
    this.material.uniforms.uTime.value = time;
  }

  clear() {
    this.life.fill(0); this.age.fill(0);
    for (let i = 0; i < this.max; i++) this.misc[i * 4 + 1] = 1;
    this.points.geometry.setDrawRange(0, 0);
    this.points.visible = false;
  }
}

// ---------------------------------------------------------------- debris
// Solid chunks that tumble under the current gravity and bounce off the
// level (via a `solidAt(x, y)` callback in world units).
export class Debris {
  constructor(geometries, material, max = 220) {
    this.max = max;
    this.sets = geometries.map((geo) => {
      const im = new THREE.InstancedMesh(geo, material, max);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      im.castShadow = true;
      im.count = 0;
      im.visible = false;
      for (let i = 0; i < max; i++) { im.setMatrixAt(i, _m.makeScale(0, 0, 0)); im.setColorAt(i, _c.set(0xffffff)); }
      return im;
    });
    this.counts = new Uint16Array(this.sets.length);
    this.group = new THREE.Group();
    this.sets.forEach(s => this.group.add(s));
    this.items = Array.from({ length: max }, () => ({
      alive: false, set: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0,
      age: 0, life: 1, sx: 1, sy: 1, sz: 1, grav: 1, bounce: 0.45,
    }));
    this.cursor = 0;
    this.gravity = new THREE.Vector2(0, -1);
    this.solidAt = null;
  }

  spawn(x, y, z, vx, vy, vz, life, color, scale = 0.2, { grav = 1, flat = false, bounce = 0.45 } = {}) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
    const d = this.items[i];
    // Each slot is drawn by exactly one of the geometry sets.
    for (const s of this.sets) s.setMatrixAt(i, _m.makeScale(0, 0, 0));
    d.alive = true; d.set = (Math.random() * this.sets.length) | 0;
    d.x = x; d.y = y; d.z = z; d.vx = vx; d.vy = vy; d.vz = vz;
    d.rx = rand(6.28); d.ry = rand(6.28); d.rz = rand(6.28);
    d.wx = rand(-12, 12); d.wy = rand(-12, 12); d.wz = rand(-12, 12);
    d.age = 0; d.life = life; d.grav = grav; d.bounce = bounce;
    d.sx = scale; d.sy = flat ? scale * 0.12 : scale; d.sz = flat ? scale * 0.7 : scale;
    this.sets[d.set].setColorAt(i, _c.set(color));
    this.sets[d.set].instanceColor.needsUpdate = true;
  }

  update(dt) {
    const G = 34;
    this.counts.fill(0);
    for (let i = 0; i < this.max; i++) {
      const d = this.items[i];
      if (!d.alive) continue;
      d.age += dt;
      if (d.age >= d.life) {
        d.alive = false;
        this.sets[d.set].setMatrixAt(i, _m.makeScale(0, 0, 0));
        continue;
      }
      d.vx += this.gravity.x * G * d.grav * dt;
      d.vy += this.gravity.y * G * d.grav * dt;
      const nx = d.x + d.vx * dt, ny = d.y + d.vy * dt;
      if (this.solidAt) {
        if (this.solidAt(nx, d.y)) { d.vx *= -d.bounce; d.vy *= 0.8; d.wz *= -0.6; } else d.x = nx;
        if (this.solidAt(d.x, ny)) { d.vy *= -d.bounce; d.vx *= 0.8; d.wx *= 0.6; } else d.y = ny;
      } else { d.x = nx; d.y = ny; }
      d.z += d.vz * dt;
      if (d.z > 0.5) { d.z = 0.5; d.vz *= -0.5; } else if (d.z < -0.5) { d.z = -0.5; d.vz *= -0.5; }
      d.rx += d.wx * dt; d.ry += d.wy * dt; d.rz += d.wz * dt;
      const fade = Math.min(1, (d.life - d.age) / 0.25);
      _q.setFromEuler(_e.set(d.rx, d.ry, d.rz));
      _m.compose(_v.set(d.x, d.y, d.z), _q, _s.set(d.sx * fade, d.sy * fade, d.sz * fade));
      this.sets[d.set].setMatrixAt(i, _m);
      this.counts[d.set] = i + 1;
    }
    for (let i = 0; i < this.sets.length; i++) {
      const mesh = this.sets[i], count = this.counts[i];
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.clearUpdateRanges();
      if (count) mesh.instanceMatrix.addUpdateRange(0, count * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  clear() {
    for (let i = 0; i < this.max; i++) {
      this.items[i].alive = false;
      for (const s of this.sets) s.setMatrixAt(i, _m.makeScale(0, 0, 0));
    }
    for (const s of this.sets) { s.count = 0; s.visible = false; s.instanceMatrix.needsUpdate = true; }
  }
}

// ---------------------------------------------------------------- shock rings
export class Rings {
  constructor(max = 16) {
    this.max = max;
    const geo = new THREE.PlaneGeometry(2, 2);
    this.items = [];
    this.group = new THREE.Group();
    for (let i = 0; i < max; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: { uT: { value: 1 }, uColor: { value: new THREE.Color() }, uThick: { value: 0.12 }, uSides: { value: 0 } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */`
        ${GLSL_SAFE}
          uniform float uT, uThick, uSides; uniform vec3 uColor; varying vec2 vUv;
          void main() {
            float d = uSides > 0.5 ? max(abs(vUv.x), abs(vUv.y)) : length(vUv);
            float r = 0.15 + 0.8 * (1.0 - spow(1.0 - uT, 3.0));
            float w = uThick * (1.0 - uT) + 0.012;
            float ring = sstep(w, 0.0, abs(d - r));
            float inner = sstep(r, 0.0, d) * 0.12 * (1.0 - uT);
            float a = (ring + inner) * (1.0 - uT) * (1.0 - uT);
            gl_FragColor = vec4(scrub(uColor * a * 2.2, 8.0), scrub(a));
          }`,
        blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false; mesh.renderOrder = 18;
      this.group.add(mesh);
      this.items.push({ mesh, age: 1, life: 1, size: 1 });
    }
    this.cursor = 0;
  }
  spawn(x, y, z, size, life, color, { thick = 0.12, square = false, rotX = 0, rotY = 0 } = {}) {
    const it = this.items[this.cursor]; this.cursor = (this.cursor + 1) % this.max;
    it.age = 0; it.life = life;
    it.mesh.visible = true;
    it.mesh.position.set(x, y, z);
    it.mesh.rotation.set(rotX, rotY, 0);
    it.mesh.scale.setScalar(size);
    it.mesh.material.uniforms.uColor.value.set(color);
    it.mesh.material.uniforms.uThick.value = thick;
    it.mesh.material.uniforms.uSides.value = square ? 1 : 0;
    it.mesh.material.uniforms.uT.value = 0;
  }
  update(dt) {
    for (const it of this.items) {
      if (!it.mesh.visible) continue;
      it.age += dt;
      if (it.age >= it.life) { it.mesh.visible = false; continue; }
      it.mesh.material.uniforms.uT.value = it.age / it.life;
    }
  }
  clear() { for (const it of this.items) it.mesh.visible = false; }
}

// ---------------------------------------------------------------- motion ribbon
export class Trail {
  constructor(n = 28, width = 0.3) {
    this.n = n; this.width = width;
    this.pts = Array.from({ length: n }, () => ({ x: 0, y: 0, w: 0 }));
    this.count = 0;
    const pos = new Float32Array(n * 2 * 3), uv = new Float32Array(n * 2 * 2);
    const idx = [];
    for (let i = 0; i < n - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    for (let i = 0; i < n; i++) { uv[i * 4] = i / (n - 1); uv[i * 4 + 1] = 0; uv[i * 4 + 2] = i / (n - 1); uv[i * 4 + 3] = 1; }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.material = new THREE.ShaderMaterial({
      uniforms: { uA: { value: new THREE.Color(0x5cf2ff) }, uB: { value: new THREE.Color(0xff5cf2) }, uAlpha: { value: 1 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`
        ${GLSL_SAFE}
        uniform vec3 uA, uB; uniform float uAlpha; varying vec2 vUv;
        void main() {
          float side = 1.0 - abs(vUv.y * 2.0 - 1.0);
          float a = spow(1.0 - vUv.x, 1.6) * sstep(0.0, 0.6, side) * uAlpha;
          vec3 c = mix(uA, uB, sstep(0.0, 0.8, vUv.x));
          gl_FragColor = vec4(scrub(c * a * 1.6, 8.0), scrub(a));
        }`,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 15;
  }
  reset(x, y) { for (const p of this.pts) { p.x = x; p.y = y; p.w = 0; } }
  // Push the newest head position; `w` 0..1 scales the ribbon by speed.
  push(x, y, w) {
    const last = this.pts.pop();
    last.x = x; last.y = y; last.w = w;
    this.pts.unshift(last);
    const pos = this.mesh.geometry.attributes.position.array;
    for (let i = 0; i < this.n; i++) {
      const p = this.pts[i], q = this.pts[Math.min(this.n - 1, i + 1)], o = this.pts[Math.max(0, i - 1)];
      let dx = o.x - q.x, dy = o.y - q.y;
      const len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
      const hw = this.width * p.w * (1 - i / this.n);
      pos[i * 6] = p.x - dy * hw; pos[i * 6 + 1] = p.y + dx * hw; pos[i * 6 + 2] = 0;
      pos[i * 6 + 3] = p.x + dy * hw; pos[i * 6 + 4] = p.y - dx * hw; pos[i * 6 + 5] = 0;
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
  }
}

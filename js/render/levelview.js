// Builds the static 3D scene for one level out of the Blender assets:
// instanced wall plating, neon rim strips, spikes, mechanisms, gravity
// fields, laser rigs and the exit portal.
import * as THREE from "three";
import { TILE, COLS, ROWS, T } from "../tiles.js";
import { GLSL_SAFE } from "./post.js";

export const wx = (px) => px / TILE - COLS / 2;
export const wy = (py) => ROWS / 2 - py / TILE;
export const cellX = (gx) => gx + 0.5 - COLS / 2;
export const cellY = (gy) => ROWS / 2 - gy - 0.5;
export const FRONT = 0.6;       // z of the front face of structural tiles
const MARGIN = 5;               // extra rings of plating drawn around the grid

export const PALETTES = {
  1: { name: "cyan lab",  bg: 0x050814, wall: 0xb9c8ff, rim: 0x5cf2ff, a: 0x5cf2ff, b: 0xff5cf2, key: 0xdfe8ff },
  2: { name: "timing",    bg: 0x0c0509, wall: 0xc79a90, rim: 0xff8c50, a: 0xff8c50, b: 0xff5a8c, key: 0xffe6d8 },
  3: { name: "objects",   bg: 0x04100b, wall: 0x9fdcbc, rim: 0x78ffaa, a: 0x78ffaa, b: 0x5cf2ff, key: 0xe2fff0 },
  4: { name: "desync",    bg: 0x090416, wall: 0xd4bcff, rim: 0xb464ff, a: 0xb464ff, b: 0x5cf2ff, key: 0xece2ff },
  5: { name: "chaos",     bg: 0x0d0a03, wall: 0xbfa97c, rim: 0xffd264, a: 0xffd264, b: 0xff8c50, key: 0xfff2d8 },
  6: { name: "fields",    bg: 0x07041a, wall: 0xc4c8ff, rim: 0x5cf2ff, a: 0xff5cf2, b: 0x5cf2ff, key: 0xe6e4ff },
  7: { name: "applied physics", bg: 0x03100f, wall: 0xb6d6cb, rim: 0x7cebde, a: 0x7cebde, b: 0xffd16d, key: 0xedfff6 },
  8: { name: "challenge labs", bg: 0x080b16, wall: 0xc0cbe0, rim: 0x91bfff, a: 0x91bfff, b: 0xffc981, key: 0xf0f5ff },
};

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
const Z = new THREE.Vector3(0, 0, 1);
const mat4 = (x, y, z = 0, rotZ = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromAxisAngle(Z, rotZ), _s.set(sx, sy, sz));
const hash = (x, y) => { const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); };

// ---- shared shader materials -------------------------------------------------
const UV_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 p = vec4(position, 1.0);
    #ifdef USE_INSTANCING
      p = instanceMatrix * p;
    #endif
    gl_Position = projectionMatrix * modelViewMatrix * p;
  }`;

function gridMaterial(pal) {
  return new THREE.ShaderMaterial({
    uniforms: { uA: { value: new THREE.Color(pal.a) }, uB: { value: new THREE.Color(pal.b) }, uTime: { value: 0 }, uSize: { value: new THREE.Vector2(COLS, ROWS) } },
    vertexShader: UV_VERT,
    fragmentShader: /* glsl */`
      ${GLSL_SAFE}
      uniform vec3 uA, uB; uniform float uTime; uniform vec2 uSize; varying vec2 vUv;
      float line(float v, float w) { float f = abs(fract(v - 0.5) - 0.5) / max(fwidth(v), 1e-5); return 1.0 - sstep(0.0, w, f); }
      void main() {
        vec2 t = vUv * uSize;
        float fine = max(line(t.x, 1.0), line(t.y, 1.0));
        float bold = max(line(t.x / 5.0, 1.4), line(t.y / 5.0, 1.4));
        vec2 c = vUv - 0.5;
        float blobA = exp(-dot(c - vec2(-0.28, 0.2), c - vec2(-0.28, 0.2)) * 9.0);
        float blobB = exp(-dot(c - vec2(0.3, -0.22), c - vec2(0.3, -0.22)) * 9.0);
        float sweep = 0.5 + 0.5 * sin((vUv.x + vUv.y) * 9.0 - uTime * 0.6);
        vec3 col = uA * (fine * 0.05 + bold * 0.12) * (0.6 + 0.4 * sweep);
        col += uA * blobA * 0.035 + uB * blobB * 0.035;
        float a = fine * 0.10 + bold * 0.2 + (blobA + blobB) * 0.05;
        gl_FragColor = vec4(scrub(col, 8.0), scrub(a));
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

export function portalMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(0xffd35c) }, uPower: { value: 1 } },
    vertexShader: UV_VERT,
    fragmentShader: /* glsl */`
      ${GLSL_SAFE}
      uniform float uTime, uPower; uniform vec3 uColor; varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p), a = atan(p.y, p.x);
        float swirl = 0.5 + 0.5 * sin(a * 3.0 + r * 11.0 - uTime * 5.0);
        float swirl2 = 0.5 + 0.5 * sin(a * -5.0 + r * 17.0 - uTime * 3.0);
        float disc = sstep(1.0, 0.25, r);
        float core = exp(-r * r * 14.0);
        float v = disc * (0.2 + 0.5 * swirl * swirl2) + core * 0.9;
        vec3 col = mix(uColor, vec3(1.0, 0.98, 0.9), core) * v * uPower;
        gl_FragColor = vec4(scrub(col, 8.0), scrub(v));
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

function zoneMaterial(dir, w, h) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uDir: { value: new THREE.Vector2(dir.x, -dir.y) }, uSize: { value: new THREE.Vector2(w, h) }, uColor: { value: new THREE.Color(0xff5cf2) }, uAlpha: { value: 1 } },
    vertexShader: UV_VERT,
    fragmentShader: /* glsl */`
      ${GLSL_SAFE}
      uniform float uTime, uAlpha; uniform vec2 uDir, uSize; uniform vec3 uColor; varying vec2 vUv;
      void main() {
        vec2 t = (vUv - 0.5) * uSize;                    // tile units, centred
        float along = dot(t, uDir);
        float across = dot(t, vec2(-uDir.y, uDir.x));
        // thin streaks of "rain" that fall along the pull, one lane per tile
        float lane = fract(across + 0.5);
        float id = floor(across + 0.5);
        float rnd = fract(sin(id * 91.7) * 4375.5);
        float line = sstep(0.06, 0.0, abs(lane - 0.5));
        float v = fract(along * 0.22 - uTime * (0.55 + rnd * 0.5) + rnd * 7.0);
        float streak = sstep(0.0, 0.5, v) * sstep(0.62, 0.5, v);
        vec2 e = min(vUv, 1.0 - vUv) * uSize;
        float border = sstep(0.1, 0.0, min(e.x, e.y));
        float dash = step(0.5, fract((vUv.x * uSize.x + vUv.y * uSize.y) * 1.5 - uTime * 0.8));
        float a = line * streak * 0.5 + 0.05 + border * (0.3 + 0.4 * dash);
        gl_FragColor = vec4(scrub(uColor * a * 1.5 * uAlpha, 8.0), scrub(a * uAlpha));
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

function beltMaterial(sign) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uSign: { value: sign }, uColor: { value: new THREE.Color(0xffd35c) } },
    vertexShader: UV_VERT,
    fragmentShader: /* glsl */`
      ${GLSL_SAFE}
      uniform float uTime, uSign; uniform vec3 uColor; varying vec2 vUv;
      void main() {
        float lane = abs(vUv.y - 0.5) * 2.0;
        float v = fract((vUv.x * uSign) * 2.0 + lane * 0.35 - uTime * 3.0);
        float chev = sstep(0.0, 0.1, v) * sstep(0.5, 0.35, v);
        float a = chev * 0.9;
        gl_FragColor = vec4(scrub(uColor * a * 1.8, 8.0), scrub(a));
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

export function beamMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uLen: { value: 1 }, uPower: { value: 0 }, uWarn: { value: 0 }, uColor: { value: new THREE.Color(0xff3d6e) } },
    vertexShader: UV_VERT,
    fragmentShader: /* glsl */`
      ${GLSL_SAFE}
      uniform float uTime, uLen, uPower, uWarn; uniform vec3 uColor; varying vec2 vUv;
      void main() {
        float d = abs(vUv.y - 0.5) * 2.0;
        float x = vUv.x * uLen;
        // live beam: white-hot core, turbulent halo
        float wob = 0.75 + 0.25 * sin(x * 9.0 - uTime * 34.0 + sin(x * 2.3 + uTime * 7.0) * 2.0);
        float core = exp(-d * d * 260.0);
        float halo = exp(-d * d * 12.0) * 0.3 * wob + exp(-d * d * 50.0) * 0.6;
        vec3 on = uColor * halo * 1.1 + vec3(1.0, 0.92, 0.95) * core * 2.2;
        // idle / charging: a thin guide line of marching dashes
        float dash = step(0.45, fract(x * 1.6 - uTime * (0.6 + uWarn * 5.0)));
        float thin = exp(-d * d * (900.0 - uWarn * 640.0));
        float flick = 0.6 + 0.4 * sin(uTime * 46.0);
        vec3 idle = uColor * thin * dash * (0.22 + uWarn * 1.6 * flick);
        idle += uColor * exp(-d * d * 24.0) * uWarn * uWarn * 0.25 * flick;
        vec3 col = mix(idle, on, uPower);
        float a = max(max(col.r, col.g), col.b);
        gl_FragColor = vec4(scrub(col, 8.0), scrub(a));
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}

// ---- the level ---------------------------------------------------------------
export class LevelView {
  constructor(assets, level, def) {
    this.assets = assets;
    this.level = level;
    this.pal = PALETTES[def.world] || PALETTES[1];
    this.group = new THREE.Group();
    this.own = [];            // geometries / materials created here (disposed with the level)
    this.timeUniforms = [];   // every shader uniform that wants the clock
    this.plates = [];
    this.doors = [];
    this.glass = [];
    this.bounces = [];
    this.zones = [];
    this.lasers = [];
    this.ice = [];
    this.exit = null;
    this.shards = [];
    this._build();
  }

  _track(x) { this.own.push(x); return x; }
  _timed(material) { this.timeUniforms.push(material.uniforms.uTime); return this._track(material); }

  _build() {
    const { assets, level, pal } = this;
    const base = level.baseGrid;
    const tile = (gx, gy) => (gx < 0 || gy < 0 || gx >= COLS || gy >= ROWS) ? T.SOLID : base[gy * COLS + gx];
    const isBlock = (t) => t === T.SOLID || t === T.ICE || t === T.CONVEYOR_R || t === T.CONVEYOR_L || t === T.BOUNCE;

    // --- how far is each cell from open space? Plating fades into shadow
    // away from the room so the eye stays on the play area.
    const W = COLS + MARGIN * 2, H = ROWS + MARGIN * 2;
    const dist = new Float32Array(W * H).fill(99);
    const queue = [];
    let minX = COLS, maxX = 0, minY = ROWS, maxY = 0;
    for (let gy = 0; gy < ROWS; gy++) for (let gx = 0; gx < COLS; gx++) {
      if (tile(gx, gy) === T.SOLID) continue;
      dist[(gy + MARGIN) * W + gx + MARGIN] = 0; queue.push(gx + MARGIN, gy + MARGIN);
      minX = Math.min(minX, gx); maxX = Math.max(maxX, gx); minY = Math.min(minY, gy); maxY = Math.max(maxY, gy);
    }
    for (let q = 0; q < queue.length; q += 2) {
      const x = queue[q], y = queue[q + 1], d = dist[y * W + x] + 1;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || dist[ny * W + nx] <= d) continue;
        dist[ny * W + nx] = d; queue.push(nx, ny);
      }
    }
    // Camera frames the part of the grid that is actually open.
    this.bounds = {
      cx: (minX + maxX + 1) / 2 - COLS / 2, cy: ROWS / 2 - (minY + maxY + 1) / 2,
      w: maxX - minX + 1, h: maxY - minY + 1,
    };

    // --- plating: three block variants, instanced
    const walls = { wall_a: [], wall_b: [], wall_c: [] };
    const shades = { wall_a: [], wall_b: [], wall_c: [] };
    const rims = [];
    for (let gy = -MARGIN; gy < ROWS + MARGIN; gy++) {
      for (let gx = -MARGIN; gx < COLS + MARGIN; gx++) {
        const inside = gx >= 0 && gy >= 0 && gx < COLS && gy < ROWS;
        if (inside && tile(gx, gy) !== T.SOLID) continue;
        // Keep every playable wall. Distant exterior plating is decorative.
        if (!inside && dist[(gy + MARGIN) * W + gx + MARGIN] > 4) continue;
        const x = cellX(gx), y = cellY(gy);
        // Blocks next to open space are pushed slightly in and out for relief.
        let exposed = false;
        if (inside) {
          for (const [dx, dy, rot] of [[0, -1, 0], [1, 0, -Math.PI / 2], [0, 1, Math.PI], [-1, 0, Math.PI / 2]]) {
            const nx = gx + dx, ny = gy + dy;
            if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
            if (isBlock(tile(nx, ny)) || tile(nx, ny) === T.DOOR) continue;
            exposed = true;
            // neon strip along the edge that faces open space
            rims.push(mat4(x + dx * 0.5, y - dy * 0.5, FRONT + 0.012, rot));
          }
        }
        const h = hash(gx, gy);
        const depth = inside ? (exposed ? 0 : (h > 0.82 ? 0.07 : h < 0.12 ? -0.05 : 0)) : -0.12 - hash(gy, gx) * 0.25;
        const kind = h > 0.9 && !exposed ? "wall_b" : (h > 0.855 && inside && !exposed ? "wall_c" : "wall_a");
        walls[kind].push(mat4(x, y, depth));
        const d = dist[(gy + MARGIN) * W + gx + MARGIN];
        shades[kind].push(Math.max(0.16, 1.02 - d * 0.24));
      }
    }
    this.wallMaterials = [];
    for (const [name, mats] of Object.entries(walls)) {
      const g = assets.instanced(name, mats, {
        materialOverride: (m) => {
          if (!m.map) return m;                       // glow trim etc. stay shared
          const c = this._track(m.clone());
          c.color.set(pal.wall);
          c.envMapIntensity = 0.55;
          this.wallMaterials.push(c);
          return c;
        },
      });
      const col = new THREE.Color();
      for (const im of g.children) {
        shades[name].forEach((v, i) => im.setColorAt(i, col.setScalar(v)));
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
      this.group.add(g);
    }

    // --- rim light strips
    const rimGeo = this._track(new THREE.BoxGeometry(1.0, 0.026, 0.03));
    this.rimMat = this._track(new THREE.MeshBasicMaterial({ color: new THREE.Color(pal.rim).multiplyScalar(1.05) }));
    if (rims.length) {
      const im = new THREE.InstancedMesh(rimGeo, this.rimMat, rims.length);
      rims.forEach((m, i) => im.setMatrixAt(i, m));
      im.computeBoundingSphere();
      im.frustumCulled = true;
      this.group.add(im);
    }

    // --- holographic floor grid behind the play space
    const grid = new THREE.Mesh(this._track(new THREE.PlaneGeometry(COLS, ROWS)), this._timed(gridMaterial(pal)));
    grid.position.set(0, 0, -FRONT - 0.02);
    grid.renderOrder = 1;
    this.group.add(grid);

    // --- tiles
    const spikes = [];
    const spikeRot = { [T.SPIKE_U]: 0, [T.SPIKE_D]: Math.PI, [T.SPIKE_L]: Math.PI / 2, [T.SPIKE_R]: -Math.PI / 2 };
    const iceMats = [], beltR = [], beltL = [];
    for (let gy = 0; gy < ROWS; gy++) {
      for (let gx = 0; gx < COLS; gx++) {
        const t = base[gy * COLS + gx];
        const x = cellX(gx), y = cellY(gy), i = gy * COLS + gx;
        if (t in spikeRot) spikes.push(mat4(x, y, 0, spikeRot[t]));
        else if (t === T.ICE) { iceMats.push(mat4(x, y, 0)); this.ice.push({ x, y }); }
        else if (t === T.CONVEYOR_R) beltR.push([x, y]);
        else if (t === T.CONVEYOR_L) beltL.push([x, y]);
        else if (t === T.EXIT) this._buildExit(x, y);
        else if (t === T.SHARD) this._buildShard(i, x, y);
        else if (t === T.PLATE) {
          const b = assets.make("plate_base"); b.position.set(x, y, 0);
          const btn = assets.make("plate_button", { cloneMaterials: true }); btn.position.set(x, y, 0);
          const glow = btn.children.find(c => c.material.name.startsWith("glow"));
          this.group.add(b, btn);
          this.plates.push({ i, gx, gy, x, y, button: btn, glow: glow.material, press: 0 });
          this.own.push(...btn.children.map(c => c.material));
        } else if (t === T.DOOR) {
          const d = assets.make("door", { cloneMaterials: true });
          const horiz = isBlock(tile(gx - 1, gy)) && isBlock(tile(gx + 1, gy));
          // Shutters retract toward whichever end is anchored in a wall.
          let anchor = 1;
          if (horiz) { d.rotation.z = Math.PI / 2; }
          d.position.set(x, y, 0);
          this.group.add(d);
          this.own.push(...d.children.map(c => c.material));
          this.doors.push({ i, gx, gy, x, y, mesh: d, horiz, anchor, glow: d.children.filter(c => c.material.name.startsWith("glow")).map(c => c.material) });
        } else if (t === T.BOUNCE) {
          const b = assets.make("bounce_base"); b.position.set(x, y, 0);
          const pad = assets.make("bounce_pad"); pad.position.set(x, y, 0);
          this.group.add(b, pad);
          this.bounces.push({ gx, gy, x, y, pad, kick: 0 });
        } else if (t === T.GLASS) {
          const f = assets.make("glass_frame"); f.position.set(x, y, 0);
          const p = assets.make("glass_pane", { shadow: false }); p.position.set(x, y, 0);
          p.children.forEach(c => { c.renderOrder = 8; });
          this.group.add(f, p);
          this.glass.push({ i, gx, gy, x, y, frame: f, pane: p });
        }
      }
    }
    this.group.add(assets.instanced("spike", spikes));
    if (iceMats.length) {
      this.iceMat = this._track(new THREE.MeshPhysicalMaterial({
        color: 0x4f9fd0, roughness: 0.16, metalness: 0.0, transparent: true, opacity: 0.8,
        emissive: 0x1a5f98, emissiveIntensity: 0.22, clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 0.7,
      }));
      this.group.add(assets.instanced("ice", iceMats, { materialOverride: () => this.iceMat }));
    }
    this._buildBelts(beltR, 1);
    this._buildBelts(beltL, -1);
    for (const z of level.gravityZones || []) this._buildZone(z);
    for (const l of level.lasers || []) this._buildLaser(l);
  }

  _buildBelts(cells, sign) {
    if (!cells.length) return;
    this.group.add(this.assets.instanced("conveyor", cells.map(([x, y]) => mat4(x, y, 0))));
    const mat = this._timed(beltMaterial(sign));
    const top = this._track(new THREE.PlaneGeometry(1, 1.0)); top.rotateX(-Math.PI / 2);
    const front = this._track(new THREE.PlaneGeometry(1, 0.16));
    const a = new THREE.InstancedMesh(top, mat, cells.length);
    const b = new THREE.InstancedMesh(front, mat, cells.length);
    cells.forEach(([x, y], i) => {
      a.setMatrixAt(i, mat4(x, y + 0.505, 0));
      b.setMatrixAt(i, mat4(x, y + 0.2, FRONT + 0.03));
    });
    for (const mesh of [a, b]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.renderOrder = 6;
      this.group.add(mesh);
    }
  }

  // Optional collectible: a spinning crystal in an orbit ring.
  _buildShard(i, x, y) {
    const g = new THREE.Group(); g.position.set(x, y, 0.1);
    const gem = this.assets.make("shard_gem", { shadow: false });
    const ring = this.assets.make("shard_ring", { shadow: false });
    const halo = new THREE.Mesh(this._track(new THREE.PlaneGeometry(1.7, 1.7)), this._track(new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(0xffd35c) } },
      vertexShader: UV_VERT,
      fragmentShader: `${GLSL_SAFE} uniform vec3 uColor; varying vec2 vUv; void main(){ float r = length(vUv * 2.0 - 1.0); float a = exp(-r * r * 5.0) * 0.16; gl_FragColor = vec4(scrub(uColor * a, 8.0), scrub(a)); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    })));
    halo.renderOrder = 9;
    const light = new THREE.PointLight(0xffc860, 1.6, 4, 2);
    light.position.z = 0.6;
    g.add(gem, ring, halo, light);
    this.group.add(g);
    this.shards.push({ i, x, y, group: g, gem, ring, phase: (x * 1.7 + y * 0.9) % 6.28 });
  }

  _buildExit(x, y) {
    const a = this.assets;
    const g = new THREE.Group(); g.position.set(x, y, 0);
    const frame = a.make("exit_frame"), ringA = a.make("exit_ring_a"), ringB = a.make("exit_ring_b");
    const mat = this._timed(portalMaterial());
    const disc = new THREE.Mesh(this._track(new THREE.PlaneGeometry(0.92, 0.92)), mat);
    disc.renderOrder = 9;
    const halo = new THREE.Mesh(this._track(new THREE.PlaneGeometry(2.6, 2.6)), this._track(new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(0xffd35c) }, uPower: mat.uniforms.uPower },
      vertexShader: UV_VERT,
      fragmentShader: `${GLSL_SAFE} uniform vec3 uColor; uniform float uPower; varying vec2 vUv; void main(){ float r = length(vUv * 2.0 - 1.0); float a = exp(-r * r * 6.0) * 0.12 * uPower; gl_FragColor = vec4(scrub(uColor * a, 8.0), scrub(a)); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    })));
    halo.position.z = 0.05; halo.renderOrder = 9;
    const light = new THREE.PointLight(0xffc860, 4, 7, 2);
    light.position.z = 0.9;
    g.add(frame, ringA, ringB, disc, halo, light);
    this.group.add(g);
    this.exit = { x, y, group: g, ringA, ringB, mat, light, burst: 0 };
  }

  _buildZone(z) {
    const cx = z.x + z.w / 2 - COLS / 2, cy = ROWS / 2 - (z.y + z.h / 2);
    const mat = this._timed(zoneMaterial(z.dir, z.w, z.h));
    const geo = this._track(new THREE.PlaneGeometry(z.w, z.h));
    const front = new THREE.Mesh(geo, mat); front.position.set(cx, cy, FRONT - 0.04); front.renderOrder = 12;
    const back = new THREE.Mesh(geo, mat); back.position.set(cx, cy, -FRONT + 0.03); back.renderOrder = 2;
    this.group.add(front, back);
    // floating 3D chevrons pointing along the pull
    const arrows = [];
    const rot = Math.atan2(-z.dir.y, z.dir.x) - Math.PI / 2;
    const along = Math.abs(z.dir.x) > 0 ? z.w : z.h, across = Math.abs(z.dir.x) > 0 ? z.h : z.w;
    const lanes = Math.max(1, Math.round(across / 3)), rows = Math.max(1, Math.round(along / 3.5));
    for (let i = 0; i < lanes; i++) for (let j = 0; j < rows; j++) {
      const m = this.assets.make("zone_arrow", { shadow: false, receive: false });
      m.rotation.z = rot; m.scale.setScalar(Math.min(0.8, across * 0.42));
      this.group.add(m);
      arrows.push({ mesh: m, lane: (i + 0.5) / lanes - 0.5, phase: j / rows + i * 0.37 });
    }
    this.zones.push({ ...z, cx, cy, arrows, mat, along, across });
  }

  _buildLaser(def) {
    const x1 = wx(def.x1), y1 = wy(def.y1), x2 = wx(def.x2), y2 = wy(def.y2);
    const ang = Math.atan2(y2 - y1, x2 - x1), len = Math.hypot(x2 - x1, y2 - y1);
    const a = this.assets.make("emitter"); a.position.set(x1, y1, 0); a.rotation.z = ang - Math.PI / 2;
    const b = this.assets.make("emitter"); b.position.set(x2, y2, 0); b.rotation.z = ang + Math.PI / 2;
    const mat = this._timed(beamMaterial());
    const planeGeo = this._track(new THREE.PlaneGeometry(1, 1));
    const p1 = new THREE.Mesh(planeGeo, mat), p2 = new THREE.Mesh(planeGeo, mat);
    p2.rotation.x = Math.PI / 2;                 // crossed quads give the beam volume from any angle
    const beam = new THREE.Group(); beam.add(p1, p2);
    beam.rotation.z = ang; p1.renderOrder = p2.renderOrder = 14;
    const lightA = new THREE.PointLight(0xff3d6e, 0, 5, 2), lightB = new THREE.PointLight(0xff3d6e, 0, 6, 2);
    lightA.position.set(x1 + Math.cos(ang) * 0.5, y1 + Math.sin(ang) * 0.5, 0.5);
    this.group.add(a, b, beam, lightA, lightB);
    this.lasers.push({ def, x1, y1, x2, y2, ang, len, beam, mat, lightA, lightB, power: 0, cos: Math.cos(ang), sin: Math.sin(ang) });
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
    for (const x of this.own) x.dispose && x.dispose();
  }
}

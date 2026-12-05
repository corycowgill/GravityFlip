// Building blocks for the in-engine interface. Everything here is a three.js
// object drawn by the game's own renderer: distance-field text, panels and
// icons whose shapes are computed in the fragment shader, and extruded 3D
// lettering. No DOM, no canvas-2D text.
import * as THREE from "three";

export const CYAN = 0x5cf2ff, MAGENTA = 0xff5cf2, GOLD = 0xffd35c, RED = 0xff5c6b, INK = 0xe6f1ff, DIM = 0x7a8aa8, NAVY = 0x070b18;
export const clock = { value: 0 };          // shared uTime uniform
export const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
export const sat = (x) => Math.min(1, Math.max(0, x));
export const easeOut = (x) => 1 - Math.pow(1 - sat(x), 3);
export const easeBack = (x) => { x = sat(x); const c = 1.9; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
const col = (hex, boost = 1) => new THREE.Color(hex).multiplyScalar(boost);

const QUAD = new THREE.PlaneGeometry(1, 1);
const flat = (o) => Object.assign({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false }, o);

// ------------------------------------------------------------------ font
export async function loadFont(base = "assets/ui/") {
  const [meta, tex] = await Promise.all([
    fetch(base + "font.json").then((r) => { if (!r.ok) throw new Error("font.json " + r.status); return r.json(); }),
    new THREE.TextureLoader().loadAsync(base + "font.png"),
  ]);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  return new Font(meta, tex);
}

class Font {
  constructor(meta, tex) {
    this.tex = tex;
    this.atlas = meta.atlas;
    this.spread = meta.spread;
    this.faces = meta.faces;
    this.outlines = meta.outlines;
    for (const f of Object.values(this.faces)) {
      const pad = (meta.spread + 1) / f.em, H = f.glyphs.H;
      f.capTop = H[5] + pad;                   // ascender line -> top of capitals, em
      f.cap = H[3] / f.em - 2 * pad;           // capital height, em
      f.digit = Math.max(..."0123456789".split("").map((c) => f.glyphs[c][6]));
      f.range = meta.spread / f.em;            // distance range in em per 0.5 of texture value
    }
    this._shapes = {};
  }

  // Outline of one display-face character as THREE.Shapes (em units).
  shapes(ch) {
    if (this._shapes[ch]) return this._shapes[ch];
    const g = this.outlines.glyphs[ch];
    if (!g) return (this._shapes[ch] = { shapes: [], advance: 0.4 });
    const sp = new THREE.ShapePath();
    for (const c of g.p) {
      if (c[0] === "M") sp.moveTo(c[1], c[2]);
      else if (c[0] === "L") sp.lineTo(c[1], c[2]);
      else if (c[0] === "Q") sp.quadraticCurveTo(c[1], c[2], c[3], c[4]);
      else if (c[0] === "C") sp.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]);
    }
    return (this._shapes[ch] = { shapes: sp.toShapes(!this.outlines.cw), advance: g.a });
  }
}

// ------------------------------------------------------------------ text
const TEXT_VS = /* glsl */`
  attribute float aAccent;
  varying vec2 vUv; varying float vAccent;
  void main() { vUv = uv; vAccent = aAccent; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const TEXT_FS = /* glsl */`
  uniform sampler2D uMap; uniform vec3 uColor, uAccent; uniform float uAlpha, uGlow, uTime, uShimmer;
  varying vec2 vUv; varying float vAccent;
  void main() {
    float d = texture2D(uMap, vUv).r;
    float w = clamp(fwidth(d) * 0.75, 0.002, 0.25);
    float a = smoothstep(0.5 - w, 0.5 + w, d);
    float halo = smoothstep(0.08, 0.5, d) * uGlow;
    vec3 c = mix(uColor, uAccent, vAccent);
    c *= 1.0 + uShimmer * (0.5 + 0.5 * sin(gl_FragCoord.x * 0.02 - uTime * 3.0));
    float alpha = max(a, halo * 0.45) * uAlpha;
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(c, alpha);
  }`;

// A block of text. `^` toggles the accent colour, `\n` breaks a line.
export class Text extends THREE.Mesh {
  constructor(font, o = {}) {
    const mat = new THREE.ShaderMaterial(flat({
      vertexShader: TEXT_VS, fragmentShader: TEXT_FS,
      uniforms: {
        uMap: { value: font.tex }, uColor: { value: col(o.color ?? INK, o.boost ?? 1) }, uAccent: { value: col(o.accent ?? CYAN, o.accentBoost ?? 1.5) },
        uAlpha: { value: 1 }, uGlow: { value: o.glow ?? 0 }, uTime: clock, uShimmer: { value: o.shimmer ?? 0 },
      },
    }));
    super(new THREE.BufferGeometry(), mat);
    this.font = font;
    this.face = font.faces[o.face || "text"];
    this.size = o.size ?? 0.4;
    this.align = o.align || "center";
    this.valign = o.valign || "middle";
    this.maxWidth = o.maxWidth || 0;
    this.leading = o.leading ?? 1.3;
    this.mono = !!o.mono;
    this.track = o.track ?? 0;
    this.renderOrder = o.order ?? 20;
    this.frustumCulled = false;
    this.w = 0; this.h = 0;
    this._cap = 0; this._str = null; this._a = 1; this.k = 1;
    this.set(o.text ?? "");
  }

  get alpha() { return this._a; }
  set alpha(v) { this._a = v; this.material.uniforms.uAlpha.value = v * this.k; this.visible = v * this.k > 0.003; }
  setColor(hex, boost = 1) { this.material.uniforms.uColor.value.set(hex).multiplyScalar(boost); }

  _adv(ch) {
    const g = this.face.glyphs[ch] || this.face.glyphs["?"];
    return ((this.mono && ch >= "0" && ch <= "9") ? this.face.digit : g[6]) + this.track;
  }
  _width(s) { let w = 0; for (const ch of s) if (ch !== "^") w += this._adv(ch); return w * this.size; }

  set(str) {
    str = String(str);
    if (str === this._str) return this;
    this._str = str;
    const f = this.face, S = this.size, A = this.font.atlas;
    // break into lines
    const lines = [];
    for (const para of str.split("\n")) {
      if (!this.maxWidth) { lines.push(para); continue; }
      let line = "";
      for (const word of para.split(" ")) {
        const next = line ? line + " " + word : word;
        if (line && this._width(next) > this.maxWidth) { lines.push(line); line = word; } else line = next;
      }
      lines.push(line);
    }
    const count = lines.reduce((n, l) => n + l.length, 0);
    if (count > this._cap || !this._cap) {
      this._cap = Math.max(count, 8);
      const g = this.geometry; g.dispose();
      const ng = this.geometry = new THREE.BufferGeometry();
      ng.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this._cap * 12), 3));
      ng.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(this._cap * 8), 2));
      ng.setAttribute("aAccent", new THREE.BufferAttribute(new Float32Array(this._cap * 4), 1));
      const idx = new Uint16Array(this._cap * 6);
      for (let i = 0; i < this._cap; i++) idx.set([i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 2, i * 4 + 3, i * 4 + 1], i * 6);
      ng.setIndex(new THREE.BufferAttribute(idx, 1));
    }
    const pos = this.geometry.attributes.position.array, uv = this.geometry.attributes.uv.array, acc = this.geometry.attributes.aAccent.array;
    const lead = this.leading * S, blockH = (lines.length - 1) * lead + f.cap * S;
    let top = f.capTop * S + (this.valign === "middle" ? blockH / 2 : this.valign === "bottom" ? blockH : 0);
    let n = 0, accent = 0, maxW = 0;
    for (const line of lines) {
      const lw = this._width(line);
      maxW = Math.max(maxW, lw);
      let x = this.align === "center" ? -lw / 2 : this.align === "right" ? -lw : 0;
      for (const ch of line) {
        if (ch === "^") { accent = 1 - accent; continue; }
        const g = f.glyphs[ch] || f.glyphs["?"], adv = this._adv(ch) * S;
        if (g[2]) {
          const shift = (this.mono && ch >= "0" && ch <= "9") ? (f.digit - g[6]) * S / 2 : 0;
          const x0 = x + shift + g[4] * S, y0 = top - g[5] * S, x1 = x0 + g[2] / f.em * S, y1 = y0 - g[3] / f.em * S;
          pos.set([x0, y0, 0, x1, y0, 0, x0, y1, 0, x1, y1, 0], n * 12);
          const u0 = g[0] / A, v0 = g[1] / A, u1 = (g[0] + g[2]) / A, v1 = (g[1] + g[3]) / A;
          uv.set([u0, v0, u1, v0, u0, v1, u1, v1], n * 8);
          acc.fill(accent, n * 4, n * 4 + 4);
          n++;
        }
        x += adv;
      }
      top -= lead;
    }
    this.geometry.setDrawRange(0, n * 6);
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.uv.needsUpdate = true;
    this.geometry.attributes.aAccent.needsUpdate = true;
    this.w = maxW; this.h = blockH; this.lines = lines.length;
    return this;
  }
}

// ------------------------------------------------------------------ panel
const PANEL_VS = /* glsl */`
  uniform vec2 uSize; uniform float uPad;
  varying vec2 vP;
  void main() { vP = position.xy * (uSize + 2.0 * uPad); gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 0.0, 1.0); }`;
const PANEL_FS = /* glsl */`
  uniform vec2 uSize; uniform vec3 uEdge, uFill;
  uniform float uCut, uBorder, uAlpha, uTime, uHover, uFillA, uGlow, uStyle, uPulse;
  varying vec2 vP;
  // Rectangle with its top-left and bottom-right corners cut off.
  float shape(vec2 p, vec2 b, float c) {
    vec2 q = abs(p) - b;
    float d = max(q.x, q.y);
    if (p.x * p.y < 0.0) d = max(d, (q.x + q.y + c) * 0.7071);
    return d;
  }
  void main() {
    vec2 b = uSize * 0.5;
    float d = shape(vP, b, uCut);
    float aa = max(fwidth(d), 1e-4);
    float inside = 1.0 - smoothstep(-aa, aa, d);
    // heavier line at the two square corners
    vec2 c = b - abs(vP);
    float corner = (vP.x * vP.y > 0.0 && max(c.x, c.y) < uCut * 1.25) ? 2.4 : 1.0;
    float bw = uBorder * corner;
    float line = inside * smoothstep(-bw - aa, -bw + aa, d);
    float pulse = 0.5 + 0.5 * sin(uTime * 4.0);
    float hot = uHover + uPulse * pulse * 0.6;

    float scan = 0.5 + 0.5 * sin(vP.y * 70.0 + uTime * 2.0);
    float s = (vP.x + vP.y * 0.6) / uSize.x + 0.5;
    float band = exp(-pow((s - fract(uTime * 0.55) * 2.2 + 0.6) * 5.0, 2.0));
    float stripes = smoothstep(0.42, 0.5, abs(fract((vP.x + vP.y) * 2.6 - uTime * 0.35) - 0.5));
    vec3 fill = uFill * (0.85 + 0.3 * scan);
    fill += uEdge * (0.04 + 0.07 * hot + band * (0.06 + 0.22 * hot) + uStyle * (0.09 + 0.09 * stripes + 0.04 * hot));
    float fillA = (uFillA + 0.12 * hot) * inside;

    vec3 edge = uEdge * (1.0 + 0.45 * hot);
    float glow = exp(-max(d, 0.0) * 9.0) * (1.0 - inside) * uGlow * (0.35 + 0.5 * hot);
    vec3 rgb = mix(fill, edge, line);
    float a = max(fillA, line);
    rgb = mix(edge, rgb, step(0.001, a) * inside + 0.0);
    a = max(a, glow);
    a *= uAlpha;
    if (a < 0.003) discard;
    gl_FragColor = vec4(rgb, a);
  }`;

export class Panel extends THREE.Mesh {
  constructor(o = {}) {
    const w = o.w ?? 2, h = o.h ?? 1;
    super(QUAD, new THREE.ShaderMaterial(flat({
      vertexShader: PANEL_VS, fragmentShader: PANEL_FS,
      uniforms: {
        uSize: { value: new THREE.Vector2(w, h) }, uPad: { value: 0.3 }, uCut: { value: o.cut ?? Math.min(w, h) * 0.24 },
        uBorder: { value: o.border ?? 0.028 }, uEdge: { value: col(o.edge ?? CYAN, o.boost ?? 1.25) }, uFill: { value: col(o.fill ?? NAVY) },
        uFillA: { value: o.fillA ?? 0.72 }, uGlow: { value: o.glow ?? 0.28 }, uStyle: { value: o.primary ? 1 : 0 }, uPulse: { value: 0 },
        uAlpha: { value: 1 }, uTime: clock, uHover: { value: 0 },
      },
    })));
    this.w = w; this.h = h;
    this.renderOrder = o.order ?? 10;
    this.frustumCulled = false;
    this._a = 1;
  }
  get alpha() { return this._a; }
  set alpha(v) { this._a = v; this.material.uniforms.uAlpha.value = v; this.visible = v > 0.003; }
  resize(w, h) { this.w = w; this.h = h; this.material.uniforms.uSize.value.set(w, h); }
  setEdge(hex, boost = 1.25) { this.material.uniforms.uEdge.value.set(hex).multiplyScalar(boost); }
  set hover(v) { this.material.uniforms.uHover.value = v; }
  set pulse(v) { this.material.uniforms.uPulse.value = v; }
}

// ------------------------------------------------------------------ icons
export const ICON = { star: 0, shard: 1, lock: 2, menu: 3, restart: 4, back: 5, stars3: 6, play: 7, pause: 8 };
const ICON_VS = /* glsl */`
  uniform vec2 uSize; varying vec2 vP;
  void main() { vP = position.xy * uSize; gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 0.0, 1.0); }`;
const ICON_FS = /* glsl */`
  uniform vec2 uSize; uniform vec3 uColor, uOff, uOn; uniform float uIcon, uAlpha, uSolid, uTime;
  varying vec2 vP;
  float sdStar(vec2 p, float r, float rf) {
    const vec2 k1 = vec2(0.809016994, -0.587785252), k2 = vec2(-0.809016994, -0.587785252);
    p.x = abs(p.x);
    p -= 2.0 * max(dot(k1, p), 0.0) * k1;
    p -= 2.0 * max(dot(k2, p), 0.0) * k2;
    p.x = abs(p.x);
    p.y -= r;
    vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
    float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
    return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
  }
  float sdBox(vec2 p, vec2 b) { vec2 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
  float sdSeg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
  float sdTri(vec2 p, vec2 a, vec2 b, vec2 c) {
    vec2 e0 = b - a, e1 = c - b, e2 = a - c, v0 = p - a, v1 = p - b, v2 = p - c;
    vec2 pq0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0.0, 1.0);
    vec2 pq1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0.0, 1.0);
    vec2 pq2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0.0, 1.0);
    float s = sign(e0.x * e2.y - e0.y * e2.x);
    vec2 d = min(min(vec2(dot(pq0, pq0), s * (v0.x * e0.y - v0.y * e0.x)), vec2(dot(pq1, pq1), s * (v1.x * e1.y - v1.y * e1.x))), vec2(dot(pq2, pq2), s * (v2.x * e2.y - v2.y * e2.x)));
    return -sqrt(d.x) * sign(d.y);
  }
  // filled shape, or a line drawing of it when solid = 0
  float ink(float d, float solid, float aa) {
    float fillA = 1.0 - smoothstep(-aa, aa, d);
    float lineA = 1.0 - smoothstep(-aa, aa, abs(d + 0.07) - 0.07);
    return mix(lineA, fillA, solid);
  }
  void main() {
    float unit = min(uSize.x, uSize.y) * 0.5;
    vec2 p = vP / unit;                         // the short side spans -1..1
    float aa = max(fwidth(p.x), 1e-4);
    float a = 0.0; vec3 c = uColor;
    if (uIcon < 0.5) {                          // star
      a = ink(sdStar(p, 0.92, 0.45), uSolid, aa);
    } else if (uIcon < 1.5) {                   // shard
      float d = (abs(p.x) * 1.45 + abs(p.y) - 0.9) * 0.57;
      a = ink(d, uSolid, aa);
      a = max(a, uSolid * 0.0);
      c *= 1.0 + uSolid * 0.5 * step(0.0, p.x * 0.6 + p.y);
    } else if (uIcon < 2.5) {                   // lock
      float body = sdBox(p - vec2(0.0, -0.3), vec2(0.5, 0.36)) - 0.08;
      float sh = abs(length(p - vec2(0.0, 0.18)) - 0.36) - 0.1;
      sh = max(sh, -(p.y - 0.12));
      a = 1.0 - smoothstep(-aa, aa, min(body, sh));
      a *= smoothstep(-aa, aa, length(p - vec2(0.0, -0.3)) - 0.12);
    } else if (uIcon < 3.5) {                   // menu
      float d = min(min(sdBox(p - vec2(0.0, 0.48), vec2(0.72, 0.1)), sdBox(p, vec2(0.72, 0.1))), sdBox(p + vec2(0.0, 0.48), vec2(0.72, 0.1)));
      a = 1.0 - smoothstep(-aa, aa, d);
    } else if (uIcon < 4.5) {                   // restart
      float ang = atan(p.y, p.x);
      float ring = abs(length(p) - 0.6) - 0.11;
      ring = max(ring, -sdTri(p, vec2(0.0), vec2(1.2, 1.2), vec2(1.2, -0.05)));
      float head = sdTri(p, vec2(0.28, 0.62), vec2(0.86, 0.72), vec2(0.72, 0.16));
      a = 1.0 - smoothstep(-aa, aa, min(ring, head));
    } else if (uIcon < 5.5) {                   // back chevron
      float d = min(sdSeg(p, vec2(0.3, 0.62), vec2(-0.32, 0.0)), sdSeg(p, vec2(-0.32, 0.0), vec2(0.3, -0.62))) - 0.12;
      a = 1.0 - smoothstep(-aa, aa, d);
    } else if (uIcon < 6.5) {                   // three stars in a row
      float i = clamp(floor(p.x / 2.0 + 1.5), 0.0, 2.0);
      vec2 q = vec2(p.x - (i - 1.0) * 2.0, p.y);
      float on = i < 0.5 ? uOn.x : (i < 1.5 ? uOn.y : uOn.z);
      a = ink(sdStar(q, 0.9, 0.45), 1.0, aa);
      c = mix(uOff, uColor, on);
    } else if (uIcon < 7.5) {                   // play triangle
      a = 1.0 - smoothstep(-aa, aa, sdTri(p, vec2(-0.5, 0.7), vec2(-0.5, -0.7), vec2(0.75, 0.0)));
    } else {                                    // pause bars
      float d = min(sdBox(p - vec2(-0.36, 0.0), vec2(0.17, 0.66)), sdBox(p - vec2(0.36, 0.0), vec2(0.17, 0.66)));
      a = 1.0 - smoothstep(-aa, aa, d);
    }
    a *= uAlpha;
    if (a < 0.003) discard;
    gl_FragColor = vec4(c, a);
  }`;

export class Icon extends THREE.Mesh {
  constructor(kind, o = {}) {
    const h = o.size ?? 0.5, w = o.w ?? (kind === ICON.stars3 ? h * 3 : h);
    super(QUAD, new THREE.ShaderMaterial(flat({
      vertexShader: ICON_VS, fragmentShader: ICON_FS,
      uniforms: {
        uSize: { value: new THREE.Vector2(w, h) }, uIcon: { value: kind }, uColor: { value: col(o.color ?? INK, o.boost ?? 1) },
        uOff: { value: col(o.off ?? 0x3a4866) }, uOn: { value: new THREE.Vector3(1, 1, 1) }, uSolid: { value: o.solid ?? 1 },
        uAlpha: { value: 1 }, uTime: clock,
      },
    })));
    this.w = w; this.h = h;
    this.renderOrder = o.order ?? 20;
    this.frustumCulled = false;
    this._a = 1;
  }
  get alpha() { return this._a; }
  set alpha(v) { this._a = v; this.material.uniforms.uAlpha.value = v; this.visible = v > 0.003; }
  setColor(hex, boost = 1) { this.material.uniforms.uColor.value.set(hex).multiplyScalar(boost); }
  set solid(v) { this.material.uniforms.uSolid.value = v; }
  setOn(a, b, c) { this.material.uniforms.uOn.value.set(a ? 1 : 0, b ? 1 : 0, c ? 1 : 0); }
}

// ------------------------------------------------------------------ button
// A panel with a label and/or icon that lifts toward the camera, leans
// toward the pointer and glows when it has the pointer or keyboard focus.
export class Button extends THREE.Group {
  constructor(font, o = {}) {
    super();
    this.w = o.w ?? 3; this.h = o.h ?? 0.9;
    this.onClick = o.onClick || null;
    this.enabled = true;
    this.hot = 0; this.press = 0; this.hovered = false; this.down = false;
    this.inner = new THREE.Group();
    this.add(this.inner);
    this._cut = o.cut;
    this.panel = new Panel({ w: this.w, h: this.h, edge: o.edge ?? CYAN, primary: o.primary, cut: o.cut, fillA: o.fillA, border: o.border, boost: o.boost, glow: o.glow });
    this.inner.add(this.panel);
    this.parts = [this.panel];
    if (o.label != null) {
      this.label = new Text(font, { face: o.face || "display", size: o.size ?? this.h * 0.3, text: o.label, color: o.color ?? INK, boost: o.textBoost ?? 1.1, track: o.track ?? 0.06, mono: o.mono });
      this.label.position.set(o.labelX ?? 0, o.labelY ?? 0, 0.02);
      this.inner.add(this.label); this.parts.push(this.label);
    }
    if (o.icon != null) {
      this.icon = new Icon(o.icon, { size: o.iconSize ?? this.h * 0.46, color: o.iconColor ?? o.color ?? INK, boost: 1.3 });
      this.icon.position.set(o.iconX ?? 0, o.iconY ?? 0, 0.02);
      this.inner.add(this.icon); this.parts.push(this.icon);
    }
    this._a = 1;
  }
  add2(obj) { this.inner.add(obj); this.parts.push(obj); return obj; }
  resize(w, h) {
    this.w = w; this.h = h;
    this.panel.resize(w, h);
    this.panel.material.uniforms.uCut.value = this._cut ?? Math.min(w, h) * 0.24;
  }
  get alpha() { return this._a; }
  set alpha(v) { this._a = v; for (const p of this.parts) p.alpha = v * (p.dim ?? 1); }

  // px, py: pointer position in this button's local frame, in units.
  tick(dt, px, py) {
    const want = this.enabled && (this.hovered || this.down) ? 1 : 0;
    this.hot = damp(this.hot, want, 16, dt);
    this.press = damp(this.press, this.down ? 1 : 0, 30, dt);
    const s = 1 + this.hot * 0.05 - this.press * 0.07;
    this.inner.scale.set(s, s, 1);
    this.inner.position.z = this.hot * 0.3 - this.press * 0.18;
    const tx = this.hot * THREE.MathUtils.clamp(-py / this.h, -1, 1) * 0.22;
    const ty = this.hot * THREE.MathUtils.clamp(px / this.w, -1, 1) * 0.3;
    this.inner.rotation.x = damp(this.inner.rotation.x, tx, 14, dt);
    this.inner.rotation.y = damp(this.inner.rotation.y, ty, 14, dt);
    this.panel.hover = this.hot;
  }
}

// ------------------------------------------------------------------ slider
const METER_FS = /* glsl */`
  uniform vec2 uSize; uniform vec3 uColor, uOff; uniform float uValue, uAlpha, uHot, uSteps;
  varying vec2 vP;
  void main() {
    vec2 p = vP / uSize + 0.5;
    float skew = 0.4 * uSize.y / uSize.x;                    // segments lean like the panels' cut corners
    float x = (p.x - p.y * skew) / (1.0 - skew);
    float xi = x * uSteps, cell = floor(xi), f = fract(xi);
    float aa = max(fwidth(xi), 1e-4);
    float seg = smoothstep(0.13 - aa, 0.13 + aa, f) * (1.0 - smoothstep(0.87 - aa, 0.87 + aa, f));
    seg *= step(0.0, x) * step(x, 1.0);
    float lit = step(cell + 0.5, uValue * uSteps + 0.01);
    float lead = lit * step(uValue * uSteps - 1.0, cell + 0.5);
    float grow = 0.55 + 0.45 * (cell + 1.0) / uSteps;        // bars get taller toward full
    seg *= step(p.y, grow);
    vec3 c = mix(uOff, uColor * (0.8 + 0.5 * lead + 0.3 * uHot), lit);
    float a = seg * mix(0.7, 1.0, lit) * uAlpha;
    if (a < 0.003) discard;
    gl_FragColor = vec4(c, a);
  }`;

class Meter extends THREE.Mesh {
  constructor(o = {}) {
    super(QUAD, new THREE.ShaderMaterial(flat({
      vertexShader: ICON_VS, fragmentShader: METER_FS,
      uniforms: {
        uSize: { value: new THREE.Vector2(o.w ?? 3, o.h ?? 0.4) }, uColor: { value: col(o.color ?? CYAN, o.boost ?? 1.5) }, uOff: { value: col(o.off ?? 0x46557a) },
        uValue: { value: 0 }, uSteps: { value: o.steps ?? 10 }, uAlpha: { value: 1 }, uHot: { value: 0 },
      },
    })));
    this.renderOrder = 20; this.frustumCulled = false; this._a = 1;
  }
  get alpha() { return this._a; }
  set alpha(v) { this._a = v; this.material.uniforms.uAlpha.value = v; this.visible = v > 0.003; }
}

// A level you set by pressing or dragging along a row of bars (or with left / right).
// It answers to the same hover / press / focus handling as a Button.
export class Slider extends THREE.Group {
  constructor(font, o = {}) {
    super();
    this.isSlider = true;
    this.w = o.w ?? 8; this.h = o.h ?? 0.95;
    this.steps = o.steps ?? 10;
    this.value = -1;
    this.onChange = o.onChange || null; this.onClick = null;
    this.enabled = true; this.hot = 0; this.hovered = false; this.down = false;
    this.inner = new THREE.Group(); this.add(this.inner);
    this.panel = new Panel({ w: this.w, h: this.h, edge: o.edge ?? CYAN, cut: 0.22, fillA: 0.55, border: 0.02, glow: 0.3, boost: 1.15 });
    this.label = new Text(font, { face: "display", size: o.size ?? 0.25, text: o.label ?? "", align: "left", color: INK, boost: 1.25, track: 0.1 });
    this.meter = new Meter({ color: o.edge ?? CYAN, steps: this.steps });
    this.num = new Text(font, { face: "display", size: o.size ?? 0.25, align: "right", mono: true, color: o.edge ?? CYAN, boost: 1.45, track: 0.04 });
    this.label.position.z = this.meter.position.z = this.num.position.z = 0.02;
    this.inner.add(this.panel, this.label, this.meter, this.num);
    this.parts = [this.panel, this.label, this.meter, this.num];
    this._a = 1;
    this.resize(this.w, this.h);
    this.set(o.value ?? 0.5, true);
  }
  resize(w, h) {
    this.w = w; this.h = h;
    this.panel.resize(w, h); this.panel.material.uniforms.uCut.value = 0.22;
    this.x0 = -w / 2 + Math.min(2.6, w * 0.34); this.x1 = w / 2 - 1.35;       // where the bars start and end
    this.label.position.x = -w / 2 + 0.5;
    this.num.position.x = w / 2 - 0.45;
    const mh = h * 0.44;
    this.meter.material.uniforms.uSize.value.set(this.x1 - this.x0, mh);
    this.meter.position.x = (this.x0 + this.x1) / 2;
  }
  get alpha() { return this._a; }
  set alpha(v) { this._a = v; for (const p of this.parts) p.alpha = v; }
  set(v, silent = false) {
    v = Math.round(sat(v) * this.steps) / this.steps;
    if (v === this.value) return;
    this.value = v;
    this.meter.material.uniforms.uValue.value = v;
    this.num.set(String(Math.round(v * 100)));
    if (!silent && this.onChange) this.onChange(v);
  }
  // px: pointer x in this slider's own frame. Half a bar of slack either side makes 0 and 100 easy to hit.
  dragTo(px) { this.set((px - this.x0) / (this.x1 - this.x0) + 0.5 / this.steps - 0.03); }
  nudge(d) { this.set(this.value + d / this.steps); }
  tick(dt) {
    const want = this.enabled && (this.hovered || this.down) ? 1 : 0;
    this.hot = damp(this.hot, want, 16, dt);
    this.inner.position.z = this.hot * 0.16;
    this.panel.hover = this.hot * 0.7;
    this.meter.material.uniforms.uHot.value = this.hot;
  }
}

// ------------------------------------------------------------------ 3D lettering
// Extruded display-face text. Returns a Group holding one Mesh per letter so
// letters can move on their own; the word is centred on the group origin.
export function word3D(font, str, o = {}) {
  const size = o.size ?? 1, depth = o.depth ?? 0.22, track = o.track ?? 0.04;
  const group = new THREE.Group();
  group.letters = [];
  let x = 0;
  for (const ch of str) {
    const g = font.shapes(ch);
    if (g.shapes.length) {
      const geo = new THREE.ExtrudeGeometry(g.shapes, {
        depth: depth / size, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.022, bevelSegments: 2, curveSegments: 5,
      });
      geo.translate(-g.advance / 2, -0.36, -depth / size / 2);   // centre on the cap height
      geo.scale(size, size, size);
      const m = new THREE.Mesh(geo, o.materials);
      m.position.x = x + g.advance * size / 2;
      m.userData.x = m.position.x;
      group.add(m); group.letters.push(m);
    }
    x += (g.advance + track) * size;
  }
  const w = x - track * size;
  for (const m of group.letters) { m.position.x -= w / 2; m.userData.x = m.position.x; }
  group.w = w;
  return group;
}

// Face + glowing rim materials for word3D / star3D.
export function neonMaterials(hex, o = {}) {
  const face = new THREE.MeshStandardMaterial({
    color: new THREE.Color(hex).multiplyScalar(o.face ?? 0.1), metalness: 0.55, roughness: 0.52,
    emissive: new THREE.Color(hex), emissiveIntensity: o.faceGlow ?? 0.05,
  });
  const rim = new THREE.MeshStandardMaterial({
    color: 0x000000, metalness: 0, roughness: 1, emissive: new THREE.Color(hex), emissiveIntensity: o.rim ?? 1.15,
  });
  return [face, rim];
}

export function star3D(o = {}) {
  const s = new THREE.Shape(), R = o.r ?? 0.6, r = R * 0.45;
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? r : R;
    if (i === 0) s.moveTo(Math.cos(a) * rad, Math.sin(a) * rad); else s.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: R * 0.3, bevelEnabled: true, bevelThickness: R * 0.1, bevelSize: R * 0.08, bevelSegments: 2 });
  geo.translate(0, 0, -R * 0.15);
  return new THREE.Mesh(geo, o.materials);
}

// Final screen pass: gravity shockwaves, chromatic aberration, vignette,
// film grain, slow-mo grade and flashes. Runs after bloom, before tone map.
import * as THREE from "three";

export const MAX_RIPPLES = 4;

// One invalid pixel (NaN, Inf or negative) in the HDR buffer is enough for the
// bloom blur to smear it over the whole screen as a black frame. GPUs differ
// on where those come from (pow() of a slightly negative base, smoothstep with
// reversed edges, speculars overflowing half-float), so every custom shader
// uses these helpers and the pipeline scrubs the buffer before bloom.
export const GLSL_SAFE = /* glsl */`
  float sstep(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
  float spow(float x, float e) { return pow(max(x, 0.0), e); }
  vec3 scrub(vec3 c, float hi) {
    return vec3(c.r > 0.0 ? min(c.r, hi) : 0.0, c.g > 0.0 ? min(c.g, hi) : 0.0, c.b > 0.0 ? min(c.b, hi) : 0.0);
  }
  float scrub(float v) { return v > 0.0 ? min(v, 4.0) : 0.0; }
`;

// Largest scene-linear value allowed into bloom.
export const HDR_MAX = 16;

// First pass after the scene render: anything that is not a sane positive
// number becomes black, anything absurdly bright is capped.
export const SanitizeShader = {
  name: "Sanitize",
  uniforms: { tDiffuse: { value: null } },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; varying vec2 vUv;
    ${GLSL_SAFE}
    void main() { gl_FragColor = vec4(scrub(texture2D(tDiffuse, vUv).rgb, ${HDR_MAX}.0), 1.0); }`,
};

export const FinalShader = {
  name: "GravityFinal",
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uAspect: { value: 1 },
    uAberration: { value: 0 },      // 0..1 burst amount
    uSlow: { value: 0 },            // 0..1 slow-mo grade
    uFlash: { value: new THREE.Vector4(1, 1, 1, 0) },   // rgb + amount
    uDanger: { value: 0 },          // red edge pulse on death
    uRipples: { value: Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector4(0.5, 0.5, 99, 0)) }, // x,y,age,strength
    uWarp: { value: new THREE.Vector3(0, 0, 0) },       // directional smear (gravity dir, amount)
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime, uAspect, uAberration, uSlow, uDanger;
    uniform vec4 uFlash;
    uniform vec4 uRipples[${MAX_RIPPLES}];
    uniform vec3 uWarp;
    varying vec2 vUv;

    ${GLSL_SAFE}
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float edge = dot(c, c);

      // Expanding refraction rings from gravity flips / impacts.
      vec2 off = vec2(0.0);
      float ringGlow = 0.0;
      for (int i = 0; i < ${MAX_RIPPLES}; i++) {
        vec4 r = uRipples[i];
        if (r.w <= 0.0) continue;
        vec2 d = uv - r.xy; d.x *= uAspect;
        float dist = length(d);
        float radius = r.z * 0.8;
        float band = dist - radius;
        float w = 0.025 + r.z * 0.04;
        float k = exp(-band * band / (w * w)) * r.w * max(0.0, 1.0 - r.z * 1.25);
        off += normalize(d + 1e-5) * k * -0.016;
        ringGlow += k;
      }
      uv += off;

      // Brief smear along the new gravity direction.
      uv += uWarp.xy * uWarp.z * (edge * 0.12);

      // Chromatic aberration: always a hint at the edges, bursts on events.
      float ab = (0.0012 + uAberration * 0.012 + ringGlow * 0.006) * (0.35 + edge * 4.0);
      vec2 dir = normalize(c + 1e-5);
      vec3 col;
      uv = clamp(uv, 0.0, 1.0);
      col.r = texture2D(tDiffuse, clamp(uv + dir * ab, 0.0, 1.0)).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, clamp(uv - dir * ab, 0.0, 1.0)).b;

      col += vec3(0.35, 0.9, 1.0) * ringGlow * 0.05;

      // Slow-mo: cool, desaturated, tunnel vision.
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 cold = mix(vec3(luma), col, 0.55) * vec3(0.78, 0.95, 1.2);
      col = mix(col, cold, uSlow);

      // Vignette.
      float vig = sstep(0.95, 0.15, edge * (1.9 + uSlow * 1.4));
      col *= mix(0.42, 1.0, vig);
      col += vec3(1.0, 0.1, 0.16) * uDanger * sstep(0.08, 0.5, edge) * 0.9;

      // Faint scanlines + grain keep the "lab monitor" feel of the 2D game.
      col *= 1.0 - 0.035 * (0.5 + 0.5 * sin(gl_FragCoord.y * 2.4));
      col += (hash(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5) * 0.022;

      col = mix(col, uFlash.rgb, uFlash.a);
      gl_FragColor = vec4(scrub(col, 64.0), 1.0);
    }`,
};

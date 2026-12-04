// Web Audio: synthesized SFX (no asset files). Lazy-init on first user gesture.
//
// Voice limiter: at most MAX_VOICES simultaneous oscillators. When over the
// cap, we kill the oldest voice. This prevents the rapid-flip "noise blast"
// where a chained flip stacks 6+ overlapping square waves and clips.
const MAX_VOICES = 8;

export class AudioFx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.voices = []; // [{node, gain, endAt}]
    // Per-channel cooldowns: stops repeated identical SFX from machine-gunning.
    this._lastPlayedAt = new Map();
  }

  _ensure() {
    if (this.ctx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
  }

  resume() {
    this._ensure();
    if (this.ctx && this.ctx.state === "suspended") this.ctx.resume();
  }

  setMuted(v) {
    this.muted = v;
    if (this.master) this.master.gain.value = v ? 0 : 0.5;
  }

  // Returns true if the sound should be skipped due to per-channel cooldown.
  _onCooldown(channel, ms) {
    const now = (this.ctx ? this.ctx.currentTime : 0) * 1000;
    const last = this._lastPlayedAt.get(channel) || 0;
    if (now - last < ms) return true;
    this._lastPlayedAt.set(channel, now);
    return false;
  }

  // Cull dead voices and ensure we don't exceed MAX_VOICES. If we do, kill the
  // oldest immediately so a new sound can play.
  _reapVoices() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.voices = this.voices.filter(v => v.endAt > now);
    while (this.voices.length >= MAX_VOICES) {
      const v = this.voices.shift();
      try { v.gain.gain.cancelScheduledValues(now); v.gain.gain.setValueAtTime(0.0001, now); } catch {}
    }
  }

  // Per-channel cooldowns (ms) prevent SFX flooding on rapid events.
  flip() {
    if (this._onCooldown("flip", 30)) return;
    this._tone({ freq: 90, type: "square", dur: 0.07, gain: 0.5, decay: 0.9 });
    this._tone({ freq: 180, type: "sine", dur: 0.12, gain: 0.25, decay: 0.85 });
  }
  land() {
    if (this._onCooldown("land", 60)) return;
    this._tone({ freq: 60, type: "square", dur: 0.06, gain: 0.35, decay: 0.6 });
  }
  die() {
    this._noiseBurst(0.18, 0.6);
    this._tone({ freq: 220, type: "sawtooth", dur: 0.18, gain: 0.4, decay: 0.4, slideTo: 80 });
  }
  win() {
    const t = this.ctx ? this.ctx.currentTime : 0;
    [523, 659, 784, 988].forEach((f, i) => {
      this._tone({ freq: f, type: "triangle", dur: 0.12, gain: 0.3, decay: 0.7, when: t + i * 0.07 });
    });
  }
  click() {
    if (this._onCooldown("click", 40)) return;
    this._tone({ freq: 720, type: "square", dur: 0.04, gain: 0.18, decay: 0.5 });
  }
  hover() {
    if (this._onCooldown("hover", 50)) return;
    this._tone({ freq: 1180, type: "sine", dur: 0.03, gain: 0.07, decay: 0.5 });
  }
  star(i = 0) {
    this._tone({ freq: [784, 988, 1319][i] || 784, type: "triangle", dur: 0.16, gain: 0.26, decay: 0.75 });
    this._tone({ freq: ([784, 988, 1319][i] || 784) * 2, type: "sine", dur: 0.1, gain: 0.1, decay: 0.7 });
  }
  laser() {
    if (this._onCooldown("laser", 80)) return;
    this._tone({ freq: 1400, type: "sawtooth", dur: 0.12, gain: 0.07, decay: 0.5, slideTo: 700 });
  }
  bounce() {
    if (this._onCooldown("bounce", 60)) return;
    this._tone({ freq: 320, type: "sine", dur: 0.1, gain: 0.3, decay: 0.6, slideTo: 720 });
  }
  shatter() {
    this._noiseBurst(0.22, 0.35);
    [2100, 2900, 3700].forEach((f, i) => this._tone({ freq: f, type: "triangle", dur: 0.05, gain: 0.12, decay: 0.9, when: (this.ctx ? this.ctx.currentTime : 0) + i * 0.025 }));
  }
  door(open) {
    if (this._onCooldown("door", 80)) return;
    this._tone({ freq: open ? 140 : 220, type: "sawtooth", dur: 0.16, gain: 0.16, decay: 0.6, slideTo: open ? 280 : 110 });
  }
  thud(k = 1) {
    if (this._onCooldown("thud", 70)) return;
    this._tone({ freq: 70, type: "sine", dur: 0.09, gain: Math.min(0.5, 0.2 + 0.25 * k), decay: 0.8, slideTo: 38 });
  }
  pickup() {
    const t0 = this.ctx ? this.ctx.currentTime : 0;
    [880, 1320, 1760].forEach((f, i) => this._tone({ freq: f, type: "triangle", dur: 0.09, gain: 0.2, decay: 0.7, when: t0 + i * 0.06 }));
  }

  _tone({ freq = 440, type = "sine", dur = 0.1, gain = 0.3, decay = 0.6, when = 0, slideTo = null }) {
    this._ensure();
    if (!this.ctx || this.muted) return;
    this._reapVoices();
    const ctx = this.ctx;
    const t = when || ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur * (1 + decay));
    osc.connect(g).connect(this.master);
    osc.start(t);
    const endAt = t + dur * (1 + decay) + 0.02;
    osc.stop(endAt);
    this.voices.push({ node: osc, gain: g, endAt });
  }

  _noiseBurst(dur, gain) {
    this._ensure();
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(this.master);
    src.start();
  }
}

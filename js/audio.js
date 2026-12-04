// Sound. Two halves share one Web Audio graph:
//
//   music   a looping soundtrack, one piece for the menus and one per world.
//           Pieces crossfade, duck under jingles, go muffled when the game is
//           paused and sag in pitch during slow-motion and on death.
//   effects synthesized on the spot from oscillators, FM bells and filtered
//           noise, with a little room reverb. Pitched effects follow the key
//           of whatever piece is playing.
//
//   voices ─► sfxDry ─┬───────────────► sfxBus ─┐
//             sfxWet ─┴─► reverb ─────►         ├─► master ─► limiter ─► out
//   track ─► filter ─► state ─► duck ─► musicBus┘
//
// Browsers only let audio start from a user gesture, so nothing is created
// until the first press or key. The compressed music is fetched before that.
const MUSIC_DIR = "assets/music/";
const MUSIC_TRIM = 0.85;        // music sits a little under the effects at equal slider settings
const MAX_VOICES = 28;
const PENTA = { minor: [0, 3, 5, 7, 10], major: [0, 2, 4, 7, 9] };

export class AudioFx {
  constructor(save) {
    this.save = save;
    this.ctx = null;
    this.vol = { music: save ? save.setting("music", 0.7) : 0.7, sfx: save ? save.setting("sfx", 0.8) : 0.8 };
    this.manifest = null;
    this.files = new Map();          // id -> { bytes: Promise<ArrayBuffer>, audio: Promise<AudioBuffer> | null }
    this.want = null;                // the piece that should be playing
    this.cur = null;                 // { id, src, gain }
    this.state = { paused: false, slow: false, dead: false };
    this.key = { root: 9, minor: true };
    this.voices = 0;
    this._last = new Map();
    this._manifestP = fetch(MUSIC_DIR + "tracks.json")
      .then((r) => { if (!r.ok) throw new Error("tracks.json " + r.status); return r.json(); })
      .then((m) => { this.manifest = m; this._sync(); return m; })
      .catch((err) => { console.warn("No soundtrack:", err.message); return null; });
    const unlock = () => this.resume();
    for (const ev of ["pointerdown", "pointerup", "touchend", "click", "keydown"]) window.addEventListener(ev, unlock, { capture: true, passive: true });
    document.addEventListener("visibilitychange", () => {
      if (!this.ctx) return;
      if (document.hidden) this.ctx.suspend().catch(() => {});
      else this.resume();
    });
  }

  // ------------------------------------------------------------ graph
  _ensure() {
    if (this.ctx) return true;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return false;
    const ctx = this.ctx = new Ctx({ latencyHint: "interactive" });
    const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };

    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -6; this.limiter.knee.value = 6; this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.003; this.limiter.release.value = 0.18;
    this.limiter.connect(ctx.destination);
    this.master = gain(0.9, this.limiter);

    this.sfxBus = gain(this.vol.sfx, this.master);
    this.sfxDry = gain(1, this.sfxBus);
    this.sfxWet = gain(1, this.sfxBus);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._room(1.3);
    this.sfxWet.connect(this.reverb);
    this.reverb.connect(gain(0.26, this.sfxBus));

    this.musicBus = gain(this.vol.music * MUSIC_TRIM, this.master);
    this.duck = gain(1, this.musicBus);
    this.stateGain = gain(1, this.duck);
    this.filter = ctx.createBiquadFilter();
    this.filter.type = "lowpass"; this.filter.Q.value = 0.6;
    this.open = Math.min(20000, ctx.sampleRate / 2 - 1500);
    this.filter.frequency.value = this.open;
    this.filter.connect(this.stateGain);

    const n = this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this._applyState();
    return true;
  }

  // A small bright room: decaying noise, darker as it fades.
  _room(seconds) {
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len, k = 0.25 + 0.7 * t;             // one-pole low-pass that closes over time
        lp += (1 - k) * ((Math.random() * 2 - 1) - lp);
        d[i] = lp * Math.pow(1 - t, 2.6) * (i < 400 ? i / 400 : 1);
      }
    }
    return buf;
  }

  // Called from every user gesture: start the context if the browser now allows it.
  resume() {
    if (!this._ensure() || document.hidden) return;
    if (this.ctx.state === "running") { if (this.want !== (this.cur && this.cur.id)) this._sync(); return; }
    const p = this.ctx.resume();
    if (p && p.then) p.then(() => this._sync()).catch(() => {});
  }
  get running() { return !!this.ctx && this.ctx.state === "running"; }

  setVolume(kind, v) {
    v = Math.min(1, Math.max(0, v));
    this.vol[kind] = v;
    if (this.save) this.save.setSetting(kind, v);
    if (!this.ctx) return;
    const node = kind === "music" ? this.musicBus : this.sfxBus;
    node.gain.setTargetAtTime(kind === "music" ? v * MUSIC_TRIM : v, this.ctx.currentTime, 0.03);
  }

  // ------------------------------------------------------------ music
  // Fetch a piece's compressed bytes ahead of time (works before the first gesture).
  preload(id) {
    if (!id) return null;
    let f = this.files.get(id);
    if (!f) {
      f = { audio: null, bytes: this._manifestP.then((m) => {
        const t = m && m.tracks[id];
        if (!t) throw new Error("unknown track " + id);
        return fetch(MUSIC_DIR + t.file).then((r) => { if (!r.ok) throw new Error(t.file + " " + r.status); return r.arrayBuffer(); });
      }) };
      f.bytes.catch(() => { this.files.delete(id); });
      this.files.set(id, f);
    }
    return f;
  }
  _decoded(id) {
    const f = this.preload(id);
    if (!f.audio) {
      // decodeAudioData takes ownership of the buffer it is given, so hand it a copy
      f.audio = f.bytes.then((bytes) => new Promise((ok, bad) => this.ctx.decodeAudioData(bytes.slice(0), ok, bad)));
      f.audio.catch(() => { f.audio = null; });
    }
    return f.audio;
  }
  trackForWorld(world) { return (this.manifest && this.manifest.worlds && this.manifest.worlds[world]) || null; }
  // Get a world's piece ready before it is needed, so the change of music is immediate.
  preloadWorld(world) {
    this._manifestP.then((m) => {
      const id = m && m.worlds && m.worlds[world];
      if (!id) return;
      this.preload(id);
      if (this.running) this._decoded(id).catch(() => {});
    });
  }
  get nowPlaying() { return this.cur && this.manifest ? this.manifest.tracks[this.cur.id] : null; }

  // Which piece should be playing (null for silence). Safe to call every frame.
  setTrack(id) {
    if (id === this.want) return;
    this.want = id;
    this.preload(id);
    this._sync();
  }

  async _sync() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || !this.manifest || this._busy) return;
    const id = this.want;
    if ((this.cur ? this.cur.id : null) === id) return;
    if (!id || !this.manifest.tracks[id]) { this._fadeOut(1.2); return; }
    this._busy = true;
    let buf = null;
    try { buf = await this._decoded(id); } catch (err) { console.warn("Music failed to load:", id, err && err.message); }
    this._busy = false;
    if (this.want !== id) return this._sync();             // changed our mind while it was decoding
    if (!buf || ctx.state !== "running") return;

    const first = !this.cur && !this._played;
    this._fadeOut(1.6);
    const m = this.manifest.tracks[id], t = ctx.currentTime + 0.04;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf; src.loop = true; src.loopStart = m.loopStart; src.loopEnd = m.loopEnd;
    src.playbackRate.value = this._rate();
    g.gain.setValueAtTime(0, t);
    g.gain.setTargetAtTime(m.gain ?? 1, t, first ? 0.6 : 0.4);
    src.connect(g).connect(this.filter);
    src.start(t, m.loopStart);
    this.cur = { id, src, gain: g, startedAt: t };
    this._played = true;
    if (m.root != null) this.key = { root: m.root, minor: m.mode !== "major" };
    // keep the decoded audio of this piece and the menu's; the rest can be decoded again from their bytes
    for (const [k, f] of this.files) if (k !== id && k !== "menu") f.audio = null;
  }
  _fadeOut(seconds) {
    const c = this.cur;
    if (!c) return;
    this.cur = null;
    const t = this.ctx.currentTime;
    c.gain.gain.cancelScheduledValues(t);
    c.gain.gain.setTargetAtTime(0, t, seconds / 4);
    c.src.stop(t + seconds * 1.5);
    c.src.onended = () => { try { c.gain.disconnect(); } catch {} };
  }

  // What the game is doing right now; the music reacts. Safe to call every frame.
  setState(paused, slow, dead) {
    const s = this.state;
    if (s.paused === paused && s.slow === slow && s.dead === dead) return;
    s.paused = paused; s.slow = slow; s.dead = dead;
    this._applyState();
  }
  _applyState() {
    if (!this.ctx) return;
    const { paused, slow, dead } = this.state, t = this.ctx.currentTime;
    const cutoff = paused ? 520 : dead ? 800 : slow ? 1500 : this.open;
    this.filter.frequency.cancelScheduledValues(t);
    this.filter.frequency.setTargetAtTime(cutoff, t, cutoff < this.open ? 0.07 : 0.12);
    this.stateGain.gain.setTargetAtTime(paused ? 0.6 : 1, t, 0.1);
    if (this.cur) this.cur.src.playbackRate.setTargetAtTime(this._rate(), t, dead ? 0.12 : 0.06);
  }
  _rate() { const s = this.state; return s.paused ? 1 : s.dead ? 0.74 : s.slow ? 0.84 : 1; }

  // Pull the music down for a moment so a jingle can be heard.
  _duck(level, hold, release = 0.5) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, p = this.duck.gain;
    p.cancelScheduledValues(t);
    p.setTargetAtTime(level, t, 0.03);
    p.setTargetAtTime(1, t + hold, release / 3);
  }

  // ------------------------------------------------------------ voices
  _can(channel, ms) {
    if (!this.ctx || this.ctx.state !== "running" || this.vol.sfx <= 0.001) return false;
    if (channel) {
      const now = this.ctx.currentTime * 1000, last = this._last.get(channel) ?? -1e9;
      if (now - last < ms) return false;
      this._last.set(channel, now);
    }
    return this.voices < MAX_VOICES;
  }
  _track(node) { this.voices++; node.onended = () => { this.voices--; }; }
  // Frequency of a scale step in the key of the current piece (pentatonic, so nothing clashes).
  _hz(step, octave = 0) {
    const sc = this.key.minor ? PENTA.minor : PENTA.major;
    const semis = sc[((step % 5) + 5) % 5] + 12 * Math.floor(step / 5) + 12 * octave + this.key.root;
    return 261.63 * Math.pow(2, semis / 12);
  }
  _semi(semis) { return 261.63 * Math.pow(2, (semis + this.key.root) / 12); }

  // Fast rise, then a natural decay that is all but gone `dur` seconds in.
  _env(param, t, peak, attack, dur) {
    param.setValueAtTime(0, t);
    param.linearRampToValueAtTime(peak, t + attack);
    param.setTargetAtTime(0, t + attack, Math.max(0.004, (dur - attack) / 5));
  }

  // One enveloped oscillator, optionally through its own low-pass.
  _osc(t, { type = "sine", f = 440, to = 0, glide = 0, dur = 0.15, gain = 0.2, attack = 0.004, detune = 0, lp = 0, lpTo = 0, out = null }) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.detune.value = detune;
    o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + (glide || dur));
    this._env(g.gain, t, gain, attack, dur);
    let head = o;
    if (lp) {
      const fl = ctx.createBiquadFilter(); fl.type = "lowpass"; fl.Q.value = 0.9;
      fl.frequency.setValueAtTime(lp, t);
      if (lpTo) fl.frequency.exponentialRampToValueAtTime(lpTo, t + dur);
      o.connect(fl); head = fl;
    }
    head.connect(g); g.connect(out || this.sfxWet);
    o.start(t); o.stop(t + dur + 0.03);
    this._track(o);
    return o;
  }
  // A burst of filtered noise; the filter can sweep.
  _noise(t, { dur = 0.1, gain = 0.2, type = "bandpass", f = 1000, to = 0, q = 1, attack = 0.003, out = null }) {
    const ctx = this.ctx, s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.noise;
    fl.type = type; fl.Q.value = q;
    fl.frequency.setValueAtTime(f, t);
    if (to) fl.frequency.exponentialRampToValueAtTime(to, t + dur);
    this._env(g.gain, t, gain, attack, dur);
    s.connect(fl); fl.connect(g); g.connect(out || this.sfxWet);
    s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.03);
    this._track(s);
  }
  // A struck bell: two-operator FM whose brightness dies away faster than its level.
  _bell(t, f, { dur = 0.7, gain = 0.14, bright = 1, out = null } = {}) {
    const ctx = this.ctx, car = ctx.createOscillator(), mod = ctx.createOscillator(), idx = ctx.createGain(), g = ctx.createGain();
    car.frequency.value = f; mod.frequency.value = f * 3.5;
    idx.gain.setValueAtTime(f * 1.6 * bright, t);
    idx.gain.exponentialRampToValueAtTime(Math.max(1, f * 0.04), t + dur * 0.45);
    mod.connect(idx); idx.connect(car.frequency);
    this._env(g.gain, t, gain, 0.003, dur);
    car.connect(g); g.connect(out || this.sfxWet);
    car.start(t); mod.start(t); car.stop(t + dur + 0.03); mod.stop(t + dur + 0.03);
    this._track(car);
  }

  // ------------------------------------------------------------ effects
  // Gravity turns: a rush of air in the direction of the turn, weight shifting, and a soft note.
  flip(dir = "down") {
    if (!this._can("flip", 30)) return;
    const t = this.ctx.currentTime, rising = dir !== "down";
    this._noise(t, { dur: 0.17, gain: 0.13, f: rising ? 520 : 2400, to: rising ? 2800 : 420, q: 1.3 });
    this._osc(t, { f: 150, to: 50, dur: 0.15, gain: 0.3, out: this.sfxDry });
    const step = { down: 0, left: 2, right: 3, up: 5 }[dir] ?? 0;
    this._osc(t, { type: "triangle", f: this._hz(step), dur: 0.16, gain: 0.07, attack: 0.006 });
    this._osc(t, { f: this._hz(step, 1), dur: 0.09, gain: 0.025 });
  }
  land(speed = 500) {
    if (!this._can("land", 60)) return;
    const t = this.ctx.currentTime, k = Math.min(1, Math.max(0.12, (speed - 150) / 900));
    this._osc(t, { f: 118, to: 44, dur: 0.12, gain: 0.1 + 0.26 * k, out: this.sfxDry });
    this._noise(t, { dur: 0.05, gain: 0.03 + 0.1 * k, type: "lowpass", f: 1400, to: 240, q: 0.5, out: this.sfxDry });
  }
  die() {
    if (!this._can("die", 120)) return;
    const t = this.ctx.currentTime;
    this._noise(t, { dur: 0.4, gain: 0.26, type: "lowpass", f: 7000, to: 260, q: 0.6 });
    for (const d of [-16, 16]) this._osc(t, { type: "sawtooth", f: this._semi(-5), to: this._semi(-24), dur: 0.42, gain: 0.1, detune: d, lp: 2600, lpTo: 300 });
    this._osc(t, { f: 96, to: 30, dur: 0.45, gain: 0.34, out: this.sfxDry });
    for (let i = 0; i < 4; i++) this._osc(t + 0.03 + i * 0.045, { type: "square", f: this._hz(5 - i * 2, 1), dur: 0.04, gain: 0.035, lp: 3200 });
    this._duck(0.6, 0.35, 0.5);
  }
  win() {
    if (!this._can("win", 300)) return;
    const t = this.ctx.currentTime, third = this.key.minor ? 15 : 16;
    [0, 7, 12, third, 19].forEach((s, i) => this._bell(t + i * 0.085, this._semi(s), { dur: i < 3 ? 0.5 : 1.3, gain: 0.085 }));
    this._bell(t + 0.34, this._semi(24), { dur: 1.4, gain: 0.045, bright: 0.6 });
    this._noise(t + 0.3, { dur: 0.9, gain: 0.035, type: "highpass", f: 6500, attack: 0.08 });
    this._osc(t, { f: this._semi(-12), dur: 0.9, gain: 0.1, attack: 0.02, out: this.sfxDry });
    this._duck(0.4, 1.3, 1.2);
  }
  star(i = 0) {
    if (!this._can(null)) return;
    const t = this.ctx.currentTime, s = [12, this.key.minor ? 15 : 16, 19][i] ?? 12;
    this._bell(t, this._semi(s), { dur: 0.8, gain: 0.15 });
    this._bell(t + 0.02, this._semi(s + 12), { dur: 0.5, gain: 0.05, bright: 0.5 });
    this._noise(t, { dur: 0.25, gain: 0.03, type: "highpass", f: 7000 });
  }
  pickup() {
    if (!this._can("pickup", 60)) return;
    const t = this.ctx.currentTime;
    [5, 7, 8, 10].forEach((st, i) => this._bell(t + i * 0.05, this._hz(st), { dur: 0.45, gain: 0.12, bright: 0.8 }));
    this._noise(t, { dur: 0.3, gain: 0.04, type: "highpass", f: 6000 });
  }
  click() {
    if (!this._can("click", 40)) return;
    const t = this.ctx.currentTime;
    this._noise(t, { dur: 0.018, gain: 0.1, type: "highpass", f: 3500, attack: 0.001, out: this.sfxDry });
    this._osc(t, { f: 1500, to: 820, dur: 0.06, gain: 0.11, attack: 0.001, out: this.sfxDry });
    this._osc(t, { type: "triangle", f: this._hz(5), dur: 0.09, gain: 0.05 });
  }
  hover() {
    if (!this._can("hover", 50)) return;
    this._osc(this.ctx.currentTime, { f: 2300, to: 2000, dur: 0.035, gain: 0.03, attack: 0.002, out: this.sfxDry });
  }
  // A step on a level meter: higher as the level rises.
  tick(v = 0.5) {
    if (!this._can("tick", 25)) return;
    this._osc(this.ctx.currentTime, { type: "triangle", f: 500 + 900 * v, dur: 0.05, gain: 0.09, attack: 0.001, out: this.sfxDry });
  }
  pause(on) {
    if (!this._can("pause", 80)) return;
    const t = this.ctx.currentTime, steps = on ? [8, 5] : [5, 8];
    steps.forEach((st, i) => this._bell(t + i * 0.07, this._hz(st), { dur: 0.3, gain: 0.08, bright: 0.5 }));
  }
  plate() {
    if (!this._can("plate", 60)) return;
    const t = this.ctx.currentTime;
    this._noise(t, { dur: 0.02, gain: 0.1, type: "highpass", f: 2500, attack: 0.001, out: this.sfxDry });
    this._osc(t, { type: "square", f: 190, to: 120, dur: 0.07, gain: 0.09, lp: 900, out: this.sfxDry });
    this._osc(t + 0.02, { type: "triangle", f: this._hz(3), dur: 0.12, gain: 0.06 });
  }
  laser() {
    if (!this._can("laser", 90)) return;
    const t = this.ctx.currentTime;
    this._osc(t, { type: "sawtooth", f: 1900, to: 430, dur: 0.17, gain: 0.08, lp: 5000, lpTo: 900 });
    this._osc(t, { type: "square", f: 950, to: 215, dur: 0.17, gain: 0.04, lp: 2400 });
    this._noise(t, { dur: 0.05, gain: 0.04, f: 3200, q: 2 });
  }
  bounce() {
    if (!this._can("bounce", 60)) return;
    const t = this.ctx.currentTime;
    this._osc(t, { f: 190, to: 640, glide: 0.1, dur: 0.22, gain: 0.24 });
    this._osc(t, { type: "triangle", f: 380, to: 1280, glide: 0.1, dur: 0.14, gain: 0.05 });
    this._noise(t, { dur: 0.04, gain: 0.05, type: "lowpass", f: 900, out: this.sfxDry });
  }
  shatter() {
    if (!this._can("shatter", 60)) return;
    const t = this.ctx.currentTime;
    this._noise(t, { dur: 0.32, gain: 0.2, type: "highpass", f: 2600 });
    this._noise(t, { dur: 0.05, gain: 0.16, type: "lowpass", f: 1200, out: this.sfxDry });
    for (let i = 0; i < 7; i++) {
      this._osc(t + Math.random() * 0.07, { f: 2000 + Math.random() * 5200, dur: 0.06 + Math.random() * 0.24, gain: 0.02 + Math.random() * 0.035, attack: 0.001 });
    }
  }
  door(open) {
    if (!this._can("door", 80)) return;
    const t = this.ctx.currentTime;
    this._osc(t, { type: "sawtooth", f: open ? 85 : 190, to: open ? 190 : 80, dur: 0.22, gain: 0.1, lp: 1300, attack: 0.02 });
    this._noise(t, { dur: 0.2, gain: 0.03, f: 1800, to: open ? 3200 : 900, q: 3, attack: 0.03 });
    this._osc(t + 0.2, { f: 140, to: 58, dur: 0.08, gain: 0.2, out: this.sfxDry });
    this._noise(t + 0.2, { dur: 0.025, gain: 0.07, type: "highpass", f: 2000, attack: 0.001 });
  }
  thud(k = 1) {
    if (!this._can("thud", 70)) return;
    const t = this.ctx.currentTime;
    k = Math.min(1.2, Math.max(0.2, k));
    this._osc(t, { f: 96, to: 36, dur: 0.17, gain: Math.min(0.42, 0.16 + 0.24 * k), out: this.sfxDry });
    this._noise(t, { dur: 0.09, gain: 0.11 * k, type: "lowpass", f: 600, to: 130, q: 0.5 });
  }
}

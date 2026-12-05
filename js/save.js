// Persistent save (localStorage)
export class Save {
  constructor(key) {
    this.key = key;
    this.data = this._load();
  }
  _load() {
    try {
      const raw = localStorage.getItem(this.key);
      if (!raw) return { cleared: {}, best: {}, shard: {}, par: {}, settings: {}, runs: {}, bestRevisions: {}, playtest: {} };
      const obj = JSON.parse(raw);
      return { cleared: obj.cleared || {}, best: obj.best || {}, shard: obj.shard || {}, par: obj.par || {}, settings: obj.settings || {}, runs: obj.runs || {}, bestRevisions: obj.bestRevisions || {}, playtest: obj.playtest || {} };
    } catch {
      return { cleared: {}, best: {}, shard: {}, par: {}, settings: {}, runs: {}, bestRevisions: {}, playtest: {} };
    }
  }
  _save() {
    try { localStorage.setItem(this.key, JSON.stringify(this.data)); } catch {}
  }
  resetProgress() {
    const settings = { ...this.data.settings };
    this.data = { cleared: {}, best: {}, shard: {}, par: {}, settings, runs: {}, bestRevisions: {}, playtest: {} };
    this._save();
  }
  isCleared(id) { return !!this.data.cleared[id]; }
  setCleared(id) { this.data.cleared[id] = true; this._save(); }
  getBest(id, revision = 1) { return (this.data.bestRevisions[id] || 1) === revision ? this.data.best[id] || null : null; }
  setBest(id, time, revision = 1) {
    const cur = this.getBest(id, revision);
    if (cur == null || time < cur) {
      this.data.best[id] = time;
      this.data.bestRevisions[id] = revision;
      this._save();
    }
  }
  getRun(id, revision = 1) {
    const run = this.data.runs[id];
    return run && (run.revision || 1) === revision && Number.isFinite(run.flips) && Array.isArray(run.samples) ? run : null;
  }
  setRun(id, flips, samples, time, shard = false, revision = 1) {
    const previous = this.getRun(id, revision);
    // Prefer a complete shard route, then fewer flips, then faster time.
    if (previous) {
      const previousShard = !!previous.shard;
      if (previousShard && !shard) return;
      if (previousShard === shard &&
          (previous.flips < flips || (previous.flips === flips && previous.time <= time))) return;
    }
    this.data.runs[id] = { flips, time, shard, revision, samples: samples.map(sample => [...sample]) };
    this._save();
  }
  playtest(id, revision = 1) {
    const key = id + "@" + revision;
    return this.data.playtest[key] || (this.data.playtest[key] = {
      attempts: 0, restarts: 0, deaths: 0, undos: 0, hints: 0, clears: 0,
      seconds: 0, hotspots: {},
    });
  }
  recordPlaytest(id, revision, event, detail) {
    const stats = this.playtest(id, revision);
    stats[event]++;
    if (event === "deaths" && detail) {
      const spot = detail.cause + " at " + Math.floor(detail.x / 32) + "," + Math.floor(detail.y / 32);
      stats.hotspots[spot] = (stats.hotspots[spot] || 0) + 1;
    }
    this._save();
  }
  flush() { this._save(); }
  // Medals are earned independently and never lost.
  setMedals(id, { shard, par }) {
    if (shard) this.data.shard[id] = true;
    if (par) this.data.par[id] = true;
    this._save();
  }
  stars(id) { return (this.data.cleared[id] ? 1 : 0) + (this.data.shard[id] ? 1 : 0) + (this.data.par[id] ? 1 : 0); }
  totalStars() { return Object.keys(this.data.cleared).reduce((n, id) => n + this.stars(id), 0); }
  clearedCount() { return Object.keys(this.data.cleared).length; }
  // Player preferences (volumes, haptics).
  setting(key, fallback) { const v = this.data.settings[key]; return v === undefined ? fallback : v; }
  setSetting(key, value) { this.data.settings[key] = value; this._save(); }
}

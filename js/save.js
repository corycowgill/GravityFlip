// Persistent save (localStorage)
export class Save {
  constructor(key) {
    this.key = key;
    this.data = this._load();
  }
  _load() {
    try {
      const raw = localStorage.getItem(this.key);
      if (!raw) return { cleared: {}, best: {}, shard: {}, par: {} };
      const obj = JSON.parse(raw);
      return { cleared: obj.cleared || {}, best: obj.best || {}, shard: obj.shard || {}, par: obj.par || {} };
    } catch {
      return { cleared: {}, best: {}, shard: {}, par: {} };
    }
  }
  _save() {
    try { localStorage.setItem(this.key, JSON.stringify(this.data)); } catch {}
  }
  isCleared(id) { return !!this.data.cleared[id]; }
  setCleared(id) { this.data.cleared[id] = true; this._save(); }
  getBest(id) { return this.data.best[id] || null; }
  setBest(id, time) {
    const cur = this.data.best[id];
    if (cur == null || time < cur) {
      this.data.best[id] = time;
      this._save();
    }
  }
  // Medals are earned independently and never lost.
  setMedals(id, { shard, par }) {
    if (shard) this.data.shard[id] = true;
    if (par) this.data.par[id] = true;
    this._save();
  }
  stars(id) { return (this.data.cleared[id] ? 1 : 0) + (this.data.shard[id] ? 1 : 0) + (this.data.par[id] ? 1 : 0); }
  totalStars() { return Object.keys(this.data.cleared).reduce((n, id) => n + this.stars(id), 0); }
  clearedCount() { return Object.keys(this.data.cleared).length; }
}

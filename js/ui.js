// UI: shows/hides DOM overlays and wires buttons to game actions.
export class UI {
  constructor({ engine, game, audio, save, levels }) {
    this.engine = engine;
    this.game = game;
    this.audio = audio;
    this.save = save;
    this.levels = levels;

    this.el = {
      menu:    document.getElementById("overlay-menu"),
      levels:  document.getElementById("overlay-levels"),
      how:     document.getElementById("overlay-how"),
      win:     document.getElementById("overlay-win"),
      hud:     document.getElementById("hud"),
      touch:   document.getElementById("touch"),
      grid:    document.getElementById("level-grid"),
      name:    document.getElementById("level-name"),
      stats:   document.getElementById("win-stats"),
      timer:   document.getElementById("hud-timer"),
      best:    document.getElementById("hud-best"),
      intro:   document.getElementById("intro-toast"),
      flips:   document.getElementById("hud-flips"),
      shard:   document.getElementById("hud-shard"),
      stars:   document.getElementById("win-stars"),
      total:   document.getElementById("menu-stars"),
    };
    this._introShown = new Set(); // level ids whose intro has been shown this session
    this._wire();
    this._startHudTicker();

    // Hook game callbacks
    this.game.onWin = (info) => this.showWin(info);

    // Restart and back buttons via input events
    this.engine.input.on("escape", () => {
      if (this.currentOverlay === this.el.menu) return;
      this.showMenu();
    });
  }

  // Update the live timer + best-time display 6 times/sec — frequent enough
  // to feel responsive without thrashing the DOM.
  _startHudTicker() {
    setInterval(() => {
      if (this.game.state !== "play") return;
      if (!this.el.timer) return;
      this.el.timer.textContent = this.game.elapsed.toFixed(2);
      const best = this.save.getBest(this.game.def && this.game.def.id);
      if (best != null) this.el.best.textContent = `BEST ${best.toFixed(2)}`;
      else if (this.el.best) this.el.best.textContent = "";
      this._updateHudGoals();
    }, 160);
  }

  // Flip counter against par, and whether the shard has been picked up.
  _updateHudGoals() {
    const g = this.game, def = g.def;
    if (!def || !this.el.flips) return;
    this.el.flips.textContent = `FLIPS ${g.flips} / ${def.par}`;
    this.el.flips.classList.toggle("over", g.flips > def.par);
    this.el.shard.classList.toggle("hidden", !g.shardsTotal);
    this.el.shard.classList.toggle("got", g.shards >= g.shardsTotal);
  }

  onShard() {
    this._updateHudGoals();
    if (!this.el.shard) return;
    this.el.shard.classList.remove("pop");
    void this.el.shard.offsetWidth;        // restart the animation
    this.el.shard.classList.add("pop");
  }

  _starsHtml(flags) {
    return flags.map(on => `<span class="star${on ? " on" : ""}">★</span>`).join("");
  }

  _wire() {
    const tap = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("click", () => { this.audio.resume(); this.audio.click(); fn(); });
    };
    tap("btn-play", () => {
      // Play first uncleared level, else first level
      const next = this._firstUncleared() || this.levels[0];
      this.startLevel(next);
    });
    tap("btn-levels", () => this.showLevels());
    tap("btn-how", () => this.showHow());
    tap("btn-levels-back", () => this.showMenu());
    tap("btn-how-back", () => this.showMenu());
    tap("btn-menu", () => this.showMenu());
    tap("btn-restart", () => this.game.restart());
    tap("btn-next", () => {
      const idx = this.levels.findIndex(l => l.id === this.game.def.id);
      const next = this.levels[idx + 1];
      if (next) this.startLevel(next);
      else this.showLevels();
    });
    tap("btn-replay", () => {
      this._hideAll();
      this.el.hud.classList.remove("hidden");
      this.el.touch.classList.remove("hidden");
      this.engine.input.setEnabled(true);
      this.game.restart();
    });
    tap("btn-win-menu", () => this.showLevels());
  }

  _firstUncleared() {
    for (const l of this.levels) {
      if (!this.save.isCleared(l.id)) return l;
    }
    return null;
  }

  _hideAll() {
    this.el.menu.classList.add("hidden");
    this.el.levels.classList.add("hidden");
    this.el.how.classList.add("hidden");
    this.el.win.classList.add("hidden");
    this.el.hud.classList.add("hidden");
    this.el.touch.classList.add("hidden");
    if (this.el.intro) this.el.intro.classList.add("hidden");
    this.currentOverlay = null;
  }

  showMenu() {
    this._hideAll();
    this.el.menu.classList.remove("hidden");
    if (this.el.total) {
      const have = this.save.totalStars(), all = this.levels.length * 3;
      this.el.total.textContent = have ? `★ ${have} / ${all}` : "";
    }
    this.engine.input.setEnabled(false);
    this.game.state = "menu";
    this.currentOverlay = this.el.menu;
  }

  showHow() {
    this._hideAll();
    this.el.how.classList.remove("hidden");
    this.currentOverlay = this.el.how;
  }

  showLevels() {
    this._hideAll();
    this.el.levels.classList.remove("hidden");
    this._populateLevels();
    this.currentOverlay = this.el.levels;
  }

  _populateLevels() {
    const grid = this.el.grid;
    grid.innerHTML = "";
    let curWorld = -1;
    let prevCleared = true; // first level always unlocked
    for (let i = 0; i < this.levels.length; i++) {
      const lvl = this.levels[i];
      if (lvl.world !== curWorld) {
        curWorld = lvl.world;
        const h = document.createElement("div");
        h.className = "world-header";
        h.textContent = `World ${lvl.world} — ${lvl.worldName || ""}`;
        grid.appendChild(h);
      }
      const cleared = this.save.isCleared(lvl.id);
      const unlocked = i === 0 || prevCleared || cleared;
      const cell = document.createElement("div");
      cell.className = "level-cell " + (cleared ? "cleared" : (unlocked ? "unlocked" : "locked"));
      const s = this.save;
      cell.innerHTML = `<span class="level-id">${lvl.shortName || (i + 1)}</span>` +
        `<span class="level-stars">${this._starsHtml([s.isCleared(lvl.id), !!s.data.shard[lvl.id], !!s.data.par[lvl.id]])}</span>`;
      if (unlocked) {
        cell.addEventListener("click", () => {
          this.audio.resume(); this.audio.click();
          this.startLevel(lvl);
        });
      }
      grid.appendChild(cell);
      prevCleared = cleared;
    }
  }

  startLevel(def) {
    this._hideAll();
    this.el.hud.classList.remove("hidden");
    this.el.touch.classList.remove("hidden");
    this.el.name.textContent = def.name;
    this.engine.input.setEnabled(true);
    this.game.load(def);
    this._updateHudGoals();
    this._maybeShowIntro(def);
  }

  // Briefly show the level's intro text the first time the player enters it
  // this session. Helps teach mechanics without nagging on every restart.
  _maybeShowIntro(def) {
    if (!this.el.intro || !def.intro) return;
    if (this._introShown.has(def.id)) return;
    this._introShown.add(def.id);
    const el = this.el.intro;
    el.textContent = def.intro;
    el.classList.remove("hidden", "fading");
    if (this._introHideTimer) clearTimeout(this._introHideTimer);
    if (this._introDoneTimer) clearTimeout(this._introDoneTimer);
    this._introHideTimer = setTimeout(() => {
      el.classList.add("fading");
      this._introDoneTimer = setTimeout(() => {
        el.classList.add("hidden");
        el.classList.remove("fading");
      }, 320);
    }, 2400);
  }

  showWin(info) {
    setTimeout(() => {
      this._hideAll();
      this.el.hud.classList.add("hidden");
      this.el.touch.classList.add("hidden");
      this.el.win.classList.remove("hidden");
      this.engine.input.setEnabled(false);
      const best = this.save.getBest(info.id);
      this.el.stats.textContent =
        `Time ${info.time.toFixed(2)}s · Best ${best ? best.toFixed(2) : "—"}s · ${info.flips} flip${info.flips === 1 ? "" : "s"}`;
      if (this.el.stars) {
        const goal = (on, label) => `<div class="goal${on ? " on" : ""}"><span class="star${on ? " on" : ""}">★</span><span>${label}</span></div>`;
        this.el.stars.innerHTML =
          goal(true, "Cleared") +
          goal(info.allShards, info.allShards ? "Shard collected" : "Shard missed") +
          goal(info.underPar, info.underPar ? `Par ${info.par} — in ${info.flips}` : `Par ${info.par} flips — took ${info.flips}`);
      }
      this.currentOverlay = this.el.win;
    }, 600);
  }
}

// Game simulation: level + player + hazards. Pure logic — no rendering, no
// DOM, no randomness. Everything visible/audible is reported through the
// `fx` event queue, which the 3D renderer, audio and haptics drain each
// frame. Being deterministic and headless is what lets the solver in
// scripts/human-solvable.mjs prove every level can be beaten by a person.
import { Level } from "./level.js";
import { Player, GRAV } from "./player.js";
import { TILE, COLS, ROWS, T } from "./tiles.js";
import { screenToRoom } from "./orientation.js";

export const LASER_WARN_TIME = 0.4;   // seconds of telegraph before a beam fires
export const LASER_PREROLL = 0.6;     // beams are held off this long after spawn
const DEATH_RESTART = 0.95;
const MAX_FX = 256;

export class Game {
  constructor({ save = null, input = null } = {}) {
    this.save = save;
    this.input = input;
    this.player = new Player();
    this.level = null;
    this.def = null;
    this.state = "menu";  // menu | play | win | dead
    this.t = 0;           // sim time since level load (slow-mo scaled)
    this.elapsed = 0;     // real play time since level load
    this.deathT = 0;
    this.deathInfo = null;
    this.winT = 0;
    this.slow = false;
    this.paused = false;  // frozen behind the pause screen
    this.dynObjs = [];
    this.lasers = [];
    this.fx = [];         // event queue for renderer / audio / haptics
    this.attempt = 0;
    this.onWin = null;
    this.tracking = false;
    this.history = [];
    this.usedUndo = false;
    this.previewDir = null;
    this.screenRelative = false;   // set by the app when the view turns with gravity
    this.recording = [];
    this.hintStep = 0;
    this.doorAnim = 0;    // 0 = closed, 1 = open (shared by all doors)
    this.doorAnimTarget = 0;
    this._activePlates = new Set();
    if (input) this._hookInput(input);
  }

  _emit(type, data) {
    if (this.fx.length >= MAX_FX) this.fx.shift();
    const e = data || {};
    e.type = type;
    this.fx.push(e);
  }

  _hookInput(inp) {
    // With the turning room on, a press means "towards that side of the screen":
    // translate it into the room's own direction before the simulation sees it.
    const roomDir = (dir) => (dir && this.screenRelative ? screenToRoom(dir, this.player.gravity) : dir);
    inp.on("flip", (dir) => {
      if (this.state !== "play" || this.paused) return;
      this.flip(roomDir(dir));
    });
    inp.on("preview", (dir) => {
      this.previewDir = this.state === "play" && !this.paused ? roomDir(dir) : null;
    });
    inp.on("action", () => { if (!this.paused && this.state === "dead" && this.deathT > 0.15) this.restart(); });
    inp.on("undo", () => { if (!this.paused) this.undo(); });
    inp.on("slow", (v) => { this.slow = !!v; });
    inp.on("restart", () => { if (this.state === "play" || this.state === "dead") this.restart(); });
  }

  load(def) {
    const sameLevel = this.def === def;
    this.def = def;
    this.tracking = false;
    this.paused = false;
    this.attempt = sameLevel ? this.attempt + 1 : 0;
    this.level = new Level(def);
    this.player.spawnAt(this.level.spawn.x, this.level.spawn.y);
    this.player.px = this.player.x; this.player.py = this.player.y;
    this.state = "play";
    this.t = 0;
    this.elapsed = 0;
    this.deathT = 0;
    this.deathInfo = null;
    this.winT = 0;
    this.doorAnim = 0; this.doorAnimTarget = 0;
    this._activePlates = new Set();
    this.history = [];
    this.usedUndo = false;
    this.previewDir = null;
    this.recording = [];
    if (!sameLevel) this.hintStep = 0;
    this.ghost = this.save?.getRun?.(def.id, def.revision || 1) || null;
    this.flips = 0;
    this.shards = 0;
    this.shardsTotal = this.level.shardsTotal;

    this.dynObjs = this.level.objects.map((o, i) => ({
      id: i,
      kind: o.kind,
      x: o.gx * TILE,
      y: o.gy * TILE,
      px: o.gx * TILE,
      py: o.gy * TILE,
      w: TILE, h: TILE,   // exactly one cell, so they slot into 1-wide shafts
      vx: 0, vy: 0,
      gravity: GRAV.DOWN,
      desyncTimer: 0,
      pendingGravity: null,
      commandFlash: 0,
      props: o.props || {},
    }));

    // Every laser is held OFF for a short preroll after spawn, then runs its
    // cycle. A beam about to fire sets `warn` for LASER_WARN_TIME first, so
    // the player always gets a visible telegraph to react to.
    this.lasers = (this.level.lasers || []).map(l => ({
      ...l,
      phase: l.phase || 0,
      preroll: l.preroll != null ? l.preroll : LASER_PREROLL,
      active: false,
      warn: false,
      warnT: 0,          // 0..1 progress through the telegraph
    }));

    if (this.input) this.input.setEnabled(true);
    this._emit("load", { restart: sameLevel });
  }

  startTracking() {
    if (!this.save || this.tracking) return;
    this.tracking = true;
    this.recordPlaytest("attempts");
  }

  recordPlaytest(event, detail) {
    if (this.tracking) this.save?.recordPlaytest?.(this.def.id, this.def.revision || 1, event, detail);
  }

  restart(reason = "restart") {
    if (!this.def) return;
    const tracked = this.tracking;
    if (reason === "restart") this.recordPlaytest("restarts");
    this.load(this.def);
    if (tracked) this.startTracking();
  }

  flip(dir) {
    if (this.state !== "play" || this.paused) return null;
    const before = this.input ? this.snapshot() : null;
    const result = this.player.tryFlip(dir);
    if (result && before) {
      this.history.push({ state: before, samples: this.recording.length });
      if (this.history.length > 64) this.history.shift();
    }
    this.previewDir = null;
    return result;
  }

  undo() {
    if (!this.history.length || !["play", "dead"].includes(this.state)) return false;
    const previous = this.history.pop();
    const elapsed = this.elapsed;
    this.restore(previous.state);
    this.elapsed = elapsed;
    this.recording.length = previous.samples;
    this.usedUndo = true;
    this.recordPlaytest("undos");
    this.previewDir = null;
    this.player.px = this.player.x;
    this.player.py = this.player.y;
    this._emit("load", { restart: true });
    return true;
  }

  // A separate simulation predicts a short fall without changing this run.
  preview(dir, seconds = 1.2) {
    const sim = this.previewSim || (this.previewSim = new Game());
    if (sim.def !== this.def) sim.load(this.def);
    sim.restore(this.snapshot());
    sim.save = null;
    sim.player.tryFlip(dir);
    const points = [];
    let outcome = "cutoff", contact = null;
    for (let frame = 0; frame < seconds * 120; frame++) {
      sim.update(1 / 120);
      if (frame % 4 === 0) points.push([sim.player.x + sim.player.w / 2, sim.player.y + sim.player.h / 2]);
      contact = sim.player.contact;
      const event = sim.fx.find(e => ["bounce", "glass", "land"].includes(e.type));
      if (sim.state !== "play") { outcome = sim.state === "dead" ? "danger" : "win"; break; }
      if (contact || event || (sim.player.grounded && (!sim.player.wasGrounded || Math.hypot(sim.player.vx, sim.player.vy) < 1))) {
        outcome = contact?.kind || (event?.type === "glass" ? "glass-break" : event?.type === "bounce" ? "bounce" : "landing");
        break;
      }
      sim.fx.length = 0;
    }
    points.push([sim.player.x + sim.player.w / 2, sim.player.y + sim.player.h / 2]);
    return { points, danger: sim.state === "dead", outcome, contact };
  }

  _onGravityFlip() {
    const g = this.player.gravity;
    const ds = this.level.desync;
    for (const o of this.dynObjs) {
      if (ds && ds.ignore && ds.ignore.includes(o.kind)) {
        // anchored: never flips
      } else if (ds && ds.kinds && ds.kinds.includes(o.kind)) {
        if (o.pendingGravity && o.pendingGravity !== g) o.commandFlash = 0.35;
        o.pendingGravity = g;
        o.desyncTimer = ds.delay || 0.35;
      } else {
        o.gravity = g;
      }
    }
  }

  _killPlayer(cause) {
    if (this.state !== "play") return;
    const p = this.player;
    p.alive = false;
    this.state = "dead";
    this.deathT = 0;
    this.previewDir = null;
    this.deathInfo = { x: p.x + p.w / 2, y: p.y + p.h / 2, cause };
    this.recordPlaytest("deaths", this.deathInfo);
    this._emit("die", { x: p.x + p.w / 2, y: p.y + p.h / 2, vx: p.vx, vy: p.vy, cause });
  }

  _onWin() {
    if (this.state !== "play") return;
    this.state = "win";
    this.winT = 0;
    const firstClear = !this.save?.isCleared(this.def.id);
    this.recordPlaytest("clears");
    const p = this.player;
    const allShards = this.shards >= this.shardsTotal;
    const underPar = allShards && !this.usedUndo && this.def.par != null && this.flips <= this.def.par;
    if (this.save) {
      this.save.setCleared(this.def.id);
      if (!this.usedUndo) {
        this.save.setBest(this.def.id, this.elapsed, this.def.revision || 1);
        this.save.setRun?.(this.def.id, this.flips, this.recording, this.elapsed, allShards, this.def.revision || 1);
      }
      if (this.save.setMedals) this.save.setMedals(this.def.id, { shard: allShards, par: underPar });
    }
    this._emit("win", { x: p.x + p.w / 2, y: p.y + p.h / 2 });
    if (this.onWin) this.onWin({ id: this.def.id, firstClear, time: this.elapsed, flips: this.flips, par: this.def.par, allShards, underPar, usedUndo: this.usedUndo });
  }

  _updateLasers(dt) {
    for (const l of this.lasers) {
      const was = l.active;
      const alwaysOn = l.duty != null && l.duty >= 1.0;
      let untilOn = Infinity;
      if (l.preroll > 0) {
        l.preroll -= dt;
        l.active = false;
        // The first thing a beam does after preroll is whatever its phase says.
        const duty = l.duty != null ? l.duty : 0.5;
        const onAtStart = alwaysOn || (l.period && (l.phase / l.period) < duty);
        untilOn = onAtStart ? l.preroll : Infinity;
        if (!onAtStart && l.period) untilOn = l.preroll + (l.period - l.phase);
      } else if (alwaysOn) {
        l.active = true;
      } else if (l.period) {
        l.phase += dt;
        if (l.phase >= l.period) l.phase -= l.period;
        const duty = l.duty != null ? l.duty : 0.5;
        l.active = (l.phase / l.period) < duty;
        if (!l.active) untilOn = l.period - l.phase;
      }
      l.warn = !l.active && untilOn <= LASER_WARN_TIME;
      l.warnT = l.warn ? 1 - Math.max(0, untilOn) / LASER_WARN_TIME : 0;
      if (l.active !== was) this._emit(l.active ? "laserOn" : "laserOff", { laser: l });
    }
  }

  update(dtRaw) {
    if (this.state === "menu" || !this.level || this.paused) return;
    // Hold the failed world still so its cause and the last-flip undo remain readable.
    if (this.state === "dead") {
      this.deathT += dtRaw;
      if (!this.history.length && this.deathT > DEATH_RESTART) this.restart("death");
      return;
    }
    // Slow-mo scales the whole world (lasers, crates) so it reads consistently.
    const dt = this.slow ? dtRaw * 0.4 : dtRaw;
    this.t += dt;

    const doorEase = Math.min(1, dt * 9);
    this.doorAnim += (this.doorAnimTarget - this.doorAnim) * doorEase;

    this._updateLasers(dt);
    this._updatePlatesAndDoors();

    const p = this.player;
    p.px = p.x; p.py = p.y;
    for (const o of this.dynObjs) { o.px = o.x; o.py = o.y; }

    if (this.state === "play") {
      this.elapsed += dtRaw;
      if (this.tracking) this.save.playtest(this.def.id, this.def.revision || 1).seconds += dtRaw;
      if (this.input && this.recording.length < 3000 &&
          (!this.recording.length || this.elapsed - this.recording.at(-1)[0] >= 0.1)) {
        this.recording.push([this.elapsed, p.x, p.y, p.visualRot]);
      }
      p.update(dt, this.level, { covers: this.dynObjs });
      this._drainPlayerEvents();
      this._updateDynObjs(dt);

      const cx = p.x + p.w / 2;
      const cy = p.y + p.h / 2;
      const tile = this.level.getTile(Math.floor(cx / TILE), Math.floor(cy / TILE));
      if (this.shards < this.shardsTotal && p.alive) this._collectShards();
      if (tile === T.EXIT && p.alive) this._onWin();

      if (cx < -32 || cy < -32 || cx > COLS * TILE + 32 || cy > ROWS * TILE + 32) {
        this._killPlayer("void");
      }

      if (p.alive && this.state === "play") {
        for (const l of this.lasers) {
          if (!l.active) continue;
          // Beams stop at the first crate / sphere they hit.
          const eff = this._effectiveLaserEnd(l);
          if (segIntersectRect(l.x1, l.y1, eff.x, eff.y, p.x + 1, p.y + 1, p.w - 2, p.h - 2)) {
            this._killPlayer("laser");
            break;
          }
        }
      }
      if (!p.alive && this.state === "play") this._killPlayer("spike");
    } else if (this.state === "win") {
      this.winT += dtRaw;
    }
  }

  _collectShards() {
    const p = this.player, lvl = this.level;
    const x0 = Math.floor((p.x + 2) / TILE), x1 = Math.floor((p.x + p.w - 2) / TILE);
    const y0 = Math.floor((p.y + 2) / TILE), y1 = Math.floor((p.y + p.h - 2) / TILE);
    for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) {
      if (lvl.getTile(gx, gy) !== T.SHARD) continue;
      lvl.setTile(gx, gy, T.EMPTY);
      this.shards++;
      this._emit("shard", { gx, gy, x: (gx + 0.5) * TILE, y: (gy + 0.5) * TILE, left: this.shardsTotal - this.shards });
    }
  }

  _drainPlayerEvents() {
    const evts = this.player.events;
    if (evts.length === 0) return;
    const p = this.player;
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
    for (const e of evts) {
      if (e.type === "flip") {
        this.flips++;
        this._onGravityFlip();
        this._emit("flip", { x: cx, y: cy, from: e.from, to: e.to });
      } else if (e.type === "land") {
        this._emit("land", { x: cx, y: cy, speed: e.speed, g: p.effGravity });
      } else if (e.type === "bounce") {
        this._emit("bounce", { x: cx, y: cy, g: p.effGravity });
      } else if (e.type === "glass") {
        this._emit("glass", { gx: e.gx, gy: e.gy, vx: p.vx, vy: p.vy });
      }
      // "die" is reported by _killPlayer.
    }
    evts.length = 0;
  }

  _updatePlatesAndDoors() {
    const lvl = this.level;
    if (!lvl.plates) {
      lvl.plates = []; lvl.doors = [];
      for (let i = 0; i < lvl.baseGrid.length; i++) {
        if (lvl.baseGrid[i] === T.PLATE) lvl.plates.push(i);
        else if (lvl.baseGrid[i] === T.DOOR) lvl.doors.push(i);
      }
    }
    if (!lvl.plates.length && !lvl.doors.length) return;
    const p = this.player;
    const inCell = (r, gx, gy) => {
      // A plate is pressed by anything whose body overlaps the plate's cell.
      const x0 = gx * TILE + 4, y0 = gy * TILE + 4, x1 = x0 + TILE - 8, y1 = y0 + TILE - 8;
      return r.x < x1 && r.x + r.w > x0 && r.y < y1 && r.y + r.h > y0;
    };
    const prev = this._activePlates;
    const now = new Set();
    for (const i of lvl.plates) {
      const gx = i % COLS, gy = (i / COLS) | 0;
      let on = p.alive && inCell(p, gx, gy);
      if (!on) for (const o of this.dynObjs) { if (inCell(o, gx, gy)) { on = true; break; } }
      if (on) {
        now.add(i);
        if (!prev.has(i)) this._emit("plate", { gx, gy, on: true });
      } else if (prev.has(i)) {
        this._emit("plate", { gx, gy, on: false });
      }
    }
    this._activePlates = now;
    const open = lvl.plates.length > 0 && now.size >= lvl.plates.length;
    const target = open ? 1 : 0;
    if (target !== this.doorAnimTarget) this._emit("door", { open });
    this.doorAnimTarget = target;
    // Doors are passable once mostly open. A door never closes on top of
    // something standing in the doorway.
    const wantSolid = this.doorAnim < 0.55;
    for (const i of lvl.doors) {
      const gx = i % COLS, gy = (i / COLS) | 0;
      let solid = wantSolid;
      if (solid && lvl.grid[i] === T.EMPTY) {
        const r = { x: gx * TILE, y: gy * TILE, w: TILE, h: TILE };
        const hit = (a) => a.x < r.x + r.w && a.x + a.w > r.x && a.y < r.y + r.h && a.y + a.h > r.y;
        if (hit(p) || this.dynObjs.some(hit)) solid = false;
      }
      lvl.grid[i] = solid ? T.DOOR : T.EMPTY;
    }
  }

  _updateDynObjs(dt) {
    const lvl = this.level;
    const ACCEL = 2100;        // match player accel
    const MAX_FALL = 760;
    for (const o of this.dynObjs) {
      o.commandFlash = Math.max(0, (o.commandFlash || 0) - dt);
      // Desync delay
      if (o.pendingGravity && o.desyncTimer > 0) {
        o.desyncTimer -= dt;
        if (o.desyncTimer <= 0) {
          o.gravity = o.pendingGravity;
          o.pendingGravity = null;
        }
      }
      const g = lvl.gravityAt(o.x + o.w / 2, o.y + o.h / 2, o.gravity);
      const w = o.props.weight || 1;

      // Heavier objects fall slower and accelerate slower.
      const wScale = 1 / w;
      o.vx += g.x * ACCEL * dt * wScale;
      o.vy += g.y * ACCEL * dt * wScale;
      const cap = MAX_FALL * wScale;
      if (o.vx > cap) o.vx = cap;
      if (o.vx < -cap) o.vx = -cap;
      if (o.vy > cap) o.vy = cap;
      if (o.vy < -cap) o.vy = -cap;

      this._moveDyn(o, o.vx * dt, 0);
      this._moveDyn(o, 0, o.vy * dt);

      // Surface effects on dyn objects: conveyors push them too.
      const grounded = this._dynGrounded(o, g);
      if (grounded) {
        let footX = o.x + o.w / 2, footY = o.y + o.h / 2;
        if (g.y > 0) footY = o.y + o.h + 1;
        else if (g.y < 0) footY = o.y - 1;
        else if (g.x > 0) footX = o.x + o.w + 1;
        else if (g.x < 0) footX = o.x - 1;
        const tile = lvl.getTile(Math.floor(footX / TILE), Math.floor(footY / TILE));
        if (tile === T.CONVEYOR_R) {
          const target = 200 / w;
          o.vx += (target - o.vx) * Math.min(1, dt * 6);
        } else if (tile === T.CONVEYOR_L) {
          const target = -200 / w;
          o.vx += (target - o.vx) * Math.min(1, dt * 6);
        } else if (tile === T.BOUNCE) {
          // Bounce dyn objs too
          if (g.y > 0)      { o.vy = -700; this._emit("objBounce", { x: o.x + o.w / 2, y: o.y + o.h / 2 }); }
          else if (g.y < 0) { o.vy =  700; this._emit("objBounce", { x: o.x + o.w / 2, y: o.y + o.h / 2 }); }
          else if (g.x > 0) { o.vx = -700; this._emit("objBounce", { x: o.x + o.w / 2, y: o.y + o.h / 2 }); }
          else if (g.x < 0) { o.vx =  700; this._emit("objBounce", { x: o.x + o.w / 2, y: o.y + o.h / 2 }); }
        } else if (tile === T.ICE) {
          // no friction
        } else {
          // Light friction on perpendicular axis so crates don't drift forever.
          if (g.y !== 0) o.vx *= 1 - Math.min(1, dt * 8);
          else o.vy *= 1 - Math.min(1, dt * 8);
        }
      } else {
        // Air drag
        if (g.y !== 0) o.vx *= 1 - Math.min(1, dt * 0.6);
        else o.vy *= 1 - Math.min(1, dt * 0.6);
      }
    }

    // Player vs crate interaction
    for (const o of this.dynObjs) {
      this._resolvePlayerVsObj(o);
    }
  }

  _dynGrounded(o, g) {
    const lvl = this.level;
    let probeX = o.x + o.w / 2, probeY = o.y + o.h / 2;
    if (g.y > 0) probeY = o.y + o.h + 1;
    else if (g.y < 0) probeY = o.y - 1;
    else if (g.x > 0) probeX = o.x + o.w + 1;
    else if (g.x < 0) probeX = o.x - 1;
    return lvl.isSolidAt(Math.floor(probeX / TILE), Math.floor(probeY / TILE));
  }

  _moveDyn(o, dx, dy) {
    const max = Math.max(Math.abs(dx), Math.abs(dy));
    const steps = Math.max(1, Math.ceil(max / 6));
    const sx = dx / steps, sy = dy / steps;
    const p = this.player;
    for (let i = 0; i < steps; i++) {
      // X
      let nx = o.x + sx;
      if (this._objCollides(o, nx, o.y)) {
        if (sx > 0) nx = Math.floor((nx + o.w) / TILE) * TILE - o.w;
        else nx = Math.floor(nx / TILE + 1) * TILE;
        if (sx !== 0) o.vx = 0;
      } else if (sx !== 0 && this._bracedPlayerHit(o, nx, o.y, Math.sign(sx), 0)) {
        // The player is pinned against something solid: stop against them
        // instead of shoving them into the wall.
        // Stop on the grid line just short of the player's cell so crates stay tile-aligned.
        nx = sx > 0 ? Math.floor(p.x / TILE) * TILE - o.w : (Math.floor((p.x + p.w - 0.001) / TILE) + 1) * TILE;
        o.vx = 0;
      }
      o.x = nx;
      // Y
      let ny = o.y + sy;
      if (this._objCollides(o, o.x, ny)) {
        if (sy > 0) ny = Math.floor((ny + o.h) / TILE) * TILE - o.h;
        else ny = Math.floor(ny / TILE + 1) * TILE;
        if (sy !== 0) o.vy = 0;
      } else if (sy !== 0 && this._bracedPlayerHit(o, o.x, ny, 0, Math.sign(sy))) {
        ny = sy > 0 ? Math.floor(p.y / TILE) * TILE - o.h : (Math.floor((p.y + p.h - 0.001) / TILE) + 1) * TILE;
        o.vy = 0;
      }
      o.y = ny;
    }
  }

  // Would the object, moved to (x, y) while travelling in (dx, dy), run into
  // a player who has nowhere to go in that direction?
  _bracedPlayerHit(o, x, y, dx, dy) {
    const p = this.player;
    if (!p.alive) return false;
    // Along the travel axis the player counts as filling their whole cell, so
    // a crate comes to rest on the grid line instead of creeping into the gap.
    let ax0 = p.x, ax1 = p.x + p.w, ay0 = p.y, ay1 = p.y + p.h;
    if (dx !== 0) { ax0 = Math.floor(p.x / TILE) * TILE; ax1 = (Math.floor((p.x + p.w - 0.001) / TILE) + 1) * TILE; }
    else { ay0 = Math.floor(p.y / TILE) * TILE; ay1 = (Math.floor((p.y + p.h - 0.001) / TILE) + 1) * TILE; }
    if (!(x < ax1 && x + o.w > ax0 && y < ay1 && y + o.h > ay0)) return false;
    // Only when approaching from behind along the travel axis (not when the
    // player is standing on top of, or beside, the object).
    if (dx > 0 && !(o.x + o.w <= p.x + 6)) return false;
    if (dx < 0 && !(o.x >= p.x + p.w - 6)) return false;
    if (dy > 0 && !(o.y + o.h <= p.y + 6)) return false;
    if (dy < 0 && !(o.y >= p.y + p.h - 6)) return false;
    const px = p.x + dx * 2, py = p.y + dy * 2;
    const x0 = Math.floor(px / TILE), x1 = Math.floor((px + p.w - 0.001) / TILE);
    const y0 = Math.floor(py / TILE), y1 = Math.floor((py + p.h - 0.001) / TILE);
    for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) {
      if (this.level.isSolidAt(gx, gy)) return true;
    }
    for (const other of this.dynObjs) {
      if (other === o) continue;
      if (px < other.x + other.w && px + p.w > other.x && py < other.y + other.h && py + p.h > other.y) return true;
    }
    return false;
  }

  _objCollides(o, x, y) {
    const lvl = this.level;
    const x0 = Math.floor(x / TILE);
    const x1 = Math.floor((x + o.w - 0.001) / TILE);
    const y0 = Math.floor(y / TILE);
    const y1 = Math.floor((y + o.h - 0.001) / TILE);
    for (let gy = y0; gy <= y1; gy++) {
      for (let gx = x0; gx <= x1; gx++) {
        if (lvl.isSolidAt(gx, gy)) return true;
      }
    }
    // Also: collide with other dyn objs
    for (const other of this.dynObjs) {
      if (other === o) continue;
      if (x < other.x + other.w && x + o.w > other.x &&
          y < other.y + other.h && y + o.h > other.y) {
        return true;
      }
    }
    return false;
  }

  _resolvePlayerVsObj(o) {
    const p = this.player;
    if (!(p.x < o.x + o.w && p.x + p.w > o.x &&
          p.y < o.y + o.h && p.y + p.h > o.y)) return;

    // Find smallest-axis overlap for clean separation.
    const overlapL = (p.x + p.w) - o.x;
    const overlapR = (o.x + o.w) - p.x;
    const overlapT = (p.y + p.h) - o.y;
    const overlapB = (o.y + o.h) - p.y;
    const minH = Math.min(overlapL, overlapR);
    const minV = Math.min(overlapT, overlapB);
    const eg = p.effGravity || p.gravity;
    const w = o.props.weight || 1;

    // Pre-bias toward the gravity axis: if the player is "on top" of the
    // crate (in their gravity sense), prefer vertical resolution.
    const gravAxisIsY = eg.y !== 0;
    const preferVertical = gravAxisIsY ? minV <= minH * 1.4 : minV * 1.4 < minH;

    if (preferVertical) {
      // Resolve on Y axis
      if (overlapT < overlapB) {
        // Player's bottom is colliding with crate's top → land on crate
        p.y = o.y - p.h;
        if (eg.y > 0) p.grounded = true;
        if (p.vy > 0) {
          // A real landing nudges the crate; merely standing on it does not.
          if (p.vy > 60) o.vy = Math.max(o.vy, Math.min(p.vy, 220 / w) * 0.5);
          p.vy = 0;
        }
      } else {
        p.y = o.y + o.h;
        if (eg.y < 0) p.grounded = true;
        if (p.vy < 0) {
          if (p.vy < -60) o.vy = Math.min(o.vy, Math.max(p.vy, -220 / w) * 0.5);
          p.vy = 0;
        }
      }
    } else {
      // Resolve on X axis (push the crate)
      const dir = overlapL < overlapR ? 1 : -1; // +1: player on left side, push right
      const speedCap = 220 / w;
      const desired = Math.sign(p.vx) === dir ? Math.min(Math.abs(p.vx), speedCap) * dir : 0;
      // Try to move the crate by a tiny step in the player's direction.
      const before = o.x;
      this._moveDyn(o, dir * Math.min(Math.abs(p.vx) * 0.016, 4), 0);
      const moved = o.x - before;
      if (Math.abs(moved) < 0.5) {
        // Crate didn't move (wall behind it) — stop the player
        if (dir > 0) p.x = o.x - p.w; else p.x = o.x + o.w;
        if (Math.sign(p.vx) === dir) p.vx = 0;
        if (eg.x === dir) p.grounded = true;      // leaning on it counts as standing
      } else {
        // Crate moved — keep player flush with crate
        if (dir > 0) p.x = o.x - p.w; else p.x = o.x + o.w;
        // Boost crate vel toward desired so it carries momentum
        if (Math.abs(o.vx) < Math.abs(desired)) o.vx = desired;
      }
    }
  }

  // Where does the laser actually stop? We march from the emitter (x1,y1)
  // and find the closest occluder (any dynamic object's AABB). Lasers no
  // longer pass through crates / spheres — they're physically blocked,
  // matching the design spec ("crates block lasers"). Returns the clipped
  // endpoint plus a `blocked` flag (with the hit object's bbox so we can
  // render a small impact spark there).
  _effectiveLaserEnd(l) {
    let bestT = 1.0;
    let blockObj = null;
    for (const o of this.dynObjs) {
      const t = rayAabb(l.x1, l.y1, l.x2, l.y2, o.x, o.y, o.w, o.h);
      if (t !== null && t < bestT) {
        bestT = t;
        blockObj = o;
      }
    }
    return {
      x: l.x1 + (l.x2 - l.x1) * bestT,
      y: l.y1 + (l.y2 - l.y1) * bestT,
      t: bestT,
      blocked: blockObj !== null,
      block: blockObj,
    };
  }

  // ---- Snapshots (used by the solver to branch a run) ----
  snapshot() {
    const p = this.player;
    const ps = {};
    for (const k of Object.keys(p)) {
      const v = p[k];
      ps[k] = Array.isArray(v) ? v.map(e => ({ ...e })) : v;
    }
    return {
      p: ps,
      objs: this.dynObjs.map(o => ({ ...o })),
      lasers: this.lasers.map(l => ({ ...l })),
      grid: new Uint8Array(this.level.grid),
      doorAnim: this.doorAnim, doorAnimTarget: this.doorAnimTarget,
      plates: new Set(this._activePlates),
      t: this.t, elapsed: this.elapsed, state: this.state,
      deathInfo: this.deathInfo ? { ...this.deathInfo } : null,
      deathT: this.deathT, winT: this.winT, slow: this.slow,
      flips: this.flips, shards: this.shards,
    };
  }
  restore(s) {
    const p = this.player;
    for (const k of Object.keys(s.p)) {
      const v = s.p[k];
      p[k] = Array.isArray(v) ? v.map(e => ({ ...e })) : v;
    }
    this.dynObjs = s.objs.map(o => ({ ...o }));
    this.lasers = s.lasers.map(l => ({ ...l }));
    this.level.grid = new Uint8Array(s.grid);
    this.doorAnim = s.doorAnim; this.doorAnimTarget = s.doorAnimTarget;
    this._activePlates = new Set(s.plates);
    this.t = s.t; this.elapsed = s.elapsed; this.state = s.state;
    this.deathInfo = s.deathInfo ? { ...s.deathInfo } : null;
    this.deathT = s.deathT; this.winT = s.winT; this.slow = s.slow;
    this.flips = s.flips; this.shards = s.shards;
    this.fx.length = 0;
  }
}

export function rayAabb(x1, y1, x2, y2, rx, ry, rw, rh) {
  const dx = x2 - x1, dy = y2 - y1;
  let tMin = 0, tMax = 1;
  if (Math.abs(dx) < 1e-6) {
    if (x1 < rx || x1 > rx + rw) return null;
  } else {
    const t1 = (rx - x1) / dx;
    const t2 = (rx + rw - x1) / dx;
    const lo = Math.min(t1, t2), hi = Math.max(t1, t2);
    if (lo > tMin) tMin = lo;
    if (hi < tMax) tMax = hi;
    if (tMin > tMax) return null;
  }
  if (Math.abs(dy) < 1e-6) {
    if (y1 < ry || y1 > ry + rh) return null;
  } else {
    const t1 = (ry - y1) / dy;
    const t2 = (ry + rh - y1) / dy;
    const lo = Math.min(t1, t2), hi = Math.max(t1, t2);
    if (lo > tMin) tMin = lo;
    if (hi < tMax) tMax = hi;
    if (tMin > tMax) return null;
  }
  if (tMin < 0 || tMin > 1) return null;
  return tMin;
}


export function segIntersectRect(x1, y1, x2, y2, rx, ry, rw, rh) {
  return rayAabb(x1, y1, x2, y2, rx, ry, rw, rh) !== null ||
    (x1 >= rx && x1 <= rx + rw && y1 >= ry && y1 <= ry + rh);
}

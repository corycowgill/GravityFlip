// Engine: fixed-timestep loop + input.
//
// The simulation runs at a fixed 120 Hz. The render loop is driven by
// requestAnimationFrame at whatever the display does; each frame we run as
// many fixed updates as needed to catch up, then render once with an
// interpolation factor. Physics therefore behaves identically on a 30 Hz
// phone and a 144 Hz desktop.
const FIXED_HZ = 120;
const FIXED_DT = 1 / FIXED_HZ;
const MAX_CATCHUP_STEPS = 8; // never run more than this many sims per render

export class Engine {
  constructor(canvas) {
    this.canvas = canvas;
    this.running = false;
    this.paused = false;
    this.last = 0;
    this.acc = 0;
    this.fixedDt = FIXED_DT;
    this.ticks = 0;
    this.fps = 0;
    this._fpsAcc = 0;
    this._fpsFrames = 0;
    this.debug = false;
    this.input = new Input(this);
    this.input.on("debugToggle", () => { this.debug = !this.debug; });
  }

  start({ update, render }) {
    this.updateFn = update;
    this.renderFn = render;
    this.running = true;
    this.last = performance.now();
    this.acc = 0;
    requestAnimationFrame((t) => this._frame(t));
  }

  _frame(now) {
    if (!this.running) return;
    let elapsed = (now - this.last) / 1000;
    if (elapsed > 0.25) elapsed = 0.25; // clamp long pauses
    if (elapsed < 0) elapsed = 0;
    this.last = now;

    if (!this.paused) {
      this.acc += elapsed;
      let steps = 0;
      while (this.acc >= this.fixedDt && steps < MAX_CATCHUP_STEPS) {
        this.updateFn(this.fixedDt);
        this.acc -= this.fixedDt;
        this.ticks++;
        steps++;
      }
      // Out of step budget: drop the backlog rather than spiral.
      if (steps >= MAX_CATCHUP_STEPS) this.acc = 0;
      this.renderFn(this.acc / this.fixedDt, elapsed);
    }

    this._fpsAcc += elapsed;
    this._fpsFrames++;
    if (this._fpsAcc >= 0.5) {
      this.fps = this._fpsFrames / this._fpsAcc;
      this._fpsAcc = 0;
      this._fpsFrames = 0;
    }
    requestAnimationFrame((t) => this._frame(t));
  }

  pause() { this.paused = true; }
  resume() { this.paused = false; this.last = performance.now(); this.acc = 0; }
}

// Input: keyboard + swipe + gamepad
//
// Improvements over the previous version:
// - Swipe detection now considers velocity (px/sec) so a fast flick beats the
//   distance threshold even on small movements.
// - Gamepad polling: d-pad and left stick map to flips; A/B to action;
//   shoulder buttons to slow-mo.
// - Backtick toggles a debug overlay.
// - Haptic helper exposed via vibrate() — pages with no support no-op safely.
export class Input {
  constructor(engine) {
    this.engine = engine;
    this.keys = new Set();
    this.listeners = {
      flip: [], action: [], slow: [], restart: [], escape: [], debugToggle: [],
      nav: [], accept: [], back: [],        // menu navigation, sent while gameplay input is off
    };
    this.slowHeld = false;
    this.enabled = true;
    this.lastFlipDir = null;
    this.previewDir = null;
    this.pointerFilter = null;   // (event) => true when the UI consumed the press

    // Gamepad axis state (so we only emit one flip per axis push)
    this._padAxisLatched = { x: 0, y: 0 };
    this._padButtonsPrev = [];

    window.addEventListener("keydown", (e) => this.onKeyDown(e));
    window.addEventListener("keyup", (e) => this.onKeyUp(e));

    const c = engine.canvas;
    let sx = 0, sy = 0, st = 0, holdTimer = null, moved = false, active = false;
    let lastMoveX = 0, lastMoveY = 0, lastMoveT = 0;
    const SWIPE_MIN_PX = 28;
    const SWIPE_MIN_VEL = 700; // px/sec — fast flick threshold (alternative to distance)
    const TAP_MAX_TIME = 220;
    const HOLD_TIME = 260;

    c.addEventListener("pointerdown", (e) => {
      // The interface gets first refusal: a press on a button is not a swipe.
      if (this.pointerFilter && this.pointerFilter(e)) return;
      if (!this.enabled) return;
      active = true;
      sx = lastMoveX = e.clientX;
      sy = lastMoveY = e.clientY;
      st = lastMoveT = performance.now();
      moved = false;
      try { c.setPointerCapture(e.pointerId); } catch {}
      holdTimer = setTimeout(() => {
        if (!moved && active) {
          this.slowHeld = true;
          this.emit("slow", true);
        }
      }, HOLD_TIME);
    });

    const finish = (e) => {
      if (!active) return;
      active = false;
      this.emit("preview", null);
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
      const dur = performance.now() - st;
      const dx = e.clientX - sx;
      const dy = e.clientY - sy;
      const ax = Math.abs(dx), ay = Math.abs(dy);
      // Velocity at last move sample
      const lastDt = (performance.now() - lastMoveT) / 1000;
      const vx = lastDt > 0 ? (e.clientX - lastMoveX) / lastDt : 0;
      const vy = lastDt > 0 ? (e.clientY - lastMoveY) / lastDt : 0;
      const speed = Math.hypot(vx, vy);
      if (this.slowHeld) {
        this.slowHeld = false;
        this.emit("slow", false);
        return;
      }
      if (!this.enabled) return;
      const distOk = Math.max(ax, ay) >= SWIPE_MIN_PX;
      const velOk = speed >= SWIPE_MIN_VEL && Math.max(ax, ay) >= 12;
      if (distOk || velOk) {
        if (ax > ay) this.emit("flip", dx > 0 ? "right" : "left");
        else this.emit("flip", dy > 0 ? "down" : "up");
      } else if (dur < TAP_MAX_TIME) {
        this.emit("action");
      }
    };
    c.addEventListener("pointerup", finish);
    c.addEventListener("pointercancel", () => {
      active = false;
      this.emit("preview", null);
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
      if (this.slowHeld) { this.slowHeld = false; this.emit("slow", false); }
    });
    c.addEventListener("pointermove", (e) => {
      if (!active) return;
      const dx = Math.abs(e.clientX - sx), dy = Math.abs(e.clientY - sy);
      if (dx > 6 || dy > 6) {
        moved = true;
        if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
        if (this.slowHeld) { this.slowHeld = false; this.emit("slow", false); }
      }
      if (this.enabled && Math.max(dx, dy) >= SWIPE_MIN_PX) {
        this.emit("preview", dx > dy ? (e.clientX > sx ? "right" : "left") : (e.clientY > sy ? "down" : "up"));
      } else {
        this.emit("preview", null);
      }
      lastMoveX = e.clientX;
      lastMoveY = e.clientY;
      lastMoveT = performance.now();
    }, { passive: true });

    // Poll gamepad on every animation frame.
    if (typeof navigator !== "undefined" && typeof navigator.getGamepads === "function") {
      const tick = () => { this._pollGamepad(); requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    }
  }

  on(evt, fn) {
    if (!this.listeners[evt]) this.listeners[evt] = [];
    this.listeners[evt].push(fn);
  }
  emit(evt, payload) { for (const fn of this.listeners[evt] || []) fn(payload); }
  setEnabled(v) {
    this.enabled = v;
    if (!v) { this.previewDir = null; this.emit("preview", null); }
    if (!v && this.slowHeld) {
      this.slowHeld = false;
      this.emit("slow", false);
    }
  }

  // Lightweight haptic helper. No-ops on platforms without vibrate.
  vibrate(pattern) {
    try {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(pattern);
      }
    } catch {}
  }

  onKeyDown(e) {
    if (this.keys.has(e.code)) return;
    this.keys.add(e.code);
    if (e.code === "Backquote") { this.emit("debugToggle"); return; }
    if (!this.enabled) {
      // Gameplay input is off, so a menu is up: the same keys drive it.
      switch (e.code) {
        case "ArrowUp": case "KeyW": this.emit("nav", "up"); e.preventDefault(); break;
        case "ArrowDown": case "KeyS": this.emit("nav", "down"); e.preventDefault(); break;
        case "ArrowLeft": case "KeyA": this.emit("nav", "left"); e.preventDefault(); break;
        case "ArrowRight": case "KeyD": this.emit("nav", "right"); e.preventDefault(); break;
        case "Enter": case "Space": this.emit("accept"); e.preventDefault(); break;
        case "Escape": case "Backspace": this.emit("back"); break;
      }
      return;
    }
    if (e.code === "KeyZ" || e.code === "Backspace") { this.emit("undo"); e.preventDefault(); return; }
    const directions = { ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right" };
    if (e.shiftKey && directions[e.code]) {
      this.previewDir = { code: e.code, dir: directions[e.code] };
      this.emit("preview", this.previewDir.dir);
      e.preventDefault();
      return;
    }
    switch (e.code) {
      case "ArrowUp": case "KeyW": this.emit("flip", "up"); e.preventDefault(); break;
      case "ArrowDown": case "KeyS": this.emit("flip", "down"); e.preventDefault(); break;
      case "ArrowLeft": case "KeyA": this.emit("flip", "left"); e.preventDefault(); break;
      case "ArrowRight": case "KeyD": this.emit("flip", "right"); e.preventDefault(); break;
      case "Space":
        if (!this.slowHeld) { this.slowHeld = true; this.emit("slow", true); }
        e.preventDefault();
        break;
      case "Enter": this.emit("action"); break;
      case "KeyR": this.emit("restart"); break;
      case "KeyH": this.emit("hint"); break;
      case "Escape": this.emit("escape"); break;
    }
  }
  onKeyUp(e) {
    this.keys.delete(e.code);
    if (this.previewDir?.code === e.code) {
      const dir = this.previewDir.dir;
      this.previewDir = null;
      this.emit("preview", null);
      if (this.enabled) this.emit("flip", dir);
    }
    if (e.code === "Space" && this.slowHeld) {
      this.slowHeld = false;
      this.emit("slow", false);
    }
  }

  _pollGamepad() {
    const menu = !this.enabled;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    if (!pads) return;
    for (const pad of pads) {
      if (!pad) continue;
      // D-pad buttons (12 up, 13 down, 14 left, 15 right)
      const down = (i) => pad.buttons[i] && pad.buttons[i].pressed;
      const wasDown = (i) => this._padButtonsPrev[i] === true;
      const press = (i, dir) => {
        if (down(i) && !wasDown(i)) this.emit(menu ? "nav" : "flip", dir);
      };
      press(12, "up"); press(13, "down"); press(14, "left"); press(15, "right");
      // Slow-mo on left or right shoulder (4, 5)
      const slowDown = !menu && (down(4) || down(5));
      if (slowDown && !this.slowHeld) { this.slowHeld = true; this.emit("slow", true); }
      else if (!slowDown && this.slowHeld) { this.slowHeld = false; this.emit("slow", false); }
      // A button (0) = action; B (1) = back; Start (9) = pause; Select (8) = restart
      if (down(0) && !wasDown(0)) this.emit(menu ? "accept" : "action");
      if (down(2) && !wasDown(2) && !menu) this.emit("undo");
      if (down(1) && !wasDown(1) && menu) this.emit("back");
      if (down(9) && !wasDown(9)) this.emit(menu ? "back" : "escape");      // Start: pause / resume
      if (down(8) && !wasDown(8) && !menu) this.emit("restart");

      // Stash button state for next frame's edge detection
      this._padButtonsPrev = pad.buttons.map(b => b && b.pressed);

      // Left stick: only emit flip on threshold cross.
      const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
      const TH = 0.55;
      const sx = Math.abs(ax) > TH ? Math.sign(ax) : 0;
      const sy = Math.abs(ay) > TH ? Math.sign(ay) : 0;
      if (sx !== this._padAxisLatched.x) {
        this._padAxisLatched.x = sx;
        if (sx === 1) this.emit(menu ? "nav" : "flip", "right");
        else if (sx === -1) this.emit(menu ? "nav" : "flip", "left");
      }
      if (sy !== this._padAxisLatched.y) {
        this._padAxisLatched.y = sy;
        if (sy === 1) this.emit(menu ? "nav" : "flip", "down");
        else if (sy === -1) this.emit(menu ? "nav" : "flip", "up");
      }
      break; // first connected pad only
    }
  }
}

// Human-solvability audit.
//
// For every level this searches the real simulation for a way to win that a
// person could actually perform, then stress-tests it. A plan only counts if:
//
//   * the first input comes at least FIRST_INPUT after the level appears
//     (time to read the room),
//   * consecutive inputs are at least MIN_GAP apart (no double-taps faster
//     than a human can deliberately sequence),
//   * the plan still wins when EVERY input is independently early or late by
//     up to JITTER (so each input has a timing window of 2 x JITTER).
//
// With the defaults that means: no input needs to be more precise than a
// 200 ms window, and nothing has to be chained faster than 300 ms.
//
// Usage: node scripts/human-solvable.mjs [levelId ...] [--write]
//   --write   save the found plans to scripts/solutions.json
import { writeFileSync } from "node:fs";
import { Game } from "../js/game.js";
import { LEVELS } from "../js/levels.js";

const HZ = 120, DT = 1 / HZ;
const ms = (m) => Math.round(m * HZ / 1000);
export const FIRST_INPUT = ms(600);
export const MIN_GAP = ms(300);
export const JITTER = ms(100);
const GRID = ms(100);          // candidate input times are tried every 100 ms
const HORIZON = ms(4000);      // how long we keep waiting for something to change
const MAX_FLIPS = 6;
const DIRS = ["right", "left", "up", "down"];
const DIRNAME = (g) => g.x > 0 ? "right" : g.x < 0 ? "left" : g.y < 0 ? "up" : "down";

const game = new Game();

function run(def, sched, limit) {
  game.load(def);
  let i = 0;
  const end = limit || (sched.length ? sched[sched.length - 1][0] : 0) + ms(6000);
  for (let f = 0; f <= end; f++) {
    while (i < sched.length && sched[i][0] === f) { game.player.tryFlip(sched[i][1]); i++; }
    game.update(DT);
    if (game.state === "win") return true;
    if (game.state === "dead") return false;
  }
  return false;
}

// Deterministic PRNG so the audit is reproducible.
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function robust(def, sched, samples = 240) {
  // 1. each input alone at both extremes, 2. all-early / all-late,
  // 3. random independent jitter.
  const shifted = (d) => sched.map(([f, dir], i) => [f + d[i], dir]);
  const n = sched.length;
  for (let i = 0; i < n; i++) for (const s of [-JITTER, JITTER]) {
    const d = new Array(n).fill(0); d[i] = s;
    if (!run(def, shifted(d))) return false;
  }
  for (const s of [-JITTER, JITTER]) if (!run(def, shifted(new Array(n).fill(s)))) return false;
  const r = rng(1234567 + n);
  for (let k = 0; k < samples; k++) {
    const d = sched.map(() => Math.round((r() * 2 - 1) * JITTER));
    if (!run(def, shifted(d))) return false;
  }
  return true;
}

// How far can each input move on its own before the plan fails?
function windows(def, sched) {
  return sched.map((_, i) => {
    const ok = (s) => run(def, sched.map(([f, d], j) => [j === i ? f + s : f, d]));
    let lo = 0, hi = 0;
    const cap = ms(1500);
    const minF = i === 0 ? 1 - sched[0][0] : -cap;
    while (lo - 3 >= Math.max(-cap, minF) && ok(lo - 3)) lo -= 3;
    while (hi + 3 <= cap && ok(hi + 3)) hi += 3;
    return Math.round((hi - lo) * 1000 / HZ);
  });
}

function quiescent() {
  const p = game.player;
  if (!p.grounded || Math.abs(p.vx) > 4 || Math.abs(p.vy) > 4) return false;
  for (const o of game.dynObjs) {
    if (Math.abs(o.vx) > 4 || Math.abs(o.vy) > 4 || o.pendingGravity) return false;
  }
  return Math.abs(game.doorAnim - game.doorAnimTarget) < 0.01;
}

function key(withLasers = true) {
  const p = game.player, q = (v, s) => Math.round(v / s);
  let k = `${q(p.x, 4)},${q(p.y, 4)},${q(p.vx, 60)},${q(p.vy, 60)},${DIRNAME(p.gravity)}|`;
  for (const o of game.dynObjs) k += `${q(o.x, 4)},${q(o.y, 4)},${q(o.vx, 60)},${q(o.vy, 60)},${DIRNAME(o.gravity)},${o.pendingGravity ? q(o.desyncTimer, 0.1) : "-"}|`;
  if (withLasers) for (const l of game.lasers) k += `${l.preroll > 0 ? "p" + q(l.preroll, 0.1) : q(l.phase, 0.1)}|`;
  k += game.doorAnimTarget + "|" + game.level.grid.reduce((a, v, i) => v !== game.level.baseGrid[i] ? a + i : a, 0);
  return k;
}

// Where does the world end up if `dir` is pressed `delay` frames after
// snapshot `s`? Runs until win / death / everything at rest.
function outcome(s, delay, dir) {
  game.restore(s);
  for (let i = 0; i < delay; i++) {
    game.update(DT);
    if (game.state !== "play") return game.state;
  }
  game.player.tryFlip(dir);
  for (let i = 0; i < ms(3500); i++) {
    game.update(DT);
    if (game.state !== "play") return game.state;
    if (i > 12 && quiescent()) return key(false);
  }
  return "moving:" + key(false);
}

export function solve(def) {
  let found = null, rejected = 0, nodes = 0;
  const cycle = Math.max(0, ...(def.lasers || []).filter(l => l.period && l.period < 50).map(l => ms(l.period * 1000)));

  // Search plans made only of at-rest inputs first; allow up to two
  // timing-sensitive (mid-motion) inputs only if that fails.
  for (const budget of [0, 1, 2]) for (let maxFlips = 1; maxFlips <= MAX_FLIPS && !found; maxFlips++) {
    nodes = 0;
    const visited = new Map();
    // `risky` lists the inputs on this path whose result depends on exactly
    // when they were pressed. Paths made only of timing-insensitive inputs
    // can share visited states; risky ones are kept apart (and capped).
    const dfs = (snap, frame, sched, left, risky) => {
      game.restore(snap);
      let quietSince = -1;
      for (let f = frame; f <= frame + HORIZON; f++) {
        if (found || nodes > 300000) return;
        let last = false;
        if (quiescent()) {
          if (quietSince < 0) quietSince = f;
          last = f - quietSince >= Math.max(cycle, JITTER);   // nothing new will ever happen
        } else quietSince = -1;
        if (left > 0 && ((f - frame) % GRID === 0 || last)) {
          const calm = quietSince >= 0 && f - quietSince >= JITTER;
          const k = key() + "|" + risky.join(";") + (calm ? "|calm" : "");
          if ((calm || risky.length < budget) && (visited.get(k) ?? -1) < left) {
            visited.set(k, left);
            const s = game.snapshot();
            const cur = DIRNAME(game.player.gravity);
            for (const dir of DIRS) {
              if (dir === cur) continue;
              nodes++;
              // The input is nominally pressed at f + JITTER; try it at both
              // ends of its window as well.
              const mid = outcome(s, JITTER, dir);
              if (mid === "dead") continue;
              const early = outcome(s, 0, dir), late = outcome(s, 2 * JITTER, dir);
              if (early === "dead" || late === "dead") continue;
              // "Steady" = pressed while the world has been at rest long
              // enough that a late previous input can't matter, and landing
              // in the same place whenever in its window it is pressed.
              const steady = calm && early === mid && late === mid && !mid.startsWith("moving");
              const next = [...sched, [f + JITTER, dir]];
              if (mid === "win") {
                if (early === "win" && late === "win" && robust(def, next)) { found = next; return; }
                rejected++;
                continue;
              }
              const nextRisky = steady ? risky : [...risky, `${f}${dir}`];
              if (nextRisky.length > budget || left === 1) continue;
              game.restore(s);
              let alive = true;
              for (let g = 0; g < JITTER + MIN_GAP + JITTER; g++) {
                if (g === JITTER) game.player.tryFlip(dir);
                game.update(DT);
                if (game.state !== "play") { alive = false; break; }
              }
              // The next input may come no sooner than MIN_GAP after this one
              // even when this one is late and the next one is early.
              if (alive) dfs(game.snapshot(), f + 2 * JITTER + MIN_GAP, next, left - 1, nextRisky);
              if (found) return;
            }
            game.restore(s);
          }
        }
        if (last) return;
        game.update(DT);
        if (game.state !== "play") return;
      }
    };
    game.load(def);
    let ok = true;
    for (let f = 0; f < FIRST_INPUT; f++) { game.update(DT); if (game.state !== "play") { ok = false; break; } }
    if (!ok) return { found: null, reason: "level ends before the player can act" };
    dfs(game.snapshot(), FIRST_INPUT, [], maxFlips, []);
  }
  return { found, rejected, nodes };
}

const args = process.argv.slice(2);
const write = args.includes("--write");
const ids = args.filter(a => !a.startsWith("--"));
const levels = ids.length ? LEVELS.filter(l => ids.includes(l.id)) : LEVELS;
const out = {};
let bad = 0;
console.log(`Timing rules: first input >= ${FIRST_INPUT * 1000 / HZ} ms, inputs >= ${MIN_GAP * 1000 / HZ} ms apart, every input jittered +/-${JITTER * 1000 / HZ} ms\n`);
for (const def of levels) {
  const t0 = Date.now();
  const r = solve(def);
  if (!r.found) {
    bad++;
    console.log(`FAIL ${def.id.padEnd(4)} ${def.name}  — no human-performable plan (${r.reason || `${r.rejected} twitchy plans rejected, ${r.nodes} nodes`})`);
    continue;
  }
  const win = windows(def, r.found);
  out[def.id] = r.found.map(([f, d]) => [Math.round(f * 1000 / HZ), d]);
  const plan = r.found.map(([f, d], i) => `${d}@${(f / HZ).toFixed(1)}s(${win[i]}ms)`).join(" → ");
  console.log(`ok   ${def.id.padEnd(4)} ${r.found.length} flips, tightest window ${String(Math.min(...win)).padStart(4)} ms  ${plan}   [${Date.now() - t0} ms]`);
}
if (write) writeFileSync(new URL("./solutions.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
console.log(bad ? `\n${bad} level(s) are NOT human-solvable` : `\nAll ${levels.length} levels are human-solvable.`);
process.exit(bad ? 1 : 0);

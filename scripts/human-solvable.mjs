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
// What an input is timed against matters. Pressed while the world is at rest
// (waiting for a beam, say), it is timed against the world clock. Pressed
// while things are still moving from the previous input (a mid-air flip, the
// top of a bounce), it is timed against that previous input - which is what a
// player actually watches - so its error adds to the previous one's.
//
// With the defaults that means: no input needs to be more precise than a
// 200 ms window, and nothing has to be chained faster than 300 ms.
//
// Usage: node scripts/human-solvable.mjs [levelId ...] [--write]
//   --write   save the found plans to scripts/solutions.json
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { Game } from "../js/game.js";
import { LEVELS } from "../js/levels.js";

const HZ = 120, DT = 1 / HZ;
const ms = (m) => Math.round(m * HZ / 1000);
export const FIRST_INPUT = ms(600);
export const MIN_GAP = ms(300);
export const JITTER = ms(100);
const GRID = ms(100);          // candidate input times are tried every 100 ms
const HORIZON = ms(4000);      // how long we keep waiting for something to change
const MAX_FLIPS = 12;
const TIME_LIMIT = +(process.env.SOLVE_MS || 90000);   // per search
const DIRS = ["right", "left", "up", "down"];
const DIRNAME = (g) => g.x > 0 ? "right" : g.x < 0 ? "left" : g.y < 0 ? "up" : "down";

const game = new Game();
let needShards = false;        // when set, reaching the exit only counts with every shard collected
const won = () => game.state === "win" && (!needShards || game.shards >= game.shardsTotal);
// Terminal state as the search sees it: an exit without the shards is a dead end.
const ended = () => game.state === "play" ? null : won() ? "win" : "dead";

function run(def, sched, limit) {
  game.load(def);
  let i = 0;
  const end = limit || (sched.length ? sched[sched.length - 1][0] : 0) + ms(6000);
  for (let f = 0; f <= end; f++) {
    while (i < sched.length && sched[i][0] === f) { game.player.tryFlip(sched[i][1]); i++; }
    game.update(DT);
    if (game.state !== "play") return won();
  }
  return false;
}

// Deterministic PRNG so the audit is reproducible.
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// Apply per-input timing errors. A schedule entry is [frame, dir, rel]; a
// `rel` input keeps its nominal gap from the input before it.
function jittered(sched, d) {
  const out = [];
  sched.forEach(([f, dir, rel], i) => {
    const base = rel && i > 0 ? out[i - 1][0] + (f - sched[i - 1][0]) : f;
    out.push([Math.max(i ? out[i - 1][0] + 1 : 1, base + d[i]), dir, rel]);
  });
  return out;
}

function robust(def, sched, samples = 240) {
  // 1. each input alone at both extremes, 2. all-early / all-late,
  // 3. random independent jitter.
  const n = sched.length;
  for (let i = 0; i < n; i++) for (const s of [-JITTER, JITTER]) {
    const d = new Array(n).fill(0); d[i] = s;
    if (!run(def, jittered(sched, d))) return false;
  }
  for (const s of [-JITTER, JITTER]) if (!run(def, jittered(sched, new Array(n).fill(s)))) return false;
  const r = rng(1234567 + n);
  for (let k = 0; k < samples; k++) {
    const d = sched.map(() => Math.round((r() * 2 - 1) * JITTER));
    if (!run(def, jittered(sched, d))) return false;
  }
  return true;
}

// How far can each input move on its own before the plan fails?
function windows(def, sched) {
  return sched.map((_, i) => {
    const ok = (s) => { const d = new Array(sched.length).fill(0); d[i] = s; return run(def, jittered(sched, d)); };
    let lo = 0, hi = 0;
    const cap = ms(1500);
    const minF = i === 0 ? 1 - sched[0][0] : -(sched[i][0] - sched[i - 1][0] - 1);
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
    if (game.state !== "play") return ended();
  }
  game.player.tryFlip(dir);
  for (let i = 0; i < ms(3500); i++) {
    game.update(DT);
    if (game.state !== "play") return ended();
    if (i > 12 && quiescent()) return key(false);
  }
  return "moving:" + key(false);
}

// Does pressing `dir` `delay` frames after snapshot `s` stay alive until the
// earliest moment a following input could land?
function survives(s, delay, dir) {
  game.restore(s);
  for (let i = 0; i < delay + JITTER + MIN_GAP; i++) {
    if (i === delay) game.player.tryFlip(dir);
    game.update(DT);
    if (game.state !== "play") return won() ? "won" : false;
  }
  return "s" + game.shards;
}

export function solve(def, shards = false, budgets = Array.from({ length: (def.timingBudget ?? 2) + 1 }, (_, i) => i)) {
  needShards = shards;
  let found = null, rejected = 0, nodes = 0;
  // Validate authored routes for rooms with an expanded timing budget. Explicit
  // lower-budget searches, such as shard-map, still use the search below.
  if (def.timingBudget && budgets.includes(def.timingBudget)) {
    const savedPath = new URL("./solutions.json", import.meta.url);
    const saved = existsSync(savedPath) ? JSON.parse(readFileSync(savedPath, "utf8"))[def.id]?.[shards ? "shard" : "clear"] : null;
    if (saved?.length) {
      const candidate = saved.map(([time, direction], i) => [ms(time), direction, i > 0]);
      const deliberate = candidate[0][0] >= FIRST_INPUT && candidate.every(([frame, direction], i) =>
        DIRS.includes(direction) && (!i || frame - candidate[i - 1][0] >= MIN_GAP));
      if (deliberate && robust(def, candidate)) return { found: candidate, rejected, nodes };
    }
  }
  const deadline = Date.now() + TIME_LIMIT;
  const cycle = Math.max(0, ...(def.lasers || []).filter(l => l.period && l.period < 50).map(l => ms(l.period * 1000)));

  // Search at-rest plans first, then allow mid-motion inputs up to the
  // room's timing budget (two by default).
  // Depth schedule: calm-only plans are cheap, so deepen one flip at a time
  // (which also makes the first plan found the shortest). Risky searches are
  // expensive, so deepen in bigger steps and tighten afterwards.
  const depths = (budget) => budget ? [2, 3, 4, 6, 8, 10] : Array.from({ length: MAX_FLIPS }, (_, i) => i + 1);
  const attempt = (budget, maxFlips) => {
    nodes = 0;
    const visited = new Map();
    // `risky` counts the inputs on this path whose result depends on exactly
    // when they were pressed (or that need a follow-up input to survive).
    // Paths made only of timing-insensitive inputs are searched first and
    // never share visited states with riskier ones.
    const cap = budget ? 60000 : 300000;
    const dfs = (snap, frame, sched, left, risky) => {
      game.restore(snap);
      let quietSince = -1;
      for (let f = frame; f <= frame + HORIZON; f++) {
        if (found || nodes > cap || Date.now() > deadline) return;
        let last = false;
        if (quiescent()) {
          if (quietSince < 0) quietSince = f;
          last = f - quietSince >= Math.max(cycle, JITTER);   // nothing new will ever happen
        } else quietSince = -1;
        if (left > 0 && ((f - frame) % GRID === 0 || last)) {
          const calm = quietSince >= 0 && f - quietSince >= JITTER;
          const k = key() + "|" + risky + (calm ? "|calm" : "");
          if ((calm || risky < budget) && (visited.get(k) ?? -1) < left) {
            visited.set(k, left);
            const s = game.snapshot();
            const cur = DIRNAME(game.player.gravity);
            for (const dir of DIRS) {
              if (dir === cur) continue;
              nodes++;
              // The input is nominally pressed at f + JITTER; try it at both
              // ends of its window as well.
              const mid = outcome(s, JITTER, dir);
              if (mid === "dead" && risky >= budget) continue;
              const early = outcome(s, 0, dir), late = outcome(s, 2 * JITTER, dir);
              if (mid === "win") {
                if (early === "win" && late === "win" && robust(def, [...sched, [f + JITTER, dir, !calm]])) { found = [...sched, [f + JITTER, dir, !calm]]; return; }
                rejected++;
                continue;
              }
              // "Steady" = pressed while the world has been at rest long
              // enough that a late previous input can't matter, and ending
              // up in the same resting place whenever in its window it is
              // pressed. Anything else (including an input that is fatal
              // unless another one follows it) spends the risk budget.
              // A calm input that sets off perpetual motion (a bounce pad)
              // is steady too: whatever follows is timed against it.
              const moving = (o) => o !== null && o.startsWith("moving");
              const steady = calm && mid !== "dead" &&
                (moving(mid) ? cycle === 0 && moving(early) && moving(late) : early === mid && late === mid);
              const nextRisky = steady ? risky : risky + 1;
              if (nextRisky > budget || left === 1) continue;
              // Pressed a touch early or late, it must at least survive until
              // the next input could arrive.
              // ...and must not differ in whether a shard was picked up, or a
              // fragile pickup would hide the sturdier route to the same spot.
              if (!steady) {
                const a = survives(s, 0, dir), b = survives(s, 2 * JITTER, dir), m = survives(s, JITTER, dir);
                if (!a || !b || !m || (a !== b && a !== "won" && b !== "won") || (m !== a && m !== "won" && a !== "won")) continue;
              }
              game.restore(s);
              let alive = true;
              for (let g = 0; g < JITTER + MIN_GAP + JITTER; g++) {
                if (g === JITTER) game.player.tryFlip(dir);
                game.update(DT);
                if (game.state !== "play") { alive = false; break; }
              }
              // The next input may come no sooner than MIN_GAP after this one
              // even when this one is late and the next one is early.
              if (alive) dfs(game.snapshot(), f + 2 * JITTER + MIN_GAP, [...sched, [f + JITTER, dir, !calm]], left - 1, nextRisky);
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
    if (!ok) return false;
    dfs(game.snapshot(), FIRST_INPUT, [], maxFlips, 0);
    return true;
  };
  search: for (const budget of budgets) for (const maxFlips of depths(budget)) {
    if (attempt(budget, maxFlips) === false) return { found: null, reason: "level ends before the player can act" };
    if (!found) continue;
    // Tighten: is there a shorter plan at this risk level?
    for (let m = found.length - 1; m >= 1 && budget; m--) {
      const best = found; found = null;
      attempt(budget, m);
      if (!found) { found = best; break; }
    }
    break search;
  }
  return { found, rejected, nodes };
}

if (import.meta.url === `file://${process.argv[1]}`) main();

function main() {
function validate(def) {
  const rows = def.layout.split("\n");
  const errs = [];
  if (rows.length !== 17) errs.push(`${rows.length} rows (want 17)`);
  rows.forEach((r, i) => { if (r.length !== 30) errs.push(`row ${i} is ${r.length} wide (want 30)`); });
  const count = (ch) => def.layout.split(ch).length - 1;
  if (count("@") !== 1) errs.push(`${count("@")} spawns`);
  if (count("E") < 1) errs.push("no exit");
  if (count("*") > 1) errs.push("more than one shard");
  if (def.par == null) errs.push("no par");
  return errs;
}

const args = process.argv.slice(2);
const write = args.includes("--write");
const ids = args.filter(a => !a.startsWith("--"));
const levels = ids.length ? LEVELS.filter(l => ids.includes(l.id)) : LEVELS;
const out = {};
let bad = 0;
const fmt = (def, plan) => { const win = windows(def, plan); return { win, text: plan.map(([f, d], i) => `${d}@${(f / HZ).toFixed(1)}s(${win[i]}ms)`).join(" → ") }; };
console.log(`Timing rules: first input >= ${FIRST_INPUT * 1000 / HZ} ms, inputs >= ${MIN_GAP * 1000 / HZ} ms apart, every input jittered +/-${JITTER * 1000 / HZ} ms\n`);
for (const def of levels) {
  const t0 = Date.now();
  const errs = validate(def);
  if (errs.length) { bad++; console.log(`FAIL ${def.id.padEnd(4)} ${def.name}  — bad layout: ${errs.join("; ")}`); continue; }
  const r = solve(def);
  if (!r.found) {
    bad++;
    console.log(`FAIL ${def.id.padEnd(4)} ${def.name}  — no human-performable plan (${r.reason || `${r.rejected} twitchy plans rejected, ${r.nodes} nodes`})`);
    continue;
  }
  const a = fmt(def, r.found);
  out[def.id] = { clear: r.found.map(([f, d]) => [Math.round(f * 1000 / HZ), d]) };
  // Check the par target against the complete shard route below.
  console.log(`ok   ${def.id.padEnd(4)} clear  ${r.found.length} flips (par ${def.par}), tightest ${String(Math.min(...a.win)).padStart(4)} ms  ${a.text}`);
  if (def.layout.includes("*")) {
    const rs = solve(def, true);
    needShards = true;
    if (!rs.found) { bad++; console.log(`FAIL ${def.id.padEnd(4)} shard  — the shard cannot be collected with human timing (${rs.rejected} twitchy, ${rs.nodes} nodes)`); }
    else {
      if (rs.found.length > def.par) { bad++; console.log(`FAIL ${def.id} three stars need ${rs.found.length} flips, above par ${def.par}`); }
      const b = fmt(def, rs.found);
      out[def.id].shard = rs.found.map(([f, d]) => [Math.round(f * 1000 / HZ), d]);
      console.log(`     ${"".padEnd(4)} shard  ${rs.found.length} flips, tightest ${String(Math.min(...b.win)).padStart(4)} ms  ${b.text}`);
    }
    needShards = false;
  }
  if (args.includes("--time")) console.log(`     [${Date.now() - t0} ms]`);
}
if (write && !bad) {
  const path = new URL("./solutions.json", import.meta.url);
  const previous = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  writeFileSync(path, JSON.stringify({ ...previous, ...out }, null, 1) + "\n");
}
console.log(bad ? `\n${bad} problem(s): not every level is human-solvable` : `\nAll ${levels.length} levels are human-solvable (clear and three-star routes).`);
process.exit(bad ? 1 : 0);
}

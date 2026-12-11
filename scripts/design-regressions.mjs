import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LEVELS } from "../js/levels.js";
import { Game } from "../js/game.js";
import { Save } from "../js/save.js";
import { unlockedLevels } from "../js/progression.js";

const cleared = new Set();
const progress = { isCleared: id => cleared.has(id) };
assert.deepEqual([...unlockedLevels(LEVELS, progress)], ["1-1"]);
cleared.add("1-1");
assert(unlockedLevels(LEVELS, progress).has("1-2"));
assert(!unlockedLevels(LEVELS, progress).has("1-3"));
cleared.add("1-2");
for (const id of ["1-3", "1-4", "1-5"]) assert(unlockedLevels(LEVELS, progress).has(id));
assert(!unlockedLevels(LEVELS, progress).has("1-6"));
cleared.add("1-3"); cleared.add("1-5");
assert(unlockedLevels(LEVELS, progress).has("1-6"));
assert(unlockedLevels(LEVELS, progress).has("1-4"), "An unfinished room must remain available");
cleared.add("1-6");
for (const id of ["2-1", "2-2", "2-3"]) assert(unlockedLevels(LEVELS, progress).has(id));
assert(!unlockedLevels(LEVELS, progress).has("2-4"));
cleared.add("2-1"); cleared.add("2-3");
assert(unlockedLevels(LEVELS, progress).has("2-4"));
assert(unlockedLevels(LEVELS, progress).has("2-5"));
// Every level available under the previous sequential campaign stays available.
for (let count = 0; count <= LEVELS.length; count++) {
  const prefix = new Set(LEVELS.slice(0, count).map(level => level.id));
  const available = unlockedLevels(LEVELS, { isCleared: id => prefix.has(id) });
  for (const level of LEVELS.slice(0, Math.min(count + 1, LEVELS.length))) assert(available.has(level.id));
}

const storage = new Map();
globalThis.localStorage = { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) };
storage.set("legacy", JSON.stringify({
  cleared: { "3-5": true }, shard: { "3-5": true }, par: { "3-5": true },
  best: { "3-5": 1 }, runs: { "3-5": { flips: 4, time: 1, samples: [[0, 1, 2, 0]] } },
}));
const legacy = new Save("legacy");
assert.equal(legacy.stars("3-5"), 3);
assert(legacy.getRun("3-5", 1));
assert.equal(legacy.getRun("3-5", 2), null);
assert.equal(legacy.getBest("3-5", 2), null);
legacy.setBest("3-5", 8, 2);
legacy.setRun("3-5", 5, [[0, 1, 2, 0]], 8, true, 2);
assert.equal(legacy.getBest("3-5", 2), 8);
assert.equal(legacy.getRun("3-5", 2).flips, 5);
assert.equal(new Save("legacy").stars("3-5"), 3);

const save = new Save("stats");
const game = new Game({ save, input: { on() {}, setEnabled() {} } });
// Spike Hop has a stationary spawn and a lethal straight-right fall.
const level = LEVELS.find(level => level.id === "1-4");
game.load(level);
for (let i = 0; i < 120; i++) game.update(1 / 120);
assert.equal(save.playtest(level.id, level.revision).attempts, 0, "Menu and solver loads are untracked");
assert.equal(save.playtest(level.id, level.revision).seconds, 0);
game.startTracking(); game.startTracking();
assert.equal(save.playtest(level.id, level.revision).attempts, 1);
game.flip("right");
for (let i = 0; i < 20; i++) game.update(1 / 120);
assert(game.undo());
assert.equal(save.playtest(level.id, level.revision).undos, 1);
game.recordPlaytest("hints");
game.restart();
assert.equal(save.playtest(level.id, level.revision).attempts, 2);
assert.equal(save.playtest(level.id, level.revision).restarts, 1);
game.flip("right");
for (let i = 0; i < 600 && game.state === "play"; i++) game.update(1 / 120);
assert.equal(game.state, "dead");
assert.equal(save.playtest(level.id, level.revision).deaths, 1);
assert.equal(Object.values(save.playtest(level.id, level.revision).hotspots).reduce((a, b) => a + b, 0), 1);
const failed = game.snapshot();
for (let i = 0; i < 400; i++) game.update(1 / 120);
assert.equal(save.playtest(level.id, level.revision).attempts, 2, "A failed flip waits for undo or retry");
assert.equal(game.state, "dead");
assert.equal(game.t, failed.t, "Failed machinery stays frozen");
assert.deepEqual(game.lasers, failed.lasers);
assert(game.deathInfo?.cause);
assert(game.undo(), "Undo remains available after the former auto-restart deadline");
assert.equal(game.deathInfo, null);
assert.equal(game.state, "play");
game.restart();
assert.equal(save.playtest(level.id, level.revision).attempts, 3);
assert.equal(save.playtest(level.id, level.revision).restarts, 2, "An explicit retry counts as a manual restart");
game.paused = true;
const seconds = save.playtest(level.id, level.revision).seconds;
for (let i = 0; i < 120; i++) game.update(1 / 120);
assert.equal(save.playtest(level.id, level.revision).seconds, seconds);
const stats = structuredClone(save.playtest(level.id, level.revision));
game.preview("right");
assert.deepEqual(save.playtest(level.id, level.revision), stats, "Preview simulation must not count as play");
save.flush();
assert.deepEqual(new Save("stats").playtest(level.id, level.revision), stats);
assert.equal(save.playtest(level.id, level.revision + 1).attempts, 0, "Room revisions have separate playtest counters");

// The capstone must visibly lose and regain its pressure-plate circuit.
const plans = JSON.parse(readFileSync(new URL("./solutions.json", import.meta.url)));
const capstone = new Game();
capstone.load(LEVELS.find(level => level.id === "6-3"));
let index = 0;
const changes = [];
for (let f = 0; f < 5400 && capstone.state === "play"; f++) {
  const schedule = plans["6-3"].shard;
  if (schedule[index] && f === Math.round(schedule[index][0] * .12)) capstone.player.tryFlip(schedule[index++][1]);
  capstone.update(1 / 120);
  for (const event of capstone.fx) if (event.type === "door") changes.push(event.open);
  capstone.fx.length = 0;
}
assert.equal(capstone.state, "win");
assert(changes.includes(false) && changes.lastIndexOf(true) > changes.indexOf(false), "Reopen the circuit before the return");
// Removing the defining mechanism must break each published mastery route.
function winsWithout(id, transform) {
  const source = LEVELS.find(level => level.id === id);
  const g = new Game();
  g.load(transform(source));
  let input = 0;
  const schedule = plans[id].shard;
  for (let frame = 0; frame < 5400 && g.state === "play"; frame++) {
    if (schedule[input] && frame === Math.round(schedule[input][0] * .12)) g.player.tryFlip(schedule[input++][1]);
    g.update(1 / 120);
  }
  return g.state === "win";
}
const removeCrate = level => ({ ...level, layout: level.layout.replace(/C/g, "."), objects: [] });
assert(!winsWithout("3-5", removeCrate), "The stationary shield must protect the crossing");
assert(!winsWithout("4-2", removeCrate), "The delayed crate must provide the landing");
assert(!winsWithout("4-5", level => {
  const rows = level.layout.split("\n").map(row => row.split(""));
  rows[6][14] = ".";
  return { ...level, layout: rows.map(row => row.join("")).join("\n") };
}), "The ceiling brake must protect the reversal");
assert(!winsWithout("6-1", level => ({ ...level, gravityZones: [] })), "Use the rising field arc");
assert(!winsWithout("6-2", level => ({ ...level, gravityZones: level.gravityZones.slice(0, 1) })), "Use the near lift for the return");
assert(!winsWithout("6-3", removeCrate), "Reopening the shared circuit needs its crate");
console.log("Cohort unlocks, legacy progress, revision-aware replays, local playtest counters, and capstone circuit passed.");

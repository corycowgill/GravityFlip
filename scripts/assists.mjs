// Regression checks for rewind, prediction purity, and old-save compatibility.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game } from "../js/game.js";
import { LEVELS } from "../js/levels.js";
import { Save } from "../js/save.js";

const storage = new Map();
globalThis.localStorage = { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) };
storage.set("legacy", JSON.stringify({ cleared: { "6-3": true }, best: { "6-3": 12 }, shard: {}, par: {}, settings: { music: 0 } }));
const save = new Save("legacy");
assert(save.isCleared("6-3"));
assert.equal(save.setting("music", 1), 0);
assert.equal(save.getRun("6-3"), null);

const input = { on() {}, setEnabled() {} };
const game = new Game({ save, input });
const tick = (g, count) => { for (let i = 0; i < count; i++) g.update(1 / 120); };
game.load(LEVELS.find(level => level.id === "7-1"));
tick(game, 96);
const before = game.snapshot();
const queued = JSON.stringify(game.fx);
const prediction = game.preview("right");
assert(prediction.points.length > 1);
assert.deepEqual(game.snapshot(), before);
assert.equal(JSON.stringify(game.fx), queued);
assert.equal(game.history.length, 0);

game.flip("right");
tick(game, 200);
assert.notDeepEqual(game.level.grid, before.grid, "Glass must have broken before undo.");
assert(game.undo());
assert.deepEqual(game.level.grid, before.grid);
assert.deepEqual(game.dynObjs, before.objs);
assert.deepEqual(game.lasers, before.lasers);
assert.equal(game.flips, 0);
assert.equal(game.usedUndo, true);
assert.equal(game.player.alive, true);
assert.equal(game.undo(), false);
game._onWin();
assert.equal(save.data.par["7-1"], undefined);
assert.equal(save.getBest("7-1"), null);
assert.equal(save.getRun("7-1"), null);
game.restart();
assert.equal(game.usedUndo, false);

const plans = JSON.parse(readFileSync(new URL("./solutions.json", import.meta.url)));
for (const level of LEVELS) {
  for (const route of ["clear", "shard"]) {
    const g = new Game({ input, save });
    g.load(level);
    let next = 0;
    for (let frame = 0; frame < 120 * 45 && g.state === "play"; frame++) {
      const schedule = plans[level.id][route];
      if (schedule[next] && frame === Math.round(schedule[next][0] * 120 / 1000)) {
        g.flip(schedule[next][1]);
        next++;
      }
      g.update(1 / 120);
    }
    assert.equal(g.state, "win", level.id + " " + route);
    if (route === "shard") assert.equal(g.shards, g.shardsTotal);
    assert(save.getRun(level.id, level.revision || 1));
  }
}
const persisted = new Save("legacy");
assert(persisted.getRun("7-5"));
assert(persisted.getRun("7-5").samples.length > 0);
assert(persisted.getRun("7-5").samples.length <= 3000);
// A less efficient run must never replace the fewest-flips replay.
const best = structuredClone(persisted.getRun("7-5"));
persisted.setRun("7-5", best.flips + 1, [[0, 1, 2, 0]], 0.1);
assert.deepEqual(persisted.getRun("7-5"), best);

// Undo a later move: plate / beam phase and destructible grid all return together.
game.load(LEVELS.find(level => level.id === "7-3"));
game.flip("up");
tick(game, 90);
const delayed = game.snapshot();
game.flip("right");
tick(game, 30);
game.paused = true;
assert(game.undo());
assert.deepEqual(game.dynObjs, delayed.objs);
assert.deepEqual(game.level.grid, delayed.grid);
assert.deepEqual(game.lasers, delayed.lasers);
assert.deepEqual(game._activePlates, delayed.plates);
assert.equal(game.paused, true);
console.log(`Assist checks passed. All ${LEVELS.length * 2} saved clear/shard routes work through the normal flip entry point.`);

// Replay actual winning routes with fresh saves, then verify the stored awards.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LEVELS } from "../js/levels.js";
import { Game } from "../js/game.js";
import { Save } from "../js/save.js";

const storage = new Map();
globalThis.localStorage = {
  getItem: key => storage.get(key) || null,
  setItem: (key, value) => storage.set(key, value),
};
const input = { on() {}, setEnabled() {} };
const solutions = JSON.parse(readFileSync(new URL("./solutions.json", import.meta.url), "utf8"));

function replay(level, schedule, save, practice = false) {
  const game = new Game({ save, input });
  game.load(level);
  game.usedUndo = practice;
  let next = 0, result = null;
  game.onWin = info => { result = info; };
  for (let frame = 0; frame < 120 * 45 && game.state === "play"; frame++) {
    if (schedule[next] && frame === Math.round(schedule[next][0] * 120 / 1000)) {
      game.flip(schedule[next][1]);
      next++;
    }
    game.update(1 / 120);
  }
  return { game, result };
}

const fullCampaign = new Save("campaign");
for (const level of LEVELS) {
  const route = solutions[level.id]?.shard;
  assert(route?.length, level.id + " needs a published three-star route");
  const fresh = new Save("fresh-" + level.id);
  const { game, result } = replay(level, route, fresh);
  assert.equal(game.state, "win", level.id);
  assert(result.allShards && result.underPar && !result.usedUndo, level.id + " must earn all stars together");
  assert(game.flips <= level.par, level.id + " above par");
  assert.equal(new Save("fresh-" + level.id).stars(level.id), 3, level.id + " save did not persist three stars");
  replay(level, route, fullCampaign);
  // A later clear without the shard must not remove any previously earned medal.
  replay(level, solutions[level.id].clear, fresh);
  assert.equal(new Save("fresh-" + level.id).stars(level.id), 3);
  assert.equal(fresh.getRun(level.id, level.revision || 1).shard, true, "Keep the complete shard replay");

  const practice = new Save("practice-" + level.id);
  const practiced = replay(level, route, practice, true);
  assert(practiced.result?.allShards);
  assert.equal(practiced.result.underPar, false);
  assert.equal(practice.stars(level.id), 2);
}
assert.equal(new Save("campaign").totalStars(), LEVELS.length * 3);

// Finishing an easy exit-only route within par does not grant the mastery star.
const first = LEVELS[0];
const clearSave = new Save("exit-only");
const clear = replay(first, solutions[first.id].clear, clearSave);
assert(clear.result && !clear.result.allShards);
assert.equal(clearSave.stars(first.id), 1);

const tightSave = new Save("below-target");
const tight = replay({ ...first, par: solutions[first.id].shard.length - 1 }, solutions[first.id].shard, tightSave);
assert(tight.result.allShards && !tight.result.underPar);
assert.equal(tightSave.stars(first.id), 2);

// A pre-update medal remains earned even if its original route skipped the shard.
storage.set("legacy", JSON.stringify({ cleared: { "1-1": true }, par: { "1-1": true } }));
const legacy = new Save("legacy");
assert.equal(legacy.stars("1-1"), 2);
replay(first, solutions[first.id].shard, legacy);
assert.equal(new Save("legacy").stars("1-1"), 3);

// Each new challenge depends on the local field that parks its shared crate.
for (const id of ["6-4", "6-7", "7-6", "7-7"]) {
  const level = LEVELS.find(level => level.id === id);
  const withoutField = replay({ ...level, gravityZones: [] }, solutions[id].shard, null);
  assert.notEqual(withoutField.game.state, "win", id + " published route should need its anchor");
}
console.log(`All ${LEVELS.length} levels earned three stars in one clean run and persisted ${LEVELS.length * 3}/${LEVELS.length * 3} stars.`);
console.log("Practice limits, exit-only rewards, legacy medals, complete ghost priority, and anchor mechanics passed.");

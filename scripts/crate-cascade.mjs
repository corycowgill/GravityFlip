import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game } from "../js/game.js";
import { LEVELS } from "../js/levels.js";
import { TILE } from "../js/tiles.js";
import { unlockedLevels } from "../js/progression.js";

const level = LEVELS.find(level => level.id === "6-7");
const plans = JSON.parse(readFileSync(new URL("./solutions.json", import.meta.url)));
function play(def, schedule) {
  const game = new Game({ input: { on() {}, setEnabled() {} } });
  game.load(def);
  const stops = [];
  let input = 0;
  for (let frame = 0; frame < 5400 && game.state === "play"; frame++) {
    if (schedule[input] && frame === Math.round(schedule[input][0] * .12)) {
      const crate = game.dynObjs[0];
      stops.push([crate.x / TILE, crate.y / TILE, game.doorAnimTarget, game.player.x / TILE, game.player.y / TILE]);
      game.flip(schedule[input++][1]);
    }
    game.update(1 / 120);
  }
  return { game, stops };
}
for (const route of ["clear", "shard"]) {
  const { game, stops } = play(level, plans[level.id][route]);
  assert.equal(game.state, "win");
  assert(stops[1][0] >= 19 && stops[1][1] >= 5 && stops[1][1] <= 6);
  assert(stops[2][0] <= 6 && stops[2][1] >= 8 && stops[2][1] <= 9);
  assert(stops[3][1] >= 11 && stops[3][4] >= 12, "Player and crate descend together");
  assert(stops[4][4] >= 14, "The player follows the final drop");
  assert.equal(game.shards, route === "shard" ? game.shardsTotal : 0);
  assert.equal(game.doorAnimTarget, 1);
  assert(game.dynObjs[0].x / TILE >= 4 && game.dynObjs[0].x / TILE < 6);
  assert.equal(game.dynObjs[0].y / TILE, 15);
}
// Every drop field and the final anchor matter to the published route.
for (let index = 0; index < level.gravityZones.length; index++) {
  const withoutField = { ...level, gravityZones: level.gravityZones.filter((_, i) => i !== index) };
  assert.notEqual(play(withoutField, plans[level.id].clear).game.state, "win");
}
assert.notEqual(play(level, [[800,"right"]]).game.state, "win", "One flip cannot release the whole cascade");
assert.notEqual(play(level, [[800,"right"],[1200,"left"],[1600,"right"],[2000,"left"],[2400,"right"]]).game.state, "win", "Rushing before the landings fails");
const waiting = new Game();
waiting.load(level);
for (let i = 0; i < 96; i++) waiting.update(1 / 120);
waiting.flip("right");
for (let i = 0; i < 1200; i++) waiting.update(1 / 120);
assert.equal(waiting.dynObjs[0].x / TILE, 20);
assert.equal(waiting.dynObjs[0].y / TILE, 5, "Each catch point remains safe while planning");
const previousLevels = LEVELS.filter(level => level.id !== "6-7");
for (let count = 0; count <= previousLevels.length; count++) {
  const cleared = new Set(previousLevels.slice(0, count).map(level => level.id));
  const save = { isCleared: id => cleared.has(id) };
  const previous = unlockedLevels(previousLevels, save);
  const updated = unlockedLevels(LEVELS, save);
  for (const id of previous) assert(updated.has(id), "The cascade update relocked " + id);
}
console.log("Four alternating drops, deliberate landings, all fields, final anchor and optional shard passed.");

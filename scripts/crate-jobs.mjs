import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game } from "../js/game.js";
import { LEVELS } from "../js/levels.js";

const level = LEVELS.find(level => level.id === "7-7");
const plans = JSON.parse(readFileSync(new URL("./solutions.json", import.meta.url)));
for (const route of ["clear", "shard"]) {
  const game = new Game();
  game.load(level);
  assert.equal(game.dynObjs.length, 1);
  const schedule = plans[level.id][route];
  let input = 0;
  let shielded = false;
  let crossedWhileShielded = false;
  let openedAfterCrossing = false;
  for (let frame = 0; frame < 5400 && game.state === "play"; frame++) {
    if (schedule[input] && frame === Math.round(schedule[input][0] * .12)) {
      game.flip(schedule[input++][1]);
    }
    game.update(1 / 120);
    const beam = game.lasers[0];
    const blocked = game._effectiveLaserEnd(beam).blocked;
    const beyondBeam = game.player.x > beam.x1 + 32;
    shielded ||= blocked && !game.doorAnimTarget;
    crossedWhileShielded ||= shielded && beyondBeam && blocked;
    if (game.doorAnimTarget) {
      assert(crossedWhileShielded, "The shield crossing must precede the plate job");
      assert(beyondBeam && !blocked, "The player is safely beyond the reopened beam");
      openedAfterCrossing = true;
    }
  }
  assert.equal(game.state, "win");
  assert(shielded && crossedWhileShielded && openedAfterCrossing);
  assert.equal(game.shards, route === "shard" ? game.shardsTotal : 0);
  assert.equal(game.doorAnimTarget, 1, "The plate remains held during the exit flip");
}
const missingCrate = new Game();
missingCrate.load({ ...level, layout: level.layout.replace("C", ".") });
const route = plans[level.id].clear;
let next = 0;
for (let frame = 0; frame < 5400 && missingCrate.state === "play"; frame++) {
  if (route[next] && frame === Math.round(route[next][0] * .12)) missingCrate.flip(route[next++][1]);
  missingCrate.update(1 / 120);
}
assert.equal(missingCrate.state, "dead");
assert.equal(missingCrate.deathInfo.cause, "laser");
console.log("One crate completes the shield and plate jobs in order; shard and exit routes passed.");

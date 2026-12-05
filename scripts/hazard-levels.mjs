import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game } from "../js/game.js";
import { LEVELS } from "../js/levels.js";
import { unlockedLevels } from "../js/progression.js";

const plans = JSON.parse(readFileSync(new URL("./solutions.json", import.meta.url)));
function play(id, schedule, transform = level => level) {
  const game = new Game({ input: { on() {}, setEnabled() {} } });
  game.load(transform(LEVELS.find(level => level.id === id)));
  let index = 0;
  for (let frame = 0; frame < 5400 && game.state === "play"; frame++) {
    if (schedule[index] && frame === Math.round(schedule[index][0] * 0.12)) {
      game.flip(schedule[index++][1]);
    }
    game.update(1 / 120);
  }
  return game;
}
for (const id of ["2-6", "6-5"]) {
  const clear = play(id, plans[id].clear);
  const mastery = play(id, plans[id].shard);
  assert.equal(clear.state, "win");
  assert.equal(clear.shards, 0, "The shard is an optional excursion");
  assert.equal(mastery.state, "win");
  assert.equal(mastery.shards, mastery.shardsTotal);
  assert.equal(mastery.flips, plans[id].shard.length);
  assert(mastery.history.length > 0);
}
const lateTurn = play("2-6", [[700, "right"], [1850, "up"]]);
assert.equal(lateTurn.state, "dead");
assert.equal(lateTurn.deathInfo.cause, "spike");
assert(lateTurn.undo(), "Recover from the maze's lethal dead end");
assert.equal(lateTurn.state, "play");
const missedCeilingTurn = play("2-6", [[700, "right"], [1500, "up"]]);
assert.equal(missedCeilingTurn.state, "dead");
assert.equal(missedCeilingTurn.deathInfo.cause, "spike");
assert(missedCeilingTurn.undo(), "The ceiling mistake remains recoverable");
assert.equal(play("6-5", [[800, "right"]]).state, "dead");
assert.notEqual(play("6-5", plans["6-5"].clear, level => ({ ...level, gravityZones: [] })).state, "win");
// Check two-flip shortcuts across the corridor's arrival times.
for (const direction of ["up", "down", "left"]) {
  for (let time = 1100; time <= 4000; time += 50) {
    assert.notEqual(play("6-5", [[800, "right"], [time, direction]]).state, "win", "The field crossing needs a third flip");
  }
}
// Previously opened worlds remain available when these supplemental labs arrive.
const oldLevels = LEVELS.filter(level => !["2-6", "6-5"].includes(level.id));
for (let count = 0; count <= oldLevels.length; count++) {
  const cleared = new Set(oldLevels.slice(0, count).map(level => level.id));
  const save = { isCleared: id => cleared.has(id) };
  const previous = unlockedLevels(oldLevels, save);
  const updated = unlockedLevels(LEVELS, save);
  for (const id of previous) assert(updated.has(id), "Update relocked " + id);
}
console.log("Optional shard routes, lethal dead ends, undo, required field corrections and legacy unlocks passed.");

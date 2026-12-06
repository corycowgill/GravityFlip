import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game } from "../js/game.js";
import { LEVELS } from "../js/levels.js";
import { T, TILE, COLS } from "../js/tiles.js";

const level = LEVELS.find(level => level.id === "6-6");
const plans = JSON.parse(readFileSync(new URL("./solutions.json", import.meta.url)));
const support = 7 * COLS + 16;
function play(def, schedule, stopOnGlass = false) {
  const game = new Game({ input: { on() {}, setEnabled() {} } });
  game.load(def);
  let input = 0;
  let wasShielded = false;
  let openedAfterDrop = false;
  let rodeReturnField = false;
  let returnedBelow = false;
  for (let frame = 0; frame < 5400 && game.state === "play"; frame++) {
    if (schedule[input] && frame === Math.round(schedule[input][0] * .12)) {
      game.flip(schedule[input++][1]);
    }
    game.update(1 / 120);
    const beam = game.lasers[0];
    const blocked = beam && game._effectiveLaserEnd(beam).blocked;
    wasShielded ||= blocked && game.level.grid[support] === T.GLASS;
    if (game.doorAnimTarget) {
      openedAfterDrop ||= wasShielded && !blocked && game.level.grid[support] === T.EMPTY && game.dynObjs[0].y >= 9 * TILE;
    }
    const returnField = game.level.gravityZones?.[1];
    const x = (game.player.x + game.player.w / 2) / TILE;
    const y = (game.player.y + game.player.h / 2) / TILE;
    rodeReturnField ||= returnField && x >= returnField.x && x < returnField.x + returnField.w && y >= returnField.y && y < returnField.y + returnField.h;
    returnedBelow ||= y >= 14 && x < 16;
    if (stopOnGlass && game.fx.some(event => event.type === "glass")) break;
    game.fx.length = 0;
  }
  return { game, wasShielded, openedAfterDrop, rodeReturnField, returnedBelow };
}
for (const route of ["clear", "shard"]) {
  const result = play(level, plans[level.id][route]);
  assert.equal(result.game.state, "win");
  assert(result.wasShielded && result.openedAfterDrop && result.rodeReturnField && result.returnedBelow);
  assert.equal(result.game.shards, route === "shard" ? result.game.shardsTotal : 0);
}
const interrupted = play(level, plans[level.id].clear, true).game;
assert.equal(interrupted.level.grid[support], T.EMPTY);
assert(interrupted.undo());
assert.equal(interrupted.level.grid[support], T.GLASS);
assert.equal(interrupted.dynObjs[0].y, 6 * TILE);
assert.equal(interrupted.doorAnimTarget, 0);
assert(interrupted._effectiveLaserEnd(interrupted.lasers[0]).blocked);
const permanentSupport = { ...level, layout: level.layout.split("\n").map((row, y) => y === 7 ? row.slice(0, 16) + "#" + row.slice(17) : row).join("\n") };
assert.notEqual(play(permanentSupport, plans[level.id].clear).game.state, "win");
const oldWayBack = [[800,"right"],[1675,"down"],[2275,"left"],[2875,"right"],[4283,"up"],[5100,"left"],[5700,"down"],[6400,"left"],[7900,"up"],[8500,"left"],[9700,"down"]];
const exposed = play(level, oldWayBack).game;
assert.equal(exposed.state, "dead");
assert.equal(exposed.deathInfo.cause, "laser");
assert.equal(play({ ...level, lasers: [] }, oldWayBack).game.state, "win", "The exposed beam makes the old return unsafe");
console.log("Shield, glass collapse, plate, exposed beam, alternate return, optional shard and collapse undo passed.");

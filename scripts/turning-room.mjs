// The turning room: presses are read relative to the screen, the simulation stays in room directions.
//
//   node scripts/turning-room.mjs
//
// 1. The direction tables agree with a hand-written one and invert each other.
// 2. Every recorded route (scripts/solutions.json), entered through the game's input hook as the
//    screen-relative press a player would make, plays out exactly like the same route entered
//    in room directions with the turning room off.
// 3. Off is the default for a bare Game, so the other check scripts are unaffected.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game } from '../js/game.js';
import { LEVELS } from '../js/levels.js';
import { screenToRoom, roomToScreen, spinFor, nameOf } from '../js/orientation.js';

const G = { down: { x: 0, y: 1 }, up: { x: 0, y: -1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
// Where each side of the screen points in the room, for each wall that can be the floor.
// Written out by hand: turn the room until that wall is at the bottom and read off the other three.
const ON_SCREEN = {
  down: { down: 'down', up: 'up', left: 'left', right: 'right' },
  right: { down: 'right', up: 'left', left: 'down', right: 'up' },      // turned clockwise: the old ceiling is on the right
  left: { down: 'left', up: 'right', left: 'up', right: 'down' },       // turned anticlockwise: the old ceiling is on the left
  up: { down: 'up', up: 'down', left: 'right', right: 'left' },         // upside down: left and right swap
};
for (const [floor, g] of Object.entries(G)) {
  for (const press of Object.keys(G)) {
    assert.equal(screenToRoom(press, g), ON_SCREEN[floor][press], `floor ${floor}: pressing ${press}`);
    assert.equal(roomToScreen(screenToRoom(press, g), g), press, 'the two tables invert each other');
  }
  assert.equal(screenToRoom('down', g), floor, 'towards the floor is never a flip');
  // the camera roll that puts this wall at the bottom of the screen
  const spin = spinFor(g), up = { x: -Math.sin(spin), y: Math.cos(spin) };   // screen-up in world space (y up)
  assert(Math.abs(up.x + g.x) < 1e-9 && Math.abs(up.y - g.y) < 1e-9, `floor ${floor}: screen-up is opposite the pull`);
}

const routes = JSON.parse(readFileSync(new URL('./solutions.json', import.meta.url)));
const play = (def, plan, relative) => {
  const handlers = {};
  const game = new Game({ input: { on: (event, fn) => { handlers[event] = fn; }, setEnabled() {} } });
  assert.equal(game.screenRelative, false, 'a bare Game reads presses as room directions');
  game.screenRelative = relative;
  game.load(def);
  const schedule = plan.map(([ms, dir]) => [Math.round(ms * 0.12), dir]);
  let next = 0;
  const trace = [];
  for (let frame = 0; frame < schedule.at(-1)[0] + 720; frame++) {
    while (next < schedule.length && schedule[next][0] === frame) {
      const dir = schedule[next++][1];
      handlers.flip(relative ? roomToScreen(dir, game.player.gravity) : dir);
      trace.push(nameOf(game.player.gravity));
    }
    game.update(1 / 120);
    if (game.state !== 'play') break;
  }
  return { state: game.state, flips: game.flips, shards: game.shards, x: game.player.x, y: game.player.y, trace: trace.join() };
};
let count = 0;
for (const def of LEVELS) {
  const plans = routes[def.id];
  assert(plans, `${def.id} has recorded routes`);
  for (const kind of ['clear', 'shard']) {
    if (!plans[kind]) continue;
    const fixed = play(def, plans[kind], false), turning = play(def, plans[kind], true);
    assert.equal(fixed.state, 'win', `${def.id} ${kind}: the recorded route wins`);
    assert.deepEqual(turning, fixed, `${def.id} ${kind}: the same route entered relative to the screen plays out identically`);
    count++;
  }
}
// A press towards the floor is ignored rather than buffered as a flip.
{
  const handlers = {};
  const game = new Game({ input: { on: (event, fn) => { handlers[event] = fn; }, setEnabled() {} } });
  game.screenRelative = true; game.load(LEVELS[0]);
  for (let i = 0; i < 96; i++) game.update(1 / 120);
  handlers.flip('down'); game.update(1 / 120);
  assert.equal(game.flips, 0); assert.equal(nameOf(game.player.gravity), 'down');
  handlers.preview('right'); assert.equal(game.previewDir, 'right', 'upright, the screen and the room agree');
}
console.log(`Turning room: direction tables agree; ${count} recorded routes play identically when entered relative to the screen.`);

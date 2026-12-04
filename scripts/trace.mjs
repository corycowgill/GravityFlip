// Debug helper: node scripts/trace.mjs <levelId> <dir[:waitMs]> ...
// Plays the flips (each after the world comes to rest, or after waitMs) and
// prints where everything ends up.
import { Game } from "../js/game.js";
import { LEVELS } from "../js/levels.js";
const [id, ...moves] = process.argv.slice(2);
const def = LEVELS.find(l => l.id === id);
const g = new Game(); g.load(def);
const cell = (o) => `(${((o.y + o.h / 2) / 32 | 0)},${((o.x + o.w / 2) / 32 | 0)})`;
const report = (tag) => console.log(tag.padEnd(14), "t=" + g.t.toFixed(2), g.state.padEnd(4), "player", cell(g.player), "xy", g.player.x.toFixed(0), g.player.y.toFixed(0),
  g.dynObjs.map(o => o.kind + cell(o)).join(" "), "door", g.doorAnimTarget);
const quiet = () => g.player.grounded && Math.hypot(g.player.vx, g.player.vy) < 4 && g.dynObjs.every(o => Math.hypot(o.vx, o.vy) < 4 && !o.pendingGravity);
const step = (n) => { for (let i = 0; i < n && g.state === "play"; i++) g.update(1 / 120); };
step(72); report("start");
for (const m of moves) {
  const [dir, wait] = m.split(":");
  g.player.tryFlip(dir);
  if (wait) step(Math.round(wait * 0.12));
  else { step(30); for (let i = 0; i < 1200 && g.state === "play" && !quiet(); i++) step(1); }
  report(dir);
  if (g.state !== "play") break;
}

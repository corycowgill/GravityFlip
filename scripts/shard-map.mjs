// Design helper: node scripts/shard-map.mjs <levelId> [maxRisk]
// For every empty cell, how many flips does the shortest human-performable
// route need if the shard were placed there? Prints the room with one digit
// per cell (a-z = 10+), '·' where the shard could not be collected.
import { LEVELS } from "../js/levels.js";
import { solve } from "./human-solvable.mjs";
const def = LEVELS.find(l => l.id === process.argv[2]);
const risk = +(process.argv[3] || 0);
const base = def.layout.replace("*", ".");
const rows = base.split("\n");
const clear = solve({ ...def, layout: base }, false, [0, 1, 2]).found;
console.log(`${def.name}: clear in ${clear ? clear.length : "?"} flips`);
const out = rows.map(r => r.split(""));
for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[y].length; x++) {
  if (rows[y][x] !== ".") continue;
  const lay = rows.map((r, j) => j === y ? r.slice(0, x) + "*" + r.slice(x + 1) : r).join("\n");
  const r = solve({ ...def, layout: lay }, true, Array.from({ length: risk + 1 }, (_, i) => i)).found;
  out[y][x] = r ? (r.length < 10 ? String(r.length) : String.fromCharCode(87 + r.length)) : "·";
}
console.log(out.map(r => r.join("")).filter(r => /[^#]/.test(r)).join("\n"));

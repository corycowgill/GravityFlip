# Human-timing completion audit

Tested game revision: `cc828ada9773be88bb134f72d8ef64b2c61e5012`.

All **49 levels passed** both a clear route and a complete shard route within
par. No level changes were required. The normal-control replay also confirmed
all **147 stars** can be earned and saved.

Two independent checks were run:

1. `node scripts/human-solvable.mjs --time` searched/validated routes in the real
   120 Hz simulation. Each accepted route passed early/late extremes and 240
   deterministic randomized timing samples. Inputs begin at least 600 ms after
   loading and are nominally at least 300 ms apart. Every input tolerates
   +/-100 ms error; moving sequences use relative timing.
2. `node scripts/human-route-audit.mjs --json /tmp/results.json` tested all 98
   published clear/shard routes through `Game.flip`, the normal control entry.
   It executed **24,656 replays**: nominal timing, individual early/late inputs,
   all-early/all-late inputs and 240 randomized samples per route. Timing is
   relative while moving and clock-based after settling.

`node scripts/three-stars.mjs`, `node scripts/assists.mjs`,
`node scripts/difficulty-curve.mjs` and `node scripts/circuit-feedback.mjs`
also passed.

This is automated evidence of executable routes with deliberate input spacing
and timing tolerance. No fresh human participants were used. It does not measure
puzzle comprehension, physical-device responsiveness or perceived difficulty,
and cannot guarantee that every player will solve every puzzle.

## Per-level results

Timing windows below are the smallest measured individual-input window of the
accepted search route. They are capped by the auditor's measurement range;
they do not imply all simultaneous timing errors within that whole width pass.
The separate stress test checks simultaneous +/-100 ms errors.

| Level | Clear flips | Shard flips / par | Clear window (ms) | Shard window (ms) | Published route stress test |
| --- | ---: | ---: | ---: | ---: | --- |
| 1-1 | 1 | 3 / 3 | 2275 | 1075 | Pass / Pass |
| 1-2 | 2 | 5 / 5 | 1425 | 725 | Pass / Pass |
| 1-3 | 5 | 6 / 6 | 2275 | 2275 | Pass / Pass |
| 1-4 | 3 | 4 / 4 | 1300 | 975 | Pass / Pass |
| 1-5 | 5 | 6 / 6 | 700 | 700 | Pass / Pass |
| 1-6 | 3 | 5 / 5 | 550 | 625 | Pass / Pass |
| 2-1 | 1 | 3 / 3 | 1675 | 950 | Pass / Pass |
| 2-2 | 3 | 4 / 4 | 500 | 625 | Pass / Pass |
| 2-3 | 3 | 4 / 4 | 700 | 850 | Pass / Pass |
| 2-4 | 3 | 5 / 5 | 575 | 525 | Pass / Pass |
| 2-5 | 6 | 7 / 7 | 450 | 450 | Pass / Pass |
| 2-6 | 3 | 7 / 7 | 250 | 250 | Pass / Pass |
| 3-1 | 2 | 4 / 4 | 1300 | 750 | Pass / Pass |
| 3-2 | 3 | 5 / 5 | 975 | 975 | Pass / Pass |
| 3-3 | 2 | 4 / 4 | 1600 | 1100 | Pass / Pass |
| 3-4 | 4 | 6 / 6 | 900 | 825 | Pass / Pass |
| 3-5 | 4 | 5 / 5 | 1025 | 1025 | Pass / Pass |
| 3-6 | 2 | 5 / 5 | 1025 | 675 | Pass / Pass |
| 3-7 | 3 | 4 / 4 | 1200 | 1200 | Pass / Pass |
| 4-1 | 2 | 4 / 4 | 750 | 900 | Pass / Pass |
| 4-2 | 3 | 4 / 4 | 1225 | 650 | Pass / Pass |
| 4-3 | 4 | 5 / 5 | 2275 | 2200 | Pass / Pass |
| 4-4 | 2 | 3 / 3 | 625 | 700 | Pass / Pass |
| 4-5 | 3 | 4 / 4 | 750 | 750 | Pass / Pass |
| 5-1 | 3 | 3 / 3 | 600 | 450 | Pass / Pass |
| 5-2 | 4 | 5 / 5 | 450 | 450 | Pass / Pass |
| 5-3 | 3 | 5 / 5 | 600 | 650 | Pass / Pass |
| 5-4 | 5 | 6 / 6 | 2025 | 2025 | Pass / Pass |
| 6-1 | 2 | 2 / 2 | 1825 | 1825 | Pass / Pass |
| 6-2 | 5 | 6 / 6 | 775 | 675 | Pass / Pass |
| 6-3 | 7 | 7 / 7 | 1075 | 1075 | Pass / Pass |
| 6-4 | 3 | 4 / 4 | 1700 | 675 | Pass / Pass |
| 6-5 | 3 | 5 / 5 | 475 | 250 | Pass / Pass |
| 6-6 | 6 | 7 / 7 | 975 | 800 | Pass / Pass |
| 6-7 | 5 | 7 / 7 | 1400 | 925 | Pass / Pass |
| 7-1 | 3 | 6 / 6 | 1775 | 2125 | Pass / Pass |
| 7-2 | 3 | 5 / 5 | 1775 | 1775 | Pass / Pass |
| 7-3 | 2 | 3 / 3 | 1375 | 1375 | Pass / Pass |
| 7-4 | 3 | 5 / 5 | 250 | 575 | Pass / Pass |
| 7-5 | 5 | 8 / 8 | 625 | 900 | Pass / Pass |
| 7-6 | 6 | 7 / 7 | 600 | 600 | Pass / Pass |
| 7-7 | 6 | 8 / 8 | 675 | 675 | Pass / Pass |
| 8-1 | 4 | 6 / 6 | 1825 | 1800 | Pass / Pass |
| 8-2 | 6 | 7 / 7 | 2050 | 1950 | Pass / Pass |
| 8-3 | 2 | 7 / 7 | 2275 | 2275 | Pass / Pass |
| 8-4 | 4 | 5 / 5 | 2075 | 2100 | Pass / Pass |
| 8-5 | 3 | 3 / 3 | 1200 | 1200 | Pass / Pass |
| 8-6 | 4 | 5 / 5 | 1675 | 1675 | Pass / Pass |
| 8-7 | 3 | 5 / 5 | 2275 | 2250 | Pass / Pass |

Raw search output: [human-solvability-audit.txt](human-solvability-audit.txt).
Published-route trial counts: [human-route-results.json](human-route-results.json).

# Interactive puzzle revisions

| Room | Revised decision | Verified routes |
| --- | --- | --- |
| 6-7 Step by Step | The player descends alongside the crate through alternating shelves, then hands off the exit circuit to the crate before the final shaft. | 7 clear / 8 shard flips |
| 8-7 Double Booking | The first delivery both powers a plate and shields the mandatory player crossing. Both weights must hold their plates during the escape. The shard is reached from the sheltered stop. | 6 clear / 7 shard flips |
| 7-4 Bank Shot | Reaching the shard vault lets the player break its floor and drop toward a second exit. The longer upper-room return remains possible. | 3 clear / 5 shard flips |

These changes strengthen the World 6 and World 8 finales with physical player
participation. Bank Shot combines an optional mastery route, a geometry change,
and a faster return instead of merely extending the clear path.

No level IDs or unlock rules changed. Room revisions invalidate obsolete times
and ghosts; earned medals remain saved.

## Validation

- Every clear and within-par shard route in all 49 levels passed normal-control replay.
- All 147 stars were earned and persisted by the campaign save test.
- The published-route timing audit passed 24,672 replays with +/-100 ms input
  variation, including relative timing while moving, and 240 randomized samples
  per route. Nominal input gaps are at least 300 ms and first inputs at least 600 ms.
- The changed rooms also passed the search-based human-solvability audit.
- Desktop (1000 x 650) and phone (390 x 844) browser keyboard mastery runs
  earned three stars in each revised room. Awards survived reload; no JavaScript
  or WebGL errors were reported.
- Counterfactual checks require the shared descent fields, the final crate anchor,
  both deliveries, a shield for the crossing, and the Bank Shot shortcut floor.
- Bank Shot's shard shortcut and original upper return both win; the new return
  reaches an exit sooner with the same number of flips.

Commands: `node scripts/interactive-design.mjs`,
`node scripts/crate-cascade.mjs`, `node scripts/shared-duty.mjs`,
`node scripts/human-route-audit.mjs`, `node scripts/three-stars.mjs`.

This is automated timing evidence, not fresh-player observation.

Tested content hashes (SHA-256):

- levels.js: `71d7d979a2bc9b034b2c83b01d6ceb46fc65c4fd4b5664b34f0024c28a81cdc7`
- solutions.json: `487c17d9bb1b3c266de583131dd57b6246cba22321164c6224f91598d14bc417`

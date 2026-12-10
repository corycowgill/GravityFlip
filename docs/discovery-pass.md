# Discovery and optional routes

Hints now require a deliberate request. Entering a room never displays a hint
banner, repeated failures do not change HINT into HINT?, and authored turn
arrows no longer appear in the room. The HUD button, pause-menu button and H
shortcut still reveal progressively stronger clues while paused. The HUD button
also remains available at the frozen failure screen. Gravity direction, local
field arrows, circuit feedback and requested trajectory previews remain visible
because they describe the simulation rather than prescribe a solution.

| Room | Change | Clear / shard flips | Revision |
| --- | --- | --- | --- |
| 2-2 Safe Harbour | Widen the island to two tiles. Put the shard over its approach so the first beam leads to a stable observation point before the second crossing. | 3 / 4 | 2 |
| 2-6 Wrong Turn | Remove automatic turn instructions and chevrons. Requested hints progress from inspecting the branches to naming the two timed turns. Spikes and timing remain intact. | 3 / 7 | 2, geometry unchanged |
| 3-5 Block the Beam | Keep the lower clear route. A glass hatch protects a shard ascent ending at a new upper exit, replacing the ascent-and-return detour. The shield still protects both crossings. | 4 / 4 | 3 |
| 8-1 Crate Elevator | The parked crate powers an upper gate beyond the shard as well as the main gate. Mastery can escape directly; the original return descent remains possible. | 4 / 5 | 4 |
| 8-2 Bridge Loan | Remove automatic turn arrows and solution instructions. The first requested clue asks about preserving support, then later clues explain the return. | 6 / 7 | 1, geometry unchanged |
| 8-4 Delayed Relay | Move the shard into an upper connecting passage. A downward field carries the player through a glass floor into the second chamber. Recalling the delayed crate still powers the exit. The ordinary descent bypasses the vault. | 4 / 5 | 3 |

Par now follows the verified shard routes: four for Block the Beam, five for
Crate Elevator, and five for Delayed Relay. Room revisions preserve earned medals
and prevent obsolete times and ghost routes from applying to changed geometry.
No level IDs or unlock requirements change.

## Verification

- `node scripts/discovery-design.mjs`: the laser island survives five full cycles;
  the upper shield escape needs both crate and glass; the dock shortcut remains
  powered and beats the retained return descent; the relay vault needs both its
  field and glass. Actual HUD/pause button handlers and the H event reveal clues
  on request for both interface layouts, including after failure. This UI check
  constructs widgets with font metrics but does not render pixels or simulate a
  physical mouse/touch device.
- `node scripts/human-solvable.mjs 2-2 3-5 8-1 8-4 --time`: changed geometry passes
  the search-based timing audit, with at least 500 ms individual input windows.
- `node scripts/human-route-audit.mjs --json /tmp/critic-audit.json`: all 49 rooms
  pass 24,668 normal-control replays, including 240 randomized timing samples per
  clear/shard route and +/-100 ms independent input errors. The first nominal
  input is at least 600 ms; nominal input gaps are at least 300 ms.
- `node scripts/three-stars.mjs`: all 147 stars earn and persist. Practice limits
  and legacy medals remain covered.
- Existing circuit, challenge-lab, assist, progression and difficulty checks
  preserve delivery dependencies, the elevator bypass barrier and alternate
  answers in unchanged rooms.

These are automated simulation and UI-state checks. They establish viable routes
and intentional hint access, not fresh-player comprehension or device frame rate.

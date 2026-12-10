# Designer review follow-through

This pass implements the concrete findings in [the designer review](game-designer-review.md).

| Finding | Implemented behavior |
| --- | --- |
| Conveyor begins before the player can study it | Lab 5-1 starts on a stone pad beyond the first ceiling-spike section. The player can wait indefinitely, then choose the ceiling belt. The shard is on that belt route. The timed descent and three-flip target remain. |
| Selected force does not explain retained velocity | A short amber tail points along actual motion. It disappears near rest. The existing cyan/purple arrow still describes force. Physics is unchanged. |
| Desync punishes an early waiting habit | Lab 4-1 confines its weight to a vertical track. An early second command replaces the pending ascent. After a late command, DOWN returns the weight to the plate for another crossing attempt. Requested hints explain recovery. |
| Pending commands change without a clear acknowledgement | Replacing a pending direction briefly adds a second outline around that object's timer. It does not add a new timer or solution arrow. |
| Preview endpoints can imply a complete maneuver | Requested previews return a typed endpoint: landing, continuing bounce, glass break, insufficient-speed glass impact, danger, exit or horizon cutoff. The marker shape and temporary HUD label distinguish these. Glass impact speed comes from the actual collision. |
| An accepted input may look like machinery waiting | Applied flips briefly show GRAVITY SET and tint the selected direction. Queued inputs acknowledge when applied; rejected same-direction inputs do not restart the acknowledgement. Existing gate-state feedback remains. |
| Campaign pacing should follow novice observation | No speculative reordering. Use the observation protocol below before changing campaign order. |

Lab 4-1 and 5-1 advance to revision 2: medals remain saved; outdated times and
replays do not apply to changed rooms. Published clean routes are two clear/four
shard flips for Lag and three for Conveyor. A longer recovery route in Lag also
remains valid. No unlock requirements change.

## Validation and limits

- `node scripts/feedback-review.mjs` checks safe passive waiting, delayed launch,
  lethal floor bypass, the continuing conveyor dependency, recovery after a late
  crate command, command replacement, rejected-input acknowledgement, velocity
  cache invalidation, and distinct preview outcomes using controlled fixtures.
  Requested marker visibility is checked with actual Three.js scene objects.
- Preview simulation stays bounded at 1.2 seconds and reuses a fixed marker buffer.
  It does not mutate the live attempt. No full-solution search runs during play.
- `node scripts/human-solvable.mjs 4-1 5-1 --time` validates changed-room routes.
- All 98 published routes pass `scripts/assists.mjs`; all 147 medals earn and
  persist in `scripts/three-stars.mjs`.
- The full timing audit passes 24,668 normal-control replays with +/-100 ms
  independent input variation, including 240 randomized samples per route.
- Existing discovery, gravity, circuit, challenge, progression, difficulty and
  rendering-cache regressions pass.

These are simulation and scene-state tests. Current browser policy prevents
local-preview access, so this pass does not claim rendered visual verification,
physical touch/controller testing or device FPS measurements.

## Novice observation protocol

Use a fresh save and do not coach. Watch Worlds 1–4 plus the revised Conveyor
lesson. Record where the player hesitates and ask them to explain a failed turn.
Categorize confusion as route choice, laser phase, momentum, pending-command
replacement or input acknowledgement. Compare those observations with local
attempt/death/undo/hint counters. Check whether the player can distinguish force
from continuing motion, intentionally replace a pending direction, recover a late
Lag attempt, and wait safely before starting Conveyor. Reorder a timing room only
if those observations identify a pacing problem after the presentation changes.

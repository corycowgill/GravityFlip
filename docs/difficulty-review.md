# Campaign difficulty review

This pass reviews the 49 existing labs. It changes four rooms, keeps the world
order and unlock rules, and retains earned medals. It adds no new levels.

## Findings and changes

| Lab | Finding | Change |
| --- | --- | --- |
| 1-3 Brakes | Isolated blocks required alignment and midair decisions before the dedicated midair lesson. | A staircase supplies five stable stopping points. The optional shard adds a short branch; every authored turn can start from rest. |
| 1-4 Spike Hop | The first spike lesson needed seven clear inputs or eight with the shard. | A single ceiling crossing teaches the hazard in three inputs. A left-hand shard excursion adds one input. |
| 2-1 First Beam | The first laser offered only one second of darkness per cycle. | Its 3.2-second cycle and 32% duty leave 2.176 seconds of darkness. Later multi-beam lessons keep their tighter rhythm. |
| 8-1 Crate Elevator | A three-input route rolled the crate to its plate and skipped lifting it. | A low wall forces the crate to be lifted before transport. Clear and shard routes remain four and six inputs. |

## Alternatives retained

The short clear probes found quicker answers in Bounce (5-2), Slip (5-3), and
Double Booking (8-7). These are valid discoveries: the first still bounces,
the second depends on ice, and the third still holds both plates, in reversed
delivery order. Double Booking now additionally requires the shielded player
crossing; the reversed delivery order remains valid with that crossing.
Regression checks preserve those answers.

Repeated direction sequences are not automatically repeated puzzles. The
UP / RIGHT / DOWN ceiling route returns in First Beam so the player can apply
familiar movement to a new timing hazard. Similar crate routes introduce
physical braking, a pressure plate, and delayed responses separately.
The early spike room was the more significant pacing problem than those
intentional repetitions.

## Validation and limits

- Replay both saved routes in all 49 rooms, requiring every shard route to meet par.
- Stress-test the changed rooms with the human-solvability auditor: first input
  at least 600 ms, input gaps at least 300 ms, and independent +/-100 ms input
  errors, including relative timing while moving.
- Assert that Brakes permits resting at every turn, Spike Hop still kills a
  direct floor crossing, and the low wall closes the reproduced elevator bypass.
- Probe shorter clear sequences of up to three flips, using an 800 ms first input
  and fixed gaps of 650, 1200, or 2000 ms. This bounded diagnostic is not an
  exhaustive search of all possible timing or a measurement of player difficulty.
- Preserve old medals while invalidating old times and ghosts for revised rooms.

Fresh-player observation is still needed to evaluate comprehension and perceived
difficulty. Flip counts and simulation timings support this review but do not
substitute for that playtesting.

Run `node scripts/difficulty-curve.mjs --probe` to repeat the review probes.
Run it with `--report` for the current route inventory below. Directions are
U (up), R (right), D (down), and L (left); a direction sequence alone omits timing.

The inventory also reflects the later Anchor delivery detour and Shatter
second-hatch refinements. Their mechanism checks are in
`scripts/midgame-design.mjs`.

The Applied Physics refinements replace Break the Seal's long shard return
with a short brake-and-climb detour and add Free Transfer's optional glass vault.
See `scripts/applied-design.mjs` for mechanism checks.

## Route inventory

| Lab | Clear | Shard | Par |
| --- | --- | --- | --- |
| 1-1 | R | U R D | 3 |
| 1-2 | R U | U R D R U | 5 |
| 1-3 | R U R U R | L R U R U R | 6 |
| 1-4 | U R D | L U R D | 4 |
| 1-5 | R U R D R | R U R U D R | 6 |
| 1-6 | R D L | R U D R L | 5 |
| 2-1 | R | U R D | 3 |
| 2-2 | U R D | R U R D | 4 |
| 2-3 | R U L | U R U L | 4 |
| 2-4 | R U L | L D R U L | 5 |
| 2-5 | R D L D R D | R D L D R D R | 7 |
| 2-6 | R U L | R U L D L U R | 7 |
| 3-1 | R U | L U R U | 4 |
| 3-2 | R D L | L U R D L | 5 |
| 3-3 | R U | L U R U | 4 |
| 3-4 | L D R U | L U R D R U | 6 |
| 3-5 | R U R D | R U R U D | 5 |
| 3-6 | U R | R U L U R | 5 |
| 3-7 | R U R | R U L R | 4 |
| 4-1 | U R | U L D R | 4 |
| 4-2 | L D R | L U D R | 4 |
| 4-3 | R U R D | R U R U D | 5 |
| 4-4 | R U | L R U | 3 |
| 4-5 | R U R | R U L R | 4 |
| 5-1 | U D R | U D R | 3 |
| 5-2 | U R D R | U R U D R | 5 |
| 5-3 | U R D | U R L R D | 5 |
| 5-4 | U D L R D | U D L R U D | 6 |
| 6-1 | R D | R D | 2 |
| 6-2 | U R L R D | R L D L R D | 6 |
| 6-3 | R L D R L R D | R L D R L R D | 7 |
| 6-4 | R U R | R U L R | 4 |
| 6-5 | R D U | U D R D U | 5 |
| 6-6 | R D L R D L | R D L R U D L | 7 |
| 6-7 | R L R L D R D | R L R L D R U D | 8 |
| 7-1 | R D R | R D L U D R | 6 |
| 7-2 | R D L | R D U D L | 5 |
| 7-3 | U R | U L R | 3 |
| 7-4 | R D L | R D U R D | 5 |
| 7-5 | U R D R D | U R D R U L R D | 8 |
| 7-6 | R U R U R D | R U R U R U D | 7 |
| 7-7 | R U R U L R | R U R U L U D R | 8 |
| 8-1 | U R D R | U R D U D R | 6 |
| 8-2 | U R D L D R | U R U D L D R | 7 |
| 8-3 | L R | U L R U L D R | 7 |
| 8-4 | R D L R | R U D L R | 5 |
| 8-5 | R U R | R U R | 3 |
| 8-6 | L U R D | L U R U D | 5 |
| 8-7 | R L U R D R | R L U R U D R | 7 |

# Gravity Flip Lab: game designer review

Reviewed build: `672d93a66edbc2663458e0eb29946d55ee1cdb16`.

**Coverage: 49 of 49 rooms cleared across 79 manually chosen simulation attempts;
9 rooms also cleared with their shard within par.** This was state-assisted
simulation play, not rendered browser play or a fresh human usability test.

The game has a strong core: the same four directional choices operate both your
body and the machinery, which makes a small action vocabulary support substantial
puzzle variety. Its best rooms let an object change roles or let a harder route
change the escape. The next priority should be helping players understand the
consequences of a choice before adding more rooms or mechanics.

## How this review was performed

An AI agent acting as a game designer chose direction inputs, waits and retries
against the current `Game.flip()` and `Game.update()` simulation. Each attempt
started from a fresh room load. The agent inspected tile layouts, exact positions,
velocities, object states and laser states. Some actions waited for the simulation
to settle; others used manually selected durations for midair turns or delayed
objects. This extra state access is an advantage unavailable to ordinary players.

No saved solution schedules, solver or automated route search supplied these
attempts. The reviewer inherited earlier project discussion, so this was not a
blind first encounter. The nine shard-within-par results are simulation outcomes,
not a complete test of the 147-star campaign or its save UI.

A public playable URL was not available during this review, and browser access to
the local preview was blocked. Consequently, this report makes no claims about
current rendered readability, bloom, frame rate, sound, touch ergonomics,
controller feel or actual human reaction times. Simulation seconds below measure
world behavior; they do not measure how long a person takes to solve a room.

## What to preserve

- **Safe geometric stops.** Brakes (1-3) makes the destination of each fall legible
  through its staircase. It establishes a reliable planning rhythm without text.
- **Optional objectives that change the route.** Block the Beam (3-5), Crate
  Elevator (8-1), Delayed Relay (8-4), and Momentum Shortcut (8-5) all produced
  shard-within-par clears in this review. The hatch, upper powered gate, field drop
  and spring shortcut add consequences beyond collecting an object and returning.
- **Objects with successive jobs.** Return Ticket (6-6), Step by Step (6-7), One
  Crate, Two Jobs (7-7) and Double Booking (8-7) make the machinery part of the
  player's journey. These are strong patterns for future revisions.
- **Recoverable answers.** A low spring approach in Bank Shot (7-4) did not force
  a reset: an extra climb produced a five-flip clear. Preserve such recovery paths
  even when a more efficient route exists.
- **Requested assistance.** Keep HINT opt-in. Keep undo and the frozen failure
  state. These support experimentation without turning the room into an automatic
  walkthrough. The existing distinction between selected gravity and field force
  is also useful; the remaining gap is explaining velocity.

## Recommended improvements, in order

### 1. Give the first conveyor room a stationary reading position

**Priority: high. Room: 5-1 Conveyor.**

Before any flip, the player was already at approximately column 6.85 at simulation
`t=0.600`. Doing nothing reached the floor spikes at `t=2.133`, with zero flips.
The shard was collected along the way. The simulation review stopped at this first
death; source inspection separately confirms that deaths before the first flip
can restart automatically. A player studying this new mechanic can therefore get
repeated attempts before making a deliberate choice.

The successful clear required waiting for the conveyor to move the player beyond
the ceiling spikes before climbing, then waiting again before descending. That
is a good later timing challenge. Introducing it from a moving spawn combines
reading the new surface, reading the hazards and executing a deadline immediately.

**Change:** start on a small stone shelf feeding the belt, or hold this room's
belt motion until the first deliberate movement. Preserve the timed ceiling/floor
crossing after commitment. Do not restore an automatic hint banner.

**Acceptance:** a new player can inspect the room for ten seconds without moving
or dying. Once committed, the existing conveyor challenge remains necessary. The
change must not create a direct floor route past the spikes.

### 2. Make momentum as understandable as gravity direction

**Priority: high. Rooms: 1-6 Mid-Air, 2-6 Wrong Turn, 6-5 Between the Teeth.**

The main force can change immediately while velocity keeps carrying the player
in the previous direction. This is the source of the game's interesting arcs,
but it also explains failures that a gravity label alone cannot explain.

In Wrong Turn, after a 0.75-second opening rightward fall, changing upward for
0.65 seconds and then left hit the ceiling spikes about 33 ms after the left
input. Shortening that upward segment to 0.45 seconds cleared the room. The
successful turn began with approximately 738 px/s rightward and 800 px/s upward
velocity: selecting LEFT was clearly not the same as immediately traveling left.
These are two selected examples, not a measured timing window.

**Change:** give the existing player trail a readable directional tail or another
subtle velocity cue distinct from the selected-gravity arrow. Improve the safe
Mid-Air lesson so players can experiment with retained momentum and braking
before encountering a lethal ceiling. Convey physical motion, not the correct
solution direction.

**Acceptance:** in observed novice play, players can describe both "gravity is
left" and "I am still moving up" before reaching Wrong Turn. The motion cue must
remain distinguishable from purple field-force indicators without adding another
persistent paragraph or increasing glow.

### 3. Teach the delayed-object clock before punishing the early waiting habit

**Priority: high. Rooms: 4-1 Lag, 4-4 Stagger, 4-5 Last Word.**

Early rooms reward waiting for a solid landing and then planning the next move.
Desync changes that rule: the player may need to act while the crate's previous
command is still pending.

In Lag, waiting for all motion to settle after UP left the subsequent rightward
attempt at a closed gate. Choosing RIGHT after 0.4 seconds instead cleared. In
Stagger, allowing the first command to finish before climbing killed the player;
climbing 0.65 seconds after the right input cleared while the crate was still
shielding the crossing. Last Word additionally needs the player to understand
that the newest command can replace a pending direction.

The existing object timer already communicates a delayed response. Adding another
timer would not solve the teaching problem.

**Change:** use the first desync room to demonstrate the two clocks from a
harmless place: one player move completes, the object still has a pending move,
and a second input visibly replaces it. Reuse its current floor space or an
optional reversible side action. Keep explicit directions in requested hints.
Show a brief change in the existing pending-direction symbol when a command is
replaced, rather than silently swapping only its arrow.

**Acceptance:** a novice can intentionally replace one pending command and explain
what will happen before trying Stagger. A slow first experiment must be recoverable
without needing the exact full solution.

### 4. Explain what an optional trajectory preview stops at

**Priority: medium. Rooms: 5-2 Bounce, 7-4 Bank Shot, 8-5 Momentum Shortcut.**

Several spring approaches left the player alive against a wall or below an upper
passage. In Bank Shot, the distinction was whether the approach had enough useful
vertical motion to continue the ascent. In Bounce, reaching the shard still left
an additional descent-and-turn decision before the exit. These are interesting
physical states, but a stalled attempt can mean either a wrong route or a timing
problem.

The existing preview already stops at first land/bounce/glass contact or its
simulation horizon. An endpoint ring therefore does not necessarily mean "this
is where the whole maneuver ends." It should not be replaced with a full solution.

**Change:** when the player explicitly requests a preview, distinguish ordinary
landing, bounce continuation, breakable impact and preview-horizon cutoff with
small endpoint symbols. If a glass impact lacks the speed to break, communicate
that impact outcome. Retain the current red danger cue.

**Acceptance:** a preview reaching a spring cannot look identical to a final safe
landing. A weak glass impact and a successful break are distinguishable. No
trajectory appears without the player's preview input, and the extra simulation
must stay within the current performance budget.

### 5. Make accepted input and machinery waiting easier to distinguish

**Priority: medium. Rooms: 8-3 Wrong-Way Delivery, 8-6 Take My Place.**

These rooms have states where a valid selected direction does not immediately
produce visible displacement. In Wrong-Way Delivery, the player stopped against
the gate after two flips; waiting another half-second completed the clear as the
circuit opened. In Take My Place, an early LEFT selection initially left the
player on the plate, then the same selection later carried the handoff through
without another LEFT input.

This is not evidence of dropped input. It is evidence that "my command was
accepted, but the room is still resolving it" needs a clear presentation. Existing
OPENING/CLOSING text and the gravity readout help; test whether players notice
them during the relevant handoff.

**Change:** give the selected-direction readout a small one-shot acknowledgement
when a command is accepted. Let the existing circuit transition cue remain
legible while the player is against a moving gate. Keep this separate from hints:
it confirms what the player did rather than tells them what to do next.

**Acceptance:** during a handoff, observed players can distinguish "waiting for
the gate" from "the key did not register" without mashing more directions. A
same-direction no-op must not play the same acknowledgement as an accepted flip.

### 6. Tune campaign pacing using observed confusion, not solution length

**Priority: medium, after the above.**

World 2 puts several laser corridors and a lethal midair maze in sequence. All
were cleared in this review, but the same directional plan repeatedly needed a
different waiting decision. That is rhythm mastery, while the object rooms and
later multi-role crates ask a different kind of reasoning.

Conversely, Wrong-Way Delivery (8-3) cleared with two flips after allowing its
machinery to resolve. That brevity is not automatically a defect: it can function
as a respite and a short reversal-of-expectation puzzle between denser rooms.
Do not pad it with extra turns just to equalize flip counts.

**Change:** run a small observed novice test of Worlds 1–4 before reordering the
campaign. Record whether each hesitation is route reasoning, hazard-phase reading,
momentum misunderstanding or input uncertainty. Use the existing playtest counters
alongside observation; counters alone cannot explain confusion. If World 2 becomes
a retry wall, move one current timing room into an optional position or bring a
short reasoning breather forward rather than adding more hazards.

**Acceptance:** campaign changes have a specific observed problem they address.
Retain at least one short success after a demanding timed room, and ensure
progression never requires a perfect-star run.

## Suggested next development pass

Implement the stationary Conveyor spawn and one velocity/preview clarity change
first. Use Lag as the small teaching revision. Then observe several new players
without coaching. Ask them to explain what happened after a failed turn, rather
than asking whether the room was "hard." That will distinguish useful challenge
from a presentation problem.

Preserve the upper escapes and multi-job crate puzzles. Those are already stronger
than the next batch of new mechanics would be.

## Coverage appendix

Each row below had at least one manually chosen attempt. An attempt can end at a
clear, a death, or an alive state after the chosen input sequence stops. Counts
include passive waiting experiments; 37 inspection-only loads with no chosen
actions are excluded. They are not estimates of human attempts.
"Shard + par" means at least one clean simulated clear had both; other rooms were
not exhaustively tested for mastery. The best clear column reports accepted flip
count, not optimality.

| Room | Attempts | Best clear flips | Shard + par |
| --- | ---: | ---: | --- |
| 1-1 Hello | 1 | 1 | Not established |
| 1-2 Up Is Down | 1 | 2 | Not established |
| 1-3 Brakes | 1 | 5 | Not established |
| 1-4 Spike Hop | 1 | 3 | Not established |
| 1-5 Look First | 1 | 5 | Not established |
| 1-6 Mid-Air | 1 | 3 | Not established |
| 2-1 First Beam | 2 | 1 | Not established |
| 2-2 Safe Harbour | 2 | 4 | Yes |
| 2-3 Cross Fire | 2 | 3 | Not established |
| 2-4 Sprint | 5 | 3 | Not established |
| 2-5 Gauntlet | 3 | 6 | Not established |
| 2-6 Wrong Turn | 2 | 3 | Not established |
| 3-1 Lean On It | 1 | 2 | Not established |
| 3-2 Step Up | 1 | 3 | Not established |
| 3-3 Plate & Door | 1 | 2 | Not established |
| 3-4 Shield | 1 | 4 | Not established |
| 3-5 Block the Beam | 1 | 4 | Yes |
| 3-6 Heavy Lifting | 1 | 2 | Not established |
| 3-7 Two Plates | 1 | 3 | Not established |
| 4-1 Lag | 2 | 2 | Not established |
| 4-2 Catch | 1 | 3 | Not established |
| 4-3 Anchor | 1 | 4 | Not established |
| 4-4 Stagger | 2 | 2 | Not established |
| 4-5 Last Word | 3 | 3 | Not established |
| 5-1 Conveyor | 4 | 3 | Not established |
| 5-2 Bounce | 4 | 5 | Yes |
| 5-3 Slip | 1 | 2 | Not established |
| 5-4 Shatter | 1 | 5 | Not established |
| 6-1 Updraft | 1 | 2 | Yes |
| 6-2 Lift Shafts | 1 | 6 | Yes |
| 6-3 Systems Check | 2 | 7 | Yes |
| 6-4 Local Anchor | 1 | 3 | Not established |
| 6-5 Between the Teeth | 1 | 3 | Not established |
| 6-6 Return Ticket | 1 | 6 | Not established |
| 6-7 Step by Step | 1 | 7 | Not established |
| 7-1 Break the Seal | 1 | 3 | Not established |
| 7-2 Free Transfer | 1 | 3 | Not established |
| 7-3 Last Call | 2 | 2 | Not established |
| 7-4 Bank Shot | 6 | 5 | Not established |
| 7-5 Special Delivery | 1 | 5 | Not established |
| 7-6 Final Assembly | 1 | 6 | Not established |
| 7-7 One Crate, Two Jobs | 1 | 6 | Not established |
| 8-1 Crate Elevator | 1 | 5 | Yes |
| 8-2 Bridge Loan | 1 | 6 | Not established |
| 8-3 Wrong-Way Delivery | 2 | 2 | Not established |
| 8-4 Delayed Relay | 1 | 5 | Yes |
| 8-5 Momentum Shortcut | 1 | 3 | Yes |
| 8-6 Take My Place | 3 | 4 | Not established |
| 8-7 Double Booking | 1 | 6 | Not established |

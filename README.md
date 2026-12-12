# Gravity Flip Lab

A one-input puzzle platformer: you never walk or jump, you only choose which
way is *down*. Rendered in 3D with three.js; every model is built in Blender.

## Run

It is a static site with no build step. Serve the folder and open it:

```sh
python3 -m http.server 8000     # then http://localhost:8000
```

Controls: arrow keys / WASD or swipe to flip gravity, hold Space (or hold a
tap) for slow motion, `R` to restart, `Esc` to pause, `` ` `` for the
performance overlay.

### The turning room

When you flip gravity the room turns, so the wall you chose swings round to
the bottom of the screen and you always fall *down*. Presses are read from
what you see: swipe or press towards the wall you want as your floor. Left and
right turn the room a quarter of the way round, up flips it over, and a press
towards the floor does nothing.

- The lab behind the room stays put, so what you see is the room swinging
  round rather than the whole screen spinning.
- A room is rarely square, so the camera moves to fit it each way up. On a
  wide screen a wide room is smaller while it is on its side; on a phone held
  upright it is bigger.
- The walls keep their names: RIGHT is always the wall that started on the
  right. While the room is turned those names are shown on the walls, so the
  HUD's gravity readout and the hints still say which wall they mean.
- **Settings → Turning room** switches it off. The view then stays fixed and
  presses mean map directions, as before.

The simulation never sees any of this: it still works in room directions, and
`js/orientation.js` translates presses on the way in. `node
scripts/turning-room.mjs` checks the direction tables and that every recorded
route plays out identically when entered relative to the screen.

Preview a fall with Shift + direction, then release the direction to commit.
On touch, drag to preview and release to flip. Z / Backspace, gamepad X, or
UNDO restores the state before a flip. An attempt using undo is marked practice
and can earn clear/shard stars. Restart for the par star and personal bests.

After a failed flip, the room freezes with a cause label and a marker at the
failure location. Undo stays available until you choose it or retry. Tap RETRY,
press R / Enter, or use gamepad A for a fresh attempt. A death before the first
flip still retries automatically. Plate connections briefly trace when their state
changes, then fade. Door-frame brackets and one slot per plate show partial
and complete circuits. Pressed plates have check marks: amber while waiting
for other plates, teal when all are held. The HUD reports plates remaining
and distinguishes opening, open and closing gates. Circuit changes use no
particle bursts or camera shake. Delayed objects show a timer
and their pending direction, and gravity fields have fixed direction markers.

H or HINT opens progressive clues with the game paused. Hints are entirely
opt-in: rooms show no automatic hint banners or suggested-turn arrows. The
HUD HINT button stays available after a failed attempt as well as during play. The pause menu also
toggles the optional ghost of your fewest-flips successful run. Older saves
keep their progress and begin recording replays on their next clean clear.
Revised rooms keep earned medals and start new time/replay records. An older
room replay stays hidden until a new clean clear records the current revision.

Startup plays the shared Hallucinated Games studio animation while assets load.
Click/tap, Enter, Space or Escape skips it. Reduced motion shows a static logo.
Use `?nointro` to bypass it.

## Goals

Forty-nine levels in eight worlds. Each level awards up to three stars:

- **Clear** it: reach the exit.
- **Shard**: grab the gold crystal on the way. Most ask for an extra detour;
  some reward finding a more efficient route.
- **Par**: collect the shard and reach the exit within the flip target, without
  undo. Every level has a verified three-star route in a single clean attempt.

Clear and shard progress can still be earned on separate attempts. A fresh
three-star run collects the shard, meets par, and reaches the exit together.
Previously earned medals remain saved. Ghosts prefer a complete shard route,
then the fewest flips and fastest time.

The first two labs introduce the controls in order. Later labs open in groups
of up to three. Clear two in a group to open the next group. A final group
containing one lab needs that clear. Unfinished and previously cleared labs
stay available for revisits. Supplemental labs preserve the original group's
clear threshold, so an update does not relock later worlds.

Clearing every lab in a world earns a WORLD COMPLETE summary after the normal
star results. It shows that world's lab and star totals and previews the next
world's mechanic. Filling in a previously skipped lab can earn the summary;
replaying an already cleared lab does not repeat it. The last world recognises
campaign completion and a perfect 147-star save separately.

Lab 7-6, Final Assembly, combines a glass-breaking ascent with the anchored
crate's plate and laser-shield roles. The optional shard sits behind a second
glass hatch. Both routes have verified timing windows of at least 600 ms.

Lab 2-6, Wrong Turn, adds a maze with spiked dead ends and two midair
turns that clear the wall and ceiling spikes. Lab 6-5, Between the Teeth, puts
up/down fields between spiked ceiling and floor. Select your next gravity while inside a
field, then use the neutral gap to correct your arc. Both labs have verified
clear and three-star routes, with independent input jitter of +/-100 ms.

Lab 7-7, One Crate, Two Jobs, makes the same crate shield a laser crossing
and then return to an anchored pressure plate. The upper shard pocket adds an
optional excursion after the crate finishes its second job.

Lab 6-6, Return Ticket, changes the room halfway through the trip. Shattering
the shield's glass support drops the crate onto a plate, exposes the upper
laser passage, and opens the lower return gates. A downward field guides the
return descent. The optional shard is above the far-side pocket.

Lab 6-7, Step by Step, cascades one crate down four staggered shelves.
Alternate horizontal gravity after each landing to reach the pressure plate.
The player now descends beside the crate. The final handoff powers the exit
while the player climbs the far shaft for the optional shard.

World 8, Challenge Labs, adds seven combinations: Crate Elevator, Bridge Loan,
Wrong-Way Delivery, Delayed Relay, Momentum Shortcut, Take My Place and Double
Booking. The shortcut has a
three-flip spring/glass route and a five-flip outer route. Every new lab has
three progressive hints and verified clear and three-star routes.

The revised elevator starts at rest, catches its crate against a docking wall,
and separates the optional shard climb from the clear route. Its dock also
powers an upper exit, so the shard route can leave directly without descending. Wrong-Way
Delivery opens both the shard gate and exit after the crate arrives. Delayed
Relay places its shard in an upper passage on the far side of the first gate;
a downward field breaks a glass floor into the second chamber. Revisions preserve
earned medals while ignoring outdated best times and ghost routes.

Take My Place starts with the player holding the release circuit: wait for
the crate to pass the gate, step aside, and let the returning crate hold the
plate during the escape. Double Booking requires two simultaneous deliveries and a physical player
crossing: the first crate shields the beam while both weights hold the exit
circuit. Its upper shard detour starts from the sheltered crossing stop.

PLAYTEST STATS in the pause screen shows per-room attempts, manual restarts,
deaths and their tile locations, undo/hint use, clears, and active play time.
These counters are saved locally per room revision. Menu previews, trajectory
predictions, and solver runs do not contribute.

## Layout

| Path | What it is |
| --- | --- |
| `js/game.js`, `js/player.js`, `js/level.js`, `js/levels.js` | Deterministic 120 Hz simulation. No rendering code; it reports what happened through an event queue (`game.fx`). |
| `js/render/` | three.js renderer: level builder, post-processing (bloom, shock ripples, chromatic aberration, grain), particles, debris, trails. |
| `js/ui.js`, `js/ui/kit.js` | The whole interface, drawn in WebGL: 3D title, menus, level select, pause, settings, win screen and HUD. No DOM overlays. |
| `js/orientation.js` | The turning room: which way the camera rolls for each floor, and the translation between screen-relative presses and room directions. |
| `js/audio.js` | Sound: the soundtrack player (crossfades, pause / slow-motion / death treatments) and every sound effect, synthesized at run time. |
| `assets/music/` | The soundtrack: eight seamless loops and `tracks.json`, which says where each one loops. |
| `assets/models/lab.glb` | All 3D art, exported from Blender. |
| `assets/ui/` | Font atlas and glyph outlines for the interface, built by `tools/fonts/build_font.py`. |
| `tools/blender/build_assets.py` | The Blender script that models, bakes and exports `lab.glb`. |
| `tools/music/` | How the soundtrack was made: the brief, the generator, the loop cutter and the mastering step. |
| `scripts/human-solvable.mjs` | Audit proving every level, and every shard, can be reached with human timing. |
| `scripts/shard-map.mjs`, `scripts/trace.mjs` | Level-design helpers: flips needed to reach each cell, and a step-by-step trace of an input sequence. |
| `vendor/three/` | three.js r187 (MIT), vendored so the game runs offline. |

## Rendering performance

HDR rendering starts within a 1.6-million-pixel desktop budget or a
700,000-pixel mobile budget. Sustained slow frames lower resolution, and ten
seconds of stable fast frames allow gradual recovery. Shadow maps and desktop
multisampling use smaller buffers. Conveyor surfaces share instanced batches,
static scenery has culling bounds, and inactive effects skip drawing. Preview
and machinery overlays reuse their geometry and temporary data.

The backtick overlay reports frame rate, complete-frame draw calls, triangles,
and the current resolution scale. Compare the same room and viewport when
profiling. Actual frame rates depend on the browser, GPU, and device.

## Rebuilding the art

```sh
blender -b -P tools/blender/build_assets.py                 # full quality
blender -b -P tools/blender/build_assets.py -- --fast       # quick, low-res bakes
blender -b -P tools/blender/build_assets.py -- --preview preview.png
```

Tested with Blender 4.5. The script is fully procedural: it has no input files.

## Interface

The page is a single `<canvas>`. Menus, level select, the win screen and the HUD
are three.js objects in their own scene, rendered into the same HDR buffer as
the game so they share its bloom and screen effects:

- text is drawn from a signed-distance-field atlas, so it stays sharp at any size,
- panels, buttons and icons are single quads whose shapes are computed in the
  fragment shader,
- the title, "CLEARED" and the win-screen stars are extruded 3D meshes built
  from the font's outlines.

Mouse, touch, keyboard (arrows / Enter / Escape) and gamepad all drive it.
Pausing (the HUD button, `Esc`, Start on a gamepad, or the window losing
focus) freezes the simulation behind a pause screen; Settings holds the music
and effects levels, which are saved with your progress. RESET PROGRESS opens
an in-game confirmation. Confirming clears completed labs, stars, best times,
replays and playtest stats for this device, then returns to the main menu.
Sound, vibration and ghost preferences are kept. Cancel or Escape keeps progress.

To rebuild the font assets (Orbitron and Oxanium, both under the SIL Open Font
License; see `tools/fonts/`):

```sh
pip install pillow numpy scipy fonttools
python3 tools/fonts/build_font.py
```

## Sound

### Soundtrack

One piece for the menus and one per world. Each is a loop of about a minute
that repeats without a gap or a skipped beat.

| Plays in | Title | Tempo | Loop |
| --- | --- | --- | --- |
| Menus | Zero Point | 95 bpm | 24 bars, 60.6 s |
| World 1 · Basics | First Principles | 100 bpm | 24 bars, 57.6 s |
| World 2 · Timing | Clockwork | 135 bpm | 32 bars, 56.9 s |
| World 3 · Objects | Heavy Lifting | 105 bpm | 28 bars, 64.0 s |
| World 4 · Desync | Out of Phase | 105 bpm | 32 bars, 73.1 s |
| World 5 · Chaos | Critical Mass | 130 bpm | 32 bars, 59.1 s |
| World 6 · Fields | Weightless | 95 bpm | 28 bars, 70.7 s |
| World 7 · Applied Physics | Grand Unified | 105 bpm | 28 bars, 64.0 s |

The music follows the game. Pieces crossfade when you enter a world or return
to the menu; behind the pause screen the music is muffled; slow motion and
death drop its pitch; it ducks under the win jingle. Only the menu piece and
the current world's piece are held decoded in memory, and the next world's
file is fetched ahead of time so the change is immediate.

Sound effects are not samples: `js/audio.js` builds each one from oscillators,
FM bells and filtered noise, with a short room reverb. Pitched effects (the
note under each flip, pickups, the win arpeggio) are tuned to the key of
whichever piece is playing.

### How the soundtrack was made

The music was generated for this game with
[ACE-Step 1.5](https://huggingface.co/ACE-Music/acestep-v15-xl-turbo) (the XL
turbo checkpoint), an open music model released under the MIT licence, run
through a Hugging Face Space that hosts it.
`tools/music/brief.json` holds the text each piece was generated from.

```sh
pip install gradio_client numpy scipy librosa soundfile matplotlib
export HF_TOKEN=...                                              # a Hugging Face read token
python3 tools/music/generate.py tools/music/brief.json raw       # one 104 s take per piece
for f in raw/*.wav; do python3 tools/music/mkloop.py "$f" "loops/$(basename "$f" .wav)" > "loops/$(basename "$f" .wav).json"; done
python3 tools/music/master.py tools/music/brief.json loops assets/music
```

- **Choosing takes.** Three takes of each piece were generated and measured
  with `tools/music/analyze.py`: loudness and level over time, steadiness of
  the pulse, key, spectral balance, an AudioSet tagger to confirm there is no
  voice in an instrumental, and a spectrogram. The take kept for each piece is
  the one recorded as `seed` in the brief.
- **Looping.** `mkloop.py` finds the take's exact tempo, then looks for two bar
  lines a whole number of four-bar phrases apart where the music either side
  matches, crossfades one into the other, and checks that the join is no more
  of an event than the loop's other bar lines.
- **Mastering.** `master.py` brings every loop to the same loudness (-16 LUFS,
  plain gain, no limiter) and encodes it to MP3 with a copy of the loop's tail
  in front and its head behind. The game loops between the two marked points,
  so playback is seamless whatever delay a browser's MP3 decoder adds. Each
  file is decoded again and its join checked.

A seed is not guaranteed to give the same audio if the Space or its hardware
changes, so the finished loops are committed rather than rebuilt.

## Level fairness audit

```sh
node scripts/human-solvable.mjs            # all levels
node scripts/human-solvable.mjs 2-2 6-3    # some levels
node scripts/human-solvable.mjs --write    # also save plans to scripts/solutions.json
```

For every level the audit searches the real simulation twice: once for a route
to the exit and once for a route that also collects the shard. A route is only
accepted if a person could perform it:

- the first input comes at least 600 ms after the level appears,
- inputs are at least 300 ms apart,
- the route still works when every input is independently up to 100 ms early
  or late, so no input needs better than a 200 ms window,
- an input pressed while the cube is still moving (a mid-air flip, a jump off
  a bounce pad) is timed from the previous input, the way a player times it,
  with at most two by default. Rooms with an explicit expanded timing budget
  also validate their authored routes with the same timing variation.

It also fails a level whose par is tighter than its verified human-performable
shard route, and exits non-zero on any failure, so it
can gate level changes.

Design helpers:

```sh
node scripts/trace.mjs 3-4 left down:600 right   # what does this input sequence do?
node scripts/shard-map.mjs 3-4                   # flips needed to reach each open cell
```

Assist regression checks run with `node scripts/assists.mjs`.

Three-star save verification runs with `node scripts/three-stars.mjs`.

Design/progression and playtest counter checks run with `node scripts/design-regressions.mjs`.

Challenge Labs mechanism checks run with `node scripts/challenge-labs.mjs`.

Plate handoff and paired-delivery checks run with `node scripts/shared-duty.mjs`.

Campaign pacing and bounded shortcut checks run with `node scripts/difficulty-curve.mjs --probe`.
See [the campaign review](docs/difficulty-review.md) for findings, retained alternate
solutions, the route inventory and limits of the audit.

Circuit presentation state and reset checks run with `node scripts/circuit-feedback.mjs`.

The revised Anchor (4-3) places its optional shard beyond the delivery gate,
with a safe stop before choosing an ascent or the exit descent. Shatter (5-4)
adds a separate glass hatch on the shard route; the clear route bypasses it.
Both preserve old medals and use revised times and ghosts. Checks run with
`node scripts/midgame-design.mjs`.

Applied Physics refinements: Break the Seal (7-1) replaces the long shard
backtrack with a short return to a stable brake and side-chamber climb. Free
Transfer (7-2) adds an optional glass vault above the field/ice transfer. Its
clear route avoids the hatch. Checks run with `node scripts/applied-design.mjs`.

To stress-test every published clear and shard route through the normal controls,
run `node scripts/human-route-audit.mjs --json /tmp/results.json`. This uses
240 randomized timing variations per route plus nominal and boundary cases.
See [the full human-timing audit](docs/human-completion-audit.md) for per-level
results and limits of automated completion testing.

Interactive level updates connect Step by Step's player and crate descent,
make Double Booking's shielded crossing part of the escape, and let Bank Shot's
shard vault open a faster glass-floor return. World 6 and World 8 finales now
require the player to participate in the machinery. Run
`node scripts/interactive-design.mjs`; see [design notes](docs/interactive-levels.md).

Rendering now resizes buffers only when needed, reuses unchanged guidance
geometry, caches circuit labels, and runs bloom at reduced resolution while
keeping scene/HUD resolution intact. See [performance measurements](docs/render-performance.md)
and run `node scripts/render-performance.mjs` for cache regression checks.

The transform follow-up skips local-pointer work for cold buttons, reuses screen
lists, and retains baked asset-part matrices while animating their parent groups.
[Measured operation counts](docs/transform-performance-results.json) are included
with the performance notes; they are not physical-device FPS claims.

Gravity is now the primary HUD readout; elapsed time appears below it. A
world-aligned arrow beside the player shows the current force. Tutorial wall
marks identify the selected floor, and local fields use a separate FIELD
direction label and purple arrow. The first room starts on an elevated ledge
so choosing RIGHT visibly produces a sideways fall. Checks run with
`node scripts/gravity-clarity.mjs`.

Level select now explains the missing objective and offers FIND A STAR, which
returns to an available cleared lab with missing medals before suggesting a
new lab. After all labs are cleared, the main button becomes HUNT STARS until
all medals are earned. Win results explain the next clean-run objective and
confirm that earned stars remain saved. Checks: `node scripts/objectives.mjs`.

The discovery pass revises Safe Harbour (2-2), Block the Beam (3-5), Crate
Elevator (8-1) and Delayed Relay (8-4), and moves Wrong Turn (2-6) and Bridge
Loan (8-2) guidance entirely into requested hints. The shield room now offers
a glass ascent to an upper exit. See [the discovery pass](docs/discovery-pass.md)
and run `node scripts/discovery-design.mjs` (Node 22.15+).

Designer-review follow-through: Conveyor (5-1) now starts on a stationary stone
pad, with its crystal on the ceiling-belt route. Lag (4-1) has a confined crate
track so DOWN can recover a late experiment. An amber motion tail distinguishes
velocity from the selected force, accepted flips briefly confirm GRAVITY SET,
and replacing a pending crate command gets a short second outline. Requested
previews distinguish landings, continuing bounces, glass breaks, weak glass
impacts and the preview horizon, with endpoint symbols and a temporary status
label. Hints remain opt-in. Run `node scripts/feedback-review.mjs`; see
[the implementation notes](docs/designer-follow-through.md).

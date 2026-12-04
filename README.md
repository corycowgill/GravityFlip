# Gravity Flip Lab

A one-input puzzle platformer: you never walk or jump, you only choose which
way is *down*. Rendered in 3D with three.js; every model is built in Blender.

## Run

It is a static site with no build step. Serve the folder and open it:

```sh
python3 -m http.server 8000     # then http://localhost:8000
```

Controls: arrow keys / WASD or swipe to flip gravity, `R` to restart,
`` ` `` for the performance overlay.

## Goals

Thirty-five levels in seven worlds. Each level awards up to three stars:

- **Clear** it: reach the exit.
- **Shard**: grab the gold crystal on the way. It always sits off the obvious
  route, so it asks for a second, longer plan.
- **Par**: finish in no more flips than the level's par. Par is the shortest
  route a person can reliably perform, so it is a tight target, not a gift.

The shard and par stars do not have to be earned in the same run.

## Layout

| Path | What it is |
| --- | --- |
| `js/game.js`, `js/player.js`, `js/level.js`, `js/levels.js` | Deterministic 120 Hz simulation. No rendering code; it reports what happened through an event queue (`game.fx`). |
| `js/render/` | three.js renderer: level builder, post-processing (bloom, shock ripples, chromatic aberration, grain), particles, debris, trails. |
| `js/ui.js`, `js/ui/kit.js` | The whole interface, drawn in WebGL: 3D title, menus, level select, win screen and HUD. No DOM overlays. |
| `assets/models/lab.glb` | All 3D art, exported from Blender. |
| `assets/ui/` | Font atlas and glyph outlines for the interface, built by `tools/fonts/build_font.py`. |
| `tools/blender/build_assets.py` | The Blender script that models, bakes and exports `lab.glb`. |
| `scripts/human-solvable.mjs` | Audit proving every level, and every shard, can be reached with human timing. |
| `scripts/shard-map.mjs`, `scripts/trace.mjs` | Level-design helpers: flips needed to reach each cell, and a step-by-step trace of an input sequence. |
| `vendor/three/` | three.js r187 (MIT), vendored so the game runs offline. |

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

To rebuild the font assets (Orbitron and Oxanium, both under the SIL Open Font
License; see `tools/fonts/`):

```sh
pip install pillow numpy scipy fonttools
python3 tools/fonts/build_font.py
```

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
  and only a couple of those are allowed per route.

It also fails a level whose par is tighter than the shortest human-performable
route (and notes one that is looser), and exits non-zero on any failure, so it
can gate level changes.

Design helpers:

```sh
node scripts/trace.mjs 3-4 left down:600 right   # what does this input sequence do?
node scripts/shard-map.mjs 3-4                   # flips needed to reach each open cell
```

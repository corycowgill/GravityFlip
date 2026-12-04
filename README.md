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

## Layout

| Path | What it is |
| --- | --- |
| `js/game.js`, `js/player.js`, `js/level.js`, `js/levels.js` | Deterministic 120 Hz simulation. No rendering code; it reports what happened through an event queue (`game.fx`). |
| `js/render/` | three.js renderer: level builder, post-processing (bloom, shock ripples, chromatic aberration, grain), particles, debris, trails. |
| `assets/models/lab.glb` | All 3D art, exported from Blender. |
| `tools/blender/build_assets.py` | The Blender script that models, bakes and exports `lab.glb`. |
| `scripts/human-solvable.mjs` | Audit proving every level can be beaten with human timing. |
| `vendor/three/` | three.js r187 (MIT), vendored so the game runs offline. |

## Rebuilding the art

```sh
blender -b -P tools/blender/build_assets.py                 # full quality
blender -b -P tools/blender/build_assets.py -- --fast       # quick, low-res bakes
blender -b -P tools/blender/build_assets.py -- --preview preview.png
```

Tested with Blender 4.5. The script is fully procedural: it has no input files.

## Level fairness audit

```sh
node scripts/human-solvable.mjs            # all levels
node scripts/human-solvable.mjs 2-2 6-3    # some levels
node scripts/human-solvable.mjs --write    # also save plans to scripts/solutions.json
```

The audit searches the real simulation for a winning sequence of flips and
only accepts it if a person could perform it:

- the first input comes at least 600 ms after the level appears,
- inputs are at least 300 ms apart,
- the plan still wins when every input is independently up to 100 ms early or
  late (so no input needs better than a 200 ms window).

It exits non-zero if any level fails, so it can gate level changes.
`node scripts/trace.mjs <level> <dir[:waitMs]> ...` prints what a given input
sequence does, which helps when designing levels.

# Rendering workload improvements

The scene and HUD stay at their existing adaptive resolution. Only bloom's
intermediate buffers use 75% input dimensions; its built-in mip chain then
blurs at lower resolution. Lighting, physics and level layouts are unchanged.

| Measurement | Before | After |
| --- | ---: | ---: |
| Guidance geometry uploads across 240 unchanged frames | 240 | 0 |
| Composer resize calls across 10 identical resize requests | 20 | 0 |
| Bloom intermediate pixels at 1000 x 650 | 596,010 | 335,522 |
| Bloom intermediate pixels at 390 x 844 | 301,966 | 171,169 |
| Main/HUD target dimensions at 1000 x 650 | 1000 x 650 | 1000 x 650 |
| Main/HUD target dimensions at 390 x 844 | 390 x 844 | 390 x 844 |
| Draw calls in the comparison scene | 149 | 149 |

The bloom targets contain about 43–44% fewer pixels. This reduces intermediate
render-target storage and the number of pixels processed by the blur passes;
it does not mean the whole frame or GPU time is 44% cheaper.

## Other changes

- Canvas and composer targets resize only when their dimensions or pixel ratio
  change. The composer operates at physical pixel dimensions with pixel ratio 1,
  avoiding duplicate pass-resize cascades. Camera and HUD layout still update
  when a new room changes framing.
- Guidance reuses geometry until plate identities, circuit state, cue pulses,
  object positions, delayed-flip timers, laser state, death state or the room
  change. The trajectory preview and ghost update independently of this cache.
- Stable circuit states reuse their state object and label instead of rebuilding
  both each frame. Circuit transitions still trigger their fading connection cue.

## Measurement limits

The before/after comparison used headless Chromium with software rendering,
DPR 1, and the same resting Double Booking scene at desktop and phone sizes.
Each CPU sample ran 240 presentation updates with drawing disabled. Samples were
noisy and did not establish a CPU-frame-time gain. Actual FPS and GPU timing on
a phone or desktop GPU remain unmeasured. We make no percentage FPS claim.

See [raw measurements](render-performance-results.json). Baseline game revision:
`56bd60cfec511ff6eca1a763b4fabd8aab572cc2`.

## Verification

- `node scripts/render-performance.mjs`: idle reuse and invalidation for moving
  weights, lasers, delayed flips, equal-count plate changes, fading pulses,
  death and restart.
- `node scripts/circuit-feedback.mjs`: circuit states, grouped shutters, pause,
  restore and reset.
- `node scripts/three-stars.mjs` and `node scripts/assists.mjs`: all 49 rooms,
  147 saved stars, and all 98 published normal-control routes.


Browser checks also exercised viewport and render-scale changes, verified
canvas/composer buffer agreement, and completed shard routes in Stagger, Double
Booking and Step by Step using keyboard input at desktop and phone sizes.
No page/shader errors were reported.

A DPR-2 phone-sized check verified a 780 x 1688 main buffer for the
390 x 844 viewport and repeated the three keyboard playthroughs successfully.

## Transform-work follow-up

A second pass avoids pointer conversions for cold buttons while retaining
hover, press, keyboard focus and hover-out ticks. Screen lists are reused
rather than rebuilt each frame. Slider hit-testing and dragging keep their
existing event-driven coordinate conversions.

Asset part transforms are baked into geometry on load. Their child meshes now
keep identity local matrices; animation remains on the returned parent groups.
Instanced asset batches also retain their identity local matrix. Code that
intentionally changes a part mesh's local transform must call `updateMatrix()`
or enable `matrixAutoUpdate` on that mesh.

| Measurement | Before | After |
| --- | ---: | ---: |
| Pointer conversions across 60 idle menu frames | 240 | 0 |
| Pointer conversions across 60 idle level-select frames | 3,000 | 0 |
| Local matrix compositions for one Double Booking scene traversal | 151 | 91 |
| Draw calls in that scene | 151 | 151 |

Counts matched at 1000 x 650 and 390 x 844. These are reductions in repeated
CPU operations, not measured FPS improvements. Actual gains depend on hardware
and whether a frame is CPU- or GPU-bound. No physical-device FPS result is claimed.

See [raw transform measurements](transform-performance-results.json).

Follow-up verification exercised pointer hover/click, Escape navigation,
keyboard slider adjustment, pointer slider dragging, and parent-group movement
with frozen child matrices at both viewport sizes. Double Booking and Bank
Shot earned three stars through browser keyboard runs; all 49 campaign rooms
and 147 persisted stars passed the simulation checks. No page/shader errors
were reported.

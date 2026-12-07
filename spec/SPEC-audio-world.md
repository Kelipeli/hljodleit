# Spec: Reusable `audio-world` Engine (`engine/audio-world.js`) — V1

Capability Map: `spec/capability-map.md`
Module ID: `audio-world`

## Objective

Extract the game-agnostic 3D spatial world, entity placement, wandering/repulsion physics, linear behind-player hop debouncing, dynamic call scheduling, focus ducking, and play-boundary evaluation into `engine/audio-world.js` (`AudioGameEngine.AudioWorld`), depending only on `engine/spatial-geometry.js` and `engine/spatial-audio.js`.

## Public Contract (`engine/audio-world.js` -> `AudioGameEngine.AudioWorld`)

- `computeSpreadProtocol(params)` — Computes tier (`indoor`, `compact`, `park`, `wide`), radial bounds, `minCreatureSep`, and `repelRadius`.
- `pickOutdoorPosition(anchor, others, ctx)` — Picks safe outdoor positions across `linear` (recorded trail switchback-aware along-trail staggering -> OSM footpaths -> forward cone), `custom` (walked polygon with safety inset), `area` (OSM parks/paths), and `radius` (clamped to home circle).
- `computeSpreadPositions(count, center, protocol, ctx)` — Stratified best-candidate placement + 16-pass pairwise repulsion inside circles, indoor room rectangles, safe spots, or outdoor areas.
- `pickScurryPosition(movingTarget, others, protocol, ctx)` — Picks a separated relocation point away from both player and active targets.
- `stepTargetsWandering(activeTargets, params)` — Applies smooth wandering, neighbor repulsion, room/polygon/linear/circle boundary bounces, and obstacle checks.
- `evaluateBehindPlayerHop(tg, params)` — 2-second debounced behind-player hop check for Linear / Trail mode (instant beyond `+15m`).
- `computeDynamicCallInterval(baseIntervalMs, distM, audioRangeM, isIndoor)` — Distance-scaled call interval.
- `computeTargetDuckGain(params)` — Computes focus-ducking, escort-ducking, and voice-ducking gain.
- `evaluatePlayerBoundary(params)` — Determines whether the player is out of bounds for indoor room/circle, custom polygon, OSM area, linear, or radius modes.

## Boundaries

- Zero DOM coupling, zero Hljóðleit copy/creature names, zero external runtime dependencies.
- All existing 106 tests plus new `tests/engine_audio_world.test.js` must pass 100%.

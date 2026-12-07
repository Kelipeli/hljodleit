# Implementation Plan: Reusable `spatial-geometry` Module (`engine/spatial-geometry.js`)

Source spec: `spec/SPEC-spatial-geometry.md`
Capability map: `spec/capability-map.md`

## Overview

Extract all pure 2D spatial geometry, Earth-to-local-meter projections, heading/clock angle math, polygon/room/polyline trail operations, Ramer-Douglas-Peucker simplification, turn-vertex detection, OpenStreetMap obstacle parsing and point-safety evaluation, and compact Base64URL share-payload encoding/decoding from `index.html` into `engine/spatial-geometry.js` using TDD and incremental verification. Skip publishing/version bumping until all planned modules are complete.

## Task List

- [x] Task 1: Write pure-Node unit tests in `tests/engine_spatial_geometry.test.js` (TDD RED)
- [x] Task 2: Implement `engine/spatial-geometry.js` (TDD GREEN)
- [x] Task 3: Wire `index.html` to `engine/spatial-geometry.js` and delete duplicate inline geometry, OSM, share-codec, and `devSim` `metersToGps` implementations
- [x] Task 4: Run full test suite (`engine_pdr_motion`, `engine_spatial_geometry`, `game_simulation`, `motion_lab`), verify `python embed_audio.py --bump none` single-file inlining, and commit locally (skip version bump and push)

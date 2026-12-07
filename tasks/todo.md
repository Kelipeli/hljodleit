# Tasks: Reusable `spatial-geometry` Module (`engine/spatial-geometry.js`)

Source plan: `tasks/plan.md`
Source spec: `spec/SPEC-spatial-geometry.md`

## Task 1: Write pure-Node unit tests (`tests/engine_spatial_geometry.test.js`)
- [x] Covers CommonJS load with zero `globalThis` pollution and zero Hljóðleit/DOM references
- [x] Covers angles, `smoothHeading` negative wraparound & `NaN` alpha, `relativeAngleDeg(0, 0, heading)`, clock face, speech distance snapping
- [x] Covers `gpsToMeters`, `metersOffsetToLatLon`, `computeLatLonPathMeters`, `roundCoord6`
- [x] Covers polygons, concave `findSafeInteriorPoint`, `computePolygonMetrics`, `isInsidePolygonWithInset`, `isInsideRectBounds`, `clampToRing`
- [x] Covers `closestPointOnPolyline`, `pointAlongPolyline`, `getPolylineTurnVertices`, `simplifyLinearRoutePoints`, `samplePolylinePoints`
- [x] Covers `parseOverpassToLocalMap` (including `active: true`, invalid origin, null geometry slots), `evaluateOsmPointSafety` (`NaN` -> false, `refPt = null`, all clearances, safeSpots, `paths_only`/`parks_paths`), `isInsideOsmAreaData`, `sampleOsmPaths`
- [x] Covers `encodeSharePayload` / `decodeSharePayload` (UTF-8 Icelandic/Danish, arrays, `?share=` URL extraction, corrupt input rejection)

## Task 2: Implement `engine/spatial-geometry.js`
- [x] Implements all 33 exported functions with full defensive input guards and UMD wrapper
- [x] `node --test tests/engine_spatial_geometry.test.js` passes 100%

## Task 3: Wire `index.html` to `engine/spatial-geometry.js`
- [x] Adds `<script src="engine/spatial-geometry.js"></script>` (no `id` attribute) before bare `<script>` tag
- [x] Replaces inline geometry, trail, OSM parser/safety, share-codec, `isInsideCustomZone`, `isPlayerOutsideIndoorBounds`, `useRoomBound`, and `devSim` `metersToGps` duplicates with clean bindings/wrappers

## Task 4: Verify full suite, build inlining, and commit locally
- [x] `node --test tests/engine_pdr_motion.test.js tests/engine_spatial_geometry.test.js tests/game_simulation.test.js tests/motion_lab.test.js` passes 100%
- [x] `python embed_audio.py --bump none` inlines both `engine/pdr-motion.js` and `engine/spatial-geometry.js` cleanly with zero external `<script src>` tags
- [x] Local git commit created (no push / no version bump per user instruction)

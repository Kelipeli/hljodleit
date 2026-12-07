# Spec: Reusable `spatial-geometry` Module (`engine/spatial-geometry.js`) — V1 (Reconciled)

Capability Map: `spec/capability-map.md`
Module ID: `spatial-geometry`
Doubt Review: Reconciled all 8 actionable findings from single-model fresh-context adversarial review (cross-model review skipped by user).

## Objective

Extract all pure 2D spatial geometry, Earth-to-local-meter projection, heading/clock angle math, polygon/room/polyline trail operations, Ramer-Douglas-Peucker simplification, turn-vertex detection, OpenStreetMap obstacle parsing and point-safety evaluation, and compact Base64URL share-payload encoding/decoding from `index.html` into a standalone, reusable, zero-dependency module: `engine/spatial-geometry.js`.

## Tech Stack

- Plain ES2020 JavaScript (zero runtime dependencies, no bundler, CommonJS `module.exports` in Node / `globalThis.AudioGameEngine.SpatialGeometry` in browsers and `vm` harness)
- Node.js built-in test runner (`node:test`, `node:assert/strict`)
- Existing script-inlining pipeline in `embed_audio.py` and `tests/dom_harness.js`

## Commands

- Engine unit tests: `node --test tests/engine_spatial_geometry.test.js`
- Full test suite: `node --test tests/engine_pdr_motion.test.js tests/engine_spatial_geometry.test.js tests/game_simulation.test.js tests/motion_lab.test.js`
- Single-file inlining smoke check (no publish/bump): `python embed_audio.py --bump none`

## Project Structure

- `engine/spatial-geometry.js` — Standalone reusable geometry, projection, trail, OSM parser/safety, and share-payload module
- `tests/engine_spatial_geometry.test.js` — Pure-Node unit tests covering every exported function, defensive edge cases, UTF-8 share payload round-trip, and zero Hljóðleit/DOM coupling
- `index.html` — Loads `<script src="engine/spatial-geometry.js"></script>` (with no `id` attribute, placed alongside `engine/pdr-motion.js` before the bare inline `<script>` tag), binds thin wrappers where Hljóðleit state/defaults apply (`metersOffsetToLatLon` default origin, `isInsideCustomZone`, `isPlayerOutsideIndoorBounds`, `useRoomBound`, `isPointSafe`, `isInsideOsmArea`, `sampleOsmPathPoints`, `clampToRing` with seeded `rand`, and `devSim` `metersToGps`), and removes all duplicate inline geometry, trail, OSM parser, and share-payload functions

## Module Public Contract (`engine/spatial-geometry.js`)

Exports (via `module.exports` in CommonJS/Node, or `globalThis.AudioGameEngine.SpatialGeometry` in browsers and `vm` harness without polluting Node's `globalThis`):

### 1. Angles, Bearings & Distance Snapping
- `normalizeDeg(deg)` — Normalizes any finite angle to `[0, 360)`; returns `0` for non-finite inputs.
- `smoothHeading(currentDeg, targetDeg, alpha = 0.25)` — Normalizes both `currentDeg` and `targetDeg` to `[0, 360)` before computing shortest-arc difference (fixing negative/multi-turn wraparound). Non-finite `alpha` defaults to `0.25`, then clamped to `[0, 1]`.
- `relativeAngleDeg(dx, dy, playerHeadingDeg)` — Signed relative angle in `(-180, 180]` from north-up `(dx, dy)` relative to normalized `playerHeadingDeg` (non-finite defaults to `0`). Returns `0` when `dx`/`dy` are non-finite or both `0` (intentional geometric improvement over legacy `-playerHeadingDeg` at `(0, 0)`).
- `clockFaceFromRelDeg(relDeg)` — Integer clock-face hour `1..12` from relative degrees.
- `snapMetersForSpeech(distM)` — Quantizes distance in meters for concise spoken cues (`<=20.4` rounded to `1..20`, `<52.5` nearest `5`, `<=105` nearest `10`, `>105` returns `101`).

### 2. Earth / Local Meter Projections
- `gpsToMeters(lat, lon, origin)` — Converts WGS84 `{ lat, lon }` to local flat-earth meters `{ x, y }` relative to `origin` (`{ lat, lon }`). Returns `{ x: 0, y: 0 }` if `origin` or inputs are invalid/non-finite.
- `metersOffsetToLatLon(x, y, origin)` — Inverse projection from local meters `{ x, y }` to `{ lat, lon }` relative to explicit `origin` (`{ lat, lon }`, no hardcoded city defaults inside engine). Returns `null` if `origin`, `x`, or `y` is missing/non-finite.
- `computeLatLonPathMeters(pts)` — Total polyline length in meters over `[{ lat, lon }, ...]`.
- `roundCoord6(n)` — Rounds a finite coordinate to 6 decimal places (returns `0` for non-finite inputs).

### 3. 2D Segments, Polygons, Rooms & Rings
- `pointInPolygon(px, py, poly)` — Even-odd ray-casting point-in-polygon check (`poly`: `[{ x, y }]`, `<3` or non-finite returns `false`).
- `pointToSegmentDist(px, py, ax, ay, bx, by)` — Euclidean distance from point to line segment.
- `pointToPolylineDist(px, py, line)` — Minimum distance from point to polyline (`[]` returns `Infinity`).
- `segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy)` — Closed-segment intersection (including collinear overlap and shared endpoints).
- `segmentIntersectsPolyline(ax, ay, bx, by, line)` — True if segment intersects any edge of `line`.
- `segmentsProperlyIntersect(a, b, c, d)` — Strict interior intersection between segments `a-b` and `c-d` (ignoring shared endpoints).
- `distToPolygonEdge(x, y, poly)` — Minimum distance from `(x, y)` to any closed polygon edge.
- `isPolygonSelfIntersecting(poly)` — True if any two non-adjacent polygon edges properly intersect.
- `findSafeInteriorPoint(poly, preferredPt = null)` — Pole-of-inaccessibility style interior point; keeps `preferredPt` if strictly inside, otherwise evaluates an interior grid to pick the deepest interior point (handles concave L/U-shaped areas).
- `computePolygonMetrics(poly, homePt = null)` — Returns `{ areaM2, centroid, safeCenter, widthM, heightM, minDim, safeInsetM, equivRadiusM }` (or `null` if `<3` points). Ignores `homePt` if its `x`/`y` are non-finite.
- `isInsidePolygonWithInset(x, y, poly, insetM = 0)` — True if `(x, y)` is inside `poly` and at least `insetM` meters from every edge.
- `isInsideRectBounds(x, y, center, halfW, halfL, padM = 0)` — True if `|x - center.x| <= halfW + padM` and `|y - center.y| <= halfL + padM` (guards non-finite inputs cleanly).
- `clampToRing(pt, center, minR, maxR, rng = Math.random)` — Clamps `pt` radially into `[lo, hi]` (`lo = Math.min(minR, maxR)`, `hi = Math.max(minR, maxR)`) around `center`, falling back to `Math.random` if `rng` is not a function and guarding missing/non-finite `pt`/`center`.

### 4. Polylines, Trails, Turn Vertices & Simplification
- `closestPointOnPolyline(x, y, line)` — Returns `{ x, y, dist, alongDistM, totalLenM, segIndex, segHeadingDeg }`.
- `pointAlongPolyline(line, targetDistM)` — Returns `{ x, y, headingDeg, segIndex }` at arc-length `targetDistM` (or `null` if empty).
- `getPolylineTurnVertices(line, minTurnDeg = 22)` — Returns interior turn vertices `[{ index, alongDistM, signedForwardDeg }]` where `|signedForwardDeg| >= minTurnDeg` and both adjacent legs are `>= 2.0 m`.
- `simplifyLinearRoutePoints(rawPts, toleranceM = 1.5)` — Ramer-Douglas-Peucker simplification in local meters preserving Start, End, and all `auto === false` manual waypoints; non-finite `toleranceM` defaults to `1.5`; returns `[{ lat, lon }]`.
- `samplePolylinePoints(line, stepM = 3.5)` — Samples points along `line` spaced roughly `stepM` meters apart (non-finite `stepM` defaults to `3.5`, clamped to `>= 0.25`, with per-segment step count capped safely at `5000`).

### 5. OpenStreetMap Local Map Parsing & Point Safety
- `parseOverpassToLocalMap(data, origin)` — Converts Overpass/OSM JSON elements into local-meter `{ active, parks, paths, hazards, streetLines, majorStreetLines, barrierLines, stairPaths, counts }`. Returns an empty map (`active: false`) if `origin` is missing/non-finite, and safely filters out `null` elements or `null`/non-finite Overpass geometry slots. Sets `active` to `true` when any park, path, hazard, street, or barrier was parsed.
- `evaluateOsmPointSafety(x, y, opts = {})` — Pure safety evaluator accepting `{ osm, useOsm = true, forSpawn = true, refPt = null, safeSpots = null }`:
  - Returns `false` immediately if `x` or `y` is non-finite.
  - Considers OSM active when `useOsm && osm && osm.active !== false && osm.mode !== 'off'`.
  - Guards every OSM sub-array with `Array.isArray(...)`.
  - Enforces hazard polygons, street clearance (`3.2 m`), major street clearance (`5.0 m`), barrier clearance (`2.2 m`), optional stair clearance (`2.5 m` when `osm.avoidStairs`), no-street-crossing check from `refPt` to `(x, y)` when `forSpawn && refPt && Number.isFinite(refPt.x) && Number.isFinite(refPt.y)`, Safe Spots whitelist, and `paths_only` (`<= 6.0 m`) / `parks_paths` (`inPark || <= 12.0 m`) constraints.
- `isInsideOsmAreaData(x, y, osm)` — Returns `false` if `!osm || osm.active === false` or non-finite `x`/`y`; otherwise true if `(x, y)` is inside any park polygon or within `12.0 m` of any path (guards missing arrays with `Array.isArray`).
- `sampleOsmPaths(osm, stepM = 4.0)` — Returns sampled points across all `osm.paths` when `osm && osm.active !== false && Array.isArray(osm.paths)`.

### 6. Compact Offline-Safe Share Payload Codec
- `encodeSharePayload(value)` — Serializes any JSON-serializable value (object or array — used for zone/route payloads and coordinate array deduplication IDs) to UTF-8 Base64URL string (using `Buffer` in Node, `TextEncoder` + `btoa` in modern browsers, or `btoa(unescape(encodeURIComponent(json)))` fallback in constrained `vm` harnesses). Returns `''` if serialization produces `undefined` or throws.
- `decodeSharePayload(raw)` — Extracts optional `?share=` / `#share=` / `&share=` query parameter, preserves existing character stripping (`[^A-Za-z0-9_-]`), validates length `<= 12000`, decodes UTF-8 Base64URL JSON using matching 3-tier fallback (`Buffer` -> `TextDecoder` + `atob` -> `decodeURIComponent(escape(atob(...)))`), and returns the parsed object/array (or `null` on invalid/corrupt input or non-object primitives).

## Success Criteria

1. `engine/spatial-geometry.js` loads cleanly via CommonJS `require()` in Node with zero browser globals, zero `globalThis` pollution, zero Hljóðleit strings, and passes all standalone unit tests in `tests/engine_spatial_geometry.test.js`.
2. `index.html` delegates all extracted geometry, projection, trail, room-bounds, OSM parser/safety, share-codec, and `devSim` `metersToGps` functions to `window.AudioGameEngine.SpatialGeometry` with zero duplicate inline implementations.
3. All existing 90 tests plus the new `engine_spatial_geometry` unit tests pass 100% with zero regressions.
4. `python embed_audio.py --bump none` inlines both `engine/pdr-motion.js` and `engine/spatial-geometry.js` into `soundseekers-poc.html` and `docs/index.html` with zero dangling external `<script src>` tags.

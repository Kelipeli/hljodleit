# Spec: Reusable `gps-navigator` Engine (`engine/gps-navigator.js`) — V1

Capability Map: `spec/capability-map.md`
Module ID: `gps-navigator`

## Objective

Extract all game-agnostic outdoor GPS filtering, OpenStreetMap Overpass/v0.6 fetching and bounded caching, walked-polygon boundary validation, and streaming linear-trail turn recording & guidance into `engine/gps-navigator.js` (`AudioGameEngine.GpsNavigator`), depending only on `engine/spatial-geometry.js`.

## Public Contract (`engine/gps-navigator.js` -> `AudioGameEngine.GpsNavigator`)

- `filterGpsPosition(params)` — Validates coordinates, handles initial lock, coarse-to-accurate origin refinement (`>25m -> <20m` within `2.5m` of origin), drops `acc > 50m`, rejects multipath spikes & impossible pedestrian teleports (`max(4.5, dt * 4.2)` m/s speed cap), applies accuracy-weighted smoothing (`0.55 / 0.42 / 0.28`), and optionally blends GPS course heading.
- `buildOverpassQuery(origin, queryRadiusM)` — Builds the Overpass QL query for parks, paths, buildings, waterways, barriers, and parking.
- `fetchOsmMapData(origin, queryRadiusM, opts)` — Fetches Overpass JSON with timeout (`8000 ms`) and falls back to OSM REST API v0.6 bbox (`9000 ms`). Accepts injectable `fetchFn`.
- `readOsmCache(storage, cacheKey, storageKey)` & `writeOsmCache(storage, cacheKey, parsedData, opts)` — Safe bounded cache (`maxEntries = 4`) preventing Safari localStorage quota exhaustion.
- `evaluatePolygonCornerAdd(draftCorners, pt, opts)` — Enforces max corners (`8`) and min corner spacing (`2.5 m`).
- `validatePolygonDraft(draftCorners, opts)` — Enforces min corners (`3`), non-self-intersection, min area (`25 m^2`), and narrow-zone warning (`minDim < 10 m`).
- `checkLoopCloseAlert(draftCorners, lat, lon, alreadyAnnounced, threshM = 5.5)` — Detects return to Corner 1 once `>= 3` corners are marked.
- `stepLinearRouteRecorder(recState, lat, lon, acc = 5)` — Streaming GPS turn detector (`25 / 45 / 90` deg, effective `82` deg for 90-deg street corners) + 45m straight/curve breadcrumbs.
- `evaluateLinearTrailGuidance(params)` — Evaluates 12m off-trail drift cues, 8m route endpoint turnarounds, and 3-14m upcoming left/right turn previews.

## Boundaries

- Zero DOM coupling, zero Hljóðleit copy/UI references, zero external runtime dependencies.
- Depends strictly on `engine/spatial-geometry.js`.
- All existing 102 tests plus new `tests/engine_gps_navigator.test.js` must pass 100%.

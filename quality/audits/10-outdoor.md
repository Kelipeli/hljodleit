# Audit 10: Outdoor GPS Privacy, Readiness, Filtering and Spawning (Work Package 3)

Status: Engineering corrections complete. Awaiting physical-device verification.

## WP3-OUT-01: GPS Coordinates Could Leak Through Map Requests (Privacy Blocker)

Severity: Critical (Release Blocker)

Source files and functions:
- engine/gps-navigator.js (fetchOsmMapData)
- game/app.js (fetchOsmMapForOrigin)

Original behaviour:
Privacy relied partly on object identity (forceOrigin === state.gpsOrigin) and the presence of a named preset. Recentering constructed a new { lat, lon } object that bypassed object-identity checks, and a named preset could permit a network request using forceOrigin player coordinates.

Root cause:
Outbound network query coordinates were not resolved from an immutable public preset allowlist separated from the local projection frame.

Correction implemented:
- Enforced an explicit allowlist in both fetchOsmMapForOrigin and GpsNav.fetchOsmMapData (requirePresetAllowlist: true, allowedPresets: OSM_PRESETS).
- Separated local frameOrigin (used strictly on-device for projection and offline regional pack detection) from allowedNetworkOrigin (resolved exclusively from validated immutable OSM_PRESETS entries).
- Blocked all network map requests (both Overpass and OSM 0.6 fallback) whenever no validated public preset is selected.

Regression tests:
- tests/wp3_gameplay_and_outdoor.test.js (Tests 1-2)

## WP3-OUT-02: Missing Authoritative GPS Readiness and Freshness Enforcement

Severity: Critical

Source files and functions:
- game/app.js (GPS_THRESHOLDS, getGpsReadinessState, isGpsReady, hasLiveGpsFixForRecording, onGpsPos, onGpsErr, tick, announceNearest, toggleCallHome)

Original behaviour:
isGpsReady only checked state.gpsOrigin && !state.gpsSignalLost, allowing 31-second silent GPS failures and repeated 100-metre accuracy fixes to remain usable indefinitely for capture, hints, portal delivery, and recording.

Correction implemented:
- Added single authoritative getGpsReadinessState({ forRecording }) supporting waiting_fix, ready, poor_accuracy, stale, signal_lost, and recovering states with documented thresholds (gameplayMaxAgeMs: 18000, recordingMaxAgeMs: 10000, gameplayMaxAccM: 50, recordingMaxAccM: 25).
- Rejected stale OS timestamps and never refreshed lastGpsTrustedObsAt on rejected spikes or low-accuracy fixes.
- Suspended capture, portal delivery, escape timers, wandering, relocation, guidance, and recording while unreliable; announced interruption once (msgGpsUnreliableStop) and recovery once with current objective (msgGpsRecoveredObjective) without overwriting the recovery announcement.

Regression tests:
- tests/wp3_gameplay_and_outdoor.test.js (Tests 3-4)

## WP3-OUT-03: GPS Jumps and Unvalidated Origin Refinement

Severity: Critical

Source files and functions:
- engine/gps-navigator.js (filterGpsPosition)
- game/app.js (onGpsPos gap corroboration via state.gpsPendingConfirm)

Original behaviour:
Origin refinement executed before displacement validation, accepting 500m jumps when reported accuracy improved. Speed protection was disabled for dtObs < 0.15s, allowing 500m jumps arriving 60ms after the previous fix.

Correction implemented:
- Validated displacement before accepting origin refinement (rejecting spikes > maxRefineJump with duringRefine: true).
- Enforced jump protection for rapid fixes (< 150ms) and recent fixes (<= 15s) regardless of reported accuracy.
- Implemented post-gap corroboration (needsConfirm / confirmedAfterGap via state.gpsPendingConfirm) so unconfirmed jumps after prolonged interruptions never modify origin, position, distance, route, or O&M stats.

Regression tests:
- tests/wp3_gameplay_and_outdoor.test.js (Tests 5-6)

## WP3-OUT-04: Outdoor Spawning Violated Footpath Restrictions and Dereferenced Null

Severity: Critical

Source files and functions:
- engine/audio-world.js (pickOutdoorPosition, computeSpreadPositions)
- engine/spatial-geometry.js (evaluateOsmPointSafety)
- game/app.js (spawnParkTargets, spawnSingleCreature, tick linear/area hop)

Original behaviour:
When paths_only was selected and no path existed within the selected radius (e.g., footpath 85m away with 35m radius), pickOutdoorPosition fell through to off-path rHazardSafe sampling. computeSpreadPositions pushed null into arrays, and tick linear/area hops accessed nextPos.x without null checks.

Correction implemented:
- Made paths_only binding in evaluateOsmPointSafety and pickOutdoorPosition (returns null instead of falling through to off-path sampling).
- Excluded null placements from computeSpreadPositions arrays.
- Added null checks in tick linear/area relocation and debounced accessible recovery guidance (msgNoSafeSpawnRecover) when no safe spawn exists.

Regression tests:
- tests/wp3_gameplay_and_outdoor.test.js (Tests 7-8)

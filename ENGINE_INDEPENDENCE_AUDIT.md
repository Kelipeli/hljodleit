# SoundSeekers 2.0 — Engine Independence & Reusability Audit

Audit baseline: branch `gemini/engine-independence-audit-v2`, following commit `fcb385c` (Part 1 accessibility fix).
Scope: Read-only architectural evaluation of `engine/*.js` and positioning/calibration responsibilities in `game/app.js`, backed by standalone proof-of-concept tests in `tests/engine_independence_poc.test.js`. No production engine rewrites were performed.

---

## 1. Engine Module Inventory

### 1.1 `engine/pdr-motion.js` (717 lines)
- Primary responsibilities: 6-axis Mahony gravity quaternion attitude estimation, upright yaw/heading integration, walking-band step detection, adaptive stride scaling, jump/shake separation, and iOS/Android accelerometer polarity detection.
- Public functions and classes: `normalizeDeg`, `quatNormalize`, `quatRotateVec`, `initQuatFromGravity`, `Mahony6AxisGravity`, `PDR_SENSITIVITY_PRESETS`, `detectGravityPolaritySign`, `IndoorPdrEngine`.
- Required inputs: Timestamp `nowMs`, `accWithGrav`, `linAcc`, `rotationRate`, `polaritySign`, `sensMode`, `baseStrideM`, `adaptiveStride`, `shakeEnabled`, `allowGyroHeading`.
- Produced outputs: Per-sample result object (`step`, `stepCount`, `strideM`, `stepHeadingDeg`, `jump`, `shake`, `headingDeg`, `gyroUpdated`, `hasValidAccel`, `hasValidRot`, `gyroStationary`), plus maintained `x`, `y`, `steps`, `headingDeg`.
- Internal state: `IndoorPdrEngine` instance state (Mahony quaternion, step bandpass filter buffers, pending onset step, cooldown timers, `x`, `y`, `headingDeg`).
- External dependencies: None.
- Browser dependencies: Optional `navigator` object passed into `detectGravityPolaritySign()` (defaults safely to `null` in Node.js).
- SoundSeekers-specific dependencies: None.
- Global mutable state: None (attaches `root.AudioGameEngine.PdrMotion` only when loaded as a browser `<script>`).
- Existing automated coverage: `tests/engine_pdr_motion.test.js`, `tests/engine_independence_poc.test.js`.
- Third-party code & licence: 6-axis Mahony gravity quaternion adapted from Sensor Zoo (`https://github.com/tszheichoi/sensor-zoo`), Copyright (c) 2026 Kelvin Tsz Hei Choi, MIT License. Attribution and MIT notice must be preserved in all derivative reuse.
- Classification: Independently reusable today.

### 1.2 `engine/tracking-confidence.js` (451 lines)
- Primary responsibilities: Centralised indoor tracking confidence state machine (`reliable`, `interrupted`, `confirm_required`), physical reference snapshotting and room-geometry compatibility checks, overlapping interruption latching, prolonged-background missing-sensor-coverage policy (`15000 ms` default heuristic), and mode deactivation/restoration rules.
- Public functions and classes: `DEFAULT_PROLONGED_BACKGROUND_CONFIRM_MS`, `isValidReference`, `cloneReference`, `isRoomGeometryCompatible`, `IndoorTrackingController`.
- Required inputs: Deterministic `nowMs` timestamps, indoor reference objects (`x`, `y`, `heading`, `parkCenter`, `roomGeometry`), and lifecycle triggers (`establishSession`, `onPause`, `onResume`, `onBackgroundEntry`, `onForegroundReturn`, `onObservedMotionWhileSuspended`, `onRestart`, `confirmStationary`, `recenterExplicit`, `onModeDeactivated`, `onModeRestored`, `terminateSession`).
- Produced outputs: Immutable state snapshots (`confidence`, `sessionActive`, `modeActive`, `paused`, `hidden`, `unobservedMotion`, `missingSensorCoverage`, `reason`, `hasValidReference`, `canConfirmStationary`, `confirmationRequired`, `movementAllowed`, `reference`).
- Internal state: Private `_state` on each `IndoorTrackingController` instance.
- External dependencies: None.
- Browser dependencies: None.
- SoundSeekers-specific dependencies: None (field name `parkCenter` is a neutral local-origin naming holdover).
- Global mutable state: None.
- Existing automated coverage: `tests/tracking_confidence_unit.test.js`, `tests/tracking_confidence_centralised.test.js`, `tests/active_mode_transition.test.js`, `tests/engine_independence_poc.test.js`.
- Classification: Independently reusable today.

### 1.3 `engine/spatial-geometry.js` (809 lines)
- Primary responsibilities: 2D angle/bearing math (`normalizeDeg`, `relativeAngleDeg`), geographic-to-local-meter projection (`gpsToMeters`), polygon/polyline geometry (point-in-polygon, self-intersection, inset, polyline distance, turn-vertex detection, Douglas-Peucker simplification), rectangular room bounds (`isInsideRectBounds`), OSM Overpass JSON parsing and point-safety scoring, and compact share-payload encoding/decoding.
- Public functions: 30+ pure functions including `gpsToMeters`, `relativeAngleDeg`, `isInsideRectBounds`, `pointInPolygon`, `closestPointOnPolyline`, `getPolylineTurnVertices`, `parseOverpassToLocalMap`, `evaluateOsmPointSafety`, `encodeSharePayload`, `decodeSharePayload`.
- Required inputs: Plain numbers, `{ x, y }` points, `{ lat, lon }` coordinates, polylines, and Overpass JSON elements.
- Produced outputs: Plain numbers, booleans, projected points, polygon/polyline metrics, and parsed local map structures.
- Internal state: None (100% stateless pure functions).
- External dependencies: None.
- Browser dependencies: None (`btoa`/`atob` fallback used only in share-payload helpers if present).
- SoundSeekers-specific dependencies: None (note: exports `gpsToMeters` but not its inverse `metersToGps`, which tests synthesize locally).
- Existing automated coverage: `tests/engine_spatial_geometry.test.js`, `tests/engine_independence_poc.test.js`.
- Classification: Independently reusable today.

### 1.4 `engine/gps-navigator.js` (500 lines)
- Primary responsibilities: GPS position filtering (initial origin lock, coarse-to-accurate refinement, accuracy gating, multipath spike rejection with gap confirmation, speed clamping, course heading), OSM Overpass query building, HTTP fetching with bbox fallback, bounded `localStorage` OSM caching (4 entries), walked-polygon validation, and linear-trail off-trail/turn/endpoint guidance.
- Public functions: `filterGpsPosition`, `buildOverpassQuery`, `fetchOsmMapData`, `readOsmCache`, `writeOsmCache`, `evaluatePolygonCornerAdd`, `validatePolygonDraft`, `checkLoopCloseAlert`, `stepLinearRouteRecorder`, `evaluateLinearTrailGuidance`.
- Required inputs: GPS fixes (`lat`, `lon`, `acc`, `nowMs`), prior origin/player pose, motion flags, polylines, turn vertices, and optional injected `fetch` / `storage` objects.
- Produced outputs: Action-tagged filter results (`lock`, `refine`, `move`, `jitter`, `low_accuracy`, `rejected_spike`, `ignore`) and trail guidance objects (`closest`, `offTrail`, `endpointReached`, `upcomingTurn`, `leftStartEnough`).
- Internal state: Stateless pure functions (caching operates on injected storage).
- External dependencies: `engine/spatial-geometry.js` only.
- Browser dependencies: Optional `fetch` and `localStorage` for OSM helpers; core GPS filtering and trail guidance have zero browser dependencies.
- SoundSeekers-specific dependencies: None.
- Third-party data & licence: Fetching OpenStreetMap data via Overpass requires OpenStreetMap ODbL attribution in any outdoor application that uses OSM map data.
- Existing automated coverage: `tests/engine_gps_navigator.test.js`, `tests/engine_independence_poc.test.js`.
- Classification: Independently reusable today.

### 1.5 `engine/audio-world.js` (851 lines)
- Primary responsibilities: Indoor/outdoor target spread protocols, safe outdoor/indoor position picking, target wandering and behind-player hop debouncing, dynamic call intervals, speech ducking gain calculation, and circular/rectangular/polygon/OSM boundary evaluation (`evaluatePlayerBoundary`, `evaluatePlayerNearBoundary`).
- Public functions: `computeSpreadProtocol`, `pickOutdoorPosition`, `computeSpreadPositions`, `pickScurryPosition`, `stepTargetsWandering`, `evaluateBehindPlayerHop`, `computeDynamicCallInterval`, `computeTargetDuckGain`, `evaluatePlayerBoundary`, `evaluatePlayerNearBoundary`.
- Required inputs: Plain parameter objects (bounds, player pose, target coordinates, optional OSM safety data).
- Produced outputs: Coordinates, booleans, gain scalars, and interval durations.
- Internal state: None (stateless pure functions).
- External dependencies: `engine/spatial-geometry.js` only.
- Browser dependencies: None.
- SoundSeekers-specific dependencies: Minor game-domain parameter naming only (`minCreatureSep`, `portalEscortFull` in `computeTargetDuckGain`); zero imports of SoundSeekers content.
- Existing automated coverage: `tests/engine_audio_world.test.js`, `tests/engine_independence_poc.test.js`.
- Classification: Independently reusable today (optional neutral parameter aliases can be added later without breaking callers).

### 1.6 `engine/spatial-audio.js` (536 lines)
- Primary responsibilities: Distance cue computation (`computeDistanceCues`), dual-ear ILD/ITD/pinna/head-shadow binaural panner (`HeadShadowPanner`), synthetic soft reverb (`createSoftReverb`), buffer RMS loudness normalization, 40-clip bounded LRU audio buffer cache (`LruBufferCache`), Web Audio graph construction (`createAudioGraph`), iOS silent unlock & WAV MediaSession anchor generator, noise/tone synth primitives (`playTone`), and haptic helper (`triggerHaptic`).
- Public functions and classes: `computeDistanceCues`, `HeadShadowPanner`, `createSoftReverb`, `computeBufferNormGain`, `estimateAudioBufferBytes`, `base64ToArrayBuffer`, `LruBufferCache`, `playSilentUnlockBuffer`, `assertPlaybackAudioSession`, `createAudioGraph`, `buildSilentWavBytes`, `buildSilentWavDataUri`, `createNoiseBuffer`, `playTone`, `triggerHaptic`.
- Required inputs: A Web Audio `AudioContext` class or instance, listener/source distance and relative angle in degrees, optional `navigator` for haptics.
- Produced outputs: Connected Web Audio node graphs and real-time spatialized gain/filter/delay parameters.
- Internal state: Per-instance `HeadShadowPanner` nodes and `LruBufferCache` maps.
- External dependencies: None.
- Browser dependencies: Web Audio API (easily mocked in Node.js, as demonstrated in `tests/engine_independence_poc.test.js`); optional `navigator.vibrate` and `navigator.audioSession`.
- SoundSeekers-specific dependencies: None.
- Existing automated coverage: `tests/engine_spatial_audio.test.js`, `tests/engine_independence_poc.test.js`.
- Classification: Independently reusable today (requires Web Audio API or lightweight mock in headless tests).

### 1.7 `engine/voice-player.js` (891 lines)
- Primary responsibilities: Multi-language offline binary audio pack loading, SHA-256/byte-length validation, 40-clip LRU decoded voice cache, single-channel Web Audio voice queue, and iOS Safari HTMLAudio Blob fallback.
- Public functions: `createVoicePlayer(options)`.
- Required inputs: Audio context/bus getters, language/bundle getters, `fetch` implementation, manifest URL.
- Produced outputs: Controller with `loadBinaryManifest`, `ensurePackLoaded`, `hasClipData`, `playClip`, `playClipQueue`, `stopAll`, `isSpeaking`.
- Internal state: Per-instance loaded binary packs, LRU decoded buffer cache, active playback queue and abort generation counters.
- External dependencies: `engine/spatial-audio.js`.
- Browser dependencies: Web Audio API, `fetch`, `Blob`/`URL.createObjectURL`, optional `Audio` element for iOS fallback.
- SoundSeekers-specific dependencies: Hardcoded pack format identifiers (`hljodleit-bin-v1`, `hljodleit-bin-manifest-v1`) and legacy story chapter filename inference (`inferChapterFromClipId` checking `intro|meadow|pip|bubbles` and `ch1..5`).
- Existing automated coverage: `tests/audio_foundation.test.js`, `tests/engine_voice_player.test.js`.
- Classification: Reusable with a small adapter (injectable `manifestFormat`, `packFormat`, and optional custom `resolvePackIdForClip` callback; already supports authoritative `clipPackMap` manifests without filename inference).

### 1.8 Positioning and Calibration Responsibilities Still in `game/app.js`
- `handleDeviceMotionEvent` / `handleOrientation`: DOM sensor event listeners, compass/gyro heading-source handoff, permission requests, and routing motion samples into `indoorPdr`, `indoorTracker`, practice mode, room mapping, and stride calibration. (Requires separation from game-specific code.)
- `state.player`, `state.parkCenter`, `state.gpsOrigin`, `state.indoorRoom`, `state.indoorRadiusM`, `state.strideM`, `state.personalStrideM`, `state.strideActiveSource`: Shared mutable state object mixing positioning state with creatures, riddles, portal queues, and UI flags. (Requires separation from game-specific code.)
- `enableIndoorMode`, `enableGpsMode`, `enableSimMode`, `recoverForegroundSession`, `setGameRunning`, `restartCurrentHunt`: App lifecycle and mode-switching orchestration coupled directly to DOM banners, SpeechSynthesis, and gameplay targets. (Requires separation via lifecycle adapter.)
- Personal stride calibration workflow (`startStrideCalibration`, `finishStrideCalibration`, `applyAgeProfile` stride defaults) and two-wall room mapping workflow (`startIndoorRoomMapping`, `finishIndoorRoomMapping`): Valuable O&M calibration logic currently interleaved with DOM controls and SoundSeekers preferences. (Requires separation from game-specific code.)
- Creature spawning, riddles, story chapters, Fairytale Portal, collection progress, achievements, and SoundSeekers menus: Inherently specific to SoundSeekers.

---

## 2. Reusability Classification Summary

- Independently reusable today (6 modules):
  1. `engine/pdr-motion.js`
  2. `engine/tracking-confidence.js`
  3. `engine/spatial-geometry.js`
  4. `engine/gps-navigator.js`
  5. `engine/audio-world.js`
  6. `engine/spatial-audio.js`
- Reusable with a small adapter (1 module):
  1. `engine/voice-player.js` (parameterize manifest format strings and legacy clip-routing fallback).
- Requires separation from game-specific code (4 subsystems in `game/app.js`):
  1. Browser sensor & permission adapter (`devicemotion`, `deviceorientation`, `geolocation.watchPosition`).
  2. Personal stride calibration & two-wall room mapping state machines.
  3. Indoor/outdoor session pose container (separating `indoorPose` and `outdoorPose` from `state.player`).
  4. App lifecycle & visibility adapter (`visibilitychange`, `focus`, `pageshow`, pause/resume).
- Inherently specific to SoundSeekers:
  - `game/content.js`, `game/story-content.js`, `game/story-score.js`, `game/rules.js`, `game/i18n.js`, `game/sounds.js`, `game/radar-renderer.js`, and all creature/riddle/portal/collection UI flows in `game/app.js`.

---

## 3. Indoor and Outdoor Positioning Separation Audit

### Current Shared Dependencies in `game/app.js`
1. `state.player` (`x`, `y`, `heading`): Shared mutable object overwritten whenever switching between `indoor`, `gps`, and `sim` modes. Currently protected by `indoorTracker.onModeDeactivated()` / `onModeRestored()` snapshotting.
2. `state.parkCenter`: Shared local origin for indoor room center and outdoor circular area center.
3. `state.gpsOrigin` / `state.gpsAccuracy` / `state.gpsSignalLost`: Outdoor-only state stored on the same flat `state` object; cleared on `enableGpsMode()`.
4. `handleDeviceMotionEvent` and `handleOrientation`: Single window listeners branching inline on `state.mode` (indoor PDR vs outdoor step/motion gating vs compass heading).
5. `state.indoorTrackingConfidence` / `indoorTracker`: Indoor-only confidence state; outdoor GPS uses separate `isGpsReady()` / `state.gpsSignalLost` checks.
6. Boundary state (`state.boundaryOutActive`, `state.lastBoundaryWarnAt`, `state.boundaryNearWarned`): Shared cooldown/alert flags across indoor and outdoor modes.
7. Session lifecycle (`state.running`, `state.sessionConfigured`, `recoverForegroundSession`): Single play/pause flag and visibility handler serving both modes.

### What Should Remain Shared vs Become Independent
- Remain shared:
  - Common read-only pose projection (`{ x, y, headingDeg, mode, confidence, accuracyM, timestampMs, boundaryStatus }`).
  - Orientation sensor listener feed (compass/gyro raw stream) and audio output graph (`SpatialAudio`).
  - Unified accessible feedback event queue (boundary warnings, recovery prompts, audio status).
- Become independent:
  - Separate `IndoorPositioningSession` (owns `pdr`, `trackingController`, `indoorPose`, `roomGeometry`, `strideCalibration`, `indoorBoundaryState`).
  - Separate `OutdoorPositioningSession` (owns `gpsOrigin`, `outdoorPose`, `gpsFilterState`, `routeState`, `outdoorBoundaryState`, `watchId`).
  - Feasibility: High. Because `IndoorTrackingController` already snapshots indoor pose independently, promoting `indoorSession` and `outdoorSession` to peer objects eliminates cross-mode coordinate zeroing by construction and allows switching Indoor -> Outdoor -> Indoor without either session mutating the other's state.

---

## 4. Proposed Minimal Reusable Engine Architecture

### Layer 1: Pure Core Modules (already built)
- `PdrMotion` (`engine/pdr-motion.js`): step detection, Mahony attitude, gyro yaw.
- `TrackingConfidence` (`engine/tracking-confidence.js`): confidence state machine & reference validation.
- `SpatialGeometry` (`engine/spatial-geometry.js`): 2D geometry, projection, bounds, routes.
- `GpsNavigator` (`engine/gps-navigator.js`): GPS filtering, trail guidance, OSM safety.
- `AudioWorld` (`engine/audio-world.js`): boundary evaluation, target placement, ducking.
- `SpatialAudio` (`engine/spatial-audio.js`): Web Audio binaural panner, reverb, tone/buffer primitives.

### Layer 2: Thin Positioning & Calibration Facades (future extraction)
- `CalibrationStore`: pure state model for personal stride (`personalStrideM`, `personalStrideSource`, `strideActiveSource`, preset/age-default separation) and mapped room dimensions.
- `PositioningProvider` common read-only contract:
  - `x` (number, metres East of local reference origin)
  - `y` (number, metres North of local reference origin)
  - `headingDeg` (number, clockwise degrees `0..360`, where `0 = +y` local North/forward)
  - `mode` (`'indoor' | 'outdoor_gps' | 'simulated'`)
  - `confidence` (`'reliable' | 'interrupted' | 'confirm_required' | 'unavailable'`)
  - `accuracyM` (number or `null` — measured GPS horizontal accuracy in metres for outdoor; `null` for indoor dead-reckoning to preserve the distinction between estimated displacement and measured geolocation)
  - `timestampMs` (number, monotonic performance timestamp)
  - `boundaryStatus` (`'inside' | 'near' | 'outside' | 'unknown'`)
- `BrowserSensorAdapter` & `LifecycleAdapter`: thin browser shims wiring `devicemotion`, `deviceorientation`, `geolocation.watchPosition`, and `visibilitychange` into the active positioning session and emitting structured accessible feedback events (`boundary_warning`, `position_confirmation_required`, `sensor_denied`, `audio_interrupted`).

### Coordinate Systems, Units, and Uncertainty
- Local Cartesian plane: right-handed 2D plane in metres (`+x = East / Right`, `+y = North / Forward`), heading clockwise in degrees `[0, 360)`.
- Indoor frame: relative to player-confirmed physical room centre `(0, 0)` and initial heading; displacement is an estimate subject to step-length error and gyro drift (cannot detect real physical obstacles).
- Outdoor frame: local tangent plane projected via `gpsToMeters(lat, lon, gpsOrigin)` from WGS84 latitude/longitude; accuracy is bounded by reported GPS horizontal accuracy `accuracyM`.
- Hybrid indoor/outdoor fusion is intentionally excluded from this architecture; modes remain strictly isolated.

---

## 5. Staged Extraction Roadmap

- Stage 1: Extract `CalibrationState` helper (`personalStrideM`, `strideActiveSource`, preset/age-default rules)
  - Timing: **After first playable alpha** (already tested and working reliably in `game/app.js`).
  - Files affected: new `engine/calibration-state.js`, `index.html`, `game/app.js`.
  - Dependencies: None.
  - Benefits: Cleanly reusable personal stride calibration across apps; removes calibration migration complexity from `game/app.js`.
  - Risks: Low (regression in saved preference migration); mitigated by existing `tests/stride_calibration.test.js`.
  - Complexity: Small.

- Stage 2: Separate `IndoorPositioningSession` and `OutdoorPositioningSession` objects inside `game/app.js`
  - Timing: **After first playable alpha** (before adding any new positioning modes or companion features).
  - Files affected: `game/app.js` (and optional `engine/positioning-session.js`).
  - Dependencies: `engine/pdr-motion.js`, `engine/tracking-confidence.js`, `engine/gps-navigator.js`, `engine/audio-world.js`.
  - Benefits: Eliminates shared `state.player` / `state.parkCenter` mutation across modes; lets outdoor GPS preserve its own origin/route independently of indoor mode.
  - Risks: Medium (many UI and test-harness readers inspect `state.player`); mitigated by keeping `state.player` as a getter/projection backed by the active session and running all 420+ tests.
  - Complexity: Medium.

- Stage 3: Parameterize `engine/voice-player.js` manifest format & clip routing
  - Timing: **Only when a second application requires offline voice packs**.
  - Files affected: `engine/voice-player.js`.
  - Dependencies: `engine/spatial-audio.js`.
  - Benefits: Removes `hljodleit-bin-v1` and legacy story filename assumptions from the reusable voice player.
  - Risks: Low; mitigated by `tests/audio_foundation.test.js`.
  - Complexity: Small.

- Stage 4: Extract `BrowserSensorAdapter` and `LifecycleAdapter`
  - Timing: **Postpone until a second live browser application is actually built**.
  - Files affected: new `engine/browser-sensors.js`, `game/app.js`.
  - Benefits: Reusable iOS Safari / Android Chrome permission, wake-lock, and visibility boilerplate.
  - Risks: Medium (iOS Safari user-gesture audio/permission ordering is sensitive).
  - Complexity: Medium.

---

## 6. Physical Testing Protocol (Real Devices Required)

Automated simulations verify state machines, math, and UI/accessibility contracts, but **cannot** measure real-world sensor noise, physical stride accuracy, or iOS/Android OS suspension behavior. Physical testing must be performed on at least one iOS device (Safari + VoiceOver) and one Android device (Chrome + TalkBack) in an unobstructed, flat, pre-measured indoor space (plus an open outdoor area for transitions):

1. Personal stride & 5-metre walking accuracy:
   - Mark a 5.0 m straight line on the floor with tape. Complete the 5 m calibration walk 3 times at comfortable pace. Record actual step count vs detected step count and computed stride vs `5.0 / actualSteps`.
   - Walk 5.0 m again in gameplay mode (fixed stride vs adaptive stride) and record reported distance error in metres.
2. Straight-line drift:
   - Walk 5.0 m straight while holding the phone naturally (portrait in hand, then flat in palm). Record lateral drift (`x`) and heading drift (`deg`).
3. Quarter (90 deg) and half (180 deg) turns:
   - Stand on a marked cross, turn 90 deg right, 90 deg left, and 180 deg around at slow and normal turning speeds. Record reported heading error vs physical facing direction and verify zero false steps during in-place turns.
4. Returning to the starting point:
   - Walk 2.5 m forward, turn 180 deg, walk 2.5 m back to the start tape. Record residual distance from `(0, 0)` and verify whether Portal delivery / boundary warnings align with physical room walls.
5. Phone orientation differences:
   - Repeat a 3 m walk holding the phone upright at chest height, angled 45 deg, and flat at waist height. Verify step detection consistency and gravity polarity handling.
6. Slow and cautious walking:
   - Repeat a 3 m walk at slow, cautious O&M cane/indoor pace (~1 step per second, gentle footfalls). Record missed-step rate and compare fixed vs adaptive stride behavior.
7. Sensor interruptions & OS backgrounding:
   - Mid-hunt: (a) pause for 5 s while standing still, (b) pause and walk 2 steps, (c) lock screen / switch apps for 20 s and 120 s. Verify whether `devicemotion` halts while locked, whether position confirmation appears on return, and whether VoiceOver/TalkBack focus lands directly on the recovery heading without competing announcements.
8. Indoor and outdoor transitions:
   - Start indoor hunt, walk 1.5 m, switch to Outdoor GPS while running, acquire real GPS fix, walk 15 m, then switch back to Indoor while running and while paused. Verify no coordinate corruption, clean focus/speech on recovery, and smooth re-entry.

# State Ownership

SoundSeekers 2.0 separates ephemeral runtime state, encapsulated persistent storage, and controller-local state.

## Canonical Runtime State Schema (`game/core-state-schema.js`)

- `createInitialGameState(opts)` is the single source of truth declaring all 184 active top-level `state.*` properties.
- Verified dead/write-only legacy keys were removed in Assignment 8D Wave 0 (`gpsHasFix`, `gpsLost`, `gpsLastFixAt`, `hiddenAtMs`, `unobservedMotionWhileSuspended`, `levelCatches`).
- Discrete enums exported alongside the factory: `SESSION_PHASE` (`idle`, `running`, `paused`, `audio_recovery`, `position_recovery`, `intro_choice`) and `ACTIVE_ENCOUNTER` (`none`, `riddle`, `movement`, `portal_escort`).
- Runtime invariant and reset helpers: `assertStateInvariants(targetState, opts?)` validates finite counters, enums, and bounded arrays; `resetDomain(targetState, domainName, opts?)` resets one declared domain cleanly without disturbing others.
- Automated tests `tests/arch_8d_wave6a.test.js` and `tests/arch_8d1_state_and_tap.test.js` enforce zero undeclared writes and exact 15-domain / 184-key coverage.

## Fifteen Explicit State Ownership Domains (`STATE_OWNERSHIP_DOMAINS`)

Every active state key belongs to exactly one domain verified by AST analysis (184 of 184 keys declared, 100% owner compliance, 0 cross-module unowned writes):

- `application` (owner `game/ui-settings.js`, `persisted: false`, `transient_ui_reset`): 19 UI overlay, banner, radar, and share-link transient keys.
- `session` (owner `game/play-modes.js`, `persisted: true`, `reset_runtime_keep_history`): 16 running, mode, onboarding, and intro-hunt keys.
- `gameplay` (owner `game/play-encounter.js`, `persisted: true`, `session_reset_keep_progress`): 22 player, parkCenter, score, level, streak, boundary warning, and Call Home keys. Note: `lastBoundaryWarnAt` is declared in this domain with `ownerModule: game/play-encounter.js`, while its effective runtime writer and primary cooldown reader is `game/play-tick.js` (also read by `engine/gps-navigator.js` and reset by `game/app.js` and `game/play-modes.js`), and it is ephemeral at runtime despite the domain-level `persisted: true` tag.
- `encounter` (owner `game/play-movement.js`, `persisted: false`, `clear_on_stop_or_mode_switch`): 8 active riddle, movement challenge, beckon, and headset timestamp keys.
- `creature` (owner `game/play-spawn.js`, `persisted: false`, `clear_on_round_reset`): 5 targets, pending respawns, carried creatures, and call-throttle keys.
- `portal` (owner `game/play-portal.js`, `persisted: false`, `clear_on_round_reset`): 7 portal delivery, beacon, deferred respawn, and chapter-unlock announcement keys.
- `tutorial` (owner `game/flow-tutorial.js`, `persisted: false`, `clear_on_tutorial_exit`): 4 tutorial step, timer, pending action, and start distance keys.
- `adventure` (owner `game/session-outdoor.js`, `persisted: true`, `persist_area_definitions`): 14 OSM, custom zone, linear route, indoor room, safe spots, radii, and portal override keys.
- `audio` (owner `game/audio-director.js`, `persisted: false`, `clear_on_audio_teardown`): 10 audio recovery, chorus, media metadata, voice sequence, breeze, and WakeLock keys.
- `sensor` (owner `game/play-sensors.js`, `persisted: false`, `clear_on_sensor_restart`): 23 permissions, orientation/compass/gyro timestamps, offsets, watchdog anchors, and stride calibration keys.
- `tracking` (owner `game/play-modes.js`, `persisted: false`, `clear_on_tracking_restart`): 22 GPS origin/accuracy/observation/recovery/filter keys and `indoorTrackingConfidence`.
- `accessibility` (owner `game/ui-settings-bindings.js`, `persisted: true`, `persist_user_prefs`): 12 CVI, display, direction/distance style, headset mode, visibility toggles, and tone style keys.
- `preferences` (owner `game/ui-settings-bindings.js`, `persisted: true`, `persist_user_prefs`): 16 language, difficulty, age profile, active count, turn/step/heading, movement/riddle toggles, walk goal, and stride keys.
- `persistence` (owner `game/app.js`, `persisted: true`, `persist_durable_records`): 5 personal stride measurement and used riddle/movement history keys.
- `diagnostics` (owner `game/play-encounter.js`, `persisted: false`, `clear_on_session_reset`): 1 key (`om`) holding bounded O&M session efficiency and event arrays.

## Persistent Storage (`game/storage.js`)

All 14 persistent `localStorage` keys are owned exclusively by `game/storage.js` under `HljodleitStorage.KEYS` (plus the transient boot probe `__soundseekers_storage_probe_v1__`):

- `soundseekers_collection_v1`: discovered creature counts, total discoveries, and portal deliveries.
- `soundseekers_routes_v1`: saved circular routes (max 8).
- `soundseekers_custom_zones_v1`: saved custom GPS polygons (max 12).
- `soundseekers_linear_routes_v1`: saved linear/trail GPS routes (max 12).
- `soundseekers_indoor_rooms_v1`: saved calibrated indoor rectangular rooms (max 8).
- `soundseekers_prefs_v1`: schema v3 user preferences (`PREFS_SCHEMA_VERSION = 3`).
- `soundseekers_score_v1`: monotonic best score, best level, and star tokens.
- `soundseekers_osm_cache_v1`: bounded OSM preset cache (max 4 entries; evicted first on `QuotaExceededError`).
- `soundseekers_used_riddles_v1`: recently used riddle IDs per creature (max 120).
- `soundseekers_used_movement_v1`: recently used movement challenge IDs per bucket (max 120).
- `soundseekers_practice_progress_v1`: Learn to Play exercise completion history.
- `soundseekers_story_progress_v1`: story unlocks, chapters, checkpoints, and v2 migration metadata.
- `soundseekers_pending_report_v1`: queued privacy-scrubbed `safe-v2` bug reports (max 5, non-evicting; empty queue removes key cleanly).
- `soundseekers_local_notes_v1`: strictly local free-text tester notes (never transmitted, max 10).

## Corrupt-Data Quarantine and Error Reporting

- All 12 persistent JSON loaders (`loadCollection`, `loadLocalNotes`, `loadPendingReports`, `loadPracticeProgress`, `loadPrefsRaw`, `loadSavedCustomZones`, `loadSavedIndoorRooms`, `loadSavedLinearRoutes`, `loadSavedRoutes`, `loadScoreRecord`, `loadStoryProgress`, `loadUsedIdMap`) preserve corrupt raw payloads under `<key>__corrupt_backup` via `quarantineCorruptValue()` and invoke the optional `onCorruptRead` hook before returning safe defaults.
- Optional `onError(op, key, err)` hook reports `clearOwnKeys`, `flushPendingWrites` retry, and `safeSet` retry failures into `recordDiag('storage', ...)`.
- `game/ops-bug-reporter.js` routes pending report persistence through `storage.loadPendingReports()` / `savePendingReports()` rather than raw `safeStore`.
- Calling `storage.reset()` or `storage.dispose()` clears only the in-memory `memCache` and `dirtyKeys` without deleting durable `localStorage` data.
- Remaining direct store access sites outside `storage.js`: `game/app.js` checks `typeof localStorage !== 'undefined'` before passing it to `createStorage()` (while `game/storage.js` performs the `__soundseekers_storage_probe_v1__` probe); `game/ops-lifecycle.js` (`performCleanUpdateAndReset`) iterates and removes owned `localStorage` keys directly; `engine/gps-navigator.js` accepts a generic `storage` parameter for OSM cache reads/writes.

## Stride Calibration State Distinction

- `strideActiveSource` distinguishes `age_default`, `preset`, `manual`, and `calibrated`.
- `personalStrideM` and `personalStrideSource` persist independently of the active preset so selecting a preset or changing age profiles never destroys an established personal calibration.

## Controller-Local Ephemeral State

- `game/ops-lifecycle.js`: owns `cleanUpdateInProgress` and `activeOfflinePrep*` variables, reset cleanly in `reset()`.
- `game/ui-settings-bindings.js`: owns `checkUpdateInProgress` and `updateStatusFlip` at module scope.
- `game/ui-gameplay-bindings.js`: owns swipe/touch gesture tracking state inside its binder closure.
- `game/audio-recovery.js`: owns audio recovery banner and blocking state.
- `engine/tracking-confidence.js`: owns authoritative indoor confidence, interruption flags, and pending recovery evidence.

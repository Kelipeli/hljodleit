# State Ownership

SoundSeekers 2.0 separates ephemeral runtime state, encapsulated persistent storage, and controller-local state.

## Canonical Runtime State Schema (`game/core-state-schema.js`)

- `createInitialGameState(opts)` is the single source of truth declaring all 184 active top-level `state.*` properties.
- Verified dead/write-only legacy keys were removed in Assignment 8D Wave 0 (`gpsHasFix`, `gpsLost`, `gpsLastFixAt`, `hiddenAtMs`, `unobservedMotionWhileSuspended`, `levelCatches`).
- Automated regression test `tests/arch_8d_wave6a.test.js` asserts zero undeclared `state.<key> =` writes across every file in `game/*.js`.
- Discrete enums exported alongside the factory: `SESSION_PHASE` (`idle`, `running`, `paused`, `audio_recovery`, `position_recovery`, `intro_choice`) and `ACTIVE_ENCOUNTER` (`none`, `riddle`, `movement`, `portal_escort`).
- Known frozen-analyzer note: `architecture-lab-8d/arch-analyzer.mjs` line 156 only scans `game/app.js` for a literal `const state = {` block and does not follow `CoreStateSchemaMod.createInitialGameState(...)`. We deliberately kept `game/core-state-schema.js` as the single source of truth rather than duplicating 184 keys into `game/app.js`.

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
- `soundseekers_pending_report_v1`: queued privacy-scrubbed `safe-v2` bug reports (max 5, non-evicting).
- `soundseekers_local_notes_v1`: strictly local free-text tester notes (never transmitted, max 10).

## Corrupt-Data Quarantine

- Every persistent JSON loader (`loadScoreRecord`, `loadPrefsRaw`, `loadCollection`, `loadSavedRoutes`, `loadSavedCustomZones`, `loadSavedLinearRoutes`, `loadSavedIndoorRooms`, `loadPracticeProgress`, `loadUsedIdMap`, `loadLocalNotes`, `loadPendingReports`) preserves corrupt raw payloads under `<key>__corrupt_backup` via `quarantineCorruptValue()` and invokes the optional `onCorruptRead` hook before returning safe defaults.
- Calling `storage.reset()` or `storage.dispose()` clears only the in-memory `memCache` and `dirtyKeys` without deleting durable `localStorage` data.
- `game/app.js` no longer contains any duplicate `'soundseekers_pending_report_v1'` string literal; it references `window.HljodleitStorage.KEYS.PENDING_REPORT`.
- Remaining direct store access sites outside `storage.js`: `game/app.js` performs the initial `localStorage` probe before constructing `storage`; `game/ops-lifecycle.js` (`performCleanUpdateAndReset`) iterates and removes owned `localStorage` keys directly; `game/ops-bug-reporter.js` accesses `safeStore` (`storage.rawStore`) directly for the pending bug report queue; `engine/gps-navigator.js` reads/writes the OSM cache via `safeStore`.

## Stride Calibration State Distinction

- `strideActiveSource` distinguishes `age_default`, `preset`, `manual`, and `calibrated`.
- `personalStrideM` and `personalStrideSource` persist independently of the active preset so selecting a preset or changing age profiles never destroys an established personal calibration.

## Controller-Local Ephemeral State

- `game/ops-lifecycle.js`: owns `cleanUpdateInProgress` and `activeOfflinePrep*` variables, reset cleanly in `reset()`.
- `game/ui-settings-bindings.js`: owns `checkUpdateInProgress` and `updateStatusFlip` at module scope.
- `game/ui-gameplay-bindings.js`: owns swipe/touch gesture tracking state inside its binder closure.
- `game/audio-recovery.js`: owns audio recovery banner and blocking state.
- `engine/tracking-confidence.js`: owns authoritative indoor confidence, interruption flags, and pending recovery evidence.

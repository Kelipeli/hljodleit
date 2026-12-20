# Module Index

Complete index of every JavaScript file loaded by `index.html` after Assignment 8D.1 Wave E3 (54 core modules plus 3 static data files, totaling 43,939 core lines and 40,800 core code lines; max own cyclomatic complexity reported per file).

## Layer 2: Reusable Engine (`engine/`, 11 files)

- `engine/audio-world.js` (1,206 lines, 1,133 code lines, max CC 189): creature wandering, permitted-area enforcement, and safe placement. Math frozen; no `dispose()` needed.
- `engine/calibration-controller.js` (157 lines, 133 code lines, max CC 16, `reset`/`dispose`): room dimension validation and stride calibration bounds.
- `engine/gps-navigator.js` (1,212 lines, 1,079 code lines, max CC 182): outdoor GPS filtering, recovery state machine, and Overpass/OSM fetch/cache. Math frozen; no `dispose()` needed.
- `engine/indoor-session.js` (184 lines, 156 code lines, max CC 7, `reset`/`dispose`): indoor boundary checks, soft step clamping, motion-gap recording, and pure watchdog patch helpers.
- `engine/outdoor-session.js` (118 lines, 98 code lines, max CC 26, `reset`/`dispose`): outdoor readiness evaluation, OSM radius capping, and offline-pack thresholds.
- `engine/pdr-motion.js` (1,520 lines, 1,378 code lines, max CC 280, `reset`/`dispose`): indoor and legacy outdoor pedestrian dead-reckoning engine (validated math frozen; `Mahony6AxisGravity` adapted from Sensor Zoo under MIT license).
- `engine/sensor-provider.js` (167 lines, 141 code lines, max CC 10, `reset`/`dispose`): symmetric motion and orientation listener attachment/detachment, live-wired via `game/play-sensors.js`.
- `engine/spatial-audio.js` (568 lines, 503 code lines, max CC 20, `dispose`): `HeadShadowPanner`, soft reverb, LRU buffer cache, audio graph builder, haptic helper, and `base64ToArrayBuffer` with optional `onError` hook.
- `engine/spatial-geometry.js` (1,042 lines, 947 code lines, max CC 60): coordinate conversion, polygon containment, safe interior points, and relative-meter share-link codec. Math frozen.
- `engine/tracking-confidence.js` (616 lines, 549 code lines, max CC 13, `reset`/`dispose`): centralized indoor tracking confidence controller. Math frozen.
- `engine/voice-player.js` (1,260 lines, 1,161 code lines, max CC 24, `reset`/`dispose`): binary pack loader, SHA-256 verification, Web Audio / HTMLAudio playback queue, generalized `ch[1-9]\d*` chapter inference, and preemption guards.

## Layer 1: Composition Root, State, and Data (`game/`)

- `game/app.js` (4,530 lines, 4,253 code lines, max CC 24): thin composition root wiring controllers, `loadPrefs()`/`savePrefs()`, live `eventTap` emission, boot sequencing, TDZ-safe `_diagSink`, `appListenerRegistry`, and thin forwarders.
- `game/core-event-tap.js` (161 lines, 108 code lines, max CC 11, `reset`/`dispose`): live read-only event tap seam with canonical `EVENT_TYPES`, zero-subscriber fast path, and cycle-safe cross-realm plain-object payload freezing.
- `game/core-state-schema.js` (639 lines, 557 code lines, max CC 12): canonical state schema declaring all 184 active `state.*` keys, 15 `STATE_OWNERSHIP_DOMAINS`, `assertStateInvariants`, `resetDomain`, and `SESSION_PHASE` / `ACTIVE_ENCOUNTER` enums.
- `game/storage.js` (1,086 lines, 990 code lines, max CC 17, `reset`/`dispose`): owns all 14 persistent `localStorage` keys, 12 corrupt-JSON quarantine loaders, quota eviction, optional `onError` callback, `STORY_MILESTONES_BY_AGE`, and generalized `KNOWN_CHAPTER_RE`.
- `game/diagnostics.js` (103 lines, 86 code lines, max CC 14, `reset`/`dispose`): bounded ring-buffer diagnostic logger with decomposed `formatReport()`.
- `game/content.js` (1,092 lines, 1,073 code lines, max CC 8): creatures, facts, movement challenges, hints, storybook metadata, and OSM presets.
- `game/rules.js` (436 lines, 390 code lines, max CC 22): level progression, scoring, timers, data-driven `DIFFICULTY_ORDER` / `DIFFICULTY_PROFILES`, `getDifficultyConfig`, `resolveRiddleDifficulty`, and profile-driven `computeActiveLevelRules`.
- `game/i18n.js` (3,483 lines, 3,475 code lines, max CC 8): trilingual `is`/`en`/`da` UI strings and manual copy.
- `game/story-content.js` (2,958 lines, 2,955 code lines): interactive fairytale story bank and chapter branching data.
- `game/oskjuhlid-paths.js` (15 lines, 9 code lines, data file): offline Öskjuhlíð trail geometry.
- `game/raudavatn-paths.js` (15 lines, 9 code lines, data file): offline Rauðavatn trail geometry.
- `game/story-score.js` (41 lines, 39 code lines, data file): embedded acoustic story score cues (credits in `STORY_SOUND_CREDITS.txt`).

## Layer 1: Audio, Onboarding, and Session Adapters (`game/`)

- `game/audio-director.js` (606 lines, 559 code lines, max CC 19, `reset`/`dispose`): Web Audio resume, media-session anchor, symmetric WakeLock listener cleanup, diagnostic reporting on bus-gain/resume-wait/media-anchor failures, and `speakSystem()` routing.
- `game/audio-creatures.js` (339 lines, 313 code lines, max CC 22, `reset`/`dispose`): creature SFX decoding with timeouts and spatial playback helpers.
- `game/audio-recovery.js` (125 lines, 106 code lines, max CC 21, `reset`/`dispose`): audio interruption detection, blocking flags, and recovery banner state.
- `game/sounds.js` (789 lines, 716 code lines, max CC 11): synthesized sound effects and acoustic chimes.
- `game/flow-onboarding.js` (303 lines, 274 code lines, max CC 21, `reset`/`dispose` noop forwarder): first-run welcome card, Quick Setup, and intro hunt progression.
- `game/flow-tutorial.js` (300 lines, 264 code lines, max CC 15, `reset`/`dispose`): interactive 4-step indoor/outdoor tutorial state machine.
- `game/session-indoor.js` (488 lines, 450 code lines, max CC 21, `reset`/`dispose`): indoor calibration, room mapping, and tracking-confidence UI adapter.
- `game/session-outdoor.js` (534 lines, 485 code lines, max CC 19, `reset`/`dispose`): outdoor GPS status, OSM preset lifecycle, and outdoor recovery adapter.

## Layer 1: Gameplay Controllers (`game/`)

- `game/play-spawn.js` (598 lines, 531 code lines, max CC 17, `reset`/`dispose` noop forwarder): creature spawning, safe-spot avoidance, respawn scheduling, and injected `schedTimeout` cleanup.
- `game/play-riddle.js` (454 lines, 405 code lines, max CC 22, `reset`/`dispose`): riddle presentation, answer evaluation, retry scurries, and tracked choice listener cleanup.
- `game/play-movement.js` (354 lines, 311 code lines, max CC 24, `reset`/`dispose` noop forwarder): movement challenges, calm-mode filtering, and step/turn recognition.
- `game/play-portal.js` (498 lines, 439 code lines, max CC 22, `reset`/`dispose` noop forwarder): carrying capacity, home portal radius, escort guidance, and delivery scoring.
- `game/play-encounter.js` (749 lines, 679 code lines, max CC 22, `reset`/`dispose` noop forwarder): interact/catch flow, manual beckon lure, and escape handling.
- `game/play-tick.js` (784 lines, 703 code lines, max CC 21, `reset`/`dispose`): zero-allocation class-free frame pipeline (Challenger D) with pure classifiers, watchdogs, boundary warnings (with diagnostic reporting), wandering, and sensor status updates.
- `game/play-controls.js` (659 lines, 595 code lines, max CC 25, `reset`/`dispose` noop forwarder): sim controls, Call Home toggle, headset actions, restart, and exit hunt.
- `game/play-sensors.js` (696 lines, 610 code lines, max CC 30, `reset`/`dispose`): iOS/Android permissions, tilt-compensated heading cache, orientation and motion routers, and live `SensorProvider` integration.
- `game/play-modes.js` (900 lines, 837 code lines, max CC 24, `reset`/`dispose` noop forwarder): Indoor, Outdoor GPS, and Simulation mode transitions.
- `game/play-custom-zone.js` (528 lines, 485 code lines, max CC 23, `reset`/`dispose`): custom walked GPS perimeter recording and tracked row listener teardown.
- `game/play-linear-route.js` (493 lines, 456 code lines, max CC 19, `reset`/`dispose`): linear/trail GPS route recording, turn detection, and tracked row listener teardown.

## Layer 1: Learning, Story, Operations, and UI (`game/`)

- `game/learn-audio-practice.js` (1,506 lines, 1,429 code lines, max CC 26, `reset`/`dispose`): audio readiness tracking and isolated practice exercises with tracked symmetric listener teardown.
- `game/learn-hub-controller.js` (1,568 lines, 1,477 code lines, max CC 29, `reset`/`dispose`): Learn to Play hub, skill progress, and What Did I Just Hear with tracked symmetric listener teardown.
- `game/story-player.js` (927 lines, 854 code lines, max CC 23, `reset`/`dispose`): branching fairytale story player, checkpoints, character reactions, and tracked symmetric listener teardown.
- `game/ops-bug-reporter.js` (450 lines, 389 code lines, max CC 12, `reset`/`dispose`): privacy-scrubbed `safe-v2` bug reporting routed through `storage.loadPendingReports`/`savePendingReports` with symmetric listener/timer teardown.
- `game/ops-share-links.js` (337 lines, 306 code lines, max CC 21, `reset`/`dispose`): relative-meter share link export, import, and Web Share/clipboard fallback.
- `game/ops-dev-bridge.js` (223 lines, 194 code lines, max CC 27, `reset`/`dispose`): O&M CSV/text builder, buffered logs, and privacy-allowlisted diagnostics sanitizer.
- `game/ops-lifecycle.js` (426 lines, 375 code lines, max CC 23, `reset`/`dispose`): diagnostics report builder, Clean Update/data wipe (with cache/SW/reload diagnostics), and offline audio pack warming.
- `game/ops-dev-api.js` (905 lines, 889 code lines, max CC 29, `reset`/`dispose`): dev-only `window.__SOUNDSEEKERS_DEV__` deterministic simulation API including `subscribeEvents` (hidden in production).
- `game/ui-a11y.js` (471 lines, 414 code lines, max CC 19, `reset`/`dispose`): `createListenerRegistry()`, live-region routing, modal isolation, and focus restoration.
- `game/ui-hud.js` (891 lines, 829 code lines, max CC 28, `reset`/`dispose`): HUD, collection grid, storybook UI, and CVI focus view rendering with tracked symmetric listener teardown.
- `game/ui-language.js` (634 lines, 600 code lines, max CC 22, `reset`/`dispose`): dynamic trilingual label application across all views via narrow `dom` port.
- `game/ui-settings.js` (434 lines, 390 code lines, max CC 15, `reset`/`dispose`): age profiles, stride presets, tone style, and settings synchronization.
- `game/ui-gameplay-bindings.js` (484 lines, 439 code lines, max CC 18, `reset`/`dispose`): gameplay/tab/touch/sensor/headset listeners registered via isolated `ListenerRegistry`.
- `game/ui-settings-bindings.js` (1,531 lines, 1,447 code lines, max CC 30, `reset`/`dispose`): settings/mode/OSM/recovery/welcome listeners via isolated `ListenerRegistry`, narrow `dom`/`a11y` ports, and labeled diagnostic update checks.
- `game/radar-renderer.js` (417 lines, 385 code lines, max CC 21): optional visual radar canvas renderer for sighted helpers.

# Module Index

Complete index of every JavaScript file loaded by `index.html` after Assignment 8D Wave 6D (54 core modules plus 3 static data files, totaling 42,395 core lines and 39,636 core code lines).

## Layer 2: Reusable Engine (`engine/`, 11 files)

- `engine/audio-world.js` (1,206 lines, 1,133 code lines, max CC 222): creature wandering, permitted-area enforcement, and safe placement. Math frozen; no `dispose()` needed.
- `engine/calibration-controller.js` (157 lines, 133 code lines, max CC 16, `reset`/`dispose`): room dimension validation and stride calibration bounds.
- `engine/gps-navigator.js` (1,212 lines, 1,079 code lines, max CC 182): outdoor GPS filtering, recovery state machine, and Overpass/OSM fetch/cache. Math frozen; no `dispose()` needed.
- `engine/indoor-session.js` (143 lines, 119 code lines, max CC 7, `reset`/`dispose`): indoor boundary checks, soft step clamping, and motion-gap recording.
- `engine/outdoor-session.js` (118 lines, 98 code lines, max CC 3, `reset`/`dispose`): outdoor readiness evaluation, OSM radius capping, and offline-pack thresholds.
- `engine/pdr-motion.js` (1,520 lines, 1,378 code lines, max CC 15, `reset`/`dispose`): indoor and legacy outdoor pedestrian dead-reckoning engine.
- `engine/sensor-provider.js` (149 lines, 127 code lines, max CC 3, `reset`/`dispose`): symmetric motion and orientation listener attachment/detachment.
- `engine/spatial-audio.js` (564 lines, 499 code lines, max CC 22, `dispose`): `HeadShadowPanner`, soft reverb, LRU buffer cache, audio graph builder, and haptic helper.
- `engine/spatial-geometry.js` (1,042 lines, 947 code lines, max CC 50): coordinate conversion, polygon containment, safe interior points, and relative-meter share-link codec.
- `engine/tracking-confidence.js` (616 lines, 549 code lines, max CC 12, `reset`/`dispose`): centralized indoor tracking confidence controller.
- `engine/voice-player.js` (1,102 lines, 1,035 code lines, max CC 566, `reset`/`dispose`): binary pack loader, SHA-256 verification, Web Audio / HTMLAudio playback queue, and preemption guards.

## Layer 1: Composition Root, State, and Data (`game/`)

- `game/app.js` (4,993 lines, 4,722 code lines, max CC 186, `reset`/`dispose` references): thin composition root wiring controllers, `loadPrefs()`/`savePrefs()`, boot sequencing, and thin forwarders.
- `game/core-event-tap.js` (101 lines, 63 code lines, max CC 21, `reset`/`dispose`): read-only zero-allocation event tap seam.
- `game/core-state-schema.js` (336 lines, 298 code lines, max CC 7): canonical state schema declaring all 184 active `state.*` keys plus `SESSION_PHASE` and `ACTIVE_ENCOUNTER` enums.
- `game/storage.js` (999 lines, 918 code lines, max CC 379, `reset`/`dispose`): owns all 14 persistent `localStorage` keys with corrupt-JSON quarantine and quota eviction.
- `game/diagnostics.js` (92 lines, 78 code lines, max CC 48, `reset`/`dispose`): bounded ring-buffer diagnostic logger with `formatReport()`.
- `game/content.js` (1,092 lines, 1,073 code lines, max CC 13): creatures, facts, movement challenges, hints, and OSM presets.
- `game/rules.js` (398 lines, 357 code lines, max CC 36): level progression, scoring, timers, and difficulty rules.
- `game/i18n.js` (3,483 lines, 3,475 code lines): trilingual `is`/`en`/`da` UI strings and manual copy.
- `game/story-content.js` (2,958 lines, 2,955 code lines): interactive fairytale story bank and chapter branching data.
- `game/oskjuhlid-paths.js` (15 lines, data file): offline Öskjuhlíð trail geometry.
- `game/raudavatn-paths.js` (15 lines, data file): offline Rauðavatn trail geometry.
- `game/story-score.js` (41 lines, data file): acoustic story score cues.

## Layer 1: Audio, Onboarding, and Session Adapters (`game/`)

- `game/audio-director.js` (541 lines, 502 code lines, max CC 7, `reset`/`dispose`): Web Audio resume, media-session anchor, and `speakSystem()` routing.
- `game/audio-creatures.js` (339 lines, 313 code lines, max CC 6, `reset`/`dispose`): creature SFX decoding with timeouts and spatial playback helpers.
- `game/audio-recovery.js` (125 lines, 106 code lines, max CC 6, `reset`/`dispose`): audio interruption detection, blocking flags, and recovery banner state.
- `game/sounds.js` (786 lines, 718 code lines, max CC 174): synthesized sound effects and acoustic chimes.
- `game/flow-onboarding.js` (280 lines, 255 code lines, max CC 4, `reset`/`dispose`): first-run welcome card, Quick Setup, and intro hunt progression.
- `game/flow-tutorial.js` (272 lines, 243 code lines, max CC 31, `reset`/`dispose`): interactive 4-step indoor/outdoor tutorial state machine.
- `game/session-indoor.js` (461 lines, 430 code lines, max CC 36, `reset`/`dispose`): indoor calibration, room mapping, and tracking-confidence UI adapter.
- `game/session-outdoor.js` (483 lines, 448 code lines, max CC 38, `reset`/`dispose`): outdoor GPS status, OSM preset lifecycle, and outdoor recovery adapter.

## Layer 1: Gameplay Controllers (`game/`)

- `game/play-spawn.js` (586 lines, 527 code lines, max CC 47, `reset`/`dispose`): creature spawning, safe-spot avoidance, and respawn scheduling.
- `game/play-riddle.js` (409 lines, 361 code lines, max CC 25, `reset`/`dispose`): riddle presentation, answer evaluation, and retry scurries.
- `game/play-movement.js` (360 lines, 318 code lines, max CC 38, `reset`/`dispose`): movement challenges, calm-mode filtering, and step/turn recognition.
- `game/play-portal.js` (473 lines, 420 code lines, max CC 11, `reset`/`dispose`): carrying capacity, home portal radius, escort guidance, and delivery scoring.
- `game/play-encounter.js` (681 lines, 628 code lines, max CC 120, `reset`/`dispose`): interact/catch flow, manual beckon lure, and escape handling.
- `game/play-tick.js` (736 lines, 663 code lines, max CC 437, `reset`/`dispose`): periodic simulation tick, watchdogs, boundary warnings, wandering, and sensor status updates.
- `game/play-controls.js` (588 lines, 532 code lines, max CC 79, `reset`/`dispose`): sim controls, Call Home toggle, headset actions, restart, and exit hunt.
- `game/play-sensors.js` (588 lines, 521 code lines, max CC 158, `reset`/`dispose`): iOS/Android permissions, tilt-compensated heading cache, orientation and motion routers.
- `game/play-modes.js` (866 lines, 823 code lines, max CC 1, `reset`/`dispose`): Indoor, Outdoor GPS, and Simulation mode transitions.
- `game/play-custom-zone.js` (472 lines, 432 code lines, max CC 38, `reset`/`dispose`): flattened custom walked GPS perimeter recording and management.
- `game/play-linear-route.js` (441 lines, 405 code lines, max CC 28, `reset`/`dispose`): flattened linear/trail GPS route recording and turn detection.

## Layer 1: Learning, Story, Operations, and UI (`game/`)

- `game/learn-audio-practice.js` (1,447 lines, 1,379 code lines, max CC 50, `reset`/`dispose`): flattened audio readiness tracking and isolated practice exercises (note: internal raw listeners not yet detached in `dispose()`).
- `game/learn-hub-controller.js` (1,547 lines, 1,476 code lines, max CC 123, `reset`/`dispose`): flattened Learn to Play hub, skill progress, and What Did I Just Hear (internal raw listeners not yet detached in `dispose()`).
- `game/story-player.js` (861 lines, 794 code lines, max CC 47, `reset`/`dispose`): flattened branching fairytale story player, checkpoints, and character reactions (internal raw listeners not yet detached in `dispose()`).
- `game/ops-bug-reporter.js` (367 lines, 323 code lines, max CC 157, `reset`/`dispose`): privacy-scrubbed `safe-v2` bug reporting and non-evicting offline queue.
- `game/ops-share-links.js` (344 lines, 316 code lines, max CC 11, `reset`/`dispose`): flattened relative-meter share link export, import, and Web Share/clipboard fallback.
- `game/ops-dev-bridge.js` (221 lines, 192 code lines, max CC 27, `reset`/`dispose`): O&M CSV/text builder, buffered logs, and privacy-allowlisted diagnostics sanitizer.
- `game/ops-lifecycle.js` (358 lines, 319 code lines, max CC 86, `reset`/`dispose`): diagnostics report builder, Clean Update/data wipe, and offline audio pack warming.
- `game/ops-dev-api.js` (904 lines, 888 code lines, max CC 184, `reset`/`dispose`): dev-only `window.__soundseekersDev` deterministic simulation API (hidden in production).
- `game/ui-a11y.js` (454 lines, 408 code lines, max CC 207, `reset`/`dispose`): `createListenerRegistry()`, live-region routing, modal isolation, and focus restoration.
- `game/ui-hud.js` (769 lines, 725 code lines, max CC 59, `reset`/`dispose`): flattened HUD, collection grid, storybook UI, and CVI focus view rendering.
- `game/ui-language.js` (587 lines, 562 code lines, max CC 49, `reset`/`dispose`): flattened dynamic trilingual label application across all views.
- `game/ui-settings.js` (405 lines, 365 code lines, max CC 45, `reset`/`dispose`): flattened age profiles, stride presets, tone style, and settings synchronization.
- `game/ui-gameplay-bindings.js` (484 lines, 439 code lines, max CC 145, `reset`/`dispose`): 46 gameplay/tab/touch/sensor/headset listeners registered via `ListenerRegistry`.
- `game/ui-settings-bindings.js` (1,506 lines, 1,436 code lines, max CC 127, `reset`/`dispose`): 159 settings/mode/OSM/recovery/welcome listeners decomposed into 6 section binders via `ListenerRegistry`.
- `game/radar-renderer.js` (355 lines, 317 code lines, max CC 122): optional visual radar canvas renderer for sighted helpers.

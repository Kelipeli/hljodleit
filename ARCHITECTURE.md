# SoundSeekers 2.0 Architecture

SoundSeekers 2.0 uses a flat two-tier UMD architecture (ADR-001) designed to run without a bundler, with zero external runtime dependencies, and with full compatibility for the single-file offline builder `embed_audio.py`.

## Goals and Constraints

- Zero build step: every module loads directly via `<script src="engine/...js">` or `<script src="game/...js">` tags in `index.html`, and also exports cleanly via CommonJS for Node.js tests.
- Single-file compatibility: `embed_audio.py` inlines every local script tag in `index.html` into a standalone offline HTML bundle. Keeping modules flat inside `engine/` and `game/` preserves that contract cleanly.
- Accessibility first: phone-first, zero-keyboard interaction across Icelandic (`is`), English (`en`), and Danish (`da`), with strict VoiceOver and TalkBack focus isolation.
- Reusable core: Layer-2 engine modules stay free of gameplay stories, creatures, and scoring, and run directly inside Node.js without `document` or `localStorage`.

## Two-Tier Layering

### Layer 2: Reusable Engine (`engine/`)

Eleven standalone modules provide pure movement, geometry, filtering, tracking confidence, spatial audio, and voice-pack infrastructure:

- `engine/audio-world.js` (1,206 lines): wandering dynamics, permitted-area clamping, and safe placement (math frozen).
- `engine/calibration-controller.js` (157 lines): room dimension validation and stride calibration bounds.
- `engine/gps-navigator.js` (1,212 lines): GPS filtering, recovery confirmation, Overpass/OSM preset fetch and cache (math frozen).
- `engine/indoor-session.js` (184 lines): indoor bounds checks, soft step clamping, motion-gap recording, and pure watchdog patch helpers.
- `engine/outdoor-session.js` (118 lines): outdoor readiness evaluation, OSM radius capping, and offline-pack thresholds.
- `engine/pdr-motion.js` (1,520 lines): indoor and legacy outdoor pedestrian dead-reckoning (PDR) step and heading engine (math frozen).
- `engine/sensor-provider.js` (167 lines): symmetric motion/orientation listener attachment, detachment, and heading helpers (live-wired via `game/play-sensors.js`).
- `engine/spatial-audio.js` (568 lines): `HeadShadowPanner` (ITD, ILD, head-shadow LPF, pinna filter), soft reverb, LRU buffer cache, audio graph builder, haptic helper, and `base64ToArrayBuffer` with optional `onError`.
- `engine/spatial-geometry.js` (1,042 lines): coordinate conversion, polygon containment, safe interior points, and relative-meter share-link codec (math frozen).
- `engine/tracking-confidence.js` (616 lines): centralized indoor tracking confidence state machine across pause, backgrounding, and mode switches (math frozen).
- `engine/voice-player.js` (1,260 lines): binary pack loader, SHA-256 verification, Web Audio / HTMLAudio playback queue, generalized `ch[1-9]\d*` chapter inference, and speech preemption guards.

### Layer 1: Application Core, Domain Controllers, and UI (`game/`)

Forty-three core application modules plus three small static data files (`game/oskjuhlid-paths.js`, `game/raudavatn-paths.js`, `game/story-score.js`) live directly in `game/`:

- Composition root: `game/app.js` (4,530 lines, down 77.5% from the 20,091-line baseline `acf8473`, representing 10.42% of total core code lines). Owns script wiring, `loadPrefs()`/`savePrefs()`, live `eventTap` emission, `appListenerRegistry`, TDZ-safe `_diagSink`, boot sequencing, and thin top-level forwarders.
- State and seams: `game/core-state-schema.js` (single source of truth declaring all 184 active `state.*` keys across 15 `STATE_OWNERSHIP_DOMAINS`), `game/core-event-tap.js` (live read-only event tap seam with cycle-safe cross-realm payload freezing), `game/storage.js` (all 14 persistent `localStorage` keys with 12 corrupt-JSON quarantine loaders and optional `onError`), and `game/diagnostics.js`.
- Static content and rules: `game/content.js`, `game/rules.js` (data-driven `DIFFICULTY_ORDER` / `DIFFICULTY_PROFILES`), `game/i18n.js`, `game/story-content.js`.
- Audio and onboarding controllers: `game/audio-director.js`, `game/audio-creatures.js`, `game/audio-recovery.js`, `game/sounds.js`, `game/flow-onboarding.js`, `game/flow-tutorial.js`.
- Session adapters: `game/session-indoor.js`, `game/session-outdoor.js`.
- Gameplay controllers: `game/play-spawn.js`, `game/play-riddle.js`, `game/play-movement.js`, `game/play-portal.js`, `game/play-encounter.js`, `game/play-tick.js` (zero-allocation class-free frame pipeline, max CC 21), `game/play-controls.js`, `game/play-sensors.js`, `game/play-modes.js`, `game/play-custom-zone.js`, `game/play-linear-route.js`.
- Learning and story: `game/learn-audio-practice.js`, `game/learn-hub-controller.js`, `game/story-player.js`.
- Operations and dev tooling: `game/ops-bug-reporter.js`, `game/ops-share-links.js`, `game/ops-dev-bridge.js`, `game/ops-lifecycle.js`, `game/ops-dev-api.js`.
- UI and accessibility: `game/ui-a11y.js` (including `createListenerRegistry()`), `game/ui-hud.js`, `game/ui-language.js`, `game/ui-settings.js`, `game/ui-gameplay-bindings.js`, `game/ui-settings-bindings.js`, `game/radar-renderer.js`.

## Dependency Direction and Boot Sequence

- `index.html` loads 57 external `<script>` tags (plus 1 inline `EMBEDDED_AUDIO` script): `engine/*.js`, `game/core-*.js`, `game/storage.js`, data/rules files, domain/UI controllers, and finally `game/app.js`.
- `engine/` modules never import or call `game/` modules and have zero `document.` or unauthorized `localStorage` leaks.
- Every extracted controller receives explicit dependencies via `_d` and fails fast if constructed without one. UI controllers use narrow `dom` and `a11y` ports (`UiSettingsBindings` reduced from 339 to 163 supplied props, `UiLanguage` from 140 to 41, `UiHud` from 116 to 112; total supplied props 1,941 with 0 unused).
- Boot order inside `game/app.js`: creates `storage` (with TDZ-safe `_diagSink`), initializes `core-event-tap`, `state`, and all controllers, registers Service Worker (async on HTTP), restores preferences via `loadPrefs()`, restores saved zones/routes/OSM presets, attaches indoor listeners when in indoor mode, spawns targets, renders routes, calls `applyLanguage()`, focuses `#welcomeTitle` if visible, and checks storage status banner. No periodic tick timer runs until gameplay starts.

## Measured Post-Wave E3 Snapshot

- Total core files (excluding 3 data files): 54 (11 engine, 43 game core).
- Total core code lines: 40,800 across 43,939 total lines.
- Script tags in `index.html`: 57 external (zero missing, zero dangling) plus 1 inline `EMBEDDED_AUDIO`.
- Non-frozen complexity: every non-frozen function has own CC at most 30 and cognitive complexity at most 37 (`game/play-tick.js` reduced from CC 416 to CC 21).
- Catch blocks across core code: 169 total (0 truly empty, 77 `trivialVoidOnly` = 75 optional-API/teardown guards plus 2 `onError` isolation guards, 92 logging/recovering, 17 calling `recordDiag`).
- Documented module headers: 54 of 54.
- Listeners: 247 managed via `ListenerRegistry` (`_reg.on(...)`), 28 `removeEventListener`, and 18 remaining raw `addEventListener` sites (0 in `game/app.js`).
- Dispose contracts: 43 modules expose `dispose()` (36 non-trivial, 7 noop pure-delegation forwarders).
- Differential preservation: 308 of 308 `diff-firewall-v2.js` scenarios (108 deterministic + 200 fuzz) produce 0 diffs against `wave_d1_snap`.

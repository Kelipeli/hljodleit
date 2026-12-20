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

- `engine/audio-world.js` (1,206 lines): wandering dynamics, permitted-area clamping, and safe placement (math frozen during Assignment 8D).
- `engine/calibration-controller.js` (157 lines): room dimension validation and stride calibration bounds.
- `engine/gps-navigator.js` (1,212 lines): GPS filtering, recovery confirmation, Overpass/OSM preset fetch and cache (math frozen during Assignment 8D).
- `engine/indoor-session.js` (143 lines): indoor bounds checks, soft step clamping, and motion-gap recording.
- `engine/outdoor-session.js` (118 lines): outdoor readiness evaluation, OSM radius capping, and offline-pack thresholds.
- `engine/pdr-motion.js` (1,520 lines): indoor and legacy outdoor pedestrian dead-reckoning (PDR) step and heading engine.
- `engine/sensor-provider.js` (149 lines): symmetric motion/orientation listener attachment, detachment, and heading helpers.
- `engine/spatial-audio.js` (564 lines): `HeadShadowPanner` (ITD, ILD, head-shadow LPF, pinna filter), soft reverb, LRU buffer cache, audio graph builder, and haptic helper.
- `engine/spatial-geometry.js` (1,042 lines): coordinate conversion, polygon containment, safe interior points, and relative-meter share-link codec.
- `engine/tracking-confidence.js` (616 lines): centralized indoor tracking confidence state machine across pause, backgrounding, and mode switches.
- `engine/voice-player.js` (1,102 lines): binary pack loader, SHA-256 verification, Web Audio / HTMLAudio playback queue, and speech preemption guards.

### Layer 1: Application Core, Domain Controllers, and UI (`game/`)

Forty-three core application modules plus three small static data files (`game/oskjuhlid-paths.js`, `game/raudavatn-paths.js`, `game/story-score.js`) live directly in `game/`:

- Composition root: `game/app.js` (4,995 lines, down 75.1% from the 20,091-line baseline `acf8473`, representing 11.92% of total core code lines). Owns script wiring, `loadPrefs()`/`savePrefs()`, boot sequencing, and thin top-level forwarders.
- State and seams: `game/core-state-schema.js` (single source of truth declaring all 184 active `state.*` keys), `game/core-event-tap.js` (read-only zero-allocation event tap seam for future Session Recorder work), `game/storage.js` (all 14 persistent `localStorage` keys with corrupt-JSON quarantine), and `game/diagnostics.js`.
- Static content and rules: `game/content.js`, `game/rules.js`, `game/i18n.js`, `game/story-content.js`.
- Audio and onboarding controllers: `game/audio-director.js`, `game/audio-creatures.js`, `game/audio-recovery.js`, `game/sounds.js`, `game/flow-onboarding.js`, `game/flow-tutorial.js`.
- Session adapters: `game/session-indoor.js`, `game/session-outdoor.js`.
- Gameplay controllers: `game/play-spawn.js`, `game/play-riddle.js`, `game/play-movement.js`, `game/play-portal.js`, `game/play-encounter.js`, `game/play-tick.js`, `game/play-controls.js`, `game/play-sensors.js`, `game/play-modes.js`, `game/play-custom-zone.js`, `game/play-linear-route.js`.
- Learning and story: `game/learn-audio-practice.js`, `game/learn-hub-controller.js`, `game/story-player.js`.
- Operations and dev tooling: `game/ops-bug-reporter.js`, `game/ops-share-links.js`, `game/ops-dev-bridge.js`, `game/ops-lifecycle.js`, `game/ops-dev-api.js`.
- UI and accessibility: `game/ui-a11y.js` (including `createListenerRegistry()`), `game/ui-hud.js`, `game/ui-language.js`, `game/ui-settings.js`, `game/ui-gameplay-bindings.js`, `game/ui-settings-bindings.js`, `game/radar-renderer.js`.

## Dependency Direction

- `index.html` loads `engine/*.js` first, then `game/core-*.js`, `game/storage.js`, data/rules files, domain/UI controllers, and finally `game/app.js`.
- `engine/` modules never import or call `game/` modules.
- Non-adapter `engine/` modules (all except `sensor-provider.js`, `voice-player.js`, and `spatial-audio.js`) have zero `document.` and zero unauthorized `localStorage` leaks.
- Every Wave 3 through Wave 5C controller receives explicit dependencies via a `_d` deps object and fails fast if constructed without one.

## Measured Post-Wave 6D Baseline

- Total core files (excluding 3 data files): 54 (11 engine, 43 game core).
- Total core code lines: 39,636 across 42,395 total lines.
- Script tags in `index.html`: 57 (zero missing, zero dangling).
- Empty catch blocks across core code: 0 (note: 117+ optional-API/teardown catches use explicit `void err;` markers rather than new recovery pipelines).
- Documented module headers: 54 of 54.
- Symmetric `removeEventListener` call sites: 13 (plus 205 DOM listeners in `ui-gameplay-bindings.js` and `ui-settings-bindings.js` routed through `ListenerRegistry` for symmetric teardown; note older Wave 1/2/3/5A modules still contain internal raw listeners not yet detached in `dispose()`).
- Modules exposing `reset()`/`dispose()` hooks: 41 counted by `arch-analyzer.mjs` (note: frozen `arch-analyzer.mjs` counts `game/app.js`'s fallback literal and misses object-property `reset:`/`dispose:` on `engine/voice-player.js`, `game/storage.js`, and `game/diagnostics.js`).
- Differential preservation against baseline `acf8473`: 7 of 7 scenarios identical (0 diffs) with 6 of 6 negative controls detected.

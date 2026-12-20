# Technical Debt

Honest ledger of known remaining technical debt, intentionally deferred work, and measurement caveats as of Assignment 8D Wave 6A.

## Intentionally Deferred Complexity (Functional Complexity 0.18 / 10.0)

The frozen `architecture-lab-8d` complexity grader penalizes cyclomatic complexity (`CC >= 25`), worst single-function CC (`> 60`), and functions of 150+ lines per 10,000 code lines. Several high-CC functions remain intentionally unflattened at this stage to avoid unnecessary regression risk before physical testing:

- Frozen Layer-2 math modules (strictly untouched per Assignment 8D rules): `engine/audio-world.js` (max CC 222, 367 lines) and `engine/gps-navigator.js` (max CC 182, 475 lines).
- Large Wave 1 and Wave 2 closure factories (working and fully tested, candidates for future mechanical flattening into flat ES6 classes): `game/learn-hub-controller.js` (CC 577), `game/learn-audio-practice.js` (CC 435), `game/ui-hud.js` (CC 399), `game/story-player.js` (CC 398), `game/ui-a11y.js` (CC 207), `game/ui-language.js` (CC 192), `game/ui-settings.js` (CC 164), `game/ops-bug-reporter.js` (CC 157), `game/ops-share-links.js` (CC 149), `game/play-custom-zone.js` (CC 136), `game/play-linear-route.js` (CC 113).
- Core playback and storage factories: `engine/voice-player.js` (CC 566) and `game/storage.js` (CC 379).
- Remaining large gameplay functions: `game/play-tick.js` `_tick()` (575 lines, CC 437), `game/app.js` `loadPrefs()` (289 lines — kept intact inside `app.js` for `contract-validator.js`), `game/ops-dev-api.js` (CC 184), `game/sounds.js` (CC 174), `game/play-sensors.js` (CC 158), `game/ui-gameplay-bindings.js` (CC 145).

## State Ownership Analyzer Gap (State Ownership 5.52 / 10.0)

- `architecture-lab-8d/arch-analyzer.mjs` line 156 only scans `game/app.js` for a literal `const state = {` declaration and does not parse `game/core-state-schema.js`.
- Runtime truth verified by `tests/arch_8d_wave6a.test.js`: 184 active keys are explicitly declared in `game/core-state-schema.js` with zero undeclared `state.*` writes across all `game/*.js` files.
- `game/app.js` still holds 27 top-level `let` runtime variables (penalty 0.48 above threshold 15); consolidating them into a cohesive `rt` holder is a low-risk future cleanup.

## Remaining Non-Data Files Without `dispose()` (Resource Lifecycle 8.07 / 10.0)

- Thirteen non-data files do not expose `dispose()`/`reset()`: pure frozen math modules (`engine/audio-world.js`, `engine/gps-navigator.js`, `engine/spatial-geometry.js`), pure static data/rules files (`game/content.js`, `game/core-state-schema.js`, `game/i18n.js`, `game/rules.js`, `game/story-content.js`), and two lightweight render/synth utilities (`game/sounds.js`, `game/radar-renderer.js`). Pure data and math modules intentionally omit fake `dispose()` hooks.

## Remaining Storage / Duplication Notes

- `engine/gps-navigator.js` still receives `safeStore` (`storage.rawStore`) for OSM cache reads/writes, bypassing `storage.js` `memCache` and `onStatusChange`.
- Client `scrubReportCoords()` (`game/ops-bug-reporter.js`) and Cloudflare Worker `scrubCoordinates()` (`cloudflare/bug-report-worker.js`) duplicate regex scrubbing rules and should eventually share a canonical contract test vector.
- Legacy `audio_packs_manifest.json` does not yet include `clipPackMap` (one catalog validator warning); runtime uses compatibility inference until the next release pack build.
- `game/app.js` retains 4,993 lines (~11.87% of core code), mainly DOM `$()` bindings, module wiring objects, thin forwarders, `loadPrefs()`, `setGameRunning()`, `startTutorial()`, and boot code.

## Testability Metric Caveat

- `architecture-lab-8d/arch-analyzer.mjs` marks a module as tested based on filename substring presence inside `tests/*.js`. That metric is optimistic by design; real verification relies on direct unit tests, the 672-test JS suite, 16-test Python suite, contract validator, and 7-scenario differential firewall.

## Non-Software Verification Still Required

- Physical iPhone (iOS Safari + VoiceOver) and Android (Chrome + TalkBack) testing for real sensor drift, GPS accuracy/multipath, interruption recovery, and bone-conduction spatial clarity has not been performed by automated suites.

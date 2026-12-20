# Technical Debt

Honest ledger of known remaining technical debt, intentionally deferred work, and measurement caveats as of Assignment 8D Wave 6A.

## Remaining High-Complexity Functions (Functional Complexity 0.87 / 10.0)

Nine Wave 1 and Wave 2 closure factories were flattened in Assignment 8D Wave 6C (`game/learn-hub-controller.js` dropped from CC 577 / 1,541 lines to CC 123 / 202 lines; `learn-audio-practice.js`, `story-player.js`, `ui-hud.js`, `ui-language.js`, `ui-settings.js`, `ops-share-links.js`, `play-custom-zone.js`, and `play-linear-route.js` all dropped below CC 100). The remaining high-CC functions intentionally stay unflattened to avoid unnecessary regression risk before physical testing:

- Frozen Layer-2 math modules (strictly untouched per Assignment 8D rules): `engine/audio-world.js` (max CC 222, 367 lines) and `engine/gps-navigator.js` (max CC 182, 475 lines).
- Core playback and storage factories: `engine/voice-player.js` (CC 566, 1,071 lines) and `game/storage.js` (CC 379, 950 lines).
- Remaining large game functions: `game/play-tick.js` `_tick()` (575 lines, CC 437), `game/app.js` `loadPrefs()` (289 lines — kept intact inside `app.js` for `contract-validator.js`), `game/ui-a11y.js` (CC 207), `game/ops-dev-api.js` (CC 184), `game/sounds.js` (CC 174), `game/play-sensors.js` (CC 158), `game/ops-bug-reporter.js` (CC 157, skipped during Wave 6C flattening due to a regex-brace parse edge case), `game/ui-gameplay-bindings.js` (CC 145), `game/ui-settings-bindings.js` (CC 127), `game/learn-hub-controller.js` (CC 123), `game/radar-renderer.js` (CC 122), and `game/play-encounter.js` (CC 120).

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

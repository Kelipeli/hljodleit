# Testing Guide

SoundSeekers 2.0 verifies correctness through layered Node.js unit and DOM-simulation tests, Python asset/builder tests, catalog validators, external contract validation, and a differential behavioral firewall.

## Standard Verification Commands

- Full JavaScript suite (recommended concurrency 2 for deterministic DOM-harness execution): `node --test --test-concurrency=2 tests/*.test.js`.
- Single JavaScript test file: `node --test tests/<name>.test.js`.
- Python test suite (with UTF-8 mode disabled on Windows): `python -X utf8=0 -m unittest discover -s tests -p "test_*.py"`.
- Audio catalog validator: `python -X utf8=0 scripts/validate_audio_catalog.py`.
- Creature catalog validator: `python -X utf8=0 scripts/validate_creatures.py`.
- Syntax check any module: `node --check <path>`.

## Architecture-8D Direct Module Tests

- `tests/arch_8d_wave0.test.js`: `core-event-tap.js`, `core-state-schema.js`, `storage.js`.
- `tests/arch_8d_wave1.test.js`: Wave 1 domain controllers (`ops-bug-reporter.js`, `ops-share-links.js`, `play-linear-route.js`, `play-custom-zone.js`, `learn-audio-practice.js`, `learn-hub-controller.js`, `story-player.js`).
- `tests/arch_8d_wave2.test.js`: Wave 2 UI controllers (`ui-a11y.js`, `ui-settings.js`, `ui-hud.js`, `ui-language.js`).
- `tests/arch_8d_wave3.test.js`: Wave 3 audio and onboarding controllers (`audio-recovery.js`, `audio-creatures.js`, `audio-director.js`, `flow-onboarding.js`, `flow-tutorial.js`).
- `tests/arch_8d_wave4.test.js`: pure Node checks for Wave 4 Layer-2 engines (`sensor-provider.js`, `calibration-controller.js`, `indoor-session.js`, `outdoor-session.js`) and session adapters.
- `tests/arch_8d_wave5.test.js`: Wave 5A and 5B controllers (`play-spawn.js`, `play-riddle.js`, `play-movement.js`, `play-portal.js`, `play-encounter.js`, `play-tick.js`, `ops-dev-bridge.js`, `play-controls.js`, `play-sensors.js`, `play-modes.js`).
- `tests/arch_8d_wave5c.test.js`: `ListenerRegistry` symmetric registration/teardown and Wave 5C controllers (`ops-lifecycle.js`, `ops-dev-api.js`, `ui-gameplay-bindings.js`, `ui-settings-bindings.js`).
- `tests/arch_8d_wave6a.test.js`: corrupt-JSON quarantine across all 8 persistent loaders in `game/storage.js`, `reset()`/`dispose()` on `storage.js`/`diagnostics.js`/`voice-player.js`, full `state.*` schema parity against `game/core-state-schema.js`, module headers, and zero empty catch blocks.

## External Lab & Firewall Checks

From the sibling lab repository `soundseekers-gps-lab-active-inference`:

- Contract validator: `node whole-game-lab-8c1/contract-validator.js --game-dir <gameDir>` (checks all runtime state properties, methods, return types, and `loadPrefs` keys).
- Differential firewall: `node architecture-lab-8d/diff-firewall.js --ref-dir <baselineDir> --candidate-dir <gameDir> --run-negative-controls` (verifies 7 end-to-end scenarios produce 0 diffs against frozen baseline `acf8473` and detects all 6 injected negative controls).
- Architecture analyzer and grader: `node architecture-lab-8d/arch-analyzer.mjs --game-dir <gameDir>` followed by `node architecture-lab-8d/grade-arch-8d.cjs --analysis <eval.json> --firewall <firewall.json>`.

## Known Measurement Caveat

- `architecture-lab-8d/arch-analyzer.mjs` grades Testability by checking whether each module filename appears as a substring inside `tests/*.js`. Treat that 10.00 score as a floor indicator only; genuine confidence comes from the 672 JavaScript tests, 16 Python tests, contract validator, and differential firewall listed above.
- Automated suites cannot replace physical iPhone and Android testing for real accelerometer/gyroscope drift, GPS multipath, VoiceOver/TalkBack speech timing, or bone-conduction spatial clarity.

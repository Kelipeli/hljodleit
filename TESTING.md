# Testing Guide

SoundSeekers 2.0 verifies correctness through layered Node.js unit and DOM-simulation tests, Python asset/builder tests, catalog validators, external contract validation, an expanded differential behavioral firewall, and isolated-process stress checks.

## Standard Verification Commands

- Full JavaScript suite (recommended concurrency 2 for deterministic DOM-harness execution): `node --test --test-concurrency=2 tests/*.test.js` (82 JavaScript test files).
- Single JavaScript test file: `node --test tests/<name>.test.js`.
- Python test suite (with UTF-8 mode disabled on Windows): `python -X utf8=0 -m unittest discover -s tests -p "test_*.py"` (16 tests across 3 test files).
- Audio catalog validator: `python -X utf8=0 scripts/validate_audio_catalog.py`.
- Creature catalog validator: `python -X utf8=0 scripts/validate_creatures.py`.
- Syntax check any module: `node --check <path>`.
- Local inactive CI template mirroring these checks: `quality/ci/github-actions-ci.proposed.yml` (not activated in `.github/workflows/`).

## Architecture-8D and 8D.1 Direct Module Tests

- `tests/arch_8d_wave0.test.js` through `tests/arch_8d_wave6d.test.js`: original Wave 0–6D contracts, `ListenerRegistry`, corrupt-JSON quarantine, zero undeclared `state.*` writes, module headers, and zero empty catches.
- `tests/arch_8d1_play_tick.test.js`: pure classifiers, Challenger D pipeline reset/dispose, and the `gpsRecoveryAnnounceSeq` getter/setter regression test.
- `tests/arch_8d1_storage.test.js`: `STORY_MILESTONES_BY_AGE`, generalized `ch6+` chapter validation, 12 corrupt-JSON quarantine loaders, and `ops-bug-reporter.js` storage routing/teardown.
- `tests/arch_8d1_audio.test.js`: generalized chapter inference, binary index validation, LRU cap, preemption, audio fallback diagnostics, and WakeLock listener cleanup.
- `tests/arch_8d1_encounter.test.js`: spawn, riddle, movement, portal, and encounter controller tests.
- `tests/arch_8d1_movement_infra.test.js`: sensors, controls, movement helpers, and `SensorProvider` lifecycle.
- `tests/arch_8d1_session.test.js`: indoor/outdoor session adapters, lifecycle, share links, and mode transitions.
- `tests/arch_8d1_interface.test.js`: tracked listener cleanup and narrow UI ports across HUD, language, learning, and story controllers.
- `tests/arch_8d1_state_and_tap.test.js`: 15 `STATE_OWNERSHIP_DOMAINS` (184/184 keys), `assertStateInvariants`, `resetDomain`, and `core-event-tap.js` including cross-realm `vm.runInNewContext()` freezing.
- `tests/arch_8d1_polish.test.js`: `rules.js` difficulty registry and profile-driven `computeActiveLevelRules`, tutorial end recovery, `ui-a11y.js`, custom zone/linear route cleanup, and `sounds.js`.
- `tests/arch_8d1_app_wiring.test.js`: `loadPrefs` visibility, live `eventTap` emission, isolated controller `ListenerRegistry` instances, narrow ports, and dead-prop removal.
- `tests/arch_8d1_coverage.test.js`: targeted unit tests covering diagnostics, onboarding, dev bridge, dev API, language, settings, gameplay bindings, and invariant checks.
- `tests/arch_8d1_wave_e_diag.test.js`: runtime verification of Wave E2 real-failure diagnostic catch paths and `onError` isolation guards across `storage.js`, `spatial-audio.js`, `audio-director.js`, `ops-lifecycle.js`, `play-tick.js`, and `ui-settings-bindings.js`.

## External Lab & Firewall Checks

From the sibling lab repository `soundseekers-gps-lab-active-inference`:

- Contract validator: `node whole-game-lab-8c1/contract-validator.js --game-dir <gameDir>` (0 violations across 12 files).
- Revised Architecture Lab v1.1 (`architecture-lab-8d1/`, rubric `architecture-8d-1.1`):
  - `self-test-8d1.js` (10/10 red-team controls blocked).
  - `ast-complexity.mjs` (Acorn AST ownCC, cognitive complexity, nesting, catch classification, controller wiring).
  - `state-ownership.mjs` (15 domains, 184/184 keys, anti-gaming write traps).
  - `testability-coverage.mjs` (real V8 line/branch/function/export coverage and negative assertions).
  - `doc-accuracy.mjs` (AST/file-verified docs, symbol checks, line drifts, contradictions, and SR rules).
  - `diff-firewall-v2.js` (108 deterministic + 200 fuzz scenarios + 8 candidate-layout negative controls).
  - `grade-arch-8d1.cjs` (12 independent dimensions, no blended score).
- Historical Architecture Lab v1.0 (`architecture-lab-8d/`): retained unchanged for historical comparison.

## Known Measurement Caveats

- `architecture-lab-8d/arch-analyzer.mjs` (v1.0) graded Testability by filename substring presence and missed `core-state-schema.js` and `void err;` catches; use `architecture-lab-8d1/` (`architecture-8d-1.1`) for real AST and V8 coverage evidence.
- `architecture-lab-8d1/grade-arch-8d1.cjs` lines 161, 162, and 164 read `w.suppliedCount` and `w.accessedCount` instead of `w.suppliedProps` and `w.accessedPropsInTarget` (frozen rubric field mismatches); report both the frozen score and raw AST `suppliedProps` (reduced from 2,228 to 1,941, 0 unused).
- Automated suites cannot replace physical iPhone and Android testing for real accelerometer/gyroscope drift, GPS multipath, VoiceOver/TalkBack speech timing, or bone-conduction spatial clarity.

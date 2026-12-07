# Tasks: Build Script-Inlining Plumbing and Reusable `pdr-motion` Module

Source plan: `tasks/plan.md`
Source spec: `spec/SPEC-pdr-motion.md`

## Task 1: Add safe local script inlining to `embed_audio.py` and `tests/dom_harness.js`

**Description:** Update `embed_audio.py` to inline local `<script src="(engine|game)/...js">` tags cleanly into `soundseekers-poc.html`, `docs/index.html`, and `docs/motion-lab.html` (with comment-aware single-pass scanning, canonical path checks, case-insensitive `</script` escaping, `MARKER` uniqueness assertion, post-build zero-external-script assertion, and resolved `motion-lab.html` included in `content_hash`). Update `tests/dom_harness.js` `getGameParts()` to resolve local `<script src>` tags in document order while stripping scripts from `bodyHtml` and skipping HTML comments.

**Acceptance criteria:**
- [x] `embed_audio.py` rejects paths outside `engine/` or `game/`, uses a callable in `re.sub`, escapes `</script` case-insensitively, asserts `html.count(MARKER) == 1`, asserts zero remaining external `<script src>` tags in built HTML, and includes resolved `motion-lab.html` in `content_hash`.
- [x] `tests/dom_harness.js` parses `<body...>` with scripts stripped, skips HTML comments without corrupting JS strings, resolves local `<script src>` files in document order without stale caching, and fails loudly if a referenced local script is missing.
- [x] Existing 85 tests and `python embed_audio.py --bump none` pass with zero changes to `index.html` or `motion-lab.html` yet.

**Verification:**
- [x] Tests pass: `node --test tests/game_simulation.test.js tests/motion_lab.test.js`
- [x] Build succeeds: `python embed_audio.py --bump none`

**Dependencies:** None

**Files likely touched:**
- `embed_audio.py`
- `tests/dom_harness.js`

**Estimated scope:** Small (2 files)

---

## Task 2: Implement standalone `engine/pdr-motion.js` with pure-Node unit tests (TDD)

**Description:** Write `tests/engine_pdr_motion.test.js` first covering the full public contract of `engine/pdr-motion.js` (zero DOM/Hljóðleit coupling, zero Node `globalThis` pollution, quaternion/Mahony 80-degree tilt yaw, 30/60/100 Hz step detection, iOS/Android polarity + invalid override guard, jump/shake separation, partial `sensConfig` merging, null/NaN/Infinity defensive input guards, consistent return shape on every path, VoiceOver `suppressMotion`, 2-step onset confirmation, pause/resume, recenter drift). Then implement `engine/pdr-motion.js` preserving exact thresholds and MIT Sensor Zoo attribution.

**Acceptance criteria:**
- [x] `require('../engine/pdr-motion.js')` works cleanly in pure Node without `dom_harness.js` and does not pollute `globalThis.AudioGameEngine`.
- [x] `engine/pdr-motion.js` contains zero references to `hljodleit`, `soundseekers`, `devSim`, `state.`, or `document.`.
- [x] Every unit test in `tests/engine_pdr_motion.test.js` passes.

**Verification:**
- [x] Tests pass: `node --test tests/engine_pdr_motion.test.js`

**Dependencies:** Task 1

**Files likely touched:**
- `engine/pdr-motion.js`
- `tests/engine_pdr_motion.test.js`

**Estimated scope:** Small (2 files)

---

## Checkpoint: Foundation & Standalone Engine
- [x] `node --test tests/engine_pdr_motion.test.js tests/game_simulation.test.js tests/motion_lab.test.js` passes 100%
- [x] `python embed_audio.py --bump none` succeeds cleanly

---

## Task 3: Wire `motion-lab.html` to `engine/pdr-motion.js`

**Description:** Add `<script src="engine/pdr-motion.js"></script>` to `motion-lab.html`, instantiate `new window.AudioGameEngine.PdrMotion.IndoorPdrEngine()` for `expTracker`, delegate `detectAutoPolaritySign()` to `PdrMotion.detectGravityPolaritySign(navigator)`, and delete the duplicate inline quaternion helpers, `Mahony6AxisGravity`, `EXP_SENS_CONFIG`, `ExperimentalIndoorPDR`, and `shortcut:` mirror comment.

**Acceptance criteria:**
- [x] `motion-lab.html` has zero inline `Mahony6AxisGravity`, `ExperimentalIndoorPDR`, or `EXP_SENS_CONFIG` definitions.
- [x] All Motion Lab tests pass unmodified.

**Verification:**
- [x] Tests pass: `node --test tests/motion_lab.test.js`
- [x] Build succeeds: `python embed_audio.py --bump none` and confirm `docs/motion-lab.html` has zero `<script src=` tags.

**Dependencies:** Task 2

**Files likely touched:**
- `motion-lab.html`

**Estimated scope:** Small (1 file)

---

## Task 4: Wire `index.html` to `engine/pdr-motion.js`

**Description:** Add `<script src="engine/pdr-motion.js"></script>` (with no `id` attribute) before the bare inline `<script>` tag in `index.html`. Instantiate `IndoorPdrEngine` from `window.AudioGameEngine.PdrMotion`, wrap `detectGravityPolaritySign()` around `PdrMotion.detectGravityPolaritySign(navigator, devSim.polaritySign)`, sync `state.lastShakeAt = now` on `res.shake` (and read `Math.max(state.lastShakeAt, indoorPdr.lastShakeMs)` in `devSim.sensors.shakePhone()`), call `indoorPdr.recenterPositionOnly()` / `recenterPositionAndHeading()` inside `recenterIndoorHome()`, and delete all duplicate inline quaternion/Mahony/preset/`IndoorPdrEngine` definitions and the `shortcut:` mirror comment.

**Acceptance criteria:**
- [x] `index.html` has zero inline `Mahony6AxisGravity`, `IndoorPdrEngine`, or `INDOOR_STEP_SENS_CFG` definitions and zero `shortcut:` PDR mirror comments.
- [x] Duplicate HTML ID test, `iosPolarity` test, repeated `shakePhone()` test, and all 85 existing tests pass unmodified.

**Verification:**
- [x] Tests pass: `node --test tests/engine_pdr_motion.test.js tests/game_simulation.test.js tests/motion_lab.test.js`

**Dependencies:** Task 2

**Files likely touched:**
- `index.html`

**Estimated scope:** Small (1 file)

---

## Task 5: Final verification, release build, and push

**Description:** Run the full test suite, grep for forbidden keyboard/desktop wording, build the release via `python embed_audio.py --bump patch`, confirm `soundseekers-poc.html`, `docs/index.html`, and `docs/motion-lab.html` contain zero dangling `<script src>` tags and preserve Sensor Zoo MIT attribution, re-run the full test suite, and commit, tag, and push cleanly.

**Acceptance criteria:**
- [x] 100% pass across `tests/engine_pdr_motion.test.js`, `tests/game_simulation.test.js`, and `tests/motion_lab.test.js`.
- [x] Zero dangling `<script src=...>` tags in `soundseekers-poc.html`, `docs/index.html`, and `docs/motion-lab.html`.
- [x] Git working tree clean and tagged release pushed to `origin/main`.

**Verification:**
- [x] Tests pass: `node --test tests/engine_pdr_motion.test.js tests/game_simulation.test.js tests/motion_lab.test.js`
- [x] Build succeeds: `python embed_audio.py --bump patch`

**Dependencies:** Task 3, Task 4

**Files likely touched:**
- `version.json`
- `docs/index.html`
- `docs/motion-lab.html`
- `docs/sw.js`

**Estimated scope:** Small (4 generated release files)

---

## Checkpoint: Complete
- [x] All acceptance criteria in `spec/SPEC-pdr-motion.md` satisfied
- [x] All unit, simulation, and Motion Lab tests pass with zero failures
- [x] Built single-file artifacts verified and pushed

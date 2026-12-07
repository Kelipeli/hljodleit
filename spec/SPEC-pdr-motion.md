# Spec: Build Script-Inlining Plumbing and Reusable `pdr-motion` Module — V1 (Reconciled)

Capability Map: `spec/capability-map.md`
Module ID: `pdr-motion`
Doubt Review: Reconciled all 7 actionable findings from single-model fresh-context adversarial review (cross-model review skipped by user).

## Objective

Establish the zero-dependency script-inlining pipeline for modular source files (`engine/` and `game/`) and extract the indoor 3D attitude, heading, step, jump, and shake engine into a standalone, reusable module (`engine/pdr-motion.js`) shared by both `index.html` (Hljóðleit / SoundSeekers) and `motion-lab.html`.

This eliminates the copy-pasted sensor engine between `index.html` and `motion-lab.html`, proves the reusable `AudioGameEngine` module pattern end-to-end, and lets any future indoor audio game reuse `engine/pdr-motion.js` directly in a browser or Node with zero external dependencies and zero DOM coupling.

## Tech Stack

- Plain ES2020 JavaScript (zero runtime dependencies, no bundler, UMD-style browser + CommonJS wrapper)
- Python 3 standard library (`embed_audio.py`)
- Node.js built-in test runner (`node:test`, `node:assert/strict`)

## Commands

- Engine unit tests: `node --test tests/engine_pdr_motion.test.js`
- Full test suite: `node --test tests/engine_pdr_motion.test.js tests/game_simulation.test.js tests/motion_lab.test.js`
- Build and inline standalone + PWA outputs: `python embed_audio.py --bump none` (or `--bump patch` for release)

## Project Structure

- `engine/pdr-motion.js` — Reusable PDR and 6-axis Mahony attitude module (`module.exports` in Node; `globalThis.AudioGameEngine.PdrMotion` in browsers and `vm` harness)
- `tests/engine_pdr_motion.test.js` — Pure-Node unit tests proving `engine/pdr-motion.js` works with zero DOM, zero browser globals, and zero Hljóðleit references
- `embed_audio.py` — Adds safe local `<script src="(engine|game)/...js">` inlining for `index.html` (`soundseekers-poc.html`, `docs/index.html`) and `motion-lab.html` (`docs/motion-lab.html`), hashing resolved sources for both files
- `tests/dom_harness.js` — Updates `getGameParts()` with a single-pass comment-aware scanner to resolve local `<script src="...">` tags in document order before inline `<script>` blocks and excludes `<script>` tags from `bodyHtml`
- `index.html` — Loads `<script src="engine/pdr-motion.js"></script>` (with no `id` attribute, placed before the bare inline `<script>` tag), wraps `detectGravityPolaritySign()` around `PdrMotion.detectGravityPolaritySign(navigator, devSim.polaritySign)`, removes inline quaternion/Mahony/preset/`IndoorPdrEngine` definitions, syncs `state.lastShakeAt` on `res.shake`, updates `shakePhone()` to read `Math.max(state.lastShakeAt, indoorPdr.lastShakeMs)`, and calls `indoorPdr.recenterPositionOnly()` / `recenterPositionAndHeading()` inside `recenterIndoorHome()`
- `motion-lab.html` — Loads `<script src="engine/pdr-motion.js"></script>`, delegates `detectAutoPolaritySign()` to `PdrMotion.detectGravityPolaritySign(navigator)`, instantiates `new window.AudioGameEngine.PdrMotion.IndoorPdrEngine()`, and removes all duplicate inline quaternion helpers, `Mahony6AxisGravity`, `EXP_SENS_CONFIG`, and `ExperimentalIndoorPDR`

## Module Public Contract (`engine/pdr-motion.js`)

Exports (via `module.exports` in CommonJS/Node, or `globalThis.AudioGameEngine.PdrMotion` in browsers and `vm` harness without polluting Node's `globalThis`):

- `normalizeDeg(deg)` — Normalizes any finite angle to `[0, 360)`; returns `0` for non-finite inputs.
- `quatNormalize(q)`, `quatRotateVec(q, v)`, `initQuatFromGravity(ax, ay, az)` — Quaternion helpers.
- `Mahony6AxisGravity` — 6-axis Mahony gravity quaternion tracker (`constructor(kP = 0.85, kI = 0.015)`, `reset()`, `update(ax, ay, az, gxRad, gyRad, gzRad, dt)`). Preserves MIT License attribution for Sensor Zoo.
- `detectGravityPolaritySign(nav, overrideSign)` — If `overrideSign === 1 || overrideSign === -1`, returns `overrideSign`. Otherwise inspects `nav` (defaulting to `typeof navigator !== 'undefined' ? navigator : null`) and returns `-1` for iOS Safari (`/iPad|iPhone|iPod/i` or `MacIntel` with `maxTouchPoints > 1`), `+1` otherwise.
- `PDR_SENSITIVITY_PRESETS` — Unified preset table:
  - `very_light`: `{ minProm: 0.88, minPeak: 0.42, minLobeMs: 85, minGapMs: 280 }`
  - `gentle`: `{ minProm: 1.05, minPeak: 0.50, minLobeMs: 85, minGapMs: 280 }`
  - `light`: `{ minProm: 1.12, minPeak: 0.52, minLobeMs: 90, minGapMs: 295 }`
  - `medium` and `hand`: `{ minProm: 1.48, minPeak: 0.68, minLobeMs: 95, minGapMs: 320 }`
  - `firm` and `pocket`: `{ minProm: 1.95, minPeak: 0.92, minLobeMs: 110, minGapMs: 360 }`
- `IndoorPdrEngine` — Self-contained state machine with zero external state reads/writes:
  - Public fields: `mahony`, `steps`, `jumps`, `shakes`, `x`, `y`, `headingDeg`, `lastStrideM`, `hasGyro`, `bpInitialized`, `gyroBias`, `lastShakeMs`, `orientOriginDeg`, `lastOrientDeg`.
  - Note on `x` and `y`: `IndoorPdrEngine` accumulates unclamped raw dead-reckoning coordinates in `this.x` and `this.y` on each committed step (reset on `reset()`, `recenterPositionOnly()`, and `recenterPositionAndHeading()`). Host games like Hljóðleit that apply soft room/radius clamping own their own clamped player coordinates (`state.player.x/y`) using `res.strideM` and `res.stepHeadingDeg`, and call `recenterPositionOnly()` / `recenterPositionAndHeading()` when recentering home base.
  - `reset()` — Resets all filter, step, jump, shake, position (`x`, `y`), heading, and orientation-fallback states.
  - `noteExternalTurnRate(degPerSec, nowMs)` — Feeds external compass/orientation turn rate into the turn-in-place gate (guards non-finite `degPerSec` and `nowMs`).
  - `suppressMotion(nowMs, durationMs = 380)` — Suppresses false steps during screen/VoiceOver touches and clears pending step/lobe candidates.
  - `clearPendingMotion()` — Clears in-flight step candidates and resets `lastSampleMs`.
  - `onPause()` — Clears `pendingStep` and `lastSampleMs` without wiping accumulated position or counts.
  - `onResume()` — Resets `lastSampleMs` and re-anchors fallback orientation offset so turning while paused does not jump heading.
  - `onOrientationFallback(alphaDeg, webkitCompass, screenAngle = 0)` — Fallback heading update when hardware gyro is absent; defaults non-finite `screenAngle` to `0`.
  - `recenterPositionOnly()` — Resets `x = 0, y = 0`, preserves `headingDeg`, returns Euclidean drift in meters.
  - `recenterPositionAndHeading()` — Resets `x = 0, y = 0, headingDeg = 0`, re-anchors `orientOriginDeg = lastOrientDeg`, returns Euclidean drift in meters.
  - `update(sample)` — Defensively handles null/undefined `sample`, non-finite `nowMs`, or non-finite accelerometer components by returning a safe no-op result without poisoning filter state.
    - Accepts `{ nowMs, accWithGrav, linAcc, rotationRate, polaritySign = 1, sensMode = 'medium', sensConfig = null, baseStrideM = 0.52, adaptiveStride = true, shakeEnabled = true, allowGyroHeading = true, shakeCooldownMs = 1600 }`.
    - Validates `polaritySign` (only `-1` or `1`, default `1`).
    - Merges partial `sensConfig` onto `PDR_SENSITIVITY_PRESETS[sensMode] || PDR_SENSITIVITY_PRESETS.medium` (only overriding finite numeric fields).
    - Tracks `this.lastShakeMs` internally (default `-9999`).
    - Uses safe `dt` clamping: if `lastSampleMs === null || nowMs - lastSampleMs > 500 || nowMs < lastSampleMs`, uses `1 / 60`; otherwise clamps `(nowMs - lastSampleMs) / 1000` to `[0.004, 0.12]`.
    - Every return path returns the identical object shape:
      `{ step, strideM, stepCount, stepHeadingDeg, jump, shake, gyroUpdated, headingDeg, x, y }`
      where non-step returns always have `step: false, strideM: 0, stepCount: 0, stepHeadingDeg: null`.

## Build and Test Harness Contract

### `embed_audio.py`
- Adds `inline_local_scripts(html_text, base_dir)`:
  - Uses a single-pass regex scanning HTML comments (`<!--[\s\S]*?-->`) and `<script\b[^>]*src=(["'])([^"']+)\1[^>]*>\s*</script>` tags (`re.IGNORECASE`) so commented-out `<script>` tags are left untouched.
  - Uses a Python callable (`lambda m: ...`) in `re.sub` so JavaScript backslashes (`\1`, `\s`, `\d`, `\u`) are never corrupted.
  - Normalizes leading `./`, validates that the canonical resolved path (`os.path.realpath`) stays strictly inside `os.path.realpath(os.path.join(base_dir, 'engine'))` or `os.path.realpath(os.path.join(base_dir, 'game'))` using `os.path.commonpath`, ends with `.js`, and exists on disk — raising an immediate error otherwise.
  - Escapes `</script` case-insensitively (`re.sub(r'</(script)', r'<\/\1', src, flags=re.IGNORECASE)`).
- Asserts `html.count(MARKER) == 1` on resolved `index.html` before embedding audio.
- Applies `inline_local_scripts` to `motion-lab.html` when writing `docs/motion-lab.html`.
- Includes resolved `motion-lab.html` in `content_hash` alongside resolved `index.html` and `bundle_str` so engine or Motion Lab changes always bump version hash on `--bump auto`.
- Asserts zero remaining non-comment `<script ... src=...>` tags exist in `soundseekers-poc.html`, `docs/index.html`, and `docs/motion-lab.html`.

### `tests/dom_harness.js`
- Updates `getGameParts(customFile)`:
  - Extracts `bodyHtml` from `<body...>...</body>` with all non-comment `<script ...>...</script>` tags stripped cleanly.
  - Uses a single-pass scanner skipping HTML comments (`<!--[\s\S]*?-->`) to collect `<script>` tags in document order:
    - Ignores non-JS `<script>` tags (e.g. `type="application/json"`).
    - For `<script src="...">` with a local relative path (supporting single or double quotes and optional `./`), reads the referenced file relative to the HTML file's directory and throws immediately if missing.
    - For inline `<script>` tags, appends the inner code.
    - Concatenates all blocks separated by `\n;\n`.
  - Reads cleanly without stale-file caching (or keys cache by file paths + mtimes) so editing `engine/*.js` is always reflected immediately.
- Placement rule for `index.html`: place `<script src="engine/pdr-motion.js"></script>` (with no `id` attribute) before the bare inline `<script>` tag so `tests/game_simulation.test.js` line 2126 (`html.split('<script>')[0]`) continues checking duplicate HTML IDs accurately.

## Code Style

```javascript
(function (root) {
  'use strict';
  // Pure engine code — zero DOM, zero Hljóðleit globals
  const api = {
    normalizeDeg,
    quatNormalize,
    quatRotateVec,
    initQuatFromGravity,
    Mahony6AxisGravity,
    PDR_SENSITIVITY_PRESETS,
    detectGravityPolaritySign,
    IndoorPdrEngine
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.AudioGameEngine = root.AudioGameEngine || {};
    root.AudioGameEngine.PdrMotion = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
```

## Testing Strategy

- **Pure Engine Unit Tests (`tests/engine_pdr_motion.test.js`):**
  - Loads `require('../engine/pdr-motion.js')` directly in Node without `dom_harness.js` and verifies `globalThis.AudioGameEngine` was NOT polluted.
  - Verifies zero Hljóðleit strings (`hljodleit`, `soundseekers`, `devSim`, `document.`) inside `engine/pdr-motion.js`.
  - Tests walking step detection across 30/60/100 Hz, iOS `-1` vs Android `+1` polarity (and invalid `overrideSign` handling), 80-degree upright tilt yaw integration, jump separation, shake cooldown isolation, partial `sensConfig` merging, null/NaN/Infinity defensive input guards, consistent return shape on every path, VoiceOver `suppressMotion`, 2-step onset confirmation, pause/resume, and recenter drift measurement.
- **Full Regression Suite:**
  - `node --test tests/engine_pdr_motion.test.js tests/game_simulation.test.js tests/motion_lab.test.js` must pass 100% (0 failures).
- **Built Artifact Smoke Check:**
  - Verify `python embed_audio.py --bump none` succeeds, produces `soundseekers-poc.html`, `docs/index.html`, and `docs/motion-lab.html` with zero remaining `<script src=...>` tags, and preserves MIT attribution for Sensor Zoo.

## Boundaries

- **Always:** Keep zero external runtime dependencies; preserve exact sensor thresholds and MIT attribution for `Mahony6AxisGravity`; keep `index.html` and `motion-lab.html` directly openable via `file://`; run all tests before finishing.
- **Ask first:** Changing any sensor threshold value, changing `sw.js` cache structure, or modifying any user-facing UI string.
- **Never:** Introduce Hljóðleit globals (`state`, `devSim`, `t()`, DOM IDs) into `engine/pdr-motion.js`; introduce ES `import`/`export` syntax that breaks `file://` or plain `<script>` inlining; skip or weaken existing tests.

## Success Criteria

1. `engine/pdr-motion.js` loads cleanly in Node via `require()` with zero browser globals, zero Node `globalThis` pollution, and passes all standalone unit tests in `tests/engine_pdr_motion.test.js`.
2. Neither `index.html` nor `motion-lab.html` contains a duplicate inline quaternion helper, `Mahony6AxisGravity`, `EXP_SENS_CONFIG`, `IndoorPdrEngine`, or `ExperimentalIndoorPDR` definition, and the old `shortcut:` mirror comments are deleted.
3. All existing 85 tests in `tests/game_simulation.test.js` and `tests/motion_lab.test.js` pass 100% with zero regressions (including repeated `shakePhone()` and `iosPolarity` tests).
4. `embed_audio.py` safely inlines `engine/pdr-motion.js` into `soundseekers-poc.html`, `docs/index.html`, and `docs/motion-lab.html` with zero dangling `<script src=...>` tags and includes resolved `motion-lab.html` in `content_hash`.

## Out of Scope (Deferred)

- Extracting `spatial-geometry`, `spatial-audio`, `gps-navigator`, `audio-world`, and `game/` modules (handled sequentially in subsequent module specs per `spec/capability-map.md`).
- Retuning PDR step thresholds or adding new motion gestures.
- Moving `engine/` into a separate Git repository.

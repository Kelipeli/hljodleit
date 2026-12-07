# Implementation Plan: Build Script-Inlining Plumbing and Reusable `pdr-motion` Module

Source spec: `spec/SPEC-pdr-motion.md`
Capability map: `spec/capability-map.md`

## Overview

Implement zero-dependency local `<script src="(engine|game)/...js">` inlining in `embed_audio.py` and `tests/dom_harness.js`, create the standalone reusable `engine/pdr-motion.js` module with pure-Node unit tests, and wire both `index.html` and `motion-lab.html` to share that single source of truth with zero regressions across all 85 existing tests.

## Architecture Decisions

- **Browser + Node UMD wrapper without Node global pollution:** In CommonJS (`module.exports`), export directly without mutating `globalThis`; in browsers and `tests/dom_harness.js` (`vm.runInNewContext`), attach to `globalThis.AudioGameEngine.PdrMotion`.
- **Single-pass comment-aware script inlining:** Both `embed_audio.py` and `tests/dom_harness.js` scan HTML comments and `<script>` tags in one pass so commented-out scripts are skipped and JavaScript strings containing `<!--` or backslashes are never corrupted.
- **Canonical path containment in `embed_audio.py`:** Restrict inlined `<script src>` targets strictly to `.js` files inside `engine/` or `game/` via `os.path.realpath` + `os.path.commonpath`, assert `html.count(MARKER) == 1`, assert zero remaining external `<script src=...>` tags in built HTML, and include resolved `motion-lab.html` in `content_hash`.
- **Clean host-state ownership:** `IndoorPdrEngine` tracks `lastShakeMs` and raw `x`/`y` internally with zero external globals; `index.html` keeps `state.player.x/y` (with indoor soft-clamping), syncs `state.lastShakeAt` on `res.shake`, and calls `indoorPdr.recenterPositionOnly()` / `recenterPositionAndHeading()` on home recenter.

## Task List

### Phase 1: Build & Test Plumbing
- [x] Task 1: Add safe local script inlining to `embed_audio.py` and comment-aware script resolution to `tests/dom_harness.js`

### Phase 2: Standalone Reusable Engine Module
- [x] Task 2: Write pure-Node unit test suite `tests/engine_pdr_motion.test.js` (TDD RED) and implement `engine/pdr-motion.js` (TDD GREEN)

### Checkpoint: Foundation & Standalone Engine
- [x] `node --test tests/engine_pdr_motion.test.js` passes 100%
- [x] Existing 85 tests in `tests/game_simulation.test.js` and `tests/motion_lab.test.js` pass 100%

### Phase 3: Wire Both Hosts & Delete Duplication
- [x] Task 3: Wire `motion-lab.html` to `engine/pdr-motion.js` and remove all duplicate inline PDR/quaternion/polarity code
- [x] Task 4: Wire `index.html` to `engine/pdr-motion.js`, sync `state.lastShakeAt` and recenter calls, and remove all duplicate inline PDR/quaternion code

### Phase 4: Build Verification & Ship Check
- [x] Task 5: Run full test suite (`engine_pdr_motion`, `game_simulation`, `motion_lab`), run `python embed_audio.py --bump patch`, verify built single-file outputs have zero dangling `<script src>` tags, commit, tag, and push

### Checkpoint: Complete
- [x] All acceptance criteria in `spec/SPEC-pdr-motion.md` satisfied
- [x] Zero regressions across all test suites and built artifacts

## Risks and Mitigations

- **Risk: Regex corruption of JS backslashes or `</script>` in `embed_audio.py`** (High) — Mitigation: Always pass a Python callable (`lambda`) to `re.sub`, escape `</script` case-insensitively, and verify built outputs run cleanly.
- **Risk: Duplicate-ID test in `tests/game_simulation.test.js` line 2126 splits raw HTML on literal `<script>`** (Medium) — Mitigation: Place `<script src="engine/pdr-motion.js"></script>` with no `id` attribute before the bare inline `<script>` tag.
- **Risk: Repeated `devSim.sensors.shakePhone()` fails cooldown check after moving `lastShakeMs` inside `IndoorPdrEngine`** (Medium) — Mitigation: Sync `state.lastShakeAt = now` on `res.shake` in `handleDeviceMotionEvent` and read `Math.max(state.lastShakeAt, indoorPdr.lastShakeMs)` in `shakePhone()`.
- **Risk: Subtle threshold mismatch between `index.html` and `motion-lab.html`** (Medium) — Mitigation: Preserve exact preset numbers (`very_light`, `gentle`, `light`, `medium`/`hand`, `firm`/`pocket`) and verify all 85 existing tests pass unmodified.

## Open Questions

- None. Ready for implementation approval.

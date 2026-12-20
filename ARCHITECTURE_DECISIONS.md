# Architecture Decisions

Record of the binding architectural decisions governing SoundSeekers 2.0 through Assignment 8D.1.

## ADR-001: Flat Two-Tier UMD Architecture (Accepted)

- Context: Baseline commit `acf8473` concentrated 20,091 lines in `game/app.js`. Four candidate designs were evaluated during Assignment 8D Phase 2: Conservative Modular (Arch A), Domain Controllers (Arch B), Event-Oriented Bus (Arch C), and Wildcard Flat-Two-Tier Hybrid (Arch D).
- Decision: Adopt the Flat-Two-Tier Hybrid (Arch D): Layer-2 pure reusable modules under `engine/*.js`, Layer-1 domain/UI/ops controllers under `game/*.js`, no nested subdirectories, UMD wrapper supporting both browser globals (`SoundSeekersModules`) and CommonJS `require()`.
- Rationale: Zero bundler, zero external runtime dependencies, direct compatibility with `embed_audio.py` single-file inlining, clean incremental extraction, and direct Node.js unit testing.
- Consequences: `game/app.js` dropped from 20,091 to 4,530 lines (-77.5%, 10.42% of core code lines) while preserving full differential firewall equivalence.

## ADR-002: Freeze Movement and GPS Mathematics During Refactor (Accepted)

- Context: Prior rounds (5A–7D.2) extensively hardened and benchmarked indoor PDR, tracking confidence, outdoor GPS filtering/recovery, and wandering boundary containment.
- Decision: Do not modify mathematical, filtering, or wandering formulas inside `engine/audio-world.js`, `engine/gps-navigator.js`, `engine/pdr-motion.js`, `engine/spatial-geometry.js`, or `engine/tracking-confidence.js` during architectural reconstruction.
- Consequences: Preserves verified benchmark continuity across 81 JS test files and the expanded differential firewall. Intentionally caps overall `Functional complexity` near ~5.0 under `architecture-8d-1.1` (documented in `TECHNICAL_DEBT.md`).

## ADR-003: Single-Source State Schema and 15 Ownership Domains (Accepted)

- Context: Thirty-seven active `state.*` keys were previously created dynamically outside the initial state literal alongside six dead/write-only legacy keys.
- Decision: Centralize all 184 active keys, 15 `STATE_OWNERSHIP_DOMAINS`, lifecycle enums (`SESSION_PHASE`, `ACTIVE_ENCOUNTER`), `assertStateInvariants`, and `resetDomain` in `game/core-state-schema.js`. Delete the six dead keys and enforce zero undeclared writes and 100% domain coverage via `tests/arch_8d_wave6a.test.js` and `tests/arch_8d1_state_and_tap.test.js`.
- Consequences: Clean single source of truth with 100% AST-verified owner compliance (`State ownership` 9.82 / 10.0 under `architecture-8d-1.1`).

## ADR-004: Live Read-Only Event Tap Seam With Cross-Realm Freezing (Accepted)

- Context: Future research requires structured session event recording without bloating gameplay logic or letting observers mutate live state.
- Decision: Wire `game/core-event-tap.js` live across all 7 gameplay lifecycle sites in `game/app.js` and expose `window.__SOUNDSEEKERS_DEV__.subscribeEvents` behind `DEV_SIM_ENABLED`. Keep a zero-allocation fast path when idle and recursively freeze plain objects/arrays (including cross-realm `vm.runInNewContext()` objects fixed in Wave E3) when subscribers are active.
- Consequences: Plug-in seam ready for future Session Recorder work with zero idle overhead and verified read-only isolation.

## ADR-005: Symmetric DOM and Resource Cleanup via Isolated `ListenerRegistry` Instances (Accepted)

- Context: Extracting over 200 DOM listeners plus component listeners across learning, story, HUD, and ops controllers required deterministic cleanup without cross-controller interference.
- Decision: Export `createListenerRegistry()` from `game/ui-a11y.js` and give each controller its own isolated registry instance so disposing one controller never detaches another's listeners. Route `game/app.js` listeners through `appListenerRegistry` (0 raw `addEventListener` sites in `app.js`).
- Consequences: `dispose()` idempotency improved from 2/11 passing (9 leaking 59 listeners on `3c2470f`) to 11/11 passing (0 leaks) in isolated-process stress testing.

## ADR-006: Fail-Fast `_d` Dependency Injection, Narrow Ports, and Setter Return Convention (Accepted)

- Context: Automated extractions uncovered shadowed single-letter `d` deps parameters, void `set_*` setters breaking sequence counters, and wide UI prop bags.
- Decision: Standardize on `_d` for injected deps, validate non-null `deps`, return `v` from every `set_<name>(v)` setter, and narrow UI controller dependencies onto `dom` and `a11y` ports (`UiSettingsBindings` 339 to 163 props, `UiLanguage` 140 to 41, `UiHud` 116 to 112; total 2,228 to 1,941, 0 unused).
- Consequences: Eliminated shadowing and `NaN` sequence-counter bugs (including `++d.gpsRecoveryAnnounceSeq` fixed in Phase 2).

## ADR-007: Keep `loadPrefs()` in `game/app.js` for Contract Compatibility (Accepted)

- Context: Frozen `whole-game-lab-8c1/contract-validator.js` statically inspects `function loadPrefs(` inside `game/app.js` to confirm all preference keys remain aligned with simulation harnesses.
- Decision: Keep `loadPrefs()` in `game/app.js` (decomposed to max CC 9) referencing `p.<key>` directly rather than moving it into another file.
- Consequences: `contract-validator.js` continues to pass with 0 violations across 12 files.

## ADR-008: Explicit Error Handling, Corrupt-Data Quarantine, and Real-Failure Diagnostics (Accepted)

- Context: Baseline contained 120 empty catch blocks, and Wave E2's audit of 89 `trivialVoidOnly` catches found 14 real-failure sites that swallowed storage, audio, Clean Update, or update-check errors silently.
- Decision: Wire `quarantineCorruptValue()` into all 12 persistent JSON loaders in `game/storage.js`, add an optional `onError` hook to `storage.js` and `base64ToArrayBuffer()`, wire `recordDiag` / `reportAudioDiag` / labeled `_tryWithDiag` at all 14 real-failure sites (with TDZ-safe `_diagSink` in `game/app.js`), and retain all 75 legitimate optional-API/teardown guards (plus 2 new `onError` isolation guards, 77 `trivialVoidOnly` total).
- Consequences: Zero truly empty catches across core code, genuine diagnostic visibility on real failures, and zero console noise.

## ADR-009: Zero-Allocation Class-Free Frame Pipeline for `game/play-tick.js` (Accepted)

- Context: `game/play-tick.js` remained the largest non-frozen hotspot (CC 416, Cog 458). Four competing prototypes (A: Ordered Pipeline, B: Domain Controllers, C: Transition Tables, D: Zero-Alloc Class-Free Frame Pipeline) were benchmarked on `308/308` differential firewall runs.
- Decision: Adopt Challenger D (`ecc3c25`).
- Consequences: `maxOwnCc` dropped 416 to 21 (-95%), `maxCog` 458 to 23 (-95%), `maxNest` 7 to 3, bytes dropped 10.7%, repo `totalOwnCcSum` dropped by 29, isolated microbench improved 29%, and the pre-existing `++d.gpsRecoveryAnnounceSeq` `NaN` bug was fixed.

## ADR-010: Reject Lazy `game/story-score.js` Until Builder Support Exists (Rejected Prototype)

- Context: Phase 11 prototyped lazy-loading the 2.17 MB `game/story-score.js` data file to save initial heap (~2.08 MiB) and parse time (7.4–14.7 ms).
- Decision: Reject lazy loading in 8D.1 because `embed_audio.py --bump none --local-only` silently drops lazy scripts from both `soundseekers-poc.html` and `docs/index.html` (exit 0, zero warnings).
- Consequences: Preserves reliable offline single-file and GitHub Pages story score playback; future option is a SHA-256-verified binary pack (`audio_story_score.pack.bin`).

## ADR-011: Revised Architecture Lab v1.1 (`architecture-8d-1.1`) (Accepted)

- Context: Independent review showed `architecture-8d-1.0` regex heuristics missed `core-state-schema.js`, inflated Error handling via `void err;`, inflated Testability via filename substrings, and under-tested behavioural equivalence.
- Decision: Build and freeze `architecture-lab-8d1/` using Acorn AST parsing, real V8 coverage, 15-domain ownership checks, AST doc verification, 10/10 red-team negative controls, and `diff-firewall-v2.js` (108 deterministic + 200 fuzz + 8 negative controls) while preserving historical `architecture-lab-8d/` unchanged.
- Consequences: Directly comparable, honest measurements across `acf8473`, `3c2470f`, and 8D.1 HEAD.

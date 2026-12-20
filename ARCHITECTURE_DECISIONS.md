# Architecture Decisions

Record of the binding architectural decisions governing SoundSeekers 2.0 after Assignment 8D.

## ADR-001: Flat Two-Tier UMD Architecture (Accepted)

- Context: Baseline commit `acf8473` concentrated 20,091 lines in `game/app.js` (Maintainability 3.94/10). Four candidate designs were evaluated during Assignment 8D Phase 2: Conservative Modular (Arch A), Domain Controllers (Arch B), Event-Oriented Bus (Arch C), and Wildcard Flat-Two-Tier Hybrid (Arch D).
- Decision: Adopt the Flat-Two-Tier Hybrid (Arch D): Layer-2 pure reusable modules under `engine/*.js`, Layer-1 domain/UI/ops controllers under `game/*.js`, no nested subdirectories, UMD wrapper supporting both browser globals (`SoundSeekersModules`) and CommonJS `require()`.
- Rationale: Zero bundler, zero external runtime dependencies, direct compatibility with `embed_audio.py` single-file inlining, clean incremental extraction, and direct Node.js unit testing.
- Consequences: `game/app.js` dropped from 20,091 to 4,993 lines (-75.1%), Separation of concerns rose to 9.81/10, Dependency management rose to 10.00/10, and Module cohesion rose to 8.68/10 while preserving 7/7 differential firewall scenarios with zero diffs.

## ADR-002: Freeze Movement and GPS Mathematics During Refactor (Accepted)

- Context: Prior rounds (5A–7D.2) extensively hardened and benchmarked indoor PDR, tracking confidence, outdoor GPS filtering/recovery, and wandering boundary containment.
- Decision: Do not modify mathematical, filtering, or wandering formulas inside `engine/audio-world.js`, `engine/gps-navigator.js`, `engine/pdr-motion.js`, `engine/spatial-geometry.js`, or `engine/tracking-confidence.js` during architectural reconstruction.
- Consequences: Preserves verified benchmark continuity across all 672 JS tests and the differential firewall. Leaves intentional complexity inside `audio-world.js` (CC 222) and `gps-navigator.js` (CC 182) documented in `TECHNICAL_DEBT.md`.

## ADR-003: Single-Source State Schema (`game/core-state-schema.js`) (Accepted)

- Context: Thirty-seven active `state.*` keys were previously created dynamically outside the initial state literal alongside six dead/write-only legacy keys.
- Decision: Centralize all 184 active keys and lifecycle enums (`SESSION_PHASE`, `ACTIVE_ENCOUNTER`) in `game/core-state-schema.js`, delete the six dead keys, and enforce zero undeclared writes via `tests/arch_8d_wave6a.test.js`.
- Consequences: Clean single source of truth. Frozen `arch-analyzer.mjs` under-reports state ownership (5.52/10) because it only parses a literal `const state = {` inside `game/app.js`; we chose not to duplicate the schema into `app.js` solely to inflate the metric.

## ADR-004: Read-Only Event Tap Seam Without Premature Session Recorder (Accepted)

- Context: Future research requires structured session event recording without bloating the live game runtime or coupling gameplay modules to storage/upload logic.
- Decision: Add `game/core-event-tap.js` as a zero-allocation-when-idle, error-isolated read-only observer seam; defer full Session Recorder implementation out of Assignment 8D scope.
- Consequences: Extensibility gains a clean plug-in seam with zero runtime overhead when unused.

## ADR-005: Symmetric DOM Cleanup via `ListenerRegistry` (Accepted)

- Context: Extracting 205 DOM event listeners out of `game/app.js` into `ui-gameplay-bindings.js` and `ui-settings-bindings.js` required deterministic cleanup without duplicating manual `removeEventListener` blocks.
- Decision: Export `createListenerRegistry()` from `game/ui-a11y.js` so binders call `_reg.on(...)` and `dispose()` tears down every listener symmetrically.
- Consequences: `Resource lifecycle management` rose from 2.67/10 baseline to 8.07/10, and both binder modules are cleanly resettable in tests.

## ADR-006: Fail-Fast `_d` Dependency Injection and Setter Return Convention (Accepted)

- Context: Automated extractions in Waves 5A–5C uncovered two subtle JavaScript pitfalls: single-letter `d` deps parameters shadowed by loop variables (`for (const d of ...)`), and void `set_<name>` setters returning `undefined` to sequence-counter callers.
- Decision: Standardize on `_d` for injected deps inside extracted module helpers, validate non-null `deps` in every constructor, and return `v` from every generated `set_<name>(v)` setter.
- Consequences: Eliminated both classes of bugs systematically across Wave 5B and Wave 5C modules.

## ADR-007: Keep `loadPrefs()` in `game/app.js` for Contract Compatibility (Accepted)

- Context: Frozen `whole-game-lab-8c1/contract-validator.js` statically inspects `function loadPrefs(` inside `game/app.js` to confirm all preference keys remain aligned with simulation harnesses.
- Decision: Keep `loadPrefs()` in `game/app.js` referencing `p.<key>` directly rather than moving it into another file.
- Consequences: `contract-validator.js` continues to pass with 0 violations across 12 files.

## ADR-008: Explicit Error Handling and Corrupt-Data Quarantine (Accepted)

- Context: Baseline contained 120 empty catch blocks, including 16 classified as `dangerous_swallowed` in `platform_debt_map.json`.
- Decision: Wire `quarantineCorruptValue()` into every persistent JSON loader in `game/storage.js`, add diagnostic logging/user-facing feedback to all remaining `dangerous_swallowed` sites, and make all remaining optional-API/teardown catches explicit (`void err;` plus rationale comment).
- Consequences: Error handling rose to 10.00/10 (0 empty catches across core code) and corrupt storage payloads are preserved under `<key>__corrupt_backup` instead of silently wiped.

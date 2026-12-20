# Technical Debt

Honest ledger of known remaining technical debt, intentionally deferred work, licensing/provenance gaps, rejected prototypes, and measurement caveats as of Assignment 8D.1 Wave E3.

## Frozen Layer-2 Math Complexity Cap

- Every non-frozen function across `engine/` and `game/` is now at or below own CC 30 and cognitive complexity 37 (down from `game/play-tick.js` CC 416 / Cog 458 and `game/app.js` outer CC 315 / Cog 265).
- Overall `Functional complexity` under `architecture-8d-1.1` remains structurally capped near ~5.0 by validated frozen Layer-2 mathematics that must not be speculatively refactored: `engine/pdr-motion.js` (`IndoorPdrEngine.update`, CC 280, Cog 498), `engine/audio-world.js` (max CC 189, Cog 380), `engine/gps-navigator.js` (max CC 182, Cog 270), and `engine/spatial-geometry.js` (max CC 60, Cog 112).

## Frozen Grader & Measurement Honesty Notes

- `architecture-lab-8d1/grade-arch-8d1.cjs` lines 161, 162, and 164 read `w.suppliedCount` and `w.accessedCount` instead of `w.suppliedProps` and `w.accessedPropsInTarget` (frozen rubric field mismatches). Because `architecture-lab-8d1` is frozen, always report both the frozen `Dependency management` score and raw AST `suppliedProps` (reduced from 2,228 to 1,941 across 30 controllers, 0 unused).
- Wave E2 audited all 89 `trivialVoidOnly` catch sites: all 14 real-failure sites were fixed to report diagnostics (`recordDiag` / `reportAudioDiag` / optional `onError`), while 75 legitimate optional-API, teardown, memoization, and callback-isolation guards remain intentionally quiet (plus 2 new `onError` isolation guards in `engine/spatial-audio.js` and `game/storage.js`, totaling 77 `trivialVoidOnly`).
- `game/core-state-schema.js` declares `lastBoundaryWarnAt` under `gameplay` (`ownerModule: game/play-encounter.js`), though its effective runtime writer and primary cooldown reader is `game/play-tick.js` and it is ephemeral despite domain-level `persisted: true`.

## Remaining Code Quirks and Deferred Cleanups

- `IS_STANDALONE_AUDIO` in `game/app.js` checks `Object.keys(EMBEDDED_AUDIO.tts).length > 0`, which flips `isStandalone=true` and disables `pruneInactiveLangs()` if even 1 TTS clip is embedded. Left untouched to protect existing `audio_storage_8a2` tests.
- `getPosRecoveryDesc()` selects `posRecoveryDescMotionDetected` from `!canConfirmStationary()` rather than `unobservedMotion` (pre-existing wording nuance on both HEAD and baseline `acf8473`).
- `engine/gps-navigator.js` still receives `safeStore` (`storage.rawStore`) for OSM cache reads/writes, bypassing `storage.js` `memCache` and `onStatusChange`.
- Client `scrubReportCoords()` (`game/ops-bug-reporter.js`) and Cloudflare Worker `scrubCoordinates()` (`cloudflare/bug-report-worker.js`) duplicate regex scrubbing rules and should eventually share a canonical contract test vector.
- Legacy `audio_packs_manifest.json` does not yet include `clipPackMap` (one catalog validator warning); runtime uses compatibility inference until the next release pack build.
- `engine/voice-player.js` `inferChapterFromClipId()` maps bare story clip IDs without an underscore (e.g. `en|story|ch99`) to `'ch1'` while `ch99_n01`/`ch99t_01` route correctly.
- `game/storage.js` caps chapter ID lists at 12 entries (`.slice(0, 12)`), and `game/app.js` does not pass an explicit `knownChapters` allowlist to `createStorage()`.
- `spec/capability-map.md` still references a non-existent legacy UI module (game/ui.js) and omits `engine/tracking-confidence.js` (older planning spec).
- `game/app.js` retains 4,530 lines (4,253 code lines, 10.42% of core code), mainly wiring, `loadPrefs()` (retained inside `app.js` for `contract-validator.js`), `setGameRunning()`, `startTutorial()`, and boot sequencing.
- Seven pure-delegation controllers expose noop `dispose()` forwarders (`flow-onboarding.js`, `play-controls.js`, `play-encounter.js`, `play-modes.js`, `play-movement.js`, `play-portal.js`, `play-spawn.js`) while owning no listeners or timers of their own.

## Rejected Prototype: Lazy `game/story-score.js` (Phase 11)

- Experimenting with lazy loading `game/story-score.js` saved 2.07–2.08 MiB initial heap and 7.4–14.7 ms script execution, but was REJECTED because `embed_audio.py --bump none --local-only` silently omitted the lazy script from both `soundseekers-poc.html` and `docs/index.html` (exit 0, zero warnings), breaking standalone `file://` and GitHub Pages offline playback. Future option: ship a SHA-256-verified binary pack (`audio_story_score.pack.bin`).

## Licensing and Asset Provenance Gaps (Owner Action Required)

No software license has been selected for the project owner, and no provenance has been invented. Items requiring owner verification before public release, grant submission, or commercial distribution:

- No top-level `LICENSE` or consolidated `THIRD_PARTY_NOTICES` file exists yet.
- Two shipped creature SFX in `docs/audio_sfx.pack.bin` carry xeno-canto ID3v2 tags missing exact CC license variants: `fox.mp3` (`XC108315`, copyright 2012 Alexander Kurthy) and `owl.mp3` (`XC494801`, copyright Alvaro Ortiz Troncoso). Check exact CC NC/SA/ND terms on xeno-canto.
- Five shipped creature SFX (`bee.mp3`, `chime.mp3`, `cricket.mp3`, `frog.mp3`, `puffin.mp3`) contain only an FFmpeg encoder tag (`Lavf63.1.101`) with no documented source, author, or license.
- No UI-level OpenStreetMap ODbL copyright/license attribution notice appears in `index.html` or `game/i18n.js` (the product name OpenStreetMap appears only in FAQ/manual text).
- Seven local Piper ONNX voice models in gitignored `piper_models/` lack bundled `LICENSE` or model-card files, and Gemini TTS API redistribution terms for the 1,857 generated speech clips are undocumented (342 entries in `audio_cache/story_manifest.json` also lack `synthesis_model`).
- `icon-192.png` and `icon-512.png` origin/author/license are undocumented.
- `game/raudavatn-paths.js` cites a removed generator script (fetch_raudavatn_paths.py), which is no longer present in `scripts/`.
- `cloudflare/bug-report-worker.js` privacy policy, retention period, and child-data compliance posture are undocumented.
- Verified clean notice retained: `engine/pdr-motion.js` attributes `Mahony6AxisGravity` to Sensor Zoo (MIT License), and `game/story-score.js` references `STORY_SOUND_CREDITS.txt` (fixed in commit `d565d2f`).

## CI Proposal Status

- `quality/ci/github-actions-ci.proposed.yml` is stored as an inactive local proposal only. No remote workflows, secrets, or `.github/workflows/` files have been enabled.

## Non-Software Verification Still Required

- Physical iPhone (iOS Safari + VoiceOver) and Android (Chrome + TalkBack) testing for real sensor drift, GPS accuracy/multipath, interruption recovery, and bone-conduction spatial clarity has not been performed by automated suites.

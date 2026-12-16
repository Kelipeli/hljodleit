# Audit 08: Story Dialogue, Audio Integrity, Retry, Bookmarks and Offline Readiness

Baseline audited: GitHub v1.27.1 (commit af39dcf).
Implemented in: Local v1.27.7 (Work Package 4).

## 1. Inventory Backup and Preservation
- Created recoverable pre-repair backup in audio_cache/backup_wp4_pre_repair/ containing audio_bundle.json, story_audio_manifest.json, and audio_packs_manifest.json with recorded SHA-256 hashes.
- Preserved full inventory: 7 creature SFX clips, 1,857 TTS clips (including 513 interactive story dialogue clips across is, en, da), 37 acoustic story score cues, and 19 published binary audio packs in docs/.
- Zero Gemini TTS API calls were required for WP4 repairs; all 6 dialogue boundary repairs were recovered directly from original WAV masters in audio_cache/story_masters/.

## 2. Repaired Story Dialogue Boundaries (Critical)
- Source files: audio_cache/audio_bundle.json, scripts/story_audio_manifest.json, audio_cache/story_manifest.json, docs/audio_*_story_ch*.pack.bin.
- Confirmed defects repaired from original WAV masters via waveform envelope cross-correlation and silence boundary detection:
  - en|story|ch2_p06: shortened from 2.98s to 2.07s (removed "It fits!" belonging to ch2_p07).
  - en|story|ch2_p07: expanded from 1.81s to 2.77s (restored opening "It fits!").
  - da|story|ch3_g06: shortened from 8.99s to 6.77s (removed opening sentence of ch3_g07).
  - da|story|ch3_g07: expanded from 3.09s to 5.35s (restored "Åh, min stakkels gamle dør.").
  - da|story|ch5_b03: shortened from 4.77s to 1.73s (removed appended ch5_b04 dialogue).
  - da|story|ch4_b01: expanded from 3.26s to 4.32s (restored opening "Glimrende.").
- Review status: All 6 repaired recordings plus is|story|ch1_granny_07 and is|story|ch1_pip_05 (8 recordings total) remain explicitly marked requires_listening_review until human listening review confirms pronunciation and pacing.

## 3. Post-Extraction Validation and 513-Clip Acoustic Screening (High)
- Source file: scripts/build_storybook_audio.py.
- Added load_bundle_from_published_packs() with SHA-256 verification so validation works on clean GitHub checkouts without private audio_cache/.
- Added evaluate_story_clip_heuristics() with explicit validation states (automatically_validated, requires_listening_review, manually_verified, failed_validation) and tightened silence splitting thresholds.
- Screened all 513 existing story recordings with ffmpeg volumedetect and saved the plain-text review report to quality/audits/story-audio-screening-report.txt (average mean loudness -18.1 dBFS, 16 clips flagged with peaks near 0 dBFS for optional human listening review).

## 4. Per-Pack Download Tracking and Retry Recovery (Critical)
- Source files: engine/voice-player.js, game/app.js.
- Root cause: hasLangAudio treated a language as fully loaded once any clip for that language existed, preventing Retry from re-fetching failed story chapter packs; failed English core pack was reported as a successful bundle load; temporary manifest errors became sticky.
- Fix: Added explicit per-pack state tracking (unloaded, loading, ready, failed), ensurePackLoaded(), recoverable manifest loading (only permanent on 404), prioritized loading (SFX + core + ch1 first, later chapters on demand or during offline preparation), core failure returning false, and async retryMissingStoryClip() in game/app.js that re-fetches the missing pack while preserving scene, line index, branch, and checkpoint.
- Regression tests: tests/wp4_story_and_audio.test.js (tests 2, 3).

## 5. Binary Pack Validation Before Registration (Critical)
- Source file: engine/voice-player.js.
- Root cause: registerBinaryPack checked only span bounds, allowing zero-filled corrupt packs of identical byte length or wrong-language packs to register.
- Fix: Added SHA-256 verification (Web Crypto API with Node crypto fallback) and strict validateBinaryIndex() checking packId, kind, lang, chapter, clipCount, byteLength, non-overlapping integer spans, and language-prefixed clip IDs before registration. Failed replacements preserve previously validated packs.
- Regression tests: tests/wp4_story_and_audio.test.js (test 4).

## 6. Story Bookmark Preservation (Critical)
- Source files: game/app.js (closeStoryPlayer), game/storage.js (saveStoryCheckpoint, pickMostRecentMainCheckpoint).
- Root cause: Skipping the introduction called saveStoryCheckpoint(null, 0, null, null) without passing clearSceneId='intro', causing storage.js to clear prog.checkpoint.sceneId (Chapter 2) instead of intro.
- Fix: Pass 'intro' explicitly when clearing intro; require explicit clearSceneId to delete a checkpoint; record updatedAt timestamps and resolve prog.checkpoint to the most recently interrupted unfinished main chapter.
- Regression tests: tests/wp4_story_and_audio.test.js (tests 6, 7).

## 7. Story Missing-Audio Accessibility and Suspended AudioContext (High)
- Source files: index.html (#storySrLive), game/app.js (syncModalIsolation, announceSR, showMissingStoryAudio, retryMissingStoryClip, readMissingStoryLine), engine/voice-player.js (playClip).
- Fix: Added persistent #storySrLive inside the aria-modal #storyPlayerCard dialog, isolated background #srLive when Story Player is open, routed story announcements exclusively to #storySrLive to prevent duplicates, kept Read this line on the current line until Continue is pressed, relocated focus to #storyPlayerLine before hiding #storyMissingWrap on Retry, and guarded playClip against hanging on a suspended or interrupted AudioContext.
- Regression tests: tests/wp4_story_and_audio.test.js (tests 5, 8).

## 8. Honest Offline Readiness and Clean-Checkout Testing (High)
- Source files: game/app.js (prepareOfflineAudioForLang), sw.js (warmAudioUrls), game/i18n.js, tests/phase123_regression.test.js, tests/test_embed_audio.py.
- Fix: Prepare Offline Audio now reports offlineUnavailable when Service Worker caching is unavailable instead of falsely reporting offlineReady. Service Worker progress and result messages include lang and requestId so stale language downloads cannot overwrite the newly selected language. Separated public binary pack integrity verification from private master comparison in tests/phase123_regression.test.js.
- Final published selected-language sizes (including 129.8 KB shared SFX): Icelandic 17.52 MB, English 16.95 MB, Danish 15.30 MB.
- Regression tests: tests/wp4_story_and_audio.test.js (tests 9, 10) and tests/phase123_regression.test.js (test 43).

## Remaining Human and Physical-Device Verification
- Human listening review is still required for the 8 recordings marked requires_listening_review (en|story|ch2_p06, en|story|ch2_p07, da|story|ch3_g06, da|story|ch3_g07, da|story|ch4_b01, da|story|ch5_b03, is|story|ch1_granny_07, is|story|ch1_pip_05) and optional review of the 16 near-0 dBFS clips in story-audio-screening-report.txt.
- Physical phone testing on iPhone Safari (VoiceOver) and Android Chrome (TalkBack) — including real offline airplane-mode playback, Retry after network drop, and phone call AudioContext interruption — has not yet been performed.

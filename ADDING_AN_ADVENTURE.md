# Adding an Adventure

This guide describes how to add a new interactive fairytale story chapter or adventure mode cleanly on top of the modular SoundSeekers 2.0 architecture.

## 1. Author Chapter Data (`game/content.js` and `game/story-content.js`)

- Register the chapter metadata entry inside `STORYBOOK_CHAPTERS` in `game/content.js` with a unique chapter ID (`ch6`, `ch7`, etc.) and unlock milestone.
- Add the scene scripts, branching choices, deterministic target scene IDs, checkpoint keys, and trilingual `is`/`en`/`da` clip IDs and transcripts in `game/story-content.js`.
- Preserve existing published chapters and clip IDs so legacy save migrations (`soundseekers_story_progress_v1`) stay idempotent.

## 2. Chapter ID Support and Remaining Edge Cases

- `game/storage.js` now uses generalized `KNOWN_CHAPTER_RE = /^ch[1-9]\d*$/` (accepts `ch6` and higher with zero `engine/` changes) and exports `STORY_MILESTONES_BY_AGE` as the single source of truth for unlock milestones across `under6`, `age6to12`, and `adult`.
- Note: `game/storage.js` caps normalized chapter ID lists at 12 entries (`.slice(0, 12)`), and `game/app.js` currently creates `storage` without passing an explicit `knownChapters` allowlist.
- Note on `engine/voice-player.js`: `inferChapterFromClipId()` handles `ch<N>_...` and `ch<N>t_...` clip IDs cleanly for `ch6+`, while bare clip IDs without an underscore (e.g. `en|story|ch99`) still fall through to a legacy `'ch1'` rule. Always include the underscore prefix (`ch6_n01`, `ch6t_01`, etc.) for new chapter clips.
- Existing regression test `tests/game_content.test.js` asserts `STORYBOOK_CHAPTERS.length === 5` for the current shipped story; update that expectation intentionally when shipping a new chapter.

## 3. Score Cues (`game/story-score.js`)

- `game/story-score.js` stores embedded base64 MP3 acoustic score cues (~2.17 MB synchronous JS; credits at `STORY_SOUND_CREDITS.txt`). Keep spoken narration separate from score cues so focus ducking and Screen Reader Mode silence guards continue to work.
- Do not lazy-load `game/story-score.js` without updating `embed_audio.py` (see Phase 11 note in `TECHNICAL_DEBT.md`).

## 4. Update Audio Pack Routing

- Register every new chapter's trilingual clips in its own dedicated story pack (for example `audio_<lang>_story_ch6`) via the pack manifest (`clipPackMap`) so `engine/voice-player.js` downloads only the chapter being played.
- Never bundle new chapter audio into `audio_<lang>_core`, which keeps initial offline downloads compact.
- Verify the manifest and binary pack hashes via `python -X utf8=0 scripts/validate_audio_catalog.py` and `python -X utf8=0 -m unittest discover -s tests -p "test_audio_foundation.py"`.

## 5. Check Playback and Unlock Integration (`game/story-player.js`, `game/storage.js`)

- `game/story-player.js` reads chapter definitions dynamically and supports pause, resume, step-back, language switch, missing-audio recovery, and per-scene checkpoints.
- `game/storage.js` owns unlock persistence under `KEYS.STORY_PROGRESS` (`soundseekers_story_progress_v1`). Keep discovery counts distinct from portal homecoming counts.
- Verify Explorer tone mode continues to suppress fairytale story auto-reactions as required.

## 6. Verify Accessibility and Tests

- Confirm focus moves cleanly to the story player heading on open, stays trapped/isolated appropriately while playing, and returns to the Storybook button on close.
- Confirm `#storySrLive` announcements stay synchronized with transcripts and never double-echo when Screen Reader Mode is active.
- Run `node --test tests/game_simulation.test.js` (covers all chapter branching routes, checkpoints, and legacy migrations).
- Run `node --test --test-concurrency=2 tests/*.test.js` and `python -X utf8=0 scripts/validate_audio_catalog.py`.

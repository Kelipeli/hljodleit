# Adding an Adventure

This guide describes how to add a new interactive fairytale story chapter or adventure mode cleanly on top of the modular SoundSeekers 2.0 architecture.

## 1. Author Chapter Data (`game/content.js` and `game/story-content.js`)

- Register the chapter metadata entry inside `STORYBOOK_CHAPTERS` in `game/content.js` (around line 914) with a unique chapter ID and unlock milestone.
- Add the scene scripts, branching choices, deterministic target scene IDs, checkpoint keys, and trilingual `is`/`en`/`da` clip IDs and transcripts in `game/story-content.js`.
- Preserve existing published chapters and clip IDs so legacy save migrations (`soundseekers_story_progress_v1`) stay idempotent.

## 2. Watch Known Hardcoded Chapter Traps

- `game/storage.js`: `KNOWN_CHAPTER_RE = /^ch[1-5]$/` (around line 363) will silently drop `ch6` or higher on load unless updated.
- `game/storage.js`: `STORY_MILESTONES_BY_AGE` (around lines 643-665) duplicates chapter unlock milestones across the three age profiles (`under6`, `age6to12`, `adult`).
- `engine/voice-player.js`: line 93 falls back to matching `ch[1-5]` for bare chapter preview clips whenever `clipPackMap` is absent.

## 3. Score Cues (`game/story-score.js`)

- `game/story-score.js` stores embedded base64 MP3 acoustic score cues (~2.17 MB synchronous JS). Keep spoken narration separate from score cues so focus ducking and Screen Reader Mode silence guards continue to work.

## 3. Update Audio Pack Routing

- Register every new chapter's trilingual clips in its own dedicated story pack (for example `audio_<lang>_story_ch6`) via the pack manifest (`clipPackMap`) so `engine/voice-player.js` downloads only the chapter being played.
- Never bundle new chapter audio into `audio_<lang>_core`, which keeps initial offline downloads compact.
- Verify the manifest and binary pack hashes via `python -X utf8=0 scripts/validate_audio_catalog.py` and `python -X utf8=0 -m unittest discover -s tests -p "test_audio_foundation.py"`.

## 4. Check Playback and Unlock Integration (`game/story-player.js`, `game/storage.js`)

- `game/story-player.js` reads chapter definitions dynamically and supports pause, resume, step-back, language switch, missing-audio recovery, and per-scene checkpoints.
- `game/storage.js` owns unlock persistence under `KEYS.STORY_PROGRESS` (`soundseekers_story_progress_v1`). Keep discovery counts distinct from portal homecoming counts.
- Verify Explorer tone mode continues to suppress fairytale story auto-reactions as required.

## 5. Verify Accessibility and Tests

- Confirm focus moves cleanly to the story player heading on open, stays trapped/isolated appropriately while playing, and returns to the Storybook button on close.
- Confirm `#storySrLive` announcements stay synchronized with transcripts and never double-echo when Screen Reader Mode is active.
- Run `node --test tests/game_simulation.test.js` (covers all chapter branching routes, checkpoints, and legacy migrations).
- Run `node --test --test-concurrency=2 tests/*.test.js` and `python -X utf8=0 scripts/validate_audio_catalog.py`.

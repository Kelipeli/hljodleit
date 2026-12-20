# Adding an Adventure

This guide describes how to add a new interactive fairytale story chapter or adventure mode cleanly on top of the modular SoundSeekers 2.0 architecture.

## 1. Author Chapter Data (`game/story-content.js`)

- Add the new chapter entry inside `STORYBOOK_CHAPTERS` with a unique chapter ID, unlock milestone, and scene sequence.
- Keep branching choices explicitly typed with deterministic target scene IDs and checkpoint keys so mid-branch close and resume remain exact.
- Supply complete Icelandic (`is`), English (`en`), and Danish (`da`) clip IDs and transcript text for every line and choice.
- Preserve existing published chapters and clip IDs so legacy save migrations (`soundseekers_story_progress_v1`) stay idempotent.

## 2. Wire Score Cues (`game/story-score.js`)

- Map optional acoustic score cues cleanly in `game/story-score.js` without embedding Web Audio construction inside content files.
- Keep all spoken narration separate from background SFX so focus ducking and Screen Reader Mode silence guards continue to work.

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

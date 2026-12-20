# Adding a Creature

This guide explains how to add a new creature to SoundSeekers 2.0 cleanly while preserving trilingual parity, spatial audio consistency, and catalog validation. See also `CREATURE_AUTHORING.md` for deeper asset specification notes.

## 1. Define the Creature Entry (`game/content.js`)

- Add a unique lowercase ASCII `id` to `CREATURES` in `game/content.js`, or scaffold a new draft with `scripts/create_creature.py`.
- Include display names, acoustic cue metadata, discovery phrases, educational facts, and the full riddle bank in `is`, `en`, and `da` directly inside `game/content.js` (not `game/i18n.js`).
- Keep spoken phrasing concise, child-safe, and free of decorative emoji characters so screen readers read cleanly.

## 2. Check Shared UI Copy (`game/i18n.js`)

- Only add shared UI strings (if needed) to `game/i18n.js` identically across `is`, `en`, and `da`.
- Verify key parity with `node --test tests/game_content.test.js`.

## 3. Supply Audio Assets (No Paid API Calls During Routine Work)

- Provide one clean mono/stereo creature SFX recording compatible with Web Audio decoding and bone-conduction headphones (or reuse an existing `sfxId` during prototyping).
- Avoid excessive leading/trailing silence, clipping, or extreme narrow-band frequencies that collapse under the rear-facing low-pass pinna filter (`engine/spatial-audio.js`).
- Register all required trilingual TTS clips (`name_<id>`, riddles, facts) in the audio catalog manifest without overwriting existing creature packs.
- Note: `scripts/validate_creatures.py` checks `docs/audio_packs_manifest.json` (not raw `audio/` folders). Use `--creature <id> --mode draft` when prototyping without published release audio packs; default release mode enforces `missingAudio=0` for every creature marked `status=release`.

## 4. Check Progression, Tests, and Story Integration

- Runtime logic in `game/rules.js` does not hardcode a 7-creature limit.
- Existing regression tests in `tests/game_content.test.js` and `tests/creature_framework.test.js` DO assert the current shipped 7-creature roster (exact length 7 and fixed ID list/ordering); update those test expectations intentionally when shipping a new creature.
- Optionally add character reactions or chapter unlocks in `game/story-content.js` and `game/storage.js` (`STORY_MILESTONES_BY_AGE`). Do not rewrite existing published chapters.

## 5. Validate

- Run `python -X utf8=0 scripts/validate_creatures.py` (must report 0 errors and 0 missing audio for release creatures).
- Run `python -X utf8=0 scripts/validate_audio_catalog.py`.
- Run `node --test tests/game_content.test.js tests/creature_framework.test.js`.
- Run `python -X utf8=0 -m unittest discover -s tests -p "test_creature_framework.py"`.
- Run the full JavaScript suite (`node --test --test-concurrency=2 tests/*.test.js`).

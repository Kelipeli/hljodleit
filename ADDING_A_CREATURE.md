# Adding a Creature

This guide explains how to add a new creature to SoundSeekers 2.0 cleanly while preserving trilingual parity, spatial audio consistency, and catalog validation. See also `CREATURE_AUTHORING.md` for deeper asset specification notes.

## 1. Define the Creature Entry (`game/content.js`)

- Add a unique lowercase ASCII `id` to `CREATURES` in `game/content.js`.
- Provide base acoustic tuning metadata (playback interval range, volume scale, speed characteristics) and ensure the creature fits cleanly within the spread protocol.
- Add creature educational facts in `is`, `en`, and `da` so My Collection and discovery prompts stay complete across all languages.

## 2. Add Trilingual Localization and Riddles (`game/i18n.js`)

- Add the creature's display name, short audio cue hint, discovery phrase, and full riddle bank identically across `is`, `en`, and `da`.
- Check every new key with `node --test tests/game_content.test.js`, which fails on any missing translation key across the three languages.
- Keep spoken phrasing concise, child-safe, and free of decorative emoji characters so screen readers read cleanly.

## 3. Supply Audio Assets (No Paid API Calls During Routine Work)

- Provide one clean mono/stereo creature SFX recording compatible with Web Audio decoding and bone-conduction headphones.
- Avoid excessive leading/trailing silence, clipping, or extreme narrow-band frequencies that collapse under the rear-facing low-pass pinna filter (`engine/spatial-audio.js`).
- Register all required trilingual TTS clips (`name_<id>`, riddles, facts) in the audio catalog manifest without overwriting existing creature packs.
- Note that `validate_creatures.py` checks release completeness (`missingAudio=0`) for every creature marked `status=release`.

## 4. Check Progression and Story Integration (`game/rules.js`, `game/story-content.js`)

- Confirm level unlock rules and `activeCountPref` caps in `game/rules.js` handle the expanded `CREATURES` count without assuming a hardcoded length of 7.
- Optionally add character reactions or chapter unlocks in `game/story-content.js` and `game/storage.js` (story milestones). Do not rewrite existing published chapters.

## 5. Validate

- Run `python -X utf8=0 scripts/validate_creatures.py` (must report 0 errors and 0 missing audio for release creatures).
- Run `python -X utf8=0 scripts/validate_audio_catalog.py`.
- Run `node --test tests/game_content.test.js`.
- Run `python -X utf8=0 -m unittest discover -s tests -p "test_creature_framework.py"`.
- Run the full JavaScript suite (`node --test --test-concurrency=2 tests/*.test.js`).

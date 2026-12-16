# SoundSeekers Creature Authoring Guide

This guide explains how to design, validate, and prepare new creatures for SoundSeekers without needing to rewrite the core game engine.

## 1. How the Creature Framework Works

Every creature in SoundSeekers is described by plain data:
- A permanent lowercase ID (such as `cricket`, `owl`, or `freyja_arctic_fox`).
- Localized names and educational facts in Icelandic (`is`), English (`en`), and Danish (`da`).
- A sound effect ID and a call interval in milliseconds (how often the creature calls out while hiding).
- Riddles organized by language (`is`, `en`, `da`) and difficulty (`easy`, `medium`, `hard`).
- An optional collection group (such as `core` or `icelandic_wildlife`).

The game resolves special characters by permanent ID rather than list position. For example, Pip the tutorial cricket is always looked up by the ID `cricket`, even if the creature list is reordered.

Draft creatures live as standalone JSON files (starting from `creatures/template.creature.json`) and are NOT added to the live game until their facts are verified, their recordings are ready, and they pass release validation.

## 2. How Permanent Creature IDs Work

Choose a short, permanent lowercase ID using only letters, digits, and underscores (2 to 24 characters, starting with a letter). Examples: `arctic_seal`, `freyja_arctic_fox`, `snowy_owl`.

Important rules for permanent IDs:
- Never change an existing creature's ID after it has been released. Saved player collections, rescue counts, and audio identifiers all depend on the permanent ID.
- Never reuse an existing core ID (`cricket`, `frog`, `chime`, `owl`, `puffin`, `fox`, `bee`).

## 3. Step-by-Step: Creating a New Creature Draft

Step 1. Preview a new creature draft and see its full audio recording checklist (no files are written yet):
```powershell
python scripts/create_creature.py --id arctic_seal --name-is "Selur" --name-en "Arctic Seal" --name-da "Arktisk sæl" --collection ocean_creatures
```

Step 2. When the preview looks right, write the draft file explicitly with `--apply` and `--out`:
```powershell
python scripts/create_creature.py --id arctic_seal --name-is "Selur" --name-en "Arctic Seal" --name-da "Arktisk sæl" --collection ocean_creatures --apply --out creatures/examples/arctic_seal.creature.json
```

Step 3. Open the new draft file and fill in:
- `descriptions` in `is`, `en`, and `da`.
- `facts` in `is`, `en`, and `da`. Keep `factsMetadata.needsContentVerification` set to `true` until an educator or subject expert verifies the facts.
- `riddles` for `is`, `en`, and `da`, with at least one riddle in `easy`, `medium`, and `hard`.
  - Each riddle has `key` (such as `r0`, `m0`, `h0`), `q` (the spoken question), `choices` (at least 2 answers), and `correct` (the 0-based index of the right answer: 0 for the first choice, 1 for the second, 2 for the third).
  - If the exact same spoken question is reused across two difficulty tiers, reuse the same `key` so you do not need duplicate recordings. Never reuse the same `key` for two different spoken questions.

## 4. Complete Walkthrough Using the Freyja Example

The repository includes a completed example draft at `creatures/examples/freyja.creature.json` for Freyja the Arctic Fox (`id: "freyja_arctic_fox"`, `collection: "icelandic_wildlife"`). Freyja is for development and testing only and is NOT included in the published 7-creature game.

Step 1. Validate Freyja as a draft:
```powershell
python scripts/validate_creatures.py --file creatures/examples/freyja.creature.json --mode draft
```
Expected result: `Validation Result: PASS` with 0 confirmed errors and warnings listing the missing placeholder recordings and the fact verification reminder.

Step 2. Check what Freyja still needs before a release:
```powershell
python scripts/validate_creatures.py --file creatures/examples/freyja.creature.json --mode release
```
Expected result: `Validation Result: FAIL` (exit code 1) with an exact checklist of everything missing: `status` must be `release`, `factsMetadata.needsContentVerification` must be `false`, `audio.audioStatus` must not be `placeholder`, and all 28 required recordings (1 sound effect + 15 core speech clips + 12 riddle clips across `is`, `en`, and `da`) must exist in the audio packs.

Step 3. Test Freyja as a disposable eighth creature in the automated game simulation (without modifying production `game/content.js`):
```powershell
node --test tests/creature_framework.test.js
```
This runs Freyja through spawning, capture, riddles, Fairytale Portal delivery, dynamic Collection totals (8 creatures), localized rendering (`is`, `en`, `da`), and saved-progress preservation when Freyja is later disabled.

## 5. Identifying, Replacing, and Validating Recordings

Every creature needs:
- One language-independent sound effect: `sfx|<id>` (stored in `audio_sfx`).
- Five core speech recordings per language (`is`, `en`, `da`): `<lang>|<id>|fact`, `win`, `win2`, `wrong`, `wrong2`.
- One spoken riddle recording per distinct riddle key per language: `<lang>|<id>|<key>`.

To inspect an existing recording and find its owning package:
```powershell
python scripts/replace_audio_clip.py --clip-id "en|owl|fact"
```

To preview replacing a recording with a new MP3/WAV/OGG file (validates real audio decoding with local ffmpeg/ffprobe without changing any files):
```powershell
python scripts/replace_audio_clip.py --clip-id "en|owl|fact" --input path\to\new_owl.mp3
```

To stage one or more replacements safely in a disposable folder (multiple replacements into the same `--stage-dir` accumulate cleanly and preserve original backups):
```powershell
python scripts/replace_audio_clip.py --clip-id "en|owl|fact" --input path\to\new_owl.mp3 --apply --stage-dir .\tmp_stage
python scripts/replace_audio_clip.py --clip-id "en|bee|fact" --input path\to\new_bee.mp3 --apply --stage-dir .\tmp_stage
```

To validate the staged audio catalog (fast structural check, or `--decode` for full ffmpeg decoding of every clip):
```powershell
python scripts/validate_audio_catalog.py --docs-dir .\tmp_stage\packs
python scripts/validate_audio_catalog.py --docs-dir .\tmp_stage\packs --decode
```

## 6. Resolving Common Validation Errors

- "Placeholder template ID must be replaced": Change `id` from `replace_with_permanent_id` to a real lowercase ID.
- "Creature ID conflicts with an existing production creature": Pick a new unique ID.
- "Invalid 'correct' answer index": Remember choices are counted starting from 0 (0 = first choice, 1 = second choice, 2 = third choice).
- "Reuses riddle key with conflicting spoken question text": Either make the spoken `q` text identical or give the second riddle a new unique `key`.
- "Language is missing riddle keys present in other languages": Ensure `is`, `en`, and `da` define the same set of riddle keys.
- "Unreasonable call intervalMs": Use a value between 800 and 6000 milliseconds (2200 is the standard default).
- "Invalid or unplayable audio file": Re-export the recording as a standard playable MP3, WAV, or OGG file and confirm it plays cleanly before staging.

## 7. Preserving Saved Player Progress & Future Creature Collections

Saved player collections (`soundseekers_collection_v1`) store counts by permanent creature ID. If an optional creature collection (such as `icelandic_wildlife`, `ocean_creatures`, `farm_animals`, or `musical_instruments`) is enabled and later disabled:
- `getEligibleCreatures(CREATURES, { enabledCollections })` filters active creatures cleanly by their `collection` field (defaulting to `core`).
- Previously saved rescues for a disabled creature remain safely stored in `soundseekers_collection_v1` and are never erased.
- Future collections will declare a collection ID, list of creature definitions, supported languages, and audio package references (`clipPackMap` in `audio_packs_manifest.json` already routes custom packages without code changes).

## 8. Preparing a Validated Creature for a Future Release

1. Verify all educational facts with a reviewer and set `factsMetadata.needsContentVerification` to `false`.
2. Record and decode-verify all required audio clips (`sfx` + speech + riddles in `is`, `en`, `da`).
3. Set `status` to `"release"` and `audio.audioStatus` to `"verified"`.
4. Confirm `python scripts/validate_creatures.py --file <your_file> --mode release` passes with 0 errors once the recordings are packed.
5. Run the full JavaScript and Python regression suites (`node --test tests/*.test.js` and `python -m unittest discover -s tests`) before publishing.

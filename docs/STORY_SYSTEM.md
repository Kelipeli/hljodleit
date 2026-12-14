# Hljóðleit / SoundSeekers — Interactive Fairytale Story System (Phase 1)

## Overview

Phase 1 transforms the Fairytale Storybook into an interactive, voice-acted audio adventure with consistent character voices across Icelandic (`is`, default), English (`en`), and Danish (`da`).

All dialogue, narration, choices, and scene structures live in a single authoritative source file:
- `scripts/story_content_bank.json`

The audio build tool (`scripts/build_storybook_audio.py`) exports the runtime module `game/story-content.js` directly from `scripts/story_content_bank.json`, so transcripts, fallback text, and Gemini-generated audio clips can never drift out of sync.

## Characters and Gemini Voices

All characters keep the same Gemini voice across every scene and all three languages:

- **Narrator** (`narrator`): Gemini voice `Aoede`. Warm children's audiobook narrator with natural pacing and restrained wonder.
- **Pip the Giggle Cricket** (`pip`, creature ID `cricket`): Gemini voice `Puck`. Cheerful, curious, slightly mischievous, convinced he is a brilliant musician.
- **Bubbles the Bubble Frog** (`bubbles`, creature ID `frog`): Gemini voice `Fenrir`. Warm, comically self-assured navigator who blows bubbles when nervous.
- **Granny Moss** (`granny`, keeper of the Fairytale Portal): Gemini voice `Leda`. Warm, clever, gently humorous storyteller who takes the player seriously.

Gemini is strictly a development-time production tool. Zero Gemini API calls occur at runtime, and no GPS coordinates or player data are ever transmitted.

## Phase 1 Scenes and Audio

- **Introductory Adventure (`intro`)**: *The Great Fairytale Mix-Up* (approximately 30–45 seconds). Offered on first launch alongside the guided rescue and replayable anytime from the Storybook.
- **Chapter 1 (`ch1`)**: *The Door That Knocked Back*. Includes a Pip-first opening when Pip was the first creature returned home, a short alternative opening when another creature returned first, one interactive 3-option decision (*Knock back*, *Ask who is there*, *Let Pip investigate*) with no timer or wrong answer, and a shared ending introducing the mysterious knocking motif.
- **Chapter 2 Teaser (`ch2_teaser`)**: *The Brook That Forgot Its Song*. Unlocks after completing Chapter 1 while preserving legacy Chapters 2 through 5.
- **Character Rescue Reactions**: Short, non-repeating greeting, escort, and homecoming lines for Pip and Bubbles that respect Explorer tone, speech settings, and urgent boundary warnings.
- **Visit Fairytale Land (Fairytale Meadow)**: An evolving 30–36 second audio scene featuring ambient breeze, portal chime, calls from returned creatures, Granny Moss's greeting, optional Pip/Bubbles remarks once returned, and an occasional distant mysterious knock.

## Generating and Updating Story Audio

The build script uses SHA-256 content fingerprinting (`audio_cache/story_manifest.json`) and batches clips by `(language, speaker)` into one Gemini TTS master WAV per batch, then slices clips using silence detection that preserves natural internal dramatic pauses.

1. Preview the build plan (0 API calls) and export `game/story-content.js`:
   `python scripts/build_storybook_audio.py --dry-run`
2. Synthesize only new or changed clips across all three languages:
   `python scripts/build_storybook_audio.py --synthesize --langs is,en,da`
3. Generate the local listening preview (`story-preview.html`):
   `python scripts/build_storybook_audio.py --dry-run --preview`
4. Build local offline bundles without copying to Downloads or Google Drive:
   `python embed_audio.py --bump none --local-only`

## Adding a New Character or Chapter

1. **Add a character**: Add a new entry under `characters` in `scripts/story_content_bank.json` with a distinct Gemini voice, creature ID (or `null`), and `is`/`en`/`da` names. Add the speaker display name under `storyUi.speakers` in `game/i18n.js`.
2. **Add a chapter or scene**: Add new dialogue lines to `clips` (each with unique `id`, `scene`, `speaker`, `is`, `en`, `da`) and add the scene event list under `scenes` (supporting `dialogue`, `sfx`, `pause`, `branch_if_pip_first`, `choice`, and `complete`).
3. **Regenerate only the new clips**: Run `python scripts/build_storybook_audio.py --synthesize --langs is,en,da`. Unchanged clips remain cached with 0 API calls.
4. **Rebuild locally and test**: Run `python embed_audio.py --bump none --local-only` and `node --test tests/game_simulation.test.js tests/motion_lab.test.js`.

## Manual Phone & Screen-Reader Testing Checklist

- Open `story-preview.html` locally in a browser and listen to Icelandic, English, and Danish clips for Pip, Bubbles, Granny Moss, and Narrator to confirm voice consistency, pronunciation, and natural dramatic pauses.
- On an iPhone with VoiceOver ON (Screen Reader Only mode enabled), open the Storybook, play *The Great Fairytale Mix-Up* and *Chapter 1*, and confirm that the recorded audio drama plays cleanly without VoiceOver reading the full transcript over the actors.
- At the Chapter 1 door choice, verify all three native buttons (*Knock back*, *Ask who is there*, *Let Pip investigate*) are reachable by swipe, wait patiently with no timer, and lead into the shared ending.
- Verify that Pause, Resume, Back 10 seconds, Restart, Read Transcript, and Close Story all work cleanly and restore focus sensibly.
- Verify that finishing *The Great Fairytale Mix-Up* and tapping *Start first rescue* triggers iOS motion permissions inside the direct tap without hanging.
- Verify that discovering a creature without bringing it home does not unlock Chapter 1, while completing a homecoming (or guided first rescue) unlocks Chapter 1 immediately.
- Verify *Visit Fairytale Land* plays the evolving meadow scene and stops immediately when pressing Stop or switching tabs.
- Verify Airplane Mode / offline playback after loading the audio pack once.

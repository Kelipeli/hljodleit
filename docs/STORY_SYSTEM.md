# Hljóðleit / SoundSeekers — Interactive Fairytale Story System

## Overview

The Fairytale Storybook is a complete 5-chapter interactive, voice-acted audio adventure with consistent character voices across Icelandic (`is`, default), English (`en`), and Danish (`da`).

All dialogue, narration, choices, and scene structures live in a single authoritative source file:
- `scripts/story_content_bank.json`

The audio build tool (`scripts/build_storybook_audio.py`) exports the runtime module `game/story-content.js` directly from `scripts/story_content_bank.json`, so transcripts, fallback text, and Gemini-generated audio clips stay synchronized.

## Characters and Gemini Voices

All characters keep the same Gemini voice across every scene and all three languages:

- Narrator (`narrator`): Gemini voice `Aoede`. Warm children's audiobook narrator with natural pacing and restrained wonder.
- Pip the Giggle Cricket (`pip`, creature ID `cricket`): Gemini voice `Puck`. Cheerful, curious, slightly mischievous, convinced he is a brilliant musician.
- Bubbles the Bubble Frog (`bubbles`, creature ID `frog`): Gemini voice `Fenrir`. Warm, comically self-assured navigator who blows bubbles when nervous.
- Granny Moss (`granny`, keeper of the Fairytale Portal): Gemini voice `Leda`. Warm, clever, gently humorous storyteller who takes the player seriously.

Gemini is strictly a development-time production tool. Zero Gemini API calls occur at runtime, and no GPS coordinates or player data are ever transmitted.

## Scenes, Branches and Audio Inventory

- Introductory Adventure (`intro`): The Great Fairytale Mix-Up. Offered on first launch alongside the guided rescue and replayable anytime from the Storybook.
- Chapter 1 (`ch1`): The Door That Knocked Back. Includes a Pip-first opening and an alternative opening when another creature returned first, plus a 3-option interactive decision.
- Chapter 2 Teaser (`ch2_teaser`): The Brook That Forgot Its Song. Unlocks after completing Chapter 1.
- Chapters 2 through 5 (`ch2`, `ch3`, `ch4`, `ch5`): Full voice-acted chapters, each with three untimed interactive branches and a shared continuation.
- Character Rescue Reactions and Fairytale Meadow: Short, non-repeating greeting, escort, and homecoming lines for Pip and Bubbles plus the evolving Fairytale Meadow audio scene.
- Published inventory: 7 creature SFX clips, 1,857 TTS clips (including 513 interactive story clips across is, en, and da), 37 acoustic story score cues, packaged into 19 SHA-256 verified binary packs in `docs/`.

## Binary Packs, Retry, Bookmarks and Accessibility

- Prioritized pack loading: On startup, the voice player loads shared SFX, the active language core pack, and Chapter 1. Chapters 2 through 5 load on demand when opened or during deliberate offline preparation.
- Per-pack state and Retry: Every pack is tracked independently (`unloaded`, `loading`, `ready`, `failed`). Pressing Retry on a missing story clip triggers a genuine new download request via `ensurePackLoaded()` while preserving the player's scene, line index, branch, and checkpoint.
- Pre-registration validation: `engine/voice-player.js` verifies SHA-256 checksums, pack metadata, non-overlapping integer spans, and language-prefixed clip IDs before registering any binary pack, preserving previously validated audio if a replacement fails.
- Independent bookmarks: Each chapter, introduction, and teaser maintains its own checkpoint. Skipping the introduction or finishing a teaser never erases an unfinished main chapter bookmark. Continue Story always resumes the most recently interrupted unfinished main chapter.
- Modal screen-reader live region: `#storyPlayerCard` contains a dedicated `#storySrLive` live region while background `#srLive` is isolated via `aria-hidden="true"`. Recorded story narration remains playable in Screen Reader Only mode, and Read this line announces speaker and dialogue through `#storySrLive` while keeping the player on the current line until they choose Continue.
- Honest offline readiness: Prepare Offline Audio reports `offlineUnavailable` whenever Service Worker caching is unavailable, and tags Service Worker progress and completion messages with `lang` and `requestId` so earlier downloads cannot overwrite a newly selected language.

## Generating, Validating and Reviewing Story Audio

The build script uses SHA-256 content fingerprinting (`scripts/story_audio_manifest.json`) and supports four validation states: `automatically_validated`, `requires_listening_review`, `manually_verified`, and `failed_validation`.

1. Validate all 513 story clips (works on clean checkouts using published binary packs, 0 API calls):
   `python scripts/build_storybook_audio.py --validate`
2. Preview the build plan (0 API calls) and export `game/story-content.js`:
   `python scripts/build_storybook_audio.py --dry-run`
3. Synthesize only new or changed clips across all three languages:
   `python scripts/build_storybook_audio.py --synthesize --langs is,en,da`
4. Rebuild local offline bundles and binary packs:
   `python embed_audio.py --bump none --local-only`
5. Run automated JS and Python verification:
   `node --test tests/wp4_story_and_audio.test.js tests/phase123_regression.test.js`
   `python -m unittest tests/test_embed_audio.py`

## Human Listening Review and Physical Phone Checklist

- Listen to all recordings marked `requires_listening_review` in `scripts/story_audio_manifest.json` before promoting them to `manually_verified`.
- On an iPhone with VoiceOver ON (Screen Reader Only mode enabled) and Android Chrome with TalkBack ON, play the introduction and chapters to verify recorded narration plays cleanly without screen-reader overlap, choices are reachable by swipe, and missing-audio recovery announces cleanly via `#storySrLive`.
- Verify Airplane Mode / offline playback after using Prepare Offline Audio, and verify Retry recovers a failed chapter download once connectivity returns.

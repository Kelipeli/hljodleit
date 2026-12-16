# SoundSeekers / Hljodleit Audio Architecture & Maintenance Guide

This guide explains how SoundSeekers audio recordings are organized, identified, validated, and safely replaced without requiring a private master audio cache or external AI API calls.

## 1. Authoritative Files vs. Generated Artifacts

Authoritative source files (edit these when changing content or logic):
- `game/content.js`: Creature definitions, creature facts, riddle references, movement challenges, and storybook chapter metadata.
- `game/story-content.js`: Interactive story scenes, dialogue events, choices, and speaker metadata.
- `game/i18n.js`: Trilingual UI strings and spoken prompts (`is`, `en`, `da`).
- `scripts/story_content_bank.json`: Master interactive story dialogue text, speakers, and scene assignments.
- `scripts/story_audio_manifest.json`: Portable SHA-256 and validation status manifest for generated story clips.
- `scripts/movement_challenges_bank.json`: Movement challenge text bank.
- `engine/voice-player.js`: Runtime binary pack loader, authoritative `clipPackMap` router, 40-clip LRU decoded buffer cache, and offline playback queue.
- `embed_audio.py`: Build script that packs binary audio files, emits `audio_packs_manifest.json` with `clipPackMap`, updates `sw.js` checksums, and builds standalone HTML.
- `sw.js`: Service worker template for cache-first verified audio pack storage.

Generated artifacts (never edit these manually):
- `docs/audio_packs_manifest.json`: Generated binary pack manifest (format `hljodleit-bin-manifest-v1`).
- `docs/*.pack.bin` and `docs/*.pack.json`: Generated compact binary MP3 containers and byte-offset indexes (19 packs total in the current release).
- `docs/index.html`, `docs/sw.js`, `docs/motion-lab.html`: Generated web deployment outputs.
- `soundseekers-poc.html`: Generated standalone single-file HTML build with inline `EMBEDDED_AUDIO`.
- `audio_cache/audio_bundle.json`: Private local master bundle (gitignored). Can always be reconstructed cleanly from `docs/*.pack.{bin,json}` via `embed_audio.reconstruct_bundle_from_published_packs()`.

## 2. Stable Audio Identifier Convention

Every recording is addressed by a logical identifier that is completely independent of its source filename, AI voice provider, voice actor, storage location, or owning binary package. Replacing a recording keeps the exact same logical identifier.

Existing and future identifier formats:
- Creature sound effects (language-independent, `sfx` pack): `<creature_id>` (displayed as `sfx|<creature_id>` in tools), for example `owl`, `cricket`, `puffin`.
- Creature speech and facts: `<lang>|<creature_id>|fact`, `<lang>|<creature_id>|win`, `<lang>|<creature_id>|win2`, `<lang>|<creature_id>|wrong`, `<lang>|<creature_id>|wrong2`, `<lang>|<creature_id>|h0..h4`. Example: `is|owl|fact`.
- Creature riddles: `<lang>|<creature_id>|r<n>` (for example `is|cricket|r0`). Multiple riddle entries may intentionally share one `key` when the same spoken question is reused across difficulties (currently 210 riddle references map to 189 distinct riddle audio keys per language).
- Movement challenges: `<lang>|mv|<challenge_id>`, for example `en|mv|mv_e_j1`.
- System instructions and tutorials: `<lang>|sys|<prompt_key>`, for example `is|sys|tut_s1_outdoor`.
- Fairytale Portal audio: `<lang>|portal|<portal_key>`, for example `da|portal|carry_1`.
- Interactive story dialogue: `<lang>|story|<clip_id>`, for example `da|story|intro_nar_01` or `en|story|ch2t_pip_01`.
- Legacy storybook chapter readings: `<lang>|story|ch<n>`, for example `en|story|ch1`.

Future expansion conventions:
- New creature recordings: choose a lowercase alphanumeric `<creature_id>` (for example `seal`), add `sfx|seal` plus `<lang>|seal|fact`, `win`, `win2`, `wrong`, `wrong2`, and `r0..rN`.
- New adventure or chapter recordings: use `<lang>|story|ch<N>_<speaker>_<nn>` or `<lang>|story|<adventure_id>_<speaker>_<nn>`. Because `embed_audio.py` generates an authoritative `clipPackMap` in `audio_packs_manifest.json` from final package membership, `engine/voice-player.js` routes any future chapter or adventure pack directly without guessing from filename prefixes.

## 3. Authoritative Package Routing

- When `embed_audio.py` builds binary packages, it records `clipPackMap` inside `audio_packs_manifest.json` directly from each story pack's final `entries` index (for example `"en|story|ch2t_pip_01": "audio_en_story_ch2"`).
- At runtime, `engine/voice-player.js` checks `manifest.clipPackMap[clipId]` first so each request downloads only its exact owning pack.
- For older published manifests that do not yet include `clipPackMap`, `inferChapterFromClipId()` supports numbered chapters and teaser prefixes (`ch2_`, `ch2t_`, `ch6_`, etc.) and returns `null` for unknown story clip IDs instead of silently defaulting to Chapter 1.
- `ensurePackLoaded({ lang, clipId })` returns `true` only when `hasClipData(clipId)` is actually true after loading the owning pack.

## 4. Common Developer Workflows (Working Commands)

Validate the entire published audio catalog (read-only, works on a clean checkout):
```powershell
python scripts/validate_audio_catalog.py
```

Output machine-readable JSON validation results with a custom Cloudflare size budget:
```powershell
python scripts/validate_audio_catalog.py --max-pack-mib 25 --warn-pack-mib 20 --json
```

Locate which package owns a recording and inspect its current size and SHA-256:
```powershell
python scripts/replace_audio_clip.py --clip-id "is|owl|fact"
```

Preview a replacement without modifying any files (default dry-run):
```powershell
python scripts/replace_audio_clip.py --clip-id "is|owl|fact" --input path\to\new_owl_fact.mp3
```

Stage a reversible replacement in a disposable directory (never touches `docs/` or `audio_cache/`):
```powershell
python scripts/replace_audio_clip.py --clip-id "is|owl|fact" --input path\to\new_owl_fact.mp3 --apply --stage-dir .\tmp_audio_stage
```

Validate the staged packages before incorporating them into a release:
```powershell
python scripts/validate_audio_catalog.py --docs-dir .\tmp_audio_stage\packs
```

Restore the previous recording into a new staging directory using the automatic backup saved by the tool:
```powershell
python scripts/replace_audio_clip.py --clip-id "is|owl|fact" --input .\tmp_audio_stage\backup\is_owl_fact.orig.bin --apply --stage-dir .\tmp_audio_restore
```

## 5. Interaction with Existing Audio Generation Scripts

- `scripts/build_storybook_audio.py`, `scripts/build_system_audio.py`, `scripts/build_movement_audio.py`, `scripts/build_portal_audio.py`, and `scripts/build_tutorial_audio.py` write generated clips into the private local `audio_cache/audio_bundle.json` (and update `scripts/story_audio_manifest.json` for story clips).
- `scripts/validate_audio_catalog.py` and `scripts/replace_audio_clip.py` operate directly on published binary packs (`docs/` or any staged pack directory) and never invoke AI APIs or mutate `audio_cache/`.
- After a staged replacement is reviewed and approved for a release, the release workflow incorporates the clip into the master bundle and runs `embed_audio.py` to publish updated packs, `audio_packs_manifest.json` (including `clipPackMap`), and `sw.js` checksums.

## 6. Future Expansion Audit (Hardcoded Assumptions)

Legitimate release-inventory regression guards (keep accurate to the active release, update deliberately when expanding content):
- `tests/audit_v1279_fixes.test.js`: Verifies exact published inventory for the current release (19 packs, 1,857 TTS clips, 7 SFX clips, and matching README counts).
- `tests/test_embed_audio.py`: Verifies 171 interactive story clips and 7 SFX + 1,344 unrelated TTS backup hashes.
- `tests/audio_foundation.test.js`: Verifies 528 published story clips route cleanly.

Assumptions that should become data-driven when adding new creatures, chapters, adventures, or languages:
- `game/storage.js` (`STORY_MILESTONES_BY_AGE`): Currently defines milestones for `ch1` through `ch5` per age profile; future chapters or adventures should be driven by a shared chapter/adventure catalog.
- `embed_audio.py`: Now dynamically discovers extra languages and chapters beyond `ch5`, while keeping `ch1..ch5` and `is/en/da` as baseline defaults.
- `sw.js`: `AUDIO_ASSET_RE` already supports arbitrary binary pack names matching `audio_[a-z0-9_]+\.pack\.(?:bin|json)`, while legacy JSON regexes (`audio_(is|en|da)\.json`) remain hardcoded for backward compatibility only.
- `engine/voice-player.js`: `supportedLangs` defaults to `['is', 'en', 'da']` when not passed in `cfg.supportedLangs`; future languages only need to pass the expanded list in `createVoicePlayer({ supportedLangs })`.
- Single-pack size ceiling: Cloudflare Pages free-plan static asset limit is 25 MiB per file. Currently the largest pack is `audio_is_core.pack.bin` at 12.52 MiB (well under the 20 MiB warning and 25 MiB limit). When core speech grows with new creatures, splitting creature speech into per-creature or themed packs is already supported by `clipPackMap`.

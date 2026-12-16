# Testing Plan

## Automated Test Suites (Simulated Only)

1. Engine unit tests:
   - tests/engine_audio_world.test.js
   - tests/engine_spatial_audio.test.js
   - tests/engine_voice_player.test.js
2. Motion Lab tests:
   - tests/motion_lab.test.js
3. Full application simulation tests:
   - tests/game_simulation.test.js
4. Phase 1 to 3 and Work Package 1 regression tests:
   - tests/phase123_regression.test.js
   - tests/wp1_safety_and_motion.test.js (includes the 144-combination Turning Matrix and 12-combination Walking Control Matrix)
5. Build and audio validation tests:
   - tests/test_embed_audio.py
   - scripts/build_storybook_audio.py --validate

## Local HTTP Verification

Serve docs/ over a local HTTP server and confirm index.html, motion-lab.html, sw.js, manifest.json, and audio_packs_manifest.json load with HTTP 200 and valid content.

## Physical-Device Verification

Execute the three sessions defined in quality/DEVICE-TESTING.md on real iPhone Safari and Android Chrome devices with VoiceOver and TalkBack enabled. Record every observation in the reporting template.

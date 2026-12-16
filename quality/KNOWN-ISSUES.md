# Known Issues and Release Engineering Notes

Updated for Work Package 2 (v1.27.3 local build).

## Open Physical-Device Verification Items (All WP1 and WP2 Engineering Fixes)

- All Work Package 1 (SAF-001 through SAF-005, MOV-001 through MOV-011) and Work Package 2 (SKL-001 through SKL-015, ONB-001, ONB-002, SND-001 through SND-004) engineering corrections have passed automated regression testing, but have NOT yet been verified on physical iPhone Safari and Android Chrome hardware.
- Physical-device verification is mandatory before marking WP1 or WP2 fully accepted.

## Release Engineering Note: Local Audio Bundle in Fresh GitHub Checkouts

- audio_cache/audio_bundle.json (containing 7 SFX and 1,857 TTS keys, including all 513 Chapter 1-5 trilingual story clips as of v1.27.1) is intentionally gitignored because of file size.
- A fresh GitHub checkout therefore does not contain audio_cache/audio_bundle.json locally; hosted playback uses the compiled binary packs in docs/ (19 *.pack.bin + *.pack.json files indexed by docs/audio_packs_manifest.json).
- Running python embed_audio.py from a fresh checkout requires either restoring audio_cache/audio_bundle.json from a local backup/cache or rebuilding TTS clips via scripts/build_storybook_audio.py.

## Remaining Safety Limitations

- Phone-based indoor dead reckoning (PDR) estimates steps and heading from accelerometer, gyroscope, and magnetometer sensors and cannot detect physical obstacles, furniture, stairs, or walls.
- Players must always choose an open, clear indoor space before walking exercises or indoor adventures.

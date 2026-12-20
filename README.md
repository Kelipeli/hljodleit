# Hljóðleit / SoundSeekers

Offline-capable 3D binaural + GPS Orientation & Mobility (O&M) audio adventure game designed for blind and visually impaired children (Icelandic default `is`, with English `en` and Danish `da`).

## Play Live (GitHub Pages)
Serve `docs/` over HTTPS (unlocks GPS, compass, shake gestures, headset media controls, and offline PWA caching on iPhone & Android).

## Key Features
- **3D Binaural Head-Shadow Audio:** Realistic ILD, ITD, pinna filtering, inverse-distance (`1/r`) attenuation, outdoor air absorption, and distance-coupled reverb.
- **Hands-Free Headset Media Controls (`MediaSession`):** Catch/confirm, get clock-face or simple direction hints, cycle riddle choices, and toggle Call-Home from Bluetooth or wired headphones while your phone stays in your pocket.
- **O&M Safety & Accessibility:** Screen-reader focus mode (`#gameStage`), Calm Cane-Safe mode, high-contrast theme, Call-Home beacon, named park routes, and CSV O&M analytics export.
- **Point-Based Progression, Movement Challenges & Fairytale Portal:** Level 1 begins with 1 creature and no riddles; Level 2+ unlocks riddles and sound-match challenges; 90 trilingual Movement Challenges (jumps, steps, turns with Age-Profile hints `3/1/0`) and the Fairytale Portal Home Base (ON indoors by default with 3D harp beacon; preserves indoor player coordinates and room center on delivery) reinforce O&M skills.
- **Offline Multi-Language Speech & Bundled Trail Packs:** 7 creature SFX + 1,857 embedded neural TTS clips (`is`/`en`/`da`, including core speech and all 5 interactive storybook chapters) packaged into 19 verified compact binary packs (`docs/audio_packs_manifest.json` + `docs/*.pack.{json,bin}` with SHA-256 integrity checks) for fast mobile load, bundled 3 km offline walking-path packs for Rauðavatn and Öskjuhlíð, Indoor 3D PDR (3D Gyro default), unified Outdoor Setup (Radius/Area/Walked-Boundary/Linear GPS modes + Creature Distance presets Short/Normal/Long/Custom with sliders and `-5 m`/`+5 m` steppers), Age Profiles, safe `Check for Update` (`App & Updates`) clearly separated from `Erase All Saved Data` (`Advanced & Teacher Tools`), and zero external runtime dependencies.

## Documentation

Start at `DEVELOPER_ONBOARDING.md`, `ARCHITECTURE.md`, and `MODULE_INDEX.md`. Architecture details live in `STATE_OWNERSHIP.md`, `EVENT_AND_INTERFACE_CONTRACTS.md`, `AUDIO_LIFECYCLE.md`, `SENSOR_LIFECYCLE.md`, `GAMEPLAY_FLOW.md`, `TESTING.md`, `ADDING_A_CREATURE.md`, `ADDING_AN_ADVENTURE.md`, `TECHNICAL_DEBT.md`, and `ARCHITECTURE_DECISIONS.md`.

## Building Releases
Run:
```bash
python embed_audio.py --local-only
```
This stamps the semantic version (`version.json`), embeds all 7 SFX and 1,857 TTS clips (reading `audio_cache/audio_bundle.json` when present, or automatically reconstructing and SHA-256 verifying them from the 19 published `docs/*.pack.{json,bin}` packs on a clean checkout) into the standalone single-file `soundseekers-poc.html`, and updates the hosted GitHub Pages PWA in `docs/` (`index.html`, `motion-lab.html`, `audio_packs_manifest.json`, 19 `*.pack.{json,bin}` packs, `manifest.json`, `sw.js`, and trilingual `HOW_TO_PLAY_{IS,EN,DA}.txt` manuals). Omit `--local-only` to also copy `soundseekers-poc.html` to `Downloads` and archive `soundseekers-poc-vX.Y.Z.html` in Google Drive when mounted.

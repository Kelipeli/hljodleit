# Hljóðleit / SoundSeekers

Offline-capable 3D binaural + GPS Orientation & Mobility (O&M) audio adventure game designed for blind and visually impaired children (Icelandic default `is`, with English `en` and Danish `da`).

## Play Live (GitHub Pages)
Serve `docs/` over HTTPS (unlocks GPS, compass, shake gestures, headset media controls, and offline PWA caching on iPhone & Android).

## Key Features
- **3D Binaural Head-Shadow Audio:** Realistic ILD, ITD, pinna filtering, inverse-distance (`1/r`) attenuation, outdoor air absorption, and distance-coupled reverb.
- **Hands-Free Headset Media Controls (`MediaSession`):** Catch/confirm, get clock-face or simple direction hints, cycle riddle choices, and toggle Call-Home from Bluetooth or wired headphones while your phone stays in your pocket.
- **O&M Safety & Accessibility:** Screen-reader focus mode (`#gameStage`), Calm Cane-Safe mode, high-contrast theme, Call-Home beacon, named park routes, and CSV O&M analytics export.
- **Point-Based Progression, Movement Challenges & Fairytale Portal:** Level 1 begins with 1 creature and no riddles; Level 2+ unlocks riddles and sound-match challenges; 90 trilingual Movement Challenges (jumps, steps, turns with Age-Profile hints `3/1/0`) and the Fairytale Portal Home Base (ON indoors by default with 3D harp beacon & drift reset) reinforce O&M skills.
- **Offline Multi-Language Speech & Bundled Trail Packs:** 7 creature SFX + 1,269 embedded neural TTS clips (`is`/`en`/`da`), split into per-language GitHub Pages packs (`audio_sfx.json` + `audio_is/en/da.json`, ~14 MB each) for fast mobile load, bundled 3 km offline walking-path packs for Rauðavatn and Öskjuhlíð, Indoor 3D PDR (3D Gyro default), unified Outdoor Setup (Radius/Area/Walked-Boundary/Linear GPS modes + Creature Distance presets Short/Normal/Long/Custom with sliders and `-5 m`/`+5 m` steppers), Age Profiles, safe `Check for Update` (`App & Updates`) clearly separated from `Erase All Saved Data` (`Advanced & Teacher Tools`), and zero external runtime dependencies.

## Building Releases
Run:
```bash
python embed_audio.py
```
This stamps the semantic version (`version.json`), embeds `audio_cache/audio_bundle.json` into standalone `soundseekers-poc.html`, updates `docs/` (`index.html`, `motion-lab.html`, split `audio_sfx.json` + `audio_is/en/da.json`, `manifest.json`, `sw.js`, and trilingual `HOW_TO_PLAY_{IS,EN,DA}.txt` manuals) for GitHub Pages, copies `soundseekers-poc.html` to `Downloads`, and archives `soundseekers-poc-vX.Y.Z.html` in Google Drive.

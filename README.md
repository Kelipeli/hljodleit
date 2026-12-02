# Hljóðleit / SoundSeekers

Offline-capable 3D binaural + GPS Orientation & Mobility (O&M) audio adventure game designed for blind and visually impaired children (Icelandic default `is`, with English `en` and Danish `da`).

## Play Live (GitHub Pages)
Serve `docs/` over HTTPS (unlocks GPS, compass, shake gestures, headset media controls, and offline PWA caching on iPhone & Android).

## Key Features
- **3D Binaural Head-Shadow Audio:** Realistic ILD, ITD, pinna filtering, inverse-distance (`1/r`) attenuation, outdoor air absorption, and distance-coupled reverb.
- **Hands-Free Headset Media Controls (`MediaSession`):** Catch/confirm, get clock-face or simple direction hints, cycle riddle choices, and toggle Call-Home from Bluetooth or wired headphones while your phone stays in your pocket.
- **O&M Safety & Accessibility:** Screen-reader focus mode (`#gameStage`), Calm Cane-Safe mode, high-contrast theme, Call-Home beacon (`B`), named park routes, and CSV O&M analytics export.
- **Point-Based Progression & Respawn Protocol:** Level 1 begins with 1 creature and no riddles; Level 2+ unlocks riddles, sound-match challenges, and faster catch windows.
- **Offline Multi-Language Speech:** 7 creature SFX + 894 embedded neural TTS clips (`is`/`en`/`da`) with Indoor 3D PDR, Outdoor Radius/Area/Linear GPS modes, Age Profiles, and zero external runtime dependencies.

## Building Releases
Run:
```bash
python embed_audio.py
```
This stamps the semantic version (`version.json`), embeds `audio_cache/audio_bundle.json` into `index.html`, updates `docs/` (`index.html`, `manifest.json`, `sw.js`) for GitHub Pages, copies `soundseekers-poc.html` to `Downloads`, and archives `soundseekers-poc-vX.Y.Z.html` in Google Drive.

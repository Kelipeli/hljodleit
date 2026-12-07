# Capability Map: Reusable Audio Game Engine Separation

Status: Approved (Phase 0)

## Architectural Decisions

- **Module format:** Plain browser-and-Node compatible scripts (UMD-style wrapper attaching to `globalThis.AudioGameEngine.<ModuleName>` in browsers and exporting via `module.exports` in Node). Zero external runtime dependencies and zero JavaScript bundler required.
- **Engine location:** `engine/` inside this repository first, enforced by standalone Node unit tests proving zero Hljóðleit-specific references and zero DOM coupling so `engine/` can be copied directly into future audio games or extracted to its own repository later.
- **Packaging:** `embed_audio.py` inlines local `<script src="(engine|game)/...">` tags at build time so `soundseekers-poc.html`, `docs/index.html`, and `docs/motion-lab.html` remain single-file, zero-extra-request offline artifacts.

## Modules and One-Way Dependencies

### Reusable Audio Game Engine (`engine/`)

- **`pdr-motion`** (`engine/pdr-motion.js`)
  - Responsibility: 6-axis Mahony gravity quaternion filter, 3D tilt-independent yaw integration, walking-band vertical step detection, VoiceOver touch suppression, lateral-wave rejection, 2-step onset confirmation, Weinberg stride estimation, jump and shake classification, and orientation fallback. Shared by Hljóðleit and `motion-lab.html`.
  - Depends on: None
- **`spatial-geometry`** (`engine/spatial-geometry.js`)
  - Responsibility: GPS lat/lon to local meter projection, heading normalization and clock/direction math, room rectangle bounds, polygon containment and concave safe-center computation, polyline projection, Douglas-Peucker simplification, turn-point extraction, OpenStreetMap obstacle parsing and point safety, and compact share-link encoding.
  - Depends on: None
- **`spatial-audio`** (`engine/spatial-audio.js`)
  - Responsibility: Game-agnostic 3D Web Audio engine — `HeadShadowPanner` (ILD, ITD, head-shadow low-pass, front/back pinna shadow, indoor/outdoor distance curves), procedural stereo reverb, RMS buffer loudness normalization, iOS Safari Web Audio unlock and `'interrupted'` auto-recovery, 12-second silent WAV MediaSession anchor, bounded 40-clip `LruBufferCache`, base64-to-ArrayBuffer decoding, and low-level noise/tone synth primitives with zero game-specific melodies or DOM coupling.
  - Depends on: None
- **`voice-player`** (`engine/voice-player.js`)
  - Responsibility: Reusable multi-language offline audio pack loader (`audio_sfx.json` + `audio_<lang>.json` with legacy fallback and inactive-language pruning), 40-clip LRU voice cache, single-channel Web Audio voice queue, and iOS Safari HTMLAudio Blob fallback with guaranteed URL revocation.
  - Depends on: `spatial-audio`
- **`gps-navigator`** (`engine/gps-navigator.js`)
  - Responsibility: Geolocation watcher lifecycle, coarse-to-accurate origin refinement, accuracy-weighted smoothing with pedestrian speed-cap multipath rejection, compass-plus-course heading fusion, OpenStreetMap fetcher with bounded offline cache, walked-polygon recorder, and linear-trail recorder with turn-apex and off-trail/endpoint/turn-ahead triggers.
  - Depends on: `spatial-geometry`
- **`audio-world`** (`engine/audio-world.js`)
  - Responsibility: Generic 3D audio-game loop and entity manager (player pose, positioned sound targets, spread/repulsion/scurry spawning inside circles/rooms/polygons/trails, optional bounded wandering, dynamic call scheduling, focus ducking, proximity bands, debounced behind-player linear hops, home-base beacon/arrival, and boundary alerts via callbacks with zero DOM coupling).
  - Depends on: `spatial-geometry`, `spatial-audio`

### Hljóðleit / SoundSeekers Game Layer (`game/`)

- **`hljodleit-sounds`** (`game/sounds.js`)
  - Responsibility: Swappable Hljóðleit sound pack containing all synthesized UI and gameplay cues (alignment chime, celebration and level-up fanfares, respawn chime, timer ticks, footsteps, compass tick, boundary rustle, home-base brook pulse, scurry sound, call-home bell, Fairytale Portal beacon and fanfare, headset acknowledgments, and fallback creature note). Easy to edit or replace without touching `engine/spatial-audio.js`.
  - Depends on: `spatial-audio`
- **`hljodleit-content`** (`game/i18n.js`, `game/content.js`)
  - Responsibility: Trilingual (`is`, `en`, `da`) copy, Help and FAQ, 7 creatures, riddles, 90 movement challenges, retry hints, and Storybook chapters.
  - Depends on: None
- **`hljodleit-rules`** (`game/rules.js`)
  - Responsibility: Level progression, age-profile scoring (Under-6 Star Tokens/Crowns, 6-12 Adventure Points, Adult O&M Precision), riddle and movement-challenge evaluation, Fairytale Portal rules, 5-step tutorial state machine, and O&M reports.
  - Depends on: `hljodleit-content`, `audio-world`
- **`hljodleit-storage`** (`game/storage.js`)
  - Responsibility: Centralized, corruption-resilient `localStorage` persistence for preferences, collection, score records, saved routes, custom walked zones, linear trails, and bounded used riddle/movement histories.
  - Depends on: `spatial-geometry`
- **`hljodleit-ui`** (`index.html`, `game/ui.js`)
  - Responsibility: Screen-reader-first HTML/CSS shell, tabs, Quick Settings, Pre-Start Prompt, Two-Wall Room Mapping UI, radar display, VoiceOver focus protection, and DOM/touch listeners wired to engine and rules callbacks.
  - Depends on: `pdr-motion`, `spatial-geometry`, `spatial-audio`, `gps-navigator`, `audio-world`, `hljodleit-content`, `hljodleit-rules`

## Build and Extraction Order

1. Build and test script-inlining plumbing (`embed_audio.py`, `tests/dom_harness.js`) + `pdr-motion` (done)
2. `spatial-geometry` (done)
3. `spatial-audio` + `hljodleit-sounds` (done)
4. `gps-navigator` (done)
5. `audio-world` (done)
6. `hljodleit-content` (`game/i18n.js`, `game/content.js`) (done)
7. `hljodleit-rules` (`game/rules.js`) (done)
8. `hljodleit-ui` (`game/app.js` + clean HTML/CSS `index.html`) (done)

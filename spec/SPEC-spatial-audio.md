# Spec: Reusable `spatial-audio` Engine (`engine/spatial-audio.js`) and Swappable `hljodleit-sounds` Pack (`game/sounds.js`) — V1

Capability Map: `spec/capability-map.md`
Module IDs: `spatial-audio`, `hljodleit-sounds`

## Objective

Separate the **game-agnostic 3D Web Audio engine** (`engine/spatial-audio.js`) from **Hljóðleit's swappable synthesized sound effects** (`game/sounds.js`), removing both from `index.html`.

This lets any future audio game reuse the battle-tested binaural `HeadShadowPanner`, indoor/outdoor distance curves, RMS loudness normalization, 40-clip `LruBufferCache`, iOS Safari audio unlock, and 12-second silent WAV MediaSession anchor with zero fairytale melodies attached — while putting all of Hljóðleit's sound cues in one clean `game/sounds.js` file so updating or swapping sounds never touches the 3D engine.

## Tech Stack

- Plain ES2020 JavaScript (zero external runtime dependencies, no bundler)
- CommonJS `module.exports` in Node; `globalThis.AudioGameEngine.SpatialAudio` (`engine/spatial-audio.js`) and `globalThis.HljodleitSounds` (`game/sounds.js`) in browsers and `vm` harness
- Node.js built-in test runner (`node:test`, `node:assert/strict`)

## Commands

- Engine + Sound Pack unit tests: `node --test tests/engine_spatial_audio.test.js`
- Full test suite: `node --test tests/engine_pdr_motion.test.js tests/engine_spatial_geometry.test.js tests/engine_spatial_audio.test.js tests/game_simulation.test.js tests/motion_lab.test.js`
- Single-file build smoke check (no publish/bump): `python embed_audio.py --bump none`

## Project Structure

- `engine/spatial-audio.js` — Reusable 3D spatial audio engine (zero game melodies, zero DOM coupling, zero Hljóðleit globals)
- `game/sounds.js` — Swappable Hljóðleit synthesized sound pack built on top of `AudioGameEngine.SpatialAudio` primitives
- `tests/engine_spatial_audio.test.js` — Pure-Node unit tests for both `engine/spatial-audio.js` (using minimal mock Web Audio nodes) and `game/sounds.js`
- `index.html` — Loads `<script src="engine/spatial-audio.js"></script>` and `<script src="game/sounds.js"></script>` (with no `id` attributes, before the bare inline `<script>` tag), wires `HeadShadowPanner`, `LruBufferCache`, `createAudioGraph`, `buildSilentWavDataUri`, and `HljodleitSounds.createSoundPack(...)`, passes explicit `isIndoor = state.mode === 'indoor'` to every `panner.update(...)` call, and removes all duplicate inline audio-engine and synthesized sound functions

## Public Contract 1: `engine/spatial-audio.js` (`AudioGameEngine.SpatialAudio`)

Exports (via `module.exports` in CommonJS/Node, or `globalThis.AudioGameEngine.SpatialAudio` in browsers and `vm` harness without polluting Node's `globalThis`):

- `computeDistanceCues(distMeters, playRadiusM, isIndoor = false)`
  - Returns `{ atten, airHz, wetRatio }` using the exact indoor (`refDist=0.85`, `exp=1.0`, `floor=0.055`, `wetRatio<=0.32`) and outdoor (`refDist=clamp(span*0.08, 1.8, 3.5)`, `exp=0.78`, `floor=0.075`, `wetRatio<=0.75`) curves. Guards non-finite `distMeters` and `playRadiusM`.
- `HeadShadowPanner`
  - `constructor(ctx, destination, wetDestination = null)` — Builds `input -> distGain -> pinnaLPF -> (leftDelay/leftShadow/leftGain + rightDelay/rightShadow/rightGain) -> merger -> destination` plus post-merger stereo `wetSend -> wetDestination` when `wetDestination` is provided.
  - `update(distMeters, relDeg, playRadiusM, useHeadShadow = true, isIndoor = false)` — Updates distance gain, air/pinna low-pass, ITD (`0.68 ms` max), head-shadow low-pass (`18 kHz -> 800 Hz`), ILD (`near 1.0..1.1`, `far 0.16^|sin|`), and wet reverb send. Uses `setValueAtTime` on first call (`!this.initialized`) and `setTargetAtTime` thereafter. Guards non-finite inputs. Zero reliance on external `state.mode`.
  - `disconnect()` — Safely disconnects `input`, `wetSend`, and `merger`.
- `createSoftReverb(ctx, opts = {})`
  - Builds a procedural stereo `ConvolverNode` impulse response (`durationSec = 0.85`, `decayPow = 2.8`, `gain = 0.25`).
- `computeBufferNormGain(audioBuffer)`
  - Computes active-RMS loudness normalization gain (`0.5..1.6`, peak-clamped so `gain * peak <= 0.95`), returning `1.0` for null/silent/invalid buffers.
- `base64ToArrayBuffer(b64)`
  - Decodes Base64 string to `ArrayBuffer` using `Buffer` in Node or `atob` in browsers/`vm` harness; returns an empty `ArrayBuffer(0)` on invalid input.
- `LruBufferCache`
  - `constructor(maxEntries = 40)` — Clamps `maxEntries` to finite integer `>= 1`.
  - `get(key)` — Returns cached buffer and promotes `key` to most-recently-used (or `null` if absent).
  - `set(key, value)` — Inserts/promotes `key` (returns `null` if `!value`), evicting oldest entries whenever `size > maxEntries`.
  - `has(key)`, `delete(key)`, `clear()`, `keys()`, `size` getter.
  - `pruneByPrefix(keepPrefix)` — Removes all cached keys not starting with `keepPrefix` (for releasing inactive language audio buffers).
- `playSilentUnlockBuffer(ctx)`
  - Plays a 1-sample silent buffer (`22050 Hz`) on `ctx.destination` to satisfy iOS Safari tap-to-unlock without throwing on unsupported contexts.
- `createAudioGraph(AudioContextClass, opts = {})`
  - Accepts `{ volume = 1.0, wetGainValue = 0.55, shouldResume = null, navigatorObj = ... }`.
  - Sets `navigatorObj.audioSession.type = 'playback'` safely when supported.
  - Creates `ctx`, safety peak limiter `compressor` (`-2 dB`, knee `3`, ratio `12`, attack `0.002`, release `0.12`), `masterGain`, `sfxBus`, `reverbBus`, `voiceBus`, `reverbNode`, `wetGain`, connects buses, attaches `statechange` auto-resume listener calling `ctx.resume()` whenever `shouldResume && shouldResume() && ctx.state !== 'running'`, and returns `{ ctx, compressor, masterGain, sfxBus, reverbBus, voiceBus, reverbNode, wetGain }`.
- `buildSilentWavDataUri(durationSec = 12)`
  - Generates a sub-audible dither (`+/-2 LSB`, `44.1 kHz`, 16-bit mono PCM) WAV Blob URL (with compact `data:audio/wav;base64,...` fallback when `Blob`/`URL.createObjectURL` is unavailable, using `Buffer` or `btoa`) and caches by integer duration.
- `createNoiseBuffer(ctx, durationSec = 1.2)`
  - Creates and caches a white-noise `AudioBuffer` per `AudioContext` instance using a `WeakMap` (so recreating `AudioContext` across tests or sessions never leaks or cross-contaminates buffers).
- `playTone(ctx, dest, freq, startTime, dur, vol, type = 'sine')`
  - Low-level Web Audio tone envelope primitive (`7 ms` linear attack, exponential decay to `0.0001`).
- `triggerHaptic(pattern, navObj)`
  - Safe `navigator.vibrate(pattern)` wrapper.

## Public Contract 2: `game/sounds.js` (`HljodleitSounds`)

Exports `createSoundPack(hooks)` (via `module.exports` in Node, or `globalThis.HljodleitSounds` in browsers/`vm` harness):

- `hooks`: `{ audio, getCtx, getSfxBus, getVoiceBus, isStepSoundsEnabled, haptic }`
  - `audio` defaults to `globalThis.AudioGameEngine.SpatialAudio` when omitted in browser.
  - `haptic` defaults to `(p) => audio.triggerHaptic(p)`.
- Returns an object with all Hljóðleit synthesized cues (preserving exact frequencies, timings, envelopes, and gains):
  - `playKalimbaNote(ctx, dest, freq, startTime, dur, vol)`
  - `playAlignmentChime()`
  - `playCelebrationFanfare()`
  - `playLevelUpFanfare()`
  - `playRespawnChime(dest)`
  - `playTimerTick(urgent = false)`
  - `playFootstepSound()`
  - `playCompassTick()`
  - `playBoundaryRustle()`
  - `playHomeBrookPulse(pannerInput, duckGain = 1.0)`
  - `playScurrySound(ctx, dest)`
  - `playCallHomeBeacon(pannerInput, duckGain = 1.0)`
  - `playFairytalePortalBeacon(pannerInput, duckGain = 1.0)`
  - `playFairytalePortalOpenFanfare()`
  - `playHeadsetAck(kind)`
  - `playFallbackCreatureNote(dest, duckGain = 1.0)`
  - `playTestSweepTone(dest)`, `playRoomCornerChime()`, `playRoomFinishChord()`, `playLinearAutoTurnPing()`, `playMovementStepNote(progress)`, `playMovementMismatchTone()`, `playJumpNearChime()`, `playBeckonChime()`, `playLinearEndChime()`, `playLinearTurnAheadChime(isRight)`, `playHomeCheckInChime()`, `playZoneLoopClosePing()`, `playIndoorJumpFallbackChime()`

Additional engine exports added during adversarial review: `assertPlaybackAudioSession(navObj)` and `buildSilentWavBytes(durationSec)`. Also fixed latent `playFairytaleChorus()` `createSpatialPanner` bug in `index.html`.

## Testing Strategy

- **Pure-Node Unit Tests (`tests/engine_spatial_audio.test.js`):**
  - Verifies CommonJS `require()` for both `engine/spatial-audio.js` and `game/sounds.js` with zero `globalThis` pollution and zero Hljóðleit/DOM references in `engine/spatial-audio.js`.
  - Tests `computeDistanceCues` indoor vs outdoor monotonicity & floors, `HeadShadowPanner` ILD/ITD/head-shadow/pinna/post-merger reverb/disconnect, `computeBufferNormGain`, `LruBufferCache` 40-clip eviction + `pruneByPrefix`, `base64ToArrayBuffer`, `createAudioGraph` + `statechange` auto-resume, `buildSilentWavDataUri` WAV header validity, `createNoiseBuffer` WeakMap caching per context, and every cue in `game/sounds.js` via mock Web Audio nodes.
- **Full Regression Suite:**
  - `node --test tests/engine_pdr_motion.test.js tests/engine_spatial_geometry.test.js tests/engine_spatial_audio.test.js tests/game_simulation.test.js tests/motion_lab.test.js` must pass 100%.
- **Single-File Inlining Smoke Check:**
  - `python embed_audio.py --bump none` cleanly inlines `engine/pdr-motion.js`, `engine/spatial-geometry.js`, `engine/spatial-audio.js`, and `game/sounds.js` into `docs/index.html` and `soundseekers-poc.html` with zero external `<script src>` tags.

## Boundaries

- **Always:** Zero external runtime dependencies; zero Hljóðleit melodies, creature names, or DOM globals in `engine/spatial-audio.js`; preserve exact frequencies, gains, and timings in `game/sounds.js`; place `<script src="engine/spatial-audio.js"></script>` and `<script src="game/sounds.js"></script>` with no `id` attributes before the bare inline `<script>` tag in `index.html`.
- **Ask first:** Changing any binaural panner formula, distance curve constant, LRU cache cap (`40`), or sound cue melody/volume.
- **Never:** Leak `state.mode` back into `HeadShadowPanner.update()`; weaken any existing audio/ducking/recovery test.

## Success Criteria

1. `engine/spatial-audio.js` and `game/sounds.js` load cleanly via CommonJS `require()` in Node with zero browser globals, zero `globalThis` pollution, and pass all tests in `tests/engine_spatial_audio.test.js`.
2. `index.html` has zero duplicate inline `HeadShadowPanner`, `computeDistanceCues`, `createSoftReverb`, `computeBufferNormGain`, `buildSilentWavDataUri`, `ttsBufferOrder` LRU logic, or synthesized UI cue definitions (and leaves `CREATURE_FACTS` intact for the upcoming `hljodleit-content` module).
3. All existing 97 tests plus the new `engine_spatial_audio` unit tests pass 100% with zero regressions.
4. `python embed_audio.py --bump none` inlines all four modular scripts cleanly with zero dangling `<script src>` tags.

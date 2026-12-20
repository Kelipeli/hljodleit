# Audio Lifecycle

SoundSeekers 2.0 is an audio-first game where spatial audio cues and spoken prompts drive orientation, mobility, and storytelling.

## Audio Graph Architecture

- `engine/spatial-audio.js` `createAudioGraph()` sets `navigator.audioSession.type = 'playback'`, constructs `AudioContext`, creates a master dynamics compressor and `masterGain`, and routes three buses: `sfxBus`, `reverbBus` (through `createSoftReverb` and `wetGain`), and `voiceBus`.
- Each active creature uses a `HeadShadowPanner` providing interaural time difference (ITD), interaural level difference (ILD), head-shadow low-pass filtering, rear pinna low-pass filtering, and distance attenuation.
- Calling `HeadShadowPanner.dispose()` disconnects `input`, `wetSend`, and `merger` cleanly.
- Creature SFX are decoded with timeout guards in `game/audio-creatures.js` so corrupt or missing audio never deadlocks playback.

## Voice Pack Loading and Speech Priority

- `engine/voice-player.js` loads the binary pack manifest (`audio_packs_manifest.json`), verifies SHA-256 hashes and byte lengths, manages an LRU decoded buffer cache, and enforces single-channel preemption.
- Fallback chain: Web Audio `BufferSource` -> HTMLAudioElement (Blob URL) -> Web `speechSynthesis` fallback orchestrated by `game/audio-director.js`.
- Speech priority rules: boundary safety warnings and position recovery prompts interrupt lower-priority announcements. Non-interrupting stops protect active or pending `speechSynthesis` utterances from premature cancellation races.
- Screen Reader Mode (`chkSrMode`) routes spoken feedback through the appropriate ARIA live region (`#srLive`, `#quickDrawerSrLive`, `#storySrLive`, `#learningSrLive`, `#indoorRoomSrLive`, `#startPromptSrLive`) and avoids double echoes.

## Interruption, Backgrounding, and Recovery

- `game/audio-recovery.js` tracks `AudioContext` suspension/interruption and surfaces the accessible recovery banner (`alertdialog` modal isolation).
- While audio recovery is blocking, gameplay timers pause and immediate capture is blocked, while indoor boundary haptic/evaluation monitoring remains active.
- `game/audio-director.js` manages the silent WAV `<audio>` anchor and MediaSession handlers so iOS Safari keeps headset gestures (play/pause/next/prev/seek) routed to SoundSeekers.
- User gestures (`touchstart`/`click`) invoke `resumeAudioOnGesture()` as an iOS Safari safety net to revive suspended `AudioContext` and media anchor playback inside a fresh gesture.

## Exercise Audio Readiness

- Learning exercises in `game/learn-audio-practice.js` track playback readiness using attempt/session identifiers rather than fixed delays.
- Missing, failed, or cancelled audio cannot award progress, and playback from an earlier attempt cannot validate a later attempt.

## Offline Caching (`sw.js` and `game/ops-lifecycle.js`)

- `embed_audio.py` stamps content-hashed cache names (`hljodleit-pwa-{version}` and `hljodleit-audio-v2-{audio_sha}`) and populates `AUDIO_PACK_META`.
- `sw.js` validates content-type, SHA-256, byte length, and index spans before caching or serving audio packs.
- Older valid language packs are preserved until a fresh validated replacement succeeds.
- `prepareOfflineAudioForLang()` in `game/ops-lifecycle.js` logs manifest or Service Worker errors via `recordDiag('offline', ...)` and updates `#offlinePrepStatus` honestly when offline warming is unavailable.

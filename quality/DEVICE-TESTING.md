# Physical-Device Acceptance Testing Checklist

Status: NOT YET PERFORMED. Automated tests in Node and simulated harnesses verify logic and DOM structure, but they do NOT constitute physical phone verification. Never mark an item passed until it has been executed on a real physical phone.

## Environments to Test
- iPhone Safari with VoiceOver ON.
- Installed iPhone Home Screen PWA with VoiceOver ON.
- Android Chrome with TalkBack ON.
- Installed Android PWA with TalkBack ON.

## Test 1: Speaker Playback vs Headphone Playback
- Action: Launch the game on phone speaker, start an indoor round, turn slowly toward the nearest creature, then repeat wearing headphones.
- Expected spoken response: Clear speech in the selected language with no VoiceOver or TalkBack talk-over during recorded story narration; alignment chime sounds when facing the creature.
- Expected application behaviour: Front-facing chime makes the game playable on speaker; headphones provide clear left, right, and front/back spatial cues without clipping or stalling.

## Test 2: Actual Walking and Turning (Indoor)
- Action: Open Learn to Play, complete the movement readiness check (turn right, turn back, take two steps), then play Turn Towards a Sound and Walk Towards a Sound in a clear 3-metre space.
- Expected spoken response: Confirms turn detection and step detection accurately; issues immediate stop warning when approaching the configured boundary.
- Expected application behaviour: Turning in place registers zero false steps; walking toward a creature updates distance smoothly; boundary recovery suspends gameplay until safe origin is confirmed.

## Test 3: Sensor Permission Denial and Recovery
- Action: Deny motion or orientation permission on iOS Safari, verify the fallback explanation, then grant permission in settings and retry.
- Expected spoken response: Clear explanation that motion permission was denied and how to continue or retry.
- Expected application behaviour: Exercise does not hang in awaiting permission; fallback controls or listening exercises remain accessible; Retry re-attaches listeners cleanly once permission is granted.

## Test 4: Paused Challenge Navigation
- Action: Trigger a creature riddle and a movement challenge, press Pause, swipe through the challenge card, open Settings, press Back to Play, then press Resume.
- Expected spoken response: Pause button immediately announces Resume; disabled answer or movement buttons announce unavailable; Back to Play returns focus to the paused challenge.
- Expected application behaviour: Timers stay frozen while paused; paused taps never count as wrong answers; Resume re-enables controls and continues the same challenge once.

## Test 5: Modal Dialog Announcements and Cancel Focus
- Action: Open Settings or Indoor Quick Setup, start Map Room, press Mark Corner 2 immediately without walking, then press Cancel.
- Expected spoken response: VoiceOver or TalkBack immediately announces the walk-farther instruction inside the room-mapping dialog without needing to swipe away.
- Expected application behaviour: Cancelling Map Room returns focus to Indoor Quick Setup instead of jumping to the main Start button.

## Test 6: Airplane Mode and Offline Playback
- Action: While online, open Settings and run Prepare Offline Audio until completion. Enable Airplane Mode, close and reopen the installed PWA, start a round, and play a story chapter.
- Expected spoken response: Prepare Offline Audio announces progress and completion for the selected language; reopening in Airplane Mode launches normally with full gameplay speech and story narration.
- Expected application behaviour: Cached app shell and all 19 verified binary packs load offline without network errors.

## Test 7: Temporary Network Loss and Chapter Retry
- Action: Start a story chapter whose pack has not been cached while offline, observe the missing-audio recovery screen, press Read this line, reconnect to the network, and press Retry.
- Expected spoken response: Missing-audio reason is announced inside the story dialog; Read this line announces speaker and dialogue without skipping ahead; Retry announces loading and then continuation.
- Expected application behaviour: Retry fetches the missing pack without reloading the app and resumes on the exact same line and branch.

## Test 8: Audio Interruption and Recovery
- Action: Receive a phone call or lock the phone screen during active gameplay, during a movement challenge, and during a story chapter, then unlock and return to the app.
- Expected spoken response: Short accessible reminder of the current objective on return; no repeated warning flood.
- Expected application behaviour: Gameplay timers, escape penalties, and story playback pause cleanly while hidden or interrupted; AudioContext recovers on the next gesture without hanging.

## Test 9: Outdoor Recording in a Controlled Safe Environment
- Action: In a safe open park or yard with a sighted guide if needed, switch to Outdoor GPS mode, wait for a live accurate GPS fix, open Outdoor Quick Settings, record a 4-corner Walked Boundary using both the on-screen button and single-click headset button, then test a Linear Route.
- Expected spoken response: Confirms each corner or waypoint with distance and accuracy; announces waiting for GPS if signal drops without erasing existing draft points.
- Expected application behaviour: Recording is refused while in Indoor mode or without a live accurate fix; headset single-click marks corners cleanly while Outdoor Quick Settings is open without accidentally resuming gameplay.

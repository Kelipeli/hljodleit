# Change Log

## v1.27.2 (Work Package 1 Local Build — Not Yet Published)

- SAF-001: Removed 115 percent circular radius and 0.55 m mapped-room outward padding in engine/audio-world.js; moved boundary evaluation outside AudioContext guard in game/app.js; separated first-crossing warning from repeat cooldown; added precautionary near-boundary warning and 2.6 s announcement priority; updated trilingual indoor boundary messages to lead with a short Stop instruction without instructing blind walking toward an estimated center.
- SAF-002: Filtered indoor movement challenges by remaining clearance in startMovementChallenge; added conservative physical displacement tracking and immediate boundary checks on sensor steps during active movement challenges.
- SAF-003: Extended practice boundary monitoring to physical steps during all practice exercises (including Near and Far and Turn Towards a Sound) and preserved displaced position conservatively when exiting Learn to Play.
- SAF-004: Replaced silent 1.5 m room enlargement with conservative downward rounding (Math.floor) and explicit rejection of walls below 1.5 m with trilingual guidance.
- SAF-005: Added unsupported-sensor rejection, hidden-document guards, and cancellation session IDs to stride calibration and indoor room mapping so cancelled or unsupported sessions never issue walking instructions.
- MOV-001: Extended onOrientationFallback in engine/pdr-motion.js and motion-lab.html to use shouldUseOrientationFallback so gyro noise never disables orientation fallback in Motion Lab or the game.
- MOV-003: Added indoor orientation-stall gyro fallback (>2.5 s) in handleDeviceMotionEvent alongside absolute-to-relative orientation fallback.
- MOV-006: Blocked all motion scoring, walking, room mapping, and stride calibration samples while document.hidden is true.
- MOV-007: Cleared free-fall jump state on invalid or null acceleration packets in engine/pdr-motion.js.
- MOV-011: Rejected implausible stride calibration results (<0.32 m or >0.85 m) before clamping, preserving the previous valid stride and explaining the measured step count in Icelandic, English, and Danish.
- Added permanent quality/ register and tests/wp1_safety_and_motion.test.js (144 turning scenarios + 12 walking scenarios + SAF/MOV integration tests).

## v1.27.1 (Published)

- Completed all 513/513 trilingual Chapter 1 through 5 story recordings in compact binary chapter packs.

## v1.27.0 (Published)

- Initial Phase 1 to 3 sensor selection, authoritative session heading, single-counted step distance, practice watchdog, permission recovery, 180-degree turns, outdoor heading isolation, continuous spatial panner updates, binary audio packaging, verified Service Worker caching, and 14 MB decoded audio memory budget.

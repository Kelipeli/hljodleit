# Audit 09: Indoor Physical Safety

Baseline audited: GitHub v1.26.4 (commit 4f7e3af).
Current engineering build: v1.27.2 (local, awaiting physical-device verification).

## Scope

Covers SAF-001 through SAF-005 across engine/audio-world.js, game/app.js, and game/i18n.js.

## Summary of Findings and Resolutions

- SAF-001 (P0): Removed 115 percent circular radius and 0.55 m room outward padding; made boundary warnings immediate on first crossing without startup grace suppression or AudioContext dependency; added precautionary near-boundary warning and 2.6 s announcement priority; removed blind walk-back instruction in Icelandic, English, and Danish.
- SAF-002 (P0): Filtered indoor movement challenges by remaining clearance and tracked physical displacement conservatively on sensor steps during active challenges so scoring never bypasses boundary safety.
- SAF-003 (P0): Persisted physical displacement across Skills menu, completion screens, and exercise switches; blocked Resume/Replay/Repeat/Hint during safety recovery; enabled boundary monitoring on physical steps during all practice exercises.
- SAF-004 (P0): Removed silent 1.5 m room enlargement in room mapping; applied conservative downward rounding and rejected walls below 1.5 m with accessible guidance.
- SAF-005 (P0): Rejected unsupported sensors cleanly and prevented cancelled or hidden permission callbacks from issuing walking instructions in calibration, room mapping, and practice.

## Remaining Inherent Safety Limitations

Phone-based pedestrian dead reckoning is an approximate step-and-heading estimate. It cannot detect walls, furniture, drop-offs, stairs, pets, or other people. Safety warnings reduce drift risk but never replace real-world mobility skills, cane/guide awareness, or adult supervision for children.

## Physical-Device Verification

Pending Session 3 in quality/DEVICE-TESTING.md inside a large clear physical space.

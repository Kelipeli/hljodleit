# Scenario: Safety Recovery

## Purpose
Verify immediate indoor boundary warnings, precautionary margins, and non-bypassable safe-origin recovery.

## Scenarios Covered Automatically (Simulated)
1. Fresh 2.0 m indoor session in screen reader mode with 6 walking steps within first 4 seconds: immediate Stop warning announces via srLive without blind walk-back instruction.
2. Mapped rectangular room crossing at exact configured wall (0 m outward padding): triggers immediate boundary warning.
3. Movement challenge started 1.0 m from Home Base in 2.0 m space: sensor steps update physical displacement and trigger boundary safety.
4. Practice walking 1.6 m from Home Base in 2.5 m space, returning through Skills menu, reopening Walk to Sound: requires safe-origin confirmation and blocks Resume bypass.
5. Walking past boundary during Turn Towards a Sound: triggers boundary_recovery.

## Physical-Device Verification Required
Perform Session 3 of quality/DEVICE-TESTING.md using a simulated 2.0 m to 2.5 m area inside a 5 m or larger clear physical space. Never walk toward real walls or obstacles.

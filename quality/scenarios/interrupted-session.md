# Scenario: Interrupted Session

## Purpose
Verify safe behaviour across pauses, app switching, screen locks, and delayed permission approvals.

## Scenarios Covered Automatically (Simulated)
1. Permission prompt completes while document.hidden is true: practice enters paused_after_permission without auto-starting walking; returning and pressing Resume completes startup cleanly.
2. Four walking steps supplied while document.hidden is true: ignored in main game, tutorial, practice, stride calibration, and room mapping with 0 m movement.
3. Pausing midway through an alignment hold, waiting 1 s, and resuming: resets hold timer and requires a fresh continuous hold.
4. Working sensors paused, resumed, and then stopped: watchdog restarts on resume and pauses safely after 8 s.
5. Cancelling room mapping or stride calibration while permission is pending: delayed callback is ignored and issues no walking instructions.

## Physical-Device Verification Required
Verify real iOS lock/unlock, app switching, and incoming audio interruptions on physical iPhone Safari and Android Chrome devices.


## Work Package 2 Additions: Readiness, Quiz and Tutorial Interruptions
- Pressing Hint or Replay during readiness never launches ordinary exercise audio, never switches Spatial Memory to memorize, and never issues walking instructions during turning readiness.
- Pressing Retry Sensors after sensor interruption restarts the full permission, listener, and readiness pipeline without duplicate timers.
- Cancelling Guided Tutorial confirmation from Learn to Play preserves the active learning hub view, restores focus to btnLearningGuidedTut, and keeps the paused adventure untouched.
- Automated coverage: tests/wp2_learning_experience.test.js (Tests 11-15, 24-26, 45).

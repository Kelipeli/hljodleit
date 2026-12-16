# Audit 06: Skill Training, Movement Readiness and Accessibility (Work Package 2)

Status: Engineering corrections complete. Awaiting physical-device verification.

## SKL-001: Separate Movement Progress Monitoring During Readiness

Severity: P1 (Highest Priority — real-world user report of rotation not recognized)

Source files and functions:
- game/app.js (startMovementReadinessCheck, scheduleReadinessProgressTimer, clearReadinessProgressTimer, updatePracticeSession)
- game/i18n.js (readinessNoTurnYet, readinessNoTurnBackYet, readinessNoStepsYet, readinessTroubleshootTurn, readinessTroubleshootWalk)

Original behaviour:
Continuous stationary gyro readings (0 or 0.2 deg/s) with unchanged compass kept the sensor watchdog happy indefinitely, leaving the player stuck on the readiness turning prompt with no assistance.

Correction implemented:
- Added independent progress monitoring (scheduleReadinessProgressTimer) separate from sensor packet availability.
- After 6 seconds without turn or step progress, speaks a supportive, non-accusatory nudge specific to the current readiness step (turn_right, turn_back, or walk_steps) without falsely diagnosing a broken sensor.
- After 15 seconds without progress, offers troubleshooting guidance plus a direct listening-exercise button (btnExReadinessListening) and stops automatic repetition so screen reader users are never nagged.
- Heading deltas update progress only during turning readiness steps, not during walk_steps.

Regression tests:
- tests/wp2_learning_experience.test.js (Tests 1-4)

## SKL-002: Centralized Exercise Startup Procedure

Severity: P0

Source files and functions:
- game/app.js (startPracticeSession, openSkillsMenu, resumePracticeSession, applyMvMode, btnExDoneAgain)

Original behaviour:
Movement readiness depended on an opt-in runReadinessCheck flag set only on Skills menu buttons. Entering via Sound Lessons, Creature Explorer, Next Skill, or switching Movement Practice to steps bypassed readiness.

Correction implemented:
- Centralized readiness checks inside startPracticeSession using getPracticeSensorRequirements(exId, mvType) across all user entry routes.
- Enforced walking readiness when switching movement_practice to steps (applyMvMode), on Practice Again (btnExDoneAgain), and on Resume after delayed permission approval.
- Listening-only exercises (find_direction, near_far) remain immediately available with no motion check.

Regression tests:
- tests/wp2_learning_experience.test.js (Tests 5-10)

## SKL-003: State-Aware Practice Controls

Severity: P0

Source files and functions:
- game/app.js (isPracticeActionAllowed, getReadinessHintText, getCurrentPracticeObjective, repeatPracticeInstruction, evaluatePracticeAttempt, btnExReplay, btnExHint)

Original behaviour:
During Find Your Way Home readiness, Hint instructed the player to walk before turning readiness finished. During Spatial Memory readiness, Replay switched the phase from readiness to memorize. Replay could also play exercise creature audio during readiness.

Correction implemented:
- Added centralized isPracticeActionAllowed(action) gating repeat, hint, replay, pause, answer, and score by phase.
- Returned a readiness-specific objective from getCurrentPracticeObjective() during phase === 'readiness' so exercise hints and targets never leak.
- Made btnExReplay repeat the readiness instruction during readiness instead of playing creature audio or entering memorize.

Regression tests:
- tests/wp2_learning_experience.test.js (Tests 11-13)

## SKL-004: Sensor Retry Behaviour

Severity: P1

Source files and functions:
- game/app.js (retryPracticeSensors, schedulePracticeSensorWatchdog)

Original behaviour:
Pressing Retry Sensors jumped directly to startPracticeAttempt() in phase === 'active' even when no usable sensor readings were arriving.

Correction implemented:
- Replaced the inline retry handler with retryPracticeSensors(), which clears timers, resets stale sensor timestamps, invalidates readiness flags, and restarts startPracticeSession() through the full permission, listener, and readiness pipeline without duplicating timers.

Regression tests:
- tests/wp2_learning_experience.test.js (Tests 14-15)

## SKL-005: Physical Safety During Readiness Walking

Severity: P0

Source files and functions:
- game/app.js (checkPracticeBoundaryAfterStep, updatePracticeSession, startMovementReadinessCheck)

Original behaviour:
The readiness walking branch in updatePracticeSession returned early before boundary monitoring ran.

Correction implemented:
- Extracted checkPracticeBoundaryAfterStep() and executed it on every physical step before checking readiness walk completion.
- Boundary crossings during readiness immediately trigger boundary_recovery and cancel readiness.
- Readiness displacement is preserved and remaining clearance is re-evaluated before the exercise starts.

Regression tests:
- tests/wp2_learning_experience.test.js (Tests 16-17)

## SKL-006 through SKL-015 and Accessibility

Summary of exercise and accessibility improvements:
- SKL-006 (Find the Direction): Added brief encouraging corrective feedback on wrong answers before replaying the sound.
- SKL-007 (Turn Towards a Sound): Added error-based directional hints (farther right/left, passed the sound, hold still).
- SKL-008 (Clock Directions): Added accessible Explain Clock Directions button (btnExClockIntro) teaching 12, 3, 6, and 9 o'clock.
- SKL-009 through SKL-015: Verified Near and Far, Walk Towards a Sound, Find Your Way Home, Spatial Memory, Selective Listening, Movement Challenges, and Practice Adventure.
- Progression: Updated openPracticeProgress to distinguish untried, attempted, and completed skills without claiming mastery from a single completion.
- Screen reader isolation: Updated syncModalIsolation() to mark background #srLive aria-hidden="true" while Learn to Play is open so VoiceOver and TalkBack announce only #learningSrLive with zero double-talk, restoring #srLive on close.

Regression tests:
- tests/wp2_learning_experience.test.js (Tests 29-40)

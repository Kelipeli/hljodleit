# Audit 01: Onboarding and Guided Tutorial (Work Package 2)

Status: Engineering corrections complete. Awaiting physical-device verification.

## ONB-001: First-Time Welcome Experience

Severity: P2

Source files and functions:
- index.html (#welcomeCard, #btnWelcomeLearn)
- game/app.js (syncWelcomeCard, dismissWelcomeCard, reopenWelcomeCard)
- game/i18n.js (welcomeLearnBtn across is, en, da)

Original behaviour:
The Welcome card offered 3D audio testing, story playback, Guided Tutorial, and Ready to Play, but had no direct route into Learn to Play.

Correction implemented:
- Added a direct translated Learn to Play button (btnWelcomeLearn) on the Welcome card that dismisses Welcome and opens the Learn to Play hub cleanly.
- Verified that changing language, changing age profile, or toggling Screen Reader mode on the Welcome card updates labels and aria-pressed state without dismissing the Welcome card or resetting unrelated preferences.

Regression tests:
- tests/wp2_learning_experience.test.js (Tests 41-44)

Verification status:
- Automated verification: Passed.
- Physical-device verification: Pending on iPhone Safari (VoiceOver) and Android Chrome (TalkBack).

## ONB-002: Guided Tutorial Reliability and Cancellation

Severity: P1

Source files and functions:
- game/app.js (startTutorial, endTutorial, btnLearningGuidedTut click handler)

Original behaviour:
Clicking Guided Tutorial from the Learn to Play hub called exitPracticeSession(false) before confirming whether to restart an existing paused adventure. If the player cancelled confirmation, the learning hub stayed closed and focus was lost.

Root cause:
exitPracticeSession(false) executed unconditionally before window.confirm in startTutorial().

Correction implemented:
- Moved the confirmation check ahead of exitPracticeSession(false) in btnLearningGuidedTut.
- When confirmation is cancelled, Learn to Play stays open on learningViewHub, focus returns to btnLearningGuidedTut, and the existing paused adventure remains untouched.
- Added skipConfirm option to startTutorial() so confirming does not prompt twice.
- Verified Repeat Instruction, Skip Tutorial focus restoration, and small-room distance clamping (<= 2m).

Regression tests:
- tests/wp2_learning_experience.test.js (Tests 45-48)
- tests/game_simulation.test.js (Suite 4: Complete 4-Step Tutorial Journey)

Verification status:
- Automated verification: Passed.
- Physical-device verification: Pending.

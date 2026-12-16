# Scenario: First-Time Player Onboarding

Purpose: Verify that a blind child or adult opening Hljóðleit / SoundSeekers for the first time can configure language, screen reader mode, and age profile, reach Learn to Play directly, or start the Guided Tutorial without losing focus or context.

Steps:
1. Open the application fresh (no saved onboardingDone).
2. Confirm Welcome card is visible and Icelandic is the default language.
3. Change language (English, Danish, Icelandic), age profile, and Screen Reader mode on the Welcome card. Confirm the Welcome card stays open and unrelated settings remain intact.
4. Select Learn to Play (btnWelcomeLearn) from the Welcome card. Confirm Welcome closes and Learn to Play hub opens with #srLive aria-hidden="true" and #learningSrLive active.
5. Alternatively, select Start Tutorial (btnWelcomeTutorial) and confirm Step 1 starts cleanly with cricket clamped inside small rooms, Repeat Instruction works, and Skip Tutorial restores focus to Play controls.

Automated coverage: tests/wp2_learning_experience.test.js (Tests 40-48), tests/game_simulation.test.js (Suite 4).
Physical-device verification: Pending (see quality/DEVICE-TESTING.md, WP2 Session 3).

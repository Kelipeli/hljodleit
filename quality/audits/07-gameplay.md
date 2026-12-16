# Audit 07: Core Gameplay, Portal Delivery, Goals and Interruption Safety (Work Package 3)

Status: Engineering corrections complete. Awaiting physical-device verification.

## WP3-GAME-01: Level-Up Continue Resets Player Position and Bypasses Portal Delivery

Severity: High

Source files and functions:
- game/app.js (btnPlayAgain click handler, deliverCarriedToPortal, triggerLevelUp)

Original behaviour:
When a level-up occurred while carrying a creature awaiting Home Portal delivery (with spawns deferred), clicking Continue (btnPlayAgain) reset state.player.x and state.player.y to 0 and triggered automatic portal delivery without returning home. Manual delivery also lacked guards against paused state, active modals, or unreliable outdoor GPS.

Root cause:
btnPlayAgain treated an empty active target list with deferred portal spawns the same as an ended round, resetting indoor coordinates to (0, 0) and spawning a new wave.

Correction implemented:
- Captured wasLevelBanner before dismissing the banner in btnPlayAgain. When dismissing a level banner or when carriedCreatures or deferredPortalRespawn is pending, Continue simply dismisses the banner and re-renders without modifying player position, heading, carried creatures, or pending delivery.
- Guarded deliverCarriedToPortal against paused sessions, active riddles/movement challenges, open menus, and unreliable outdoor GPS.

Regression test:
- tests/wp3_gameplay_and_outdoor.test.js (Test 9)

## WP3-GAME-02: Disabling Home Portal Mid-Escort Discards Carried Creatures

Severity: High

Source files and functions:
- game/app.js (completePendingEscortsWithoutReturn, chkHomePortal change handler)

Original behaviour:
Disabling the Home Portal checkbox while carrying creatures called releasePortalQueue(true), discarding carriedCreatures without recording homecomings, story progress, or walk goals.

Correction implemented:
- Centralized pending escort completion in completePendingEscortsWithoutReturn(), which records each creature homecoming once, advances walk goals, omits the +50 physical-return bonus, restores deferred spawning, and announces the outcome in Icelandic, English, and Danish.

Regression test:
- tests/wp3_gameplay_and_outdoor.test.js (Test 10)

## WP3-GAME-03: Walk Goals Counted Catches Instead of Completed Rescues

Severity: High

Source files and functions:
- game/app.js (advanceWalkGoalRescues, completeCreatureCatch, deliverCarriedToPortal)

Original behaviour:
completeCreatureCatch incremented walkGoalProgress on capture even when the Home Portal was enabled and delivery remained outstanding.

Correction implemented:
- Introduced shared advanceWalkGoalRescues(count) preserving excess progress across group deliveries.
- Counts rescues immediately on catch when portal is disabled, and on portal delivery (or mid-escort portal disable) when portal is enabled.

Regression test:
- tests/wp3_gameplay_and_outdoor.test.js (Test 10)

## WP3-GAME-04: Ordinary Gameplay Interruption Protection

Severity: High

Source files and functions:
- game/app.js (tick, recoverForegroundSession, scheduleMovementHintTimer)

Original behaviour:
Hidden browser pages could continue advancing creature escape timers and consuming movement challenge hints during normal adventures.

Correction implemented:
- Early-returned from tick() while document.hidden is true after updating state.lastTickAt so zero elapsed time accumulates.
- Cleared movement challenge hint timers on hide in recoverForegroundSession(), rescheduled them on foreground return, and spoke a short accessible objective reminder (msgForegroundResumeReminder).

Regression test:
- tests/wp3_gameplay_and_outdoor.test.js (Test 11)

## WP3-GAME-05: Story Milestones, Diagnostics Field and Binary Audio Test Loader

Severity: Medium

Source files and functions:
- game/app.js (diagnostics permissions.geolocation fix)
- tests/game_simulation.test.js (loadAudioBundle binary pack manifest support)

Correction implemented:
- Fixed diagnostics payload to read state.permissions.geolocation instead of state.permissions.geo.
- Verified exact story milestones for under6 (1, 3, 5, 8, 12), age6to12 (1, 8, 18, 30, 45), and adult (1, 12, 25, 45, 70), plus progression beyond level 5.
- Extended loadAudioBundle() in tests/game_simulation.test.js to decode real published binary packs via docs/audio_packs_manifest.json when private audio_cache/audio_bundle.json is absent.

Regression tests:
- tests/wp3_gameplay_and_outdoor.test.js (Tests 12-13)

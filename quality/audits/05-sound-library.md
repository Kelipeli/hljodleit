# Audit 05: Sound Library, Creature Explorer, Quiz and What Did I Hear (Work Package 2)

Status: Engineering corrections complete. Awaiting physical-device verification.

## SND-001: Complete Sound Lesson Information and Safety Links

Severity: P1

Source files and functions:
- index.html (#learningViewSoundLesson, #btnLessonAction, #lessonPractiseWrap)
- game/content.js (SOUND_LESSONS)
- game/app.js (openSoundLesson, syncLearningLabels, btnLessonAction listener)
- game/i18n.js (btnWhatShouldIDo, safetyDemoNotice across is, en, da)

Original behaviour:
Sound lessons offered Play, Meaning, and When controls, but omitted a direct "What should I do?" control even though localized action text already existed. Safety warning lessons such as boundary_warn linked to Walk Towards a Sound.

Correction implemented:
- Added accessible translated btnLessonAction ("What should I do?") speaking info.action across Icelandic, English, and Danish.
- Wrapped btnLessonPractise in #lessonPractiseWrap (never putting .hidden on a button) and hid it for safety warning lessons with no safe walking practice (boundary_warn, off_trail_warn, gps_lost_demo, gps_recovered_demo, trail_end_chime, timer_tick).
- Appended a clear practice-example notice (safetyDemoNotice) to safety lesson descriptions so players do not mistake a demonstration for a live warning.
- Verified all 27 SOUND_LESSONS have complete title, mean, when, and action text in is, en, and da.

Regression tests:
- tests/wp2_learning_experience.test.js (Tests 18-20)

## SND-002: Preserve Selected Creature During Practice

Severity: P1

Source files and functions:
- game/app.js (openCreatureSoundExplorer, getPracticeCreatureId, startPracticeSession, startPracticeAttempt, playPracticeLoopSound, btnCreaturePractise)

Original behaviour:
Selecting Melody Owl in Creature Sound Explorer and pressing Practise Finding It launched Turn Towards a Sound with a cricket instead of Melody Owl. Selecting a creature also rebuilt the picker and jumped focus back to #learningTitle.

Correction implemented:
- Added practiceState.selectedCreatureId passed via btnCreaturePractise and used by getPracticeCreatureId() across instructions (creaturePracticeIntro), loop audio, spatial previews, and replay.
- Cleared selectedCreatureId automatically when entering unrelated exercises so it never leaks.
- Preserved focus on the selected creature button (btnCreaturePick_<id>) with aria-pressed="true" when choosing a creature.

Regression tests:
- tests/wp2_learning_experience.test.js (Tests 21-23)

## SND-003: Sound Recognition Quiz Reliability

Severity: P1

Source files and functions:
- index.html (#learningViewQuiz, #quizNextWrap, #btnQuizNext, #learningQuizSummaryWrap)
- game/app.js (openSoundQuiz, showSoundQuizSummary, quiz button listeners)

Original behaviour:
quizAnswered did not block subsequent clicks, allowing a wrong click to overwrite a correct answer. Automatic 1.5s progression interrupted screen reader feedback and broke on Replay. Completing question 10 wrapped back to question 1 endlessly.

Correction implemented:
- Added quizPlaybackReady guard so answers are rejected until sound playback begins.
- Locked choice scoring once quizAnswered is true so answers can never be overwritten.
- Removed forced 1.5s auto-advance and added an explicit Next Question button (#btnQuizNext inside #quizNextWrap).
- Added a completion summary after question 10 with score, skipped count, Play Quiz Again, Review Missed Sounds, and Return to Learn the Sounds.

Regression tests:
- tests/wp2_learning_experience.test.js (Tests 24-26)

## SND-004: What Did I Hear Navigation and History Hygiene

Severity: P2

Source files and functions:
- game/app.js (recordMeaningfulSound, openSoundLesson, btnWhatLearnMore, btnLessonBack)

Original behaviour:
Opening What Did I Hear -> Learn More -> Back unexpectedly returned to Essential Sounds instead of What Did I Hear. Disabled footstep sounds could enter soundHistory.

Correction implemented:
- Tracked practiceState.lessonReturnView so Back returns directly to learningViewWhatHeard at the same history index when opened from What Did I Hear.
- Skipped recording footstep_tick when chkStepSounds is unchecked and kept learning previews excluded from gameplay soundHistory.

Regression tests:
- tests/wp2_learning_experience.test.js (Tests 27-28)

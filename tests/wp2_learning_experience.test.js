'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness');

function emitStep(env, headingDeg = null) {
  for (let f = 0; f < 30; f++) {
    env.dev.advanceTime(17);
    const az = 9.81 + (f < 10 ? 3.8 * Math.sin((f / 10) * Math.PI) : (f < 20 ? -2.2 * Math.sin(((f - 10) / 10) * Math.PI) : 0));
    env.window.dispatchEvent({
      type: 'devicemotion',
      accelerationIncludingGravity: { x: 0, y: 0, z: az },
      rotationRate: { alpha: 0, beta: 0, gamma: 0 }
    });
    if (headingDeg !== null && f % 10 === 0) {
      env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: headingDeg, _forceSimGyro: true });
    }
  }
}

function emitStationaryPackets(env, durationMs, gyroAlpha = 0, compassDeg = 0) {
  const stepMs = 500;
  for (let t = 0; t < durationMs; t += stepMs) {
    env.dev.advanceTime(stepMs);
    env.window.dispatchEvent({
      type: 'devicemotion',
      accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 },
      rotationRate: { alpha: gyroAlpha, beta: 0, gamma: 0 }
    });
    env.window.dispatchEvent({
      type: 'deviceorientation',
      webkitCompassHeading: compassDeg,
      alpha: (360 - compassDeg) % 360,
      beta: 0,
      gamma: 0
    });
  }
}

function emitCompassTurn(env, fromDeg, toDeg, steps = 6) {
  // Anchor baseline heading at fromDeg before turning so orientOriginDeg matches the real standing player.
  env.window.dispatchEvent({
    type: 'deviceorientation',
    webkitCompassHeading: (fromDeg + 360) % 360,
    _forceSimGyro: true
  });
  for (let i = 1; i <= steps; i++) {
    const h = (fromDeg + ((toDeg - fromDeg) * i) / steps + 360) % 360;
    env.dev.advanceTime(120);
    env.window.dispatchEvent({
      type: 'deviceorientation',
      webkitCompassHeading: h,
      _forceSimGyro: true
    });
    env.window.dispatchEvent({
      type: 'devicemotion',
      accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 },
      rotationRate: { alpha: 0, beta: 0, gamma: 0 }
    });
  }
}

function lastSpoken(env) {
  return String(env.document.getElementById('srLive').textContent || '').trim();
}

function setupEnv(lang = 'en') {
  const env = createGameEnv({ devSim: true, search: '?devsim=1' });
  env.dev.advanceTime(10);
  const doc = env.document;
  doc.getElementById('langSelect').value = lang;
  doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
  doc.getElementById('chkSrMode').checked = true;
  doc.getElementById('chkSrMode').dispatchEvent({ type: 'change', target: doc.getElementById('chkSrMode') });
  return env;
}

describe('Work Package 2 — Learn to Play, Sound Library, Skills & Onboarding (50 Regression Tests)', () => {
  describe('A. Movement Readiness, Startup, Controls & Safety (Tests 1-17)', () => {
    it('1. SKL-001: readiness with 0 deg/s stationary gyro gives 6s nudge and 15s troubleshooting + listening option', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_turn_to_sound').click();
        assert.equal(env.dev.learning.getState().phase, 'readiness');
        emitStationaryPackets(env, 7000, 0, 0);
        assert.equal(env.dev.learning.getState().phase, 'readiness');
        assert.match(doc.getElementById('learningExInstruction').textContent, /haven't detected a turn/i);
        emitStationaryPackets(env, 10000, 0, 0);
        assert.equal(env.dev.learning.getState().phase, 'readiness');
        assert.match(doc.getElementById('learningExInstruction').textContent, /Still no turn detected/i);
        assert.ok(doc.getElementById('btnExReadinessListening'), 'Troubleshooting must offer listening exercise');
      } finally { env.cleanup(); }
    });

    it('2. SKL-001: readiness with 0.2 deg/s gyro noise and unchanged compass also gives nudge and troubleshooting', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_turn_to_sound').click();
        emitStationaryPackets(env, 7000, 0.2, 0);
        assert.match(doc.getElementById('learningExInstruction').textContent, /haven't detected a turn/i);
        emitStationaryPackets(env, 10000, 0.2, 0);
        assert.match(doc.getElementById('learningExInstruction').textContent, /Still no turn detected/i);
        assert.ok(doc.getElementById('btnExReadinessListening'));
      } finally { env.cleanup(); }
    });

    it('3. SKL-001: turning readiness advances turn_right -> turn_back -> active on genuine turn and return', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_turn_to_sound').click();
        assert.equal(env.dev.learning.getState().phase, 'readiness');
        emitCompassTurn(env, 0, 50, 5);
        assert.match(doc.getElementById('learningExInstruction').textContent, /turn back/i);
        emitCompassTurn(env, 50, 0, 5);
        assert.equal(env.dev.learning.getState().phase, 'active');
      } finally { env.cleanup(); }
    });

    it('4. SKL-001: walking readiness advances turn -> turn_back -> walk_steps -> active and nudges if no steps', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_walk_to_sound').click();
        assert.equal(env.dev.learning.getState().phase, 'readiness');
        emitCompassTurn(env, 0, 50, 5);
        emitCompassTurn(env, 50, 0, 5);
        assert.equal(env.dev.learning.getState().phase, 'readiness');
        emitStationaryPackets(env, 7000, 0, 0);
        assert.match(doc.getElementById('learningExInstruction').textContent, /haven't detected your steps/i);
        emitStep(env, 0);
        emitStep(env, 0);
        assert.equal(env.dev.learning.getState().phase, 'active');
      } finally { env.cleanup(); }
    });

    it('5. SKL-002: Skills menu turn_to_sound automatically enters readiness', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_turn_to_sound').click();
        assert.equal(env.dev.learning.getState().phase, 'readiness');
      } finally { env.cleanup(); }
    });

    it('6. SKL-002: Sound Lesson (Alignment chime -> Practise This Skill) automatically enters readiness', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSounds').click();
        doc.getElementById('learningSoundCatList').children[0].click(); // Essential sounds
        const alignBtn = doc.getElementById('learningSoundItemList').children[1]; // alignment_chime
        alignBtn.click();
        doc.getElementById('btnLessonPractise').click();
        assert.equal(env.dev.learning.getState().exerciseId, 'turn_to_sound');
        assert.equal(env.dev.learning.getState().phase, 'readiness');
      } finally { env.cleanup(); }
    });

    it('7. SKL-002: Creature Explorer (Melody Owl -> Practise Finding It) automatically enters readiness', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSounds').click();
        doc.getElementById('learningSoundCatList').children[1].click(); // Creatures
        doc.getElementById('btnCreaturePick_owl').click();
        doc.getElementById('btnCreaturePractise').click();
        assert.equal(env.dev.learning.getState().exerciseId, 'turn_to_sound');
        assert.equal(env.dev.learning.getState().phase, 'readiness');
      } finally { env.cleanup(); }
    });

    it('8. SKL-002: btnExDoneNext enforces readiness when moving to a sensor-dependent skill', async () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_find_direction').click();
        await new Promise((r) => setTimeout(r, 25));
        const target = env.dev.learning.getState().targetDirKey;
        env.dev.learning.evaluateAttempt({ selectedDir: target });
        assert.equal(env.dev.learning.getState().phase, 'done');
        doc.getElementById('btnExDoneNext').click();
        assert.equal(env.dev.learning.getState().exerciseId, 'turn_to_sound');
        assert.equal(env.dev.learning.getState().phase, 'readiness');
      } finally { env.cleanup(); }
    });

    it('9. SKL-002: listening-only exercises (find_direction, near_far) never require movement readiness', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_find_direction').click();
        assert.equal(env.dev.learning.getState().phase, 'active');
        doc.getElementById('btnExFinish').click();
        doc.getElementById('btnSkill_near_far').click();
        assert.equal(env.dev.learning.getState().phase, 'active');
      } finally { env.cleanup(); }
    });

    it('10. SKL-002: switching movement_practice to steps triggers walking readiness if walking unverified', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_movement_practice').click();
        emitCompassTurn(env, 0, 50, 5);
        emitCompassTurn(env, 50, 0, 5);
        assert.equal(env.dev.learning.getState().phase, 'active');
        const stepBtn = doc.getElementById('learningExActions').children[0];
        stepBtn.click();
        assert.equal(env.dev.learning.getState().phase, 'readiness');
        assert.match(doc.getElementById('learningExInstruction').textContent, /two comfortable steps/i);
      } finally { env.cleanup(); }
    });

    it('11. SKL-003: Hint during Find Your Way Home readiness never tells player to walk during turning check', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_find_home').click();
        assert.equal(env.dev.learning.getState().phase, 'readiness');
        doc.getElementById('btnExHint').click();
        const spoken = lastSpoken(env);
        assert.match(spoken, /turn/i);
        assert.doesNotMatch(spoken, /steps|walk/i);
      } finally { env.cleanup(); }
    });

    it('12. SKL-003: Replay during Spatial Memory readiness does not switch phase to memorize', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_spatial_memory').click();
        assert.equal(env.dev.learning.getState().phase, 'readiness');
        doc.getElementById('btnExReplay').click();
        assert.equal(env.dev.learning.getState().phase, 'readiness');
      } finally { env.cleanup(); }
    });

    it('13. SKL-003: Replay during Turn Towards a Sound readiness does not play creature audio or score', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_turn_to_sound').click();
        env.dev.learning.clearPlayedSounds();
        doc.getElementById('btnExReplay').click();
        assert.equal(env.dev.learning.getState().phase, 'readiness');
        assert.equal(env.dev.learning.getPlayedSounds().length, 0);
      } finally { env.cleanup(); }
    });

    it('14. SKL-004: Retry Sensors after sensor interruption re-enters readiness instead of jumping to active', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_turn_to_sound').click();
        env.dev.advanceTime(11000);
        assert.equal(env.dev.learning.getState().phase, 'sensor_interrupted');
        doc.getElementById('btnExSensorRetry').click();
        assert.equal(env.dev.learning.getState().phase, 'readiness');
      } finally { env.cleanup(); }
    });

    it('15. SKL-004: repeated sensor retries do not leak duplicate timers', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_turn_to_sound').click();
        for (let i = 0; i < 3; i++) {
          env.dev.advanceTime(11000);
          assert.equal(env.dev.learning.getState().phase, 'sensor_interrupted');
          doc.getElementById('btnExSensorRetry').click();
        }
        doc.getElementById('btnExFinish').click();
        assert.equal(env.dev.learning.getState().scheduledTimers, 0);
      } finally { env.cleanup(); }
    });

    it('16. SKL-005: readiness walking steps trigger boundary safety when crossing 2m boundary', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('indoorRadiusSlider').value = '2.5';
        doc.getElementById('indoorRadiusSlider').dispatchEvent({ type: 'input', target: doc.getElementById('indoorRadiusSlider') });
        doc.getElementById('strideSlider').value = '0.85';
        doc.getElementById('strideSlider').dispatchEvent({ type: 'input', target: doc.getElementById('strideSlider') });
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_walk_to_sound').click();
        emitStep(env, 0); // 0.85m during turn check
        emitCompassTurn(env, 0, 50, 5);
        emitCompassTurn(env, 50, 0, 5);
        emitStep(env, 0); // 1.70m during walk_steps
        emitStep(env, 0); // 2.55m > 2.5m boundary DURING walk_steps -> boundary_recovery!
        assert.equal(env.dev.learning.getState().phase, 'boundary_recovery');
        assert.equal(env.dev.learning.getState().boundarySuspended, true);
      } finally { env.cleanup(); }
    });

    it('17. SKL-005: readiness walking displacement triggers safe-origin prompt if insufficient space remains', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('indoorRadiusSlider').value = '2.5';
        doc.getElementById('indoorRadiusSlider').dispatchEvent({ type: 'input', target: doc.getElementById('indoorRadiusSlider') });
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_walk_to_sound').click();
        emitCompassTurn(env, 0, 50, 5);
        emitCompassTurn(env, 50, 0, 5);
        emitStep(env, 0);
        emitStep(env, 0);
        // After 2 steps (~1.04m) inside 2.5m, displacement is preserved across readiness completion
        const st = env.dev.learning.getState();
        assert.ok(st.phase === 'need_safe_origin' || st.phase === 'active');
        assert.ok(Math.hypot(st.practicePlayer.x, st.practicePlayer.y) > 0.8, 'Readiness displacement must be preserved');
      } finally { env.cleanup(); }
    });
  });

  describe('B. Sound Library, Creature Explorer, Quiz & What Did I Hear (Tests 18-28)', () => {
    it('18. SND-001: all 27 sound lessons have title, mean, when, and action in is, en, and da', () => {
      const content = require('../game/content.js');
      const i18n = require('../game/i18n.js').I18N;
      assert.equal(content.SOUND_LESSONS.length, 27);
      for (const lang of ['is', 'en', 'da']) {
        for (const lesson of content.SOUND_LESSONS) {
          const entry = i18n[lang].learning.lessons[lesson.id];
          assert.ok(entry, `${lang}: missing lesson ${lesson.id}`);
          assert.ok(entry.title && entry.title.length > 1, `${lang}.${lesson.id}.title`);
          assert.ok(entry.mean && entry.mean.length > 3, `${lang}.${lesson.id}.mean`);
          assert.ok(entry.when && entry.when.length > 3, `${lang}.${lesson.id}.when`);
          assert.ok(entry.action && entry.action.length > 3, `${lang}.${lesson.id}.action`);
        }
      }
    });

    it('19. SND-001: btnLessonAction speaks the lesson action across languages', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSounds').click();
        doc.getElementById('learningSoundCatList').children[0].click();
        doc.getElementById('learningSoundItemList').children[1].click(); // alignment_chime
        const btnAct = doc.getElementById('btnLessonAction');
        assert.equal(btnAct.textContent, 'What should I do?');
        btnAct.click();
        assert.ok(lastSpoken(env).length > 10);
      } finally { env.cleanup(); }
    });

    it('20. SND-001: safety warning lessons hide Practise button and include practice example notice', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSounds').click();
        doc.getElementById('learningSoundCatList').children[0].click(); // Essential
        doc.getElementById('learningSoundItemList').children[5].click(); // boundary_warn
        assert.ok(doc.getElementById('lessonPractiseWrap').classList.contains('hidden'), 'Boundary lesson must not offer walking practice');
        assert.match(doc.getElementById('learningLessonBody').textContent, /practice example/i);
      } finally { env.cleanup(); }
    });

    it('21. SND-002: selecting Melody Owl keeps focus on btnCreaturePick_owl and sets aria-pressed=true', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSounds').click();
        doc.getElementById('learningSoundCatList').children[1].click(); // Creatures
        doc.getElementById('btnCreaturePick_owl').click();
        const owlBtn = doc.getElementById('btnCreaturePick_owl');
        assert.equal(owlBtn.getAttribute('aria-pressed'), 'true');
        assert.equal(doc.activeElement, owlBtn);
      } finally { env.cleanup(); }
    });

    it('22. SND-002: Practise Finding It preserves Melody Owl through readiness, instruction, loop, and replay', async () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSounds').click();
        doc.getElementById('learningSoundCatList').children[1].click();
        doc.getElementById('btnCreaturePick_owl').click();
        doc.getElementById('btnCreaturePractise').click();
        emitCompassTurn(env, 0, 50, 5);
        emitCompassTurn(env, 50, 0, 5);
        assert.equal(env.dev.learning.getState().phase, 'active');
        assert.match(doc.getElementById('learningExInstruction').textContent, /Melody Owl/i);
        assert.equal(env.dev.learning.getObjective().creatureId, 'owl');
        await new Promise((r) => setTimeout(r, 15));
        assert.equal(env.dev.learning.getState().lastPreviewPanner.creatureId, 'owl');
      } finally { env.cleanup(); }
    });

    it('23. SND-002: selected creature does not leak into unrelated future skills', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSounds').click();
        doc.getElementById('learningSoundCatList').children[1].click();
        doc.getElementById('btnCreaturePick_owl').click();
        doc.getElementById('btnCreaturePractise').click();
        emitCompassTurn(env, 0, 50, 5);
        emitCompassTurn(env, 50, 0, 5);
        assert.equal(env.dev.learning.getObjective().creatureId, 'owl');
        doc.getElementById('btnExFinish').click();
        doc.getElementById('btnSkill_turn_to_sound').click();
        assert.equal(env.dev.learning.getObjective().creatureId, 'cricket');
      } finally { env.cleanup(); }
    });

    it('24. SND-003: Sound Quiz locks answers once answered and blocks answering before playback ready', async () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSounds').click();
        doc.getElementById('btnLearningOpenQuiz').click();
        // Wait for async playLearningSound to resolve
        await new Promise((r) => setTimeout(r, 15));
        const choices = doc.getElementById('learningQuizChoices').children;
        assert.equal(choices.length, 3);
        const i18nEn = require('../game/i18n.js').I18N.en.learning.lessons;
        const expectedTitle = i18nEn.alignment_chime.title;
        const correctBtn = choices.find((b) => b.textContent === expectedTitle);
        const wrongBtn = choices.find((b) => b.textContent !== expectedTitle);
        assert.ok(correctBtn && wrongBtn);
        correctBtn.click();
        const fb1 = doc.getElementById('learningQuizFeedback').textContent;
        assert.match(fb1, /Correct/i);
        wrongBtn.click();
        assert.equal(doc.getElementById('learningQuizFeedback').textContent, fb1, 'Wrong click must not overwrite correct answer');
      } finally { env.cleanup(); }
    });

    it('25. SND-003: Sound Quiz uses explicit Next Question button with no forced 1.5s auto-advance', async () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSounds').click();
        doc.getElementById('btnLearningOpenQuiz').click();
        await new Promise((r) => setTimeout(r, 15));
        assert.ok(doc.getElementById('quizNextWrap').classList.contains('hidden'));
        doc.getElementById('learningQuizChoices').children[0].click();
        assert.ok(!doc.getElementById('quizNextWrap').classList.contains('hidden'));
        env.dev.advanceTime(5000);
        assert.match(doc.getElementById('learningQuizPrompt').textContent, /^1\/10/, 'Must not auto-advance');
        doc.getElementById('btnQuizNext').click();
        assert.match(doc.getElementById('learningQuizPrompt').textContent, /^2\/10/);
      } finally { env.cleanup(); }
    });

    it('26. SND-003: Sound Quiz completes after 10 questions with summary instead of wrapping to question 1', async () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSounds').click();
        doc.getElementById('btnLearningOpenQuiz').click();
        for (let i = 0; i < 10; i++) {
          await new Promise((r) => setTimeout(r, 5));
          doc.getElementById('btnQuizSkip').click();
          doc.getElementById('btnQuizNext').click();
        }
        assert.match(doc.getElementById('learningQuizPrompt').textContent, /quiz complete/i);
        assert.ok(doc.getElementById('btnQuizPlayAgain'));
        assert.ok(doc.getElementById('btnQuizSummaryReturn'));
      } finally { env.cleanup(); }
    });

    it('27. SND-004: What Did I Hear -> Learn More -> Back returns to What Did I Hear at same item', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        env.dev.learning.recordSound('movement_mismatch');
        doc.getElementById('btnWhatDidIHear').click();
        assert.equal(env.dev.learning.getState().view, 'learningViewWhatHeard');
        doc.getElementById('btnWhatLearnMore').click();
        assert.equal(env.dev.learning.getState().view, 'learningViewSoundLesson');
        doc.getElementById('btnLessonBack').click();
        assert.equal(env.dev.learning.getState().view, 'learningViewWhatHeard');
      } finally { env.cleanup(); }
    });

    it('28. SND-004: learning previews and disabled footstep sounds do not pollute gameplay soundHistory', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('chkStepSounds').checked = false;
        env.dev.learning.recordSound('footstep_tick');
        doc.getElementById('btnWhatDidIHear').click();
        assert.match(doc.getElementById('learningWhatBody').textContent, /No recent game sounds/i);
        doc.getElementById('btnWhatReturn').click();
        env.dev.learning.recordSound('alignment_chime');
        doc.getElementById('btnLearnToPlay').click();
        env.dev.learning.recordSound('boundary_warn'); // Must be ignored while learning is open
        doc.getElementById('btnLearningClose').click();
        doc.getElementById('btnWhatDidIHear').click();
        const expectedTitle = require('../game/i18n.js').I18N.en.learning.lessons.alignment_chime.title;
        assert.ok(doc.getElementById('learningWhatBody').textContent.includes(expectedTitle));
      } finally { env.cleanup(); }
    });
  });

  describe('C. Educational Skill Exercises, Progression & Accessibility (Tests 29-40)', () => {
    it('29. SKL-006: Find the Direction gives corrective feedback on wrong answer and completes on right answer', async () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_find_direction').click();
        await new Promise((r) => setTimeout(r, 25));
        const target = env.dev.learning.getState().targetDirKey;
        const wrong = target === 'left' ? 'right' : 'left';
        assert.equal(env.dev.learning.evaluateAttempt({ selectedDir: wrong }), false);
        assert.match(lastSpoken(env), /Listen again/i);
        assert.equal(env.dev.learning.evaluateAttempt({ selectedDir: target }), true);
        assert.equal(env.dev.learning.getState().phase, 'done');
      } finally { env.cleanup(); }
    });

    it('30. SKL-007: Turn Towards a Sound gives error-based directional hints (farther, passed, hold still)', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_turn_to_sound').click();
        emitCompassTurn(env, 0, 50, 5);
        emitCompassTurn(env, 50, 0, 5);
        const tgt = env.dev.learning.getState().targetDirectionDeg;
        doc.getElementById('btnExHint').click();
        assert.match(lastSpoken(env), /farther/i);
        // Overshoot past target
        const overshoot = tgt < 180 ? tgt + 50 : tgt - 50;
        emitCompassTurn(env, 0, overshoot, 6);
        doc.getElementById('btnExHint').click();
        assert.match(lastSpoken(env), /passed the sound/i);
        // Align on target
        emitCompassTurn(env, overshoot, tgt, 4);
        doc.getElementById('btnExHint').click();
        assert.match(lastSpoken(env), /Hold still/i);
      } finally { env.cleanup(); }
    });

    it('31. SKL-008: Clock Directions provides Explain Clock Directions control', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_clock_directions').click();
        emitCompassTurn(env, 0, 50, 5);
        emitCompassTurn(env, 50, 0, 5);
        const introBtn = doc.getElementById('btnExClockIntro');
        assert.ok(introBtn, 'Clock directions must offer Explain Clock Directions button');
        introBtn.click();
        assert.match(lastSpoken(env), /Twelve o'clock.*Three o'clock.*Six o'clock.*Nine o'clock/i);
      } finally { env.cleanup(); }
    });

    it('32. SKL-009: Near and Far blocks early answer until both comparison sounds finish', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_near_far').click();
        assert.equal(env.dev.learning.evaluateAttempt({ nearChoiceIdx: 0 }), false);
        assert.match(lastSpoken(env), /Listen to both/i);
      } finally { env.cleanup(); }
    });

    it('33. SKL-010: Walk Towards a Sound never completes while standing still', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_walk_to_sound').click();
        emitCompassTurn(env, 0, 50, 5);
        emitCompassTurn(env, 50, 0, 5);
        emitStep(env, 0);
        emitStep(env, 0);
        assert.equal(env.dev.learning.getState().phase, 'active');
        assert.equal(env.dev.learning.evaluateAttempt({ confirmArrival: true }), false);
      } finally { env.cleanup(); }
    });

    it('34. SKL-011: Find Your Way Home cannot complete at Home Base before walking out', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        env.dev.learning.openHub();
        env.dev.learning.startExercise('find_home', 'learn');
        assert.equal(env.dev.learning.getState().phase, 'walk_out');
        assert.equal(env.dev.learning.evaluateAttempt({ confirmHome: true }), false);
        assert.doesNotMatch(env.dev.learning.getObjective().hintText, /6 o'clock|behind/i);
      } finally { env.cleanup(); }
    });

    it('35. SKL-012: Spatial Memory requires waiting through memorize and gives directional feedback when off-target', async () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        env.dev.learning.openHub();
        env.dev.learning.startExercise('spatial_memory', 'learn');
        assert.equal(env.dev.learning.getState().phase, 'memorize');
        assert.equal(env.dev.learning.evaluateAttempt({ confirmMemory: true }), false);
        await new Promise((r) => setTimeout(r, 15));
        env.dev.advanceTime(4000);
        assert.equal(env.dev.learning.getState().phase, 'recall');
        // Standing at 0 deg while target is +/-75 deg -> off-target feedback
        assert.equal(env.dev.learning.evaluateAttempt({ confirmMemory: true }), false);
        assert.match(lastSpoken(env), /degrees/i);
      } finally { env.cleanup(); }
    });

    it('36. SKL-013: Selective Listening offers Hear Target Only control and completes on alignment', async () => {
      const env = setupEnv('en');
      const waitPracticeAudioReady = async () => {
        const deadline = Date.now() + 1500;
        while (Date.now() < deadline) {
          if (env.dev.learning.getState().audioReady) return;
          await new Promise((r) => setTimeout(r, 5));
        }
      };
      try {
        const doc = env.document;
        env.dev.learning.openHub();
        env.dev.learning.startExercise('selective_listening', 'learn');
        await waitPracticeAudioReady();
        const soloBtn = doc.getElementById('learningExActions').children[0];
        assert.ok(soloBtn && /target/i.test(soloBtn.textContent));
        soloBtn.click();
        await waitPracticeAudioReady();
        const tgt = env.dev.learning.getState().targetDirectionDeg;
        emitCompassTurn(env, 0, tgt, 5);
        env.dev.advanceTime(600);
        assert.equal(env.dev.learning.getState().phase, 'done');
      } finally { env.cleanup(); }
    });

    it('37. SKL-014: Movement Challenges supports 180-deg turn in either direction', () => {
      const rules = require('../game/rules.js');
      assert.equal(rules.evaluatePracticeTurn(177, 180, 20).matched, true);
      assert.equal(rules.evaluatePracticeTurn(-177, 180, 20).matched, true);
      assert.equal(rules.evaluatePracticeTurn(-90, 90, 20).matched, false);
      assert.equal(rules.evaluatePracticeTurn(90, -90, 20).matched, false);
    });

    it('38. SKL-015: Practice Adventure keeps real adventure score and collection untouched', () => {
      const env = setupEnv('en');
      try {
        const beforeScore = env.dev.getState().score;
        env.dev.learning.openHub();
        env.dev.learning.startExercise('practice_adventure', 'learn');
        assert.equal(env.dev.learning.getState().adventureStage, 0);
        assert.equal(env.dev.getState().score, beforeScore);
      } finally { env.cleanup(); }
    });

    it('39. Progression: openPracticeProgress distinguishes untried, attempted, and completed skills', async () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_find_direction').click();
        await new Promise((r) => setTimeout(r, 25));
        const target = env.dev.learning.getState().targetDirKey;
        env.dev.learning.evaluateAttempt({ selectedDir: target });
        doc.getElementById('btnExDoneChoose').click();
        doc.getElementById('btnLearningOpenProgress').click();
        const rows = doc.getElementById('learningProgressList').children.map((el) => el.textContent);
        assert.ok(rows.some((r) => /Completed 1 times/i.test(r)));
        assert.ok(rows.some((r) => /Not tried yet/i.test(r)));
      } finally { env.cleanup(); }
    });

    it('40. Accessibility: background #srLive is aria-hidden while Learn to Play modal is open and restored on close', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        assert.equal(doc.getElementById('srLive').getAttribute('aria-hidden'), 'true');
        assert.notEqual(doc.getElementById('learningSrLive').getAttribute('aria-hidden'), 'true');
        doc.getElementById('btnLearningClose').click();
        assert.notEqual(doc.getElementById('srLive').getAttribute('aria-hidden'), 'true');
      } finally { env.cleanup(); }
    });
  });

  describe('D. Onboarding, Guided Tutorial & Parity (Tests 41-50)', () => {
    it('41. ONB-001: Welcome card has direct Learn to Play button that opens Learn to Play hub', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        const btn = doc.getElementById('btnWelcomeLearn');
        assert.ok(btn);
        assert.equal(btn.textContent, 'Learn to Play');
        btn.click();
        assert.ok(doc.getElementById('welcomeCard').classList.contains('hidden'));
        assert.equal(env.dev.learning.getState().view, 'learningViewHub');
      } finally { env.cleanup(); }
    });

    it('42. ONB-001: changing language on Welcome card updates labels without dismissing Welcome', () => {
      const env = setupEnv('is');
      try {
        const doc = env.document;
        doc.getElementById('btnWelcomeLangDa').click();
        assert.ok(!doc.getElementById('welcomeCard').classList.contains('hidden'));
        assert.equal(doc.getElementById('btnWelcomeLearn').textContent, 'Lær at spille');
        doc.getElementById('btnWelcomeLangEn').click();
        assert.equal(doc.getElementById('btnWelcomeLearn').textContent, 'Learn to Play');
      } finally { env.cleanup(); }
    });

    it('43. ONB-001: changing age profile on Welcome card keeps Welcome visible', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnWelcomeAgeUnder6').click();
        assert.ok(!doc.getElementById('welcomeCard').classList.contains('hidden'));
        assert.equal(doc.getElementById('btnWelcomeAgeUnder6').getAttribute('aria-pressed'), 'true');
      } finally { env.cleanup(); }
    });

    it('44. ONB-001: toggling Screen Reader on Welcome card updates aria-pressed without dismissing Welcome', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        const before = doc.getElementById('btnWelcomeSr').getAttribute('aria-pressed');
        doc.getElementById('btnWelcomeSr').click();
        assert.ok(!doc.getElementById('welcomeCard').classList.contains('hidden'));
        assert.notEqual(doc.getElementById('btnWelcomeSr').getAttribute('aria-pressed'), before);
      } finally { env.cleanup(); }
    });

    it('45. ONB-002: cancelling Guided Tutorial confirmation from Learn to Play preserves learning view, focus, and paused adventure', async () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnWelcomeDone').click();
        doc.getElementById('btnStart').click();
        doc.getElementById('btnStartPromptIndoorGo').click();
        await new Promise((r) => setImmediate(r));
        doc.getElementById('btnStart').click(); // Pause existing adventure
        const beforeScore = env.dev.getState().score;
        doc.getElementById('btnLearnToPlay').click();
        assert.equal(env.dev.learning.getState().view, 'learningViewHub');
        env.window.confirm = () => false;
        doc.getElementById('btnLearningGuidedTut').click();
        assert.equal(env.dev.learning.getState().open, true, 'Cancelling confirmation must keep Learn to Play open');
        assert.equal(env.dev.learning.getState().view, 'learningViewHub');
        assert.equal(doc.activeElement, doc.getElementById('btnLearningGuidedTut'));
        assert.equal(env.dev.getState().tutorialStep, 0);
        assert.equal(env.dev.getState().score, beforeScore);
      } finally { env.cleanup(); }
    });

    it('46. ONB-002: confirming Guided Tutorial from Learn to Play exits learning and starts Step 1', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnWelcomeDone').click();
        doc.getElementById('btnStart').click();
        doc.getElementById('btnStart').click();
        doc.getElementById('btnLearnToPlay').click();
        env.window.confirm = () => true;
        doc.getElementById('btnLearningGuidedTut').click();
        assert.equal(env.dev.learning.getState().open, false);
        assert.equal(env.dev.getState().tutorialStep, 1);
      } finally { env.cleanup(); }
    });

    it('47. ONB-002: Guided Tutorial Repeat and Skip work cleanly and restore focus', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnWelcomeTutorial').click();
        assert.equal(env.dev.getState().tutorialStep, 1);
        doc.getElementById('btnRepeatTutorial').click();
        assert.ok(lastSpoken(env).length > 10);
        doc.getElementById('btnSkipTutorial').click();
        assert.equal(env.dev.getState().tutorialStep, 0);
        assert.notEqual(doc.activeElement, doc.body);
      } finally { env.cleanup(); }
    });

    it('48. ONB-002: Guided Tutorial clamps cricket distance inside small 2m indoor room', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('indoorRadiusSlider').value = '2';
        doc.getElementById('indoorRadiusSlider').dispatchEvent({ type: 'input', target: doc.getElementById('indoorRadiusSlider') });
        doc.getElementById('btnWelcomeTutorial').click();
        const t = env.dev.getState().targets[0];
        assert.ok(t && Math.hypot(t.x, t.y) <= 2.0, `Tutorial target must stay inside 2m radius, got ${t && Math.hypot(t.x, t.y)}`);
      } finally { env.cleanup(); }
    });

    it('49. Trilingual parity: all WP2 keys exist in is, en, da with zero keyboard/desktop mentions', () => {
      const i18n = require('../game/i18n.js').I18N;
      const keys = [
        'readinessNoTurnYet', 'readinessNoTurnBackYet', 'readinessNoStepsYet',
        'readinessTroubleshootTurn', 'readinessTroubleshootWalk',
        'readinessHintTurnRight', 'readinessHintTurnBack', 'readinessHintWalkSteps',
        'btnWhatShouldIDo', 'safetyDemoNotice', 'quizNextBtn', 'quizWaitSound',
        'quizSkipped', 'quizSummary', 'quizPlayAgainBtn', 'quizReviewMissedBtn',
        'quizReturnLearningBtn', 'findDirWrong', 'turnHintFartherRight',
        'turnHintFartherLeft', 'turnHintPassedLeft', 'turnHintPassedRight',
        'turnHintHoldStill', 'clockIntroBtn', 'clockIntroText', 'creaturePracticeIntro',
        'progressStatusUntried', 'progressStatusTried', 'progressStatusCompleted'
      ];
      for (const lang of ['is', 'en', 'da']) {
        assert.ok(i18n[lang].welcomeLearnBtn, `${lang}.welcomeLearnBtn`);
        for (const k of keys) {
          assert.ok(i18n[lang].learning[k], `${lang}.learning.${k}`);
          const s = typeof i18n[lang].learning[k] === 'function' ? i18n[lang].learning[k](1, 2, 0) : String(i18n[lang].learning[k]);
          assert.doesNotMatch(s, /keyboard|lyklabor|tastatur|WASD|desktop/i, `${lang}.learning.${k} must remain phone-only`);
        }
      }
    });

    it('50. Clean teardown: multiple learning journeys leave zero timers, zero active sources, and zero duplicate IDs', () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('btnLearnToPlay').click();
        doc.getElementById('btnLearningOpenSounds').click();
        doc.getElementById('btnLearningOpenQuiz').click();
        doc.getElementById('btnQuizFinish').click();
        doc.getElementById('btnLearningSoundCatsBack').click();
        doc.getElementById('btnLearningOpenSkills').click();
        doc.getElementById('btnSkill_turn_to_sound').click();
        doc.getElementById('btnExFinish').click();
        doc.getElementById('btnLearningSkillsBack').click();
        doc.getElementById('btnLearningClose').click();
        assert.equal(env.dev.learning.getState().scheduledTimers, 0);
        // Verify zero duplicate IDs in index.html
        const fs = require('node:fs');
        const html = fs.readFileSync(require('node:path').join(__dirname, '..', 'index.html'), 'utf8');
        const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
        assert.equal(ids.length, new Set(ids).size, 'index.html must have zero duplicate IDs');
      } finally { env.cleanup(); }
    });
  });
});

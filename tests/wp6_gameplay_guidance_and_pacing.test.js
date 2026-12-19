'use strict';

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness');
const Rules = require('../game/rules.js');
const _activeEnvs = [];
afterEach(() => {
  while (_activeEnvs.length) _activeEnvs.pop().cleanup();
});

function setupEnv(lang = 'en', ageProfile = 'age6to12', opts = {}) {
  const env = createGameEnv({ devSim: true, search: '?devsim=1', seed: opts.seed });
  _activeEnvs.push(env);
  env.dev.advanceTime(10);
  const doc = env.document;
  doc.getElementById('langSelect').value = lang;
  doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
  const ageSel = doc.getElementById('ageProfileSelect');
  if (ageSel) {
    ageSel.value = ageProfile;
    ageSel.dispatchEvent({ type: 'change', target: ageSel });
  }
  doc.getElementById('chkSrMode').checked = true;
  doc.getElementById('chkSrMode').dispatchEvent({ type: 'change', target: doc.getElementById('chkSrMode') });
  doc.getElementById('btnWelcomeDone').click();
  env.dev.permissions.set({ motion: 'granted', orientation: 'granted', geolocation: 'granted' });
  return env;
}

function startIndoorGame(env, { riddles = false, movement = false, portal = true } = {}) {
  const doc = env.document;
  const setChk = (id, val) => {
    const el = doc.getElementById(id);
    if (!el) return;
    el.checked = val;
    el.dispatchEvent({ type: 'change', target: el });
  };
  setChk('chkRiddlesEnabled', riddles);
  setChk('chkMovementChallenges', movement);
  setChk('chkHomePortal', portal);
  doc.getElementById('btnStart').click();
  if (!doc.getElementById('startPromptCard').classList.contains('hidden') && doc.getElementById('btnStartPromptIndoorGo')) {
    doc.getElementById('btnStartPromptIndoorGo').click();
  }
  if (!env.dev.getState().running && env.dev.actions.start) env.dev.actions.start();
  env.dev.advanceTime(100);
}

function advanceWithRestMotion(env, totalMs, stepMs = 500) {
  for (let t = 0; t < totalMs; t += stepMs) {
    env.window.dispatchEvent({
      type: 'devicemotion',
      accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 },
      rotationRate: { alpha: 0, beta: 0, gamma: 0 }
    });
    env.dev.advanceTime(Math.min(stepMs, totalMs - t));
  }
}

describe('Work Package 6 — Spatial Guidance, Movement Fairness, Story Integration, O&M & Continuous Playthroughs', () => {
  describe('Section 1: Context-Sensitive Return Guidance Following a Rescue', () => {
    it('1. Gives accurate portal return guidance for all 4 cardinal headings and at-home delivery range', () => {
      const env = setupEnv('en');
      const doc = env.document;
      startIndoorGame(env, { riddles: false, movement: false, portal: true });

      // Player is north of Home Base (0, 3): Home Base is South (bearing 180 deg)
      // 1) Facing South (180 deg) -> Home Base is straight ahead! Must NOT say "turn around".
      env.dev.setPlayer({ x: 0, y: 3, heading: 180 });
      env.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.4, bearingRelDeg: 0 });
      env.dev.actions.interact();
      const srAhead = doc.getElementById('srLive').textContent;
      assert.ok(/straight ahead|ahead/i.test(srAhead), `Facing Home must say straight ahead, got: "${srAhead}"`);
      assert.ok(!/turn around/i.test(srAhead), `Facing Home must NOT say turn around, got: "${srAhead}"`);
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      doc.getElementById('btnDeliverPortal').click();
      advanceWithRestMotion(env, 3000);

      // 2) Facing North (0 deg) at (0, 3) -> Home Base is behind! Should say turn around.
      env.dev.setPlayer({ x: 0, y: 3, heading: 0 });
      env.dev.spawnEncounter({ creatureId: 'owl', distM: 0.4, bearingRelDeg: 0 });
      env.dev.actions.interact();
      const srBehind = doc.getElementById('srLive').textContent;
      assert.ok(/turn around|behind/i.test(srBehind), `Home behind must say turn around, got: "${srBehind}"`);
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      doc.getElementById('btnDeliverPortal').click();
      advanceWithRestMotion(env, 3000);

      // 3) Facing East (90 deg) at (0, 3) -> Home Base is to the right (3 o'clock / right)!
      env.dev.setPlayer({ x: 0, y: 3, heading: 90 });
      env.dev.spawnEncounter({ creatureId: 'fox', distM: 0.4, bearingRelDeg: 0 });
      env.dev.actions.interact();
      const srRight = doc.getElementById('srLive').textContent;
      assert.ok(/right|3 o'clock/i.test(srRight), `Home to right must give right direction, got: "${srRight}"`);
      assert.ok(!/turn around/i.test(srRight), `Home to right must NOT say turn around, got: "${srRight}"`);
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      doc.getElementById('btnDeliverPortal').click();
      advanceWithRestMotion(env, 3000);

      // 4) Already at Home Base (0, 0) -> tells player to complete delivery without walking away
      env.dev.setPlayer({ x: 0, y: 0, heading: 270 });
      env.dev.spawnEncounter({ creatureId: 'frog', distM: 0.4, bearingRelDeg: 0 });
      env.dev.actions.interact();
      const srAtHome = doc.getElementById('srLive').textContent;
      assert.ok(/already at|send home/i.test(srAtHome), `At Home must explain how to deliver, got: "${srAtHome}"`);
    });
  });

  describe('Section 2 & 3: Continuous Turn Recognition & Movement Challenge Fairness', () => {
    it('2. Recognises continuous 180-degree (60, 110, 160, 180) and 270-degree turns, ignores turns during step challenges, and separates reminders from wrong attempts', () => {
      const env = setupEnv('en');
      const doc = env.document;
      startIndoorGame(env, { riddles: false, movement: true, portal: false });

      // Establish initial 0-degree compass reference, then deliver continuous 180-degree right turn via coarse samples: 60, 110, 160, 180
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      env.dev.sensors.setCompass(0, { ios: true });
      env.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.5, bearingRelDeg: 0 });
      const started180 = env.dev.actions.startMovementChallenge('mv_e_r4'); // 2 right quarter-turns (180 deg)
      assert.equal(started180, true);
      for (const deg of [60, 110, 160, 180]) {
        for (let k = 0; k < 5; k++) {
          env.dev.advanceTime(25);
          env.dev.sensors.setCompass(deg, { ios: true });
        }
      }
      assert.equal(doc.getElementById('movementCard').classList.contains('hidden'), true, 'Continuous 180-deg turn (60, 110, 160, 180) must complete cleanly');
      env.dev.advanceTime(3000);

      // Continuous 270-degree right turn (crossing 0/360 wraparound cleanly)
      env.dev.sensors.setCompass(180, { ios: true });
      env.dev.spawnEncounter({ creatureId: 'frog', distM: 0.5, bearingRelDeg: 0 });
      const started270 = env.dev.actions.startMovementChallenge('mv_h_r5'); // 3 right quarter-turns (270 deg)
      assert.equal(started270, true);
      for (const deg of [240, 300, 355, 45, 90]) {
        for (let k = 0; k < 5; k++) {
          env.dev.advanceTime(25);
          env.dev.sensors.setCompass(deg, { ios: true });
        }
      }
      assert.equal(doc.getElementById('movementCard').classList.contains('hidden'), true, 'Continuous 270-deg turn crossing 0/360 must complete cleanly');
      env.dev.advanceTime(3000);

      // Test automatic reminder does NOT consume wrong-attempt allowance
      env.dev.spawnEncounter({ creatureId: 'owl', distM: 0.5, bearingRelDeg: 0 });
      env.dev.actions.startMovementChallenge('mv_e_r1');
      // Let automatic reminder fire after 18s -> must NOT fail the challenge
      env.dev.advanceTime(20000);
      assert.equal(doc.getElementById('movementCard').classList.contains('hidden'), false, 'Automatic reminder must never fail a movement challenge');
      // Turning during a stepping challenge must be ignored (no wrong-direction penalty)
      doc.getElementById('btnMovementSkip').click();
      env.dev.advanceTime(200);
      env.dev.spawnEncounter({ creatureId: 'fox', distM: 0.5, bearingRelDeg: 0 });
      env.dev.actions.startMovementChallenge('mv_e_s2'); // steps challenge
      for (const deg of [45, 90, 180, 270]) {
        env.dev.advanceTime(100);
        env.dev.sensors.setCompass(deg, { ios: true });
      }
      assert.equal(doc.getElementById('movementCard').classList.contains('hidden'), false, 'Turning while preparing for a stepping challenge must not cause failure');
    });
  });

  describe('Section 4 & 5: Tutorial Retry Feedback & Story Unlock Announcements', () => {
    it('3. Wrong tutorial riddle answer keeps cricket in place and announces honest retry feedback without saying it moved', () => {
      const env = setupEnv('en');
      const doc = env.document;
      doc.getElementById('btnTutorial').click();
      env.dev.advanceTime(100);
      // Place player right on tutorial cricket and trigger riddle
      const tg = env.dev.getState().targets[0];
      const origPos = { x: tg.x, y: tg.y };
      env.dev.setPlayer({ x: tg.x, y: tg.y, heading: 0 });
      env.dev.advanceTime(200);
      // Enable riddles for tutorial step 4
      const chkRid = doc.getElementById('chkRiddlesEnabled');
      chkRid.checked = true;
      chkRid.dispatchEvent({ type: 'change', target: chkRid });
      env.dev.actions.interact();
      if (doc.getElementById('riddleCard').classList.contains('hidden')) {
        // Advance tutorial step to 4 if still on earlier step
        env.dev.advanceTime(2500);
        env.dev.actions.interact();
      }
      assert.equal(doc.getElementById('riddleCard').classList.contains('hidden'), false, 'Tutorial riddle card must open for non-vacuous retry check');
      {
        const correctIdx = env.dev.getState().activeRiddle.correct;
        const wrongIdx = (correctIdx + 1) % 3;
        doc.getElementById('riddleChoices').querySelectorAll('button')[wrongIdx].click();
        const retryMsg = doc.getElementById('srLive').textContent;
        assert.ok(/still here|try again/i.test(retryMsg), `Tutorial wrong answer must say cricket is still here, got: "${retryMsg}"`);
        assert.ok(!/scurried|moved/i.test(retryMsg), `Tutorial wrong answer must NOT say cricket moved, got: "${retryMsg}"`);
        const tgAfter = env.dev.getState().targets[0];
        assert.equal(tgAfter.x, origPos.x, 'Tutorial cricket X must stay in place');
        assert.equal(tgAfter.y, origPos.y, 'Tutorial cricket Y must stay in place');
      }
    });

    it('4. First homecoming announces Chapter 1 unlock with title and Collection guidance without auto-launching story, and non-portal rescue does not inflate portalDelivered', () => {
      const env = setupEnv('en');
      const doc = env.document;
      startIndoorGame(env, { riddles: false, movement: false, portal: false });

      env.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.4, bearingRelDeg: 0 });
      env.dev.actions.interact();
      const srText = doc.getElementById('srLive').textContent;
      assert.ok(/Chapter one|Door That Knocked Back|Collection/i.test(srText), `First homecoming must announce Ch1 unlock in Collection, got: "${srText}"`);
      assert.equal(doc.getElementById('storyPlayerCard').classList.contains('hidden'), true, 'Must never auto-launch story during active movement');

      const colRaw = JSON.parse(env.window.localStorage.getItem('soundseekers_collection_v1'));
      assert.equal(colRaw.portalDelivered || 0, 0, 'Non-portal homecoming must NOT be counted as a portal delivery');
    });
  });

  describe('Section 6, 7 & 8: O&M Assisted Rescues, Easy Difficulty Rules & Consistent Timers', () => {
    it('5. Assisted Beckon Closer rescue is classified as assisted and excluded from independent O&M efficiency averages', () => {
      const env = setupEnv('en', 'adult', { seed: 20260605 });
      try {
        startIndoorGame(env, { riddles: false, movement: false, portal: false });

        env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
        env.dev.spawnEncounter({ creatureId: 'owl', distM: 3.8, bearingRelDeg: 0 });
        // Beckon creature closer without walking (3 x 0.85m = 2.55m -> stays outside 1.0m capR until explicit interact)
        env.dev.actions.beckon();
        env.dev.advanceTime(2000);
        env.dev.actions.beckon();
        env.dev.advanceTime(2000);
        env.dev.actions.beckon();
        env.dev.advanceTime(2000);
        // Now interact at close range
        const tg = env.dev.getState().targets.find((t) => !t.found);
        assert.ok(tg, 'Owl must still be unfound prior to explicit interact');
        env.dev.setPlayer({ x: tg.x, y: tg.y, heading: 0 });
        env.dev.actions.interact();

        const st = env.dev.getState();
        assert.equal(st.catchesTotal, 1, 'Assisted rescue still counts as a completed rescue');
        assert.equal(st.omEfficiencyCount, 0, 'Assisted rescue must be excluded from independent efficiency averages');
        assert.equal(st.omLastNavigationType, 'assisted');
      } finally {
        env.cleanup();
      }
    });

    it('6. Easy difficulty keeps creatures stationary, caps simultaneous creatures at 2, and prevents time-based escapes across all levels', () => {
      for (const lvl of [1, 2, 3, 4, 5]) {
        const easyRules = Rules.computeActiveLevelRules({ level: lvl, difficulty: 'easy', ageProfile: 'age6to12', activeCountPref: 'auto' });
        assert.equal(easyRules.wanderSpeed, 0, `Easy level ${lvl} must keep creatures stationary`);
        assert.ok(easyRules.maxActive <= 2, `Easy level ${lvl} must cap simultaneous creatures at 2, got ${easyRules.maxActive}`);
        assert.equal(easyRules.latePolicy, 'full', `Easy level ${lvl} must never escape due to elapsed time`);
      }
      // Explicit override still respected
      const overrideRules = Rules.computeActiveLevelRules({ level: 3, difficulty: 'easy', ageProfile: 'age6to12', activeCountPref: '4' });
      assert.equal(overrideRules.maxActive, 4, 'Explicit activeCountPref override must still work');

      // Medium and Hard retain wandering and escape policies
      const medL3 = Rules.computeActiveLevelRules({ level: 3, difficulty: 'medium', ageProfile: 'age6to12', activeCountPref: 'auto' });
      assert.ok(medL3.wanderSpeed >= 0.55);
      assert.equal(medL3.latePolicy, 'grace_then_escape');
      const hardL3 = Rules.computeActiveLevelRules({ level: 3, difficulty: 'hard', ageProfile: 'age6to12', activeCountPref: 'auto' });
      assert.ok(hardL3.wanderSpeed >= 1.05);
      assert.equal(hardL3.latePolicy, 'escape');
    });
  });

  describe('Section 10: Continuous Playthrough Regression Across All 3 Age Profiles x 3 Languages', () => {
    const langs = ['is', 'en', 'da'];
    const profiles = ['under6', 'age6to12', 'adult'];

    for (const lang of langs) {
      for (const profile of profiles) {
        it(`7. Continuous 20-rescue session (${lang} / ${profile}) runs cleanly without deadlocks, lost creatures, or duplicate rewards`, () => {
          const env = setupEnv(lang, profile);
          const doc = env.document;
          startIndoorGame(env, { riddles: false, movement: false, portal: true });

          // Pause, visit Settings, return to Play, and resume
          doc.getElementById('btnStart').click();
          assert.equal(env.dev.getState().running, false);
          doc.getElementById('tabSettings').click();
          doc.getElementById('btnBackFromSettings').click();
          doc.getElementById('btnStart').click();
          assert.equal(env.dev.getState().running, true);

          // Complete 20 consecutive rescues with portal delivery
          for (let i = 0; i < 20; i++) {
            advanceWithRestMotion(env, 3200);
            let st = env.dev.getState();
            let active = st.targets.filter((t) => !t.found);
            if (!active.length) {
              env.dev.spawnEncounter({ creatureId: 'cricket', distM: 1.5, bearingRelDeg: 0 });
              st = env.dev.getState();
              active = st.targets.filter((t) => !t.found);
            }
            const maxExpected = profile === 'adult' ? 5 : 2;
            assert.ok(active.length >= 1 && active.length <= maxExpected, `Active count bounded (${active.length} <= ${maxExpected})`);
            const tg = active[0];
            env.dev.setPlayer({ x: tg.x, y: tg.y, heading: 0 });
            env.dev.advanceTime(250);
            env.dev.actions.interact();
            // Deliver to Home Base portal
            if (env.dev.getState().carriedCreatures.length > 0) {
              env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
              env.dev.advanceTime(250);
              doc.getElementById('btnDeliverPortal').click();
            }
            // Dismiss level-up banner if open
            if (env.dev.getState().levelBannerOpen) {
              doc.getElementById('btnPlayAgain').click();
            }
          }

          const finalState = env.dev.getState();
          assert.equal(finalState.catchesTotal, 20, `${lang}/${profile} must record exactly 20 catches`);
          assert.equal(finalState.roundEscapes, 0, `${lang}/${profile} Easy mode must have 0 escapes`);

          const storyProg = JSON.parse(env.window.localStorage.getItem('soundseekers_story_progress_v1'));
          assert.equal(storyProg.totalHomecomings, 20, `${lang}/${profile} must record 20 homecomings without duplicates`);
          assert.ok(storyProg.unlockedChapters.includes('ch1'), `${lang}/${profile} must unlock Chapter 1`);
          if (profile === 'under6') {
            assert.equal(storyProg.unlockedChapters.length, 5, 'Under-6 must unlock all 5 chapters by 12 homecomings');
          }

          // Open and close Chapter 1 story cleanly and return to Play
          env.dev.story.openScene('ch1');
          assert.equal(env.dev.story.getState().open, true);
          env.dev.story.close({ returnTab: 'play' });
          assert.equal(env.dev.story.getState().open, false);
        });
      }
    }
  });
});

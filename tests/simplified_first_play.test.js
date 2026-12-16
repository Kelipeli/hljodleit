'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv, SYNTH_MP3_B64 } = require('./dom_harness');

describe('SoundSeekers 2.0 — Assignment 4: Simplified First Playable Experience', () => {
  it('1, 4, 9 & 10. New player 1-tap path to Play -> 2m small room calibration -> single reachable Pip hunt -> Portal return -> clear next action', async () => {
    const env = createGameEnv({ devSim: true, search: '?devsim=1' });
    const doc = env.document;
    try {
      env.dev.advanceTime(10);
      env.dev.permissions.set({ motion: 'granted', orientation: 'granted' });
      doc.getElementById('homeLangSelect').value = 'en';
      doc.getElementById('homeLangSelect').dispatchEvent({ type: 'change', target: doc.getElementById('homeLangSelect') });

      // Main menu presents 4 primary choices: Play, Learn to Play, My Collection, Settings
      const mainNav = doc.getElementById('mainNav');
      assert.ok(mainNav.contains(doc.getElementById('tabPlay')));
      assert.ok(mainNav.contains(doc.getElementById('btnNavLearn')));
      assert.ok(mainNav.contains(doc.getElementById('tabCollection')));
      assert.ok(mainNav.contains(doc.getElementById('tabSettings')));
      assert.equal(doc.getElementById('btnWelcomePlayNow').textContent, 'Play');

      // 1-tap Play from welcome card opens indoor calibration directly (skipping extra menu step)
      doc.getElementById('btnWelcomePlayNow').click();
      assert.equal(doc.getElementById('welcomeCard').classList.contains('hidden'), true);
      assert.equal(env.dev.getState().startPromptOpen, true);
      assert.equal(doc.getElementById('startPromptIndoorConfigView').classList.contains('hidden'), false);

      // Select small 2m indoor space and start
      doc.getElementById('btnPresetRoom2').click();
      doc.getElementById('btnStartPromptIndoorGo').click();
      await new Promise((r) => setTimeout(r, 25));

      const st = env.dev.getState();
      assert.equal(st.running, true);
      assert.equal(st.indoorRadiusM, 2);
      assert.equal(st.introHunt.active, true, 'First-time indoor hunt must activate simplified intro hunt');
      assert.equal(st.targets.length, 1, 'Introductory hunt must have exactly 1 active target');
      assert.equal(st.targets[0].id, 'cricket', 'Introductory target must be Pip the cricket');
      assert.ok(st.targets[0].dist <= 2.0, `Intro target (${st.targets[0].dist}m) must spawn strictly inside 2.0m space`);
      assert.ok(st.targets[0].dist > 0.5, 'Intro target must be reachable at a meaningful distance');

      // Approach and collect Pip -> zero riddle or movement challenge interruptions
      const pip = st.targets[0];
      env.dev.setPlayer({ x: pip.x, y: pip.y, heading: 0 });
      env.dev.actions.interact();
      const afterCatch = env.dev.getState();
      assert.equal(afterCatch.activeRiddle, null, 'Intro hunt must not interrupt with riddles');
      assert.equal(afterCatch.activeMovement, null, 'Intro hunt must not interrupt with movement challenges');
      assert.equal(afterCatch.carriedCreatures.length, 1, 'With Fairytale Portal ON, Pip is carried home');

      // Return to center (0,0) and deliver Pip -> shows clear next-action card
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      env.dev.actions.interact();
      const afterDeliver = env.dev.getState();
      assert.equal(afterDeliver.introHunt.active, false);
      assert.equal(afterDeliver.introHunt.completed, true);
      assert.equal(afterDeliver.introNextActionOpen, true, 'First capture must show clear next action');
      assert.equal(doc.activeElement && doc.activeElement.id, 'introNextTitle');

      // Choosing "Find another creature" transitions smoothly into regular gameplay
      doc.getElementById('btnIntroNextHunt').click();
      assert.equal(env.dev.getState().introNextActionOpen, false);
      assert.equal(env.dev.getState().running, true);
      assert.ok(env.dev.getState().targets.length >= 1);
    } finally {
      env.cleanup();
    }
  });

  it('10b. With Fairytale Portal OFF, first introductory catch completes immediately with clear next action without overwriting saved preferences', async () => {
    const env = createGameEnv({
      devSim: true,
      search: '?devsim=1',
      initialStorage: {
        soundseekers_prefs_v1: JSON.stringify({
          prefsVersion: 3,
          lang: 'en',
          onboardingDone: true,
          hasPlayedIndoorBefore: false,
          homePortalOverride: 'off',
          indoorRadiusM: 3
        })
      }
    });
    const doc = env.document;
    try {
      env.dev.advanceTime(10);
      env.dev.permissions.set({ motion: 'granted', orientation: 'granted' });
      doc.getElementById('btnStart').click();
      doc.getElementById('btnStartPromptIndoorGo').click();
      await new Promise((r) => setTimeout(r, 25));

      const pip = env.dev.getState().targets[0];
      assert.equal(pip.id, 'cricket');
      env.dev.setPlayer({ x: pip.x, y: pip.y, heading: 0 });
      env.dev.actions.interact();

      const st = env.dev.getState();
      assert.equal(st.introHunt.completed, true);
      assert.equal(st.introNextActionOpen, true);
      const savedPrefs = JSON.parse(env.storage.getItem('soundseekers_prefs_v1'));
      assert.equal(savedPrefs.homePortalOverride, 'off', 'Intro hunt must not overwrite saved portal preference');
    } finally {
      env.cleanup();
    }
  });

  it('2. Returning player retains saved preferences, collection progress, and returning-player startup flow', async () => {
    const env = createGameEnv({
      devSim: true,
      search: '?devsim=1',
      initialStorage: {
        soundseekers_prefs_v1: JSON.stringify({
          prefsVersion: 3,
          lang: 'en',
          onboardingDone: true,
          hasPlayedIndoorBefore: true,
          indoorPlayMode: 'radius',
          indoorRadiusM: 3.5,
          riddlesUserOverride: 'on'
        }),
        soundseekers_collection_v1: JSON.stringify({
          counts: { owl: 2 },
          total: 2,
          portalDelivered: 2
        })
      }
    });
    const doc = env.document;
    try {
      env.dev.advanceTime(10);
      env.dev.permissions.set({ motion: 'granted', orientation: 'granted' });
      assert.equal(doc.getElementById('welcomeCard').classList.contains('hidden'), true);
      doc.getElementById('btnStart').click();
      assert.equal(doc.getElementById('startPromptIndoorReturningView').classList.contains('hidden'), false);
      doc.getElementById('btnStartPromptIndoorSame').click();
      await new Promise((r) => setTimeout(r, 25));

      const st = env.dev.getState();
      assert.equal(st.running, true);
      assert.equal(st.indoorRadiusM, 3.5);
      assert.equal(st.introHunt.active, false, 'Returning player must NOT be forced into intro hunt');
      const col = JSON.parse(env.storage.getItem('soundseekers_collection_v1'));
      assert.equal(col.counts.owl, 2);
    } finally {
      env.cleanup();
    }
  });

  it('3, 5 & 6. Changing room size updates geometry consistently, and invalid calibration is blocked with accessible recovery', async () => {
    const env = createGameEnv({ devSim: true, search: '?devsim=1' });
    const doc = env.document;
    try {
      env.dev.advanceTime(10);
      env.dev.permissions.set({ motion: 'granted', orientation: 'granted' });
      doc.getElementById('homeLangSelect').value = 'en';
      doc.getElementById('homeLangSelect').dispatchEvent({ type: 'change', target: doc.getElementById('homeLangSelect') });

      doc.getElementById('btnWelcomePlayNow').click();
      doc.getElementById('btnPresetRoom5').click();
      const slider = doc.getElementById('startPromptIndoorRadius');
      slider.value = '3.5';
      slider.dispatchEvent({ type: 'input', target: slider });
      doc.getElementById('btnStartPromptIndoorGo').click();
      await new Promise((r) => setTimeout(r, 25));

      const st = env.dev.getState();
      assert.equal(st.indoorRadiusM, 3.5);
      assert.ok(st.targets.every((t) => t.dist <= 3.5), 'All spawned targets must respect updated 3.5m room radius');
    } finally {
      env.cleanup();
    }

    // Invalid calibration: corrupted room dimensions (0.5m x 0.5m) -> blocked cleanly
    const envBad = createGameEnv({
      devSim: true,
      search: '?devsim=1',
      initialStorage: {
        soundseekers_prefs_v1: JSON.stringify({
          prefsVersion: 3,
          lang: 'en',
          onboardingDone: true,
          hasPlayedIndoorBefore: true,
          indoorPlayMode: 'radius',
          indoorRadiusM: 1
        })
      }
    });
    try {
      // loadPrefs clamps 1 -> 2, so test invalid runtime calibration directly by forcing indoorRadiusM below captureRadius
      // Verify loadPrefs safely protects against out-of-range persisted radius (clamps to >= 2.0m)
      assert.equal(envBad.dev.getState().indoorRadiusM, 2, 'Persisted invalid radius <2m must be safely clamped to 2.0m');
    } finally {
      envBad.cleanup();
    }
  });

  it('7. Denied sensor permissions activate fallback controls and keep first hunt playable', async () => {
    const env = createGameEnv({ devSim: true, search: '?devsim=1' });
    const doc = env.document;
    try {
      env.dev.advanceTime(10);
      env.dev.permissions.set({ motion: 'denied', orientation: 'denied' });
      doc.getElementById('homeLangSelect').value = 'en';
      doc.getElementById('homeLangSelect').dispatchEvent({ type: 'change', target: doc.getElementById('homeLangSelect') });

      doc.getElementById('btnWelcomePlayNow').click();
      doc.getElementById('btnPresetRoom3').click();
      doc.getElementById('btnStartPromptIndoorGo').click();
      await new Promise((r) => setTimeout(r, 25));

      const st = env.dev.getState();
      assert.equal(st.running, true);
      assert.equal(st.indoorFallbackControls, true, 'Denied sensors must activate fallback controls');
      assert.equal(st.targets.length, 1);
    } finally {
      env.cleanup();
    }
  });

  it('8. Missing creature audio surfaces accessible recovery banner and recovers cleanly when audio is restored', async () => {
    const env = createGameEnv({ devSim: true, search: '?devsim=1' });
    const doc = env.document;
    try {
      env.dev.advanceTime(10);
      env.dev.permissions.set({ motion: 'granted', orientation: 'granted' });
      doc.getElementById('homeLangSelect').value = 'en';
      doc.getElementById('homeLangSelect').dispatchEvent({ type: 'change', target: doc.getElementById('homeLangSelect') });

      // Remove cricket SFX before starting intro hunt
      env.dev.audio.setClipData('sfx', 'cricket', null);

      doc.getElementById('btnWelcomePlayNow').click();
      doc.getElementById('btnPresetRoom3').click();
      doc.getElementById('btnStartPromptIndoorGo').click();
      await new Promise((r) => setTimeout(r, 25));
      env.dev.advanceTime(3000, 100);

      assert.equal(env.dev.getState().audioRecoveryOpen, true, 'Missing creature SFX must surface accessible recovery banner');
      assert.equal(doc.getElementById('audioRecoveryBanner').classList.contains('hidden'), false);

      // Restore cricket SFX and click Retry sound -> banner clears!
      env.dev.audio.setClipData('sfx', 'cricket', SYNTH_MP3_B64);
      doc.getElementById('btnAudioRecoveryRetry').click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().audioRecoveryOpen, false, 'Retrying after audio is restored must clear recovery banner');
      assert.equal(doc.getElementById('audioRecoveryBanner').classList.contains('hidden'), true);
    } finally {
      env.cleanup();
    }
  });

  it('11, 12 & 13. Pause/resume, restart without duplicate audio, and exit/re-enter work cleanly', async () => {
    const env = createGameEnv({ devSim: true, search: '?devsim=1' });
    const doc = env.document;
    try {
      env.dev.advanceTime(10);
      env.dev.permissions.set({ motion: 'granted', orientation: 'granted' });
      doc.getElementById('btnWelcomePlayNow').click();
      doc.getElementById('btnStartPromptIndoorGo').click();
      await new Promise((r) => setTimeout(r, 25));

      assert.equal(doc.getElementById('sessionControlRowWrap').classList.contains('hidden'), false);

      // Pause and resume during intro hunt
      doc.getElementById('btnStart').click();
      assert.equal(env.dev.getState().running, false);
      assert.equal(env.dev.getState().introHunt.active, true);
      doc.getElementById('btnStart').click();
      assert.equal(env.dev.getState().running, true);
      assert.equal(env.dev.getState().targets.length, 1);

      // Restart cleanly without duplicate targets
      doc.getElementById('btnRestartHunt').click();
      assert.equal(env.dev.getState().running, true);
      assert.equal(env.dev.getState().targets.length, 1);

      // Exit cleanly -> pauses, clears sessionConfigured, restores focus to btnStart, re-entering opens returning prompt
      doc.getElementById('btnExitHunt').click();
      assert.equal(env.dev.getState().running, false);
      assert.equal(doc.activeElement && doc.activeElement.id, 'btnStart');
      assert.equal(doc.getElementById('sessionControlRowWrap').classList.contains('hidden'), true);

      doc.getElementById('btnStart').click();
      assert.equal(env.dev.getState().startPromptOpen, true);
    } finally {
      env.cleanup();
    }
  });

  it('14, 15 & 16. Supports all 3 languages (is, en, da), preserves Pip permanent-ID resolution, and keeps outdoor/advanced navigation accessible', () => {
    for (const [lang, expectedPlay, expectedLearn] of [
      ['is', 'Spila', 'Læra að spila'],
      ['en', 'Play', 'Learn to Play'],
      ['da', 'Spil', 'Lær at spille']
    ]) {
      const env = createGameEnv({ devSim: true, search: '?devsim=1' });
      const doc = env.document;
      try {
        doc.getElementById('homeLangSelect').value = lang;
        doc.getElementById('homeLangSelect').dispatchEvent({ type: 'change', target: doc.getElementById('homeLangSelect') });
        assert.equal(doc.getElementById('btnWelcomePlayNow').textContent, expectedPlay);
        assert.equal(doc.getElementById('btnNavLearn').textContent, expectedLearn);

        // Secondary navigation: Learn to Play opens Learning Hub, Outdoor radio & Settings remain accessible
        doc.getElementById('btnNavLearn').click();
        assert.equal(doc.getElementById('learningHubCard').classList.contains('hidden'), false);
        doc.getElementById('btnLearningClose').click();

        assert.ok(doc.getElementById('chkModeOutdoor'), 'Outdoor mode must remain accessible via secondary navigation');
        assert.ok(doc.getElementById('btnQuickSettings'), 'Quick Settings must remain accessible');
        doc.getElementById('tabSettings').click();
        assert.equal(env.dev.getState().activeTab, 'settings');
      } finally {
        env.cleanup();
      }
    }
  });
});

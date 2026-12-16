'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness');

async function startIntroCircle(env, opts = {}) {
  const doc = env.document;
  if (opts.lang) {
    const langSel = doc.getElementById('langSelect');
    langSel.value = opts.lang;
    langSel.dispatchEvent({ type: 'change', target: langSel });
  }
  if (typeof opts.portal === 'boolean') {
    const chk = doc.getElementById('chkHomePortal');
    if (chk.checked !== opts.portal) chk.click();
  }
  doc.getElementById('btnWelcomePlayNow').click();
  doc.getElementById(opts.presetId || 'btnPresetRoom3').click();
  doc.getElementById('btnStartPromptIndoorGo').click();
  await new Promise((r) => setTimeout(r, 25));
}

async function startIntroMappedRoom(env, opts = {}) {
  const doc = env.document;
  if (opts.lang) {
    const langSel = doc.getElementById('langSelect');
    langSel.value = opts.lang;
    langSel.dispatchEvent({ type: 'change', target: langSel });
  }
  if (typeof opts.portal === 'boolean') {
    const chk = doc.getElementById('chkHomePortal');
    if (chk.checked !== opts.portal) chk.click();
  }
  doc.getElementById('btnWelcomePlayNow').click();
  doc.getElementById('btnStartPromptMapRoom').click();
  await new Promise((r) => setTimeout(r, 20));
  env.dev.sensors.setGyro(0);
  env.dev.sensors.walkIndoorSteps(8); // ~4.16m
  doc.getElementById('btnRoomCorner2').click();
  env.dev.sensors.setGyro(90);
  env.dev.sensors.walkIndoorSteps(7); // ~3.64m
  doc.getElementById('btnRoomFinish').click();
  await new Promise((r) => setTimeout(r, 20));
  doc.getElementById('btnStartPromptIndoorSame').click();
  await new Promise((r) => setTimeout(r, 25));
}

describe('SoundSeekers 2.0 — Assignment 4.2: Final First-Play Corrections', () => {
  it('1. Returning from My Collection after introductory completion resumes into a valid hunt (circle & mapped room, Portal ON & OFF)', async () => {
    for (const roomType of ['circle', 'room']) {
      for (const portalOn of [true, false]) {
        const env = createGameEnv({ devSim: true });
        try {
          const doc = env.document;
          if (roomType === 'circle') {
            await startIntroCircle(env, { lang: 'en', portal: portalOn });
          } else {
            await startIntroMappedRoom(env, { lang: 'en', portal: portalOn });
          }
          env.dev.advanceTime(500, 100);
          const pip = env.dev.getState().targets[0];
          assert.equal(pip.id, 'cricket');
          env.dev.setPlayer({ x: pip.x, y: pip.y, heading: 0 });
          doc.getElementById('btnInteract').click();
          if (portalOn) {
            env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
            env.dev.advanceTime(500, 100);
          }
          assert.equal(env.dev.getState().introNextActionOpen, true);

          // Select My Collection from completion card -> must NOT automatically start a new hunt
          doc.getElementById('btnIntroOpenCollection').click();
          assert.equal(doc.getElementById('panelCollection').hidden, false);
          assert.equal(env.dev.getState().running, false);
          assert.equal(env.dev.getState().targets.filter((tg) => !tg.found).length, 0);

          // Return to Play and resume gameplay
          env.dev.actions.switchTab('play');
          doc.getElementById('btnStart').click();
          assert.equal(env.dev.getState().running, true);

          // Advance 60 simulated seconds -> MUST have an active unfound target (never stuck with only found cricket)
          env.dev.advanceTime(60000, 1000);
          const st = env.dev.getState();
          const activeTargets = st.targets.filter((tg) => !tg.found);
          assert.ok(activeTargets.length >= 1, `Returning from Collection (${roomType}, portal=${portalOn}) left an empty running hunt`);
          assert.equal(st.catchesTotal, 1, 'Returning from Collection must preserve previous catch count without duplicate rewards');
          const uids = activeTargets.map((tg) => tg.uid);
          assert.equal(new Set(uids).size, uids.length, 'Must not create duplicate targets');
        } finally {
          env.cleanup();
        }
      }
    }
  });

  it('2. Closes the audio interruption capture window: blocks immediate capture with missing audio, blocks capture 50ms after AudioContext interruption, and recovers cleanly', async () => {
    // 2a. Remove cricket recording and attempt capture IMMEDIATELY after startup (before recovery banner appears)
    const envMissing = createGameEnv({ devSim: true });
    try {
      const doc = envMissing.document;
      envMissing.dev.audio.setClipData('sfx', 'cricket', null);
      await startIntroCircle(envMissing, { lang: 'en', portal: false });
      const pip = envMissing.dev.getState().targets[0];
      assert.equal(pip.id, 'cricket');
      // Immediately move on top of Pip and click Interact BEFORE any scheduled creature call tick
      envMissing.dev.setPlayer({ x: pip.x, y: pip.y, heading: 0 });
      doc.getElementById('btnInteract').click();
      assert.equal(envMissing.dev.getState().catchesTotal, 0, 'Immediate capture with missing cricket audio must be blocked');
      assert.equal(envMissing.dev.getState().audioRecoveryOpen, true, 'Missing cricket audio on capture attempt must surface recovery');
    } finally {
      envMissing.cleanup();
    }

    // 2b. Interrupt AudioContext and attempt capture 50ms later while still interrupted (plus repeated interruption + recovery)
    const envInt = createGameEnv({ devSim: true });
    try {
      const doc = envInt.document;
      await startIntroCircle(envInt, { lang: 'en', portal: true });
      envInt.dev.advanceTime(500, 100);
      const pip = envInt.dev.getState().targets[0];

      // Interrupt AudioContext and attempt capture 50ms later
      envInt.dev.lifecycle.interruptAudio();
      envInt.dev.advanceTime(50, 50);
      envInt.dev.setPlayer({ x: pip.x, y: pip.y, heading: 0 });
      doc.getElementById('btnInteract').click();
      assert.equal(envInt.dev.getState().catchesTotal, 0, 'Capture 50ms after AudioContext interruption must be blocked');
      assert.equal(envInt.dev.getState().carriedCreatures.length, 0, 'Must not carry creature while AudioContext is interrupted');

      // Recover via foreground resume + Retry -> capture succeeds
      envInt.dev.lifecycle.setHidden(true);
      envInt.dev.lifecycle.setHidden(false);
      await new Promise((r) => setTimeout(r, 20));
      if (envInt.dev.getState().audioRecoveryOpen) {
        doc.getElementById('btnAudioRecoveryRetry').click();
        await new Promise((r) => setTimeout(r, 20));
      }
      envInt.dev.advanceTime(400, 100);
      doc.getElementById('btnInteract').click();
      assert.equal(envInt.dev.getState().catchesTotal, 1, 'Capture must succeed after AudioContext recovers');
      assert.equal(envInt.dev.getState().carriedCreatures.length, 1);

      // Second interruption during portal return must block delivery until recovered
      const ctx = envInt.audioContexts[envInt.audioContexts.length - 1];
      const origResume = ctx.resume.bind(ctx);
      ctx.resume = async () => { /* simulate persistent audio interruption */ };
      envInt.dev.lifecycle.interruptAudio();
      envInt.dev.advanceTime(50, 50);
      envInt.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      doc.getElementById('btnInteract').click();
      assert.equal(envInt.dev.getState().carriedCreatures.length, 1, 'Portal delivery must be blocked while AudioContext is interrupted');
      assert.equal(envInt.dev.getState().audioRecoveryOpen, true, 'Interrupted portal delivery must open audio recovery');

      // Repeated unsuccessful retries while AudioContext remains interrupted must keep recovery open with Retry/Restart/Exit
      doc.getElementById('btnAudioRecoveryRetry').click();
      await new Promise((r) => setTimeout(r, 20));
      doc.getElementById('btnAudioRecoveryRetry').click();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(envInt.dev.getState().audioRecoveryOpen, true, 'Repeated unsuccessful retries during portal return must keep recovery open');
      assert.equal(doc.getElementById('audioRecoveryBanner').classList.contains('hidden'), false);
      assert.ok(doc.getElementById('btnAudioRecoveryRetry') && doc.getElementById('btnAudioRecoveryRestart') && doc.getElementById('btnAudioRecoveryExit'));
      assert.equal(envInt.dev.getState().carriedCreatures.length, 1, 'Failed retry must preserve carried Pip');
      assert.equal(envInt.dev.getState().targets.filter((tg) => !tg.found).length, 0, 'Failed retry must not spawn another creature');

      // Restore AudioContext resume capability and activate Retry -> recovery must close, preserving Pip and delivery objective
      ctx.resume = origResume;
      doc.getElementById('btnAudioRecoveryRetry').click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(envInt.dev.getState().audioRecoveryOpen, false, 'Retry during portal return must clear audio recovery once AudioContext is restored');
      assert.equal(doc.getElementById('audioRecoveryBanner').classList.contains('hidden'), true);
      assert.equal(envInt.dev.getState().carriedCreatures.length, 1, 'Retry during portal return must preserve carried Pip');
      assert.equal(envInt.dev.getState().targets.filter((tg) => !tg.found).length, 0, 'Retry during portal return must not spawn a new creature');

      // Deliver Pip -> verify exactly one completion reward, completion choices appear, and next hunt begins normally
      const scoreBeforeDelivery = envInt.dev.getState().score;
      doc.getElementById('btnInteract').click();
      assert.equal(envInt.dev.getState().carriedCreatures.length, 0, 'Pip must be delivered cleanly after portal audio recovery');
      assert.equal(envInt.dev.getState().introHuntCompleted, true);
      assert.equal(envInt.dev.getState().introNextActionOpen, true, 'Introductory completion choices must appear after delivery');
      assert.equal(envInt.dev.getState().score, scoreBeforeDelivery + 50, 'Exactly one portal delivery reward must be awarded');

      // Verify another hunt can begin normally
      doc.getElementById('btnIntroNextHunt').click();
      assert.equal(envInt.dev.getState().introNextActionOpen, false);
      assert.equal(envInt.dev.getState().running, true);
      assert.ok(envInt.dev.getState().targets.filter((tg) => !tg.found).length >= 1, 'Next hunt must start normally after recovered intro delivery');
    } finally {
      envInt.cleanup();
    }

    // 2c. Background/foreground recovery during Portal return clears audio recovery cleanly and allows delivery
    const envFg = createGameEnv({ devSim: true });
    try {
      const doc = envFg.document;
      await startIntroCircle(envFg, { lang: 'en', portal: true });
      envFg.dev.advanceTime(500, 100);
      const pip = envFg.dev.getState().targets[0];
      envFg.dev.setPlayer({ x: pip.x, y: pip.y, heading: 0 });
      doc.getElementById('btnInteract').click();
      assert.equal(envFg.dev.getState().carriedCreatures.length, 1);

      envFg.dev.lifecycle.interruptAudio();
      envFg.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      doc.getElementById('btnInteract').click();
      assert.equal(envFg.dev.getState().audioRecoveryOpen, true);
      assert.equal(envFg.dev.getState().carriedCreatures.length, 1);

      // Background then foreground -> AudioContext resumes and recovery clears cleanly
      envFg.dev.lifecycle.setHidden(true);
      envFg.dev.lifecycle.setHidden(false);
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(envFg.dev.getState().audioRecoveryOpen, false, 'Background/foreground recovery during portal return must clear audio recovery');
      assert.equal(envFg.dev.getState().carriedCreatures.length, 1);
      doc.getElementById('btnInteract').click();
      assert.equal(envFg.dev.getState().carriedCreatures.length, 0, 'Delivery must succeed after background/foreground recovery');
      assert.equal(envFg.dev.getState().introNextActionOpen, true);
    } finally {
      envFg.cleanup();
    }
  });

  it('3. Preserves incomplete introductory eligibility when exiting before Portal delivery (and across reload), without duplicating unique discoveries', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      await startIntroCircle(env, { lang: 'en', portal: true });
      env.dev.advanceTime(500, 100);
      const pip = env.dev.getState().targets[0];
      env.dev.setPlayer({ x: pip.x, y: pip.y, heading: 0 });
      doc.getElementById('btnInteract').click();
      assert.equal(env.dev.getState().carriedCreatures.length, 1, 'Pip should be carried awaiting Portal delivery');
      assert.equal(env.dev.getState().introHuntCompleted, false, 'Intro hunt must NOT be marked completed before Portal delivery');

      // Exit BEFORE delivering Pip home
      doc.getElementById('btnExitHunt').click();
      assert.equal(env.dev.getState().running, false);

      // Start another indoor hunt -> introductory hunt MUST still be active!
      doc.getElementById('btnStart').click();
      doc.getElementById('btnStartPromptIndoorSame').click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().introHunt.active, true, 'Exiting before Portal delivery must allow re-attempting the introductory hunt');
      assert.equal(env.dev.getState().targets.length, 1);
      assert.equal(env.dev.getState().targets[0].id, 'cricket');

      // Reload saved preferences before completing -> must STILL preserve introductory eligibility and previously recorded discovery
      const savedStorage = Object.fromEntries(env.storage._map.entries());
      const reloaded = createGameEnv({ devSim: true, initialStorage: savedStorage });
      try {
        const rDoc = reloaded.document;
        rDoc.getElementById('btnStart').click();
        rDoc.getElementById('btnStartPromptIndoorSame').click();
        await new Promise((r) => setTimeout(r, 25));
        assert.equal(reloaded.dev.getState().introHunt.active, true, 'Reloading before completing Portal delivery must preserve introductory eligibility');

        // Complete the intro hunt on the re-attempt -> unique discoveries must stay 1 (cricket), introHuntCompleted becomes true
        reloaded.dev.advanceTime(500, 100);
        const rPip = reloaded.dev.getState().targets[0];
        reloaded.dev.setPlayer({ x: rPip.x, y: rPip.y, heading: 0 });
        rDoc.getElementById('btnInteract').click();
        reloaded.dev.setPlayer({ x: 0, y: 0, heading: 0 });
        reloaded.dev.advanceTime(500, 100);
        assert.equal(reloaded.dev.getState().introHuntCompleted, true);
        assert.equal(reloaded.dev.getState().introNextActionOpen, true);
        const col = JSON.parse(reloaded.storage._map.get('soundseekers_collection_v1'));
        assert.equal(Object.keys(col.counts).length, 1, 'Repeated intro attempt must not duplicate unique creature discoveries');
      } finally {
        reloaded.cleanup();
      }
    } finally {
      env.cleanup();
    }
  });

  it('4. Announces accurate restart messages in Icelandic, English, and Danish without falsely claiming the player is in the center', async () => {
    for (const [lang, expectedRegex, forbiddenRegex] of [
      ['is', /leit endurræst/i, /miðju/i],
      ['en', /hunt restarted/i, /center|centre/i],
      ['da', /genstartet/i, /midten/i]
    ]) {
      const env = createGameEnv({ devSim: true });
      try {
        const doc = env.document;
        await startIntroCircle(env, { lang, portal: false });
        env.dev.setPlayer({ x: 0.5, y: 2.2, heading: 90 });
        doc.getElementById('btnRestartHunt').click();
        const spoken = env.dev.audio.inspect().lastSpokenText || '';
        assert.ok(expectedRegex.test(spoken), `Expected accurate restart message in ${lang}, got: "${spoken}"`);
        assert.ok(!forbiddenRegex.test(spoken), `Restart announcement in ${lang} must NOT claim center position, got: "${spoken}"`);
      } finally {
        env.cleanup();
      }
    }
  });
});

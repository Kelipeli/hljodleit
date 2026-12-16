'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness');

async function startFirstPlayWithPreset(env, presetBtnId, opts = {}) {
  const doc = env.document;
  if (opts.lang) {
    const langSel = doc.getElementById('langSelect');
    langSel.value = opts.lang;
    langSel.dispatchEvent({ type: 'change', target: langSel });
  }
  if (typeof opts.catchRadiusM === 'number') {
    const catchSlider = doc.getElementById('indoorCatchSlider');
    catchSlider.value = String(opts.catchRadiusM);
    catchSlider.dispatchEvent({ type: 'input', target: catchSlider });
    catchSlider.dispatchEvent({ type: 'change', target: catchSlider });
  }
  if (typeof opts.portal === 'boolean') {
    const chk = doc.getElementById('chkHomePortal');
    if (chk.checked !== opts.portal) chk.click();
  }
  doc.getElementById('btnWelcomePlayNow').click();
  if (presetBtnId) {
    doc.getElementById(presetBtnId).click();
  }
  doc.getElementById('btnStartPromptIndoorGo').click();
  await new Promise((r) => setTimeout(r, 25));
}

describe('SoundSeekers 2.0 — Assignment 4.1: First-Play Reliability & Calibration Corrections', () => {
  it('1. Guarantees valid introductory creature placement across all presets, capture extremes, and rectangular rooms', async () => {
    // 1a. Exact reviewer reproduction: 2.0m indoor radius + 1.5m capture radius -> creature MUST stay inside 2.0m (and <= 90% margin 1.8m) and > 1.5m
    const env = createGameEnv({ devSim: true });
    try {
      await startFirstPlayWithPreset(env, 'btnPresetRoom2', { lang: 'en', catchRadiusM: 1.5 });
      const st = env.dev.getState();
      assert.equal(st.running, true);
      assert.equal(st.introHunt.active, true);
      assert.equal(st.indoorRadiusM, 2.0, 'Must never silently enlarge calibrated radius');
      assert.equal(st.targets.length, 1);
      const tg = st.targets[0];
      const distFromCenter = Math.hypot(tg.x - st.parkCenter.x, tg.y - st.parkCenter.y);
      assert.ok(distFromCenter <= 1.805, `Intro creature at ${distFromCenter.toFixed(2)}m exceeded 2.0m room safe boundary margin (1.80m)`);
      assert.ok(distFromCenter < 2.0, `Intro creature at ${distFromCenter.toFixed(2)}m escaped 2.0m indoor radius`);
      assert.ok(distFromCenter > 1.5, `Intro creature at ${distFromCenter.toFixed(2)}m should be outside 1.5m immediate capture range`);
    } finally {
      env.cleanup();
    }

    // 1b. All supported room presets (2m, 3m, 5m) x supported capture radius slider extremes (0.8m, 1.0m, 1.5m)
    for (const [presetId, radiusM] of [['btnPresetRoom2', 2], ['btnPresetRoom3', 3], ['btnPresetRoom5', 5]]) {
      for (const capR of [0.8, 1.0, 1.5]) {
        const e2 = createGameEnv({ devSim: true });
        try {
          await startFirstPlayWithPreset(e2, presetId, { lang: 'en', catchRadiusM: capR });
          const st = e2.dev.getState();
          const maxSafe = radiusM * 0.90;
          assert.equal(st.running, true, `Radius ${radiusM}m with capR ${capR}m should start cleanly`);
          assert.equal(st.targets.length, 1);
          const tg = st.targets[0];
          const d = Math.hypot(tg.x - st.parkCenter.x, tg.y - st.parkCenter.y);
          assert.ok(d <= maxSafe + 0.01, `Target at ${d.toFixed(2)}m exceeded safe margin ${maxSafe.toFixed(2)}m for R=${radiusM}, capR=${capR}`);
          assert.ok(d > capR, `Target at ${d.toFixed(2)}m landed inside immediate capture radius ${capR}m for R=${radiusM}`);
        } finally {
          e2.cleanup();
        }
      }
    }

    // 1b-ii. Unplayable rectangular room (1.5x1.5m -> max safe corner 0.95m <= default 1.0m capture radius) must block with accessible recovery
    const eUnplayable = createGameEnv({
      devSim: true,
      initialStorage: {
        soundseekers_prefs_v1: JSON.stringify({
          prefsVersion: 3,
          onboardingDone: true,
          hasPlayedIndoorBefore: false,
          introHuntCompleted: false,
          indoorPlayMode: 'room',
          indoorRadiusM: 5.0,
          indoorCatchRadiusM: 1.0,
          savedIndoorRoom: { name: 'Tiny Closet', widthM: 1.5, lengthM: 1.5 }
        })
      }
    });
    try {
      eUnplayable.document.getElementById('btnStart').click();
      eUnplayable.document.getElementById('btnStartPromptIndoorSame').click();
      await new Promise((r) => setTimeout(r, 25));
      const st = eUnplayable.dev.getState();
      assert.equal(st.running, false, '1.5x1.5m room with 1.0m capture radius must not start an unplayable hunt');
      assert.equal(st.startPromptOpen, true, 'Must keep setup prompt open for accessible recovery');
      assert.equal(st.indoorRoom.widthM, 1.5, 'Must not silently enlarge calibrated room width');
      assert.equal(st.indoorRoom.lengthM, 1.5, 'Must not silently enlarge calibrated room length');
    } finally {
      eUnplayable.cleanup();
    }

    // 1c. Supported rectangular rooms (small 2.5x2.5m, narrow 2.0x5.0m, standard 4.0x6.0m) and too-small 1.5x1.5m with capR=1.2m
    for (const [w, l, capR, expectPlayable] of [
      [2.5, 2.5, 1.0, true],
      [2.0, 5.0, 1.0, true],
      [4.0, 6.0, 1.5, true],
      [1.5, 1.5, 1.2, false]
    ]) {
      const e3 = createGameEnv({
        devSim: true,
        initialStorage: {
          soundseekers_prefs_v1: JSON.stringify({
            prefsVersion: 3,
            onboardingDone: true,
            hasPlayedIndoorBefore: false,
            introHuntCompleted: false,
            indoorPlayMode: 'room',
            indoorRadiusM: 5,
            indoorCatchRadiusM: capR,
            savedIndoorRoom: { name: 'Test Room', widthM: w, lengthM: l }
          })
        }
      });
      try {
        const doc = e3.document;
        doc.getElementById('btnStart').click();
        doc.getElementById('btnStartPromptIndoorSame').click();
        await new Promise((r) => setTimeout(r, 25));
        const st = e3.dev.getState();
        if (!expectPlayable) {
          assert.equal(st.running, false, `Room ${w}x${l}m with capR=${capR}m must block unplayable start`);
          assert.equal(st.startPromptOpen, true, 'Must provide accessible setup recovery');
        } else {
          assert.equal(st.running, true, `Room ${w}x${l}m with capR=${capR}m should start cleanly`);
          assert.equal(st.targets.length, 1);
          const tg = st.targets[0];
          const safeHalfW = (w / 2) * 0.90;
          const safeHalfL = (l / 2) * 0.90;
          assert.ok(Math.abs(tg.x - st.parkCenter.x) <= safeHalfW + 0.01, `Target x=${tg.x.toFixed(2)} exceeded safe halfW=${safeHalfW.toFixed(2)}`);
          assert.ok(Math.abs(tg.y - st.parkCenter.y) <= safeHalfL + 0.01, `Target y=${tg.y.toFixed(2)} exceeded safe halfL=${safeHalfL.toFixed(2)}`);
          const d = Math.hypot(tg.x - st.player.x, tg.y - st.player.y);
          assert.ok(d > capR, `Target at ${d.toFixed(2)}m landed inside immediate capture range ${capR}m for ${w}x${l}m room`);
        }
      } finally {
        e3.cleanup();
      }
    }
  });

  it('2. Suspends hunt progression when required creature audio is unavailable, blocks capture/delivery, and recovers cleanly on retry', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      await startFirstPlayWithPreset(env, 'btnPresetRoom3', { lang: 'en', portal: true });
      assert.equal(env.dev.getState().introHunt.active, true);
      const pip = env.dev.getState().targets[0];
      assert.equal(pip.id, 'cricket');

      // Remove cricket SFX buffer AND embedded base64 so retry fails until restored
      const origB64 = env.dev.audio.getClipData ? env.dev.audio.getClipData('sfx', 'cricket') : null;
      env.dev.audio.setClipData('sfx', 'cricket', null);

      // Advance time to trigger creature call -> audio recovery state must activate
      env.dev.advanceTime(4000, 250);
      assert.equal(env.dev.getState().audioRecoveryOpen, true, 'Missing cricket SFX must activate audio recovery state');
      assert.equal(doc.getElementById('audioRecoveryBanner').classList.contains('hidden'), false);
      assert.ok(doc.getElementById('btnAudioRecoveryRetry'), 'Retry action must exist');
      assert.ok(doc.getElementById('btnAudioRecoveryRestart'), 'Restart action must exist');
      assert.ok(doc.getElementById('btnAudioRecoveryExit'), 'Exit action must exist in audio recovery banner');

      // While audio recovery is active, capture and delivery MUST be blocked!
      const elapsedBefore = env.dev.getState().targets[0].elapsedSec;
      env.dev.setPlayer({ x: pip.x, y: pip.y, heading: 0 });
      env.dev.advanceTime(2000, 250);
      assert.equal(env.dev.getState().targets[0].elapsedSec, elapsedBefore, 'Hunt timers must stay suspended during audio recovery');
      doc.getElementById('btnInteract').click();
      assert.equal(env.dev.getState().catchesTotal, 0, 'Must NOT capture creature while required audio is unavailable');
      assert.equal(env.dev.getState().carriedCreatures.length, 0, 'Must NOT carry creature while required audio is unavailable');

      // Repeated failed retry must keep recovery banner open and hunt suspended
      doc.getElementById('btnAudioRecoveryRetry').click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().audioRecoveryOpen, true, 'Failed retry must keep audio recovery active');
      doc.getElementById('btnInteract').click();
      assert.equal(env.dev.getState().catchesTotal, 0, 'Must still block capture after failed retry');

      // Corrupt MP3 decode failure must also fail retry and stay blocked
      const corruptB64 = Buffer.from('BAD!corrupt_sfx_payload').toString('base64');
      env.dev.audio.setClipData('sfx', 'cricket', corruptB64);
      doc.getElementById('btnAudioRecoveryRetry').click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().audioRecoveryOpen, true, 'Corrupt SFX decode failure must keep audio recovery active');

      // Restore valid cricket SFX (using valid silent WAV/MP3 or original b64) and retry -> must resume!
      const validWav = Buffer.from('UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA', 'base64').toString('base64');
      env.dev.audio.setClipData('sfx', 'cricket', origB64 || validWav);
      doc.getElementById('btnAudioRecoveryRetry').click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().audioRecoveryOpen, false, 'Successful retry with valid audio must clear audio recovery');

      // Now capture succeeds
      doc.getElementById('btnInteract').click();
      assert.equal(env.dev.getState().catchesTotal, 1, 'Capture must work once required audio is restored');

      // Interrupted AudioContext while attempting delivery must block gameplay progression until resumed
      env.dev.lifecycle.interruptAudio();
      env.dev.advanceTime(50, 50);
      assert.equal(env.dev.audio.inspect().ctxState, 'interrupted');
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      doc.getElementById('btnInteract').click();
      assert.equal(env.dev.getState().carriedCreatures.length, 1, 'Interrupted AudioContext must block portal delivery');
      assert.equal(env.dev.getState().audioRecoveryOpen, true, 'Interrupted AudioContext during gameplay must activate audio recovery');
    } finally {
      env.cleanup();
    }
  });

  it('3. Prevents premature respawning while introductory completion card is open (30s wait, Portal ON and OFF)', async () => {
    for (const portalOn of [true, false]) {
      const env = createGameEnv({ devSim: true });
      try {
        const doc = env.document;
        await startFirstPlayWithPreset(env, 'btnPresetRoom3', { lang: 'en', portal: portalOn });
        const pip = env.dev.getState().targets[0];
        env.dev.setPlayer({ x: pip.x, y: pip.y, heading: 0 });
        doc.getElementById('btnInteract').click();
        if (portalOn) {
          env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
          env.dev.advanceTime(500, 100);
        }

        assert.equal(env.dev.getState().introNextActionOpen, true, `Completion card must be open (portal=${portalOn})`);
        const sfxCountAtCompletion = env.audioContexts[0].activeBufferSources.length;

        // Wait 35 simulated seconds with completion card open -> ZERO new creatures, ZERO new creature calls
        env.dev.advanceTime(35000, 500);
        const activeAfterWait = env.dev.getState().targets.filter((tg) => !tg.found);
        assert.equal(activeAfterWait.length, 0, `No creature may spawn while completion card is open (portal=${portalOn}, got ${activeAfterWait.length})`);
        assert.equal(env.dev.getState().introNextActionOpen, true, 'Completion card must remain open until player chooses');
        assert.equal(env.audioContexts[0].activeBufferSources.length, sfxCountAtCompletion, 'No new creature calls may play while waiting for player choice');

        // Clicking My Collection opens Collection WITHOUT starting another hunt
        doc.getElementById('btnIntroOpenCollection').click();
        assert.equal(env.dev.getState().introNextActionOpen, false);
        assert.equal(doc.getElementById('panelCollection').hidden, false, 'Collection tab must open');
        assert.equal(env.dev.getState().targets.filter((tg) => !tg.found).length, 0, 'Opening Collection must not spawn a new hunt');
      } finally {
        env.cleanup();
      }
    }

    // Verify Find Next Creature starts exactly one gameplay transition
    const envNext = createGameEnv({ devSim: true });
    try {
      const doc = envNext.document;
      await startFirstPlayWithPreset(envNext, 'btnPresetRoom3', { lang: 'en', portal: false });
      const pip = envNext.dev.getState().targets[0];
      envNext.dev.setPlayer({ x: pip.x, y: pip.y, heading: 0 });
      doc.getElementById('btnInteract').click();
      assert.equal(envNext.dev.getState().introNextActionOpen, true);
      envNext.dev.advanceTime(30000, 500);
      assert.equal(envNext.dev.getState().targets.filter((tg) => !tg.found).length, 0);

      doc.getElementById('btnIntroNextHunt').click();
      assert.equal(envNext.dev.getState().introNextActionOpen, false);
      assert.equal(envNext.dev.getState().running, true);
      assert.ok(envNext.dev.getState().targets.filter((tg) => !tg.found).length >= 1, 'Find Next Creature must start the next hunt');
    } finally {
      envNext.cleanup();
    }
  });

  it('4. Preserves introductory eligibility across room mapping, cancelled calibration, and early exit without forcing returning players back', async () => {
    // 4a. Brand-new player -> Play -> Map Room -> complete 2-wall mapping -> Start mapped room -> introHunt.active MUST be true!
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      doc.getElementById('btnWelcomePlayNow').click();
      doc.getElementById('btnStartPromptMapRoom').click();
      await new Promise((r) => setTimeout(r, 20));

      // Walk wall 1 (4.0m) -> mark corner 2 -> walk wall 2 (3.5m) -> finish room mapping
      env.dev.sensors.setGyro(0);
      env.dev.sensors.walkIndoorSteps(8); // ~4.16m
      doc.getElementById('btnRoomCorner2').click();
      env.dev.sensors.setGyro(90);
      env.dev.sensors.walkIndoorSteps(7); // ~3.64m
      doc.getElementById('btnRoomFinish').click();
      await new Promise((r) => setTimeout(r, 20));

      // Now start using the newly mapped room
      assert.equal(env.dev.getState().startPromptOpen, true, 'Start prompt should reopen with the mapped room');
      doc.getElementById('btnStartPromptIndoorSame').click();
      await new Promise((r) => setTimeout(r, 25));

      const st = env.dev.getState();
      assert.equal(st.running, true);
      assert.equal(st.indoorPlayMode, 'room');
      assert.equal(st.introHunt.active, true, 'Completing room mapping as a brand-new player must preserve introductory hunt eligibility');
      assert.equal(st.targets.length, 1);
      assert.equal(st.targets[0].id, 'cricket');

      // 4b. Exiting BEFORE completing first hunt must preserve introductory eligibility on next start!
      doc.getElementById('btnExitHunt').click();
      assert.equal(env.dev.getState().running, false);
      doc.getElementById('btnStart').click();
      doc.getElementById('btnStartPromptCancel').click(); // Cancelling calibration must also NOT consume eligibility
      doc.getElementById('btnStart').click();
      doc.getElementById('btnStartPromptIndoorSame').click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().introHunt.active, true, 'Exiting before completion and cancelling calibration must allow re-attempting the intro hunt');
    } finally {
      env.cleanup();
    }

    // 4c. Returning player (existing saved prefs with hasPlayedIndoorBefore: true) must NOT be forced into introHunt
    const retEnv = createGameEnv({
      devSim: true,
      initialStorage: {
        soundseekers_prefs_v1: JSON.stringify({
          prefsVersion: 3,
          onboardingDone: true,
          hasPlayedIndoorBefore: true,
          indoorPlayMode: 'radius',
          indoorRadiusM: 4
        })
      }
    });
    try {
      const doc = retEnv.document;
      doc.getElementById('btnStart').click();
      doc.getElementById('btnStartPromptIndoorSame').click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(retEnv.dev.getState().introHunt.active, false, 'Experienced returning player must not be forced back into intro hunt');
    } finally {
      retEnv.cleanup();
    }
  });

  it('5. Preserves physical position and calibrated coordinate frame during Restart (center, near boundary, paused, audio recovery, carrying creature)', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      await startFirstPlayWithPreset(env, 'btnPresetRoom3', { lang: 'en', portal: true });

      // 5a. Restart from near a boundary (0, 2.6m) with heading 135 deg -> MUST NOT teleport virtual player to (0, 0) or reset heading to 0!
      env.dev.setPlayer({ x: 0.2, y: 2.6, heading: 135 });
      const originBefore = { ...env.dev.getState().parkCenter };
      doc.getElementById('btnRestartHunt').click();
      const afterBoundaryRestart = env.dev.getState();
      assert.equal(afterBoundaryRestart.running, true);
      assert.ok(Math.abs(afterBoundaryRestart.player.x - 0.2) < 0.01, `Restart must preserve player.x=0.2, got ${afterBoundaryRestart.player.x}`);
      assert.ok(Math.abs(afterBoundaryRestart.player.y - 2.6) < 0.01, `Restart must preserve player.y=2.6, got ${afterBoundaryRestart.player.y}`);
      assert.equal(afterBoundaryRestart.player.heading, 135, 'Restart must preserve calibrated physical heading');
      assert.equal(afterBoundaryRestart.parkCenter.x, originBefore.x, 'Restart must preserve calibrated room origin x');
      assert.equal(afterBoundaryRestart.parkCenter.y, originBefore.y, 'Restart must preserve calibrated room origin y');
      assert.equal(afterBoundaryRestart.indoorRadiusM, 3, 'Restart must preserve calibrated room radius');
      // Target must still spawn strictly inside the 3m calibrated room around parkCenter
      const tg = afterBoundaryRestart.targets[0];
      assert.ok(Math.hypot(tg.x - originBefore.x, tg.y - originBefore.y) <= 2.75, 'Respawned target after restart must remain inside calibrated room');

      // Boundary awareness must still know the player is near/at the boundary
      env.dev.setPlayer({ x: 0.2, y: 3.1, heading: 135 });
      env.dev.advanceTime(4500, 250);
      assert.ok(/edge|boundary|outside/i.test(env.dev.audio.inspect().lastSpokenText), 'Boundary warning must remain accurate after restart');

      // 5b. Restart while paused from center (0, 0)
      env.dev.setPlayer({ x: 0, y: 0, heading: 45 });
      doc.getElementById('btnStart').click(); // Pause
      assert.equal(env.dev.getState().running, false);
      doc.getElementById('btnRestartHunt').click();
      assert.equal(env.dev.getState().running, true);
      assert.equal(env.dev.getState().player.heading, 45);

      // 5c. Restart while carrying a creature clears carriedCreatures without teleporting player
      const targetNow = env.dev.getState().targets[0];
      env.dev.setPlayer({ x: targetNow.x, y: targetNow.y, heading: 210 });
      doc.getElementById('btnInteract').click();
      assert.equal(env.dev.getState().carriedCreatures.length, 1);
      doc.getElementById('btnRestartHunt').click();
      assert.equal(env.dev.getState().carriedCreatures.length, 0, 'Restart while carrying must clear carried creature');
      assert.ok(Math.abs(env.dev.getState().player.x - targetNow.x) < 0.01, 'Restart while carrying must preserve physical player.x');
      assert.equal(env.dev.getState().player.heading, 210);

      // 5d. Restart during audio recovery clears audio recovery cleanly if audio is available and keeps physical position
      env.dev.setPlayer({ x: -1.1, y: 1.2, heading: 90 });
      const savedB64 = env.dev.audio.getClipData ? env.dev.audio.getClipData('sfx', 'cricket') : null;
      env.dev.audio.setClipData('sfx', 'cricket', null);
      env.dev.advanceTime(4000, 250);
      assert.equal(env.dev.getState().audioRecoveryOpen, true);
      const validWav = Buffer.from('UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA', 'base64').toString('base64');
      env.dev.audio.setClipData('sfx', 'cricket', savedB64 || validWav);
      doc.getElementById('btnAudioRecoveryRestart').click();
      await new Promise((r) => setTimeout(r, 25));
      assert.ok(Math.abs(env.dev.getState().player.x - (-1.1)) < 0.01, 'Restart from audio recovery must preserve physical position');
      assert.equal(env.dev.getState().player.heading, 90);
    } finally {
      env.cleanup();
    }
  });
});

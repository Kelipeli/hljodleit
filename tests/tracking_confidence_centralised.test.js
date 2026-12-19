'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness');

async function startIndoorHunt(env, { presetId = 'btnPresetRoom3', lang = 'en', portal = true } = {}) {
  const doc = env.document;
  const langSel = doc.getElementById('langSelect');
  langSel.value = lang;
  langSel.dispatchEvent({ type: 'change', target: langSel });
  const chk = doc.getElementById('chkHomePortal');
  if (chk.checked !== portal) chk.click();
  doc.getElementById('btnWelcomePlayNow').click();
  if (presetId) doc.getElementById(presetId).click();
  doc.getElementById('btnStartPromptIndoorGo').click();
  await new Promise((r) => setTimeout(r, 25));
}

function dispatchUnobservedMotion(env) {
  env.window.dispatchEvent({
    type: 'devicemotion',
    accelerationIncludingGravity: { x: 0, y: 0, z: 12.6 },
    acceleration: { x: 0, y: 0, z: 2.8 }
  });
}

describe('SoundSeekers 2.0 — Assignment 5C.2: Centralised Tracking Confidence & Positioning Continuity', () => {
  it('1, 2, 3 & 6. Retains tracking uncertainty across pause + prolonged backgrounding, pause + hidden movement, pause + no-sensor backgrounding, and overlapping interruptions', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      await startIndoorHunt(env, { presetId: 'btnPresetRoom3', lang: 'en', portal: true });
      env.dev.sensors.walkIndoorSteps(2);
      const afterWalk = env.dev.getState();
      assert.ok(Math.hypot(afterWalk.player.x, afterWalk.player.y) > 0.4, 'Expected player to advance after 2 steps');

      // Defect 1 exact reproduction: Pause -> Background -> Hidden movement + 120s -> Foreground -> Resume
      doc.getElementById('btnStart').click(); // Pause
      assert.equal(env.dev.getState().running, false);

      doc.hidden = true;
      doc.dispatchEvent({ type: 'visibilitychange' });
      dispatchUnobservedMotion(env);
      env.dev.advanceTime(120000, 10000);
      doc.hidden = false;
      doc.dispatchEvent({ type: 'visibilitychange' });

      // Resume gameplay
      doc.getElementById('btnStart').click();
      const resumed = env.dev.getState();
      assert.equal(
        resumed.indoorTrackingConfidence,
        'confirm_required',
        'Paused + hidden movement + 120s backgrounding must require position confirmation on resume'
      );
      assert.equal(resumed.positionRecoveryOpen, true, 'Position recovery banner must open on resume');

      // Overlapping interruptions while already confirm_required must not clear it
      doc.getElementById('btnStart').click(); // Pause again
      doc.hidden = true;
      doc.dispatchEvent({ type: 'visibilitychange' });
      env.dev.advanceTime(2000, 500);
      doc.hidden = false;
      doc.dispatchEvent({ type: 'visibilitychange' });
      doc.getElementById('btnStart').click(); // Resume again
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
      assert.equal(env.dev.getState().positionRecoveryOpen, true);

      // Confirm stationary to restore reliable tracking
      doc.getElementById('btnPosRecoveryStationary').click();
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'reliable');
      assert.equal(env.dev.getState().positionRecoveryOpen, false);

      // Pause -> Background with NO sensor samples for 120s -> Foreground -> Resume
      doc.getElementById('btnStart').click(); // Pause
      doc.hidden = true;
      doc.dispatchEvent({ type: 'visibilitychange' });
      env.dev.advanceTime(120000, 10000);
      doc.hidden = false;
      doc.dispatchEvent({ type: 'visibilitychange' });
      doc.getElementById('btnStart').click(); // Resume
      assert.equal(
        env.dev.getState().indoorTrackingConfidence,
        'confirm_required',
        'Paused + 120s backgrounding without sensor samples must require position confirmation'
      );
      assert.equal(env.dev.getState().positionRecoveryOpen, true);
    } finally {
      env.cleanup();
    }
  });

  it('4, 5 & 14. Evaluates unresolved pause movement on direct Restart Hunt without resuming, preserves calibration/progress, and keeps clean Restart reliable', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      await startIndoorHunt(env, { presetId: 'btnPresetRoom3', lang: 'en', portal: true });
      env.dev.sensors.walkIndoorSteps(2);
      const posBeforePause = { ...env.dev.getState().player };

      // Defect 2 exact reproduction: Pause -> simulate unobserved steps -> press Restart Hunt directly without resuming
      doc.getElementById('btnStart').click(); // Pause
      assert.equal(env.dev.getState().running, false);
      dispatchUnobservedMotion(env);
      dispatchUnobservedMotion(env);

      doc.getElementById('btnRestartHunt').click();
      const afterRestart = env.dev.getState();
      assert.equal(
        afterRestart.indoorTrackingConfidence,
        'confirm_required',
        'Restart from pause after unobserved movement must require position confirmation instead of staying interrupted'
      );
      assert.equal(afterRestart.positionRecoveryOpen, true, 'Position recovery banner must be visible after restart');
      assert.equal(afterRestart.indoorRadiusM, 3, 'Restart must preserve indoor room calibration');

      // Further movement must be blocked while confirmation is pending
      const beforeBlockedWalk = { ...env.dev.getState().player };
      env.dev.sensors.walkIndoorSteps(2);
      const afterBlockedWalk = env.dev.getState().player;
      assert.ok(
        Math.hypot(afterBlockedWalk.x - beforeBlockedWalk.x, afterBlockedWalk.y - beforeBlockedWalk.y) < 0.01,
        'Movement must remain blocked until position confirmation is resolved'
      );

      // Restart again while already confirm_required still preserves confirm_required
      doc.getElementById('btnRestartHunt').click();
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
      assert.equal(env.dev.getState().positionRecoveryOpen, true);

      // Confirm stationary restores reliable tracking and preserves pre-pause position
      doc.getElementById('btnPosRecoveryStationary').click();
      const confirmed = env.dev.getState();
      assert.equal(confirmed.indoorTrackingConfidence, 'reliable');
      assert.equal(confirmed.positionRecoveryOpen, false);
      assert.ok(
        Math.hypot(confirmed.player.x - posBeforePause.x, confirmed.player.y - posBeforePause.y) < 0.05,
        'Stationary confirmation must preserve the estimated pre-pause position'
      );

      // Legitimate clean pause (no unobserved movement, no prolonged backgrounding) + Restart restores reliable cleanly
      doc.getElementById('btnStart').click(); // Pause
      env.dev.advanceTime(1000, 200);
      doc.getElementById('btnRestartHunt').click();
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'reliable', 'Clean pause followed by Restart should restore reliable tracking');
      assert.equal(env.dev.getState().positionRecoveryOpen, false);
    } finally {
      env.cleanup();
    }
  });

  it('7, 8, 9, 10, 11, 12, 14 & 15. Preserves indoor reference across outdoor GPS mode changes, blocks stationary confirmation without a valid reference, and protects outdoor GPS state', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      await startIndoorHunt(env, { presetId: 'btnPresetRoom3', lang: 'en', portal: true });
      env.dev.setPlayer({ x: 0.65, y: 0.82, heading: 55 }); // ~1.05 m from centre

      // Trigger unobserved pause movement -> resume -> confirm_required
      doc.getElementById('btnStart').click();
      dispatchUnobservedMotion(env);
      doc.getElementById('btnStart').click();
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
      assert.equal(env.dev.getState().positionRecoveryOpen, true);

      // Defect 3 exact reproduction using actual mode-selection controls:
      // Switch to outdoor GPS via chkModeOutdoor
      env.dev.permissions.set({ geolocation: 'granted' });
      const chkOut = doc.getElementById('chkModeOutdoor');
      chkOut.checked = true;
      chkOut.dispatchEvent({ type: 'change', target: chkOut });
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().mode, 'gps');
      assert.equal(env.dev.getState().positionRecoveryOpen, false);

      // Supply outdoor GPS fixes and configure linear route mode
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5 });
      for (let i = 0; i < 4; i++) {
        env.dev.advanceTime(1200, 200);
        env.dev.gps.emitLocalMeters({ x: 6.2, y: 4.1, accuracy: 5 });
      }
      const areaSel = doc.getElementById('outdoorAreaModeSelect');
      areaSel.value = 'linear';
      areaSel.dispatchEvent({ type: 'change', target: areaSel });
      assert.equal(env.dev.getState().outdoorAreaMode, 'linear');

      // Pause outdoor gameplay
      if (env.dev.getState().running) {
        doc.getElementById('btnStart').click();
      }
      assert.equal(env.dev.getState().running, false);

      // Switch back to indoor mode via chkModeIndoor
      const chkIn = doc.getElementById('chkModeIndoor');
      chkIn.checked = true;
      chkIn.dispatchEvent({ type: 'change', target: chkIn });
      await new Promise((r) => setTimeout(r, 25));

      const backIndoor = env.dev.getState();
      assert.equal(backIndoor.mode, 'indoor');
      assert.equal(backIndoor.indoorTrackingConfidence, 'confirm_required');
      assert.equal(backIndoor.positionRecoveryOpen, true);
      assert.ok(
        Math.abs(backIndoor.player.x - 0.65) < 0.01 && Math.abs(backIndoor.player.y - 0.82) < 0.01,
        `Preserved indoor coordinates (0.65, 0.82) must be restored instead of (0, 0); got (${backIndoor.player.x}, ${backIndoor.player.y})`
      );
      assert.ok(
        Math.abs(backIndoor.player.heading - 55) < 1,
        `Preserved indoor heading (55) must be restored; got ${backIndoor.player.heading}`
      );
      assert.equal(backIndoor.indoorRadiusM, 3, 'Calibrated indoor room radius must be preserved');

      // Select stationary confirmation -> accepts the preserved ~1.05m position, NOT (0, 0)
      doc.getElementById('btnPosRecoveryStationary').click();
      const confirmedIndoor = env.dev.getState();
      assert.equal(confirmedIndoor.indoorTrackingConfidence, 'reliable');
      assert.equal(confirmedIndoor.positionRecoveryOpen, false);
      assert.ok(
        Math.hypot(confirmedIndoor.player.x, confirmedIndoor.player.y) > 0.9,
        `Stationary confirmation must preserve ~1.05m position, got (${confirmedIndoor.player.x}, ${confirmedIndoor.player.y})`
      );

      // Explicit recentering after mode restoration resets to (0, 0) cleanly
      chkOut.checked = true;
      chkOut.dispatchEvent({ type: 'change', target: chkOut });
      await new Promise((r) => setTimeout(r, 25));
      if (env.dev.getState().running) doc.getElementById('btnStart').click();
      chkIn.checked = true;
      chkIn.dispatchEvent({ type: 'change', target: chkIn });
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
      doc.getElementById('btnPosRecoveryRecenter').click();
      const recentered = env.dev.getState();
      assert.equal(recentered.indoorTrackingConfidence, 'reliable');
      assert.equal(recentered.player.x, 0);
      assert.equal(recentered.player.y, 0);

      // 10. Attempted stationary confirmation when no valid indoor reference exists (room geometry changed while away)
      chkOut.checked = true;
      chkOut.dispatchEvent({ type: 'change', target: chkOut });
      await new Promise((r) => setTimeout(r, 25));
      if (env.dev.getState().running) doc.getElementById('btnStart').click();
      // Change indoor radius while in outdoor mode so previous 3m indoor reference is invalidated
      const radSlider = doc.getElementById('indoorRadiusSlider');
      radSlider.value = '5';
      radSlider.dispatchEvent({ type: 'input', target: radSlider });
      chkIn.checked = true;
      chkIn.dispatchEvent({ type: 'change', target: chkIn });
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
      assert.equal(env.dev.getState().positionRecoveryOpen, true);
      const btnStat = doc.getElementById('btnPosRecoveryStationary');
      const wrapStat = doc.getElementById('posRecoveryStationaryWrap');
      assert.equal(btnStat.disabled, true, 'Stationary button must be disabled when no valid indoor reference exists');
      assert.equal(btnStat.classList.contains('hidden'), false, 'Button itself must not carry .hidden class (wrapper hides it)');
      assert.equal(wrapStat.classList.contains('hidden'), true, 'Stationary button wrapper must be hidden when no valid indoor reference exists');
      btnStat.click();
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required', 'Clicking stationary without a valid reference must be rejected');
      doc.getElementById('btnPosRecoveryRecenter').click();
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'reliable');
      assert.equal(env.dev.getState().positionRecoveryOpen, false);

      // Exiting indoor hunt terminates session cleanly so returning later does not show stale recovery banner
      doc.getElementById('btnExitHunt').click();
      chkOut.checked = true;
      chkOut.dispatchEvent({ type: 'change', target: chkOut });
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().outdoorAreaMode, 'linear', 'Outdoor route mode must remain intact across repeated switches');
      if (env.dev.getState().running) doc.getElementById('btnStart').click();
      chkIn.checked = true;
      chkIn.dispatchEvent({ type: 'change', target: chkIn });
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().positionRecoveryOpen, false, 'Clean exited indoor mode should not show stale recovery banner');
    } finally {
      env.cleanup();
    }
  });

  it('13 & 16. Keeps audio recovery independent of position recovery during combined interruptions and preserves Portal delivery workflow', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      await startIndoorHunt(env, { presetId: 'btnPresetRoom3', lang: 'en', portal: true });
      env.dev.advanceTime(400, 100);
      const pip = env.dev.getState().targets[0];
      env.dev.setPlayer({ x: pip.x, y: pip.y, heading: 20 });
      doc.getElementById('btnInteract').click();
      assert.equal(env.dev.getState().catchesTotal, 1);

      // Combined audio interruption + paused hidden movement during Portal return
      const ctx = env.audioContexts[0];
      ctx.state = 'interrupted';
      doc.getElementById('btnStart').click(); // Pause
      doc.hidden = true;
      doc.dispatchEvent({ type: 'visibilitychange' });
      dispatchUnobservedMotion(env);
      env.dev.advanceTime(20000, 5000);
      doc.hidden = false;
      doc.dispatchEvent({ type: 'visibilitychange' });
      doc.getElementById('btnStart').click(); // Resume

      assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
      assert.equal(env.dev.getState().positionRecoveryOpen, true);

      // Resolving position confirmation keeps carried creature intact and allows audio recovery + Portal delivery
      doc.getElementById('btnPosRecoveryStationary').click();
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'reliable');
      assert.equal(env.dev.getState().positionRecoveryOpen, false);

      ctx.state = 'running';
      if (env.dev.getState().audioRecoveryOpen) {
        doc.getElementById('btnAudioRecoveryRetry').click();
        await new Promise((r) => setTimeout(r, 25));
      }
      env.dev.setPlayer({ x: 0, y: 0, heading: 20 });
      env.dev.advanceTime(500, 100);
      assert.equal(env.dev.getState().introHuntCompleted, true, 'Portal delivery must complete cleanly after resolving combined interruptions');
    } finally {
      env.cleanup();
    }
  });
});

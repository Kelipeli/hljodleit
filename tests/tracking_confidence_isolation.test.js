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

function triggerUnobservedPauseConfirmation(env) {
  const doc = env.document;
  doc.getElementById('btnStart').click(); // Pause
  env.window.dispatchEvent({
    type: 'devicemotion',
    accelerationIncludingGravity: { x: 0, y: 0, z: 12.6 },
    acceleration: { x: 0, y: 0, z: 2.8 }
  });
  doc.getElementById('btnStart').click(); // Resume -> confirm_required
}

describe('SoundSeekers 2.0 — Assignment 5C.1: Tracking Confidence Integrity & Indoor/Outdoor Isolation', () => {
  it('1, 2, 3, 4, 14, 15, 16 & 20. Isolates indoor position recovery from outdoor GPS mode, preserves GPS coordinates/routes/boundaries, and requires confirmation on return to indoor mode', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      await startIndoorHunt(env, { presetId: 'btnPresetRoom3', lang: 'en', portal: true });
      env.dev.setPlayer({ x: 0.4, y: 1.1, heading: 45 });

      // 1. Trigger indoor position confirmation via unobserved pause movement
      triggerUnobservedPauseConfirmation(env);
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
      assert.equal(env.dev.getState().positionRecoveryOpen, true);

      // 2. Switch to Outdoor GPS mode and supply valid GPS readings (5.145, 3.958)
      env.dev.permissions.set({ geolocation: 'granted' });
      doc.getElementById('btnMode').click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().mode, 'gps');
      assert.equal(env.dev.getState().positionRecoveryOpen, false, 'Indoor position recovery banner must hide when leaving indoor mode');

      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5 });
      for (let i = 0; i < 6; i++) {
        env.dev.advanceTime(1200, 200);
        env.dev.gps.emitLocalMeters({ x: 5.145, y: 3.958, accuracy: 5 });
      }
      const gpsBefore = env.dev.getState();
      assert.ok(gpsBefore.player.x > 4.5, `Expected GPS x near 5.145, got ${gpsBefore.player.x}`);
      assert.ok(gpsBefore.player.y > 3.5, `Expected GPS y near 3.958, got ${gpsBefore.player.y}`);

      // 3. Stale clicks on indoor recenter / stationary / reset-center controls MUST NOT modify outdoor GPS coordinates!
      doc.getElementById('btnPosRecoveryRecenter').click();
      doc.getElementById('btnPosRecoveryStationary').click();
      doc.getElementById('btnResetCenterNow').click();
      const gpsAfterStale = env.dev.getState();
      assert.equal(gpsAfterStale.mode, 'gps');
      assert.ok(Math.abs(gpsAfterStale.player.x - gpsBefore.player.x) < 0.001, `Indoor recenter corrupted outdoor GPS x from ${gpsBefore.player.x} to ${gpsAfterStale.player.x}`);
      assert.ok(Math.abs(gpsAfterStale.player.y - gpsBefore.player.y) < 0.001, `Indoor recenter corrupted outdoor GPS y from ${gpsBefore.player.y} to ${gpsAfterStale.player.y}`);

      // 14, 15 & 16. Outdoor GPS area/linear mode selection and GPS boundary monitoring remain operational
      const areaSel = doc.getElementById('outdoorAreaModeSelect');
      areaSel.value = 'linear';
      areaSel.dispatchEvent({ type: 'change', target: areaSel });
      assert.equal(env.dev.getState().outdoorAreaMode, 'linear');
      areaSel.value = 'radius';
      areaSel.dispatchEvent({ type: 'change', target: areaSel });
      assert.equal(env.dev.getState().outdoorAreaMode, 'radius');

      // 4 & 20. Returning to indoor mode without fresh center setup must NOT silently classify unresolved indoor state as reliable
      await env.dev.actions.enableIndoor(false);
      assert.equal(env.dev.getState().mode, 'indoor');
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required', 'Returning to indoor mode without fresh center setup must preserve unresolved confirm_required');
      assert.equal(env.dev.getState().positionRecoveryOpen, true, 'Indoor position recovery banner must be visible again in indoor mode');

      // Switching back to GPS hides it again; explicit indoor center start resolves it cleanly
      doc.getElementById('btnMode').click();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(env.dev.getState().positionRecoveryOpen, false);
      await env.dev.actions.enableIndoor(true);
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'reliable');
      assert.equal(env.dev.getState().positionRecoveryOpen, false);
    } finally {
      env.cleanup();
    }
  });

  it('5 & 6. Prevents Restart from bypassing pending position confirmation while keeping Exit available and preserving calibration/progress', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      await startIndoorHunt(env, { presetId: 'btnPresetRoom3', lang: 'en', portal: true });
      env.dev.advanceTime(400, 100);
      const pip = env.dev.getState().targets[0];
      env.dev.setPlayer({ x: pip.x, y: pip.y, heading: 75 });
      doc.getElementById('btnInteract').click();
      assert.equal(env.dev.getState().catchesTotal, 1);

      triggerUnobservedPauseConfirmation(env);
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
      assert.equal(env.dev.getState().positionRecoveryOpen, true);

      // 5. Restart during position confirmation MUST NOT silently clear confirm_required!
      doc.getElementById('btnRestartHunt').click();
      const afterRestart = env.dev.getState();
      assert.equal(afterRestart.indoorTrackingConfidence, 'confirm_required', 'Restart must not automatically restore reliable tracking confidence');
      assert.equal(afterRestart.positionRecoveryOpen, true, 'Position recovery banner must remain visible after Restart');
      assert.equal(afterRestart.indoorRadiusM, 3, 'Restart must preserve calibrated room radius');
      assert.equal(afterRestart.catchesTotal, 1, 'Restart must preserve existing collection/catch progress');

      // Gameplay interaction remains blocked until player explicitly confirms position
      const tgNow = afterRestart.targets[0];
      env.dev.setPlayer({ x: tgNow.x, y: tgNow.y, heading: 75 });
      doc.getElementById('btnInteract').click();
      assert.equal(env.dev.getState().catchesTotal, 1, 'Movement-dependent capture must stay blocked until position is confirmed');

      // 6. Exit remains available during position confirmation and cleanly ends the session
      doc.getElementById('btnExitHunt').click();
      assert.equal(env.dev.getState().running, false);
      assert.equal(env.dev.getState().positionRecoveryOpen, false);
    } finally {
      env.cleanup();
    }
  });

  it('7, 8, 17, 18 & 19. Preserves unresolved confirmation across repeated background/foreground transitions and keeps UI/state strictly synchronized', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      await startIndoorHunt(env, { presetId: 'btnPresetRoom3', lang: 'en', portal: true });
      env.dev.advanceTime(400, 100);
      const pip = env.dev.getState().targets[0];
      env.dev.setPlayer({ x: pip.x, y: pip.y, heading: 90 });
      doc.getElementById('btnInteract').click();
      assert.equal(env.dev.getState().carriedCreatures.length, 1);

      triggerUnobservedPauseConfirmation(env);
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
      assert.equal(env.dev.getState().positionRecoveryOpen, true);

      // 7 & 8. Repeated background/foreground transitions WITHOUT movement must NOT silently clear confirm_required!
      for (let i = 0; i < 3; i++) {
        env.dev.lifecycle.setHidden(true);
        env.dev.advanceTime(1000, 250);
        env.dev.lifecycle.setHidden(false);
        assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required', `Background/foreground cycle ${i + 1} must preserve confirm_required`);
        assert.equal(env.dev.getState().positionRecoveryOpen, true, `UI visibility must match confirm_required on cycle ${i + 1}`);
      }

      // 18 & 19. Explicit stationary confirmation resolves cleanly and preserves carried creature & coordinates
      const xBefore = env.dev.getState().player.x;
      const yBefore = env.dev.getState().player.y;
      doc.getElementById('btnPosRecoveryStationary').click();
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'reliable');
      assert.equal(env.dev.getState().positionRecoveryOpen, false);
      assert.ok(Math.abs(env.dev.getState().player.x - xBefore) < 0.01);
      assert.ok(Math.abs(env.dev.getState().player.y - yBefore) < 0.01);
      assert.equal(env.dev.getState().carriedCreatures.length, 1);

      // Re-trigger and resolve via explicit recenter
      triggerUnobservedPauseConfirmation(env);
      doc.getElementById('btnPosRecoveryRecenter').click();
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'reliable');
      assert.equal(env.dev.getState().positionRecoveryOpen, false);
      assert.equal(env.dev.getState().player.x, 0);
      assert.equal(env.dev.getState().player.y, 0);
      assert.equal(env.dev.getState().carriedCreatures.length, 0, 'Explicit recenter while carrying delivers Pip');
    } finally {
      env.cleanup();
    }
  });

  it('9, 10, 11, 12 & 13. Requires confirmation after prolonged backgrounding (120s) without motion samples, stays smooth on brief interruptions, and keeps audio & position recovery independent', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      await startIndoorHunt(env, { presetId: 'btnPresetRoom3', lang: 'en', portal: true });
      env.dev.advanceTime(400, 100);
      env.dev.setPlayer({ x: 0.3, y: 0.9, heading: 20 });

      // 10. Brief 2-second interruption with no unobserved motion -> stays reliable without nagging
      env.dev.lifecycle.setHidden(true);
      env.dev.advanceTime(2000, 500);
      env.dev.lifecycle.setHidden(false);
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'reliable', 'Brief 2s interruption without motion must stay reliable');
      assert.equal(env.dev.getState().positionRecoveryOpen, false);

      // 9. Prolonged 120-second backgrounding with ZERO motion samples -> MUST require position confirmation!
      env.dev.lifecycle.setHidden(true);
      env.dev.advanceTime(120000, 5000);
      env.dev.lifecycle.setHidden(false);
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required', '120s backgrounding with no sensor samples must require position confirmation');
      assert.equal(env.dev.getState().positionRecoveryOpen, true);

      // 12. Simultaneous audio recovery and position recovery remain independent: resolving audio must NOT clear confirm_required!
      const ctx = env.audioContexts[env.audioContexts.length - 1];
      env.dev.lifecycle.interruptAudio();
      doc.getElementById('btnAudioRecoveryRetry').click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(ctx.state, 'running');
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required', 'Audio recovery must not silently clear position confirmation');
      assert.equal(env.dev.getState().positionRecoveryOpen, true);

      // Explicitly confirming stationary resolves position confirmation
      doc.getElementById('btnPosRecoveryStationary').click();
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'reliable');
      assert.equal(env.dev.getState().positionRecoveryOpen, false);
    } finally {
      env.cleanup();
    }
  });
});

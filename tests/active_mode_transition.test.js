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

function switchModeCheckbox(doc, id) {
  const el = doc.getElementById(id);
  el.checked = true;
  el.dispatchEvent({ type: 'change', target: el });
}

function dispatchUnobservedMotion(env) {
  env.window.dispatchEvent({
    type: 'devicemotion',
    accelerationIncludingGravity: { x: 0, y: 0, z: 12.6 },
    acceleration: { x: 0, y: 0, z: 2.8 }
  });
}

describe('SoundSeekers 2.0 — Assignment 5C.3: Active Positioning Mode Transition Correction', () => {
  it('1, 5, 7 & 8. Running GPS to indoor with unresolved indoor confirmation preserves coordinates, blocks movement, and preserves stride/room calibration across repeated active switches', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      // Establish personal stride calibration (0.50m) and mapped rectangular room (4x3m)
      await startIndoorHunt(env, { presetId: 'btnPresetRoom3', lang: 'en', portal: true });
      doc.getElementById('btnStrideCalStart').click();
      await new Promise((r) => setTimeout(r, 15));
      env.dev.sensors.walkIndoorSteps(10);
      doc.getElementById('btnStrideCalFinish').click();
      assert.equal(env.dev.getState().strideM, 0.5);

      doc.getElementById('btnQuickMapRoom').click();
      await new Promise((r) => setTimeout(r, 15));
      env.dev.sensors.walkIndoorSteps(8); // 4.0m
      doc.getElementById('btnRoomCorner2').click();
      env.dev.sensors.walkIndoorSteps(6); // 3.0m
      doc.getElementById('btnRoomFinish').click();
      assert.equal(env.dev.getState().indoorPlayMode, 'room');

      // Start indoor hunt in mapped room and move ~1.05m from centre
      env.dev.actions.start();
      env.dev.setPlayer({ x: 0.65, y: 0.82, heading: 60 });

      // Trigger unresolved indoor position confirmation
      doc.getElementById('btnStart').click(); // Pause
      dispatchUnobservedMotion(env);
      doc.getElementById('btnStart').click(); // Resume -> confirm_required
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
      assert.equal(env.dev.getState().positionRecoveryOpen, true);

      // Switch to outdoor GPS while running and supply valid GPS fixes + movement
      env.dev.permissions.set({ geolocation: 'granted' });
      switchModeCheckbox(doc, 'chkModeOutdoor');
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().mode, 'gps');
      assert.equal(env.dev.getState().running, true, 'Outdoor GPS gameplay should remain running');
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5 });
      for (let i = 0; i < 4; i++) {
        env.dev.advanceTime(1200, 200);
        env.dev.gps.emitLocalMeters({ x: 6.0, y: 4.5, accuracy: 5 });
      }
      assert.equal(env.dev.getState().running, true);

      // Exact reproduction: keep outdoor gameplay running and switch directly back to indoor mode via chkModeIndoor!
      switchModeCheckbox(doc, 'chkModeIndoor');
      await new Promise((r) => setTimeout(r, 25));

      const afterSwitch = env.dev.getState();
      assert.equal(afterSwitch.mode, 'indoor');
      assert.equal(
        afterSwitch.indoorTrackingConfidence,
        'confirm_required',
        'Switching from running GPS to indoor must preserve unresolved confirm_required instead of resetting to reliable'
      );
      assert.equal(afterSwitch.positionRecoveryOpen, true, 'Position recovery banner must open immediately');
      assert.ok(
        Math.abs(afterSwitch.player.x - 0.65) < 0.01 && Math.abs(afterSwitch.player.y - 0.82) < 0.01,
        `Preserved indoor coordinates (0.65, 0.82) must not reset to (0, 0); got (${afterSwitch.player.x}, ${afterSwitch.player.y})`
      );
      assert.equal(afterSwitch.strideM, 0.5, 'Personal stride calibration must be preserved');
      assert.equal(afterSwitch.indoorPlayMode, 'room', 'Mapped rectangular room mode must be preserved');

      // 8. Additional movement and gameplay interaction must be blocked until recovery is completed
      env.dev.sensors.walkIndoorSteps(3);
      const afterBlockedSteps = env.dev.getState();
      assert.ok(
        Math.abs(afterBlockedSteps.player.x - 0.65) < 0.01 && Math.abs(afterBlockedSteps.player.y - 0.82) < 0.01,
        'Indoor steps must be blocked while position confirmation is pending'
      );

      // 5. Repeated active indoor/outdoor switching must keep preserving indoor coordinates & uncertainty
      switchModeCheckbox(doc, 'chkModeOutdoor');
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().mode, 'gps');
      assert.equal(env.dev.getState().positionRecoveryOpen, false);
      switchModeCheckbox(doc, 'chkModeIndoor');
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().mode, 'indoor');
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
      assert.equal(env.dev.getState().positionRecoveryOpen, true);
      assert.ok(Math.abs(env.dev.getState().player.x - 0.65) < 0.01);

      // Confirming stationary restores reliable tracking and allows steps again
      doc.getElementById('btnPosRecoveryStationary').click();
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'reliable');
      assert.equal(env.dev.getState().positionRecoveryOpen, false);
      env.dev.sensors.walkIndoorSteps(2);
      assert.ok(
        Math.hypot(env.dev.getState().player.x - 0.65, env.dev.getState().player.y - 0.82) > 0.3,
        'Indoor movement must resume cleanly after explicit recovery'
      );
    } finally {
      env.cleanup();
    }
  });

  it('2 & 4. Running GPS to indoor with a previously valid indoor reference (and paused GPS to indoor) both require confirmation and never silently zero position', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      await startIndoorHunt(env, { presetId: 'btnPresetRoom3', lang: 'en', portal: true });
      env.dev.setPlayer({ x: -0.75, y: 0.90, heading: 120 });
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'reliable');

      // Switch to outdoor GPS while running (no prior indoor confirmation needed)
      env.dev.permissions.set({ geolocation: 'granted' });
      switchModeCheckbox(doc, 'chkModeOutdoor');
      await new Promise((r) => setTimeout(r, 25));
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5 });
      env.dev.advanceTime(1200, 200);
      env.dev.gps.emitLocalMeters({ x: 4.0, y: 2.0, accuracy: 5 });
      assert.equal(env.dev.getState().running, true);

      // 2. Switch directly back to indoor while outdoor GPS is still running
      switchModeCheckbox(doc, 'chkModeIndoor');
      await new Promise((r) => setTimeout(r, 25));
      const backActive = env.dev.getState();
      assert.equal(backActive.mode, 'indoor');
      assert.equal(backActive.indoorTrackingConfidence, 'confirm_required', 'Returning from running GPS must require indoor position confirmation');
      assert.equal(backActive.positionRecoveryOpen, true);
      assert.ok(
        Math.abs(backActive.player.x - (-0.75)) < 0.01 && Math.abs(backActive.player.y - 0.90) < 0.01,
        `Previously valid indoor reference (-0.75, 0.90) must be restored; got (${backActive.player.x}, ${backActive.player.y})`
      );

      // Confirm stationary -> reliable
      doc.getElementById('btnPosRecoveryStationary').click();
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'reliable');

      // 4. Paused GPS to indoor also restores preserved indoor reference and requires confirmation
      switchModeCheckbox(doc, 'chkModeOutdoor');
      await new Promise((r) => setTimeout(r, 25));
      if (env.dev.getState().running) doc.getElementById('btnStart').click(); // Pause
      assert.equal(env.dev.getState().running, false);
      switchModeCheckbox(doc, 'chkModeIndoor');
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().mode, 'indoor');
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
      assert.equal(env.dev.getState().positionRecoveryOpen, true);
      assert.ok(Math.abs(env.dev.getState().player.x - (-0.75)) < 0.01);
    } finally {
      env.cleanup();
    }
  });

  it('3 & 6. Running GPS to indoor without previous indoor calibration opens indoor setup prompt, blocks uncalibrated play, and allows explicitly confirmed fresh indoor centre start', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      // Start directly in outdoor GPS without ever establishing an indoor session
      env.dev.permissions.set({ geolocation: 'granted' });
      await env.dev.actions.enableGps();
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5 });
      env.dev.actions.start();
      assert.equal(env.dev.getState().mode, 'gps');
      assert.equal(env.dev.getState().running, true);

      // 3. Switch directly to indoor via chkModeIndoor while outdoor GPS is running
      switchModeCheckbox(doc, 'chkModeIndoor');
      await new Promise((r) => setTimeout(r, 25));

      const afterSwitch = env.dev.getState();
      assert.equal(afterSwitch.mode, 'indoor');
      assert.equal(afterSwitch.running, false, 'Switching from running GPS without any prior indoor reference must pause gameplay instead of silently starting at (0,0)');
      assert.equal(doc.getElementById('startPromptCard').classList.contains('hidden'), false, 'Accessible indoor setup prompt must open when no valid indoor reference exists');

      // Movement while uncalibrated setup prompt is open must not advance player position
      const beforeSteps = { ...env.dev.getState().player };
      env.dev.sensors.walkIndoorSteps(3);
      assert.equal(env.dev.getState().player.x, beforeSteps.x);
      assert.equal(env.dev.getState().player.y, beforeSteps.y);

      // 6. Explicitly confirming fresh indoor centre start establishes a valid reliable session
      doc.getElementById('btnPresetRoom3').click();
      doc.getElementById('btnStartPromptIndoorGo').click();
      await new Promise((r) => setTimeout(r, 25));
      const fresh = env.dev.getState();
      assert.equal(fresh.mode, 'indoor');
      assert.equal(fresh.running, true);
      assert.equal(fresh.indoorTrackingConfidence, 'reliable');
      assert.equal(fresh.positionRecoveryOpen, false);
      assert.equal(fresh.player.x, 0);
      assert.equal(fresh.player.y, 0);

      // Verify btnIndoorMode in Settings also refuses to silently zero an unresolved indoor session
      env.dev.setPlayer({ x: 0.5, y: 0.7, heading: 30 });
      switchModeCheckbox(doc, 'chkModeOutdoor');
      await new Promise((r) => setTimeout(r, 25));
      doc.getElementById('btnIndoorMode').click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().mode, 'indoor');
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
      assert.ok(Math.abs(env.dev.getState().player.x - 0.5) < 0.01);
    } finally {
      env.cleanup();
    }
  });
});

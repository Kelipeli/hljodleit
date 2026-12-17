'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness');
const { IndoorPdrEngine } = require('../engine/pdr-motion.js');

function selectProfile(doc, value) {
  const sel = doc.getElementById('strideProfileSelect');
  sel.value = value;
  sel.dispatchEvent({ type: 'change', target: sel });
}

function selectAgeProfile(doc, value) {
  const sel = doc.getElementById('ageProfileSelect');
  sel.value = value;
  sel.dispatchEvent({ type: 'change', target: sel });
}

function setStrideSlider(doc, value) {
  const sl = doc.getElementById('strideSlider');
  sl.value = String(value);
  sl.dispatchEvent({ type: 'input', target: sl });
  sl.dispatchEvent({ type: 'change', target: sl });
}

function simulateControlledWalk(opts = {}) {
  const {
    steps = 10,
    baseStrideM = 0.50,
    adaptiveStride = true,
    stepPeriodMs = 560,
    amplitude = 2.4,
    hz = 60,
    polarity = 1,
    sensMode = 'medium'
  } = opts;
  const pdr = new IndoorPdrEngine();
  const dtMs = 1000 / hz;
  let nowMs = 1000;
  let detectedSteps = 0;
  let totalDist = 0;
  // Warm up stationary baseline (300ms)
  for (let i = 0; i < Math.round(300 / dtMs); i++) {
    nowMs += dtMs;
    pdr.update({
      nowMs,
      accWithGrav: { x: 0, y: 0, z: 9.81 * polarity },
      linAcc: { x: 0, y: 0, z: 0 },
      polaritySign: polarity,
      baseStrideM,
      adaptiveStride,
      sensMode
    });
  }
  const samplesPerStep = Math.max(8, Math.round(stepPeriodMs / dtMs));
  for (let s = 0; s < steps; s++) {
    for (let k = 0; k < samplesPerStep; k++) {
      nowMs += dtMs;
      const phase = (k / samplesPerStep) * Math.PI * 2;
      const vert = Math.sin(phase) * amplitude;
      const res = pdr.update({
        nowMs,
        accWithGrav: { x: 0, y: 0, z: (9.81 + vert) * polarity },
        linAcc: { x: 0, y: 0, z: vert * polarity },
        polaritySign: polarity,
        baseStrideM,
        adaptiveStride,
        sensMode
      });
      if (res.step) {
        detectedSteps += res.stepCount || 1;
        totalDist += res.strideM || baseStrideM;
      }
    }
  }
  // Flush pending step commit window (250ms stationary)
  for (let i = 0; i < Math.round(250 / dtMs); i++) {
    nowMs += dtMs;
    const res = pdr.update({
      nowMs,
      accWithGrav: { x: 0, y: 0, z: 9.81 * polarity },
      linAcc: { x: 0, y: 0, z: 0 },
      polaritySign: polarity,
      baseStrideM,
      adaptiveStride,
      sensMode
    });
    if (res.step) {
      detectedSteps += res.stepCount || 1;
      totalDist += res.strideM || baseStrideM;
    }
  }
  return { detectedSteps, totalDist, lastStrideM: pdr.lastStrideM };
}

describe('SoundSeekers 2.0 — Assignment 5B: Personal Stride Calibration & Movement Accuracy', () => {
  it('1, 2, 3 & 4. Personal calibration survives preset changes, age profile changes, and reload', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      // 1. Complete 5m calibration with 10 detected steps -> 0.50m personal calibration
      doc.getElementById('btnStrideCalStart').click();
      await new Promise((r) => setTimeout(r, 20));
      env.dev.sensors.walkIndoorSteps(10);
      doc.getElementById('btnStrideCalFinish').click();
      assert.equal(env.dev.getState().strideM, 0.50, '10 steps over 5m must calibrate to 0.50m');
      assert.equal(env.dev.getState().strideProfile, 'custom');
      assert.equal(env.dev.getState().personalStrideM, 0.50, 'personalStrideM must record 0.50m');
      assert.equal(env.dev.getState().personalStrideSource, 'calibrated');

      // 2. Select Adult preset -> stride becomes 0.66m, personalStrideM stays 0.50m -> return to Custom -> restores 0.50m!
      selectProfile(doc, 'adult');
      assert.equal(env.dev.getState().strideM, 0.66);
      assert.equal(env.dev.getState().personalStrideM, 0.50, 'Selecting Adult preset must preserve personalStrideM');
      selectProfile(doc, 'custom');
      assert.equal(env.dev.getState().strideM, 0.50, 'Returning to Custom must restore 0.50m personal calibration');
      assert.equal(doc.getElementById('strideSlider').value, '0.50');

      // Also verify Child Young (0.44m) -> Custom restores 0.50m
      selectProfile(doc, 'child_young');
      assert.equal(env.dev.getState().strideM, 0.44);
      selectProfile(doc, 'custom');
      assert.equal(env.dev.getState().strideM, 0.50);

      // 3. Changing age profiles must NOT destroy established personal calibration!
      selectAgeProfile(doc, 'under6');
      assert.equal(env.dev.getState().personalStrideM, 0.50, 'Switching to under6 must preserve personalStrideM');
      assert.equal(env.dev.getState().strideM, 0.50, 'Active custom personal stride must not be clobbered by under6 age switch');
      selectAgeProfile(doc, 'adult');
      assert.equal(env.dev.getState().personalStrideM, 0.50, 'Switching to adult must preserve personalStrideM');
      assert.equal(env.dev.getState().strideM, 0.50, 'Active custom personal stride must not be clobbered by adult age switch');

      // Even if player switches to a preset, changes age profile, and reloads, personalStrideM survives and Custom restores it!
      selectProfile(doc, 'adult');
      selectAgeProfile(doc, 'age6to12');
      assert.equal(env.dev.getState().personalStrideM, 0.50);

      // 4. Reload persistence
      const saved = Object.fromEntries(env.storage._map.entries());
      const reloaded = createGameEnv({ devSim: true, initialStorage: saved });
      try {
        assert.equal(reloaded.dev.getState().personalStrideM, 0.50, 'Reload must preserve personalStrideM');
        assert.equal(reloaded.dev.getState().personalStrideSource, 'calibrated');
        selectProfile(reloaded.document, 'custom');
        assert.equal(reloaded.dev.getState().strideM, 0.50, 'Selecting Custom after reload must restore 0.50m');
      } finally {
        reloaded.cleanup();
      }
    } finally {
      env.cleanup();
    }
  });

  it('5, 6, 7, 8 & 9. Manual custom adjustment, cancel, invalid rejection, repeated calibration, and min/max stride bounds', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      // 5. Manual custom adjustment updates personalStrideM and survives preset toggle
      setStrideSlider(doc, 0.58);
      assert.equal(env.dev.getState().strideM, 0.58);
      assert.equal(env.dev.getState().personalStrideM, 0.58);
      assert.equal(env.dev.getState().personalStrideSource, 'manual');
      selectProfile(doc, 'child_older');
      assert.equal(env.dev.getState().strideM, 0.52);
      selectProfile(doc, 'custom');
      assert.equal(env.dev.getState().strideM, 0.58);

      // 6. Cancelled calibration retains previous values
      doc.getElementById('btnStrideCalStart').click();
      await new Promise((r) => setTimeout(r, 20));
      env.dev.sensors.walkIndoorSteps(6);
      doc.getElementById('btnStrideCalCancel').click();
      assert.equal(env.dev.getState().strideM, 0.58, 'Cancelled calibration must retain previous strideM');
      assert.equal(env.dev.getState().personalStrideM, 0.58, 'Cancelled calibration must retain previous personalStrideM');

      // 7. Invalid calibrations (<3 steps, too few steps -> >0.85m, too many steps -> <0.32m) retain previous values
      doc.getElementById('btnStrideCalStart').click();
      await new Promise((r) => setTimeout(r, 20));
      env.dev.sensors.walkIndoorSteps(2);
      doc.getElementById('btnStrideCalFinish').click();
      assert.equal(env.dev.getState().strideM, 0.58, '<3 steps must be rejected');

      env.dev.sensors.walkIndoorSteps(2); // total 4 steps -> 1.25m > 0.85m
      doc.getElementById('btnStrideCalFinish').click();
      assert.equal(env.dev.getState().strideM, 0.58, 'Implausibly large stride (1.25m) must be rejected');
      doc.getElementById('btnStrideCalCancel').click();

      doc.getElementById('btnStrideCalStart').click();
      await new Promise((r) => setTimeout(r, 20));
      env.dev.sensors.walkIndoorSteps(18); // 5/18 = 0.28m < 0.32m
      doc.getElementById('btnStrideCalFinish').click();
      assert.equal(env.dev.getState().strideM, 0.58, 'Implausibly small stride (0.28m) must be rejected');
      doc.getElementById('btnStrideCalCancel').click();

      // 8. Repeated calibration updates personalStrideM cleanly (8 steps -> 0.63m, then 12 steps -> 0.42m)
      doc.getElementById('btnStrideCalStart').click();
      await new Promise((r) => setTimeout(r, 20));
      env.dev.sensors.walkIndoorSteps(8); // 5/8 = 0.625 -> 0.63m
      doc.getElementById('btnStrideCalFinish').click();
      assert.equal(env.dev.getState().strideM, 0.63);
      assert.equal(env.dev.getState().personalStrideM, 0.63);
      assert.equal(env.dev.getState().personalStrideSource, 'calibrated');

      doc.getElementById('btnStrideCalStart').click();
      await new Promise((r) => setTimeout(r, 20));
      env.dev.sensors.walkIndoorSteps(12); // 5/12 = 0.4167 -> 0.42m
      doc.getElementById('btnStrideCalFinish').click();
      assert.equal(env.dev.getState().strideM, 0.42);
      assert.equal(env.dev.getState().personalStrideM, 0.42);

      // 9. Min (0.32m) and max (0.85m) supported stride values via slider
      setStrideSlider(doc, 0.32);
      assert.equal(env.dev.getState().strideM, 0.32);
      assert.equal(env.dev.getState().personalStrideM, 0.32);
      setStrideSlider(doc, 0.85);
      assert.equal(env.dev.getState().strideM, 0.85);
      assert.equal(env.dev.getState().personalStrideM, 0.85);
    } finally {
      env.cleanup();
    }
  });

  it('10. Migrates legacy saved preferences and distinguishes automatic age defaults from personal calibration', () => {
    // 10a. Legacy custom user stride (0.57m) migrates into personalStrideM
    const envCustom = createGameEnv({
      devSim: true,
      initialStorage: {
        soundseekers_prefs_v1: JSON.stringify({
          prefsVersion: 3,
          ageProfile: 'age6to12',
          strideProfile: 'custom',
          strideM: 0.57
        })
      }
    });
    try {
      assert.equal(envCustom.dev.getState().strideM, 0.57);
      assert.equal(envCustom.dev.getState().personalStrideM, 0.57, 'Legacy custom stride must migrate into personalStrideM');
      selectProfile(envCustom.document, 'adult');
      assert.equal(envCustom.dev.getState().strideM, 0.66);
      selectProfile(envCustom.document, 'custom');
      assert.equal(envCustom.dev.getState().strideM, 0.57);
    } finally {
      envCustom.cleanup();
    }

    // 10b. Untouched automatic under6 default (0.38m) is NOT falsely treated as a personalized calibration
    const envUnder6 = createGameEnv({
      devSim: true,
      initialStorage: {
        soundseekers_prefs_v1: JSON.stringify({
          prefsVersion: 3,
          ageProfile: 'under6',
          strideProfile: 'custom',
          strideM: 0.38
        })
      }
    });
    try {
      assert.equal(envUnder6.dev.getState().strideM, 0.38);
      assert.equal(envUnder6.dev.getState().personalStrideM, null, 'Automatic under6 default must not masquerade as personalized calibration');
      // Switching to adult applies adult default 0.66m cleanly
      selectAgeProfile(envUnder6.document, 'adult');
      assert.equal(envUnder6.dev.getState().strideM, 0.66);
    } finally {
      envUnder6.cleanup();
    }
  });

  it('11 & 13. Evaluates fixed vs adaptive stride across walking cadences, intensities, short/long strides, 30/60/100Hz, and +1/-1 polarities', () => {
    // Fixed stride: 10 steps at 0.50m = 5.00m exactly
    const fixed10 = simulateControlledWalk({ steps: 10, baseStrideM: 0.50, adaptiveStride: false, stepPeriodMs: 560, amplitude: 2.4 });
    assert.equal(fixed10.detectedSteps, 10);
    assert.ok(Math.abs(fixed10.totalDist - 5.00) < 0.01, `Fixed stride 10x0.50m must equal 5.00m, got ${fixed10.totalDist.toFixed(3)}m`);

    // Adaptive stride scales monotonically with movement intensity (gentle < ordinary < stronger) while staying within [0.55x, 1.20x] baseStrideM
    const gentle = simulateControlledWalk({ steps: 10, baseStrideM: 0.50, adaptiveStride: true, stepPeriodMs: 600, amplitude: 1.4 });
    const ordinary = simulateControlledWalk({ steps: 10, baseStrideM: 0.50, adaptiveStride: true, stepPeriodMs: 560, amplitude: 2.4 });
    const stronger = simulateControlledWalk({ steps: 10, baseStrideM: 0.50, adaptiveStride: true, stepPeriodMs: 460, amplitude: 3.6 });
    assert.ok(gentle.detectedSteps >= 9, `Expected >=9 detected gentle steps, got ${gentle.detectedSteps}`);
    assert.equal(ordinary.detectedSteps, 10);
    assert.equal(stronger.detectedSteps, 10);
    const gentlePerStep = gentle.totalDist / gentle.detectedSteps;
    const ordinaryPerStep = ordinary.totalDist / ordinary.detectedSteps;
    const strongerPerStep = stronger.totalDist / stronger.detectedSteps;
    assert.ok(gentlePerStep < ordinaryPerStep && ordinaryPerStep < strongerPerStep,
      `Adaptive per-step stride should increase with intensity: gentle=${gentlePerStep.toFixed(3)}, ordinary=${ordinaryPerStep.toFixed(3)}, stronger=${strongerPerStep.toFixed(3)}`);
    assert.ok(gentlePerStep >= 0.50 * 0.55 - 0.01 && strongerPerStep <= 0.50 * 1.20 + 0.01);

    // Consistency across sampling rates (30, 60, 100 Hz) and both accelerometer polarities (+1, -1)
    for (const hz of [30, 60, 100]) {
      for (const polarity of [1, -1]) {
        const sim = simulateControlledWalk({ steps: 8, baseStrideM: 0.50, adaptiveStride: false, hz, polarity });
        assert.equal(sim.detectedSteps, 8, `Expected 8 steps at ${hz}Hz polarity=${polarity}, got ${sim.detectedSteps}`);
        assert.ok(Math.abs(sim.totalDist - 4.00) < 0.01);
      }
    }

    // Short (0.35m) and long (0.78m) personal strides scale proportionally
    const shortWalk = simulateControlledWalk({ steps: 10, baseStrideM: 0.35, adaptiveStride: true });
    const longWalk = simulateControlledWalk({ steps: 10, baseStrideM: 0.78, adaptiveStride: true });
    assert.equal(shortWalk.detectedSteps, 10);
    assert.equal(longWalk.detectedSteps, 10);
    assert.ok(longWalk.totalDist > shortWalk.totalDist * 2.0);
  });

  it('12, 14 & 15. Uses personal stride consistently in room mapping & gameplay without silently resizing mapped rooms, handles permission denial, and preserves Assignment 5A boundary protection', async () => {
    // 14. Sensor permission denial during stride calibration fails safely without overwriting strideM
    const envDeny = createGameEnv({ devSim: true, iosPermissionPrompt: true, iosMotionPerm: 'denied', iosOrientationPerm: 'denied' });
    try {
      const doc = envDeny.document;
      setStrideSlider(doc, 0.55);
      doc.getElementById('btnStrideCalStart').click();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(envDeny.dev.getState().strideM, 0.55, 'Permission denial must preserve strideM');
      assert.equal(envDeny.dev.getState().personalStrideM, 0.55, 'Permission denial must preserve personalStrideM');
    } finally {
      envDeny.cleanup();
    }

    // 12 & 15. Room mapping uses personal stride (fixed mode for deterministic exact check), changing stride later does NOT silently resize mapped room, and 5A boundary protection holds
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      const langSel = doc.getElementById('langSelect');
      langSel.value = 'en';
      langSel.dispatchEvent({ type: 'change', target: langSel });
      // Disable adaptive stride so each step equals exact personal stride (0.50m)
      const chkAdapt = doc.getElementById('chkAdaptiveStride');
      if (chkAdapt.checked) chkAdapt.click();

      doc.getElementById('btnStrideCalStart').click();
      await new Promise((r) => setTimeout(r, 20));
      env.dev.sensors.walkIndoorSteps(10);
      doc.getElementById('btnStrideCalFinish').click();
      assert.equal(env.dev.getState().strideM, 0.50);

      // Map a rectangular room: 8 steps (4.0m) x 6 steps (3.0m)
      doc.getElementById('btnWelcomePlayNow').click();
      doc.getElementById('btnStartPromptMapRoom').click();
      await new Promise((r) => setTimeout(r, 20));
      env.dev.sensors.setGyro(0);
      env.dev.sensors.walkIndoorSteps(8); // 4.0m
      doc.getElementById('btnRoomCorner2').click();
      env.dev.sensors.setGyro(90);
      env.dev.sensors.walkIndoorSteps(6); // 3.0m
      doc.getElementById('btnRoomFinish').click();
      await new Promise((r) => setTimeout(r, 20));

      const mapped = env.dev.getState().indoorRoom;
      assert.ok(Math.abs(mapped.lengthM - 4.0) < 0.05, `Expected 4.0m mapped length with 0.50m stride, got ${mapped.lengthM}`);
      assert.ok(Math.abs(mapped.widthM - 3.0) < 0.05, `Expected 3.0m mapped width with 0.50m stride, got ${mapped.widthM}`);

      // Changing personal stride after mapping MUST NOT silently resize the mapped room!
      setStrideSlider(doc, 0.70);
      assert.equal(env.dev.getState().indoorRoom.lengthM, mapped.lengthM, 'Changing stride must not silently resize mapped room length');
      assert.equal(env.dev.getState().indoorRoom.widthM, mapped.widthM, 'Changing stride must not silently resize mapped room width');

      // Start indoor hunt in mapped room and verify gameplay steps use 0.70m AND Assignment 5A Call Home boundary protection still holds!
      doc.getElementById('btnStartPromptIndoorSame').click();
      await new Promise((r) => setTimeout(r, 25));
      env.dev.actions.callHome();
      env.dev.sensors.setGyro(0);
      env.dev.sensors.walkIndoorSteps(4); // 4 * 0.70 = 2.80m > halfL (2.0m)
      assert.ok(env.dev.getState().player.y >= 2.0, `Expected gameplay steps to use 0.70m stride, got y=${env.dev.getState().player.y.toFixed(2)}`);
      assert.ok(/edge of your indoor play area|outside the play area|jaðri/i.test(env.dev.audio.inspect().lastSpokenText), 'Assignment 5A Call Home boundary protection must remain intact');
    } finally {
      env.cleanup();
    }
  });

  it('16. Distinguishes active personal calibration from automatic age defaults across repeated age-profile switches (5B.1 Bug 1)', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      // 1. Complete personal calibration with 10 steps -> 0.50m
      doc.getElementById('btnStrideCalStart').click();
      await new Promise((r) => setTimeout(r, 20));
      env.dev.sensors.walkIndoorSteps(10);
      doc.getElementById('btnStrideCalFinish').click();
      assert.equal(env.dev.getState().strideM, 0.50);
      assert.equal(env.dev.getState().personalStrideM, 0.50);
      assert.equal(env.dev.getState().strideActiveSource, 'calibrated');

      // 2. Select Adult stride preset -> 0.66m
      selectProfile(doc, 'adult');
      assert.equal(env.dev.getState().strideM, 0.66);
      assert.equal(env.dev.getState().strideActiveSource, 'preset');
      assert.equal(env.dev.getState().personalStrideM, 0.50);

      // 3. Change age profile to Under 6 -> automatic 0.38m age default
      selectAgeProfile(doc, 'under6');
      assert.equal(env.dev.getState().strideM, 0.38);
      assert.equal(env.dev.getState().strideActiveSource, 'age_default');
      assert.equal(env.dev.getState().personalStrideM, 0.50, 'Saved personal calibration must remain 0.50m');

      // 4. Change age profile back to Adult -> MUST apply 0.66m Adult default (NOT remain stuck at 0.38m!)
      selectAgeProfile(doc, 'adult');
      assert.equal(env.dev.getState().strideM, 0.66, 'Switching from Under 6 age default back to Adult must apply 0.66m');
      assert.equal(env.dev.getState().strideActiveSource, 'age_default');
      assert.equal(env.dev.getState().personalStrideM, 0.50);

      // Change age profile to 6-12 -> applies 0.52m default
      selectAgeProfile(doc, 'age6to12');
      assert.equal(env.dev.getState().strideM, 0.52);
      assert.equal(env.dev.getState().personalStrideM, 0.50);

      // 5. Select Custom -> restores saved 0.50m personal calibration, updates UI/ARIA and movement
      selectProfile(doc, 'custom');
      assert.equal(env.dev.getState().strideM, 0.50);
      assert.equal(env.dev.getState().strideActiveSource, 'calibrated');
      assert.equal(doc.getElementById('strideSlider').value, '0.50');
      assert.equal(doc.getElementById('strideVal').textContent, '0.50 m');
      assert.equal(doc.getElementById('strideSlider').getAttribute('aria-valuetext'), '0.50 m');

      // 6. Now that calibrated personal stride IS active, changing age profiles preserves 0.50m
      selectAgeProfile(doc, 'under6');
      assert.equal(env.dev.getState().strideM, 0.50, 'Active calibrated stride must be preserved when switching to under6');
      selectAgeProfile(doc, 'adult');
      assert.equal(env.dev.getState().strideM, 0.50, 'Active calibrated stride must be preserved when switching to adult');

      // Verify movement calculation uses the active 0.50m stride (with adaptive OFF)
      const chkAdapt = doc.getElementById('chkAdaptiveStride');
      if (chkAdapt.checked) chkAdapt.click();
      await env.dev.actions.enableIndoor(true);
      env.dev.sensors.setGyro(0);
      env.dev.sensors.walkIndoorSteps(2);
      assert.ok(Math.abs(env.dev.getState().player.y - 1.00) < 0.02, `Expected 2x0.50m = 1.00m movement, got ${env.dev.getState().player.y.toFixed(3)}m`);
    } finally {
      env.cleanup();
    }
  });

  it('17. Prevents false personal calibration migration when personalStrideM is explicitly null, and supports personal values equal to preset values (5B.1 Bug 2)', async () => {
    // 17a. Exact reproduction: no personal calibration -> select Adult -> select Custom without adjusting slider -> reload -> personalStrideM MUST stay null!
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      assert.equal(env.dev.getState().personalStrideM, null);
      assert.equal(env.dev.getState().personalStrideSource, null);

      selectProfile(doc, 'adult');
      assert.equal(env.dev.getState().strideM, 0.66);
      selectProfile(doc, 'custom');
      assert.equal(env.dev.getState().personalStrideM, null, 'Selecting Custom alone must not establish personalStrideM');
      assert.equal(env.dev.getState().personalStrideSource, null, 'Selecting Custom alone must not establish personalStrideSource');

      const saved = Object.fromEntries(env.storage._map.entries());
      const reloaded = createGameEnv({ devSim: true, initialStorage: saved });
      try {
        assert.equal(reloaded.dev.getState().personalStrideM, null, 'Reloading with explicit null personalStrideM must NOT fabricate a personal calibration');
        assert.equal(reloaded.dev.getState().personalStrideSource, null, 'Reloading with explicit null personalStrideSource must remain null');
        // Switching age profile after reload still applies age defaults cleanly
        selectAgeProfile(reloaded.document, 'under6');
        assert.equal(reloaded.dev.getState().strideM, 0.38);
        selectAgeProfile(reloaded.document, 'adult');
        assert.equal(reloaded.dev.getState().strideM, 0.66);
      } finally {
        reloaded.cleanup();
      }
    } finally {
      env.cleanup();
    }

    // 17b. Manual adjustment equal to a standard preset value (0.66m) IS a genuine manual personal calibration and survives reload & age changes
    const envEq = createGameEnv({ devSim: true });
    try {
      const doc = envEq.document;
      setStrideSlider(doc, 0.66);
      assert.equal(envEq.dev.getState().personalStrideM, 0.66);
      assert.equal(envEq.dev.getState().personalStrideSource, 'manual');
      assert.equal(envEq.dev.getState().strideActiveSource, 'manual');

      const saved = Object.fromEntries(envEq.storage._map.entries());
      const reloaded = createGameEnv({ devSim: true, initialStorage: saved });
      try {
        assert.equal(reloaded.dev.getState().personalStrideM, 0.66);
        assert.equal(reloaded.dev.getState().personalStrideSource, 'manual');
        assert.equal(reloaded.dev.getState().strideActiveSource, 'manual');
        selectAgeProfile(reloaded.document, 'under6');
        assert.equal(reloaded.dev.getState().strideM, 0.66, 'Manual personal value equal to preset must still be preserved across age changes');
      } finally {
        reloaded.cleanup();
      }
    } finally {
      envEq.cleanup();
    }
  });
});

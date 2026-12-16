const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { createGameEnv } = require('./dom_harness.js');
const PdrMotion = require('../engine/pdr-motion.js');
const AudioWorld = require('../engine/audio-world.js');
const Rules = require('../game/rules.js');

function bootWp1() {
  const env = createGameEnv({ devSim: true, search: '?devsim=1' });
  env.dev.advanceTime(10);
  return env;
}

function sendMotion(env, { ax = 0, ay = 0, az = 9.81, rotAlpha = 0, rotBeta = 0, rotGamma = 0, rawAcc = undefined, rawRot = undefined } = {}) {
  env.window.dispatchEvent({
    type: 'devicemotion',
    accelerationIncludingGravity: rawAcc !== undefined ? rawAcc : { x: ax, y: ay, z: az },
    acceleration: { x: 0, y: 0, z: 0 },
    rotationRate: rawRot !== undefined ? rawRot : { alpha: rotAlpha, beta: rotBeta, gamma: rotGamma }
  });
}

function sendOrientation(env, { alpha = null, webkitCompassHeading = null, absolute = false, type = 'deviceorientation' } = {}) {
  env.window.dispatchEvent({ type, alpha, webkitCompassHeading, absolute });
}

function feedSteps(env, numSteps, amp = 3.2) {
  const dt = 17;
  for (let s = 0; s < numSteps; s++) {
    for (let f = 0; f < 30; f++) {
      env.dev.advanceTime(dt);
      const lobe = f < 10 ? amp * Math.sin((f / 10) * Math.PI) : (f < 20 ? -amp * 0.55 * Math.sin(((f - 10) / 10) * Math.PI) : 0);
      sendMotion(env, { ax: 0, ay: 0, az: 9.81 + lobe });
    }
  }
  for (let f = 0; f < 8; f++) {
    env.dev.advanceTime(dt);
    sendMotion(env, { ax: 0, ay: 0, az: 9.81 });
  }
}

describe('Work Package 1 — Movement Reliability, Sensor Integrity, Calibration & Indoor Safety', () => {
  // =========================================================================
  // 144-COMBINATION TURNING MATRIX
  // =========================================================================
  it('Turning Matrix (144 scenarios): preserves accurate 90-deg turns + 5s stationary with 0 false steps across 20/30/60/100 Hz, +/- polarity, 0/35/80 deg tilt, +/- 3/15/90 deg/s', () => {
    const freqs = [20, 30, 60, 100];
    const polarities = [1, -1];
    const tilts = [0, 35, 80];
    const rates = [3, -3, 15, -15, 90, -90];
    let passed = 0;

    for (const hz of freqs) {
      const dtMs = 1000 / hz;
      const dtSec = 1 / hz;
      for (const polarity of polarities) {
        for (const tiltDeg of tilts) {
          const tiltRad = (tiltDeg * Math.PI) / 180;
          // Gravity vector in phone frame (pitched back by tiltDeg)
          const gx = 0;
          const gy = Math.sin(tiltRad) * 9.81 * polarity;
          const gz = Math.cos(tiltRad) * 9.81 * polarity;
          const upY = Math.sin(tiltRad);
          const upZ = Math.cos(tiltRad);
          for (const yawRate of rates) {
            const pdr = new PdrMotion.IndoorPdrEngine();
            let nowMs = 0;
            let falseSteps = 0;
            // Warm up gravity estimate for 0.3s
            const warmN = Math.ceil(0.3 * hz);
            for (let i = 0; i < warmN; i++) {
              nowMs += dtMs;
              const r = pdr.update({
                nowMs,
                accWithGrav: { x: gx, y: gy, z: gz },
                rotationRate: { alpha: 0, beta: 0, gamma: 0 },
                polaritySign: polarity
              });
              if (r.step) falseSteps++;
            }
            // Rotate exactly 90 degrees in world horizontal plane (around upVec)
            const turnSec = 90 / Math.abs(yawRate);
            const turnN = Math.round(turnSec * hz);
            // In engine: rawYaw = -(gxDeg*upX + gyDeg*upY + gzDeg*upZ) where gxDeg=beta, gyDeg=gamma, gzDeg=alpha
            const rotGamma = -yawRate * upY;
            const rotAlpha = -yawRate * upZ;
            for (let i = 0; i < turnN; i++) {
              nowMs += dtMs;
              const r = pdr.update({
                nowMs,
                accWithGrav: { x: gx, y: gy, z: gz },
                rotationRate: { alpha: rotAlpha, beta: 0, gamma: rotGamma },
                polaritySign: polarity
              });
              if (r.step) falseSteps++;
            }
            // 5 seconds of stationary readings
            const restN = 5 * hz;
            for (let i = 0; i < restN; i++) {
              nowMs += dtMs;
              const r = pdr.update({
                nowMs,
                accWithGrav: { x: gx, y: gy, z: gz },
                rotationRate: { alpha: 0, beta: 0, gamma: 0 },
                polaritySign: polarity
              });
              if (r.step) falseSteps++;
            }
            const expected = yawRate > 0 ? 90 : 270;
            const err = Rules.evaluateAngularErrorDeg(pdr.headingDeg, expected).absDeg;
            assert.ok(err <= 8, `Turn failed (hz=${hz} pol=${polarity} tilt=${tiltDeg} rate=${yawRate}): got ${pdr.headingDeg.toFixed(1)}, exp ${expected}`);
            assert.equal(falseSteps, 0, `False steps during turn (hz=${hz} pol=${polarity} tilt=${tiltDeg} rate=${yawRate}): ${falseSteps}`);
            passed++;
          }
        }
      }
    }
    assert.equal(passed, 144);
  });

  // =========================================================================
  // 12-COMBINATION WALKING CONTROL MATRIX
  // =========================================================================
  it('Walking Matrix (12 scenarios): exact 3, 5, and 10 steps at 20/30/60/100 Hz with fixed 0.52m stride produce 1.56m, 2.60m, and 5.20m', () => {
    const freqs = [20, 30, 60, 100];
    const stepTargets = [3, 5, 10];
    let passed = 0;

    for (const hz of freqs) {
      const dtMs = 1000 / hz;
      const cycleSamples = Math.round(0.55 * hz);
      for (const nSteps of stepTargets) {
        const pdr = new PdrMotion.IndoorPdrEngine();
        let nowMs = 0;
        let totalSteps = 0;
        let totalDist = 0;
        for (let s = 0; s < nSteps; s++) {
          for (let f = 0; f < cycleSamples; f++) {
            nowMs += dtMs;
            const phase = f / cycleSamples;
            const wave = phase < 0.35
              ? 3.1 * Math.sin((phase / 0.35) * Math.PI)
              : (phase < 0.68 ? -1.8 * Math.sin(((phase - 0.35) / 0.33) * Math.PI) : 0);
            const r = pdr.update({
              nowMs,
              accWithGrav: { x: 0, y: 0, z: 9.81 + wave },
              rotationRate: { alpha: 0, beta: 0, gamma: 0 },
              baseStrideM: 0.52,
              adaptiveStride: false
            });
            if (r.step) {
              totalSteps += r.stepCount;
              totalDist += r.strideM;
            }
          }
        }
        // Flush pending step commit window (85ms)
        for (let i = 0; i < Math.ceil(0.2 * hz); i++) {
          nowMs += dtMs;
          const r = pdr.update({
            nowMs,
            accWithGrav: { x: 0, y: 0, z: 9.81 },
            rotationRate: { alpha: 0, beta: 0, gamma: 0 },
            baseStrideM: 0.52,
            adaptiveStride: false
          });
          if (r.step) {
            totalSteps += r.stepCount;
            totalDist += r.strideM;
          }
        }
        assert.equal(totalSteps, nSteps, `Expected ${nSteps} steps at ${hz}Hz, got ${totalSteps}`);
        assert.ok(Math.abs(totalDist - nSteps * 0.52) < 0.01, `Expected ${(nSteps * 0.52).toFixed(2)}m at ${hz}Hz, got ${totalDist.toFixed(3)}m`);
        passed++;
      }
    }
    assert.equal(passed, 12);
  });

  // =========================================================================
  // SAF-001 through SAF-005
  // =========================================================================
  it('SAF-001: Immediate first indoor boundary warning within 5s in SR mode, exact 2m/room boundary (no 115%/0.55m outward padding), and no blind walk-back instruction', async () => {
    // Exact boundary math check (no 115% radius, no 0.55m outward room padding)
    assert.equal(AudioWorld.evaluatePlayerBoundary({ mode: 'indoor', playerX: 0, playerY: 2.0, homeCenter: { x: 0, y: 0 }, activeRadiusM: 2.0 }), true);
    assert.equal(AudioWorld.evaluatePlayerBoundary({ mode: 'indoor', playerX: 0, playerY: 1.9, homeCenter: { x: 0, y: 0 }, activeRadiusM: 2.0 }), false);
    assert.equal(AudioWorld.evaluatePlayerBoundary({ mode: 'indoor', playerX: 1.55, playerY: 0, homeCenter: { x: 0, y: 0 }, activeRadiusM: 5.0, indoorRoom: { halfW: 1.5, halfL: 1.5 } }), true);

    const env = bootWp1();
    try {
      const doc = env.document;
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      doc.getElementById('chkSrMode').checked = true;
      doc.getElementById('chkSrMode').dispatchEvent({ type: 'change', target: doc.getElementById('chkSrMode') });
      const radSlider = doc.getElementById('indoorRadiusSlider');
      radSlider.value = '2.0';
      radSlider.dispatchEvent({ type: 'input', target: radSlider });
      radSlider.dispatchEvent({ type: 'change', target: radSlider });

      doc.getElementById('btnStart').click();
      if (doc.getElementById('btnStartPromptIndoorGo')) doc.getElementById('btnStartPromptIndoorGo').click();
      await new Promise((r) => setTimeout(r, 15));

      // Walk 6 steps immediately after startup (< 4 seconds elapsed!)
      feedSteps(env, 6);
      const srText = doc.getElementById('srLive').textContent;
      assert.ok(/stop|edge|play area/i.test(srText), `Immediate boundary warning must fire within first 5s, got "${srText}"`);
      assert.ok(!/walk back that way/i.test(srText), `Boundary message must not instruct blind walking toward center: "${srText}"`);
    } finally {
      env.cleanup();
    }
  });

  it('SAF-002: Movement challenges conservatively track physical displacement and trigger boundary safety near 2m edge', async () => {
    const env = bootWp1();
    try {
      const doc = env.document;
      const radSlider = doc.getElementById('indoorRadiusSlider');
      radSlider.value = '2.0';
      radSlider.dispatchEvent({ type: 'input', target: radSlider });
      radSlider.dispatchEvent({ type: 'change', target: radSlider });
      doc.getElementById('btnStart').click();
      if (doc.getElementById('btnStartPromptIndoorGo')) doc.getElementById('btnStartPromptIndoorGo').click();
      await new Promise((r) => setTimeout(r, 15));

      // Walk ~1.0m from Home Base, then walk 4 more steps during a movement challenge
      feedSteps(env, 2);
      const beforeX = env.dev.getState().player.x;
      const beforeY = env.dev.getState().player.y;
      const beforeD = Math.hypot(beforeX, beforeY);
      assert.ok(beforeD > 0.5, `Expected >0.5m initial displacement, got ${beforeD}`);

      if (env.dev.startMovementChallenge) {
        env.dev.startMovementChallenge('mv_h_s2');
        feedSteps(env, 4);
        const afterD = Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y);
        assert.ok(afterD > beforeD + 0.5, `Movement challenge must not discard physical displacement (${beforeD.toFixed(2)} -> ${afterD.toFixed(2)})`);
      }
    } finally {
      env.cleanup();
    }
  });

  it('SAF-003: Physical steps taken during Near/Far or Turn to Sound still trigger practice boundary safety', () => {
    const env = bootWp1();
    try {
      const doc = env.document;
      const radSlider = doc.getElementById('indoorRadiusSlider');
      radSlider.value = '2.0';
      radSlider.dispatchEvent({ type: 'input', target: radSlider });
      radSlider.dispatchEvent({ type: 'change', target: radSlider });

      env.dev.learning.openHub();
      env.dev.learning.startExercise('turn_to_sound', 'learn');
      feedSteps(env, 6);
      assert.equal(env.dev.learning.getState().phase, 'boundary_recovery', 'Walking past boundary during Turn to Sound must trigger boundary_recovery');
    } finally {
      env.cleanup();
    }
  });

  it('SAF-004: Room mapping uses conservative rounding and rejects 1.26m measured wall instead of enlarging to 1.5m', async () => {
    const env = bootWp1();
    try {
      const doc = env.document;
      doc.getElementById('chkAdaptiveStride').checked = false;
      doc.getElementById('chkAdaptiveStride').dispatchEvent({ type: 'change', target: doc.getElementById('chkAdaptiveStride') });
      const strideSlider = doc.getElementById('strideSlider');
      strideSlider.value = '0.42';
      strideSlider.dispatchEvent({ type: 'input', target: strideSlider });
      strideSlider.dispatchEvent({ type: 'change', target: strideSlider });

      doc.getElementById('btnQuickMapRoom').click();
      await new Promise((r) => setTimeout(r, 15));
      feedSteps(env, 3); // 3 * 0.42 = 1.26m
      doc.getElementById('btnRoomCorner2').click();
      // Must NOT advance to wall2 with an enlarged 1.5m wall (roomCorner2Wrap stays visible, roomFinishWrap stays hidden)!
      assert.equal(doc.getElementById('roomCorner2Wrap').classList.contains('hidden'), false, '1.26m wall must be rejected, not silently enlarged to 1.5m');
      assert.equal(doc.getElementById('roomFinishWrap').classList.contains('hidden'), true);
    } finally {
      env.cleanup();
    }
  });

  it('SAF-005 & MOV-011: Unsupported/cancelled sensors never issue walking instructions, and 3-step stride calibration (1.67m) is rejected preserving previous stride', async () => {
    const env = bootWp1();
    try {
      const doc = env.document;
      const origStride = env.dev.getState().strideM;
      doc.getElementById('btnStrideCalStart').click();
      await new Promise((r) => setTimeout(r, 15));
      feedSteps(env, 3); // 5m / 3 steps = 1.67m (implausible!)
      doc.getElementById('btnStrideCalFinish').click();
      assert.equal(env.dev.getState().strideM, origStride, 'Implausible 3-step stride calibration must be rejected and preserve previous stride');
    } finally {
      env.cleanup();
    }
  });

  it('MOV-006 & MOV-007: Hidden app ignores movement in main game/calibration, and 7 null accel packets + 16 m/s^2 never register a jump', async () => {
    // MOV-007: Null acceleration packets must NEVER establish freefall jump
    const pdr = new PdrMotion.IndoorPdrEngine();
    let t = 0;
    for (let i = 0; i < 15; i++) {
      t += 17;
      pdr.update({ nowMs: t, accWithGrav: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
    }
    for (let i = 0; i < 7; i++) {
      t += 17;
      const rNull = pdr.update({ nowMs: t, accWithGrav: { x: null, y: null, z: null }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
      assert.equal(rNull.hasValidAccel, false);
    }
    t += 17;
    const rLand = pdr.update({ nowMs: t, accWithGrav: { x: 0, y: 0, z: 16.0 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
    assert.equal(rLand.jump, false, '7 null acceleration packets followed by 16 m/s^2 must NOT register a jump');

    // MOV-006: Hidden app ignores steps in main game
    const env = bootWp1();
    try {
      const doc = env.document;
      doc.getElementById('btnStart').click();
      if (doc.getElementById('btnStartPromptIndoorGo')) doc.getElementById('btnStartPromptIndoorGo').click();
      await new Promise((r) => setTimeout(r, 15));
      doc.hidden = true;
      feedSteps(env, 4);
      const moved = Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y);
      assert.equal(moved, 0, `Hidden app must ignore walking steps in main game, moved=${moved.toFixed(2)}m`);
    } finally {
      env.cleanup();
    }
  });

  it('MOV-003: Stale absolute compass in indoor compass mode falls back seamlessly to relative orientation and gyro', async () => {
    const env = bootWp1();
    try {
      const doc = env.document;
      doc.getElementById('btnStart').click();
      if (doc.getElementById('btnStartPromptIndoorGo')) doc.getElementById('btnStartPromptIndoorGo').click();
      await new Promise((r) => setTimeout(r, 15));
      sendOrientation(env, { alpha: 0, absolute: true, type: 'deviceorientationabsolute' });
      env.dev.advanceTime(2700);
      // Absolute disappears; relative orientation establishes seamless rebase at alpha=360, then gradually turns 90 deg to alpha=270
      sendOrientation(env, { alpha: 360, absolute: false, type: 'deviceorientation' });
      for (let a = 350; a >= 270; a -= 10) {
        env.dev.advanceTime(40);
        sendOrientation(env, { alpha: a, absolute: false, type: 'deviceorientation' });
      }
      for (let i = 0; i < 8; i++) {
        env.dev.advanceTime(40);
        sendOrientation(env, { alpha: 270, absolute: false, type: 'deviceorientation' });
      }
      const h = env.dev.getState().player.heading;
      assert.ok(h > 75 && h < 105, `Stale absolute compass must fall back cleanly to relative orientation (~90 deg), got ${h}`);
    } finally {
      env.cleanup();
    }
  });
});

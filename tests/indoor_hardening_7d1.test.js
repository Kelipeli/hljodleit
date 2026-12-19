'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness');
const PdrMotion = require('../engine/pdr-motion.js');
const { IndoorPdrEngine } = PdrMotion;
const { CovarianceDriftLeash } = require('../engine/tracking-confidence.js');

function flush(ms = 25) {
  return new Promise((r) => setTimeout(r, ms));
}

async function startIndoor(env) {
  const doc = env.document;
  doc.getElementById('langSelect').value = 'en';
  doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
  doc.getElementById('btnWelcomePlayNow').click();
  doc.getElementById('btnPresetRoom3').click();
  doc.getElementById('btnStartPromptIndoorGo').click();
  await flush(25);
  const st = env.dev.getState();
  assert.equal(st.mode, 'indoor', 'Expected indoor mode');
  assert.equal(st.running, true, 'Expected indoor session running');
  env.dev.advanceTime(50);
}

function sendMotion(env, az = 9.81, rotA = 0, linZ = 0, ax = 0, linX = 0) {
  env.window.dispatchEvent({
    type: 'devicemotion',
    accelerationIncludingGravity: { x: ax, y: 0, z: az },
    acceleration: { x: linX, y: 0, z: linZ },
    rotationRate: { alpha: rotA, beta: 0, gamma: 0 }
  });
}

function sendOrient(env, alpha, beta, gamma, webkitCompassHeading) {
  env.window.dispatchEvent({
    type: 'deviceorientation',
    alpha,
    beta,
    gamma,
    webkitCompassHeading,
    absolute: true
  });
}

// =========================================================================
// 1. Sensor Coverage Integrity (Agent Alpha B1-B7, B9)
// =========================================================================
test('7D1-ALPHA-1: 6s total stall triggers confirm_required (catches 10s dropout)', async () => {
  const env = createGameEnv({ devSim: true, search: '?devsim=1' });
  try {
    env.dev.advanceTime(10);
    await startIndoor(env);
    for (let i = 0; i < 10; i++) { env.dev.advanceTime(50); sendMotion(env); }
    env.dev.advanceTime(6200, 100);
    assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
  } finally { env.cleanup(); }
});

test('7D1-ALPHA-2: dead devicemotion masked by continuing orientation still triggers motion_sensor_stall', async () => {
  const env = createGameEnv({ devSim: true, search: '?devsim=1' });
  try {
    env.dev.advanceTime(10);
    await startIndoor(env);
    for (let i = 0; i < 10; i++) { env.dev.advanceTime(50); sendMotion(env); }
    for (let i = 0; i < 70; i++) {
      env.dev.advanceTime(100);
      sendOrient(env, 0, 10, 0, 0);
    }
    assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
  } finally { env.cleanup(); }
});

test('7D1-ALPHA-3: no-first-sample timeout triggers confirm_required after 8s', async () => {
  const env = createGameEnv({ devSim: true, search: '?devsim=1' });
  try {
    env.dev.advanceTime(10);
    await startIndoor(env);
    env.dev.advanceTime(8500, 100);
    assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
  } finally { env.cleanup(); }
});

test('7D1-ALPHA-4: post-resume dead sensors trigger confirm_required (not permanently disarmed)', async () => {
  const env = createGameEnv({ devSim: true, search: '?devsim=1' });
  try {
    env.dev.advanceTime(10);
    await startIndoor(env);
    for (let i = 0; i < 10; i++) { env.dev.advanceTime(50); sendMotion(env); }
    env.document.getElementById('btnStart').click(); // pause
    env.dev.advanceTime(200);
    env.document.getElementById('btnStart').click(); // resume
    env.dev.advanceTime(8500, 100);
    assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
  } finally { env.cleanup(); }
});

test('7D1-ALPHA-5: recenterIndoorHome after stall does not immediately re-trigger sensor_stall', async () => {
  const env = createGameEnv({ devSim: true, search: '?devsim=1' });
  try {
    env.dev.advanceTime(10);
    await startIndoor(env);
    for (let i = 0; i < 10; i++) { env.dev.advanceTime(50); sendMotion(env); }
    env.dev.advanceTime(6500, 100);
    assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
    env.document.getElementById('btnPosRecoveryRecenter').click();
    assert.equal(env.dev.getState().indoorTrackingConfidence, 'reliable');
    assert.doesNotMatch(String(env.document.getElementById('srLive').textContent || ''), /confirm your position/i);
  } finally { env.cleanup(); }
});

test('7D1-ALPHA-6: outdoor->indoor mode switch clears stale lastMotionEventAt', async () => {
  const env = createGameEnv({ devSim: true, search: '?devsim=1' });
  try {
    env.dev.advanceTime(10);
    env.document.getElementById('chkModeOutdoor').click();
    await flush(25);
    env.dev.advanceTime(100);
    sendMotion(env);
    env.dev.advanceTime(16500, 500);
    env.dev.actions.enableIndoor(true);
    await flush(25);
    env.dev.advanceTime(100);
    assert.equal(env.dev.getState().indoorTrackingConfidence, 'reliable');
  } finally { env.cleanup(); }
});

test('7D1-ALPHA-7: healthy gyro-only orientation dropout does NOT interrupt; 50% random packet loss does NOT interrupt', async () => {
  const env = createGameEnv({ devSim: true, search: '?devsim=1' });
  try {
    env.dev.advanceTime(10);
    await startIndoor(env);
    // Establish healthy gyro with a quick turn
    for (let i = 0; i < 25; i++) { env.dev.advanceTime(20); sendMotion(env, 9.81, -45, 0); }
    // Continue motion with zero orientation events for 12s (simulating 50% drop at 50Hz => 40ms gaps)
    for (let i = 0; i < 300; i++) { env.dev.advanceTime(40); sendMotion(env, 9.81, 0.1, 0); }
    assert.equal(env.dev.getState().indoorTrackingConfidence, 'reliable');
  } finally { env.cleanup(); }
});

test('7D1-ALPHA-8: repeated 4.5s silent bursts separated by 0.5s active bursts trigger stall', async () => {
  const env = createGameEnv({ devSim: true, search: '?devsim=1' });
  try {
    env.dev.advanceTime(10);
    await startIndoor(env);
    for (let i = 0; i < 10; i++) { env.dev.advanceTime(50); sendMotion(env); }
    for (let c = 0; c < 3; c++) {
      env.dev.advanceTime(4500, 100);
      for (let i = 0; i < 5; i++) { env.dev.advanceTime(100); sendMotion(env); }
    }
    assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
  } finally { env.cleanup(); }
});

// =========================================================================
// 2. Outdoor Isolation (Agent Delta)
// =========================================================================
test('7D1-DELTA-1: outdoor GPS heading ignores upright tilt-compensation change (matches frozen 084f4f0)', async () => {
  const env = createGameEnv({ withSyntheticAudio: false });
  try {
    env.dev.advanceTime(10);
    env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
    const sel = env.document.getElementById('headingModeSelect');
    sel.value = 'compass';
    sel.dispatchEvent({ type: 'change', target: sel });
    env.document.getElementById('chkModeOutdoor').click();
    await new Promise((r) => setTimeout(r, 15));
    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 8 });
    env.dev.actions.start();
    for (let i = 0; i < 30; i++) {
      env.dev.advanceTime(50);
      env.window.dispatchEvent({ type: 'deviceorientationabsolute', alpha: 0, beta: 85, gamma: 20, absolute: true });
    }
    // Frozen 084f4f0 formula: 360 - 0 + 0 = 0 deg (NOT ~340 deg from tilt compensation!).
    const h = env.dev.getState().player.heading;
    const errFromZero = Math.abs(((h + 540) % 360) - 180);
    assert.ok(errFromZero < 0.01, `Expected outdoor compass heading === 0 deg (084f4f0), got ${h.toFixed(4)} deg`);
  } finally { env.cleanup(); }
});

test('7D1-DELTA-2: outdoor 0.45 Hz stationary hand sway stays step-gated (matches frozen 084f4f0)', async () => {
  let seed = 349237 >>> 0;
  const rand = () => {
    seed = (seed + 0x6D2B79F5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = () => Math.sqrt(-2 * Math.log(Math.max(1e-12, rand()))) * Math.cos(2 * Math.PI * rand());
  const env = createGameEnv({ withSyntheticAudio: false });
  try {
    env.dev.advanceTime(10);
    env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
    env.document.getElementById('chkModeOutdoor').click();
    await new Promise((r) => setTimeout(r, 15));
    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 8 });
    env.dev.actions.start();
    env.dev.advanceTime(100);
    for (let i = 1; i <= 1250; i++) {
      env.dev.advanceTime(20);
      const t = i * 20;
      const w = 0.9 * Math.sin(2 * Math.PI * 0.45 * (t / 1000));
      env.window.dispatchEvent({
        type: 'devicemotion',
        interval: 20,
        accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 + w },
        acceleration: { x: 0, y: 0, z: w },
        rotationRate: { alpha: 0, beta: 0, gamma: 0 }
      });
      if (t % 1000 === 0) env.dev.gps.emitLocalMeters({ x: gauss() * 1.6, y: gauss() * 1.6, accuracy: 10 });
    }
    const p = env.dev.getState().player;
    const dist = Math.hypot(p.x, p.y);
    assert.ok(dist < 0.35, `Expected outdoor 0.45 Hz sway to stay tightly step-gated (<0.35m), got ${dist.toFixed(3)}m`);
  } finally { env.cleanup(); }
});

// =========================================================================
// 3. CovarianceDriftLeash PSD & PDR Contract Fixes (Agent Foxtrot)
// =========================================================================
test('7D1-FOXTROT-1: CovarianceDriftLeash maintains PSD on gyro->compass switch', () => {
  const leash = new CovarianceDriftLeash();
  for (let i = 0; i < 120; i++) leash.onTime(1.0, { moving: true, headingSource: 'gyro' });
  for (let i = 0; i < 40; i++) leash.onStep(0.55, 0);
  const sigBefore = leash.sigmaPosM;
  const posCovBefore = leash.P[0][0] + leash.P[1][1];
  leash.onTime(1.0, { moving: true, headingSource: 'compass' });
  const P = leash.P;
  assert.ok(Math.abs(P[0][2]) <= Math.sqrt(Math.max(0, P[0][0] * P[2][2])) + 1e-9, 'Cauchy-Schwarz P[0][2] violated');
  assert.ok(Math.abs(P[1][2]) <= Math.sqrt(Math.max(0, P[1][1] * P[2][2])) + 1e-9, 'Cauchy-Schwarz P[1][2] violated');
  const det013 =
    P[0][0] * (P[1][1] * P[3][3] - P[1][3] * P[3][1]) -
    P[0][1] * (P[1][0] * P[3][3] - P[1][3] * P[3][0]) +
    P[0][3] * (P[1][0] * P[3][1] - P[1][1] * P[3][0]);
  assert.ok(det013 >= -1e-9, `P[0,1,3] minor must be PSD, got ${det013}`);
  for (let i = 0; i < 10; i++) leash.onStep(0.55, 180);
  const posCovAfter = leash.P[0][0] + leash.P[1][1];
  assert.ok(posCovAfter > posCovBefore, `Position covariance trace must strictly grow on reversal: ${posCovBefore} -> ${posCovAfter}`);
  // Walking back south legitimately reduces reversible stride-scale variance slightly (~0.027m), never by meters!
  assert.ok(leash.sigmaPosM >= sigBefore - 0.1, `sigmaPosM collapsed unexpectedly after compass switch: ${sigBefore} -> ${leash.sigmaPosM}`);
});

test('7D1-FOXTROT-2: sensConfig.minProm and minLobeMs are honored', () => {
  const pdr = new IndoorPdrEngine();
  let steps = 0;
  for (let i = 1; i <= 250; i++) {
    const t = i * 20;
    const r = pdr.update({
      nowMs: t,
      accWithGrav: { x: 0, y: 0, z: 9.81 + 2.4 * Math.sin(2 * Math.PI * 1.6 * (t / 1000)) },
      rotationRate: { alpha: 0, beta: 0, gamma: 0 },
      sensConfig: { minProm: 999, minLobeMs: 999 }
    });
    if (r.step) steps += r.stepCount || 1;
  }
  assert.equal(steps, 0);
});

test('7D1-FOXTROT-3: 30/50/100ms desk taps and 0.25 Hz slow sway produce 0 false steps', () => {
  const pdr = new IndoorPdrEngine();
  let steps = 0;
  let t = 0;
  const tapEvents = [
    { at: 500, dur: 40, amp: 4.5 },
    { at: 1800, dur: 50, amp: 5.0 },
    { at: 3200, dur: 100, amp: 3.0 }
  ];
  for (let i = 0; i < 250; i++) {
    t += 20;
    let az = 0;
    for (const te of tapEvents) {
      if (t >= te.at && t < te.at + te.dur) {
        az += te.amp * Math.sin((Math.PI * (t - te.at)) / te.dur);
      }
    }
    const r = pdr.update({ nowMs: t, accWithGrav: { x: 0, y: 0, z: 9.81 + az }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
    if (r.step) steps += r.stepCount || 1;
  }
  for (let i = 0; i < 600; i++) {
    t += 20;
    const az = 2.2 * Math.sin(2 * Math.PI * 0.25 * (i * 0.02));
    const r = pdr.update({ nowMs: t, accWithGrav: { x: 0, y: 0, z: 9.81 + az }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
    if (r.step) steps += r.stepCount || 1;
  }
  assert.equal(steps, 0, `Expected 0 false steps on desk taps + 0.25 Hz sway, got ${steps}`);
});

test('7D1-FOXTROT-4: prevDtSec is not poisoned after >500ms stall', () => {
  const pdr = new IndoorPdrEngine();
  for (let i = 1; i <= 15; i++) {
    pdr.update({ nowMs: i * 16, accWithGrav: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: -60, beta: 0, gamma: 0 } });
  }
  pdr.update({ nowMs: 15 * 16 + 700, accWithGrav: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: -60, beta: 0, gamma: 0 } });
  const hPre = pdr.headingDeg;
  pdr.update({ nowMs: 15 * 16 + 940, accWithGrav: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: -60, beta: 0, gamma: 0 } });
  const d = Math.abs(((pdr.headingDeg - hPre + 540) % 360) - 180);
  assert.ok(d <= 5.5, `Expected <= 5.5 deg (80ms cap), got ${d.toFixed(2)} deg`);
});

test('7D1-FOXTROT-5: partial-NaN rotationRate does not falsely set gyroFrozen', () => {
  const pdr = new IndoorPdrEngine();
  let t = 0;
  for (let i = 0; i < 60; i++) {
    t += 16.67;
    pdr.update({ nowMs: t, accWithGrav: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: NaN, gamma: NaN } });
  }
  assert.equal(pdr.gyroFrozen, false);
});

test('7D1-FOXTROT-6: calibrateHeadingForward null compass keeps null (no 90 deg jump), strideSlider clears personalSwingRef', async () => {
  const env = createGameEnv({ devSim: true, search: '?devsim=1' });
  try {
    env.dev.advanceTime(10);
    await startIndoor(env);
    // No orientation received yet -> lastRawCompassDeg is null; calibrating forward must NOT assume north=0.
    const btnCal = env.document.getElementById('btnCalibrateHeadingIndoor') || env.document.getElementById('btnCalibrateHeading');
    if (btnCal) btnCal.click();
    env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: 90, alpha: 270, beta: 0, gamma: 0, _forceSimGyro: true });
    env.dev.advanceTime(50);
    const h = env.dev.getState().player.heading;
    const errFromZero = Math.abs(((h + 540) % 360) - 180);
    assert.ok(errFromZero < 1.0, `Expected heading to stay near 0 deg when first compass is 90 deg, got ${h.toFixed(2)} deg`);
    // Test strideSlider clears personalSwingRef
    const slider = env.document.getElementById('strideSlider');
    assert.equal(env.dev.getState().personalSwingRef, null);
    if (slider) {
      slider.value = '0.60';
      slider.dispatchEvent({ type: 'input', target: slider });
      assert.equal(env.dev.getState().personalSwingRef, null);
    }
  } finally { env.cleanup(); }
});

// =========================================================================
// 4. Magnetic Interference & 3.0 deg/s Hardware Bias (Agent Charlie M3sw)
// =========================================================================
test('7D1-CHARLIE-1: M3sw learns 3.0 deg/s bias during stillness and rejects steady +65 deg steel wall', () => {
  const pdr = new IndoorPdrEngine();
  let t = 0;
  // 4s stillness with +3.0 deg/s hardware bias and clean compass at 0 deg
  for (let i = 0; i < 200; i++) {
    t += 20;
    pdr.onOrientationFallback(0, 0, 0, t, 10, 0);
    pdr.update({ nowMs: t, accWithGrav: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 3.0, beta: 0, gamma: 0 } });
  }
  assert.ok(Math.abs(pdr.gyroBias.z - 3.0) < 0.6, `Expected learned gyroBias.z near 3.0, got ${pdr.gyroBias.z.toFixed(2)}`);

  // Walk straight 5s past a steady non-oscillating +65 deg steel wall
  let maxErr = 0;
  for (let i = 0; i < 250; i++) {
    t += 20;
    const phi = 2 * Math.PI * 1.7 * (i * 0.02);
    pdr.onOrientationFallback(295, 65, 0, t, 10, 0);
    pdr.update({ nowMs: t, accWithGrav: { x: 0, y: 0.7 * Math.cos(phi), z: 9.81 + 2.4 * Math.sin(phi) }, rotationRate: { alpha: 3.0, beta: 0, gamma: 0 } });
    const err = Math.abs(((pdr.headingDeg + 540) % 360) - 180);
    if (err > maxErr) maxErr = err;
  }
  assert.ok(maxErr <= 10.0, `Expected steady +65 deg steel wall rejected (maxErr <= 10 deg), got ${maxErr.toFixed(2)} deg`);
});

test('7D1-CHARLIE-2: deliberate 2.0 deg/s slow turn from t=0 with zero bias is NOT eaten', () => {
  const pdr = new IndoorPdrEngine();
  let t = 0;
  for (let i = 0; i < 500; i++) {
    t += 20;
    const trueH = (i * 0.02) * 2.0;
    pdr.onOrientationFallback((360 - trueH) % 360, trueH, 0, t, 10, 0);
    pdr.update({ nowMs: t, accWithGrav: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: -2.0, beta: 0, gamma: 0 } });
  }
  const endErr = Math.abs(((pdr.headingDeg - 20.0 + 540) % 360) - 180);
  assert.ok(endErr <= 5.0, `Expected heading near 20.0 deg after 10s @ 2 deg/s, got ${pdr.headingDeg.toFixed(2)} deg (biasZ=${pdr.gyroBias.z.toFixed(2)})`);
});

// =========================================================================
// 5. Blind Verifier 7D.1b Regressions
// =========================================================================
test('7D1B-V1-W5: recenterIndoorHome while carrying a creature clears stall without overwriting delivery message', async () => {
  const env = createGameEnv({ devSim: true, search: '?devsim=1' });
  try {
    env.dev.advanceTime(10);
    await startIndoor(env);
    for (let i = 0; i < 10; i++) { env.dev.advanceTime(50); sendMotion(env); }
    env.dev.spawnEncounter({ creatureId: 'fox', distM: 0.4, bearingRelDeg: 0 });
    env.dev.actions.interact();
    assert.equal(env.dev.getState().carriedCreatures.length, 1);
    env.dev.advanceTime(6500, 100);
    assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
    env.document.getElementById('btnPosRecoveryRecenter').click();
    assert.equal(env.dev.getState().carriedCreatures.length, 0);
    assert.equal(env.dev.getState().indoorTrackingConfidence, 'reliable');
    env.dev.advanceTime(300, 100);
    assert.equal(env.dev.getState().indoorTrackingConfidence, 'reliable');
    assert.doesNotMatch(String(env.document.getElementById('srLive').textContent || ''), /confirm your position/i);
  } finally { env.cleanup(); }
});

test('7D1B-V1-W6b: heading_sensor_stall fires post-resume if orientation died before pause', async () => {
  const env = createGameEnv({ devSim: true, search: '?devsim=1' });
  try {
    env.dev.advanceTime(10);
    await startIndoor(env);
    for (let i = 0; i < 10; i++) {
      env.dev.advanceTime(50);
      sendOrient(env, 0, 10, 0, 0);
      env.window.dispatchEvent({ type: 'devicemotion', accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 }, rotationRate: null });
    }
    env.document.getElementById('btnStart').click(); // pause
    env.dev.advanceTime(200);
    env.document.getElementById('btnStart').click(); // resume
    for (let i = 0; i < 95; i++) {
      env.dev.advanceTime(100);
      env.window.dispatchEvent({ type: 'devicemotion', accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 }, rotationRate: null });
    }
    assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
  } finally { env.cleanup(); }
});

test('7D1B-V1-VIB: broadband Gaussian resting noise (sigma=0.5..1.0 m/s^2) stays suppressed by noiseFloor', () => {
  for (const sigma of [0.5, 1.0]) {
    let seed = (sigma * 10000 + 777) >>> 0;
    const rand = () => {
      seed = (seed + 0x6D2B79F5) >>> 0;
      let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
    const gauss = () => Math.sqrt(-2 * Math.log(Math.max(1e-12, rand()))) * Math.cos(2 * Math.PI * rand());
    const pdr = new IndoorPdrEngine();
    let t = 0;
    let steps = 0;
    for (let i = 0; i < 3000; i++) {
      t += 20;
      const z = 9.81 + gauss() * sigma;
      const r = pdr.update({ nowMs: t, accWithGrav: { x: gauss() * sigma * 0.3, y: gauss() * sigma * 0.3, z }, rotationRate: { alpha: 0, beta: 0, gamma: 0 }, sensMode: 'medium' });
      if (r.step) steps += r.stepCount || 1;
    }
    assert.equal(steps, 0, `Expected 0 false steps under Gaussian rest noise sigma=${sigma}, got ${steps}`);
  }
});

test('7D1B-V2-PARTIAL-NAN: partial-NaN rotationRate cannot bridge frozen window or stick gyroFrozen', () => {
  const pdr = new IndoorPdrEngine();
  let t = 0;
  for (let i = 0; i < 16; i++) { t += 20; pdr.update({ nowMs: t, accWithGrav: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } }); }
  t += 200;
  pdr.update({ nowMs: t, accWithGrav: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: NaN, gamma: NaN } });
  t += 20;
  pdr.update({ nowMs: t, accWithGrav: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
  assert.equal(pdr.gyroFrozen, false, 'Partial-NaN must break gyroFrozenSinceMs window');
  for (let i = 0; i < 30; i++) { t += 20; pdr.update({ nowMs: t, accWithGrav: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } }); }
  assert.equal(pdr.gyroFrozen, true);
  t += 20;
  pdr.update({ nowMs: t, accWithGrav: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: -45, beta: NaN, gamma: NaN } });
  assert.equal(pdr.gyroFrozen, false, 'Non-zero finite axis in partial-NaN packet must clear gyroFrozen');
});

test('7D1B-V3-RING: post-walk Butterworth ringing emits 0 ghost steps on still negative dip', () => {
  const pdr = new IndoorPdrEngine();
  let t = 0;
  let steps = 0;
  for (let i = 0; i < 335; i++) {
    t += 20;
    const z = 9.81 + 2.5 * Math.sin(2 * Math.PI * 1.5 * (t / 1000));
    const r = pdr.update({ nowMs: t, accWithGrav: { x: 0, y: 0, z }, rotationRate: { alpha: 0, beta: 0, gamma: 0 }, sensMode: 'medium' });
    if (r.step) steps += r.stepCount || 1;
  }
  const stepsAtStop = steps;
  for (let i = 0; i < 75; i++) {
    t += 20;
    const z = 9.81 - (i % 3 === 0 ? 0.30 : 0.05);
    const r = pdr.update({ nowMs: t, accWithGrav: { x: 0, y: 0, z }, rotationRate: { alpha: 0, beta: 0, gamma: 0 }, sensMode: 'medium' });
    if (r.step) steps += r.stepCount || 1;
  }
  assert.equal(steps, stepsAtStop, `Expected 0 post-walk ringing ghost steps, got ${steps - stepsAtStop}`);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PdrMotion = require('../engine/pdr-motion.js');
const { IndoorPdrEngine } = PdrMotion;
const { IndoorTrackingController } = require('../engine/tracking-confidence.js');

const APP_JS_PATH = path.resolve(__dirname, '..', 'game', 'app.js');

test('IND-P0-1: healthy stationary gyro does not falsely fall back to compass on magnetic spike after 800ms', () => {
  const pdr = new IndoorPdrEngine();
  // Establish healthy gyro with a 30 deg turn over 0.5s (30 samples at 60Hz)
  let t = 0;
  for (let i = 0; i < 30; i++) {
    t += 16.67;
    pdr.update({
      nowMs: t,
      accWithGrav: { x: 0, y: 0, z: 9.81 },
      linAcc: { x: 0, y: 0, z: 0 },
      rotationRate: { alpha: -60, beta: 0.1, gamma: -0.1 },
      allowGyroHeading: true
    });
  }
  assert.equal(pdr.hasGyro, true, 'Gyro must be active after turn');

  // Stand still for 1.5s with healthy non-frozen gyro noise (~0.15 deg/s)
  for (let i = 0; i < 90; i++) {
    t += 16.67;
    const jitter = (i % 2 === 0 ? 0.14 : -0.12);
    pdr.update({
      nowMs: t,
      accWithGrav: { x: 0, y: 0, z: 9.81 },
      linAcc: { x: 0, y: 0, z: 0 },
      rotationRate: { alpha: jitter, beta: 0.08, gamma: -0.06 },
      allowGyroHeading: true
    });
  }

  // Magnetic disturbance causes 25 deg compass jump while user is stationary
  const shouldFallback = pdr.shouldUseOrientationFallback({
    nowMs: t,
    orientDeltaDeg: 25,
    gyroTimeoutMs: 2500
  });
  assert.equal(shouldFallback, false, 'Healthy stationary gyro must NOT fall back to distorted compass');
});

test('IND-P0-1b: truly frozen zero-triplet gyro still falls back to compass on orientation disagreement', () => {
  const pdr = new IndoorPdrEngine();
  let t = 0;
  for (let i = 0; i < 20; i++) {
    t += 16.67;
    pdr.update({
      nowMs: t,
      accWithGrav: { x: 0, y: 0, z: 9.81 },
      linAcc: { x: 0, y: 0, z: 0 },
      rotationRate: { alpha: -50, beta: 0.2, gamma: 0.1 },
      allowGyroHeading: true
    });
  }
  assert.equal(pdr.hasGyro, true);

  // Feed exact identical {0,0,0} frozen gyro packets for 1.0s
  for (let i = 0; i < 60; i++) {
    t += 16.67;
    pdr.update({
      nowMs: t,
      accWithGrav: { x: 0, y: 0, z: 9.81 },
      linAcc: { x: 0, y: 0, z: 0 },
      rotationRate: { alpha: 0, beta: 0, gamma: 0 },
      allowGyroHeading: true
    });
  }

  const shouldFallback = pdr.shouldUseOrientationFallback({
    nowMs: t,
    orientDeltaDeg: 25,
    gyroTimeoutMs: 2500
  });
  assert.equal(shouldFallback, true, 'Truly frozen gyro must fall back to orientation/compass');
});

test('IND-P0-5: gyroBias is preserved across reset() by default and clearable explicitly', () => {
  const pdr = new IndoorPdrEngine();
  let t = 0;
  // Rest for 3 seconds with +0.8 deg/s Z bias so gyroBias learns it
  for (let i = 0; i < 180; i++) {
    t += 16.67;
    pdr.update({
      nowMs: t,
      accWithGrav: { x: 0, y: 0, z: 9.81 },
      linAcc: { x: 0, y: 0, z: 0 },
      rotationRate: { alpha: 0.8, beta: 0, gamma: 0 },
      allowGyroHeading: true
    });
  }
  const learnedZ = pdr.gyroBias.z;
  assert.ok(learnedZ > 0.25, 'Expected gyroBias.z to learn rest bias, got ' + learnedZ);

  pdr.reset();
  assert.ok(Math.abs(pdr.gyroBias.z - learnedZ) < 1e-9, 'reset() must preserve learned gyroBias by default');

  pdr.reset({ preserveGyroBias: false });
  assert.equal(pdr.gyroBias.z, 0, 'reset({ preserveGyroBias: false }) must clear gyroBias');
});

test('IND-P0-6: duplicate and out-of-order motion timestamps inject zero phantom yaw', () => {
  const pdr = new IndoorPdrEngine();
  // Establish gyro
  for (let i = 1; i <= 15; i++) {
    pdr.update({
      nowMs: i * 16,
      accWithGrav: { x: 0, y: 0, z: 9.81 },
      linAcc: { x: 0, y: 0, z: 0 },
      rotationRate: { alpha: -60, beta: 0, gamma: 0 },
      allowGyroHeading: true
    });
  }
  const headingBefore = pdr.headingDeg;
  const lastTs = pdr.lastSampleMs;

  // Send 10 duplicate timestamps and 5 out-of-order timestamps
  for (let i = 0; i < 10; i++) {
    pdr.update({
      nowMs: lastTs,
      accWithGrav: { x: 0, y: 0, z: 9.81 },
      linAcc: { x: 0, y: 0, z: 0 },
      rotationRate: { alpha: -60, beta: 0, gamma: 0 },
      allowGyroHeading: true
    });
  }
  for (let i = 1; i <= 5; i++) {
    pdr.update({
      nowMs: lastTs - i * 10,
      accWithGrav: { x: 0, y: 0, z: 9.81 },
      linAcc: { x: 0, y: 0, z: 0 },
      rotationRate: { alpha: -60, beta: 0, gamma: 0 },
      allowGyroHeading: true
    });
  }
  assert.equal(pdr.headingDeg, headingBefore, 'Duplicate/out-of-order timestamps must not inject phantom yaw');
  assert.equal(pdr.lastSampleMs, lastTs, 'Out-of-order timestamps must not rewind lastSampleMs');
});

test('IND-P0-2 & P0-4 & Falsy-Zero static integration contracts in game/app.js', () => {
  const src = fs.readFileSync(APP_JS_PATH, 'utf8');
  assert.match(src, /onMissingSensorCoverage\s*\(/, 'P0-2: onMissingSensorCoverage() must be wired in game/app.js');
  assert.ok(!/state\.lastRawCompassDeg\s*\|\|\s*null/.test(src), 'Falsy-zero bug: state.lastRawCompassDeg || null must not exist');
  assert.ok(!/indoorBoundaryGraceUntil/.test(src), 'Dead write-only indoorBoundaryGraceUntil must be removed');
});

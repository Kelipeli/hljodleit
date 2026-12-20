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

test('IND-P0-2 & P0-4 & Falsy-Zero static integration contracts in game/*.js', () => {
  const gameDir = path.dirname(APP_JS_PATH);
  const src = fs.readdirSync(gameDir)
    .filter((f) => f.endsWith('.js'))
    .sort()
    .map((f) => fs.readFileSync(path.join(gameDir, f), 'utf8'))
    .join('\n');
  assert.match(src, /onMissingSensorCoverage\s*\(/, 'P0-2: onMissingSensorCoverage() must be wired in game/*.js');
  assert.ok(!/state\.lastRawCompassDeg\s*\|\|\s*null/.test(src), 'Falsy-zero bug: state.lastRawCompassDeg || null must not exist');
  assert.ok(!/indoorBoundaryGraceUntil/.test(src), 'Dead write-only indoorBoundaryGraceUntil must be removed');
});

test('IND-B2-1: computeTiltCompensatedHeading avoids gimbal lock in upright portrait orientation', () => {
  assert.equal(typeof PdrMotion.computeTiltCompensatedHeading, 'function');
  // Flat horizontal facing North (alpha=0, beta=0, gamma=0) -> 0 deg
  const flatN = PdrMotion.computeTiltCompensatedHeading(0, 0, 0, 0);
  assert.ok(flatN < 1 || flatN > 359, 'Expected ~0 deg flat North, got ' + flatN);
  // Upright portrait facing East (alpha=270, beta=88, gamma=0) -> ~90 deg
  const upE = PdrMotion.computeTiltCompensatedHeading(270, 88, 0, 0);
  assert.ok(Math.abs(upE - 90) < 3, 'Expected ~90 deg upright East, got ' + upE);
});

test('IND-B2-2: calibratedSwingRef eliminates Weinberg scale bias for gentle walkers', () => {
  const pdrDefault = new IndoorPdrEngine();
  const pdrCal = new IndoorPdrEngine();
  // Simulate 10 gentle steps (1.5 Hz, amp=1.1 m/s^2 -> rawSwing ~2.2 vs default 4.5)
  let sumDefault = 0, cntDefault = 0;
  let sumCal = 0, cntCal = 0;
  for (let i = 1; i <= 400; i++) {
    const t = i * 20;
    const phi = 2 * Math.PI * 1.5 * (t / 1000);
    const az = 9.81 + 1.15 * Math.sin(phi);
    const ay = 0.45 * Math.cos(phi);
    const sampleBase = {
      nowMs: t,
      accWithGrav: { x: 0, y: ay, z: az },
      linAcc: { x: 0, y: ay, z: az - 9.81 },
      rotationRate: { alpha: 0, beta: 0, gamma: 0 },
      sensMode: 'gentle',
      baseStrideM: 0.45,
      adaptiveStride: true
    };
    const r1 = pdrDefault.update(sampleBase);
    if (r1.step) { sumDefault += r1.strideM; cntDefault += r1.stepCount; }
    const r2 = pdrCal.update(Object.assign({}, sampleBase, { calibratedSwingRef: 2.3 }));
    if (r2.step) { sumCal += r2.strideM; cntCal += r2.stepCount; }
  }
  assert.ok(cntDefault >= 5 && cntCal >= 5, 'Expected steps detected for both runs');
  const meanDef = sumDefault / cntDefault;
  const meanCal = sumCal / cntCal;
  assert.ok(Math.abs(meanCal - 0.45) < Math.abs(meanDef - 0.45),
    `Expected calibratedSwingRef mean (${meanCal.toFixed(3)}) closer to 0.45m than default (${meanDef.toFixed(3)})`);
});

test('IND-B2-3: CovarianceDriftLeash preserves heading variance on position-only recenter and caps near-edge margin', () => {
  const { CovarianceDriftLeash } = require('../engine/tracking-confidence.js');
  const leash = new CovarianceDriftLeash();
  for (let i = 0; i < 60; i++) leash.onTime(1.0, { moving: true, headingSource: 'gyro' });
  for (let i = 0; i < 20; i++) leash.onStep(0.55, 0);
  const headBefore = leash.sigmaHeadingDeg;
  const posBefore = leash.sigmaPosM;
  assert.ok(headBefore > 10, 'Heading sigma must grow over 60s gyro walk');
  assert.ok(posBefore > 0.5, 'Position sigma must grow over 20 steps');

  leash.resetPositionOnly(60000);
  assert.ok(leash.sigmaPosM < 0.25, 'Position sigma resets on position-only recenter');
  assert.ok(Math.abs(leash.sigmaHeadingDeg - headBefore) < 1e-6, 'Position-only recenter must preserve heading sigma');

  leash.resetPositionAndHeading(61000);
  assert.ok(Math.abs(leash.sigmaHeadingDeg - 12.0) < 0.1, 'Position+heading recenter sets heading sigma to 12 deg');

  // Capped near-edge margin never collapses inner 55% of small 2m room
  const capped = leash.computeAdaptiveNearMarginM(0.57, 2.0);
  assert.ok(capped <= 0.90 + 1e-6, 'Near-edge margin in 2m room must be capped at <= 0.90m, got ' + capped);
});

test('IND-B2-4: IndoorTrackingController rejects NaN background ts, hidden confirmStationary, and invalidated resurrection', () => {
  const tc = new IndoorTrackingController();
  tc.establishSession({ x: 1, y: 1, heading: 0, parkCenter: { x: 0, y: 0 } }, 1000);
  tc.onBackgroundEntry(NaN);
  const fg = tc.onForegroundReturn(25000);
  assert.equal(fg.hiddenDurMs, 0, 'NaN background timestamp must not fabricate 25s elapsed time');

  tc.onBackgroundEntry(26000);
  const resHidden = tc.confirmStationary(27000, { isRunning: true });
  assert.equal(resHidden.ok, false, 'confirmStationary must fail while hidden');

  tc.onForegroundReturn(27000);
  tc.invalidateReference('test_invalidation');
  tc.onModeDeactivated(28000, { x: 2, y: 2, heading: 10, parkCenter: { x: 0, y: 0 } });
  assert.equal(tc.hasValidReference(), false, 'onModeDeactivated must never resurrect an invalidated reference');
});

test('IND-B2-5: PDR_DEFAULTS exported frozen and extreme baseStrideM / 4.8Hz shake safely bounded', () => {
  assert.ok(Object.isFrozen(PdrMotion.PDR_DEFAULTS));
  const pdr = new IndoorPdrEngine();
  // 4.8 Hz rhythmic shake for 4 seconds must register 0 walking steps
  let steps = 0;
  for (let i = 1; i <= 200; i++) {
    const t = i * 20;
    const az = 9.81 + 4.8 * Math.sin(2 * Math.PI * 4.8 * (t / 1000));
    const r = pdr.update({
      nowMs: t,
      accWithGrav: { x: 0, y: 0, z: az },
      linAcc: { x: 0, y: 0, z: az - 9.81 },
      rotationRate: { alpha: 60 * Math.sin(2 * Math.PI * 4.8 * (t / 1000)), beta: 0, gamma: 0 },
      baseStrideM: 1e308,
      shakeEnabled: true
    });
    if (r.step) steps += r.stepCount;
  }
  assert.equal(steps, 0, '4.8Hz shaking must produce 0 walking steps');
  assert.ok(Number.isFinite(pdr.x) && Number.isFinite(pdr.y), 'Extreme baseStrideM must never produce Infinity');
});

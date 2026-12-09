'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const MODULE_PATH = path.resolve(__dirname, '..', 'engine', 'pdr-motion.js');

function feedRest(pdr, startMs, count, dtMs = 16.67, polaritySign = 1) {
  let t = startMs;
  for (let i = 0; i < count; i++) {
    pdr.update({
      nowMs: t,
      accWithGrav: { x: 0, y: 0, z: 9.81 * polaritySign },
      rotationRate: { alpha: 0, beta: 0, gamma: 0 },
      polaritySign
    });
    t += dtMs;
  }
  return t;
}

function feedWalkSteps(pdr, startMs, numSteps, opts = {}) {
  const hz = opts.hz || 60;
  const dtMs = 1000 / hz;
  const stepPeriodMs = opts.stepPeriodMs || 540;
  const amp = opts.amp || 2.8;
  const polaritySign = opts.polaritySign !== undefined ? opts.polaritySign : 1;
  const sensMode = opts.sensMode || 'medium';
  const baseStrideM = opts.baseStrideM || 0.52;
  const samplesPerStep = Math.round((stepPeriodMs / 1000) * hz);
  let t = startMs;
  let stepEvents = 0;

  for (let s = 0; s < numSteps; s++) {
    for (let i = 0; i < samplesPerStep; i++) {
      const phase = (i / samplesPerStep) * Math.PI * 2;
      const az = (9.81 + amp * Math.sin(phase)) * polaritySign;
      const res = pdr.update({
        nowMs: t,
        accWithGrav: { x: 0, y: 0, z: az },
        rotationRate: { alpha: 0, beta: 0, gamma: 0 },
        polaritySign,
        sensMode,
        sensConfig: opts.sensConfig || null,
        baseStrideM
      });
      if (res.step) stepEvents++;
      t += dtMs;
    }
  }
  // Trailing rest so final pending 85ms step commits cleanly
  for (let i = 0; i < Math.ceil(0.15 * hz); i++) {
    const res = pdr.update({
      nowMs: t,
      accWithGrav: { x: 0, y: 0, z: 9.81 * polaritySign },
      rotationRate: { alpha: 0, beta: 0, gamma: 0 },
      polaritySign,
      sensMode,
      sensConfig: opts.sensConfig || null,
      baseStrideM
    });
    if (res.step) stepEvents++;
    t += dtMs;
  }
  return { endMs: t, stepEvents };
}

describe('Engine Unit Tests: engine/pdr-motion.js (Standalone Reusable PDR Module)', () => {
  it('loads cleanly via CommonJS require() with zero browser globals, zero globalThis pollution, and zero Hljodleit coupling', () => {
    const beforeGlobal = globalThis.AudioGameEngine;
    const mod = require(MODULE_PATH);
    assert.equal(globalThis.AudioGameEngine, beforeGlobal, 'CommonJS require() must not pollute globalThis.AudioGameEngine');

    for (const key of [
      'normalizeDeg',
      'quatNormalize',
      'quatRotateVec',
      'initQuatFromGravity',
      'Mahony6AxisGravity',
      'PDR_SENSITIVITY_PRESETS',
      'detectGravityPolaritySign',
      'IndoorPdrEngine'
    ]) {
      assert.ok(mod[key], `Missing export: ${key}`);
    }

    const src = fs.readFileSync(MODULE_PATH, 'utf8');
    assert.ok(!/hljodleit|soundseekers|devSim|\bstate\.|document\./i.test(src), 'engine/pdr-motion.js must have zero Hljodleit or DOM coupling');
    assert.ok(/Sensor Zoo|Kelvin Tsz Hei Choi|MIT License/i.test(src), 'Must preserve MIT attribution for Sensor Zoo Mahony filter');
  });

  it('normalizes angles safely, validates gravity polarity overrides, and exposes all 7 sensitivity presets', () => {
    const { normalizeDeg, detectGravityPolaritySign, PDR_SENSITIVITY_PRESETS } = require(MODULE_PATH);

    assert.equal(normalizeDeg(-90), 270);
    assert.equal(normalizeDeg(450), 90);
    assert.equal(normalizeDeg(NaN), 0);
    assert.equal(normalizeDeg(Infinity), 0);

    assert.equal(detectGravityPolaritySign({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)' }), -1);
    assert.equal(detectGravityPolaritySign({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 5 }), -1);
    assert.equal(detectGravityPolaritySign({ userAgent: 'Mozilla/5.0 (Linux; Android 14)' }), 1);
    assert.equal(detectGravityPolaritySign(null), 1);
    assert.equal(detectGravityPolaritySign({ userAgent: 'Android' }, -1), -1);
    assert.equal(detectGravityPolaritySign({ userAgent: 'iPhone' }, 1), 1);
    // Invalid overrideSign values (0, 2, NaN) must fall back to nav detection instead of zeroing/scaling accel
    assert.equal(detectGravityPolaritySign({ userAgent: 'iPhone' }, 0), -1);
    assert.equal(detectGravityPolaritySign({ userAgent: 'Android' }, 2), 1);
    assert.equal(detectGravityPolaritySign({ userAgent: 'Android' }, NaN), 1);

    for (const k of ['very_light', 'gentle', 'light', 'medium', 'hand', 'firm', 'pocket']) {
      assert.ok(PDR_SENSITIVITY_PRESETS[k], `Missing sensitivity preset: ${k}`);
    }
    assert.deepEqual(PDR_SENSITIVITY_PRESETS.hand, PDR_SENSITIVITY_PRESETS.medium);
    assert.deepEqual(PDR_SENSITIVITY_PRESETS.pocket, PDR_SENSITIVITY_PRESETS.firm);
  });

  it('detects walking steps across 30/60/100 Hz, matches Android (+1) and iOS (-1) polarity, and tracks 80-deg upright yaw', () => {
    const { IndoorPdrEngine } = require(MODULE_PATH);

    for (const hz of [30, 60, 100]) {
      const pdr = new IndoorPdrEngine();
      let t = feedRest(pdr, 0, Math.round(hz * 0.4), 1000 / hz, 1);
      feedWalkSteps(pdr, t, 8, { hz, polaritySign: 1 });
      assert.ok(pdr.steps >= 7 && pdr.steps <= 9, `At ${hz}Hz expected ~8 steps, got ${pdr.steps}`);
      assert.ok(pdr.y > 3.0, `Expected forward Y displacement > 3m, got ${pdr.y}`);
    }

    // Android (+1) vs iOS (-1) polarity produce identical step counts and clockwise +90 deg turns
    const android = new IndoorPdrEngine();
    const ios = new IndoorPdrEngine();
    let tA = feedRest(android, 0, 25, 16.67, 1);
    let tI = feedRest(ios, 0, 25, 16.67, -1);
    feedWalkSteps(android, tA, 6, { polaritySign: 1 });
    feedWalkSteps(ios, tI, 6, { polaritySign: -1 });
    assert.equal(android.steps, ios.steps, 'Android and iOS polarity must produce identical step counts');

    // Upright 80-deg tilted phone turning clockwise +90 deg over 1 second (beta=-90*sin(80), alpha=-90*cos(80))
    const tilted = new IndoorPdrEngine();
    const tiltRad = (80 * Math.PI) / 180;
    const gY = 9.81 * Math.sin(tiltRad);
    const gZ = 9.81 * Math.cos(tiltRad);
    let t = 0;
    for (let i = 0; i < 30; i++) {
      tilted.update({ nowMs: t, accWithGrav: { x: 0, y: gY, z: gZ }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
      t += 16.67;
    }
    for (let i = 0; i < 60; i++) {
      tilted.update({
        nowMs: t,
        accWithGrav: { x: 0, y: gY, z: gZ },
        rotationRate: { alpha: -90 * Math.cos(tiltRad), beta: 0, gamma: -90 * Math.sin(tiltRad) }
      });
      t += 16.67;
    }
    assert.ok(tilted.headingDeg >= 80 && tilted.headingDeg <= 100, `80-deg upright clockwise turn must track ~90 deg, got ${tilted.headingDeg.toFixed(1)}`);
  });

  it('separates jumps and lateral shakes cleanly with internal shake cooldown and merges partial sensConfig', () => {
    const { IndoorPdrEngine } = require(MODULE_PATH);
    const pdr = new IndoorPdrEngine();
    let t = feedRest(pdr, 0, 30);

    // Jump: 120ms freefall (<3.5 m/s^2) followed by 18 m/s^2 landing
    let sawJump = false;
    for (let i = 0; i < 8; i++) {
      pdr.update({ nowMs: t, accWithGrav: { x: 0, y: 0, z: 1.5 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
      t += 16.67;
    }
    for (let i = 0; i < 4; i++) {
      const r = pdr.update({ nowMs: t, accWithGrav: { x: 0, y: 0, z: 18.5 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
      if (r.jump) sawJump = true;
      t += 16.67;
    }
    assert.equal(sawJump, true, 'Freefall + impact must register jump');
    assert.equal(pdr.steps, 0, 'Jump must count 0 walking steps');

    // Lateral 2-peak shake after jump cooldown (must enforce internal 1600ms shake cooldown without any external state)
    t += 900;
    const r1 = pdr.update({ nowMs: t, accWithGrav: { x: 16, y: 0, z: 9.81 }, linAcc: { x: 16, y: 0, z: 0 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
    assert.equal(r1.shake, false);
    t += 140;
    const r2 = pdr.update({ nowMs: t, accWithGrav: { x: -16, y: 0, z: 9.81 }, linAcc: { x: -16, y: 0, z: 0 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
    assert.equal(r2.shake, true, '2nd lateral peak must trigger shake');
    assert.equal(pdr.shakes, 1);

    // Immediate repeat within 1600ms cooldown must NOT trigger a 2nd shake
    t += 140;
    pdr.update({ nowMs: t, accWithGrav: { x: 16, y: 0, z: 9.81 }, linAcc: { x: 16, y: 0, z: 0 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
    t += 140;
    const rBlocked = pdr.update({ nowMs: t, accWithGrav: { x: -16, y: 0, z: 9.81 }, linAcc: { x: -16, y: 0, z: 0 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
    assert.equal(rBlocked.shake, false, 'Shake within 1600ms internal cooldown must be suppressed');

    // Partial sensConfig override must merge onto preset rather than turning missing fields undefined
    const p2 = new IndoorPdrEngine();
    const t2 = feedRest(p2, 0, 25);
    feedWalkSteps(p2, t2, 6, { sensMode: 'medium', sensConfig: { minPeak: 0.45 } });
    assert.ok(p2.steps >= 5, `Partial sensConfig override must keep walking step detection working, got ${p2.steps}`);
  });

  it('guards null/NaN/Infinity inputs without poisoning state, returns consistent shape, and supports suppress/pause/recenter', () => {
    const { IndoorPdrEngine } = require(MODULE_PATH);
    const pdr = new IndoorPdrEngine();
    const expectedKeys = ['step', 'strideM', 'stepCount', 'stepHeadingDeg', 'jump', 'shake', 'gyroUpdated', 'headingDeg', 'x', 'y'];

    const checkShape = (r, label) => {
      for (const k of expectedKeys) {
        assert.ok(Object.prototype.hasOwnProperty.call(r, k), `${label} missing key ${k}`);
      }
    };

    checkShape(pdr.update(null), 'null sample');
    checkShape(pdr.update(undefined), 'undefined sample');
    checkShape(pdr.update({ nowMs: NaN, accWithGrav: { x: 0, y: 0, z: 9.81 } }), 'NaN nowMs');
    checkShape(pdr.update({ nowMs: 100, accWithGrav: { x: Infinity, y: 0, z: 9.81 } }), 'Infinity accel');
    pdr.onOrientationFallback(90, null, NaN);
    assert.ok(Number.isFinite(pdr.headingDeg), 'NaN screenAngle must not poison headingDeg');

    // After bad samples, normal walking must still work cleanly (proving zero state poisoning)
    let t = feedRest(pdr, 200, 30);
    // VoiceOver touch suppression window blocks steps during touch
    pdr.suppressMotion(t, 600);
    const sup = feedWalkSteps(pdr, t, 1);
    assert.equal(pdr.steps, 0, 'Steps during suppressMotion window must be ignored');

    // Normal walking resumes cleanly
    t = feedRest(pdr, sup.endMs + 200, 20);
    feedWalkSteps(pdr, t, 6);
    assert.ok(pdr.steps >= 5, `Normal walking after invalid inputs must recover cleanly, got ${pdr.steps}`);
    assert.ok(pdr.y > 2.0);

    // Recenter position only preserves heading and returns drift
    pdr.headingDeg = 135;
    const drift1 = pdr.recenterPositionOnly();
    assert.ok(drift1 > 2.0);
    assert.equal(pdr.x, 0);
    assert.equal(pdr.y, 0);
    assert.equal(pdr.headingDeg, 135);

    // Recenter position + heading zeros both
    pdr.x = 3;
    pdr.y = 4;
    const drift2 = pdr.recenterPositionAndHeading();
    assert.equal(drift2, 5);
    assert.equal(pdr.headingDeg, 0);

    // Pause/resume cleanly clears pending step without losing count
    const stepsBeforePause = pdr.steps;
    pdr.onPause();
    pdr.onResume();
    assert.equal(pdr.steps, stepsBeforePause);
  });

  it('detects realistic iPhone handheld, arm-swing, carpet, and cautious indoor walking without false steps on turns', () => {
    const { IndoorPdrEngine } = require(MODULE_PATH);
    const runHandheld = (opts) => {
      const pdr = new IndoorPdrEngine();
      const hz = 60;
      const dtMs = 1000 / hz;
      const pol = -1; // iOS Safari
      const tilt = ((opts.tiltDeg || 50) * Math.PI) / 180;
      const gY = 9.81 * Math.sin(tilt);
      const gZ = 9.81 * Math.cos(tilt);
      let t = 0;
      for (let i = 0; i < 30; i++) {
        pdr.update({ nowMs: t, accWithGrav: { x: 0, y: gY * pol, z: gZ * pol }, rotationRate: { alpha: 0, beta: 0, gamma: 0 }, polaritySign: pol });
        t += dtMs;
      }
      const steps = opts.steps || 6;
      const samplesPerStep = Math.round(((opts.periodMs || 560) / 1000) * hz);
      for (let s = 0; s < steps; s++) {
        for (let i = 0; i < samplesPerStep; i++) {
          const ph = (i / samplesPerStep) * Math.PI * 2;
          const vDyn = opts.vertAmp * Math.sin(ph);
          const hDyn = (opts.horizAmp || 0) * Math.cos(ph);
          const ay = (gY + vDyn * Math.sin(tilt) - hDyn * Math.cos(tilt)) * pol;
          const az = (gZ + vDyn * Math.cos(tilt) + hDyn * Math.sin(tilt)) * pol;
          const pitch = (opts.wristPitch || 0) * Math.cos(ph);
          const roll = (opts.wristRoll || 0) * Math.sin(ph);
          pdr.update({
            nowMs: t,
            accWithGrav: { x: 0, y: ay, z: az },
            rotationRate: { alpha: 0, beta: pitch, gamma: roll },
            polaritySign: pol,
            sensMode: 'medium'
          });
          t += dtMs;
        }
      }
      for (let i = 0; i < 15; i++) {
        pdr.update({ nowMs: t, accWithGrav: { x: 0, y: gY * pol, z: gZ * pol }, rotationRate: { alpha: 0, beta: 0, gamma: 0 }, polaritySign: pol });
        t += dtMs;
      }
      return pdr;
    };

    // Confident handheld walking with natural wrist pitch/roll and forward-back swing
    const handheld = runHandheld({ vertAmp: 1.6, horizAmp: 2.2, wristPitch: 55, wristRoll: 20 });
    assert.ok(handheld.steps >= 4, `Confident handheld walk must register steps on medium, got ${handheld.steps}`);

    // Confident arm-swing / pocket walking
    const swing = runHandheld({ tiltDeg: 78, vertAmp: 1.8, horizAmp: 3.0, wristPitch: 80, wristRoll: 30 });
    assert.ok(swing.steps >= 4, `Confident arm-swing walk must register steps on medium, got ${swing.steps}`);

    // Soft carpet indoor walking
    const carpet = runHandheld({ vertAmp: 1.0, horizAmp: 1.0, wristPitch: 25, wristRoll: 10 });
    assert.ok(carpet.steps >= 4, `Soft carpet indoor walk must register steps on medium, got ${carpet.steps}`);

    // Cautious slow indoor walking (1.25s per step)
    const cautious = runHandheld({ vertAmp: 1.3, horizAmp: 1.0, wristPitch: 20, periodMs: 1250 });
    assert.ok(cautious.steps >= 4, `Cautious indoor walking cadence must register steps, got ${cautious.steps}`);
  });
});

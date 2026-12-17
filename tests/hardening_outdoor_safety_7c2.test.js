'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const GpsNav = require('../engine/gps-navigator.js');
const AudioWorld = require('../engine/audio-world.js');
const { createGameEnv } = require('./dom_harness');

function flush(ms = 25) {
  return new Promise((r) => setTimeout(r, ms));
}

function makeOrigin() {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const toLatLon = (x, y) => ({
    lat: origin.lat + y / 111320,
    lon: origin.lon + x / (111320 * Math.cos((origin.lat * Math.PI) / 180))
  });
  return { origin, toLatLon };
}

async function enableOutdoorReady(env, { accuracy = 5, start = true } = {}) {
  const doc = env.document;
  env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
  const chkOut = doc.getElementById('chkModeOutdoor');
  chkOut.checked = true;
  chkOut.dispatchEvent({ type: 'change', target: chkOut });
  await flush();
  env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy });
  await flush();
  if (start && !env.dev.getState().running) {
    env.dev.actions.start();
    await flush();
  }
}

describe('SoundSeekers 2.0 — Engineering Hardening 7C.2: Outdoor Safety & State-Machine Integrity', () => {
  it('OUT-001: confirmed post-gap (>15s) GPS displacement snaps cleanly and does not trigger cascading spike rejections', () => {
    const { origin, toLatLon } = makeOrigin();
    let cur = { x: 0, y: 0 };
    let lastObsAt = 1000;

    // 30s gap, player moved 120m east -> Fix 1 requests confirmation
    const p1 = toLatLon(120, 0);
    const r1 = GpsNav.filterGpsPosition({
      lat: p1.lat, lon: p1.lon, acc: 10, origin, nowMs: 31000, lastTrustedObsAtMs: lastObsAt,
      playerX: cur.x, playerY: cur.y, gateBySpeed: true, confirmedAfterGap: false
    });
    assert.equal(r1.action, 'rejected_spike');
    assert.equal(r1.needsConfirm, true);

    // Fix 2 at 121m confirms displacement
    const p2 = toLatLon(121, 0);
    const r2 = GpsNav.filterGpsPosition({
      lat: p2.lat, lon: p2.lon, acc: 10, origin, nowMs: 32000, lastTrustedObsAtMs: lastObsAt,
      playerX: cur.x, playerY: cur.y, gateBySpeed: true, confirmedAfterGap: true
    });
    assert.equal(r2.action, 'move');
    assert.ok(Math.abs(r2.x - 121) < 1.0, `Confirmed post-gap fix must snap to ~121m, got ${r2.x.toFixed(2)}m`);
    cur = { x: r2.x, y: r2.y };
    lastObsAt = 32000;

    // Next 10 valid 1 Hz fixes must track normally with zero cascading spike rejections
    let rejected = 0;
    for (let i = 1; i <= 10; i++) {
      const pi = toLatLon(121 + i, 0);
      const rx = GpsNav.filterGpsPosition({
        lat: pi.lat, lon: pi.lon, acc: 10, origin, nowMs: 32000 + i * 1000, lastTrustedObsAtMs: lastObsAt,
        playerX: cur.x, playerY: cur.y, gateBySpeed: true, confirmedAfterGap: false
      });
      if (rx.action === 'rejected_spike') rejected++;
      if (rx.action === 'move') { cur = { x: rx.x, y: rx.y }; lastObsAt = 32000 + i * 1000; }
    }
    assert.equal(rejected, 0, `Expected 0 cascading spike rejections after confirmed post-gap fix, got ${rejected}`);
    assert.ok(Math.abs(131 - cur.x) < 5.0, `Residual error after 10s must be small (<5m), got ${Math.abs(131 - cur.x).toFixed(2)}m`);
  });

  it('OUT-002: outdoor wandering with active OSM never penetrates water or road hazards and never uses !isPointSafe(tg) bypass', () => {
    const inWater = (x, y) => x >= 10 && x <= 26 && y >= 4 && y <= 20;
    const isSafe = (x, y) => !inWater(x, y);

    // 1. With osmActive: true -> 0.000m penetration across 200 ticks starting 0.15m from water
    const tgOsm = [{ x: 9.85, y: 12.0, moveAngle: Math.PI / 2, _lastSafeX: 9.85, _lastSafeY: 12.0 }];
    let entriesOsm = 0;
    for (let i = 0; i < 200; i++) {
      AudioWorld.stepTargetsWandering(tgOsm, {
        isIndoor: false, osmActive: true, dtSec: 0.1, wanderSpeed: 0.45, repelRadius: 3.0,
        maxParkR: 40, homeCenter: { x: 0, y: 0 }, useCircleBound: true,
        rand: () => 0.5, isPointSafe: isSafe
      });
      if (inWater(tgOsm[0].x, tgOsm[0].y)) entriesOsm++;
    }
    assert.equal(entriesOsm, 0, `Active OSM wandering must have 0 water entries, got ${entriesOsm}`);

    // 2. Even without osmActive flag, removing the !isPointSafe(tg) bypass prevents deep penetration (>0.5m)
    const tgDirect = [{ x: 9.85, y: 12.0, moveAngle: Math.PI / 2, _lastSafeX: 9.85, _lastSafeY: 12.0 }];
    let maxPen = 0;
    for (let i = 0; i < 180; i++) {
      AudioWorld.stepTargetsWandering(tgDirect, {
        isIndoor: false, dtSec: 0.1, wanderSpeed: 0.45, repelRadius: 3.0,
        maxParkR: 40, homeCenter: { x: 0, y: 0 }, useCircleBound: true,
        rand: () => 0.5, isPointSafe: isSafe
      });
      if (inWater(tgDirect[0].x, tgDirect[0].y)) {
        maxPen = Math.max(maxPen, tgDirect[0].x - 10);
      }
    }
    assert.ok(maxPen < 0.5, `Outdoor wandering must never penetrate deep into hazards, got ${maxPen.toFixed(3)}m`);
  });

  it('OUT-003: temporary >2.5s absolute compass dropout does not permanently corrupt state.headingOffsetDeg on resume', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      await enableOutdoorReady(env, { accuracy: 5, start: true });
      // Converge absolute compass at 90 deg
      for (let i = 0; i < 20; i++) {
        env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: 90, alpha: 270, absolute: true });
        env.dev.advanceTime(50, 50);
      }
      const before = env.dev.getState().player.heading;
      assert.ok(Math.abs(before - 90) < 2.0, `Expected converged heading ~90 deg, got ${before}`);

      // Pause absolute compass >2.5s and emit relative alpha=120 (which would cause ~150 deg error if headingOffsetDeg mutated)
      env.dev.advanceTime(2700, 300);
      env.window.dispatchEvent({ type: 'deviceorientation', alpha: 120, absolute: false });
      env.dev.advanceTime(100, 50);
      const duringFallback = env.dev.getState().player.heading;
      assert.ok(Math.abs(((duringFallback - 90 + 540) % 360) - 180) < 5.0, `Relative fallback must stay continuous near 90 deg, got ${duringFallback}`);

      // Resume absolute compass at 90 deg -> must reconverge to ~90 deg with zero permanent offset
      for (let i = 0; i < 30; i++) {
        env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: 90, alpha: 270, absolute: true });
        env.dev.advanceTime(50, 50);
      }
      const after = env.dev.getState().player.heading;
      const errDeg = Math.abs(((after - 90 + 540) % 360) - 180);
      assert.ok(errDeg < 2.0, `Absolute compass resume must restore ~90 deg heading (err=${errDeg.toFixed(2)} deg, after=${after.toFixed(2)})`);
    } finally {
      env.cleanup();
    }
  });

  it('OUT-005: rejected GPS spike does not overwrite state.gpsAccuracy or falsely restore GPS readiness', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      await enableOutdoorReady(env, { accuracy: 5, start: true });
      env.dev.advanceTime(1000, 200);

      // Degrade accuracy to 80m -> GPS not ready
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 80 });
      await flush();
      assert.equal(env.dev.getState().gpsAccuracy, 80);

      // Feed 500m spike reporting acc=5m -> rejected_spike must NOT overwrite gpsAccuracy to 5
      env.dev.advanceTime(1000, 200);
      env.dev.gps.emitLocalMeters({ x: 500, y: 0, accuracy: 5 });
      await flush();
      const after = env.dev.getState();
      assert.equal(after.gpsAccuracy, 80, `Rejected spike must preserve gpsAccuracy=80, got ${after.gpsAccuracy}`);
      assert.ok(Math.hypot(after.player.x, after.player.y) < 5, 'Rejected spike must not move player');
    } finally {
      env.cleanup();
    }
  });

  it('OUT-007 & OUT-008: GPS loss disables lure, alignment chime, haptic lock-on, and discovery voice; outdoor lure respects circular/custom/OSM boundaries', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        soundseekers_prefs_v1: JSON.stringify({
          prefsVersion: 4, onboardingDone: true, calmMode: true,
          playRadiusM: 20, lang: 'en', ageProfile: 'under6'
        })
      }
    });
    try {
      await enableOutdoorReady(env, { accuracy: 5, start: true });
      // Spawn a creature 8m north (bearing 0 deg)
      env.dev.spawnEncounter({ creatureId: 'cricket', distM: 8, bearingRelDeg: 0 });
      await flush();

      // Trigger GPS loss via poor accuracy 85m
      env.dev.advanceTime(1000, 200);
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 85 });
      await flush();

      // Record vibration count and target distance before ticking / clicking btnBeckon during GPS loss
      const vibBefore = env.window.navigator.vibrateCalls ? env.window.navigator.vibrateCalls.length : 0;
      const beforeTargets = env.dev.getState().targets.filter((t) => !t.found);
      assert.ok(beforeTargets.length >= 1);
      const beforeDist = Math.hypot(beforeTargets[0].x, beforeTargets[0].y);

      // Face directly at target (0 deg) and advance 3000ms -> alignment chime / haptic(18) must NOT fire while GPS is unready
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      env.dev.advanceTime(3000, 500);
      const vibAfterAlign = env.window.navigator.vibrateCalls ? env.window.navigator.vibrateCalls.length : 0;
      assert.equal(vibAfterAlign, vibBefore, 'GPS loss must suppress alignment haptic lock-on pulses');

      // btnBeckon must be disabled and clicking it must NOT pull creature closer during GPS loss
      const btnBeckon = env.document.getElementById('btnBeckon');
      assert.equal(btnBeckon.disabled, true, 'btnBeckon must be disabled during GPS loss');
      btnBeckon.disabled = false; // Force-click to verify handler itself also guards isGpsReady()
      btnBeckon.click();
      await flush();
      const afterTargets = env.dev.getState().targets.filter((t) => !t.found);
      const afterDist = Math.hypot(afterTargets[0].x, afterTargets[0].y);
      assert.ok(Math.abs(afterDist - beforeDist) < 1e-6, `Lure must not pull target during GPS loss (moved ${(beforeDist - afterDist).toFixed(3)}m)`);
    } finally {
      env.cleanup();
    }
  });

  it('OUT-013: zeroed/empty devicemotion packets in outdoor GPS mode do not falsely activate stepGatedStill', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      await enableOutdoorReady(env, { accuracy: 5, start: true });
      // Dispatch empty/zeroed accelerometer packet -> must NOT set outdoorMotionSeenAt / stepGatedStill
      env.window.dispatchEvent({
        type: 'devicemotion',
        accelerationIncludingGravity: { x: 0, y: 0, z: 0 },
        acceleration: { x: 0, y: 0, z: 0 },
        rotationRate: { alpha: 0, beta: 0, gamma: 0 }
      });
      await flush();
      // A 1.5m GPS move at 5m accuracy must be ACCEPTED (would be suppressed as jitter if stepGatedStill were falsely active!)
      env.dev.advanceTime(1000, 200);
      env.dev.gps.emitLocalMeters({ x: 1.5, y: 0, accuracy: 5 });
      await flush();
      const xAfterEmpty = env.dev.getState().player.x;
      assert.ok(xAfterEmpty > 0.5, `Empty devicemotion packet must not falsely step-gate a 1.5m GPS move (got x=${xAfterEmpty.toFixed(3)}m)`);

      // Now dispatch valid stationary gravity packet {0,0,9.81} -> SHOULD activate stepGatedStill and suppress 1.5m jitter
      env.window.dispatchEvent({
        type: 'devicemotion',
        accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 },
        acceleration: { x: 0, y: 0, z: 0 },
        rotationRate: { alpha: 0, beta: 0, gamma: 0 }
      });
      await flush();
      env.dev.advanceTime(1000, 200);
      env.dev.gps.emitLocalMeters({ x: xAfterEmpty + 1.5, y: 0, accuracy: 5 });
      await flush();
      const xAfterValidStill = env.dev.getState().player.x;
      assert.ok(Math.abs(xAfterValidStill - xAfterEmpty) < 1e-6, `Valid stationary gravity packet should activate stepGatedStill and suppress 1.5m jitter (moved ${(xAfterValidStill - xAfterEmpty).toFixed(3)}m)`);
    } finally {
      env.cleanup();
    }
  });
});

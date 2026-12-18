'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness');
const GpsNav = require('../engine/gps-navigator');

function metersToLatLon(x, y, origin) {
  const lat = origin.lat + (y / 111320);
  const lon = origin.lon + (x / (111320 * Math.cos((origin.lat * Math.PI) / 180)));
  return { lat, lon };
}

function makeGpsEnv(prefsOverrides = {}) {
  const env = createGameEnv({
    initialStorage: {
      soundseekers_prefs_v1: JSON.stringify(Object.assign({
        prefsVersion: 3,
        lang: 'en',
        onboardingDone: true,
        introHuntCompleted: true,
        hasPlayedIndoorBefore: true,
        mode: 'gps',
        outdoorAreaMode: 'radius',
        playRadiusM: 35,
        osmMode: 'off'
      }, prefsOverrides))
    }
  });
  env.dev.permissions.set({ geolocation: 'granted', motion: 'granted', orientation: 'granted' });
  return env;
}

test('DEFECT-1: continuous rejected spike bursts (30m, 45m, 60m, 120m, 250m) never widen speed gate or falsely promote to post-gap', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };

  for (const [jumpM, count, dtMs] of [[30, 10, 750], [30, 10, 1000], [45, 10, 750], [45, 10, 1000], [60, 10, 1000], [250, 20, 1000]]) {
    const env = makeGpsEnv();
    await env.dev.gps.start();
    env.dev.advanceTime(100, 100);
    let simEpoch = Date.now() + 100;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    env.dev.actions.start();

    for (let s = 0; s < 5; s++) {
      env.dev.advanceTime(1000, 1000);
      simEpoch += 1000;
      env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    }

    const badPt = metersToLatLon(0, jumpM, origin);
    for (let k = 1; k <= count; k++) {
      env.dev.advanceTime(dtMs, dtMs);
      simEpoch += dtMs;
      env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: simEpoch });
      const st = env.dev.getState();
      assert.ok(Math.hypot(st.player.x, st.player.y) < 2,
        `DEFECT-1 (${jumpM}m x${count} @${dtMs}ms): spike #${k} falsely moved player to (${st.player.x.toFixed(2)}, ${st.player.y.toFixed(2)})`);
    }

    // Resuming true (0,0) fixes must recover immediately with 0m walked credit
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 2);
    assert.equal(env.dev.world.getGpsReadiness().ready, true);
    const omText = (env.document.getElementById('omSummaryBox') && env.document.getElementById('omSummaryBox').textContent) || '';
    assert.match(omText, /Walk:\s*0m\b/, `DEFECT-1 (${jumpM}m): must credit 0m walked, got: ${omText}`);
    env.cleanup();
  }
});

test('BRAVO-7C3D-01: interleaved acc > 25m fixes during post-gap recovery must not wipe gpsPendingConfirm and deadlock', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const target = metersToLatLon(40, 0, origin);
  const env = makeGpsEnv();
  await env.dev.gps.start();
  env.dev.advanceTime(100, 100);
  let simEpoch = Date.now() + 100;
  env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
  env.dev.actions.start();

  // 20s genuine silence + 40m walk
  env.dev.advanceTime(20000, 1000);
  simEpoch += 20000;

  // Alternating acc=15m and acc=35m fixes at 1Hz -> must recover on 2nd acc=15m fix!
  env.dev.gps.emitFix({ lat: target.lat, lon: target.lon, accuracy: 15, timestamp: simEpoch });
  env.dev.advanceTime(1000, 1000); simEpoch += 1000;
  env.dev.gps.emitFix({ lat: target.lat, lon: target.lon, accuracy: 35, timestamp: simEpoch });
  env.dev.advanceTime(1000, 1000); simEpoch += 1000;
  env.dev.gps.emitFix({ lat: target.lat, lon: target.lon, accuracy: 15, timestamp: simEpoch });

  const st = env.dev.getState();
  assert.ok(Math.hypot(st.player.x - 40, st.player.y) < 5,
    `BRAVO-7C3D-01: Interleaved acc=35m fix deadlocked post-gap recovery (player.x=${st.player.x.toFixed(2)})`);
  env.cleanup();
});

test('BRAVO-7C3D-02 (RESIDUAL-NOTE-2): expired recovery eligibility is reflected immediately in getGpsReadinessState without a new fix', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const pt180 = metersToLatLon(180, 0, origin);
  const env = makeGpsEnv();
  await env.dev.gps.start();
  env.dev.advanceTime(100, 100);
  let simEpoch = Date.now() + 100;
  env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
  env.dev.actions.start();

  // 60s gap -> relocate to 180m (opens 20s eligibility)
  env.dev.advanceTime(60000, 1000); simEpoch += 60000;
  env.dev.gps.emitFix({ lat: pt180.lat, lon: pt180.lon, accuracy: 5, timestamp: simEpoch });
  env.dev.advanceTime(1000, 500); simEpoch += 1000;
  env.dev.gps.emitFix({ lat: pt180.lat, lon: pt180.lon, accuracy: 5, timestamp: simEpoch });

  // 1 trusted follow-up at T+14s, then 2 contradicting fixes at T+18s and T+19s
  env.dev.advanceTime(14000, 1000); simEpoch += 14000;
  env.dev.gps.emitFix({ lat: pt180.lat, lon: pt180.lon, accuracy: 5, timestamp: simEpoch });
  env.dev.advanceTime(4000, 1000); simEpoch += 4000;
  env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
  env.dev.advanceTime(1000, 1000); simEpoch += 1000;
  env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
  assert.equal(env.dev.world.getGpsReadiness().status, 'recovering', 'Setup: active contradiction count=2 reports recovering');

  // Advance clock 2s past 20s eligibility expiry (T+21s, ageMs=7s <= 18s) WITHOUT emitting a new fix
  env.dev.advanceTime(2000, 1000);
  const rdy = env.dev.world.getGpsReadiness();
  assert.notEqual(rdy.status, 'recovering',
    `RESIDUAL-NOTE-2: After 20s eligibility expires with no new fix, readiness must not stay stuck in 'recovering' (got ${JSON.stringify(rdy)})`);
  assert.equal(rdy.ready, true, 'With ageMs=7s and expired eligibility, GPS should report ready');
  env.cleanup();
});

test('Pure filterGpsPosition backward compatibility and 1.5x pedestrian speed gate with dtSilence', () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const p30 = metersToLatLon(0, 30, origin);
  // With continuous rejected observations (lastAnyObsAtMs 1s ago, lastTrustedObsAtMs 6s ago): MUST reject 30m spike
  const r1 = GpsNav.filterGpsPosition({
    lat: p30.lat, lon: p30.lon, acc: 5,
    origin, originAccuracy: 5, playerX: 0, playerY: 0, playerHeading: 0,
    lastMoveAtMs: 10000, lastTrustedObsAtMs: 10000, lastAnyObsAtMs: 15000, nowMs: 16000,
    gateBySpeed: true, canRefineOrigin: false
  });
  assert.equal(r1.action, 'rejected_spike', 'Continuous 1Hz delivery must reject 30m spike even 6s after last trusted fix');
  assert.ok(!r1.needsConfirm, 'Must not arm needsConfirm during continuous 1Hz delivery');

  // With genuine 8s silence while brisk-walking 20m (2.5 m/s): MUST accept cleanly
  const p20 = metersToLatLon(0, 20, origin);
  const r2 = GpsNav.filterGpsPosition({
    lat: p20.lat, lon: p20.lon, acc: 6,
    origin, originAccuracy: 5, playerX: 0, playerY: 0, playerHeading: 0,
    lastMoveAtMs: 10000, lastTrustedObsAtMs: 10000, lastAnyObsAtMs: 10000, nowMs: 18000,
    gateBySpeed: true, canRefineOrigin: false
  });
  assert.equal(r2.action, 'move', 'Genuine 8s silence with 20m brisk walk must be accepted');
});

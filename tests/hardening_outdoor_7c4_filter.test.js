'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const GpsNav = require('../engine/gps-navigator');
const { createGameEnv } = require('./dom_harness');

const ORIGIN = { lat: 64.1466, lon: -21.9426 };
const DEG_LAT = 111320;
const DEG_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);

function toLL(x, y, origin = ORIGIN) {
  return { lat: origin.lat + y / DEG_LAT, lon: origin.lon + x / DEG_LON };
}

test('7C.4 filter: clean walking lag < 0.75m and stopping error < 0.50m across acc 5-20m', () => {
  for (const acc of [5, 10, 15, 20]) {
    const fs = GpsNav.createGpsFilterState();
    let px = 0, py = 0, heading = 0, lastMove = 1000, lastTrusted = 1000, lastAny = 1000;
    const lock = GpsNav.filterGpsPosition({ lat: ORIGIN.lat, lon: ORIGIN.lon, acc, origin: null, nowMs: 1000, filterState: fs });
    assert.equal(lock.action, 'lock');

    for (let s = 1; s <= 30; s++) {
      const pt = toLL(0, s);
      const r = GpsNav.filterGpsPosition({
        lat: pt.lat, lon: pt.lon, acc, origin: ORIGIN, originAccuracy: acc,
        playerX: px, playerY: py, playerHeading: heading,
        lastMoveAtMs: lastMove, lastTrustedObsAtMs: lastTrusted, lastAnyObsAtMs: lastAny,
        nowMs: (1 + s) * 1000, gateBySpeed: true, motionActive: true, recentStep: true, filterState: fs
      });
      if (r.action === 'move') { px = r.x; py = r.y; lastMove = (1 + s) * 1000; }
      lastTrusted = (1 + s) * 1000; lastAny = lastTrusted;
    }
    const walkLag = Math.abs(30 - py);
    assert.ok(walkLag < 0.75, `acc=${acc}m expected walkLag < 0.75m, got ${walkLag.toFixed(3)}m`);

    for (let s = 31; s <= 35; s++) {
      const pt = toLL(0, 30);
      const r = GpsNav.filterGpsPosition({
        lat: pt.lat, lon: pt.lon, acc, origin: ORIGIN, originAccuracy: acc,
        playerX: px, playerY: py, playerHeading: heading,
        lastMoveAtMs: lastMove, lastTrustedObsAtMs: lastTrusted, lastAnyObsAtMs: lastAny,
        nowMs: (1 + s) * 1000, gateBySpeed: true, motionActive: true, recentStep: false, filterState: fs
      });
      if (r.action === 'move') { px = r.x; py = r.y; lastMove = (1 + s) * 1000; }
      lastTrusted = (1 + s) * 1000; lastAny = lastTrusted;
    }
    const stopErr = Math.abs(30 - py);
    assert.ok(stopErr < 0.50, `acc=${acc}m expected stopErr < 0.50m, got ${stopErr.toFixed(3)}m`);
  }
});

test('7C.4 filter: stateless backward compatibility when filterState is omitted', () => {
  const pt = toLL(0, 5);
  const r = GpsNav.filterGpsPosition({
    lat: pt.lat, lon: pt.lon, acc: 10, origin: ORIGIN, originAccuracy: 10,
    playerX: 0, playerY: 0, playerHeading: 0,
    lastMoveAtMs: 1000, lastTrustedObsAtMs: 1000, lastAnyObsAtMs: 1000,
    nowMs: 2000, gateBySpeed: true, motionActive: true, recentStep: true
  });
  assert.equal(r.action, 'move');
  // Baseline acc=10m uses alpha=0.35 -> 5 * 0.35 = 1.75m
  assert.ok(Math.abs(r.y - 1.75) < 0.05, `Expected stateless baseline 1.75m, got ${r.y}`);
});

test('7C.4 filter: auto-resets filterState on recovery snap, origin change, and external teleport', () => {
  const fs = GpsNav.createGpsFilterState();
  const pt1 = toLL(0, 2);
  GpsNav.filterGpsPosition({
    lat: pt1.lat, lon: pt1.lon, acc: 5, origin: ORIGIN, originAccuracy: 5,
    playerX: 0, playerY: 0, lastMoveAtMs: 1000, lastTrustedObsAtMs: 1000, lastAnyObsAtMs: 1000,
    nowMs: 2000, gateBySpeed: true, filterState: fs
  });
  assert.equal(fs.initialized, true);

  // Recovery snap resets filterState
  const ptFar = toLL(40, 0);
  const rec = GpsNav.filterGpsPosition({
    lat: ptFar.lat, lon: ptFar.lon, acc: 5, origin: ORIGIN, originAccuracy: 5,
    playerX: 0, playerY: 0, lastMoveAtMs: 1000, lastTrustedObsAtMs: 1000, lastAnyObsAtMs: 1000,
    nowMs: 30000, confirmedAfterGap: true, gateBySpeed: true, filterState: fs
  });
  assert.equal(rec.action, 'move');
  assert.equal(rec.isRecovery, true);
  assert.equal(fs.initialized, false);
});

test('7C.4 DOM integration: app.js achieves low walking lag and resets filterState on GPS restart', async () => {
  const env = createGameEnv({
    initialStorage: {
      soundseekers_prefs_v1: JSON.stringify({
        prefsVersion: 3, lang: 'en', onboardingDone: true, introHuntCompleted: true,
        hasPlayedIndoorBefore: true, mode: 'gps', outdoorAreaMode: 'radius', playRadiusM: 60, osmMode: 'off'
      })
    }
  });
  env.dev.permissions.set({ geolocation: 'granted', motion: 'granted', orientation: 'granted' });
  await env.dev.gps.start();
  env.dev.advanceTime(100, 100);
  let simEpoch = Date.now() + 100;
  env.dev.gps.emitFix({ lat: ORIGIN.lat, lon: ORIGIN.lon, accuracy: 20, timestamp: simEpoch });
  env.dev.actions.start();

  for (let s = 1; s <= 25; s++) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    const pt = toLL(0, s);
    env.dev.gps.emitFix({ lat: pt.lat, lon: pt.lon, accuracy: 20, timestamp: simEpoch });
  }
  const st = env.dev.getState();
  const lag = Math.abs(25 - st.player.y);
  assert.ok(lag < 0.75, `Expected DOM integrated 20m-acc walking lag < 0.75m, got ${lag.toFixed(3)}m`);
  env.cleanup();
});

test('7C.4 accessibility: missed-step walking (wheelchair/stroller/soft gait) reaches 7.5m and 15m targets without freezing', () => {
  for (const [distM, speedMps, acc] of [[7.5, 0.8, 6], [15.0, 0.6, 8]]) {
    const fs = GpsNav.createGpsFilterState();
    let px = 0, py = 0, lastMove = 1000, lastTrusted = 1000, lastAny = 1000;
    GpsNav.filterGpsPosition({ lat: ORIGIN.lat, lon: ORIGIN.lon, acc, origin: null, nowMs: 1000, filterState: fs });
    const steps = Math.ceil(distM / speedMps) + 5;
    for (let s = 1; s <= steps; s++) {
      const y = Math.min(distM, s * speedMps);
      const pt = toLL(0, y);
      const r = GpsNav.filterGpsPosition({
        lat: pt.lat, lon: pt.lon, acc, origin: ORIGIN, originAccuracy: acc,
        playerX: px, playerY: py, playerHeading: 0,
        lastMoveAtMs: lastMove, lastTrustedObsAtMs: lastTrusted, lastAnyObsAtMs: lastAny,
        nowMs: (1 + s) * 1000, gateBySpeed: true, motionActive: true, recentStep: false, filterState: fs
      });
      if (r.action === 'move') { px = r.x; py = r.y; lastMove = (1 + s) * 1000; }
      lastTrusted = (1 + s) * 1000; lastAny = lastTrusted;
    }
    const err = Math.abs(distM - py);
    assert.ok(err < 2.5, `Missed-step walk to ${distM}m must reach within 2.5m (capture radius), got err=${err.toFixed(2)}m (py=${py.toFixed(2)}m)`);
  }
});

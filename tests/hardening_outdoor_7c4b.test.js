'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const GpsNav = require('../engine/gps-navigator.js');

const ORIGIN = Object.freeze({ lat: 64.1466, lon: -21.9426 });
const DEG_LAT = 111320;
const DEG_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);

function toLL(x, y, origin = ORIGIN) {
  return { lat: origin.lat + y / DEG_LAT, lon: origin.lon + x / DEG_LON };
}

function makeRng(seed) {
  let s = seed >>> 0;
  function rand() {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function gauss() {
    return Math.sqrt(-2 * Math.log(Math.max(1e-12, rand()))) * Math.cos(2 * Math.PI * rand());
  }
  return { rand, gauss };
}

function runMissedStepSim({ sigma, failRate, speed, acc, trials, seed }) {
  const rng = makeRng(seed);
  let errSum = 0;
  let errCnt = 0;
  for (let tr = 0; tr < trials; tr++) {
    const fs = GpsNav.createGpsFilterState();
    let fx = 0, fy = 0, last = 1000, lastStep = -1e9;
    for (let s = 1; s <= 40; s++) {
      const nowMs = 1000 + s * 1000;
      const tx = speed * s;
      const ll = toLL(tx + rng.gauss() * sigma, rng.gauss() * sigma);
      if (rng.rand() >= failRate) lastStep = nowMs;
      const recentStep = (nowMs - lastStep) <= 4000;
      const r = GpsNav.filterGpsPosition({
        origin: ORIGIN, lat: ll.lat, lon: ll.lon, acc, nowMs,
        playerX: fx, playerY: fy, lastTrustedObsAtMs: last, lastAnyObsAtMs: last,
        gateBySpeed: true, motionActive: true, recentStep, filterState: fs
      });
      if (r.action === 'move') { fx = r.x; fy = r.y; }
      if (r.action === 'move' || r.action === 'jitter') last = nowMs;
      if (s >= 5) {
        errSum += Math.hypot(fx - tx, fy);
        errCnt++;
      }
    }
  }
  return errSum / errCnt;
}

test('7C.4b: noisy continuous missed-step walking beats 48da47f baseline by >20% at sigma=0.8m and sigma=1.6m', () => {
  const err08 = runMissedStepSim({ sigma: 0.8, failRate: 1.0, speed: 1.0, acc: 10, trials: 50, seed: 74901 });
  const err16 = runMissedStepSim({ sigma: 1.6, failRate: 1.0, speed: 1.0, acc: 10, trials: 50, seed: 74902 });
  assert.ok(err08 < 3.0, `Expected sigma=0.8m missed-step error < 3.0m (target >20% better than 3.9m), got ${err08.toFixed(3)}m`);
  assert.ok(err16 < 3.1, `Expected sigma=1.6m missed-step error < 3.1m (target >20% better than 3.95m), got ${err16.toFixed(3)}m`);
});

test('7C.4b: stationary drift and decoupled walkCredit suppress false walking credit without hurting genuine 15m walk', () => {
  const rng = makeRng(74903);
  const fsStat = GpsNav.createGpsFilterState();
  let fx = 0, fy = 0, nx = 0, ny = 0, last = 1000, lastStep = -1e9;
  let filtDisp = 0, walkCred = 0;
  const rho = 0.7;
  const scale = Math.sqrt(1 - rho * rho);
  for (let s = 1; s <= 300; s++) {
    const nowMs = 1000 + s * 1000;
    nx = rho * nx + scale * rng.gauss() * 2.5;
    ny = rho * ny + scale * rng.gauss() * 2.5;
    if (rng.rand() < 0.04) lastStep = nowMs;
    const recentStep = (nowMs - lastStep) <= 4000;
    const ll = toLL(nx, ny);
    const r = GpsNav.filterGpsPosition({
      origin: ORIGIN, lat: ll.lat, lon: ll.lon, acc: 10, nowMs,
      playerX: fx, playerY: fy, lastTrustedObsAtMs: last, lastAnyObsAtMs: last,
      gateBySpeed: true, motionActive: true, recentStep, filterState: fsStat
    });
    if (r.action === 'move') {
      assert.equal(typeof r.walkCredit, 'number');
      assert.ok(r.walkCredit >= 0 && r.walkCredit <= r.stepDist + 1.25 + 1e-6);
      filtDisp += r.stepDist;
      walkCred += r.walkCredit;
      assert.ok(walkCred <= filtDisp + 1e-9, `Cumulative walkCredit (${walkCred.toFixed(2)}m) must never exceed cumulative stepDist (${filtDisp.toFixed(2)}m)`);
      fx = r.x; fy = r.y;
    }
    if (r.action === 'move' || r.action === 'jitter') last = nowMs;
  }
  assert.ok(walkCred < filtDisp * 0.85, `Expected decoupled walkCredit (${walkCred.toFixed(1)}m) strictly below raw filter disp (${filtDisp.toFixed(1)}m)`);
  assert.ok(walkCred < 75, `Expected 5-min stationary walkCredit < 75m, got ${walkCred.toFixed(1)}m`);

  // Genuine 15m walk (motionActive=false) must receive full walking credit
  const fsWalk = GpsNav.createGpsFilterState();
  let wx = 0, wy = 0, wLast = 1000, wCred = 0;
  for (let s = 1; s <= 15; s++) {
    const nowMs = 1000 + s * 1000;
    const ll = toLL(s * 1.0, 0);
    const r = GpsNav.filterGpsPosition({
      origin: ORIGIN, lat: ll.lat, lon: ll.lon, acc: 5, nowMs,
      playerX: wx, playerY: wy, lastTrustedObsAtMs: wLast, lastAnyObsAtMs: wLast,
      gateBySpeed: true, motionActive: false, recentStep: false, filterState: fsWalk
    });
    if (r.action === 'move') {
      wCred += r.walkCredit;
      wx = r.x; wy = r.y;
    }
    if (r.action === 'move' || r.action === 'jitter') wLast = nowMs;
  }
  assert.ok(wCred >= 12.5 && wCred <= 15.5, `Expected 15m clean walk credit in [12.5, 15.5]m, got ${wCred.toFixed(2)}m`);
});

test('7C.4b: clean walking lag (<0.75m), stopping error (<0.50m), and accessibility gaits preserved without deadzones', () => {
  let worstLag = 0, worstStop = 0;
  for (const acc of [5, 10, 15, 20]) {
    const fs = GpsNav.createGpsFilterState();
    let px = 0, py = 0, last = 1000;
    for (let s = 1; s <= 35; s++) {
      const yT = Math.min(30, s);
      const r = GpsNav.filterGpsPosition({
        origin: { lat: 64, lon: -21 }, lat: 64 + yT / 111320, lon: -21, acc,
        nowMs: 1000 + s * 1000, playerX: px, playerY: py, lastTrustedObsAtMs: last, lastAnyObsAtMs: last,
        gateBySpeed: true, motionActive: true, recentStep: s <= 30, filterState: fs
      });
      if (r.action === 'move') { px = r.x; py = r.y; }
      if (r.action === 'move' || r.action === 'jitter') last = 1000 + s * 1000;
      if (s === 30) worstLag = Math.max(worstLag, Math.abs(30 - py));
      if (s === 35) worstStop = Math.max(worstStop, Math.abs(30 - py));
    }
  }
  assert.ok(worstLag < 0.75, `Expected clean walking lag < 0.75m, got ${worstLag.toFixed(3)}m`);
  assert.ok(worstStop < 0.50, `Expected stopping error < 0.50m, got ${worstStop.toFixed(3)}m`);

  // Accessibility gaits: slow cane (0.35 m/s), wheelchair (0.75 m/s, 100% missed), shuffling (0.50 m/s, 75% missed)
  const cane = runMissedStepSim({ sigma: 0.6, failRate: 0.60, speed: 0.35, acc: 8, trials: 30, seed: 74910 });
  const wheel = runMissedStepSim({ sigma: 0.8, failRate: 1.00, speed: 0.75, acc: 8, trials: 30, seed: 74911 });
  const shuf = runMissedStepSim({ sigma: 0.8, failRate: 0.75, speed: 0.50, acc: 8, trials: 30, seed: 74912 });
  assert.ok(cane < 1.2, `Expected slow cane error < 1.2m, got ${cane.toFixed(3)}m`);
  assert.ok(wheel < 2.0, `Expected wheelchair error < 2.0m, got ${wheel.toFixed(3)}m`);
  assert.ok(shuf < 1.5, `Expected shuffling error < 1.5m, got ${shuf.toFixed(3)}m`);
});

test('7C.4b: resetGpsFilterState clears all stateful fields and stateless calls remain backward compatible', () => {
  const fs = GpsNav.createGpsFilterState();
  for (let s = 1; s <= 6; s++) {
    const ll = toLL(s * 1.0, 0);
    GpsNav.filterGpsPosition({
      origin: ORIGIN, lat: ll.lat, lon: ll.lon, acc: 8, nowMs: 1000 + s * 1000,
      playerX: (s - 1) * 0.5, playerY: 0, lastTrustedObsAtMs: 1000 + (s - 1) * 1000,
      gateBySpeed: true, motionActive: false, recentStep: false, filterState: fs
    });
  }
  assert.ok(fs.win.length > 0);
  GpsNav.resetGpsFilterState(fs);
  assert.equal(fs.initialized, false);
  assert.equal(fs.win.length, 0);
  assert.equal(fs.moveConf, 0);
  assert.equal(fs.stillConf, 0);
  assert.equal(fs.stillFast, 0);
  assert.equal(fs.stillSlow, 0);
  assert.equal(fs.stepRateEma, 0);
  assert.equal(fs.anchorInit, false);

  // Stateless call (no filterState) still returns valid move with walkCredit === stepDist
  const ll = toLL(5, 0);
  const r = GpsNav.filterGpsPosition({
    origin: ORIGIN, lat: ll.lat, lon: ll.lon, acc: 8, nowMs: 2000,
    playerX: 0, playerY: 0, lastTrustedObsAtMs: 1000, gateBySpeed: true
  });
  assert.equal(r.action, 'move');
  assert.equal(r.walkCredit, r.stepDist);
  assert.equal(r.stillConf, 0);
});

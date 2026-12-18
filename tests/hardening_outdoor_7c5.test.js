'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const GpsNav = require('../engine/gps-navigator.js');
const { createGameEnv } = require('./dom_harness.js');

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

test('7C.5 Problem A: six 21m slow walks (0.35 m/s, 0 steps, seeds 349231..349236) credit >= 17.85m avg through DOM harness', async () => {
  const seeds = [349231, 349232, 349233, 349234, 349235, 349236];
  let sumWalked = 0;
  let minWalked = Infinity;
  for (const seed of seeds) {
    const rng = makeRng(seed);
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
    doc.getElementById('chkModeOutdoor').click();
    await new Promise((r) => setTimeout(r, 10));

    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 10 });
    env.dev.actions.start();
    env.dev.advanceTime(100);
    env.window.dispatchEvent({
      type: 'devicemotion',
      accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 },
      acceleration: { x: 0, y: 0, z: 0 },
      interval: 16
    });

    for (let s = 1; s <= 60; s++) {
      env.dev.advanceTime(1000);
      env.window.dispatchEvent({
        type: 'devicemotion',
        accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 },
        acceleration: { x: 0, y: 0, z: 0 },
        interval: 16
      });
      env.dev.gps.emitLocalMeters({
        x: 0.35 * s + rng.gauss() * 0.8,
        y: rng.gauss() * 0.8,
        accuracy: 10
      });
    }

    const btnOm = doc.getElementById('btnSpeakOm');
    env.speechSynthesis.cancel();
    btnOm.click();
    const spoken = env.dev.audio.inspect().lastSpokenText || '';
    const m = spoken.match(/(\d+)\s*(?:metres|meters|metrar|metra|meter)/i);
    assert.ok(m, `Expected walked metres in O&M speech for seed ${seed}, got: ${spoken}`);
    const walked = Number(m[1]);
    assert.ok(walked >= 16 && walked <= 24, `Seed ${seed} credited ${walked}m (expected 16..24m of 21m)`);
    sumWalked += walked;
    minWalked = Math.min(minWalked, walked);
    env.cleanup();
  }
  const avg = sumWalked / seeds.length;
  assert.ok(avg >= 17.85 && avg <= 24.15, `Expected 6-walk avg in [17.85, 24.15]m, got ${avg.toFixed(2)}m (min=${minWalked}m)`);
});

test('7C.5 Problem B: stationary 0.8m and 1.6m probes meet strict error and filter travel limits', () => {
  function runStill(sigma, seed) {
    const rng = makeRng(seed);
    let errSum = 0, cnt = 0, travSum = 0;
    for (let tr = 0; tr < 60; tr++) {
      const fs = GpsNav.createGpsFilterState();
      let px = 0, py = 0, last = 1000;
      for (let s = 1; s <= 60; s++) {
        const ll = toLL(rng.gauss() * sigma, rng.gauss() * sigma);
        const r = GpsNav.filterGpsPosition({
          origin: ORIGIN, lat: ll.lat, lon: ll.lon, acc: 10, nowMs: 1000 + s * 1000,
          playerX: px, playerY: py, lastTrustedObsAtMs: last, lastAnyObsAtMs: last,
          gateBySpeed: true, motionActive: true, recentStep: false, filterState: fs
        });
        if (r.action === 'move') {
          travSum += Math.hypot(r.x - px, r.y - py);
          px = r.x; py = r.y;
        }
        if (r.action === 'move' || r.action === 'jitter') last = 1000 + s * 1000;
        errSum += Math.hypot(px, py);
        cnt++;
      }
    }
    return { err: errSum / cnt, trav: travSum / 60 };
  }
  const s08 = runStill(0.8, 75901);
  const s16 = runStill(1.6, 75902);
  assert.ok(s08.err <= 0.021, `Expected still0.8 <= 0.021m, got ${s08.err.toFixed(4)}m`);
  assert.ok(s08.trav <= 0.030, `Expected travel0.8 <= 0.030m, got ${s08.trav.toFixed(4)}m`);
  assert.ok(s16.err <= 0.483, `Expected still1.6 <= 0.483m, got ${s16.err.toFixed(4)}m`);
  assert.ok(s16.trav <= 6.292, `Expected travel1.6 <= 6.292m, got ${s16.trav.toFixed(4)}m`);
});

test('7C.5 Echo A7a/A7b & Bounded Ring Buffer: duplicate/OOO timestamps preserve state and high-rate 250ms fixes keep bounded Float64Array', () => {
  const fs = GpsNav.createGpsFilterState();
  assert.ok(fs.win && fs.win.t instanceof Float64Array && fs.win.cap === 70);
  let px = 0, py = 0, last = 1000;
  // Walk 20s at 250ms cadence (80 fixes)
  for (let k = 1; k <= 80; k++) {
    const nowMs = 1000 + k * 250;
    const ll = toLL(k * 0.25, 0);
    const r = GpsNav.filterGpsPosition({
      origin: ORIGIN, lat: ll.lat, lon: ll.lon, acc: 8, nowMs,
      playerX: px, playerY: py, lastTrustedObsAtMs: last, lastAnyObsAtMs: last,
      gateBySpeed: true, motionActive: true, recentStep: false, filterState: fs
    });
    if (r.action === 'move') { px = r.x; py = r.y; }
    if (r.action === 'move' || r.action === 'jitter') last = nowMs;
  }
  const lenBeforeDup = fs.win.length;
  assert.ok(lenBeforeDup >= 20 && lenBeforeDup <= 70, `Expected bounded ring buffer length in [20, 70], got ${lenBeforeDup}`);

  // Inject duplicate (dt=0) and out-of-order (-500ms) timestamps -> must NOT wipe fs.win!
  const dupLL = toLL(20, 0);
  const rDup = GpsNav.filterGpsPosition({
    origin: ORIGIN, lat: dupLL.lat, lon: dupLL.lon, acc: 8, nowMs: last,
    playerX: px, playerY: py, lastTrustedObsAtMs: last, lastAnyObsAtMs: last,
    gateBySpeed: true, motionActive: true, recentStep: false, filterState: fs
  });
  assert.equal(rDup.action, 'jitter');
  assert.equal(fs.win.length, lenBeforeDup);

  const rOoo = GpsNav.filterGpsPosition({
    origin: ORIGIN, lat: dupLL.lat, lon: dupLL.lon, acc: 8, nowMs: last - 500,
    playerX: px, playerY: py, lastTrustedObsAtMs: last, lastAnyObsAtMs: last,
    gateBySpeed: true, motionActive: true, recentStep: false, filterState: fs
  });
  assert.equal(rOoo.action, 'jitter');
  assert.equal(fs.win.length, lenBeforeDup);
});

test('7C.5 Foxtrot Reset Paths: pause/resume and backgrounding reset outdoor GPS filter state cleanly', async () => {
  const env = createGameEnv();
  const doc = env.document;
  env.dev.advanceTime(10);
  env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
  doc.getElementById('chkModeOutdoor').click();
  await new Promise((r) => setTimeout(r, 10));

  env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 8 });
  env.dev.actions.start();
  for (let s = 1; s <= 6; s++) {
    env.dev.advanceTime(1000);
    env.dev.gps.emitLocalMeters({ x: s * 1.0, y: 0, accuracy: 8 });
  }
  // Pause should reset outdoor GPS filter state without throwing or breaking resume
  env.dev.actions.pause();
  env.dev.advanceTime(1000);
  env.dev.actions.start();
  env.dev.advanceTime(1000);
  env.dev.gps.emitLocalMeters({ x: 7.0, y: 0, accuracy: 8 });
  const st = env.dev.getState();
  assert.ok(Number.isFinite(st.player.x) && st.player.x > 5.0, `Expected clean tracking after pause/resume, got x=${st.player.x}`);

  // Background hide/show should also preserve finite tracking cleanly
  env.document.hidden = true;
  env.document.dispatchEvent({ type: 'visibilitychange' });
  env.dev.advanceTime(2000);
  env.document.hidden = false;
  env.document.dispatchEvent({ type: 'visibilitychange' });
  env.dev.advanceTime(1000);
  env.dev.gps.emitLocalMeters({ x: 8.0, y: 0, accuracy: 8 });
  const st2 = env.dev.getState();
  assert.ok(Number.isFinite(st2.player.x) && st2.player.x > 6.0, `Expected clean tracking after background/foreground, got x=${st2.player.x}`);
  env.cleanup();
});

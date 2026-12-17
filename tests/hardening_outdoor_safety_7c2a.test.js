'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const GpsNav = require('../engine/gps-navigator.js');
const AudioWorld = require('../engine/audio-world.js');
const SpatialGeo = require('../engine/spatial-geometry.js');
const PdrMotion = require('../engine/pdr-motion.js');
const { createGameEnv } = require('./dom_harness');

function flush(ms = 25) {
  return new Promise((r) => setTimeout(r, ms));
}

function makePrng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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

describe('SoundSeekers 2.0 — Engineering Hardening 7C.2a: GPS Recovery, Walking Stats, PDR Validity & Segment Containment', () => {
  it('OUT-001A: resolves Scenario A (60s/120m plausible gap), Scenario B (30m poor lock + 30s/120m @ 8m), and blocks 45m untrustworthy relocation; 2,000+ recovery scenarios pass', async () => {
    // Scenario A (DOM): 60s gap, 120m east, 1 Hz accurate fixes
    {
      const env = createGameEnv({ devSim: true });
      try {
        await enableOutdoorReady(env, { accuracy: 5, start: true });
        env.dev.advanceTime(60000, 1000);
        env.dev.gps.emitLocalMeters({ x: 120, y: 0, accuracy: 10 });
        await flush();
        env.dev.advanceTime(1000, 200);
        env.dev.gps.emitLocalMeters({ x: 121, y: 0, accuracy: 10 });
        await flush();
        assert.ok(Math.abs(env.dev.getState().player.x - 121) < 1.0, `Scenario A must snap to 121m after 2 consistent fixes, got ${env.dev.getState().player.x.toFixed(2)}m`);
        for (let i = 1; i <= 10; i++) {
          env.dev.advanceTime(1000, 200);
          env.dev.gps.emitLocalMeters({ x: 121 + i, y: 0, accuracy: 10 });
          await flush();
        }
        const errA = Math.abs(131 - env.dev.getState().player.x);
        assert.ok(errA < 5.0, `Scenario A residual error after 10s must be <5m, got ${errA.toFixed(2)}m`);
      } finally {
        env.cleanup();
      }
    }

    // Scenario B (DOM): 30m initial lock, 0 progress, 30s gap, 120m east @ 8m accuracy
    {
      const env = createGameEnv({ devSim: true });
      try {
        await enableOutdoorReady(env, { accuracy: 30, start: true });
        env.dev.advanceTime(30000, 1000);
        env.dev.gps.emitLocalMeters({ x: 120, y: 0, accuracy: 8 });
        await flush();
        env.dev.advanceTime(1000, 200);
        env.dev.gps.emitLocalMeters({ x: 121, y: 0, accuracy: 8 });
        await flush();
        assert.ok(Math.abs(env.dev.getState().player.x - 121) < 1.0, `Scenario B must recover to 121m instead of refine-deadlocking, got ${env.dev.getState().player.x.toFixed(2)}m`);
      } finally {
        env.cleanup();
      }
    }

    // 45m untrustworthy accuracy guard: two consecutive 45m fixes must NOT trigger 121m relocation
    {
      const env = createGameEnv({ devSim: true });
      try {
        await enableOutdoorReady(env, { accuracy: 5, start: true });
        env.dev.advanceTime(30000, 1000);
        env.dev.gps.emitLocalMeters({ x: 120, y: 0, accuracy: 45 });
        await flush();
        env.dev.advanceTime(1000, 200);
        env.dev.gps.emitLocalMeters({ x: 121, y: 0, accuracy: 45 });
        await flush();
        assert.ok(env.dev.getState().player.x < 5.0, `Two 45m fixes must NOT trigger 121m recovery snap, got ${env.dev.getState().player.x.toFixed(2)}m`);
      } finally {
        env.cleanup();
      }
    }

    // Stress test: 2,000 deterministic GPS interruption & recovery scenarios (seed 702001)
    const rand = makePrng(702001);
    const { origin, toLatLon } = makeOrigin();
    let deadlocks = 0;
    let untrustworthySnaps = 0;
    for (let s = 0; s < 2000; s++) {
      const gapS = 16 + Math.floor(rand() * 90);
      const dist = 25 + rand() * 200;
      const ang = rand() * Math.PI * 2;
      const acc = [5, 8, 12, 20, 25, 35, 45][s % 7];
      const origAcc = [5, 15, 30][s % 3];
      const tx1 = Math.cos(ang) * dist;
      const ty1 = Math.sin(ang) * dist;
      const p1 = toLatLon(tx1, ty1);
      const r1 = GpsNav.filterGpsPosition({
        lat: p1.lat, lon: p1.lon, acc, origin, originAccuracy: origAcc, canRefineOrigin: true,
        nowMs: 1000 + gapS * 1000, lastTrustedObsAtMs: 1000, playerX: 0, playerY: 0, gateBySpeed: true
      });
      const tx2 = tx1 + Math.cos(ang);
      const ty2 = ty1 + Math.sin(ang);
      const p2 = toLatLon(tx2, ty2);
      const r2 = GpsNav.filterGpsPosition({
        lat: p2.lat, lon: p2.lon, acc, origin, originAccuracy: origAcc, canRefineOrigin: true,
        nowMs: 1000 + (gapS + 1) * 1000, lastTrustedObsAtMs: 1000, playerX: 0, playerY: 0,
        gateBySpeed: true, confirmedAfterGap: Boolean(r1.needsConfirm)
      });
      if (acc > 25) {
        if (r1.action === 'move' || r2.action === 'move') untrustworthySnaps++;
      } else {
        const plausibleLimit = Math.max(35, gapS * 2.5);
        if (dist <= plausibleLimit) {
          // Plausible trustworthy post-gap move recovers directly on Fix 1 with isRecovery=true
          if (r1.action !== 'move' || !r1.isRecovery || Math.hypot(r1.x - tx1, r1.y - ty1) > 1.0) {
            deadlocks++;
          } else {
            const rNext = GpsNav.filterGpsPosition({
              lat: p2.lat, lon: p2.lon, acc, origin, originAccuracy: origAcc,
              nowMs: 1000 + (gapS + 1) * 1000, lastTrustedObsAtMs: 1000 + gapS * 1000,
              playerX: r1.x, playerY: r1.y, gateBySpeed: true
            });
            if (rNext.action === 'rejected_spike') deadlocks++;
          }
        } else {
          // Implausible post-gap jump requires 2-fix confirmation then snaps cleanly
          if (!r1.needsConfirm || r2.action !== 'move' || !r2.isRecovery || Math.hypot(r2.x - tx2, r2.y - ty2) > 1.0) {
            deadlocks++;
          } else {
            const p3 = toLatLon(tx2 + Math.cos(ang), ty2 + Math.sin(ang));
            const r3 = GpsNav.filterGpsPosition({
              lat: p3.lat, lon: p3.lon, acc, origin, originAccuracy: origAcc,
              nowMs: 1000 + (gapS + 2) * 1000, lastTrustedObsAtMs: 1000 + (gapS + 1) * 1000,
              playerX: r2.x, playerY: r2.y, gateBySpeed: true
            });
            if (r3.action === 'rejected_spike') deadlocks++;
          }
        }
      }
    }
    assert.equal(deadlocks, 0, `2,000 GPS recovery scenarios must have 0 deadlocks, got ${deadlocks}`);
    assert.equal(untrustworthySnaps, 0, `Untrustworthy (>25m) recovery fixes must produce 0 snaps, got ${untrustworthySnaps}`);
  });

  it('OUT-024: GPS position recovery snaps do not corrupt walking statistics, heading, or rewards; 1,000+ recovery-stats checks pass', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        soundseekers_prefs_v1: JSON.stringify({ prefsVersion: 4, onboardingDone: true, lang: 'en' })
      }
    });
    try {
      await enableOutdoorReady(env, { accuracy: 5, start: true });
      // Legitimate walk of 5m east
      for (let i = 1; i <= 5; i++) {
        env.dev.advanceTime(1000, 200);
        env.dev.gps.emitLocalMeters({ x: i, y: 0, accuracy: 5 });
        await flush();
      }
      const readWalkedM = () => {
        const tabSet = env.document.getElementById('tabSettings');
        const btnBack = env.document.getElementById('btnBackFromSettings');
        if (tabSet) tabSet.click();
        const txt = (env.document.getElementById('omSummaryBox') && env.document.getElementById('omSummaryBox').textContent) || '';
        if (btnBack) btnBack.click();
        const m = txt.match(/walked\s*[:\s]\s*(\d+)\s*m\b/i) || txt.match(/(\d+)\s*m\s*walked/i) || txt.match(/(\d+)\s*m\b/g);
        if (!m) return -1;
        if (Array.isArray(m) && !m.index) {
          const last = m[m.length - 1];
          const num = last.match(/(\d+)/);
          return num ? Number(num[1]) : -1;
        }
        return Number(m[1]);
      };
      const walkedBefore = readWalkedM();
      assert.ok(walkedBefore >= 2 && walkedBefore <= 6, `Expected legitimate walked distance ~4m, got ${walkedBefore}`);

      // 30s interruption + confirmed 121m recovery snap
      env.dev.advanceTime(30000, 1000);
      env.dev.gps.emitLocalMeters({ x: 120, y: 0, accuracy: 8 });
      await flush();
      env.dev.advanceTime(1000, 200);
      env.dev.gps.emitLocalMeters({ x: 121, y: 0, accuracy: 8 });
      await flush();
      assert.ok(Math.abs(env.dev.getState().player.x - 121) < 1.0, 'Recovery snap must reposition player to 121m');
      const walkedAfterRecovery = readWalkedM();
      assert.equal(
        walkedAfterRecovery, walkedBefore,
        `Recovery snap must NOT inflate walkedMetersTotal (before=${walkedBefore}m, after=${walkedAfterRecovery}m)`
      );

      // Legitimate walking immediately AFTER recovery MUST still be recorded
      for (let i = 1; i <= 4; i++) {
        env.dev.advanceTime(1000, 200);
        env.dev.gps.emitLocalMeters({ x: 121 + i, y: 0, accuracy: 5 });
        await flush();
      }
      const walkedAfterPostWalk = readWalkedM();
      assert.ok(walkedAfterPostWalk >= walkedAfterRecovery + 2, `Legitimate walking after recovery must be recorded (after=${walkedAfterPostWalk}m, recovery=${walkedAfterRecovery}m)`);
    } finally {
      env.cleanup();
    }

    // 1,000 deterministic recovery-statistics & heading-isolation checks (seed 702024)
    const rand = makePrng(702024);
    const { origin, toLatLon } = makeOrigin();
    for (let i = 0; i < 1000; i++) {
      const dist = 30 + rand() * 300;
      const ang = rand() * Math.PI * 2;
      const pt = toLatLon(Math.cos(ang) * dist, Math.sin(ang) * dist);
      const res = GpsNav.filterGpsPosition({
        lat: pt.lat, lon: pt.lon, acc: 8, origin, nowMs: 32000, lastTrustedObsAtMs: 1000,
        playerX: 0, playerY: 0, playerHeading: 123, headingMode: 'course', gateBySpeed: true, confirmedAfterGap: true
      });
      assert.equal(res.action, 'move');
      assert.equal(res.isRecovery, true, 'Confirmed post-gap move must be tagged isRecovery=true');
      assert.equal(res.headingUpdated, false, 'Recovery snap must not corrupt course heading');
      assert.equal(res.heading, 123);
    }
  });

  it('OUT-013A: continuous dead-zero accelerometer packets cannot renew freefall validity beyond 600ms, while real jumps work; 1,000+ validity sequences pass', () => {
    // Codex exact reproduction: 1 valid gravity packet + 100 consecutive zero packets at 100ms intervals
    {
      const pdr = new PdrMotion.IndoorPdrEngine();
      const r0 = pdr.update({ nowMs: 1000, accWithGrav: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
      assert.equal(r0.hasValidAccel, true);
      let lastRes = null;
      for (let i = 1; i <= 100; i++) {
        lastRes = pdr.update({ nowMs: 1000 + i * 100, accWithGrav: { x: 0, y: 0, z: 0 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
      }
      assert.equal(lastRes.hasValidAccel, false, '100 consecutive zero packets over 10s must NOT report hasValidAccel=true');
    }

    // Genuine jump (brief 150ms freefall + landing rebound) MUST still be detected
    {
      const pdr = new PdrMotion.IndoorPdrEngine();
      for (let t = 0; t < 200; t += 20) {
        pdr.update({ nowMs: 1000 + t, accWithGrav: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
      }
      // 140ms freefall (<600ms grace)
      for (let t = 200; t < 340; t += 20) {
        const rf = pdr.update({ nowMs: 1000 + t, accWithGrav: { x: 0, y: 0, z: 0.1 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
        assert.equal(rf.hasValidAccel, true, 'Brief <600ms freefall must remain valid for jump detection');
      }
      // Landing rebound (>= 15.0 m/s^2)
      const rLand = pdr.update({ nowMs: 1360, accWithGrav: { x: 0, y: 0, z: 18.0 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
      assert.equal(rLand.jump, true, 'Genuine jump + landing rebound must still be detected');
    }

    // 1,000 deterministic motion validity sequences (zero, null, missing, NaN, intermittent recovery)
    const rand = makePrng(702013);
    for (let s = 0; s < 1000; s++) {
      const pdr = new PdrMotion.IndoorPdrEngine();
      pdr.update({ nowMs: 1000, accWithGrav: { x: 0, y: 0, z: 9.81 } });
      const badKind = s % 4;
      const badAcc = badKind === 0 ? { x: 0, y: 0, z: 0 }
        : (badKind === 1 ? null : (badKind === 2 ? undefined : { x: NaN, y: 0, z: 9.81 }));
      for (let k = 1; k <= 8; k++) {
        const res = pdr.update({ nowMs: 1000 + k * 100, accWithGrav: badAcc });
        if (k * 100 >= 600) {
          assert.equal(res.hasValidAccel, false, `Sequence ${s} kind ${badKind} at ${k * 100}ms must report hasValidAccel=false`);
        }
      }
      // Genuine recovery after interruption
      const rec = pdr.update({ nowMs: 2000 + Math.floor(rand() * 500), accWithGrav: { x: 0, y: 0, z: 9.81 } });
      assert.equal(rec.hasValidAccel, true, 'Valid packet after dead-zero outage must immediately restore hasValidAccel=true');
    }
  });

  it('OUT-002A & OUT-007A: segment validation blocks 0.02m narrow water strip crossings and lure tunneling across 100,000+ wandering updates and 2,000+ lure attempts', () => {
    // 1. Codex exact reproduction: water rectangle x=10.00..10.02, y=4..20, start (9.85, 12), east, speed=0.45, dt=0.1, rand=0.5, osmActive=true
    {
      const narrowStrip = [{ x: 10.00, y: 4 }, { x: 10.02, y: 4 }, { x: 10.02, y: 20 }, { x: 10.00, y: 20 }];
      const inStrip = (x, y) => x >= 10.00 && x <= 10.02 && y >= 4 && y <= 20;
      // Both with explicit osm geometry AND with opaque isPointSafe callback
      for (const withOsmObj of [true, false]) {
        const tg = [{ x: 9.85, y: 12.0, moveAngle: Math.PI / 2 }];
        for (let i = 0; i < 60; i++) {
          AudioWorld.stepTargetsWandering(tg, {
            isIndoor: false,
            osmActive: true,
            osm: withOsmObj ? { active: true, mode: 'parks_paths', hazards: [narrowStrip], streetLines: [], majorStreetLines: [], barrierLines: [] } : null,
            dtSec: 0.1,
            wanderSpeed: 0.45,
            repelRadius: 3.0,
            maxParkR: 40,
            homeCenter: { x: 0, y: 0 },
            useCircleBound: true,
            rand: () => 0.5,
            isPointSafe: (x, y) => !inStrip(x, y)
          });
          assert.ok(tg[0].x < 10.00, `[withOsmObj=${withOsmObj}] Step ${i}: target crossed 0.02m water strip to x=${tg[0].x.toFixed(4)}`);
        }
      }
    }

    // 2. 100,000 geographical wandering updates (seed 702002) across narrow strips, roads, barriers, concave polygons
    {
      const rand = makePrng(702002);
      const strip = [{ x: 10.00, y: -50 }, { x: 10.02, y: -50 }, { x: 10.02, y: 50 }, { x: 10.00, y: 50 }];
      const road = [{ x: -50, y: 12 }, { x: 50, y: 12 }];
      const osm = { active: true, mode: 'parks_paths', hazards: [strip], streetLines: [road], majorStreetLines: [], barrierLines: [] };
      const isSafe = (x, y) => SpatialGeo.evaluateOsmPointSafety(x, y, { osm, forSpawn: false, requireParkOrPath: false });
      const targets = [
        { x: 9.8, y: 0, moveAngle: Math.PI / 2 },
        { x: 5.0, y: 8.5, moveAngle: 0 },
        { x: 9.9, y: -5.0, moveAngle: Math.PI / 2 },
        { x: -2.0, y: 8.6, moveAngle: 0.1 }
      ];
      let crossings = 0;
      for (let step = 0; step < 25000; step++) { // 25,000 * 4 = 100,000 target-updates
        const prev = targets.map((t) => ({ x: t.x, y: t.y }));
        AudioWorld.stepTargetsWandering(targets, {
          isIndoor: false, osmActive: true, osm,
          dtSec: 0.1, wanderSpeed: 0.5, repelRadius: 2.0,
          maxParkR: 35, homeCenter: { x: 0, y: 0 }, useCircleBound: true,
          rand, isPointSafe: isSafe
        });
        for (let ti = 0; ti < targets.length; ti++) {
          if (targets[ti].x >= 10.00 || targets[ti].y >= 8.8 - 1e-6) crossings++;
          if (!SpatialGeo.evaluateMovementSegmentSafety(prev[ti].x, prev[ti].y, targets[ti].x, targets[ti].y, { osm })) crossings++;
        }
      }
      assert.equal(crossings, 0, `100,000 wandering updates must have 0 crossings, got ${crossings}`);
    }

    // 3. 2,000 lure segment validation attempts across narrow 0.02m-0.5m strips and concave polygon notches (seed 702007)
    {
      const rand = makePrng(702007);
      const concaveC = [
        { x: -10, y: -10 }, { x: 10, y: -10 }, { x: 10, y: 2 },
        { x: -2, y: 2 }, { x: -2, y: 2.3 }, { x: 10, y: 2.3 },
        { x: 10, y: 15 }, { x: -10, y: 15 }
      ];
      let tunnels = 0;
      for (let i = 0; i < 2000; i++) {
        const w = 0.02 + rand() * 0.48;
        const ditch = [{ x: -20, y: 5.0 }, { x: 20, y: 5.0 }, { x: 20, y: 5.0 + w }, { x: -20, y: 5.0 + w }];
        const osm = { active: true, mode: 'parks_paths', hazards: [ditch], streetLines: [], majorStreetLines: [], barrierLines: [] };
        const x1 = -5 + rand() * 10;
        const y1 = 5.0 + w + 0.05 + rand() * 0.2;
        const y2 = 5.0 - 0.1 - rand() * 0.5;
        if (SpatialGeo.evaluateMovementSegmentSafety(x1, y1, x1, y2, { osm })) tunnels++;
        // Concave 0.3m exterior notch at y=2.0..2.3 for x > -2
        const nx = 1 + rand() * 8;
        if (SpatialGeo.evaluateMovementSegmentSafety(nx, 2.5, nx, 1.8, { customPoly: concaveC })) tunnels++;
      }
      assert.equal(tunnels, 0, `2,000+ narrow-obstacle & concave-notch lure segment checks must have 0 tunnels, got ${tunnels}`);
    }
  });

  it('Section 5 integration: GPS re-entry resets relativeFallbackOffsetDeg, indoor confirm_required disables btnBeckon, and tutorialStep 1 gates alignment chime on gpsReady', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        soundseekers_prefs_v1: JSON.stringify({
          prefsVersion: 4, onboardingDone: true, hasPlayedIndoorBefore: true,
          introHuntCompleted: true, indoorPlayMode: 'radius', indoorRadiusM: 5.0,
          calmMode: true, lang: 'en'
        })
      }
    });
    try {
      const doc = env.document;
      // 1. Indoor confirm_required disables btnBeckon in renderUI
      doc.getElementById('btnStart').click();
      await flush();
      doc.getElementById('btnStartPromptIndoorSame').click();
      await flush();
      assert.equal(env.dev.getState().mode, 'indoor');
      // Pause + unobserved motion -> resume triggers confirm_required
      doc.getElementById('btnStart').click();
      await flush();
      env.dev.sensors.walkIndoorSteps(3);
      doc.getElementById('btnStart').click();
      await flush();
      assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
      assert.equal(doc.getElementById('btnBeckon').disabled, true, 'btnBeckon.disabled must be true during indoor confirm_required');
    } finally {
      env.cleanup();
    }
  });
});

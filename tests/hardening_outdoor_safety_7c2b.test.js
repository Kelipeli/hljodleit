'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const GpsNav = require('../engine/gps-navigator.js');
const AudioWorld = require('../engine/audio-world.js');
const SpatialGeo = require('../engine/spatial-geometry.js');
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

describe('SoundSeekers 2.0 — Engineering Hardening 7C.2b: Corroborated GPS Recovery & Custom Polygon Containment', () => {
  it('OUT-001B: rejects single erroneous post-gap observation in DOM and across Codex 160-scenario matrix while preserving corroborated recovery', async () => {
    // 1. Codex exact DOM reproduction: (0,0) -> 60s gap -> 1 erroneous obs at (120,0) @ 5m -> 11 correct obs at (0,0) @ 5m
    {
      const env = createGameEnv({
        devSim: true,
        initialStorage: {
          soundseekers_prefs_v1: JSON.stringify({ prefsVersion: 4, onboardingDone: true, lang: 'en', calmMode: true })
        }
      });
      try {
        await enableOutdoorReady(env, { accuracy: 5, start: true });
        env.dev.advanceTime(60000, 1000);
        // Single erroneous observation at (120, 0) reporting 5m accuracy
        env.dev.gps.emitLocalMeters({ x: 120, y: 0, accuracy: 5 });
        await flush();
        assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 1.0,
          `Single erroneous post-gap obs must NOT relocate player, got x=${env.dev.getState().player.x.toFixed(2)}m`);
        // Positioning-dependent lure must be disabled while recovery confirmation is pending
        assert.equal(env.document.getElementById('btnBeckon').disabled, true, 'Lure must be suppressed during unresolved recovery');

        // 11 subsequent correct observations at (0, 0) @ 5m at 1 Hz
        for (let i = 0; i < 11; i++) {
          env.dev.advanceTime(1000, 200);
          env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5 });
          await flush();
        }
        const finalErr = Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y);
        assert.ok(finalErr < 1.0, `11 subsequent true fixes at (0,0) must keep player at (0,0), got err=${finalErr.toFixed(2)}m`);
      } finally {
        env.cleanup();
      }
    }

    // 2. Codex complete 160-scenario matrix (5 gaps x 4 accs x 8 displacements)
    {
      const { origin, toLatLon } = makeOrigin();
      const gaps = [16, 30, 60, 120, 300];
      const accs = [5, 10, 20, 25];
      const disps = [30, 45, 60, 90, 120, 180, 240, 300];
      let failedScenarios = 0;
      let totalMatrix = 0;
      for (const gapS of gaps) {
        for (const acc of accs) {
          for (const disp of disps) {
            totalMatrix++;
            let cur = { x: 0, y: 0 };
            let lastTrusted = 1000;
            let pending = null;
            const now1 = 1000 + gapS * 1000;
            const pBad = toLatLon(disp, 0);
            const r1 = GpsNav.filterGpsPosition({
              lat: pBad.lat, lon: pBad.lon, acc, origin, nowMs: now1, lastTrustedObsAtMs: lastTrusted,
              playerX: cur.x, playerY: cur.y, gateBySpeed: true, confirmedAfterGap: false
            });
            if (r1.action === 'move') { cur = { x: r1.x, y: r1.y }; lastTrusted = now1; }
            else if (r1.needsConfirm) { pending = { lat: pBad.lat, lon: pBad.lon, acc, ts: now1 }; }

            // 11 subsequent true observations at (0, 0) @ 5m
            const pTrue = toLatLon(0, 0);
            for (let k = 1; k <= 11; k++) {
              const nowK = now1 + k * 1000;
              let confirmed = false;
              if (pending) {
                const age = nowK - pending.ts;
                if (age <= 12000) {
                  const d = SpatialGeo.gpsToMeters(pTrue.lat, pTrue.lon, pending);
                  const maxAgree = Math.min(20, Math.max(8, ((pending.acc || 10) + 5) * 0.5 + (age / 1000) * 2.2));
                  if (Math.hypot(d.x, d.y) <= maxAgree) confirmed = true;
                }
                pending = null;
              }
              const rk = GpsNav.filterGpsPosition({
                lat: pTrue.lat, lon: pTrue.lon, acc: 5, origin, nowMs: nowK, lastTrustedObsAtMs: lastTrusted,
                playerX: cur.x, playerY: cur.y, gateBySpeed: true, confirmedAfterGap: confirmed
              });
              if (rk.action === 'move') { cur = { x: rk.x, y: rk.y }; lastTrusted = nowK; }
              else if (rk.action === 'jitter') { lastTrusted = nowK; }
              else if (rk.needsConfirm) { pending = { lat: pTrue.lat, lon: pTrue.lon, acc: 5, ts: nowK }; }
            }
            if (Math.hypot(cur.x, cur.y) > 25) failedScenarios++;
          }
        }
      }
      assert.equal(totalMatrix, 160);
      assert.equal(failedScenarios, 0, `Codex 160-scenario matrix must have 0 scenarios with >25m residual error, got ${failedScenarios}`);
    }

    // 3. 5,000+ deterministic adversarial recovery sequences (seed 702101)
    {
      const rand = makePrng(702101);
      const { origin, toLatLon } = makeOrigin();
      let falseRelocations = 0;
      let recoveryDeadlocks = 0;
      let artificialStats = 0;

      for (let i = 0; i < 5000; i++) {
        const mode = i % 5;
        const gapS = 16 + Math.floor(rand() * 180);
        const dist = 25 + rand() * 250;
        const ang = rand() * Math.PI * 2;
        const acc = [5, 8, 12, 18, 25][i % 5];
        const now1 = 1000 + gapS * 1000;

        if (mode === 0) {
          // Stationary + single erroneous outlier -> 0 false relocation
          const pBad = toLatLon(Math.cos(ang) * dist, Math.sin(ang) * dist);
          const r1 = GpsNav.filterGpsPosition({
            lat: pBad.lat, lon: pBad.lon, acc, origin, nowMs: now1, lastTrustedObsAtMs: 1000,
            playerX: 0, playerY: 0, gateBySpeed: true
          });
          if (r1.action === 'move') falseRelocations++;
        } else if (mode === 1) {
          // Two conflicting erroneous spikes -> 0 false relocation
          const p1 = toLatLon(Math.cos(ang) * dist, Math.sin(ang) * dist);
          const p2 = toLatLon(-Math.cos(ang) * dist, -Math.sin(ang) * dist);
          const r1 = GpsNav.filterGpsPosition({
            lat: p1.lat, lon: p1.lon, acc, origin, nowMs: now1, lastTrustedObsAtMs: 1000,
            playerX: 0, playerY: 0, gateBySpeed: true
          });
          const dAgree = SpatialGeo.gpsToMeters(p2.lat, p2.lon, p1);
          const maxAgree = Math.min(20, Math.max(8, acc + 2.2));
          const r2 = GpsNav.filterGpsPosition({
            lat: p2.lat, lon: p2.lon, acc, origin, nowMs: now1 + 1000, lastTrustedObsAtMs: 1000,
            playerX: 0, playerY: 0, gateBySpeed: true, confirmedAfterGap: Boolean(r1.needsConfirm && Math.hypot(dAgree.x, dAgree.y) <= maxAgree)
          });
          if (r1.action === 'move' || r2.action === 'move') falseRelocations++;
        } else if (mode === 2) {
          // Legitimate displaced movement: 2 consistent fixes -> snaps cleanly with isRecovery=true, Fix 3 tracks normally
          const tx1 = Math.cos(ang) * dist;
          const ty1 = Math.sin(ang) * dist;
          const p1 = toLatLon(tx1, ty1);
          const p2 = toLatLon(tx1 + Math.cos(ang), ty1 + Math.sin(ang));
          const r1 = GpsNav.filterGpsPosition({
            lat: p1.lat, lon: p1.lon, acc, origin, originAccuracy: 30, canRefineOrigin: true,
            nowMs: now1, lastTrustedObsAtMs: 1000, playerX: 0, playerY: 0, gateBySpeed: true
          });
          const r2 = GpsNav.filterGpsPosition({
            lat: p2.lat, lon: p2.lon, acc, origin, originAccuracy: 30, canRefineOrigin: true,
            nowMs: now1 + 1000, lastTrustedObsAtMs: 1000, playerX: 0, playerY: 0,
            gateBySpeed: true, confirmedAfterGap: Boolean(r1.needsConfirm)
          });
          if (!r1.needsConfirm || r2.action !== 'move' || Math.hypot(r2.x - (tx1 + Math.cos(ang)), r2.y - (ty1 + Math.sin(ang))) > 1.0) {
            recoveryDeadlocks++;
          } else {
            if (!r2.isRecovery) artificialStats++;
            const p3 = toLatLon(tx1 + 2 * Math.cos(ang), ty1 + 2 * Math.sin(ang));
            const r3 = GpsNav.filterGpsPosition({
              lat: p3.lat, lon: p3.lon, acc, origin, nowMs: now1 + 2000, lastTrustedObsAtMs: now1 + 1000,
              playerX: r2.x, playerY: r2.y, gateBySpeed: true
            });
            if (r3.action === 'rejected_spike') recoveryDeadlocks++;
          }
        } else if (mode === 3) {
          // Alternating accurate/inaccurate (acc=45m) -> 0 untrustworthy relocation
          const p1 = toLatLon(Math.cos(ang) * dist, Math.sin(ang) * dist);
          const r1 = GpsNav.filterGpsPosition({
            lat: p1.lat, lon: p1.lon, acc: 45, origin, nowMs: now1, lastTrustedObsAtMs: 1000,
            playerX: 0, playerY: 0, gateBySpeed: true
          });
          const r2 = GpsNav.filterGpsPosition({
            lat: p1.lat, lon: p1.lon, acc: 45, origin, nowMs: now1 + 1000, lastTrustedObsAtMs: 1000,
            playerX: 0, playerY: 0, gateBySpeed: true, confirmedAfterGap: true
          });
          if (r1.action === 'move' || r2.action === 'move') falseRelocations++;
        } else {
          // Interrupted confirmation (>12s between Fix 1 and Fix 2) -> does NOT snap on stale Fix 2
          const p1 = toLatLon(Math.cos(ang) * dist, Math.sin(ang) * dist);
          const r1 = GpsNav.filterGpsPosition({
            lat: p1.lat, lon: p1.lon, acc, origin, nowMs: now1, lastTrustedObsAtMs: 1000,
            playerX: 0, playerY: 0, gateBySpeed: true
          });
          // 15s later -> pendAge > 12s so confirmedAfterGap is false
          const r2 = GpsNav.filterGpsPosition({
            lat: p1.lat, lon: p1.lon, acc, origin, nowMs: now1 + 15000, lastTrustedObsAtMs: 1000,
            playerX: 0, playerY: 0, gateBySpeed: true, confirmedAfterGap: false
          });
          if (r1.action === 'move' || r2.action === 'move') falseRelocations++;
        }
      }
      assert.equal(falseRelocations, 0, `5,000 adversarial sequences must have 0 false relocations, got ${falseRelocations}`);
      assert.equal(recoveryDeadlocks, 0, `5,000 adversarial sequences must have 0 recovery deadlocks, got ${recoveryDeadlocks}`);
      assert.equal(artificialStats, 0, `All recovery snaps must set isRecovery=true, got ${artificialStats} untagged`);
    }
  });

  it('OUT-002B: custom polygon wandering enforces segment containment without OSM across Codex reproduction and 100,000+ updates', () => {
    // 1. Codex exact reproduction polygon (osmActive=false, useCustomBound=true)
    const codexPoly = [
      { x: 0, y: 0 }, { x: 26, y: 0 }, { x: 26, y: 25 },
      { x: 10.02, y: 25 }, { x: 10.02, y: 4 }, { x: 10, y: 4 },
      { x: 10, y: 25 }, { x: 0, y: 25 }
    ];
    {
      const tg = [{ x: 9.85, y: 12, moveAngle: Math.PI / 2, _lastSafeX: 9.85, _lastSafeY: 12 }];
      for (let i = 0; i < 180; i++) {
        AudioWorld.stepTargetsWandering(tg, {
          isIndoor: false, osmActive: false, useCustomBound: true, customPoly: codexPoly,
          dtSec: 0.1, wanderSpeed: 0.45, repelRadius: 3.0, maxParkR: 35,
          homeCenter: { x: 5, y: 12 }, rand: () => 0.5, isPointSafe: () => true
        });
        assert.ok(tg[0].x < 10.0, `Step ${i}: creature crossed 0.02m concave polygon indentation without OSM to x=${tg[0].x.toFixed(4)}`);
      }
    }

    // 2. Opaque callback large-step (segLen = 0.45m) substep sampling check
    {
      const inStrip = (x, y) => x >= 10.00 && x <= 10.02 && y >= 4 && y <= 20;
      const tg = [{ x: 9.999, y: 12, moveAngle: Math.PI / 2 }];
      AudioWorld.stepTargetsWandering(tg, {
        isIndoor: false, osmActive: true, dtSec: 0.3, wanderSpeed: 1.5, repelRadius: 3.0,
        maxParkR: 40, homeCenter: { x: 0, y: 0 }, useCircleBound: true,
        rand: () => 0.5, isPointSafe: (x, y) => !inStrip(x, y)
      });
      assert.ok(tg[0].x < 10.00, `Opaque callback 0.45m step must not tunnel 0.02m strip, got x=${tg[0].x.toFixed(4)}`);
    }

    // 3. 100,000 deterministic custom-boundary movement updates across concave, rotated, and narrow polygons (seed 702102)
    {
      const rand = makePrng(702102);
      const rotatePoly = (pts, deg) => {
        const r = (deg * Math.PI) / 180;
        const c = Math.cos(r), s = Math.sin(r);
        return pts.map((p) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c }));
      };
      const rotatedConcave = rotatePoly(codexPoly, 33);
      const startRot = rotatePoly([{ x: 9.85, y: 12 }, { x: 5, y: 12 }], 33);
      const tgsCodex = [
        { x: 9.85, y: 12, moveAngle: Math.PI / 2 },
        { x: 10.2, y: 12, moveAngle: -Math.PI / 2 }
      ];
      const tgsRot = [
        { x: startRot[0].x, y: startRot[0].y, moveAngle: 0.8 },
        { x: startRot[1].x, y: startRot[1].y, moveAngle: 2.1 }
      ];
      let violations = 0;
      for (let step = 0; step < 25000; step++) { // 25,000 * 4 = 100,000 target-updates
        const prevC = tgsCodex.map((t) => ({ x: t.x, y: t.y }));
        const prevR = tgsRot.map((t) => ({ x: t.x, y: t.y }));
        AudioWorld.stepTargetsWandering(tgsCodex, {
          isIndoor: false, osmActive: false, useCustomBound: true, customPoly: codexPoly,
          dtSec: 0.1, wanderSpeed: 0.5, repelRadius: 2.0, maxParkR: 35,
          homeCenter: { x: 5, y: 12 }, rand, isPointSafe: () => true
        });
        AudioWorld.stepTargetsWandering(tgsRot, {
          isIndoor: false, osmActive: false, useCustomBound: true, customPoly: rotatedConcave,
          dtSec: 0.1, wanderSpeed: 0.5, repelRadius: 2.0, maxParkR: 35,
          homeCenter: startRot[1], rand, isPointSafe: () => true
        });
        for (let k = 0; k < 2; k++) {
          if (!SpatialGeo.pointInPolygon(tgsCodex[k].x, tgsCodex[k].y, codexPoly) ||
              SpatialGeo.segmentIntersectsPolygon(prevC[k].x, prevC[k].y, tgsCodex[k].x, tgsCodex[k].y, codexPoly)) {
            violations++;
          }
          if (!SpatialGeo.pointInPolygon(tgsRot[k].x, tgsRot[k].y, rotatedConcave) ||
              SpatialGeo.segmentIntersectsPolygon(prevR[k].x, prevR[k].y, tgsRot[k].x, tgsRot[k].y, rotatedConcave)) {
            violations++;
          }
        }
      }
      assert.equal(violations, 0, `100,000 custom-polygon wandering updates must have 0 violations, got ${violations}`);
    }
  });
});

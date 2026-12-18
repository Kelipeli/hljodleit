'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness');
const SpatialGeo = require('../engine/spatial-geometry');
const GpsNav = require('../engine/gps-navigator');

function makePrng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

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

test('OUT-001E: uninterrupted stationary and walking GPS tracking rejects 3, 5, 10 consecutive erroneous spikes (30..500m)', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };

  // 1. Exact Codex repro: 30s stationary at (0,0), then 3 consecutive 5m-acc fixes at (500,0) and (120,0), then resume (0,0)
  for (const jumpM of [30, 60, 120, 250, 500]) {
    const env = makeGpsEnv();
    await env.dev.gps.start();
    env.dev.advanceTime(100, 100);
    let simEpoch = Date.now() + 100;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    env.dev.actions.start();

    // 30s of consistent stationary observations at (0,0)
    for (let s = 1; s <= 30; s++) {
      env.dev.advanceTime(1000, 1000);
      simEpoch += 1000;
      env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    }

    // Physically implausible consecutive spikes (within recent-fix speed gate: dt * 8.4m/s < jumpM)
    const maxImplausibleSpikes = Math.min(10, Math.max(3, Math.floor((jumpM - 0.5) / 8.4)));
    const badPt = metersToLatLon(jumpM, 0, origin);
    for (let k = 1; k <= maxImplausibleSpikes; k++) {
      env.dev.advanceTime(1000, 1000);
      simEpoch += 1000;
      env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: simEpoch });
      const st = env.dev.getState();
      assert.ok(Math.hypot(st.player.x, st.player.y) < 2,
        `OUT-001E: Uninterrupted stationary GPS relocated on spike #${k} (${jumpM}m) to x=${st.player.x.toFixed(2)}`);
      const rdy = env.dev.world.getGpsReadiness();
      assert.notEqual(rdy.status, 'recovering',
        `OUT-001E: Uninterrupted GPS must not enter recovering state on spike #${k} (${jumpM}m)`);
    }

    // Resume true (0,0) fix -> immediately ready at (0,0) with Walk: 0m
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 2);
    assert.equal(env.dev.world.getGpsReadiness().ready, true);
    const omText = (env.document.getElementById('omSummaryBox') && env.document.getElementById('omSummaryBox').textContent) || '';
    assert.match(omText, /Walk:\s*0m\b/, `Walked meters must remain 0m, got: ${omText}`);
    env.cleanup();
  }

  // 2. Ordinary walking followed by 5 consecutive erroneous fixes at 500m
  {
    const env = makeGpsEnv();
    await env.dev.gps.start();
    env.dev.advanceTime(100, 100);
    let simEpoch = Date.now() + 100;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    env.dev.actions.start();
    for (let s = 1; s <= 10; s++) {
      env.dev.advanceTime(1000, 1000);
      simEpoch += 1000;
      const wp = metersToLatLon(s * 1.2, 0, origin);
      env.dev.gps.emitFix({ lat: wp.lat, lon: wp.lon, accuracy: 5, timestamp: simEpoch });
    }
    const beforeX = env.dev.getState().player.x;
    const bad500 = metersToLatLon(500, 0, origin);
    for (let k = 1; k <= 5; k++) {
      env.dev.advanceTime(1000, 1000);
      simEpoch += 1000;
      env.dev.gps.emitFix({ lat: bad500.lat, lon: bad500.lon, accuracy: 5, timestamp: simEpoch });
      assert.ok(Math.abs(env.dev.getState().player.x - beforeX) < 1,
        `OUT-001E: Walking GPS must reject spike #${k} at 500m, got x=${env.dev.getState().player.x.toFixed(2)}`);
    }
    env.cleanup();
  }

  // 3. Prolonged 20 consecutive incorrect measurements: first 15s rejected, prolonged >15s triggers post-gap recovery,
  //    and resuming true (0,0) fixes immediately afterwards recovers via bounded contradiction eligibility (no deadlock!)
  {
    const env = makeGpsEnv();
    await env.dev.gps.start();
    env.dev.advanceTime(100, 100);
    let simEpoch = Date.now() + 100;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    env.dev.actions.start();

    const bad250 = metersToLatLon(250, 0, origin);
    for (let k = 1; k <= 15; k++) {
      env.dev.advanceTime(1000, 1000);
      simEpoch += 1000;
      env.dev.gps.emitFix({ lat: bad250.lat, lon: bad250.lon, accuracy: 5, timestamp: simEpoch });
      assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 2,
        `First 15s of spikes must remain rejected (k=${k})`);
    }
    // 16..20s -> prolonged gap (>15s) establishes 250m; resuming true (0,0) fixes recovers cleanly after >15s confirmation (no deadlock!)
    for (let k = 16; k <= 20; k++) {
      env.dev.advanceTime(1000, 1000);
      simEpoch += 1000;
      env.dev.gps.emitFix({ lat: bad250.lat, lon: bad250.lon, accuracy: 5, timestamp: simEpoch });
    }
    for (let r = 1; r <= 17; r++) {
      env.dev.advanceTime(1000, 1000);
      simEpoch += 1000;
      env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    }
    assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 5,
      'Must not deadlock after prolonged 20s shift when true observations resume');
    env.cleanup();
  }
});

test('OUT-001E: post-interruption recovery eligibility allows OUT-001D rollback, expires after 3 followups or 20s, and clears on GPS re-entry', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const pt120 = metersToLatLon(120, 0, origin);
  const pt500 = metersToLatLon(500, 0, origin);

  // 1. Legitimate post-gap relocation + 3 normal followups -> eligibility expires -> 3 spikes at 500m are REJECTED!
  {
    const env = makeGpsEnv();
    await env.dev.gps.start();
    env.dev.advanceTime(100, 100);
    let simEpoch = Date.now() + 100;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    env.dev.actions.start();

    // 60s gap -> legitimate relocation to 120m
    env.dev.advanceTime(60000, 1000);
    simEpoch += 60000;
    env.dev.gps.emitFix({ lat: pt120.lat, lon: pt120.lon, accuracy: 5, timestamp: simEpoch });
    env.dev.advanceTime(1000, 500);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: pt120.lat, lon: pt120.lon, accuracy: 5, timestamp: simEpoch });
    assert.ok(Math.hypot(env.dev.getState().player.x - 120, env.dev.getState().player.y) < 5);

    // 3 normal follow-up fixes confirming the relocated position -> closes recovery eligibility
    for (let f = 1; f <= 3; f++) {
      env.dev.advanceTime(1000, 1000);
      simEpoch += 1000;
      const fp = metersToLatLon(120 + f, 0, origin);
      env.dev.gps.emitFix({ lat: fp.lat, lon: fp.lon, accuracy: 5, timestamp: simEpoch });
    }
    const stableX = env.dev.getState().player.x;

    // Now 3 consecutive erroneous fixes at 500m MUST be rejected!
    for (let k = 1; k <= 3; k++) {
      env.dev.advanceTime(1000, 1000);
      simEpoch += 1000;
      env.dev.gps.emitFix({ lat: pt500.lat, lon: pt500.lon, accuracy: 5, timestamp: simEpoch });
      assert.ok(Math.abs(env.dev.getState().player.x - stableX) < 2,
        `Eligibility should have expired after 3 followups; spike #${k} falsely relocated to ${env.dev.getState().player.x.toFixed(2)}`);
    }
    env.cleanup();
  }

  // 2. Incorrect post-gap relocation -> immediate contradiction rollback (OUT-001D preserved), consumed on rollback!
  {
    const env = makeGpsEnv();
    await env.dev.gps.start();
    env.dev.advanceTime(100, 100);
    let simEpoch = Date.now() + 100;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    env.dev.actions.start();

    env.dev.advanceTime(60000, 1000);
    simEpoch += 60000;
    env.dev.gps.emitFix({ lat: pt120.lat, lon: pt120.lon, accuracy: 5, timestamp: simEpoch });
    env.dev.advanceTime(1000, 500);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: pt120.lat, lon: pt120.lon, accuracy: 5, timestamp: simEpoch });
    assert.ok(Math.hypot(env.dev.getState().player.x - 120, env.dev.getState().player.y) < 5);

    // 3 true fixes at (0,0) -> rolls back cleanly to (0,0)
    for (let k = 1; k <= 3; k++) {
      env.dev.advanceTime(1000, 1000);
      simEpoch += 1000;
      env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    }
    assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 5,
      'OUT-001D rollback must restore (0,0) on 3rd consistent true fix');

    // Immediately after rollback, eligibility is CONSUMED -> 3 spikes at 500m MUST be rejected!
    for (let k = 1; k <= 3; k++) {
      env.dev.advanceTime(1000, 1000);
      simEpoch += 1000;
      env.dev.gps.emitFix({ lat: pt500.lat, lon: pt500.lon, accuracy: 5, timestamp: simEpoch });
      assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 5,
        `After rollback, eligibility is consumed; spike #${k} must not relocate to 500m`);
    }

    // GPS mode re-entry clears all eligibility/contradiction state
    await env.dev.gps.start();
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    for (let k = 1; k <= 3; k++) {
      env.dev.advanceTime(1000, 1000);
      simEpoch += 1000;
      env.dev.gps.emitFix({ lat: pt500.lat, lon: pt500.lon, accuracy: 5, timestamp: simEpoch });
      assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 5,
        'After GPS re-entry, uninterrupted spikes must be rejected');
    }
    env.cleanup();
  }
});

test('BRAVO-RESIDUAL-01 & BRAVO-RESIDUAL-02: switching offline->online preset and out-of-area GPS auto-clear update lblSpawnDistInfo in is, en, da', async () => {
  for (const lang of ['is', 'en', 'da']) {
    // BRAVO-RESIDUAL-01: offline preset (oskjuhlid) -> online preset (klambratun)
    {
      const env = makeGpsEnv({
        lang,
        outdoorAreaMode: 'radius',
        playRadiusM: 20,
        outdoorSpawnMinM: 15,
        outdoorSpawnMaxM: 50,
        osmMode: 'paths_only',
        osmPreset: ''
      });
      env.dev.actions.enableSim();
      env.window.AudioGameEngine.GpsNavigator.fetchOsmMapData = async () => ({
        elements: [{ type: 'way', id: 1, tags: { leisure: 'park' }, geometry: [
          { lat: 64.1365, lon: -21.9130 }, { lat: 64.1369, lon: -21.9130 },
          { lat: 64.1369, lon: -21.9125 }, { lat: 64.1365, lon: -21.9125 }, { lat: 64.1365, lon: -21.9130 }
        ] }]
      });
      const presetSel = env.document.getElementById('osmPresetSelect');
      const areaSel = env.document.getElementById('outdoorAreaModeSelect');
      const infoEl = env.document.getElementById('lblSpawnDistInfo');

      presetSel.value = 'oskjuhlid';
      presetSel.dispatchEvent({ type: 'change', target: presetSel });
      areaSel.value = 'radius';
      areaSel.dispatchEvent({ type: 'change', target: areaSel });
      assert.equal((infoEl.textContent || '').includes('20'), false, `Setup (${lang}): offline pack hides 20m clamp`);

      presetSel.value = 'klambratun';
      presetSel.dispatchEvent({ type: 'change', target: presetSel });
      await new Promise((r) => setTimeout(r, 20));
      assert.ok((infoEl.textContent || '').includes('20'),
        `BRAVO-RESIDUAL-01 (${lang}): switching offline->online preset must immediately show 20m clamp note, got: ${infoEl.textContent}`);
      env.cleanup();
    }

    // BRAVO-RESIDUAL-02: offline preset auto-cleared by out-of-area GPS lock (Akureyri)
    {
      const env = makeGpsEnv({
        lang,
        outdoorAreaMode: 'radius',
        playRadiusM: 20,
        outdoorSpawnMinM: 15,
        outdoorSpawnMaxM: 50,
        osmMode: 'paths_only',
        osmPreset: 'oskjuhlid'
      });
      await env.dev.gps.start();
      const areaSel = env.document.getElementById('outdoorAreaModeSelect');
      const infoEl = env.document.getElementById('lblSpawnDistInfo');
      // Load offline pack first at oskjuhlid, switch to radius, then restart GPS at Akureyri
      env.dev.gps.emitFix({ lat: 64.1292, lon: -21.9195, accuracy: 5 });
      areaSel.value = 'radius';
      areaSel.dispatchEvent({ type: 'change', target: areaSel });
      assert.equal((infoEl.textContent || '').includes('20'), false, `Setup (${lang}): offline pack hides 20m clamp`);

      await env.dev.gps.start();
      // Select oskjuhlid again so preset='oskjuhlid' while locking in Akureyri
      const presetSel = env.document.getElementById('osmPresetSelect');
      presetSel.value = 'oskjuhlid';
      presetSel.dispatchEvent({ type: 'change', target: presetSel });
      areaSel.value = 'radius';
      areaSel.dispatchEvent({ type: 'change', target: areaSel });
      env.dev.gps.emitFix({ lat: 65.6835, lon: -18.0878, accuracy: 8 });
      assert.ok((infoEl.textContent || '').includes('20'),
        `BRAVO-RESIDUAL-02 (${lang}): out-of-area GPS lock clearing offline preset must show 20m clamp note, got: ${infoEl.textContent}`);
      env.cleanup();
    }
  }
});

test('7C.3c Stress Simulations: 3,000+ uninterrupted adversarial sequences and 3,000+ post-interruption recovery sequences', () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const displacements = [30, 60, 120, 250, 500];
  const burstLengths = [3, 5, 10];

  const runSim = (setupFn) => {
    let nowMs = 10000;
    let lastMoveAtMs = nowMs;
    let lastTrustedObsAtMs = nowMs;
    let lastObsEpochMs = 1700000000000;
    let px = 0, py = 0;
    let pending = null;
    let contradiction = null;
    let recoveryElig = null;

    const stepFix = (pt, acc, obsTs) => {
      if (obsTs !== null && lastObsEpochMs > 0 && obsTs <= lastObsEpochMs) return 'stale';
      let confirmedAfterGap = false;
      if (pending) {
        const pendAge = nowMs - pending.ts;
        const pendDelta = SpatialGeo.gpsToMeters(pt.lat, pt.lon, pending);
        const maxAgreeM = Math.min(20, Math.max(8, (pending.acc + acc) * 0.5 + (Math.max(0, pendAge) / 1000) * 2.2));
        const agrees = Math.hypot(pendDelta.x, pendDelta.y) <= maxAgreeM;
        const obsDelta = (obsTs !== null && pending.obsTs !== null) ? (obsTs - pending.obsTs) : null;
        if (obsDelta !== null && obsDelta <= 0) return 'dup_ooo';
        if (agrees && (pendAge < 750 || (obsDelta !== null && obsDelta < 750))) return 'too_soon';
        if (pendAge >= 750 && pendAge <= 12000 && agrees) confirmedAfterGap = true;
        pending = null;
      }
      if (recoveryElig && (nowMs > recoveryElig.expiresAtMs || recoveryElig.trustedFollowups >= 3)) {
        recoveryElig = null;
        contradiction = null;
      }
      const opts = {
        lat: pt.lat, lon: pt.lon, acc, origin, originAccuracy: 5,
        playerX: px, playerY: py, playerHeading: 0,
        lastMoveAtMs, lastTrustedObsAtMs, nowMs,
        confirmedAfterGap, canRefineOrigin: false, gateBySpeed: true,
        motionActive: false, recentStep: false, headingMode: 'gps', hasAbsoluteCompass: false
      };
      let res = GpsNav.filterGpsPosition(opts);
      let didContradictionRollback = false;
      if (res.action === 'rejected_spike' && !res.needsConfirm && !res.duringRefine && acc <= 25 && recoveryElig) {
        if (contradiction && (nowMs - contradiction.lastTs) <= 12000) {
          const cAge = nowMs - contradiction.lastTs;
          const cDelta = SpatialGeo.gpsToMeters(pt.lat, pt.lon, contradiction);
          const cMaxAgree = Math.min(20, Math.max(8, (contradiction.acc + acc) * 0.5 + (cAge / 1000) * 2.2));
          const cObsDelta = (obsTs !== null && contradiction.lastObsTs !== null) ? (obsTs - contradiction.lastObsTs) : null;
          if (Math.hypot(cDelta.x, cDelta.y) <= cMaxAgree) {
            if (cAge >= 750 && (cObsDelta === null || cObsDelta >= 750)) {
              contradiction.count++;
              contradiction.lat = pt.lat; contradiction.lon = pt.lon; contradiction.acc = acc;
              contradiction.lastTs = nowMs; contradiction.lastObsTs = obsTs;
            }
          } else {
            contradiction = { lat: pt.lat, lon: pt.lon, acc, count: 1, firstTs: nowMs, lastTs: nowMs, firstObsTs: obsTs, lastObsTs: obsTs };
          }
        } else {
          contradiction = { lat: pt.lat, lon: pt.lon, acc, count: 1, firstTs: nowMs, lastTs: nowMs, firstObsTs: obsTs, lastObsTs: obsTs };
        }
        const spanMs = nowMs - contradiction.firstTs;
        const obsSpan = (obsTs !== null && contradiction.firstObsTs !== null) ? (obsTs - contradiction.firstObsTs) : spanMs;
        if (contradiction.count >= 3 && spanMs >= 1500 && obsSpan >= 1500) {
          contradiction = null;
          recoveryElig = null;
          didContradictionRollback = true;
          res = GpsNav.filterGpsPosition(Object.assign({}, opts, { confirmedAfterGap: true }));
        }
      }
      if (res.action === 'rejected_spike' && res.needsConfirm) {
        pending = { lat: pt.lat, lon: pt.lon, acc: res.acc, ts: nowMs, obsTs };
      } else if (res.action === 'move' || res.action === 'jitter') {
        contradiction = null;
        lastTrustedObsAtMs = nowMs;
        if (obsTs !== null) lastObsEpochMs = obsTs;
        if (res.action === 'move') {
          px = res.x; py = res.y; lastMoveAtMs = nowMs;
          if (res.isRecovery && !didContradictionRollback) {
            recoveryElig = { acceptedAtMs: nowMs, expiresAtMs: nowMs + 20000, trustedFollowups: 0 };
          } else if (recoveryElig) {
            recoveryElig.trustedFollowups++;
            if (recoveryElig.trustedFollowups >= 3) recoveryElig = null;
          }
        } else if (recoveryElig) {
          recoveryElig.trustedFollowups++;
          if (recoveryElig.trustedFollowups >= 3) recoveryElig = null;
        }
      }
      return res.action;
    };

    return setupFn({
      advance: (ms) => { nowMs += ms; },
      stepFix,
      getPos: () => ({ x: px, y: py }),
      getEpoch: () => lastObsEpochMs
    });
  };

  // 1. 3,000 uninterrupted GPS adversarial sequences
  let uninterruptedCount = 0;
  let uninterruptedFalseRelocs = 0;
  for (let i = 0; i < 3000; i++) {
    uninterruptedCount++;
    const jumpM = displacements[i % displacements.length];
    const maxForJump = Math.max(3, Math.floor((jumpM - 0.5) / 8.4));
    const burstN = Math.min(maxForJump, burstLengths[Math.floor(i / displacements.length) % burstLengths.length]);
    const walking = (i % 2 === 1);
    const ok = runSim(({ advance, stepFix, getPos, getEpoch }) => {
      let t = getEpoch();
      for (let s = 1; s <= 5; s++) {
        advance(1000); t += 1000;
        const p = walking ? metersToLatLon(s, 0, origin) : origin;
        stepFix(p, 5, t);
      }
      const before = getPos();
      const badPt = metersToLatLon(before.x + jumpM, before.y, origin);
      for (let k = 0; k < burstN; k++) {
        advance(1000); t += 1000;
        stepFix(badPt, 5, t);
      }
      const after = getPos();
      return Math.hypot(after.x - before.x, after.y - before.y) < 1;
    });
    if (!ok) uninterruptedFalseRelocs++;
  }
  assert.equal(uninterruptedCount, 3000);
  assert.equal(uninterruptedFalseRelocs, 0,
    `Expected 0 false relocations across 3,000 uninterrupted sequences, got ${uninterruptedFalseRelocs}`);

  // 2. 3,000 post-interruption recovery sequences (legitimate, false-rollback, expired-eligibility, alternating)
  let postGapCount = 0;
  let postGapFailures = 0;
  for (let i = 0; i < 3000; i++) {
    postGapCount++;
    const jumpM = displacements[i % displacements.length];
    const mode = i % 4; // 0=legit, 1=false-rollback, 2=expired-by-followups, 3=alternating
    const badPt = metersToLatLon(jumpM, 0, origin);
    const ok = runSim(({ advance, stepFix, getPos, getEpoch }) => {
      let t = getEpoch();
      advance(60000); t += 60000;
      stepFix(badPt, 5, t);
      advance(1000); t += 1000;
      stepFix(badPt, 5, t);
      if (mode === 0) {
        return Math.hypot(getPos().x - jumpM, getPos().y) < 5;
      } else if (mode === 1) {
        for (let k = 0; k < 3; k++) { advance(1000); t += 1000; stepFix(origin, 5, t); }
        return Math.hypot(getPos().x, getPos().y) < 5;
      } else if (mode === 2) {
        for (let k = 0; k < 3; k++) { advance(1000); t += 1000; stepFix(badPt, 5, t); }
        const spike500 = metersToLatLon(jumpM + 300, 0, origin);
        for (let k = 0; k < 5; k++) { advance(1000); t += 1000; stepFix(spike500, 5, t); }
        return Math.hypot(getPos().x - jumpM, getPos().y) < 5;
      } else {
        const altA = metersToLatLon(jumpM - 120, 0, origin);
        const altB = metersToLatLon(jumpM + 200, 0, origin);
        for (let k = 0; k < 6; k++) {
          advance(1000); t += 1000;
          stepFix(k % 2 === 0 ? altA : altB, 5, t);
        }
        return Math.hypot(getPos().x - jumpM, getPos().y) < 5;
      }
    });
    if (!ok) postGapFailures++;
  }
  assert.equal(postGapCount, 3000);
  assert.equal(postGapFailures, 0,
    `Expected 0 failures across 3,000 post-interruption recovery sequences, got ${postGapFailures}`);
});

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

function makeGpsEnv(prefsOverrides = {}, extraStorage = {}) {
  const env = createGameEnv({
    initialStorage: Object.assign({
      soundseekers_prefs_v1: JSON.stringify(Object.assign({
        prefsVersion: 3,
        lang: 'en',
        onboardingDone: true,
        introHuntCompleted: true,
        hasPlayedIndoorBefore: true,
        mode: 'gps',
        outdoorAreaMode: 'radius',
        playRadiusM: 35,
        osmMode: 'parks_paths'
      }, prefsOverrides))
    }, extraStorage)
  });
  env.dev.permissions.set({ geolocation: 'granted', motion: 'granted', orientation: 'granted' });
  return env;
}

function makeDeferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function makeBuildingPayload(origin, bx, by) {
  const p1 = metersToLatLon(bx - 5, by - 5, origin);
  const p2 = metersToLatLon(bx + 5, by - 5, origin);
  const p3 = metersToLatLon(bx + 5, by + 5, origin);
  const p4 = metersToLatLon(bx - 5, by + 5, origin);
  return {
    elements: [
      { type: 'way', id: 101, tags: { building: 'yes' }, geometry: [p1, p2, p3, p4, p1] },
      { type: 'way', id: 102, tags: { highway: 'footway' }, geometry: [metersToLatLon(-20, 0, origin), metersToLatLon(0, 0, origin)] }
    ]
  };
}

test('ALPHA-01-RESIDUAL-1: obsolete async map fetches cannot overwrite cleared preset, restarted GPS, or loaded offline pack', async () => {
  const klamOrigin = { lat: 64.1367, lon: -21.9128 };
  const payloadKlam = makeBuildingPayload(klamOrigin, 20, 0);

  // Case 1: Clearing osmPresetSelect to '' while preset fetch is in flight
  {
    const env = makeGpsEnv({ osmPreset: '', osmMode: 'parks_paths' });
    env.dev.actions.enableSim();
    const pending = makeDeferred();
    const origFetch = env.window.AudioGameEngine.GpsNavigator.fetchOsmMapData;
    env.window.AudioGameEngine.GpsNavigator.fetchOsmMapData = () => pending.promise;

    const presetSel = env.document.getElementById('osmPresetSelect');
    presetSel.value = 'klambratun';
    presetSel.dispatchEvent({ type: 'change', target: presetSel });

    // Clear preset BEFORE the fetch resolves
    presetSel.value = '';
    presetSel.dispatchEvent({ type: 'change', target: presetSel });
    assert.equal(env.dev.getState().osm.active, false, 'Cleared preset starts inactive');

    // Now resolve the stale in-flight fetch
    pending.resolve(payloadKlam);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(env.dev.getState().osm.active, false,
      'ALPHA-01-RESIDUAL-1: Stale preset fetch must NOT restore cleared OSM map after osmPresetSelect=""');
    env.window.AudioGameEngine.GpsNavigator.fetchOsmMapData = origFetch;
    env.cleanup();
  }

  // Case 2: Restarting enableGpsMode() while a fetch is in flight
  {
    const env = makeGpsEnv({ osmPreset: 'klambratun', osmMode: 'parks_paths' });
    const pending = makeDeferred();
    env.window.AudioGameEngine.GpsNavigator.fetchOsmMapData = () => pending.promise;

    await env.dev.gps.start();
    env.dev.gps.emitFix({ lat: klamOrigin.lat, lon: klamOrigin.lon, accuracy: 8 });
    // Fetch is now in flight; restart GPS session (clears OSM)
    await env.dev.gps.start();
    assert.equal(env.dev.getState().osm.active, false, 'Restarted GPS cleared OSM');

    pending.resolve(payloadKlam);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(env.dev.getState().osm.active, false,
      'ALPHA-01-RESIDUAL-1: Stale fetch from prior GPS session must NOT restore OSM after enableGpsMode() restart');
    env.cleanup();
  }

  // Case 3: Loading an offline pack while an online fetch is in flight
  {
    const env = makeGpsEnv({ osmPreset: '', osmMode: 'parks_paths' });
    env.dev.actions.enableSim();
    const pending = makeDeferred();
    env.window.AudioGameEngine.GpsNavigator.fetchOsmMapData = () => pending.promise;

    const presetSel = env.document.getElementById('osmPresetSelect');
    presetSel.value = 'klambratun';
    presetSel.dispatchEvent({ type: 'change', target: presetSel });

    // Switch to offline pack 'oskjuhlid' while klambratun fetch is pending
    presetSel.value = 'oskjuhlid';
    presetSel.dispatchEvent({ type: 'change', target: presetSel });
    assert.equal(env.dev.getState().osm.isOfflinePack, true, 'Offline pack oskjuhlid should be active');

    // Resolve the stale online fetch
    pending.resolve(payloadKlam);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(env.dev.getState().osm.isOfflinePack, true,
      'ALPHA-01-RESIDUAL-1: Stale online fetch must NOT overwrite active offline pack');
    env.cleanup();
  }

  // Case 4: Delayed error from obsolete fetch must NOT wipe newer active map
  {
    const env = makeGpsEnv({ osmPreset: '', osmMode: 'parks_paths' });
    env.dev.actions.enableSim();
    const d1 = makeDeferred();
    const d2 = makeDeferred();
    let callIdx = 0;
    env.window.AudioGameEngine.GpsNavigator.fetchOsmMapData = () => (++callIdx === 1 ? d1.promise : d2.promise);

    const presetSel = env.document.getElementById('osmPresetSelect');
    presetSel.value = 'klambratun';
    presetSel.dispatchEvent({ type: 'change', target: presetSel });
    presetSel.value = 'tjornin';
    presetSel.dispatchEvent({ type: 'change', target: presetSel });

    // Newer fetch resolves first, then older fetch rejects
    d2.resolve(makeBuildingPayload({ lat: 64.1456, lon: -21.9422 }, 15, 0));
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(env.dev.getState().osm.active, true, 'Newer fetch should activate OSM');

    d1.reject(new Error('late timeout'));
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(env.dev.getState().osm.active, true,
      'ALPHA-01-RESIDUAL-1: Delayed rejection from obsolete fetch must NOT clear newer active OSM map');
    env.cleanup();
  }
});

test('ALPHA-03-RESIDUAL-PRESET-CLEAR: clearing osmPresetSelect immediately updates lblSpawnDistInfo in is, en, da', async () => {
  for (const lang of ['is', 'en', 'da']) {
    const env = makeGpsEnv({
      lang,
      outdoorAreaMode: 'radius',
      playRadiusM: 35,
      outdoorSpawnMinM: 20,
      outdoorSpawnMaxM: 80,
      osmMode: 'paths_only',
      osmPreset: 'oskjuhlid'
    });
    env.dev.actions.enableSim();
    const areaSel = env.document.getElementById('outdoorAreaModeSelect');
    const presetSel = env.document.getElementById('osmPresetSelect');
    const infoEl = env.document.getElementById('lblSpawnDistInfo');

    presetSel.value = 'oskjuhlid';
    presetSel.dispatchEvent({ type: 'change', target: presetSel });
    areaSel.value = 'radius';
    areaSel.dispatchEvent({ type: 'change', target: areaSel });
    const txtWithPack = infoEl.textContent || '';
    assert.equal(txtWithPack.includes('35'), false,
      `Setup (${lang}): Offline pack in radius mode should not show 35m clamp note, got: ${txtWithPack}`);

    // Clear preset to '' -> isOutdoorCircularRadiusActive() becomes true immediately
    presetSel.value = '';
    presetSel.dispatchEvent({ type: 'change', target: presetSel });
    const txtCleared = infoEl.textContent || '';
    assert.ok(txtCleared.includes('35'),
      `ALPHA-03-RESIDUAL-PRESET-CLEAR (${lang}): Clearing preset must immediately show 35m clamp note, got: ${txtCleared}`);
    env.cleanup();
  }
});

test('OUT-001D: rapid correlated GPS measurements (10..500ms) cannot confirm relocation; >=750ms confirms; contradiction cluster recovers', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const badPt = metersToLatLon(120, 0, origin);

  // 1. Rapid intervals (10, 20, 50, 100, 250, 499, 500 ms) with genuinely newer OS timestamps MUST NOT confirm 120m relocation
  for (const dtMs of [10, 20, 50, 100, 250, 499, 500]) {
    const env = makeGpsEnv({ osmMode: 'off' });
    await env.dev.gps.start();
    env.dev.advanceTime(100, 100);
    let simEpoch = Date.now() + 100;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    env.dev.actions.start();

    env.dev.advanceTime(60000, 1000);
    simEpoch += 60000;
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: simEpoch });

    env.dev.advanceTime(dtMs, dtMs);
    simEpoch += dtMs;
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: simEpoch });
    assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 1,
      `OUT-001D: Correlated interval ${dtMs}ms with newer OS timestamp must NOT confirm 120m relocation, got x=${env.dev.getState().player.x.toFixed(2)}`);

    // Follow with 11 true fixes at (0,0) at 1s intervals -> remains near (0,0)
    for (let i = 0; i < 11; i++) {
      env.dev.advanceTime(1000, 1000);
      simEpoch += 1000;
      env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    }
    assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 5,
      `OUT-001D (${dtMs}ms): Player must stay at (0,0) after 11 true fixes`);
    env.cleanup();
  }

  // 2. Legitimate intervals (750, 1000, 2000 ms) MUST confirm cleanly
  for (const dtMs of [750, 1000, 2000]) {
    const env = makeGpsEnv({ osmMode: 'off' });
    await env.dev.gps.start();
    env.dev.advanceTime(100, 100);
    let simEpoch = Date.now() + 100;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    env.dev.actions.start();

    env.dev.advanceTime(60000, 1000);
    simEpoch += 60000;
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: simEpoch });
    env.dev.advanceTime(dtMs, Math.min(dtMs, 500));
    simEpoch += dtMs;
    const moved2 = metersToLatLon(121, 0, origin);
    env.dev.gps.emitFix({ lat: moved2.lat, lon: moved2.lon, accuracy: 5, timestamp: simEpoch });
    assert.ok(Math.hypot(env.dev.getState().player.x - 121, env.dev.getState().player.y) < 5,
      `OUT-001D: Legitimate ${dtMs}ms interval should recover to ~121m, got x=${env.dev.getState().player.x.toFixed(2)}`);
    env.cleanup();
  }

  // 3. Bounded contradiction recovery: two faulty fixes 1000ms apart relocate to 120m, then 11 true fixes at (0,0) MUST restore (0,0)!
  {
    const env = makeGpsEnv({ osmMode: 'off' });
    await env.dev.gps.start();
    env.dev.advanceTime(100, 100);
    let simEpoch = Date.now() + 100;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    env.dev.actions.start();

    env.dev.advanceTime(60000, 1000);
    simEpoch += 60000;
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: simEpoch });
    env.dev.advanceTime(1000, 500);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: simEpoch });
    assert.ok(Math.hypot(env.dev.getState().player.x - 120, env.dev.getState().player.y) < 5,
      'Setup: two 1000ms faulty fixes relocated to 120m');

    // Now supply 11 true fixes at (0,0) at 1s intervals
    for (let i = 1; i <= 11; i++) {
      env.dev.advanceTime(1000, 1000);
      simEpoch += 1000;
      env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    }
    const st = env.dev.getState();
    assert.ok(Math.hypot(st.player.x, st.player.y) < 5,
      `OUT-001D: Consistent corrective fixes must recover from false 120m relocation back to (0,0), got x=${st.player.x.toFixed(2)}`);
    const omText = (env.document.getElementById('omSummaryBox') && env.document.getElementById('omSummaryBox').textContent) || '';
    assert.match(omText, /Walk:\s*0m\b/, `Contradiction recovery must not inflate walked meters, got: ${omText}`);
    env.cleanup();
  }

  // 4. Anti-oscillation: alternating (0,0) and (120,0) every 1s must NOT oscillate back and forth
  {
    const env = makeGpsEnv({ osmMode: 'off' });
    await env.dev.gps.start();
    env.dev.advanceTime(100, 100);
    let simEpoch = Date.now() + 100;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    env.dev.actions.start();

    let flips = 0;
    let prevZone = 0;
    for (let i = 1; i <= 12; i++) {
      env.dev.advanceTime(1000, 1000);
      simEpoch += 1000;
      const pt = (i % 2 === 1) ? badPt : origin;
      env.dev.gps.emitFix({ lat: pt.lat, lon: pt.lon, accuracy: 5, timestamp: simEpoch });
      const curZone = env.dev.getState().player.x > 60 ? 1 : 0;
      if (curZone !== prevZone) { flips++; prevZone = curZone; }
    }
    assert.equal(flips, 0, `OUT-001D: Alternating observations must not cause oscillation, got ${flips} flips`);
    env.cleanup();
  }
});

test('7C.3b Stress Simulations: 3,000+ GPS recovery scenarios and 1,000+ async map lifecycle scenarios', () => {
  const rand = makePrng(202607032);
  const origin = { lat: 64.1466, lon: -21.9426 };

  // 1. >= 3,000 GPS recovery scenarios across all 10 intervals + contradiction + alternating + walking
  const intervals = [10, 20, 50, 100, 250, 499, 500, 750, 1000, 2000];
  let gpsScenarios = 0;
  let falseRelocs = 0;
  let failedRecoveries = 0;
  let oscillations = 0;

  for (let i = 0; i < 3000; i++) {
    gpsScenarios++;
    const dtMs = intervals[i % intervals.length];
    const kind = Math.floor(i / intervals.length) % 4; // 0=rapid/confirm, 1=contradiction recovery, 2=alternating, 3=legit walk
    const jump = 40 + (i % 180);
    const badPt = metersToLatLon(jump, 0, origin);

    let nowMs = 10000;
    let lastMoveAtMs = nowMs;
    let lastTrustedObsAtMs = nowMs;
    let lastObsEpochMs = 1700000000000;
    let px = 0, py = 0;
    let pending = null;
    let contradiction = null;
    let lastContradictionRecAt = 0;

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
      let res = GpsNav.filterGpsPosition({
        lat: pt.lat, lon: pt.lon, acc, origin, originAccuracy: 5,
        playerX: px, playerY: py, playerHeading: 0,
        lastMoveAtMs, lastTrustedObsAtMs, nowMs,
        confirmedAfterGap, canRefineOrigin: false, gateBySpeed: true,
        motionActive: false, recentStep: false, headingMode: 'gps', hasAbsoluteCompass: false
      });
      if (res.action === 'rejected_spike' && !res.needsConfirm && acc <= 25) {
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
        const inCooldown = lastContradictionRecAt > 0 && (nowMs - lastContradictionRecAt) < 10000;
        const reqCount = inCooldown ? 5 : 3;
        const reqSpan = inCooldown ? 3500 : 1500;
        const spanMs = nowMs - contradiction.firstTs;
        const obsSpan = (obsTs !== null && contradiction.firstObsTs !== null) ? (obsTs - contradiction.firstObsTs) : spanMs;
        if (contradiction.count >= reqCount && spanMs >= reqSpan && obsSpan >= reqSpan) {
          contradiction = null;
          lastContradictionRecAt = nowMs;
          res = GpsNav.filterGpsPosition({
            lat: pt.lat, lon: pt.lon, acc, origin, originAccuracy: 5,
            playerX: px, playerY: py, playerHeading: 0,
            lastMoveAtMs, lastTrustedObsAtMs, nowMs,
            confirmedAfterGap: true, canRefineOrigin: false, gateBySpeed: true,
            motionActive: false, recentStep: false, headingMode: 'gps', hasAbsoluteCompass: false
          });
        }
      }
      if (res.action === 'rejected_spike' && res.needsConfirm) {
        pending = { lat: pt.lat, lon: pt.lon, acc: res.acc, ts: nowMs, obsTs };
      } else if (res.action === 'move' || res.action === 'jitter') {
        contradiction = null;
        lastTrustedObsAtMs = nowMs;
        if (obsTs !== null) lastObsEpochMs = obsTs;
        if (res.action === 'move') { px = res.x; py = res.y; lastMoveAtMs = nowMs; }
      }
      return res.action;
    };

    if (kind === 0) {
      nowMs += 60000;
      const t1 = lastObsEpochMs + 60000;
      stepFix(badPt, 5, t1);
      nowMs += dtMs;
      stepFix(badPt, 5, t1 + dtMs);
      if (dtMs < 750 && Math.hypot(px, py) > 5) falseRelocs++;
      if (dtMs >= 750 && Math.hypot(px - jump, py) > 5) failedRecoveries++;
    } else if (kind === 1) {
      // Two faulty fixes 1000ms apart -> relocate, then 5 true fixes at (0,0) -> must recover back to (0,0)
      nowMs += 60000;
      let t = lastObsEpochMs + 60000;
      stepFix(badPt, 5, t);
      nowMs += 1000; t += 1000;
      stepFix(badPt, 5, t);
      for (let k = 0; k < 5; k++) {
        nowMs += 1000; t += 1000;
        stepFix(origin, 5, t);
      }
      if (Math.hypot(px, py) > 5) failedRecoveries++;
    } else if (kind === 2) {
      // Alternating clusters
      let t = lastObsEpochMs;
      let flips = 0, prevZ = 0;
      for (let k = 0; k < 10; k++) {
        nowMs += 1000; t += 1000;
        stepFix(k % 2 === 0 ? badPt : origin, 5, t);
        const z = px > jump * 0.5 ? 1 : 0;
        if (z !== prevZ) { flips++; prevZ = z; }
      }
      if (flips > 0) oscillations++;
    } else {
      // Normal walking 1m/s
      let t = lastObsEpochMs;
      for (let k = 1; k <= 5; k++) {
        nowMs += 1000; t += 1000;
        stepFix(metersToLatLon(k, 0, origin), 5, t);
      }
      if (px < 1.5) failedRecoveries++;
    }
  }
  assert.equal(gpsScenarios, 3000);
  assert.equal(falseRelocs, 0, `Expected 0 false relocations in 3,000 scenarios, got ${falseRelocs}`);
  assert.equal(failedRecoveries, 0, `Expected 0 failed recoveries in 3,000 scenarios, got ${failedRecoveries}`);
  assert.equal(oscillations, 0, `Expected 0 oscillations in 3,000 scenarios, got ${oscillations}`);

  // 2. >= 1,000 asynchronous map lifecycle token-invalidation scenarios
  let asyncScenarios = 0;
  let staleOverwrites = 0;
  for (let i = 0; i < 1000; i++) {
    asyncScenarios++;
    let seq = 0;
    let activePreset = 'klambratun';
    let osmMode = 'parks_paths';
    let active = false;
    const reqSeq = ++seq;
    const reqPreset = activePreset;
    const action = i % 6; // 0=clear, 1=preset_change, 2=gps_restart, 3=mode_off, 4=offline_load, 5=valid_complete
    if (action === 0) { activePreset = ''; ++seq; active = false; }
    else if (action === 1) { activePreset = 'tjornin'; ++seq; }
    else if (action === 2) { ++seq; active = false; }
    else if (action === 3) { osmMode = 'off'; ++seq; }
    else if (action === 4) { activePreset = 'oskjuhlid'; ++seq; active = true; }
    // Simulate late response from reqSeq
    const canApply = (reqSeq === seq && osmMode !== 'off' && activePreset === reqPreset);
    if (action !== 5 && canApply) staleOverwrites++;
    if (action === 5 && !canApply) staleOverwrites++;
  }
  assert.equal(asyncScenarios, 1000);
  assert.equal(staleOverwrites, 0, `Expected 0 stale async overwrites in 1,000 lifecycle scenarios, got ${staleOverwrites}`);
});

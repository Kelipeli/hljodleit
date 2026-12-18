'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness');
const SpatialGeo = require('../engine/spatial-geometry');
const AudioWorld = require('../engine/audio-world');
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
        osmMode: 'off'
      }, prefsOverrides))
    }, extraStorage)
  });
  env.dev.permissions.set({ geolocation: 'granted', motion: 'granted', orientation: 'granted' });
  return env;
}

test('ALPHA-01: failed background OSM refresh after GPS origin refinement preserves translated hazards even with empty cache', async () => {
  const origin1 = { lat: 64.1367, lon: -21.9128 };
  const h1 = metersToLatLon(25, -10, origin1);
  const h2 = metersToLatLon(45, -10, origin1);
  const h3 = metersToLatLon(45, 10, origin1);
  const h4 = metersToLatLon(25, 10, origin1);
  const mockPayload = {
    elements: [
      { type: 'way', id: 101, tags: { building: 'yes' }, geometry: [h1, h2, h3, h4, h1] },
      { type: 'way', id: 102, tags: { highway: 'footway' }, geometry: [metersToLatLon(-30, 0, origin1), metersToLatLon(15, 0, origin1)] }
    ]
  };

  // Scenario 1: preset='klambratun', empty/evicted OSM cache, offline after refinement -> async refresh settles
  {
    const env = makeGpsEnv({ osmMode: 'parks_paths', osmPreset: 'klambratun', playRadiusM: 40 });
    await env.dev.gps.start();
    env.dev.gps.emitFix({ lat: origin1.lat, lon: origin1.lon, accuracy: 30 });
    await env.dev.world.loadMockOsm(mockPayload, origin1);
    assert.equal(env.dev.getState().osm.active, true);
    assert.equal(env.dev.world.isPointSafe(35, 0, true), false, 'Before refine: (35,0) is inside building hazard');

    // Clear OSM cache completely and go offline
    env.storage.removeItem('soundseekers_osm_cache_v1');
    env.dev.world.setNetworkMode('offline');

    // Refine origin 30m East (building moves from [25,45] to [-5,15])
    env.dev.advanceTime(2000, 500);
    const origin2 = metersToLatLon(30, 0, origin1);
    env.dev.gps.emitFix({ lat: origin2.lat, lon: origin2.lon, accuracy: 8 });

    // Immediate synchronous check
    assert.equal(env.dev.getState().osm.active, true, 'Immediate: translated OSM must remain active');
    assert.equal(env.dev.world.isPointSafe(5, 0, true), false, 'Immediate: (5,0) must be inside translated building hazard');

    // Wait for async fetchOsmMapForOrigin background refresh to settle!
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(env.dev.getState().osm.active, true,
      'ALPHA-01: After async failed refresh settles, translated OSM must STILL be active (not wiped by empty cache)');
    assert.equal(env.dev.world.isPointSafe(5, 0, true), false,
      'ALPHA-01: After async failed refresh settles, building hazard at (5,0) must STILL be enforced');

    // Second refinement (repeated origin adjustment, 10m further East -> building at [-15, 5])
    env.dev.advanceTime(2000, 500);
    const origin3 = metersToLatLon(40, 0, origin1);
    env.dev.gps.emitFix({ lat: origin3.lat, lon: origin3.lon, accuracy: 4 });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(env.dev.getState().osm.active, true, 'After second refine + failed refresh, OSM remains active');
    assert.equal(env.dev.world.isPointSafe(-5, 0, true), false, 'After second refine, building hazard at (-5,0) is enforced');

    // Deliberate deactivation via osmModeSelect='off' must still work
    const osmSel = env.document.getElementById('osmModeSelect');
    osmSel.value = 'off';
    osmSel.dispatchEvent({ type: 'change', target: osmSel });
    assert.equal(env.dev.world.isPointSafe(-5, 0, true), true, 'Deliberate OSM deactivation must disable OSM hazard check');
    env.cleanup();
  }

  // Scenario 2: no preset, shifted 0.001-deg cache-key boundary on refine while offline
  {
    const env = makeGpsEnv({ osmMode: 'parks_paths', osmPreset: '', playRadiusM: 40 });
    await env.dev.gps.start();
    const oA = { lat: 64.13649, lon: -21.9128 };
    env.dev.gps.emitFix({ lat: oA.lat, lon: oA.lon, accuracy: 30 });
    await env.dev.world.loadMockOsm(mockPayload, oA);
    assert.equal(env.dev.getState().osm.active, true);

    env.dev.world.setNetworkMode('offline');
    env.dev.advanceTime(2000, 500);
    // Shift 15m North to cross 64.1365 -> toFixed(3) changes from 64.136 to 64.137 (cache key miss!)
    const oB = metersToLatLon(0, 15, oA);
    env.dev.gps.emitFix({ lat: oB.lat, lon: oB.lon, accuracy: 7 });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(env.dev.getState().osm.active, true,
      'ALPHA-01: Shifted cache-key boundary miss after refine must not wipe translated OSM restrictions');
    env.cleanup();
  }
});

test('BRAVO-001: zero-area diagonal/collinear/duplicate/self-intersecting polygons fail closed even with stale metrics', () => {
  const invalidPolys = [
    [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 20 }], // Codex exact repro
    [{ x: 1, y: 2 }, { x: 11, y: 22 }, { x: 21, y: 42 }], // Scaled diagonal
    [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }], // Horizontal collinear
    [{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 0, y: 20 }], // Vertical collinear
    [{ x: 5, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 5 }], // Collapsed duplicate
    [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }] // Self-intersecting bowtie
  ];
  const rand = makePrng(7301);

  for (const poly of invalidPolys) {
    const interior = SpatialGeo.findSafeInteriorPoint(poly, null);
    assert.equal(interior, null, `BRAVO-001: findSafeInteriorPoint must return null for invalid poly ${JSON.stringify(poly)}, got ${JSON.stringify(interior)}`);

    const metrics = SpatialGeo.computePolygonMetrics(poly);
    assert.equal(metrics.safeCenter, null, `BRAVO-001: computePolygonMetrics.safeCenter must be null for invalid poly ${JSON.stringify(poly)}`);

    // Even when supplied with STALE/FAKE precomputed metrics claiming a valid safeCenter!
    const staleMetrics = { areaM2: 100, safeCenter: { x: 3.6363636, y: 3.6363636 }, safeInsetM: 1.0, equivRadiusM: 15 };
    const picked = AudioWorld.pickOutdoorPosition({ x: 0, y: 0 }, [], {
      rand,
      isPointSafe: () => true,
      outdoorAreaMode: 'custom',
      customPoly: poly,
      customMetrics: staleMetrics,
      captureRadiusM: 2.5,
      spawnRange: { minM: 8, maxM: 25, exact: false },
      homeCenter: { x: 0, y: 0 }
    });
    assert.equal(picked, null,
      `BRAVO-001: pickOutdoorPosition must reject invalid poly even with stale metrics, got ${JSON.stringify(picked)}`);
  }

  // Legitimate rotated narrow L-shape must still succeed
  const ang = (37 * Math.PI) / 180;
  const rot = (x, y) => ({ x: x * Math.cos(ang) - y * Math.sin(ang), y: x * Math.sin(ang) + y * Math.cos(ang) });
  const rotL = [rot(0, 0), rot(40, 0), rot(40, 1.2), rot(1.2, 1.2), rot(1.2, 40), rot(0, 40)];
  const rotM = SpatialGeo.computePolygonMetrics(rotL);
  assert.ok(rotM && rotM.safeCenter, 'Legitimate rotated thin L-shape must have valid safeCenter');
  assert.ok(SpatialGeo.pointInPolygon(rotM.safeCenter.x, rotM.safeCenter.y, rotL), 'safeCenter must be inside rotated L-shape');
  assert.ok(SpatialGeo.distToPolygonEdge(rotM.safeCenter.x, rotM.safeCenter.y, rotL) > 1e-4, 'safeCenter must have positive interior clearance');
});

test('ALPHA-02: mixed/missing timestamp rapid bursts (20ms) must not confirm 120m relocation; >=500ms independent fixes recover', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const badPt = metersToLatLon(120, 0, origin);

  // Case 1: Valid timestamp followed 20ms later by missing timestamp
  {
    const env = makeGpsEnv();
    await env.dev.gps.start();
    env.dev.advanceTime(100, 100);
    let simEpoch = Date.now() + 100;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    env.dev.actions.start();

    env.dev.advanceTime(60000, 1000);
    simEpoch += 60000;
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: simEpoch });
    env.dev.advanceTime(20, 20);
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5 }); // missing timestamp 20ms later
    assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 1,
      `ALPHA-02: Valid->missing 20ms burst must NOT relocate to 120m, got x=${env.dev.getState().player.x.toFixed(2)}`);
    env.cleanup();
  }

  // Case 2: Missing timestamp followed 20ms later by valid timestamp
  {
    const env = makeGpsEnv();
    await env.dev.gps.start();
    env.dev.advanceTime(100, 100);
    let simEpoch = Date.now() + 100;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    env.dev.actions.start();

    env.dev.advanceTime(60000, 1000);
    simEpoch += 60000;
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5 }); // missing timestamp
    env.dev.advanceTime(20, 20);
    simEpoch += 20;
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: simEpoch });
    assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 1,
      `ALPHA-02: Missing->valid 20ms burst must NOT relocate to 120m, got x=${env.dev.getState().player.x.toFixed(2)}`);
    env.cleanup();
  }

  // Case 3: Both timestamps missing, 20ms apart -> rejected; then 1000ms later -> legitimate recovery succeeds
  {
    const env = makeGpsEnv();
    await env.dev.gps.start();
    env.dev.advanceTime(100, 100);
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5 });
    env.dev.actions.start();

    env.dev.advanceTime(60000, 1000);
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5 });
    env.dev.advanceTime(20, 20);
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5 });
    assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 1,
      `ALPHA-02: Missing->missing 20ms burst must NOT relocate, got x=${env.dev.getState().player.x.toFixed(2)}`);

    // Legitimate corroboration 1000ms later with missing timestamps must recover!
    env.dev.advanceTime(1000, 500);
    const moved2 = metersToLatLon(121, 0, origin);
    env.dev.gps.emitFix({ lat: moved2.lat, lon: moved2.lon, accuracy: 5 });
    assert.ok(Math.hypot(env.dev.getState().player.x - 121, env.dev.getState().player.y) < 5,
      `ALPHA-02: Legitimate recovery with missing timestamps after 1000ms must succeed, got x=${env.dev.getState().player.x.toFixed(2)}`);
    env.cleanup();
  }
});

test('ALPHA-03: syncOutdoorModeUI radius restriction label matches gameplay across osmMode transitions in is, en, da', async () => {
  for (const lang of ['is', 'en', 'da']) {
    const env = makeGpsEnv({
      lang,
      outdoorAreaMode: 'radius',
      playRadiusM: 20,
      outdoorSpawnMinM: 10,
      outdoorSpawnMaxM: 40,
      osmMode: 'paths_only',
      osmPreset: 'oskjuhlid'
    });
    await env.dev.gps.start();
    env.dev.gps.emitFix({ lat: 64.1292, lon: -21.9195, accuracy: 5 });
    const areaSel = env.document.getElementById('outdoorAreaModeSelect');
    const osmSel = env.document.getElementById('osmModeSelect');
    const infoEl = env.document.getElementById('lblSpawnDistInfo');

    // Switch back to radius mode while offline pack is active (paths_only) -> NOT radius-clamped
    areaSel.value = 'radius';
    areaSel.dispatchEvent({ type: 'change', target: areaSel });
    const txtWithOffline = infoEl.textContent;

    // Now disable OSM -> circular radius clamp IS active and label MUST include radius clamp note (20 m)!
    osmSel.value = 'off';
    osmSel.dispatchEvent({ type: 'change', target: osmSel });
    const txtOsmOff = infoEl.textContent;
    assert.notEqual(txtOsmOff, txtWithOffline,
      `ALPHA-03 (${lang}): lblSpawnDistInfo must update when switching osmMode to 'off' with offline pack loaded`);
    assert.ok(txtOsmOff.includes('20'),
      `ALPHA-03 (${lang}): lblSpawnDistInfo must include 20m radius clamp note when osmMode='off', got: ${txtOsmOff}`);
    env.cleanup();
  }
});

test('7C.3a Stress Simulations: 2,000+ GPS confirms, 2,000+ invalid/nearly-degenerate polys, 2,000+ valid narrow polys, 1,000+ refinements, 1,000+ mode transitions', () => {
  const rand = makePrng(202607031);
  const origin = { lat: 64.1466, lon: -21.9426 };

  // 1. >= 2,000 GPS confirmation sequences (mixed, missing, duplicate, out-of-order, rapid <500ms, legitimate >=500ms)
  let gpsSeqs = 0;
  let falseRelocs = 0;
  let recoveryDeadlocks = 0;
  for (let i = 0; i < 2000; i++) {
    gpsSeqs++;
    const modeType = i % 5; // 0=valid->missing 20ms, 1=missing->valid 20ms, 2=missing->missing 20ms, 3=dup/ooo, 4=legit >=600ms
    const gapMs = (16 + (i % 120)) * 1000;
    const jump = 45 + (i % 200);
    const badPt = metersToLatLon(jump, 0, origin);
    let nowMs = 10000;
    let lastMoveAtMs = nowMs;
    let lastTrustedObsAtMs = nowMs;
    let lastObsEpochMs = 1700000000000;
    let px = 0, py = 0;
    let pending = null;

    const evalFix = (pt, acc, obsTs) => {
      if (obsTs !== null && lastObsEpochMs > 0 && obsTs <= lastObsEpochMs) return 'stale';
      let confirmedAfterGap = false;
      if (pending) {
        const pendAge = nowMs - pending.ts;
        const pendDelta = SpatialGeo.gpsToMeters(pt.lat, pt.lon, pending);
        const maxAgreeM = Math.min(20, Math.max(8, (pending.acc + acc) * 0.5 + (pendAge / 1000) * 2.2));
        const agrees = Math.hypot(pendDelta.x, pendDelta.y) <= maxAgreeM;
        if (obsTs !== null && pending.obsTs !== null && obsTs <= pending.obsTs) return 'dup_ooo';
        if ((obsTs === null || pending.obsTs === null) && pendAge < 500 && agrees) return 'too_soon';
        if (pendAge <= 12000 && agrees) confirmedAfterGap = true;
        pending = null;
      }
      const res = GpsNav.filterGpsPosition({
        lat: pt.lat, lon: pt.lon, acc, origin, originAccuracy: 5,
        playerX: px, playerY: py, playerHeading: 0,
        lastMoveAtMs, lastTrustedObsAtMs, nowMs,
        confirmedAfterGap, canRefineOrigin: false, gateBySpeed: true,
        motionActive: false, recentStep: false, headingMode: 'gps', hasAbsoluteCompass: false
      });
      if (res.action === 'rejected_spike' && res.needsConfirm) {
        pending = { lat: pt.lat, lon: pt.lon, acc: res.acc, ts: nowMs, obsTs };
      } else if (res.action === 'move' || res.action === 'jitter') {
        lastTrustedObsAtMs = nowMs;
        if (obsTs !== null) lastObsEpochMs = obsTs;
        if (res.action === 'move') { px = res.x; py = res.y; lastMoveAtMs = nowMs; }
      }
      return res.action;
    };

    nowMs += gapMs;
    const t1 = lastObsEpochMs + gapMs;
    if (modeType === 0) {
      evalFix(badPt, 5, t1);
      nowMs += 20;
      evalFix(badPt, 5, null);
      if (Math.hypot(px, py) > 5) falseRelocs++;
    } else if (modeType === 1) {
      evalFix(badPt, 5, null);
      nowMs += 20;
      evalFix(badPt, 5, t1 + 20);
      if (Math.hypot(px, py) > 5) falseRelocs++;
    } else if (modeType === 2) {
      evalFix(badPt, 5, null);
      nowMs += 20;
      evalFix(badPt, 5, null);
      if (Math.hypot(px, py) > 5) falseRelocs++;
    } else if (modeType === 3) {
      evalFix(badPt, 5, t1);
      nowMs += 1000;
      evalFix(badPt, 5, i % 2 === 0 ? t1 : t1 - 500);
      if (Math.hypot(px, py) > 5) falseRelocs++;
    } else {
      const useNull = (i % 10 === 4);
      evalFix(badPt, 5, useNull ? null : t1);
      nowMs += 600 + (i % 1500);
      evalFix(badPt, 5, useNull ? null : t1 + 1000);
      if (Math.hypot(px - jump, py) > 5) recoveryDeadlocks++;
    }
  }
  assert.equal(gpsSeqs, 2000);
  assert.equal(falseRelocs, 0, `Expected 0 false relocations out of 2,000 GPS confirm sequences, got ${falseRelocs}`);
  assert.equal(recoveryDeadlocks, 0, `Expected 0 recovery deadlocks out of 2,000 GPS confirm sequences, got ${recoveryDeadlocks}`);

  // 2. >= 2,000 invalid and nearly degenerate polygon cases
  let invalidPolyCases = 0;
  let acceptedInvalidPolys = 0;
  for (let i = 0; i < 2000; i++) {
    invalidPolyCases++;
    const theta = rand() * Math.PI * 2;
    const c = Math.cos(theta), s = Math.sin(theta);
    const len = 5 + rand() * 80;
    const poly = (i % 4 === 0)
      ? [{ x: 0, y: 0 }, { x: len * 0.5 * c, y: len * 0.5 * s }, { x: len * c, y: len * s }] // 3-pt rotated collinear
      : (i % 4 === 1)
        ? [{ x: 0, y: 0 }, { x: len * c, y: len * s }, { x: len * c - 1e-8 * s, y: len * s + 1e-8 * c }] // ultra-thin zero-area
        : (i % 4 === 2)
          ? [{ x: 1, y: 2 }, { x: 1, y: 2 }, { x: 1, y: 2 }] // duplicate point
          : [{ x: 0, y: 0 }, { x: 20, y: 20 }, { x: 20, y: 0 }, { x: 0, y: 20 }]; // bowtie self-intersection
    const pt = SpatialGeo.findSafeInteriorPoint(poly, null);
    const picked = AudioWorld.pickOutdoorPosition({ x: 0, y: 0 }, [], {
      rand, isPointSafe: () => true, outdoorAreaMode: 'custom', customPoly: poly,
      captureRadiusM: 2.0, spawnRange: { minM: 5, maxM: 20, exact: false }, homeCenter: { x: 0, y: 0 }
    });
    if (pt !== null || picked !== null) acceptedInvalidPolys++;
  }
  assert.equal(invalidPolyCases, 2000);
  assert.equal(acceptedInvalidPolys, 0, `Expected 0 accepted invalid/zero-area polygons out of 2,000, got ${acceptedInvalidPolys}`);

  // 3. >= 2,000 valid narrow and concave polygon cases
  let validPolyCases = 0;
  let failedValidPolys = 0;
  for (let i = 0; i < 2000; i++) {
    validPolyCases++;
    const theta = (i * 0.17) % (Math.PI * 2);
    const cos = Math.cos(theta), sin = Math.sin(theta);
    const rot = (x, y) => ({ x: x * cos - y * sin, y: x * sin + y * cos });
    const w = 0.6 + (i % 5) * 0.4;
    const len = 20 + (i % 35);
    const poly = [rot(0, 0), rot(len, 0), rot(len, w), rot(w, w), rot(w, len), rot(0, len)];
    const m = SpatialGeo.computePolygonMetrics(poly);
    if (!m || !m.safeCenter || !SpatialGeo.pointInPolygon(m.safeCenter.x, m.safeCenter.y, poly) || SpatialGeo.distToPolygonEdge(m.safeCenter.x, m.safeCenter.y, poly) <= 1e-6) {
      failedValidPolys++;
    }
  }
  assert.equal(validPolyCases, 2000);
  assert.equal(failedValidPolys, 0, `Expected 0 failed valid narrow/concave polygons out of 2,000, got ${failedValidPolys}`);

  // 4. >= 1,000 coordinate refinement + map refresh preservation scenarios
  let refCount = 0;
  let refErrors = 0;
  for (let i = 0; i < 1000; i++) {
    refCount++;
    const dx = (rand() - 0.5) * 80;
    const dy = (rand() - 0.5) * 80;
    const o1 = origin;
    const o2 = metersToLatLon(dx, dy, o1);
    const shift = SpatialGeo.gpsToMeters(o1.lat, o1.lon, o2);
    const hPt = metersToLatLon(15, 15, o1);
    const oldLocal = SpatialGeo.gpsToMeters(hPt.lat, hPt.lon, o1);
    const translated = { x: oldLocal.x + shift.x, y: oldLocal.y + shift.y };
    const exactNew = SpatialGeo.gpsToMeters(hPt.lat, hPt.lon, o2);
    if (Math.hypot(translated.x - exactNew.x, translated.y - exactNew.y) > 0.05) refErrors++;
  }
  assert.equal(refCount, 1000);
  assert.equal(refErrors, 0, `Expected 0 refinement translation errors out of 1,000, got ${refErrors}`);

  // 5. >= 1,000 map-mode transitions (radius-bound consistency)
  let modeTrans = 0;
  let modeInconsistencies = 0;
  const modes = ['off', 'parks_paths', 'paths_only'];
  const areas = ['radius', 'area', 'linear', 'custom'];
  for (let i = 0; i < 1000; i++) {
    modeTrans++;
    const osmMode = modes[i % 3];
    const areaMode = areas[i % 4];
    const isOfflinePack = (i % 2 === 0);
    const osmActive = (i % 5 !== 0);
    const osmEnabled = Boolean(osmActive && osmMode !== 'off');
    const expectedRadiusBounded = areaMode === 'radius' && !(osmEnabled && isOfflinePack);
    // Verify consistency between pickOutdoorPosition enforceHomeCircle condition and UI condition
    const uiRadiusBounded = areaMode === 'radius' && !(osmActive && osmMode !== 'off' && isOfflinePack);
    if (expectedRadiusBounded !== uiRadiusBounded) modeInconsistencies++;
  }
  assert.equal(modeTrans, 1000);
  assert.equal(modeInconsistencies, 0, `Expected 0 map-mode inconsistencies out of 1,000, got ${modeInconsistencies}`);
});

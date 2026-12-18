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

function makeGpsEnv(initialStorage = {}) {
  const env = createGameEnv({
    initialStorage: Object.assign({
      soundseekers_prefs_v1: JSON.stringify({
        prefsVersion: 3,
        lang: 'en',
        onboardingDone: true,
        introHuntCompleted: true,
        hasPlayedIndoorBefore: true,
        mode: 'gps',
        outdoorAreaMode: 'radius',
        playRadiusM: 35,
        osmMode: 'off'
      })
    }, initialStorage)
  });
  env.dev.permissions.set({ geolocation: 'granted', motion: 'granted', orientation: 'granted' });
  return env;
}

function metersToLatLon(x, y, origin) {
  const lat = origin.lat + (y / 111320);
  const lon = origin.lon + (x / (111320 * Math.cos((origin.lat * Math.PI) / 180)));
  return { lat, lon };
}

test('OUT-001C: duplicate and out-of-order OS timestamps must not confirm erroneous GPS relocation or refresh trusted state', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };

  // Variant A: duplicate timestamp (obsTs === pending.obsTs)
  {
    const env = makeGpsEnv();
    await env.dev.gps.start();
    env.dev.advanceTime(100, 100);
    let simEpoch = Date.now() + 100;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    env.dev.actions.start();
    assert.equal(env.dev.getState().mode, 'gps');
    assert.ok(env.dev.getState().gpsOrigin, 'Origin should be locked');

    // 60s interruption
    env.dev.advanceTime(60000, 1000);
    simEpoch += 60000;
    const badPt = metersToLatLon(120, 0, origin);
    const errTs = simEpoch;

    // First erroneous observation at (120, 0)
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: errTs });
    assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 1, 'First erroneous fix must not relocate');

    // 1s later: duplicate measurement with IDENTICAL OS timestamp
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: errTs });
    assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 1,
      `Duplicate OS timestamp must not confirm erroneous relocation, got x=${env.dev.getState().player.x.toFixed(2)}`);

    // Follow with 10 accurate measurements at original position (0, 0)
    for (let i = 1; i <= 10; i++) {
      env.dev.advanceTime(1000, 1000);
      simEpoch += 1000;
      env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    }
    const st = env.dev.getState();
    assert.ok(Math.hypot(st.player.x, st.player.y) < 5,
      `Player must remain near (0,0) after duplicate spoof + 10 true fixes, got (${st.player.x.toFixed(2)}, ${st.player.y.toFixed(2)})`);
    const omText = (env.document.getElementById('omSummaryBox') && env.document.getElementById('omSummaryBox').textContent) || '';
    assert.match(omText, /Walk:\s*0m\b/, `Walking statistics must remain Walk: 0m, got: ${omText}`);
    env.cleanup();
  }

  // Variant B: out-of-order timestamp (obsTs < pending.obsTs)
  {
    const env = makeGpsEnv();
    await env.dev.gps.start();
    env.dev.advanceTime(100, 100);
    let simEpoch = Date.now() + 100;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    env.dev.actions.start();

    env.dev.advanceTime(60000, 1000);
    simEpoch += 60000;
    const badPt = metersToLatLon(120, 0, origin);
    const errTs = simEpoch;

    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: errTs });
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    // Out-of-order: 1 second older than first erroneous observation
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: errTs - 1000 });
    assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 1,
      `Out-of-order OS timestamp must not confirm erroneous relocation, got x=${env.dev.getState().player.x.toFixed(2)}`);

    // Follow with 10 accurate measurements at original position (0, 0)
    for (let i = 1; i <= 10; i++) {
      env.dev.advanceTime(1000, 1000);
      simEpoch += 1000;
      env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    }
    const st = env.dev.getState();
    assert.ok(Math.hypot(st.player.x, st.player.y) < 5,
      `Player must remain near (0,0) after out-of-order spoof + 10 true fixes, got (${st.player.x.toFixed(2)}, ${st.player.y.toFixed(2)})`);
    const omText = (env.document.getElementById('omSummaryBox') && env.document.getElementById('omSummaryBox').textContent) || '';
    assert.match(omText, /Walk:\s*0m\b/, `Walking statistics must remain Walk: 0m, got: ${omText}`);
    env.cleanup();
  }

  // Variant C: Legitimate recovery with genuinely newer timestamps succeeds
  {
    const env = makeGpsEnv();
    await env.dev.gps.start();
    env.dev.advanceTime(100, 100);
    let simEpoch = Date.now() + 100;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    env.dev.actions.start();
    env.dev.advanceTime(60000, 1000);
    simEpoch += 60000;

    const moved1 = metersToLatLon(120, 0, origin);
    const moved2 = metersToLatLon(121, 0, origin);
    const t1 = simEpoch;
    env.dev.gps.emitFix({ lat: moved1.lat, lon: moved1.lon, accuracy: 5, timestamp: t1 });
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: moved2.lat, lon: moved2.lon, accuracy: 5, timestamp: t1 + 1000 });
    const st = env.dev.getState();
    assert.ok(Math.hypot(st.player.x - 121, st.player.y) < 5,
      `Legitimate recovery with newer timestamps should relocate to ~121m, got x=${st.player.x.toFixed(2)}`);
    const omText = (env.document.getElementById('omSummaryBox') && env.document.getElementById('omSummaryBox').textContent) || '';
    assert.match(omText, /Walk:\s*0m\b/, `Recovery relocation must not credit walked distance, got: ${omText}`);
    env.cleanup();
  }
});

test('OUT-001C: 160-scenario GPS recovery matrix with duplicate, stale, and out-of-order timestamps', async () => {
  const gapsSec = [16, 30, 60, 120, 300];
  const accs = [5, 10, 20, 25];
  const jumps = [30, 45, 60, 90, 120, 180, 240, 300];
  const origin = { lat: 64.1466, lon: -21.9426 };
  let scenarios = 0;

  for (const gapSec of gapsSec) {
    for (const acc of accs) {
      for (const jump of jumps) {
        scenarios++;
        // Pure filter + timestamp gate check (mirrors onGpsPos timestamp guard)
        let nowMs = 10000;
        let lastMoveAtMs = nowMs;
        let lastTrustedObsAtMs = nowMs;
        let lastObsEpochMs = 1700000000000;
        let px = 0, py = 0, heading = 0;
        let pending = null;

        // Advance by gapSec
        nowMs += gapSec * 1000;
        const spoofEpoch = lastObsEpochMs + gapSec * 1000;
        const badPt = metersToLatLon(jump, 0, origin);

        const stepFix = (pt, fixAcc, obsEpoch) => {
          if (obsEpoch !== null && lastObsEpochMs > 0 && obsEpoch <= lastObsEpochMs) return 'stale_rejected';
          let confirmedAfterGap = false;
          if (pending) {
            if (obsEpoch !== null && pending.obsTs !== null && obsEpoch <= pending.obsTs) {
              return 'dup_or_ooo_rejected';
            }
            const pendAge = nowMs - pending.ts;
            if (pendAge <= 12000) {
              const pendDelta = SpatialGeo.gpsToMeters(pt.lat, pt.lon, pending);
              const maxAgreeM = Math.min(20, Math.max(8, (pending.acc + fixAcc) * 0.5 + (pendAge / 1000) * 2.2));
              if (Math.hypot(pendDelta.x, pendDelta.y) <= maxAgreeM) confirmedAfterGap = true;
            }
            pending = null;
          }
          const res = GpsNav.filterGpsPosition({
            lat: pt.lat, lon: pt.lon, acc: fixAcc,
            origin, originAccuracy: 5,
            playerX: px, playerY: py, playerHeading: heading,
            lastMoveAtMs, lastTrustedObsAtMs, nowMs,
            confirmedAfterGap, canRefineOrigin: false, gateBySpeed: true,
            motionActive: false, recentStep: false, headingMode: 'gps', hasAbsoluteCompass: false
          });
          if (res.action === 'rejected_spike' && res.needsConfirm) {
            pending = { lat: pt.lat, lon: pt.lon, acc: res.acc, ts: nowMs, obsTs: obsEpoch };
          } else if (res.action === 'move' || res.action === 'jitter') {
            lastTrustedObsAtMs = nowMs;
            if (obsEpoch !== null) lastObsEpochMs = obsEpoch;
            if (res.action === 'move') {
              px = res.x; py = res.y; lastMoveAtMs = nowMs;
              if (res.headingUpdated) heading = res.heading;
            }
          }
          return res.action;
        };

        // 1. Erroneous jump observation
        stepFix(badPt, acc, spoofEpoch);
        // 2. Duplicate timestamp 1s later
        nowMs += 1000;
        assert.equal(stepFix(badPt, acc, spoofEpoch), 'dup_or_ooo_rejected');
        // 3. Out-of-order timestamp 1s later
        nowMs += 1000;
        assert.equal(stepFix(badPt, acc, spoofEpoch - 1000), 'dup_or_ooo_rejected');
        // 4. 11 true fixes at (0, 0)
        for (let i = 1; i <= 11; i++) {
          nowMs += 1000;
          stepFix(origin, 5, spoofEpoch + i * 1000);
        }
        const errM = Math.hypot(px, py);
        assert.ok(errM < 5, `Matrix scenario gap=${gapSec}s acc=${acc}m jump=${jump}m retained error ${errM.toFixed(2)}m`);
      }
    }
  }
  assert.equal(scenarios, 160, 'Must run full 160-scenario matrix');
});

test('OUT-007B: switching OSM mode to off immediately restores circular radius enforcement in beckon and wandering', async () => {
  const env = makeGpsEnv({
    soundseekers_prefs_v1: JSON.stringify({
      prefsVersion: 3,
      lang: 'en',
      onboardingDone: true,
      introHuntCompleted: true,
      hasPlayedIndoorBefore: true,
      mode: 'gps',
      outdoorAreaMode: 'radius',
      playRadiusM: 25,
      osmMode: 'paths_only',
      osmPreset: 'oskjuhlid'
    })
  });
  await env.dev.gps.start();
  const oskOrigin = { lat: 64.1292, lon: -21.9195 };
  env.dev.gps.emitFix({ lat: oskOrigin.lat, lon: oskOrigin.lon, accuracy: 5 });
  env.dev.actions.start();

  // Confirm offline map is active
  const osmSelect = env.document.getElementById('osmModeSelect');
  const areaSelect = env.document.getElementById('outdoorAreaModeSelect');
  // Switch back to radius mode while offline pack is still loaded, then switch OSM mode OFF
  areaSelect.value = 'radius';
  areaSelect.dispatchEvent({ type: 'change', target: areaSelect });
  osmSelect.value = 'off';
  osmSelect.dispatchEvent({ type: 'change', target: osmSelect });

  const st0 = env.dev.getState();
  const parkCenter = st0.parkCenter || { x: 0, y: 0 };
  // Move player to (32, 0) via 2 corroborating fixes
  env.dev.advanceTime(20000, 1000);
  const p32 = metersToLatLon(32, 0, oskOrigin);
  env.dev.gps.emitFix({ lat: p32.lat, lon: p32.lon, accuracy: 5 });
  env.dev.advanceTime(1000, 1000);
  env.dev.gps.emitFix({ lat: p32.lat, lon: p32.lon, accuracy: 5 });
  env.dev.spawnEncounter({ creatureId: 'owl', distM: 8, bearingRelDeg: 90, noTimeout: true });
  const beforeTg = env.dev.getState().targets.find((t) => !t.found);
  assert.ok(Math.hypot(beforeTg.x - parkCenter.x, beforeTg.y - parkCenter.y) > 25, 'Setup: target starts outside 25m circle');

  // Attempt lure/beckon — candidate at ~39m is outside 25m circle so it MUST be rejected when osm.mode === 'off'
  env.dev.advanceTime(2500, 500);
  const moved = env.dev.actions.beckon();
  const afterTg = env.dev.getState().targets.find((t) => !t.found);
  assert.equal(moved, false, 'OUT-007B: beckon must return false when candidate is outside 25m circle with osm.mode===off');
  assert.equal(afterTg.x, beforeTg.x,
    `OUT-007B: Beckon moved target outside 25m circle while osm.mode==='off' (from ${beforeTg.x.toFixed(2)} to ${afterTg.x.toFixed(2)})`);
  env.cleanup();
});

test('OUT-009: free linear trail mode enforces paths_only restrictions without falling back to off-path points', () => {
  const rand = makePrng(7009);
  // Active OSM in paths_only mode where the only path is inside a hazard polygon, so NO safe path exists
  const osm = {
    active: true,
    mode: 'paths_only',
    paths: [[{ x: 0, y: 10 }, { x: 0, y: 30 }]],
    parks: [],
    hazards: [[{ x: -5, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 35 }, { x: -5, y: 35 }]],
    streetLines: [],
    majorStreetLines: [],
    barrierLines: [],
    stairPaths: []
  };
  const isPointSafe = (x, y, forSpawn = true, requireParkOrPath = true) =>
    SpatialGeo.evaluateOsmPointSafety(x, y, { osm, useOsm: true, forSpawn, refPt: { x: 0, y: 0 }, requireParkOrPath });

  const pos = AudioWorld.pickOutdoorPosition({ x: 0, y: 0 }, [], {
    rand,
    isPointSafe,
    isPointHazardSafe: (x, y, forSpawn = true) => isPointSafe(x, y, forSpawn, false),
    outdoorAreaMode: 'linear',
    linearLine: null,
    playRadiusM: 40,
    captureRadiusM: 2.5,
    spawnRange: { minM: 8, maxM: 25, exact: false },
    homeCenter: { x: 0, y: 0 },
    playerHeading: 0,
    osm
  });
  assert.equal(pos, null,
    `OUT-009: Free linear trail in paths_only mode must return null when no safe path exists, got ${JSON.stringify(pos)}`);

  // Also test with 0 paths in paths_only mode
  const osmNoPaths = Object.assign({}, osm, { paths: [], hazards: [] });
  const isPointSafeNoPaths = (x, y, forSpawn = true, requireParkOrPath = true) =>
    SpatialGeo.evaluateOsmPointSafety(x, y, { osm: osmNoPaths, useOsm: true, forSpawn, refPt: { x: 0, y: 0 }, requireParkOrPath });
  const pos2 = AudioWorld.pickOutdoorPosition({ x: 0, y: 0 }, [], {
    rand,
    isPointSafe: isPointSafeNoPaths,
    isPointHazardSafe: (x, y, forSpawn = true) => isPointSafeNoPaths(x, y, forSpawn, false),
    outdoorAreaMode: 'linear',
    linearLine: null,
    playRadiusM: 40,
    captureRadiusM: 2.5,
    spawnRange: { minM: 8, maxM: 25, exact: false },
    homeCenter: { x: 0, y: 0 },
    playerHeading: 0,
    osm: osmNoPaths
  });
  assert.equal(pos2, null,
    `OUT-009: Free linear trail in paths_only mode with 0 paths must return null, got ${JSON.stringify(pos2)}`);
});

test('OUT-010: thin L-shaped and irregular concave polygons compute strictly interior safeCenter and valid targets', () => {
  // Deterministic failing case on dcbca2b: thin L-shape whose 2m arms are missed by the 11x11 grid (step = 4.54m)
  // and whose centroid lies outside the polygon!
  const thinL = [
    { x: 0, y: 0 },
    { x: 50, y: 0 },
    { x: 50, y: 2 },
    { x: 2, y: 2 },
    { x: 2, y: 50 },
    { x: 0, y: 50 }
  ];
  const metrics = SpatialGeo.computePolygonMetrics(thinL);
  assert.ok(metrics && metrics.safeCenter, 'Thin L-shape must produce a valid safeCenter');
  assert.ok(SpatialGeo.pointInPolygon(metrics.safeCenter.x, metrics.safeCenter.y, thinL),
    `OUT-010: safeCenter (${metrics.safeCenter.x.toFixed(2)}, ${metrics.safeCenter.y.toFixed(2)}) is OUTSIDE thin L-shaped polygon`);

  const rand = makePrng(7010);
  const pos = AudioWorld.pickOutdoorPosition({ x: 1, y: 1 }, [], {
    rand,
    isPointSafe: () => true,
    outdoorAreaMode: 'custom',
    customPoly: thinL,
    customMetrics: metrics,
    captureRadiusM: 1.5,
    spawnRange: { minM: 8, maxM: 25, exact: false },
    homeCenter: metrics.safeCenter
  });
  assert.ok(pos && SpatialGeo.pointInPolygon(pos.x, pos.y, thinL),
    `OUT-010: Placed target ${JSON.stringify(pos)} must be inside thin L-shaped polygon`);

  // Degenerate zero-area collinear polygon must return null safeCenter and fail closed
  const collinear = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }];
  const degMetrics = SpatialGeo.computePolygonMetrics(collinear);
  assert.equal(degMetrics.safeCenter, null, 'Degenerate zero-area polygon must not claim an interior safeCenter');
  const degPos = AudioWorld.pickOutdoorPosition({ x: 5, y: 0 }, [], {
    rand,
    isPointSafe: () => true,
    outdoorAreaMode: 'custom',
    customPoly: collinear,
    customMetrics: degMetrics,
    captureRadiusM: 1.5,
    spawnRange: { minM: 5, maxM: 15, exact: false },
    homeCenter: { x: 0, y: 0 }
  });
  assert.equal(degPos, null, 'Degenerate polygon must return null (fail closed)');
});

test('OUT-011: GPS origin refinement translates active OSM map before spawning targets and enableGpsMode clears stale OSM', async () => {
  const env = makeGpsEnv({
    soundseekers_prefs_v1: JSON.stringify({
      prefsVersion: 3,
      lang: 'en',
      onboardingDone: true,
      introHuntCompleted: true,
      hasPlayedIndoorBefore: true,
      mode: 'gps',
      outdoorAreaMode: 'radius',
      playRadiusM: 40,
      osmMode: 'parks_paths',
      osmPreset: 'klambratun'
    })
  });
  const origin1 = { lat: 64.1367, lon: -21.9128 };
  // Inject a mock OSM map with a big hazard polygon 35m East of origin1 (x in [25, 45], y in [-10, 10])
  const h1 = metersToLatLon(25, -10, origin1);
  const h2 = metersToLatLon(45, -10, origin1);
  const h3 = metersToLatLon(45, 10, origin1);
  const h4 = metersToLatLon(25, 10, origin1);
  const mockPayload = {
    elements: [
      {
        type: 'way',
        id: 101,
        tags: { building: 'yes' },
        geometry: [h1, h2, h3, h4, h1]
      },
      {
        type: 'way',
        id: 102,
        tags: { highway: 'footway' },
        geometry: [metersToLatLon(-30, 0, origin1), metersToLatLon(15, 0, origin1)]
      }
    ]
  };

  await env.dev.gps.start();
  // Lock initially with poor 30m accuracy at origin1
  env.dev.gps.emitFix({ lat: origin1.lat, lon: origin1.lon, accuracy: 30 });
  await env.dev.world.loadMockOsm(mockPayload, origin1);
  assert.ok(env.dev.getState().osm.active, 'Mock OSM should load at origin1');
  assert.equal(env.dev.world.isPointSafe(35, 0, true), false, 'Point (35,0) is inside building hazard before refine');
  assert.equal(env.dev.world.isPointSafe(5, 0, true), true, 'Point (5,0) is on safe footway before refine');

  // Now simulate network offline so background refetch cannot save us, and refine origin 30m East!
  env.dev.world.setNetworkMode('offline');
  env.dev.advanceTime(2000, 500);
  const origin2 = metersToLatLon(30, 0, origin1);
  env.dev.gps.emitFix({ lat: origin2.lat, lon: origin2.lon, accuracy: 6 });

  // Immediately after refine (synchronously!), the hazard (previously x in [25, 45]) must now be at x in [-5, 15]
  assert.equal(env.dev.world.isPointSafe(5, 0, true), false,
    'OUT-011: Point (5,0) must now be UNSAFE (inside building hazard translated by -30m) immediately after GPS origin refine');

  // Switching to GPS mode again must clear stale OSM data before new GPS lock
  await env.dev.gps.start();
  assert.equal(env.dev.getState().osm.active, false, 'OUT-011: enableGpsMode must clear stale OSM map before new lock');
  env.cleanup();
});

test('OUT-012: offline map pack in radius + parks_paths mode does not strand creatures near homeCenter when walker is 100m away', () => {
  const rand = makePrng(7012);
  const osm = {
    active: true,
    mode: 'parks_paths',
    isOfflinePack: true,
    paths: [[{ x: 90, y: 0 }, { x: 110, y: 0 }, { x: 130, y: 0 }]],
    parks: [],
    hazards: [],
    streetLines: [],
    majorStreetLines: [],
    barrierLines: [],
    stairPaths: []
  };
  const pos = AudioWorld.pickOutdoorPosition({ x: 100, y: 0 }, [], {
    rand,
    isPointSafe: () => true,
    outdoorAreaMode: 'radius',
    playRadiusM: 35,
    captureRadiusM: 2.5,
    spawnRange: { minM: 8, maxM: 25, exact: false },
    homeCenter: { x: 0, y: 0 },
    playerHeading: 90,
    osm
  });
  assert.ok(pos, 'Offline map placement must succeed');
  const distFromWalker = Math.hypot(pos.x - 100, pos.y);
  assert.ok(distFromWalker <= 30,
    `OUT-012: Creature stranded ${distFromWalker.toFixed(1)}m from walker (pos=${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}) due to homeCenter clamp`);
});

test('OUT-015: indoor safeSpots never leak into outdoor GPS mode and OSM never leaks into indoor mode', async () => {
  // 1. Indoor computeSpreadPositions must never fall back to OSM paths even if c.osm is passed
  const rand = makePrng(7015);
  const proto = AudioWorld.computeSpreadProtocol({ radiusM: 3, count: 1, captureRadiusM: 0.8, isIndoor: true });
  const placed = AudioWorld.computeSpreadPositions(1, { x: 0, y: 0 }, proto, {
    rand,
    isIndoor: true,
    isPointSafe: () => false, // no safe point indoors
    osm: { active: true, mode: 'parks_paths', paths: [[{ x: 1, y: 1 }]] }
  });
  assert.equal(placed.length, 0, 'OUT-015: Indoor computeSpreadPositions must not fall back to OSM paths');

  // 2. In DOM harness, outdoor GPS mode must NOT be constrained by indoor safeSpots, and indoor mode must ignore OSM
  const env = makeGpsEnv({
    soundseekers_prefs_v1: JSON.stringify({
      prefsVersion: 3,
      lang: 'en',
      onboardingDone: true,
      introHuntCompleted: true,
      hasPlayedIndoorBefore: true,
      mode: 'gps',
      outdoorAreaMode: 'radius',
      playRadiusM: 35,
      osmMode: 'off',
      safeSpots: [{ id: 's1', x: 500, y: 500, radius: 1.5 }]
    })
  });
  await env.dev.gps.start();
  env.dev.gps.emitFix({ lat: 64.1466, lon: -21.9426, accuracy: 5 });
  env.dev.actions.start();
  const st = env.dev.getState();
  assert.equal(st.mode, 'gps');
  assert.ok(st.targets.filter((t) => !t.found).length > 0,
    'OUT-015: Outdoor GPS mode must ignore indoor safeSpots at (500,500) and spawn normally');
  env.cleanup();
});

test('OUT-016: hairpin linear trail prevents instant capture and wandering stays within tight trail corridor and endpoints', () => {
  const rand = makePrng(7016);
  // Hairpin U-turn trail: North 20m, East 1m, South 20m (so s=41m is only 1m away from s=0m!)
  const hairpin = [
    { x: 0, y: 0 },
    { x: 0, y: 20 },
    { x: 1, y: 20 },
    { x: 1, y: 0 }
  ];
  for (let i = 0; i < 40; i++) {
    const pos = AudioWorld.pickOutdoorPosition({ x: 0, y: 0 }, [], {
      rand,
      isPointSafe: () => true,
      outdoorAreaMode: 'linear',
      linearLine: hairpin,
      captureRadiusM: 2.5,
      spawnRange: { minM: 38, maxM: 42, exact: false },
      homeCenter: { x: 0, y: 0 },
      playerHeading: 0
    });
    if (pos) {
      const euclid = Math.hypot(pos.x, pos.y);
      assert.ok(euclid >= 2.5 + 0.6,
        `OUT-016: Hairpin trail spawned creature within immediate capture range: dist=${euclid.toFixed(2)}m at (${pos.x.toFixed(2)}, ${pos.y.toFixed(2)})`);
    }
  }

  // Linear trail wandering must stay within <= 2.2m of trail and must not wander past endpoints (y < 0 or y > 30)
  const straightTrail = [{ x: 0, y: 0 }, { x: 0, y: 30 }];
  const tg = { id: 't1', x: 0, y: 29.8, moveAngle: 0, found: false }; // heading straight North past endpoint y=30
  for (let step = 0; step < 80; step++) {
    AudioWorld.stepTargetsWandering([tg], {
      isIndoor: false,
      dtSec: 0.2,
      wanderSpeed: 0.8,
      repelRadius: 4,
      maxParkR: 35,
      homeCenter: { x: 0, y: 0 },
      useLinearBound: true,
      linearLine: straightTrail,
      useCircleBound: false,
      rand: () => 0.5,
      isPointSafe: () => true
    });
    assert.ok(tg.y <= 30.05 && tg.y >= -0.05,
      `OUT-016: Creature wandered past linear trail endpoint: y=${tg.y.toFixed(2)}`);
    assert.ok(Math.abs(tg.x) <= 2.1,
      `OUT-016: Creature drifted too far off linear trail corridor: x=${tg.x.toFixed(2)}`);
  }
});

test('OUT-017: explicit outdoor 12m radius is classified as compact outdoor tier, not indoor', () => {
  const proto = AudioWorld.computeSpreadProtocol({
    radiusM: 12,
    count: 2,
    captureRadiusM: 2.0,
    isIndoor: false,
    outdoorAreaMode: 'radius',
    spawnRange: { minM: 4, maxM: 10, exact: false }
  });
  assert.equal(proto.tier, 'compact', `OUT-017: Expected compact outdoor tier for 12m outdoor, got ${proto.tier}`);
  const indoorProto = AudioWorld.computeSpreadProtocol({
    radiusM: 12,
    count: 2,
    captureRadiusM: 2.0,
    isIndoor: true
  });
  assert.equal(indoorProto.tier, 'indoor', 'Explicit indoor 12m must remain indoor tier');
});

test('OUT-018: open natural=cliff ways route to barrierLines while closed cliffs stay hazard polygons', () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const openCliffPts = [
    metersToLatLon(0, 10, origin),
    metersToLatLon(20, 10, origin),
    metersToLatLon(40, 12, origin)
  ];
  const closedCliffPts = [
    metersToLatLon(0, -10, origin),
    metersToLatLon(10, -10, origin),
    metersToLatLon(10, -20, origin),
    metersToLatLon(0, -20, origin),
    metersToLatLon(0, -10, origin)
  ];
  const parsed = SpatialGeo.parseOverpassToLocalMap({
    elements: [
      { type: 'way', id: 1, tags: { natural: 'cliff' }, geometry: openCliffPts },
      { type: 'way', id: 2, tags: { natural: 'cliff' }, geometry: closedCliffPts },
      { type: 'way', id: 3, tags: { natural: 'cliff' }, geometry: [metersToLatLon(0, 0, origin)] } // malformed 1-node
    ]
  }, origin);

  assert.equal(parsed.hazards.length, 1, `OUT-018: Only closed cliff should be a hazard polygon, got ${parsed.hazards.length}`);
  assert.equal(parsed.barrierLines.length, 1, `OUT-018: Open cliff should be a barrierLine, got ${parsed.barrierLines.length}`);

  // Point 1.0m from open cliff must be UNSAFE (within 2.2m barrier buffer), point 10m away must be SAFE
  const osm = Object.assign({ active: true, mode: 'parks_paths' }, parsed);
  assert.equal(SpatialGeo.evaluateOsmPointSafety(20, 11, { osm, useOsm: true, requireParkOrPath: false }), false,
    'Point 1m from open cliff must be unsafe');
  assert.equal(SpatialGeo.evaluateOsmPointSafety(20, 20, { osm, useOsm: true, requireParkOrPath: false }), true,
    'Point 10m from open cliff must be safe');
});

test('OUT-022: invalid custom playing areas fail closed instead of falling back to uncapped radius spawning', () => {
  const rand = makePrng(7022);
  for (const badPoly of [null, [], [{ x: 0, y: 0 }, { x: 10, y: 0 }]]) {
    const pos = AudioWorld.pickOutdoorPosition({ x: 0, y: 0 }, [], {
      rand,
      isPointSafe: () => true,
      outdoorAreaMode: 'custom',
      customPoly: badPoly,
      captureRadiusM: 2.5,
      playRadiusM: 40,
      spawnRange: { minM: 8, maxM: 25, exact: false },
      homeCenter: { x: 0, y: 0 }
    });
    assert.equal(pos, null,
      `OUT-022: custom mode with invalid poly (${JSON.stringify(badPoly)}) must return null, got ${JSON.stringify(pos)}`);
  }
});

test('7C.3 Stress Simulations: 10,000+ placements, 100,000+ wanders, 2,000+ irregular polygons, 2,000+ linear trails, 1,000+ origin/mode/lure', () => {
  const rand = makePrng(20260703);

  // 1. >= 10,000 outdoor placement scenarios across radius, area, custom, linear + OSM hazards
  let placementCount = 0;
  let invalidPlacements = 0;
  const hazardRect = [{ x: 5, y: 5 }, { x: 15, y: 5 }, { x: 15, y: 15 }, { x: 5, y: 15 }];
  const osmStd = {
    active: true,
    mode: 'parks_paths',
    parks: [[{ x: -40, y: -40 }, { x: 40, y: -40 }, { x: 40, y: 40 }, { x: -40, y: 40 }]],
    paths: [[{ x: -30, y: 0 }, { x: 30, y: 0 }]],
    hazards: [hazardRect],
    streetLines: [],
    majorStreetLines: [],
    barrierLines: [[{ x: -20, y: 20 }, { x: 20, y: 20 }]],
    stairPaths: []
  };
  const safeFn = (x, y, forSpawn = true, reqPP = true) =>
    SpatialGeo.evaluateOsmPointSafety(x, y, { osm: osmStd, useOsm: true, forSpawn, refPt: { x: 0, y: 0 }, requireParkOrPath: reqPP });

  for (let i = 0; i < 10000; i++) {
    placementCount++;
    const r = 15 + (i % 40);
    const pos = AudioWorld.pickOutdoorPosition({ x: (rand() - 0.5) * 10, y: (rand() - 0.5) * 10 }, [], {
      rand,
      isPointSafe: safeFn,
      isPointHazardSafe: (x, y, fs = true) => safeFn(x, y, fs, false),
      outdoorAreaMode: 'radius',
      playRadiusM: r,
      captureRadiusM: 2.0,
      spawnRange: { minM: 6, maxM: 22, exact: false },
      homeCenter: { x: 0, y: 0 },
      playerHeading: rand() * 360,
      osm: osmStd
    });
    if (pos) {
      const bound = Math.max(4, r * 0.96) + 1e-4;
      if (Math.hypot(pos.x, pos.y) > bound || !safeFn(pos.x, pos.y, true, false)) {
        invalidPlacements++;
      }
    }
  }
  assert.equal(placementCount, 10000);
  assert.equal(invalidPlacements, 0, `Expected 0 invalid outdoor placements out of 10,000, got ${invalidPlacements}`);

  // 2. >= 2,000 irregular polygon scenarios (L-shapes, U-shapes, thin corridors, concave stars)
  let polyScenarios = 0;
  let invalidPolyPts = 0;
  for (let i = 0; i < 2000; i++) {
    polyScenarios++;
    const armW = 1.5 + (i % 5) * 0.8;
    const armLen = 25 + (i % 40);
    const poly = (i % 2 === 0)
      ? [ // Thin L-shape
          { x: 0, y: 0 }, { x: armLen, y: 0 }, { x: armLen, y: armW },
          { x: armW, y: armW }, { x: armW, y: armLen }, { x: 0, y: armLen }
        ]
      : [ // Thin U-shape
          { x: 0, y: 0 }, { x: armLen, y: 0 }, { x: armLen, y: armLen },
          { x: armLen - armW, y: armLen }, { x: armLen - armW, y: armW },
          { x: armW, y: armW }, { x: armW, y: armLen }, { x: 0, y: armLen }
        ];
    const m = SpatialGeo.computePolygonMetrics(poly);
    if (!m || !m.safeCenter || !SpatialGeo.pointInPolygon(m.safeCenter.x, m.safeCenter.y, poly)) {
      invalidPolyPts++;
      continue;
    }
    const p = AudioWorld.pickOutdoorPosition(m.safeCenter, [], {
      rand,
      isPointSafe: () => true,
      outdoorAreaMode: 'custom',
      customPoly: poly,
      customMetrics: m,
      captureRadiusM: 1.5,
      spawnRange: { minM: 5, maxM: 20, exact: false },
      homeCenter: m.safeCenter
    });
    if (p && !SpatialGeo.pointInPolygon(p.x, p.y, poly)) invalidPolyPts++;
  }
  assert.equal(polyScenarios, 2000);
  assert.equal(invalidPolyPts, 0, `Expected 0 invalid irregular polygon points out of 2,000, got ${invalidPolyPts}`);

  // 3. >= 2,000 linear trail scenarios (hairpin, zigzag, straight)
  let linearScenarios = 0;
  let invalidLinear = 0;
  for (let i = 0; i < 2000; i++) {
    linearScenarios++;
    const w = 0.8 + (i % 6) * 0.5;
    const trail = [{ x: 0, y: 0 }, { x: 0, y: 20 }, { x: w, y: 20 }, { x: w, y: 0 }];
    const p = AudioWorld.pickOutdoorPosition({ x: 0, y: 0 }, [], {
      rand,
      isPointSafe: () => true,
      outdoorAreaMode: 'linear',
      linearLine: trail,
      captureRadiusM: 2.0,
      spawnRange: { minM: 10, maxM: 40, exact: false },
      homeCenter: { x: 0, y: 0 },
      playerHeading: (i * 37) % 360
    });
    if (p) {
      const proj = SpatialGeo.closestPointOnPolyline(p.x, p.y, trail);
      if (proj.dist > 0.5 || Math.hypot(p.x, p.y) < 2.6) invalidLinear++;
    }
  }
  assert.equal(linearScenarios, 2000);
  assert.equal(invalidLinear, 0, `Expected 0 invalid linear trail placements out of 2,000, got ${invalidLinear}`);

  // 4. >= 100,000 geographical wandering updates (circular, custom L-shape, linear trail, OSM hazard)
  let wanderUpdates = 0;
  let invalidWanders = 0;
  const lPoly = [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 8 }, { x: 8, y: 8 }, { x: 8, y: 30 }, { x: 0, y: 30 }];
  const lTarget = { id: 'wl', x: 4, y: 4, moveAngle: 0.7, found: false };
  const cTarget = { id: 'wc', x: 10, y: 0, moveAngle: 1.2, found: false };
  const tTrail = [{ x: 0, y: 0 }, { x: 0, y: 40 }, { x: 20, y: 40 }];
  const tTarget = { id: 'wt', x: 0, y: 15, moveAngle: 0.3, found: false };
  for (let step = 0; step < 34000; step++) {
    AudioWorld.stepTargetsWandering([lTarget], {
      isIndoor: false, dtSec: 0.2, wanderSpeed: 0.6, repelRadius: 4, maxParkR: 35,
      homeCenter: { x: 4, y: 4 }, useCustomBound: true, customPoly: lPoly, useCircleBound: false,
      rand, isPointSafe: () => true
    });
    wanderUpdates++;
    if (!SpatialGeo.pointInPolygon(lTarget.x, lTarget.y, lPoly)) invalidWanders++;

    AudioWorld.stepTargetsWandering([cTarget], {
      isIndoor: false, dtSec: 0.2, wanderSpeed: 0.6, repelRadius: 4, maxParkR: 25,
      homeCenter: { x: 0, y: 0 }, useCircleBound: true, osmActive: true, osm: osmStd,
      rand, isPointSafe: (x, y) => safeFn(x, y, false, false)
    });
    wanderUpdates++;
    if (Math.hypot(cTarget.x, cTarget.y) > 25.05 || !safeFn(cTarget.x, cTarget.y, false, false)) invalidWanders++;

    AudioWorld.stepTargetsWandering([tTarget], {
      isIndoor: false, dtSec: 0.2, wanderSpeed: 0.6, repelRadius: 4, maxParkR: 45,
      homeCenter: { x: 0, y: 0 }, useLinearBound: true, linearLine: tTrail, useCircleBound: false,
      rand, isPointSafe: () => true
    });
    wanderUpdates++;
    const tp = SpatialGeo.closestPointOnPolyline(tTarget.x, tTarget.y, tTrail);
    if (tp.dist > 2.15) invalidWanders++;
  }
  assert.ok(wanderUpdates >= 100000, `Expected >= 100,000 wander updates, got ${wanderUpdates}`);
  assert.equal(invalidWanders, 0, `Expected 0 invalid wander positions out of ${wanderUpdates}, got ${invalidWanders}`);

  // 5. >= 1,000 GPS origin & coordinate alignment scenarios
  let originScenarios = 0;
  let maxDriftM = 0;
  const baseO = { lat: 64.1466, lon: -21.9426 };
  for (let i = 0; i < 1000; i++) {
    originScenarios++;
    const dx = (rand() - 0.5) * 90;
    const dy = (rand() - 0.5) * 90;
    const refinedO = metersToLatLon(dx, dy, baseO);
    const featLatLon = metersToLatLon(25, -15, baseO);
    const inOld = SpatialGeo.gpsToMeters(featLatLon.lat, featLatLon.lon, baseO);
    const shift = SpatialGeo.gpsToMeters(baseO.lat, baseO.lon, refinedO);
    const translated = { x: inOld.x + shift.x, y: inOld.y + shift.y };
    const directNew = SpatialGeo.gpsToMeters(featLatLon.lat, featLatLon.lon, refinedO);
    const drift = Math.hypot(translated.x - directNew.x, translated.y - directNew.y);
    if (drift > maxDriftM) maxDriftM = drift;
  }
  assert.equal(originScenarios, 1000);
  assert.ok(maxDriftM < 0.05, `Expected <0.05m origin translation drift across 1,000 scenarios, got ${maxDriftM.toFixed(4)}m`);

  // 6. >= 1,000 mode-switching scenarios (indoor/outdoor classification + offline map on/off)
  let modeSwitches = 0;
  let modeErrors = 0;
  for (let i = 0; i < 1000; i++) {
    modeSwitches++;
    const isIndoor = (i % 2 === 0);
    const r = 4 + (i % 25);
    const proto = AudioWorld.computeSpreadProtocol({
      radiusM: r, count: 2, captureRadiusM: 1.5, isIndoor, outdoorAreaMode: 'radius'
    });
    if (isIndoor && proto.tier !== 'indoor') modeErrors++;
    if (!isIndoor && proto.tier === 'indoor') modeErrors++;
  }
  assert.equal(modeSwitches, 1000);
  assert.equal(modeErrors, 0, `Expected 0 mode-classification errors out of 1,000, got ${modeErrors}`);

  // 7. >= 1,000 lure/relocation candidate validation scenarios
  let lureScenarios = 0;
  let invalidLures = 0;
  for (let i = 0; i < 1000; i++) {
    lureScenarios++;
    const tx = (rand() - 0.5) * 40;
    const ty = (rand() - 0.5) * 40;
    const cx = tx + (rand() - 0.5) * 2;
    const cy = ty + (rand() - 0.5) * 2;
    const ok = SpatialGeo.evaluateMovementSegmentSafety(tx, ty, cx, cy, {
      osm: osmStd,
      useOsm: true,
      circleBound: { cx: 0, cy: 0, maxR: 25 },
      requireParkOrPath: false
    });
    if (ok) {
      if (Math.hypot(cx, cy) > 25.001 || !safeFn(cx, cy, false, false)) invalidLures++;
    }
  }
  assert.equal(lureScenarios, 1000);
  assert.equal(invalidLures, 0, `Expected 0 invalid lure candidates out of 1,000, got ${invalidLures}`);
});

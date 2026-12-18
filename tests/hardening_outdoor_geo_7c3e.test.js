'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness');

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
        playRadiusM: 60,
        osmMode: 'off'
      }, prefsOverrides))
    }
  });
  env.dev.permissions.set({ geolocation: 'granted', motion: 'granted', orientation: 'granted' });
  return env;
}

async function lockAndStart(env, origin) {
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
  return simEpoch;
}

test('VERIFIER-7C3D-01A: walking during a 14-fix erroneous burst recovers promptly without credit, heading, or catch on relocation', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const env = makeGpsEnv();
  let simEpoch = await lockAndStart(env, origin);

  // Place a creature directly at the recovery destination (28, 0) to prove relocation does not auto-catch or score.
  env.dev.setCreatures([{ id: 'owl', x: 28, y: 0, noTimeout: true }]);
  const initialHeading = env.dev.getState().player.heading;

  // 14 erroneous northward fixes at (0, 45)
  const badPt = metersToLatLon(0, 45, origin);
  for (let k = 0; k < 14; k++) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: simEpoch });
    assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 1);
  }

  // Returning coherent cluster at (28, 0)
  const truePt = metersToLatLon(28, 0, origin);
  let recoveredFix = null;
  let sawRecoveringStatus = false;
  for (let k = 1; k <= 10; k++) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: truePt.lat, lon: truePt.lon, accuracy: 5, timestamp: simEpoch });
    const g = env.dev.world.getGpsReadiness();
    const st = env.dev.getState();
    if (g.status === 'recovering') sawRecoveringStatus = true;
    if (recoveredFix === null && g.ready && Math.hypot(st.player.x - 28, st.player.y) < 3) {
      recoveredFix = k;
      // On the exact recovery relocation fix: no walking credit, no heading change, no catch/score
      const omText = (env.document.getElementById('omSummaryBox') && env.document.getElementById('omSummaryBox').textContent) || '';
      assert.match(omText, /Walk:\s*0m\b/, `Recovery fix must not credit walking distance, got: ${omText}`);
      assert.equal(st.player.heading, initialHeading, 'Recovery fix must not alter heading');
      assert.equal(st.catchesTotal, 0, 'Recovery fix must not auto-catch');
      assert.equal(st.score, 0, 'Recovery fix must not award score');
      break;
    }
  }

  assert.equal(sawRecoveringStatus, true, 'Must explicitly report recovering uncertainty before confirmation');
  assert.ok(recoveredFix !== null && recoveredFix <= 5, `Expected prompt recovery (<=5 fixes), got fix ${recoveredFix}`);

  // Ordinary walking resumes cleanly on subsequent fixes
  const walkPt = metersToLatLon(31, 0, origin);
  for (let k = 0; k < 4; k++) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: walkPt.lat, lon: walkPt.lon, accuracy: 5, timestamp: simEpoch });
  }
  assert.ok(env.dev.getState().player.x > 29.5, `Ordinary walking should advance x past 29.5m, got ${env.dev.getState().player.x}`);
  env.cleanup();
});

test('VERIFIER-7C3D-01B: walking during a 10s occlusion with 1 mid-gap glitch recovers promptly and resumes walking', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const env = makeGpsEnv();
  let simEpoch = await lockAndStart(env, origin);

  // 5s silence, then 1 mid-gap erroneous glitch at (0, 45), then 5s silence
  env.dev.advanceTime(5000, 1000);
  simEpoch += 5000;
  const glitchPt = metersToLatLon(0, 45, origin);
  env.dev.gps.emitFix({ lat: glitchPt.lat, lon: glitchPt.lon, accuracy: 5, timestamp: simEpoch });
  assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 1);

  env.dev.advanceTime(5000, 1000);
  simEpoch += 5000;

  // Returning coherent cluster at (26, 0)
  const truePt = metersToLatLon(26, 0, origin);
  let recoveredFix = null;
  for (let k = 1; k <= 10; k++) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: truePt.lat, lon: truePt.lon, accuracy: 5, timestamp: simEpoch });
    const g = env.dev.world.getGpsReadiness();
    const st = env.dev.getState();
    if (g.ready && Math.hypot(st.player.x - 26, st.player.y) < 3) {
      recoveredFix = k;
      break;
    }
  }
  assert.ok(recoveredFix !== null && recoveredFix <= 5, `Expected prompt recovery (<=5 fixes), got ${recoveredFix}`);
  const omText = (env.document.getElementById('omSummaryBox') && env.document.getElementById('omSummaryBox').textContent) || '';
  assert.match(omText, /Walk:\s*0m\b/, `Recovery must not credit walking distance, got: ${omText}`);
  env.cleanup();
});

test('VERIFIER-7C3D-01: persisting false cluster never gains trust by persisting (30s burst at 30m and 45m)', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  for (const distM of [30, 45]) {
    const env = makeGpsEnv();
    let simEpoch = await lockAndStart(env, origin);
    const badPt = metersToLatLon(0, distM, origin);
    for (let k = 1; k <= 30; k++) {
      env.dev.advanceTime(1000, 1000);
      simEpoch += 1000;
      env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: simEpoch });
      const st = env.dev.getState();
      assert.ok(Math.hypot(st.player.x, st.player.y) < 1,
        `Persisting ${distM}m false burst must not gain trust on fix ${k} (x=${st.player.x}, y=${st.player.y})`);
    }
    // Returning to true (0,0) recovers immediately on Fix 1
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
    assert.equal(env.dev.world.getGpsReadiness().ready, true);
    assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 1);
    env.cleanup();
  }
});

test('VERIFIER-7C3D-01: second false cluster at implausible distance is rejected even if it persists', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const env = makeGpsEnv();
  let simEpoch = await lockAndStart(env, origin);

  // First false cluster at (0, 45) for 10s
  const bad1 = metersToLatLon(0, 45, origin);
  for (let k = 0; k < 10; k++) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: bad1.lat, lon: bad1.lon, accuracy: 5, timestamp: simEpoch });
  }

  // Second false cluster at (90, 0) (implausible in 11s: ~8.2 m/s) persisting for 25s
  const bad2 = metersToLatLon(90, 0, origin);
  for (let k = 1; k <= 25; k++) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: bad2.lat, lon: bad2.lon, accuracy: 5, timestamp: simEpoch });
    const st = env.dev.getState();
    assert.ok(Math.hypot(st.player.x, st.player.y) < 1,
      `Implausible second false cluster must never relocate on fix ${k} (x=${st.player.x}, y=${st.player.y})`);
  }
  env.cleanup();
});

test('VERIFIER-7C3D-01: isolated glitch at plausible distance does not relocate and immediately yields to true origin', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const env = makeGpsEnv();
  let simEpoch = await lockAndStart(env, origin);

  // 10s of interference at (0, 45)
  const bad1 = metersToLatLon(0, 45, origin);
  for (let k = 0; k < 10; k++) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: bad1.lat, lon: bad1.lon, accuracy: 5, timestamp: simEpoch });
  }

  // Isolated 1-fix glitch at plausible (26, 0)
  env.dev.advanceTime(1000, 1000);
  simEpoch += 1000;
  const glitchPlausible = metersToLatLon(26, 0, origin);
  env.dev.gps.emitFix({ lat: glitchPlausible.lat, lon: glitchPlausible.lon, accuracy: 5, timestamp: simEpoch });
  assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 1, 'Single plausible fix must not relocate');
  assert.equal(env.dev.world.getGpsReadiness().status, 'recovering');

  // True origin returns immediately on the next fix
  env.dev.advanceTime(1000, 1000);
  simEpoch += 1000;
  env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
  assert.equal(env.dev.world.getGpsReadiness().ready, true);
  assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 1);
  env.cleanup();
});

test('VERIFIER-7C3D-01: continued walking and 90-degree turn during returning cluster recovers at live position', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const env = makeGpsEnv();
  let simEpoch = await lockAndStart(env, origin);

  // 14s burst at (0, 45)
  const badPt = metersToLatLon(0, 45, origin);
  for (let k = 0; k < 14; k++) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: simEpoch });
  }

  // Player continues walking east then turns 90 degrees north during recovery
  const path = [
    { x: 26, y: 0 },
    { x: 27.4, y: 0 },
    { x: 27.4, y: 1.4 },
    { x: 27.4, y: 2.8 },
    { x: 27.4, y: 4.2 }
  ];
  for (const pt of path) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    const ll = metersToLatLon(pt.x, pt.y, origin);
    env.dev.gps.emitFix({ lat: ll.lat, lon: ll.lon, accuracy: 5, timestamp: simEpoch });
  }
  const st = env.dev.getState();
  assert.equal(env.dev.world.getGpsReadiness().ready, true);
  assert.ok(Math.hypot(st.player.x - 27.4, st.player.y - 4.2) < 2.5,
    `Expected recovery + continued north walk near (27.4, 4.2), got (${st.player.x.toFixed(2)}, ${st.player.y.toFixed(2)})`);
  env.cleanup();
});

test('VERIFIER-7C3D-01: genuine prolonged observation silence (>15s) still recovers via post-gap confirmation even after an earlier burst', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const env = makeGpsEnv();
  let simEpoch = await lockAndStart(env, origin);

  // Brief 3s false burst at (0, 45)
  const badPt = metersToLatLon(0, 45, origin);
  for (let k = 0; k < 3; k++) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: simEpoch });
  }

  // Genuine 30s observation silence during which player moves 100m east
  env.dev.advanceTime(30000, 1000);
  simEpoch += 30000;

  const farPt = metersToLatLon(100, 0, origin);
  env.dev.gps.emitFix({ lat: farPt.lat, lon: farPt.lon, accuracy: 5, timestamp: simEpoch });
  assert.equal(env.dev.world.getGpsReadiness().status, 'recovering');
  env.dev.advanceTime(1000, 1000);
  simEpoch += 1000;
  env.dev.gps.emitFix({ lat: farPt.lat, lon: farPt.lon, accuracy: 5, timestamp: simEpoch });
  const st = env.dev.getState();
  assert.equal(env.dev.world.getGpsReadiness().ready, true);
  assert.ok(Math.hypot(st.player.x - 100, st.player.y) < 3, `Expected post-gap recovery at (100,0), got (${st.player.x}, ${st.player.y})`);
  env.cleanup();
});

test('VERIFIER-7C3E-DEFECT-1: returning real fixes with acc in (25m, 50m] must not poison gpsRejectedClusters', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const env = makeGpsEnv();
  let simEpoch = await lockAndStart(env, origin);

  const badPt = metersToLatLon(0, 45, origin);
  for (let k = 0; k < 14; k++) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: simEpoch });
  }

  // First returning fix has acc=30m, followed by clean acc=5m fixes (plus an interleaved acc=30m)
  const truePt = metersToLatLon(28, 0, origin);
  const accSeq = [30, 15, 30, 5, 5, 5];
  for (const acc of accSeq) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: truePt.lat, lon: truePt.lon, accuracy: acc, timestamp: simEpoch });
  }
  const st = env.dev.getState();
  assert.equal(env.dev.world.getGpsReadiness().ready, true);
  assert.ok(Math.hypot(st.player.x - 28, st.player.y) < 3,
    `Expected clean recovery despite acc=30m reacquisition noise, got (${st.player.x.toFixed(2)}, ${st.player.y.toFixed(2)})`);
  env.cleanup();
});

test('VERIFIER-7C3E-DEFECT-2: rejected cluster must not latch onto and follow a walking player indefinitely', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const env = makeGpsEnv();
  let simEpoch = await lockAndStart(env, origin);

  // Early single glitch at (26, 0) at t=1s, followed by 12s burst at (0, 45)
  env.dev.advanceTime(1000, 1000);
  simEpoch += 1000;
  const earlyGlitch = metersToLatLon(26, 0, origin);
  env.dev.gps.emitFix({ lat: earlyGlitch.lat, lon: earlyGlitch.lon, accuracy: 5, timestamp: simEpoch });

  const badPt = metersToLatLon(0, 45, origin);
  for (let k = 0; k < 12; k++) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: simEpoch });
  }

  // Player returns near (25.2, 0) and continues walking east at 1.8 m/s -> must break out of birth radius and recover
  for (let k = 0; k < 20; k++) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    const x = 25.2 + k * 1.8;
    const ll = metersToLatLon(x, 0, origin);
    env.dev.gps.emitFix({ lat: ll.lat, lon: ll.lon, accuracy: 5, timestamp: simEpoch });
  }
  const st = env.dev.getState();
  assert.equal(env.dev.world.getGpsReadiness().ready, true);
  assert.ok(st.player.x > 50, `Expected walking player to break free and recover past x=50m, got x=${st.player.x.toFixed(2)}`);
  env.cleanup();
});

test('VERIFIER-7C3E-DEFECT-3 & 4: 12-15m stepped shift off persisting false cluster and scattered glitches do not evict or relocate', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const env = makeGpsEnv();
  let simEpoch = await lockAndStart(env, origin);

  // 16s burst at (0, 45)
  const badPt = metersToLatLon(0, 45, origin);
  for (let k = 0; k < 16; k++) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: simEpoch });
  }

  // 6 scattered single-fix glitches must not evict the active multi-fix cluster at (0, 45)
  for (const [gx, gy] of [[100, 0], [-100, 0], [0, -100], [80, 80], [-80, 80], [80, -80]]) {
    env.dev.advanceTime(500, 500);
    simEpoch += 500;
    const gll = metersToLatLon(gx, gy, origin);
    env.dev.gps.emitFix({ lat: gll.lat, lon: gll.lon, accuracy: 5, timestamp: simEpoch });
  }

  // Stepped shift of 14m to (14, 45) for 4s must still match the anchored cluster at (0, 45)
  const shiftedPt = metersToLatLon(14, 45, origin);
  for (let k = 0; k < 4; k++) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: shiftedPt.lat, lon: shiftedPt.lon, accuracy: 5, timestamp: simEpoch });
    assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 1,
      `Stepped shift off active rejected cluster must not relocate on fix ${k + 1}`);
  }
  env.cleanup();
});

test('VERIFIER-7C3E-REGRESSION-1: continuous drifting false bursts (0.5-2.0 m/s from 30m/45m) never escape rejected cluster', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  for (const [startY, speedMps, secs] of [[45, 0.5, 40], [45, 1.0, 40], [45, 2.0, 40], [30, 1.0, 30], [30, 2.0, 30]]) {
    const env = makeGpsEnv();
    let simEpoch = await lockAndStart(env, origin);
    for (let k = 1; k <= secs; k++) {
      env.dev.advanceTime(1000, 1000);
      simEpoch += 1000;
      const ll = metersToLatLon(k * speedMps, startY, origin);
      env.dev.gps.emitFix({ lat: ll.lat, lon: ll.lon, accuracy: 5, timestamp: simEpoch });
      const st = env.dev.getState();
      assert.ok(Math.hypot(st.player.x, st.player.y) < 1,
        `Drifting false burst (y=${startY}m, ${speedMps}m/s) relocated on fix ${k} to (${st.player.x.toFixed(2)}, ${st.player.y.toFixed(2)})`);
    }
    env.cleanup();
  }
});

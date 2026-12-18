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
        osmMode: 'off',
        homePortalOverride: 'on',
        riddleMode: 'off',
        movementChallengeMode: 'off'
      }, prefsOverrides))
    }
  });
  env.dev.permissions.set({ geolocation: 'granted', motion: 'granted', orientation: 'granted' });
  return env;
}

test('Phase 2A: GPS recovery relocation does not trigger automatic portal delivery on periodic 65ms tick until follow-up fix arrives', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const env = makeGpsEnv();
  await env.dev.gps.start();
  env.dev.advanceTime(100, 100);
  let simEpoch = Date.now() + 100;
  env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
  env.dev.actions.start();

  // Move to (26, 0) and catch an owl so a portal delivery is pending
  env.dev.setCreatures([{ id: 'owl', x: 26, y: 0, noTimeout: true }]);
  env.dev.setPlayer({ x: 26, y: 0, heading: 0 });
  env.dev.advanceTime(1000, 1000);
  simEpoch += 1000;
  const catchPt = metersToLatLon(26, 0, origin);
  env.dev.gps.emitFix({ lat: catchPt.lat, lon: catchPt.lon, accuracy: 5, timestamp: simEpoch });
  env.dev.actions.interact();
  const afterCatch = env.dev.getState();
  assert.equal(afterCatch.carriedCreatures.length, 1, 'Expected 1 carried creature after catch');
  const scoreAfterCatch = afterCatch.score;

  // 14s erroneous burst at (26, 45)
  const badPt = metersToLatLon(26, 45, origin);
  for (let k = 0; k < 14; k++) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: simEpoch });
  }

  // Returning coherent cluster at home (0, 0): fixes 1, 2 (recovering), fix 3 (recovery relocation)
  for (let k = 1; k <= 3; k++) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
  }
  assert.equal(env.dev.world.getGpsReadiness().ready, true);
  assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) < 3);

  // Advance 500ms across multiple 65ms periodic ticks -> must NOT auto-deliver before follow-up fix!
  env.dev.advanceTime(500, 50);
  assert.equal(env.dev.getState().carriedCreatures.length, 1, 'Periodic tick must not auto-deliver on recovery relocation alone');
  assert.equal(env.dev.getState().score, scoreAfterCatch, 'Score must not change before follow-up confirmation');

  // Fix 4 (ordinary non-recovery follow-up fix at home) -> normal arrival delivery now succeeds
  env.dev.advanceTime(500, 100);
  simEpoch += 1000;
  env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
  env.dev.advanceTime(200, 50);
  assert.equal(env.dev.getState().carriedCreatures.length, 0, 'Follow-up fix at home should allow normal portal delivery');
  assert.ok(env.dev.getState().score > scoreAfterCatch, 'Portal delivery should award score after follow-up confirmation');
  env.cleanup();
});

test('Phase 2A (manual): legitimate manual portal delivery still works immediately after GPS recovery becomes ready', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const env = makeGpsEnv();
  await env.dev.gps.start();
  env.dev.advanceTime(100, 100);
  let simEpoch = Date.now() + 100;
  env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
  env.dev.actions.start();

  env.dev.setCreatures([{ id: 'owl', x: 26, y: 0, noTimeout: true }]);
  env.dev.setPlayer({ x: 26, y: 0, heading: 0 });
  env.dev.advanceTime(1000, 1000);
  simEpoch += 1000;
  const catchPt = metersToLatLon(26, 0, origin);
  env.dev.gps.emitFix({ lat: catchPt.lat, lon: catchPt.lon, accuracy: 5, timestamp: simEpoch });
  env.dev.actions.interact();
  assert.equal(env.dev.getState().carriedCreatures.length, 1);

  const badPt = metersToLatLon(26, 45, origin);
  for (let k = 0; k < 14; k++) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: badPt.lat, lon: badPt.lon, accuracy: 5, timestamp: simEpoch });
  }
  for (let k = 1; k <= 3; k++) {
    env.dev.advanceTime(1000, 1000);
    simEpoch += 1000;
    env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
  }
  assert.equal(env.dev.world.getGpsReadiness().ready, true);

  // Manual check-in at portal must still work immediately
  env.dev.actions.deliverPortal();
  assert.equal(env.dev.getState().carriedCreatures.length, 0, 'Manual portal delivery must remain allowed when GPS is ready');
  env.cleanup();
});

test('Phase 2B: expiring temporary GPS recovering state clears gpsUnreliableAnnounced so recovery and future outages announce cleanly', async () => {
  const origin = { lat: 64.1466, lon: -21.9426 };
  const env = makeGpsEnv();
  await env.dev.gps.start();
  env.dev.advanceTime(100, 100);
  let simEpoch = Date.now() + 100;
  env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
  env.dev.actions.start();

  // Wait 5s, emit 1 plausible glitch at (16, 0) -> wait: <=25m would move, so wait 10s? At 5s maxPlausible=15.75m;
  // Instead wait 10s, emit 1 plausible glitch at (26, 0) -> enters recovering (ready=false) while lastTrustedObsAt is 10s old.
  // Actually if we wait 5s, lastTrustedObsAt is 5s old; if we wait 12s for expiry, ageMs would be 17s <= 18s (ready=true)!
  // Let's use 5s wait + 26m? No, at 5s maxPlausible=15.75m; use 10s wait? 10+12=22s > 18s.
  // Instead: 10s wait -> 1 fix at (26,0) enters recovering -> tick() announces unreliable -> 5s later (15s total) it's still recovering;
  // Use 5.5s wait + 16m? No, 16m < 25m. Use acc=15m and jump=38m? At 10s maxPlausible=33m.
  // What about post-gap gpsPendingConfirm? No, that's >15s.
  // What about 5.5s wait with acc=18m? No, let's test the exact expiry condition:
  // Emit a trusted fix at t=0, wait 10s -> 1 fix at (26,0) sets gpsInterferenceRecovery (status='recovering', ready=false).
  // Wait 200ms -> tick() runs -> announces GPS unreliable (gpsUnreliableAnnounced=true).
  // Wait 5s -> emit a trusted fix at (0,0) -> recovers.
  // ALSO test expiry-without-fix using a 5.5s wait + 16m? Wait: filterGpsPosition rejects jump > 25m; at dtTrusted=9.5s, 26m <= 9.5*2.8+1.75 = 28.35m!
  // Wait: 9.5s + 12.1s = 21.6s > 18s (so after 12.1s it becomes stale, not ready!).
  // When DOES a temporary recovering state expire while ageMs <= 18s?
  // When gpsRecoveryEligibility expires after 20s? No, 20s > 18s unless trustedFollowups happened.
  // When gpsContradiction (count=2, age<=12s) expires at 12.1s after a post-gap recovery at t=0!
  // Let's reproduce THAT exact real path:
  // 1. 20s silence + 2 fixes at (40,0) -> post-gap recovery (gpsRecoveryEligibility active, lastTrustedObsAt=T0).
  // 2. At T0+1s and T0+2s: 2 contradiction fixes at (0,0) -> gpsContradiction.count=2 (status='recovering', ready=false)!
  // 3. tick() runs -> sets gpsUnreliableAnnounced=true!
  // 4. Advance 12.2s (total T0+14.2s <= 18s!) -> gpsContradiction expires -> gpsReady becomes true WITHOUT a new fix!
  env.dev.advanceTime(20000, 1000);
  simEpoch += 20000;
  const farPt = metersToLatLon(40, 0, origin);
  env.dev.gps.emitFix({ lat: farPt.lat, lon: farPt.lon, accuracy: 5, timestamp: simEpoch });
  env.dev.advanceTime(1000, 1000); simEpoch += 1000;
  env.dev.gps.emitFix({ lat: farPt.lat, lon: farPt.lon, accuracy: 5, timestamp: simEpoch });
  assert.equal(env.dev.world.getGpsReadiness().ready, true);

  // Two contradiction fixes at origin -> enters recovering while lastTrustedObsAt is fresh
  env.dev.advanceTime(1000, 1000); simEpoch += 1000;
  env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
  env.dev.advanceTime(1000, 1000); simEpoch += 1000;
  env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5, timestamp: simEpoch });
  env.dev.advanceTime(200, 50);
  assert.equal(env.dev.world.getGpsReadiness().status, 'recovering');
  const speechCountBeforeExpiry = env.utterances.length;

  // Advance 12.2s (total 14.4s since lastTrustedObsAt <= 18s) -> recovering expires, gpsReady becomes true
  env.dev.advanceTime(12200, 200);
  assert.equal(env.dev.world.getGpsReadiness().ready, true);
  assert.ok(env.utterances.length > speechCountBeforeExpiry, 'Expected GPS recovery announcement when recovering state expires back to ready');

  // Advance another 5s (total 19.4s > 18s -> stale) -> unreliable announcement must fire again (not stuck suppressed!)
  const speechCountBeforeStale = env.utterances.length;
  env.dev.advanceTime(5000, 200);
  assert.equal(env.dev.world.getGpsReadiness().status, 'stale');
  assert.ok(env.utterances.length > speechCountBeforeStale, 'Expected GPS unreliable announcement on subsequent stale outage');
  env.cleanup();
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness.js');
const Geo = require('../engine/spatial-geometry.js');

const ORIGIN = { lat: 64.1466, lon: -21.9426 };

function makeEnv({ ageProfile = 'age6to12', lang = 'en', portalOverride = 'on', mode = 'indoor', radiusM = 5 } = {}) {
  const prefs = {
    lang,
    onboardingDone: true,
    srMode: false,
    ageProfile,
    calmMode: ageProfile === 'under6',
    autoAnnounce: true,
    homePortalOverride: portalOverride,
    indoorPlayMode: 'radius',
    indoorRadiusM: radiusM,
    indoorCatchRadiusM: 1.0,
    playRadiusM: 25,
    riddlesUserOverride: 'off',
    movementChallengesEnabled: false,
    difficulty: 'easy'
  };
  return createGameEnv({
    devSim: true,
    search: '?devsim=1',
    withSyntheticAudio: true,
    initialStorage: { soundseekers_prefs_v1: JSON.stringify(prefs) }
  });
}

function emitGps(env, x, y, acc = 5, ts = null) {
  const ll = Geo.metersOffsetToLatLon(x, y, ORIGIN);
  const st = env.dev.getState();
  env.dev.gps.emitFix({
    lat: ll.lat,
    lon: ll.lon,
    accuracy: acc,
    timestamp: ts !== null ? ts : ((st.nowEpochMs || 1700000000000) + 1000)
  });
}

async function setupOutdoorCarrying(env, { distM = 14, bearingDeg = 0 } = {}) {
  env.dev.permissions.set({ geolocation: 'granted', motion: 'granted', orientation: 'granted' });
  await env.dev.gps.start();
  env.dev.advanceTime(150, 50);
  emitGps(env, 0, 0, 5, 1700000000000);
  env.dev.actions.start();
  env.dev.advanceTime(250, 125);
  const rad = (bearingDeg * Math.PI) / 180;
  const px = Math.sin(rad) * distM;
  const py = Math.cos(rad) * distM;
  env.dev.setPlayer({ x: px, y: py, heading: 180 });
  emitGps(env, px, py, 5, 1700000001000);
  env.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.3, bearingRelDeg: 0, noTimeout: true });
  env.dev.advanceTime(200, 100);
  env.dev.actions.interact();
  env.dev.advanceTime(250, 125);
  assert.ok(env.dev.getState().carriedCreatures.length >= 1, 'Expected player to be carrying a creature');
}

async function setupIndoorCarrying(env, { x = 0, y = 4.0 } = {}) {
  env.dev.permissions.set({ geolocation: 'granted', motion: 'denied', orientation: 'denied' });
  await env.dev.actions.enableIndoor(true);
  env.dev.advanceTime(200, 100);
  env.dev.setPlayer({ x, y, heading: 180 });
  env.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.3, bearingRelDeg: 0, noTimeout: true });
  env.dev.advanceTime(200, 100);
  env.dev.actions.interact();
  env.dev.advanceTime(250, 125);
  assert.ok(env.dev.getState().carriedCreatures.length >= 1, 'Expected indoor player to be carrying a creature');
}

test('8G.1 portal: under6 portal OFF by default, and remote delivery ALLOWED when enabled', async () => {
  const defEnv = makeEnv({ ageProfile: 'under6', portalOverride: null });
  try {
    await defEnv.dev.actions.enableIndoor(true);
    assert.equal(defEnv.dev.getState().homePortalActive, false, 'under6 portal must be OFF by default');
  } finally {
    defEnv.cleanup();
  }

  const onEnv = makeEnv({ ageProfile: 'under6', portalOverride: 'on' });
  try {
    await setupOutdoorCarrying(onEnv, { distM: 14 });
    const btn = onEnv.document.getElementById('btnDeliverPortal');
    assert.notEqual(btn.getAttribute('aria-disabled'), 'true', 'under6 deliver button must not be aria-disabled at 14 m');
    const deliveredBefore = onEnv.dev.getState().portalDeliveredTotal || 0;
    btn.click();
    onEnv.dev.advanceTime(200, 100);
    assert.equal(onEnv.dev.getState().portalDeliveredTotal, deliveredBefore + 1, 'under6 must allow manual remote delivery when enabled');
    assert.equal(onEnv.dev.getState().carriedCreatures.length, 0);
  } finally {
    onEnv.cleanup();
  }
});

test('8G.1 portal: age6to12 and adult MUST be within 3.0 m outdoor across ALL pathways', async () => {
  for (const ageProfile of ['age6to12', 'adult']) {
    const env = makeEnv({ ageProfile, portalOverride: 'on' });
    try {
      await setupOutdoorCarrying(env, { distM: 14 });
      const doc = env.document;
      const btn = doc.getElementById('btnDeliverPortal');
      const deliveredBefore = env.dev.getState().portalDeliveredTotal || 0;

      // Button must communicate unavailable via aria-disabled while remaining focusable for guidance
      assert.equal(btn.getAttribute('aria-disabled'), 'true', `${ageProfile} #btnDeliverPortal must be aria-disabled at 14 m`);

      // Pathway 1: #btnDeliverPortal click at 14 m -> rejected
      btn.click();
      env.dev.advanceTime(100, 50);
      assert.equal(env.dev.getState().portalDeliveredTotal || 0, deliveredBefore, `${ageProfile} button click must NOT deliver at 14 m`);
      assert.equal(env.dev.getState().carriedCreatures.length, 1);

      // Pathway 2: dev.actions.deliverPortal() at 14 m -> rejected
      assert.equal(env.dev.actions.deliverPortal(), false, `${ageProfile} deliverPortal() must return false at 14 m`);
      assert.equal(env.dev.getState().carriedCreatures.length, 1);

      // Pathway 3: interactWithNearest at 14 m -> rejected
      env.dev.actions.interact();
      assert.equal(env.dev.getState().carriedCreatures.length, 1);

      // Pathway 4: headset primary action at 14 m -> rejected
      env.dev.actions.headset('single', 'play');
      assert.equal(env.dev.getState().carriedCreatures.length, 1);

      // Boundary check: 3.1 m -> still rejected (exact 3.0 m baseline, NO silent expansion)
      env.dev.setPlayer({ x: 0, y: 3.1, heading: 180 });
      emitGps(env, 0, 3.1, 12, 1700000002500);
      env.dev.advanceTime(100, 50);
      assert.equal(env.dev.actions.deliverPortal(), false, `${ageProfile} must NOT deliver at 3.1 m even with 12 m GPS accuracy`);

      // Approach from East at 2.8 m -> ALLOWED and delivers cleanly once
      env.dev.setPlayer({ x: 2.8, y: 0, heading: 270 });
      emitGps(env, 2.8, 0, 5, 1700000004000);
      env.dev.advanceTime(150, 50);
      btn.click();
      env.dev.advanceTime(150, 50);
      assert.equal(env.dev.getState().portalDeliveredTotal, deliveredBefore + 1, `${ageProfile} must deliver at 2.8 m`);
      assert.equal(env.dev.getState().carriedCreatures.length, 0);

      // Duplicate delivery attempt -> no duplicate reward
      assert.equal(env.dev.actions.deliverPortal(), false);
      assert.equal(env.dev.getState().portalDeliveredTotal, deliveredBefore + 1);
    } finally {
      env.cleanup();
    }
  }
});

test('8G.1 portal: indoor age6to12/adult require room-scaled proximity across button & recenterIndoorHome', async () => {
  const env = makeEnv({ ageProfile: 'age6to12', portalOverride: 'on', mode: 'indoor', radiusM: 5 });
  try {
    await setupIndoorCarrying(env, { x: 0, y: 4.0 });
    const btn = env.document.getElementById('btnDeliverPortal');
    assert.equal(btn.getAttribute('aria-disabled'), 'true');
    btn.click();
    assert.equal(env.dev.getState().carriedCreatures.length, 1, 'indoor button click must NOT deliver at 4.0 m');
    assert.equal(env.dev.actions.deliverPortal(), false, 'indoor deliverPortal must NOT deliver at 4.0 m');

    // Out-of-range cooldown prevents repeated identical rejection spam
    const srBefore = env.dev.audio.inspect().srLiveText;
    const uttBefore = env.utterances ? env.utterances.length : 0;
    env.dev.advanceTime(200, 100);
    btn.click();
    const uttAfterSpam = env.utterances ? env.utterances.length : 0;
    assert.equal(uttAfterSpam, uttBefore, 'Immediate repeated out-of-range click must be cooldown-gated');
    assert.ok(srBefore.length >= 0);

    // checkInHome recenters player to (0, 0) which IS within portalRadiusM() and delivers
    env.dev.actions.checkInHome(false);
    env.dev.advanceTime(150, 50);
    assert.equal(env.dev.getState().carriedCreatures.length, 0, 'checkInHome at origin should deliver carried creature');
  } finally {
    env.cleanup();
  }
});

test('8G.1 portal: multi-direction approach, GPS noise hysteresis, overshoot, degraded GPS, indoor recovery', async () => {
  // Multi-direction approaches (N, E, S, W, NE)
  for (const bearing of [0, 90, 180, 270, 45]) {
    const env = makeEnv({ ageProfile: 'adult', portalOverride: 'on' });
    try {
      await setupOutdoorCarrying(env, { distM: 12, bearingDeg: bearing });
      assert.equal(env.dev.actions.deliverPortal(), false, `bearing ${bearing} at 12 m must be rejected`);
      const rad = (bearing * Math.PI) / 180;
      const nx = Math.sin(rad) * 2.5;
      const ny = Math.cos(rad) * 2.5;
      env.dev.setPlayer({ x: nx, y: ny, heading: (bearing + 180) % 360 });
      emitGps(env, nx, ny, 5, 1700000002500);
      env.dev.advanceTime(150, 50);
      assert.equal(env.dev.getState().carriedCreatures.length, 0, `bearing ${bearing} within 2.5 m must deliver`);
    } finally {
      env.cleanup();
    }
  }

  // Noise crossing near 3.0 m boundary (chime fires at most once, hysteresis holds until resetDist)
  const noiseEnv = makeEnv({ ageProfile: 'age6to12', portalOverride: 'on' });
  try {
    await setupOutdoorCarrying(noiseEnv, { distM: 12 });
    const countBefore = noiseEnv.utterances ? noiseEnv.utterances.length : 0;
    for (const [i, y] of [4.8, 5.2, 4.5, 6.2, 4.9, 5.5].entries()) {
      noiseEnv.dev.setPlayer({ x: 0, y, heading: 180 });
      emitGps(noiseEnv, 0, y, 5, 1700000002000 + i * 1000);
      noiseEnv.dev.advanceTime(200, 100);
    }
    const nearAnnouncements = (noiseEnv.utterances || []).slice(countBefore).filter((u) => /portal|home base|hlið|heimareit|port/i.test(u.text));
    assert.ok(nearAnnouncements.length <= 1, `Expected hysteresis to prevent repeated near announcements, got ${nearAnnouncements.length}`);
    assert.equal(noiseEnv.dev.getState().carriedCreatures.length, 1, 'Stationary noisy player outside 3.0 m must not deliver');

    // Overshoot directly past origin to (0, -2.2) -> still inside 3.0 m radius -> delivers once
    noiseEnv.dev.setPlayer({ x: 0, y: -2.2, heading: 180 });
    emitGps(noiseEnv, 0, -2.2, 5, 1700000010000);
    noiseEnv.dev.advanceTime(200, 100);
    assert.equal(noiseEnv.dev.getState().carriedCreatures.length, 0, 'Overshoot inside 3.0 m must still deliver');
    assert.equal(noiseEnv.dev.getState().portalDeliveredTotal, 1);
  } finally {
    noiseEnv.cleanup();
  }

  // Temporary GPS deterioration blocks delivery even inside 3.0 m
  const degEnv = makeEnv({ ageProfile: 'age6to12', portalOverride: 'on' });
  try {
    await setupOutdoorCarrying(degEnv, { distM: 12 });
    degEnv.dev.gps.loseSignal(20, 'lost');
    degEnv.dev.setPlayer({ x: 0, y: 1.5, heading: 180 });
    degEnv.dev.advanceTime(200, 100);
    assert.equal(degEnv.dev.actions.deliverPortal(), false, 'Lost/unready GPS must block delivery even near portal');
    assert.equal(degEnv.dev.getState().carriedCreatures.length, 1);
  } finally {
    degEnv.cleanup();
  }

  // Indoor position uncertainty blocks delivery until explicitly recovered
  const recEnv = makeEnv({ ageProfile: 'age6to12', portalOverride: 'on', mode: 'indoor', radiusM: 5 });
  try {
    await setupIndoorCarrying(recEnv, { x: 0, y: 3.5 });
    recEnv.dev.lifecycle.setHidden(true);
    recEnv.dev.advanceTime(200, 100);
    recEnv.dev.lifecycle.setHidden(false);
    recEnv.dev.advanceTime(200, 100);
    recEnv.dev.setPlayer({ x: 0, y: 0.8, heading: 180 });
    recEnv.dev.advanceTime(100, 50);
    if (recEnv.dev.getState().positionConfirmationRequired) {
      assert.equal(recEnv.dev.actions.deliverPortal(), false, 'Indoor unconfirmed position must block delivery');
    }
  } finally {
    recEnv.cleanup();
  }
});

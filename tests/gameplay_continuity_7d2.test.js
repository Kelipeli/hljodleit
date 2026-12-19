'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const repoRoot = path.resolve(__dirname, '..');
const { createGameEnv } = require('./dom_harness.js');
const AudioWorld = require(path.join(repoRoot, 'engine', 'audio-world.js'));
const Geo = require(path.join(repoRoot, 'engine', 'spatial-geometry.js'));

function makeRng(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function flush(ms = 20) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function prefsStorage(overrides = {}, extra = {}) {
  return Object.assign({
    soundseekers_prefs_v1: JSON.stringify(Object.assign({
      schemaVersion: 3,
      lang: 'en',
      mode: 'indoor',
      onboardingDone: true,
      hasPlayedIndoorBefore: true,
      introHuntCompleted: true,
      indoorPlayMode: 'radius',
      indoorRadiusM: 5.0,
      indoorCatchRadiusM: 1.0,
      ageProfile: 'age6to12',
      difficulty: 'easy',
      activeCountPref: 'auto',
      homePortalOverride: 'off',
      riddlesUserOverride: 'off',
      movementChallengesEnabled: false,
      safeSpots: []
    }, overrides))
  }, extra);
}

function advanceIndoorRest(env, totalMs, stepMs = 500) {
  const ticks = Math.ceil(totalMs / stepMs);
  for (let i = 0; i < ticks; i++) {
    env.dev.advanceTime(stepMs, 500);
    env.dev.sensors.setCompass(0);
    const ev = new env.window.Event('devicemotion');
    ev.accelerationIncludingGravity = { x: 0, y: 0, z: 9.81 };
    ev.acceleration = { x: 0, y: 0, z: 0 };
    ev.rotationRate = { alpha: 0, beta: 0, gamma: 0 };
    env.window.dispatchEvent(ev);
  }
}

function makeOverpassRect(origin, x1, y1, x2, y2, tags, id = 1) {
  const pts = [
    Geo.metersOffsetToLatLon(x1, y1, origin),
    Geo.metersOffsetToLatLon(x2, y1, origin),
    Geo.metersOffsetToLatLon(x2, y2, origin),
    Geo.metersOffsetToLatLon(x1, y2, origin),
    Geo.metersOffsetToLatLon(x1, y1, origin)
  ];
  return { type: 'way', id, tags, geometry: pts.map((p) => ({ lat: p.lat, lon: p.lon })) };
}

function makeOverpassLine(origin, coords, tags, id = 2) {
  return {
    type: 'way',
    id,
    tags,
    geometry: coords.map(([x, y]) => {
      const p = Geo.metersOffsetToLatLon(x, y, origin);
      return { lat: p.lat, lon: p.lon };
    })
  };
}

describe('SoundSeekers 2.0 Assignment 7D.2 — Creature Placement & Gameplay Continuity', () => {
  it('7D2-CHARLIE-C1: failed pending respawn is retried and recovers cleanly once placement becomes valid', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: prefsStorage({ indoorRadiusM: 5.0, activeCountPref: '1', homePortalOverride: 'off' })
    });
    try {
      await env.dev.actions.enableIndoor(true);
      await flush(15);
      const st0 = env.dev.getState();
      assert.equal(st0.targets.filter((t) => !t.found).length, 1);

      // Catch the sole target, then block placement with a disjoint safe spot via real UI
      const tg = st0.targets[0];
      env.dev.setPlayer({ x: tg.x, y: tg.y, heading: 0 });
      env.document.getElementById('btnInteract').click();
      await flush(10);
      assert.equal(env.dev.getState().targets.filter((t) => !t.found).length, 0);
      assert.equal(env.dev.getState().pendingRespawns.length, 1);

      // Add a disjoint safe spot far outside the 5m room
      env.dev.setPlayer({ x: 50, y: 50, heading: 0 });
      env.document.getElementById('btnAddSafeSpot').click();
      await flush(5);
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });

      advanceIndoorRest(env, 8000, 500);
      // Clear safe spots — game must recover cleanly rather than staying running with 0 targets & 0 pending
      env.document.getElementById('btnClearSafeSpots').click();
      await flush(5);
      advanceIndoorRest(env, 10000, 500);

      const stAfter = env.dev.getState();
      assert.ok(
        stAfter.targets.filter((t) => !t.found).length >= 1,
        `Expected active creature after clearing safe spot, got running=${stAfter.running} active=${stAfter.targets.filter((t) => !t.found).length} pending=${stAfter.pendingRespawns.length}`
      );
    } finally {
      env.cleanup();
    }
  });

  it('7D2-CHARLIE-C2: attemptAudioRecovery unblocks when 0 active targets exist but pendingRespawns > 0', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: prefsStorage({ indoorRadiusM: 5.0, activeCountPref: '1', homePortalOverride: 'off' })
    });
    try {
      await env.dev.actions.enableIndoor(true);
      await flush(15);
      const tg = env.dev.getState().targets[0];
      env.dev.setPlayer({ x: tg.x, y: tg.y, heading: 0 });
      env.document.getElementById('btnInteract').click();
      await flush(5);
      assert.equal(env.dev.getState().targets.filter((t) => !t.found).length, 0);

      env.dev.lifecycle.interruptAudio();
      env.dev.advanceTime(250, 250);
      await flush(15);
      // Resume audio context and click Retry — must dismiss recovery when respawn is pending
      await env.dev.lifecycle.resumeAudio();
      env.document.getElementById('btnAudioRecoveryRetry').click();
      await flush(30);
      assert.equal(env.dev.getState().audioRecoveryOpen, false, 'Audio recovery must clear when respawn is pending and audio context is healthy');
      advanceIndoorRest(env, 5000, 500);
      assert.ok(env.dev.getState().targets.filter((t) => !t.found).length >= 1, 'Pending respawn must spawn after audio recovery clears');
    } finally {
      env.cleanup();
    }
  });

  it('7D2-CHARLIE-C3: increasing ageProfile mid-portal-carry does not strand deferredPortalRespawn', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: prefsStorage({
        mode: 'sim',
        ageProfile: 'under6',
        homePortalOverride: 'on'
      })
    });
    try {
      env.dev.actions.enableSim();
      env.dev.actions.start();
      await flush(15);
      const tg = env.dev.getState().targets[0];
      env.dev.setPlayer({ x: tg.x, y: tg.y, heading: 0 });
      env.document.getElementById('btnInteract').click();
      await flush(10);
      assert.equal(env.dev.getState().carriedCreatures.length, 1);

      const ageSel = env.document.getElementById('ageProfileSelect');
      ageSel.value = 'age6to12';
      ageSel.dispatchEvent(new env.window.Event('change'));
      await flush(10);
      for (let i = 0; i < 16; i++) env.dev.advanceTime(250, 250);
      const st = env.dev.getState();
      assert.ok(
        st.targets.filter((t) => !t.found).length >= 1,
        `Expected active creature after cap increase mid-carry, got active=${st.targets.filter((t) => !t.found).length}`
      );
      assert.equal(st.carriedCreatures.length, 1, 'Carried creature must be preserved');
    } finally {
      env.cleanup();
    }
  });

  it('7D2-CHARLIE-H1: outdoor spawnParkTargets failure stops cleanly instead of running empty', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: prefsStorage({ mode: 'gps', outdoorAreaMode: 'radius', osmMode: 'paths_only' })
    });
    try {
      env.dev.permissions.set({ geolocation: 'granted' });
      env.dev.world.setNetworkMode('online');
      await env.dev.actions.enableGps();
      env.dev.actions.start();
      const origin = { lat: 55.6761, lon: 12.5683 };
      env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5 });
      await flush(10);
      await env.dev.world.loadMockOsm({
        elements: [makeOverpassRect(origin, -100, -100, 100, 100, { building: 'yes' }, 1)]
      }, origin);
      env.document.getElementById('btnRespawn').click();
      await flush(10);
      const st = env.dev.getState();
      assert.equal(st.targets.length, 0);
      assert.equal(st.running, false, 'Outdoor hunt must not stay running with 0 targets and no recovery');
    } finally {
      env.cleanup();
    }
  });

  it('7D2-CHARLIE-H2: setGameRunning(true) aborts cleanly when indoor placement fails', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: prefsStorage({
        indoorPlayMode: 'room',
        savedIndoorRoom: { name: 'tiny', widthM: 1.5, lengthM: 1.5 },
        indoorCatchRadiusM: 1.0
      })
    });
    try {
      await env.dev.actions.enableIndoor(false);
      await flush(10);
      env.dev.actions.start();
      await flush(10);
      const st = env.dev.getState();
      assert.equal(st.running, false, 'Invalid 1.5x1.5 room with capR=1.0 must not start running');
      assert.equal(st.targets.filter((t) => !t.found).length, 0);
    } finally {
      env.cleanup();
    }
  });

  it('7D2-ALPHA-F1: startTutorial respects narrow room walls and safeSpots', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: prefsStorage({
        indoorPlayMode: 'room',
        savedIndoorRoom: { name: 'narrow', widthM: 1.5, lengthM: 3.0 },
        indoorCatchRadiusM: 1.0
      })
    });
    try {
      env.window.confirm = () => true;
      env.dev.actions.startTutorial();
      await flush(15);
      const tg = env.dev.getState().targets[0];
      assert.ok(tg, 'Expected tutorial target inside valid 1.5x3.0 room');
      assert.ok(Math.abs(tg.x) <= 0.75 * 0.90 + 1e-6, `Tutorial x=${tg.x} escaped 1.5m room safe bound`);
      assert.ok(Math.abs(tg.y) <= 1.5 * 0.90 + 1e-6, `Tutorial y=${tg.y} escaped 3.0m room safe bound`);
    } finally {
      env.cleanup();
    }

    const envSpot = createGameEnv({
      devSim: true,
      initialStorage: prefsStorage({
        indoorPlayMode: 'room',
        savedIndoorRoom: { name: 'spot', widthM: 5.0, lengthM: 5.0 },
        safeSpots: [{ id: 'w', name: 'west', x: -2.0, y: 0, radius: 0.5 }]
      })
    });
    try {
      envSpot.window.confirm = () => true;
      envSpot.dev.actions.startTutorial();
      await flush(15);
      const tg = envSpot.dev.getState().targets[0];
      assert.ok(tg, 'Expected tutorial target in safe spot');
      assert.ok(Math.hypot(tg.x + 2.0, tg.y) <= 0.5 + 1e-6, `Tutorial target (${tg.x}, ${tg.y}) ignored safeSpot`);
    } finally {
      envSpot.cleanup();
    }
  });

  it('7D2-ALPHA-F2: loadSavedRoute in indoor mode rejects out-of-bounds routes and preserves prefs', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: prefsStorage(
        { indoorRadiusM: 2.0, safeSpots: [] },
        {
          soundseekers_routes_v1: JSON.stringify([{
            name: 'BigRoute',
            mode: 'indoor',
            radius: 12,
            safeSpots: [{ id: 's1', name: 'Foreign', x: 0, y: 0, radius: 2 }],
            targets: [{ id: 'owl', x: 10, y: 0 }]
          }])
        }
      )
    });
    try {
      await env.dev.actions.enableIndoor(false);
      await flush(10);
      const loadBtns = env.document.getElementById('routeList').querySelectorAll('button');
      assert.ok(loadBtns.length >= 1, 'Expected Load button for saved route');
      loadBtns[0].click();
      await flush(10);
      const st = env.dev.getState();
      assert.equal(st.indoorRadiusM, 2.0, 'Indoor radius must not be silently overwritten by saved route');
      assert.equal(st.safeSpots.length, 0, 'Indoor safeSpots must not be silently overwritten by saved route');
      assert.ok(st.targets.length > 0 && st.targets.every((t) => Math.hypot(t.x, t.y) <= 2.0 + 1e-6), 'Existing targets must remain and stay inside 2.0m circle');
    } finally {
      env.cleanup();
    }
  });

  it('7D2-ALPHA-F3: computeSpreadPositions & pickScurryPosition avoid immediate catches when valid space exists', () => {
    const rng = makeRng(12345);
    const room = { halfW: 1.25, halfL: 1.25, widthM: 2.5, lengthM: 2.5 };
    const capR = 1.0;
    const protocol = AudioWorld.computeSpreadProtocol({ radiusM: 1.25, count: 2, captureRadiusM: capR, isIndoor: true });
    let imm = 0;
    for (let i = 0; i < 60; i++) {
      const pts = AudioWorld.computeSpreadPositions(2, { x: 0, y: 0 }, protocol, {
        isIndoor: true,
        indoorRoom: room,
        playerPos: { x: 0, y: 0 },
        captureRadiusM: capR,
        rand: rng
      });
      for (const p of pts) {
        if (Math.hypot(p.x, p.y) <= capR) imm++;
      }
    }
    assert.equal(imm, 0, `Expected 0 avoidable immediate catches in 2.5x2.5 room (capR=1.0), got ${imm}`);

    let scurryImm = 0;
    for (let i = 0; i < 60; i++) {
      const pt = AudioWorld.pickScurryPosition([], protocol, {
        isIndoor: true,
        indoorRoom: room,
        playerPos: { x: 0, y: 0 },
        homeCenter: { x: 0, y: 0 },
        captureRadiusM: capR,
        activeRadiusM: 1.25,
        rand: rng
      });
      if (pt && Math.hypot(pt.x, pt.y) <= capR) scurryImm++;
    }
    assert.equal(scurryImm, 0, `Expected 0 avoidable immediate scurry catches in 2.5x2.5 room, got ${scurryImm}`);
  });

  it('7D2-BRAVO-01: loading saved custom zone before first GPS fix does not deadlock real fixes far away', async () => {
    const zone = {
      id: 'z-far',
      name: 'FarZone',
      home: { lat: 64.15, lon: -21.95 },
      corners: [
        { lat: 64.1500, lon: -21.9500 },
        { lat: 64.1500, lon: -21.9495 },
        { lat: 64.1504, lon: -21.9495 },
        { lat: 64.1504, lon: -21.9500 }
      ]
    };
    const env = createGameEnv({
      devSim: true,
      initialStorage: prefsStorage(
        { mode: 'gps', outdoorAreaMode: 'custom', activeCustomZoneId: 'z-far' },
        { soundseekers_custom_zones_v1: JSON.stringify([zone]) }
      )
    });
    try {
      env.dev.permissions.set({ geolocation: 'granted' });
      env.dev.world.setNetworkMode('offline');
      await env.dev.actions.enableGps();
      env.dev.actions.start();
      await flush(15);
      // Supply valid GPS fix 5 km away
      env.dev.gps.emitFix({ lat: 64.19, lon: -21.95, accuracy: 5 });
      env.dev.advanceTime(1000, 1000);
      env.dev.gps.emitFix({ lat: 64.19, lon: -21.95, accuracy: 5 });
      env.dev.advanceTime(1000, 1000);
      env.dev.gps.emitFix({ lat: 64.19, lon: -21.95, accuracy: 5 });
      await flush(10);
      const st = env.dev.getState();
      assert.equal(env.dev.world.getGpsReadiness().ready, true, `Real GPS fix 5km away must lock instead of staying deadlocked (${JSON.stringify(env.dev.world.getGpsReadiness())})`);
    } finally {
      env.cleanup();
    }
  });

  it('7D2-BRAVO-02: shrinking outdoor radiusSlider does not drag targets into hazards', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: prefsStorage({ mode: 'gps', outdoorAreaMode: 'radius', playRadiusM: 60, osmMode: 'parks_paths' })
    });
    try {
      env.dev.permissions.set({ geolocation: 'granted' });
      env.dev.world.setNetworkMode('online');
      await env.dev.actions.enableGps();
      env.dev.actions.start();
      const origin = { lat: 55.6761, lon: 12.5683 };
      env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5 });
      await flush(10);
      await env.dev.world.loadMockOsm({
        elements: [makeOverpassRect(origin, 10, -30, 25, 30, { natural: 'water' }, 10)]
      }, origin);
      env.dev.moveCreature(0, { x: 48, y: 0 });
      const slider = env.document.getElementById('radiusSlider');
      slider.value = '20';
      slider.dispatchEvent(new env.window.Event('input'));
      slider.dispatchEvent(new env.window.Event('change'));
      await flush(10);
      const tg = env.dev.getState().targets[0];
      assert.ok(tg, 'Target should remain or respawn safely');
      assert.equal(Geo.pointInPolygon(tg.x, tg.y, [{ x: 10, y: -30 }, { x: 25, y: -30 }, { x: 25, y: 30 }, { x: 10, y: 30 }]), false, 'Target must not be dragged into a water hazard');
    } finally {
      env.cleanup();
    }
  });

  it('7D2-BRAVO-03-04-ECHO: osmMode=off sets active=false and forSpawn rejects barriers', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: prefsStorage({ mode: 'gps', outdoorAreaMode: 'radius', osmMode: 'parks_paths' })
    });
    try {
      env.dev.permissions.set({ geolocation: 'granted' });
      env.dev.world.setNetworkMode('online');
      await env.dev.actions.enableGps();
      env.dev.actions.start();
      const origin = { lat: 55.6761, lon: 12.5683 };
      env.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5 });
      await flush(10);
      await env.dev.world.loadMockOsm({
        elements: [makeOverpassLine(origin, [[-10, 0], [10, 0]], { highway: 'footway' }, 20)]
      }, origin);
      const sel = env.document.getElementById('osmModeSelect');
      sel.value = 'off';
      sel.dispatchEvent(new env.window.Event('change'));
      await flush(5);
      assert.equal(env.dev.getState().osm.active, false, 'osm.active must be false when osm.mode is off');
    } finally {
      env.cleanup();
    }

    const barrierSafe = Geo.evaluateOsmPointSafety(10, 0, {
      useOsm: true,
      forSpawn: true,
      refPt: { x: 0, y: 0 },
      requireParkOrPath: false,
      osm: {
        active: true,
        mode: 'parks_paths',
        hazards: [],
        streetLines: [],
        majorStreetLines: [],
        barrierLines: [[{ x: 5, y: -10 }, { x: 5, y: 10 }]],
        stairPaths: [],
        parks: [],
        paths: []
      }
    });
    assert.equal(barrierSafe, false, 'forSpawn must reject targets across a barrierLine');
  });

  it('7D2-DELTA-01-02-04-12: cold-start lure, audio recovery block, room clamp direction, and Danish typo', async () => {
    const envCold = createGameEnv({
      devSim: true,
      initialStorage: prefsStorage({ indoorRadiusM: 5.0, activeCountPref: '1', homePortalOverride: 'off' })
    });
    try {
      await envCold.dev.actions.enableIndoor(true);
      await flush(10);
      envCold.dev.moveCreature(0, { x: 0, y: 3.5 });
      envCold.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      const ok = envCold.dev.actions.beckon();
      assert.equal(ok, true, 'First button lure at t < 1800ms must succeed');
      assert.ok(envCold.dev.getState().targets[0].y < 3.5);
    } finally {
      envCold.cleanup();
    }

    const envClamp = createGameEnv({
      devSim: true,
      initialStorage: prefsStorage({
        indoorPlayMode: 'room',
        savedIndoorRoom: { name: 'wide', widthM: 4.2, lengthM: 4.2 },
        indoorCatchRadiusM: 1.0,
        activeCountPref: '1'
      })
    });
    try {
      await envClamp.dev.actions.enableIndoor(true);
      await flush(10);
      envClamp.dev.moveCreature(0, { x: 1.869, y: 0 });
      envClamp.dev.setPlayer({ x: 3.6, y: 0, heading: 270 });
      envClamp.dev.advanceTime(2500, 500);
      const beforeD = Math.hypot(envClamp.dev.getState().targets[0].x - 3.6, envClamp.dev.getState().targets[0].y);
      const moved = envClamp.dev.actions.beckon();
      const afterD = Math.hypot(envClamp.dev.getState().targets[0].x - 3.6, envClamp.dev.getState().targets[0].y);
      assert.ok(afterD <= beforeD + 1e-6, `Lure pushed creature AWAY from drifted player: before=${beforeD.toFixed(3)} after=${afterD.toFixed(3)} moved=${moved}`);
    } finally {
      envClamp.cleanup();
    }

    const envDa = createGameEnv({
      devSim: true,
      initialStorage: prefsStorage({ lang: 'da', ageProfile: 'adult', activeCountPref: '1', homePortalOverride: 'off' })
    });
    try {
      await envDa.dev.actions.enableIndoor(true);
      await flush(10);
      envDa.dev.moveCreature(0, { x: 0, y: 2.0 });
      envDa.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      envDa.dev.advanceTime(2500, 500);
      envDa.dev.actions.beckon();
      const tg = envDa.dev.getState().targets[0];
      envDa.dev.setPlayer({ x: tg.x, y: tg.y, heading: 0 });
      envDa.document.getElementById('btnInteract').click();
      await flush(10);
      const i18nSrc = require('node:fs').readFileSync(path.join(repoRoot, 'game', 'i18n.js'), 'utf8');
      assert.ok(i18nSrc.includes("adultCatchToastAssisted: 'Hjulpen redning'"), 'Danish i18n must spell Hjulpen redning');
      assert.ok(!i18nSrc.includes('Hjulpne redning'), 'Danish typo Hjulpne redning must be removed');
    } finally {
      envDa.cleanup();
    }
  });

  it('7D2-FOXTROT-01..07: invalid tutorial/catch-slider, radius shrink full-hazard drop, aria-disabled beckon, and outdoor_circ_10m clearance', async () => {
    // FOX-02: startTutorial rejects invalid 1.5x1.5 room (capR=1.0)
    const envTut = createGameEnv({
      devSim: true,
      initialStorage: prefsStorage({
        indoorPlayMode: 'room',
        savedIndoorRoom: { name: 'tiny', widthM: 1.5, lengthM: 1.5 },
        indoorCatchRadiusM: 1.0
      })
    });
    try {
      envTut.window.confirm = () => true;
      envTut.dev.actions.startTutorial();
      await flush(10);
      assert.equal(envTut.dev.getState().tutorialStep, 0, 'Invalid 1.5x1.5 room must not enter tutorial');
      assert.equal(envTut.dev.getState().running, false);
    } finally {
      envTut.cleanup();
    }

    // FOX-05: raising indoorCatchSlider past room validity enters recovery
    const envCatch = createGameEnv({
      devSim: true,
      initialStorage: prefsStorage({
        indoorPlayMode: 'room',
        savedIndoorRoom: { name: 'small', widthM: 2.0, lengthM: 2.0 },
        indoorCatchRadiusM: 0.8
      })
    });
    try {
      await envCatch.dev.actions.enableIndoor(true);
      await flush(10);
      const sl = envCatch.document.getElementById('indoorCatchSlider');
      sl.value = '1.5';
      sl.dispatchEvent(new envCatch.window.Event('input'));
      sl.dispatchEvent(new envCatch.window.Event('change'));
      await flush(10);
      assert.equal(envCatch.dev.getState().running, false, 'Raising catch radius past 2.0x2.0 validity must stop cleanly');
    } finally {
      envCatch.cleanup();
    }

    // FOX-07: clicking #btnBeckon while aria-disabled="true" (inside capR) does not catch
    const envAria = createGameEnv({
      devSim: true,
      initialStorage: prefsStorage({ indoorRadiusM: 5.0, activeCountPref: '1', homePortalOverride: 'off' })
    });
    try {
      await envAria.dev.actions.enableIndoor(true);
      await flush(10);
      envAria.dev.moveCreature(0, { x: 0, y: 0.7 });
      envAria.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      const btn = envAria.document.getElementById('btnBeckon');
      assert.equal(btn.getAttribute('aria-disabled'), 'true');
      const catchesBefore = envAria.dev.getState().catchesTotal;
      btn.click();
      await flush(10);
      assert.equal(envAria.dev.getState().catchesTotal, catchesBefore, 'aria-disabled btnBeckon click must not silently catch');
    } finally {
      envAria.cleanup();
    }

    // FOX-01: shrinking outdoor radiusSlider into all-hazard circle drops target & stops instead of placing in water
    const envRad = createGameEnv({
      devSim: true,
      initialStorage: prefsStorage({ mode: 'gps', outdoorAreaMode: 'radius', playRadiusM: 60, osmMode: 'parks_paths' })
    });
    try {
      envRad.dev.permissions.set({ geolocation: 'granted' });
      envRad.dev.world.setNetworkMode('online');
      await envRad.dev.actions.enableGps();
      envRad.dev.actions.start();
      const origin = { lat: 55.6761, lon: 12.5683 };
      envRad.dev.gps.emitFix({ lat: origin.lat, lon: origin.lon, accuracy: 5 });
      await flush(10);
      await envRad.dev.world.loadMockOsm({
        elements: [makeOverpassRect(origin, -25, -25, 25, 25, { natural: 'water' }, 99)]
      }, origin);
      envRad.dev.moveCreature(0, { x: 48, y: 0 });
      const rs = envRad.document.getElementById('radiusSlider');
      rs.value = '20';
      rs.dispatchEvent(new envRad.window.Event('input'));
      rs.dispatchEvent(new envRad.window.Event('change'));
      await flush(10);
      const stRad = envRad.dev.getState();
      assert.ok(stRad.targets.filter((t) => !t.found).every((t) => !Geo.pointInPolygon(t.x, t.y, [{ x: -25, y: -25 }, { x: 25, y: -25 }, { x: 25, y: 25 }, { x: -25, y: 25 }])), 'Target must never be placed inside water after radius shrink');
      if (stRad.targets.filter((t) => !t.found).length === 0) {
        assert.equal(stRad.running, false);
        assert.equal(stRad.pendingRespawns.length, 0);
      }
    } finally {
      envRad.cleanup();
    }

    // FOX-04: outdoor_circ_10m Echo seeds 4085006528 & 697939396 stay outside capR
    for (const [seed, capR] of [[4085006528, 5], [697939396, 4.2]]) {
      const rng = makeRng(seed);
      const pt = AudioWorld.pickOutdoorPosition(
        { x: -8, y: 0 },
        [],
        {
          outdoorAreaMode: 'radius',
          playRadiusM: 10,
          captureRadiusM: capR,
          homeCenter: { x: 0, y: 0 },
          spawnRange: { minM: 8, maxM: 15, exact: false },
          rand: rng
        }
      );
      if (pt) {
        assert.ok(Math.hypot(pt.x + 8, pt.y) > capR, `seed ${seed}: expected dist > ${capR}, got ${Math.hypot(pt.x + 8, pt.y).toFixed(3)}`);
      }
    }
  });
});

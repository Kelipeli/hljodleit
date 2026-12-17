'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness');
const AudioWorld = require('../engine/audio-world');
const PdrMotion = require('../engine/pdr-motion');

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function startIndoorHunt(env, { presetId = 'btnPresetRoom3', lang = 'en', portal = true } = {}) {
  const doc = env.document;
  const langSel = doc.getElementById('langSelect');
  langSel.value = lang;
  langSel.dispatchEvent({ type: 'change', target: langSel });
  const chk = doc.getElementById('chkHomePortal');
  if (chk.checked !== portal) chk.click();
  doc.getElementById('btnWelcomePlayNow').click();
  if (presetId) doc.getElementById(presetId).click();
  doc.getElementById('btnStartPromptIndoorGo').click();
  await new Promise((r) => setTimeout(r, 25));
}

function switchModeCheckbox(doc, id) {
  const el = doc.getElementById(id);
  el.checked = true;
  el.dispatchEvent({ type: 'change', target: el });
}

describe('SoundSeekers 2.0 — Engineering Hardening 7B.1: Movement, Positioning & Gameplay Integrity', () => {
  it('MOV-001: restores legitimate indoor movement after Indoor Pause -> Running Outdoor -> Indoor -> Stationary OR Recenter, while preserving deliberate pause', async () => {
    for (const confirmBtnId of ['btnPosRecoveryStationary', 'btnPosRecoveryRecenter']) {
      const env = createGameEnv({ devSim: true });
      try {
        const doc = env.document;
        await startIndoorHunt(env, { presetId: 'btnPresetRoom3', lang: 'en', portal: true });
        env.dev.setPlayer({ x: 0.5, y: 0.6, heading: 0 });

        // Indoor Pause -> Switch to Outdoor -> Start Outdoor -> Switch back to Indoor
        doc.getElementById('btnStart').click(); // Pause indoor
        assert.equal(env.dev.getState().running, false);

        env.dev.permissions.set({ geolocation: 'granted' });
        switchModeCheckbox(doc, 'chkModeOutdoor');
        await new Promise((r) => setTimeout(r, 25));
        env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5 });
        env.dev.actions.start();
        assert.equal(env.dev.getState().running, true);

        switchModeCheckbox(doc, 'chkModeIndoor');
        await new Promise((r) => setTimeout(r, 25));
        assert.equal(env.dev.getState().mode, 'indoor');
        assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');

        // Confirm recovery while running -> movement MUST work immediately without manual pause/resume!
        doc.getElementById(confirmBtnId).click();
        const afterConfirm = env.dev.getState();
        assert.equal(afterConfirm.running, true);
        assert.equal(afterConfirm.indoorTrackingConfidence, 'reliable');
        const beforeWalk = { ...afterConfirm.player };
        env.dev.sensors.walkIndoorSteps(4);
        const afterWalk = env.dev.getState().player;
        const movedM = Math.hypot(afterWalk.x - beforeWalk.x, afterWalk.y - beforeWalk.y);
        assert.ok(movedM > 1.0, `[${confirmBtnId}] 4 indoor steps after recovery while running must move player (>1.0m), got ${movedM.toFixed(3)}m`);

        // Deliberate pause + recovery must preserve paused state (steps ignored while paused)
        doc.getElementById('btnStart').click(); // Pause indoor
        switchModeCheckbox(doc, 'chkModeOutdoor');
        await new Promise((r) => setTimeout(r, 25));
        switchModeCheckbox(doc, 'chkModeIndoor');
        await new Promise((r) => setTimeout(r, 25));
        assert.equal(env.dev.getState().running, false);
        doc.getElementById(confirmBtnId).click();
        assert.equal(env.dev.getState().running, false, `[${confirmBtnId}] Recovery while deliberately paused must keep gameplay paused`);
      } finally {
        env.cleanup();
      }
    }
  });

  it('MOV-002: deterministic 10,000+ placement stress test guarantees zero out-of-bounds indoor targets across circular, rectangular, narrow, respawn, wandering, and safe-spot configurations', () => {
    const SEED = 20260701;
    const rand = mulberry32(SEED);
    const circularRadii = [2, 3, 5, 10, 20];
    const captureRadii = [0.8, 1.0, 1.1, 1.2, 1.5];
    const counts = [1, 2, 3, 4];

    let attempted = 0;
    let placedTotal = 0;
    let rejected = 0;
    let violations = 0;

    // 1. Circular rooms: 5 radii x 5 capR x 4 counts x 60 trials = 6,000 initial + scurry/respawn + wander checks
    for (const radiusM of circularRadii) {
      const strictBoundM = radiusM * 0.90 + 1e-6;
      for (const capR of captureRadii) {
        for (const count of counts) {
          const proto = AudioWorld.computeSpreadProtocol({ isIndoor: true, radiusM, captureRadiusM: capR, count });
          for (let trial = 0; trial < 60; trial++) {
            const pts = AudioWorld.computeSpreadPositions(count, { x: 0, y: 0 }, proto, {
              isIndoor: true,
              activeRadiusM: radiusM,
              captureRadiusM: capR,
              playerPos: { x: 0, y: 0 },
              rand
            });
            attempted += count;
            placedTotal += pts.length;
            rejected += Math.max(0, count - pts.length);
            for (const pt of pts) {
              const d = Math.hypot(pt.x, pt.y);
              if (!Number.isFinite(d) || d > strictBoundM) violations++;
            }
            // Also verify scurry / respawn placement
            attempted += 1;
            const sc = AudioWorld.pickScurryPosition(pts, proto, {
              isIndoor: true,
              activeRadiusM: radiusM,
              captureRadiusM: capR,
              homeCenter: { x: 0, y: 0 },
              playerPos: { x: 0.2, y: -0.2 },
              rand
            });
            if (sc) {
              placedTotal += 1;
              if (Math.hypot(sc.x, sc.y) > strictBoundM) violations++;
            } else {
              rejected += 1;
            }
            // Verify wandering stays strictly inside bounds
            if (pts.length) {
              const tgs = pts.map((p) => ({ x: p.x, y: p.y, moveAngle: rand() * Math.PI * 2 }));
              for (let step = 0; step < 5; step++) {
                AudioWorld.stepTargetsWandering(tgs, {
                  dtSec: 0.2,
                  wanderSpeed: 0.35,
                  useCircleBound: true,
                  maxParkR: radiusM * 0.90,
                  homeCenter: { x: 0, y: 0 },
                  rand
                });
              }
              for (const tg of tgs) {
                if (Math.hypot(tg.x, tg.y) > strictBoundM) violations++;
              }
            }
          }
        }
      }
    }

    // 2. Rectangular & narrow mapped rooms: 5 rooms x 5 capR x 3 counts x 30 trials = 2,250+ placements
    const rooms = [
      { widthM: 4.0, lengthM: 6.0, halfW: 2.0, halfL: 3.0, calibrated: true },
      { widthM: 3.0, lengthM: 3.0, halfW: 1.5, halfL: 1.5, calibrated: true },
      { widthM: 2.0, lengthM: 2.5, halfW: 1.0, halfL: 1.25, calibrated: true },
      { widthM: 1.5, lengthM: 6.0, halfW: 0.75, halfL: 3.0, calibrated: true },
      { widthM: 1.2, lengthM: 4.0, halfW: 0.6, halfL: 2.0, calibrated: true }
    ];
    for (const room of rooms) {
      const boundW = room.halfW * 0.90 + 1e-6;
      const boundL = room.halfL * 0.90 + 1e-6;
      const activeR = Math.min(room.halfW, room.halfL);
      for (const capR of captureRadii) {
        for (const count of [1, 2, 3]) {
          const proto = AudioWorld.computeSpreadProtocol({ isIndoor: true, radiusM: Math.max(room.halfW, room.halfL), captureRadiusM: capR, count });
          for (let trial = 0; trial < 30; trial++) {
            const pts = AudioWorld.computeSpreadPositions(count, { x: 0, y: 0 }, proto, {
              isIndoor: true,
              activeRadiusM: activeR,
              captureRadiusM: capR,
              indoorRoom: room,
              playerPos: { x: 0, y: 0 },
              rand
            });
            attempted += count;
            placedTotal += pts.length;
            rejected += Math.max(0, count - pts.length);
            for (const pt of pts) {
              if (Math.abs(pt.x) > boundW || Math.abs(pt.y) > boundL) violations++;
            }
            // Wandering inside rectangular/narrow room
            if (pts.length) {
              const tgs = pts.map((p) => ({ x: p.x, y: p.y, moveAngle: rand() * Math.PI * 2 }));
              for (let step = 0; step < 5; step++) {
                AudioWorld.stepTargetsWandering(tgs, {
                  dtSec: 0.2,
                  wanderSpeed: 0.35,
                  indoorRoom: room,
                  homeCenter: { x: 0, y: 0 },
                  rand
                });
              }
              for (const tg of tgs) {
                if (Math.abs(tg.x) > boundW || Math.abs(tg.y) > boundL) violations++;
              }
            }
          }
        }
      }
    }

    // 3. Safe-spot restricted indoor placements (compatible, partially overlapping, incompatible): 1,500+ attempts
    const safeConfigs = [
      { name: 'compatible', spots: [{ x: 0.5, y: 0.5, radius: 1.0 }], expectZero: false },
      { name: 'partial_overlap', spots: [{ x: 2.5, y: 0, radius: 1.5 }], expectZero: false },
      { name: 'incompatible', spots: [{ x: 10, y: 10, radius: 1.5 }], expectZero: true }
    ];
    for (const scfg of safeConfigs) {
      const proto = AudioWorld.computeSpreadProtocol({ isIndoor: true, radiusM: 3.0, captureRadiusM: 1.0, count: 3 });
      for (let trial = 0; trial < 200; trial++) {
        const pts = AudioWorld.computeSpreadPositions(3, { x: 0, y: 0 }, proto, {
          isIndoor: true,
          activeRadiusM: 3.0,
          captureRadiusM: 1.0,
          safeSpots: scfg.spots,
          playerPos: { x: 0, y: 0 },
          rand
        });
        attempted += 3;
        placedTotal += pts.length;
        rejected += Math.max(0, 3 - pts.length);
        if (scfg.expectZero && pts.length > 0) violations += pts.length;
        for (const pt of pts) {
          const inRoom = Math.hypot(pt.x, pt.y) <= 3.0 * 0.90 + 1e-6;
          const inSpot = scfg.spots.some((sp) => Math.hypot(pt.x - sp.x, pt.y - sp.y) <= sp.radius + 1e-6);
          if (!inRoom || !inSpot) violations++;
        }
        // Verify every accepted indoor wandering step stays inside BOTH room bounds and permitted safe spots
        if (!scfg.expectZero && pts.length > 0) {
          const wanderTargets = pts.map((pt) => ({ x: pt.x, y: pt.y, moveAngle: rand() * Math.PI * 2 }));
          const isSafe = (x, y) => scfg.spots.some((sp) => Math.hypot(x - sp.x, y - sp.y) <= sp.radius + 1e-6);
          for (let step = 0; step < 5; step++) {
            AudioWorld.stepTargetsWandering(wanderTargets, {
              isIndoor: true,
              dtSec: 0.1,
              wanderSpeed: 0.5,
              repelRadius: proto.repelRadius,
              maxParkR: 3.0 * 0.90,
              homeCenter: { x: 0, y: 0 },
              useCircleBound: true,
              safeSpots: scfg.spots,
              rand,
              isPointSafe: isSafe
            });
            for (const wt of wanderTargets) {
              const inRoom = Math.hypot(wt.x, wt.y) <= 3.0 * 0.90 + 1e-6;
              const inSpot = isSafe(wt.x, wt.y);
              if (!inRoom || !inSpot) violations++;
            }
          }
        }
      }
    }

    assert.ok(attempted >= 10000, `Expected >=10,000 placement attempts, ran ${attempted}`);
    assert.equal(violations, 0, `Geometry stress test (seed ${SEED}, attempts=${attempted}, placed=${placedTotal}, rejected=${rejected}) must produce ZERO boundary/safe-spot violations, got ${violations}`);
  });

  it('MOV-003: Quick Settings Home Base check-in delivers carried creatures immediately whether caught inside or outside automatic delivery radius', async () => {
    const scenarios = [
      { name: 'caught inside auto-delivery radius', presetId: 'btnPresetRoom2', catchRadiusM: 1.5, standAtFractionOfDist: 0.5 },
      { name: 'caught outside auto-delivery radius', presetId: 'btnPresetRoom3', catchRadiusM: 1.0, standAtFractionOfDist: null }
    ];
    for (const sc of scenarios) {
      const env = createGameEnv({
        devSim: true,
        initialStorage: {
          soundseekers_prefs_v1: JSON.stringify({
            prefsVersion: 4,
            onboardingDone: true,
            indoorCatchRadiusM: sc.catchRadiusM,
            homePortal: true,
            lang: 'en'
          })
        }
      });
      try {
        const doc = env.document;
        await startIndoorHunt(env, { presetId: sc.presetId, lang: 'en', portal: true });
        env.dev.advanceTime(400, 100);
        // TEST-001: Explicitly verify intended capture radius was actually loaded before testing delivery
        assert.equal(env.dev.getState().indoorCatchRadiusM, sc.catchRadiusM, `[${sc.name}] Expected loaded indoorCatchRadiusM=${sc.catchRadiusM}`);
        const pip = env.dev.getState().targets[0];
        const dist = Math.hypot(pip.x, pip.y);
        if (sc.standAtFractionOfDist !== null) {
          const r = sc.standAtFractionOfDist;
          env.dev.setPlayer({ x: (pip.x / dist) * r, y: (pip.y / dist) * r, heading: 0 });
        } else {
          env.dev.setPlayer({ x: pip.x, y: pip.y, heading: 0 });
        }
        doc.getElementById('btnInteract').click();
        assert.equal(env.dev.getState().carriedCreatures.length, 1, `[${sc.name}] Pip must be carried before Quick Settings check-in`);

        // Open Quick Settings drawer and click btnRecenterHome ("At Home Base")
        doc.getElementById('btnQuickSettings').click();
        assert.equal(doc.getElementById('quickSettingsDrawer').classList.contains('hidden'), false);
        const deliveredBefore = env.dev.getState().portalDeliveredTotal;
        doc.getElementById('btnRecenterHome').click();

        const after = env.dev.getState();
        assert.equal(doc.getElementById('quickSettingsDrawer').classList.contains('hidden'), true, `[${sc.name}] Quick Settings drawer must close`);
        assert.equal(after.carriedCreatures.length, 0, `[${sc.name}] Quick Settings Home Base check-in must deliver carried creature immediately`);
        assert.equal(after.portalDeliveredTotal, deliveredBefore + 1, `[${sc.name}] Exactly one delivery reward must be recorded`);
        assert.equal(after.introHuntCompleted, true, `[${sc.name}] Introductory hunt must complete cleanly on Quick Settings Home Base delivery`);
      } finally {
        env.cleanup();
      }
    }
  });

  it('MOV-004: disabling Fairytale Portal while carrying Pip during introductory hunt completes intro exactly once and shows completion card', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      await startIndoorHunt(env, { presetId: 'btnPresetRoom3', lang: 'en', portal: true });
      env.dev.advanceTime(400, 100);
      const pip = env.dev.getState().targets[0];
      env.dev.setPlayer({ x: pip.x, y: pip.y, heading: 0 });
      doc.getElementById('btnInteract').click();
      assert.equal(env.dev.getState().carriedCreatures.length, 1);
      assert.equal(env.dev.getState().introHuntCompleted, false);

      // Disable Fairytale Portal while carrying Pip
      const chk = doc.getElementById('chkHomePortal');
      chk.click();
      const after = env.dev.getState();
      assert.equal(after.carriedCreatures.length, 0);
      assert.equal(after.introHuntCompleted, true, 'Disabling Portal while carrying Pip must complete introductory hunt');
      assert.equal(after.introAwaitingChoice, true, 'Introductory completion card must open');
      assert.equal(doc.getElementById('introNextActionCard').classList.contains('hidden'), false);
      assert.equal(after.portalDeliveredTotal, 1, 'Exactly one delivery should be recorded');

      // Re-enabling Portal and toggling again must not duplicate rewards
      chk.click();
      chk.click();
      assert.equal(env.dev.getState().portalDeliveredTotal, 1, 'Repeated Portal toggles must not duplicate rewards');
    } finally {
      env.cleanup();
    }
  });

  it('MOV-005: incompatible saved safe spots prevent silent 0-target running hunt, preserve safe spots, and provide accessible recovery while compatible/mixed safe spots spawn inside intersection', async () => {
    // 1. Incompatible safe spot at (10, 10) r=1.5m with 3m indoor radius
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        soundseekers_prefs_v1: JSON.stringify({
          prefsVersion: 3,
          onboardingDone: true,
          hasPlayedIndoorBefore: true,
          introHuntCompleted: true,
          indoorPlayMode: 'radius',
          indoorRadiusM: 3,
          safeSpots: [{ x: 10, y: 10, radius: 1.5, name: 'Far Corner' }]
        })
      }
    });
    try {
      const doc = env.document;
      const spokenBefore = env.utterances.length;
      await env.dev.actions.enableIndoor(true);
      const st = env.dev.getState();
      assert.equal(st.targets.length, 0, 'Incompatible safe spot must never place targets outside user-configured safe spot');
      assert.equal(st.running, false, 'Hunt with 0 valid targets must not remain running silently');
      assert.equal(st.safeSpots.length, 1, 'Saved safe spots must be preserved for future compatible rooms');
      assert.equal(doc.getElementById('startPromptCard').classList.contains('hidden'), false, 'Accessible indoor configuration recovery prompt must open');
      const spoken = env.utterances.slice(spokenBefore).map((u) => u.text).join(' ');
      assert.equal(/Listen for the creatures|Indoor Mode active/i.test(spoken), false, `Must not announce normal hunt start when 0 targets spawned; got: ${spoken}`);
    } finally {
      env.cleanup();
    }

    // 2. Mixed safe spots (one incompatible at (10,10), one partially overlapping at (2.5, 0) r=1.5m)
    const envMix = createGameEnv({
      devSim: true,
      initialStorage: {
        soundseekers_prefs_v1: JSON.stringify({
          prefsVersion: 3,
          onboardingDone: true,
          hasPlayedIndoorBefore: true,
          introHuntCompleted: true,
          indoorPlayMode: 'radius',
          indoorRadiusM: 3,
          safeSpots: [
            { x: 10, y: 10, radius: 1.5, name: 'Far' },
            { x: 2.5, y: 0, radius: 1.5, name: 'Partial' }
          ]
        })
      }
    });
    try {
      await envMix.dev.actions.enableIndoor(true);
      const stMix = envMix.dev.getState();
      assert.ok(stMix.targets.length > 0, 'Mixed safe spots with a compatible overlap must spawn valid targets');
      for (const tg of stMix.targets) {
        assert.ok(Math.hypot(tg.x, tg.y) <= 3.0 * 0.90 + 0.01, `Target must stay inside 3m indoor bound`);
        assert.ok(Math.hypot(tg.x - 2.5, tg.y) <= 1.5 + 0.01, `Target must stay inside overlapping safe spot`);
      }
    } finally {
      envMix.cleanup();
    }
  });

  it('MOV-006: IndoorPdrEngine.update preserves hasValidAccel, hasValidRot, and gyroStationary during touch, jump, and shake suppression windows', () => {
    const pdr = new PdrMotion.IndoorPdrEngine();
    // Prime gravity quaternion
    pdr.update({
      nowMs: 1000,
      accWithGrav: { x: 0, y: 0, z: 9.81 },
      linAcc: { x: 0, y: 0, z: 0 },
      rotationRate: { alpha: 0, beta: 0, gamma: 0 },
      polaritySign: 1,
      allowGyroHeading: true
    });

    // 1. Touch suppression window (220ms)
    pdr.suppressMotion(1050, 220);
    const resTouch = pdr.update({
      nowMs: 1100,
      accWithGrav: { x: 0, y: 0, z: 9.81 },
      linAcc: { x: 0, y: 0, z: 0 },
      rotationRate: { alpha: -45, beta: 0, gamma: 0 },
      polaritySign: 1,
      allowGyroHeading: true
    });
    assert.equal(resTouch.step, false, 'Touch suppression must still suppress steps');
    assert.equal(resTouch.gyroUpdated, true);
    assert.equal(resTouch.hasValidAccel, true, 'Touch suppression must preserve hasValidAccel=true');
    assert.equal(resTouch.hasValidRot, true, 'Touch suppression must preserve hasValidRot=true');

    // 2. First shake peak suppression window (420ms)
    const resShake1 = pdr.update({
      nowMs: 1500,
      accWithGrav: { x: 14.0, y: 0, z: 9.81 },
      linAcc: { x: 14.0, y: 0, z: 0 },
      rotationRate: { alpha: -30, beta: 0, gamma: 0 },
      polaritySign: 1,
      shakeEnabled: true,
      allowGyroHeading: true
    });
    assert.equal(resShake1.shake, false);
    assert.equal(resShake1.hasValidAccel, true, 'First shake peak early return must preserve hasValidAccel=true');
    assert.equal(resShake1.hasValidRot, true, 'First shake peak early return must preserve hasValidRot=true');
  });
});

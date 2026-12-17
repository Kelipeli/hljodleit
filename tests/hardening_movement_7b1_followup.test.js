'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness');
const AudioWorld = require('../engine/audio-world.js');

function flush(ms = 20) {
  return new Promise((r) => setTimeout(r, ms));
}

function setSliderAndFire(doc, id, value) {
  const el = doc.getElementById(id);
  assert.ok(el, `Missing slider #${id}`);
  el.value = String(value);
  el.dispatchEvent({ type: 'input', target: el });
  el.dispatchEvent({ type: 'change', target: el });
}

async function startIndoorHunt(env, { presetId = 'btnPresetRoom5', lang = 'en' } = {}) {
  const doc = env.document;
  if (lang && doc.getElementById('langSelect')) {
    const sel = doc.getElementById('langSelect');
    sel.value = lang;
    sel.dispatchEvent({ type: 'change', target: sel });
  }
  doc.getElementById('btnStart').click();
  await flush();
  const btnChange = doc.getElementById('btnStartPromptIndoorChange');
  if (btnChange && !btnChange.classList.contains('hidden')) {
    btnChange.click();
    await flush();
  }
  if (presetId) {
    doc.getElementById(presetId).click();
    await flush();
  }
  doc.getElementById('btnStartPromptIndoorGo').click();
  await flush();
  env.dev.advanceTime(400, 100);
}

describe('SoundSeekers 2.0 — Engineering Hardening 7B.1 Follow-Up (MOV-007 & MOV-008)', () => {
  it('MOV-007: live room resizing (5m -> 2m) respects indoor 0.90 margin across all capture radii for introductory and ordinary hunts without moving player or stacking creatures', async () => {
    const captureRadii = [0.8, 1.0, 1.1, 1.2, 1.5];
    for (const introCompleted of [false, true]) {
      for (const capR of captureRadii) {
        const env = createGameEnv({
          devSim: true,
          initialStorage: {
            soundseekers_prefs_v1: JSON.stringify({
              prefsVersion: 4,
              onboardingDone: true,
              hasPlayedIndoorBefore: introCompleted,
              introHuntCompleted: introCompleted,
              indoorPlayMode: 'radius',
              indoorRadiusM: 5.0,
              indoorCatchRadiusM: capR,
              difficulty: 'normal',
              lang: 'en'
            })
          }
        });
        try {
          const doc = env.document;
          await startIndoorHunt(env, { presetId: 'btnPresetRoom5', lang: 'en' });
          // Move player away from center to verify player position is preserved
          env.dev.setPlayer({ x: 0.6, y: -0.4, heading: 45 });
          const before = env.dev.getState();
          assert.equal(before.running, true);
          assert.ok(before.targets.filter((t) => !t.found).length >= 1);

          // Resize room live from 5m down to 2m via actual indoorRadiusSlider event handler
          setSliderAndFire(doc, 'indoorRadiusSlider', 2.0);
          const after = env.dev.getState();
          const active = after.targets.filter((t) => !t.found);
          assert.ok(active.length >= 1, `Should keep valid active targets after 5m->2m resize (introCompleted=${introCompleted}, capR=${capR})`);
          assert.equal(after.indoorRadiusM, 2.0, 'Room radius must not be silently enlarged');
          assert.equal(after.indoorCatchRadiusM, capR, 'Capture radius must not be silently altered');
          assert.ok(Math.abs(after.player.x - 0.6) < 1e-6 && Math.abs(after.player.y - (-0.4)) < 1e-6, 'Player position must be preserved on live resize');

          const maxAllowedR = 2.0 * 0.90 + 1e-6;
          for (const tg of active) {
            const d = Math.hypot(tg.x - after.parkCenter.x, tg.y - after.parkCenter.y);
            assert.ok(d <= maxAllowedR, `[introCompleted=${introCompleted}, capR=${capR}] Target distance ${d.toFixed(4)}m exceeded indoor 0.90 margin (${maxAllowedR.toFixed(4)}m)`);
          }
          if (active.length >= 2) {
            const identical = active.every((tg) => Math.hypot(tg.x - active[0].x, tg.y - active[0].y) < 0.05);
            assert.equal(identical, false, `[capR=${capR}] Multiple creatures must not stack at identical coordinates after resize`);
          }
        } finally {
          env.cleanup();
        }
      }
    }
  });

  it('MOV-007: live resizing with safe spots, paused/running toggles, repeated resizing, and recovery after impossible shrink', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        soundseekers_prefs_v1: JSON.stringify({
          prefsVersion: 4,
          onboardingDone: true,
          hasPlayedIndoorBefore: true,
          introHuntCompleted: true,
          indoorPlayMode: 'radius',
          indoorRadiusM: 5.0,
          indoorCatchRadiusM: 1.5,
          safeSpots: [{ id: 'spot-1', name: 'Corner Mat', x: 3.5, y: 0, radius: 1.0 }],
          lang: 'en'
        })
      }
    });
    try {
      const doc = env.document;
      await startIndoorHunt(env, { presetId: 'btnPresetRoom5', lang: 'en' });
      const st0 = env.dev.getState();
      assert.equal(st0.running, true);
      assert.ok(st0.targets.filter((t) => !t.found).length >= 1);

      // Shrink room to 2.0m so safe spot at (3.5, 0) r=1.0 (min x=2.5 > 1.80) has ZERO intersection
      setSliderAndFire(doc, 'indoorRadiusSlider', 2.0);
      const stImpossible = env.dev.getState();
      assert.equal(stImpossible.running, false, 'Impossible shrink with safe spots must pause into accessible recovery');
      assert.equal(stImpossible.targets.filter((t) => !t.found).length, 0, 'Must not keep invalid targets outside safe spot');
      assert.equal(stImpossible.safeSpots.length, 1, 'Saved safe spot must be preserved');
      assert.equal(doc.getElementById('startPromptCard').classList.contains('hidden'), false, 'Recovery configuration prompt must open');

      // Now enlarge room back to 5.0m via the open recovery prompt and start again -> recovers cleanly
      doc.getElementById('btnPresetRoom5').click();
      await flush();
      doc.getElementById('btnStartPromptIndoorGo').click();
      await flush();
      const stRecovered = env.dev.getState();
      assert.equal(stRecovered.running, true, 'Hunt must recover after restoring compatible room size');
      const activeRec = stRecovered.targets.filter((t) => !t.found);
      assert.ok(activeRec.length >= 1);
      for (const tg of activeRec) {
        assert.ok(Math.hypot(tg.x - 3.5, tg.y - 0) <= 1.0 + 1e-6, 'Recovered targets must remain inside safe spot');
        assert.ok(Math.hypot(tg.x, tg.y) <= 5.0 * 0.90 + 1e-6, 'Recovered targets must remain inside 0.90 room margin');
      }

      // Pause and perform repeated resizing (5m -> 4m -> 3.5m -> 5m) while paused
      doc.getElementById('btnStart').click();
      await flush();
      assert.equal(env.dev.getState().running, false);
      for (const r of [4.0, 3.5, 5.0, 4.0]) {
        setSliderAndFire(doc, 'indoorRadiusSlider', r);
        const stLoop = env.dev.getState();
        for (const tg of stLoop.targets.filter((t) => !t.found)) {
          assert.ok(Math.hypot(tg.x, tg.y) <= r * 0.90 + 1e-6, `Paused resize to ${r}m violated 0.90 margin`);
          assert.ok(Math.hypot(tg.x - 3.5, tg.y - 0) <= 1.0 + 1e-6, `Paused resize to ${r}m violated safe spot`);
        }
      }
    } finally {
      env.cleanup();
    }
  });

  it('MOV-008: introductory hunt respects impossible, partially overlapping, and valid safe spots in circular and rectangular rooms without falsely completing intro', async () => {
    // 1. Impossible safe spot at (10, 10) r=1.5 in 3m circular room with introHuntCompleted=false
    {
      const env = createGameEnv({
        devSim: true,
        initialStorage: {
          soundseekers_prefs_v1: JSON.stringify({
            prefsVersion: 4,
            onboardingDone: true,
            hasPlayedIndoorBefore: false,
            introHuntCompleted: false,
            indoorPlayMode: 'radius',
            indoorRadiusM: 3.0,
            safeSpots: [{ id: 'far-spot', name: 'Far Corner', x: 10, y: 10, radius: 1.5 }],
            lang: 'en'
          })
        }
      });
      try {
        const doc = env.document;
        await startIndoorHunt(env, { presetId: 'btnPresetRoom3', lang: 'en' });
        const st = env.dev.getState();
        assert.equal(st.targets.length, 0, 'Intro hunt must NOT spawn creature outside permitted safe spot');
        assert.equal(st.running, false, 'Intro hunt must NOT stay running with 0 valid targets');
        assert.equal(st.introHuntCompleted, false, 'Failed placement must NEVER mark introductory hunt completed');
        assert.equal(st.safeSpots.length, 1, 'Saved safe spot must be preserved');
        assert.equal(doc.getElementById('startPromptCard').classList.contains('hidden'), false, 'Accessible recovery prompt must open');

        // Clear safe spots and recover into introductory hunt
        doc.getElementById('btnClearSafeSpots').click();
        await flush();
        doc.getElementById('btnStartPromptIndoorGo').click();
        await flush();
        const stRec = env.dev.getState();
        assert.equal(stRec.running, true, 'Intro hunt must recover once safe-spot restriction is cleared');
        assert.equal(stRec.introHunt.active, true, 'Introductory hunt must remain active after recovery');
        assert.equal(stRec.targets.length, 1);
      } finally {
        env.cleanup();
      }
    }

    // 2. Partially overlapping safe spot in 3m circular room -> spawns Pip strictly inside intersection
    {
      const env = createGameEnv({
        devSim: true,
        initialStorage: {
          soundseekers_prefs_v1: JSON.stringify({
            prefsVersion: 4,
            onboardingDone: true,
            hasPlayedIndoorBefore: false,
            introHuntCompleted: false,
            indoorPlayMode: 'radius',
            indoorRadiusM: 3.0,
            indoorCatchRadiusM: 1.0,
            safeSpots: [{ id: 'edge-spot', name: 'East Rug', x: 2.2, y: 0, radius: 1.0 }],
            lang: 'en'
          })
        }
      });
      try {
        await startIndoorHunt(env, { presetId: 'btnPresetRoom3', lang: 'en' });
        const st = env.dev.getState();
        assert.equal(st.running, true, 'Partially overlapping safe spot must allow valid introductory placement');
        assert.equal(st.introHunt.active, true);
        assert.equal(st.targets.length, 1);
        const pip = st.targets[0];
        assert.ok(Math.hypot(pip.x, pip.y) <= 3.0 * 0.90 + 1e-6, 'Pip must be inside 0.90 circular room bound');
        assert.ok(Math.hypot(pip.x - 2.2, pip.y - 0) <= 1.0 + 1e-6, 'Pip must be inside permitted safe spot');
      } finally {
        env.cleanup();
      }
    }

    // 3. Impossible safe spot in calibrated rectangular room with introHuntCompleted=false
    {
      const env = createGameEnv({
        devSim: true,
        initialStorage: {
          soundseekers_prefs_v1: JSON.stringify({
            prefsVersion: 4,
            onboardingDone: true,
            hasPlayedIndoorBefore: true,
            introHuntCompleted: false,
            indoorPlayMode: 'room',
            savedIndoorRoom: { name: 'Hall', widthM: 3.0, lengthM: 4.0, halfW: 1.5, halfL: 2.0 },
            safeSpots: [{ id: 'out-rect', name: 'Outside', x: 8, y: 8, radius: 1.0 }],
            lang: 'en'
          })
        }
      });
      try {
        const doc = env.document;
        assert.equal(env.dev.getState().indoorPlayMode, 'room', 'TEST-001: Rectangular room mode must actually be loaded');
        doc.getElementById('btnStart').click();
        await flush();
        doc.getElementById('btnStartPromptIndoorSame').click();
        await flush();
        const st = env.dev.getState();
        assert.equal(st.indoorPlayMode, 'room', 'Rectangular room mode must remain active');
        assert.equal(st.targets.length, 0, 'Intro hunt in rectangular room must respect safe spots');
        assert.equal(st.running, false);
        assert.equal(st.introHuntCompleted, false);
      } finally {
        env.cleanup();
      }
    }
  });

  it('MOV-009: wandering never escapes permitted areas, never caches invalid positions, and deterministically recovers creatures already outside permitted areas', () => {
    // 1. Codex exact reproduction: r=1.5m permitted area, start (1.42, 0), moveAngle=PI/2, speed=0.5, dt=0.1, rand=0.5, maxParkR=4.5
    {
      const isPermitted = (x, y) => Math.hypot(x, y) <= 1.5 + 1e-6;
      const targets = [{ x: 1.42, y: 0, moveAngle: Math.PI / 2 }];
      for (let i = 0; i < 24; i++) {
        AudioWorld.stepTargetsWandering(targets, {
          dtSec: 0.1,
          wanderSpeed: 0.5,
          repelRadius: 1.0,
          maxParkR: 4.5,
          homeCenter: { x: 0, y: 0 },
          useCircleBound: true,
          rand: () => 0.5,
          isPointSafe: isPermitted
        });
        const d = Math.hypot(targets[0].x, targets[0].y);
        assert.ok(d <= 1.5 + 1e-6, `Codex scenario step ${i}: creature escaped permitted area (d=${d.toFixed(4)}m > 1.5m)`);
        if (Number.isFinite(targets[0]._lastSafeX) && Number.isFinite(targets[0]._lastSafeY)) {
          assert.ok(isPermitted(targets[0]._lastSafeX, targets[0]._lastSafeY), 'Must never cache an invalid position as safe');
        }
      }
    }

    // 2. Creature ALREADY outside permitted area (both with explicit safeSpots and with isPointSafe only) -> deterministic recovery
    {
      const spots = [{ x: 0.5, y: 0, radius: 0.8 }, { x: -1.2, y: 0, radius: 0.6 }];
      const isInSpots = (x, y) => spots.some((sp) => Math.hypot(x - sp.x, y - sp.y) <= sp.radius + 1e-6);
      const tWithSpots = [{ x: 2.2, y: 0, moveAngle: Math.PI / 2 }];
      AudioWorld.stepTargetsWandering(tWithSpots, {
        dtSec: 0.1,
        wanderSpeed: 0.5,
        repelRadius: 1.0,
        maxParkR: 3.0,
        homeCenter: { x: 0, y: 0 },
        useCircleBound: true,
        safeSpots: spots,
        rand: () => 0.5,
        isPointSafe: isInSpots
      });
      assert.ok(isInSpots(tWithSpots[0].x, tWithSpots[0].y), `Creature starting outside safeSpots must deterministically recover inside a safe spot, got (${tWithSpots[0].x.toFixed(2)}, ${tWithSpots[0].y.toFixed(2)})`);

      const isPermittedOnly = (x, y) => Math.hypot(x, y) <= 1.5 + 1e-6;
      const tCallbackOnly = [{ x: 2.0, y: 0, moveAngle: Math.PI / 2 }];
      AudioWorld.stepTargetsWandering(tCallbackOnly, {
        dtSec: 0.1,
        wanderSpeed: 0.5,
        repelRadius: 1.0,
        maxParkR: 4.5,
        homeCenter: { x: 0, y: 0 },
        useCircleBound: true,
        rand: () => 0.5,
        isPointSafe: isPermittedOnly
      });
      assert.ok(isPermittedOnly(tCallbackOnly[0].x, tCallbackOnly[0].y), `Creature starting outside callback-only permitted area must recover inside <=1.5m, got (${tCallbackOnly[0].x.toFixed(2)}, ${tCallbackOnly[0].y.toFixed(2)})`);
    }

    // 3. Partially overlapping permitted areas in rectangular room over extended simulation (500 steps)
    {
      const room = { active: true, halfW: 1.5, halfL: 2.0 };
      const spots = [{ x: 1.4, y: 0.3, radius: 0.9 }, { x: -1.3, y: -0.5, radius: 0.8 }];
      const isInSpots = (x, y) => spots.some((sp) => Math.hypot(x - sp.x, y - sp.y) <= sp.radius + 1e-6);
      const targets = [
        { x: 1.2, y: 0.3, moveAngle: Math.PI / 2 },
        { x: -1.1, y: -0.5, moveAngle: -Math.PI / 2 }
      ];
      let seed = 424242;
      const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      for (let step = 0; step < 500; step++) {
        AudioWorld.stepTargetsWandering(targets, {
          dtSec: 0.1,
          wanderSpeed: 0.5,
          repelRadius: 1.0,
          maxParkR: 2.5,
          homeCenter: { x: 0, y: 0 },
          indoorRoom: room,
          safeSpots: spots,
          rand,
          isPointSafe: isInSpots
        });
        for (const tg of targets) {
          assert.ok(Math.abs(tg.x) <= 1.5 * 0.86 + 1e-6 && Math.abs(tg.y) <= 2.0 * 0.86 + 1e-6, `Step ${step}: escaped rect bounds`);
          assert.ok(isInSpots(tg.x, tg.y), `Step ${step}: escaped permitted safe spots`);
        }
      }
    }

    // 4. Outdoor GPS/OSM wandering never caches an invalid position as safe
    {
      const outdoorTarget = [{ x: 25, y: 0, moveAngle: Math.PI / 2 }];
      AudioWorld.stepTargetsWandering(outdoorTarget, {
        dtSec: 0.1,
        wanderSpeed: 0.8,
        repelRadius: 3.0,
        maxParkR: 40,
        homeCenter: { x: 0, y: 0 },
        useCircleBound: true,
        rand: () => 0.5,
        isPointSafe: () => false
      });
      assert.equal(Number.isFinite(outdoorTarget[0]._lastSafeX), false, 'Outdoor wandering must never cache an invalid position as safe');
    }
  });
});

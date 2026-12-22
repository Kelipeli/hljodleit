'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness');

async function startIndoorIntro(env, { presetId = 'btnPresetRoom2', lang = 'en', portal = true } = {}) {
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

function spyVibrate(env) {
  const calls = [];
  env.navigator.vibrate = (pattern) => {
    calls.push(pattern);
    return true;
  };
  return calls;
}

describe('SoundSeekers 2.0 — Assignment 5A: Indoor Boundary Protection & Position Integrity', () => {
  it('1, 6 & 7. Ordinary indoor boundary crossing, cooldown without flooding, and returning inside then crossing again', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const vibCalls = spyVibrate(env);
      await startIndoorIntro(env, { presetId: 'btnPresetRoom2', lang: 'en', portal: true });
      env.dev.sensors.setGyro(0);
      const prevVib = vibCalls.length;
      env.dev.sensors.walkIndoorSteps(5); // ~2.6m > 2.0m
      const st = env.dev.getState();
      const dist = Math.hypot(st.player.x - st.parkCenter.x, st.player.y - st.parkCenter.y);
      assert.ok(dist >= 2.0, `Expected 5 steps to cross 2.0m boundary, got ${dist.toFixed(2)}m`);
      assert.ok(/edge of your indoor play area|outside the play area/i.test(env.dev.audio.inspect().lastSpokenText), 'Ordinary crossing must announce indoor boundary warning');
      assert.ok(vibCalls.length > prevVib, 'Boundary crossing must trigger haptic feedback');

      // Additional steps immediately after crossing must respect cooldown (no announcement flooding)
      const countAfterFirst = env.utterances.length;
      env.dev.sensors.walkIndoorSteps(2);
      assert.equal(env.utterances.length, countAfterFirst, 'Repeated steps while still outside must respect warning cooldown');

      // Return inside boundary -> crossing again must announce immediately
      env.dev.setPlayer({ x: 0, y: 0.3, heading: 0 });
      env.dev.advanceTime(200, 100);
      const countInside = env.utterances.length;
      env.dev.sensors.walkIndoorSteps(5);
      assert.ok(env.utterances.length > countInside, 'Returning inside and crossing again must announce immediately');
      assert.ok(/edge of your indoor play area|outside the play area/i.test(env.dev.audio.inspect().lastSpokenText));
    } finally {
      env.cleanup();
    }
  });

  it('2 & 5. Detects indoor boundary crossings during audio recovery (including with audio still unavailable)', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const vibCalls = spyVibrate(env);
      const doc = env.document;
      await startIndoorIntro(env, { presetId: 'btnPresetRoom2', lang: 'en', portal: true });
      const ctx = env.audioContexts[env.audioContexts.length - 1];
      ctx.resume = async () => { /* keep interrupted */ };
      env.dev.audio.setClipData('sfx', 'cricket', null);
      env.dev.lifecycle.interruptAudio();
      env.dev.advanceTime(4000, 250);
      // Ensure audio recovery is open
      if (!env.dev.getState().audioRecoveryOpen) {
        env.dev.setPlayer({ x: env.dev.getState().targets[0].x, y: env.dev.getState().targets[0].y, heading: 0 });
        doc.getElementById('btnInteract').click();
      }
      assert.equal(env.dev.getState().audioRecoveryOpen, true, 'Audio recovery must be active');

      // Reset to center and walk 5 simulated steps -> MUST trigger boundary warning & haptic feedback even while audio is unavailable!
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      env.dev.advanceTime(200, 100);
      const vibBefore = vibCalls.length;
      env.dev.sensors.setGyro(0);
      env.dev.sensors.walkIndoorSteps(5);
      const st = env.dev.getState();
      const dist = Math.hypot(st.player.x - st.parkCenter.x, st.player.y - st.parkCenter.y);
      assert.ok(dist >= 2.0, `Expected >=2.0m displacement, got ${dist.toFixed(2)}m`);
      assert.ok(vibCalls.length > vibBefore, 'Non-audio haptic boundary feedback must fire during audio recovery');
      assert.ok(/edge of your indoor play area|outside the play area/i.test(env.dev.audio.inspect().lastSpokenText), 'Boundary warning must fire during audio recovery');
      assert.equal(doc.getElementById('indoorBoundaryBanner').classList.contains('hidden'), false, 'Indoor boundary banner must become visible when outside during audio recovery');
    } finally {
      env.cleanup();
    }
  });

  it('3. Detects indoor boundary crossings while awaiting introductory completion choices', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const vibCalls = spyVibrate(env);
      const doc = env.document;
      await startIndoorIntro(env, { presetId: 'btnPresetRoom2', lang: 'en', portal: false });
      env.dev.advanceTime(400, 100);
      const pip = env.dev.getState().targets[0];
      env.dev.setPlayer({ x: pip.x, y: pip.y, heading: 0 });
      doc.getElementById('btnInteract').click();
      assert.equal(env.dev.getState().introNextActionOpen, true, 'Introductory completion card must be open');

      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      env.dev.advanceTime(200, 100);
      const vibBefore = vibCalls.length;
      env.dev.sensors.setGyro(0);
      env.dev.sensors.walkIndoorSteps(5);
      const st = env.dev.getState();
      assert.ok(Math.hypot(st.player.x, st.player.y) >= 2.0);
      assert.ok(vibCalls.length > vibBefore, 'Haptic boundary warning must fire while reading completion card');
      assert.ok(/edge of your indoor play area|outside the play area/i.test(env.dev.audio.inspect().lastSpokenText), 'Boundary warning must fire while awaiting introductory completion choices');
    } finally {
      env.cleanup();
    }
  });

  it('4. Detects indoor boundary crossings while Call Home guidance is active', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const vibCalls = spyVibrate(env);
      await startIndoorIntro(env, { presetId: 'btnPresetRoom2', lang: 'en', portal: true });
      env.dev.setPlayer({ x: 0, y: 1.2, heading: 0 });
      env.dev.actions.callHome();
      assert.equal(env.dev.getState().callHomeActive, true);

      const vibBefore = vibCalls.length;
      env.dev.sensors.setGyro(0);
      env.dev.sensors.walkIndoorSteps(3); // ~1.2 + 1.56 = 2.76m > 2.0m
      const st = env.dev.getState();
      assert.ok(Math.hypot(st.player.x, st.player.y) >= 2.0);
      assert.ok(vibCalls.length > vibBefore, 'Haptic boundary warning must fire during Call Home');
      assert.ok(/edge of your indoor play area|outside the play area/i.test(env.dev.audio.inspect().lastSpokenText), 'Call Home guidance must NOT suppress indoor boundary crossing detection');
      assert.equal(env.document.getElementById('indoorBoundaryBanner').classList.contains('hidden'), false, 'Indoor boundary banner must be visible during Call Home when outside bounds');
    } finally {
      env.cleanup();
    }
  });

  it('8, 9, 10, 11, 12, 13 & 15. Preserves player coordinates during Portal delivery (exact center, 0.70m off-center, near edge, auto & manual) and triggers accurate boundary on next hunt', async () => {
    // 8 & 9 & 11 & 13: Reviewer reproduction — 2m indoor hunt -> capture Pip -> return to 0.70m -> auto-deliver -> start next hunt -> walk 3 steps -> crosses 2.0m boundary!
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      await startIndoorIntro(env, { presetId: 'btnPresetRoom2', lang: 'en', portal: true });
      env.dev.advanceTime(400, 100);
      const pip = env.dev.getState().targets[0];
      env.dev.setPlayer({ x: pip.x, y: pip.y, heading: 0 });
      doc.getElementById('btnInteract').click();
      assert.equal(env.dev.getState().carriedCreatures.length, 1);

      // Return to 0.70m from calibrated center (heading 0) -> automatic delivery must PRESERVE (0, 0.70)!
      const scoreBefore = env.dev.getState().score;
      env.dev.setPlayer({ x: 0, y: 0.70, heading: 0 });
      env.dev.advanceTime(300, 100);
      const afterAuto = env.dev.getState();
      assert.equal(afterAuto.carriedCreatures.length, 0, 'Pip must auto-deliver at 0.70m');
      assert.equal(afterAuto.score, scoreBefore + 50, 'Portal delivery bonus must be awarded');
      assert.ok(Math.abs(afterAuto.player.x - 0) < 0.01, `Auto-delivery must preserve x=0, got ${afterAuto.player.x}`);
      assert.ok(Math.abs(afterAuto.player.y - 0.70) < 0.01, `Auto-delivery must preserve y=0.70, got ${afterAuto.player.y}`);
      assert.equal(afterAuto.player.heading, 0, 'Auto-delivery must preserve heading');

      // Start next hunt and walk 3 simulated steps (~1.56m) -> total ~2.26m > 2.0m -> MUST trigger boundary crossing!
      doc.getElementById('btnIntroNextHunt').click();
      assert.ok(Math.abs(env.dev.getState().player.y - 0.70) < 0.01, 'Starting next hunt must preserve off-center position');
      env.dev.sensors.setGyro(0);
      env.dev.sensors.walkIndoorSteps(3);
      const afterSteps = env.dev.getState();
      assert.ok(afterSteps.player.y >= 2.0, `Expected >=2.0m after 3 steps from 0.70m, got ${afterSteps.player.y.toFixed(2)}m`);
      assert.ok(/edge of your indoor play area|outside the play area/i.test(env.dev.audio.inspect().lastSpokenText), 'Walking 3 steps after 0.70m delivery must trigger 2.0m boundary warning');

      // 10 & 12 & 15: Manual delivery near edge of permitted delivery radius (e.g. 0.85m) and exact center (0, 0) across repeated deliveries
      if (doc.getElementById('chkMovementChallenges') && doc.getElementById('chkMovementChallenges').checked) {
        doc.getElementById('chkMovementChallenges').click();
      }
      const t2 = env.dev.getState().targets.find((tg) => !tg.found);
      env.dev.setPlayer({ x: t2.x, y: t2.y, heading: 90 });
      doc.getElementById('btnInteract').click();
      assert.equal(env.dev.getState().carriedCreatures.length, 1);

      // 8G.1 owner specification: for a 2.0m indoor room, portalRadiusM() is room-scaled to 0.75m (0.60, 0.60 = 0.85m is outside).
      env.dev.setPlayer({ x: 0.60, y: 0.60, heading: 90 });
      doc.getElementById('btnDeliverPortal').click();
      assert.equal(env.dev.getState().carriedCreatures.length, 1, 'Manual delivery outside room-scaled 0.75m portal radius must be rejected');

      env.dev.setPlayer({ x: 0.50, y: 0.50, heading: 90 }); // ~0.71m from center (inside room-scaled 0.75m indoor portal radius)
      doc.getElementById('btnDeliverPortal').click();
      const afterManual = env.dev.getState();
      assert.equal(afterManual.carriedCreatures.length, 0, 'Manual delivery near edge must succeed');
      assert.ok(Math.abs(afterManual.player.x - 0.50) < 0.01, `Manual delivery must preserve x=0.50, got ${afterManual.player.x}`);
      assert.ok(Math.abs(afterManual.player.y - 0.50) < 0.01, `Manual delivery must preserve y=0.50, got ${afterManual.player.y}`);
      assert.equal(afterManual.player.heading, 90);

      // Delivery at exact center (0, 0) remains (0, 0)
      env.dev.advanceTime(2500, 250);
      const t3 = env.dev.getState().targets.find((tg) => !tg.found);
      if (t3) {
        env.dev.setPlayer({ x: t3.x, y: t3.y, heading: 180 });
        doc.getElementById('btnInteract').click();
        env.dev.setPlayer({ x: 0, y: 0, heading: 180 });
        doc.getElementById('btnDeliverPortal').click();
        assert.equal(env.dev.getState().player.x, 0);
        assert.equal(env.dev.getState().player.y, 0);
        assert.equal(env.dev.getState().player.heading, 180);
      }
    } finally {
      env.cleanup();
    }
  });

  it('14. Preserves boundary geometry across circular presets (2m, 3m, 5m), custom radius, and rectangular rooms (standard & narrow)', async () => {
    // Circular presets + custom radius
    for (const r of [2, 3, 5, 7.5]) {
      const e = createGameEnv({ devSim: true });
      try {
        const doc = e.document;
        doc.getElementById('langSelect').value = 'en';
        doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
        doc.getElementById('btnWelcomePlayNow').click();
        const slider = doc.getElementById('startPromptIndoorRadius');
        slider.value = String(r);
        slider.dispatchEvent({ type: 'input', target: slider });
        slider.dispatchEvent({ type: 'change', target: slider });
        doc.getElementById('btnStartPromptIndoorGo').click();
        await new Promise((res) => setTimeout(res, 20));

        // Inside radius: no crossing warning
        e.dev.setPlayer({ x: 0, y: Math.max(0.2, r - 0.8), heading: 0 });
        e.dev.advanceTime(200, 100);
        assert.equal(doc.getElementById('indoorBoundaryBanner').classList.contains('hidden'), true, `Inside ${r}m radius must not show boundary banner`);

        // Cross beyond radius: boundary warning triggers
        e.dev.setPlayer({ x: 0, y: r + 0.2, heading: 0 });
        e.dev.advanceTime(200, 100);
        assert.ok(/edge of your indoor play area|outside the play area/i.test(e.dev.audio.inspect().lastSpokenText), `Crossing ${r}m radius must trigger warning`);
      } finally {
        e.cleanup();
      }
    }

    // Narrow rectangular room (2.0m x 5.0m -> halfW=1.0, halfL=2.5)
    const eRect = createGameEnv({
      devSim: true,
      initialStorage: {
        soundseekers_prefs_v1: JSON.stringify({
          prefsVersion: 3,
          onboardingDone: true,
          hasPlayedIndoorBefore: false,
          introHuntCompleted: false,
          indoorPlayMode: 'room',
          indoorRadiusM: 5,
          savedIndoorRoom: { name: 'Hallway', widthM: 2.0, lengthM: 5.0 }
        })
      }
    });
    try {
      const doc = eRect.document;
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      doc.getElementById('btnStart').click();
      doc.getElementById('btnStartPromptIndoorSame').click();
      await new Promise((res) => setTimeout(res, 25));

      // Walking along the long axis to y = 1.8m is STILL inside halfL=2.5m
      eRect.dev.setPlayer({ x: 0, y: 1.8, heading: 0 });
      eRect.dev.advanceTime(200, 100);
      assert.equal(doc.getElementById('indoorBoundaryBanner').classList.contains('hidden'), true, 'y=1.8m must remain inside 5.0m room length');

      // Walking sideways past halfW=1.0m to x = 1.2m MUST trigger boundary warning
      eRect.dev.setPlayer({ x: 1.2, y: 0, heading: 90 });
      eRect.dev.advanceTime(200, 100);
      assert.ok(/edge of your indoor play area|outside the play area/i.test(eRect.dev.audio.inspect().lastSpokenText), 'x=1.2m must trigger boundary warning in 2.0m wide room');
    } finally {
      eRect.cleanup();
    }
  });

  it('16, 17 & 18. Retains explicit player-initiated recentering, preserves restart position, and preserves intro audio recovery & collection flow', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      await startIndoorIntro(env, { presetId: 'btnPresetRoom3', lang: 'en', portal: true });
      env.dev.advanceTime(400, 100);
      const pip = env.dev.getState().targets[0];
      env.dev.setPlayer({ x: pip.x, y: pip.y, heading: 120 });
      doc.getElementById('btnInteract').click();
      assert.equal(env.dev.getState().carriedCreatures.length, 1);

      // Explicit player-initiated recentering while carrying MUST recenter to (0, 0) AND deliver Pip!
      env.dev.setPlayer({ x: 1.4, y: 1.1, heading: 120 });
      doc.getElementById('btnResetCenterNow').click();
      const afterRecenter = env.dev.getState();
      assert.equal(afterRecenter.player.x, 0, 'Explicit recentering must reset x to 0');
      assert.equal(afterRecenter.player.y, 0, 'Explicit recentering must reset y to 0');
      assert.equal(afterRecenter.carriedCreatures.length, 0, 'Explicit recentering while carrying must deliver Pip');
      assert.equal(afterRecenter.introNextActionOpen, true, 'Completion card must open after delivery');

      // Start next hunt, move off-center, and Restart -> position must be preserved
      doc.getElementById('btnIntroNextHunt').click();
      env.dev.setPlayer({ x: -0.8, y: 1.5, heading: 200 });
      doc.getElementById('btnRestartHunt').click();
      assert.ok(Math.abs(env.dev.getState().player.x - (-0.8)) < 0.01, 'Restart must preserve x');
      assert.ok(Math.abs(env.dev.getState().player.y - 1.5) < 0.01, 'Restart must preserve y');
      assert.equal(env.dev.getState().player.heading, 200, 'Restart must preserve heading');
    } finally {
      env.cleanup();
    }
  });
});

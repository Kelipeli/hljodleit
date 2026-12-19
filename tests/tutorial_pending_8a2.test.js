'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { createGameEnv } = require('./dom_harness.js');
const { KEYS } = require('../game/storage.js');

function startIndoorHunt(env, opts = {}) {
  const doc = env.document;
  if (opts.lang && opts.lang !== 'is') {
    const map = { is: 'btnWelcomeLangIs', en: 'btnWelcomeLangEn', da: 'btnWelcomeLangDa' };
    const b = doc.getElementById(map[opts.lang]);
    if (b && !doc.getElementById('welcomeCard').classList.contains('hidden')) b.click();
    else {
      const sel = doc.getElementById('langSelect');
      sel.value = opts.lang;
      sel.dispatchEvent({ type: 'change', target: sel });
    }
  }
  const playNow = doc.getElementById('btnWelcomePlayNow');
  if (playNow && !doc.getElementById('welcomeCard').classList.contains('hidden')) playNow.click();
  else doc.getElementById('btnStart').click();

  const prompt = doc.getElementById('startPromptCard');
  if (prompt && !prompt.classList.contains('hidden')) {
    const changeBtn = doc.getElementById('btnStartPromptIndoorChange');
    const retView = doc.getElementById('startPromptIndoorReturningView');
    if (opts.radius && retView && !retView.classList.contains('hidden') && changeBtn) changeBtn.click();
    if (opts.radius) {
      const pMap = { 2: 'btnPresetRoom2', 3: 'btnPresetRoom3', 5: 'btnPresetRoom5' };
      if (pMap[opts.radius]) doc.getElementById(pMap[opts.radius]).click();
      else {
        const s = doc.getElementById('startPromptIndoorRadius');
        s.value = String(opts.radius);
        s.dispatchEvent({ type: 'input', target: s });
      }
    }
    const sameBtn = doc.getElementById('btnStartPromptIndoorSame');
    const goBtn = doc.getElementById('btnStartPromptIndoorGo');
    if (!opts.radius && retView && !retView.classList.contains('hidden') && sameBtn) sameBtn.click();
    else goBtn.click();
  }
}

function makeIndoorTutorialEnv(opts = {}) {
  const prefs = Object.assign({
    lang: 'en',
    onboardingDone: true,
    homePortalOverride: 'on',
    indoorRadiusM: 4,
    srMode: false,
    riddlesEnabled: true,
    movementChallengesEnabled: false
  }, opts.prefs || {});
  return createGameEnv({
    devSim: true,
    initialStorage: {
      [KEYS.PREFS]: JSON.stringify(prefs)
    }
  });
}

async function enterIndoorTutorial(env, opts = {}) {
  const doc = env.document;
  if (opts.startHuntFirst) {
    startIndoorHunt(env, { radius: 4 });
    await new Promise((r) => setImmediate(r));
  } else {
    await env.dev.actions.enableIndoor(false);
  }
  doc.getElementById('btnTutorial').click();
  await new Promise((r) => setImmediate(r));
  // Activate deterministic virtual clock before any tutorial transition timers are scheduled
  env.dev.advanceTime(10, 10);
  assert.equal(env.dev.getState().tutorialStep, 1, 'Tutorial must start at Step 1');
}

function advanceIndoorTutorialToStep2(env) {
  env.dev.setPlayer({ heading: 90 });
  assert.equal(env.dev.getState().tutorialStep, 2, 'Turning right to face cricket must enter Step 2');
}

function advanceIndoorTutorialToStep5AndDeliver(env) {
  const doc = env.document;
  advanceIndoorTutorialToStep2(env);
  doc.getElementById('btnAnnounce').click();
  env.dev.advanceTime(doc.getElementById('chkSrMode').checked ? 3400 : 2500, 100);
  assert.equal(env.dev.getState().tutorialStep, 3, 'Hint must advance tutorial to Step 3');
  let guard = 0;
  while (env.dev.getState().tutorialStep === 3 && guard++ < 20) {
    env.dev.walkTowardCreature(0, 0.6);
  }
  assert.equal(env.dev.getState().tutorialStep, 4, 'Walking close must advance tutorial to Step 4');
  doc.getElementById('btnInteract').click();
  const riddle = env.dev.getState().activeRiddle;
  if (riddle) {
    env.dev.actions.answerRiddle(riddle.correct);
  }
  assert.equal(env.dev.getState().tutorialStep, 5, 'Catching cricket indoors with portal on must enter Step 5');
  assert.equal(env.dev.getState().carriedCreatures.length, 1, 'Player must carry the tutorial cricket');
  env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
  if (env.dev.getState().carriedCreatures.length > 0) {
    assert.equal(env.dev.actions.deliverPortal(), true, 'Portal delivery must succeed');
  }
  assert.equal(env.dev.getState().tutorialStep, 5, 'Tutorial stays at Step 5 during 2.6 s finish delay');
  assert.equal(env.dev.getState().tutorialPendingAction, 'finish', 'Pending finish action must be queued');
}

function getRealHuntTargetUids(env) {
  return env.dev.getState().targets
    .filter((tg) => !String(tg.uid || '').startsWith('tutorial-cricket-'))
    .map((tg) => tg.uid);
}

function getHomecomingReactions(env) {
  return env.dev.story.getReactionHistory()
    .filter((r) => r.creatureId === 'cricket' && r.phase === 'homecoming');
}

function assertFinishedExactlyOnce(env, label, expectHomecomingReaction = true) {
  const st = env.dev.getState();
  const doc = env.document;
  assert.equal(st.tutorialStep, 0, `${label}: tutorialStep must be 0`);
  assert.equal(st.tutorialPendingAction, null, `${label}: tutorialPendingAction must be null`);
  assert.equal(doc.getElementById('tutorialCard').classList.contains('hidden'), true, `${label}: tutorialCard must be hidden`);
  const rowWrap = doc.getElementById('sessionControlRowWrap');
  if (rowWrap) {
    assert.equal(rowWrap.classList.contains('hidden'), false, `${label}: Restart/Exit row must be visible after tutorial ends`);
  }
  const realUids = getRealHuntTargetUids(env);
  assert.ok(realUids.length >= 1, `${label}: real hunt targets must spawn`);
  assert.equal(env.dev.story.getProgress().totalHomecomings, 1, `${label}: totalHomecomings must be recorded exactly once`);
  if (expectHomecomingReaction) {
    assert.equal(getHomecomingReactions(env).length, 1, `${label}: Pip homecoming reaction must play exactly once`);
  } else {
    assert.equal(getHomecomingReactions(env).length, 0, `${label}: Pip homecoming reaction must not play in SR-only mode`);
  }
  // Ensure subsequent idle time and repeated tab switches never re-fire endTutorial or respawn targets
  env.dev.advanceTime(4000, 200);
  doc.getElementById('tabSettings').click();
  env.dev.advanceTime(1000, 100);
  doc.getElementById('tabPlay').click();
  env.dev.advanceTime(500, 100);
  assert.deepEqual(getRealHuntTargetUids(env), realUids, `${label}: real hunt target UIDs must not respawn a second time`);
  assert.equal(env.dev.story.getProgress().totalHomecomings, 1, `${label}: totalHomecomings must stay 1`);
  if (expectHomecomingReaction) {
    assert.equal(getHomecomingReactions(env).length, 1, `${label}: Pip homecoming reaction must stay 1`);
  }
}

describe('Assignment 8A.2: Tutorial pending-action reliability across UI & lifecycle transitions', () => {
  it('Codex repro: Step 5 portal delivery -> +250ms -> tabSettings -> +3100ms -> tabPlay -> +500ms finishes once', async () => {
    const env = makeIndoorTutorialEnv();
    try {
      await enterIndoorTutorial(env);
      advanceIndoorTutorialToStep5AndDeliver(env);
      env.dev.advanceTime(250, 50);
      env.document.getElementById('tabSettings').click();
      env.dev.advanceTime(3100, 100);
      assert.equal(env.dev.getState().tutorialStep, 5, 'Must stay deferred while Settings is open');
      assert.equal(getRealHuntTargetUids(env).length, 0, 'Must not spawn real hunt while Settings is open');
      assert.equal(getHomecomingReactions(env).length, 0, 'Must not play homecoming reaction while Settings is open');
      env.document.getElementById('tabPlay').click();
      env.dev.advanceTime(500, 100);
      assertFinishedExactlyOnce(env, 'Codex tabSettings repro');
    } finally {
      env.cleanup();
    }
  });

  it('tabCollection equivalent: +250ms -> tabCollection -> +3100ms -> tabPlay finishes once', async () => {
    const env = makeIndoorTutorialEnv();
    try {
      await enterIndoorTutorial(env);
      advanceIndoorTutorialToStep5AndDeliver(env);
      env.dev.advanceTime(250, 50);
      env.document.getElementById('tabCollection').click();
      env.dev.advanceTime(3100, 100);
      assert.equal(env.dev.getState().tutorialStep, 5, 'Must stay deferred while Collection is open');
      assert.equal(getRealHuntTargetUids(env).length, 0, 'Must not spawn real hunt while Collection is open');
      assert.equal(getHomecomingReactions(env).length, 0, 'Must not play homecoming reaction while Collection is open');
      env.document.getElementById('tabPlay').click();
      env.dev.advanceTime(500, 100);
      assertFinishedExactlyOnce(env, 'tabCollection repro');
    } finally {
      env.cleanup();
    }
  });

  it('Quick Settings drawer: closing AFTER timer expires flushes once with homecoming reaction', async () => {
    const env = makeIndoorTutorialEnv();
    try {
      await enterIndoorTutorial(env);
      advanceIndoorTutorialToStep5AndDeliver(env);
      env.dev.advanceTime(250, 50);
      env.document.getElementById('btnQuickSettings').click();
      env.dev.advanceTime(3100, 100);
      assert.equal(env.dev.getState().tutorialStep, 5, 'Must stay deferred while Quick Settings is open');
      assert.equal(getHomecomingReactions(env).length, 0, 'Must not play homecoming reaction while Quick Settings is open');
      env.document.getElementById('btnCloseQuickSettings').click();
      env.dev.advanceTime(200, 50);
      assertFinishedExactlyOnce(env, 'Quick Settings close after expiry');
    } finally {
      env.cleanup();
    }
  });

  it('Quick Settings drawer: closing BEFORE timer expires preserves delay then finishes once', async () => {
    const env = makeIndoorTutorialEnv();
    try {
      await enterIndoorTutorial(env);
      advanceIndoorTutorialToStep5AndDeliver(env);
      env.dev.advanceTime(250, 50);
      env.document.getElementById('btnQuickSettings').click();
      env.dev.advanceTime(300, 50);
      env.document.getElementById('btnCloseQuickSettings').click();
      assert.equal(env.dev.getState().tutorialStep, 5, 'Must not finish prematurely before timer expires');
      assert.equal(env.dev.getState().tutorialPendingAction, 'finish', 'Pending finish must remain queued until timer expires');
      env.dev.advanceTime(2500, 100);
      assertFinishedExactlyOnce(env, 'Quick Settings close before expiry');
    } finally {
      env.cleanup();
    }
  });

  it('Pause and Resume: pausing before expiry then resuming finishes once with homecoming reaction', async () => {
    const env = makeIndoorTutorialEnv();
    try {
      await enterIndoorTutorial(env);
      advanceIndoorTutorialToStep5AndDeliver(env);
      env.dev.advanceTime(250, 50);
      env.dev.actions.pause();
      assert.equal(env.dev.getState().running, false);
      assert.equal(env.dev.getState().tutorialPendingAction, 'finish');
      env.dev.advanceTime(3000, 100);
      assert.equal(env.dev.getState().tutorialStep, 5, 'Must not finish while paused');
      env.dev.actions.start();
      assertFinishedExactlyOnce(env, 'Pause before expiry then resume');
    } finally {
      env.cleanup();
    }
  });

  it('Pause and Resume: pausing inside Settings after expiry waits on Play until resumed, then finishes once', async () => {
    const env = makeIndoorTutorialEnv();
    try {
      await enterIndoorTutorial(env);
      advanceIndoorTutorialToStep5AndDeliver(env);
      env.dev.advanceTime(250, 50);
      env.document.getElementById('tabSettings').click();
      env.dev.advanceTime(3100, 100);
      env.dev.actions.pause();
      env.document.getElementById('tabPlay').click();
      assert.equal(env.dev.getState().tutorialStep, 5, 'Returning to Play while paused must not finish tutorial');
      assert.equal(env.dev.getState().tutorialPendingAction, 'finish', 'Pending finish must stay queued while paused');
      env.dev.actions.start();
      assertFinishedExactlyOnce(env, 'Pause inside Settings after expiry');
    } finally {
      env.cleanup();
    }
  });

  it('Background/Foreground (visibilitychange): defers while hidden and respects position recovery before finishing once', async () => {
    const env = makeIndoorTutorialEnv();
    try {
      await enterIndoorTutorial(env);
      advanceIndoorTutorialToStep5AndDeliver(env);
      env.dev.advanceTime(250, 50);
      env.document.hidden = true;
      env.document.dispatchEvent({ type: 'visibilitychange' });
      env.dev.advanceTime(3100, 100);
      assert.equal(env.dev.getState().tutorialStep, 5, 'Must not finish while document.hidden is true');
      assert.equal(getRealHuntTargetUids(env).length, 0, 'Must not spawn real hunt while hidden');
      env.document.hidden = false;
      env.document.dispatchEvent({ type: 'visibilitychange' });
      if (env.dev.getState().positionRecoveryOpen) {
        assert.equal(env.dev.getState().tutorialStep, 5, 'Must wait for position confirmation before finishing tutorial');
        env.document.getElementById('btnPosRecoveryRecenter').click();
      }
      env.dev.advanceTime(500, 100);
      assertFinishedExactlyOnce(env, 'visibilitychange hidden/visible');
    } finally {
      env.cleanup();
    }
  });

  it('Background/Foreground (pagehide/pageshow): defers during pagehide and flushes once on pageshow', async () => {
    const env = makeIndoorTutorialEnv();
    try {
      await enterIndoorTutorial(env);
      advanceIndoorTutorialToStep5AndDeliver(env);
      env.dev.advanceTime(250, 50);
      env.document.hidden = true;
      env.window.dispatchEvent({ type: 'pagehide' });
      env.dev.advanceTime(3100, 100);
      assert.equal(env.dev.getState().tutorialStep, 5, 'Must not finish during pagehide');
      env.document.hidden = false;
      env.window.dispatchEvent({ type: 'pageshow' });
      if (env.dev.getState().positionRecoveryOpen) {
        assert.equal(env.dev.getState().tutorialStep, 5, 'Must respect position recovery after pageshow');
        env.document.getElementById('btnPosRecoveryRecenter').click();
      }
      env.dev.advanceTime(500, 100);
      assertFinishedExactlyOnce(env, 'pagehide/pageshow');
    } finally {
      env.cleanup();
    }
  });

  it('Audio recovery blocking: pending finish waits until interrupted audio recovers, then spawns once', async () => {
    const env = makeIndoorTutorialEnv();
    try {
      await enterIndoorTutorial(env);
      advanceIndoorTutorialToStep5AndDeliver(env);
      const ctx = env.audioContexts[0];
      ctx.state = 'interrupted';
      const origResume = ctx.resume;
      ctx.resume = async () => { ctx.state = 'interrupted'; };
      env.dev.advanceTime(250, 50);
      env.document.hidden = true;
      env.document.dispatchEvent({ type: 'visibilitychange' });
      env.dev.advanceTime(3100, 100);
      env.document.hidden = false;
      env.document.dispatchEvent({ type: 'visibilitychange' });
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(env.dev.getState().audioRecoveryOpen, true, 'Audio recovery banner must be open');
      assert.equal(env.dev.getState().tutorialStep, 5, 'Must not finish tutorial while audio recovery is open');
      if (env.dev.getState().positionRecoveryOpen) {
        env.document.getElementById('btnPosRecoveryRecenter').click();
        assert.equal(env.dev.getState().tutorialStep, 5, 'Must still wait while audio recovery is open after position confirm');
      }
      ctx.resume = origResume;
      ctx.state = 'running';
      env.document.getElementById('btnAudioRecoveryRetry').click();
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(env.dev.getState().audioRecoveryOpen, false, 'Audio recovery banner must close after retry succeeds');
      assertFinishedExactlyOnce(env, 'audio recovery flush');
    } finally {
      env.cleanup();
    }
  });

  it('Language changes (is, en, da) mid-transition in Settings flush once in the selected language', async () => {
    const env = makeIndoorTutorialEnv({ prefs: { lang: 'is', homePortalOverride: 'off' } });
    try {
      await enterIndoorTutorial(env);
      advanceIndoorTutorialToStep2(env);
      env.document.getElementById('btnAnnounce').click();
      env.dev.advanceTime(2500, 100);
      let guard = 0;
      while (env.dev.getState().tutorialStep === 3 && guard++ < 20) env.dev.walkTowardCreature(0, 0.6);
      env.document.getElementById('btnInteract').click();
      const riddle = env.dev.getState().activeRiddle;
      if (riddle) env.dev.actions.answerRiddle(riddle.correct);
      assert.equal(env.dev.getState().tutorialPendingAction, 'finish');

      const langSelect = env.document.getElementById('langSelect');
      env.dev.advanceTime(250, 50);
      env.document.getElementById('tabSettings').click();
      langSelect.value = 'en';
      langSelect.dispatchEvent({ type: 'change', target: langSelect });
      env.dev.advanceTime(1500, 100);
      langSelect.value = 'da';
      langSelect.dispatchEvent({ type: 'change', target: langSelect });
      env.dev.advanceTime(1800, 100);

      assert.equal(env.dev.getState().tutorialStep, 4, 'Non-portal finish must NOT fire while Settings is open');
      assert.equal(getRealHuntTargetUids(env).length, 0, 'Must not spawn real hunt while Settings is open');
      env.document.getElementById('tabPlay').click();
      env.dev.advanceTime(300, 50);
      assert.equal(env.dev.getState().tutorialStep, 0, 'Must finish after returning from Settings');
      assert.equal(env.dev.getState().tutorialPendingAction, null);
      assert.ok(getRealHuntTargetUids(env).length >= 1, 'Real hunt must spawn after return');
      const spoken = env.dev.audio.inspect().lastSpokenText || '';
      assert.match(spoken, /Tillykke!|gennemført|lydeventyr/i, `Expected Danish completion text, got: ${spoken}`);
      assert.equal(env.document.documentElement.lang, 'da');
    } finally {
      env.cleanup();
    }
  });

  it('Screen Reader Mode (chkSrMode ON): non-portal finish defers across Settings without mutating #srLive/tutorialCard, and Step 5 portal delivery finishes once with no duplicate', async () => {
    const env = makeIndoorTutorialEnv({ prefs: { srMode: true, homePortalOverride: 'off' } });
    try {
      await enterIndoorTutorial(env);
      advanceIndoorTutorialToStep2(env);
      const doc = env.document;
      const srEl = doc.getElementById('srLive');
      const tutBadge = doc.getElementById('tutorialStepBadge');
      doc.getElementById('btnAnnounce').click();
      env.dev.advanceTime(3400, 100);
      let guard = 0;
      while (env.dev.getState().tutorialStep === 3 && guard++ < 20) env.dev.walkTowardCreature(0, 0.6);
      doc.getElementById('btnInteract').click();
      const riddle = env.dev.getState().activeRiddle;
      if (riddle) env.dev.actions.answerRiddle(riddle.correct);
      assert.equal(env.dev.getState().tutorialPendingAction, 'finish');

      const tutHiddenBefore = doc.getElementById('tutorialCard').classList.contains('hidden');
      const badgeBefore = tutBadge.textContent;
      env.dev.advanceTime(250, 50);
      doc.getElementById('tabSettings').click();
      const srInSettings = srEl.textContent;
      env.dev.advanceTime(3100, 100);
      assert.equal(env.dev.getState().tutorialStep, 4, 'Non-portal finish must defer while Settings is open in SR mode');
      assert.equal(srEl.textContent, srInSettings, '#srLive must NOT mutate while Settings is open');
      assert.equal(doc.getElementById('tutorialCard').classList.contains('hidden'), tutHiddenBefore, 'tutorialCard visibility must NOT change while Settings is open');
      assert.equal(tutBadge.textContent, badgeBefore, 'tutorialStepBadge must NOT mutate while Settings is open');

      doc.getElementById('tabPlay').click();
      env.dev.advanceTime(500, 100);
      assertFinishedExactlyOnce(env, 'SR mode non-portal tabSettings', false);
    } finally {
      env.cleanup();
    }

    // In SR mode with portal ON, speakSystem completes synchronously on delivery — verify zero duplicate spawn or announcement
    const env2 = makeIndoorTutorialEnv({ prefs: { srMode: true, homePortalOverride: 'on' } });
    try {
      await enterIndoorTutorial(env2);
      advanceIndoorTutorialToStep2(env2);
      env2.document.getElementById('btnAnnounce').click();
      env2.dev.advanceTime(3400, 100);
      let guard = 0;
      while (env2.dev.getState().tutorialStep === 3 && guard++ < 20) env2.dev.walkTowardCreature(0, 0.6);
      env2.document.getElementById('btnInteract').click();
      const riddle = env2.dev.getState().activeRiddle;
      if (riddle) env2.dev.actions.answerRiddle(riddle.correct);
      assert.equal(env2.dev.getState().tutorialStep, 5);
      env2.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      if (env2.dev.getState().carriedCreatures.length > 0) env2.dev.actions.deliverPortal();
      assertFinishedExactlyOnce(env2, 'SR mode Step 5 portal sync finish', false);
    } finally {
      env2.cleanup();
    }
  });

  it('Screen Reader Mode toggled OFF -> ON mid-delay in Settings flushes safely once on return to Play', async () => {
    const env = makeIndoorTutorialEnv({ prefs: { srMode: false } });
    try {
      await enterIndoorTutorial(env);
      advanceIndoorTutorialToStep5AndDeliver(env);
      const doc = env.document;
      const srEl = doc.getElementById('srLive');
      env.dev.advanceTime(250, 50);
      doc.getElementById('tabSettings').click();
      doc.getElementById('chkSrMode').click();
      const srInSettings = srEl.textContent;
      env.dev.advanceTime(3100, 100);
      assert.equal(srEl.textContent, srInSettings, '#srLive must stay untouched while Settings is open');
      assert.equal(env.dev.getState().tutorialStep, 5, 'Must stay pending in Settings after SR toggle');
      doc.getElementById('tabPlay').click();
      env.dev.advanceTime(500, 100);
      assertFinishedExactlyOnce(env, 'SR toggled ON mid-delay', false);
    } finally {
      env.cleanup();
    }
  });

  it('Repeated rapid navigation during Step 5 finish transition executes endTutorial exactly once', async () => {
    const env = makeIndoorTutorialEnv();
    try {
      await enterIndoorTutorial(env);
      advanceIndoorTutorialToStep5AndDeliver(env);
      const doc = env.document;
      env.dev.advanceTime(150, 50);
      doc.getElementById('tabSettings').click();
      env.dev.advanceTime(500, 100);
      doc.getElementById('tabCollection').click();
      env.dev.advanceTime(600, 100);
      doc.getElementById('tabSettings').click();
      env.dev.advanceTime(1800, 100);
      doc.getElementById('btnQuickSettings').click();
      env.dev.advanceTime(400, 100);
      doc.getElementById('btnCloseQuickSettings').click();
      assert.equal(env.dev.getState().tutorialStep, 5, 'Closing Quick Settings while still on Settings must NOT finish tutorial');
      doc.getElementById('tabPlay').click();
      env.dev.advanceTime(200, 50);
      doc.getElementById('btnQuickSettings').click();
      doc.getElementById('btnCloseQuickSettings').click();
      assertFinishedExactlyOnce(env, 'Rapid navigation finish');
    } finally {
      env.cleanup();
    }
  });

  it('Step 2 -> Step 3 (step3 pending action): defers across Settings, Collection, and Quick Settings without mutating Play DOM/#srLive, then advances once', async () => {
    const env = makeIndoorTutorialEnv({ prefs: { srMode: true } });
    try {
      await enterIndoorTutorial(env);
      advanceIndoorTutorialToStep2(env);
      const doc = env.document;
      const srEl = doc.getElementById('srLive');
      const badgeEl = doc.getElementById('tutorialStepBadge');

      doc.getElementById('btnAnnounce').click();
      assert.equal(env.dev.getState().tutorialPendingAction, 'step3');
      env.dev.advanceTime(250, 50);
      doc.getElementById('tabSettings').click();
      const srBefore = srEl.textContent;
      const badgeBefore = badgeEl.textContent;

      env.dev.advanceTime(1200, 100);
      doc.getElementById('tabCollection').click();
      env.dev.advanceTime(1200, 100);
      doc.getElementById('tabSettings').click();
      env.dev.advanceTime(1500, 100);

      assert.equal(env.dev.getState().tutorialStep, 2, 'step3 must NOT fire while Settings/Collection is open');
      assert.equal(srEl.textContent, srBefore, '#srLive must NOT mutate while browsing menus during step3 timer');
      assert.equal(badgeEl.textContent, badgeBefore, 'tutorialStepBadge must NOT mutate while browsing menus during step3 timer');

      doc.getElementById('tabPlay').click();
      assert.equal(env.dev.getState().tutorialStep, 3, 'step3 must advance cleanly upon returning to Play');
      assert.equal(env.dev.getState().tutorialPendingAction, null, 'tutorialPendingAction must clear after advancing to Step 3');
      const srAfter = srEl.textContent;
      assert.match(srAfter, /Step 3|walk/i, `Expected Step 3 instruction in #srLive, got: ${srAfter}`);

      // Verify rapid re-navigation never re-triggers Step 3 announcement
      doc.getElementById('btnQuickSettings').click();
      env.dev.advanceTime(500, 100);
      doc.getElementById('btnCloseQuickSettings').click();
      assert.equal(srEl.textContent, srAfter, 'Returning to Play after step3 already flushed must not duplicate Step 3 announcement');
    } finally {
      env.cleanup();
    }
  });

  it('Quick Settings drawer during Step 2 -> Step 3 defers expiry until drawer closes', async () => {
    const env = makeIndoorTutorialEnv({ prefs: { srMode: true } });
    try {
      await enterIndoorTutorial(env);
      advanceIndoorTutorialToStep2(env);
      const doc = env.document;
      const srEl = doc.getElementById('srLive');
      doc.getElementById('btnAnnounce').click();
      env.dev.advanceTime(200, 50);
      doc.getElementById('btnQuickSettings').click();
      const srBefore = srEl.textContent;
      env.dev.advanceTime(3500, 100);
      assert.equal(env.dev.getState().tutorialStep, 2, 'step3 must stay deferred while Quick Settings is open');
      assert.equal(srEl.textContent, srBefore, '#srLive must NOT mutate while Quick Settings is open');
      doc.getElementById('btnCloseQuickSettings').click();
      assert.equal(env.dev.getState().tutorialStep, 3, 'step3 must flush when Quick Settings closes');
      assert.equal(env.dev.getState().tutorialPendingAction, null);
    } finally {
      env.cleanup();
    }
  });

  it('Story Player and Learning Hub pause/close cleanly preserve pending finish until Play resumes', async () => {
    const env = makeIndoorTutorialEnv();
    try {
      await enterIndoorTutorial(env);
      advanceIndoorTutorialToStep5AndDeliver(env);
      env.dev.advanceTime(200, 50);
      env.dev.story.openScene('intro', { returnTab: 'play', autoPlay: false });
      env.dev.advanceTime(3100, 100);
      assert.equal(env.dev.getState().tutorialStep, 5, 'Must not finish while Story Player is open');
      env.dev.story.close({ returnTab: 'play' });
      assert.equal(env.dev.getState().tutorialStep, 5, 'Must stay pending while still paused after Story Player closes');
      env.dev.actions.start();
      assertFinishedExactlyOnce(env, 'Story Player close + resume');
    } finally {
      env.cleanup();
    }

    const env2 = makeIndoorTutorialEnv();
    try {
      await enterIndoorTutorial(env2);
      advanceIndoorTutorialToStep5AndDeliver(env2);
      env2.dev.advanceTime(200, 50);
      env2.dev.learning.openHub();
      env2.dev.advanceTime(3100, 100);
      assert.equal(env2.dev.getState().tutorialStep, 5, 'Must not finish while Learning Hub is open');
      env2.dev.learning.exit();
      assert.equal(env2.dev.getState().tutorialStep, 5, 'Must stay pending while still paused after Learning Hub closes');
      env2.dev.actions.start();
      assertFinishedExactlyOnce(env2, 'Learning Hub exit + resume');
    } finally {
      env2.cleanup();
    }
  });
});

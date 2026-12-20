'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createGameEnv } = require('./dom_harness.js');
const { KEYS } = require('../game/storage.js');

describe('Assignment 8B — Onboarding, Tutorial, Accessibility & Calibration Improvements', () => {
  it('ALPHA & CHARLIE-8B-P3/P4: cold load focuses #welcomeTitle, exposes SR & Done outside collapsed options, and preserves ARIA invariants', () => {
    const env = createGameEnv({ devSim: true, search: '?devsim=1' });
    try {
      const doc = env.document;
      assert.equal(doc.activeElement && doc.activeElement.id, 'welcomeTitle');
      const sec = doc.getElementById('secWelcomeOptions');
      const isInside = (el) => {
        let cur = el && el.parentElement;
        while (cur) {
          if (cur === sec) return true;
          cur = cur.parentElement;
        }
        return false;
      };
      assert.equal(isInside(doc.getElementById('btnWelcomeSr')), false, '#btnWelcomeSr must be visible outside collapsed options');
      assert.equal(isInside(doc.getElementById('btnWelcomeDone')), false, '#btnWelcomeDone must be visible outside collapsed options');
      assert.match(doc.getElementById('btnWelcomeSr').textContent, /TalkBack/i);
      assert.equal(doc.getElementById('welcomeCard').getAttribute('aria-labelledby'), 'welcomeTitle');
      assert.equal(doc.getElementById('welcomeCard').getAttribute('aria-describedby'), 'welcomeSub');
      assert.equal(doc.getElementById('tutorialCard').getAttribute('role'), 'region');
      assert.equal(doc.getElementById('introNextActionCard').getAttribute('aria-describedby'), 'introNextDesc');
      assert.equal(doc.getElementById('introNextTitle').getAttribute('aria-describedby'), 'introNextDesc');
      assert.equal(doc.getElementById('posRecoveryTitle').getAttribute('aria-describedby'), 'posRecoveryDesc');
      assert.equal(doc.getElementById('audioRecoveryTitle').getAttribute('aria-describedby'), 'audioRecoveryDesc');
      assert.equal(doc.getElementById('learningHubCard').getAttribute('aria-describedby'), 'learningSub');
      assert.equal(doc.getElementById('indoorRoomCard').getAttribute('aria-describedby'), 'indoorRoomStatus');
      assert.equal(doc.getElementById('strideCalStatus').getAttribute('role'), 'status');
      assert.equal(doc.getElementById('strideCalStatus').getAttribute('aria-live'), 'polite');

      doc.getElementById('btnWelcomeDone').click();
      for (const lang of ['is', 'en', 'da']) {
        doc.getElementById('langSelect').value = lang;
        doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
        assert.notEqual(
          doc.getElementById('btnNavLearn').textContent.trim(),
          doc.getElementById('btnLearnToPlay').textContent.trim(),
          `[${lang}] #btnNavLearn and #btnLearnToPlay must have distinct labels`
        );
      }

      const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
      const roomCardSlice = html.slice(html.indexOf('id="indoorRoomCard"'), html.indexOf('id="cviFocusCard"'));
      assert.ok(roomCardSlice.indexOf('id="btnRoomCorner2"') < roomCardSlice.indexOf('id="indoorRoomNameInput"'));
    } finally {
      env.cleanup();
    }
  });

  it('DELTA-8B-P1 & ALPHA-8B-1: rapid btnStart tap during pending permission is blocked for BOTH first-time and returning players', async () => {
    // First-time path
    const env = createGameEnv({ devSim: true, search: '?devsim=1' });
    try {
      const doc = env.document;
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      doc.getElementById('btnWelcomeDone').click();
      env.dev.permissions.set({ motion: 'granted', orientation: 'granted', geolocation: 'granted' });
      doc.getElementById('btnStart').click();
      doc.getElementById('btnStartPromptIndoorGo').click();
      doc.getElementById('btnStart').click();
      assert.equal(env.dev.getState().running, false, 'First-time rapid tap must not bypass enableIndoorMode');
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().running, true);
      assert.equal(env.dev.getState().introHunt.active, true, 'introHunt must remain intact after rapid tap');

      // Returning player path (hasStartedOnce === true after Exit Hunt)
      doc.getElementById('btnExitHunt').click();
      assert.equal(env.dev.getState().running, false);
      doc.getElementById('btnStart').click();
      assert.equal(env.dev.getState().startPromptOpen, true);
      doc.getElementById('btnStartPromptIndoorSame').click();
      doc.getElementById('btnStart').click();
      assert.equal(env.dev.getState().running, false, 'Returning rapid tap must not bypass enableIndoorMode');
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().running, true);
    } finally {
      env.cleanup();
    }
  });

  it('ALPHA-8B-2: non-start enableIndoorMode(false) backgrounded during await does not set sessionConfigured', async () => {
    const env = createGameEnv({ devSim: true, search: '?devsim=1' });
    try {
      const doc = env.document;
      doc.getElementById('btnWelcomeDone').click();
      env.dev.actions.enableSim();
      doc.hidden = true;
      await env.dev.actions.enableIndoor(false);
      doc.hidden = false;
      doc.dispatchEvent({ type: 'visibilitychange' });
      doc.getElementById('btnStart').click();
      assert.equal(env.dev.getState().startPromptOpen, true, 'Backgrounded non-start switch must not skip startPromptCard on next Start');
    } finally {
      env.cleanup();
    }
  });

  it('DELTA-8B-P2 & P6: startTutorial handles unsupported sensors and room mapping refreshes #indoorRoomStatus on grant', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: { [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true }) }
    });
    try {
      env.dev.permissions.set({ motion: 'unsupported', orientation: 'unsupported' });
      env.document.getElementById('btnTutorial').click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().indoorFallbackControls, true);
    } finally {
      env.cleanup();
    }

    const env2 = createGameEnv({
      devSim: true,
      initialStorage: { [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true }) }
    });
    try {
      env2.dev.permissions.set({ motion: 'granted', orientation: 'granted' });
      env2.document.getElementById('btnStart').click();
      env2.document.getElementById('btnStartPromptMapRoom').click();
      await new Promise((r) => setTimeout(r, 25));
      const statusTxt = env2.document.getElementById('indoorRoomStatus').textContent;
      assert.ok(!/Waiting for phone motion permission/i.test(statusTxt), `Status must refresh after grant, got: ${statusTxt}`);
    } finally {
      env2.cleanup();
    }
  });

  it('DELTA-8B-P8: under6 stride preset exists, fixes terminology, and notes preserved personal stride', () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({
          lang: 'en',
          onboardingDone: true,
          ageProfile: 'adult',
          strideProfile: 'custom',
          strideM: 0.71,
          personalStrideM: 0.71,
          personalStrideSource: 'calibrated',
          strideActiveSource: 'calibrated'
        })
      }
    });
    try {
      const doc = env.document;
      assert.ok(doc.getElementById('optStrideUnder6'));
      doc.getElementById('ageProfileSelect').value = 'under6';
      doc.getElementById('ageProfileSelect').dispatchEvent({ type: 'change', target: doc.getElementById('ageProfileSelect') });
      const sum = doc.getElementById('ageProfileSummary').textContent;
      assert.match(sum, /Stride length/i);
      assert.ok(!/step sensitivity/i.test(sum), 'Summary must not mislabel stride length as step sensitivity');
      assert.match(sum, /0\.71/, 'Preserved personal stride must be displayed after age switch');
    } finally {
      env.cleanup();
    }
  });

  it('FOXTROT & CHARLIE-8B-P1/P2 & GOLF-8B-P3/P4: introHunt completion avoids contradictory #btnInteract, suppresses srMode double echo, and clears portal hold', async () => {
    const env = createGameEnv({
      devSim: true,
      search: '?devsim=1',
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true, homePortalEnabled: true, srMode: true, riddlesEnabled: false, movementChallenges: false })
      }
    });
    try {
      const doc = env.document;
      doc.getElementById('btnStart').click();
      doc.getElementById('btnStartPromptIndoorGo').click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().introHunt.active, true);
      const tg = env.dev.getState().targets[0];
      env.dev.setPlayer({ x: tg.x, y: tg.y, heading: 0 });
      env.dev.actions.interact();
      // With srMode ON, playPortalVoice onDone fires synchronously, releasing portalBeaconHoldUntil immediately
      assert.equal(env.dev.getState().portalBeaconHoldUntil || 0, 0, 'portalBeaconHoldUntil must clear when carry_1 callback runs');
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      env.dev.actions.deliverPortal();
      assert.equal(env.dev.getState().introAwaitingChoice, true);
      assert.ok(
        !/All creatures discovered/i.test(doc.getElementById('btnInteract').textContent),
        `#btnInteract must not contradict #introNextActionCard: ${doc.getElementById('btnInteract').textContent}`
      );
      assert.equal(doc.activeElement && doc.activeElement.id, 'introNextTitle');
      assert.ok(!/is now in your collection/i.test(doc.getElementById('srLive').textContent));
    } finally {
      env.cleanup();
    }
  });

  it('CHARLIE-8B-P5 & DELTA-8B-P3: fixes IS/DA terminology, typos, unused keys, and msgRoomDone button name across all 3 languages', () => {
    const i18nSrc = fs.readFileSync(path.resolve(__dirname, '..', 'game', 'i18n.js'), 'utf8');
    assert.ok(!/krikkuna/i.test(i18nSrc), 'Icelandic must use engisprettuna instead of krikkuna');
    assert.ok(!/fårekyllingen/i.test(i18nSrc), 'Danish must use græshoppen instead of fårekyllingen');
    assert.ok(!/gårumm/i.test(i18nSrc), 'Danish typo gårumm must be fixed to gårum');
    assert.ok(!/Aðgangur að hreyfiskynjara var hafnað/i.test(i18nSrc), 'Icelandic dative Aðgangi required');
    assert.ok(!/msgCalCancelledBg/i.test(i18nSrc), 'Unused msgCalCancelledBg must be removed');
    assert.ok(!/welcomeCardAria/i.test(i18nSrc), 'Unused welcomeCardAria must be removed');
    const msgRoomDoneBlocks = i18nSrc.match(/msgRoomDone:[\s\S]{0,420}/g) || [];
    assert.equal(msgRoomDoneBlocks.length, 3, 'Must check msgRoomDone in all 3 languages');
    for (const blk of msgRoomDoneBlocks) {
      assert.ok(!/Sama og síðast|Same as last time|Samme som sidst/i.test(blk), `Stale outdoor button label inside msgRoomDone: ${blk}`);
    }
  });

  it('BRAVO-8B-P1 & GOLF-8B-P7b: Outdoor Tutorial Step 4 mentions riddles and manual beckon pulls lastPlayedAt forward', async () => {
    const env = createGameEnv({ devSim: true, search: '?devsim=1' });
    try {
      const doc = env.document;
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      doc.getElementById('btnWelcomeDone').click();
      env.dev.permissions.set({ geolocation: 'granted', motion: 'granted', orientation: 'granted' });
      await env.dev.actions.enableGps();
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 8 });
      doc.getElementById('btnTutorial').click();
      env.dev.setPlayer({ heading: 90 });
      env.dev.advanceTime(200);
      env.dev.gps.walkRoute([{ x: 3, y: 0 }, { x: 6, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 0 }], 1.5, 5);
      env.dev.advanceTime(300);
      assert.equal(env.dev.getState().tutorialStep, 4);
      assert.match(doc.getElementById('tutorialText').textContent, /riddle/i, 'Outdoor Tutorial Step 4 must mention riddles when riddles are active');
    } finally {
      env.cleanup();
    }

    const env2 = createGameEnv({
      devSim: true,
      initialStorage: { [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true, introHuntCompleted: true, riddlesEnabled: false, movementChallenges: false }) }
    });
    try {
      await env2.dev.actions.enableIndoor(true);
      env2.dev.spawnEncounter({ creatureId: 'owl', distM: 3.5, bearingRelDeg: 0 });
      const dBefore = Math.hypot(env2.dev.getState().targets[0].x, env2.dev.getState().targets[0].y);
      const ok = env2.dev.actions.beckon();
      assert.equal(ok, true);
      const dAfter = Math.hypot(env2.dev.getState().targets[0].x, env2.dev.getState().targets[0].y);
      assert.ok(dAfter < dBefore - 0.5, `Manual beckon must move target closer (${dBefore} -> ${dAfter})`);
      // Check source guarantees manual beckon pulls lastPlayedAt forward and GPS denial drops stale gps_denied clip
      const gameDir = path.resolve(__dirname, '..', 'game');
      const appSrc = fs.readdirSync(gameDir).filter((f) => f.endsWith('.js')).sort().map((f) => fs.readFileSync(path.join(gameDir, f), 'utf8')).join('\n');
      assert.ok(/(?:_d\.|d\.)?speakSystem\(msg,\s*true,\s*\[`name_\$\{tg\.arch\.id\}`,\s*'beckoned'\]\);\s*(?:\}\s*)?tg\.lastPlayedAt\s*=\s*Math\.min/.test(appSrc));
      assert.ok(!/(?:_d\.)?speakSystem\((?:_d\.)?t\(\)\.msgGpsDenied,\s*true,\s*\['gps_denied'\]\)/.test(appSrc));
      assert.ok(/(?:_d\.)?speakSystem\(`\$\{(?:_d\.)?t\(\)\.msgMotionDeniedOutdoor\}\s*\$\{(?:_d\.)?t\(\)\.msgGpsWait\}`,\s*true,\s*null\)/.test(appSrc));
    } finally {
      env2.cleanup();
    }
  });
});

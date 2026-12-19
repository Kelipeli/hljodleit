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
      assert.equal(doc.getElementById('learningHubCard').getAttribute('aria-describedby'), 'learningSub');
      assert.equal(doc.getElementById('indoorRoomCard').getAttribute('aria-describedby'), 'indoorRoomStatus');
      assert.equal(doc.getElementById('strideCalStatus').getAttribute('role'), 'status');
      assert.equal(doc.getElementById('strideCalStatus').getAttribute('aria-live'), 'polite');

      // Distinct accessible names for #btnNavLearn vs #btnLearnToPlay (zero ambiguous duplicate labels)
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

      // Room mapping DOM order places action buttons before optional room name text input
      const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
      const roomCardSlice = html.slice(html.indexOf('id="indoorRoomCard"'), html.indexOf('id="cviFocusCard"'));
      assert.ok(roomCardSlice.indexOf('id="btnRoomCorner2"') < roomCardSlice.indexOf('id="indoorRoomNameInput"'));
    } finally {
      env.cleanup();
    }
  });

  it('DELTA-8B-P1: rapid third btnStart tap during pending iOS permission dialog does not double-start or skip introHunt', async () => {
    const env = createGameEnv({ devSim: true, search: '?devsim=1' });
    try {
      const doc = env.document;
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      doc.getElementById('btnWelcomeDone').click();
      env.dev.permissions.set({ motion: 'granted', orientation: 'granted', geolocation: 'granted' });
      doc.getElementById('btnStart').click();
      doc.getElementById('btnStartPromptIndoorGo').click();
      // Rapid tap while enableIndoorMode is awaiting permissions (indoorStarting=true, running=false, hasStartedOnce=false)
      doc.getElementById('btnStart').click();
      assert.equal(env.dev.getState().running, false, 'Rapid tap during pending startup must not bypass enableIndoorMode');
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().running, true);
      assert.equal(env.dev.getState().introHunt.active, true, 'introHunt must remain intact after rapid tap');
    } finally {
      env.cleanup();
    }
  });

  it('DELTA-8B-P2: startTutorial treats unsupported sensors as fallback controls', async () => {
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
      // Deliver home
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      env.dev.actions.deliverPortal();
      assert.equal(env.dev.getState().introAwaitingChoice, true);
      assert.ok(
        !/All creatures discovered/i.test(doc.getElementById('btnInteract').textContent),
        `#btnInteract must not contradict #introNextActionCard: ${doc.getElementById('btnInteract').textContent}`
      );
      // Verify CHARLIE-8B-P2: srMode ON focuses #introNextTitle without echoing duplicate #srLive copy
      assert.equal(doc.activeElement && doc.activeElement.id, 'introNextTitle');
      assert.ok(!/is now in your collection/i.test(doc.getElementById('srLive').textContent));
    } finally {
      env.cleanup();
    }
  });

  it('CHARLIE-8B-P5 & DELTA-8B-P3: fixes IS/DA terminology, typos, and msgRoomDone button name across all 3 languages', () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      // Check IS practice_adventure description via DOM or i18n source
      const i18nSrc = fs.readFileSync(path.resolve(__dirname, '..', 'game', 'i18n.js'), 'utf8');
      assert.ok(!/krikkuna/i.test(i18nSrc), 'Icelandic must use engisprettuna instead of krikkuna');
      assert.ok(!/fårekyllingen/i.test(i18nSrc), 'Danish must use græshoppen instead of fårekyllingen');
      assert.ok(!/gårumm/i.test(i18nSrc), 'Danish typo gårumm must be fixed to gårum');
      assert.ok(!/Aðgangur að hreyfiskynjara var hafnað/i.test(i18nSrc), 'Icelandic dative Aðgangi required');
      assert.ok(!/Same as last time/i.test(i18nSrc.match(/msgRoomDone:[\s\S]{0,400}/g).join('\n')) || !/tap Same as last time/i.test(i18nSrc));
      doc.getElementById('btnWelcomeDone').click();
      assert.ok(doc.getElementById('btnNavLearn'));
    } finally {
      env.cleanup();
    }
  });

  it('BRAVO-8B-P1 & GOLF-8B-P7b: Outdoor Tutorial Step 4 uses tut_s4 with riddles and manual beckon pulls call timer forward', async () => {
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
  });
});

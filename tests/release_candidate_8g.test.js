'use strict';

// SoundSeekers 2.0 — Assignment 8G release-candidate regression tests.
// Covers all 5 owner decisions plus verified Category A fixes across is/en/da.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { createGameEnv } = require('./dom_harness.js');
const PlayPortal = require('../game/play-portal.js');
const PlayTick = require('../game/play-tick.js');
const PlayControls = require('../game/play-controls.js');
const I18NMod = require('../game/i18n.js');

const GAME_ROOT = path.resolve(__dirname, '..');

describe('Assignment 8G — Release Candidate Regression Suite', () => {
  it('Owner 1: keeps manual lure (#btnBeckonWrap) visible outdoors without Calm Mode across is/en/da', () => {
    for (const lang of ['is', 'en', 'da']) {
      const env = createGameEnv({ lang, ageProfile: 'age6to12', calmMode: false, onboardingDone: true });
      const doc = env.document;
      env.dev.actions.enableSim();
      env.dev.advanceTime(200);
      const wrap = doc.getElementById('btnBeckonWrap');
      assert.ok(wrap, `btnBeckonWrap missing (${lang})`);
      assert.equal(wrap.classList.contains('hidden'), false, `btnBeckonWrap must stay visible outdoors in ${lang} with Calm Mode OFF`);
      env.cleanup();
    }
  });

  it('Owner 2: defaults Home Portal OFF for under6 indoors, syncs checkbox on profile switch and prefs load, and releases carried creatures cleanly', () => {
    const env = createGameEnv({ lang: 'en', ageProfile: 'under6', onboardingDone: true });
    const doc = env.document;
    env.dev.advanceTime(100);
    const ageSel = doc.getElementById('ageProfileSelect');
    ageSel.value = 'under6';
    ageSel.dispatchEvent({ type: 'change', target: ageSel });
    assert.equal(env.dev.getState().homePortalActive, false, 'under6 indoor default must have portal OFF');
    assert.equal(doc.getElementById('chkHomePortal').checked, false, 'chkHomePortal must reflect OFF default for under6');

    // Switch to age6to12 -> portal ON; carry a creature -> switch back to under6 -> releases cleanly instead of stranding
    ageSel.value = 'age6to12';
    ageSel.dispatchEvent({ type: 'change', target: ageSel });
    assert.equal(env.dev.getState().homePortalActive, true);
    assert.equal(doc.getElementById('chkHomePortal').checked, true);

    env.dev.actions.start();
    env.dev.advanceTime(150);
    env.dev.setPlayer({ x: 3.0, y: 0, heading: 90 });
    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.3, bearingRelDeg: 0, noTimeout: true });
    env.dev.advanceTime(200);
    doc.getElementById('btnInteract').click();
    env.dev.advanceTime(200);
    assert.equal(env.dev.getState().carriedCreatures.length, 1, 'age6to12 indoor catch should be carried');

    ageSel.value = 'under6';
    ageSel.dispatchEvent({ type: 'change', target: ageSel });
    assert.equal(env.dev.getState().homePortalActive, false);
    assert.equal(doc.getElementById('chkHomePortal').checked, false);
    assert.equal(env.dev.getState().carriedCreatures.length, 0, 'switching to under6 mid-escort must release carried creatures');

    // Explicit override ON still works for under6
    doc.getElementById('chkHomePortal').click();
    assert.equal(env.dev.getState().homePortalActive, true);
    assert.equal(env.dev.getState().homePortalOverride, 'on');
    env.cleanup();
  });

  it('Owner 3: uses 3.0 m outdoor portal radius for age6to12/adult, keeps 4.5 m for under6, preserves cap=3 outdoors, and resets portalAnnouncedNear with hysteresis', () => {
    const mkCtrl = (ageProfile, mode = 'gps') => {
      const state = { mode, ageProfile, homePortalOverride: null, tutorialStep: 0, indoorRoom: {}, indoorRadiusM: 5, indoorCatchRadiusM: 1 };
      return PlayPortal.createPlayPortalController({
        state,
        isIndoorRoomActive: () => false
      });
    };
    assert.equal(mkCtrl('age6to12', 'gps').portalRadiusM(), 3.0);
    assert.equal(mkCtrl('adult', 'gps').portalRadiusM(), 3.0);
    assert.equal(mkCtrl('under6', 'gps').portalRadiusM(), 4.5);
    assert.equal(mkCtrl('age6to12', 'gps').getPortalCarryCapacity(), 3);
    assert.equal(mkCtrl('adult', 'gps').getPortalCarryCapacity(), 3);
    assert.equal(mkCtrl('under6', 'gps').getPortalCarryCapacity(), 1);
    assert.equal(mkCtrl('age6to12', 'indoor').getPortalCarryCapacity(), 1);

    const pt = PlayTick.createPlayTickController({
      state: { mode: 'gps', running: true, tutorialStep: 0, callHomeActive: true },
      t: () => ({})
    });
    assert.equal(PlayTick.pure.isRoaming({ running: true, activeRiddle: null, activeMovement: null, callHomeActive: true }, true), false, 'isRoaming invariant must remain false during Call Home');

    const tickSrc = fs.readFileSync(path.join(GAME_ROOT, 'game', 'play-tick.js'), 'utf8');
    assert.match(tickSrc, /const nearOuter = \(s\.mode === 'indoor'\) \? \(pRad \* 1\.45\) : \(pRad \+ 3\.0\);/);
    assert.match(tickSrc, /if \(s\.portalAnnouncedNear && homeDist > resetDist\) s\.portalAnnouncedNear = false;/);
    assert.match(tickSrc, /d\.playHomeCheckInChime\(\)/);
  });

  it('Owner 4: manual Call Home lets pendingRespawns finish while keeping deadlines paused, and speaks recovery reason when blocked', () => {
    const tickSrc = fs.readFileSync(path.join(GAME_ROOT, 'game', 'play-tick.js'), 'utf8');
    assert.match(tickSrc, /function areRespawnsActive\(s, f\)/);
    assert.match(tickSrc, /if \(areRespawnsActive\(s, f\) && stepPendingRespawns\(d, f\)\) return true;/);

    const spoken = [];
    const pc = PlayControls.createPlayControlsController({
      state: { callHomeActive: false, audioRecoveryOpen: true, mode: 'indoor' },
      initAudio: () => {},
      speakSystem: (msg, interrupt) => spoken.push({ msg, interrupt }),
      isPositionConfirmationRequired: () => false,
      t: () => ({ audioRecoveryDesc: 'Audio interrupted desc', posRecoveryDesc: 'Confirm position desc' })
    });
    pc.toggleCallHome();
    assert.equal(spoken.length, 1);
    assert.equal(spoken[0].msg, 'Audio interrupted desc');
    assert.equal(spoken[0].interrupt, true);

    const spoken2 = [];
    const pc2 = PlayControls.createPlayControlsController({
      state: { callHomeActive: false, audioRecoveryOpen: false, mode: 'indoor' },
      initAudio: () => {},
      speakSystem: (msg, interrupt) => spoken2.push({ msg, interrupt }),
      isPositionConfirmationRequired: () => true,
      t: () => ({ audioRecoveryDesc: 'Audio interrupted desc', posRecoveryDesc: 'Confirm position desc' })
    });
    pc2.toggleCallHome();
    assert.equal(spoken2.length, 1);
    assert.equal(spoken2[0].msg, 'Confirm position desc');
    assert.equal(spoken2[0].interrupt, true);
  });

  it('Owner 5: wraps all static button/h2 emojis in index.html, strips dynamic sparkles/headset icons, fixes Danish pronoun, and deduplicates Intro Collection button', () => {
    const html = fs.readFileSync(path.join(GAME_ROOT, 'index.html'), 'utf8');
    const body = html.slice(html.indexOf('<body'), html.indexOf('<script', html.indexOf('<body')));
    const ids = [...body.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(ids.length, new Set(ids).size, 'index.html must have zero duplicate IDs');
    const hiddenBtns = [...body.matchAll(/<button[^>]*class="[^"]*\bhidden\b[^"]*"[^>]*>/g)];
    assert.equal(hiddenBtns.length, 0, 'no <button> should carry .hidden directly');

    const lines = body.split(/\r?\n/);
    for (const l of lines) {
      if (!/<(button|h2)\b/.test(l)) continue;
      const stripped = l.replace(/<span[^>]*aria-hidden="true"[^>]*>.*?<\/span>/g, '');
      assert.equal(/\p{Extended_Pictographic}/u.test(stripped), false, `Exposed emoji on static control/heading: ${l.trim()}`);
    }
    assert.match(body, /id="cviFocusGlyph"[^>]*aria-hidden="true"/);

    // i18n checks across is/en/da
    const dict = I18NMod.I18N || I18NMod;
    for (const lang of ['is', 'en', 'da']) {
      const L = dict[lang];
      assert.equal(/\p{Extended_Pictographic}/u.test(L.portalBonusToast(1, 50)), false, `portalBonusToast leaked emoji in ${lang}`);
      assert.equal(/\p{Extended_Pictographic}/u.test(L.headsetMetaPortal(1, 3, 5, 'ahead')), false, `headsetMetaPortal leaked emoji in ${lang}`);
      assert.equal(/\p{Extended_Pictographic}/u.test(L.headsetMetaCallHome(5, 'ahead')), false, `headsetMetaCallHome leaked emoji in ${lang}`);
    }
    assert.match(dict.da.announceBtn, /Hvor er den\?/);
    assert.equal(dict.da.manBodySettings.includes('Hvor er det?'), false);
    const helpDa = I18NMod.HELP_CONTENT.da;
    assert.equal(helpDa.faq.some(([, a]) => a.includes('Hvor er det?')), false);

    // Intro collection button uses distinct viewCollectionBtn label
    const uiLangSrc = fs.readFileSync(path.join(GAME_ROOT, 'game', 'ui-language.js'), 'utf8');
    assert.match(uiLangSrc, /setTxt\('btnIntroOpenCollection', __a11y\(_c\)\.stripTrailingIcon\(L\.viewCollectionBtn \|\| L\.tabCollection\)\)/);
  });

  it('Category A fixes: ch2-ch5 regex, adult riddle override non-leak, audio-creatures in-flight race, custom-zone typo, all_found clip, and indoor tilt/safety', () => {
    const portalSrc = fs.readFileSync(path.join(GAME_ROOT, 'game', 'play-portal.js'), 'utf8');
    assert.match(portalSrc, /const numMatch = \/\^ch\(\\d\+\)\$\/\.exec\(chId\);/);

    const acSrc = fs.readFileSync(path.join(GAME_ROOT, 'game', 'audio-creatures.js'), 'utf8');
    assert.ok(acSrc.indexOf('d.setSfxLoadInFlight(true);') < acSrc.indexOf('await sfxP;'), 'setSfxLoadInFlight(true) must precede await sfxP');

    const czSrc = fs.readFileSync(path.join(GAME_ROOT, 'game', 'play-custom-zone.js'), 'utf8');
    assert.equal(czSrc.includes("$('getCustomZoneRecordRow()')"), false);

    const peSrc = fs.readFileSync(path.join(GAME_ROOT, 'game', 'play-encounter.js'), 'utf8');
    assert.match(peSrc, /respawning \? null : \['all_found'\]/);

    // Active movement step preserves indoor drift leash / safety invariants (outdoor heading stays frozen per 7D1-DELTA-1)
    const psSrc = fs.readFileSync(path.join(GAME_ROOT, 'game', 'play-sensors.js'), 'utf8');
    assert.match(psSrc, /_d\.get_indoorDriftLeash\(\)\.onStep\(stepLen, useH\)/);

    const env = createGameEnv({ lang: 'en', ageProfile: 'age6to12', onboardingDone: true });
    const ageSel = env.document.getElementById('ageProfileSelect');
    const readPrefs = () => JSON.parse(env.window.localStorage.getItem('soundseekers_prefs_v1') || '{}');
    ageSel.value = 'adult';
    ageSel.dispatchEvent({ type: 'change', target: ageSel });
    assert.equal(env.document.getElementById('chkRiddlesEnabled').checked, true);
    assert.equal(readPrefs().riddlesUserOverride ?? null, null, 'adult preset must not persist explicit riddlesUserOverride=on');
    ageSel.value = 'under6';
    ageSel.dispatchEvent({ type: 'change', target: ageSel });
    assert.equal(env.document.getElementById('chkRiddlesEnabled').checked, false);
    assert.equal(readPrefs().riddlesUserOverride ?? null, null);
    env.cleanup();
  });
});

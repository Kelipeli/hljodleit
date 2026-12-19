'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness');

function createSeededIndoorEnv(lang, prefsOverrides = {}) {
  const basePrefs = {
    prefsVersion: 3,
    lang,
    onboardingDone: true,
    hasPlayedIndoorBefore: true,
    indoorPlayMode: 'radius',
    indoorRadiusM: 2,
    ...prefsOverrides
  };
  const env = createGameEnv({
    devSim: true,
    search: '?devsim=1',
    initialStorage: {
      soundseekers_prefs_v1: JSON.stringify(basePrefs)
    }
  });
  env.dev.advanceTime(10);
  env.dev.permissions.set({ motion: 'granted', orientation: 'granted' });
  return env;
}

function isHiddenInDom(el) {
  let cur = el;
  while (cur) {
    if (cur.classList && cur.classList.contains('hidden')) return true;
    cur = cur.parentElement || cur.parentNode;
  }
  return false;
}

const LANG_EXPECT = {
  is: {
    groupAria: 'Fjarlægð frá miðju (radíus)',
    preset2: '2 m frá miðju',
    preset3: '3 m frá miðju',
    preset5: '5 m frá miðju',
    usePrevPrefix: 'Nota fyrra leiksvæði:',
    changeBtn: 'Breyta leiksvæði',
    backBtn: 'Til baka',
    cancelBtn: 'Hætta við',
    roomWord: 'Herbergi',
    radiusWord: 'Radíus',
    portalWord: 'Ævintýrahlið',
    explorerWord: 'heimareit'
  },
  en: {
    groupAria: 'Distance from center (radius)',
    preset2: '2 m from center',
    preset3: '3 m from center',
    preset5: '5 m from center',
    usePrevPrefix: 'Use previous play area:',
    changeBtn: 'Change play area',
    backBtn: 'Back',
    cancelBtn: 'Cancel',
    roomWord: 'Room',
    radiusWord: 'Radius',
    portalWord: 'Fairytale Portal',
    explorerWord: 'Home Base'
  },
  da: {
    groupAria: 'Afstand fra midten (radius)',
    preset2: '2 m fra midten',
    preset3: '3 m fra midten',
    preset5: '5 m fra midten',
    usePrevPrefix: 'Brug tidligere spilleområde:',
    changeBtn: 'Skift spilleområde',
    backBtn: 'Tilbage',
    cancelBtn: 'Annuller',
    roomWord: 'Rum',
    radiusWord: 'Radius',
    portalWord: 'Eventyrportal',
    explorerWord: 'hjemmebase'
  }
};

describe('SoundSeekers 2.0 — Simplified Indoor Startup & Calibration Reliability', () => {
  describe('Matrix: 54 Indoor Configuration Combinations (3 langs x 2 env types x 3 edits x 3 outcomes)', () => {
    const LANGUAGES = ['is', 'en', 'da'];
    const ENV_TYPES = ['radius', 'room'];
    const TRANSITIONS = [
      { label: '2m->5m preset', initialR: 2, targetR: 5, via: 'preset5' },
      { label: '5m->2m preset', initialR: 5, targetR: 2, via: 'preset2' },
      { label: '3m->4.5m slider', initialR: 3, targetR: 4.5, via: 'slider' }
    ];
    const OUTCOMES = ['reuse', 'start_new', 'cancel'];

    for (const lang of LANGUAGES) {
      for (const envType of ENV_TYPES) {
        for (const tr of TRANSITIONS) {
          for (const outcome of OUTCOMES) {
            it(`[${lang} | ${envType} | ${tr.label} | ${outcome}] preserves state, prefs, labels, ARIA, running state, and focus`, async () => {
              const exp = LANG_EXPECT[lang];
              const prefs = {
                indoorPlayMode: envType,
                indoorRadiusM: tr.initialR,
                ...(envType === 'room' ? { savedIndoorRoom: { name: 'RoomA', widthM: 4, lengthM: 6 } } : {})
              };
              const env = createSeededIndoorEnv(lang, prefs);
              const doc = env.document;

              try {
                // 1. Open indoor startup dialog -> must open in Returning Player view
                doc.getElementById('btnStart').click();
                assert.equal(env.dev.getState().startPromptOpen, true);
                assert.equal(doc.activeElement && doc.activeElement.id, 'startPromptTitle');

                const returningView = doc.getElementById('startPromptIndoorReturningView');
                const configView = doc.getElementById('startPromptIndoorConfigView');
                const sameBtn = doc.getElementById('btnStartPromptIndoorSame');
                const changeBtn = doc.getElementById('btnStartPromptIndoorChange');
                const cancelBtn = doc.getElementById('btnStartPromptCancel');
                const backBtn = doc.getElementById('btnStartPromptIndoorBack');
                const goBtn = doc.getElementById('btnStartPromptIndoorGo');
                const groupEl = doc.getElementById('indoorRoomSizeGroup');

                assert.equal(isHiddenInDom(returningView), false, 'Returning view must be visible');
                assert.equal(isHiddenInDom(sameBtn), false, 'Use previous button must be visible');
                assert.equal(isHiddenInDom(changeBtn), false, 'Change play area button must be visible');
                assert.equal(isHiddenInDom(cancelBtn), false, 'Cancel button must be visible');
                assert.equal(isHiddenInDom(configView), true, 'Config view must be hidden initially for returning players');

                // Verify accessible names & descriptions on returning view
                assert.equal(groupEl.getAttribute('aria-label'), exp.groupAria);
                assert.equal(changeBtn.textContent, exp.changeBtn);
                assert.equal(cancelBtn.textContent, exp.cancelBtn);
                assert.ok(sameBtn.textContent.startsWith(exp.usePrevPrefix), `Expected "${exp.usePrevPrefix}", got "${sameBtn.textContent}"`);
                if (envType === 'room') {
                  assert.ok(sameBtn.textContent.includes(exp.roomWord) && sameBtn.textContent.includes('4.0') && sameBtn.textContent.includes('6.0'),
                    `Room summary mismatch: "${sameBtn.textContent}"`);
                  const descText = doc.getElementById('startPromptDesc').textContent;
                  assert.ok(descText.includes('4.0') && descText.includes('6.0'), `Room description must include dimensions, got "${descText}"`);
                } else {
                  const rStr = tr.initialR.toFixed(1);
                  assert.ok(sameBtn.textContent.includes(exp.radiusWord) && sameBtn.textContent.includes(rStr),
                    `Radius summary mismatch: "${sameBtn.textContent}"`);
                  const descText = doc.getElementById('startPromptDesc').textContent;
                  assert.ok(descText.includes(rStr), `Radius description must include ${rStr}, got "${descText}"`);
                }

                // 2. Navigate to Change play area -> config view becomes visible, focus moves to heading
                changeBtn.click();
                assert.equal(isHiddenInDom(returningView), true);
                assert.equal(isHiddenInDom(configView), false);
                assert.equal(isHiddenInDom(backBtn), false);
                assert.equal(doc.activeElement && doc.activeElement.id, 'startPromptTitle');

                // Verify distance-from-center preset labels
                assert.equal(doc.getElementById('btnPresetRoom2').textContent, exp.preset2);
                assert.equal(doc.getElementById('btnPresetRoom3').textContent, exp.preset3);
                assert.equal(doc.getElementById('btnPresetRoom5').textContent, exp.preset5);
                assert.equal(backBtn.textContent, exp.backBtn);

                // 3. Apply temporary configuration change using visible controls
                const slider = doc.getElementById('startPromptIndoorRadius');
                if (tr.via === 'preset5') {
                  doc.getElementById('btnPresetRoom5').click();
                  assert.equal(doc.getElementById('btnPresetRoom5').getAttribute('aria-pressed'), 'true');
                } else if (tr.via === 'preset2') {
                  doc.getElementById('btnPresetRoom2').click();
                  assert.equal(doc.getElementById('btnPresetRoom2').getAttribute('aria-pressed'), 'true');
                } else {
                  slider.value = String(tr.targetR);
                  slider.dispatchEvent({ type: 'input', target: slider });
                  assert.equal(doc.getElementById('btnPresetRoom2').getAttribute('aria-pressed'), 'false');
                  assert.equal(doc.getElementById('btnPresetRoom3').getAttribute('aria-pressed'), 'false');
                  assert.equal(doc.getElementById('btnPresetRoom5').getAttribute('aria-pressed'), 'false');
                }
                assert.equal(slider.getAttribute('aria-valuetext'), `${tr.targetR.toFixed(1)} m`);

                // 4. Execute outcome
                if (outcome === 'reuse') {
                  backBtn.click();
                  assert.equal(isHiddenInDom(returningView), false, 'Back must return to returning view');
                  assert.equal(isHiddenInDom(configView), true, 'Back must hide config view');
                  assert.equal(doc.activeElement && doc.activeElement.id, 'startPromptTitle');
                  assert.equal(env.dev.getState().indoorRadiusM, tr.initialR, 'Back must discard provisional radius');

                  // Button label must STILL accurately promise the saved area
                  if (envType === 'room') {
                    assert.ok(sameBtn.textContent.includes('4.0') && sameBtn.textContent.includes('6.0'));
                  } else {
                    assert.ok(sameBtn.textContent.includes(tr.initialR.toFixed(1)));
                  }

                  sameBtn.click();
                  await new Promise((r) => setTimeout(r, 20));

                  const st = env.dev.getState();
                  const saved = JSON.parse(env.storage.getItem('soundseekers_prefs_v1'));
                  assert.equal(st.running, true);
                  assert.equal(st.startPromptOpen, false);
                  assert.equal(st.indoorPlayMode, envType);
                  assert.equal(saved.indoorPlayMode, envType);
                  assert.equal(st.indoorRadiusM, tr.initialR);
                  assert.equal(saved.indoorRadiusM, tr.initialR);
                  if (envType === 'room') {
                    assert.equal(st.indoorRoom.widthM, 4);
                    assert.equal(st.indoorRoom.lengthM, 6);
                    assert.equal(saved.savedIndoorRoom.widthM, 4);
                    assert.equal(saved.savedIndoorRoom.lengthM, 6);
                  }
                  assert.equal(doc.activeElement && doc.activeElement.id, 'btnStart');
                } else if (outcome === 'start_new') {
                  goBtn.click();
                  await new Promise((r) => setTimeout(r, 20));

                  const st = env.dev.getState();
                  const saved = JSON.parse(env.storage.getItem('soundseekers_prefs_v1'));
                  assert.equal(st.running, true);
                  assert.equal(st.startPromptOpen, false);
                  assert.equal(st.indoorPlayMode, 'radius');
                  assert.equal(saved.indoorPlayMode, 'radius');
                  assert.equal(st.indoorRadiusM, tr.targetR);
                  assert.equal(saved.indoorRadiusM, tr.targetR);
                  assert.equal(doc.activeElement && doc.activeElement.id, 'btnStart');
                } else {
                  cancelBtn.click();
                  await new Promise((r) => setTimeout(r, 15));

                  const st = env.dev.getState();
                  const saved = JSON.parse(env.storage.getItem('soundseekers_prefs_v1'));
                  assert.equal(st.running, false);
                  assert.equal(st.startPromptOpen, false);
                  assert.equal(st.indoorPlayMode, envType);
                  assert.equal(saved.indoorPlayMode, envType);
                  assert.equal(st.indoorRadiusM, tr.initialR);
                  assert.equal(saved.indoorRadiusM, tr.initialR);
                  if (envType === 'room') {
                    assert.equal(st.indoorRoom.widthM, 4);
                    assert.equal(st.indoorRoom.lengthM, 6);
                  }
                  assert.equal(doc.activeElement && doc.activeElement.id, 'btnStart');
                }
              } finally {
                env.cleanup();
              }
            });
          }
        }
      }
    }
  });

  describe('Additional Indoor Startup, Accessibility, Sensor & Edge-Case Coverage', () => {
    it('first-time player goes directly to configuration screen without returning menu or Back button', async () => {
      const env = createSeededIndoorEnv('en', {
        hasPlayedIndoorBefore: false,
        indoorPlayMode: 'radius',
        indoorRadiusM: 5
      });
      const doc = env.document;
      try {
        doc.getElementById('btnStart').click();
        assert.equal(env.dev.getState().startPromptOpen, true);
        assert.equal(doc.activeElement && doc.activeElement.id, 'startPromptTitle');
        assert.equal(isHiddenInDom(doc.getElementById('startPromptIndoorReturningView')), true);
        assert.equal(isHiddenInDom(doc.getElementById('startPromptIndoorConfigView')), false);
        assert.equal(isHiddenInDom(doc.getElementById('startPromptIndoorBackWrap')), true);
        assert.equal(isHiddenInDom(doc.getElementById('btnPresetRoom2')), false);
        assert.equal(isHiddenInDom(doc.getElementById('btnPresetRoom3')), false);
        assert.equal(isHiddenInDom(doc.getElementById('btnPresetRoom5')), false);
        assert.equal(isHiddenInDom(doc.getElementById('startPromptIndoorRadius')), false);
        assert.equal(isHiddenInDom(doc.getElementById('btnStartPromptIndoorGo')), false);
        assert.equal(isHiddenInDom(doc.getElementById('btnStartPromptMapRoom')), false);
        assert.equal(isHiddenInDom(doc.getElementById('btnStartPromptCancel')), false);

        doc.getElementById('btnPresetRoom3').click();
        doc.getElementById('btnStartPromptIndoorGo').click();
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(env.dev.getState().running, true);
        assert.equal(env.dev.getState().indoorRadiusM, 3);
        assert.equal(env.dev.getState().hasPlayedIndoorBefore, true);
      } finally {
        env.cleanup();
      }
    });

    it('returning player direct reuse without editing works for both circle and rectangular room', async () => {
      for (const cfg of [
        { indoorPlayMode: 'radius', indoorRadiusM: 3.5 },
        { indoorPlayMode: 'room', indoorRadiusM: 2.5, savedIndoorRoom: { name: 'Hall', widthM: 4, lengthM: 6 } }
      ]) {
        const env = createSeededIndoorEnv('en', cfg);
        const doc = env.document;
        try {
          doc.getElementById('btnStart').click();
          assert.equal(isHiddenInDom(doc.getElementById('startPromptIndoorReturningView')), false);
          assert.equal(isHiddenInDom(doc.getElementById('startPromptIndoorConfigView')), true);
          doc.getElementById('btnStartPromptIndoorSame').click();
          await new Promise((r) => setTimeout(r, 20));
          const st = env.dev.getState();
          assert.equal(st.running, true);
          assert.equal(st.indoorPlayMode, cfg.indoorPlayMode);
          assert.equal(st.indoorRadiusM, cfg.indoorRadiusM);
          if (cfg.indoorPlayMode === 'room') {
            assert.equal(st.indoorRoom.widthM, 4);
            assert.equal(st.indoorRoom.lengthM, 6);
          }
        } finally {
          env.cleanup();
        }
      }
    });

    it('Escape cancels consistently from both returning view and edited config view and restores focus', () => {
      const env = createSeededIndoorEnv('is', { indoorPlayMode: 'radius', indoorRadiusM: 2 });
      const doc = env.document;
      try {
        // From returning view
        doc.getElementById('btnStart').click();
        doc.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault() {} });
        assert.equal(env.dev.getState().startPromptOpen, false);
        assert.equal(env.dev.getState().running, false);
        assert.equal(doc.activeElement && doc.activeElement.id, 'btnStart');

        // From config view after provisional edit
        doc.getElementById('btnStart').click();
        doc.getElementById('btnStartPromptIndoorChange').click();
        doc.getElementById('btnPresetRoom5').click();
        assert.equal(env.dev.getState().indoorRadiusM, 5);
        doc.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault() {} });
        assert.equal(env.dev.getState().startPromptOpen, false);
        assert.equal(env.dev.getState().running, false);
        assert.equal(env.dev.getState().indoorRadiusM, 2, 'Escape must restore saved radius');
        assert.equal(doc.activeElement && doc.activeElement.id, 'btnStart');
      } finally {
        env.cleanup();
      }
    });

    it('repeated opening and closing does not accumulate stale state and starts game cleanly once', async () => {
      const env = createSeededIndoorEnv('en', { indoorPlayMode: 'radius', indoorRadiusM: 2 });
      const doc = env.document;
      try {
        for (let i = 0; i < 8; i++) {
          doc.getElementById('btnStart').click();
          doc.getElementById('btnStartPromptIndoorChange').click();
          doc.getElementById(i % 2 === 0 ? 'btnPresetRoom5' : 'btnPresetRoom3').click();
          if (i % 2 === 0) {
            doc.getElementById('btnStartPromptIndoorBack').click();
            doc.getElementById('btnStartPromptCancel').click();
          } else {
            doc.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault() {} });
          }
          assert.equal(env.dev.getState().indoorRadiusM, 2);
          assert.equal(env.dev.getState().running, false);
        }
        doc.getElementById('btnStart').click();
        doc.getElementById('btnStartPromptIndoorSame').click();
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(env.dev.getState().running, true);
        assert.equal(env.dev.getState().indoorRadiusM, 2);
      } finally {
        env.cleanup();
      }
    });

    it('room mapping completion from startup preserves original background radius and opens returning view for new room', async () => {
      const env = createSeededIndoorEnv('en', { indoorPlayMode: 'radius', indoorRadiusM: 2 });
      const doc = env.document;
      try {
        doc.getElementById('btnStart').click();
        doc.getElementById('btnStartPromptIndoorChange').click();
        // Provisional edit to 5m before deciding to Map Room instead
        doc.getElementById('btnPresetRoom5').click();
        doc.getElementById('btnStartPromptMapRoom').click();
        await new Promise((r) => setTimeout(r, 20));

        assert.equal(doc.getElementById('indoorRoomCard').classList.contains('hidden'), false);
        assert.equal(env.dev.getState().indoorRadiusM, 2, 'Entering room mapping must discard provisional 5m radius');

        env.dev.sensors.walkIndoorSteps(8, { vertAmp: 2.4, intervalMs: 500 });
        doc.getElementById('btnRoomCorner2').click();
        env.dev.sensors.walkIndoorSteps(6, { vertAmp: 2.4, intervalMs: 500 });
        doc.getElementById('btnRoomFinish').click();

        assert.equal(env.dev.getState().indoorPlayMode, 'room');
        assert.equal(env.dev.getState().indoorRadiusM, 2, 'Finishing room mapping must keep original 2m background circle radius');
        assert.equal(env.dev.getState().startPromptOpen, true);
        assert.equal(isHiddenInDom(doc.getElementById('startPromptIndoorReturningView')), false);
        assert.ok(doc.getElementById('btnStartPromptIndoorSame').textContent.includes('Room'));
      } finally {
        env.cleanup();
      }
    });

    it('room mapping cancellation from startup returns to config screen with focus restored and radius intact', async () => {
      const env = createSeededIndoorEnv('en', { indoorPlayMode: 'radius', indoorRadiusM: 3 });
      const doc = env.document;
      try {
        doc.getElementById('btnStart').click();
        doc.getElementById('btnStartPromptIndoorChange').click();
        doc.getElementById('btnPresetRoom5').click();
        doc.getElementById('btnStartPromptMapRoom').click();
        await new Promise((r) => setTimeout(r, 20));

        doc.getElementById('btnRoomCancel').focus();
        doc.getElementById('btnRoomCancel').click();
        assert.equal(env.dev.getState().startPromptOpen, true);
        assert.equal(isHiddenInDom(doc.getElementById('startPromptIndoorConfigView')), false);
        assert.equal(env.dev.getState().indoorRadiusM, 3);
        assert.equal(doc.activeElement && doc.activeElement.id, 'btnStartPromptMapRoom');
      } finally {
        env.cleanup();
      }
    });

    it('handles motion permission denial, orientation permission denial, and missing sensor support without corrupting saved radius', async () => {
      for (const permCase of [
        { name: 'motion denied', perm: { motion: 'denied', orientation: 'granted' }, expectFallback: true },
        { name: 'orientation denied', perm: { motion: 'granted', orientation: 'denied' }, expectFallback: true },
        { name: 'sensors unsupported', perm: { motion: 'unsupported', orientation: 'unsupported' }, expectFallback: false }
      ]) {
        const env = createSeededIndoorEnv('en', { indoorPlayMode: 'radius', indoorRadiusM: 2 });
        const doc = env.document;
        try {
          env.dev.permissions.set(permCase.perm);
          doc.getElementById('btnStart').click();
          doc.getElementById('btnStartPromptIndoorSame').click();
          await new Promise((r) => setTimeout(r, 25));
          const st = env.dev.getState();
          const saved = JSON.parse(env.storage.getItem('soundseekers_prefs_v1'));
          assert.equal(st.indoorRadiusM, 2, `${permCase.name}: runtime radius must remain 2`);
          assert.equal(saved.indoorRadiusM, 2, `${permCase.name}: persisted radius must remain 2`);
          assert.equal(st.running, true, `${permCase.name}: indoor mode must start cleanly`);
          if (permCase.expectFallback) {
            assert.equal(st.indoorFallbackControls, true, `${permCase.name}: fallback controls must activate`);
          }
        } finally {
          env.cleanup();
        }
      }
    });

    it('screen-reader-only mode avoids duplicate live speech and isolates background modal content', () => {
      const env = createSeededIndoorEnv('en', { srMode: true, indoorPlayMode: 'radius', indoorRadiusM: 3 });
      const doc = env.document;
      try {
        doc.getElementById('srLive').textContent = '';
        doc.getElementById('btnStart').click();
        assert.equal(doc.activeElement && doc.activeElement.id, 'startPromptTitle');
        assert.equal(doc.getElementById('mainPlayCard').getAttribute('aria-hidden'), 'true');
        assert.equal(doc.getElementById('srLive').textContent, '', 'SR-only mode must not duplicate heading into #srLive');

        doc.getElementById('btnStartPromptIndoorChange').click();
        assert.equal(doc.activeElement && doc.activeElement.id, 'startPromptTitle');
        assert.equal(doc.getElementById('srLive').textContent, '', 'SR-only mode must not duplicate heading on view switch');

        doc.getElementById('btnStartPromptIndoorBack').click();
        assert.equal(doc.activeElement && doc.activeElement.id, 'startPromptTitle');
        assert.equal(doc.getElementById('srLive').textContent, '', 'SR-only mode must not duplicate heading on Back');
      } finally {
        env.cleanup();
      }
    });

    it('adapts naturally to Fairytale Portal ON/OFF and Explorer mode across languages', () => {
      for (const lang of ['is', 'en', 'da']) {
        const exp = LANG_EXPECT[lang];
        // Portal ON + Fairytale
        const envPortal = createSeededIndoorEnv(lang, { homePortalOverride: 'on', toneStyle: 'fairytale', indoorRadiusM: 3 });
        try {
          envPortal.document.getElementById('btnStart').click();
          assert.ok(envPortal.document.getElementById('startPromptDesc').textContent.includes(exp.portalWord),
            `[${lang}] Portal ON returning desc must mention ${exp.portalWord}`);
        } finally {
          envPortal.cleanup();
        }

        // Portal ON + Explorer
        const envExp = createSeededIndoorEnv(lang, { homePortalOverride: 'on', toneStyle: 'explorer', indoorRadiusM: 3 });
        try {
          envExp.document.getElementById('btnStart').click();
          const retDesc = envExp.document.getElementById('startPromptDesc').textContent;
          assert.ok(retDesc.toLowerCase().includes(exp.explorerWord.toLowerCase()),
            `[${lang}] Explorer returning desc must mention ${exp.explorerWord}, got "${retDesc}"`);
          assert.ok(!retDesc.includes(exp.portalWord),
            `[${lang}] Explorer returning desc must not mention ${exp.portalWord}`);
        } finally {
          envExp.cleanup();
        }

        // Portal OFF
        const envNoPortal = createSeededIndoorEnv(lang, { homePortalOverride: 'off', toneStyle: 'fairytale', indoorRadiusM: 3 });
        try {
          envNoPortal.document.getElementById('btnStart').click();
          const retDesc = envNoPortal.document.getElementById('startPromptDesc').textContent;
          assert.ok(!retDesc.includes(exp.portalWord), `[${lang}] Portal OFF returning desc must not mention ${exp.portalWord}`);
          assert.ok(retDesc.includes('3.0'), `[${lang}] Portal OFF returning desc must include radius 3.0`);
        } finally {
          envNoPortal.cleanup();
        }
      }
    });

    it('works cleanly across all three age profiles (under6, age6to12, adult)', async () => {
      for (const ageProfile of ['under6', 'age6to12', 'adult']) {
        const env = createSeededIndoorEnv('en', { ageProfile, indoorPlayMode: 'radius', indoorRadiusM: 2.5 });
        const doc = env.document;
        try {
          doc.getElementById('btnStart').click();
          doc.getElementById('btnStartPromptIndoorChange').click();
          doc.getElementById('btnPresetRoom5').click();
          doc.getElementById('btnStartPromptIndoorBack').click();
          doc.getElementById('btnStartPromptIndoorSame').click();
          await new Promise((r) => setTimeout(r, 20));
          assert.equal(env.dev.getState().running, true, `${ageProfile} must start`);
          assert.equal(env.dev.getState().indoorRadiusM, 2.5, `${ageProfile} must keep 2.5m`);
        } finally {
          env.cleanup();
        }
      }
    });

    it('rapid repeated button activation starts the game cleanly once without corrupting state', async () => {
      const env = createSeededIndoorEnv('en', { indoorPlayMode: 'radius', indoorRadiusM: 2 });
      const doc = env.document;
      try {
        doc.getElementById('btnStart').click();
        const sameBtn = doc.getElementById('btnStartPromptIndoorSame');
        for (let i = 0; i < 5; i++) {
          sameBtn.click();
        }
        await new Promise((r) => setTimeout(r, 25));
        assert.equal(env.dev.getState().running, true);
        assert.equal(env.dev.getState().startPromptOpen, false);
        assert.equal(env.dev.getState().indoorRadiusM, 2);
      } finally {
        env.cleanup();
      }
    });

    it('enforces accessibility DOM invariants: no hidden class directly on buttons in startPromptCard', () => {
      const env = createSeededIndoorEnv('en', { indoorPlayMode: 'radius', indoorRadiusM: 2 });
      const doc = env.document;
      try {
        const btnIds = [
          'btnStartPromptIndoorSame',
          'btnStartPromptIndoorChange',
          'btnStartPromptIndoorBack',
          'btnPresetRoom2',
          'btnPresetRoom3',
          'btnPresetRoom5',
          'btnStartPromptIndoorGo',
          'btnStartPromptMapRoom',
          'btnStartPromptCancel'
        ];
        doc.getElementById('btnStart').click();
        for (const id of btnIds) {
          const el = doc.getElementById(id);
          assert.ok(el, `Missing expected button #${id}`);
          assert.equal(el.classList.contains('hidden'), false, `Button #${id} must never carry .hidden directly`);
        }
        doc.getElementById('btnStartPromptIndoorChange').click();
        for (const id of btnIds) {
          const el = doc.getElementById(id);
          assert.equal(el.classList.contains('hidden'), false, `Button #${id} must never carry .hidden directly in config view`);
        }
      } finally {
        env.cleanup();
      }
    });
  });
});

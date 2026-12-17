'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness');
const { I18N } = require('../game/i18n');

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

describe('SoundSeekers 2.0 — Assignment 5D Part 1: Position Recovery Announcements & Focus', () => {
  for (const lang of ['en', 'is', 'da']) {
    it(`[${lang}] Paused GPS -> Indoor and pressing Start prioritizes recovery instructions, suppresses hunt-start/movement speech, focuses #posRecoveryTitle, and blocks movement`, async () => {
      const env = createGameEnv({ devSim: true });
      try {
        const doc = env.document;
        const L = I18N[lang];
        await startIndoorHunt(env, { presetId: 'btnPresetRoom3', lang, portal: true });
        env.dev.setPlayer({ x: 0.65, y: 0.82, heading: 45 });

        // Switch to outdoor GPS and pause outdoor gameplay
        env.dev.permissions.set({ geolocation: 'granted' });
        switchModeCheckbox(doc, 'chkModeOutdoor');
        await new Promise((r) => setTimeout(r, 25));
        if (env.dev.getState().running) doc.getElementById('btnStart').click();
        assert.equal(env.dev.getState().running, false);

        // Switch back to indoor mode -> position confirmation required
        const spokenBeforeSwitch = env.utterances.length;
        switchModeCheckbox(doc, 'chkModeIndoor');
        await new Promise((r) => setTimeout(r, 25));

        assert.equal(env.dev.getState().mode, 'indoor');
        assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
        assert.equal(env.dev.getState().positionRecoveryOpen, true);
        assert.equal(doc.activeElement && doc.activeElement.id, 'posRecoveryTitle', `[${lang}] Focus must move to #posRecoveryTitle when switching back to indoor with confirmation required`);

        const switchUtterances = env.utterances.slice(spokenBeforeSwitch).map((u) => u.text);
        assert.equal(switchUtterances.length, 1, `[${lang}] Mode switch should emit exactly one recovery announcement without duplicates; got: ${JSON.stringify(switchUtterances)}`);
        assert.ok(switchUtterances[0].includes(L.posRecoveryTitle), `[${lang}] Switch announcement must include posRecoveryTitle; got: ${switchUtterances[0]}`);
        assert.equal(switchUtterances[0].includes(L.msgIndoorStart), false, `[${lang}] Must suppress ordinary msgIndoorStart while confirmation is required`);

        // Focus btnStart and press Start without resolving position confirmation
        const btnStart = doc.getElementById('btnStart');
        btnStart.focus();
        assert.equal(doc.activeElement && doc.activeElement.id, 'btnStart');
        const spokenBeforeStart = env.utterances.length;
        btnStart.click();

        const startUtterances = env.utterances.slice(spokenBeforeStart).map((u) => u.text);
        assert.equal(startUtterances.length, 1, `[${lang}] Pressing Start during confirmation should emit one recovery announcement; got: ${JSON.stringify(startUtterances)}`);
        assert.ok(startUtterances[0].includes(L.posRecoveryTitle), `[${lang}] Pressing Start must announce posRecoveryTitle; got: ${startUtterances[0]}`);
        assert.equal(startUtterances[0].includes(L.msgResume), false, `[${lang}] Must not announce ordinary resume message while blocked`);
        assert.equal(doc.activeElement && doc.activeElement.id, 'posRecoveryTitle', `[${lang}] Focus must move from btnStart to #posRecoveryTitle`);

        // Movement must remain blocked until player resolves confirmation
        env.dev.sensors.walkIndoorSteps(3);
        const afterSteps = env.dev.getState();
        assert.ok(
          Math.abs(afterSteps.player.x - 0.65) < 0.01 && Math.abs(afterSteps.player.y - 0.82) < 0.01,
          `[${lang}] Indoor displacement must remain blocked until confirmation is resolved`
        );
      } finally {
        env.cleanup();
      }
    });

    it(`[${lang}] Running GPS -> Indoor prioritizes recovery instructions, moves focus to #posRecoveryTitle, avoids duplicate announcements, and blocks movement`, async () => {
      const env = createGameEnv({ devSim: true });
      try {
        const doc = env.document;
        const L = I18N[lang];
        await startIndoorHunt(env, { presetId: 'btnPresetRoom3', lang, portal: true });
        env.dev.setPlayer({ x: -0.55, y: 0.70, heading: 90 });

        env.dev.permissions.set({ geolocation: 'granted' });
        switchModeCheckbox(doc, 'chkModeOutdoor');
        await new Promise((r) => setTimeout(r, 25));
        env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5 });
        assert.equal(env.dev.getState().running, true);

        const spokenBefore = env.utterances.length;
        switchModeCheckbox(doc, 'chkModeIndoor');
        await new Promise((r) => setTimeout(r, 25));

        const switchUtterances = env.utterances.slice(spokenBefore).map((u) => u.text);
        assert.equal(env.dev.getState().indoorTrackingConfidence, 'confirm_required');
        assert.equal(env.dev.getState().positionRecoveryOpen, true);
        assert.equal(doc.activeElement && doc.activeElement.id, 'posRecoveryTitle', `[${lang}] Focus must move to #posRecoveryTitle on running GPS -> indoor switch`);
        assert.equal(switchUtterances.length, 1, `[${lang}] Running GPS -> indoor must emit one recovery announcement without duplicates; got: ${JSON.stringify(switchUtterances)}`);
        assert.ok(switchUtterances[0].includes(L.posRecoveryTitle), `[${lang}] Must announce posRecoveryTitle; got: ${switchUtterances[0]}`);
        assert.equal(switchUtterances[0].includes(L.msgIndoorStart), false, `[${lang}] Must suppress msgIndoorStart while confirmation is required`);

        env.dev.sensors.walkIndoorSteps(2);
        assert.ok(Math.abs(env.dev.getState().player.x - (-0.55)) < 0.01);
      } finally {
        env.cleanup();
      }
    });
  }
});

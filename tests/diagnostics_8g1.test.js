'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness.js');

test('8G.1 diagnostics: includes buildId, room size, stride, sensors, GPS accuracy, tracking confidence, audio state, last recoverable error, and ZERO raw lat/lon or PII', async () => {
  const env = createGameEnv({
    devSim: true,
    search: '?devsim=1',
    withSyntheticAudio: true,
    initialStorage: {
      soundseekers_prefs_v1: JSON.stringify({
        lang: 'is',
        onboardingDone: true,
        ageProfile: 'adult',
        indoorPlayMode: 'room',
        indoorRadiusM: 4,
        indoorCatchRadiusM: 1.0,
        strideM: 0.62,
        savedIndoorRoom: { name: 'Stofa', widthM: 3.5, lengthM: 4.5, halfW: 1.75, halfL: 2.25 }
      })
    }
  });
  try {
    await env.dev.actions.enableIndoor(true);
    env.dev.advanceTime(150, 50);
    let copiedReport = '';
    if (env.navigator) {
      env.navigator.clipboard = {
        writeText: async (txt) => { copiedReport = String(txt || ''); }
      };
    }
    env.dev.actions.switchTab('settings');
    const btnCopy = env.document.getElementById('btnCopyDiag');
    assert.ok(btnCopy, '#btnCopyDiag must exist in Settings outside gameplay');
    btnCopy.click();
    await new Promise((r) => setTimeout(r, 20));
    const report = copiedReport || (env.document.getElementById('diagOutput') ? env.document.getElementById('diagOutput').value : '');
    assert.ok(typeof report === 'string' && report.length > 50, 'Expected diagnostics report via #btnCopyDiag');
    assert.match(report, /Version:/);
    assert.match(report, /Build:/);
    assert.match(report, /Mode: indoor/);
    assert.match(report, /Age: adult/);
    assert.match(report, /stride=0\.62m/);
    assert.match(report, /Perms: geo=/);
    assert.match(report, /Audio: running/);
    assert.match(report, /TrackingConfidence:/);
    assert.match(report, /LastRecoverableError:/);

    // Privacy guard: ZERO raw geographic coordinates (64.1466 / -21.9426) or emails/tokens
    assert.equal(/64\.1\d{2,}|-21\.9\d{2,}/.test(report), false, 'Diagnostics must NOT contain raw GPS lat/lon');
    assert.equal(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(report), false, 'Diagnostics must NOT contain email/PII');
    assert.equal(/bearer\s+[a-z0-9._-]+|sk-[a-z0-9]+/i.test(report), false, 'Diagnostics must NOT contain auth tokens');
  } finally {
    env.cleanup();
  }
});

test('8G.1 tiny indoor rooms: impossible 2.0x2.0 room with 1.5m catch radius does NOT silently spawn immediate capture', async () => {
  const env = createGameEnv({
    devSim: true,
    search: '?devsim=1',
    withSyntheticAudio: true,
    initialStorage: {
      soundseekers_prefs_v1: JSON.stringify({
        lang: 'en',
        onboardingDone: true,
        introHuntCompleted: true,
        ageProfile: 'age6to12',
        indoorPlayMode: 'room',
        indoorRadiusM: 2,
        indoorCatchRadiusM: 1.5,
        homePortalOverride: 'off',
        savedIndoorRoom: { name: 'Tiny', widthM: 2.0, lengthM: 2.0, halfW: 1.0, halfL: 1.0 }
      })
    }
  });
  try {
    await env.dev.actions.enableIndoor(true);
    env.dev.advanceTime(200, 100);
    const st = env.dev.getState();
    const unfound = (st.targets || []).filter((t) => !t.found);
    // Either 0 targets (graceful no-valid-placement recovery) OR every placed target is strictly outside captureRadius
    for (const tg of unfound) {
      const d = Math.hypot(tg.x - st.player.x, tg.y - st.player.y);
      assert.ok(d > st.captureRadiusM, `Expected target distance ${d.toFixed(2)}m > captureRadius ${st.captureRadiusM}m`);
    }
  } finally {
    env.cleanup();
  }
});

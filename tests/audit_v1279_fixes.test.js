const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createGameEnv } = require('./dom_harness');

function startOutdoorEn(env, accuracy = 8) {
  const doc = env.document;
  const dev = env.dev;
  dev.advanceTime(10);
  const langSel = doc.getElementById('langSelect');
  langSel.value = 'en';
  langSel.dispatchEvent({ type: 'change', target: langSel });
  doc.getElementById('btnWelcomeDone').click();
  dev.permissions.set({ geolocation: 'granted' });
  return dev.gps.start().then(() => {
    dev.gps.emitFix({ lat: 64.1381, lon: -21.9144, accuracy });
    doc.getElementById('btnStart').click();
    const prompt = doc.getElementById('startPromptCard');
    if (prompt && !prompt.classList.contains('hidden')) {
      doc.getElementById('btnStartPromptRadius').click();
    }
  });
}

describe('SoundSeekers v1.27.9 Audit Fixes (BUG-001 through BUG-013)', () => {
  it('BUG-001 & BUG-002: stops Call-Home beacon, creature calls, and fades directional sfxBus on stale GPS or signal loss, then resumes cleanly on recovery', async () => {
    const env = createGameEnv({ devSim: true, search: '?devsim=1' });
    try {
      await startOutdoorEn(env, 8);
      const doc = env.document;
      const dev = env.dev;

      // 1. Stale GPS with Call-Home active (BUG-001)
      doc.getElementById('btnCallHome').click();
      dev.advanceTime(3000, 200);
      assert.equal(dev.world.getGpsReadiness().ready, true);

      // Withhold updates past 18s stale threshold
      dev.advanceTime(20000, 200);
      assert.equal(dev.world.getGpsReadiness().status, 'stale');
      assert.match(dev.getState().lastSpokenText, /Stop walking/i, 'Stale GPS must announce priority stop instruction');
      assert.equal(dev.getState().sfxBusGain, 0, 'Directional sfxBus must fade to 0 on GPS loss');
      const pulseBefore = dev.getState().lastCallHomePulseAt;
      dev.advanceTime(3000, 200);
      const pulseAfter = dev.getState().lastCallHomePulseAt;
      assert.equal(pulseAfter, pulseBefore, 'Call-Home pulse clock must not advance while GPS is stale');

      // Recover with a fresh fix -> beacon resumes and sfxBus restores
      dev.gps.emitFix({ lat: 64.1381, lon: -21.9144, accuracy: 8 });
      dev.advanceTime(2000, 200);
      assert.equal(dev.world.getGpsReadiness().ready, true);
      assert.ok(dev.getState().lastCallHomePulseAt > pulseAfter, 'Call-Home beacon must resume after fresh fix');

      // 2. Stale GPS with Call-Home OFF and active creature (BUG-002)
      doc.getElementById('btnCallHome').click(); // turn Call-Home off
      dev.advanceTime(3000, 200);
      dev.advanceTime(20000, 200);
      assert.equal(dev.world.getGpsReadiness().status, 'stale');
      const callBefore = dev.getState().targets[0].lastPlayedAt;
      dev.advanceTime(3000, 200);
      const callAfter = dev.getState().targets[0].lastPlayedAt;
      assert.equal(callAfter, callBefore, 'Creature call timestamp must not advance while GPS is stale');
    } finally {
      env.cleanup();
    }
  });

  it('BUG-003 & BUG-006: explicit GPS error speaks priority stop instruction during play, defers while Settings is open, and clears stale accuracy label', async () => {
    const env = createGameEnv({ devSim: true, search: '?devsim=1' });
    try {
      await startOutdoorEn(env, 8);
      const doc = env.document;
      const dev = env.dev;
      dev.advanceTime(1000, 200);
      assert.match(doc.getElementById('gpsStatusText').textContent, /8\s*m/i, 'Locked status should show 8 m');

      // Open Settings, inject GPS error code 2 while browsing menus
      doc.getElementById('tabSettings').click();
      const spokenBeforeSettingsErr = dev.getState().lastSpokenText;
      dev.gps.loseSignal(2, 'Position unavailable');
      assert.equal(dev.getState().lastSpokenText, spokenBeforeSettingsErr, 'Error while browsing menus must not interrupt Settings');

      // Return to Play tab -> deferred stop instruction must fire once, and status label must clear 8 m
      doc.getElementById('tabPlay').click();
      dev.advanceTime(500, 200);
      assert.match(dev.getState().lastSpokenText, /Stop walking/i, 'Returning to Play with lost GPS must speak priority stop instruction');
      assert.doesNotMatch(doc.getElementById('gpsStatusText').textContent, /8\s*m/i, 'gpsStatusText must clear stale ±8 m accuracy on GPS loss');

      // Check GPS button must agree with waiting status
      doc.getElementById('btnCheckGpsStatus').click();
      assert.match(dev.getState().lastSpokenText, /waiting|not ready|signal/i);

      // Fresh fix restores accuracy label
      dev.gps.emitFix({ lat: 64.1381, lon: -21.9144, accuracy: 7.4 });
      dev.advanceTime(400, 200);
      assert.match(doc.getElementById('gpsStatusText').textContent, /7\s*m/i, 'Fresh fix must restore rounded accuracy label');
    } finally {
      env.cleanup();
    }
  });

  it('BUG-004 & BUG-005: tracks cached fix acquisition lag and enforces raw accuracy thresholds without rounding admissions', async () => {
    const env2 = createGameEnv({ devSim: true, search: '?devsim=1' });
    try {
      await startOutdoorEn(env2, 8);
      const dev = env2.dev;
      const nowEpoch = dev.getState().nowEpochMs;
      dev.gps.emitFix({ lat: 64.1381, lon: -21.9144, accuracy: 8, timestamp: nowEpoch - 950 });
      dev.advanceTime(16500, 250);
      assert.equal(dev.world.getGpsReadiness().ready, true, '17.45s total age should still be ready');
      dev.advanceTime(1100, 250);
      const rStale = dev.world.getGpsReadiness();
      assert.equal(rStale.ready, false, '18.55s total age (including 950ms lag) must be stale');
      assert.equal(rStale.status, 'stale');

      // BUG-005: Raw accuracy cutoffs (50.00 accepted, 50.01/50.4 rejected for gameplay; 25.00 accepted, 25.01 rejected for recording)
      dev.gps.emitFix({ lat: 64.1381, lon: -21.9144, accuracy: 50.0 });
      assert.equal(dev.world.getGpsReadiness({ forRecording: false }).ready, true, '50.0 m must be accepted for gameplay');
      dev.gps.emitFix({ lat: 64.1381, lon: -21.9144, accuracy: 50.01 });
      assert.equal(dev.world.getGpsReadiness({ forRecording: false }).ready, false, '50.01 m must be rejected for gameplay');
      dev.gps.emitFix({ lat: 64.1381, lon: -21.9144, accuracy: 25.0 });
      assert.equal(dev.world.getGpsReadiness({ forRecording: true }).ready, true, '25.0 m must be accepted for recording');
      dev.gps.emitFix({ lat: 64.1381, lon: -21.9144, accuracy: 25.01 });
      assert.equal(dev.world.getGpsReadiness({ forRecording: true }).ready, false, '25.01 m must be rejected for recording');
    } finally {
      env2.cleanup();
    }
  });

  it('BUG-008: handles rejected AudioContext.resume() promises cleanly without unhandledRejection and coalesces until gesture', async () => {
    const rejections = [];
    const onUnhandled = (reason) => rejections.push(reason);
    process.on('unhandledRejection', onUnhandled);
    const env = createGameEnv({ devSim: true, search: '?devsim=1' });
    try {
      await startOutdoorEn(env, 8);
      const dev = env.dev;
      const ctx = env.audioContexts[env.audioContexts.length - 1];
      assert.ok(ctx, 'Expected at least one AudioContext to be created');
      let calls = 0;
      ctx.state = 'suspended';
      ctx.resume = () => {
        calls++;
        return Promise.reject(new Error('NotAllowedError'));
      };
      dev.advanceTime(4000, 200);
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(rejections.length, 0, 'Rejected audioCtx.resume() must never cause unhandledRejection');
      assert.ok(calls <= 2, `Tick retries must coalesce after rejection (got ${calls} calls)`);
    } finally {
      process.removeListener('unhandledRejection', onUnhandled);
      env.cleanup();
    }
  });

  it('BUG-009, BUG-012 & BUG-013: published 19-pack manifest hashes verify, Q17 FAQs explain private local notes, and README matches manifest counts', () => {
    const rootDir = path.resolve(__dirname, '..');
    const docsDir = path.join(rootDir, 'docs');
    const manifest = JSON.parse(fs.readFileSync(path.join(docsDir, 'audio_packs_manifest.json'), 'utf8'));
    assert.equal(manifest.packs.length, 19, 'Expected 19 published binary audio packs');

    let totalSfx = 0;
    let totalTts = 0;
    for (const p of manifest.packs) {
      const idxBytes = fs.readFileSync(path.join(docsDir, p.indexUrl));
      const binBytes = fs.readFileSync(path.join(docsDir, p.binUrl));
      assert.equal(crypto.createHash('sha256').update(idxBytes).digest('hex'), p.indexSha256, `Index hash mismatch: ${p.indexUrl}`);
      assert.equal(crypto.createHash('sha256').update(binBytes).digest('hex'), p.sha256, `Bin hash mismatch: ${p.binUrl}`);
      const idx = JSON.parse(idxBytes.toString('utf8'));
      if (p.kind === 'sfx') totalSfx += idx.clipCount;
      else totalTts += idx.clipCount;
    }
    assert.equal(totalSfx, 7);
    assert.equal(totalTts, 1857);

    // BUG-012: Q17 in is, en, da must state typed notes stay local and are never transmitted
    const i18n = require(path.join(rootDir, 'game', 'i18n.js'));
    const q17Is = i18n.HELP_CONTENT.is.faq[16][1];
    const q17En = i18n.HELP_CONTENT.en.faq[16][1];
    const q17Da = i18n.HELP_CONTENT.da.faq[16][1];
    assert.match(q17Is, /staðbundið|aldrei sendar/i);
    assert.match(q17En, /local on your phone|never transmitted/i);
    assert.match(q17Da, /lokalt på din telefon|sendes aldrig/i);

    // BUG-013: README reflects 1,857 TTS, 7 SFX, and 19 binary packs
    const readme = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf8');
    assert.match(readme, /1,857/);
    assert.match(readme, /19 verified compact binary packs/i);
    assert.doesNotMatch(readme, /1,269/);
  });
});

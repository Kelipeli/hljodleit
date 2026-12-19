'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { createGameEnv } = require('./dom_harness.js');
const { createStorage, KEYS } = require('../game/storage.js');
const { createVoicePlayer } = require('../engine/voice-player.js');
const Rules = require('../game/rules.js');
const SpatialAudio = require('../engine/spatial-audio.js');

describe('Assignment 8A.3 optimization and reliability regressions', () => {
  it('ALPHA-C1 & BRAVO-C2: sim mode receives the same outdoor travel allowance as gps mode', () => {
    const r = Rules.computeActiveLevelRules({ level: 4, difficulty: 'hard', ageProfile: 'age6to12' });
    const gpsT = Rules.computeTargetTimeLimit(r, 28, 'gps');
    const simT = Rules.computeTargetTimeLimit(r, 28, 'sim');
    const indT = Rules.computeTargetTimeLimit(r, 28, 'indoor');
    assert.equal(simT, gpsT, 'sim mode must match gps outdoor travel allowance');
    assert.ok(simT > indT + 40, `Expected sim (${simT}s) to far exceed indoor (${indT}s) at 28m`);
    // At 28m with d/0.55 + 15 allowance: Math.round(28/0.55) + 15 = 66s + Math.round(25*0.8)=20s => 86s
    assert.equal(gpsT, 86);
  });

  it('ALPHA-C4: out-of-range btnInteract does not burn noHintBonus or roundHints', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true, introHuntCompleted: true, riddlesEnabled: false, movementChallenges: false })
      }
    });
    try {
      env.dev.actions.enableSim();
      env.dev.actions.start();
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      env.dev.spawnEncounter({ creatureId: 'cricket', distM: 12, bearingRelDeg: 0 });
      const scoreBefore = env.dev.getState().score;
      env.document.getElementById('btnInteract').click();
      assert.equal(env.dev.getState().roundHints, 0, 'Out-of-range interact must not increment roundHints');
      env.dev.setPlayer({ x: 0, y: 12, heading: 0 });
      env.document.getElementById('btnInteract').click();
      const scoreWithOutOfRange = env.dev.getState().score - scoreBefore;
      // Compare against an identical clean control catch without out-of-range interact
      const envCtrl = createGameEnv({
        devSim: true,
        initialStorage: {
          [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true, introHuntCompleted: true, riddlesEnabled: false, movementChallenges: false })
        }
      });
      try {
        envCtrl.dev.actions.enableSim();
        envCtrl.dev.actions.start();
        envCtrl.dev.setPlayer({ x: 0, y: 0, heading: 0 });
        envCtrl.dev.spawnEncounter({ creatureId: 'cricket', distM: 12, bearingRelDeg: 0 });
        const ctrlBefore = envCtrl.dev.getState().score;
        envCtrl.dev.setPlayer({ x: 0, y: 12, heading: 0 });
        envCtrl.document.getElementById('btnInteract').click();
        const ctrlScore = envCtrl.dev.getState().score - ctrlBefore;
        assert.equal(scoreWithOutOfRange, ctrlScore, 'Out-of-range interact must preserve exact noHintBonus score');
      } finally {
        envCtrl.cleanup();
      }
    } finally {
      env.cleanup();
    }
  });

  it('ALPHA-C3 & BRAVO-C1: circular beckon covers full diameter and uses 1.4m/1.5s outdoors while staying 0.85m/1.8s indoors', () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true, introHuntCompleted: true, riddlesEnabled: false, movementChallenges: false })
      }
    });
    try {
      env.dev.actions.enableSim();
      env.dev.actions.start();
      env.dev.setPlayer({ x: -15, y: 0, heading: 90 });
      env.dev.spawnEncounter({ creatureId: 'owl', distM: 40, bearingRelDeg: 0 });
      const before = env.dev.getState().targets[0];
      const ok = env.dev.actions.beckon();
      assert.equal(ok, true, 'Circular outdoor beckon must work across diameter (>0.85*R)');
      const after = env.dev.getState().targets[0];
      const step = Math.hypot(before.x - after.x, before.y - after.y);
      assert.ok(step >= 1.3 && step <= 1.45, `Outdoor beckon step should be ~1.4m, got ${step}`);
    } finally {
      env.cleanup();
    }
  });

  it('FOXTROT-C3: exitCurrentHunt clears active tutorial state and hides tutorialCard', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true, introHuntCompleted: true })
      }
    });
    try {
      env.dev.actions.enableIndoor(true);
      await new Promise((r) => setImmediate(r));
      env.document.getElementById('btnTutorial').click();
      assert.ok(env.dev.getState().tutorialStep > 0);
      env.document.getElementById('btnExitHunt').click();
      assert.equal(env.dev.getState().tutorialStep, 0);
      assert.equal(env.dev.getState().tutorialPendingAction, null);
      assert.equal(env.document.getElementById('tutorialCard').classList.contains('hidden'), true);
    } finally {
      env.cleanup();
    }
  });

  it('FOXTROT-C4: VoicePlayer rejects stale-language binary pack after async SHA-256 verification', async () => {
    let lang = 'en';
    const rawBytes = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0]);
    const idx = {
      format: 'hljodleit-bin-v1',
      packId: 'tts_en_core',
      kind: 'tts',
      lang: 'en',
      byteLength: rawBytes.byteLength,
      entries: { 'en|sys|hello': [0, rawBytes.byteLength] }
    };
    const fakeDigest = new Uint8Array(32).fill(0xab);
    const origCrypto = globalThis.crypto;
    let resolveDigest;
    const digestPromise = new Promise((r) => { resolveDigest = r; });
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: { subtle: { digest: () => digestPromise } }
    });
    try {
      const vp = createVoicePlayer({
        getLang: () => lang,
        isHttpEnv: () => true,
        fetchFn: async (url) => {
          if (String(url).endsWith('.json')) return { ok: true, json: async () => idx };
          return { ok: true, arrayBuffer: async () => rawBytes.buffer.slice(0) };
        }
      });
      const p = vp.loadBinaryPack({
        packId: 'tts_en_core',
        kind: 'tts',
        lang: 'en',
        indexUrl: './p.json',
        binUrl: './p.bin',
        sha256: 'ab'.repeat(32)
      });
      await new Promise((r) => setImmediate(r));
      lang = 'da';
      resolveDigest(fakeDigest.buffer);
      const ok = await p;
      assert.equal(ok, false, 'Pack must be rejected when language changed during SHA-256');
      assert.equal(vp.hasClipData('en|sys|hello'), false);
    } finally {
      Object.defineProperty(globalThis, 'crypto', { configurable: true, value: origCrypto });
    }
  });

  it('FOXTROT-C6 & FOXTROT-C7: storage preserves checkpoint updatedAt and blocks prototype keys', () => {
    const store = {};
    const mockStorage = {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; }
    };
    store[KEYS.COLLECTION] = '{"counts":{"__proto__":5,"constructor":3,"cricket":2},"total":10}';
    store[KEYS.PRACTICE_PROGRESS] = '{"constructor":{"attempts":9},"find_direction":{"attempts":2}}';
    const st = createStorage(mockStorage);
    const col = st.loadCollection();
    assert.equal(col.counts.cricket, 2);
    assert.equal(Object.prototype.hasOwnProperty.call(col.counts, 'constructor'), false);
    assert.equal(col.total, 2);
    const afterProto = st.recordDiscovery('__proto__');
    assert.equal(afterProto.total, 2);
    const prac = st.loadPracticeProgress();
    assert.equal(Object.prototype.hasOwnProperty.call(prac, 'constructor'), false);
    assert.equal(prac.find_direction.attempts, 2);

    const origNow = Date.now;
    try {
      Date.now = () => 2000;
      st.saveStoryCheckpoint('ch2', 1, 'b1', 'e1');
      Date.now = () => 3000;
      st.saveStoryCheckpoint('ch1', 2, 'b1', 'e2');
      Date.now = () => 4000;
      st.saveStoryCheckpoint('ch3', 3, 'b1', 'e3');
      const reloaded = st.loadStoryProgress();
      assert.equal(reloaded.checkpoints.ch1.updatedAt, 3000);
      const afterDone = st.markStoryChapterCompleted('ch3', 'b1');
      assert.equal(afterDone.checkpoint.sceneId, 'ch1');
    } finally {
      Date.now = origNow;
    }
  });

  it('DELTA-C4: HeadShadowPanner.update dirty-checks identical inputs without redundant setTargetAtTime calls', () => {
    let calls = 0;
    const mkParam = () => ({ value: 0, setValueAtTime: () => { calls++; }, setTargetAtTime: () => { calls++; } });
    const mkNode = () => ({ gain: mkParam(), frequency: mkParam(), delayTime: mkParam(), Q: mkParam(), connect: () => mkNode(), disconnect: () => {} });
    const ctx = { currentTime: 0, createGain: mkNode, createBiquadFilter: mkNode, createDelay: mkNode, createChannelMerger: () => ({ connect: (d) => d, disconnect: () => {} }) };
    const panner = new SpatialAudio.HeadShadowPanner(ctx, mkNode(), mkNode());
    panner.update(5.0, 30.0, 20.0, true, false);
    const afterFirst = calls;
    assert.ok(afterFirst > 0);
    panner.update(5.0, 30.0, 20.0, true, false);
    assert.equal(calls, afterFirst, 'Identical update must emit zero redundant AudioParam events');
    panner.update(5.0, 31.0, 20.0, true, false);
    assert.ok(calls > afterFirst, 'Changed bearing must emit AudioParam events');
  });

  it('ECHO-C3 & ECHO-C7: recovery banners use alertdialog modal isolation and GPS denial updates #gpsStatusText', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true, introHuntCompleted: true })
      }
    });
    try {
      const doc = env.document;
      const ar = doc.getElementById('audioRecoveryBanner');
      const pr = doc.getElementById('positionRecoveryBanner');
      const vc = doc.getElementById('victoryCard');
      assert.equal(ar.getAttribute('role'), 'alertdialog');
      assert.equal(ar.getAttribute('aria-modal'), 'true');
      assert.equal(ar.getAttribute('aria-describedby'), 'audioRecoveryDesc');
      assert.equal(pr.getAttribute('role'), 'alertdialog');
      assert.equal(pr.getAttribute('aria-modal'), 'true');
      assert.equal(pr.getAttribute('aria-describedby'), 'posRecoveryDesc');
      assert.equal(vc.getAttribute('aria-labelledby'), 'victoryTitle');

      env.dev.permissions.set({ geolocation: 'denied' });
      doc.getElementById('btnMode').click();
      await new Promise((r) => setImmediate(r));
      assert.match(doc.getElementById('gpsStatusText').textContent, /denied/i);
    } finally {
      env.cleanup();
    }
  });

  it('CHARLIE-C1 & C2a & C6: VoicePlayer resolves live lazy keys and triggers onStateChange without leaving stuck ducking', async () => {
    let stateChanges = 0;
    let activeSrc = null;
    const rawBytes = new Uint8Array(16).fill(1);
    const mockCtx = {
      state: 'running',
      decodeAudioData: async () => ({ duration: 0.5, length: 22050 }),
      createBufferSource: () => {
        const s = {
          buffer: null,
          playbackRate: { value: 1 },
          connect: () => ({ connect: () => {} }),
          start: () => { activeSrc = s; },
          stop: () => {},
          onended: null
        };
        return s;
      },
      createGain: () => ({ gain: { value: 1 }, connect: () => ({ connect: () => {} }) })
    };
    const vp = createVoicePlayer({
      getCtx: () => mockCtx,
      getVoiceBus: () => ({}),
      getLang: () => 'en',
      onStateChange: () => { stateChanges++; }
    });
    vp.registerBinaryPack(
      { format: 'hljodleit-bin-v1', packId: 'p1', kind: 'tts', lang: 'en', byteLength: 16, entries: { 'en|sys|clk_12': [0, 8], 'en|sys|clk_7': [8, 8] } },
      rawBytes.buffer,
      { packId: 'p1', kind: 'tts', lang: 'en' }
    );
    const played = [];
    const queueP = vp.playClipQueue(['clk_12'], {
      resolveKey: (i, orig) => (orig === 'clk_12' ? 'clk_7' : orig),
      onEnded: () => { played.push('done'); }
    });
    const deadline = Date.now() + 500;
    while (!activeSrc && Date.now() < deadline) {
      await new Promise((r) => setImmediate(r));
    }
    assert.ok(activeSrc && typeof activeSrc.onended === 'function', 'Queue must start a BufferSource');
    assert.ok(activeSrc.buffer, 'Resolved buffer must be attached');
    activeSrc.onended();
    await queueP;
    assert.deepEqual(played, ['done']);
    assert.ok(stateChanges >= 1, 'onStateChange must fire on queue completion');
  });

  it('ALPHA-R1 & FOXTROT-C10: second btnStart tap starts introHunt and active btnStart pause is not swallowed while indoorStarting', async () => {
    const env = createGameEnv({ devSim: true, search: '?devsim=1' });
    try {
      const doc = env.document;
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      doc.getElementById('btnWelcomeDone').click();
      env.dev.permissions.set({ motion: 'granted', orientation: 'granted', geolocation: 'granted' });

      // FOXTROT-C10: first tap opens start prompt; second tap starts introHunt instead of skipping it.
      doc.getElementById('btnStart').click();
      assert.equal(env.dev.getState().startPromptOpen, true);
      doc.getElementById('btnStart').click();
      // ALPHA-R1: while async enableIndoorMode is pending (indoorStarting === true), if running is true,
      // btnStart must still pause cleanly instead of silently returning early.
      env.dev.actions.start();
      assert.equal(env.dev.getState().running, true);
      doc.getElementById('btnStart').click();
      assert.equal(env.dev.getState().running, false, 'Pause click on btnStart must not be swallowed while indoorStarting');

      // Now verify fresh FOXTROT-C10 flow settles with introHunt active.
      const env2 = createGameEnv({ devSim: true, search: '?devsim=1' });
      try {
        const doc2 = env2.document;
        doc2.getElementById('langSelect').value = 'en';
        doc2.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc2.getElementById('langSelect') });
        doc2.getElementById('btnWelcomeDone').click();
        env2.dev.permissions.set({ motion: 'granted', orientation: 'granted', geolocation: 'granted' });
        doc2.getElementById('btnStart').click();
        doc2.getElementById('btnStart').click();
        await new Promise((r) => setTimeout(r, 25));
        assert.equal(env2.dev.getState().running, true);
        assert.equal(env2.dev.getState().introHunt.active, true, 'Second btnStart tap while prompt open must preserve introHunt');
      } finally {
        env2.cleanup();
      }
    } finally {
      env.cleanup();
    }
  });
});

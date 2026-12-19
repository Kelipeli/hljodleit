'use strict';

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createGameEnv, SYNTH_MP3_B64 } = require('./dom_harness.js');
const VoicePlayer = require('../engine/voice-player.js');
const Geo = require('../engine/spatial-geometry.js');

const ROOT = path.resolve(__dirname, '..');
const _envs = [];
afterEach(() => {
  while (_envs.length) _envs.pop().cleanup();
});

function mkEnv(lang = 'en', extraPrefs = {}) {
  const env = createGameEnv({
    devSim: true,
    search: '?devsim=1',
    seed: 20260803,
    initialStorage: {
      soundseekers_prefs_v1: JSON.stringify(Object.assign({
        lang,
        onboardingDone: true,
        tutorialDone: true,
        srMode: true,
        homePortal: true,
        riddlesEnabled: false,
        movementChallenges: false,
        playRadiusM: 5,
        captureRadiusM: 1.0
      }, extraPrefs))
    }
  });
  _envs.push(env);
  env.dev.advanceTime(10);
  env.dev.permissions.set({ motion: 'granted', orientation: 'granted', geolocation: 'granted' });
  return env;
}

describe('Assignment 8C — Memory, Performance, Accessibility & Regression Protection', () => {
  it('MEM-001: interrupted Web Audio clips unprotect cache entries and respect maxTtsCache + prune', async () => {
    const bundle = { sfx: {}, tts: {} };
    for (let i = 0; i < 55; i++) bundle.tts[`en|sys|c${i}`] = SYNTH_MP3_B64;
    const sources = [];
    const ctx = {
      state: 'running',
      currentTime: 0,
      decodeAudioData: async () => ({ duration: 1.5, length: 100 }),
      createBufferSource: () => {
        const s = { buffer: null, onended: null, connect() { return this; }, start() {}, stop() {} };
        sources.push(s);
        return s;
      },
      createGain: () => ({ gain: { value: 1 }, connect(d) { return d; } })
    };
    const vp = VoicePlayer.createVoicePlayer({
      bundle,
      isStandalone: false,
      maxTtsCache: 40,
      getCtx: () => ctx,
      getVoiceBus: () => ({}),
      getLang: () => 'en',
      isSpeechAllowed: () => true,
      ensureAudioRunning: async () => {}
    });
    for (let i = 0; i < 55; i++) {
      await vp.playClip('sys', `c${i}`, { interrupt: true });
      vp.stopAll();
    }
    assert.ok(vp.getTtsBufferCount() <= 40, `Expected <= 40 cached clips after interrupts, got ${vp.getTtsBufferCount()}`);
    vp.pruneInactiveLangs('is');
    assert.equal(vp.getTtsBufferCount(), 0, 'Inactive language prune must evict previously unprotected clips');
  });

  it('MEM-002: 50 overlapped playClipQueue calls settle cleanly with zero hung promises', async () => {
    const bundle = { sfx: {}, tts: { 'en|sys|a': SYNTH_MP3_B64, 'en|sys|b': SYNTH_MP3_B64 } };
    const ctx = {
      state: 'running',
      currentTime: 0,
      decodeAudioData: async () => ({ duration: 0.2, length: 10 }),
      createBufferSource: () => ({ buffer: null, onended: null, connect() { return this; }, start() {}, stop() {} }),
      createGain: () => ({ gain: { value: 1 }, connect(d) { return d; } })
    };
    const vp = VoicePlayer.createVoicePlayer({
      bundle,
      isStandalone: false,
      maxTtsCache: 40,
      getCtx: () => ctx,
      getVoiceBus: () => ({}),
      getLang: () => 'en',
      isSpeechAllowed: () => true,
      ensureAudioRunning: async () => {}
    });
    const promises = [];
    for (let i = 0; i < 50; i++) {
      promises.push(vp.playClipQueue(['a', 'b'], { category: 'sys' }));
    }
    vp.stopAll();
    const settled = await Promise.race([
      Promise.all(promises).then(() => 'all_settled'),
      new Promise((r) => setTimeout(() => r('timeout'), 1500))
    ]);
    assert.equal(settled, 'all_settled', 'All overlapped clip queues must settle without hanging');
  });

  it('MEM-003: HTMLAudio fallback revokes blob URL even when rejected after seqId advances', async () => {
    const origAudio = global.Audio;
    const origBlob = global.Blob;
    const origUrl = global.URL;
    const revoked = [];
    let paused = 0;
    try {
      global.Blob = class MockBlob { constructor(parts) { this.parts = parts; } };
      global.URL = {
        createObjectURL: () => 'blob:test-8c',
        revokeObjectURL: (u) => revoked.push(u)
      };
      let vpRef = null;
      global.Audio = class MockAudio {
        constructor() {}
        pause() { paused += 1; }
        play() {
          vpRef.stopAll(); // advance seqId before rejection settles
          return Promise.reject(new Error('Autoplay blocked'));
        }
      };
      const bundle = { sfx: {}, tts: { 'en|sys|x': SYNTH_MP3_B64 } };
      vpRef = VoicePlayer.createVoicePlayer({
        bundle,
        isStandalone: false,
        maxTtsCache: 10,
        getCtx: () => ({ state: 'running', decodeAudioData: async () => { throw new Error('decode fail'); } }),
        getVoiceBus: () => ({}),
        getLang: () => 'en',
        isSpeechAllowed: () => true,
        ensureAudioRunning: async () => {}
      });
      await vpRef.playClip('sys', 'x');
      assert.ok(revoked.includes('blob:test-8c'), 'Stale rejected HTMLAudio fallback must still revoke blob URL');
      assert.ok(paused >= 1, 'Stale rejected HTMLAudio fallback must pause element');
    } finally {
      global.Audio = origAudio;
      global.Blob = origBlob;
      global.URL = origUrl;
    }
  });

  it('MEM-004 & PERF-005: hasLangAudio caches accurately and invalidates on pack registration and prune', () => {
    const bundle = { sfx: {}, tts: { 'en|sys|hello': SYNTH_MP3_B64 } };
    const vp = VoicePlayer.createVoicePlayer({
      bundle,
      isStandalone: false,
      getLang: () => 'en',
      isSpeechAllowed: () => true
    });
    assert.equal(vp.hasLangAudio('en'), true);
    assert.equal(vp.hasLangAudio('da'), false);
    assert.equal(vp.hasLangAudio('da'), false);
    vp.pruneInactiveLangs('is');
    assert.equal(vp.hasLangAudio('en'), false, 'Cache must invalidate after pruneInactiveLangs removes en clips');
  });

  it('PERF-003: validateCustomPolygon invalidates cache when mutated and distToPolygonEdge early-exit matches', () => {
    const poly = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 }
    ];
    assert.equal(Geo.validateCustomPolygon(poly).valid, true);
    // Mutate into self-intersecting bowtie in place
    poly[2] = { x: 0, y: 10 };
    poly[3] = { x: 10, y: 0 };
    assert.equal(Geo.validateCustomPolygon(poly).valid, false, 'In-place polygon mutation must invalidate cache');

    const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
    const exact = Geo.distToPolygonEdge(0.5, 5, sq);
    const early = Geo.distToPolygonEdge(0.5, 5, sq, 1.0);
    assert.ok(early <= 1.0 && Math.abs(exact - 0.5) < 1e-6, `Expected early exit <= 1.0 and exact 0.5, got ${early}/${exact}`);
  });

  it('NC-04: index.html enforces .hidden { display: none !important; }', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    assert.match(html, /\.hidden\s*\{\s*display\s*:\s*none\s*!important\s*;/, 'NC-04: .hidden must enforce display: none !important');
  });

  it('Echo a11y fixes: portal_escort and introNextActionCard have distinct accessible names across is/en/da', async () => {
    for (const lang of ['is', 'en', 'da']) {
      const env = mkEnv(lang, { homePortal: true, tutorialDone: true, onboardingDone: true, introHuntCompleted: true });
      const doc = env.document;
      const chkPortal = doc.getElementById('chkHomePortal');
      if (chkPortal && !chkPortal.checked) {
        chkPortal.checked = true;
        chkPortal.dispatchEvent({ type: 'change', target: chkPortal });
      }
      await env.dev.actions.enableIndoor(true);
      env.dev.advanceTime(250, 125);
      const tg = env.dev.getState().targets.find((t) => !t.found);
      assert.ok(tg, `Expected live creature target for ${lang}`);
      // Ensure player is NOT already standing at home portal radius when catching so portal banner stays open
      env.dev.setPlayer({ x: tg.x, y: tg.y });
      env.dev.actions.interact();
      env.dev.advanceTime(250, 125);
      const portalBanner = doc.getElementById('portalBanner');
      assert.equal(portalBanner.classList.contains('hidden'), false, `Portal banner should be visible in ${lang} (carried=${(env.dev.getState().carriedCreatures || []).length}, homePortalActive=${env.dev.getState().homePortalActive})`);
      const deliverName = env.computeAccessibleName(doc.getElementById('btnDeliverPortal')).trim().toLowerCase();
      const interactName = env.computeAccessibleName(doc.getElementById('btnInteract')).trim().toLowerCase();
      assert.ok(deliverName && interactName, `Both portal buttons must be named in ${lang}`);
      assert.notEqual(deliverName, interactName, `btnDeliverPortal and btnInteract must not duplicate accessible name in ${lang}: "${deliverName}"`);

      // Now test introNextActionCard distinct names
      const env2 = mkEnv(lang, { homePortal: false, tutorialDone: false, onboardingDone: true });
      const doc2 = env2.document;
      await env2.dev.actions.enableIndoor(true);
      env2.dev.advanceTime(250, 125);
      const tg2 = env2.dev.getState().targets.find((t) => !t.found);
      assert.ok(tg2, `Expected intro creature target for ${lang}`);
      env2.dev.setPlayer({ x: tg2.x, y: tg2.y });
      env2.dev.actions.interact();
      env2.dev.advanceTime(250, 125);
      const nextCard = doc2.getElementById('introNextActionCard');
      if (nextCard && !nextCard.classList.contains('hidden')) {
        const nextName = env2.computeAccessibleName(doc2.getElementById('btnIntroNextHunt')).trim().toLowerCase();
        const iName = env2.computeAccessibleName(doc2.getElementById('btnInteract')).trim().toLowerCase();
        assert.notEqual(nextName, iName, `btnIntroNextHunt and disabled btnInteract must not duplicate accessible name in ${lang}: "${nextName}"`);
      }
    }
  });

  it('Echo a11y fix: auto-dismissing audioRecoveryBanner restores focus out of hidden banner', () => {
    const env = mkEnv('en');
    const doc = env.document;
    env.dev.actions.enableIndoor(true);
    env.dev.advanceTime(250, 125);
    const ctx = env.audioContexts[env.audioContexts.length - 1];
    assert.ok(ctx, 'Expected AudioContext');
    ctx.state = 'interrupted';
    env.dev.advanceTime(1000, 250);
    // Focus retry button if banner opened
    const banner = doc.getElementById('audioRecoveryBanner');
    const retry = doc.getElementById('btnAudioRecoveryRetry');
    if (banner && !banner.classList.contains('hidden') && retry) {
      retry.focus();
      ctx.state = 'running';
      retry.click();
      env.dev.advanceTime(250, 125);
      if (banner.classList.contains('hidden')) {
        assert.notEqual(doc.activeElement, retry, 'Focus must leave hidden audioRecoveryBanner');
      }
    }
  });
});

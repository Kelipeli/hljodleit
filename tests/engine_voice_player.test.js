'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const VoicePlayer = require('../engine/voice-player.js');

function makeMockAudioCtx() {
  const started = [];
  return {
    state: 'running',
    started,
    resume: async () => {},
    decodeAudioData: async (ab) => ({ duration: 0.5, byteLength: ab.byteLength }),
    createGain: () => ({ gain: { value: 1 }, connect: (d) => d }),
    createBufferSource: () => {
      const src = {
        buffer: null,
        onended: null,
        connect: (d) => d,
        start: () => {
          started.push(src);
          setTimeout(() => { if (src.onended) src.onended(); }, 1);
        },
        stop: () => { src._stopped = true; }
      };
      return src;
    }
  };
}

test.describe('Engine Unit Tests: engine/voice-player.js', () => {
  test('loads cleanly via CommonJS require() with zero globalThis pollution and zero Hljodleit/DOM coupling', () => {
    assert.equal(globalThis.AudioGameEngine, undefined);
    const src = fs.readFileSync(path.join(__dirname, '..', 'engine', 'voice-player.js'), 'utf8');
    assert.ok(!/\b(document|window|Hljóðleit|SoundSeekers|CREATURES)\b/.test(src));
    assert.equal(typeof VoicePlayer.createVoicePlayer, 'function');
  });

  test('loads split per-language packs, falls back to legacy bundle on 404, and prunes inactive languages', async () => {
    const bundle = { sfx: {}, tts: {} };
    let activeLang = 'is';
    const fetched = [];
    const vp = VoicePlayer.createVoicePlayer({
      bundle,
      isStandalone: false,
      getLang: () => activeLang,
      isHttpEnv: () => true,
      fetchFn: async (url) => {
        fetched.push(url);
        if (url === './audio_sfx.json') return { ok: true, status: 200, json: async () => ({ sfx: { chime: 'AAAA' } }) };
        if (url === './audio_is.json') return { ok: true, status: 200, json: async () => ({ tts: { 'is|sys|near': 'AAAA' } }) };
        if (url === './audio_en.json') return { ok: true, status: 200, json: async () => ({ tts: { 'en|sys|near': 'AAAA' } }) };
        return { ok: false, status: 404 };
      }
    });

    const ok1 = await vp.loadExternalBundle('is');
    assert.equal(ok1, true);
    assert.equal(vp.hasLangAudio('is'), true);
    assert.equal(bundle.sfx.chime, 'AAAA');

    activeLang = 'en';
    await vp.loadExternalBundle('en');
    assert.equal(vp.hasLangAudio('en'), true);
    assert.equal(vp.hasLangAudio('is'), false, 'Inactive language clips should be pruned in web mode');
    assert.ok(fetched.includes('./audio_en.json'));
  });

  test('plays clips via Web Audio with LRU cache, single-channel preemption, and fallback callback on missing clip', async () => {
    const ctx = makeMockAudioCtx();
    const bus = {};
    let now = 1000;
    const bundle = { sfx: {}, tts: { 'is|owl|win': 'SGVsbG8=' } };
    const vp = VoicePlayer.createVoicePlayer({
      bundle,
      isStandalone: true,
      maxTtsCache: 2,
      getCtx: () => ctx,
      getVoiceBus: () => bus,
      getLang: () => 'is',
      nowPerf: () => now
    });

    let ended = false;
    const played = await vp.playClip('owl', 'win', { onEnded: () => { ended = true; } });
    assert.equal(played, true);
    assert.equal(vp.getTtsBufferCount(), 1);
    assert.equal(vp.isSpeaking(), true);
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(ended, true);

    let fallbackCalled = false;
    const miss = await vp.playClip('owl', 'missing', { onFallback: () => { fallbackCalled = true; } });
    assert.equal(miss, false);
    assert.equal(fallbackCalled, true);

    // Preemption stops active speech cleanly
    vp.stopAll();
    assert.equal(vp.isSpeaking(), false);
  });

  test('falls back immediately on slow cellular voice-pack download without stalling, then uses Piper once download finishes', async () => {
    const ctx = makeMockAudioCtx();
    const bus = {};
    const bundle = { sfx: {}, tts: {} };
    let resolveFetch;
    const vp = VoicePlayer.createVoicePlayer({
      bundle,
      isStandalone: false,
      bundleWaitMs: 20,
      getCtx: () => ctx,
      getVoiceBus: () => bus,
      getLang: () => 'is',
      isHttpEnv: () => true,
      fetchFn: (url) => {
        if (url === './audio_sfx.json') return Promise.resolve({ ok: true, status: 200, json: async () => ({ sfx: { chime: 'AAAA' } }) });
        return new Promise((res) => { resolveFetch = res; });
      }
    });

    let fallbackCalled = false;
    let endedCalled = false;
    const t0 = Date.now();
    const first = await vp.playClip('owl', 'win', {
      onFallback: () => { fallbackCalled = true; },
      onEnded: () => { endedCalled = true; }
    });
    const elapsed = Date.now() - t0;
    assert.equal(first, false, 'Should fall back instead of hanging on slow 16 MB download');
    assert.equal(fallbackCalled, true, 'Device TTS fallback must fire promptly');
    assert.equal(endedCalled, true);
    assert.ok(elapsed < 500, `Expected fast fallback (<500ms), took ${elapsed}ms`);
    assert.equal(vp.isSpeaking(), false, 'Fallback must not leave stale Piper speaking state');

    // Once background download finishes, the very next playClip uses Piper audio seamlessly
    resolveFetch({ ok: true, status: 200, json: async () => ({ tts: { 'is|owl|win': 'SGVsbG8=' } }) });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(vp.hasLangAudio('is'), true);
    const second = await vp.playClip('owl', 'win');
    assert.equal(second, true, 'Subsequent clip must play Piper audio once background download completes');
  });

  test('does not restart fallback speech when an interrupted audio decode fails', async () => {
    let rejectDecode;
    const ctx = makeMockAudioCtx();
    ctx.decodeAudioData = () => new Promise((resolve, reject) => { rejectDecode = reject; });
    const vp = VoicePlayer.createVoicePlayer({
      bundle: { sfx: {}, tts: { 'is|owl|win': 'SGVsbG8=' } },
      isStandalone: true,
      getCtx: () => ctx,
      getVoiceBus: () => ({}),
      getLang: () => 'is'
    });
    let fallback = 0;
    let ended = 0;
    const pending = vp.playClip('owl', 'win', {
      onFallback: () => fallback++,
      onEnded: () => ended++
    });
    while (!rejectDecode) await new Promise(resolve => setImmediate(resolve));
    vp.stopAll();
    rejectDecode(new Error('decode failed after cancellation'));
    assert.equal(await pending, false);
    assert.equal(fallback, 0);
    assert.equal(ended, 0);
    assert.equal(vp.isSpeaking(), false);
  });

  test('protects active/pending speechSynthesis from non-interrupting stops and idle cancel races', () => {
    let now = 1000;
    let cancelCount = 0;
    const prevSS = globalThis.speechSynthesis;
    globalThis.speechSynthesis = {
      speaking: false,
      pending: false,
      cancel() { cancelCount++; this.speaking = false; this.pending = false; }
    };
    try {
      const vp = VoicePlayer.createVoicePlayer({
        bundle: { sfx: {}, tts: {} },
        isStandalone: true,
        nowPerf: () => now
      });

      // Idle stopActiveNodesOnly must not invoke speechSynthesis.cancel() (avoids iOS Safari cancel race)
      vp.stopActiveNodesOnly();
      assert.equal(cancelCount, 0);

      // Startup grace window treats newly queued speech as active even before ss.speaking flips true on iOS
      vp.setSynthSpeakUntil(now + 4000);
      assert.equal(vp.isSpeaking(), true);

      // Non-interrupting node stop must NEVER cancel speechSynthesis or clear synthSpeakUntil
      globalThis.speechSynthesis.speaking = true;
      vp.stopActiveNodesOnly({ cancelSynth: false });
      assert.equal(cancelCount, 0);
      assert.equal(vp.isSpeaking(), true);

      // Pending utterance is still treated as speaking past the 600ms startup grace window
      now += 1000;
      globalThis.speechSynthesis.speaking = false;
      globalThis.speechSynthesis.pending = true;
      assert.equal(vp.isSpeaking(), true);

      // Interrupting stopAll during startup grace (even while ss.speaking/pending still report false on iOS) cancels once
      vp.setSynthSpeakUntil(now + 4000);
      globalThis.speechSynthesis.speaking = false;
      globalThis.speechSynthesis.pending = false;
      vp.stopAll();
      assert.equal(cancelCount, 1);
      assert.equal(vp.isSpeaking(), false);
    } finally {
      if (prevSS === undefined) delete globalThis.speechSynthesis;
      else globalThis.speechSynthesis = prevSS;
    }
  });
});

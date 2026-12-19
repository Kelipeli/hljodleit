'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const VoicePlayer = require('../engine/voice-player.js');
const Storage = require('../game/storage.js');
const { createGameEnv } = require('./dom_harness.js');

const TINY_B64 = Buffer.from([0xFF, 0xFB, 0x90, 0x64, 0x00, 0x00, 0x00, 0x00]).toString('base64');

function makeDelayedAudioCtx(decodeImpl) {
  const started = [];
  const ctx = {
    state: 'running',
    started,
    resume: async () => {},
    decodeAudioData: decodeImpl,
    createGain: () => ({ gain: { value: 1 }, connect: (d) => d }),
    createBufferSource: () => {
      const src = {
        buffer: null,
        onended: null,
        connect: (d) => d,
        start: () => {
          started.push(src);
          setTimeout(() => { if (src.onended) src.onended(); }, 5);
        },
        stop: () => { src._stopped = true; }
      };
      return src;
    }
  };
  return ctx;
}

describe('Assignment 8A.2 — VoicePlayer & Storage Blockers', () => {
  it('1a. stopAll() immediately releases pendingPlayCount on a never-settling decodeAudioData() and allows interrupt:false playback', async () => {
    let callIdx = 0;
    let resolveFirst;
    const ctx = makeDelayedAudioCtx(() => {
      callIdx++;
      if (callIdx === 1) {
        return new Promise((resolve) => { resolveFirst = resolve; });
      }
      return Promise.resolve({ duration: 0.25, byteLength: 8 });
    });

    const vp = VoicePlayer.createVoicePlayer({
      bundle: { sfx: {}, tts: { 'en|story|stuck': TINY_B64, 'en|story|next': TINY_B64 } },
      isStandalone: true,
      getCtx: () => ctx,
      getVoiceBus: () => ({}),
      getLang: () => 'en',
      isSpeechAllowed: () => true,
      ensureAudioRunning: async () => {}
    });

    const p1 = vp.playClip('story', 'stuck', { interrupt: true });
    await new Promise((r) => setImmediate(r));
    assert.equal(vp.isBusy(), true, 'Must report busy while decode is in flight');

    vp.stopAll();
    assert.equal(vp.isBusy(), false, 'stopAll() must immediately release pendingPlayCount');

    const p2Result = await vp.playClip('story', 'next', { interrupt: false });
    assert.equal(p2Result, true, 'interrupt:false playClip must not be blocked after stopAll()');
    const p1Result = await p1;
    assert.equal(p1Result, false, 'Cancelled stuck play must return false');

    // Late resolution from the cancelled decode must NOT pollute cache, double-decrement, or start ghost audio
    resolveFirst({ duration: 9, byteLength: 99 });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(vp.getTtsBuffer('en|story|stuck'), null, 'Late cancelled decode must not write to LRU cache');
    assert.equal(ctx.started.length, 1, 'Only the second clip should have played');
    assert.equal(vp.isBusy(), false);
  });

  it('1b. superseding interrupt:true play while decodeAudioData() never settles keeps pendingPlayCount exact', async () => {
    let callIdx = 0;
    let resolveFirst;
    let resolveSecond;
    const ctx = makeDelayedAudioCtx(() => {
      callIdx++;
      if (callIdx === 1) return new Promise((r) => { resolveFirst = r; });
      return new Promise((r) => { resolveSecond = r; });
    });

    const vp = VoicePlayer.createVoicePlayer({
      bundle: { sfx: {}, tts: { 'en|story|a': TINY_B64, 'en|story|b': TINY_B64 } },
      isStandalone: true,
      getCtx: () => ctx,
      getVoiceBus: () => ({}),
      getLang: () => 'en',
      isSpeechAllowed: () => true,
      ensureAudioRunning: async () => {}
    });

    const p1 = vp.playClip('story', 'a', { interrupt: true });
    await new Promise((r) => setImmediate(r));
    assert.equal(vp.isBusy(), true);

    const p2 = vp.playClip('story', 'b', { interrupt: true });
    await new Promise((r) => setImmediate(r));
    assert.equal(await p1, false);
    // Stale p1 must NOT have decremented p2's pendingPlayCount!
    assert.equal(vp.isBusy(), true, 'Second in-flight decode must keep isBusy() === true');
    const blocked = await vp.playClip('story', 'a', { interrupt: false });
    assert.equal(blocked, false, 'Third interrupt:false play must wait while second decode is still active');

    resolveFirst({ duration: 5, byteLength: 5 });
    resolveSecond({ duration: 0.1, byteLength: 8 });
    assert.equal(await p2, true);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(vp.getTtsBuffer('en|story|a'), null);
    assert.equal(ctx.started.length, 1);
    assert.equal(vp.isBusy(), false);
  });

  it('1c. bounded decode timeout releases pendingPlayCount even without stopAll()', async () => {
    let rejectLate;
    const ctx = makeDelayedAudioCtx(() => new Promise((_res, rej) => { rejectLate = rej; }));
    let fallbackReason = null;
    let endedCount = 0;

    const prevWarn = console.warn;
    console.warn = () => {};
    try {
      const vp = VoicePlayer.createVoicePlayer({
        bundle: { sfx: {}, tts: { 'en|story|hang': TINY_B64 } },
        isStandalone: true,
        decodeTimeoutMs: 60,
        getCtx: () => ctx,
        getVoiceBus: () => ({}),
        getLang: () => 'en',
        isSpeechAllowed: () => true,
        ensureAudioRunning: async () => {}
      });

      const ok = await vp.playClip('story', 'hang', {
        onFallback: (_i, reason) => { fallbackReason = reason; },
        onEnded: () => { endedCount++; }
      });
      assert.equal(ok, false);
      assert.equal(fallbackReason, 'clip_missing');
      assert.equal(endedCount, 1);
      assert.equal(vp.isBusy(), false, 'Timed-out decode must release pendingPlayCount');

      // Late rejection must be ignored cleanly
      rejectLate(new Error('late boom'));
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(endedCount, 1);
    } finally {
      console.warn = prevWarn;
    }
  });

  it('2a. HTMLAudio.onerror reports audio_interrupted when ctx.state transitions to interrupted or suspended after decode failure', async () => {
    for (const lateState of ['interrupted', 'suspended']) {
      const ctx = makeDelayedAudioCtx(async () => { throw new Error('corrupt'); });
      const prevAudio = globalThis.Audio;
      const prevBlob = globalThis.Blob;
      const prevURL = globalThis.URL;
      const prevWarn = console.warn;
      console.warn = () => {};

      globalThis.Blob = class FakeBlob { constructor(parts, opts) { this.parts = parts; this.type = opts && opts.type; } };
      globalThis.URL = { createObjectURL: () => 'blob:test-8a2', revokeObjectURL: () => {} };
      globalThis.Audio = class FakeAudio {
        constructor() {
          this.onerror = null;
          this.onended = null;
        }
        pause() {}
        play() {
          // Simulate ctx becoming interrupted/suspended asynchronously before HTMLAudio fails
          setTimeout(() => {
            ctx.state = lateState;
            if (this.onerror) this.onerror(new Error('decode failed'));
          }, 10);
          return Promise.resolve();
        }
      };

      try {
        const vp = VoicePlayer.createVoicePlayer({
          bundle: { sfx: {}, tts: { 'en|story|clip': TINY_B64 } },
          isStandalone: true,
          getCtx: () => ctx,
          getVoiceBus: () => ({}),
          getLang: () => 'en',
          isSpeechAllowed: () => true,
          ensureAudioRunning: async () => {}
        });

        let gotReason = null;
        let endedCount = 0;
        const played = await vp.playClip('story', 'clip', {
          onFallback: (_i, reason) => { gotReason = reason; },
          onEnded: () => { endedCount++; }
        });
        assert.equal(played, true);
        await new Promise((r) => setTimeout(r, 30));
        assert.equal(gotReason, 'audio_interrupted', `Expected audio_interrupted for late ctx.state=${lateState}, got ${gotReason}`);
        assert.equal(endedCount, 1);
      } finally {
        if (prevAudio === undefined) delete globalThis.Audio; else globalThis.Audio = prevAudio;
        if (prevBlob === undefined) delete globalThis.Blob; else globalThis.Blob = prevBlob;
        if (prevURL === undefined) delete globalThis.URL; else globalThis.URL = prevURL;
        console.warn = prevWarn;
      }
    }
  });

  it('2b. HTMLAudio.onerror preserves clip_missing when ctx.state remains running and bytes are corrupt', async () => {
    const ctx = makeDelayedAudioCtx(async () => { throw new Error('corrupt'); });
    const prevAudio = globalThis.Audio;
    const prevBlob = globalThis.Blob;
    const prevURL = globalThis.URL;
    const prevWarn = console.warn;
    console.warn = () => {};

    globalThis.Blob = class FakeBlob { constructor(parts, opts) { this.parts = parts; this.type = opts && opts.type; } };
    globalThis.URL = { createObjectURL: () => 'blob:test-8a2-ok', revokeObjectURL: () => {} };
    globalThis.Audio = class FakeAudio {
      constructor() {
        this.onerror = null;
        this.onended = null;
      }
      pause() {}
      play() {
        setTimeout(() => { if (this.onerror) this.onerror(new Error('bad media')); }, 10);
        return Promise.resolve();
      }
    };

    try {
      const vp = VoicePlayer.createVoicePlayer({
        bundle: { sfx: {}, tts: { 'en|story|bad': TINY_B64 } },
        isStandalone: true,
        getCtx: () => ctx,
        getVoiceBus: () => ({}),
        getLang: () => 'en',
        isSpeechAllowed: () => true,
        ensureAudioRunning: async () => {}
      });

      let gotReason = null;
      await vp.playClip('story', 'bad', {
        onFallback: (_i, reason) => { gotReason = reason; }
      });
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(gotReason, 'clip_missing');
    } finally {
      if (prevAudio === undefined) delete globalThis.Audio; else globalThis.Audio = prevAudio;
      if (prevBlob === undefined) delete globalThis.Blob; else globalThis.Blob = prevBlob;
      if (prevURL === undefined) delete globalThis.URL; else globalThis.URL = prevURL;
      console.warn = prevWarn;
    }
  });

  it('4a. Storage init probe detects SecurityError and QuotaExceededError on truthy localStorage without modifying real keys', () => {
    const secErr = () => {
      const e = new Error('Access denied');
      e.name = 'SecurityError';
      return e;
    };
    const quotaErr = () => {
      const e = new Error('QuotaExceededError');
      e.name = 'QuotaExceededError';
      return e;
    };

    // Case 1: getItem throws SecurityError -> unavailable + blocked
    const secGetStore = {
      getItem: () => { throw secErr(); },
      setItem: () => { throw secErr(); },
      removeItem: () => { throw secErr(); }
    };
    const stSecGet = Storage.createStorage(secGetStore);
    assert.equal(stSecGet.getStorageStatus(), 'unavailable');
    assert.equal(stSecGet.isBlocked(), true);
    assert.equal(stSecGet.savePrefsRaw({ lang: 'en' }), false);
    assert.deepEqual(stSecGet.loadPrefsRaw(), { lang: 'en' });
    assert.equal(stSecGet.rawStore.getItem('x'), null);

    // Case 2: getItem works, setItem throws SecurityError -> unavailable, existing data still readable
    const existing = new Map([[Storage.KEYS.PREFS, JSON.stringify({ lang: 'da' })]]);
    const secSetStore = {
      getItem: (k) => (existing.has(k) ? existing.get(k) : null),
      setItem: () => { throw secErr(); },
      removeItem: () => {}
    };
    const stSecSet = Storage.createStorage(secSetStore);
    assert.equal(stSecSet.getStorageStatus(), 'unavailable');
    assert.equal(stSecSet.isBlocked(), false);
    assert.deepEqual(stSecSet.loadPrefsRaw(), { lang: 'da' });
    assert.equal(stSecSet.savePrefsRaw({ lang: 'en' }), false);
    assert.equal(stSecSet.getStorageStatus(), 'unavailable', 'SecurityError write failure must not downgrade to session_memory');

    // Case 3: getItem works, setItem throws QuotaExceededError -> session_memory, existing data still readable
    const quotaStore = {
      getItem: (k) => (existing.has(k) ? existing.get(k) : null),
      setItem: () => { throw quotaErr(); },
      removeItem: () => {}
    };
    const events = [];
    const stQuota = Storage.createStorage(quotaStore, { onStatusChange: (s) => events.push(s) });
    assert.equal(stQuota.getStorageStatus(), 'session_memory');
    assert.equal(stQuota.isBlocked(), false);
    assert.deepEqual(stQuota.loadPrefsRaw(), { lang: 'da' });
    assert.deepEqual(events, ['session_memory']);
    stQuota.savePrefsRaw({ lang: 'en' });
    assert.deepEqual(events, ['session_memory'], 'Repeated write failure must not duplicate status notification');

    // Case 4: writable store leaves zero probe key behind and reports durable
    const okMap = new Map();
    const okStore = {
      getItem: (k) => (okMap.has(k) ? okMap.get(k) : null),
      setItem: (k, v) => okMap.set(k, String(v)),
      removeItem: (k) => okMap.delete(k)
    };
    const stOk = Storage.createStorage(okStore);
    assert.equal(stOk.getStorageStatus(), 'durable');
    assert.equal(okMap.size, 0, 'Disposable probe key must be removed immediately');

    // Case 5: minimal store without removeItem is never polluted with a probe key
    const noRemoveMap = new Map();
    const noRemoveStore = {
      getItem: (k) => (noRemoveMap.has(k) ? noRemoveMap.get(k) : null),
      setItem: (k, v) => noRemoveMap.set(k, String(v))
    };
    const stNoRem = Storage.createStorage(noRemoveStore);
    assert.equal(stNoRem.getStorageStatus(), 'durable');
    assert.equal(noRemoveMap.size, 0);

    // Case 6: pre-existing probe key is never modified or deleted
    const collideMap = new Map([['__soundseekers_storage_probe_v1__', 'keep-me']]);
    const collideStore = {
      getItem: (k) => (collideMap.has(k) ? collideMap.get(k) : null),
      setItem: (k, v) => collideMap.set(k, String(v)),
      removeItem: (k) => collideMap.delete(k)
    };
    Storage.createStorage(collideStore);
    assert.equal(collideMap.get('__soundseekers_storage_probe_v1__'), 'keep-me');
  });

  it('4b. Boot #storageStatusBanner displays in is, en, and da when truthy localStorage fails setItem at boot', () => {
    const expected = {
      is: /þessa lotu/i,
      en: /this session only/i,
      da: /denne session/i
    };
    for (const lang of ['is', 'en', 'da']) {
      const env = createGameEnv({
        initialStorage: { [Storage.KEYS.PREFS]: JSON.stringify({ lang, onboardingDone: true, prefsVersion: 3 }) },
        storageQuotaError: true
      });
      try {
        const banner = env.document.getElementById('storageStatusBanner');
        assert.ok(banner, `[${lang}] #storageStatusBanner must exist`);
        assert.equal(banner.classList.contains('hidden'), false, `[${lang}] #storageStatusBanner must be visible at boot when setItem throws QuotaExceededError`);
        assert.match(banner.textContent, expected[lang], `[${lang}] Banner text must match locale`);
      } finally {
        env.cleanup();
      }
    }

    // Fresh empty boot with no migration write still displays #storageStatusBanner
    const freshFailing = createGameEnv({ storageQuotaError: true });
    try {
      const banner = freshFailing.document.getElementById('storageStatusBanner');
      assert.equal(banner.classList.contains('hidden'), false, 'Fresh boot with QuotaExceededError must show #storageStatusBanner immediately');
    } finally {
      freshFailing.cleanup();
    }

    // Healthy storage keeps banner hidden at boot
    const healthy = createGameEnv();
    try {
      assert.equal(healthy.document.getElementById('storageStatusBanner').classList.contains('hidden'), true);
    } finally {
      healthy.cleanup();
    }
  });
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const VoicePlayer = require('../engine/voice-player.js');
const AudioDirector = require('../game/audio-director.js');
const AudioRecovery = require('../game/audio-recovery.js');
const AudioCreatures = require('../game/audio-creatures.js');

function makeMockAudioCtx(opts = {}) {
  const started = [];
  const ctx = {
    state: opts.state || 'running',
    currentTime: opts.currentTime || 0,
    started,
    resume: opts.resume || (async () => { ctx.state = 'running'; }),
    decodeAudioData: opts.decodeAudioData || (async (ab) => ({ duration: 0.25, byteLength: ab ? ab.byteLength : 16 })),
    createGain: () => ({ gain: { value: 1, setTargetAtTime(v) { this.value = v; } }, connect: (d) => d }),
    createBufferSource: () => {
      const src = {
        buffer: null,
        playbackRate: { value: 1 },
        onended: null,
        _stopped: false,
        connect: (d) => d,
        start() {
          if (opts.throwOnStart) throw new Error('start_boom');
          started.push(src);
          if (opts.autoEnd !== false) {
            setTimeout(() => { if (!src._stopped && src.onended) src.onended(); }, opts.endDelayMs || 1);
          }
        },
        stop() { src._stopped = true; }
      };
      return src;
    }
  };
  return ctx;
}

function makeFakeClassList(initial = []) {
  const set = new Set(initial);
  return {
    contains: (c) => set.has(c),
    add: (c) => set.add(c),
    remove: (c) => set.delete(c)
  };
}

function makeMockDirectorDeps(overrides = {}) {
  const diag = [];
  const logs = [];
  const announced = [];
  const scheduled = [];
  let nextTimerId = 1;
  const ctx = overrides.audioCtx !== undefined ? overrides.audioCtx : makeMockAudioCtx();
  const sfxBus = { gain: { value: 1, setTargetAtTime(v) { this.value = v; } } };
  const reverbBus = { gain: { value: 1, setTargetAtTime(v) { this.value = v; } } };
  const voiceBus = { gain: { value: 1 } };
  const state = Object.assign({
    lang: 'is',
    mode: 'indoor',
    running: true,
    level: 1,
    score: 0,
    headsetMode: 'handsfree',
    wakeLock: null,
    lastMediaMetaAt: 0,
    srBusyUntilMs: 0,
    voiceSeqId: 0,
    carriedCreatures: [],
    parkCenter: { x: 0, y: 0 },
    player: { x: 0, y: 0, heading: 0 }
  }, overrides.state || {});

  const voice = overrides.voice || {
    _speaking: false,
    _busy: false,
    _seq: 0,
    _safetyUntil: 0,
    _synthUntil: 0,
    isSpeaking() { return this._speaking; },
    isBusy() { return this._busy; },
    getSeqId() { return this._seq; },
    setVoiceSafetyUntil(v) { this._safetyUntil = v; },
    setSynthSpeakUntil(v) { this._synthUntil = v; },
    getSynthSpeakUntil() { return this._synthUntil; },
    stopAll() { this._seq++; this._stoppedAll = true; },
    stopActiveNodesOnly() { this._stoppedNodes = true; },
    playClipQueue(keys, opts) { this._lastQueue = { keys, opts }; if (opts && opts.onEnded) opts.onEnded(); },
    playClip() { return Promise.resolve(true); }
  };

  let now = 1000;
  const deps = Object.assign({
    state,
    voice,
    EMBEDDED_AUDIO: { sfx: {}, tts: { 'is|sys|near': 'SGVsbG8=' } },
    SpatialAudio: { playSilentUnlockBuffer() {} },
    activeSynthUtterances: new Set(),
    chkSrMode: { checked: false },
    chkSpeech: { checked: true },
    chkHeadShadow: { checked: true },
    volSlider: { value: '0.8' },
    getAudioCtx: () => ctx,
    getSfxBus: () => sfxBus,
    getReverbBus: () => reverbBus,
    getVoiceBus: () => voiceBus,
    getDevSim: () => null,
    getMediaAnchor: () => null,
    isOutdoorRecordingActive: () => false,
    isGpsReady: () => true,
    isBrowsingMenus: () => false,
    isPortalDeliveryPending: () => false,
    getPortalCarryCapacity: () => 2,
    getNearestUnfound: () => null,
    getLevelConfig: () => ({ nextPoints: 10 }),
    directionPhrase: () => 'ahead',
    relativeAngleDeg: () => 0,
    buildSilentWavDataUri: () => 'data:audio/wav;base64,AAAA',
    addLog: (m) => logs.push(m),
    announceSR: (m, force) => announced.push({ m, force }),
    recordDiag: (tag, detail) => diag.push({ tag, detail }),
    nowPerf: () => now,
    setNow: (v) => { now = v; },
    assertPlaybackAudioSession() {},
    createAudioGraph: () => null,
    setAudioGraph() {},
    loadEmbeddedSfx() {},
    showAudioRecoveryBanner() {},
    trackSynthUtterance() {},
    handleHeadsetAction() {},
    setGameRunning() {},
    schedTimeout: (fn, ms) => { const id = nextTimerId++; scheduled.push({ id, fn, ms }); return id; },
    clearSchedTimeout: (id) => { const idx = scheduled.findIndex((t) => t.id === id); if (idx >= 0) scheduled.splice(idx, 1); },
    t: () => ({
      locale: 'is-IS',
      title: 'SoundSeekers',
      msgAudioTest: 'test',
      headsetMetaStatus: (lv, sc, nxt) => `${lv}:${sc}/${nxt}`,
      headsetMetaCallHome: (d, dir) => `${d}:${dir}`,
      headsetMetaMovement: (p, t, txt) => `${p}/${t}:${txt}`,
      headsetMetaRiddle: (i, c) => `${i}:${c}`,
      headsetMetaPortal: (a, b, d, dir) => `${a}/${b}:${d}:${dir}`,
      headsetMetaExploring: (ic, n, d, dir) => `${ic}${n}:${d}:${dir}`
    })
  }, overrides);

  return { deps, state, voice, sfxBus, reverbBus, diag, logs, announced, scheduled };
}

test.describe('Assignment 8D.1 Wave B: Audio Module Unit Tests', () => {
  test('voice-player: inferChapterFromClipId generalizes ch6+ and routes legacy/core/invalid IDs cleanly', () => {
    const infer = VoicePlayer.inferChapterFromClipId;
    assert.equal(infer(null), 'core');
    assert.equal(infer(''), 'core');
    assert.equal(infer('is|sys|near'), 'core');
    assert.equal(infer('is|owl|win'), 'core');
    assert.equal(infer('is|story|ch1_open'), 'ch1');
    assert.equal(infer('is|story|ch5_end'), 'ch5');
    assert.equal(infer('is|story|ch6_open'), 'ch6');
    assert.equal(infer('is|story|ch12t_scene'), 'ch12');
    assert.equal(infer('is|story|ch6'), 'ch1');
    assert.equal(infer('is|story|ch15'), 'ch1');
    assert.equal(infer('is|story|intro_01'), 'ch1');
    assert.equal(infer('is|story|meadow_granny_01'), 'ch1');
    assert.equal(infer('is|story|pip_01'), 'ch1');
    assert.equal(infer('is|story|bubbles_01'), 'ch1');
    assert.equal(infer('is|story|unknown_scene'), null);
    assert.equal(infer('is|story|ch0'), null);
    assert.equal(infer('malformed'), null);
  });

  test('voice-player: validateBinaryIndex enforces spec, prefixes, bounds, and non-overlapping spans', () => {
    const v = VoicePlayer.validateBinaryIndex;
    const valid = {
      format: 'hljodleit-bin-v1',
      packId: 'p1',
      kind: 'tts',
      lang: 'is',
      chapter: 'core',
      byteLength: 100,
      sha256: 'abc',
      entries: { 'is|sys|a': [0, 40], 'is|sys|b': [40, 60] }
    };
    assert.equal(v(valid, 100, { packId: 'p1', kind: 'tts', lang: 'is', chapter: 'core', byteLength: 100, clipCount: 2, sha256: 'abc' }), true);
    assert.equal(v(valid, 100, { packId: 'other' }), false);
    assert.equal(v(valid, 100, { clipCount: 3 }), false);

    const overlapping = Object.assign({}, valid, {
      entries: { 'is|sys|a': [0, 50], 'is|sys|b': [40, 60] }
    });
    assert.equal(v(overlapping, 100), false);

    const wrongLang = Object.assign({}, valid, {
      entries: { 'en|sys|a': [0, 40], 'is|sys|b': [40, 60] }
    });
    assert.equal(v(wrongLang, 100), false);

    const outOfBounds = Object.assign({}, valid, {
      entries: { 'is|sys|a': [0, 40], 'is|sys|b': [40, 70] }
    });
    assert.equal(v(outOfBounds, 100), false);
  });

  test('voice-player: default LRU cap is 40 decoded clips and evicts least-recently-used entries', async () => {
    const ctx = makeMockAudioCtx();
    const tts = {};
    for (let i = 0; i < 45; i++) tts[`is|sys|k${i}`] = 'SGVsbG8=';
    const vp = VoicePlayer.createVoicePlayer({
      bundle: { sfx: {}, tts },
      isStandalone: true,
      getCtx: () => ctx,
      getVoiceBus: () => ({}),
      getLang: () => 'is'
    });

    for (let i = 0; i < 45; i++) {
      const ok = await vp.playClip('sys', `k${i}`);
      assert.equal(ok, true);
    }
    assert.equal(vp.getTtsBufferCount(), 40, 'Default LRU cache cap must remain 40');
    assert.equal(vp.getTtsBuffer('is|sys|k0'), null, 'Oldest clip must be evicted');
    assert.ok(vp.getTtsBuffer('is|sys|k44'), 'Newest clip must remain cached');
  });

  test('voice-player: stopAll mid-decode cancels playback, gates sequence, and suppresses stale fallback/onEnded', async () => {
    let resolveDecode;
    const ctx = makeMockAudioCtx({
      decodeAudioData: () => new Promise((res) => { resolveDecode = res; })
    });
    const vp = VoicePlayer.createVoicePlayer({
      bundle: { sfx: {}, tts: { 'is|owl|slow': 'SGVsbG8=' } },
      isStandalone: true,
      getCtx: () => ctx,
      getVoiceBus: () => ({}),
      getLang: () => 'is'
    });

    let fallbackCalled = false;
    let endedCalled = false;
    const seqBefore = vp.getSeqId();
    const p = vp.playClip('owl', 'slow', {
      onFallback: () => { fallbackCalled = true; },
      onEnded: () => { endedCalled = true; }
    });
    await new Promise((r) => setTimeout(r, 5));
    vp.stopAll();
    assert.ok(vp.getSeqId() > seqBefore, 'stopAll must advance sequence ID');
    resolveDecode({ duration: 0.5, byteLength: 8 });
    const result = await p;
    assert.equal(result, false);
    assert.equal(fallbackCalled, false, 'Cancelled clip must not fire stale fallback');
    assert.equal(endedCalled, false, 'Cancelled clip must not fire stale onEnded');
    assert.equal(ctx.started.length, 0, 'Cancelled clip must never start AudioBufferSource');
  });

  test('voice-player: playClip reports audio_interrupted when AudioContext cannot resume and falls back to HTMLAudio', async () => {
    const ctx = makeMockAudioCtx({
      state: 'interrupted',
      resume: async () => { ctx.state = 'interrupted'; }
    });
    const prevAudio = globalThis.Audio;
    let htmlPlayCalled = false;
    globalThis.Audio = function MockAudio() {
      this.playsInline = false;
      this.volume = 1;
      this.play = async () => {
        htmlPlayCalled = true;
        throw new Error('autoplay_blocked');
      };
      this.pause = () => {};
    };
    try {
      const vp = VoicePlayer.createVoicePlayer({
        bundle: { sfx: {}, tts: { 'is|owl|win': 'SGVsbG8=' } },
        isStandalone: true,
        getCtx: () => ctx,
        getVoiceBus: () => ({}),
        getLang: () => 'is'
      });

      let reason = null;
      let ended = false;
      const played = await vp.playClip('owl', 'win', {
        onFallback: (_int, r) => { reason = r; },
        onEnded: () => { ended = true; }
      });
      assert.equal(played, false);
      assert.equal(htmlPlayCalled, true, 'Must attempt HTMLAudio fallback when Web Audio fails');
      assert.equal(reason, 'audio_interrupted');
      assert.equal(ended, true);
    } finally {
      if (prevAudio === undefined) delete globalThis.Audio;
      else globalThis.Audio = prevAudio;
    }
  });

  test('voice-player: playClipQueue plays in order and honors shouldAbort, and onError receives callback exceptions', async () => {
    const errors = [];
    const ctx = makeMockAudioCtx({ endDelayMs: 1 });
    const vp = VoicePlayer.createVoicePlayer({
      bundle: { sfx: {}, tts: { 'is|sys|a': 'SGVsbG8=', 'is|sys|b': 'SGVsbG8=' } },
      isStandalone: true,
      getCtx: () => ctx,
      getVoiceBus: () => ({}),
      getLang: () => 'is',
      onStateChange: () => { throw new Error('state_cb_boom'); },
      onStopAll: () => { throw new Error('stop_cb_boom'); },
      onError: (context, err) => errors.push(`${context}:${err.message}`)
    });

    await vp.playClipQueue(['a', 'b'], { shouldAbort: (i) => i >= 1 });
    assert.equal(ctx.started.length, 1, 'shouldAbort must stop queue before second clip');
    vp.stopAll();
    assert.ok(errors.some((e) => e === 'onStateChange:state_cb_boom'));
    assert.ok(errors.some((e) => e === 'onStopAll:stop_cb_boom'));
  });

  test('audio-director: symmetric WakeLock release listener cleanup on release, reset, and dispose', async () => {
    const listeners = [];
    const removed = [];
    let releasedCount = 0;
    const mockLock = {
      addEventListener(type, fn) { listeners.push({ type, fn }); },
      removeEventListener(type, fn) { removed.push({ type, fn }); },
      async release() { releasedCount++; }
    };
    const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { wakeLock: { request: async () => mockLock } }
    });
    try {
      const env = makeMockDirectorDeps();
      const ctrl = AudioDirector.createAudioDirectorController(env.deps);

      await ctrl.requestWakeLock();
      assert.equal(env.state.wakeLock, mockLock);
      assert.equal(listeners.length, 1);
      assert.equal(listeners[0].type, 'release');

      // reset() detaches listener symmetrically
      ctrl.reset();
      assert.equal(removed.length, 1);
      assert.equal(removed[0].fn, listeners[0].fn);

      // Re-acquire and dispose() -> detaches and releases
      env.state.wakeLock = null;
      await ctrl.requestWakeLock();
      assert.equal(listeners.length, 2);
      ctrl.dispose();
      await Promise.resolve();
      assert.equal(removed.length, 2);
      assert.equal(removed[1].fn, listeners[1].fn);
      assert.equal(releasedCount, 1);
      assert.equal(env.state.wakeLock, null);
    } finally {
      if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav);
      else delete globalThis.navigator;
    }
  });

  test('audio-director: speakSystem handles SR estimate, offline sysKeys priority, ducking, and diagnostics', () => {
    const env = makeMockDirectorDeps();
    const ctrl = AudioDirector.createAudioDirectorController(env.deps);

    // SR-only mode sets srBusyUntilMs
    env.deps.chkSrMode.checked = true;
    let srEnded = false;
    assert.equal(ctrl.speakSystem('Halló heimur!', true, null, false, () => { srEnded = true; }), true);
    assert.equal(srEnded, true);
    assert.ok(env.state.srBusyUntilMs > 1000);

    // Offline sysKeys path respects busy flag when interrupt=false
    env.deps.chkSrMode.checked = false;
    env.voice._busy = true;
    let busyEnded = false;
    assert.equal(ctrl.speakSystem('Near', false, ['near'], true, () => { busyEnded = true; }), false);
    assert.equal(busyEnded, true);

    env.voice._busy = false;
    assert.equal(ctrl.speakSystem('Near', true, ['near'], true), true);
    assert.deepEqual(env.voice._lastQueue.keys, ['near']);

    // Speech ducking transitions
    env.voice._speaking = true;
    ctrl.updateContinuousSpeechDucking();
    assert.equal(env.sfxBus.gain.value, 0.28);
    assert.equal(env.reverbBus.gain.value, 0.28);
    env.state.mode = 'gps';
    env.deps.isGpsReady = () => false;
    ctrl.updateContinuousSpeechDucking();
    assert.equal(env.sfxBus.gain.value, 0);

    // MediaMetadata error is recorded via recordDiag
    const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const prevMM = globalThis.MediaMetadata;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { mediaSession: { setActionHandler() {} } }
    });
    globalThis.MediaMetadata = function () { throw new TypeError('meta_fail'); };
    try {
      ctrl.updateMediaMetadata(true);
      assert.ok(env.diag.some((d) => d.tag === 'audio' && d.detail.startsWith('media_metadata_failed')));
    } finally {
      if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav);
      else delete globalThis.navigator;
      if (prevMM === undefined) delete globalThis.MediaMetadata;
      else globalThis.MediaMetadata = prevMM;
    }
  });

  test('audio-recovery: gates gameplay actions on AudioContext/SFX readiness and manages banner lifecycle', () => {
    const audioCtx = { state: 'interrupted' };
    let focusRestored = 0;
    let modalSyncs = 0;
    let spoken = [];
    const stoppedSrc = { stopped: false, stop() { this.stopped = true; } };
    const state = {
      running: true,
      audioRecoveryOpen: false,
      introHunt: { active: true },
      targets: [{ arch: 'cricket', _activeSfxSource: stoppedSrc, _audioPlayedSuccessfully: false }]
    };
    const banner = { classList: makeFakeClassList(['hidden']) };
    const ctrl = AudioRecovery.createAudioRecoveryController({
      state,
      audioRecoveryBanner: banner,
      audioRecoveryTitle: { textContent: '' },
      audioRecoveryDesc: { textContent: '' },
      btnAudioRecoveryRetry: { textContent: '' },
      btnAudioRecoveryRestart: { textContent: '' },
      btnAudioRecoveryExit: { textContent: '' },
      chkSrMode: { checked: false },
      getAudioCtx: () => audioCtx,
      getAudioResumePromise: () => null,
      getCreatureSfxBuffer: () => ({ duration: 0.5 }),
      getSfxLoadInFlight: () => false,
      isBrowsingMenus: () => false,
      setTextIfChanged: (el, txt) => { el.textContent = txt; },
      syncModalIsolation: () => { modalSyncs++; },
      focusSafely() {},
      isFocusInside: () => true,
      restorePlayFocus: () => { focusRestored++; },
      speakSystem: (m) => spoken.push(m),
      t: () => ({
        audioRecoveryTitle: 'No audio',
        audioRecoveryDesc: 'Tap retry',
        audioRecoveryRetryBtn: 'Retry',
        restartHuntBtn: 'Restart',
        exitHuntBtn: 'Exit'
      })
    });

    assert.equal(ctrl.checkAudioReadinessForGameplayAction(state.targets[0]), false);
    assert.equal(state.audioRecoveryOpen, true);
    assert.equal(stoppedSrc.stopped, true);
    assert.equal(banner.classList.contains('hidden'), false);
    assert.equal(spoken.length, 1);
    assert.equal(modalSyncs, 1);

    // Repeat show while open does not re-announce
    ctrl.showAudioRecoveryBanner();
    assert.equal(spoken.length, 1);

    // Hide restores focus & syncs modal isolation
    ctrl.hideAudioRecoveryBanner();
    assert.equal(state.audioRecoveryOpen, false);
    assert.equal(banner.classList.contains('hidden'), true);
    assert.equal(focusRestored, 1);
    assert.equal(modalSyncs, 2);

    // Running AudioContext still blocks introHunt until _audioPlayedSuccessfully
    audioCtx.state = 'running';
    assert.equal(ctrl.checkAudioReadinessForGameplayAction(state.targets[0]), false);
    state.targets[0]._audioPlayedSuccessfully = true;
    assert.equal(ctrl.checkAudioReadinessForGameplayAction(state.targets[0]), true);
  });

  test('audio-creatures: decodeSfxWithTimeout, playCreatureSfx verification, and chorus cleanup', async () => {
    // decodeSfxWithTimeout resolves & times out cleanly
    const okBuf = await AudioCreatures.decodeSfxWithTimeout(
      { decodeAudioData: async () => ({ duration: 1 }) },
      new ArrayBuffer(4),
      50
    );
    assert.equal(okBuf.duration, 1);
    await assert.rejects(
      AudioCreatures.decodeSfxWithTimeout({ decodeAudioData: () => new Promise(() => {}) }, new ArrayBuffer(4), 15),
      /sfx_decode_timeout/
    );

    const ctx = makeMockAudioCtx({ autoEnd: false });
    let recoveryHidden = false;
    let tutorialFlushed = false;
    let meadowSid = 1;
    let clearedTimers = [];
    const stoppedNode = { stopped: false, stop() { this.stopped = true; } };
    const discPanner = { disconnected: false, disconnect() { this.disconnected = true; } };
    const tg = {
      arch: 'cricket',
      panner: { input: {} },
      _activeSfxSource: null,
      _audioPlayedSuccessfully: false
    };
    const state = {
      running: true,
      mode: 'indoor',
      toneStyle: 'fairytale',
      audioRecoveryOpen: true,
      introHunt: { active: true, audioVerified: false },
      targets: [tg],
      collectionChorusTimers: [101, 102],
      collectionChorusNodes: [{ src: stoppedNode, panner: discPanner }],
      collectionChorusPlaying: true,
      collectionChorusStarting: false
    };
    const aria = {};
    const ctrl = AudioCreatures.createAudioCreaturesController({
      state,
      btnFairytaleChorus: {},
      getAudioCtx: () => ctx,
      getCreatureSfxBuffer: () => ({ duration: 0.4 }),
      getCreatureSfxNormGain: () => 1.0,
      getSfxLoadInFlight: () => false,
      isAudioContextUnavailable: () => false,
      isBrowsingMenus: () => false,
      updateContinuousSpeechDucking() {},
      nowPerf: () => 500,
      rand: () => 0.5,
      hideAudioRecoveryBanner: () => { recoveryHidden = true; },
      flushPendingTutorialActionIfReady: () => { tutorialFlushed = true; },
      showAudioRecoveryBanner() {},
      playFallbackCreatureNote() {},
      nextMeadowSessionId: () => ++meadowSid,
      clearSchedTimeout: (tid) => clearedTimers.push(tid),
      stopAllVoice() {},
      setLabelWithIcon() {},
      setAttrIfChanged: (_el, k, v) => { aria[k] = v; },
      t: () => ({ explorerChorusBtn: 'Play', btnFairytaleChorus: 'Chorus' })
    });

    assert.equal(ctrl.playCreatureSfx(tg, 0.8), true);
    const activeSrc = tg._activeSfxSource;
    assert.ok(activeSrc);
    assert.equal(tg._audioPlayedSuccessfully, true);
    assert.equal(state.introHunt.audioVerified, true);
    assert.equal(recoveryHidden, true);
    assert.equal(tutorialFlushed, true);

    ctrl.dispose();
    assert.deepEqual(clearedTimers, [101, 102]);
    assert.equal(stoppedNode.stopped, true);
    assert.equal(discPanner.disconnected, true);
    assert.equal(state.collectionChorusPlaying, false);
    assert.equal(activeSrc._stopped, true);
    assert.equal(tg._activeSfxSource, null);
    assert.equal(aria['aria-pressed'], 'false');
  });
});

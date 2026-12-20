'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const StorageMod = require('../game/storage.js');
const SpatialAudioMod = require('../engine/spatial-audio.js');
const AudioDirectorMod = require('../game/audio-director.js');
const OpsLifecycleMod = require('../game/ops-lifecycle.js');
const PlayTickMod = require('../game/play-tick.js');
const UiSettingsBindingsMod = require('../game/ui-settings-bindings.js');
const { createListenerRegistry } = require('../game/ui-a11y.js');

function makeQuotaError() {
  const err = new Error('QuotaExceededError');
  err.name = 'QuotaExceededError';
  err.code = 22;
  return err;
}

test('Wave E diag: storage.js reports clearOwnKeys, flushPendingWrites retry, and safeSet retry failures and isolates throwing onError', () => {
  const events = [];
  const data = new Map();
  let failSetCount = 0;
  let throwOnRemove = false;
  let forceAllSetFail = false;

  const mockStore = {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => {
      if (forceAllSetFail || (failSetCount > 0 && k === StorageMod.KEYS.PREFS)) {
        if (!forceAllSetFail) failSetCount -= 1;
        throw makeQuotaError();
      }
      data.set(k, String(v));
    },
    removeItem: (k) => {
      if (throwOnRemove) {
        const err = new Error('remove blocked');
        err.name = 'SecurityError';
        throw err;
      }
      data.delete(k);
    }
  };

  const st = StorageMod.createStorage(mockStore, {
    onError: (op, key, err) => events.push({ op, key, name: err && err.name })
  });

  // safeSet retry failure after OSM_CACHE eviction (via public savePrefsRaw)
  forceAllSetFail = true;
  assert.equal(st.savePrefsRaw({ lang: 'en' }), false);
  assert.ok(events.some((e) => e.op === 'safeSet_retry_failed' && e.key === StorageMod.KEYS.PREFS && e.name === 'QuotaExceededError'));

  // flushPendingWrites retry failure after OSM_CACHE eviction
  events.length = 0;
  assert.equal(st.flushPendingWrites(), false);
  assert.ok(events.some((e) => e.op === 'flush_retry_failed' && e.key === StorageMod.KEYS.PREFS && e.name === 'QuotaExceededError'));

  // clearOwnKeys removeItem throw
  forceAllSetFail = false;
  throwOnRemove = true;
  events.length = 0;
  st.clearOwnKeys();
  assert.ok(events.some((e) => e.op === 'clearOwnKeys_remove_failed' && e.name === 'SecurityError'));

  // Throwing onError callback must be isolated
  const badSt = StorageMod.createStorage(mockStore, {
    onError: () => { throw new Error('sink exploded'); }
  });
  assert.doesNotThrow(() => badSt.clearOwnKeys());
});

test('Wave E diag: spatial-audio.js base64ToArrayBuffer invokes onError on decode throw and isolates throwing onError', () => {
  const origFrom = Buffer.from;
  const seen = [];
  try {
    Buffer.from = () => { throw new RangeError('decode oom'); };
    const ab = SpatialAudioMod.base64ToArrayBuffer('AAAA', (err) => seen.push(err.name));
    assert.equal(ab.byteLength, 0);
    assert.deepEqual(seen, ['RangeError']);

    assert.doesNotThrow(() => {
      const ab2 = SpatialAudioMod.base64ToArrayBuffer('AAAA', () => { throw new Error('bad sink'); });
      assert.equal(ab2.byteLength, 0);
    });
  } finally {
    Buffer.from = origFrom;
  }
});

test('Wave E diag: audio-director.js reports waitWithTimeout, applyBusGain fallback, and non-NotAllowedError media anchor failures', async () => {
  const diag = [];
  const dir = AudioDirectorMod.createAudioDirectorController({
    state: { mode: 'indoor', running: true, headsetMode: 'handsfree', wakeLock: null },
    getAudioCtx: () => null,
    getSfxBus: () => null,
    getVoiceBus: () => null,
    getMediaAnchor: () => null,
    isOutdoorRecordingActive: () => false,
    isGpsReady: () => true,
    nowPerf: () => 0,
    voice: { isSpeaking: () => false, stopAll: () => {} },
    recordDiag: (tag, detail) => diag.push({ tag, detail }),
    handleHeadsetAction: () => {},
    setGameRunning: () => {}
  });

  // 1. waitWithTimeout
  await dir.waitWithTimeout(Promise.reject(new TypeError('race fail')));
  assert.ok(diag.some((e) => e.detail.includes('resume_wait_failed: TypeError')));

  // 2. applyBusGain inner fallback throw
  const badBus = {
    gain: {
      setTargetAtTime() { throw new Error('setTarget fail'); },
      set value(_v) { throw new RangeError('assign fail'); },
      get value() { return 1; }
    }
  };
  diag.length = 0;
  dir.applyBusGain(badBus, 0.28, false, 0, 0.05);
  assert.ok(diag.some((e) => e.detail.includes('bus_gain_failed: RangeError')));

  // 3. tryPlayMediaAnchorEl: NotAllowedError stays quiet; AbortError / sync throw logs
  diag.length = 0;
  const notAllowedErr = Object.assign(new Error('gesture required'), { name: 'NotAllowedError' });
  dir.tryPlayMediaAnchorEl({ play: () => Promise.reject(notAllowedErr) });
  await new Promise((r) => setImmediate(r));
  assert.equal(diag.length, 0);

  const abortErr = Object.assign(new Error('aborted'), { name: 'AbortError' });
  dir.tryPlayMediaAnchorEl({ play: () => Promise.reject(abortErr) });
  await new Promise((r) => setImmediate(r));
  assert.ok(diag.some((e) => e.detail.includes('media_anchor_play_failed: AbortError')));

  diag.length = 0;
  dir.tryPlayMediaAnchorEl({ play: () => { throw new ReferenceError('sync boom'); } });
  assert.ok(diag.some((e) => e.detail.includes('media_anchor_play_failed: ReferenceError')));

  dir.dispose();
});

test('Wave E diag: ops-lifecycle.js reports Clean Update cache, SW unregister, and reload failures', async () => {
  const diag = [];
  const prevWin = global.window;
  const prevConfirm = global.window && global.window.confirm;
  const origCaches = global.caches;
  const origNavDesc = Object.getOwnPropertyDescriptor(global, 'navigator');
  try {
    const fakeLoc = {
      protocol: 'https:',
      href: 'https://example.test/app/',
      pathname: '/app/',
      replace: () => { throw new Error('replace denied'); },
      reload: () => { throw new Error('reload denied'); }
    };
    const fakeNav = {
      onLine: true,
      serviceWorker: {
        getRegistration: async () => { throw new Error('sw lookup failed'); }
      }
    };
    global.window = {
      confirm: () => true,
      location: fakeLoc,
      navigator: fakeNav,
      caches: { keys: async () => { throw new Error('cache keys failed'); } },
      localStorage: { length: 0, key: () => null, removeItem: () => {} }
    };
    const origFetch = global.fetch;
    global.fetch = async (url) => ({
      ok: true,
      status: 200,
      redirected: false,
      headers: { get: () => (String(url).includes('manifest') ? 'application/json' : 'text/html') },
      json: async () => ({ name: 'SoundSeekers', start_url: './' }),
      text: async () => '<div id="mainPlayCard"></div><div id="srLive"></div>'
    });
    try {
      const lc = OpsLifecycleMod.createOpsLifecycleController({
        state: { running: false, lang: 'en' },
        DEV_SIM_ENABLED: true,
        t: () => ({ cleanUpdateConfirm: 'ok', msgCleanUpdateDone: 'done', msgCleanUpdateOffline: 'off' }),
        speakSystem: () => {},
        stopTickLoop: () => {},
        clearActiveGpsWatch: () => {},
        invalidatePendingOsmFetches: () => {},
        recordDiag: (tag, detail) => diag.push({ tag, detail }),
        storage: { clearOwnKeys: () => {} },
        btnCleanUpdate: null
      });
      await lc.performCleanUpdateAndReset();
      assert.ok(diag.some((e) => e.tag === 'offline' && e.detail.includes('cleanUpdate cache delete failed')));
      assert.ok(diag.some((e) => e.tag === 'offline' && e.detail.includes('cleanUpdate SW unregister failed')));
      assert.ok(diag.some((e) => e.tag === 'error' && e.detail.includes('cleanUpdate reload failed')));
      lc.dispose();
    } finally {
      global.fetch = origFetch;
    }
  } finally {
    if (prevWin === undefined) delete global.window;
    else { global.window = prevWin; if (prevConfirm !== undefined) global.window.confirm = prevConfirm; }
    if (origCaches === undefined) delete global.caches; else global.caches = origCaches;
    if (origNavDesc) Object.defineProperty(global, 'navigator', origNavDesc);
  }
});

test('Wave E diag: play-tick.js reports boundary_rustle_failed via recordDiag', () => {
  const diag = [];
  const ctl = PlayTickMod.createPlayTickController({
    state: {
      mode: 'indoor',
      running: true,
      sessionConfigured: true,
      player: { x: 20, y: 0, heading: 0 },
      parkCenter: { x: 0, y: 0 },
      indoorRoom: { active: false, halfW: 5, halfL: 5 },
      boundaryOutActive: false,
      boundaryNearWarned: false,
      boundaryPriorityUntil: 0,
      lastBoundaryWarnAt: 0,
      activeMovement: null,
      targets: [],
      pendingRespawns: [],
      carriedCreatures: []
    },
    get_audioCtx: () => ({ state: 'running' }),
    playBoundaryRustle: () => { throw new Error('rustle boom'); },
    haptic: () => {},
    isIndoorRoomActive: () => false,
    hasActiveCustomZone: () => false,
    activePlayRadiusM: () => 5,
    directionPhrase: () => 'ahead',
    directionSysKey: () => 'ahead',
    relativeAngleDeg: () => 0,
    AudioWorld: { evaluatePlayerBoundary: () => true, evaluatePlayerNearBoundary: () => false },
    speakSystem: () => true,
    t: () => ({ msgBoundaryIndoor: (d) => `out ${d}`, msgBoundary: (d) => `out ${d}`, msgBoundaryReturn: 'back' }),
    nowPerf: () => 5000,
    recordDiag: (tag, detail) => diag.push({ tag, detail }),
    setLastBoundaryWarnAt: () => {}
  });

  // Trigger real boundary crossing catch path in playBoundaryFeedback
  ctl.evaluateAndAnnounceBoundary(5000, 5);
  assert.ok(diag.some((e) => e.tag === 'audio' && e.detail.includes('boundary_rustle_failed: rustle boom')));
  ctl.dispose();
});

test('Wave E diag: ui-settings-bindings.js logs initAudio and SKIP_WAITING failures via _tryWithDiag', async () => {
  const diag = [];
  const listeners = new Map();
  let checkBtnHandler = null;
  const checkBtn = {
    addEventListener: (t, fn) => { if (t === 'click') checkBtnHandler = fn; },
    removeEventListener: () => {}
  };
  const fakeSw = {
    addEventListener: (t, fn) => { listeners.set(t, fn); },
    removeEventListener: (t) => { listeners.delete(t); },
    getRegistration: async () => ({
      active: { state: 'activated' },
      waiting: {
        state: 'installed',
        postMessage: () => { throw new Error('postMessage failed'); }
      },
      installing: null,
      update: async () => {}
    })
  };
  const prevWin = global.window;
  const prevLoc = global.location;
  const prevDoc = global.document;
  try {
    global.window = { navigator: { onLine: true, serviceWorker: fakeSw } };
    global.location = { reload: () => {} };
    global.document = {
      addEventListener: () => {},
      removeEventListener: () => {},
      getElementById: () => null,
      body: { classList: { contains: () => false, add: () => {}, remove: () => {} } }
    };
    const origSetTimeout = global.setTimeout;
    // Fast-forward the 15s wait timer in _waitForPendingWorker
    global.setTimeout = (fn, ms) => origSetTimeout(fn, ms >= 15000 ? 5 : ms);
    try {
      const mod = UiSettingsBindingsMod.createUiSettingsBindingsController({
        dom: { get: (id) => (id === 'btnCheckUpdate' ? checkBtn : null) },
        a11y: { focusSafely: () => {}, announceSR: () => {} },
        DEV_SIM_ENABLED: true,
        get_devSim: () => ({ lastSpokenText: '' }),
        addLog: () => {},
        announceSR: () => {},
        initAudio: () => { throw new Error('initAudio boom'); },
        playHeadsetAck: () => { throw new Error('ack boom should stay quiet'); },
        recordDiag: (tag, detail) => diag.push({ tag, detail }),
        t: () => ({
          msgUpdateChecking: 'checking',
          msgUpdateLatest: 'latest',
          msgUpdateOffline: 'offline',
          msgCleanUpdateOffline: 'offline',
          msgUpdateUnable: 'unable'
        }),
        state: {},
        registry: createListenerRegistry()
      });
      mod.bind();
      assert.equal(typeof checkBtnHandler, 'function');
      await checkBtnHandler();
      assert.ok(diag.some((e) => e.tag === 'audio' && e.detail.includes('check_update_init_audio_failed')));
      assert.ok(diag.some((e) => e.tag === 'offline' && e.detail.includes('sw_skip_waiting_failed')));
      assert.ok(!diag.some((e) => e.detail.includes('ack')));
      mod.dispose();
    } finally {
      global.setTimeout = origSetTimeout;
    }
  } finally {
    if (prevWin === undefined) delete global.window; else global.window = prevWin;
    if (prevLoc === undefined) delete global.location; else global.location = prevLoc;
    if (prevDoc === undefined) delete global.document; else global.document = prevDoc;
  }
});

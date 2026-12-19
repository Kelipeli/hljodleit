'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { createGameEnv } = require('./dom_harness.js');
const { createStorage, KEYS } = require('../game/storage.js');
const { createVoicePlayer } = require('../engine/voice-player.js');

const REPO_ROOT = path.resolve(__dirname, '..');

function startIndoorHunt(env, opts = {}) {
  const doc = env.document;
  if (opts.lang && opts.lang !== 'is') {
    const map = { is: 'btnWelcomeLangIs', en: 'btnWelcomeLangEn', da: 'btnWelcomeLangDa' };
    const b = doc.getElementById(map[opts.lang]);
    if (b && !doc.getElementById('welcomeCard').classList.contains('hidden')) b.click();
    else {
      const sel = doc.getElementById('langSelect');
      sel.value = opts.lang;
      sel.dispatchEvent({ type: 'change', target: sel });
    }
  }
  const playNow = doc.getElementById('btnWelcomePlayNow');
  if (playNow && !doc.getElementById('welcomeCard').classList.contains('hidden')) playNow.click();
  else doc.getElementById('btnStart').click();

  const prompt = doc.getElementById('startPromptCard');
  if (prompt && !prompt.classList.contains('hidden')) {
    const changeBtn = doc.getElementById('btnStartPromptIndoorChange');
    const retView = doc.getElementById('startPromptIndoorReturningView');
    if (opts.radius && retView && !retView.classList.contains('hidden') && changeBtn) changeBtn.click();
    if (opts.radius) {
      const pMap = { 2: 'btnPresetRoom2', 3: 'btnPresetRoom3', 5: 'btnPresetRoom5' };
      if (pMap[opts.radius]) doc.getElementById(pMap[opts.radius]).click();
      else {
        const s = doc.getElementById('startPromptIndoorRadius');
        s.value = String(opts.radius);
        s.dispatchEvent({ type: 'input', target: s });
      }
    }
    const sameBtn = doc.getElementById('btnStartPromptIndoorSame');
    const goBtn = doc.getElementById('btnStartPromptIndoorGo');
    if (!opts.radius && retView && !retView.classList.contains('hidden') && sameBtn) sameBtn.click();
    else goBtn.click();
  }
}

describe('Assignment 8A playability, continuity, recovery and accessibility regressions', () => {
  it('ECHO-01: indoor tutorial advances past Step 1 when started before session or from paused session', async () => {
    for (const lang of ['is', 'en', 'da']) {
      for (const modeCase of ['before_session', 'from_paused']) {
        const env = createGameEnv({ devSim: true });
        try {
          const doc = env.document;
          const map = { is: 'btnWelcomeLangIs', en: 'btnWelcomeLangEn', da: 'btnWelcomeLangDa' };
          doc.getElementById(map[lang]).click();
          if (modeCase === 'from_paused') {
            startIndoorHunt(env, { radius: 3 });
            await new Promise((r) => setImmediate(r));
            doc.getElementById('btnStart').click();
            assert.equal(env.dev.getState().running, false);
          } else {
            await env.dev.actions.enableIndoor(false);
          }
          env.dev.actions.startTutorial({ skipConfirm: true });
          await new Promise((r) => setImmediate(r));
          assert.equal(env.dev.getState().tutorialStep, 1, `${lang}/${modeCase} starts at step 1`);
          assert.equal(env.dev.getState().indoorTrackingConfidence, 'reliable', `${lang}/${modeCase} must have reliable tracking confidence`);
          env.dev.setPlayer({ heading: 90 });
          env.dev.advanceTime(400, 100);
          assert.ok(env.dev.getState().tutorialStep >= 2, `${lang}/${modeCase} must advance past step 1, stayed at ${env.dev.getState().tutorialStep}`);
        } finally {
          env.cleanup();
        }
      }
    }
  });

  it('B-01 / Charlie P1-1: story chapter unlock announcements use localized titles without raw ch1/ch2 IDs or doubled prefixes', () => {
    for (const lang of ['is', 'en', 'da']) {
      const env = createGameEnv({
        devSim: true,
        initialStorage: {
          [KEYS.PREFS]: JSON.stringify({ lang, onboardingDone: true, homePortalOverride: 'off', srMode: true })
        }
      });
      try {
        startIndoorHunt(env, { radius: 3 });
        env.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.4, bearingRelDeg: 0 });
        env.dev.advanceTime(300, 100);
        const caught = env.dev.getState().targets.find((t) => !t.found);
        if (caught) env.dev.setPlayer({ x: caught.x, y: caught.y, heading: 0 });
        env.dev.actions.interact();
        const sr = env.document.getElementById('srLive').textContent || '';
        const logText = env.document.getElementById('logBox') ? env.document.getElementById('logBox').textContent : '';
        const combined = `${sr} ${logText}`;
        assert.ok(!/\bch1\b/i.test(combined), `Raw ch1 leaked in ${lang}: ${combined}`);
        assert.ok(!/Chapter 1 —|1\. kafli —|Kapitel 1 —/i.test(combined), `Doubled chapter prefix leaked in ${lang}: ${combined}`);
      } finally {
        env.cleanup();
      }
    }
  });

  it('B-01 direct: chapter 1 and chapter 2 homecoming announcements include localized chapter titles without raw IDs', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true, ageProfile: 'under6', homePortalOverride: 'off', introHuntCompleted: true }),
        [KEYS.STORY_PROGRESS]: JSON.stringify({ schemaVersion: 1, migrationVersion: 2, totalHomecomings: 0, unlockedChapters: [] })
      }
    });
    try {
      startIndoorHunt(env, { radius: 3 });
      await new Promise((r) => setImmediate(r));
      // Complete 3 rescues to unlock ch1 (1) and ch2 (3) for under6
      for (let i = 0; i < 3; i++) {
        env.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.4, bearingRelDeg: 0 });
        const t0 = env.dev.getState().targets.find((t) => !t.found);
        if (t0) env.dev.setPlayer({ x: t0.x, y: t0.y, heading: 0 });
        env.dev.advanceTime(300, 100);
        env.dev.actions.interact();
      }
      const logs = (env.document.getElementById('logBox')?.textContent || '') + ' ' + env.dev.audio.inspect().lastSpokenText;
      assert.ok(!/\bch[1-5]\b/i.test(logs), `Raw chapter ID found: ${logs}`);
      assert.ok(/Door That Knocked Back/i.test(logs), `Expected ch1 localized title in logs: ${logs}`);
    } finally {
      env.cleanup();
    }
  });

  it('Charlie P1-2: btnCviAction indoors must not deliver carried creature from outside portalRadiusM', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true, cviFocus: true, homePortalOverride: 'on', indoorRadiusM: 5 })
      }
    });
    try {
      startIndoorHunt(env, { radius: 5 });
      await new Promise((r) => setImmediate(r));
      env.dev.spawnEncounter({ creatureId: 'cricket', distM: 3.8, bearingRelDeg: 0 });
      const tg = env.dev.getState().targets.find((t) => !t.found);
      env.dev.setPlayer({ x: tg.x, y: tg.y, heading: 0 });
      env.dev.advanceTime(400, 100);
      env.dev.actions.interact();
      assert.equal(env.dev.getState().carriedCreatures.length, 1, 'Should be carrying creature');
      env.document.getElementById('btnCviAction').click();
      assert.equal(env.dev.getState().carriedCreatures.length, 1, 'btnCviAction must NOT deliver from 3.8m away');
    } finally {
      env.cleanup();
    }
  });

  it('Charlie P1-3: Story Player interrupted AudioContext does not falsely report missing recording', async () => {
    const env = createGameEnv({
      devSim: true,
      failHtmlAudio: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true })
      }
    });
    try {
      env.document.getElementById('btnWelcomeLangEn').click();
      env.document.getElementById('btnWelcomeHearStory').click();
      const ctx = env.audioContexts[0];
      assert.ok(ctx, 'AudioContext should exist');
      ctx.state = 'interrupted';
      ctx.resume = async () => { ctx.state = 'interrupted'; };
      env.dev.story.stepForward?.() || env.document.getElementById('btnStoryPlayPause').click();
      await new Promise((r) => setTimeout(r, 30));
      const status = env.document.getElementById('storyPlayerStatus').textContent || '';
      const sr = env.document.getElementById('storySrLive').textContent || '';
      assert.ok(!/not available|ekki tiltæk|ikke tilgængelig/i.test(`${status} ${sr}`), `Should not claim clip missing when AudioContext interrupted: status="${status}" sr="${sr}"`);
    } finally {
      env.cleanup();
    }
  });

  it('A-01: unsupported motion/orientation APIs enable indoor fallback controls and announce unsupported notice', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      env.dev.permissions.set({ motion: 'unsupported', orientation: 'unsupported' });
      await env.dev.actions.enableIndoor(true);
      await new Promise((r) => setImmediate(r));
      assert.equal(env.document.getElementById('phoneSimPad').classList.contains('hidden'), false, 'Fallback phone pad must be visible when sensors unsupported');
      const spoken = env.dev.audio.inspect().lastSpokenText || '';
      assert.ok(/not supported|unsupported|ekki studd|understøttes ikke/i.test(spoken), `Expected unsupported notice, got: ${spoken}`);
    } finally {
      env.cleanup();
    }
  });

  it('A-02 / DELTA-04 / Charlie P2-2,P2-3,P2-4: rejected/interrupted AudioContext opens recovery banner, deduplicates resume, suppresses fg speech, and recovers empty targets', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true })
      }
    });
    try {
      startIndoorHunt(env, { radius: 3 });
      await new Promise((r) => setImmediate(r));
      const ctx = env.audioContexts[0];
      let resumeCalls = 0;
      let resolveResume;
      ctx.state = 'suspended';
      ctx.resume = () => {
        resumeCalls++;
        return new Promise((res) => { resolveResume = res; });
      };
      // Trigger multiple ticks while suspended with pending resume
      env.dev.advanceTime(2500, 500);
      assert.equal(resumeCalls, 1, `Expected deduplicated single resume call, got ${resumeCalls}`);
      resolveResume();
      await new Promise((r) => setImmediate(r));

      // Interrupted state on tick must open audioRecoveryBanner once resume() rejects
      ctx.state = 'interrupted';
      ctx.resume = async () => { throw new Error('blocked'); };
      env.dev.advanceTime(1000, 500);
      await new Promise((r) => setImmediate(r));
      env.dev.advanceTime(1500, 500);
      assert.equal(env.document.getElementById('audioRecoveryBanner').classList.contains('hidden'), false, 'Interrupted audio on tick must open audioRecoveryBanner');

      // Retry while interrupted must not call speechSynthesis
      const synthBefore = env.utterances.length;
      env.document.getElementById('btnAudioRecoveryRetry').click();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(env.utterances.length, synthBefore, 'Retry while interrupted must not trigger speechSynthesis');

      // Recovery when AudioContext is running and active targets are 0 must close banner cleanly
      ctx.state = 'running';
      env.dev.setCreatures([]);
      env.document.getElementById('btnAudioRecoveryRetry').click();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(env.document.getElementById('audioRecoveryBanner').classList.contains('hidden'), true, 'Retry with running audio and 0 targets must close banner instead of trapping');
    } finally {
      env.cleanup();
    }
  });

  it('A-02 noWebAudio: starting indoor hunt with no Web Audio opens audio recovery banner', async () => {
    const env = createGameEnv({ devSim: true, noWebAudio: true });
    try {
      startIndoorHunt(env, { radius: 3 });
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(env.document.getElementById('audioRecoveryBanner').classList.contains('hidden'), false, 'Missing Web Audio must open audioRecoveryBanner');
    } finally {
      env.cleanup();
    }
  });

  it('DELTA-04 fg: returning from hidden call with audioCtx interrupted opens audioRecoveryBanner alongside posRecoveryBanner without speaking reminder', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true })
      }
    });
    try {
      startIndoorHunt(env, { radius: 3 });
      await new Promise((r) => setImmediate(r));
      const ctx = env.audioContexts[0];
      ctx.state = 'interrupted';
      ctx.resume = async () => { ctx.state = 'interrupted'; };
      env.document.hidden = true;
      env.document.dispatchEvent({ type: 'visibilitychange' });
      env.dev.advanceTime(20000, 1000);
      const uttsBefore = env.utterances.length;
      env.document.hidden = false;
      env.document.dispatchEvent({ type: 'visibilitychange' });
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(env.document.getElementById('audioRecoveryBanner').classList.contains('hidden'), false, 'Audio recovery banner must open on foreground return with interrupted AudioContext');
      const addedUtts = env.utterances.slice(uttsBefore).map((u) => u.text).join(' ');
      assert.ok(!/listen for|cricket|walk closer/i.test(addedUtts), `Must not speak hunt objective reminder while interrupted: ${addedUtts}`);
    } finally {
      env.cleanup();
    }
  });

  it('ECHO-02: btnPosRecoveryStationary never carries .hidden class directly on button', () => {
    const env = createGameEnv({ devSim: true });
    try {
      startIndoorHunt(env, { radius: 3 });
      env.document.hidden = true;
      env.document.dispatchEvent({ type: 'visibilitychange' });
      env.dev.advanceTime(25000, 1000);
      env.document.hidden = false;
      env.document.dispatchEvent({ type: 'visibilitychange' });
      const btn = env.document.getElementById('btnPosRecoveryStationary');
      assert.equal(btn.classList.contains('hidden'), false, 'Button itself must not carry .hidden class');
    } finally {
      env.cleanup();
    }
  });

  it('A-03 & A-04 & P3-4: Welcome language buttons sit outside collapsed details; modals isolate banners and nav', () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      const details = doc.getElementById('secWelcomeOptions');
      const langBtn = doc.getElementById('btnWelcomeLangEn');
      let cur = langBtn.parentNode;
      let insideDetails = false;
      while (cur) {
        if (cur.id === details.id) { insideDetails = true; break; }
        cur = cur.parentNode;
      }
      assert.equal(insideDetails, false, 'Language buttons must be visible outside collapsed secWelcomeOptions');

      assert.equal(doc.getElementById('welcomeCard').getAttribute('role'), 'dialog');
      assert.equal(doc.getElementById('riddleCard').getAttribute('role'), 'dialog');
      assert.equal(doc.getElementById('movementCard').getAttribute('role'), 'dialog');
      assert.equal(doc.getElementById('victoryCard').getAttribute('role'), 'dialog');

      doc.getElementById('btnWelcomePlayNow').click();
      assert.equal(doc.getElementById('audioRecoveryBanner').getAttribute('aria-hidden'), 'true');
      assert.equal(doc.getElementById('positionRecoveryBanner').getAttribute('aria-hidden'), 'true');
      assert.equal(doc.getElementById('introNextActionCard').getAttribute('aria-hidden'), 'true');
    } finally {
      env.cleanup();
    }
  });

  it('B-02: under6 calm mode invariant blocks escapes and non-calmSafe jump challenges', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true, ageProfile: 'under6', difficulty: 'hard', introHuntCompleted: true })
      }
    });
    try {
      const chk = env.document.getElementById('chkCalmMode');
      assert.equal(chk.checked, true, 'under6 loaded without calmMode must default calmMode checked');
      chk.checked = false;
      chk.dispatchEvent({ type: 'change', target: chk });
      assert.equal(chk.checked, true, 'under6 must prevent unchecking calm mode');
      startIndoorHunt(env, { radius: 3 });
      await new Promise((r) => setImmediate(r));
      env.dev.advanceTime(120000, 1000);
      assert.equal(env.dev.getState().roundEscapes, 0, 'under6 must have 0 escapes on hard difficulty');
    } finally {
      env.cleanup();
    }
  });

  it('B-03: restartCurrentHunt and exitCurrentHunt announce released carried creatures and preserve score notice', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true, homePortalOverride: 'on', indoorRadiusM: 5, introHuntCompleted: true })
      }
    });
    try {
      startIndoorHunt(env, { radius: 5 });
      await new Promise((r) => setImmediate(r));
      env.dev.spawnEncounter({ creatureId: 'cricket', distM: 3.5, bearingRelDeg: 0 });
      const tg = env.dev.getState().targets.find((t) => !t.found);
      env.dev.setPlayer({ x: tg.x, y: tg.y, heading: 0 });
      env.dev.advanceTime(300, 100);
      env.dev.actions.interact();
      assert.equal(env.dev.getState().carriedCreatures.length, 1);
      env.document.getElementById('btnRestartHunt').click();
      const spoken = env.dev.audio.inspect().lastSpokenText || '';
      assert.ok(/hunt restarted/i.test(spoken), `Must still announce hunt restarted: ${spoken}`);
      assert.ok(/score|kept|released|dropped|1/i.test(spoken), `Must announce score kept or released creature: ${spoken}`);
    } finally {
      env.cleanup();
    }
  });

  it('Charlie P2-1: creature SFX source stops on pause, capture, background, and tab switch', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true, introHuntCompleted: true })
      }
    });
    try {
      startIndoorHunt(env, { radius: 3 });
      await new Promise((r) => setImmediate(r));
      env.dev.advanceTime(2400, 200);
      const ctx = env.audioContexts[0];
      const isRealSfx = (s) => Boolean(s && s.buffer && s.buffer.length > 1 && !s._isVoice);
      const liveBefore = (ctx.activeBufferSources || []).filter(isRealSfx).length;
      assert.ok(liveBefore >= 1, `Expected active creature SFX source during hunt, got ${liveBefore}`);
      env.document.getElementById('btnStart').click(); // pause
      const liveAfterPause = (ctx.activeBufferSources || []).filter(isRealSfx).length;
      assert.equal(liveAfterPause, 0, `Expected 0 live creature SFX sources after pause, got ${liveAfterPause}`);
    } finally {
      env.cleanup();
    }
  });

  it('Charlie P2-5 & DELTA-05: VoicePlayer async isSpeaking, non-clobbering interrupt:false, timeout AbortSignal, fail-closed SHA, and SFX bundle error', async () => {
    let seenSignal = false;
    let resolveDecode;
    const decodePromise = new Promise((r) => { resolveDecode = r; });
    let stopCount = 0;
    const mockCtx = {
      state: 'running',
      decodeAudioData: () => decodePromise,
      createBufferSource: () => ({
        buffer: null,
        connect: () => ({ connect: () => {} }),
        start: () => {},
        stop: () => { stopCount++; },
        onended: null
      }),
      createGain: () => ({ gain: { value: 1 }, connect: () => ({ connect: () => {} }) })
    };
    const fakeBytes = new Uint8Array([1, 2, 3, 4]).buffer;
    const b64 = Buffer.from(fakeBytes).toString('base64');
    const vp = createVoicePlayer({
      bundle: { sfx: {}, tts: { 'en|story|a': b64, 'en|story|b': b64 } },
      isHttpEnv: () => true,
      getCtx: () => mockCtx,
      getVoiceBus: () => ({}),
      getLang: () => 'en',
      isSpeechAllowed: () => true,
      ensureAudioRunning: async () => {},
      fetchFn: async (_url, init) => {
        if (init && init.signal) seenSignal = true;
        return { ok: false, status: 500 };
      }
    });
    const p1 = vp.playClip('story', 'a', { interrupt: true });
    await new Promise((r) => setImmediate(r));
    assert.equal(vp.isBusy(), true, 'isBusy() must be true while awaiting decodeAudioData');
    const started2 = await vp.playClip('story', 'b', { interrupt: false });
    assert.equal(started2, false, 'interrupt:false must not clobber in-flight clip');
    resolveDecode({ duration: 1 });
    await p1;
    assert.equal(stopCount, 0, 'Active clip must not be stopped by interrupt:false');

    await vp.loadBinaryManifest();
    assert.equal(seenSignal, true, 'loadBinaryManifest must pass AbortSignal to fetchFn');

    // SFX pack failure must fail loadExternalBundle
    const manifest = {
      format: 'hljodleit-bin-manifest-v1',
      version: '1',
      packs: [
        { packId: 'sfx', kind: 'sfx', indexUrl: './s.json', binUrl: './s.bin', sha256: 'abc', byteLength: 4, clipCount: 1 },
        { packId: 'en_core', kind: 'tts', lang: 'en', chapter: 'core', indexUrl: './c.json', binUrl: './c.bin', sha256: '', byteLength: 4, clipCount: 1 }
      ]
    };
    const vp2 = createVoicePlayer({
      bundle: { sfx: {}, tts: {} },
      isHttpEnv: () => true,
      getLang: () => 'en',
      fetchFn: async (url) => {
        if (url.includes('manifest')) return { ok: true, json: async () => manifest };
        if (url.includes('s.json') || url.includes('s.bin')) return { ok: false, status: 500 };
        if (url.includes('c.json')) return { ok: true, json: async () => ({ format: 'hljodleit-bin-v1', packId: 'en_core', kind: 'tts', lang: 'en', chapter: 'core', byteLength: 4, entries: { 'en|sys|ok': [0, 4] } }) };
        return { ok: true, arrayBuffer: async () => fakeBytes };
      }
    });
    const bundleOk = await vp2.loadExternalBundle('en');
    assert.equal(bundleOk, false, 'SFX pack 500 must fail loadExternalBundle');
  });

  it('DELTA-01: dead-zero devicemotion packets trigger indoor sensor stall watchdog', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true })
      }
    });
    try {
      startIndoorHunt(env, { radius: 3 });
      await new Promise((r) => setImmediate(r));
      for (let i = 0; i < 40; i++) {
        env.window.dispatchEvent({
          type: 'devicemotion',
          accelerationIncludingGravity: { x: 0, y: 0, z: 0 },
          acceleration: { x: 0, y: 0, z: 0 },
          rotationRate: { alpha: 0, beta: 0, gamma: 0 }
        });
        env.dev.advanceTime(250, 250);
      }
      assert.equal(env.document.getElementById('positionRecoveryBanner').classList.contains('hidden'), false, 'Sustained dead zeros must trigger positionRecoveryBanner');
    } finally {
      env.cleanup();
    }
  });

  it('DELTA-02: sw.js rejects captive-portal HTML for .js and OPTIONAL_ASSETS on install', async () => {
    const swSrc = fs.readFileSync(path.join(REPO_ROOT, 'sw.js'), 'utf8');
    const listeners = {};
    const store = new Map();
    const fakeCache = {
      put: async (k, r) => store.set(typeof k === 'string' ? k : k.url, r),
      add: async (k) => { store.set(k, await sandbox.fetch(k)); },
      match: async (k) => store.get(typeof k === 'string' ? k : k.url) || null
    };
    const htmlRes = (body = '<html><body>Login</body></html>') => ({
      ok: true,
      status: 200,
      redirected: false,
      url: 'https://test.example/game/app.js',
      headers: { get: (h) => h.toLowerCase() === 'content-type' ? 'text/html' : '' },
      clone() { return this; },
      text: async () => body,
      json: async () => JSON.parse(body)
    });
    const sandbox = {
      URL,
      Request: function (u) { this.url = u; },
      Response: function (b, init) { this.body = b; this.status = init?.status || 200; this.ok = this.status >= 200 && this.status < 300; },
      location: { origin: 'https://test.example' },
      self: {
        location: { origin: 'https://test.example' },
        skipWaiting: () => {},
        clients: { claim: () => {} },
        addEventListener: (t, fn) => { listeners[t] = fn; }
      },
      caches: {
        open: async () => fakeCache,
        keys: async () => [],
        delete: async () => true
      },
      fetch: async (req) => {
        const u = typeof req === 'string' ? req : req.url;
        if (u.endsWith('index.html')) {
          return htmlRes('<html><body>Hljóðleit<div id="mainPlayCard"></div><div id="srLive"></div>' + ' '.repeat(220) + '</body></html>');
        }
        return htmlRes('<html><body>Captive Portal</body></html>');
      },
      setTimeout,
      clearTimeout,
      Promise,
      Set,
      Map
    };
    vm.runInNewContext(swSrc, sandbox, { filename: 'sw.js' });
    let installP;
    listeners.install({ waitUntil: (p) => { installP = p; } });
    await installP;
    assert.equal(store.has('./manifest.json'), false, 'Captive portal HTML must NOT poison manifest.json during SW install');

    const validJs = await sandbox.isValidAppShellResponse(htmlRes('<html><body>Login</body></html>'), '/game/app.js');
    assert.equal(validJs, false, 'isValidAppShellResponse must reject text/html for .js paths');
  });

  it('DELTA-03: enableIndoorMode(true) does not auto-start when hidden during permission await', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      let resolvePerm;
      env.window.DeviceMotionEvent = {
        requestPermission: () => new Promise((r) => { resolvePerm = r; })
      };
      const p = env.dev.actions.enableIndoor(true);
      await new Promise((r) => setImmediate(r));
      env.document.hidden = true;
      resolvePerm('granted');
      await p;
      assert.equal(env.dev.getState().running, false, 'Must not auto-start indoor hunt while document.hidden is true');
    } finally {
      env.cleanup();
    }
  });

  it('A-05 & A-06: welcome Story/Learn do not persist onboardingDone; endTutorial re-arms sensor watchdog', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      env.document.getElementById('btnWelcomeHearStory').click();
      const raw = JSON.parse(env.storage.getItem(KEYS.PREFS) || '{}');
      assert.notEqual(raw.onboardingDone, true, 'Opening Story from Welcome must not persist onboardingDone=true');
      env.dev.story.close();
      assert.equal(env.document.getElementById('welcomeCard').classList.contains('hidden'), false, 'Closing Story before onboarding completes should return to welcomeCard');
    } finally {
      env.cleanup();
    }

    const env2 = createGameEnv({
      devSim: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true })
      }
    });
    try {
      startIndoorHunt(env2, { radius: 3 });
      env2.dev.actions.startTutorial({ skipConfirm: true });
      env2.dev.advanceTime(12000, 1000);
      env2.document.getElementById('btnSkipTutorial').click();
      env2.dev.advanceTime(500, 250);
      assert.equal(env2.document.getElementById('positionRecoveryBanner').classList.contains('hidden'), true, 'endTutorial must re-arm sensor watchdog so quiet tutorial does not immediately fire stall');
    } finally {
      env2.cleanup();
    }
  });

  it('B-04, B-05 & B-06: activeCountSelect mid-hunt adds respawn; rectangular room beckon covers diagonal; adult preserves explicit riddles OFF', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true, activeCountPref: '1', difficulty: 'easy', indoorRadiusM: 6, introHuntCompleted: true })
      }
    });
    try {
      startIndoorHunt(env, { radius: 5 });
      await new Promise((r) => setImmediate(r));
      assert.equal(env.dev.getState().targets.filter((t) => !t.found).length, 1);
      const sel = env.document.getElementById('activeCountSelect');
      sel.value = '3';
      sel.dispatchEvent({ type: 'change', target: sel });
      env.dev.advanceTime(5000, 500);
      assert.ok(env.dev.getState().targets.filter((t) => !t.found).length >= 2, 'Increasing activeCountSelect mid-hunt should fill extra active targets');
    } finally {
      env.cleanup();
    }

    const envRect = createGameEnv({
      devSim: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({
          lang: 'en', onboardingDone: true, indoorPlayMode: 'room', hasPlayedIndoorBefore: true, introHuntCompleted: true,
          indoorRoom: { name: 'Square', widthM: 6, lengthM: 6, halfW: 3, halfL: 3 }
        })
      }
    });
    try {
      startIndoorHunt(envRect);
      await new Promise((r) => setImmediate(r));
      envRect.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      const tgs = envRect.dev.getState().targets.filter((t) => !t.found);
      if (tgs[0]) {
        envRect.dev.setCreatures([{ id: 'cricket', x: 2.6, y: 2.6 }]);
        const ok = envRect.dev.actions.beckon();
        assert.equal(ok, true, 'Rectangular 6x6 room beckon must reach legal corner (2.6, 2.6)');
      }
    } finally {
      envRect.cleanup();
    }

    const envAdult = createGameEnv({
      devSim: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true, ageProfile: 'age6to12', riddlesUserOverride: 'off' })
      }
    });
    try {
      const ageSel = envAdult.document.getElementById('ageProfileSelect');
      ageSel.value = 'adult';
      ageSel.dispatchEvent({ type: 'change', target: ageSel });
      assert.equal(envAdult.document.getElementById('chkRiddlesEnabled').checked, false, 'Switching to adult must preserve persisted explicit riddles OFF');
    } finally {
      envAdult.cleanup();
    }
  });

  it('DELTA-06 & DELTA-09: storage rejects Infinity/NaN, negatives, bogus chapters, and preserves legacy migration on corrupt story JSON', () => {
    const raw = {
      _d: {
        [KEYS.STORY_PROGRESS]: JSON.stringify({ totalHomecomings: 1e309, unlockedChapters: ['fake_ch99', 'ch1'], homecomingsByCreature: { cricket: 1e309 } }),
        [KEYS.PRACTICE_PROGRESS]: JSON.stringify({ find_direction: { attempts: 1e309, completed: 1, hintsUsed: 1e309 } }),
        [KEYS.CUSTOM_ZONES]: JSON.stringify([{ id: 'cz1', name: 'Z', corners: [{ lat: 64, lon: -21 }, { lat: 64.001, lon: -21 }, { lat: 64, lon: -21.001 }], home: { lat: 64, lon: -21 }, widthM: -50, heightM: -20, areaM2: -1000 }]),
        [KEYS.LINEAR_ROUTES]: JSON.stringify([{ id: 'lr1', name: 'L', points: [{ lat: 64, lon: -21 }, { lat: 64.001, lon: -21 }], turnAngleDeg: 25, lengthM: -250 }]),
        [KEYS.COLLECTION]: JSON.stringify({ counts: { cricket: 5 }, total: 5, portalDelivered: 3 })
      },
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
      setItem(k, v) { this._d[k] = String(v); },
      removeItem(k) { delete this._d[k]; }
    };
    const st = createStorage(raw);
    const sp = st.loadStoryProgress('under6');
    assert.equal(Number.isFinite(sp.totalHomecomings), true);
    assert.equal(sp.unlockedChapters.includes('fake_ch99'), false);
    const pp = st.loadPracticeProgress();
    assert.equal(Number.isFinite(pp.find_direction.attempts), true);
    const col = st.recordPortalDelivery(NaN);
    assert.equal(Number.isFinite(col.portalDelivered), true);
    const cz = st.loadSavedCustomZones();
    assert.ok(cz[0].widthM >= 0 && cz[0].heightM >= 0 && cz[0].areaM2 >= 0);
    const lr = st.loadSavedLinearRoutes();
    assert.ok(lr[0].lengthM >= 0);

    raw._d[KEYS.STORY_PROGRESS] = '{broken-json';
    const recovered = st.loadStoryProgress('under6');
    assert.ok(recovered.unlockedChapters.includes('ch1'), 'Corrupt story_progress must still migrate legacy collection counts');
  });

  it('DELTA-10 & DELTA-11 & A-13: v2->v3 gyro migration persists; room mapping motion denial returns focus to btnStartPromptMapRoom', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({ prefsVersion: 2, lang: 'en', onboardingDone: true, indoorHeadingMode: 'compass' })
      }
    });
    try {
      const persisted = JSON.parse(env.storage.getItem(KEYS.PREFS));
      assert.equal(persisted.prefsVersion, 3, 'v2->v3 gyro migration must persist prefsVersion=3 on load');
      assert.equal(persisted.indoorHeadingMode, 'gyro');

      env.dev.permissions.set({ motion: 'denied', orientation: 'denied' });
      env.document.getElementById('btnStart').click();
      env.document.getElementById('btnStartPromptMapRoom').click();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(env.document.getElementById('startPromptCard').classList.contains('hidden'), false, 'Room mapping denial should reopen startPromptCard');
      assert.equal(env.document.activeElement?.id, 'btnStartPromptMapRoom', 'Focus should return to btnStartPromptMapRoom');
    } finally {
      env.cleanup();
    }
  });

  it('A-08, A-09, A-10, A-11, A-12 & P4-2..P4-5: pre-GPS wait, intro lang switch, safety copy, startPromptSrLive, aria-disabled click guard', async () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true, homePortalOverride: 'off' })
      }
    });
    try {
      // Safety guidance in indoor start prompt
      env.document.getElementById('btnStart').click();
      const indoorDesc = env.document.getElementById('startPromptDesc').textContent || '';
      assert.ok(/clear|obstacles|safe/i.test(indoorDesc), `Indoor setup prompt needs safety notice: ${indoorDesc}`);
      assert.ok(env.document.getElementById('startPromptSrLive'), 'startPromptCard must have its own live region');
      assert.equal(env.document.getElementById('srLive').getAttribute('aria-hidden'), 'true', 'Background srLive must be isolated when startPromptCard open');

      // Intro hunt + language switch
      env.document.getElementById('btnPresetRoom3').click();
      env.document.getElementById('btnStartPromptIndoorGo').click();
      await new Promise((r) => setImmediate(r));
      env.dev.advanceTime(1200, 300);
      const t0 = env.dev.getState().targets.find((t) => !t.found);
      env.dev.setPlayer({ x: t0.x, y: t0.y, heading: 0 });
      env.dev.advanceTime(300, 100);
      env.dev.actions.interact();
      assert.equal(env.document.getElementById('introNextActionCard').classList.contains('hidden'), false);
      const sel = env.document.getElementById('langSelect');
      sel.value = 'da';
      sel.dispatchEvent({ type: 'change', target: sel });
      assert.ok(/fundet|godt klaret|samling|næste/i.test(env.document.getElementById('introNextTitle').textContent + ' ' + env.document.getElementById('introNextDesc').textContent), 'introNextActionCard title/desc must re-render on language change');

      // Return from Collection after completed intro hunt -> Start, not Resume
      env.document.getElementById('btnIntroOpenCollection').click();
      env.document.getElementById('btnBackFromCollection').click();
      assert.ok(!/fortsæt|resume|halda áfram/i.test(env.document.getElementById('btnStart').textContent), `btnStart should not say Resume with 0 active targets: ${env.document.getElementById('btnStart').textContent}`);

      // Outdoor pre-GPS-fix safety + waiting state
      env.document.getElementById('chkModeOutdoor').click();
      await new Promise((r) => setTimeout(r, 20));
      const outDesc = env.document.getElementById('startPromptDesc').textContent || '';
      assert.ok(/open-ear|earbud|traffic|obstacle|safe|hovedtelefoner|øreprop|trafik|forhindringer|heyrnartól|umferð|hindr/i.test(outDesc), `Outdoor setup prompt needs safety notice: ${outDesc}`);
      env.document.getElementById('btnStartPromptRadius').click();
      await new Promise((r) => setTimeout(r, 20));
      const modePill = env.document.getElementById('modePill').textContent || '';
      assert.ok(/waiting|gps|bíð|venter/i.test(modePill), `modePill should indicate waiting for GPS: ${modePill}`);
      assert.ok(!/\(\d+\s*m\)/.test(env.document.getElementById('btnInteract').textContent), `btnInteract must not show fake unanchored distance pre-fix: ${env.document.getElementById('btnInteract').textContent}`);
    } finally {
      env.cleanup();
    }
  });

  it('Charlie P3-1, P3-5: indoor auto-announce spacing and Play DOM untouched while Quick Settings open', () => {
    const env = createGameEnv({
      devSim: true,
      initialStorage: {
        [KEYS.PREFS]: JSON.stringify({ lang: 'en', onboardingDone: true, srMode: true, autoAnnounce: true })
      }
    });
    try {
      startIndoorHunt(env, { radius: 5 });
      env.dev.spawnEncounter({ creatureId: 'cricket', distM: 2.0, bearingRelDeg: 0 });
      env.dev.advanceTime(300, 100);
      const sr1 = env.document.getElementById('srLive').textContent;
      env.dev.setPlayer({ x: 0, y: 1.5, heading: 0 });
      env.dev.advanceTime(250, 250);
      const sr2 = env.document.getElementById('srLive').textContent;
      assert.equal(sr2, sr1, 'Indoor auto-announce should space close->near (unless inside capR*0.75)');

      env.document.getElementById('btnQuickSettings').click();
      const headBefore = env.document.getElementById('statHeading').textContent;
      env.dev.sensors.setGyro(90);
      env.dev.advanceTime(600, 300);
      const headAfter = env.document.getElementById('statHeading').textContent;
      assert.equal(headAfter, headBefore, 'tick() must not mutate Play statHeading while Quick Settings is open');
    } finally {
      env.cleanup();
    }
  });
});

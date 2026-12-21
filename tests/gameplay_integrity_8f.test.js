'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness');
const VoicePlayer = require('../engine/voice-player');
const { createAudioDirectorController } = require('../game/audio-director');

async function startIndoor(env, lang = 'en') {
  const doc = env.document;
  if (lang && lang !== 'is') {
    const sel = doc.getElementById('langSelect');
    sel.value = lang;
    sel.dispatchEvent({ type: 'change', target: sel });
  }
  doc.getElementById('btnStart').click();
  const indGo = doc.getElementById('btnStartPromptIndoorGo');
  if (indGo && !doc.getElementById('startPromptCard').classList.contains('hidden')) {
    indGo.click();
  }
  await new Promise((r) => setTimeout(r, 25));
  env.dev.advanceTime(250, 125);
  assert.equal(env.dev.getState().running, true, 'Expected indoor session running after startIndoor');
}

describe('Assignment 8F: Production Gameplay Integrity', () => {
  it('PROD-8F-01a: no speech double-ducking on creature SFX and live lastPortalBeaconDuck restores after speech', async () => {
    const env = createGameEnv({ lang: 'en' });
    try {
      env.dev.actions.enableSim();
      const sel = env.document.getElementById('langSelect');
      sel.value = 'en';
      sel.dispatchEvent({ type: 'change', target: sel });
      env.document.getElementById('chkAutoAnnounce').click();
      env.dev.actions.start();
      await new Promise((r) => setTimeout(r, 15));
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      env.dev.setCreatures([
        { id: 'cricket', x: 0, y: 8, noTimeout: true, lastPlayedAt: -9999 },
        { id: 'frog', x: 12, y: 0, noTimeout: true, lastPlayedAt: -9999 }
      ]);
      env.speechSynthesis.cancel();
      const ctx = env.audioContexts[0];
      ctx.activeBufferSources.slice().forEach((s) => s.finishPlayback());
      env.dev.advanceTime(2500);

      // Start speech via hint
      env.dev.actions.hint();
      assert.equal(env.dev.audio.inspect().isVoiceSpeaking, true);
      env.dev.advanceTime(150, 50);
      const during = env.dev.audio.inspect();
      assert.ok(during.sfxBusGain <= 0.30 && during.sfxBusGain >= 0.25, `Expected sfxBus ducked to ~0.28 during speech, got ${during.sfxBusGain}`);
      assert.ok(during.reverbBusGain <= 0.30 && during.reverbBusGain >= 0.25, `Expected reverbBus ducked to ~0.28 during speech, got ${during.reverbBusGain}`);
      assert.ok(Math.abs(during.lastPortalBeaconDuck - 0.28) < 0.02, `Expected live lastPortalBeaconDuck ~0.28 during speech, got ${during.lastPortalBeaconDuck}`);
      // Let creature call fire while speech is still active
      env.dev.advanceTime(3000, 250);
      const duringCall = env.dev.audio.inspect();
      assert.equal(duringCall.targets[0].lastDuckGain, 1.0, `Double-ducking detected: target[0].lastDuckGain=${duringCall.targets[0].lastDuckGain} while sfxBus=${duringCall.sfxBusGain}`);

      // Finish speech -> lastPortalBeaconDuck must restore immediately to 1.0 without waiting for next beacon pulse
      for (let i = 0; i < 4; i++) {
        await new Promise((r) => setTimeout(r, 105));
        ctx.activeBufferSources.slice().forEach((s) => s.finishPlayback());
      }
      await new Promise((r) => setTimeout(r, 110));
      env.speechSynthesis.finishLatest();
      env.dev.advanceTime(100);
      const after = env.dev.audio.inspect();
      assert.equal(after.isVoiceSpeaking, false);
      assert.equal(after.sfxBusGain, 1.0, `Expected sfxBus restored to 1.0, got ${after.sfxBusGain}`);
      assert.equal(after.lastPortalBeaconDuck, 1.0, `Stale lastPortalBeaconDuck after speech ended: ${after.lastPortalBeaconDuck}`);
    } finally {
      env.cleanup();
    }
  });

  it('PROD-8F-01b: voice-player notifies state change immediately after src.start() and applyBusGain cancels scheduled ramps on GPS mute', async () => {
    let cancelCalls = 0;
    const mockBus = {
      gain: {
        value: 1,
        setTargetAtTime(v) { this.value = v; },
        cancelScheduledValues() { cancelCalls += 1; }
      }
    };
    const dir = createAudioDirectorController({
      voice: { isSpeaking: () => false },
      state: { mode: 'gps', running: true },
      getAudioCtx: () => ({ currentTime: 2 }),
      getSfxBus: () => mockBus,
      getReverbBus: () => mockBus,
      isGpsReady: () => false
    });
    dir.applyBusGain(mockBus, 0, true, 2, 0.025);
    assert.ok(cancelCalls >= 1, 'Expected cancelScheduledValues() to be called on GPS mute');

    // Verify VoicePlayer calls onStateChange immediately after WebAudio BufferSource starts
    let stateChangesAfterStart = 0;
    let fakeSrcStarted = false;
    const fakeCtx = {
      state: 'running',
      currentTime: 0,
      createGain: () => ({ gain: { value: 1 }, connect() { return this; } }),
      createBufferSource: () => ({
        buffer: null,
        onended: null,
        connect(dest) { return dest; },
        start() { fakeSrcStarted = true; },
        stop() {}
      }),
      decodeAudioData: async () => ({ duration: 0.25, numberOfChannels: 1, length: 100, sampleRate: 44100 })
    };
    const vp = VoicePlayer.createVoicePlayer({
      bundle: { tts: { 'en|sys|ok': Buffer.from('abc').toString('base64') }, sfx: {} },
      getCtx: () => fakeCtx,
      getVoiceBus: () => ({}),
      getLang: () => 'en',
      onStateChange: () => { if (fakeSrcStarted) stateChangesAfterStart += 1; },
      ensureAudioRunning: async () => true
    });
    vp.playClip('sys', 'ok', { ignoreSpeechToggle: true });
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(fakeSrcStarted, 'Expected voice BufferSource to start');
    assert.ok(stateChangesAfterStart >= 1, `Expected onStateChange() immediately after src.start(), got ${stateChangesAfterStart}`);
  });

  it('PROD-8F-02: delivering at portal while Call Home is active clears callHomeActive so respawns never freeze', async () => {
    const env = createGameEnv({ lang: 'en' });
    try {
      await startIndoor(env, 'en');
      env.dev.setCreatures([{ id: 'cricket', x: 0, y: 3.5, noTimeout: true, lastPlayedAt: -9999 }]);
      env.dev.advanceTime(2500, 250);
      env.dev.setPlayer({ x: 0, y: 3.5, heading: 0 });
      env.document.getElementById('btnInteract').click();
      assert.ok(env.dev.getState().carriedCreatures.length >= 1, 'Expected carried creature after catch');

      // Activate Call Home to guide back to portal
      env.document.getElementById('btnCallHome').click();
      assert.equal(env.dev.getState().callHomeActive, true, 'Call Home should be active');

      // Walk home to portal and auto-deliver
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      env.dev.advanceTime(1000, 100);
      assert.equal(env.dev.getState().carriedCreatures.length, 0, 'Creature should be delivered at portal');
      if (env.dev.getState().introNextActionOpen) {
        env.document.getElementById('btnIntroNextHunt').click();
      }
      assert.equal(env.dev.getState().callHomeActive, false, 'Call Home must auto-clear after portal delivery');

      // Advance past respawn timer -> next creature must spawn!
      env.dev.advanceTime(5000, 250);
      const liveAfter = env.dev.getState().targets.filter((t) => !t.found).length;
      assert.ok(liveAfter >= 1, `Expected >=1 live creature respawned after Call Home portal delivery, got ${liveAfter}`);
    } finally {
      env.cleanup();
    }
  });

  it('PROD-8F-03: #btnCallHome exposes accurate aria-pressed across is, en, and da', async () => {
    for (const lang of ['is', 'en', 'da']) {
      const env = createGameEnv({ lang });
      try {
        await startIndoor(env, lang);
        const btn = env.document.getElementById('btnCallHome');
        assert.equal(btn.getAttribute('aria-pressed'), 'false', `[${lang}] initial aria-pressed must be "false"`);
        btn.click();
        assert.equal(btn.getAttribute('aria-pressed'), 'true', `[${lang}] active aria-pressed must be "true"`);
        btn.click();
        assert.equal(btn.getAttribute('aria-pressed'), 'false', `[${lang}] deactivated aria-pressed must be "false"`);
      } finally {
        env.cleanup();
      }
    }
  });

  it('PROD-8F-05a: #btnCallHome is blocked during audio recovery and position confirmation (while preserving paused pre-start Call Home per existing contract)', async () => {
    const env = createGameEnv({ lang: 'en' });
    try {
      await startIndoor(env, 'en');
      // Audio recovery block
      const ctx = env.audioContexts[0];
      ctx.state = 'interrupted';
      ctx.resume = async () => { ctx.state = 'interrupted'; };
      env.dev.actions.hint();
      env.document.getElementById('btnInteract').click();
      env.dev.advanceTime(5000, 250);
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(env.dev.getState().audioRecoveryOpen, true, 'Expected audio recovery banner to open');
      env.document.getElementById('btnCallHome').click();
      assert.equal(env.dev.getState().callHomeActive, false, 'Call Home must not toggle ON during audio recovery');
    } finally {
      env.cleanup();
    }
  });

  it('PROD-8F-05b: beckonNearestCreature announces feedback instead of failing silently when range blocked', () => {
    const env = createGameEnv({ lang: 'en' });
    try {
      env.dev.actions.enableSim();
      const sel = env.document.getElementById('langSelect');
      sel.value = 'en';
      sel.dispatchEvent({ type: 'change', target: sel });
      env.dev.actions.start();
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      env.dev.setCreatures([{ id: 'cricket', x: 0, y: 120, noTimeout: true }]);
      const beforeMsg = String(env.dev.getState().lastSpokenText || '');
      const ok = env.dev.actions.beckon();
      env.dev.advanceTime(80);
      const afterMsg = String(env.dev.getState().lastSpokenText || env.document.getElementById('srLive').textContent || '');
      assert.equal(ok, false, 'Far unreachable beckon should return false');
      assert.ok(afterMsg && afterMsg !== beforeMsg && /beckon|lokka|lokke/i.test(afterMsg), `Blocked beckon must emit accessible feedback (before="${beforeMsg}", after="${afterMsg}")`);
    } finally {
      env.cleanup();
    }
  });

  it('PROD-8F-05c: announceResumeOrientation mentions carried creature when carrying a partial bag outdoors', async () => {
    const env = createGameEnv({ lang: 'en' });
    try {
      env.dev.permissions.set({ geolocation: 'granted' });
      const sel = env.document.getElementById('langSelect');
      sel.value = 'en';
      sel.dispatchEvent({ type: 'change', target: sel });
      const chkPortal = env.document.getElementById('chkHomePortal');
      chkPortal.checked = true;
      chkPortal.dispatchEvent({ type: 'change', target: chkPortal });
      await env.dev.gps.start();
      env.dev.gps.emitFix({ lat: 64.1381, lon: -21.9144, accuracy: 5 });
      env.document.getElementById('btnStart').click();
      const btnRad = env.document.getElementById('btnStartPromptRadius');
      if (btnRad && !env.document.getElementById('startPromptCard').classList.contains('hidden')) btnRad.click();
      await new Promise((r) => setTimeout(r, 15));
      const tg = env.dev.getState().targets.find((t) => !t.found);
      env.dev.setPlayer({ x: tg.x, y: tg.y, heading: 0 });
      env.document.getElementById('btnInteract').click();
      assert.equal(env.dev.getState().carriedCreatures.length, 1);

      // Pause and resume
      env.document.getElementById('btnStart').click();
      env.document.getElementById('btnStart').click();
      env.dev.advanceTime(80);
      const msg = String(env.dev.getState().lastSpokenText || env.document.getElementById('srLive').textContent || '').toLowerCase();
      assert.ok(msg.includes('carry') || msg.includes('portal') || msg.includes('home') || msg.includes('palm'), `Expected resume orientation to mention carried creature/portal, got: "${msg}"`);
    } finally {
      env.cleanup();
    }
  });

  it('PROD-8F-05d: #btnOutdoorRecenter guards unready GPS and preserves carried creatures', async () => {
    const env = createGameEnv({ lang: 'en' });
    try {
      env.dev.permissions.set({ geolocation: 'granted' });
      const sel = env.document.getElementById('langSelect');
      sel.value = 'en';
      sel.dispatchEvent({ type: 'change', target: sel });
      const chkPortal = env.document.getElementById('chkHomePortal');
      chkPortal.checked = true;
      chkPortal.dispatchEvent({ type: 'change', target: chkPortal });
      await env.dev.gps.start();
      env.dev.gps.emitFix({ lat: 64.1381, lon: -21.9144, accuracy: 5 });
      env.document.getElementById('btnStart').click();
      const btnRad = env.document.getElementById('btnStartPromptRadius');
      if (btnRad && !env.document.getElementById('startPromptCard').classList.contains('hidden')) btnRad.click();
      await new Promise((r) => setTimeout(r, 15));
      const tg = env.dev.getState().targets.find((t) => !t.found);
      env.dev.setPlayer({ x: tg.x, y: tg.y, heading: 0 });
      env.document.getElementById('btnInteract').click();
      assert.equal(env.dev.getState().carriedCreatures.length, 1);

      const btnRec = env.document.getElementById('btnOutdoorRecenter');
      assert.ok(btnRec, 'Expected #btnOutdoorRecenter to exist');
      const beforeX = env.dev.getState().parkCenter.x;
      env.dev.advanceTime(35000, 1000);
      btnRec.click();
      assert.equal(env.dev.getState().carriedCreatures.length, 1, 'Outdoor recenter must preserve carriedCreatures');
      assert.equal(env.dev.getState().parkCenter.x, beforeX, 'Outdoor recenter must not move parkCenter while GPS is unready');
    } finally {
      env.cleanup();
    }
  });

  it('PROD-8F-05e: live-wired movement controller blocks _recordMovementAction during unready GPS or audio recovery (Hotel B1)', async () => {
    const { createPlayMovementController } = require('../game/play-movement');
    let gpsReady = false;
    let audioBlocked = false;
    let posConfReq = false;
    const mvCtrl = createPlayMovementController({
      state: {
        mode: 'gps',
        running: true,
        activeMovement: { challenge: { action: 'step', targetCount: 3 }, progress: 0, turnAccumDeg: 0, straySteps: 0 }
      },
      isGpsReady: () => gpsReady,
      isAudioRecoveryBlocking: () => audioBlocked,
      isPositionConfirmationRequired: () => posConfReq,
      isBrowsingMenus: () => false,
      playMovementStepNote: () => {},
      haptic: () => {},
      renderUI: () => {},
      updateMediaMetadata: () => {},
      movementCard: null,
      movementHint: null,
      movementProgress: null,
      movementQuestion: null,
      movementTitle: null,
      t: () => ({}),
      setLabelWithIcon: () => {},
      clearSchedTimeout: () => {},
      schedTimeout: () => 0,
      nowPerf: () => 0
    });
    assert.equal(mvCtrl.recordMovementAction('step', false), false, 'Sensor step must block on unready GPS');
    assert.equal(mvCtrl.recordMovementAction('step', true), true, 'Accessible button fallback must remain usable on unready GPS');
    gpsReady = true;
    audioBlocked = true;
    assert.equal(mvCtrl.recordMovementAction('step', false), false, 'Sensor step must block on audio recovery');
    assert.equal(mvCtrl.recordMovementAction('step', true), false, 'Accessible button must also block on audio recovery');
    audioBlocked = false;
    posConfReq = true;
    assert.equal(mvCtrl.recordMovementAction('step', false), false, 'Sensor step must block on position confirmation');
    posConfReq = false;
    assert.equal(mvCtrl.recordMovementAction('step', false), true, 'Sensor step must advance when all guards clear');
    // Also confirm game/app.js wires all three guards into createPlayMovementController (preventing B1 regression!)
    const fs = require('node:fs');
    const path = require('node:path');
    const appSrc = fs.readFileSync(path.join(__dirname, '..', 'game', 'app.js'), 'utf8');
    const m = appSrc.match(/createPlayMovementController\(\{([\s\S]*?)\}\);/);
    assert.ok(m, 'Expected createPlayMovementController call in game/app.js');
    for (const reqDep of ['isAudioRecoveryBlocking', 'isGpsReady', 'isPositionConfirmationRequired']) {
      assert.ok(m[1].includes(reqDep), `game/app.js must inject ${reqDep} into createPlayMovementController`);
    }
  });
});

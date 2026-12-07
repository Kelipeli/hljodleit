'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const AUDIO_PATH = path.resolve(__dirname, '..', 'engine', 'spatial-audio.js');
const SOUNDS_PATH = path.resolve(__dirname, '..', 'game', 'sounds.js');

function makeParam(initial = 0) {
  return {
    value: initial,
    setValueAtTime(v) { this.value = v; },
    setTargetAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v) { this.value = v; },
    exponentialRampToValueAtTime(v) {
      if (v <= 0) throw new RangeError('exponentialRampToValueAtTime requires positive value');
      this.value = v;
    }
  };
}

function makeMockAudioContext() {
  const listeners = new Map();
  const createdOscs = [];
  const createdSources = [];
  const ctx = {
    sampleRate: 44100,
    currentTime: 1.0,
    state: 'running',
    destination: { kind: 'destination' },
    resumedCount: 0,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    emit(type) {
      for (const fn of (listeners.get(type) || [])) fn();
    },
    resume() {
      this.resumedCount++;
      this.state = 'running';
      return Promise.resolve();
    },
    createGain() {
      return { gain: makeParam(1), connect(d) { return d; }, disconnect() {} };
    },
    createBiquadFilter() {
      return { type: 'lowpass', frequency: makeParam(18000), Q: makeParam(1), connect(d) { return d; }, disconnect() {} };
    },
    createDelay() {
      return { delayTime: makeParam(0), connect(d) { return d; }, disconnect() {} };
    },
    createChannelMerger() {
      return { connect(d) { return d; }, disconnect() {} };
    },
    createDynamicsCompressor() {
      return {
        threshold: makeParam(-24), knee: makeParam(30), ratio: makeParam(12),
        attack: makeParam(0.003), release: makeParam(0.25),
        connect(d) { return d; }, disconnect() {}
      };
    },
    createConvolver() {
      return { buffer: null, connect(d) { return d; }, disconnect() {} };
    },
    createBuffer(channels, length, sampleRate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { numberOfChannels: channels, length, sampleRate, getChannelData: (c) => data[c] };
    },
    createOscillator() {
      const osc = { type: 'sine', frequency: makeParam(440), started: false, stopped: false, connect(d) { return d; }, start() { this.started = true; }, stop() { this.stopped = true; } };
      createdOscs.push(osc);
      return osc;
    },
    createBufferSource() {
      const src = { buffer: null, started: false, stopped: false, connect(d) { return d; }, start() { this.started = true; }, stop() { this.stopped = true; } };
      createdSources.push(src);
      return src;
    },
    _oscs: createdOscs,
    _sources: createdSources
  };
  return ctx;
}

describe('Engine Unit Tests: engine/spatial-audio.js + game/sounds.js', () => {
  it('loads cleanly via CommonJS require() with zero globalThis pollution and zero game/DOM coupling in spatial-audio.js', () => {
    const beforeEng = globalThis.AudioGameEngine;
    const beforeSounds = globalThis.HljodleitSounds;
    const Audio = require(AUDIO_PATH);
    const Sounds = require(SOUNDS_PATH);
    assert.equal(globalThis.AudioGameEngine, beforeEng, 'spatial-audio.js must not pollute globalThis in Node');
    assert.equal(globalThis.HljodleitSounds, beforeSounds, 'game/sounds.js must not pollute globalThis in Node');

    for (const k of [
      'computeDistanceCues', 'HeadShadowPanner', 'createSoftReverb', 'computeBufferNormGain',
      'base64ToArrayBuffer', 'LruBufferCache', 'playSilentUnlockBuffer', 'assertPlaybackAudioSession',
      'createAudioGraph', 'buildSilentWavBytes', 'buildSilentWavDataUri', 'createNoiseBuffer', 'playTone', 'triggerHaptic'
    ]) {
      assert.ok(Audio[k], `Missing spatial-audio export: ${k}`);
    }
    assert.equal(typeof Sounds.createSoundPack, 'function');

    const src = fs.readFileSync(AUDIO_PATH, 'utf8');
    assert.ok(!/hljodleit|soundseekers|CREATURE_FACTS|Fairytale|devSim|\bstate\.|document\./i.test(src),
      'engine/spatial-audio.js must have zero Hljodleit melodies, globals, or DOM references');
  });

  it('computes indoor/outdoor distance curves, binaural HeadShadowPanner cues, and guards Infinity/NaN', () => {
    const { computeDistanceCues, HeadShadowPanner } = require(AUDIO_PATH);
    const nearIn = computeDistanceCues(1.0, 5, true);
    const farIn = computeDistanceCues(4.0, 5, true);
    assert.ok(nearIn.atten > farIn.atten * 2.5, 'Indoor curve must give strong near/far separation');
    assert.ok(farIn.wetRatio <= 0.32);

    const infGuard = computeDistanceCues(Infinity, Infinity, false);
    assert.ok(Number.isFinite(infGuard.atten) && Number.isFinite(infGuard.airHz) && Number.isFinite(infGuard.wetRatio));

    const ctx = makeMockAudioContext();
    const panner = new HeadShadowPanner(ctx, ctx.destination, ctx.createGain());
    // Sound to the right (+90 deg): right ear louder, left ear delayed & shadowed
    panner.update(3.0, 90, 15, true, false);
    assert.ok(panner.rightGain.gain.value > panner.leftGain.gain.value * 4);
    assert.ok(panner.leftDelay.delayTime.value > 0.0005 && panner.rightDelay.delayTime.value === 0);
    assert.ok(panner.leftShadow.frequency.value < 1000 && panner.rightShadow.frequency.value === 18000);
    panner.disconnect();
  });

  it('validates base64ToArrayBuffer without Node 8KB slab corruption, normalizes buffer gain, and bounds LruBufferCache', () => {
    const { base64ToArrayBuffer, computeBufferNormGain, LruBufferCache } = require(AUDIO_PATH);

    const rawBytes = Uint8Array.from([1, 2, 3, 4, 5]);
    const b64 = Buffer.from(rawBytes).toString('base64');
    const ab = base64ToArrayBuffer(b64);
    assert.equal(ab.byteLength, 5, 'Must slice exact byteLength, never return Node 8KB slab');
    assert.deepEqual(Array.from(new Uint8Array(ab)), [1, 2, 3, 4, 5]);
    assert.equal(base64ToArrayBuffer('!!!not-base64!!!').byteLength, 0, 'Invalid base64 must return empty ArrayBuffer');

    const quietBuf = { numberOfChannels: 1, getChannelData: () => Float32Array.from([0.05, -0.05, 0.05, -0.05]) };
    assert.ok(computeBufferNormGain(quietBuf) > 1.2);
    const zeroChBuf = { numberOfChannels: 0, getChannelData: () => { throw new Error('IndexSizeError'); } };
    assert.equal(computeBufferNormGain(zeroChBuf), 1.0);

    const cache = new LruBufferCache(3);
    const retVal = cache.set('is|a', { id: 1 });
    assert.deepEqual(retVal, { id: 1 }, 'LruBufferCache.set must return stored value');
    cache.set('en|b', { id: 2 });
    cache.set('is|c', { id: 3 });
    cache.get('is|a'); // promote is|a
    cache.set('is|d', { id: 4 }); // evicts en|b
    assert.equal(cache.size, 3);
    assert.equal(cache.has('en|b'), false);
    assert.equal(cache.has('is|a'), true);

    cache.set('da|x', { id: 5 });
    cache.pruneByPrefix('is|');
    assert.equal(cache.has('da|x'), false);
    assert.equal(cache.pruneByPrefix(null), 0, 'Non-string prefix must not wipe cache');
  });

  it('builds valid silent WAV bytes/data URI, auto-resumes AudioGraph, caches noise per (ctx, dur), and guards playTone', () => {
    const { buildSilentWavBytes, buildSilentWavDataUri, createAudioGraph, createNoiseBuffer, playTone, playSilentUnlockBuffer } = require(AUDIO_PATH);

    const wav = buildSilentWavBytes(0.1);
    const header = Buffer.from(wav.subarray(0, 4)).toString('ascii');
    const waveTag = Buffer.from(wav.subarray(8, 12)).toString('ascii');
    assert.equal(header, 'RIFF');
    assert.equal(waveTag, 'WAVE');
    const riffSize = wav[4] | (wav[5] << 8) | (wav[6] << 16) | (wav[7] << 24);
    const dataSize = wav[40] | (wav[41] << 8) | (wav[42] << 16) | (wav[43] << 24);
    assert.equal(riffSize, wav.length - 8, 'RIFF size must exactly match payload length');
    assert.equal(dataSize, wav.length - 44, 'data chunk size must exactly match PCM bytes');

    const dataUri = buildSilentWavDataUri(12, { preferDataUri: true });
    assert.ok(dataUri.startsWith('data:audio/wav;base64,'));

    assert.equal(createAudioGraph(null), null);
    let running = true;
    const graph = createAudioGraph(function MockCtor() { return makeMockAudioContext(); }, {
      volume: 0.75,
      shouldResume: () => running,
      navigatorObj: { audioSession: { type: 'ambient' } }
    });
    assert.equal(graph.masterGain.gain.value, 0.75);
    graph.ctx.state = 'interrupted';
    graph.ctx.emit('statechange');
    assert.equal(graph.ctx.resumedCount, 1, 'statechange must auto-resume interrupted AudioContext');

    // Noise buffer WeakMap caches per (ctx, duration)
    const n1 = createNoiseBuffer(graph.ctx, 1.2);
    const n2 = createNoiseBuffer(graph.ctx, 1.2);
    const n3 = createNoiseBuffer(graph.ctx, 2.0);
    assert.equal(n1, n2);
    assert.notEqual(n1, n3);
    assert.equal(createNoiseBuffer(null, 1.2), null);

    // playTone safely no-ops on vol <= 0 without throwing RangeError
    assert.doesNotThrow(() => playTone(graph.ctx, graph.sfxBus, 440, 1.0, 0.1, 0));
    assert.doesNotThrow(() => playTone(graph.ctx, graph.sfxBus, 440, 1.0, 0.002, 0.2));
    assert.doesNotThrow(() => playSilentUnlockBuffer(graph.ctx));
  });

  it('plays all Hljodleit swappable cues in game/sounds.js cleanly via AudioGameEngine.SpatialAudio', () => {
    const { createSoundPack } = require(SOUNDS_PATH);
    const ctx = makeMockAudioContext();
    const sfxBus = ctx.createGain();
    const voiceBus = ctx.createGain();
    const pannerIn = ctx.createGain();
    let haptics = 0;

    const pack = createSoundPack({
      getCtx: () => ctx,
      getSfxBus: () => sfxBus,
      getVoiceBus: () => voiceBus,
      isStepSoundsEnabled: () => true,
      haptic: () => { haptics++; },
      rng: () => 0.2 // deterministic shimmer branch (< 0.45)
    });

    pack.playAlignmentChime();
    pack.playCelebrationFanfare();
    pack.playLevelUpFanfare();
    pack.playRespawnChime(pannerIn);
    pack.playTimerTick(true);
    pack.playFootstepSound();
    pack.playCompassTick();
    pack.playBoundaryRustle();
    pack.playHomeBrookPulse(pannerIn, 0.5);
    pack.playScurrySound(ctx, pannerIn);
    pack.playCallHomeBeacon(pannerIn, 0.8);
    pack.playFairytalePortalBeacon(pannerIn, 0.8);
    pack.playFairytalePortalOpenFanfare();
    pack.playHeadsetAck('confirm');
    pack.playHeadsetAck('beacon');
    pack.playHeadsetAck('step');
    pack.playFallbackCreatureNote(pannerIn, 0.05);
    pack.playTestSweepTone(pannerIn, 523.25);
    pack.playRoomCornerChime();
    pack.playRoomFinishChord();
    pack.playLinearAutoTurnPing();
    pack.playMovementStepNote(3);
    pack.playMovementMismatchTone();
    pack.playJumpNearChime();
    pack.playBeckonChime();
    pack.playLinearEndChime();
    pack.playLinearTurnAheadChime(true);
    pack.playLinearTurnAheadChime(false);
    pack.playHomeCheckInChime();
    pack.playZoneLoopClosePing();
    pack.playIndoorJumpFallbackChime();

    assert.equal(haptics, 1);
    assert.ok(ctx._oscs.length >= 50, `Expected >=50 synth notes triggered across all cues, got ${ctx._oscs.length}`);
    assert.ok(ctx._sources.length >= 4, `Expected >=4 noise buffer cues (footstep, boundary, brook, scurry), got ${ctx._sources.length}`);
  });
});

// =========================================================================
// AudioGameEngine.SpatialAudio
// Reusable 3D Binaural Spatializer, Reverb, Loudness Normalizer, iOS Unlock,
// Silent WAV MediaSession Anchor, Bounded LRU Buffer Cache & Synth Primitives
// Zero external dependencies, zero game melodies, zero DOM coupling.
// =========================================================================
(function (root) {
  'use strict';

  function computeDistanceCues(distMeters, playRadiusM, isIndoor = false) {
    const safeDist = (typeof distMeters === 'number' && Number.isFinite(distMeters)) ? Math.max(0, distMeters) : 0;
    const safeRadius = (typeof playRadiusM === 'number' && Number.isFinite(playRadiusM) && playRadiusM > 0) ? playRadiusM : 30;
    const targetSpan = Math.max(12, safeRadius);
    const refDist = isIndoor ? 0.85 : Math.min(3.5, Math.max(1.8, targetSpan * 0.08));
    const d = Math.max(refDist, safeDist);
    const atten = isIndoor
      ? Math.min(1.0, Math.max(0.055, refDist / d))
      : Math.min(1.0, Math.max(0.032, Math.pow(refDist / d, 1.18)));

    const airM = Math.max(0, safeDist - refDist);
    const airDecay = isIndoor ? 4.5 : Math.max(12.0, targetSpan * 0.55);
    const wetDecay = isIndoor ? 5.5 : Math.max(16.0, targetSpan * 0.75);
    const airHz = 1800 + (18000 - 1800) * Math.exp(-airM / airDecay);

    const wetRatio = isIndoor
      ? Math.min(0.32, 0.02 + 0.30 * (1 - Math.exp(-airM / wetDecay)))
      : Math.min(0.75, 0.03 + 0.72 * (1 - Math.exp(-airM / wetDecay)));
    return { atten, airHz, wetRatio };
  }

  class HeadShadowPanner {
    constructor(ctx, destination, wetDestination = null) {
      this.ctx = ctx;
      this.initialized = false;
      this.input = ctx.createGain();
      this.distGain = ctx.createGain();
      this.pinnaLPF = ctx.createBiquadFilter();
      this.pinnaLPF.type = 'lowpass';
      this.pinnaLPF.frequency.value = 18000;

      this.wetSend = wetDestination ? ctx.createGain() : null;
      if (this.wetSend) {
        this.wetSend.gain.value = 0.03;
      }

      this.leftDelay = ctx.createDelay(0.02);
      this.leftShadow = ctx.createBiquadFilter();
      this.leftShadow.type = 'lowpass';
      this.leftShadow.frequency.value = 18000;
      this.leftGain = ctx.createGain();

      this.rightDelay = ctx.createDelay(0.02);
      this.rightShadow = ctx.createBiquadFilter();
      this.rightShadow.type = 'lowpass';
      this.rightShadow.frequency.value = 18000;
      this.rightGain = ctx.createGain();

      this.merger = ctx.createChannelMerger(2);

      this.input.connect(this.distGain).connect(this.pinnaLPF);
      this.pinnaLPF.connect(this.leftDelay).connect(this.leftShadow).connect(this.leftGain);
      this.pinnaLPF.connect(this.rightDelay).connect(this.rightShadow).connect(this.rightGain);
      this.leftGain.connect(this.merger, 0, 0);
      this.rightGain.connect(this.merger, 0, 1);
      this.merger.connect(destination);
      // Tap wet reverb POST-MERGER so room reflections preserve stereo L/R panning
      if (this.wetSend) {
        this.merger.connect(this.wetSend).connect(wetDestination);
      }
    }

    update(distMeters, relDeg, playRadiusM, useHeadShadow = true, isIndoor = false) {
      const safeRelDeg = (typeof relDeg === 'number' && Number.isFinite(relDeg)) ? relDeg : 0;
      const hsFlag = Boolean(useHeadShadow);
      const indoorFlag = Boolean(isIndoor);
      if (
        this.initialized &&
        Math.abs(distMeters - this._lastDist) < 1e-3 &&
        Math.abs(safeRelDeg - this._lastRel) < 0.05 &&
        playRadiusM === this._lastPlayR &&
        hsFlag === this._lastHS &&
        indoorFlag === this._lastIn
      ) {
        return;
      }
      this._lastDist = distMeters;
      this._lastRel = safeRelDeg;
      this._lastPlayR = playRadiusM;
      this._lastHS = hsFlag;
      this._lastIn = indoorFlag;

      const now = Number.isFinite(this.ctx.currentTime) ? this.ctx.currentTime : 0;
      const setParam = (param, val, tc) => {
        if (!Number.isFinite(val)) return;
        if (!this.initialized) param.setValueAtTime(val, now);
        else param.setTargetAtTime(val, now, tc);
      };

      const relRad = (safeRelDeg * Math.PI) / 180;
      const sinA = Math.sin(relRad);
      const cosA = Math.cos(relRad);

      const { atten, airHz, wetRatio } = computeDistanceCues(distMeters, playRadiusM, indoorFlag);
      setParam(this.distGain.gain, atten, 0.04);
      if (this.wetSend) {
        setParam(this.wetSend.gain, wetRatio, 0.05);
      }

      if (!useHeadShadow) {
        const backFactorSimple = Math.max(0, -cosA);
        const rearSimpleHz = airHz * Math.pow(4200 / 18000, backFactorSimple);
        setParam(this.leftGain.gain, Math.max(0.12, 0.5 - 0.5 * sinA), 0.04);
        setParam(this.rightGain.gain, Math.max(0.12, 0.5 + 0.5 * sinA), 0.04);
        setParam(this.leftDelay.delayTime, 0, 0.02);
        setParam(this.rightDelay.delayTime, 0, 0.02);
        setParam(this.leftShadow.frequency, 18000, 0.04);
        setParam(this.rightShadow.frequency, 18000, 0.04);
        setParam(this.pinnaLPF.frequency, Math.max(1400, rearSimpleHz), 0.04);
        this.initialized = true;
        return;
      }

      const backFactor = Math.max(0, -cosA);
      const pinnaHz = airHz * Math.pow(3200 / 18000, backFactor);
      setParam(this.pinnaLPF.frequency, Math.max(1100, pinnaHz), 0.04);

      const absSin = Math.abs(sinA);
      const itdSec = 0.00068 * absSin;
      setParam(this.leftDelay.delayTime, sinA > 0 ? itdSec : 0, 0.015);
      setParam(this.rightDelay.delayTime, sinA < 0 ? itdSec : 0, 0.015);

      const shadowHz = 18000 * Math.pow(800 / 18000, absSin);
      setParam(this.leftShadow.frequency, sinA > 0 ? shadowHz : 18000, 0.03);
      setParam(this.rightShadow.frequency, sinA < 0 ? shadowHz : 18000, 0.03);

      const nearG = 1.0 + 0.1 * absSin;
      const farG = Math.pow(0.16, absSin);
      setParam(this.leftGain.gain, sinA > 0 ? farG : nearG, 0.03);
      setParam(this.rightGain.gain, sinA < 0 ? farG : nearG, 0.03);
      this.initialized = true;
    }

    disconnect() {
      try { this.input.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      if (this.wetSend) {
        try { this.wetSend.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      }
      try { this.merger.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    }

    dispose() {
      this.disconnect();
    }
  }

  function createSoftReverb(ctx, opts) {
    if (!ctx || typeof ctx.createConvolver !== 'function' || typeof ctx.createBuffer !== 'function') return null;
    const cfg = (opts && typeof opts === 'object') ? opts : {};
    const durSec = (typeof cfg.durationSec === 'number' && Number.isFinite(cfg.durationSec) && cfg.durationSec > 0)
      ? Math.min(6, cfg.durationSec)
      : 0.85;
    const decayPow = (typeof cfg.decayPow === 'number' && Number.isFinite(cfg.decayPow) && cfg.decayPow > 0)
      ? cfg.decayPow
      : 2.8;
    const gain = (typeof cfg.gain === 'number' && Number.isFinite(cfg.gain) && cfg.gain >= 0)
      ? cfg.gain
      : 0.25;
    const sr = (typeof ctx.sampleRate === 'number' && Number.isFinite(ctx.sampleRate) && ctx.sampleRate > 0)
      ? ctx.sampleRate
      : 44100;
    const convolver = ctx.createConvolver();
    const len = Math.max(1, Math.floor(sr * durSec));
    const buf = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decayPow) * gain;
      }
    }
    convolver.buffer = buf;
    return convolver;
  }

  function computeBufferNormGain(audioBuffer) {
    if (!audioBuffer || typeof audioBuffer.getChannelData !== 'function') return 1.0;
    if (typeof audioBuffer.numberOfChannels === 'number' && audioBuffer.numberOfChannels <= 0) return 1.0;
    let data;
    try {
      data = audioBuffer.getChannelData(0);
    } catch (_) {
      return 1.0;
    }
    if (!data || !data.length) return 1.0;
    let peak = 0;
    let sumSq = 0;
    let activeCnt = 0;
    for (let i = 0; i < data.length; i++) {
      const raw = data[i];
      if (!Number.isFinite(raw)) continue;
      const s = Math.abs(raw);
      if (s > peak) peak = s;
      if (s > 0.01) {
        sumSq += s * s;
        activeCnt++;
      }
    }
    if (activeCnt === 0) return 1.0;
    const actRms = Math.sqrt(sumSq / activeCnt);
    if (!Number.isFinite(actRms) || actRms <= 1e-5) return 1.0;
    let gain = Math.min(1.6, Math.max(0.5, 0.15 / actRms));
    if (peak > 0 && gain * peak > 0.95) gain = 0.95 / peak;
    return Number.isFinite(gain) ? gain : 1.0;
  }

  function base64ToArrayBuffer(b64, onError) {
    if (typeof b64 !== 'string') return new ArrayBuffer(0);
    const cleaned = b64.replace(/\s+/g, '');
    if (!cleaned || cleaned.length % 4 === 1 || !/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned)) {
      return new ArrayBuffer(0);
    }
    try {
      if (typeof Buffer !== 'undefined') {
        const buf = Buffer.from(cleaned, 'base64');
        return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      }
      if (typeof atob === 'function') {
        const bin = atob(cleaned);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return bytes.buffer;
      }
    } catch (err) {
      if (typeof onError === 'function') {
        try { onError(err); } catch (_) { void _; /* isolation guard around caller-supplied onError */ }
      }
    }
    return new ArrayBuffer(0);
  }

  function estimateAudioBufferBytes(buf) {
    if (!buf || typeof buf !== 'object') return 0;
    const ch = (typeof buf.numberOfChannels === 'number' && Number.isFinite(buf.numberOfChannels) && buf.numberOfChannels > 0)
      ? Math.floor(buf.numberOfChannels)
      : 1;
    const len = (typeof buf.length === 'number' && Number.isFinite(buf.length) && buf.length > 0)
      ? Math.floor(buf.length)
      : 0;
    return ch * len * 4;
  }

  class LruBufferCache {
    constructor(maxEntries = 40, maxBytes = 14 * 1024 * 1024) {
      this.maxEntries = (typeof maxEntries === 'number' && Number.isFinite(maxEntries) && maxEntries >= 1)
        ? Math.floor(maxEntries)
        : 40;
      this.maxBytes = (typeof maxBytes === 'number' && Number.isFinite(maxBytes) && maxBytes >= 1024)
        ? Math.floor(maxBytes)
        : 14 * 1024 * 1024;
      this._map = new Map();
      this._sizes = new Map();
      this._totalBytes = 0;
      this._protectedKeys = new Set();
    }

    get size() {
      return this._map.size;
    }

    get totalBytes() {
      return this._totalBytes;
    }

    protect(key) {
      if (key !== undefined && key !== null) this._protectedKeys.add(key);
    }

    unprotect(key) {
      this._protectedKeys.delete(key);
    }

    has(key) {
      return this._map.has(key);
    }

    keys() {
      return Array.from(this._map.keys());
    }

    get(key) {
      if (!this._map.has(key)) return null;
      const val = this._map.get(key);
      this._map.delete(key);
      this._map.set(key, val);
      return val;
    }

    _evictIfNeeded(justAddedKey) {
      while (this._map.size > this.maxEntries || this._totalBytes > this.maxBytes) {
        let victim = undefined;
        for (const k of this._map.keys()) {
          if (k === justAddedKey || this._protectedKeys.has(k)) continue;
          victim = k;
          break;
        }
        if (victim === undefined) break;
        this.delete(victim);
      }
    }

    set(key, value) {
      if (!value) return null;
      if (this._map.has(key)) this.delete(key);
      const bytes = estimateAudioBufferBytes(value);
      this._map.set(key, value);
      this._sizes.set(key, bytes);
      this._totalBytes += bytes;
      this._evictIfNeeded(key);
      return value;
    }

    delete(key) {
      if (!this._map.has(key)) return false;
      const bytes = this._sizes.get(key) || 0;
      this._totalBytes = Math.max(0, this._totalBytes - bytes);
      this._sizes.delete(key);
      return this._map.delete(key);
    }

    clear() {
      this._map.clear();
      this._sizes.clear();
      this._totalBytes = 0;
      this._protectedKeys.clear();
    }

    pruneByPrefix(keepPrefix) {
      if (typeof keepPrefix !== 'string' || !keepPrefix) return 0;
      let removed = 0;
      for (const k of Array.from(this._map.keys())) {
        if (typeof k === 'string' && !k.startsWith(keepPrefix) && !this._protectedKeys.has(k)) {
          this.delete(k);
          removed++;
        }
      }
      return removed;
    }
  }

  function playSilentUnlockBuffer(ctx) {
    if (!ctx || typeof ctx.createBuffer !== 'function' || typeof ctx.createBufferSource !== 'function') return;
    try {
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    } catch (_) { void _; /* expected optional API / best-effort teardown */ }
  }

  function assertPlaybackAudioSession(navObj) {
    const nav = navObj !== undefined ? navObj : (typeof navigator !== 'undefined' ? navigator : null);
    if (nav && nav.audioSession) {
      try { nav.audioSession.type = 'playback'; } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    }
  }

  function createAudioGraph(AudioContextClass, opts) {
    const cfg = (opts && typeof opts === 'object') ? opts : {};
    assertPlaybackAudioSession(cfg.navigatorObj);
    if (typeof AudioContextClass !== 'function') return null;
    const ctx = new AudioContextClass();

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -2;
    compressor.knee.value = 3;
    compressor.ratio.value = 12;
    compressor.attack.value = 0.002;
    compressor.release.value = 0.12;

    const masterGain = ctx.createGain();
    const vol = (typeof cfg.volume === 'number' && Number.isFinite(cfg.volume)) ? Math.max(0, cfg.volume) : 1.0;
    masterGain.gain.value = vol;

    const sfxBus = ctx.createGain();
    const reverbBus = ctx.createGain();
    const voiceBus = ctx.createGain();

    const reverbNode = createSoftReverb(ctx);
    const wetGain = ctx.createGain();
    const wetVal = (typeof cfg.wetGainValue === 'number' && Number.isFinite(cfg.wetGainValue)) ? Math.max(0, cfg.wetGainValue) : 0.55;
    wetGain.gain.value = wetVal;

    sfxBus.connect(compressor);
    if (reverbNode) {
      reverbBus.connect(reverbNode).connect(wetGain).connect(compressor);
    } else {
      reverbBus.connect(wetGain).connect(compressor);
    }
    voiceBus.connect(compressor);
    compressor.connect(masterGain).connect(ctx.destination);

    if (typeof ctx.addEventListener === 'function' && typeof cfg.shouldResume === 'function') {
      ctx.addEventListener('statechange', () => {
        const hiddenNow = typeof cfg.isHidden === 'function' ? Boolean(cfg.isHidden()) : false;
        if (!hiddenNow && cfg.shouldResume() && ctx.state !== 'running') {
          try {
            const p = ctx.resume();
            if (p && typeof p.catch === 'function') {
              p.catch(() => { if (typeof cfg.onResumeFailed === 'function') cfg.onResumeFailed(); });
            }
          } catch (_) {
            if (typeof cfg.onResumeFailed === 'function') cfg.onResumeFailed();
          }
        }
      });
    }

    return { ctx, compressor, masterGain, sfxBus, reverbBus, voiceBus, reverbNode, wetGain };
  }

  function buildSilentWavBytes(durationSec = 12) {
    const rawDur = (typeof durationSec === 'number' && Number.isFinite(durationSec)) ? durationSec : 12;
    const dur = Math.max(0.1, Math.min(60, rawDur));
    const sampleRate = 44100;
    const numSamples = Math.max(1, Math.floor(sampleRate * dur));
    const dataBytes = numSamples * 2;
    const buf = new Uint8Array(44 + dataBytes);
    const wStr = (off, s) => { for (let i = 0; i < s.length; i++) buf[off + i] = s.charCodeAt(i); };
    const w32 = (off, v) => {
      buf[off] = v & 0xff; buf[off + 1] = (v >> 8) & 0xff;
      buf[off + 2] = (v >> 16) & 0xff; buf[off + 3] = (v >> 24) & 0xff;
    };
    const w16 = (off, v) => { buf[off] = v & 0xff; buf[off + 1] = (v >> 8) & 0xff; };
    wStr(0, 'RIFF');
    w32(4, 36 + dataBytes);
    wStr(8, 'WAVE');
    wStr(12, 'fmt ');
    w32(16, 16);
    w16(20, 1);
    w16(22, 1);
    w32(24, sampleRate);
    w32(28, sampleRate * 2);
    w16(32, 2);
    w16(34, 16);
    wStr(36, 'data');
    w32(40, dataBytes);
    for (let i = 0; i < numSamples; i++) {
      const v = (i % 6 === 1) ? 2 : (i % 6 === 4 ? -2 : 0);
      buf[44 + i * 2] = v & 0xff;
      buf[44 + i * 2 + 1] = (v >> 8) & 0xff;
    }
    return buf;
  }

  const silentWavCache = new Map();
  function buildSilentWavDataUri(durationSec = 12, opts) {
    const cfg = (opts && typeof opts === 'object') ? opts : {};
    const rawDur = (typeof durationSec === 'number' && Number.isFinite(durationSec)) ? durationSec : 12;
    const dur = Math.max(1, Math.min(60, Math.round(rawDur)));
    const preferDataUri = Boolean(cfg.preferDataUri);
    const cacheKey = `${dur}:${preferDataUri ? 'data' : 'auto'}`;
    if (silentWavCache.has(cacheKey)) return silentWavCache.get(cacheKey);

    if (!preferDataUri && typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        const buf = buildSilentWavBytes(dur);
        const uri = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
        silentWavCache.set(cacheKey, uri);
        return uri;
      } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    }

    // Compact valid WAV (~0.1s) with accurate RIFF/data headers for environments without Blob URLs
    const compact = buildSilentWavBytes(Math.min(dur, 0.1));
    let b64 = '';
    if (typeof Buffer !== 'undefined') {
      b64 = Buffer.from(compact.buffer, compact.byteOffset, compact.byteLength).toString('base64');
    } else if (typeof btoa === 'function') {
      let bin = '';
      const step = 8192;
      for (let i = 0; i < compact.length; i += step) {
        bin += String.fromCharCode.apply(null, compact.subarray(i, Math.min(compact.length, i + step)));
      }
      b64 = btoa(bin);
    }
    if (!b64) return '';
    const uri = 'data:audio/wav;base64,' + b64;
    silentWavCache.set(cacheKey, uri);
    return uri;
  }

  const noiseBufferCache = new WeakMap();
  function createNoiseBuffer(ctx, durationSec = 1.2) {
    if (!ctx || typeof ctx !== 'object' || typeof ctx.createBuffer !== 'function') return null;
    const dur = (typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0)
      ? Math.min(10, durationSec)
      : 1.2;
    const durKey = Math.round(dur * 1000);
    let perCtx = noiseBufferCache.get(ctx);
    if (!perCtx) {
      perCtx = new Map();
      noiseBufferCache.set(ctx, perCtx);
    }
    if (perCtx.has(durKey)) return perCtx.get(durKey);
    const sr = (typeof ctx.sampleRate === 'number' && Number.isFinite(ctx.sampleRate) && ctx.sampleRate > 0)
      ? ctx.sampleRate
      : 44100;
    const len = Math.max(1, Math.floor(sr * dur));
    const buf = ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    perCtx.set(durKey, buf);
    return buf;
  }

  function playTone(ctx, dest, freq, startTime, dur, vol, type = 'sine') {
    if (!ctx || !dest || typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') return;
    if (!Number.isFinite(freq) || freq <= 0 || !Number.isFinite(startTime) || !Number.isFinite(dur) || dur <= 0 || !Number.isFinite(vol) || vol <= 0) {
      return;
    }
    const safeVol = Math.max(0.0002, vol);
    const safeDur = Math.max(0.015, dur);
    const attackEnd = startTime + Math.min(0.007, safeDur * 0.45);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, startTime);
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(safeVol, attackEnd);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + safeDur);
    osc.connect(g).connect(dest);
    osc.start(startTime);
    osc.stop(startTime + safeDur + 0.02);
  }

  function triggerHaptic(pattern, navObj) {
    const nav = navObj !== undefined ? navObj : (typeof navigator !== 'undefined' ? navigator : null);
    if (nav && typeof nav.vibrate === 'function') {
      try { nav.vibrate(pattern); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    }
  }

  const api = {
    computeDistanceCues,
    HeadShadowPanner,
    createSoftReverb,
    computeBufferNormGain,
    estimateAudioBufferBytes,
    base64ToArrayBuffer,
    LruBufferCache,
    playSilentUnlockBuffer,
    assertPlaybackAudioSession,
    createAudioGraph,
    buildSilentWavBytes,
    buildSilentWavDataUri,
    createNoiseBuffer,
    playTone,
    triggerHaptic
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.AudioGameEngine = root.AudioGameEngine || {};
    root.AudioGameEngine.SpatialAudio = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));

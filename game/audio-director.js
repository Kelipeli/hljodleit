/**
 * @module game/audio-director
 * Core Web Audio lifecycle, safe resume, continuous speech ducking, 3D audio test,
 * speakSystem() TTS/Piper routing, MediaSession anchor/handlers, and screen WakeLock.
 *
 * Extracted in Assignment 8D Wave 3 (ADR-001 flat two-tier UMD layout).
 */
(function (root) {
  'use strict';

  const MEDIA_ANCHOR_DURATION_SEC = 12;

  function hasMediaSessionApi() {
    return typeof navigator !== 'undefined' && navigator.mediaSession && typeof navigator.mediaSession.setActionHandler === 'function';
  }

  function hasNativeSpeechVoice(locale) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !window.speechSynthesis.getVoices) return false;
    const prefix = (locale || '').split('-')[0].toLowerCase();
    const voices = window.speechSynthesis.getVoices() || [];
    return voices.some((v) => v.lang && v.lang.toLowerCase().startsWith(prefix));
  }

  class AudioDirectorController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createAudioDirectorController: deps object is required');
      }
      this.deps = deps;
      this.audioResumePromise = null;
      this.audioResumeSeq = 0;
      this.lastAudioResumeAttemptAt = 0;
      this.audioResumeRejectedUntilGesture = false;
      this.audioResumeRejectCount = 0;
      this.lastDuckAudioCtx = null;
      this.lastDuckTargetGain = NaN;
      this.lastDuckGpsMuted = null;
      this.testAudioTimers = [];
      this.activeTestPanner = null;
      this.mediaAnchorRetryTimer = null;
      this.wakeLockRequestPromise = null;
      this.activeWakeLock = null;
      this.wakeLockReleaseHandler = null;
      this.lastSpeakDiag = {
        path: 'none',
        reason: 'none',
        keys: [],
        missingKey: null,
        lang: null,
        atMs: 0,
        error: null
      };
    }

    getLastSpeakDiag() {
      const s = this.lastSpeakDiag || {};
      return {
        path: s.path || 'none',
        reason: s.reason || 'none',
        keys: Array.isArray(s.keys) ? s.keys.slice(0, 8) : [],
        missingKey: s.missingKey || null,
        lang: s.lang || null,
        atMs: Number.isFinite(s.atMs) ? s.atMs : 0,
        error: s.error || null
      };
    }

    _recordSpeakDiag(path, reason, lang, keys, missingKey = null, error = null) {
      const d = this.deps;
      const atMs = (d && typeof d.nowPerf === 'function') ? Math.round(d.nowPerf()) : Date.now();
      this.lastSpeakDiag = {
        path,
        reason,
        keys: Array.isArray(keys) ? keys.slice(0, 8).map((k) => String(k).slice(0, 40)) : [],
        missingKey: missingKey ? String(missingKey).slice(0, 48) : null,
        lang: lang ? String(lang).slice(0, 8) : null,
        atMs: Number.isFinite(atMs) ? atMs : 0,
        error: error ? String(error).slice(0, 60) : null
      };
    }

    reportAudioDiag(event) {
      if (this.deps && typeof this.deps.recordDiag === 'function') {
        try { this.deps.recordDiag('audio', event); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      }
    }

    getAudioResumePromise() { return this.audioResumePromise; }
    clearAudioResumePromise() { this.audioResumePromise = null; }
    clearLastAudioResumeAttemptAt() { this.lastAudioResumeAttemptAt = 0; }
    isResumeRejected() { return Boolean(this.audioResumeRejectedUntilGesture || this.audioResumeRejectCount > 0); }
    isResumeRejectedUntilGesture() { return Boolean(this.audioResumeRejectedUntilGesture); }

    playSilentUnlockBuffer() {
      this.deps.SpatialAudio.playSilentUnlockBuffer(this.deps.getAudioCtx());
    }

    initAudio(opts) {
      const d = this.deps;
      const skipResume = Boolean(opts && opts.skipResume);
      d.assertPlaybackAudioSession();
      if (!d.getAudioCtx()) {
        const AudioContextClass = (typeof window !== 'undefined') ? (window.AudioContext || window.webkitAudioContext) : null;
        const graph = d.createAudioGraph(AudioContextClass, {
          volume: parseFloat(d.volSlider.value),
          wetGainValue: 0.55,
          shouldResume: () => d.state.running,
          isHidden: () => (typeof document !== 'undefined' && Boolean(document.hidden)),
          onResumeFailed: () => {
            if (d.state.running && !d.isBrowsingMenus()) d.showAudioRecoveryBanner();
          }
        });
        if (!graph) return;
        d.setAudioGraph(graph);
        d.loadEmbeddedSfx();
      }
      const audioCtx = d.getAudioCtx();
      if (!skipResume && audioCtx && audioCtx.state !== 'running') {
        this.safeResumeAudioContext(false);
      }
      this.playSilentUnlockBuffer();
    }

    safeResumeAudioContext(fromGesture = false) {
      const d = this.deps;
      const audioCtx = d.getAudioCtx();
      if (!audioCtx || audioCtx.state === 'running') return null;
      if (fromGesture) this.audioResumeRejectedUntilGesture = false;
      else if (this.audioResumeRejectedUntilGesture) return null;
      if (this.audioResumePromise) return this.audioResumePromise;
      const mySeq = ++this.audioResumeSeq;
      try {
        const p = Promise.resolve(audioCtx.resume()).then(() => {
          if (mySeq !== this.audioResumeSeq) return;
          this.audioResumeRejectedUntilGesture = false;
          this.audioResumeRejectCount = 0;
          this.lastAudioResumeAttemptAt = 0;
        }).catch(() => {
          const curCtx = d.getAudioCtx();
          if (mySeq !== this.audioResumeSeq || !curCtx || curCtx.state === 'running') return;
          this.audioResumeRejectCount++;
          if (!fromGesture) this.audioResumeRejectedUntilGesture = true;
          d.recordDiag('audio', 'resume_rejected');
        }).finally(() => {
          if (this.audioResumePromise === p) this.audioResumePromise = null;
        });
        if (audioCtx.state !== 'running') this.audioResumePromise = p;
        return p;
      } catch (_) {
        const curCtx = d.getAudioCtx();
        if (mySeq === this.audioResumeSeq && curCtx && curCtx.state !== 'running') {
          this.audioResumeRejectCount++;
          if (!fromGesture) this.audioResumeRejectedUntilGesture = true;
          d.recordDiag('audio', 'resume_rejected');
        }
        return null;
      }
    }

    async waitWithTimeout(promise) {
      let timerId = null;
      let timedOut = false;
      try {
        await Promise.race([
          promise,
          new Promise((resolve) => { timerId = setTimeout(() => { timedOut = true; resolve(); }, 250); })
        ]);
      } catch (err) {
        this.reportAudioDiag('resume_wait_failed: ' + (err && err.name ? err.name : 'error'));
      } finally {
        if (timerId) clearTimeout(timerId);
        if (timedOut && this.audioResumePromise === promise) this.audioResumePromise = null;
      }
    }

    async ensureAudioRunning(fromGesture = false) {
      const d = this.deps;
      this.initAudio({ skipResume: true });
      const audioCtx = d.getAudioCtx();
      if (!audioCtx || audioCtx.state === 'running') return;
      if (fromGesture) this.audioResumeRejectedUntilGesture = false;
      else if (this.audioResumeRejectedUntilGesture) return;
      const now = d.nowPerf();
      if (this.audioResumePromise) {
        await this.waitWithTimeout(this.audioResumePromise);
        return;
      }
      if (!fromGesture && now - this.lastAudioResumeAttemptAt < 250) return;
      this.lastAudioResumeAttemptAt = now;
      const mySeq = ++this.audioResumeSeq;
      const rawResume = Promise.resolve(audioCtx.resume()).then(() => {
        if (mySeq !== this.audioResumeSeq) return;
        this.audioResumeRejectedUntilGesture = false;
        this.audioResumeRejectCount = 0;
        this.lastAudioResumeAttemptAt = 0;
      }).catch(() => {
        const curCtx = d.getAudioCtx();
        if (mySeq !== this.audioResumeSeq || !curCtx || curCtx.state === 'running') return;
        this.audioResumeRejectCount++;
        if (!fromGesture) this.audioResumeRejectedUntilGesture = true;
        d.recordDiag('audio', 'resume_rejected');
      });
      const tracked = rawResume.finally(() => {
        if (this.audioResumePromise === tracked) this.audioResumePromise = null;
      });
      if (audioCtx.state === 'running') {
        this.lastAudioResumeAttemptAt = 0;
        return;
      }
      this.audioResumePromise = tracked;
      await this.waitWithTimeout(tracked);
    }

    isVoiceSpeaking() { return this.deps.voice.isSpeaking(); }

    applyBusGain(bus, targetGain, gpsMuted, nowT, tau) {
      if (!bus || !bus.gain) return;
      try {
        if (gpsMuted && typeof bus.gain.cancelScheduledValues === 'function') {
          bus.gain.cancelScheduledValues(nowT);
        }
        if (typeof bus.gain.setTargetAtTime === 'function') bus.gain.setTargetAtTime(targetGain, nowT, tau);
        else bus.gain.value = targetGain;
        if (gpsMuted) bus.gain.value = 0;
      } catch (_) {
        try {
          bus.gain.value = targetGain;
        } catch (err) {
          this.reportAudioDiag('bus_gain_failed: ' + (err && err.name ? err.name : 'error'));
        }
      }
    }

    updateContinuousSpeechDucking() {
      const d = this.deps;
      const audioCtx = d.getAudioCtx();
      const sfxBus = d.getSfxBus();
      if (!audioCtx || !sfxBus) return;
      const gpsMuted = Boolean(d.state.mode === 'gps' && d.state.running && !d.isGpsReady());
      const targetGain = gpsMuted ? 0 : (this.isVoiceSpeaking() ? 0.28 : 1.0);
      if (this.lastDuckAudioCtx === audioCtx && this.lastDuckTargetGain === targetGain && this.lastDuckGpsMuted === gpsMuted) return;
      this.lastDuckAudioCtx = audioCtx;
      this.lastDuckTargetGain = targetGain;
      this.lastDuckGpsMuted = gpsMuted;
      const nowT = Number.isFinite(audioCtx.currentTime) ? audioCtx.currentTime : 0;
      const tau = gpsMuted ? 0.025 : 0.04;
      this.applyBusGain(sfxBus, targetGain, gpsMuted, nowT, tau);
      this.applyBusGain(d.getReverbBus(), targetGain, gpsMuted, nowT, tau);
    }

    clearTestAudioTimers() {
      while (this.testAudioTimers.length) this.deps.clearSchedTimeout(this.testAudioTimers.pop());
      if (this.activeTestPanner) {
        try { this.activeTestPanner.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
        this.activeTestPanner = null;
      }
    }

    stopActiveVoiceNodesOnly(opts) { this.deps.voice.stopActiveNodesOnly(opts); }
    stopAllVoice() { this.deps.voice.stopAll(); }
    hasNativeSpeechVoice(locale) { return hasNativeSpeechVoice(locale); }

    playSysClipQueue(sysKeys, onEnded = null, queueOpts = null) {
      const opts = (queueOpts && typeof queueOpts === 'object')
        ? Object.assign({ onEnded, category: 'sys' }, queueOpts)
        : { onEnded, category: 'sys' };
      return this.deps.voice.playClipQueue(sysKeys, opts);
    }

    playPiperClip(creatureId, lineKey, fallbackText, onEnded = null, interrupt = true) {
      const d = this.deps;
      if (fallbackText) d.addLog(fallbackText);
      let fallbackOwnsEnd = false;
      let endFired = false;
      const fireEndOnce = () => {
        if (endFired) return;
        endFired = true;
        if (typeof onEnded === 'function') onEnded();
      };
      return d.voice.playClip(creatureId, lineKey, {
        onEnded: () => { if (!fallbackOwnsEnd) fireEndOnce(); },
        interrupt,
        onFallback: (shouldInt) => {
          if (fallbackText) {
            fallbackOwnsEnd = true;
            this.speakSystem(fallbackText, shouldInt, null, true, fireEndOnce);
          }
        }
      });
    }

    async testAudio3D() {
      const d = this.deps;
      this.clearTestAudioTimers();
      await this.ensureAudioRunning();
      d.announceSR(d.t().msgAudioTest);
      d.addLog(d.t().msgAudioTest);
      const audioCtx = d.getAudioCtx();
      const sfxBus = d.getSfxBus();
      const reverbBus = d.getReverbBus();
      if (audioCtx && sfxBus && reverbBus) {
        const testPanner = new d.HeadShadowPanner(audioCtx, sfxBus, reverbBus);
        this.activeTestPanner = testPanner;
        const steps = [
          { deg: -90, dist: 3.0, delay: 0 },
          { deg: 0, dist: 3.0, delay: 340 },
          { deg: 90, dist: 3.0, delay: 680 },
          { deg: 180, dist: 3.0, delay: 1020 },
          { deg: 0, dist: 1.4, delay: 1360 },
          { deg: 0, dist: 9.0, delay: 1700 }
        ];
        steps.forEach(({ deg, dist, delay }) => {
          this.testAudioTimers.push(d.schedTimeout(() => {
            if (!d.getAudioCtx() || this.activeTestPanner !== testPanner) return;
            testPanner.update(dist, deg, 12, d.chkHeadShadow ? d.chkHeadShadow.checked : true, d.state.mode === 'indoor');
            d.playTestSweepTone(testPanner.input, 620);
          }, delay));
        });
        this.testAudioTimers.push(d.schedTimeout(() => {
          if (this.activeTestPanner === testPanner) this.activeTestPanner = null;
          testPanner.disconnect();
          this.playPiperClip('cricket', 'win', null, null, true);
        }, 2120));
      } else {
        this.playPiperClip('cricket', 'win', d.t().msgAudioTest, null, true);
      }
    }

    updateSrBusyEstimate(text, interrupt) {
      const d = this.deps;
      const srTxt = String(text || '').trim();
      if (!srTxt) return;
      const estSrMs = Math.min(6000, Math.max(1800, Math.round((srTxt.length / 14) * 1000)));
      const nowSr = d.nowPerf();
      d.state.srBusyUntilMs = interrupt ? (nowSr + estSrMs) : Math.max(d.state.srBusyUntilMs || 0, nowSr + estSrMs);
    }

    playOfflineSysKeys(sysKeys, interrupt, onEnded, queueOpts) {
      const d = this.deps;
      if (!interrupt && d.voice.isBusy()) {
        if (typeof onEnded === 'function') onEnded();
        return false;
      }
      if (interrupt) this.stopAllVoice();
      else this.stopActiveVoiceNodesOnly({ cancelSynth: false });
      d.voice.setVoiceSafetyUntil(d.nowPerf() + 3000);
      this.updateContinuousSpeechDucking();
      this.playSysClipQueue(sysKeys, onEnded, queueOpts);
      return true;
    }

    speakSystem(text, interrupt = true, sysKeys = null, skipLog = false, onEnded = null, queueOpts = null) {
      const d = this.deps;
      const state = d.state;
      const msgStr = String(text || '');
      // 8G.1: conservative deduplication ONLY for non-interrupting consecutive identical status messages
      if (!interrupt && msgStr) {
        const nowDedup = typeof d.nowPerf === 'function' ? d.nowPerf() : Date.now();
        if (this._lastNonIntText === msgStr && nowDedup - (this._lastNonIntAt || -Infinity) < 2500) {
          if (typeof onEnded === 'function') onEnded();
          return false;
        }
        this._lastNonIntText = msgStr;
        this._lastNonIntAt = nowDedup;
      }
      const devSim = d.getDevSim();
      if (devSim) devSim.lastSpokenText = msgStr;
      if (!skipLog) d.addLog(text);
      const bothOff = (!d.chkSrMode || !d.chkSrMode.checked) && (!d.chkSpeech || !d.chkSpeech.checked);
      d.announceSR(text, bothOff);
      if (d.chkSrMode.checked || !d.chkSpeech.checked) {
        this._recordSpeakDiag('sr_only', d.chkSrMode.checked ? 'sr_mode' : 'speech_off', state.lang, sysKeys);
        if (d.chkSrMode.checked) this.updateSrBusyEstimate(text, interrupt);
        if (typeof onEnded === 'function') onEnded();
        return true;
      }
      const audioCtx = d.getAudioCtx();
      const ttsMap = d.EMBEDDED_AUDIO && d.EMBEDDED_AUDIO.tts;
      const hasKeysArr = Array.isArray(sysKeys) && sysKeys.length > 0;
      const voiceBus = d.getVoiceBus();
      let missingKey = null;
      if (hasKeysArr) {
        for (let i = 0; i < sysKeys.length; i++) {
          const k = sysKeys[i];
          if (!(ttsMap && ttsMap[`${state.lang}|sys|${k}`])) {
            missingKey = k;
            break;
          }
        }
      }
      const hasOfflineKeys = hasKeysArr && audioCtx && audioCtx.state === 'running' && voiceBus && !missingKey;
      if (hasOfflineKeys) {
        this._recordSpeakDiag('neural_pack', 'ok', state.lang, sysKeys, null, null);
        return this.playOfflineSysKeys(sysKeys, interrupt, onEnded, queueOpts);
      }
      let fallbackReason = 'unknown';
      if (!hasKeysArr) fallbackReason = 'no_sys_keys';
      else if (!audioCtx) fallbackReason = 'no_audio_ctx';
      else if (audioCtx.state !== 'running') fallbackReason = `ctx_${audioCtx.state}`;
      else if (!voiceBus) fallbackReason = 'no_voice_bus';
      else if (missingKey) fallbackReason = 'missing_keys';
      this._recordSpeakDiag('speech_synthesis', fallbackReason, state.lang, sysKeys, missingKey, null);
      return this.speakViaSpeechSynthesis(text, interrupt, onEnded);
    }

    speakViaSpeechSynthesis(text, interrupt, onEnded) {
      const d = this.deps;
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        if (typeof onEnded === 'function') onEnded();
        return true;
      }
      let utt = null;
      try {
        if (interrupt) this.stopAllVoice();
        else this.stopActiveVoiceNodesOnly({ cancelSynth: false });
        const mySeq = typeof d.voice.getSeqId === 'function' ? d.voice.getSeqId() : d.state.voiceSeqId;
        let doneFired = false;
        utt = new SpeechSynthesisUtterance(text);
        const finishUtt = () => {
          d.activeSynthUtterances.delete(utt);
          if (d.activeSynthUtterances.size === 0) d.voice.setSynthSpeakUntil(0);
          this.updateContinuousSpeechDucking();
          if (!doneFired) {
            doneFired = true;
            const curSeq = typeof d.voice.getSeqId === 'function' ? d.voice.getSeqId() : d.state.voiceSeqId;
            if (mySeq === curSeq && typeof onEnded === 'function') onEnded();
          }
        };
        utt.lang = d.t().locale;
        utt.rate = 1.0;
        utt.pitch = 1.04;
        const nowMs = d.nowPerf();
        const estMs = Math.min(9000, Math.max(1500, String(text || '').length * 80));
        const baseUntil = (!interrupt && d.voice.getSynthSpeakUntil) ? Math.max(nowMs, d.voice.getSynthSpeakUntil()) : nowMs;
        d.voice.setSynthSpeakUntil(Math.min(nowMs + 10000, baseUntil + estMs));
        this.updateContinuousSpeechDucking();
        d.trackSynthUtterance(utt);
        utt.onend = finishUtt;
        utt.onerror = (ev) => {
          if (this.lastSpeakDiag) {
            this.lastSpeakDiag.error = String((ev && ev.error) || 'synth_error').slice(0, 60);
          }
          finishUtt();
        };
        if (window.speechSynthesis.paused && typeof window.speechSynthesis.resume === 'function') {
          try { window.speechSynthesis.resume(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
        }
        window.speechSynthesis.speak(utt);
        return true;
      } catch (err) {
        if (this.lastSpeakDiag) {
          this.lastSpeakDiag.error = String((err && err.message) || err || 'synth_throw').slice(0, 60);
        }
        if (utt) d.activeSynthUtterances.delete(utt);
        if (typeof onEnded === 'function') onEnded();
        return false;
      }
    }

    syncMediaSessionHandlers(forceClear = false) {
      if (!hasMediaSessionApi()) return;
      const d = this.deps;
      const ms = navigator.mediaSession;
      const setSafe = (action, fn) => {
        try { ms.setActionHandler(action, fn); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      };
      if (forceClear || d.state.headsetMode === 'off') {
        ['play', 'pause', 'nexttrack', 'previoustrack', 'seekforward', 'seekbackward', 'stop'].forEach((a) => setSafe(a, null));
        return;
      }
      setSafe('pause', () => d.handleHeadsetAction('single', 'pause'));
      setSafe('play', () => d.handleHeadsetAction('single', 'play'));
      setSafe('nexttrack', () => d.handleHeadsetAction('double', 'nexttrack'));
      setSafe('previoustrack', () => d.handleHeadsetAction('triple', 'previoustrack'));
      setSafe('seekforward', () => d.handleHeadsetAction('double', 'seekforward'));
      setSafe('seekbackward', () => d.handleHeadsetAction('triple', 'seekbackward'));
      setSafe('stop', () => { if (d.state.running) d.setGameRunning(false, true); });
    }

    tryPlayMediaAnchorEl(el) {
      if (!el || typeof el.play !== 'function') return;
      try {
        const p = el.play();
        if (p && typeof p.catch === 'function') {
          p.catch((err) => {
            if (err && err.name !== 'NotAllowedError') {
              this.reportAudioDiag('media_anchor_play_failed: ' + (err.name || 'error'));
            }
          });
        }
      } catch (err) {
        if (!err || err.name !== 'NotAllowedError') {
          this.reportAudioDiag('media_anchor_play_failed: ' + (err && err.name ? err.name : 'error'));
        }
      }
    }

    scheduleMediaAnchorRetry() {
      const d = this.deps;
      if (this.mediaAnchorRetryTimer) clearTimeout(this.mediaAnchorRetryTimer);
      if (!(d.state.running || d.isOutdoorRecordingActive()) || d.state.headsetMode !== 'handsfree') return;
      this.mediaAnchorRetryTimer = setTimeout(() => {
        this.mediaAnchorRetryTimer = null;
        const ma = d.getMediaAnchor();
        if ((d.state.running || d.isOutdoorRecordingActive()) && d.state.headsetMode === 'handsfree' && ma && ma.paused) {
          this.tryPlayMediaAnchorEl(ma);
        }
      }, 120);
    }

    assertMediaSessionPlaying() {
      if (!hasMediaSessionApi()) return;
      try { navigator.mediaSession.playbackState = 'playing'; } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      if (typeof navigator.mediaSession.setPositionState === 'function') {
        try { navigator.mediaSession.setPositionState({ duration: MEDIA_ANCHOR_DURATION_SEC, playbackRate: 1, position: 1 }); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      }
    }

    reassertMediaAnchor() {
      const d = this.deps;
      const mediaAnchor = d.getMediaAnchor();
      if (mediaAnchor) {
        if (!mediaAnchor.src) {
          const uri = d.buildSilentWavDataUri();
          if (uri) mediaAnchor.src = uri;
        }
        mediaAnchor.loop = true;
        mediaAnchor.volume = 0.05;
        mediaAnchor.muted = false;
        this.tryPlayMediaAnchorEl(mediaAnchor);
        this.scheduleMediaAnchorRetry();
      }
      this.assertMediaSessionPlaying();
    }

    startMediaAnchor() {
      if (this.deps.state.headsetMode === 'off') {
        this.stopMediaAnchor(false);
        return;
      }
      this.reassertMediaAnchor();
      this.syncMediaSessionHandlers(false);
      this.updateMediaMetadata(true);
    }

    stopMediaAnchor(keepHandlers = false) {
      if (this.mediaAnchorRetryTimer) {
        clearTimeout(this.mediaAnchorRetryTimer);
        this.mediaAnchorRetryTimer = null;
      }
      const mediaAnchor = this.deps.getMediaAnchor();
      if (mediaAnchor && typeof mediaAnchor.pause === 'function') {
        try { mediaAnchor.pause(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      }
      if (hasMediaSessionApi()) {
        try {
          navigator.mediaSession.playbackState = (keepHandlers && this.deps.state.headsetMode !== 'off') ? 'paused' : 'none';
        } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      }
      if (!keepHandlers || this.deps.state.headsetMode === 'off') {
        this.syncMediaSessionHandlers(true);
      }
    }

    updateMediaMetadata(force = false) {
      const d = this.deps;
      const state = d.state;
      if (state.headsetMode === 'off' || !hasMediaSessionApi() || typeof MediaMetadata !== 'function') return;
      const now = d.nowPerf();
      if (!force && now - state.lastMediaMetaAt < 2000) return;
      state.lastMediaMetaAt = now;
      const L = d.t();
      const cfg = d.getLevelConfig(state.level);
      const artist = L.headsetMetaStatus(state.level, state.score, cfg.nextPoints);
      let title = L.title;
      if (state.callHomeActive) {
        const hdx = state.parkCenter.x - state.player.x;
        const hdy = state.parkCenter.y - state.player.y;
        title = L.headsetMetaCallHome(Math.max(0, Math.round(Math.hypot(hdx, hdy))), d.directionPhrase(d.relativeAngleDeg(hdx, hdy, state.player.heading)));
      } else if (state.activeMovement) {
        const mv = state.activeMovement;
        const promptText = (mv.challenge.langs && mv.challenge.langs[state.lang]) || mv.challenge.langs.en;
        title = L.headsetMetaMovement(mv.progress, mv.challenge.targetCount, promptText);
      } else if (state.activeRiddle) {
        const sel = state.activeRiddle.selectedIdx || 0;
        title = L.headsetMetaRiddle(sel + 1, state.activeRiddle.riddle.choices[sel] || '');
      } else if (d.isPortalDeliveryPending()) {
        const hdx = state.parkCenter.x - state.player.x;
        const hdy = state.parkCenter.y - state.player.y;
        title = L.headsetMetaPortal(state.carriedCreatures.length, d.getPortalCarryCapacity(), Math.max(0, Math.round(Math.hypot(hdx, hdy))), d.directionPhrase(d.relativeAngleDeg(hdx, hdy, state.player.heading)));
      } else {
        const nearest = d.getNearestUnfound();
        if (nearest) {
          title = L.headsetMetaExploring(nearest.target.arch.icon || '', nearest.target.arch.names[state.lang], Math.max(1, Math.round(nearest.dist)), d.directionPhrase(d.relativeAngleDeg(nearest.dx, nearest.dy, state.player.heading)));
        }
      }
      try { navigator.mediaSession.metadata = new MediaMetadata({ title, artist, album: L.title }); } catch (err) { this.reportAudioDiag(`media_metadata_failed: ${err && err.name ? err.name : 'error'}`); }
    }

    attachWakeLock(lock) {
      this.detachWakeLockListener();
      this.deps.state.wakeLock = lock;
      if (typeof lock.addEventListener === 'function') {
        const handler = () => {
          if (this.deps.state.wakeLock === lock) {
            this.detachWakeLockListener();
            this.deps.state.wakeLock = null;
          }
        };
        this.activeWakeLock = lock;
        this.wakeLockReleaseHandler = handler;
        lock.addEventListener('release', handler);
      }
    }

    detachWakeLockListener() {
      const lock = this.activeWakeLock || (this.deps.state && this.deps.state.wakeLock);
      const handler = this.wakeLockReleaseHandler;
      if (lock && handler && typeof lock.removeEventListener === 'function') {
        try { lock.removeEventListener('release', handler); } catch (err) { this.reportAudioDiag(`wakelock_detach_failed: ${err && err.name ? err.name : 'error'}`); }
      }
      this.activeWakeLock = null;
      this.wakeLockReleaseHandler = null;
    }

    async requestWakeLock() {
      const d = this.deps;
      if (typeof navigator === 'undefined' || !('wakeLock' in navigator) || d.state.wakeLock || this.wakeLockRequestPromise) return;
      this.wakeLockRequestPromise = (async () => {
        try {
          const lock = await navigator.wakeLock.request('screen');
          if (!lock) return;
          if (d.state.wakeLock || (!d.state.running && !d.isOutdoorRecordingActive())) {
            try { await lock.release(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
            return;
          }
          this.attachWakeLock(lock);
        } catch (err) {
          if (!err || err.name !== 'NotAllowedError') {
            this.reportAudioDiag(`wakelock_request_failed: ${err && err.name ? err.name : 'error'}`);
          }
        } finally {
          this.wakeLockRequestPromise = null;
        }
      })();
      return this.wakeLockRequestPromise;
    }

    async releaseWakeLock() {
      this.detachWakeLockListener();
      const lock = this.deps.state.wakeLock;
      this.deps.state.wakeLock = null;
      if (lock) {
        try { await lock.release(); } catch (err) { this.reportAudioDiag(`wakelock_release_failed: ${err && err.name ? err.name : 'error'}`); }
      }
    }

    reset() {
      this.clearTestAudioTimers();
      this.stopMediaAnchor(false);
      this.detachWakeLockListener();
      this.audioResumePromise = null;
      this.lastDuckAudioCtx = null;
      this.lastDuckTargetGain = NaN;
      this.lastDuckGpsMuted = null;
    }

    dispose() {
      this.reset();
      this.releaseWakeLock();
    }
  }

  function createAudioDirectorController(deps) {
    return new AudioDirectorController(deps);
  }

  const api = { createAudioDirectorController, AudioDirectorController, hasMediaSessionApi, hasNativeSpeechVoice };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.AudioDirector = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

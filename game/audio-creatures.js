/**
 * @module game/audio-creatures
 * Creature SFX decoding (with timeout), target spatial SFX playback, GPS-loss
 * muting, and the Collection Fairytale Meadow chorus lifecycle.
 *
 * Extracted in Assignment 8D Wave 3 (ADR-001 flat two-tier UMD layout).
 */
(function (root) {
  'use strict';

  function decodeSfxWithTimeout(ctx, rawBuf, timeoutMs) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let timerId = null;
      const finish = (isErr, val) => {
        if (settled) return;
        settled = true;
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        if (isErr) reject(val);
        else resolve(val);
      };
      if (typeof setTimeout === 'function') {
        timerId = setTimeout(() => finish(true, new Error('sfx_decode_timeout')), timeoutMs);
      }
      try {
        Promise.resolve(ctx.decodeAudioData(rawBuf)).then(
          (buf) => finish(false, buf),
          (err) => finish(true, err)
        );
      } catch (syncErr) {
        finish(true, syncErr);
      }
    });
  }

  class AudioCreaturesController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createAudioCreaturesController: deps object is required');
      }
      this.deps = deps;
    }

    async loadEmbeddedSfx() {
      const d = this.deps;
      const audioCtx = d.getAudioCtx();
      const EMBEDDED_AUDIO = d.EMBEDDED_AUDIO;
      if (!audioCtx || !EMBEDDED_AUDIO.sfx) return;
      const needSfx = Object.keys(EMBEDDED_AUDIO.sfx).length === 0;
      const needLang = !d.hasEmbeddedLangAudio(d.state.lang);
      const existing = d.getSfxLoadPromise();
      if (existing) return existing;
      // Set in-flight flag BEFORE awaiting external SFX pack fetch so tick()/interact() do not falsely flash audioRecoveryBanner.
      d.setSfxLoadInFlight(true);
      let sfxFetchFailed = false;
      try {
        if (needSfx) {
          // Await loadExternalAudioBundle() itself (covers both binary manifest/pack downloads AND legacy JSON fallback),
          // not just voice.getExternalSfxPromise() (which stays null on the binary pack path).
          await Promise.resolve(d.loadExternalAudioBundle(d.state.lang));
          const sfxP = d.voice.getExternalSfxPromise();
          if (sfxP) await sfxP;
        } else if (needLang) {
          d.loadExternalAudioBundle(d.state.lang);
        }
      } catch (err) {
        sfxFetchFailed = true;
        console.warn('External SFX bundle fetch failed:', err);
      }
      const existingAfterFetch = d.getSfxLoadPromise();
      if (existingAfterFetch) return existingAfterFetch;
      if (sfxFetchFailed && Object.keys(EMBEDDED_AUDIO.sfx).length === 0) {
        d.setSfxLoadInFlight(false);
        return;
      }
      const myGen = d.nextSfxLoadGen();
      let hadDecodeFailure = false;
      const sfxBuffers = d.sfxBuffers;
      const sfxNormGains = d.sfxNormGains;
      const myPromise = Promise.all(
        Object.entries(EMBEDDED_AUDIO.sfx).map(async ([cid, b64]) => {
          if (sfxBuffers[cid] || !b64) return;
          try {
            const rawSfx = (d.voice && typeof d.voice.getSfxArrayBuffer === 'function')
              ? d.voice.getSfxArrayBuffer(cid)
              : d.base64ToArrayBuffer(b64);
            if (!rawSfx || !rawSfx.byteLength) return;
            const decoded = await decodeSfxWithTimeout(audioCtx, rawSfx, d.SFX_DECODE_TIMEOUT_MS);
            if (myGen !== d.getSfxLoadGen()) return;
            sfxBuffers[cid] = decoded;
            sfxNormGains[cid] = d.computeBufferNormGain(decoded);
          } catch (err) {
            if (myGen === d.getSfxLoadGen()) hadDecodeFailure = true;
            console.warn('SFX decode failed:', cid, err);
          }
        })
      ).finally(() => {
        if (d.getSfxLoadPromise() === myPromise) {
          d.setSfxLoadInFlight(false);
          if (hadDecodeFailure) d.setSfxLoadPromise(null);
        }
        this.afterSfxLoadSettled(myGen, hadDecodeFailure);
      });
      d.setSfxLoadPromise(myPromise);
      return myPromise;
    }

    afterSfxLoadSettled(myGen, hadDecodeFailure) {
      const d = this.deps;
      const audioCtx = d.getAudioCtx();
      const state = d.state;
      if (myGen === d.getSfxLoadGen() && state.running && !d.isBrowsingMenus() && state.introHunt && state.introHunt.active && audioCtx && audioCtx.state === 'running') {
        const activeIntro = state.targets.find((tg) => tg && !tg.found);
        if (activeIntro && !activeIntro._audioPlayedSuccessfully) {
          if (d.getCreatureSfxBuffer(activeIntro.arch)) this.playCreatureSfx(activeIntro, 1.0);
          else if (hadDecodeFailure) d.showAudioRecoveryBanner();
        }
      } else if (myGen === d.getSfxLoadGen() && hadDecodeFailure && state.running && !d.isBrowsingMenus() && Array.isArray(state.targets)) {
        const missingActive = state.targets.some((tg) => tg && !tg.found && !d.getCreatureSfxBuffer(tg.arch));
        if (missingActive) d.showAudioRecoveryBanner();
      }
    }

    stopAllTargetSfxSources() {
      const targets = this.deps.state.targets;
      if (!Array.isArray(targets)) return;
      for (const tg of targets) {
        if (tg && tg._activeSfxSource) {
          try { tg._activeSfxSource.stop(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
          tg._activeSfxSource = null;
        }
      }
    }

    silenceDirectionalAudioForGpsLoss() {
      this.stopAllTargetSfxSources();
      this.deps.updateContinuousSpeechDucking();
    }

    playCreatureSfx(tg, duckGain = 1.0) {
      const d = this.deps;
      const state = d.state;
      const audioCtx = d.getAudioCtx();
      if (!tg || !tg.panner) return false;
      if (!audioCtx || audioCtx.state !== 'running') {
        if (d.isAudioContextUnavailable() && state.running && !d.isBrowsingMenus() && (audioCtx.state === 'interrupted' || audioCtx.state === 'closed' || !d.getAudioResumePromise())) {
          d.showAudioRecoveryBanner();
        }
        return false;
      }
      if (tg._activeSfxSource) {
        try { tg._activeSfxSource.stop(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
        tg._activeSfxSource = null;
      }
      d.updateContinuousSpeechDucking();
      tg.lastRippleAt = d.nowPerf();
      tg.lastDuckGain = duckGain;
      const buf = d.getCreatureSfxBuffer(tg && tg.arch);
      if (buf) return this.startCreatureBufferSource(tg, buf, duckGain, audioCtx);
      if (d.getSfxLoadInFlight()) return false;
      if (state.running && !d.isBrowsingMenus()) d.showAudioRecoveryBanner();
      else d.playFallbackCreatureNote(tg.panner.input, duckGain);
      return false;
    }

    startCreatureBufferSource(tg, buf, duckGain, audioCtx) {
      const d = this.deps;
      const state = d.state;
      try {
        const src = audioCtx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = 0.96 + d.rand() * 0.08;
        const g = audioCtx.createGain();
        const normGain = d.getCreatureSfxNormGain(tg && tg.arch, 1.0);
        g.gain.value = 0.92 * normGain * duckGain;
        src.connect(g).connect(tg.panner.input);
        tg._activeSfxSource = src;
        src.onended = () => {
          if (tg._activeSfxSource === src) tg._activeSfxSource = null;
        };
        src.start();
        tg._audioPlayedSuccessfully = true;
        if (state.introHunt && state.introHunt.active) state.introHunt.audioVerified = true;
        if (state.audioRecoveryOpen) {
          d.hideAudioRecoveryBanner();
          d.flushPendingTutorialActionIfReady();
        }
        return true;
      } catch (_) {
        if (state.running && !d.isBrowsingMenus()) d.showAudioRecoveryBanner();
        return false;
      }
    }

    stopFairytaleChorus() {
      const d = this.deps;
      const state = d.state;
      d.nextMeadowSessionId();
      if (Array.isArray(state.collectionChorusTimers)) {
        state.collectionChorusTimers.forEach((tid) => d.clearSchedTimeout(tid));
        state.collectionChorusTimers = [];
      }
      if (Array.isArray(state.collectionChorusNodes)) {
        state.collectionChorusNodes.forEach((n) => {
          try { if (n.src) n.src.stop(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
          try { if (n.panner) n.panner.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
        });
        state.collectionChorusNodes = [];
      }
      if (state.collectionChorusPlaying || state.collectionChorusStarting) {
        d.stopAllVoice();
        if (typeof d.stopStorySfx === 'function') d.stopStorySfx();
      }
      state.collectionChorusStarting = false;
      state.collectionChorusPlaying = false;
      if (d.btnFairytaleChorus) {
        d.setLabelWithIcon(d.btnFairytaleChorus, state.toneStyle === 'explorer' ? d.t().explorerChorusBtn : d.t().btnFairytaleChorus);
        d.setAttrIfChanged(d.btnFairytaleChorus, 'aria-pressed', 'false');
      }
    }

    scheduleChorusCreatureCall(myMeadowSid, c, angleDeg, delayMs, distM = 2.6) {
      const d = this.deps;
      const state = d.state;
      const tid = d.schedTimeout(() => {
        const audioCtx = d.getAudioCtx();
        if (myMeadowSid !== d.getMeadowSessionId() || !state.collectionChorusPlaying || !state.collectionOpen || !audioCtx) return;
        const buf = d.getCreatureSfxBuffer(c);
        if (!buf) return;
        const panner = new d.HeadShadowPanner(audioCtx, d.getSfxBus(), d.getReverbBus());
        panner.update(distM, angleDeg, 8, d.chkHeadShadow.checked, state.mode === 'indoor');
        const src = audioCtx.createBufferSource();
        src.buffer = buf;
        const g = audioCtx.createGain();
        g.gain.value = d.getCreatureSfxNormGain(c, 0.7) * 0.72;
        src.connect(g);
        g.connect(panner.input);
        src.start();
        state.collectionChorusNodes.push({ src, panner });
      }, delayMs);
      state.collectionChorusTimers.push(tid);
    }

    playMeadowQueue(myMeadowSid, meadowLines, cast, angles, qIdx) {
      const d = this.deps;
      const state = d.state;
      if (myMeadowSid !== d.getMeadowSessionId() || !state.collectionChorusPlaying || !state.collectionOpen) return;
      if (qIdx >= meadowLines.length) {
        state.collectionChorusTimers.push(d.schedTimeout(() => {
          if (myMeadowSid !== d.getMeadowSessionId() || !state.collectionChorusPlaying || !state.collectionOpen) return;
          if (typeof d.playStoryKnockMotif === 'function') d.playStoryKnockMotif(true);
        }, 900));
        state.collectionChorusTimers.push(d.schedTimeout(() => {
          if (myMeadowSid !== d.getMeadowSessionId() || !state.collectionChorusPlaying || !state.collectionOpen) return;
          if (typeof d.playAmbientBreezePulse === 'function' && d.getSfxBus()) d.playAmbientBreezePulse(1.0);
          if (cast[0]) this.scheduleChorusCreatureCall(myMeadowSid, cast[0], 0, 300, 2.2);
        }, 2100));
        state.collectionChorusTimers.push(d.schedTimeout(() => {
          if (myMeadowSid === d.getMeadowSessionId()) this.stopFairytaleChorus();
        }, 4200));
        return;
      }
      const clipId = meadowLines[qIdx];
      d.voice.playClip('story', clipId, {
        ignoreSpeechToggle: true,
        interrupt: false,
        onEnded: () => {
          if (myMeadowSid !== d.getMeadowSessionId() || !state.collectionChorusPlaying || !state.collectionOpen) return;
          if (typeof d.playAmbientBreezePulse === 'function' && d.getSfxBus()) d.playAmbientBreezePulse(1.0);
          const nextCreature = cast[qIdx % cast.length];
          if (nextCreature) this.scheduleChorusCreatureCall(myMeadowSid, nextCreature, -angles[qIdx % angles.length], 250, 2.8);
          state.collectionChorusTimers.push(d.schedTimeout(() => {
            this.playMeadowQueue(myMeadowSid, meadowLines, cast, angles, qIdx + 1);
          }, 1400));
        }
      });
    }

    async toggleFairytaleChorus() {
      const d = this.deps;
      const state = d.state;
      if (state.collectionChorusPlaying || state.collectionChorusStarting) {
        this.stopFairytaleChorus();
        return;
      }
      const col = d.loadCollection();
      const storyProg = d.storage.loadStoryProgress(state.ageProfile);
      const unlocked = d.getMeadowCreatures(col, storyProg);
      if (!unlocked.length) return;
      const myMeadowSid = d.nextMeadowSessionId();
      state.collectionChorusStarting = true;
      try {
        d.initAudio();
        await d.ensureAudioRunning();
        await this.loadEmbeddedSfx();
        if (myMeadowSid !== d.getMeadowSessionId() || !state.collectionChorusStarting || !state.collectionOpen || !d.getAudioCtx()) return;
        state.collectionChorusPlaying = true;
      } finally {
        state.collectionChorusStarting = false;
      }
      const L = d.t();
      if (d.btnFairytaleChorus) {
        d.setLabelWithIcon(d.btnFairytaleChorus, L.btnStopChorus);
        d.setAttrIfChanged(d.btnFairytaleChorus, 'aria-pressed', 'true');
      }
      d.announceSR(L.chorusPlayingMsg);
      const sfxBus = d.getSfxBus();
      if (typeof d.playAmbientBreezePulse === 'function' && sfxBus) d.playAmbientBreezePulse(1.0);
      if (typeof d.playFairytalePortalBeacon === 'function' && sfxBus) d.playFairytalePortalBeacon(sfxBus);

      const cast = unlocked.slice(0, 5);
      const angles = cast.length === 1 ? [0] : (cast.length === 2 ? [-45, 45] : (cast.length === 3 ? [-60, 0, 60] : [-65, -25, 25, 65, 0]));
      cast.forEach((c, idx) => this.scheduleChorusCreatureCall(myMeadowSid, c, angles[idx % angles.length], 400 + idx * 900, 2.5));

      const meadowLines = [];
      if (state.toneStyle !== 'explorer') {
        meadowLines.push('meadow_granny_01');
        if (storyProg.homecomingsByCreature && storyProg.homecomingsByCreature.cricket > 0) meadowLines.push('meadow_pip_01');
        if (storyProg.homecomingsByCreature && storyProg.homecomingsByCreature.frog > 0) meadowLines.push('meadow_bubbles_01');
      }
      if (meadowLines.length > 0) {
        state.collectionChorusTimers.push(d.schedTimeout(() => this.playMeadowQueue(myMeadowSid, meadowLines, cast, angles, 0), 2200));
      } else {
        state.collectionChorusTimers.push(d.schedTimeout(() => {
          if (myMeadowSid === d.getMeadowSessionId()) this.stopFairytaleChorus();
        }, 6500));
      }
    }

    reset() {
      this.stopAllTargetSfxSources();
      this.stopFairytaleChorus();
    }

    dispose() {
      this.reset();
    }
  }

  function createAudioCreaturesController(deps) {
    return new AudioCreaturesController(deps);
  }

  const api = { createAudioCreaturesController, AudioCreaturesController, decodeSfxWithTimeout };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.AudioCreatures = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

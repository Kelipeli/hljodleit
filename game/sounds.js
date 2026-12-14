// =========================================================================
// HljodleitSounds (Swappable Game Sound Pack)
// All synthesized UI, beacon, navigation, and gameplay sound cues for Hljóðleit / SoundSeekers.
// Built on AudioGameEngine.SpatialAudio primitives — swap or edit melodies here without touching engine/.
// =========================================================================
(function (root) {
  'use strict';

  function resolveAudioEngine(explicitAudio) {
    if (explicitAudio) return explicitAudio;
    if (typeof module !== 'undefined' && typeof require === 'function') {
      try { return require('../engine/spatial-audio.js'); } catch (_) {}
    }
    if (root && root.AudioGameEngine && root.AudioGameEngine.SpatialAudio) {
      return root.AudioGameEngine.SpatialAudio;
    }
    throw new Error('AudioGameEngine.SpatialAudio must be loaded before game/sounds.js');
  }

  function createSoundPack(hooks) {
    const cfg = (hooks && typeof hooks === 'object') ? hooks : {};
    const audio = resolveAudioEngine(cfg.audio);
    const getCtx = typeof cfg.getCtx === 'function' ? cfg.getCtx : () => null;
    const getSfxBus = typeof cfg.getSfxBus === 'function' ? cfg.getSfxBus : () => null;
    const getVoiceBus = typeof cfg.getVoiceBus === 'function' ? cfg.getVoiceBus : () => null;
    const isStepSoundsEnabled = typeof cfg.isStepSoundsEnabled === 'function' ? cfg.isStepSoundsEnabled : () => true;
    const haptic = typeof cfg.haptic === 'function' ? cfg.haptic : (pattern) => audio.triggerHaptic(pattern);
    const rng = typeof cfg.rng === 'function' ? cfg.rng : Math.random;

    function playKalimbaNote(ctx, dest, freq, startTime, dur, vol) {
      audio.playTone(ctx, dest, freq, startTime, dur, vol, 'sine');
    }

    function playAlignmentChime() {
      const ctx = getCtx();
      const sfx = getSfxBus();
      if (!ctx || !sfx) return;
      playKalimbaNote(ctx, sfx, 1046.5, ctx.currentTime, 0.35, 0.09);
      haptic(18);
    }

    function playCelebrationFanfare() {
      const ctx = getCtx();
      const sfx = getSfxBus();
      if (!ctx || !sfx) return;
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
        playKalimbaNote(ctx, sfx, f, now + i * 0.09, 0.45, 0.25);
      });
    }

    function playLevelUpFanfare() {
      const ctx = getCtx();
      const sfx = getSfxBus();
      if (!ctx || !sfx) return;
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98].forEach((f, i) => {
        playKalimbaNote(ctx, sfx, f, now + i * 0.085, 0.55, 0.26);
      });
    }

    function playRespawnChime(dest) {
      const ctx = getCtx();
      const out = dest || getSfxBus();
      if (!ctx || !out) return;
      const now = ctx.currentTime;
      [587.33, 880.0, 1174.66].forEach((f, i) => {
        playKalimbaNote(ctx, out, f, now + i * 0.075, 0.28, 0.11);
      });
    }

    function playTimerTick(urgent = false) {
      const ctx = getCtx();
      const voice = getVoiceBus();
      if (!ctx || !voice) return;
      const now = ctx.currentTime;
      const freq = urgent ? 987.77 : 659.25;
      playKalimbaNote(ctx, voice, freq, now, 0.06, 0.07);
      playKalimbaNote(ctx, voice, freq, now + 0.11, 0.06, 0.07);
    }

    function playFootstepSound() {
      const ctx = getCtx();
      const sfx = getSfxBus();
      if (!ctx || !sfx || !isStepSoundsEnabled()) return;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = audio.createNoiseBuffer(ctx, 1.2);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(520 + rng() * 140, now);
      bp.Q.value = 1.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.11, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
      src.connect(bp).connect(g).connect(sfx);
      src.start(now, rng() * 0.4, 0.11);
    }

    function playCompassTick() {
      const ctx = getCtx();
      const voice = getVoiceBus();
      if (!ctx || !voice || !isStepSoundsEnabled()) return;
      playKalimbaNote(ctx, voice, 740, ctx.currentTime, 0.04, 0.045);
    }

    function playBoundaryRustle() {
      const ctx = getCtx();
      const sfx = getSfxBus();
      if (!ctx || !sfx) return;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = audio.createNoiseBuffer(ctx, 1.2);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(900, now);
      bp.frequency.exponentialRampToValueAtTime(420, now + 0.55);
      bp.Q.value = 1.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.14, now + 0.1);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.58);
      src.connect(bp).connect(g).connect(sfx);
      src.start(now);
      src.stop(now + 0.6);
    }

    function playHomeBrookPulse(pannerInput, duckGain = 1.0) {
      const ctx = getCtx();
      if (!ctx || !pannerInput) return;
      const now = ctx.currentTime;
      const d = Math.max(0.1, Math.min(1.0, Number.isFinite(duckGain) ? duckGain : 1.0));
      const src = ctx.createBufferSource();
      src.buffer = audio.createNoiseBuffer(ctx, 1.2);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1600 + rng() * 900, now);
      bp.Q.value = 2.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.07 * d, now + 0.2);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.8);
      src.connect(bp).connect(g).connect(pannerInput);
      src.start(now, rng() * 0.3, 0.85);

      if (rng() < 0.45) {
        const notes = [523.25, 587.33, 659.25, 783.99];
        const freq = notes[Math.floor(rng() * notes.length)];
        playKalimbaNote(ctx, pannerInput, freq, now + 0.12, 0.48, 0.055 * d);
        playKalimbaNote(ctx, pannerInput, freq * 3, now + 0.12, 0.16, 0.025 * d);
      }
    }

    function playScurrySound(ctx, dest) {
      if (!ctx || !dest) return;
      const now = ctx.currentTime;
      for (let i = 0; i < 8; i++) {
        playKalimbaNote(ctx, dest, 340 + i * 55, now + i * 0.075, 0.08, Math.max(0.04, 0.24 - i * 0.025));
      }
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = audio.createNoiseBuffer(ctx, 1.2);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1600, now);
      bp.frequency.exponentialRampToValueAtTime(420, now + 0.65);
      bp.Q.value = 2.0;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.18, now + 0.12);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.68);
      nSrc.connect(bp).connect(g).connect(dest);
      nSrc.start(now);
      nSrc.stop(now + 0.72);
    }

    function playCallHomeBeacon(pannerInput, duckGain = 1.0) {
      const ctx = getCtx();
      if (!ctx || !pannerInput) return;
      const now = ctx.currentTime;
      const d = Math.max(0.1, Math.min(1.0, Number.isFinite(duckGain) ? duckGain : 1.0));
      playKalimbaNote(ctx, pannerInput, 587.33, now, 0.32, 0.34 * d);
      playKalimbaNote(ctx, pannerInput, 1762.0, now, 0.14, 0.14 * d);
      playKalimbaNote(ctx, pannerInput, 880.0, now + 0.14, 0.40, 0.32 * d);
      playKalimbaNote(ctx, pannerInput, 2640.0, now + 0.14, 0.16, 0.14 * d);
    }

    function playFairytalePortalBeacon(pannerInput, duckGain = 1.0) {
      const ctx = getCtx();
      if (!ctx || !pannerInput) return;
      const now = ctx.currentTime;
      const d = Math.max(0.1, Math.min(1.0, Number.isFinite(duckGain) ? duckGain : 1.0));
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((hz, idx) => {
        const t0 = now + idx * 0.095;
        const baseVol = (0.24 - idx * 0.02) * d;
        playKalimbaNote(ctx, pannerInput, hz, t0, 0.28, baseVol);
        playKalimbaNote(ctx, pannerInput, hz * 3, t0, 0.11, baseVol * 0.48);
      });
    }

    function playFairytalePortalOpenFanfare() {
      const ctx = getCtx();
      const voice = getVoiceBus();
      if (!ctx || !voice) return;
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98];
      notes.forEach((hz, idx) => {
        playKalimbaNote(ctx, voice, hz, now + idx * 0.075, 0.42, 0.22);
      });
    }

    function playHeadsetAck(kind) {
      const ctx = getCtx();
      const voice = getVoiceBus();
      if (!ctx || !voice) return;
      const now = ctx.currentTime;
      if (kind === 'confirm') {
        playKalimbaNote(ctx, voice, 1174.66, now, 0.08, 0.16);
      } else if (kind === 'beacon') {
        playKalimbaNote(ctx, voice, 659.25, now, 0.09, 0.15);
        playKalimbaNote(ctx, voice, 880.0, now + 0.08, 0.09, 0.13);
      } else {
        playKalimbaNote(ctx, voice, 880.0, now, 0.06, 0.13);
      }
    }

    function playFallbackCreatureNote(dest, duckGain = 1.0) {
      const ctx = getCtx();
      if (!ctx || !dest) return;
      const d = (typeof duckGain === 'number' && Number.isFinite(duckGain)) ? Math.max(0.01, Math.min(1.0, duckGain)) : 1.0;
      playKalimbaNote(ctx, dest, 523.25, ctx.currentTime, 0.24, 0.28 * d);
    }

    // Named gameplay/navigation cues (100% of Hljóðleit synthesized sounds centralized here)
    function playTestSweepTone(dest, freq) {
      const ctx = getCtx();
      if (!ctx || !dest) return;
      playKalimbaNote(ctx, dest, freq, ctx.currentTime, 0.28, 0.45);
    }

    function playRoomCornerChime() {
      const ctx = getCtx();
      const voice = getVoiceBus();
      if (!ctx || !voice) return;
      const t0 = ctx.currentTime;
      playKalimbaNote(ctx, voice, 523.25, t0, 0.11, 0.13);
      playKalimbaNote(ctx, voice, 659.25, t0 + 0.09, 0.13, 0.13);
    }

    function playRoomFinishChord() {
      const ctx = getCtx();
      const voice = getVoiceBus();
      if (!ctx || !voice) return;
      const t0 = ctx.currentTime;
      playKalimbaNote(ctx, voice, 523.25, t0, 0.10, 0.13);
      playKalimbaNote(ctx, voice, 659.25, t0 + 0.08, 0.10, 0.13);
      playKalimbaNote(ctx, voice, 783.99, t0 + 0.16, 0.16, 0.14);
    }

    function playLinearAutoTurnPing() {
      const ctx = getCtx();
      const voice = getVoiceBus();
      if (!ctx || !voice) return;
      playKalimbaNote(ctx, voice, 659.25, ctx.currentTime, 0.14, 0.14);
    }

    function playMovementStepNote(progressCount) {
      const ctx = getCtx();
      const voice = getVoiceBus();
      if (!ctx || !voice) return;
      const notes = [523.25, 587.33, 659.25, 783.99, 880.0];
      const idx = Math.max(0, Math.min((progressCount || 1) - 1, notes.length - 1));
      playKalimbaNote(ctx, voice, notes[idx], ctx.currentTime, 0.14, 0.16);
    }

    function playMovementMismatchTone() {
      const ctx = getCtx();
      const voice = getVoiceBus();
      if (!ctx || !voice) return;
      playKalimbaNote(ctx, voice, 330.0, ctx.currentTime, 0.12, 0.12);
    }

    function playJumpNearChime() {
      const ctx = getCtx();
      const voice = getVoiceBus();
      if (!ctx || !voice) return;
      const t0 = ctx.currentTime;
      playKalimbaNote(ctx, voice, 587.33, t0, 0.12, 0.13);
      playKalimbaNote(ctx, voice, 783.99, t0 + 0.10, 0.16, 0.14);
    }

    function playBeckonChime() {
      const ctx = getCtx();
      const voice = getVoiceBus();
      if (!ctx || !voice) return;
      const t0 = ctx.currentTime;
      playKalimbaNote(ctx, voice, 587.33, t0, 0.14, 0.14);
      playKalimbaNote(ctx, voice, 783.99, t0 + 0.11, 0.20, 0.15);
    }

    function playLinearEndChime() {
      const ctx = getCtx();
      const voice = getVoiceBus();
      if (!ctx || !voice) return;
      // Distinct 3-note descending turnaround cadence (clearly separated from upward 2-note playBeckonChime)
      const t0 = ctx.currentTime;
      playKalimbaNote(ctx, voice, 783.99, t0, 0.14, 0.15);
      playKalimbaNote(ctx, voice, 659.25, t0 + 0.13, 0.14, 0.14);
      playKalimbaNote(ctx, voice, 523.25, t0 + 0.26, 0.22, 0.16);
    }

    function playLinearTurnAheadChime(isRight) {
      const ctx = getCtx();
      const voice = getVoiceBus();
      if (!ctx || !voice) return;
      const t0 = ctx.currentTime;
      playKalimbaNote(ctx, voice, isRight ? 659.25 : 523.25, t0, 0.11, 0.12);
      playKalimbaNote(ctx, voice, isRight ? 880.0 : 440.0, t0 + 0.09, 0.13, 0.12);
    }

    function playHomeCheckInChime() {
      const ctx = getCtx();
      const voice = getVoiceBus();
      if (!ctx || !voice) return;
      const t0 = ctx.currentTime;
      playKalimbaNote(ctx, voice, 523.25, t0, 0.10, 0.12);
      playKalimbaNote(ctx, voice, 659.25, t0 + 0.09, 0.13, 0.12);
    }

    function playZoneLoopClosePing() {
      const ctx = getCtx();
      const voice = getVoiceBus();
      if (!ctx || !voice) return;
      playKalimbaNote(ctx, voice, 587.33, ctx.currentTime, 0.14, 0.14);
    }

    function playIndoorJumpFallbackChime() {
      const ctx = getCtx();
      const voice = getVoiceBus();
      if (!ctx || !voice) return;
      const t0 = ctx.currentTime;
      playKalimbaNote(ctx, voice, 523.25, t0, 0.08, 0.09);
      playKalimbaNote(ctx, voice, 783.99, t0 + 0.08, 0.11, 0.09);
    }

    // Subtle distance-reactive "almost there!" 3D sparkle when nearing catch range
    function playNearExcitementChirp(pannerInput, duckGain = 1.0) {
      const ctx = getCtx();
      const dest = pannerInput || getSfxBus();
      if (!ctx || !dest) return;
      const d = Math.max(0.1, Math.min(1.0, Number.isFinite(duckGain) ? duckGain : 1.0));
      const t0 = ctx.currentTime;
      playKalimbaNote(ctx, dest, 1174.66, t0, 0.12, 0.065 * d);
      playKalimbaNote(ctx, dest, 1567.98, t0 + 0.085, 0.16, 0.07 * d);
    }

    // Optional soft ambient meadow breeze (ducks automatically while voices speak)
    function playAmbientBreezePulse(duckGain = 1.0) {
      const ctx = getCtx();
      const sfx = getSfxBus();
      if (!ctx || !sfx) return;
      const d = Math.max(0.1, Math.min(1.0, Number.isFinite(duckGain) ? duckGain : 1.0));
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = audio.createNoiseBuffer(ctx, 1.8);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(360 + rng() * 160, now);
      bp.Q.value = 1.3;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.022 * d, now + 0.55);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.55);
      src.connect(bp).connect(g).connect(sfx);
      src.start(now, rng() * 0.2, 1.6);
    }

    // Phase 1 Story Sound Effects (reusable procedural Web Audio, phone-speaker friendly, mono-safe)
    function playWoodKnockAt(ctx, dest, at, vol) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(195, at);
      osc.frequency.exponentialRampToValueAtTime(92, at + 0.065);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(vol, at + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.09);
      osc.connect(g).connect(dest);
      osc.start(at);
      osc.stop(at + 0.10);
    }

    let activeStorySfxBus = null;
    function getStorySfxDest(ctx) {
      const parent = getVoiceBus() || getSfxBus();
      if (!ctx || !parent) return null;
      if (!activeStorySfxBus) {
        activeStorySfxBus = ctx.createGain();
        activeStorySfxBus.gain.value = 1;
        activeStorySfxBus.connect(parent);
      }
      return activeStorySfxBus;
    }

    function stopStorySfx() {
      if (activeStorySfxBus) {
        try { activeStorySfxBus.gain.value = 0; } catch (_) {}
        try { activeStorySfxBus.disconnect(); } catch (_) {}
        activeStorySfxBus = null;
      }
    }

    // Signature recurring mystery rhythm: knock -> 400ms -> knock -> 150ms -> knock
    function playStoryKnockMotif(quiet = false) {
      const ctx = getCtx();
      const dest = getStorySfxDest(ctx);
      if (!ctx || !dest) return 900;
      const t0 = ctx.currentTime;
      const v = quiet ? 0.14 : 0.30;
      playWoodKnockAt(ctx, dest, t0, v);
      playWoodKnockAt(ctx, dest, t0 + 0.40, v * 0.95);
      playWoodKnockAt(ctx, dest, t0 + 0.55, v * 1.05);
      return 850;
    }

    function playStorySfx(sfxName) {
      const ctx = getCtx();
      const dest = getStorySfxDest(ctx);
      if (!ctx || !dest) return 450;
      const t0 = ctx.currentTime;

      if (sfxName === 'knock_motif') return playStoryKnockMotif(false);
      if (sfxName === 'knock_motif_quiet') return playStoryKnockMotif(true);
      if (sfxName === 'knock_fancy') {
        [0, 0.16, 0.32, 0.52, 0.66].forEach((dt, i) => playWoodKnockAt(ctx, dest, t0 + dt, i === 4 ? 0.30 : 0.24));
        return 950;
      }
      if (sfxName === 'portal_melody') {
        playFairytalePortalBeacon(dest);
        return 1050;
      }
      if (sfxName === 'orchestra_tune') {
        [392, 440, 523.25, 659.25].forEach((f, i) => playKalimbaNote(ctx, dest, f, t0 + i * 0.18, 0.25, 0.13));
        // Early cricket chirp + soft frog croak
        playKalimbaNote(ctx, dest, 1480, t0 + 0.55, 0.08, 0.09);
        playKalimbaNote(ctx, dest, 1660, t0 + 0.65, 0.09, 0.09);
        playWoodKnockAt(ctx, dest, t0 + 0.90, 0.18);
        return 1350;
      }
      if (sfxName === 'magical_sneeze') {
        // Gentle intake + comical magical sneeze burst
        const src = ctx.createBufferSource();
        src.buffer = audio.createNoiseBuffer(ctx, 0.7);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(900, t0);
        bp.frequency.exponentialRampToValueAtTime(2400, t0 + 0.22);
        bp.frequency.exponentialRampToValueAtTime(600, t0 + 0.48);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.08, t0 + 0.18);
        g.gain.linearRampToValueAtTime(0.24, t0 + 0.28);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.58);
        src.connect(bp).connect(g).connect(dest);
        src.start(t0, 0, 0.6);
        return 800;
      }
      if (sfxName === 'wind_gust') {
        const src = ctx.createBufferSource();
        src.buffer = audio.createNoiseBuffer(ctx, 1.1);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(320, t0);
        bp.frequency.exponentialRampToValueAtTime(860, t0 + 0.45);
        bp.frequency.exponentialRampToValueAtTime(260, t0 + 0.95);
        bp.Q.value = 1.6;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.14, t0 + 0.35);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.0);
        src.connect(bp).connect(g).connect(dest);
        src.start(t0, 0, 1.05);
        return 1100;
      }
      if (sfxName === 'cricket_chirp_pair') {
        playKalimbaNote(ctx, dest, 1568, t0, 0.09, 0.12);
        playKalimbaNote(ctx, dest, 1760, t0 + 0.14, 0.11, 0.12);
        return 450;
      }
      if (sfxName === 'door_creak') {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(170, t0);
        osc.frequency.linearRampToValueAtTime(245, t0 + 0.28);
        osc.frequency.linearRampToValueAtTime(145, t0 + 0.55);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 520;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.09, t0 + 0.08);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.58);
        osc.connect(lp).connect(g).connect(dest);
        osc.start(t0);
        osc.stop(t0 + 0.60);
        return 700;
      }
      if (sfxName === 'kettle_whistle') {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1320, t0);
        osc.frequency.linearRampToValueAtTime(1620, t0 + 0.55);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.07, t0 + 0.18);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.65);
        osc.connect(g).connect(dest);
        osc.start(t0);
        osc.stop(t0 + 0.68);
        return 750;
      }
      if (sfxName === 'teapot_rattle') {
        [0, 0.09, 0.18].forEach((dt) => playKalimbaNote(ctx, dest, 920 + dt * 400, t0 + dt, 0.06, 0.10));
        return 400;
      }
      if (sfxName === 'door_cough') {
        playWoodKnockAt(ctx, dest, t0, 0.20);
        playWoodKnockAt(ctx, dest, t0 + 0.14, 0.15);
        return 420;
      }
      if (sfxName === 'tiny_footsteps') {
        [0, 0.10, 0.20, 0.30, 0.40].forEach((dt) => playKalimbaNote(ctx, dest, 760, t0 + dt, 0.04, 0.08));
        return 550;
      }
      if (sfxName === 'keyhole_pop') {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(280, t0);
        osc.frequency.exponentialRampToValueAtTime(760, t0 + 0.07);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.22, t0 + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.10);
        osc.connect(g).connect(dest);
        osc.start(t0);
        osc.stop(t0 + 0.11);
        return 350;
      }
      if (sfxName === 'portal_sniff') {
        const src = ctx.createBufferSource();
        src.buffer = audio.createNoiseBuffer(ctx, 0.28);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1100, t0);
        bp.frequency.linearRampToValueAtTime(1900, t0 + 0.22);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.11, t0 + 0.08);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.25);
        src.connect(bp).connect(g).connect(dest);
        src.start(t0, 0, 0.26);
        return 450;
      }
      if (sfxName === 'brook_offkey') {
        // Babbling brook starts sweet then hits two comically off-key notes
        [523.25, 659.25, 783.99, 739.99, 466.16].forEach((f, i) => playKalimbaNote(ctx, dest, f, t0 + i * 0.19, 0.22, 0.14));
        return 1150;
      }
      if (sfxName === 'story_ending_theme') {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => playKalimbaNote(ctx, dest, f, t0 + i * 0.16, 0.42, 0.15));
        return 1200;
      }
      return 350;
    }

    return {
      playKalimbaNote,
      playAlignmentChime,
      playCelebrationFanfare,
      playLevelUpFanfare,
      playRespawnChime,
      playTimerTick,
      playFootstepSound,
      playCompassTick,
      playBoundaryRustle,
      playHomeBrookPulse,
      playScurrySound,
      playCallHomeBeacon,
      playFairytalePortalBeacon,
      playFairytalePortalOpenFanfare,
      playHeadsetAck,
      playFallbackCreatureNote,
      playTestSweepTone,
      playRoomCornerChime,
      playRoomFinishChord,
      playLinearAutoTurnPing,
      playMovementStepNote,
      playMovementMismatchTone,
      playJumpNearChime,
      playBeckonChime,
      playLinearEndChime,
      playLinearTurnAheadChime,
      playHomeCheckInChime,
      playZoneLoopClosePing,
      playIndoorJumpFallbackChime,
      playNearExcitementChirp,
      playAmbientBreezePulse,
      playStoryKnockMotif,
      playStorySfx,
      stopStorySfx
    };
  }

  const api = { createSoundPack };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.HljodleitSounds = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));

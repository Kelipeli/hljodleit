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
      try { return require('../engine/spatial-audio.js'); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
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
      const out = getVoiceBus() || getSfxBus();
      if (!ctx || !out) return;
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
      src.connect(bp).connect(g).connect(out);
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

    // Story scenes only. Decoding one offline cue on demand keeps memory bounded.
    // The live navigation beacons always take their original path.
    let activeScore = null;
    function cancelStoryScore() {
      const ticket = activeScore;
      activeScore = null;
      if (!ticket) return;
      clearTimeout(ticket.timer);
      if (ticket.source) {
        ticket.source.onended = null;
        try { ticket.source.stop(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
        try { ticket.source.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      }
    }

    function startStoryScore(name, finished, fallback) {
      const bank = root.HljodleitStoryScore;
      const ctx = getCtx();
      if (!bank || !ctx || ctx.state === 'closed' || typeof ctx.decodeAudioData !== 'function' ||
          typeof root.atob !== 'function' || !Object.prototype.hasOwnProperty.call(bank, name)) return false;
      cancelStoryScore();
      const ticket = { source: null, timer: null };
      activeScore = ticket;
      const fail = () => {
        if (activeScore !== ticket) return;
        cancelStoryScore();
        fallback();
      };
      function decoded(buffer) {
        if (activeScore !== ticket || ticket.source) return;
        clearTimeout(ticket.timer);
        if (!buffer || !buffer.length || getCtx() !== ctx) return fail();
        try {
          const dest = getStorySfxDest(ctx);
          if (!dest) return fail();
          const source = ctx.createBufferSource();
          ticket.source = source;
          source.buffer = buffer;
          source.connect(dest);
          source.onended = () => {
            if (activeScore !== ticket) return;
            activeScore = null;
            source.onended = null;
            try { source.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
            finished();
          };
          source.start();
        } catch (_) { fail(); }
      }
      try {
        const bytes = root.atob(bank[name]);
        const input = new Uint8Array(bytes.length);
        for (let i = 0; i < bytes.length; i++) input[i] = bytes.charCodeAt(i);
        ticket.timer = setTimeout(fail, 3000);
        // WebKit also supports callback-style decoding. Consume Promise rejections once.
        const pending = ctx.decodeAudioData(input.buffer, decoded, fail);
        if (pending && typeof pending.then === 'function') pending.then(decoded, fail);
      } catch (_) { fail(); }
      return true;
    }

    function stopStorySfx() {
      cancelStoryScore();
      if (activeStorySfxBus) {
        try { activeStorySfxBus.gain.value = 0; } catch (_) { void _; /* expected optional API / best-effort teardown */ }
        try { activeStorySfxBus.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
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

    function createTaleSynth(ctx, dest, t0) {
      let end = 0;
      const note = (at, midi, dur = .46, level = .128) => {
        const hz = 440 * Math.pow(2, (midi - 69) / 12);
        playKalimbaNote(ctx, dest, hz, t0 + at, dur, level);
        end = Math.max(end, at + dur);
      };
      const tap = (at, level = .285) => {
        playWoodKnockAt(ctx, dest, t0 + at, level);
        note(at, 67, .115, level * .24); // wood overtone on a small speaker
      };
      const knock = at => { tap(at); tap(at + .4, .26); tap(at + .55); };
      const run = (at, step, pitches, dur, vol) => pitches.forEach((pitch, i) => {
        if (pitch) note(at + i * step, pitch, dur, vol);
      });
      const bells = (at, pitch, vol = .115) => {
        note(at, pitch, 1.15, vol);
        note(at, pitch + 12, .39, vol * .34);
        note(at + .026, pitch + 7, .61, vol * .26);
      };
      const echo = (pitches, gap, step, dur, vol) => {
        run(0, step, pitches, dur, vol);
        run(gap, step, pitches, dur, vol * .54);
      };
      const stream = at => run(at, .19, [72,76,79,84], .46, .14);
      const cradle = at => run(at, .36, [79,76,72,74,76,74], .79, .13);
      const extendEnd = (at) => { end = Math.max(end, at); };
      const getEnd = () => end;
      return { note, tap, knock, run, bells, echo, stream, cradle, extendEnd, getEnd };
    }

    function playTaleHum(synth, ctx, dest, t0, at, pitch) {
      const hz = 440 * Math.pow(2, (pitch - 69) / 12);
      const g = ctx.createGain();
      g.gain.setValueAtTime(.0001, t0 + at);
      g.gain.linearRampToValueAtTime(.042, t0 + at + .17);
      g.gain.linearRampToValueAtTime(.032, t0 + at + .77);
      g.gain.exponentialRampToValueAtTime(.0001, t0 + at + 1.15);
      g.connect(dest);
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz * .985, t0 + at);
      osc.frequency.linearRampToValueAtTime(hz, t0 + at + .12);
      osc.frequency.linearRampToValueAtTime(hz * 1.003, t0 + at + .77);
      osc.connect(g);
      osc.start(t0 + at);
      osc.stop(t0 + at + 1.17);
      synth.extendEnd(at + 1.17);
    }

    function playTaleChorusBar(synth, ctx, dest, t0, bar, bassNote, i, beat) {
      const a = i * 4 * beat;
      if (i >= 2) {
        playTaleHum(synth, ctx, dest, t0, a, bassNote);
        playTaleHum(synth, ctx, dest, t0, a + .032, bassNote + (bassNote === 57 ? 3 : 4));
      }
      synth.note(a, bassNote, 1.05, .132);
      synth.note(a + beat * 2, bassNote + 7, .72, .084);
      synth.run(a, beat, bar, .69, .127);
      if (i === 0 || i === 4) synth.tap(a + beat * 3, .245);
      if (i === 1 || i === 5) synth.run(a + beat * 3, beat / 2, [91, 93], .14, .079);
      if (i === 2 || i === 6) synth.bells(a, bar[0] + 12, .058);
    }

    function playTaleChorus(synth, ctx, dest, t0) {
      // Eight bars, four beats per bar. The first phrase deliberately leaves
      // the fourth beat open to the knocks. End on the dominant, awaiting home.
      const beat = .305;
      const bass = [60,57,53,55,60,57,53,55];
      const tune = [[72,76,79,0],[81,79,76,0],[77,81,84,81],[79,74,71,0],
                    [76,79,84,0],[88,86,84,81],[81,79,77,74],[71,74,79,0]];
      for (let i = 0; i < tune.length; i++) {
        playTaleChorusBar(synth, ctx, dest, t0, tune[i], bass[i], i, beat);
      }
    }

    const TALE_STORY_HANDLERS = {
      tale_drop: (s) => s.run(0, .058, [72,84], .33, .115),
      tale_rush: (s) => [0,.28,.51,.70,.86,.99,1.09,1.17].forEach((t, i) => s.note(t, [72,76,79,84][i % 4], .18)),
      tale_brook_answer: (s) => s.stream(0),
      tale_brook_duet: (s) => { s.stream(0); s.knock(1.12); s.bells(1.92, 72); },
      tale_lanterns: (s) => [72,76,79,84].forEach((p, i) => s.bells(.31 * i, p, .127 - .015 * i)),
      tale_lantern_far: (s) => s.bells(0, 72, .096),
      tale_lullaby: (s) => s.cradle(0),
      tale_seed: (s) => s.run(0, .084, [84,86,84,81,79,76,74], .32, .072),
      tale_bridge_far: (s) => { s.bells(0, 67); s.bells(.56, 74, .073); },
      tale_bounce: (s) => s.echo([60,65], .76, .2, .41, .17),
      tale_visitor: (s) => s.tap(0),
      tale_pip_echo: (s) => s.echo([91,93], .66, .14, .12, .125),
      tale_high_echo: (s) => s.echo([91,96,95], .72, .105, .165, .12),
      tale_drip_echo: (s) => s.echo([72,84], .57, .058, .33, .115),
      tale_bell_echo: (s) => { s.bells(0, 79); s.bells(.68, 79, .067); },
      tale_opening_brook: (s) => {
        s.knock(0); s.stream(.85); s.run(1.61, .19, [76,79,84,88,86,84,79,76], .39);
        [60,65,67].forEach((p, i) => s.note(.85 + .76 * i, p, .94, .115));
      },
      tale_opening_night: (s) => { s.knock(0); s.cradle(.87); s.bells(3.03, 72); s.note(3.03, 60, 1.2, .115); },
      tale_opening_bridge: (s) => {
        s.knock(0); [67,74,76,79].forEach((p, i) => s.bells(.83 + i * .38, p));
        s.run(2.32, .11, [91,88,86,84,83,84], .37, .092);
      },
      tale_chorus: (s, ctx, dest, t0) => playTaleChorus(s, ctx, dest, t0),
      tale_home: (s) => { s.knock(0); s.stream(.84); [60,67,76,84].forEach((p, i) => s.bells(1.65 + i * .052, p, .093)); }
    };

    function playTaleStorySfx(ctx, dest, t0, sfxName) {
      const handler = Object.prototype.hasOwnProperty.call(TALE_STORY_HANDLERS, sfxName) ? TALE_STORY_HANDLERS[sfxName] : null;
      if (!handler) return 350;
      const synth = createTaleSynth(ctx, dest, t0);
      handler(synth, ctx, dest, t0);
      return Math.ceil(synth.getEnd() * 1000) + 95;
    }

    function playNoiseSweep(ctx, dest, t0, bufDur, freqs, gains, q, playDur) {
      const src = ctx.createBufferSource();
      src.buffer = audio.createNoiseBuffer(ctx, bufDur);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(freqs[0], t0);
      for (let i = 1; i < freqs.length; i++) {
        const step = freqs[i];
        if (step.exp) bp.frequency.exponentialRampToValueAtTime(step.hz, t0 + step.at);
        else bp.frequency.linearRampToValueAtTime(step.hz, t0 + step.at);
      }
      if (q !== null) bp.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      for (let i = 0; i < gains.length; i++) {
        const step = gains[i];
        if (step.exp) g.gain.exponentialRampToValueAtTime(step.val, t0 + step.at);
        else g.gain.linearRampToValueAtTime(step.val, t0 + step.at);
      }
      src.connect(bp).connect(g).connect(dest);
      src.start(t0, 0, playDur);
    }

    const LEGACY_STORY_SFX = {
      knock_motif: () => playStoryKnockMotif(false),
      knock_motif_quiet: () => playStoryKnockMotif(true),
      knock_fancy: (ctx, dest, t0) => {
        [0, 0.16, 0.32, 0.52, 0.66].forEach((dt, i) => playWoodKnockAt(ctx, dest, t0 + dt, i === 4 ? 0.30 : 0.24));
        return 950;
      },
      portal_melody: (_ctx, dest) => { playFairytalePortalBeacon(dest); return 1050; },
      orchestra_tune: (ctx, dest, t0) => {
        [392, 440, 523.25, 659.25].forEach((f, i) => playKalimbaNote(ctx, dest, f, t0 + i * 0.18, 0.25, 0.13));
        // Early cricket chirp + soft frog croak
        playKalimbaNote(ctx, dest, 1480, t0 + 0.55, 0.08, 0.09);
        playKalimbaNote(ctx, dest, 1660, t0 + 0.65, 0.09, 0.09);
        playWoodKnockAt(ctx, dest, t0 + 0.90, 0.18);
        return 1350;
      },
      magical_sneeze: (ctx, dest, t0) => {
        // Gentle intake + comical magical sneeze burst
        playNoiseSweep(ctx, dest, t0, 0.7, [900, { hz: 2400, at: 0.22, exp: true }, { hz: 600, at: 0.48, exp: true }], [{ val: 0.08, at: 0.18 }, { val: 0.24, at: 0.28 }, { val: 0.0001, at: 0.58, exp: true }], null, 0.6);
        return 800;
      },
      wind_gust: (ctx, dest, t0) => {
        playNoiseSweep(ctx, dest, t0, 1.1, [320, { hz: 860, at: 0.45, exp: true }, { hz: 260, at: 0.95, exp: true }], [{ val: 0.14, at: 0.35 }, { val: 0.0001, at: 1.0, exp: true }], 1.6, 1.05);
        return 1100;
      },
      cricket_chirp_pair: (ctx, dest, t0) => {
        playKalimbaNote(ctx, dest, 1568, t0, 0.09, 0.12);
        playKalimbaNote(ctx, dest, 1760, t0 + 0.14, 0.11, 0.12);
        return 450;
      },
      door_creak: (ctx, dest, t0) => {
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
      },
      kettle_whistle: (ctx, dest, t0) => {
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
      },
      teapot_rattle: (ctx, dest, t0) => {
        [0, 0.09, 0.18].forEach((dt) => playKalimbaNote(ctx, dest, 920 + dt * 400, t0 + dt, 0.06, 0.10));
        return 400;
      },
      door_cough: (ctx, dest, t0) => {
        playWoodKnockAt(ctx, dest, t0, 0.20);
        playWoodKnockAt(ctx, dest, t0 + 0.14, 0.15);
        return 420;
      },
      tiny_footsteps: (ctx, dest, t0) => {
        [0, 0.10, 0.20, 0.30, 0.40].forEach((dt) => playKalimbaNote(ctx, dest, 760, t0 + dt, 0.04, 0.08));
        return 550;
      },
      keyhole_pop: (ctx, dest, t0) => {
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
      },
      portal_sniff: (ctx, dest, t0) => {
        playNoiseSweep(ctx, dest, t0, 0.28, [1100, { hz: 1900, at: 0.22 }], [{ val: 0.11, at: 0.08 }, { val: 0.0001, at: 0.25, exp: true }], null, 0.26);
        return 450;
      },
      brook_offkey: (ctx, dest, t0) => {
        // Babbling brook starts sweet then hits two comically off-key notes
        [523.25, 659.25, 783.99, 739.99, 466.16].forEach((f, i) => playKalimbaNote(ctx, dest, f, t0 + i * 0.19, 0.22, 0.14));
        return 1150;
      },
      story_ending_theme: (ctx, dest, t0) => {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => playKalimbaNote(ctx, dest, f, t0 + i * 0.16, 0.42, 0.15));
        return 1200;
      }
    };

    function playStorySfx(sfxName) {
      const ctx = getCtx();
      const dest = getStorySfxDest(ctx);
      if (!ctx || !dest) return 450;
      const t0 = ctx.currentTime;
      // Hljodleit chapters 2-5. The story bus owns every voice in this miniature score.
      // Times in seconds. The player cuts the bus at the returned duration in ms.
      if (typeof sfxName === 'string' && sfxName.startsWith('tale_')) {
        return playTaleStorySfx(ctx, dest, t0, sfxName);
      }
      const handler = Object.prototype.hasOwnProperty.call(LEGACY_STORY_SFX, sfxName) ? LEGACY_STORY_SFX[sfxName] : null;
      return handler ? handler(ctx, dest, t0) : 350;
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
      startStoryScore,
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

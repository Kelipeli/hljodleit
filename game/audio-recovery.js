/**
 * @module game/audio-recovery
 * Audio interruption detection, gameplay audio readiness checks, and accessible
 * audio recovery banner presentation/dismissal.
 *
 * Extracted in Assignment 8D Wave 3 (ADR-001 flat two-tier UMD layout).
 */
(function (root) {
  'use strict';

  function stopTargetSources(targets) {
    if (!Array.isArray(targets)) return;
    for (const tg of targets) {
      if (tg && tg._activeSfxSource) {
        try { tg._activeSfxSource.stop(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
        tg._activeSfxSource = null;
      }
    }
  }

  class AudioRecoveryController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createAudioRecoveryController: deps object is required');
      }
      this.deps = deps;
    }

    isAudioContextUnavailable() {
      const audioCtx = this.deps.getAudioCtx();
      return Boolean(audioCtx && audioCtx.state !== 'running');
    }

    isAudioRecoveryBlocking() {
      return Boolean(this.deps.state.audioRecoveryOpen);
    }

    checkAudioReadinessForGameplayAction(target) {
      const { state, getAudioCtx, getAudioResumePromise, getCreatureSfxBuffer, getSfxLoadInFlight, isBrowsingMenus } = this.deps;
      if (this.isAudioRecoveryBlocking()) return false;
      const audioCtx = getAudioCtx();
      if (this.isAudioContextUnavailable()) {
        if (state.running && !isBrowsingMenus() && (audioCtx.state === 'interrupted' || audioCtx.state === 'closed' || !getAudioResumePromise())) {
          this.showAudioRecoveryBanner();
        }
        return false;
      }
      if (state.introHunt && state.introHunt.active) {
        if (!audioCtx || audioCtx.state !== 'running') return false;
        if (target) {
          if (!getCreatureSfxBuffer(target.arch)) {
            if (!getSfxLoadInFlight() && state.running && !isBrowsingMenus()) this.showAudioRecoveryBanner();
            return false;
          }
          if (!target._audioPlayedSuccessfully) return false;
        }
      }
      return true;
    }

    showAudioRecoveryBanner(opts = {}) {
      const d = this.deps;
      const { state, audioRecoveryBanner, audioRecoveryTitle, audioRecoveryDesc, btnAudioRecoveryRetry, btnAudioRecoveryRestart, btnAudioRecoveryExit, chkSrMode, setTextIfChanged, syncModalIsolation, focusSafely, speakSystem } = d;
      const wasOpen = Boolean(state.audioRecoveryOpen);
      state.audioRecoveryOpen = true;
      const L = d.t();
      if (audioRecoveryTitle) setTextIfChanged(audioRecoveryTitle, L.audioRecoveryTitle);
      if (audioRecoveryDesc) setTextIfChanged(audioRecoveryDesc, L.audioRecoveryDesc);
      if (btnAudioRecoveryRetry) setTextIfChanged(btnAudioRecoveryRetry, L.audioRecoveryRetryBtn);
      if (btnAudioRecoveryRestart) setTextIfChanged(btnAudioRecoveryRestart, L.restartHuntBtn);
      if (btnAudioRecoveryExit) setTextIfChanged(btnAudioRecoveryExit, L.exitHuntBtn);
      if (audioRecoveryBanner) {
        const visChanged = audioRecoveryBanner.classList.contains('hidden');
        audioRecoveryBanner.classList.remove('hidden');
        if (visChanged) syncModalIsolation();
      }
      stopTargetSources(state.targets);
      if (!wasOpen && !(opts && opts.silent)) {
        const tryFocus = Boolean(!(opts && opts.skipFocus) && audioRecoveryTitle);
        if (tryFocus) focusSafely(audioRecoveryTitle);
        const didFocus = Boolean(tryFocus && typeof document !== 'undefined' && document.activeElement === audioRecoveryTitle);
        const msg = `${L.audioRecoveryTitle}. ${L.audioRecoveryDesc}`;
        if (didFocus && chkSrMode && chkSrMode.checked) {
          const devSim = typeof d.getDevSim === 'function' ? d.getDevSim() : null;
          if (devSim) devSim.lastSpokenText = msg;
        } else {
          speakSystem(msg, true);
        }
      }
    }

    hideAudioRecoveryBanner() {
      const { state, audioRecoveryBanner, isFocusInside, syncModalIsolation, restorePlayFocus } = this.deps;
      state.audioRecoveryOpen = false;
      if (!audioRecoveryBanner) return;
      const hadFocus = isFocusInside(audioRecoveryBanner);
      const visChanged = !audioRecoveryBanner.classList.contains('hidden');
      audioRecoveryBanner.classList.add('hidden');
      if (visChanged) {
        syncModalIsolation();
        if (hadFocus) restorePlayFocus();
      }
    }

    reset() {
      this.deps.state.audioRecoveryOpen = false;
    }

    dispose() {
      this.reset();
    }
  }

  function createAudioRecoveryController(deps) {
    return new AudioRecoveryController(deps);
  }

  const api = { createAudioRecoveryController, AudioRecoveryController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.AudioRecovery = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

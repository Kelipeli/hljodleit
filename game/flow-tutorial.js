/**
 * @module game/flow-tutorial
 * Playable 4/5-step interactive orientation tutorial across Indoor, Outdoor GPS,
 * and Phone simulation modes, including pending action queueing and safe skip/end.
 *
 * Extracted in Assignment 8D Wave 3 (ADR-001 flat two-tier UMD layout).
 */
(function (root) {
  'use strict';

  function computeTutorialTotalSteps(d) {
    return d.isHomePortalActive() ? 5 : 4;
  }

  function isTutorialAtHome(d) {
    const state = d.state;
    return state.mode === 'indoor' && state.carriedCreatures.length > 0 &&
      state.carriedCreatures.every((c) => (c.caughtDistFromHome || 0) <= d.portalRadiusM() * 0.85);
  }

  function getOutdoorTutorialText(L, step, noRiddle) {
    if (step === 1) return L.tutStep1Outdoor || L.tutStep1;
    if (step === 2) return L.tutStep2Outdoor || L.tutStep2;
    if (step === 3) return L.tutStep3Outdoor || L.tutStep3;
    if (step === 4) return noRiddle ? (L.tutStep4NoRiddle || L.tutStep4Outdoor) : (L.tutStep4 || L.tutStep4Outdoor);
    return '';
  }

  function getIndoorOrPhoneTutorialText(L, step, isIndoor, noRiddle) {
    if (step === 1) return isIndoor ? (L.tutStep1Indoor || L.tutStep1) : (L.tutStep1Phone || L.tutStep1);
    if (step === 2) return L.tutStep2;
    if (step === 3) return isIndoor ? (L.tutStep3Indoor || L.tutStep3) : (L.tutStep3Phone || L.tutStep3);
    if (step === 4) return noRiddle ? (L.tutStep4NoRiddle || L.tutStep4) : L.tutStep4;
    return '';
  }

  function computeTutorialStepText(d, step) {
    const L = d.t();
    const state = d.state;
    const noRiddle = !d.isRiddlesActive();
    if (step === 5) {
      return isTutorialAtHome(d) ? (L.tutStep5PortalAtHome || L.tutStep5Portal) : L.tutStep5Portal;
    }
    if (state.mode === 'gps') return getOutdoorTutorialText(L, step, noRiddle);
    const isIndoor = state.mode === 'indoor' && !state.indoorFallbackControls;
    return getIndoorOrPhoneTutorialText(L, step, isIndoor, noRiddle);
  }

  function computeTutorialDoneText(d) {
    const L = d.t();
    if (d.state.mode === 'gps') return L.tutDoneOutdoor || L.tutDone;
    return d.state.mode === 'indoor' ? (L.tutDoneIndoor || L.tutDone) : (L.tutDonePhone || L.tutDone);
  }

  function getOutdoorTutorialClipKey(step, noRiddle) {
    if (step === 1) return 'tut_s1_outdoor';
    if (step === 2) return 'tut_s2_outdoor';
    if (step === 3) return 'tut_s3_outdoor';
    if (step === 4) return noRiddle ? 'tut_s4_noriddle' : 'tut_s4_outdoor';
    return null;
  }

  function getIndoorOrPhoneTutorialClipKey(step, isIndoor, noRiddle) {
    if (step === 1) return isIndoor ? 'tut_s1_indoor' : 'tut_s1_phone';
    if (step === 2) return 'tut_s2';
    if (step === 3) return isIndoor ? 'tut_s3_indoor' : 'tut_s3_phone';
    if (step === 4) return noRiddle ? 'tut_s4_noriddle' : 'tut_s4';
    return null;
  }

  function computeTutorialStepClipKey(d, step) {
    const noRiddle = !d.isRiddlesActive();
    if (step === 5) return isTutorialAtHome(d) ? 'tut_s5_portal_athome' : 'tut_s5_portal';
    if (d.state.mode === 'gps') return getOutdoorTutorialClipKey(step, noRiddle);
    const isIndoor = d.state.mode === 'indoor' && !d.state.indoorFallbackControls;
    return getIndoorOrPhoneTutorialClipKey(step, isIndoor, noRiddle);
  }

  function computeTutorialDoneClipKey(d) {
    if (d.state.mode === 'gps') return 'tut_done_outdoor';
    return d.state.mode === 'indoor' ? 'tut_done_indoor' : 'tut_done_phone';
  }

  class FlowTutorialController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createFlowTutorialController: deps object is required');
      }
      this.deps = deps;
      this.tutorialPendingMeta = null;
      this.tutorialPendingDue = false;
    }

    tutorialTotalSteps() { return computeTutorialTotalSteps(this.deps); }
    getTutorialStepText(step) { return computeTutorialStepText(this.deps, step); }
    getTutorialDoneText() { return computeTutorialDoneText(this.deps); }
    getTutorialStepClipKey(step) { return computeTutorialStepClipKey(this.deps, step); }
    getTutorialDoneClipKey() { return computeTutorialDoneClipKey(this.deps); }

    setTutorialStep(step, opts = {}) {
      const d = this.deps;
      d.state.tutorialStep = step;
      if (step === 0) {
        d.tutorialCard.classList.add('hidden');
        return;
      }
      const L = d.t();
      d.tutorialCard.classList.remove('hidden');
      d.tutorialStepBadge.textContent = L.tutStepBadge(step, this.tutorialTotalSteps());
      d.tutorialTitle.textContent = L.tutorialTitle;
      const msg = this.getTutorialStepText(step);
      d.tutorialText.textContent = msg;
      const focusedTitle = Boolean(opts && opts.focusTitle && d.tutorialTitle);
      if (focusedTitle) d.focusSafely(d.tutorialTitle);
      if (!(opts && opts.silent)) {
        if (focusedTitle && typeof document !== 'undefined' && document.activeElement === d.tutorialTitle && d.chkSrMode && d.chkSrMode.checked) {
          const devSim = typeof d.getDevSim === 'function' ? d.getDevSim() : null;
          if (devSim) devSim.lastSpokenText = String(msg);
        } else {
          const clipKey = this.getTutorialStepClipKey(step);
          d.speakSystem(msg, true, clipKey ? [clipKey] : null);
        }
      }
    }

    repeatTutorialInstruction() {
      if (this.deps.state.tutorialStep <= 0) return;
      const msg = this.getTutorialStepText(this.deps.state.tutorialStep);
      const clipKey = this.getTutorialStepClipKey(this.deps.state.tutorialStep);
      if (msg) this.deps.speakSystem(msg, true, clipKey ? [clipKey] : null);
    }

    clearTutorialTimer() {
      if (this.deps.state.tutorialTimerId) {
        this.deps.clearSchedTimeout(this.deps.state.tutorialTimerId);
        this.deps.state.tutorialTimerId = null;
      }
    }

    isTutorialPendingDue() {
      return Boolean(this.tutorialPendingDue);
    }

    markTutorialPendingDue() {
      this.tutorialPendingDue = true;
    }

    clearPendingTutorialAction() {
      this.clearTutorialTimer();
      this.deps.state.tutorialPendingAction = null;
      this.tutorialPendingMeta = null;
      this.tutorialPendingDue = false;
    }

    canFlushPendingTutorialAction() {
      const d = this.deps;
      const state = d.state;
      return Boolean(
        state.tutorialStep > 0 &&
        state.tutorialPendingAction &&
        state.running &&
        !d.isBrowsingMenus() &&
        !d.isAudioRecoveryBlocking() &&
        !d.isAudioContextUnavailable() &&
        !d.isPositionConfirmationRequired() &&
        !(typeof document !== 'undefined' && document.hidden)
      );
    }

    flushPendingTutorialActionIfReady() {
      const d = this.deps;
      const state = d.state;
      if (!state.tutorialPendingAction) return false;
      if (!this.tutorialPendingDue && state.tutorialTimerId) return false;
      if (!this.canFlushPendingTutorialAction()) return false;
      const action = state.tutorialPendingAction;
      const meta = this.tutorialPendingMeta;
      this.clearPendingTutorialAction();
      if (action === 'finish') {
        if (state.tutorialStep > 0) {
          this.endTutorial(true, meta && meta.silentDone ? { silentDone: true } : {});
          if (meta && meta.firstDeliveredId && typeof d.playCharacterReaction === 'function') {
            d.playCharacterReaction(meta.firstDeliveredId, 'homecoming', { chainedAfterVoice: true });
          }
        }
        return true;
      }
      if (action === 'step3') {
        if (state.tutorialStep === 2) {
          this.setTutorialStep(3);
          return true;
        }
      }
      return false;
    }

    schedulePendingTutorialAction(action, delayMs, meta = null) {
      const d = this.deps;
      const state = d.state;
      this.clearTutorialTimer();
      state.tutorialPendingAction = action;
      this.tutorialPendingMeta = meta;
      this.tutorialPendingDue = false;
      const fire = () => {
        this.clearTutorialTimer();
        if (state.tutorialPendingAction !== action) return;
        if (state.tutorialStep <= 0 || (action === 'step3' && state.tutorialStep !== 2)) {
          this.clearPendingTutorialAction();
          return;
        }
        this.tutorialPendingDue = true;
        this.flushPendingTutorialActionIfReady();
      };
      state.tutorialTimerId = d.schedTimeout(fire, delayMs);
      return fire;
    }

    endTutorial(completed, opts = {}) {
      const d = this.deps;
      const state = d.state;
      const hadFocus = d.isFocusInside(d.tutorialCard);
      this.clearPendingTutorialAction();
      state.tutorialStep = 0;
      d.tutorialCard.classList.add('hidden');
      state.carriedCreatures = [];
      state.portalAnnouncedNear = false;
      state.om.walkedSinceCatch = 0;
      state.hintsSinceLastCatch = 0;
      state.deferredPortalRespawn = null;
      if (d.portalBanner) d.portalBanner.classList.add('hidden');
      resetTutorialPoseAndSensors(d);
      if (!(opts && opts.skipSpawn)) {
        finalizeTutorialSpawn(this, completed, opts);
      }
      if (d.getTutorialStartedFromPausedSession() && state.running) d.setGameRunning(false);
      d.setTutorialStartedFromPausedSession(false);
      d.syncSessionControlRow();
      d.syncModalIsolation();
      if (hadFocus && !(opts && opts.skipSpawn)) d.restorePlayFocus();
    }

    reset() {
      this.clearPendingTutorialAction();
    }

    dispose() {
      this.reset();
    }
  }

  function resetTutorialPoseAndSensors(d) {
    const state = d.state;
    const indoorPdr = d.getIndoorPdr();
    if (state.mode === 'indoor') {
      const hasValidIndoorPose = Number.isFinite(state.player.x) && Number.isFinite(state.player.y) && Number.isFinite(state.player.heading);
      const indoorTracker = d.getIndoorTracker();
      if (!hasValidIndoorPose) {
        state.player.x = 0; state.player.y = 0; state.player.heading = 0;
        if (indoorTracker) indoorTracker.invalidateReference('invalid_pose');
        d.presentPositionConfirmationUI('invalid_pose');
      } else if (indoorPdr) {
        indoorPdr.clearPendingMotion();
        indoorPdr.headingDeg = state.player.heading;
      }
      d.rearmIndoorSensorWatchdog(d.nowPerf());
      return;
    }
    state.player.x = 0; state.player.y = 0; state.player.heading = 0;
    if (state.mode === 'gps') {
      state.gpsOrigin = null;
      state.gpsOriginAccuracy = Infinity;
      if (state.gpsFilterState) d.GpsNav.resetGpsFilterState(state.gpsFilterState);
    }
    if (indoorPdr) indoorPdr.reset();
  }

  function finalizeTutorialSpawn(ctrl, completed, opts) {
    const d = ctrl.deps;
    const state = d.state;
    state.sessionConfigured = true;
    if (state.running) state.hasStartedOnce = true;
    if (completed) {
      const doneKey = ctrl.getTutorialDoneClipKey();
      if (!(opts && opts.silentDone)) d.speakSystem(ctrl.getTutorialDoneText(), true, doneKey ? [doneKey] : null, true);
    }
    d.spawnParkTargets(!completed, { keepParkCenter: state.mode === 'indoor' });
  }

  function createFlowTutorialController(deps) {
    return new FlowTutorialController(deps);
  }

  const api = { createFlowTutorialController, FlowTutorialController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.FlowTutorial = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

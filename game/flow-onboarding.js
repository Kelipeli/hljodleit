/**
 * @module game/flow-onboarding
 * First-run welcome card, returning/configure start prompt card, indoor radius
 * provisional snapshot/restore, and last-time summary formatters.
 *
 * Extracted in Assignment 8D Wave 3 (ADR-001 flat two-tier UMD layout).
 */
(function (root) {
  'use strict';

  function hasSnapshotIndoorRoom(src) {
    return Boolean(src && src.indoorRoom && src.indoorRoom.widthM >= 1.5 && src.indoorRoom.lengthM >= 1.5);
  }

  function _syncWelcomeTextAndHint(d, L, state) {
    const { $, setTextIfChanged } = d;
    setTextIfChanged($('welcomeTitle'), L.welcomeTitle);
    setTextIfChanged($('welcomeSub'), L.welcomeSub);
    setTextIfChanged($('lblWelcomeLang'), L.lblWelcomeLang);
    setTextIfChanged($('lblWelcomeAge'), L.lblWelcomeAge);
    setTextIfChanged(d.btnWelcomeAgeUnder6, L.welcomeAgeUnder6);
    setTextIfChanged(d.btnWelcomeAge6to12, L.welcomeAge6to12);
    setTextIfChanged(d.btnWelcomeAgeAdult, L.welcomeAgeAdult);
    setTextIfChanged(d.btnWelcomeDone, L.welcomeDoneBtn);
    setTextIfChanged(d.btnWelcomeTutorial, L.welcomeTutorialBtn);
    if (d.btnWelcomeLearn) setTextIfChanged(d.btnWelcomeLearn, L.welcomeLearnBtn);
    setTextIfChanged(d.btnWelcomeTestAudio, L.welcomeTestAudioBtn);
    if (!d.welcomeAgeHint) return;
    const sumMap = {
      under6: L.ageSummaryShortUnder6 || L.ageSummaryUnder6,
      age6to12: L.ageSummaryShort6to12 || L.ageSummary6to12,
      adult: L.ageSummaryShortAdult || L.ageSummaryAdult
    };
    setTextIfChanged(d.welcomeAgeHint, sumMap[state.ageProfile] || sumMap.age6to12);
  }

  function _syncWelcomePressed(d, L, state) {
    const { setTextIfChanged, setAttrIfChanged } = d;
    const pairs = [
      [d.btnWelcomeLangIs, state.lang === 'is'],
      [d.btnWelcomeLangEn, state.lang === 'en'],
      [d.btnWelcomeLangDa, state.lang === 'da'],
      [d.btnWelcomeAgeUnder6, state.ageProfile === 'under6'],
      [d.btnWelcomeAge6to12, state.ageProfile === 'age6to12'],
      [d.btnWelcomeAgeAdult, state.ageProfile === 'adult']
    ];
    for (let i = 0; i < pairs.length; i += 1) {
      if (pairs[i][0]) setAttrIfChanged(pairs[i][0], 'aria-pressed', pairs[i][1] ? 'true' : 'false');
    }
    const srOn = !!(d.chkSrMode && d.chkSrMode.checked);
    if (d.btnWelcomeSr) {
      setTextIfChanged(d.btnWelcomeSr, srOn ? L.welcomeSrOn : L.welcomeSrOff);
      setAttrIfChanged(d.btnWelcomeSr, 'aria-pressed', srOn ? 'true' : 'false');
    }
  }

  function _syncIndoorPromptHeading(d, L, snap, portalOn, isExp, showingReturning, indoorPortalTitle, indoorPortalDesc) {
    if (showingReturning) {
      const returningDesc = (snap.indoorPlayMode === 'room' && hasSnapshotIndoorRoom(snap))
        ? L.startPromptIndoorReturningDescRoom(snap.indoorRoom.widthM.toFixed(1), snap.indoorRoom.lengthM.toFixed(1), portalOn, isExp)
        : L.startPromptIndoorReturningDescRadius((snap.indoorRadiusM || 5.0).toFixed(1), portalOn, isExp);
      d.setTextIfChanged(d.startPromptTitle, L.startPromptIndoorReturningTitle);
      d.setTextIfChanged(d.startPromptDesc, returningDesc);
      return;
    }
    d.setTextIfChanged(d.startPromptTitle, portalOn ? indoorPortalTitle : L.startPromptIndoorTitleCenter);
    d.setTextIfChanged(d.startPromptDesc, portalOn ? indoorPortalDesc : L.startPromptIndoorDescCenter);
  }

  function _syncIndoorPromptViewsAndRadius(d, L, snap, hasPrev, showingReturning, portalOn, indoorPortalBtn, summaryText) {
    if (d.startPromptIndoorReturningView) d.startPromptIndoorReturningView.classList.toggle('hidden', !showingReturning);
    if (d.startPromptIndoorSameWrap) d.startPromptIndoorSameWrap.classList.toggle('hidden', !showingReturning);
    if (d.startPromptIndoorConfigView) d.startPromptIndoorConfigView.classList.toggle('hidden', showingReturning);
    if (d.startPromptIndoorBackWrap) d.startPromptIndoorBackWrap.classList.toggle('hidden', !hasPrev);
    d.setTextIfChanged(d.$('lblStartPromptIndoorRadius'), L.indoorRadiusLabel);
    if (d.btnStartPromptIndoorSame) {
      const usePrevLabel = typeof L.startPromptIndoorUsePreviousBtn === 'function'
        ? L.startPromptIndoorUsePreviousBtn(summaryText)
        : L.startPromptSameBtn(summaryText);
      d.setTextIfChanged(d.btnStartPromptIndoorSame, usePrevLabel);
    }
    if (d.btnStartPromptIndoorChange) d.setTextIfChanged(d.btnStartPromptIndoorChange, L.startPromptIndoorChangeBtn);
    if (d.btnStartPromptIndoorBack) d.setTextIfChanged(d.btnStartPromptIndoorBack, L.startPromptIndoorBackBtn);
    const activeDraftR = d.getStartPromptSnapshot() ? d.getStartPromptDraftRadiusM() : d.state.indoorRadiusM;
    if (d.startPromptIndoorRadius) {
      d.startPromptIndoorRadius.value = activeDraftR.toFixed(1);
      d.setAttrIfChanged(d.startPromptIndoorRadius, 'aria-valuetext', `${activeDraftR.toFixed(1)} m`);
    }
    if (d.startPromptIndoorRadiusVal) d.setTextIfChanged(d.startPromptIndoorRadiusVal, `${activeDraftR.toFixed(1)} m`);
    d.syncIndoorPresetAria(activeDraftR);
    if (d.btnStartPromptIndoorGo) d.setTextIfChanged(d.btnStartPromptIndoorGo, portalOn ? indoorPortalBtn : L.startPromptIndoorBtnCenter);
    if (d.btnStartPromptMapRoom) d.setTextIfChanged(d.btnStartPromptMapRoom, L.startPromptMapRoomBtn);
  }

  class FlowOnboardingController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createFlowOnboardingController: deps object is required');
      }
      this.deps = deps;
    }

    syncWelcomeCard() {
      const d = this.deps;
      const { state, welcomeCard } = d;
      if (!welcomeCard) return;
      const show = !state.onboardingDone && state.tutorialStep === 0 && !state.running;
      if (typeof document !== 'undefined' && document.body && document.body.classList) {
        document.body.classList.toggle('first-run', show);
      }
      welcomeCard.classList.toggle('hidden', !show);
      if (!show) return;
      const L = d.t();
      _syncWelcomeTextAndHint(d, L, state);
      _syncWelcomePressed(d, L, state);
    }

    dismissWelcomeCard(restoreFocus = false) {
      const d = this.deps;
      if (!d.state.onboardingDone) {
        d.state.onboardingDone = true;
        if (typeof d.savePrefs === 'function') d.savePrefs();
      }
      if (d.welcomeCard) d.welcomeCard.classList.add('hidden');
      if (typeof document !== 'undefined' && document.body && document.body.classList) {
        document.body.classList.remove('first-run');
      }
      d.syncModalIsolation();
      if (restoreFocus) d.restorePlayFocus();
    }

    reopenWelcomeCard() {
      const d = this.deps;
      if (d.state.activeRiddle || d.state.activeMovement) {
        d.speakSystem(d.t().msgFinishEncounterFirst, true);
        return false;
      }
      if (d.state.running) d.setGameRunning(false, false);
      d.state.onboardingDone = false;
      d.savePrefs();
      d.switchTab('play', false);
      d.setQuickDrawerOpen(false, 'none');
      this.syncWelcomeCard();
      d.syncModalIsolation();
      const titleEl = d.$('welcomeTitle');
      if (titleEl) d.focusSafely(titleEl);
      return true;
    }

    getOutdoorLastTimeSummary(L) {
      const d = this.deps;
      const state = d.state;
      const activePackKey = state.osm.preset || state.osm.autoOfflinePack || '';
      const packMap = d.getOfflinePresetMap(activePackKey);
      const packTag = packMap && packMap.name ? ` (${packMap.name})` : '';
      const sp = d.getOutdoorSpawnRange();
      const distTag = sp.exact ? `${sp.minM} m` : `${sp.minM}–${sp.maxM} m`;
      if (state.outdoorAreaMode === 'custom') {
        const zName = state.customZone && state.customZone.activeZone ? state.customZone.activeZone.name : '';
        return `${L.lastOutdoorCustom(zName)} • ${distTag}`;
      }
      if (state.outdoorAreaMode === 'linear') {
        const rName = state.linearRoute && state.linearRoute.activeRoute ? state.linearRoute.activeRoute.name : '';
        return `${L.lastOutdoorLinear(rName)}${packTag} • ${distTag}`;
      }
      if (state.outdoorAreaMode === 'area') return `${L.lastOutdoorArea}${packTag} • ${distTag}`;
      return `${L.lastOutdoorRadius(state.playRadiusM || 35)}${packTag} • ${distTag}`;
    }

    hasSnapshotIndoorRoom(src) {
      return hasSnapshotIndoorRoom(src);
    }

    getIndoorLastTimeSummary(L, source) {
      const d = this.deps;
      const snap = d.getStartPromptSnapshot();
      const src = source || (d.startPromptCard && !d.startPromptCard.classList.contains('hidden') && snap ? snap : d.state);
      if (src.indoorPlayMode === 'room' && hasSnapshotIndoorRoom(src)) {
        return L.lastIndoorRoom(src.indoorRoom.widthM.toFixed(1), src.indoorRoom.lengthM.toFixed(1));
      }
      return L.lastIndoorRadius((src.indoorRadiusM || 5.0).toFixed(1));
    }

    syncStartPromptIndoor(L) {
      const d = this.deps;
      const state = d.state;
      const portalOn = d.isHomePortalActive();
      const isExp = state.toneStyle === 'explorer';
      const snap = d.getStartPromptSnapshot() || state;
      const hasPrev = d.hasSnapshotPreviousIndoorArea(snap);
      if (!hasPrev && d.getStartPromptIndoorView() === 'returning') d.setStartPromptIndoorView('configure');
      const showingReturning = hasPrev && d.getStartPromptIndoorView() === 'returning';
      const indoorPortalTitle = isExp && L.explorerStartPromptIndoorTitlePortal ? L.explorerStartPromptIndoorTitlePortal : L.startPromptIndoorTitlePortal;
      const indoorPortalDesc = isExp && L.explorerStartPromptIndoorDescPortal ? L.explorerStartPromptIndoorDescPortal : L.startPromptIndoorDescPortal;
      const indoorPortalBtn = isExp && L.explorerStartPromptIndoorBtnPortal ? L.explorerStartPromptIndoorBtnPortal : L.startPromptIndoorBtnPortal;

      _syncIndoorPromptHeading(d, L, snap, portalOn, isExp, showingReturning, indoorPortalTitle, indoorPortalDesc);
      const summaryText = d.btnStartPromptIndoorSame ? this.getIndoorLastTimeSummary(L, snap) : '';
      _syncIndoorPromptViewsAndRadius(d, L, snap, hasPrev, showingReturning, portalOn, indoorPortalBtn, summaryText);
    }

    syncStartPromptOutdoor(L) {
      const d = this.deps;
      const state = d.state;
      d.setTextIfChanged(d.startPromptTitle, L.startPromptOutdoorTitle);
      d.setTextIfChanged(d.startPromptDesc, L.startPromptOutdoorDesc);
      d.setTextIfChanged(d.$('lblStartPromptOutdoorRadius'), L.radiusGroup);
      const outdoorSummary = this.getOutdoorLastTimeSummary(L);
      const hasCustomOutdoorSetup = Boolean(state.hasPlayedOutdoorBefore || (!state.osm.autoOfflinePack && state.outdoorAreaMode !== 'radius') || state.osm.preset);
      if (d.startPromptOutdoorSummary) d.setTextIfChanged(d.startPromptOutdoorSummary, L.startPromptOutdoorSummary(outdoorSummary));
      const row = d.$('startPromptOutdoorRadiusRow');
      if (row) row.classList.toggle('hidden', state.outdoorAreaMode !== 'radius');
      if (d.startPromptOutdoorRadius) {
        d.startPromptOutdoorRadius.value = String(state.playRadiusM || 35);
        d.setAttrIfChanged(d.startPromptOutdoorRadius, 'aria-valuetext', `${state.playRadiusM || 35} m`);
      }
      if (d.startPromptOutdoorRadiusVal) d.setTextIfChanged(d.startPromptOutdoorRadiusVal, `${state.playRadiusM || 35} m`);
      if (d.startPromptSameWrap) d.startPromptSameWrap.classList.toggle('hidden', !hasCustomOutdoorSetup);
      if (d.btnStartPromptSame) {
        const primaryLabel = (!state.hasPlayedOutdoorBefore && typeof L.startPromptCurrentBtn === 'function')
          ? L.startPromptCurrentBtn(outdoorSummary)
          : L.startPromptSameBtn(outdoorSummary);
        d.setTextIfChanged(d.btnStartPromptSame, primaryLabel);
      }
      if (d.btnStartPromptOsmArea) d.setTextIfChanged(d.btnStartPromptOsmArea, L.startPromptOsmAreaBtn);
      if (d.btnStartPromptRadius) d.setTextIfChanged(d.btnStartPromptRadius, L.startPromptRadiusBtn(state.playRadiusM || 35));
      if (d.btnStartPromptArea) d.setTextIfChanged(d.btnStartPromptArea, L.startPromptAreaBtn);
      if (d.btnStartPromptLinear) d.setTextIfChanged(d.btnStartPromptLinear, L.startPromptLinearBtn);
      if (d.btnStartPromptCustomize) d.setTextIfChanged(d.btnStartPromptCustomize, L.startPromptCustomizeBtn);
    }

    syncStartPromptCard() {
      const d = this.deps;
      if (!d.startPromptCard) return;
      const L = d.t();
      d.setAttrIfChanged(d.startPromptCard, 'aria-label', L.startPromptAria);
      if (d.btnStartPromptCancel) d.setTextIfChanged(d.btnStartPromptCancel, L.startPromptCancelBtn);
      const isIndoor = d.state.mode === 'indoor';
      if (d.startPromptIndoorPane) d.startPromptIndoorPane.classList.toggle('hidden', !isIndoor);
      if (d.startPromptOutdoorPane) d.startPromptOutdoorPane.classList.toggle('hidden', isIndoor);
      if (isIndoor) this.syncStartPromptIndoor(L);
      else this.syncStartPromptOutdoor(L);
    }

    openStartPrompt(opts = {}) {
      const d = this.deps;
      d.ensureAudioRunning();
      this.dismissWelcomeCard(false);
      d.setQuickDrawerOpen(false, 'none');
      if (!d.startPromptCard) {
        d.setGameRunning(true, false);
        return;
      }
      const snap = d.captureStartPromptSnapshot();
      d.setStartPromptSnapshot(snap);
      d.setStartPromptDraftRadiusM(snap.indoorRadiusM);
      const hasPrev = d.hasSnapshotPreviousIndoorArea(snap);
      d.setStartPromptIndoorView((opts && opts.initialIndoorView === 'configure') ? 'configure' : (hasPrev ? 'returning' : 'configure'));
      d.startPromptCard.classList.remove('hidden');
      this.syncStartPromptCard();
      d.syncModalIsolation();
      const focusTarget = (opts && opts.focusEl) ? opts.focusEl : d.startPromptTitle;
      if (focusTarget) d.focusSafely(focusTarget);
      if (opts && opts.initialAnnouncement) d.speakSystem(opts.initialAnnouncement, true);
      else if (!(opts && opts.silent)) d.announceStartPromptHeading();
    }

    closeStartPrompt(restoreFocus = false, opts = {}) {
      const d = this.deps;
      if (!d.startPromptCard || d.startPromptCard.classList.contains('hidden')) return;
      const snap = d.getStartPromptSnapshot();
      if (opts && opts.cancelled && snap) {
        d.restoreIndoorFromSnapshot();
        d.state.playRadiusM = snap.playRadiusM;
        d.state.outdoorAreaMode = snap.outdoorAreaMode;
        if (d.radiusSlider) d.radiusSlider.value = String(d.state.playRadiusM);
        if (d.radiusVal) d.setTextIfChanged(d.radiusVal, `${d.state.playRadiusM} m`);
        if (d.outdoorAreaModeSelect) d.outdoorAreaModeSelect.value = d.state.outdoorAreaMode;
        d.syncSliderAria();
        d.renderUI(undefined, true);
      }
      d.setStartPromptSnapshot(null);
      d.startPromptCard.classList.add('hidden');
      d.syncModalIsolation();
      if (restoreFocus && d.btnStart) d.focusSafely(d.btnStart);
    }

    reset() {}
    dispose() { this.reset(); }
  }

  function createFlowOnboardingController(deps) {
    return new FlowOnboardingController(deps);
  }

  const api = { createFlowOnboardingController, FlowOnboardingController, hasSnapshotIndoorRoom };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.FlowOnboarding = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

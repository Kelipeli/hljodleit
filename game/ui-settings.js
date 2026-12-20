/**
 * @module game/ui-settings
 * Age profile presets (preserving explicit personal stride), display/CVI visibility,
 * radar peek, main tab switching, storage wrappers, theme flags, and savePrefs().
 *
 * Extracted in Assignment 8D Wave 2 (ADR-001 flat two-tier UMD layout).
 * Note: loadPrefs() intentionally remains in game/app.js so frozen
 * whole-game-lab-8c1/contract-validator.js continues extracting every p.<key>.
 */
(function (root) {
  'use strict';

  function createUiSettingsController(deps) {
    if (!deps || typeof deps !== 'object') {
      throw new Error('createUiSettingsController: deps object is required');
    }
    const {
      $, state, storage, t, HELP_CONTENT,
      ageProfileSelect, chkAmbientBreeze, chkAutoAnnounce, chkCalmMode,
      chkComputerControls, chkCviFocus, chkFocusDuck, chkFocusSparkle,
      chkHeadShadow, chkHighContrast, chkHomeAnchor, chkModeIndoor, chkModeOutdoor,
      chkRiddlesEnabled, chkShakeGreet, chkShowCreatures, chkShowHud, chkShowRadar,
      chkShowStats, chkSpeech, chkSrMode, chkStepSounds, creatureList,
      diffSelect, dirStyleSelect, displayModeSelect, distStyleSelect, levelHud,
      panelCollection, panelPlay, panelSettings, phoneSimPad, pillModeIndoor,
      pillModeOutdoor, radarCard, simControls, soundHistory, statsGrid,
      stepSensSelect, strideProfileSelect, strideSlider, strideVal,
      tabCollection, tabPlay, tabSettings, visualSubTogglesWrap, volSlider,
      applyDisplayVisibilityHook, cancelStrideCalibration, clearSchedTimeout,
      closeMovementChallenge, closeRiddle, drawRadar, flushPendingLogs,
      flushPendingTutorialActionIfReady, focusSafely, getActiveLevelRules,
      getLevelForScore, hasActiveIndoorRoom, isFocusInside, isHomePortalActive,
      isPortalDeliveryPending, renderCollection, renderLevelRules, renderRoutes,
      renderSafeSpots, renderUI, restorePlayFocus, schedTimeout, scheduleRespawn,
      setAttrIfChanged, setQuickDrawerOpen, setTextIfChanged, spawnParkTargets,
      speakSystem, stopAllTargetSfxSources, stopAllVoice, stopFairytaleChorus,
      syncOutdoorModeUI, syncQuickDrawerMode, syncSliderAria, syncWelcomeCard,
      updateAgeProfileSummary, updateGpsStatusUI, updateIndoorSensorStatus,
      updateOsmStatusUI, updateSummaryBox
    } = deps;

    const OSM_CACHE_KEY = storage.KEYS.OSM_CACHE;
    const PREFS_SCHEMA_VERSION = storage.PREFS_SCHEMA_VERSION;

    function applyUnder6Profile(keepActivePersonalStride) {
      state.dirStyle = 'simple';
      state.distStyle = 'words';
      state.difficulty = 'easy';
      if (!state.riddlesExplicitUserSet) state.riddlesUserOverride = null;
      if (chkRiddlesEnabled) chkRiddlesEnabled.checked = false;
      if (state.activeRiddle && typeof closeRiddle === 'function') closeRiddle();
      if (chkCalmMode) chkCalmMode.checked = true;
      if (state.activeMovement && !state.activeMovement.challenge.calmSafe) closeMovementChallenge();
      if (!keepActivePersonalStride) {
        state.strideProfile = 'under6';
        state.strideM = 0.38;
        state.strideActiveSource = 'age_default';
      }
      state.indoorStepSens = 'light';
      state.outdoorSpawnMinM = 8;
      state.outdoorSpawnMaxM = 15;
      state.level = Math.max(1, Math.floor((state.starTokens || 0) / 3) + 1);
    }

    function applyAdultProfile(keepActivePersonalStride) {
      state.dirStyle = 'clock';
      state.distStyle = 'meters';
      state.difficulty = 'medium';
      if (state.riddlesExplicitUserSet && state.riddlesUserOverride === 'off') {
        if (chkRiddlesEnabled) chkRiddlesEnabled.checked = false;
      } else {
        state.riddlesUserOverride = 'on';
        if (chkRiddlesEnabled) chkRiddlesEnabled.checked = true;
      }
      if (chkCalmMode) chkCalmMode.checked = false;
      if (!keepActivePersonalStride) {
        state.strideProfile = 'adult';
        state.strideM = 0.66;
        state.strideActiveSource = 'age_default';
      }
      state.indoorStepSens = 'medium';
      state.outdoorSpawnMinM = 15;
      state.outdoorSpawnMaxM = 30;
      if (typeof getLevelForScore === 'function') state.level = getLevelForScore(state.score);
    }

    function applyChild6to12Profile(keepActivePersonalStride) {
      state.dirStyle = 'clock';
      state.distStyle = 'meters';
      state.difficulty = 'easy';
      if (typeof getLevelForScore === 'function') state.level = getLevelForScore(state.score);
      if (state.riddlesExplicitUserSet && state.riddlesUserOverride === 'off') {
        if (chkRiddlesEnabled) chkRiddlesEnabled.checked = false;
      } else if (state.riddlesExplicitUserSet && state.riddlesUserOverride === 'on') {
        if (chkRiddlesEnabled) chkRiddlesEnabled.checked = true;
      } else {
        state.riddlesUserOverride = null;
        if (chkRiddlesEnabled) chkRiddlesEnabled.checked = state.level >= 2;
      }
      if (chkCalmMode) chkCalmMode.checked = false;
      if (!keepActivePersonalStride) {
        state.strideProfile = 'child_older';
        state.strideM = 0.52;
        state.strideActiveSource = 'age_default';
      }
      state.indoorStepSens = 'medium';
      state.outdoorSpawnMinM = 15;
      state.outdoorSpawnMaxM = 30;
    }

    function syncAgeProfileControls() {
      if (dirStyleSelect) dirStyleSelect.value = state.dirStyle;
      if (distStyleSelect) distStyleSelect.value = state.distStyle;
      if (diffSelect) diffSelect.value = state.difficulty;
      if (strideProfileSelect) strideProfileSelect.value = state.strideProfile;
      if (strideSlider) strideSlider.value = state.strideM.toFixed(2);
      if (strideVal) strideVal.textContent = `${state.strideM.toFixed(2)} m`;
      if (stepSensSelect) stepSensSelect.value = state.indoorStepSens;
    }

    function flushDeferredPortalRespawn() {
      if (!state.deferredPortalRespawn || isPortalDeliveryPending() || state.tutorialStep !== 0) return;
      const def = state.deferredPortalRespawn;
      state.deferredPortalRespawn = null;
      const activeLeft = state.targets.filter((tg) => !tg.found).length;
      if (def.spawnFullWave) {
        spawnParkTargets(false, { keepBanner: state.levelBannerOpen, keepParkCenter: isHomePortalActive() });
      } else if (activeLeft + state.pendingRespawns.length < getActiveLevelRules().maxActive) {
        scheduleRespawn(Math.min(1.5, def.delaySec || 1.5), 'catch', def.avoidArchId);
      }
    }

    function applyAgeProfile(profile, opts = { save: true }) {
      const valid = ['under6', 'age6to12', 'adult'].includes(profile) ? profile : 'age6to12';
      state.ageProfile = valid;
      if (ageProfileSelect) ageProfileSelect.value = valid;

      const keepActivePersonalStride = (
        (state.strideActiveSource === 'calibrated' || state.strideActiveSource === 'manual') &&
        Number.isFinite(state.personalStrideM)
      );

      if (valid === 'under6') applyUnder6Profile(keepActivePersonalStride);
      else if (valid === 'adult') applyAdultProfile(keepActivePersonalStride);
      else applyChild6to12Profile(keepActivePersonalStride);

      syncAgeProfileControls();
      updateAgeProfileSummary();
      if (typeof syncOutdoorModeUI === 'function') syncOutdoorModeUI();
      if (typeof syncWelcomeCard === 'function') syncWelcomeCard();
      if (typeof syncSliderAria === 'function') syncSliderAria();
      if (typeof applyDisplayVisibility === 'function') applyDisplayVisibility();
      if (typeof renderUI === 'function') renderUI(undefined, true);
      flushDeferredPortalRespawn();
      if (opts && opts.save && typeof savePrefs === 'function') savePrefs();
    }

  function syncModeCheckboxes() {
    const isIndoor = state.mode === 'indoor';
    const isOutdoor = state.mode === 'gps';
    const notice = $('simulationModeNotice');
    if (notice) {
      notice.hidden = state.mode !== 'sim';
      setTextIfChanged(notice, HELP_CONTENT[state.lang].simulation);
    }
    if (chkModeIndoor) chkModeIndoor.checked = isIndoor;
    if (chkModeOutdoor) chkModeOutdoor.checked = isOutdoor;
    if (pillModeIndoor) pillModeIndoor.classList.toggle('active', isIndoor);
    if (pillModeOutdoor) pillModeOutdoor.classList.toggle('active', isOutdoor);
    syncQuickDrawerMode();
  }

  function cancelRadarPeek() {
    if (state.radarPeekTimerId) {
      clearSchedTimeout(state.radarPeekTimerId);
      state.radarPeekTimerId = null;
    }
    if (state.radarPeekActive) {
      state.radarPeekActive = false;
      if (radarCard) radarCard.classList.toggle('hidden', !state.showRadar);
    }
  }

  function triggerRadarPeek() {
    if (state.showRadar) return;
    if (state.radarPeekTimerId) clearSchedTimeout(state.radarPeekTimerId);
    state.radarPeekActive = true;
    if (radarCard) radarCard.classList.remove('hidden');
    if (typeof drawRadar === 'function') drawRadar();
    speakSystem(t().msgRadarPeek, false, null, true);
    state.radarPeekTimerId = schedTimeout(() => {
      state.radarPeekTimerId = null;
      state.radarPeekActive = false;
      if (radarCard) radarCard.classList.toggle('hidden', !state.showRadar);
    }, 2500);
  }

  function applyDisplayVisibility() {
    if (state.showRadar) cancelRadarPeek();
    const showCviSimControls = Boolean(state.cviFocus && state.running && (state.mode === 'sim' || (state.mode === 'indoor' && !!state.indoorFallbackControls)));
    const showIndoorFallbackOnly = Boolean(state.mode === 'indoor' && state.indoorFallbackControls);
    const showPhonePad = !showCviSimControls && (state.mode === 'sim' || (showIndoorFallbackOnly && !state.showComputerControls));
    const showCompCard = Boolean(state.showComputerControls || showCviSimControls);
    const hideRadarForCvi = Boolean(state.cviFocus && state.running);
    if (radarCard) radarCard.classList.toggle('hidden', hideRadarForCvi || !(state.showRadar || state.radarPeekActive));
    const radarPeekWrap = $('btnRadarPeekWrap');
    if (radarPeekWrap) radarPeekWrap.classList.toggle('hidden', !!state.showRadar);
    if (levelHud) levelHud.classList.toggle('hidden', !state.showHud);
    if (statsGrid) statsGrid.classList.toggle('hidden', !state.showStats);
    if (creatureList) creatureList.classList.toggle('hidden', !state.showCreatures);
    if (phoneSimPad) phoneSimPad.classList.toggle('hidden', !showPhonePad);
    if (simControls) simControls.classList.toggle('hidden', !showCompCard);
    const homeCheckWrap = $('btnHomeCheckInPlayWrap');
    const gameStartedOrRunning = Boolean(state.running || state.hasStartedOnce);
    if (homeCheckWrap) homeCheckWrap.classList.toggle('hidden', state.mode !== 'indoor' || !gameStartedOrRunning);
    const callHomeWrap = $('btnCallHomeWrap');
    if (callHomeWrap) callHomeWrap.classList.toggle('hidden', !gameStartedOrRunning);
    const whatHeardWrap = $('btnWhatDidIHearWrap');
    if (whatHeardWrap) whatHeardWrap.classList.toggle('hidden', state.running || soundHistory.length === 0);
    const beckonWrap = $('btnBeckonWrap');
    if (beckonWrap) beckonWrap.classList.toggle('hidden', state.mode !== 'indoor' && !(chkCalmMode && chkCalmMode.checked));
    if (displayModeSelect) displayModeSelect.value = state.displayMode;
    if (visualSubTogglesWrap) visualSubTogglesWrap.classList.toggle('hidden', state.displayMode !== 'visual');
    if (chkComputerControls) chkComputerControls.checked = !!state.showComputerControls;
    if (chkShowRadar) chkShowRadar.checked = !!state.showRadar;
    if (chkShowHud) chkShowHud.checked = !!state.showHud;
    if (chkShowStats) chkShowStats.checked = !!state.showStats;
    if (chkShowCreatures) chkShowCreatures.checked = !!state.showCreatures;
    if (chkCviFocus) chkCviFocus.checked = !!state.cviFocus;
    syncModeCheckboxes();
    if (typeof applyThemeFlags === 'function') applyThemeFlags();
  }

  function switchTab(tabName, moveFocus = false) {
    const valid = ['play', 'collection', 'settings'];
    const target = valid.includes(tabName) ? tabName : 'play';
    if (state.activeTab === target && !moveFocus && !(target !== 'play' && state.quickDrawerOpen)) return;
    const leavingCollection = state.activeTab === 'collection' && target !== 'collection';
    state.activeTab = target;
    state.settingsOpen = (target === 'settings');
    state.collectionOpen = (target === 'collection');
    if (target !== 'play' && state.quickDrawerOpen) setQuickDrawerOpen(false, 'none');
    if (target !== 'play') {
      cancelRadarPeek();
      stopAllTargetSfxSources();
      if (state.running || state.activeRiddle || state.activeMovement) stopAllVoice();
    }
    if (target !== 'settings') cancelStrideCalibration(false);

    if (leavingCollection || target !== 'collection') {
      if (state.collectionPreviewTimerId) {
        clearSchedTimeout(state.collectionPreviewTimerId);
        state.collectionPreviewTimerId = null;
      }
      if (state.collectionPreviewPlaying) {
        stopAllVoice();
      }
      if (typeof stopFairytaleChorus === 'function') stopFairytaleChorus();
    }

    const pairs = [
      ['play', tabPlay, panelPlay],
      ['collection', tabCollection, panelCollection],
      ['settings', tabSettings, panelSettings]
    ];
    const focusWasInHiddenPanel = pairs.some(([name, , panelEl]) => name !== target && isFocusInside(panelEl));
    let activeTabEl = null;
    pairs.forEach(([name, tabEl, panelEl]) => {
      const active = name === target;
      if (tabEl) {
        setAttrIfChanged(tabEl, 'aria-selected', active ? 'true' : 'false');
        const nextTabIdx = active ? 0 : -1;
        if (tabEl.tabIndex !== nextTabIdx) tabEl.tabIndex = nextTabIdx;
        if (active) activeTabEl = tabEl;
        if (active && moveFocus) focusSafely(tabEl);
      }
      if (panelEl && panelEl.hidden !== !active) panelEl.hidden = !active;
    });

    if (target === 'collection') {
      if (typeof renderCollection === 'function') renderCollection();
    } else if (target === 'settings') {
      if (typeof flushPendingLogs === 'function') flushPendingLogs();
      if (typeof updateSummaryBox === 'function') updateSummaryBox();
      if (typeof renderLevelRules === 'function') renderLevelRules();
      if (typeof renderRoutes === 'function') renderRoutes();
      if (typeof renderSafeSpots === 'function') renderSafeSpots();
      if (typeof updateOsmStatusUI === 'function') updateOsmStatusUI();
      if (typeof updateGpsStatusUI === 'function') updateGpsStatusUI();
      if (typeof updateIndoorSensorStatus === 'function') updateIndoorSensorStatus(true);
    } else {
      flushPendingTutorialActionIfReady();
      if (typeof renderUI === 'function') renderUI(undefined, true);
    }

    if (!moveFocus && focusWasInHiddenPanel) {
      if (target === 'play') restorePlayFocus();
      else if (activeTabEl) focusSafely(activeTabEl);
    }
  }

    function loadUsedMovementIds() { return storage.loadUsedMovementIds(); }
    function saveUsedMovementIds() { storage.saveUsedMovementIds(state.usedMovementIds); }
    function loadUsedRiddleKeys() { return storage.loadUsedRiddleKeys(); }
    function saveUsedRiddleKeys() { storage.saveUsedRiddleKeys(state.usedRiddleKeys); }
    function loadScoreRecord() { return storage.loadScoreRecord(); }
    function saveScoreRecord(score, level, opts) { return storage.saveScoreRecord(score, level, state.starTokens, opts); }

  function savePrefs() {
    storage.savePrefsRaw({
      prefsVersion: PREFS_SCHEMA_VERSION,
      lang: state.lang,
        difficulty: state.difficulty,
        playRadiusM: state.playRadiusM,
        outdoorAreaMode: state.outdoorAreaMode,
        indoorPlayMode: state.indoorPlayMode,
        hasPlayedIndoorBefore: !!state.hasPlayedIndoorBefore,
        introHuntCompleted: !!state.introHuntCompleted,
        savedIndoorRoom: hasActiveIndoorRoom()
          ? { name: state.indoorRoom.name || '', widthM: state.indoorRoom.widthM, lengthM: state.indoorRoom.lengthM }
          : null,
        hasPlayedOutdoorBefore: !!state.hasPlayedOutdoorBefore,
        activeCustomZoneId: state.customZone ? state.customZone.activeZoneId : null,
        activeLinearRouteId: state.linearRoute ? state.linearRoute.activeRouteId : null,
        linearTurnAngleDeg: state.linearRoute ? state.linearRoute.turnAngleDeg : 25,
        outdoorSpawnMinM: state.outdoorSpawnMinM,
        outdoorSpawnMaxM: state.outdoorSpawnMaxM,
        walkGoalCount: state.walkGoalCount,
        activeCountPref: state.activeCountPref,
        dirStyle: state.dirStyle,
        distStyle: state.distStyle,
        headingMode: state.headingMode,
        headsetMode: state.headsetMode,
        riddlesUserOverride: state.riddlesUserOverride,
        movementChallengesEnabled: state.movementChallengesEnabled,
        homePortalOverride: state.homePortalOverride,
        calmMode: chkCalmMode.checked,
        focusDuck: chkFocusDuck.checked,
        highContrast: chkHighContrast.checked,
        cviFocus: !!state.cviFocus,
        toneStyle: state.toneStyle,
        volume: parseFloat(volSlider.value),
        srMode: chkSrMode.checked,
        homeAnchor: chkHomeAnchor.checked,
        ambientBreeze: Boolean(chkAmbientBreeze && chkAmbientBreeze.checked),
        stepSounds: chkStepSounds.checked,
        shakeGreet: chkShakeGreet.checked,
        headShadow: chkHeadShadow.checked,
        autoAnnounce: chkAutoAnnounce.checked,
        focusSparkle: chkFocusSparkle.checked,
        speech: chkSpeech.checked,
        strideM: state.strideM,
        strideProfile: state.strideProfile,
        personalStrideM: Number.isFinite(state.personalStrideM) ? state.personalStrideM : null,
        personalSwingRef: Number.isFinite(state.personalSwingRef) ? state.personalSwingRef : null,
        personalStrideSource: state.personalStrideSource || null,
        strideActiveSource: state.strideActiveSource || 'age_default',
        adaptiveStride: state.adaptiveStride,
        indoorRadiusM: state.indoorRadiusM,
        indoorCatchRadiusM: state.indoorCatchRadiusM,
        jumpLureM: state.jumpLureM,
        indoorStepSens: state.indoorStepSens,
        ageProfile: state.ageProfile,
        indoorStepTick: state.indoorStepTick,
        indoorHeadingMode: state.indoorHeadingMode,
        displayMode: state.displayMode,
        showRadar: state.showRadar,
        showHud: state.showHud,
        showStats: state.showStats,
        showCreatures: state.showCreatures,
        showComputerControls: state.showComputerControls,
        simTurnStepDeg: state.simTurnStepDeg,
        safeSpots: state.safeSpots,
        osmMode: state.osm.mode,
        autoFlippedPathsOnly: !!state.osm.autoFlippedPathsOnly,
        avoidStairs: state.osm.avoidStairs,
        osmPreset: state.osm.preset,
        onboardingDone: !!state.onboardingDone
    });
  }

  function applyThemeFlags() {
    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      document.body.classList.toggle('high-contrast', !!chkHighContrast.checked);
    }
  }

    function reset() {
      cancelRadarPeek();
    }

    function dispose() {
      reset();
    }

    return {
      OSM_CACHE_KEY,
      PREFS_SCHEMA_VERSION,
      applyAgeProfile,
      syncModeCheckboxes,
      cancelRadarPeek,
      triggerRadarPeek,
      applyDisplayVisibility,
      switchTab,
      loadUsedMovementIds,
      saveUsedMovementIds,
      loadUsedRiddleKeys,
      saveUsedRiddleKeys,
      loadScoreRecord,
      saveScoreRecord,
      savePrefs,
      applyThemeFlags,
      reset,
      dispose
    };
  }

  const api = { createUiSettingsController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.UiSettings = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

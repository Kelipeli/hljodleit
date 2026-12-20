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

  function _applyUnder6Profile(_c, keepActivePersonalStride) {
      _c.deps.state.dirStyle = 'simple';
      _c.deps.state.distStyle = 'words';
      _c.deps.state.difficulty = 'easy';
      if (!_c.deps.state.riddlesExplicitUserSet) _c.deps.state.riddlesUserOverride = null;
      if (_c.deps.chkRiddlesEnabled) _c.deps.chkRiddlesEnabled.checked = false;
      if (_c.deps.state.activeRiddle && typeof _c.deps.closeRiddle === 'function') _c.deps.closeRiddle();
      if (_c.deps.chkCalmMode) _c.deps.chkCalmMode.checked = true;
      if (_c.deps.state.activeMovement && !_c.deps.state.activeMovement.challenge.calmSafe) _c.deps.closeMovementChallenge();
      if (!keepActivePersonalStride) {
        _c.deps.state.strideProfile = 'under6';
        _c.deps.state.strideM = 0.38;
        _c.deps.state.strideActiveSource = 'age_default';
      }
      _c.deps.state.indoorStepSens = 'light';
      _c.deps.state.outdoorSpawnMinM = 8;
      _c.deps.state.outdoorSpawnMaxM = 15;
      _c.deps.state.level = Math.max(1, Math.floor((_c.deps.state.starTokens || 0) / 3) + 1);
    }

  function _applyAdultProfile(_c, keepActivePersonalStride) {
      _c.deps.state.dirStyle = 'clock';
      _c.deps.state.distStyle = 'meters';
      _c.deps.state.difficulty = 'medium';
      if (_c.deps.state.riddlesExplicitUserSet && _c.deps.state.riddlesUserOverride === 'off') {
        if (_c.deps.chkRiddlesEnabled) _c.deps.chkRiddlesEnabled.checked = false;
      } else {
        _c.deps.state.riddlesUserOverride = 'on';
        if (_c.deps.chkRiddlesEnabled) _c.deps.chkRiddlesEnabled.checked = true;
      }
      if (_c.deps.chkCalmMode) _c.deps.chkCalmMode.checked = false;
      if (!keepActivePersonalStride) {
        _c.deps.state.strideProfile = 'adult';
        _c.deps.state.strideM = 0.66;
        _c.deps.state.strideActiveSource = 'age_default';
      }
      _c.deps.state.indoorStepSens = 'medium';
      _c.deps.state.outdoorSpawnMinM = 15;
      _c.deps.state.outdoorSpawnMaxM = 30;
      if (typeof _c.deps.getLevelForScore === 'function') _c.deps.state.level = _c.deps.getLevelForScore(_c.deps.state.score);
    }

  function _applyChild6to12Profile(_c, keepActivePersonalStride) {
      _c.deps.state.dirStyle = 'clock';
      _c.deps.state.distStyle = 'meters';
      _c.deps.state.difficulty = 'easy';
      if (typeof _c.deps.getLevelForScore === 'function') _c.deps.state.level = _c.deps.getLevelForScore(_c.deps.state.score);
      if (_c.deps.state.riddlesExplicitUserSet && _c.deps.state.riddlesUserOverride === 'off') {
        if (_c.deps.chkRiddlesEnabled) _c.deps.chkRiddlesEnabled.checked = false;
      } else if (_c.deps.state.riddlesExplicitUserSet && _c.deps.state.riddlesUserOverride === 'on') {
        if (_c.deps.chkRiddlesEnabled) _c.deps.chkRiddlesEnabled.checked = true;
      } else {
        _c.deps.state.riddlesUserOverride = null;
        if (_c.deps.chkRiddlesEnabled) _c.deps.chkRiddlesEnabled.checked = _c.deps.state.level >= 2;
      }
      if (_c.deps.chkCalmMode) _c.deps.chkCalmMode.checked = false;
      if (!keepActivePersonalStride) {
        _c.deps.state.strideProfile = 'child_older';
        _c.deps.state.strideM = 0.52;
        _c.deps.state.strideActiveSource = 'age_default';
      }
      _c.deps.state.indoorStepSens = 'medium';
      _c.deps.state.outdoorSpawnMinM = 15;
      _c.deps.state.outdoorSpawnMaxM = 30;
    }

  function _syncAgeProfileControls(_c) {
      if (_c.deps.dirStyleSelect) _c.deps.dirStyleSelect.value = _c.deps.state.dirStyle;
      if (_c.deps.distStyleSelect) _c.deps.distStyleSelect.value = _c.deps.state.distStyle;
      if (_c.deps.diffSelect) _c.deps.diffSelect.value = _c.deps.state.difficulty;
      if (_c.deps.strideProfileSelect) _c.deps.strideProfileSelect.value = _c.deps.state.strideProfile;
      if (_c.deps.strideSlider) _c.deps.strideSlider.value = _c.deps.state.strideM.toFixed(2);
      if (_c.deps.strideVal) _c.deps.strideVal.textContent = `${_c.deps.state.strideM.toFixed(2)} m`;
      if (_c.deps.stepSensSelect) _c.deps.stepSensSelect.value = _c.deps.state.indoorStepSens;
    }

  function _flushDeferredPortalRespawn(_c) {
      if (!_c.deps.state.deferredPortalRespawn || _c.deps.isPortalDeliveryPending() || _c.deps.state.tutorialStep !== 0) return;
      const def = _c.deps.state.deferredPortalRespawn;
      _c.deps.state.deferredPortalRespawn = null;
      const activeLeft = _c.deps.state.targets.filter((tg) => !tg.found).length;
      if (def.spawnFullWave) {
        _c.deps.spawnParkTargets(false, { keepBanner: _c.deps.state.levelBannerOpen, keepParkCenter: _c.deps.isHomePortalActive() });
      } else if (activeLeft + _c.deps.state.pendingRespawns.length < _c.deps.getActiveLevelRules().maxActive) {
        _c.deps.scheduleRespawn(Math.min(1.5, def.delaySec || 1.5), 'catch', def.avoidArchId);
      }
    }

  function _applyAgeProfile(_c, profile, opts = { save: true }) {
      const valid = ['under6', 'age6to12', 'adult'].includes(profile) ? profile : 'age6to12';
      _c.deps.state.ageProfile = valid;
      if (_c.deps.ageProfileSelect) _c.deps.ageProfileSelect.value = valid;

      const keepActivePersonalStride = (
        (_c.deps.state.strideActiveSource === 'calibrated' || _c.deps.state.strideActiveSource === 'manual') &&
        Number.isFinite(_c.deps.state.personalStrideM)
      );

      if (valid === 'under6') _applyUnder6Profile(_c, keepActivePersonalStride);
      else if (valid === 'adult') _applyAdultProfile(_c, keepActivePersonalStride);
      else _applyChild6to12Profile(_c, keepActivePersonalStride);

      _syncAgeProfileControls(_c);
      _c.deps.updateAgeProfileSummary();
      if (typeof _c.deps.syncOutdoorModeUI === 'function') _c.deps.syncOutdoorModeUI();
      if (typeof _c.deps.syncWelcomeCard === 'function') _c.deps.syncWelcomeCard();
      if (typeof _c.deps.syncSliderAria === 'function') _c.deps.syncSliderAria();
      if (typeof _applyDisplayVisibility === 'function') _applyDisplayVisibility(_c);
      if (typeof _c.deps.renderUI === 'function') _c.deps.renderUI(undefined, true);
      _flushDeferredPortalRespawn(_c);
      if (opts && opts.save && typeof _savePrefs === 'function') _savePrefs(_c);
    }

  function _syncModeCheckboxes(_c) {
    const isIndoor = _c.deps.state.mode === 'indoor';
    const isOutdoor = _c.deps.state.mode === 'gps';
    const notice = _c.deps.$('simulationModeNotice');
    if (notice) {
      notice.hidden = _c.deps.state.mode !== 'sim';
      _c.deps.setTextIfChanged(notice, _c.deps.HELP_CONTENT[_c.deps.state.lang].simulation);
    }
    if (_c.deps.chkModeIndoor) _c.deps.chkModeIndoor.checked = isIndoor;
    if (_c.deps.chkModeOutdoor) _c.deps.chkModeOutdoor.checked = isOutdoor;
    if (_c.deps.pillModeIndoor) _c.deps.pillModeIndoor.classList.toggle('active', isIndoor);
    if (_c.deps.pillModeOutdoor) _c.deps.pillModeOutdoor.classList.toggle('active', isOutdoor);
    _c.deps.syncQuickDrawerMode();
  }

  function _cancelRadarPeek(_c) {
    if (_c.deps.state.radarPeekTimerId) {
      _c.deps.clearSchedTimeout(_c.deps.state.radarPeekTimerId);
      _c.deps.state.radarPeekTimerId = null;
    }
    if (_c.deps.state.radarPeekActive) {
      _c.deps.state.radarPeekActive = false;
      if (_c.deps.radarCard) _c.deps.radarCard.classList.toggle('hidden', !_c.deps.state.showRadar);
    }
  }

  function _triggerRadarPeek(_c) {
    if (_c.deps.state.showRadar) return;
    if (_c.deps.state.radarPeekTimerId) _c.deps.clearSchedTimeout(_c.deps.state.radarPeekTimerId);
    _c.deps.state.radarPeekActive = true;
    if (_c.deps.radarCard) _c.deps.radarCard.classList.remove('hidden');
    if (typeof _c.deps.drawRadar === 'function') _c.deps.drawRadar();
    _c.deps.speakSystem(_c.deps.t().msgRadarPeek, false, null, true);
    _c.deps.state.radarPeekTimerId = _c.deps.schedTimeout(() => {
      _c.deps.state.radarPeekTimerId = null;
      _c.deps.state.radarPeekActive = false;
      if (_c.deps.radarCard) _c.deps.radarCard.classList.toggle('hidden', !_c.deps.state.showRadar);
    }, 2500);
  }

  function _applyDisplayVisibility(_c) {
    if (_c.deps.state.showRadar) _cancelRadarPeek(_c);
    const showCviSimControls = Boolean(_c.deps.state.cviFocus && _c.deps.state.running && (_c.deps.state.mode === 'sim' || (_c.deps.state.mode === 'indoor' && !!_c.deps.state.indoorFallbackControls)));
    const showIndoorFallbackOnly = Boolean(_c.deps.state.mode === 'indoor' && _c.deps.state.indoorFallbackControls);
    const showPhonePad = !showCviSimControls && (_c.deps.state.mode === 'sim' || (showIndoorFallbackOnly && !_c.deps.state.showComputerControls));
    const showCompCard = Boolean(_c.deps.state.showComputerControls || showCviSimControls);
    const hideRadarForCvi = Boolean(_c.deps.state.cviFocus && _c.deps.state.running);
    if (_c.deps.radarCard) _c.deps.radarCard.classList.toggle('hidden', hideRadarForCvi || !(_c.deps.state.showRadar || _c.deps.state.radarPeekActive));
    const radarPeekWrap = _c.deps.$('btnRadarPeekWrap');
    if (radarPeekWrap) radarPeekWrap.classList.toggle('hidden', !!_c.deps.state.showRadar);
    if (_c.deps.levelHud) _c.deps.levelHud.classList.toggle('hidden', !_c.deps.state.showHud);
    if (_c.deps.statsGrid) _c.deps.statsGrid.classList.toggle('hidden', !_c.deps.state.showStats);
    if (_c.deps.creatureList) _c.deps.creatureList.classList.toggle('hidden', !_c.deps.state.showCreatures);
    if (_c.deps.phoneSimPad) _c.deps.phoneSimPad.classList.toggle('hidden', !showPhonePad);
    if (_c.deps.simControls) _c.deps.simControls.classList.toggle('hidden', !showCompCard);
    const homeCheckWrap = _c.deps.$('btnHomeCheckInPlayWrap');
    const gameStartedOrRunning = Boolean(_c.deps.state.running || _c.deps.state.hasStartedOnce);
    if (homeCheckWrap) homeCheckWrap.classList.toggle('hidden', _c.deps.state.mode !== 'indoor' || !gameStartedOrRunning);
    const callHomeWrap = _c.deps.$('btnCallHomeWrap');
    if (callHomeWrap) callHomeWrap.classList.toggle('hidden', !gameStartedOrRunning);
    const whatHeardWrap = _c.deps.$('btnWhatDidIHearWrap');
    if (whatHeardWrap) whatHeardWrap.classList.toggle('hidden', _c.deps.state.running || _c.deps.soundHistory.length === 0);
    const beckonWrap = _c.deps.$('btnBeckonWrap');
    if (beckonWrap) beckonWrap.classList.toggle('hidden', _c.deps.state.mode !== 'indoor' && !(_c.deps.chkCalmMode && _c.deps.chkCalmMode.checked));
    if (_c.deps.displayModeSelect) _c.deps.displayModeSelect.value = _c.deps.state.displayMode;
    if (_c.deps.visualSubTogglesWrap) _c.deps.visualSubTogglesWrap.classList.toggle('hidden', _c.deps.state.displayMode !== 'visual');
    if (_c.deps.chkComputerControls) _c.deps.chkComputerControls.checked = !!_c.deps.state.showComputerControls;
    if (_c.deps.chkShowRadar) _c.deps.chkShowRadar.checked = !!_c.deps.state.showRadar;
    if (_c.deps.chkShowHud) _c.deps.chkShowHud.checked = !!_c.deps.state.showHud;
    if (_c.deps.chkShowStats) _c.deps.chkShowStats.checked = !!_c.deps.state.showStats;
    if (_c.deps.chkShowCreatures) _c.deps.chkShowCreatures.checked = !!_c.deps.state.showCreatures;
    if (_c.deps.chkCviFocus) _c.deps.chkCviFocus.checked = !!_c.deps.state.cviFocus;
    _syncModeCheckboxes(_c);
    if (typeof _applyThemeFlags === 'function') _applyThemeFlags(_c);
  }

  function _switchTab(_c, tabName, moveFocus = false) {
    const valid = ['play', 'collection', 'settings'];
    const target = valid.includes(tabName) ? tabName : 'play';
    if (_c.deps.state.activeTab === target && !moveFocus && !(target !== 'play' && _c.deps.state.quickDrawerOpen)) return;
    const leavingCollection = _c.deps.state.activeTab === 'collection' && target !== 'collection';
    _c.deps.state.activeTab = target;
    _c.deps.state.settingsOpen = (target === 'settings');
    _c.deps.state.collectionOpen = (target === 'collection');
    if (target !== 'play' && _c.deps.state.quickDrawerOpen) _c.deps.setQuickDrawerOpen(false, 'none');
    if (target !== 'play') {
      _cancelRadarPeek(_c);
      _c.deps.stopAllTargetSfxSources();
      if (_c.deps.state.running || _c.deps.state.activeRiddle || _c.deps.state.activeMovement) _c.deps.stopAllVoice();
    }
    if (target !== 'settings') _c.deps.cancelStrideCalibration(false);

    if (leavingCollection || target !== 'collection') {
      if (_c.deps.state.collectionPreviewTimerId) {
        _c.deps.clearSchedTimeout(_c.deps.state.collectionPreviewTimerId);
        _c.deps.state.collectionPreviewTimerId = null;
      }
      if (_c.deps.state.collectionPreviewPlaying) {
        _c.deps.stopAllVoice();
      }
      if (typeof _c.deps.stopFairytaleChorus === 'function') _c.deps.stopFairytaleChorus();
    }

    const pairs = [
      ['play', _c.deps.tabPlay, _c.deps.panelPlay],
      ['collection', _c.deps.tabCollection, _c.deps.panelCollection],
      ['settings', _c.deps.tabSettings, _c.deps.panelSettings]
    ];
    const focusWasInHiddenPanel = pairs.some(([name, , panelEl]) => name !== target && _c.deps.isFocusInside(panelEl));
    let activeTabEl = null;
    pairs.forEach(([name, tabEl, panelEl]) => {
      const active = name === target;
      if (tabEl) {
        _c.deps.setAttrIfChanged(tabEl, 'aria-selected', active ? 'true' : 'false');
        const nextTabIdx = active ? 0 : -1;
        if (tabEl.tabIndex !== nextTabIdx) tabEl.tabIndex = nextTabIdx;
        if (active) activeTabEl = tabEl;
        if (active && moveFocus) _c.deps.focusSafely(tabEl);
      }
      if (panelEl && panelEl.hidden !== !active) panelEl.hidden = !active;
    });

    if (target === 'collection') {
      if (typeof _c.deps.renderCollection === 'function') _c.deps.renderCollection();
    } else if (target === 'settings') {
      if (typeof _c.deps.flushPendingLogs === 'function') _c.deps.flushPendingLogs();
      if (typeof _c.deps.updateSummaryBox === 'function') _c.deps.updateSummaryBox();
      if (typeof _c.deps.renderLevelRules === 'function') _c.deps.renderLevelRules();
      if (typeof _c.deps.renderRoutes === 'function') _c.deps.renderRoutes();
      if (typeof _c.deps.renderSafeSpots === 'function') _c.deps.renderSafeSpots();
      if (typeof _c.deps.updateOsmStatusUI === 'function') _c.deps.updateOsmStatusUI();
      if (typeof _c.deps.updateGpsStatusUI === 'function') _c.deps.updateGpsStatusUI();
      if (typeof _c.deps.updateIndoorSensorStatus === 'function') _c.deps.updateIndoorSensorStatus(true);
    } else {
      _c.deps.flushPendingTutorialActionIfReady();
      if (typeof _c.deps.renderUI === 'function') _c.deps.renderUI(undefined, true);
    }

    if (!moveFocus && focusWasInHiddenPanel) {
      if (target === 'play') _c.deps.restorePlayFocus();
      else if (activeTabEl) _c.deps.focusSafely(activeTabEl);
    }
  }

  function _loadUsedMovementIds(_c) { return _c.deps.storage.loadUsedMovementIds(); }

  function _saveUsedMovementIds(_c) { _c.deps.storage.saveUsedMovementIds(_c.deps.state.usedMovementIds); }

  function _loadUsedRiddleKeys(_c) { return _c.deps.storage.loadUsedRiddleKeys(); }

  function _saveUsedRiddleKeys(_c) { _c.deps.storage.saveUsedRiddleKeys(_c.deps.state.usedRiddleKeys); }

  function _loadScoreRecord(_c) { return _c.deps.storage.loadScoreRecord(); }

  function _saveScoreRecord(_c, score, level, opts) { return _c.deps.storage.saveScoreRecord(score, level, _c.deps.state.starTokens, opts); }

  function _savePrefs(_c) {
    _c.deps.storage.savePrefsRaw({
      prefsVersion: _c.PREFS_SCHEMA_VERSION,
      lang: _c.deps.state.lang,
        difficulty: _c.deps.state.difficulty,
        playRadiusM: _c.deps.state.playRadiusM,
        outdoorAreaMode: _c.deps.state.outdoorAreaMode,
        indoorPlayMode: _c.deps.state.indoorPlayMode,
        hasPlayedIndoorBefore: !!_c.deps.state.hasPlayedIndoorBefore,
        introHuntCompleted: !!_c.deps.state.introHuntCompleted,
        savedIndoorRoom: _c.deps.hasActiveIndoorRoom()
          ? { name: _c.deps.state.indoorRoom.name || '', widthM: _c.deps.state.indoorRoom.widthM, lengthM: _c.deps.state.indoorRoom.lengthM }
          : null,
        hasPlayedOutdoorBefore: !!_c.deps.state.hasPlayedOutdoorBefore,
        activeCustomZoneId: _c.deps.state.customZone ? _c.deps.state.customZone.activeZoneId : null,
        activeLinearRouteId: _c.deps.state.linearRoute ? _c.deps.state.linearRoute.activeRouteId : null,
        linearTurnAngleDeg: _c.deps.state.linearRoute ? _c.deps.state.linearRoute.turnAngleDeg : 25,
        outdoorSpawnMinM: _c.deps.state.outdoorSpawnMinM,
        outdoorSpawnMaxM: _c.deps.state.outdoorSpawnMaxM,
        walkGoalCount: _c.deps.state.walkGoalCount,
        activeCountPref: _c.deps.state.activeCountPref,
        dirStyle: _c.deps.state.dirStyle,
        distStyle: _c.deps.state.distStyle,
        headingMode: _c.deps.state.headingMode,
        headsetMode: _c.deps.state.headsetMode,
        riddlesUserOverride: _c.deps.state.riddlesUserOverride,
        movementChallengesEnabled: _c.deps.state.movementChallengesEnabled,
        homePortalOverride: _c.deps.state.homePortalOverride,
        calmMode: _c.deps.chkCalmMode.checked,
        focusDuck: _c.deps.chkFocusDuck.checked,
        highContrast: _c.deps.chkHighContrast.checked,
        cviFocus: !!_c.deps.state.cviFocus,
        toneStyle: _c.deps.state.toneStyle,
        volume: parseFloat(_c.deps.volSlider.value),
        srMode: _c.deps.chkSrMode.checked,
        homeAnchor: _c.deps.chkHomeAnchor.checked,
        ambientBreeze: Boolean(_c.deps.chkAmbientBreeze && _c.deps.chkAmbientBreeze.checked),
        stepSounds: _c.deps.chkStepSounds.checked,
        shakeGreet: _c.deps.chkShakeGreet.checked,
        headShadow: _c.deps.chkHeadShadow.checked,
        autoAnnounce: _c.deps.chkAutoAnnounce.checked,
        focusSparkle: _c.deps.chkFocusSparkle.checked,
        speech: _c.deps.chkSpeech.checked,
        strideM: _c.deps.state.strideM,
        strideProfile: _c.deps.state.strideProfile,
        personalStrideM: Number.isFinite(_c.deps.state.personalStrideM) ? _c.deps.state.personalStrideM : null,
        personalSwingRef: Number.isFinite(_c.deps.state.personalSwingRef) ? _c.deps.state.personalSwingRef : null,
        personalStrideSource: _c.deps.state.personalStrideSource || null,
        strideActiveSource: _c.deps.state.strideActiveSource || 'age_default',
        adaptiveStride: _c.deps.state.adaptiveStride,
        indoorRadiusM: _c.deps.state.indoorRadiusM,
        indoorCatchRadiusM: _c.deps.state.indoorCatchRadiusM,
        jumpLureM: _c.deps.state.jumpLureM,
        indoorStepSens: _c.deps.state.indoorStepSens,
        ageProfile: _c.deps.state.ageProfile,
        indoorStepTick: _c.deps.state.indoorStepTick,
        indoorHeadingMode: _c.deps.state.indoorHeadingMode,
        displayMode: _c.deps.state.displayMode,
        showRadar: _c.deps.state.showRadar,
        showHud: _c.deps.state.showHud,
        showStats: _c.deps.state.showStats,
        showCreatures: _c.deps.state.showCreatures,
        showComputerControls: _c.deps.state.showComputerControls,
        simTurnStepDeg: _c.deps.state.simTurnStepDeg,
        safeSpots: _c.deps.state.safeSpots,
        osmMode: _c.deps.state.osm.mode,
        autoFlippedPathsOnly: !!_c.deps.state.osm.autoFlippedPathsOnly,
        avoidStairs: _c.deps.state.osm.avoidStairs,
        osmPreset: _c.deps.state.osm.preset,
        onboardingDone: !!_c.deps.state.onboardingDone
    });
  }

  function _applyThemeFlags(_c) {
    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      document.body.classList.toggle('high-contrast', !!_c.deps.chkHighContrast.checked);
    }
  }

  function _reset(_c) {
      _cancelRadarPeek(_c);
    }

  function _dispose(_c) {
      _reset(_c);
    }

  function createUiSettingsController(deps) {
    if (!deps || typeof deps !== 'object') {
      throw new Error('createUiSettingsController: deps object is required');
    }
    const _c = { deps };
    _c.OSM_CACHE_KEY = _c.deps.storage.KEYS.OSM_CACHE;
    _c.PREFS_SCHEMA_VERSION = _c.deps.storage.PREFS_SCHEMA_VERSION;
    return {
      OSM_CACHE_KEY: _c.OSM_CACHE_KEY,
      PREFS_SCHEMA_VERSION: _c.PREFS_SCHEMA_VERSION,
      applyAgeProfile(profile, opts = { save: true }) { return _applyAgeProfile(_c, profile, opts); },
      syncModeCheckboxes() { return _syncModeCheckboxes(_c); },
      cancelRadarPeek() { return _cancelRadarPeek(_c); },
      triggerRadarPeek() { return _triggerRadarPeek(_c); },
      applyDisplayVisibility() { return _applyDisplayVisibility(_c); },
      switchTab(tabName, moveFocus = false) { return _switchTab(_c, tabName, moveFocus); },
      loadUsedMovementIds() { return _loadUsedMovementIds(_c); },
      saveUsedMovementIds() { return _saveUsedMovementIds(_c); },
      loadUsedRiddleKeys() { return _loadUsedRiddleKeys(_c); },
      saveUsedRiddleKeys() { return _saveUsedRiddleKeys(_c); },
      loadScoreRecord() { return _loadScoreRecord(_c); },
      saveScoreRecord(score, level, opts) { return _saveScoreRecord(_c, score, level, opts); },
      savePrefs() { return _savePrefs(_c); },
      applyThemeFlags() { return _applyThemeFlags(_c); },
      reset() { return _reset(_c); },
      dispose() { return _dispose(_c); }
    };
  }

  const api = { createUiSettingsController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.UiSettings = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

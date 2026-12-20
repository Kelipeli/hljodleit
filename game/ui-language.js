/**
 * @module game/ui-language
 * Trilingual (is/en/da) UI synchronization, cached element lookups, and slider
 * aria-valuetext updates. Decomposed into cohesive per-section helpers for low complexity.
 *
 * Extracted in Assignment 8D Wave 2 (ADR-001 flat two-tier UMD layout).
 */
(function (root) {
  'use strict';

  function __getLangEl(_c, id) {
      let el = _c._langElCache.get(id);
      if (!el) {
        el = _c.deps.$(id);
        if (el) _c._langElCache.set(id, el);
      }
      return el;
    }

  function _makeWriters(_c) {
      return {
        setTxt: (id, val) => { const el = __getLangEl(_c, id); if (el && val !== undefined) _c.deps.setTextIfChanged(el, val); },
        setRich: (id, val) => { const el = __getLangEl(_c, id); if (el && val !== undefined) _c.deps.setLabelWithIcon(el, val); },
        setAria: (id, val) => { const el = __getLangEl(_c, id); if (el && val !== undefined) _c.deps.setAttrIfChanged(el, 'aria-label', val); }
      };
    }

  function _applyLangShellAndQuick(_c, L, isExp, w) {
      const { setTxt, setRich, setAria } = w;
      if (document.documentElement.lang !== _c.deps.state.lang) document.documentElement.lang = _c.deps.state.lang;
      if (document.title !== L.title) document.title = L.title;
      setTxt('uiTitle', L.title);
      setTxt('uiSubtitle', isExp ? L.explorerSubtitle : L.subtitle);
      if (_c.deps.tabPlay) { _c.deps.setLabelWithIcon(_c.deps.tabPlay, L.tabPlay); _c.deps.setAttrIfChanged(_c.deps.tabPlay, 'aria-label', _c.deps.stripTrailingIcon(L.tabPlay)); }
      if (_c.deps.tabCollection) { _c.deps.setLabelWithIcon(_c.deps.tabCollection, L.tabCollection); _c.deps.setAttrIfChanged(_c.deps.tabCollection, 'aria-label', _c.deps.stripTrailingIcon(L.tabCollection)); }
      if (_c.deps.tabSettings) { _c.deps.setLabelWithIcon(_c.deps.tabSettings, L.tabSettings); _c.deps.setAttrIfChanged(_c.deps.tabSettings, 'aria-label', _c.deps.stripTrailingIcon(L.tabSettings)); }
      setAria('modeRadioGroup', L.modeBarAria);
      setTxt('lblModeChkIndoor', L.modeChkIndoor);
      setTxt('lblModeChkOutdoor', L.modeChkOutdoor);
      setTxt('lblQuickSettingsBtn', L.quickSettingsBtn);
      setAria('quickSettingsDrawer', L.quickDrawerAria);
      _c.deps.setLabelWithIcon(_c.deps.btnCloseQuickSettings, L.quickCloseBtn);
      if (_c.deps.btnCloseQuickSettingsBottom) _c.deps.setTextIfChanged(_c.deps.btnCloseQuickSettingsBottom, L.quickDoneBtn);
      _c.deps.syncWelcomeCard();
      _c.deps.syncModalIsolation();
      setTxt('playHeading', L.playHeading);
      setTxt('grpQuickIndoorSpace', L.grpQuickIndoorSpace);
      setTxt('grpQuickOutdoorArea', L.grpQuickOutdoorArea);
      setTxt('grpQuickOutdoorPos', L.grpQuickOutdoorPos);
      setTxt('lblSpawnPreset', L.lblSpawnPreset);
      setTxt('optSpawnShort', L.optSpawnShort);
      setTxt('optSpawnNormal', L.optSpawnNormal);
      setTxt('optSpawnLong', L.optSpawnLong);
      setTxt('optSpawnCustom', L.optSpawnCustom);
      setTxt('sumSpawnCustom', L.sumSpawnCustom);
      setTxt('lblSpawnExact', L.lblSpawnExact);
      setTxt('sumOutdoorMapOptions', L.sumOutdoorMapOptions);
      setTxt('grpQuickShared', L.grpQuickShared);
      setTxt('hintSrMode', L.hintSrMode);
      setTxt('hintCalmMode', L.hintCalmMode);
      setTxt('hintHomePortal', isExp && L.explorerHintHomePortal ? L.explorerHintHomePortal : L.hintHomePortal);
      setTxt('hintCviFocus', L.hintCviFocus);
      setTxt('hintRiddlesEnabled', L.hintRiddlesEnabled);
      setTxt('hintMovementChallenges', L.hintMovementChallenges);
      setTxt('grpAgeProfile', L.grpAgeProfile);
      setTxt('lblAgeProfile', L.lblAgeProfile);
      setTxt('optAgeUnder6', L.optAgeUnder6);
      setTxt('optAge6to12', L.optAge6to12);
      setTxt('optAgeAdult', L.optAgeAdult);
      setTxt('btnReopenWelcome', L.reopenWelcomeBtn);
      setTxt('btnBackFromCollection', L.backToPlayBtn);
      setTxt('btnBackFromSettings', L.backToPlayBtn);
      setTxt('btnCheckGpsStatus', L.checkGpsBtn);
      setTxt('btnPresetRoom2', L.presetSmallRoom);
      setTxt('btnPresetRoom3', L.presetMedRoom);
      setTxt('btnPresetRoom5', L.presetLargeRoom);
      setAria('indoorRoomSizeGroup', L.indoorRoomSizeGroupAria);
      setTxt('lblBugCategory', L.lblReportCategory);
      setTxt('lblBetaBugCategory', L.lblReportCategory);
      setTxt('bugReportPrivacyNote', L.reportPrivacyNotice);
      const catLabels = {
        other: L.reportCatOther,
        sound: L.reportCatSound,
        movement: L.reportCatMovement,
        direction: L.reportCatDirection,
        screen_reader: L.reportCatScreenReader,
        gps: L.reportCatGps,
        story: L.reportCatStory,
        offline: L.reportCatOffline,
        freeze: L.reportCatFreeze
      };
      ['bugCategorySelect', 'betaBugCategorySelect'].forEach((selId) => {
        const sel = _c.deps.$(selId);
        if (sel && sel.options) {
          for (let i = 0; i < sel.options.length; i++) {
            const opt = sel.options[i];
            if (opt && catLabels[opt.value]) opt.textContent = catLabels[opt.value];
          }
        }
      });
      setTxt('btnLearnToPlay', L.openPracticeHubBtn || L.learnToPlayBtn);
      setTxt('btnNavLearn', L.learnToPlayBtn);
      if (_c.deps.$('optStrideUnder6') && L.optStrideUnder6) _c.deps.setTextIfChanged(_c.deps.$('optStrideUnder6'), L.optStrideUnder6);
      setTxt('btnWelcomePlayNow', L.welcomePlayNowBtn);
      setTxt('sumWelcomeOptions', L.welcomeMoreOptionsSummary);
      setTxt('btnRestartHunt', L.restartHuntBtn);
    }

  function _applyLangRecoveryAndManual(_c, L, help, w) {
      const { setTxt, setRich, setAria } = w;
      setTxt('btnExitHunt', L.exitHuntBtn);
      setTxt('audioRecoveryTitle', L.audioRecoveryTitle);
      setTxt('audioRecoveryDesc', L.audioRecoveryDesc);
      setTxt('btnAudioRecoveryRetry', L.audioRecoveryRetryBtn);
      setTxt('btnAudioRecoveryRestart', L.restartHuntBtn);
      setTxt('btnAudioRecoveryExit', L.exitHuntBtn);
      setTxt('posRecoveryTitle', L.posRecoveryTitle);
      setTxt('posRecoveryDesc', _c.deps.getPosRecoveryDesc(L));
      const sb = _c.deps.$('storageStatusBanner');
      if (sb && !sb.classList.contains('hidden') && L.msgStorageSessionOnly) {
        _c.deps.setTextIfChanged(sb, L.msgStorageSessionOnly);
      }
      setTxt('btnPosRecoveryStationary', L.posRecoveryStationaryBtn);
      setTxt('btnPosRecoveryRecenter', L.posRecoveryRecenterBtn);
      if (_c.deps.introNextActionCard && !_c.deps.introNextActionCard.classList.contains('hidden')) {
        const introArch = _c.deps.getCreatureById((_c.deps.state.introHunt && _c.deps.state.introHunt.creatureId) || 'cricket');
        const introName = introArch && introArch.names ? (introArch.names[_c.deps.state.lang] || introArch.names.en) : '';
        if (_c.deps.introNextTitle && typeof L.introNextTitle === 'function') _c.deps.setTextIfChanged(_c.deps.introNextTitle, L.introNextTitle(introName));
        if (_c.deps.introNextDesc && typeof L.introNextDesc === 'function') _c.deps.setTextIfChanged(_c.deps.introNextDesc, L.introNextDesc(introName));
      }
      setTxt('btnIntroNextHunt', L.introNextHuntBtn);
      setTxt('btnIntroOpenCollection', _c.deps.stripTrailingIcon(L.tabCollection));
      setTxt('btnWhatDidIHear', L.whatDidIHearBtn);
      if (typeof _c.deps.syncLearningLabels === 'function') _c.deps.syncLearningLabels();
      _c.deps.updateAgeProfileSummary();
      setRich('sumGuide', L.sumGuide || help.title);
      setTxt('faqHeading', help.title);
      help.faq.forEach(([question, answer], i) => { setTxt(`faqQ${i}`, question); setTxt(`faqA${i}`, answer); });
      setTxt('grpQuickStart', L.grpQuickStart);
      if (Array.isArray(L.quickStartItems)) {
        L.quickStartItems.forEach((txt, idx) => setTxt(`qsItem${idx + 1}`, txt));
      }
      setTxt('grpUserManual', L.grpUserManual);
      setTxt('manSumHowTo', L.manSumHowTo);
      setTxt('manBodyHowTo', L.manBodyHowTo);
      setTxt('manSumIndoor', L.manSumIndoor);
      setTxt('manBodyIndoor', L.manBodyIndoor);
      setTxt('manSumOutdoor', L.manSumOutdoor);
      setTxt('manBodyOutdoor', L.manBodyOutdoor);
      setTxt('manSumVoice', L.manSumVoice);
      setTxt('manBodyVoice', L.manBodyVoice);
      setTxt('manSumSettings', L.manSumSettings);
      setTxt('manBodySettings', L.manBodySettings);
      setTxt('manSumGame', L.manSumGame);
      setTxt('manBodyGame', L.manBodyGame);
      _c.deps.syncQuickDrawerMode();
      _c.deps.updateIndoorSensorStatus(true);
    }

  function _applyLangSettingsGroups(_c, L, w) {
      const { setTxt, setRich, setAria } = w;
      setAria('mainNav', L.mainTabsAria);
      setAria('mainTabList', L.mainTabsAria);
      setAria('simControls', L.simCardAria);
      setAria('radarCard', L.radarCardAria);
      setAria('dpadGrid', L.dpadAria);
      setAria('phoneDpadGrid', L.dpadAria);
      setAria('tutorialCard', L.tutorialCardAria);
      setAria('victoryCard', L.victoryCardAria);
      setAria('riddleCard', L.riddleCardAria);
      setAria('statsGrid', L.statsAria);
      setAria('creatureList', L.creaturesAria);
      setAria('levelHud', L.hudAria);
      setAria('safeSpotNameInput', L.safeSpotInputAria);
      setAria('routeNameInput', L.routeInputAria);
      setRich('sumVoiceA11y', L.sumVoiceA11y);
      setRich('sumIndoor', L.secIndoor);
      setRich('sumGps', L.secGps);
      setRich('sumGeneral', L.secGeneral);
      setRich('sumUpdates', L.sumUpdates);
      setRich('sumAdvanced', L.secAdvanced);
      setTxt('grpIndoorSetup', L.grpIndoorSetup);
      if (_c.deps.btnOpenIndoorQuick) _c.deps.setTextIfChanged(_c.deps.btnOpenIndoorQuick, L.btnOpenIndoorQuick);
      setTxt('grpIndoorSpace', L.grpIndoorSpace);
      setTxt('grpOutdoorGps', L.grpOutdoorGps);
      setTxt('grpGeneralAudio', L.grpGeneralAudio);
      setTxt('grpGeneralA11y', L.grpGeneralA11y);
      setTxt('grpGeneralDisplay', L.grpGeneralDisplay);
      setTxt('grpGeneralGame', L.grpGeneralGame);
      setTxt('grpAdvAudio', L.grpAdvAudio);
      setTxt('grpAdvPhone', L.grpAdvPhone);
      setTxt('grpAdvTools', L.grpAdvTools);
      setTxt('lblCheckUpdateHint', L.lblCheckUpdateHint);
      setTxt('grpDangerReset', L.grpDangerReset);
      setTxt('lblPhoneModeNote', L.phoneModeNote);
      setTxt('lblDisplayMode', L.displayModeLabel);
      setTxt('optDisplaySimple', L.displaySimple);
      setTxt('optDisplayVisual', L.displayVisual);
      setTxt('lblShowRadar', L.showRadarOpt);
      setTxt('lblShowHud', L.showHudOpt);
      setTxt('lblShowStats', L.showStatsOpt);
      setTxt('lblShowCreatures', L.showCreaturesOpt);
      if (_c.deps.btnTestAudio) _c.deps.setLabelWithIcon(_c.deps.btnTestAudio, L.testAudioBtn);
      if (_c.deps.btnSimMode) _c.deps.setLabelWithIcon(_c.deps.btnSimMode, L.switchToSimBtn);
      setTxt('lblSimTurnStep', L.simTurnStepLabel);
      setTxt('lblComputerControls', L.computerControlsOpt);
      setRich('phoneSimTitle', L.phoneSimTitle);
      setTxt('phoneSimHint', L.phoneSimHint);
      setAria('phoneSwipeSurface', L.phoneSimAria);
      setTxt('lblIndoorGuide', L.indoorGuide);
      if (_c.deps.btnIndoorStartCenter) _c.deps.setLabelWithIcon(_c.deps.btnIndoorStartCenter, L.indoorStartCenterBtn);
      if (_c.deps.btnHomeCheckInPlay && L.homeCheckInBtn) _c.deps.setLabelWithIcon(_c.deps.btnHomeCheckInPlay, L.homeCheckInBtn);
      if (_c.deps.btnBeckon && L.beckonBtn) _c.deps.setLabelWithIcon(_c.deps.btnBeckon, L.beckonBtn);
      setTxt('lblIndoorRadius', L.indoorRadiusLabel);
      if (_c.deps.indoorRadiusVal) _c.deps.indoorRadiusVal.textContent = `${_c.deps.state.indoorRadiusM.toFixed(1)} m`;
      setTxt('lblIndoorCatch', L.indoorCatchLabel);
      if (_c.deps.indoorCatchVal) _c.deps.indoorCatchVal.textContent = `${_c.deps.state.indoorCatchRadiusM.toFixed(1)} m`;
      setTxt('lblJumpLure', L.jumpLureLabel);
      if (_c.deps.jumpLureVal) _c.deps.jumpLureVal.textContent = _c.deps.formatLureDist(_c.deps.state.jumpLureM);
      setTxt('lblStrideProfile', L.strideProfileLabel);
      setTxt('optStrideYoung', L.strideYoung);
      setTxt('optStrideOlder', L.strideOlder);
      setTxt('optStrideAdult', L.strideAdult);
      setTxt('optStrideCustom', L.strideCustom);
      setTxt('lblAdaptiveStride', L.adaptiveStrideOpt);
      setTxt('lblStepSens', L.stepSensLabel);
      setTxt('optStepVeryLight', L.stepSensVeryLight);
      setTxt('optStepLight', L.stepSensLight);
      setTxt('optStepMed', L.stepSensMed);
      setTxt('optStepFirm', L.stepSensFirm);
      setTxt('lblIndoorStepTick', L.indoorStepTickOpt);
      setTxt('lblIndoorHeading', L.indoorHeadingLabel);
      setTxt('optIndoorGyro', L.indoorHeadingGyro);
      setTxt('optIndoorCompass', L.indoorHeadingCompass);
      if (_c.deps.btnCalibrateHeadingIndoor) _c.deps.setLabelWithIcon(_c.deps.btnCalibrateHeadingIndoor, L.calibrateBtn);
    }

  function _applyLangUpdatesAndReports(_c, L, w) {
      const { setTxt } = w;
      if (_c.deps.btnCheckUpdate) _c.deps.setLabelWithIcon(_c.deps.btnCheckUpdate, L.checkUpdateBtn);
      if (_c.deps.$('btnOfflinePrepare') && L.learning && L.learning.offlinePrepareBtn) {
        _c.deps.setTextIfChanged(_c.deps.$('btnOfflinePrepare'), L.learning.offlinePrepareBtn);
      }
      setTxt('grpAppUpdates', L.grpAppUpdates);
      setTxt('lblCleanUpdateHint', L.lblCleanUpdateHint);
      if (_c.deps.btnCleanUpdate) _c.deps.setTextIfChanged(_c.deps.btnCleanUpdate, L.cleanUpdateBtn);
      setTxt('lblOutdoorSetupHint', L.lblOutdoorSetupHint);
      if (_c.deps.btnOpenOutdoorQuick) _c.deps.setTextIfChanged(_c.deps.btnOpenOutdoorQuick, L.btnOpenOutdoorQuick);
      setTxt('lblSavedDrillsGroup', L.lblSavedDrillsGroup);
      if (_c.deps.btnCopyDiag) _c.deps.setTextIfChanged(_c.deps.btnCopyDiag, L.copyDiagBtn);
      setTxt('lblBugReportNote', L.reportNoteLabel);
      if (_c.deps.bugReportNoteInput && L.reportNotePlaceholder) _c.deps.bugReportNoteInput.placeholder = L.reportNotePlaceholder;
      if (_c.deps.btnSendReport) _c.deps.setTextIfChanged(_c.deps.btnSendReport, L.sendReportBtn);
      if (typeof _c.deps.updateBetaBannerLabel === 'function') _c.deps.updateBetaBannerLabel();
      else setTxt('betaBannerSummary', L.betaBannerSummary);
      setTxt('betaBannerHint', L.betaBannerHint);
      setTxt('lblBetaReportNote', L.reportNoteLabel);
      if (_c.deps.betaReportNoteInput && L.reportNotePlaceholder) _c.deps.betaReportNoteInput.placeholder = L.reportNotePlaceholder;
      if (_c.deps.btnBetaSendReport) _c.deps.setTextIfChanged(_c.deps.btnBetaSendReport, L.sendReportBtn);
    }

  function _applyLangCollectionAndTutorial(_c, L, isExp, w) {
      const { setTxt, setRich } = w;
      setRich('collectionHeading', isExp ? L.explorerCollectionTitle : L.collectionTitle);
      setTxt('storybookHeading', isExp ? L.explorerStorybookHeading : L.storybookHeading);
      setTxt('collectionCreaturesHeading', isExp ? L.explorerCreaturesHeading : L.collectionCreaturesHeading);
      if (_c.deps.btnFairytaleChorus) {
        const chorusIdleLbl = isExp ? L.explorerChorusBtn : L.btnFairytaleChorus;
        _c.deps.setLabelWithIcon(_c.deps.btnFairytaleChorus, _c.deps.state.collectionChorusPlaying ? L.btnStopChorus : chorusIdleLbl);
      }
      _c.deps.setLabelWithIcon(_c.deps.btnSaveRoute, L.saveRouteBtn);
      setTxt('lblHomeAnchor', L.homeAnchorOpt);
      setTxt('lblAmbientBreeze', L.ambientBreezeOpt);
      setTxt('lblStepSounds', L.stepSoundsOpt);
      setTxt('lblShakeGreet', L.shakeGreetOpt);
      setTxt('lblSummaryGroup', L.summaryGroup);
      if (_c.deps.btnRepeatTutorial) _c.deps.setLabelWithIcon(_c.deps.btnRepeatTutorial, L.repeatTutorialBtn);
      _c.deps.btnSkipTutorial.textContent = L.skipTutorial;
      _c.deps.tutorialTitle.textContent = L.tutorialTitle;
      _c.deps.tutorialStepBadge.textContent = L.tutStepBadge(Math.max(1, _c.deps.state.tutorialStep), _c.deps.tutorialTotalSteps());
      if (_c.deps.state.tutorialStep > 0) {
        _c.deps.tutorialText.textContent = _c.deps.getTutorialStepText(_c.deps.state.tutorialStep);
      }
      if (!_c.deps.state.activeRiddle && _c.deps.riddleTitle) {
        _c.deps.riddleTitle.textContent = `${L.riddleCardAria}!`;
      }
    }

  function _applyLangUpdatesAndCollection(_c, L, isExp, w) {
      _applyLangUpdatesAndReports(_c, L, w);
      _applyLangCollectionAndTutorial(_c, L, isExp, w);
    }

  function _applyLangOutdoorOptions(_c, L, w) {
      const { setTxt } = w;
      setTxt('lblDiffGroup', L.diffGroup);
      setTxt('optDiffEasy', L.diffEasy);
      setTxt('optDiffMed', L.diffMed);
      setTxt('optDiffHard', L.diffHard);
      setTxt('lblActiveCount', L.activeCountLabel);
      setTxt('optCountAuto', L.countAuto);
      [1, 2, 3, 4, 5].forEach((n) => { setTxt(`optCount${n}`, L.countFixed(n)); });
      setTxt('lblDirStyle', L.dirStyleLabel);
      setTxt('optDirClock', L.dirClock);
      setTxt('optDirSimple', L.dirSimple);
      setTxt('lblDistStyle', L.distStyleLabel);
      setTxt('optDistMeters', L.distMetersOpt);
      setTxt('optDistWords', L.distWordsOpt);
      setTxt('lblHeadingMode', L.headingModeLabel);
      setTxt('optHeadingCompass', L.headingCompass);
      setTxt('optHeadingAuto', L.headingAuto);
      setTxt('optHeadingCourse', L.headingCourse);
      setTxt('lblOutdoorAreaMode', L.outdoorAreaModeLabel);
      setTxt('optOutdoorRadius', L.optOutdoorRadius);
      setTxt('optOutdoorArea', L.optOutdoorArea);
      setTxt('optOutdoorCustom', L.optOutdoorCustom);
      setTxt('optOutdoorLinear', L.optOutdoorLinear);
      setTxt('lblLinearTurnAngle', L.lblLinearTurnAngle);
      setTxt('optLinearTurn25', L.optLinearTurn25);
      setTxt('optLinearTurn45', L.optLinearTurn45);
      setTxt('optLinearTurn90', L.optLinearTurn90);
      setTxt('lblWalkGoal', L.lblWalkGoal);
      setTxt('optWalkGoalOff', L.optWalkGoalOff);
      setTxt('optWalkGoal3', L.optWalkGoal3);
      setTxt('optWalkGoal5', L.optWalkGoal5);
      setTxt('optWalkGoal8', L.optWalkGoal8);
      setTxt('lblSpawnDistGroup', L.spawnDistGroup);
      setTxt('lblSpawnMin', L.spawnMinLabel);
      setTxt('lblSpawnMax', L.spawnMaxLabel);
      if (_c.deps.btnOutdoorRecenter) _c.deps.setLabelWithIcon(_c.deps.btnOutdoorRecenter, L.outdoorRecenterBtn);
      if (_c.deps.btnMode) _c.deps.btnMode.classList.toggle('primary', _c.deps.state.mode !== 'gps');
      const indoorSwitchWrap = _c.deps.$('settingsIndoorSwitchWrap');
      if (indoorSwitchWrap) indoorSwitchWrap.classList.toggle('hidden', _c.deps.state.mode === 'indoor');
      if (_c.deps.outdoorImportInput) {
        if (_c.deps.outdoorImportInput.placeholder !== L.importPlaceholder) _c.deps.outdoorImportInput.placeholder = L.importPlaceholder;
        _c.deps.setAttrIfChanged(_c.deps.outdoorImportInput, 'aria-label', L.importInputAria);
      }
      if (_c.deps.btnOutdoorImportApply) _c.deps.setTextIfChanged(_c.deps.btnOutdoorImportApply, L.importApplyBtn);
      if (_c.deps.btnOutdoorImportCancel) _c.deps.setTextIfChanged(_c.deps.btnOutdoorImportCancel, L.importCancelBtn);
      if (_c.deps.btnShareBannerOutdoor) _c.deps.setTextIfChanged(_c.deps.btnShareBannerOutdoor, L.btnShareBannerOutdoor);
      if (_c.deps.btnShareBannerClose) _c.deps.setTextIfChanged(_c.deps.btnShareBannerClose, L.importCancelBtn);
      _c.deps.syncOutdoorModeUI();
      _c.deps.renderCustomZoneUI();
      _c.deps.renderLinearRouteUI();
    }

  function _applyLangModesAndCvi(_c, L, isExp, w) {
      const { setTxt, setRich, setAria } = w;
      setTxt('lblHeadsetMode', L.headsetModeLabel);
      setTxt('optHeadsetHandsFree', L.headsetHandsFree);
      setTxt('optHeadsetPauseSafe', L.headsetPauseSafe);
      setTxt('optHeadsetOff', L.headsetOff);
      setTxt('lblHeadsetHint', L.headsetHint);
      _c.deps.setLabelWithIcon(_c.deps.btnCalibrateHeading, L.calibrateBtn);
      if (_c.deps.routeNameInput) _c.deps.routeNameInput.placeholder = L.routePlaceholder;
      setTxt('lblToneStyle', L.lblToneStyle);
      setTxt('optToneFairytale', L.optToneFairytale);
      setTxt('optToneExplorer', L.optToneExplorer);
      setTxt('lblRiddlesEnabled', L.riddlesEnabledOpt);
      setTxt('lblMovementChallenges', L.movementEnabledOpt);
      setTxt('lblHomePortal', isExp ? L.explorerPortalOpt : L.homePortalOpt);
      _c.deps.syncHomePortalCheckbox();
      if (_c.deps.btnDeliverPortal) _c.deps.setLabelWithIcon(_c.deps.btnDeliverPortal, isExp ? L.explorerPortalDeliverBtn : (L.portalBannerDeliverBtn || L.portalDeliverBtn));
      if (_c.deps.indoorBoundaryBanner && L.indoorBoundaryBannerAria) _c.deps.setAttrIfChanged(_c.deps.indoorBoundaryBanner, 'aria-label', L.indoorBoundaryBannerAria);
      if (_c.deps.indoorBoundaryTitle && L.indoorBoundaryTitle) _c.deps.setTextIfChanged(_c.deps.indoorBoundaryTitle, L.indoorBoundaryTitle);
      if (_c.deps.btnResetCenterNow && L.resetCenterNowBtn) _c.deps.setTextIfChanged(_c.deps.btnResetCenterNow, L.resetCenterNowBtn);
      if (typeof _c.deps.syncStartPromptCard === 'function') _c.deps.syncStartPromptCard();
      if (typeof _c.deps.syncIndoorRoomUI === 'function') _c.deps.syncIndoorRoomUI({ refreshList: true });
      if (typeof _c.deps.syncStrideCalUI === 'function') _c.deps.syncStrideCalUI();
      setTxt('lblCalmMode', L.calmModeOpt);
      setTxt('lblFocusDuck', L.focusDuckOpt);
      setTxt('lblHighContrast', L.highContrastOpt);
      setTxt('lblCviFocus', L.cviFocusOpt);
      setAria('cviFocusCard', L.cviFocusAria);
      if (_c.deps.btnCviHint) _c.deps.setTextIfChanged(_c.deps.btnCviHint, _c.deps.stripTrailingIcon(L.announceBtn));
      if (_c.deps.btnCviAction && !_c.deps.state.running) _c.deps.setTextIfChanged(_c.deps.btnCviAction, _c.deps.stripTrailingIcon(L.allFoundBtn));
      if (_c.deps.btnCviPause) _c.deps.setTextIfChanged(_c.deps.btnCviPause, _c.deps.stripTrailingIcon(L.pause));
      setTxt('btnCviExit', L.cviExitBtn);
      if (_c.deps.btnRadarPeek) _c.deps.setLabelWithIcon(_c.deps.btnRadarPeek, L.radarPeekBtn);
      if (_c.deps.btnSpeakOm) _c.deps.setLabelWithIcon(_c.deps.btnSpeakOm, L.speakOmBtn);
      _c.deps.setLabelWithIcon(_c.deps.btnCopyOm, L.copyOmBtn);
      _c.deps.setLabelWithIcon(_c.deps.btnExportOm, L.exportOmBtn);
      _c.deps.setLabelWithIcon(_c.deps.btnCallHome, _c.deps.state.callHomeActive ? L.callHomeActiveBtn : L.callHomeBtn);
      _c.deps.btnCallHome.removeAttribute('title');
      _c.deps.btnCallHome.classList.toggle('active', !!_c.deps.state.callHomeActive);
      setRich('settingsHeading', L.settingsTitle);
    }

  function _applyLangOutdoorAndModes(_c, L, isExp, w) {
      _applyLangOutdoorOptions(_c, L, w);
      _applyLangModesAndCvi(_c, L, isExp, w);
    }

  const OSM_PRESET_LABEL_KEYS = {
    klambratun: 'presetKlambratun',
    laugardalur: 'presetLaugardalur',
    tjornin: 'presetTjornin',
    vedurstofuhaed: 'presetVedurstofuhaed',
    raudavatn: 'presetRaudavatn',
    oskjuhlid: 'presetOskjuhlid'
  };

  function _applyLangStartAndControls(_c, L, isExp, w) {
      const { setTxt } = w;
      setTxt('lblLangGroup', L.langGroup);
      setTxt('lblHomeLang', L.langGroup);
      if (_c.deps.langSelect) _c.deps.setValIfChanged(_c.deps.langSelect, _c.deps.state.lang);
      if (_c.deps.homeLangSelect) _c.deps.setValIfChanged(_c.deps.homeLangSelect, _c.deps.state.lang);
      setTxt('lblRadiusGroup', L.radiusGroup);
      setTxt('lblRadiusHint', L.radiusHint);
      setTxt('lblRulesGroup', L.rulesGroup);
      setTxt('lblRulesIntro', L.rulesIntro);
      _c.deps.setLabelWithIcon(_c.deps.btnResetScore, L.resetScoreBtn);
      const uiSafetyEl = __getLangEl(_c, 'uiSafety');
      if (uiSafetyEl && L.safety !== _c.lastSafetyHtml) {
        _c.lastSafetyHtml = L.safety;
        uiSafetyEl.innerHTML = L.safety;
      }
      const hasResumableWork = Boolean(
        _c.deps.state.targets.some((tg) => !tg.found) ||
        _c.deps.state.carriedCreatures.length > 0 ||
        _c.deps.state.pendingRespawns.length > 0 ||
        _c.deps.state.deferredPortalRespawn
      );
      const showResumeBtn = Boolean(_c.deps.state.hasStartedOnce && _c.deps.state.sessionConfigured && hasResumableWork);
      _c.deps.setLabelWithIcon(_c.deps.btnStart, _c.deps.state.running ? L.pause : (showResumeBtn ? L.resume : (isExp ? L.explorerStartBtn : L.start)));
      _c.deps.setLabelWithIcon(_c.deps.btnMode, _c.deps.state.mode === 'gps' ? L.restartGps : L.switchToGps);
      if (_c.deps.btnIndoorMode) _c.deps.setLabelWithIcon(_c.deps.btnIndoorMode, L.switchToIndoor);
      if (_c.deps.btnRecenterHome) _c.deps.setLabelWithIcon(_c.deps.btnRecenterHome, L.recenterHomeBtn);
      setTxt('lblStride', L.strideLabel);
      if (_c.deps.strideVal) _c.deps.strideVal.textContent = `${_c.deps.state.strideM.toFixed(2)} m`;
    }

  function _applyLangSafeSpotsAndOsm(_c, L, opts, w) {
      const { setTxt, setRich } = w;
      setRich('lblSafeSpots', L.safeSpotsTitle);
      if (_c.deps.safeSpotNameInput) _c.deps.safeSpotNameInput.placeholder = L.safeSpotPlaceholder;
      if (_c.deps.btnAddSafeSpot) _c.deps.setLabelWithIcon(_c.deps.btnAddSafeSpot, L.addSafeSpotBtn);
      setTxt('lblSafeSpotRadius', L.safeSpotRadiusLabel);
      if (_c.deps.safeSpotRadiusVal && _c.deps.safeSpotRadiusSlider) _c.deps.safeSpotRadiusVal.textContent = `${parseFloat(_c.deps.safeSpotRadiusSlider.value).toFixed(1)} m`;
      if (_c.deps.btnToggleRadarEdit) _c.deps.setLabelWithIcon(_c.deps.btnToggleRadarEdit, _c.deps.state.radarEditMode ? L.radarEditOnBtn : L.radarEditOffBtn);
      if (_c.deps.btnClearSafeSpots) _c.deps.setLabelWithIcon(_c.deps.btnClearSafeSpots, L.clearSafeSpotsBtn);
      setRich('lblOsmGroup', L.osmTitle);
      setTxt('lblOsmMode', L.osmModeLabel);
      setTxt('optOsmParksPaths', L.osmParksPaths);
      setTxt('optOsmPathsOnly', L.osmPathsOnly);
      setTxt('optOsmOff', L.osmOff);
      setTxt('lblAvoidStairs', L.avoidStairsOpt);
      setTxt('lblOsmPreset', L.osmPresetLabel);
      setTxt('optOsmPresetGps', L.osmPresetGps);
      if (_c.deps.osmPresetSelect && _c.deps.osmPresetSelect.options) {
        Array.from(_c.deps.osmPresetSelect.options).forEach((opt) => {
          const labelKey = OSM_PRESET_LABEL_KEYS[opt.value];
          if (labelKey) _c.deps.setTextIfChanged(opt, L[labelKey]);
        });
      }
      if (_c.deps.btnFetchOsm) _c.deps.setLabelWithIcon(_c.deps.btnFetchOsm, L.fetchOsmBtn);
      if (opts && opts.langChanged) {
        _c.deps.renderSafeSpots();
        _c.deps.renderRoutes();
      }
      _c.deps.updateOsmStatusUI();
    }

  function _applyLangPlayControlsAndHud(_c, L, w) {
      const { setTxt, setRich } = w;
      _c.deps.setLabelWithIcon(_c.deps.btnRespawn, L.respawn);
      _c.deps.setLabelWithIcon(_c.deps.btnDropHere, L.dropHere);
      setTxt('lblSrMode', L.srModeOpt);
      setTxt('lblHeadShadow', L.headShadowOpt);
      setTxt('lblAutoAnnounce', L.autoAnnounceOpt);
      setTxt('lblFocusSparkle', L.focusSparkleOpt);
      setTxt('lblSpeech', L.speechOpt);
      setTxt('lblVolume', L.volume);
      setTxt('uiLogTitle', L.logTitle);
      setTxt('lblFacing', L.facing);
      setTxt('lblNearest', L.nearest);
      setTxt('lblFound', _c.deps.state.tutorialStep > 0 ? L.found : L.caughtLabel);
      _c.deps.setLabelWithIcon(_c.deps.btnAnnounce, L.announceBtn);
      setRich('btnTurnLeft', L.turnLeft);
      setRich('btnWalkFwd', L.walkFwd);
      setRich('btnTurnRight', L.turnRight);
      setRich('btnWalkBack', L.walkBack);
      setRich('btnPhoneTurnLeft', L.turnLeft);
      setRich('btnPhoneWalkFwd', L.walkFwd);
      setRich('btnPhoneTurnRight', L.turnRight);
      setRich('btnPhoneWalkBack', L.walkBack);
    }

  function _applyLangEncountersAndVictory(_c, L, w) {
      const { setTxt } = w;
      _c.deps.setLabelWithIcon(_c.deps.btnRepeatRiddle, L.repeatRiddle);
      if (_c.deps.btnRepeatMovement) _c.deps.setLabelWithIcon(_c.deps.btnRepeatMovement, L.repeatMovement);
      const encPauseLbl = _c.deps.state.running ? L.pause : L.resume;
      if (_c.deps.btnRiddlePause) _c.deps.setLabelWithIcon(_c.deps.btnRiddlePause, encPauseLbl);
      if (_c.deps.btnMovementPause) _c.deps.setLabelWithIcon(_c.deps.btnMovementPause, encPauseLbl);
      if (_c.deps.btnMovementSkip) _c.deps.btnMovementSkip.textContent = L.movementSkipBtn;
      if (_c.deps.btnMovementStep && !_c.deps.state.activeMovement) _c.deps.setLabelWithIcon(_c.deps.btnMovementStep, L.movementStepBtn('steps'));
      if (_c.deps.movementTitle && !_c.deps.state.activeMovement) _c.deps.setLabelWithIcon(_c.deps.movementTitle, L.movementCardTitle);
      setTxt('riddleHint', _c.deps.state.displayMode === 'simple' && !_c.deps.chkSrMode.checked ? L.riddleSwipeHint : L.riddleHint);
      if (_c.deps.state.levelBannerOpen) {
        const lvlNames = L.levelNames;
        const lvlName = lvlNames[Math.min(_c.deps.state.level - 1, lvlNames.length - 1)];
        _c.deps.setLabelWithIcon(_c.deps.victoryTitle, L.levelUpTitle(_c.deps.state.level, lvlName));
        _c.deps.victoryRule.textContent = L.levelRuleSummary(_c.deps.getActiveLevelRules());
        _c.deps.setLabelWithIcon(_c.deps.btnPlayAgain, L.continueLevelBtn(_c.deps.state.level));
      } else {
        _c.deps.setLabelWithIcon(_c.deps.victoryTitle, L.victoryTitle);
        _c.deps.victoryRule.textContent = '';
        _c.deps.setLabelWithIcon(_c.deps.btnPlayAgain, L.playAgainBtn);
      }
      _c.deps.setLabelWithIcon(_c.deps.btnVictoryCollection, L.viewCollectionBtn);
    }

  function _applyLangControlsAndOsm(_c, L, isExp, opts, w) {
      _applyLangStartAndControls(_c, L, isExp, w);
      _applyLangSafeSpotsAndOsm(_c, L, opts, w);
      _applyLangPlayControlsAndHud(_c, L, w);
      _applyLangEncountersAndVictory(_c, L, w);
    }

  function _applyLanguage(_c, opts = {}) {
      if (opts && opts.langChanged) {
        _c.deps.clearTtsBuffers();
        _c.deps.pruneInactiveWebAudioLangs(_c.deps.state.lang);
      }
      const L = _c.deps.t();
      const help = _c.deps.HELP_CONTENT[_c.deps.state.lang];
      const isExp = _c.deps.state.toneStyle === 'explorer';
      const w = _makeWriters(_c);

      _applyLangShellAndQuick(_c, L, isExp, w);
      _applyLangRecoveryAndManual(_c, L, help, w);
      _applyLangSettingsGroups(_c, L, w);
      _applyLangUpdatesAndCollection(_c, L, isExp, w);
      _applyLangOutdoorAndModes(_c, L, isExp, w);
      _applyLangControlsAndOsm(_c, L, isExp, opts, w);

      _syncSliderAria(_c);
      _c.deps.applyDisplayVisibility();
      _c.deps.renderLevelRules();
      _c.deps.updateSummaryBox();
      if (opts && opts.langChanged && _c.deps.state.activeRiddle) _c.deps.refreshActiveRiddleLocale();
      if (_c.deps.state.activeMovement) {
        _c.deps.renderMovementCard();
        if (opts && opts.langChanged && _c.deps.state.running) _c.deps.playActiveMovementAudio(true);
      }
      if ((opts && opts.langChanged) || _c.deps.state.activeTab === 'collection') _c.deps.renderCollection();
      if (_c.deps.$('btnWelcomeHearStory') && L.storyUi && L.storyUi.btnHearIntro) {
        _c.deps.setTextIfChanged(_c.deps.$('btnWelcomeHearStory'), L.storyUi.btnHearIntro);
      }
      if (typeof _c.deps.syncStoryPlayerLocale === 'function') _c.deps.syncStoryPlayerLocale(Boolean(opts && opts.langChanged));
      _c.deps.renderUI(undefined, true);
      if (!_c.deps.isBrowsingMenus()) _c.deps.updateIndoorSensorStatus(true);
      if (_c.deps.state.running) _c.deps.updateMediaMetadata(true);
    }

  function _syncSliderAria(_c) {
    if (_c.deps.volSlider) {
      const v = Number.isFinite(parseFloat(_c.deps.volSlider.value)) ? parseFloat(_c.deps.volSlider.value) : 0.85;
      _c.deps.setAttrIfChanged(_c.deps.volSlider, 'aria-valuetext', `${Math.round(v * 100)}%`);
    }
    if (_c.deps.indoorRadiusSlider) {
      _c.deps.setAttrIfChanged(_c.deps.indoorRadiusSlider, 'aria-valuetext', `${_c.deps.state.indoorRadiusM.toFixed(1)} m`);
    }
    if (_c.deps.indoorCatchSlider) {
      _c.deps.setAttrIfChanged(_c.deps.indoorCatchSlider, 'aria-valuetext', `${_c.deps.state.indoorCatchRadiusM.toFixed(1)} m`);
    }
    if (_c.deps.jumpLureSlider) {
      _c.deps.setAttrIfChanged(_c.deps.jumpLureSlider, 'aria-valuetext', _c.deps.formatLureDist(_c.deps.state.jumpLureM));
    }
    if (_c.deps.strideSlider) {
      _c.deps.setAttrIfChanged(_c.deps.strideSlider, 'aria-valuetext', `${_c.deps.state.strideM.toFixed(2)} m`);
    }
    if (_c.deps.safeSpotRadiusSlider) {
      const sr = Number.isFinite(parseFloat(_c.deps.safeSpotRadiusSlider.value)) ? parseFloat(_c.deps.safeSpotRadiusSlider.value) : 2.5;
      _c.deps.setAttrIfChanged(_c.deps.safeSpotRadiusSlider, 'aria-valuetext', `${sr.toFixed(1)} m`);
    }
    if (_c.deps.radiusSlider) {
      _c.deps.setAttrIfChanged(_c.deps.radiusSlider, 'aria-valuetext', `${_c.deps.state.playRadiusM} m`);
    }
    if (_c.deps.spawnMinInput) {
      _c.deps.setAttrIfChanged(_c.deps.spawnMinInput, 'aria-valuetext', `${_c.deps.state.outdoorSpawnMinM} m`);
    }
    if (_c.deps.spawnMaxInput) {
      const maxTxt = _c.deps.state.outdoorSpawnMaxM > 0 ? `${_c.deps.state.outdoorSpawnMaxM} m` : `${_c.deps.t().spawnExactShort || 'Exact'} (${_c.deps.state.outdoorSpawnMinM} m)`;
      _c.deps.setAttrIfChanged(_c.deps.spawnMaxInput, 'aria-valuetext', maxTxt);
    }
    if (_c.deps.startPromptIndoorRadius) {
      _c.deps.setAttrIfChanged(_c.deps.startPromptIndoorRadius, 'aria-valuetext', `${_c.deps.state.indoorRadiusM.toFixed(1)} m`);
    }
    if (_c.deps.startPromptOutdoorRadius) {
      _c.deps.setAttrIfChanged(_c.deps.startPromptOutdoorRadius, 'aria-valuetext', `${_c.deps.state.playRadiusM} m`);
    }
  }

  function _reset(_c) {
      _c.lastSafetyHtml = '';
      _c._langElCache.clear();
    }

  function _dispose(_c) {
      _reset(_c);
    }

  function createUiLanguageController(deps) {
    if (!deps || typeof deps !== 'object') {
      throw new Error('createUiLanguageController: deps object is required');
    }
    const _c = { deps };
    _c.lastSafetyHtml = '';
    _c._langElCache = new Map();
    return {
      applyLanguage(opts = {}) { return _applyLanguage(_c, opts); },
      syncSliderAria() { return _syncSliderAria(_c); },
      reset() { return _reset(_c); },
      dispose() { return _dispose(_c); }
    };
  }

  const api = { createUiLanguageController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.UiLanguage = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

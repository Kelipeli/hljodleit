/**
 * @module game/ui-language
 * Trilingual (is/en/da) UI synchronization, cached element lookups, and slider
 * aria-valuetext updates. Decomposed into cohesive per-section helpers for low complexity.
 *
 * Extracted in Assignment 8D Wave 2 (ADR-001 flat two-tier UMD layout).
 */
(function (root) {
  'use strict';

  function createUiLanguageController(deps) {
    if (!deps || typeof deps !== 'object') {
      throw new Error('createUiLanguageController: deps object is required');
    }
    const {
      $, state, t, HELP_CONTENT,
      betaReportNoteInput, btnAddSafeSpot, btnAnnounce, btnBeckon, btnBetaSendReport,
      btnCalibrateHeading, btnCalibrateHeadingIndoor, btnCallHome, btnCheckUpdate,
      btnCleanUpdate, btnClearSafeSpots, btnCloseQuickSettings,
      btnCloseQuickSettingsBottom, btnCopyDiag, btnCopyOm, btnCviAction, btnCviHint,
      btnCviPause, btnDeliverPortal, btnDropHere, btnExportOm, btnFairytaleChorus,
      btnFetchOsm, btnHomeCheckInPlay, btnIndoorMode, btnIndoorStartCenter, btnMode,
      btnMovementPause, btnMovementSkip, btnMovementStep, btnOpenIndoorQuick,
      btnOpenOutdoorQuick, btnOutdoorImportApply, btnOutdoorImportCancel,
      btnOutdoorRecenter, btnPlayAgain, btnRadarPeek, btnRecenterHome,
      btnRepeatMovement, btnRepeatRiddle, btnRepeatTutorial, btnResetCenterNow,
      btnResetScore, btnRespawn, btnRiddlePause, btnSaveRoute, btnSendReport,
      btnShareBannerClose, btnShareBannerOutdoor, btnSimMode, btnSkipTutorial,
      btnSpeakOm, btnStart, btnTestAudio, btnToggleRadarEdit, btnVictoryCollection,
      bugReportNoteInput, chkSrMode, homeLangSelect, indoorBoundaryBanner,
      indoorBoundaryTitle, indoorCatchSlider, indoorCatchVal, indoorRadiusSlider,
      indoorRadiusVal, introNextActionCard, introNextDesc, introNextTitle,
      jumpLureSlider, jumpLureVal, langSelect, movementTitle, osmPresetSelect,
      outdoorImportInput, radiusSlider, riddleTitle, routeNameInput,
      safeSpotNameInput, safeSpotRadiusSlider, safeSpotRadiusVal, spawnMaxInput,
      spawnMinInput, startPromptIndoorRadius, startPromptOutdoorRadius,
      strideSlider, strideVal, tabCollection, tabPlay, tabSettings,
      tutorialStepBadge, tutorialText, tutorialTitle, victoryRule, victoryTitle,
      volSlider,
      applyDisplayVisibility, clearTtsBuffers, formatLureDist, getActiveLevelRules,
      getCreatureById, getPosRecoveryDesc, getTutorialStepText, isBrowsingMenus,
      playActiveMovementAudio, pruneInactiveWebAudioLangs, refreshActiveRiddleLocale,
      renderCollection, renderCustomZoneUI, renderLevelRules, renderLinearRouteUI,
      renderMovementCard, renderRoutes, renderSafeSpots, renderUI,
      setAttrIfChanged, setLabelWithIcon, setTextIfChanged, setValIfChanged,
      stripTrailingIcon, syncHomePortalCheckbox, syncIndoorRoomUI, syncLearningLabels,
      syncModalIsolation, syncOutdoorModeUI, syncQuickDrawerMode, syncStartPromptCard,
      syncStoryPlayerLocale, syncStrideCalUI, syncWelcomeCard, tutorialTotalSteps,
      updateAgeProfileSummary, updateBetaBannerLabel, updateIndoorSensorStatus,
      updateMediaMetadata, updateOsmStatusUI, updateSummaryBox
    } = deps;

    let lastSafetyHtml = '';
    const _langElCache = new Map();

    function _getLangEl(id) {
      let el = _langElCache.get(id);
      if (!el) {
        el = $(id);
        if (el) _langElCache.set(id, el);
      }
      return el;
    }

    function makeWriters() {
      return {
        setTxt: (id, val) => { const el = _getLangEl(id); if (el && val !== undefined) setTextIfChanged(el, val); },
        setRich: (id, val) => { const el = _getLangEl(id); if (el && val !== undefined) setLabelWithIcon(el, val); },
        setAria: (id, val) => { const el = _getLangEl(id); if (el && val !== undefined) setAttrIfChanged(el, 'aria-label', val); }
      };
    }

    function applyLangShellAndQuick(L, isExp, w) {
      const { setTxt, setRich, setAria } = w;
      if (document.documentElement.lang !== state.lang) document.documentElement.lang = state.lang;
      if (document.title !== L.title) document.title = L.title;
      setTxt('uiTitle', L.title);
      setTxt('uiSubtitle', isExp ? L.explorerSubtitle : L.subtitle);
      if (tabPlay) { setLabelWithIcon(tabPlay, L.tabPlay); setAttrIfChanged(tabPlay, 'aria-label', stripTrailingIcon(L.tabPlay)); }
      if (tabCollection) { setLabelWithIcon(tabCollection, L.tabCollection); setAttrIfChanged(tabCollection, 'aria-label', stripTrailingIcon(L.tabCollection)); }
      if (tabSettings) { setLabelWithIcon(tabSettings, L.tabSettings); setAttrIfChanged(tabSettings, 'aria-label', stripTrailingIcon(L.tabSettings)); }
      setAria('modeRadioGroup', L.modeBarAria);
      setTxt('lblModeChkIndoor', L.modeChkIndoor);
      setTxt('lblModeChkOutdoor', L.modeChkOutdoor);
      setTxt('lblQuickSettingsBtn', L.quickSettingsBtn);
      setAria('quickSettingsDrawer', L.quickDrawerAria);
      setLabelWithIcon(btnCloseQuickSettings, L.quickCloseBtn);
      if (btnCloseQuickSettingsBottom) setTextIfChanged(btnCloseQuickSettingsBottom, L.quickDoneBtn);
      syncWelcomeCard();
      syncModalIsolation();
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
        const sel = $(selId);
        if (sel && sel.options) {
          for (let i = 0; i < sel.options.length; i++) {
            const opt = sel.options[i];
            if (opt && catLabels[opt.value]) opt.textContent = catLabels[opt.value];
          }
        }
      });
      setTxt('btnLearnToPlay', L.openPracticeHubBtn || L.learnToPlayBtn);
      setTxt('btnNavLearn', L.learnToPlayBtn);
      if ($('optStrideUnder6') && L.optStrideUnder6) setTextIfChanged($('optStrideUnder6'), L.optStrideUnder6);
      setTxt('btnWelcomePlayNow', L.welcomePlayNowBtn);
      setTxt('sumWelcomeOptions', L.welcomeMoreOptionsSummary);
      setTxt('btnRestartHunt', L.restartHuntBtn);
    }

    function applyLangRecoveryAndManual(L, help, w) {
      const { setTxt, setRich, setAria } = w;
      setTxt('btnExitHunt', L.exitHuntBtn);
      setTxt('audioRecoveryTitle', L.audioRecoveryTitle);
      setTxt('audioRecoveryDesc', L.audioRecoveryDesc);
      setTxt('btnAudioRecoveryRetry', L.audioRecoveryRetryBtn);
      setTxt('btnAudioRecoveryRestart', L.restartHuntBtn);
      setTxt('btnAudioRecoveryExit', L.exitHuntBtn);
      setTxt('posRecoveryTitle', L.posRecoveryTitle);
      setTxt('posRecoveryDesc', getPosRecoveryDesc(L));
      const sb = $('storageStatusBanner');
      if (sb && !sb.classList.contains('hidden') && L.msgStorageSessionOnly) {
        setTextIfChanged(sb, L.msgStorageSessionOnly);
      }
      setTxt('btnPosRecoveryStationary', L.posRecoveryStationaryBtn);
      setTxt('btnPosRecoveryRecenter', L.posRecoveryRecenterBtn);
      if (introNextActionCard && !introNextActionCard.classList.contains('hidden')) {
        const introArch = getCreatureById((state.introHunt && state.introHunt.creatureId) || 'cricket');
        const introName = introArch && introArch.names ? (introArch.names[state.lang] || introArch.names.en) : '';
        if (introNextTitle && typeof L.introNextTitle === 'function') setTextIfChanged(introNextTitle, L.introNextTitle(introName));
        if (introNextDesc && typeof L.introNextDesc === 'function') setTextIfChanged(introNextDesc, L.introNextDesc(introName));
      }
      setTxt('btnIntroNextHunt', L.introNextHuntBtn);
      setTxt('btnIntroOpenCollection', stripTrailingIcon(L.tabCollection));
      setTxt('btnWhatDidIHear', L.whatDidIHearBtn);
      if (typeof syncLearningLabels === 'function') syncLearningLabels();
      updateAgeProfileSummary();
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
      syncQuickDrawerMode();
      updateIndoorSensorStatus(true);
    }

    function applyLangSettingsGroups(L, w) {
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
      if (btnOpenIndoorQuick) setTextIfChanged(btnOpenIndoorQuick, L.btnOpenIndoorQuick);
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
      if (btnTestAudio) setLabelWithIcon(btnTestAudio, L.testAudioBtn);
      if (btnSimMode) setLabelWithIcon(btnSimMode, L.switchToSimBtn);
      setTxt('lblSimTurnStep', L.simTurnStepLabel);
      setTxt('lblComputerControls', L.computerControlsOpt);
      setRich('phoneSimTitle', L.phoneSimTitle);
      setTxt('phoneSimHint', L.phoneSimHint);
      setAria('phoneSwipeSurface', L.phoneSimAria);
      setTxt('lblIndoorGuide', L.indoorGuide);
      if (btnIndoorStartCenter) setLabelWithIcon(btnIndoorStartCenter, L.indoorStartCenterBtn);
      if (btnHomeCheckInPlay && L.homeCheckInBtn) setLabelWithIcon(btnHomeCheckInPlay, L.homeCheckInBtn);
      if (btnBeckon && L.beckonBtn) setLabelWithIcon(btnBeckon, L.beckonBtn);
      setTxt('lblIndoorRadius', L.indoorRadiusLabel);
      if (indoorRadiusVal) indoorRadiusVal.textContent = `${state.indoorRadiusM.toFixed(1)} m`;
      setTxt('lblIndoorCatch', L.indoorCatchLabel);
      if (indoorCatchVal) indoorCatchVal.textContent = `${state.indoorCatchRadiusM.toFixed(1)} m`;
      setTxt('lblJumpLure', L.jumpLureLabel);
      if (jumpLureVal) jumpLureVal.textContent = formatLureDist(state.jumpLureM);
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
      if (btnCalibrateHeadingIndoor) setLabelWithIcon(btnCalibrateHeadingIndoor, L.calibrateBtn);
    }

    function applyLangUpdatesAndCollection(L, isExp, w) {
      const { setTxt, setRich, setAria } = w;
      if (btnCheckUpdate) setLabelWithIcon(btnCheckUpdate, L.checkUpdateBtn);
      if ($('btnOfflinePrepare') && L.learning && L.learning.offlinePrepareBtn) {
        setTextIfChanged($('btnOfflinePrepare'), L.learning.offlinePrepareBtn);
      }
      setTxt('grpAppUpdates', L.grpAppUpdates);
      setTxt('lblCleanUpdateHint', L.lblCleanUpdateHint);
      if (btnCleanUpdate) setTextIfChanged(btnCleanUpdate, L.cleanUpdateBtn);
      setTxt('lblOutdoorSetupHint', L.lblOutdoorSetupHint);
      if (btnOpenOutdoorQuick) setTextIfChanged(btnOpenOutdoorQuick, L.btnOpenOutdoorQuick);
      setTxt('lblSavedDrillsGroup', L.lblSavedDrillsGroup);
      if (btnCopyDiag) setTextIfChanged(btnCopyDiag, L.copyDiagBtn);
      setTxt('lblBugReportNote', L.reportNoteLabel);
      if (bugReportNoteInput && L.reportNotePlaceholder) bugReportNoteInput.placeholder = L.reportNotePlaceholder;
      if (btnSendReport) setTextIfChanged(btnSendReport, L.sendReportBtn);
      if (typeof updateBetaBannerLabel === 'function') updateBetaBannerLabel();
      else setTxt('betaBannerSummary', L.betaBannerSummary);
      setTxt('betaBannerHint', L.betaBannerHint);
      setTxt('lblBetaReportNote', L.reportNoteLabel);
      if (betaReportNoteInput && L.reportNotePlaceholder) betaReportNoteInput.placeholder = L.reportNotePlaceholder;
      if (btnBetaSendReport) setTextIfChanged(btnBetaSendReport, L.sendReportBtn);
      setRich('collectionHeading', isExp ? L.explorerCollectionTitle : L.collectionTitle);
      setTxt('storybookHeading', isExp ? L.explorerStorybookHeading : L.storybookHeading);
      setTxt('collectionCreaturesHeading', isExp ? L.explorerCreaturesHeading : L.collectionCreaturesHeading);
      if (btnFairytaleChorus) {
        const chorusIdleLbl = isExp ? L.explorerChorusBtn : L.btnFairytaleChorus;
        setLabelWithIcon(btnFairytaleChorus, state.collectionChorusPlaying ? L.btnStopChorus : chorusIdleLbl);
      }
      setLabelWithIcon(btnSaveRoute, L.saveRouteBtn);
      setTxt('lblHomeAnchor', L.homeAnchorOpt);
      setTxt('lblAmbientBreeze', L.ambientBreezeOpt);
      setTxt('lblStepSounds', L.stepSoundsOpt);
      setTxt('lblShakeGreet', L.shakeGreetOpt);
      setTxt('lblSummaryGroup', L.summaryGroup);
      if (btnRepeatTutorial) setLabelWithIcon(btnRepeatTutorial, L.repeatTutorialBtn);
      btnSkipTutorial.textContent = L.skipTutorial;
      tutorialTitle.textContent = L.tutorialTitle;
      tutorialStepBadge.textContent = L.tutStepBadge(Math.max(1, state.tutorialStep), tutorialTotalSteps());
      if (state.tutorialStep > 0) {
        tutorialText.textContent = getTutorialStepText(state.tutorialStep);
      }
      if (!state.activeRiddle && riddleTitle) {
        riddleTitle.textContent = `${L.riddleCardAria}!`;
      }
    }

    function applyLangOutdoorAndModes(L, isExp, w) {
      const { setTxt, setRich, setAria } = w;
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
      if (btnOutdoorRecenter) setLabelWithIcon(btnOutdoorRecenter, L.outdoorRecenterBtn);
      if (btnMode) btnMode.classList.toggle('primary', state.mode !== 'gps');
      const indoorSwitchWrap = $('settingsIndoorSwitchWrap');
      if (indoorSwitchWrap) indoorSwitchWrap.classList.toggle('hidden', state.mode === 'indoor');
      if (outdoorImportInput) {
        if (outdoorImportInput.placeholder !== L.importPlaceholder) outdoorImportInput.placeholder = L.importPlaceholder;
        setAttrIfChanged(outdoorImportInput, 'aria-label', L.importInputAria);
      }
      if (btnOutdoorImportApply) setTextIfChanged(btnOutdoorImportApply, L.importApplyBtn);
      if (btnOutdoorImportCancel) setTextIfChanged(btnOutdoorImportCancel, L.importCancelBtn);
      if (btnShareBannerOutdoor) setTextIfChanged(btnShareBannerOutdoor, L.btnShareBannerOutdoor);
      if (btnShareBannerClose) setTextIfChanged(btnShareBannerClose, L.importCancelBtn);
      syncOutdoorModeUI();
      renderCustomZoneUI();
      renderLinearRouteUI();
      setTxt('lblHeadsetMode', L.headsetModeLabel);
      setTxt('optHeadsetHandsFree', L.headsetHandsFree);
      setTxt('optHeadsetPauseSafe', L.headsetPauseSafe);
      setTxt('optHeadsetOff', L.headsetOff);
      setTxt('lblHeadsetHint', L.headsetHint);
      setLabelWithIcon(btnCalibrateHeading, L.calibrateBtn);
      if (routeNameInput) routeNameInput.placeholder = L.routePlaceholder;
      setTxt('lblToneStyle', L.lblToneStyle);
      setTxt('optToneFairytale', L.optToneFairytale);
      setTxt('optToneExplorer', L.optToneExplorer);
      setTxt('lblRiddlesEnabled', L.riddlesEnabledOpt);
      setTxt('lblMovementChallenges', L.movementEnabledOpt);
      setTxt('lblHomePortal', isExp ? L.explorerPortalOpt : L.homePortalOpt);
      syncHomePortalCheckbox();
      if (btnDeliverPortal) setLabelWithIcon(btnDeliverPortal, isExp ? L.explorerPortalDeliverBtn : (L.portalBannerDeliverBtn || L.portalDeliverBtn));
      if (indoorBoundaryBanner && L.indoorBoundaryBannerAria) setAttrIfChanged(indoorBoundaryBanner, 'aria-label', L.indoorBoundaryBannerAria);
      if (indoorBoundaryTitle && L.indoorBoundaryTitle) setTextIfChanged(indoorBoundaryTitle, L.indoorBoundaryTitle);
      if (btnResetCenterNow && L.resetCenterNowBtn) setTextIfChanged(btnResetCenterNow, L.resetCenterNowBtn);
      if (typeof syncStartPromptCard === 'function') syncStartPromptCard();
      if (typeof syncIndoorRoomUI === 'function') syncIndoorRoomUI({ refreshList: true });
      if (typeof syncStrideCalUI === 'function') syncStrideCalUI();
      setTxt('lblCalmMode', L.calmModeOpt);
      setTxt('lblFocusDuck', L.focusDuckOpt);
      setTxt('lblHighContrast', L.highContrastOpt);
      setTxt('lblCviFocus', L.cviFocusOpt);
      setAria('cviFocusCard', L.cviFocusAria);
      if (btnCviHint) setTextIfChanged(btnCviHint, stripTrailingIcon(L.announceBtn));
      if (btnCviAction && !state.running) setTextIfChanged(btnCviAction, stripTrailingIcon(L.allFoundBtn));
      if (btnCviPause) setTextIfChanged(btnCviPause, stripTrailingIcon(L.pause));
      setTxt('btnCviExit', L.cviExitBtn);
      if (btnRadarPeek) setLabelWithIcon(btnRadarPeek, L.radarPeekBtn);
      if (btnSpeakOm) setLabelWithIcon(btnSpeakOm, L.speakOmBtn);
      setLabelWithIcon(btnCopyOm, L.copyOmBtn);
      setLabelWithIcon(btnExportOm, L.exportOmBtn);
      setLabelWithIcon(btnCallHome, state.callHomeActive ? L.callHomeActiveBtn : L.callHomeBtn);
      btnCallHome.removeAttribute('title');
      btnCallHome.classList.toggle('active', !!state.callHomeActive);
      setRich('settingsHeading', L.settingsTitle);
    }

    function applyLangControlsAndOsm(L, isExp, opts, w) {
      const { setTxt, setRich, setAria } = w;
      setTxt('lblLangGroup', L.langGroup);
      setTxt('lblHomeLang', L.langGroup);
      if (langSelect) setValIfChanged(langSelect, state.lang);
      if (homeLangSelect) setValIfChanged(homeLangSelect, state.lang);
      setTxt('lblRadiusGroup', L.radiusGroup);
      setTxt('lblRadiusHint', L.radiusHint);
      setTxt('lblRulesGroup', L.rulesGroup);
      setTxt('lblRulesIntro', L.rulesIntro);
      setLabelWithIcon(btnResetScore, L.resetScoreBtn);
      const uiSafetyEl = _getLangEl('uiSafety');
      if (uiSafetyEl && L.safety !== lastSafetyHtml) {
        lastSafetyHtml = L.safety;
        uiSafetyEl.innerHTML = L.safety;
      }
      const hasResumableWork = Boolean(
        state.targets.some((tg) => !tg.found) ||
        state.carriedCreatures.length > 0 ||
        state.pendingRespawns.length > 0 ||
        state.deferredPortalRespawn
      );
      const showResumeBtn = Boolean(state.hasStartedOnce && state.sessionConfigured && hasResumableWork);
      setLabelWithIcon(btnStart, state.running ? L.pause : (showResumeBtn ? L.resume : (isExp ? L.explorerStartBtn : L.start)));
      setLabelWithIcon(btnMode, state.mode === 'gps' ? L.restartGps : L.switchToGps);
      if (btnIndoorMode) setLabelWithIcon(btnIndoorMode, L.switchToIndoor);
      if (btnRecenterHome) setLabelWithIcon(btnRecenterHome, L.recenterHomeBtn);
      setTxt('lblStride', L.strideLabel);
      if (strideVal) strideVal.textContent = `${state.strideM.toFixed(2)} m`;
      setRich('lblSafeSpots', L.safeSpotsTitle);
      if (safeSpotNameInput) safeSpotNameInput.placeholder = L.safeSpotPlaceholder;
      if (btnAddSafeSpot) setLabelWithIcon(btnAddSafeSpot, L.addSafeSpotBtn);
      setTxt('lblSafeSpotRadius', L.safeSpotRadiusLabel);
      if (safeSpotRadiusVal && safeSpotRadiusSlider) safeSpotRadiusVal.textContent = `${parseFloat(safeSpotRadiusSlider.value).toFixed(1)} m`;
      if (btnToggleRadarEdit) setLabelWithIcon(btnToggleRadarEdit, state.radarEditMode ? L.radarEditOnBtn : L.radarEditOffBtn);
      if (btnClearSafeSpots) setLabelWithIcon(btnClearSafeSpots, L.clearSafeSpotsBtn);
      setRich('lblOsmGroup', L.osmTitle);
      setTxt('lblOsmMode', L.osmModeLabel);
      setTxt('optOsmParksPaths', L.osmParksPaths);
      setTxt('optOsmPathsOnly', L.osmPathsOnly);
      setTxt('optOsmOff', L.osmOff);
      setTxt('lblAvoidStairs', L.avoidStairsOpt);
      setTxt('lblOsmPreset', L.osmPresetLabel);
      setTxt('optOsmPresetGps', L.osmPresetGps);
      if (osmPresetSelect && osmPresetSelect.options) {
        for (const opt of Array.from(osmPresetSelect.options)) {
          if (opt.value === 'klambratun') setTextIfChanged(opt, L.presetKlambratun);
          else if (opt.value === 'laugardalur') setTextIfChanged(opt, L.presetLaugardalur);
          else if (opt.value === 'tjornin') setTextIfChanged(opt, L.presetTjornin);
          else if (opt.value === 'vedurstofuhaed') setTextIfChanged(opt, L.presetVedurstofuhaed);
          else if (opt.value === 'raudavatn') setTextIfChanged(opt, L.presetRaudavatn);
          else if (opt.value === 'oskjuhlid') setTextIfChanged(opt, L.presetOskjuhlid);
        }
      }
      if (btnFetchOsm) setLabelWithIcon(btnFetchOsm, L.fetchOsmBtn);
      if (opts && opts.langChanged) {
        renderSafeSpots();
        renderRoutes();
      }
      updateOsmStatusUI();
      setLabelWithIcon(btnRespawn, L.respawn);
      setLabelWithIcon(btnDropHere, L.dropHere);
      setTxt('lblSrMode', L.srModeOpt);
      setTxt('lblHeadShadow', L.headShadowOpt);
      setTxt('lblAutoAnnounce', L.autoAnnounceOpt);
      setTxt('lblFocusSparkle', L.focusSparkleOpt);
      setTxt('lblSpeech', L.speechOpt);
      setTxt('lblVolume', L.volume);
      setTxt('uiLogTitle', L.logTitle);
      setTxt('lblFacing', L.facing);
      setTxt('lblNearest', L.nearest);
      setTxt('lblFound', state.tutorialStep > 0 ? L.found : L.caughtLabel);
      setLabelWithIcon(btnAnnounce, L.announceBtn);
      setRich('btnTurnLeft', L.turnLeft);
      setRich('btnWalkFwd', L.walkFwd);
      setRich('btnTurnRight', L.turnRight);
      setRich('btnWalkBack', L.walkBack);
      setRich('btnPhoneTurnLeft', L.turnLeft);
      setRich('btnPhoneWalkFwd', L.walkFwd);
      setRich('btnPhoneTurnRight', L.turnRight);
      setRich('btnPhoneWalkBack', L.walkBack);
      setLabelWithIcon(btnRepeatRiddle, L.repeatRiddle);
      if (btnRepeatMovement) setLabelWithIcon(btnRepeatMovement, L.repeatMovement);
      const encPauseLbl = state.running ? L.pause : L.resume;
      if (btnRiddlePause) setLabelWithIcon(btnRiddlePause, encPauseLbl);
      if (btnMovementPause) setLabelWithIcon(btnMovementPause, encPauseLbl);
      if (btnMovementSkip) btnMovementSkip.textContent = L.movementSkipBtn;
      if (btnMovementStep && !state.activeMovement) setLabelWithIcon(btnMovementStep, L.movementStepBtn('steps'));
      if (movementTitle && !state.activeMovement) setLabelWithIcon(movementTitle, L.movementCardTitle);
      setTxt('riddleHint', state.displayMode === 'simple' && !chkSrMode.checked ? L.riddleSwipeHint : L.riddleHint);
      if (state.levelBannerOpen) {
        const lvlNames = L.levelNames;
        const lvlName = lvlNames[Math.min(state.level - 1, lvlNames.length - 1)];
        setLabelWithIcon(victoryTitle, L.levelUpTitle(state.level, lvlName));
        victoryRule.textContent = L.levelRuleSummary(getActiveLevelRules());
        setLabelWithIcon(btnPlayAgain, L.continueLevelBtn(state.level));
      } else {
        setLabelWithIcon(victoryTitle, L.victoryTitle);
        victoryRule.textContent = '';
        setLabelWithIcon(btnPlayAgain, L.playAgainBtn);
      }
      setLabelWithIcon(btnVictoryCollection, L.viewCollectionBtn);

    }

    function applyLanguage(opts = {}) {
      if (opts && opts.langChanged) {
        clearTtsBuffers();
        pruneInactiveWebAudioLangs(state.lang);
      }
      const L = t();
      const help = HELP_CONTENT[state.lang];
      const isExp = state.toneStyle === 'explorer';
      const w = makeWriters();

      applyLangShellAndQuick(L, isExp, w);
      applyLangRecoveryAndManual(L, help, w);
      applyLangSettingsGroups(L, w);
      applyLangUpdatesAndCollection(L, isExp, w);
      applyLangOutdoorAndModes(L, isExp, w);
      applyLangControlsAndOsm(L, isExp, opts, w);

      syncSliderAria();
      applyDisplayVisibility();
      renderLevelRules();
      updateSummaryBox();
      if (opts && opts.langChanged && state.activeRiddle) refreshActiveRiddleLocale();
      if (state.activeMovement) {
        renderMovementCard();
        if (opts && opts.langChanged && state.running) playActiveMovementAudio(true);
      }
      if ((opts && opts.langChanged) || state.activeTab === 'collection') renderCollection();
      if ($('btnWelcomeHearStory') && L.storyUi && L.storyUi.btnHearIntro) {
        setTextIfChanged($('btnWelcomeHearStory'), L.storyUi.btnHearIntro);
      }
      if (typeof syncStoryPlayerLocale === 'function') syncStoryPlayerLocale(Boolean(opts && opts.langChanged));
      renderUI(undefined, true);
      if (!isBrowsingMenus()) updateIndoorSensorStatus(true);
      if (state.running) updateMediaMetadata(true);
    }

  function syncSliderAria() {
    if (volSlider) {
      const v = Number.isFinite(parseFloat(volSlider.value)) ? parseFloat(volSlider.value) : 0.85;
      setAttrIfChanged(volSlider, 'aria-valuetext', `${Math.round(v * 100)}%`);
    }
    if (indoorRadiusSlider) {
      setAttrIfChanged(indoorRadiusSlider, 'aria-valuetext', `${state.indoorRadiusM.toFixed(1)} m`);
    }
    if (indoorCatchSlider) {
      setAttrIfChanged(indoorCatchSlider, 'aria-valuetext', `${state.indoorCatchRadiusM.toFixed(1)} m`);
    }
    if (jumpLureSlider) {
      setAttrIfChanged(jumpLureSlider, 'aria-valuetext', formatLureDist(state.jumpLureM));
    }
    if (strideSlider) {
      setAttrIfChanged(strideSlider, 'aria-valuetext', `${state.strideM.toFixed(2)} m`);
    }
    if (safeSpotRadiusSlider) {
      const sr = Number.isFinite(parseFloat(safeSpotRadiusSlider.value)) ? parseFloat(safeSpotRadiusSlider.value) : 2.5;
      setAttrIfChanged(safeSpotRadiusSlider, 'aria-valuetext', `${sr.toFixed(1)} m`);
    }
    if (radiusSlider) {
      setAttrIfChanged(radiusSlider, 'aria-valuetext', `${state.playRadiusM} m`);
    }
    if (spawnMinInput) {
      setAttrIfChanged(spawnMinInput, 'aria-valuetext', `${state.outdoorSpawnMinM} m`);
    }
    if (spawnMaxInput) {
      const maxTxt = state.outdoorSpawnMaxM > 0 ? `${state.outdoorSpawnMaxM} m` : `${t().spawnExactShort || 'Exact'} (${state.outdoorSpawnMinM} m)`;
      setAttrIfChanged(spawnMaxInput, 'aria-valuetext', maxTxt);
    }
    if (startPromptIndoorRadius) {
      setAttrIfChanged(startPromptIndoorRadius, 'aria-valuetext', `${state.indoorRadiusM.toFixed(1)} m`);
    }
    if (startPromptOutdoorRadius) {
      setAttrIfChanged(startPromptOutdoorRadius, 'aria-valuetext', `${state.playRadiusM} m`);
    }
  }

    function reset() {
      lastSafetyHtml = '';
      _langElCache.clear();
    }

    function dispose() {
      reset();
    }

    return {
      applyLanguage,
      syncSliderAria,
      reset,
      dispose
    };
  }

  const api = { createUiLanguageController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.UiLanguage = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

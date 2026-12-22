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
      if (_c.deps.dom && typeof _c.deps.dom.get === 'function') return _c.deps.dom.get(id);
      if (_c.deps[id] !== undefined) return _c.deps[id];
      let el = _c._langElCache.get(id);
      if (!el && typeof _c.deps.$ === 'function') {
        el = _c.deps.$(id);
        if (el) _c._langElCache.set(id, el);
      }
      return el;
    }

  function __a11y(_c) {
      return _c.deps.a11y || _c.deps;
    }

  function _makeWriters(_c) {
      return {
        setTxt: (id, val) => { const el = __getLangEl(_c, id); if (el && val !== undefined) __a11y(_c).setTextIfChanged(el, val); },
        setRich: (id, val) => { const el = __getLangEl(_c, id); if (el && val !== undefined) __a11y(_c).setLabelWithIcon(el, val); },
        setAria: (id, val) => { const el = __getLangEl(_c, id); if (el && val !== undefined) __a11y(_c).setAttrIfChanged(el, 'aria-label', val); }
      };
    }

  function _applyLangShellAndQuick(_c, L, isExp, w) {
      const { setTxt, setRich, setAria } = w;
      if (document.documentElement.lang !== _c.deps.state.lang) document.documentElement.lang = _c.deps.state.lang;
      if (document.title !== L.title) document.title = L.title;
      setTxt('uiTitle', L.title);
      setTxt('uiSubtitle', isExp ? L.explorerSubtitle : L.subtitle);
      if (__getLangEl(_c, 'tabPlay')) { __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'tabPlay'), L.tabPlay); __a11y(_c).setAttrIfChanged(__getLangEl(_c, 'tabPlay'), 'aria-label', __a11y(_c).stripTrailingIcon(L.tabPlay)); }
      if (__getLangEl(_c, 'tabCollection')) { __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'tabCollection'), L.tabCollection); __a11y(_c).setAttrIfChanged(__getLangEl(_c, 'tabCollection'), 'aria-label', __a11y(_c).stripTrailingIcon(L.tabCollection)); }
      if (__getLangEl(_c, 'tabSettings')) { __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'tabSettings'), L.tabSettings); __a11y(_c).setAttrIfChanged(__getLangEl(_c, 'tabSettings'), 'aria-label', __a11y(_c).stripTrailingIcon(L.tabSettings)); }
      setAria('modeRadioGroup', L.modeBarAria);
      setTxt('lblModeChkIndoor', L.modeChkIndoor);
      setTxt('lblModeChkOutdoor', L.modeChkOutdoor);
      setTxt('lblQuickSettingsBtn', L.quickSettingsBtn);
      setAria('quickSettingsDrawer', L.quickDrawerAria);
      __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnCloseQuickSettings'), L.quickCloseBtn);
      if (__getLangEl(_c, 'btnCloseQuickSettingsBottom')) __a11y(_c).setTextIfChanged(__getLangEl(_c, 'btnCloseQuickSettingsBottom'), L.quickDoneBtn);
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
        const sel = __getLangEl(_c, selId);
        if (sel && sel.options) {
          for (let i = 0; i < sel.options.length; i++) {
            const opt = sel.options[i];
            if (opt && catLabels[opt.value]) opt.textContent = catLabels[opt.value];
          }
        }
      });
      setTxt('btnLearnToPlay', L.openPracticeHubBtn || L.learnToPlayBtn);
      setTxt('btnNavLearn', L.learnToPlayBtn);
      if (__getLangEl(_c, 'optStrideUnder6') && L.optStrideUnder6) __a11y(_c).setTextIfChanged(__getLangEl(_c, 'optStrideUnder6'), L.optStrideUnder6);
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
      const sb = __getLangEl(_c, 'storageStatusBanner');
      if (sb && !sb.classList.contains('hidden') && L.msgStorageSessionOnly) {
        __a11y(_c).setTextIfChanged(sb, L.msgStorageSessionOnly);
      }
      setTxt('btnPosRecoveryStationary', L.posRecoveryStationaryBtn);
      setTxt('btnPosRecoveryRecenter', L.posRecoveryRecenterBtn);
      if (__getLangEl(_c, 'introNextActionCard') && !__getLangEl(_c, 'introNextActionCard').classList.contains('hidden')) {
        const introArch = _c.deps.getCreatureById((_c.deps.state.introHunt && _c.deps.state.introHunt.creatureId) || 'cricket');
        const introName = introArch && introArch.names ? (introArch.names[_c.deps.state.lang] || introArch.names.en) : '';
        if (__getLangEl(_c, 'introNextTitle') && typeof L.introNextTitle === 'function') __a11y(_c).setTextIfChanged(__getLangEl(_c, 'introNextTitle'), L.introNextTitle(introName));
        if (__getLangEl(_c, 'introNextDesc') && typeof L.introNextDesc === 'function') __a11y(_c).setTextIfChanged(__getLangEl(_c, 'introNextDesc'), L.introNextDesc(introName));
      }
      setTxt('btnIntroNextHunt', L.introNextHuntBtn);
      setTxt('btnIntroOpenCollection', __a11y(_c).stripTrailingIcon(L.viewCollectionBtn || L.tabCollection));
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
      if (__getLangEl(_c, 'btnOpenIndoorQuick')) __a11y(_c).setTextIfChanged(__getLangEl(_c, 'btnOpenIndoorQuick'), L.btnOpenIndoorQuick);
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
      if (__getLangEl(_c, 'btnTestAudio')) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnTestAudio'), L.testAudioBtn);
      if (__getLangEl(_c, 'btnSimMode')) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnSimMode'), L.switchToSimBtn);
      setTxt('lblSimTurnStep', L.simTurnStepLabel);
      setTxt('lblComputerControls', L.computerControlsOpt);
      setRich('phoneSimTitle', L.phoneSimTitle);
      setTxt('phoneSimHint', L.phoneSimHint);
      setAria('phoneSwipeSurface', L.phoneSimAria);
      setTxt('lblIndoorGuide', L.indoorGuide);
      if (__getLangEl(_c, 'btnIndoorStartCenter')) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnIndoorStartCenter'), L.indoorStartCenterBtn);
      if (__getLangEl(_c, 'btnHomeCheckInPlay') && L.homeCheckInBtn) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnHomeCheckInPlay'), L.homeCheckInBtn);
      if (__getLangEl(_c, 'btnBeckon') && L.beckonBtn) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnBeckon'), L.beckonBtn);
      setTxt('lblIndoorRadius', L.indoorRadiusLabel);
      if (__getLangEl(_c, 'indoorRadiusVal')) __getLangEl(_c, 'indoorRadiusVal').textContent = `${_c.deps.state.indoorRadiusM.toFixed(1)} m`;
      setTxt('lblIndoorCatch', L.indoorCatchLabel);
      if (__getLangEl(_c, 'indoorCatchVal')) __getLangEl(_c, 'indoorCatchVal').textContent = `${_c.deps.state.indoorCatchRadiusM.toFixed(1)} m`;
      setTxt('lblJumpLure', L.jumpLureLabel);
      if (__getLangEl(_c, 'jumpLureVal')) __getLangEl(_c, 'jumpLureVal').textContent = _c.deps.formatLureDist(_c.deps.state.jumpLureM);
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
      if (__getLangEl(_c, 'btnCalibrateHeadingIndoor')) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnCalibrateHeadingIndoor'), L.calibrateBtn);
    }

  function _applyLangUpdatesAndReports(_c, L, w) {
      const { setTxt } = w;
      if (__getLangEl(_c, 'btnCheckUpdate')) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnCheckUpdate'), L.checkUpdateBtn);
      if (__getLangEl(_c, 'btnOfflinePrepare') && L.learning && L.learning.offlinePrepareBtn) {
        __a11y(_c).setTextIfChanged(__getLangEl(_c, 'btnOfflinePrepare'), L.learning.offlinePrepareBtn);
      }
      setTxt('grpAppUpdates', L.grpAppUpdates);
      setTxt('lblCleanUpdateHint', L.lblCleanUpdateHint);
      if (__getLangEl(_c, 'btnCleanUpdate')) __a11y(_c).setTextIfChanged(__getLangEl(_c, 'btnCleanUpdate'), L.cleanUpdateBtn);
      setTxt('lblOutdoorSetupHint', L.lblOutdoorSetupHint);
      if (__getLangEl(_c, 'btnOpenOutdoorQuick')) __a11y(_c).setTextIfChanged(__getLangEl(_c, 'btnOpenOutdoorQuick'), L.btnOpenOutdoorQuick);
      setTxt('lblSavedDrillsGroup', L.lblSavedDrillsGroup);
      if (__getLangEl(_c, 'btnCopyDiag')) __a11y(_c).setTextIfChanged(__getLangEl(_c, 'btnCopyDiag'), L.copyDiagBtn);
      setTxt('lblBugReportNote', L.reportNoteLabel);
      setTxt('lblDetailedBugReport', L.detailedReportOpt);
      if (__getLangEl(_c, 'bugReportNoteInput') && L.reportNotePlaceholder) __getLangEl(_c, 'bugReportNoteInput').placeholder = L.reportNotePlaceholder;
      if (__getLangEl(_c, 'btnSendReport')) __a11y(_c).setTextIfChanged(__getLangEl(_c, 'btnSendReport'), L.sendReportBtn);
      if (typeof _c.deps.updateBetaBannerLabel === 'function') _c.deps.updateBetaBannerLabel();
      else setTxt('betaBannerSummary', L.betaBannerSummary);
      setTxt('betaBannerHint', L.betaBannerHint);
      setTxt('lblBetaReportNote', L.reportNoteLabel);
      setTxt('lblBetaDetailedBugReport', L.detailedReportOpt);
      if (__getLangEl(_c, 'betaReportNoteInput') && L.reportNotePlaceholder) __getLangEl(_c, 'betaReportNoteInput').placeholder = L.reportNotePlaceholder;
      if (__getLangEl(_c, 'btnBetaSendReport')) __a11y(_c).setTextIfChanged(__getLangEl(_c, 'btnBetaSendReport'), L.sendReportBtn);
    }

  function _applyLangCollectionAndTutorial(_c, L, isExp, w) {
      const { setTxt, setRich } = w;
      setRich('collectionHeading', isExp ? L.explorerCollectionTitle : L.collectionTitle);
      setTxt('storybookHeading', isExp ? L.explorerStorybookHeading : L.storybookHeading);
      setTxt('collectionCreaturesHeading', isExp ? L.explorerCreaturesHeading : L.collectionCreaturesHeading);
      if (__getLangEl(_c, 'btnFairytaleChorus')) {
        const chorusIdleLbl = isExp ? L.explorerChorusBtn : L.btnFairytaleChorus;
        __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnFairytaleChorus'), _c.deps.state.collectionChorusPlaying ? L.btnStopChorus : chorusIdleLbl);
      }
      __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnSaveRoute'), L.saveRouteBtn);
      setTxt('lblHomeAnchor', L.homeAnchorOpt);
      setTxt('lblAmbientBreeze', L.ambientBreezeOpt);
      setTxt('lblStepSounds', L.stepSoundsOpt);
      setTxt('lblShakeGreet', L.shakeGreetOpt);
      setTxt('lblSummaryGroup', L.summaryGroup);
      if (__getLangEl(_c, 'btnRepeatTutorial')) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnRepeatTutorial'), L.repeatTutorialBtn);
      __getLangEl(_c, 'btnSkipTutorial').textContent = L.skipTutorial;
      __getLangEl(_c, 'tutorialTitle').textContent = L.tutorialTitle;
      __getLangEl(_c, 'tutorialStepBadge').textContent = L.tutStepBadge(Math.max(1, _c.deps.state.tutorialStep), _c.deps.tutorialTotalSteps());
      if (_c.deps.state.tutorialStep > 0) {
        __getLangEl(_c, 'tutorialText').textContent = _c.deps.getTutorialStepText(_c.deps.state.tutorialStep);
      }
      if (!_c.deps.state.activeRiddle && __getLangEl(_c, 'riddleTitle')) {
        __getLangEl(_c, 'riddleTitle').textContent = `${L.riddleCardAria}!`;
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
      if (__getLangEl(_c, 'btnOutdoorRecenter')) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnOutdoorRecenter'), L.outdoorRecenterBtn);
      if (__getLangEl(_c, 'btnMode')) __getLangEl(_c, 'btnMode').classList.toggle('primary', _c.deps.state.mode !== 'gps');
      const indoorSwitchWrap = __getLangEl(_c, 'settingsIndoorSwitchWrap');
      if (indoorSwitchWrap) indoorSwitchWrap.classList.toggle('hidden', _c.deps.state.mode === 'indoor');
      if (__getLangEl(_c, 'outdoorImportInput')) {
        if (__getLangEl(_c, 'outdoorImportInput').placeholder !== L.importPlaceholder) __getLangEl(_c, 'outdoorImportInput').placeholder = L.importPlaceholder;
        __a11y(_c).setAttrIfChanged(__getLangEl(_c, 'outdoorImportInput'), 'aria-label', L.importInputAria);
      }
      if (__getLangEl(_c, 'btnOutdoorImportApply')) __a11y(_c).setTextIfChanged(__getLangEl(_c, 'btnOutdoorImportApply'), L.importApplyBtn);
      if (__getLangEl(_c, 'btnOutdoorImportCancel')) __a11y(_c).setTextIfChanged(__getLangEl(_c, 'btnOutdoorImportCancel'), L.importCancelBtn);
      if (__getLangEl(_c, 'btnShareBannerOutdoor')) __a11y(_c).setTextIfChanged(__getLangEl(_c, 'btnShareBannerOutdoor'), L.btnShareBannerOutdoor);
      if (__getLangEl(_c, 'btnShareBannerClose')) __a11y(_c).setTextIfChanged(__getLangEl(_c, 'btnShareBannerClose'), L.importCancelBtn);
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
      __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnCalibrateHeading'), L.calibrateBtn);
      if (__getLangEl(_c, 'routeNameInput')) __getLangEl(_c, 'routeNameInput').placeholder = L.routePlaceholder;
      setTxt('lblToneStyle', L.lblToneStyle);
      setTxt('optToneFairytale', L.optToneFairytale);
      setTxt('optToneExplorer', L.optToneExplorer);
      setTxt('lblRiddlesEnabled', L.riddlesEnabledOpt);
      setTxt('lblMovementChallenges', L.movementEnabledOpt);
      setTxt('lblHomePortal', isExp ? L.explorerPortalOpt : L.homePortalOpt);
      _c.deps.syncHomePortalCheckbox();
      if (__getLangEl(_c, 'btnDeliverPortal')) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnDeliverPortal'), isExp ? L.explorerPortalDeliverBtn : (L.portalBannerDeliverBtn || L.portalDeliverBtn));
      if (__getLangEl(_c, 'indoorBoundaryBanner') && L.indoorBoundaryBannerAria) __a11y(_c).setAttrIfChanged(__getLangEl(_c, 'indoorBoundaryBanner'), 'aria-label', L.indoorBoundaryBannerAria);
      if (__getLangEl(_c, 'indoorBoundaryTitle') && L.indoorBoundaryTitle) __a11y(_c).setTextIfChanged(__getLangEl(_c, 'indoorBoundaryTitle'), L.indoorBoundaryTitle);
      if (__getLangEl(_c, 'btnResetCenterNow') && L.resetCenterNowBtn) __a11y(_c).setTextIfChanged(__getLangEl(_c, 'btnResetCenterNow'), L.resetCenterNowBtn);
      if (typeof _c.deps.syncStartPromptCard === 'function') _c.deps.syncStartPromptCard();
      if (typeof _c.deps.syncIndoorRoomUI === 'function') _c.deps.syncIndoorRoomUI({ refreshList: true });
      if (typeof _c.deps.syncStrideCalUI === 'function') _c.deps.syncStrideCalUI();
      setTxt('lblCalmMode', L.calmModeOpt);
      setTxt('lblFocusDuck', L.focusDuckOpt);
      setTxt('lblHighContrast', L.highContrastOpt);
      setTxt('lblCviFocus', L.cviFocusOpt);
      setAria('cviFocusCard', L.cviFocusAria);
      if (__getLangEl(_c, 'btnCviHint')) __a11y(_c).setTextIfChanged(__getLangEl(_c, 'btnCviHint'), __a11y(_c).stripTrailingIcon(L.announceBtn));
      if (__getLangEl(_c, 'btnCviAction') && !_c.deps.state.running) __a11y(_c).setTextIfChanged(__getLangEl(_c, 'btnCviAction'), __a11y(_c).stripTrailingIcon(L.allFoundBtn));
      if (__getLangEl(_c, 'btnCviPause')) __a11y(_c).setTextIfChanged(__getLangEl(_c, 'btnCviPause'), __a11y(_c).stripTrailingIcon(L.pause));
      setTxt('btnCviExit', L.cviExitBtn);
      if (__getLangEl(_c, 'btnRadarPeek')) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnRadarPeek'), L.radarPeekBtn);
      if (__getLangEl(_c, 'btnSpeakOm')) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnSpeakOm'), L.speakOmBtn);
      __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnCopyOm'), L.copyOmBtn);
      __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnExportOm'), L.exportOmBtn);
      __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnCallHome'), _c.deps.state.callHomeActive ? L.callHomeActiveBtn : L.callHomeBtn);
      __getLangEl(_c, 'btnCallHome').removeAttribute('title');
      __getLangEl(_c, 'btnCallHome').classList.toggle('active', !!_c.deps.state.callHomeActive);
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
      if (__getLangEl(_c, 'langSelect')) __a11y(_c).setValIfChanged(__getLangEl(_c, 'langSelect'), _c.deps.state.lang);
      if (__getLangEl(_c, 'homeLangSelect')) __a11y(_c).setValIfChanged(__getLangEl(_c, 'homeLangSelect'), _c.deps.state.lang);
      setTxt('lblRadiusGroup', L.radiusGroup);
      setTxt('lblRadiusHint', L.radiusHint);
      setTxt('lblRulesGroup', L.rulesGroup);
      setTxt('lblRulesIntro', L.rulesIntro);
      __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnResetScore'), L.resetScoreBtn);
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
      __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnStart'), _c.deps.state.running ? L.pause : (showResumeBtn ? L.resume : (isExp ? L.explorerStartBtn : L.start)));
      __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnMode'), _c.deps.state.mode === 'gps' ? L.restartGps : L.switchToGps);
      if (__getLangEl(_c, 'btnIndoorMode')) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnIndoorMode'), L.switchToIndoor);
      if (__getLangEl(_c, 'btnRecenterHome')) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnRecenterHome'), L.recenterHomeBtn);
      setTxt('lblStride', L.strideLabel);
      if (__getLangEl(_c, 'strideVal')) __getLangEl(_c, 'strideVal').textContent = `${_c.deps.state.strideM.toFixed(2)} m`;
    }

  function _applyLangSafeSpotsAndOsm(_c, L, opts, w) {
      const { setTxt, setRich } = w;
      setRich('lblSafeSpots', L.safeSpotsTitle);
      if (__getLangEl(_c, 'safeSpotNameInput')) __getLangEl(_c, 'safeSpotNameInput').placeholder = L.safeSpotPlaceholder;
      if (__getLangEl(_c, 'btnAddSafeSpot')) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnAddSafeSpot'), L.addSafeSpotBtn);
      setTxt('lblSafeSpotRadius', L.safeSpotRadiusLabel);
      if (__getLangEl(_c, 'safeSpotRadiusVal') && __getLangEl(_c, 'safeSpotRadiusSlider')) __getLangEl(_c, 'safeSpotRadiusVal').textContent = `${parseFloat(__getLangEl(_c, 'safeSpotRadiusSlider').value).toFixed(1)} m`;
      if (__getLangEl(_c, 'btnToggleRadarEdit')) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnToggleRadarEdit'), _c.deps.state.radarEditMode ? L.radarEditOnBtn : L.radarEditOffBtn);
      if (__getLangEl(_c, 'btnClearSafeSpots')) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnClearSafeSpots'), L.clearSafeSpotsBtn);
      setRich('lblOsmGroup', L.osmTitle);
      setTxt('lblOsmMode', L.osmModeLabel);
      setTxt('optOsmParksPaths', L.osmParksPaths);
      setTxt('optOsmPathsOnly', L.osmPathsOnly);
      setTxt('optOsmOff', L.osmOff);
      setTxt('lblAvoidStairs', L.avoidStairsOpt);
      setTxt('lblOsmPreset', L.osmPresetLabel);
      setTxt('optOsmPresetGps', L.osmPresetGps);
      if (__getLangEl(_c, 'osmPresetSelect') && __getLangEl(_c, 'osmPresetSelect').options) {
        Array.from(__getLangEl(_c, 'osmPresetSelect').options).forEach((opt) => {
          const labelKey = OSM_PRESET_LABEL_KEYS[opt.value];
          if (labelKey) __a11y(_c).setTextIfChanged(opt, L[labelKey]);
        });
      }
      if (__getLangEl(_c, 'btnFetchOsm')) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnFetchOsm'), L.fetchOsmBtn);
      if (opts && opts.langChanged) {
        _c.deps.renderSafeSpots();
        _c.deps.renderRoutes();
      }
      _c.deps.updateOsmStatusUI();
    }

  function _applyLangPlayControlsAndHud(_c, L, w) {
      const { setTxt, setRich } = w;
      __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnRespawn'), L.respawn);
      __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnDropHere'), L.dropHere);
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
      __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnAnnounce'), L.announceBtn);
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
      __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnRepeatRiddle'), L.repeatRiddle);
      if (__getLangEl(_c, 'btnRepeatMovement')) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnRepeatMovement'), L.repeatMovement);
      const encPauseLbl = _c.deps.state.running ? L.pause : L.resume;
      if (__getLangEl(_c, 'btnRiddlePause')) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnRiddlePause'), encPauseLbl);
      if (__getLangEl(_c, 'btnMovementPause')) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnMovementPause'), encPauseLbl);
      if (__getLangEl(_c, 'btnMovementSkip')) __getLangEl(_c, 'btnMovementSkip').textContent = L.movementSkipBtn;
      if (__getLangEl(_c, 'btnMovementStep') && !_c.deps.state.activeMovement) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnMovementStep'), L.movementStepBtn('steps'));
      if (__getLangEl(_c, 'movementTitle') && !_c.deps.state.activeMovement) __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'movementTitle'), L.movementCardTitle);
      setTxt('riddleHint', _c.deps.state.displayMode === 'simple' && !__getLangEl(_c, 'chkSrMode').checked ? L.riddleSwipeHint : L.riddleHint);
      if (_c.deps.state.levelBannerOpen) {
        const lvlNames = L.levelNames;
        const lvlName = lvlNames[Math.min(_c.deps.state.level - 1, lvlNames.length - 1)];
        __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'victoryTitle'), L.levelUpTitle(_c.deps.state.level, lvlName));
        __getLangEl(_c, 'victoryRule').textContent = L.levelRuleSummary(_c.deps.getActiveLevelRules());
        __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnPlayAgain'), L.continueLevelBtn(_c.deps.state.level));
      } else {
        __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'victoryTitle'), L.victoryTitle);
        __getLangEl(_c, 'victoryRule').textContent = '';
        __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnPlayAgain'), L.playAgainBtn);
      }
      __a11y(_c).setLabelWithIcon(__getLangEl(_c, 'btnVictoryCollection'), L.viewCollectionBtn);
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
      if (__getLangEl(_c, 'btnWelcomeHearStory') && L.storyUi && L.storyUi.btnHearIntro) {
        __a11y(_c).setTextIfChanged(__getLangEl(_c, 'btnWelcomeHearStory'), L.storyUi.btnHearIntro);
      }
      if (typeof _c.deps.syncStoryPlayerLocale === 'function') _c.deps.syncStoryPlayerLocale(Boolean(opts && opts.langChanged));
      _c.deps.renderUI(undefined, true);
      if (!_c.deps.isBrowsingMenus()) _c.deps.updateIndoorSensorStatus(true);
      if (_c.deps.state.running) _c.deps.updateMediaMetadata(true);
    }

  function _syncSliderAria(_c) {
    if (__getLangEl(_c, 'volSlider')) {
      const v = Number.isFinite(parseFloat(__getLangEl(_c, 'volSlider').value)) ? parseFloat(__getLangEl(_c, 'volSlider').value) : 0.85;
      __a11y(_c).setAttrIfChanged(__getLangEl(_c, 'volSlider'), 'aria-valuetext', `${Math.round(v * 100)}%`);
    }
    if (__getLangEl(_c, 'indoorRadiusSlider')) {
      __a11y(_c).setAttrIfChanged(__getLangEl(_c, 'indoorRadiusSlider'), 'aria-valuetext', `${_c.deps.state.indoorRadiusM.toFixed(1)} m`);
    }
    if (__getLangEl(_c, 'indoorCatchSlider')) {
      __a11y(_c).setAttrIfChanged(__getLangEl(_c, 'indoorCatchSlider'), 'aria-valuetext', `${_c.deps.state.indoorCatchRadiusM.toFixed(1)} m`);
    }
    if (__getLangEl(_c, 'jumpLureSlider')) {
      __a11y(_c).setAttrIfChanged(__getLangEl(_c, 'jumpLureSlider'), 'aria-valuetext', _c.deps.formatLureDist(_c.deps.state.jumpLureM));
    }
    if (__getLangEl(_c, 'strideSlider')) {
      __a11y(_c).setAttrIfChanged(__getLangEl(_c, 'strideSlider'), 'aria-valuetext', `${_c.deps.state.strideM.toFixed(2)} m`);
    }
    if (__getLangEl(_c, 'safeSpotRadiusSlider')) {
      const sr = Number.isFinite(parseFloat(__getLangEl(_c, 'safeSpotRadiusSlider').value)) ? parseFloat(__getLangEl(_c, 'safeSpotRadiusSlider').value) : 2.5;
      __a11y(_c).setAttrIfChanged(__getLangEl(_c, 'safeSpotRadiusSlider'), 'aria-valuetext', `${sr.toFixed(1)} m`);
    }
    if (__getLangEl(_c, 'radiusSlider')) {
      __a11y(_c).setAttrIfChanged(__getLangEl(_c, 'radiusSlider'), 'aria-valuetext', `${_c.deps.state.playRadiusM} m`);
    }
    if (__getLangEl(_c, 'spawnMinInput')) {
      __a11y(_c).setAttrIfChanged(__getLangEl(_c, 'spawnMinInput'), 'aria-valuetext', `${_c.deps.state.outdoorSpawnMinM} m`);
    }
    if (__getLangEl(_c, 'spawnMaxInput')) {
      const maxTxt = _c.deps.state.outdoorSpawnMaxM > 0 ? `${_c.deps.state.outdoorSpawnMaxM} m` : `${_c.deps.t().spawnExactShort || 'Exact'} (${_c.deps.state.outdoorSpawnMinM} m)`;
      __a11y(_c).setAttrIfChanged(__getLangEl(_c, 'spawnMaxInput'), 'aria-valuetext', maxTxt);
    }
    if (__getLangEl(_c, 'startPromptIndoorRadius')) {
      __a11y(_c).setAttrIfChanged(__getLangEl(_c, 'startPromptIndoorRadius'), 'aria-valuetext', `${_c.deps.state.indoorRadiusM.toFixed(1)} m`);
    }
    if (__getLangEl(_c, 'startPromptOutdoorRadius')) {
      __a11y(_c).setAttrIfChanged(__getLangEl(_c, 'startPromptOutdoorRadius'), 'aria-valuetext', `${_c.deps.state.playRadiusM} m`);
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

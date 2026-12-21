/**
 * @module game/ui-settings-bindings
 * Mode, language, display, audio, stride, update, riddle, outdoor zone/OSM, recovery, and welcome settings event bindings backed by ListenerRegistry.
 *
 * Extracted in Assignment 8D Wave 5C (ADR-001 flat two-tier UMD layout).
 * Uses _d as the injected deps parameter and ListenerRegistry for symmetric dispose().
 */
(function (root) {
  'use strict';


  const _elCacheMap = new WeakMap();
  function _el(_d, id) {
    if (_d.dom && typeof _d.dom.get === 'function') return _d.dom.get(id);
    if (id === 'radar' && _d.radarCanvas !== undefined) return _d.radarCanvas;
    if (_d[id] !== undefined) return _d[id];
    if (typeof _d.$ !== 'function') return null;
    let cache = _elCacheMap.get(_d);
    if (!cache) { cache = new Map(); _elCacheMap.set(_d, cache); }
    let el = cache.get(id);
    if (!el) { el = _d.$(id); if (el) cache.set(id, el); }
    return el;
  }
  function _a11y(_d) {
    return _d.a11y || _d;
  }

  let checkUpdateInProgress = false;
  let updateStatusFlip = false;

  function _bindModeAndLang(_d, _reg) {
  if (_el(_d, 'chkModeIndoor')) {
    _reg.on(_el(_d, 'chkModeIndoor'), 'change', () => {
      if (_d.state.mode === 'indoor') {
        _el(_d, 'chkModeIndoor').checked = true;
        _d.syncModeCheckboxes();
        return;
      }
      _d.enableIndoorMode(false, { keepTab: true, fromModeSwitch: true, wasRunning: _d.state.running });
    });
  }
  if (_el(_d, 'chkModeOutdoor')) {
    _reg.on(_el(_d, 'chkModeOutdoor'), 'change', () => {
      if (_d.state.mode === 'gps') {
        _el(_d, 'chkModeOutdoor').checked = true;
        _d.syncModeCheckboxes();
        return;
      }
      _d.enableGpsMode({ keepTab: true });
    });
  }
  if (_el(_d, 'btnHomeCheckInPlay')) {
    _reg.on(_el(_d, 'btnHomeCheckInPlay'), 'click', () => {
      _d.recenterIndoorHome(false, false);
    });
  }
  if (_el(_d, 'btnResetCenterNow')) {
    _reg.on(_el(_d, 'btnResetCenterNow'), 'click', () => {
      if (_d.state.mode !== 'indoor') {
        _d.syncPositionRecoveryUI();
        return;
      }
      _d.recenterIndoorHome(false, false);
    });
  }
  if (_el(_d, 'btnBeckon')) {
    _reg.on(_el(_d, 'btnBeckon'), 'click', () => {
      if (_el(_d, 'btnBeckon').getAttribute('aria-disabled') === 'true') return;
      _d.beckonNearestCreature();
    });
  }

  function handleLanguageSelection(newLang) {
    if (!Object.prototype.hasOwnProperty.call(_d.I18N, newLang)) return;
    if (_d.state.collectionPreviewTimerId) {
      _d.clearSchedTimeout(_d.state.collectionPreviewTimerId);
      _d.state.collectionPreviewTimerId = null;
    }
    _d.state.collectionPreviewPlaying = false;
    if (typeof _d.stopFairytaleChorus === 'function') _d.stopFairytaleChorus();
    _d.stopAllVoice();
    _d.state.lang = newLang;
    if (_d._OpsLifecycle && typeof _d._OpsLifecycle.cancelOfflinePrep === 'function') {
      _d._OpsLifecycle.cancelOfflinePrep();
    }
    if (_el(_d, 'langSelect')) _a11y(_d).setValIfChanged(_el(_d, 'langSelect'), _d.state.lang);
    if (_el(_d, 'homeLangSelect')) _a11y(_d).setValIfChanged(_el(_d, 'homeLangSelect'), _d.state.lang);
    _d.loadExternalAudioBundle(_d.state.lang);
    _d.applyLanguage({ langChanged: true });
    _d.savePrefs();
  }

  _reg.on(_el(_d, 'langSelect'), 'change', (e) => handleLanguageSelection(e.target.value));
  if (_el(_d, 'homeLangSelect')) {
    _reg.on(_el(_d, 'homeLangSelect'), 'change', (e) => handleLanguageSelection(e.target.value));
  }

  _reg.on(_el(_d, 'diffSelect'), 'change', (e) => {
    _d.state.difficulty = e.target.value;
    const rules = _d.getActiveLevelRules();
    for (const tg of _d.state.targets) {
      if (tg.found || tg.noTimeout) continue;
      const oldLimit = tg.timeLimitSec || 1;
      const frac = Math.min(0.95, (tg.elapsedSec || 0) / oldLimit);
      const dist = Math.hypot(tg.x - _d.state.player.x, tg.y - _d.state.player.y);
      tg.timeLimitSec = _d.computeTargetTimeLimit(rules, dist);
      tg.graceSec = rules.graceSec || 0;
      tg.elapsedSec = Math.round(tg.timeLimitSec * frac);
    }
    _d.renderLevelRules();
    _d.updateSummaryBox();
    _d.renderUI(undefined, true);
    _d.savePrefs();
  });

  _reg.on(_el(_d, 'activeCountSelect'), 'change', (e) => {
    _d.state.activeCountPref = e.target.value;
    _d.savePrefs();
    // Never teleport the player or destroy an active encounter; apply immediately when idle before play starts,
    // or schedule missing respawns when count increases mid-hunt.
    if (!_d.state.running && !_d.state.activeRiddle && !_d.state.activeMovement && _d.state.tutorialStep === 0 && _d.state.catchesTotal === 0) {
      _d.spawnParkTargets(false, { keepParkCenter: true });
    } else if (_d.state.running && !_d.state.introAwaitingChoice && _d.state.tutorialStep === 0 && !_d.state.activeRiddle && !_d.state.activeMovement && !_d.isPortalDeliveryPending()) {
      const targetMax = _d.getActiveLevelRules().maxActive;
      const activeNow = _d.state.targets.filter((tg) => !tg.found).length;
      const deficit = targetMax - (activeNow + _d.state.pendingRespawns.length);
      if (deficit > 0) {
        for (let k = 0; k < deficit; k++) {
          _d.scheduleRespawn(0.5 + k * 0.5, 'active_count', null);
        }
      }
    }
    _d.renderUI(undefined, true);
  });

  _reg.on(_el(_d, 'dirStyleSelect'), 'change', (e) => {
    _d.state.dirStyle = e.target.value;
    _d.renderUI(undefined, true);
    _d.savePrefs();
  });

  if (_el(_d, 'distStyleSelect')) {
    _reg.on(_el(_d, 'distStyleSelect'), 'change', (e) => {
      _d.state.distStyle = e.target.value === 'words' ? 'words' : 'meters';
      _d.renderUI(undefined, true);
      _d.savePrefs();
    });
  }

  _reg.on(_el(_d, 'headingModeSelect'), 'change', (e) => {
    _d.state.headingMode = e.target.value;
    _d.savePrefs();
  });

  _reg.on(_el(_d, 'headsetModeSelect'), 'change', (e) => {
    _d.state.headsetMode = e.target.value;
    if (_d.state.headsetMode === 'off') _d.stopMediaAnchor(false);
    else if (_d.state.running || _d.isOutdoorRecordingActive()) _d.startMediaAnchor();
    else _d.syncMediaSessionHandlers(false);
    _d.savePrefs();
  });

    return { handleLanguageSelection };
  }

  function _bindDisplayAndStride(_d, _reg) {
  // Display Mode (Simple Blind/Low-Vision vs Visual/Sighted) + individual sub-toggles
  if (_el(_d, 'displayModeSelect')) {
    _reg.on(_el(_d, 'displayModeSelect'), 'change', (e) => {
      _d.state.displayMode = e.target.value === 'visual' ? 'visual' : 'simple';
      const vis = _d.state.displayMode === 'visual';
      _d.state.showRadar = vis;
      _d.state.showHud = vis;
      _d.state.showStats = vis;
      _d.state.showCreatures = vis;
      _d.applyDisplayVisibility();
      _d.renderUI(undefined, true);
      _d.savePrefs();
    });
  }
  function _setDisplayToggleState(state, key, checked) {
    const on = !!checked;
    switch (key) {
      case 'showRadar': state.showRadar = on; break;
      case 'showHud': state.showHud = on; break;
      case 'showStats': state.showStats = on; break;
      case 'showCreatures': state.showCreatures = on; break;
      default: return;
    }
  }

  [
    [_el(_d, 'chkShowRadar'), 'showRadar'],
    [_el(_d, 'chkShowHud'), 'showHud'],
    [_el(_d, 'chkShowStats'), 'showStats'],
    [_el(_d, 'chkShowCreatures'), 'showCreatures']
  ].forEach(([chk, key]) => {
    if (!chk) return;
    _reg.on(chk, 'change', (e) => {
      _setDisplayToggleState(_d.state, key, e.target.checked);
      _d.state.displayMode = (_d.state.showRadar || _d.state.showHud || _d.state.showStats || _d.state.showCreatures) ? 'visual' : 'simple';
      _d.applyDisplayVisibility();
      _d.renderUI(undefined, true);
      _d.savePrefs();
    });
  });

  if (_el(_d, 'btnTestAudio')) _reg.on(_el(_d, 'btnTestAudio'), 'click', () => { _d.testAudio3D(); });
  if (_el(_d, 'btnSimMode')) _reg.on(_el(_d, 'btnSimMode'), 'click', () => { _d.enableSimMode(); _d.switchTab('play'); });
  if (_el(_d, 'chkComputerControls')) {
    _reg.on(_el(_d, 'chkComputerControls'), 'change', (e) => {
      _d.state.showComputerControls = !!e.target.checked;
      _d.applyDisplayVisibility();
      _d.savePrefs();
    });
  }
  if (_el(_d, 'simTurnStepSelect')) {
    _reg.on(_el(_d, 'simTurnStepSelect'), 'change', (e) => {
      _d.state.simTurnStepDeg = parseInt(e.target.value, 10) || 15;
      _d.savePrefs();
    });
  }
  if (_el(_d, 'btnIndoorStartCenter')) _reg.on(_el(_d, 'btnIndoorStartCenter'), 'click', () => { _d.startIndoorFromCenter(); });
  if (_el(_d, 'indoorRadiusSlider')) {
    _reg.on(_el(_d, 'indoorRadiusSlider'), 'input', (e) => {
      _d.state.indoorRadiusM = Math.min(20, Math.max(2, parseFloat(e.target.value) || 5));
      if (_el(_d, 'startPromptCard') && !_el(_d, 'startPromptCard').classList.contains('hidden')) {
        _d.set_startPromptDraftRadiusM(_d.state.indoorRadiusM);
        if (_el(_d, 'startPromptIndoorRadius')) _el(_d, 'startPromptIndoorRadius').value = _d.state.indoorRadiusM.toFixed(1);
        if (_el(_d, 'startPromptIndoorRadiusVal')) _a11y(_d).setTextIfChanged(_el(_d, 'startPromptIndoorRadiusVal'), `${_d.state.indoorRadiusM.toFixed(1)} m`);
      }
      if (_el(_d, 'indoorRadiusVal')) _a11y(_d).setTextIfChanged(_el(_d, 'indoorRadiusVal'), `${_d.state.indoorRadiusM.toFixed(1)} m`);
      _d.syncSliderAria();
    });
    _reg.on(_el(_d, 'indoorRadiusSlider'), 'change', () => {
      _d.savePrefs();
      if (_d.state.mode === 'indoor') {
        if (!_d.state.running && !_d.state.activeRiddle && !_d.state.activeMovement && _d.state.tutorialStep === 0 && _d.state.catchesTotal === 0 && _d.state.targets.length === 0) {
          _d.spawnParkTargets(false, { keepParkCenter: true });
        } else {
          _d.reconcileIndoorTargetsAfterConfigChange();
        }
      }
      _d.renderUI(undefined, true);
    });
  }
  if (_el(_d, 'indoorCatchSlider')) {
    _reg.on(_el(_d, 'indoorCatchSlider'), 'input', (e) => {
      _d.state.indoorCatchRadiusM = Math.min(1.5, Math.max(0.8, parseFloat(e.target.value) || 1.0));
      if (_el(_d, 'indoorCatchVal')) _a11y(_d).setTextIfChanged(_el(_d, 'indoorCatchVal'), `${_d.state.indoorCatchRadiusM.toFixed(1)} m`);
      _d.syncSliderAria();
    });
    _reg.on(_el(_d, 'indoorCatchSlider'), 'change', () => {
      _d.savePrefs();
      if (_d.state.mode === 'indoor') {
        if (!_d.validateIndoorCalibration().valid) {
          _d.enterIndoorNoValidPlacementRecovery({ clearUnfound: true, fallbackMsg: _d.t().msgInvalidIndoorCalibration });
        } else {
          _d.reconcileIndoorTargetsAfterConfigChange({ checkCaptureRadius: true });
        }
      }
      _d.renderUI(undefined, true);
    });
  }
  if (_el(_d, 'jumpLureSlider')) {
    _reg.on(_el(_d, 'jumpLureSlider'), 'input', (e) => {
      const raw = parseFloat(e.target.value);
      _d.state.jumpLureM = Math.min(1.5, Math.max(0.2, Number.isFinite(raw) ? Math.round(raw * 20) / 20 : 0.5));
      if (_el(_d, 'jumpLureVal')) _a11y(_d).setTextIfChanged(_el(_d, 'jumpLureVal'), _d.formatLureDist(_d.state.jumpLureM));
      _d.syncSliderAria();
    });
    _reg.on(_el(_d, 'jumpLureSlider'), 'change', () => {
      _d.savePrefs();
    });
  }

  if (_el(_d, 'strideProfileSelect')) {
    _reg.on(_el(_d, 'strideProfileSelect'), 'change', (e) => {
      const prof = ['under6', 'child_young', 'child_older', 'adult', 'custom'].includes(e.target.value) ? e.target.value : 'custom';
      _d.state.strideProfile = prof;
      if (_d.get_STRIDE_PRESETS()[prof]) {
        _d.state.strideM = _d.get_STRIDE_PRESETS()[prof];
        _d.state.strideActiveSource = 'preset';
        if (_el(_d, 'strideSlider')) _el(_d, 'strideSlider').value = _d.state.strideM.toFixed(2);
        if (_el(_d, 'strideVal')) _el(_d, 'strideVal').textContent = `${_d.state.strideM.toFixed(2)} m`;
        _d.syncSliderAria();
      } else if (prof === 'custom' && Number.isFinite(_d.state.personalStrideM)) {
        _d.state.strideM = _d.state.personalStrideM;
        _d.state.strideActiveSource = _d.state.personalStrideSource || 'manual';
        if (_el(_d, 'strideSlider')) _el(_d, 'strideSlider').value = _d.state.strideM.toFixed(2);
        if (_el(_d, 'strideVal')) _el(_d, 'strideVal').textContent = `${_d.state.strideM.toFixed(2)} m`;
        _d.syncSliderAria();
      }
      _d.savePrefs();
    });
  }
  if (_el(_d, 'chkAdaptiveStride')) {
    _reg.on(_el(_d, 'chkAdaptiveStride'), 'change', (e) => {
      _d.state.adaptiveStride = !!e.target.checked;
      _d.savePrefs();
    });
  }
  if (_el(_d, 'btnQuickSettings')) {
    _reg.on(_el(_d, 'btnQuickSettings'), 'click', () => {
      const opening = !_d.state.quickDrawerOpen;
      _d.setQuickDrawerOpen(opening);
      if (opening && !_d.getQuickDrawerReturnFocusEl()) _d.setQuickDrawerReturnFocusEl(_el(_d, 'btnQuickSettings'));
    });
  }
  if (_el(_d, 'btnCloseQuickSettings')) {
    _reg.on(_el(_d, 'btnCloseQuickSettings'), 'click', () => {
      _d.setQuickDrawerOpen(false, 'auto');
    });
  }
  if (_el(_d, 'ageProfileSelect')) {
    _reg.on(_el(_d, 'ageProfileSelect'), 'change', (e) => {
      _d.applyAgeProfile(e.target.value, { save: true });
    });
  }
  if (_el(_d, 'stepSensSelect')) {
    _reg.on(_el(_d, 'stepSensSelect'), 'change', (e) => {
      _d.state.indoorStepSens = ['very_light', 'light', 'medium', 'firm'].includes(e.target.value) ? e.target.value : 'medium';
      _d.savePrefs();
    });
  }
  if (_el(_d, 'indoorHeadingSelect')) {
    _reg.on(_el(_d, 'indoorHeadingSelect'), 'change', (e) => {
      _d.state.indoorHeadingMode = e.target.value === 'compass' ? 'compass' : 'gyro';
      _d.state.indoorOriginDeg = null;
      _d.savePrefs();
    });
  }
  if (_el(_d, 'chkIndoorStepTick')) {
    _reg.on(_el(_d, 'chkIndoorStepTick'), 'change', (e) => {
      _d.state.indoorStepTick = !!e.target.checked;
      _d.savePrefs();
    });
  }
  }

  function _tryWithDiag(_d, tag, label, fn) {
    try {
      fn();
    } catch (err) {
      if (_d && typeof _d.recordDiag === 'function') {
        _d.recordDiag(tag, `${label}: ${err && err.name ? err.name : 'error'}`);
      }
    }
  }

  function _getUpdateNavigator() {
    if (typeof window !== 'undefined' && window.navigator) return window.navigator;
    if (typeof navigator !== 'undefined') return navigator;
    return null;
  }

  function _waitForPendingWorker(_d, _reg, sw, pending) {
    return new Promise((resolve) => {
      let done = false;
      let offCtrl = null;
      let offState = null;
      let timer = null;
      const finish = (ok) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (offCtrl) offCtrl();
        if (offState) offState();
        resolve(ok);
      };
      timer = setTimeout(() => finish(false), 15000);
      if (sw && typeof sw.addEventListener === 'function') {
        offCtrl = _reg.on(sw, 'controllerchange', () => finish(true), { once: true });
      }
      if (pending.state === 'installed' || pending.state === 'activated') {
        _tryWithDiag(_d, 'offline', 'sw_skip_waiting_failed', () => pending.postMessage({ type: 'SKIP_WAITING' }));
        if (pending.state === 'activated') finish(true);
      } else if (typeof pending.addEventListener === 'function') {
        offState = _reg.on(pending, 'statechange', () => {
          if (pending.state === 'installed') {
            _tryWithDiag(_d, 'offline', 'sw_skip_waiting_failed', () => pending.postMessage({ type: 'SKIP_WAITING' }));
          } else if (pending.state === 'activated') {
            finish(true);
          } else if (pending.state === 'redundant') {
            finish(false);
          }
        });
      }
    });
  }

  async function _checkSwRegistrationUpdate(_d, _reg, sw) {
    if (!sw || typeof sw.getRegistration !== 'function') return { checked: false, updated: false };
    const reg = await sw.getRegistration();
    if (!reg) return { checked: false, updated: false };
    const prevActive = reg.active || null;
    let controllerChanged = false;
    const offEarlyCtrl = (typeof sw.addEventListener === 'function')
      ? _reg.on(sw, 'controllerchange', () => { controllerChanged = true; }, { once: true })
      : null;
    try {
      let updTimer = null;
      await Promise.race([
        Promise.resolve(reg.update()),
        new Promise((_, reject) => { updTimer = setTimeout(() => reject(new Error('update timeout')), 8000); })
      ]).finally(() => { if (updTimer) clearTimeout(updTimer); });
      // Because sw.js calls skipWaiting() + clients.claim(), a fast update can activate
      // BEFORE reg.update() resolves (leaving reg.waiting and reg.installing null).
      if (controllerChanged || (reg.active && reg.active !== prevActive)) {
        return { checked: true, updated: true };
      }
      const pending = reg.waiting || reg.installing;
      if (pending) {
        const activated = await _waitForPendingWorker(_d, _reg, sw, pending);
        if (activated) return { checked: true, updated: true };
      }
      return { checked: true, updated: false };
    } finally {
      if (typeof offEarlyCtrl === 'function') offEarlyCtrl();
    }
  }

  function _formatUpdateFinalMessage(L, verStr, failedOffline, checkedWithSw) {
    const withVer = (base) => (verStr && !verStr.includes('__APP_VERSION__') ? `${base} (${verStr})` : base);
    if (failedOffline) return L.msgUpdateOffline || L.msgCleanUpdateOffline;
    if (checkedWithSw) return withVer(L.msgUpdateLatest);
    return L.msgUpdateUnable || withVer(L.msgUpdateLatest);
  }

  function _makeUpdateStatusSetter(_d, updateStatusEl) {
    return (msg) => {
      if (!msg) return;
      _d.get_devSim().lastSpokenText = String(msg);
      _d.addLog(msg);
      if (updateStatusEl) {
        updateStatusFlip = !updateStatusFlip;
        // Alternating trailing NBSP forces iOS VoiceOver & TalkBack to re-announce identical repeated checks
        updateStatusEl.textContent = updateStatusFlip ? `${msg}\u00A0` : String(msg);
      } else {
        _d.announceSR(msg);
      }
    };
  }

  async function _runCheckUpdate(_d, _reg) {
    if (checkUpdateInProgress) return;
    checkUpdateInProgress = true;
    const setUpdateStatus = _makeUpdateStatusSetter(_d, _el(_d, 'updateStatusText'));
    const verEl = _el(_d, 'appVersionBadge');
    const verStr = verEl && verEl.textContent ? verEl.textContent.trim() : '';
    const startedAt = Date.now();
    const settleForVoiceOver = async (minMs = 450) => {
      if (_d.DEV_SIM_ENABLED) return;
      const remain = minMs - (Date.now() - startedAt);
      if (remain > 0) await new Promise((r) => setTimeout(r, remain));
    };

    // Unlock Web Audio synchronously inside tap gesture so subtle confirmation chime works on iOS Safari
    _tryWithDiag(_d, 'audio', 'check_update_init_audio_failed', () => _d.initAudio());
    const L = _d.t();
    setUpdateStatus(L.msgUpdateChecking);
    const nav = _getUpdateNavigator();
    if (nav && nav.onLine === false) {
      await settleForVoiceOver(350);
      _tryWithDiag(null, 'audio', 'ack', () => _d.playHeadsetAck('step')); /* intentional silent optional ack */
      setUpdateStatus(L.msgUpdateOffline || L.msgCleanUpdateOffline);
      checkUpdateInProgress = false;
      return;
    }

    let checkFailedOffline = false;
    let checkedWithSw = false;
    const sw = (nav && 'serviceWorker' in nav) ? nav.serviceWorker : null;
    try {
      const res = await _checkSwRegistrationUpdate(_d, _reg, sw);
      checkedWithSw = res.checked;
      if (res.updated) {
        _tryWithDiag(null, 'audio', 'ack', () => _d.playHeadsetAck('confirm')); /* intentional silent optional ack */
        setUpdateStatus(_d.t().msgUpdateFound || _d.t().msgCleanUpdateDone);
        checkUpdateInProgress = false;
        location.reload();
        return;
      }
    } catch (_) {
      checkFailedOffline = true;
    } finally {
      checkUpdateInProgress = false;
    }
    await settleForVoiceOver(450);
    _tryWithDiag(null, 'audio', 'ack', () => _d.playHeadsetAck(checkFailedOffline || !checkedWithSw ? 'step' : 'confirm')); /* intentional silent optional ack */
    setUpdateStatus(_formatUpdateFinalMessage(_d.t(), verStr, checkFailedOffline, checkedWithSw));
  }

  function _bindUpdateAndOutdoor(_d, _reg) {
  if (_el(_d, 'btnCheckUpdate')) {
    _reg.on(_el(_d, 'btnCheckUpdate'), 'click', () => _runCheckUpdate(_d, _reg));
  }

  if (_el(_d, 'btnCleanUpdate')) {
    _reg.on(_el(_d, 'btnCleanUpdate'), 'click', () => { _d.performCleanUpdateAndReset(); });
  }

  if (_el(_d, 'btnOpenOutdoorQuick')) {
    _reg.on(_el(_d, 'btnOpenOutdoorQuick'), 'click', () => {
      // Exploring Outdoor setup must never destroy an active indoor game or start GPS silently
      _d.state.quickDrawerPane = 'outdoor';
      _d.setQuickDrawerOpen(true);
    });
  }

  _reg.on(_el(_d, 'chkRiddlesEnabled'), 'change', (e) => {
    _d.state.riddlesExplicitUserSet = true;
    _d.state.riddlesUserOverride = e.target.checked ? 'on' : 'off';
    if (e.target.checked && _d.state.introHunt && _d.state.introHunt.active) {
      _d.state.introHunt.active = false;
    }
    if (!e.target.checked && _d.state.activeRiddle) _d.closeRiddle();
    _d.renderUI();
    _d.savePrefs();
  });

  if (_el(_d, 'chkMovementChallenges')) {
    _reg.on(_el(_d, 'chkMovementChallenges'), 'change', (e) => {
      _d.state.movementChallengesEnabled = !!e.target.checked;
      if (!_d.state.movementChallengesEnabled && _d.state.activeMovement) _d.closeMovementChallenge();
      _d.renderUI();
      _d.savePrefs();
    });
  }

    if (_el(_d, 'chkHomePortal')) {
    _reg.on(_el(_d, 'chkHomePortal'), 'change', (e) => {
      _d.state.homePortalOverride = e.target.checked ? 'on' : 'off';
      if (!_d.isHomePortalActive() && _d.state.carriedCreatures.length > 0) {
        if (_d.state.tutorialStep === 5) {
          _d.completePendingEscortsWithoutReturn({ respawnIfNeeded: false, announce: false });
          if (_d.isBrowsingMenus()) {
            _d.schedulePendingTutorialAction('finish', 0, { silentDone: false, firstDeliveredId: null });
          } else {
            _d.endTutorial(true);
          }
        } else {
          _d.completePendingEscortsWithoutReturn({ respawnIfNeeded: true, announce: true });
        }
      }
      if (_d.state.tutorialStep > 0) {
        _el(_d, 'tutorialStepBadge').textContent = _d.t().tutStepBadge(Math.min(_d.state.tutorialStep, _d.tutorialTotalSteps()), _d.tutorialTotalSteps());
      }
      _d.renderUI(undefined, true);
      _d.savePrefs();
    });
  }

  if (_el(_d, 'btnDeliverPortal')) {
    _reg.on(_el(_d, 'btnDeliverPortal'), 'click', () => {
      _d.deliverCarriedToPortal({ manualCheckIn: true });
    });
  }

  _reg.on(_el(_d, 'chkCalmMode'), 'change', () => {
    if (_d.state.ageProfile === 'under6' && !_el(_d, 'chkCalmMode').checked) {
      _el(_d, 'chkCalmMode').checked = true;
    }
    if (_el(_d, 'chkCalmMode').checked && _d.state.activeMovement && !_d.state.activeMovement.challenge.calmSafe) {
      _d.closeMovementChallenge();
    }
    _d.applyDisplayVisibility();
    _d.renderUI();
    _d.savePrefs();
  });

  _reg.on(_el(_d, 'chkHighContrast'), 'change', () => {
    _d.applyThemeFlags();
    _d.savePrefs();
  });

  if (_el(_d, 'outdoorAreaModeSelect')) {
    _reg.on(_el(_d, 'outdoorAreaModeSelect'), 'change', (e) => {
      const v = e.target.value;
      _d.state.outdoorAreaMode = ['radius', 'area', 'custom', 'linear'].includes(v) ? v : 'radius';
      if (_d.state.outdoorAreaMode !== 'custom') _d.resetCustomZoneDraft();
      if (_d.state.outdoorAreaMode !== 'linear') _d.resetLinearRouteDraft();
      _d.closeOutdoorImport(false);
      if (_d.state.outdoorAreaMode === 'custom') {
        if (!_d.hasActiveCustomZone() && _d.state.customZone.activeZoneId) {
          _d.loadCustomZoneById(_d.state.customZone.activeZoneId, { silent: true });
        } else {
          _d.reprojectActiveCustomZone();
        }
      } else if (_d.state.outdoorAreaMode === 'linear') {
        if (!_d.hasActiveLinearRoute() && _d.state.linearRoute.activeRouteId) {
          _d.loadLinearRouteById(_d.state.linearRoute.activeRouteId, { silent: true });
        } else {
          _d.reprojectActiveLinearRoute({ anchorHome: true });
        }
      }
      _d.syncOutdoorModeUI();
      _d.savePrefs();
      if (_d.state.mode !== 'indoor') {
        if ((_d.state.outdoorAreaMode === 'area' || _d.state.outdoorAreaMode === 'linear') && _d.state.osm.mode !== 'off' && !_d.state.osm.active) {
          _d.fetchOsmMapForOrigin();
        }
        if (_d.state.tutorialStep === 0 && _d.state.targets.length > 0) {
          _d.spawnParkTargets(false);
        }
        if (!_d.isBrowsingMenus()) _d.renderUI(undefined, true);
      }
    });
  }
  if (_el(_d, 'btnZoneStart')) _reg.on(_el(_d, 'btnZoneStart'), 'click', () => _d.startCustomZoneRecording());
  if (_el(_d, 'btnZoneMarkCorner')) _reg.on(_el(_d, 'btnZoneMarkCorner'), 'click', () => _d.markCustomZoneCorner());
  if (_el(_d, 'btnZoneUndoCorner')) _reg.on(_el(_d, 'btnZoneUndoCorner'), 'click', () => _d.undoCustomZoneCorner());
  if (_el(_d, 'btnZoneFinishCorners')) _reg.on(_el(_d, 'btnZoneFinishCorners'), 'click', () => _d.finishCustomZoneCorners());
  if (_el(_d, 'btnZoneCancelRecord')) _reg.on(_el(_d, 'btnZoneCancelRecord'), 'click', () => _d.cancelCustomZoneRecording());
  if (_el(_d, 'btnZoneCancelHome')) _reg.on(_el(_d, 'btnZoneCancelHome'), 'click', () => _d.cancelCustomZoneRecording());
  if (_el(_d, 'btnZoneMoveHome')) _reg.on(_el(_d, 'btnZoneMoveHome'), 'click', () => _d.moveCustomZoneHomeHere());
  if (_el(_d, 'btnZoneHomeHere')) _reg.on(_el(_d, 'btnZoneHomeHere'), 'click', () => _d.finalizeCustomZoneHome('here'));
  if (_el(_d, 'btnZoneHomeCenter')) _reg.on(_el(_d, 'btnZoneHomeCenter'), 'click', () => _d.finalizeCustomZoneHome('center'));
  if (_el(_d, 'linearTurnAngleSelect')) {
    _reg.on(_el(_d, 'linearTurnAngleSelect'), 'change', (e) => {
      const deg = Number(e.target.value);
      _d.state.linearRoute.turnAngleDeg = [25, 45, 90].includes(deg) ? deg : 25;
      _d.renderLinearRouteUI();
      _d.savePrefs();
    });
  }
  if (_el(_d, 'btnLinearStart')) _reg.on(_el(_d, 'btnLinearStart'), 'click', () => _d.startLinearRouteRecording());
  if (_el(_d, 'btnLinearUseOsm')) _reg.on(_el(_d, 'btnLinearUseOsm'), 'click', () => _d.clearActiveLinearRoute());
  if (_el(_d, 'btnLinearMarkPt')) _reg.on(_el(_d, 'btnLinearMarkPt'), 'click', () => _d.markLinearRoutePoint(true));
  if (_el(_d, 'btnLinearUndoPt')) _reg.on(_el(_d, 'btnLinearUndoPt'), 'click', () => _d.undoLinearRoutePoint());
  if (_el(_d, 'btnLinearFinish')) _reg.on(_el(_d, 'btnLinearFinish'), 'click', () => _d.finishLinearRouteRecording());
  if (_el(_d, 'btnLinearCancel')) _reg.on(_el(_d, 'btnLinearCancel'), 'click', () => _d.cancelLinearRouteRecording());
  if (_el(_d, 'btnZoneImportToggle')) _reg.on(_el(_d, 'btnZoneImportToggle'), 'click', () => _d.openOutdoorImport(_el(_d, 'btnZoneImportToggle')));
  if (_el(_d, 'btnLinearImportToggle')) _reg.on(_el(_d, 'btnLinearImportToggle'), 'click', () => _d.openOutdoorImport(_el(_d, 'btnLinearImportToggle')));
  if (_el(_d, 'btnOutdoorImportApply')) _reg.on(_el(_d, 'btnOutdoorImportApply'), 'click', () => _d.importOutdoorShareString(_el(_d, 'outdoorImportInput') ? _el(_d, 'outdoorImportInput').value : ''));
  if (_el(_d, 'btnOutdoorImportCancel')) _reg.on(_el(_d, 'btnOutdoorImportCancel'), 'click', () => _d.closeOutdoorImport(true));
  if (_el(_d, 'btnShareBannerOutdoor')) _reg.on(_el(_d, 'btnShareBannerOutdoor'), 'click', async () => {
    _d.hideShareImportBanner(false);
    _d.dismissWelcomeCard(false);
    await _d.enableGpsMode({ keepTab: true });
    _d.setQuickDrawerOpen(true);
  });
  if (_el(_d, 'btnShareBannerClose')) _reg.on(_el(_d, 'btnShareBannerClose'), 'click', () => _d.hideShareImportBanner(true));

  }

  function _bindSpawnAndAudioGesture(_d, _reg) {
  function applyOutdoorSpawnMin(val, opts = {}) {
    const parsed = parseInt(val, 10);
    if (!Number.isFinite(parsed)) return;
    const prevMin = _d.state.outdoorSpawnMinM;
    const prevMax = _d.state.outdoorSpawnMaxM;
    _d.state.outdoorSpawnMinM = Math.min(120, Math.max(5, parsed));
    if (_d.state.outdoorSpawnMaxM > 0 && _d.state.outdoorSpawnMaxM < _d.state.outdoorSpawnMinM) {
      _d.state.outdoorSpawnMaxM = _d.state.outdoorSpawnMinM;
    }
    const changed = _d.state.outdoorSpawnMinM !== prevMin || _d.state.outdoorSpawnMaxM !== prevMax;
    _d.syncOutdoorModeUI();
    if (_el(_d, 'spawnMaxInput')) _el(_d, 'spawnMaxInput').value = String(_d.state.outdoorSpawnMaxM);
    _d.syncStartPromptCard();
    if (opts.respawn && (!opts.skipIfUnchanged || changed)) {
      _d.savePrefs();
      if (_d.state.mode !== 'indoor' && _d.state.tutorialStep === 0 && _d.state.targets.length > 0) {
        _d.spawnParkTargets(false);
      }
    }
    if (opts.announce) {
      const { minM, maxM, exact } = _d.getOutdoorSpawnRange();
      const L = _d.t();
      _d.speakSystem(exact ? L.spawnDistSummaryExact(minM) : L.spawnDistSummaryRange(minM, maxM), true);
    }
  }

  function applyOutdoorSpawnMax(val, opts = {}) {
    const parsed = parseInt(val, 10);
    if (!Number.isFinite(parsed)) return;
    const prev = _d.state.outdoorSpawnMaxM;
    let clamped = Math.min(200, Math.max(0, parsed));
    // Never leave outdoorSpawnMaxM in the 1..(minM-1) dead zone where aria-valuetext disagrees with getOutdoorSpawnRange()
    if (clamped > 0 && clamped < _d.state.outdoorSpawnMinM) {
      if (prev >= _d.state.outdoorSpawnMinM && clamped < prev) {
        clamped = 0;
      } else if (prev === 0 && clamped > 0) {
        clamped = _d.state.outdoorSpawnMinM;
      } else {
        clamped = clamped < Math.ceil(_d.state.outdoorSpawnMinM / 2) ? 0 : _d.state.outdoorSpawnMinM;
      }
    }
    _d.state.outdoorSpawnMaxM = clamped;
    const changed = _d.state.outdoorSpawnMaxM !== prev;
    _d.syncOutdoorModeUI();
    if (opts.respawn && _el(_d, 'spawnMaxInput')) _el(_d, 'spawnMaxInput').value = String(_d.state.outdoorSpawnMaxM);
    _d.syncStartPromptCard();
    if (opts.respawn && (!opts.skipIfUnchanged || changed)) {
      _d.savePrefs();
      if (_d.state.mode !== 'indoor' && _d.state.tutorialStep === 0 && _d.state.targets.length > 0) {
        _d.spawnParkTargets(false);
      }
    }
    if (opts.announce) {
      const { minM, maxM, exact } = _d.getOutdoorSpawnRange();
      const L = _d.t();
      _d.speakSystem(exact ? L.spawnDistSummaryExact(minM) : L.spawnDistSummaryRange(minM, maxM), true);
    }
  }

  if (_el(_d, 'spawnMinInput')) {
    _reg.on(_el(_d, 'spawnMinInput'), 'input', () => applyOutdoorSpawnMin(_el(_d, 'spawnMinInput').value, { respawn: false }));
    _reg.on(_el(_d, 'spawnMinInput'), 'change', () => applyOutdoorSpawnMin(_el(_d, 'spawnMinInput').value, { respawn: true }));
  }
  if (_el(_d, 'btnSpawnMinDec')) {
    _reg.on(_el(_d, 'btnSpawnMinDec'), 'click', () => applyOutdoorSpawnMin(_d.state.outdoorSpawnMinM - 5, { respawn: true, announce: true, skipIfUnchanged: true }));
  }
  if (_el(_d, 'btnSpawnMinInc')) {
    _reg.on(_el(_d, 'btnSpawnMinInc'), 'click', () => applyOutdoorSpawnMin(_d.state.outdoorSpawnMinM + 5, { respawn: true, announce: true, skipIfUnchanged: true }));
  }

  if (_el(_d, 'spawnMaxInput')) {
    _reg.on(_el(_d, 'spawnMaxInput'), 'input', () => applyOutdoorSpawnMax(_el(_d, 'spawnMaxInput').value, { respawn: false }));
    _reg.on(_el(_d, 'spawnMaxInput'), 'change', () => applyOutdoorSpawnMax(_el(_d, 'spawnMaxInput').value, { respawn: true }));
  }
  if (_el(_d, 'btnSpawnMaxDec')) {
    _reg.on(_el(_d, 'btnSpawnMaxDec'), 'click', () => {
      const cur = _d.state.outdoorSpawnMaxM || 0;
      const next = cur <= _d.state.outdoorSpawnMinM ? 0 : Math.max(_d.state.outdoorSpawnMinM, cur - 5);
      applyOutdoorSpawnMax(next, { respawn: true, announce: true, skipIfUnchanged: true });
    });
  }
  if (_el(_d, 'btnSpawnMaxInc')) {
    _reg.on(_el(_d, 'btnSpawnMaxInc'), 'click', () => {
      const cur = _d.state.outdoorSpawnMaxM || 0;
      const next = (cur === 0 || cur < _d.state.outdoorSpawnMinM)
        ? Math.min(200, _d.state.outdoorSpawnMinM + 5)
        : Math.min(200, cur + 5);
      applyOutdoorSpawnMax(next, { respawn: true, announce: true, skipIfUnchanged: true });
    });
  }

  if (_el(_d, 'btnOutdoorRecenter')) {
    _reg.on(_el(_d, 'btnOutdoorRecenter'), 'click', () => {
      if (_d.state.mode === 'gps' && _d.isGpsReady && !_d.isGpsReady()) {
        _d.speakSystem(_d.t().msgGpsUnreliableStop, true);
        return;
      }
      if (_d.state.outdoorAreaMode === 'custom' && _d.hasActiveCustomZone()) {
        _d.moveCustomZoneHomeHere();
        return;
      }
      _d.state.parkCenter = { x: _d.state.player.x, y: _d.state.player.y };
      const activeOfflineKey = _d.getOfflinePresetMap(_d.state.osm.preset)
        ? _d.state.osm.preset
        : (_d.getOfflinePresetMap(_d.state.osm.autoOfflinePack) ? _d.state.osm.autoOfflinePack : '');
      if (_d.state.mode === 'gps' && _d.state.gpsOrigin && _d.state.osm.mode !== 'off') {
        if (activeOfflineKey) {
          _d.applyOfflinePresetPaths(activeOfflineKey, _d.state.gpsOrigin, { quiet: true, fallbackToPresetOrigin: false });
        } else if (!_d.state.osm.preset) {
          const lat = _d.state.gpsOrigin.lat + _d.state.player.y / 111320;
          const lon = _d.state.gpsOrigin.lon + _d.state.player.x / (111320 * Math.max(0.2, Math.cos((_d.state.gpsOrigin.lat * Math.PI) / 180)));
          _d.fetchOsmMapForOrigin({ lat, lon }, { quiet: true, useGpsFrame: true });
        }
      }
      if (_d.state.mode !== 'indoor' && _d.state.tutorialStep === 0 && _d.state.targets.length > 0) {
        _d.spawnParkTargets(false, { keepParkCenter: true });
      }
      _d.updateGpsStatusUI();
      _d.renderUI(undefined, true);
      _d.speakSystem(_d.t().msgOutdoorRecentered, true);
    });
  }

  const lblSpreadInfoEl = _el(_d, 'lblSpreadInfo');
  _reg.on(_el(_d, 'radiusSlider'), 'input', (e) => {
    const parsed = parseInt(e.target.value, 10);
    if (!Number.isFinite(parsed)) return;
    _d.state.playRadiusM = Math.min(250, Math.max(12, parsed));
    _a11y(_d).setTextIfChanged(_el(_d, 'radiusVal'), `${_d.state.playRadiusM} m`);
    _d.syncOutdoorModeUI();
    if (lblSpreadInfoEl) _a11y(_d).setTextIfChanged(lblSpreadInfoEl, _d.t().spreadInfo(Math.round(_d.getSpreadProtocol(_d.state.playRadiusM, Math.max(2, _d.getActiveLevelRules().maxActive)).minCreatureSep)));
    if (_d.state.mode !== 'indoor') {
      _d.renderUI(undefined, false);
    }
  });

  _reg.on(_el(_d, 'radiusSlider'), 'change', () => {
    _d.savePrefs();
    _d.addLog(_d.t().msgRadiusSet(_d.state.playRadiusM));
    if (_d.state.mode === 'indoor' || !_d.isOutdoorCircularRadiusActive()) return;
    const capR = _d.captureRadius();
    const maxBound = Math.max(capR + 2, _d.state.playRadiusM * 0.96);
    const activeOthers = [];
    for (const tg of _d.state.targets) {
      if (tg.found) continue;
      const dHome = Math.hypot(tg.x - _d.state.parkCenter.x, tg.y - _d.state.parkCenter.y);
      if (dHome <= maxBound && _d.isPointSafe(tg.x, tg.y, false)) {
        activeOthers.push(tg);
        continue;
      }
      const scale = dHome > 1e-6 ? (maxBound / dHome) : 1;
      const candX = dHome > maxBound ? (_d.state.parkCenter.x + (tg.x - _d.state.parkCenter.x) * scale) : tg.x;
      const candY = dHome > maxBound ? (_d.state.parkCenter.y + (tg.y - _d.state.parkCenter.y) * scale) : tg.y;
      const candDPlayer = Math.hypot(candX - _d.state.player.x, candY - _d.state.player.y);
      const minPeer = activeOthers.reduce((m, o) => Math.min(m, Math.hypot(candX - o.x, candY - o.y)), Infinity);
      if (_d.isPointSafe(candX, candY, true) && candDPlayer > capR && minPeer >= 2.0) {
        tg.x = candX;
        tg.y = candY;
        tg._lastSafeX = candX;
        tg._lastSafeY = candY;
        activeOthers.push(tg);
      } else {
        const nextPos = _d.pickOutdoorPosition(_d.state.player, activeOthers);
        if (nextPos) {
          tg.x = nextPos.x;
          tg.y = nextPos.y;
          tg._lastSafeX = nextPos.x;
          tg._lastSafeY = nextPos.y;
          activeOthers.push(tg);
        } else {
          if (tg.panner) tg.panner.disconnect();
          tg._dropAfterShrink = true;
        }
      }
    }
    _d.state.targets = _d.state.targets.filter((tg) => !tg._dropAfterShrink);
    if (_d.state.targets.filter((tg) => !tg.found).length === 0 && _d.state.running) {
      _d.state.running = false;
      _d.state.pendingRespawns = [];
      _d.state.deferredPortalRespawn = null;
      _d.stopTickLoop();
      _el(_d, 'btnStart').classList.remove('warn');
      _el(_d, 'btnStart').classList.add('primary');
      _el(_d, 'btnAnnounce').disabled = true;
      _a11y(_d).setLabelWithIcon(_el(_d, 'btnStart'), _d.state.toneStyle === 'explorer' ? _d.t().explorerStartBtn : _d.t().start);
      _d.syncSessionControlRow();
      if (!_d.isBrowsingMenus()) _d.speakSystem(_d.t().msgNoSafeSpawnRecover || _d.t().msgNoSafeSpawn, true);
    }
    _d.renderUI(undefined, true);
  });

  function resumeAudioOnGesture() {
    if ((_d.state.running || _d.isOutdoorRecordingActive()) && _d.get_audioCtx() && _d.get_audioCtx().state !== 'running') {
      _d.safeResumeAudioContext(true);
      _d.playSilentUnlockBuffer();
    }
    if ((_d.state.running || _d.isOutdoorRecordingActive()) && _d.state.headsetMode !== 'off' && _el(_d, 'mediaAnchor') && _el(_d, 'mediaAnchor').paused) {
      _d.reassertMediaAnchor();
    }
  }
  _reg.on(document, 'touchstart', resumeAudioOnGesture, { passive: true });
  _reg.on(document, 'click', resumeAudioOnGesture, { passive: true });

  _reg.on(_el(_d, 'btnStart'), 'click', () => {
    if (_d.state.indoorStarting && !_d.state.running && !_d.get_indoorStartSuperseded()) return;
    const promptOpen = Boolean(_el(_d, 'startPromptCard') && !_el(_d, 'startPromptCard').classList.contains('hidden'));
    if (!_d.state.running && !_d.state.sessionConfigured && !promptOpen && _d.state.tutorialStep === 0 && (_d.state.mode === 'indoor' || _d.state.mode === 'gps')) {
      _d.openStartPrompt();
      return;
    }
    if (!_d.state.running && promptOpen) {
      _d.closeStartPrompt(false);
      _d.state.sessionConfigured = true;
      if (_d.state.mode === 'indoor') {
        _d.startIndoorFromCenter({ allowIntroHunt: true });
        return;
      }
    }
    _d.setGameRunning(!_d.state.running, false);
  });

    return { applyOutdoorSpawnMax };
  }

  function _bindStartPromptAndRooms(_d, _reg, _h) {
    const applyOutdoorSpawnMax = _h.applyOutdoorSpawnMax;
  if (_el(_d, 'startPromptIndoorRadius')) {
    _reg.on(_el(_d, 'startPromptIndoorRadius'), 'input', (e) => {
      _d.applyProvisionalIndoorRadius(e.target.value);
    });
  }
  if (_el(_d, 'btnStartPromptIndoorChange')) {
    _reg.on(_el(_d, 'btnStartPromptIndoorChange'), 'click', () => {
      if (!_el(_d, 'startPromptCard') || _el(_d, 'startPromptCard').classList.contains('hidden')) return;
      _d.set_startPromptDraftRadiusM(_d.get_startPromptSnapshot() ? _d.get_startPromptSnapshot().indoorRadiusM : _d.state.indoorRadiusM);
      _d.set_startPromptIndoorView('configure');
      _d.syncStartPromptCard();
      if (_el(_d, 'startPromptTitle')) _d.focusSafely(_el(_d, 'startPromptTitle'));
      _d.announceStartPromptHeading();
    });
  }
  if (_el(_d, 'btnStartPromptIndoorBack')) {
    _reg.on(_el(_d, 'btnStartPromptIndoorBack'), 'click', () => {
      if (!_el(_d, 'startPromptCard') || _el(_d, 'startPromptCard').classList.contains('hidden')) return;
      _d.restoreIndoorFromSnapshot();
      _d.set_startPromptIndoorView('returning');
      _d.syncStartPromptCard();
      if (_el(_d, 'startPromptTitle')) _d.focusSafely(_el(_d, 'startPromptTitle'));
      _d.announceStartPromptHeading();
    });
  }
  if (_el(_d, 'btnStartPromptIndoorSame')) {
    _reg.on(_el(_d, 'btnStartPromptIndoorSame'), 'click', () => {
      if (_d.state.indoorStarting || _d.state.running || !_el(_d, 'startPromptCard') || _el(_d, 'startPromptCard').classList.contains('hidden')) return;
      _d.restoreIndoorFromSnapshot();
      if (!_d.validateIndoorCalibration().valid) {
        _d.speakSystem(_d.t().msgInvalidIndoorCalibration, true);
        _d.set_startPromptIndoorView('configure');
        _d.syncStartPromptCard();
        if (_el(_d, 'startPromptTitle')) _d.focusSafely(_el(_d, 'startPromptTitle'));
        return;
      }
      _d.state.sessionConfigured = true;
      _d.startIndoorFromCenter({ allowIntroHunt: true });
      _d.closeStartPrompt(true);
    });
  }
  if (_el(_d, 'btnStartPromptIndoorGo')) {
    _reg.on(_el(_d, 'btnStartPromptIndoorGo'), 'click', () => {
      if (_d.state.indoorStarting || _d.state.running || !_el(_d, 'startPromptCard') || _el(_d, 'startPromptCard').classList.contains('hidden')) return;
      _d.state.indoorRadiusM = _d.get_startPromptDraftRadiusM();
      _d.state.indoorPlayMode = 'radius';
      if (!_d.validateIndoorCalibration().valid) {
        _d.speakSystem(_d.t().msgInvalidIndoorCalibration, true);
        _d.set_startPromptIndoorView('configure');
        _d.syncStartPromptCard();
        if (_el(_d, 'startPromptTitle')) _d.focusSafely(_el(_d, 'startPromptTitle'));
        return;
      }
      _d.state.sessionConfigured = true;
      _d.state.hasPlayedIndoorBefore = true;
      _d.syncIndoorRadiusControls(_d.state.indoorRadiusM);
      _d.startIndoorFromCenter({ allowIntroHunt: true });
      _d.savePrefs();
      _d.closeStartPrompt(true);
    });
  }
  if (_el(_d, 'btnStartPromptMapRoom')) {
    _reg.on(_el(_d, 'btnStartPromptMapRoom'), 'click', () => { _d.startIndoorRoomMapping(); });
  }
  if (_el(_d, 'btnQuickMapRoom')) {
    _reg.on(_el(_d, 'btnQuickMapRoom'), 'click', () => { _d.startIndoorRoomMapping(); });
  }
  if (_el(_d, 'btnClearIndoorRoom')) {
    _reg.on(_el(_d, 'btnClearIndoorRoom'), 'click', () => { _d.clearIndoorRoomMode(true); });
  }
  if (_el(_d, 'btnRoomCorner2')) {
    _reg.on(_el(_d, 'btnRoomCorner2'), 'click', () => { _d.markIndoorRoomCorner2(); });
  }
  if (_el(_d, 'btnRoomFinish')) {
    _reg.on(_el(_d, 'btnRoomFinish'), 'click', () => { _d.finishIndoorRoomMapping(); });
  }
  if (_el(_d, 'btnRoomCancel')) {
    _reg.on(_el(_d, 'btnRoomCancel'), 'click', () => { _d.cancelIndoorRoomMapping(true); });
  }
  if (_el(_d, 'btnStrideCalStart')) _reg.on(_el(_d, 'btnStrideCalStart'), 'click', () => { _d.startStrideCalibration(); });
  if (_el(_d, 'btnStrideCalFinish')) _reg.on(_el(_d, 'btnStrideCalFinish'), 'click', () => { _d.finishStrideCalibration(); });
  if (_el(_d, 'btnStrideCalCancel')) _reg.on(_el(_d, 'btnStrideCalCancel'), 'click', () => { _d.cancelStrideCalibration(); });
  if (_el(_d, 'startPromptOutdoorRadius')) {
    _reg.on(_el(_d, 'startPromptOutdoorRadius'), 'input', (e) => {
      const parsed = parseInt(e.target.value, 10);
      if (!Number.isFinite(parsed)) return;
      _d.state.playRadiusM = Math.min(250, Math.max(12, parsed));
      if (_el(_d, 'radiusSlider')) _el(_d, 'radiusSlider').value = String(_d.state.playRadiusM);
      if (_el(_d, 'radiusVal')) _a11y(_d).setTextIfChanged(_el(_d, 'radiusVal'), `${_d.state.playRadiusM} m`);
      if (_el(_d, 'startPromptOutdoorRadiusVal')) _a11y(_d).setTextIfChanged(_el(_d, 'startPromptOutdoorRadiusVal'), `${_d.state.playRadiusM} m`);
      if (_el(_d, 'btnStartPromptRadius')) _a11y(_d).setTextIfChanged(_el(_d, 'btnStartPromptRadius'), _d.t().startPromptRadiusBtn(_d.state.playRadiusM));
      _d.syncSliderAria();
    });
  }
  if (_el(_d, 'btnStartPromptSame')) {
    _reg.on(_el(_d, 'btnStartPromptSame'), 'click', () => {
      _d.closeStartPrompt(true);
      _d.state.sessionConfigured = true;
      _d.state.hasPlayedOutdoorBefore = true;
      _d.savePrefs();
      _d.setGameRunning(true, false);
    });
  }
  if (_el(_d, 'btnStartPromptOsmArea')) {
    _reg.on(_el(_d, 'btnStartPromptOsmArea'), 'click', () => {
      const modeChanged = _d.state.outdoorAreaMode !== 'area';
      _d.state.outdoorAreaMode = 'area';
      if (_el(_d, 'outdoorAreaModeSelect')) _el(_d, 'outdoorAreaModeSelect').value = 'area';
      if (_d.state.osm.mode === 'off') {
        if (_d.getOfflinePresetMap(_d.state.osm.preset)) {
          _d.state.osm.mode = 'paths_only';
          _d.state.osm.autoFlippedPathsOnly = true;
          if (_el(_d, 'osmModeSelect')) _el(_d, 'osmModeSelect').value = 'paths_only';
        } else {
          _d.state.osm.mode = 'parks_paths';
          if (_el(_d, 'osmModeSelect')) _el(_d, 'osmModeSelect').value = 'parks_paths';
        }
      }
      _d.syncOutdoorModeUI();
      _d.state.hasPlayedOutdoorBefore = true;
      _d.state.sessionConfigured = true;
      _d.savePrefs();
      _d.closeStartPrompt(true);
      if (!_d.state.osm.active) {
        _d.fetchOsmMapForOrigin(_d.state.gpsOrigin || null, { forceRespawn: true });
      } else if (modeChanged && _d.state.tutorialStep === 0 && _d.state.targets.length > 0) {
        _d.spawnParkTargets(false);
      }
      _d.setGameRunning(true, false);
    });
  }
  if (_el(_d, 'btnStartPromptRadius')) {
    _reg.on(_el(_d, 'btnStartPromptRadius'), 'click', () => {
      _d.state.outdoorAreaMode = 'radius';
      if (_el(_d, 'outdoorAreaModeSelect')) _el(_d, 'outdoorAreaModeSelect').value = 'radius';
      _d.syncOutdoorModeUI();
      _d.state.hasPlayedOutdoorBefore = true;
      _d.state.sessionConfigured = true;
      _d.savePrefs();
      _d.closeStartPrompt(true);
      if (_d.state.tutorialStep === 0 && _d.state.targets.length > 0) _d.spawnParkTargets(false);
      _d.setGameRunning(true, false);
    });
  }
  if (_el(_d, 'btnStartPromptArea')) {
    _reg.on(_el(_d, 'btnStartPromptArea'), 'click', () => {
      _d.state.outdoorAreaMode = 'custom';
      if (_el(_d, 'outdoorAreaModeSelect')) _el(_d, 'outdoorAreaModeSelect').value = 'custom';
      _d.syncOutdoorModeUI();
      _d.state.hasPlayedOutdoorBefore = true;
      _d.state.sessionConfigured = true;
      _d.savePrefs();
      _d.closeStartPrompt(false);
      _d.setQuickDrawerOpen(true);
      _d.startCustomZoneRecording();
    });
  }
  if (_el(_d, 'btnStartPromptLinear')) {
    _reg.on(_el(_d, 'btnStartPromptLinear'), 'click', () => {
      const modeChanged = _d.state.outdoorAreaMode !== 'linear';
      _d.state.outdoorAreaMode = 'linear';
      if (_el(_d, 'outdoorAreaModeSelect')) _el(_d, 'outdoorAreaModeSelect').value = 'linear';
      if (!_d.hasActiveLinearRoute() && _d.state.linearRoute.activeRouteId) {
        _d.loadLinearRouteById(_d.state.linearRoute.activeRouteId, { silent: true });
      } else {
        _d.reprojectActiveLinearRoute({ anchorHome: true });
      }
      _d.syncOutdoorModeUI();
      _d.state.hasPlayedOutdoorBefore = true;
      _d.state.sessionConfigured = true;
      _d.savePrefs();
      _d.closeStartPrompt(true);
      if (!_d.hasActiveLinearRoute() && _d.state.osm.mode !== 'off' && !_d.state.osm.active) {
        _d.fetchOsmMapForOrigin(_d.state.gpsOrigin || null, { forceRespawn: true });
      } else if (modeChanged && _d.state.tutorialStep === 0 && _d.state.targets.length > 0) {
        _d.spawnParkTargets(false);
      }
      _d.setGameRunning(true, false);
    });
  }
  if (_el(_d, 'btnCloseQuickSettingsBottom')) {
    _reg.on(_el(_d, 'btnCloseQuickSettingsBottom'), 'click', () => {
      _d.setQuickDrawerOpen(false, 'auto');
    });
  }
  if (_el(_d, 'btnOpenIndoorQuick')) {
    _reg.on(_el(_d, 'btnOpenIndoorQuick'), 'click', () => {
      // Exploring Indoor setup must never destroy an active outdoor game
      _d.state.quickDrawerPane = 'indoor';
      _d.setQuickDrawerOpen(true);
    });
  }
  if (_el(_d, 'spawnPresetSelect')) {
    _reg.on(_el(_d, 'spawnPresetSelect'), 'change', (e) => {
      const v = e.target.value;
      if (v === 'custom') {
        if (_el(_d, 'secSpawnCustom')) _el(_d, 'secSpawnCustom').open = true;
        return;
      }
      const presetMap = { short: [10, 20], normal: [15, 30], long: [25, 50] };
      const pair = presetMap[v];
      if (!pair) return;
      _d.state.outdoorSpawnMinM = pair[0];
      _d.state.outdoorSpawnMaxM = pair[1];
      _d.syncOutdoorModeUI();
      _d.syncStartPromptCard();
      _d.savePrefs();
      if (_d.state.mode !== 'indoor' && _d.state.tutorialStep === 0 && _d.state.targets.length > 0) {
        _d.spawnParkTargets(false);
      }
      const L = _d.t();
      _d.speakSystem(L.spawnDistSummaryRange(pair[0], pair[1]), true);
    });
  }
  if (_el(_d, 'chkSpawnExact')) {
    _reg.on(_el(_d, 'chkSpawnExact'), 'change', (e) => {
      const nextMax = e.target.checked ? 0 : Math.min(200, _d.state.outdoorSpawnMinM + 10);
      applyOutdoorSpawnMax(nextMax, { respawn: true, announce: true });
    });
  }
  if (_el(_d, 'btnStartPromptCustomize')) {
    _reg.on(_el(_d, 'btnStartPromptCustomize'), 'click', () => {
      _d.state.sessionConfigured = true;
      _d.closeStartPrompt(false);
      _d.setQuickDrawerOpen(true);
    });
  }
  if (_el(_d, 'btnStartPromptCancel')) {
    _reg.on(_el(_d, 'btnStartPromptCancel'), 'click', () => _d.closeStartPrompt(true, { cancelled: true }));
  }
  if (_el(_d, 'btnNavLearn')) {
    _reg.on(_el(_d, 'btnNavLearn'), 'click', () => {
      if (_el(_d, 'welcomeCard')) _el(_d, 'welcomeCard').classList.add('hidden');
      if (document.body && document.body.classList) document.body.classList.remove('first-run');
      if (typeof _d.openLearningMenu === 'function') _d.openLearningMenu();
    });
  }
  if (_el(_d, 'btnWelcomePlayNow')) {
    _reg.on(_el(_d, 'btnWelcomePlayNow'), 'click', () => {
      _d.dismissWelcomeCard(false);
      if (_d.state.mode === 'indoor' || _d.state.mode === 'gps') {
        _d.openStartPrompt();
      } else {
        _d.setGameRunning(true, false);
      }
    });
  }

  }

  function _restoreOsmPathsAutoFlip(_d) {
    if (!_d.state.osm.autoFlippedPathsOnly) return;
    _d.state.osm.mode = 'parks_paths';
    _d.state.osm.autoFlippedPathsOnly = false;
    if (_el(_d, 'osmModeSelect')) _el(_d, 'osmModeSelect').value = 'parks_paths';
  }

  function _handleOfflineOsmPreset(_d, offMap) {
    let autoSwitched = false;
    if (_d.state.osm.mode !== 'paths_only') {
      _d.state.osm.mode = 'paths_only';
      _d.state.osm.autoFlippedPathsOnly = true;
      if (_el(_d, 'osmModeSelect')) _el(_d, 'osmModeSelect').value = 'paths_only';
      autoSwitched = true;
    }
    if (_d.state.outdoorAreaMode === 'radius') {
      _d.state.outdoorAreaMode = 'area';
      if (_el(_d, 'outdoorAreaModeSelect')) _el(_d, 'outdoorAreaModeSelect').value = 'area';
      _d.syncOutdoorModeUI();
      autoSwitched = true;
    }
    _d.savePrefs();
    _d.fetchOsmMapForOrigin(_d.OSM_PRESETS[_d.state.osm.preset], { forceRespawn: true, manual: true });
    _d.syncStartPromptCard();
    if (autoSwitched && typeof _d.t().msgPresetAutoSwitched === 'function') {
      const pName = (offMap && offMap.name) || _d.state.osm.preset;
      _d.speakSystem(_d.t().msgPresetAutoSwitched(pName), true);
    }
  }

  function _handleClearedOsmPreset(_d) {
    _d.clearOsmMapData({ statusKey: 'osmStatusIdle' });
    _restoreOsmPathsAutoFlip(_d);
    _d.savePrefs();
    _d.updateOsmStatusUI();
    _d.syncOutdoorModeUI();
    _d.syncStartPromptCard();
    if (_d.state.mode === 'gps' && _d.state.gpsOrigin && _d.state.osm.mode !== 'off') {
      _d.fetchOsmMapForOrigin(_d.state.gpsOrigin, { forceRespawn: true, manual: true });
    } else {
      _d.speakSystem(_d.t().msgOsmPresetCleared, true);
      if (_d.state.mode !== 'indoor' && _d.state.tutorialStep === 0 && _d.state.targets.length > 0) {
        _d.spawnParkTargets(false);
      }
    }
    _d.renderUI();
  }

  function _handleOsmPresetChange(_d, e) {
    _d.state.osm.preset = e.target.value;
    _d.state.osm.autoOfflinePack = '';
    const offMap = _d.getOfflinePresetMap(_d.state.osm.preset);
    if (offMap) {
      _handleOfflineOsmPreset(_d, offMap);
      return;
    }
    if (!_d.state.osm.preset) {
      _handleClearedOsmPreset(_d);
      return;
    }
    _restoreOsmPathsAutoFlip(_d);
    _d.savePrefs();
    if (_d.OSM_PRESETS[_d.state.osm.preset]) {
      _d.fetchOsmMapForOrigin(_d.OSM_PRESETS[_d.state.osm.preset], { forceRespawn: true, manual: true, useGpsFrame: _d.state.mode === 'gps' });
    }
    _d.syncStartPromptCard();
  }

  function _bindRecoveryAndIntroActions(_d, _reg) {
    if (_el(_d, 'btnAudioRecoveryRetry')) {
      _reg.on(_el(_d, 'btnAudioRecoveryRetry'), 'click', async () => {
        await _d.attemptAudioRecovery({ fromForeground: false });
      });
    }
    if (_el(_d, 'btnAudioRecoveryRestart')) _reg.on(_el(_d, 'btnAudioRecoveryRestart'), 'click', () => _d.restartCurrentHunt(true));
    if (_el(_d, 'btnAudioRecoveryExit')) _reg.on(_el(_d, 'btnAudioRecoveryExit'), 'click', () => _d.exitCurrentHunt());
    if (_el(_d, 'btnPosRecoveryStationary')) {
      _reg.on(_el(_d, 'btnPosRecoveryStationary'), 'click', () => {
        if (_d.state.mode !== 'indoor') {
          _d.syncPositionRecoveryUI();
          return;
        }
        if (_d.get_indoorTracker()) {
          const res = _d.get_indoorTracker().confirmStationary(_d.nowPerf(), { isRunning: Boolean(_d.state.running) });
          _d.syncPositionRecoveryUI();
          if (!res.ok) return;
          if (res.reference) {
            _d.state.player.x = res.reference.x;
            _d.state.player.y = res.reference.y;
            _d.state.player.heading = res.reference.heading;
            _d.state.parkCenter = { ...res.reference.parkCenter };
          }
        }
        _d.resumeIndoorMotion();
        _d.rearmIndoorSensorWatchdog(_d.nowPerf());
        _d.state.lastTickAt = _d.nowPerf();
        if (_d.state.running) {
          _d.flushPendingTutorialActionIfReady();
          _d.evaluateAndAnnounceBoundary(_d.nowPerf(), _d.activePlayRadiusM());
          _d.tick();
        }
        _d.renderUI(undefined, true);
        _d.restorePlayFocus();
        _d.speakSystem(_d.t().msgPosRecoveryConfirmedSame, true);
      });
    }
    if (_el(_d, 'btnPosRecoveryRecenter')) {
      _reg.on(_el(_d, 'btnPosRecoveryRecenter'), 'click', () => {
        if (_d.state.mode !== 'indoor') {
          _d.syncPositionRecoveryUI();
          return;
        }
        _d.recenterIndoorHome(false, false);
        _d.restorePlayFocus();
      });
    }
    if (_el(_d, 'btnIntroNextHunt')) {
      _reg.on(_el(_d, 'btnIntroNextHunt'), 'click', () => {
        if (!_d.state.introAwaitingChoice && _el(_d, 'introNextActionCard') && _el(_d, 'introNextActionCard').classList.contains('hidden')) return;
        _d.hideIntroNextActionCard();
        _d.state.introHunt = { active: false, completed: true, creatureId: 'cricket' };
        _d.state.introHuntCompleted = true;
        _d.savePrefs();
        const spawnedOk = _d.spawnParkTargets(true, { keepParkCenter: _d.state.mode === 'indoor' });
        if (!spawnedOk) return;
        if (!_d.state.running) _d.setGameRunning(true, false);
        else {
          _d.state.lastTickAt = _d.nowPerf();
          _d.tick();
        }
        _d.restorePlayFocus();
      });
    }
    if (_el(_d, 'btnIntroOpenCollection')) {
      _reg.on(_el(_d, 'btnIntroOpenCollection'), 'click', () => {
        _d.hideIntroNextActionCard();
        if (_d.state.running) _d.setGameRunning(false, true);
        _d.switchTab('collection', true);
      });
    }
    if (_el(_d, 'btnRestartHunt')) _reg.on(_el(_d, 'btnRestartHunt'), 'click', () => _d.restartCurrentHunt());
    if (_el(_d, 'btnExitHunt')) _reg.on(_el(_d, 'btnExitHunt'), 'click', () => _d.exitCurrentHunt());
  }

  function _bindNavRoomAndMapControls(_d, _reg) {
    [['btnPresetRoom2', 2], ['btnPresetRoom3', 3], ['btnPresetRoom5', 5]].forEach(([btnId, radiusValM]) => {
      const el = _el(_d, btnId);
      if (el) _reg.on(el, 'click', () => _d.applyProvisionalIndoorRadius(radiusValM));
    });
    const backCol = _el(_d, 'btnBackFromCollection');
    if (backCol) _reg.on(backCol, 'click', () => { _d.switchTab('play', false); _d.restorePlayFocus(); });
    const backSet = _el(_d, 'btnBackFromSettings');
    if (backSet) _reg.on(backSet, 'click', () => { _d.switchTab('play', false); _d.restorePlayFocus(); });
    const checkGps = _el(_d, 'btnCheckGpsStatus');
    if (checkGps) {
      _reg.on(checkGps, 'click', () => {
        _d.updateGpsStatusUI();
        if (_d.state.permissions && _d.state.permissions.geolocation === 'denied' && _d.state.mode === 'sim') {
          _d.speakSystem(_d.t().msgGpsDenied, true);
        } else if (_d.state.mode === 'gps' && _d.isGpsReady() && Number.isFinite(_d.state.gpsAccuracy)) {
          _d.speakSystem(_d.t().msgCheckGpsReady(Math.round(_d.state.gpsAccuracy)), true);
        } else {
          _d.speakSystem(_d.t().msgCheckGpsWait, true);
        }
      });
    }
    _reg.on(_el(_d, 'btnMode'), 'click', () => _d.enableGpsMode());
    if (_el(_d, 'btnIndoorMode')) _reg.on(_el(_d, 'btnIndoorMode'), 'click', () => _d.enableIndoorMode(false, { fromModeSwitch: true, wasRunning: _d.state.running }));
    if (_el(_d, 'btnRecenterHome')) _reg.on(_el(_d, 'btnRecenterHome'), 'click', () => { _d.setQuickDrawerOpen(false, 'play'); _d.recenterIndoorHome(); });
    if (_el(_d, 'strideSlider')) {
      _reg.on(_el(_d, 'strideSlider'), 'input', (e) => {
        const nextStride = Math.min(0.85, Math.max(0.32, Math.round((parseFloat(e.target.value) || 0.52) * 100) / 100));
        _d.state.strideM = nextStride;
        _d.state.personalStrideM = nextStride;
        _d.state.personalSwingRef = null;
        _d.state.personalStrideSource = 'manual';
        _d.state.strideActiveSource = 'manual';
        _d.state.strideProfile = 'custom';
        if (_el(_d, 'strideProfileSelect')) _el(_d, 'strideProfileSelect').value = 'custom';
        if (_el(_d, 'strideVal')) _el(_d, 'strideVal').textContent = `${_d.state.strideM.toFixed(2)} m`;
        _d.syncSliderAria();
      });
      _reg.on(_el(_d, 'strideSlider'), 'change', () => _d.savePrefs());
    }
  }

  function _bindSafeSpotsAndOsmControls(_d, _reg) {
    if (_el(_d, 'safeSpotRadiusSlider')) {
      _reg.on(_el(_d, 'safeSpotRadiusSlider'), 'input', (e) => {
        const r = parseFloat(e.target.value) || 2.5;
        if (_el(_d, 'safeSpotRadiusVal')) _el(_d, 'safeSpotRadiusVal').textContent = `${r.toFixed(1)} m`;
        _d.syncSliderAria();
      });
    }
    if (_el(_d, 'btnAddSafeSpot')) {
      _reg.on(_el(_d, 'btnAddSafeSpot'), 'click', () => {
        const r = _el(_d, 'safeSpotRadiusSlider') ? parseFloat(_el(_d, 'safeSpotRadiusSlider').value) : 2.5;
        _d.addSafeSpot(_d.state.player.x, _d.state.player.y, r);
      });
    }
    if (_el(_d, 'btnToggleRadarEdit')) _reg.on(_el(_d, 'btnToggleRadarEdit'), 'click', () => _d.toggleRadarEdit());
    if (_el(_d, 'btnClearSafeSpots')) {
      _reg.on(_el(_d, 'btnClearSafeSpots'), 'click', () => {
        _d.state.safeSpots = [];
        _d.renderSafeSpots();
        _d.savePrefs();
        _d.renderUI();
        _d.addLog(_d.t().msgSafeSpotsCleared);
        _d.speakSystem(_d.t().msgSafeSpotsCleared, true);
      });
    }
    if (_el(_d, 'radar')) {
      _reg.on(_el(_d, 'radar'), 'click', (ev) => {
        if (!_d.state.radarEditMode) return;
        const rect = _el(_d, 'radar').getBoundingClientRect();
        const px = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * _el(_d, 'radar').width;
        const py = ((ev.clientY - rect.top) / Math.max(1, rect.height)) * _el(_d, 'radar').height;
        const cx = _el(_d, 'radar').width / 2;
        const cy = _el(_d, 'radar').height / 2;
        const scale = (_el(_d, 'radar').width * 0.44) / (_d.activePlayRadiusM() * 1.1);
        const wx = _d.state.player.x + (px - cx) / scale;
        const wy = _d.state.player.y - (py - cy) / scale;
        const r = _el(_d, 'safeSpotRadiusSlider') ? parseFloat(_el(_d, 'safeSpotRadiusSlider').value) : 2.5;
        _d.addSafeSpot(wx, wy, r);
      });
    }
    if (_el(_d, 'osmModeSelect')) {
      _reg.on(_el(_d, 'osmModeSelect'), 'change', (e) => {
        _d.state.osm.mode = e.target.value;
        _d.state.osm.autoFlippedPathsOnly = false;
        if (_d.state.osm.mode === 'off') {
          _d.invalidatePendingOsmFetches();
          _d.state.osm.active = false;
        }
        _d.savePrefs();
        _d.updateOsmStatusUI();
        _d.syncOutdoorModeUI();
        if (_d.state.mode !== 'indoor') {
          if (_d.state.osm.mode !== 'off' && !_d.state.osm.active) {
            _d.fetchOsmMapForOrigin(_d.state.gpsOrigin || null, { forceRespawn: true, manual: true });
          } else if (_d.state.tutorialStep === 0) {
            _d.spawnParkTargets(false);
          }
        }
        _d.renderUI();
      });
    }
    if (_el(_d, 'chkAvoidStairs')) {
      _reg.on(_el(_d, 'chkAvoidStairs'), 'change', (e) => {
        _d.state.osm.avoidStairs = !!e.target.checked;
        _d.savePrefs();
        _d.updateOsmStatusUI();
        _d.renderUI();
      });
    }
    if (_el(_d, 'osmPresetSelect')) _reg.on(_el(_d, 'osmPresetSelect'), 'change', (e) => _handleOsmPresetChange(_d, e));
    if (_el(_d, 'btnFetchOsm')) _reg.on(_el(_d, 'btnFetchOsm'), 'click', () => _d.fetchOsmMapForOrigin(null, { forceRespawn: true, manual: true, useGpsFrame: _d.state.mode === 'gps' }));
    _reg.on(_el(_d, 'btnRespawn'), 'click', () => {
      if (_d.state.mode === 'sim') { _d.state.player.x = 0; _d.state.player.y = 0; }
      _d.spawnParkTargets(true, { keepParkCenter: _d.state.mode === 'indoor' });
      _d.closeSettings();
    });
    _reg.on(_el(_d, 'btnDropHere'), 'click', () => { _d.dropCustomTargetHere(); _d.closeSettings(); });
  }

  function _bindWelcomeAndCviControls(_d, _reg, handleLanguageSelection) {
    function handleSrModeChange() {
      if (_el(_d, 'chkSrMode').checked) _d.stopAllVoice();
      else {
        ['srLive', 'quickDrawerSrLive', 'storySrLive', 'learningSrLive', 'indoorRoomSrLive', 'startPromptSrLive'].forEach((id) => {
          const el = _el(_d, id);
          if (el) el.textContent = '';
        });
      }
      const L = _d.t();
      _a11y(_d).setTextIfChanged(_el(_d, 'riddleHint'), _d.state.displayMode === 'simple' && !_el(_d, 'chkSrMode').checked ? L.riddleSwipeHint : L.riddleHint);
      _d.syncWelcomeCard();
    }
    if (_el(_d, 'chkSrMode')) _reg.on(_el(_d, 'chkSrMode'), 'change', handleSrModeChange);
    const bindWelcomeLang = (btn, lang) => {
      if (!btn) return;
      _reg.on(btn, 'click', () => {
        if (_d.state.lang !== lang) handleLanguageSelection(lang);
        else _d.syncWelcomeCard();
      });
    };
    bindWelcomeLang(_el(_d, 'btnWelcomeLangIs'), 'is');
    bindWelcomeLang(_el(_d, 'btnWelcomeLangEn'), 'en');
    bindWelcomeLang(_el(_d, 'btnWelcomeLangDa'), 'da');
    const bindWelcomeAge = (btn, profile) => {
      if (!btn) return;
      _reg.on(btn, 'click', () => {
        if (_d.state.ageProfile === profile) { _d.syncWelcomeCard(); return; }
        _d.applyAgeProfile(profile);
      });
    };
    bindWelcomeAge(_el(_d, 'btnWelcomeAgeUnder6'), 'under6');
    bindWelcomeAge(_el(_d, 'btnWelcomeAge6to12'), 'age6to12');
    bindWelcomeAge(_el(_d, 'btnWelcomeAgeAdult'), 'adult');
    if (_el(_d, 'btnWelcomeSr')) {
      _reg.on(_el(_d, 'btnWelcomeSr'), 'click', () => {
        if (!_el(_d, 'chkSrMode')) return;
        _el(_d, 'chkSrMode').checked = !_el(_d, 'chkSrMode').checked;
        handleSrModeChange();
        _d.savePrefs();
      });
    }
    if (_el(_d, 'btnWelcomeDone')) _reg.on(_el(_d, 'btnWelcomeDone'), 'click', () => _d.dismissWelcomeCard(true));
    if (_el(_d, 'btnWelcomeLearn')) {
      _reg.on(_el(_d, 'btnWelcomeLearn'), 'click', () => {
        if (_el(_d, 'welcomeCard')) _el(_d, 'welcomeCard').classList.add('hidden');
        if (document.body && document.body.classList) document.body.classList.remove('first-run');
        _d.openLearningMenu();
      });
    }
    if (_el(_d, 'btnWelcomeTutorial')) _reg.on(_el(_d, 'btnWelcomeTutorial'), 'click', () => { _d.dismissWelcomeCard(false); _d.startTutorial(); });
    if (_el(_d, 'btnWelcomeTestAudio')) _reg.on(_el(_d, 'btnWelcomeTestAudio'), 'click', () => _d.testAudio3D());
    if (_el(_d, 'btnReopenWelcome')) _reg.on(_el(_d, 'btnReopenWelcome'), 'click', () => _d.reopenWelcomeCard());
    if (_el(_d, 'btnFairytaleChorus')) _reg.on(_el(_d, 'btnFairytaleChorus'), 'click', () => _d.toggleFairytaleChorus());
    if (_el(_d, 'btnRadarPeek')) _reg.on(_el(_d, 'btnRadarPeek'), 'click', () => _d.triggerRadarPeek());
    if (_el(_d, 'chkCviFocus')) {
      _reg.on(_el(_d, 'chkCviFocus'), 'change', (e) => {
        _d.state.cviFocus = !!e.target.checked;
        _d.applyDisplayVisibility();
        _d.renderUI(undefined, true);
        _d.savePrefs();
      });
    }
    if (_el(_d, 'btnCviHint')) _reg.on(_el(_d, 'btnCviHint'), 'click', () => _d.announceNearest());
    if (_el(_d, 'btnCviAction')) _reg.on(_el(_d, 'btnCviAction'), 'click', () => _d.interactWithNearest());
    if (_el(_d, 'btnCviCallHome')) _reg.on(_el(_d, 'btnCviCallHome'), 'click', () => _d.toggleCallHome());
    if (_el(_d, 'btnCviPause')) _reg.on(_el(_d, 'btnCviPause'), 'click', () => { _d.setGameRunning(false, false); _d.restorePlayFocus(); });
    if (_el(_d, 'btnCviExit')) {
      _reg.on(_el(_d, 'btnCviExit'), 'click', () => {
        _d.state.cviFocus = false;
        if (_el(_d, 'chkCviFocus')) _el(_d, 'chkCviFocus').checked = false;
        _d.renderUI(undefined, true);
        _d.savePrefs();
      });
    }
    if (_el(_d, 'toneStyleSelect')) {
      _reg.on(_el(_d, 'toneStyleSelect'), 'change', (e) => {
        _d.state.toneStyle = (e.target.value === 'explorer') ? 'explorer' : 'fairytale';
        _d.applyLanguage();
        _d.savePrefs();
      });
    }
    [_el(_d, 'chkFocusDuck'), _el(_d, 'chkSrMode'), _el(_d, 'chkHomeAnchor'), _el(_d, 'chkAmbientBreeze'), _el(_d, 'chkStepSounds'), _el(_d, 'chkShakeGreet'), _el(_d, 'chkHeadShadow'), _el(_d, 'chkAutoAnnounce'), _el(_d, 'chkFocusSparkle'), _el(_d, 'chkSpeech')].filter(Boolean).forEach((chk) => {
      _reg.on(chk, 'change', _d.savePrefs);
    });
  }

  function _bindRecoveryAndWelcome(_d, _reg, _h) {
    _bindRecoveryAndIntroActions(_d, _reg);
    _bindNavRoomAndMapControls(_d, _reg);
    _bindSafeSpotsAndOsmControls(_d, _reg);
    _bindWelcomeAndCviControls(_d, _reg, _h.handleLanguageSelection);
  }

  function _bind(_d, _reg) {
    const hLang = _bindModeAndLang(_d, _reg);
    _bindDisplayAndStride(_d, _reg);
    _bindUpdateAndOutdoor(_d, _reg);
    const hSpawn = _bindSpawnAndAudioGesture(_d, _reg);
    _bindStartPromptAndRooms(_d, _reg, hSpawn);
    _bindRecoveryAndWelcome(_d, _reg, hLang);
  }


  class UiSettingsBindingsController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createUiSettingsBindingsController: deps object is required');
      }
      this.deps = deps;
      this.bound = false;
      this.registry = deps.registry || null;
    }

    bind() {
      if (this.bound) return this;
      this.bound = true;
      _bind(this.deps, this.registry);
      return this;
    }

    reset() {
      checkUpdateInProgress = false;
      updateStatusFlip = false;
      if (this.registry && typeof this.registry.dispose === 'function') {
        this.registry.dispose();
      }
      this.bound = false;
    }

    dispose() {
      this.reset();
    }
  }

  function createUiSettingsBindingsController(deps) {
    return new UiSettingsBindingsController(deps);
  }

  const api = { createUiSettingsBindingsController, UiSettingsBindingsController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.UiSettingsBindings = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

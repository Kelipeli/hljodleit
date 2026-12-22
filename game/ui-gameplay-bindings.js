/**
 * @module game/ui-gameplay-bindings
 * Gameplay, tab navigation, swipe/touch, sensor attachment, tutorial, D-pad, and headset event bindings backed by ListenerRegistry.
 *
 * Extracted in Assignment 8D Wave 5C (ADR-001 flat two-tier UMD layout).
 * Uses _d as the injected deps parameter and ListenerRegistry for symmetric dispose().
 */
(function (root) {
  'use strict';

  function _bind(_d, _reg) {
  function resetScoreRun(announce = true) {
    _d.clearPendingTutorialAction();
    _d.state.tutorialStep = 0;
    _d.tutorialCard.classList.add('hidden');
    if (!_d.state.running) _d.state.hasStartedOnce = false;
    _d.state.score = 0;
    _d.state.starTokens = 0;
    _d.state.level = 1;
    _d.saveScoreRecord(0, 1, { resetStars: true });
    _d.state.streak = 0;
    _d.state.catchesTotal = 0;
    _d.state.roundEscapes = 0;
    _d.state.hintsSinceLastCatch = 0;
    _d.state.hudFlashText = '';
    _d.state.hudFlashUntil = 0;
    _d.state.callHomeActive = false;
    _d.releasePortalQueue(false);
    _d.state.portalDeliveredTotal = 0;
    _d.state.walkGoalProgress = 0;
    _d.state.om = {
      walkedMetersTotal: 0,
      walkedSinceCatch: 0,
      leftCatches: 0,
      leftSecSum: 0,
      rightCatches: 0,
      rightSecSum: 0,
      efficiencies: [],
      events: []
    };
    if (_d.state.riddlesUserOverride !== 'on' && _d.state.ageProfile !== 'adult') {
      _d.chkRiddlesEnabled.checked = false;
    }
    _d.dismissLevelBanner();
    if (_d.state.mode === 'sim') {
      _d.state.player.x = 0;
      _d.state.player.y = 0;
    }
    _d.spawnParkTargets(false, { keepParkCenter: _d.state.mode === 'indoor' });
    _d.renderLevelRules();
    _d.applyLanguage();
    if (announce) _d.speakSystem(_d.t().msgScoreReset);
  }

  _reg.on(_d.btnCallHome, 'click', () => { _d.toggleCallHome(); });
  _reg.on(_d.btnCalibrateHeading, 'click', () => { _d.calibrateHeadingForward(); });
  if (_d.btnCalibrateHeadingIndoor) _reg.on(_d.btnCalibrateHeadingIndoor, 'click', () => { _d.calibrateHeadingForward(); });
  _reg.on(_d.btnVictoryCollection, 'click', _d.openCollection);
  _reg.on(_d.btnPlayAgain, 'click', () => {
    const wasLevelBanner = Boolean(_d.state.levelBannerOpen);
    _d.dismissLevelBanner();
    // Continue from a level-up banner must preserve player position, carried creatures, deferred respawns, and pending portal delivery.
    if (wasLevelBanner || _d.state.carriedCreatures.length > 0 || _d.state.deferredPortalRespawn) {
      _d.renderUI(undefined, true);
      return;
    }
    if (_d.state.targets.filter((tg) => !tg.found).length === 0 && _d.state.pendingRespawns.length === 0) {
      if (_d.state.mode === 'sim') { _d.state.player.x = 0; _d.state.player.y = 0; }
      _d.spawnParkTargets(true, { keepParkCenter: _d.state.mode === 'indoor' });
    } else {
      _d.renderUI(undefined, true);
    }
  });
  _reg.on(_d.btnResetScore, 'click', () => {
    if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(_d.t().resetScoreConfirm)) {
      return;
    }
    resetScoreRun(true);
    _d.switchTab('play');
  });

  // Top-level WAI-ARIA Tab navigation (click + Left/Right/Home/End keys)
  const tabOrder = [
    ['play', _d.tabPlay],
    ['collection', _d.get_tabCollection()],
    ['settings', _d.tabSettings]
  ];
  tabOrder.forEach(([name, el]) => {
    if (el) _reg.on(el, 'click', () => _d.switchTab(name, false));
  });
  if (_d.mainTabList) {
    _reg.on(_d.mainTabList, 'keydown', (e) => {
      const idx = tabOrder.findIndex(([name]) => name === _d.state.activeTab);
      if (idx < 0) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        _d.switchTab(tabOrder[(idx + 1) % tabOrder.length][0], true);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        _d.switchTab(tabOrder[(idx - 1 + tabOrder.length) % tabOrder.length][0], true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        _d.switchTab(tabOrder[0][0], true);
      } else if (e.key === 'End') {
        e.preventDefault();
        _d.switchTab(tabOrder[tabOrder.length - 1][0], true);
      }
    });
  }

  _reg.on(_d.btnSaveRoute, 'click', _d.saveCurrentRoute);

  if (_d.btnSpeakOm) {
    _reg.on(_d.btnSpeakOm, 'click', () => {
      _d.ensureAudioRunning();
      _d.speakSystem(_d.buildSpokenOmSummary(0), true);
    });
  }

  if (_d.walkGoalSelect) {
    _reg.on(_d.walkGoalSelect, 'change', (e) => {
      const val = Number(e.target.value);
      _d.state.walkGoalCount = [0, 3, 5, 8].includes(val) ? val : 0;
      _d.state.walkGoalProgress = 0;
      _d.savePrefs();
    });
  }

  if (_d.btnCopyDiag) {
    _reg.on(_d.btnCopyDiag, 'click', async () => {
      const report = _d.buildDiagnosticsReport();
      let copied = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(report);
          copied = true;
        }
      } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      const msg = copied ? _d.t().diagCopied : (_d.t().diagCopyFailed || report.slice(0, 140));
      if (copied && typeof _d.playHeadsetAck === 'function') _d.playHeadsetAck();
      _d.addLog(msg);
      _d.speakSystem(msg, true);
    });
  }

  let swipeStart = null;
  _reg.on(_d.riddleCard, 'touchstart', (ev) => {
    if (_d.chkSrMode.checked) return;
    if (ev.touches && ev.touches.length === 1) {
      swipeStart = { x: ev.touches[0].clientX, y: ev.touches[0].clientY };
    }
  }, { passive: true });
  _reg.on(_d.riddleCard, 'touchcancel', () => {
    swipeStart = null;
  }, { passive: true });
  _reg.on(_d.riddleCard, 'touchend', (ev) => {
    if (_d.chkSrMode.checked || !swipeStart || !_d.state.activeRiddle || !ev.changedTouches || !ev.changedTouches.length) return;
    const dx = ev.changedTouches[0].clientX - swipeStart.x;
    const dy = ev.changedTouches[0].clientY - swipeStart.y;
    swipeStart = null;
    if (_d.nowPerf() - _d.state.riddleOpenedAt < 650) return;
    if (Math.hypot(dx, dy) < 42) return;
    const maxIdx = Math.max(0, _d.state.activeRiddle.riddle.choices.length - 1);
    if (Math.abs(dx) > Math.abs(dy)) {
      _d.submitRiddleAnswer(Math.min(maxIdx, dx < 0 ? 0 : 2));
    } else if (dy < 0) {
      _d.submitRiddleAnswer(Math.min(maxIdx, 1));
    } else {
      _d.playActiveRiddleAudio();
    }
  }, { passive: true });

  // Phone Simulator Touch Gestures (iOS Safari + VoiceOver Pass-Through + Android + Trackpad):
  // - Swipe Left/Right -> turn by increment (simTurnStepDeg)
  // - Swipe Up/Down    -> walk forward/backward by increment
  // - Continuous drag  -> steps repeatedly every 48px without lifting finger
  // - Two-Finger Double-Tap -> rescue/greet nearest creature (plus Magic Tap via MediaSession for VoiceOver!)
  let phoneTouchStart = null;
  let phoneTouchLast = null;
  let phoneDragStepsFired = 0;
  let lastTwoFingerTapAt = 0;
  let twoFingerMoved = false;
  function flashPhonePad() {
    if (!_d.phoneSwipeSurface) return;
    _d.phoneSwipeSurface.classList.add('flash');
    setTimeout(() => _d.phoneSwipeSurface.classList.remove('flash'), 220);
  }
  function handlePhoneSwipeGesture(dx, dy) {
    const allowIndoorFallback = _d.state.mode === 'indoor' && !!_d.state.indoorFallbackControls;
    if ((_d.state.mode !== 'sim' && !allowIndoorFallback) || _d.state.activeRiddle || _d.state.activeMovement) return false;
    if (Math.hypot(dx, dy) < 22) return false;
    if (!_d.state.running) _d.setGameRunning(true, false);
    const stepDeg = _d.state.simTurnStepDeg || 15;
    if (Math.abs(dx) > Math.abs(dy)) {
      _d.turnSim(dx < 0 ? -stepDeg : stepDeg);
    } else {
      _d.moveSim(dy < 0 ? 1 : -1);
    }
    flashPhonePad();
    return true;
  }
  if (_d.phoneSwipeSurface) {
    _reg.on(_d.phoneSwipeSurface, 'touchstart', (ev) => {
      if (!ev.touches) return;
      if (ev.touches.length === 2) {
        phoneTouchStart = null;
        phoneTouchLast = null;
        phoneDragStepsFired = 0;
        twoFingerMoved = false;
        if (ev.cancelable !== false && typeof ev.preventDefault === 'function') ev.preventDefault();
        return;
      }
      if (ev.touches.length === 1) {
        const pt = { x: ev.touches[0].clientX, y: ev.touches[0].clientY };
        phoneTouchStart = pt;
        phoneTouchLast = pt;
        phoneDragStepsFired = 0;
      }
    }, { passive: false });
    _reg.on(_d.phoneSwipeSurface, 'touchmove', (ev) => {
      if (!ev.touches) return;
      if (ev.touches.length >= 2) {
        twoFingerMoved = true;
        if (ev.cancelable !== false && typeof ev.preventDefault === 'function') ev.preventDefault();
        return;
      }
      if (ev.touches.length === 1 && phoneTouchStart) {
        // Critical on iPhone Safari: prevent vertical page scroll/rubber-banding from firing touchcancel!
        if (ev.cancelable !== false && typeof ev.preventDefault === 'function') ev.preventDefault();
        const cx = ev.touches[0].clientX;
        const cy = ev.touches[0].clientY;
        phoneTouchLast = { x: cx, y: cy };
        const dx = cx - phoneTouchStart.x;
        const dy = cy - phoneTouchStart.y;
        if (Math.hypot(dx, dy) >= 48) {
          if (handlePhoneSwipeGesture(dx, dy)) {
            phoneTouchStart = { x: cx, y: cy };
            phoneDragStepsFired++;
          }
        }
      }
    }, { passive: false });
    _reg.on(_d.phoneSwipeSurface, 'touchcancel', () => {
      if (phoneTouchStart && phoneTouchLast && phoneDragStepsFired === 0) {
        handlePhoneSwipeGesture(phoneTouchLast.x - phoneTouchStart.x, phoneTouchLast.y - phoneTouchStart.y);
      }
      phoneTouchStart = null;
      phoneTouchLast = null;
      phoneDragStepsFired = 0;
      twoFingerMoved = false;
    }, { passive: true });
    _reg.on(_d.phoneSwipeSurface, 'touchend', (ev) => {
      const now = _d.nowPerf();
      if (ev.touches && ev.touches.length === 0 && !phoneTouchStart && !twoFingerMoved) {
        if (ev.cancelable !== false && typeof ev.preventDefault === 'function') ev.preventDefault();
        if (now - lastTwoFingerTapAt <= 480) {
          lastTwoFingerTapAt = 0;
          if (!_d.state.running) _d.setGameRunning(true, false);
          flashPhonePad();
          _d.interactWithNearest();
          return;
        }
        lastTwoFingerTapAt = now;
        return;
      }
      if (!phoneTouchStart) return;
      const endPt = (ev.changedTouches && ev.changedTouches.length)
        ? { x: ev.changedTouches[0].clientX, y: ev.changedTouches[0].clientY }
        : phoneTouchLast;
      const startPt = phoneTouchStart;
      const firedDuringDrag = phoneDragStepsFired;
      phoneTouchStart = null;
      phoneTouchLast = null;
      phoneDragStepsFired = 0;
      if (endPt && firedDuringDrag === 0) {
        handlePhoneSwipeGesture(endPt.x - startPt.x, endPt.y - startPt.y);
      }
    }, { passive: false });
    // Pointer drag fallback for mouse/stylus/trackpad testing without double-firing on touch
    let phonePtrStart = null;
    _reg.on(_d.phoneSwipeSurface, 'pointerdown', (ev) => {
      if (ev.pointerType === 'touch') return;
      phonePtrStart = { x: ev.clientX, y: ev.clientY };
    });
    _reg.on(_d.phoneSwipeSurface, 'pointerup', (ev) => {
      if (ev.pointerType === 'touch' || !phonePtrStart) return;
      const dx = ev.clientX - phonePtrStart.x;
      const dy = ev.clientY - phonePtrStart.y;
      phonePtrStart = null;
      handlePhoneSwipeGesture(dx, dy);
    });
    _reg.on(_d.phoneSwipeSurface, 'pointercancel', () => {
      phonePtrStart = null;
    });
  }

  _reg.on(window, 'devicemotion', _d.handleDeviceMotionEvent);
  // Suppress indoor step counting briefly only when actively tapping UI buttons/controls
  // so resting a thumb on the phone edge while walking never blocks real steps.
  const suppressStepsOnTouch = (ev) => {
    const tgt = ev && ev.target;
    if (tgt && typeof tgt.closest === 'function' && !tgt.closest('button, input, select, summary, a')) return;
    if (_d.state.mode === 'indoor' && _d.state.running && typeof _d.get_indoorPdr() !== 'undefined' && _d.get_indoorPdr()) {
      _d.get_indoorPdr().suppressMotion(_d.nowPerf(), 220);
    }
  };
  _reg.on(document, 'touchstart', suppressStepsOnTouch, { passive: true });

  _reg.on(_d.btnTutorial, 'click', _d.startTutorial);
  if (_d.btnRepeatTutorial) _reg.on(_d.btnRepeatTutorial, 'click', _d.repeatTutorialInstruction);
  _reg.on(_d.btnSkipTutorial, 'click', () => _d.endTutorial(false));

  _reg.on(_d.btnAnnounce, 'click', () => { _d.announceNearest(); });
  _reg.on(_d.btnInteract, 'click', () => {
    _d.interactWithNearest();
  });

  _reg.on(_d.btnRepeatRiddle, 'click', () => {
    if (!_d.state.activeRiddle) return;
    _d.playActiveRiddleAudio();
  });
  if (_d.btnRiddlePause) {
    _reg.on(_d.btnRiddlePause, 'click', () => {
      if (!_d.state.activeRiddle) return;
      _d.setGameRunning(!_d.state.running, false);
      _d.focusSafely(_d.btnRiddlePause);
    });
  }
  const btnRiddleContinueNoAudio = (typeof document !== 'undefined' && typeof document.getElementById === 'function')
    ? document.getElementById('btnRiddleContinueNoAudio')
    : null;
  if (btnRiddleContinueNoAudio) {
    _reg.on(btnRiddleContinueNoAudio, 'click', () => {
      if (!_d.state.activeRiddle || !_d.state.activeRiddle.target) return;
      if (!_d.state.running || _d.isPositionConfirmationRequired() || _d.isAudioRecoveryBlocking()) return;
      _d.completeCreatureCatch(_d.state.activeRiddle.target);
    });
  }

  if (_d.btnRepeatMovement) {
    _reg.on(_d.btnRepeatMovement, 'click', () => {
      if (!_d.state.activeMovement) return;
      _d.playActiveMovementAudio(true);
    });
  }
  if (_d.btnMovementPause) {
    _reg.on(_d.btnMovementPause, 'click', () => {
      if (!_d.state.activeMovement) return;
      _d.setGameRunning(!_d.state.running, false);
      _d.focusSafely(_d.btnMovementPause);
    });
  }
  if (_d.btnMovementStep) {
    _reg.on(_d.btnMovementStep, 'click', () => {
      if (!_d.state.activeMovement) return;
      _d.recordMovementAction(_d.state.activeMovement.challenge.action, true);
    });
  }
  if (_d.btnMovementSkip) {
    _reg.on(_d.btnMovementSkip, 'click', () => {
      _d.skipMovementChallenge();
    });
  }

  _reg.on(_d.$('btnWalkFwd'), 'click', () => { _d.moveSim(1); });
  _reg.on(_d.$('btnWalkBack'), 'click', () => { _d.moveSim(-1); });
  _reg.on(_d.$('btnTurnLeft'), 'click', () => { _d.turnSim(-(_d.state.simTurnStepDeg || 15)); });
  _reg.on(_d.$('btnTurnRight'), 'click', () => { _d.turnSim(_d.state.simTurnStepDeg || 15); });
  function handlePhoneDpadAction(action) {
    if (_d.state.activeRiddle || _d.state.activeMovement) return;
    if (!_d.state.running) _d.setGameRunning(true, false);
    const stepDeg = _d.state.simTurnStepDeg || 15;
    if (action === 'left') _d.turnSim(-stepDeg);
    else if (action === 'right') _d.turnSim(stepDeg);
    else if (action === 'fwd') _d.moveSim(1);
    else if (action === 'back') _d.moveSim(-1);
    flashPhonePad();
  }
  if (_d.$('btnPhoneWalkFwd')) _reg.on(_d.$('btnPhoneWalkFwd'), 'click', () => handlePhoneDpadAction('fwd'));
  if (_d.$('btnPhoneWalkBack')) _reg.on(_d.$('btnPhoneWalkBack'), 'click', () => handlePhoneDpadAction('back'));
  if (_d.$('btnPhoneTurnLeft')) _reg.on(_d.$('btnPhoneTurnLeft'), 'click', () => handlePhoneDpadAction('left'));
  if (_d.$('btnPhoneTurnRight')) _reg.on(_d.$('btnPhoneTurnRight'), 'click', () => handlePhoneDpadAction('right'));

  _reg.on(_d.volSlider, 'input', (e) => {
    const v = parseFloat(e.target.value);
    _d.volVal.textContent = `${Math.round(v * 100)}%`;
    _d.syncSliderAria();
    if (_d.get_masterGain() && _d.get_audioCtx()) _d.get_masterGain().gain.setTargetAtTime(v, _d.get_audioCtx().currentTime, 0.05);
  });
  _reg.on(_d.volSlider, 'change', _d.savePrefs);

  // Hardware headset media keys + standard assistive Escape panel dismissal
  _reg.on(document, 'keydown', (e) => {
    if (e.key === 'Escape') {
      if (_d.isIndoorRoomRecording()) {
        e.preventDefault();
        _d.cancelIndoorRoomMapping(true);
        return;
      }
      if (typeof _d.get_practiceState() !== 'undefined' && _d.get_practiceState().open) {
        e.preventDefault();
        _d.exitPracticeSession(true);
        return;
      }
      if (_d.startPromptCard && !_d.startPromptCard.classList.contains('hidden')) {
        e.preventDefault();
        _d.closeStartPrompt(true, { cancelled: true });
        return;
      }
      if (_d.outdoorImportRow && !_d.outdoorImportRow.classList.contains('hidden')) {
        e.preventDefault();
        _d.closeOutdoorImport(true);
        return;
      }
      if (_d.state.quickDrawerOpen) {
        e.preventDefault();
        _d.setQuickDrawerOpen(false, 'button');
        return;
      }
      if (_d.state.activeTab !== 'play') {
        e.preventDefault();
        _d.switchTab('play', true);
        return;
      }
      if (_d.welcomeCard && !_d.welcomeCard.classList.contains('hidden')) {
        e.preventDefault();
        _d.dismissWelcomeCard(true);
        return;
      }
    }
    if (_d.state.activeTab !== 'play') return;

    // Hardware headset media keys fallback (deduplicated with MediaSession via 450ms debounce)
    if (_d.state.headsetMode !== 'off') {
      if (e.key === 'MediaPlayPause') {
        e.preventDefault();
        _d.handleHeadsetAction('single', 'key');
        return;
      }
      if (e.key === 'MediaTrackNext') {
        e.preventDefault();
        _d.handleHeadsetAction('double', 'key');
        return;
      }
      if (e.key === 'MediaTrackPrevious') {
        e.preventDefault();
        _d.handleHeadsetAction('triple', 'key');
        return;
      }
    }
  }, true);
  }

  class UiGameplayBindingsController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createUiGameplayBindingsController: deps object is required');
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
      if (this.registry && typeof this.registry.dispose === 'function') {
        this.registry.dispose();
      }
      this.bound = false;
    }

    dispose() {
      this.reset();
    }
  }

  function createUiGameplayBindingsController(deps) {
    return new UiGameplayBindingsController(deps);
  }

  const api = { createUiGameplayBindingsController, UiGameplayBindingsController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.UiGameplayBindings = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

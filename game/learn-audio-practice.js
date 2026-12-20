/**
 * @module game/learn-audio-practice
 * Learning Hub state, sound library, creature sound explorer, quiz, spatial previews, and sensor readiness checks.
 *
 * Extracted in Assignment 8D Wave 1 (ADR-001 flat two-tier UMD layout).
 * Exports:
 *   - createLearnAudioPracticeController(deps) -> { practiceState, Llearn, schedulePannerCleanup, getPracticeCaptureRadiusM, getPracticeHomeRadiusM, getPracticeBoundaryMarginM, isPracticeExerciseWalking, getDirectionToPracticeHome, getPracticeCreatureId, getReadinessHintText, isPracticeActionAllowed, getCurrentPracticeObjective, scheduleLearningTimer, clearPracticeHoldTimer, clearPracticeSensorWatchdog, clearReadinessProgressTimer, stopLearningAudioNodesOnly, stopLearningSound, isListeningDependentExercise, isPracticeAudioReady, syncPracticeAnswerControls, markPracticeAudioStarted, retryPracticeAudio, enterPracticeAudioRecovery, playCreatureSpatialPreview, playPracticeHomeSpatialBeacon, playLearningSound, updateActivePracticePanners, showLearningView, syncLearningLabels, openLearningMenu, openSoundLibrary, openSoundCategoryList, openSoundLesson, openCreatureSoundExplorer, showSoundQuizSummary, openSoundQuiz, openSkillsMenu, isSensorDependentExercise, pickPracticeChoice, getPracticeAvailSpaceM, isPracticeOutOfBounds, isPracticeNearBoundary, getRemainingPracticeSpaceM, getPracticeSensorRequirements, isPracticeSafetyBlocked, schedulePracticeSensorWatchdog, showPracticeSafeOriginPrompt, retryPracticeSensors, scheduleReadinessProgressTimer, startMovementReadinessCheck, reset, dispose }
 */
(function (root) {
  'use strict';

  function _createLocalRegistry() {
    const entries = [];
    function on(target, type, listener, options) {
      if (!target || typeof target.addEventListener !== 'function' || typeof listener !== 'function') {
        return function noopOff() {};
      }
      target.addEventListener(type, listener, options);
      const rec = { target, type, listener, options, active: true };
      entries.push(rec);
      return function off() {
        if (!rec.active) return;
        rec.active = false;
        if (typeof target.removeEventListener === 'function') {
          target.removeEventListener(type, listener, options);
        }
      };
    }
    function size() {
      let n = 0;
      for (let i = 0; i < entries.length; i++) if (entries[i].active) n += 1;
      return n;
    }
    function dispose() {
      while (entries.length > 0) {
        const rec = entries.pop();
        if (!rec.active) continue;
        rec.active = false;
        if (rec.target && typeof rec.target.removeEventListener === 'function') {
          rec.target.removeEventListener(rec.type, rec.listener, rec.options);
        }
      }
    }
    return { on, size, dispose, reset: dispose };
  }

  function _getDynReg(_c, key) {
    if (!_c.dynRegs[key]) _c.dynRegs[key] = _createLocalRegistry();
    return _c.dynRegs[key];
  }

  function _resetDynReg(_c, key) {
    const reg = _getDynReg(_c, key);
    reg.dispose();
    return reg;
  }

  function _Llearn(_c) {
    return (_c.deps.t() && _c.deps.t().learning) || _c.deps.I18N.en.learning;
  }

  function _schedulePannerCleanup(_c, panner, delayMs = 1700) {
    if (!panner) return;
    const tid = _c.deps.schedTimeout(() => {
      const ti = _c.practiceState.scheduledTimers.indexOf(tid);
      if (ti >= 0) _c.practiceState.scheduledTimers.splice(ti, 1);
      const pi = _c.practiceState.activePanners.indexOf(panner);
      if (pi >= 0) _c.practiceState.activePanners.splice(pi, 1);
      try { panner.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    }, delayMs);
    _c.practiceState.scheduledTimers.push(tid);
  }

  function _getPracticeCaptureRadiusM(_c) {
    return 0.85;
  }

  function _getPracticeHomeRadiusM(_c) {
    return 0.75;
  }

  function _getPracticeBoundaryMarginM(_c) {
    return Math.max(0.45, (_c.deps.state.strideM || 0.52) * 1.1);
  }

  function _isPracticeExerciseWalking(_c, exId, mvType) {
    if (mvType === undefined) mvType = _c.practiceState.mvType;
    if (exId === 'walk_to_sound' || exId === 'find_home' || exId === 'practice_adventure') return true;
    if (exId === 'movement_practice' && mvType === 'steps') return true;
    return false;
  }

  function _getDirectionToPracticeHome(_c) {
    const dx = _c.practiceState.practiceHome.x - _c.practiceState.practicePlayer.x;
    const dy = _c.practiceState.practiceHome.y - _c.practiceState.practicePlayer.y;
    const dist = Math.hypot(dx, dy);
    const rel = dist > 0.05 ? _c.deps.relativeAngleDeg(dx, dy, _c.practiceState.practicePlayer.heading) : 180;
    return { dist, rel, phrase: _c.deps.directionPhrase(rel) };
  }

  function _getPracticeCreatureId(_c) {
    if (_c.practiceState.selectedCreatureId && _c.deps.CREATURES.some((c) => c.id === _c.practiceState.selectedCreatureId)) {
      return _c.practiceState.selectedCreatureId;
    }
    return 'cricket';
  }

  function _getReadinessHintText(_c) {
    const LL = _Llearn(_c);
    const step = _c.practiceState.readiness && _c.practiceState.readiness.step;
    if (step === 'turn_back') return LL.readinessHintTurnBack || LL.readinessTurnBack;
    if (step === 'walk_steps') return LL.readinessHintWalkSteps || LL.readinessWalkSteps;
    return LL.readinessHintTurnRight || LL.readinessTurnRight;
  }

  function _isPracticeActionAllowed(_c, action) {
    if (!_c.practiceState.active) return false;
    const phase = _c.practiceState.phase;
    const isActivePlayPhase = phase === 'active' || phase === 'walk_out' || phase === 'return_home' || phase === 'memorize' || phase === 'recall';
    if (action === 'score' || action === 'answer') {
      return Boolean(!_c.practiceState.paused && !_isPracticeSafetyBlocked(_c) && isActivePlayPhase);
    }
    if (action === 'replay') {
      return Boolean(!_c.practiceState.paused && !_isPracticeSafetyBlocked(_c) && isActivePlayPhase);
    }
    if (action === 'hint') {
      return Boolean(!_c.practiceState.paused && !_isPracticeSafetyBlocked(_c) && (isActivePlayPhase || phase === 'readiness'));
    }
    if (action === 'repeat') {
      return true;
    }
    if (action === 'pause') {
      return Boolean(!_isPracticeSafetyBlocked(_c) && phase !== 'done' && phase !== 'sensor_interrupted');
    }
    return false;
  }

  function _buildWalkToSoundObjective(_c, exId, phase, player, heading, creatureId) {
    const tg = _c.practiceState.practiceTargets[0];
    const dx = tg ? (tg.x - player.x) : 0;
    const dy = tg ? (tg.y - player.y) : 1.5;
    const distM = Math.hypot(dx, dy);
    const relDeg = distM > 0.05 ? _c.deps.relativeAngleDeg(dx, dy, heading) : 0;
    const isClose = distM <= _getPracticeCaptureRadiusM(_c);
    return {
      exerciseId: exId, phase, objectiveType: 'target', position: tg ? { x: tg.x, y: tg.y } : null,
      relDeg, distM, creatureId: (tg && tg.id) || creatureId,
      isClose, needsMovement: !isClose, canComplete: _c.practiceState.stepCount > 0 && isClose,
      hintText: `${_c.deps.directionPhrase(relDeg)}, ${_c.deps.distancePhrase(distM)}.`
    };
  }

  function _buildFindHomeObjective(_c, LL, exId, phase, player, home, heading) {
    const dx = home.x - player.x;
    const dy = home.y - player.y;
    const distM = Math.hypot(dx, dy);
    const isReturn = phase === 'return_home';
    const relDeg = distM > 0.05 ? _c.deps.relativeAngleDeg(dx, dy, heading) : 0;
    const isClose = isReturn && distM <= _getPracticeHomeRadiusM(_c);
    return {
      exerciseId: exId, phase, objectiveType: isReturn ? 'home' : 'walk_out', position: { x: home.x, y: home.y },
      relDeg, distM, creatureId: null,
      isClose, needsMovement: !isClose, canComplete: isReturn && _c.practiceState.stepCount > 0 && isClose,
      hintText: isReturn ? `${_c.deps.directionPhrase(relDeg)}, ${_c.deps.distancePhrase(distM)}.` : LL.findHomeWalkOutHint
    };
  }

  function _buildAdventureObjective(_c, exId, player, home, heading, creatureId) {
    if (_c.practiceState.adventureStage >= 2) {
      const dx = home.x - player.x;
      const dy = home.y - player.y;
      const distM = Math.hypot(dx, dy);
      const relDeg = distM > 0.05 ? _c.deps.relativeAngleDeg(dx, dy, heading) : 0;
      const returnedProgress = _c.practiceState.stepCount > _c.practiceState.adventureGreetSteps &&
        distM <= Math.max(_getPracticeHomeRadiusM(_c), _c.practiceState.adventureGreetDistM - 0.5);
      const isClose = distM <= _getPracticeHomeRadiusM(_c);
      return {
        exerciseId: exId, phase: 'return_home', objectiveType: 'portal', position: { x: home.x, y: home.y },
        relDeg, distM, creatureId: null,
        isClose, needsMovement: !isClose, canComplete: isClose && returnedProgress,
        hintText: `${_c.deps.directionPhrase(relDeg)}, ${_c.deps.distancePhrase(distM)}.`
      };
    }
    const tg = _c.practiceState.practiceTargets[0];
    const dx = tg ? (tg.x - player.x) : 0;
    const dy = tg ? (tg.y - player.y) : 1.5;
    const distM = Math.hypot(dx, dy);
    const relDeg = distM > 0.05 ? _c.deps.relativeAngleDeg(dx, dy, heading) : 0;
    const dFromHome = Math.hypot(player.x - home.x, player.y - home.y);
    const isClose = distM <= _getPracticeCaptureRadiusM(_c) && dFromHome >= 0.9;
    return {
      exerciseId: exId, phase: isClose ? 'greet_creature' : 'approach_creature', objectiveType: 'target',
      position: tg ? { x: tg.x, y: tg.y } : null,
      relDeg, distM, creatureId: (tg && tg.id) || creatureId,
      isClose, needsMovement: !isClose, canComplete: _c.practiceState.stepCount > 0 && isClose,
      hintText: `${_c.deps.directionPhrase(relDeg)}, ${_c.deps.distancePhrase(distM)}.`
    };
  }

  function _getTurnToSoundHint(_c, LL, relDeg, tolDeg) {
    if (Math.abs(relDeg) <= tolDeg) return LL.turnHintHoldStill;
    const initErr = _c.deps.HljodleitRules.evaluateAngularErrorDeg(_c.practiceState.startingHeadingDeg, _c.practiceState.targetDirectionDeg).signedDeg;
    const overshot = (initErr > 0 && relDeg < 0) || (initErr < 0 && relDeg > 0);
    if (overshot) return relDeg < 0 ? LL.turnHintPassedLeft : LL.turnHintPassedRight;
    return relDeg > 0 ? LL.turnHintFartherRight : LL.turnHintFartherLeft;
  }

  function _buildDirectionalObjective(_c, LL, exId, phase, heading, creatureId) {
    const relDeg = _c.deps.HljodleitRules.evaluateAngularErrorDeg(heading, _c.practiceState.targetDirectionDeg).signedDeg;
    const cfg = _c.deps.HljodleitRules.getPracticeDifficultyConfig(_c.practiceState.difficulty);
    let hintText = _c.deps.directionPhrase(relDeg);
    if (exId === 'spatial_memory' && phase === 'memorize') hintText = LL.memWaitListen;
    else if (exId === 'turn_to_sound') hintText = _getTurnToSoundHint(_c, LL, relDeg, cfg.turnTolDeg);
    return {
      exerciseId: exId, phase, objectiveType: 'direction', position: null,
      relDeg, distM: 2.2, creatureId,
      isClose: Math.abs(relDeg) <= cfg.turnTolDeg, needsMovement: false,
      canComplete: exId === 'spatial_memory' ? Boolean(_c.practiceState.memoryReady && phase === 'recall') : true,
      hintText
    };
  }

  function _getCurrentPracticeObjective(_c) {
    const LL = _Llearn(_c);
    const exId = _c.practiceState.exerciseId;
    const phase = _c.practiceState.phase;
    const player = _c.practiceState.practicePlayer;
    const home = _c.practiceState.practiceHome;
    const heading = player.heading;
    const creatureId = _getPracticeCreatureId(_c);

    if (phase === 'readiness') {
      return {
        exerciseId: exId, phase, objectiveType: 'readiness', position: null,
        relDeg: 0, distM: 0, creatureId: null,
        isClose: false, needsMovement: false, canComplete: false,
        hintText: _getReadinessHintText(_c)
      };
    }
    if (exId === 'near_far') {
      return {
        exerciseId: exId, phase, objectiveType: 'comparison', position: null,
        relDeg: 0, distM: _c.practiceState.nearFarDists[0] || 1.5, creatureId,
        isClose: false, needsMovement: false, canComplete: true, hintText: LL.nearExplain
      };
    }
    if (exId === 'movement_practice') {
      const isSteps = _c.practiceState.mvType === 'steps';
      const remaining = Math.max(1, (_c.practiceState.mvTargetSteps || 3) - _c.practiceState.stepCount);
      return {
        exerciseId: exId, phase, objectiveType: 'movement', position: null,
        relDeg: isSteps ? 0 : _c.practiceState.mvTargetDeg, distM: 0, creatureId: null,
        isClose: false, needsMovement: isSteps, canComplete: false,
        hintText: isSteps ? LL.mvHintSteps(remaining) : LL.mvHintTurn(_c.practiceState.mvLabel || LL.skills.movement_practice.name)
      };
    }
    if (exId === 'walk_to_sound') return _buildWalkToSoundObjective(_c, exId, phase, player, heading, creatureId);
    if (exId === 'find_home') return _buildFindHomeObjective(_c, LL, exId, phase, player, home, heading);
    if (exId === 'practice_adventure') return _buildAdventureObjective(_c, exId, player, home, heading, creatureId);
    return _buildDirectionalObjective(_c, LL, exId, phase, heading, creatureId);
  }

  function _scheduleLearningTimer(_c, fn, ms) {
    const mySess = _c.practiceState.sessionId;
    const tid = _c.deps.schedTimeout(() => {
      const idx = _c.practiceState.scheduledTimers.indexOf(tid);
      if (idx >= 0) _c.practiceState.scheduledTimers.splice(idx, 1);
      if (_c.practiceState.sessionId !== mySess || !_c.practiceState.open) return;
      fn();
    }, ms);
    _c.practiceState.scheduledTimers.push(tid);
    return tid;
  }

  function _clearPracticeHoldTimer(_c) {
    if (_c.practiceState.holdTimerId !== null) {
      _c.deps.clearSchedTimeout(_c.practiceState.holdTimerId);
      _c.practiceState.holdTimerId = null;
    }
  }

  function _clearPracticeSensorWatchdog(_c) {
    if (_c.practiceState.sensorWatchdogTimerId !== null) {
      _c.deps.clearSchedTimeout(_c.practiceState.sensorWatchdogTimerId);
      _c.practiceState.sensorWatchdogTimerId = null;
    }
  }

  function _clearReadinessProgressTimer(_c) {
    if (_c.practiceState.readiness && _c.practiceState.readiness.progressTimerId !== null) {
      _c.deps.clearSchedTimeout(_c.practiceState.readiness.progressTimerId);
      _c.practiceState.readiness.progressTimerId = null;
    }
  }

  function _stopLearningAudioNodesOnly(_c) {
    while (_c.practiceState.activeAudioSources.length) {
      const s = _c.practiceState.activeAudioSources.pop();
      s._cancelled = true;
      try { s.onended = null; } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      try { s.stop(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      try { s.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    }
    while (_c.practiceState.activePanners.length) {
      const p = _c.practiceState.activePanners.pop();
      try { p.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    }
  }

  function _stopLearningSound(_c, opts = {}) {
    _c.practiceState.attemptToken++;
    _clearPracticeHoldTimer(_c);
    if (opts && opts.clearWatchdog) {
      _clearPracticeSensorWatchdog(_c);
      _clearReadinessProgressTimer(_c);
    }
    while (_c.practiceState.scheduledTimers.length) {
      _c.deps.clearSchedTimeout(_c.practiceState.scheduledTimers.pop());
    }
    _stopLearningAudioNodesOnly(_c);
  }

  function _isListeningDependentExercise(_c, exId) {
    return (
      exId === 'find_direction' ||
      exId === 'near_far' ||
      exId === 'turn_to_sound' ||
      exId === 'clock_directions' ||
      exId === 'walk_to_sound' ||
      exId === 'spatial_memory' ||
      exId === 'selective_listening' ||
      exId === 'practice_adventure'
    );
  }

  function _isPracticeAudioReady(_c) {
    if (!_isListeningDependentExercise(_c, _c.practiceState.exerciseId)) return true;
    if (_c.practiceState.audioFailed) return false;
    return Boolean(_c.practiceState.audioReady && _c.practiceState.audioReadyAttemptToken === _c.practiceState.attemptToken);
  }

  function _syncPracticeAnswerControls(_c) {
    const actionsEl = _c.deps.$('learningExActions');
    if (!actionsEl) return;
    const ready = _isPracticeAudioReady(_c);
    const btns = actionsEl.querySelectorAll('button');
    btns.forEach((b) => {
      if (b.getAttribute('data-practice-answer') === '1') {
        b.disabled = !ready;
      }
    });
  }

  function _markPracticeAudioStarted(_c, mySess, myAttempt) {
    if (_c.practiceState.sessionId !== mySess || _c.practiceState.attemptToken !== myAttempt) return;
    if (!_c.practiceState.active || _c.practiceState.paused) return;
    _c.practiceState.audioReady = true;
    _c.practiceState.audioReadyAttemptToken = myAttempt;
    _c.practiceState.audioFailed = false;
    _c.practiceState.audioFailureReason = null;
    const oldRetry = _c.deps.$('btnExRetryAudio');
    if (oldRetry) {
      if (typeof oldRetry.remove === 'function') oldRetry.remove();
      else if (oldRetry.parentElement) oldRetry.parentElement.removeChild(oldRetry);
      else if (oldRetry.parentNode) oldRetry.parentNode.removeChild(oldRetry);
    }
    _resetDynReg(_c, 'audioRetry');
    _syncPracticeAnswerControls(_c);
  }

  function _retryPracticeAudio(_c) {
    if (!_c.practiceState.active || _c.practiceState.paused) return;
    _c.practiceState.audioFailed = false;
    _c.practiceState.audioFailureReason = null;
    _c.practiceState.audioReady = false;
    _c.practiceState.audioReadyAttemptToken = -1;
    _c.deps.clearSfxLoadPromise();
    const oldRetry = _c.deps.$('btnExRetryAudio');
    if (oldRetry) {
      if (typeof oldRetry.remove === 'function') oldRetry.remove();
      else if (oldRetry.parentElement) oldRetry.parentElement.removeChild(oldRetry);
      else if (oldRetry.parentNode) oldRetry.parentNode.removeChild(oldRetry);
    }
    _resetDynReg(_c, 'audioRetry');
    _syncPracticeAnswerControls(_c);
    const exId = _c.practiceState.exerciseId;
    if (exId === 'near_far') {
      playNearFarComparison();
    } else if (exId === 'spatial_memory') {
      const cfg = _c.deps.HljodleitRules.getPracticeDifficultyConfig(_c.practiceState.difficulty);
      const obj = _getCurrentPracticeObjective(_c);
      playSpatialMemoryCue(obj.relDeg, cfg.memoryDelayMs || 1200);
    } else if (exId === 'find_direction') {
      const obj = _getCurrentPracticeObjective(_c);
      const mySess = _c.practiceState.sessionId;
      const myAttempt = _c.practiceState.attemptToken;
      _playCreatureSpatialPreview(_c, _getPracticeCreatureId(_c), {
        distM: 2.2,
        relDeg: obj.relDeg,
        keepTimers: true,
        requireActive: true,
        silentFallback: true,
        onStarted: () => _markPracticeAudioStarted(_c, mySess, myAttempt),
        onError: (r) => _enterPracticeAudioRecovery(_c, r, mySess, myAttempt)
      });
    } else {
      playPracticeLoopSound();
    }
  }

  function _enterPracticeAudioRecovery(_c, reason, mySess, myAttempt) {
    if (_c.practiceState.sessionId !== mySess || _c.practiceState.attemptToken !== myAttempt) return;
    if (!_c.practiceState.active) return;
    _c.practiceState.audioReady = false;
    _c.practiceState.audioReadyAttemptToken = -1;
    _c.practiceState.audioFailed = true;
    _c.practiceState.audioFailureReason = reason || 'audio_unavailable';
    _c.practiceState.nearFarReady = false;
    _c.practiceState.memoryReady = false;
    _c.practiceState.loopToken++;
    _clearPracticeHoldTimer(_c);
    _syncPracticeAnswerControls(_c);
    const LL = _Llearn(_c);
    const actionsEl = _c.deps.$('learningExActions');
    let retryBtn = _c.deps.$('btnExRetryAudio');
    if (actionsEl && !retryBtn) {
      retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.id = 'btnExRetryAudio';
      retryBtn.className = 'small primary';
      retryBtn.textContent = LL.nearRetrySoundBtn || _c.deps.t().audioRecoveryRetryBtn;
      actionsEl.appendChild(retryBtn);
    }
    if (retryBtn) {
      _resetDynReg(_c, 'audioRetry').on(retryBtn, 'click', () => _retryPracticeAudio(_c));
      _c.deps.focusSafely(retryBtn);
    }
    _c.deps.speakSystem(LL.nearAudioFailed || LL.audioMissingFallback, true);
  }

  function _isPreviewStale(_c, mySess, myAttempt, myPreviewSeq, opts) {
    if (myPreviewSeq !== null && _c.practiceState.previewSeq !== myPreviewSeq) return true;
    if (_c.practiceState.sessionId !== mySess || _c.practiceState.attemptToken !== myAttempt || !_c.practiceState.open) return true;
    return Boolean(opts && opts.requireActive && (!_c.practiceState.active || _c.practiceState.paused || _c.practiceState.boundarySuspended));
  }

  function _releasePreviewNodes(_c, src, normGain, panner) {
    const si = _c.practiceState.activeAudioSources.indexOf(src);
    if (si >= 0) _c.practiceState.activeAudioSources.splice(si, 1);
    const pi = _c.practiceState.activePanners.indexOf(panner);
    if (pi >= 0) _c.practiceState.activePanners.splice(pi, 1);
    try { src.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    try { normGain.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    try { panner.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
  }

  function _recordPreviewPanner(_c, creatureId, sfxId, distM, relDeg, panner) {
    _c.practiceState.lastPreviewPanner = {
      creatureId,
      sfxId,
      distM,
      relDeg,
      distGain: panner.distGain ? panner.distGain.gain.value : 1,
      leftGain: panner.leftGain.gain.value,
      rightGain: panner.rightGain.gain.value,
      pinnaHz: panner.pinnaLPF.frequency.value,
      wetGain: panner.wetSend ? panner.wetSend.gain.value : 0
    };
    if (_c.deps.DEV_SIM_ENABLED) {
      _c.practiceState.playedSoundLog.push({ creatureId, sfxId, distM: Math.round(distM * 100) / 100, relDeg: Math.round(relDeg * 10) / 10, at: _c.deps.nowPerf() });
      if (_c.practiceState.playedSoundLog.length > 60) _c.practiceState.playedSoundLog.shift();
    }
  }

  async function _playCreatureSpatialPreview(_c, creatureId, opts = {}) {
    const mySess = _c.practiceState.sessionId;
    const myPreviewSeq = opts.preserveOtherSources ? null : ++_c.practiceState.previewSeq;
    if (!opts.keepTimers) _stopLearningSound(_c);
    else if (!opts.preserveOtherSources) _stopLearningAudioNodesOnly(_c);
    const myAttempt = _c.practiceState.attemptToken;
    _c.deps.initAudio();
    await _c.deps.ensureAudioRunning();
    if (_isPreviewStale(_c, mySess, myAttempt, myPreviewSeq, null)) return false;
    await _c.deps.loadEmbeddedSfx();
    if (_isPreviewStale(_c, mySess, myAttempt, myPreviewSeq, opts)) return false;
    const distM = Number.isFinite(opts.distM) ? opts.distM : 2.2;
    const relDeg = Number.isFinite(opts.relDeg) ? opts.relDeg : 0;
    const ctx = _c.deps.getAudioCtx();
    const buf = _c.deps.getCreatureSfxBuffer(creatureId);
    if (!ctx || ctx.state !== 'running' || !_c.deps.getSfxBus() || !buf) {
      const errReason = (!ctx || ctx.state !== 'running') ? `ctx_${ctx ? ctx.state : 'missing'}` : 'missing_buffer';
      if (!opts.silentFallback) _c.deps.speakSystem(_Llearn(_c).audioMissingFallback, true);
      if (typeof opts.onError === 'function') opts.onError(errReason);
      return false;
    }
    if (!opts.preserveOtherSources) _stopLearningAudioNodesOnly(_c);
    const panner = new _c.deps.HeadShadowPanner(ctx, _c.deps.getSfxBus(), _c.deps.getReverbBus());
    if (opts.trackSpec) panner._practiceTrack = opts.trackSpec;
    panner.update(distM, relDeg, 8, _c.deps.getChkHeadShadow() ? _c.deps.getChkHeadShadow().checked : true, true);
    _recordPreviewPanner(_c, creatureId, _c.deps.getCreatureSfxId(creatureId), distM, relDeg, panner);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src._cancelled = false;
    const normGain = ctx.createGain();
    normGain.gain.value = _c.deps.getCreatureSfxNormGain(creatureId, 1.0) * 0.85;
    src.connect(normGain);
    normGain.connect(panner.input);
    _c.practiceState.activeAudioSources.push(src);
    _c.practiceState.activePanners.push(panner);
    let endHandled = false;
    let fallbackEndTid = null;
    const finishNatural = () => {
      if (endHandled) return;
      endHandled = true;
      if (fallbackEndTid !== null) {
        _c.deps.clearSchedTimeout(fallbackEndTid);
        const ti = _c.practiceState.scheduledTimers.indexOf(fallbackEndTid);
        if (ti >= 0) _c.practiceState.scheduledTimers.splice(ti, 1);
        fallbackEndTid = null;
      }
      _releasePreviewNodes(_c, src, normGain, panner);
      if (src._cancelled || _isPreviewStale(_c, mySess, myAttempt, null, null)) return;
      if (typeof opts.onEnded === 'function') opts.onEnded();
    };
    src.onended = finishNatural;
    try {
      src.start();
    } catch (_) {
      src._cancelled = true;
      _releasePreviewNodes(_c, src, normGain, panner);
      if (typeof opts.onError === 'function') opts.onError('start_failed');
      return false;
    }
    if (typeof opts.onStarted === 'function') opts.onStarted();
    if (typeof opts.onEnded === 'function') {
      const durMs = Math.max(150, Math.round(((Number.isFinite(buf.duration) && buf.duration > 0) ? buf.duration : 2.2) * 1000)) + 40;
      fallbackEndTid = _scheduleLearningTimer(_c, () => {
        if (!src._cancelled && _c.practiceState.attemptToken === myAttempt) finishNatural();
      }, durMs);
    }
    return true;
  }

  async function _playPracticeHomeSpatialBeacon(_c, isPortal = false) {
    const mySess = _c.practiceState.sessionId;
    _c.deps.initAudio();
    await _c.deps.ensureAudioRunning();
    if (_c.practiceState.sessionId !== mySess || !_c.practiceState.open || !_c.practiceState.active || _c.practiceState.paused) return false;
    if (!_c.deps.getAudioCtx() || !_c.deps.getSfxBus()) return false;
    const homeDir = _getDirectionToPracticeHome(_c);
    const dist = homeDir.dist;
    const rel = dist > 0.05 ? homeDir.rel : 0;
    const panner = new _c.deps.HeadShadowPanner(_c.deps.getAudioCtx(), _c.deps.getSfxBus(), _c.deps.getReverbBus());
    panner._practiceTrack = { mode: 'home', isPortal: Boolean(isPortal) };
    panner.update(Math.max(0.5, dist), rel, 8, _c.deps.getChkHeadShadow() ? _c.deps.getChkHeadShadow().checked : true, true);
    _c.practiceState.activePanners.push(panner);
    _schedulePannerCleanup(_c, panner, 1700);
    _c.practiceState.lastHomePanner = {
      isPortal: Boolean(isPortal),
      distM: Math.round(dist * 100) / 100,
      relDeg: Math.round(rel * 10) / 10,
      leftGain: panner.leftGain.gain.value,
      rightGain: panner.rightGain.gain.value
    };
    if (isPortal) _c.deps.learningSounds.playFairytalePortalBeacon(panner.input);
    else _c.deps.learningSounds.playCallHomeBeacon(panner.input);
    if (dist > _getPracticeHomeRadiusM(_c) && Math.abs(rel) <= 22) {
      _c.deps.learningSounds.playAlignmentChime();
    }
    return true;
  }

  async function _playLearningSound(_c, lessonId) {
    _stopLearningSound(_c);
    const lesson = _c.deps.SOUND_LESSONS.find((l) => l.id === lessonId);
    if (!lesson) return false;
    _c.deps.initAudio();
    await _c.deps.ensureAudioRunning();
    const LL = _Llearn(_c);
    if (lesson.soundType === 'creature') {
      return _playCreatureSpatialPreview(_c, lesson.creatureId || 'cricket', { distM: 2.0, relDeg: 0 });
    }
    if (lesson.soundType === 'spoken_demo') {
      const demoMsg = lesson.demoKey === 'gps_lost' ? _c.deps.t().msgGpsError : _c.deps.t().msgGpsRecovered;
      _c.deps.speakSystem(`${LL.demoPrefix}${demoMsg}`, true);
      return true;
    }
    if (lesson.soundType === 'home_brook') {
      if (_c.deps.getAudioCtx() && _c.deps.getSfxBus()) {
        const panner = new _c.deps.HeadShadowPanner(_c.deps.getAudioCtx(), _c.deps.getSfxBus(), _c.deps.getReverbBus());
        panner.update(2.2, 0, 8, true, true);
        _c.practiceState.activePanners.push(panner);
        _c.deps.learningSounds.playHomeBrookPulse(panner.input);
      }
      return true;
    }
    if (lesson.soundType === 'home_beacon') {
      if (_c.deps.getAudioCtx() && _c.deps.getSfxBus()) {
        const panner = new _c.deps.HeadShadowPanner(_c.deps.getAudioCtx(), _c.deps.getSfxBus(), _c.deps.getReverbBus());
        panner.update(2.5, 0, 8, true, true);
        _c.practiceState.activePanners.push(panner);
        _c.deps.learningSounds.playCallHomeBeacon(panner.input);
      }
      return true;
    }
    if (lesson.soundType === 'portal_beacon') {
      if (_c.deps.getAudioCtx() && _c.deps.getSfxBus()) {
        const panner = new _c.deps.HeadShadowPanner(_c.deps.getAudioCtx(), _c.deps.getSfxBus(), _c.deps.getReverbBus());
        panner.update(2.5, 0, 8, true, true);
        _c.practiceState.activePanners.push(panner);
        _c.deps.learningSounds.playFairytalePortalBeacon(panner.input);
      }
      return true;
    }
    if (lesson.soundType === 'pack' && typeof _c.deps.learningSounds[lesson.fn] === 'function') {
      _c.deps.learningSounds[lesson.fn](...(lesson.args || []));
      return true;
    }
    return false;
  }

  function _updateActivePracticePanners(_c) {
    if (!_c.practiceState.active || !_c.practiceState.activePanners.length) return;
    const headShadow = _c.deps.getChkHeadShadow() ? _c.deps.getChkHeadShadow().checked : true;
    const player = _c.practiceState.practicePlayer;
    const heading = player.heading;
    for (let i = 0; i < _c.practiceState.activePanners.length; i++) {
      const panner = _c.practiceState.activePanners[i];
      const tr = panner && panner._practiceTrack;
      if (!tr || typeof panner.update !== 'function') continue;
      let distM = tr.distM || 2.2;
      let relDeg = 0;
      if (tr.mode === 'direction') {
        relDeg = _c.deps.HljodleitRules.evaluateAngularErrorDeg(heading, tr.targetDirDeg).signedDeg;
      } else if (tr.mode === 'distractor') {
        const baseRel = _c.deps.HljodleitRules.evaluateAngularErrorDeg(heading, tr.targetDirDeg).signedDeg;
        relDeg = ((baseRel + (tr.offsetDeg || 180) + 540) % 360) - 180;
      } else if (tr.mode === 'target' && tr.targetPos) {
        const dx = tr.targetPos.x - player.x;
        const dy = tr.targetPos.y - player.y;
        distM = Math.max(0.5, Math.hypot(dx, dy));
        relDeg = distM > 0.05 ? _c.deps.relativeAngleDeg(dx, dy, heading) : 0;
      } else if (tr.mode === 'home') {
        const homeDir = _getDirectionToPracticeHome(_c);
        distM = Math.max(0.5, homeDir.dist);
        relDeg = homeDir.dist > 0.05 ? homeDir.rel : 0;
      }
      panner.update(distM, relDeg, 8, headShadow, true);
      if (tr.mode === 'home' && _c.practiceState.lastHomePanner) {
        _c.practiceState.lastHomePanner.distM = Math.round(distM * 100) / 100;
        _c.practiceState.lastHomePanner.relDeg = Math.round(relDeg * 10) / 10;
        _c.practiceState.lastHomePanner.leftGain = panner.leftGain.gain.value;
        _c.practiceState.lastHomePanner.rightGain = panner.rightGain.gain.value;
      } else if (tr.mode !== 'distractor' && _c.practiceState.lastPreviewPanner) {
        _c.practiceState.lastPreviewPanner.distM = Math.round(distM * 100) / 100;
        _c.practiceState.lastPreviewPanner.relDeg = Math.round(relDeg * 10) / 10;
        _c.practiceState.lastPreviewPanner.leftGain = panner.leftGain.gain.value;
        _c.practiceState.lastPreviewPanner.rightGain = panner.rightGain.gain.value;
      }
    }
  }

  function _showLearningView(_c, viewName, titleText, subText = '', opts = {}) {
    const card = _c.deps.$('learningHubCard');
    if (!card) return;
    _c.practiceState.open = true;
    _c.practiceState.view = viewName;
    card.classList.remove('hidden');
    const views = [
      'learningViewHub', 'learningViewSoundCats', 'learningViewSoundList', 'learningViewSoundLesson',
      'learningViewCreatures', 'learningViewQuiz', 'learningViewSkills', 'learningViewExercise',
      'learningViewProgress', 'learningViewWhatHeard'
    ];
    views.forEach((id) => {
      const el = _c.deps.$(id);
      if (el) el.classList.toggle('hidden', id !== viewName);
    });
    if (_c.deps.$('learningTitle') && titleText) _c.deps.setTextIfChanged(_c.deps.$('learningTitle'), titleText);
    if (_c.deps.$('learningSub')) _c.deps.setTextIfChanged(_c.deps.$('learningSub'), subText || '');
    _c.deps.syncModalIsolation();
    if (!opts.skipFocus && _c.deps.$('learningTitle')) _c.deps.focusSafely(_c.deps.$('learningTitle'));
  }

  function _syncLearningLabels(_c) {
    const LL = _Llearn(_c);
    const set = (id, txt) => { const el = _c.deps.$(id); if (el && txt !== undefined) _c.deps.setTextIfChanged(el, txt); };
    set('btnLearningGuidedTut', LL.btnGuidedTutorial);
    set('btnLearningOpenSounds', LL.btnLearnSounds);
    set('btnLearningOpenSkills', LL.btnPractiseSkill);
    set('btnLearningClose', LL.btnBackMain);
    set('btnLearningOpenQuiz', LL.btnSoundQuiz);
    set('btnLearningSoundCatsBack', LL.btnBackMain);
    set('btnLearningSoundListBack', LL.btnBackCategories);
    set('btnLessonPlay', LL.btnPlaySound);
    set('btnLessonMean', LL.btnWhatMeans);
    set('btnLessonWhen', LL.btnWhenHear);
    set('btnLessonAction', LL.btnWhatShouldIDo);
    set('btnLessonPractise', LL.btnPractiseThis);
    set('btnLessonNext', LL.btnNextSound);
    set('btnLessonBack', LL.btnBackMain);
    set('btnCreatureHearCall', LL.cHearCall);
    set('btnCreatureHearNear', LL.cHearNear);
    set('btnCreatureHearFar', LL.cHearFar);
    set('btnCreatureHearLeft', LL.cHearLeft);
    set('btnCreatureHearRight', LL.cHearRight);
    set('btnCreatureHearAhead', LL.cHearAhead);
    set('btnCreatureHearBehind', LL.cHearBehind);
    set('btnCreaturePractise', LL.cPractiseFind);
    set('btnCreatureFact', LL.cHearFact);
    set('btnCreatureBack', LL.btnBackCategories);
    set('btnQuizNext', LL.quizNextBtn);
    set('btnQuizReplay', LL.quizReplay);
    set('btnQuizClue', LL.quizClue);
    set('btnQuizExplain', LL.quizExplain);
    set('btnQuizSkip', LL.quizSkip);
    set('btnQuizFinish', LL.quizFinish);
    set('lblLearningDiff', LL.diffLabel);
    set('optLearnDiffLearn', LL.diffLearn);
    set('optLearnDiffPractise', LL.diffPractise);
    set('optLearnDiffChallenge', LL.diffChallenge);
    set('btnLearningOpenProgress', LL.btnProgress);
    set('btnLearningSkillsBack', LL.btnBackMain);
    set('btnExRepeat', LL.exRepeat);
    set('btnExReplay', LL.exReplay);
    set('btnExHint', LL.exHint);
    set('btnExPause', _c.practiceState.paused ? LL.exResume : LL.exPause);
    set('btnExFinish', LL.exFinish);
    set('btnExDoneAgain', LL.doneAgain);
    set('btnExDoneNext', LL.doneNext);
    set('btnExDoneChoose', LL.doneChoose);
    set('btnExDoneLearnMenu', LL.doneLearnMenu);
    set('btnExDoneStartGame', LL.doneStartGame);
    set('btnProgressRead', LL.progressRead);
    set('btnProgressClear', LL.progressClear);
    set('btnProgressBack', LL.btnBackMain);
    set('btnWhatReplay', LL.whatReplay);
    set('btnWhatAction', LL.whatAction);
    set('btnWhatPrev', LL.whatPrev);
    set('btnWhatLearnMore', LL.whatLearnMore);
    set('btnWhatReturn', LL.whatReturn);
  }

  function _openLearningMenu(_c) {
    if (typeof _c.deps.closeStoryPlayer === 'function' && typeof _c.deps.getStoryState() !== 'undefined' && _c.deps.getStoryState() && _c.deps.getStoryState().open) {
      _c.deps.closeStoryPlayer({ returnToTab: false });
    }
    if (_c.deps.state.running) _c.deps.setGameRunning(false, false);
    _stopLearningSound(_c, { clearWatchdog: true });
    _c.practiceState.active = false;
    _c.practiceState.paused = false;
    _c.practiceState.sessionId++;
    if (!_c.practiceState.open && typeof document !== 'undefined' && document.activeElement && document.activeElement !== document.body) {
      _c.practiceState.returnFocusEl = document.activeElement;
    }
    _syncLearningLabels(_c);
    const LL = _Llearn(_c);
    _showLearningView(_c, 'learningViewHub', LL.hubTitle, LL.hubSub);
  }

  function _openSoundLibrary(_c) {
    _stopLearningSound(_c);
    _c.practiceState.active = false;
    _syncLearningLabels(_c);
    const LL = _Llearn(_c);
    const listEl = _c.deps.$('learningSoundCatList');
    if (listEl) {
      const reg = _resetDynReg(_c, 'soundCats');
      listEl.innerHTML = '';
      _c.deps.SOUND_CATEGORIES.forEach((cat) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'small';
        btn.textContent = LL.catNames[cat.id] || cat.id;
        reg.on(btn, 'click', () => {
          if (cat.isCreatureLibrary) _openCreatureSoundExplorer(_c);
          else _openSoundCategoryList(_c, cat.id);
        });
        listEl.appendChild(btn);
      });
    }
    _showLearningView(_c, 'learningViewSoundCats', LL.soundsTitle, LL.soundsSub);
  }

  function _openSoundCategoryList(_c, catId) {
    _stopLearningSound(_c);
    _c.practiceState.activeCatId = catId;
    const LL = _Llearn(_c);
    const cat = _c.deps.SOUND_CATEGORIES.find((c) => c.id === catId) || _c.deps.SOUND_CATEGORIES[0];
    const listEl = _c.deps.$('learningSoundItemList');
    if (listEl) {
      const reg = _resetDynReg(_c, 'soundList');
      listEl.innerHTML = '';
      cat.lessonIds.forEach((lid) => {
        const info = LL.lessons[lid];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'small';
        btn.textContent = info ? info.title : lid;
        reg.on(btn, 'click', () => _openSoundLesson(_c, lid, catId));
        listEl.appendChild(btn);
      });
    }
    _showLearningView(_c, 'learningViewSoundList', LL.catNames[catId] || LL.soundsTitle, '');
  }

  function _openSoundLesson(_c, lessonId, catId = null, opts = {}) {
    _stopLearningSound(_c);
    _c.practiceState.activeLessonId = lessonId;
    if (catId) _c.practiceState.activeCatId = catId;
    _c.practiceState.lessonReturnView = (opts && opts.fromView) ? opts.fromView : 'sound_list';
    const LL = _Llearn(_c);
    const lesson = _c.deps.SOUND_LESSONS.find((l) => l.id === lessonId);
    const info = LL.lessons[lessonId] || { title: lessonId, mean: '', when: '', action: '' };
    const bodyText = (lesson && lesson.isSafety) ? `${info.mean} ${LL.safetyDemoNotice}` : info.mean;
    if (_c.deps.$('learningLessonBody')) _c.deps.setTextIfChanged(_c.deps.$('learningLessonBody'), bodyText);
    const pracWrap = _c.deps.$('lessonPractiseWrap');
    if (pracWrap) pracWrap.classList.toggle('hidden', !Boolean(lesson && lesson.relatedSkill));
    _showLearningView(_c, 'learningViewSoundLesson', info.title, '');
  }

  function _openCreatureSoundExplorer(_c, creatureId = null, opts = {}) {
    _stopLearningSound(_c);
    if (creatureId) _c.practiceState.activeCreatureId = creatureId;
    const LL = _Llearn(_c);
    const picker = _c.deps.$('learningCreaturePicker');
    let selectedBtn = null;
    if (picker) {
      const reg = _resetDynReg(_c, 'creatures');
      picker.innerHTML = '';
      _c.deps.CREATURES.forEach((c) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = `btnCreaturePick_${c.id}`;
        const isSelected = c.id === _c.practiceState.activeCreatureId;
        btn.className = 'small' + (isSelected ? ' primary' : '');
        btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
        btn.textContent = c.names[_c.deps.state.lang];
        reg.on(btn, 'click', () => _openCreatureSoundExplorer(_c, c.id, { keepFocusOnCreature: true }));
        picker.appendChild(btn);
        if (isSelected) selectedBtn = btn;
      });
    }
    const activeC = _c.deps.CREATURES.find((c) => c.id === _c.practiceState.activeCreatureId) || _c.deps.CREATURES[0];
    if (_c.deps.$('learningCreatureStatus')) _c.deps.setTextIfChanged(_c.deps.$('learningCreatureStatus'), activeC.names[_c.deps.state.lang]);
    const keepFocus = Boolean(opts && opts.keepFocusOnCreature && selectedBtn);
    _showLearningView(_c, 'learningViewCreatures', LL.creaturesTitle, LL.creaturesSub, { skipFocus: keepFocus });
    if (keepFocus && selectedBtn) _c.deps.focusSafely(selectedBtn);
  }

  function _showSoundQuizSummary(_c) {
    _stopLearningSound(_c);
    _c.practiceState.quizFinished = true;
    const LL = _Llearn(_c);
    const total = _c.practiceState.quizItems.length || _c.deps.SOUND_QUIZ_ITEMS.length;
    const summaryText = LL.quizSummary(_c.practiceState.quizScore, total, _c.practiceState.quizSkipped);
    if (_c.deps.$('learningQuizPrompt')) _c.deps.setTextIfChanged(_c.deps.$('learningQuizPrompt'), summaryText);
    if (_c.deps.$('learningQuizChoices')) _c.deps.$('learningQuizChoices').innerHTML = '';
    if (_c.deps.$('learningQuizFeedback')) _c.deps.setTextIfChanged(_c.deps.$('learningQuizFeedback'), '');
    if (_c.deps.$('quizNextWrap')) _c.deps.$('quizNextWrap').classList.add('hidden');
    if (_c.deps.$('learningQuizControlsWrap')) _c.deps.$('learningQuizControlsWrap').classList.add('hidden');
    const sumWrap = _c.deps.$('learningQuizSummaryWrap');
    if (sumWrap) {
      const reg = _resetDynReg(_c, 'quizSummary');
      sumWrap.innerHTML = '';
      sumWrap.classList.remove('hidden');
      const btnAgain = document.createElement('button');
      btnAgain.type = 'button';
      btnAgain.id = 'btnQuizPlayAgain';
      btnAgain.className = 'small primary';
      btnAgain.textContent = LL.quizPlayAgainBtn;
      reg.on(btnAgain, 'click', () => _openSoundQuiz(_c, 0, { fresh: true }));
      sumWrap.appendChild(btnAgain);
      if (_c.practiceState.quizMissedIds.length > 0) {
        const missedItems = _c.deps.SOUND_QUIZ_ITEMS.filter((it) => _c.practiceState.quizMissedIds.includes(it.id));
        if (missedItems.length > 0) {
          const btnReview = document.createElement('button');
          btnReview.type = 'button';
          btnReview.id = 'btnQuizReviewMissed';
          btnReview.className = 'small';
          btnReview.textContent = LL.quizReviewMissedBtn;
          reg.on(btnReview, 'click', () => _openSoundQuiz(_c, 0, { fresh: true, reviewItems: missedItems }));
          sumWrap.appendChild(btnReview);
        }
      }
      const btnReturn = document.createElement('button');
      btnReturn.type = 'button';
      btnReturn.id = 'btnQuizSummaryReturn';
      btnReturn.className = 'small';
      btnReturn.textContent = LL.quizReturnLearningBtn;
      reg.on(btnReturn, 'click', () => _openSoundLibrary(_c));
      sumWrap.appendChild(btnReturn);
      _showLearningView(_c, 'learningViewQuiz', LL.quizTitle, '', { skipFocus: true });
      _c.deps.focusSafely(btnAgain);
    } else {
      _showLearningView(_c, 'learningViewQuiz', LL.quizTitle, '');
    }
    _c.deps.speakSystem(summaryText, true);
  }

  function _openSoundQuiz(_c, idx = 0, opts = {}) {
    _stopLearningSound(_c);
    if (opts.fresh || !_c.practiceState.quizItems.length) {
      _c.practiceState.quizItems = (opts.reviewItems && opts.reviewItems.length) ? opts.reviewItems.slice() : _c.deps.SOUND_QUIZ_ITEMS.slice();
      _c.practiceState.quizScore = 0;
      _c.practiceState.quizSkipped = 0;
      _c.practiceState.quizMissedIds = [];
      _c.practiceState.quizFinished = false;
    }
    if (idx >= _c.practiceState.quizItems.length) {
      _showSoundQuizSummary(_c);
      return;
    }
    _c.practiceState.quizIdx = Math.max(0, idx);
    _c.practiceState.quizAnswered = false;
    _c.practiceState.quizPlaybackReady = false;
    _c.practiceState.quizFinished = false;
    const LL = _Llearn(_c);
    const item = _c.practiceState.quizItems[_c.practiceState.quizIdx];
    const choicesIds = [item.lessonId, ...item.distractors].sort((a, b) => a.localeCompare(b));
    if (_c.deps.$('learningQuizSummaryWrap')) _c.deps.$('learningQuizSummaryWrap').classList.add('hidden');
    if (_c.deps.$('learningQuizControlsWrap')) _c.deps.$('learningQuizControlsWrap').classList.remove('hidden');
    if (_c.deps.$('quizNextWrap')) _c.deps.$('quizNextWrap').classList.add('hidden');
    if (_c.deps.$('learningQuizPrompt')) _c.deps.setTextIfChanged(_c.deps.$('learningQuizPrompt'), `${_c.practiceState.quizIdx + 1}/${_c.practiceState.quizItems.length} — ${LL.quizPrompt}`);
    if (_c.deps.$('learningQuizFeedback')) _c.deps.setTextIfChanged(_c.deps.$('learningQuizFeedback'), '');
    const wrap = _c.deps.$('learningQuizChoices');
    if (wrap) {
      const reg = _resetDynReg(_c, 'quizChoices');
      wrap.innerHTML = '';
      choicesIds.forEach((lid) => {
        const info = LL.lessons[lid] || { title: lid, mean: '' };
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'small';
        btn.textContent = info.title;
        reg.on(btn, 'click', () => {
          if (_c.practiceState.quizAnswered || _c.practiceState.quizFinished) return;
          if (!_c.practiceState.quizPlaybackReady) {
            _c.deps.speakSystem(LL.quizWaitSound, true);
            return;
          }
          _c.practiceState.quizAnswered = true;
          const correctInfo = LL.lessons[item.lessonId] || { title: item.lessonId, mean: '' };
          if (lid === item.lessonId) {
            _c.practiceState.quizScore++;
            const msg = LL.quizCorrect(correctInfo.title);
            if (_c.deps.$('learningQuizFeedback')) _c.deps.setTextIfChanged(_c.deps.$('learningQuizFeedback'), msg);
            _c.deps.speakSystem(msg, true);
          } else {
            if (!_c.practiceState.quizMissedIds.includes(item.id)) _c.practiceState.quizMissedIds.push(item.id);
            const msg = LL.quizWrong(correctInfo.title, correctInfo.mean);
            if (_c.deps.$('learningQuizFeedback')) _c.deps.setTextIfChanged(_c.deps.$('learningQuizFeedback'), msg);
            _c.deps.speakSystem(msg, true);
          }
          if (_c.deps.$('quizNextWrap')) _c.deps.$('quizNextWrap').classList.remove('hidden');
        });
        wrap.appendChild(btn);
      });
    }
    _showLearningView(_c, 'learningViewQuiz', LL.quizTitle, '');
    const mySess = _c.practiceState.sessionId;
    const myIdx = _c.practiceState.quizIdx;
    const p = _playLearningSound(_c, item.lessonId);
    if (p && typeof p.then === 'function') {
      p.then((ok) => {
        if (ok !== false && _c.practiceState.sessionId === mySess && _c.practiceState.quizIdx === myIdx) {
          _c.practiceState.quizPlaybackReady = true;
        }
      });
    } else {
      _c.practiceState.quizPlaybackReady = true;
    }
  }

  function _openSkillsMenu(_c) {
    _stopLearningSound(_c, { clearWatchdog: true });
    _c.practiceState.active = false;
    _c.practiceState.paused = false;
    _syncLearningLabels(_c);
    const LL = _Llearn(_c);
    const diffSel = _c.deps.$('learningDiffSelect');
    if (diffSel) diffSel.value = _c.practiceState.difficulty;
    const progress = _c.deps.storage.loadPracticeProgress();
    const listEl = _c.deps.$('learningSkillList');
    if (listEl) {
      const reg = _resetDynReg(_c, 'skills');
      listEl.innerHTML = '';
      _c.deps.PRACTICE_EXERCISES.forEach((ex) => {
        const info = LL.skills[ex.id] || { name: ex.id, desc: '' };
        const rec = progress[ex.id];
        const doneSuffix = (rec && rec.completed > 0) ? ` (${rec.completed})` : '';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = `btnSkill_${ex.id}`;
        btn.className = 'small';
        btn.textContent = `${info.name}${doneSuffix}`;
        reg.on(btn, 'click', () => {
          _c.practiceState.lastSkillExId = ex.id;
          _c.deps.startPracticeSession(ex.id, _c.practiceState.difficulty);
        });
        listEl.appendChild(btn);
      });
    }
    const restoreBtn = _c.practiceState.lastSkillExId ? _c.deps.$(`btnSkill_${_c.practiceState.lastSkillExId}`) : null;
    _showLearningView(_c, 'learningViewSkills', LL.skillsTitle, LL.skillsSub, { skipFocus: Boolean(restoreBtn) });
    if (restoreBtn) _c.deps.focusSafely(restoreBtn);
  }

  function _isSensorDependentExercise(_c, ex) {
    if (!ex) return false;
    return Boolean(ex.requiresWalking || ['turn_to_sound', 'clock_directions', 'spatial_memory', 'selective_listening', 'movement_practice'].includes(ex.id));
  }

  function _pickPracticeChoice(_c, key, pool) {
    if (!Array.isArray(pool) || !pool.length) return null;
    if (pool.length === 1) return pool[0];
    const prev = _c.practiceState.lastChoiceByEx[key];
    const filtered = pool.filter((item) => item !== prev);
    const list = filtered.length ? filtered : pool;
    const chosen = list[Math.floor(_c.deps.rand() * list.length)] || list[0];
    _c.practiceState.lastChoiceByEx[key] = chosen;
    return chosen;
  }

  function _getPracticeAvailSpaceM(_c) {
    return _c.deps.isIndoorRoomActive()
      ? Math.min(_c.deps.state.indoorRoom.halfW, _c.deps.state.indoorRoom.halfL)
      : _c.deps.state.indoorRadiusM;
  }

  function _isPracticeOutOfBounds(_c, px, py) {
    if (_c.deps.isIndoorRoomActive()) {
      return Math.abs(px) >= _c.deps.state.indoorRoom.halfW || Math.abs(py) >= _c.deps.state.indoorRoom.halfL;
    }
    return Math.hypot(px, py) >= _c.deps.state.indoorRadiusM;
  }

  function _isPracticeNearBoundary(_c, px, py) {
    const margin = _getPracticeBoundaryMarginM(_c);
    if (_c.deps.isIndoorRoomActive()) {
      return Math.abs(px) >= Math.max(0.5, _c.deps.state.indoorRoom.halfW - margin) ||
        Math.abs(py) >= Math.max(0.5, _c.deps.state.indoorRoom.halfL - margin);
    }
    return Math.hypot(px, py) >= Math.max(0.5, _c.deps.state.indoorRadiusM - margin);
  }

  function _getRemainingPracticeSpaceM(_c, px, py) {
    if (px === undefined) px = _c.practiceState.practicePlayer.x;
    if (py === undefined) py = _c.practiceState.practicePlayer.y;
    if (_c.deps.isIndoorRoomActive()) {
      return Math.max(0, Math.min(_c.deps.state.indoorRoom.halfW - Math.abs(px), _c.deps.state.indoorRoom.halfL - Math.abs(py)));
    }
    return Math.max(0, _c.deps.state.indoorRadiusM - Math.hypot(px, py));
  }

  function _getPracticeSensorRequirements(_c, exId, mvType) {
    if (mvType === undefined) mvType = _c.practiceState.mvType;
    if (exId === 'find_direction' || exId === 'near_far') {
      return { needsHeading: false, needsAccel: false };
    }
    if (exId === 'turn_to_sound' || exId === 'clock_directions' || exId === 'spatial_memory' || exId === 'selective_listening') {
      return { needsHeading: true, needsAccel: false };
    }
    if (exId === 'movement_practice') {
      const walking = mvType === 'steps' || mvType === 'jump';
      return { needsHeading: !walking, needsAccel: walking };
    }
    if (exId === 'walk_to_sound' || exId === 'find_home' || exId === 'practice_adventure') {
      return { needsHeading: true, needsAccel: true };
    }
    return { needsHeading: false, needsAccel: false };
  }

  function _isPracticeSafetyBlocked(_c) {
    return Boolean(
      _c.practiceState.boundarySuspended ||
      _c.practiceState.phase === 'boundary_recovery' ||
      _c.practiceState.phase === 'need_safe_origin'
    );
  }

  function _schedulePracticeSensorWatchdog(_c) {
    _clearPracticeSensorWatchdog(_c);
    const req = _getPracticeSensorRequirements(_c, _c.practiceState.exerciseId, _c.practiceState.mvType);
    if (!req.needsHeading && !req.needsAccel) return;
    const mySess = _c.practiceState.sessionId;
    _c.practiceState.sensorWaitStartedAt = _c.deps.nowPerf();
    const tickWatchdog = () => {
      _c.practiceState.sensorWatchdogTimerId = null;
      if (
        _c.practiceState.sessionId !== mySess ||
        !_c.practiceState.active ||
        _c.practiceState.paused ||
        _isPracticeSafetyBlocked(_c) ||
        _c.practiceState.phase === 'done' ||
        _c.practiceState.phase === 'awaiting_permission' ||
        _c.practiceState.phase === 'paused_after_permission'
      ) {
        return;
      }
      const curReq = _getPracticeSensorRequirements(_c, _c.practiceState.exerciseId, _c.practiceState.mvType);
      if (!curReq.needsHeading && !curReq.needsAccel) return;
      const now = _c.deps.nowPerf();
      const waitAnchor = (_c.practiceState.sensorWaitStartedAt !== null && _c.practiceState.sensorWaitStartedAt !== undefined)
        ? _c.practiceState.sensorWaitStartedAt
        : now;
      const accelMissing = curReq.needsAccel && (
        _c.practiceState.lastValidAccelAt <= 0
          ? (now - waitAnchor > 8000)
          : (now - Math.max(waitAnchor, _c.practiceState.lastValidAccelAt) > 8000)
      );
      const headingMissing = curReq.needsHeading && (
        _c.practiceState.lastValidHeadingAt <= 0
          ? (now - waitAnchor > 8000)
          : (now - Math.max(waitAnchor, _c.practiceState.lastValidHeadingAt) > 8000)
      );
      if (accelMissing || headingMissing) {
        const hadAnyRequired = (curReq.needsAccel && _c.practiceState.lastValidAccelAt > 0) || (curReq.needsHeading && _c.practiceState.lastValidHeadingAt > 0);
        // Invalidate movement readiness whenever the sensor stream fails or is interrupted.
        _c.practiceState.readiness.verifiedTurn = false;
        _c.practiceState.readiness.verifiedWalk = false;
        _c.practiceState.readiness.active = false;
        _c.practiceState.sensorStatus = hadAnyRequired ? 'interrupted' : 'no_data';
        _c.practiceState.paused = true;
        _c.practiceState.phase = 'sensor_interrupted';
        _c.practiceState.alignedSinceMs = 0;
        _stopLearningSound(_c, { clearWatchdog: true });
        _syncLearningLabels(_c);
        const LL = _Llearn(_c);
        const msg = hadAnyRequired ? LL.practiceSensorsInterrupted : (LL.practiceSensorsNoData || LL.practiceSensorsInterrupted);
        if (_c.deps.$('learningExInstruction')) _c.deps.setTextIfChanged(_c.deps.$('learningExInstruction'), msg);
        const actionsEl = _c.deps.$('learningExActions');
        if (actionsEl) {
          const reg = _resetDynReg(_c, 'exActions');
          actionsEl.innerHTML = '';
          const btnRetry = document.createElement('button');
          btnRetry.type = 'button';
          btnRetry.id = 'btnExSensorRetry';
          btnRetry.className = 'small primary';
          btnRetry.textContent = LL.practiceSensorRetryBtn;
          reg.on(btnRetry, 'click', () => _retryPracticeSensors(_c));
          const btnStat = document.createElement('button');
          btnStat.type = 'button';
          btnStat.id = 'btnExSensorStationary';
          btnStat.className = 'small';
          btnStat.textContent = LL.practiceSensorStationaryBtn;
          reg.on(btnStat, 'click', () => _c.deps.startPracticeSession('find_direction', _c.practiceState.difficulty));
          actionsEl.appendChild(btnRetry);
          actionsEl.appendChild(btnStat);
          _c.deps.focusSafely(btnRetry);
        }
        _c.deps.speakSystem(msg, true);
        return;
      }
      _c.practiceState.sensorWatchdogTimerId = _c.deps.schedTimeout(tickWatchdog, 2000);
    };
    _c.practiceState.sensorWatchdogTimerId = _c.deps.schedTimeout(tickWatchdog, 2000);
  }

  function _showPracticeSafeOriginPrompt(_c) {
    const LL = _Llearn(_c);
    _stopLearningSound(_c, { clearWatchdog: true });
    _c.practiceState.paused = true;
    _c.practiceState.phase = 'need_safe_origin';
    _c.practiceState.alignedSinceMs = 0;
    _c.practiceState.currentInstruction = LL.practiceNeedSafeOrigin;
    _syncLearningLabels(_c);
    if (_c.deps.$('learningExInstruction')) _c.deps.setTextIfChanged(_c.deps.$('learningExInstruction'), LL.practiceNeedSafeOrigin);
    const actionsEl = _c.deps.$('learningExActions');
    if (actionsEl) {
      const reg = _resetDynReg(_c, 'exActions');
      actionsEl.innerHTML = '';
      const btnOrigin = document.createElement('button');
      btnOrigin.type = 'button';
      btnOrigin.id = 'btnExConfirmSafeOrigin';
      btnOrigin.className = 'small primary';
      btnOrigin.textContent = LL.practiceSafeRestartBtn;
      reg.on(btnOrigin, 'click', () => {
        _c.practiceState.practiceHome = { x: 0, y: 0 };
        _c.practiceState.physicalPos = { x: 0, y: 0 };
        _c.practiceState.practicePlayer.x = 0;
        _c.practiceState.practicePlayer.y = 0;
        _c.practiceState.boundaryWarned = false;
        _c.practiceState.boundarySuspended = false;
        _c.practiceState.paused = false;
        _c.deps.startPracticeAttempt({ originConfirmed: true });
      });
      const btnTurn = document.createElement('button');
      btnTurn.type = 'button';
      btnTurn.className = 'small';
      btnTurn.textContent = LL.skills.turn_to_sound.name;
      reg.on(btnTurn, 'click', () => _c.deps.startPracticeSession('turn_to_sound', _c.practiceState.difficulty));
      actionsEl.appendChild(btnOrigin);
      actionsEl.appendChild(btnTurn);
      _c.deps.focusSafely(btnOrigin);
    }
    _c.deps.speakSystem(LL.practiceNeedSafeOrigin, true);
  }

  function _retryPracticeSensors(_c) {
    const exId = _c.practiceState.exerciseId || 'turn_to_sound';
    const preservedCreature = _c.practiceState.selectedCreatureId;
    _stopLearningSound(_c, { clearWatchdog: true });
    _c.practiceState.lastValidAccelAt = 0;
    _c.practiceState.lastValidHeadingAt = 0;
    _c.practiceState.lastSensorPacketAt = 0;
    _c.practiceState.sensorWaitStartedAt = null;
    _c.practiceState.readiness.verifiedTurn = false;
    _c.practiceState.readiness.verifiedWalk = false;
    _c.practiceState.readiness.active = false;
    _c.practiceState.readiness.step = 'idle';
    _c.practiceState.skipReadinessForSession = false;
    _c.practiceState.sensorStatus = 'waiting_data';
    _c.practiceState.paused = false;
    return _c.deps.startPracticeSession(exId, _c.practiceState.difficulty, {
      preserveCreature: Boolean(preservedCreature),
      creatureId: preservedCreature || undefined
    });
  }

  function _scheduleReadinessProgressTimer(_c) {
    _clearReadinessProgressTimer(_c);
    const rd = _c.practiceState.readiness;
    if (!rd || !rd.active || _c.practiceState.phase !== 'readiness') return;
    const mySess = _c.practiceState.sessionId;
    const myStep = rd.step;
    rd.stepStartedAt = _c.deps.nowPerf();
    rd.lastProgressAt = rd.stepStartedAt;
    rd.progressHintStage = 0;
    const tickProgress = () => {
      rd.progressTimerId = null;
      if (
        _c.practiceState.sessionId !== mySess ||
        !_c.practiceState.active ||
        _c.practiceState.paused ||
        _isPracticeSafetyBlocked(_c) ||
        _c.practiceState.phase !== 'readiness' ||
        !rd.active ||
        rd.step !== myStep
      ) {
        return;
      }
      const now = _c.deps.nowPerf();
      const anchor = (rd.lastProgressAt !== null && rd.lastProgressAt !== undefined) ? rd.lastProgressAt : rd.stepStartedAt;
      const elapsed = now - anchor;
      const LL = _Llearn(_c);
      if (elapsed >= 6000 && rd.progressHintStage < 1) {
        rd.progressHintStage = 1;
        const nudge = myStep === 'walk_steps'
          ? LL.readinessNoStepsYet
          : (myStep === 'turn_back' ? LL.readinessNoTurnBackYet : LL.readinessNoTurnYet);
        _c.practiceState.currentInstruction = nudge;
        if (_c.deps.$('learningExInstruction')) _c.deps.setTextIfChanged(_c.deps.$('learningExInstruction'), nudge);
        _c.deps.speakSystem(nudge, true);
      } else if (elapsed >= 15000 && rd.progressHintStage < 2) {
        rd.progressHintStage = 2;
        const msg = myStep === 'walk_steps' ? LL.readinessTroubleshootWalk : LL.readinessTroubleshootTurn;
        _c.practiceState.currentInstruction = msg;
        if (_c.deps.$('learningExInstruction')) _c.deps.setTextIfChanged(_c.deps.$('learningExInstruction'), msg);
        const actionsEl = _c.deps.$('learningExActions');
        if (actionsEl && !_c.deps.$('btnExReadinessListening')) {
          const btnListen = document.createElement('button');
          btnListen.type = 'button';
          btnListen.id = 'btnExReadinessListening';
          btnListen.className = 'small';
          btnListen.textContent = LL.practiceSensorStationaryBtn;
          _getDynReg(_c, 'exActions').on(btnListen, 'click', () => _c.deps.startPracticeSession('find_direction', _c.practiceState.difficulty));
          actionsEl.appendChild(btnListen);
        }
        _c.deps.speakSystem(msg, true);
        return; // Stop automatic nagging after troubleshooting offer
      }
      rd.progressTimerId = _c.deps.schedTimeout(tickProgress, 1500);
    };
    rd.progressTimerId = _c.deps.schedTimeout(tickProgress, 1500);
  }

  function _startMovementReadinessCheck(_c, targetExId, needsWalk) {
    const LL = _Llearn(_c);
    const rd = _c.practiceState.readiness;
    const curX = Number.isFinite(_c.practiceState.physicalPos.x) ? _c.practiceState.physicalPos.x : 0;
    const curY = Number.isFinite(_c.practiceState.physicalPos.y) ? _c.practiceState.physicalPos.y : 0;
    const walkNeedM = 2 * (_c.deps.state.strideM || 0.52) + _getPracticeBoundaryMarginM(_c);
    // Never instruct the player to walk before confirming suitable physical clearance.
    if (needsWalk && (_getRemainingPracticeSpaceM(_c, curX, curY) < walkNeedM || _isPracticeNearBoundary(_c, curX, curY) || _isPracticeOutOfBounds(_c, curX, curY))) {
      if (Math.hypot(curX, curY) > 0.4) {
        _showPracticeSafeOriginPrompt(_c);
      } else {
        _c.deps.speakSystem(LL.spaceTooSmall, true);
        _c.deps.startPracticeSession('turn_to_sound', _c.practiceState.difficulty);
      }
      return false;
    }
    _stopLearningSound(_c, { clearWatchdog: true });
    rd.active = true;
    rd.pendingExerciseId = targetExId;
    rd.needsWalk = Boolean(needsWalk);
    rd.startHeadingDeg = _c.practiceState.practicePlayer.heading;
    rd.accumTurnDeg = 0;
    rd.steps = 0;
    rd.step = rd.verifiedTurn && rd.needsWalk ? 'walk_steps' : 'turn_right';
    _c.practiceState.phase = 'readiness';
    _c.practiceState.paused = false;
    _c.practiceState.lastHeadingDeg = _c.practiceState.practicePlayer.heading;
    _c.practiceState.currentInstruction = rd.step === 'walk_steps' ? LL.readinessWalkSteps : LL.readinessTurnRight;
    const actionsEl = _c.deps.$('learningExActions');
    if (actionsEl) {
      const reg = _resetDynReg(_c, 'exActions');
      actionsEl.innerHTML = '';
      const btnRetry = document.createElement('button');
      btnRetry.type = 'button';
      btnRetry.id = 'btnExReadinessRetry';
      btnRetry.className = 'small';
      btnRetry.textContent = LL.readinessRetryBtn;
      reg.on(btnRetry, 'click', () => _startMovementReadinessCheck(_c, targetExId, needsWalk));
      const btnBack = document.createElement('button');
      btnBack.type = 'button';
      btnBack.id = 'btnExReadinessMenu';
      btnBack.className = 'small';
      btnBack.textContent = LL.readinessSkipBtn;
      reg.on(btnBack, 'click', () => _openSkillsMenu(_c));
      actionsEl.appendChild(btnRetry);
      actionsEl.appendChild(btnBack);
    }
    if (_c.deps.$('learningExInstruction')) {
      _c.deps.setTextIfChanged(_c.deps.$('learningExInstruction'), _c.practiceState.currentInstruction);
      _c.deps.focusSafely(_c.deps.$('learningExInstruction'));
    }
    _c.deps.speakSystem(_c.practiceState.currentInstruction, true);
    _schedulePracticeSensorWatchdog(_c);
    _scheduleReadinessProgressTimer(_c);
    return true;
  }

  function _reset(_c) {
      _stopLearningSound(_c);
      _clearPracticeHoldTimer(_c);
      _clearPracticeSensorWatchdog(_c);
      _clearReadinessProgressTimer(_c);
      _c.practiceState.active = false;
      _c.practiceState.paused = false;
    }

  function _dispose(_c) {
      Object.keys(_c.dynRegs).forEach((k) => { _c.dynRegs[k].dispose(); });
      _reset(_c);
    }

  function createLearnAudioPracticeController(deps) {
    if (!deps || typeof deps !== 'object') {
      throw new Error('createLearnAudioPracticeController: deps object is required');
    }
    const _c = { deps, dynRegs: {} };
    _c.practiceState = {
    open: false,
    view: 'hub',
    active: false,
    exerciseId: null,
    difficulty: 'learn',
    phase: 'idle',
    paused: false,
    currentInstruction: '',
    targetDirectionDeg: 90,
    targetDistanceM: 2.0,
    startingHeadingDeg: 0,
    practiceHome: { x: 0, y: 0 },
    practicePlayer: { x: 0, y: 0, heading: 0 },
    practiceTargets: [],
    attempts: 0,
    completedAttempts: 0,
    hintsUsed: 0,
    scheduledTimers: [],
    activeAudioSources: [],
    activePanners: [],
    sessionId: 0,
    alignedSinceMs: 0,
    accumTurnDeg: 0,
    lastHeadingDeg: null,
    stepCount: 0,
    activeCatId: 'essential',
    activeLessonId: 'creature_call',
    activeCreatureId: 'cricket',
    quizIdx: 0,
    quizAnswered: false,
    whatIdx: 0,
    nearFarDists: [1.5, 7.5],
    targetClock: 3,
    targetDirKey: 'right',
    mvType: 'turn_left',
    mvLabel: '',
    mvTargetDeg: -90,
    mvTargetSteps: 3,
    adventureStage: 0,
    adventureGreetDistM: 0,
    adventureGreetSteps: 0,
    returnFocusEl: null,
    lastPreviewPanner: null,
    lastHomePanner: null,
    lastChoiceByEx: {},
    boundaryWarned: false,
    boundarySuspended: false,
    pausedFromHidden: false,
    loopCycles: 0,
    loopToken: 0,
    attemptToken: 0,
    previewSeq: 0,
    audioReady: false,
    audioReadyAttemptToken: -1,
    audioFailed: false,
    audioFailureReason: null,
    holdTimerId: null,
    sensorWatchdogTimerId: null,
    lastSensorPacketAt: 0,
    lastValidAccelAt: 0,
    lastValidHeadingAt: 0,
    sensorWaitStartedAt: null,
    orientOriginDeg: null,
    lastGyroRawCompassDeg: null,
    permissionGrantedWhileHidden: false,
    physicalPos: { x: 0, y: 0 },
    findHomeOutDistM: 1.4,
    lastSkillExId: null,
    selectedCreatureId: null,
    lessonReturnView: 'sound_list',
    quizItems: [],
    quizScore: 0,
    quizSkipped: 0,
    quizMissedIds: [],
    quizPlaybackReady: false,
    quizFinished: false,
    readiness: {
      active: false,
      step: 'idle',
      verifiedTurn: false,
      verifiedWalk: false,
      needsWalk: false,
      startHeadingDeg: 0,
      accumTurnDeg: 0,
      steps: 0,
      pendingExerciseId: null,
      stepStartedAt: 0,
      lastProgressAt: 0,
      progressHintStage: 0,
      progressTimerId: null
    },
    sensorStatus: 'idle',
    memoryReady: true,
    nearFarReady: true,
    distractorOffsets: [],
    playedSoundLog: []
  };
    return {
      practiceState: _c.practiceState,
      Llearn() { return _Llearn(_c); },
      schedulePannerCleanup(panner, delayMs = 1700) { return _schedulePannerCleanup(_c, panner, delayMs); },
      getPracticeCaptureRadiusM() { return _getPracticeCaptureRadiusM(_c); },
      getPracticeHomeRadiusM() { return _getPracticeHomeRadiusM(_c); },
      getPracticeBoundaryMarginM() { return _getPracticeBoundaryMarginM(_c); },
      isPracticeExerciseWalking(exId, mvType) { return _isPracticeExerciseWalking(_c, exId, mvType); },
      getDirectionToPracticeHome() { return _getDirectionToPracticeHome(_c); },
      getPracticeCreatureId() { return _getPracticeCreatureId(_c); },
      getReadinessHintText() { return _getReadinessHintText(_c); },
      isPracticeActionAllowed(action) { return _isPracticeActionAllowed(_c, action); },
      getCurrentPracticeObjective() { return _getCurrentPracticeObjective(_c); },
      scheduleLearningTimer(fn, ms) { return _scheduleLearningTimer(_c, fn, ms); },
      clearPracticeHoldTimer() { return _clearPracticeHoldTimer(_c); },
      clearPracticeSensorWatchdog() { return _clearPracticeSensorWatchdog(_c); },
      clearReadinessProgressTimer() { return _clearReadinessProgressTimer(_c); },
      stopLearningAudioNodesOnly() { return _stopLearningAudioNodesOnly(_c); },
      stopLearningSound(opts = {}) { return _stopLearningSound(_c, opts); },
      isListeningDependentExercise(exId) { return _isListeningDependentExercise(_c, exId); },
      isPracticeAudioReady() { return _isPracticeAudioReady(_c); },
      syncPracticeAnswerControls() { return _syncPracticeAnswerControls(_c); },
      markPracticeAudioStarted(mySess, myAttempt) { return _markPracticeAudioStarted(_c, mySess, myAttempt); },
      retryPracticeAudio() { return _retryPracticeAudio(_c); },
      enterPracticeAudioRecovery(reason, mySess, myAttempt) { return _enterPracticeAudioRecovery(_c, reason, mySess, myAttempt); },
      async playCreatureSpatialPreview(creatureId, opts = {}) { return _playCreatureSpatialPreview(_c, creatureId, opts); },
      async playPracticeHomeSpatialBeacon(isPortal = false) { return _playPracticeHomeSpatialBeacon(_c, isPortal); },
      async playLearningSound(lessonId) { return _playLearningSound(_c, lessonId); },
      updateActivePracticePanners() { return _updateActivePracticePanners(_c); },
      showLearningView(viewName, titleText, subText = '', opts = {}) { return _showLearningView(_c, viewName, titleText, subText, opts); },
      syncLearningLabels() { return _syncLearningLabels(_c); },
      openLearningMenu() { return _openLearningMenu(_c); },
      openSoundLibrary() { return _openSoundLibrary(_c); },
      openSoundCategoryList(catId) { return _openSoundCategoryList(_c, catId); },
      openSoundLesson(lessonId, catId = null, opts = {}) { return _openSoundLesson(_c, lessonId, catId, opts); },
      openCreatureSoundExplorer(creatureId = null, opts = {}) { return _openCreatureSoundExplorer(_c, creatureId, opts); },
      showSoundQuizSummary() { return _showSoundQuizSummary(_c); },
      openSoundQuiz(idx = 0, opts = {}) { return _openSoundQuiz(_c, idx, opts); },
      openSkillsMenu() { return _openSkillsMenu(_c); },
      isSensorDependentExercise(ex) { return _isSensorDependentExercise(_c, ex); },
      pickPracticeChoice(key, pool) { return _pickPracticeChoice(_c, key, pool); },
      getPracticeAvailSpaceM() { return _getPracticeAvailSpaceM(_c); },
      isPracticeOutOfBounds(px, py) { return _isPracticeOutOfBounds(_c, px, py); },
      isPracticeNearBoundary(px, py) { return _isPracticeNearBoundary(_c, px, py); },
      getRemainingPracticeSpaceM(px, py) { return _getRemainingPracticeSpaceM(_c, px, py); },
      getPracticeSensorRequirements(exId, mvType) { return _getPracticeSensorRequirements(_c, exId, mvType); },
      isPracticeSafetyBlocked() { return _isPracticeSafetyBlocked(_c); },
      schedulePracticeSensorWatchdog() { return _schedulePracticeSensorWatchdog(_c); },
      showPracticeSafeOriginPrompt() { return _showPracticeSafeOriginPrompt(_c); },
      retryPracticeSensors() { return _retryPracticeSensors(_c); },
      scheduleReadinessProgressTimer() { return _scheduleReadinessProgressTimer(_c); },
      startMovementReadinessCheck(targetExId, needsWalk) { return _startMovementReadinessCheck(_c, targetExId, needsWalk); },
      reset() { return _reset(_c); },
      dispose() { return _dispose(_c); }
    };
  }

  const api = { createLearnAudioPracticeController };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.LearnAudioPractice = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

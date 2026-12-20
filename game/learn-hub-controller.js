/**
 * @module game/learn-hub-controller
 * Learning Hub practice session engine: attempts, alignment holds, boundary checks, evaluation, progress, and UI listeners.
 *
 * Extracted in Assignment 8D Wave 1 (ADR-001 flat two-tier UMD layout).
 * Exports:
 *   - createLearnHubController(deps) -> { startPracticeSession, startPracticeAttempt, playSpatialMemoryCue, playNearFarComparison, playPracticeLoopSound, evaluatePracticeAlignmentHold, checkPracticeBoundaryAfterStep, updatePracticeSession, evaluatePracticeAttempt, repeatPracticeInstruction, pausePracticeSession, resumePracticeSession, completePracticeSession, exitPracticeSession, openPracticeProgress, openWhatDidIHear, reset, dispose }
 */
(function (root) {
  'use strict';

  function _startPracticeSession(_c, exerciseId, difficulty = null, opts = {}) {
    if (_c.deps.state.running) _c.deps.setGameRunning(false, false);
    _c.deps.stopLearningSound({ clearWatchdog: true });
    const ex = _c.deps.PRACTICE_EXERCISES.find((e) => e.id === exerciseId);
    if (!ex) return false;
    if (difficulty && ['learn', 'practise', 'challenge'].includes(difficulty)) {
      _c.deps.practiceState.difficulty = difficulty;
    }
    const needsSensors = _c.deps.isSensorDependentExercise(ex);
    if (needsSensors && _c.deps.DEV_SIM_ENABLED && _c.deps.getDevSim().sensorsUnavailable) {
      _c.deps.practiceState.sensorStatus = 'unsupported';
      _c.deps.speakSystem(_c.deps.Llearn().motionDeniedPractice, true);
      _startPracticeSession(_c, 'find_direction', _c.deps.practiceState.difficulty);
      return false;
    }
    // Check available space (practice capture radius + stride-aware stopping margin) before starting walking exercises
    const availSpaceM = _c.deps.getPracticeAvailSpaceM();
    const minWalkingSpaceM = (Math.max(_c.deps.getPracticeCaptureRadiusM(), _c.deps.state.mode === 'indoor' ? _c.deps.captureRadius() : 0.85) + _c.deps.getPracticeBoundaryMarginM() + 0.25);
    if (ex.requiresWalking && availSpaceM < minWalkingSpaceM) {
      _c.deps.speakSystem(_c.deps.Llearn().spaceTooSmall, true);
      _startPracticeSession(_c, 'turn_to_sound', _c.deps.practiceState.difficulty);
      return false;
    }
    // Preserve cumulative physical displacement throughout the entire Learn to Play session (even across Skills/Hub menus).
    const keepDisplacement = Boolean(_c.deps.practiceState.open);
    const prevPx = keepDisplacement && Number.isFinite(_c.deps.practiceState.physicalPos.x) ? _c.deps.practiceState.physicalPos.x : 0;
    const prevPy = keepDisplacement && Number.isFinite(_c.deps.practiceState.physicalPos.y) ? _c.deps.practiceState.physicalPos.y : 0;
    const prevHeading = keepDisplacement && Number.isFinite(_c.deps.practiceState.practicePlayer.heading)
      ? _c.deps.practiceState.practicePlayer.heading
      : _c.deps.state.player.heading;

    _c.deps.practiceState.sessionId++;
    const mySess = _c.deps.practiceState.sessionId;
    if (typeof _c.deps.indoorPdr !== 'undefined' && _c.deps.indoorPdr && typeof _c.deps.indoorPdr.clearPendingMotion === 'function') {
      _c.deps.indoorPdr.clearPendingMotion();
      _c.deps.indoorPdr.headingDeg = prevHeading;
      if (typeof _c.deps.indoorPdr.syncHeadingReference === 'function') _c.deps.indoorPdr.syncHeadingReference();
    }
    _c.deps.practiceState.active = true;
    _c.deps.practiceState.paused = false;
    _c.deps.practiceState.pausedFromHidden = false;
    _c.deps.practiceState.permissionGrantedWhileHidden = false;
    _c.deps.practiceState.readiness.active = false;
    _c.deps.practiceState.readiness.step = 'idle';
    _c.deps.practiceState.skipReadinessForSession = Boolean(opts && opts.skipReadiness);
    if (opts && opts.creatureId && _c.deps.CREATURES.some((c) => c.id === opts.creatureId)) {
      _c.deps.practiceState.selectedCreatureId = opts.creatureId;
    } else if (!opts || !opts.preserveCreature) {
      _c.deps.practiceState.selectedCreatureId = null;
    }
    _c.deps.practiceState.exerciseId = ex.id;
    _c.deps.practiceState.phase = 'active';
    _c.deps.practiceState.attempts = 0;
    _c.deps.practiceState.completedAttempts = 0;
    _c.deps.practiceState.hintsUsed = 0;
    _c.deps.practiceState.alignedSinceMs = 0;
    _c.deps.practiceState.accumTurnDeg = 0;
    _c.deps.practiceState.lastHeadingDeg = prevHeading;
    _c.deps.practiceState.stepCount = 0;
    _c.deps.practiceState.startingHeadingDeg = prevHeading;
    _c.deps.practiceState.practiceHome = { x: 0, y: 0 };
    _c.deps.practiceState.physicalPos = { x: prevPx, y: prevPy };
    _c.deps.practiceState.practicePlayer = { x: prevPx, y: prevPy, heading: prevHeading };
    _c.deps.practiceState.orientOriginDeg = (_c.deps.state.lastRawCompassDeg !== null && _c.deps.state.lastRawCompassDeg !== undefined)
      ? _c.deps.normalizeDeg(_c.deps.state.lastRawCompassDeg - prevHeading)
      : null;
    _c.deps.practiceState.lastGyroRawCompassDeg = null;
    _c.deps.practiceState.adventureStage = 0;
    _c.deps.practiceState.adventureGreetDistM = 0;
    _c.deps.practiceState.adventureGreetSteps = 0;
    _c.deps.practiceState.boundaryWarned = false;
    _c.deps.practiceState.boundarySuspended = false;
    _c.deps.practiceState.loopCycles = 0;
    _c.deps.practiceState.loopToken = 0;
    _c.deps.practiceState.lastHomePanner = null;
    _c.deps.practiceState.lastSensorPacketAt = 0;
    _c.deps.practiceState.lastValidAccelAt = 0;
    _c.deps.practiceState.lastValidHeadingAt = 0;
    _c.deps.practiceState.sensorWaitStartedAt = 0;
    _c.deps.practiceState.sensorStatus = needsSensors ? 'waiting_data' : 'idle';
    if (_c.deps.$('learningExDoneWrap')) _c.deps.$('learningExDoneWrap').classList.add('hidden');
    if (_c.deps.$('learningExControlsWrap')) _c.deps.$('learningExControlsWrap').classList.remove('hidden');
    _c.deps.syncLearningLabels();
    const info = _c.deps.Llearn().skills[ex.id] || { name: ex.id, desc: '' };
    _c.deps.showLearningView('learningViewExercise', info.name, info.desc, { skipFocus: true });

    const req = _c.deps.getPracticeSensorRequirements(ex.id, _c.deps.practiceState.mvType);
    const needsTurnReadiness = req.needsHeading && !_c.deps.practiceState.readiness.verifiedTurn;
    const needsWalkReadiness = req.needsAccel && !_c.deps.practiceState.readiness.verifiedWalk;
    const shouldRunReadiness = Boolean(!(opts && opts.skipReadiness) && needsSensors && (needsTurnReadiness || needsWalkReadiness));
    const launchReadyOrAttempt = () => {
      if (shouldRunReadiness) {
        _c.deps.startMovementReadinessCheck(ex.id, Boolean(req.needsAccel));
      } else {
        _startPracticeAttempt(_c);
      }
    };

    // Request iOS motion/orientation permissions directly inside the user click gesture for ALL sensor-dependent exercises.
    const needsAsyncPrompt = needsSensors && (
      (_c.deps.DEV_SIM_ENABLED && (_c.deps.getDevSim().permissions.motion !== null || _c.deps.getDevSim().permissions.orientation !== null)) ||
      (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function' && _c.deps.state.permissions.motion !== 'granted') ||
      (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function' && _c.deps.state.permissions.orientation !== 'granted')
    );
    if (needsSensors) {
      const permPromise = _c.deps.requestMotionPermissions();
      if (permPromise && typeof permPromise.then === 'function') {
        if (needsAsyncPrompt) {
          _c.deps.practiceState.sensorStatus = 'pending_permission';
          _c.deps.practiceState.phase = 'awaiting_permission';
          if (_c.deps.$('learningExInstruction')) _c.deps.setTextIfChanged(_c.deps.$('learningExInstruction'), _c.deps.Llearn().practiceSensorsPending);
          _c.deps.scheduleLearningTimer(() => {
            if (_c.deps.practiceState.sessionId === mySess && _c.deps.practiceState.active && _c.deps.practiceState.phase === 'awaiting_permission') {
              _c.deps.practiceState.sensorStatus = 'denied';
              _c.deps.speakSystem(_c.deps.Llearn().motionDeniedPractice, true);
              _startPracticeSession(_c, 'find_direction', _c.deps.practiceState.difficulty);
            }
          }, 15000);
        }
        permPromise.then((perm) => {
          if (_c.deps.practiceState.sessionId !== mySess || !_c.deps.practiceState.active || _c.deps.practiceState.exerciseId !== ex.id) return;
          if (_c.deps.isPracticeSafetyBlocked()) return;
          const bad = !perm || perm.motion === 'denied' || perm.orientation === 'denied' || perm.motion === 'unsupported';
          if (bad) {
            _c.deps.practiceState.sensorStatus = (perm && perm.motion === 'unsupported') ? 'unsupported' : 'denied';
            _c.deps.speakSystem(_c.deps.Llearn().motionDeniedPractice, true);
            _startPracticeSession(_c, 'find_direction', _c.deps.practiceState.difficulty);
            return;
          }
          _c.deps.practiceState.sensorStatus = 'waiting_data';
          if (document.hidden || _c.deps.practiceState.paused) {
            // Never auto-start a hidden or manually paused exercise when a delayed permission resolves;
            // mark paused_after_permission so Resume can cleanly finish startup when the player returns.
            _c.deps.practiceState.permissionGrantedWhileHidden = true;
            _c.deps.practiceState.phase = 'paused_after_permission';
            _c.deps.practiceState.paused = true;
            _c.deps.practiceState.pausedFromHidden = Boolean(document.hidden);
            _c.deps.syncLearningLabels();
            return;
          }
          _c.deps.attachIndoorOrientationListeners();
          if (_c.deps.practiceState.phase === 'awaiting_permission') {
            launchReadyOrAttempt();
          }
        }).catch(() => {
          if (_c.deps.practiceState.sessionId !== mySess || !_c.deps.practiceState.active) return;
          _c.deps.practiceState.sensorStatus = 'denied';
          _c.deps.speakSystem(_c.deps.Llearn().motionDeniedPractice, true);
          _startPracticeSession(_c, 'find_direction', _c.deps.practiceState.difficulty);
        });
      }
    }
    if (_c.deps.practiceState.phase !== 'awaiting_permission') {
      _c.deps.attachIndoorOrientationListeners();
      launchReadyOrAttempt();
    }
    return true;
  }

  function _startPracticeAttempt(_c, opts = {}) {
    _c.deps.stopLearningSound({ clearWatchdog: true });
    const LL = _c.deps.Llearn();
    const cfg = _c.deps.HljodleitRules.getPracticeDifficultyConfig(_c.deps.practiceState.difficulty);
    const exId = _c.deps.practiceState.exerciseId;
    const actionsEl = _c.deps.$('learningExActions');
    if (actionsEl) actionsEl.innerHTML = '';
    if (_c.deps.$('learningExDoneWrap')) _c.deps.$('learningExDoneWrap').classList.add('hidden');
    if (_c.deps.$('learningExControlsWrap')) _c.deps.$('learningExControlsWrap').classList.remove('hidden');

    // Preserve cumulative physical displacement across consecutive attempts unless explicitly confirmed at safe origin
    if (opts.originConfirmed) {
      _c.deps.practiceState.physicalPos = { x: 0, y: 0 };
    }
    const curX = opts.originConfirmed ? 0 : (Number.isFinite(_c.deps.practiceState.physicalPos.x) ? _c.deps.practiceState.physicalPos.x : 0);
    const curY = opts.originConfirmed ? 0 : (Number.isFinite(_c.deps.practiceState.physicalPos.y) ? _c.deps.practiceState.physicalPos.y : 0);
    const refHeading = _c.deps.normalizeDeg(Number.isFinite(_c.deps.practiceState.practicePlayer.heading) ? _c.deps.practiceState.practicePlayer.heading : _c.deps.state.player.heading);

    // Check remaining physical clearance before starting a walking exercise from a displaced position
    const displacedM = Math.hypot(curX, curY);
    if (!opts.originConfirmed && displacedM > 0.4 && (exId === 'walk_to_sound' || exId === 'practice_adventure' || exId === 'find_home')) {
      const remSpace = _c.deps.getRemainingPracticeSpaceM(curX, curY);
      if (remSpace < _c.deps.getPracticeBoundaryMarginM() + 0.9 || _c.deps.isPracticeNearBoundary(curX, curY) || _c.deps.isPracticeOutOfBounds(curX, curY)) {
        _c.deps.practiceState.physicalPos = { x: curX, y: curY };
        _c.deps.practiceState.practicePlayer = { x: curX, y: curY, heading: refHeading };
        _c.deps.showPracticeSafeOriginPrompt();
        return;
      }
    }

    _c.deps.practiceState.phase = 'active';
    _c.deps.practiceState.paused = false;
    _c.deps.practiceState.pausedFromHidden = false;
    _c.deps.practiceState.attempts++;
    _c.deps.practiceState.alignedSinceMs = 0;
    _c.deps.practiceState.accumTurnDeg = 0;
    _c.deps.practiceState.lastHeadingDeg = refHeading;
    _c.deps.practiceState.stepCount = 0;
    _c.deps.practiceState.startingHeadingDeg = refHeading;
    _c.deps.practiceState.practicePlayer = { x: curX, y: curY, heading: refHeading };
    _c.deps.practiceState.boundaryWarned = false;
    _c.deps.practiceState.boundarySuspended = false;
    _c.deps.practiceState.loopCycles = 0;
    _c.deps.practiceState.audioReady = false;
    _c.deps.practiceState.audioReadyAttemptToken = -1;
    _c.deps.practiceState.audioFailed = false;
    _c.deps.practiceState.audioFailureReason = null;
    _c.deps.practiceState.memoryReady = true;
    _c.deps.practiceState.nearFarReady = true;
    _c.deps.practiceState.lastHomePanner = null;
    _c.deps.syncLearningLabels();

    if (exId === 'find_direction') {
      const dirMap = { left: -90, right: 90, ahead: 0, behind: 180, front_left: -45, front_right: 45 };
      const labelMap = { left: LL.dirLeft, right: LL.dirRight, ahead: LL.dirAhead, behind: LL.dirBehind, front_left: LL.dirFrontLeft, front_right: LL.dirFrontRight };
      const pool = cfg.dirPool;
      const chosen = _c.deps.pickPracticeChoice('find_direction', pool);
      _c.deps.practiceState.targetDirKey = chosen;
      _c.deps.practiceState.targetDirectionDeg = _c.deps.normalizeDeg(refHeading + dirMap[chosen]);
      _c.deps.practiceState.currentInstruction = LL.skills.find_direction.desc;
      if (actionsEl) {
        pool.forEach((dk) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'small';
          btn.setAttribute('data-practice-answer', '1');
          btn.disabled = true;
          btn.textContent = labelMap[dk] || dk;
          btn.addEventListener('click', () => _evaluatePracticeAttempt(_c, { selectedDir: dk }));
          actionsEl.appendChild(btn);
        });
      }
      const mySess = _c.deps.practiceState.sessionId;
      const myAttempt = _c.deps.practiceState.attemptToken;
      _c.deps.playCreatureSpatialPreview(_c.deps.getPracticeCreatureId(), {
        distM: 2.2,
        relDeg: dirMap[chosen],
        keepTimers: true,
        requireActive: true,
        silentFallback: true,
        onStarted: () => _c.deps.markPracticeAudioStarted(mySess, myAttempt),
        onError: (r) => _c.deps.enterPracticeAudioRecovery(r, mySess, myAttempt)
      });
    } else if (exId === 'turn_to_sound') {
      const pool = _c.deps.practiceState.difficulty === 'learn' ? [-90, 90] : [-120, -75, 75, 120];
      const offset = _c.deps.pickPracticeChoice('turn_to_sound', pool);
      _c.deps.practiceState.targetDirectionDeg = _c.deps.normalizeDeg(refHeading + offset);
      if (_c.deps.practiceState.selectedCreatureId) {
        const chosenC = _c.deps.CREATURES.find((c) => c.id === _c.deps.practiceState.selectedCreatureId);
        _c.deps.practiceState.currentInstruction = chosenC ? LL.creaturePracticeIntro(chosenC.names[_c.deps.state.lang]) : LL.skills.turn_to_sound.desc;
      } else {
        _c.deps.practiceState.currentInstruction = LL.skills.turn_to_sound.desc;
      }
      _playPracticeLoopSound(_c);
    } else if (exId === 'clock_directions') {
      const clock = _c.deps.pickPracticeChoice('clock_directions', cfg.clockPool);
      _c.deps.practiceState.targetClock = clock;
      const relDeg = clock === 12 ? 0 : (clock * 30 <= 180 ? clock * 30 : clock * 30 - 360);
      _c.deps.practiceState.targetDirectionDeg = _c.deps.normalizeDeg(refHeading + relDeg);
      _c.deps.practiceState.currentInstruction = `${_c.deps.t().oclock(clock)}. ${LL.skills.clock_directions.desc}`;
      if (actionsEl) {
        const btnIntro = document.createElement('button');
        btnIntro.type = 'button';
        btnIntro.id = 'btnExClockIntro';
        btnIntro.className = 'small';
        btnIntro.textContent = LL.clockIntroBtn;
        btnIntro.addEventListener('click', () => _c.deps.speakSystem(LL.clockIntroText, true));
        actionsEl.appendChild(btnIntro);
      }
      _playPracticeLoopSound(_c);
    } else if (exId === 'near_far') {
      const closeFirst = _c.deps.pickPracticeChoice('near_far', [true, false]);
      const pair = _c.deps.practiceState.difficulty === 'challenge' ? [1.8, 4.8] : [1.4, 7.5];
      _c.deps.practiceState.nearFarDists = closeFirst ? [pair[0], pair[1]] : [pair[1], pair[0]];
      _c.deps.practiceState.nearFarReady = false;
      _c.deps.practiceState.currentInstruction = LL.nearPrompt;
      if (actionsEl) {
        [LL.nearFirst, LL.nearSecond].forEach((lbl, idx) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'small';
          btn.textContent = lbl;
          btn.addEventListener('click', () => _evaluatePracticeAttempt(_c, { nearChoiceIdx: idx }));
          actionsEl.appendChild(btn);
        });
        const btnExplain = document.createElement('button');
        btnExplain.type = 'button';
        btnExplain.className = 'small';
        btnExplain.textContent = LL.quizExplain;
        btnExplain.addEventListener('click', () => _c.deps.speakSystem(LL.nearExplain, true));
        actionsEl.appendChild(btnExplain);
      }
      _playNearFarComparison(_c);
    } else if (exId === 'walk_to_sound') {
      const maxSpace = _c.deps.getRemainingPracticeSpaceM(curX, curY);
      const dist = Math.max(1.2, Math.min(2.2, maxSpace * 0.68));
      _c.deps.practiceState.targetDistanceM = dist;
      const angleOff = _c.deps.pickPracticeChoice('walk_to_sound', [0, -30, 30]);
      const targetHeading = _c.deps.normalizeDeg(refHeading + angleOff);
      _c.deps.practiceState.targetDirectionDeg = targetHeading;
      const rad = (targetHeading * Math.PI) / 180;
      _c.deps.practiceState.practiceTargets = [{ id: 'cricket', x: curX + Math.sin(rad) * dist, y: curY + Math.cos(rad) * dist }];
      _c.deps.practiceState.currentInstruction = LL.skills.walk_to_sound.desc;
      if (actionsEl) {
        const btnGreet = document.createElement('button');
        btnGreet.type = 'button';
        btnGreet.className = 'small primary';
        btnGreet.textContent = LL.exConfirm;
        btnGreet.addEventListener('click', () => _evaluatePracticeAttempt(_c, { confirmArrival: true }));
        actionsEl.appendChild(btnGreet);
      }
      _playPracticeLoopSound(_c);
      _c.deps.schedulePracticeSensorWatchdog();
    } else if (exId === 'find_home') {
      _c.deps.practiceState.practiceHome = { x: 0, y: 0 };
      const remOut = _c.deps.getRemainingPracticeSpaceM(curX, curY) - _c.deps.getPracticeBoundaryMarginM() - 0.25;
      _c.deps.practiceState.findHomeOutDistM = Math.max(1.0, Math.min(1.25, remOut > 1.0 ? remOut : 1.0));
      const alreadyOut = Math.hypot(curX, curY) >= _c.deps.practiceState.findHomeOutDistM;
      _c.deps.practiceState.phase = alreadyOut ? 'return_home' : 'walk_out';
      _c.deps.practiceState.currentInstruction = alreadyOut ? LL.findHomeStage3Return : LL.findHomeStage1;
      if (actionsEl) {
        const btnConfirm = document.createElement('button');
        btnConfirm.type = 'button';
        btnConfirm.className = 'small primary';
        btnConfirm.textContent = LL.exConfirm;
        btnConfirm.addEventListener('click', () => _evaluatePracticeAttempt(_c, { confirmHome: true }));
        actionsEl.appendChild(btnConfirm);
      }
      _playPracticeLoopSound(_c);
      _c.deps.schedulePracticeSensorWatchdog();
    } else if (exId === 'spatial_memory') {
      const pool = _c.deps.practiceState.difficulty === 'learn' ? [-75, 75] : [-110, -65, 65, 110];
      const offset = _c.deps.pickPracticeChoice('spatial_memory', pool);
      _c.deps.practiceState.targetDirectionDeg = _c.deps.normalizeDeg(refHeading + offset);
      _c.deps.practiceState.phase = 'memorize';
      _c.deps.practiceState.memoryReady = false;
      _c.deps.practiceState.currentInstruction = LL.skills.spatial_memory.desc;
      if (actionsEl) {
        const btnConfirm = document.createElement('button');
        btnConfirm.type = 'button';
        btnConfirm.className = 'small primary';
        btnConfirm.textContent = LL.exConfirm;
        btnConfirm.addEventListener('click', () => _evaluatePracticeAttempt(_c, { confirmMemory: true }));
        actionsEl.appendChild(btnConfirm);
      }
      _playSpatialMemoryCue(_c, offset, cfg.memoryDelayMs || 1200);
    } else if (exId === 'selective_listening') {
      const targetOff = _c.deps.pickPracticeChoice('selective_listening', [-75, 75, -110, 110]);
      _c.deps.practiceState.targetDirectionDeg = _c.deps.normalizeDeg(refHeading + targetOff);
      const nDistractors = Math.max(1, cfg.distractors || 1);
      _c.deps.practiceState.distractorOffsets = nDistractors >= 2 ? [150, -135] : [180];
      _c.deps.practiceState.practiceTargets = [
        { id: 'cricket', relDeg: targetOff, isTarget: true },
        { id: 'frog', relDeg: -targetOff, isTarget: false }
      ];
      _c.deps.practiceState.currentInstruction = LL.skills.selective_listening.desc;
      if (actionsEl) {
        const btnSolo = document.createElement('button');
        btnSolo.type = 'button';
        btnSolo.className = 'small';
        btnSolo.textContent = LL.exHearTargetOnly;
        btnSolo.addEventListener('click', () => {
          if (!_c.deps.practiceState.active || _c.deps.practiceState.paused || _c.deps.practiceState.boundarySuspended || _c.deps.practiceState.phase === 'done') return;
          // Suspend mixed loop, cancel pending distractors, play complete target, then resume mixed loop after 400ms gap
          _c.deps.practiceState.loopToken++;
          const myToken = _c.deps.practiceState.loopToken;
          _c.deps.stopLearningSound();
          const obj = _c.deps.getCurrentPracticeObjective();
          const resumeMixed = () => {
            _c.deps.scheduleLearningTimer(() => {
              if (!_c.deps.practiceState.active || _c.deps.practiceState.paused || _c.deps.practiceState.boundarySuspended || _c.deps.practiceState.phase === 'done') return;
              if (_c.deps.practiceState.loopToken !== myToken) return;
              _playPracticeLoopSound(_c);
            }, 400);
          };
          const mySess = _c.deps.practiceState.sessionId;
          const myAttempt = _c.deps.practiceState.attemptToken;
          _c.deps.playCreatureSpatialPreview('cricket', {
            distM: 2.2,
            relDeg: obj.relDeg,
            keepTimers: true,
            requireActive: true,
            silentFallback: true,
            onStarted: () => _c.deps.markPracticeAudioStarted(mySess, myAttempt),
            onEnded: resumeMixed,
            onError: (r) => _c.deps.enterPracticeAudioRecovery(r, mySess, myAttempt)
          });
        });
        actionsEl.appendChild(btnSolo);
      }
      _playPracticeLoopSound(_c);
    } else if (exId === 'movement_practice') {
      const remStepsSpace = _c.deps.getRemainingPracticeSpaceM(curX, curY);
      const canWalkSteps = remStepsSpace >= (3 * (_c.deps.state.strideM || 0.52) + _c.deps.getPracticeBoundaryMarginM());
      const modes = [
        { id: 'steps', label: LL.mvStepsLabel, targetSteps: 3, targetDeg: 0, requiresWalking: true },
        { id: 'turn_left', label: LL.mvTurnLeftLabel, targetSteps: 0, targetDeg: -90, requiresWalking: false },
        { id: 'turn_right', label: LL.mvTurnRightLabel, targetSteps: 0, targetDeg: 90, requiresWalking: false },
        { id: 'turn_180', label: LL.mvTurn180Label, targetSteps: 0, targetDeg: 180, requiresWalking: false }
      ];
      const autoPool = canWalkSteps ? ['turn_left', 'turn_right', 'turn_180', 'steps'] : ['turn_left', 'turn_right', 'turn_180'];
      const picked = _c.deps.pickPracticeChoice('movement_practice', autoPool);
      const modeObj = modes.find((m) => m.id === picked) || modes[1];
      const applyMvMode = (m, announceChange) => {
        if (_c.deps.practiceState.boundarySuspended || _c.deps.practiceState.phase === 'boundary_recovery') {
          _c.deps.speakSystem(LL.practiceBoundaryPausedSafety, true);
          return false;
        }
        const remNow = _c.deps.getRemainingPracticeSpaceM(_c.deps.practiceState.practicePlayer.x, _c.deps.practiceState.practicePlayer.y);
        if (m.requiresWalking && remNow < (m.targetSteps * (_c.deps.state.strideM || 0.52) + _c.deps.getPracticeBoundaryMarginM())) {
          if (Math.hypot(_c.deps.practiceState.practicePlayer.x, _c.deps.practiceState.practicePlayer.y) > 0.4) {
            _c.deps.showPracticeSafeOriginPrompt();
          } else {
            _c.deps.speakSystem(LL.spaceTooSmall, true);
          }
          return false;
        }
        if (typeof _c.deps.indoorPdr !== 'undefined' && _c.deps.indoorPdr && typeof _c.deps.indoorPdr.clearPendingMotion === 'function') {
          _c.deps.indoorPdr.clearPendingMotion();
        }
        // Preserve cumulative physical (x, y) while resetting challenge counters!
        _c.deps.practiceState.mvType = m.id;
        _c.deps.practiceState.mvLabel = m.label;
        _c.deps.practiceState.mvTargetDeg = m.targetDeg;
        _c.deps.practiceState.mvTargetSteps = m.targetSteps || 3;
        _c.deps.practiceState.accumTurnDeg = 0;
        _c.deps.practiceState.stepCount = 0;
        _c.deps.practiceState.paused = false;
        _c.deps.practiceState.lastHeadingDeg = _c.deps.practiceState.practicePlayer.heading;
        if (announceChange && m.requiresWalking && !_c.deps.practiceState.readiness.verifiedWalk) {
          return _c.deps.startMovementReadinessCheck('movement_practice', true);
        }
        if (announceChange && !m.requiresWalking && !_c.deps.practiceState.readiness.verifiedTurn) {
          return _c.deps.startMovementReadinessCheck('movement_practice', false);
        }
        _c.deps.practiceState.phase = 'active';
        _c.deps.practiceState.currentInstruction = `${m.label}. ${LL.skills.movement_practice.desc}`;
        if (_c.deps.$('learningExInstruction')) _c.deps.setTextIfChanged(_c.deps.$('learningExInstruction'), _c.deps.practiceState.currentInstruction);
        _c.deps.schedulePracticeSensorWatchdog();
        if (announceChange) _c.deps.speakSystem(_c.deps.practiceState.currentInstruction, true);
        return true;
      };
      applyMvMode(modeObj, false);
      if (actionsEl) {
        modes.forEach((m) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'small';
          btn.textContent = m.label;
          btn.addEventListener('click', () => applyMvMode(m, true));
          actionsEl.appendChild(btn);
        });
      }
    } else if (exId === 'practice_adventure') {
      const maxSpace = _c.deps.getRemainingPracticeSpaceM(curX, curY);
      const dist = Math.max(0.5, Math.min(2.1, maxSpace - _c.deps.getPracticeBoundaryMarginM() - 0.15));
      _c.deps.practiceState.adventureStage = 0;
      _c.deps.practiceState.adventureGreetDistM = 0;
      _c.deps.practiceState.adventureGreetSteps = 0;
      _c.deps.practiceState.practiceHome = { x: 0, y: 0 };
      const angleOff = _c.deps.pickPracticeChoice('practice_adventure', [0, -25, 25]);
      const targetHeading = _c.deps.normalizeDeg(refHeading + angleOff);
      const rad = (targetHeading * Math.PI) / 180;
      _c.deps.practiceState.targetDirectionDeg = targetHeading;
      _c.deps.practiceState.practiceTargets = [{ id: 'cricket', x: curX + Math.sin(rad) * dist, y: curY + Math.cos(rad) * dist }];
      _c.deps.practiceState.currentInstruction = LL.skills.practice_adventure.desc;
      if (actionsEl) {
        const btnGreet = document.createElement('button');
        btnGreet.type = 'button';
        btnGreet.className = 'small primary';
        btnGreet.textContent = LL.exConfirm;
        btnGreet.addEventListener('click', () => _evaluatePracticeAttempt(_c, { confirmAdventure: true }));
        actionsEl.appendChild(btnGreet);
      }
      _playPracticeLoopSound(_c);
      _c.deps.schedulePracticeSensorWatchdog();
    }

    // Start exercise-specific sensor monitoring for all sensor-dependent exercises (turning AND walking).
    const exReq = _c.deps.getPracticeSensorRequirements(exId, _c.deps.practiceState.mvType);
    if (exReq.needsHeading || exReq.needsAccel) {
      _c.deps.schedulePracticeSensorWatchdog();
    } else {
      _c.deps.clearPracticeSensorWatchdog();
    }

    if (_c.deps.$('learningExInstruction')) {
      _c.deps.setTextIfChanged(_c.deps.$('learningExInstruction'), _c.deps.practiceState.currentInstruction);
      _c.deps.focusSafely(_c.deps.$('learningExInstruction'));
    }
    _c.deps.speakSystem(_c.deps.practiceState.currentInstruction, true);
  }

  function _playSpatialMemoryCue(_c, relDeg, delayMs = 1200) {
    _c.deps.stopLearningSound();
    _c.deps.practiceState.phase = 'memorize';
    _c.deps.practiceState.memoryReady = false;
    const mySess = _c.deps.practiceState.sessionId;
    const myAttempt = _c.deps.practiceState.attemptToken;
    const startSilentDelay = () => {
      if (_c.deps.practiceState.sessionId !== mySess || _c.deps.practiceState.attemptToken !== myAttempt) return;
      if (!_c.deps.practiceState.active || _c.deps.practiceState.paused || _c.deps.practiceState.exerciseId !== 'spatial_memory') return;
      _c.deps.scheduleLearningTimer(() => {
        if (_c.deps.practiceState.sessionId !== mySess || _c.deps.practiceState.attemptToken !== myAttempt) return;
        if (!_c.deps.practiceState.active || _c.deps.practiceState.paused || _c.deps.practiceState.exerciseId !== 'spatial_memory') return;
        _c.deps.practiceState.phase = 'recall';
        _c.deps.practiceState.memoryReady = true;
        _c.deps.speakSystem(_c.deps.Llearn().memRecallReady, true);
      }, Math.max(400, delayMs));
    };
    _c.deps.playCreatureSpatialPreview('cricket', {
      distM: 2.2,
      relDeg,
      keepTimers: true,
      requireActive: true,
      silentFallback: true,
      onStarted: () => _c.deps.markPracticeAudioStarted(mySess, myAttempt),
      onEnded: startSilentDelay,
      onError: (r) => {
        // Missing/failed audio must never silently auto-complete or enter recall without a playable cue
        _c.deps.practiceState.memoryReady = false;
        _c.deps.enterPracticeAudioRecovery(r, mySess, myAttempt);
      }
    });
  }

  function _playNearFarComparison(_c) {
    // Cancel any previous comparison timer so repeated Replay never accumulates delayed second sounds
    _c.deps.stopLearningSound();
    _c.deps.practiceState.nearFarReady = false;
    const mySess = _c.deps.practiceState.sessionId;
    const myAttempt = _c.deps.practiceState.attemptToken;
    const [d1, d2] = _c.deps.practiceState.nearFarDists;
    const handleNearFarAudioError = (r) => {
      if (_c.deps.practiceState.sessionId !== mySess || _c.deps.practiceState.attemptToken !== myAttempt) return;
      // Never allow awarding completion after missing or failed comparison audio; offer Retry Sound.
      _c.deps.practiceState.nearFarReady = false;
      _c.deps.enterPracticeAudioRecovery(r, mySess, myAttempt);
    };
    const playSecond = () => {
      if (_c.deps.practiceState.sessionId !== mySess || _c.deps.practiceState.attemptToken !== myAttempt) return;
      if (!_c.deps.practiceState.active || _c.deps.practiceState.paused || _c.deps.practiceState.exerciseId !== 'near_far') return;
      _c.deps.scheduleLearningTimer(() => {
        if (_c.deps.practiceState.sessionId !== mySess || _c.deps.practiceState.attemptToken !== myAttempt) return;
        if (!_c.deps.practiceState.active || _c.deps.practiceState.paused || _c.deps.practiceState.exerciseId !== 'near_far') return;
        _c.deps.playCreatureSpatialPreview('cricket', {
          distM: d2,
          relDeg: 0,
          keepTimers: true,
          requireActive: true,
          silentFallback: true,
          onStarted: () => _c.deps.markPracticeAudioStarted(mySess, myAttempt),
          onEnded: () => {
            if (_c.deps.practiceState.sessionId === mySess && _c.deps.practiceState.attemptToken === myAttempt && _c.deps.practiceState.active && !_c.deps.practiceState.paused) {
              _c.deps.practiceState.nearFarReady = true;
            }
          },
          onError: handleNearFarAudioError
        });
      }, 350);
    };
    _c.deps.playCreatureSpatialPreview('cricket', {
      distM: d1,
      relDeg: 0,
      keepTimers: true,
      requireActive: true,
      silentFallback: true,
      onEnded: playSecond,
      onError: handleNearFarAudioError
    });
  }

  function _playPracticeLoopSound(_c) {
    if (!_c.deps.practiceState.active || _c.deps.practiceState.paused || _c.deps.practiceState.phase === 'done' || _c.deps.isPracticeSafetyBlocked() || _c.deps.practiceState.phase === 'readiness') return;
    _c.deps.practiceState.loopCycles = (_c.deps.practiceState.loopCycles || 0) + 1;
    const myToken = _c.deps.practiceState.loopToken;
    const mySess = _c.deps.practiceState.sessionId;
    const myAttempt = _c.deps.practiceState.attemptToken;
    const exId = _c.deps.practiceState.exerciseId;
    const obj = _c.deps.getCurrentPracticeObjective();
    if (exId === 'turn_to_sound' || exId === 'clock_directions') {
      _c.deps.playCreatureSpatialPreview(_c.deps.getPracticeCreatureId(), {
        distM: 2.2,
        relDeg: obj.relDeg,
        silentFallback: true,
        keepTimers: true,
        requireActive: true,
        trackSpec: { mode: 'direction', targetDirDeg: _c.deps.practiceState.targetDirectionDeg, distM: 2.2 },
        onStarted: () => _c.deps.markPracticeAudioStarted(mySess, myAttempt),
        onError: (r) => _c.deps.enterPracticeAudioRecovery(r, mySess, myAttempt)
      });
      _c.deps.scheduleLearningTimer(() => { if (_c.deps.practiceState.loopToken === myToken && !_c.deps.practiceState.audioFailed) _playPracticeLoopSound(_c); }, 1800);
    } else if (exId === 'selective_listening') {
      const targetCreature = _c.deps.getPracticeCreatureId();
      _c.deps.playCreatureSpatialPreview(targetCreature, {
        distM: 2.2,
        relDeg: obj.relDeg,
        silentFallback: true,
        keepTimers: true,
        preserveOtherSources: true,
        requireActive: true,
        trackSpec: { mode: 'direction', targetDirDeg: _c.deps.practiceState.targetDirectionDeg, distM: 2.2 },
        onStarted: () => _c.deps.markPracticeAudioStarted(mySess, myAttempt),
        onError: (r) => _c.deps.enterPracticeAudioRecovery(r, mySess, myAttempt)
      });
      const distOffs = _c.deps.practiceState.distractorOffsets && _c.deps.practiceState.distractorOffsets.length ? _c.deps.practiceState.distractorOffsets : [180];
      const preferredDistractors = ['frog', 'owl', 'cricket'].filter((cid) => cid !== targetCreature && _c.deps.CREATURES.some((c) => c.id === cid));
      const fallbackDistractors = _c.deps.CREATURES.map((c) => c.id).filter((cid) => cid !== targetCreature && !preferredDistractors.includes(cid));
      const distCreatures = preferredDistractors.length ? preferredDistractors : (fallbackDistractors.length ? fallbackDistractors : [targetCreature]);
      distOffs.forEach((off, di) => {
        _c.deps.scheduleLearningTimer(() => {
          if (!_c.deps.practiceState.active || _c.deps.practiceState.paused || _c.deps.practiceState.phase === 'done' || _c.deps.isPracticeSafetyBlocked()) return;
          if (_c.deps.practiceState.loopToken !== myToken) return;
          // Recalculate distractor angle dynamically at playback time using current player heading.
          const liveRelTarget = _c.deps.getCurrentPracticeObjective().relDeg;
          const distRel = ((liveRelTarget + off + 540) % 360) - 180;
          _c.deps.playCreatureSpatialPreview(distCreatures[di % distCreatures.length], {
            distM: 2.5,
            relDeg: distRel,
            silentFallback: true,
            keepTimers: true,
            preserveOtherSources: true,
            requireActive: true,
            trackSpec: { mode: 'distractor', targetDirDeg: _c.deps.practiceState.targetDirectionDeg, offsetDeg: off, distM: 2.5 }
          });
        }, 450 + di * 450);
      });
      _c.deps.scheduleLearningTimer(() => { if (_c.deps.practiceState.loopToken === myToken) _playPracticeLoopSound(_c); }, 2100);
    } else if (exId === 'find_home') {
      if (_c.deps.practiceState.phase === 'return_home') {
        _c.deps.playPracticeHomeSpatialBeacon(false);
      } else if (_c.deps.getAudioCtx() && _c.deps.getSfxBus()) {
        const panner = new _c.deps.HeadShadowPanner(_c.deps.getAudioCtx(), _c.deps.getSfxBus(), _c.deps.getReverbBus());
        panner._practiceTrack = { mode: 'home', isPortal: false };
        panner.update(Math.max(0.5, obj.distM), obj.relDeg, 8, _c.deps.getChkHeadShadow() ? _c.deps.getChkHeadShadow().checked : true, true);
        _c.deps.practiceState.activePanners.push(panner);
        _c.deps.schedulePannerCleanup(panner, 1700);
        _c.deps.practiceState.lastHomePanner = { isPortal: false, distM: Math.round(obj.distM * 100) / 100, relDeg: Math.round(obj.relDeg * 10) / 10, leftGain: panner.leftGain.gain.value, rightGain: panner.rightGain.gain.value };
        _c.deps.learningSounds.playHomeBrookPulse(panner.input);
      }
      _c.deps.scheduleLearningTimer(() => { if (_c.deps.practiceState.loopToken === myToken) _playPracticeLoopSound(_c); }, 1800);
    } else if (exId === 'walk_to_sound' || exId === 'practice_adventure') {
      if (exId === 'practice_adventure' && _c.deps.practiceState.adventureStage >= 2) {
        _c.deps.playPracticeHomeSpatialBeacon(true);
      } else if (obj.position) {
        _c.deps.playCreatureSpatialPreview(obj.creatureId || 'cricket', {
          distM: Math.max(0.5, obj.distM),
          relDeg: obj.relDeg,
          silentFallback: true,
          keepTimers: true,
          requireActive: true,
          trackSpec: { mode: 'target', targetPos: obj.position, distM: Math.max(0.5, obj.distM) },
          onStarted: () => _c.deps.markPracticeAudioStarted(mySess, myAttempt),
          onError: (r) => _c.deps.enterPracticeAudioRecovery(r, mySess, myAttempt)
        });
      }
      _c.deps.scheduleLearningTimer(() => { if (_c.deps.practiceState.loopToken === myToken && !_c.deps.practiceState.audioFailed) _playPracticeLoopSound(_c); }, 1700);
    }
  }

  function _evaluatePracticeAlignmentHold(_c, now) {
    const exId = _c.deps.practiceState.exerciseId;
    if (exId !== 'turn_to_sound' && exId !== 'clock_directions' && exId !== 'selective_listening') return false;
    if (!_c.deps.practiceState.active || _c.deps.practiceState.paused || _c.deps.isPracticeSafetyBlocked() || !_c.deps.isPracticeAudioReady() || _c.deps.practiceState.phase === 'done' || _c.deps.practiceState.phase === 'readiness' || document.hidden) {
      _c.deps.practiceState.alignedSinceMs = 0;
      _c.deps.clearPracticeHoldTimer();
      return false;
    }
    const cfg = _c.deps.HljodleitRules.getPracticeDifficultyConfig(_c.deps.practiceState.difficulty);
    const err = _c.deps.HljodleitRules.evaluateAngularErrorDeg(_c.deps.practiceState.practicePlayer.heading, _c.deps.practiceState.targetDirectionDeg);
    if (err.absDeg <= cfg.turnTolDeg) {
      if (!_c.deps.practiceState.alignedSinceMs) {
        _c.deps.practiceState.alignedSinceMs = now;
        _c.deps.learningSounds.playAlignmentChime();
        _c.deps.clearPracticeHoldTimer();
        const mySess = _c.deps.practiceState.sessionId;
        const myAttempt = _c.deps.practiceState.attemptToken;
        _c.deps.practiceState.holdTimerId = _c.deps.schedTimeout(() => {
          _c.deps.practiceState.holdTimerId = null;
          if (_c.deps.practiceState.sessionId !== mySess || _c.deps.practiceState.attemptToken !== myAttempt) return;
          if (!_c.deps.practiceState.active || _c.deps.practiceState.paused || _c.deps.practiceState.boundarySuspended || _c.deps.practiceState.phase === 'done' || document.hidden) return;
          const nowCheck = _c.deps.nowPerf();
          // Require a functioning recent heading stream (stationary valid gyro or orientation updates within 2.5s)
          const lastHeadAt = _c.deps.practiceState.lastValidHeadingAt || _c.deps.practiceState.lastSensorPacketAt;
          if (lastHeadAt <= 0 || nowCheck - lastHeadAt > 2500) return;
          const curErr = _c.deps.HljodleitRules.evaluateAngularErrorDeg(_c.deps.practiceState.practicePlayer.heading, _c.deps.practiceState.targetDirectionDeg);
          if (curErr.absDeg <= cfg.turnTolDeg && _c.deps.practiceState.alignedSinceMs > 0 && nowCheck - _c.deps.practiceState.alignedSinceMs >= cfg.holdMs) {
            _completePracticeSession(_c, { angleErrDeg: Math.round(curErr.absDeg) });
          }
        }, cfg.holdMs + 20);
      } else if (now - _c.deps.practiceState.alignedSinceMs >= cfg.holdMs) {
        const lastHeadAt = _c.deps.practiceState.lastValidHeadingAt || _c.deps.practiceState.lastSensorPacketAt;
        if (lastHeadAt > 0 && now - lastHeadAt <= 2500) {
          _c.deps.clearPracticeHoldTimer();
          _completePracticeSession(_c, { angleErrDeg: Math.round(err.absDeg) });
          return true;
        }
      }
    } else {
      _c.deps.practiceState.alignedSinceMs = 0;
      _c.deps.clearPracticeHoldTimer();
    }
    return false;
  }

  function _checkPracticeBoundaryAfterStep(_c) {
    const LL = _c.deps.Llearn();
    const homeDir = _c.deps.getDirectionToPracticeHome();
    if (_c.deps.isPracticeOutOfBounds(_c.deps.practiceState.practicePlayer.x, _c.deps.practiceState.practicePlayer.y)) {
      _c.deps.learningSounds.playBoundaryRustle();
      _c.deps.practiceState.boundaryWarned = true;
      _c.deps.practiceState.boundarySuspended = true;
      _c.deps.practiceState.paused = true;
      _c.deps.practiceState.phase = 'boundary_recovery';
      _c.deps.practiceState.readiness.active = false;
      _c.deps.practiceState.alignedSinceMs = 0;
      _c.deps.stopLearningSound({ clearWatchdog: true });
      _c.deps.syncLearningLabels();
      const boundaryMsg = LL.practiceBoundaryReached(homeDir.phrase);
      if (_c.deps.$('learningExInstruction')) _c.deps.setTextIfChanged(_c.deps.$('learningExInstruction'), boundaryMsg);
      const actionsEl = _c.deps.$('learningExActions');
      if (actionsEl) {
        actionsEl.innerHTML = '';
        const btnSafeRestart = document.createElement('button');
        btnSafeRestart.type = 'button';
        btnSafeRestart.id = 'btnExBoundarySafeRestart';
        btnSafeRestart.className = 'small primary';
        btnSafeRestart.textContent = LL.practiceSafeRestartBtn;
        btnSafeRestart.addEventListener('click', () => {
          _c.deps.practiceState.practiceHome = { x: 0, y: 0 };
          _c.deps.practiceState.physicalPos = { x: 0, y: 0 };
          _c.deps.practiceState.practicePlayer.x = 0;
          _c.deps.practiceState.practicePlayer.y = 0;
          _c.deps.practiceState.boundarySuspended = false;
          _c.deps.practiceState.boundaryWarned = false;
          const req = _c.deps.getPracticeSensorRequirements(_c.deps.practiceState.exerciseId, _c.deps.practiceState.mvType);
          if ((req.needsHeading && !_c.deps.practiceState.readiness.verifiedTurn) || (req.needsAccel && !_c.deps.practiceState.readiness.verifiedWalk)) {
            _c.deps.startMovementReadinessCheck(_c.deps.practiceState.exerciseId, Boolean(req.needsAccel));
          } else {
            _startPracticeAttempt(_c, { originConfirmed: true });
          }
        });
        actionsEl.appendChild(btnSafeRestart);
        _c.deps.focusSafely(btnSafeRestart);
      }
      _c.deps.speakSystem(boundaryMsg, true);
      return true;
    }
    if (_c.deps.isPracticeNearBoundary(_c.deps.practiceState.practicePlayer.x, _c.deps.practiceState.practicePlayer.y) && !_c.deps.practiceState.boundaryWarned) {
      _c.deps.learningSounds.playBoundaryRustle();
      _c.deps.practiceState.boundaryWarned = true;
      _c.deps.speakSystem(LL.practiceBoundaryNear(homeDir.phrase), true);
    }
    return false;
  }

  function _updatePracticeSession(_c, { headingDeg = null, stepCount = 0, strideM = 0.52, distanceM = null, stepHeadingDeg = null, jump = false, sensorLive = false } = {}) {
    if (!_c.deps.practiceState.active || _c.deps.practiceState.paused || _c.deps.isPracticeSafetyBlocked() || _c.deps.practiceState.phase === 'done' || _c.deps.practiceState.phase === 'awaiting_permission' || _c.deps.practiceState.phase === 'paused_after_permission' || _c.deps.practiceState.phase === 'sensor_interrupted') return;
    const now = _c.deps.nowPerf();
    const cfg = _c.deps.HljodleitRules.getPracticeDifficultyConfig(_c.deps.practiceState.difficulty);
    const exId = _c.deps.practiceState.exerciseId;

    if (typeof headingDeg === 'number' && Number.isFinite(headingDeg)) {
      const prevH = _c.deps.practiceState.lastHeadingDeg !== null ? _c.deps.practiceState.lastHeadingDeg : headingDeg;
      const delta = ((headingDeg - prevH + 540) % 360) - 180;
      _c.deps.practiceState.lastHeadingDeg = headingDeg;
      _c.deps.practiceState.practicePlayer.heading = headingDeg;
      _c.deps.updateActivePracticePanners();
      if (Math.abs(delta) <= 120) {
        _c.deps.practiceState.accumTurnDeg += delta;
      }

      // Handle interactive movement readiness check steps
      if (_c.deps.practiceState.phase === 'readiness' && _c.deps.practiceState.readiness.active) {
        const rd = _c.deps.practiceState.readiness;
        const LL = _c.deps.Llearn();
        if (Math.abs(delta) <= 120) {
          rd.accumTurnDeg += delta;
          if (Math.abs(delta) >= 5 && (rd.step === 'turn_right' || rd.step === 'turn_back')) {
            rd.lastProgressAt = now;
          }
        }
        if (rd.step === 'turn_right' && rd.accumTurnDeg >= 35) {
          rd.step = 'turn_back';
          _c.deps.learningSounds.playAlignmentChime();
          const msg = `${LL.readinessTurnGood} ${LL.readinessTurnBack}`;
          _c.deps.practiceState.currentInstruction = msg;
          if (_c.deps.$('learningExInstruction')) _c.deps.setTextIfChanged(_c.deps.$('learningExInstruction'), msg);
          _c.deps.speakSystem(msg, true);
          _c.deps.scheduleReadinessProgressTimer();
          return;
        }
        if (rd.step === 'turn_back') {
          const backErr = _c.deps.HljodleitRules.evaluateAngularErrorDeg(headingDeg, rd.startHeadingDeg).absDeg;
          if (backErr <= 25) {
            rd.verifiedTurn = true;
            _c.deps.learningSounds.playAlignmentChime();
            if (!rd.needsWalk) {
              rd.active = false;
              _c.deps.clearReadinessProgressTimer();
              _c.deps.speakSystem(LL.readinessTurnReady, true);
              _startPracticeAttempt(_c);
              return;
            }
            rd.step = 'walk_steps';
            _c.deps.practiceState.currentInstruction = LL.readinessWalkSteps;
            if (_c.deps.$('learningExInstruction')) _c.deps.setTextIfChanged(_c.deps.$('learningExInstruction'), LL.readinessWalkSteps);
            _c.deps.speakSystem(LL.readinessWalkSteps, true);
            _c.deps.scheduleReadinessProgressTimer();
            return;
          }
        }
        return;
      }

      if (exId === 'movement_practice' && _c.deps.practiceState.mvTargetDeg !== 0) {
        const ev = _c.deps.HljodleitRules.evaluatePracticeTurn(_c.deps.practiceState.accumTurnDeg, _c.deps.practiceState.mvTargetDeg, cfg.turnTolDeg);
        if (ev.matched) {
          _c.deps.learningSounds.playMovementStepNote(2);
          _completePracticeSession(_c, { angleErrDeg: ev.errorDeg });
          return;
        }
      }
    }

    // Evaluate alignment hold independently of heading changes (so stationary valid packets complete the hold cleanly!)
    if (sensorLive || (typeof headingDeg === 'number' && Number.isFinite(headingDeg))) {
      if (_evaluatePracticeAlignmentHold(_c, now)) return;
    }

    if (stepCount > 0) {
      _c.deps.practiceState.stepCount += stepCount;
      const useHeading = (typeof stepHeadingDeg === 'number' && Number.isFinite(stepHeadingDeg))
        ? stepHeadingDeg
        : _c.deps.practiceState.practicePlayer.heading;
      const rad = (useHeading * Math.PI) / 180;
      // Engine strideM/distanceM already represents TOTAL distance for this committed event (never multiply by stepCount).
      const distMoved = (typeof distanceM === 'number' && Number.isFinite(distanceM) && distanceM > 0) ? distanceM : strideM;
      _c.deps.practiceState.practicePlayer.x += Math.sin(rad) * distMoved;
      _c.deps.practiceState.practicePlayer.y += Math.cos(rad) * distMoved;
      _c.deps.practiceState.physicalPos.x = _c.deps.practiceState.practicePlayer.x;
      _c.deps.practiceState.physicalPos.y = _c.deps.practiceState.practicePlayer.y;
      _c.deps.updateActivePracticePanners();

      // SAF-003 & SKL-005: Always enforce physical boundary safety on EVERY step, including during readiness walking!
      if (_checkPracticeBoundaryAfterStep(_c)) {
        return;
      }

      if (_c.deps.practiceState.phase === 'readiness' && _c.deps.practiceState.readiness.active && _c.deps.practiceState.readiness.step === 'walk_steps') {
        const rd = _c.deps.practiceState.readiness;
        const LL = _c.deps.Llearn();
        rd.steps += stepCount;
        rd.lastProgressAt = now;
        _c.deps.learningSounds.playMovementStepNote(Math.min(2, rd.steps));
        if (rd.steps >= 2) {
          rd.verifiedWalk = true;
          rd.active = false;
          _c.deps.clearReadinessProgressTimer();
          _c.deps.speakSystem(LL.readinessStepsGood, true);
          _startPracticeAttempt(_c);
        }
        return;
      }

      if (exId === 'movement_practice' && _c.deps.practiceState.mvType === 'steps') {
        _c.deps.learningSounds.playMovementStepNote(Math.min(5, _c.deps.practiceState.stepCount));
        if (_c.deps.practiceState.stepCount >= _c.deps.practiceState.mvTargetSteps) {
          _completePracticeSession(_c, { steps: _c.deps.practiceState.stepCount });
          return;
        }
      } else if (exId === 'walk_to_sound') {
        if (!_c.deps.isPracticeAudioReady()) return;
        const obj = _c.deps.getCurrentPracticeObjective();
        if (obj.canComplete) {
          _c.deps.learningSounds.playNearExcitementChirp();
          _completePracticeSession(_c, { steps: _c.deps.practiceState.stepCount });
          return;
        }
      } else if (exId === 'find_home') {
        const dHome = Math.hypot(_c.deps.practiceState.practicePlayer.x - _c.deps.practiceState.practiceHome.x, _c.deps.practiceState.practicePlayer.y - _c.deps.practiceState.practiceHome.y);
        const outTarget = _c.deps.practiceState.findHomeOutDistM || 1.2;
        if (_c.deps.practiceState.phase === 'walk_out') {
          _c.deps.learningSounds.playMovementStepNote(Math.min(4, _c.deps.practiceState.stepCount));
          if (dHome >= outTarget) {
            _c.deps.practiceState.phase = 'return_home';
            const LL = _c.deps.Llearn();
            _c.deps.practiceState.currentInstruction = LL.findHomeStage3Return;
            if (_c.deps.$('learningExInstruction')) _c.deps.setTextIfChanged(_c.deps.$('learningExInstruction'), LL.findHomeStage3Return);
            _c.deps.speakSystem(LL.findHomeStage3Return, true);
            _c.deps.playPracticeHomeSpatialBeacon(false);
          }
        } else if (_c.deps.practiceState.phase === 'return_home' && dHome <= _c.deps.getPracticeHomeRadiusM()) {
          _c.deps.learningSounds.playHomeCheckInChime();
          _completePracticeSession(_c, { steps: _c.deps.practiceState.stepCount });
          return;
        }
      } else if (exId === 'practice_adventure') {
        const obj = _c.deps.getCurrentPracticeObjective();
        if (_c.deps.practiceState.adventureStage < 2 && _c.deps.isPracticeAudioReady() && obj.canComplete) {
          _c.deps.practiceState.adventureStage = 2;
          _c.deps.practiceState.adventureGreetDistM = Math.hypot(_c.deps.practiceState.practicePlayer.x - _c.deps.practiceState.practiceHome.x, _c.deps.practiceState.practicePlayer.y - _c.deps.practiceState.practiceHome.y);
          _c.deps.practiceState.adventureGreetSteps = _c.deps.practiceState.stepCount;
          _c.deps.learningSounds.playCelebrationFanfare();
          _c.deps.speakSystem(_c.deps.Llearn().advFoundNowHome, true);
          _c.deps.playPracticeHomeSpatialBeacon(true);
        } else if (_c.deps.practiceState.adventureStage >= 2 && obj.canComplete) {
          _c.deps.learningSounds.playFairytalePortalOpenFanfare();
          _completePracticeSession(_c, { steps: _c.deps.practiceState.stepCount });
          return;
        }
      }
    }
    if (jump && exId === 'movement_practice' && _c.deps.practiceState.mvType === 'jump' && !(_c.deps.getChkCalmMode() && _c.deps.getChkCalmMode().checked)) {
      _c.deps.learningSounds.playMovementStepNote(3);
      _completePracticeSession(_c, {});
    }
  }

  function _evaluatePracticeAttempt(_c, input = {}) {
    if (!_c.deps.isPracticeActionAllowed('answer')) return false;
    const LL = _c.deps.Llearn();
    const cfg = _c.deps.HljodleitRules.getPracticeDifficultyConfig(_c.deps.practiceState.difficulty);
    const obj = _c.deps.getCurrentPracticeObjective();
    if (_c.deps.practiceState.exerciseId === 'find_direction' && input.selectedDir) {
      if (!_c.deps.isPracticeAudioReady()) {
        _c.deps.speakSystem(_c.deps.practiceState.audioFailed ? (LL.nearAudioFailed || LL.audioMissingFallback) : LL.quizWaitSound, true);
        return false;
      }
      if (input.selectedDir === _c.deps.practiceState.targetDirKey) {
        _c.deps.learningSounds.playAlignmentChime();
        _completePracticeSession(_c, { angleErrDeg: 0 });
        return true;
      }
      _c.deps.practiceState.hintsUsed++;
      const labelMap = { left: LL.dirLeft, right: LL.dirRight, ahead: LL.dirAhead, behind: LL.dirBehind, front_left: LL.dirFrontLeft, front_right: LL.dirFrontRight };
      const chosenLabel = labelMap[input.selectedDir] || input.selectedDir;
      _c.deps.speakSystem(LL.findDirWrong(chosenLabel, _c.deps.directionPhrase(obj.relDeg)), true);
      const mySess = _c.deps.practiceState.sessionId;
      const myAttempt = _c.deps.practiceState.attemptToken;
      _c.deps.playCreatureSpatialPreview(_c.deps.getPracticeCreatureId(), {
        distM: 2.2,
        relDeg: obj.relDeg,
        keepTimers: true,
        requireActive: true,
        silentFallback: true,
        onStarted: () => _c.deps.markPracticeAudioStarted(mySess, myAttempt),
        onError: (r) => _c.deps.enterPracticeAudioRecovery(r, mySess, myAttempt)
      });
      return false;
    }
    if (_c.deps.practiceState.exerciseId === 'near_far' && typeof input.nearChoiceIdx === 'number') {
      if (!_c.deps.practiceState.nearFarReady || !_c.deps.isPracticeAudioReady()) {
        _c.deps.speakSystem(_c.deps.practiceState.audioFailed ? (LL.nearAudioFailed || LL.audioMissingFallback) : LL.nearWaitBoth, true);
        return false;
      }
      const res = _c.deps.HljodleitRules.evaluateNearFarChoice(input.nearChoiceIdx, _c.deps.practiceState.nearFarDists[0], _c.deps.practiceState.nearFarDists[1]);
      if (res.correct) {
        _completePracticeSession(_c, { feedbackText: LL.nearCorrect });
        return true;
      }
      _c.deps.practiceState.hintsUsed++;
      _c.deps.speakSystem(LL.nearWrong, true);
      _c.deps.scheduleLearningTimer(() => _playNearFarComparison(_c), 1000);
      return false;
    }
    if (_c.deps.practiceState.exerciseId === 'spatial_memory' && input.confirmMemory) {
      if (_c.deps.practiceState.phase !== 'recall' || !_c.deps.practiceState.memoryReady) {
        _c.deps.speakSystem(LL.memWaitListen, true);
        return false;
      }
      const err = _c.deps.HljodleitRules.evaluateAngularErrorDeg(_c.deps.practiceState.practicePlayer.heading, _c.deps.practiceState.targetDirectionDeg);
      const roundedErr = Math.round(err.absDeg);
      const side = err.signedDeg < 0 ? LL.sideLeft : LL.sideRight;
      if (err.absDeg <= cfg.turnTolDeg) {
        const feedbackMsg = LL.memFeedbackClose(roundedErr);
        _completePracticeSession(_c, { angleErrDeg: roundedErr, feedbackText: feedbackMsg });
        return true;
      }
      // Record an uncompleted attempt without marking mastered; give supportive feedback and allow retry
      _c.deps.storage.recordPracticeResult('spatial_memory', {
        completed: false,
        hintsUsed: _c.deps.practiceState.hintsUsed,
        difficulty: _c.deps.practiceState.difficulty,
        angleErrDeg: roundedErr
      });
      _c.deps.speakSystem(LL.memTryAgain(roundedErr, side), true);
      return false;
    }
    if (_c.deps.practiceState.exerciseId === 'walk_to_sound' && input.confirmArrival) {
      if (!_c.deps.isPracticeAudioReady()) {
        _c.deps.speakSystem(_c.deps.practiceState.audioFailed ? (LL.nearAudioFailed || LL.audioMissingFallback) : LL.quizWaitSound, true);
        return false;
      }
      if (!obj.canComplete) {
        _c.deps.speakSystem(obj.hintText, true);
        return false;
      }
      _c.deps.learningSounds.playNearExcitementChirp();
      _completePracticeSession(_c, { steps: _c.deps.practiceState.stepCount });
      return true;
    }
    if (_c.deps.practiceState.exerciseId === 'find_home' && input.confirmHome) {
      if (!obj.canComplete) {
        _c.deps.speakSystem(obj.hintText, true);
        return false;
      }
      _c.deps.learningSounds.playHomeCheckInChime();
      _completePracticeSession(_c, { steps: _c.deps.practiceState.stepCount });
      return true;
    }
    if (_c.deps.practiceState.exerciseId === 'practice_adventure' && input.confirmAdventure) {
      if (_c.deps.practiceState.adventureStage < 2) {
        if (!_c.deps.isPracticeAudioReady()) {
          _c.deps.speakSystem(_c.deps.practiceState.audioFailed ? (LL.nearAudioFailed || LL.audioMissingFallback) : LL.quizWaitSound, true);
          return false;
        }
        if (!obj.canComplete) {
          _c.deps.speakSystem(_c.deps.practiceState.stepCount <= 0 ? LL.advWalkOutFirst : obj.hintText, true);
          return false;
        }
        _c.deps.practiceState.adventureStage = 2;
        _c.deps.practiceState.adventureGreetDistM = Math.hypot(_c.deps.practiceState.practicePlayer.x - _c.deps.practiceState.practiceHome.x, _c.deps.practiceState.practicePlayer.y - _c.deps.practiceState.practiceHome.y);
        _c.deps.practiceState.adventureGreetSteps = _c.deps.practiceState.stepCount;
        _c.deps.learningSounds.playCelebrationFanfare();
        _c.deps.speakSystem(LL.advFoundNowHome, true);
        _c.deps.playPracticeHomeSpatialBeacon(true);
        return false;
      }
      if (!obj.canComplete) {
        _c.deps.speakSystem(LL.advReturnCloser(_c.deps.directionPhrase(obj.relDeg)), true);
        return false;
      }
      _c.deps.learningSounds.playFairytalePortalOpenFanfare();
      _completePracticeSession(_c, { steps: _c.deps.practiceState.stepCount });
      return true;
    }
    return false;
  }

  function _repeatPracticeInstruction(_c) {
    if (!_c.deps.practiceState.active) return;
    if (_c.deps.practiceState.boundarySuspended || _c.deps.practiceState.phase === 'boundary_recovery') {
      _c.deps.speakSystem(_c.deps.Llearn().practiceBoundaryPausedSafety, true);
      return;
    }
    if (_c.deps.practiceState.phase === 'need_safe_origin') {
      _c.deps.speakSystem(_c.deps.Llearn().practiceNeedSafeOrigin, true);
      return;
    }
    if (_c.deps.practiceState.phase === 'sensor_interrupted') {
      _c.deps.speakSystem(_c.deps.Llearn().practiceSensorsInterrupted, true);
      return;
    }
    if (_c.deps.practiceState.phase === 'awaiting_permission') {
      _c.deps.speakSystem(_c.deps.Llearn().practiceSensorsPending, true);
      return;
    }
    if (_c.deps.practiceState.currentInstruction) _c.deps.speakSystem(_c.deps.practiceState.currentInstruction, true);
  }

  function _pausePracticeSession(_c, opts = {}) {
    if (!_c.deps.practiceState.active || _c.deps.practiceState.paused) return;
    _c.deps.practiceState.paused = true;
    _c.deps.practiceState.alignedSinceMs = 0;
    if (opts.fromHidden) _c.deps.practiceState.pausedFromHidden = true;
    _c.deps.stopLearningSound({ clearWatchdog: true });
    if (typeof _c.deps.indoorPdr !== 'undefined' && _c.deps.indoorPdr && typeof _c.deps.indoorPdr.clearPendingMotion === 'function') {
      _c.deps.indoorPdr.clearPendingMotion();
    }
    _c.deps.syncLearningLabels();
  }

  function _resumePracticeSession(_c) {
    if (!_c.deps.practiceState.active || !_c.deps.practiceState.paused) return false;
    // Never bypass boundary, safe-origin, or sensor interruption recovery with Resume
    if (_c.deps.practiceState.boundarySuspended || _c.deps.practiceState.phase === 'boundary_recovery') {
      _c.deps.speakSystem(_c.deps.Llearn().practiceBoundaryPausedSafety, true);
      if (_c.deps.$('btnExBoundarySafeRestart')) _c.deps.focusSafely(_c.deps.$('btnExBoundarySafeRestart'));
      return false;
    }
    if (_c.deps.practiceState.phase === 'need_safe_origin') {
      _c.deps.speakSystem(_c.deps.Llearn().practiceNeedSafeOrigin, true);
      if (_c.deps.$('btnExConfirmSafeOrigin')) _c.deps.focusSafely(_c.deps.$('btnExConfirmSafeOrigin'));
      return false;
    }
    if (_c.deps.practiceState.phase === 'sensor_interrupted') {
      _c.deps.speakSystem(_c.deps.Llearn().practiceSensorsInterrupted, true);
      if (_c.deps.$('btnExSensorRetry')) _c.deps.focusSafely(_c.deps.$('btnExSensorRetry'));
      return false;
    }
    _c.deps.ensureAudioRunning();
    if (typeof _c.deps.indoorPdr !== 'undefined' && _c.deps.indoorPdr && typeof _c.deps.indoorPdr.clearPendingMotion === 'function') {
      _c.deps.indoorPdr.clearPendingMotion();
    }
    _c.deps.practiceState.alignedSinceMs = 0;
    const launchResumedReadyOrAttempt = () => {
      const req = _c.deps.getPracticeSensorRequirements(_c.deps.practiceState.exerciseId, _c.deps.practiceState.mvType);
      if (!_c.deps.practiceState.skipReadinessForSession && ((req.needsHeading && !_c.deps.practiceState.readiness.verifiedTurn) || (req.needsAccel && !_c.deps.practiceState.readiness.verifiedWalk))) {
        _c.deps.startMovementReadinessCheck(_c.deps.practiceState.exerciseId, Boolean(req.needsAccel));
      } else {
        _startPracticeAttempt(_c);
      }
    };
    // If permission resolved while the app was hidden, complete startup cleanly now.
    if (_c.deps.practiceState.phase === 'paused_after_permission' || _c.deps.practiceState.permissionGrantedWhileHidden) {
      _c.deps.practiceState.permissionGrantedWhileHidden = false;
      _c.deps.practiceState.paused = false;
      _c.deps.practiceState.pausedFromHidden = false;
      _c.deps.attachIndoorOrientationListeners();
      launchResumedReadyOrAttempt();
      return true;
    }
    if (_c.deps.practiceState.phase === 'awaiting_permission') {
      if (_c.deps.state.permissions.motion === 'granted' && _c.deps.state.permissions.orientation === 'granted') {
        _c.deps.practiceState.paused = false;
        _c.deps.practiceState.pausedFromHidden = false;
        _c.deps.attachIndoorOrientationListeners();
        launchResumedReadyOrAttempt();
        return true;
      }
      _startPracticeSession(_c, _c.deps.practiceState.exerciseId, _c.deps.practiceState.difficulty);
      return true;
    }
    _c.deps.practiceState.paused = false;
    _c.deps.practiceState.pausedFromHidden = false;
    _c.deps.practiceState.lastHeadingDeg = _c.deps.practiceState.practicePlayer.heading;
    if (_c.deps.state.lastRawCompassDeg !== null && _c.deps.state.lastRawCompassDeg !== undefined) {
      _c.deps.practiceState.orientOriginDeg = _c.deps.normalizeDeg(_c.deps.state.lastRawCompassDeg - _c.deps.practiceState.practicePlayer.heading);
    }
    _c.deps.syncLearningLabels();
    _c.deps.schedulePracticeSensorWatchdog();
    if (_c.deps.practiceState.phase === 'readiness' && _c.deps.practiceState.readiness.active) {
      _c.deps.scheduleReadinessProgressTimer();
      _repeatPracticeInstruction(_c);
      return true;
    }
    if (_c.deps.practiceState.exerciseId === 'spatial_memory' && _c.deps.practiceState.phase === 'memorize') {
      const cfg = _c.deps.HljodleitRules.getPracticeDifficultyConfig(_c.deps.practiceState.difficulty);
      const obj = _c.deps.getCurrentPracticeObjective();
      _playSpatialMemoryCue(_c, obj.relDeg, cfg.memoryDelayMs || 1200);
      return true;
    }
    if (_c.deps.practiceState.exerciseId === 'near_far' && !_c.deps.practiceState.nearFarReady) {
      _playNearFarComparison(_c);
      return true;
    }
    if (_c.deps.practiceState.exerciseId === 'find_direction' && !_c.deps.isPracticeAudioReady()) {
      const obj = _c.deps.getCurrentPracticeObjective();
      const mySess = _c.deps.practiceState.sessionId;
      const myAttempt = _c.deps.practiceState.attemptToken;
      _c.deps.playCreatureSpatialPreview(_c.deps.getPracticeCreatureId(), {
        distM: 2.2,
        relDeg: obj.relDeg,
        keepTimers: true,
        requireActive: true,
        silentFallback: true,
        onStarted: () => _c.deps.markPracticeAudioStarted(mySess, myAttempt),
        onError: (r) => _c.deps.enterPracticeAudioRecovery(r, mySess, myAttempt)
      });
      return true;
    }
    _repeatPracticeInstruction(_c);
    _playPracticeLoopSound(_c);
    return true;
  }

  function _completePracticeSession(_c, metrics = {}) {
    if (_c.deps.practiceState.phase === 'done') return;
    _c.deps.stopLearningSound({ clearWatchdog: true });
    _c.deps.practiceState.alignedSinceMs = 0;
    _c.deps.practiceState.phase = 'done';
    _c.deps.practiceState.completedAttempts++;
    _c.deps.storage.recordPracticeResult(_c.deps.practiceState.exerciseId, {
      completed: true,
      hintsUsed: _c.deps.practiceState.hintsUsed,
      difficulty: _c.deps.practiceState.difficulty,
      angleErrDeg: metrics.angleErrDeg,
      steps: metrics.steps
    });
    const LL = _c.deps.Llearn();
    const info = LL.skills[_c.deps.practiceState.exerciseId] || { name: _c.deps.practiceState.exerciseId };
    const summary = `${LL.doneTitle} ${info.name}.`;
    const combinedSpoken = metrics.feedbackText ? `${metrics.feedbackText} ${summary}` : summary;
    if (_c.deps.$('learningExActions')) _c.deps.$('learningExActions').innerHTML = '';
    if (_c.deps.$('learningExControlsWrap')) _c.deps.$('learningExControlsWrap').classList.add('hidden');
    if (_c.deps.$('learningExDoneSummary')) _c.deps.setTextIfChanged(_c.deps.$('learningExDoneSummary'), combinedSpoken);
    if (_c.deps.$('learningExDoneWrap')) _c.deps.$('learningExDoneWrap').classList.remove('hidden');
    _c.deps.speakSystem(combinedSpoken, true);
    if (_c.deps.$('btnExDoneAgain')) _c.deps.focusSafely(_c.deps.$('btnExDoneAgain'));
  }

  function _exitPracticeSession(_c, restoreFocus = true) {
    _c.deps.stopLearningSound({ clearWatchdog: true });
    _c.deps.practiceState.sessionId++;
    _c.deps.practiceState.active = false;
    _c.deps.practiceState.paused = false;
    _c.deps.practiceState.open = false;
    _c.deps.practiceState.phase = 'idle';
    // SAF-003: Conservatively carry physical displacement into main indoor state when exiting Learn to Play if displaced.
    if (_c.deps.state.mode === 'indoor' && _c.deps.practiceState.physicalPos && Math.hypot(_c.deps.practiceState.physicalPos.x, _c.deps.practiceState.physicalPos.y) > 0.4) {
      _c.deps.state.player.x = _c.deps.practiceState.physicalPos.x;
      _c.deps.state.player.y = _c.deps.practiceState.physicalPos.y;
    }
    _c.deps.practiceState.alignedSinceMs = 0;
    _c.deps.practiceState.physicalPos = { x: 0, y: 0 };
    _c.deps.practiceState.orientOriginDeg = null;
    _c.deps.practiceState.lastGyroRawCompassDeg = null;
    _c.deps.practiceState.permissionGrantedWhileHidden = false;
    _c.deps.practiceState.readiness.active = false;
    _c.deps.practiceState.readiness.step = 'idle';
    _c.deps.practiceState.skipReadinessForSession = false;
    _c.deps.practiceState.readiness.verifiedTurn = false;
    _c.deps.practiceState.readiness.verifiedWalk = false;
    if (typeof _c.deps.indoorPdr !== 'undefined' && _c.deps.indoorPdr && typeof _c.deps.indoorPdr.clearPendingMotion === 'function') {
      _c.deps.indoorPdr.clearPendingMotion();
      _c.deps.indoorPdr.headingDeg = _c.deps.state.player.heading;
      if (typeof _c.deps.indoorPdr.syncHeadingReference === 'function') _c.deps.indoorPdr.syncHeadingReference();
    }
    const card = _c.deps.$('learningHubCard');
    if (card) card.classList.add('hidden');
    const restoredWelcome = !_c.deps.state.onboardingDone && _c.deps.state.activeTab === 'play';
    if (restoredWelcome) _c.deps.syncWelcomeCard();
    _c.deps.syncModalIsolation();
    _c.deps.flushPendingTutorialActionIfReady();
    if (restoreFocus) {
      const ret = _c.deps.practiceState.returnFocusEl;
      _c.deps.practiceState.returnFocusEl = null;
      if (restoredWelcome && _c.deps.getWelcomeCard() && !_c.deps.getWelcomeCard().classList.contains('hidden')) {
        _c.deps.focusSafely(_c.deps.$('welcomeTitle') || _c.deps.getWelcomeCard());
      } else if (ret && _c.deps.isElementFocusableVisible(ret)) _c.deps.focusSafely(ret);
      else _c.deps.restorePlayFocus();
    }
  }

  function _openPracticeProgress(_c) {
    _c.deps.stopLearningSound();
    _c.deps.practiceState.active = false;
    _c.deps.syncLearningLabels();
    const LL = _c.deps.Llearn();
    const map = _c.deps.storage.loadPracticeProgress();
    const sum = _c.deps.HljodleitRules.summarizePracticeProgress(map, _c.deps.PRACTICE_EXERCISES);
    const summaryText = sum.triedIds.length === 0
      ? LL.progressEmpty
      : LL.progressSummary(sum.triedIds.length, sum.completedIds.length, sum.totalSkills);
    if (_c.deps.$('learningProgressSummary')) _c.deps.setTextIfChanged(_c.deps.$('learningProgressSummary'), summaryText);
    const listEl = _c.deps.$('learningProgressList');
    if (listEl) {
      listEl.innerHTML = '';
      _c.deps.PRACTICE_EXERCISES.forEach((ex) => {
        const rec = map[ex.id];
        const row = document.createElement('div');
        row.className = 'summary-box';
        row.style.margin = '0';
        const info = LL.skills[ex.id] || { name: ex.id };
        let statusTxt = LL.progressStatusUntried;
        if (rec && rec.completed > 0) statusTxt = LL.progressStatusCompleted(rec.completed, rec.attempts || rec.completed);
        else if (rec && rec.attempts > 0) statusTxt = LL.progressStatusTried(rec.attempts);
        row.textContent = `${info.name}: ${statusTxt}`;
        listEl.appendChild(row);
      });
    }
    _c.deps.showLearningView('learningViewProgress', LL.progressTitle, '');
  }

  function _openWhatDidIHear(_c, idx = 0) {
    if (_c.deps.state.running) _c.deps.setGameRunning(false, false);
    _c.deps.stopLearningSound();
    _c.deps.practiceState.active = false;
    if (!_c.deps.practiceState.open && typeof document !== 'undefined' && document.activeElement && document.activeElement !== document.body) {
      _c.deps.practiceState.returnFocusEl = document.activeElement;
    }
    _c.deps.syncLearningLabels();
    const LL = _c.deps.Llearn();
    if (!_c.deps.soundHistory.length) {
      if (_c.deps.$('learningWhatBody')) _c.deps.setTextIfChanged(_c.deps.$('learningWhatBody'), LL.whatEmpty);
      _c.deps.showLearningView('learningViewWhatHeard', LL.whatTitle, '');
      return;
    }
    _c.deps.practiceState.whatIdx = Math.max(0, Math.min(idx, _c.deps.soundHistory.length - 1));
    const entry = _c.deps.soundHistory[_c.deps.practiceState.whatIdx];
    const info = LL.lessons[entry.lessonId] || { title: entry.lessonId, mean: '', action: '' };
    const text = LL.whatIntro(info.title, info.mean);
    if (_c.deps.$('learningWhatBody')) _c.deps.setTextIfChanged(_c.deps.$('learningWhatBody'), text);
    _c.deps.showLearningView('learningViewWhatHeard', LL.whatTitle, '');
    _c.deps.speakSystem(text, true);
  }

  function _reset(_c) {
      _exitPracticeSession(_c, false);
    }

  function _dispose(_c) {
      _reset(_c);
    }

  function _bindFactoryListeners(_c) {
    if (_c.deps.$('btnLearnToPlay')) _c.deps.$('btnLearnToPlay').addEventListener('click', () => _c.deps.openLearningMenu());
    if (_c.deps.$('btnWhatDidIHear')) _c.deps.$('btnWhatDidIHear').addEventListener('click', () => _openWhatDidIHear(_c, 0));
    if (_c.deps.$('btnLearningGuidedTut')) _c.deps.$('btnLearningGuidedTut').addEventListener('click', () => {
    if (_c.deps.state.hasStartedOnce && _c.deps.state.tutorialStep === 0 && typeof window.confirm === 'function' && !window.confirm(_c.deps.HELP_CONTENT[_c.deps.state.lang].tutorialWarning)) {
      _c.deps.focusSafely(_c.deps.$('btnLearningGuidedTut'));
      return;
    }
    _exitPracticeSession(_c, false);
    _c.deps.startTutorial({ skipConfirm: true });
  });
    if (_c.deps.$('btnLearningOpenSounds')) _c.deps.$('btnLearningOpenSounds').addEventListener('click', () => _c.deps.openSoundLibrary());
    if (_c.deps.$('btnLearningOpenSkills')) _c.deps.$('btnLearningOpenSkills').addEventListener('click', () => _c.deps.openSkillsMenu());
    if (_c.deps.$('btnLearningClose')) _c.deps.$('btnLearningClose').addEventListener('click', () => _exitPracticeSession(_c, true));
    if (_c.deps.$('btnLearningOpenQuiz')) _c.deps.$('btnLearningOpenQuiz').addEventListener('click', () => _c.deps.openSoundQuiz(0, { fresh: true }));
    if (_c.deps.$('btnLearningSoundCatsBack')) _c.deps.$('btnLearningSoundCatsBack').addEventListener('click', () => _c.deps.openLearningMenu());
    if (_c.deps.$('btnLearningSoundListBack')) _c.deps.$('btnLearningSoundListBack').addEventListener('click', () => _c.deps.openSoundLibrary());
    if (_c.deps.$('btnLessonPlay')) _c.deps.$('btnLessonPlay').addEventListener('click', () => _c.deps.playLearningSound(_c.deps.practiceState.activeLessonId));
    if (_c.deps.$('btnLessonMean')) _c.deps.$('btnLessonMean').addEventListener('click', () => {
    const info = _c.deps.Llearn().lessons[_c.deps.practiceState.activeLessonId];
    if (info && info.mean) _c.deps.speakSystem(info.mean, true);
  });
    if (_c.deps.$('btnLessonWhen')) _c.deps.$('btnLessonWhen').addEventListener('click', () => {
    const info = _c.deps.Llearn().lessons[_c.deps.practiceState.activeLessonId];
    if (info && info.when) _c.deps.speakSystem(info.when, true);
  });
    if (_c.deps.$('btnLessonAction')) _c.deps.$('btnLessonAction').addEventListener('click', () => {
    const info = _c.deps.Llearn().lessons[_c.deps.practiceState.activeLessonId];
    if (info && info.action) _c.deps.speakSystem(info.action, true);
  });
    if (_c.deps.$('btnLessonPractise')) _c.deps.$('btnLessonPractise').addEventListener('click', () => {
    const lesson = _c.deps.SOUND_LESSONS.find((l) => l.id === _c.deps.practiceState.activeLessonId);
    if (lesson && lesson.relatedSkill) {
      _startPracticeSession(_c, lesson.relatedSkill, _c.deps.practiceState.difficulty);
    }
  });
    if (_c.deps.$('btnLessonNext')) _c.deps.$('btnLessonNext').addEventListener('click', () => {
    const cat = _c.deps.SOUND_CATEGORIES.find((c) => c.id === _c.deps.practiceState.activeCatId) || _c.deps.SOUND_CATEGORIES[0];
    const ids = cat.lessonIds || [];
    const nextIdx = (ids.indexOf(_c.deps.practiceState.activeLessonId) + 1) % Math.max(1, ids.length);
    if (ids[nextIdx]) _c.deps.openSoundLesson(ids[nextIdx], cat.id);
  });
    if (_c.deps.$('btnLessonBack')) _c.deps.$('btnLessonBack').addEventListener('click', () => {
    if (_c.deps.practiceState.lessonReturnView === 'what_heard') {
      _openWhatDidIHear(_c, _c.deps.practiceState.whatIdx);
    } else {
      _c.deps.openSoundCategoryList(_c.deps.practiceState.activeCatId);
    }
  });
    if (_c.deps.$('btnCreatureHearCall')) _c.deps.$('btnCreatureHearCall').addEventListener('click', () => _c.deps.playCreatureSpatialPreview(_c.deps.practiceState.activeCreatureId, { distM: 2.2, relDeg: 0 }));
    if (_c.deps.$('btnCreatureHearNear')) _c.deps.$('btnCreatureHearNear').addEventListener('click', () => _c.deps.playCreatureSpatialPreview(_c.deps.practiceState.activeCreatureId, { distM: 1.2, relDeg: 0 }));
    if (_c.deps.$('btnCreatureHearFar')) _c.deps.$('btnCreatureHearFar').addEventListener('click', () => _c.deps.playCreatureSpatialPreview(_c.deps.practiceState.activeCreatureId, { distM: 8.5, relDeg: 0 }));
    if (_c.deps.$('btnCreatureHearLeft')) _c.deps.$('btnCreatureHearLeft').addEventListener('click', () => _c.deps.playCreatureSpatialPreview(_c.deps.practiceState.activeCreatureId, { distM: 2.2, relDeg: -90 }));
    if (_c.deps.$('btnCreatureHearRight')) _c.deps.$('btnCreatureHearRight').addEventListener('click', () => _c.deps.playCreatureSpatialPreview(_c.deps.practiceState.activeCreatureId, { distM: 2.2, relDeg: 90 }));
    if (_c.deps.$('btnCreatureHearAhead')) _c.deps.$('btnCreatureHearAhead').addEventListener('click', () => _c.deps.playCreatureSpatialPreview(_c.deps.practiceState.activeCreatureId, { distM: 2.2, relDeg: 0 }));
    if (_c.deps.$('btnCreatureHearBehind')) _c.deps.$('btnCreatureHearBehind').addEventListener('click', () => _c.deps.playCreatureSpatialPreview(_c.deps.practiceState.activeCreatureId, { distM: 2.2, relDeg: 180 }));
    if (_c.deps.$('btnCreaturePractise')) _c.deps.$('btnCreaturePractise').addEventListener('click', () => _startPracticeSession(_c, 'turn_to_sound', _c.deps.practiceState.difficulty, { creatureId: _c.deps.practiceState.activeCreatureId }));
    if (_c.deps.$('btnCreatureFact')) _c.deps.$('btnCreatureFact').addEventListener('click', () => {
    const txt = _c.deps.getCreatureFact(_c.deps.practiceState.activeCreatureId, _c.deps.state.lang);
    if (txt) _c.deps.speakSystem(txt, true);
  });
    if (_c.deps.$('btnCreatureBack')) _c.deps.$('btnCreatureBack').addEventListener('click', () => _c.deps.openSoundLibrary());
    if (_c.deps.$('btnQuizNext')) _c.deps.$('btnQuizNext').addEventListener('click', () => {
    _c.deps.openSoundQuiz(_c.deps.practiceState.quizIdx + 1);
  });
    if (_c.deps.$('btnQuizReplay')) _c.deps.$('btnQuizReplay').addEventListener('click', () => {
    const item = _c.deps.practiceState.quizItems[_c.deps.practiceState.quizIdx] || _c.deps.SOUND_QUIZ_ITEMS[_c.deps.practiceState.quizIdx];
    if (item) {
      const mySess = _c.deps.practiceState.sessionId;
      const myIdx = _c.deps.practiceState.quizIdx;
      const p = _c.deps.playLearningSound(item.lessonId);
      if (p && typeof p.then === 'function') {
        p.then((ok) => {
          if (ok !== false && _c.deps.practiceState.sessionId === mySess && _c.deps.practiceState.quizIdx === myIdx) {
            _c.deps.practiceState.quizPlaybackReady = true;
          }
        });
      } else {
        _c.deps.practiceState.quizPlaybackReady = true;
      }
    }
  });
    if (_c.deps.$('btnQuizClue')) _c.deps.$('btnQuizClue').addEventListener('click', () => {
    const item = _c.deps.practiceState.quizItems[_c.deps.practiceState.quizIdx] || _c.deps.SOUND_QUIZ_ITEMS[_c.deps.practiceState.quizIdx];
    const info = item && _c.deps.Llearn().lessons[item.lessonId];
    if (info && info.when) _c.deps.speakSystem(info.when, true);
  });
    if (_c.deps.$('btnQuizExplain')) _c.deps.$('btnQuizExplain').addEventListener('click', () => {
    const item = _c.deps.practiceState.quizItems[_c.deps.practiceState.quizIdx] || _c.deps.SOUND_QUIZ_ITEMS[_c.deps.practiceState.quizIdx];
    const info = item && _c.deps.Llearn().lessons[item.lessonId];
    if (info) _c.deps.speakSystem(`${info.title}. ${info.mean}`, true);
  });
    if (_c.deps.$('btnQuizSkip')) _c.deps.$('btnQuizSkip').addEventListener('click', () => {
    if (_c.deps.practiceState.quizFinished) return;
    if (!_c.deps.practiceState.quizAnswered) {
      _c.deps.practiceState.quizSkipped++;
      _c.deps.practiceState.quizAnswered = true;
      const msg = _c.deps.Llearn().quizSkipped;
      if (_c.deps.$('learningQuizFeedback')) _c.deps.setTextIfChanged(_c.deps.$('learningQuizFeedback'), msg);
      if (_c.deps.$('quizNextWrap')) _c.deps.$('quizNextWrap').classList.remove('hidden');
      _c.deps.speakSystem(msg, true);
    } else {
      _c.deps.openSoundQuiz(_c.deps.practiceState.quizIdx + 1);
    }
  });
    if (_c.deps.$('btnQuizFinish')) _c.deps.$('btnQuizFinish').addEventListener('click', () => _c.deps.openSoundLibrary());
    if (_c.deps.$('learningDiffSelect')) _c.deps.$('learningDiffSelect').addEventListener('change', (e) => {
    const v = e.target.value;
    _c.deps.practiceState.difficulty = ['learn', 'practise', 'challenge'].includes(v) ? v : 'learn';
  });
    if (_c.deps.$('btnLearningOpenProgress')) _c.deps.$('btnLearningOpenProgress').addEventListener('click', () => _openPracticeProgress(_c));
    if (_c.deps.$('btnLearningSkillsBack')) _c.deps.$('btnLearningSkillsBack').addEventListener('click', () => _c.deps.openLearningMenu());
    if (_c.deps.$('btnExRepeat')) _c.deps.$('btnExRepeat').addEventListener('click', () => _repeatPracticeInstruction(_c));
    if (_c.deps.$('btnExReplay')) _c.deps.$('btnExReplay').addEventListener('click', () => {
    if (!_c.deps.practiceState.active) return;
    if (_c.deps.practiceState.phase === 'readiness') {
      _repeatPracticeInstruction(_c);
      return;
    }
    if (!_c.deps.isPracticeActionAllowed('replay')) {
      _repeatPracticeInstruction(_c);
      return;
    }
    const obj = _c.deps.getCurrentPracticeObjective();
    if (_c.deps.practiceState.exerciseId === 'near_far') {
      _playNearFarComparison(_c);
    } else if (_c.deps.practiceState.exerciseId === 'spatial_memory') {
      const cfg = _c.deps.HljodleitRules.getPracticeDifficultyConfig(_c.deps.practiceState.difficulty);
      _playSpatialMemoryCue(_c, obj.relDeg, cfg.memoryDelayMs || 1200);
    } else if (obj.objectiveType === 'home' || obj.objectiveType === 'walk_out') {
      _c.deps.playPracticeHomeSpatialBeacon(false);
    } else if (obj.objectiveType === 'portal') {
      _c.deps.playPracticeHomeSpatialBeacon(true);
    } else if (obj.objectiveType === 'movement') {
      _repeatPracticeInstruction(_c);
    } else {
      _c.deps.playCreatureSpatialPreview(obj.creatureId || _c.deps.getPracticeCreatureId(), { distM: Math.max(0.5, obj.distM || 2.2), relDeg: obj.relDeg, keepTimers: true, requireActive: true });
    }
  });
    if (_c.deps.$('btnExHint')) _c.deps.$('btnExHint').addEventListener('click', () => {
    if (!_c.deps.practiceState.active) return;
    if (_c.deps.practiceState.phase === 'readiness') {
      _c.deps.speakSystem(_c.deps.getReadinessHintText(), true);
      return;
    }
    if (!_c.deps.isPracticeActionAllowed('hint')) {
      _repeatPracticeInstruction(_c);
      return;
    }
    _c.deps.practiceState.hintsUsed++;
    const obj = _c.deps.getCurrentPracticeObjective();
    _c.deps.speakSystem(obj.hintText || _c.deps.Llearn().practiceHintNoDir, true);
  });
    if (_c.deps.$('btnExPause')) _c.deps.$('btnExPause').addEventListener('click', () => {
    if (_c.deps.practiceState.paused) _resumePracticeSession(_c);
    else _pausePracticeSession(_c);
  });
    if (_c.deps.$('btnExFinish')) _c.deps.$('btnExFinish').addEventListener('click', () => _c.deps.openSkillsMenu());
    if (_c.deps.$('btnExDoneAgain')) _c.deps.$('btnExDoneAgain').addEventListener('click', () => {
    const req = _c.deps.getPracticeSensorRequirements(_c.deps.practiceState.exerciseId, _c.deps.practiceState.mvType);
    if ((req.needsHeading && !_c.deps.practiceState.readiness.verifiedTurn) || (req.needsAccel && !_c.deps.practiceState.readiness.verifiedWalk)) {
      _c.deps.startMovementReadinessCheck(_c.deps.practiceState.exerciseId, Boolean(req.needsAccel));
    } else {
      _startPracticeAttempt(_c);
    }
  });
    if (_c.deps.$('btnExDoneNext')) _c.deps.$('btnExDoneNext').addEventListener('click', () => {
    const nextId = _c.deps.HljodleitRules.pickNextRecommendedSkill(_c.deps.storage.loadPracticeProgress(), _c.deps.PRACTICE_EXERCISES);
    _startPracticeSession(_c, nextId || 'turn_to_sound', _c.deps.practiceState.difficulty);
  });
    if (_c.deps.$('btnExDoneChoose')) _c.deps.$('btnExDoneChoose').addEventListener('click', () => _c.deps.openSkillsMenu());
    if (_c.deps.$('btnExDoneLearnMenu')) _c.deps.$('btnExDoneLearnMenu').addEventListener('click', () => _c.deps.openLearningMenu());
    if (_c.deps.$('btnExDoneStartGame')) _c.deps.$('btnExDoneStartGame').addEventListener('click', () => { _exitPracticeSession(_c, false); _c.deps.setGameRunning(true, false); });
    if (_c.deps.$('btnProgressRead')) _c.deps.$('btnProgressRead').addEventListener('click', () => {
    const el = _c.deps.$('learningProgressSummary');
    if (el && el.textContent) _c.deps.speakSystem(el.textContent, true);
  });
    if (_c.deps.$('btnProgressClear')) _c.deps.$('btnProgressClear').addEventListener('click', () => {
    if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(_c.deps.Llearn().progressClearConfirm)) return;
    _c.deps.storage.clearPracticeProgress();
    _openPracticeProgress(_c);
  });
    if (_c.deps.$('btnProgressBack')) _c.deps.$('btnProgressBack').addEventListener('click', () => _c.deps.openSkillsMenu());
    if (_c.deps.$('btnWhatReplay')) _c.deps.$('btnWhatReplay').addEventListener('click', () => {
    const entry = _c.deps.soundHistory[_c.deps.practiceState.whatIdx];
    if (entry) _c.deps.playLearningSound(entry.lessonId);
  });
    if (_c.deps.$('btnWhatAction')) _c.deps.$('btnWhatAction').addEventListener('click', () => {
    const entry = _c.deps.soundHistory[_c.deps.practiceState.whatIdx];
    const info = entry && _c.deps.Llearn().lessons[entry.lessonId];
    if (info && info.action) _c.deps.speakSystem(info.action, true);
  });
    if (_c.deps.$('btnWhatPrev')) _c.deps.$('btnWhatPrev').addEventListener('click', () => {
    if (_c.deps.soundHistory.length > 1) _openWhatDidIHear(_c, (_c.deps.practiceState.whatIdx + 1) % _c.deps.soundHistory.length);
  });
    if (_c.deps.$('btnWhatLearnMore')) _c.deps.$('btnWhatLearnMore').addEventListener('click', () => {
    const entry = _c.deps.soundHistory[_c.deps.practiceState.whatIdx];
    if (entry) _c.deps.openSoundLesson(entry.lessonId, null, { fromView: 'what_heard' });
    else _c.deps.openSoundLibrary();
  });
    if (_c.deps.$('btnWhatReturn')) _c.deps.$('btnWhatReturn').addEventListener('click', () => _exitPracticeSession(_c, true));
  }

  function createLearnHubController(deps) {
    if (!deps || typeof deps !== 'object') {
      throw new Error('createLearnHubController: deps object is required');
    }
    const _c = { deps };

    _bindFactoryListeners(_c);
    return {
      startPracticeSession(exerciseId, difficulty = null, opts = {}) { return _startPracticeSession(_c, exerciseId, difficulty, opts); },
      startPracticeAttempt(opts = {}) { return _startPracticeAttempt(_c, opts); },
      playSpatialMemoryCue(relDeg, delayMs = 1200) { return _playSpatialMemoryCue(_c, relDeg, delayMs); },
      playNearFarComparison() { return _playNearFarComparison(_c); },
      playPracticeLoopSound() { return _playPracticeLoopSound(_c); },
      evaluatePracticeAlignmentHold(now) { return _evaluatePracticeAlignmentHold(_c, now); },
      checkPracticeBoundaryAfterStep() { return _checkPracticeBoundaryAfterStep(_c); },
      updatePracticeSession(..._args) { return _updatePracticeSession(_c, ..._args); },
      evaluatePracticeAttempt(input = {}) { return _evaluatePracticeAttempt(_c, input); },
      repeatPracticeInstruction() { return _repeatPracticeInstruction(_c); },
      pausePracticeSession(opts = {}) { return _pausePracticeSession(_c, opts); },
      resumePracticeSession() { return _resumePracticeSession(_c); },
      completePracticeSession(metrics = {}) { return _completePracticeSession(_c, metrics); },
      exitPracticeSession(restoreFocus = true) { return _exitPracticeSession(_c, restoreFocus); },
      openPracticeProgress() { return _openPracticeProgress(_c); },
      openWhatDidIHear(idx = 0) { return _openWhatDidIHear(_c, idx); },
      reset() { return _reset(_c); },
      dispose() { return _dispose(_c); }
    };
  }

  const api = { createLearnHubController };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.LearnHubController = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

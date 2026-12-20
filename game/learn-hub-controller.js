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

  function createLearnHubController(deps) {
    if (!deps || typeof deps !== 'object') {
      throw new Error('createLearnHubController: deps object is required');
    }
    const {
      $, state, storage, t, CREATURES, I18N, HELP_CONTENT, HljodleitRules, DEV_SIM_ENABLED,
      SOUND_CATEGORIES, SOUND_LESSONS, SOUND_QUIZ_ITEMS, PRACTICE_EXERCISES,
      HeadShadowPanner, learningSounds, soundHistory,
      captureRadius, directionPhrase, ensureAudioRunning, focusSafely,
      getCreatureFact, getCreatureSfxBuffer, getCreatureSfxId, getCreatureSfxNormGain,
      indoorPdr, initAudio, isElementFocusableVisible, isIndoorRoomActive,
      loadEmbeddedSfx, normalizeDeg, nowPerf, rand, relativeAngleDeg,
      requestMotionPermissions, restorePlayFocus, schedTimeout, clearSchedTimeout,
      setGameRunning, setTextIfChanged, speakSystem, syncModalIsolation, syncWelcomeCard,
      attachIndoorOrientationListeners, closeStoryPlayer, startTutorial,
      practiceState,
      Llearn, schedulePannerCleanup, getPracticeCaptureRadiusM, getPracticeHomeRadiusM, getPracticeBoundaryMarginM, isPracticeExerciseWalking, getDirectionToPracticeHome, getPracticeCreatureId, getReadinessHintText, isPracticeActionAllowed, getCurrentPracticeObjective, scheduleLearningTimer, clearPracticeHoldTimer, clearPracticeSensorWatchdog, clearReadinessProgressTimer, stopLearningAudioNodesOnly, stopLearningSound, isListeningDependentExercise, isPracticeAudioReady, syncPracticeAnswerControls, markPracticeAudioStarted, retryPracticeAudio, enterPracticeAudioRecovery, playCreatureSpatialPreview, playPracticeHomeSpatialBeacon, playLearningSound, updateActivePracticePanners, showLearningView, syncLearningLabels, openLearningMenu, openSoundLibrary, openSoundCategoryList, openSoundLesson, openCreatureSoundExplorer, showSoundQuizSummary, openSoundQuiz, openSkillsMenu, isSensorDependentExercise, pickPracticeChoice, getPracticeAvailSpaceM, isPracticeOutOfBounds, isPracticeNearBoundary, getRemainingPracticeSpaceM, getPracticeSensorRequirements, isPracticeSafetyBlocked, schedulePracticeSensorWatchdog, showPracticeSafeOriginPrompt, retryPracticeSensors, scheduleReadinessProgressTimer, startMovementReadinessCheck,
      getAudioCtx, getSfxBus, getReverbBus, getSfxLoadPromise,
      flushPendingTutorialActionIfReady, distancePhrase,
      getChkCalmMode, getChkHeadShadow, getWelcomeCard, getStoryState, getDevSim
    } = deps;

  function startPracticeSession(exerciseId, difficulty = null, opts = {}) {
    if (state.running) setGameRunning(false, false);
    stopLearningSound({ clearWatchdog: true });
    const ex = PRACTICE_EXERCISES.find((e) => e.id === exerciseId);
    if (!ex) return false;
    if (difficulty && ['learn', 'practise', 'challenge'].includes(difficulty)) {
      practiceState.difficulty = difficulty;
    }
    const needsSensors = isSensorDependentExercise(ex);
    if (needsSensors && DEV_SIM_ENABLED && getDevSim().sensorsUnavailable) {
      practiceState.sensorStatus = 'unsupported';
      speakSystem(Llearn().motionDeniedPractice, true);
      startPracticeSession('find_direction', practiceState.difficulty);
      return false;
    }
    // Check available space (practice capture radius + stride-aware stopping margin) before starting walking exercises
    const availSpaceM = getPracticeAvailSpaceM();
    const minWalkingSpaceM = (Math.max(getPracticeCaptureRadiusM(), state.mode === 'indoor' ? captureRadius() : 0.85) + getPracticeBoundaryMarginM() + 0.25);
    if (ex.requiresWalking && availSpaceM < minWalkingSpaceM) {
      speakSystem(Llearn().spaceTooSmall, true);
      startPracticeSession('turn_to_sound', practiceState.difficulty);
      return false;
    }
    // Preserve cumulative physical displacement throughout the entire Learn to Play session (even across Skills/Hub menus).
    const keepDisplacement = Boolean(practiceState.open);
    const prevPx = keepDisplacement && Number.isFinite(practiceState.physicalPos.x) ? practiceState.physicalPos.x : 0;
    const prevPy = keepDisplacement && Number.isFinite(practiceState.physicalPos.y) ? practiceState.physicalPos.y : 0;
    const prevHeading = keepDisplacement && Number.isFinite(practiceState.practicePlayer.heading)
      ? practiceState.practicePlayer.heading
      : state.player.heading;

    practiceState.sessionId++;
    const mySess = practiceState.sessionId;
    if (typeof indoorPdr !== 'undefined' && indoorPdr && typeof indoorPdr.clearPendingMotion === 'function') {
      indoorPdr.clearPendingMotion();
      indoorPdr.headingDeg = prevHeading;
      if (typeof indoorPdr.syncHeadingReference === 'function') indoorPdr.syncHeadingReference();
    }
    practiceState.active = true;
    practiceState.paused = false;
    practiceState.pausedFromHidden = false;
    practiceState.permissionGrantedWhileHidden = false;
    practiceState.readiness.active = false;
    practiceState.readiness.step = 'idle';
    practiceState.skipReadinessForSession = Boolean(opts && opts.skipReadiness);
    if (opts && opts.creatureId && CREATURES.some((c) => c.id === opts.creatureId)) {
      practiceState.selectedCreatureId = opts.creatureId;
    } else if (!opts || !opts.preserveCreature) {
      practiceState.selectedCreatureId = null;
    }
    practiceState.exerciseId = ex.id;
    practiceState.phase = 'active';
    practiceState.attempts = 0;
    practiceState.completedAttempts = 0;
    practiceState.hintsUsed = 0;
    practiceState.alignedSinceMs = 0;
    practiceState.accumTurnDeg = 0;
    practiceState.lastHeadingDeg = prevHeading;
    practiceState.stepCount = 0;
    practiceState.startingHeadingDeg = prevHeading;
    practiceState.practiceHome = { x: 0, y: 0 };
    practiceState.physicalPos = { x: prevPx, y: prevPy };
    practiceState.practicePlayer = { x: prevPx, y: prevPy, heading: prevHeading };
    practiceState.orientOriginDeg = (state.lastRawCompassDeg !== null && state.lastRawCompassDeg !== undefined)
      ? normalizeDeg(state.lastRawCompassDeg - prevHeading)
      : null;
    practiceState.lastGyroRawCompassDeg = null;
    practiceState.adventureStage = 0;
    practiceState.adventureGreetDistM = 0;
    practiceState.adventureGreetSteps = 0;
    practiceState.boundaryWarned = false;
    practiceState.boundarySuspended = false;
    practiceState.loopCycles = 0;
    practiceState.loopToken = 0;
    practiceState.lastHomePanner = null;
    practiceState.lastSensorPacketAt = 0;
    practiceState.lastValidAccelAt = 0;
    practiceState.lastValidHeadingAt = 0;
    practiceState.sensorWaitStartedAt = 0;
    practiceState.sensorStatus = needsSensors ? 'waiting_data' : 'idle';
    if ($('learningExDoneWrap')) $('learningExDoneWrap').classList.add('hidden');
    if ($('learningExControlsWrap')) $('learningExControlsWrap').classList.remove('hidden');
    syncLearningLabels();
    const info = Llearn().skills[ex.id] || { name: ex.id, desc: '' };
    showLearningView('learningViewExercise', info.name, info.desc, { skipFocus: true });

    const req = getPracticeSensorRequirements(ex.id, practiceState.mvType);
    const needsTurnReadiness = req.needsHeading && !practiceState.readiness.verifiedTurn;
    const needsWalkReadiness = req.needsAccel && !practiceState.readiness.verifiedWalk;
    const shouldRunReadiness = Boolean(!(opts && opts.skipReadiness) && needsSensors && (needsTurnReadiness || needsWalkReadiness));
    const launchReadyOrAttempt = () => {
      if (shouldRunReadiness) {
        startMovementReadinessCheck(ex.id, Boolean(req.needsAccel));
      } else {
        startPracticeAttempt();
      }
    };

    // Request iOS motion/orientation permissions directly inside the user click gesture for ALL sensor-dependent exercises.
    const needsAsyncPrompt = needsSensors && (
      (DEV_SIM_ENABLED && (getDevSim().permissions.motion !== null || getDevSim().permissions.orientation !== null)) ||
      (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function' && state.permissions.motion !== 'granted') ||
      (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function' && state.permissions.orientation !== 'granted')
    );
    if (needsSensors) {
      const permPromise = requestMotionPermissions();
      if (permPromise && typeof permPromise.then === 'function') {
        if (needsAsyncPrompt) {
          practiceState.sensorStatus = 'pending_permission';
          practiceState.phase = 'awaiting_permission';
          if ($('learningExInstruction')) setTextIfChanged($('learningExInstruction'), Llearn().practiceSensorsPending);
          scheduleLearningTimer(() => {
            if (practiceState.sessionId === mySess && practiceState.active && practiceState.phase === 'awaiting_permission') {
              practiceState.sensorStatus = 'denied';
              speakSystem(Llearn().motionDeniedPractice, true);
              startPracticeSession('find_direction', practiceState.difficulty);
            }
          }, 15000);
        }
        permPromise.then((perm) => {
          if (practiceState.sessionId !== mySess || !practiceState.active || practiceState.exerciseId !== ex.id) return;
          if (isPracticeSafetyBlocked()) return;
          const bad = !perm || perm.motion === 'denied' || perm.orientation === 'denied' || perm.motion === 'unsupported';
          if (bad) {
            practiceState.sensorStatus = (perm && perm.motion === 'unsupported') ? 'unsupported' : 'denied';
            speakSystem(Llearn().motionDeniedPractice, true);
            startPracticeSession('find_direction', practiceState.difficulty);
            return;
          }
          practiceState.sensorStatus = 'waiting_data';
          if (document.hidden || practiceState.paused) {
            // Never auto-start a hidden or manually paused exercise when a delayed permission resolves;
            // mark paused_after_permission so Resume can cleanly finish startup when the player returns.
            practiceState.permissionGrantedWhileHidden = true;
            practiceState.phase = 'paused_after_permission';
            practiceState.paused = true;
            practiceState.pausedFromHidden = Boolean(document.hidden);
            syncLearningLabels();
            return;
          }
          attachIndoorOrientationListeners();
          if (practiceState.phase === 'awaiting_permission') {
            launchReadyOrAttempt();
          }
        }).catch(() => {
          if (practiceState.sessionId !== mySess || !practiceState.active) return;
          practiceState.sensorStatus = 'denied';
          speakSystem(Llearn().motionDeniedPractice, true);
          startPracticeSession('find_direction', practiceState.difficulty);
        });
      }
    }
    if (practiceState.phase !== 'awaiting_permission') {
      attachIndoorOrientationListeners();
      launchReadyOrAttempt();
    }
    return true;
  }

  function startPracticeAttempt(opts = {}) {
    stopLearningSound({ clearWatchdog: true });
    const LL = Llearn();
    const cfg = HljodleitRules.getPracticeDifficultyConfig(practiceState.difficulty);
    const exId = practiceState.exerciseId;
    const actionsEl = $('learningExActions');
    if (actionsEl) actionsEl.innerHTML = '';
    if ($('learningExDoneWrap')) $('learningExDoneWrap').classList.add('hidden');
    if ($('learningExControlsWrap')) $('learningExControlsWrap').classList.remove('hidden');

    // Preserve cumulative physical displacement across consecutive attempts unless explicitly confirmed at safe origin
    if (opts.originConfirmed) {
      practiceState.physicalPos = { x: 0, y: 0 };
    }
    const curX = opts.originConfirmed ? 0 : (Number.isFinite(practiceState.physicalPos.x) ? practiceState.physicalPos.x : 0);
    const curY = opts.originConfirmed ? 0 : (Number.isFinite(practiceState.physicalPos.y) ? practiceState.physicalPos.y : 0);
    const refHeading = normalizeDeg(Number.isFinite(practiceState.practicePlayer.heading) ? practiceState.practicePlayer.heading : state.player.heading);

    // Check remaining physical clearance before starting a walking exercise from a displaced position
    const displacedM = Math.hypot(curX, curY);
    if (!opts.originConfirmed && displacedM > 0.4 && (exId === 'walk_to_sound' || exId === 'practice_adventure' || exId === 'find_home')) {
      const remSpace = getRemainingPracticeSpaceM(curX, curY);
      if (remSpace < getPracticeBoundaryMarginM() + 0.9 || isPracticeNearBoundary(curX, curY) || isPracticeOutOfBounds(curX, curY)) {
        practiceState.physicalPos = { x: curX, y: curY };
        practiceState.practicePlayer = { x: curX, y: curY, heading: refHeading };
        showPracticeSafeOriginPrompt();
        return;
      }
    }

    practiceState.phase = 'active';
    practiceState.paused = false;
    practiceState.pausedFromHidden = false;
    practiceState.attempts++;
    practiceState.alignedSinceMs = 0;
    practiceState.accumTurnDeg = 0;
    practiceState.lastHeadingDeg = refHeading;
    practiceState.stepCount = 0;
    practiceState.startingHeadingDeg = refHeading;
    practiceState.practicePlayer = { x: curX, y: curY, heading: refHeading };
    practiceState.boundaryWarned = false;
    practiceState.boundarySuspended = false;
    practiceState.loopCycles = 0;
    practiceState.audioReady = false;
    practiceState.audioReadyAttemptToken = -1;
    practiceState.audioFailed = false;
    practiceState.audioFailureReason = null;
    practiceState.memoryReady = true;
    practiceState.nearFarReady = true;
    practiceState.lastHomePanner = null;
    syncLearningLabels();

    if (exId === 'find_direction') {
      const dirMap = { left: -90, right: 90, ahead: 0, behind: 180, front_left: -45, front_right: 45 };
      const labelMap = { left: LL.dirLeft, right: LL.dirRight, ahead: LL.dirAhead, behind: LL.dirBehind, front_left: LL.dirFrontLeft, front_right: LL.dirFrontRight };
      const pool = cfg.dirPool;
      const chosen = pickPracticeChoice('find_direction', pool);
      practiceState.targetDirKey = chosen;
      practiceState.targetDirectionDeg = normalizeDeg(refHeading + dirMap[chosen]);
      practiceState.currentInstruction = LL.skills.find_direction.desc;
      if (actionsEl) {
        pool.forEach((dk) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'small';
          btn.setAttribute('data-practice-answer', '1');
          btn.disabled = true;
          btn.textContent = labelMap[dk] || dk;
          btn.addEventListener('click', () => evaluatePracticeAttempt({ selectedDir: dk }));
          actionsEl.appendChild(btn);
        });
      }
      const mySess = practiceState.sessionId;
      const myAttempt = practiceState.attemptToken;
      playCreatureSpatialPreview(getPracticeCreatureId(), {
        distM: 2.2,
        relDeg: dirMap[chosen],
        keepTimers: true,
        requireActive: true,
        silentFallback: true,
        onStarted: () => markPracticeAudioStarted(mySess, myAttempt),
        onError: (r) => enterPracticeAudioRecovery(r, mySess, myAttempt)
      });
    } else if (exId === 'turn_to_sound') {
      const pool = practiceState.difficulty === 'learn' ? [-90, 90] : [-120, -75, 75, 120];
      const offset = pickPracticeChoice('turn_to_sound', pool);
      practiceState.targetDirectionDeg = normalizeDeg(refHeading + offset);
      if (practiceState.selectedCreatureId) {
        const chosenC = CREATURES.find((c) => c.id === practiceState.selectedCreatureId);
        practiceState.currentInstruction = chosenC ? LL.creaturePracticeIntro(chosenC.names[state.lang]) : LL.skills.turn_to_sound.desc;
      } else {
        practiceState.currentInstruction = LL.skills.turn_to_sound.desc;
      }
      playPracticeLoopSound();
    } else if (exId === 'clock_directions') {
      const clock = pickPracticeChoice('clock_directions', cfg.clockPool);
      practiceState.targetClock = clock;
      const relDeg = clock === 12 ? 0 : (clock * 30 <= 180 ? clock * 30 : clock * 30 - 360);
      practiceState.targetDirectionDeg = normalizeDeg(refHeading + relDeg);
      practiceState.currentInstruction = `${t().oclock(clock)}. ${LL.skills.clock_directions.desc}`;
      if (actionsEl) {
        const btnIntro = document.createElement('button');
        btnIntro.type = 'button';
        btnIntro.id = 'btnExClockIntro';
        btnIntro.className = 'small';
        btnIntro.textContent = LL.clockIntroBtn;
        btnIntro.addEventListener('click', () => speakSystem(LL.clockIntroText, true));
        actionsEl.appendChild(btnIntro);
      }
      playPracticeLoopSound();
    } else if (exId === 'near_far') {
      const closeFirst = pickPracticeChoice('near_far', [true, false]);
      const pair = practiceState.difficulty === 'challenge' ? [1.8, 4.8] : [1.4, 7.5];
      practiceState.nearFarDists = closeFirst ? [pair[0], pair[1]] : [pair[1], pair[0]];
      practiceState.nearFarReady = false;
      practiceState.currentInstruction = LL.nearPrompt;
      if (actionsEl) {
        [LL.nearFirst, LL.nearSecond].forEach((lbl, idx) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'small';
          btn.textContent = lbl;
          btn.addEventListener('click', () => evaluatePracticeAttempt({ nearChoiceIdx: idx }));
          actionsEl.appendChild(btn);
        });
        const btnExplain = document.createElement('button');
        btnExplain.type = 'button';
        btnExplain.className = 'small';
        btnExplain.textContent = LL.quizExplain;
        btnExplain.addEventListener('click', () => speakSystem(LL.nearExplain, true));
        actionsEl.appendChild(btnExplain);
      }
      playNearFarComparison();
    } else if (exId === 'walk_to_sound') {
      const maxSpace = getRemainingPracticeSpaceM(curX, curY);
      const dist = Math.max(1.2, Math.min(2.2, maxSpace * 0.68));
      practiceState.targetDistanceM = dist;
      const angleOff = pickPracticeChoice('walk_to_sound', [0, -30, 30]);
      const targetHeading = normalizeDeg(refHeading + angleOff);
      practiceState.targetDirectionDeg = targetHeading;
      const rad = (targetHeading * Math.PI) / 180;
      practiceState.practiceTargets = [{ id: 'cricket', x: curX + Math.sin(rad) * dist, y: curY + Math.cos(rad) * dist }];
      practiceState.currentInstruction = LL.skills.walk_to_sound.desc;
      if (actionsEl) {
        const btnGreet = document.createElement('button');
        btnGreet.type = 'button';
        btnGreet.className = 'small primary';
        btnGreet.textContent = LL.exConfirm;
        btnGreet.addEventListener('click', () => evaluatePracticeAttempt({ confirmArrival: true }));
        actionsEl.appendChild(btnGreet);
      }
      playPracticeLoopSound();
      schedulePracticeSensorWatchdog();
    } else if (exId === 'find_home') {
      practiceState.practiceHome = { x: 0, y: 0 };
      const remOut = getRemainingPracticeSpaceM(curX, curY) - getPracticeBoundaryMarginM() - 0.25;
      practiceState.findHomeOutDistM = Math.max(1.0, Math.min(1.25, remOut > 1.0 ? remOut : 1.0));
      const alreadyOut = Math.hypot(curX, curY) >= practiceState.findHomeOutDistM;
      practiceState.phase = alreadyOut ? 'return_home' : 'walk_out';
      practiceState.currentInstruction = alreadyOut ? LL.findHomeStage3Return : LL.findHomeStage1;
      if (actionsEl) {
        const btnConfirm = document.createElement('button');
        btnConfirm.type = 'button';
        btnConfirm.className = 'small primary';
        btnConfirm.textContent = LL.exConfirm;
        btnConfirm.addEventListener('click', () => evaluatePracticeAttempt({ confirmHome: true }));
        actionsEl.appendChild(btnConfirm);
      }
      playPracticeLoopSound();
      schedulePracticeSensorWatchdog();
    } else if (exId === 'spatial_memory') {
      const pool = practiceState.difficulty === 'learn' ? [-75, 75] : [-110, -65, 65, 110];
      const offset = pickPracticeChoice('spatial_memory', pool);
      practiceState.targetDirectionDeg = normalizeDeg(refHeading + offset);
      practiceState.phase = 'memorize';
      practiceState.memoryReady = false;
      practiceState.currentInstruction = LL.skills.spatial_memory.desc;
      if (actionsEl) {
        const btnConfirm = document.createElement('button');
        btnConfirm.type = 'button';
        btnConfirm.className = 'small primary';
        btnConfirm.textContent = LL.exConfirm;
        btnConfirm.addEventListener('click', () => evaluatePracticeAttempt({ confirmMemory: true }));
        actionsEl.appendChild(btnConfirm);
      }
      playSpatialMemoryCue(offset, cfg.memoryDelayMs || 1200);
    } else if (exId === 'selective_listening') {
      const targetOff = pickPracticeChoice('selective_listening', [-75, 75, -110, 110]);
      practiceState.targetDirectionDeg = normalizeDeg(refHeading + targetOff);
      const nDistractors = Math.max(1, cfg.distractors || 1);
      practiceState.distractorOffsets = nDistractors >= 2 ? [150, -135] : [180];
      practiceState.practiceTargets = [
        { id: 'cricket', relDeg: targetOff, isTarget: true },
        { id: 'frog', relDeg: -targetOff, isTarget: false }
      ];
      practiceState.currentInstruction = LL.skills.selective_listening.desc;
      if (actionsEl) {
        const btnSolo = document.createElement('button');
        btnSolo.type = 'button';
        btnSolo.className = 'small';
        btnSolo.textContent = LL.exHearTargetOnly;
        btnSolo.addEventListener('click', () => {
          if (!practiceState.active || practiceState.paused || practiceState.boundarySuspended || practiceState.phase === 'done') return;
          // Suspend mixed loop, cancel pending distractors, play complete target, then resume mixed loop after 400ms gap
          practiceState.loopToken++;
          const myToken = practiceState.loopToken;
          stopLearningSound();
          const obj = getCurrentPracticeObjective();
          const resumeMixed = () => {
            scheduleLearningTimer(() => {
              if (!practiceState.active || practiceState.paused || practiceState.boundarySuspended || practiceState.phase === 'done') return;
              if (practiceState.loopToken !== myToken) return;
              playPracticeLoopSound();
            }, 400);
          };
          const mySess = practiceState.sessionId;
          const myAttempt = practiceState.attemptToken;
          playCreatureSpatialPreview('cricket', {
            distM: 2.2,
            relDeg: obj.relDeg,
            keepTimers: true,
            requireActive: true,
            silentFallback: true,
            onStarted: () => markPracticeAudioStarted(mySess, myAttempt),
            onEnded: resumeMixed,
            onError: (r) => enterPracticeAudioRecovery(r, mySess, myAttempt)
          });
        });
        actionsEl.appendChild(btnSolo);
      }
      playPracticeLoopSound();
    } else if (exId === 'movement_practice') {
      const remStepsSpace = getRemainingPracticeSpaceM(curX, curY);
      const canWalkSteps = remStepsSpace >= (3 * (state.strideM || 0.52) + getPracticeBoundaryMarginM());
      const modes = [
        { id: 'steps', label: LL.mvStepsLabel, targetSteps: 3, targetDeg: 0, requiresWalking: true },
        { id: 'turn_left', label: LL.mvTurnLeftLabel, targetSteps: 0, targetDeg: -90, requiresWalking: false },
        { id: 'turn_right', label: LL.mvTurnRightLabel, targetSteps: 0, targetDeg: 90, requiresWalking: false },
        { id: 'turn_180', label: LL.mvTurn180Label, targetSteps: 0, targetDeg: 180, requiresWalking: false }
      ];
      const autoPool = canWalkSteps ? ['turn_left', 'turn_right', 'turn_180', 'steps'] : ['turn_left', 'turn_right', 'turn_180'];
      const picked = pickPracticeChoice('movement_practice', autoPool);
      const modeObj = modes.find((m) => m.id === picked) || modes[1];
      const applyMvMode = (m, announceChange) => {
        if (practiceState.boundarySuspended || practiceState.phase === 'boundary_recovery') {
          speakSystem(LL.practiceBoundaryPausedSafety, true);
          return false;
        }
        const remNow = getRemainingPracticeSpaceM(practiceState.practicePlayer.x, practiceState.practicePlayer.y);
        if (m.requiresWalking && remNow < (m.targetSteps * (state.strideM || 0.52) + getPracticeBoundaryMarginM())) {
          if (Math.hypot(practiceState.practicePlayer.x, practiceState.practicePlayer.y) > 0.4) {
            showPracticeSafeOriginPrompt();
          } else {
            speakSystem(LL.spaceTooSmall, true);
          }
          return false;
        }
        if (typeof indoorPdr !== 'undefined' && indoorPdr && typeof indoorPdr.clearPendingMotion === 'function') {
          indoorPdr.clearPendingMotion();
        }
        // Preserve cumulative physical (x, y) while resetting challenge counters!
        practiceState.mvType = m.id;
        practiceState.mvLabel = m.label;
        practiceState.mvTargetDeg = m.targetDeg;
        practiceState.mvTargetSteps = m.targetSteps || 3;
        practiceState.accumTurnDeg = 0;
        practiceState.stepCount = 0;
        practiceState.paused = false;
        practiceState.lastHeadingDeg = practiceState.practicePlayer.heading;
        if (announceChange && m.requiresWalking && !practiceState.readiness.verifiedWalk) {
          return startMovementReadinessCheck('movement_practice', true);
        }
        if (announceChange && !m.requiresWalking && !practiceState.readiness.verifiedTurn) {
          return startMovementReadinessCheck('movement_practice', false);
        }
        practiceState.phase = 'active';
        practiceState.currentInstruction = `${m.label}. ${LL.skills.movement_practice.desc}`;
        if ($('learningExInstruction')) setTextIfChanged($('learningExInstruction'), practiceState.currentInstruction);
        schedulePracticeSensorWatchdog();
        if (announceChange) speakSystem(practiceState.currentInstruction, true);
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
      const maxSpace = getRemainingPracticeSpaceM(curX, curY);
      const dist = Math.max(0.5, Math.min(2.1, maxSpace - getPracticeBoundaryMarginM() - 0.15));
      practiceState.adventureStage = 0;
      practiceState.adventureGreetDistM = 0;
      practiceState.adventureGreetSteps = 0;
      practiceState.practiceHome = { x: 0, y: 0 };
      const angleOff = pickPracticeChoice('practice_adventure', [0, -25, 25]);
      const targetHeading = normalizeDeg(refHeading + angleOff);
      const rad = (targetHeading * Math.PI) / 180;
      practiceState.targetDirectionDeg = targetHeading;
      practiceState.practiceTargets = [{ id: 'cricket', x: curX + Math.sin(rad) * dist, y: curY + Math.cos(rad) * dist }];
      practiceState.currentInstruction = LL.skills.practice_adventure.desc;
      if (actionsEl) {
        const btnGreet = document.createElement('button');
        btnGreet.type = 'button';
        btnGreet.className = 'small primary';
        btnGreet.textContent = LL.exConfirm;
        btnGreet.addEventListener('click', () => evaluatePracticeAttempt({ confirmAdventure: true }));
        actionsEl.appendChild(btnGreet);
      }
      playPracticeLoopSound();
      schedulePracticeSensorWatchdog();
    }

    // Start exercise-specific sensor monitoring for all sensor-dependent exercises (turning AND walking).
    const exReq = getPracticeSensorRequirements(exId, practiceState.mvType);
    if (exReq.needsHeading || exReq.needsAccel) {
      schedulePracticeSensorWatchdog();
    } else {
      clearPracticeSensorWatchdog();
    }

    if ($('learningExInstruction')) {
      setTextIfChanged($('learningExInstruction'), practiceState.currentInstruction);
      focusSafely($('learningExInstruction'));
    }
    speakSystem(practiceState.currentInstruction, true);
  }

  function playSpatialMemoryCue(relDeg, delayMs = 1200) {
    stopLearningSound();
    practiceState.phase = 'memorize';
    practiceState.memoryReady = false;
    const mySess = practiceState.sessionId;
    const myAttempt = practiceState.attemptToken;
    const startSilentDelay = () => {
      if (practiceState.sessionId !== mySess || practiceState.attemptToken !== myAttempt) return;
      if (!practiceState.active || practiceState.paused || practiceState.exerciseId !== 'spatial_memory') return;
      scheduleLearningTimer(() => {
        if (practiceState.sessionId !== mySess || practiceState.attemptToken !== myAttempt) return;
        if (!practiceState.active || practiceState.paused || practiceState.exerciseId !== 'spatial_memory') return;
        practiceState.phase = 'recall';
        practiceState.memoryReady = true;
        speakSystem(Llearn().memRecallReady, true);
      }, Math.max(400, delayMs));
    };
    playCreatureSpatialPreview('cricket', {
      distM: 2.2,
      relDeg,
      keepTimers: true,
      requireActive: true,
      silentFallback: true,
      onStarted: () => markPracticeAudioStarted(mySess, myAttempt),
      onEnded: startSilentDelay,
      onError: (r) => {
        // Missing/failed audio must never silently auto-complete or enter recall without a playable cue
        practiceState.memoryReady = false;
        enterPracticeAudioRecovery(r, mySess, myAttempt);
      }
    });
  }

  function playNearFarComparison() {
    // Cancel any previous comparison timer so repeated Replay never accumulates delayed second sounds
    stopLearningSound();
    practiceState.nearFarReady = false;
    const mySess = practiceState.sessionId;
    const myAttempt = practiceState.attemptToken;
    const [d1, d2] = practiceState.nearFarDists;
    const handleNearFarAudioError = (r) => {
      if (practiceState.sessionId !== mySess || practiceState.attemptToken !== myAttempt) return;
      // Never allow awarding completion after missing or failed comparison audio; offer Retry Sound.
      practiceState.nearFarReady = false;
      enterPracticeAudioRecovery(r, mySess, myAttempt);
    };
    const playSecond = () => {
      if (practiceState.sessionId !== mySess || practiceState.attemptToken !== myAttempt) return;
      if (!practiceState.active || practiceState.paused || practiceState.exerciseId !== 'near_far') return;
      scheduleLearningTimer(() => {
        if (practiceState.sessionId !== mySess || practiceState.attemptToken !== myAttempt) return;
        if (!practiceState.active || practiceState.paused || practiceState.exerciseId !== 'near_far') return;
        playCreatureSpatialPreview('cricket', {
          distM: d2,
          relDeg: 0,
          keepTimers: true,
          requireActive: true,
          silentFallback: true,
          onStarted: () => markPracticeAudioStarted(mySess, myAttempt),
          onEnded: () => {
            if (practiceState.sessionId === mySess && practiceState.attemptToken === myAttempt && practiceState.active && !practiceState.paused) {
              practiceState.nearFarReady = true;
            }
          },
          onError: handleNearFarAudioError
        });
      }, 350);
    };
    playCreatureSpatialPreview('cricket', {
      distM: d1,
      relDeg: 0,
      keepTimers: true,
      requireActive: true,
      silentFallback: true,
      onEnded: playSecond,
      onError: handleNearFarAudioError
    });
  }

  function playPracticeLoopSound() {
    if (!practiceState.active || practiceState.paused || practiceState.phase === 'done' || isPracticeSafetyBlocked() || practiceState.phase === 'readiness') return;
    practiceState.loopCycles = (practiceState.loopCycles || 0) + 1;
    const myToken = practiceState.loopToken;
    const mySess = practiceState.sessionId;
    const myAttempt = practiceState.attemptToken;
    const exId = practiceState.exerciseId;
    const obj = getCurrentPracticeObjective();
    if (exId === 'turn_to_sound' || exId === 'clock_directions') {
      playCreatureSpatialPreview(getPracticeCreatureId(), {
        distM: 2.2,
        relDeg: obj.relDeg,
        silentFallback: true,
        keepTimers: true,
        requireActive: true,
        trackSpec: { mode: 'direction', targetDirDeg: practiceState.targetDirectionDeg, distM: 2.2 },
        onStarted: () => markPracticeAudioStarted(mySess, myAttempt),
        onError: (r) => enterPracticeAudioRecovery(r, mySess, myAttempt)
      });
      scheduleLearningTimer(() => { if (practiceState.loopToken === myToken && !practiceState.audioFailed) playPracticeLoopSound(); }, 1800);
    } else if (exId === 'selective_listening') {
      const targetCreature = getPracticeCreatureId();
      playCreatureSpatialPreview(targetCreature, {
        distM: 2.2,
        relDeg: obj.relDeg,
        silentFallback: true,
        keepTimers: true,
        preserveOtherSources: true,
        requireActive: true,
        trackSpec: { mode: 'direction', targetDirDeg: practiceState.targetDirectionDeg, distM: 2.2 },
        onStarted: () => markPracticeAudioStarted(mySess, myAttempt),
        onError: (r) => enterPracticeAudioRecovery(r, mySess, myAttempt)
      });
      const distOffs = practiceState.distractorOffsets && practiceState.distractorOffsets.length ? practiceState.distractorOffsets : [180];
      const preferredDistractors = ['frog', 'owl', 'cricket'].filter((cid) => cid !== targetCreature && CREATURES.some((c) => c.id === cid));
      const fallbackDistractors = CREATURES.map((c) => c.id).filter((cid) => cid !== targetCreature && !preferredDistractors.includes(cid));
      const distCreatures = preferredDistractors.length ? preferredDistractors : (fallbackDistractors.length ? fallbackDistractors : [targetCreature]);
      distOffs.forEach((off, di) => {
        scheduleLearningTimer(() => {
          if (!practiceState.active || practiceState.paused || practiceState.phase === 'done' || isPracticeSafetyBlocked()) return;
          if (practiceState.loopToken !== myToken) return;
          // Recalculate distractor angle dynamically at playback time using current player heading.
          const liveRelTarget = getCurrentPracticeObjective().relDeg;
          const distRel = ((liveRelTarget + off + 540) % 360) - 180;
          playCreatureSpatialPreview(distCreatures[di % distCreatures.length], {
            distM: 2.5,
            relDeg: distRel,
            silentFallback: true,
            keepTimers: true,
            preserveOtherSources: true,
            requireActive: true,
            trackSpec: { mode: 'distractor', targetDirDeg: practiceState.targetDirectionDeg, offsetDeg: off, distM: 2.5 }
          });
        }, 450 + di * 450);
      });
      scheduleLearningTimer(() => { if (practiceState.loopToken === myToken) playPracticeLoopSound(); }, 2100);
    } else if (exId === 'find_home') {
      if (practiceState.phase === 'return_home') {
        playPracticeHomeSpatialBeacon(false);
      } else if (getAudioCtx() && getSfxBus()) {
        const panner = new HeadShadowPanner(getAudioCtx(), getSfxBus(), getReverbBus());
        panner._practiceTrack = { mode: 'home', isPortal: false };
        panner.update(Math.max(0.5, obj.distM), obj.relDeg, 8, getChkHeadShadow() ? getChkHeadShadow().checked : true, true);
        practiceState.activePanners.push(panner);
        schedulePannerCleanup(panner, 1700);
        practiceState.lastHomePanner = { isPortal: false, distM: Math.round(obj.distM * 100) / 100, relDeg: Math.round(obj.relDeg * 10) / 10, leftGain: panner.leftGain.gain.value, rightGain: panner.rightGain.gain.value };
        learningSounds.playHomeBrookPulse(panner.input);
      }
      scheduleLearningTimer(() => { if (practiceState.loopToken === myToken) playPracticeLoopSound(); }, 1800);
    } else if (exId === 'walk_to_sound' || exId === 'practice_adventure') {
      if (exId === 'practice_adventure' && practiceState.adventureStage >= 2) {
        playPracticeHomeSpatialBeacon(true);
      } else if (obj.position) {
        playCreatureSpatialPreview(obj.creatureId || 'cricket', {
          distM: Math.max(0.5, obj.distM),
          relDeg: obj.relDeg,
          silentFallback: true,
          keepTimers: true,
          requireActive: true,
          trackSpec: { mode: 'target', targetPos: obj.position, distM: Math.max(0.5, obj.distM) },
          onStarted: () => markPracticeAudioStarted(mySess, myAttempt),
          onError: (r) => enterPracticeAudioRecovery(r, mySess, myAttempt)
        });
      }
      scheduleLearningTimer(() => { if (practiceState.loopToken === myToken && !practiceState.audioFailed) playPracticeLoopSound(); }, 1700);
    }
  }

  function evaluatePracticeAlignmentHold(now) {
    const exId = practiceState.exerciseId;
    if (exId !== 'turn_to_sound' && exId !== 'clock_directions' && exId !== 'selective_listening') return false;
    if (!practiceState.active || practiceState.paused || isPracticeSafetyBlocked() || !isPracticeAudioReady() || practiceState.phase === 'done' || practiceState.phase === 'readiness' || document.hidden) {
      practiceState.alignedSinceMs = 0;
      clearPracticeHoldTimer();
      return false;
    }
    const cfg = HljodleitRules.getPracticeDifficultyConfig(practiceState.difficulty);
    const err = HljodleitRules.evaluateAngularErrorDeg(practiceState.practicePlayer.heading, practiceState.targetDirectionDeg);
    if (err.absDeg <= cfg.turnTolDeg) {
      if (!practiceState.alignedSinceMs) {
        practiceState.alignedSinceMs = now;
        learningSounds.playAlignmentChime();
        clearPracticeHoldTimer();
        const mySess = practiceState.sessionId;
        const myAttempt = practiceState.attemptToken;
        practiceState.holdTimerId = schedTimeout(() => {
          practiceState.holdTimerId = null;
          if (practiceState.sessionId !== mySess || practiceState.attemptToken !== myAttempt) return;
          if (!practiceState.active || practiceState.paused || practiceState.boundarySuspended || practiceState.phase === 'done' || document.hidden) return;
          const nowCheck = nowPerf();
          // Require a functioning recent heading stream (stationary valid gyro or orientation updates within 2.5s)
          const lastHeadAt = practiceState.lastValidHeadingAt || practiceState.lastSensorPacketAt;
          if (lastHeadAt <= 0 || nowCheck - lastHeadAt > 2500) return;
          const curErr = HljodleitRules.evaluateAngularErrorDeg(practiceState.practicePlayer.heading, practiceState.targetDirectionDeg);
          if (curErr.absDeg <= cfg.turnTolDeg && practiceState.alignedSinceMs > 0 && nowCheck - practiceState.alignedSinceMs >= cfg.holdMs) {
            completePracticeSession({ angleErrDeg: Math.round(curErr.absDeg) });
          }
        }, cfg.holdMs + 20);
      } else if (now - practiceState.alignedSinceMs >= cfg.holdMs) {
        const lastHeadAt = practiceState.lastValidHeadingAt || practiceState.lastSensorPacketAt;
        if (lastHeadAt > 0 && now - lastHeadAt <= 2500) {
          clearPracticeHoldTimer();
          completePracticeSession({ angleErrDeg: Math.round(err.absDeg) });
          return true;
        }
      }
    } else {
      practiceState.alignedSinceMs = 0;
      clearPracticeHoldTimer();
    }
    return false;
  }

  function checkPracticeBoundaryAfterStep() {
    const LL = Llearn();
    const homeDir = getDirectionToPracticeHome();
    if (isPracticeOutOfBounds(practiceState.practicePlayer.x, practiceState.practicePlayer.y)) {
      learningSounds.playBoundaryRustle();
      practiceState.boundaryWarned = true;
      practiceState.boundarySuspended = true;
      practiceState.paused = true;
      practiceState.phase = 'boundary_recovery';
      practiceState.readiness.active = false;
      practiceState.alignedSinceMs = 0;
      stopLearningSound({ clearWatchdog: true });
      syncLearningLabels();
      const boundaryMsg = LL.practiceBoundaryReached(homeDir.phrase);
      if ($('learningExInstruction')) setTextIfChanged($('learningExInstruction'), boundaryMsg);
      const actionsEl = $('learningExActions');
      if (actionsEl) {
        actionsEl.innerHTML = '';
        const btnSafeRestart = document.createElement('button');
        btnSafeRestart.type = 'button';
        btnSafeRestart.id = 'btnExBoundarySafeRestart';
        btnSafeRestart.className = 'small primary';
        btnSafeRestart.textContent = LL.practiceSafeRestartBtn;
        btnSafeRestart.addEventListener('click', () => {
          practiceState.practiceHome = { x: 0, y: 0 };
          practiceState.physicalPos = { x: 0, y: 0 };
          practiceState.practicePlayer.x = 0;
          practiceState.practicePlayer.y = 0;
          practiceState.boundarySuspended = false;
          practiceState.boundaryWarned = false;
          const req = getPracticeSensorRequirements(practiceState.exerciseId, practiceState.mvType);
          if ((req.needsHeading && !practiceState.readiness.verifiedTurn) || (req.needsAccel && !practiceState.readiness.verifiedWalk)) {
            startMovementReadinessCheck(practiceState.exerciseId, Boolean(req.needsAccel));
          } else {
            startPracticeAttempt({ originConfirmed: true });
          }
        });
        actionsEl.appendChild(btnSafeRestart);
        focusSafely(btnSafeRestart);
      }
      speakSystem(boundaryMsg, true);
      return true;
    }
    if (isPracticeNearBoundary(practiceState.practicePlayer.x, practiceState.practicePlayer.y) && !practiceState.boundaryWarned) {
      learningSounds.playBoundaryRustle();
      practiceState.boundaryWarned = true;
      speakSystem(LL.practiceBoundaryNear(homeDir.phrase), true);
    }
    return false;
  }

  function updatePracticeSession({ headingDeg = null, stepCount = 0, strideM = 0.52, distanceM = null, stepHeadingDeg = null, jump = false, sensorLive = false } = {}) {
    if (!practiceState.active || practiceState.paused || isPracticeSafetyBlocked() || practiceState.phase === 'done' || practiceState.phase === 'awaiting_permission' || practiceState.phase === 'paused_after_permission' || practiceState.phase === 'sensor_interrupted') return;
    const now = nowPerf();
    const cfg = HljodleitRules.getPracticeDifficultyConfig(practiceState.difficulty);
    const exId = practiceState.exerciseId;

    if (typeof headingDeg === 'number' && Number.isFinite(headingDeg)) {
      const prevH = practiceState.lastHeadingDeg !== null ? practiceState.lastHeadingDeg : headingDeg;
      const delta = ((headingDeg - prevH + 540) % 360) - 180;
      practiceState.lastHeadingDeg = headingDeg;
      practiceState.practicePlayer.heading = headingDeg;
      updateActivePracticePanners();
      if (Math.abs(delta) <= 120) {
        practiceState.accumTurnDeg += delta;
      }

      // Handle interactive movement readiness check steps
      if (practiceState.phase === 'readiness' && practiceState.readiness.active) {
        const rd = practiceState.readiness;
        const LL = Llearn();
        if (Math.abs(delta) <= 120) {
          rd.accumTurnDeg += delta;
          if (Math.abs(delta) >= 5 && (rd.step === 'turn_right' || rd.step === 'turn_back')) {
            rd.lastProgressAt = now;
          }
        }
        if (rd.step === 'turn_right' && rd.accumTurnDeg >= 35) {
          rd.step = 'turn_back';
          learningSounds.playAlignmentChime();
          const msg = `${LL.readinessTurnGood} ${LL.readinessTurnBack}`;
          practiceState.currentInstruction = msg;
          if ($('learningExInstruction')) setTextIfChanged($('learningExInstruction'), msg);
          speakSystem(msg, true);
          scheduleReadinessProgressTimer();
          return;
        }
        if (rd.step === 'turn_back') {
          const backErr = HljodleitRules.evaluateAngularErrorDeg(headingDeg, rd.startHeadingDeg).absDeg;
          if (backErr <= 25) {
            rd.verifiedTurn = true;
            learningSounds.playAlignmentChime();
            if (!rd.needsWalk) {
              rd.active = false;
              clearReadinessProgressTimer();
              speakSystem(LL.readinessTurnReady, true);
              startPracticeAttempt();
              return;
            }
            rd.step = 'walk_steps';
            practiceState.currentInstruction = LL.readinessWalkSteps;
            if ($('learningExInstruction')) setTextIfChanged($('learningExInstruction'), LL.readinessWalkSteps);
            speakSystem(LL.readinessWalkSteps, true);
            scheduleReadinessProgressTimer();
            return;
          }
        }
        return;
      }

      if (exId === 'movement_practice' && practiceState.mvTargetDeg !== 0) {
        const ev = HljodleitRules.evaluatePracticeTurn(practiceState.accumTurnDeg, practiceState.mvTargetDeg, cfg.turnTolDeg);
        if (ev.matched) {
          learningSounds.playMovementStepNote(2);
          completePracticeSession({ angleErrDeg: ev.errorDeg });
          return;
        }
      }
    }

    // Evaluate alignment hold independently of heading changes (so stationary valid packets complete the hold cleanly!)
    if (sensorLive || (typeof headingDeg === 'number' && Number.isFinite(headingDeg))) {
      if (evaluatePracticeAlignmentHold(now)) return;
    }

    if (stepCount > 0) {
      practiceState.stepCount += stepCount;
      const useHeading = (typeof stepHeadingDeg === 'number' && Number.isFinite(stepHeadingDeg))
        ? stepHeadingDeg
        : practiceState.practicePlayer.heading;
      const rad = (useHeading * Math.PI) / 180;
      // Engine strideM/distanceM already represents TOTAL distance for this committed event (never multiply by stepCount).
      const distMoved = (typeof distanceM === 'number' && Number.isFinite(distanceM) && distanceM > 0) ? distanceM : strideM;
      practiceState.practicePlayer.x += Math.sin(rad) * distMoved;
      practiceState.practicePlayer.y += Math.cos(rad) * distMoved;
      practiceState.physicalPos.x = practiceState.practicePlayer.x;
      practiceState.physicalPos.y = practiceState.practicePlayer.y;
      updateActivePracticePanners();

      // SAF-003 & SKL-005: Always enforce physical boundary safety on EVERY step, including during readiness walking!
      if (checkPracticeBoundaryAfterStep()) {
        return;
      }

      if (practiceState.phase === 'readiness' && practiceState.readiness.active && practiceState.readiness.step === 'walk_steps') {
        const rd = practiceState.readiness;
        const LL = Llearn();
        rd.steps += stepCount;
        rd.lastProgressAt = now;
        learningSounds.playMovementStepNote(Math.min(2, rd.steps));
        if (rd.steps >= 2) {
          rd.verifiedWalk = true;
          rd.active = false;
          clearReadinessProgressTimer();
          speakSystem(LL.readinessStepsGood, true);
          startPracticeAttempt();
        }
        return;
      }

      if (exId === 'movement_practice' && practiceState.mvType === 'steps') {
        learningSounds.playMovementStepNote(Math.min(5, practiceState.stepCount));
        if (practiceState.stepCount >= practiceState.mvTargetSteps) {
          completePracticeSession({ steps: practiceState.stepCount });
          return;
        }
      } else if (exId === 'walk_to_sound') {
        if (!isPracticeAudioReady()) return;
        const obj = getCurrentPracticeObjective();
        if (obj.canComplete) {
          learningSounds.playNearExcitementChirp();
          completePracticeSession({ steps: practiceState.stepCount });
          return;
        }
      } else if (exId === 'find_home') {
        const dHome = Math.hypot(practiceState.practicePlayer.x - practiceState.practiceHome.x, practiceState.practicePlayer.y - practiceState.practiceHome.y);
        const outTarget = practiceState.findHomeOutDistM || 1.2;
        if (practiceState.phase === 'walk_out') {
          learningSounds.playMovementStepNote(Math.min(4, practiceState.stepCount));
          if (dHome >= outTarget) {
            practiceState.phase = 'return_home';
            const LL = Llearn();
            practiceState.currentInstruction = LL.findHomeStage3Return;
            if ($('learningExInstruction')) setTextIfChanged($('learningExInstruction'), LL.findHomeStage3Return);
            speakSystem(LL.findHomeStage3Return, true);
            playPracticeHomeSpatialBeacon(false);
          }
        } else if (practiceState.phase === 'return_home' && dHome <= getPracticeHomeRadiusM()) {
          learningSounds.playHomeCheckInChime();
          completePracticeSession({ steps: practiceState.stepCount });
          return;
        }
      } else if (exId === 'practice_adventure') {
        const obj = getCurrentPracticeObjective();
        if (practiceState.adventureStage < 2 && isPracticeAudioReady() && obj.canComplete) {
          practiceState.adventureStage = 2;
          practiceState.adventureGreetDistM = Math.hypot(practiceState.practicePlayer.x - practiceState.practiceHome.x, practiceState.practicePlayer.y - practiceState.practiceHome.y);
          practiceState.adventureGreetSteps = practiceState.stepCount;
          learningSounds.playCelebrationFanfare();
          speakSystem(Llearn().advFoundNowHome, true);
          playPracticeHomeSpatialBeacon(true);
        } else if (practiceState.adventureStage >= 2 && obj.canComplete) {
          learningSounds.playFairytalePortalOpenFanfare();
          completePracticeSession({ steps: practiceState.stepCount });
          return;
        }
      }
    }
    if (jump && exId === 'movement_practice' && practiceState.mvType === 'jump' && !(getChkCalmMode() && getChkCalmMode().checked)) {
      learningSounds.playMovementStepNote(3);
      completePracticeSession({});
    }
  }

  function evaluatePracticeAttempt(input = {}) {
    if (!isPracticeActionAllowed('answer')) return false;
    const LL = Llearn();
    const cfg = HljodleitRules.getPracticeDifficultyConfig(practiceState.difficulty);
    const obj = getCurrentPracticeObjective();
    if (practiceState.exerciseId === 'find_direction' && input.selectedDir) {
      if (!isPracticeAudioReady()) {
        speakSystem(practiceState.audioFailed ? (LL.nearAudioFailed || LL.audioMissingFallback) : LL.quizWaitSound, true);
        return false;
      }
      if (input.selectedDir === practiceState.targetDirKey) {
        learningSounds.playAlignmentChime();
        completePracticeSession({ angleErrDeg: 0 });
        return true;
      }
      practiceState.hintsUsed++;
      const labelMap = { left: LL.dirLeft, right: LL.dirRight, ahead: LL.dirAhead, behind: LL.dirBehind, front_left: LL.dirFrontLeft, front_right: LL.dirFrontRight };
      const chosenLabel = labelMap[input.selectedDir] || input.selectedDir;
      speakSystem(LL.findDirWrong(chosenLabel, directionPhrase(obj.relDeg)), true);
      const mySess = practiceState.sessionId;
      const myAttempt = practiceState.attemptToken;
      playCreatureSpatialPreview(getPracticeCreatureId(), {
        distM: 2.2,
        relDeg: obj.relDeg,
        keepTimers: true,
        requireActive: true,
        silentFallback: true,
        onStarted: () => markPracticeAudioStarted(mySess, myAttempt),
        onError: (r) => enterPracticeAudioRecovery(r, mySess, myAttempt)
      });
      return false;
    }
    if (practiceState.exerciseId === 'near_far' && typeof input.nearChoiceIdx === 'number') {
      if (!practiceState.nearFarReady || !isPracticeAudioReady()) {
        speakSystem(practiceState.audioFailed ? (LL.nearAudioFailed || LL.audioMissingFallback) : LL.nearWaitBoth, true);
        return false;
      }
      const res = HljodleitRules.evaluateNearFarChoice(input.nearChoiceIdx, practiceState.nearFarDists[0], practiceState.nearFarDists[1]);
      if (res.correct) {
        completePracticeSession({ feedbackText: LL.nearCorrect });
        return true;
      }
      practiceState.hintsUsed++;
      speakSystem(LL.nearWrong, true);
      scheduleLearningTimer(() => playNearFarComparison(), 1000);
      return false;
    }
    if (practiceState.exerciseId === 'spatial_memory' && input.confirmMemory) {
      if (practiceState.phase !== 'recall' || !practiceState.memoryReady) {
        speakSystem(LL.memWaitListen, true);
        return false;
      }
      const err = HljodleitRules.evaluateAngularErrorDeg(practiceState.practicePlayer.heading, practiceState.targetDirectionDeg);
      const roundedErr = Math.round(err.absDeg);
      const side = err.signedDeg < 0 ? LL.sideLeft : LL.sideRight;
      if (err.absDeg <= cfg.turnTolDeg) {
        const feedbackMsg = LL.memFeedbackClose(roundedErr);
        completePracticeSession({ angleErrDeg: roundedErr, feedbackText: feedbackMsg });
        return true;
      }
      // Record an uncompleted attempt without marking mastered; give supportive feedback and allow retry
      storage.recordPracticeResult('spatial_memory', {
        completed: false,
        hintsUsed: practiceState.hintsUsed,
        difficulty: practiceState.difficulty,
        angleErrDeg: roundedErr
      });
      speakSystem(LL.memTryAgain(roundedErr, side), true);
      return false;
    }
    if (practiceState.exerciseId === 'walk_to_sound' && input.confirmArrival) {
      if (!isPracticeAudioReady()) {
        speakSystem(practiceState.audioFailed ? (LL.nearAudioFailed || LL.audioMissingFallback) : LL.quizWaitSound, true);
        return false;
      }
      if (!obj.canComplete) {
        speakSystem(obj.hintText, true);
        return false;
      }
      learningSounds.playNearExcitementChirp();
      completePracticeSession({ steps: practiceState.stepCount });
      return true;
    }
    if (practiceState.exerciseId === 'find_home' && input.confirmHome) {
      if (!obj.canComplete) {
        speakSystem(obj.hintText, true);
        return false;
      }
      learningSounds.playHomeCheckInChime();
      completePracticeSession({ steps: practiceState.stepCount });
      return true;
    }
    if (practiceState.exerciseId === 'practice_adventure' && input.confirmAdventure) {
      if (practiceState.adventureStage < 2) {
        if (!isPracticeAudioReady()) {
          speakSystem(practiceState.audioFailed ? (LL.nearAudioFailed || LL.audioMissingFallback) : LL.quizWaitSound, true);
          return false;
        }
        if (!obj.canComplete) {
          speakSystem(practiceState.stepCount <= 0 ? LL.advWalkOutFirst : obj.hintText, true);
          return false;
        }
        practiceState.adventureStage = 2;
        practiceState.adventureGreetDistM = Math.hypot(practiceState.practicePlayer.x - practiceState.practiceHome.x, practiceState.practicePlayer.y - practiceState.practiceHome.y);
        practiceState.adventureGreetSteps = practiceState.stepCount;
        learningSounds.playCelebrationFanfare();
        speakSystem(LL.advFoundNowHome, true);
        playPracticeHomeSpatialBeacon(true);
        return false;
      }
      if (!obj.canComplete) {
        speakSystem(LL.advReturnCloser(directionPhrase(obj.relDeg)), true);
        return false;
      }
      learningSounds.playFairytalePortalOpenFanfare();
      completePracticeSession({ steps: practiceState.stepCount });
      return true;
    }
    return false;
  }

  function repeatPracticeInstruction() {
    if (!practiceState.active) return;
    if (practiceState.boundarySuspended || practiceState.phase === 'boundary_recovery') {
      speakSystem(Llearn().practiceBoundaryPausedSafety, true);
      return;
    }
    if (practiceState.phase === 'need_safe_origin') {
      speakSystem(Llearn().practiceNeedSafeOrigin, true);
      return;
    }
    if (practiceState.phase === 'sensor_interrupted') {
      speakSystem(Llearn().practiceSensorsInterrupted, true);
      return;
    }
    if (practiceState.phase === 'awaiting_permission') {
      speakSystem(Llearn().practiceSensorsPending, true);
      return;
    }
    if (practiceState.currentInstruction) speakSystem(practiceState.currentInstruction, true);
  }

  function pausePracticeSession(opts = {}) {
    if (!practiceState.active || practiceState.paused) return;
    practiceState.paused = true;
    practiceState.alignedSinceMs = 0;
    if (opts.fromHidden) practiceState.pausedFromHidden = true;
    stopLearningSound({ clearWatchdog: true });
    if (typeof indoorPdr !== 'undefined' && indoorPdr && typeof indoorPdr.clearPendingMotion === 'function') {
      indoorPdr.clearPendingMotion();
    }
    syncLearningLabels();
  }

  function resumePracticeSession() {
    if (!practiceState.active || !practiceState.paused) return false;
    // Never bypass boundary, safe-origin, or sensor interruption recovery with Resume
    if (practiceState.boundarySuspended || practiceState.phase === 'boundary_recovery') {
      speakSystem(Llearn().practiceBoundaryPausedSafety, true);
      if ($('btnExBoundarySafeRestart')) focusSafely($('btnExBoundarySafeRestart'));
      return false;
    }
    if (practiceState.phase === 'need_safe_origin') {
      speakSystem(Llearn().practiceNeedSafeOrigin, true);
      if ($('btnExConfirmSafeOrigin')) focusSafely($('btnExConfirmSafeOrigin'));
      return false;
    }
    if (practiceState.phase === 'sensor_interrupted') {
      speakSystem(Llearn().practiceSensorsInterrupted, true);
      if ($('btnExSensorRetry')) focusSafely($('btnExSensorRetry'));
      return false;
    }
    ensureAudioRunning();
    if (typeof indoorPdr !== 'undefined' && indoorPdr && typeof indoorPdr.clearPendingMotion === 'function') {
      indoorPdr.clearPendingMotion();
    }
    practiceState.alignedSinceMs = 0;
    const launchResumedReadyOrAttempt = () => {
      const req = getPracticeSensorRequirements(practiceState.exerciseId, practiceState.mvType);
      if (!practiceState.skipReadinessForSession && ((req.needsHeading && !practiceState.readiness.verifiedTurn) || (req.needsAccel && !practiceState.readiness.verifiedWalk))) {
        startMovementReadinessCheck(practiceState.exerciseId, Boolean(req.needsAccel));
      } else {
        startPracticeAttempt();
      }
    };
    // If permission resolved while the app was hidden, complete startup cleanly now.
    if (practiceState.phase === 'paused_after_permission' || practiceState.permissionGrantedWhileHidden) {
      practiceState.permissionGrantedWhileHidden = false;
      practiceState.paused = false;
      practiceState.pausedFromHidden = false;
      attachIndoorOrientationListeners();
      launchResumedReadyOrAttempt();
      return true;
    }
    if (practiceState.phase === 'awaiting_permission') {
      if (state.permissions.motion === 'granted' && state.permissions.orientation === 'granted') {
        practiceState.paused = false;
        practiceState.pausedFromHidden = false;
        attachIndoorOrientationListeners();
        launchResumedReadyOrAttempt();
        return true;
      }
      startPracticeSession(practiceState.exerciseId, practiceState.difficulty);
      return true;
    }
    practiceState.paused = false;
    practiceState.pausedFromHidden = false;
    practiceState.lastHeadingDeg = practiceState.practicePlayer.heading;
    if (state.lastRawCompassDeg !== null && state.lastRawCompassDeg !== undefined) {
      practiceState.orientOriginDeg = normalizeDeg(state.lastRawCompassDeg - practiceState.practicePlayer.heading);
    }
    syncLearningLabels();
    schedulePracticeSensorWatchdog();
    if (practiceState.phase === 'readiness' && practiceState.readiness.active) {
      scheduleReadinessProgressTimer();
      repeatPracticeInstruction();
      return true;
    }
    if (practiceState.exerciseId === 'spatial_memory' && practiceState.phase === 'memorize') {
      const cfg = HljodleitRules.getPracticeDifficultyConfig(practiceState.difficulty);
      const obj = getCurrentPracticeObjective();
      playSpatialMemoryCue(obj.relDeg, cfg.memoryDelayMs || 1200);
      return true;
    }
    if (practiceState.exerciseId === 'near_far' && !practiceState.nearFarReady) {
      playNearFarComparison();
      return true;
    }
    if (practiceState.exerciseId === 'find_direction' && !isPracticeAudioReady()) {
      const obj = getCurrentPracticeObjective();
      const mySess = practiceState.sessionId;
      const myAttempt = practiceState.attemptToken;
      playCreatureSpatialPreview(getPracticeCreatureId(), {
        distM: 2.2,
        relDeg: obj.relDeg,
        keepTimers: true,
        requireActive: true,
        silentFallback: true,
        onStarted: () => markPracticeAudioStarted(mySess, myAttempt),
        onError: (r) => enterPracticeAudioRecovery(r, mySess, myAttempt)
      });
      return true;
    }
    repeatPracticeInstruction();
    playPracticeLoopSound();
    return true;
  }

  function completePracticeSession(metrics = {}) {
    if (practiceState.phase === 'done') return;
    stopLearningSound({ clearWatchdog: true });
    practiceState.alignedSinceMs = 0;
    practiceState.phase = 'done';
    practiceState.completedAttempts++;
    storage.recordPracticeResult(practiceState.exerciseId, {
      completed: true,
      hintsUsed: practiceState.hintsUsed,
      difficulty: practiceState.difficulty,
      angleErrDeg: metrics.angleErrDeg,
      steps: metrics.steps
    });
    const LL = Llearn();
    const info = LL.skills[practiceState.exerciseId] || { name: practiceState.exerciseId };
    const summary = `${LL.doneTitle} ${info.name}.`;
    const combinedSpoken = metrics.feedbackText ? `${metrics.feedbackText} ${summary}` : summary;
    if ($('learningExActions')) $('learningExActions').innerHTML = '';
    if ($('learningExControlsWrap')) $('learningExControlsWrap').classList.add('hidden');
    if ($('learningExDoneSummary')) setTextIfChanged($('learningExDoneSummary'), combinedSpoken);
    if ($('learningExDoneWrap')) $('learningExDoneWrap').classList.remove('hidden');
    speakSystem(combinedSpoken, true);
    if ($('btnExDoneAgain')) focusSafely($('btnExDoneAgain'));
  }

  function exitPracticeSession(restoreFocus = true) {
    stopLearningSound({ clearWatchdog: true });
    practiceState.sessionId++;
    practiceState.active = false;
    practiceState.paused = false;
    practiceState.open = false;
    practiceState.phase = 'idle';
    // SAF-003: Conservatively carry physical displacement into main indoor state when exiting Learn to Play if displaced.
    if (state.mode === 'indoor' && practiceState.physicalPos && Math.hypot(practiceState.physicalPos.x, practiceState.physicalPos.y) > 0.4) {
      state.player.x = practiceState.physicalPos.x;
      state.player.y = practiceState.physicalPos.y;
    }
    practiceState.alignedSinceMs = 0;
    practiceState.physicalPos = { x: 0, y: 0 };
    practiceState.orientOriginDeg = null;
    practiceState.lastGyroRawCompassDeg = null;
    practiceState.permissionGrantedWhileHidden = false;
    practiceState.readiness.active = false;
    practiceState.readiness.step = 'idle';
    practiceState.skipReadinessForSession = false;
    practiceState.readiness.verifiedTurn = false;
    practiceState.readiness.verifiedWalk = false;
    if (typeof indoorPdr !== 'undefined' && indoorPdr && typeof indoorPdr.clearPendingMotion === 'function') {
      indoorPdr.clearPendingMotion();
      indoorPdr.headingDeg = state.player.heading;
      if (typeof indoorPdr.syncHeadingReference === 'function') indoorPdr.syncHeadingReference();
    }
    const card = $('learningHubCard');
    if (card) card.classList.add('hidden');
    const restoredWelcome = !state.onboardingDone && state.activeTab === 'play';
    if (restoredWelcome) syncWelcomeCard();
    syncModalIsolation();
    flushPendingTutorialActionIfReady();
    if (restoreFocus) {
      const ret = practiceState.returnFocusEl;
      practiceState.returnFocusEl = null;
      if (restoredWelcome && getWelcomeCard() && !getWelcomeCard().classList.contains('hidden')) {
        focusSafely($('welcomeTitle') || getWelcomeCard());
      } else if (ret && isElementFocusableVisible(ret)) focusSafely(ret);
      else restorePlayFocus();
    }
  }

  function openPracticeProgress() {
    stopLearningSound();
    practiceState.active = false;
    syncLearningLabels();
    const LL = Llearn();
    const map = storage.loadPracticeProgress();
    const sum = HljodleitRules.summarizePracticeProgress(map, PRACTICE_EXERCISES);
    const summaryText = sum.triedIds.length === 0
      ? LL.progressEmpty
      : LL.progressSummary(sum.triedIds.length, sum.completedIds.length, sum.totalSkills);
    if ($('learningProgressSummary')) setTextIfChanged($('learningProgressSummary'), summaryText);
    const listEl = $('learningProgressList');
    if (listEl) {
      listEl.innerHTML = '';
      PRACTICE_EXERCISES.forEach((ex) => {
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
    showLearningView('learningViewProgress', LL.progressTitle, '');
  }

  function openWhatDidIHear(idx = 0) {
    if (state.running) setGameRunning(false, false);
    stopLearningSound();
    practiceState.active = false;
    if (!practiceState.open && typeof document !== 'undefined' && document.activeElement && document.activeElement !== document.body) {
      practiceState.returnFocusEl = document.activeElement;
    }
    syncLearningLabels();
    const LL = Llearn();
    if (!soundHistory.length) {
      if ($('learningWhatBody')) setTextIfChanged($('learningWhatBody'), LL.whatEmpty);
      showLearningView('learningViewWhatHeard', LL.whatTitle, '');
      return;
    }
    practiceState.whatIdx = Math.max(0, Math.min(idx, soundHistory.length - 1));
    const entry = soundHistory[practiceState.whatIdx];
    const info = LL.lessons[entry.lessonId] || { title: entry.lessonId, mean: '', action: '' };
    const text = LL.whatIntro(info.title, info.mean);
    if ($('learningWhatBody')) setTextIfChanged($('learningWhatBody'), text);
    showLearningView('learningViewWhatHeard', LL.whatTitle, '');
    speakSystem(text, true);
  }

  // Wire Learning & Practice UI listeners
  if ($('btnLearnToPlay')) $('btnLearnToPlay').addEventListener('click', () => openLearningMenu());
  if ($('btnWhatDidIHear')) $('btnWhatDidIHear').addEventListener('click', () => openWhatDidIHear(0));
  if ($('btnLearningGuidedTut')) $('btnLearningGuidedTut').addEventListener('click', () => {
    if (state.hasStartedOnce && state.tutorialStep === 0 && typeof window.confirm === 'function' && !window.confirm(HELP_CONTENT[state.lang].tutorialWarning)) {
      focusSafely($('btnLearningGuidedTut'));
      return;
    }
    exitPracticeSession(false);
    startTutorial({ skipConfirm: true });
  });
  if ($('btnLearningOpenSounds')) $('btnLearningOpenSounds').addEventListener('click', () => openSoundLibrary());
  if ($('btnLearningOpenSkills')) $('btnLearningOpenSkills').addEventListener('click', () => openSkillsMenu());
  if ($('btnLearningClose')) $('btnLearningClose').addEventListener('click', () => exitPracticeSession(true));
  if ($('btnLearningOpenQuiz')) $('btnLearningOpenQuiz').addEventListener('click', () => openSoundQuiz(0, { fresh: true }));
  if ($('btnLearningSoundCatsBack')) $('btnLearningSoundCatsBack').addEventListener('click', () => openLearningMenu());
  if ($('btnLearningSoundListBack')) $('btnLearningSoundListBack').addEventListener('click', () => openSoundLibrary());
  if ($('btnLessonPlay')) $('btnLessonPlay').addEventListener('click', () => playLearningSound(practiceState.activeLessonId));
  if ($('btnLessonMean')) $('btnLessonMean').addEventListener('click', () => {
    const info = Llearn().lessons[practiceState.activeLessonId];
    if (info && info.mean) speakSystem(info.mean, true);
  });
  if ($('btnLessonWhen')) $('btnLessonWhen').addEventListener('click', () => {
    const info = Llearn().lessons[practiceState.activeLessonId];
    if (info && info.when) speakSystem(info.when, true);
  });
  if ($('btnLessonAction')) $('btnLessonAction').addEventListener('click', () => {
    const info = Llearn().lessons[practiceState.activeLessonId];
    if (info && info.action) speakSystem(info.action, true);
  });
  if ($('btnLessonPractise')) $('btnLessonPractise').addEventListener('click', () => {
    const lesson = SOUND_LESSONS.find((l) => l.id === practiceState.activeLessonId);
    if (lesson && lesson.relatedSkill) {
      startPracticeSession(lesson.relatedSkill, practiceState.difficulty);
    }
  });
  if ($('btnLessonNext')) $('btnLessonNext').addEventListener('click', () => {
    const cat = SOUND_CATEGORIES.find((c) => c.id === practiceState.activeCatId) || SOUND_CATEGORIES[0];
    const ids = cat.lessonIds || [];
    const nextIdx = (ids.indexOf(practiceState.activeLessonId) + 1) % Math.max(1, ids.length);
    if (ids[nextIdx]) openSoundLesson(ids[nextIdx], cat.id);
  });
  if ($('btnLessonBack')) $('btnLessonBack').addEventListener('click', () => {
    if (practiceState.lessonReturnView === 'what_heard') {
      openWhatDidIHear(practiceState.whatIdx);
    } else {
      openSoundCategoryList(practiceState.activeCatId);
    }
  });
  if ($('btnCreatureHearCall')) $('btnCreatureHearCall').addEventListener('click', () => playCreatureSpatialPreview(practiceState.activeCreatureId, { distM: 2.2, relDeg: 0 }));
  if ($('btnCreatureHearNear')) $('btnCreatureHearNear').addEventListener('click', () => playCreatureSpatialPreview(practiceState.activeCreatureId, { distM: 1.2, relDeg: 0 }));
  if ($('btnCreatureHearFar')) $('btnCreatureHearFar').addEventListener('click', () => playCreatureSpatialPreview(practiceState.activeCreatureId, { distM: 8.5, relDeg: 0 }));
  if ($('btnCreatureHearLeft')) $('btnCreatureHearLeft').addEventListener('click', () => playCreatureSpatialPreview(practiceState.activeCreatureId, { distM: 2.2, relDeg: -90 }));
  if ($('btnCreatureHearRight')) $('btnCreatureHearRight').addEventListener('click', () => playCreatureSpatialPreview(practiceState.activeCreatureId, { distM: 2.2, relDeg: 90 }));
  if ($('btnCreatureHearAhead')) $('btnCreatureHearAhead').addEventListener('click', () => playCreatureSpatialPreview(practiceState.activeCreatureId, { distM: 2.2, relDeg: 0 }));
  if ($('btnCreatureHearBehind')) $('btnCreatureHearBehind').addEventListener('click', () => playCreatureSpatialPreview(practiceState.activeCreatureId, { distM: 2.2, relDeg: 180 }));
  if ($('btnCreaturePractise')) $('btnCreaturePractise').addEventListener('click', () => startPracticeSession('turn_to_sound', practiceState.difficulty, { creatureId: practiceState.activeCreatureId }));
  if ($('btnCreatureFact')) $('btnCreatureFact').addEventListener('click', () => {
    const txt = getCreatureFact(practiceState.activeCreatureId, state.lang);
    if (txt) speakSystem(txt, true);
  });
  if ($('btnCreatureBack')) $('btnCreatureBack').addEventListener('click', () => openSoundLibrary());
  if ($('btnQuizNext')) $('btnQuizNext').addEventListener('click', () => {
    openSoundQuiz(practiceState.quizIdx + 1);
  });
  if ($('btnQuizReplay')) $('btnQuizReplay').addEventListener('click', () => {
    const item = practiceState.quizItems[practiceState.quizIdx] || SOUND_QUIZ_ITEMS[practiceState.quizIdx];
    if (item) {
      const mySess = practiceState.sessionId;
      const myIdx = practiceState.quizIdx;
      const p = playLearningSound(item.lessonId);
      if (p && typeof p.then === 'function') {
        p.then((ok) => {
          if (ok !== false && practiceState.sessionId === mySess && practiceState.quizIdx === myIdx) {
            practiceState.quizPlaybackReady = true;
          }
        });
      } else {
        practiceState.quizPlaybackReady = true;
      }
    }
  });
  if ($('btnQuizClue')) $('btnQuizClue').addEventListener('click', () => {
    const item = practiceState.quizItems[practiceState.quizIdx] || SOUND_QUIZ_ITEMS[practiceState.quizIdx];
    const info = item && Llearn().lessons[item.lessonId];
    if (info && info.when) speakSystem(info.when, true);
  });
  if ($('btnQuizExplain')) $('btnQuizExplain').addEventListener('click', () => {
    const item = practiceState.quizItems[practiceState.quizIdx] || SOUND_QUIZ_ITEMS[practiceState.quizIdx];
    const info = item && Llearn().lessons[item.lessonId];
    if (info) speakSystem(`${info.title}. ${info.mean}`, true);
  });
  if ($('btnQuizSkip')) $('btnQuizSkip').addEventListener('click', () => {
    if (practiceState.quizFinished) return;
    if (!practiceState.quizAnswered) {
      practiceState.quizSkipped++;
      practiceState.quizAnswered = true;
      const msg = Llearn().quizSkipped;
      if ($('learningQuizFeedback')) setTextIfChanged($('learningQuizFeedback'), msg);
      if ($('quizNextWrap')) $('quizNextWrap').classList.remove('hidden');
      speakSystem(msg, true);
    } else {
      openSoundQuiz(practiceState.quizIdx + 1);
    }
  });
  if ($('btnQuizFinish')) $('btnQuizFinish').addEventListener('click', () => openSoundLibrary());
  if ($('learningDiffSelect')) $('learningDiffSelect').addEventListener('change', (e) => {
    const v = e.target.value;
    practiceState.difficulty = ['learn', 'practise', 'challenge'].includes(v) ? v : 'learn';
  });
  if ($('btnLearningOpenProgress')) $('btnLearningOpenProgress').addEventListener('click', () => openPracticeProgress());
  if ($('btnLearningSkillsBack')) $('btnLearningSkillsBack').addEventListener('click', () => openLearningMenu());
  if ($('btnExRepeat')) $('btnExRepeat').addEventListener('click', () => repeatPracticeInstruction());
  if ($('btnExReplay')) $('btnExReplay').addEventListener('click', () => {
    if (!practiceState.active) return;
    if (practiceState.phase === 'readiness') {
      repeatPracticeInstruction();
      return;
    }
    if (!isPracticeActionAllowed('replay')) {
      repeatPracticeInstruction();
      return;
    }
    const obj = getCurrentPracticeObjective();
    if (practiceState.exerciseId === 'near_far') {
      playNearFarComparison();
    } else if (practiceState.exerciseId === 'spatial_memory') {
      const cfg = HljodleitRules.getPracticeDifficultyConfig(practiceState.difficulty);
      playSpatialMemoryCue(obj.relDeg, cfg.memoryDelayMs || 1200);
    } else if (obj.objectiveType === 'home' || obj.objectiveType === 'walk_out') {
      playPracticeHomeSpatialBeacon(false);
    } else if (obj.objectiveType === 'portal') {
      playPracticeHomeSpatialBeacon(true);
    } else if (obj.objectiveType === 'movement') {
      repeatPracticeInstruction();
    } else {
      playCreatureSpatialPreview(obj.creatureId || getPracticeCreatureId(), { distM: Math.max(0.5, obj.distM || 2.2), relDeg: obj.relDeg, keepTimers: true, requireActive: true });
    }
  });
  if ($('btnExHint')) $('btnExHint').addEventListener('click', () => {
    if (!practiceState.active) return;
    if (practiceState.phase === 'readiness') {
      speakSystem(getReadinessHintText(), true);
      return;
    }
    if (!isPracticeActionAllowed('hint')) {
      repeatPracticeInstruction();
      return;
    }
    practiceState.hintsUsed++;
    const obj = getCurrentPracticeObjective();
    speakSystem(obj.hintText || Llearn().practiceHintNoDir, true);
  });
  if ($('btnExPause')) $('btnExPause').addEventListener('click', () => {
    if (practiceState.paused) resumePracticeSession();
    else pausePracticeSession();
  });
  if ($('btnExFinish')) $('btnExFinish').addEventListener('click', () => openSkillsMenu());
  if ($('btnExDoneAgain')) $('btnExDoneAgain').addEventListener('click', () => {
    const req = getPracticeSensorRequirements(practiceState.exerciseId, practiceState.mvType);
    if ((req.needsHeading && !practiceState.readiness.verifiedTurn) || (req.needsAccel && !practiceState.readiness.verifiedWalk)) {
      startMovementReadinessCheck(practiceState.exerciseId, Boolean(req.needsAccel));
    } else {
      startPracticeAttempt();
    }
  });
  if ($('btnExDoneNext')) $('btnExDoneNext').addEventListener('click', () => {
    const nextId = HljodleitRules.pickNextRecommendedSkill(storage.loadPracticeProgress(), PRACTICE_EXERCISES);
    startPracticeSession(nextId || 'turn_to_sound', practiceState.difficulty);
  });
  if ($('btnExDoneChoose')) $('btnExDoneChoose').addEventListener('click', () => openSkillsMenu());
  if ($('btnExDoneLearnMenu')) $('btnExDoneLearnMenu').addEventListener('click', () => openLearningMenu());
  if ($('btnExDoneStartGame')) $('btnExDoneStartGame').addEventListener('click', () => { exitPracticeSession(false); setGameRunning(true, false); });
  if ($('btnProgressRead')) $('btnProgressRead').addEventListener('click', () => {
    const el = $('learningProgressSummary');
    if (el && el.textContent) speakSystem(el.textContent, true);
  });
  if ($('btnProgressClear')) $('btnProgressClear').addEventListener('click', () => {
    if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(Llearn().progressClearConfirm)) return;
    storage.clearPracticeProgress();
    openPracticeProgress();
  });
  if ($('btnProgressBack')) $('btnProgressBack').addEventListener('click', () => openSkillsMenu());
  if ($('btnWhatReplay')) $('btnWhatReplay').addEventListener('click', () => {
    const entry = soundHistory[practiceState.whatIdx];
    if (entry) playLearningSound(entry.lessonId);
  });
  if ($('btnWhatAction')) $('btnWhatAction').addEventListener('click', () => {
    const entry = soundHistory[practiceState.whatIdx];
    const info = entry && Llearn().lessons[entry.lessonId];
    if (info && info.action) speakSystem(info.action, true);
  });
  if ($('btnWhatPrev')) $('btnWhatPrev').addEventListener('click', () => {
    if (soundHistory.length > 1) openWhatDidIHear((practiceState.whatIdx + 1) % soundHistory.length);
  });
  if ($('btnWhatLearnMore')) $('btnWhatLearnMore').addEventListener('click', () => {
    const entry = soundHistory[practiceState.whatIdx];
    if (entry) openSoundLesson(entry.lessonId, null, { fromView: 'what_heard' });
    else openSoundLibrary();
  });
  if ($('btnWhatReturn')) $('btnWhatReturn').addEventListener('click', () => exitPracticeSession(true));


    function reset() {
      exitPracticeSession(false);
    }

    function dispose() {
      reset();
    }

    return {
      startPracticeSession,
      startPracticeAttempt,
      playSpatialMemoryCue,
      playNearFarComparison,
      playPracticeLoopSound,
      evaluatePracticeAlignmentHold,
      checkPracticeBoundaryAfterStep,
      updatePracticeSession,
      evaluatePracticeAttempt,
      repeatPracticeInstruction,
      pausePracticeSession,
      resumePracticeSession,
      completePracticeSession,
      exitPracticeSession,
      openPracticeProgress,
      openWhatDidIHear,
      reset,
      dispose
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

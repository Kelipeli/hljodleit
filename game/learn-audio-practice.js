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

  function createLearnAudioPracticeController(deps) {
    if (!deps || typeof deps !== 'object') {
      throw new Error('createLearnAudioPracticeController: deps object is required');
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
      startPracticeSession, startPracticeAttempt, repeatPracticeInstruction,
      pausePracticeSession, resumePracticeSession, exitPracticeSession,
      openPracticeProgress, openWhatDidIHear,
      getAudioCtx, getSfxBus, getReverbBus, getSfxLoadPromise, clearSfxLoadPromise,
      flushPendingTutorialActionIfReady, distancePhrase,
      getChkCalmMode, getChkHeadShadow, getWelcomeCard, getStoryState
    } = deps;

  const practiceState = {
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

  function Llearn() {
    return (t() && t().learning) || I18N.en.learning;
  }

  function schedulePannerCleanup(panner, delayMs = 1700) {
    if (!panner) return;
    const tid = schedTimeout(() => {
      const ti = practiceState.scheduledTimers.indexOf(tid);
      if (ti >= 0) practiceState.scheduledTimers.splice(ti, 1);
      const pi = practiceState.activePanners.indexOf(panner);
      if (pi >= 0) practiceState.activePanners.splice(pi, 1);
      try { panner.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    }, delayMs);
    practiceState.scheduledTimers.push(tid);
  }

  function getPracticeCaptureRadiusM() {
    return 0.85;
  }

  function getPracticeHomeRadiusM() {
    return 0.75;
  }

  function getPracticeBoundaryMarginM() {
    return Math.max(0.45, (state.strideM || 0.52) * 1.1);
  }

  function isPracticeExerciseWalking(exId, mvType = practiceState.mvType) {
    if (exId === 'walk_to_sound' || exId === 'find_home' || exId === 'practice_adventure') return true;
    if (exId === 'movement_practice' && mvType === 'steps') return true;
    return false;
  }

  function getDirectionToPracticeHome() {
    const dx = practiceState.practiceHome.x - practiceState.practicePlayer.x;
    const dy = practiceState.practiceHome.y - practiceState.practicePlayer.y;
    const dist = Math.hypot(dx, dy);
    const rel = dist > 0.05 ? relativeAngleDeg(dx, dy, practiceState.practicePlayer.heading) : 180;
    return { dist, rel, phrase: directionPhrase(rel) };
  }

  function getPracticeCreatureId() {
    if (practiceState.selectedCreatureId && CREATURES.some((c) => c.id === practiceState.selectedCreatureId)) {
      return practiceState.selectedCreatureId;
    }
    return 'cricket';
  }

  function getReadinessHintText() {
    const LL = Llearn();
    const step = practiceState.readiness && practiceState.readiness.step;
    if (step === 'turn_back') return LL.readinessHintTurnBack || LL.readinessTurnBack;
    if (step === 'walk_steps') return LL.readinessHintWalkSteps || LL.readinessWalkSteps;
    return LL.readinessHintTurnRight || LL.readinessTurnRight;
  }

  function isPracticeActionAllowed(action) {
    if (!practiceState.active) return false;
    const phase = practiceState.phase;
    const isActivePlayPhase = phase === 'active' || phase === 'walk_out' || phase === 'return_home' || phase === 'memorize' || phase === 'recall';
    if (action === 'score' || action === 'answer') {
      return Boolean(!practiceState.paused && !isPracticeSafetyBlocked() && isActivePlayPhase);
    }
    if (action === 'replay') {
      return Boolean(!practiceState.paused && !isPracticeSafetyBlocked() && isActivePlayPhase);
    }
    if (action === 'hint') {
      return Boolean(!practiceState.paused && !isPracticeSafetyBlocked() && (isActivePlayPhase || phase === 'readiness'));
    }
    if (action === 'repeat') {
      return true;
    }
    if (action === 'pause') {
      return Boolean(!isPracticeSafetyBlocked() && phase !== 'done' && phase !== 'sensor_interrupted');
    }
    return false;
  }

  function getCurrentPracticeObjective() {
    const LL = Llearn();
    const exId = practiceState.exerciseId;
    const phase = practiceState.phase;
    const player = practiceState.practicePlayer;
    const home = practiceState.practiceHome;
    const heading = player.heading;
    const creatureId = getPracticeCreatureId();

    if (phase === 'readiness') {
      return {
        exerciseId: exId, phase, objectiveType: 'readiness', position: null,
        relDeg: 0, distM: 0, creatureId: null,
        isClose: false, needsMovement: false, canComplete: false,
        hintText: getReadinessHintText()
      };
    }

    if (exId === 'near_far') {
      return {
        exerciseId: exId, phase, objectiveType: 'comparison', position: null,
        relDeg: 0, distM: practiceState.nearFarDists[0] || 1.5, creatureId,
        isClose: false, needsMovement: false, canComplete: true, hintText: LL.nearExplain
      };
    }
    if (exId === 'movement_practice') {
      const isSteps = practiceState.mvType === 'steps';
      const remaining = Math.max(1, (practiceState.mvTargetSteps || 3) - practiceState.stepCount);
      return {
        exerciseId: exId, phase, objectiveType: 'movement', position: null,
        relDeg: isSteps ? 0 : practiceState.mvTargetDeg, distM: 0, creatureId: null,
        isClose: false, needsMovement: isSteps, canComplete: false,
        hintText: isSteps ? LL.mvHintSteps(remaining) : LL.mvHintTurn(practiceState.mvLabel || LL.skills.movement_practice.name)
      };
    }
    if (exId === 'walk_to_sound') {
      const tg = practiceState.practiceTargets[0];
      const dx = tg ? (tg.x - player.x) : 0;
      const dy = tg ? (tg.y - player.y) : 1.5;
      const distM = Math.hypot(dx, dy);
      const relDeg = distM > 0.05 ? relativeAngleDeg(dx, dy, heading) : 0;
      const isClose = distM <= getPracticeCaptureRadiusM();
      return {
        exerciseId: exId, phase, objectiveType: 'target', position: tg ? { x: tg.x, y: tg.y } : null,
        relDeg, distM, creatureId: (tg && tg.id) || creatureId,
        isClose, needsMovement: !isClose, canComplete: practiceState.stepCount > 0 && isClose,
        hintText: `${directionPhrase(relDeg)}, ${distancePhrase(distM)}.`
      };
    }
    if (exId === 'find_home') {
      const dx = home.x - player.x;
      const dy = home.y - player.y;
      const distM = Math.hypot(dx, dy);
      const isReturn = phase === 'return_home';
      const relDeg = distM > 0.05 ? relativeAngleDeg(dx, dy, heading) : 0;
      const isClose = isReturn && distM <= getPracticeHomeRadiusM();
      return {
        exerciseId: exId, phase, objectiveType: isReturn ? 'home' : 'walk_out', position: { x: home.x, y: home.y },
        relDeg, distM, creatureId: null,
        isClose, needsMovement: !isClose, canComplete: isReturn && practiceState.stepCount > 0 && isClose,
        hintText: isReturn ? `${directionPhrase(relDeg)}, ${distancePhrase(distM)}.` : LL.findHomeWalkOutHint
      };
    }
    if (exId === 'practice_adventure') {
      if (practiceState.adventureStage >= 2) {
        const dx = home.x - player.x;
        const dy = home.y - player.y;
        const distM = Math.hypot(dx, dy);
        const relDeg = distM > 0.05 ? relativeAngleDeg(dx, dy, heading) : 0;
        const returnedProgress = practiceState.stepCount > practiceState.adventureGreetSteps &&
          distM <= Math.max(getPracticeHomeRadiusM(), practiceState.adventureGreetDistM - 0.5);
        const isClose = distM <= getPracticeHomeRadiusM();
        return {
          exerciseId: exId, phase: 'return_home', objectiveType: 'portal', position: { x: home.x, y: home.y },
          relDeg, distM, creatureId: null,
          isClose, needsMovement: !isClose, canComplete: isClose && returnedProgress,
          hintText: `${directionPhrase(relDeg)}, ${distancePhrase(distM)}.`
        };
      }
      const tg = practiceState.practiceTargets[0];
      const dx = tg ? (tg.x - player.x) : 0;
      const dy = tg ? (tg.y - player.y) : 1.5;
      const distM = Math.hypot(dx, dy);
      const relDeg = distM > 0.05 ? relativeAngleDeg(dx, dy, heading) : 0;
      const dFromHome = Math.hypot(player.x - home.x, player.y - home.y);
      const isClose = distM <= getPracticeCaptureRadiusM() && dFromHome >= 0.9;
      return {
        exerciseId: exId, phase: isClose ? 'greet_creature' : 'approach_creature', objectiveType: 'target',
        position: tg ? { x: tg.x, y: tg.y } : null,
        relDeg, distM, creatureId: (tg && tg.id) || creatureId,
        isClose, needsMovement: !isClose, canComplete: practiceState.stepCount > 0 && isClose,
        hintText: `${directionPhrase(relDeg)}, ${distancePhrase(distM)}.`
      };
    }
    // Directional stationary exercises: find_direction, turn_to_sound, clock_directions, spatial_memory, selective_listening
    const relDeg = HljodleitRules.evaluateAngularErrorDeg(heading, practiceState.targetDirectionDeg).signedDeg;
    const cfg = HljodleitRules.getPracticeDifficultyConfig(practiceState.difficulty);
    let hintText = directionPhrase(relDeg);
    if (exId === 'spatial_memory' && phase === 'memorize') {
      hintText = LL.memWaitListen;
    } else if (exId === 'turn_to_sound') {
      if (Math.abs(relDeg) <= cfg.turnTolDeg) {
        hintText = LL.turnHintHoldStill;
      } else {
        const initErr = HljodleitRules.evaluateAngularErrorDeg(practiceState.startingHeadingDeg, practiceState.targetDirectionDeg).signedDeg;
        const overshot = (initErr > 0 && relDeg < 0) || (initErr < 0 && relDeg > 0);
        if (overshot) {
          hintText = relDeg < 0 ? LL.turnHintPassedLeft : LL.turnHintPassedRight;
        } else {
          hintText = relDeg > 0 ? LL.turnHintFartherRight : LL.turnHintFartherLeft;
        }
      }
    }
    return {
      exerciseId: exId, phase, objectiveType: 'direction', position: null,
      relDeg, distM: 2.2, creatureId,
      isClose: Math.abs(relDeg) <= cfg.turnTolDeg, needsMovement: false,
      canComplete: exId === 'spatial_memory' ? Boolean(practiceState.memoryReady && phase === 'recall') : true,
      hintText
    };
  }

  function scheduleLearningTimer(fn, ms) {
    const mySess = practiceState.sessionId;
    const tid = schedTimeout(() => {
      const idx = practiceState.scheduledTimers.indexOf(tid);
      if (idx >= 0) practiceState.scheduledTimers.splice(idx, 1);
      if (practiceState.sessionId !== mySess || !practiceState.open) return;
      fn();
    }, ms);
    practiceState.scheduledTimers.push(tid);
    return tid;
  }

  function clearPracticeHoldTimer() {
    if (practiceState.holdTimerId !== null) {
      clearSchedTimeout(practiceState.holdTimerId);
      practiceState.holdTimerId = null;
    }
  }

  function clearPracticeSensorWatchdog() {
    if (practiceState.sensorWatchdogTimerId !== null) {
      clearSchedTimeout(practiceState.sensorWatchdogTimerId);
      practiceState.sensorWatchdogTimerId = null;
    }
  }

  function clearReadinessProgressTimer() {
    if (practiceState.readiness && practiceState.readiness.progressTimerId !== null) {
      clearSchedTimeout(practiceState.readiness.progressTimerId);
      practiceState.readiness.progressTimerId = null;
    }
  }

  function stopLearningAudioNodesOnly() {
    while (practiceState.activeAudioSources.length) {
      const s = practiceState.activeAudioSources.pop();
      s._cancelled = true;
      try { s.onended = null; } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      try { s.stop(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      try { s.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    }
    while (practiceState.activePanners.length) {
      const p = practiceState.activePanners.pop();
      try { p.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    }
  }

  function stopLearningSound(opts = {}) {
    practiceState.attemptToken++;
    clearPracticeHoldTimer();
    if (opts && opts.clearWatchdog) {
      clearPracticeSensorWatchdog();
      clearReadinessProgressTimer();
    }
    while (practiceState.scheduledTimers.length) {
      clearSchedTimeout(practiceState.scheduledTimers.pop());
    }
    stopLearningAudioNodesOnly();
  }

  function isListeningDependentExercise(exId) {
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

  function isPracticeAudioReady() {
    if (!isListeningDependentExercise(practiceState.exerciseId)) return true;
    if (practiceState.audioFailed) return false;
    return Boolean(practiceState.audioReady && practiceState.audioReadyAttemptToken === practiceState.attemptToken);
  }

  function syncPracticeAnswerControls() {
    const actionsEl = $('learningExActions');
    if (!actionsEl) return;
    const ready = isPracticeAudioReady();
    const btns = actionsEl.querySelectorAll('button');
    btns.forEach((b) => {
      if (b.getAttribute('data-practice-answer') === '1') {
        b.disabled = !ready;
      }
    });
  }

  function markPracticeAudioStarted(mySess, myAttempt) {
    if (practiceState.sessionId !== mySess || practiceState.attemptToken !== myAttempt) return;
    if (!practiceState.active || practiceState.paused) return;
    practiceState.audioReady = true;
    practiceState.audioReadyAttemptToken = myAttempt;
    practiceState.audioFailed = false;
    practiceState.audioFailureReason = null;
    const oldRetry = $('btnExRetryAudio');
    if (oldRetry && oldRetry.parentElement) oldRetry.parentElement.removeChild(oldRetry);
    syncPracticeAnswerControls();
  }

  function retryPracticeAudio() {
    if (!practiceState.active || practiceState.paused) return;
    practiceState.audioFailed = false;
    practiceState.audioFailureReason = null;
    practiceState.audioReady = false;
    practiceState.audioReadyAttemptToken = -1;
    clearSfxLoadPromise();
    const oldRetry = $('btnExRetryAudio');
    if (oldRetry && oldRetry.parentElement) oldRetry.parentElement.removeChild(oldRetry);
    syncPracticeAnswerControls();
    const exId = practiceState.exerciseId;
    if (exId === 'near_far') {
      playNearFarComparison();
    } else if (exId === 'spatial_memory') {
      const cfg = HljodleitRules.getPracticeDifficultyConfig(practiceState.difficulty);
      const obj = getCurrentPracticeObjective();
      playSpatialMemoryCue(obj.relDeg, cfg.memoryDelayMs || 1200);
    } else if (exId === 'find_direction') {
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
    } else {
      playPracticeLoopSound();
    }
  }

  function enterPracticeAudioRecovery(reason, mySess, myAttempt) {
    if (practiceState.sessionId !== mySess || practiceState.attemptToken !== myAttempt) return;
    if (!practiceState.active) return;
    practiceState.audioReady = false;
    practiceState.audioReadyAttemptToken = -1;
    practiceState.audioFailed = true;
    practiceState.audioFailureReason = reason || 'audio_unavailable';
    practiceState.nearFarReady = false;
    practiceState.memoryReady = false;
    practiceState.loopToken++;
    clearPracticeHoldTimer();
    syncPracticeAnswerControls();
    const LL = Llearn();
    const actionsEl = $('learningExActions');
    let retryBtn = $('btnExRetryAudio');
    if (actionsEl && !retryBtn) {
      retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.id = 'btnExRetryAudio';
      retryBtn.className = 'small primary';
      retryBtn.textContent = LL.nearRetrySoundBtn || t().audioRecoveryRetryBtn;
      retryBtn.addEventListener('click', () => retryPracticeAudio());
      actionsEl.appendChild(retryBtn);
    }
    if (retryBtn) focusSafely(retryBtn);
    speakSystem(LL.nearAudioFailed || LL.audioMissingFallback, true);
  }

  async function playCreatureSpatialPreview(creatureId, opts = {}) {
    const mySess = practiceState.sessionId;
    const myPreviewSeq = opts.preserveOtherSources ? null : ++practiceState.previewSeq;
    if (!opts.keepTimers) {
      stopLearningSound();
    } else if (!opts.preserveOtherSources) {
      stopLearningAudioNodesOnly();
    }
    const myAttempt = practiceState.attemptToken;
    initAudio();
    await ensureAudioRunning();
    if (myPreviewSeq !== null && practiceState.previewSeq !== myPreviewSeq) return false;
    if (practiceState.sessionId !== mySess || practiceState.attemptToken !== myAttempt || !practiceState.open) return false;
    await loadEmbeddedSfx();
    if (myPreviewSeq !== null && practiceState.previewSeq !== myPreviewSeq) return false;
    if (practiceState.sessionId !== mySess || practiceState.attemptToken !== myAttempt || !practiceState.open) return false;
    if (opts.requireActive && (!practiceState.active || practiceState.paused || practiceState.boundarySuspended)) return false;
    const distM = Number.isFinite(opts.distM) ? opts.distM : 2.2;
    const relDeg = Number.isFinite(opts.relDeg) ? opts.relDeg : 0;
    const sfxId = getCreatureSfxId(creatureId);
    const buf = getCreatureSfxBuffer(creatureId);
    if (!getAudioCtx() || getAudioCtx().state !== 'running' || !getSfxBus() || !buf) {
      const errReason = (!getAudioCtx() || getAudioCtx().state !== 'running')
        ? `ctx_${getAudioCtx() ? getAudioCtx().state : 'missing'}`
        : 'missing_buffer';
      if (!opts.silentFallback) speakSystem(Llearn().audioMissingFallback, true);
      if (typeof opts.onError === 'function') opts.onError(errReason);
      return false;
    }
    if (!opts.preserveOtherSources) {
      stopLearningAudioNodesOnly();
    }
    const panner = new HeadShadowPanner(getAudioCtx(), getSfxBus(), getReverbBus());
    if (opts.trackSpec) panner._practiceTrack = opts.trackSpec;
    panner.update(distM, relDeg, 8, getChkHeadShadow() ? getChkHeadShadow().checked : true, true);
    practiceState.lastPreviewPanner = {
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
    if (DEV_SIM_ENABLED) {
      practiceState.playedSoundLog.push({ creatureId, sfxId, distM: Math.round(distM * 100) / 100, relDeg: Math.round(relDeg * 10) / 10, at: nowPerf() });
      if (practiceState.playedSoundLog.length > 60) practiceState.playedSoundLog.shift();
    }
    const src = getAudioCtx().createBufferSource();
    src.buffer = buf;
    src._cancelled = false;
    const normGain = getAudioCtx().createGain();
    normGain.gain.value = getCreatureSfxNormGain(creatureId, 1.0) * 0.85;
    src.connect(normGain);
    normGain.connect(panner.input);
    practiceState.activeAudioSources.push(src);
    practiceState.activePanners.push(panner);
    let endHandled = false;
    let fallbackEndTid = null;
    const finishNatural = () => {
      if (endHandled) return;
      endHandled = true;
      if (fallbackEndTid !== null) {
        clearSchedTimeout(fallbackEndTid);
        const ti = practiceState.scheduledTimers.indexOf(fallbackEndTid);
        if (ti >= 0) practiceState.scheduledTimers.splice(ti, 1);
        fallbackEndTid = null;
      }
      const si = practiceState.activeAudioSources.indexOf(src);
      if (si >= 0) practiceState.activeAudioSources.splice(si, 1);
      const pi = practiceState.activePanners.indexOf(panner);
      if (pi >= 0) practiceState.activePanners.splice(pi, 1);
      try { src.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      try { normGain.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      try { panner.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      if (src._cancelled || practiceState.sessionId !== mySess || practiceState.attemptToken !== myAttempt || !practiceState.open) return;
      if (typeof opts.onEnded === 'function') opts.onEnded();
    };
    src.onended = finishNatural;
    try {
      src.start();
    } catch (_) {
      src._cancelled = true;
      const si = practiceState.activeAudioSources.indexOf(src);
      if (si >= 0) practiceState.activeAudioSources.splice(si, 1);
      const pi = practiceState.activePanners.indexOf(panner);
      if (pi >= 0) practiceState.activePanners.splice(pi, 1);
      try { src.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      try { normGain.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      try { panner.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      if (typeof opts.onError === 'function') opts.onError('start_failed');
      return false;
    }
    if (typeof opts.onStarted === 'function') opts.onStarted();
    if (typeof opts.onEnded === 'function') {
      const durMs = Math.max(150, Math.round(((buf && Number.isFinite(buf.duration) && buf.duration > 0) ? buf.duration : 2.2) * 1000)) + 40;
      fallbackEndTid = scheduleLearningTimer(() => {
        if (!src._cancelled && practiceState.attemptToken === myAttempt) finishNatural();
      }, durMs);
    }
    return true;
  }

  async function playPracticeHomeSpatialBeacon(isPortal = false) {
    const mySess = practiceState.sessionId;
    initAudio();
    await ensureAudioRunning();
    if (practiceState.sessionId !== mySess || !practiceState.open || !practiceState.active || practiceState.paused) return false;
    if (!getAudioCtx() || !getSfxBus()) return false;
    const homeDir = getDirectionToPracticeHome();
    const dist = homeDir.dist;
    const rel = dist > 0.05 ? homeDir.rel : 0;
    const panner = new HeadShadowPanner(getAudioCtx(), getSfxBus(), getReverbBus());
    panner._practiceTrack = { mode: 'home', isPortal: Boolean(isPortal) };
    panner.update(Math.max(0.5, dist), rel, 8, getChkHeadShadow() ? getChkHeadShadow().checked : true, true);
    practiceState.activePanners.push(panner);
    schedulePannerCleanup(panner, 1700);
    practiceState.lastHomePanner = {
      isPortal: Boolean(isPortal),
      distM: Math.round(dist * 100) / 100,
      relDeg: Math.round(rel * 10) / 10,
      leftGain: panner.leftGain.gain.value,
      rightGain: panner.rightGain.gain.value
    };
    if (isPortal) learningSounds.playFairytalePortalBeacon(panner.input);
    else learningSounds.playCallHomeBeacon(panner.input);
    if (dist > getPracticeHomeRadiusM() && Math.abs(rel) <= 22) {
      learningSounds.playAlignmentChime();
    }
    return true;
  }

  async function playLearningSound(lessonId) {
    stopLearningSound();
    const lesson = SOUND_LESSONS.find((l) => l.id === lessonId);
    if (!lesson) return false;
    initAudio();
    await ensureAudioRunning();
    const LL = Llearn();
    if (lesson.soundType === 'creature') {
      return playCreatureSpatialPreview(lesson.creatureId || 'cricket', { distM: 2.0, relDeg: 0 });
    }
    if (lesson.soundType === 'spoken_demo') {
      const demoMsg = lesson.demoKey === 'gps_lost' ? t().msgGpsError : t().msgGpsRecovered;
      speakSystem(`${LL.demoPrefix}${demoMsg}`, true);
      return true;
    }
    if (lesson.soundType === 'home_brook') {
      if (getAudioCtx() && getSfxBus()) {
        const panner = new HeadShadowPanner(getAudioCtx(), getSfxBus(), getReverbBus());
        panner.update(2.2, 0, 8, true, true);
        practiceState.activePanners.push(panner);
        learningSounds.playHomeBrookPulse(panner.input);
      }
      return true;
    }
    if (lesson.soundType === 'home_beacon') {
      if (getAudioCtx() && getSfxBus()) {
        const panner = new HeadShadowPanner(getAudioCtx(), getSfxBus(), getReverbBus());
        panner.update(2.5, 0, 8, true, true);
        practiceState.activePanners.push(panner);
        learningSounds.playCallHomeBeacon(panner.input);
      }
      return true;
    }
    if (lesson.soundType === 'portal_beacon') {
      if (getAudioCtx() && getSfxBus()) {
        const panner = new HeadShadowPanner(getAudioCtx(), getSfxBus(), getReverbBus());
        panner.update(2.5, 0, 8, true, true);
        practiceState.activePanners.push(panner);
        learningSounds.playFairytalePortalBeacon(panner.input);
      }
      return true;
    }
    if (lesson.soundType === 'pack' && typeof learningSounds[lesson.fn] === 'function') {
      learningSounds[lesson.fn](...(lesson.args || []));
      return true;
    }
    return false;
  }

  function updateActivePracticePanners() {
    if (!practiceState.active || !practiceState.activePanners.length) return;
    const headShadow = getChkHeadShadow() ? getChkHeadShadow().checked : true;
    const player = practiceState.practicePlayer;
    const heading = player.heading;
    for (let i = 0; i < practiceState.activePanners.length; i++) {
      const panner = practiceState.activePanners[i];
      const tr = panner && panner._practiceTrack;
      if (!tr || typeof panner.update !== 'function') continue;
      let distM = tr.distM || 2.2;
      let relDeg = 0;
      if (tr.mode === 'direction') {
        relDeg = HljodleitRules.evaluateAngularErrorDeg(heading, tr.targetDirDeg).signedDeg;
      } else if (tr.mode === 'distractor') {
        const baseRel = HljodleitRules.evaluateAngularErrorDeg(heading, tr.targetDirDeg).signedDeg;
        relDeg = ((baseRel + (tr.offsetDeg || 180) + 540) % 360) - 180;
      } else if (tr.mode === 'target' && tr.targetPos) {
        const dx = tr.targetPos.x - player.x;
        const dy = tr.targetPos.y - player.y;
        distM = Math.max(0.5, Math.hypot(dx, dy));
        relDeg = distM > 0.05 ? relativeAngleDeg(dx, dy, heading) : 0;
      } else if (tr.mode === 'home') {
        const homeDir = getDirectionToPracticeHome();
        distM = Math.max(0.5, homeDir.dist);
        relDeg = homeDir.dist > 0.05 ? homeDir.rel : 0;
      }
      panner.update(distM, relDeg, 8, headShadow, true);
      if (tr.mode === 'home' && practiceState.lastHomePanner) {
        practiceState.lastHomePanner.distM = Math.round(distM * 100) / 100;
        practiceState.lastHomePanner.relDeg = Math.round(relDeg * 10) / 10;
        practiceState.lastHomePanner.leftGain = panner.leftGain.gain.value;
        practiceState.lastHomePanner.rightGain = panner.rightGain.gain.value;
      } else if (tr.mode !== 'distractor' && practiceState.lastPreviewPanner) {
        practiceState.lastPreviewPanner.distM = Math.round(distM * 100) / 100;
        practiceState.lastPreviewPanner.relDeg = Math.round(relDeg * 10) / 10;
        practiceState.lastPreviewPanner.leftGain = panner.leftGain.gain.value;
        practiceState.lastPreviewPanner.rightGain = panner.rightGain.gain.value;
      }
    }
  }

  function showLearningView(viewName, titleText, subText = '', opts = {}) {
    const card = $('learningHubCard');
    if (!card) return;
    practiceState.open = true;
    practiceState.view = viewName;
    card.classList.remove('hidden');
    const views = [
      'learningViewHub', 'learningViewSoundCats', 'learningViewSoundList', 'learningViewSoundLesson',
      'learningViewCreatures', 'learningViewQuiz', 'learningViewSkills', 'learningViewExercise',
      'learningViewProgress', 'learningViewWhatHeard'
    ];
    views.forEach((id) => {
      const el = $(id);
      if (el) el.classList.toggle('hidden', id !== viewName);
    });
    if ($('learningTitle') && titleText) setTextIfChanged($('learningTitle'), titleText);
    if ($('learningSub')) setTextIfChanged($('learningSub'), subText || '');
    syncModalIsolation();
    if (!opts.skipFocus && $('learningTitle')) focusSafely($('learningTitle'));
  }

  function syncLearningLabels() {
    const LL = Llearn();
    const set = (id, txt) => { const el = $(id); if (el && txt !== undefined) setTextIfChanged(el, txt); };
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
    set('btnExPause', practiceState.paused ? LL.exResume : LL.exPause);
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

  function openLearningMenu() {
    if (typeof closeStoryPlayer === 'function' && typeof getStoryState() !== 'undefined' && getStoryState() && getStoryState().open) {
      closeStoryPlayer({ returnToTab: false });
    }
    if (state.running) setGameRunning(false, false);
    stopLearningSound({ clearWatchdog: true });
    practiceState.active = false;
    practiceState.paused = false;
    practiceState.sessionId++;
    if (!practiceState.open && typeof document !== 'undefined' && document.activeElement && document.activeElement !== document.body) {
      practiceState.returnFocusEl = document.activeElement;
    }
    syncLearningLabels();
    const LL = Llearn();
    showLearningView('learningViewHub', LL.hubTitle, LL.hubSub);
  }

  function openSoundLibrary() {
    stopLearningSound();
    practiceState.active = false;
    syncLearningLabels();
    const LL = Llearn();
    const listEl = $('learningSoundCatList');
    if (listEl) {
      listEl.innerHTML = '';
      SOUND_CATEGORIES.forEach((cat) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'small';
        btn.textContent = LL.catNames[cat.id] || cat.id;
        btn.addEventListener('click', () => {
          if (cat.isCreatureLibrary) openCreatureSoundExplorer();
          else openSoundCategoryList(cat.id);
        });
        listEl.appendChild(btn);
      });
    }
    showLearningView('learningViewSoundCats', LL.soundsTitle, LL.soundsSub);
  }

  function openSoundCategoryList(catId) {
    stopLearningSound();
    practiceState.activeCatId = catId;
    const LL = Llearn();
    const cat = SOUND_CATEGORIES.find((c) => c.id === catId) || SOUND_CATEGORIES[0];
    const listEl = $('learningSoundItemList');
    if (listEl) {
      listEl.innerHTML = '';
      cat.lessonIds.forEach((lid) => {
        const info = LL.lessons[lid];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'small';
        btn.textContent = info ? info.title : lid;
        btn.addEventListener('click', () => openSoundLesson(lid, catId));
        listEl.appendChild(btn);
      });
    }
    showLearningView('learningViewSoundList', LL.catNames[catId] || LL.soundsTitle, '');
  }

  function openSoundLesson(lessonId, catId = null, opts = {}) {
    stopLearningSound();
    practiceState.activeLessonId = lessonId;
    if (catId) practiceState.activeCatId = catId;
    practiceState.lessonReturnView = (opts && opts.fromView) ? opts.fromView : 'sound_list';
    const LL = Llearn();
    const lesson = SOUND_LESSONS.find((l) => l.id === lessonId);
    const info = LL.lessons[lessonId] || { title: lessonId, mean: '', when: '', action: '' };
    const bodyText = (lesson && lesson.isSafety) ? `${info.mean} ${LL.safetyDemoNotice}` : info.mean;
    if ($('learningLessonBody')) setTextIfChanged($('learningLessonBody'), bodyText);
    const pracWrap = $('lessonPractiseWrap');
    if (pracWrap) pracWrap.classList.toggle('hidden', !Boolean(lesson && lesson.relatedSkill));
    showLearningView('learningViewSoundLesson', info.title, '');
  }

  function openCreatureSoundExplorer(creatureId = null, opts = {}) {
    stopLearningSound();
    if (creatureId) practiceState.activeCreatureId = creatureId;
    const LL = Llearn();
    const picker = $('learningCreaturePicker');
    let selectedBtn = null;
    if (picker) {
      picker.innerHTML = '';
      CREATURES.forEach((c) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = `btnCreaturePick_${c.id}`;
        const isSelected = c.id === practiceState.activeCreatureId;
        btn.className = 'small' + (isSelected ? ' primary' : '');
        btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
        btn.textContent = c.names[state.lang];
        btn.addEventListener('click', () => openCreatureSoundExplorer(c.id, { keepFocusOnCreature: true }));
        picker.appendChild(btn);
        if (isSelected) selectedBtn = btn;
      });
    }
    const activeC = CREATURES.find((c) => c.id === practiceState.activeCreatureId) || CREATURES[0];
    if ($('learningCreatureStatus')) setTextIfChanged($('learningCreatureStatus'), activeC.names[state.lang]);
    const keepFocus = Boolean(opts && opts.keepFocusOnCreature && selectedBtn);
    showLearningView('learningViewCreatures', LL.creaturesTitle, LL.creaturesSub, { skipFocus: keepFocus });
    if (keepFocus && selectedBtn) focusSafely(selectedBtn);
  }

  function showSoundQuizSummary() {
    stopLearningSound();
    practiceState.quizFinished = true;
    const LL = Llearn();
    const total = practiceState.quizItems.length || SOUND_QUIZ_ITEMS.length;
    const summaryText = LL.quizSummary(practiceState.quizScore, total, practiceState.quizSkipped);
    if ($('learningQuizPrompt')) setTextIfChanged($('learningQuizPrompt'), summaryText);
    if ($('learningQuizChoices')) $('learningQuizChoices').innerHTML = '';
    if ($('learningQuizFeedback')) setTextIfChanged($('learningQuizFeedback'), '');
    if ($('quizNextWrap')) $('quizNextWrap').classList.add('hidden');
    if ($('learningQuizControlsWrap')) $('learningQuizControlsWrap').classList.add('hidden');
    const sumWrap = $('learningQuizSummaryWrap');
    if (sumWrap) {
      sumWrap.innerHTML = '';
      sumWrap.classList.remove('hidden');
      const btnAgain = document.createElement('button');
      btnAgain.type = 'button';
      btnAgain.id = 'btnQuizPlayAgain';
      btnAgain.className = 'small primary';
      btnAgain.textContent = LL.quizPlayAgainBtn;
      btnAgain.addEventListener('click', () => openSoundQuiz(0, { fresh: true }));
      sumWrap.appendChild(btnAgain);
      if (practiceState.quizMissedIds.length > 0) {
        const missedItems = SOUND_QUIZ_ITEMS.filter((it) => practiceState.quizMissedIds.includes(it.id));
        if (missedItems.length > 0) {
          const btnReview = document.createElement('button');
          btnReview.type = 'button';
          btnReview.id = 'btnQuizReviewMissed';
          btnReview.className = 'small';
          btnReview.textContent = LL.quizReviewMissedBtn;
          btnReview.addEventListener('click', () => openSoundQuiz(0, { fresh: true, reviewItems: missedItems }));
          sumWrap.appendChild(btnReview);
        }
      }
      const btnReturn = document.createElement('button');
      btnReturn.type = 'button';
      btnReturn.id = 'btnQuizSummaryReturn';
      btnReturn.className = 'small';
      btnReturn.textContent = LL.quizReturnLearningBtn;
      btnReturn.addEventListener('click', () => openSoundLibrary());
      sumWrap.appendChild(btnReturn);
      showLearningView('learningViewQuiz', LL.quizTitle, '', { skipFocus: true });
      focusSafely(btnAgain);
    } else {
      showLearningView('learningViewQuiz', LL.quizTitle, '');
    }
    speakSystem(summaryText, true);
  }

  function openSoundQuiz(idx = 0, opts = {}) {
    stopLearningSound();
    if (opts.fresh || !practiceState.quizItems.length) {
      practiceState.quizItems = (opts.reviewItems && opts.reviewItems.length) ? opts.reviewItems.slice() : SOUND_QUIZ_ITEMS.slice();
      practiceState.quizScore = 0;
      practiceState.quizSkipped = 0;
      practiceState.quizMissedIds = [];
      practiceState.quizFinished = false;
    }
    if (idx >= practiceState.quizItems.length) {
      showSoundQuizSummary();
      return;
    }
    practiceState.quizIdx = Math.max(0, idx);
    practiceState.quizAnswered = false;
    practiceState.quizPlaybackReady = false;
    practiceState.quizFinished = false;
    const LL = Llearn();
    const item = practiceState.quizItems[practiceState.quizIdx];
    const choicesIds = [item.lessonId, ...item.distractors].sort((a, b) => a.localeCompare(b));
    if ($('learningQuizSummaryWrap')) $('learningQuizSummaryWrap').classList.add('hidden');
    if ($('learningQuizControlsWrap')) $('learningQuizControlsWrap').classList.remove('hidden');
    if ($('quizNextWrap')) $('quizNextWrap').classList.add('hidden');
    if ($('learningQuizPrompt')) setTextIfChanged($('learningQuizPrompt'), `${practiceState.quizIdx + 1}/${practiceState.quizItems.length} — ${LL.quizPrompt}`);
    if ($('learningQuizFeedback')) setTextIfChanged($('learningQuizFeedback'), '');
    const wrap = $('learningQuizChoices');
    if (wrap) {
      wrap.innerHTML = '';
      choicesIds.forEach((lid) => {
        const info = LL.lessons[lid] || { title: lid, mean: '' };
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'small';
        btn.textContent = info.title;
        btn.addEventListener('click', () => {
          if (practiceState.quizAnswered || practiceState.quizFinished) return;
          if (!practiceState.quizPlaybackReady) {
            speakSystem(LL.quizWaitSound, true);
            return;
          }
          practiceState.quizAnswered = true;
          const correctInfo = LL.lessons[item.lessonId] || { title: item.lessonId, mean: '' };
          if (lid === item.lessonId) {
            practiceState.quizScore++;
            const msg = LL.quizCorrect(correctInfo.title);
            if ($('learningQuizFeedback')) setTextIfChanged($('learningQuizFeedback'), msg);
            speakSystem(msg, true);
          } else {
            if (!practiceState.quizMissedIds.includes(item.id)) practiceState.quizMissedIds.push(item.id);
            const msg = LL.quizWrong(correctInfo.title, correctInfo.mean);
            if ($('learningQuizFeedback')) setTextIfChanged($('learningQuizFeedback'), msg);
            speakSystem(msg, true);
          }
          if ($('quizNextWrap')) $('quizNextWrap').classList.remove('hidden');
        });
        wrap.appendChild(btn);
      });
    }
    showLearningView('learningViewQuiz', LL.quizTitle, '');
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

  function openSkillsMenu() {
    stopLearningSound({ clearWatchdog: true });
    practiceState.active = false;
    practiceState.paused = false;
    syncLearningLabels();
    const LL = Llearn();
    const diffSel = $('learningDiffSelect');
    if (diffSel) diffSel.value = practiceState.difficulty;
    const progress = storage.loadPracticeProgress();
    const listEl = $('learningSkillList');
    if (listEl) {
      listEl.innerHTML = '';
      PRACTICE_EXERCISES.forEach((ex) => {
        const info = LL.skills[ex.id] || { name: ex.id, desc: '' };
        const rec = progress[ex.id];
        const doneSuffix = (rec && rec.completed > 0) ? ` (${rec.completed})` : '';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = `btnSkill_${ex.id}`;
        btn.className = 'small';
        btn.textContent = `${info.name}${doneSuffix}`;
        btn.addEventListener('click', () => {
          practiceState.lastSkillExId = ex.id;
          startPracticeSession(ex.id, practiceState.difficulty);
        });
        listEl.appendChild(btn);
      });
    }
    const restoreBtn = practiceState.lastSkillExId ? $(`btnSkill_${practiceState.lastSkillExId}`) : null;
    showLearningView('learningViewSkills', LL.skillsTitle, LL.skillsSub, { skipFocus: Boolean(restoreBtn) });
    if (restoreBtn) focusSafely(restoreBtn);
  }

  function isSensorDependentExercise(ex) {
    if (!ex) return false;
    return Boolean(ex.requiresWalking || ['turn_to_sound', 'clock_directions', 'spatial_memory', 'selective_listening', 'movement_practice'].includes(ex.id));
  }

  function pickPracticeChoice(key, pool) {
    if (!Array.isArray(pool) || !pool.length) return null;
    if (pool.length === 1) return pool[0];
    const prev = practiceState.lastChoiceByEx[key];
    const filtered = pool.filter((item) => item !== prev);
    const list = filtered.length ? filtered : pool;
    const chosen = list[Math.floor(rand() * list.length)] || list[0];
    practiceState.lastChoiceByEx[key] = chosen;
    return chosen;
  }

  function getPracticeAvailSpaceM() {
    return isIndoorRoomActive()
      ? Math.min(state.indoorRoom.halfW, state.indoorRoom.halfL)
      : state.indoorRadiusM;
  }

  function isPracticeOutOfBounds(px, py) {
    if (isIndoorRoomActive()) {
      return Math.abs(px) >= state.indoorRoom.halfW || Math.abs(py) >= state.indoorRoom.halfL;
    }
    return Math.hypot(px, py) >= state.indoorRadiusM;
  }

  function isPracticeNearBoundary(px, py) {
    const margin = getPracticeBoundaryMarginM();
    if (isIndoorRoomActive()) {
      return Math.abs(px) >= Math.max(0.5, state.indoorRoom.halfW - margin) ||
        Math.abs(py) >= Math.max(0.5, state.indoorRoom.halfL - margin);
    }
    return Math.hypot(px, py) >= Math.max(0.5, state.indoorRadiusM - margin);
  }

  function getRemainingPracticeSpaceM(px = practiceState.practicePlayer.x, py = practiceState.practicePlayer.y) {
    if (isIndoorRoomActive()) {
      return Math.max(0, Math.min(state.indoorRoom.halfW - Math.abs(px), state.indoorRoom.halfL - Math.abs(py)));
    }
    return Math.max(0, state.indoorRadiusM - Math.hypot(px, py));
  }

  function getPracticeSensorRequirements(exId, mvType = practiceState.mvType) {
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

  function isPracticeSafetyBlocked() {
    return Boolean(
      practiceState.boundarySuspended ||
      practiceState.phase === 'boundary_recovery' ||
      practiceState.phase === 'need_safe_origin'
    );
  }

  function schedulePracticeSensorWatchdog() {
    clearPracticeSensorWatchdog();
    const req = getPracticeSensorRequirements(practiceState.exerciseId, practiceState.mvType);
    if (!req.needsHeading && !req.needsAccel) return;
    const mySess = practiceState.sessionId;
    practiceState.sensorWaitStartedAt = nowPerf();
    const tickWatchdog = () => {
      practiceState.sensorWatchdogTimerId = null;
      if (
        practiceState.sessionId !== mySess ||
        !practiceState.active ||
        practiceState.paused ||
        isPracticeSafetyBlocked() ||
        practiceState.phase === 'done' ||
        practiceState.phase === 'awaiting_permission' ||
        practiceState.phase === 'paused_after_permission'
      ) {
        return;
      }
      const curReq = getPracticeSensorRequirements(practiceState.exerciseId, practiceState.mvType);
      if (!curReq.needsHeading && !curReq.needsAccel) return;
      const now = nowPerf();
      const waitAnchor = (practiceState.sensorWaitStartedAt !== null && practiceState.sensorWaitStartedAt !== undefined)
        ? practiceState.sensorWaitStartedAt
        : now;
      const accelMissing = curReq.needsAccel && (
        practiceState.lastValidAccelAt <= 0
          ? (now - waitAnchor > 8000)
          : (now - Math.max(waitAnchor, practiceState.lastValidAccelAt) > 8000)
      );
      const headingMissing = curReq.needsHeading && (
        practiceState.lastValidHeadingAt <= 0
          ? (now - waitAnchor > 8000)
          : (now - Math.max(waitAnchor, practiceState.lastValidHeadingAt) > 8000)
      );
      if (accelMissing || headingMissing) {
        const hadAnyRequired = (curReq.needsAccel && practiceState.lastValidAccelAt > 0) || (curReq.needsHeading && practiceState.lastValidHeadingAt > 0);
        // Invalidate movement readiness whenever the sensor stream fails or is interrupted.
        practiceState.readiness.verifiedTurn = false;
        practiceState.readiness.verifiedWalk = false;
        practiceState.readiness.active = false;
        practiceState.sensorStatus = hadAnyRequired ? 'interrupted' : 'no_data';
        practiceState.paused = true;
        practiceState.phase = 'sensor_interrupted';
        practiceState.alignedSinceMs = 0;
        stopLearningSound({ clearWatchdog: true });
        syncLearningLabels();
        const LL = Llearn();
        const msg = hadAnyRequired ? LL.practiceSensorsInterrupted : (LL.practiceSensorsNoData || LL.practiceSensorsInterrupted);
        if ($('learningExInstruction')) setTextIfChanged($('learningExInstruction'), msg);
        const actionsEl = $('learningExActions');
        if (actionsEl) {
          actionsEl.innerHTML = '';
          const btnRetry = document.createElement('button');
          btnRetry.type = 'button';
          btnRetry.id = 'btnExSensorRetry';
          btnRetry.className = 'small primary';
          btnRetry.textContent = LL.practiceSensorRetryBtn;
          btnRetry.addEventListener('click', () => retryPracticeSensors());
          const btnStat = document.createElement('button');
          btnStat.type = 'button';
          btnStat.id = 'btnExSensorStationary';
          btnStat.className = 'small';
          btnStat.textContent = LL.practiceSensorStationaryBtn;
          btnStat.addEventListener('click', () => startPracticeSession('find_direction', practiceState.difficulty));
          actionsEl.appendChild(btnRetry);
          actionsEl.appendChild(btnStat);
          focusSafely(btnRetry);
        }
        speakSystem(msg, true);
        return;
      }
      practiceState.sensorWatchdogTimerId = schedTimeout(tickWatchdog, 2000);
    };
    practiceState.sensorWatchdogTimerId = schedTimeout(tickWatchdog, 2000);
  }

  function showPracticeSafeOriginPrompt() {
    const LL = Llearn();
    stopLearningSound({ clearWatchdog: true });
    practiceState.paused = true;
    practiceState.phase = 'need_safe_origin';
    practiceState.alignedSinceMs = 0;
    practiceState.currentInstruction = LL.practiceNeedSafeOrigin;
    syncLearningLabels();
    if ($('learningExInstruction')) setTextIfChanged($('learningExInstruction'), LL.practiceNeedSafeOrigin);
    const actionsEl = $('learningExActions');
    if (actionsEl) {
      actionsEl.innerHTML = '';
      const btnOrigin = document.createElement('button');
      btnOrigin.type = 'button';
      btnOrigin.id = 'btnExConfirmSafeOrigin';
      btnOrigin.className = 'small primary';
      btnOrigin.textContent = LL.practiceSafeRestartBtn;
      btnOrigin.addEventListener('click', () => {
        practiceState.practiceHome = { x: 0, y: 0 };
        practiceState.physicalPos = { x: 0, y: 0 };
        practiceState.practicePlayer.x = 0;
        practiceState.practicePlayer.y = 0;
        practiceState.boundaryWarned = false;
        practiceState.boundarySuspended = false;
        practiceState.paused = false;
        startPracticeAttempt({ originConfirmed: true });
      });
      const btnTurn = document.createElement('button');
      btnTurn.type = 'button';
      btnTurn.className = 'small';
      btnTurn.textContent = LL.skills.turn_to_sound.name;
      btnTurn.addEventListener('click', () => startPracticeSession('turn_to_sound', practiceState.difficulty));
      actionsEl.appendChild(btnOrigin);
      actionsEl.appendChild(btnTurn);
      focusSafely(btnOrigin);
    }
    speakSystem(LL.practiceNeedSafeOrigin, true);
  }

  function retryPracticeSensors() {
    const exId = practiceState.exerciseId || 'turn_to_sound';
    const preservedCreature = practiceState.selectedCreatureId;
    stopLearningSound({ clearWatchdog: true });
    practiceState.lastValidAccelAt = 0;
    practiceState.lastValidHeadingAt = 0;
    practiceState.lastSensorPacketAt = 0;
    practiceState.sensorWaitStartedAt = null;
    practiceState.readiness.verifiedTurn = false;
    practiceState.readiness.verifiedWalk = false;
    practiceState.readiness.active = false;
    practiceState.readiness.step = 'idle';
    practiceState.skipReadinessForSession = false;
    practiceState.sensorStatus = 'waiting_data';
    practiceState.paused = false;
    return startPracticeSession(exId, practiceState.difficulty, {
      preserveCreature: Boolean(preservedCreature),
      creatureId: preservedCreature || undefined
    });
  }

  function scheduleReadinessProgressTimer() {
    clearReadinessProgressTimer();
    const rd = practiceState.readiness;
    if (!rd || !rd.active || practiceState.phase !== 'readiness') return;
    const mySess = practiceState.sessionId;
    const myStep = rd.step;
    rd.stepStartedAt = nowPerf();
    rd.lastProgressAt = rd.stepStartedAt;
    rd.progressHintStage = 0;
    const tickProgress = () => {
      rd.progressTimerId = null;
      if (
        practiceState.sessionId !== mySess ||
        !practiceState.active ||
        practiceState.paused ||
        isPracticeSafetyBlocked() ||
        practiceState.phase !== 'readiness' ||
        !rd.active ||
        rd.step !== myStep
      ) {
        return;
      }
      const now = nowPerf();
      const anchor = (rd.lastProgressAt !== null && rd.lastProgressAt !== undefined) ? rd.lastProgressAt : rd.stepStartedAt;
      const elapsed = now - anchor;
      const LL = Llearn();
      if (elapsed >= 6000 && rd.progressHintStage < 1) {
        rd.progressHintStage = 1;
        const nudge = myStep === 'walk_steps'
          ? LL.readinessNoStepsYet
          : (myStep === 'turn_back' ? LL.readinessNoTurnBackYet : LL.readinessNoTurnYet);
        practiceState.currentInstruction = nudge;
        if ($('learningExInstruction')) setTextIfChanged($('learningExInstruction'), nudge);
        speakSystem(nudge, true);
      } else if (elapsed >= 15000 && rd.progressHintStage < 2) {
        rd.progressHintStage = 2;
        const msg = myStep === 'walk_steps' ? LL.readinessTroubleshootWalk : LL.readinessTroubleshootTurn;
        practiceState.currentInstruction = msg;
        if ($('learningExInstruction')) setTextIfChanged($('learningExInstruction'), msg);
        const actionsEl = $('learningExActions');
        if (actionsEl && !$('btnExReadinessListening')) {
          const btnListen = document.createElement('button');
          btnListen.type = 'button';
          btnListen.id = 'btnExReadinessListening';
          btnListen.className = 'small';
          btnListen.textContent = LL.practiceSensorStationaryBtn;
          btnListen.addEventListener('click', () => startPracticeSession('find_direction', practiceState.difficulty));
          actionsEl.appendChild(btnListen);
        }
        speakSystem(msg, true);
        return; // Stop automatic nagging after troubleshooting offer
      }
      rd.progressTimerId = schedTimeout(tickProgress, 1500);
    };
    rd.progressTimerId = schedTimeout(tickProgress, 1500);
  }

  function startMovementReadinessCheck(targetExId, needsWalk) {
    const LL = Llearn();
    const rd = practiceState.readiness;
    const curX = Number.isFinite(practiceState.physicalPos.x) ? practiceState.physicalPos.x : 0;
    const curY = Number.isFinite(practiceState.physicalPos.y) ? practiceState.physicalPos.y : 0;
    const walkNeedM = 2 * (state.strideM || 0.52) + getPracticeBoundaryMarginM();
    // Never instruct the player to walk before confirming suitable physical clearance.
    if (needsWalk && (getRemainingPracticeSpaceM(curX, curY) < walkNeedM || isPracticeNearBoundary(curX, curY) || isPracticeOutOfBounds(curX, curY))) {
      if (Math.hypot(curX, curY) > 0.4) {
        showPracticeSafeOriginPrompt();
      } else {
        speakSystem(LL.spaceTooSmall, true);
        startPracticeSession('turn_to_sound', practiceState.difficulty);
      }
      return false;
    }
    stopLearningSound({ clearWatchdog: true });
    rd.active = true;
    rd.pendingExerciseId = targetExId;
    rd.needsWalk = Boolean(needsWalk);
    rd.startHeadingDeg = practiceState.practicePlayer.heading;
    rd.accumTurnDeg = 0;
    rd.steps = 0;
    rd.step = rd.verifiedTurn && rd.needsWalk ? 'walk_steps' : 'turn_right';
    practiceState.phase = 'readiness';
    practiceState.paused = false;
    practiceState.lastHeadingDeg = practiceState.practicePlayer.heading;
    practiceState.currentInstruction = rd.step === 'walk_steps' ? LL.readinessWalkSteps : LL.readinessTurnRight;
    const actionsEl = $('learningExActions');
    if (actionsEl) {
      actionsEl.innerHTML = '';
      const btnRetry = document.createElement('button');
      btnRetry.type = 'button';
      btnRetry.id = 'btnExReadinessRetry';
      btnRetry.className = 'small';
      btnRetry.textContent = LL.readinessRetryBtn;
      btnRetry.addEventListener('click', () => startMovementReadinessCheck(targetExId, needsWalk));
      const btnBack = document.createElement('button');
      btnBack.type = 'button';
      btnBack.id = 'btnExReadinessMenu';
      btnBack.className = 'small';
      btnBack.textContent = LL.readinessSkipBtn;
      btnBack.addEventListener('click', () => openSkillsMenu());
      actionsEl.appendChild(btnRetry);
      actionsEl.appendChild(btnBack);
    }
    if ($('learningExInstruction')) {
      setTextIfChanged($('learningExInstruction'), practiceState.currentInstruction);
      focusSafely($('learningExInstruction'));
    }
    speakSystem(practiceState.currentInstruction, true);
    schedulePracticeSensorWatchdog();
    scheduleReadinessProgressTimer();
    return true;
  }


    function reset() {
      stopLearningSound();
      clearPracticeHoldTimer();
      clearPracticeSensorWatchdog();
      clearReadinessProgressTimer();
      practiceState.active = false;
      practiceState.paused = false;
    }

    function dispose() {
      reset();
    }

    return {
      practiceState,
      Llearn,
      schedulePannerCleanup,
      getPracticeCaptureRadiusM,
      getPracticeHomeRadiusM,
      getPracticeBoundaryMarginM,
      isPracticeExerciseWalking,
      getDirectionToPracticeHome,
      getPracticeCreatureId,
      getReadinessHintText,
      isPracticeActionAllowed,
      getCurrentPracticeObjective,
      scheduleLearningTimer,
      clearPracticeHoldTimer,
      clearPracticeSensorWatchdog,
      clearReadinessProgressTimer,
      stopLearningAudioNodesOnly,
      stopLearningSound,
      isListeningDependentExercise,
      isPracticeAudioReady,
      syncPracticeAnswerControls,
      markPracticeAudioStarted,
      retryPracticeAudio,
      enterPracticeAudioRecovery,
      playCreatureSpatialPreview,
      playPracticeHomeSpatialBeacon,
      playLearningSound,
      updateActivePracticePanners,
      showLearningView,
      syncLearningLabels,
      openLearningMenu,
      openSoundLibrary,
      openSoundCategoryList,
      openSoundLesson,
      openCreatureSoundExplorer,
      showSoundQuizSummary,
      openSoundQuiz,
      openSkillsMenu,
      isSensorDependentExercise,
      pickPracticeChoice,
      getPracticeAvailSpaceM,
      isPracticeOutOfBounds,
      isPracticeNearBoundary,
      getRemainingPracticeSpaceM,
      getPracticeSensorRequirements,
      isPracticeSafetyBlocked,
      schedulePracticeSensorWatchdog,
      showPracticeSafeOriginPrompt,
      retryPracticeSensors,
      scheduleReadinessProgressTimer,
      startMovementReadinessCheck,
      reset,
      dispose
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

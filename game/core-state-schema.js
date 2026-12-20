/**
 * @module game/core-state-schema
 * Single source of truth for SoundSeekers 2.0 application state schema (ADR-001).
 *
 * Declares all active state.* fields explicitly (including the 37 active fields that
 * were previously added dynamically outside the state literal in game/app.js), omits
 * the 6 verified dead/write-only fields (gpsHasFix, gpsLost, gpsLastFixAt, hiddenAtMs,
 * unobservedMotionWhileSuspended, levelCatches), and exposes discrete lifecycle enums.
 *
 * Exports:
 *   - SESSION_PHASE
 *   - ACTIVE_ENCOUNTER
 *   - createInitialGameState(opts?) -> GameState (optionally Object.seal'd in dev/test)
 */
(function (root) {
  'use strict';

  const SESSION_PHASE = Object.freeze({
    IDLE: 'idle',
    RUNNING: 'running',
    PAUSED: 'paused',
    AUDIO_RECOVERY: 'audio_recovery',
    POSITION_RECOVERY: 'position_recovery',
    INTRO_CHOICE: 'intro_choice'
  });

  const ACTIVE_ENCOUNTER = Object.freeze({
    NONE: 'none',
    RIDDLE: 'riddle',
    MOVEMENT: 'movement',
    PORTAL_ESCORT: 'portal_escort'
  });

  /**
   * Create a fresh initial game state object with every active property explicitly declared.
   * @param {{ nowPerfMs?: number, nowEpochMs?: number, seal?: boolean }} [opts]
   */
  function createInitialGameState(opts) {
    const cfg = (opts && typeof opts === 'object') ? opts : {};
    const initialPerf = Number.isFinite(cfg.nowPerfMs) ? cfg.nowPerfMs : 0;
    const initialEpoch = Number.isFinite(cfg.nowEpochMs) ? cfg.nowEpochMs : Date.now();

    const state = {
      // Localization, mode, display & UI preferences
      lang: 'is',
      difficulty: 'easy', // 'easy' | 'medium' | 'hard'
      playRadiusM: 35, // Configurable 12m-150m
      running: false,
      hasStartedOnce: false,
      mode: 'indoor', // 'indoor' | 'sim' | 'gps'
      activeTab: 'play', // 'play' | 'collection' | 'settings'
      displayMode: 'simple', // 'simple' | 'visual'
      showRadar: false,
      showHud: false,
      showStats: false,
      showCreatures: false,
      showComputerControls: false,
      simTurnStepDeg: 15,
      indoorRadiusM: 5.0,
      indoorCatchRadiusM: 1.0,
      jumpLureM: 0.50,
      indoorStepSens: 'medium', // 'very_light' | 'light' | 'medium' | 'firm'
      ageProfile: 'age6to12',   // 'under6' | 'age6to12' | 'adult'
      quickDrawerOpen: false,
      quickDrawerPane: null,
      indoorStepTick: true,
      indoorHeadingMode: 'gyro', // 'gyro' | 'compass'
      hasOrientationHeading: false,
      lastOrientationAt: 0,
      lastOrientationPacketAt: 0,
      lastMotionEventAt: 0,
      lastGyroValidAt: 0,
      lastIndoorStepAt: 0,
      indoorSensorWatchdogAnchorAt: 0,
      indoorSensorGapWindow: [],
      strideProfile: 'child_older', // 'child_young' | 'child_older' | 'adult' | 'custom'
      adaptiveStride: true,
      personalStrideM: null,
      personalSwingRef: null,
      personalStrideSource: null, // 'calibrated' | 'manual' | null
      strideActiveSource: 'age_default', // 'age_default' | 'preset' | 'manual' | 'calibrated'
      lastUiRenderAt: 0,
      lastRadarDrawAt: 0,
      player: { x: 0, y: 0, heading: 0 },
      parkCenter: { x: 0, y: 0 },
      strideM: 0.52,
      indoorOriginDeg: null,
      lastBeckonAt: -Infinity,
      lastNoSafeSpawnAnnouncedAt: -Infinity,
      tutorialStartDist: 0,
      radarEditMode: false,
      safeSpots: [],
      osm: {
        mode: 'parks_paths',
        avoidStairs: true,
        preset: '',
        active: false,
        isOfflinePack: false,
        autoOfflinePack: '',
        autoFlippedPathsOnly: false,
        statusKey: 'osmStatusIdle',
        statusArgs: [],
        parks: [],
        paths: [],
        hazards: [],
        streetLines: [],
        majorStreetLines: [],
        barrierLines: [],
        stairPaths: [],
        counts: { parks: 0, paths: 0, hazards: 0, stairs: 0 },
        origin: null,
        fetchedCenter: null,
        fetchedRadiusM: 120,
        lastAutoFetchAt: 0
      },
      outdoorAreaMode: 'radius', // 'radius' | 'area' | 'custom' | 'linear'
      indoorPlayMode: 'radius',  // 'radius' | 'room'
      hasPlayedIndoorBefore: false,
      introHunt: null,
      introHuntCompleted: false,
      introAwaitingChoice: false,
      indoorTrackingConfidence: 'reliable', // 'reliable' | 'interrupted' | 'confirm_required'
      hasPlayedOutdoorBefore: false,
      sessionConfigured: false,
      indoorStarting: false,
      starTokens: 0,
      indoorRoom: {
        phase: 'idle', // 'idle' | 'wall1' | 'wall2'
        wall1M: 0,
        wall2M: 0,
        widthM: 0,
        lengthM: 0,
        halfW: 0,
        halfL: 0,
        legDistM: 0,
        legSteps: 0
      },
      strideCal: {
        active: false,
        steps: 0,
        targetDistM: 5.0
      },
      outdoorSpawnMinM: 15,
      outdoorSpawnMaxM: 30, // 0 = exact distance (outdoorSpawnMinM)
      walkGoalCount: 0, // 0 = off | 3 | 5 | 8
      walkGoalProgress: 0,

      // GPS, heading, and outdoor tracking state
      gpsOrigin: null,
      gpsOriginAccuracy: Infinity,
      gpsAccuracy: null,
      gpsLatestLatLon: null,
      gpsReceiptLagMs: 0,
      lastDisplayedReady: null,
      lastGpsMoveAt: 0,
      lastOutdoorStepAt: 0,
      outdoorMotionSeenAt: 0,
      gpsPendingConfirm: null,
      gpsContradiction: null,
      gpsInterferenceRecovery: null,
      gpsRejectedClusters: [],
      gpsRecoveryEligibility: null,
      gpsRecoveryAwaitingFollowup: false,
      gpsFilterState: null,
      gpsLastContradictionRecoveryAt: 0,
      lastGpsAnyObsAt: 0,
      lastGpsTrustedObsAt: 0,
      lastGpsObsEpochMs: 0,
      gpsWatchIsSim: false,
      gpsUnreliableAnnounced: false,
      lastLeashHeadingDeg: null,
      relativeFallbackOffsetDeg: null,
      lastAbsoluteOrientationAt: 0,
      lastGyroRawCompassDeg: null,
      lastHeadingTickAt: 0,
      wasHiddenWhileRunning: false,
      audioRecoveryOpen: false,

      customZone: {
        phase: 'idle', // 'idle' | 'recording' | 'choose_home'
        draftCorners: [],
        draftMetrics: null,
        announcedLoopClose: false,
        activeZoneId: null,
        activeZone: null,
        localPoly: [],
        metrics: null
      },
      linearRoute: {
        recording: false,
        turnAngleDeg: 25, // 25 | 45 | 90
        draftPoints: [],
        refBearingDeg: null,
        prevLegPt: null,
        activeRouteId: null,
        activeRoute: null,
        localLine: [],
        lastEndpointReached: null,
        leftStartEnough: false,
        lastEndAnnouncedAt: 0
      },
      lastShareUrl: '',
      gpsWatchId: null,
      gpsStarting: false,
      gpsSignalLost: false,
      indoorFallbackControls: false,
      permissions: { geolocation: 'prompt', orientation: 'prompt', motion: 'prompt' },
      hasAbsoluteCompass: false,
      wakeLock: null,

      // Gameplay, encounters, scoring & timers
      targets: [],
      activeRiddle: null,
      activeMovement: null,
      movementChallengesEnabled: true,
      movementOpenedAt: 0,
      movementHintTimerId: null,
      usedMovementIds: {},
      tutorialStep: 0,
      tutorialTimerId: null,
      tutorialPendingAction: null,
      lastTickAt: initialPerf,
      lastAlignChimeAt: 0,
      lastHomePulseAt: 0,
      lastBoundaryWarnAt: 0,
      boundaryOutActive: false,
      boundaryNearWarned: false,
      boundaryPriorityUntil: 0,
      lastShakeAt: 0,
      roundStartedAt: initialEpoch,
      roundHints: 0,
      roundAttempts: 0,
      score: 0,
      level: 1,
      streak: 0,
      catchesTotal: 0,
      roundEscapes: 0,
      hintsSinceLastCatch: 0,
      emptyHuntElapsedSec: 0,
      pendingRespawns: [],
      hudFlashText: '',
      hudFlashType: '',
      hudFlashUntil: 0,
      levelBannerOpen: false,
      levelBannerAutoCloseAt: 0,
      levelVoiceTimerId: null,
      riddleAudioTimerId: null,
      collectionPreviewTimerId: null,
      collectionPreviewPlaying: false,
      collectionChorusPlaying: false,
      collectionChorusStarting: false,
      collectionChorusTimers: [],
      collectionChorusNodes: [],
      activeCountPref: 'auto',
      dirStyle: 'clock',
      distStyle: 'meters',
      headingMode: 'compass',
      headsetMode: 'handsfree',
      riddleOpenedAt: 0,
      lastHeadsetActionAt: 0,
      lastMediaMetaAt: 0,
      headingOffsetDeg: 0,
      lastRawCompassDeg: null,
      riddlesUserOverride: null,
      riddlesExplicitUserSet: false,
      usedRiddleKeys: {},
      callHomeActive: false,
      lastCallHomePulseAt: 0,
      homePortalOverride: null,
      carriedCreatures: [],
      portalDeliveredTotal: 0,
      portalAnnouncedNear: false,
      portalBeaconHoldUntil: 0,
      lastPortalBeaconAt: 0,
      lastPortalBeaconDuck: 1.0,
      lastAnyCreatureCallAt: 0,
      lastAmbientBreezeAt: 0,
      deferredPortalRespawn: null,
      announcedChapterUnlocks: null,
      accomplishmentHoldUntil: 0,
      srBusyUntilMs: 0,
      voiceSeqId: 0,
      om: {
        walkedMetersTotal: 0,
        walkedSinceCatch: 0,
        leftCatches: 0,
        leftSecSum: 0,
        rightCatches: 0,
        rightSecSum: 0,
        efficiencies: [],
        events: []
      },
      settingsOpen: false,
      collectionOpen: false,
      onboardingDone: false,
      cviFocus: false,
      toneStyle: 'fairytale',
      radarPeekActive: false,
      radarPeekTimerId: null
    };

    if (cfg.seal && typeof Object.seal === 'function') {
      Object.seal(state);
    }
    return state;
  }

  /**
   * Derive the discrete high-level session phase from live flags.
   * @param {object} s
   * @returns {string}
   */
  function getSessionPhase(s) {
    if (!s) return SESSION_PHASE.IDLE;
    if (s.audioRecoveryOpen) return SESSION_PHASE.AUDIO_RECOVERY;
    if (s.indoorTrackingConfidence === 'confirm_required') return SESSION_PHASE.POSITION_RECOVERY;
    if (s.introAwaitingChoice) return SESSION_PHASE.INTRO_CHOICE;
    if (s.running) return SESSION_PHASE.RUNNING;
    return SESSION_PHASE.PAUSED;
  }

  const api = {
    SESSION_PHASE,
    ACTIVE_ENCOUNTER,
    createInitialGameState,
    getSessionPhase
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.CoreStateSchema = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

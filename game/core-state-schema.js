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
 *   - STATE_OWNERSHIP_DOMAINS
 *   - createInitialGameState(opts?) -> GameState (optionally Object.seal'd in dev/test)
 *   - getSessionPhase(state) -> string
 *   - assertStateInvariants(targetState, opts?) -> { ok: boolean, violations: string[] }
 *   - resetDomain(targetState, domainName, opts?) -> object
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
   * Explicit 15-domain state ownership map covering 100% (184/184) of active state keys.
   * ownerModule and allowedMutators reflect actual real writer modules verified by AST analysis.
   */
  const STATE_OWNERSHIP_DOMAINS = Object.freeze({
    application: Object.freeze({
      ownerModule: 'game/ui-settings.js',
      allowedMutators: ['game/app.js', 'game/ops-share-links.js', 'game/play-controls.js', 'game/play-encounter.js', 'game/play-movement.js', 'game/play-portal.js', 'game/play-riddle.js', 'game/play-spawn.js', 'game/session-indoor.js', 'game/ui-a11y.js', 'game/ui-gameplay-bindings.js', 'game/ui-hud.js', 'game/ui-settings-bindings.js'],
      keys: ['activeTab', 'settingsOpen', 'collectionOpen', 'quickDrawerOpen', 'quickDrawerPane', 'radarEditMode', 'radarPeekActive', 'radarPeekTimerId', 'hudFlashText', 'hudFlashType', 'hudFlashUntil', 'levelBannerOpen', 'levelBannerAutoCloseAt', 'levelVoiceTimerId', 'lastUiRenderAt', 'lastRadarDrawAt', 'lastShareUrl', 'collectionPreviewPlaying', 'collectionPreviewTimerId'],
      persisted: false,
      resetPolicy: 'transient_ui_reset',
      invariants: 'UI overlay flags are booleans; timers are null or timer handles; render timestamps are finite numbers.'
    }),
    session: Object.freeze({
      ownerModule: 'game/play-modes.js',
      allowedMutators: ['game/app.js', 'game/audio-creatures.js', 'game/flow-onboarding.js', 'game/flow-tutorial.js', 'game/ops-lifecycle.js', 'game/play-controls.js', 'game/play-encounter.js', 'game/play-portal.js', 'game/play-spawn.js', 'game/play-tick.js', 'game/session-indoor.js', 'game/ui-gameplay-bindings.js', 'game/ui-settings-bindings.js'],
      keys: ['running', 'hasStartedOnce', 'mode', 'sessionConfigured', 'indoorStarting', 'gpsStarting', 'wasHiddenWhileRunning', 'lastTickAt', 'roundStartedAt', 'lastDisplayedReady', 'hasPlayedIndoorBefore', 'hasPlayedOutdoorBefore', 'onboardingDone', 'introHunt', 'introHuntCompleted', 'introAwaitingChoice'],
      persisted: true,
      resetPolicy: 'reset_runtime_keep_history',
      invariants: 'mode is indoor|sim|gps; indoorStarting and gpsStarting are never both true; timestamps are finite numbers.'
    }),
    gameplay: Object.freeze({
      ownerModule: 'game/play-encounter.js',
      allowedMutators: ['game/app.js', 'game/flow-tutorial.js', 'game/learn-hub-controller.js', 'game/ops-dev-api.js', 'game/play-controls.js', 'game/play-custom-zone.js', 'game/play-linear-route.js', 'game/play-modes.js', 'game/play-movement.js', 'game/play-portal.js', 'game/play-sensors.js', 'game/play-spawn.js', 'game/play-tick.js', 'game/ui-gameplay-bindings.js', 'game/ui-hud.js', 'game/ui-settings-bindings.js', 'game/ui-settings.js'],
      keys: ['player', 'parkCenter', 'score', 'level', 'streak', 'starTokens', 'catchesTotal', 'roundAttempts', 'roundHints', 'roundEscapes', 'hintsSinceLastCatch', 'emptyHuntElapsedSec', 'walkGoalProgress', 'boundaryOutActive', 'boundaryNearWarned', 'boundaryPriorityUntil', 'lastBoundaryWarnAt', 'lastAlignChimeAt', 'lastHomePulseAt', 'callHomeActive', 'lastCallHomePulseAt', 'accomplishmentHoldUntil'],
      persisted: true,
      resetPolicy: 'session_reset_keep_progress',
      invariants: 'score/streak/starTokens/counters are finite and >= 0; level >= 1; player.x/y/heading are finite numbers.'
    }),
    encounter: Object.freeze({
      ownerModule: 'game/play-movement.js',
      allowedMutators: ['game/app.js', 'game/play-controls.js', 'game/play-encounter.js', 'game/play-riddle.js'],
      keys: ['activeRiddle', 'riddleOpenedAt', 'riddleAudioTimerId', 'activeMovement', 'movementOpenedAt', 'movementHintTimerId', 'lastBeckonAt', 'lastHeadsetActionAt'],
      persisted: false,
      resetPolicy: 'clear_on_stop_or_mode_switch',
      invariants: 'activeRiddle and activeMovement are never both active simultaneously; opened timestamps are finite.'
    }),
    creature: Object.freeze({
      ownerModule: 'game/play-spawn.js',
      allowedMutators: ['game/app.js', 'game/flow-tutorial.js', 'game/ops-dev-api.js', 'game/play-controls.js', 'game/play-encounter.js', 'game/play-portal.js', 'game/play-tick.js', 'game/ui-hud.js', 'game/ui-settings-bindings.js'],
      keys: ['targets', 'pendingRespawns', 'carriedCreatures', 'lastAnyCreatureCallAt', 'lastNoSafeSpawnAnnouncedAt'],
      persisted: false,
      resetPolicy: 'clear_on_round_reset',
      invariants: 'targets, pendingRespawns, and carriedCreatures are bounded arrays.'
    }),
    portal: Object.freeze({
      ownerModule: 'game/play-portal.js',
      allowedMutators: ['game/app.js', 'game/flow-tutorial.js', 'game/play-controls.js', 'game/play-encounter.js', 'game/play-spawn.js', 'game/play-tick.js', 'game/ui-gameplay-bindings.js', 'game/ui-settings-bindings.js', 'game/ui-settings.js'],
      keys: ['portalDeliveredTotal', 'portalAnnouncedNear', 'portalBeaconHoldUntil', 'lastPortalBeaconAt', 'lastPortalBeaconDuck', 'deferredPortalRespawn', 'announcedChapterUnlocks'],
      persisted: false,
      resetPolicy: 'clear_on_round_reset',
      invariants: 'portalDeliveredTotal is finite and >= 0; beacon duck factor is numeric.'
    }),
    tutorial: Object.freeze({
      ownerModule: 'game/flow-tutorial.js',
      allowedMutators: ['game/app.js', 'game/play-controls.js', 'game/play-encounter.js', 'game/ui-gameplay-bindings.js'],
      keys: ['tutorialStep', 'tutorialTimerId', 'tutorialPendingAction', 'tutorialStartDist'],
      persisted: false,
      resetPolicy: 'clear_on_tutorial_exit',
      invariants: 'tutorialStep is finite and >= 0; tutorialStartDist is finite.'
    }),
    adventure: Object.freeze({
      ownerModule: 'game/session-outdoor.js',
      allowedMutators: ['game/app.js', 'game/flow-onboarding.js', 'game/ops-share-links.js', 'game/play-custom-zone.js', 'game/play-linear-route.js', 'game/play-modes.js', 'game/play-sensors.js', 'game/play-tick.js', 'game/session-indoor.js', 'game/ui-hud.js', 'game/ui-settings-bindings.js', 'game/ui-settings.js'],
      keys: ['osm', 'customZone', 'linearRoute', 'indoorRoom', 'safeSpots', 'outdoorAreaMode', 'indoorPlayMode', 'playRadiusM', 'indoorRadiusM', 'indoorCatchRadiusM', 'outdoorSpawnMinM', 'outdoorSpawnMaxM', 'jumpLureM', 'homePortalOverride'],
      persisted: true,
      resetPolicy: 'persist_area_definitions',
      invariants: 'indoorPlayMode is radius|room; outdoorAreaMode is radius|area|custom|linear; safeSpots is a bounded array.'
    }),
    audio: Object.freeze({
      ownerModule: 'game/audio-director.js',
      allowedMutators: ['game/app.js', 'game/audio-creatures.js', 'game/audio-recovery.js', 'game/play-tick.js'],
      keys: ['audioRecoveryOpen', 'collectionChorusPlaying', 'collectionChorusStarting', 'collectionChorusTimers', 'collectionChorusNodes', 'lastMediaMetaAt', 'voiceSeqId', 'srBusyUntilMs', 'lastAmbientBreezeAt', 'wakeLock'],
      persisted: false,
      resetPolicy: 'clear_on_audio_teardown',
      invariants: 'collectionChorusTimers and collectionChorusNodes are bounded arrays; voiceSeqId is finite and >= 0.'
    }),
    sensor: Object.freeze({
      ownerModule: 'game/play-sensors.js',
      allowedMutators: ['engine/indoor-session.js', 'game/app.js', 'game/play-controls.js', 'game/play-modes.js', 'game/play-tick.js', 'game/session-indoor.js', 'game/ui-settings-bindings.js'],
      keys: ['permissions', 'hasOrientationHeading', 'hasAbsoluteCompass', 'lastOrientationAt', 'lastOrientationPacketAt', 'lastAbsoluteOrientationAt', 'lastMotionEventAt', 'lastGyroValidAt', 'lastGyroRawCompassDeg', 'lastRawCompassDeg', 'lastHeadingTickAt', 'headingOffsetDeg', 'relativeFallbackOffsetDeg', 'lastLeashHeadingDeg', 'indoorOriginDeg', 'lastIndoorStepAt', 'lastOutdoorStepAt', 'outdoorMotionSeenAt', 'lastShakeAt', 'indoorSensorWatchdogAnchorAt', 'indoorSensorGapWindow', 'indoorFallbackControls', 'strideCal'],
      persisted: false,
      resetPolicy: 'clear_on_sensor_restart',
      invariants: 'indoorSensorGapWindow is a bounded array; timestamps are finite numbers.'
    }),
    tracking: Object.freeze({
      ownerModule: 'game/play-modes.js',
      allowedMutators: ['game/app.js', 'game/flow-tutorial.js', 'game/ops-dev-api.js', 'game/play-custom-zone.js', 'game/play-linear-route.js', 'game/play-sensors.js', 'game/play-tick.js'],
      keys: ['gpsOrigin', 'gpsOriginAccuracy', 'gpsAccuracy', 'gpsLatestLatLon', 'gpsReceiptLagMs', 'lastGpsMoveAt', 'lastGpsAnyObsAt', 'lastGpsTrustedObsAt', 'lastGpsObsEpochMs', 'gpsWatchId', 'gpsWatchIsSim', 'gpsSignalLost', 'gpsUnreliableAnnounced', 'gpsPendingConfirm', 'gpsContradiction', 'gpsInterferenceRecovery', 'gpsRejectedClusters', 'gpsRecoveryEligibility', 'gpsRecoveryAwaitingFollowup', 'gpsFilterState', 'gpsLastContradictionRecoveryAt', 'indoorTrackingConfidence'],
      persisted: false,
      resetPolicy: 'clear_on_tracking_restart',
      invariants: 'indoorTrackingConfidence is reliable|interrupted|confirm_required; gpsRejectedClusters is a bounded array.'
    }),
    accessibility: Object.freeze({
      ownerModule: 'game/ui-settings-bindings.js',
      allowedMutators: ['game/app.js', 'game/ui-settings.js'],
      keys: ['cviFocus', 'displayMode', 'dirStyle', 'distStyle', 'headsetMode', 'showRadar', 'showHud', 'showStats', 'showCreatures', 'showComputerControls', 'indoorStepTick', 'toneStyle'],
      persisted: true,
      resetPolicy: 'persist_user_prefs',
      invariants: 'displayMode is simple|visual; visibility toggles are booleans.'
    }),
    preferences: Object.freeze({
      ownerModule: 'game/ui-settings-bindings.js',
      allowedMutators: ['game/app.js', 'game/session-indoor.js', 'game/ui-gameplay-bindings.js', 'game/ui-settings.js'],
      keys: ['lang', 'difficulty', 'ageProfile', 'activeCountPref', 'simTurnStepDeg', 'indoorStepSens', 'indoorHeadingMode', 'headingMode', 'movementChallengesEnabled', 'riddlesUserOverride', 'riddlesExplicitUserSet', 'walkGoalCount', 'strideProfile', 'adaptiveStride', 'strideM', 'strideActiveSource'],
      persisted: true,
      resetPolicy: 'persist_user_prefs',
      invariants: 'difficulty is easy|medium|hard; ageProfile is under6|age6to12|adult; indoorStepSens and heading modes use valid enums.'
    }),
    persistence: Object.freeze({
      ownerModule: 'game/app.js',
      allowedMutators: ['game/play-riddle.js', 'game/session-indoor.js', 'game/ui-settings-bindings.js'],
      keys: ['personalStrideM', 'personalSwingRef', 'personalStrideSource', 'usedRiddleKeys', 'usedMovementIds'],
      persisted: true,
      resetPolicy: 'persist_durable_records',
      invariants: 'usedRiddleKeys and usedMovementIds are non-null plain objects; personalStrideM is null or positive finite.'
    }),
    diagnostics: Object.freeze({
      ownerModule: 'game/play-encounter.js',
      allowedMutators: ['game/app.js', 'game/flow-tutorial.js', 'game/play-portal.js', 'game/ui-gameplay-bindings.js'],
      keys: ['om'],
      persisted: false,
      resetPolicy: 'clear_on_session_reset',
      invariants: 'om.efficiencies and om.events are bounded arrays; counters are non-negative.'
    })
  });

  // Freeze nested metadata arrays at runtime while keeping plain ArrayExpression literals for AST tooling.
  for (const domainName of Object.keys(STATE_OWNERSHIP_DOMAINS)) {
    const def = STATE_OWNERSHIP_DOMAINS[domainName];
    Object.freeze(def.allowedMutators);
    Object.freeze(def.keys);
  }

  const OK_INVARIANT_RESULT = Object.freeze({ ok: true, violations: Object.freeze([]) });

  const NON_NEGATIVE_COUNTERS = Object.freeze([
    'score', 'streak', 'starTokens', 'catchesTotal',
    'roundAttempts', 'roundHints', 'roundEscapes',
    'hintsSinceLastCatch', 'emptyHuntElapsedSec',
    'walkGoalProgress', 'portalDeliveredTotal',
    'tutorialStep', 'voiceSeqId'
  ]);

  const VALID_ENUMS = Object.freeze({
    mode: Object.freeze(['indoor', 'sim', 'gps']),
    indoorTrackingConfidence: Object.freeze(['reliable', 'interrupted', 'confirm_required']),
    difficulty: Object.freeze(['easy', 'medium', 'hard']),
    activeTab: Object.freeze(['play', 'collection', 'settings']),
    displayMode: Object.freeze(['simple', 'visual']),
    indoorPlayMode: Object.freeze(['radius', 'room']),
    outdoorAreaMode: Object.freeze(['radius', 'area', 'custom', 'linear']),
    ageProfile: Object.freeze(['under6', 'age6to12', 'adult']),
    indoorStepSens: Object.freeze(['very_light', 'light', 'medium', 'firm']),
    indoorHeadingMode: Object.freeze(['gyro', 'compass']),
    headingMode: Object.freeze(['compass', 'auto', 'course'])
  });

  const BOUNDED_ARRAYS = Object.freeze([
    ['targets', 200],
    ['pendingRespawns', 200],
    ['carriedCreatures', 100],
    ['safeSpots', 500],
    ['indoorSensorGapWindow', 500],
    ['gpsRejectedClusters', 500],
    ['collectionChorusTimers', 500],
    ['collectionChorusNodes', 500]
  ]);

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

  function _checkNonNegativeCounters(targetState, violations) {
    for (let i = 0; i < NON_NEGATIVE_COUNTERS.length; i += 1) {
      const key = NON_NEGATIVE_COUNTERS[i];
      const val = targetState[key];
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
        violations.push(`${key} must be a finite number >= 0 (got ${String(val)})`);
      }
    }
    if (typeof targetState.level !== 'number' || !Number.isFinite(targetState.level) || targetState.level < 1) {
      violations.push(`level must be a finite number >= 1 (got ${String(targetState.level)})`);
    }
  }

  function _checkPlayerCoords(targetState, violations) {
    const p = targetState.player;
    if (!p || typeof p !== 'object') {
      violations.push('player must be a non-null object');
      return;
    }
    if (!Number.isFinite(p.x)) violations.push(`player.x must be finite (got ${String(p.x)})`);
    if (!Number.isFinite(p.y)) violations.push(`player.y must be finite (got ${String(p.y)})`);
    if (!Number.isFinite(p.heading)) violations.push(`player.heading must be finite (got ${String(p.heading)})`);
  }

  function _checkValidEnums(targetState, violations) {
    const enumKeys = Object.keys(VALID_ENUMS);
    for (let i = 0; i < enumKeys.length; i += 1) {
      const key = enumKeys[i];
      const allowed = VALID_ENUMS[key];
      const val = targetState[key];
      if (allowed.indexOf(val) === -1) {
        violations.push(`${key} has invalid enum value (${String(val)})`);
      }
    }
  }

  function _checkBoundedArrayField(obj, key, maxLen, label, violations) {
    const arr = obj[key];
    if (!Array.isArray(arr)) {
      violations.push(`${label} must be an array`);
    } else if (arr.length > maxLen) {
      violations.push(`${label} length ${arr.length} exceeds bound ${maxLen}`);
    }
  }

  function _checkBoundedArrays(targetState, violations) {
    for (let i = 0; i < BOUNDED_ARRAYS.length; i += 1) {
      const entry = BOUNDED_ARRAYS[i];
      _checkBoundedArrayField(targetState, entry[0], entry[1], entry[0], violations);
    }
  }

  function _checkOmAndContradictions(targetState, violations) {
    if (targetState.om && typeof targetState.om === 'object') {
      _checkBoundedArrayField(targetState.om, 'efficiencies', 10000, 'om.efficiencies', violations);
      _checkBoundedArrayField(targetState.om, 'events', 10000, 'om.events', violations);
    }
    if (targetState.activeRiddle && targetState.activeMovement) {
      violations.push('contradictory active flags: activeRiddle and activeMovement are both active');
    }
    if (targetState.indoorStarting && targetState.gpsStarting) {
      violations.push('contradictory active flags: indoorStarting and gpsStarting are both true');
    }
  }

  /**
   * Lightweight dev/test-only state invariant checker.
   * Zero-allocation fast path when disabled (opts.enabled === false) or when valid.
   * @param {object} targetState
   * @param {{ enabled?: boolean, throwOnError?: boolean, throw?: boolean }} [opts]
   * @returns {{ ok: boolean, violations: string[] }}
   */
  function assertStateInvariants(targetState, opts) {
    const cfg = (opts && typeof opts === 'object') ? opts : null;
    if (cfg && cfg.enabled === false) return OK_INVARIANT_RESULT;

    const violations = [];
    if (!targetState || typeof targetState !== 'object' || Array.isArray(targetState)) {
      violations.push('state must be a non-null plain object');
    } else {
      _checkNonNegativeCounters(targetState, violations);
      _checkPlayerCoords(targetState, violations);
      _checkValidEnums(targetState, violations);
      _checkBoundedArrays(targetState, violations);
      _checkOmAndContradictions(targetState, violations);
    }

    if (violations.length === 0) return OK_INVARIANT_RESULT;

    if (cfg && (cfg.throwOnError || cfg.throw)) {
      const err = new Error(`State invariant violation: ${violations.join('; ')}`);
      err.violations = violations;
      throw err;
    }

    return { ok: false, violations };
  }

  /**
   * Reset a single state ownership domain to fresh initial defaults without deep cloning.
   * When targetState is provided and opts.apply !== false, applies defaults directly onto
   * targetState and returns targetState; otherwise returns a fresh object with only that
   * domain's default fields.
   * @param {object | null | undefined} targetState
   * @param {string} domainName
   * @param {{ apply?: boolean, nowPerfMs?: number, nowEpochMs?: number }} [opts]
   * @returns {object}
   */
  function resetDomain(targetState, domainName, opts) {
    if (!Object.prototype.hasOwnProperty.call(STATE_OWNERSHIP_DOMAINS, domainName)) {
      throw new RangeError(`Unknown state ownership domain: ${String(domainName)}`);
    }
    const cfg = (opts && typeof opts === 'object') ? opts : {};
    const domain = STATE_OWNERSHIP_DOMAINS[domainName];
    const fresh = createInitialGameState({
      nowPerfMs: cfg.nowPerfMs,
      nowEpochMs: cfg.nowEpochMs
    });
    const shouldApply = Boolean(targetState && typeof targetState === 'object' && cfg.apply !== false);
    const dest = shouldApply ? targetState : {};
    for (let i = 0; i < domain.keys.length; i += 1) {
      const key = domain.keys[i];
      dest[key] = fresh[key];
    }
    return dest;
  }

  const api = {
    SESSION_PHASE,
    ACTIVE_ENCOUNTER,
    STATE_OWNERSHIP_DOMAINS,
    createInitialGameState,
    getSessionPhase,
    assertStateInvariants,
    resetDomain
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.CoreStateSchema = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

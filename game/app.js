(() => {
  const PdrMotion = (typeof window !== 'undefined' && window.AudioGameEngine && window.AudioGameEngine.PdrMotion)
    ? window.AudioGameEngine.PdrMotion
    : null;
  const Geo = (typeof window !== 'undefined' && window.AudioGameEngine && window.AudioGameEngine.SpatialGeometry)
    ? window.AudioGameEngine.SpatialGeometry
    : null;
  const SpatialAudio = (typeof window !== 'undefined' && window.AudioGameEngine && window.AudioGameEngine.SpatialAudio)
    ? window.AudioGameEngine.SpatialAudio
    : null;
  const GpsNav = (typeof window !== 'undefined' && window.AudioGameEngine && window.AudioGameEngine.GpsNavigator)
    ? window.AudioGameEngine.GpsNavigator
    : null;
  const AudioWorld = (typeof window !== 'undefined' && window.AudioGameEngine && window.AudioGameEngine.AudioWorld)
    ? window.AudioGameEngine.AudioWorld
    : null;
  const HljodleitSounds = (typeof window !== 'undefined' && window.HljodleitSounds)
    ? window.HljodleitSounds
    : null;
  const HljodleitI18N = (typeof window !== 'undefined' && window.HljodleitI18N)
    ? window.HljodleitI18N
    : null;
  const HljodleitContent = (typeof window !== 'undefined' && window.HljodleitContent)
    ? window.HljodleitContent
    : null;
  const HljodleitRules = (typeof window !== 'undefined' && window.HljodleitRules)
    ? window.HljodleitRules
    : null;
  if (!PdrMotion) throw new Error('AudioGameEngine.PdrMotion must be loaded before index.html');
  if (!Geo) throw new Error('AudioGameEngine.SpatialGeometry must be loaded before index.html');
  if (!SpatialAudio) throw new Error('AudioGameEngine.SpatialAudio must be loaded before index.html');
  if (!GpsNav) throw new Error('AudioGameEngine.GpsNavigator must be loaded before index.html');
  if (!AudioWorld) throw new Error('AudioGameEngine.AudioWorld must be loaded before index.html');
  if (!HljodleitSounds) throw new Error('HljodleitSounds must be loaded before index.html');
  if (!HljodleitI18N) throw new Error('HljodleitI18N must be loaded before index.html');
  if (!HljodleitContent) throw new Error('HljodleitContent must be loaded before index.html');
  if (!HljodleitRules) throw new Error('HljodleitRules must be loaded before index.html');
  const { I18N, HELP_CONTENT } = HljodleitI18N;
  const { CREATURES, CREATURE_FACTS, MOVEMENT_HINTS, MOVEMENT_CHALLENGES, STORYBOOK_CHAPTERS, OSM_PRESETS } = HljodleitContent;
  const { LEVEL_CONFIGS, getLevelConfig, getLevelForScore, getMismatchHintId } = HljodleitRules;
  const {
    computeDistanceCues, HeadShadowPanner, createSoftReverb, computeBufferNormGain,
    base64ToArrayBuffer, LruBufferCache, createAudioGraph, assertPlaybackAudioSession,
    buildSilentWavDataUri, triggerHaptic: haptic
  } = SpatialAudio;
  const {
    normalizeDeg, smoothHeading, relativeAngleDeg, clockFaceFromRelDeg, snapMetersForSpeech,
    gpsToMeters, computeLatLonPathMeters, roundCoord6,
    pointInPolygon, pointToSegmentDist, pointToPolylineDist, segmentsIntersect,
    segmentIntersectsPolyline, segmentsProperlyIntersect, distToPolygonEdge,
    isPolygonSelfIntersecting, findSafeInteriorPoint, computePolygonMetrics,
    isInsidePolygonWithInset, isInsideRectBounds,
    closestPointOnPolyline, pointAlongPolyline, getPolylineTurnVertices,
    simplifyLinearRoutePoints, samplePolylinePoints,
    parseOverpassToLocalMap, evaluateOsmPointSafety, isInsideOsmAreaData, sampleOsmPaths,
    encodeSharePayload: encodeOutdoorSharePayload,
    decodeSharePayload: decodeOutdoorSharePayload
  } = Geo;
  // Development-only deterministic clock, RNG & simulation hooks (strictly inactive in normal play)
  const DEV_SIM_ENABLED = Boolean(
    typeof window !== 'undefined' && (
      window.__ENABLE_SOUNDSEEKERS_DEV__ === true ||
      (typeof location !== 'undefined' && /[?&]devsim=1(?:&|$)/.test(location.search || ''))
    )
  );
  const devSim = {
    clockOverride: false,
    perfMs: typeof performance !== 'undefined' ? performance.now() : 0,
    epochMs: Date.now(),
    nextTimerId: 1,
    timers: new Map(),
    networkMode: 'online', // 'online' | 'offline' | 'error'
    mockOsmPayload: null,
    permissions: { geolocation: null, orientation: null, motion: null },
    geoWatchSuccess: null,
    geoWatchError: null,
    geoWatchNextId: 9000,
    sensorsUnavailable: false,
    lastSpokenText: ''
  };
  let devPrng = null;
  function setSeededRng(seed) {
    let a = (Number(seed) >>> 0) || 1;
    devPrng = () => {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t0 = Math.imul(a ^ (a >>> 15), 1 | a);
      t0 = (t0 + Math.imul(t0 ^ (t0 >>> 7), 61 | t0)) ^ t0;
      return ((t0 ^ (t0 >>> 14)) >>> 0) / 4294967296;
    };
  }
  function clearSeededRng() { devPrng = null; }
  const rand = () => (devPrng ? devPrng() : Math.random());
  const nowPerf = () => (devSim.clockOverride ? devSim.perfMs : performance.now());
  const nowEpoch = () => (devSim.clockOverride ? devSim.epochMs : Date.now());
  function schedTimeout(fn, delayMs) {
    if (!devSim.clockOverride) return setTimeout(fn, delayMs);
    const id = `devt_${devSim.nextTimerId++}`;
    devSim.timers.set(id, { dueAt: devSim.perfMs + Math.max(0, Number(delayMs) || 0), fn });
    return id;
  }
  function clearSchedTimeout(id) {
    if (id === null || id === undefined) return;
    if (typeof id === 'string' && id.startsWith('devt_')) {
      devSim.timers.delete(id);
      return;
    }
    clearTimeout(id);
  }

  const TRAILING_ICON_RE = /^(.*?)\s+((?:[\p{Extended_Pictographic}\p{Emoji_Presentation}\u2190-\u21FF\u25A0-\u27BF\u2B00-\u2BFF]\uFE0F?)+)$/u;
  function stripTrailingIcon(text) {
    const s = String(text ?? '');
    const m = s.match(TRAILING_ICON_RE);
    return m && m[1] ? m[1] : s;
  }
  function setTextIfChanged(el, text) {
    if (!el || text === undefined) return false;
    const next = String(text);
    el._lastRichLabel = undefined;
    if (el.textContent === next) return false;
    el.textContent = next;
    return true;
  }

  function setAttrIfChanged(el, attr, val) {
    if (!el || val === undefined) return false;
    const next = String(val);
    if (el.getAttribute(attr) === next) return false;
    el.setAttribute(attr, next);
    return true;
  }

  function setValIfChanged(el, val) {
    if (!el || val === undefined) return false;
    if (typeof document !== 'undefined' && document.activeElement === el) return false;
    const next = String(val);
    if (el.value === next) return false;
    el.value = next;
    return true;
  }

  function setLabelWithIcon(el, text) {
    if (!el || text === undefined) return;
    const s = String(text);
    if (el._lastRichLabel === s) return;
    el._lastRichLabel = s;
    const m = s.match(TRAILING_ICON_RE);
    if (!m || !m[1]) {
      el.textContent = s;
      return;
    }
    el.textContent = '';
    el.appendChild(document.createTextNode(m[1]));
    const iconSpan = document.createElement('span');
    iconSpan.setAttribute('aria-hidden', 'true');
    iconSpan.textContent = ` ${m[2]}`;
    el.appendChild(iconSpan);
  }

  // =========================================================================
  // 1. Translations (Icelandic default, English, Danish)
  // =========================================================================
  // I18N loaded from game/i18n.js

  // =========================================================================
  // 2. Creatures & Riddles (using Piper embedded clips keyed by lang|id|key)
  // =========================================================================
  // CREATURES loaded from game/content.js

  // =========================================================================
  // 2a. Trilingual Movement Challenge Bank (90 challenges + 10 retry hints)
  // =========================================================================
  // MOVEMENT_HINTS and MOVEMENT_CHALLENGES loaded from game/content.js

  // =========================================================================
  // 2b. Point-Based Level Progression, Speed-Catch & Respawn Rules (game/rules.js)
  // =========================================================================
  function isRiddlesActive() {
    if (state.tutorialStep > 0) {
      if (state.ageProfile === 'under6' && !chkRiddlesEnabled.checked) return false;
      return true;
    }
    return !!chkRiddlesEnabled.checked;
  }

  function getActiveLevelRules() {
    return HljodleitRules.computeActiveLevelRules({
      level: state.level,
      difficulty: state.difficulty,
      ageProfile: state.ageProfile,
      calmMode: !!(chkCalmMode && chkCalmMode.checked),
      activeCountPref: state.activeCountPref,
      riddlesActive: isRiddlesActive()
    });
  }

  // =========================================================================
  // 3 & 4. Binaural Spatializer (engine/spatial-audio.js) & Sound Pack (game/sounds.js)
  // =========================================================================
  // CREATURE_FACTS loaded from game/content.js

  // =========================================================================
  // 5. Game State & Embedded Piper/SFX Audio Engine
  // =========================================================================
  const state = {
    lang: 'is',
    difficulty: 'easy', // 'easy' | 'medium' | 'hard'
    playRadiusM: 35, // Configurable 12m–150m
    running: false,
    hasStartedOnce: false,
    mode: 'indoor', // Default starting state: 'indoor' | 'sim' (Phone) | 'gps' (Outdoor)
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
    indoorStepTick: true,
    indoorHeadingMode: 'gyro', // 'gyro' (3D Gyro default indoors, ignores metal) | 'compass' (CoreMotion/Auto)
    hasOrientationHeading: false,
    lastOrientationAt: 0,
    strideProfile: 'child_older', // 'child_young' | 'child_older' | 'adult' | 'custom'
    adaptiveStride: true,
    lastUiRenderAt: 0,
    player: { x: 0, y: 0, heading: 0 },
    parkCenter: { x: 0, y: 0 },
    strideM: 0.52,
    indoorOriginDeg: null,
    lastBeckonAt: 0,
    tutorialStartDist: 0,
    radarEditMode: false,
    safeSpots: [],
    osm: {
      mode: 'parks_paths',
      avoidStairs: true,
      preset: '',
      active: false,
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
    indoorPlayMode: 'radius', // 'radius' | 'room'
    hasPlayedIndoorBefore: false,
    hasPlayedOutdoorBefore: false,
    sessionConfigured: false,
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
    outdoorSpawnMinM: 15,
    outdoorSpawnMaxM: 30, // 0 = exact distance (outdoorSpawnMinM)
    walkGoalCount: 0, // 0 = off | 3 | 5 | 8 outdoor rescues
    walkGoalProgress: 0,
    gpsOrigin: null,
    gpsOriginAccuracy: Infinity,
    gpsAccuracy: null,
    gpsLatestLatLon: null,
    lastGpsMoveAt: 0,
    customZone: {
      phase: 'idle', // 'idle' | 'recording' | 'choose_home'
      draftCorners: [], // [{ lat, lon, acc }]
      draftMetrics: null,
      announcedLoopClose: false,
      activeZoneId: null,
      activeZone: null, // { id, name, corners, home, homeMode, widthM, heightM, areaM2 }
      localPoly: [],    // [{ x, y }] projected in state.gpsOrigin
      metrics: null
    },
    linearRoute: {
      recording: false,
      turnAngleDeg: 25, // 25 | 45 | 90
      draftPoints: [],  // [{ lat, lon, acc, auto }]
      refBearingDeg: null,
      prevLegPt: null,  // trailing ~6m point used to detect clean turn apexes
      activeRouteId: null,
      activeRoute: null, // { id, name, points, turnAngleDeg, lengthM }
      localLine: [],     // [{ x, y }] projected in state.gpsOrigin
      lastEndpointReached: null, // 'start' | 'end' | null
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
    targets: [],
    activeRiddle: null,
    activeMovement: null,
    movementChallengesEnabled: true,
    movementOpenedAt: 0,
    movementHintTimerId: null,
    usedMovementIds: {},
    tutorialStep: 0, // 0 = off, 1 = turn, 2 = hint, 3 = walk, 4 = riddle
    tutorialTimerId: null,
    tutorialPendingAction: null,
    lastTickAt: nowPerf(),
    lastAlignChimeAt: 0,
    lastHomePulseAt: 0,
    lastBoundaryWarnAt: 0,
    lastShakeAt: 0,
    roundStartedAt: nowEpoch(),
    roundHints: 0,
    roundAttempts: 0,
    score: 0,
    level: 1,
    streak: 0,
    catchesTotal: 0,
    levelCatches: 0,
    roundEscapes: 0,
    hintsSinceLastCatch: 0,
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
    collectionChorusTimers: [],
    collectionChorusNodes: [],
    activeCountPref: 'auto', // 'auto' | '1'..'5'
    dirStyle: 'clock',       // 'clock' | 'simple'
    distStyle: 'meters',     // 'meters' | 'words'
    headingMode: 'compass',  // 'compass' | 'auto' | 'course'
    headsetMode: 'handsfree', // 'handsfree' | 'pausesafe' | 'off'
    riddleOpenedAt: 0,
    lastHeadsetActionAt: 0,
    lastMediaMetaAt: 0,
    headingOffsetDeg: 0,
    lastRawCompassDeg: 0,
    riddlesUserOverride: null, // null | 'on' | 'off'
    usedRiddleKeys: {},
    callHomeActive: false,
    lastCallHomePulseAt: 0,
    homePortalOverride: null, // null (auto: ON Indoor, OFF Outdoor/Sim) | 'on' | 'off'
    carriedCreatures: [],
    portalDeliveredTotal: 0,
    portalAnnouncedNear: false,
    lastPortalBeaconAt: 0,
    deferredPortalRespawn: null,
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
    toneStyle: 'fairytale', // 'fairytale' | 'explorer'
    radarPeekActive: false,
    radarPeekTimerId: null
  };

  let audioCtx = null;
  let masterGain = null;
  let compressor = null;
  let sfxBus = null;
  let reverbBus = null;
  let voiceBus = null;
  let reverbNode = null;
  let homePanner = null;
  let tickTimer = null;
  let currentVoiceSource = null;
  let currentVoiceCancel = null;
  let sfxLoadPromise = null;
  const sfxBuffers = {};
  const sfxNormGains = {};
  const MAX_TTS_BUFFER_CACHE = 40;
  const ttsCache = new LruBufferCache(MAX_TTS_BUFFER_CACHE);
  const IS_STANDALONE_AUDIO = Boolean(EMBEDDED_AUDIO && EMBEDDED_AUDIO.tts && Object.keys(EMBEDDED_AUDIO.tts).length > 0);

  function getTtsBuffer(clipId) { return ttsCache.get(clipId); }
  function setTtsBuffer(clipId, buf) { return ttsCache.set(clipId, buf); }
  function clearTtsBuffers() { ttsCache.clear(); }

  const sounds = HljodleitSounds.createSoundPack({
    audio: SpatialAudio,
    getCtx: () => audioCtx,
    getSfxBus: () => sfxBus,
    getVoiceBus: () => voiceBus,
    isStepSoundsEnabled: () => Boolean(chkStepSounds && chkStepSounds.checked),
    haptic
  });
  const {
    playKalimbaNote, playAlignmentChime, playCelebrationFanfare, playLevelUpFanfare,
    playRespawnChime, playTimerTick, playFootstepSound, playCompassTick, playBoundaryRustle,
    playHomeBrookPulse, playScurrySound, playCallHomeBeacon, playFairytalePortalBeacon,
    playFairytalePortalOpenFanfare, playHeadsetAck, playFallbackCreatureNote,
    playTestSweepTone, playRoomCornerChime, playRoomFinishChord, playLinearAutoTurnPing,
    playMovementStepNote, playMovementMismatchTone, playJumpNearChime, playBeckonChime,
    playLinearEndChime, playLinearTurnAheadChime, playHomeCheckInChime,
    playZoneLoopClosePing, playIndoorJumpFallbackChime
  } = sounds;

  const $ = (id) => document.getElementById(id);
  const t = () => I18N[state.lang];

  const gameStage = $('gameStage');
  const srLive = $('srLive');
  const levelHud = $('levelHud');
  const hudLevelBadge = $('hudLevelBadge');
  const hudStreakBadge = $('hudStreakBadge');
  const hudScoreText = $('hudScoreText');
  const hudProgressFill = $('hudProgressFill');
  const hudRuleLine = $('hudRuleLine');
  const victoryCard = $('victoryCard');
  const victoryTitle = $('victoryTitle');
  const victoryStats = $('victoryStats');
  const victoryRule = $('victoryRule');
  const btnPlayAgain = $('btnPlayAgain');
  const btnVictoryCollection = $('btnVictoryCollection');
  const btnCallHome = $('btnCallHome');
  const btnRadarPeek = $('btnRadarPeek');
  const btnBeckon = $('btnBeckon');
  const btnHomeCheckInPlay = $('btnHomeCheckInPlay');
  const chkCviFocus = $('chkCviFocus');
  const mainPlayCard = $('mainPlayCard');
  const cviFocusCard = $('cviFocusCard');
  const cviFocusRing = $('cviFocusRing');
  const cviFocusGlyph = $('cviFocusGlyph');
  const btnCviHint = $('btnCviHint');
  const btnCviAction = $('btnCviAction');
  const btnCviPause = $('btnCviPause');
  const btnCviExit = $('btnCviExit');
  const chkModeIndoor = $('chkModeIndoor');
  const chkModeOutdoor = $('chkModeOutdoor');
  const pillModeIndoor = $('pillModeIndoor');
  const pillModeOutdoor = $('pillModeOutdoor');
  const welcomeCard = $('welcomeCard');
  const btnWelcomeLangIs = $('btnWelcomeLangIs');
  const btnWelcomeLangEn = $('btnWelcomeLangEn');
  const btnWelcomeLangDa = $('btnWelcomeLangDa');
  const btnWelcomeAgeUnder6 = $('btnWelcomeAgeUnder6');
  const btnWelcomeAge6to12 = $('btnWelcomeAge6to12');
  const btnWelcomeAgeAdult = $('btnWelcomeAgeAdult');
  const btnWelcomeSr = $('btnWelcomeSr');
  const btnWelcomeDone = $('btnWelcomeDone');
  const btnWelcomeTutorial = $('btnWelcomeTutorial');
  const btnWelcomeTestAudio = $('btnWelcomeTestAudio');
  const welcomeAgeHint = $('welcomeAgeHint');
  const btnReopenWelcome = $('btnReopenWelcome');
  const chkComputerControls = $('chkComputerControls');
  const strideProfileSelect = $('strideProfileSelect');
  const chkAdaptiveStride = $('chkAdaptiveStride');
  const collectionStats = $('collectionStats');
  const collectionGrid = $('collectionGrid');
  const storybookGrid = $('storybookGrid');
  const btnFairytaleChorus = $('btnFairytaleChorus');
  const btnTutorial = $('btnTutorial');
  const tutorialCard = $('tutorialCard');
  const tutorialStepBadge = $('tutorialStepBadge');
  const tutorialTitle = $('tutorialTitle');
  const tutorialText = $('tutorialText');
  const btnRepeatTutorial = $('btnRepeatTutorial');
  const btnSkipTutorial = $('btnSkipTutorial');
  const mainTabList = $('mainTabList');
  const tabPlay = $('tabPlay');
  const tabCollection = $('tabCollection');
  const tabSettings = $('tabSettings');
  const panelPlay = $('panelPlay');
  const panelCollection = $('panelCollection');
  const panelSettings = $('panelSettings');
  const statsGrid = $('statsGrid');
  const phoneSimPad = $('phoneSimPad');
  const phoneSwipeSurface = $('phoneSwipeSurface');
  const simButtonsWrap = $('simButtonsWrap');
  const displayModeSelect = $('displayModeSelect');
  const chkShowRadar = $('chkShowRadar');
  const chkShowHud = $('chkShowHud');
  const chkShowStats = $('chkShowStats');
  const chkShowCreatures = $('chkShowCreatures');
  const btnTestAudio = $('btnTestAudio');
  const btnSimMode = $('btnSimMode');
  const simTurnStepSelect = $('simTurnStepSelect');
  const btnIndoorStartCenter = $('btnIndoorStartCenter');
  const btnCalibrateHeadingIndoor = $('btnCalibrateHeadingIndoor');
  const indoorRadiusSlider = $('indoorRadiusSlider');
  const indoorRadiusVal = $('indoorRadiusVal');
  const indoorCatchSlider = $('indoorCatchSlider');
  const indoorCatchVal = $('indoorCatchVal');
  const jumpLureSlider = $('jumpLureSlider');
  const jumpLureVal = $('jumpLureVal');
  const stepSensSelect = $('stepSensSelect');
  const ageProfileSelect = $('ageProfileSelect');
  const ageProfileSummary = $('ageProfileSummary');
  const btnQuickSettings = $('btnQuickSettings');
  const btnCloseQuickSettings = $('btnCloseQuickSettings');
  const quickSettingsDrawer = $('quickSettingsDrawer');
  const quickIndoorPane = $('quickIndoorPane');
  const quickOutdoorPane = $('quickOutdoorPane');
  const indoorHeadingSelect = $('indoorHeadingSelect');
  const chkIndoorStepTick = $('chkIndoorStepTick');
  const btnCheckUpdate = $('btnCheckUpdate');
  const langSelect = $('langSelect');
  const diffSelect = $('diffSelect');
  const toneStyleSelect = $('toneStyleSelect');
  const activeCountSelect = $('activeCountSelect');
  const dirStyleSelect = $('dirStyleSelect');
  const distStyleSelect = $('distStyleSelect');
  const headingModeSelect = $('headingModeSelect');
  const headsetModeSelect = $('headsetModeSelect');
  const mediaAnchor = $('mediaAnchor');
  const radiusSlider = $('radiusSlider');
  const radiusVal = $('radiusVal');
  const btnStart = $('btnStart');
  const btnMode = $('btnMode');
  const btnOutdoorRecenter = $('btnOutdoorRecenter');
  const outdoorAreaModeSelect = $('outdoorAreaModeSelect');
  const spawnMinInput = $('spawnMinInput');
  const spawnMaxInput = $('spawnMaxInput');
  const outdoorRadiusWrap = $('outdoorRadiusWrap');
  const gpsStatusText = $('gpsStatusText');
  const btnIndoorMode = $('btnIndoorMode');
  const btnRecenterHome = $('btnRecenterHome');
  const strideSlider = $('strideSlider');
  const strideVal = $('strideVal');
  const safeSpotNameInput = $('safeSpotNameInput');
  const btnAddSafeSpot = $('btnAddSafeSpot');
  const safeSpotRadiusSlider = $('safeSpotRadiusSlider');
  const safeSpotRadiusVal = $('safeSpotRadiusVal');
  const btnToggleRadarEdit = $('btnToggleRadarEdit');
  const btnClearSafeSpots = $('btnClearSafeSpots');
  const safeSpotList = $('safeSpotList');
  const osmModeSelect = $('osmModeSelect');
  const chkAvoidStairs = $('chkAvoidStairs');
  const osmPresetSelect = $('osmPresetSelect');
  const btnFetchOsm = $('btnFetchOsm');
  const osmStatusText = $('osmStatusText');
  const btnCalibrateHeading = $('btnCalibrateHeading');
  const btnRespawn = $('btnRespawn');
  const btnDropHere = $('btnDropHere');
  const routeNameInput = $('routeNameInput');
  const btnSaveRoute = $('btnSaveRoute');
  const btnResetScore = $('btnResetScore');
  const levelRulesList = $('levelRulesList');
  const routeList = $('routeList');
  const omSummaryBox = $('omSummaryBox');
  const btnSpeakOm = $('btnSpeakOm');
  const btnCopyOm = $('btnCopyOm');
  const btnExportOm = $('btnExportOm');
  const walkGoalSelect = $('walkGoalSelect');
  const outdoorCustomZoneWrap = $('outdoorCustomZoneWrap');
  const customZoneStatus = $('customZoneStatus');
  const customZoneIdleRow = $('customZoneIdleRow');
  const customZoneRecordRow = $('customZoneRecordRow');
  const customZoneMoveHomeWrap = $('customZoneMoveHomeWrap');
  const btnZoneStart = $('btnZoneStart');
  const btnZoneMarkCorner = $('btnZoneMarkCorner');
  const btnZoneUndoCorner = $('btnZoneUndoCorner');
  const btnZoneFinishCorners = $('btnZoneFinishCorners');
  const btnZoneCancelRecord = $('btnZoneCancelRecord');
  const btnZoneCancelHome = $('btnZoneCancelHome');
  const btnZoneMoveHome = $('btnZoneMoveHome');
  const customZoneHomeStep = $('customZoneHomeStep');
  const customZoneHomePrompt = $('customZoneHomePrompt');
  const customZoneNameRow = $('customZoneNameRow');
  const customZoneNameInput = $('customZoneNameInput');
  const btnZoneImportToggle = $('btnZoneImportToggle');
  const btnZoneHomeHere = $('btnZoneHomeHere');
  const btnZoneHomeCenter = $('btnZoneHomeCenter');
  const customZoneList = $('customZoneList');
  const outdoorLinearRouteWrap = $('outdoorLinearRouteWrap');
  const linearRouteStatus = $('linearRouteStatus');
  const linearTurnAngleSelect = $('linearTurnAngleSelect');
  const linearRouteIdleRow = $('linearRouteIdleRow');
  const linearClearActiveWrap = $('linearClearActiveWrap');
  const btnLinearStart = $('btnLinearStart');
  const btnLinearUseOsm = $('btnLinearUseOsm');
  const btnLinearImportToggle = $('btnLinearImportToggle');
  const linearRouteNameRow = $('linearRouteNameRow');
  const linearRouteNameInput = $('linearRouteNameInput');
  const linearRouteRecordRow = $('linearRouteRecordRow');
  const btnLinearMarkPt = $('btnLinearMarkPt');
  const btnLinearUndoPt = $('btnLinearUndoPt');
  const btnLinearFinish = $('btnLinearFinish');
  const btnLinearCancel = $('btnLinearCancel');
  const linearRouteList = $('linearRouteList');
  const outdoorImportRow = $('outdoorImportRow');
  const outdoorImportInput = $('outdoorImportInput');
  const btnOutdoorImportApply = $('btnOutdoorImportApply');
  const btnOutdoorImportCancel = $('btnOutdoorImportCancel');
  const shareImportBanner = $('shareImportBanner');
  const shareImportBannerText = $('shareImportBannerText');
  const btnShareBannerOutdoor = $('btnShareBannerOutdoor');
  const btnShareBannerClose = $('btnShareBannerClose');
  const btnAnnounce = $('btnAnnounce');
  const btnInteract = $('btnInteract');
  const modePill = $('modePill');
  const statHeading = $('statHeading');
  const statNearest = $('statNearest');
  const statFound = $('statFound');
  const creatureList = $('creatureList');
  const logBox = $('logBox');
  const radarCanvas = $('radar');
  const radarCtx = radarCanvas.getContext('2d');
  const radarCard = $('radarCard');
  const simControls = $('simControls');
  const volSlider = $('volSlider');
  const volVal = $('volVal');
  const chkRiddlesEnabled = $('chkRiddlesEnabled');
  const chkMovementChallenges = $('chkMovementChallenges');
  const chkHomePortal = $('chkHomePortal');
  const chkCalmMode = $('chkCalmMode');
  const chkFocusDuck = $('chkFocusDuck');
  const chkHighContrast = $('chkHighContrast');
  const chkSrMode = $('chkSrMode');
  const chkHomeAnchor = $('chkHomeAnchor');
  const chkStepSounds = $('chkStepSounds');
  const chkShakeGreet = $('chkShakeGreet');
  const chkHeadShadow = $('chkHeadShadow');
  const chkAutoAnnounce = $('chkAutoAnnounce');
  const chkFocusSparkle = $('chkFocusSparkle');
  const chkSpeech = $('chkSpeech');
  const riddleCard = $('riddleCard');
  const riddleTitle = $('riddleTitle');
  const riddleQuestion = $('riddleQuestion');
  const riddleChoices = $('riddleChoices');
  const btnRepeatRiddle = $('btnRepeatRiddle');
  const movementCard = $('movementCard');
  const movementTitle = $('movementTitle');
  const movementQuestion = $('movementQuestion');
  const movementProgress = $('movementProgress');
  const movementHint = $('movementHint');
  const btnRepeatMovement = $('btnRepeatMovement');
  const btnMovementStep = $('btnMovementStep');
  const btnMovementSkip = $('btnMovementSkip');
  const portalBanner = $('portalBanner');
  const portalBannerTitle = $('portalBannerTitle');
  const portalBannerSub = $('portalBannerSub');
  const btnDeliverPortal = $('btnDeliverPortal');
  const indoorBoundaryBanner = $('indoorBoundaryBanner');
  const indoorBoundaryTitle = $('indoorBoundaryTitle');
  const indoorBoundarySub = $('indoorBoundarySub');
  const btnResetCenterNow = $('btnResetCenterNow');
  const startPromptCard = $('startPromptCard');
  const startPromptTitle = $('startPromptTitle');
  const startPromptDesc = $('startPromptDesc');
  const startPromptIndoorPane = $('startPromptIndoorPane');
  const startPromptOutdoorPane = $('startPromptOutdoorPane');
  const startPromptSameWrap = $('startPromptSameWrap');
  const startPromptIndoorRadius = $('startPromptIndoorRadius');
  const startPromptIndoorRadiusVal = $('startPromptIndoorRadiusVal');
  const startPromptIndoorSameWrap = $('startPromptIndoorSameWrap');
  const btnStartPromptIndoorSame = $('btnStartPromptIndoorSame');
  const btnStartPromptIndoorGo = $('btnStartPromptIndoorGo');
  const btnStartPromptMapRoom = $('btnStartPromptMapRoom');
  const btnStartPromptSame = $('btnStartPromptSame');
  const startPromptOutdoorRadius = $('startPromptOutdoorRadius');
  const startPromptOutdoorRadiusVal = $('startPromptOutdoorRadiusVal');
  const btnStartPromptRadius = $('btnStartPromptRadius');
  const btnStartPromptArea = $('btnStartPromptArea');
  const btnStartPromptLinear = $('btnStartPromptLinear');
  const btnStartPromptCancel = $('btnStartPromptCancel');
  const indoorRoomCard = $('indoorRoomCard');
  const indoorRoomTitle = $('indoorRoomTitle');
  const indoorRoomStatus = $('indoorRoomStatus');
  const roomCorner2Wrap = $('roomCorner2Wrap');
  const btnRoomCorner2 = $('btnRoomCorner2');
  const roomFinishWrap = $('roomFinishWrap');
  const btnRoomFinish = $('btnRoomFinish');
  const btnRoomCancel = $('btnRoomCancel');
  const btnQuickMapRoom = $('btnQuickMapRoom');
  const btnClearRoomWrap = $('btnClearRoomWrap');
  const btnClearIndoorRoom = $('btnClearIndoorRoom');

  function getOutdoorSpawnRange() {
    const minM = Math.max(5, Math.min(120, Number(state.outdoorSpawnMinM) || 15));
    const rawMax = Number(state.outdoorSpawnMaxM);
    const maxM = (!Number.isFinite(rawMax) || rawMax <= 0) ? minM : Math.max(minM, Math.min(200, rawMax));
    return { minM, maxM, exact: maxM === minM };
  }

  function hasActiveIndoorRoom() {
    return Boolean(state.indoorRoom && state.indoorRoom.widthM >= 1.5 && state.indoorRoom.lengthM >= 1.5);
  }

  function isIndoorRoomActive() {
    return state.mode === 'indoor' && state.indoorPlayMode === 'room' && hasActiveIndoorRoom();
  }

  function isIndoorRoomRecording() {
    return Boolean(state.indoorRoom && (state.indoorRoom.phase === 'wall1' || state.indoorRoom.phase === 'wall2'));
  }

  function isPlayerOutsideIndoorBounds() {
    if (state.mode !== 'indoor') return false;
    if (isIndoorRoomActive()) {
      return !isInsideRectBounds(state.player.x, state.player.y, state.parkCenter, state.indoorRoom.halfW, state.indoorRoom.halfL, 0.55);
    }
    return Math.hypot(state.player.x - state.parkCenter.x, state.player.y - state.parkCenter.y) > activePlayRadiusM() * 1.15;
  }

  function sampleIndoorRoomPoint(center, pad = 0.84) {
    const hw = Math.max(0.6, state.indoorRoom.halfW * pad);
    const hl = Math.max(0.6, state.indoorRoom.halfL * pad);
    return {
      x: center.x + (rand() * 2 - 1) * hw,
      y: center.y + (rand() * 2 - 1) * hl
    };
  }

  function activePlayRadiusM() {
    if (state.mode === 'indoor') {
      if (isIndoorRoomActive()) {
        return Math.min(20, Math.max(2.0, Math.hypot(state.indoorRoom.halfW, state.indoorRoom.halfL)));
      }
      return state.indoorRadiusM || 5.0;
    }
    if (state.outdoorAreaMode === 'custom' && state.customZone && state.customZone.metrics && state.customZone.metrics.equivRadiusM > 4) {
      return Math.min(250, Math.max(12, state.customZone.metrics.equivRadiusM));
    }
    return state.playRadiusM || 35;
  }

  function captureRadius() {
    // Room-friendly tutorial catch radius in Indoor Mode (1.25m), Outdoor (4.2m), Phone (2.2m)
    if (state.tutorialStep > 0) return state.mode === 'indoor' ? 1.25 : (state.mode === 'gps' ? 4.2 : 2.2);
    const rules = getActiveLevelRules();
    if (state.mode === 'indoor') {
      return Math.max(0.8, Math.min(1.8, state.indoorCatchRadiusM || 1.0));
    }
    // Decoupled from playRadiusM so changing boundary size never shifts catch difficulty;
    // dynamically padded for live GPS accuracy so tree-cover jitter never blocks a catch.
    const base = 4.2;
    let r = Math.max(3.2, base * rules.captureScale);
    if (state.mode === 'gps' && typeof state.gpsAccuracy === 'number' && Number.isFinite(state.gpsAccuracy)) {
      r = Math.max(r, Math.min(6.0, state.gpsAccuracy * 0.50));
    }
    return r;
  }

  function creatureWanderSpeed() {
    if (state.tutorialStep > 0) return 0;
    // Keep creatures anchored on the footpath in Outdoor Linear / Trail Mode so they never dart sideways or rush the walker
    if (state.mode === 'gps' && state.outdoorAreaMode === 'linear') return 0;
    const base = getActiveLevelRules().wanderSpeed;
    return state.mode === 'indoor' ? base * 0.25 : base;
  }

  function computeTargetTimeLimit(rules, distFromPlayerM) {
    return HljodleitRules.computeTargetTimeLimit(rules, distFromPlayerM, state.mode);
  }

  function calculateCatchScore(target, rules, isFirstSpeciesDiscovery = false, effRatio = 1.0) {
    return HljodleitRules.calculateCatchScore({
      target,
      rules,
      isFirstSpeciesDiscovery,
      effRatio,
      ageProfile: state.ageProfile,
      difficulty: state.difficulty,
      hintsSinceLastCatch: state.hintsSinceLastCatch,
      streak: state.streak
    });
  }

  function simStepMeters() {
    if (state.tutorialStep > 0) return 1.3;
    return Math.max(1.4, Math.min(3.5, Math.round((state.playRadiusM / 18) * 10) / 10));
  }

  const audioLangPromises = {};
  let externalSfxPromise = null;
  let externalLegacyPromise = null;

  function pruneInactiveWebAudioLangs(activeLang) {
    if (IS_STANDALONE_AUDIO || !EMBEDDED_AUDIO || !EMBEDDED_AUDIO.tts) return;
    const keepPrefix = `${activeLang}|`;
    for (const k of Object.keys(EMBEDDED_AUDIO.tts)) {
      if (!k.startsWith(keepPrefix)) delete EMBEDDED_AUDIO.tts[k];
    }
    for (const langKey of Object.keys(audioLangPromises)) {
      if (langKey !== activeLang) delete audioLangPromises[langKey];
    }
  }

  function hasEmbeddedLangAudio(lang) {
    if (!EMBEDDED_AUDIO || !EMBEDDED_AUDIO.tts) return false;
    const prefix = `${lang}|`;
    return Object.keys(EMBEDDED_AUDIO.tts).some((k) => k.startsWith(prefix));
  }

  function fetchLegacyAudioBundle() {
    if (externalLegacyPromise) return externalLegacyPromise;
    externalLegacyPromise = fetch('./audio_bundle.json')
      .then((res) => (res && res.ok ? res.json() : null))
      .then((data) => {
        if (!data || typeof data !== 'object') {
          externalLegacyPromise = null;
          return false;
        }
        if (data.sfx && typeof data.sfx === 'object') Object.assign(EMBEDDED_AUDIO.sfx, data.sfx);
        if (data.tts && typeof data.tts === 'object') Object.assign(EMBEDDED_AUDIO.tts, data.tts);
        if (audioCtx) {
          sfxLoadPromise = null;
          loadEmbeddedSfx();
        }
        return true;
      })
      .catch(() => {
        externalLegacyPromise = null;
        return false;
      });
    return externalLegacyPromise;
  }

  function loadExternalAudioBundle(targetLang) {
    const lang = ['is', 'en', 'da'].includes(targetLang) ? targetLang : (state.lang || 'is');
    const hasSfx = Boolean(EMBEDDED_AUDIO && EMBEDDED_AUDIO.sfx && Object.keys(EMBEDDED_AUDIO.sfx).length > 0);
    const hasLang = hasEmbeddedLangAudio(lang);
    if (hasSfx && hasLang) return Promise.resolve(true);
    if (typeof fetch !== 'function' || typeof location === 'undefined' || !location.protocol.startsWith('http')) {
      return Promise.resolve(false);
    }

    const tasks = [];

    if (!hasSfx) {
      if (!externalSfxPromise) {
        externalSfxPromise = fetch('./audio_sfx.json')
          .then((res) => {
            if (res && res.status === 404) return '404';
            return res && res.ok ? res.json() : null;
          })
          .then((data) => {
            if (data === '404') {
              externalSfxPromise = null;
              return '404';
            }
            if (!data || typeof data !== 'object') {
              externalSfxPromise = null;
              return 'err';
            }
            if (data.sfx && typeof data.sfx === 'object') Object.assign(EMBEDDED_AUDIO.sfx, data.sfx);
            if (audioCtx) {
              sfxLoadPromise = null;
              loadEmbeddedSfx();
            }
            return 'ok';
          })
          .catch(() => {
            externalSfxPromise = null;
            return 'err';
          });
      }
      tasks.push(externalSfxPromise);
    }

    if (!hasLang) {
      if (!audioLangPromises[lang]) {
        audioLangPromises[lang] = fetch(`./audio_${lang}.json`)
          .then((res) => {
            if (res && res.status === 404) return '404';
            return res && res.ok ? res.json() : null;
          })
          .then((data) => {
            if (data === '404') {
              delete audioLangPromises[lang];
              return '404';
            }
            if (!data || typeof data !== 'object') {
              delete audioLangPromises[lang];
              return 'err';
            }
            if (data.tts && typeof data.tts === 'object') {
              Object.assign(EMBEDDED_AUDIO.tts, data.tts);
              pruneInactiveWebAudioLangs(state.lang);
            }
            return 'ok';
          })
          .catch(() => {
            delete audioLangPromises[lang];
            return 'err';
          });
      }
      tasks.push(audioLangPromises[lang]);
    }

    return Promise.all(tasks).then((results) => {
      if (results.includes('404')) return fetchLegacyAudioBundle();
      return results.every((r) => r === 'ok');
    });
  }

  async function loadEmbeddedSfx() {
    if (!audioCtx || !EMBEDDED_AUDIO.sfx) return;
    const needSfx = Object.keys(EMBEDDED_AUDIO.sfx).length === 0;
    const needLang = !hasEmbeddedLangAudio(state.lang);
    if (needSfx) {
      // Trigger both fetches, but only await the tiny SFX pack so creature audio never waits behind a 14 MB TTS download
      loadExternalAudioBundle(state.lang);
      if (externalSfxPromise) await externalSfxPromise;
    } else if (needLang) {
      loadExternalAudioBundle(state.lang);
    }
    if (sfxLoadPromise) return sfxLoadPromise;
    sfxLoadPromise = Promise.all(
      Object.entries(EMBEDDED_AUDIO.sfx).map(async ([cid, b64]) => {
        if (sfxBuffers[cid] || !b64) return;
        try {
          sfxBuffers[cid] = await audioCtx.decodeAudioData(base64ToArrayBuffer(b64));
          sfxNormGains[cid] = computeBufferNormGain(sfxBuffers[cid]);
        } catch (err) {
          console.warn('SFX decode failed:', cid, err);
        }
      })
    );
    return sfxLoadPromise;
  }

  function playSilentUnlockBuffer() {
    SpatialAudio.playSilentUnlockBuffer(audioCtx);
  }

  function initAudio() {
    assertPlaybackAudioSession();
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      const graph = createAudioGraph(AudioContextClass, {
        volume: parseFloat(volSlider.value),
        wetGainValue: 0.55,
        shouldResume: () => state.running
      });
      if (!graph) return;
      audioCtx = graph.ctx;
      compressor = graph.compressor;
      masterGain = graph.masterGain;
      sfxBus = graph.sfxBus;
      reverbBus = graph.reverbBus;
      voiceBus = graph.voiceBus;
      reverbNode = graph.reverbNode;
      homePanner = new HeadShadowPanner(audioCtx, sfxBus, reverbBus);
      loadEmbeddedSfx();
    }
    if (audioCtx && audioCtx.state !== 'running') {
      try {
        const p = audioCtx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) {}
    }
    playSilentUnlockBuffer();
  }

  async function ensureAudioRunning() {
    initAudio();
    if (audioCtx && audioCtx.state !== 'running') {
      try { await audioCtx.resume(); } catch (_) {}
    }
  }

  let voiceSafetyUntil = 0;
  let synthSpeakUntil = 0;
  function isVoiceSpeaking() {
    const now = nowPerf();
    const synthSpeaking = typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis
      && Boolean(window.speechSynthesis.speaking) && now < synthSpeakUntil;
    const clipSpeaking = Boolean(currentVoiceSource || currentHtmlAudio || currentVoiceCancel) && now < voiceSafetyUntil;
    return Boolean(synthSpeaking || clipSpeaking);
  }

  function playCreatureSfx(tg, duckGain = 1.0) {
    if (!audioCtx || !tg.panner) return;
    tg.lastRippleAt = nowPerf();
    tg.lastDuckGain = duckGain;
    const buf = sfxBuffers[tg.arch.id];
    if (buf) {
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = 0.96 + rand() * 0.08;
      const g = audioCtx.createGain();
      const normGain = sfxNormGains[tg.arch.id] || 1.0;
      g.gain.value = 0.92 * normGain * duckGain;
      src.connect(g).connect(tg.panner.input);
      src.start();
    } else {
      playFallbackCreatureNote(tg.panner.input, duckGain);
    }
  }

  let testAudioTimers = [];
  let activeTestPanner = null;
  function clearTestAudioTimers() {
    while (testAudioTimers.length) {
      clearSchedTimeout(testAudioTimers.pop());
    }
    if (activeTestPanner) {
      try { activeTestPanner.disconnect(); } catch (_) {}
      activeTestPanner = null;
    }
  }

  function stopActiveVoiceNodesOnly() {
    synthSpeakUntil = 0;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }
    if (currentVoiceSource) {
      try { currentVoiceSource.onended = null; currentVoiceSource.stop(); } catch (_) {}
      currentVoiceSource = null;
    }
    if (typeof stopHtmlFallbackAudio === 'function') stopHtmlFallbackAudio();
  }

  function stopAllVoice() {
    state.voiceSeqId++;
    voiceSafetyUntil = 0;
    state.collectionPreviewPlaying = false;
    clearTestAudioTimers();
    if (state.riddleAudioTimerId) {
      clearSchedTimeout(state.riddleAudioTimerId);
      state.riddleAudioTimerId = null;
    }
    if (currentVoiceCancel) {
      const cancel = currentVoiceCancel;
      currentVoiceCancel = null;
      try { cancel(); } catch (_) {}
    }
    stopActiveVoiceNodesOnly();
  }

  function hasNativeSpeechVoice(locale) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !window.speechSynthesis.getVoices) return false;
    const prefix = (locale || '').split('-')[0].toLowerCase();
    const voices = window.speechSynthesis.getVoices() || [];
    return voices.some((v) => v.lang && v.lang.toLowerCase().startsWith(prefix));
  }

  async function playSysClipQueue(sysKeys, onEnded = null) {
    if (chkSrMode.checked || !chkSpeech.checked || !sysKeys || !sysKeys.length) {
      if (onEnded) onEnded();
      return;
    }
    const mySeq = state.voiceSeqId;
    let cancelled = false;
    const queueSentinel = () => { cancelled = true; };
    currentVoiceCancel = queueSentinel;
    voiceSafetyUntil = nowPerf() + 9000;
    try {
      const targetLang = state.lang;
      await ensureAudioRunning();
      if (!hasEmbeddedLangAudio(targetLang)) {
        await loadExternalAudioBundle(targetLang);
      }
      if (cancelled || mySeq !== state.voiceSeqId || state.lang !== targetLang || chkSrMode.checked || !chkSpeech.checked || !audioCtx || !voiceBus || !sysKeys || !sysKeys.length) {
        if (!cancelled && mySeq === state.voiceSeqId && onEnded) onEnded();
        return;
      }
      for (let i = 0; i < sysKeys.length; i++) {
        if (cancelled || mySeq !== state.voiceSeqId) return;
        const key = sysKeys[i];
        const clipId = `${state.lang}|sys|${key}`;
        const b64 = EMBEDDED_AUDIO.tts && EMBEDDED_AUDIO.tts[clipId];
        if (!b64) continue;
        try {
          let clipBuf = getTtsBuffer(clipId);
          if (!clipBuf) {
            clipBuf = setTtsBuffer(clipId, await audioCtx.decodeAudioData(base64ToArrayBuffer(b64)));
          }
          if (cancelled || mySeq !== state.voiceSeqId) return;
          await new Promise((resolve) => {
            let settled = false;
            let gapTimer = null;
            const finish = () => {
              if (settled) return;
              settled = true;
              if (gapTimer) { clearTimeout(gapTimer); gapTimer = null; }
              if (currentVoiceCancel === cancelCurrent) currentVoiceCancel = null;
              resolve();
            };
            const cancelCurrent = () => { cancelled = true; finish(); };
            currentVoiceCancel = cancelCurrent;
            stopActiveVoiceNodesOnly();
            const src = audioCtx.createBufferSource();
            src._isVoice = true;
            src.buffer = clipBuf;
            const g = audioCtx.createGain();
            g.gain.value = 1.15;
            src.connect(g).connect(voiceBus);
            const clipMs = Math.round(((clipBuf && clipBuf.duration) || 2) * 1000);
            voiceSafetyUntil = nowPerf() + Math.min(9000, Math.max(3000, clipMs + 1500));
            currentVoiceSource = src;
            src.onended = () => {
              if (currentVoiceSource === src) currentVoiceSource = null;
              if (i < sysKeys.length - 1) gapTimer = setTimeout(finish, 90);
              else finish();
            };
            try { src.start(); } catch (_) { finish(); }
          });
        } catch (_) {}
      }
      if (!cancelled && mySeq === state.voiceSeqId && onEnded) onEnded();
    } finally {
      if (currentVoiceCancel === queueSentinel) currentVoiceCancel = null;
    }
  }

  let currentHtmlAudio = null;
  function stopHtmlFallbackAudio() {
    if (currentHtmlAudio) {
      try {
        currentHtmlAudio.pause();
        if (currentHtmlAudio._blobUrl) URL.revokeObjectURL(currentHtmlAudio._blobUrl);
      } catch (_) {}
      currentHtmlAudio = null;
    }
  }

  async function playPiperClip(creatureId, lineKey, fallbackText, onEnded = null, interrupt = true) {
    if (fallbackText) addLog(`${fallbackText} 🗣️`);
    if (chkSrMode.checked || !chkSpeech.checked) {
      if (onEnded) onEnded();
      return;
    }

    // Synchronously preempt any in-flight voice BEFORE awaiting so two clips can NEVER race or overlap!
    if (interrupt) {
      stopAllVoice();
      stopHtmlFallbackAudio();
    }
    const mySeq = state.voiceSeqId;
    const targetLang = state.lang;
    voiceSafetyUntil = nowPerf() + 9000;
    await ensureAudioRunning();
    if (mySeq !== state.voiceSeqId || state.lang !== targetLang || chkSrMode.checked || !chkSpeech.checked) return;
    const clipId = `${targetLang}|${creatureId}|${lineKey}`;
    if (!(EMBEDDED_AUDIO.tts && EMBEDDED_AUDIO.tts[clipId]) && !hasEmbeddedLangAudio(targetLang)) {
      await loadExternalAudioBundle(targetLang);
      if (mySeq !== state.voiceSeqId || state.lang !== targetLang || chkSrMode.checked || !chkSpeech.checked) return;
    }
    const b64 = EMBEDDED_AUDIO.tts && EMBEDDED_AUDIO.tts[clipId];
    if (b64) {
      if (audioCtx && voiceBus) {
        try {
          let clipBuf = getTtsBuffer(clipId);
          if (!clipBuf) {
            clipBuf = setTtsBuffer(clipId, await audioCtx.decodeAudioData(base64ToArrayBuffer(b64)));
          }
          if (mySeq !== state.voiceSeqId) return;
          if (audioCtx.state !== 'running') {
            try { await audioCtx.resume(); } catch (_) {}
          }
          if (mySeq !== state.voiceSeqId) return;
          // Single-channel voice mutex: stop any active clip/synth right before starting new BufferSource
          stopActiveVoiceNodesOnly();
          const src = audioCtx.createBufferSource();
          src._isVoice = true;
          src.buffer = clipBuf;
          const g = audioCtx.createGain();
          g.gain.value = 1.25;
          src.connect(g).connect(voiceBus);
          src.onended = () => {
            if (currentVoiceSource === src) currentVoiceSource = null;
            if (mySeq === state.voiceSeqId && onEnded) onEnded();
          };
          src.start();
          const clipMs = Math.round(((clipBuf && clipBuf.duration) || 3) * 1000);
          voiceSafetyUntil = nowPerf() + Math.min(18000, Math.max(3000, clipMs + 1500));
          currentVoiceSource = src;
          return;
        } catch (err) {
          console.warn('Web Audio clip decode error, falling back to HTMLAudioElement:', clipId, err);
        }
      }

      // Reliable iOS Safari HTML <audio> Blob fallback if Web Audio decode ever fails
      if (typeof Audio !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
        try {
          if (mySeq !== state.voiceSeqId) return;
          stopActiveVoiceNodesOnly();
          const blob = new Blob([base64ToArrayBuffer(b64)], { type: 'audio/mpeg' });
          const blobUrl = URL.createObjectURL(blob);
          const el = new Audio(blobUrl);
          el._blobUrl = blobUrl;
          el.playsInline = true;
          el.volume = Math.min(1, Math.max(0.1, parseFloat(volSlider ? volSlider.value : '0.85') || 0.85));
          voiceSafetyUntil = nowPerf() + 15000;
          currentHtmlAudio = el;
          el.onended = () => {
            if (currentHtmlAudio === el) currentHtmlAudio = null;
            try { URL.revokeObjectURL(blobUrl); } catch (_) {}
            if (mySeq === state.voiceSeqId && onEnded) onEnded();
          };
          el.onerror = () => {
            if (currentHtmlAudio === el) currentHtmlAudio = null;
            try { URL.revokeObjectURL(blobUrl); } catch (_) {}
            if (mySeq === state.voiceSeqId) {
              if (fallbackText) speakSystem(fallbackText, false, null, true);
              if (onEnded) onEnded();
            }
          };
          await el.play();
          return;
        } catch (htmlErr) {
          console.warn('HTMLAudio fallback error:', clipId, htmlErr);
        }
      }
    }
    if (fallbackText) speakSystem(fallbackText, interrupt, null, true);
    if (onEnded) onEnded();
  }

  async function testAudio3D() {
    clearTestAudioTimers();
    await ensureAudioRunning();
    announceSR(t().msgAudioTest);
    addLog(t().msgAudioTest);
    if (audioCtx && sfxBus && reverbBus) {
      const testPanner = new HeadShadowPanner(audioCtx, sfxBus, reverbBus);
      activeTestPanner = testPanner;
      const steps = [
        { deg: -90, freq: 523.25, delay: 0 },
        { deg: 0, freq: 659.25, delay: 340 },
        { deg: 90, freq: 783.99, delay: 680 }
      ];
      steps.forEach(({ deg, freq, delay }) => {
        testAudioTimers.push(schedTimeout(() => {
          if (!audioCtx || activeTestPanner !== testPanner) return;
          testPanner.update(3.0, deg, 12, chkHeadShadow ? chkHeadShadow.checked : true, state.mode === 'indoor');
          playTestSweepTone(testPanner.input, freq);
        }, delay));
      });
      testAudioTimers.push(schedTimeout(() => {
        if (activeTestPanner === testPanner) activeTestPanner = null;
        testPanner.disconnect();
        playPiperClip('cricket', 'win', null, null, true);
      }, 1080));
    } else {
      playPiperClip('cricket', 'win', t().msgAudioTest, null, true);
    }
  }

  // VoiceOver-safe focus helpers: never yank focus unexpectedly, ONLY relocate focus when a focused card/panel hides
  function focusGameStage() {}

  function isFocusInside(container) {
    if (!container || typeof document === 'undefined' || !document.activeElement) return false;
    const active = document.activeElement;
    if (active === container) return true;
    if (typeof container.contains === 'function') return container.contains(active);
    let cur = active.parentElement;
    while (cur) {
      if (cur === container) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  function focusSafely(el) {
    if (!el || typeof el.focus !== 'function') return;
    try { el.focus({ preventScroll: true }); } catch (_) {
      try { el.focus(); } catch (__) {}
    }
  }

  function restorePlayFocus() {
    if (state.activeTab !== 'play') return;
    if (btnAnnounce && !btnAnnounce.disabled) focusSafely(btnAnnounce);
    else if (btnStart) focusSafely(btnStart);
  }

  function isBrowsingMenus() {
    return Boolean(state.quickDrawerOpen || state.activeTab !== 'play');
  }

  function syncQuickDrawerMode(drawerJustOpened = false) {
    const L = t();
    const isIndoor = state.mode === 'indoor';
    if (quickIndoorPane) quickIndoorPane.classList.toggle('hidden', !isIndoor);
    if (quickOutdoorPane) quickOutdoorPane.classList.toggle('hidden', isIndoor);
    if ($('quickDrawerTitle')) {
      setLabelWithIcon($('quickDrawerTitle'), isIndoor ? L.quickDrawerTitleIndoor : L.quickDrawerTitleOutdoor);
    }
    if (btnQuickSettings) {
      setAttrIfChanged(btnQuickSettings, 'aria-label', isIndoor ? L.quickSettingsAriaIndoor : L.quickSettingsAriaOutdoor);
      setAttrIfChanged(btnQuickSettings, 'aria-expanded', state.quickDrawerOpen ? 'true' : 'false');
    }
    if (quickSettingsDrawer) {
      quickSettingsDrawer.classList.toggle('hidden', !state.quickDrawerOpen);
    }
    if (btnTutorial) {
      const tutLbl = isIndoor ? L.tutorialBtnIndoor : (state.mode === 'gps' ? L.tutorialBtnOutdoor : L.tutorialBtnPhone);
      setLabelWithIcon(btnTutorial, tutLbl || L.tutorialBtn);
    }
    if (btnMode) {
      setLabelWithIcon(btnMode, state.mode === 'gps' ? L.restartGps : L.switchToGps);
    }
    if (drawerJustOpened && state.quickDrawerOpen) {
      if (isIndoor && typeof updateIndoorSensorStatus === 'function') {
        updateIndoorSensorStatus(true);
      } else if (!isIndoor && typeof updateGpsStatusUI === 'function') {
        updateGpsStatusUI();
      }
    }
  }

  function setQuickDrawerOpen(open, restoreTarget = 'play') {
    const nextOpen = Boolean(open);
    const wasOpen = Boolean(state.quickDrawerOpen);
    const wasFocusedInside = !nextOpen && isFocusInside(quickSettingsDrawer);
    state.quickDrawerOpen = nextOpen;
    if (nextOpen) {
      if (cviFocusCard) cviFocusCard.classList.add('hidden');
      if (mainPlayCard) mainPlayCard.classList.remove('hidden');
    }
    syncQuickDrawerMode(nextOpen && !wasOpen);
    if (nextOpen && !wasOpen) {
      const titleEl = $('quickDrawerTitle');
      if (titleEl) focusSafely(titleEl);
    }
    if (wasFocusedInside && restoreTarget !== 'none') {
      if (restoreTarget === 'button' && btnQuickSettings) focusSafely(btnQuickSettings);
      else restorePlayFocus();
    }
    if (!nextOpen && wasOpen && state.activeTab === 'play' && typeof renderUI === 'function') {
      renderUI(undefined, true);
    }
  }

  function syncWelcomeCard() {
    if (!welcomeCard) return;
    const show = !state.onboardingDone && state.tutorialStep === 0 && !state.running;
    if (document.body && document.body.classList) document.body.classList.toggle('first-run', show);
    welcomeCard.classList.toggle('hidden', !show);
    if (!show) return;
    const L = t();
    setAttrIfChanged(welcomeCard, 'aria-label', L.welcomeCardAria);
    setTextIfChanged($('welcomeTitle'), L.welcomeTitle);
    setTextIfChanged($('welcomeSub'), L.welcomeSub);
    setTextIfChanged($('lblWelcomeLang'), L.lblWelcomeLang);
    setTextIfChanged($('lblWelcomeAge'), L.lblWelcomeAge);
    setTextIfChanged(btnWelcomeAgeUnder6, L.welcomeAgeUnder6);
    setTextIfChanged(btnWelcomeAge6to12, L.welcomeAge6to12);
    setTextIfChanged(btnWelcomeAgeAdult, L.welcomeAgeAdult);
    setTextIfChanged(btnWelcomeDone, L.welcomeDoneBtn);
    setTextIfChanged(btnWelcomeTutorial, L.welcomeTutorialBtn);
    setTextIfChanged(btnWelcomeTestAudio, L.welcomeTestAudioBtn);
    if (welcomeAgeHint) {
      const sumMap = { under6: L.ageSummaryUnder6, age6to12: L.ageSummary6to12, adult: L.ageSummaryAdult };
      setTextIfChanged(welcomeAgeHint, sumMap[state.ageProfile] || L.ageSummary6to12);
    }
    if (btnWelcomeLangIs) setAttrIfChanged(btnWelcomeLangIs, 'aria-pressed', state.lang === 'is' ? 'true' : 'false');
    if (btnWelcomeLangEn) setAttrIfChanged(btnWelcomeLangEn, 'aria-pressed', state.lang === 'en' ? 'true' : 'false');
    if (btnWelcomeLangDa) setAttrIfChanged(btnWelcomeLangDa, 'aria-pressed', state.lang === 'da' ? 'true' : 'false');
    if (btnWelcomeAgeUnder6) setAttrIfChanged(btnWelcomeAgeUnder6, 'aria-pressed', state.ageProfile === 'under6' ? 'true' : 'false');
    if (btnWelcomeAge6to12) setAttrIfChanged(btnWelcomeAge6to12, 'aria-pressed', state.ageProfile === 'age6to12' ? 'true' : 'false');
    if (btnWelcomeAgeAdult) setAttrIfChanged(btnWelcomeAgeAdult, 'aria-pressed', state.ageProfile === 'adult' ? 'true' : 'false');
    const srOn = !!(chkSrMode && chkSrMode.checked);
    if (btnWelcomeSr) {
      setTextIfChanged(btnWelcomeSr, srOn ? L.welcomeSrOn : L.welcomeSrOff);
      setAttrIfChanged(btnWelcomeSr, 'aria-pressed', srOn ? 'true' : 'false');
    }
  }

  function dismissWelcomeCard(restoreFocus = false) {
    const wasFocusedInside = isFocusInside(welcomeCard);
    if (!state.onboardingDone) {
      state.onboardingDone = true;
      if (typeof savePrefs === 'function') savePrefs();
    }
    if (welcomeCard) welcomeCard.classList.add('hidden');
    if (document.body && document.body.classList) document.body.classList.remove('first-run');
    if (restoreFocus && wasFocusedInside && btnStart) {
      focusSafely(btnStart);
    }
  }

  function reopenWelcomeCard() {
    if (state.running) setGameRunning(false, false);
    state.onboardingDone = false;
    savePrefs();
    switchTab('play', false);
    setQuickDrawerOpen(false, 'none');
    syncWelcomeCard();
    const titleEl = $('welcomeTitle');
    if (titleEl) focusSafely(titleEl);
  }

  function getOutdoorLastTimeSummary(L) {
    if (state.outdoorAreaMode === 'custom') {
      const zName = state.customZone && state.customZone.activeZone ? state.customZone.activeZone.name : '';
      return L.lastOutdoorCustom(zName);
    }
    if (state.outdoorAreaMode === 'linear') {
      const rName = state.linearRoute && state.linearRoute.activeRoute ? state.linearRoute.activeRoute.name : '';
      return L.lastOutdoorLinear(rName);
    }
    if (state.outdoorAreaMode === 'area') return L.lastOutdoorArea;
    return L.lastOutdoorRadius(state.playRadiusM || 35);
  }

  function getIndoorLastTimeSummary(L) {
    if (state.indoorPlayMode === 'room' && hasActiveIndoorRoom()) {
      return L.lastIndoorRoom(state.indoorRoom.widthM.toFixed(1), state.indoorRoom.lengthM.toFixed(1));
    }
    return L.lastIndoorRadius((state.indoorRadiusM || 5.0).toFixed(1));
  }

  function syncIndoorRoomUI() {
    const L = t();
    if (btnQuickMapRoom && L.startPromptMapRoomBtn) setTextIfChanged(btnQuickMapRoom, L.startPromptMapRoomBtn);
    if (btnClearIndoorRoom && L.clearIndoorRoomBtn) setTextIfChanged(btnClearIndoorRoom, L.clearIndoorRoomBtn);
    if (btnClearRoomWrap) btnClearRoomWrap.classList.toggle('hidden', !(state.indoorPlayMode === 'room' && hasActiveIndoorRoom()));
    if (!indoorRoomCard) return;
    const rec = isIndoorRoomRecording();
    indoorRoomCard.classList.toggle('hidden', !rec);
    setAttrIfChanged(indoorRoomCard, 'aria-label', L.indoorRoomAria);
    if (indoorRoomTitle) setTextIfChanged(indoorRoomTitle, L.indoorRoomTitle);
    if (btnRoomCorner2) setTextIfChanged(btnRoomCorner2, L.roomCorner2Btn);
    if (btnRoomFinish) setTextIfChanged(btnRoomFinish, L.roomFinishBtn);
    if (btnRoomCancel) setTextIfChanged(btnRoomCancel, L.startPromptCancelBtn);
    if (!rec) return;
    const onWall1 = state.indoorRoom.phase === 'wall1';
    if (roomCorner2Wrap) roomCorner2Wrap.classList.toggle('hidden', !onWall1);
    if (roomFinishWrap) roomFinishWrap.classList.toggle('hidden', onWall1);
    const legM = (state.indoorRoom.legDistM || 0).toFixed(1);
    const legS = state.indoorRoom.legSteps || 0;
    if (indoorRoomStatus) {
      setTextIfChanged(
        indoorRoomStatus,
        onWall1
          ? L.roomStatusWall1(legM, legS)
          : L.roomStatusWall2((state.indoorRoom.wall1M || 0).toFixed(1), legM, legS)
      );
    }
  }

  async function startIndoorRoomMapping() {
    initAudio();
    startMediaAnchor();
    closeStartPrompt(false);
    dismissWelcomeCard(false);
    setQuickDrawerOpen(false, 'none');
    switchTab('play', false);
    if (state.running) setGameRunning(false, false);
    state.mode = 'indoor';
    state.indoorRoom.phase = 'wall1';
    state.indoorRoom.wall1M = 0;
    state.indoorRoom.wall2M = 0;
    state.indoorRoom.legDistM = 0;
    state.indoorRoom.legSteps = 0;
    if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.reset();
    syncIndoorRoomUI();
    if (indoorRoomTitle) focusSafely(indoorRoomTitle);
    const perm = await requestMotionPermissions();
    await ensureAudioRunning();
    attachIndoorOrientationListeners();
    if (perm && (perm.motion === 'denied' || perm.orientation === 'denied')) {
      state.indoorRoom.phase = 'idle';
      syncIndoorRoomUI();
      speakSystem(t().msgMotionDenied, true);
      return false;
    }
    requestWakeLock();
    speakSystem(t().msgRoomStart, true);
    return true;
  }

  function markIndoorRoomCorner2() {
    if (!state.indoorRoom || state.indoorRoom.phase !== 'wall1') return false;
    if ((state.indoorRoom.legDistM || 0) < 1.2) {
      speakSystem(t().msgRoomTooShort, true);
      return false;
    }
    const w1 = Math.min(25, Math.max(1.5, Math.round(state.indoorRoom.legDistM * 10) / 10));
    state.indoorRoom.wall1M = w1;
    state.indoorRoom.legDistM = 0;
    state.indoorRoom.legSteps = 0;
    state.indoorRoom.phase = 'wall2';
    if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.clearPendingMotion();
    playRoomCornerChime();
    syncIndoorRoomUI();
    if (btnRoomFinish) focusSafely(btnRoomFinish);
    speakSystem(t().msgRoomCorner2(w1.toFixed(1)), true);
    return true;
  }

  function finishIndoorRoomMapping() {
    if (!state.indoorRoom || state.indoorRoom.phase !== 'wall2') return false;
    if ((state.indoorRoom.legDistM || 0) < 1.2) {
      speakSystem(t().msgRoomTooShort, true);
      return false;
    }
    const w2 = Math.min(25, Math.max(1.5, Math.round(state.indoorRoom.legDistM * 10) / 10));
    const w1 = state.indoorRoom.wall1M || 3.0;
    state.indoorRoom.wall2M = w2;
    state.indoorRoom.lengthM = w1;
    state.indoorRoom.widthM = w2;
    state.indoorRoom.halfL = w1 / 2;
    state.indoorRoom.halfW = w2 / 2;
    state.indoorRoom.legDistM = 0;
    state.indoorRoom.legSteps = 0;
    state.indoorRoom.phase = 'idle';
    state.indoorPlayMode = 'room';
    state.hasPlayedIndoorBefore = true;
    state.sessionConfigured = false;
    savePrefs();
    playRoomFinishChord();
    syncIndoorRoomUI();
    if (startPromptCard) {
      startPromptCard.classList.remove('hidden');
      syncStartPromptCard();
      if (startPromptTitle) focusSafely(startPromptTitle);
    }
    renderUI(undefined, true);
    speakSystem(t().msgRoomDone(w2.toFixed(1), w1.toFixed(1), isHomePortalActive()), true);
    return true;
  }

  function cancelIndoorRoomMapping(restoreFocus = true) {
    if (!isIndoorRoomRecording()) return;
    const hadFocus = isFocusInside(indoorRoomCard);
    state.indoorRoom.phase = 'idle';
    state.indoorRoom.legDistM = 0;
    state.indoorRoom.legSteps = 0;
    syncIndoorRoomUI();
    if (restoreFocus && hadFocus && btnStart) focusSafely(btnStart);
    speakSystem(t().msgRoomCancelled, true);
  }

  function clearIndoorRoomMode(announce = true) {
    state.indoorPlayMode = 'radius';
    savePrefs();
    syncIndoorRoomUI();
    syncStartPromptCard();
    if (state.mode === 'indoor' && state.targets.length > 0 && state.tutorialStep === 0) {
      spawnParkTargets(false);
    }
    renderUI(undefined, true);
    if (announce) speakSystem(t().msgRoomSwitchedRadius, true);
  }

  function syncStartPromptCard() {
    if (!startPromptCard) return;
    const L = t();
    setAttrIfChanged(startPromptCard, 'aria-label', L.startPromptAria);
    if (btnStartPromptCancel) setTextIfChanged(btnStartPromptCancel, L.startPromptCancelBtn);

    const isIndoor = state.mode === 'indoor';
    if (startPromptIndoorPane) startPromptIndoorPane.classList.toggle('hidden', !isIndoor);
    if (startPromptOutdoorPane) startPromptOutdoorPane.classList.toggle('hidden', isIndoor);

    if (isIndoor) {
      const portalOn = isHomePortalActive();
      const showIndoorSame = Boolean(state.hasPlayedIndoorBefore || (state.indoorPlayMode === 'room' && hasActiveIndoorRoom()));
      setTextIfChanged(startPromptTitle, portalOn ? L.startPromptIndoorTitlePortal : L.startPromptIndoorTitleCenter);
      setTextIfChanged(startPromptDesc, portalOn ? L.startPromptIndoorDescPortal : L.startPromptIndoorDescCenter);
      setTextIfChanged($('lblStartPromptIndoorRadius'), L.indoorRadiusLabel);
      if (startPromptIndoorSameWrap) startPromptIndoorSameWrap.classList.toggle('hidden', !showIndoorSame);
      if (btnStartPromptIndoorSame) setTextIfChanged(btnStartPromptIndoorSame, L.startPromptSameBtn(getIndoorLastTimeSummary(L)));
      if (startPromptIndoorRadius) {
        startPromptIndoorRadius.value = state.indoorRadiusM.toFixed(1);
        setAttrIfChanged(startPromptIndoorRadius, 'aria-valuetext', `${state.indoorRadiusM.toFixed(1)} m`);
      }
      if (startPromptIndoorRadiusVal) setTextIfChanged(startPromptIndoorRadiusVal, `${state.indoorRadiusM.toFixed(1)} m`);
      if (btnStartPromptIndoorGo) setTextIfChanged(btnStartPromptIndoorGo, portalOn ? L.startPromptIndoorBtnPortal : L.startPromptIndoorBtnCenter);
      if (btnStartPromptMapRoom) setTextIfChanged(btnStartPromptMapRoom, L.startPromptMapRoomBtn);
    } else {
      setTextIfChanged(startPromptTitle, L.startPromptOutdoorTitle);
      setTextIfChanged(startPromptDesc, L.startPromptOutdoorDesc);
      setTextIfChanged($('lblStartPromptOutdoorRadius'), L.radiusGroup);
      if (startPromptOutdoorRadius) {
        startPromptOutdoorRadius.value = String(state.playRadiusM || 35);
        setAttrIfChanged(startPromptOutdoorRadius, 'aria-valuetext', `${state.playRadiusM || 35} m`);
      }
      if (startPromptOutdoorRadiusVal) setTextIfChanged(startPromptOutdoorRadiusVal, `${state.playRadiusM || 35} m`);
      if (startPromptSameWrap) startPromptSameWrap.classList.toggle('hidden', !state.hasPlayedOutdoorBefore);
      if (btnStartPromptSame) setTextIfChanged(btnStartPromptSame, L.startPromptSameBtn(getOutdoorLastTimeSummary(L)));
      if (btnStartPromptRadius) setTextIfChanged(btnStartPromptRadius, L.startPromptRadiusBtn(state.playRadiusM || 35));
      if (btnStartPromptArea) setTextIfChanged(btnStartPromptArea, L.startPromptAreaBtn);
      if (btnStartPromptLinear) setTextIfChanged(btnStartPromptLinear, L.startPromptLinearBtn);
    }
  }

  function openStartPrompt() {
    ensureAudioRunning();
    dismissWelcomeCard(false);
    setQuickDrawerOpen(false, 'none');
    if (!startPromptCard) {
      setGameRunning(true, false);
      return;
    }
    startPromptCard.classList.remove('hidden');
    syncStartPromptCard();
    if (startPromptTitle) focusSafely(startPromptTitle);
    const promptSpoken = startPromptDesc && startPromptDesc.textContent
      ? `${startPromptTitle.textContent}. ${startPromptDesc.textContent}`
      : (startPromptTitle ? startPromptTitle.textContent : '');
    if (promptSpoken) speakSystem(promptSpoken, true);
  }

  function closeStartPrompt(restoreFocus = false) {
    if (!startPromptCard || startPromptCard.classList.contains('hidden')) return;
    const hadFocus = isFocusInside(startPromptCard);
    startPromptCard.classList.add('hidden');
    if (restoreFocus && hadFocus && btnStart) focusSafely(btnStart);
  }

  function updateAgeProfileSummary() {
    const L = t();
    if (!ageProfileSummary) return;
    const map = { under6: L.ageSummaryUnder6, age6to12: L.ageSummary6to12, adult: L.ageSummaryAdult };
    setTextIfChanged(ageProfileSummary, map[state.ageProfile] || L.ageSummary6to12);
  }

  function applyAgeProfile(profile, opts = { save: true }) {
    const valid = ['under6', 'age6to12', 'adult'].includes(profile) ? profile : 'age6to12';
    state.ageProfile = valid;
    if (ageProfileSelect) ageProfileSelect.value = valid;

    if (valid === 'under6') {
      state.dirStyle = 'simple';
      state.distStyle = 'words';
      state.difficulty = 'easy';
      state.riddlesUserOverride = 'off';
      if (chkRiddlesEnabled) chkRiddlesEnabled.checked = false;
      if (chkCalmMode) chkCalmMode.checked = true;
      if (state.activeMovement && !state.activeMovement.challenge.calmSafe) closeMovementChallenge();
      state.strideProfile = 'custom';
      state.strideM = 0.38;
      state.indoorStepSens = 'light';
    } else if (valid === 'adult') {
      state.dirStyle = 'clock';
      state.distStyle = 'meters';
      state.difficulty = 'medium';
      state.riddlesUserOverride = 'on';
      if (chkRiddlesEnabled) chkRiddlesEnabled.checked = true;
      if (chkCalmMode) chkCalmMode.checked = false;
      state.strideProfile = 'adult';
      state.strideM = 0.66;
      state.indoorStepSens = 'medium';
    } else {
      state.dirStyle = 'clock';
      state.distStyle = 'meters';
      state.difficulty = 'easy';
      state.riddlesUserOverride = null;
      if (chkRiddlesEnabled) chkRiddlesEnabled.checked = state.level >= 2;
      if (chkCalmMode) chkCalmMode.checked = false;
      state.strideProfile = 'child_older';
      state.strideM = 0.52;
      state.indoorStepSens = 'medium';
    }

    if (dirStyleSelect) dirStyleSelect.value = state.dirStyle;
    if (distStyleSelect) distStyleSelect.value = state.distStyle;
    if (diffSelect) diffSelect.value = state.difficulty;
    if (strideProfileSelect) strideProfileSelect.value = state.strideProfile;
    if (strideSlider) strideSlider.value = state.strideM.toFixed(2);
    if (strideVal) strideVal.textContent = `${state.strideM.toFixed(2)} m`;
    if (stepSensSelect) stepSensSelect.value = state.indoorStepSens;

    updateAgeProfileSummary();
    if (typeof syncWelcomeCard === 'function') syncWelcomeCard();
    if (typeof syncSliderAria === 'function') syncSliderAria();
    if (typeof applyDisplayVisibility === 'function') applyDisplayVisibility();
    if (typeof renderUI === 'function') renderUI(undefined, true);
    if (opts && opts.save && typeof savePrefs === 'function') savePrefs();
  }

  function syncModeCheckboxes() {
    const isIndoor = state.mode === 'indoor';
    const isOutdoor = state.mode === 'gps';
    const notice = $('simulationModeNotice');
    if (notice) {
      notice.hidden = state.mode !== 'sim';
      setTextIfChanged(notice, HELP_CONTENT[state.lang].simulation);
    }
    if (chkModeIndoor) chkModeIndoor.checked = isIndoor;
    if (chkModeOutdoor) chkModeOutdoor.checked = isOutdoor;
    if (pillModeIndoor) pillModeIndoor.classList.toggle('active', isIndoor);
    if (pillModeOutdoor) pillModeOutdoor.classList.toggle('active', isOutdoor);
    if (state.activeTab === 'settings') {
      const secIn = $('secIndoor');
      const secOut = $('secGps');
      if (secIn) secIn.open = isIndoor;
      if (secOut) secOut.open = isOutdoor;
    }
    syncQuickDrawerMode();
  }

  function cancelRadarPeek() {
    if (state.radarPeekTimerId) {
      clearSchedTimeout(state.radarPeekTimerId);
      state.radarPeekTimerId = null;
    }
    if (state.radarPeekActive) {
      state.radarPeekActive = false;
      if (radarCard) radarCard.classList.toggle('hidden', !state.showRadar);
    }
  }

  function triggerRadarPeek() {
    if (state.showRadar) return;
    if (state.radarPeekTimerId) clearSchedTimeout(state.radarPeekTimerId);
    state.radarPeekActive = true;
    if (radarCard) radarCard.classList.remove('hidden');
    if (typeof drawRadar === 'function') drawRadar();
    announceSR(t().msgRadarPeek);
    state.radarPeekTimerId = schedTimeout(() => {
      state.radarPeekTimerId = null;
      state.radarPeekActive = false;
      if (radarCard) radarCard.classList.toggle('hidden', !state.showRadar);
    }, 2500);
  }

  function applyDisplayVisibility() {
    if (state.showRadar) cancelRadarPeek();
    const showPhonePad = state.mode === 'sim' || (state.mode === 'indoor' && !!state.indoorFallbackControls && !state.showComputerControls);
    const showCompCard = !!state.showComputerControls || (state.mode === 'indoor' && !!state.indoorFallbackControls);
    if (radarCard) radarCard.classList.toggle('hidden', !(state.showRadar || state.radarPeekActive));
    if (btnRadarPeek) btnRadarPeek.classList.toggle('hidden', !!state.showRadar);
    if (levelHud) levelHud.classList.toggle('hidden', !state.showHud);
    if (statsGrid) statsGrid.classList.toggle('hidden', !state.showStats);
    if (creatureList) creatureList.classList.toggle('hidden', !state.showCreatures);
    if (phoneSimPad) phoneSimPad.classList.toggle('hidden', !showPhonePad);
    if (simControls) simControls.classList.toggle('hidden', !showCompCard);
    if (btnHomeCheckInPlay) btnHomeCheckInPlay.classList.toggle('hidden', state.mode !== 'indoor');
    if (btnBeckon) btnBeckon.classList.toggle('hidden', state.mode !== 'indoor' && !(chkCalmMode && chkCalmMode.checked));
    if (displayModeSelect) displayModeSelect.value = state.displayMode;
    if (chkComputerControls) chkComputerControls.checked = !!state.showComputerControls;
    if (chkShowRadar) chkShowRadar.checked = !!state.showRadar;
    if (chkShowHud) chkShowHud.checked = !!state.showHud;
    if (chkShowStats) chkShowStats.checked = !!state.showStats;
    if (chkShowCreatures) chkShowCreatures.checked = !!state.showCreatures;
    if (chkCviFocus) chkCviFocus.checked = !!state.cviFocus;
    syncModeCheckboxes();
    if (typeof applyThemeFlags === 'function') applyThemeFlags();
  }

  function switchTab(tabName, moveFocus = false) {
    const valid = ['play', 'collection', 'settings'];
    const target = valid.includes(tabName) ? tabName : 'play';
    if (state.activeTab === target && !moveFocus && !(target !== 'play' && state.quickDrawerOpen)) return;
    const leavingCollection = state.activeTab === 'collection' && target !== 'collection';
    state.activeTab = target;
    state.settingsOpen = (target === 'settings');
    state.collectionOpen = (target === 'collection');
    if (target !== 'play' && state.quickDrawerOpen) setQuickDrawerOpen(false, 'none');
    if (target !== 'play') cancelRadarPeek();

    if (leavingCollection || target !== 'collection') {
      if (state.collectionPreviewTimerId) {
        clearSchedTimeout(state.collectionPreviewTimerId);
        state.collectionPreviewTimerId = null;
      }
      if (state.collectionPreviewPlaying) {
        stopAllVoice();
      }
      if (typeof stopFairytaleChorus === 'function') stopFairytaleChorus();
    }

    const pairs = [
      ['play', tabPlay, panelPlay],
      ['collection', tabCollection, panelCollection],
      ['settings', tabSettings, panelSettings]
    ];
    const focusWasInHiddenPanel = pairs.some(([name, , panelEl]) => name !== target && isFocusInside(panelEl));
    let activeTabEl = null;
    pairs.forEach(([name, tabEl, panelEl]) => {
      const active = name === target;
      if (tabEl) {
        setAttrIfChanged(tabEl, 'aria-selected', active ? 'true' : 'false');
        const nextTabIdx = active ? 0 : -1;
        if (tabEl.tabIndex !== nextTabIdx) tabEl.tabIndex = nextTabIdx;
        if (active) activeTabEl = tabEl;
        if (active && moveFocus) focusSafely(tabEl);
      }
      if (panelEl && panelEl.hidden !== !active) panelEl.hidden = !active;
    });

    if (target === 'collection') {
      if (typeof renderCollection === 'function') renderCollection();
    } else if (target === 'settings') {
      const secIn = $('secIndoor');
      const secOut = $('secGps');
      if (secIn) secIn.open = (state.mode === 'indoor');
      if (secOut) secOut.open = (state.mode === 'gps');
      if (typeof updateSummaryBox === 'function') updateSummaryBox();
      if (typeof renderLevelRules === 'function') renderLevelRules();
      if (typeof renderRoutes === 'function') renderRoutes();
      if (typeof renderSafeSpots === 'function') renderSafeSpots();
      if (typeof updateOsmStatusUI === 'function') updateOsmStatusUI();
      if (typeof updateIndoorSensorStatus === 'function') updateIndoorSensorStatus(true);
    } else {
      if (typeof renderUI === 'function') renderUI(undefined, true);
    }

    if (!moveFocus && focusWasInHiddenPanel) {
      if (target === 'play') restorePlayFocus();
      else if (activeTabEl) focusSafely(activeTabEl);
    }
  }

  // =========================================================================
  // 5b. Collection ("Hljóðsafn"), Saved Park Routes & O&M Summary
  // =========================================================================
  const COLLECTION_KEY = 'soundseekers_collection_v1';
  const ROUTES_KEY = 'soundseekers_routes_v1';
  const CUSTOM_ZONES_KEY = 'soundseekers_custom_zones_v1';
  const LINEAR_ROUTES_KEY = 'soundseekers_linear_routes_v1';
  const PREFS_KEY = 'soundseekers_prefs_v1';
  const SCORE_KEY = 'soundseekers_score_v1';
  const OSM_CACHE_KEY = 'soundseekers_osm_cache_v1';
  const USED_RIDDLES_KEY = 'soundseekers_used_riddles_v1';
  const USED_MOVEMENT_KEY = 'soundseekers_used_movement_v1';

  function loadUsedMovementIds() {
    try {
      const raw = JSON.parse(localStorage.getItem(USED_MOVEMENT_KEY) || 'null');
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        const clean = {};
        for (const [k, v] of Object.entries(raw)) {
          if (Array.isArray(v)) clean[k] = v.filter((x) => typeof x === 'string').slice(-120);
        }
        return clean;
      }
    } catch (_) {}
    return {};
  }

  function saveUsedMovementIds() {
    try { localStorage.setItem(USED_MOVEMENT_KEY, JSON.stringify(state.usedMovementIds || {})); } catch (_) {}
  }

  function loadUsedRiddleKeys() {
    try {
      const raw = JSON.parse(localStorage.getItem(USED_RIDDLES_KEY) || 'null');
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        const clean = {};
        for (const [k, v] of Object.entries(raw)) {
          if (Array.isArray(v)) clean[k] = v.filter((x) => typeof x === 'string').slice(-120);
        }
        return clean;
      }
    } catch (_) {}
    return {};
  }

  function saveUsedRiddleKeys() {
    try { localStorage.setItem(USED_RIDDLES_KEY, JSON.stringify(state.usedRiddleKeys || {})); } catch (_) {}
  }

  function loadScoreRecord() {
    try {
      const rec = JSON.parse(localStorage.getItem(SCORE_KEY) || 'null');
      if (rec && typeof rec === 'object' && !Array.isArray(rec)) {
        const bestScore = (typeof rec.bestScore === 'number' && Number.isFinite(rec.bestScore) && rec.bestScore >= 0)
          ? Math.floor(rec.bestScore)
          : 0;
        const bestLevel = (typeof rec.bestLevel === 'number' && Number.isFinite(rec.bestLevel) && rec.bestLevel >= 1)
          ? Math.min(6, Math.floor(rec.bestLevel))
          : 1;
        const starTokens = (typeof rec.starTokens === 'number' && Number.isFinite(rec.starTokens) && rec.starTokens >= 0)
          ? Math.floor(rec.starTokens)
          : 0;
        return { bestScore, bestLevel, starTokens };
      }
    } catch (_) {}
    return { bestScore: 0, bestLevel: 1, starTokens: 0 };
  }

  function saveScoreRecord(score, level) {
    const rec = loadScoreRecord();
    const safeScore = (typeof score === 'number' && Number.isFinite(score) && score >= 0) ? Math.floor(score) : 0;
    const safeLevel = (typeof level === 'number' && Number.isFinite(level) && level >= 1) ? Math.min(6, Math.floor(level)) : 1;
    const safeStars = (typeof state.starTokens === 'number' && Number.isFinite(state.starTokens) && state.starTokens >= 0) ? Math.floor(state.starTokens) : 0;
    rec.bestScore = Math.max(rec.bestScore || 0, safeScore);
    rec.bestLevel = Math.max(rec.bestLevel || 1, safeLevel);
    rec.starTokens = Math.max(rec.starTokens || 0, safeStars);
    try { localStorage.setItem(SCORE_KEY, JSON.stringify(rec)); } catch (_) {}
    return rec;
  }

  const PREFS_SCHEMA_VERSION = 3;

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({
        prefsVersion: PREFS_SCHEMA_VERSION,
        lang: state.lang,
        difficulty: state.difficulty,
        playRadiusM: state.playRadiusM,
        outdoorAreaMode: state.outdoorAreaMode,
        indoorPlayMode: state.indoorPlayMode,
        hasPlayedIndoorBefore: !!state.hasPlayedIndoorBefore,
        savedIndoorRoom: hasActiveIndoorRoom()
          ? { widthM: state.indoorRoom.widthM, lengthM: state.indoorRoom.lengthM }
          : null,
        hasPlayedOutdoorBefore: !!state.hasPlayedOutdoorBefore,
        activeCustomZoneId: state.customZone ? state.customZone.activeZoneId : null,
        activeLinearRouteId: state.linearRoute ? state.linearRoute.activeRouteId : null,
        linearTurnAngleDeg: state.linearRoute ? state.linearRoute.turnAngleDeg : 25,
        outdoorSpawnMinM: state.outdoorSpawnMinM,
        outdoorSpawnMaxM: state.outdoorSpawnMaxM,
        walkGoalCount: state.walkGoalCount,
        activeCountPref: state.activeCountPref,
        dirStyle: state.dirStyle,
        distStyle: state.distStyle,
        headingMode: state.headingMode,
        headsetMode: state.headsetMode,
        riddlesUserOverride: state.riddlesUserOverride,
        movementChallengesEnabled: state.movementChallengesEnabled,
        homePortalOverride: state.homePortalOverride,
        calmMode: chkCalmMode.checked,
        focusDuck: chkFocusDuck.checked,
        highContrast: chkHighContrast.checked,
        cviFocus: !!state.cviFocus,
        toneStyle: state.toneStyle,
        volume: parseFloat(volSlider.value),
        srMode: chkSrMode.checked,
        homeAnchor: chkHomeAnchor.checked,
        stepSounds: chkStepSounds.checked,
        shakeGreet: chkShakeGreet.checked,
        headShadow: chkHeadShadow.checked,
        autoAnnounce: chkAutoAnnounce.checked,
        focusSparkle: chkFocusSparkle.checked,
        speech: chkSpeech.checked,
        strideM: state.strideM,
        strideProfile: state.strideProfile,
        adaptiveStride: state.adaptiveStride,
        indoorRadiusM: state.indoorRadiusM,
        indoorCatchRadiusM: state.indoorCatchRadiusM,
        jumpLureM: state.jumpLureM,
        indoorStepSens: state.indoorStepSens,
        ageProfile: state.ageProfile,
        indoorStepTick: state.indoorStepTick,
        indoorHeadingMode: state.indoorHeadingMode,
        displayMode: state.displayMode,
        showRadar: state.showRadar,
        showHud: state.showHud,
        showStats: state.showStats,
        showCreatures: state.showCreatures,
        showComputerControls: state.showComputerControls,
        simTurnStepDeg: state.simTurnStepDeg,
        safeSpots: state.safeSpots,
        osmMode: state.osm.mode,
        avoidStairs: state.osm.avoidStairs,
        osmPreset: state.osm.preset,
        onboardingDone: !!state.onboardingDone
      }));
    } catch (_) {}
  }

  function applyThemeFlags() {
    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      document.body.classList.toggle('high-contrast', !!chkHighContrast.checked);
    }
  }

  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
      if (!p || typeof p !== 'object' || Array.isArray(p)) { applyThemeFlags(); return; }
      const needsV2Migration = !Number.isFinite(p.prefsVersion) || p.prefsVersion < 2;
      const needsV3GyroMigration = !Number.isFinite(p.prefsVersion) || p.prefsVersion < 3;
      if (typeof p.lang === 'string' && Object.prototype.hasOwnProperty.call(I18N, p.lang)) { state.lang = p.lang; langSelect.value = p.lang; }
      if (p.difficulty && ['easy', 'medium', 'hard'].includes(p.difficulty)) { state.difficulty = p.difficulty; diffSelect.value = p.difficulty; }
      if (typeof p.playRadiusM === 'number' && Number.isFinite(p.playRadiusM)) { state.playRadiusM = Math.min(250, Math.max(12, Math.round(p.playRadiusM))); radiusSlider.value = String(state.playRadiusM); }
      if (p.outdoorAreaMode && ['radius', 'area', 'custom', 'linear'].includes(p.outdoorAreaMode)) {
        state.outdoorAreaMode = p.outdoorAreaMode;
        if (outdoorAreaModeSelect) outdoorAreaModeSelect.value = p.outdoorAreaMode;
      }
      if (typeof p.hasPlayedOutdoorBefore === 'boolean') {
        state.hasPlayedOutdoorBefore = p.hasPlayedOutdoorBefore;
      }
      if (typeof p.hasPlayedIndoorBefore === 'boolean') {
        state.hasPlayedIndoorBefore = p.hasPlayedIndoorBefore;
      }
      if (p.savedIndoorRoom && typeof p.savedIndoorRoom === 'object') {
        const w = Number(p.savedIndoorRoom.widthM);
        const l = Number(p.savedIndoorRoom.lengthM);
        if (Number.isFinite(w) && Number.isFinite(l) && w >= 1.5 && l >= 1.5 && w <= 25 && l <= 25) {
          state.indoorRoom.widthM = w;
          state.indoorRoom.lengthM = l;
          state.indoorRoom.halfW = w / 2;
          state.indoorRoom.halfL = l / 2;
        }
      }
      if (p.indoorPlayMode === 'room' && hasActiveIndoorRoom()) {
        state.indoorPlayMode = 'room';
      } else {
        state.indoorPlayMode = 'radius';
      }
      state.starTokens = loadScoreRecord().starTokens || 0;
      if (typeof p.activeCustomZoneId === 'string' && p.activeCustomZoneId) {
        state.customZone.activeZoneId = p.activeCustomZoneId;
      }
      if (typeof p.activeLinearRouteId === 'string' && p.activeLinearRouteId) {
        state.linearRoute.activeRouteId = p.activeLinearRouteId;
      }
      if ([25, 45, 90].includes(Number(p.linearTurnAngleDeg))) {
        state.linearRoute.turnAngleDeg = Number(p.linearTurnAngleDeg);
        if (linearTurnAngleSelect) linearTurnAngleSelect.value = String(state.linearRoute.turnAngleDeg);
      }
      if (typeof p.outdoorSpawnMinM === 'number' && Number.isFinite(p.outdoorSpawnMinM)) {
        state.outdoorSpawnMinM = Math.min(120, Math.max(5, Math.round(p.outdoorSpawnMinM)));
        if (spawnMinInput) spawnMinInput.value = String(state.outdoorSpawnMinM);
      }
      if (typeof p.outdoorSpawnMaxM === 'number' && Number.isFinite(p.outdoorSpawnMaxM)) {
        state.outdoorSpawnMaxM = Math.min(200, Math.max(0, Math.round(p.outdoorSpawnMaxM)));
        if (spawnMaxInput) spawnMaxInput.value = String(state.outdoorSpawnMaxM);
      }
      if ([0, 3, 5, 8].includes(Number(p.walkGoalCount))) {
        state.walkGoalCount = Number(p.walkGoalCount);
        if (walkGoalSelect) walkGoalSelect.value = String(state.walkGoalCount);
      }
      if (p.activeCountPref && ['auto', '1', '2', '3', '4', '5'].includes(String(p.activeCountPref))) {
        state.activeCountPref = String(p.activeCountPref);
        activeCountSelect.value = state.activeCountPref;
      }
      if (p.dirStyle && ['clock', 'simple'].includes(p.dirStyle)) {
        state.dirStyle = p.dirStyle;
        dirStyleSelect.value = p.dirStyle;
      }
      if (p.distStyle && ['meters', 'words'].includes(p.distStyle)) {
        state.distStyle = p.distStyle;
        if (distStyleSelect) distStyleSelect.value = p.distStyle;
      }
      if (p.headingMode && ['compass', 'auto', 'course'].includes(p.headingMode)) {
        state.headingMode = p.headingMode;
        headingModeSelect.value = p.headingMode;
      }
      if (p.headsetMode && ['handsfree', 'pausesafe', 'off'].includes(p.headsetMode)) {
        state.headsetMode = p.headsetMode;
        if (headsetModeSelect) headsetModeSelect.value = p.headsetMode;
      } else {
        state.headsetMode = 'handsfree';
        if (headsetModeSelect) headsetModeSelect.value = 'handsfree';
      }
      if (p.riddlesUserOverride === 'on' || p.riddlesUserOverride === 'off') {
        state.riddlesUserOverride = p.riddlesUserOverride;
        chkRiddlesEnabled.checked = (p.riddlesUserOverride === 'on');
      } else {
        state.riddlesUserOverride = null;
        chkRiddlesEnabled.checked = false;
      }
      if (typeof p.movementChallengesEnabled === 'boolean') {
        state.movementChallengesEnabled = p.movementChallengesEnabled;
        if (chkMovementChallenges) chkMovementChallenges.checked = p.movementChallengesEnabled;
      } else {
        state.movementChallengesEnabled = true;
        if (chkMovementChallenges) chkMovementChallenges.checked = true;
      }
      if (p.homePortalOverride === 'on' || p.homePortalOverride === 'off') {
        state.homePortalOverride = p.homePortalOverride;
      } else {
        state.homePortalOverride = null;
      }
      if (typeof syncHomePortalCheckbox === 'function') syncHomePortalCheckbox();
      if (typeof p.calmMode === 'boolean') chkCalmMode.checked = p.calmMode;
      if (typeof p.focusDuck === 'boolean') chkFocusDuck.checked = p.focusDuck;
      if (typeof p.highContrast === 'boolean') chkHighContrast.checked = p.highContrast;
      if (typeof p.cviFocus === 'boolean') {
        state.cviFocus = p.cviFocus;
        if (chkCviFocus) chkCviFocus.checked = p.cviFocus;
      }
      if (p.toneStyle === 'fairytale' || p.toneStyle === 'explorer') {
        state.toneStyle = p.toneStyle;
        if (toneStyleSelect) toneStyleSelect.value = p.toneStyle;
      }
      if (typeof p.volume === 'number' && Number.isFinite(p.volume)) {
        const clampedVol = Math.min(1, Math.max(0, p.volume));
        volSlider.value = String(clampedVol);
        volVal.textContent = `${Math.round(clampedVol * 100)}%`;
        if (masterGain) masterGain.gain.value = clampedVol;
      }
      if (typeof p.srMode === 'boolean') chkSrMode.checked = p.srMode;
      if (p.displayMode === 'simple' || p.displayMode === 'visual') {
        state.displayMode = p.displayMode;
      }
      if (typeof p.showRadar === 'boolean') state.showRadar = p.showRadar;
      if (typeof p.showHud === 'boolean') state.showHud = p.showHud;
      if (typeof p.showStats === 'boolean') state.showStats = p.showStats;
      if (typeof p.showCreatures === 'boolean') state.showCreatures = p.showCreatures;
      if (typeof p.simTurnStepDeg === 'number' && [15, 30, 45].includes(p.simTurnStepDeg)) {
        state.simTurnStepDeg = p.simTurnStepDeg;
        if (simTurnStepSelect) simTurnStepSelect.value = String(p.simTurnStepDeg);
      }
      if (typeof p.indoorRadiusM === 'number' && Number.isFinite(p.indoorRadiusM)) {
        state.indoorRadiusM = Math.min(20, Math.max(2, p.indoorRadiusM));
        if (indoorRadiusSlider) indoorRadiusSlider.value = String(state.indoorRadiusM);
        if (indoorRadiusVal) indoorRadiusVal.textContent = `${state.indoorRadiusM.toFixed(1)} m`;
      }
      if (typeof p.indoorCatchRadiusM === 'number' && Number.isFinite(p.indoorCatchRadiusM)) {
        state.indoorCatchRadiusM = Math.min(1.5, Math.max(0.8, p.indoorCatchRadiusM));
        if (indoorCatchSlider) indoorCatchSlider.value = String(state.indoorCatchRadiusM);
        if (indoorCatchVal) indoorCatchVal.textContent = `${state.indoorCatchRadiusM.toFixed(1)} m`;
      }
      if (typeof p.jumpLureM === 'number' && Number.isFinite(p.jumpLureM)) {
        state.jumpLureM = Math.min(1.5, Math.max(0.2, Math.round(p.jumpLureM * 20) / 20));
        if (jumpLureSlider) jumpLureSlider.value = state.jumpLureM.toFixed(2);
        if (jumpLureVal) jumpLureVal.textContent = formatLureDist(state.jumpLureM);
      }
      if (!needsV2Migration && p.indoorStepSens && ['very_light', 'light', 'medium', 'firm'].includes(p.indoorStepSens)) {
        state.indoorStepSens = p.indoorStepSens;
        if (stepSensSelect) stepSensSelect.value = p.indoorStepSens;
      } else {
        state.indoorStepSens = 'medium';
        if (stepSensSelect) stepSensSelect.value = 'medium';
      }
      if (p.ageProfile && ['under6', 'age6to12', 'adult'].includes(p.ageProfile)) {
        state.ageProfile = p.ageProfile;
        if (ageProfileSelect) ageProfileSelect.value = p.ageProfile;
      }
      if (typeof p.indoorStepTick === 'boolean') {
        state.indoorStepTick = p.indoorStepTick;
        if (chkIndoorStepTick) chkIndoorStepTick.checked = p.indoorStepTick;
      }
      if (!needsV3GyroMigration && (p.indoorHeadingMode === 'gyro' || p.indoorHeadingMode === 'compass')) {
        state.indoorHeadingMode = p.indoorHeadingMode;
        if (indoorHeadingSelect) indoorHeadingSelect.value = p.indoorHeadingMode;
      } else {
        state.indoorHeadingMode = 'gyro';
        if (indoorHeadingSelect) indoorHeadingSelect.value = 'gyro';
      }
      if (typeof p.homeAnchor === 'boolean') chkHomeAnchor.checked = p.homeAnchor;
      if (typeof p.stepSounds === 'boolean') chkStepSounds.checked = p.stepSounds;
      if (typeof p.shakeGreet === 'boolean') chkShakeGreet.checked = p.shakeGreet;
      if (typeof p.headShadow === 'boolean') chkHeadShadow.checked = p.headShadow;
      if (typeof p.autoAnnounce === 'boolean') chkAutoAnnounce.checked = p.autoAnnounce;
      if (typeof p.focusSparkle === 'boolean') chkFocusSparkle.checked = p.focusSparkle;
      if (typeof p.speech === 'boolean') chkSpeech.checked = p.speech;
      if (typeof p.showComputerControls === 'boolean') {
        state.showComputerControls = p.showComputerControls;
        if (chkComputerControls) chkComputerControls.checked = p.showComputerControls;
      }
      if (p.strideProfile && ['child_young', 'child_older', 'adult', 'custom'].includes(p.strideProfile)) {
        state.strideProfile = p.strideProfile;
        if (strideProfileSelect) strideProfileSelect.value = p.strideProfile;
      }
      if (typeof p.adaptiveStride === 'boolean') {
        state.adaptiveStride = p.adaptiveStride;
        if (chkAdaptiveStride) chkAdaptiveStride.checked = p.adaptiveStride;
      }
      if (typeof p.strideM === 'number' && Number.isFinite(p.strideM)) {
        state.strideM = Math.min(0.85, Math.max(0.32, p.strideM));
        if (strideSlider) strideSlider.value = state.strideM.toFixed(2);
        if (strideVal) strideVal.textContent = `${state.strideM.toFixed(2)} m`;
      }
      if (Array.isArray(p.safeSpots)) {
        state.safeSpots = p.safeSpots
          .filter((s) => s && typeof s.x === 'number' && Number.isFinite(s.x) && typeof s.y === 'number' && Number.isFinite(s.y) && typeof s.radius === 'number' && Number.isFinite(s.radius))
          .map((s, idx) => ({
            id: s.id || `sp-${idx}`,
            name: String(s.name || t().safeSpotDefaultName(idx + 1)),
            x: s.x,
            y: s.y,
            radius: Math.min(25, Math.max(0.5, s.radius))
          }));
      }
      if (p.osmMode && ['parks_paths', 'paths_only', 'off'].includes(p.osmMode)) {
        state.osm.mode = p.osmMode;
        if (osmModeSelect) osmModeSelect.value = p.osmMode;
      }
      if (typeof p.avoidStairs === 'boolean') {
        state.osm.avoidStairs = p.avoidStairs;
        if (chkAvoidStairs) chkAvoidStairs.checked = p.avoidStairs;
      }
      if (typeof p.onboardingDone === 'boolean') {
        state.onboardingDone = p.onboardingDone;
      } else {
        state.onboardingDone = true;
      }
      if (typeof p.osmPreset === 'string' && osmPresetSelect && ['', 'klambratun', 'laugardalur', 'tjornin', 'vedurstofuhaed'].includes(p.osmPreset)) {
        state.osm.preset = p.osmPreset;
        osmPresetSelect.value = p.osmPreset;
      }
      applyThemeFlags();
      if (typeof applyDisplayVisibility === 'function') applyDisplayVisibility();
      if (typeof renderSafeSpots === 'function') renderSafeSpots();
      if (needsV2Migration) savePrefs();
    } catch (_) {}
  }

  // STORYBOOK_CHAPTERS loaded from game/content.js

  function loadCollection() {
    try {
      const parsed = JSON.parse(localStorage.getItem(COLLECTION_KEY) || '{"counts":{},"total":0,"portalDelivered":0}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { counts: {}, total: 0, portalDelivered: 0 };
      const rawCounts = (parsed.counts && typeof parsed.counts === 'object' && !Array.isArray(parsed.counts)) ? parsed.counts : {};
      const counts = {};
      for (const [k, v] of Object.entries(rawCounts)) {
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0) counts[k] = Math.floor(v);
      }
      const total = (typeof parsed.total === 'number' && Number.isFinite(parsed.total) && parsed.total >= 0)
        ? Math.floor(parsed.total)
        : Object.values(counts).reduce((a, b) => a + b, 0);
      const portalDelivered = (typeof parsed.portalDelivered === 'number' && Number.isFinite(parsed.portalDelivered) && parsed.portalDelivered >= 0)
        ? Math.floor(parsed.portalDelivered)
        : 0;
      return { counts, total, portalDelivered };
    } catch (_) {
      return { counts: {}, total: 0, portalDelivered: 0 };
    }
  }

  function recordDiscovery(creatureId) {
    const col = loadCollection();
    col.counts[creatureId] = (col.counts[creatureId] || 0) + 1;
    col.total = (col.total || 0) + 1;
    try { localStorage.setItem(COLLECTION_KEY, JSON.stringify(col)); } catch (_) {}
  }

  function recordPortalDelivery(count = 1) {
    const col = loadCollection();
    col.portalDelivered = (col.portalDelivered || 0) + Math.max(0, Math.floor(count));
    try { localStorage.setItem(COLLECTION_KEY, JSON.stringify(col)); } catch (_) {}
  }

  function stopFairytaleChorus() {
    if (Array.isArray(state.collectionChorusTimers)) {
      state.collectionChorusTimers.forEach((tid) => clearSchedTimeout(tid));
      state.collectionChorusTimers = [];
    }
    if (Array.isArray(state.collectionChorusNodes)) {
      state.collectionChorusNodes.forEach((n) => {
        try { if (n.src) n.src.stop(); } catch (_) {}
        try { if (n.panner) n.panner.disconnect(); } catch (_) {}
      });
      state.collectionChorusNodes = [];
    }
    state.collectionChorusPlaying = false;
    if (btnFairytaleChorus) {
      setLabelWithIcon(btnFairytaleChorus, state.toneStyle === 'explorer' ? t().explorerChorusBtn : t().btnFairytaleChorus);
      setAttrIfChanged(btnFairytaleChorus, 'aria-pressed', 'false');
    }
  }

  async function toggleFairytaleChorus() {
    if (state.collectionChorusPlaying) {
      stopFairytaleChorus();
      return;
    }
    const col = loadCollection();
    const unlocked = CREATURES.filter((c) => (col.counts[c.id] || 0) > 0);
    if (!unlocked.length) return;
    initAudio();
    await ensureAudioRunning();
    await loadEmbeddedSfx();
    if (!state.collectionOpen || !audioCtx) return;

    state.collectionChorusPlaying = true;
    const L = t();
    if (btnFairytaleChorus) {
      setLabelWithIcon(btnFairytaleChorus, L.btnStopChorus);
      setAttrIfChanged(btnFairytaleChorus, 'aria-pressed', 'true');
    }
    announceSR(L.chorusPlayingMsg);
    if (typeof playFairytalePortalBeacon === 'function' && sfxBus) {
      playFairytalePortalBeacon(sfxBus);
    }

    const cast = unlocked.slice(0, 4);
    const angles = cast.length === 1 ? [0] : (cast.length === 2 ? [-45, 45] : (cast.length === 3 ? [-60, 0, 60] : [-65, -22, 22, 65]));
    cast.forEach((c, idx) => {
      const tid = schedTimeout(() => {
        if (!state.collectionChorusPlaying || !state.collectionOpen || !audioCtx) return;
        const buf = sfxBuffers[c.id];
        if (!buf) return;
        const panner = new HeadShadowPanner(audioCtx, sfxBus, reverbBus);
        panner.update(2.4, angles[idx], 8, chkHeadShadow.checked, state.mode === 'indoor');
        const src = audioCtx.createBufferSource();
        src.buffer = buf;
        const g = audioCtx.createGain();
        g.gain.value = (sfxNormGains[c.id] || 0.7) * 0.75;
        src.connect(g);
        g.connect(panner.input);
        src.start();
        state.collectionChorusNodes.push({ src, panner });
      }, 250 + idx * 650);
      state.collectionChorusTimers.push(tid);
    });
    const endTid = schedTimeout(() => {
      stopFairytaleChorus();
    }, 4200);
    state.collectionChorusTimers.push(endTid);
  }

  let lastCollectionSig = '';
  function renderCollection() {
    const L = t();
    const col = loadCollection();
    const uniqueFound = CREATURES.filter((c) => (col.counts[c.id] || 0) > 0).length;
    const storyProgress = Math.max(col.total || 0, col.portalDelivered || 0);
    setTextIfChanged(collectionStats, L.collectionStats(uniqueFound, CREATURES.length, col.total || 0, col.portalDelivered || 0));
    if (btnFairytaleChorus) {
      btnFairytaleChorus.disabled = uniqueFound === 0;
      const chorusIdleLbl = state.toneStyle === 'explorer' ? L.explorerChorusBtn : L.btnFairytaleChorus;
      setLabelWithIcon(btnFairytaleChorus, state.collectionChorusPlaying ? L.btnStopChorus : chorusIdleLbl);
      setAttrIfChanged(btnFairytaleChorus, 'aria-pressed', state.collectionChorusPlaying ? 'true' : 'false');
    }
    const sig = `${state.lang}|${col.total || 0}|${col.portalDelivered || 0}|${CREATURES.map((c) => `${c.id}:${col.counts[c.id] || 0}`).join(',')}`;
    if (sig === lastCollectionSig) return;
    lastCollectionSig = sig;

    if (storybookGrid) {
      storybookGrid.innerHTML = '';
      STORYBOOK_CHAPTERS.forEach((ch) => {
        const unlocked = storyProgress >= ch.need;
        const card = document.createElement('div');
        card.className = 'story-chapter' + (unlocked ? ' unlocked' : '');
        const badgeHtml = unlocked ? '<span aria-hidden="true">✨</span>' : '<span aria-hidden="true">🔒</span>';
        card.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <strong>${ch.title[state.lang]}</strong>
            <span class="badge ${unlocked ? 'found' : ''}">${badgeHtml}</span>
          </div>
          <div style="font-size:0.88rem; color:${unlocked ? '#e2e8f0' : 'var(--muted)'};">${unlocked ? ch.text[state.lang] : L.chapterLocked(ch.need)}</div>
        `;
        if (unlocked) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'small';
          setLabelWithIcon(btn, L.readChapterBtn);
          btn.setAttribute('aria-label', `${stripTrailingIcon(L.readChapterBtn)}: ${ch.title[state.lang]}`);
          btn.addEventListener('click', async () => {
            stopFairytaleChorus();
            initAudio();
            await ensureAudioRunning();
            if (!state.collectionOpen) return;
            const chapterText = ch.text[state.lang];
            announceSR(chapterText);
            state.collectionPreviewPlaying = true;
            playPiperClip('story', ch.id, chapterText, () => { state.collectionPreviewPlaying = false; });
          });
          card.appendChild(btn);
        }
        storybookGrid.appendChild(card);
      });
    }

    collectionGrid.innerHTML = '';

    CREATURES.forEach((c) => {
      const count = col.counts[c.id] || 0;
      const unlocked = count > 0;
      const item = document.createElement('div');
      item.className = 'collection-item' + (unlocked ? ' unlocked' : '');
      const badgeHtml = unlocked ? `×${count}` : '<span aria-hidden="true">🔒</span>';
      item.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <strong>${c.names[state.lang]} <span aria-hidden="true" style="color:${c.color}">${c.icon || '●'}</span></strong>
          <span class="badge ${unlocked ? 'found' : ''}">${badgeHtml}</span>
        </div>
        <div style="font-size:0.86rem; color:var(--muted);">${unlocked ? CREATURE_FACTS[c.id][state.lang] : L.collectionLocked}</div>
      `;
      if (unlocked) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'small';
        setLabelWithIcon(btn, L.playSoundBtn);
        btn.setAttribute('aria-label', `${stripTrailingIcon(L.playSoundBtn)}: ${c.names[state.lang]}`);
        btn.addEventListener('click', async () => {
          stopFairytaleChorus();
          initAudio();
          await loadEmbeddedSfx();
          if (!state.collectionOpen) return;
          const buf = sfxBuffers[c.id];
          if (buf && audioCtx) {
            const src = audioCtx.createBufferSource();
            src.buffer = buf;
            src.connect(sfxBus || masterGain);
            src.start();
          }
          const factText = CREATURE_FACTS[c.id][state.lang];
          announceSR(factText);
          const delayMs = buf ? 900 : 0;
          if (state.collectionPreviewTimerId) clearSchedTimeout(state.collectionPreviewTimerId);
          state.collectionPreviewTimerId = schedTimeout(() => {
            state.collectionPreviewTimerId = null;
            if (state.collectionOpen) {
              state.collectionPreviewPlaying = true;
              playPiperClip(c.id, 'fact', factText, () => { state.collectionPreviewPlaying = false; });
            }
          }, delayMs);
        });
        item.appendChild(btn);
      }
      collectionGrid.appendChild(item);
    });
  }

  function openCollection() {
    switchTab('collection');
  }

  function loadSavedRoutes() {
    try {
      const parsed = JSON.parse(localStorage.getItem(ROUTES_KEY) || '[]');
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((rt) => rt && typeof rt === 'object' && !Array.isArray(rt) && Array.isArray(rt.targets))
        .map((rt, idx) => ({
          ...rt,
          name: String(rt.name || `#${idx + 1}`),
          radius: (typeof rt.radius === 'number' && Number.isFinite(rt.radius)) ? Math.min(250, Math.max(2, rt.radius)) : 35,
          targets: rt.targets.filter((pt) => pt && typeof pt.x === 'number' && Number.isFinite(pt.x) && typeof pt.y === 'number' && Number.isFinite(pt.y))
        }));
    } catch (_) {
      return [];
    }
  }

  let lastRoutesSig = '';
  function renderRoutes() {
    const L = t();
    const routes = loadSavedRoutes();
    const sig = `${state.lang}|${JSON.stringify(routes.map((r) => [r.name, r.radius, r.targets.map((pt) => [pt.id, pt.x, pt.y])]))}`;
    if (sig === lastRoutesSig) return;
    lastRoutesSig = sig;
    routeList.innerHTML = '';
    routes.forEach((rt, idx) => {
      const row = document.createElement('div');
      row.className = 'route-row';
      const label = document.createElement('span');
      label.textContent = `${rt.name} (${rt.targets.length} • ${rt.radius}m)`;
      row.appendChild(label);
      const actions = document.createElement('div');
      actions.className = 'btn-row';
      const btnLoad = document.createElement('button');
      btnLoad.type = 'button';
      btnLoad.className = 'small';
      btnLoad.textContent = L.loadRouteBtn;
      btnLoad.setAttribute('aria-label', `${L.loadRouteBtn}: ${rt.name}`);
      btnLoad.addEventListener('click', () => {
        clearTargets();
        victoryCard.classList.add('hidden');
        if (state.mode === 'indoor' && rt.radius <= 20) {
          state.indoorRadiusM = Math.max(2, rt.radius);
          if (indoorRadiusSlider) indoorRadiusSlider.value = String(state.indoorRadiusM);
        } else {
          state.playRadiusM = Math.min(250, Math.max(12, Math.round(rt.radius || state.playRadiusM)));
          radiusSlider.value = String(state.playRadiusM);
        }
        syncSliderAria();
        state.parkCenter = { x: state.player.x, y: state.player.y };
        if (Array.isArray(rt.safeSpots)) {
          state.safeSpots = rt.safeSpots
            .filter((sp) => sp && typeof sp.x === 'number' && Number.isFinite(sp.x) && typeof sp.y === 'number' && Number.isFinite(sp.y))
            .map((sp, spIdx) => ({
              id: sp.id || `sp-${spIdx}`,
              name: String(sp.name || L.safeSpotDefaultName(spIdx + 1)),
              x: sp.x,
              y: sp.y,
              radius: Math.min(25, Math.max(0.5, Number(sp.radius) || 2.5))
            }));
          if (typeof renderSafeSpots === 'function') renderSafeSpots();
          savePrefs();
        }
        if (rt.osm && rt.osm.active) {
          Object.assign(state.osm, rt.osm);
          if (typeof updateOsmStatusUI === 'function') updateOsmStatusUI();
        }
        rt.targets.forEach((pt, i) => {
          const arch = CREATURES.find((c) => c.id === pt.id) || CREATURES[i % CREATURES.length];
          state.targets.push(createTarget(arch, state.parkCenter.x + pt.x, state.parkCenter.y + pt.y, getActiveLevelRules(), {
            uid: `route-${nowEpoch()}-${i}`
          }));
        });
        resetRoundStats();
        renderUI();
        speakSystem(L.routeLoaded(rt.name));
        closeSettings();
      });
      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'small';
      btnDel.textContent = L.deleteRouteBtn;
      btnDel.setAttribute('aria-label', `${L.deleteRouteBtn}: ${rt.name}`);
      btnDel.addEventListener('click', () => {
        const list = loadSavedRoutes();
        list.splice(idx, 1);
        try { localStorage.setItem(ROUTES_KEY, JSON.stringify(list)); } catch (_) {}
        renderRoutes();
      });
      actions.appendChild(btnLoad);
      actions.appendChild(btnDel);
      row.appendChild(actions);
      routeList.appendChild(row);
    });
  }

  function saveCurrentRoute() {
    const routes = loadSavedRoutes();
    const customName = routeNameInput && routeNameInput.value ? routeNameInput.value.trim() : '';
    const name = customName || `#${routes.length + 1} (${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`;
    routes.unshift({
      name,
      radius: activePlayRadiusM(),
      safeSpots: state.safeSpots.map((sp) => ({ ...sp })),
      osm: state.osm.active ? {
        active: true,
        mode: state.osm.mode,
        avoidStairs: state.osm.avoidStairs,
        preset: state.osm.preset,
        parks: state.osm.parks,
        paths: state.osm.paths,
        hazards: state.osm.hazards,
        streetLines: state.osm.streetLines,
        majorStreetLines: state.osm.majorStreetLines,
        barrierLines: state.osm.barrierLines,
        stairPaths: state.osm.stairPaths,
        counts: state.osm.counts,
        origin: state.osm.origin,
        statusKey: 'osmStatusReady',
        statusArgs: [state.osm.counts.parks, state.osm.counts.paths, state.osm.counts.hazards, state.osm.counts.stairs]
      } : null,
      targets: state.targets.map((tg) => ({
        id: tg.arch.id,
        x: Math.round((tg.x - state.parkCenter.x) * 10) / 10,
        y: Math.round((tg.y - state.parkCenter.y) * 10) / 10
      }))
    });
    try { localStorage.setItem(ROUTES_KEY, JSON.stringify(routes.slice(0, 8))); } catch (_) {}
    if (routeNameInput) routeNameInput.value = '';
    renderRoutes();
    addLog(t().routeSaved(name));
  }

  function recordPlayerMovement(prevX, prevY, newX, newY) {
    const step = Math.hypot(newX - prevX, newY - prevY);
    if (step > 0 && Number.isFinite(step)) {
      state.om.walkedMetersTotal += step;
      state.om.walkedSinceCatch += step;
    }
  }

  function resetRoundStats() {
    state.roundStartedAt = nowEpoch();
    state.roundHints = 0;
    state.roundAttempts = 0;
    state.roundEscapes = 0;
    state.om.walkedSinceCatch = 0;
    updateSummaryBox();
  }

  function avgEfficiencyPct() {
    return HljodleitRules.avgEfficiencyPct(state.om.efficiencies);
  }

  function buildSpokenOmSummary(goalCount = 0) {
    const L = t();
    const meters = Math.round(state.om.walkedMetersTotal || 0);
    const effPct = avgEfficiencyPct();
    const noneLabel = state.lang === 'is' ? 'ekkert enn' : (state.lang === 'da' ? 'ingen endnu' : 'none yet');
    const leftStr = state.om.leftCatches ? `${(state.om.leftSecSum / state.om.leftCatches).toFixed(1)} s` : noneLabel;
    const rightStr = state.om.rightCatches ? `${(state.om.rightSecSum / state.om.rightCatches).toFixed(1)} s` : noneLabel;
    return L.spokenOmSummary(state.catchesTotal, meters, effPct, leftStr, rightStr, goalCount);
  }

  function updateSummaryBox() {
    const L = t();
    const sec = Math.max(1, Math.round((nowEpoch() - state.roundStartedAt) / 1000));
    const rec = loadScoreRecord();
    const effPct = avgEfficiencyPct();
    const leftAvg = state.om.leftCatches ? (state.om.leftSecSum / state.om.leftCatches).toFixed(1) + 's' : '—';
    const rightAvg = state.om.rightCatches ? (state.om.rightSecSum / state.om.rightCatches).toFixed(1) + 's' : '—';
    const base = L.summaryText(
      sec, state.roundHints, state.roundAttempts, L.diffShort[state.difficulty], activePlayRadiusM(),
      state.score, state.level, Math.max(rec.bestScore || 0, state.score), Math.max(rec.bestLevel || 1, state.level),
      state.catchesTotal, state.roundEscapes
    );
    setTextIfChanged(omSummaryBox, `${base} • ${L.omMetrics(Math.round(state.om.walkedMetersTotal), effPct, leftAvg, rightAvg)}`);
  }

  function buildOmReportText() {
    return HljodleitRules.buildOmReportText(omSummaryBox.textContent, state.om.events);
  }

  function buildOmCsv() {
    return HljodleitRules.buildOmCsv(state.om.events);
  }

  let lastLevelRulesSig = '';
  function renderLevelRules() {
    const L = t();
    if (!levelRulesList) return;
    const sig = `${state.lang}|${state.level}`;
    if (sig === lastLevelRulesSig) return;
    lastLevelRulesSig = sig;
    levelRulesList.innerHTML = '';
    for (let lvl = 1; lvl <= 5; lvl++) {
      const cfg = getLevelConfig(lvl);
      const row = document.createElement('div');
      row.className = 'rule-row' + (state.level === lvl ? ' current' : '');
      row.innerHTML = L.levelRuleRow(cfg);
      levelRulesList.appendChild(row);
    }
  }

  let srAnnounceFlip = false;
  function announceSR(text) {
    if (!text) return;
    devSim.lastSpokenText = String(text);
    // Strictly mutually exclusive: only write to #srLive when Screen Reader Only mode is checked,
    // so VoiceOver / TalkBack never talks over built-in game TTS.
    if (!srLive || !chkSrMode || !chkSrMode.checked) return;
    srAnnounceFlip = !srAnnounceFlip;
    // Alternating trailing NBSP forces iOS VoiceOver & TalkBack to re-speak identical repeated instructions/hints
    srLive.textContent = srAnnounceFlip ? `${text}\u00A0` : String(text);
  }

  function speakSystem(text, interrupt = true, sysKeys = null, skipLog = false, onEnded = null) {
    devSim.lastSpokenText = String(text || '');
    if (!skipLog) addLog(text);
    announceSR(text);
    if (chkSrMode.checked || !chkSpeech.checked) {
      if (typeof onEnded === 'function') onEnded();
      return;
    }

    // Prefer offline Web Audio Piper clips whenever available across all languages so iOS Safari
    // speechSynthesis never hijacks AVAudioSession or glitches 3D spatial audio during gameplay.
    const hasOfflineKeys = Array.isArray(sysKeys) && sysKeys.length > 0 && audioCtx && voiceBus
      && sysKeys.every((k) => EMBEDDED_AUDIO.tts && EMBEDDED_AUDIO.tts[`${state.lang}|sys|${k}`]);
    if (hasOfflineKeys) {
      stopAllVoice();
      voiceSafetyUntil = nowPerf() + 9000;
      playSysClipQueue(sysKeys, onEnded);
      return;
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      if (typeof onEnded === 'function') onEnded();
      return;
    }
    try {
      if (interrupt) stopAllVoice();
      else stopActiveVoiceNodesOnly();
      const mySeq = state.voiceSeqId;
      let doneFired = false;
      const finishUtt = () => {
        synthSpeakUntil = 0;
        if (!doneFired) {
          doneFired = true;
          if (mySeq === state.voiceSeqId && typeof onEnded === 'function') onEnded();
        }
      };
      const utt = new SpeechSynthesisUtterance(text);
      utt.lang = t().locale;
      utt.rate = 1.0;
      utt.pitch = 1.04;
      synthSpeakUntil = nowPerf() + Math.min(9000, Math.max(4000, String(text || '').length * 80));
      utt.onend = finishUtt;
      utt.onerror = finishUtt;
      window.speechSynthesis.speak(utt);
    } catch (_) {
      if (typeof onEnded === 'function') onEnded();
    }
  }

  function addLog(text) {
    const el = document.createElement('div');
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    el.textContent = `[${time}] ${text}`;
    logBox.prepend(el);
    while (logBox.children.length > 35) logBox.removeChild(logBox.lastChild);
  }

  // =========================================================================
  // 6. Orientation Math & Radius-Aware Creature Spawning (core geometry from engine/spatial-geometry.js)
  // =========================================================================
  function cardinalFromDeg(deg) { return t().cardinals[Math.round(normalizeDeg(deg) / 45) % 8]; }

  function directionSysKey(relDeg) {
    if (state.dirStyle === 'simple') {
      const a = Math.abs(relDeg);
      if (a <= 22) return 'dir_ahead';
      if (a >= 158) return 'dir_behind';
      if (relDeg > 65) return 'dir_right';
      if (relDeg > 22) return 'dir_slight_right';
      if (relDeg < -65) return 'dir_left';
      return 'dir_slight_left';
    }
    return `clk_${clockFaceFromRelDeg(relDeg)}`;
  }

  function directionPhrase(relDeg) {
    const L = t();
    if (state.dirStyle === 'simple') {
      const a = Math.abs(relDeg);
      if (a <= 22) return L.simpleDirs.ahead;
      if (a >= 158) return L.simpleDirs.behind;
      if (relDeg > 65) return L.simpleDirs.right;
      if (relDeg > 22) return L.simpleDirs.slight_right;
      if (relDeg < -65) return L.simpleDirs.left;
      return L.simpleDirs.slight_left;
    }
    return L.clockPhrase(clockFaceFromRelDeg(relDeg));
  }

  function distanceWordBand(distM) {
    const capR = captureRadius();
    const activeR = state.mode === 'indoor' ? activePlayRadiusM() : Math.max(12, getOutdoorSpawnRange().maxM);
    const span = Math.max(0.6, activeR - capR);
    const veryCloseMax = capR + span * 0.30;
    const prettyCloseMax = capR + span * 0.68;
    if (distM <= veryCloseMax) return 'very_close';
    if (distM <= prettyCloseMax) return 'pretty_close';
    return 'far';
  }

  function distanceSysKey(distM) {
    if (state.distStyle === 'words') {
      return `dist_${distanceWordBand(distM)}`;
    }
    const snapped = snapMetersForSpeech(distM);
    return snapped > 100 ? 'm_over100' : `m_${snapped}`;
  }

  function distancePhrase(distM) {
    const L = t();
    if (state.distStyle === 'words') {
      const band = distanceWordBand(distM);
      if (band === 'very_close') return L.distVeryClose;
      if (band === 'pretty_close') return L.distPrettyClose;
      return L.distFar;
    }
    return L.distMetersPhrase(snapMetersForSpeech(distM));
  }

  function metersOffsetToLatLon(x, y, origin) {
    return Geo.metersOffsetToLatLon(x, y, origin || OSM_PRESETS.klambratun);
  }

  function getCurrentEarthLatLon() {
    if (state.gpsLatestLatLon && Number.isFinite(state.gpsLatestLatLon.lat) && Number.isFinite(state.gpsLatestLatLon.lon)) {
      return { ...state.gpsLatestLatLon };
    }
    const ref = state.gpsOrigin || OSM_PRESETS.klambratun;
    const ll = metersOffsetToLatLon(state.player.x || 0, state.player.y || 0, ref);
    return { lat: ll.lat, lon: ll.lon, acc: state.gpsAccuracy };
  }

  function hasActiveCustomZone() {
    return Boolean(state.customZone && state.customZone.activeZone && Array.isArray(state.customZone.localPoly) && state.customZone.localPoly.length >= 3);
  }

  function isInsideCustomZone(x, y, insetM = 0) {
    if (!hasActiveCustomZone()) return false;
    return isInsidePolygonWithInset(x, y, state.customZone.localPoly, insetM);
  }

  function loadSavedCustomZones() {
    try {
      const parsed = JSON.parse(localStorage.getItem(CUSTOM_ZONES_KEY) || '[]');
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((z) => z && typeof z === 'object' && Array.isArray(z.corners) && z.corners.length >= 3 && z.home && Number.isFinite(z.home.lat) && Number.isFinite(z.home.lon))
        .map((z, idx) => ({
          id: String(z.id || `cz-${idx}`),
          name: String(z.name || t().customZoneDefaultName(idx + 1)),
          corners: z.corners.filter((c) => c && Number.isFinite(c.lat) && Number.isFinite(c.lon)).map((c) => ({ lat: c.lat, lon: c.lon })),
          home: { lat: z.home.lat, lon: z.home.lon },
          homeMode: z.homeMode === 'here' ? 'here' : 'center',
          widthM: Number.isFinite(z.widthM) ? Math.round(z.widthM) : 20,
          heightM: Number.isFinite(z.heightM) ? Math.round(z.heightM) : 20,
          areaM2: Number.isFinite(z.areaM2) ? Math.round(z.areaM2) : 400
        }))
        .filter((z) => z.corners.length >= 3)
        .slice(0, 12);
    } catch (_) {
      return [];
    }
  }

  function saveCustomZoneRecord(zone) {
    const zones = loadSavedCustomZones().filter((z) => z.id !== zone.id);
    zones.unshift(zone);
    try { localStorage.setItem(CUSTOM_ZONES_KEY, JSON.stringify(zones.slice(0, 12))); } catch (_) {}
  }

  function reprojectActiveCustomZone() {
    const cz = state.customZone;
    if (!cz || !cz.activeZone || !Array.isArray(cz.activeZone.corners) || cz.activeZone.corners.length < 3) {
      if (cz) { cz.localPoly = []; cz.metrics = null; }
      return false;
    }
    if (!state.gpsOrigin) {
      state.gpsOrigin = { lat: cz.activeZone.home.lat, lon: cz.activeZone.home.lon };
    }
    const origin = state.gpsOrigin;
    const localPoly = cz.activeZone.corners.map((c) => gpsToMeters(c.lat, c.lon, origin));
    const localHome = gpsToMeters(cz.activeZone.home.lat, cz.activeZone.home.lon, origin);
    cz.localPoly = localPoly;
    cz.metrics = computePolygonMetrics(localPoly, localHome);
    if (state.mode !== 'indoor' && state.outdoorAreaMode === 'custom') {
      state.parkCenter = { x: localHome.x, y: localHome.y };
    }
    return true;
  }

  let lastCustomZonesSig = '';
  function renderCustomZoneUI() {
    const L = t();
    const cz = state.customZone;
    const phase = cz.phase || 'idle';
    const isRec = phase === 'recording';
    const isHome = phase === 'choose_home';
    const hasActive = hasActiveCustomZone();

    if (customZoneIdleRow) customZoneIdleRow.classList.toggle('hidden', isRec || isHome);
    if (customZoneNameRow) customZoneNameRow.classList.toggle('hidden', !(isRec || isHome));
    if (customZoneRecordRow) customZoneRecordRow.classList.toggle('hidden', !isRec);
    if (customZoneMoveHomeWrap) customZoneMoveHomeWrap.classList.toggle('hidden', !hasActive);
    if (btnZoneStart) setLabelWithIcon(btnZoneStart, L.btnZoneStart);
    if (btnZoneImportToggle) setTextIfChanged(btnZoneImportToggle, L.importItemBtn);
    if (btnZoneMarkCorner) setLabelWithIcon(btnZoneMarkCorner, L.btnZoneMarkCorner);
    if (btnZoneUndoCorner) {
      const disUndo = cz.draftCorners.length === 0;
      if (btnZoneUndoCorner.disabled !== disUndo) btnZoneUndoCorner.disabled = disUndo;
      setLabelWithIcon(btnZoneUndoCorner, L.btnZoneUndoCorner);
    }
    if (btnZoneFinishCorners) {
      const disFin = cz.draftCorners.length < 3;
      if (btnZoneFinishCorners.disabled !== disFin) btnZoneFinishCorners.disabled = disFin;
      setLabelWithIcon(btnZoneFinishCorners, L.btnZoneFinishCorners);
    }
    if (btnZoneCancelRecord) setTextIfChanged(btnZoneCancelRecord, L.btnZoneCancelRecord);
    if (btnZoneCancelHome) setTextIfChanged(btnZoneCancelHome, L.btnZoneCancelRecord);
    if (btnZoneMoveHome) setLabelWithIcon(btnZoneMoveHome, L.btnZoneMoveHome);
    if (customZoneHomeStep) {
      customZoneHomeStep.classList.toggle('hidden', !isHome);
    }
    if (customZoneHomePrompt && isHome) {
      setTextIfChanged(customZoneHomePrompt, isHomePortalActive() ? L.customZoneHomePromptPortal : L.customZoneHomePromptBase);
    }
    if (customZoneNameInput) {
      if (customZoneNameInput.placeholder !== L.customZoneNamePlaceholder) customZoneNameInput.placeholder = L.customZoneNamePlaceholder;
      setAttrIfChanged(customZoneNameInput, 'aria-label', L.customZoneNameAria);
    }
    if (btnZoneHomeHere) setLabelWithIcon(btnZoneHomeHere, L.btnZoneHomeHere);
    if (btnZoneHomeCenter) setLabelWithIcon(btnZoneHomeCenter, L.btnZoneHomeCenter);

    if (customZoneStatus) {
      let txt;
      if (isRec) {
        let lastM = 0;
        if (cz.draftCorners.length >= 2) {
          const prev = cz.draftCorners[cz.draftCorners.length - 2];
          const cur = cz.draftCorners[cz.draftCorners.length - 1];
          const d = gpsToMeters(cur.lat, cur.lon, prev);
          lastM = Math.round(Math.hypot(d.x, d.y));
        }
        txt = L.customZoneRecordingStatus(cz.draftCorners.length, lastM);
      } else if (isHome) {
        txt = isHomePortalActive() ? L.customZoneHomePromptPortal : L.customZoneHomePromptBase;
      } else if (hasActive) {
        const z = cz.activeZone;
        const m = cz.metrics || z;
        const homeLbl = z.homeMode === 'here' ? L.customZoneHomeHereLbl : L.customZoneHomeCenterLbl;
        txt = L.customZoneActiveStatus(z.name, z.corners.length, m.widthM, m.heightM, m.areaM2, homeLbl);
      } else {
        txt = L.customZoneEmpty;
      }
      setTextIfChanged(customZoneStatus, txt);
    }

    if (customZoneList) {
      const zones = loadSavedCustomZones();
      const sig = `${state.lang}|${cz.activeZoneId || ''}|${zones.map((z) => `${z.id}:${z.name}:${z.widthM}x${z.heightM}:${z.homeMode}`).join('|')}`;
      if (sig !== lastCustomZonesSig) {
        lastCustomZonesSig = sig;
        customZoneList.innerHTML = '';
        zones.forEach((z) => {
          const row = document.createElement('div');
          row.className = 'route-row';
          const isCur = cz.activeZoneId === z.id;
          const info = document.createElement('span');
          info.textContent = `${isCur ? '● ' : ''}${z.name} (${z.corners.length} • ${z.widthM}×${z.heightM} m)`;
          const actions = document.createElement('div');
          actions.style.display = 'flex';
          actions.style.gap = '6px';
          const btnLoad = document.createElement('button');
          btnLoad.type = 'button';
          btnLoad.className = 'small';
          btnLoad.textContent = L.loadRouteBtn;
          btnLoad.setAttribute('aria-label', `${L.loadRouteBtn}: ${z.name}`);
          btnLoad.addEventListener('click', () => loadCustomZoneById(z.id));
          const btnShare = document.createElement('button');
          btnShare.type = 'button';
          btnShare.className = 'small';
          btnShare.textContent = L.shareItemBtn;
          btnShare.setAttribute('aria-label', `${L.shareItemBtn}: ${z.name}`);
          btnShare.addEventListener('click', () => shareCustomZoneById(z.id));
          const btnDel = document.createElement('button');
          btnDel.type = 'button';
          btnDel.className = 'small warn';
          btnDel.textContent = L.deleteRouteBtn;
          btnDel.setAttribute('aria-label', `${L.deleteRouteBtn}: ${z.name}`);
          btnDel.addEventListener('click', () => deleteCustomZoneById(z.id));
          actions.appendChild(btnLoad);
          actions.appendChild(btnShare);
          actions.appendChild(btnDel);
          row.appendChild(info);
          row.appendChild(actions);
          customZoneList.appendChild(row);
        });
      }
    }
  }

  function isOutdoorRecordingActive() {
    return Boolean((state.customZone && state.customZone.phase !== 'idle') || (state.linearRoute && state.linearRoute.recording));
  }

  function syncRecordingWakeAndMedia() {
    if (isOutdoorRecordingActive()) {
      requestWakeLock();
      if (state.headsetMode !== 'off') startMediaAnchor();
    } else if (!state.running) {
      releaseWakeLock();
      stopMediaAnchor(state.headsetMode === 'pausesafe');
    }
  }

  function resetCustomZoneDraft() {
    if (!state.customZone || state.customZone.phase === 'idle') return;
    state.customZone.phase = 'idle';
    state.customZone.draftCorners = [];
    state.customZone.draftMetrics = null;
    state.customZone.announcedLoopClose = false;
    renderCustomZoneUI();
    syncRecordingWakeAndMedia();
  }

  function startCustomZoneRecording() {
    if (state.running) setGameRunning(false, false);
    if (typeof resetLinearRouteDraft === 'function') resetLinearRouteDraft();
    if (typeof closeOutdoorImport === 'function') closeOutdoorImport(false);
    state.customZone.phase = 'recording';
    state.customZone.draftCorners = [];
    state.customZone.draftMetrics = null;
    state.customZone.announcedLoopClose = false;
    renderCustomZoneUI();
    syncRecordingWakeAndMedia();
    speakSystem(t().msgZoneStart, true);
    if (btnZoneMarkCorner) focusSafely(btnZoneMarkCorner);
  }

  function cancelCustomZoneRecording() {
    const hadFocus = isFocusInside(customZoneHomeStep) || isFocusInside($('customZoneRecordRow')) || isFocusInside(customZoneNameRow);
    state.customZone.phase = 'idle';
    state.customZone.draftCorners = [];
    state.customZone.draftMetrics = null;
    state.customZone.announcedLoopClose = false;
    renderCustomZoneUI();
    syncRecordingWakeAndMedia();
    speakSystem(t().msgZoneCancelled, true);
    if (hadFocus && btnZoneStart) focusSafely(btnZoneStart);
  }

  function markCustomZoneCorner() {
    const cz = state.customZone;
    if (cz.phase !== 'recording') return false;
    const L = t();
    const pt = getCurrentEarthLatLon();
    const check = GpsNav.evaluatePolygonCornerAdd(cz.draftCorners, pt);
    if (!check.ok) {
      if (check.reason === 'max_corners') speakSystem(L.msgZoneMaxCorners, true);
      else if (check.reason === 'too_close') speakSystem(L.msgZoneCornerTooClose, true);
      return false;
    }
    cz.draftCorners.push({ lat: pt.lat, lon: pt.lon, acc: pt.acc });
    haptic(30);
    const accM = (typeof pt.acc === 'number' && Number.isFinite(pt.acc)) ? Math.round(pt.acc) : null;
    speakSystem(L.msgZoneCornerMarked(cz.draftCorners.length, Math.round(check.distFromPrev), accM), true);
    renderCustomZoneUI();
    if (state.showRadar || state.radarPeekActive) drawRadar();
    return true;
  }

  function undoCustomZoneCorner() {
    const cz = state.customZone;
    if (cz.phase !== 'recording' || !cz.draftCorners.length) return false;
    cz.draftCorners.pop();
    speakSystem(t().msgZoneCornerUndone(cz.draftCorners.length), true);
    renderCustomZoneUI();
    if (state.showRadar || state.radarPeekActive) drawRadar();
    return true;
  }

  function finishCustomZoneCorners() {
    const cz = state.customZone;
    const L = t();
    if (cz.phase !== 'recording') return false;
    const res = GpsNav.validatePolygonDraft(cz.draftCorners);
    if (!res.ok) {
      if (res.reason === 'need_min_corners') speakSystem(L.msgZoneNeed3, true);
      else if (res.reason === 'self_intersecting') speakSystem(L.msgZoneCrossed, true);
      else if (res.reason === 'too_small') speakSystem(L.msgZoneTooSmall, true);
      return false;
    }
    cz.draftMetrics = res.metrics;
    const narrowNote = res.narrow ? ` ${L.msgZoneNarrowWarn}` : '';
    // When returning creatures to Home Base (Fairytale Portal) is ON outdoors, always prompt user to choose Home Base!
    if (isHomePortalActive()) {
      cz.phase = 'choose_home';
      renderCustomZoneUI();
      speakSystem(`${L.customZoneHomePromptPortal}${narrowNote}`, true);
      if (btnZoneHomeHere) focusSafely(btnZoneHomeHere);
      return true;
    }
    // When Home Base creature return is OFF outdoors, finalize directly with zone center (still movable anytime via Move Home Base Here!)
    if (narrowNote) addLog(L.msgZoneNarrowWarn);
    return finalizeCustomZoneHome('center');
  }

  function finalizeCustomZoneHome(homeMode = 'center') {
    const cz = state.customZone;
    const L = t();
    if (!cz.draftCorners || cz.draftCorners.length < 3) return false;
    const ref = cz.draftCorners[0];
    const localDraft = cz.draftCorners.map((c) => gpsToMeters(c.lat, c.lon, ref));
    const metrics = cz.draftMetrics || computePolygonMetrics(localDraft);
    if (!metrics || metrics.areaM2 < 25) return false;

    let homeLL;
    let finalHomeMode = homeMode === 'here' ? 'here' : 'center';
    if (finalHomeMode === 'here') {
      const cur = getCurrentEarthLatLon();
      homeLL = { lat: cur.lat, lon: cur.lon };
    } else {
      const ctr = metrics.safeCenter || metrics.centroid;
      homeLL = metersOffsetToLatLon(ctr.x, ctr.y, ref);
    }

    const existingCount = loadSavedCustomZones().length;
    const rawName = customZoneNameInput ? customZoneNameInput.value.trim() : '';
    const name = rawName || L.customZoneDefaultName(existingCount + 1);
    const zone = {
      id: `cz-${nowEpoch()}`,
      name,
      corners: cz.draftCorners.map((c) => ({ lat: c.lat, lon: c.lon })),
      home: homeLL,
      homeMode: finalHomeMode,
      widthM: metrics.widthM,
      heightM: metrics.heightM,
      areaM2: metrics.areaM2,
      createdAt: nowEpoch()
    };

    const hadFocusInside = isFocusInside(customZoneHomeStep) || isFocusInside($('customZoneRecordRow')) || isFocusInside(customZoneNameRow);
    saveCustomZoneRecord(zone);
    cz.phase = 'idle';
    cz.draftCorners = [];
    cz.draftMetrics = null;
    cz.announcedLoopClose = false;
    cz.activeZoneId = zone.id;
    cz.activeZone = zone;
    if (customZoneNameInput) customZoneNameInput.value = '';
    syncRecordingWakeAndMedia();

    reprojectActiveCustomZone();
    state.outdoorAreaMode = 'custom';
    syncOutdoorModeUI();
    savePrefs();
    if (state.mode !== 'indoor' && state.tutorialStep === 0) {
      spawnParkTargets(false, { keepParkCenter: true });
    }
    renderCustomZoneUI();
    renderUI(undefined, true);
    const homeLbl = finalHomeMode === 'here' ? L.customZoneHomeHereLbl : L.customZoneHomeCenterLbl;
    speakSystem(L.msgZoneReady(zone.name, zone.corners.length, zone.widthM, zone.heightM, homeLbl, isHomePortalActive()), true);
    if (hadFocusInside && btnZoneStart) focusSafely(btnZoneStart);
    return true;
  }

  function moveCustomZoneHomeHere() {
    const cz = state.customZone;
    if (!hasActiveCustomZone()) return false;
    const cur = getCurrentEarthLatLon();
    cz.activeZone.home = { lat: cur.lat, lon: cur.lon };
    cz.activeZone.homeMode = 'here';
    saveCustomZoneRecord(cz.activeZone);
    reprojectActiveCustomZone();
    renderCustomZoneUI();
    renderUI(undefined, true);
    speakSystem(t().msgZoneHomeMoved, true);
    return true;
  }

  function loadCustomZoneById(id, opts = {}) {
    const zones = loadSavedCustomZones();
    const found = zones.find((z) => z.id === id);
    if (!found) return false;
    state.customZone.phase = 'idle';
    state.customZone.draftCorners = [];
    state.customZone.draftMetrics = null;
    state.customZone.activeZoneId = found.id;
    state.customZone.activeZone = found;
    reprojectActiveCustomZone();
    if (!opts.silent) {
      state.outdoorAreaMode = 'custom';
      syncOutdoorModeUI();
      savePrefs();
      if (state.mode !== 'indoor' && state.tutorialStep === 0) {
        spawnParkTargets(false, { keepParkCenter: true });
      }
      speakSystem(t().msgZoneLoaded(found.name, found.widthM, found.heightM), true);
    }
    renderCustomZoneUI();
    renderUI(undefined, true);
    return true;
  }

  function deleteCustomZoneById(id) {
    const hadFocus = isFocusInside(customZoneList);
    const zones = loadSavedCustomZones().filter((z) => z.id !== id);
    try { localStorage.setItem(CUSTOM_ZONES_KEY, JSON.stringify(zones)); } catch (_) {}
    if (state.customZone.activeZoneId === id) {
      state.customZone.activeZoneId = null;
      state.customZone.activeZone = null;
      state.customZone.localPoly = [];
      state.customZone.metrics = null;
      savePrefs();
    }
    lastCustomZonesSig = '';
    renderCustomZoneUI();
    updateGpsStatusUI();
    renderUI(undefined, true);
    speakSystem(t().msgZoneDeleted, true);
    if (hadFocus && btnZoneStart) focusSafely(btnZoneStart);
  }

  // =========================================================================
  // Linear / Trail Mode: Recorded GPS Routes with Auto Turn Detection (25/45/90 deg)
  // =========================================================================
  function hasActiveLinearRoute() {
    return Boolean(state.linearRoute && state.linearRoute.activeRoute && Array.isArray(state.linearRoute.localLine) && state.linearRoute.localLine.length >= 2);
  }

  function loadSavedLinearRoutes() {
    try {
      const parsed = JSON.parse(localStorage.getItem(LINEAR_ROUTES_KEY) || '[]');
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((rt) => rt && typeof rt === 'object' && Array.isArray(rt.points) && rt.points.length >= 2)
        .map((rt, idx) => {
          const points = rt.points
            .filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon))
            .map((p) => ({ lat: p.lat, lon: p.lon }));
          return {
            id: String(rt.id || `lr-${idx}`),
            name: String(rt.name || t().linearRouteDefaultName(idx + 1)),
            points,
            turnAngleDeg: [25, 45, 90].includes(Number(rt.turnAngleDeg)) ? Number(rt.turnAngleDeg) : 25,
            lengthM: Number.isFinite(rt.lengthM) ? Math.round(rt.lengthM) : Math.round(computeLatLonPathMeters(points))
          };
        })
        .filter((rt) => rt.points.length >= 2)
        .slice(0, 12);
    } catch (_) {
      return [];
    }
  }

  function saveLinearRouteRecord(route) {
    const list = loadSavedLinearRoutes().filter((r) => r.id !== route.id);
    list.unshift(route);
    try { localStorage.setItem(LINEAR_ROUTES_KEY, JSON.stringify(list.slice(0, 12))); } catch (_) {}
  }

  function reprojectActiveLinearRoute(opts = {}) {
    const lr = state.linearRoute;
    if (!lr || !lr.activeRoute || !Array.isArray(lr.activeRoute.points) || lr.activeRoute.points.length < 2) {
      if (lr) lr.localLine = [];
      return false;
    }
    if (!state.gpsOrigin) {
      state.gpsOrigin = { lat: lr.activeRoute.points[0].lat, lon: lr.activeRoute.points[0].lon };
    }
    lr.localLine = lr.activeRoute.points.map((p) => gpsToMeters(p.lat, p.lon, state.gpsOrigin));
    lr.turnVertices = getPolylineTurnVertices(lr.localLine, 22);
    if (opts.anchorHome && state.mode !== 'indoor' && state.outdoorAreaMode === 'linear' && isHomePortalActive() && lr.localLine.length >= 2) {
      state.parkCenter = { x: lr.localLine[0].x, y: lr.localLine[0].y };
    }
    return true;
  }

  let lastLinearRoutesSig = '';
  function renderLinearRouteUI() {
    const L = t();
    const lr = state.linearRoute;
    const isRec = !!lr.recording;
    const hasActive = hasActiveLinearRoute();

    if (linearTurnAngleSelect) setValIfChanged(linearTurnAngleSelect, String(lr.turnAngleDeg));
    if (linearRouteIdleRow) linearRouteIdleRow.classList.toggle('hidden', isRec);
    if (linearClearActiveWrap) linearClearActiveWrap.classList.toggle('hidden', !hasActive);
    if (linearRouteNameRow) linearRouteNameRow.classList.toggle('hidden', !isRec);
    if (linearRouteRecordRow) linearRouteRecordRow.classList.toggle('hidden', !isRec);

    if (btnLinearStart) setLabelWithIcon(btnLinearStart, L.btnLinearStart);
    if (btnLinearUseOsm) setLabelWithIcon(btnLinearUseOsm, L.btnLinearUseOsm);
    if (btnLinearImportToggle) setTextIfChanged(btnLinearImportToggle, L.importItemBtn);
    if (btnLinearMarkPt) setLabelWithIcon(btnLinearMarkPt, L.btnLinearMarkPt);
    if (btnLinearUndoPt) {
      const disUndo = lr.draftPoints.length <= 1;
      if (btnLinearUndoPt.disabled !== disUndo) btnLinearUndoPt.disabled = disUndo;
      setLabelWithIcon(btnLinearUndoPt, L.btnLinearUndoPt);
    }
    if (btnLinearFinish) {
      const curPt = getCurrentEarthLatLon();
      const previewPts = lr.draftPoints.length ? [...lr.draftPoints, curPt] : [];
      const disFinish = computeLatLonPathMeters(previewPts) < 10;
      if (btnLinearFinish.disabled !== disFinish) btnLinearFinish.disabled = disFinish;
      setLabelWithIcon(btnLinearFinish, L.btnLinearFinish);
    }
    if (btnLinearCancel) setTextIfChanged(btnLinearCancel, L.btnLinearCancel);
    if (linearRouteNameInput) {
      if (linearRouteNameInput.placeholder !== L.linearRouteNamePlaceholder) linearRouteNameInput.placeholder = L.linearRouteNamePlaceholder;
      setAttrIfChanged(linearRouteNameInput, 'aria-label', L.linearRouteNameAria);
    }

    if (linearRouteStatus) {
      let txt;
      if (isRec) {
        const curPt = getCurrentEarthLatLon();
        const previewPts = lr.draftPoints.length ? [...lr.draftPoints, curPt] : [];
        const lenM = Math.round(computeLatLonPathMeters(previewPts));
        txt = L.linearRouteRecordingStatus(lr.draftPoints.length, lenM, lr.turnAngleDeg);
      } else if (hasActive) {
        const rt = lr.activeRoute;
        txt = L.linearRouteActiveStatus(rt.name, rt.points.length, rt.lengthM, rt.turnAngleDeg);
      } else {
        txt = L.linearRouteEmpty;
      }
      setTextIfChanged(linearRouteStatus, txt);
    }

    if (linearRouteList) {
      const routes = loadSavedLinearRoutes();
      const sig = `${state.lang}|${lr.activeRouteId || ''}|${routes.map((r) => `${r.id}:${r.name}:${r.lengthM}:${r.points.length}`).join('|')}`;
      if (sig !== lastLinearRoutesSig) {
        lastLinearRoutesSig = sig;
        linearRouteList.innerHTML = '';
        routes.forEach((rt) => {
          const row = document.createElement('div');
          row.className = 'route-row';
          const isCur = lr.activeRouteId === rt.id;
          const info = document.createElement('span');
          info.textContent = `${isCur ? '● ' : ''}${rt.name} (${rt.points.length} • ${rt.lengthM} m)`;
          const actions = document.createElement('div');
          actions.style.display = 'flex';
          actions.style.gap = '6px';
          const btnLoad = document.createElement('button');
          btnLoad.type = 'button';
          btnLoad.className = 'small';
          btnLoad.textContent = L.loadRouteBtn;
          btnLoad.setAttribute('aria-label', `${L.loadRouteBtn}: ${rt.name}`);
          btnLoad.addEventListener('click', () => loadLinearRouteById(rt.id));
          const btnShare = document.createElement('button');
          btnShare.type = 'button';
          btnShare.className = 'small';
          btnShare.textContent = L.shareItemBtn;
          btnShare.setAttribute('aria-label', `${L.shareItemBtn}: ${rt.name}`);
          btnShare.addEventListener('click', () => shareLinearRouteById(rt.id));
          const btnDel = document.createElement('button');
          btnDel.type = 'button';
          btnDel.className = 'small warn';
          btnDel.textContent = L.deleteRouteBtn;
          btnDel.setAttribute('aria-label', `${L.deleteRouteBtn}: ${rt.name}`);
          btnDel.addEventListener('click', () => deleteLinearRouteById(rt.id));
          actions.appendChild(btnLoad);
          actions.appendChild(btnShare);
          actions.appendChild(btnDel);
          row.appendChild(info);
          row.appendChild(actions);
          linearRouteList.appendChild(row);
        });
      }
    }
  }

  function resetLinearRouteDraft() {
    const lr = state.linearRoute;
    if (!lr || !lr.recording) return;
    lr.recording = false;
    lr.draftPoints = [];
    lr.refBearingDeg = null;
    lr.prevLegPt = null;
    renderLinearRouteUI();
    syncRecordingWakeAndMedia();
  }

  function startLinearRouteRecording() {
    if (state.running) setGameRunning(false, false);
    if (typeof resetCustomZoneDraft === 'function') resetCustomZoneDraft();
    if (typeof closeOutdoorImport === 'function') closeOutdoorImport(false);
    const lr = state.linearRoute;
    const startPt = getCurrentEarthLatLon();
    lr.recording = true;
    lr.draftPoints = [{ lat: startPt.lat, lon: startPt.lon, acc: startPt.acc, auto: false, hasRealGps: !!state.gpsLatestLatLon }];
    lr.refBearingDeg = null;
    lr.prevLegPt = { lat: startPt.lat, lon: startPt.lon };
    renderLinearRouteUI();
    syncRecordingWakeAndMedia();
    speakSystem(t().msgLinearStart(lr.turnAngleDeg), true);
    if (btnLinearMarkPt) focusSafely(btnLinearMarkPt);
  }

  function cancelLinearRouteRecording() {
    const hadFocus = isFocusInside(linearRouteRecordRow) || isFocusInside(linearRouteNameRow);
    const lr = state.linearRoute;
    lr.recording = false;
    lr.draftPoints = [];
    lr.refBearingDeg = null;
    lr.prevLegPt = null;
    renderLinearRouteUI();
    syncRecordingWakeAndMedia();
    speakSystem(t().msgLinearCancelled, true);
    if (hadFocus && btnLinearStart) focusSafely(btnLinearStart);
  }

  function markLinearRoutePoint(isManual = true) {
    const lr = state.linearRoute;
    if (!lr.recording) return false;
    const L = t();
    const cur = getCurrentEarthLatLon();
    if (lr.draftPoints.length > 0) {
      const last = lr.draftPoints[lr.draftPoints.length - 1];
      const delta = gpsToMeters(cur.lat, cur.lon, last);
      if (Math.hypot(delta.x, delta.y) < 2.5) {
        if (isManual) speakSystem(L.msgLinearTooClose, true);
        return false;
      }
    }
    lr.draftPoints.push({ lat: cur.lat, lon: cur.lon, acc: cur.acc, auto: !isManual });
    lr.refBearingDeg = null;
    lr.prevLegPt = { lat: cur.lat, lon: cur.lon };
    haptic(25);
    const lenM = Math.round(computeLatLonPathMeters(lr.draftPoints));
    if (isManual) speakSystem(L.msgLinearManualPt(lr.draftPoints.length, lenM), true);
    renderLinearRouteUI();
    if (state.showRadar || state.radarPeekActive) drawRadar();
    return true;
  }

  function undoLinearRoutePoint() {
    const lr = state.linearRoute;
    if (!lr.recording || lr.draftPoints.length <= 1) return false;
    lr.draftPoints.pop();
    const last = lr.draftPoints[lr.draftPoints.length - 1];
    lr.refBearingDeg = null;
    lr.prevLegPt = { lat: last.lat, lon: last.lon };
    speakSystem(t().msgLinearUndone(lr.draftPoints.length), true);
    renderLinearRouteUI();
    if (state.showRadar || state.radarPeekActive) drawRadar();
    return true;
  }

  // Streaming GPS turn detector (delegated to engine/gps-navigator.js)
  function feedLinearRouteGpsPoint(lat, lon, acc = 5) {
    const lr = state.linearRoute;
    const res = GpsNav.stepLinearRouteRecorder(lr, lat, lon, acc);
    if (res.kind === 'turn') {
      playLinearAutoTurnPing();
      haptic(25);
      speakSystem(t().msgLinearAutoTurn(res.pointCount, Math.round(res.turnDelta)), false);
    }
    if (res.kind !== 'none' && res.kind !== 'low_accuracy' && res.kind !== 'pending_turn') {
      renderLinearRouteUI();
    }
    if (res.added && (state.showRadar || state.radarPeekActive)) drawRadar();
    return res.added;
  }

  function finishLinearRouteRecording() {
    const lr = state.linearRoute;
    const L = t();
    if (!lr.recording) return false;
    const rawPts = lr.draftPoints.map((p) => ({ lat: p.lat, lon: p.lon, auto: p.auto !== false }));
    const endPt = getCurrentEarthLatLon();
    if (rawPts.length > 0) {
      const last = rawPts[rawPts.length - 1];
      const dEnd = gpsToMeters(endPt.lat, endPt.lon, last);
      if (Math.hypot(dEnd.x, dEnd.y) >= 3.0) {
        rawPts.push({ lat: endPt.lat, lon: endPt.lon, auto: false });
      }
    }
    const pts = simplifyLinearRoutePoints(rawPts, 1.5);
    const totalM = computeLatLonPathMeters(pts);
    if (pts.length < 2 || totalM < 10) {
      speakSystem(L.msgLinearTooShort, true);
      return false;
    }

    const hadFocus = isFocusInside(linearRouteRecordRow) || isFocusInside(linearRouteNameRow);
    const existingCount = loadSavedLinearRoutes().length;
    const rawName = linearRouteNameInput ? linearRouteNameInput.value.trim() : '';
    const name = rawName || L.linearRouteDefaultName(existingCount + 1);
    const route = {
      id: `lr-${nowEpoch()}`,
      name,
      points: pts,
      turnAngleDeg: lr.turnAngleDeg,
      lengthM: Math.round(totalM),
      createdAt: nowEpoch()
    };

    saveLinearRouteRecord(route);
    lr.recording = false;
    lr.draftPoints = [];
    lr.refBearingDeg = null;
    lr.prevLegPt = null;
    lr.activeRouteId = route.id;
    lr.activeRoute = route;
    lr.lastEndpointReached = null;
    lr.leftStartEnough = false;
    lr.lastEndAnnouncedAt = 0;
    lr.announcedTurnKeys = {};
    lr.lastTurnCueAt = 0;
    if (linearRouteNameInput) linearRouteNameInput.value = '';
    syncRecordingWakeAndMedia();

    state.outdoorAreaMode = 'linear';
    reprojectActiveLinearRoute({ anchorHome: true });
    syncOutdoorModeUI();
    savePrefs();
    if (state.mode !== 'indoor' && state.tutorialStep === 0) {
      spawnParkTargets(false, { keepParkCenter: isHomePortalActive() });
    }
    lastLinearRoutesSig = '';
    renderLinearRouteUI();
    renderUI(undefined, true);
    speakSystem(L.msgLinearSaved(route.name, route.points.length, route.lengthM), true);
    if (hadFocus && btnLinearStart) focusSafely(btnLinearStart);
    return true;
  }

  function loadLinearRouteById(id, opts = {}) {
    const routes = loadSavedLinearRoutes();
    const found = routes.find((r) => r.id === id);
    if (!found) return false;
    const lr = state.linearRoute;
    lr.recording = false;
    lr.draftPoints = [];
    lr.refBearingDeg = null;
    lr.prevLegPt = null;
    lr.activeRouteId = found.id;
    lr.activeRoute = found;
    lr.lastEndpointReached = null;
    lr.leftStartEnough = false;
    lr.lastEndAnnouncedAt = 0;
    lr.announcedTurnKeys = {};
    lr.lastTurnCueAt = 0;
    syncRecordingWakeAndMedia();
    if (!opts.silent) {
      state.outdoorAreaMode = 'linear';
    }
    reprojectActiveLinearRoute({ anchorHome: !opts.silent || state.outdoorAreaMode === 'linear' });
    if (!opts.silent) {
      syncOutdoorModeUI();
      savePrefs();
      if (state.mode !== 'indoor' && state.tutorialStep === 0) {
        spawnParkTargets(false, { keepParkCenter: isHomePortalActive() });
      }
      speakSystem(t().msgLinearLoaded(found.name, found.lengthM), true);
    }
    lastLinearRoutesSig = '';
    renderLinearRouteUI();
    renderUI(undefined, true);
    return true;
  }

  function clearActiveLinearRoute() {
    const hadFocus = isFocusInside(linearClearActiveWrap);
    const lr = state.linearRoute;
    lr.activeRouteId = null;
    lr.activeRoute = null;
    lr.localLine = [];
    lr.turnVertices = [];
    lr.announcedTurnKeys = {};
    lr.lastEndpointReached = null;
    lr.leftStartEnough = false;
    savePrefs();
    lastLinearRoutesSig = '';
    renderLinearRouteUI();
    updateGpsStatusUI();
    if (state.mode !== 'indoor' && state.outdoorAreaMode === 'linear' && state.tutorialStep === 0) {
      spawnParkTargets(false);
    }
    renderUI(undefined, true);
    speakSystem(t().msgLinearUseOsm, true);
    if (hadFocus && btnLinearStart) focusSafely(btnLinearStart);
  }

  function deleteLinearRouteById(id) {
    const hadFocus = isFocusInside(linearRouteList);
    const routes = loadSavedLinearRoutes().filter((r) => r.id !== id);
    try { localStorage.setItem(LINEAR_ROUTES_KEY, JSON.stringify(routes)); } catch (_) {}
    if (state.linearRoute.activeRouteId === id) {
      state.linearRoute.activeRouteId = null;
      state.linearRoute.activeRoute = null;
      state.linearRoute.localLine = [];
      state.linearRoute.turnVertices = [];
      state.linearRoute.announcedTurnKeys = {};
      state.linearRoute.lastEndpointReached = null;
      state.linearRoute.leftStartEnough = false;
      savePrefs();
    }
    lastLinearRoutesSig = '';
    renderLinearRouteUI();
    updateGpsStatusUI();
    renderUI(undefined, true);
    speakSystem(t().msgLinearDeleted, true);
    if (hadFocus && btnLinearStart) focusSafely(btnLinearStart);
  }

  // =========================================================================
  // Compact Offline-Safe Share Link & Import (codec loaded from engine/spatial-geometry.js)
  // =========================================================================
  function buildShareLink(code) {
    try {
      if (typeof location !== 'undefined' && location.protocol && location.protocol.startsWith('http')) {
        const base = `${location.origin}${location.pathname}`;
        return `${base}?share=${code}`;
      }
    } catch (_) {}
    return `https://kelipeli.github.io/hljodleit/?share=${code}`;
  }

  function deliverShareLink(name, code) {
    const url = buildShareLink(code);
    state.lastShareUrl = url;
    const L = t();
    let copied = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        navigator.clipboard.writeText(url).catch(() => {});
        copied = true;
      } catch (_) {}
    }
    if (typeof navigator.share === 'function') {
      try {
        navigator.share({ title: name, url }).catch(() => {});
      } catch (_) {}
    }
    speakSystem(copied ? L.msgShareCopied(name) : L.msgShareReady(name), true);
    return url;
  }

  function shareCustomZoneById(id) {
    const found = loadSavedCustomZones().find((z) => z.id === id);
    if (!found) return null;
    const code = encodeOutdoorSharePayload({
      v: 1,
      t: 'z',
      n: String(found.name || '').slice(0, 32),
      hm: found.homeMode === 'here' ? 'h' : 'c',
      c: found.corners.map((p) => [roundCoord6(p.lat), roundCoord6(p.lon)]),
      h: [roundCoord6(found.home.lat), roundCoord6(found.home.lon)]
    });
    return deliverShareLink(found.name, code);
  }

  function shareLinearRouteById(id) {
    const found = loadSavedLinearRoutes().find((r) => r.id === id);
    if (!found) return null;
    const code = encodeOutdoorSharePayload({
      v: 1,
      t: 'r',
      n: String(found.name || '').slice(0, 32),
      a: [25, 45, 90].includes(found.turnAngleDeg) ? found.turnAngleDeg : 25,
      p: found.points.map((pt) => [roundCoord6(pt.lat), roundCoord6(pt.lon)])
    });
    return deliverShareLink(found.name, code);
  }

  let outdoorImportReturnEl = null;
  function openOutdoorImport(returnEl = null) {
    outdoorImportReturnEl = returnEl;
    if (outdoorImportRow) outdoorImportRow.classList.remove('hidden');
    if (outdoorImportInput) {
      outdoorImportInput.value = '';
      focusSafely(outdoorImportInput);
    }
  }

  function closeOutdoorImport(restoreFocus = true) {
    const hadFocus = isFocusInside(outdoorImportRow);
    if (outdoorImportRow) outdoorImportRow.classList.add('hidden');
    if (outdoorImportInput) outdoorImportInput.value = '';
    if (restoreFocus && hadFocus) {
      const fallback = state.outdoorAreaMode === 'linear' ? btnLinearStart : btnZoneStart;
      if (outdoorImportReturnEl) focusSafely(outdoorImportReturnEl);
      else if (fallback) focusSafely(fallback);
    }
    outdoorImportReturnEl = null;
  }

  function importOutdoorShareString(raw, opts = {}) {
    const L = t();
    const data = decodeOutdoorSharePayload(raw);
    if (!data || data.v !== 1 || (data.t !== 'z' && data.t !== 'r')) {
      if (!opts.silent) speakSystem(L.msgImportInvalid, true);
      return false;
    }
    const safeName = String(data.n || '').trim().slice(0, 32);

    if (data.t === 'z') {
      if (!Array.isArray(data.c) || data.c.length < 3 || data.c.length > 8) {
        if (!opts.silent) speakSystem(L.msgImportInvalid, true);
        return false;
      }
      const corners = [];
      for (const pair of data.c) {
        if (!Array.isArray(pair) || pair.length < 2) { if (!opts.silent) speakSystem(L.msgImportInvalid, true); return false; }
        const lat = Number(pair[0]), lon = Number(pair[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
          if (!opts.silent) speakSystem(L.msgImportInvalid, true);
          return false;
        }
        corners.push({ lat, lon });
      }
      const localDraft = corners.map((c) => gpsToMeters(c.lat, c.lon, corners[0]));
      if (isPolygonSelfIntersecting(localDraft)) {
        if (!opts.silent) speakSystem(L.msgImportInvalid, true);
        return false;
      }
      const metrics = computePolygonMetrics(localDraft);
      if (!metrics || metrics.areaM2 < 25) {
        if (!opts.silent) speakSystem(L.msgImportInvalid, true);
        return false;
      }
      const impCtr = metrics.safeCenter || metrics.centroid;
      let home = metersOffsetToLatLon(impCtr.x, impCtr.y, corners[0]);
      if (Array.isArray(data.h) && data.h.length >= 2 && Number.isFinite(Number(data.h[0])) && Number.isFinite(Number(data.h[1]))) {
        home = { lat: Number(data.h[0]), lon: Number(data.h[1]) };
      }
      const zoneIdHash = encodeOutdoorSharePayload(data.c).slice(0, 12);
      const zone = {
        id: `cz-imp-${zoneIdHash}`,
        name: safeName || L.customZoneDefaultName(loadSavedCustomZones().length + 1),
        corners,
        home,
        homeMode: data.hm === 'h' ? 'here' : 'center',
        widthM: metrics.widthM,
        heightM: metrics.heightM,
        areaM2: metrics.areaM2,
        createdAt: nowEpoch()
      };
      saveCustomZoneRecord(zone);
      lastCustomZonesSig = '';
      loadCustomZoneById(zone.id, { silent: true });
      state.outdoorAreaMode = 'custom';
      syncOutdoorModeUI();
      savePrefs();
      if (state.mode !== 'indoor' && state.tutorialStep === 0) {
        spawnParkTargets(false, { keepParkCenter: true });
      }
      closeOutdoorImport(false);
      renderCustomZoneUI();
      renderUI(undefined, true);
      const okMsg = L.msgImportZoneOk(zone.name, zone.widthM, zone.heightM);
      if (opts.showBanner) showShareImportBanner(okMsg);
      if (!opts.silent) speakSystem(okMsg, true);
      if (!opts.silent && !opts.showBanner && btnZoneStart) focusSafely(btnZoneStart);
      return true;
    }

    // Linear Route import ('r')
    if (!Array.isArray(data.p) || data.p.length < 2 || data.p.length > 200) {
      if (!opts.silent) speakSystem(L.msgImportInvalid, true);
      return false;
    }
    const points = [];
    for (const pair of data.p) {
      if (!Array.isArray(pair) || pair.length < 2) { if (!opts.silent) speakSystem(L.msgImportInvalid, true); return false; }
      const lat = Number(pair[0]), lon = Number(pair[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        if (!opts.silent) speakSystem(L.msgImportInvalid, true);
        return false;
      }
      points.push({ lat, lon });
    }
    const lenM = computeLatLonPathMeters(points);
    if (lenM < 10) {
      if (!opts.silent) speakSystem(L.msgImportInvalid, true);
      return false;
    }
    const routeIdHash = encodeOutdoorSharePayload(data.p).slice(0, 12);
    const route = {
      id: `lr-imp-${routeIdHash}`,
      name: safeName || L.linearRouteDefaultName(loadSavedLinearRoutes().length + 1),
      points,
      turnAngleDeg: [25, 45, 90].includes(Number(data.a)) ? Number(data.a) : 25,
      lengthM: Math.round(lenM),
      createdAt: nowEpoch()
    };
    saveLinearRouteRecord(route);
    lastLinearRoutesSig = '';
    loadLinearRouteById(route.id, { silent: true });
    state.outdoorAreaMode = 'linear';
    syncOutdoorModeUI();
    savePrefs();
    if (state.mode !== 'indoor' && state.tutorialStep === 0) {
      spawnParkTargets(false, { keepParkCenter: isHomePortalActive() });
    }
    closeOutdoorImport(false);
    renderLinearRouteUI();
    renderUI(undefined, true);
    const okMsg = L.msgImportRouteOk(route.name, route.lengthM);
    if (opts.showBanner) showShareImportBanner(okMsg);
    if (!opts.silent) speakSystem(okMsg, true);
    if (!opts.silent && !opts.showBanner && btnLinearStart) focusSafely(btnLinearStart);
    return true;
  }

  function showShareImportBanner(msg) {
    if (!shareImportBanner || !shareImportBannerText) return;
    setTextIfChanged(shareImportBannerText, msg);
    shareImportBanner.classList.remove('hidden');
  }

  function hideShareImportBanner(restoreFocus = false) {
    const hadFocus = isFocusInside(shareImportBanner);
    if (shareImportBanner) shareImportBanner.classList.add('hidden');
    if (restoreFocus && hadFocus && btnStart) focusSafely(btnStart);
  }

  function tryImportShareFromUrl() {
    try {
      const search = (typeof location !== 'undefined' && (location.search || location.hash)) || '';
      if (!/[?#&]share=/.test(search)) return false;
      const ok = importOutdoorShareString(search, { silent: false, showBanner: true });
      if (ok && typeof history !== 'undefined' && typeof history.replaceState === 'function') {
        try { history.replaceState(null, '', location.pathname); } catch (_) {}
      }
      return ok;
    } catch (_) {
      return false;
    }
  }

  function clearTargets() {
    if (state.levelVoiceTimerId) {
      clearSchedTimeout(state.levelVoiceTimerId);
      state.levelVoiceTimerId = null;
    }
    state.targets.forEach((tg) => { if (tg.panner) tg.panner.disconnect(); });
    state.targets = [];
    state.pendingRespawns = [];
    closeRiddle();
    if (typeof closeMovementChallenge === 'function') closeMovementChallenge();
  }

  function createTarget(arch, x, y, rules, opts = {}) {
    const dx = x - state.player.x;
    const dy = y - state.player.y;
    const dist = Math.hypot(dx, dy);
    const relDeg = relativeAngleDeg(dx, dy, state.player.heading);
    const startSide = relDeg < -15 ? 'left' : relDeg > 15 ? 'right' : 'center';
    const timeLimitSec = computeTargetTimeLimit(rules || getActiveLevelRules(), dist);
    return {
      uid: opts.uid || `${arch.id}-${nowEpoch()}-${Math.floor(rand() * 10000)}`,
      arch,
      x,
      y,
      startDist: Math.round(dist * 10) / 10,
      startSide,
      moveAngle: opts.moveAngle ?? (rand() * Math.PI * 2),
      found: false,
      riddleIndex: 0,
      wrongTries: 0,
      elapsedSec: 0,
      timeLimitSec,
      graceSec: (rules && rules.graceSec) || 0,
      noTimeout: !!opts.noTimeout,
      warnedHalf: false,
      warnedUrgent: false,
      lastPlayedAt: opts.lastPlayedAt ?? (nowPerf() - rand() * arch.intervalMs),
      lastRippleAt: 0,
      lastDuckGain: 1.0,
      announcedFar: !!opts.announcedFar,
      announcedClose: !!opts.announcedClose,
      announcedNear: !!opts.announcedNear,
      panner: audioCtx ? new HeadShadowPanner(audioCtx, sfxBus, reverbBus) : null
    };
  }

  // =========================================================================
  // 5c. Pure Geometry, Safe Spots & OpenStreetMap (Overpass) Safety Engine
  // =========================================================================
  // OSM_PRESETS loaded from game/content.js

  function applyOsmDataToState(parsed, origin) {
    state.osm.parks = parsed.parks || [];
    state.osm.paths = parsed.paths || [];
    state.osm.hazards = parsed.hazards || [];
    state.osm.streetLines = parsed.streetLines || [];
    state.osm.majorStreetLines = parsed.majorStreetLines || [];
    state.osm.barrierLines = parsed.barrierLines || [];
    state.osm.stairPaths = parsed.stairPaths || [];
    state.osm.counts = parsed.counts || { parks: 0, paths: 0, hazards: 0, stairs: 0 };
    state.osm.origin = origin || null;
    const total = state.osm.counts.parks + state.osm.counts.paths + state.osm.counts.hazards +
      state.osm.streetLines.length + state.osm.barrierLines.length;
    state.osm.active = total > 0;
    if (state.osm.active) {
      state.osm.statusKey = 'osmStatusReady';
      state.osm.statusArgs = [
        state.osm.counts.parks,
        state.osm.counts.paths,
        state.osm.counts.hazards,
        state.osm.counts.stairs
      ];
    } else {
      state.osm.statusKey = 'osmStatusNone';
      state.osm.statusArgs = [];
    }
  }

  function isPointSafe(x, y, forSpawn = true) {
    const useOsm = state.mode !== 'indoor' && state.osm && state.osm.active && state.osm.mode !== 'off';
    const refPt = state.mode === 'gps' ? state.player : (state.parkCenter || state.player);
    return evaluateOsmPointSafety(x, y, {
      osm: state.osm,
      useOsm,
      forSpawn,
      refPt,
      safeSpots: state.safeSpots
    });
  }

  function updateGpsStatusUI() {
    if (!gpsStatusText) return;
    const L = t();
    let zone;
    if (state.outdoorAreaMode === 'linear') {
      zone = hasActiveLinearRoute()
        ? L.gpsZoneLinearSaved(state.linearRoute.activeRoute.name, state.linearRoute.activeRoute.lengthM)
        : L.gpsZoneLinear((state.osm.counts && state.osm.counts.paths) || 0);
    } else if (state.outdoorAreaMode === 'custom' && hasActiveCustomZone()) {
      const z = state.customZone.activeZone;
      const m = state.customZone.metrics || z;
      zone = L.gpsZoneCustom(z.name, m.widthM, m.heightM);
    } else if (state.outdoorAreaMode === 'area' && state.osm && state.osm.active) {
      zone = L.gpsZoneArea((state.osm.counts && state.osm.counts.parks) || 0, (state.osm.counts && state.osm.counts.paths) || 0);
    } else {
      zone = L.gpsZoneRadius(state.playRadiusM);
    }
    const nextText = (typeof state.gpsAccuracy === 'number' && Number.isFinite(state.gpsAccuracy))
      ? L.gpsStatusLocked(state.gpsAccuracy, zone)
      : `${L.gpsStatusWaiting} • ${zone}`;
    setTextIfChanged(gpsStatusText, nextText);
  }

  function syncOutdoorModeUI() {
    const L = t();
    setValIfChanged(outdoorAreaModeSelect, state.outdoorAreaMode);
    if (outdoorRadiusWrap) {
      outdoorRadiusWrap.classList.toggle('hidden', state.outdoorAreaMode !== 'radius');
    }
    if (outdoorCustomZoneWrap) {
      outdoorCustomZoneWrap.classList.toggle('hidden', state.outdoorAreaMode !== 'custom');
    }
    if (outdoorLinearRouteWrap) {
      outdoorLinearRouteWrap.classList.toggle('hidden', state.outdoorAreaMode !== 'linear');
    }
    if (state.outdoorAreaMode === 'custom') renderCustomZoneUI();
    if (state.outdoorAreaMode === 'linear') renderLinearRouteUI();
    setValIfChanged(spawnMinInput, state.outdoorSpawnMinM);
    setValIfChanged(spawnMaxInput, state.outdoorSpawnMaxM);
    const infoEl = $('lblSpawnDistInfo');
    if (infoEl) {
      const { minM, maxM, exact } = getOutdoorSpawnRange();
      setTextIfChanged(infoEl, exact ? L.spawnDistSummaryExact(minM) : L.spawnDistSummaryRange(minM, maxM));
    }
    updateGpsStatusUI();
  }

  function updateOsmStatusUI() {
    if (!osmStatusText) return;
    const L = t();
    if (state.osm.mode === 'off') {
      setTextIfChanged(osmStatusText, L.osmFallbackNotice);
      updateGpsStatusUI();
      return;
    }
    const entry = L[state.osm.statusKey || 'osmStatusIdle'];
    setTextIfChanged(osmStatusText, typeof entry === 'function' ? entry(...(state.osm.statusArgs || [])) : (entry || L.osmStatusIdle));
    updateGpsStatusUI();
  }

  async function fetchOsmMapForOrigin(forceOrigin = null, opts = {}) {
    const queryOrigin = forceOrigin || OSM_PRESETS[state.osm.preset] || state.gpsOrigin || OSM_PRESETS.klambratun;
    const frameOrigin = (opts.useGpsFrame && state.gpsOrigin) ? state.gpsOrigin : queryOrigin;
    const cacheKey = `${queryOrigin.lat.toFixed(3)},${queryOrigin.lon.toFixed(3)}`;
    const spawnMax = getOutdoorSpawnRange().maxM;
    const baseQ = state.outdoorAreaMode === 'radius' ? state.playRadiusM : Math.max(state.playRadiusM, spawnMax * 2.2, 120);
    const queryRadius = Math.max(85, Math.min(280, Math.round(baseQ + 40)));

    if (!opts.quiet) {
      state.osm.statusKey = 'osmLoading';
      state.osm.statusArgs = [];
      updateOsmStatusUI();
    }
    state.osm.lastAutoFetchAt = nowPerf();

    try {
      let data;
      if (DEV_SIM_ENABLED && devSim.networkMode !== 'online') {
        throw new Error(`Simulated network ${devSim.networkMode}`);
      }
      if (DEV_SIM_ENABLED && devSim.mockOsmPayload) {
        data = devSim.mockOsmPayload;
      } else {
        data = await GpsNav.fetchOsmMapData(queryOrigin, queryRadius);
      }
      const parsed = parseOverpassToLocalMap(data, frameOrigin);
      GpsNav.writeOsmCache(localStorage, cacheKey, parsed, { storageKey: OSM_CACHE_KEY, maxEntries: 4, nowMs: nowEpoch() });
      applyOsmDataToState(parsed, frameOrigin);
      state.osm.fetchedCenter = { x: state.player.x, y: state.player.y };
      state.osm.fetchedRadiusM = queryRadius;
      updateOsmStatusUI();
      if (!opts.quiet) addLog(osmStatusText ? osmStatusText.textContent : 'OSM ready');
      const playerMovedM = Math.hypot((state.player.x || 0) - (state.parkCenter.x || 0), (state.player.y || 0) - (state.parkCenter.y || 0));
      const usingRecordedArea = (state.outdoorAreaMode === 'linear' && hasActiveLinearRoute()) || (state.outdoorAreaMode === 'custom' && hasActiveCustomZone());
      if (!opts.quiet && state.tutorialStep === 0 && state.running && state.targets.length > 0 && state.mode !== 'indoor' && (opts.forceRespawn || (playerMovedM <= 2.5 && !usingRecordedArea))) {
        spawnParkTargets(false);
      }
      renderUI();
      return parsed;
    } catch (err) {
      const cached = GpsNav.readOsmCache(localStorage, cacheKey, OSM_CACHE_KEY);
      if (cached) {
        applyOsmDataToState(cached, frameOrigin);
        updateOsmStatusUI();
        renderUI();
        return cached;
      }
      if (!opts.quiet) {
        state.osm.active = false;
        state.osm.statusKey = 'osmStatusOffline';
        state.osm.statusArgs = [];
        updateOsmStatusUI();
        renderUI();
      }
      return null;
    }
  }

  let lastSafeSpotsSig = '';
  function renderSafeSpots() {
    if (!safeSpotList) return;
    const L = t();
    const sig = `${state.lang}|${JSON.stringify(state.safeSpots.map((s) => [s.id, s.name, s.radius]))}`;
    if (sig === lastSafeSpotsSig) return;
    lastSafeSpotsSig = sig;
    safeSpotList.innerHTML = '';
    if (!state.safeSpots.length) {
      const empty = document.createElement('div');
      empty.className = 'osm-status';
      empty.textContent = L.safeSpotEmpty;
      safeSpotList.appendChild(empty);
      return;
    }
    state.safeSpots.forEach((sp, idx) => {
      const item = document.createElement('div');
      item.className = 'safe-spot-item';
      const info = document.createElement('span');
      setLabelWithIcon(info, `${sp.name} (${sp.radius.toFixed(1)} m) 🛡️`);
      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'small warn';
      btnDel.textContent = L.safeSpotRemoveBtn;
      btnDel.setAttribute('aria-label', `${L.safeSpotRemoveBtn}: ${sp.name}`);
      btnDel.addEventListener('click', () => {
        state.safeSpots.splice(idx, 1);
        renderSafeSpots();
        savePrefs();
        renderUI();
      });
      item.appendChild(info);
      item.appendChild(btnDel);
      safeSpotList.appendChild(item);
    });
  }

  function addSafeSpot(x, y, radiusM, customName) {
    const L = t();
    const r = Math.min(25, Math.max(0.5, Number(radiusM) || 2.5));
    const rawName = (customName !== undefined ? customName : (safeSpotNameInput && safeSpotNameInput.value)) || '';
    const name = String(rawName).trim() || L.safeSpotDefaultName(state.safeSpots.length + 1);
    const spot = {
      id: `spot-${nowEpoch()}-${state.safeSpots.length}`,
      name,
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
      radius: Math.round(r * 10) / 10
    };
    state.safeSpots.push(spot);
    if (safeSpotNameInput) safeSpotNameInput.value = '';
    renderSafeSpots();
    savePrefs();
    renderUI();
    addLog(L.msgSafeSpotAdded(name, r));
    return spot;
  }

  function toggleRadarEdit(forceVal) {
    state.radarEditMode = typeof forceVal === 'boolean' ? forceVal : !state.radarEditMode;
    if (radarCanvas) radarCanvas.classList.toggle('radar-edit-active', state.radarEditMode);
    if (btnToggleRadarEdit) {
      setLabelWithIcon(btnToggleRadarEdit, state.radarEditMode ? t().radarEditOnBtn : t().radarEditOffBtn);
    }
    if (state.radarEditMode) {
      if (!state.showRadar) {
        state.showRadar = true;
        state.displayMode = 'visual';
        applyDisplayVisibility();
        savePrefs();
      }
      if (state.activeTab !== 'play') {
        switchTab('play');
      }
      renderUI(undefined, true);
      speakSystem(t().msgRadarEditHint, true);
    }
  }

  // Radius-Aware Spatial Spread Protocol & World Placement (delegated to engine/audio-world.js)
  function buildWorldContext(extra = {}) {
    return Object.assign({
      rand,
      isPointSafe,
      isIndoor: state.mode === 'indoor',
      outdoorAreaMode: state.outdoorAreaMode || 'radius',
      captureRadiusM: captureRadius(),
      activeRadiusM: activePlayRadiusM(),
      playRadiusM: state.playRadiusM,
      spawnRange: getOutdoorSpawnRange(),
      homeCenter: state.parkCenter,
      playerPos: state.player,
      playerHeading: state.player.heading,
      safeSpots: state.safeSpots,
      indoorRoom: isIndoorRoomActive() ? state.indoorRoom : null,
      osm: state.osm,
      linearLine: hasActiveLinearRoute() ? state.linearRoute.localLine : null,
      customPoly: hasActiveCustomZone() ? state.customZone.localPoly : null,
      customMetrics: hasActiveCustomZone() ? state.customZone.metrics : null,
      maxActive: getActiveLevelRules().maxActive
    }, extra);
  }

  function getSpreadProtocol(radiusM, count = CREATURES.length) {
    return AudioWorld.computeSpreadProtocol({
      radiusM,
      count,
      captureRadiusM: captureRadius(),
      isIndoor: state.mode === 'indoor',
      outdoorAreaMode: state.outdoorAreaMode || 'radius',
      spawnRange: getOutdoorSpawnRange()
    });
  }

  function sampleOsmPathPoints(stepM = 4.0) {
    return sampleOsmPaths(state.osm, stepM);
  }

  function isInsideOsmArea(x, y) {
    return isInsideOsmAreaData(x, y, state.osm);
  }

  function pickOutdoorPosition(anchor, others = [], opts = {}) {
    return AudioWorld.pickOutdoorPosition(anchor, others, buildWorldContext(opts));
  }

  function clampToRing(pt, center, minR, maxR) {
    return Geo.clampToRing(pt, center, minR, maxR, rand);
  }

  function computeSpreadPositions(count, center, protocol) {
    return AudioWorld.computeSpreadPositions(count, center, protocol, buildWorldContext());
  }

  function pickScurryPosition(movingTarget, protocol) {
    const others = state.targets.filter((tg) => !tg.found && tg !== movingTarget);
    return AudioWorld.pickScurryPosition(others, protocol, buildWorldContext());
  }

  function spawnParkTargets(announce = true, opts = {}) {
    clearTargets();
    if (!opts.keepBanner) {
      state.levelBannerOpen = false;
      victoryCard.classList.add('hidden');
    }
    if (!opts.keepParkCenter && !(state.mode !== 'indoor' && state.outdoorAreaMode === 'custom' && hasActiveCustomZone())) {
      state.parkCenter = { x: state.player.x, y: state.player.y };
    }

    const rules = getActiveLevelRules();
    const ROUND_SIZE = Math.min(rules.maxActive, CREATURES.length);
    const col = loadCollection();
    const undiscovered = CREATURES.filter((c) => !(col.counts[c.id] > 0)).sort(() => rand() - 0.5);
    const discovered = CREATURES.filter((c) => (col.counts[c.id] || 0) > 0).sort(() => rand() - 0.5);
    const roundCreatures = [...undiscovered, ...discovered].slice(0, ROUND_SIZE);

    const protocol = getSpreadProtocol(activePlayRadiusM(), roundCreatures.length);
    const positions = computeSpreadPositions(roundCreatures.length, state.parkCenter, protocol);

    roundCreatures.forEach((arch, idx) => {
      state.targets.push(createTarget(arch, positions[idx].x, positions[idx].y, rules, {
        uid: `${arch.id}-${nowEpoch()}-${idx}`,
        // Make the first creature call almost immediately on start so the player never wonders if audio is working
        lastPlayedAt: idx === 0 ? (nowPerf() - arch.intervalMs + 250) : undefined
      }));
    });

    renderUI();
    resetRoundStats();
    if (announce && state.running) speakSystem(t().msgStartDyn(roundCreatures.length, isRiddlesActive()));
  }

  function scheduleRespawn(delaySec, reason, avoidArchId) {
    state.pendingRespawns.push({
      remainingSec: Math.max(0.5, delaySec || 2.0),
      reason,
      avoidArchId
    });
  }

  function spawnSingleCreature(avoidArchId, reason) {
    const rules = getActiveLevelRules();
    // Remove oldest caught target pill so list size stays bounded at maxActive
    const foundIdx = state.targets.findIndex((tg) => tg.found);
    if (foundIdx >= 0) {
      if (state.targets[foundIdx].panner) state.targets[foundIdx].panner.disconnect();
      state.targets.splice(foundIdx, 1);
    }

    const activeTargets = state.targets.filter((tg) => !tg.found);
    if (activeTargets.length >= rules.maxActive) return;

    const activeIds = new Set(activeTargets.map((tg) => tg.arch.id));
    const col = loadCollection();
    const candidates = CREATURES
      .filter((c) => !activeIds.has(c.id))
      .sort((a, b) => {
        const aAvoid = a.id === avoidArchId ? 1 : 0;
        const bAvoid = b.id === avoidArchId ? 1 : 0;
        if (aAvoid !== bAvoid) return aAvoid - bAvoid;
        const aNew = (col.counts[a.id] || 0) === 0 ? 0 : 1;
        const bNew = (col.counts[b.id] || 0) === 0 ? 0 : 1;
        if (aNew !== bNew) return aNew - bNew;
        return rand() - 0.5;
      });

    const arch = candidates[0] || CREATURES[Math.floor(rand() * CREATURES.length)];
    const activeR = activePlayRadiusM();
    const protocol = getSpreadProtocol(activeR, rules.maxActive);
    const pos = pickScurryPosition(null, protocol);
    const tg = createTarget(arch, pos.x, pos.y, rules);

    if (tg.panner && audioCtx) {
      const dx = tg.x - state.player.x;
      const dy = tg.y - state.player.y;
      const dist = Math.hypot(dx, dy);
      const relDeg = relativeAngleDeg(dx, dy, state.player.heading);
      const audioRangeM = state.mode === 'indoor' ? activeR : Math.max(15, getOutdoorSpawnRange().maxM);
      tg.panner.update(dist, relDeg, audioRangeM, chkHeadShadow.checked, state.mode === 'indoor');
      playRespawnChime(tg.panner.input);
    }

    state.targets.push(tg);
    addLog(t().logRespawn(arch.names[state.lang], reason));
    renderUI();
  }

  function refreshActiveTimersOnCatch(rules) {
    for (const tg of state.targets) {
      if (tg.found || tg.noTimeout) continue;
      const dx = tg.x - state.player.x;
      const dy = tg.y - state.player.y;
      const dist = Math.hypot(dx, dy);
      const relDeg = relativeAngleDeg(dx, dy, state.player.heading);
      tg.startDist = Math.round(dist * 10) / 10;
      tg.startSide = relDeg < -15 ? 'left' : relDeg > 15 ? 'right' : 'center';
      tg.elapsedSec = 0;
      tg.timeLimitSec = computeTargetTimeLimit(rules, dist);
      tg.graceSec = rules.graceSec || 0;
      tg.warnedHalf = false;
      tg.warnedUrgent = false;
    }
  }

  function handleCreatureEscape(tg, rules) {
    const name = tg.arch.names[state.lang];
    if (audioCtx && tg.panner) {
      playScurrySound(audioCtx, tg.panner.input);
      const oldPanner = tg.panner;
      setTimeout(() => { try { oldPanner.disconnect(); } catch (_) {} }, 750);
      tg.panner = null;
    }
    const idx = state.targets.indexOf(tg);
    if (idx >= 0) state.targets.splice(idx, 1);

    state.streak = 0;
    state.roundEscapes++;

    // Stagger remaining timers so two creatures never cascade-escape simultaneously
    const totalDeadline = (item) => item.timeLimitSec + (rules.latePolicy === 'grace_then_escape' ? (item.graceSec || 0) : 0);
    for (const other of state.targets) {
      if (other.found || other.noTimeout) continue;
      const rem = totalDeadline(other) - other.elapsedSec;
      if (rem < 5) {
        other.elapsedSec = Math.max(0, totalDeadline(other) - 5);
      }
    }

    scheduleRespawn(rules.respawnDelaySec, 'escape', tg.arch.id);
    state.hudFlashText = t().escapedToast(name);
    state.hudFlashType = 'warn';
    state.hudFlashUntil = nowPerf() + 4500;

    haptic([30, 30]);
    speakSystem(t().msgEscaped(name), false, ['escaped']);
    updateSummaryBox();
    renderUI();
  }

  function dropCustomTargetHere() {
    const arch = CREATURES[state.targets.length % CREATURES.length];
    state.levelBannerOpen = false;
    victoryCard.classList.add('hidden');
    state.targets.push(createTarget(arch, state.player.x, state.player.y, getActiveLevelRules(), {
      uid: `custom-${nowEpoch()}`,
      lastPlayedAt: nowPerf(),
      announcedFar: true,
      announcedClose: true,
      announcedNear: true,
      noTimeout: true
    }));
    speakSystem(t().msgDropped(arch.names[state.lang]));
    renderUI();
  }

  function getNearestUnfound() {
    let best = null;
    let bestDist = Infinity;
    for (const tg of state.targets) {
      if (tg.found) continue;
      const dx = tg.x - state.player.x;
      const dy = tg.y - state.player.y;
      const dist = Math.hypot(dx, dy);
      if (dist < bestDist) {
        bestDist = dist;
        best = { target: tg, dx, dy, dist };
      }
    }
    return best;
  }

  // =========================================================================
  // 6b. Playable 4-Step Interactive Tutorial (Works in Indoor Mode & Phone Mode!)
  // =========================================================================
  function tutorialTotalSteps() {
    return isHomePortalActive() ? 5 : 4;
  }

  function getTutorialStepText(step) {
    const L = t();
    const noRiddle = !isRiddlesActive();
    if (step === 5) {
      const atHomeAlready = state.mode === 'indoor' && state.carriedCreatures.length > 0 &&
        state.carriedCreatures.every((c) => (c.caughtDistFromHome || 0) <= portalRadiusM() * 0.85);
      return atHomeAlready ? (L.tutStep5PortalAtHome || L.tutStep5Portal) : L.tutStep5Portal;
    }
    if (state.mode === 'gps') {
      if (step === 1) return L.tutStep1Outdoor || L.tutStep1;
      if (step === 2) return L.tutStep2Outdoor || L.tutStep2;
      if (step === 3) return L.tutStep3Outdoor || L.tutStep3;
      if (step === 4) return noRiddle ? (L.tutStep4NoRiddle || L.tutStep4Outdoor) : (L.tutStep4Outdoor || L.tutStep4);
      return '';
    }
    const isIndoor = state.mode === 'indoor' && !state.indoorFallbackControls;
    if (step === 1) return isIndoor ? (L.tutStep1Indoor || L.tutStep1) : (L.tutStep1Phone || L.tutStep1);
    if (step === 2) return L.tutStep2;
    if (step === 3) return isIndoor ? (L.tutStep3Indoor || L.tutStep3) : (L.tutStep3Phone || L.tutStep3);
    if (step === 4) return noRiddle ? (L.tutStep4NoRiddle || L.tutStep4) : L.tutStep4;
    return '';
  }

  function getTutorialDoneText() {
    const L = t();
    if (state.mode === 'gps') return L.tutDoneOutdoor || L.tutDone;
    return state.mode === 'indoor' ? (L.tutDoneIndoor || L.tutDone) : (L.tutDonePhone || L.tutDone);
  }

  function setTutorialStep(step, opts = {}) {
    state.tutorialStep = step;
    if (step === 0) {
      tutorialCard.classList.add('hidden');
      return;
    }
    const L = t();
    tutorialCard.classList.remove('hidden');
    tutorialStepBadge.textContent = L.tutStepBadge(step, tutorialTotalSteps());
    tutorialTitle.textContent = L.tutorialTitle;
    const msg = getTutorialStepText(step);
    tutorialText.textContent = msg;
    if (opts && opts.focusTitle) {
      // Focus before speaking so iOS VoiceOver reads heading + aria-describedby text without cancelling srLive
      focusSafely(tutorialTitle);
    }
    speakSystem(msg, true);
  }

  function repeatTutorialInstruction() {
    if (state.tutorialStep <= 0) return;
    const msg = getTutorialStepText(state.tutorialStep);
    if (msg) speakSystem(msg, true);
  }

  let tutorialStartedFromPausedSession = false;
  function startTutorial() {
    if (state.hasStartedOnce && state.tutorialStep === 0 && typeof window.confirm === 'function' && !window.confirm(HELP_CONTENT[state.lang].tutorialWarning)) return;
    tutorialStartedFromPausedSession = state.hasStartedOnce && !state.running;
    initAudio();
    const needsIosPrompt = (
      (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') ||
      (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function')
    );
    // Kick off iOS Safari Motion & Orientation permission FIRST inside the direct click gesture before any DOM churn
    let permPromise = null;
    if (state.mode === 'gps' || state.mode === 'indoor') {
      permPromise = requestMotionPermissions();
    }
    ensureAudioRunning();
    setQuickDrawerOpen(false);
    dismissWelcomeCard(false);
    switchTab('play');
    if (state.tutorialTimerId) {
      clearSchedTimeout(state.tutorialTimerId);
      state.tutorialTimerId = null;
    }
    state.tutorialPendingAction = null;
    state.activeRiddle = null;
    riddleCard.classList.add('hidden');
    if (indoorBoundaryBanner) indoorBoundaryBanner.classList.add('hidden');
    if (typeof closeMovementChallenge === 'function') closeMovementChallenge();
    if (typeof releasePortalQueue === 'function') releasePortalQueue(false);
    if (typeof resetCustomZoneDraft === 'function') resetCustomZoneDraft();
    if (typeof resetLinearRouteDraft === 'function') resetLinearRouteDraft();
    // Separate tutorials for Indoor, Outdoor GPS, and Phone Mode!
    if (state.mode === 'gps') {
      attachIndoorOrientationListeners();
      if (permPromise) {
        permPromise.then(async () => {
          attachIndoorOrientationListeners();
          await ensureAudioRunning();
          if (needsIosPrompt && state.tutorialStep === 1 && state.running) {
            state.player.heading = 0;
            state.indoorOriginDeg = state.lastRawCompassDeg !== null ? state.lastRawCompassDeg : null;
            setTutorialStep(1, { focusTitle: true });
            tick();
          }
        });
      }
    } else if (state.mode === 'indoor') {
      attachIndoorOrientationListeners();
      if (permPromise) {
        permPromise.then(async (perm) => {
          attachIndoorOrientationListeners();
          await ensureAudioRunning();
          const motionDenied = perm && (perm.orientation === 'denied' || perm.motion === 'denied');
          if (motionDenied && !state.indoorFallbackControls) {
            state.indoorFallbackControls = true;
            applyDisplayVisibility();
            if (state.tutorialStep > 0) {
              const updatedMsg = getTutorialStepText(state.tutorialStep);
              tutorialText.textContent = updatedMsg;
              speakSystem(updatedMsg, true);
            }
            return;
          }
          // After an iPhone permission dialog closes, re-zero PDR & heading so dialog movement never skews Step 1,
          // and re-announce Step 1 cleanly now that AudioContext and VoiceOver focus are back on the page.
          if (needsIosPrompt && state.tutorialStep === 1 && state.running) {
            if (state.mode === 'indoor') state.indoorBoundaryGraceUntil = nowPerf() + 4000;
            if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.reset();
            state.player.x = 0;
            state.player.y = 0;
            state.player.heading = 0;
            state.indoorOriginDeg = state.lastRawCompassDeg !== null ? state.lastRawCompassDeg : null;
            setTutorialStep(1, { focusTitle: true });
            tick();
          }
        });
      }
    }
    if (state.mode === 'indoor') {
      state.indoorBoundaryGraceUntil = nowPerf() + 4000;
    }
    if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.reset();

    state.running = true;
    state.hasStartedOnce = true;
    state.callHomeActive = false;
    state.levelBannerOpen = false;
    requestWakeLock();
    startMediaAnchor();
    victoryCard.classList.add('hidden');
    btnStart.classList.remove('primary');
    btnStart.classList.add('warn');
    btnAnnounce.disabled = false;
    if (!tickTimer) tickTimer = setInterval(tick, 65);

    clearTargets();
    state.player.x = 0;
    state.player.y = 0;
    state.player.heading = 0;
    if (state.mode === 'gps') {
      state.gpsOrigin = null;
      state.gpsOriginAccuracy = Infinity;
    }
    state.indoorOriginDeg = state.lastRawCompassDeg !== null ? state.lastRawCompassDeg : null;
    state.parkCenter = { x: 0, y: 0 };
    state.lastTickAt = nowPerf();

    // 3.0m East in Indoor Mode (3-4 steps), 10.0m East in Outdoor GPS Mode, 5.5m in Phone Mode
    const tutDist = state.mode === 'indoor' ? 3.0 : (state.mode === 'gps' ? 10.0 : 5.5);
    state.tutorialStartDist = tutDist;
    const arch = CREATURES[0];
    state.targets.push(createTarget(arch, tutDist, 0, getActiveLevelRules(), {
      uid: `tutorial-cricket-${nowEpoch()}`,
      moveAngle: 0,
      lastPlayedAt: nowPerf() - 1600,
      announcedFar: true,
      announcedClose: true,
      announcedNear: false,
      noTimeout: true
    }));

    applyLanguage();
    setTutorialStep(1, { focusTitle: true });
    tick();
  }

  function endTutorial(completed, opts = {}) {
    const hadFocus = isFocusInside(tutorialCard);
    if (state.tutorialTimerId) {
      clearSchedTimeout(state.tutorialTimerId);
      state.tutorialTimerId = null;
    }
    state.tutorialPendingAction = null;
    state.tutorialStep = 0;
    tutorialCard.classList.add('hidden');
    state.carriedCreatures = [];
    state.portalAnnouncedNear = false;
    state.deferredPortalRespawn = null;
    if (portalBanner) portalBanner.classList.add('hidden');
    state.player.x = 0;
    state.player.y = 0;
    state.player.heading = 0;
    if (state.mode === 'gps') {
      state.gpsOrigin = null;
      state.gpsOriginAccuracy = Infinity;
    }
    if (state.mode === 'indoor') {
      state.indoorBoundaryGraceUntil = nowPerf() + 4000;
    }
    if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.reset();
    if (completed) {
      if (!(opts && opts.silentDone)) speakSystem(getTutorialDoneText(), true, null, true);
      spawnParkTargets(false);
    } else {
      spawnParkTargets(true);
    }
    if (tutorialStartedFromPausedSession && state.running) setGameRunning(false);
    tutorialStartedFromPausedSession = false;
    if (hadFocus) restorePlayFocus();
  }

  // =========================================================================
  // 7. Riddle Encounter + Scurry & Reset (VoiceOver + Touch + Headset Friendly)
  // =========================================================================
  function getRiddlePool(arch) {
    const diff = state.tutorialStep > 0 ? 'easy' : getActiveLevelRules().riddleTier;
    return arch.riddles[state.lang][diff] || arch.riddles[state.lang].easy;
  }

  function highlightRiddleChoice(idx, announce = true) {
    if (!state.activeRiddle) return;
    const { riddle } = state.activeRiddle;
    const count = riddle.choices.length;
    state.activeRiddle.selectedIdx = ((idx % count) + count) % count;
    const buttons = riddleChoices.querySelectorAll('button');
    buttons.forEach((b, i) => {
      const isSel = announce && i === state.activeRiddle.selectedIdx;
      b.classList.toggle('selected', isSel);
      if (announce) b.setAttribute('aria-pressed', isSel ? 'true' : 'false');
      else b.removeAttribute('aria-pressed');
    });
    if (announce) {
      const sel = state.activeRiddle.selectedIdx;
      announceSR(`${sel + 1}. ${riddle.choices[sel]}`);
    }
    updateMediaMetadata(true);
  }

  function buildSoundMatchRiddle(target) {
    const useCaught = rand() < 0.5;
    const soundArch = useCaught ? target.arch : CREATURES[Math.floor(rand() * CREATURES.length)];
    const others = CREATURES.filter((c) => c.id !== soundArch.id).sort(() => rand() - 0.5).slice(0, 2);
    const options = [soundArch, ...others].sort(() => rand() - 0.5);
    return {
      key: 'sound_match',
      isSoundMatch: true,
      soundCreatureId: soundArch.id,
      q: t().soundMatchQuestion,
      choices: options.map((c) => c.names[state.lang]),
      choiceIcons: options.map((c) => c.icon || ''),
      choiceIds: options.map((c) => c.id),
      correct: options.findIndex((c) => c.id === soundArch.id)
    };
  }

  function speakRiddleChoices(riddle) {
    if (!state.activeRiddle) return;
    const choicesSpoken = riddle.choices.map((c, i) => `${i + 1}: ${c}`).join('. ');
    if (chkSrMode.checked) {
      announceSR(`${riddle.q} ${choicesSpoken}.`);
      return;
    }
    announceSR(choicesSpoken);
    if (!chkSpeech.checked) return;

    if (riddle.isSoundMatch && Array.isArray(riddle.choiceIds)) {
      const seqKeys = [];
      riddle.choiceIds.forEach((cid, i) => {
        seqKeys.push(`num_${i + 1}`, `name_${cid}`);
      });
      playSysClipQueue(seqKeys);
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && hasNativeSpeechVoice(t().locale)) {
      try {
        const utt = new SpeechSynthesisUtterance(choicesSpoken);
        utt.lang = t().locale;
        utt.rate = 1.0;
        window.speechSynthesis.speak(utt);
      } catch (_) {}
    }
  }

  function playActiveRiddleAudio() {
    if (!state.activeRiddle) return;
    const { target, riddle } = state.activeRiddle;
    stopAllVoice();

    const mySeq = state.voiceSeqId;
    if (riddle.isSoundMatch) {
      const playSampleAndChoices = () => {
        if (mySeq !== state.voiceSeqId || !state.activeRiddle || state.activeRiddle.riddle !== riddle) return;
        const buf = sfxBuffers[riddle.soundCreatureId];
        if (buf && audioCtx && sfxBus) {
          const src = audioCtx.createBufferSource();
          src.buffer = buf;
          const g = audioCtx.createGain();
          g.gain.value = 1.0;
          src.connect(g).connect(sfxBus);
          src.start();
          const delayMs = Math.min(2400, Math.max(900, Math.round(buf.duration * 1000)));
          if (state.riddleAudioTimerId) clearSchedTimeout(state.riddleAudioTimerId);
          state.riddleAudioTimerId = schedTimeout(() => {
            state.riddleAudioTimerId = null;
            if (mySeq === state.voiceSeqId && state.activeRiddle && state.activeRiddle.riddle === riddle) {
              speakRiddleChoices(riddle);
            }
          }, delayMs);
        } else {
          speakRiddleChoices(riddle);
        }
      };
      if (chkSpeech.checked && !chkSrMode.checked && audioCtx && voiceBus && EMBEDDED_AUDIO.tts[`${state.lang}|sys|sound_match`]) {
        playSysClipQueue(['sound_match'], playSampleAndChoices);
      } else {
        playSampleAndChoices();
      }
      return;
    }

    if (chkSrMode.checked) {
      // Give VoiceOver ~380ms to announce the Riddle heading before creature voice starts
      state.riddleAudioTimerId = schedTimeout(() => {
        state.riddleAudioTimerId = null;
        if (mySeq === state.voiceSeqId && state.activeRiddle && state.activeRiddle.riddle === riddle) {
          playPiperClip(target.arch.id, riddle.key, null, () => speakRiddleChoices(riddle), false);
        }
      }, 380);
      return;
    }
    playPiperClip(target.arch.id, riddle.key, riddle.q, () => speakRiddleChoices(riddle), false);
  }

  function pickNextRiddle(target) {
    const diff = state.tutorialStep > 0 ? 'easy' : getActiveLevelRules().riddleTier;
    const langRiddles = target.arch.riddles[state.lang] || {};
    const pool = langRiddles[diff] || langRiddles.easy;
    if (!pool || !pool.length) return null;
    if (state.tutorialStep > 0) return pool[0];

    // Track seen riddle keys per creature across ALL tiers (persisted in localStorage) so tier overlaps
    // and browser reloads never repeat solved riddles, and never pick the immediately previous riddle on wraparound.
    const cid = target.arch.id;
    if (!Array.isArray(state.usedRiddleKeys[cid])) {
      state.usedRiddleKeys[cid] = [];
    }
    const used = state.usedRiddleKeys[cid];
    const lastKey = used.length ? used[used.length - 1] : null;

    let activePool = pool;
    let unseen = activePool.filter((item) => !used.includes(item.key));

    // If current tier is exhausted, dip into adjacent tiers for fresh riddles before wrapping
    if (unseen.length === 0) {
      const fallbackTiers = diff === 'easy' ? ['medium', 'hard'] : (diff === 'medium' ? ['hard', 'easy'] : ['medium', 'easy']);
      for (const ft of fallbackTiers) {
        const fPool = langRiddles[ft] || [];
        const fUnseen = fPool.filter((item) => !used.includes(item.key));
        if (fUnseen.length > 0) {
          activePool = fPool;
          unseen = fUnseen;
          break;
        }
      }
    }

    if (unseen.length === 0) {
      // All riddles for this creature have been seen -> reset cycle while excluding the immediately previous riddle
      state.usedRiddleKeys[cid] = lastKey ? [lastKey] : [];
      unseen = pool.filter((item) => item.key !== lastKey);
      if (unseen.length === 0) unseen = pool.slice();
      activePool = pool;
    }

    const picked = unseen[Math.floor(rand() * unseen.length)] || activePool[0];
    state.usedRiddleKeys[cid].push(picked.key);
    saveUsedRiddleKeys();
    const idx = activePool.indexOf(picked);
    if (idx >= 0) target.riddleIndex = idx;
    return picked;
  }

  function renderRiddleChoiceLabel(btn, idx, choiceText, iconStr) {
    const base = `${idx + 1}. ${choiceText}`;
    if (iconStr) setLabelWithIcon(btn, `${base} ${iconStr}`);
    else btn.textContent = base;
  }

  function startRiddle(target) {
    if (state.levelVoiceTimerId) {
      clearSchedTimeout(state.levelVoiceTimerId);
      state.levelVoiceTimerId = null;
    }
    if (state.levelBannerOpen) {
      state.levelBannerOpen = false;
      victoryCard.classList.add('hidden');
    }
    const useSoundMatch = state.tutorialStep === 0 && state.catchesTotal >= 2 && rand() < 0.30;
    const pool = getRiddlePool(target.arch);
    const riddle = useSoundMatch ? buildSoundMatchRiddle(target) : (pickNextRiddle(target) || pool[0]);
    state.activeRiddle = { target, riddle, selectedIdx: 0 };
    state.riddleOpenedAt = nowPerf();

    setLabelWithIcon(riddleTitle, riddle.isSoundMatch ? t().soundMatchTitle : `${target.arch.names[state.lang]} ${target.arch.icon || ''}`.trim());
    riddleQuestion.textContent = riddle.q;
    riddleChoices.innerHTML = '';

    riddle.choices.forEach((choiceText, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const icon = Array.isArray(riddle.choiceIcons) ? riddle.choiceIcons[idx] : '';
      renderRiddleChoiceLabel(btn, idx, choiceText, icon);
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        submitRiddleAnswer(idx);
      });
      riddleChoices.appendChild(btn);
    });

    riddleCard.classList.remove('hidden');
    highlightRiddleChoice(0, false);
    if (riddleTitle && typeof riddleTitle.focus === 'function') {
      try { riddleTitle.focus({ preventScroll: true }); } catch (_) {}
    }
    playActiveRiddleAudio();
  }

  function refreshActiveRiddleLocale() {
    if (!state.activeRiddle) return;
    const { target, riddle, selectedIdx } = state.activeRiddle;
    let nextRiddle = riddle;
    if (riddle.isSoundMatch && Array.isArray(riddle.choiceIds)) {
      nextRiddle = {
        ...riddle,
        q: t().soundMatchQuestion,
        choices: riddle.choiceIds.map((cid) => {
          const arch = CREATURES.find((c) => c.id === cid) || target.arch;
          return arch.names[state.lang];
        }),
        choiceIcons: riddle.choiceIds.map((cid) => {
          const arch = CREATURES.find((c) => c.id === cid) || target.arch;
          return arch.icon || '';
        })
      };
    } else {
      const langRiddles = target.arch.riddles[state.lang] || {};
      const allPool = [...(langRiddles.easy || []), ...(langRiddles.medium || []), ...(langRiddles.hard || [])];
      nextRiddle = allPool.find((item) => item.key === riddle.key) || getRiddlePool(target.arch)[0];
    }
    state.activeRiddle = { target, riddle: nextRiddle, selectedIdx };
    setLabelWithIcon(riddleTitle, nextRiddle.isSoundMatch ? t().soundMatchTitle : `${target.arch.names[state.lang]} ${target.arch.icon || ''}`.trim());
    riddleQuestion.textContent = nextRiddle.q;
    const buttons = riddleChoices.querySelectorAll('button');
    nextRiddle.choices.forEach((choiceText, idx) => {
      const icon = Array.isArray(nextRiddle.choiceIcons) ? nextRiddle.choiceIcons[idx] : '';
      if (buttons[idx]) renderRiddleChoiceLabel(buttons[idx], idx, choiceText, icon);
    });
    highlightRiddleChoice(selectedIdx, false);
    if (state.running) playActiveRiddleAudio();
  }

  function closeRiddle() {
    const hadFocus = isFocusInside(riddleCard);
    if (state.riddleAudioTimerId) {
      clearSchedTimeout(state.riddleAudioTimerId);
      state.riddleAudioTimerId = null;
    }
    state.activeRiddle = null;
    riddleCard.classList.add('hidden');
    if (hadFocus) {
      if (state.tutorialStep > 0 && tutorialCard && !tutorialCard.classList.contains('hidden')) {
        focusSafely(tutorialTitle);
      } else {
        restorePlayFocus();
      }
    }
    updateMediaMetadata(true);
  }

  // =========================================================================
  // 7b. Movement Challenges Engine (Indoor & Outdoor, Age-Profile Hints 3/1/0)
  // =========================================================================
  function getMovementTierForProfile() {
    if (state.ageProfile === 'under6') return 'easy';
    if (state.ageProfile === 'adult') return 'hard';
    return 'medium';
  }

  function getMovementMaxHintsForProfile() {
    if (state.ageProfile === 'under6') return 3;
    if (state.ageProfile === 'adult') return 0;
    return 1;
  }

  function isMovementChallengesActive() {
    if (state.tutorialStep > 0) return false;
    if (!state.movementChallengesEnabled) return false;
    return state.mode === 'indoor' || state.mode === 'gps';
  }

  function shouldTriggerMovementChallenge(target) {
    if (!isMovementChallengesActive() || !target || target._mvDone) return false;
    if (!isRiddlesActive()) {
      return state.catchesTotal >= 1 && (state.catchesTotal % 2 === 1);
    }
    return state.catchesTotal >= 2 && (state.catchesTotal % 3 === 2);
  }

  function pickNextMovementChallenge(forcedId = null) {
    if (forcedId) {
      const exact = MOVEMENT_CHALLENGES.find((c) => c.id === forcedId);
      if (exact) return exact;
    }
    const calmOnly = !!(chkCalmMode && chkCalmMode.checked);
    const preferredTier = getMovementTierForProfile();
    const tierOrder = preferredTier === 'easy'
      ? ['easy', 'medium', 'hard']
      : (preferredTier === 'hard' ? ['hard', 'medium', 'easy'] : ['medium', 'easy', 'hard']);

    const eligible = MOVEMENT_CHALLENGES.filter((c) => !calmOnly || c.calmSafe);
    const bucketKey = `${preferredTier}${calmOnly ? '_calm' : ''}`;
    if (!state.usedMovementIds || typeof state.usedMovementIds !== 'object') state.usedMovementIds = {};
    const usedArr = Array.isArray(state.usedMovementIds[bucketKey]) ? state.usedMovementIds[bucketKey] : [];
    const usedSet = new Set(usedArr);

    let chosen = null;
    for (const tier of tierOrder) {
      const pool = eligible.filter((c) => c.tier === tier && !usedSet.has(c.id));
      if (pool.length > 0) {
        chosen = pool[Math.floor(rand() * pool.length)];
        break;
      }
    }
    if (!chosen) {
      const lastId = usedArr.length > 0 ? usedArr[usedArr.length - 1] : null;
      const primaryPool = eligible.filter((c) => c.tier === preferredTier);
      const wrapPool = primaryPool.length > 0 ? primaryPool : eligible;
      const nonRepeat = wrapPool.filter((c) => c.id !== lastId);
      const pickFrom = nonRepeat.length > 0 ? nonRepeat : wrapPool;
      chosen = pickFrom[Math.floor(rand() * pickFrom.length)] || MOVEMENT_CHALLENGES[0];
      state.usedMovementIds[bucketKey] = [chosen.id];
    } else {
      state.usedMovementIds[bucketKey] = [...usedArr.slice(-119), chosen.id];
    }
    saveUsedMovementIds();
    return chosen;
  }

  function renderMovementCard() {
    const mv = state.activeMovement;
    if (!mv || !movementCard) return;
    const L = t();
    const ch = mv.challenge;
    const hintsLeft = Math.max(0, mv.maxHints - mv.hintsUsed);
    const promptText = (ch.langs && ch.langs[state.lang]) || ch.langs.en;
    setLabelWithIcon(movementTitle, `${mv.target.arch.names[state.lang]} ${mv.target.arch.icon || ''} — ${L.movementCardTitle}`.trim());
    if (movementQuestion) movementQuestion.textContent = promptText;
    if (movementProgress) movementProgress.textContent = L.movementProgressText(mv.progress, ch.targetCount, hintsLeft);
    if (btnRepeatMovement) setLabelWithIcon(btnRepeatMovement, L.repeatMovement);
    if (btnMovementStep) setLabelWithIcon(btnMovementStep, L.movementStepBtn(ch.action));
    if (btnMovementSkip) btnMovementSkip.textContent = L.movementSkipBtn;
    if (movementHint) movementHint.textContent = L.movementHintIdle(ch.action);
  }

  function clearMovementHintTimer() {
    if (state.movementHintTimerId) {
      clearSchedTimeout(state.movementHintTimerId);
      state.movementHintTimerId = null;
    }
  }

  function getStallHintId(mv) {
    return HljodleitRules.getStallHintId(mv.challenge.action, mv.progress);
  }

  function playMovementHintClip(hintId) {
    const mv = state.activeMovement;
    if (!mv) return;
    const entry = MOVEMENT_HINTS[hintId];
    const hintText = entry ? (entry[state.lang] || entry.en) : '';
    if (hintText) announceSR(hintText);
    playPiperClip('mv', hintId, hintText, () => {
      if (state.activeMovement === mv && state.running) scheduleMovementHintTimer();
    }, true);
  }

  function scheduleMovementHintTimer(delayMs = 9000) {
    clearMovementHintTimer();
    const mv = state.activeMovement;
    if (!mv || !state.running) return;
    if (mv.hintsUsed >= mv.maxHints) return;
    state.movementHintTimerId = schedTimeout(() => {
      state.movementHintTimerId = null;
      if (!state.activeMovement || state.activeMovement !== mv || !state.running) return;
      if (mv.hintsUsed >= mv.maxHints) return;
      mv.hintsUsed++;
      const hintId = getStallHintId(mv);
      renderMovementCard();
      playMovementHintClip(hintId);
    }, delayMs);
  }

  function playActiveMovementAudio(scheduleHint = true) {
    const mv = state.activeMovement;
    if (!mv) return;
    clearMovementHintTimer();
    if (scheduleHint) scheduleMovementHintTimer(11500);
    const promptText = (mv.challenge.langs && mv.challenge.langs[state.lang]) || mv.challenge.langs.en;
    announceSR(promptText);
    playPiperClip('mv', mv.challenge.id, promptText, () => {
      if (scheduleHint && state.activeMovement === mv && state.running) {
        scheduleMovementHintTimer(9000);
      }
    }, true);
  }

  function startMovementChallenge(target, forcedId = null) {
    if (!target) return false;
    if (state.levelVoiceTimerId) {
      clearSchedTimeout(state.levelVoiceTimerId);
      state.levelVoiceTimerId = null;
    }
    if (state.levelBannerOpen) {
      state.levelBannerOpen = false;
      victoryCard.classList.add('hidden');
    }
    const challenge = pickNextMovementChallenge(forcedId);
    state.activeMovement = {
      target,
      challenge,
      progress: 0,
      hintsUsed: 0,
      maxHints: getMovementMaxHintsForProfile(),
      turnAccumDeg: 0,
      lastHeadingDeg: state.player.heading,
      lastTurnAt: 0,
      straySteps: 0
    };
    state.movementOpenedAt = nowPerf();
    if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.clearPendingMotion();
    renderMovementCard();
    if (movementCard) movementCard.classList.remove('hidden');
    if (movementTitle && typeof movementTitle.focus === 'function') {
      try { movementTitle.focus({ preventScroll: true }); } catch (_) {}
    }
    playActiveMovementAudio(true);
    renderUI(undefined, true);
    updateMediaMetadata(true);
    return true;
  }

  function closeMovementChallenge() {
    const hadFocus = isFocusInside(movementCard);
    clearMovementHintTimer();
    state.activeMovement = null;
    if (movementCard) movementCard.classList.add('hidden');
    if (hadFocus) {
      if (state.tutorialStep > 0 && tutorialCard && !tutorialCard.classList.contains('hidden')) {
        focusSafely(tutorialTitle);
      } else {
        restorePlayFocus();
      }
    }
    updateMediaMetadata(true);
  }

  function failMovementChallengeToScurry() {
    const mv = state.activeMovement;
    if (!mv) return;
    const target = mv.target;
    const name = target.arch.names[state.lang];
    haptic(60);
    closeMovementChallenge();
    if (audioCtx && target.panner) playScurrySound(audioCtx, target.panner.input);
    const scurryMsg = t().msgScurry(name);
    announceSR(scurryMsg);
    const wrongKey = (rand() < 0.5 && EMBEDDED_AUDIO.tts[`${state.lang}|${target.arch.id}|wrong2`]) ? 'wrong2' : 'wrong';
    playPiperClip(target.arch.id, wrongKey, scurryMsg);

    state.streak = 0;
    target.wrongTries = (target.wrongTries || 0) + 1;

    const rules = getActiveLevelRules();
    const activeCount = Math.max(2, state.targets.filter((x) => !x.found).length);
    const protocol = getSpreadProtocol(activePlayRadiusM(), activeCount);
    const pos = pickScurryPosition(target, protocol);
    target.x = pos.x;
    target.y = pos.y;
    target.announcedFar = false;
    target.announcedClose = false;
    target.announcedNear = false;
    if (!target.noTimeout) {
      const newDist = Math.hypot(target.x - state.player.x, target.y - state.player.y);
      target.timeLimitSec = computeTargetTimeLimit(rules, newDist);
      target.graceSec = rules.graceSec || 0;
      target.elapsedSec = rules.level >= 3 ? Math.round(target.timeLimitSec * 0.25) : 0;
      target.warnedHalf = false;
      target.warnedUrgent = false;
    }
    updateSummaryBox();
    renderUI(undefined, true);
    focusGameStage();
  }

  function skipMovementChallenge() {
    const mv = state.activeMovement;
    if (!mv) return;
    const target = mv.target;
    const name = target.arch.names[state.lang];
    closeMovementChallenge();
    const msg = t().msgMovementSkipped(name);
    announceSR(msg);
    addLog(msg);
    renderUI(undefined, true);
    focusGameStage();
  }

  function recordMovementAction(actionType, fromAccessibleBtn = false) {
    const mv = state.activeMovement;
    if (!mv || !state.running) return false;
    const expected = mv.challenge.action;

    if (actionType === expected) {
      mv.progress++;
      mv.turnAccumDeg = 0;
      mv.straySteps = 0;
      playMovementStepNote(mv.progress);
      haptic(25);
      if (mv.progress >= mv.challenge.targetCount) {
        mv.target._mvDone = true;
        const tgt = mv.target;
        closeMovementChallenge();
        completeCreatureCatch(tgt);
        return true;
      }
      renderMovementCard();
      updateMediaMetadata(true);
      scheduleMovementHintTimer();
      return true;
    }

    if (fromAccessibleBtn) return false;

    // Ignore natural foot-shifting while turning or preparing to jump
    if (actionType === 'steps' && (expected === 'turn_left' || expected === 'turn_right')) {
      return false;
    }
    if (actionType === 'steps' && expected === 'jump') {
      mv.straySteps = (mv.straySteps || 0) + 1;
      if (mv.straySteps < 3) return false;
      mv.straySteps = 0;
    }

    clearMovementHintTimer();
    if (mv.hintsUsed < mv.maxHints) {
      mv.hintsUsed++;
      playMovementMismatchTone();
      haptic(35);
      renderMovementCard();
      const hintId = getMismatchHintId(expected, actionType);
      playMovementHintClip(hintId);
      return false;
    }

    failMovementChallengeToScurry();
    return false;
  }

  function feedMovementHeading(newHeadingDeg) {
    const mv = state.activeMovement;
    if (!mv || !state.running) return;
    const now = nowPerf();
    const prev = typeof mv.lastHeadingDeg === 'number' ? mv.lastHeadingDeg : newHeadingDeg;
    const delta = ((newHeadingDeg - prev + 540) % 360) - 180;
    mv.lastHeadingDeg = newHeadingDeg;
    if (Math.abs(delta) < 1.5 || Math.abs(delta) > 120) return;
    // Adult cane-wobble grace: require a deliberate 75° wrong turn AND ignore wrong-turn wobble during the first 2.5s settle window
    const isAdult = state.ageProfile === 'adult';
    const wantLeft = mv.challenge.action === 'turn_left';
    const wantRight = mv.challenge.action === 'turn_right';
    const inAdultSettleGrace = isAdult && (now - (state.movementOpenedAt || 0) < 2500);
    if (inAdultSettleGrace && ((wantLeft && delta > 0) || (wantRight && delta < 0))) return;
    mv.turnAccumDeg = (mv.turnAccumDeg || 0) + delta;
    if (now - (mv.lastTurnAt || 0) < 450) return;

    const leftThresh = (isAdult && wantRight) ? 75 : 60;
    const rightThresh = (isAdult && wantLeft) ? 75 : 60;

    if (mv.turnAccumDeg <= -leftThresh) {
      mv.turnAccumDeg = 0;
      mv.lastTurnAt = now;
      recordMovementAction('turn_left', false);
    } else if (mv.turnAccumDeg >= rightThresh) {
      mv.turnAccumDeg = 0;
      mv.lastTurnAt = now;
      recordMovementAction('turn_right', false);
    }
  }

  // =========================================================================
  // 7c. Fairytale Portal Home Base (Escort Rescued Creatures Home + Drift Reset)
  // =========================================================================
  function isHomePortalActive() {
    if (state.homePortalOverride === 'on') return true;
    if (state.homePortalOverride === 'off') return false;
    return state.mode === 'indoor';
  }

  function getPortalCarryCapacity() {
    if (state.tutorialStep > 0 || state.mode === 'indoor' || state.ageProfile === 'under6') return 1;
    return 3;
  }

  function portalRadiusM() {
    if (state.mode !== 'indoor') return 4.5;
    const r = state.indoorRadiusM || 5.0;
    const base = Math.max(1.15, state.indoorCatchRadiusM || 1.0);
    return r <= 3.5 ? Math.min(base, Math.max(0.75, r * 0.34)) : base;
  }

  function isPortalDeliveryPending() {
    return isHomePortalActive() && state.carriedCreatures.length >= getPortalCarryCapacity();
  }

  function syncHomePortalCheckbox() {
    if (chkHomePortal) chkHomePortal.checked = isHomePortalActive();
  }

  function releasePortalQueue(respawnIfNeeded = true) {
    state.carriedCreatures = [];
    state.portalAnnouncedNear = false;
    const def = state.deferredPortalRespawn;
    state.deferredPortalRespawn = null;
    if (respawnIfNeeded && def && state.tutorialStep === 0) {
      const activeLeft = state.targets.filter((tg) => !tg.found).length;
      if (def.spawnFullWave) {
        spawnParkTargets(false, { keepBanner: state.levelBannerOpen, keepParkCenter: isHomePortalActive() });
      } else if (activeLeft === 0 && state.pendingRespawns.length === 0) {
        scheduleRespawn(Math.min(1.5, def.delaySec || 1.5), 'catch', def.avoidArchId);
      }
    }
  }

  function playPortalVoice(clipKey, fairytaleMsg, explorerMsg, onDone = null, announce = true) {
    if (state.toneStyle === 'explorer' && explorerMsg) {
      if (chkSrMode && chkSrMode.checked && !announce) {
        if (typeof onDone === 'function') onDone();
        return;
      }
      speakSystem(explorerMsg, true, null, !announce, onDone);
      return;
    }
    if (announce && fairytaleMsg) announceSR(fairytaleMsg);
    playPiperClip('portal', clipKey, fairytaleMsg, onDone, true);
  }

  function announcePortalDirection() {
    const L = t();
    const hdx = state.parkCenter.x - state.player.x;
    const hdy = state.parkCenter.y - state.player.y;
    const dist = Math.hypot(hdx, hdy);
    const rel = relativeAngleDeg(hdx, hdy, state.player.heading);
    const dirText = directionPhrase(rel);
    const distText = distancePhrase(dist);
    if (dist <= portalRadiusM()) {
      playPortalVoice('near', L.msgPortalNear, L.explorerMsgNear, null, true);
    } else {
      const msg = L.msgPortalHint(dirText, distText);
      speakSystem(msg, true, ['home_beacon', directionSysKey(rel), distanceSysKey(dist)]);
    }
  }

  function triggerLevelUp(newLevel, opts = {}) {
    const L = t();
    state.level = newLevel;
    state.levelCatches = 0;
    let unlockedRiddlesNow = false;
    if (newLevel >= 2 && state.riddlesUserOverride !== 'off' && !chkRiddlesEnabled.checked) {
      chkRiddlesEnabled.checked = true;
      unlockedRiddlesNow = true;
    }
    saveScoreRecord(state.score, state.level);
    playLevelUpFanfare();
    haptic([60, 40, 60, 40, 120]);

    const nextRules = getActiveLevelRules();
    const lvlName = L.levelNames[Math.min(newLevel - 1, L.levelNames.length - 1)];
    const ruleSummary = L.levelRuleSummary(nextRules);
    const rec = loadScoreRecord();

    const snapSec = Math.max(1, Math.round((nowEpoch() - state.roundStartedAt) / 1000));
    const snapHints = state.roundHints;
    const snapAttempts = state.roundAttempts;
    const snapEscapes = state.roundEscapes;

    if (!opts.deferSpawn) {
      spawnParkTargets(false, { keepBanner: true, keepParkCenter: isHomePortalActive() });
    }
    state.levelBannerOpen = true;
    state.levelBannerAutoCloseAt = nowPerf() + 8000;
    setLabelWithIcon(victoryTitle, L.levelUpTitle(newLevel, lvlName));
    victoryStats.textContent = L.summaryText(
      snapSec, snapHints, snapAttempts, L.diffShort[state.difficulty],
      activePlayRadiusM(), state.score, state.level, rec.bestScore, rec.bestLevel,
      state.catchesTotal, snapEscapes
    );
    victoryRule.textContent = unlockedRiddlesNow ? `${L.msgRiddlesUnlocked} • ${ruleSummary}` : ruleSummary;
    setLabelWithIcon(btnPlayAgain, L.continueLevelBtn(newLevel));
    victoryCard.classList.remove('hidden');

    const lvlMsg = L.msgLevelUp(newLevel, lvlName, unlockedRiddlesNow ? `${L.msgRiddlesUnlocked} ${ruleSummary}` : ruleSummary);
    addLog(lvlMsg);
    const leadToast = opts.leadToast ? `${opts.leadToast} ` : '';
    announceSR(`${leadToast}${lvlMsg}`);
    if (state.levelVoiceTimerId) clearSchedTimeout(state.levelVoiceTimerId);
    let levelVoiceFired = false;
    const playLevelUpVoice = () => {
      if (levelVoiceFired) return;
      levelVoiceFired = true;
      if (state.levelVoiceTimerId) {
        clearSchedTimeout(state.levelVoiceTimerId);
        state.levelVoiceTimerId = null;
      }
      if (!state.activeRiddle && !state.activeMovement && !chkSrMode.checked) {
        speakSystem(lvlMsg, true, unlockedRiddlesNow ? ['levelup', 'riddles_unlocked'] : ['levelup'], true, opts.afterLevelVoice || null);
      } else if (typeof opts.afterLevelVoice === 'function') {
        opts.afterLevelVoice();
      }
    };
    if (opts.waitForExternalChain) {
      // Safety fallback only if the preceding clip fails to invoke onEnded
      state.levelVoiceTimerId = schedTimeout(playLevelUpVoice, 6500);
    } else {
      state.levelVoiceTimerId = schedTimeout(playLevelUpVoice, 2200);
    }

    renderLevelRules();
    updateSummaryBox();
    renderUI(undefined, true);
    updateMediaMetadata(true);
    return playLevelUpVoice;
  }

  function deliverCarriedToPortal(opts = {}) {
    if (!state.carriedCreatures.length) return false;
    const hadPortalFocus = isFocusInside(portalBanner);
    const L = t();
    const carried = state.carriedCreatures.slice();
    const count = carried.length;
    state.carriedCreatures = [];
    state.portalAnnouncedNear = false;

    const firstArch = CREATURES.find((c) => c.id === carried[0].id);
    const firstName = firstArch ? firstArch.names[state.lang] : '';

    // RouteCraft Reset Point: stepping through the Fairytale Portal indoors silently zeroes PDR step drift!
    if (state.mode === 'indoor') {
      state.player.x = 0;
      state.player.y = 0;
      state.parkCenter = { x: 0, y: 0 };
      if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.clearPendingMotion();
    }

    if (portalBanner) portalBanner.classList.add('hidden');
    if (hadPortalFocus) restorePlayFocus();

    // Tutorial Step 5 completion: sending the tutorial Cricket through the Fairytale Portal finishes Tutorial!
    if (state.tutorialStep > 0) {
      playFairytalePortalOpenFanfare();
      haptic([40, 35, 60, 35, 90]);
      const doneMsg = getTutorialDoneText();
      if (state.tutorialTimerId) clearSchedTimeout(state.tutorialTimerId);
      state.tutorialPendingAction = 'finish';
      const finishTutNow = () => {
        if (state.tutorialTimerId) {
          clearSchedTimeout(state.tutorialTimerId);
          state.tutorialTimerId = null;
        }
        if (state.tutorialStep > 0) {
          state.tutorialPendingAction = null;
          endTutorial(true, { silentDone: true });
        }
      };
      playPortalVoice('delivered_1', doneMsg, doneMsg, finishTutNow, true);
      state.tutorialTimerId = schedTimeout(finishTutNow, 2600);
      updateSummaryBox();
      renderUI(undefined, true);
      return true;
    }

    state.portalDeliveredTotal += count;
    recordPortalDelivery(count);
    const def = state.deferredPortalRespawn;
    state.deferredPortalRespawn = null;

    // Under-6: reward Fairytale Portal delivery with a joyful Star Token / Star Crown (zero point numbers!)
    if (state.ageProfile === 'under6') {
      state.starTokens = (state.starTokens || 0) + 1;
      const crowns = Math.floor(state.starTokens / 3);
      const inCrown = state.starTokens % 3;
      const gotCrown = inCrown === 0;
      if (gotCrown && crowns + 1 > state.level) state.level = crowns + 1;
      saveScoreRecord(state.score, state.level);
      state.hudFlashText = L.under6CatchToast(gotCrown ? 3 : inCrown, gotCrown);
      state.hudFlashType = 'flash';
      state.hudFlashUntil = nowPerf() + 5000;
      const starMsg = gotCrown ? L.msgUnder6PortalCrown(crowns) : L.msgUnder6PortalStar(count, inCrown);
      if (gotCrown) playLevelUpFanfare();
      else playFairytalePortalOpenFanfare();
      haptic([40, 35, 60, 35, 90]);
      playPortalVoice(count > 1 ? 'delivered_many' : 'delivered_1', starMsg, starMsg, null, true);
    } else {
      const bonus = count * 50;
      state.score += bonus;
      saveScoreRecord(state.score, state.level);

      state.hudFlashText = L.portalBonusToast(count, bonus);
      state.hudFlashType = 'flash';
      state.hudFlashUntil = nowPerf() + 5000;

      const msg = count > 1 ? L.msgPortalDeliveredMany(count, bonus) : L.msgPortalDelivered1(firstName, bonus);
      const expMsg = count > 1 ? L.explorerMsgDeliveredMany(count, bonus) : L.explorerMsgDelivered1(firstName, bonus);

      const newLevel = getLevelForScore(state.score);
      if (newLevel > state.level) {
        const playLvlVoice = triggerLevelUp(newLevel, { deferSpawn: false, leadToast: L.portalBonusToast(count, bonus), waitForExternalChain: true });
        playPortalVoice(count > 1 ? 'delivered_many' : 'delivered_1', msg, expMsg, playLvlVoice, false);
        return true;
      }

      playFairytalePortalOpenFanfare();
      haptic([40, 35, 60, 35, 90]);
      playPortalVoice(count > 1 ? 'delivered_many' : 'delivered_1', msg, expMsg, null, true);
    }

    const activeLeft = state.targets.filter((tg) => !tg.found).length;
    if (def && def.spawnFullWave) {
      spawnParkTargets(false, { keepBanner: state.levelBannerOpen, keepParkCenter: isHomePortalActive() });
    } else if (def) {
      scheduleRespawn(Math.min(1.8, def.delaySec || 1.8), 'catch', def.avoidArchId);
    } else if (activeLeft === 0 && state.pendingRespawns.length === 0) {
      spawnParkTargets(false, { keepParkCenter: isHomePortalActive() });
    }

    updateSummaryBox();
    renderUI(undefined, true);
    updateMediaMetadata(true);
    if (!opts.silentFocus) focusGameStage();
    return true;
  }

  function interactWithNearest() {
    if (!state.running || state.activeRiddle || state.activeMovement) return;
    if (isPortalDeliveryPending()) {
      const homeDist = Math.hypot(state.parkCenter.x - state.player.x, state.parkCenter.y - state.player.y);
      const tutorialStep5Forgiving = state.tutorialStep === 5 && state.mode === 'indoor' && (
        homeDist <= Math.max(portalRadiusM() * 1.6, 2.2) ||
        state.carriedCreatures.every((c) => (c.caughtDistFromHome || 0) <= portalRadiusM() * 0.85)
      );
      if (homeDist <= portalRadiusM() || tutorialStep5Forgiving) {
        deliverCarriedToPortal();
      } else {
        announcePortalDirection();
      }
      return;
    }
    const nearest = getNearestUnfound();
    if (nearest && nearest.dist <= captureRadius()) {
      if (shouldTriggerMovementChallenge(nearest.target)) startMovementChallenge(nearest.target);
      else if (isRiddlesActive()) startRiddle(nearest.target);
      else completeCreatureCatch(nearest.target);
    } else {
      announceNearest();
    }
  }

  function completeCreatureCatch(target) {
    const L = t();
    const name = target.arch.names[state.lang];
    target.found = true;
    if (target.panner) { target.panner.disconnect(); target.panner = null; }
    closeRiddle();
    closeMovementChallenge();

    const colBefore = loadCollection();
    const isNewSpecies = !(colBefore.counts[target.arch.id] > 0);
    recordDiscovery(target.arch.id);

    if (state.tutorialStep > 0) {
      playCelebrationFanfare();
      if (isHomePortalActive()) {
        const homeDistNow = Math.hypot(state.player.x - state.parkCenter.x, state.player.y - state.parkCenter.y);
        state.carriedCreatures.push({
          id: target.arch.id,
          icon: target.arch.icon || '✨',
          caughtAt: nowPerf(),
          caughtDistFromHome: homeDistNow
        });
        state.portalAnnouncedNear = false;
        state.portalBeaconHoldUntil = nowPerf() + 1800;
        setTutorialStep(5);
        updateSummaryBox();
        renderUI(undefined, true);
        return;
      }
      playPiperClip(target.arch.id, 'win', getTutorialDoneText());
      if (state.tutorialTimerId) clearSchedTimeout(state.tutorialTimerId);
      state.tutorialPendingAction = 'finish';
      state.tutorialTimerId = schedTimeout(() => {
        state.tutorialTimerId = null;
        state.tutorialPendingAction = null;
        endTutorial(true);
      }, 2600);
      updateSummaryBox();
      renderUI();
      return;
    }

    const rules = getActiveLevelRules();
    const walkedSinceCatch = Math.max(0.5, state.om.walkedSinceCatch || 0);
    const straightStart = target.startDist || 1;
    const effRatio = state.om.walkedSinceCatch > 0.5 ? Math.min(1.0, Math.max(0.2, straightStart / walkedSinceCatch)) : 1.0;
    const effPct = Math.round(effRatio * 100);
    state.om.efficiencies.push(effRatio);
    if (target.startSide === 'left') {
      state.om.leftCatches++;
      state.om.leftSecSum += (target.elapsedSec || 0);
    } else if (target.startSide === 'right') {
      state.om.rightCatches++;
      state.om.rightSecSum += (target.elapsedSec || 0);
    }

    const res = calculateCatchScore(target, rules, isNewSpecies, effRatio);
    if (res.ageMode === 'under6') {
      state.starTokens = (state.starTokens || 0) + (res.starsEarned || 1);
    } else {
      state.score += res.total;
    }
    state.streak = res.nextStreak;
    state.catchesTotal++;
    state.levelCatches++;
    state.hintsSinceLastCatch = 0;
    state.om.walkedSinceCatch = 0;
    const avgEffPct = state.om.efficiencies.length
      ? Math.round((state.om.efficiencies.reduce((a, b) => a + b, 0) / state.om.efficiencies.length) * 100)
      : effPct;
    const under6Crowns = Math.floor((state.starTokens || 0) / 3);
    const under6InCrown = (state.starTokens || 0) % 3;
    const under6GotCrown = res.ageMode === 'under6' && under6InCrown === 0 && (state.starTokens || 0) > 0;
    if (under6GotCrown && under6Crowns + 1 > state.level) {
      state.level = under6Crowns + 1;
    }
    let walkGoalCompletedNow = 0;
    if (state.mode === 'gps' && state.walkGoalCount > 0) {
      state.walkGoalProgress++;
      if (state.walkGoalProgress >= state.walkGoalCount) {
        walkGoalCompletedNow = state.walkGoalCount;
        state.walkGoalProgress = 0;
      }
    }

    state.om.events.push({
      time: new Date(nowEpoch()).toISOString().slice(11, 19),
      level: state.level,
      creatureId: target.arch.id,
      creature: name,
      side: target.startSide || 'center',
      distStart: Math.round(straightStart),
      walkedM: Math.round(walkedSinceCatch),
      efficiencyPct: effPct,
      elapsedSec: Math.round((target.elapsedSec || 0) * 10) / 10,
      points: res.total,
      mode: state.mode
    });
    saveScoreRecord(state.score, state.level);

    const catchToastText = res.ageMode === 'under6'
      ? L.under6CatchToast(under6GotCrown ? 3 : under6InCrown, under6GotCrown)
      : (res.ageMode === 'adult' ? L.adultCatchToast(effPct, res.noHint) : L.catchToast(res));
    state.hudFlashText = catchToastText;
    state.hudFlashType = 'flash';
    state.hudFlashUntil = nowPerf() + 5500;

    if (state.mode === 'indoor') {
      state.indoorBoundaryGraceUntil = nowPerf() + 2500;
    }
    let portalBagFull = false;
    if (isHomePortalActive()) {
      const homeDistNow = Math.hypot(state.player.x - state.parkCenter.x, state.player.y - state.parkCenter.y);
      state.carriedCreatures.push({
        id: target.arch.id,
        icon: target.arch.icon || '✨',
        caughtAt: nowPerf(),
        caughtDistFromHome: homeDistNow
      });
      state.portalAnnouncedNear = false;
      state.portalBeaconHoldUntil = nowPerf() + 1800;
      portalBagFull = state.carriedCreatures.length >= getPortalCarryCapacity();
    }

    const newLevel = res.ageMode === 'under6' ? state.level : getLevelForScore(state.score);
    if (res.ageMode !== 'under6' && newLevel > state.level) {
      const winKey = (rand() < 0.5 && EMBEDDED_AUDIO.tts[`${state.lang}|${target.arch.id}|win2`]) ? 'win2' : 'win';
      if (portalBagFull) {
        state.deferredPortalRespawn = { avoidArchId: target.arch.id, delaySec: rules.respawnDelaySec, spawnFullWave: true };
      }
      const speakWalkGoalDone = walkGoalCompletedNow > 0 ? () => {
        speakSystem(buildSpokenOmSummary(walkGoalCompletedNow), true);
      } : null;
      const playLvlVoice = triggerLevelUp(newLevel, {
        deferSpawn: portalBagFull,
        waitForExternalChain: true,
        leadToast: walkGoalCompletedNow > 0 ? `${L.walkGoalDoneToast(walkGoalCompletedNow)} ${catchToastText}` : catchToastText,
        afterLevelVoice: portalBagFull ? () => {
          if (!state.running || state.activeRiddle || state.activeMovement || !isPortalDeliveryPending()) return;
          const carriedCount = state.carriedCreatures.length;
          const pKey = carriedCount > 1 ? 'bag_full' : 'carry_1';
          const pMsg = carriedCount > 1 ? L.msgPortalBagFull(carriedCount) : L.msgPortalCarry1(name);
          const eMsg = carriedCount > 1 ? L.explorerMsgBagFull(carriedCount) : L.explorerMsgCarry1(name);
          playPortalVoice(pKey, pMsg, eMsg, speakWalkGoalDone, false);
        } : speakWalkGoalDone
      });
      playPiperClip(target.arch.id, winKey, catchToastText, playLvlVoice, true);
      if (walkGoalCompletedNow > 0 && chkSrMode.checked) {
        speakSystem(buildSpokenOmSummary(walkGoalCompletedNow), false);
      }
      focusGameStage();
      return;
    }

    if (under6GotCrown) playLevelUpFanfare();
    else playCelebrationFanfare();
    haptic([40, 50, 80]);
    refreshActiveTimersOnCatch(rules);

    if (portalBagFull) {
      state.deferredPortalRespawn = { avoidArchId: target.arch.id, delaySec: rules.respawnDelaySec };
    } else {
      scheduleRespawn(rules.respawnDelaySec, 'catch', target.arch.id);
    }

    const curCfg = getLevelConfig(state.level);
    const winMsg = res.ageMode === 'under6'
      ? (under6GotCrown ? L.msgUnder6Crown(name, under6Crowns) : L.msgUnder6Star(name, under6InCrown))
      : (res.ageMode === 'adult'
        ? L.msgAdultCatch(name, effPct, res.noHint, state.streak, avgEffPct)
        : (rules.riddlesActive
          ? L.msgWinScore(name, res.total, state.score, curCfg.nextPoints)
          : L.msgCaughtNoRiddle(name, res.total, state.score, curCfg.nextPoints)));
    announceSR(winMsg);
    const winKey = (rand() < 0.5 && EMBEDDED_AUDIO.tts[`${state.lang}|${target.arch.id}|win2`]) ? 'win2' : 'win';
    const speakWalkGoalDone = walkGoalCompletedNow > 0 ? () => {
      speakSystem(buildSpokenOmSummary(walkGoalCompletedNow), false);
    } : null;
    const afterWin = portalBagFull ? () => {
      if (!state.running || state.activeRiddle || state.activeMovement || !isPortalDeliveryPending()) return;
      const carriedCount = state.carriedCreatures.length;
      const curHomeDist = Math.hypot(state.player.x - state.parkCenter.x, state.player.y - state.parkCenter.y);
      if (curHomeDist <= portalRadiusM() * 0.85) {
        playPortalVoice('near', L.msgPortalNear, L.explorerMsgNear, speakWalkGoalDone, false);
        return;
      }
      const pKey = carriedCount > 1 ? 'bag_full' : 'carry_1';
      const pMsg = carriedCount > 1 ? L.msgPortalBagFull(carriedCount) : L.msgPortalCarry1(name);
      const eMsg = carriedCount > 1 ? L.explorerMsgBagFull(carriedCount) : L.explorerMsgCarry1(name);
      playPortalVoice(pKey, pMsg, eMsg, speakWalkGoalDone, false);
    } : speakWalkGoalDone;
    if (walkGoalCompletedNow > 0) {
      state.hudFlashText = L.walkGoalDoneToast(walkGoalCompletedNow);
      state.hudFlashType = 'flash';
      state.hudFlashUntil = nowPerf() + 6500;
      playLevelUpFanfare();
      if (chkSrMode.checked) {
        speakSystem(buildSpokenOmSummary(walkGoalCompletedNow), false);
      }
    }
    playPiperClip(target.arch.id, winKey, winMsg, afterWin);
    updateSummaryBox();
    renderUI(undefined, true);
    updateMediaMetadata(true);
    focusGameStage();
  }

  function submitRiddleAnswer(choiceIdx) {
    if (!state.activeRiddle) return;
    const { target, riddle } = state.activeRiddle;
    const name = target.arch.names[state.lang];
    state.roundAttempts++;

    if (choiceIdx === riddle.correct) {
      completeCreatureCatch(target);
    } else {
      haptic(60);
      closeRiddle();
      if (audioCtx && target.panner) playScurrySound(audioCtx, target.panner.input);
      const scurryMsg = t().msgScurry(name);
      announceSR(scurryMsg);
      const wrongKey = (rand() < 0.5 && EMBEDDED_AUDIO.tts[`${state.lang}|${target.arch.id}|wrong2`]) ? 'wrong2' : 'wrong';
      playPiperClip(target.arch.id, wrongKey, scurryMsg);

      // In tutorial, keep cricket close so the kid can immediately try again
      if (state.tutorialStep > 0) {
        setTutorialStep(4);
        focusGameStage();
        return;
      }

      state.streak = 0;
      target.wrongTries = (target.wrongTries || 0) + 1;

      // Scurry to a spread-aware hiding spot strictly within the active indoor or outdoor play area
      const rules = getActiveLevelRules();
      const activeCount = Math.max(2, state.targets.filter((x) => !x.found).length);
      const protocol = getSpreadProtocol(activePlayRadiusM(), activeCount);
      const pos = pickScurryPosition(target, protocol);
      target.x = pos.x;
      target.y = pos.y;
      target.announcedFar = false;
      target.announcedClose = false;
      target.announcedNear = false;
      if (!target.noTimeout) {
        const newDist = Math.hypot(target.x - state.player.x, target.y - state.player.y);
        target.timeLimitSec = computeTargetTimeLimit(rules, newDist);
        target.graceSec = rules.graceSec || 0;
        target.elapsedSec = rules.level >= 3 ? Math.round(target.timeLimitSec * 0.25) : 0;
        target.warnedHalf = false;
        target.warnedUrgent = false;
      }
      const pool = getRiddlePool(target.arch);
      target.riddleIndex = (target.riddleIndex + 1) % pool.length;
      updateSummaryBox();
      renderUI();
      focusGameStage();
    }
  }

  function formatLureDist(meters) {
    const m = Math.min(1.5, Math.max(0.2, Number(meters) || 0.5));
    if (m < 0.995) return `${Math.round(m * 100)} cm`;
    return `${m.toFixed(2).replace(/0$/, '')} m`;
  }

  function beckonNearestCreature(opts = {}) {
    if (!state.running || state.activeRiddle || state.activeMovement || isPortalDeliveryPending()) return false;
    const nearest = getNearestUnfound();
    if (!nearest) return false;
    const capR = captureRadius();
    const fromJump = !!(opts && opts.fromJump);
    if (nearest.dist <= capR) {
      if (fromJump) {
        playJumpNearChime();
        speakSystem(t().msgNearPrompt(nearest.target.arch.names[state.lang]), true, ['near']);
        return true;
      }
      interactWithNearest();
      return true;
    }
    const now = nowPerf();
    const cooldownMs = fromJump ? 700 : 1800;
    if (now - state.lastBeckonAt < cooldownMs) return false;
    state.lastBeckonAt = now;

    const tg = nearest.target;
    const rawStep = (opts && typeof opts.stepM === 'number' && Number.isFinite(opts.stepM))
      ? Math.min(1.5, Math.max(0.2, opts.stepM))
      : Math.min(0.85, Math.max(0.35, nearest.dist - capR * 0.72));
    const minStopDist = Math.max(0.35, capR * 0.5);
    const stepCloser = fromJump
      ? Math.min(rawStep, Math.max(0, nearest.dist - minStopDist))
      : rawStep;
    const ux = nearest.dx / Math.max(0.01, nearest.dist);
    const uy = nearest.dy / Math.max(0.01, nearest.dist);
    tg.x -= ux * stepCloser;
    tg.y -= uy * stepCloser;

    playBeckonChime();
    haptic(25);
    const msg = t().msgBeckoned(tg.arch.names[state.lang]);
    if (fromJump) {
      // Pure Web Audio feedback on jump so iOS speechSynthesis never hijacks AVAudioSession or ducks 3D SFX.
      // Nudge creature timer so the player immediately hears it call from its new, closer position after the chime.
      addLog(msg);
      announceSR(msg);
      tg.lastPlayedAt = Math.min(tg.lastPlayedAt || 0, now - 1250);
    } else {
      speakSystem(msg, true, [`name_${tg.arch.id}`, 'beckoned']);
    }
    tick();
    renderUI(undefined, true);
    return true;
  }

  function announceNearest() {
    if (!state.running) {
      speakSystem(t().msgPausedHint, true);
      return;
    }
    state.roundHints++;
    if (state.tutorialStep === 0) state.hintsSinceLastCatch++;
    updateSummaryBox();
    if (isPortalDeliveryPending()) {
      announcePortalDirection();
      return;
    }
    const nearest = getNearestUnfound();
    if (!nearest) {
      speakSystem(state.pendingRespawns.length > 0 ? t().respawningBadge : t().msgAllFound);
      return;
    }
    const name = nearest.target.arch.names[state.lang];
    const relDeg = relativeAngleDeg(nearest.dx, nearest.dy, state.player.heading);
    const dirText = directionPhrase(relDeg);
    const dirKey = directionSysKey(relDeg);
    const distText = distancePhrase(nearest.dist);
    const distKey = distanceSysKey(nearest.dist);

    if (nearest.dist <= captureRadius()) {
      speakSystem(t().msgNearPrompt(name), true, ['near']);
    } else {
      const rules = getActiveLevelRules();
      if (state.tutorialStep === 0 && !nearest.target.noTimeout && !rules.calmMode && rules.level >= 2) {
        const rem = Math.max(1, Math.ceil((nearest.target.timeLimitSec || 0) - (nearest.target.elapsedSec || 0)));
        speakSystem(t().msgHintTimed(name, dirText, distText, rem), true, [`name_${nearest.target.arch.id}`, dirKey, distKey]);
      } else {
        speakSystem(t().msgHint(name, dirText, distText), true, [`name_${nearest.target.arch.id}`, dirKey, distKey]);
      }
    }

    if (state.tutorialStep === 2) {
      if (state.tutorialTimerId) clearSchedTimeout(state.tutorialTimerId);
      state.tutorialPendingAction = 'step3';
      const step3DelayMs = (chkSrMode && chkSrMode.checked) ? 3200 : 2000;
      state.tutorialTimerId = schedTimeout(() => {
        state.tutorialTimerId = null;
        state.tutorialPendingAction = null;
        if (state.tutorialStep === 2) setTutorialStep(3);
      }, step3DelayMs);
    }
  }

  // =========================================================================
  // 8. Main Update Loop (with Moving Creatures on Medium/Hard + Tutorial)
  // =========================================================================
  function tick() {
    const now = nowPerf();
    const dtSec = Math.min(0.25, Math.max(0.01, (now - state.lastTickAt) / 1000));
    state.lastTickAt = now;

    if (state.levelBannerOpen && now >= state.levelBannerAutoCloseAt) {
      dismissLevelBanner();
    }

    const wanderSpeed = creatureWanderSpeed();
    const activeR = activePlayRadiusM();
    const maxParkR = activeR * 0.92;
    const portalEscortFull = isPortalDeliveryPending();
    const timersActive = state.running && !state.activeRiddle && !state.activeMovement && state.tutorialStep === 0
      && !state.settingsOpen && !state.collectionOpen && !state.levelBannerOpen && !state.callHomeActive && !portalEscortFull;

    // Per-level Respawn Protocol & Catch-Speed Timers (paused during riddles/modals/call-home)
    if (timersActive) {
      for (let i = state.pendingRespawns.length - 1; i >= 0; i--) {
        state.pendingRespawns[i].remainingSec -= dtSec;
        if (state.pendingRespawns[i].remainingSec <= 0) {
          const item = state.pendingRespawns.splice(i, 1)[0];
          spawnSingleCreature(item.avoidArchId, item.reason);
        }
      }

      const rules = getActiveLevelRules();
      const nearestNow = getNearestUnfound();
      const canEscape = !rules.calmMode && (rules.latePolicy === 'escape' || rules.latePolicy === 'grace_then_escape');
      let escapedTarget = null;

      for (const tg of state.targets) {
        if (tg.found || tg.noTimeout) continue;
        const isFocusedOutdoors = state.mode !== 'gps' || !nearestNow || nearestNow.target === tg;
        tg.elapsedSec += isFocusedOutdoors ? dtSec : dtSec * 0.25;

        if (!rules.calmMode && nearestNow && nearestNow.target === tg && rules.latePolicy !== 'full') {
          const remSec = tg.timeLimitSec - tg.elapsedSec;
          if (!tg.warnedHalf && tg.elapsedSec >= tg.timeLimitSec * 0.5) {
            tg.warnedHalf = true;
            playTimerTick(false);
          }
          if (!tg.warnedUrgent && remSec <= 8 && remSec > 0) {
            tg.warnedUrgent = true;
            playTimerTick(true);
            if (chkAutoAnnounce.checked) {
              speakSystem(t().msgHurry(tg.arch.names[state.lang], Math.ceil(remSec)), false, ['hurry']);
            }
          }
        }

        if (canEscape && !escapedTarget) {
          const totalDeadline = tg.timeLimitSec + (rules.latePolicy === 'grace_then_escape' ? (tg.graceSec || 0) : 0);
          if (tg.elapsedSec >= totalDeadline) {
            escapedTarget = tg;
          }
        }
      }

      if (escapedTarget) {
        handleCreatureEscape(escapedTarget, rules);
      }
    }

    // Move creatures gently while keeping spread-protocol separation (delegated to engine/audio-world.js)
    if (state.running && !state.activeRiddle && !state.activeMovement && !state.callHomeActive && wanderSpeed > 0) {
      const activeTargets = state.targets.filter((x) => !x.found);
      const protocol = getSpreadProtocol(activeR, Math.max(2, activeTargets.length));
      const useRoomBound = isIndoorRoomActive();
      AudioWorld.stepTargetsWandering(activeTargets, {
        dtSec,
        wanderSpeed,
        repelRadius: protocol.repelRadius,
        maxParkR,
        homeCenter: state.parkCenter,
        indoorRoom: useRoomBound ? state.indoorRoom : null,
        useCustomBound: state.mode === 'gps' && state.outdoorAreaMode === 'custom' && hasActiveCustomZone(),
        customPoly: hasActiveCustomZone() ? state.customZone.localPoly : null,
        useLinearBound: state.mode === 'gps' && state.outdoorAreaMode === 'linear' && hasActiveLinearRoute(),
        linearLine: hasActiveLinearRoute() ? state.linearRoute.localLine : null,
        useCircleBound: (state.mode === 'indoor' && !useRoomBound) || state.outdoorAreaMode === 'radius',
        rand,
        isPointSafe
      });
    }

    const nearest = getNearestUnfound();
    const capR = captureRadius();
    const audioRangeM = state.mode === 'indoor' ? activeR : Math.max(15, getOutdoorSpawnRange().maxM);
    const farThresh = Math.max(capR + 1.5, Math.round(audioRangeM * 0.58));
    const closeThresh = Math.max(capR + (state.mode === 'indoor' ? 0.8 : 3), Math.round(audioRangeM * 0.28));
    const facingNearest = nearest && Math.abs(relativeAngleDeg(nearest.dx, nearest.dy, state.player.heading)) <= 25;
    const linearPassDist = Math.max(25, getOutdoorSpawnRange().maxM * 1.4);

    for (const tg of state.targets) {
      if (tg.found) continue;
      if (!tg.panner && audioCtx) tg.panner = new HeadShadowPanner(audioCtx, sfxBus, reverbBus);

      let dx = tg.x - state.player.x;
      let dy = tg.y - state.player.y;
      let dist = Math.hypot(dx, dy);
      let relDeg = relativeAngleDeg(dx, dy, state.player.heading);

      // In Linear / Trail Mode, debounced behind-player hop (delegated to engine/audio-world.js)
      if (AudioWorld.evaluateBehindPlayerHop(tg, {
        enabled: state.running && state.mode === 'gps' && state.outdoorAreaMode === 'linear' && state.tutorialStep === 0 && !state.activeRiddle && !state.activeMovement && !state.callHomeActive,
        dist,
        relDeg,
        linearPassDist,
        nowMs: now
      })) {
        const others = state.targets.filter((o) => !o.found && o !== tg);
        const nextPos = pickOutdoorPosition({ x: state.player.x, y: state.player.y }, others);
        tg.x = nextPos.x;
        tg.y = nextPos.y;
        tg.announcedFar = false;
        tg.announcedClose = false;
        tg.announcedNear = false;
        dx = tg.x - state.player.x;
        dy = tg.y - state.player.y;
        dist = Math.hypot(dx, dy);
        relDeg = relativeAngleDeg(dx, dy, state.player.heading);
        if (tg.panner && audioCtx) {
          tg.panner.update(dist, relDeg, audioRangeM, chkHeadShadow.checked, state.mode === 'indoor');
          playRespawnChime(tg.panner.input);
        }
        addLog(t().msgLinearAutoAhead(tg.arch.names[state.lang]));
      }

      if (tg.panner) tg.panner.update(dist, relDeg, audioRangeM, chkHeadShadow.checked, state.mode === 'indoor');

      // Reset arrival announcement if player walked far away (supports dropped waypoints)
      if (tg.announcedNear && dist > capR + (state.mode === 'indoor' ? 1.5 : 4)) {
        tg.announcedNear = false;
      }

      const dynamicInterval = AudioWorld.computeDynamicCallInterval(tg.arch.intervalMs, dist, audioRangeM, state.mode === 'indoor');

      if (state.running && !state.activeRiddle && !state.activeMovement && !state.callHomeActive && audioCtx && now - tg.lastPlayedAt >= dynamicInterval) {
        if (audioCtx.state !== 'running') {
          try { audioCtx.resume(); } catch (_) {}
        } else {
          tg.lastPlayedAt = now;
          const duckGain = AudioWorld.computeTargetDuckGain({
            isIndoor: state.mode === 'indoor',
            focusDuckEnabled: chkFocusDuck.checked,
            facingNearest,
            isNearest: nearest && nearest.target === tg,
            portalEscortFull,
            voiceSpeaking: isVoiceSpeaking()
          });
          playCreatureSfx(tg, duckGain);
        }
      }

      if (state.running && state.activeTab === 'play' && !state.quickDrawerOpen && !state.activeRiddle && !state.activeMovement && !state.callHomeActive && !portalEscortFull && !isVoiceSpeaking() && state.tutorialStep === 0 && chkAutoAnnounce.checked) {
        const name = tg.arch.names[state.lang];
        const dirText = directionPhrase(relDeg);
        const dirKey = directionSysKey(relDeg);
        const distText = distancePhrase(dist);
        const distKey = distanceSysKey(dist);
        if (dist <= capR && !tg.announcedNear) {
          tg.announcedNear = true;
          haptic([25, 40, 25]);
          speakSystem(t().msgNearPrompt(name), true, ['near']);
        } else if (dist <= closeThresh && dist > capR && !tg.announcedClose) {
          tg.announcedClose = true;
          speakSystem(t().msgDistClose(name, dirText, distText), true, [`name_${tg.arch.id}`, dirKey, distKey]);
        } else if (dist <= farThresh && dist > closeThresh && !tg.announcedFar) {
          tg.announcedFar = true;
          speakSystem(t().msgDistFar(name, dirText, distText), true, [`name_${tg.arch.id}`, dirKey, distKey]);
        }
      }
    }

    // Home-base audio anchor + Call-Home Beacon + Play-boundary safety cue
    if (state.running && !state.activeRiddle && !state.activeMovement && audioCtx) {
      const hdx = state.parkCenter.x - state.player.x;
      const hdy = state.parkCenter.y - state.player.y;
      const homeDist = Math.hypot(hdx, hdy);
      const homeRel = relativeAngleDeg(hdx, hdy, state.player.heading);

      if (homePanner) homePanner.update(homeDist, homeRel, activeR, chkHeadShadow.checked, state.mode === 'indoor');
      const homeBeaconDuck = isVoiceSpeaking() ? 0.22 : 1.0;

      if (state.callHomeActive && homePanner) {
        if (now - state.lastCallHomePulseAt > 1250) {
          state.lastCallHomePulseAt = now;
          state.lastPortalBeaconDuck = homeBeaconDuck;
          playCallHomeBeacon(homePanner.input, homeBeaconDuck);
        }
      } else if (isHomePortalActive() && state.carriedCreatures.length > 0 && homePanner && homeDist > 0.35 && now >= (state.portalBeaconHoldUntil || 0)) {
        if (now - state.lastPortalBeaconAt > 1650) {
          state.lastPortalBeaconAt = now;
          state.lastPortalBeaconDuck = homeBeaconDuck;
          playFairytalePortalBeacon(homePanner.input, homeBeaconDuck);
        }
      } else if (chkHomeAnchor.checked && homePanner && homeDist > 2.5) {
        if (now - state.lastHomePulseAt > 1900) {
          state.lastHomePulseAt = now;
          playHomeBrookPulse(homePanner.input, homeBeaconDuck);
        }
      }

      // Fairytale Portal arrival detection (auto-delivers when player returns to Home Base from outside)
      if (isHomePortalActive() && state.carriedCreatures.length > 0) {
        const pRad = portalRadiusM();
        const anyFromOutside = state.carriedCreatures.some((c) => (c.caughtDistFromHome || 0) > pRad * 0.85);
        if (homeDist <= pRad && anyFromOutside) {
          deliverCarriedToPortal({ silentFocus: true });
        } else if (homeDist <= pRad * 1.45 && homeDist > pRad && !state.portalAnnouncedNear && anyFromOutside && !isVoiceSpeaking()) {
          state.portalAnnouncedNear = true;
          haptic([25, 35, 25]);
          playPortalVoice('near', t().msgPortalNear, t().explorerMsgNear, null, true);
        }
      }

      const outOfBounds = AudioWorld.evaluatePlayerBoundary({
        mode: state.mode,
        outdoorAreaMode: state.outdoorAreaMode,
        playerX: state.player.x,
        playerY: state.player.y,
        homeCenter: state.parkCenter,
        activeRadiusM: activeR,
        indoorRoom: isIndoorRoomActive() ? state.indoorRoom : null,
        customPoly: hasActiveCustomZone() ? state.customZone.localPoly : null,
        osm: state.osm
      });
      const indoorBoundaryGrace = state.mode === 'indoor' && now < (state.indoorBoundaryGraceUntil || 0);
      const boundaryWarnCooldownMs = state.mode === 'indoor' ? 14000 : 8000;
      if (state.tutorialStep === 0 && (!state.customZone || state.customZone.phase === 'idle') && !state.callHomeActive && !indoorBoundaryGrace && outOfBounds && now - state.lastBoundaryWarnAt > boundaryWarnCooldownMs) {
        state.lastBoundaryWarnAt = now;
        playBoundaryRustle();
        haptic([40, 60, 40]);
        if (state.mode === 'indoor') {
          speakSystem(t().msgBoundaryIndoor(directionPhrase(homeRel)), true);
        } else {
          speakSystem(t().msgBoundary(directionPhrase(homeRel)), true, ['boundary', directionSysKey(homeRel)]);
        }
      }

      // Recorded Linear Trail O&M guidance (delegated to engine/gps-navigator.js)
      if (state.mode === 'gps' && state.outdoorAreaMode === 'linear' && hasActiveLinearRoute() && state.tutorialStep === 0 && !state.linearRoute.recording && !state.callHomeActive) {
        const lr = state.linearRoute;
        const guide = GpsNav.evaluateLinearTrailGuidance({
          playerX: state.player.x,
          playerY: state.player.y,
          playerHeading: state.player.heading,
          localLine: lr.localLine,
          turnVertices: lr.turnVertices,
          lastEndpointReached: lr.lastEndpointReached,
          leftStartEnough: lr.leftStartEnough,
          announcedTurnKeys: lr.announcedTurnKeys,
          nowMs: now,
          lastBoundaryWarnAt: state.lastBoundaryWarnAt,
          lastEndAnnouncedAt: lr.lastEndAnnouncedAt,
          lastTurnCueAt: lr.lastTurnCueAt,
          voiceSpeaking: isVoiceSpeaking()
        });
        lr.leftStartEnough = guide.leftStartEnough;
        if (guide.offTrail) {
          state.lastBoundaryWarnAt = now;
          playBoundaryRustle();
          haptic([40, 60, 40]);
          speakSystem(t().msgLinearOffTrail(Math.round(guide.offTrail.distM), directionPhrase(guide.offTrail.backRelDeg)), true);
        }
        if (guide.endpointReached) {
          lr.lastEndpointReached = guide.endpointReached;
          lr.lastEndAnnouncedAt = now;
          lr.announcedTurnKeys = {};
          playLinearEndChime();
          haptic([35, 50, 35]);
          speakSystem(t().msgLinearEndReached(lr.activeRoute.name), true);
        } else if (guide.upcomingTurn) {
          if (!lr.announcedTurnKeys) lr.announcedTurnKeys = {};
          lr.announcedTurnKeys[guide.upcomingTurn.tKey] = true;
          lr.lastTurnCueAt = now;
          playLinearTurnAheadChime(guide.upcomingTurn.isRight);
          haptic(25);
          speakSystem(t().msgLinearTurnAhead(guide.upcomingTurn.isRight), false);
        }
      }
    }

    // Tutorial automatic step progression (never strands player if they walk straight up to the creature!)
    if (state.running && nearest && state.tutorialStep > 0) {
      const absRel = Math.abs(relativeAngleDeg(nearest.dx, nearest.dy, state.player.heading));
      if (nearest.dist <= capR && state.tutorialStep < 4) {
        if (state.tutorialTimerId) {
          clearSchedTimeout(state.tutorialTimerId);
          state.tutorialTimerId = null;
          state.tutorialPendingAction = null;
        }
        setTutorialStep(4);
      } else if (state.tutorialStep === 1 && absRel <= 28) {
        playAlignmentChime();
        setTutorialStep(2);
      } else if (state.tutorialStep === 2 && state.tutorialStartDist > 0 && nearest.dist <= state.tutorialStartDist - 0.75) {
        if (state.tutorialTimerId) {
          clearSchedTimeout(state.tutorialTimerId);
          state.tutorialTimerId = null;
          state.tutorialPendingAction = null;
        }
        setTutorialStep(3);
      }
    }

    if (state.running && !state.activeRiddle && !state.activeMovement && chkFocusSparkle.checked && nearest && nearest.dist > capR) {
      const absRel = Math.abs(relativeAngleDeg(nearest.dx, nearest.dy, state.player.heading));
      if (absRel <= 15 && now - state.lastAlignChimeAt > 2600) {
        state.lastAlignChimeAt = now;
        playAlignmentChime();
      }
    }

    if (state.activeTab === 'play' && !state.quickDrawerOpen) {
      renderUI(nearest, false);
    }
    if (state.running && state.headsetMode !== 'off') updateMediaMetadata(false);
  }

  let lastSensorStatusAt = 0;
  function updateIndoorSensorStatus(force = false) {
    const el = $('indoorSensorStatus');
    if (!el) return;
    const now = nowPerf();
    const srQuiet = Boolean(chkSrMode && chkSrMode.checked);
    // Only allow live sensor preview while Quick Settings is open AND game is paused (zero background DOM churn while running for VoiceOver!)
    const allowPausedPreview = !state.running && state.quickDrawerOpen && state.activeTab === 'play' && !srQuiet;
    if (!force && ((isBrowsingMenus() && !allowPausedPreview) || now - lastSensorStatusAt < 400)) return;
    lastSensorStatusAt = now;
    const L = t();
    const h = Math.round(normalizeDeg(state.player.heading));
    const c = cardinalFromDeg(h);
    const steps = (typeof indoorPdr !== 'undefined' && indoorPdr) ? indoorPdr.steps : 0;
    const src = state.indoorFallbackControls
      ? (L.sensorSrcFallback || 'Fallback')
      : (state.indoorHeadingMode === 'gyro' || !state.hasOrientationHeading
        ? (L.sensorSrcGyro || '3D Gyro')
        : (L.sensorSrcCompass || 'Compass'));
    const rawAud = audioCtx ? audioCtx.state : 'idle';
    const audMap = {
      running: L.audioStateRunning || 'running',
      suspended: L.audioStateSuspended || 'suspended',
      interrupted: L.audioStateInterrupted || 'interrupted',
      idle: L.audioStateIdle || 'idle'
    };
    const aud = audMap[rawAud] || rawAud;
    if (typeof L.sensorStatusLine === 'function') {
      setTextIfChanged(el, L.sensorStatusLine(h, c, steps, src, aud));
    }
  }

  // =========================================================================
  // 9. UI & Radar Rendering
  // =========================================================================
  // HELP_CONTENT loaded from game/i18n.js

  function applyLanguage(opts = {}) {
    if (opts && opts.langChanged) {
      clearTtsBuffers();
      pruneInactiveWebAudioLangs(state.lang);
    }
    const L = t();
    const help = HELP_CONTENT[state.lang];
    const setTxt = (id, val) => { const el = $(id); if (el && val !== undefined) setTextIfChanged(el, val); };
    const setRich = (id, val) => { const el = $(id); if (el && val !== undefined) setLabelWithIcon(el, val); };
    const setAria = (id, val) => { const el = $(id); if (el && val !== undefined) setAttrIfChanged(el, 'aria-label', val); };
    if (document.documentElement.lang !== state.lang) document.documentElement.lang = state.lang;
    if (document.title !== L.title) document.title = L.title;
    const isExp = state.toneStyle === 'explorer';
    setTxt('uiTitle', L.title);
    setTxt('uiSubtitle', isExp ? L.explorerSubtitle : L.subtitle);
    if (tabPlay) setLabelWithIcon(tabPlay, L.tabPlay);
    if (tabCollection) setLabelWithIcon(tabCollection, L.tabCollection);
    if (tabSettings) setLabelWithIcon(tabSettings, L.tabSettings);
    setAria('modeRadioGroup', L.modeBarAria);
    setTxt('lblModeChkIndoor', L.modeChkIndoor);
    setTxt('lblModeChkOutdoor', L.modeChkOutdoor);
    setTxt('lblQuickSettingsBtn', L.quickSettingsBtn);
    setAria('quickSettingsDrawer', L.quickDrawerAria);
    setLabelWithIcon(btnCloseQuickSettings, L.quickCloseBtn);
    syncWelcomeCard();
    setTxt('grpQuickShared', L.grpQuickShared);
    setTxt('grpAgeProfile', L.grpAgeProfile);
    setTxt('lblAgeProfile', L.lblAgeProfile);
    setTxt('optAgeUnder6', L.optAgeUnder6);
    setTxt('optAge6to12', L.optAge6to12);
    setTxt('optAgeAdult', L.optAgeAdult);
    setTxt('btnReopenWelcome', L.reopenWelcomeBtn);
    updateAgeProfileSummary();
    setTxt('sumGuide', help.title);
    setTxt('faqHeading', help.title);
    help.faq.forEach(([question, answer], i) => { setTxt(`faqQ${i}`, question); setTxt(`faqA${i}`, answer); });
    setTxt('grpQuickStart', L.grpQuickStart);
    if (Array.isArray(L.quickStartItems)) {
      L.quickStartItems.forEach((txt, idx) => setTxt(`qsItem${idx + 1}`, txt));
    }
    setTxt('grpUserManual', L.grpUserManual);
    setRich('manSumIndoor', L.manSumIndoor);
    setTxt('manBodyIndoor', L.manBodyIndoor);
    setRich('manSumOutdoor', L.manSumOutdoor);
    setTxt('manBodyOutdoor', L.manBodyOutdoor);
    setRich('manSumVoice', L.manSumVoice);
    setTxt('manBodyVoice', L.manBodyVoice);
    setRich('manSumGame', L.manSumGame);
    setTxt('manBodyGame', L.manBodyGame);
    syncQuickDrawerMode();
    updateIndoorSensorStatus(true);
    setAria('mainTabList', L.mainTabsAria);
    setAria('mainPlayCard', L.playSectionAria);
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
    setRich('sumIndoor', L.secIndoor);
    setRich('sumGps', L.secGps);
    setRich('sumGeneral', L.secGeneral);
    setRich('sumAdvanced', L.secAdvanced);
    setTxt('grpIndoorSetup', L.grpIndoorSetup);
    setTxt('grpIndoorSpace', L.grpIndoorSpace);
    setTxt('grpOutdoorGps', L.grpOutdoorGps);
    setTxt('grpGeneralAudio', L.grpGeneralAudio);
    setTxt('grpGeneralA11y', L.grpGeneralA11y);
    setTxt('grpGeneralGame', L.grpGeneralGame);
    setTxt('grpAdvAudio', L.grpAdvAudio);
    setTxt('grpAdvPhone', L.grpAdvPhone);
    setTxt('grpAdvTools', L.grpAdvTools);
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
    if (btnCheckUpdate) setLabelWithIcon(btnCheckUpdate, L.checkUpdateBtn);
    setRich('collectionHeading', isExp ? L.explorerCollectionTitle : L.collectionTitle);
    setTxt('storybookHeading', isExp ? L.explorerStorybookHeading : L.storybookHeading);
    setTxt('collectionCreaturesHeading', isExp ? L.explorerCreaturesHeading : L.collectionCreaturesHeading);
    if (btnFairytaleChorus) {
      const chorusIdleLbl = isExp ? L.explorerChorusBtn : L.btnFairytaleChorus;
      setLabelWithIcon(btnFairytaleChorus, state.collectionChorusPlaying ? L.btnStopChorus : chorusIdleLbl);
    }
    setLabelWithIcon(btnSaveRoute, L.saveRouteBtn);
    setTxt('lblHomeAnchor', L.homeAnchorOpt);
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
    if (btnDeliverPortal) setLabelWithIcon(btnDeliverPortal, isExp ? L.explorerPortalDeliverBtn : L.portalDeliverBtn);
    if (indoorBoundaryBanner && L.indoorBoundaryBannerAria) setAttrIfChanged(indoorBoundaryBanner, 'aria-label', L.indoorBoundaryBannerAria);
    if (indoorBoundaryTitle && L.indoorBoundaryTitle) setTextIfChanged(indoorBoundaryTitle, L.indoorBoundaryTitle);
    if (btnResetCenterNow && L.resetCenterNowBtn) setTextIfChanged(btnResetCenterNow, L.resetCenterNowBtn);
    if (typeof syncStartPromptCard === 'function') syncStartPromptCard();
    if (typeof syncIndoorRoomUI === 'function') syncIndoorRoomUI();
    setTxt('lblCalmMode', L.calmModeOpt);
    setTxt('lblFocusDuck', L.focusDuckOpt);
    setTxt('lblHighContrast', L.highContrastOpt);
    setTxt('lblCviFocus', L.cviFocusOpt);
    setAria('cviFocusCard', L.cviFocusAria);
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
    setTxt('lblLangGroup', L.langGroup);
    setTxt('lblRadiusGroup', L.radiusGroup);
    setTxt('lblRadiusHint', L.radiusHint);
    setTxt('lblRulesGroup', L.rulesGroup);
    setTxt('lblRulesIntro', L.rulesIntro);
    setLabelWithIcon(btnResetScore, L.resetScoreBtn);
    if ($('uiSafety')) $('uiSafety').innerHTML = L.safety;
    setLabelWithIcon(btnStart, state.running ? L.pause : (audioCtx ? L.resume : (isExp ? L.explorerStartBtn : L.start)));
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
    if (startPromptIndoorRadius) {
      setAttrIfChanged(startPromptIndoorRadius, 'aria-valuetext', `${state.indoorRadiusM.toFixed(1)} m`);
    }
    if (startPromptOutdoorRadius) {
      setAttrIfChanged(startPromptOutdoorRadius, 'aria-valuetext', `${state.playRadiusM} m`);
    }
  }

  function formatModeLabel(L) {
    if (state.mode === 'gps') {
      return state.gpsAccuracy !== null ? `${L.modeGps} (±${state.gpsAccuracy}m)` : L.modeGps;
    }
    if (state.mode === 'indoor') {
      return stripTrailingIcon(L.modeIndoor);
    }
    return L.modeSim;
  }

  let lastCreatureListHtml = '';

  function renderUI(nearestOverride, force = true) {
    const L = t();
    const nearest = nearestOverride !== undefined ? nearestOverride : getNearestUnfound();
    const capR = captureRadius();
    const rules = getActiveLevelRules();
    const now = nowPerf();
    const activeR = activePlayRadiusM();

    // Keep radar smooth when visible, and throttle non-critical DOM text updates to ~3.5 Hz for VoiceOver stability,
    // while ALWAYS updating button enabled/disabled transitions immediately on catch-range entry/exit!
    if ((state.showRadar || state.radarPeekActive) && state.activeTab === 'play') drawRadar(nearest);
    if (btnAnnounce && btnAnnounce.disabled !== !state.running) {
      btnAnnounce.disabled = !state.running;
    }
    const portalActive = isHomePortalActive();
    const carriedCount = state.carriedCreatures.length;
    const portalCap = getPortalCarryCapacity();
    const portalEscortFull = portalActive && carriedCount >= portalCap;
    const homeDx = state.parkCenter.x - state.player.x;
    const homeDy = state.parkCenter.y - state.player.y;
    const homeDist = Math.hypot(homeDx, homeDy);
    const atPortal = homeDist <= portalRadiusM();

    const showCviCard = !!state.cviFocus && state.running && state.activeTab === 'play' && !state.quickDrawerOpen && !state.activeRiddle && !state.activeMovement;
    const showPortalBanner = !showCviCard && portalActive && carriedCount > 0 && !state.activeRiddle && !state.activeMovement;
    const portalBannerVisChanged = Boolean(portalBanner && portalBanner.classList.contains('hidden') === showPortalBanner);
    if (portalBannerVisChanged) {
      portalBanner.classList.toggle('hidden', !showPortalBanner);
    }
    const showIndoorBoundaryBanner = !showCviCard && state.mode === 'indoor' && state.running && state.tutorialStep === 0 && !state.activeRiddle && !state.activeMovement && !state.callHomeActive && isPlayerOutsideIndoorBounds();
    const boundaryBannerVisChanged = Boolean(indoorBoundaryBanner && indoorBoundaryBanner.classList.contains('hidden') === showIndoorBoundaryBanner);
    if (boundaryBannerVisChanged) {
      const hadBoundaryFocus = !showIndoorBoundaryBanner && isFocusInside(indoorBoundaryBanner);
      indoorBoundaryBanner.classList.toggle('hidden', !showIndoorBoundaryBanner);
      if (hadBoundaryFocus) restorePlayFocus();
    }

    const nextInteractDisabled = portalEscortFull
      ? (!state.running || !!state.activeRiddle || !!state.activeMovement)
      : (!nearest || !state.running || nearest.dist > capR || !!state.activeRiddle || !!state.activeMovement);
    const interactStateChanged = Boolean(btnInteract && btnInteract.disabled !== nextInteractDisabled);
    if (interactStateChanged) {
      btnInteract.disabled = nextInteractDisabled;
    }
    const cviVisChanged = Boolean(cviFocusCard && cviFocusCard.classList.contains('hidden') === showCviCard);
    if (cviVisChanged) {
      const hadCviFocus = !showCviCard && isFocusInside(cviFocusCard);
      cviFocusCard.classList.toggle('hidden', !showCviCard);
      if (mainPlayCard) mainPlayCard.classList.toggle('hidden', showCviCard);
      if (hadCviFocus) restorePlayFocus();
    } else if (mainPlayCard && mainPlayCard.classList.contains('hidden') !== showCviCard) {
      mainPlayCard.classList.toggle('hidden', showCviCard);
    }
    if (showCviCard) {
      if (btnCviHint && btnCviHint.disabled !== !state.running) btnCviHint.disabled = !state.running;
      if (btnCviAction && btnCviAction.disabled !== nextInteractDisabled) btnCviAction.disabled = nextInteractDisabled;
    }
    const beckonMaxR = Math.max(3.5, activeR * 0.85);
    const nextBeckonDisabled = !nearest || !state.running || nearest.dist <= capR || nearest.dist > beckonMaxR || !!state.activeRiddle || !!state.activeMovement || portalEscortFull;
    if (btnBeckon && btnBeckon.disabled !== nextBeckonDisabled) {
      btnBeckon.disabled = nextBeckonDisabled;
    }
    if (!force && !interactStateChanged && !portalBannerVisChanged && !boundaryBannerVisChanged && !cviVisChanged && now - state.lastUiRenderAt < 280) return;
    state.lastUiRenderAt = now;

    if (showCviCard) {
      const isExp = state.toneStyle === 'explorer';
      if (btnCviHint) setTextIfChanged(btnCviHint, stripTrailingIcon(L.hintBtn));
      if (btnCviAction) {
        const actLbl = portalEscortFull
          ? stripTrailingIcon(isExp ? L.explorerPortalDeliverBtn : L.portalDeliverBtn)
          : (nearest && nearest.dist <= capR ? stripTrailingIcon(L.interactReady(nearest.target.arch.names[state.lang])) : stripTrailingIcon(L.interactWait));
        setTextIfChanged(btnCviAction, actLbl);
      }
      const cviColor = portalEscortFull ? '#fde047' : (nearest ? (nearest.target.arch.color || '#fde047') : '#fde047');
      const cviIcon = portalEscortFull ? '✦' : (nearest ? (nearest.target.arch.icon || '●') : '✦');
      const proxDist = portalEscortFull ? homeDist : (nearest ? nearest.dist : activeR);
      const proxScale = Math.min(1.22, Math.max(0.84, 1.22 - 0.38 * Math.min(1, proxDist / Math.max(2, activeR))));
      if (cviFocusGlyph) {
        setTextIfChanged(cviFocusGlyph, cviIcon);
        if (cviFocusGlyph.style.color !== cviColor) cviFocusGlyph.style.color = cviColor;
      }
      if (cviFocusRing) {
        if (cviFocusRing.style.borderColor !== cviColor) cviFocusRing.style.borderColor = cviColor;
        const nextTf = `scale(${proxScale.toFixed(2)})`;
        if (cviFocusRing.style.transform !== nextTf) cviFocusRing.style.transform = nextTf;
      }
    }

    if (portalBanner && showPortalBanner) {
      const isExp = state.toneStyle === 'explorer';
      const carriedNames = state.carriedCreatures.map((c) => {
        const a = CREATURES.find((x) => x.id === c.id);
        return a ? a.names[state.lang] : c.id;
      }).join(', ');
      const homeRel = relativeAngleDeg(homeDx, homeDy, state.player.heading);
      setLabelWithIcon(portalBannerTitle, isExp ? L.explorerPortalBannerTitle(carriedCount, portalCap) : L.portalBannerTitle(carriedCount, portalCap));
      setTextIfChanged(portalBannerSub, L.portalBannerSub(carriedNames, distancePhrase(homeDist), directionPhrase(homeRel)));
      if (btnDeliverPortal) setLabelWithIcon(btnDeliverPortal, isExp ? L.explorerPortalDeliverBtn : L.portalDeliverBtn);
    }
    if (indoorBoundaryBanner && showIndoorBoundaryBanner) {
      const homeRel = relativeAngleDeg(homeDx, homeDy, state.player.heading);
      if (indoorBoundaryTitle && L.indoorBoundaryTitle) setTextIfChanged(indoorBoundaryTitle, L.indoorBoundaryTitle);
      if (indoorBoundarySub && L.indoorBoundarySub) setTextIfChanged(indoorBoundarySub, L.indoorBoundarySub(directionPhrase(homeRel)));
      if (btnResetCenterNow && L.resetCenterNowBtn) setTextIfChanged(btnResetCenterNow, L.resetCenterNowBtn);
    if (typeof syncStartPromptCard === 'function') syncStartPromptCard();
    if (typeof syncIndoorRoomUI === 'function') syncIndoorRoomUI();
    }

    let rLabel;
    if (state.mode === 'indoor') {
      rLabel = isIndoorRoomActive()
        ? L.indoorRoomModePill(state.indoorRoom.widthM.toFixed(1), state.indoorRoom.lengthM.toFixed(1))
        : `${activeR.toFixed(1)} m`;
    } else {
      const sp = getOutdoorSpawnRange();
      const spTxt = sp.exact ? `${sp.minM} m` : `${sp.minM}–${sp.maxM} m`;
      if (state.outdoorAreaMode === 'linear') {
        rLabel = hasActiveLinearRoute()
          ? `${state.linearRoute.activeRoute.name} (${state.linearRoute.activeRoute.lengthM} m)`
          : `${L.optOutdoorLinear.split(' ')[0]} ${spTxt}`;
      } else if (state.outdoorAreaMode === 'custom' && hasActiveCustomZone()) {
        const m = state.customZone.metrics || state.customZone.activeZone;
        rLabel = `${state.customZone.activeZone.name} ${m.widthM}×${m.heightM} m`;
      }
      else if (state.outdoorAreaMode === 'area') rLabel = `${L.optOutdoorArea.split(' ')[0]} ${spTxt}`;
      else rLabel = `${Math.round(activeR)} m (${spTxt})`;
    }
    const goalTag = (state.mode === 'gps' && state.walkGoalCount > 0) ? ` • ${state.walkGoalProgress}/${state.walkGoalCount}` : '';
    setTextIfChanged(modePill, `${formatModeLabel(L)} • ${rLabel} • ${L.diffShort[state.difficulty]} • L${state.level}${goalTag}`);
    setTextIfChanged(radiusVal, `${state.playRadiusM} m`);
    setTextIfChanged($('lblSpreadInfo'), L.spreadInfo(Math.round(getSpreadProtocol(state.playRadiusM, Math.max(2, rules.maxActive)).minCreatureSep)));

    // Update Level & Score HUD only if shown (or on forced refresh)
    if (state.showHud || force) {
      if (state.ageProfile === 'under6') {
        const crowns = Math.floor((state.starTokens || 0) / 3);
        const inCrown = (state.starTokens || 0) % 3;
        setTextIfChanged(hudLevelBadge, L.starCrownBadge(crowns));
        setTextIfChanged(hudScoreText, L.starTokenLabel(inCrown, crowns));
        hudStreakBadge.classList.add('hidden');
        hudProgressFill.style.width = `${Math.round((inCrown / 3) * 100)}%`;
      } else if (state.ageProfile === 'adult') {
        const avgEffPct = state.om.efficiencies.length
          ? Math.round((state.om.efficiencies.reduce((a, b) => a + b, 0) / state.om.efficiencies.length) * 100)
          : 100;
        const lvlName = L.levelNames[Math.min(state.level - 1, L.levelNames.length - 1)];
        setLabelWithIcon(hudLevelBadge, L.levelLabel(state.level, lvlName));
        setTextIfChanged(hudScoreText, L.adultHudPrecision(avgEffPct, state.catchesTotal));
        if (state.streak >= 2) {
          setLabelWithIcon(hudStreakBadge, L.streakBadge(state.streak));
          hudStreakBadge.classList.remove('hidden');
        } else {
          hudStreakBadge.classList.add('hidden');
        }
        hudProgressFill.style.width = `${Math.max(0, Math.min(100, avgEffPct))}%`;
      } else {
        const lvlName = L.levelNames[Math.min(state.level - 1, L.levelNames.length - 1)];
        setLabelWithIcon(hudLevelBadge, L.levelLabel(state.level, lvlName));
        setTextIfChanged(hudScoreText, L.scoreProgress(state.score, rules.nextPoints));
        if (state.streak >= 2) {
          setLabelWithIcon(hudStreakBadge, L.streakBadge(state.streak));
          hudStreakBadge.classList.remove('hidden');
        } else {
          hudStreakBadge.classList.add('hidden');
        }
        const span = Math.max(1, rules.nextPoints - rules.pointsRequired);
        const pct = Math.max(0, Math.min(100, Math.round(((state.score - rules.pointsRequired) / span) * 100)));
        hudProgressFill.style.width = `${pct}%`;
      }

      hudRuleLine.className = 'level-rule-line';
      if (now < state.hudFlashUntil && state.hudFlashText) {
        setTextIfChanged(hudRuleLine, state.hudFlashText);
        hudRuleLine.classList.add(state.hudFlashType || 'flash');
      } else {
        const respawnNote = state.pendingRespawns.length > 0 ? ` • ${L.respawningBadge}` : '';
        setTextIfChanged(hudRuleLine, `${L.levelRuleSummary(rules)}${respawnNote}`);
      }
    }

    if (state.showStats || force) {
      const h = Math.round(normalizeDeg(state.player.heading));
      setTextIfChanged(statHeading, `${h}° ${cardinalFromDeg(h)}`);

      if (state.tutorialStep > 0) {
        setTextIfChanged($('lblFound'), L.found);
        const foundCount = state.targets.filter((x) => x.found).length;
        setTextIfChanged(statFound, `${foundCount} / ${state.targets.length}`);
      } else {
        setTextIfChanged($('lblFound'), L.caughtLabel);
        setTextIfChanged(statFound, `${state.catchesTotal}`);
      }
    }

    setLabelWithIcon(btnCallHome, state.callHomeActive ? L.callHomeActiveBtn : L.callHomeBtn);
    btnCallHome.classList.toggle('active', !!state.callHomeActive);

    if (portalEscortFull) {
      if (btnAnnounce) setLabelWithIcon(btnAnnounce, L.portalAnnounceBtn);
      if (btnInteract) {
        const dis = !state.running || !!state.activeRiddle || !!state.activeMovement;
        if (btnInteract.disabled !== dis) btnInteract.disabled = dis;
        setLabelWithIcon(btnInteract, atPortal ? L.portalDeliverBtn : L.portalInteractWalkBtn(distancePhrase(homeDist)));
      }
    } else {
      if (btnAnnounce) setLabelWithIcon(btnAnnounce, L.announceBtn);
    }

    if (!portalEscortFull && nearest) {
      const rel = relativeAngleDeg(nearest.dx, nearest.dy, state.player.heading);
      const clock = clockFaceFromRelDeg(rel);
      const name = nearest.target.arch.names[state.lang];
      const distStr = state.mode === 'indoor' ? nearest.dist.toFixed(1) : String(Math.round(nearest.dist));
      if (state.showStats || force) {
        setTextIfChanged(statNearest, state.dirStyle === 'simple'
          ? `${distStr}m • ${directionPhrase(rel)}`
          : `${distStr}m • ${L.oclock(clock)}`);
      }
      const nextDisabled = !state.running || nearest.dist > capR || !!state.activeRiddle || !!state.activeMovement;
      if (btnInteract.disabled !== nextDisabled) btnInteract.disabled = nextDisabled;
      setTextIfChanged(btnInteract, nearest.dist <= capR
        ? (isRiddlesActive() ? L.interactReady(name) : L.interactGreetNoRiddle(name))
        : L.interactFar(state.mode === 'indoor' ? Number(nearest.dist.toFixed(1)) : Math.round(nearest.dist)));
    } else if (!portalEscortFull) {
      if (state.showStats || force) {
        setTextIfChanged(statNearest, state.pendingRespawns.length > 0 ? L.respawningBadge : L.allFoundStat);
      }
      if (!btnInteract.disabled) btnInteract.disabled = true;
      setTextIfChanged(btnInteract, state.pendingRespawns.length > 0 ? L.respawningBadge : L.allFoundBtn);
    }

    if (state.showCreatures || force) {
      const creatureHtml = state.targets.map((tg) => {
        const rawDist = Math.hypot(tg.x - state.player.x, tg.y - state.player.y);
        const dist = state.mode === 'indoor' ? rawDist.toFixed(1) : Math.round(rawDist);
        const cls = 'creature-pill' + (tg.found ? ' found' : nearest && nearest.target === tg ? ' nearest' : '');
        let badgeClass = tg.found ? 'found' : '';
        let badgeText = tg.found ? L.badgeFound : `${dist}m`;
        if (!tg.found && state.tutorialStep === 0 && !tg.noTimeout && !rules.calmMode && rules.level >= 2) {
          const rem = Math.ceil((tg.timeLimitSec || 0) - (tg.elapsedSec || 0));
          if (rem <= 0) {
            badgeClass = 'urgent';
            badgeText = `${dist}m • ${L.overtimeBadge}`;
          } else {
            if (rem <= 6) badgeClass = 'urgent';
            else if (rem <= 12) badgeClass = 'warn';
            badgeText = `${dist}m • ${rem}s ⏱`;
          }
        }
        return `<div class="${cls}"><span>${tg.arch.names[state.lang]} <span aria-hidden="true">${tg.arch.icon || '●'}</span></span><span class="badge ${badgeClass}">${badgeText}</span></div>`;
      }).join('');
      if (creatureHtml !== lastCreatureListHtml) {
        lastCreatureListHtml = creatureHtml;
        creatureList.innerHTML = creatureHtml;
      }
    }
  }

  function drawRadar(nearest) {
    const w = radarCanvas.width;
    const h = radarCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const activeR = activePlayRadiusM();
    const maxRangeM = activeR * 1.1;
    const scale = (w * 0.44) / maxRangeM;
    const now = performance.now();

    radarCtx.clearRect(0, 0, w, h);

    // Scaled range rings centered on player (25%, 50%, 75%, 100% of play radius)
    radarCtx.strokeStyle = '#1e293b';
    radarCtx.lineWidth = 1;
    [0.25, 0.5, 0.75, 1.0].forEach((frac) => {
      const r = activeR * frac;
      radarCtx.beginPath();
      radarCtx.arc(cx, cy, r * scale, 0, Math.PI * 2);
      radarCtx.stroke();
    });

    // OpenStreetMap parks, paths & hazard outlines (outdoor)
    if (state.mode !== 'indoor' && state.osm && state.osm.active && state.osm.mode !== 'off') {
      const toRx = (wx) => cx + (wx - state.player.x) * scale;
      const toRy = (wy) => cy - (wy - state.player.y) * scale;
      const drawPoly = (poly, fill, stroke) => {
        if (!poly || poly.length < 3) return;
        radarCtx.beginPath();
        radarCtx.moveTo(toRx(poly[0].x), toRy(poly[0].y));
        for (let i = 1; i < poly.length; i++) radarCtx.lineTo(toRx(poly[i].x), toRy(poly[i].y));
        radarCtx.closePath();
        if (fill) { radarCtx.fillStyle = fill; radarCtx.fill(); }
        if (stroke) { radarCtx.strokeStyle = stroke; radarCtx.lineWidth = 1; radarCtx.stroke(); }
      };
      const drawLine = (line, stroke, width = 1.5, dash = []) => {
        if (!line || line.length < 2) return;
        radarCtx.save();
        radarCtx.setLineDash(dash);
        radarCtx.strokeStyle = stroke;
        radarCtx.lineWidth = width;
        radarCtx.beginPath();
        radarCtx.moveTo(toRx(line[0].x), toRy(line[0].y));
        for (let i = 1; i < line.length; i++) radarCtx.lineTo(toRx(line[i].x), toRy(line[i].y));
        radarCtx.stroke();
        radarCtx.restore();
      };
      state.osm.parks.forEach((p) => drawPoly(p, 'rgba(34, 197, 94, 0.14)', 'rgba(34, 197, 94, 0.35)'));
      state.osm.hazards.forEach((hz) => drawPoly(hz, 'rgba(239, 68, 68, 0.20)', 'rgba(239, 68, 68, 0.45)'));
      state.osm.paths.forEach((ln) => drawLine(ln, 'rgba(203, 213, 225, 0.55)', 1.5, [3, 3]));
      state.osm.streetLines.forEach((ln) => drawLine(ln, 'rgba(248, 113, 113, 0.72)', 2.0, []));
      if (state.osm.avoidStairs) {
        state.osm.stairPaths.forEach((ln) => drawLine(ln, 'rgba(245, 158, 11, 0.85)', 2.2, [2, 2]));
      }
    }

    // User-defined Safe Spots with custom radii
    if (state.safeSpots && state.safeSpots.length > 0) {
      state.safeSpots.forEach((sp) => {
        const sx = cx + (sp.x - state.player.x) * scale;
        const sy = cy - (sp.y - state.player.y) * scale;
        const sr = Math.max(4, sp.radius * scale);
        radarCtx.save();
        radarCtx.fillStyle = 'rgba(56, 189, 248, 0.12)';
        radarCtx.strokeStyle = '#38bdf8';
        radarCtx.lineWidth = 1.5;
        radarCtx.setLineDash([4, 4]);
        radarCtx.beginPath();
        radarCtx.arc(sx, sy, sr, 0, Math.PI * 2);
        radarCtx.fill();
        radarCtx.stroke();
        radarCtx.setLineDash([]);
        radarCtx.fillStyle = '#bae6fd';
        radarCtx.font = '10px system-ui';
        radarCtx.textAlign = 'center';
        radarCtx.fillText(sp.name, sx, sy - sr - 4);
        radarCtx.restore();
      });
    }

    // Recorded Linear Trail Route outline + turn waypoints (when in Linear Mode)
    if (state.mode !== 'indoor' && state.outdoorAreaMode === 'linear' && (hasActiveLinearRoute() || (state.linearRoute && state.linearRoute.recording && state.linearRoute.draftPoints.length >= 2))) {
      const isDraftLr = state.linearRoute.recording && state.linearRoute.draftPoints.length >= 2;
      const refOrig = state.gpsOrigin || state.linearRoute.draftPoints[0] || (state.linearRoute.activeRoute && state.linearRoute.activeRoute.points[0]);
      const lrPts = isDraftLr
        ? state.linearRoute.draftPoints.map((p) => gpsToMeters(p.lat, p.lon, refOrig))
        : state.linearRoute.localLine;
      if (lrPts && lrPts.length >= 2) {
        radarCtx.save();
        radarCtx.strokeStyle = isDraftLr ? '#fbbf24' : '#a78bfa';
        radarCtx.lineWidth = 2.5;
        radarCtx.setLineDash(isDraftLr ? [6, 4] : []);
        radarCtx.beginPath();
        radarCtx.moveTo(cx + (lrPts[0].x - state.player.x) * scale, cy - (lrPts[0].y - state.player.y) * scale);
        for (let i = 1; i < lrPts.length; i++) {
          radarCtx.lineTo(cx + (lrPts[i].x - state.player.x) * scale, cy - (lrPts[i].y - state.player.y) * scale);
        }
        radarCtx.stroke();
        radarCtx.setLineDash([]);
        lrPts.forEach((pt, idx) => {
          const px = cx + (pt.x - state.player.x) * scale;
          const py = cy - (pt.y - state.player.y) * scale;
          radarCtx.fillStyle = isDraftLr ? '#fbbf24' : '#c4b5fd';
          radarCtx.beginPath();
          radarCtx.arc(px, py, 3.2, 0, Math.PI * 2);
          radarCtx.fill();
          radarCtx.font = 'bold 9px system-ui';
          radarCtx.textAlign = 'center';
          radarCtx.fillText(String(idx + 1), px, py - 6);
        });
        radarCtx.restore();
      }
    }

    // True park boundary & Home-Base Anchor marker centered at parkCenter
    const homePx = cx + (state.parkCenter.x - state.player.x) * scale;
    const homePy = cy - (state.parkCenter.y - state.player.y) * scale;
    const drawCustomPoly = state.mode !== 'indoor' && state.outdoorAreaMode === 'custom' && (hasActiveCustomZone() || (state.customZone && state.customZone.draftCorners.length >= 2));
    if (drawCustomPoly) {
      const isDraft = state.customZone.phase === 'recording' && state.customZone.draftCorners.length >= 2;
      const refOrig = state.gpsOrigin || state.customZone.draftCorners[0] || (state.customZone.activeZone && state.customZone.activeZone.home);
      const pts = isDraft
        ? state.customZone.draftCorners.map((c) => gpsToMeters(c.lat, c.lon, refOrig))
        : state.customZone.localPoly;
      if (pts && pts.length >= 2) {
        radarCtx.save();
        radarCtx.strokeStyle = isDraft ? '#fbbf24' : '#34d399';
        radarCtx.fillStyle = isDraft ? 'rgba(251, 191, 36, 0.10)' : 'rgba(52, 211, 153, 0.14)';
        radarCtx.lineWidth = 2;
        radarCtx.setLineDash([6, 4]);
        radarCtx.beginPath();
        radarCtx.moveTo(cx + (pts[0].x - state.player.x) * scale, cy - (pts[0].y - state.player.y) * scale);
        for (let i = 1; i < pts.length; i++) {
          radarCtx.lineTo(cx + (pts[i].x - state.player.x) * scale, cy - (pts[i].y - state.player.y) * scale);
        }
        if (!isDraft && pts.length >= 3) {
          radarCtx.closePath();
          radarCtx.fill();
        }
        radarCtx.stroke();
        radarCtx.setLineDash([]);
        pts.forEach((pt, idx) => {
          const px = cx + (pt.x - state.player.x) * scale;
          const py = cy - (pt.y - state.player.y) * scale;
          radarCtx.fillStyle = isDraft ? '#fbbf24' : '#34d399';
          radarCtx.beginPath();
          radarCtx.arc(px, py, 3.5, 0, Math.PI * 2);
          radarCtx.fill();
          radarCtx.font = 'bold 9px system-ui';
          radarCtx.textAlign = 'center';
          radarCtx.fillText(String(idx + 1), px, py - 6);
        });
        radarCtx.restore();
      }
    } else {
      radarCtx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
      radarCtx.setLineDash([5, 5]);
      radarCtx.beginPath();
      radarCtx.arc(homePx, homePy, activeR * scale, 0, Math.PI * 2);
      radarCtx.stroke();
      radarCtx.setLineDash([]);
    }

    if (isHomePortalActive()) {
      const carrying = state.carriedCreatures.length > 0;
      const pR = Math.max(8, portalRadiusM() * scale);
      const pulse = carrying ? (0.55 + 0.35 * Math.sin(now / 260)) : 0.35;
      radarCtx.save();
      radarCtx.fillStyle = `rgba(251, 191, 36, ${carrying ? 0.24 : 0.12})`;
      radarCtx.strokeStyle = `rgba(251, 191, 36, ${pulse})`;
      radarCtx.lineWidth = carrying ? 2.5 : 1.5;
      radarCtx.beginPath();
      radarCtx.arc(homePx, homePy, pR, 0, Math.PI * 2);
      radarCtx.fill();
      radarCtx.stroke();
      radarCtx.fillStyle = '#fde68a';
      radarCtx.font = 'bold 13px system-ui';
      radarCtx.textAlign = 'center';
      radarCtx.fillText('✦', homePx, homePy + 5);
      radarCtx.restore();
    } else if (chkHomeAnchor.checked) {
      radarCtx.fillStyle = '#38bdf8';
      radarCtx.font = 'bold 14px system-ui';
      radarCtx.textAlign = 'center';
      radarCtx.fillText('⌂', homePx, homePy + 5);
    }

    // Outer play-radius ring label
    radarCtx.fillStyle = '#475569';
    radarCtx.font = '10px system-ui';
    radarCtx.textAlign = 'left';
    radarCtx.fillText(`${state.mode === 'indoor' ? activeR.toFixed(1) : Math.round(activeR)}m`, cx + activeR * scale - 26, cy - 6);

    // Capture ring
    radarCtx.strokeStyle = 'rgba(34, 197, 94, 0.4)';
    radarCtx.setLineDash([4, 4]);
    radarCtx.beginPath();
    radarCtx.arc(cx, cy, captureRadius() * scale, 0, Math.PI * 2);
    radarCtx.stroke();
    radarCtx.setLineDash([]);

    // Compass cardinals
    const c = t().cardinals;
    radarCtx.fillStyle = '#64748b';
    radarCtx.font = 'bold 12px system-ui';
    radarCtx.textAlign = 'center';
    radarCtx.fillText(c[0], cx, 15);
    radarCtx.fillText(c[4], cx, h - 5);
    radarCtx.fillText(c[2], w - 12, cy + 4);
    radarCtx.fillText(c[6], 12, cy + 4);

    // Player facing cone
    const headRad = ((state.player.heading - 90) * Math.PI) / 180;
    const coneHalf = (15 * Math.PI) / 180;
    radarCtx.fillStyle = 'rgba(56, 189, 248, 0.16)';
    radarCtx.beginPath();
    radarCtx.moveTo(cx, cy);
    radarCtx.arc(cx, cy, maxRangeM * scale, headRad - coneHalf, headRad + coneHalf);
    radarCtx.closePath();
    radarCtx.fill();

    // Creatures + expanding acoustic ripple waves + short-name labels
    const rulesNow = getActiveLevelRules();
    state.targets.forEach((tg) => {
      const px = cx + (tg.x - state.player.x) * scale;
      const py = cy - (tg.y - state.player.y) * scale;

      if (!tg.found && tg.lastRippleAt && now - tg.lastRippleAt < 1100) {
        const p = (now - tg.lastRippleAt) / 1100;
        const ripR = 8 + p * 26;
        radarCtx.save();
        radarCtx.globalAlpha = 0.75 * (1 - p);
        radarCtx.strokeStyle = tg.arch.color;
        radarCtx.lineWidth = 2;
        radarCtx.beginPath();
        radarCtx.arc(px, py, ripR, 0, Math.PI * 2);
        radarCtx.stroke();
        radarCtx.restore();
      }

      radarCtx.beginPath();
      radarCtx.arc(px, py, tg.found ? 6 : 11, 0, Math.PI * 2);
      radarCtx.fillStyle = tg.found ? '#334155' : tg.arch.color;
      radarCtx.fill();
      if (nearest && nearest.target === tg && !tg.found) {
        radarCtx.strokeStyle = '#ffffff';
        radarCtx.lineWidth = 2.5;
        radarCtx.stroke();
      }

      if (!tg.found && tg.arch.icon) {
        radarCtx.font = '13px system-ui';
        radarCtx.textAlign = 'center';
        radarCtx.fillText(tg.arch.icon, px, py + 4.5);
      }

      if (!tg.found && state.tutorialStep === 0 && !tg.noTimeout && !rulesNow.calmMode && rulesNow.level >= 2 && tg.timeLimitSec > 0) {
        const remFrac = Math.max(0, 1 - (tg.elapsedSec || 0) / tg.timeLimitSec);
        radarCtx.beginPath();
        radarCtx.arc(px, py, 14, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * remFrac);
        radarCtx.strokeStyle = remFrac > 0.4 ? '#4ade80' : remFrac > 0.2 ? '#f59e0b' : '#ef4444';
        radarCtx.lineWidth = 2.5;
        radarCtx.stroke();
        if (remFrac <= 0.2) {
          // Non-color shape diamond outline for colorblind/low-vision urgent cue
          radarCtx.save();
          radarCtx.translate(px, py);
          radarCtx.rotate(Math.PI / 4);
          radarCtx.strokeStyle = '#fde047';
          radarCtx.lineWidth = 1.8;
          radarCtx.strokeRect(-13, -13, 26, 26);
          radarCtx.restore();
        }
      }

      if (!tg.found) {
        radarCtx.fillStyle = '#e2e8f0';
        radarCtx.font = 'bold 11px system-ui';
        radarCtx.textAlign = 'center';
        radarCtx.fillText(tg.arch.names[state.lang].split(/[\s-]/)[0], px, py - 16);
      }
    });

    // Player dot + arrow
    radarCtx.fillStyle = '#38bdf8';
    radarCtx.beginPath();
    radarCtx.arc(cx, cy, 6, 0, Math.PI * 2);
    radarCtx.fill();
    radarCtx.strokeStyle = '#ffffff';
    radarCtx.lineWidth = 2.5;
    radarCtx.beginPath();
    radarCtx.moveTo(cx, cy);
    radarCtx.lineTo(cx + Math.cos(headRad) * 18, cy + Math.sin(headRad) * 18);
    radarCtx.stroke();
  }

  // =========================================================================
  // 10. Simulator, GPS & Settings Controls
  // =========================================================================
  function dismissLevelBanner() {
    if (state.levelBannerOpen || (victoryCard && !victoryCard.classList.contains('hidden'))) {
      const hadFocus = isFocusInside(victoryCard);
      state.levelBannerOpen = false;
      if (victoryCard) victoryCard.classList.add('hidden');
      if (hadFocus) restorePlayFocus();
    }
  }

  function moveSim(dirSign) {
    const allowIndoorFallback = state.mode === 'indoor' && !!state.indoorFallbackControls;
    if (state.mode !== 'sim' && !allowIndoorFallback) return;
    dismissLevelBanner();
    const prevX = state.player.x;
    const prevY = state.player.y;
    const unitStep = allowIndoorFallback ? (state.strideM || 0.55) : simStepMeters();
    const step = unitStep * dirSign;
    const rad = (state.player.heading * Math.PI) / 180;
    state.player.x += Math.sin(rad) * step;
    state.player.y += Math.cos(rad) * step;
    recordPlayerMovement(prevX, prevY, state.player.x, state.player.y);
    playFootstepSound();
    tick();
  }

  function turnSim(deltaDeg) {
    const allowIndoorFallback = state.mode === 'indoor' && !!state.indoorFallbackControls;
    if (state.mode !== 'sim' && !allowIndoorFallback) return;
    dismissLevelBanner();
    state.player.heading = normalizeDeg(state.player.heading + deltaDeg);
    playCompassTick();
    tick();
  }

  function calibrateHeadingForward() {
    if (state.mode === 'gps') {
      state.headingOffsetDeg = state.lastRawCompassDeg || 0;
      state.player.heading = 0;
    } else if (state.mode === 'indoor') {
      state.indoorOriginDeg = state.lastRawCompassDeg || 0;
      state.player.heading = 0;
      if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.headingDeg = 0;
    } else {
      state.player.heading = 0;
    }
    speakSystem(t().msgCalibrated, true, ['cal_done']);
    tick();
  }

  function toggleCallHome() {
    initAudio();
    state.callHomeActive = !state.callHomeActive;
    state.lastTickAt = nowPerf();
    if (state.callHomeActive) {
      const hdx = state.parkCenter.x - state.player.x;
      const hdy = state.parkCenter.y - state.player.y;
      const dist = Math.max(0, Math.round(Math.hypot(hdx, hdy)));
      const rel = relativeAngleDeg(hdx, hdy, state.player.heading);
      speakSystem(t().msgCallHomeOn(directionPhrase(rel), dist), true, ['home_beacon', directionSysKey(rel)]);
    } else {
      speakSystem(t().msgCallHomeOff, true);
    }
    renderUI();
    updateMediaMetadata(true);
  }

  // =========================================================================
  // Headset Media Controls Protocol (MediaSession + Silent WAV Anchor from engine/spatial-audio.js)
  // =========================================================================
  const MEDIA_ANCHOR_DURATION_SEC = 12;

  function hasMediaSessionApi() {
    return typeof navigator !== 'undefined' && navigator.mediaSession && typeof navigator.mediaSession.setActionHandler === 'function';
  }

  function syncMediaSessionHandlers(forceClear = false) {
    if (!hasMediaSessionApi()) return;
    const ms = navigator.mediaSession;
    const setSafe = (action, fn) => {
      try { ms.setActionHandler(action, fn); } catch (_) {}
    };
    if (forceClear || state.headsetMode === 'off') {
      setSafe('play', null);
      setSafe('pause', null);
      setSafe('nexttrack', null);
      setSafe('previoustrack', null);
      setSafe('seekforward', null);
      setSafe('seekbackward', null);
      setSafe('stop', null);
      return;
    }
    setSafe('pause', () => handleHeadsetAction('single', 'pause'));
    setSafe('play', () => handleHeadsetAction('single', 'play'));
    setSafe('nexttrack', () => handleHeadsetAction('double', 'nexttrack'));
    setSafe('previoustrack', () => handleHeadsetAction('triple', 'previoustrack'));
    // Fallback for Bluetooth headsets that emit seek events instead of track skip
    setSafe('seekforward', () => handleHeadsetAction('double', 'seekforward'));
    setSafe('seekbackward', () => handleHeadsetAction('triple', 'seekbackward'));
    setSafe('stop', () => { if (state.running) setGameRunning(false, true); });
  }

  let mediaAnchorRetryTimer = null;
  function reassertMediaAnchor() {
    if (mediaAnchor) {
      if (!mediaAnchor.src) {
        const uri = buildSilentWavDataUri();
        if (uri) mediaAnchor.src = uri;
      }
      mediaAnchor.loop = true;
      mediaAnchor.volume = 0.05;
      mediaAnchor.muted = false;
      if (typeof mediaAnchor.play === 'function') {
        try {
          const p = mediaAnchor.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (_) {}
      }
      // iOS Safari pauses <audio> right before firing the MediaSession pause callback; retry once 120ms later
      if (mediaAnchorRetryTimer) clearTimeout(mediaAnchorRetryTimer);
      if ((state.running || isOutdoorRecordingActive()) && state.headsetMode === 'handsfree') {
        mediaAnchorRetryTimer = setTimeout(() => {
          mediaAnchorRetryTimer = null;
          if ((state.running || isOutdoorRecordingActive()) && state.headsetMode === 'handsfree' && mediaAnchor && mediaAnchor.paused && typeof mediaAnchor.play === 'function') {
            try {
              const p2 = mediaAnchor.play();
              if (p2 && typeof p2.catch === 'function') p2.catch(() => {});
            } catch (_) {}
          }
        }, 120);
      }
    }
    if (hasMediaSessionApi()) {
      try { navigator.mediaSession.playbackState = 'playing'; } catch (_) {}
      if (typeof navigator.mediaSession.setPositionState === 'function') {
        try {
          navigator.mediaSession.setPositionState({ duration: MEDIA_ANCHOR_DURATION_SEC, playbackRate: 1, position: 1 });
        } catch (_) {}
      }
    }
  }

  function startMediaAnchor() {
    if (state.headsetMode === 'off') {
      stopMediaAnchor(false);
      return;
    }
    reassertMediaAnchor();
    syncMediaSessionHandlers(false);
    updateMediaMetadata(true);
  }

  function stopMediaAnchor(keepHandlers = false) {
    if (mediaAnchorRetryTimer) {
      clearTimeout(mediaAnchorRetryTimer);
      mediaAnchorRetryTimer = null;
    }
    if (mediaAnchor && typeof mediaAnchor.pause === 'function') {
      try { mediaAnchor.pause(); } catch (_) {}
    }
    if (hasMediaSessionApi()) {
      try {
        navigator.mediaSession.playbackState = (keepHandlers && state.headsetMode !== 'off') ? 'paused' : 'none';
      } catch (_) {}
    }
    if (!keepHandlers || state.headsetMode === 'off') {
      syncMediaSessionHandlers(true);
    }
  }

  function updateMediaMetadata(force = false) {
    if (state.headsetMode === 'off' || !hasMediaSessionApi() || typeof MediaMetadata !== 'function') return;
    const now = nowPerf();
    if (!force && now - state.lastMediaMetaAt < 2000) return;
    state.lastMediaMetaAt = now;

    const L = t();
    const cfg = getLevelConfig(state.level);
    const artist = L.headsetMetaStatus(state.level, state.score, cfg.nextPoints);
    let title = L.title;

    if (state.callHomeActive) {
      const hdx = state.parkCenter.x - state.player.x;
      const hdy = state.parkCenter.y - state.player.y;
      const dist = Math.max(0, Math.round(Math.hypot(hdx, hdy)));
      const rel = relativeAngleDeg(hdx, hdy, state.player.heading);
      title = L.headsetMetaCallHome(dist, directionPhrase(rel));
    } else if (state.activeMovement) {
      const mv = state.activeMovement;
      const promptText = (mv.challenge.langs && mv.challenge.langs[state.lang]) || mv.challenge.langs.en;
      title = L.headsetMetaMovement(mv.progress, mv.challenge.targetCount, promptText);
    } else if (state.activeRiddle) {
      const sel = state.activeRiddle.selectedIdx || 0;
      title = L.headsetMetaRiddle(sel + 1, state.activeRiddle.riddle.choices[sel] || '');
    } else if (isPortalDeliveryPending()) {
      const hdx = state.parkCenter.x - state.player.x;
      const hdy = state.parkCenter.y - state.player.y;
      const dist = Math.max(0, Math.round(Math.hypot(hdx, hdy)));
      const rel = relativeAngleDeg(hdx, hdy, state.player.heading);
      title = L.headsetMetaPortal(state.carriedCreatures.length, getPortalCarryCapacity(), dist, directionPhrase(rel));
    } else {
      const nearest = getNearestUnfound();
      if (nearest) {
        const rel = relativeAngleDeg(nearest.dx, nearest.dy, state.player.heading);
        title = L.headsetMetaExploring(
          nearest.target.arch.icon || '',
          nearest.target.arch.names[state.lang],
          Math.max(1, Math.round(nearest.dist)),
          directionPhrase(rel)
        );
      }
    }

    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title, artist, album: L.title });
    } catch (_) {}
  }

  function speakSingleRiddleChoice(riddle, selIdx) {
    if (!riddle || chkSrMode.checked || !chkSpeech.checked) return;
    stopAllVoice();
    if (riddle.isSoundMatch && Array.isArray(riddle.choiceIds) && riddle.choiceIds[selIdx]) {
      playSysClipQueue([`num_${selIdx + 1}`, `name_${riddle.choiceIds[selIdx]}`]);
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && hasNativeSpeechVoice(t().locale)) {
      try {
        const utt = new SpeechSynthesisUtterance(`${selIdx + 1}. ${riddle.choices[selIdx]}`);
        utt.lang = t().locale;
        utt.rate = 1.0;
        window.speechSynthesis.speak(utt);
        return;
      } catch (_) {}
    }
    playSysClipQueue([`num_${selIdx + 1}`]);
  }

  function handleHeadsetAction(gesture, sourceAction = 'media') {
    if (state.headsetMode === 'off') return false;
    if (audioCtx && audioCtx.state === 'interrupted') return false;

    // Keep OS media session playing during hands-free single-click pauses (before any early lockout return)
    if (state.running && state.headsetMode === 'handsfree' && sourceAction === 'pause') {
      reassertMediaAnchor();
    }
    if (state.settingsOpen || state.collectionOpen) return false;

    const now = nowPerf();
    if (now - state.lastHeadsetActionAt < 450) return false;
    state.lastHeadsetActionAt = now;

    // Hands-free eyes-free corner, Home Base & Linear Route waypoint marking!
    if (state.customZone && state.customZone.phase === 'recording' && gesture === 'single') {
      return markCustomZoneCorner();
    }
    if (state.customZone && state.customZone.phase === 'choose_home' && gesture === 'single') {
      return finalizeCustomZoneHome('here');
    }
    if (state.linearRoute && state.linearRoute.recording && gesture === 'single') {
      return markLinearRoutePoint(true);
    }

    if (!state.running) {
      if (gesture === 'single' && (state.headsetMode === 'pausesafe' || sourceAction === 'play' || sourceAction === 'key')) {
        setGameRunning(true, true);
        return true;
      }
      return false;
    }

    if (state.headsetMode === 'pausesafe' && gesture === 'single') {
      playHeadsetAck('beacon');
      setGameRunning(false, true);
      return true;
    }

    const cmd = state.headsetMode === 'handsfree'
      ? (gesture === 'single' ? 'primary' : gesture === 'double' ? 'secondary' : 'tertiary')
      : (gesture === 'double' ? 'primary' : gesture === 'triple' ? 'secondary' : null);
    if (!cmd) return false;

    if (state.levelBannerOpen) dismissLevelBanner();

    if (state.callHomeActive) {
      if (cmd === 'primary' || cmd === 'tertiary') {
        playHeadsetAck('beacon');
        toggleCallHome();
        return true;
      }
      if (cmd === 'secondary') {
        playHeadsetAck('step');
        const hdx = state.parkCenter.x - state.player.x;
        const hdy = state.parkCenter.y - state.player.y;
        const dist = Math.max(0, Math.round(Math.hypot(hdx, hdy)));
        const rel = relativeAngleDeg(hdx, hdy, state.player.heading);
        speakSystem(t().msgCallHomeHint(directionPhrase(rel), dist), true, ['home_beacon', directionSysKey(rel)]);
        return true;
      }
    }

    if (state.activeMovement) {
      if (cmd === 'primary') {
        if (now - state.movementOpenedAt < 1200) return false;
        playHeadsetAck('step');
        playActiveMovementAudio(true);
        return true;
      }
      if (cmd === 'secondary') {
        const mv = state.activeMovement;
        playHeadsetAck('step');
        if (mv.hintsUsed < mv.maxHints) {
          mv.hintsUsed++;
          renderMovementCard();
          playMovementHintClip(getStallHintId(mv));
        } else {
          playActiveMovementAudio(true);
        }
        return true;
      }
      if (cmd === 'tertiary') {
        playHeadsetAck('confirm');
        recordMovementAction(state.activeMovement.challenge.action, true);
        return true;
      }
    }

    if (state.activeRiddle) {
      if (cmd === 'primary') {
        // 1200 ms lockout prevents a child's extra catch click from accidentally submitting choice #1
        if (now - state.riddleOpenedAt < 1200) return false;
        playHeadsetAck('confirm');
        submitRiddleAnswer(state.activeRiddle.selectedIdx);
        updateMediaMetadata(true);
        return true;
      }
      if (cmd === 'secondary') {
        playHeadsetAck('step');
        highlightRiddleChoice(state.activeRiddle.selectedIdx + 1, true);
        speakSingleRiddleChoice(state.activeRiddle.riddle, state.activeRiddle.selectedIdx);
        return true;
      }
      if (cmd === 'tertiary') {
        playHeadsetAck('step');
        playActiveRiddleAudio();
        return true;
      }
    }

    if (cmd === 'primary') {
      playHeadsetAck('confirm');
      interactWithNearest();
      updateMediaMetadata(true);
      return true;
    }
    if (cmd === 'secondary') {
      playHeadsetAck('step');
      announceNearest();
      return true;
    }
    if (cmd === 'tertiary') {
      playHeadsetAck('beacon');
      toggleCallHome();
      return true;
    }
    return false;
  }

  async function requestWakeLock() {
    if (!('wakeLock' in navigator)) return;
    try {
      if (!state.wakeLock) {
        state.wakeLock = await navigator.wakeLock.request('screen');
        state.wakeLock.addEventListener('release', () => { state.wakeLock = null; });
      }
    } catch (_) {}
  }

  async function releaseWakeLock() {
    if (state.wakeLock) {
      try { await state.wakeLock.release(); } catch (_) {}
      state.wakeLock = null;
    }
  }

  function recoverForegroundSession() {
    if (!document.hidden && (state.running || isOutdoorRecordingActive())) {
      ensureAudioRunning();
      requestWakeLock();
      if (state.headsetMode !== 'off') startMediaAnchor();
    }
  }
  document.addEventListener('visibilitychange', recoverForegroundSession);
  window.addEventListener('focus', recoverForegroundSession);
  window.addEventListener('pageshow', recoverForegroundSession);

  async function requestMotionPermissions() {
    // Skip redundant iOS permission awaits once granted in this session so user gestures stay synchronous for Web Audio
    if (
      !(DEV_SIM_ENABLED && (devSim.permissions.motion !== null || devSim.permissions.orientation !== null)) &&
      state.permissions.motion === 'granted' &&
      state.permissions.orientation === 'granted'
    ) {
      return { orientation: 'granted', motion: 'granted' };
    }
    // Sequential iOS-safe permission flow: Motion & Orientation share a single iOS system dialog;
    // calling both concurrently in Promise.all can cause Safari to reject the second request.
    let motion = 'granted';
    let orientation = 'granted';

    if (DEV_SIM_ENABLED && devSim.permissions.motion !== null) {
      motion = devSim.permissions.motion;
    } else if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      try {
        motion = (await DeviceMotionEvent.requestPermission()) || 'denied';
      } catch (_) {
        motion = 'denied';
      }
    } else if (typeof DeviceMotionEvent === 'undefined') {
      motion = 'unsupported';
    }

    if (DEV_SIM_ENABLED && devSim.permissions.orientation !== null) {
      orientation = devSim.permissions.orientation;
    } else if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      if (motion === 'denied') {
        orientation = 'denied';
      } else {
        try {
          orientation = (await DeviceOrientationEvent.requestPermission()) || 'denied';
        } catch (_) {
          // If DeviceMotionEvent already succeeded, iOS has already granted the shared Motion & Orientation permission.
          orientation = motion === 'granted' ? 'granted' : 'denied';
        }
      }
    } else if (typeof DeviceOrientationEvent === 'undefined') {
      orientation = 'unsupported';
    }

    state.permissions.orientation = orientation;
    state.permissions.motion = motion;
    return { orientation, motion };
  }

  function attachIndoorOrientationListeners() {
    // Always re-attach BOTH orientation and motion listeners after iOS permission grants so Safari starts streaming events.
    window.removeEventListener('deviceorientationabsolute', handleOrientation, true);
    window.removeEventListener('deviceorientation', handleOrientation, true);
    window.addEventListener('deviceorientationabsolute', handleOrientation, true);
    window.addEventListener('deviceorientation', handleOrientation, true);
    if (typeof handleDeviceMotionEvent === 'function') {
      window.removeEventListener('devicemotion', handleDeviceMotionEvent);
      window.addEventListener('devicemotion', handleDeviceMotionEvent);
    }
  }

  function handleOrientation(ev) {
    if (DEV_SIM_ENABLED && devSim.sensorsUnavailable) return;
    if (state.mode !== 'gps' && state.mode !== 'indoor') return;
    let rawHeading = null;
    const isAbsEvent = ev.type === 'deviceorientationabsolute' || ev.absolute === true;
    const screenAngle = (window.screen && window.screen.orientation && window.screen.orientation.angle) || window.orientation || 0;

    if (state.mode === 'indoor' && state.indoorHeadingMode === 'gyro') {
      // Explicit 3D Gyro mode: if DeviceMotionEvent rotationRate is actively streaming, let it drive heading.
      if (typeof indoorPdr !== 'undefined' && indoorPdr && indoorPdr.hasGyro && !ev._forceSimGyro) {
        if (typeof ev.webkitCompassHeading === 'number' && Number.isFinite(ev.webkitCompassHeading)) {
          state.lastRawCompassDeg = normalizeDeg(ev.webkitCompassHeading);
        } else if (typeof ev.alpha === 'number' && Number.isFinite(ev.alpha)) {
          state.lastRawCompassDeg = normalizeDeg(360 - ev.alpha + screenAngle);
        }
        return;
      }
      if (typeof ev.webkitCompassHeading === 'number' && Number.isFinite(ev.webkitCompassHeading)) {
        rawHeading = ev.webkitCompassHeading;
      } else if (typeof ev.alpha === 'number' && Number.isFinite(ev.alpha)) {
        rawHeading = 360 - ev.alpha + screenAngle;
      }
    } else if (typeof ev.webkitCompassHeading === 'number' && Number.isFinite(ev.webkitCompassHeading)) {
      // iOS Safari hardware-fused CoreMotion compass heading (tilt-compensated, zero drift, clockwise positive)
      state.hasAbsoluteCompass = true;
      rawHeading = ev.webkitCompassHeading;
    } else if (isAbsEvent && typeof ev.alpha === 'number' && Number.isFinite(ev.alpha)) {
      // Android Chrome absolute magnetic heading (adjust for landscape/portrait rotation)
      state.hasAbsoluteCompass = true;
      rawHeading = 360 - ev.alpha + screenAngle;
    } else if (!state.hasAbsoluteCompass && typeof ev.alpha === 'number' && Number.isFinite(ev.alpha)) {
      // Relative orientation fallback
      rawHeading = 360 - ev.alpha + screenAngle;
    }

    if (rawHeading !== null) {
      const now = nowPerf();
      const prevRaw = state.lastRawCompassDeg;
      const prevAt = state.lastOrientationAt || 0;
      state.lastRawCompassDeg = normalizeDeg(rawHeading);
      state.hasOrientationHeading = true;
      state.lastOrientationAt = now;

      if (prevRaw !== null && prevAt > 0 && now > prevAt && now - prevAt < 600) {
        const dHeading = Math.abs(((state.lastRawCompassDeg - prevRaw + 540) % 360) - 180);
        const turnRate = dHeading / Math.max(0.016, (now - prevAt) / 1000);
        if (typeof indoorPdr !== 'undefined' && indoorPdr && typeof indoorPdr.noteExternalTurnRate === 'function') {
          indoorPdr.noteExternalTurnRate(turnRate, now);
        }
      }

      if (state.mode === 'indoor') {
        if (state.indoorOriginDeg === null) {
          state.indoorOriginDeg = state.lastRawCompassDeg;
        }
        const prevHeading = state.player.heading;
        const relHeading = normalizeDeg(state.lastRawCompassDeg - state.indoorOriginDeg);
        state.player.heading = smoothHeading(state.player.heading, relHeading, ev._forceSimGyro ? 1.0 : 0.45);
        if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.headingDeg = state.player.heading;
        if (state.running && state.activeMovement) feedMovementHeading(state.player.heading);
        const hDiff = Math.abs(((state.player.heading - prevHeading + 540) % 360) - 180);
        if (state.quickDrawerOpen) updateIndoorSensorStatus(false);
        if (state.running && hDiff >= 0.8) tick();
      } else if (state.headingMode === 'compass' || state.headingMode === 'auto') {
        const calibrated = normalizeDeg(state.lastRawCompassDeg - (state.headingOffsetDeg || 0));
        state.player.heading = smoothHeading(state.player.heading, calibrated, 0.28);
        if (state.running && state.activeMovement) feedMovementHeading(state.player.heading);
      }
    }
  }

  // Non-destructive Home-Base Check-In: clears accumulated position drift at (0, 0) while keeping active creatures in place!
  function recenterIndoorHome(silent = false, resetHeadingToo = false) {
    const driftM = Math.hypot(state.player.x - state.parkCenter.x, state.player.y - state.parkCenter.y);
    if (isHomePortalActive() && state.carriedCreatures.length > 0) {
      if (resetHeadingToo) {
        state.indoorOriginDeg = state.lastRawCompassDeg || null;
        state.player.heading = 0;
        if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.headingDeg = 0;
      }
      deliverCarriedToPortal({ manualCheckIn: true });
      return driftM;
    }
    state.player.x = 0;
    state.player.y = 0;
    state.parkCenter = { x: 0, y: 0 };
    state.lastBoundaryWarnAt = 0;
    state.indoorBoundaryGraceUntil = nowPerf() + 2500;
    if (indoorBoundaryBanner) indoorBoundaryBanner.classList.add('hidden');
    if (resetHeadingToo) {
      state.indoorOriginDeg = state.lastRawCompassDeg || null;
      state.player.heading = 0;
    }
    if (typeof indoorPdr !== 'undefined' && indoorPdr) {
      if (resetHeadingToo) indoorPdr.recenterPositionAndHeading();
      else indoorPdr.recenterPositionOnly();
      indoorPdr.clearPendingMotion();
    }
    const activeLeft = state.targets.filter((tg) => !tg.found).length;
    if (activeLeft === 0 && state.pendingRespawns.length === 0) {
      spawnParkTargets(false);
    }
    playHomeCheckInChime();
    tick();
    renderUI(undefined, true);
    if (!silent) {
      const L = t();
      speakSystem(L.msgHomeCheckedIn ? L.msgHomeCheckedIn(driftM) : L.msgRecenteredHome, true);
    }
    return driftM;
  }

  function clearActiveGpsWatch() {
    if (state.gpsWatchId !== null) {
      if (typeof state.gpsWatchId === 'number' && state.gpsWatchId < 9000 && navigator.geolocation && typeof navigator.geolocation.clearWatch === 'function') {
        try { navigator.geolocation.clearWatch(state.gpsWatchId); } catch (_) {}
      }
      devSim.geoWatchSuccess = null;
      devSim.geoWatchError = null;
      state.gpsWatchId = null;
    }
  }

  async function enableIndoorMode(autoStart = false, opts = {}) {
    // Unlock Web Audio and iOS MediaSession anchor synchronously INSIDE the tap gesture BEFORE any await!
    initAudio();
    if (autoStart) startMediaAnchor();
    clearActiveGpsWatch();
    const perm = await requestMotionPermissions();
    // Critical on iOS Safari: permission dialogs can interrupt AudioContext, so resume & reassert right after!
    await ensureAudioRunning();
    if (autoStart) reassertMediaAnchor();

    const motionDenied = perm.orientation === 'denied' || perm.motion === 'denied';
    state.indoorFallbackControls = motionDenied;
    state.hasAbsoluteCompass = false;
    state.indoorOriginDeg = null;
    if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.reset();
    attachIndoorOrientationListeners();

    const modeChanged = state.mode !== 'indoor';
    if (modeChanged) {
      closeStartPrompt(false);
      state.sessionConfigured = false;
      releasePortalQueue(false);
      if (typeof resetCustomZoneDraft === 'function') resetCustomZoneDraft();
      if (typeof resetLinearRouteDraft === 'function') resetLinearRouteDraft();
      state.walkGoalProgress = 0;
    }
    state.mode = 'indoor';
    state.indoorBoundaryGraceUntil = nowPerf() + 4000;
    state.lastBoundaryWarnAt = 0;
    if (indoorBoundaryBanner) indoorBoundaryBanner.classList.add('hidden');
    state.gpsAccuracy = null;
    state.player.x = 0;
    state.player.y = 0;
    state.player.heading = 0;
    state.parkCenter = { x: 0, y: 0 };
    if (autoStart) {
      closeStartPrompt(false);
      state.sessionConfigured = true;
      state.hasPlayedIndoorBefore = true;
      savePrefs();
      state.running = true;
      state.hasStartedOnce = true;
      state.lastTickAt = nowPerf();
      requestWakeLock();
      startMediaAnchor();
      btnStart.classList.remove('primary');
      btnStart.classList.add('warn');
      btnAnnounce.disabled = false;
    }
    if (!tickTimer) tickTimer = setInterval(tick, 65);
    if (modeChanged || autoStart || state.targets.length === 0) {
      spawnParkTargets(false);
    }
    if (!(opts && opts.keepTab)) switchTab('play');
    if (autoStart) setQuickDrawerOpen(false, 'play');
    applyLanguage();
    if (autoStart) tick();
    if (opts && opts.silent) return;
    if (motionDenied) {
      speakSystem(t().msgMotionDenied, true);
    } else {
      const msg = autoStart
        ? t().msgIndoorCenterReady(state.indoorRadiusM.toFixed(1), state.indoorCatchRadiusM.toFixed(1))
        : t().msgIndoorStart;
      speakSystem(msg);
    }
  }

  async function startIndoorFromCenter() {
    return enableIndoorMode(true);
  }

  async function enableGpsMode(opts = {}) {
    const simGeoPerm = DEV_SIM_ENABLED ? devSim.permissions.geolocation : null;
    const hasNativeGeo = ('geolocation' in navigator) && navigator.geolocation && typeof navigator.geolocation.watchPosition === 'function';
    if (simGeoPerm === 'unsupported' || (!DEV_SIM_ENABLED && !hasNativeGeo)) {
      state.permissions.geolocation = 'unsupported';
      enableSimMode({ silent: true });
      speakSystem(t().msgGpsUnsupported, true);
      return;
    }
    if (state.gpsStarting) return;
    state.gpsStarting = true;
    try {
      initAudio();
      clearActiveGpsWatch();

      await requestMotionPermissions();
      await ensureAudioRunning();

      state.indoorFallbackControls = false;
      state.hasAbsoluteCompass = false;
      state.indoorOriginDeg = null;
      state.gpsSignalLost = false;
      attachIndoorOrientationListeners();

      releasePortalQueue(false);
      closeStartPrompt(false);
      state.sessionConfigured = false;
      state.mode = 'gps';
      state.gpsOrigin = null;
      state.gpsOriginAccuracy = Infinity;
      state.gpsAccuracy = null;
      state.lastGpsMoveAt = 0;
      state.player.x = 0;
      state.player.y = 0;
      state.parkCenter = { x: 0, y: 0 };
      simControls.classList.add('hidden');
      if (!tickTimer) tickTimer = setInterval(tick, 65);
      if (state.running || isOutdoorRecordingActive()) startMediaAnchor();
      applyLanguage();
      if (!(opts && opts.keepTab)) closeSettings();
      speakSystem(t().msgGpsWait);

      let autoFetchedOsmForOrigin = false;
      const onGpsPos = (pos) => {
        if (!pos || !pos.coords) return;
        const { latitude, longitude, accuracy } = pos.coords;
        if (typeof latitude !== 'number' || !Number.isFinite(latitude) || typeof longitude !== 'number' || !Number.isFinite(longitude)) return;
        state.permissions.geolocation = 'granted';
        if (state.gpsSignalLost) {
          state.gpsSignalLost = false;
          speakSystem(t().msgGpsRecovered, false);
        }
        const anyProgress = state.catchesTotal > 0 || state.targets.some((tg) => tg.found);
        const nowGps = nowPerf();
        const filt = GpsNav.filterGpsPosition({
          lat: latitude,
          lon: longitude,
          acc: accuracy,
          origin: state.gpsOrigin,
          originAccuracy: state.gpsOriginAccuracy,
          playerX: state.player.x,
          playerY: state.player.y,
          playerHeading: state.player.heading,
          lastMoveAtMs: state.lastGpsMoveAt,
          nowMs: nowGps,
          canRefineOrigin: !anyProgress && state.tutorialStep === 0,
          gateBySpeed: state.running && !isOutdoorRecordingActive(),
          headingMode: state.headingMode,
          hasAbsoluteCompass: state.hasAbsoluteCompass
        });
        if (filt.action === 'ignore') return;
        const acc = filt.acc;
        state.gpsAccuracy = Number.isFinite(acc) ? Math.round(acc) : null;
        state.gpsLatestLatLon = { lat: latitude, lon: longitude, acc };

        if (filt.action === 'lock') {
          state.gpsOrigin = filt.origin;
          state.gpsOriginAccuracy = filt.originAccuracy;
          state.player.x = 0;
          state.player.y = 0;
          reprojectActiveCustomZone();
          reprojectActiveLinearRoute({ anchorHome: true });
          if (state.linearRoute && state.linearRoute.recording && state.linearRoute.draftPoints.length === 1 && !state.linearRoute.draftPoints[0].hasRealGps) {
            state.linearRoute.draftPoints[0] = { lat: latitude, lon: longitude, acc, auto: false, hasRealGps: true };
            state.linearRoute.prevLegPt = { lat: latitude, lon: longitude };
          }
          if (state.tutorialStep === 0) spawnParkTargets(true);
          addLog(`GPS lock (±${Math.round(acc)}m)`);
          if (state.osm.mode !== 'off' && !state.osm.preset && !autoFetchedOsmForOrigin) {
            autoFetchedOsmForOrigin = true;
            fetchOsmMapForOrigin(state.gpsOrigin);
          }
        } else if (filt.action === 'refine') {
          state.gpsOrigin = filt.origin;
          state.gpsOriginAccuracy = filt.originAccuracy;
          state.player.x = 0;
          state.player.y = 0;
          state.lastGpsMoveAt = nowGps;
          reprojectActiveCustomZone();
          reprojectActiveLinearRoute({ anchorHome: true });
          spawnParkTargets(false);
          addLog(`GPS refined (±${Math.round(acc)}m)`);
          if (state.osm.mode !== 'off' && !state.osm.preset) {
            fetchOsmMapForOrigin(state.gpsOrigin);
          }
        } else if (filt.action === 'rejected_spike') {
          if (!isBrowsingMenus()) {
            updateGpsStatusUI();
            renderUI(undefined, true);
          }
          return;
        } else if (filt.action === 'move') {
          if (filt.jump >= 2.0) dismissLevelBanner();
          state.lastGpsMoveAt = nowGps;
          recordPlayerMovement(filt.prevX, filt.prevY, filt.x, filt.y);
          state.player.x = filt.x;
          state.player.y = filt.y;
          if (state.linearRoute && state.linearRoute.recording) {
            feedLinearRouteGpsPoint(latitude, longitude, acc);
          }
          if (state.customZone && state.customZone.phase === 'recording' && GpsNav.checkLoopCloseAlert(state.customZone.draftCorners, latitude, longitude, state.customZone.announcedLoopClose, 5.5)) {
            state.customZone.announcedLoopClose = true;
            playZoneLoopClosePing();
            haptic([25, 35, 25]);
            speakSystem(t().msgZoneNearStart, false);
          }
          if (filt.headingUpdated) {
            state.player.heading = filt.heading;
          }
          // Auto-refresh OSM data along long walks in Linear / Area mode without disturbing active creatures
          if ((state.outdoorAreaMode === 'linear' || state.outdoorAreaMode === 'area') && state.osm.mode !== 'off' && !state.osm.preset && state.tutorialStep === 0) {
            const fc = state.osm.fetchedCenter || { x: 0, y: 0 };
            const distFromFetch = Math.hypot(filt.x - fc.x, filt.y - fc.y);
            const triggerM = Math.max(65, (state.osm.fetchedRadiusM || 140) * 0.65);
            if (distFromFetch >= triggerM && nowPerf() - (state.osm.lastAutoFetchAt || 0) >= 30000) {
              fetchOsmMapForOrigin({ lat: latitude, lon: longitude }, { quiet: true, useGpsFrame: true });
            }
          }
          if (state.running) tick();
        }
        if (!isBrowsingMenus()) {
          updateGpsStatusUI();
          renderUI(undefined, true);
        }
      };

      const onGpsErr = (err) => {
        const code = err && typeof err.code === 'number' ? err.code : 2;
        const detail = err && err.message ? err.message : 'unavailable';
        addLog(`GPS (${code}): ${detail}`);
        if (code === 1) {
          state.permissions.geolocation = 'denied';
          clearActiveGpsWatch();
          enableSimMode({ silent: true });
          speakSystem(t().msgGpsDenied, true);
          return;
        }
        if (!state.gpsSignalLost) {
          state.gpsSignalLost = true;
          speakSystem(t().msgGpsError, false);
        }
      };

      if (DEV_SIM_ENABLED && (simGeoPerm !== null || !hasNativeGeo)) {
        state.gpsWatchId = devSim.geoWatchNextId++;
        devSim.geoWatchSuccess = onGpsPos;
        devSim.geoWatchError = onGpsErr;
        if (simGeoPerm === 'denied') {
          onGpsErr({ code: 1, message: 'User denied Geolocation' });
        }
      } else {
        devSim.geoWatchSuccess = DEV_SIM_ENABLED ? onGpsPos : null;
        devSim.geoWatchError = DEV_SIM_ENABLED ? onGpsErr : null;
        state.gpsWatchId = navigator.geolocation.watchPosition(
          onGpsPos,
          onGpsErr,
          { enableHighAccuracy: true, maximumAge: 1000, timeout: 12000 }
        );
      }
    } finally {
      state.gpsStarting = false;
    }
  }

  function enableSimMode(opts = {}) {
    const wasNonSim = state.mode !== 'sim';
    if (wasNonSim) {
      releasePortalQueue(false);
      state.walkGoalProgress = 0;
    }
    clearActiveGpsWatch();
    window.removeEventListener('deviceorientationabsolute', handleOrientation, true);
    window.removeEventListener('deviceorientation', handleOrientation, true);
    state.mode = 'sim';
    state.indoorFallbackControls = false;
    state.indoorOriginDeg = null;
    state.gpsAccuracy = null;
    state.gpsSignalLost = false;
    if (wasNonSim && state.tutorialStep === 0) {
      state.player.x = 0;
      state.player.y = 0;
      state.player.heading = 0;
      spawnParkTargets(false);
    }
    applyDisplayVisibility();
    applyLanguage();
    if (!opts || !opts.silent) {
      addLog(t().msgSimBack);
    }
  }

  function closeSettings() {
    switchTab('play');
  }

  // =========================================================================
  // 11. Event Listeners
  // =========================================================================
  function resetScoreRun(announce = true) {
    if (state.tutorialTimerId) {
      clearSchedTimeout(state.tutorialTimerId);
      state.tutorialTimerId = null;
    }
    state.tutorialPendingAction = null;
    state.tutorialStep = 0;
    tutorialCard.classList.add('hidden');
    if (!state.running) state.hasStartedOnce = false;
    state.score = 0;
    state.starTokens = 0;
    state.level = 1;
    state.streak = 0;
    state.catchesTotal = 0;
    state.levelCatches = 0;
    state.roundEscapes = 0;
    state.hintsSinceLastCatch = 0;
    state.hudFlashText = '';
    state.hudFlashUntil = 0;
    state.callHomeActive = false;
    releasePortalQueue(false);
    state.portalDeliveredTotal = 0;
    state.walkGoalProgress = 0;
    state.om = {
      walkedMetersTotal: 0,
      walkedSinceCatch: 0,
      leftCatches: 0,
      leftSecSum: 0,
      rightCatches: 0,
      rightSecSum: 0,
      efficiencies: [],
      events: []
    };
    if (state.riddlesUserOverride !== 'on') {
      chkRiddlesEnabled.checked = false;
    }
    dismissLevelBanner();
    if (state.mode === 'sim') {
      state.player.x = 0;
      state.player.y = 0;
    }
    spawnParkTargets(false);
    renderLevelRules();
    applyLanguage();
    if (announce) speakSystem(t().msgScoreReset);
  }

  btnCallHome.addEventListener('click', () => { toggleCallHome(); });
  btnCalibrateHeading.addEventListener('click', () => { calibrateHeadingForward(); });
  if (btnCalibrateHeadingIndoor) btnCalibrateHeadingIndoor.addEventListener('click', () => { calibrateHeadingForward(); });
  btnVictoryCollection.addEventListener('click', openCollection);
  btnPlayAgain.addEventListener('click', () => {
    dismissLevelBanner();
    if (state.targets.filter((tg) => !tg.found).length === 0 && state.pendingRespawns.length === 0) {
      if (state.mode === 'sim' || state.mode === 'indoor') { state.player.x = 0; state.player.y = 0; }
      spawnParkTargets(true);
    } else {
      renderUI(undefined, true);
    }
  });
  btnResetScore.addEventListener('click', () => {
    resetScoreRun(true);
    switchTab('play');
  });

  // Top-level WAI-ARIA Tab navigation (click + Left/Right/Home/End keys)
  const tabOrder = [
    ['play', tabPlay],
    ['collection', tabCollection],
    ['settings', tabSettings]
  ];
  tabOrder.forEach(([name, el]) => {
    if (el) el.addEventListener('click', () => switchTab(name, false));
  });
  if (mainTabList) {
    mainTabList.addEventListener('keydown', (e) => {
      const idx = tabOrder.findIndex(([name]) => name === state.activeTab);
      if (idx < 0) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        switchTab(tabOrder[(idx + 1) % tabOrder.length][0], true);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        switchTab(tabOrder[(idx - 1 + tabOrder.length) % tabOrder.length][0], true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        switchTab(tabOrder[0][0], true);
      } else if (e.key === 'End') {
        e.preventDefault();
        switchTab(tabOrder[tabOrder.length - 1][0], true);
      }
    });
  }

  btnSaveRoute.addEventListener('click', saveCurrentRoute);

  if (btnSpeakOm) {
    btnSpeakOm.addEventListener('click', () => {
      ensureAudioRunning();
      speakSystem(buildSpokenOmSummary(0), true);
    });
  }

  if (walkGoalSelect) {
    walkGoalSelect.addEventListener('change', (e) => {
      const val = Number(e.target.value);
      state.walkGoalCount = [0, 3, 5, 8].includes(val) ? val : 0;
      state.walkGoalProgress = 0;
      savePrefs();
    });
  }

  btnCopyOm.addEventListener('click', async () => {
    const text = buildOmReportText();
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
    } catch (_) {}
    speakSystem(t().omCopied, true);
  });

  btnExportOm.addEventListener('click', () => {
    const csv = buildOmCsv();
    try {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'soundseekers-om-report.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (_) {}
  });

    // Swipe gestures on active riddle card (disabled when Screen Reader Mode is ON so tapping choices 1-3 is rock-solid)
  let swipeStart = null;
  riddleCard.addEventListener('touchstart', (ev) => {
    if (chkSrMode.checked) return;
    if (ev.touches && ev.touches.length === 1) {
      swipeStart = { x: ev.touches[0].clientX, y: ev.touches[0].clientY };
    }
  }, { passive: true });
  riddleCard.addEventListener('touchcancel', () => {
    swipeStart = null;
  }, { passive: true });
  riddleCard.addEventListener('touchend', (ev) => {
    if (chkSrMode.checked || !swipeStart || !state.activeRiddle || !ev.changedTouches || !ev.changedTouches.length) return;
    const dx = ev.changedTouches[0].clientX - swipeStart.x;
    const dy = ev.changedTouches[0].clientY - swipeStart.y;
    swipeStart = null;
    if (nowPerf() - state.riddleOpenedAt < 650) return;
    if (Math.hypot(dx, dy) < 42) return;
    const maxIdx = Math.max(0, state.activeRiddle.riddle.choices.length - 1);
    if (Math.abs(dx) > Math.abs(dy)) {
      submitRiddleAnswer(Math.min(maxIdx, dx < 0 ? 0 : 2));
    } else if (dy < 0) {
      submitRiddleAnswer(Math.min(maxIdx, 1));
    } else {
      playActiveRiddleAudio();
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
    if (!phoneSwipeSurface) return;
    phoneSwipeSurface.classList.add('flash');
    setTimeout(() => phoneSwipeSurface.classList.remove('flash'), 220);
  }
  function handlePhoneSwipeGesture(dx, dy) {
    const allowIndoorFallback = state.mode === 'indoor' && !!state.indoorFallbackControls;
    if ((state.mode !== 'sim' && !allowIndoorFallback) || state.activeRiddle || state.activeMovement) return false;
    if (Math.hypot(dx, dy) < 22) return false;
    if (!state.running) setGameRunning(true, false);
    const stepDeg = state.simTurnStepDeg || 15;
    if (Math.abs(dx) > Math.abs(dy)) {
      turnSim(dx < 0 ? -stepDeg : stepDeg);
    } else {
      moveSim(dy < 0 ? 1 : -1);
    }
    flashPhonePad();
    return true;
  }
  if (phoneSwipeSurface) {
    phoneSwipeSurface.addEventListener('touchstart', (ev) => {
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
    phoneSwipeSurface.addEventListener('touchmove', (ev) => {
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
    phoneSwipeSurface.addEventListener('touchcancel', () => {
      if (phoneTouchStart && phoneTouchLast && phoneDragStepsFired === 0) {
        handlePhoneSwipeGesture(phoneTouchLast.x - phoneTouchStart.x, phoneTouchLast.y - phoneTouchStart.y);
      }
      phoneTouchStart = null;
      phoneTouchLast = null;
      phoneDragStepsFired = 0;
      twoFingerMoved = false;
    }, { passive: true });
    phoneSwipeSurface.addEventListener('touchend', (ev) => {
      const now = nowPerf();
      if (ev.touches && ev.touches.length === 0 && !phoneTouchStart && !twoFingerMoved) {
        if (ev.cancelable !== false && typeof ev.preventDefault === 'function') ev.preventDefault();
        if (now - lastTwoFingerTapAt <= 480) {
          lastTwoFingerTapAt = 0;
          if (!state.running) setGameRunning(true, false);
          flashPhonePad();
          interactWithNearest();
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
    phoneSwipeSurface.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'touch') return;
      phonePtrStart = { x: ev.clientX, y: ev.clientY };
    });
    phoneSwipeSurface.addEventListener('pointerup', (ev) => {
      if (ev.pointerType === 'touch' || !phonePtrStart) return;
      const dx = ev.clientX - phonePtrStart.x;
      const dy = ev.clientY - phonePtrStart.y;
      phonePtrStart = null;
      handlePhoneSwipeGesture(dx, dy);
    });
    phoneSwipeSurface.addEventListener('pointercancel', () => {
      phonePtrStart = null;
    });
  }

  // =========================================================================
  // Indoor 3D Attitude, Heading & Walking-Band Step Engine (shared from engine/pdr-motion.js)
  // =========================================================================
  function detectGravityPolaritySign() {
    return PdrMotion.detectGravityPolaritySign(
      typeof navigator !== 'undefined' ? navigator : null,
      DEV_SIM_ENABLED ? devSim.polaritySign : undefined
    );
  }

  const INDOOR_STEP_SENS_CFG = PdrMotion.PDR_SENSITIVITY_PRESETS;
  const indoorPdr = new PdrMotion.IndoorPdrEngine();

  function handleDeviceMotionEvent(ev) {
    if (DEV_SIM_ENABLED && devSim.sensorsUnavailable) return;
    const roomRec = isIndoorRoomRecording();
    const allowPreview = state.mode === 'indoor' && state.quickDrawerOpen && (!chkSrMode || !chkSrMode.checked);
    if (!state.running && !allowPreview && !roomRec) return;
    const now = nowPerf();
    const prevHeading = state.player.heading;
    indoorPdr.headingDeg = prevHeading;

    const useGyroHeading = state.mode === 'indoor' && (state.indoorHeadingMode === 'gyro' || !state.hasOrientationHeading);
    const res = indoorPdr.update({
      nowMs: now,
      accWithGrav: ev.accelerationIncludingGravity,
      linAcc: ev.acceleration,
      rotationRate: ev.rotationRate,
      polaritySign: detectGravityPolaritySign(),
      sensMode: state.indoorStepSens || 'medium',
      baseStrideM: state.strideM || 0.52,
      adaptiveStride: state.adaptiveStride !== false,
      shakeEnabled: !!chkShakeGreet.checked && !state.activeMovement && !state.activeRiddle && state.running,
      allowGyroHeading: useGyroHeading || !!state.activeMovement
    });

    if (useGyroHeading && res.gyroUpdated) {
      state.player.heading = res.headingDeg;
    }
    if (roomRec) {
      if (res.step) {
        const stepLen = res.strideM || state.strideM || 0.52;
        state.indoorRoom.legDistM = (state.indoorRoom.legDistM || 0) + stepLen;
        state.indoorRoom.legSteps = (state.indoorRoom.legSteps || 0) + (res.stepCount || 1);
        if (state.indoorStepTick) playFootstepSound();
        syncIndoorRoomUI();
      }
      return;
    }
    if (allowPreview) {
      updateIndoorSensorStatus(false);
      if (!state.running) return;
    }
    // Keep 3D Gyro heading locked while thinking about a riddle, while ignoring steps/jumps/shakes
    if (state.activeRiddle) return;

    if (state.activeMovement) {
      if (res.gyroUpdated && (useGyroHeading || !state.hasOrientationHeading)) {
        state.player.heading = res.headingDeg;
        feedMovementHeading(res.headingDeg);
      }
      if (res.jump) {
        recordMovementAction('jump', false);
        return;
      }
      if (res.step) {
        recordMovementAction('steps', false);
        return;
      }
      return;
    }

    if (res.shake) {
      state.lastShakeAt = now;
      interactWithNearest();
      return;
    }

    if (state.mode === 'indoor' && res.jump) {
      const lured = beckonNearestCreature({ fromJump: true, stepM: state.jumpLureM });
      if (!lured && !isPortalDeliveryPending() && state.indoorStepTick) {
        playIndoorJumpFallbackChime();
      }
      return;
    }

    if (state.mode === 'indoor' && res.step) {
      const useHeading = typeof res.stepHeadingDeg === 'number' ? res.stepHeadingDeg : state.player.heading;
      const headRad = (useHeading * Math.PI) / 180;
      const stepLen = res.strideM || state.strideM || 0.52;
      const prevX = state.player.x;
      const prevY = state.player.y;
      let nx = prevX + Math.sin(headRad) * stepLen;
      let ny = prevY + Math.cos(headRad) * stepLen;
      // Soft indoor drift ceiling: prevent PDR drift from running away 15–30 m outside the room so returning or resetting is always effortless
      if (isIndoorRoomActive()) {
        const maxX = state.indoorRoom.halfW + 1.0;
        const maxY = state.indoorRoom.halfL + 1.0;
        nx = Math.max(state.parkCenter.x - maxX, Math.min(state.parkCenter.x + maxX, nx));
        ny = Math.max(state.parkCenter.y - maxY, Math.min(state.parkCenter.y + maxY, ny));
      } else {
        const maxDriftR = activePlayRadiusM() * 1.25 + 0.5;
        const nextDistFromCenter = Math.hypot(nx - state.parkCenter.x, ny - state.parkCenter.y);
        if (nextDistFromCenter > maxDriftR) {
          const scale = maxDriftR / nextDistFromCenter;
          nx = state.parkCenter.x + (nx - state.parkCenter.x) * scale;
          ny = state.parkCenter.y + (ny - state.parkCenter.y) * scale;
        }
      }
      recordPlayerMovement(prevX, prevY, nx, ny);
      state.player.x = nx;
      state.player.y = ny;
      if (state.indoorStepTick) playFootstepSound();
      dismissLevelBanner();
      tick();
      return;
    }

    if (state.mode === 'indoor' && res.gyroUpdated) {
      const hDiff = Math.abs(((state.player.heading - prevHeading + 540) % 360) - 180);
      if (hDiff >= 0.4) tick();
    }
  }
  window.addEventListener('devicemotion', handleDeviceMotionEvent);
  // Suppress indoor step counting briefly around screen touches/VoiceOver swipes so tapping UI never injects phantom steps
  const suppressStepsOnTouch = () => {
    if (state.mode === 'indoor' && state.running && typeof indoorPdr !== 'undefined' && indoorPdr) {
      indoorPdr.suppressMotion(nowPerf(), 380);
    }
  };
  document.addEventListener('touchstart', suppressStepsOnTouch, { passive: true });
  document.addEventListener('touchend', suppressStepsOnTouch, { passive: true });

  btnTutorial.addEventListener('click', startTutorial);
  if (btnRepeatTutorial) btnRepeatTutorial.addEventListener('click', repeatTutorialInstruction);
  btnSkipTutorial.addEventListener('click', () => endTutorial(false));

  // Top Mode Checkboxes (Indoor ON by default, Outdoor)
  if (chkModeIndoor) {
    chkModeIndoor.addEventListener('change', () => {
      if (state.mode === 'indoor') {
        chkModeIndoor.checked = true;
        syncModeCheckboxes();
        return;
      }
      enableIndoorMode(state.running, { keepTab: true });
    });
  }
  if (chkModeOutdoor) {
    chkModeOutdoor.addEventListener('change', () => {
      if (state.mode === 'gps') {
        chkModeOutdoor.checked = true;
        syncModeCheckboxes();
        return;
      }
      enableGpsMode({ keepTab: true });
    });
  }
  if (btnHomeCheckInPlay) {
    btnHomeCheckInPlay.addEventListener('click', () => {
      recenterIndoorHome(false, false);
      focusGameStage();
    });
  }
  if (btnResetCenterNow) {
    btnResetCenterNow.addEventListener('click', () => {
      recenterIndoorHome(false, false);
      focusGameStage();
    });
  }
  if (btnBeckon) {
    btnBeckon.addEventListener('click', () => {
      beckonNearestCreature();
      focusGameStage();
    });
  }

  langSelect.addEventListener('change', (e) => {
    state.lang = e.target.value;
    loadExternalAudioBundle(state.lang);
    applyLanguage({ langChanged: true });
    savePrefs();
  });

  diffSelect.addEventListener('change', (e) => {
    state.difficulty = e.target.value;
    const rules = getActiveLevelRules();
    for (const tg of state.targets) {
      if (tg.found || tg.noTimeout) continue;
      const oldLimit = tg.timeLimitSec || 1;
      const frac = Math.min(0.95, (tg.elapsedSec || 0) / oldLimit);
      const dist = Math.hypot(tg.x - state.player.x, tg.y - state.player.y);
      tg.timeLimitSec = computeTargetTimeLimit(rules, dist);
      tg.graceSec = rules.graceSec || 0;
      tg.elapsedSec = Math.round(tg.timeLimitSec * frac);
    }
    renderLevelRules();
    updateSummaryBox();
    renderUI(undefined, true);
    savePrefs();
  });

  activeCountSelect.addEventListener('change', (e) => {
    state.activeCountPref = e.target.value;
    if (state.mode === 'sim' || state.mode === 'indoor') { state.player.x = 0; state.player.y = 0; }
    spawnParkTargets(false);
    savePrefs();
  });

  dirStyleSelect.addEventListener('change', (e) => {
    state.dirStyle = e.target.value;
    renderUI(undefined, true);
    savePrefs();
  });

  if (distStyleSelect) {
    distStyleSelect.addEventListener('change', (e) => {
      state.distStyle = e.target.value === 'words' ? 'words' : 'meters';
      renderUI(undefined, true);
      savePrefs();
    });
  }

  headingModeSelect.addEventListener('change', (e) => {
    state.headingMode = e.target.value;
    savePrefs();
  });

  headsetModeSelect.addEventListener('change', (e) => {
    state.headsetMode = e.target.value;
    if (state.headsetMode === 'off') stopMediaAnchor(false);
    else if (state.running || isOutdoorRecordingActive()) startMediaAnchor();
    else syncMediaSessionHandlers(false);
    savePrefs();
  });

  // Display Mode (Simple Blind/Low-Vision vs Visual/Sighted) + individual sub-toggles
  if (displayModeSelect) {
    displayModeSelect.addEventListener('change', (e) => {
      state.displayMode = e.target.value === 'visual' ? 'visual' : 'simple';
      const vis = state.displayMode === 'visual';
      state.showRadar = vis;
      state.showHud = vis;
      state.showStats = vis;
      state.showCreatures = vis;
      applyDisplayVisibility();
      renderUI(undefined, true);
      savePrefs();
    });
  }
  [
    [chkShowRadar, 'showRadar'],
    [chkShowHud, 'showHud'],
    [chkShowStats, 'showStats'],
    [chkShowCreatures, 'showCreatures']
  ].forEach(([chk, key]) => {
    if (!chk) return;
    chk.addEventListener('change', (e) => {
      state[key] = !!e.target.checked;
      state.displayMode = (state.showRadar || state.showHud || state.showStats || state.showCreatures) ? 'visual' : 'simple';
      applyDisplayVisibility();
      renderUI(undefined, true);
      savePrefs();
    });
  });

  if (btnTestAudio) btnTestAudio.addEventListener('click', () => { testAudio3D(); });
  if (btnSimMode) btnSimMode.addEventListener('click', () => { enableSimMode(); switchTab('play'); });
  if (chkComputerControls) {
    chkComputerControls.addEventListener('change', (e) => {
      state.showComputerControls = !!e.target.checked;
      applyDisplayVisibility();
      savePrefs();
    });
  }
  if (simTurnStepSelect) {
    simTurnStepSelect.addEventListener('change', (e) => {
      state.simTurnStepDeg = parseInt(e.target.value, 10) || 15;
      savePrefs();
    });
  }
  if (btnIndoorStartCenter) btnIndoorStartCenter.addEventListener('click', () => { startIndoorFromCenter(); });
  if (indoorRadiusSlider) {
    indoorRadiusSlider.addEventListener('input', (e) => {
      state.indoorRadiusM = Math.min(20, Math.max(2, parseFloat(e.target.value) || 5));
      if (indoorRadiusVal) setTextIfChanged(indoorRadiusVal, `${state.indoorRadiusM.toFixed(1)} m`);
      syncSliderAria();
    });
    indoorRadiusSlider.addEventListener('change', () => {
      savePrefs();
      if (state.mode === 'indoor') spawnParkTargets(false);
      renderUI(undefined, true);
    });
  }
  if (indoorCatchSlider) {
    indoorCatchSlider.addEventListener('input', (e) => {
      state.indoorCatchRadiusM = Math.min(1.5, Math.max(0.8, parseFloat(e.target.value) || 1.0));
      if (indoorCatchVal) setTextIfChanged(indoorCatchVal, `${state.indoorCatchRadiusM.toFixed(1)} m`);
      syncSliderAria();
    });
    indoorCatchSlider.addEventListener('change', () => {
      savePrefs();
      renderUI(undefined, true);
    });
  }
  if (jumpLureSlider) {
    jumpLureSlider.addEventListener('input', (e) => {
      const raw = parseFloat(e.target.value);
      state.jumpLureM = Math.min(1.5, Math.max(0.2, Number.isFinite(raw) ? Math.round(raw * 20) / 20 : 0.5));
      if (jumpLureVal) setTextIfChanged(jumpLureVal, formatLureDist(state.jumpLureM));
      syncSliderAria();
    });
    jumpLureSlider.addEventListener('change', () => {
      savePrefs();
    });
  }
  const STRIDE_PRESETS = { child_young: 0.44, child_older: 0.52, adult: 0.66 };
  if (strideProfileSelect) {
    strideProfileSelect.addEventListener('change', (e) => {
      const prof = ['child_young', 'child_older', 'adult', 'custom'].includes(e.target.value) ? e.target.value : 'custom';
      state.strideProfile = prof;
      if (STRIDE_PRESETS[prof]) {
        state.strideM = STRIDE_PRESETS[prof];
        if (strideSlider) strideSlider.value = state.strideM.toFixed(2);
        if (strideVal) strideVal.textContent = `${state.strideM.toFixed(2)} m`;
        syncSliderAria();
      }
      savePrefs();
    });
  }
  if (chkAdaptiveStride) {
    chkAdaptiveStride.addEventListener('change', (e) => {
      state.adaptiveStride = !!e.target.checked;
      savePrefs();
    });
  }
  if (btnQuickSettings) {
    btnQuickSettings.addEventListener('click', () => {
      setQuickDrawerOpen(!state.quickDrawerOpen);
    });
  }
  if (btnCloseQuickSettings) {
    btnCloseQuickSettings.addEventListener('click', () => {
      setQuickDrawerOpen(false, 'button');
    });
  }
  if (ageProfileSelect) {
    ageProfileSelect.addEventListener('change', (e) => {
      applyAgeProfile(e.target.value, { save: true });
    });
  }
  if (stepSensSelect) {
    stepSensSelect.addEventListener('change', (e) => {
      state.indoorStepSens = ['very_light', 'light', 'medium', 'firm'].includes(e.target.value) ? e.target.value : 'medium';
      savePrefs();
    });
  }
  if (indoorHeadingSelect) {
    indoorHeadingSelect.addEventListener('change', (e) => {
      state.indoorHeadingMode = e.target.value === 'compass' ? 'compass' : 'gyro';
      state.indoorOriginDeg = null;
      savePrefs();
    });
  }
  if (chkIndoorStepTick) {
    chkIndoorStepTick.addEventListener('change', (e) => {
      state.indoorStepTick = !!e.target.checked;
      savePrefs();
    });
  }
  if (btnCheckUpdate) {
    btnCheckUpdate.addEventListener('click', async () => {
      addLog(t().msgUpdateChecking);
      try {
        if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistration) {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg) {
            await reg.update();
            const pending = reg.waiting || reg.installing;
            if (pending) {
              const activated = await new Promise((resolve) => {
                let done = false;
                const finish = (ok) => { if (!done) { done = true; clearTimeout(timer); resolve(ok); } };
                const timer = setTimeout(() => finish(false), 15000);
                const onCtrl = () => finish(true);
                if (navigator.serviceWorker.addEventListener) {
                  navigator.serviceWorker.addEventListener('controllerchange', onCtrl, { once: true });
                }
                if (pending.state === 'installed' || pending.state === 'activated') {
                  try { pending.postMessage({ type: 'SKIP_WAITING' }); } catch (_) {}
                  if (pending.state === 'activated') finish(true);
                } else if (pending.addEventListener) {
                  pending.addEventListener('statechange', () => {
                    if (pending.state === 'installed') {
                      try { pending.postMessage({ type: 'SKIP_WAITING' }); } catch (_) {}
                    } else if (pending.state === 'activated') {
                      finish(true);
                    } else if (pending.state === 'redundant') {
                      finish(false);
                    }
                  });
                }
              });
              if (activated) {
                location.reload();
                return;
              }
            }
          }
        }
      } catch (_) {}
      speakSystem(t().msgUpdateLatest, true);
    });
  }

  chkRiddlesEnabled.addEventListener('change', (e) => {
    state.riddlesUserOverride = e.target.checked ? 'on' : 'off';
    if (!e.target.checked && state.activeRiddle) closeRiddle();
    renderUI();
    savePrefs();
  });

  if (chkMovementChallenges) {
    chkMovementChallenges.addEventListener('change', (e) => {
      state.movementChallengesEnabled = !!e.target.checked;
      if (!state.movementChallengesEnabled && state.activeMovement) closeMovementChallenge();
      renderUI();
      savePrefs();
    });
  }

  if (chkHomePortal) {
    chkHomePortal.addEventListener('change', (e) => {
      state.homePortalOverride = e.target.checked ? 'on' : 'off';
      if (!isHomePortalActive() && state.carriedCreatures.length > 0) {
        releasePortalQueue(true);
        if (state.tutorialStep === 5) {
          endTutorial(true);
        }
      }
      if (state.tutorialStep > 0) {
        tutorialStepBadge.textContent = t().tutStepBadge(state.tutorialStep, tutorialTotalSteps());
      }
      renderUI(undefined, true);
      savePrefs();
    });
  }

  if (btnDeliverPortal) {
    btnDeliverPortal.addEventListener('click', () => {
      deliverCarriedToPortal({ manualCheckIn: true });
    });
  }

  chkCalmMode.addEventListener('change', () => {
    if (chkCalmMode.checked && state.activeMovement && !state.activeMovement.challenge.calmSafe) {
      closeMovementChallenge();
    }
    applyDisplayVisibility();
    renderUI();
    savePrefs();
  });

  chkHighContrast.addEventListener('change', () => {
    applyThemeFlags();
    savePrefs();
  });

  if (outdoorAreaModeSelect) {
    outdoorAreaModeSelect.addEventListener('change', (e) => {
      const v = e.target.value;
      state.outdoorAreaMode = ['radius', 'area', 'custom', 'linear'].includes(v) ? v : 'radius';
      if (state.outdoorAreaMode !== 'custom') resetCustomZoneDraft();
      if (state.outdoorAreaMode !== 'linear') resetLinearRouteDraft();
      closeOutdoorImport(false);
      if (state.outdoorAreaMode === 'custom') {
        if (!hasActiveCustomZone() && state.customZone.activeZoneId) {
          loadCustomZoneById(state.customZone.activeZoneId, { silent: true });
        } else {
          reprojectActiveCustomZone();
        }
      } else if (state.outdoorAreaMode === 'linear') {
        if (!hasActiveLinearRoute() && state.linearRoute.activeRouteId) {
          loadLinearRouteById(state.linearRoute.activeRouteId, { silent: true });
        } else {
          reprojectActiveLinearRoute({ anchorHome: true });
        }
      }
      syncOutdoorModeUI();
      savePrefs();
      if (state.mode !== 'indoor') {
        if ((state.outdoorAreaMode === 'area' || state.outdoorAreaMode === 'linear') && state.osm.mode !== 'off' && !state.osm.active) {
          fetchOsmMapForOrigin();
        }
        if (state.tutorialStep === 0 && state.targets.length > 0) {
          spawnParkTargets(false);
        }
        renderUI(undefined, true);
      }
    });
  }
  if (btnZoneStart) btnZoneStart.addEventListener('click', () => startCustomZoneRecording());
  if (btnZoneMarkCorner) btnZoneMarkCorner.addEventListener('click', () => markCustomZoneCorner());
  if (btnZoneUndoCorner) btnZoneUndoCorner.addEventListener('click', () => undoCustomZoneCorner());
  if (btnZoneFinishCorners) btnZoneFinishCorners.addEventListener('click', () => finishCustomZoneCorners());
  if (btnZoneCancelRecord) btnZoneCancelRecord.addEventListener('click', () => cancelCustomZoneRecording());
  if (btnZoneCancelHome) btnZoneCancelHome.addEventListener('click', () => cancelCustomZoneRecording());
  if (btnZoneMoveHome) btnZoneMoveHome.addEventListener('click', () => moveCustomZoneHomeHere());
  if (btnZoneHomeHere) btnZoneHomeHere.addEventListener('click', () => finalizeCustomZoneHome('here'));
  if (btnZoneHomeCenter) btnZoneHomeCenter.addEventListener('click', () => finalizeCustomZoneHome('center'));
  if (linearTurnAngleSelect) {
    linearTurnAngleSelect.addEventListener('change', (e) => {
      const deg = Number(e.target.value);
      state.linearRoute.turnAngleDeg = [25, 45, 90].includes(deg) ? deg : 25;
      renderLinearRouteUI();
      savePrefs();
    });
  }
  if (btnLinearStart) btnLinearStart.addEventListener('click', () => startLinearRouteRecording());
  if (btnLinearUseOsm) btnLinearUseOsm.addEventListener('click', () => clearActiveLinearRoute());
  if (btnLinearMarkPt) btnLinearMarkPt.addEventListener('click', () => markLinearRoutePoint(true));
  if (btnLinearUndoPt) btnLinearUndoPt.addEventListener('click', () => undoLinearRoutePoint());
  if (btnLinearFinish) btnLinearFinish.addEventListener('click', () => finishLinearRouteRecording());
  if (btnLinearCancel) btnLinearCancel.addEventListener('click', () => cancelLinearRouteRecording());
  if (btnZoneImportToggle) btnZoneImportToggle.addEventListener('click', () => openOutdoorImport(btnZoneImportToggle));
  if (btnLinearImportToggle) btnLinearImportToggle.addEventListener('click', () => openOutdoorImport(btnLinearImportToggle));
  if (btnOutdoorImportApply) btnOutdoorImportApply.addEventListener('click', () => importOutdoorShareString(outdoorImportInput ? outdoorImportInput.value : ''));
  if (btnOutdoorImportCancel) btnOutdoorImportCancel.addEventListener('click', () => closeOutdoorImport(true));
  if (btnShareBannerOutdoor) btnShareBannerOutdoor.addEventListener('click', () => {
    hideShareImportBanner(false);
    enableGpsMode();
    setQuickDrawerOpen(true, 'outdoor');
  });
  if (btnShareBannerClose) btnShareBannerClose.addEventListener('click', () => hideShareImportBanner(true));

  if (spawnMinInput) {
    const applyMin = (respawn) => {
      const parsed = parseInt(spawnMinInput.value, 10);
      if (!Number.isFinite(parsed)) return;
      state.outdoorSpawnMinM = Math.min(120, Math.max(5, parsed));
      syncOutdoorModeUI();
      if (respawn) {
        savePrefs();
        if (state.mode !== 'indoor' && state.tutorialStep === 0 && state.targets.length > 0) {
          spawnParkTargets(false);
        }
      }
    };
    spawnMinInput.addEventListener('input', () => applyMin(false));
    spawnMinInput.addEventListener('change', () => applyMin(true));
  }

  if (spawnMaxInput) {
    const applyMax = (respawn) => {
      const parsed = parseInt(spawnMaxInput.value, 10);
      if (!Number.isFinite(parsed)) return;
      state.outdoorSpawnMaxM = Math.min(200, Math.max(0, parsed));
      syncOutdoorModeUI();
      if (respawn) {
        savePrefs();
        if (state.mode !== 'indoor' && state.tutorialStep === 0 && state.targets.length > 0) {
          spawnParkTargets(false);
        }
      }
    };
    spawnMaxInput.addEventListener('input', () => applyMax(false));
    spawnMaxInput.addEventListener('change', () => applyMax(true));
  }

  if (btnOutdoorRecenter) {
    btnOutdoorRecenter.addEventListener('click', () => {
      if (state.outdoorAreaMode === 'custom' && hasActiveCustomZone()) {
        moveCustomZoneHomeHere();
        return;
      }
      state.parkCenter = { x: state.player.x, y: state.player.y };
      if (state.mode === 'gps' && state.gpsOrigin && state.osm.mode !== 'off' && !state.osm.preset) {
        const lat = state.gpsOrigin.lat + state.player.y / 111320;
        const lon = state.gpsOrigin.lon + state.player.x / (111320 * Math.max(0.2, Math.cos((state.gpsOrigin.lat * Math.PI) / 180)));
        fetchOsmMapForOrigin({ lat, lon }, { quiet: true, useGpsFrame: true });
      }
      updateGpsStatusUI();
      renderUI(undefined, true);
      speakSystem(t().msgOutdoorRecentered, true);
    });
  }

  radiusSlider.addEventListener('input', (e) => {
    const parsed = parseInt(e.target.value, 10);
    if (!Number.isFinite(parsed)) return;
    state.playRadiusM = Math.min(250, Math.max(12, parsed));
    radiusVal.textContent = `${state.playRadiusM} m`;
    syncSliderAria();
    updateGpsStatusUI();
    $('lblSpreadInfo').textContent = t().spreadInfo(Math.round(getSpreadProtocol(state.playRadiusM, Math.max(2, getActiveLevelRules().maxActive)).minCreatureSep));
    if (state.mode !== 'indoor') {
      renderUI(undefined, true);
    }
  });

  radiusSlider.addEventListener('change', () => {
    savePrefs();
    addLog(t().msgRadiusSet(state.playRadiusM));
    if (state.mode === 'indoor' || state.outdoorAreaMode !== 'radius') return;
    // Decoupled from spawn distance: never move creatures that are already inside the boundary;
    // only pull back any creature that now sits outside a newly shrunk playRadiusM circle.
    const maxBound = Math.max(captureRadius() + 2, state.playRadiusM * 0.96);
    for (const tg of state.targets) {
      if (tg.found) continue;
      const dHome = Math.hypot(tg.x - state.parkCenter.x, tg.y - state.parkCenter.y);
      if (dHome > maxBound) {
        const scale = maxBound / dHome;
        tg.x = state.parkCenter.x + (tg.x - state.parkCenter.x) * scale;
        tg.y = state.parkCenter.y + (tg.y - state.parkCenter.y) * scale;
      }
    }
    renderUI(undefined, true);
  });

  function setGameRunning(shouldRun, fromHeadset = false) {
    ensureAudioRunning();
    if (shouldRun && !state.running) {
      setQuickDrawerOpen(false);
      dismissWelcomeCard(false);
      closeStartPrompt(false);
      state.sessionConfigured = true;
      if (state.mode === 'gps' && !state.hasPlayedOutdoorBefore) {
        state.hasPlayedOutdoorBefore = true;
        savePrefs();
      }
      requestMotionPermissions().then((perm) => {
        if (state.mode === 'indoor' || state.mode === 'gps') {
          attachIndoorOrientationListeners();
        }
        ensureAudioRunning();
        if (state.mode === 'indoor' && perm) {
          const denied = perm.orientation === 'denied' || perm.motion === 'denied';
          if (denied !== state.indoorFallbackControls) {
            state.indoorFallbackControls = denied;
            applyDisplayVisibility();
            if (denied) speakSystem(t().msgMotionDenied, true);
          }
        }
      });
      state.running = true;
      state.lastTickAt = nowPerf();
      requestWakeLock();
      startMediaAnchor();
      btnStart.classList.remove('primary');
      btnStart.classList.add('warn');
      btnAnnounce.disabled = false;
      if (state.tutorialStep > 0) {
        if (state.tutorialPendingAction === 'finish') {
          state.tutorialPendingAction = null;
          endTutorial(true);
        } else if (state.tutorialPendingAction === 'step3' && state.tutorialStep === 2) {
          state.tutorialPendingAction = null;
          setTutorialStep(3);
        } else if (state.activeRiddle) {
          playActiveRiddleAudio();
        } else {
          repeatTutorialInstruction();
        }
      } else if (state.targets.length === 0) {
        state.hasStartedOnce = true;
        spawnParkTargets(true);
      } else if (!state.hasStartedOnce) {
        state.hasStartedOnce = true;
        const activeCnt = state.targets.filter((x) => !x.found).length;
        speakSystem(t().msgStartDyn(activeCnt, isRiddlesActive()));
      } else if (state.activeMovement) {
        playActiveMovementAudio(true);
      } else if (state.activeRiddle) {
        playActiveRiddleAudio();
      } else {
        speakSystem(t().msgResume);
      }
      if (!tickTimer) tickTimer = setInterval(tick, 65);
      setLabelWithIcon(btnStart, t().pause);
      renderUI(undefined, true);
      tick();
      focusGameStage();
    } else if (!shouldRun && state.running) {
      state.running = false;
      indoorPdr.onPause();
      clearMovementHintTimer();
      cancelRadarPeek();
      btnAnnounce.disabled = true;
      if (state.levelVoiceTimerId) {
        clearSchedTimeout(state.levelVoiceTimerId);
        state.levelVoiceTimerId = null;
      }
      if (state.tutorialTimerId) {
        clearSchedTimeout(state.tutorialTimerId);
        state.tutorialTimerId = null;
      }
      stopAllVoice();
      if (!isOutdoorRecordingActive()) {
        releaseWakeLock();
        // In Pause-Safe mode keep the 'play' handler so 1 click resumes; in Hands-Free release Now Playing cleanly while paused so Spotify/podcasts work normally.
        stopMediaAnchor(state.headsetMode === 'pausesafe');
      }
      btnStart.classList.remove('warn');
      btnStart.classList.add('primary');
      if (fromHeadset) {
        announceSR(t().msgHeadsetPaused);
        addLog(t().msgHeadsetPaused);
      }
      if (audioCtx && audioCtx.state === 'running') audioCtx.suspend();
      setLabelWithIcon(btnStart, audioCtx ? t().resume : t().start);
      renderUI(undefined, true);
    }
  }

  // iOS Safari safety net: if a system permission dialog or VoiceOver briefly suspends AudioContext or mediaAnchor,
  // any user touch/click while running or recording immediately revives both inside a fresh gesture.
  function resumeAudioOnGesture() {
    if ((state.running || isOutdoorRecordingActive()) && audioCtx && audioCtx.state !== 'running') {
      try { audioCtx.resume(); } catch (_) {}
      playSilentUnlockBuffer();
    }
    if ((state.running || isOutdoorRecordingActive()) && state.headsetMode !== 'off' && mediaAnchor && mediaAnchor.paused) {
      reassertMediaAnchor();
    }
  }
  document.addEventListener('touchstart', resumeAudioOnGesture, { passive: true });
  document.addEventListener('click', resumeAudioOnGesture, { passive: true });

  btnStart.addEventListener('click', () => {
    if (!state.running && !state.sessionConfigured && state.tutorialStep === 0 && (state.mode === 'indoor' || state.mode === 'gps')) {
      openStartPrompt();
      return;
    }
    setGameRunning(!state.running, false);
  });

  if (startPromptIndoorRadius) {
    startPromptIndoorRadius.addEventListener('input', (e) => {
      state.indoorRadiusM = Math.min(20, Math.max(2, parseFloat(e.target.value) || 5));
      if (indoorRadiusSlider) indoorRadiusSlider.value = state.indoorRadiusM.toFixed(1);
      if (indoorRadiusVal) setTextIfChanged(indoorRadiusVal, `${state.indoorRadiusM.toFixed(1)} m`);
      if (startPromptIndoorRadiusVal) setTextIfChanged(startPromptIndoorRadiusVal, `${state.indoorRadiusM.toFixed(1)} m`);
      syncSliderAria();
    });
    startPromptIndoorRadius.addEventListener('change', () => { savePrefs(); });
  }
  if (btnStartPromptIndoorSame) {
    btnStartPromptIndoorSame.addEventListener('click', () => {
      closeStartPrompt(false);
      state.sessionConfigured = true;
      startIndoorFromCenter();
    });
  }
  if (btnStartPromptIndoorGo) {
    btnStartPromptIndoorGo.addEventListener('click', () => {
      state.indoorPlayMode = 'radius';
      savePrefs();
      closeStartPrompt(false);
      state.sessionConfigured = true;
      startIndoorFromCenter();
    });
  }
  if (btnStartPromptMapRoom) {
    btnStartPromptMapRoom.addEventListener('click', () => { startIndoorRoomMapping(); });
  }
  if (btnQuickMapRoom) {
    btnQuickMapRoom.addEventListener('click', () => { startIndoorRoomMapping(); });
  }
  if (btnClearIndoorRoom) {
    btnClearIndoorRoom.addEventListener('click', () => { clearIndoorRoomMode(true); });
  }
  if (btnRoomCorner2) {
    btnRoomCorner2.addEventListener('click', () => { markIndoorRoomCorner2(); });
  }
  if (btnRoomFinish) {
    btnRoomFinish.addEventListener('click', () => { finishIndoorRoomMapping(); });
  }
  if (btnRoomCancel) {
    btnRoomCancel.addEventListener('click', () => { cancelIndoorRoomMapping(true); });
  }
  if (startPromptOutdoorRadius) {
    startPromptOutdoorRadius.addEventListener('input', (e) => {
      const parsed = parseInt(e.target.value, 10);
      if (!Number.isFinite(parsed)) return;
      state.playRadiusM = Math.min(250, Math.max(12, parsed));
      if (radiusSlider) radiusSlider.value = String(state.playRadiusM);
      if (radiusVal) setTextIfChanged(radiusVal, `${state.playRadiusM} m`);
      if (startPromptOutdoorRadiusVal) setTextIfChanged(startPromptOutdoorRadiusVal, `${state.playRadiusM} m`);
      if (btnStartPromptRadius) setTextIfChanged(btnStartPromptRadius, t().startPromptRadiusBtn(state.playRadiusM));
      syncSliderAria();
    });
    startPromptOutdoorRadius.addEventListener('change', () => { savePrefs(); });
  }
  if (btnStartPromptSame) {
    btnStartPromptSame.addEventListener('click', () => {
      closeStartPrompt(false);
      state.sessionConfigured = true;
      state.hasPlayedOutdoorBefore = true;
      savePrefs();
      setGameRunning(true, false);
    });
  }
  if (btnStartPromptRadius) {
    btnStartPromptRadius.addEventListener('click', () => {
      const modeChanged = state.outdoorAreaMode !== 'radius';
      state.outdoorAreaMode = 'radius';
      if (outdoorAreaModeSelect) outdoorAreaModeSelect.value = 'radius';
      syncOutdoorModeUI();
      state.hasPlayedOutdoorBefore = true;
      state.sessionConfigured = true;
      savePrefs();
      closeStartPrompt(false);
      if (modeChanged && state.tutorialStep === 0 && state.targets.length > 0) spawnParkTargets(false);
      setGameRunning(true, false);
    });
  }
  if (btnStartPromptArea) {
    btnStartPromptArea.addEventListener('click', () => {
      state.outdoorAreaMode = 'custom';
      if (outdoorAreaModeSelect) outdoorAreaModeSelect.value = 'custom';
      syncOutdoorModeUI();
      state.hasPlayedOutdoorBefore = true;
      state.sessionConfigured = true;
      savePrefs();
      closeStartPrompt(false);
      setQuickDrawerOpen(true);
      startCustomZoneRecording();
    });
  }
  if (btnStartPromptLinear) {
    btnStartPromptLinear.addEventListener('click', () => {
      const modeChanged = state.outdoorAreaMode !== 'linear';
      state.outdoorAreaMode = 'linear';
      if (outdoorAreaModeSelect) outdoorAreaModeSelect.value = 'linear';
      if (!hasActiveLinearRoute() && state.linearRoute.activeRouteId) {
        loadLinearRouteById(state.linearRoute.activeRouteId, { silent: true });
      } else {
        reprojectActiveLinearRoute({ anchorHome: true });
      }
      syncOutdoorModeUI();
      state.hasPlayedOutdoorBefore = true;
      state.sessionConfigured = true;
      savePrefs();
      closeStartPrompt(false);
      if (hasActiveLinearRoute()) {
        if (modeChanged && state.tutorialStep === 0 && state.targets.length > 0) spawnParkTargets(false);
        setGameRunning(true, false);
      } else {
        setQuickDrawerOpen(true);
        startLinearRouteRecording();
      }
    });
  }
  if (btnStartPromptCancel) {
    btnStartPromptCancel.addEventListener('click', () => closeStartPrompt(true));
  }

  btnMode.addEventListener('click', () => enableGpsMode());
  if (btnIndoorMode) btnIndoorMode.addEventListener('click', () => enableIndoorMode(true));
  if (btnRecenterHome) btnRecenterHome.addEventListener('click', () => { recenterIndoorHome(); closeSettings(); });
  if (strideSlider) {
    strideSlider.addEventListener('input', (e) => {
      state.strideM = Math.min(0.85, Math.max(0.32, parseFloat(e.target.value) || 0.52));
      state.strideProfile = 'custom';
      if (strideProfileSelect) strideProfileSelect.value = 'custom';
      if (strideVal) strideVal.textContent = `${state.strideM.toFixed(2)} m`;
      syncSliderAria();
      savePrefs();
    });
  }
  if (safeSpotRadiusSlider) {
    safeSpotRadiusSlider.addEventListener('input', (e) => {
      const r = parseFloat(e.target.value) || 2.5;
      if (safeSpotRadiusVal) safeSpotRadiusVal.textContent = `${r.toFixed(1)} m`;
      syncSliderAria();
    });
  }
  if (btnAddSafeSpot) {
    btnAddSafeSpot.addEventListener('click', () => {
      const r = safeSpotRadiusSlider ? parseFloat(safeSpotRadiusSlider.value) : 2.5;
      addSafeSpot(state.player.x, state.player.y, r);
    });
  }
  if (btnToggleRadarEdit) {
    btnToggleRadarEdit.addEventListener('click', () => toggleRadarEdit());
  }
  if (btnClearSafeSpots) {
    btnClearSafeSpots.addEventListener('click', () => {
      state.safeSpots = [];
      renderSafeSpots();
      savePrefs();
      renderUI();
      addLog(t().msgSafeSpotsCleared);
    });
  }
  if (radarCanvas) {
    radarCanvas.addEventListener('click', (ev) => {
      if (!state.radarEditMode) return;
      const rect = radarCanvas.getBoundingClientRect();
      const px = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * radarCanvas.width;
      const py = ((ev.clientY - rect.top) / Math.max(1, rect.height)) * radarCanvas.height;
      const cx = radarCanvas.width / 2;
      const cy = radarCanvas.height / 2;
      const scale = (radarCanvas.width * 0.44) / (activePlayRadiusM() * 1.1);
      const wx = state.player.x + (px - cx) / scale;
      const wy = state.player.y - (py - cy) / scale;
      const r = safeSpotRadiusSlider ? parseFloat(safeSpotRadiusSlider.value) : 2.5;
      addSafeSpot(wx, wy, r);
    });
  }
  if (osmModeSelect) {
    osmModeSelect.addEventListener('change', (e) => {
      state.osm.mode = e.target.value;
      savePrefs();
      updateOsmStatusUI();
      renderUI();
    });
  }
  if (chkAvoidStairs) {
    chkAvoidStairs.addEventListener('change', (e) => {
      state.osm.avoidStairs = !!e.target.checked;
      savePrefs();
      updateOsmStatusUI();
      renderUI();
    });
  }
  if (osmPresetSelect) {
    osmPresetSelect.addEventListener('change', (e) => {
      state.osm.preset = e.target.value;
      savePrefs();
      if (state.osm.preset && OSM_PRESETS[state.osm.preset]) {
        fetchOsmMapForOrigin(OSM_PRESETS[state.osm.preset], { forceRespawn: true });
      }
    });
  }
  if (btnFetchOsm) {
    btnFetchOsm.addEventListener('click', () => fetchOsmMapForOrigin(null, { forceRespawn: true }));
  }
  btnRespawn.addEventListener('click', () => {
    if (state.mode === 'sim' || state.mode === 'indoor') { state.player.x = 0; state.player.y = 0; }
    spawnParkTargets(true);
    closeSettings();
  });
  btnDropHere.addEventListener('click', () => { dropCustomTargetHere(); closeSettings(); });

  function handleSrModeChange() {
    if (chkSrMode.checked) stopAllVoice();
    else if (srLive) srLive.textContent = '';
    const L = t();
    setTextIfChanged($('riddleHint'), state.displayMode === 'simple' && !chkSrMode.checked ? L.riddleSwipeHint : L.riddleHint);
    syncWelcomeCard();
  }
  if (chkSrMode) chkSrMode.addEventListener('change', handleSrModeChange);

  // First-Run Welcome Card controls (Language, Age Profile, Screen Reader, Ready)
  const bindWelcomeLang = (btn, lang) => {
    if (!btn) return;
    btn.addEventListener('click', () => {
      if (state.lang !== lang) {
        state.lang = lang;
        if (langSelect) langSelect.value = lang;
        loadExternalAudioBundle(state.lang);
        applyLanguage({ langChanged: true });
        savePrefs();
      } else {
        syncWelcomeCard();
      }
    });
  };
  bindWelcomeLang(btnWelcomeLangIs, 'is');
  bindWelcomeLang(btnWelcomeLangEn, 'en');
  bindWelcomeLang(btnWelcomeLangDa, 'da');
  if (btnWelcomeAgeUnder6) btnWelcomeAgeUnder6.addEventListener('click', () => applyAgeProfile('under6'));
  if (btnWelcomeAge6to12) btnWelcomeAge6to12.addEventListener('click', () => applyAgeProfile('age6to12'));
  if (btnWelcomeAgeAdult) btnWelcomeAgeAdult.addEventListener('click', () => applyAgeProfile('adult'));
  if (btnWelcomeSr) {
    btnWelcomeSr.addEventListener('click', () => {
      if (!chkSrMode) return;
      chkSrMode.checked = !chkSrMode.checked;
      handleSrModeChange();
      savePrefs();
    });
  }
  if (btnWelcomeDone) {
    btnWelcomeDone.addEventListener('click', () => dismissWelcomeCard(true));
  }
  if (btnWelcomeTutorial) {
    btnWelcomeTutorial.addEventListener('click', () => {
      dismissWelcomeCard(false);
      startTutorial();
    });
  }
  if (btnWelcomeTestAudio) {
    btnWelcomeTestAudio.addEventListener('click', () => testAudio3D());
  }
  if (btnReopenWelcome) {
    btnReopenWelcome.addEventListener('click', () => reopenWelcomeCard());
  }
  if (btnFairytaleChorus) {
    btnFairytaleChorus.addEventListener('click', () => toggleFairytaleChorus());
  }
  if (btnRadarPeek) {
    btnRadarPeek.addEventListener('click', () => triggerRadarPeek());
  }
  if (chkCviFocus) {
    chkCviFocus.addEventListener('change', (e) => {
      state.cviFocus = !!e.target.checked;
      applyDisplayVisibility();
      renderUI(undefined, true);
      savePrefs();
    });
  }
  if (btnCviHint) btnCviHint.addEventListener('click', () => announceNearest());
  if (btnCviAction) btnCviAction.addEventListener('click', () => interactWithNearest());
  if (btnCviPause) btnCviPause.addEventListener('click', () => setGameRunning(false, false));
  if (btnCviExit) {
    btnCviExit.addEventListener('click', () => {
      state.cviFocus = false;
      if (chkCviFocus) chkCviFocus.checked = false;
      renderUI(undefined, true);
      savePrefs();
    });
  }
  if (toneStyleSelect) {
    toneStyleSelect.addEventListener('change', (e) => {
      const v = e.target.value;
      state.toneStyle = (v === 'explorer') ? 'explorer' : 'fairytale';
      applyLanguage();
      savePrefs();
    });
  }
  [chkFocusDuck, chkSrMode, chkHomeAnchor, chkStepSounds, chkShakeGreet, chkHeadShadow, chkAutoAnnounce, chkFocusSparkle, chkSpeech].forEach((chk) => {
    chk.addEventListener('change', savePrefs);
  });

  btnAnnounce.addEventListener('click', () => { announceNearest(); focusGameStage(); });
  btnInteract.addEventListener('click', () => {
    interactWithNearest();
    focusGameStage();
  });

  btnRepeatRiddle.addEventListener('click', () => {
    if (!state.activeRiddle) return;
    playActiveRiddleAudio();
    focusGameStage();
  });

  if (btnRepeatMovement) {
    btnRepeatMovement.addEventListener('click', () => {
      if (!state.activeMovement) return;
      playActiveMovementAudio(true);
      focusGameStage();
    });
  }
  if (btnMovementStep) {
    btnMovementStep.addEventListener('click', () => {
      if (!state.activeMovement) return;
      recordMovementAction(state.activeMovement.challenge.action, true);
      focusGameStage();
    });
  }
  if (btnMovementSkip) {
    btnMovementSkip.addEventListener('click', () => {
      skipMovementChallenge();
    });
  }

  $('btnWalkFwd').addEventListener('click', () => { moveSim(1); });
  $('btnWalkBack').addEventListener('click', () => { moveSim(-1); });
  $('btnTurnLeft').addEventListener('click', () => { turnSim(-(state.simTurnStepDeg || 15)); });
  $('btnTurnRight').addEventListener('click', () => { turnSim(state.simTurnStepDeg || 15); });
  function handlePhoneDpadAction(action) {
    if (state.activeRiddle || state.activeMovement) return;
    if (!state.running) setGameRunning(true, false);
    const stepDeg = state.simTurnStepDeg || 15;
    if (action === 'left') turnSim(-stepDeg);
    else if (action === 'right') turnSim(stepDeg);
    else if (action === 'fwd') moveSim(1);
    else if (action === 'back') moveSim(-1);
    flashPhonePad();
  }
  if ($('btnPhoneWalkFwd')) $('btnPhoneWalkFwd').addEventListener('click', () => handlePhoneDpadAction('fwd'));
  if ($('btnPhoneWalkBack')) $('btnPhoneWalkBack').addEventListener('click', () => handlePhoneDpadAction('back'));
  if ($('btnPhoneTurnLeft')) $('btnPhoneTurnLeft').addEventListener('click', () => handlePhoneDpadAction('left'));
  if ($('btnPhoneTurnRight')) $('btnPhoneTurnRight').addEventListener('click', () => handlePhoneDpadAction('right'));

  volSlider.addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    volVal.textContent = `${Math.round(v * 100)}%`;
    syncSliderAria();
    if (masterGain && audioCtx) masterGain.gain.setTargetAtTime(v, audioCtx.currentTime, 0.05);
  });
  volSlider.addEventListener('change', savePrefs);

  // Hardware headset media keys + standard assistive Escape panel dismissal
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (isIndoorRoomRecording()) {
        e.preventDefault();
        cancelIndoorRoomMapping(true);
        return;
      }
      if (startPromptCard && !startPromptCard.classList.contains('hidden')) {
        e.preventDefault();
        closeStartPrompt(true);
        return;
      }
      if (outdoorImportRow && !outdoorImportRow.classList.contains('hidden')) {
        e.preventDefault();
        closeOutdoorImport(true);
        return;
      }
      if (state.quickDrawerOpen) {
        e.preventDefault();
        setQuickDrawerOpen(false, 'button');
        return;
      }
      if (state.activeTab !== 'play') {
        e.preventDefault();
        switchTab('play', true);
        return;
      }
    }
    if (state.activeTab !== 'play') return;

    // Hardware headset media keys fallback (deduplicated with MediaSession via 450ms debounce)
    if (state.headsetMode !== 'off') {
      if (e.key === 'MediaPlayPause') {
        e.preventDefault();
        handleHeadsetAction('single', 'key');
        return;
      }
      if (e.key === 'MediaTrackNext') {
        e.preventDefault();
        handleHeadsetAction('double', 'key');
        return;
      }
      if (e.key === 'MediaTrackPrevious') {
        e.preventDefault();
        handleHeadsetAction('triple', 'key');
        return;
      }
    }
  }, true);

  // Development-only deterministic simulation & inspection API (invisible in normal play)
  if (DEV_SIM_ENABLED && typeof window !== 'undefined') {
    const metersToGps = (x, y, origin) => metersOffsetToLatLon(x, y, origin || state.gpsOrigin || OSM_PRESETS.klambratun);
    const resolveTarget = (indexOrId = 0) => {
      if (typeof indexOrId === 'number') return state.targets[indexOrId] || null;
      return state.targets.find((tg) => tg.uid === indexOrId || tg.arch.id === indexOrId) || null;
    };
    const advanceClock = (ms, stepMs = 65) => {
      if (!devSim.clockOverride) {
        devSim.clockOverride = true;
        devSim.perfMs = state.lastTickAt || performance.now();
        devSim.epochMs = Date.now();
      }
      let rem = Math.max(0, Number(ms) || 0);
      const step = Math.max(5, Number(stepMs) || 65);
      while (rem > 0) {
        const dt = Math.min(step, rem);
        devSim.perfMs += dt;
        devSim.epochMs += dt;
        rem -= dt;
        const due = Array.from(devSim.timers.entries())
          .filter(([, item]) => item.dueAt <= devSim.perfMs)
          .sort((a, b) => a[1].dueAt - b[1].dueAt);
        for (const [id, item] of due) {
          if (!devSim.timers.has(id)) continue;
          devSim.timers.delete(id);
          item.fn();
        }
        tick();
      }
      renderUI(undefined, true);
      return devSim.perfMs;
    };

    window.__SOUNDSEEKERS_DEV__ = {
      setSeed: setSeededRng,
      clearSeed: clearSeededRng,
      advanceTime: advanceClock,
      getLevelConfig: (lvl) => getLevelConfig(lvl),
      getLevelForScore: (s) => getLevelForScore(s),
      getState: () => ({
        lang: state.lang,
        mode: state.mode,
        running: state.running,
        activeTab: state.activeTab,
        onboardingDone: state.onboardingDone,
        cviFocus: state.cviFocus,
        toneStyle: state.toneStyle,
        radarPeekActive: state.radarPeekActive,
        displayMode: state.displayMode,
        showComputerControls: state.showComputerControls,
        difficulty: state.difficulty,
        level: state.level,
        score: state.score,
        starTokens: state.starTokens || 0,
        starCrowns: Math.floor((state.starTokens || 0) / 3),
        startPromptOpen: Boolean(startPromptCard && !startPromptCard.classList.contains('hidden')),
        streak: state.streak,
        catchesTotal: state.catchesTotal,
        roundEscapes: state.roundEscapes,
        roundHints: state.roundHints,
        roundAttempts: state.roundAttempts,
        playRadiusM: state.playRadiusM,
        indoorPlayMode: state.indoorPlayMode,
        indoorRoom: { ...state.indoorRoom },
        outdoorAreaMode: state.outdoorAreaMode,
        indoorPlayMode: state.indoorPlayMode,
        hasPlayedIndoorBefore: !!state.hasPlayedIndoorBefore,
        savedIndoorRoom: hasActiveIndoorRoom()
          ? { widthM: state.indoorRoom.widthM, lengthM: state.indoorRoom.lengthM }
          : null,
        hasPlayedOutdoorBefore: !!state.hasPlayedOutdoorBefore,
        activeCustomZoneId: state.customZone ? state.customZone.activeZoneId : null,
        activeLinearRouteId: state.linearRoute ? state.linearRoute.activeRouteId : null,
        linearTurnAngleDeg: state.linearRoute ? state.linearRoute.turnAngleDeg : 25,
        outdoorSpawnMinM: state.outdoorSpawnMinM,
        outdoorSpawnMaxM: state.outdoorSpawnMaxM,
        walkGoalCount: state.walkGoalCount,
        walkGoalProgress: state.walkGoalProgress,
        indoorRadiusM: state.indoorRadiusM,
        indoorCatchRadiusM: state.indoorCatchRadiusM,
        jumpLureM: state.jumpLureM,
        strideM: state.strideM,
        strideProfile: state.strideProfile,
        adaptiveStride: state.adaptiveStride,
        indoorSteps: indoorPdr.steps,
        indoorJumps: indoorPdr.jumps,
        lastStrideM: indoorPdr.lastStrideM,
        activeRadiusM: activePlayRadiusM(),
        captureRadiusM: captureRadius(),
        riddlesActive: isRiddlesActive(),
        movementChallengesEnabled: state.movementChallengesEnabled,
        movementChallengesActive: isMovementChallengesActive(),
        homePortalActive: isHomePortalActive(),
        homePortalOverride: state.homePortalOverride,
        portalCarryCap: getPortalCarryCapacity(),
        portalDeliveredTotal: state.portalDeliveredTotal,
        ttsBufferCount: ttsCache.size,
        carriedCreatures: state.carriedCreatures.map((c) => ({ ...c })),
        activeMovement: state.activeMovement ? {
          creatureId: state.activeMovement.target.arch.id,
          id: state.activeMovement.challenge.id,
          tier: state.activeMovement.challenge.tier,
          action: state.activeMovement.challenge.action,
          targetCount: state.activeMovement.challenge.targetCount,
          calmSafe: state.activeMovement.challenge.calmSafe,
          progress: state.activeMovement.progress,
          hintsUsed: state.activeMovement.hintsUsed,
          maxHints: state.activeMovement.maxHints
        } : null,
        tutorialStep: state.tutorialStep,
        tutorialPendingAction: state.tutorialPendingAction,
        callHomeActive: state.callHomeActive,
        indoorFallbackControls: state.indoorFallbackControls,
        gpsSignalLost: state.gpsSignalLost,
        gpsAccuracy: state.gpsAccuracy,
        gpsOrigin: state.gpsOrigin ? { ...state.gpsOrigin } : null,
        permissions: { ...state.permissions },
        player: { ...state.player },
        parkCenter: { ...state.parkCenter },
        safeSpots: state.safeSpots.map((s) => ({ ...s })),
        customZone: {
          phase: state.customZone.phase,
          draftCount: state.customZone.draftCorners.length,
          announcedLoopClose: !!state.customZone.announcedLoopClose,
          activeZoneId: state.customZone.activeZoneId,
          activeZone: state.customZone.activeZone ? { ...state.customZone.activeZone } : null,
          localPoly: state.customZone.localPoly.map((p) => ({ ...p })),
          metrics: state.customZone.metrics ? { ...state.customZone.metrics } : null
        },
        linearRoute: {
          recording: !!state.linearRoute.recording,
          turnAngleDeg: state.linearRoute.turnAngleDeg,
          draftCount: state.linearRoute.draftPoints.length,
          draftPoints: state.linearRoute.draftPoints.map((p) => ({ ...p })),
          activeRouteId: state.linearRoute.activeRouteId,
          activeRoute: state.linearRoute.activeRoute ? { ...state.linearRoute.activeRoute } : null,
          localLine: state.linearRoute.localLine.map((p) => ({ ...p })),
          lastEndpointReached: state.linearRoute.lastEndpointReached
        },
        lastShareUrl: state.lastShareUrl,
        recordingActive: isOutdoorRecordingActive(),
        osm: { active: state.osm.active, mode: state.osm.mode, avoidStairs: state.osm.avoidStairs, statusKey: state.osm.statusKey, counts: { ...state.osm.counts } },
        pendingRespawns: state.pendingRespawns.map((r) => ({ ...r })),
        activeRiddle: state.activeRiddle ? {
          creatureId: state.activeRiddle.target.arch.id,
          key: state.activeRiddle.riddle.key,
          isSoundMatch: !!state.activeRiddle.riddle.isSoundMatch,
          q: state.activeRiddle.riddle.q,
          choices: state.activeRiddle.riddle.choices.slice(),
          correct: state.activeRiddle.riddle.correct,
          selectedIdx: state.activeRiddle.selectedIdx
        } : null,
        targets: state.targets.map((tg, idx) => {
          const dx = tg.x - state.player.x;
          const dy = tg.y - state.player.y;
          return {
            idx,
            uid: tg.uid,
            id: tg.arch.id,
            name: tg.arch.names[state.lang],
            x: tg.x,
            y: tg.y,
            found: tg.found,
            dist: Math.hypot(dx, dy),
            relDeg: relativeAngleDeg(dx, dy, state.player.heading),
            elapsedSec: tg.elapsedSec,
            timeLimitSec: tg.timeLimitSec,
            wrongTries: tg.wrongTries
          };
        })
      }),
      setPlayer: ({ x, y, heading } = {}) => {
        const prevX = state.player.x;
        const prevY = state.player.y;
        if (typeof x === 'number' && Number.isFinite(x)) state.player.x = x;
        if (typeof y === 'number' && Number.isFinite(y)) state.player.y = y;
        if (typeof heading === 'number' && Number.isFinite(heading)) {
          state.player.heading = normalizeDeg(heading);
          indoorPdr.headingDeg = state.player.heading;
        }
        if (state.player.x !== prevX || state.player.y !== prevY) {
          recordPlayerMovement(prevX, prevY, state.player.x, state.player.y);
        }
        tick();
        renderUI(undefined, true);
        return { ...state.player };
      },
      turn: (deltaDeg) => {
        state.player.heading = normalizeDeg(state.player.heading + (Number(deltaDeg) || 0));
        indoorPdr.headingDeg = state.player.heading;
        tick();
        renderUI(undefined, true);
        return state.player.heading;
      },
      walkTowardCreature: (indexOrId = 0, stepM = 1.0, alignHeading = true) => {
        const tg = resolveTarget(indexOrId);
        if (!tg) return null;
        const dx = tg.x - state.player.x;
        const dy = tg.y - state.player.y;
        const dist = Math.hypot(dx, dy);
        if (alignHeading && dist > 1e-6) {
          state.player.heading = normalizeDeg((Math.atan2(dx, dy) * 180) / Math.PI);
        }
        const move = Math.min(dist, Math.max(0, Number(stepM) || 0));
        const prevX = state.player.x;
        const prevY = state.player.y;
        if (dist > 1e-6) {
          state.player.x += (dx / dist) * move;
          state.player.y += (dy / dist) * move;
          recordPlayerMovement(prevX, prevY, state.player.x, state.player.y);
        }
        tick();
        renderUI(undefined, true);
        return Math.hypot(tg.x - state.player.x, tg.y - state.player.y);
      },
      walkAwayFromCreature: (indexOrId = 0, stepM = 1.0) => {
        const tg = resolveTarget(indexOrId);
        if (!tg) return null;
        const dx = state.player.x - tg.x;
        const dy = state.player.y - tg.y;
        const dist = Math.hypot(dx, dy);
        const nx = dist > 1e-6 ? dx / dist : Math.sin((state.player.heading * Math.PI) / 180);
        const ny = dist > 1e-6 ? dy / dist : Math.cos((state.player.heading * Math.PI) / 180);
        const prevX = state.player.x;
        const prevY = state.player.y;
        state.player.x += nx * (Number(stepM) || 0);
        state.player.y += ny * (Number(stepM) || 0);
        recordPlayerMovement(prevX, prevY, state.player.x, state.player.y);
        tick();
        renderUI(undefined, true);
        return Math.hypot(tg.x - state.player.x, tg.y - state.player.y);
      },
      setCreatures: (specs = []) => {
        clearTargets();
        const rules = getActiveLevelRules();
        specs.forEach((sp, i) => {
          const arch = CREATURES.find((c) => c.id === sp.id) || CREATURES[i % CREATURES.length];
          state.targets.push(createTarget(arch, Number(sp.x) || 0, Number(sp.y) || 0, rules, {
            uid: sp.uid || `sim-${arch.id}-${i}`,
            noTimeout: sp.noTimeout !== undefined ? !!sp.noTimeout : false,
            moveAngle: sp.moveAngle,
            lastPlayedAt: sp.lastPlayedAt
          }));
        });
        tick();
        renderUI(undefined, true);
        return state.targets.length;
      },
      moveCreature: (indexOrId, { x, y } = {}) => {
        const tg = resolveTarget(indexOrId);
        if (!tg) return false;
        if (typeof x === 'number' && Number.isFinite(x)) tg.x = x;
        if (typeof y === 'number' && Number.isFinite(y)) tg.y = y;
        tick();
        renderUI(undefined, true);
        return true;
      },
      spawnEncounter: ({ creatureId = 'cricket', distM = 5, bearingRelDeg = 0, noTimeout = true } = {}) => {
        clearTargets();
        const arch = CREATURES.find((c) => c.id === creatureId) || CREATURES[0];
        const absRad = (normalizeDeg(state.player.heading + bearingRelDeg) * Math.PI) / 180;
        const x = state.player.x + Math.sin(absRad) * distM;
        const y = state.player.y + Math.cos(absRad) * distM;
        state.targets.push(createTarget(arch, x, y, getActiveLevelRules(), {
          uid: `enc-${arch.id}-${nowEpoch()}`,
          noTimeout: !!noTimeout,
          lastPlayedAt: nowPerf() - 5000
        }));
        tick();
        renderUI(undefined, true);
        return { x, y };
      },
      gps: {
        start: () => enableGpsMode(),
        emitFix: ({ lat, lon, accuracy = 8 } = {}) => {
          if (typeof devSim.geoWatchSuccess === 'function') {
            devSim.geoWatchSuccess({ coords: { latitude: lat, longitude: lon, accuracy } });
            return true;
          }
          return false;
        },
        emitLocalMeters: ({ x = 0, y = 0, accuracy = 8, origin = null } = {}) => {
          const g = metersToGps(x, y, origin);
          if (typeof devSim.geoWatchSuccess === 'function') {
            devSim.geoWatchSuccess({ coords: { latitude: g.lat, longitude: g.lon, accuracy } });
            return true;
          }
          return false;
        },
        emitNoisyFix: ({ x = 0, y = 0, jitterM = 2.0, accuracy = 12 } = {}) => {
          const ang = rand() * Math.PI * 2;
          const r = rand() * jitterM;
          const g = metersToGps(x + Math.sin(ang) * r, y + Math.cos(ang) * r);
          if (typeof devSim.geoWatchSuccess === 'function') {
            devSim.geoWatchSuccess({ coords: { latitude: g.lat, longitude: g.lon, accuracy } });
            return true;
          }
          return false;
        },
        walkRoute: (waypoints = [], stepM = 2.0, accuracy = 6) => {
          if (!Array.isArray(waypoints) || !waypoints.length) return 0;
          let fixes = 0;
          let curX = state.player.x;
          let curY = state.player.y;
          for (const wp of waypoints) {
            const tx = Number(wp.x) || 0;
            const ty = Number(wp.y) || 0;
            const segDist = Math.hypot(tx - curX, ty - curY);
            const steps = Math.max(1, Math.ceil(segDist / Math.max(0.5, stepM)));
            for (let s = 1; s <= steps; s++) {
              const nx = curX + ((tx - curX) * s) / steps;
              const ny = curY + ((ty - curY) * s) / steps;
              const g = metersToGps(nx, ny);
              if (typeof devSim.geoWatchSuccess === 'function') {
                devSim.geoWatchSuccess({ coords: { latitude: g.lat, longitude: g.lon, accuracy } });
                fixes++;
              }
              advanceClock(500, 100);
            }
            curX = tx;
            curY = ty;
          }
          return fixes;
        },
        loseSignal: (code = 2, message = 'GPS signal lost') => {
          if (typeof devSim.geoWatchError === 'function') {
            devSim.geoWatchError({ code, message });
            return true;
          }
          return false;
        },
        recover: async ({ x = 0, y = 0, accuracy = 6 } = {}) => {
          devSim.permissions.geolocation = 'granted';
          if (state.mode !== 'gps' || !devSim.geoWatchSuccess) {
            await enableGpsMode();
          }
          const g = metersToGps(x, y);
          if (typeof devSim.geoWatchSuccess === 'function') {
            devSim.geoWatchSuccess({ coords: { latitude: g.lat, longitude: g.lon, accuracy } });
            return true;
          }
          return false;
        }
      },
      sensors: {
        setPolarity: (sign = null) => {
          devSim.polaritySign = (sign === -1 || sign === 1) ? sign : undefined;
        },
        setCompass: (deg, { absolute = true, jitterDeg = 0, ios = false } = {}) => {
          const noisy = normalizeDeg((Number(deg) || 0) + (jitterDeg ? (rand() - 0.5) * 2 * jitterDeg : 0));
          if (ios) {
            handleOrientation({ type: 'deviceorientation', webkitCompassHeading: noisy, _forceSimGyro: true });
          } else {
            handleOrientation({
              type: absolute ? 'deviceorientationabsolute' : 'deviceorientation',
              absolute: !!absolute,
              alpha: normalizeDeg(360 - noisy),
              _forceSimGyro: true
            });
          }
          tick();
          return state.player.heading;
        },
        setGyro: (headingClockDeg, { jitterDeg = 0 } = {}) => {
          const noisy = normalizeDeg((Number(headingClockDeg) || 0) + (jitterDeg ? (rand() - 0.5) * 2 * jitterDeg : 0));
          handleOrientation({ type: 'deviceorientation', absolute: false, alpha: normalizeDeg(360 - noisy), _forceSimGyro: true });
          tick();
          return state.player.heading;
        },
        walkIndoorSteps: (count = 1, { intervalMs = 520, vertAmp = 2.4, hz = 60, iosPolarity = false } = {}) => {
          if (!devSim.clockOverride) {
            devSim.clockOverride = true;
            devSim.perfMs = state.lastTickAt || performance.now();
            devSim.epochMs = Date.now();
          }
          const prevPol = devSim.polaritySign;
          if (iosPolarity) devSim.polaritySign = -1;
          const pol = detectGravityPolaritySign();
          const dtMs = 1000 / hz;
          const feedRest = (durMs) => {
            const nRest = Math.max(1, Math.round(durMs / dtMs));
            for (let r = 0; r < nRest; r++) {
              devSim.perfMs += dtMs;
              devSim.epochMs += dtMs;
              handleDeviceMotionEvent({
                accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 * pol },
                acceleration: { x: 0, y: 0, z: 0 }
              });
            }
          };
          if (!indoorPdr.bpInitialized) feedRest(220);
          const n = Math.max(0, Math.floor(Number(count) || 0));
          for (let s = 0; s < n; s++) {
            const samplesPerStep = Math.max(8, Math.round(intervalMs / dtMs));
            for (let k = 0; k < samplesPerStep; k++) {
              devSim.perfMs += dtMs;
              devSim.epochMs += dtMs;
              const phase = (k / samplesPerStep) * 2 * Math.PI;
              const vertWave = -0.85 * vertAmp * Math.cos(phase) + 0.30 * vertAmp * Math.sin(2 * phase);
              const swayX = 0.25 * vertAmp * Math.sin(phase * 0.5);
              handleDeviceMotionEvent({
                accelerationIncludingGravity: { x: swayX * pol, y: 0, z: (9.81 + vertWave) * pol },
                acceleration: { x: swayX, y: 0, z: vertWave }
              });
            }
          }
          feedRest(200);
          devSim.polaritySign = prevPol;
          renderUI(undefined, true);
          return { ...state.player };
        },
        turnGyro3D: (deltaDeg = 45, { durationMs = 500, upright80 = false, wobbleAmp = 0, hz = 60 } = {}) => {
          if (!devSim.clockOverride) {
            devSim.clockOverride = true;
            devSim.perfMs = state.lastTickAt || performance.now();
            devSim.epochMs = Date.now();
          }
          const pol = detectGravityPolaritySign();
          const pitchRad = ((upright80 ? 80 : 15) * Math.PI) / 180;
          const uy = Math.sin(pitchRad);
          const uz = Math.cos(pitchRad);
          const dtMs = 1000 / hz;
          const samples = Math.max(6, Math.round(durationMs / dtMs));
          const settleN = Math.round(220 / dtMs);
          indoorPdr.mahony.reset();
          for (let r = 0; r < settleN; r++) {
            devSim.perfMs += dtMs;
            devSim.epochMs += dtMs;
            handleDeviceMotionEvent({
              accelerationIncludingGravity: { x: 0, y: 9.81 * uy * pol, z: 9.81 * uz * pol },
              acceleration: { x: 0, y: 0, z: 0 },
              rotationRate: { alpha: 0, beta: 0, gamma: 0 }
            });
          }
          const yawRateDegPerSec = (deltaDeg / (samples * dtMs)) * 1000;
          for (let k = 0; k < samples; k++) {
            devSim.perfMs += dtMs;
            devSim.epochMs += dtMs;
            const wob = wobbleAmp * Math.sin((k / samples) * 4 * Math.PI);
            handleDeviceMotionEvent({
              accelerationIncludingGravity: {
                x: 0.4 * wob * pol,
                y: (9.81 + wob) * uy * pol,
                z: (9.81 + wob) * uz * pol
              },
              acceleration: { x: 0.4 * wob, y: wob * uy, z: wob * uz },
              rotationRate: {
                alpha: -yawRateDegPerSec * uz,
                beta: 0,
                gamma: -yawRateDegPerSec * uy
              }
            });
          }
          for (let r = 0; r < 10; r++) {
            devSim.perfMs += dtMs;
            devSim.epochMs += dtMs;
            handleDeviceMotionEvent({
              accelerationIncludingGravity: { x: 0, y: 9.81 * uy * pol, z: 9.81 * uz * pol },
              acceleration: { x: 0, y: 0, z: 0 },
              rotationRate: { alpha: 0, beta: 0, gamma: 0 }
            });
          }
          renderUI(undefined, true);
          return state.player.heading;
        },
        tapScreen: ({ hz = 60 } = {}) => {
          if (!devSim.clockOverride) {
            devSim.clockOverride = true;
            devSim.perfMs = state.lastTickAt || performance.now();
            devSim.epochMs = Date.now();
          }
          const pol = detectGravityPolaritySign();
          const dtMs = 1000 / hz;
          const spikes = [0, 0, -0.55, +1.35, -0.35, 0, 0, 0];
          for (const sp of spikes) {
            devSim.perfMs += dtMs;
            devSim.epochMs += dtMs;
            handleDeviceMotionEvent({
              accelerationIncludingGravity: { x: 0, y: 0, z: (9.81 + sp) * pol },
              acceleration: { x: 0, y: 0, z: sp }
            });
          }
          for (let r = 0; r < 12; r++) {
            devSim.perfMs += dtMs;
            devSim.epochMs += dtMs;
            handleDeviceMotionEvent({
              accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 * pol },
              acceleration: { x: 0, y: 0, z: 0 }
            });
          }
          renderUI(undefined, true);
          return indoorPdr.steps;
        },
        jump: ({ hz = 60 } = {}) => {
          if (!devSim.clockOverride) {
            devSim.clockOverride = true;
            devSim.perfMs = state.lastTickAt || performance.now();
            devSim.epochMs = Date.now();
          }
          const pol = detectGravityPolaritySign();
          const dtMs = 1000 / hz;
          for (let r = 0; r < 12; r++) {
            devSim.perfMs += dtMs;
            devSim.epochMs += dtMs;
            handleDeviceMotionEvent({
              accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 * pol },
              acceleration: { x: 0, y: 0, z: 0 }
            });
          }
          for (let i = 0; i < 6; i++) {
            devSim.perfMs += dtMs;
            devSim.epochMs += dtMs;
            handleDeviceMotionEvent({
              accelerationIncludingGravity: { x: 0, y: 0, z: 13.2 * pol },
              acceleration: { x: 0, y: 0, z: 13.2 - 9.81 }
            });
          }
          for (let i = 0; i < 11; i++) {
            devSim.perfMs += dtMs;
            devSim.epochMs += dtMs;
            handleDeviceMotionEvent({
              accelerationIncludingGravity: { x: 0, y: 0, z: 1.4 * pol },
              acceleration: { x: 0, y: 0, z: 1.4 - 9.81 }
            });
          }
          const post = [18.5, 19.2, 14.0, 8.8, 11.1, 10.9, 9.81, 9.81];
          for (const mag of post) {
            devSim.perfMs += dtMs;
            devSim.epochMs += dtMs;
            handleDeviceMotionEvent({
              accelerationIncludingGravity: { x: 0, y: 0, z: mag * pol },
              acceleration: { x: 0, y: 0, z: mag - 9.81 }
            });
          }
          for (let r = 0; r < 24; r++) {
            devSim.perfMs += dtMs;
            devSim.epochMs += dtMs;
            handleDeviceMotionEvent({
              accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 * pol },
              acceleration: { x: 0, y: 0, z: 0 }
            });
          }
          renderUI(undefined, true);
          return { jumps: indoorPdr.jumps, steps: indoorPdr.steps };
        },
        shakePhone: () => {
          const lastShakeRef = Math.max(state.lastShakeAt || 0, indoorPdr.lastShakeMs || 0);
          if (!devSim.clockOverride) {
            devSim.clockOverride = true;
            devSim.perfMs = Math.max(2500, state.lastTickAt || performance.now());
            devSim.epochMs = Date.now();
          } else if (devSim.perfMs - lastShakeRef <= 1850) {
            devSim.perfMs = lastShakeRef + 1900;
          }
          const pol = detectGravityPolaritySign();
          handleDeviceMotionEvent({ accelerationIncludingGravity: { x: 16 * pol, y: 0, z: 9.81 * pol }, acceleration: { x: 15.5, y: 0, z: 0 } });
          devSim.perfMs += 160;
          devSim.epochMs += 160;
          handleDeviceMotionEvent({ accelerationIncludingGravity: { x: -16 * pol, y: 0, z: 9.81 * pol }, acceleration: { x: -15.5, y: 0, z: 0 } });
          renderUI(undefined, true);
        },
        setUnavailable: (flag = true) => {
          devSim.sensorsUnavailable = !!flag;
        }
      },
      permissions: {
        set: ({ geolocation, orientation, motion } = {}) => {
          if (geolocation !== undefined) devSim.permissions.geolocation = geolocation;
          if (orientation !== undefined) devSim.permissions.orientation = orientation;
          if (motion !== undefined) devSim.permissions.motion = motion;
          return { ...devSim.permissions };
        }
      },
      world: {
        loadMockOsm: async (overpassData, origin = null) => {
          devSim.mockOsmPayload = overpassData;
          return fetchOsmMapForOrigin(origin);
        },
        setNetworkMode: (mode = 'online') => {
          devSim.networkMode = mode;
        },
        isPointSafe: (x, y, forSpawn = true) => isPointSafe(x, y, forSpawn)
      },
      lifecycle: {
        setHidden: (hidden) => {
          try {
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => !!hidden });
            Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
          } catch (_) {}
          document.dispatchEvent(new Event('visibilitychange'));
        },
        interruptAudio: () => {
          if (audioCtx && typeof audioCtx._setSimState === 'function') {
            audioCtx._setSimState('interrupted');
          } else if (audioCtx && typeof audioCtx.suspend === 'function') {
            try { audioCtx.suspend(); } catch (_) {}
          }
        },
        resumeAudio: async () => {
          await ensureAudioRunning();
          recoverForegroundSession();
          return audioCtx ? audioCtx.state : 'uninitialized';
        }
      },
      audio: {
        computeDistanceCues: (distM, radiusM, indoor) => computeDistanceCues(distM, radiusM, indoor),
        distanceSysKey: (distM) => distanceSysKey(distM),
        inspect: () => ({
          ctxState: audioCtx ? audioCtx.state : 'uninitialized',
          masterVolume: masterGain ? masterGain.gain.value : parseFloat(volSlider.value),
          isVoiceSpeaking: isVoiceSpeaking(),
          lastSpokenText: devSim.lastSpokenText,
          srLiveText: srLive ? srLive.textContent : '',
          sfxLoadedIds: Object.keys(sfxBuffers),
          lastPortalBeaconDuck: state.lastPortalBeaconDuck ?? 1.0,
          homePanner: homePanner ? {
            distGain: homePanner.distGain.gain.value,
            wetGain: homePanner.wetSend ? homePanner.wetSend.gain.value : 0,
            pinnaHz: homePanner.pinnaLPF.frequency.value,
            leftGain: homePanner.leftGain.gain.value,
            rightGain: homePanner.rightGain.gain.value,
            leftDelay: homePanner.leftDelay.delayTime.value,
            rightDelay: homePanner.rightDelay.delayTime.value,
            leftShadowHz: homePanner.leftShadow.frequency.value,
            rightShadowHz: homePanner.rightShadow.frequency.value
          } : null,
          targets: state.targets.map((tg) => {
            const dx = tg.x - state.player.x;
            const dy = tg.y - state.player.y;
            const dist = Math.hypot(dx, dy);
            const relDeg = relativeAngleDeg(dx, dy, state.player.heading);
            const p = tg.panner;
            return {
              id: tg.arch.id,
              found: tg.found,
              dist,
              relDeg,
              lastDuckGain: tg.lastDuckGain ?? 1.0,
              panner: p ? {
                distGain: p.distGain.gain.value,
                wetGain: p.wetSend ? p.wetSend.gain.value : 0,
                pinnaHz: p.pinnaLPF.frequency.value,
                leftGain: p.leftGain.gain.value,
                rightGain: p.rightGain.gain.value,
                leftDelay: p.leftDelay.delayTime.value,
                rightDelay: p.rightDelay.delayTime.value,
                leftShadowHz: p.leftShadow.frequency.value,
                rightShadowHz: p.rightShadow.frequency.value
              } : null
            };
          })
        }),
        setClipData: (kind, key, b64) => {
          if (!EMBEDDED_AUDIO[kind]) EMBEDDED_AUDIO[kind] = {};
          if (b64 === null || b64 === undefined) delete EMBEDDED_AUDIO[kind][key];
          else EMBEDDED_AUDIO[kind][key] = b64;
          if (kind === 'tts') ttsCache.delete(key);
          if (kind === 'sfx') { delete sfxBuffers[key]; sfxLoadPromise = null; }
        }
      },
      actions: {
        start: () => setGameRunning(true, false),
        pause: () => setGameRunning(false, false),
        hint: () => announceNearest(),
        beckon: () => beckonNearestCreature(),
        checkInHome: (resetHeading = false) => recenterIndoorHome(false, resetHeading),
        interact: () => interactWithNearest(),
        answerRiddle: (idx) => submitRiddleAnswer(idx),
        startMovementChallenge: (forcedId = null) => {
          const nearest = getNearestUnfound();
          return nearest ? startMovementChallenge(nearest.target, forcedId) : false;
        },
        movementStep: () => state.activeMovement ? recordMovementAction(state.activeMovement.challenge.action, true) : false,
        skipMovement: () => skipMovementChallenge(),
        deliverPortal: () => deliverCarriedToPortal({ manualCheckIn: true }),
        startTutorial: () => startTutorial(),
        repeatTutorial: () => repeatTutorialInstruction(),
        skipTutorial: () => endTutorial(false),
        enableIndoor: (autoStart = true) => enableIndoorMode(autoStart),
        enableSim: () => enableSimMode(),
        enableGps: () => enableGpsMode(),
        callHome: () => toggleCallHome(),
        switchTab: (tab) => switchTab(tab, false),
        headset: (gesture, source = 'media') => handleHeadsetAction(gesture, source)
      }
    };
  }

  // Boot cleanly in Icelandic (Indoor Mode by default, restoring saved preferences)
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  state.usedRiddleKeys = loadUsedRiddleKeys();
  state.usedMovementIds = loadUsedMovementIds();
  loadPrefs();
  if (state.customZone.activeZoneId) {
    loadCustomZoneById(state.customZone.activeZoneId, { silent: true });
  }
  if (state.linearRoute.activeRouteId) {
    loadLinearRouteById(state.linearRoute.activeRouteId, { silent: true });
  }
  loadExternalAudioBundle(state.lang);
  if (state.mode === 'indoor') attachIndoorOrientationListeners();
  spawnParkTargets(false);
  renderRoutes();
  applyLanguage();
  tryImportShareFromUrl();
})();

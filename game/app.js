(() => {
  'use strict';
  const PdrMotion = (typeof window !== 'undefined' && window.AudioGameEngine && window.AudioGameEngine.PdrMotion)
    ? window.AudioGameEngine.PdrMotion
    : null;
  const Geo = (typeof window !== 'undefined' && window.AudioGameEngine && window.AudioGameEngine.SpatialGeometry)
    ? window.AudioGameEngine.SpatialGeometry
    : null;
  const SpatialAudio = (typeof window !== 'undefined' && window.AudioGameEngine && window.AudioGameEngine.SpatialAudio)
    ? window.AudioGameEngine.SpatialAudio
    : null;
  const VoicePlayer = (typeof window !== 'undefined' && window.AudioGameEngine && window.AudioGameEngine.VoicePlayer)
    ? window.AudioGameEngine.VoicePlayer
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
  const HljodleitStorage = (typeof window !== 'undefined' && window.HljodleitStorage)
    ? window.HljodleitStorage
    : null;
  if (!PdrMotion) throw new Error('AudioGameEngine.PdrMotion must be loaded before game/app.js');
  if (!Geo) throw new Error('AudioGameEngine.SpatialGeometry must be loaded before game/app.js');
  if (!SpatialAudio) throw new Error('AudioGameEngine.SpatialAudio must be loaded before game/app.js');
  if (!VoicePlayer) throw new Error('AudioGameEngine.VoicePlayer must be loaded before game/app.js');
  if (!GpsNav) throw new Error('AudioGameEngine.GpsNavigator must be loaded before game/app.js');
  if (!AudioWorld) throw new Error('AudioGameEngine.AudioWorld must be loaded before game/app.js');
  if (!HljodleitSounds) throw new Error('HljodleitSounds must be loaded before game/app.js');
  if (!HljodleitI18N) throw new Error('HljodleitI18N must be loaded before game/app.js');
  if (!HljodleitContent) throw new Error('HljodleitContent must be loaded before game/app.js');
  if (!HljodleitRules) throw new Error('HljodleitRules must be loaded before game/app.js');
  if (!HljodleitStorage) throw new Error('HljodleitStorage must be loaded before game/app.js');
  let _rawLocalStorage = null;
  try { _rawLocalStorage = (typeof localStorage !== 'undefined') ? localStorage : null; } catch (_) { _rawLocalStorage = null; }
  const storage = HljodleitStorage.createStorage(_rawLocalStorage, {
    onStatusChange: (status) => {
      try {
        if (typeof t !== 'function' || typeof speakSystem !== 'function') return;
        const L = t();
        const sb = (typeof $ === 'function') ? $('storageStatusBanner') : null;
        if (status === 'session_memory' || status === 'unavailable') {
          if (sb && L.msgStorageSessionOnly) {
            setTextIfChanged(sb, L.msgStorageSessionOnly);
            sb.classList.remove('hidden');
          }
          if (L.msgStorageSessionOnly) speakSystem(L.msgStorageSessionOnly, false);
        } else if (status === 'recovered') {
          if (sb) {
            setTextIfChanged(sb, '');
            sb.classList.add('hidden');
          }
          if (L.msgStorageRecovered) speakSystem(L.msgStorageRecovered, false);
        }
      } catch (_) {}
    }
  });
  const safeStore = storage.rawStore;
  const { I18N, HELP_CONTENT } = HljodleitI18N;
  const {
    CREATURES, CREATURE_FACTS, MOVEMENT_HINTS, MOVEMENT_CHALLENGES, STORYBOOK_CHAPTERS, OSM_PRESETS,
    SOUND_CATEGORIES, SOUND_LESSONS, SOUND_QUIZ_ITEMS, PRACTICE_EXERCISES
  } = HljodleitContent;
  const { getLevelConfig, getLevelForScore, getMismatchHintId } = HljodleitRules;
  const {
    computeDistanceCues, HeadShadowPanner, computeBufferNormGain,
    base64ToArrayBuffer, createAudioGraph, assertPlaybackAudioSession,
    buildSilentWavDataUri, triggerHaptic: haptic
  } = SpatialAudio;
  const {
    normalizeDeg, smoothHeading, relativeAngleDeg, clockFaceFromRelDeg, snapMetersForSpeech,
    gpsToMeters, computeLatLonPathMeters, roundCoord6,
    isPolygonSelfIntersecting, computePolygonMetrics,
    isInsideRectBounds, getPolylineTurnVertices, simplifyLinearRoutePoints,
    parseOverpassToLocalMap, evaluateOsmPointSafety,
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
    lastSpokenText: '',
    reactionClipsPlayed: []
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

  const TRAILING_ICON_RE = /^(.*?)\s+((?:[\p{Extended_Pictographic}\p{Emoji_Presentation}\u2190-\u21FF\u25A0-\u27BF\u2B00-\u2BFF]\uFE0F?\s*)+)$/u;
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
    if (state.riddlesUserOverride === 'on' && chkRiddlesEnabled && chkRiddlesEnabled.checked) return true;
    if (state.introHunt && state.introHunt.active) return false;
    if (state.riddlesUserOverride === 'off' && !chkRiddlesEnabled.checked) return false;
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
      calmMode: state.ageProfile === 'under6' || !!(chkCalmMode && chkCalmMode.checked),
      activeCountPref: state.activeCountPref,
      riddlesActive: isRiddlesActive()
    });
  }

  // =========================================================================
  // 3 & 4. Binaural Spatializer (engine/spatial-audio.js) & Sound Pack (game/sounds.js)
  // =========================================================================
  // CREATURE_FACTS loaded from game/content.js
  function getCreatureById(id, fallbackFirst = true) {
    const found = id ? CREATURES.find((c) => c && c.id === id) : null;
    return found || (fallbackFirst ? (CREATURES[0] || null) : null);
  }

  function getCreatureSfxId(creatureOrId) {
    if (!creatureOrId) return '';
    const c = typeof creatureOrId === 'string' ? getCreatureById(creatureOrId, false) : creatureOrId;
    if (c && typeof c.sfxId === 'string' && c.sfxId.trim()) return c.sfxId.trim();
    if (c && typeof c.id === 'string' && c.id.trim()) return c.id.trim();
    return typeof creatureOrId === 'string' ? creatureOrId.trim() : '';
  }

  function getCreatureSfxBuffer(creatureOrId) {
    const sfxId = getCreatureSfxId(creatureOrId);
    return (sfxId && sfxBuffers) ? (sfxBuffers[sfxId] || null) : null;
  }

  function getCreatureSfxNormGain(creatureOrId, defaultGain = 1.0) {
    const sfxId = getCreatureSfxId(creatureOrId);
    return (sfxId && sfxNormGains && Number.isFinite(sfxNormGains[sfxId])) ? sfxNormGains[sfxId] : defaultGain;
  }

  function getCreatureFact(creatureOrId, lang = state.lang) {
    const c = typeof creatureOrId === 'string' ? getCreatureById(creatureOrId, false) : creatureOrId;
    const id = typeof creatureOrId === 'string' ? creatureOrId : (c && c.id);
    const fromObj = c && c.facts && (c.facts[lang] || c.facts.en || c.facts.is);
    if (fromObj) return fromObj;
    const fromMap = id && CREATURE_FACTS && CREATURE_FACTS[id] && (CREATURE_FACTS[id][lang] || CREATURE_FACTS[id].en || CREATURE_FACTS[id].is);
    return fromMap || '';
  }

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
    lastOrientationPacketAt: 0,
    lastMotionEventAt: 0,
    lastGyroValidAt: 0,
    indoorSensorWatchdogAnchorAt: 0,
    indoorSensorGapWindow: [],
    strideProfile: 'child_older', // 'child_young' | 'child_older' | 'adult' | 'custom'
    adaptiveStride: true,
    personalStrideM: null,
    personalSwingRef: null,
    personalStrideSource: null, // 'calibrated' | 'manual' | null
    strideActiveSource: 'age_default', // 'age_default' | 'preset' | 'manual' | 'calibrated'
    lastUiRenderAt: 0,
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
    indoorPlayMode: 'radius', // 'radius' | 'room'
    hasPlayedIndoorBefore: false,
    introHuntCompleted: false,
    introAwaitingChoice: false,
    indoorTrackingConfidence: 'reliable', // 'reliable' | 'interrupted' | 'confirm_required'
    unobservedMotionWhileSuspended: false,
    hiddenAtMs: null,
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
    walkGoalCount: 0, // 0 = off | 3 | 5 | 8 outdoor rescues
    walkGoalProgress: 0,
    gpsOrigin: null,
    gpsOriginAccuracy: Infinity,
    gpsAccuracy: null,
    gpsLatestLatLon: null,
    gpsReceiptLagMs: 0,
    lastDisplayedReady: null,
    lastGpsMoveAt: 0,
    lastOutdoorStepAt: 0,
    outdoorMotionSeenAt: 0,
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
    lastRawCompassDeg: null,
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
  function startTickLoop() {
    if (!tickTimer) tickTimer = setInterval(tick, 65);
  }
  function stopTickLoop() {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  }
  let sfxLoadPromise = null;
  let sfxLoadInFlight = false;
  let sfxLoadGen = 0;
  const SFX_DECODE_TIMEOUT_MS = 6000;
  const sfxBuffers = {};
  const sfxNormGains = {};
  const MAX_TTS_BUFFER_CACHE = 40;
  const IS_STANDALONE_AUDIO = Boolean(EMBEDDED_AUDIO && EMBEDDED_AUDIO.tts && Object.keys(EMBEDDED_AUDIO.tts).length > 0);
  // Retain active SpeechSynthesisUtterance objects until onend/onerror so Safari/WebKit never GCs them mid-sentence
  const activeSynthUtterances = new Set();
  const MAX_ACTIVE_SYNTH_UTTERANCES = 8;
  function trackSynthUtterance(utt) {
    if (!utt) return;
    while (activeSynthUtterances.size >= MAX_ACTIVE_SYNTH_UTTERANCES) {
      const oldest = activeSynthUtterances.values().next().value;
      activeSynthUtterances.delete(oldest);
    }
    activeSynthUtterances.add(utt);
  }

  const voice = VoicePlayer.createVoicePlayer({
    bundle: EMBEDDED_AUDIO,
    isStandalone: IS_STANDALONE_AUDIO,
    maxTtsCache: MAX_TTS_BUFFER_CACHE,
    getCtx: () => audioCtx,
    getVoiceBus: () => voiceBus,
    getLang: () => state.lang,
    getVolume: () => (volSlider ? parseFloat(volSlider.value) : 0.85),
    isSpeechAllowed: () => !chkSrMode.checked && chkSpeech.checked,
    ensureAudioRunning: () => ensureAudioRunning(),
    onSfxUpdated: () => {
      if (audioCtx) {
        sfxLoadPromise = null;
        loadEmbeddedSfx();
      }
    },
    onStopAll: () => {
      state.voiceSeqId++;
      state.collectionPreviewPlaying = false;
      activeSynthUtterances.clear();
      clearTestAudioTimers();
      if (state.riddleAudioTimerId) {
        clearSchedTimeout(state.riddleAudioTimerId);
        state.riddleAudioTimerId = null;
      }
      updateContinuousSpeechDucking();
    },
    onStateChange: () => updateContinuousSpeechDucking(),
    nowPerf: () => nowPerf()
  });

  function clearTtsBuffers() { voice.clearTtsBuffers(); }

  const soundHistory = [];
  function recordMeaningfulSound(lessonId) {
    if (!lessonId || (typeof practiceState !== 'undefined' && practiceState && practiceState.open)) return;
    if (lessonId === 'footstep_tick' && chkStepSounds && !chkStepSounds.checked) return;
    if (soundHistory.length && soundHistory[0].lessonId === lessonId) {
      soundHistory[0].at = nowPerf();
      return;
    }
    soundHistory.unshift({ lessonId, at: nowPerf() });
    if (soundHistory.length > 5) soundHistory.length = 5;
  }

  const sounds = HljodleitSounds.createSoundPack({
    audio: SpatialAudio,
    getCtx: () => audioCtx,
    getSfxBus: () => sfxBus,
    getVoiceBus: () => voiceBus,
    isStepSoundsEnabled: () => Boolean(chkStepSounds && chkStepSounds.checked),
    haptic
  });
  const learningSounds = HljodleitSounds.createSoundPack({
    audio: SpatialAudio,
    getCtx: () => audioCtx,
    getSfxBus: () => sfxBus,
    getVoiceBus: () => voiceBus,
    isStepSoundsEnabled: () => true,
    haptic
  });
  const wrapTrackedSound = (fn, lessonId) => (...args) => {
    recordMeaningfulSound(lessonId);
    return fn(...args);
  };
  const playAlignmentChime = wrapTrackedSound(sounds.playAlignmentChime, 'alignment_chime');
  const playCelebrationFanfare = wrapTrackedSound(sounds.playCelebrationFanfare, 'catch_fanfare');
  const playLevelUpFanfare = wrapTrackedSound(sounds.playLevelUpFanfare, 'level_up_fanfare');
  const playRespawnChime = wrapTrackedSound(sounds.playRespawnChime, 'respawn_chime');
  const playTimerTick = wrapTrackedSound(sounds.playTimerTick, 'timer_tick');
  const playBoundaryRustle = wrapTrackedSound(sounds.playBoundaryRustle, 'boundary_warn');
  const playScurrySound = wrapTrackedSound(sounds.playScurrySound, 'scurry_sound');
  const playCallHomeBeacon = wrapTrackedSound(sounds.playCallHomeBeacon, 'home_guidance');
  const playFairytalePortalBeacon = wrapTrackedSound(sounds.playFairytalePortalBeacon, 'portal_beacon');
  const playFairytalePortalOpenFanfare = wrapTrackedSound(sounds.playFairytalePortalOpenFanfare, 'portal_delivered');
  const playHeadsetAck = wrapTrackedSound(sounds.playHeadsetAck, 'headset_ack');
  const playRoomCornerChime = wrapTrackedSound(sounds.playRoomCornerChime, 'room_corner');
  const playRoomFinishChord = wrapTrackedSound(sounds.playRoomFinishChord, 'room_finish');
  const playMovementStepNote = wrapTrackedSound(sounds.playMovementStepNote, 'movement_step');
  const playMovementMismatchTone = wrapTrackedSound(sounds.playMovementMismatchTone, 'movement_mismatch');
  const playBeckonChime = wrapTrackedSound(sounds.playBeckonChime, 'beckon_chime');
  const playLinearEndChime = wrapTrackedSound(sounds.playLinearEndChime, 'trail_end_chime');
  const playLinearTurnAheadChime = wrapTrackedSound(sounds.playLinearTurnAheadChime, 'turn_ahead_warn');
  const playHomeCheckInChime = wrapTrackedSound(sounds.playHomeCheckInChime, 'home_checkin');
  const playNearExcitementChirp = wrapTrackedSound(sounds.playNearExcitementChirp, 'near_chirp');
  const {
    playFootstepSound, playCompassTick, playHomeBrookPulse, playFallbackCreatureNote,
    playTestSweepTone, playLinearAutoTurnPing, playJumpNearChime,
    playZoneLoopClosePing, playIndoorJumpFallbackChime, playAmbientBreezePulse,
    playStoryKnockMotif, playStorySfx, stopStorySfx
  } = sounds;
  const StoryBank = (typeof window !== 'undefined' && window.HljodleitStory) ? window.HljodleitStory : null;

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
  const btnCviCallHome = $('btnCviCallHome');
  const btnCviPause = $('btnCviPause');
  const btnCviExit = $('btnCviExit');
  const chkModeIndoor = $('chkModeIndoor');
  const chkModeOutdoor = $('chkModeOutdoor');
  const pillModeIndoor = $('pillModeIndoor');
  const pillModeOutdoor = $('pillModeOutdoor');
  const homeLangSelect = $('homeLangSelect');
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
  const btnWelcomeLearn = $('btnWelcomeLearn');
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
  const btnCloseQuickSettingsBottom = $('btnCloseQuickSettingsBottom');
  const quickSettingsDrawer = $('quickSettingsDrawer');
  const quickIndoorPane = $('quickIndoorPane');
  const quickOutdoorPane = $('quickOutdoorPane');
  const spawnPresetSelect = $('spawnPresetSelect');
  const secSpawnCustom = $('secSpawnCustom');
  const chkSpawnExact = $('chkSpawnExact');
  const btnOpenIndoorQuick = $('btnOpenIndoorQuick');
  const visualSubTogglesWrap = $('visualSubTogglesWrap');
  const indoorHeadingSelect = $('indoorHeadingSelect');
  const chkIndoorStepTick = $('chkIndoorStepTick');
  const btnCheckUpdate = $('btnCheckUpdate');
  const btnCleanUpdate = $('btnCleanUpdate');
  const btnOpenOutdoorQuick = $('btnOpenOutdoorQuick');
  const btnCopyDiag = $('btnCopyDiag');
  const btnSendReport = $('btnSendReport');
  const bugReportNoteInput = $('bugReportNoteInput');
  const reportStatusText = $('reportStatusText');
  const betaBannerWrap = $('betaBannerWrap');
  const betaReportBanner = $('betaReportBanner');
  const betaReportNoteInput = $('betaReportNoteInput');
  const btnBetaSendReport = $('btnBetaSendReport');
  const betaReportStatusText = $('betaReportStatusText');
  const BUG_REPORT_ENDPOINT = 'https://hljodleit-bug-report.hljodleit.workers.dev/report';
  const PENDING_REPORT_KEY = 'soundseekers_pending_report_v1';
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
  const spawnMinVal = $('spawnMinVal');
  const spawnMaxVal = $('spawnMaxVal');
  const btnSpawnMinDec = $('btnSpawnMinDec');
  const btnSpawnMinInc = $('btnSpawnMinInc');
  const btnSpawnMaxDec = $('btnSpawnMaxDec');
  const btnSpawnMaxInc = $('btnSpawnMaxInc');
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
  const chkAmbientBreeze = $('chkAmbientBreeze');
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
  const btnRiddlePause = $('btnRiddlePause');
  const btnMovementPause = $('btnMovementPause');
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
  const startPromptIndoorReturningView = $('startPromptIndoorReturningView');
  const startPromptIndoorConfigView = $('startPromptIndoorConfigView');
  const startPromptIndoorBackWrap = $('startPromptIndoorBackWrap');
  const btnStartPromptIndoorSame = $('btnStartPromptIndoorSame');
  const btnStartPromptIndoorChange = $('btnStartPromptIndoorChange');
  const btnStartPromptIndoorBack = $('btnStartPromptIndoorBack');
  const btnStartPromptIndoorGo = $('btnStartPromptIndoorGo');
  const btnStartPromptMapRoom = $('btnStartPromptMapRoom');
  const btnStartPromptSame = $('btnStartPromptSame');
  const startPromptOutdoorSummary = $('startPromptOutdoorSummary');
  const startPromptOutdoorRadius = $('startPromptOutdoorRadius');
  const startPromptOutdoorRadiusVal = $('startPromptOutdoorRadiusVal');
  const btnStartPromptOsmArea = $('btnStartPromptOsmArea');
  const btnStartPromptRadius = $('btnStartPromptRadius');
  const btnStartPromptArea = $('btnStartPromptArea');
  const btnStartPromptLinear = $('btnStartPromptLinear');
  const btnStartPromptCustomize = $('btnStartPromptCustomize');
  const btnStartPromptCancel = $('btnStartPromptCancel');
  const btnNavLearn = $('btnNavLearn');
  const btnWelcomePlayNow = $('btnWelcomePlayNow');
  const sumWelcomeOptions = $('sumWelcomeOptions');
  const audioRecoveryBanner = $('audioRecoveryBanner');
  const audioRecoveryTitle = $('audioRecoveryTitle');
  const audioRecoveryDesc = $('audioRecoveryDesc');
  const btnAudioRecoveryRetry = $('btnAudioRecoveryRetry');
  const btnAudioRecoveryRestart = $('btnAudioRecoveryRestart');
  const btnAudioRecoveryExit = $('btnAudioRecoveryExit');
  const positionRecoveryBanner = $('positionRecoveryBanner');
  const posRecoveryTitle = $('posRecoveryTitle');
  const posRecoveryDesc = $('posRecoveryDesc');
  const posRecoveryStationaryWrap = $('posRecoveryStationaryWrap');
  const btnPosRecoveryStationary = $('btnPosRecoveryStationary');
  const btnPosRecoveryRecenter = $('btnPosRecoveryRecenter');
  const introNextActionCard = $('introNextActionCard');
  const introNextTitle = $('introNextTitle');
  const introNextDesc = $('introNextDesc');
  const btnIntroNextHunt = $('btnIntroNextHunt');
  const btnIntroOpenCollection = $('btnIntroOpenCollection');
  const sessionControlRowWrap = $('sessionControlRowWrap');
  const btnRestartHunt = $('btnRestartHunt');
  const btnExitHunt = $('btnExitHunt');
  const indoorRoomCard = $('indoorRoomCard');
  const indoorRoomTitle = $('indoorRoomTitle');
  const indoorRoomStatus = $('indoorRoomStatus');
  const indoorRoomNameInput = $('indoorRoomNameInput');
  const indoorRoomList = $('indoorRoomList');
  const roomCorner2Wrap = $('roomCorner2Wrap');
  const btnRoomCorner2 = $('btnRoomCorner2');
  const roomFinishWrap = $('roomFinishWrap');
  const btnRoomFinish = $('btnRoomFinish');
  const btnRoomCancel = $('btnRoomCancel');
  const btnQuickMapRoom = $('btnQuickMapRoom');
  const btnClearRoomWrap = $('btnClearRoomWrap');
  const btnClearIndoorRoom = $('btnClearIndoorRoom');
  const strideCalStartWrap = $('strideCalStartWrap');
  const btnStrideCalStart = $('btnStrideCalStart');
  const strideCalActiveWrap = $('strideCalActiveWrap');
  const btnStrideCalFinish = $('btnStrideCalFinish');
  const btnStrideCalCancel = $('btnStrideCalCancel');
  const strideCalStatus = $('strideCalStatus');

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
    return AudioWorld.evaluatePlayerBoundary({
      mode: 'indoor',
      playerX: state.player.x,
      playerY: state.player.y,
      homeCenter: state.parkCenter,
      activeRadiusM: activePlayRadiusM(),
      indoorRoom: isIndoorRoomActive() ? state.indoorRoom : null
    });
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
    if (state.outdoorAreaMode === 'area' || state.outdoorAreaMode === 'linear') {
      return Math.min(250, Math.max(25, Math.round(getOutdoorSpawnRange().maxM * 1.25)));
    }
    return state.playRadiusM || 35;
  }

  function captureRadius() {
    // Room-friendly tutorial catch radius in Indoor Mode (1.25m), Outdoor (4.2m), Phone (2.2m)
    if (state.tutorialStep > 0) return state.mode === 'indoor' ? 1.25 : (state.mode === 'gps' ? 4.2 : 2.2);
    const rules = getActiveLevelRules();
    if (state.mode === 'indoor') {
      return Math.max(0.8, Math.min(1.5, state.indoorCatchRadiusM || 1.0));
    }
    // Decoupled from playRadiusM so changing boundary size never shifts catch difficulty;
    // dynamically padded for live GPS accuracy so tree-cover jitter never blocks a catch,
    // without declaring "right in front of you" 5–6 m early when GPS is accurate.
    const base = 3.4;
    let r = Math.max(2.8, base * rules.captureScale);
    if (state.mode === 'gps' && typeof state.gpsAccuracy === 'number' && Number.isFinite(state.gpsAccuracy)) {
      r = Math.max(r, Math.min(5.0, state.gpsAccuracy * 0.40));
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

  function pruneInactiveWebAudioLangs(activeLang) { voice.pruneInactiveLangs(activeLang); }
  function hasEmbeddedLangAudio(lang) { return voice.hasLangAudio(lang); }
  function loadExternalAudioBundle(targetLang) { return voice.loadExternalBundle(targetLang); }

  function decodeSfxWithTimeout(ctx, rawBuf, timeoutMs = SFX_DECODE_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let timerId = null;
      const finish = (isErr, val) => {
        if (settled) return;
        settled = true;
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        if (isErr) reject(val);
        else resolve(val);
      };
      if (typeof setTimeout === 'function') {
        timerId = setTimeout(() => finish(true, new Error('sfx_decode_timeout')), timeoutMs);
      }
      try {
        Promise.resolve(ctx.decodeAudioData(rawBuf)).then(
          (buf) => finish(false, buf),
          (err) => finish(true, err)
        );
      } catch (syncErr) {
        finish(true, syncErr);
      }
    });
  }

  async function loadEmbeddedSfx() {
    if (!audioCtx || !EMBEDDED_AUDIO.sfx) return;
    const needSfx = Object.keys(EMBEDDED_AUDIO.sfx).length === 0;
    const needLang = !hasEmbeddedLangAudio(state.lang);
    if (needSfx) {
      // Trigger both fetches, but only await the tiny SFX pack so creature audio never waits behind a 14 MB TTS download
      loadExternalAudioBundle(state.lang);
      const sfxP = voice.getExternalSfxPromise();
      if (sfxP) await sfxP;
    } else if (needLang) {
      loadExternalAudioBundle(state.lang);
    }
    if (sfxLoadPromise) return sfxLoadPromise;
    sfxLoadInFlight = true;
    const myGen = ++sfxLoadGen;
    let hadDecodeFailure = false;
    const myPromise = Promise.all(
      Object.entries(EMBEDDED_AUDIO.sfx).map(async ([cid, b64]) => {
        if (sfxBuffers[cid] || !b64) return;
        try {
          const rawSfx = (voice && typeof voice.getSfxArrayBuffer === 'function')
            ? voice.getSfxArrayBuffer(cid)
            : base64ToArrayBuffer(b64);
          if (!rawSfx || !rawSfx.byteLength) return;
          const decoded = await decodeSfxWithTimeout(audioCtx, rawSfx);
          if (myGen !== sfxLoadGen) return;
          sfxBuffers[cid] = decoded;
          sfxNormGains[cid] = computeBufferNormGain(decoded);
        } catch (err) {
          if (myGen === sfxLoadGen) hadDecodeFailure = true;
          console.warn('SFX decode failed:', cid, err);
        }
      })
    ).finally(() => {
      if (sfxLoadPromise === myPromise) {
        sfxLoadInFlight = false;
        if (hadDecodeFailure) sfxLoadPromise = null;
      }
      if (myGen === sfxLoadGen && state.running && !isBrowsingMenus() && state.introHunt && state.introHunt.active && audioCtx && audioCtx.state === 'running') {
        const activeIntro = state.targets.find((tg) => tg && !tg.found);
        if (activeIntro && !activeIntro._audioPlayedSuccessfully) {
          if (getCreatureSfxBuffer(activeIntro.arch)) {
            playCreatureSfx(activeIntro, 1.0);
          } else if (hadDecodeFailure) {
            showAudioRecoveryBanner();
          }
        }
      } else if (myGen === sfxLoadGen && hadDecodeFailure && state.running && !isBrowsingMenus() && Array.isArray(state.targets)) {
        const missingActive = state.targets.some((tg) => tg && !tg.found && !getCreatureSfxBuffer(tg.arch));
        if (missingActive) showAudioRecoveryBanner();
      }
    });
    sfxLoadPromise = myPromise;
    return myPromise;
  }

  function playSilentUnlockBuffer() {
    SpatialAudio.playSilentUnlockBuffer(audioCtx);
  }

  function initAudio(opts) {
    const skipResume = Boolean(opts && opts.skipResume);
    assertPlaybackAudioSession();
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      const graph = createAudioGraph(AudioContextClass, {
        volume: parseFloat(volSlider.value),
        wetGainValue: 0.55,
        shouldResume: () => state.running,
        isHidden: () => (typeof document !== 'undefined' && Boolean(document.hidden)),
        onResumeFailed: () => {
          if (state.running && !isBrowsingMenus()) showAudioRecoveryBanner();
        }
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
    if (!skipResume && audioCtx && audioCtx.state !== 'running') {
      safeResumeAudioContext(false);
    }
    playSilentUnlockBuffer();
  }

  let audioResumePromise = null;
  let audioResumeSeq = 0;
  let lastAudioResumeAttemptAt = 0;
  let audioResumeRejectedUntilGesture = false;
  let audioResumeRejectCount = 0;
  function safeResumeAudioContext(fromGesture = false) {
    if (!audioCtx || audioCtx.state === 'running') return null;
    if (fromGesture) {
      audioResumeRejectedUntilGesture = false;
    } else if (audioResumeRejectedUntilGesture) {
      return null;
    }
    if (audioResumePromise) return audioResumePromise;
    const mySeq = ++audioResumeSeq;
    try {
      const p = Promise.resolve(audioCtx.resume()).then(() => {
        if (mySeq !== audioResumeSeq) return;
        audioResumeRejectedUntilGesture = false;
        audioResumeRejectCount = 0;
        lastAudioResumeAttemptAt = 0;
      }).catch(() => {
        if (mySeq !== audioResumeSeq || !audioCtx || audioCtx.state === 'running') return;
        audioResumeRejectCount++;
        if (!fromGesture) audioResumeRejectedUntilGesture = true;
        recordDiag('audio', 'resume_rejected');
      }).finally(() => {
        if (audioResumePromise === p) audioResumePromise = null;
      });
      if (audioCtx.state !== 'running') audioResumePromise = p;
      return p;
    } catch (_) {
      if (mySeq === audioResumeSeq && audioCtx && audioCtx.state !== 'running') {
        audioResumeRejectCount++;
        if (!fromGesture) audioResumeRejectedUntilGesture = true;
        recordDiag('audio', 'resume_rejected');
      }
      return null;
    }
  }
  async function ensureAudioRunning(fromGesture = false) {
    initAudio({ skipResume: true });
    if (!audioCtx || audioCtx.state === 'running') return;
    if (fromGesture) {
      audioResumeRejectedUntilGesture = false;
    } else if (audioResumeRejectedUntilGesture) {
      return;
    }
    const now = nowPerf();
    if (audioResumePromise) {
      const inflight = audioResumePromise;
      let waitTimer = null;
      let timedOut = false;
      try {
        await Promise.race([
          inflight,
          new Promise((resolve) => { waitTimer = setTimeout(() => { timedOut = true; resolve(); }, 250); })
        ]);
      } catch (_) {
      } finally {
        if (waitTimer) clearTimeout(waitTimer);
        if (timedOut && audioResumePromise === inflight) audioResumePromise = null;
      }
      return;
    }
    if (!fromGesture && now - lastAudioResumeAttemptAt < 250) return;
    lastAudioResumeAttemptAt = now;
    let timerId = null;
    let timedOut = false;
    const mySeq = ++audioResumeSeq;
    const rawResume = Promise.resolve(audioCtx.resume()).then(() => {
      if (mySeq !== audioResumeSeq) return;
      audioResumeRejectedUntilGesture = false;
      audioResumeRejectCount = 0;
      lastAudioResumeAttemptAt = 0;
    }).catch(() => {
      if (mySeq !== audioResumeSeq || !audioCtx || audioCtx.state === 'running') return;
      audioResumeRejectCount++;
      if (!fromGesture) audioResumeRejectedUntilGesture = true;
      recordDiag('audio', 'resume_rejected');
    });
    const tracked = rawResume.finally(() => {
      if (audioResumePromise === tracked) audioResumePromise = null;
    });
    if (audioCtx.state === 'running') {
      lastAudioResumeAttemptAt = 0;
      return;
    }
    audioResumePromise = tracked;
    try {
      await Promise.race([
        tracked,
        new Promise((resolve) => { timerId = setTimeout(() => { timedOut = true; resolve(); }, 250); })
      ]);
    } catch (_) {
    } finally {
      if (timerId) clearTimeout(timerId);
      if (timedOut && audioResumePromise === tracked) audioResumePromise = null;
    }
  }

  function isVoiceSpeaking() { return voice.isSpeaking(); }

  let lastDuckAudioCtx = null;
  let lastDuckTargetGain = NaN;
  let lastDuckGpsMuted = null;

  function updateContinuousSpeechDucking() {
    if (!audioCtx || !sfxBus) return;
    const gpsMuted = Boolean(state.mode === 'gps' && state.running && !isGpsReady());
    const targetGain = gpsMuted ? 0 : (isVoiceSpeaking() ? 0.28 : 1.0);
    if (lastDuckAudioCtx === audioCtx && lastDuckTargetGain === targetGain && lastDuckGpsMuted === gpsMuted) {
      return;
    }
    lastDuckAudioCtx = audioCtx;
    lastDuckTargetGain = targetGain;
    lastDuckGpsMuted = gpsMuted;
    // Duck wet reverb bus consistently with direct sfxBus during speech so distant reflections do not overpower voice.
    const reverbTarget = targetGain;
    const nowT = Number.isFinite(audioCtx.currentTime) ? audioCtx.currentTime : 0;
    const tau = gpsMuted ? 0.025 : 0.04;
    try {
      if (typeof sfxBus.gain.setTargetAtTime === 'function') {
        sfxBus.gain.setTargetAtTime(targetGain, nowT, tau);
      } else {
        sfxBus.gain.value = targetGain;
      }
      if (gpsMuted) sfxBus.gain.value = 0;
    } catch (_) {
      try { sfxBus.gain.value = targetGain; } catch (__) {}
    }
    if (reverbBus && reverbBus.gain) {
      try {
        if (typeof reverbBus.gain.setTargetAtTime === 'function') {
          reverbBus.gain.setTargetAtTime(reverbTarget, nowT, tau);
        } else {
          reverbBus.gain.value = reverbTarget;
        }
        if (gpsMuted) reverbBus.gain.value = 0;
      } catch (_) {
        try { reverbBus.gain.value = reverbTarget; } catch (__) {}
      }
    }
  }

  function stopAllTargetSfxSources() {
    if (!Array.isArray(state.targets)) return;
    for (const tg of state.targets) {
      if (tg && tg._activeSfxSource) {
        try { tg._activeSfxSource.stop(); } catch (_) {}
        tg._activeSfxSource = null;
      }
    }
  }

  function silenceDirectionalAudioForGpsLoss() {
    stopAllTargetSfxSources();
    updateContinuousSpeechDucking();
  }

  function isAudioContextUnavailable() {
    return Boolean(audioCtx && audioCtx.state !== 'running');
  }

  function isAudioRecoveryBlocking() {
    return Boolean(state.audioRecoveryOpen);
  }

  function checkAudioReadinessForGameplayAction(target) {
    if (isAudioRecoveryBlocking()) return false;
    if (isAudioContextUnavailable()) {
      if (state.running && !isBrowsingMenus() && (audioCtx.state === 'interrupted' || audioCtx.state === 'closed' || !audioResumePromise)) {
        showAudioRecoveryBanner();
      }
      return false;
    }
    if (state.introHunt && state.introHunt.active) {
      if (!audioCtx || audioCtx.state !== 'running') return false;
      if (target) {
        if (!getCreatureSfxBuffer(target.arch)) {
          if (!sfxLoadInFlight && state.running && !isBrowsingMenus()) showAudioRecoveryBanner();
          return false;
        }
        if (!target._audioPlayedSuccessfully) {
          return false;
        }
      }
    }
    return true;
  }

  function playCreatureSfx(tg, duckGain = 1.0) {
    if (!tg || !tg.panner) return false;
    if (!audioCtx || audioCtx.state !== 'running') {
      if (isAudioContextUnavailable() && state.running && !isBrowsingMenus() && (audioCtx.state === 'interrupted' || audioCtx.state === 'closed' || !audioResumePromise)) {
        showAudioRecoveryBanner();
      }
      return false;
    }
    if (tg._activeSfxSource) {
      try { tg._activeSfxSource.stop(); } catch (_) {}
      tg._activeSfxSource = null;
    }
    updateContinuousSpeechDucking();
    tg.lastRippleAt = nowPerf();
    tg.lastDuckGain = duckGain;
    const buf = getCreatureSfxBuffer(tg && tg.arch);
    if (buf) {
      try {
        const src = audioCtx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = 0.96 + rand() * 0.08;
        const g = audioCtx.createGain();
        const normGain = getCreatureSfxNormGain(tg && tg.arch, 1.0);
        g.gain.value = 0.92 * normGain * duckGain;
        src.connect(g).connect(tg.panner.input);
        tg._activeSfxSource = src;
        src.onended = () => {
          if (tg._activeSfxSource === src) tg._activeSfxSource = null;
        };
        src.start();
        tg._audioPlayedSuccessfully = true;
        if (state.introHunt && state.introHunt.active) {
          state.introHunt.audioVerified = true;
        }
        if (state.audioRecoveryOpen) {
          hideAudioRecoveryBanner();
          flushPendingTutorialActionIfReady();
        }
        return true;
      } catch (_) {
        if (state.running && !isBrowsingMenus()) {
          showAudioRecoveryBanner();
        }
        return false;
      }
    } else {
      if (sfxLoadInFlight) return false;
      if (state.running && !isBrowsingMenus()) {
        showAudioRecoveryBanner();
      } else {
        playFallbackCreatureNote(tg.panner.input, duckGain);
      }
      return false;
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

  function stopActiveVoiceNodesOnly(opts) { voice.stopActiveNodesOnly(opts); }
  function stopAllVoice() { voice.stopAll(); }

  function hasNativeSpeechVoice(locale) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !window.speechSynthesis.getVoices) return false;
    const prefix = (locale || '').split('-')[0].toLowerCase();
    const voices = window.speechSynthesis.getVoices() || [];
    return voices.some((v) => v.lang && v.lang.toLowerCase().startsWith(prefix));
  }

  function playSysClipQueue(sysKeys, onEnded = null, queueOpts = null) {
    const opts = (queueOpts && typeof queueOpts === 'object')
      ? Object.assign({ onEnded, category: 'sys' }, queueOpts)
      : { onEnded, category: 'sys' };
    return voice.playClipQueue(sysKeys, opts);
  }

  function playPiperClip(creatureId, lineKey, fallbackText, onEnded = null, interrupt = true) {
    if (fallbackText) addLog(fallbackText);
    let fallbackOwnsEnd = false;
    let endFired = false;
    const fireEndOnce = () => {
      if (endFired) return;
      endFired = true;
      if (typeof onEnded === 'function') onEnded();
    };
    return voice.playClip(creatureId, lineKey, {
      onEnded: () => { if (!fallbackOwnsEnd) fireEndOnce(); },
      interrupt,
      onFallback: (shouldInt) => {
        if (fallbackText) {
          fallbackOwnsEnd = true;
          speakSystem(fallbackText, shouldInt, null, true, fireEndOnce);
        }
      }
    });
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
        { deg: -90, dist: 3.0, delay: 0 },
        { deg: 0, dist: 3.0, delay: 340 },
        { deg: 90, dist: 3.0, delay: 680 },
        { deg: 180, dist: 3.0, delay: 1020 },
        { deg: 0, dist: 1.4, delay: 1360 },
        { deg: 0, dist: 9.0, delay: 1700 }
      ];
      steps.forEach(({ deg, dist, delay }) => {
        testAudioTimers.push(schedTimeout(() => {
          if (!audioCtx || activeTestPanner !== testPanner) return;
          testPanner.update(dist, deg, 12, chkHeadShadow ? chkHeadShadow.checked : true, state.mode === 'indoor');
          playTestSweepTone(testPanner.input, 620);
        }, delay));
      });
      testAudioTimers.push(schedTimeout(() => {
        if (activeTestPanner === testPanner) activeTestPanner = null;
        testPanner.disconnect();
        playPiperClip('cricket', 'win', null, null, true);
      }, 2120));
    } else {
      playPiperClip('cricket', 'win', t().msgAudioTest, null, true);
    }
  }

  // VoiceOver-safe focus helpers: never yank focus unexpectedly, ONLY relocate focus when a focused card/panel hides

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
    try {
      if (typeof el.getBoundingClientRect === 'function' && typeof window !== 'undefined' && typeof el.scrollIntoView === 'function') {
        const rect = el.getBoundingClientRect();
        const vh = window.innerHeight || 0;
        if (vh > 0 && (rect.top < 0 || rect.bottom > vh)) {
          el.scrollIntoView({ block: 'nearest' });
        }
      }
    } catch (_) {}
  }

  function isElementFocusableVisible(el) {
    if (!el || typeof el.focus !== 'function' || el.disabled) return false;
    let cur = el;
    while (cur && cur !== document.body) {
      if (cur.classList && cur.classList.contains('hidden')) return false;
      if (typeof cur.hasAttribute === 'function' && (cur.hasAttribute('inert') || cur.getAttribute('aria-hidden') === 'true')) return false;
      cur = cur.parentNode;
    }
    return true;
  }

  function restorePlayFocus() {
    if (state.activeTab !== 'play') return;
    if (riddleCard && !riddleCard.classList.contains('hidden')) {
      if (!state.running && btnRiddlePause && !btnRiddlePause.disabled) { focusSafely(btnRiddlePause); return; }
      if (riddleTitle) { focusSafely(riddleTitle); return; }
    }
    if (movementCard && !movementCard.classList.contains('hidden')) {
      if (!state.running && btnMovementPause && !btnMovementPause.disabled) { focusSafely(btnMovementPause); return; }
      if (btnMovementStep && !btnMovementStep.disabled) { focusSafely(btnMovementStep); return; }
      if (movementTitle) { focusSafely(movementTitle); return; }
    }
    if (tutorialCard && !tutorialCard.classList.contains('hidden')) {
      if (tutorialTitle) { focusSafely(tutorialTitle); return; }
    }
    if (portalBanner && !portalBanner.classList.contains('hidden') && isPortalDeliveryPending()) {
      if (btnDeliverPortal && !btnDeliverPortal.disabled) { focusSafely(btnDeliverPortal); return; }
    }
    if (cviFocusCard && !cviFocusCard.classList.contains('hidden')) {
      if (btnCviHint && !btnCviHint.disabled) focusSafely(btnCviHint);
      else if (btnCviAction && !btnCviAction.disabled) focusSafely(btnCviAction);
      else if (btnCviPause) focusSafely(btnCviPause);
      return;
    }
    if (btnAnnounce && !btnAnnounce.disabled) focusSafely(btnAnnounce);
    else if (btnStart) focusSafely(btnStart);
  }

  function isBrowsingMenus() {
    return Boolean(
      state.quickDrawerOpen ||
      state.activeTab !== 'play' ||
      (typeof practiceState !== 'undefined' && practiceState && practiceState.open) ||
      (typeof storyState !== 'undefined' && storyState && storyState.open)
    );
  }

  function syncQuickDrawerMode(drawerJustOpened = false) {
    const L = t();
    const isIndoor = state.quickDrawerPane ? (state.quickDrawerPane === 'indoor') : (state.mode === 'indoor');
    if (quickIndoorPane) quickIndoorPane.classList.toggle('hidden', !isIndoor);
    if (quickOutdoorPane) quickOutdoorPane.classList.toggle('hidden', isIndoor);
    if ($('quickDrawerTitle')) {
      setLabelWithIcon($('quickDrawerTitle'), isIndoor ? L.quickDrawerTitleIndoor : L.quickDrawerTitleOutdoor);
    }
    if (btnQuickSettings) {
      setAttrIfChanged(btnQuickSettings, 'aria-label', state.mode === 'indoor' ? L.quickSettingsAriaIndoor : L.quickSettingsAriaOutdoor);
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

  function setBackgroundInert(el, isolated) {
    if (!el) return;
    const isCurrentlyIsolated = el.getAttribute('aria-hidden') === 'true' && el.hasAttribute('inert');
    if (isolated) {
      if (isCurrentlyIsolated) return;
      el.setAttribute('aria-hidden', 'true');
      el.setAttribute('inert', '');
      try { el.inert = true; } catch (_) {}
    } else {
      if (!el.hasAttribute('aria-hidden') && !el.hasAttribute('inert')) return;
      el.removeAttribute('aria-hidden');
      el.removeAttribute('inert');
      try { el.inert = false; } catch (_) {}
    }
  }

  let modalIsoCache = null;
  let lastModalIsoKey = '';

  function syncModalIsolation() {
    const isVisible = (el) => Boolean(el && !el.classList.contains('hidden'));
    if (!modalIsoCache) {
      const storyCardEl = $('storyPlayerCard');
      const learningCardEl = $('learningHubCard');
      modalIsoCache = {
        storyCardEl,
        learningCardEl,
        shellBg: [$('appHeader'), $('modeSwitchBar'), $('shareImportBanner'), $('mainNav'), $('mainContent')],
        outerBg: [$('appHeader'), $('modeSwitchBar'), $('shareImportBanner'), $('mainNav')],
        tabPanels: [$('panelPlay'), $('panelCollection'), $('panelSettings')],
        playCardSiblings: [
          betaBannerWrap, welcomeCard, $('tutorialCard'), $('victoryCard'), $('riddleCard'), $('movementCard'),
          portalBanner, indoorBoundaryBanner, audioRecoveryBanner, positionRecoveryBanner, introNextActionCard,
          learningCardEl, startPromptCard, indoorRoomCard, cviFocusCard,
          mainPlayCard, $('simControls'), radarCard
        ]
      };
    }
    const { storyCardEl, learningCardEl, shellBg, outerBg, tabPanels, playCardSiblings } = modalIsoCache;
    const nonBlockingToast = Boolean(state.levelBannerOpen && state.running);
    if (victoryCard) {
      setAttrIfChanged(victoryCard, 'role', nonBlockingToast ? 'region' : 'dialog');
      setAttrIfChanged(victoryCard, 'aria-modal', nonBlockingToast ? 'false' : 'true');
    }
    let activeIdx = -1;
    let activeMode = '';
    let activeEl = null;
    let isolateSrLive = false;
    if (state.quickDrawerOpen && isVisible(quickSettingsDrawer)) { activeIdx = 0; activeEl = quickSettingsDrawer; activeMode = 'drawer'; isolateSrLive = true; }
    else if (isVisible(storyCardEl)) { activeIdx = 1; activeEl = storyCardEl; activeMode = 'story'; isolateSrLive = true; }
    else if (isVisible(learningCardEl)) { activeIdx = 2; activeEl = learningCardEl; activeMode = 'play'; isolateSrLive = true; }
    else if (isVisible(startPromptCard)) { activeIdx = 3; activeEl = startPromptCard; activeMode = 'play'; isolateSrLive = true; }
    else if (isVisible(indoorRoomCard)) { activeIdx = 4; activeEl = indoorRoomCard; activeMode = 'play'; isolateSrLive = true; }
    else if (isVisible(audioRecoveryBanner)) { activeIdx = 5; activeEl = audioRecoveryBanner; activeMode = 'play'; isolateSrLive = false; }
    else if (isVisible(positionRecoveryBanner)) { activeIdx = 6; activeEl = positionRecoveryBanner; activeMode = 'play'; isolateSrLive = false; }
    else if (isVisible(riddleCard)) { activeIdx = 7; activeEl = riddleCard; activeMode = 'play'; isolateSrLive = false; }
    else if (isVisible(movementCard)) { activeIdx = 8; activeEl = movementCard; activeMode = 'play'; isolateSrLive = false; }
    else if (isVisible(victoryCard) && !nonBlockingToast) { activeIdx = 9; activeEl = victoryCard; activeMode = 'play'; isolateSrLive = false; }
    else if (isVisible(welcomeCard)) { activeIdx = 10; activeEl = welcomeCard; activeMode = 'play'; isolateSrLive = false; }

    const isoKey = `${activeIdx}|${activeMode}|${isolateSrLive ? 1 : 0}|${nonBlockingToast ? 1 : 0}`;
    if (isoKey === lastModalIsoKey) return;
    lastModalIsoKey = isoKey;

    const shouldIsolate = new Set();
    if (activeIdx >= 0) {
      if (activeMode === 'drawer') {
        for (let i = 0; i < shellBg.length; i++) if (shellBg[i]) shouldIsolate.add(shellBg[i]);
      } else if (activeMode === 'story') {
        for (let i = 0; i < outerBg.length; i++) if (outerBg[i]) shouldIsolate.add(outerBg[i]);
        for (let i = 0; i < tabPanels.length; i++) if (tabPanels[i]) shouldIsolate.add(tabPanels[i]);
      } else {
        for (let i = 0; i < outerBg.length; i++) if (outerBg[i]) shouldIsolate.add(outerBg[i]);
        for (let i = 0; i < playCardSiblings.length; i++) {
          const el = playCardSiblings[i];
          if (el && el !== activeEl) shouldIsolate.add(el);
        }
      }
      if (isolateSrLive && srLive) shouldIsolate.add(srLive);
    }

    for (let i = 0; i < shellBg.length; i++) setBackgroundInert(shellBg[i], shouldIsolate.has(shellBg[i]));
    for (let i = 0; i < tabPanels.length; i++) setBackgroundInert(tabPanels[i], shouldIsolate.has(tabPanels[i]));
    for (let i = 0; i < playCardSiblings.length; i++) setBackgroundInert(playCardSiblings[i], shouldIsolate.has(playCardSiblings[i]));
    if (srLive) setBackgroundInert(srLive, shouldIsolate.has(srLive));
  }

  let quickDrawerReturnFocusEl = null;
  function setQuickDrawerOpen(open, restoreTarget = 'auto') {
    const nextOpen = Boolean(open);
    const wasOpen = Boolean(state.quickDrawerOpen);
    const wasFocusedInside = !nextOpen && isFocusInside(quickSettingsDrawer);
    if (nextOpen && !wasOpen) {
      quickDrawerReturnFocusEl = (typeof document !== 'undefined' && document.activeElement && document.activeElement !== document.body && !(welcomeCard && isFocusInside(welcomeCard)))
        ? document.activeElement
        : null;
    }
    state.quickDrawerOpen = nextOpen;
    if (nextOpen && typeof storyState !== 'undefined' && storyState && storyState.open && storyState.playing && typeof pauseStoryPlayer === 'function') {
      pauseStoryPlayer();
    }
    if (!nextOpen) {
      state.quickDrawerPane = null;
    }
    if (nextOpen) {
      if (cviFocusCard) cviFocusCard.classList.add('hidden');
      if (mainPlayCard) mainPlayCard.classList.remove('hidden');
    }
    syncQuickDrawerMode(nextOpen && !wasOpen);
    syncModalIsolation();
    if (nextOpen && !wasOpen) {
      const titleEl = $('quickDrawerTitle');
      if (titleEl) focusSafely(titleEl);
    }
    if (!nextOpen && (wasOpen || wasFocusedInside) && restoreTarget !== 'none') {
      const returnEl = quickDrawerReturnFocusEl;
      quickDrawerReturnFocusEl = null;
      if (wasFocusedInside || (typeof document !== 'undefined' && (!document.activeElement || document.activeElement === document.body))) {
        if (restoreTarget === 'button' && isElementFocusableVisible(btnQuickSettings)) {
          focusSafely(btnQuickSettings);
        } else if (returnEl && isElementFocusableVisible(returnEl)) {
          focusSafely(returnEl);
        } else if (state.activeTab === 'play') {
          restorePlayFocus();
        } else if (isElementFocusableVisible(btnQuickSettings)) {
          focusSafely(btnQuickSettings);
        }
      }
    }
    if (!nextOpen && wasOpen) {
      flushPendingTutorialActionIfReady();
      if (state.activeTab === 'play' && typeof renderUI === 'function') {
        renderUI(undefined, true);
      }
    }
  }

  function syncWelcomeCard() {
    if (!welcomeCard) return;
    const show = !state.onboardingDone && state.tutorialStep === 0 && !state.running;
    if (document.body && document.body.classList) document.body.classList.toggle('first-run', show);
    welcomeCard.classList.toggle('hidden', !show);
    if (!show) return;
    const L = t();
    setTextIfChanged($('welcomeTitle'), L.welcomeTitle);
    setTextIfChanged($('welcomeSub'), L.welcomeSub);
    setTextIfChanged($('lblWelcomeLang'), L.lblWelcomeLang);
    setTextIfChanged($('lblWelcomeAge'), L.lblWelcomeAge);
    setTextIfChanged(btnWelcomeAgeUnder6, L.welcomeAgeUnder6);
    setTextIfChanged(btnWelcomeAge6to12, L.welcomeAge6to12);
    setTextIfChanged(btnWelcomeAgeAdult, L.welcomeAgeAdult);
    setTextIfChanged(btnWelcomeDone, L.welcomeDoneBtn);
    setTextIfChanged(btnWelcomeTutorial, L.welcomeTutorialBtn);
    if (btnWelcomeLearn) setTextIfChanged(btnWelcomeLearn, L.welcomeLearnBtn);
    setTextIfChanged(btnWelcomeTestAudio, L.welcomeTestAudioBtn);
    if (welcomeAgeHint) {
      const sumMap = {
        under6: L.ageSummaryShortUnder6 || L.ageSummaryUnder6,
        age6to12: L.ageSummaryShort6to12 || L.ageSummary6to12,
        adult: L.ageSummaryShortAdult || L.ageSummaryAdult
      };
      setTextIfChanged(welcomeAgeHint, sumMap[state.ageProfile] || sumMap.age6to12);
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
    if (!state.onboardingDone) {
      state.onboardingDone = true;
      if (typeof savePrefs === 'function') savePrefs();
    }
    if (welcomeCard) welcomeCard.classList.add('hidden');
    if (document.body && document.body.classList) document.body.classList.remove('first-run');
    syncModalIsolation();
    if (restoreFocus) {
      restorePlayFocus();
    }
  }

  function reopenWelcomeCard() {
    if (state.activeRiddle || state.activeMovement) {
      speakSystem(t().msgFinishEncounterFirst, true);
      return false;
    }
    if (state.running) setGameRunning(false, false);
    state.onboardingDone = false;
    savePrefs();
    switchTab('play', false);
    setQuickDrawerOpen(false, 'none');
    syncWelcomeCard();
    syncModalIsolation();
    const titleEl = $('welcomeTitle');
    if (titleEl) focusSafely(titleEl);
    return true;
  }

  function getOutdoorLastTimeSummary(L) {
    const activePackKey = state.osm.preset || state.osm.autoOfflinePack || '';
    const packMap = getOfflinePresetMap(activePackKey);
    const packTag = packMap && packMap.name ? ` (${packMap.name})` : '';
    const sp = getOutdoorSpawnRange();
    const distTag = sp.exact ? `${sp.minM} m` : `${sp.minM}–${sp.maxM} m`;
    if (state.outdoorAreaMode === 'custom') {
      const zName = state.customZone && state.customZone.activeZone ? state.customZone.activeZone.name : '';
      return `${L.lastOutdoorCustom(zName)} • ${distTag}`;
    }
    if (state.outdoorAreaMode === 'linear') {
      const rName = state.linearRoute && state.linearRoute.activeRoute ? state.linearRoute.activeRoute.name : '';
      return `${L.lastOutdoorLinear(rName)}${packTag} • ${distTag}`;
    }
    if (state.outdoorAreaMode === 'area') return `${L.lastOutdoorArea}${packTag} • ${distTag}`;
    return `${L.lastOutdoorRadius(state.playRadiusM || 35)}${packTag} • ${distTag}`;
  }

  function hasSnapshotIndoorRoom(src) {
    return Boolean(src && src.indoorRoom && src.indoorRoom.widthM >= 1.5 && src.indoorRoom.lengthM >= 1.5);
  }

  function getIndoorLastTimeSummary(L, source) {
    const src = source || (startPromptCard && !startPromptCard.classList.contains('hidden') && startPromptSnapshot ? startPromptSnapshot : state);
    if (src.indoorPlayMode === 'room' && hasSnapshotIndoorRoom(src)) {
      return L.lastIndoorRoom(src.indoorRoom.widthM.toFixed(1), src.indoorRoom.lengthM.toFixed(1));
    }
    return L.lastIndoorRadius((src.indoorRadiusM || 5.0).toFixed(1));
  }

  let lastIndoorRoomsSig = '';
  function loadSavedIndoorRooms() { return storage.loadSavedIndoorRooms((n) => t().indoorRoomDefaultName(n)); }

  function renderIndoorRoomList() {
    if (!indoorRoomList) return;
    const L = t();
    const rooms = loadSavedIndoorRooms();
    const sig = `${state.lang}|${state.indoorPlayMode}|${state.indoorRoom.name || ''}|${JSON.stringify(rooms.map((r) => [r.id, r.name, r.widthM, r.lengthM]))}`;
    if (sig === lastIndoorRoomsSig) return;
    lastIndoorRoomsSig = sig;
    indoorRoomList.innerHTML = '';
    rooms.forEach((rm) => {
      const row = document.createElement('div');
      row.className = 'route-item';
      const span = document.createElement('span');
      span.textContent = `${rm.name} (${rm.widthM.toFixed(1)}×${rm.lengthM.toFixed(1)} m)`;
      const acts = document.createElement('div');
      acts.className = 'btn-row';
      acts.style.gap = '6px';
      const btnLoad = document.createElement('button');
      btnLoad.type = 'button';
      btnLoad.className = 'small';
      btnLoad.textContent = L.loadRouteBtn;
      btnLoad.setAttribute('aria-label', `${L.loadRouteBtn}: ${rm.name}`);
      btnLoad.addEventListener('click', () => loadSavedIndoorRoomById(rm.id));
      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'small warn';
      btnDel.textContent = L.deleteRouteBtn;
      btnDel.setAttribute('aria-label', `${L.deleteRouteBtn}: ${rm.name}`);
      btnDel.addEventListener('click', () => deleteSavedIndoorRoomById(rm.id));
      acts.appendChild(btnLoad);
      acts.appendChild(btnDel);
      row.appendChild(span);
      row.appendChild(acts);
      indoorRoomList.appendChild(row);
    });
  }

  function loadSavedIndoorRoomById(id) {
    const rooms = loadSavedIndoorRooms();
    const found = rooms.find((r) => r.id === id);
    if (!found) return false;
    const prevRoom = { name: state.indoorRoom.name, widthM: state.indoorRoom.widthM, lengthM: state.indoorRoom.lengthM, halfW: state.indoorRoom.halfW, halfL: state.indoorRoom.halfL, phase: state.indoorRoom.phase };
    const prevPlayMode = state.indoorPlayMode;
    state.indoorRoom.name = found.name;
    state.indoorRoom.widthM = found.widthM;
    state.indoorRoom.lengthM = found.lengthM;
    state.indoorRoom.halfW = found.widthM / 2;
    state.indoorRoom.halfL = found.lengthM / 2;
    state.indoorRoom.phase = 'idle';
    state.indoorPlayMode = 'room';
    const calCheck = validateIndoorCalibration();
    if (!calCheck.valid) {
      Object.assign(state.indoorRoom, prevRoom);
      state.indoorPlayMode = prevPlayMode;
      speakSystem(t().msgRoomTooSmallForCatchRadius || t().msgInvalidIndoorCalibration, true);
      return false;
    }
    if (state.activeRiddle) closeRiddle();
    state.hasPlayedIndoorBefore = true;
    savePrefs();
    syncIndoorRoomUI({ refreshList: true });
    syncStartPromptCard();
    let spawnedOk = true;
    if (state.mode === 'indoor' && state.tutorialStep === 0 && (state.targets.length > 0 || state.running)) {
      spawnedOk = spawnParkTargets(false);
    }
    renderUI(undefined, true);
    if (spawnedOk) {
      speakSystem(t().msgRoomLoaded(found.name, found.widthM.toFixed(1), found.lengthM.toFixed(1)), true);
    }
    return true;
  }

  function deleteSavedIndoorRoomById(id) {
    const hadFocus = isFocusInside(indoorRoomList);
    const prevRooms = loadSavedIndoorRooms();
    const targetRoom = prevRooms.find((r) => r.id === id);
    storage.deleteIndoorRoomRecord(id, (n) => t().indoorRoomDefaultName(n));
    lastIndoorRoomsSig = '';
    const deletedActive = Boolean(
      targetRoom &&
      state.indoorPlayMode === 'room' &&
      ((state.indoorRoom.name && state.indoorRoom.name === targetRoom.name) ||
        (Math.abs((state.indoorRoom.widthM || 0) - targetRoom.widthM) < 0.05 && Math.abs((state.indoorRoom.lengthM || 0) - targetRoom.lengthM) < 0.05))
    );
    if (deletedActive) {
      state.indoorRoom.name = '';
      clearIndoorRoomMode(false);
    }
    renderIndoorRoomList();
    if (hadFocus && btnQuickMapRoom) focusSafely(btnQuickMapRoom);
    speakSystem(t().msgRoomDeleted, true);
  }

  function syncStrideCalUI() {
    const L = t();
    const active = Boolean(state.strideCal && state.strideCal.active);
    if (btnStrideCalStart) setTextIfChanged(btnStrideCalStart, L.strideCalStartBtn);
    if (btnStrideCalFinish) setTextIfChanged(btnStrideCalFinish, L.strideCalFinishBtn);
    if (btnStrideCalCancel) setTextIfChanged(btnStrideCalCancel, L.strideCalCancelBtn);
    if (strideCalStartWrap) strideCalStartWrap.classList.toggle('hidden', active);
    if (strideCalActiveWrap) strideCalActiveWrap.classList.toggle('hidden', !active);
    if (strideCalStatus) {
      setTextIfChanged(strideCalStatus, active ? L.strideCalStatusActive(state.strideCal.steps || 0) : '');
    }
  }

  async function startStrideCalibration() {
    initAudio();
    if (state.tutorialStep > 0) endTutorial(false, { skipSpawn: true });
    if (state.running) setGameRunning(false, false);
    const calSessionId = (state.strideCal && state.strideCal.sessionId ? state.strideCal.sessionId : 0) + 1;
    state.strideCal = { active: false, pending: true, sessionId: calSessionId, steps: 0, targetDistM: 5.0 };
    if (strideCalStatus && t().msgWaitingMotionPermission) setTextIfChanged(strideCalStatus, t().msgWaitingMotionPermission);
    const perm = await requestMotionPermissions();
    if (!state.strideCal || state.strideCal.sessionId !== calSessionId || !state.strideCal.pending) return false;
    if (typeof document !== 'undefined' && document.hidden) {
      state.strideCal.pending = false;
      return false;
    }
    if (!perm || perm.motion === 'unsupported') {
      state.strideCal.pending = false;
      const msg = t().msgStrideCalMotionDenied || t().msgMotionUnsupported || t().msgMotionDenied;
      if (strideCalStatus) setTextIfChanged(strideCalStatus, msg);
      speakSystem(msg, true);
      return false;
    }
    if (perm.motion === 'denied' || perm.orientation === 'denied') {
      state.strideCal.pending = false;
      const msg = t().msgStrideCalMotionDenied || t().msgMotionDenied;
      if (strideCalStatus) setTextIfChanged(strideCalStatus, msg);
      speakSystem(msg, true);
      return false;
    }
    await ensureAudioRunning();
    if (!state.strideCal || state.strideCal.sessionId !== calSessionId || !state.strideCal.pending || (typeof document !== 'undefined' && document.hidden)) {
      if (state.strideCal && state.strideCal.sessionId === calSessionId) state.strideCal.pending = false;
      return false;
    }
    attachIndoorOrientationListeners();
    if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.reset();
    state.strideCal = { active: true, pending: false, sessionId: calSessionId, steps: 0, targetDistM: 5.0, stepSwings: [] };
    syncStrideCalUI();
    if (btnStrideCalFinish) focusSafely(btnStrideCalFinish);
    speakSystem(t().msgStrideCalStart, true, ['stride_cal_start']);
    return true;
  }

  function finishStrideCalibration() {
    if (!state.strideCal || !state.strideCal.active) return false;
    const steps = state.strideCal.steps || 0;
    if (steps < 3) {
      speakSystem(t().msgStrideCalNeedSteps, true);
      return false;
    }
    const targetDist = state.strideCal.targetDistM || 5.0;
    const rawMeasured = targetDist / steps;
    // MOV-011: Reject implausible stride results BEFORE clamping instead of silently saving clamped bounds.
    if (!Number.isFinite(rawMeasured) || rawMeasured < 0.32 || rawMeasured > 0.85) {
      recordDiag('stride_cal', `rejected steps=${steps} raw=${rawMeasured.toFixed(2)}m`);
      speakSystem(t().msgStrideCalImplausible(steps, rawMeasured.toFixed(2)), true);
      return false;
    }
    const measured = Math.round(rawMeasured * 100) / 100;
    const rawSwings = Array.isArray(state.strideCal.stepSwings)
      ? state.strideCal.stepSwings.filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0.4).sort((a, b) => a - b)
      : [];
    const medianSwing = rawSwings.length > 0
      ? rawSwings[Math.floor(rawSwings.length / 2)]
      : null;
    state.strideCal.active = false;
    state.strideM = measured;
    state.personalStrideM = measured;
    state.personalSwingRef = (medianSwing !== null) ? Math.min(10.0, Math.max(1.2, Math.round(medianSwing * 100) / 100)) : null;
    state.personalStrideSource = 'calibrated';
    state.strideActiveSource = 'calibrated';
    state.strideProfile = 'custom';
    if (strideProfileSelect) setValIfChanged(strideProfileSelect, 'custom');
    if (strideSlider) strideSlider.value = measured.toFixed(2);
    if (strideVal) setTextIfChanged(strideVal, `${measured.toFixed(2)} m`);
    syncSliderAria();
    syncStrideCalUI();
    savePrefs();
    playRoomFinishChord();
    recordDiag('stride_cal', `steps=${steps} stride=${measured.toFixed(2)}m`);
    if (btnStrideCalStart) focusSafely(btnStrideCalStart);
    speakSystem(t().msgStrideCalDone(measured.toFixed(2), steps), true, ['stride_cal_done']);
    return true;
  }

  function cancelStrideCalibration(announce = true) {
    if (!state.strideCal || (!state.strideCal.active && !state.strideCal.pending)) return;
    state.strideCal.sessionId = (state.strideCal.sessionId || 0) + 1;
    state.strideCal.pending = false;
    state.strideCal.active = false;
    state.strideCal.steps = 0;
    syncStrideCalUI();
    if (announce && btnStrideCalStart) focusSafely(btnStrideCalStart);
    if (announce) speakSystem(t().msgStrideCalCancelled, true);
  }

  function syncIndoorRoomUI(opts = {}) {
    const L = t();
    if (btnQuickMapRoom && L.startPromptMapRoomBtn) setTextIfChanged(btnQuickMapRoom, L.startPromptMapRoomBtn);
    if (btnClearIndoorRoom && L.clearIndoorRoomBtn) setTextIfChanged(btnClearIndoorRoom, L.clearIndoorRoomBtn);
    if (btnClearRoomWrap) btnClearRoomWrap.classList.toggle('hidden', !(state.indoorPlayMode === 'room' && hasActiveIndoorRoom()));
    if (indoorRoomNameInput) {
      if (indoorRoomNameInput.placeholder !== L.indoorRoomNamePlaceholder) indoorRoomNameInput.placeholder = L.indoorRoomNamePlaceholder;
      setAttrIfChanged(indoorRoomNameInput, 'aria-label', L.indoorRoomNameAria);
    }
    if (opts && opts.refreshList) renderIndoorRoomList();
    if (!indoorRoomCard) return;
    const rec = isIndoorRoomRecording();
    const visChanged = indoorRoomCard.classList.contains('hidden') === rec;
    if (visChanged) {
      indoorRoomCard.classList.toggle('hidden', !rec);
      syncModalIsolation();
    }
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
    const capR = Math.max(0.8, Math.min(1.5, state.indoorCatchRadiusM || 1.0));
    const minSideM = Math.max(1.5, Math.ceil(((capR / 0.90 / Math.SQRT2) * 2) * 10) / 10).toFixed(1);
    const minHint = typeof L.msgRoomMinHint === 'function' ? ' ' + L.msgRoomMinHint(minSideM) : '';
    if (indoorRoomStatus) {
      const statusMsg = state.indoorRoom.pending && L.msgWaitingMotionPermission
        ? L.msgWaitingMotionPermission
        : (onWall1
          ? L.roomStatusWall1(legM, legS) + minHint
          : L.roomStatusWall2((state.indoorRoom.wall1M || 0).toFixed(1), legM, legS) + minHint);
      setTextIfChanged(indoorRoomStatus, statusMsg);
    }
  }

  async function startIndoorRoomMapping() {
    initAudio();
    startMediaAnchor();
    const cameFromQuickDrawer = Boolean(state.quickDrawerOpen);
    const cameFromStartPrompt = Boolean(!cameFromQuickDrawer && startPromptCard && !startPromptCard.classList.contains('hidden'));
    state.indoorRoom.returnSurface = cameFromQuickDrawer ? 'quick_drawer' : (cameFromStartPrompt ? 'start_prompt' : 'play');
    state.indoorRoom.returnTab = state.activeTab;
    closeStartPrompt(false, { cancelled: cameFromStartPrompt });
    dismissWelcomeCard(false);
    setQuickDrawerOpen(false, 'none');
    switchTab('play', false);
    if (state.tutorialStep > 0) endTutorial(false, { skipSpawn: true });
    if (state.running) setGameRunning(false, false);
    clearActiveGpsWatch();
    state.mode = 'indoor';
    if (indoorTracker) {
      indoorTracker.onModeRestored(nowPerf(), {
        freshCenterStart: true,
        freshReference: captureCurrentIndoorReference()
      });
      syncPositionRecoveryUI();
    }
    const mapSessionId = (state.indoorRoom.sessionId || 0) + 1;
    state.indoorRoom.sessionId = mapSessionId;
    state.indoorRoom.pending = true;
    state.indoorRoom.phase = 'wall1';
    state.indoorRoom.wall1M = 0;
    state.indoorRoom.wall2M = 0;
    state.indoorRoom.legDistM = 0;
    state.indoorRoom.legSteps = 0;
    if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.reset();
    if (indoorDriftLeash) indoorDriftLeash.resetSession(nowPerf());
    syncIndoorRoomUI();
    if (indoorRoomTitle) focusSafely(indoorRoomTitle);
    const perm = await requestMotionPermissions();
    // SAF-005: Ignore delayed permission completion if cancelled, superseded, or hidden.
    if (state.indoorRoom.sessionId !== mapSessionId || !state.indoorRoom.pending || state.indoorRoom.phase !== 'wall1') {
      return false;
    }
    if (typeof document !== 'undefined' && document.hidden) {
      state.indoorRoom.pending = false;
      state.indoorRoom.phase = 'idle';
      syncIndoorRoomUI();
      return false;
    }
    if (!perm || perm.motion === 'unsupported' || perm.motion === 'denied' || perm.orientation === 'denied') {
      const hadFocus = isFocusInside(indoorRoomCard);
      const returnSurface = state.indoorRoom.returnSurface;
      state.indoorRoom.pending = false;
      state.indoorRoom.phase = 'idle';
      state.indoorRoom.returnSurface = 'play';
      syncIndoorRoomUI();
      if (returnSurface === 'start_prompt' && startPromptCard) {
        openStartPrompt({ initialIndoorView: 'configure', silent: true });
        if (btnStartPromptMapRoom) focusSafely(btnStartPromptMapRoom);
      } else if (returnSurface === 'quick_drawer') {
        setQuickDrawerOpen(true, 'play');
        if (btnQuickMapRoom) focusSafely(btnQuickMapRoom);
      } else if (hadFocus) {
        restorePlayFocus();
      }
      const msg = (!perm || perm.motion === 'unsupported')
        ? (t().msgMotionUnsupported || t().msgMotionDenied)
        : (t().msgRoomMotionDenied || t().msgMotionDenied);
      speakSystem(msg, true);
      return false;
    }
    await ensureAudioRunning();
    if (state.indoorRoom.sessionId !== mapSessionId || !state.indoorRoom.pending || (typeof document !== 'undefined' && document.hidden)) {
      if (state.indoorRoom.sessionId === mapSessionId) {
        state.indoorRoom.pending = false;
        state.indoorRoom.phase = 'idle';
        syncIndoorRoomUI();
      }
      return false;
    }
    state.indoorRoom.pending = false;
    syncIndoorRoomUI();
    attachIndoorOrientationListeners();
    requestWakeLock();
    speakSystem(t().msgRoomStart, true, ['room_start']);
    return true;
  }

  function markIndoorRoomCorner2() {
    if (!state.indoorRoom || state.indoorRoom.phase !== 'wall1') return false;
    // SAF-004: Conservative downward rounding; never silently enlarge a measured wall below 1.5m.
    const rawM = state.indoorRoom.legDistM || 0;
    const w1 = Math.min(25, Math.floor(rawM * 10) / 10);
    if (w1 < 1.5) {
      speakSystem(rawM > 0.1 ? t().msgRoomBelowMin(w1.toFixed(1)) : t().msgRoomTooShort, true);
      return false;
    }
    state.indoorRoom.wall1M = w1;
    state.indoorRoom.legDistM = 0;
    state.indoorRoom.legSteps = 0;
    state.indoorRoom.phase = 'wall2';
    if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.clearPendingMotion();
    playRoomCornerChime();
    syncIndoorRoomUI();
    if (btnRoomFinish) focusSafely(btnRoomFinish);
    speakSystem(t().msgRoomCorner2(w1.toFixed(1)), true, ['room_corner2']);
    return true;
  }

  function finishIndoorRoomMapping() {
    if (!state.indoorRoom || state.indoorRoom.phase !== 'wall2') return false;
    // SAF-004: Conservative downward rounding; never silently enlarge a measured wall below 1.5m.
    const rawM = state.indoorRoom.legDistM || 0;
    const w2 = Math.min(25, Math.floor(rawM * 10) / 10);
    if (w2 < 1.5) {
      speakSystem(rawM > 0.1 ? t().msgRoomBelowMin(w2.toFixed(1)) : t().msgRoomTooShort, true);
      return false;
    }
    const w1 = state.indoorRoom.wall1M || 0;
    if (w1 < 1.5) {
      speakSystem(t().msgRoomBelowMin(w1.toFixed(1)), true);
      return false;
    }
    const capR = Math.max(0.8, Math.min(1.5, state.indoorCatchRadiusM || 1.0));
    if (Math.hypot((w2 / 2) * 0.90, (w1 / 2) * 0.90) <= capR) {
      speakSystem(t().msgRoomTooSmallForCatchRadius || t().msgInvalidIndoorCalibration, true);
      return false;
    }
    const existingRooms = loadSavedIndoorRooms();
    const rawRoomName = indoorRoomNameInput ? indoorRoomNameInput.value.trim() : '';
    const roomName = rawRoomName || t().indoorRoomDefaultName(existingRooms.length + 1);
    const saved = storage.saveIndoorRoomRecord({ id: `room-${nowEpoch()}`, name: roomName, widthM: w2, lengthM: w1 }, (n) => t().indoorRoomDefaultName(n));
    if (!saved) {
      speakSystem(t().msgSaveFailed, true);
      return false;
    }
    state.indoorRoom.name = roomName;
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
    if (indoorRoomNameInput) indoorRoomNameInput.value = '';
    lastIndoorRoomsSig = '';
    recordDiag('room', `saved ${w2.toFixed(1)}x${w1.toFixed(1)}m`);
    savePrefs();
    playRoomFinishChord();
    syncIndoorRoomUI({ refreshList: true });
    if (startPromptCard) {
      openStartPrompt({ initialIndoorView: 'returning', silent: true });
    }
    renderUI(undefined, true);
    speakSystem(t().msgRoomDone(w2.toFixed(1), w1.toFixed(1), isHomePortalActive()), true);
    return true;
  }

  function cancelIndoorRoomMapping(restoreFocus = true, announce = true) {
    if (!isIndoorRoomRecording() && !(state.indoorRoom && state.indoorRoom.pending)) return;
    const hadFocus = isFocusInside(indoorRoomCard);
    const returnSurface = state.indoorRoom.returnSurface || 'play';
    state.indoorRoom.returnSurface = null;
    state.indoorRoom.sessionId = (state.indoorRoom.sessionId || 0) + 1;
    state.indoorRoom.pending = false;
    state.indoorRoom.phase = 'idle';
    state.indoorRoom.legDistM = 0;
    state.indoorRoom.legSteps = 0;
    syncIndoorRoomUI();
    if (restoreFocus && hadFocus) {
      if (returnSurface === 'quick_drawer') {
        state.quickDrawerPane = 'indoor';
        setQuickDrawerOpen(true);
        const target = $('btnQuickMapRoom') || $('quickDrawerTitle');
        if (target) focusSafely(target);
      } else if (returnSurface === 'start_prompt' && startPromptCard) {
        openStartPrompt({
          initialIndoorView: 'configure',
          focusEl: btnStartPromptMapRoom || startPromptTitle,
          silent: true
        });
      } else {
        restorePlayFocus();
      }
    }
    if (announce) speakSystem(t().msgRoomCancelled, true);
  }

  function clearIndoorRoomMode(announce = true) {
    if (state.activeRiddle) closeRiddle();
    state.indoorPlayMode = 'radius';
    savePrefs();
    syncIndoorRoomUI({ refreshList: true });
    syncStartPromptCard();
    let spawnedOk = true;
    if (state.mode === 'indoor' && state.targets.length > 0 && state.tutorialStep === 0) {
      spawnedOk = spawnParkTargets(false);
    }
    renderUI(undefined, true);
    if (announce && spawnedOk) speakSystem(t().msgRoomSwitchedRadius, true);
  }

  let startPromptSnapshot = null;
  let startPromptIndoorView = 'configure';
  let startPromptDraftRadiusM = 5.0;

  function captureStartPromptSnapshot() {
    return {
      indoorPlayMode: (state.indoorPlayMode === 'room' && hasActiveIndoorRoom()) ? 'room' : 'radius',
      indoorRadiusM: state.indoorRadiusM,
      indoorRoom: {
        name: state.indoorRoom.name || '',
        widthM: state.indoorRoom.widthM || 0,
        lengthM: state.indoorRoom.lengthM || 0,
        halfW: state.indoorRoom.halfW || 0,
        halfL: state.indoorRoom.halfL || 0
      },
      hasPlayedIndoorBefore: !!state.hasPlayedIndoorBefore,
      playRadiusM: state.playRadiusM,
      outdoorAreaMode: state.outdoorAreaMode
    };
  }

  function hasSnapshotPreviousIndoorArea(snap) {
    const src = snap || state;
    return Boolean(src.hasPlayedIndoorBefore || (src.indoorPlayMode === 'room' && hasSnapshotIndoorRoom(src)));
  }

  function syncIndoorPresetAria(radiusM) {
    const presets = [
      ['btnPresetRoom2', 2],
      ['btnPresetRoom3', 3],
      ['btnPresetRoom5', 5]
    ];
    for (const [id, val] of presets) {
      const btn = $(id);
      if (btn) setAttrIfChanged(btn, 'aria-pressed', Math.abs(radiusM - val) < 0.05 ? 'true' : 'false');
    }
  }

  function syncIndoorRadiusControls(radiusM) {
    const clamped = Math.min(20, Math.max(2, Number.isFinite(radiusM) ? radiusM : 5));
    const fixed = clamped.toFixed(1);
    if (indoorRadiusSlider) indoorRadiusSlider.value = fixed;
    if (indoorRadiusVal) setTextIfChanged(indoorRadiusVal, `${fixed} m`);
    if (startPromptIndoorRadius) {
      startPromptIndoorRadius.value = fixed;
      setAttrIfChanged(startPromptIndoorRadius, 'aria-valuetext', `${fixed} m`);
    }
    if (startPromptIndoorRadiusVal) setTextIfChanged(startPromptIndoorRadiusVal, `${fixed} m`);
    syncIndoorPresetAria(clamped);
    syncSliderAria();
  }

  function applyProvisionalIndoorRadius(valM) {
    const clamped = Math.min(20, Math.max(2, parseFloat(valM) || 5));
    startPromptDraftRadiusM = clamped;
    state.indoorRadiusM = clamped;
    syncIndoorRadiusControls(clamped);
  }

  function restoreIndoorFromSnapshot() {
    if (!startPromptSnapshot) return;
    state.indoorRadiusM = startPromptSnapshot.indoorRadiusM;
    state.indoorPlayMode = startPromptSnapshot.indoorPlayMode;
    state.indoorRoom.name = startPromptSnapshot.indoorRoom.name;
    state.indoorRoom.widthM = startPromptSnapshot.indoorRoom.widthM;
    state.indoorRoom.lengthM = startPromptSnapshot.indoorRoom.lengthM;
    state.indoorRoom.halfW = startPromptSnapshot.indoorRoom.halfW;
    state.indoorRoom.halfL = startPromptSnapshot.indoorRoom.halfL;
    startPromptDraftRadiusM = startPromptSnapshot.indoorRadiusM;
    syncIndoorRadiusControls(state.indoorRadiusM);
  }

  function announceStartPromptHeading() {
    // In Screen Reader Only mode, focus moving onto the dialog heading + aria-describedby speaks once cleanly without live-region overlap.
    if (!(chkSrMode && chkSrMode.checked)) {
      const promptSpoken = startPromptDesc && startPromptDesc.textContent
        ? `${startPromptTitle.textContent}. ${startPromptDesc.textContent}`
        : (startPromptTitle ? startPromptTitle.textContent : '');
      if (promptSpoken) speakSystem(promptSpoken, true);
    }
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
      const isExp = state.toneStyle === 'explorer';
      const snap = startPromptSnapshot || state;
      const hasPrev = hasSnapshotPreviousIndoorArea(snap);
      if (!hasPrev && startPromptIndoorView === 'returning') {
        startPromptIndoorView = 'configure';
      }
      const showingReturning = hasPrev && startPromptIndoorView === 'returning';
      const indoorPortalTitle = isExp && L.explorerStartPromptIndoorTitlePortal ? L.explorerStartPromptIndoorTitlePortal : L.startPromptIndoorTitlePortal;
      const indoorPortalDesc = isExp && L.explorerStartPromptIndoorDescPortal ? L.explorerStartPromptIndoorDescPortal : L.startPromptIndoorDescPortal;
      const indoorPortalBtn = isExp && L.explorerStartPromptIndoorBtnPortal ? L.explorerStartPromptIndoorBtnPortal : L.startPromptIndoorBtnPortal;

      if (showingReturning) {
        const returningDesc = (snap.indoorPlayMode === 'room' && hasSnapshotIndoorRoom(snap))
          ? L.startPromptIndoorReturningDescRoom(snap.indoorRoom.widthM.toFixed(1), snap.indoorRoom.lengthM.toFixed(1), portalOn, isExp)
          : L.startPromptIndoorReturningDescRadius((snap.indoorRadiusM || 5.0).toFixed(1), portalOn, isExp);
        setTextIfChanged(startPromptTitle, L.startPromptIndoorReturningTitle);
        setTextIfChanged(startPromptDesc, returningDesc);
      } else {
        setTextIfChanged(startPromptTitle, portalOn ? indoorPortalTitle : L.startPromptIndoorTitleCenter);
        setTextIfChanged(startPromptDesc, portalOn ? indoorPortalDesc : L.startPromptIndoorDescCenter);
      }

      if (startPromptIndoorReturningView) startPromptIndoorReturningView.classList.toggle('hidden', !showingReturning);
      if (startPromptIndoorSameWrap) startPromptIndoorSameWrap.classList.toggle('hidden', !showingReturning);
      if (startPromptIndoorConfigView) startPromptIndoorConfigView.classList.toggle('hidden', showingReturning);
      if (startPromptIndoorBackWrap) startPromptIndoorBackWrap.classList.toggle('hidden', !hasPrev);

      setTextIfChanged($('lblStartPromptIndoorRadius'), L.indoorRadiusLabel);
      if (btnStartPromptIndoorSame) {
        const usePrevLabel = typeof L.startPromptIndoorUsePreviousBtn === 'function'
          ? L.startPromptIndoorUsePreviousBtn(getIndoorLastTimeSummary(L, snap))
          : L.startPromptSameBtn(getIndoorLastTimeSummary(L, snap));
        setTextIfChanged(btnStartPromptIndoorSame, usePrevLabel);
      }
      if (btnStartPromptIndoorChange) setTextIfChanged(btnStartPromptIndoorChange, L.startPromptIndoorChangeBtn);
      if (btnStartPromptIndoorBack) setTextIfChanged(btnStartPromptIndoorBack, L.startPromptIndoorBackBtn);

      const activeDraftR = startPromptSnapshot ? startPromptDraftRadiusM : state.indoorRadiusM;
      if (startPromptIndoorRadius) {
        startPromptIndoorRadius.value = activeDraftR.toFixed(1);
        setAttrIfChanged(startPromptIndoorRadius, 'aria-valuetext', `${activeDraftR.toFixed(1)} m`);
      }
      if (startPromptIndoorRadiusVal) setTextIfChanged(startPromptIndoorRadiusVal, `${activeDraftR.toFixed(1)} m`);
      syncIndoorPresetAria(activeDraftR);
      if (btnStartPromptIndoorGo) setTextIfChanged(btnStartPromptIndoorGo, portalOn ? indoorPortalBtn : L.startPromptIndoorBtnCenter);
      if (btnStartPromptMapRoom) setTextIfChanged(btnStartPromptMapRoom, L.startPromptMapRoomBtn);
    } else {
      setTextIfChanged(startPromptTitle, L.startPromptOutdoorTitle);
      setTextIfChanged(startPromptDesc, L.startPromptOutdoorDesc);
      setTextIfChanged($('lblStartPromptOutdoorRadius'), L.radiusGroup);
      const outdoorSummary = getOutdoorLastTimeSummary(L);
      const hasCustomOutdoorSetup = Boolean(state.hasPlayedOutdoorBefore || (!state.osm.autoOfflinePack && state.outdoorAreaMode !== 'radius') || state.osm.preset);
      if (startPromptOutdoorSummary) setTextIfChanged(startPromptOutdoorSummary, L.startPromptOutdoorSummary(outdoorSummary));
      const startPromptOutdoorRadiusRow = $('startPromptOutdoorRadiusRow');
      if (startPromptOutdoorRadiusRow) startPromptOutdoorRadiusRow.classList.toggle('hidden', state.outdoorAreaMode !== 'radius');
      if (startPromptOutdoorRadius) {
        startPromptOutdoorRadius.value = String(state.playRadiusM || 35);
        setAttrIfChanged(startPromptOutdoorRadius, 'aria-valuetext', `${state.playRadiusM || 35} m`);
      }
      if (startPromptOutdoorRadiusVal) setTextIfChanged(startPromptOutdoorRadiusVal, `${state.playRadiusM || 35} m`);
      if (startPromptSameWrap) startPromptSameWrap.classList.toggle('hidden', !hasCustomOutdoorSetup);
      if (btnStartPromptSame) {
        const primaryLabel = (!state.hasPlayedOutdoorBefore && typeof L.startPromptCurrentBtn === 'function')
          ? L.startPromptCurrentBtn(outdoorSummary)
          : L.startPromptSameBtn(outdoorSummary);
        setTextIfChanged(btnStartPromptSame, primaryLabel);
      }
      if (btnStartPromptOsmArea) setTextIfChanged(btnStartPromptOsmArea, L.startPromptOsmAreaBtn);
      if (btnStartPromptRadius) setTextIfChanged(btnStartPromptRadius, L.startPromptRadiusBtn(state.playRadiusM || 35));
      if (btnStartPromptArea) setTextIfChanged(btnStartPromptArea, L.startPromptAreaBtn);
      if (btnStartPromptLinear) setTextIfChanged(btnStartPromptLinear, L.startPromptLinearBtn);
      if (btnStartPromptCustomize) setTextIfChanged(btnStartPromptCustomize, L.startPromptCustomizeBtn);
    }
  }

  function openStartPrompt(opts = {}) {
    ensureAudioRunning();
    dismissWelcomeCard(false);
    setQuickDrawerOpen(false, 'none');
    if (!startPromptCard) {
      setGameRunning(true, false);
      return;
    }
    startPromptSnapshot = captureStartPromptSnapshot();
    startPromptDraftRadiusM = startPromptSnapshot.indoorRadiusM;
    const hasPrev = hasSnapshotPreviousIndoorArea(startPromptSnapshot);
    startPromptIndoorView = (opts && opts.initialIndoorView === 'configure')
      ? 'configure'
      : (hasPrev ? 'returning' : 'configure');
    startPromptCard.classList.remove('hidden');
    syncStartPromptCard();
    syncModalIsolation();
    const focusTarget = (opts && opts.focusEl) ? opts.focusEl : startPromptTitle;
    if (focusTarget) focusSafely(focusTarget);
    if (opts && opts.initialAnnouncement) {
      speakSystem(opts.initialAnnouncement, true);
    } else if (!(opts && opts.silent)) {
      announceStartPromptHeading();
    }
  }

  function closeStartPrompt(restoreFocus = false, opts = {}) {
    if (!startPromptCard || startPromptCard.classList.contains('hidden')) return;
    if (opts && opts.cancelled && startPromptSnapshot) {
      restoreIndoorFromSnapshot();
      state.playRadiusM = startPromptSnapshot.playRadiusM;
      state.outdoorAreaMode = startPromptSnapshot.outdoorAreaMode;
      if (radiusSlider) radiusSlider.value = String(state.playRadiusM);
      if (radiusVal) setTextIfChanged(radiusVal, `${state.playRadiusM} m`);
      if (outdoorAreaModeSelect) outdoorAreaModeSelect.value = state.outdoorAreaMode;
      syncSliderAria();
      renderUI(undefined, true);
    }
    startPromptSnapshot = null;
    startPromptCard.classList.add('hidden');
    syncModalIsolation();
    if (restoreFocus && btnStart) focusSafely(btnStart);
  }

  function updateAgeProfileSummary() {
    const L = t();
    if (!ageProfileSummary) return;
    const map = { under6: L.ageSummaryUnder6, age6to12: L.ageSummary6to12, adult: L.ageSummaryAdult };
    let msg = map[state.ageProfile] || L.ageSummary6to12;
    const personalActive = (state.strideActiveSource === 'calibrated' || state.strideActiveSource === 'manual') && Number.isFinite(state.personalStrideM);
    if (personalActive && typeof L.msgStridePersonalPreserved === 'function') {
      msg = msg + ' ' + L.msgStridePersonalPreserved((state.strideM || state.personalStrideM).toFixed(2));
    }
    setTextIfChanged(ageProfileSummary, msg);
  }

  function applyAgeProfile(profile, opts = { save: true }) {
    const valid = ['under6', 'age6to12', 'adult'].includes(profile) ? profile : 'age6to12';
    state.ageProfile = valid;
    if (ageProfileSelect) ageProfileSelect.value = valid;

    const keepActivePersonalStride = (
      (state.strideActiveSource === 'calibrated' || state.strideActiveSource === 'manual') &&
      Number.isFinite(state.personalStrideM)
    );

    if (valid === 'under6') {
      state.dirStyle = 'simple';
      state.distStyle = 'words';
      state.difficulty = 'easy';
      if (!state.riddlesExplicitUserSet) state.riddlesUserOverride = null;
      if (chkRiddlesEnabled) chkRiddlesEnabled.checked = false;
      if (state.activeRiddle && typeof closeRiddle === 'function') closeRiddle();
      if (chkCalmMode) chkCalmMode.checked = true;
      if (state.activeMovement && !state.activeMovement.challenge.calmSafe) closeMovementChallenge();
      if (!keepActivePersonalStride) {
        state.strideProfile = 'under6';
        state.strideM = 0.38;
        state.strideActiveSource = 'age_default';
      }
      state.indoorStepSens = 'light';
      state.outdoorSpawnMinM = 8;
      state.outdoorSpawnMaxM = 15;
      state.level = Math.max(1, Math.floor((state.starTokens || 0) / 3) + 1);
    } else if (valid === 'adult') {
      state.dirStyle = 'clock';
      state.distStyle = 'meters';
      state.difficulty = 'medium';
      if (state.riddlesExplicitUserSet && state.riddlesUserOverride === 'off') {
        if (chkRiddlesEnabled) chkRiddlesEnabled.checked = false;
      } else {
        state.riddlesUserOverride = 'on';
        if (chkRiddlesEnabled) chkRiddlesEnabled.checked = true;
      }
      if (chkCalmMode) chkCalmMode.checked = false;
      if (!keepActivePersonalStride) {
        state.strideProfile = 'adult';
        state.strideM = 0.66;
        state.strideActiveSource = 'age_default';
      }
      state.indoorStepSens = 'medium';
      state.outdoorSpawnMinM = 15;
      state.outdoorSpawnMaxM = 30;
      if (typeof getLevelForScore === 'function') state.level = getLevelForScore(state.score);
    } else {
      state.dirStyle = 'clock';
      state.distStyle = 'meters';
      state.difficulty = 'easy';
      if (typeof getLevelForScore === 'function') state.level = getLevelForScore(state.score);
      if (state.riddlesExplicitUserSet && state.riddlesUserOverride === 'off') {
        if (chkRiddlesEnabled) chkRiddlesEnabled.checked = false;
      } else if (state.riddlesExplicitUserSet && state.riddlesUserOverride === 'on') {
        if (chkRiddlesEnabled) chkRiddlesEnabled.checked = true;
      } else {
        state.riddlesUserOverride = null;
        if (chkRiddlesEnabled) chkRiddlesEnabled.checked = state.level >= 2;
      }
      if (chkCalmMode) chkCalmMode.checked = false;
      if (!keepActivePersonalStride) {
        state.strideProfile = 'child_older';
        state.strideM = 0.52;
        state.strideActiveSource = 'age_default';
      }
      state.indoorStepSens = 'medium';
      state.outdoorSpawnMinM = 15;
      state.outdoorSpawnMaxM = 30;
    }

    if (dirStyleSelect) dirStyleSelect.value = state.dirStyle;
    if (distStyleSelect) distStyleSelect.value = state.distStyle;
    if (diffSelect) diffSelect.value = state.difficulty;
    if (strideProfileSelect) strideProfileSelect.value = state.strideProfile;
    if (strideSlider) strideSlider.value = state.strideM.toFixed(2);
    if (strideVal) strideVal.textContent = `${state.strideM.toFixed(2)} m`;
    if (stepSensSelect) stepSensSelect.value = state.indoorStepSens;

    updateAgeProfileSummary();
    if (typeof syncOutdoorModeUI === 'function') syncOutdoorModeUI();
    if (typeof syncWelcomeCard === 'function') syncWelcomeCard();
    if (typeof syncSliderAria === 'function') syncSliderAria();
    if (typeof applyDisplayVisibility === 'function') applyDisplayVisibility();
    if (typeof renderUI === 'function') renderUI(undefined, true);
    if (state.deferredPortalRespawn && !isPortalDeliveryPending() && state.tutorialStep === 0) {
      const def = state.deferredPortalRespawn;
      state.deferredPortalRespawn = null;
      const activeLeft = state.targets.filter((tg) => !tg.found).length;
      if (def.spawnFullWave) {
        spawnParkTargets(false, { keepBanner: state.levelBannerOpen, keepParkCenter: isHomePortalActive() });
      } else if (activeLeft + state.pendingRespawns.length < getActiveLevelRules().maxActive) {
        scheduleRespawn(Math.min(1.5, def.delaySec || 1.5), 'catch', def.avoidArchId);
      }
    }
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
    speakSystem(t().msgRadarPeek, false, null, true);
    state.radarPeekTimerId = schedTimeout(() => {
      state.radarPeekTimerId = null;
      state.radarPeekActive = false;
      if (radarCard) radarCard.classList.toggle('hidden', !state.showRadar);
    }, 2500);
  }

  function applyDisplayVisibility() {
    if (state.showRadar) cancelRadarPeek();
    const showCviSimControls = Boolean(state.cviFocus && state.running && (state.mode === 'sim' || (state.mode === 'indoor' && !!state.indoorFallbackControls)));
    const showIndoorFallbackOnly = Boolean(state.mode === 'indoor' && state.indoorFallbackControls);
    const showPhonePad = !showCviSimControls && (state.mode === 'sim' || (showIndoorFallbackOnly && !state.showComputerControls));
    const showCompCard = Boolean(state.showComputerControls || showCviSimControls);
    const hideRadarForCvi = Boolean(state.cviFocus && state.running);
    if (radarCard) radarCard.classList.toggle('hidden', hideRadarForCvi || !(state.showRadar || state.radarPeekActive));
    const radarPeekWrap = $('btnRadarPeekWrap');
    if (radarPeekWrap) radarPeekWrap.classList.toggle('hidden', !!state.showRadar);
    if (levelHud) levelHud.classList.toggle('hidden', !state.showHud);
    if (statsGrid) statsGrid.classList.toggle('hidden', !state.showStats);
    if (creatureList) creatureList.classList.toggle('hidden', !state.showCreatures);
    if (phoneSimPad) phoneSimPad.classList.toggle('hidden', !showPhonePad);
    if (simControls) simControls.classList.toggle('hidden', !showCompCard);
    const homeCheckWrap = $('btnHomeCheckInPlayWrap');
    const gameStartedOrRunning = Boolean(state.running || state.hasStartedOnce);
    if (homeCheckWrap) homeCheckWrap.classList.toggle('hidden', state.mode !== 'indoor' || !gameStartedOrRunning);
    const callHomeWrap = $('btnCallHomeWrap');
    if (callHomeWrap) callHomeWrap.classList.toggle('hidden', !gameStartedOrRunning);
    const whatHeardWrap = $('btnWhatDidIHearWrap');
    if (whatHeardWrap) whatHeardWrap.classList.toggle('hidden', state.running || soundHistory.length === 0);
    const beckonWrap = $('btnBeckonWrap');
    if (beckonWrap) beckonWrap.classList.toggle('hidden', state.mode !== 'indoor' && !(chkCalmMode && chkCalmMode.checked));
    if (displayModeSelect) displayModeSelect.value = state.displayMode;
    if (visualSubTogglesWrap) visualSubTogglesWrap.classList.toggle('hidden', state.displayMode !== 'visual');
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
    if (target !== 'play') {
      cancelRadarPeek();
      stopAllTargetSfxSources();
      if (state.running || state.activeRiddle || state.activeMovement) stopAllVoice();
    }
    if (target !== 'settings') cancelStrideCalibration(false);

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
      if (typeof flushPendingLogs === 'function') flushPendingLogs();
      if (typeof updateSummaryBox === 'function') updateSummaryBox();
      if (typeof renderLevelRules === 'function') renderLevelRules();
      if (typeof renderRoutes === 'function') renderRoutes();
      if (typeof renderSafeSpots === 'function') renderSafeSpots();
      if (typeof updateOsmStatusUI === 'function') updateOsmStatusUI();
      if (typeof updateGpsStatusUI === 'function') updateGpsStatusUI();
      if (typeof updateIndoorSensorStatus === 'function') updateIndoorSensorStatus(true);
    } else {
      flushPendingTutorialActionIfReady();
      if (typeof renderUI === 'function') renderUI(undefined, true);
    }

    if (!moveFocus && focusWasInHiddenPanel) {
      if (target === 'play') restorePlayFocus();
      else if (activeTabEl) focusSafely(activeTabEl);
    }
  }

  // =========================================================================
  // 5b. Collection ("Hljóðsafn"), Saved Park Routes & Persistence (game/storage.js)
  // =========================================================================
  const OSM_CACHE_KEY = storage.KEYS.OSM_CACHE;
  const PREFS_SCHEMA_VERSION = storage.PREFS_SCHEMA_VERSION;

  function loadUsedMovementIds() { return storage.loadUsedMovementIds(); }
  function saveUsedMovementIds() { storage.saveUsedMovementIds(state.usedMovementIds); }
  function loadUsedRiddleKeys() { return storage.loadUsedRiddleKeys(); }
  function saveUsedRiddleKeys() { storage.saveUsedRiddleKeys(state.usedRiddleKeys); }
  function loadScoreRecord() { return storage.loadScoreRecord(); }
  function saveScoreRecord(score, level, opts) { return storage.saveScoreRecord(score, level, state.starTokens, opts); }

  function savePrefs() {
    storage.savePrefsRaw({
      prefsVersion: PREFS_SCHEMA_VERSION,
      lang: state.lang,
        difficulty: state.difficulty,
        playRadiusM: state.playRadiusM,
        outdoorAreaMode: state.outdoorAreaMode,
        indoorPlayMode: state.indoorPlayMode,
        hasPlayedIndoorBefore: !!state.hasPlayedIndoorBefore,
        introHuntCompleted: !!state.introHuntCompleted,
        savedIndoorRoom: hasActiveIndoorRoom()
          ? { name: state.indoorRoom.name || '', widthM: state.indoorRoom.widthM, lengthM: state.indoorRoom.lengthM }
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
        ambientBreeze: Boolean(chkAmbientBreeze && chkAmbientBreeze.checked),
        stepSounds: chkStepSounds.checked,
        shakeGreet: chkShakeGreet.checked,
        headShadow: chkHeadShadow.checked,
        autoAnnounce: chkAutoAnnounce.checked,
        focusSparkle: chkFocusSparkle.checked,
        speech: chkSpeech.checked,
        strideM: state.strideM,
        strideProfile: state.strideProfile,
        personalStrideM: Number.isFinite(state.personalStrideM) ? state.personalStrideM : null,
        personalSwingRef: Number.isFinite(state.personalSwingRef) ? state.personalSwingRef : null,
        personalStrideSource: state.personalStrideSource || null,
        strideActiveSource: state.strideActiveSource || 'age_default',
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
        autoFlippedPathsOnly: !!state.osm.autoFlippedPathsOnly,
        avoidStairs: state.osm.avoidStairs,
        osmPreset: state.osm.preset,
        onboardingDone: !!state.onboardingDone
    });
  }

  function applyThemeFlags() {
    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      document.body.classList.toggle('high-contrast', !!chkHighContrast.checked);
    }
  }

  function loadPrefs() {
    try {
      const p = storage.loadPrefsRaw();
      if (!p) {
        if ((loadCollection().total || 0) > 0) state.introHuntCompleted = true;
        applyThemeFlags();
        return;
      }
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
      if (typeof p.introHuntCompleted === 'boolean') {
        state.introHuntCompleted = p.introHuntCompleted;
      } else if (state.hasPlayedIndoorBefore || (loadCollection().total || 0) > 0) {
        state.introHuntCompleted = true;
      }
      if (p.savedIndoorRoom && typeof p.savedIndoorRoom === 'object') {
        const w = Number(p.savedIndoorRoom.widthM);
        const l = Number(p.savedIndoorRoom.lengthM);
        if (Number.isFinite(w) && Number.isFinite(l) && w >= 1.5 && l >= 1.5 && w <= 25 && l <= 25) {
          state.indoorRoom.name = typeof p.savedIndoorRoom.name === 'string' ? p.savedIndoorRoom.name.slice(0, 28) : '';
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
      }
      if (state.outdoorSpawnMaxM > 0 && state.outdoorSpawnMaxM < state.outdoorSpawnMinM) {
        state.outdoorSpawnMaxM = state.outdoorSpawnMinM;
      }
      if (spawnMaxInput) spawnMaxInput.value = String(state.outdoorSpawnMaxM);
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
      if (p.ageProfile === 'under6' && chkCalmMode) chkCalmMode.checked = true;
      if (p.riddlesUserOverride === 'on' || p.riddlesUserOverride === 'off') {
        state.riddlesExplicitUserSet = true;
      }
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
      if (typeof p.ambientBreeze === 'boolean' && chkAmbientBreeze) chkAmbientBreeze.checked = p.ambientBreeze;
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
      if (p.strideProfile && ['under6', 'child_young', 'child_older', 'adult', 'custom'].includes(p.strideProfile)) {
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
      const hasExplicitPersonalField = Object.prototype.hasOwnProperty.call(p, 'personalStrideM');
      if (hasExplicitPersonalField) {
        if (typeof p.personalStrideM === 'number' && Number.isFinite(p.personalStrideM)) {
          state.personalStrideM = Math.min(0.85, Math.max(0.32, Math.round(p.personalStrideM * 100) / 100));
          state.personalSwingRef = (typeof p.personalSwingRef === 'number' && Number.isFinite(p.personalSwingRef))
            ? Math.min(10.0, Math.max(1.2, Math.round(p.personalSwingRef * 100) / 100))
            : null;
          state.personalStrideSource = (p.personalStrideSource === 'calibrated' || p.personalStrideSource === 'manual')
            ? p.personalStrideSource
            : 'manual';
        } else {
          state.personalStrideM = null;
          state.personalSwingRef = null;
          state.personalStrideSource = null;
        }
        if (['age_default', 'preset', 'manual', 'calibrated'].includes(p.strideActiveSource)) {
          state.strideActiveSource = p.strideActiveSource;
        } else if (
          state.strideProfile === 'custom' &&
          Number.isFinite(state.personalStrideM) &&
          Math.abs(state.strideM - state.personalStrideM) < 0.005
        ) {
          state.strideActiveSource = state.personalStrideSource || 'manual';
        } else if (STRIDE_PRESETS[state.strideProfile]) {
          state.strideActiveSource = 'preset';
        } else {
          state.strideActiveSource = 'age_default';
        }
      } else if (
        p.strideProfile === 'custom' &&
        typeof p.strideM === 'number' &&
        Number.isFinite(p.strideM) &&
        !(p.ageProfile === 'under6' && Math.abs(p.strideM - 0.38) < 0.005)
      ) {
        state.personalStrideM = Math.min(0.85, Math.max(0.32, Math.round(p.strideM * 100) / 100));
        state.personalStrideSource = 'manual';
        state.strideActiveSource = 'manual';
      } else if (p.strideProfile && STRIDE_PRESETS[p.strideProfile]) {
        state.strideActiveSource = 'preset';
      } else {
        state.strideActiveSource = 'age_default';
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
      if (typeof p.autoFlippedPathsOnly === 'boolean') {
        state.osm.autoFlippedPathsOnly = p.autoFlippedPathsOnly;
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
      if (typeof p.osmPreset === 'string' && osmPresetSelect && ['', 'klambratun', 'laugardalur', 'tjornin', 'vedurstofuhaed', 'raudavatn', 'oskjuhlid'].includes(p.osmPreset)) {
        state.osm.preset = p.osmPreset;
        osmPresetSelect.value = p.osmPreset;
      }
      applyThemeFlags();
      if (typeof applyDisplayVisibility === 'function') applyDisplayVisibility();
      if (typeof renderSafeSpots === 'function') renderSafeSpots();
      if (needsV2Migration || needsV3GyroMigration) savePrefs();
    } catch (_) {}
  }

  // STORYBOOK_CHAPTERS loaded from game/content.js

  function loadCollection() { return storage.loadCollection(); }
  function recordDiscovery(creatureId) { storage.recordDiscovery(creatureId); }
  function recordPortalDelivery(count = 1) { storage.recordPortalDelivery(count); }

  let meadowSessionId = 0;

  function getMeadowCreatures(col, storyProg) {
    const returned = (storyProg && storyProg.homecomingsByCreature) || {};
    const returnedIds = Object.keys(returned).filter((id) => (returned[id] || 0) > 0);
    const carriedOnlyIds = new Set(
      (state.carriedCreatures || [])
        .map((c) => c && c.id)
        .filter((id) => id && !(returned[id] > 0))
    );
    if (returnedIds.length > 0) {
      return CREATURES.filter((c) => (returned[c.id] || 0) > 0);
    }
    // Graceful fallback for legacy collections with confirmed homecomings but unknown creature-specific history
    const hasLegacyHomecomings = (storyProg && (storyProg.totalHomecomings || 0) > 0) || (col && (col.portalDelivered || 0) > 0);
    if (hasLegacyHomecomings && col && col.counts) {
      return CREATURES.filter((c) => (col.counts[c.id] || 0) > 0 && !carriedOnlyIds.has(c.id));
    }
    return [];
  }

  function stopFairytaleChorus() {
    meadowSessionId++;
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
    if (state.collectionChorusPlaying || state.collectionChorusStarting) {
      stopAllVoice();
      if (typeof stopStorySfx === 'function') stopStorySfx();
    }
    state.collectionChorusStarting = false;
    state.collectionChorusPlaying = false;
    if (btnFairytaleChorus) {
      setLabelWithIcon(btnFairytaleChorus, state.toneStyle === 'explorer' ? t().explorerChorusBtn : t().btnFairytaleChorus);
      setAttrIfChanged(btnFairytaleChorus, 'aria-pressed', 'false');
    }
  }

  async function toggleFairytaleChorus() {
    if (state.collectionChorusPlaying || state.collectionChorusStarting) {
      stopFairytaleChorus();
      return;
    }
    const col = loadCollection();
    const storyProg = storage.loadStoryProgress(state.ageProfile);
    const unlocked = getMeadowCreatures(col, storyProg);
    if (!unlocked.length) return;
    const myMeadowSid = ++meadowSessionId;
    state.collectionChorusStarting = true;
    try {
      initAudio();
      await ensureAudioRunning();
      await loadEmbeddedSfx();
      if (myMeadowSid !== meadowSessionId || !state.collectionChorusStarting || !state.collectionOpen || !audioCtx) return;
      state.collectionChorusPlaying = true;
    } finally {
      state.collectionChorusStarting = false;
    }
    const L = t();
    if (btnFairytaleChorus) {
      setLabelWithIcon(btnFairytaleChorus, L.btnStopChorus);
      setAttrIfChanged(btnFairytaleChorus, 'aria-pressed', 'true');
    }
    announceSR(L.chorusPlayingMsg);
    if (typeof playAmbientBreezePulse === 'function' && sfxBus) {
      playAmbientBreezePulse(1.0);
    }
    if (typeof playFairytalePortalBeacon === 'function' && sfxBus) {
      playFairytalePortalBeacon(sfxBus);
    }

    const cast = unlocked.slice(0, 5);
    const angles = cast.length === 1 ? [0] : (cast.length === 2 ? [-45, 45] : (cast.length === 3 ? [-60, 0, 60] : [-65, -25, 25, 65, 0]));
    const scheduleCreatureCall = (c, angleDeg, delayMs, distM = 2.6) => {
      const tid = schedTimeout(() => {
        if (myMeadowSid !== meadowSessionId || !state.collectionChorusPlaying || !state.collectionOpen || !audioCtx) return;
        const buf = getCreatureSfxBuffer(c);
        if (!buf) return;
        const panner = new HeadShadowPanner(audioCtx, sfxBus, reverbBus);
        panner.update(distM, angleDeg, 8, chkHeadShadow.checked, state.mode === 'indoor');
        const src = audioCtx.createBufferSource();
        src.buffer = buf;
        const g = audioCtx.createGain();
        g.gain.value = getCreatureSfxNormGain(c, 0.7) * 0.72;
        src.connect(g);
        g.connect(panner.input);
        src.start();
        state.collectionChorusNodes.push({ src, panner });
      }, delayMs);
      state.collectionChorusTimers.push(tid);
    };

    // Wave 1: Gentle opening creature chorus
    cast.forEach((c, idx) => scheduleCreatureCall(c, angles[idx % angles.length], 400 + idx * 900, 2.5));

    // Sequential non-overlapping Meadow dialogue using actual onEnded completion callbacks
    const meadowLines = [];
    if (state.toneStyle !== 'explorer') {
      meadowLines.push('meadow_granny_01');
      if (storyProg.homecomingsByCreature && storyProg.homecomingsByCreature.cricket > 0) {
        meadowLines.push('meadow_pip_01');
      }
      if (storyProg.homecomingsByCreature && storyProg.homecomingsByCreature.frog > 0) {
        meadowLines.push('meadow_bubbles_01');
      }
    }

    const playMeadowQueue = (qIdx) => {
      if (myMeadowSid !== meadowSessionId || !state.collectionChorusPlaying || !state.collectionOpen) return;
      if (qIdx >= meadowLines.length) {
        // Closing breeze, quiet mysterious knock, and final call before clean stop
        state.collectionChorusTimers.push(schedTimeout(() => {
          if (myMeadowSid !== meadowSessionId || !state.collectionChorusPlaying || !state.collectionOpen) return;
          if (typeof playStoryKnockMotif === 'function') playStoryKnockMotif(true);
        }, 900));
        state.collectionChorusTimers.push(schedTimeout(() => {
          if (myMeadowSid !== meadowSessionId || !state.collectionChorusPlaying || !state.collectionOpen) return;
          if (typeof playAmbientBreezePulse === 'function' && sfxBus) playAmbientBreezePulse(1.0);
          if (cast[0]) scheduleCreatureCall(cast[0], 0, 300, 2.2);
        }, 2100));
        state.collectionChorusTimers.push(schedTimeout(() => {
          if (myMeadowSid === meadowSessionId) stopFairytaleChorus();
        }, 4200));
        return;
      }
      const clipId = meadowLines[qIdx];
      voice.playClip('story', clipId, {
        ignoreSpeechToggle: true,
        interrupt: false,
        onEnded: () => {
          if (myMeadowSid !== meadowSessionId || !state.collectionChorusPlaying || !state.collectionOpen) return;
          // Ambient breeze + returning creature call between speakers
          if (typeof playAmbientBreezePulse === 'function' && sfxBus) playAmbientBreezePulse(1.0);
          const nextCreature = cast[qIdx % cast.length];
          if (nextCreature) scheduleCreatureCall(nextCreature, -angles[qIdx % angles.length], 250, 2.8);
          state.collectionChorusTimers.push(schedTimeout(() => {
            playMeadowQueue(qIdx + 1);
          }, 1400));
        }
      });
    };

    if (meadowLines.length > 0) {
      state.collectionChorusTimers.push(schedTimeout(() => playMeadowQueue(0), 2200));
    } else {
      state.collectionChorusTimers.push(schedTimeout(() => {
        if (myMeadowSid === meadowSessionId) stopFairytaleChorus();
      }, 6500));
    }
  }

  let lastCollectionSig = '';
  function renderCollection() {
    const L = t();
    const sUi = L.storyUi || {};
    const col = loadCollection();
    const storyProg = storage.loadStoryProgress(state.ageProfile);
    const milestones = storage.getStoryMilestones(state.ageProfile);
    const needByChapter = {};
    milestones.forEach((m) => { needByChapter[m.id] = m.need; });
    const uniqueFound = CREATURES.filter((c) => (col.counts[c.id] || 0) > 0).length;
    const homecomingsTotal = storyProg.totalHomecomings || 0;
    const unlockedSet = new Set(Array.isArray(storyProg.unlockedChapters) ? storyProg.unlockedChapters : []);
    const completedSet = new Set(Array.isArray(storyProg.completedChapters) ? storyProg.completedChapters : []);
    setTextIfChanged(collectionStats, uniqueFound === 0 && L.msgEmptyCollection
      ? L.msgEmptyCollection
      : L.collectionStats(uniqueFound, CREATURES.length, col.total || 0, Math.max(col.portalDelivered || 0, homecomingsTotal)));
    const meadowCreatures = getMeadowCreatures(col, storyProg);
    if (btnFairytaleChorus) {
      btnFairytaleChorus.disabled = meadowCreatures.length === 0;
      const chorusIdleLbl = state.toneStyle === 'explorer' ? L.explorerChorusBtn : L.btnFairytaleChorus;
      setLabelWithIcon(btnFairytaleChorus, state.collectionChorusPlaying ? L.btnStopChorus : chorusIdleLbl);
      setAttrIfChanged(btnFairytaleChorus, 'aria-pressed', state.collectionChorusPlaying ? 'true' : 'false');
    }
    const btnHearIntro = $('btnHearStoryIntro');
    if (btnHearIntro && sUi.btnHearIntro) setTextIfChanged(btnHearIntro, sUi.btnHearIntro);
    const contWrap = $('btnContinueStoryWrap');
    const contBtn = $('btnContinueStory');
    const hasCheckpoint = Boolean(storyProg.checkpoint && storyProg.checkpoint.sceneId);
    if (contWrap) contWrap.classList.toggle('hidden', !hasCheckpoint);
    if (contBtn) {
      const isIntroCp = hasCheckpoint && storyProg.checkpoint.sceneId === 'intro';
      const contLabel = isIntroCp ? sUi.btnContinueIntro : sUi.btnContinueStory;
      if (contLabel) setTextIfChanged(contBtn, contLabel);
    }
    const teaserWrap = $('btnStoryTeaserWrap');
    const teaserBtn = $('btnStoryTeaser');
    const teaserUnlocked = completedSet.has('ch1');
    if (teaserWrap) teaserWrap.classList.toggle('hidden', !teaserUnlocked);
    if (teaserBtn && sUi.btnCh2Teaser) setTextIfChanged(teaserBtn, sUi.btnCh2Teaser);

    const sig = `${state.lang}|${state.ageProfile}|${col.total || 0}|${col.portalDelivered || 0}|${homecomingsTotal}|${meadowCreatures.length}|${Array.from(unlockedSet).join(',')}|${Array.from(completedSet).join(',')}|${hasCheckpoint ? storyProg.checkpoint.sceneId : ''}|${CREATURES.map((c) => `${c.id}:${col.counts[c.id] || 0}`).join(',')}`;
    if (sig === lastCollectionSig) return;
    lastCollectionSig = sig;

    if (storybookGrid) {
      storybookGrid.innerHTML = '';
      STORYBOOK_CHAPTERS.forEach((ch) => {
        const interactiveScene = (StoryBank && StoryBank.scenes && StoryBank.scenes[ch.id]) ? StoryBank.scenes[ch.id] : null;
        const isInteractive = Boolean(interactiveScene);
        const needCount = Number.isFinite(needByChapter[ch.id]) ? needByChapter[ch.id] : ch.need;
        const unlocked = homecomingsTotal >= needCount || unlockedSet.has(ch.id);
        const card = document.createElement('div');
        card.className = 'story-chapter' + (unlocked ? ' unlocked' : '');
        const badgeHtml = unlocked ? '<span aria-hidden="true">✨</span>' : '<span aria-hidden="true">🔒</span>';
        const displayTitle = isInteractive ? ((interactiveScene.titles && interactiveScene.titles[state.lang]) || ch.title[state.lang]) : ch.title[state.lang];
        const customDesc = isInteractive && interactiveScene.descriptions && interactiveScene.descriptions[state.lang];
        const displayDesc = unlocked
          ? (isInteractive ? (completedSet.has(ch.id) ? sUi.btnListenAgain : (customDesc || (ch.id === 'ch1' ? sUi.ch1TeaserDesc : ch.text[state.lang]))) : ch.text[state.lang])
          : L.chapterLocked(needCount);
        card.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <strong>${displayTitle}</strong>
            <span class="badge ${unlocked ? 'found' : ''}">${badgeHtml}</span>
          </div>
          <div style="font-size:0.88rem; color:${unlocked ? '#e2e8f0' : 'var(--muted)'};">${displayDesc}</div>
        `;
        if (unlocked) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'small';
          btn.setAttribute('data-chapter-id', ch.id);
          const btnLbl = isInteractive ? sUi.btnPlay : L.readChapterBtn;
          setLabelWithIcon(btn, btnLbl);
          btn.setAttribute('aria-label', `${stripTrailingIcon(btnLbl)}: ${displayTitle}`);
          btn.addEventListener('click', async () => {
            stopFairytaleChorus();
            if (isInteractive) {
              openStoryScene(ch.id, { returnTab: 'collection' });
              return;
            }
            initAudio();
            await ensureAudioRunning();
            if (!state.collectionOpen) return;
            const chapterText = ch.text[state.lang];
            stopAllVoice();
            announceSR(chapterText);
            state.collectionPreviewPlaying = true;
            playPiperClip('story', ch.id, chapterText, () => { state.collectionPreviewPlaying = false; }, false);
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
        <div style="font-size:0.86rem; color:var(--muted);">${unlocked ? getCreatureFact(c, state.lang) : L.collectionLocked}</div>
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
          const buf = getCreatureSfxBuffer(c);
          if (buf && audioCtx) {
            const src = audioCtx.createBufferSource();
            src.buffer = buf;
            src.connect(sfxBus || masterGain);
            src.start();
          }
          const factText = getCreatureFact(c, state.lang);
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

  function loadSavedRoutes() { return storage.loadSavedRoutes(); }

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
        // Validate every target against the active play area BEFORE clearing the current game
        const curRadius = activePlayRadiusM();
        const isIndoor = state.mode === 'indoor';
        const roomActive = isIndoor && isIndoorRoomActive();
        const modeMismatch = Boolean(isIndoor && rt.mode === 'gps');
        const emptyTargets = !Array.isArray(rt.targets) || rt.targets.length === 0;
        const outOfRange = emptyTargets || rt.targets.some((pt) => {
          if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return true;
          if (roomActive) {
            return Math.abs(pt.x) > state.indoorRoom.halfW * 0.90 + 1e-6 || Math.abs(pt.y) > state.indoorRoom.halfL * 0.90 + 1e-6;
          }
          if (isIndoor) {
            return Math.hypot(pt.x, pt.y) > Math.max(0.25, (state.indoorRadiusM || curRadius) * 0.90) + 1e-6;
          }
          return false;
        });
        if (modeMismatch || outOfRange || (isIndoor && Number(rt.radius) > 20)) {
          speakSystem(L.msgRouteIncompatible, true);
          return;
        }
        clearTargets();
        dismissLevelBanner();
        if (!isIndoor) {
          state.playRadiusM = Math.min(250, Math.max(12, Math.round(rt.radius || state.playRadiusM)));
          radiusSlider.value = String(state.playRadiusM);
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
        }
        if (rt.osm && rt.osm.active) {
          const srcOsm = rt.osm;
          state.osm.active = Boolean(srcOsm.active);
          if (srcOsm.mode && ['parks_paths', 'paths_only', 'off'].includes(srcOsm.mode)) state.osm.mode = srcOsm.mode;
          if (Array.isArray(srcOsm.parks)) state.osm.parks = srcOsm.parks;
          if (Array.isArray(srcOsm.paths)) {
            state.osm.paths = srcOsm.paths;
            state.osm.sampledPaths = Geo.sampleOsmPaths({ active: true, paths: state.osm.paths }, 4.0);
          }
          if (Array.isArray(srcOsm.hazards)) state.osm.hazards = srcOsm.hazards;
          if (Array.isArray(srcOsm.streetLines)) state.osm.streetLines = srcOsm.streetLines;
          if (Array.isArray(srcOsm.majorStreetLines)) state.osm.majorStreetLines = srcOsm.majorStreetLines;
          if (Array.isArray(srcOsm.barrierLines)) state.osm.barrierLines = srcOsm.barrierLines;
          if (Array.isArray(srcOsm.stairPaths)) state.osm.stairPaths = srcOsm.stairPaths;
          if (srcOsm.counts && typeof srcOsm.counts === 'object') {
            state.osm.counts = {
              parks: Number(srcOsm.counts.parks) || 0,
              paths: Number(srcOsm.counts.paths) || 0,
              hazards: Number(srcOsm.counts.hazards) || 0,
              stairs: Number(srcOsm.counts.stairs) || 0
            };
          }
          if (srcOsm.origin && Number.isFinite(srcOsm.origin.lat) && Number.isFinite(srcOsm.origin.lon)) {
            state.osm.origin = { lat: srcOsm.origin.lat, lon: srcOsm.origin.lon };
          }
          if (typeof srcOsm.statusKey === 'string') state.osm.statusKey = srcOsm.statusKey;
          if (Array.isArray(srcOsm.statusArgs)) state.osm.statusArgs = srcOsm.statusArgs;
          if (typeof srcOsm.preset === 'string') state.osm.preset = srcOsm.preset;
          if (typeof srcOsm.isOfflinePack === 'boolean') state.osm.isOfflinePack = srcOsm.isOfflinePack;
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
        const hadFocus = document.activeElement === btnDel;
        const list = loadSavedRoutes();
        const removed = list.splice(idx, 1)[0];
        storage.saveRoutesList(list, 8);
        renderRoutes();
        if (hadFocus) {
          const remainingDel = routeList ? routeList.querySelectorAll('button.small') : [];
          if (remainingDel.length > 0) focusSafely(remainingDel[Math.min(idx * 2, remainingDel.length - 1)]);
          else if (btnSaveRoute) focusSafely(btnSaveRoute);
        }
        if (removed) {
          const delMsg = `${L.deleteRouteBtn}: ${removed.name}`;
          addLog(delMsg);
          speakSystem(delMsg, true);
        }
      });
      actions.appendChild(btnLoad);
      actions.appendChild(btnDel);
      row.appendChild(actions);
      routeList.appendChild(row);
    });
  }

  function saveCurrentRoute() {
    if (!Array.isArray(state.targets) || state.targets.length === 0) {
      speakSystem(t().msgRouteIncompatible, true);
      return;
    }
    const routes = loadSavedRoutes();
    const customName = routeNameInput && routeNameInput.value ? routeNameInput.value.trim() : '';
    const name = customName || `#${routes.length + 1} (${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`;
    routes.unshift({
      name,
      mode: state.mode,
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
    storage.saveRoutesList(routes, 8);
    if (routeNameInput) routeNameInput.value = '';
    renderRoutes();
    const savedMsg = t().routeSaved(name);
    addLog(savedMsg);
    speakSystem(savedMsg, true);
  }

  function recordPlayerMovement(prevX, prevY, newX, newY, overrideDist) {
    if (!state.running) return;
    const step = (typeof overrideDist === 'number' && Number.isFinite(overrideDist))
      ? overrideDist
      : Math.hypot(newX - prevX, newY - prevY);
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
  function announceSR(text, forceLive = false) {
    if (!text) return;
    devSim.lastSpokenText = String(text);
    // Strictly mutually exclusive: only write to #srLive when Screen Reader Only mode is checked
    // (or when both Speech and SR are off so an explicit hint never produces total silence).
    if (!srLive || (!forceLive && (!chkSrMode || !chkSrMode.checked))) return;
    srAnnounceFlip = !srAnnounceFlip;
    const msg = srAnnounceFlip ? `${text}\u00A0` : String(text);
    // Route modal announcements exclusively to the active dialog's persistent live region (background #srLive is isolated).
    if (state.quickDrawerOpen && quickSettingsDrawer && !quickSettingsDrawer.classList.contains('hidden') && $('quickDrawerSrLive')) {
      $('quickDrawerSrLive').textContent = msg;
      return;
    }
    if (typeof storyState !== 'undefined' && storyState && storyState.open && $('storySrLive')) {
      $('storySrLive').textContent = msg;
      return;
    }
    if (typeof practiceState !== 'undefined' && practiceState && practiceState.open && $('learningSrLive')) {
      $('learningSrLive').textContent = msg;
      // Preserve #srLive mirror for existing accessibility tests while modal isolation sets #srLive aria-hidden="true".
      srLive.textContent = msg;
      return;
    }
    if (startPromptCard && !startPromptCard.classList.contains('hidden') && $('startPromptSrLive')) {
      $('startPromptSrLive').textContent = msg;
      return;
    }
    if (indoorRoomCard && !indoorRoomCard.classList.contains('hidden') && $('indoorRoomSrLive')) {
      $('indoorRoomSrLive').textContent = msg;
      return;
    }
    srLive.textContent = msg;
  }

  function speakSystem(text, interrupt = true, sysKeys = null, skipLog = false, onEnded = null, queueOpts = null) {
    devSim.lastSpokenText = String(text || '');
    if (!skipLog) addLog(text);
    const bothOff = (!chkSrMode || !chkSrMode.checked) && (!chkSpeech || !chkSpeech.checked);
    announceSR(text, bothOff);
    if (chkSrMode.checked || !chkSpeech.checked) {
      if (chkSrMode.checked) {
        const srTxt = String(text || '').trim();
        if (srTxt) {
          const estSrMs = Math.min(6000, Math.max(1800, Math.round((srTxt.length / 14) * 1000)));
          const nowSr = nowPerf();
          state.srBusyUntilMs = interrupt ? (nowSr + estSrMs) : Math.max(state.srBusyUntilMs || 0, nowSr + estSrMs);
        }
      }
      if (typeof onEnded === 'function') onEnded();
      return true;
    }

    // Prefer offline Web Audio Piper clips whenever available across all languages so iOS Safari
    // speechSynthesis never hijacks AVAudioSession or glitches 3D spatial audio during gameplay.
    const hasOfflineKeys = Array.isArray(sysKeys) && sysKeys.length > 0 && audioCtx && audioCtx.state === 'running' && voiceBus
      && sysKeys.every((k) => EMBEDDED_AUDIO.tts && EMBEDDED_AUDIO.tts[`${state.lang}|sys|${k}`]);
    if (hasOfflineKeys) {
      if (!interrupt && voice.isBusy()) {
        if (typeof onEnded === 'function') onEnded();
        return false;
      }
      if (interrupt) stopAllVoice();
      else stopActiveVoiceNodesOnly({ cancelSynth: false });
      voice.setVoiceSafetyUntil(nowPerf() + 3000);
      updateContinuousSpeechDucking();
      playSysClipQueue(sysKeys, onEnded, queueOpts);
      return true;
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      if (typeof onEnded === 'function') onEnded();
      return true;
    }
    let utt = null;
    try {
      if (interrupt) stopAllVoice();
      else stopActiveVoiceNodesOnly({ cancelSynth: false });
      const mySeq = typeof voice.getSeqId === 'function' ? voice.getSeqId() : state.voiceSeqId;
      let doneFired = false;
      utt = new SpeechSynthesisUtterance(text);
      const finishUtt = () => {
        activeSynthUtterances.delete(utt);
        if (activeSynthUtterances.size === 0) voice.setSynthSpeakUntil(0);
        updateContinuousSpeechDucking();
        if (!doneFired) {
          doneFired = true;
          const curSeq = typeof voice.getSeqId === 'function' ? voice.getSeqId() : state.voiceSeqId;
          if (mySeq === curSeq && typeof onEnded === 'function') onEnded();
        }
      };
      utt.lang = t().locale;
      utt.rate = 1.0;
      utt.pitch = 1.04;
      const nowMs = nowPerf();
      const estMs = Math.min(9000, Math.max(1500, String(text || '').length * 80));
      const baseUntil = (!interrupt && voice.getSynthSpeakUntil) ? Math.max(nowMs, voice.getSynthSpeakUntil()) : nowMs;
      voice.setSynthSpeakUntil(Math.min(nowMs + 10000, baseUntil + estMs));
      updateContinuousSpeechDucking();
      trackSynthUtterance(utt);
      utt.onend = finishUtt;
      utt.onerror = finishUtt;
      if (window.speechSynthesis.paused && typeof window.speechSynthesis.resume === 'function') {
        try { window.speechSynthesis.resume(); } catch (_) {}
      }
      window.speechSynthesis.speak(utt);
      return true;
    } catch (_) {
      if (utt) activeSynthUtterances.delete(utt);
      if (typeof onEnded === 'function') onEnded();
      return false;
    }
  }

  const diag = (typeof HljodleitDiagnostics !== 'undefined' && HljodleitDiagnostics)
    ? HljodleitDiagnostics.createDiagnosticsLogger({ maxEntries: 120, nowPerf: () => nowPerf() })
    : { record() {}, getEvents() { return []; }, clear() {}, formatReport() { return ''; } };
  function recordDiag(tag, detail) { diag.record(tag, detail); }
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('error', (ev) => {
      const msg = ev && ev.message ? String(ev.message).slice(0, 140) : 'window error';
      recordDiag('error', `${msg} (${ev && ev.lineno ? ev.lineno : 0})`);
    });
    window.addEventListener('unhandledrejection', (ev) => {
      const reason = ev && ev.reason ? String(ev.reason.message || ev.reason).slice(0, 140) : 'unhandled rejection';
      recordDiag('error', `promise: ${reason}`);
    });
  }

  function buildDiagnosticsReport() {
    const ss = (typeof window !== 'undefined' && window.speechSynthesis) ? window.speechSynthesis : null;
    const verEl = $('appVersionBadge');
    const verStr = verEl && verEl.textContent ? verEl.textContent.trim() : 'dev';
    const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
    const platform = /iPad|iPhone|iPod/i.test(ua) ? 'iOS' : (/Android/i.test(ua) ? 'Android' : 'Web');
    const unfound = state.targets.filter((tg) => !tg.found);
    const targetsList = unfound.map((tg) => {
      const dx = tg.x - state.player.x;
      const dy = tg.y - state.player.y;
      const d = Math.hypot(dx, dy).toFixed(1);
      const rel = Math.round(relativeAngleDeg(dx, dy, state.player.heading));
      return `${tg.arch.id}@${d}m(${rel}deg)`;
    });
    const targetsSummary = `${unfound.length}/${state.targets.length} active${targetsList.length ? ' [' + targetsList.join(', ') + ']' : ''}, pendingRespawns=${state.pendingRespawns.length}`;
    const toggles = [
      `riddles=${isRiddlesActive() ? 'on' : 'off'}(chk=${!!(chkRiddlesEnabled && chkRiddlesEnabled.checked)},ov=${state.riddlesUserOverride || 'auto'})`,
      `move=${isMovementChallengesActive() ? 'on' : 'off'}`,
      `portal=${isHomePortalActive() ? 'on' : 'off'}(carried=${state.carriedCreatures.length})`,
      `calm=${!!(chkCalmMode && chkCalmMode.checked)}`,
      `sr=${!!(chkSrMode && chkSrMode.checked)}`,
      `speech=${!!(chkSpeech && chkSpeech.checked)}`,
      `autoAnn=${!!(chkAutoAnnounce && chkAutoAnnounce.checked)}`,
      `focusDuck=${!!(chkFocusDuck && chkFocusDuck.checked)}`,
      `headShadow=${!!(chkHeadShadow && chkHeadShadow.checked)}`,
      `heading=${state.headingMode}`,
      `headset=${state.headsetMode}`
    ].join(', ');
    const osmCounts = (state.osm && state.osm.counts) || {};
    const mapState = [
      `areaMode=${state.outdoorAreaMode}`,
      `osm=${Boolean(state.osm && state.osm.active)}(${state.osm ? state.osm.mode : 'off'})`,
      `preset=${(state.osm && state.osm.preset) || 'auto'}`,
      `paths=${osmCounts.paths || 0}`,
      `parks=${osmCounts.parks || 0}`,
      `bldg=${osmCounts.buildings || 0}`,
      `roads=${osmCounts.roads || 0}`,
      `customZone=${hasActiveCustomZone()}`,
      `linearRoute=${hasActiveLinearRoute()}`
    ].join(', ');
    const mv = state.activeMovement;
    const rid = state.activeRiddle;
    const encounterState = [
      `riddle=${rid ? (rid.target.arch.id + ':' + (rid.riddle && rid.riddle.key ? rid.riddle.key : 'q')) : 'none'}`,
      `movement=${mv ? (mv.challenge.action + ' ' + mv.progress + '/' + mv.challenge.targetCount + ' hints=' + mv.hintsUsed + '/' + mv.maxHints) : 'none'}`,
      `hasOrient=${state.hasOrientationHeading}`
    ].join(', ');

    return diag.formatReport({
      version: verStr,
      platform,
      lang: state.lang,
      ageProfile: state.ageProfile,
      mode: state.mode,
      subMode: state.mode === 'gps' ? state.outdoorAreaMode : state.indoorPlayMode,
      running: state.running,
      sessionConfigured: state.sessionConfigured,
      hasStartedOnce: state.hasStartedOnce,
      audioState: audioCtx ? audioCtx.state : 'none',
      voiceSpeaking: isVoiceSpeaking(),
      synthState: ss ? `${ss.speaking}/${ss.pending}` : 'n/a',
      permGeo: state.permissions.geolocation,
      permMotion: state.permissions.motion,
      permOrient: state.permissions.orientation,
      playerX: state.player.x,
      playerY: state.player.y,
      playerHeading: state.player.heading,
      indoorRadiusM: state.indoorRadiusM,
      indoorCatchRadiusM: state.indoorCatchRadiusM,
      strideM: state.strideM,
      indoorStepSens: state.indoorStepSens,
      indoorSteps: (typeof indoorPdr !== 'undefined' && indoorPdr) ? indoorPdr.steps : 0,
      motionEvents: motionEventCount,
      playRadiusM: state.playRadiusM,
      spawnMinM: state.outdoorSpawnMinM,
      spawnMaxM: state.outdoorSpawnMaxM,
      gpsAccuracy: state.gpsAccuracy,
      stepGateActive: state.outdoorMotionSeenAt > 0,
      level: state.level,
      score: state.score,
      catchesTotal: state.catchesTotal,
      difficulty: state.difficulty,
      activeCountPref: state.activeCountPref,
      tutorialStep: state.tutorialStep,
      toggles,
      mapState,
      encounterState,
      targetsSummary
    });
  }

  const pendingLogEntries = [];
  function flushPendingLogs() {
    if (!logBox || pendingLogEntries.length === 0) return;
    while (pendingLogEntries.length > 0) {
      const el = document.createElement('div');
      el.textContent = pendingLogEntries.shift();
      logBox.prepend(el);
      while (logBox.children.length > 35) logBox.removeChild(logBox.lastChild);
    }
  }

  function addLog(text) {
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const entry = `[${time}] ${text}`;
    if (isBrowsingMenus()) {
      pendingLogEntries.push(entry);
      if (pendingLogEntries.length > 35) pendingLogEntries.shift();
      return;
    }
    if (!logBox) return;
    const el = document.createElement('div');
    el.textContent = entry;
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

  function hasLiveGpsFixForRecording() {
    if (state.mode !== 'gps') return false;
    const gps = getGpsReadinessState({ forRecording: true });
    return Boolean(
      gps.ready &&
      state.gpsOrigin &&
      state.gpsLatestLatLon &&
      Number.isFinite(state.gpsLatestLatLon.lat) &&
      Number.isFinite(state.gpsLatestLatLon.lon)
    );
  }

  function explainRecordingGpsUnavailable() {
    const L = t();
    if (state.mode !== 'gps') {
      speakSystem(L.msgRecordNeedOutdoorGps, true);
      return;
    }
    if (state.permissions && state.permissions.geolocation === 'denied') {
      speakSystem(L.msgGpsDenied || L.msgGpsWait, true);
      return;
    }
    speakSystem(L.msgGpsWait, true, ['gps_wait']);
  }

  function getCurrentEarthLatLon(opts = null) {
    const requireLive = Boolean(opts && opts.requireLiveFix);
    if (requireLive) {
      if (!hasLiveGpsFixForRecording()) return null;
      return { ...state.gpsLatestLatLon };
    }
    if (state.gpsLatestLatLon && Number.isFinite(state.gpsLatestLatLon.lat) && Number.isFinite(state.gpsLatestLatLon.lon)) {
      return { ...state.gpsLatestLatLon };
    }
    if (state.mode === 'gps' && !state.gpsOrigin) return null;
    const ref = state.gpsOrigin || OSM_PRESETS.klambratun;
    const ll = metersOffsetToLatLon(state.player.x || 0, state.player.y || 0, ref);
    return { lat: ll.lat, lon: ll.lon, acc: state.gpsAccuracy };
  }

  function hasActiveCustomZone() {
    return Boolean(state.customZone && state.customZone.activeZone && Array.isArray(state.customZone.localPoly) && state.customZone.localPoly.length >= 3);
  }

  function loadSavedCustomZones() { return storage.loadSavedCustomZones((n) => t().customZoneDefaultName(n)); }
  function saveCustomZoneRecord(zone) { return storage.saveCustomZoneRecord(zone, (n) => t().customZoneDefaultName(n)); }

  function reprojectActiveCustomZone() {
    const cz = state.customZone;
    if (!cz || !cz.activeZone || !Array.isArray(cz.activeZone.corners) || cz.activeZone.corners.length < 3) {
      if (cz) { cz.localPoly = []; cz.metrics = null; }
      return false;
    }
    const hasRealOrigin = Boolean(state.gpsOrigin);
    if (!hasRealOrigin && state.mode === 'sim') {
      state.gpsOrigin = { lat: cz.activeZone.home.lat, lon: cz.activeZone.home.lon };
    }
    const origin = state.gpsOrigin || { lat: cz.activeZone.home.lat, lon: cz.activeZone.home.lon };
    const localPoly = cz.activeZone.corners.map((c) => gpsToMeters(c.lat, c.lon, origin));
    const localHome = gpsToMeters(cz.activeZone.home.lat, cz.activeZone.home.lon, origin);
    cz.localPoly = localPoly;
    cz.metrics = computePolygonMetrics(localPoly, localHome);
    if (state.mode !== 'indoor' && state.outdoorAreaMode === 'custom' && (hasRealOrigin || state.mode === 'sim')) {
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
          if (isCur) row.setAttribute('aria-current', 'true');
          const info = document.createElement('span');
          const activeTag = isCur ? ` (${L.activeBadge || 'Active'})` : '';
          info.textContent = `${z.name}${activeTag} (${z.corners.length} • ${z.widthM}×${z.heightM} m)`;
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
    if (state.mode !== 'gps') {
      explainRecordingGpsUnavailable();
      return false;
    }
    if (state.running) setGameRunning(false, false);
    if (typeof resetLinearRouteDraft === 'function') resetLinearRouteDraft();
    if (typeof closeOutdoorImport === 'function') closeOutdoorImport(false);
    state.customZone.phase = 'recording';
    state.customZone.draftCorners = [];
    state.customZone.draftMetrics = null;
    state.customZone.announcedLoopClose = false;
    renderCustomZoneUI();
    syncRecordingWakeAndMedia();
    speakSystem(hasLiveGpsFixForRecording() ? t().msgZoneStart : t().msgGpsWait, true);
    if (btnZoneMarkCorner) focusSafely(btnZoneMarkCorner);
    return true;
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
    const pt = getCurrentEarthLatLon({ requireLiveFix: true });
    if (!pt) {
      explainRecordingGpsUnavailable();
      return false;
    }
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
      const cur = getCurrentEarthLatLon({ requireLiveFix: true });
      if (!cur) {
        explainRecordingGpsUnavailable();
        return false;
      }
      const hLocal = gpsToMeters(cur.lat, cur.lon, ref);
      if (Geo.pointInPolygon(hLocal.x, hLocal.y, localDraft)) {
        homeLL = { lat: cur.lat, lon: cur.lon };
      } else {
        const ctr = metrics.safeCenter || metrics.centroid;
        homeLL = metersOffsetToLatLon(ctr.x, ctr.y, ref);
        finalHomeMode = 'center';
      }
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
    if (!saveCustomZoneRecord(zone)) {
      speakSystem(L.msgSaveFailed, true);
      return false;
    }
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
    const cur = getCurrentEarthLatLon({ requireLiveFix: true });
    if (!cur) {
      explainRecordingGpsUnavailable();
      return false;
    }
    const ref = cz.activeZone.corners[0];
    const localPoly = cz.activeZone.corners.map((c) => gpsToMeters(c.lat, c.lon, ref));
    const hLocal = gpsToMeters(cur.lat, cur.lon, ref);
    let nextHome = { lat: cur.lat, lon: cur.lon };
    let nextMode = 'here';
    if (!Geo.pointInPolygon(hLocal.x, hLocal.y, localPoly)) {
      const m = computePolygonMetrics(localPoly);
      const ctr = (m && (m.safeCenter || m.centroid)) || { x: 0, y: 0 };
      nextHome = metersOffsetToLatLon(ctr.x, ctr.y, ref);
      nextMode = 'center';
    }
    const prevHome = cz.activeZone.home;
    const prevMode = cz.activeZone.homeMode;
    cz.activeZone.home = nextHome;
    cz.activeZone.homeMode = nextMode;
    if (!saveCustomZoneRecord(cz.activeZone)) {
      cz.activeZone.home = prevHome;
      cz.activeZone.homeMode = prevMode;
      speakSystem(t().msgSaveFailed, true);
      return false;
    }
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
    storage.deleteCustomZoneRecord(id, (n) => t().customZoneDefaultName(n));
    const deletedActive = state.customZone.activeZoneId === id;
    if (deletedActive) {
      state.customZone.activeZoneId = null;
      state.customZone.activeZone = null;
      state.customZone.localPoly = [];
      state.customZone.metrics = null;
      savePrefs();
    }
    lastCustomZonesSig = '';
    renderCustomZoneUI();
    if (deletedActive && state.mode !== 'indoor' && state.tutorialStep === 0 && (state.targets.length > 0 || state.running)) {
      spawnParkTargets(false);
    }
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

  function loadSavedLinearRoutes() { return storage.loadSavedLinearRoutes((n) => t().linearRouteDefaultName(n)); }
  function saveLinearRouteRecord(route) { return storage.saveLinearRouteRecord(route, (n) => t().linearRouteDefaultName(n)); }

  function reprojectActiveLinearRoute(opts = {}) {
    const lr = state.linearRoute;
    if (!lr || !lr.activeRoute || !Array.isArray(lr.activeRoute.points) || lr.activeRoute.points.length < 2) {
      if (lr) lr.localLine = [];
      return false;
    }
    const hasRealOrigin = Boolean(state.gpsOrigin);
    if (!hasRealOrigin && state.mode === 'sim') {
      state.gpsOrigin = { lat: lr.activeRoute.points[0].lat, lon: lr.activeRoute.points[0].lon };
    }
    const origin = state.gpsOrigin || { lat: lr.activeRoute.points[0].lat, lon: lr.activeRoute.points[0].lon };
    lr.localLine = lr.activeRoute.points.map((p) => gpsToMeters(p.lat, p.lon, origin));
    lr.turnVertices = getPolylineTurnVertices(lr.localLine, 22);
    if (opts.anchorHome && state.mode !== 'indoor' && state.outdoorAreaMode === 'linear' && isHomePortalActive() && lr.localLine.length >= 2 && (hasRealOrigin || state.mode === 'sim')) {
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
      const curPt = getCurrentEarthLatLon({ requireLiveFix: true });
      const previewPts = lr.draftPoints.length ? (curPt ? [...lr.draftPoints, curPt] : [...lr.draftPoints]) : [];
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
        const curPt = getCurrentEarthLatLon({ requireLiveFix: true });
        const previewPts = lr.draftPoints.length ? (curPt ? [...lr.draftPoints, curPt] : [...lr.draftPoints]) : [];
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
          if (isCur) row.setAttribute('aria-current', 'true');
          const info = document.createElement('span');
          const activeTag = isCur ? ` (${L.activeBadge || 'Active'})` : '';
          info.textContent = `${rt.name}${activeTag} (${rt.points.length} • ${rt.lengthM} m)`;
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
    if (state.mode !== 'gps') {
      explainRecordingGpsUnavailable();
      return false;
    }
    if (state.running) setGameRunning(false, false);
    if (typeof resetCustomZoneDraft === 'function') resetCustomZoneDraft();
    if (typeof closeOutdoorImport === 'function') closeOutdoorImport(false);
    const lr = state.linearRoute;
    lr.recording = true;
    lr.refBearingDeg = null;
    const startPt = getCurrentEarthLatLon({ requireLiveFix: true });
    if (startPt) {
      lr.draftPoints = [{ lat: startPt.lat, lon: startPt.lon, acc: startPt.acc, auto: false, hasRealGps: true }];
      lr.prevLegPt = { lat: startPt.lat, lon: startPt.lon };
      renderLinearRouteUI();
      syncRecordingWakeAndMedia();
      speakSystem(t().msgLinearStart(lr.turnAngleDeg), true);
    } else {
      lr.draftPoints = [];
      lr.prevLegPt = null;
      renderLinearRouteUI();
      syncRecordingWakeAndMedia();
      explainRecordingGpsUnavailable();
    }
    if (btnLinearMarkPt) focusSafely(btnLinearMarkPt);
    return true;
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
    const cur = getCurrentEarthLatLon({ requireLiveFix: true });
    if (!cur) {
      if (isManual) explainRecordingGpsUnavailable();
      return false;
    }
    if (lr.draftPoints.length > 0) {
      const last = lr.draftPoints[lr.draftPoints.length - 1];
      const delta = gpsToMeters(cur.lat, cur.lon, last);
      if (Math.hypot(delta.x, delta.y) < 2.5) {
        if (isManual) speakSystem(L.msgLinearTooClose, true);
        return false;
      }
    }
    lr.draftPoints.push({ lat: cur.lat, lon: cur.lon, acc: cur.acc, auto: !isManual, hasRealGps: true });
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
    const endPt = getCurrentEarthLatLon({ requireLiveFix: true });
    if (endPt) {
      if (rawPts.length > 0) {
        const last = rawPts[rawPts.length - 1];
        const dEnd = gpsToMeters(endPt.lat, endPt.lon, last);
        if (Math.hypot(dEnd.x, dEnd.y) >= 3.0) {
          rawPts.push({ lat: endPt.lat, lon: endPt.lon, auto: false });
        }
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

    if (!saveLinearRouteRecord(route)) {
      speakSystem(L.msgSaveFailed, true);
      return false;
    }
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
    storage.deleteLinearRouteRecord(id, (n) => t().linearRouteDefaultName(n));
    const deletedActive = state.linearRoute.activeRouteId === id;
    if (deletedActive) {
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
    if (deletedActive && state.mode !== 'indoor' && state.tutorialStep === 0 && (state.targets.length > 0 || state.running)) {
      spawnParkTargets(false);
    }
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
    if (typeof navigator.share === 'function') {
      try {
        navigator.share({ title: name, url }).catch(() => {});
      } catch (_) {}
    }
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        Promise.resolve(navigator.clipboard.writeText(url)).then(
          () => {
            if (typeof playHeadsetAck === 'function') playHeadsetAck();
            speakSystem(L.msgShareCopied(name), true);
          },
          () => {
            speakSystem(L.msgShareReady(name), true);
          }
        );
        return url;
      } catch (_) {}
    }
    speakSystem(L.msgShareReady(name), true);
    return url;
  }

  function shareCustomZoneById(id) {
    const found = loadSavedCustomZones().find((z) => z.id === id);
    if (!found || !Array.isArray(found.corners) || found.corners.length < 3) return null;
    // Privacy invariant: export ONLY relative meter geometry (zero GPS lat/lon coordinates)
    const origin = found.corners[0];
    const relCorners = found.corners.map((p) => {
      const m = gpsToMeters(p.lat, p.lon, origin);
      return [Math.round(m.x * 10) / 10, Math.round(m.y * 10) / 10];
    });
    const hM = found.home ? gpsToMeters(found.home.lat, found.home.lon, origin) : { x: 0, y: 0 };
    const code = encodeOutdoorSharePayload({
      v: 2,
      t: 'z',
      n: String(found.name || '').slice(0, 32),
      hm: found.homeMode === 'here' ? 'h' : 'c',
      m: relCorners,
      ho: [Math.round(hM.x * 10) / 10, Math.round(hM.y * 10) / 10]
    });
    return deliverShareLink(found.name, code);
  }

  function shareLinearRouteById(id) {
    const found = loadSavedLinearRoutes().find((r) => r.id === id);
    if (!found || !Array.isArray(found.points) || found.points.length < 2) return null;
    // Privacy invariant: export ONLY relative meter geometry (zero GPS lat/lon coordinates)
    const origin = found.points[0];
    const relPts = found.points.map((pt) => {
      const m = gpsToMeters(pt.lat, pt.lon, origin);
      return [Math.round(m.x * 10) / 10, Math.round(m.y * 10) / 10];
    });
    const code = encodeOutdoorSharePayload({
      v: 2,
      t: 'r',
      n: String(found.name || '').slice(0, 32),
      a: [25, 45, 90].includes(found.turnAngleDeg) ? found.turnAngleDeg : 25,
      m: relPts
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
    if (!data || (data.v !== 1 && data.v !== 2) || (data.t !== 'z' && data.t !== 'r')) {
      if (!opts.silent) speakSystem(L.msgImportInvalid, true);
      return false;
    }
    const safeName = String(data.n || '').trim().slice(0, 32);
    const localAnchor = state.gpsOrigin || OSM_PRESETS.klambratun;

    if (data.t === 'z') {
      const rawPts = data.v === 2 ? data.m : data.c;
      if (!Array.isArray(rawPts) || rawPts.length < 3 || rawPts.length > 8) {
        if (!opts.silent) speakSystem(L.msgImportInvalid, true);
        return false;
      }
      const corners = [];
      for (const pair of rawPts) {
        if (!Array.isArray(pair) || pair.length < 2) { if (!opts.silent) speakSystem(L.msgImportInvalid, true); return false; }
        const a = Number(pair[0]), b = Number(pair[1]);
        if (!Number.isFinite(a) || !Number.isFinite(b)) {
          if (!opts.silent) speakSystem(L.msgImportInvalid, true);
          return false;
        }
        if (data.v === 2) {
          if (Math.abs(a) > 2000 || Math.abs(b) > 2000) { if (!opts.silent) speakSystem(L.msgImportInvalid, true); return false; }
          corners.push(metersOffsetToLatLon(a, b, localAnchor));
        } else {
          if (Math.abs(a) > 90 || Math.abs(b) > 180) { if (!opts.silent) speakSystem(L.msgImportInvalid, true); return false; }
          corners.push({ lat: a, lon: b });
        }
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
      if (data.v === 2 && Array.isArray(data.ho) && data.ho.length >= 2) {
        const hx = Number(data.ho[0]), hy = Number(data.ho[1]);
        if (Number.isFinite(hx) && Number.isFinite(hy) && Geo.pointInPolygon(hx, hy, localDraft)) {
          home = metersOffsetToLatLon(hx, hy, corners[0]);
        }
      } else if (data.v === 1 && Array.isArray(data.h) && data.h.length >= 2) {
        const hLat = Number(data.h[0]), hLon = Number(data.h[1]);
        if (Number.isFinite(hLat) && Number.isFinite(hLon) && Math.abs(hLat) <= 90 && Math.abs(hLon) <= 180) {
          const hLocal = gpsToMeters(hLat, hLon, corners[0]);
          if (Geo.pointInPolygon(hLocal.x, hLocal.y, localDraft)) {
            home = { lat: hLat, lon: hLon };
          }
        }
      }
      const zoneGeomSig = (pts) => {
        if (!Array.isArray(pts) || !pts.length) return '';
        const p0 = pts[0];
        return pts.map((c) => {
          const m = gpsToMeters(c.lat, c.lon, p0);
          return `${Math.round(m.x * 2)},${Math.round(m.y * 2)}`;
        }).join(';');
      };
      const existingZones = loadSavedCustomZones();
      const targetSig = zoneGeomSig(corners);
      const dupZone = existingZones.find((z) => z && zoneGeomSig(z.corners) === targetSig);
      const zone = {
        id: dupZone ? dupZone.id : `cz-imp-${nowEpoch().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name: safeName || L.customZoneDefaultName(existingZones.length + 1),
        corners,
        home,
        homeMode: data.hm === 'h' ? 'here' : 'center',
        widthM: metrics.widthM,
        heightM: metrics.heightM,
        areaM2: metrics.areaM2,
        createdAt: nowEpoch()
      };
      if (!saveCustomZoneRecord(zone)) {
        if (!opts.silent) speakSystem(L.msgSaveFailed, true);
        return false;
      }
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
    const rawRoutePts = data.v === 2 ? data.m : data.p;
    if (!Array.isArray(rawRoutePts) || rawRoutePts.length < 2 || rawRoutePts.length > 200) {
      if (!opts.silent) speakSystem(L.msgImportInvalid, true);
      return false;
    }
    const points = [];
    for (const pair of rawRoutePts) {
      if (!Array.isArray(pair) || pair.length < 2) { if (!opts.silent) speakSystem(L.msgImportInvalid, true); return false; }
      const a = Number(pair[0]), b = Number(pair[1]);
      if (!Number.isFinite(a) || !Number.isFinite(b)) {
        if (!opts.silent) speakSystem(L.msgImportInvalid, true);
        return false;
      }
      if (data.v === 2) {
        if (Math.abs(a) > 5000 || Math.abs(b) > 5000) { if (!opts.silent) speakSystem(L.msgImportInvalid, true); return false; }
        points.push(metersOffsetToLatLon(a, b, localAnchor));
      } else {
        if (Math.abs(a) > 90 || Math.abs(b) > 180) { if (!opts.silent) speakSystem(L.msgImportInvalid, true); return false; }
        points.push({ lat: a, lon: b });
      }
    }
    const lenM = computeLatLonPathMeters(points);
    if (lenM < 10) {
      if (!opts.silent) speakSystem(L.msgImportInvalid, true);
      return false;
    }
    const routeGeomSig = (pts) => {
      if (!Array.isArray(pts) || !pts.length) return '';
      const p0 = pts[0];
      return pts.map((c) => {
        const m = gpsToMeters(c.lat, c.lon, p0);
        return `${Math.round(m.x * 2)},${Math.round(m.y * 2)}`;
      }).join(';');
    };
    const existingRoutes = loadSavedLinearRoutes();
    const routeTargetSig = routeGeomSig(points);
    const dupRoute = existingRoutes.find((r) => r && routeGeomSig(r.points) === routeTargetSig);
    const route = {
      id: dupRoute ? dupRoute.id : `lr-imp-${nowEpoch().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: safeName || L.linearRouteDefaultName(existingRoutes.length + 1),
      points,
      turnAngleDeg: [25, 45, 90].includes(Number(data.a)) ? Number(data.a) : 25,
      lengthM: Math.round(lenM),
      createdAt: nowEpoch()
    };
    if (!saveLinearRouteRecord(route)) {
      if (!opts.silent) speakSystem(L.msgSaveFailed, true);
      return false;
    }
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
    state.targets.forEach((tg) => {
      if (tg._activeSfxSource) {
        try { tg._activeSfxSource.stop(); } catch (_) {}
        tg._activeSfxSource = null;
      }
      if (tg.panner) tg.panner.disconnect();
    });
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
  // Pre-recorded offline trail maps loaded from game/raudavatn-paths.js
  const OFFLINE_PRESET_MAPS = (typeof HljodleitOfflineMaps !== 'undefined' && HljodleitOfflineMaps) ? HljodleitOfflineMaps : {};

  function getOfflinePresetMap(presetKey) {
    return (presetKey && OFFLINE_PRESET_MAPS[presetKey]) ? OFFLINE_PRESET_MAPS[presetKey] : null;
  }

  function detectNearbyOfflinePreset(latLon) {
    if (!latLon || !Number.isFinite(latLon.lat) || !Number.isFinite(latLon.lon)) return '';
    let bestKey = '';
    let bestDist = Infinity;
    for (const key of Object.keys(OFFLINE_PRESET_MAPS)) {
      const map = OFFLINE_PRESET_MAPS[key];
      if (!map || !map.origin || !Array.isArray(map.paths)) continue;
      const d = Geo.gpsToMeters(latLon.lat, latLon.lon, map.origin);
      const dist = Math.hypot(d.x, d.y);
      if (dist <= (map.radiusM || 3000) && dist < bestDist) {
        bestDist = dist;
        bestKey = key;
      }
    }
    return bestKey;
  }

  function translateOsmLocalData(parsed, dx, dy) {
    if (!parsed || (!dx && !dy)) return parsed;
    const shiftLine = (line) => Array.isArray(line)
      ? line.map((pt) => ({ x: Math.round((pt.x + dx) * 100) / 100, y: Math.round((pt.y + dy) * 100) / 100 }))
      : [];
    const shiftList = (list) => Array.isArray(list) ? list.map(shiftLine) : [];
    return Object.assign({}, parsed, {
      parks: shiftList(parsed.parks),
      paths: shiftList(parsed.paths),
      hazards: shiftList(parsed.hazards),
      streetLines: shiftList(parsed.streetLines),
      majorStreetLines: shiftList(parsed.majorStreetLines),
      barrierLines: shiftList(parsed.barrierLines),
      stairPaths: shiftList(parsed.stairPaths)
    });
  }

  let osmFetchSeq = 0;
  function invalidatePendingOsmFetches() {
    osmFetchSeq += 1;
  }

  function applyOfflinePresetPaths(presetKey, frameOrigin, opts = {}) {
    const map = getOfflinePresetMap(presetKey);
    if (!map || !map.origin || !Array.isArray(map.paths)) return null;
    invalidatePendingOsmFetches();
    const refOrigin = (frameOrigin && Number.isFinite(frameOrigin.lat) && Number.isFinite(frameOrigin.lon))
      ? frameOrigin
      : map.origin;
    const shift = Geo.gpsToMeters(map.origin.lat, map.origin.lon, refOrigin);
    // If live GPS is far outside the 3 km area (> radius + 300 m), keep preset anchored on its own center for preview/testing
    const distFromAreaCenter = Math.hypot(shift.x, shift.y);
    const useOwnFrame = Boolean(opts.fallbackToPresetOrigin && distFromAreaCenter > (map.radiusM || 3000) + 300);
    const effOrigin = useOwnFrame ? map.origin : refOrigin;
    const sx = useOwnFrame ? 0 : shift.x;
    const sy = useOwnFrame ? 0 : shift.y;

    const cx = useOwnFrame ? 0 : (Number(state.player.x) || 0);
    const cy = useOwnFrame ? 0 : (Number(state.player.y) || 0);
    const spawnMax = getOutdoorSpawnRange().maxM;
    const windowR = Math.max(state.playRadiusM || 35, spawnMax * 2.2, 220) + 60;
    const minX = cx - windowR, maxX = cx + windowR;
    const minY = cy - windowR, maxY = cy + windowR;

    let bboxes = map._pathBboxes;
    if (!bboxes || bboxes.length !== map.paths.length * 4) {
      bboxes = new Float32Array(map.paths.length * 4);
      for (let i = 0; i < map.paths.length; i++) {
        const flat = map.paths[i];
        const base = i * 4;
        if (!Array.isArray(flat) || flat.length < 4) {
          bboxes[base] = 1;
          bboxes[base + 1] = -1;
          bboxes[base + 2] = 1;
          bboxes[base + 3] = -1;
          continue;
        }
        let pMinX = Infinity, pMaxX = -Infinity, pMinY = Infinity, pMaxY = -Infinity;
        for (let j = 0; j < flat.length; j += 2) {
          const fx = flat[j];
          const fy = flat[j + 1];
          if (fx < pMinX) pMinX = fx;
          if (fx > pMaxX) pMaxX = fx;
          if (fy < pMinY) pMinY = fy;
          if (fy > pMaxY) pMaxY = fy;
        }
        bboxes[base] = pMinX;
        bboxes[base + 1] = pMaxX;
        bboxes[base + 2] = pMinY;
        bboxes[base + 3] = pMaxY;
      }
      map._pathBboxes = bboxes;
    }

    const qMinX = minX - sx, qMaxX = maxX - sx;
    const qMinY = minY - sy, qMaxY = maxY - sy;
    const localPaths = [];
    for (let i = 0; i < map.paths.length; i++) {
      const base = i * 4;
      const pMinX = bboxes[base];
      const pMaxX = bboxes[base + 1];
      if (pMaxX < pMinX) continue;
      if (pMaxX < qMinX || pMinX > qMaxX || bboxes[base + 3] < qMinY || bboxes[base + 2] > qMaxY) continue;
      const flat = map.paths[i];
      const line = new Array(flat.length >> 1);
      for (let j = 0, k = 0; j < flat.length; j += 2, k++) {
        line[k] = { x: flat[j] + sx, y: flat[j + 1] + sy };
      }
      localPaths.push(line);
    }

    const totalRecorded = map.pathCount || map.paths.length;
    const placeName = map.name || (presetKey === 'oskjuhlid' ? 'Öskjuhlíð' : 'Rauðavatn');
    state.osm.parks = [];
    state.osm.paths = localPaths;
    state.osm.sampledPaths = Geo.sampleOsmPaths({ active: true, paths: localPaths }, 4.0);
    state.osm.hazards = [];
    state.osm.streetLines = [];
    state.osm.majorStreetLines = [];
    state.osm.barrierLines = [];
    state.osm.stairPaths = [];
    state.osm.counts = { parks: 0, paths: localPaths.length, hazards: 0, stairs: 0 };
    state.osm.origin = effOrigin;
    state.osm.fetchedCenter = { x: cx, y: cy };
    state.osm.fetchedRadiusM = windowR;
    state.osm.active = localPaths.length > 0;
    state.osm.isOfflinePack = localPaths.length > 0;
    if (localPaths.length === 0 && !state.osm.preset) {
      state.osm.autoOfflinePack = '';
    }
    state.osm.statusKey = localPaths.length > 0 ? 'osmStatusOfflinePaths' : 'osmStatusNone';
    state.osm.statusArgs = localPaths.length > 0 ? [placeName, localPaths.length, totalRecorded] : [];
    if (!isBrowsingMenus() || opts.manual) updateOsmStatusUI();
    syncOutdoorModeUI();
    const statusLine = osmStatusText ? osmStatusText.textContent : `Offline paths (${localPaths.length})`;
    if (!opts.quiet) addLog(statusLine);
    if (opts.manual && statusLine) speakSystem(statusLine, true, null, true);
    maybeRespawnAfterOsmLoad(opts);
    if (!isBrowsingMenus()) renderUI();
    return { paths: localPaths, counts: state.osm.counts };
  }

  function clearOsmMapData(opts = {}) {
    invalidatePendingOsmFetches();
    state.osm.active = false;
    state.osm.isOfflinePack = false;
    state.osm.autoOfflinePack = '';
    state.osm.parks = [];
    state.osm.paths = [];
    state.osm.hazards = [];
    state.osm.streetLines = [];
    state.osm.majorStreetLines = [];
    state.osm.barrierLines = [];
    state.osm.stairPaths = [];
    state.osm.sampledPaths = [];
    state.osm.counts = { parks: 0, paths: 0, hazards: 0, stairs: 0 };
    if (opts.statusKey) {
      state.osm.statusKey = opts.statusKey;
      state.osm.statusArgs = opts.statusArgs || [];
    }
    if (typeof syncOutdoorModeUI === 'function') syncOutdoorModeUI();
  }

  function maybeRespawnAfterOsmLoad(opts = {}) {
    if (opts.quiet || state.tutorialStep !== 0 || state.targets.length === 0 || state.mode === 'indoor') return false;
    const playerMovedM = Math.hypot((state.player.x || 0) - (state.parkCenter.x || 0), (state.player.y || 0) - (state.parkCenter.y || 0));
    const usingRecordedArea = (state.outdoorAreaMode === 'linear' && hasActiveLinearRoute()) || (state.outdoorAreaMode === 'custom' && hasActiveCustomZone());
    const hasUnsafeTarget = state.targets.some((tg) => !tg.found && !isPointSafe(tg.x, tg.y, false));
    const noCatchesYet = state.catchesTotal === 0 && !state.targets.some((tg) => tg.found);
    if (opts.forceRespawn || hasUnsafeTarget || ((state.running || noCatchesYet) && playerMovedM <= 2.5 && !usingRecordedArea)) {
      spawnParkTargets(false, { keepParkCenter: usingRecordedArea });
      return true;
    }
    return false;
  }

  function applyOsmDataToState(parsed, origin) {
    state.osm.parks = parsed.parks || [];
    state.osm.paths = parsed.paths || [];
    state.osm.hazards = parsed.hazards || [];
    state.osm.streetLines = parsed.streetLines || [];
    state.osm.majorStreetLines = parsed.majorStreetLines || [];
    state.osm.barrierLines = parsed.barrierLines || [];
    state.osm.stairPaths = parsed.stairPaths || [];
    state.osm.sampledPaths = Geo.sampleOsmPaths({ active: true, paths: state.osm.paths }, 4.0);
    state.osm.counts = parsed.counts || { parks: 0, paths: 0, hazards: 0, stairs: 0 };
    state.osm.origin = origin || null;
    state.osm.isOfflinePack = false;
    state.osm.autoOfflinePack = '';
    if (state.osm.autoFlippedPathsOnly) {
      state.osm.mode = 'parks_paths';
      state.osm.autoFlippedPathsOnly = false;
      if (osmModeSelect) setValIfChanged(osmModeSelect, 'parks_paths');
    }
    const total = state.osm.counts.parks + state.osm.counts.paths + state.osm.counts.hazards +
      state.osm.streetLines.length + state.osm.barrierLines.length;
    state.osm.active = total > 0 && state.osm.mode !== 'off';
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
    if (typeof syncOutdoorModeUI === 'function') syncOutdoorModeUI();
  }

  function isPointSafe(x, y, forSpawn = true, requireParkOrPath = true) {
    const useOsm = state.mode !== 'indoor' && state.osm && state.osm.active && state.osm.mode !== 'off';
    const refPt = state.mode === 'gps' ? state.player : (state.parkCenter || state.player);
    return evaluateOsmPointSafety(x, y, {
      osm: state.osm,
      preSampledOsmPaths: Array.isArray(state.osm.sampledPaths) && state.osm.sampledPaths.length > 0 ? state.osm.sampledPaths : null,
      useOsm,
      forSpawn,
      refPt,
      safeSpots: state.mode === 'gps' ? [] : state.safeSpots,
      requireParkOrPath
    });
  }

  function updateGpsStatusUI() {
    if (!gpsStatusText) return;
    const L = t();
    let zone;
    const osmReady = Boolean(state.osm && state.osm.active && state.osm.mode !== 'off');
    if (state.outdoorAreaMode === 'linear') {
      zone = hasActiveLinearRoute()
        ? L.gpsZoneLinearSaved(state.linearRoute.activeRoute.name, state.linearRoute.activeRoute.lengthM)
        : L.gpsZoneLinear(osmReady ? ((state.osm.counts && state.osm.counts.paths) || 0) : 0);
    } else if (state.outdoorAreaMode === 'custom' && hasActiveCustomZone()) {
      const z = state.customZone.activeZone;
      const m = state.customZone.metrics || z;
      zone = L.gpsZoneCustom(z.name, m.widthM, m.heightM);
    } else if (state.outdoorAreaMode === 'area' && osmReady) {
      zone = L.gpsZoneArea((state.osm.counts && state.osm.counts.parks) || 0, (state.osm.counts && state.osm.counts.paths) || 0);
    } else {
      zone = L.gpsZoneRadius(state.playRadiusM);
    }
    const nextText = (state.permissions && state.permissions.geolocation === 'denied' && state.mode === 'sim')
      ? (L.gpsStatusDenied || L.msgGpsDenied)
      : ((state.permissions && state.permissions.geolocation === 'unsupported' && state.mode === 'sim')
        ? L.msgGpsUnsupported
        : ((isGpsReady() && typeof state.gpsAccuracy === 'number' && Number.isFinite(state.gpsAccuracy))
          ? L.gpsStatusLocked(Math.round(state.gpsAccuracy), zone)
          : `${L.gpsStatusWaiting} • ${zone}`));
    setTextIfChanged(gpsStatusText, nextText);
  }

  function isOutdoorCircularRadiusActive() {
    const osmEnabled = Boolean(state.osm && state.osm.active && state.osm.mode !== 'off');
    return state.outdoorAreaMode === 'radius' && !(osmEnabled && state.osm.isOfflinePack);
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
    if (spawnPresetSelect) {
      let presetVal = 'custom';
      if (state.outdoorSpawnMinM === 10 && state.outdoorSpawnMaxM === 20) presetVal = 'short';
      else if (state.outdoorSpawnMinM === 15 && state.outdoorSpawnMaxM === 30) presetVal = 'normal';
      else if (state.outdoorSpawnMinM === 25 && state.outdoorSpawnMaxM === 50) presetVal = 'long';
      setValIfChanged(spawnPresetSelect, presetVal);
    }
    if (chkSpawnExact) chkSpawnExact.checked = (state.outdoorSpawnMaxM === 0);
    if (spawnMinVal) setTextIfChanged(spawnMinVal, `${state.outdoorSpawnMinM} m`);
    if (spawnMaxVal) setTextIfChanged(spawnMaxVal, state.outdoorSpawnMaxM > 0 ? `${state.outdoorSpawnMaxM} m` : (L.spawnExactShort || 'Exact'));
    if (btnSpawnMinDec) {
      setAttrIfChanged(btnSpawnMinDec, 'aria-label', L.spawnMinDecAria);
      btnSpawnMinDec.disabled = false;
      setAttrIfChanged(btnSpawnMinDec, 'aria-disabled', state.outdoorSpawnMinM <= 5 ? 'true' : 'false');
    }
    if (btnSpawnMinInc) {
      setAttrIfChanged(btnSpawnMinInc, 'aria-label', L.spawnMinIncAria);
      btnSpawnMinInc.disabled = false;
      setAttrIfChanged(btnSpawnMinInc, 'aria-disabled', state.outdoorSpawnMinM >= 120 ? 'true' : 'false');
    }
    if (btnSpawnMaxDec) {
      const decToExact = state.outdoorSpawnMaxM > 0 && state.outdoorSpawnMaxM <= state.outdoorSpawnMinM;
      setAttrIfChanged(btnSpawnMaxDec, 'aria-label', decToExact && L.spawnMaxDecExactAria ? L.spawnMaxDecExactAria : L.spawnMaxDecAria);
      btnSpawnMaxDec.disabled = false;
      setAttrIfChanged(btnSpawnMaxDec, 'aria-disabled', state.outdoorSpawnMaxM <= 0 ? 'true' : 'false');
    }
    if (btnSpawnMaxInc) {
      const nextFromExact = Math.min(200, state.outdoorSpawnMinM + 5);
      const incAria = state.outdoorSpawnMaxM === 0 && typeof L.spawnMaxIncFromExactAria === 'function'
        ? L.spawnMaxIncFromExactAria(nextFromExact)
        : L.spawnMaxIncAria;
      setAttrIfChanged(btnSpawnMaxInc, 'aria-label', incAria);
      btnSpawnMaxInc.disabled = false;
      setAttrIfChanged(btnSpawnMaxInc, 'aria-disabled', state.outdoorSpawnMaxM >= 200 ? 'true' : 'false');
    }
    if (typeof syncSliderAria === 'function') syncSliderAria();
    const infoEl = $('lblSpawnDistInfo');
    if (infoEl) {
      const { minM, maxM, exact } = getOutdoorSpawnRange();
      let summaryTxt = exact ? L.spawnDistSummaryExact(minM) : L.spawnDistSummaryRange(minM, maxM);
      const isRadiusBounded = isOutdoorCircularRadiusActive();
      if (isRadiusBounded && typeof L.spawnDistRadiusClampNote === 'function') {
        const effCap = Math.round(Math.max(captureRadius() + 2, (state.playRadiusM || 35) * 0.96));
        if (maxM > effCap) {
          summaryTxt = `${summaryTxt} ${L.spawnDistRadiusClampNote(effCap, state.playRadiusM || 35)}`;
        }
      }
      setTextIfChanged(infoEl, summaryTxt);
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
    const myFetchSeq = ++osmFetchSeq;
    const myMode = state.mode;
    const myPreset = state.osm.preset;
    if (state.osm.preset && getOfflinePresetMap(state.osm.preset)) {
      const frame = (state.mode === 'gps' && state.gpsOrigin) ? state.gpsOrigin : (forceOrigin || OSM_PRESETS[state.osm.preset]);
      return applyOfflinePresetPaths(state.osm.preset, frame, Object.assign({ fallbackToPresetOrigin: true }, opts));
    }
    const validatedPresetId = (state.osm.preset && Object.prototype.hasOwnProperty.call(OSM_PRESETS, state.osm.preset) && !getOfflinePresetMap(state.osm.preset))
      ? state.osm.preset
      : null;
    const allowedNetworkOrigin = validatedPresetId
      ? { lat: OSM_PRESETS[validatedPresetId].lat, lon: OSM_PRESETS[validatedPresetId].lon }
      : null;
    // Strictly separate local projection frame (may use live GPS) from outbound network query coordinates (public preset allowlist ONLY).
    const frameOrigin = ((opts.useGpsFrame || (!forceOrigin && state.mode === 'gps')) && state.gpsOrigin)
      ? state.gpsOrigin
      : (forceOrigin || allowedNetworkOrigin || state.gpsOrigin || OSM_PRESETS.klambratun);
    const cacheAnchor = allowedNetworkOrigin || frameOrigin;
    const cacheKey = validatedPresetId ? `preset:${validatedPresetId}` : `${cacheAnchor.lat.toFixed(3)},${cacheAnchor.lon.toFixed(3)}`;
    const spawnMax = getOutdoorSpawnRange().maxM;
    const baseQ = state.outdoorAreaMode === 'radius' ? state.playRadiusM : Math.max(state.playRadiusM, spawnMax * 2.2, 120);
    const queryRadius = Math.max(85, Math.min(280, Math.round(baseQ + 40)));

    if (!opts.quiet) {
      state.osm.statusKey = 'osmLoading';
      state.osm.statusArgs = [];
      if (!isBrowsingMenus() || opts.manual) updateOsmStatusUI();
    }
    state.osm.lastAutoFetchAt = nowPerf();

    try {
      let data;
      if (DEV_SIM_ENABLED && devSim.networkMode !== 'online') {
        throw new Error(`Simulated network ${devSim.networkMode}`);
      }
      if (DEV_SIM_ENABLED && devSim.mockOsmPayload) {
        data = devSim.mockOsmPayload;
      } else if (!validatedPresetId || !allowedNetworkOrigin) {
        throw new Error('Live GPS network map queries disabled for privacy');
      } else {
        data = await GpsNav.fetchOsmMapData(allowedNetworkOrigin, queryRadius, {
          presetId: validatedPresetId,
          allowedPresets: OSM_PRESETS,
          requirePresetAllowlist: true
        });
      }
      if (myFetchSeq !== osmFetchSeq || state.mode !== myMode || state.osm.mode === 'off' || state.osm.preset !== myPreset) return null;
      const parsed = parseOverpassToLocalMap(data, frameOrigin);
      const parsedTotal = parsed && parsed.counts
        ? (parsed.counts.parks + parsed.counts.paths + parsed.counts.hazards + (parsed.streetLines ? parsed.streetLines.length : 0) + (parsed.barrierLines ? parsed.barrierLines.length : 0))
        : 0;
      if (opts.preserveExistingOnError && state.osm.active && parsedTotal === 0) {
        return null;
      }
      GpsNav.writeOsmCache(safeStore, cacheKey, Object.assign({}, parsed, { origin: { lat: frameOrigin.lat, lon: frameOrigin.lon } }), { storageKey: OSM_CACHE_KEY, maxEntries: 4, nowMs: nowEpoch() });
      applyOsmDataToState(parsed, frameOrigin);
      state.osm.fetchedCenter = { x: state.player.x, y: state.player.y };
      state.osm.fetchedRadiusM = queryRadius;
      if (!isBrowsingMenus() || opts.manual) updateOsmStatusUI();
      const readyLine = osmStatusText ? osmStatusText.textContent : 'OSM ready';
      if (!opts.quiet) addLog(readyLine);
      if (opts.manual && readyLine) speakSystem(readyLine, true, null, true);
      if (!state.activeRiddle && !state.activeMovement) maybeRespawnAfterOsmLoad(opts);
      if (!isBrowsingMenus()) renderUI();
      return parsed;
    } catch (err) {
      if (myFetchSeq !== osmFetchSeq || state.mode !== myMode || state.osm.mode === 'off' || state.osm.preset !== myPreset) return null;
      const cached = GpsNav.readOsmCache(safeStore, cacheKey, OSM_CACHE_KEY);
      if (cached && cached.origin && Number.isFinite(cached.origin.lat) && Number.isFinite(cached.origin.lon)) {
        let shifted = cached;
        if (frameOrigin) {
          const delta = Geo.gpsToMeters(cached.origin.lat, cached.origin.lon, frameOrigin);
          if (Math.hypot(delta.x, delta.y) > 0.5) {
            shifted = translateOsmLocalData(cached, delta.x, delta.y);
          }
        }
        applyOsmDataToState(shifted, frameOrigin);
        state.osm.fetchedCenter = { x: state.player.x, y: state.player.y };
        state.osm.fetchedRadiusM = queryRadius;
        if (!isBrowsingMenus() || opts.manual) updateOsmStatusUI();
        if (opts.manual && osmStatusText && osmStatusText.textContent) speakSystem(osmStatusText.textContent, true, null, true);
        if (!state.activeRiddle && !state.activeMovement) maybeRespawnAfterOsmLoad(opts);
        if (!isBrowsingMenus()) renderUI();
        return shifted;
      }
      // Offline zero-setup safety net: if physically inside a bundled 3 km offline trail area (e.g. Rauðavatn or Öskjuhlíð), activate it automatically!
      const nearbyPack = !state.osm.preset ? detectNearbyOfflinePreset(frameOrigin) : '';
      if (nearbyPack && state.mode === 'gps') {
        state.osm.autoOfflinePack = nearbyPack;
        if (state.osm.mode !== 'paths_only') {
          state.osm.mode = 'paths_only';
          state.osm.autoFlippedPathsOnly = true;
          if (osmModeSelect) osmModeSelect.value = 'paths_only';
        }
        const offMap = getOfflinePresetMap(nearbyPack);
        const placeName = (offMap && offMap.name) || (nearbyPack === 'oskjuhlid' ? 'Öskjuhlíð' : 'Rauðavatn');
        const autoNotice = t().msgOsmAutoOffline ? t().msgOsmAutoOffline(placeName) : '';
        if (!opts.quiet && autoNotice) {
          addLog(autoNotice);
          if (!isBrowsingMenus()) speakSystem(autoNotice, false);
        }
        return applyOfflinePresetPaths(nearbyPack, frameOrigin, Object.assign({ fallbackToPresetOrigin: false }, opts));
      }
      const existingCoversFrame = Boolean(
        opts.preserveExistingOnError &&
        state.osm.active &&
        state.osm.origin &&
        frameOrigin &&
        Number.isFinite(state.osm.origin.lat) &&
        Number.isFinite(state.osm.origin.lon) &&
        Math.hypot(
          Geo.gpsToMeters(state.osm.origin.lat, state.osm.origin.lon, frameOrigin).x,
          Geo.gpsToMeters(state.osm.origin.lat, state.osm.origin.lon, frameOrigin).y
        ) <= Math.max(120, (state.osm.fetchedRadiusM || 150) * 0.75)
      );
      if (existingCoversFrame) {
        if (!isBrowsingMenus() || opts.manual) updateOsmStatusUI();
        return null;
      }
      if (!opts.quiet) {
        clearOsmMapData({ statusKey: 'osmStatusOffline' });
        if (!isBrowsingMenus() || opts.manual) updateOsmStatusUI();
        if (opts.manual && osmStatusText && osmStatusText.textContent) speakSystem(osmStatusText.textContent, true, null, true);
        if (!isBrowsingMenus()) renderUI();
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
        const hadFocus = document.activeElement === btnDel;
        const removed = state.safeSpots.splice(idx, 1)[0];
        renderSafeSpots();
        savePrefs();
        const wasRunning = state.running;
        if (state.mode === 'indoor') reconcileIndoorTargetsAfterConfigChange({ announce: true });
        const enteredRecovery = wasRunning && !state.running;
        renderUI();
        if (hadFocus) {
          const remaining = safeSpotList ? safeSpotList.querySelectorAll('button') : [];
          if (remaining.length > 0) focusSafely(remaining[Math.min(idx, remaining.length - 1)]);
          else if (btnAddSafeSpot) focusSafely(btnAddSafeSpot);
        }
        if (removed) {
          const rmMsg = `${L.safeSpotRemoveBtn}: ${removed.name}`;
          addLog(rmMsg);
          if (!enteredRecovery) speakSystem(rmMsg, true);
        }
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
    const wasRunning = state.running;
    if (state.mode === 'indoor') reconcileIndoorTargetsAfterConfigChange({ announce: true });
    const enteredRecovery = wasRunning && !state.running;
    renderUI();
    const addedMsg = L.msgSafeSpotAdded(name, r);
    addLog(addedMsg);
    if (!enteredRecovery) speakSystem(addedMsg, true);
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
      isPointHazardSafe: (x, y, forSpawn = true) => isPointSafe(x, y, forSpawn, false),
      isIndoor: state.mode === 'indoor',
      outdoorAreaMode: state.outdoorAreaMode || 'radius',
      captureRadiusM: captureRadius(),
      activeRadiusM: activePlayRadiusM(),
      playRadiusM: state.playRadiusM,
      spawnRange: getOutdoorSpawnRange(),
      homeCenter: state.parkCenter,
      playerPos: state.player,
      playerHeading: state.player.heading,
      safeSpots: state.mode === 'gps' ? [] : state.safeSpots,
      indoorRoom: isIndoorRoomActive() ? state.indoorRoom : null,
      osm: state.mode === 'indoor' ? null : state.osm,
      preSampledOsmPaths: state.mode === 'indoor' ? null : (Array.isArray(state.osm.sampledPaths) && state.osm.sampledPaths.length > 0 ? state.osm.sampledPaths : null),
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

  function isPointInsideIndoorPlacementBounds(x, y) {
    const center = state.parkCenter || { x: 0, y: 0 };
    if (isIndoorRoomActive()) {
      const bhw = Math.min(state.indoorRoom.halfW * 0.90, Math.max(0.25, state.indoorRoom.halfW * 0.90));
      const bhl = Math.min(state.indoorRoom.halfL * 0.90, Math.max(0.25, state.indoorRoom.halfL * 0.90));
      return Math.abs(x - center.x) <= bhw + 1e-6 && Math.abs(y - center.y) <= bhl + 1e-6;
    }
    const r = Number(state.indoorRadiusM);
    if (!Number.isFinite(r) || r < 2 || r > 20) return false;
    const maxSafeR = Math.max(0.25, r * 0.90);
    return Math.hypot(x - center.x, y - center.y) <= maxSafeR + 1e-6;
  }

  function enterIndoorNoValidPlacementRecovery(opts = {}) {
    state.running = false;
    state.pendingRespawns = [];
    state.deferredPortalRespawn = null;
    state.emptyHuntElapsedSec = 0;
    stopTickLoop();
    btnStart.classList.remove('warn');
    btnStart.classList.add('primary');
    btnAnnounce.disabled = true;
    setLabelWithIcon(btnStart, state.toneStyle === 'explorer' ? t().explorerStartBtn : t().start);
    if (opts.clearUnfound) {
      state.targets = state.targets.filter((tg) => {
        if (!tg.found) {
          if (tg.panner) tg.panner.disconnect();
          return false;
        }
        return true;
      });
    }
    syncSessionControlRow();
    const hasSafeSpots = Array.isArray(state.safeSpots) && state.safeSpots.length > 0;
    const msg = hasSafeSpots
      ? (t().msgNoSafeSpawnRecover || t().msgNoSafeSpawn)
      : (opts.fallbackMsg || t().msgInvalidIndoorCalibration);
    if (startPromptCard && (!opts.skipPrompt)) {
      openStartPrompt({
        initialIndoorView: 'configure',
        silent: true,
        initialAnnouncement: (opts.announce !== false && msg) ? msg : null
      });
    } else if (opts.announce !== false && msg) {
      speakSystem(msg, true);
    }
  }

  function reconcileIndoorTargetsAfterConfigChange(opts = {}) {
    if (state.mode !== 'indoor' || state.tutorialStep > 0) return;
    const activeTargets = state.targets.filter((tg) => !tg.found);
    if (activeTargets.length === 0) return;
    const capR = captureRadius();
    const px = Number.isFinite(state.player.x) ? state.player.x : 0;
    const py = Number.isFinite(state.player.y) ? state.player.y : 0;
    const isTargetValid = (tg) => {
      if (!isPointInsideIndoorPlacementBounds(tg.x, tg.y) || !isPointSafe(tg.x, tg.y, true)) return false;
      if (opts.checkCaptureRadius && Math.hypot(tg.x - px, tg.y - py) <= capR) return false;
      return true;
    };
    const invalidTargets = activeTargets.filter((tg) => !isTargetValid(tg));
    if (invalidTargets.length === 0) return;

    if (state.introHunt && state.introHunt.active) {
      const pos = computeIntroductoryIndoorPosition();
      if (!pos) {
        if (state.activeRiddle) closeRiddle();
        enterIndoorNoValidPlacementRecovery({ clearUnfound: true, announce: opts.announce !== false });
        return;
      }
      if (state.activeRiddle && state.activeRiddle.target === invalidTargets[0]) closeRiddle();
      invalidTargets[0].x = pos.x;
      invalidTargets[0].y = pos.y;
      return;
    }

    const validTargets = activeTargets.filter((tg) => isTargetValid(tg));
    const protocol = getSpreadProtocol(activePlayRadiusM(), Math.max(2, activeTargets.length));
    const ctx = buildWorldContext();
    const occupied = validTargets.map((tg) => ({ x: tg.x, y: tg.y }));
    const unplaceable = new Set();

    for (const tg of invalidTargets) {
      const nextPos = AudioWorld.pickScurryPosition(occupied, protocol, ctx);
      if (nextPos && isPointInsideIndoorPlacementBounds(nextPos.x, nextPos.y) && isPointSafe(nextPos.x, nextPos.y, true)) {
        if (opts.checkCaptureRadius && Math.hypot(nextPos.x - px, nextPos.y - py) <= capR) {
          // Only keep creature at current valid spot if no point exists beyond enlarged capture radius
          if (isPointInsideIndoorPlacementBounds(tg.x, tg.y) && isPointSafe(tg.x, tg.y, true)) continue;
        }
        if (state.activeRiddle && state.activeRiddle.target === tg) closeRiddle();
        tg.x = nextPos.x;
        tg.y = nextPos.y;
        tg._lastSafeX = nextPos.x;
        tg._lastSafeY = nextPos.y;
        occupied.push({ x: nextPos.x, y: nextPos.y });
      } else {
        unplaceable.add(tg);
      }
    }

    if (unplaceable.size > 0) {
      if (state.activeRiddle && unplaceable.has(state.activeRiddle.target)) closeRiddle();
      state.targets = state.targets.filter((tg) => {
        if (unplaceable.has(tg)) {
          if (tg.panner) tg.panner.disconnect();
          return false;
        }
        return true;
      });
    }

    if (state.targets.filter((tg) => !tg.found).length === 0) {
      enterIndoorNoValidPlacementRecovery({ clearUnfound: true, announce: opts.announce !== false });
    }
  }

  function computeIntroductoryIndoorPosition() {
    const center = state.parkCenter || { x: 0, y: 0 };
    const px = Number.isFinite(state.player.x) ? state.player.x : center.x;
    const py = Number.isFinite(state.player.y) ? state.player.y : center.y;
    const capR = captureRadius();
    const baseHeading = Number.isFinite(state.player.heading) ? state.player.heading : 0;
    const hasSafeSpots = state.mode === 'indoor' && Array.isArray(state.safeSpots) && state.safeSpots.length > 0;

    const pickValidSafeSpotFallback = () => {
      if (!hasSafeSpots) return null;
      const samples = [];
      for (const sp of state.safeSpots) {
        if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.y) || !Number.isFinite(sp.radius) || sp.radius <= 0) continue;
        samples.push({ x: sp.x, y: sp.y });
        for (const frac of [0.35, 0.7, 0.95]) {
          for (let deg = 0; deg < 360; deg += 30) {
            const rad = (deg * Math.PI) / 180;
            samples.push({
              x: sp.x + Math.sin(rad) * sp.radius * frac,
              y: sp.y + Math.cos(rad) * sp.radius * frac
            });
          }
        }
      }
      let bestSpotPt = null;
      let bestSpotDist = -1;
      for (const pt of samples) {
        if (!isPointInsideIndoorPlacementBounds(pt.x, pt.y)) continue;
        if (!isPointSafe(pt.x, pt.y, true)) continue;
        const dPlayer = Math.hypot(pt.x - px, pt.y - py);
        if (dPlayer > bestSpotDist) {
          bestSpotDist = dPlayer;
          bestSpotPt = pt;
        }
      }
      return bestSpotDist > capR ? bestSpotPt : null;
    };

    if (isIndoorRoomActive()) {
      const safeHalfW = Math.max(0, state.indoorRoom.halfW * 0.90);
      const safeHalfL = Math.max(0, state.indoorRoom.halfL * 0.90);
      if (safeHalfW <= 0 || safeHalfL <= 0) return null;

      const candidates = [];
      const bearings = [
        baseHeading + 35,
        baseHeading - 35,
        baseHeading + 120,
        baseHeading - 120,
        45, 135, 225, 315, 0, 90, 180, 270
      ];
      for (const b of bearings) {
        const rad = (normalizeDeg(b) * Math.PI) / 180;
        const dx = Math.sin(rad);
        const dy = Math.cos(rad);
        const tX = Math.abs(dx) > 1e-6 ? safeHalfW / Math.abs(dx) : Infinity;
        const tY = Math.abs(dy) > 1e-6 ? safeHalfL / Math.abs(dy) : Infinity;
        const tMax = Math.min(tX, tY);
        if (!Number.isFinite(tMax) || tMax <= 0) continue;
        const desiredD = Math.min(tMax, Math.max(capR + 0.35, tMax * 0.72));
        for (const d of [desiredD, tMax]) {
          const cx = center.x + Math.max(-safeHalfW, Math.min(safeHalfW, dx * d));
          const cy = center.y + Math.max(-safeHalfL, Math.min(safeHalfL, dy * d));
          candidates.push({ x: cx, y: cy });
        }
      }
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          candidates.push({ x: center.x + sx * safeHalfW, y: center.y + sy * safeHalfL });
        }
      }

      let best = null;
      let bestDistFromPlayer = -1;
      for (const pt of candidates) {
        if (!isPointSafe(pt.x, pt.y, true)) continue;
        const dPlayer = Math.hypot(pt.x - px, pt.y - py);
        if (dPlayer > capR + 0.01) {
          return pt;
        }
        if (dPlayer > bestDistFromPlayer) {
          bestDistFromPlayer = dPlayer;
          best = pt;
        }
      }
      if (bestDistFromPlayer > capR) return best;
      return pickValidSafeSpotFallback();
    }

    const r = Number(state.indoorRadiusM);
    if (!Number.isFinite(r) || r < 2 || r > 20) return null;
    const maxSafeR = r * 0.90;
    const desiredR = Math.min(maxSafeR, Math.max(capR + 0.35, r * 0.65));
    const bearings = [
      baseHeading + 35,
      baseHeading - 35,
      baseHeading + 145,
      baseHeading - 145,
      0, 90, 180, 270
    ];
    // If player is away from center (e.g., near a wall during Restart), also include opposite bearing from center
    const offX = px - center.x;
    const offY = py - center.y;
    if (Math.hypot(offX, offY) > 0.15) {
      const oppDeg = (Math.atan2(-offX, -offY) * 180) / Math.PI;
      bearings.unshift(oppDeg);
    }

    let best = null;
    let bestDistFromPlayer = -1;
    for (const b of bearings) {
      const rad = (normalizeDeg(b) * Math.PI) / 180;
      for (const d of [desiredR, maxSafeR]) {
        const clampedD = Math.min(maxSafeR, d);
        const pt = {
          x: center.x + Math.sin(rad) * clampedD,
          y: center.y + Math.cos(rad) * clampedD
        };
        if (!isPointSafe(pt.x, pt.y, true)) continue;
        const dPlayer = Math.hypot(pt.x - px, pt.y - py);
        if (dPlayer > capR + 0.01) {
          return pt;
        }
        if (dPlayer > bestDistFromPlayer) {
          bestDistFromPlayer = dPlayer;
          best = pt;
        }
      }
    }
    if (bestDistFromPlayer > capR) return best;
    return pickValidSafeSpotFallback();
  }

  function spawnParkTargets(announce = true, opts = {}) {
    clearTargets();
    if (!opts.keepBanner) {
      dismissLevelBanner();
    }
    if (state.mode === 'indoor') {
      if (!opts.keepParkCenter) {
        state.parkCenter = { x: 0, y: 0 };
      }
    } else if (!opts.keepParkCenter && !(state.outdoorAreaMode === 'custom' && hasActiveCustomZone())) {
      state.parkCenter = { x: state.player.x, y: state.player.y };
    }

    const rules = getActiveLevelRules();
    if (state.introHunt && state.introHunt.active && state.mode === 'indoor' && state.tutorialStep === 0) {
      const pipArch = getCreatureById('cricket');
      if (pipArch) {
        const pos = computeIntroductoryIndoorPosition();
        if (!pos) {
          enterIndoorNoValidPlacementRecovery({ clearUnfound: true });
          return false;
        }
        state.targets.push(createTarget(pipArch, pos.x, pos.y, rules, {
          uid: `intro-${pipArch.id}-${nowEpoch()}`,
          lastPlayedAt: nowPerf() - pipArch.intervalMs + 250,
          noTimeout: true
        }));
        if (!isBrowsingMenus()) renderUI();
        resetRoundStats();
        return true;
      }
    }
    const ROUND_SIZE = Math.min(rules.maxActive, CREATURES.length);
    const col = loadCollection();
    const undiscovered = CREATURES.filter((c) => !(col.counts[c.id] > 0)).sort(() => rand() - 0.5);
    const discovered = CREATURES.filter((c) => (col.counts[c.id] || 0) > 0).sort(() => rand() - 0.5);
    const roundCreatures = [...undiscovered, ...discovered].slice(0, ROUND_SIZE);

    const protocol = getSpreadProtocol(activePlayRadiusM(), roundCreatures.length);
    const positions = computeSpreadPositions(roundCreatures.length, state.parkCenter, protocol);

    roundCreatures.forEach((arch, idx) => {
      const pos = positions[idx];
      if (!pos) return;
      state.targets.push(createTarget(arch, pos.x, pos.y, rules, {
        uid: `${arch.id}-${nowEpoch()}-${idx}`,
        // Make the first creature call almost immediately on start so the player never wonders if audio is working
        lastPlayedAt: idx === 0 ? (nowPerf() - arch.intervalMs + 250) : undefined
      }));
    });

    if (!isBrowsingMenus()) renderUI();
    resetRoundStats();
    if (positions.length === 0) {
      if (state.mode === 'indoor') {
        enterIndoorNoValidPlacementRecovery({ clearUnfound: true, fallbackMsg: t().msgNoSafeSpawnRecover || t().msgNoSafeSpawn });
      } else {
        state.running = false;
        state.pendingRespawns = [];
        state.deferredPortalRespawn = null;
        state.emptyHuntElapsedSec = 0;
        stopTickLoop();
        btnStart.classList.remove('warn');
        btnStart.classList.add('primary');
        btnAnnounce.disabled = true;
        setLabelWithIcon(btnStart, state.toneStyle === 'explorer' ? t().explorerStartBtn : t().start);
        syncSessionControlRow();
        if (!isBrowsingMenus()) {
          speakSystem(t().msgNoSafeSpawnRecover || t().msgNoSafeSpawn, true);
        }
      }
      return false;
    } else if (announce && state.running && !isBrowsingMenus()) {
      speakSystem(t().msgStartDyn(state.targets.length, isRiddlesActive()), true, ['start_round']);
    }
    return true;
  }

  function scheduleRespawn(delaySec, reason, avoidArchId) {
    state.pendingRespawns.push({
      remainingSec: Math.max(0.5, delaySec || 2.0),
      reason,
      avoidArchId,
      retryCount: 0
    });
  }

  function spawnSingleCreature(avoidArchId, reason) {
    const rules = getActiveLevelRules();
    const activeTargets = state.targets.filter((tg) => !tg.found);
    if (activeTargets.length >= rules.maxActive) return true;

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
    if (!pos) {
      recordDiag('spawn', `no_safe_spot reason=${reason || 'respawn'}`);
      const nowSp = nowPerf();
      const lastAnn = Number.isFinite(state.lastNoSafeSpawnAnnouncedAt) ? state.lastNoSafeSpawnAnnouncedAt : -Infinity;
      if (activeTargets.length === 0 && state.running && !isBrowsingMenus() && (nowSp - lastAnn >= 12000)) {
        state.lastNoSafeSpawnAnnouncedAt = nowSp;
        speakSystem(t().msgNoSafeSpawnRecover || t().msgNoSafeSpawn, true);
      }
      return false;
    }

    // Only remove oldest caught target pill once a valid replacement position exists
    const foundIdx = state.targets.findIndex((tg) => tg.found);
    if (foundIdx >= 0) {
      if (state.targets[foundIdx].panner) state.targets[foundIdx].panner.disconnect();
      state.targets.splice(foundIdx, 1);
    }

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
    if (!isBrowsingMenus()) renderUI();
    return true;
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
    if (tg._activeSfxSource) {
      try { tg._activeSfxSource.stop(); } catch (_) {}
      tg._activeSfxSource = null;
    }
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
    dismissLevelBanner();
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
      if (step === 4) return noRiddle ? (L.tutStep4NoRiddle || L.tutStep4Outdoor) : (L.tutStep4 || L.tutStep4Outdoor);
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

  function getTutorialStepClipKey(step) {
    const noRiddle = !isRiddlesActive();
    if (step === 5) {
      const atHomeAlready = state.mode === 'indoor' && state.carriedCreatures.length > 0 &&
        state.carriedCreatures.every((c) => (c.caughtDistFromHome || 0) <= portalRadiusM() * 0.85);
      return atHomeAlready ? 'tut_s5_portal_home' : 'tut_s5_portal';
    }
    if (state.mode === 'gps') {
      if (step === 1) return 'tut_s1_outdoor';
      if (step === 2) return 'tut_s2_outdoor';
      if (step === 3) return 'tut_s3_outdoor';
      if (step === 4) return noRiddle ? 'tut_s4_noriddle' : 'tut_s4';
      return null;
    }
    const isIndoor = state.mode === 'indoor' && !state.indoorFallbackControls;
    if (step === 1) return isIndoor ? 'tut_s1_indoor' : 'tut_s1_phone';
    if (step === 2) return 'tut_s2';
    if (step === 3) return isIndoor ? 'tut_s3_indoor' : 'tut_s3_phone';
    if (step === 4) return noRiddle ? 'tut_s4_noriddle' : 'tut_s4';
    return null;
  }

  function getTutorialDoneClipKey() {
    if (state.mode === 'gps') return 'tut_done_outdoor';
    return state.mode === 'indoor' ? 'tut_done_indoor' : 'tut_done_phone';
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
    const focusedTitle = Boolean(opts && opts.focusTitle && tutorialTitle);
    if (focusedTitle) {
      // Focus before speaking so iOS VoiceOver reads heading + aria-describedby text without cancelling srLive
      focusSafely(tutorialTitle);
    }
    if (!(opts && opts.silent)) {
      if (focusedTitle && document.activeElement === tutorialTitle && chkSrMode && chkSrMode.checked) {
        devSim.lastSpokenText = String(msg);
      } else {
        const clipKey = getTutorialStepClipKey(step);
        speakSystem(msg, true, clipKey ? [clipKey] : null);
      }
    }
  }

  function repeatTutorialInstruction() {
    if (state.tutorialStep <= 0) return;
    const msg = getTutorialStepText(state.tutorialStep);
    const clipKey = getTutorialStepClipKey(state.tutorialStep);
    if (msg) speakSystem(msg, true, clipKey ? [clipKey] : null);
  }

  let tutorialStartedFromPausedSession = false;
  let tutorialPendingMeta = null;
  let tutorialPendingDue = false;

  function clearTutorialTimer() {
    if (state.tutorialTimerId) {
      clearSchedTimeout(state.tutorialTimerId);
      state.tutorialTimerId = null;
    }
  }

  function clearPendingTutorialAction() {
    clearTutorialTimer();
    state.tutorialPendingAction = null;
    tutorialPendingMeta = null;
    tutorialPendingDue = false;
  }

  function canFlushPendingTutorialAction() {
    return Boolean(
      state.tutorialStep > 0 &&
      state.tutorialPendingAction &&
      state.running &&
      !isBrowsingMenus() &&
      !isAudioRecoveryBlocking() &&
      !isAudioContextUnavailable() &&
      !isPositionConfirmationRequired() &&
      !(typeof document !== 'undefined' && document.hidden)
    );
  }

  function flushPendingTutorialActionIfReady() {
    if (!state.tutorialPendingAction) return false;
    if (!tutorialPendingDue && state.tutorialTimerId) return false;
    if (!canFlushPendingTutorialAction()) return false;
    const action = state.tutorialPendingAction;
    const meta = tutorialPendingMeta;
    clearPendingTutorialAction();
    if (action === 'finish') {
      if (state.tutorialStep > 0) {
        endTutorial(true, meta && meta.silentDone ? { silentDone: true } : {});
        if (meta && meta.firstDeliveredId) {
          playCharacterReaction(meta.firstDeliveredId, 'homecoming', { chainedAfterVoice: true });
        }
      }
      return true;
    }
    if (action === 'step3') {
      if (state.tutorialStep === 2) {
        setTutorialStep(3);
        return true;
      }
    }
    return false;
  }

  function schedulePendingTutorialAction(action, delayMs, meta = null) {
    clearTutorialTimer();
    state.tutorialPendingAction = action;
    tutorialPendingMeta = meta;
    tutorialPendingDue = false;
    const fire = () => {
      clearTutorialTimer();
      if (state.tutorialPendingAction !== action) return;
      if (state.tutorialStep <= 0 || (action === 'step3' && state.tutorialStep !== 2)) {
        clearPendingTutorialAction();
        return;
      }
      tutorialPendingDue = true;
      flushPendingTutorialActionIfReady();
    };
    state.tutorialTimerId = schedTimeout(fire, delayMs);
    return fire;
  }

  function startTutorial(opts = {}) {
    if (!(opts && opts.skipConfirm) && state.hasStartedOnce && state.tutorialStep === 0 && typeof window.confirm === 'function' && !window.confirm(HELP_CONTENT[state.lang].tutorialWarning)) return false;
    if (state.tutorialStep === 0) {
      tutorialStartedFromPausedSession = state.hasStartedOnce && !state.running;
    }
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
    clearPendingTutorialAction();
    closeRiddle();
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
          const motionDenied = perm && (perm.orientation === 'denied' || perm.motion === 'denied' || perm.orientation === 'unsupported' || perm.motion === 'unsupported');
          if (motionDenied && !state.indoorFallbackControls) {
            state.indoorFallbackControls = true;
            applyDisplayVisibility();
            if (state.tutorialStep > 0) {
              const updatedMsg = getTutorialStepText(state.tutorialStep);
              const updatedKey = getTutorialStepClipKey(state.tutorialStep);
              tutorialText.textContent = updatedMsg;
              speakSystem(updatedMsg, true, updatedKey ? [updatedKey] : null);
            }
            return;
          }
          // After an iPhone permission dialog closes, re-zero PDR & heading so dialog movement never skews Step 1,
          // and re-announce Step 1 cleanly now that AudioContext and VoiceOver focus are back on the page.
          if (needsIosPrompt && state.tutorialStep === 1 && state.running) {
            if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.reset();
      if (state.mode === 'indoor' && indoorDriftLeash) indoorDriftLeash.resetSession(nowPerf());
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
    const prevIndoorSnap = (state.mode === 'indoor' && indoorTracker) ? indoorTracker.getSnapshot() : null;
    const preservePendingIndoorConfirm = Boolean(prevIndoorSnap && prevIndoorSnap.confirmationRequired);
    if (!preservePendingIndoorConfirm) {
      if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.reset();
      if (indoorDriftLeash) indoorDriftLeash.resetSession(nowPerf());
    }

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
    startTickLoop();

    clearTargets();
    let initialHeading;
    if (preservePendingIndoorConfirm) {
      initialHeading = Number.isFinite(state.player.heading) ? state.player.heading : 0;
    } else {
      state.player.x = 0;
      state.player.y = 0;
      // Place tutorial cricket at 3 o'clock (90° right of initial heading), clamped strictly inside active room/radius
      initialHeading = (state.mode === 'gps' && Number.isFinite(state.player.heading)) ? state.player.heading : 0;
      state.player.heading = initialHeading;
      if (state.mode === 'gps') {
        state.gpsOrigin = null;
        state.gpsOriginAccuracy = Infinity;
        if (state.gpsFilterState) GpsNav.resetGpsFilterState(state.gpsFilterState);
      }
      state.indoorOriginDeg = state.lastRawCompassDeg !== null ? state.lastRawCompassDeg : null;
      state.parkCenter = { x: 0, y: 0 };
    }
    if (state.mode === 'indoor' && indoorTracker && !preservePendingIndoorConfirm) {
      indoorTracker.establishSession(captureCurrentIndoorReference(), nowPerf());
      syncPositionRecoveryUI();
    }
    state.lastTickAt = nowPerf();

    let tutDist = state.mode === 'indoor' ? 3.0 : (state.mode === 'gps' ? 10.0 : 5.5);
    const rightRad = (normalizeDeg(initialHeading + 90) * Math.PI) / 180;
    let tutX = state.player.x + Math.sin(rightRad) * tutDist;
    let tutY = state.player.y + Math.cos(rightRad) * tutDist;
    if (state.mode === 'indoor') {
      const calCheck = validateIndoorCalibration();
      if (!calCheck.valid) {
        enterIndoorNoValidPlacementRecovery({ clearUnfound: true, fallbackMsg: t().msgInvalidIndoorCalibration });
        return;
      }
      const safeHalfW = isIndoorRoomActive() ? Math.max(0, state.indoorRoom.halfW * 0.90) : null;
      const safeHalfL = isIndoorRoomActive() ? Math.max(0, state.indoorRoom.halfL * 0.90) : null;
      const maxR = Math.max(0, (state.indoorRadiusM || 4) * 0.90);
      if (isIndoorRoomActive()) {
        const dx = Math.sin(rightRad);
        const dy = Math.cos(rightRad);
        const tX = Math.abs(dx) > 1e-6 ? safeHalfW / Math.abs(dx) : Infinity;
        const tY = Math.abs(dy) > 1e-6 ? safeHalfL / Math.abs(dy) : Infinity;
        const tBound = Math.min(tX, tY);
        tutDist = Math.min(tutDist, Math.max(0, tBound));
      } else {
        tutDist = Math.min(tutDist, maxR);
      }
      tutX = Math.sin(rightRad) * tutDist;
      tutY = Math.cos(rightRad) * tutDist;
      const hasSafeSpots = Array.isArray(state.safeSpots) && state.safeSpots.length > 0;
      if (hasSafeSpots || !isPointInsideIndoorPlacementBounds(tutX, tutY) || !isPointSafe(tutX, tutY, true)) {
        const validPt = computeIntroductoryIndoorPosition();
        if (validPt) {
          tutX = validPt.x;
          tutY = validPt.y;
          tutDist = Math.hypot(tutX - state.player.x, tutY - state.player.y);
        } else if (hasSafeSpots) {
          // Pick best in-bounds safe spot preferring right (3 o'clock / 90 deg) when available
          let bestSpot = null;
          let bestScore = -Infinity;
          let bestD = -1;
          for (const sp of state.safeSpots) {
            if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.y) || !Number.isFinite(sp.radius) || sp.radius <= 0) continue;
            if (isPointInsideIndoorPlacementBounds(sp.x, sp.y) && isPointSafe(sp.x, sp.y, true)) {
              const d = Math.hypot(sp.x, sp.y);
              const absFromRight = Math.abs(((relativeAngleDeg(sp.x - state.player.x, sp.y - state.player.y, initialHeading) - 90 + 540) % 360) - 180);
              const score = d - absFromRight * 0.02;
              if (score > bestScore) { bestScore = score; bestD = d; bestSpot = { x: sp.x, y: sp.y }; }
            }
          }
          if (!bestSpot) {
            enterIndoorNoValidPlacementRecovery({ clearUnfound: true });
            return;
          }
          tutX = bestSpot.x;
          tutY = bestSpot.y;
          tutDist = bestD;
        }
      }
    }
    state.tutorialStartDist = tutDist;
    const arch = getCreatureById('cricket');
    state.targets.push(createTarget(arch, tutX, tutY, getActiveLevelRules(), {
      uid: `tutorial-cricket-${nowEpoch()}`,
      moveAngle: 0,
      lastPlayedAt: nowPerf() - 1600,
      announcedFar: true,
      announcedClose: true,
      announcedNear: false,
      noTimeout: true
    }));

    applyLanguage();
    if (preservePendingIndoorConfirm) {
      setTutorialStep(1, { focusTitle: false, silent: true });
      presentPositionConfirmationUI(prevIndoorSnap.reason || 'unobserved_motion');
    } else {
      setTutorialStep(1, { focusTitle: true });
    }
    tick();
  }

  function endTutorial(completed, opts = {}) {
    const hadFocus = isFocusInside(tutorialCard);
    clearPendingTutorialAction();
    state.tutorialStep = 0;
    tutorialCard.classList.add('hidden');
    state.carriedCreatures = [];
    state.portalAnnouncedNear = false;
    // Separate escort return distance/hints from the next creature hunt's O&M efficiency
    state.om.walkedSinceCatch = 0;
    state.hintsSinceLastCatch = 0;
    state.deferredPortalRespawn = null;
    if (portalBanner) portalBanner.classList.add('hidden');
    if (state.mode === 'indoor') {
      const hasValidIndoorPose = (
        Number.isFinite(state.player.x) &&
        Number.isFinite(state.player.y) &&
        Number.isFinite(state.player.heading)
      );
      if (!hasValidIndoorPose) {
        state.player.x = 0;
        state.player.y = 0;
        state.player.heading = 0;
        if (indoorTracker) indoorTracker.invalidateReference('invalid_pose');
        presentPositionConfirmationUI('invalid_pose');
      } else if (typeof indoorPdr !== 'undefined' && indoorPdr) {
        indoorPdr.clearPendingMotion();
        indoorPdr.headingDeg = state.player.heading;
      }
      rearmIndoorSensorWatchdog(nowPerf());
    } else {
      state.player.x = 0;
      state.player.y = 0;
      state.player.heading = 0;
      if (state.mode === 'gps') {
        state.gpsOrigin = null;
        state.gpsOriginAccuracy = Infinity;
        if (state.gpsFilterState) GpsNav.resetGpsFilterState(state.gpsFilterState);
      }
      if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.reset();
      if (state.mode === 'indoor' && indoorDriftLeash) indoorDriftLeash.resetSession(nowPerf());
    }
    if (!(opts && opts.skipSpawn)) {
      state.sessionConfigured = true;
      if (state.running) state.hasStartedOnce = true;
      if (completed) {
        const doneKey = getTutorialDoneClipKey();
        if (!(opts && opts.silentDone)) speakSystem(getTutorialDoneText(), true, doneKey ? [doneKey] : null, true);
        spawnParkTargets(false, { keepParkCenter: state.mode === 'indoor' });
      } else {
        spawnParkTargets(true, { keepParkCenter: state.mode === 'indoor' });
      }
    }
    if (tutorialStartedFromPausedSession && state.running) setGameRunning(false);
    tutorialStartedFromPausedSession = false;
    syncSessionControlRow();
    syncModalIsolation();
    if (hadFocus && !(opts && opts.skipSpawn)) restorePlayFocus();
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
      soundSfxId: getCreatureSfxId(soundArch),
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
      let utt = null;
      try {
        utt = new SpeechSynthesisUtterance(choicesSpoken);
        utt.lang = t().locale;
        utt.rate = 1.0;
        const doneChoice = () => {
          activeSynthUtterances.delete(utt);
          if (activeSynthUtterances.size === 0) voice.setSynthSpeakUntil(0);
          updateContinuousSpeechDucking();
        };
        trackSynthUtterance(utt);
        voice.setSynthSpeakUntil(nowPerf() + Math.min(9000, Math.max(4000, choicesSpoken.length * 80)));
        updateContinuousSpeechDucking();
        utt.onend = doneChoice;
        utt.onerror = doneChoice;
        window.speechSynthesis.speak(utt);
      } catch (_) {
        if (utt) activeSynthUtterances.delete(utt);
      }
    }
  }

  function playActiveRiddleAudio() {
    if (!state.activeRiddle) return;
    const { target, riddle } = state.activeRiddle;
    stopAllVoice();

    const mySeq = voice.getSeqId();
    if (riddle.isSoundMatch) {
      const playSampleAndChoices = () => {
        if (mySeq !== voice.getSeqId() || !state.activeRiddle || state.activeRiddle.riddle !== riddle) return;
        const buf = (riddle.soundSfxId && sfxBuffers && sfxBuffers[riddle.soundSfxId])
          ? sfxBuffers[riddle.soundSfxId]
          : getCreatureSfxBuffer(riddle.soundCreatureId);
        if (buf && audioCtx && sfxBus) {
          const src = audioCtx.createBufferSource();
          src.buffer = buf;
          const g = audioCtx.createGain();
          g.gain.value = getCreatureSfxNormGain(riddle.soundCreatureId, 1.0);
          src.connect(g).connect(sfxBus);
          src.start();
          const delayMs = Math.min(2400, Math.max(900, Math.round(buf.duration * 1000)));
          if (state.riddleAudioTimerId) clearSchedTimeout(state.riddleAudioTimerId);
          state.riddleAudioTimerId = schedTimeout(() => {
            state.riddleAudioTimerId = null;
            if (mySeq === voice.getSeqId() && state.activeRiddle && state.activeRiddle.riddle === riddle) {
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
        if (mySeq === voice.getSeqId() && state.activeRiddle && state.activeRiddle.riddle === riddle) {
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
    const hasDecodedSfx = Boolean(getCreatureSfxBuffer(target && target.arch));
    const useSoundMatch = hasDecodedSfx && state.tutorialStep === 0 && state.catchesTotal >= 2 && rand() < 0.30;
    if (useSoundMatch && (!EMBEDDED_AUDIO.tts || !EMBEDDED_AUDIO.tts[`${state.lang}|sys|sound_match`])) {
      loadExternalAudioBundle(state.lang);
    }
    const pool = getRiddlePool(target.arch);
    let riddle = useSoundMatch ? buildSoundMatchRiddle(target) : (pickNextRiddle(target) || pool[0]);
    if (riddle && riddle.isSoundMatch && !getCreatureSfxBuffer(riddle.soundCreatureId)) {
      riddle = pickNextRiddle(target) || pool[0];
    }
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
    syncModalIsolation();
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
    syncModalIsolation();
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
    if (state.introHunt && state.introHunt.active) return false;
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
    const calmOnly = state.ageProfile === 'under6' || !!(chkCalmMode && chkCalmMode.checked);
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
    setLabelWithIcon(movementTitle, `${mv.target.arch.names[state.lang]} — ${L.movementCardTitle} ${mv.target.arch.icon || ''}`.trim());
    if (movementQuestion) movementQuestion.textContent = promptText;
    if (movementProgress) movementProgress.textContent = L.movementProgressText(mv.progress, ch.targetCount, hintsLeft);
    if (btnRepeatMovement) setLabelWithIcon(btnRepeatMovement, L.repeatMovement);
    const encPauseLbl = state.running ? L.pause : L.resume;
    if (btnRiddlePause) setLabelWithIcon(btnRiddlePause, encPauseLbl);
    if (btnMovementPause) setLabelWithIcon(btnMovementPause, encPauseLbl);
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

  function scheduleMovementHintTimer(delayMs) {
    clearMovementHintTimer();
    const mv = state.activeMovement;
    if (!mv || !state.running || isBrowsingMenus()) return;
    const maxAuto = typeof mv.maxAutoReminders === 'number' ? mv.maxAutoReminders : 2;
    if ((mv.autoRemindersUsed || 0) >= maxAuto) return;
    const waitMs = typeof delayMs === 'number' && Number.isFinite(delayMs)
      ? delayMs
      : (state.ageProfile === 'under6' ? 14000 : 12000);
    state.movementHintTimerId = schedTimeout(() => {
      state.movementHintTimerId = null;
      if (!state.activeMovement || state.activeMovement !== mv || !state.running || isBrowsingMenus()) return;
      if ((mv.autoRemindersUsed || 0) >= maxAuto) return;
      // Automatic reminders never consume a player's wrong-attempt allowance!
      mv.autoRemindersUsed = (mv.autoRemindersUsed || 0) + 1;
      const hintId = getStallHintId(mv);
      renderMovementCard();
      playMovementHintClip(hintId);
    }, waitMs);
  }

  function playActiveMovementAudio(scheduleHint = true) {
    const mv = state.activeMovement;
    if (!mv) return;
    clearMovementHintTimer();
    // Generous safety fallback only if spoken audio never fires onEnded; primary timer starts after instructions finish.
    if (scheduleHint) scheduleMovementHintTimer(18000);
    const promptText = (mv.challenge.langs && mv.challenge.langs[state.lang]) || mv.challenge.langs.en;
    announceSR(promptText);
    playPiperClip('mv', mv.challenge.id, promptText, () => {
      if (scheduleHint && state.activeMovement === mv && state.running) {
        scheduleMovementHintTimer();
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
    let challenge = pickNextMovementChallenge(forcedId);
    // SAF-002: When indoors without a forced challenge ID, avoid forward-step or jump challenges if remaining clearance is tight.
    if (!forcedId && state.mode === 'indoor' && challenge && (challenge.action === 'steps' || challenge.action === 'jump')) {
      const remClearance = getRemainingIndoorClearanceM();
      const needed = challenge.action === 'steps'
        ? ((challenge.targetCount || 2) * (state.strideM || 0.52) + Math.max(0.45, (state.strideM || 0.52) * 1.1))
        : 2.0;
      if (remClearance < needed) {
        const turnPool = MOVEMENT_CHALLENGES.filter((c) => c.action === 'turn_left' || c.action === 'turn_right');
        if (turnPool.length) {
          challenge = turnPool[Math.floor(rand() * turnPool.length)];
        }
      }
    }
    const maxWrong = getMovementMaxHintsForProfile();
    state.activeMovement = {
      target,
      challenge,
      progress: 0,
      hintsUsed: 0,
      maxHints: maxWrong,
      wrongAttempts: 0,
      maxWrongAttempts: maxWrong,
      autoRemindersUsed: 0,
      maxAutoReminders: 2,
      turnAccumDeg: 0,
      lastHeadingDeg: state.player.heading,
      lastTurnAt: 0,
      lastWrongTurnAt: 0,
      straySteps: 0
    };
    state.movementOpenedAt = nowPerf();
    recordDiag('movement', `start ${challenge.action} target=${challenge.targetCount} mode=${state.mode}/${state.outdoorAreaMode}`);
    if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.clearPendingMotion();
    renderMovementCard();
    if (movementCard) movementCard.classList.remove('hidden');
    syncModalIsolation();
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
    syncModalIsolation();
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
    if (pos) {
      target.x = pos.x;
      target.y = pos.y;
    }
    target.announcedFar = false;
    target.announcedClose = false;
    target.announcedNear = false;
    target.lastAutoAnnounceAt = nowPerf();
    if (!target.noTimeout) {
      const newDist = Math.hypot(target.x - state.player.x, target.y - state.player.y);
      target.timeLimitSec = computeTargetTimeLimit(rules, newDist);
      target.graceSec = rules.graceSec || 0;
      target.elapsedSec = 0;
      target.warnedHalf = false;
      target.warnedUrgent = false;
    }
    updateSummaryBox();
    renderUI(undefined, true);
  }

  function skipMovementChallenge() {
    const mv = state.activeMovement;
    if (!mv) return;
    const target = mv.target;
    target._mvDone = true;
    const name = target.arch.names[state.lang];
    closeMovementChallenge();
    const msg = t().msgMovementSkipped(name);
    speakSystem(msg, true);
    renderUI(undefined, true);
  }

  function recordMovementAction(actionType, fromAccessibleBtn = false, opts = null) {
    const mv = state.activeMovement;
    if (!mv || !state.running) return false;
    const expected = mv.challenge.action;
    const preserveTurnAccum = Boolean(opts && opts.preserveTurnAccum);

    if (actionType === expected) {
      mv.progress++;
      if (!preserveTurnAccum) mv.turnAccumDeg = 0;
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
    const maxWrong = typeof mv.maxWrongAttempts === 'number' ? mv.maxWrongAttempts : mv.maxHints;
    const wrongCount = typeof mv.wrongAttempts === 'number' ? mv.wrongAttempts : mv.hintsUsed;
    if (wrongCount < maxWrong) {
      mv.wrongAttempts = wrongCount + 1;
      mv.hintsUsed = mv.wrongAttempts;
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
    if (!mv || !state.running || isBrowsingMenus()) return;
    const wantLeft = mv.challenge.action === 'turn_left';
    const wantRight = mv.challenge.action === 'turn_right';
    // Ignore unrelated heading changes during stepping or jumping challenges
    if (!wantLeft && !wantRight) {
      mv.lastHeadingDeg = newHeadingDeg;
      return;
    }
    const now = nowPerf();
    const prev = typeof mv.lastHeadingDeg === 'number' ? mv.lastHeadingDeg : newHeadingDeg;
    const delta = ((newHeadingDeg - prev + 540) % 360) - 180;
    // Ignore tiny sub-1.5° compass jitter WITHOUT advancing lastHeadingDeg so smooth 60 Hz turns still accumulate!
    if (Math.abs(delta) < 1.5) return;
    mv.lastHeadingDeg = newHeadingDeg;
    if (Math.abs(delta) > 150) return;
    // Adult cane-wobble grace: ignore wrong-turn wobble during the first 2.5s settle window
    const isAdult = state.ageProfile === 'adult';
    const inAdultSettleGrace = isAdult && (now - (state.movementOpenedAt || 0) < 2500);
    if (inAdultSettleGrace && ((wantLeft && delta > 0) || (wantRight && delta < 0))) return;
    mv.turnAccumDeg = (mv.turnAccumDeg || 0) + delta;

    // Require 72° for simple single-turn prompts and 82° per quarter-turn for multi-turn 180°/270°/360° exercises,
    // preserving legitimate rotational overshoot across continuous turns without artificial cooldown blocks.
    const baseTurnThresh = (mv.challenge.targetCount >= 2) ? 82 : 72;
    const leftThresh = (isAdult && wantRight) ? 78 : (wantLeft ? baseTurnThresh : 72);
    const rightThresh = (isAdult && wantLeft) ? 78 : (wantRight ? baseTurnThresh : 72);

    if (wantLeft) {
      while (state.activeMovement === mv && mv.turnAccumDeg <= -leftThresh) {
        mv.turnAccumDeg += leftThresh;
        mv.lastTurnAt = now;
        recordDiag('movement', `detect turn_left expected=${mv.challenge.action}`);
        recordMovementAction('turn_left', false, { preserveTurnAccum: true });
      }
      if (state.activeMovement === mv && mv.turnAccumDeg >= rightThresh && (now - (mv.lastWrongTurnAt || 0) >= 450)) {
        mv.turnAccumDeg -= rightThresh;
        mv.lastWrongTurnAt = now;
        recordDiag('movement', `detect turn_right expected=${mv.challenge.action}`);
        recordMovementAction('turn_right', false, { preserveTurnAccum: true });
      }
    } else if (wantRight) {
      while (state.activeMovement === mv && mv.turnAccumDeg >= rightThresh) {
        mv.turnAccumDeg -= rightThresh;
        mv.lastTurnAt = now;
        recordDiag('movement', `detect turn_right expected=${mv.challenge.action}`);
        recordMovementAction('turn_right', false, { preserveTurnAccum: true });
      }
      if (state.activeMovement === mv && mv.turnAccumDeg <= -leftThresh && (now - (mv.lastWrongTurnAt || 0) >= 450)) {
        mv.turnAccumDeg += leftThresh;
        mv.lastWrongTurnAt = now;
        recordDiag('movement', `detect turn_left expected=${mv.challenge.action}`);
        recordMovementAction('turn_left', false, { preserveTurnAccum: true });
      }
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
    const r = isIndoorRoomActive()
      ? Math.min(state.indoorRoom.halfW || 2.0, state.indoorRoom.halfL || 2.0)
      : (state.indoorRadiusM || 5.0);
    const base = Math.max(1.15, state.indoorCatchRadiusM || 1.0);
    return r <= 3.5 ? Math.min(base, Math.max(0.75, r * 0.34)) : base;
  }

  function isPortalDeliveryPending() {
    return isHomePortalActive() && state.carriedCreatures.length >= getPortalCarryCapacity();
  }

  function syncHomePortalCheckbox() {
    if (chkHomePortal) chkHomePortal.checked = isHomePortalActive();
  }

  function advanceWalkGoalRescues(count) {
    if (state.mode !== 'gps' || !(state.walkGoalCount > 0) || !(count > 0)) return 0;
    state.walkGoalProgress += count;
    if (state.walkGoalProgress >= state.walkGoalCount) {
      const completedGoal = state.walkGoalCount;
      state.walkGoalProgress = state.walkGoalProgress % state.walkGoalCount;
      return completedGoal;
    }
    return 0;
  }

  function completePendingEscortsWithoutReturn(opts = {}) {
    if (!state.carriedCreatures || !state.carriedCreatures.length) {
      releasePortalQueue(Boolean(opts.respawnIfNeeded));
      return 0;
    }
    const carried = state.carriedCreatures.slice();
    const count = carried.length;
    state.carriedCreatures = [];
    state.portalAnnouncedNear = false;
    state.portalDeliveredTotal += count;
    recordPortalDelivery(count);
    storage.recordStoryHomecoming(carried.map((c) => c.id), { fromTutorial: state.tutorialStep > 0, ageProfile: state.ageProfile });
    const goalDone = advanceWalkGoalRescues(count);
    if (portalBanner) portalBanner.classList.add('hidden');
    if (state.introHunt && state.introHunt.active) {
      const firstArch = CREATURES.find((c) => c.id === carried[0].id);
      const firstName = firstArch ? firstArch.names[state.lang] : '';
      state.introHunt.active = false;
      state.introHunt.completed = true;
      state.introHuntCompleted = true;
      if (state.ageProfile === 'under6') {
        state.starTokens = (state.starTokens || 0) + 1;
      } else {
        state.score += count * 50;
      }
      saveScoreRecord(state.score, state.level);
      savePrefs();
      releasePortalQueue(false);
      renderCollection();
      updateSummaryBox();
      showIntroNextActionCard(firstName || (firstArch && firstArch.id) || '');
      renderUI(undefined, true);
      return count;
    }
    releasePortalQueue(opts.respawnIfNeeded !== false);
    if (opts.announce !== false && !isBrowsingMenus()) {
      const L = t();
      const baseMsg = typeof L.msgPortalEscortCompletedOff === 'function' ? L.msgPortalEscortCompletedOff(count) : '';
      const goalMsg = goalDone && typeof L.msgWalkGoalDone === 'function' ? ` ${L.msgWalkGoalDone(goalDone)}` : '';
      if (baseMsg) speakSystem(`${baseMsg}${goalMsg}`, true);
    }
    renderCollection();
    updateSummaryBox();
    renderUI(undefined, true);
    return count;
  }

  function releasePortalQueue(respawnIfNeeded = true) {
    state.carriedCreatures = [];
    state.portalAnnouncedNear = false;
    // Separate escort return distance/hints from the next creature hunt's O&M efficiency
    state.om.walkedSinceCatch = 0;
    state.hintsSinceLastCatch = 0;
    const def = state.deferredPortalRespawn;
    state.deferredPortalRespawn = null;
    if (respawnIfNeeded && def && state.tutorialStep === 0) {
      const activeLeft = state.targets.filter((tg) => !tg.found).length;
      if (def.spawnFullWave) {
        spawnParkTargets(false, { keepBanner: state.levelBannerOpen, keepParkCenter: isHomePortalActive() });
      } else if (activeLeft + state.pendingRespawns.length < getActiveLevelRules().maxActive) {
        scheduleRespawn(Math.min(1.5, def.delaySec || 1.5), 'catch', def.avoidArchId);
      }
    }
  }

  function playPortalVoice(clipKey, fairytaleMsg, explorerMsg, onDone = null, announce = true) {
    if (state.toneStyle === 'explorer' && explorerMsg) {
      if (chkSrMode && chkSrMode.checked) {
        if (announce) announceSR(explorerMsg);
        if (typeof onDone === 'function') onDone();
        return;
      }
      if (hasNativeSpeechVoice(t().locale)) {
        speakSystem(explorerMsg, true, null, !announce, onDone);
      } else {
        // iOS Safari has no built-in Icelandic speechSynthesis voice; play the recorded Piper clip so Explorer Home Base is never dead-silent
        devSim.lastSpokenText = String(explorerMsg);
        playPiperClip('portal', clipKey, announce ? explorerMsg : null, onDone, true);
      }
      return;
    }
    if (announce && fairytaleMsg) announceSR(fairytaleMsg);
    playPiperClip('portal', clipKey, fairytaleMsg, onDone, true);
  }

  function buildPortalCarryGuidance(name) {
    const L = t();
    const hdx = state.parkCenter.x - state.player.x;
    const hdy = state.parkCenter.y - state.player.y;
    const dist = Math.hypot(hdx, hdy);
    const rel = relativeAngleDeg(hdx, hdy, state.player.heading);
    const dirText = directionPhrase(rel);
    const distText = distancePhrase(dist);
    if (dist <= portalRadiusM()) {
      return typeof L.msgPortalCarryAtHome === 'function' ? L.msgPortalCarryAtHome(name) : L.msgPortalNear;
    }
    if (Math.abs(rel) <= 30 && typeof L.msgPortalCarryAhead === 'function') {
      return L.msgPortalCarryAhead(name, distText);
    }
    if (Math.abs(rel) >= 150 && typeof L.msgPortalCarryBehind === 'function') {
      return L.msgPortalCarryBehind(name, distText);
    }
    if (typeof L.msgPortalCarryDir === 'function') {
      return L.msgPortalCarryDir(name, dirText, distText);
    }
    return L.msgPortalCarryShort(name);
  }

  function announcePortalDirection() {
    state.portalBeaconHoldUntil = 0;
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
      const isExp = state.toneStyle === 'explorer';
      const msg = (isExp && typeof L.explorerMsgPortalHint === 'function')
        ? L.explorerMsgPortalHint(dirText, distText)
        : L.msgPortalHint(dirText, distText);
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
      spawnParkTargets(false, { keepBanner: true, keepParkCenter: true });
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
    syncModalIsolation();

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
      if (state.running && !isBrowsingMenus() && !state.activeRiddle && !state.activeMovement && !chkSrMode.checked) {
        speakSystem(lvlMsg, true, unlockedRiddlesNow ? ['levelup', 'riddles_unlocked'] : ['levelup'], true, opts.afterLevelVoice || null);
      } else if (state.running && !isBrowsingMenus() && typeof opts.afterLevelVoice === 'function') {
        opts.afterLevelVoice();
      }
    };
    if (opts.waitForExternalChain) {
      // Safety fallback only if the preceding clip fails to invoke onEnded (longest win clip en|puffin|win is ~6.9s)
      state.levelVoiceTimerId = schedTimeout(playLevelUpVoice, 8500);
    } else {
      state.levelVoiceTimerId = schedTimeout(playLevelUpVoice, 2200);
    }

    renderLevelRules();
    updateSummaryBox();
    renderUI(undefined, true);
    updateMediaMetadata(true);
    return playLevelUpVoice;
  }

  function recordAndAnnounceStoryHomecoming(creatureIds, opts = {}) {
    const beforeProg = storage.loadStoryProgress(state.ageProfile);
    const beforeSet = new Set(beforeProg.unlockedChapters || []);
    const afterProg = storage.recordStoryHomecoming(creatureIds, {
      fromTutorial: Boolean(opts && opts.fromTutorial),
      ageProfile: state.ageProfile
    });
    const newlyUnlocked = (afterProg.unlockedChapters || []).filter((id) => !beforeSet.has(id));
    if (!state.announcedChapterUnlocks) state.announcedChapterUnlocks = new Set();
    const L = t();
    const unlockMsgs = [];
    for (const chId of newlyUnlocked) {
      if (state.announcedChapterUnlocks.has(chId)) continue;
      state.announcedChapterUnlocks.add(chId);
      const scene = StoryBank && StoryBank.scenes ? StoryBank.scenes[chId] : null;
      const titlesObj = scene && (scene.titles || scene.title);
      const rawTitle = (titlesObj && (titlesObj[state.lang] || titlesObj.en)) || chId;
      const title = String(rawTitle).replace(/^[^—]+—\s*/, '').trim() || rawTitle;
      const numMatch = /^ch(\d+)$/.exec(chId);
      const num = numMatch ? Number(numMatch[1]) : 1;
      if (chId === 'ch1' && typeof L.msgStoryChapterUnlockedFirst === 'function') {
        unlockMsgs.push(L.msgStoryChapterUnlockedFirst(title));
      } else if (typeof L.msgStoryChapterUnlocked === 'function') {
        unlockMsgs.push(L.msgStoryChapterUnlocked(num, title));
      }
    }
    const unlockText = unlockMsgs.join(' ');
    if (unlockText) {
      state.accomplishmentHoldUntil = Math.max(state.accomplishmentHoldUntil || 0, nowPerf() + 3000);
      addLog(unlockText);
    }
    return { progress: afterProg, newlyUnlocked, unlockText };
  }

  function deliverCarriedToPortal(opts = {}) {
    if (!state.carriedCreatures.length) return false;
    // Prevent portal delivery bonuses while paused, inside an unrelated modal, waiting for intro choice, audio recovery, position confirmation, or while outdoor GPS is unreliable.
    if (!state.running || state.activeRiddle || state.activeMovement || isBrowsingMenus() || isAudioRecoveryBlocking() || state.introAwaitingChoice || isPositionConfirmationRequired()) return false;
    if (isAudioContextUnavailable()) {
      if (audioCtx.state === 'interrupted' || audioCtx.state === 'closed' || !audioResumePromise) {
        showAudioRecoveryBanner();
      }
      return false;
    }
    if (state.introHunt && state.introHunt.active && (!audioCtx || audioCtx.state !== 'running' || !state.introHunt.audioVerified)) {
      return false;
    }
    if (state.mode === 'gps' && !isGpsReady()) {
      if (opts && opts.manualCheckIn) speakSystem(t().msgGpsUnreliableStop, true);
      return false;
    }
    const hadPortalFocus = isFocusInside(portalBanner);
    const L = t();
    const carried = state.carriedCreatures.slice();
    const count = carried.length;
    state.carriedCreatures = [];
    state.portalAnnouncedNear = false;
    // Separate escort return distance/hints from the next creature hunt's O&M efficiency
    state.om.walkedSinceCatch = 0;
    state.hintsSinceLastCatch = 0;

    const firstArch = CREATURES.find((c) => c.id === carried[0].id);
    const firstName = firstArch ? firstArch.names[state.lang] : '';

    // Preserve estimated indoor player coordinates, heading, and calibrated room center on delivery;
    // only clear transient motion buffers (explicit recentering remains available via recenterIndoorHome).
    if (state.mode === 'indoor' && typeof indoorPdr !== 'undefined' && indoorPdr) {
      indoorPdr.clearPendingMotion();
    }

    if (portalBanner) portalBanner.classList.add('hidden');
    if (hadPortalFocus) restorePlayFocus();

    // Tutorial Step 5 completion: sending the tutorial Cricket through the Fairytale Portal finishes Tutorial!
    const firstDeliveredId = carried[0] ? carried[0].id : null;
    if (state.tutorialStep > 0) {
      const tutHomeRes = recordAndAnnounceStoryHomecoming(carried.map((c) => c.id), { fromTutorial: true });
      playFairytalePortalOpenFanfare();
      haptic([40, 35, 60, 35, 90]);
      const doneMsg = tutHomeRes.unlockText ? `${getTutorialDoneText()} ${tutHomeRes.unlockText}` : getTutorialDoneText();
      const fireFinish = schedulePendingTutorialAction('finish', 2600, {
        silentDone: true,
        firstDeliveredId
      });
      playPortalVoice('delivered_1', doneMsg, doneMsg, fireFinish, true);
      renderCollection();
      updateSummaryBox();
      renderUI(undefined, true);
      return true;
    }

    state.portalDeliveredTotal += count;
    recordPortalDelivery(count);
    const portalHomeRes = recordAndAnnounceStoryHomecoming(carried.map((c) => c.id), { fromTutorial: false });
    state.accomplishmentHoldUntil = Math.max(state.accomplishmentHoldUntil || 0, nowPerf() + 2600);
    const portalWalkGoalDone = advanceWalkGoalRescues(count);
    const def = state.deferredPortalRespawn;
    state.deferredPortalRespawn = null;

    if (state.introHunt && state.introHunt.active) {
      state.introHunt.active = false;
      state.introHunt.completed = true;
      state.introHuntCompleted = true;
      if (state.ageProfile === 'under6') {
        state.starTokens = (state.starTokens || 0) + 1;
      } else {
        state.score += count * 50;
      }
      saveScoreRecord(state.score, state.level);
      savePrefs();
      playFairytalePortalOpenFanfare();
      haptic([40, 35, 60, 35, 90]);
      renderCollection();
      showIntroNextActionCard(firstName || (firstArch && firstArch.id) || '');
      renderUI(undefined, true);
      return true;
    }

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
      const afterUnder6Portal = firstDeliveredId ? () => {
        playCharacterReaction(firstDeliveredId, 'homecoming', { chainedAfterVoice: true });
      } : null;
      playPortalVoice(count > 1 ? 'delivered_many' : 'delivered_1', starMsg, starMsg, afterUnder6Portal, true);
    } else {
      const bonus = count * 50;
      state.score += bonus;
      saveScoreRecord(state.score, state.level);

      state.hudFlashText = L.portalBonusToast(count, bonus);
      state.hudFlashType = 'flash';
      state.hudFlashUntil = nowPerf() + 5000;

      const msgBase = count > 1 ? L.msgPortalDeliveredMany(count, bonus) : L.msgPortalDelivered1(firstName, bonus);
      const expBase = count > 1 ? L.explorerMsgDeliveredMany(count, bonus) : L.explorerMsgDelivered1(firstName, bonus);
      const goalSuffix = (portalWalkGoalDone && typeof L.msgWalkGoalDone === 'function') ? ` ${L.msgWalkGoalDone(portalWalkGoalDone)}` : '';
      const unlockSuffix = portalHomeRes.unlockText ? ` ${portalHomeRes.unlockText}` : '';
      const msg = `${msgBase}${unlockSuffix}${goalSuffix}`;
      const expMsg = `${expBase}${unlockSuffix}${goalSuffix}`;

      const newLevel = getLevelForScore(state.score);
      if (newLevel > state.level) {
        const afterLvlHome = firstDeliveredId ? () => {
          playCharacterReaction(firstDeliveredId, 'homecoming', { chainedAfterVoice: true });
        } : null;
        const playLvlVoice = triggerLevelUp(newLevel, { deferSpawn: false, leadToast: L.portalBonusToast(count, bonus), waitForExternalChain: true, afterLevelVoice: afterLvlHome });
        playPortalVoice(count > 1 ? 'delivered_many' : 'delivered_1', msg, expMsg, playLvlVoice, false);
        return true;
      }

      playFairytalePortalOpenFanfare();
      haptic([40, 35, 60, 35, 90]);
      const afterPortalVoice = firstDeliveredId ? () => {
        playCharacterReaction(firstDeliveredId, 'homecoming', { chainedAfterVoice: true });
      } : null;
      playPortalVoice(count > 1 ? 'delivered_many' : 'delivered_1', msg, expMsg, afterPortalVoice, true);
    }

    const activeLeft = state.targets.filter((tg) => !tg.found).length;
    if (def && def.spawnFullWave) {
      spawnParkTargets(false, { keepBanner: state.levelBannerOpen, keepParkCenter: isHomePortalActive() });
    } else if (def) {
      scheduleRespawn(Math.min(1.8, def.delaySec || 1.8), 'catch', def.avoidArchId);
    } else if (activeLeft === 0 && state.pendingRespawns.length === 0) {
      spawnParkTargets(false, { keepParkCenter: isHomePortalActive() });
    }

    renderCollection();
    updateSummaryBox();
    renderUI(undefined, true);
    updateMediaMetadata(true);
    return true;
  }

  function interactWithNearest() {
    if (!state.running || state.activeRiddle || state.activeMovement || isAudioRecoveryBlocking() || state.introAwaitingChoice || isPositionConfirmationRequired()) return;
    if (!checkAudioReadinessForGameplayAction(null)) return;
    if (!isGpsReady()) {
      if (state.mode === 'gps') speakSystem(t().msgGpsUnreliableStop, true);
      return;
    }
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
      if (!checkAudioReadinessForGameplayAction(nearest.target)) return;
      if (shouldTriggerMovementChallenge(nearest.target)) startMovementChallenge(nearest.target);
      else if (isRiddlesActive()) startRiddle(nearest.target);
      else completeCreatureCatch(nearest.target);
    } else {
      announceNearest({ fromInteract: true });
    }
  }

  function completeCreatureCatch(target) {
    if (!target || target.found) return;
    const L = t();
    const name = target.arch.names[state.lang];
    target.found = true;
    if (target._activeSfxSource) {
      try { target._activeSfxSource.stop(); } catch (_) {}
      target._activeSfxSource = null;
    }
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
        state.portalBeaconHoldUntil = nowPerf() + 4000;
        setTutorialStep(5);
        updateSummaryBox();
        renderUI(undefined, true);
        return;
      }
      storage.recordStoryHomecoming([target.arch.id], { fromTutorial: true, ageProfile: state.ageProfile });
      playPiperClip(target.arch.id, 'win', getTutorialDoneText());
      schedulePendingTutorialAction('finish', 2600, {
        silentDone: false,
        firstDeliveredId: null
      });
      renderCollection();
      updateSummaryBox();
      renderUI();
      return;
    }

    const rules = getActiveLevelRules();
    const rawWalkedM = Math.max(0, state.om.walkedSinceCatch || 0);
    const straightStart = target.startDist || 1;
    const navigationType = target.assisted
      ? 'assisted'
      : ((rawWalkedM < 0.8 || straightStart < 1.0) ? 'insufficient_movement' : 'independent');
    const effRatio = navigationType === 'independent'
      ? Math.min(1.0, Math.max(0.2, straightStart / Math.max(0.5, rawWalkedM)))
      : null;
    const effPct = effRatio !== null ? Math.round(effRatio * 100) : null;
    if (navigationType === 'independent' && effRatio !== null) {
      state.om.efficiencies.push(effRatio);
      if (state.om.efficiencies.length > 500) state.om.efficiencies.shift();
    }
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
    state.accomplishmentHoldUntil = Math.max(state.accomplishmentHoldUntil || 0, nowPerf() + 2600);
    const avgEffPct = state.om.efficiencies.length
      ? Math.round((state.om.efficiencies.reduce((a, b) => a + b, 0) / state.om.efficiencies.length) * 100)
      : (effPct !== null ? effPct : 0);
    const under6Crowns = Math.floor((state.starTokens || 0) / 3);
    const under6InCrown = (state.starTokens || 0) % 3;
    const under6GotCrown = res.ageMode === 'under6' && under6InCrown === 0 && (state.starTokens || 0) > 0;
    if (under6GotCrown && under6Crowns + 1 > state.level) {
      state.level = under6Crowns + 1;
    }
    let walkGoalCompletedNow = 0;
    if (!isHomePortalActive()) {
      walkGoalCompletedNow = advanceWalkGoalRescues(1);
    }

    state.om.events.push({
      time: new Date(nowEpoch()).toISOString().slice(11, 19),
      level: state.level,
      creatureId: target.arch.id,
      creature: name,
      side: target.startSide || 'center',
      distStart: Math.round(straightStart),
      walkedM: Math.round(rawWalkedM),
      navigationType,
      efficiencyPct: effPct,
      elapsedSec: Math.round((target.elapsedSec || 0) * 10) / 10,
      points: res.total,
      mode: state.mode
    });
    if (state.om.events.length > 500) state.om.events.shift();
    saveScoreRecord(state.score, state.level);

    const adultToast = navigationType === 'assisted'
      ? (L.adultCatchToastAssisted || L.adultCatchToast(effPct || 0, res.noHint))
      : (navigationType === 'insufficient_movement'
        ? (L.adultCatchToastShort || L.adultCatchToast(effPct || 0, res.noHint))
        : L.adultCatchToast(effPct, res.noHint));
    const catchToastText = res.ageMode === 'under6'
      ? L.under6CatchToast(under6GotCrown ? 3 : under6InCrown, under6GotCrown)
      : (res.ageMode === 'adult' ? adultToast : L.catchToast(res));
    state.hudFlashText = catchToastText;
    state.hudFlashType = 'flash';
    state.hudFlashUntil = nowPerf() + 5500;

    if (state.mode === 'indoor') {
    }
    let portalBagFull = false;
    let catchUnlockText = '';
    if (isHomePortalActive()) {
      const homeDistNow = Math.hypot(state.player.x - state.parkCenter.x, state.player.y - state.parkCenter.y);
      state.carriedCreatures.push({
        id: target.arch.id,
        icon: target.arch.icon || '✨',
        caughtAt: nowPerf(),
        caughtDistFromHome: homeDistNow
      });
      state.portalAnnouncedNear = false;
      state.portalBeaconHoldUntil = nowPerf() + 7000;
      portalBagFull = state.carriedCreatures.length >= getPortalCarryCapacity();
      if (state.introHunt && state.introHunt.active) {
        playCelebrationFanfare();
        haptic([40, 50, 80]);
        state.deferredPortalRespawn = { avoidArchId: target.arch.id, delaySec: rules.respawnDelaySec };
        playPortalVoice(
          'carry_1',
          L.msgIntroHuntPortalReturn(name, false),
          L.msgIntroHuntPortalReturn(name, true),
          () => { state.portalBeaconHoldUntil = 0; },
          true
        );
        renderCollection();
        renderUI(undefined, true);
        return;
      }
    } else {
      // When Fairytale Portal is disabled, completing a catch counts as a completed rescue/homecoming (not a portal delivery)
      const homeRes = recordAndAnnounceStoryHomecoming([target.arch.id], { fromTutorial: false });
      catchUnlockText = homeRes.unlockText || '';
      renderCollection();
      if (state.introHunt && state.introHunt.active) {
        state.introHunt.active = false;
        state.introHunt.completed = true;
        state.introHuntCompleted = true;
        savePrefs();
        playCelebrationFanfare();
        haptic([40, 50, 80]);
        showIntroNextActionCard(name);
        renderUI(undefined, true);
        return;
      }
    }

    const portalGuidanceText = portalBagFull ? buildPortalCarryGuidance(name) : '';
    const newLevel = res.ageMode === 'under6' ? state.level : getLevelForScore(state.score);
    if (res.ageMode !== 'under6' && newLevel > state.level) {
      const winKey = (rand() < 0.5 && EMBEDDED_AUDIO.tts[`${state.lang}|${target.arch.id}|win2`]) ? 'win2' : 'win';
      if (portalBagFull) {
        state.deferredPortalRespawn = { avoidArchId: target.arch.id, delaySec: rules.respawnDelaySec, spawnFullWave: true };
      }
      const speakWalkGoalDone = (walkGoalCompletedNow > 0 && !chkSrMode.checked) ? () => {
        speakSystem(buildSpokenOmSummary(walkGoalCompletedNow), true);
      } : null;
      const portalSrHint = portalGuidanceText ? ` ${portalGuidanceText}` : '';
      const unlockSrHint = catchUnlockText ? ` ${catchUnlockText}` : '';
      const walkGoalSr = (walkGoalCompletedNow > 0 && chkSrMode.checked) ? ` ${buildSpokenOmSummary(walkGoalCompletedNow)}` : '';
      const playLvlVoice = triggerLevelUp(newLevel, {
        deferSpawn: portalBagFull,
        waitForExternalChain: true,
        leadToast: (walkGoalCompletedNow > 0 ? `${L.walkGoalDoneToast(walkGoalCompletedNow)} ${catchToastText}` : catchToastText) + unlockSrHint + portalSrHint + walkGoalSr,
        afterLevelVoice: portalBagFull ? () => {
          if (!state.running || state.activeRiddle || state.activeMovement || !isPortalDeliveryPending()) return;
          const carriedCount = state.carriedCreatures.length;
          const pKey = carriedCount > 1 ? 'bag_full' : 'carry_1';
          const pMsg = portalGuidanceText || (carriedCount > 1 ? L.msgPortalBagFull(carriedCount) : L.msgPortalCarry1(name));
          const eMsg = portalGuidanceText || (carriedCount > 1 ? L.explorerMsgBagFull(carriedCount) : L.explorerMsgCarry1(name));
          state.portalBeaconHoldUntil = nowPerf() + 7500;
          const afterEscortLvl = () => {
            state.portalBeaconHoldUntil = 0;
            const played = playCharacterReaction(target.arch.id, 'escort', { chainedAfterVoice: true, onEnded: speakWalkGoalDone });
            if (!played && speakWalkGoalDone) speakWalkGoalDone();
          };
          playPortalVoice(pKey, pMsg, eMsg, afterEscortLvl, false);
        } : () => {
          state.portalBeaconHoldUntil = 0;
          const reactPhase = isHomePortalActive() ? 'greeting' : 'homecoming';
          const played = playCharacterReaction(target.arch.id, reactPhase, { chainedAfterVoice: true, onEnded: speakWalkGoalDone });
          if (!played && speakWalkGoalDone) speakWalkGoalDone();
        }
      });
      playPiperClip(target.arch.id, winKey, catchToastText, playLvlVoice, true);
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
    const adultWinMsg = navigationType === 'assisted' && typeof L.msgAdultCatchAssisted === 'function'
      ? L.msgAdultCatchAssisted(name, state.streak)
      : (navigationType === 'insufficient_movement' && typeof L.msgAdultCatchShort === 'function'
        ? L.msgAdultCatchShort(name, state.streak)
        : L.msgAdultCatch(name, effPct || 0, res.noHint, state.streak, avgEffPct));
    const winMsg = res.ageMode === 'under6'
      ? (under6GotCrown ? L.msgUnder6Crown(name, under6Crowns) : L.msgUnder6Star(name, under6InCrown))
      : (res.ageMode === 'adult'
        ? adultWinMsg
        : (rules.riddlesActive
          ? L.msgWinScore(name, res.total, state.score, curCfg.nextPoints)
          : L.msgCaughtNoRiddle(name, res.total, state.score, curCfg.nextPoints)));
    const portalCarrySr = portalGuidanceText ? ` ${portalGuidanceText}` : '';
    const unlockCarrySr = catchUnlockText ? ` ${catchUnlockText}` : '';
    const walkGoalSr = (walkGoalCompletedNow > 0 && chkSrMode.checked) ? ` ${buildSpokenOmSummary(walkGoalCompletedNow)}` : '';
    announceSR(`${winMsg}${unlockCarrySr}${portalCarrySr}${walkGoalSr}`);
    const winKey = (rand() < 0.5 && EMBEDDED_AUDIO.tts[`${state.lang}|${target.arch.id}|win2`]) ? 'win2' : 'win';
    const speakWalkGoalDone = walkGoalCompletedNow > 0 ? () => {
      speakSystem(buildSpokenOmSummary(walkGoalCompletedNow), false);
    } : null;
    const portalEnabled = isHomePortalActive();
    const afterWin = portalBagFull ? () => {
      if (!state.running || state.activeRiddle || state.activeMovement || !isPortalDeliveryPending()) return;
      const carriedCount = state.carriedCreatures.length;
      const curHomeDist = Math.hypot(state.player.x - state.parkCenter.x, state.player.y - state.parkCenter.y);
      state.portalBeaconHoldUntil = nowPerf() + 7500;
      const afterEscortVoice = () => {
        state.portalBeaconHoldUntil = 0;
        const played = playCharacterReaction(target.arch.id, 'escort', { chainedAfterVoice: true, onEnded: speakWalkGoalDone });
        if (!played && speakWalkGoalDone) speakWalkGoalDone();
      };
      if (curHomeDist <= portalRadiusM() * 0.85) {
        playPortalVoice('near', L.msgPortalNear, L.explorerMsgNear, afterEscortVoice, false);
        return;
      }
      const pKey = carriedCount > 1 ? 'bag_full' : 'carry_1';
      const pMsg = carriedCount > 1 ? L.msgPortalBagFull(carriedCount) : L.msgPortalCarry1(name);
      const eMsg = carriedCount > 1 ? L.explorerMsgBagFull(carriedCount) : L.explorerMsgCarry1(name);
      playPortalVoice(pKey, pMsg, eMsg, afterEscortVoice, false);
    } : () => {
      state.portalBeaconHoldUntil = 0;
      const reactPhase = portalEnabled ? 'greeting' : 'homecoming';
      const played = playCharacterReaction(target.arch.id, reactPhase, { chainedAfterVoice: true, onEnded: speakWalkGoalDone });
      if (!played && speakWalkGoalDone) speakWalkGoalDone();
    };
    if (walkGoalCompletedNow > 0) {
      state.hudFlashText = L.walkGoalDoneToast(walkGoalCompletedNow);
      state.hudFlashType = 'flash';
      state.hudFlashUntil = nowPerf() + 6500;
      playLevelUpFanfare();
      if (chkSrMode.checked) {
        addLog(buildSpokenOmSummary(walkGoalCompletedNow));
      }
    }
    playPiperClip(target.arch.id, winKey, winMsg, afterWin);
    updateSummaryBox();
    renderUI(undefined, true);
    updateMediaMetadata(true);
  }

  function submitRiddleAnswer(choiceIdx) {
    if (!state.activeRiddle || !state.running) return;
    if (state.mode === 'gps' && !isGpsReady()) return;
    if (state.mode === 'indoor' && isPositionConfirmationRequired()) return;
    if (isAudioRecoveryBlocking()) return;
    const { target, riddle } = state.activeRiddle;
    if (!target || target.found || !state.targets.includes(target)) {
      closeRiddle();
      return;
    }
    const name = target.arch.names[state.lang];
    state.roundAttempts++;

    if (choiceIdx === riddle.correct) {
      completeCreatureCatch(target);
    } else {
      haptic(60);
      closeRiddle();

      // In tutorial, keep cricket right where it is and give honest retry feedback without saying it moved!
      if (state.tutorialStep > 0) {
        const retryMsg = typeof t().msgTutorialRiddleRetry === 'function'
          ? t().msgTutorialRiddleRetry(name)
          : t().msgScurry(name);
        speakSystem(retryMsg, true);
        renderUI();
        return;
      }

      if (audioCtx && target.panner) playScurrySound(audioCtx, target.panner.input);
      const scurryMsg = t().msgScurry(name);
      announceSR(scurryMsg);
      const wrongKey = (rand() < 0.5 && EMBEDDED_AUDIO.tts[`${state.lang}|${target.arch.id}|wrong2`]) ? 'wrong2' : 'wrong';
      playPiperClip(target.arch.id, wrongKey, scurryMsg);

      state.streak = 0;
      target.wrongTries = (target.wrongTries || 0) + 1;

      // Scurry to a spread-aware hiding spot strictly within the active indoor or outdoor play area
      const rules = getActiveLevelRules();
      const activeCount = Math.max(2, state.targets.filter((x) => !x.found).length);
      const protocol = getSpreadProtocol(activePlayRadiusM(), activeCount);
      const pos = pickScurryPosition(target, protocol);
      if (pos) {
        target.x = pos.x;
        target.y = pos.y;
      }
      target.announcedFar = false;
      target.announcedClose = false;
      target.announcedNear = false;
      target.lastAutoAnnounceAt = nowPerf();
      if (!target.noTimeout) {
        const newDist = Math.hypot(target.x - state.player.x, target.y - state.player.y);
        target.timeLimitSec = computeTargetTimeLimit(rules, newDist);
        target.graceSec = rules.graceSec || 0;
        target.elapsedSec = 0;
        target.warnedHalf = false;
        target.warnedUrgent = false;
      }
      const pool = getRiddlePool(target.arch);
      target.riddleIndex = (target.riddleIndex + 1) % pool.length;
      updateSummaryBox();
      renderUI();
    }
  }

  function formatLureDist(meters) {
    const m = Math.min(1.5, Math.max(0.2, Number(meters) || 0.5));
    if (m < 0.995) return `${Math.round(m * 100)} cm`;
    return `${m.toFixed(2).replace(/0$/, '')} m`;
  }

  let inBeckonSyncTick = false;

  function beckonNearestCreature(opts = {}) {
    if (!state.running || state.activeRiddle || state.activeMovement || isPortalDeliveryPending()) return false;
    if (isAudioRecoveryBlocking() || state.introAwaitingChoice) return false;
    if (audioCtx && audioCtx.state === 'interrupted') return false;
    if (state.mode === 'gps' && !isGpsReady()) return false;
    if (state.mode === 'indoor' && isPositionConfirmationRequired()) return false;
    const nearest = getNearestUnfound();
    if (!nearest) return false;
    const capR = captureRadius();
    const beckonMaxR = (state.mode === 'indoor' && isIndoorRoomActive())
      ? Math.max(3.5, Math.hypot(state.indoorRoom.widthM, state.indoorRoom.lengthM))
      : Math.max(3.5, activePlayRadiusM() * 1.9);
    const fromJump = !!(opts && opts.fromJump);
    const now = nowPerf();
    const cooldownMs = fromJump ? 700 : (state.mode === 'indoor' ? 1800 : 1500);
    if (nearest.dist <= capR) {
      if (fromJump) {
        if (now - state.lastBeckonAt < cooldownMs) return false;
        state.lastBeckonAt = now;
        playJumpNearChime();
        addLog(t().msgNearPrompt(nearest.target.arch.names[state.lang]));
        announceSR(t().msgNearPrompt(nearest.target.arch.names[state.lang]));
        return true;
      }
      const beforeCatch = state.catchesTotal;
      interactWithNearest();
      return state.catchesTotal > beforeCatch || Boolean(state.activeRiddle) || Boolean(state.activeMovement);
    }
    if (nearest.dist > beckonMaxR) return false;
    if (now - state.lastBeckonAt < cooldownMs) return false;

    const tg = nearest.target;
    const defaultBeckonMax = state.mode === 'indoor' ? 0.85 : 1.4;
    const defaultBeckonMin = state.mode === 'indoor' ? 0.35 : 0.5;
    const rawStep = (opts && typeof opts.stepM === 'number' && Number.isFinite(opts.stepM))
      ? Math.min(1.5, Math.max(0.2, opts.stepM))
      : Math.min(defaultBeckonMax, Math.max(defaultBeckonMin, nearest.dist - capR * 0.72));
    const minStopDist = Math.max(0.35, capR * 0.5);
    const stepCloser = fromJump
      ? Math.min(rawStep, Math.max(0, nearest.dist - minStopDist))
      : Math.min(rawStep, Math.max(0, nearest.dist - 0.1));
    const ux = nearest.dx / Math.max(0.01, nearest.dist);
    const uy = nearest.dy / Math.max(0.01, nearest.dist);

    const isBeckonCandidateValid = (cx, cy) => {
      if (state.mode === 'indoor') {
        return isPointInsideIndoorPlacementBounds(cx, cy) && isPointSafe(cx, cy, true);
      }
      const useCustom = state.outdoorAreaMode === 'custom' && hasActiveCustomZone();
      const osmEnabled = Boolean(state.osm && state.osm.active && state.osm.mode !== 'off');
      const useCircle = isOutdoorCircularRadiusActive();
      if (typeof Geo.evaluateMovementSegmentSafety === 'function') {
        const segOk = Geo.evaluateMovementSegmentSafety(tg.x, tg.y, cx, cy, {
          osm: osmEnabled ? state.osm : null,
          useOsm: osmEnabled,
          customPoly: useCustom ? state.customZone.localPoly : null,
          circleBound: useCircle ? { cx: state.parkCenter.x, cy: state.parkCenter.y, maxR: activePlayRadiusM() } : null,
          requireParkOrPath: Boolean(osmEnabled && state.osm.mode === 'paths_only')
        });
        if (!segOk) return false;
      } else {
        if (useCustom && !Geo.pointInPolygon(cx, cy, state.customZone.localPoly)) return false;
        if (useCircle && Math.hypot(cx - state.parkCenter.x, cy - state.parkCenter.y) > activePlayRadiusM() + 1e-6) return false;
      }
      return isPointSafe(cx, cy, false);
    };

    const reducesPlayerDist = (cx, cy) => Math.hypot(cx - state.player.x, cy - state.player.y) < nearest.dist - 0.015;
    let nextPos = null;
    for (const frac of [1.0, 0.5, 0.25]) {
      let cx = tg.x - ux * stepCloser * frac;
      let cy = tg.y - uy * stepCloser * frac;
      if (state.mode !== 'indoor' && state.outdoorAreaMode === 'linear' && hasActiveLinearRoute()) {
        const proj = Geo.closestPointOnPolyline(cx, cy, state.linearRoute.localLine);
        if (proj && Number.isFinite(proj.x) && Number.isFinite(proj.y)) {
          cx = proj.x;
          cy = proj.y;
        }
        if (Math.hypot(cx - tg.x, cy - tg.y) <= 0.02 || !reducesPlayerDist(cx, cy)) continue;
      }
      if (isBeckonCandidateValid(cx, cy) && reducesPlayerDist(cx, cy)) {
        nextPos = { x: cx, y: cy };
        break;
      }
      // If drifted indoor player is outside placement bounds, project candidate onto the valid indoor boundary (only if closer to player).
      if (state.mode === 'indoor') {
        const center = state.parkCenter || { x: 0, y: 0 };
        if (isIndoorRoomActive()) {
          const maxX = Math.max(0.3, state.indoorRoom.halfW * 0.90);
          const maxY = Math.max(0.3, state.indoorRoom.halfL * 0.90);
          const clampedX = Math.max(center.x - maxX, Math.min(center.x + maxX, cx));
          const clampedY = Math.max(center.y - maxY, Math.min(center.y + maxY, cy));
          if (Math.hypot(clampedX - tg.x, clampedY - tg.y) > 0.02 && reducesPlayerDist(clampedX, clampedY) && isBeckonCandidateValid(clampedX, clampedY)) {
            nextPos = { x: clampedX, y: clampedY };
            break;
          }
        } else {
          const maxR = Math.max(0.3, activePlayRadiusM() * 0.90);
          const relX = cx - center.x;
          const relY = cy - center.y;
          const relDist = Math.hypot(relX, relY);
          if (relDist > maxR && relDist > 1e-6) {
            const clampedX = center.x + (relX / relDist) * maxR;
            const clampedY = center.y + (relY / relDist) * maxR;
            if (Math.hypot(clampedX - tg.x, clampedY - tg.y) > 0.02 && reducesPlayerDist(clampedX, clampedY) && isBeckonCandidateValid(clampedX, clampedY)) {
              nextPos = { x: clampedX, y: clampedY };
              break;
            }
          }
        }
      }
    }
    if (!nextPos) return false;

    state.lastBeckonAt = now;
    tg.x = nextPos.x;
    tg.y = nextPos.y;
    tg._lastSafeX = nextPos.x;
    tg._lastSafeY = nextPos.y;
    tg.assisted = true;
    tg.lastAutoAnnounceAt = now;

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
      tg.lastPlayedAt = Math.min(tg.lastPlayedAt || 0, now - 1250);
    }
    inBeckonSyncTick = true;
    try {
      tick();
    } finally {
      inBeckonSyncTick = false;
    }
    renderUI(undefined, true);
    return true;
  }

  function getActiveNavigationDestination() {
    if (state.callHomeActive) {
      const dx = state.parkCenter.x - state.player.x;
      const dy = state.parkCenter.y - state.player.y;
      return { kind: 'home', x: state.parkCenter.x, y: state.parkCenter.y, dx, dy, dist: Math.hypot(dx, dy), captureR: portalRadiusM() };
    }
    if (isPortalDeliveryPending()) {
      const dx = state.parkCenter.x - state.player.x;
      const dy = state.parkCenter.y - state.player.y;
      return { kind: 'portal', x: state.parkCenter.x, y: state.parkCenter.y, dx, dy, dist: Math.hypot(dx, dy), captureR: portalRadiusM() };
    }
    const nearest = getNearestUnfound();
    if (!nearest) return null;
    return { kind: 'creature', target: nearest.target, x: nearest.target.x, y: nearest.target.y, dx: nearest.dx, dy: nearest.dy, dist: nearest.dist, captureR: captureRadius() };
  }

  function announceNearest(opts = {}) {
    if (!state.running) {
      speakSystem(t().msgPausedHint, true, ['paused_hint']);
      return;
    }
    if (isPositionConfirmationRequired()) {
      speakSystem(`${t().posRecoveryTitle}. ${getPosRecoveryDesc()}`, true);
      return;
    }
    if (state.mode === 'gps' && !isGpsReady()) {
      speakSystem(t().msgGpsUnreliableStop, true);
      return;
    }
    if (state.callHomeActive) {
      const hdx = state.parkCenter.x - state.player.x;
      const hdy = state.parkCenter.y - state.player.y;
      const dist = Math.max(0, Math.round(Math.hypot(hdx, hdy)));
      const rel = relativeAngleDeg(hdx, hdy, state.player.heading);
      speakSystem(t().msgCallHomeHint(directionPhrase(rel), dist), true, ['home_beacon', directionSysKey(rel)]);
      return;
    }
    if (!(opts && opts.fromInteract)) {
      state.roundHints++;
      if (state.tutorialStep === 0 && !isPortalDeliveryPending()) state.hintsSinceLastCatch++;
      updateSummaryBox();
    }
    if (isPortalDeliveryPending()) {
      announcePortalDirection();
      return;
    }
    const nearest = getNearestUnfound();
    if (!nearest) {
      speakSystem(state.pendingRespawns.length > 0 ? t().respawningBadge : t().msgAllFound, true, ['all_found']);
      return;
    }
    const name = nearest.target.arch.names[state.lang];
    const relDeg = relativeAngleDeg(nearest.dx, nearest.dy, state.player.heading);
    const dirText = directionPhrase(relDeg);
    const dirKey = directionSysKey(relDeg);
    const distText = distancePhrase(nearest.dist);
    const distKey = distanceSysKey(nearest.dist);

    const otherTargets = state.targets
      .filter((tg) => !tg.found && tg !== nearest.target)
      .map((tg) => {
        const od = Math.hypot(tg.x - state.player.x, tg.y - state.player.y);
        return `${tg.arch.names[state.lang]} ${distancePhrase(od)}`;
      });
    const othersSuffix = otherTargets.length > 0 ? ` (${otherTargets.join(', ')})` : '';

    const isNearNow = nearest.dist <= captureRadius();
    const rulesForHint = (!isNearNow && state.tutorialStep === 0) ? getActiveLevelRules() : null;
    const remSecForHint = rulesForHint ? getTargetRemainingDeadlineSec(nearest.target, rulesForHint) : null;
    const hintMsg = isNearNow
      ? (t().msgNearPrompt(name) + othersSuffix)
      : ((rulesForHint && remSecForHint !== null && rulesForHint.level >= 2)
        ? (t().msgHintTimed(name, dirText, distText, Math.max(1, Math.ceil(remSecForHint))) + othersSuffix)
        : (t().msgHint(name, dirText, distText) + othersSuffix));

    let onHintDone = null;
    if (state.tutorialStep === 2) {
      const isSr = Boolean(chkSrMode && chkSrMode.checked);
      const srDelayMs = Math.max(4200, Math.min(7500, Math.round((hintMsg.length / 12) * 1000) + 800));
      // Safety cap in case audio context is muted/unavailable (or mocked speechSynthesis in devSim)
      const fireStep3 = schedulePendingTutorialAction('step3', isSr ? srDelayMs : (DEV_SIM_ENABLED ? 2200 : 7500));
      if (!isSr) {
        onHintDone = () => {
          if (state.tutorialPendingAction !== 'step3' || state.tutorialStep !== 2 || tutorialPendingDue) return;
          clearTutorialTimer();
          state.tutorialTimerId = schedTimeout(fireStep3, 450);
        };
      }
    }

    nearest.target.lastAutoAnnounceAt = nowPerf();
    if (isNearNow) {
      nearest.target.announcedNear = true;
      speakSystem(hintMsg, true, ['near'], false, onHintDone);
    } else if (rulesForHint && remSecForHint !== null && rulesForHint.level >= 2) {
      speakSystem(hintMsg, true, [`name_${nearest.target.arch.id}`, dirKey, distKey], false, onHintDone);
    } else {
      speakSystem(hintMsg, true, [`name_${nearest.target.arch.id}`, dirKey, distKey], false, onHintDone);
    }
  }

  function getTargetRemainingDeadlineSec(target, rules) {
    if (!target || target.noTimeout || !rules || rules.calmMode || rules.latePolicy === 'full') return null;
    const totalLimit = (target.timeLimitSec || 0) + (rules.latePolicy === 'grace_then_escape' ? (target.graceSec || 0) : 0);
    return Math.max(0, totalLimit - (target.elapsedSec || 0));
  }

  // =========================================================================
  // 8. Main Update Loop (with Moving Creatures on Medium/Hard + Tutorial)
  // =========================================================================
  function getRemainingIndoorClearanceM() {
    if (isIndoorRoomActive()) {
      return Math.max(0, Math.min(
        state.indoorRoom.halfW - Math.abs(state.player.x - state.parkCenter.x),
        state.indoorRoom.halfL - Math.abs(state.player.y - state.parkCenter.y)
      ));
    }
    const r = activePlayRadiusM();
    return Math.max(0, r - Math.hypot(state.player.x - state.parkCenter.x, state.player.y - state.parkCenter.y));
  }

  function evaluateAndAnnounceBoundary(now, activeR) {
    if (state.customZone && state.customZone.phase !== 'idle') return false;
    if (state.callHomeActive && state.mode !== 'indoor') return false;
    const hdx = state.parkCenter.x - state.player.x;
    const hdy = state.parkCenter.y - state.player.y;
    const homeRel = relativeAngleDeg(hdx, hdy, state.player.heading);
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

    if (outOfBounds) {
      const boundaryWarnCooldownMs = state.mode === 'indoor' ? 14000 : 8000;
      // Separate first-warning eligibility from repeat cooldown so crossing immediately after start announces at once.
      const isFirstCrossing = !state.boundaryOutActive;
      const cooldownElapsed = !state.lastBoundaryWarnAt || (now - state.lastBoundaryWarnAt > boundaryWarnCooldownMs);
      if (isFirstCrossing || cooldownElapsed) {
        state.boundaryOutActive = true;
        state.boundaryNearWarned = true;
        state.boundaryPriorityUntil = now + 6500;
        if (audioCtx && audioCtx.state === 'running') {
          try { playBoundaryRustle(); } catch (_) {}
        }
        haptic([40, 60, 40]);
        if (state.activeMovement) {
          closeMovementChallenge();
        }
        const msg = state.mode === 'indoor'
          ? t().msgBoundaryIndoor(directionPhrase(homeRel))
          : t().msgBoundary(directionPhrase(homeRel));
        const sysKeys = state.mode === 'indoor'
          ? ['boundary_indoor', directionSysKey(homeRel)]
          : ['boundary', directionSysKey(homeRel)];
        const dispatched = speakSystem(msg, true, sysKeys);
        if (dispatched !== false) state.lastBoundaryWarnAt = now;
      }
      return true;
    }

    // Returned inside boundary: reset active crossing state so next crossing announces immediately.
    state.boundaryOutActive = false;

    if (state.mode === 'indoor' && typeof AudioWorld.evaluatePlayerNearBoundary === 'function') {
      const baseMarginM = Math.max(0.45, (state.strideM || 0.52) * 1.1);
      const roomMinHalfSpanM = isIndoorRoomActive()
        ? Math.min(state.indoorRoom.halfW || activeR, state.indoorRoom.halfL || activeR)
        : activeR;
      const marginM = (typeof indoorDriftLeash !== 'undefined' && indoorDriftLeash)
        ? indoorDriftLeash.computeAdaptiveNearMarginM(baseMarginM, roomMinHalfSpanM)
        : baseMarginM;
      const nearEdge = AudioWorld.evaluatePlayerNearBoundary({
        mode: state.mode,
        playerX: state.player.x,
        playerY: state.player.y,
        homeCenter: state.parkCenter,
        activeRadiusM: activeR,
        indoorRoom: isIndoorRoomActive() ? state.indoorRoom : null,
        marginM
      });
      if (nearEdge && !state.boundaryNearWarned) {
        state.boundaryNearWarned = true;
        state.boundaryPriorityUntil = now + 3500;
        if (audioCtx && audioCtx.state === 'running') {
          try { playBoundaryRustle(); } catch (_) {}
        }
        haptic([25, 35, 25]);
        speakSystem(t().msgBoundaryNearIndoor, true);
      } else if (!nearEdge) {
        state.boundaryNearWarned = false;
      }
    }
    return false;
  }

  function tick() {
    const now = nowPerf();
    const dtSec = Math.min(0.25, Math.max(0.01, (now - state.lastTickAt) / 1000));
    state.lastTickAt = now;

    // Freeze gameplay deadlines, wandering, relocation, and announcements while page is hidden.
    if (typeof document !== 'undefined' && document.hidden) return;

    if (state.levelBannerOpen && now >= state.levelBannerAutoCloseAt) {
      dismissLevelBanner();
    }

    const wanderSpeed = creatureWanderSpeed();
    const activeR = activePlayRadiusM();
    const maxParkR = activeR * 0.92;
    const portalEscortFull = isPortalDeliveryPending();
    updateContinuousSpeechDucking();
    // Independent indoor sensor coverage watchdog: catches total stall (6s), motion-only stall
    // masked by continuing orientation (6s), no-first-sample (8s), heading-only stall when gyro is
    // unavailable (8s), and cumulative burst gaps >= 6s in a 15s sliding window.
    if (
      state.mode === 'indoor' &&
      state.running &&
      !document.hidden &&
      state.tutorialStep === 0 &&
      !state.activeRiddle &&
      !state.indoorFallbackControls &&
      !isBrowsingMenus() &&
      !isAudioRecoveryBlocking() &&
      !state.introAwaitingChoice &&
      indoorTracker &&
      !isPositionConfirmationRequired()
    ) {
      const anchor = state.indoorSensorWatchdogAnchorAt || 0;
      const hasMotionSinceAnchor = state.lastMotionEventAt > anchor;
      const motionAgeMs = now - Math.max(anchor, state.lastMotionEventAt || 0);
      const orientAgeMs = now - Math.max(anchor, state.lastOrientationPacketAt || 0);
      const pdrRef = typeof indoorPdr !== 'undefined' ? indoorPdr : null;
      const gyroLive = Boolean(pdrRef && pdrRef.hasGyro && !pdrRef.gyroFrozen && (now - (state.lastGyroValidAt || 0) < 6000));
      let gapSumMs = 0;
      if (Array.isArray(state.indoorSensorGapWindow) && state.indoorSensorGapWindow.length > 0) {
        let wIdx = 0;
        for (let i = 0; i < state.indoorSensorGapWindow.length; i++) {
          const g = state.indoorSensorGapWindow[i];
          if (now - g.at <= 15000) {
            state.indoorSensorGapWindow[wIdx++] = g;
            gapSumMs += g.gapMs;
          }
        }
        state.indoorSensorGapWindow.length = wIdx;
      }
      const ongoingGapMs = (hasMotionSinceAnchor && motionAgeMs > 1000) ? motionAgeMs : 0;
      let stallReason = null;
      if (!hasMotionSinceAnchor && motionAgeMs >= 8000 && orientAgeMs >= 8000) {
        stallReason = 'no_first_sensor_sample';
      } else if (!hasMotionSinceAnchor && motionAgeMs >= 8000) {
        stallReason = 'motion_sensor_stall';
      } else if (hasMotionSinceAnchor && motionAgeMs >= 6000 && orientAgeMs >= 6000) {
        stallReason = 'sensor_stall';
      } else if (hasMotionSinceAnchor && motionAgeMs >= 6000) {
        stallReason = 'motion_sensor_stall';
      } else if (hasMotionSinceAnchor && !gyroLive && state.lastOrientationPacketAt > 0 && orientAgeMs >= 8000) {
        stallReason = 'heading_sensor_stall';
      } else if (hasMotionSinceAnchor && (gapSumMs + ongoingGapMs) >= 6000) {
        stallReason = 'sensor_stall';
      }
      if (stallReason) {
        indoorTracker.onMissingSensorCoverage(now, stallReason);
        syncIndoorTrackerToState();
        presentPositionConfirmationUI(stallReason);
        if (state.activeTab === 'play' && !state.quickDrawerOpen) renderUI(undefined, false);
        return;
      }
    }
    // Keep indoor boundary monitoring operational whenever live indoor displacement is tracked,
    // even while audio recovery, introductory completion choices, or menus are open.
    // When position confirmation is required, suspend movement-dependent gameplay and misleading guidance.
    if (isPositionConfirmationRequired() || (state.mode === 'indoor' && state.running && !isIndoorMovementAllowed())) {
      if (state.activeTab === 'play' && !state.quickDrawerOpen) renderUI(undefined, false);
      return;
    }
    let boundaryOutThisTick = false;
    if (state.mode === 'indoor' && state.running) {
      if (indoorDriftLeash) {
        const headingSource = (typeof indoorPdr !== 'undefined' && indoorPdr && indoorPdr.hasGyro) ? 'gyro' : 'compass';
        const curH = Number.isFinite(state.player.heading) ? state.player.heading : 0;
        const prevH = Number.isFinite(state.lastLeashHeadingDeg) ? state.lastLeashHeadingDeg : curH;
        const dTurnRad = (Math.abs(((curH - prevH + 540) % 360) - 180) * Math.PI) / 180;
        state.lastLeashHeadingDeg = curH;
        indoorDriftLeash.onTime(dtSec, { moving: Boolean(now - (state.lastIndoorStepAt || 0) < 2500), headingSource, dTurnRad });
      }
      boundaryOutThisTick = evaluateAndAnnounceBoundary(now, activeR);
      if (isBrowsingMenus() || isAudioRecoveryBlocking() || state.introAwaitingChoice) {
        if (state.activeTab === 'play' && !state.quickDrawerOpen) renderUI(undefined, false);
        return;
      }
    } else if (isBrowsingMenus() || isAudioRecoveryBlocking() || state.introAwaitingChoice) {
      return;
    }
    if (
      state.tutorialStep === 0 &&
      !isPortalDeliveryPending() &&
      !state.activeRiddle &&
      !state.activeMovement &&
      !state.levelBannerOpen &&
      state.pendingRespawns.length === 0 &&
      !state.deferredPortalRespawn
    ) {
      if (state.targets.length > 0 && state.targets.every((tg) => tg.found)) {
        state.emptyHuntElapsedSec = 0;
        if (!spawnParkTargets(false, { keepParkCenter: state.mode === 'indoor' })) {
          return;
        }
      } else if (state.targets.length === 0 && state.running) {
        state.emptyHuntElapsedSec = (state.emptyHuntElapsedSec || 0) + dtSec;
        if (state.emptyHuntElapsedSec >= 2.0) {
          state.emptyHuntElapsedSec = 0;
          if (!spawnParkTargets(false, { keepParkCenter: state.mode === 'indoor' })) {
            return;
          }
        }
      } else {
        state.emptyHuntElapsedSec = 0;
      }
    } else {
      state.emptyHuntElapsedSec = 0;
    }
    const audioReady = !audioCtx || audioCtx.state === 'running';
    const gpsReady = isGpsReady();
    if (state.mode === 'gps' && gpsReady !== state.lastDisplayedReady) {
      state.lastDisplayedReady = gpsReady;
      updateGpsStatusUI();
    }
    if (state.mode === 'gps' && state.running && !gpsReady) {
      silenceDirectionalAudioForGpsLoss();
      if (state.gpsOrigin && !state.gpsUnreliableAnnounced) {
        state.gpsUnreliableAnnounced = true;
        speakSystem(t().msgGpsUnreliableStop, true);
      }
    } else if (state.mode === 'gps' && state.running && gpsReady && state.gpsUnreliableAnnounced && !state.gpsSignalLost) {
      state.gpsUnreliableAnnounced = false;
      updateContinuousSpeechDucking();
      if (!isBrowsingMenus()) {
        const myRecSeq = ++gpsRecoveryAnnounceSeq;
        const rem = getCurrentAdventureObjectiveReminder();
        const recMsg = typeof t().msgGpsRecoveredObjective === 'function' ? t().msgGpsRecoveredObjective(rem) : t().msgGpsRecovered;
        state.boundaryPriorityUntil = Math.max(state.boundaryPriorityUntil || 0, now + 2500);
        const hasRecordedRecoveryClip = Boolean(!chkSrMode.checked && chkSpeech.checked && audioCtx && voiceBus && EMBEDDED_AUDIO.tts && EMBEDDED_AUDIO.tts[`${state.lang}|sys|gps_recovered`]);
        const onRecoveredClipEnd = (hasRecordedRecoveryClip && rem) ? () => {
          if (myRecSeq !== gpsRecoveryAnnounceSeq || !state.running || state.mode !== 'gps' || !isGpsReady() || isBrowsingMenus() || state.activeRiddle || state.activeMovement || chkSrMode.checked) return;
          const liveRem = getCurrentAdventureObjectiveReminder();
          if (liveRem) speakSystem(liveRem, false, null, true);
        } : null;
        speakSystem(recMsg, true, ['gps_recovered'], false, onRecoveredClipEnd);
      }
    }
    const timersActive = state.running && audioReady && gpsReady && !state.activeRiddle && !state.activeMovement && state.tutorialStep === 0
      && !state.settingsOpen && !state.collectionOpen && !state.quickDrawerOpen && !state.levelBannerOpen && !state.callHomeActive && !portalEscortFull;

    // Per-level Respawn Protocol & Catch-Speed Timers (paused during riddles/modals/call-home)
    if (timersActive && !inBeckonSyncTick) {
      for (let i = state.pendingRespawns.length - 1; i >= 0; i--) {
        state.pendingRespawns[i].remainingSec -= dtSec;
        if (state.pendingRespawns[i].remainingSec <= 0) {
          const item = state.pendingRespawns[i];
          const spawnedOk = spawnSingleCreature(item.avoidArchId, item.reason);
          if (spawnedOk) {
            state.pendingRespawns.splice(i, 1);
          } else {
            const nextRetry = (item.retryCount || 0) + 1;
            item.retryCount = nextRetry;
            item.remainingSec = Math.min(8, 1.5 * Math.pow(2, Math.min(nextRetry - 1, 2)));
            const activeLeft = state.targets.filter((tg) => !tg.found).length;
            if (nextRetry >= 3 && activeLeft === 0) {
              state.pendingRespawns = [];
              state.deferredPortalRespawn = null;
              state.emptyHuntElapsedSec = 0;
              if (state.mode === 'indoor') {
                enterIndoorNoValidPlacementRecovery({ clearUnfound: true, fallbackMsg: t().msgNoSafeSpawnRecover || t().msgNoSafeSpawn });
              } else {
                clearTargets();
                state.running = false;
                stopTickLoop();
                btnStart.classList.remove('warn');
                btnStart.classList.add('primary');
                btnAnnounce.disabled = true;
                setLabelWithIcon(btnStart, state.toneStyle === 'explorer' ? t().explorerStartBtn : t().start);
                syncSessionControlRow();
                renderUI(undefined, true);
                if (!isBrowsingMenus()) speakSystem(t().msgNoSafeSpawnRecover || t().msgNoSafeSpawn, true);
              }
              return;
            }
          }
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
          const remSec = getTargetRemainingDeadlineSec(tg, rules);
          const totalLimit = (tg.timeLimitSec || 0) + (rules.latePolicy === 'grace_then_escape' ? (tg.graceSec || 0) : 0);
          if (!tg.warnedHalf && totalLimit > 0 && tg.elapsedSec >= totalLimit * 0.5) {
            tg.warnedHalf = true;
            if (!voice.isBusy() && now >= (state.boundaryPriorityUntil || 0)) playTimerTick(false);
          }
          if (!tg.warnedUrgent && remSec !== null && remSec <= 8 && remSec > 0) {
            tg.warnedUrgent = true;
            playTimerTick(true);
            if (chkAutoAnnounce.checked && !voice.isBusy() && now >= (state.accomplishmentHoldUntil || 0) && now >= (state.boundaryPriorityUntil || 0)) {
              speakSystem(t().msgHurry(tg.arch.names[state.lang], Math.ceil(remSec)), false, ['hurry']);
            }
          }
        }

        if (canEscape && !escapedTarget) {
          const remEscape = getTargetRemainingDeadlineSec(tg, rules);
          if (remEscape !== null && remEscape <= 0) {
            escapedTarget = tg;
          }
        }
      }

      if (escapedTarget) {
        handleCreatureEscape(escapedTarget, rules);
      }
    }

    // Move creatures gently while keeping spread-protocol separation (delegated to engine/audio-world.js)
    if (state.running && gpsReady && !state.activeRiddle && !state.activeMovement && !state.callHomeActive && wanderSpeed > 0) {
      const activeTargets = state.targets.filter((x) => !x.found);
      const protocol = getSpreadProtocol(activeR, Math.max(2, activeTargets.length));
      const useRoomBound = isIndoorRoomActive();
      AudioWorld.stepTargetsWandering(activeTargets, {
        isIndoor: state.mode === 'indoor',
        osmActive: Boolean(state.mode !== 'indoor' && state.osm && state.osm.active && state.osm.mode !== 'off'),
        osm: (state.mode !== 'indoor' && state.osm && state.osm.active && state.osm.mode !== 'off') ? state.osm : null,
        dtSec,
        wanderSpeed,
        repelRadius: protocol.repelRadius,
        maxParkR: state.mode === 'indoor' ? protocol.maxFromCenter : maxParkR,
        homeCenter: state.parkCenter,
        indoorRoom: useRoomBound ? state.indoorRoom : null,
        useCustomBound: state.mode === 'gps' && state.outdoorAreaMode === 'custom' && hasActiveCustomZone(),
        customPoly: hasActiveCustomZone() ? state.customZone.localPoly : null,
        useLinearBound: state.mode === 'gps' && state.outdoorAreaMode === 'linear' && hasActiveLinearRoute(),
        linearLine: hasActiveLinearRoute() ? state.linearRoute.localLine : null,
        useCircleBound: state.mode === 'indoor'
          ? !useRoomBound
          : isOutdoorCircularRadiusActive(),
        safeSpots: state.mode === 'gps' ? [] : state.safeSpots,
        rand,
        isPointSafe
      });
      if (state.mode === 'indoor' && activeTargets.some((tg) => !isPointInsideIndoorPlacementBounds(tg.x, tg.y) || !isPointSafe(tg.x, tg.y, true))) {
        reconcileIndoorTargetsAfterConfigChange();
      }
    }

    const nearest = getNearestUnfound();
    const capR = captureRadius();
    const audioRangeM = state.mode === 'indoor' ? activeR : Math.max(15, getOutdoorSpawnRange().maxM);
    const farThresh = Math.max(capR + 1.5, Math.round(audioRangeM * 0.58));
    const closeThresh = Math.max(capR + (state.mode === 'indoor' ? 0.8 : 3), Math.round(audioRangeM * 0.28));
    const facingNearest = nearest && Math.abs(relativeAngleDeg(nearest.dx, nearest.dy, state.player.heading)) <= 25;
    const linearPassDist = Math.max(25, getOutdoorSpawnRange().maxM * 1.4);

    // SAF-001: Evaluate outdoor boundary safety BEFORE target auto-announcements so boundary warnings take priority on the same tick.
    if (state.mode !== 'indoor' && state.running && gpsReady && !state.activeRiddle && !isBrowsingMenus()) {
      boundaryOutThisTick = evaluateAndAnnounceBoundary(now, activeR);
    }

    const activeUnfoundCount = state.targets.reduce((n, x) => n + (x && !x.found ? 1 : 0), 0);
    for (const tg of state.targets) {
      if (tg.found) continue;
      if (!tg.panner && audioCtx) tg.panner = new HeadShadowPanner(audioCtx, sfxBus, reverbBus);

      let dx = tg.x - state.player.x;
      let dy = tg.y - state.player.y;
      let dist = Math.hypot(dx, dy);
      let relDeg = relativeAngleDeg(dx, dy, state.player.heading);

      // In Linear / Trail Mode, debounced behind-player hop (delegated to engine/audio-world.js)
      if (AudioWorld.evaluateBehindPlayerHop(tg, {
        enabled: state.running && gpsReady && state.mode === 'gps' && state.outdoorAreaMode === 'linear' && state.tutorialStep === 0 && !state.activeRiddle && !state.activeMovement && !state.callHomeActive,
        dist,
        relDeg,
        linearPassDist,
        nowMs: now
      })) {
        const others = state.targets.filter((o) => !o.found && o !== tg);
        const nextPos = pickOutdoorPosition({ x: state.player.x, y: state.player.y }, others);
        if (nextPos) {
          const nextDx = nextPos.x - state.player.x;
          const nextDy = nextPos.y - state.player.y;
          const nextRel = relativeAngleDeg(nextDx, nextDy, state.player.heading);
          const movedDist = Math.hypot(nextPos.x - tg.x, nextPos.y - tg.y);
          if (Math.abs(nextRel) <= 125 && movedDist >= 3) {
            tg.x = nextPos.x;
            tg.y = nextPos.y;
            tg.announcedFar = false;
            tg.announcedClose = false;
            tg.announcedNear = false;
            tg.lastAutoAnnounceAt = now;
            dx = nextDx;
            dy = nextDy;
            dist = Math.hypot(dx, dy);
            relDeg = nextRel;
            if (tg.panner && audioCtx) {
              tg.panner.update(dist, relDeg, audioRangeM, chkHeadShadow.checked, state.mode === 'indoor');
              playRespawnChime(tg.panner.input);
            }
            recordDiag('respawn', `linear-hop ${tg.arch.id} dist=${dist.toFixed(1)}m`);
            addLog(t().msgLinearAutoAhead(tg.arch.names[state.lang]));
          }
        }
      } else if (state.running && gpsReady && state.mode === 'gps' && state.outdoorAreaMode === 'area' && state.tutorialStep === 0 && !state.activeRiddle && !state.activeMovement && !state.callHomeActive) {
        // In Outdoor Area Mode, relocate stranded creatures into the player's current spawn ring if they drift far away
        const areaHopDist = Math.max(45, getOutdoorSpawnRange().maxM * 1.5);
        if (dist > areaHopDist) {
          if (!tg._areaFarSince) tg._areaFarSince = now;
          if (now - tg._areaFarSince >= 4000) {
            tg._areaFarSince = 0;
            const others = state.targets.filter((o) => !o.found && o !== tg);
            const nextPos = pickOutdoorPosition({ x: state.player.x, y: state.player.y }, others);
            if (nextPos) {
              const nextDx = nextPos.x - state.player.x;
              const nextDy = nextPos.y - state.player.y;
              tg.x = nextPos.x;
              tg.y = nextPos.y;
              tg.announcedFar = false;
              tg.announcedClose = false;
              tg.announcedNear = false;
              tg.lastAutoAnnounceAt = now;
              dx = nextDx;
              dy = nextDy;
              dist = Math.hypot(dx, dy);
              relDeg = relativeAngleDeg(dx, dy, state.player.heading);
              if (tg.panner && audioCtx) {
                tg.panner.update(dist, relDeg, audioRangeM, chkHeadShadow.checked, state.mode === 'indoor');
                playRespawnChime(tg.panner.input);
              }
              recordDiag('respawn', `area-hop ${tg.arch.id} newDist=${dist.toFixed(1)}m`);
              addLog(t().msgLinearAutoAhead(tg.arch.names[state.lang]));
            }
          }
        } else {
          tg._areaFarSince = 0;
        }
      }

      if (tg.panner) tg.panner.update(dist, relDeg, audioRangeM, chkHeadShadow.checked, state.mode === 'indoor');

      // Reset arrival announcement if player walked far away (supports dropped waypoints)
      if (tg.announcedNear && dist > capR + (state.mode === 'indoor' ? 1.5 : 4)) {
        tg.announcedNear = false;
      }
      // Subtle distance-reactive "almost there!" 3D sparkle when nearing catch range
      if (tg.playedNearChirp && dist > capR * 2.2) {
        tg.playedNearChirp = false;
      } else if (state.running && gpsReady && !state.activeRiddle && !state.activeMovement && !state.callHomeActive && (state.tutorialStep === 0 || state.tutorialStep === 3) && tg.panner && audioCtx && dist <= capR * 1.45 && dist > capR && !tg.playedNearChirp) {
        tg.playedNearChirp = true;
        playNearExcitementChirp(tg.panner.input, isVoiceSpeaking() ? 0.25 : 1.0);
      }

      const sfxBufForInterval = getCreatureSfxBuffer(tg.arch);
      const minClipIntervalMs = (sfxBufForInterval && Number.isFinite(sfxBufForInterval.duration) && sfxBufForInterval.duration > 0)
        ? Math.round(sfxBufForInterval.duration * 1000) + 250
        : 0;
      const dynamicInterval = Math.max(
        AudioWorld.computeDynamicCallInterval(tg.arch.intervalMs, dist, audioRangeM, state.mode === 'indoor'),
        minClipIntervalMs
      );
      const sinceAnyCallMs = now - (state.lastAnyCreatureCallAt || 0);
      const callStaggerReady = activeUnfoundCount < 3 || sinceAnyCallMs >= 850 || (now - tg.lastPlayedAt >= dynamicInterval + 1400);

      if (state.running && gpsReady && !state.activeRiddle && !state.activeMovement && !state.callHomeActive && audioCtx && now - tg.lastPlayedAt >= dynamicInterval && callStaggerReady) {
        if (audioCtx.state !== 'running') {
          if ((audioCtx.state === 'interrupted' || audioCtx.state === 'closed') && (audioResumeRejectedUntilGesture || audioResumeRejectCount > 0) && !isBrowsingMenus()) {
            showAudioRecoveryBanner();
          } else {
            safeResumeAudioContext(false);
          }
        } else if (!sfxLoadInFlight) {
          tg.lastPlayedAt = now;
          state.lastAnyCreatureCallAt = now;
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

      const isNearestTarget = Boolean(nearest && nearest.target === tg);
      const boundaryPriorityActive = now < (state.boundaryPriorityUntil || 0);
      const accomplishmentHoldActive = now < (state.accomplishmentHoldUntil || 0);
      const srAutoBusy = Boolean(chkSrMode && chkSrMode.checked && now < (state.srBusyUntilMs || 0));
      if (!inBeckonSyncTick && !boundaryOutThisTick && isNearestTarget && state.running && gpsReady && state.activeTab === 'play' && !state.quickDrawerOpen && !state.activeRiddle && !state.activeMovement && !state.callHomeActive && !portalEscortFull && !boundaryPriorityActive && !accomplishmentHoldActive && !voice.isBusy() && !srAutoBusy && state.tutorialStep === 0 && chkAutoAnnounce.checked) {
        const name = tg.arch.names[state.lang];
        const dirText = directionPhrase(relDeg);
        const dirKey = directionSysKey(relDeg);
        const distText = distancePhrase(dist);
        const distKey = distanceSysKey(dist);
        const sinceLastAnnounceMs = now - (tg.lastAutoAnnounceAt || 0);
        const gpsMode = state.mode === 'gps';
        const liveCueOpts = {
          shouldAbort: () => Boolean(tg.found || !state.running || state.activeRiddle || state.activeMovement || state.callHomeActive),
          resolveKey: (idx, origKey) => {
            if (idx !== 1 && idx !== 2) return origKey;
            const ldx = tg.x - state.player.x;
            const ldy = tg.y - state.player.y;
            if (idx === 1) return directionSysKey(relativeAngleDeg(ldx, ldy, state.player.heading));
            return distanceSysKey(Math.hypot(ldx, ldy));
          }
        };
        if (dist <= capR && !tg.announcedNear && (sinceLastAnnounceMs >= (gpsMode ? 1800 : 1200) || dist <= capR * 0.75)) {
          tg.announcedNear = true;
          tg.lastAutoAnnounceAt = now;
          haptic([25, 40, 25]);
          speakSystem(t().msgNearPrompt(name), true, ['near']);
        } else if (dist <= closeThresh && dist > capR && !tg.announcedClose && sinceLastAnnounceMs >= (gpsMode ? 2500 : 1500)) {
          tg.announcedClose = true;
          tg.lastAutoAnnounceAt = now;
          speakSystem(t().msgDistClose(name, dirText, distText), false, [`name_${tg.arch.id}`, dirKey, distKey], false, null, liveCueOpts);
        } else if (dist <= farThresh && dist > closeThresh && !tg.announcedFar && sinceLastAnnounceMs >= (gpsMode ? 2500 : 1500)) {
          tg.announcedFar = true;
          tg.lastAutoAnnounceAt = now;
          speakSystem(t().msgDistFar(name, dirText, distText), false, [`name_${tg.arch.id}`, dirKey, distKey], false, null, liveCueOpts);
        }
      }
    }

    // Home-base audio anchor + Call-Home Beacon + Play-boundary safety cue
    if (state.running && gpsReady && !state.activeRiddle && !state.activeMovement && audioCtx) {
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

      // Optional gentle ambient meadow breeze (off by default, ducks cleanly during speech)
      if (chkAmbientBreeze && chkAmbientBreeze.checked && now - (state.lastAmbientBreezeAt || 0) >= 3400) {
        state.lastAmbientBreezeAt = now;
        playAmbientBreezePulse(homeBeaconDuck);
      }

      // Fairytale Portal arrival detection, boundary warnings, and linear trail guidance pause while browsing menus or when GPS is unreliable
      if (!isBrowsingMenus() && gpsReady) {
        if (isHomePortalActive() && state.carriedCreatures.length > 0 && !(state.mode === 'gps' && state.gpsRecoveryAwaitingFollowup)) {
          const pRad = portalRadiusM();
          const anyFromOutside = state.carriedCreatures.some((c) => (c.caughtDistFromHome || 0) > pRad * 0.85);
          if (homeDist <= pRad && anyFromOutside) {
            deliverCarriedToPortal({ silentFocus: true });
          } else if (homeDist <= pRad * 1.45 && homeDist > pRad && !state.portalAnnouncedNear && anyFromOutside && !voice.isBusy() && now >= (state.boundaryPriorityUntil || 0) && now >= (state.accomplishmentHoldUntil || 0)) {
            state.portalAnnouncedNear = true;
            haptic([25, 35, 25]);
            playPortalVoice('near', t().msgPortalNear, t().explorerMsgNear, null, true);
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
            playBoundaryRustle();
            haptic([40, 60, 40]);
            const dispatched = speakSystem(t().msgLinearOffTrail(Math.round(guide.offTrail.distM), directionPhrase(guide.offTrail.backRelDeg)), true, ['off_trail', directionSysKey(guide.offTrail.backRelDeg)]);
            if (dispatched !== false) state.lastBoundaryWarnAt = now;
          } else if (guide.endpointReached) {
            playLinearEndChime();
            haptic([35, 50, 35]);
            const dispatched = speakSystem(t().msgLinearEndReached(lr.activeRoute.name), true, ['route_end']);
            if (dispatched !== false) {
              lr.lastEndpointReached = guide.endpointReached;
              lr.lastEndAnnouncedAt = now;
              lr.announcedTurnKeys = {};
            }
          } else if (guide.upcomingTurn && now >= (state.accomplishmentHoldUntil || 0) && now >= (state.boundaryPriorityUntil || 0)) {
            if (!lr.announcedTurnKeys) lr.announcedTurnKeys = {};
            lr.announcedTurnKeys[guide.upcomingTurn.tKey] = true;
            lr.lastTurnCueAt = now;
            playLinearTurnAheadChime(guide.upcomingTurn.isRight);
            haptic(25);
            speakSystem(t().msgLinearTurnAhead(guide.upcomingTurn.isRight), false, [guide.upcomingTurn.isRight ? 'turn_right_ahead' : 'turn_left_ahead']);
          }
        }
      }
    }

    // Tutorial automatic step progression (never strands player if they walk straight up to the creature!)
    if (state.running && gpsReady && !(state.mode === 'gps' && state.gpsRecoveryAwaitingFollowup) && !isBrowsingMenus() && nearest && state.tutorialStep > 0) {
      const absRel = Math.abs(relativeAngleDeg(nearest.dx, nearest.dy, state.player.heading));
      if (nearest.dist <= capR && state.tutorialStep < 4) {
        clearPendingTutorialAction();
        setTutorialStep(4);
      } else if (state.tutorialStep === 1 && absRel <= 28) {
        playAlignmentChime();
        setTutorialStep(2);
      } else if (state.tutorialStep === 2 && state.tutorialStartDist > 0 && nearest.dist <= state.tutorialStartDist - 0.75) {
        clearPendingTutorialAction();
        setTutorialStep(3);
      }
    }

    // Named character first-discovery reaction (low priority: never interrupts active speech, riddles, or movement)
    if (state.running && gpsReady && !isBrowsingMenus() && state.tutorialStep === 0 && nearest && nearest.dist > capR + 0.5 && nearest.dist <= 3.5 && !nearest.target._discReacted && !isPortalDeliveryPending() && !state.activeRiddle && !state.activeMovement) {
      if (playCharacterReaction(nearest.target.arch.id, 'discovery', { target: nearest.target })) {
        nearest.target._discReacted = true;
      }
    }

    const alignDest = getActiveNavigationDestination();
    if (state.running && gpsReady && audioReady && !state.activeRiddle && !state.activeMovement && chkFocusSparkle.checked && alignDest && alignDest.dist > alignDest.captureR) {
      const absRel = Math.abs(relativeAngleDeg(alignDest.dx, alignDest.dy, state.player.heading));
      if (absRel <= 15 && now - state.lastAlignChimeAt > 2600 && !voice.isBusy() && now >= (state.boundaryPriorityUntil || 0)) {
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
    // Never live-mutate #indoorSensorStatus from background sensors while Quick Settings or Settings is open
    // (even when paused and even if Screen Reader Mode is unchecked, to keep VoiceOver / TalkBack focus rock-solid).
    if (!force && (isBrowsingMenus() || now - lastSensorStatusAt < 400)) return;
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

  let lastSafetyHtml = '';
  let lastLangUiKey = '';
  const _langElCache = new Map();
  function _getLangEl(id) {
    let el = _langElCache.get(id);
    if (!el) {
      el = $(id);
      if (el) _langElCache.set(id, el);
    }
    return el;
  }

  function applyLanguage(opts = {}) {
    if (opts && opts.langChanged) {
      clearTtsBuffers();
      pruneInactiveWebAudioLangs(state.lang);
    }
    const L = t();
    const help = HELP_CONTENT[state.lang];
    const setTxt = (id, val) => { const el = _getLangEl(id); if (el && val !== undefined) setTextIfChanged(el, val); };
    const setRich = (id, val) => { const el = _getLangEl(id); if (el && val !== undefined) setLabelWithIcon(el, val); };
    const setAria = (id, val) => { const el = _getLangEl(id); if (el && val !== undefined) setAttrIfChanged(el, 'aria-label', val); };
    if (document.documentElement.lang !== state.lang) document.documentElement.lang = state.lang;
    if (document.title !== L.title) document.title = L.title;
    const isExp = state.toneStyle === 'explorer';
    setTxt('uiTitle', L.title);
    setTxt('uiSubtitle', isExp ? L.explorerSubtitle : L.subtitle);
    if (tabPlay) { setLabelWithIcon(tabPlay, L.tabPlay); setAttrIfChanged(tabPlay, 'aria-label', stripTrailingIcon(L.tabPlay)); }
    if (tabCollection) { setLabelWithIcon(tabCollection, L.tabCollection); setAttrIfChanged(tabCollection, 'aria-label', stripTrailingIcon(L.tabCollection)); }
    if (tabSettings) { setLabelWithIcon(tabSettings, L.tabSettings); setAttrIfChanged(tabSettings, 'aria-label', stripTrailingIcon(L.tabSettings)); }
    setAria('modeRadioGroup', L.modeBarAria);
    setTxt('lblModeChkIndoor', L.modeChkIndoor);
    setTxt('lblModeChkOutdoor', L.modeChkOutdoor);
    setTxt('lblQuickSettingsBtn', L.quickSettingsBtn);
    setAria('quickSettingsDrawer', L.quickDrawerAria);
    setLabelWithIcon(btnCloseQuickSettings, L.quickCloseBtn);
    if (btnCloseQuickSettingsBottom) setTextIfChanged(btnCloseQuickSettingsBottom, L.quickDoneBtn);
    syncWelcomeCard();
    syncModalIsolation();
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
      const sel = $(selId);
      if (sel && sel.options) {
        for (let i = 0; i < sel.options.length; i++) {
          const opt = sel.options[i];
          if (opt && catLabels[opt.value]) opt.textContent = catLabels[opt.value];
        }
      }
    });
    setTxt('btnLearnToPlay', L.openPracticeHubBtn || L.learnToPlayBtn);
    setTxt('btnNavLearn', L.learnToPlayBtn);
    if ($('optStrideUnder6') && L.optStrideUnder6) setTextIfChanged($('optStrideUnder6'), L.optStrideUnder6);
    setTxt('btnWelcomePlayNow', L.welcomePlayNowBtn);
    setTxt('sumWelcomeOptions', L.welcomeMoreOptionsSummary);
    setTxt('btnRestartHunt', L.restartHuntBtn);
    setTxt('btnExitHunt', L.exitHuntBtn);
    setTxt('audioRecoveryTitle', L.audioRecoveryTitle);
    setTxt('audioRecoveryDesc', L.audioRecoveryDesc);
    setTxt('btnAudioRecoveryRetry', L.audioRecoveryRetryBtn);
    setTxt('btnAudioRecoveryRestart', L.restartHuntBtn);
    setTxt('btnAudioRecoveryExit', L.exitHuntBtn);
    setTxt('posRecoveryTitle', L.posRecoveryTitle);
    setTxt('posRecoveryDesc', getPosRecoveryDesc(L));
    const sb = $('storageStatusBanner');
    if (sb && !sb.classList.contains('hidden') && L.msgStorageSessionOnly) {
      setTextIfChanged(sb, L.msgStorageSessionOnly);
    }
    setTxt('btnPosRecoveryStationary', L.posRecoveryStationaryBtn);
    setTxt('btnPosRecoveryRecenter', L.posRecoveryRecenterBtn);
    if (introNextActionCard && !introNextActionCard.classList.contains('hidden')) {
      const introArch = getCreatureById((state.introHunt && state.introHunt.creatureId) || 'cricket');
      const introName = introArch && introArch.names ? (introArch.names[state.lang] || introArch.names.en) : '';
      if (introNextTitle && typeof L.introNextTitle === 'function') setTextIfChanged(introNextTitle, L.introNextTitle(introName));
      if (introNextDesc && typeof L.introNextDesc === 'function') setTextIfChanged(introNextDesc, L.introNextDesc(introName));
    }
    setTxt('btnIntroNextHunt', L.introNextHuntBtn);
    setTxt('btnIntroOpenCollection', stripTrailingIcon(L.tabCollection));
    setTxt('btnWhatDidIHear', L.whatDidIHearBtn);
    if (typeof syncLearningLabels === 'function') syncLearningLabels();
    updateAgeProfileSummary();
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
    syncQuickDrawerMode();
    updateIndoorSensorStatus(true);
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
    if (btnOpenIndoorQuick) setTextIfChanged(btnOpenIndoorQuick, L.btnOpenIndoorQuick);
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
    if ($('btnOfflinePrepare') && L.learning && L.learning.offlinePrepareBtn) {
      setTextIfChanged($('btnOfflinePrepare'), L.learning.offlinePrepareBtn);
    }
    setTxt('grpAppUpdates', L.grpAppUpdates);
    setTxt('lblCleanUpdateHint', L.lblCleanUpdateHint);
    if (btnCleanUpdate) setTextIfChanged(btnCleanUpdate, L.cleanUpdateBtn);
    setTxt('lblOutdoorSetupHint', L.lblOutdoorSetupHint);
    if (btnOpenOutdoorQuick) setTextIfChanged(btnOpenOutdoorQuick, L.btnOpenOutdoorQuick);
    setTxt('lblSavedDrillsGroup', L.lblSavedDrillsGroup);
    if (btnCopyDiag) setTextIfChanged(btnCopyDiag, L.copyDiagBtn);
    setTxt('lblBugReportNote', L.reportNoteLabel);
    if (bugReportNoteInput && L.reportNotePlaceholder) bugReportNoteInput.placeholder = L.reportNotePlaceholder;
    if (btnSendReport) setTextIfChanged(btnSendReport, L.sendReportBtn);
    if (typeof updateBetaBannerLabel === 'function') updateBetaBannerLabel();
    else setTxt('betaBannerSummary', L.betaBannerSummary);
    setTxt('betaBannerHint', L.betaBannerHint);
    setTxt('lblBetaReportNote', L.reportNoteLabel);
    if (betaReportNoteInput && L.reportNotePlaceholder) betaReportNoteInput.placeholder = L.reportNotePlaceholder;
    if (btnBetaSendReport) setTextIfChanged(btnBetaSendReport, L.sendReportBtn);
    setRich('collectionHeading', isExp ? L.explorerCollectionTitle : L.collectionTitle);
    setTxt('storybookHeading', isExp ? L.explorerStorybookHeading : L.storybookHeading);
    setTxt('collectionCreaturesHeading', isExp ? L.explorerCreaturesHeading : L.collectionCreaturesHeading);
    if (btnFairytaleChorus) {
      const chorusIdleLbl = isExp ? L.explorerChorusBtn : L.btnFairytaleChorus;
      setLabelWithIcon(btnFairytaleChorus, state.collectionChorusPlaying ? L.btnStopChorus : chorusIdleLbl);
    }
    setLabelWithIcon(btnSaveRoute, L.saveRouteBtn);
    setTxt('lblHomeAnchor', L.homeAnchorOpt);
    setTxt('lblAmbientBreeze', L.ambientBreezeOpt);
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
    if (btnDeliverPortal) setLabelWithIcon(btnDeliverPortal, isExp ? L.explorerPortalDeliverBtn : (L.portalBannerDeliverBtn || L.portalDeliverBtn));
    if (indoorBoundaryBanner && L.indoorBoundaryBannerAria) setAttrIfChanged(indoorBoundaryBanner, 'aria-label', L.indoorBoundaryBannerAria);
    if (indoorBoundaryTitle && L.indoorBoundaryTitle) setTextIfChanged(indoorBoundaryTitle, L.indoorBoundaryTitle);
    if (btnResetCenterNow && L.resetCenterNowBtn) setTextIfChanged(btnResetCenterNow, L.resetCenterNowBtn);
    if (typeof syncStartPromptCard === 'function') syncStartPromptCard();
    if (typeof syncIndoorRoomUI === 'function') syncIndoorRoomUI({ refreshList: true });
    if (typeof syncStrideCalUI === 'function') syncStrideCalUI();
    setTxt('lblCalmMode', L.calmModeOpt);
    setTxt('lblFocusDuck', L.focusDuckOpt);
    setTxt('lblHighContrast', L.highContrastOpt);
    setTxt('lblCviFocus', L.cviFocusOpt);
    setAria('cviFocusCard', L.cviFocusAria);
    if (btnCviHint) setTextIfChanged(btnCviHint, stripTrailingIcon(L.announceBtn));
    if (btnCviAction && !state.running) setTextIfChanged(btnCviAction, stripTrailingIcon(L.allFoundBtn));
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
    setTxt('lblHomeLang', L.langGroup);
    if (langSelect) setValIfChanged(langSelect, state.lang);
    if (homeLangSelect) setValIfChanged(homeLangSelect, state.lang);
    setTxt('lblRadiusGroup', L.radiusGroup);
    setTxt('lblRadiusHint', L.radiusHint);
    setTxt('lblRulesGroup', L.rulesGroup);
    setTxt('lblRulesIntro', L.rulesIntro);
    setLabelWithIcon(btnResetScore, L.resetScoreBtn);
    const uiSafetyEl = _getLangEl('uiSafety');
    if (uiSafetyEl && L.safety !== lastSafetyHtml) {
      lastSafetyHtml = L.safety;
      uiSafetyEl.innerHTML = L.safety;
    }
    const hasResumableWork = Boolean(
      state.targets.some((tg) => !tg.found) ||
      state.carriedCreatures.length > 0 ||
      state.pendingRespawns.length > 0 ||
      state.deferredPortalRespawn
    );
    const showResumeBtn = Boolean(state.hasStartedOnce && state.sessionConfigured && hasResumableWork);
    setLabelWithIcon(btnStart, state.running ? L.pause : (showResumeBtn ? L.resume : (isExp ? L.explorerStartBtn : L.start)));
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
        else if (opt.value === 'raudavatn') setTextIfChanged(opt, L.presetRaudavatn);
        else if (opt.value === 'oskjuhlid') setTextIfChanged(opt, L.presetOskjuhlid);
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
    const encPauseLbl = state.running ? L.pause : L.resume;
    if (btnRiddlePause) setLabelWithIcon(btnRiddlePause, encPauseLbl);
    if (btnMovementPause) setLabelWithIcon(btnMovementPause, encPauseLbl);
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
    if ($('btnWelcomeHearStory') && L.storyUi && L.storyUi.btnHearIntro) {
      setTextIfChanged($('btnWelcomeHearStory'), L.storyUi.btnHearIntro);
    }
    if (typeof syncStoryPlayerLocale === 'function') syncStoryPlayerLocale(Boolean(opts && opts.langChanged));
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
    if (spawnMinInput) {
      setAttrIfChanged(spawnMinInput, 'aria-valuetext', `${state.outdoorSpawnMinM} m`);
    }
    if (spawnMaxInput) {
      const maxTxt = state.outdoorSpawnMaxM > 0 ? `${state.outdoorSpawnMaxM} m` : `${t().spawnExactShort || 'Exact'} (${state.outdoorSpawnMinM} m)`;
      setAttrIfChanged(spawnMaxInput, 'aria-valuetext', maxTxt);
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
      if (!isGpsReady()) {
        return `${L.modeGps} (${L.modeGpsWaiting || 'Waiting for GPS'})`;
      }
      return (state.gpsAccuracy !== null && Number.isFinite(state.gpsAccuracy))
        ? `${L.modeGps} (±${Math.round(state.gpsAccuracy)}m)`
        : L.modeGps;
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

    // Keep radar smooth (~10 Hz) when visible, and throttle non-critical DOM text updates to ~3.5 Hz for VoiceOver stability,
    // while ALWAYS updating button enabled/disabled transitions immediately on catch-range entry/exit!
    if ((state.showRadar || state.radarPeekActive) && state.activeTab === 'play' && (force || !state.lastRadarDrawAt || now - state.lastRadarDrawAt >= 100)) {
      state.lastRadarDrawAt = now;
      drawRadar(nearest);
    }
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
    const showIndoorBoundaryBanner = !showCviCard && state.mode === 'indoor' && state.running && state.tutorialStep === 0 && !state.activeRiddle && !state.activeMovement && isPlayerOutsideIndoorBounds();
    const boundaryBannerVisChanged = Boolean(indoorBoundaryBanner && indoorBoundaryBanner.classList.contains('hidden') === showIndoorBoundaryBanner);
    if (boundaryBannerVisChanged) {
      const hadBoundaryFocus = !showIndoorBoundaryBanner && isFocusInside(indoorBoundaryBanner);
      indoorBoundaryBanner.classList.toggle('hidden', !showIndoorBoundaryBanner);
      if (hadBoundaryFocus) restorePlayFocus();
    }

    const nextInteractUnavailable = portalEscortFull
      ? (!state.running || !!state.activeRiddle || !!state.activeMovement)
      : (!nearest || !state.running || nearest.dist > capR || !!state.activeRiddle || !!state.activeMovement);
    // Keep #btnInteract focusable (aria-disabled instead of native disabled) when a creature moves out of reach during active play so screen-reader focus is never dropped to <body>.
    const nextInteractNativeDisabled = portalEscortFull
      ? (!state.running || !!state.activeRiddle || !!state.activeMovement)
      : (!nearest || !state.running || !!state.activeRiddle || !!state.activeMovement);
    const nextInteractAriaDisabled = (!nextInteractNativeDisabled && nextInteractUnavailable) ? 'true' : 'false';
    const interactStateChanged = Boolean(btnInteract && (btnInteract.disabled !== nextInteractNativeDisabled || btnInteract.getAttribute('aria-disabled') !== nextInteractAriaDisabled));
    if (interactStateChanged) {
      btnInteract.disabled = nextInteractNativeDisabled;
      if (nextInteractAriaDisabled === 'true') btnInteract.setAttribute('aria-disabled', 'true');
      else btnInteract.removeAttribute('aria-disabled');
    }
    const cviVisChanged = Boolean(cviFocusCard && cviFocusCard.classList.contains('hidden') === showCviCard);
    if (cviVisChanged) {
      const hadCviFocus = !showCviCard && isFocusInside(cviFocusCard);
      const hadMainFocus = showCviCard && isFocusInside(mainPlayCard);
      cviFocusCard.classList.toggle('hidden', !showCviCard);
      if (mainPlayCard) mainPlayCard.classList.toggle('hidden', showCviCard);
      if (typeof applyDisplayVisibility === 'function') applyDisplayVisibility();
      if (hadCviFocus || hadMainFocus) restorePlayFocus();
    } else if (mainPlayCard && mainPlayCard.classList.contains('hidden') !== showCviCard) {
      mainPlayCard.classList.toggle('hidden', showCviCard);
    }
    if (betaBannerWrap) {
      const hideBeta = Boolean(state.running);
      if (betaBannerWrap.classList.contains('hidden') !== hideBeta) {
        if (hideBeta && betaReportBanner) betaReportBanner.open = false;
        betaBannerWrap.classList.toggle('hidden', hideBeta);
      }
    }
    if (showCviCard) {
      if (btnCviHint && btnCviHint.disabled !== !state.running) btnCviHint.disabled = !state.running;
      if (btnCviAction) {
        if (btnCviAction.disabled !== nextInteractNativeDisabled) btnCviAction.disabled = nextInteractNativeDisabled;
        if (nextInteractAriaDisabled === 'true') {
          if (btnCviAction.getAttribute('aria-disabled') !== 'true') btnCviAction.setAttribute('aria-disabled', 'true');
        } else if (btnCviAction.hasAttribute('aria-disabled')) {
          btnCviAction.removeAttribute('aria-disabled');
        }
      }
    }
    const beckonMaxR = (state.mode === 'indoor' && isIndoorRoomActive())
      ? Math.max(3.5, Math.hypot(state.indoorRoom.widthM, state.indoorRoom.lengthM))
      : Math.max(3.5, activeR * 1.9);
    const beckonBlockedCommon = !nearest || !state.running || isAudioRecoveryBlocking() || state.introAwaitingChoice || (state.mode === 'gps' && !isGpsReady()) || (state.mode === 'indoor' && isPositionConfirmationRequired()) || nearest.dist > beckonMaxR || !!state.activeRiddle || !!state.activeMovement || portalEscortFull;
    const beckonSoftDisabled = !beckonBlockedCommon && nearest.dist <= capR;
    if (btnBeckon) {
      if (btnBeckon.disabled !== beckonBlockedCommon) btnBeckon.disabled = beckonBlockedCommon;
      if (beckonSoftDisabled) {
        if (btnBeckon.getAttribute('aria-disabled') !== 'true') btnBeckon.setAttribute('aria-disabled', 'true');
      } else if (btnBeckon.hasAttribute('aria-disabled')) {
        btnBeckon.removeAttribute('aria-disabled');
      }
    }
    if (!force && !interactStateChanged && !portalBannerVisChanged && !boundaryBannerVisChanged && !cviVisChanged && now - state.lastUiRenderAt < 280) return;
    state.lastUiRenderAt = now;

    if (showCviCard) {
      const isExp = state.toneStyle === 'explorer';
      if (btnCviHint) setTextIfChanged(btnCviHint, stripTrailingIcon(L.announceBtn));
      if (btnCviAction) {
        const actLbl = portalEscortFull
          ? stripTrailingIcon(isExp ? L.explorerPortalDeliverBtn : L.portalDeliverBtn)
          : (nearest
            ? stripTrailingIcon(nearest.dist <= capR ? L.interactReady(nearest.target.arch.names[state.lang]) : L.interactFar(Math.round(nearest.dist)))
            : stripTrailingIcon(L.allFoundBtn));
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
      const portalSub = (isExp && typeof L.explorerPortalBannerSub === 'function')
        ? L.explorerPortalBannerSub(carriedNames, distancePhrase(homeDist), directionPhrase(homeRel))
        : L.portalBannerSub(carriedNames, distancePhrase(homeDist), directionPhrase(homeRel));
      setTextIfChanged(portalBannerSub, portalSub);
      if (btnDeliverPortal) setLabelWithIcon(btnDeliverPortal, isExp ? L.explorerPortalDeliverBtn : (L.portalBannerDeliverBtn || L.portalDeliverBtn));
    }
    if (indoorBoundaryBanner && showIndoorBoundaryBanner) {
      const homeRel = relativeAngleDeg(homeDx, homeDy, state.player.heading);
      if (indoorBoundaryTitle && L.indoorBoundaryTitle) setTextIfChanged(indoorBoundaryTitle, L.indoorBoundaryTitle);
      if (indoorBoundarySub && L.indoorBoundarySub) setTextIfChanged(indoorBoundarySub, L.indoorBoundarySub(directionPhrase(homeRel)));
      if (btnResetCenterNow && L.resetCenterNowBtn) setTextIfChanged(btnResetCenterNow, L.resetCenterNowBtn);
    }
    if (force) {
      if (typeof syncStartPromptCard === 'function') syncStartPromptCard();
      if (typeof syncIndoorRoomUI === 'function') syncIndoorRoomUI();
      if (typeof syncStrideCalUI === 'function') syncStrideCalUI();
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
        const nextW = `${Math.round((inCrown / 3) * 100)}%`;
        if (hudProgressFill.style.width !== nextW) hudProgressFill.style.width = nextW;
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
        const nextW = `${Math.max(0, Math.min(100, avgEffPct))}%`;
        if (hudProgressFill.style.width !== nextW) hudProgressFill.style.width = nextW;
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
        const nextW = `${pct}%`;
        if (hudProgressFill.style.width !== nextW) hudProgressFill.style.width = nextW;
      }

      const nextRuleCls = (now < state.hudFlashUntil && state.hudFlashText)
        ? `level-rule-line ${state.hudFlashType || 'flash'}`
        : 'level-rule-line';
      if (hudRuleLine.className !== nextRuleCls) hudRuleLine.className = nextRuleCls;
      if (now < state.hudFlashUntil && state.hudFlashText) {
        setTextIfChanged(hudRuleLine, state.hudFlashText);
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

    const callHomeCls = Boolean(state.callHomeActive);
    setLabelWithIcon(btnCallHome, callHomeCls ? L.callHomeActiveBtn : L.callHomeBtn);
    if (btnCallHome.classList.contains('active') !== callHomeCls) btnCallHome.classList.toggle('active', callHomeCls);
    if (btnCviCallHome) {
      setLabelWithIcon(btnCviCallHome, callHomeCls ? L.callHomeActiveBtn : L.callHomeBtn);
      if (btnCviCallHome.classList.contains('active') !== callHomeCls) btnCviCallHome.classList.toggle('active', callHomeCls);
    }

    if (portalEscortFull) {
      const isExp = state.toneStyle === 'explorer';
      if (btnAnnounce) {
        const annLbl = (isExp && L.explorerPortalAnnounceBtn) ? L.explorerPortalAnnounceBtn : L.portalAnnounceBtn;
        setLabelWithIcon(btnAnnounce, annLbl);
      }
      if (btnInteract) {
        const dis = !state.running || !!state.activeRiddle || !!state.activeMovement;
        if (btnInteract.disabled !== dis) btnInteract.disabled = dis;
        const deliverLbl = (isExp && L.explorerPortalDeliverBtn) ? L.explorerPortalDeliverBtn : L.portalDeliverBtn;
        const walkLbl = (isExp && typeof L.explorerPortalInteractWalkBtn === 'function')
          ? L.explorerPortalInteractWalkBtn(distancePhrase(homeDist))
          : L.portalInteractWalkBtn(distancePhrase(homeDist));
        setLabelWithIcon(btnInteract, atPortal ? deliverLbl : walkLbl);
      }
    } else {
      if (btnAnnounce) setLabelWithIcon(btnAnnounce, L.announceBtn);
    }

    if (!portalEscortFull && state.mode === 'gps' && !isGpsReady()) {
      const waitTxt = L.modeGpsWaiting || 'Waiting for GPS';
      if (state.showStats || force) {
        setTextIfChanged(statNearest, waitTxt);
      }
      if (!btnInteract.disabled) btnInteract.disabled = true;
      if (btnInteract.hasAttribute('aria-disabled')) btnInteract.removeAttribute('aria-disabled');
      setTextIfChanged(btnInteract, waitTxt);
    } else if (!portalEscortFull && nearest) {
      const rel = relativeAngleDeg(nearest.dx, nearest.dy, state.player.heading);
      const clock = clockFaceFromRelDeg(rel);
      const name = nearest.target.arch.names[state.lang];
      const distStr = state.mode === 'indoor' ? nearest.dist.toFixed(1) : String(Math.round(nearest.dist));
      if (state.showStats || force) {
        setTextIfChanged(statNearest, state.dirStyle === 'simple'
          ? `${distStr}m • ${directionPhrase(rel)}`
          : `${distStr}m • ${L.oclock(clock)}`);
      }
      const nextNativeDisabled = !state.running || !!state.activeRiddle || !!state.activeMovement;
      const outOfReach = nearest.dist > capR;
      if (btnInteract.disabled !== nextNativeDisabled) btnInteract.disabled = nextNativeDisabled;
      if (!nextNativeDisabled && outOfReach) {
        if (btnInteract.getAttribute('aria-disabled') !== 'true') btnInteract.setAttribute('aria-disabled', 'true');
      } else if (btnInteract.hasAttribute('aria-disabled')) {
        btnInteract.removeAttribute('aria-disabled');
      }
      setTextIfChanged(btnInteract, nearest.dist <= capR
        ? (isRiddlesActive() ? L.interactReady(name) : L.interactGreetNoRiddle(name))
        : L.interactFar(state.mode === 'indoor' ? Number(nearest.dist.toFixed(1)) : Math.round(nearest.dist)));
    } else if (!portalEscortFull) {
      if (state.showStats || force) {
        setTextIfChanged(statNearest, state.introAwaitingChoice ? (L.introNextHuntReadyStatus || L.introNextHuntBtn) : (state.pendingRespawns.length > 0 ? L.respawningBadge : L.allFoundStat));
      }
      if (!btnInteract.disabled) btnInteract.disabled = true;
      setTextIfChanged(btnInteract, state.introAwaitingChoice ? (L.introNextHuntReadyStatus || L.introNextHuntBtn) : (state.pendingRespawns.length > 0 ? L.respawningBadge : L.allFoundBtn));
    }

    if (state.showCreatures || force) {
      const idsKey = state.targets.map((tg) => `${tg.id || tg.arch.id}:${state.lang}`).join('|');
      const canReuse = creatureList && creatureList._lastIdsKey === idsKey && creatureList._rowNodes && creatureList._rowNodes.length === state.targets.length;
      if (canReuse) {
        for (let i = 0; i < state.targets.length; i++) {
          const tg = state.targets[i];
          const row = creatureList._rowNodes[i];
          const rawDist = Math.hypot(tg.x - state.player.x, tg.y - state.player.y);
          const dist = state.mode === 'indoor' ? rawDist.toFixed(1) : Math.round(rawDist);
          const cls = 'creature-pill' + (tg.found ? ' found' : nearest && nearest.target === tg ? ' nearest' : '');
          if (row.pill.className !== cls) row.pill.className = cls;
          let badgeClass = tg.found ? 'found' : '';
          let badgeText = tg.found ? L.badgeFound : `${dist}m`;
          let showTimerIcon = false;
          if (!tg.found && state.tutorialStep === 0 && !tg.noTimeout && !rules.calmMode && rules.level >= 2) {
            const rem = Math.ceil((tg.timeLimitSec || 0) - (tg.elapsedSec || 0));
            if (rem <= 0) {
              badgeClass = 'urgent';
              badgeText = `${dist}m • ${L.overtimeBadge}`;
            } else {
              if (rem <= 6) badgeClass = 'urgent';
              else if (rem <= 12) badgeClass = 'warn';
              badgeText = `${dist}m • ${rem}s `;
              showTimerIcon = true;
            }
          }
          const bCls = `badge ${badgeClass}`;
          if (row.badge.className !== bCls) row.badge.className = bCls;
          const bHtml = showTimerIcon ? `${badgeText}<span aria-hidden="true">⏱</span>` : badgeText;
          if (row.lastBadgeHtml !== bHtml) {
            row.lastBadgeHtml = bHtml;
            row.badge.innerHTML = bHtml;
            lastCreatureListHtml = '';
          }
        }
      } else {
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
              badgeText = `${dist}m • ${rem}s <span aria-hidden="true">⏱</span>`;
            }
          }
          return `<div class="${cls}"><span>${tg.arch.names[state.lang]} <span aria-hidden="true">${tg.arch.icon || '●'}</span></span><span class="badge ${badgeClass}">${badgeText}</span></div>`;
        }).join('');
        if (creatureHtml !== lastCreatureListHtml) {
          lastCreatureListHtml = creatureHtml;
          creatureList.innerHTML = creatureHtml;
          const pills = creatureList.children || [];
          const rows = [];
          for (let i = 0; i < pills.length; i++) {
            const pill = pills[i];
            const badge = pill && pill.children && pill.children[1];
            if (pill && badge) rows.push({ pill, badge, lastBadgeHtml: badge.innerHTML || '' });
          }
          if (rows.length === state.targets.length) {
            creatureList._lastIdsKey = idsKey;
            creatureList._rowNodes = rows;
          } else {
            creatureList._lastIdsKey = '';
            creatureList._rowNodes = null;
          }
        }
      }
    }
  }

  function drawRadar(nearest) {
    if (typeof HljodleitRadarRenderer === 'undefined' || !HljodleitRadarRenderer) return;
    HljodleitRadarRenderer.drawRadarFrame({
      radarCtx,
      radarCanvas,
      state,
      nearest,
      activeRadiusM: activePlayRadiusM(),
      captureRadiusM: captureRadius(),
      portalRadiusM: portalRadiusM(),
      gpsToMeters,
      nowMs: performance.now(),
      cardinals: t().cardinals,
      rules: getActiveLevelRules(),
      isIndoorRoomActive: isIndoorRoomActive(),
      hasActiveLinearRoute: hasActiveLinearRoute(),
      hasActiveCustomZone: hasActiveCustomZone(),
      isHomePortalActive: isHomePortalActive(),
      homeAnchorEnabled: Boolean(chkHomeAnchor && chkHomeAnchor.checked)
    });
  }

  // =========================================================================
  // 10. Simulator, GPS & Settings Controls
  // =========================================================================
  function dismissLevelBanner() {
    if (state.levelBannerOpen || (victoryCard && !victoryCard.classList.contains('hidden'))) {
      const hadFocus = isFocusInside(victoryCard);
      const lostFocus = typeof document !== 'undefined' && (!document.activeElement || document.activeElement === document.body);
      state.levelBannerOpen = false;
      if (victoryCard) victoryCard.classList.add('hidden');
      syncModalIsolation();
      if (hadFocus || lostFocus) restorePlayFocus();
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
      // Outdoors uses true north-referenced coordinates: never zero arbitrary headings against north
      state.headingOffsetDeg = 0;
      speakSystem(t().msgCalibrateOutdoorInfo, true);
      tick();
      return;
    } else if (state.mode === 'indoor') {
      state.indoorOriginDeg = Number.isFinite(state.lastRawCompassDeg) ? state.lastRawCompassDeg : null;
      state.player.heading = 0;
      state.lastLeashHeadingDeg = null;
      if (typeof indoorPdr !== 'undefined' && indoorPdr) {
        indoorPdr.headingDeg = 0;
        if (typeof indoorPdr.syncHeadingReference === 'function') indoorPdr.syncHeadingReference();
      }
    } else {
      state.player.heading = 0;
    }
    speakSystem(t().msgCalibrated, true, ['cal_done']);
    tick();
  }

  function toggleCallHome() {
    initAudio();
    if (!state.callHomeActive && state.mode === 'gps' && !isGpsReady()) {
      speakSystem(t().msgGpsUnreliableStop, true);
      return;
    }
    state.callHomeActive = !state.callHomeActive;
    state.lastTickAt = nowPerf();
    if (state.callHomeActive) {
      const hdx = state.parkCenter.x - state.player.x;
      const hdy = state.parkCenter.y - state.player.y;
      const dist = Math.max(0, Math.round(Math.hypot(hdx, hdy)));
      const rel = relativeAngleDeg(hdx, hdy, state.player.heading);
      speakSystem(t().msgCallHomeOn(directionPhrase(rel), dist), true, ['home_beacon', directionSysKey(rel)]);
    } else {
      speakSystem(t().msgCallHomeOff, true, ['call_home_off']);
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
      let utt = null;
      try {
        utt = new SpeechSynthesisUtterance(`${selIdx + 1}. ${riddle.choices[selIdx]}`);
        utt.lang = t().locale;
        utt.rate = 1.0;
        const doneSingle = () => {
          activeSynthUtterances.delete(utt);
          if (activeSynthUtterances.size === 0) voice.setSynthSpeakUntil(0);
          updateContinuousSpeechDucking();
        };
        trackSynthUtterance(utt);
        voice.setSynthSpeakUntil(nowPerf() + Math.min(9000, Math.max(4000, String(riddle.choices[selIdx] || '').length * 80)));
        updateContinuousSpeechDucking();
        utt.onend = doneSingle;
        utt.onerror = doneSingle;
        window.speechSynthesis.speak(utt);
        return;
      } catch (_) {
        if (utt) activeSynthUtterances.delete(utt);
      }
    }
    playSysClipQueue([`num_${selIdx + 1}`]);
  }

  function handleHeadsetAction(gesture, sourceAction = 'media') {
    if (state.headsetMode === 'off') return false;
    if (audioCtx && (audioCtx.state === 'interrupted' || audioCtx.state === 'suspended')) {
      if (state.running) {
        ensureAudioRunning();
        reassertMediaAnchor();
      } else if (audioCtx.state === 'interrupted') {
        return false;
      }
    }

    // Keep OS media session playing during hands-free single-click pauses (before any early lockout return)
    if (state.running && state.headsetMode === 'handsfree' && sourceAction === 'pause') {
      reassertMediaAnchor();
    }

    // Narrowly scoped hands-free recording exception: allow designated single-click marking while
    // Outdoor Quick Settings is open for an explicitly active boundary or linear route recording session,
    // without allowing unrelated headset actions or accidental gameplay resume.
    const outdoorRecordingEligible = Boolean(
      gesture === 'single' &&
      state.activeTab === 'play' &&
      !(typeof storyState !== 'undefined' && storyState && storyState.open) &&
      !(typeof practiceState !== 'undefined' && practiceState && practiceState.open) &&
      (!state.quickDrawerOpen || state.quickDrawerPane === 'outdoor') &&
      (
        (state.customZone && (state.customZone.phase === 'recording' || state.customZone.phase === 'choose_home')) ||
        (state.linearRoute && state.linearRoute.recording)
      )
    );
    if (outdoorRecordingEligible) {
      const nowRec = nowPerf();
      if (nowRec - state.lastHeadsetActionAt < 450) return false;
      state.lastHeadsetActionAt = nowRec;
      if (state.customZone && state.customZone.phase === 'recording') return markCustomZoneCorner();
      if (state.customZone && state.customZone.phase === 'choose_home') return finalizeCustomZoneHome('here');
      if (state.linearRoute && state.linearRoute.recording) return markLinearRoutePoint(true);
    }

    if (isBrowsingMenus()) return false;

    const now = nowPerf();
    if (now - state.lastHeadsetActionAt < 450) return false;
    state.lastHeadsetActionAt = now;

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

  let wakeLockRequestPromise = null;
  async function requestWakeLock() {
    if (!('wakeLock' in navigator) || state.wakeLock || wakeLockRequestPromise) return;
    wakeLockRequestPromise = (async () => {
      try {
        const lock = await navigator.wakeLock.request('screen');
        if (!lock) return;
        if (state.wakeLock || (!state.running && !isOutdoorRecordingActive())) {
          try { await lock.release(); } catch (_) {}
          return;
        }
        state.wakeLock = lock;
        if (typeof lock.addEventListener === 'function') {
          lock.addEventListener('release', () => {
            if (state.wakeLock === lock) state.wakeLock = null;
          });
        }
      } catch (_) {
      } finally {
        wakeLockRequestPromise = null;
      }
    })();
    return wakeLockRequestPromise;
  }

  async function releaseWakeLock() {
    const lock = state.wakeLock;
    state.wakeLock = null;
    if (lock) {
      try { await lock.release(); } catch (_) {}
    }
  }

  function recoverForegroundSession(ev) {
    if (document.hidden || (ev && ev.type === 'pagehide')) {
      if (isIndoorRoomRecording() || (state.indoorRoom && state.indoorRoom.pending)) cancelIndoorRoomMapping(false, false);
      if (state.strideCal && (state.strideCal.active || state.strideCal.pending)) cancelStrideCalibration(false);
      if (typeof storyState !== 'undefined' && storyState && storyState.open && storyState.playing) {
        pauseStoryPlayer();
      }
      if (typeof practiceState !== 'undefined' && practiceState && practiceState.active && !practiceState.paused) {
        pausePracticeSession({ fromHidden: true });
      }
      // Protect ordinary adventures from hidden-page timeouts, escape penalties, and movement challenge hints.
      if (state.mode === 'indoor' && (state.running || state.sessionConfigured)) {
        if (indoorTracker) {
          indoorTracker.onBackgroundEntry(nowPerf(), captureCurrentIndoorReference());
          syncIndoorTrackerToState();
        }
      }
      if (state.mode === 'gps' && state.gpsFilterState) {
        GpsNav.resetGpsFilterState(state.gpsFilterState);
      }
      if (state.running) {
        state.wasHiddenWhileRunning = true;
        state.lastTickAt = nowPerf();
        clearMovementHintTimer();
      }
      stopAllTargetSfxSources();
      stopAllVoice();
      if (typeof clearTestAudioTimers === 'function') clearTestAudioTimers();
      if (typeof stopFairytaleChorus === 'function') stopFairytaleChorus();
      if (typeof indoorPdr !== 'undefined' && indoorPdr && typeof indoorPdr.clearPendingMotion === 'function') {
        indoorPdr.clearPendingMotion();
      }
      return;
    }
    if (typeof practiceState !== 'undefined' && practiceState && practiceState.active) {
      // Never clear boundary or safe-origin recovery automatically on foreground return
      if (practiceState.boundarySuspended || practiceState.phase === 'boundary_recovery') {
        speakSystem(Llearn().practiceBoundaryPausedSafety, true);
        if ($('btnExBoundarySafeRestart')) focusSafely($('btnExBoundarySafeRestart'));
        return;
      }
      if (practiceState.phase === 'need_safe_origin') {
        speakSystem(Llearn().practiceNeedSafeOrigin, true);
        if ($('btnExConfirmSafeOrigin')) focusSafely($('btnExConfirmSafeOrigin'));
        return;
      }
      if (practiceState.pausedFromHidden && practiceState.paused) {
        practiceState.pausedFromHidden = false;
        speakSystem(Llearn().practiceResumedFromHidden, true);
        if ($('btnExPause')) focusSafely($('btnExPause'));
        return;
      }
    }
    // Always process indoor foreground return for configured sessions (even if paused while hidden!)
    let indoorFgRes = null;
    if (state.mode === 'indoor' && indoorTracker && indoorTracker.getSnapshot().hidden) {
      indoorFgRes = indoorTracker.onForegroundReturn(nowPerf());
      syncIndoorTrackerToState();
      resumeIndoorMotion();
      rearmIndoorSensorWatchdog(nowPerf());
      if (indoorFgRes.enteredConfirmation && state.running) {
        presentPositionConfirmationUI(indoorFgRes.state.reason || 'unobserved_background_motion', { returningFromHidden: true });
      } else {
        syncPositionRecoveryUI();
      }
    }
    if (state.running || isOutdoorRecordingActive()) {
      const returningFromHidden = Boolean(state.wasHiddenWhileRunning);
      state.wasHiddenWhileRunning = false;
      state.lastTickAt = nowPerf();
      const resumePromise = ensureAudioRunning();
      requestWakeLock();
      if (state.headsetMode !== 'off') startMediaAnchor();
      if (returningFromHidden && state.running) {
        if (state.mode === 'indoor' && !indoorFgRes) {
          if (typeof indoorPdr !== 'undefined' && indoorPdr) {
            indoorPdr.onResume();
            indoorPdr.clearPendingMotion();
          }
          syncPositionRecoveryUI();
        }
        if (state.audioRecoveryOpen) {
          attemptAudioRecovery({ fromForeground: true });
        } else if (isAudioContextUnavailable() && (audioCtx.state === 'interrupted' || audioCtx.state === 'closed' || (!audioResumePromise && audioResumeRejectedUntilGesture))) {
          showAudioRecoveryBanner();
        }
        if (state.activeMovement) {
          scheduleMovementHintTimer(9000);
        }
        if (!state.audioRecoveryOpen && (!audioCtx || audioCtx.state === 'running') && !isBrowsingMenus() && !state.activeRiddle && !state.activeMovement && !isPositionConfirmationRequired() && (state.mode !== 'gps' || isGpsReady())) {
          if (!flushPendingTutorialActionIfReady()) {
            const rem = getCurrentAdventureObjectiveReminder();
            const msg = typeof t().msgForegroundResumeReminder === 'function' ? t().msgForegroundResumeReminder(rem) : '';
            if (msg) speakSystem(msg, false);
          }
        } else if (state.tutorialPendingAction && resumePromise && typeof resumePromise.then === 'function') {
          resumePromise.then(() => { flushPendingTutorialActionIfReady(); }).catch(() => {});
        }
      }
    }
  }
  document.addEventListener('visibilitychange', recoverForegroundSession);
  window.addEventListener('focus', recoverForegroundSession);
  window.addEventListener('pageshow', recoverForegroundSession);
  window.addEventListener('pagehide', recoverForegroundSession);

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
    window.removeEventListener('devicemotion', handleDeviceMotionEvent);
    window.addEventListener('deviceorientationabsolute', handleOrientation, true);
    window.addEventListener('deviceorientation', handleOrientation, true);
    if (typeof handleDeviceMotionEvent === 'function') {
      window.removeEventListener('devicemotion', handleDeviceMotionEvent);
      window.addEventListener('devicemotion', handleDeviceMotionEvent);
    }
  }

  function isPracticeHeadingSession() {
    return Boolean(typeof practiceState !== 'undefined' && practiceState && practiceState.active);
  }

  function getActiveSessionHeading() {
    if (isPracticeHeadingSession()) {
      return Number.isFinite(practiceState.practicePlayer.heading) ? practiceState.practicePlayer.heading : 0;
    }
    return Number.isFinite(state.player.heading) ? state.player.heading : 0;
  }

  function setActiveSessionHeading(deg) {
    const norm = normalizeDeg(deg);
    if (isPracticeHeadingSession()) {
      practiceState.practicePlayer.heading = norm;
    } else {
      state.player.heading = norm;
    }
    if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.headingDeg = norm;
    return norm;
  }

  let lastTiltAlpha = NaN;
  let lastTiltBeta = NaN;
  let lastTiltGamma = NaN;
  let lastTiltScreen = NaN;
  let lastTiltHeading = 0;
  function getCachedTiltHeading(alpha, beta, gamma, screenAngle) {
    if (alpha === lastTiltAlpha && beta === lastTiltBeta && gamma === lastTiltGamma && screenAngle === lastTiltScreen) {
      return lastTiltHeading;
    }
    const h = PdrMotion.computeTiltCompensatedHeading(alpha, beta, gamma, screenAngle);
    lastTiltAlpha = alpha;
    lastTiltBeta = beta;
    lastTiltGamma = gamma;
    lastTiltScreen = screenAngle;
    lastTiltHeading = h;
    return h;
  }

  function handleOrientation(ev) {
    if (DEV_SIM_ENABLED && devSim.sensorsUnavailable) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const practiceActive = isPracticeHeadingSession();
    if (!practiceActive && state.mode !== 'gps' && state.mode !== 'indoor') return;
    if (practiceActive && (practiceState.paused || practiceState.boundarySuspended || practiceState.phase === 'boundary_recovery' || practiceState.phase === 'need_safe_origin' || practiceState.phase === 'awaiting_permission' || practiceState.phase === 'paused_after_permission' || practiceState.phase === 'done')) {
      return;
    }

    const now = nowPerf();
    const isAbsEvent = ev.type === 'deviceorientationabsolute' || ev.absolute === true;
    const screenAngle = (window.screen && window.screen.orientation && window.screen.orientation.angle) || window.orientation || 0;
    const hasWebkit = typeof ev.webkitCompassHeading === 'number' && Number.isFinite(ev.webkitCompassHeading);
    const hasAlpha = typeof ev.alpha === 'number' && Number.isFinite(ev.alpha);
    if (!hasWebkit && !hasAlpha) return;

    // Determine raw orientation heading, supporting seamless fallback from absolute to relative if absolute disappears.
    let rawHeading = null;
    const useIndoorFlow = practiceActive || state.mode === 'indoor';
    if (hasWebkit) {
      state.hasAbsoluteCompass = true;
      state.relativeFallbackOffsetDeg = 0;
      state.lastAbsoluteOrientationAt = now;
      rawHeading = ev.webkitCompassHeading;
    } else if (isAbsEvent) {
      state.hasAbsoluteCompass = true;
      state.relativeFallbackOffsetDeg = 0;
      state.lastAbsoluteOrientationAt = now;
      rawHeading = (useIndoorFlow && PdrMotion && typeof PdrMotion.computeTiltCompensatedHeading === 'function')
        ? getCachedTiltHeading(ev.alpha, ev.beta, ev.gamma, screenAngle)
        : (360 - ev.alpha + screenAngle);
    } else {
      // Relative deviceorientation event
      const absTimedOut = Boolean(state.hasAbsoluteCompass && state.lastAbsoluteOrientationAt && (now - state.lastAbsoluteOrientationAt > 2500));
      if (absTimedOut) {
        // Absolute stream disappeared: smoothly rebase origin so virtual heading stays continuous on relative fallback.
        const relNorm = normalizeDeg(
          (useIndoorFlow && PdrMotion && typeof PdrMotion.computeTiltCompensatedHeading === 'function')
            ? getCachedTiltHeading(ev.alpha, ev.beta, ev.gamma, screenAngle)
            : (360 - ev.alpha + screenAngle)
        );
        const curH = getActiveSessionHeading();
        if (practiceActive) {
          practiceState.orientOriginDeg = normalizeDeg(relNorm - curH);
        } else if (state.mode === 'indoor') {
          state.indoorOriginDeg = normalizeDeg(relNorm - curH);
        } else {
          state.relativeFallbackOffsetDeg = normalizeDeg(relNorm - curH - (state.headingOffsetDeg || 0));
        }
        state.hasAbsoluteCompass = false;
      }
      if (useIndoorFlow || !state.hasAbsoluteCompass) {
        rawHeading = (useIndoorFlow && PdrMotion && typeof PdrMotion.computeTiltCompensatedHeading === 'function')
          ? getCachedTiltHeading(ev.alpha, ev.beta, ev.gamma, screenAngle)
          : (360 - ev.alpha + screenAngle);
      }
    }

    if (rawHeading === null) return;
    const normRaw = normalizeDeg(rawHeading);
    if (useIndoorFlow) {
      state.lastOrientationPacketAt = now;
    }
    const prevRaw = state.lastRawCompassDeg;
    const prevAt = state.lastOrientationAt || 0;

    // Compute how far raw orientation moved since our last gyro anchor to detect sensor disagreement.
    let orientDeltaFromGyro = 0;
    if (practiceActive) {
      if (practiceState.lastGyroRawCompassDeg !== null && practiceState.lastGyroRawCompassDeg !== undefined) {
        orientDeltaFromGyro = Math.abs(((normRaw - practiceState.lastGyroRawCompassDeg + 540) % 360) - 180);
      }
    } else if (state.lastGyroRawCompassDeg !== null && state.lastGyroRawCompassDeg !== undefined) {
      orientDeltaFromGyro = Math.abs(((normRaw - state.lastGyroRawCompassDeg + 540) % 360) - 180);
    }

    if (useIndoorFlow && (practiceActive || state.indoorHeadingMode === 'gyro')) {
      const pdr = typeof indoorPdr !== 'undefined' ? indoorPdr : null;
      const shouldFallback = !pdr || ev._forceSimGyro || pdr.shouldUseOrientationFallback({
        nowMs: now,
        orientDeltaDeg: orientDeltaFromGyro,
        gyroTimeoutMs: 2500
      });
      if (pdr && pdr.hasGyro && !shouldFallback) {
        // Gyro is healthy and driving heading: feed magnetometer innovation & stillness OLS to M3sw
        // without overwriting heading with raw magnetic interference.
        state.lastRawCompassDeg = normRaw;
        if (typeof pdr.onOrientationFallback === 'function') {
          pdr.headingDeg = getActiveSessionHeading();
          pdr.onOrientationFallback(
            ev.alpha,
            hasWebkit ? ev.webkitCompassHeading : null,
            screenAngle,
            now,
            ev.beta,
            ev.gamma
          );
          if (pdr.hasGyro) {
            if (practiceActive) {
              practiceState.practicePlayer.heading = pdr.headingDeg;
            } else {
              state.player.heading = pdr.headingDeg;
            }
            if (practiceActive) {
              if (practiceState.lastGyroRawCompassDeg === null || practiceState.lastGyroRawCompassDeg === undefined) {
                practiceState.lastGyroRawCompassDeg = normRaw;
              }
              practiceState.lastValidHeadingAt = now;
              practiceState.lastSensorPacketAt = now;
            } else if (state.lastGyroRawCompassDeg === null || state.lastGyroRawCompassDeg === undefined) {
              state.lastGyroRawCompassDeg = normRaw;
            }
            return;
          }
          // Internal fallback occurred inside onOrientationFallback(): sync origin & process transition packet immediately.
          if (practiceActive) {
            practiceState.orientOriginDeg = normalizeDeg(normRaw - pdr.headingDeg);
            practiceState.practicePlayer.heading = pdr.headingDeg;
            practiceState.lastGyroRawCompassDeg = null;
          } else {
            state.indoorOriginDeg = normalizeDeg(normRaw - pdr.headingDeg);
            state.player.heading = pdr.headingDeg;
            state.lastGyroRawCompassDeg = null;
          }
          state.hasOrientationHeading = true;
          state.lastOrientationAt = now;
          return;
        }
        if (practiceActive) {
          if (practiceState.lastGyroRawCompassDeg === null || practiceState.lastGyroRawCompassDeg === undefined) {
            practiceState.lastGyroRawCompassDeg = normRaw;
          }
          practiceState.lastValidHeadingAt = now;
          practiceState.lastSensorPacketAt = now;
        } else if (state.lastGyroRawCompassDeg === null || state.lastGyroRawCompassDeg === undefined) {
          state.lastGyroRawCompassDeg = normRaw;
        }
        return;
      }
      if (pdr && pdr.hasGyro && shouldFallback) {
        // Switching from gyro to orientation: preserve the ACTIVE session's virtual heading (never stale main-game heading!).
        pdr.markFallbackToOrientation(now);
        const activeH = getActiveSessionHeading();
        if (practiceActive) {
          practiceState.orientOriginDeg = normalizeDeg(normRaw - activeH);
          practiceState.lastGyroRawCompassDeg = null;
        } else {
          state.indoorOriginDeg = normalizeDeg(normRaw - activeH);
          state.lastGyroRawCompassDeg = null;
        }
      }
    }

    state.lastRawCompassDeg = normRaw;
    state.hasOrientationHeading = true;
    state.lastOrientationAt = now;

    if (prevRaw !== null && prevAt > 0 && now > prevAt && now - prevAt < 600) {
      const dHeading = Math.abs(((normRaw - prevRaw + 540) % 360) - 180);
      const turnRate = dHeading / Math.max(0.016, (now - prevAt) / 1000);
      const turnTargetPdr = (state.mode === 'gps' && !practiceActive)
        ? (typeof outdoorPdr !== 'undefined' ? outdoorPdr : null)
        : (typeof indoorPdr !== 'undefined' ? indoorPdr : null);
      if (turnTargetPdr && typeof turnTargetPdr.noteExternalTurnRate === 'function') {
        turnTargetPdr.noteExternalTurnRate(turnRate, now);
      }
    }

    if (practiceActive) {
      if (practiceState.orientOriginDeg === null || practiceState.orientOriginDeg === undefined) {
        practiceState.orientOriginDeg = normalizeDeg(normRaw - getActiveSessionHeading());
      }
      const relHeading = normalizeDeg(normRaw - practiceState.orientOriginDeg);
      const nextH = smoothHeading(practiceState.practicePlayer.heading, relHeading, ev._forceSimGyro ? 1.0 : 0.45);
      setActiveSessionHeading(nextH);
      practiceState.lastValidHeadingAt = now;
      practiceState.lastSensorPacketAt = now;
      practiceState.sensorStatus = 'active';
      updatePracticeSession({ headingDeg: nextH, sensorLive: true });
      return;
    }

    if (state.mode === 'indoor') {
      if (state.indoorOriginDeg === null) {
        state.indoorOriginDeg = normalizeDeg(normRaw - (Number.isFinite(state.player.heading) ? state.player.heading : 0));
      }
      const prevHeading = state.player.heading;
      const relHeading = normalizeDeg(normRaw - state.indoorOriginDeg);
      state.player.heading = smoothHeading(state.player.heading, relHeading, ev._forceSimGyro ? 1.0 : 0.45);
      if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.headingDeg = state.player.heading;
      if (state.running && state.activeMovement && !isBrowsingMenus()) feedMovementHeading(state.player.heading);
      const hDiff = Math.abs(((state.player.heading - prevHeading + 540) % 360) - 180);
      if (state.running && !isBrowsingMenus() && hDiff >= 0.8) {
        if (ev._forceSimGyro || (now - (state.lastHeadingTickAt || 0) >= 40 && now - (state.lastTickAt || 0) >= 40)) {
          state.lastHeadingTickAt = now;
          tick();
        }
      }
    } else if (state.headingMode === 'compass' || state.headingMode === 'auto') {
      const effOffset = (state.headingOffsetDeg || 0) + (state.hasAbsoluteCompass ? 0 : (state.relativeFallbackOffsetDeg || 0));
      const calibrated = normalizeDeg(normRaw - effOffset);
      state.player.heading = smoothHeading(state.player.heading, calibrated, 0.28);
      if (state.running && state.activeMovement && !isBrowsingMenus()) feedMovementHeading(state.player.heading);
    }
  }

  // Non-destructive Home-Base Check-In: clears accumulated position drift at (0, 0) while keeping active creatures in place!
  function recenterIndoorHome(silent = false, resetHeadingToo = false) {
    if (state.mode !== 'indoor') return 0;
    const driftM = Math.hypot(state.player.x - state.parkCenter.x, state.player.y - state.parkCenter.y);
    state.player.x = 0;
    state.player.y = 0;
    state.parkCenter = { x: 0, y: 0 };
    state.lastBoundaryWarnAt = 0;
    state.boundaryOutActive = false;
    state.boundaryNearWarned = false;
    if (indoorBoundaryBanner) indoorBoundaryBanner.classList.add('hidden');
    if (resetHeadingToo) {
      state.indoorOriginDeg = Number.isFinite(state.lastRawCompassDeg) ? state.lastRawCompassDeg : null;
      state.player.heading = 0;
      state.lastLeashHeadingDeg = null;
    }
    if (indoorTracker) {
      indoorTracker.recenterExplicit(captureCurrentIndoorReference(), nowPerf(), { isRunning: Boolean(state.running) });
      syncPositionRecoveryUI();
    }
    if (typeof indoorPdr !== 'undefined' && indoorPdr) {
      if (resetHeadingToo) indoorPdr.recenterPositionAndHeading();
      else indoorPdr.recenterPositionOnly();
      indoorPdr.clearPendingMotion();
    }
    if (indoorDriftLeash) {
      if (resetHeadingToo) indoorDriftLeash.resetPositionAndHeading(nowPerf());
      else indoorDriftLeash.resetPositionOnly(nowPerf());
    }
    rearmIndoorSensorWatchdog(nowPerf());
    if (flushPendingTutorialActionIfReady()) {
      renderUI(undefined, true);
      return driftM;
    }
    if (isHomePortalActive() && state.carriedCreatures.length > 0) {
      if (deliverCarriedToPortal({ manualCheckIn: true })) {
        return driftM;
      }
    }
    const activeLeft = state.targets.filter((tg) => !tg.found).length;
    let spawnedOk = true;
    if (activeLeft === 0 && state.pendingRespawns.length === 0 && !state.introAwaitingChoice && !isPortalDeliveryPending()) {
      spawnedOk = spawnParkTargets(false);
    }
    if (!spawnedOk) return driftM;
    playHomeCheckInChime();
    tick();
    renderUI(undefined, true);
    if (!silent && !isPositionConfirmationRequired()) {
      const L = t();
      speakSystem(L.msgHomeCheckedIn ? L.msgHomeCheckedIn(driftM) : L.msgRecenteredHome, true, ['home_checkin']);
    }
    return driftM;
  }

  const GPS_THRESHOLDS = {
    gameplayMaxAgeMs: 18000,
    recordingMaxAgeMs: 10000,
    gameplayMaxAccM: 50,
    recordingMaxAccM: 25
  };

  function getCurrentAdventureObjectiveReminder() {
    const L = t();
    if (state.carriedCreatures && state.carriedCreatures.length > 0) {
      const firstArch = CREATURES.find((c) => c.id === state.carriedCreatures[0].id);
      const cName = firstArch ? firstArch.names[state.lang] : '';
      return state.lang === 'is'
        ? `Þú ert enn að fylgja ${cName} heim.`
        : (state.lang === 'da'
          ? `Du hjælper stadig ${cName} hjem.`
          : `You are still helping ${cName} get home.`);
    }
    const nearest = getNearestUnfound();
    if (nearest && nearest.target && nearest.target.arch) {
      const cName = nearest.target.arch.names[state.lang];
      return state.lang === 'is'
        ? `Hlustaðu eftir ${cName}.`
        : (state.lang === 'da'
          ? `Lyt efter ${cName}.`
          : `Listen for ${cName}.`);
    }
    return '';
  }

  let gpsSessionSeq = 0;
  let gpsRecoveryAnnounceSeq = 0;
  function getGpsReadinessState(opts = {}) {
    if (state.mode !== 'gps') {
      return { ready: true, status: 'not_applicable', ageMs: 0, acc: null };
    }
    const forRecording = Boolean(opts && opts.forRecording);
    const maxAgeMs = forRecording ? GPS_THRESHOLDS.recordingMaxAgeMs : GPS_THRESHOLDS.gameplayMaxAgeMs;
    const maxAccM = forRecording ? GPS_THRESHOLDS.recordingMaxAccM : GPS_THRESHOLDS.gameplayMaxAccM;
    const now = nowPerf();
    const ageMs = state.lastGpsTrustedObsAt > 0
      ? Math.max(0, now - state.lastGpsTrustedObsAt + (state.gpsReceiptLagMs || 0))
      : Infinity;
    const acc = state.gpsAccuracy;
    if (state.gpsSignalLost) {
      return { ready: false, status: 'signal_lost', ageMs, acc };
    }
    if (!state.gpsOrigin || state.lastGpsTrustedObsAt <= 0) {
      return { ready: false, status: 'waiting_fix', ageMs, acc };
    }
    if (state.gpsPendingConfirm && (now - state.gpsPendingConfirm.ts) <= 12000) {
      return { ready: false, status: 'recovering', ageMs, acc };
    }
    if (state.gpsInterferenceRecovery && (now - state.gpsInterferenceRecovery.lastTs) <= 12000) {
      return { ready: false, status: 'recovering', ageMs, acc };
    }
    const hasActiveRecoveryElig = Boolean(
      state.gpsRecoveryEligibility &&
      now <= state.gpsRecoveryEligibility.expiresAtMs &&
      state.gpsRecoveryEligibility.trustedFollowups < 3
    );
    if (hasActiveRecoveryElig && state.gpsContradiction && state.gpsContradiction.count >= 2 && (now - state.gpsContradiction.lastTs) <= 12000) {
      return { ready: false, status: 'recovering', ageMs, acc };
    }
    if (typeof acc === 'number' && Number.isFinite(acc) && acc > maxAccM) {
      return { ready: false, status: 'poor_accuracy', ageMs, acc };
    }
    if (ageMs > maxAgeMs) {
      return { ready: false, status: 'stale', ageMs, acc };
    }
    return { ready: true, status: 'ready', ageMs, acc };
  }

  function isGpsReady() {
    return getGpsReadinessState({ forRecording: false }).ready;
  }

  function clearActiveGpsWatch() {
    gpsSessionSeq++;
    gpsRecoveryAnnounceSeq++;
    state.gpsPendingConfirm = null;
    state.gpsContradiction = null;
    state.gpsInterferenceRecovery = null;
    state.gpsRejectedClusters = [];
    state.gpsRecoveryEligibility = null;
    state.gpsRecoveryAwaitingFollowup = false;
    state.gpsFilterState = GpsNav.resetGpsFilterState(state.gpsFilterState || GpsNav.createGpsFilterState());
    state.gpsLastContradictionRecoveryAt = 0;
    state.lastGpsAnyObsAt = 0;
    state.gpsReceiptLagMs = 0;
    state.lastDisplayedReady = null;
    if (state.gpsWatchId !== null) {
      if (!state.gpsWatchIsSim && navigator.geolocation && typeof navigator.geolocation.clearWatch === 'function') {
        try { navigator.geolocation.clearWatch(state.gpsWatchId); } catch (_) {}
      }
      devSim.geoWatchSuccess = null;
      devSim.geoWatchError = null;
      state.gpsWatchId = null;
      state.gpsWatchIsSim = false;
    }
  }

  function validateIndoorCalibration() {
    const capR = Math.max(0.8, Math.min(1.5, state.indoorCatchRadiusM || 1.0));
    if (state.indoorPlayMode === 'room') {
      const w = Number(state.indoorRoom && state.indoorRoom.widthM);
      const l = Number(state.indoorRoom && state.indoorRoom.lengthM);
      if (!Number.isFinite(w) || !Number.isFinite(l) || w < 1.5 || l < 1.5 || w > 25 || l > 25) {
        return { valid: false, reason: 'invalid_room_dimensions' };
      }
      const maxSafeCorner = Math.hypot((w / 2) * 0.90, (l / 2) * 0.90);
      if (maxSafeCorner <= capR) {
        return { valid: false, reason: 'space_too_small_for_capture_radius' };
      }
      return { valid: true, reason: null };
    }
    const r = Number(state.indoorRadiusM);
    if (!Number.isFinite(r) || r < 2 || r > 20 || (r * 0.90) <= capR) {
      return { valid: false, reason: 'invalid_radius' };
    }
    return { valid: true, reason: null };
  }

  function isEligibleForIntroHunt() {
    return Boolean(
      state.tutorialStep === 0 &&
      !state.introHuntCompleted &&
      state.riddlesUserOverride !== 'on' &&
      state.toneStyle !== 'explorer'
    );
  }

  // Conservative threshold (15s) distinguishing brief OS focus/audio glitches from prolonged
  // Centralised indoor tracking confidence & physical reference controller (from engine/tracking-confidence.js).
  const TrackingConf = (typeof window !== 'undefined' && window.AudioGameEngine && window.AudioGameEngine.TrackingConfidence)
    ? window.AudioGameEngine.TrackingConfidence
    : null;
  const PROLONGED_BACKGROUND_CONFIRM_MS = TrackingConf ? TrackingConf.DEFAULT_PROLONGED_BACKGROUND_CONFIRM_MS : 15000;
  const indoorTracker = TrackingConf ? new TrackingConf.IndoorTrackingController({ prolongedBackgroundMs: PROLONGED_BACKGROUND_CONFIRM_MS }) : null;
  const indoorDriftLeash = (TrackingConf && TrackingConf.CovarianceDriftLeash) ? new TrackingConf.CovarianceDriftLeash() : null;

  function getCurrentIndoorRoomGeometry() {
    return {
      playMode: isIndoorRoomActive() ? 'room' : 'radius',
      radiusM: Number(state.indoorRadiusM) || 3,
      room: state.indoorRoom ? { ...state.indoorRoom } : null
    };
  }

  function captureCurrentIndoorReference() {
    return {
      x: state.player.x,
      y: state.player.y,
      heading: state.player.heading,
      parkCenter: { x: state.parkCenter.x, y: state.parkCenter.y },
      roomGeometry: getCurrentIndoorRoomGeometry()
    };
  }

  function syncIndoorTrackerToState() {
    if (!indoorTracker) return null;
    const snap = indoorTracker.getSnapshot();
    state.indoorTrackingConfidence = snap.confidence;
    state.unobservedMotionWhileSuspended = snap.unobservedMotion;
    return snap;
  }

  function isPositionConfirmationRequired() {
    if (indoorTracker) return indoorTracker.isConfirmationRequired();
    return state.mode === 'indoor' && state.indoorTrackingConfidence === 'confirm_required';
  }

  function isIndoorMovementAllowed() {
    if (indoorTracker) return indoorTracker.isMovementAllowed();
    return state.mode === 'indoor' && state.indoorTrackingConfidence === 'reliable' && state.running;
  }

  function getPosRecoveryDesc(L = t()) {
    const canStationary = indoorTracker ? indoorTracker.canConfirmStationary() : isPositionConfirmationRequired();
    if (!canStationary && L.posRecoveryDescMotionDetected) return L.posRecoveryDescMotionDetected;
    return L.posRecoveryDesc;
  }

  function syncPositionRecoveryUI() {
    syncIndoorTrackerToState();
    const shouldShow = isPositionConfirmationRequired();
    const canStationary = indoorTracker ? indoorTracker.canConfirmStationary() : shouldShow;
    if (positionRecoveryBanner) {
      const visChanged = positionRecoveryBanner.classList.contains('hidden') === shouldShow;
      positionRecoveryBanner.classList.toggle('hidden', !shouldShow);
      if (visChanged) syncModalIsolation();
    }
    if (posRecoveryDesc) {
      setTextIfChanged(posRecoveryDesc, getPosRecoveryDesc());
    }
    if (posRecoveryStationaryWrap) {
      posRecoveryStationaryWrap.classList.toggle('hidden', !canStationary);
    }
    if (btnPosRecoveryStationary) {
      btnPosRecoveryStationary.disabled = !canStationary;
    }
    return shouldShow;
  }

  const suspendedMotionMonitor = {
    lastAtMs: 0,
    accelStreak: 0,
    rotAccumDeg: 0
  };

  function resetSuspendedMotionMonitor() {
    suspendedMotionMonitor.lastAtMs = 0;
    suspendedMotionMonitor.accelStreak = 0;
    suspendedMotionMonitor.rotAccumDeg = 0;
  }

  function resetIndoorSensorWatchdog(now = nowPerf()) {
    resetSuspendedMotionMonitor();
    state.indoorSensorWatchdogAnchorAt = now;
    state.lastMotionEventAt = 0;
    state.lastOrientationPacketAt = 0;
    state.lastGyroValidAt = 0;
    state.lastLeashHeadingDeg = null;
    if (Array.isArray(state.indoorSensorGapWindow)) state.indoorSensorGapWindow.length = 0;
    else state.indoorSensorGapWindow = [];
  }

  function rearmIndoorSensorWatchdog(now = nowPerf()) {
    resetSuspendedMotionMonitor();
    state.indoorSensorWatchdogAnchorAt = now;
    if (Array.isArray(state.indoorSensorGapWindow)) state.indoorSensorGapWindow.length = 0;
    else state.indoorSensorGapWindow = [];
  }

  function recordIndoorMotionGap(now, prevAt) {
    const anchor = state.indoorSensorWatchdogAnchorAt || 0;
    if (prevAt > anchor && now > prevAt && (now - prevAt) > 1000) {
      if (!Array.isArray(state.indoorSensorGapWindow)) state.indoorSensorGapWindow = [];
      state.indoorSensorGapWindow.push({ at: now, gapMs: now - prevAt });
      if (state.indoorSensorGapWindow.length > 32) state.indoorSensorGapWindow.shift();
    }
  }

  function resumeIndoorMotion() {
    if (typeof indoorPdr !== 'undefined' && indoorPdr) {
      indoorPdr.headingDeg = state.player.heading;
      indoorPdr.onResume();
      indoorPdr.clearPendingMotion();
      if (typeof indoorPdr.syncHeadingReference === 'function') indoorPdr.syncHeadingReference();
    }
    if (Number.isFinite(state.lastRawCompassDeg)) {
      state.indoorOriginDeg = normalizeDeg(state.lastRawCompassDeg - state.player.heading);
    }
  }

  function hasUnobservedMotionSample(ev) {
    if (!ev) return false;
    const now = nowPerf();
    const dtMs = suspendedMotionMonitor.lastAtMs > 0 ? (now - suspendedMotionMonitor.lastAtMs) : 0;
    if (dtMs > 1200 || dtMs < 0) {
      suspendedMotionMonitor.accelStreak = 0;
      suspendedMotionMonitor.rotAccumDeg = 0;
    }
    const dtSec = (dtMs > 0 && dtMs <= 500) ? (dtMs / 1000) : (1 / 60);
    suspendedMotionMonitor.lastAtMs = now;

    // 1. Translation check: strong impulse (>= 2.2 m/s^2) triggers immediately;
    //    moderate motion (1.35..2.19 m/s^2) requires >= 3 sustained samples to reject single screen taps.
    let excessAccel = 0;
    const lin = ev.acceleration;
    if (lin && Number.isFinite(lin.x) && Number.isFinite(lin.y) && Number.isFinite(lin.z)) {
      excessAccel = Math.max(excessAccel, Math.hypot(lin.x, lin.y, lin.z));
    }
    const grav = ev.accelerationIncludingGravity;
    if (grav && Number.isFinite(grav.x) && Number.isFinite(grav.y) && Number.isFinite(grav.z)) {
      excessAccel = Math.max(excessAccel, Math.abs(Math.hypot(grav.x, grav.y, grav.z) - 9.81));
    }
    if (excessAccel >= 2.2) return true;
    if (excessAccel >= 1.35) {
      suspendedMotionMonitor.accelStreak += 1;
      if (suspendedMotionMonitor.accelStreak >= 3) return true;
    } else {
      suspendedMotionMonitor.accelStreak = 0;
    }

    // 2. P0-4 Rotation check: catch silent turning in place while paused/hidden.
    const rot = ev.rotationRate;
    if (rot) {
      const ra = Number.isFinite(rot.alpha) ? rot.alpha : 0;
      const rb = Number.isFinite(rot.beta) ? rot.beta : 0;
      const rg = Number.isFinite(rot.gamma) ? rot.gamma : 0;
      const rotMag = Math.hypot(ra, rb, rg);
      if (rotMag >= 8.0) {
        suspendedMotionMonitor.rotAccumDeg += rotMag * dtSec;
        if (suspendedMotionMonitor.rotAccumDeg >= 25.0) return true;
      }
    }
    return false;
  }

  function presentPositionConfirmationUI(reason = 'unobserved_motion', opts = {}) {
    if (state.mode !== 'indoor') {
      syncPositionRecoveryUI();
      return;
    }
    recordDiag('tracking', `confirm_required reason=${reason}`);
    if (Array.isArray(state.targets)) {
      for (const tg of state.targets) {
        if (tg && tg._activeSfxSource) {
          try { tg._activeSfxSource.stop(); } catch (_) {}
          tg._activeSfxSource = null;
        }
      }
    }
    const L = t();
    if (posRecoveryTitle) setTextIfChanged(posRecoveryTitle, L.posRecoveryTitle);
    if (posRecoveryDesc) setTextIfChanged(posRecoveryDesc, getPosRecoveryDesc(L));
    if (btnPosRecoveryStationary) setTextIfChanged(btnPosRecoveryStationary, L.posRecoveryStationaryBtn);
    if (btnPosRecoveryRecenter) setTextIfChanged(btnPosRecoveryRecenter, L.posRecoveryRecenterBtn);
    syncPositionRecoveryUI();
    if (!(opts && opts.silent)) {
      if (posRecoveryTitle) focusSafely(posRecoveryTitle);
      const focusedPos = Boolean(posRecoveryTitle && document.activeElement === posRecoveryTitle);
      const basePrompt = `${L.posRecoveryTitle}. ${getPosRecoveryDesc(L)}`;
      const spoken = (opts && opts.returningFromHidden && typeof L.msgForegroundResumeReminder === 'function')
        ? L.msgForegroundResumeReminder(basePrompt)
        : basePrompt;
      if (focusedPos && chkSrMode && chkSrMode.checked && !(opts && opts.returningFromHidden)) {
        devSim.lastSpokenText = String(spoken);
      } else {
        speakSystem(spoken, true);
      }
    }
  }

  function showAudioRecoveryBanner(opts = {}) {
    const wasOpen = Boolean(state.audioRecoveryOpen);
    state.audioRecoveryOpen = true;
    const L = t();
    if (audioRecoveryTitle) setTextIfChanged(audioRecoveryTitle, L.audioRecoveryTitle);
    if (audioRecoveryDesc) setTextIfChanged(audioRecoveryDesc, L.audioRecoveryDesc);
    if (btnAudioRecoveryRetry) setTextIfChanged(btnAudioRecoveryRetry, L.audioRecoveryRetryBtn);
    if (btnAudioRecoveryRestart) setTextIfChanged(btnAudioRecoveryRestart, L.restartHuntBtn);
    if (btnAudioRecoveryExit) setTextIfChanged(btnAudioRecoveryExit, L.exitHuntBtn);
    if (audioRecoveryBanner) {
      const visChanged = audioRecoveryBanner.classList.contains('hidden');
      audioRecoveryBanner.classList.remove('hidden');
      if (visChanged) syncModalIsolation();
    }
    if (Array.isArray(state.targets)) {
      for (const tg of state.targets) {
        if (tg && tg._activeSfxSource) {
          try { tg._activeSfxSource.stop(); } catch (_) {}
          tg._activeSfxSource = null;
        }
      }
    }
    if (!wasOpen && !(opts && opts.silent)) {
      const tryFocus = Boolean(!(opts && opts.skipFocus) && audioRecoveryTitle);
      if (tryFocus) focusSafely(audioRecoveryTitle);
      const didFocus = Boolean(tryFocus && document.activeElement === audioRecoveryTitle);
      const msg = `${L.audioRecoveryTitle}. ${L.audioRecoveryDesc}`;
      if (didFocus && chkSrMode && chkSrMode.checked) {
        devSim.lastSpokenText = msg;
      } else {
        speakSystem(msg, true);
      }
    }
  }

  function hideAudioRecoveryBanner() {
    state.audioRecoveryOpen = false;
    if (audioRecoveryBanner) {
      const hadFocus = isFocusInside(audioRecoveryBanner);
      const visChanged = !audioRecoveryBanner.classList.contains('hidden');
      audioRecoveryBanner.classList.add('hidden');
      if (visChanged) {
        syncModalIsolation();
        if (hadFocus) restorePlayFocus();
      }
    }
  }

  function showIntroNextActionCard(creatureName) {
    state.introAwaitingChoice = true;
    state.pendingRespawns = [];
    state.deferredPortalRespawn = null;
    if (Array.isArray(state.targets)) {
      for (const tg of state.targets) {
        if (tg && tg._activeSfxSource) {
          try { tg._activeSfxSource.stop(); } catch (_) {}
          tg._activeSfxSource = null;
        }
      }
    }
    const L = t();
    if (introNextTitle) setTextIfChanged(introNextTitle, L.introNextTitle(creatureName));
    if (introNextDesc) setTextIfChanged(introNextDesc, L.introNextDesc(creatureName));
    if (btnIntroNextHunt) setTextIfChanged(btnIntroNextHunt, L.introNextHuntBtn);
    if (btnIntroOpenCollection) setTextIfChanged(btnIntroOpenCollection, stripTrailingIcon(L.tabCollection));
    if (introNextActionCard) introNextActionCard.classList.remove('hidden');
    if (!isBrowsingMenus()) {
      if (introNextTitle) focusSafely(introNextTitle);
      const didFocus = Boolean(introNextTitle && document.activeElement === introNextTitle);
      const msg = `${L.introNextTitle(creatureName)} ${L.introNextDesc(creatureName)}`;
      if (didFocus && chkSrMode && chkSrMode.checked) {
        devSim.lastSpokenText = msg;
      } else {
        speakSystem(msg, true);
      }
    }
  }

  function hideIntroNextActionCard() {
    state.introAwaitingChoice = false;
    if (introNextActionCard) introNextActionCard.classList.add('hidden');
  }

  function syncSessionControlRow() {
    if (sessionControlRowWrap) {
      const showControls = Boolean((state.running || state.sessionConfigured) && state.tutorialStep === 0);
      sessionControlRowWrap.classList.toggle('hidden', !showControls);
    }
  }

  function restartCurrentHunt(fromGesture = false) {
    stopAllVoice();
    const wasAudioRecovery = Boolean(state.audioRecoveryOpen);
    const audioInterrupted = Boolean(audioCtx && audioCtx.state === 'interrupted');
    const droppedCarried = Array.isArray(state.carriedCreatures) ? state.carriedCreatures.length : 0;
    if (state.tutorialStep > 0) {
      clearPendingTutorialAction();
      state.tutorialStep = 0;
      if (tutorialCard) tutorialCard.classList.add('hidden');
      tutorialStartedFromPausedSession = false;
    }
    if (!audioInterrupted) hideAudioRecoveryBanner();
    hideIntroNextActionCard();
    closeRiddle();
    closeMovementChallenge();
    releasePortalQueue(false);
    state.pendingRespawns = [];
    state.deferredPortalRespawn = null;

    let keepPosConfirmation = false;
    let restartConfirmReason = 'restart_unresolved';
    if (state.mode === 'indoor') {
      const calCheck = validateIndoorCalibration();
      const hasValidCoords = Number.isFinite(state.player.x) && Number.isFinite(state.player.y) && Number.isFinite(state.player.heading);
      if (!calCheck.valid || !hasValidCoords) {
        state.running = false;
        stopTickLoop();
        if (startPromptCard) openStartPrompt({ initialIndoorView: 'configure', silent: true, initialAnnouncement: t().msgInvalidIndoorCalibration });
        else speakSystem(t().msgInvalidIndoorCalibration, true);
        return;
      }
      if (indoorTracker) {
        const rst = indoorTracker.onRestart(nowPerf());
        syncIndoorTrackerToState();
        keepPosConfirmation = Boolean(rst.state.confirmationRequired);
        restartConfirmReason = rst.state.reason || 'restart_unresolved';
      } else {
        keepPosConfirmation = isPositionConfirmationRequired();
      }
      // Preserve current physical position, heading, calibrated parkCenter, room dimensions,
      // and any unresolved position confirmation state.
    }

    state.sessionConfigured = true;
    state.running = true;
    state.lastTickAt = nowPerf();
    if (typeof indoorPdr !== 'undefined' && indoorPdr) {
      indoorPdr.onResume();
      indoorPdr.clearPendingMotion();
    }
    btnStart.classList.remove('primary');
    btnStart.classList.add('warn');
    btnAnnounce.disabled = false;
    setLabelWithIcon(btnStart, t().pause);
    startTickLoop();
    const spawnedOk = spawnParkTargets(false, { keepParkCenter: state.mode === 'indoor' });
    syncSessionControlRow();
    syncPositionRecoveryUI();
    renderUI(undefined, true);
    if (!spawnedOk) return;
    if (keepPosConfirmation) {
      presentPositionConfirmationUI(restartConfirmReason);
      return;
    }
    if (wasAudioRecovery || audioInterrupted) {
      safeResumeAudioContext(Boolean(fromGesture));
      sfxLoadPromise = null;
      loadEmbeddedSfx().then(() => {
        if (state.running) tick();
      });
    } else {
      tick();
    }
    if (audioInterrupted && audioCtx && audioCtx.state === 'interrupted') {
      showAudioRecoveryBanner();
    } else {
      const L = t();
      const carriedNote = (droppedCarried > 0 && typeof L.msgHuntReleasedCarried === 'function')
        ? ` ${L.msgHuntReleasedCarried(droppedCarried)}`
        : '';
      speakSystem(`${L.msgHuntRestarted}${carriedNote}`, true);
    }
  }

  function exitCurrentHunt() {
    const droppedCarried = Array.isArray(state.carriedCreatures) ? state.carriedCreatures.length : 0;
    hideAudioRecoveryBanner();
    hideIntroNextActionCard();
    if (indoorTracker) {
      indoorTracker.terminateSession();
    }
    syncPositionRecoveryUI();
    closeRiddle();
    closeMovementChallenge();
    releasePortalQueue(false);
    clearPendingTutorialAction();
    state.tutorialStep = 0;
    if (tutorialCard) tutorialCard.classList.add('hidden');
    tutorialStartedFromPausedSession = false;
    if (state.introHunt) state.introHunt.active = false;
    if (state.running) setGameRunning(false, false);
    else stopAllVoice();
    state.sessionConfigured = false;
    resetIndoorSensorWatchdog(nowPerf());
    clearTargets();
    setLabelWithIcon(btnStart, state.toneStyle === 'explorer' ? t().explorerStartBtn : t().start);
    syncSessionControlRow();
    renderUI(undefined, true);
    if (btnStart) focusSafely(btnStart);
    const L = t();
    const carriedNote = (droppedCarried > 0 && typeof L.msgHuntReleasedCarried === 'function')
      ? ` ${L.msgHuntReleasedCarried(droppedCarried)}`
      : '';
    speakSystem(`${L.msgHuntExited}${carriedNote}`, true);
  }

  let indoorStartSuperseded = false;
  async function enableIndoorMode(autoStart = false, opts = {}) {
    if (state.indoorStarting) return;
    if (autoStart) {
      const calCheck = validateIndoorCalibration();
      if (!calCheck.valid) {
        state.running = false;
        if (startPromptCard) openStartPrompt({ initialIndoorView: 'configure', silent: true, initialAnnouncement: t().msgInvalidIndoorCalibration });
        else speakSystem(t().msgInvalidIndoorCalibration, true);
        return;
      }
    }
    state.indoorStarting = true;
    indoorStartSuperseded = false;
    try {
      invalidatePendingOsmFetches();
      cancelStrideCalibration(false);
      if (autoStart) cancelIndoorRoomMapping(false, false);
      hideAudioRecoveryBanner();
      hideIntroNextActionCard();
      // Unlock Web Audio and kick off iOS Motion & Orientation permission synchronously BEFORE mediaAnchor/DOM churn!
      initAudio();
      const permPromise = requestMotionPermissions();
      if (autoStart) startMediaAnchor();
      clearActiveGpsWatch();
    invalidatePendingOsmFetches();
      const perm = await permPromise;
      // Critical on iOS Safari: permission dialogs can interrupt AudioContext, so resume & reassert right after!
      await ensureAudioRunning(true);
      if (autoStart) reassertMediaAnchor();

      const motionUnsupported = perm.orientation === 'unsupported' || perm.motion === 'unsupported';
      const motionDenied = perm.orientation === 'denied' || perm.motion === 'denied' || motionUnsupported;
      const hiddenAfterAwait = Boolean(typeof document !== 'undefined' && document.hidden);
      state.indoorFallbackControls = motionDenied;
      state.hasAbsoluteCompass = false;
      state.indoorOriginDeg = null;
      if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.reset();
      resetIndoorSensorWatchdog(nowPerf());
      attachIndoorOrientationListeners();

      const modeChanged = state.mode !== 'indoor';
      if (modeChanged) {
        if (state.tutorialStep > 0) endTutorial(false, { skipSpawn: true });
        closeStartPrompt(false);
        state.sessionConfigured = false;
        if (!autoStart && !state.running) state.hasStartedOnce = false;
        releasePortalQueue(false);
        if (typeof resetCustomZoneDraft === 'function') resetCustomZoneDraft();
        if (typeof resetLinearRouteDraft === 'function') resetLinearRouteDraft();
        state.walkGoalProgress = 0;
      }
      state.mode = 'indoor';
      state.lastBoundaryWarnAt = 0;
      if (indoorBoundaryBanner) indoorBoundaryBanner.classList.add('hidden');
      state.gpsAccuracy = null;
      let restoredIndoor = null;
      let shouldOpenIndoorSetup = false;
      if (autoStart) {
        if (indoorDriftLeash) indoorDriftLeash.resetSession(nowPerf());
        state.player.x = 0;
        state.player.y = 0;
        state.player.heading = 0;
        state.parkCenter = { x: 0, y: 0 };
        if (indoorTracker) {
          indoorTracker.onModeRestored(nowPerf(), {
            freshCenterStart: true,
            freshReference: captureCurrentIndoorReference()
          });
        }
        syncPositionRecoveryUI();
      } else if (indoorTracker) {
        restoredIndoor = indoorTracker.onModeRestored(nowPerf(), {
          freshCenterStart: false,
          currentRoomGeometry: getCurrentIndoorRoomGeometry(),
          isRunning: Boolean(state.running)
        });
        if (restoredIndoor.restoredReference) {
          state.player.x = restoredIndoor.restoredReference.x;
          state.player.y = restoredIndoor.restoredReference.y;
          state.player.heading = restoredIndoor.restoredReference.heading;
          state.parkCenter = { ...restoredIndoor.restoredReference.parkCenter };
          state.sessionConfigured = true;
        } else {
          state.player.x = 0;
          state.player.y = 0;
          state.player.heading = 0;
          state.parkCenter = { x: 0, y: 0 };
        }
        if (restoredIndoor.requiresConfirmation) {
          presentPositionConfirmationUI(restoredIndoor.state.reason || 'mode_restored_unresolved', { silent: Boolean(opts && opts.silent) });
        } else {
          if (opts && opts.fromModeSwitch && (opts.wasRunning || state.running)) {
            // Never silently establish a new indoor physical centre from an active outdoor session.
            state.running = false;
            state.sessionConfigured = false;
            stopTickLoop();
            btnStart.classList.remove('warn');
            btnStart.classList.add('primary');
            btnAnnounce.disabled = true;
            setLabelWithIcon(btnStart, state.toneStyle === 'explorer' ? t().explorerStartBtn : t().start);
            shouldOpenIndoorSetup = true;
          }
          syncPositionRecoveryUI();
        }
      } else {
        state.player.x = 0;
        state.player.y = 0;
        state.player.heading = 0;
        state.parkCenter = { x: 0, y: 0 };
        syncPositionRecoveryUI();
      }
      if (autoStart && indoorStartSuperseded) {
        return;
      }
      if (autoStart && !hiddenAfterAwait) {
        const allowIntro = Boolean(opts && (opts.allowIntroHunt === true || opts.isFirstIndoorPlay === true));
        const isFirstIntroHunt = Boolean(allowIntro && isEligibleForIntroHunt());
        state.introHunt = { active: isFirstIntroHunt, completed: !!state.introHuntCompleted, creatureId: 'cricket' };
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
        setLabelWithIcon(btnStart, t().pause);
      } else if (hiddenAfterAwait && autoStart) {
        state.sessionConfigured = true;
        state.running = false;
        if (indoorTracker) indoorTracker.onPause(nowPerf(), captureCurrentIndoorReference());
      }
      if (state.running) startTickLoop();
      else stopTickLoop();
      if (modeChanged || autoStart || state.targets.length === 0) {
        spawnParkTargets(false, { keepParkCenter: Boolean(restoredIndoor && restoredIndoor.restoredReference) });
      }
      syncSessionControlRow();
      if (!(opts && opts.keepTab)) switchTab('play');
      if (autoStart && !hiddenAfterAwait) setQuickDrawerOpen(false, 'play');
      applyLanguage();
      if (shouldOpenIndoorSetup && startPromptCard && !hiddenAfterAwait) {
        openStartPrompt();
        return;
      }
      if (hiddenAfterAwait) return;
      if (autoStart && (!audioCtx || audioCtx.state !== 'running')) {
        showAudioRecoveryBanner();
      }
      if (autoStart && state.targets.length === 0) return;
      if (autoStart) tick();
      if (opts && opts.silent) return;
      if (isPositionConfirmationRequired() || isAudioRecoveryBlocking()) return;
      if (motionDenied) {
        if (motionUnsupported) {
          speakSystem(t().msgMotionUnsupportedPlay || t().msgMotionUnsupported || t().msgMotionDenied, true);
        } else {
          speakSystem(t().msgMotionDenied, true, ['motion_denied']);
        }
      } else {
        const L = t();
        let msg;
        if (autoStart && state.introHunt && state.introHunt.active) {
          const pip = getCreatureById('cricket');
          const pipName = pip && pip.names ? (pip.names[state.lang] || pip.names.en) : 'Pip';
          msg = L.msgIntroHuntStart(pipName);
        } else if (autoStart && isIndoorRoomActive()) {
          const w = Number(state.indoorRoom.widthM || 3).toFixed(1);
          const l = Number(state.indoorRoom.lengthM || 3).toFixed(1);
          msg = `${L.lastIndoorRoom(w, l)} — ${L.msgIndoorStart}`;
        } else {
          msg = autoStart
            ? L.msgIndoorCenterReady(state.indoorRadiusM.toFixed(1), state.indoorCatchRadiusM.toFixed(1))
            : L.msgIndoorStart;
        }
        speakSystem(msg);
      }
    } finally {
      state.indoorStarting = false;
    }
  }

  async function startIndoorFromCenter(opts = {}) {
    return enableIndoorMode(true, opts);
  }

  async function enableGpsMode(opts = {}) {
    const simGeoPerm = DEV_SIM_ENABLED ? devSim.permissions.geolocation : null;
    const hasNativeGeo = ('geolocation' in navigator) && navigator.geolocation && typeof navigator.geolocation.watchPosition === 'function';
    if (simGeoPerm === 'unsupported' || (!DEV_SIM_ENABLED && !hasNativeGeo)) {
      state.permissions.geolocation = 'unsupported';
      enableSimMode({ silent: true });
      updateGpsStatusUI();
      speakSystem(t().msgGpsUnsupported, true);
      return;
    }
    if (state.gpsStarting) return;
    state.gpsStarting = true;
    try {
      initAudio();
      clearActiveGpsWatch();
    invalidatePendingOsmFetches();

      const gpsMotionPerm = await requestMotionPermissions();
      const gpsMotionDenied = Boolean(gpsMotionPerm && (gpsMotionPerm.motion === 'denied' || gpsMotionPerm.orientation === 'denied' || gpsMotionPerm.motion === 'unsupported' || gpsMotionPerm.orientation === 'unsupported'));
      await ensureAudioRunning();

      state.indoorFallbackControls = false;
      state.hasAbsoluteCompass = false;
      state.relativeFallbackOffsetDeg = 0;
      state.indoorOriginDeg = null;
      state.gpsSignalLost = false;
      state.gpsUnreliableAnnounced = false;
      attachIndoorOrientationListeners();

      if (state.tutorialStep > 0) {
        endTutorial(false, { skipSpawn: true });
      }
      // Clear any previous indoor/phone targets so they cannot be caught before GPS locks
      clearTargets();
      releasePortalQueue(false);
      closeStartPrompt(false);
      cancelIndoorRoomMapping(false, false);
      cancelStrideCalibration(false);
      resetCustomZoneDraft();
      resetLinearRouteDraft();
      state.sessionConfigured = false;
      if (!state.running) state.hasStartedOnce = false;
      if (state.mode === 'indoor' && indoorTracker) {
        indoorTracker.onModeDeactivated(nowPerf(), captureCurrentIndoorReference());
      }
      state.mode = 'gps';
      syncPositionRecoveryUI();
      if (indoorBoundaryBanner) indoorBoundaryBanner.classList.add('hidden');
      state.gpsOrigin = null;
      state.gpsLatestLatLon = null;
      state.gpsOriginAccuracy = Infinity;
      state.gpsAccuracy = null;
      state.lastGpsMoveAt = 0;
      state.lastGpsTrustedObsAt = 0;
      state.lastGpsAnyObsAt = 0;
      state.lastGpsObsEpochMs = 0;
      state.gpsReceiptLagMs = 0;
      clearOsmMapData({ statusKey: 'osmStatusIdle' });
      state.osm.origin = null;
      state.osm.fetchedCenter = null;
      state.lastDisplayedReady = null;
      state.lastOutdoorStepAt = 0;
      state.outdoorMotionSeenAt = 0;
      resetIndoorSensorWatchdog(nowPerf());
      if (typeof outdoorPdr !== 'undefined' && outdoorPdr) outdoorPdr.reset({ preserveGyroBias: false });
      state.player.x = 0;
      state.player.y = 0;
      state.parkCenter = { x: 0, y: 0 };
      simControls.classList.add('hidden');
      if (state.running) startTickLoop();
      else stopTickLoop();
      if (state.running || isOutdoorRecordingActive()) startMediaAnchor();
      applyLanguage();
      if (!(opts && opts.keepTab)) closeSettings();
      if (gpsMotionDenied && t().msgMotionDeniedOutdoor) {
        speakSystem(`${t().msgMotionDeniedOutdoor} ${t().msgGpsWait}`, true, null);
      } else {
        speakSystem(t().msgGpsWait, true, ['gps_wait']);
      }

      const myGpsSession = ++gpsSessionSeq;
      let autoFetchedOsmForOrigin = false;
      const onGpsPos = (pos) => {
        if (myGpsSession !== gpsSessionSeq || state.mode !== 'gps') return;
        if (!pos || !pos.coords) return;
        const { latitude, longitude, accuracy } = pos.coords;
        if (typeof latitude !== 'number' || !Number.isFinite(latitude) || typeof longitude !== 'number' || !Number.isFinite(longitude)) return;
        state.permissions.geolocation = 'granted';
        const nowGps = nowPerf();
        const rawObsTs = (typeof pos.timestamp === 'number' && Number.isFinite(pos.timestamp) && pos.timestamp > 1e12)
          ? pos.timestamp
          : null;
        const fixAge = rawObsTs !== null ? Math.max(0, nowEpoch() - rawObsTs) : 0;
        // Reject stale OS-cached fixes (e.g. >18s old on foreground resume) without refreshing trusted timestamp.
        if (fixAge > GPS_THRESHOLDS.gameplayMaxAgeMs) {
          recordDiag('gps', `stale_os_ts age=${Math.round(fixAge / 1000)}s`);
          return;
        }
        // Reject duplicate or out-of-order observations compared to last accepted trusted observation (OUT-001C).
        if (rawObsTs !== null && state.lastGpsObsEpochMs > 0 && rawObsTs <= state.lastGpsObsEpochMs) {
          recordDiag('gps', 'stale_or_ooo_os_ts');
          return;
        }
        const MIN_CONFIRM_SEP_MS = 750;
        const anyProgress = state.catchesTotal > 0 || state.targets.some((tg) => tg.found);
        let confirmedAfterGap = false;
        if (state.gpsPendingConfirm) {
          const pendAge = nowGps - state.gpsPendingConfirm.ts;
          const canCorroborateAcc = Number.isFinite(accuracy) && accuracy <= 25;
          if (!canCorroborateAcc) {
            if (pendAge > 12000) state.gpsPendingConfirm = null;
          } else {
            const pendDelta = Geo.gpsToMeters(latitude, longitude, state.gpsPendingConfirm);
            const pendAcc = Number.isFinite(state.gpsPendingConfirm.acc) ? state.gpsPendingConfirm.acc : 10;
            const curAcc = accuracy;
            const maxAgreeM = Math.min(20, Math.max(8, (pendAcc + curAcc) * 0.5 + (Math.max(0, pendAge) / 1000) * 2.2));
            const agreesWithPending = Math.hypot(pendDelta.x, pendDelta.y) <= maxAgreeM;
            const obsDelta = (rawObsTs !== null && state.gpsPendingConfirm.obsTs !== null)
              ? (rawObsTs - state.gpsPendingConfirm.obsTs)
              : null;
            // Require genuinely newer observation timestamp when valid timestamps are available (OUT-001C).
            if (obsDelta !== null && obsDelta <= 0) {
              recordDiag('gps', 'duplicate_or_ooo_confirm_ts');
              return;
            }
            // Require minimum temporal separation (>= 750ms) to prevent rapid correlated bursts from confirming (OUT-001D / ALPHA-02).
            if (agreesWithPending && (pendAge < MIN_CONFIRM_SEP_MS || (obsDelta !== null && obsDelta < MIN_CONFIRM_SEP_MS))) {
              recordDiag('gps', 'rapid_correlated_confirm_blocked');
              return;
            }
            if (pendAge >= MIN_CONFIRM_SEP_MS && pendAge <= 12000 && agreesWithPending) {
              confirmedAfterGap = true;
            }
            state.gpsPendingConfirm = null;
          }
        }
        const filterOpts = {
          lat: latitude,
          lon: longitude,
          acc: accuracy,
          origin: state.gpsOrigin,
          originAccuracy: state.gpsOriginAccuracy,
          playerX: state.player.x,
          playerY: state.player.y,
          playerHeading: state.player.heading,
          lastMoveAtMs: state.lastGpsMoveAt,
          lastTrustedObsAtMs: state.lastGpsTrustedObsAt,
          lastAnyObsAtMs: state.lastGpsAnyObsAt,
          nowMs: nowGps,
          confirmedAfterGap,
          canRefineOrigin: !anyProgress && state.tutorialStep === 0 && !isOutdoorRecordingActive(),
          gateBySpeed: state.running && !isOutdoorRecordingActive(),
          motionActive: Boolean(state.running && !isOutdoorRecordingActive() && state.outdoorMotionSeenAt > 0 && (nowGps - state.outdoorMotionSeenAt) <= 4000),
          recentStep: Boolean(state.lastOutdoorStepAt > 0 && (nowGps - state.lastOutdoorStepAt) <= 3200),
          headingMode: state.headingMode,
          hasAbsoluteCompass: state.hasAbsoluteCompass,
          filterState: state.gpsFilterState || (state.gpsFilterState = GpsNav.createGpsFilterState())
        };
        // Expire bounded post-gap contradiction recovery eligibility after 20s or 3 trusted follow-up fixes (OUT-001E).
        if (state.gpsRecoveryEligibility && (nowGps > state.gpsRecoveryEligibility.expiresAtMs || state.gpsRecoveryEligibility.trustedFollowups >= 3)) {
          state.gpsRecoveryEligibility = null;
          state.gpsContradiction = null;
        }
        let filt = GpsNav.filterGpsPosition(filterOpts);
        if (filt.action === 'ignore') return;
        const acc = filt.acc;
        let didContradictionRollback = false;
        // Bounded contradiction-cluster recovery is ONLY eligible following a recently accepted post-gap relocation (OUT-001D / OUT-001E).
        const isContradictionEligible = Boolean(
          state.gpsRecoveryEligibility &&
          nowGps <= state.gpsRecoveryEligibility.expiresAtMs &&
          state.gpsRecoveryEligibility.trustedFollowups < 3
        );
        if (isContradictionEligible && filt.action === 'rejected_spike' && !filt.needsConfirm && !filt.duringRefine && Number.isFinite(acc) && acc <= 25) {
          const prevC = state.gpsContradiction;
          if (prevC && (nowGps - prevC.lastTs) <= 12000) {
            const cAge = nowGps - prevC.lastTs;
            const cDelta = Geo.gpsToMeters(latitude, longitude, prevC);
            const cMaxAgree = Math.min(20, Math.max(8, (prevC.acc + acc) * 0.5 + (Math.max(0, cAge) / 1000) * 2.2));
            const cObsDelta = (rawObsTs !== null && prevC.lastObsTs !== null) ? (rawObsTs - prevC.lastObsTs) : null;
            if (Math.hypot(cDelta.x, cDelta.y) <= cMaxAgree) {
              if (cAge >= MIN_CONFIRM_SEP_MS && (cObsDelta === null || cObsDelta >= MIN_CONFIRM_SEP_MS)) {
                prevC.count += 1;
                prevC.lat = latitude;
                prevC.lon = longitude;
                prevC.acc = acc;
                prevC.lastTs = nowGps;
                prevC.lastObsTs = rawObsTs;
              }
            } else {
              state.gpsContradiction = { lat: latitude, lon: longitude, acc, count: 1, firstTs: nowGps, lastTs: nowGps, firstObsTs: rawObsTs, lastObsTs: rawObsTs };
            }
          } else {
            state.gpsContradiction = { lat: latitude, lon: longitude, acc, count: 1, firstTs: nowGps, lastTs: nowGps, firstObsTs: rawObsTs, lastObsTs: rawObsTs };
          }
          const curC = state.gpsContradiction;
          const inCooldown = state.gpsLastContradictionRecoveryAt > 0 && (nowGps - state.gpsLastContradictionRecoveryAt) < 10000;
          const reqCount = inCooldown ? 5 : 3;
          const reqSpanMs = inCooldown ? 3500 : 1500;
          const spanMs = nowGps - curC.firstTs;
          const obsSpanMs = (rawObsTs !== null && curC.firstObsTs !== null) ? (rawObsTs - curC.firstObsTs) : spanMs;
          if (curC.count >= reqCount && spanMs >= reqSpanMs && obsSpanMs >= reqSpanMs) {
            state.gpsContradiction = null;
            state.gpsRecoveryEligibility = null; // Consume eligibility on rollback to prevent oscillation
            state.gpsLastContradictionRecoveryAt = nowGps;
            didContradictionRollback = true;
            filt = GpsNav.filterGpsPosition(Object.assign({}, filterOpts, { confirmedAfterGap: true }));
            recordDiag('gps', `contradiction_recovery count=${curC.count} span=${Math.round(spanMs)}ms`);
          } else if (curC.count >= 2 && state.running && state.gpsOrigin) {
            silenceDirectionalAudioForGpsLoss();
          }
        }
        // Distinguish time since trusted movement, actual observation silence, and rejected clusters (VERIFIER-7C3D-01):
        // A cluster born physically implausible must never gain trust just by persisting, while a new returning coherent
        // cluster at a plausible pedestrian displacement over dtTrusted can recover cleanly after 3 corroborated fixes.
        // Poor-accuracy spikes (acc > 25m) are ignored here so reacquisition noise never poisons gpsRejectedClusters.
        if (!isContradictionEligible && filt.action === 'rejected_spike' && !filt.needsConfirm && !filt.duringRefine && filt.reason !== 'post_gap_low_trust' && Number.isFinite(acc) && acc <= 25) {
          if (!Array.isArray(state.gpsRejectedClusters)) state.gpsRejectedClusters = [];
          state.gpsRejectedClusters = state.gpsRejectedClusters.filter((c) => (nowGps - c.lastTs) <= 15000);
          const dtTrustedSec = state.lastGpsTrustedObsAt > 0
            ? Math.max(0, (nowGps - state.lastGpsTrustedObsAt) / 1000)
            : 0;
          const maxPlausibleM = dtTrustedSec * 2.8 + Math.min(5, acc * 0.35);
          const isPlausibleForTrustedDt = Boolean(
            dtTrustedSec >= 5 &&
            Number.isFinite(filt.jump) && filt.jump <= maxPlausibleM
          );
          let matchedImplausible = null;
          for (let i = 0; i < state.gpsRejectedClusters.length; i++) {
            const c = state.gpsRejectedClusters[i];
            const cAgeMs = Math.max(0, nowGps - c.lastTs);
            const dFirst = Geo.gpsToMeters(latitude, longitude, { lat: c.firstLat, lon: c.firstLon });
            const agreeFirst = Math.min(22, Math.max(15, (c.acc + acc) * 0.5 + 10));
            let matched = Math.hypot(dFirst.x, dFirst.y) <= agreeFirst;
            if (!matched && c.implausibleCount >= 3 && cAgeMs <= 4000) {
              const dLast = Geo.gpsToMeters(latitude, longitude, { lat: c.lat, lon: c.lon });
              const agreeLast = Math.min(18, Math.max(10, (c.acc + acc) * 0.5 + Math.min(8, (cAgeMs / 1000) * 2.2)));
              matched = Math.hypot(dLast.x, dLast.y) <= agreeLast;
            }
            if (matched) {
              matchedImplausible = c;
              break;
            }
          }
          if (matchedImplausible) {
            const prevAgeMs = Math.max(0, nowGps - matchedImplausible.lastTs);
            if (!isPlausibleForTrustedDt) matchedImplausible.implausibleCount += 1;
            if (matchedImplausible.implausibleCount >= 3 && prevAgeMs <= 4000) {
              matchedImplausible.lat = latitude;
              matchedImplausible.lon = longitude;
              matchedImplausible.acc = acc;
            }
            matchedImplausible.lastTs = nowGps;
            matchedImplausible.lastObsTs = rawObsTs;
            matchedImplausible.count += 1;
            if (state.gpsInterferenceRecovery && (nowGps - state.gpsInterferenceRecovery.lastTs) > 12000) {
              state.gpsInterferenceRecovery = null;
            }
          } else {
            if (!isPlausibleForTrustedDt) {
              state.gpsRejectedClusters.push({
                firstLat: latitude,
                firstLon: longitude,
                lat: latitude,
                lon: longitude,
                acc,
                firstTs: nowGps,
                lastTs: nowGps,
                firstObsTs: rawObsTs,
                lastObsTs: rawObsTs,
                count: 1,
                implausibleCount: 1
              });
              if (state.gpsRejectedClusters.length > 16) {
                let evictIdx = 0;
                for (let i = 1; i < state.gpsRejectedClusters.length; i++) {
                  const a = state.gpsRejectedClusters[i];
                  const b = state.gpsRejectedClusters[evictIdx];
                  if (a.count < b.count || (a.count === b.count && a.lastTs < b.lastTs)) {
                    evictIdx = i;
                  }
                }
                state.gpsRejectedClusters.splice(evictIdx, 1);
              }
            } else {
              const prevR = state.gpsInterferenceRecovery;
              if (prevR && (nowGps - prevR.lastTs) <= 12000) {
                const rAge = nowGps - prevR.lastTs;
                const rObsDelta = (rawObsTs !== null && prevR.lastObsTs !== null) ? (rawObsTs - prevR.lastObsTs) : null;
                if (rObsDelta !== null && rObsDelta <= 0) {
                  recordDiag('gps', 'duplicate_or_ooo_interference_ts');
                  return;
                }
                const rDelta = Geo.gpsToMeters(latitude, longitude, prevR);
                const rMaxAgree = Math.min(20, Math.max(8, (prevR.acc + acc) * 0.5 + (Math.max(0, rAge) / 1000) * 2.2));
                if (Math.hypot(rDelta.x, rDelta.y) <= rMaxAgree) {
                  if (rAge >= MIN_CONFIRM_SEP_MS && (rObsDelta === null || rObsDelta >= MIN_CONFIRM_SEP_MS)) {
                    prevR.count += 1;
                    prevR.lat = latitude;
                    prevR.lon = longitude;
                    prevR.acc = acc;
                    prevR.lastTs = nowGps;
                    prevR.lastObsTs = rawObsTs;
                  }
                } else {
                  state.gpsInterferenceRecovery = { lat: latitude, lon: longitude, acc, count: 1, firstTs: nowGps, lastTs: nowGps, firstObsTs: rawObsTs, lastObsTs: rawObsTs };
                }
              } else {
                state.gpsInterferenceRecovery = { lat: latitude, lon: longitude, acc, count: 1, firstTs: nowGps, lastTs: nowGps, firstObsTs: rawObsTs, lastObsTs: rawObsTs };
              }
              const curR = state.gpsInterferenceRecovery;
              const rSpanMs = nowGps - curR.firstTs;
              const rObsSpanMs = (rawObsTs !== null && curR.firstObsTs !== null) ? (rawObsTs - curR.firstObsTs) : rSpanMs;
              if (curR.count >= 3 && rSpanMs >= 1500 && rObsSpanMs >= 1500) {
                state.gpsInterferenceRecovery = null;
                state.gpsRejectedClusters = [];
                filt = GpsNav.filterGpsPosition(Object.assign({}, filterOpts, { confirmedAfterGap: true }));
                recordDiag('gps', `interference_cluster_recovery count=${curR.count} span=${Math.round(rSpanMs)}ms dtTrusted=${Math.round(dtTrustedSec)}s`);
              } else if (state.running && state.gpsOrigin) {
                silenceDirectionalAudioForGpsLoss();
              }
            }
          }
        }
        const isAcceptedFix = filt.action === 'lock' || filt.action === 'refine' || filt.action === 'move' || filt.action === 'jitter';
        if (isAcceptedFix) {
          state.gpsPendingConfirm = null;
          state.gpsContradiction = null;
          state.gpsInterferenceRecovery = null;
          state.gpsRejectedClusters = [];
          if (filt.action === 'move' && filt.isRecovery) {
            state.gpsRecoveryAwaitingFollowup = true;
          } else {
            state.gpsRecoveryAwaitingFollowup = false;
          }
          if (filt.action === 'move' && filt.isRecovery && !didContradictionRollback) {
            // Open bounded recovery eligibility window (20s or 3 trusted follow-up fixes) after a post-gap relocation.
            state.gpsRecoveryEligibility = {
              acceptedAtMs: nowGps,
              expiresAtMs: nowGps + 20000,
              trustedFollowups: 0,
              prevX: filt.prevX,
              prevY: filt.prevY
            };
          } else if (filt.action === 'lock' || filt.action === 'refine') {
            state.gpsRecoveryEligibility = null;
          } else if (state.gpsRecoveryEligibility && (filt.action === 'move' || filt.action === 'jitter')) {
            state.gpsRecoveryEligibility.trustedFollowups += 1;
            if (state.gpsRecoveryEligibility.trustedFollowups >= 3) {
              state.gpsRecoveryEligibility = null;
            }
          }
        }
        if (isAcceptedFix || filt.action === 'low_accuracy') {
          state.gpsAccuracy = Number.isFinite(acc) ? acc : null;
        }
        if (filt.action === 'low_accuracy') {
          if (state.running && state.gpsOrigin) silenceDirectionalAudioForGpsLoss();
          if (state.running && state.gpsOrigin && !state.gpsUnreliableAnnounced && !isBrowsingMenus()) {
            state.gpsUnreliableAnnounced = true;
            speakSystem(t().msgGpsUnreliableStop, true);
          }
          if (!isBrowsingMenus()) {
            updateGpsStatusUI();
            renderUI(undefined, true);
          }
          return;
        }
        if (filt.action === 'rejected_spike' && filt.needsConfirm) {
          state.gpsPendingConfirm = { lat: latitude, lon: longitude, acc, ts: nowGps, obsTs: rawObsTs };
          if (state.running && state.gpsOrigin) silenceDirectionalAudioForGpsLoss();
          recordDiag('gps', `gap_confirm_pending jump=${Math.round(filt.jump || 0)}m acc=${Math.round(acc)}m`);
          if (!isBrowsingMenus()) {
            updateGpsStatusUI();
            renderUI(undefined, true);
          }
          return;
        }
        if (isAcceptedFix) {
          const wasInterrupted = Boolean(state.gpsSignalLost || state.gpsUnreliableAnnounced);
          state.lastGpsTrustedObsAt = nowGps;
          state.lastGpsAnyObsAt = nowGps;
          if (rawObsTs !== null) state.lastGpsObsEpochMs = rawObsTs;
          state.gpsReceiptLagMs = fixAge;
          state.gpsLatestLatLon = { lat: latitude, lon: longitude, acc, ts: nowGps - fixAge, lagMs: fixAge };
          if (wasInterrupted && acc <= GPS_THRESHOLDS.gameplayMaxAccM) {
            state.gpsSignalLost = false;
            state.gpsUnreliableAnnounced = false;
            updateContinuousSpeechDucking();
            if (!isBrowsingMenus()) {
              const myRecSeq = ++gpsRecoveryAnnounceSeq;
              const rem = getCurrentAdventureObjectiveReminder();
              const recMsg = typeof t().msgGpsRecoveredObjective === 'function' ? t().msgGpsRecoveredObjective(rem) : t().msgGpsRecovered;
              state.boundaryPriorityUntil = Math.max(state.boundaryPriorityUntil || 0, nowGps + 2500);
              const hasRecordedRecoveryClip = Boolean(!chkSrMode.checked && chkSpeech.checked && audioCtx && voiceBus && EMBEDDED_AUDIO.tts && EMBEDDED_AUDIO.tts[`${state.lang}|sys|gps_recovered`]);
              const onRecoveredClipEnd = (hasRecordedRecoveryClip && rem) ? () => {
                if (myRecSeq !== gpsRecoveryAnnounceSeq || !state.running || state.mode !== 'gps' || !isGpsReady() || isBrowsingMenus() || state.activeRiddle || state.activeMovement || chkSrMode.checked) return;
                const liveRem = getCurrentAdventureObjectiveReminder();
                if (liveRem) speakSystem(liveRem, false, null, true);
              } : null;
              speakSystem(recMsg, true, ['gps_recovered'], false, onRecoveredClipEnd);
            }
          }
        }

        const syncGpsPresetForOrigin = (origin) => {
          if (!state.osm.preset) return false;
          const offMap = getOfflinePresetMap(state.osm.preset);
          const presetOrigin = (offMap && offMap.origin) || OSM_PRESETS[state.osm.preset];
          if (!presetOrigin) return false;
          const d = Geo.gpsToMeters(origin.lat, origin.lon, presetOrigin);
          const distM = Math.hypot(d.x, d.y);
          const maxDist = offMap ? ((offMap.radiusM || 3000) + 300) : 2500;
          if (distM > maxDist) {
            const prevPreset = state.osm.preset;
            const L = t();
            const presetLabelMap = {
              klambratun: L.presetKlambratun,
              laugardalur: L.presetLaugardalur,
              tjornin: L.presetTjornin,
              vedurstofuhaed: L.presetVedurstofuhaed,
              raudavatn: L.presetRaudavatn,
              oskjuhlid: L.presetOskjuhlid
            };
            const presetName = (offMap && offMap.name) || presetLabelMap[prevPreset] || prevPreset;
            state.osm.preset = '';
            clearOsmMapData({ statusKey: 'osmStatusIdle' });
            if (osmPresetSelect) setValIfChanged(osmPresetSelect, '');
            if (state.osm.autoFlippedPathsOnly) {
              state.osm.mode = 'parks_paths';
              state.osm.autoFlippedPathsOnly = false;
              if (osmModeSelect) setValIfChanged(osmModeSelect, 'parks_paths');
            }
            savePrefs();
            if (!isBrowsingMenus()) updateOsmStatusUI();
            if (typeof L.msgOsmOutOfArea === 'function') {
              const outMsg = L.msgOsmOutOfArea(presetName);
              addLog(outMsg);
              if (!isBrowsingMenus()) speakSystem(outMsg, false);
            }
            return false;
          }
          if (offMap && state.osm.mode !== 'off') {
            applyOfflinePresetPaths(state.osm.preset, origin, { quiet: true, fallbackToPresetOrigin: false });
            return true;
          }
          return false;
        };

        if (filt.action === 'lock') {
          invalidatePendingOsmFetches();
          recordDiag('gps', `lock acc=${Math.round(acc)}m`);
          state.gpsOrigin = filt.origin;
          state.gpsOriginAccuracy = filt.originAccuracy;
          state.player.x = 0;
          state.player.y = 0;
          state.lastGpsMoveAt = nowGps;
          reprojectActiveCustomZone();
          reprojectActiveLinearRoute({ anchorHome: true });
          if (state.linearRoute && state.linearRoute.recording && (state.linearRoute.draftPoints.length === 0 || (state.linearRoute.draftPoints.length === 1 && !state.linearRoute.draftPoints[0].hasRealGps))) {
            state.linearRoute.draftPoints = [{ lat: latitude, lon: longitude, acc, auto: false, hasRealGps: true }];
            state.linearRoute.prevLegPt = { lat: latitude, lon: longitude };
            renderLinearRouteUI();
          }
          const appliedOfflinePreset = syncGpsPresetForOrigin(state.gpsOrigin);
          if (state.tutorialStep === 0) spawnParkTargets(true);
          addLog(`GPS lock (±${Math.round(acc)}m)`);
          if (state.osm.mode !== 'off' && !appliedOfflinePreset && !autoFetchedOsmForOrigin) {
            autoFetchedOsmForOrigin = true;
            fetchOsmMapForOrigin(state.gpsOrigin);
          }
        } else if (filt.action === 'refine') {
          invalidatePendingOsmFetches();
          state.gpsOrigin = filt.origin;
          state.gpsOriginAccuracy = filt.originAccuracy;
          state.player.x = 0;
          state.player.y = 0;
          state.lastGpsMoveAt = nowGps;
          reprojectActiveCustomZone();
          reprojectActiveLinearRoute({ anchorHome: true });
          const appliedOfflinePreset = syncGpsPresetForOrigin(state.gpsOrigin);
          if (!appliedOfflinePreset) {
            if (state.osm.mode !== 'off' && state.osm.autoOfflinePack && getOfflinePresetMap(state.osm.autoOfflinePack)) {
              applyOfflinePresetPaths(state.osm.autoOfflinePack, state.gpsOrigin, { quiet: true, fallbackToPresetOrigin: false });
            } else if (state.osm.active && state.osm.origin && Number.isFinite(state.osm.origin.lat) && Number.isFinite(state.osm.origin.lon)) {
              const shift = Geo.gpsToMeters(state.osm.origin.lat, state.osm.origin.lon, state.gpsOrigin);
              if (Math.hypot(shift.x, shift.y) > 0.01) {
                const shifted = translateOsmLocalData(state.osm, shift.x, shift.y);
                applyOsmDataToState(shifted, state.gpsOrigin);
                state.osm.fetchedCenter = { x: 0, y: 0 };
              }
            }
          }
          spawnParkTargets(false);
          addLog(`GPS refined (±${Math.round(acc)}m)`);
          if (state.osm.mode !== 'off' && !appliedOfflinePreset) {
            const keepExisting = Boolean(state.osm.active);
            fetchOsmMapForOrigin(state.gpsOrigin, { quiet: keepExisting, preserveExistingOnError: keepExisting });
          }
        } else if (filt.action === 'rejected_spike') {
          if (!filt.needsConfirm && filt.reason !== 'post_gap_low_trust') {
            state.lastGpsAnyObsAt = nowGps;
          }
          recordDiag('gps', `spike jump=${Math.round(filt.jump || 0)}m acc=${Math.round(acc)}m`);
          if (!isBrowsingMenus()) {
            updateGpsStatusUI();
            renderUI(undefined, true);
          }
          return;
        } else if (filt.action === 'move') {
          if (filt.jump >= 2.0) dismissLevelBanner();
          state.lastGpsMoveAt = nowGps;
          if (!filt.isRecovery) {
            recordPlayerMovement(filt.prevX, filt.prevY, filt.x, filt.y, filt.walkCredit);
          }
          state.player.x = filt.x;
          state.player.y = filt.y;
          if (!filt.isRecovery && state.linearRoute && state.linearRoute.recording) {
            feedLinearRouteGpsPoint(latitude, longitude, acc);
          }
          if (!filt.isRecovery && state.customZone && state.customZone.phase === 'recording' && GpsNav.checkLoopCloseAlert(state.customZone.draftCorners, latitude, longitude, state.customZone.announcedLoopClose, 5.5)) {
            state.customZone.announcedLoopClose = true;
            playZoneLoopClosePing();
            haptic([25, 35, 25]);
            speakSystem(t().msgZoneNearStart, false, ['zone_near_start']);
          }
          if (filt.headingUpdated) {
            state.player.heading = filt.heading;
          }
          // Slide offline recorded preset path window along with the walker across the 3 km area (zero network)
          const activeOfflineKey = getOfflinePresetMap(state.osm.preset)
            ? state.osm.preset
            : (getOfflinePresetMap(state.osm.autoOfflinePack) ? state.osm.autoOfflinePack : '');
          if (state.osm.mode !== 'off' && activeOfflineKey && state.tutorialStep === 0) {
            const fc = state.osm.fetchedCenter || { x: 0, y: 0 };
            if (Math.hypot(filt.x - fc.x, filt.y - fc.y) >= 65) {
              applyOfflinePresetPaths(activeOfflineKey, state.gpsOrigin, { quiet: true, fallbackToPresetOrigin: false });
            }
          }
          if (state.running && !filt.isRecovery) tick();
        }
        if (!isBrowsingMenus()) {
          updateGpsStatusUI();
          renderUI(undefined, true);
        }
      };

      const onGpsErr = (err) => {
        if (myGpsSession !== gpsSessionSeq || state.mode !== 'gps') return;
        const code = err && typeof err.code === 'number' ? err.code : 2;
        const detail = err && err.message ? err.message : 'unavailable';
        addLog(`GPS (${code}): ${detail}`);
        if (code === 1) {
          state.permissions.geolocation = 'denied';
          clearActiveGpsWatch();
          invalidatePendingOsmFetches();
          enableSimMode({ silent: true });
          updateGpsStatusUI();
          speakSystem(t().msgGpsDenied, true);
          return;
        }
        if (!state.gpsSignalLost) {
          state.gpsSignalLost = true;
          if (state.gpsFilterState) GpsNav.resetGpsFilterState(state.gpsFilterState);
          silenceDirectionalAudioForGpsLoss();
          if (!isBrowsingMenus()) {
            state.lastDisplayedReady = false;
            updateGpsStatusUI();
            state.gpsUnreliableAnnounced = Boolean(state.running && state.gpsOrigin);
            speakSystem(state.gpsUnreliableAnnounced ? t().msgGpsUnreliableStop : t().msgGpsError, true);
          }
        }
      };

      if (DEV_SIM_ENABLED && (simGeoPerm !== null || !hasNativeGeo)) {
        state.gpsWatchId = devSim.geoWatchNextId++;
        state.gpsWatchIsSim = true;
        devSim.geoWatchSuccess = onGpsPos;
        devSim.geoWatchError = onGpsErr;
        if (simGeoPerm === 'denied') {
          onGpsErr({ code: 1, message: 'User denied Geolocation' });
        }
      } else {
        devSim.geoWatchSuccess = DEV_SIM_ENABLED ? onGpsPos : null;
        devSim.geoWatchError = DEV_SIM_ENABLED ? onGpsErr : null;
        state.gpsWatchIsSim = false;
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
      if (state.tutorialStep > 0) {
        endTutorial(false, { skipSpawn: true });
        clearTargets();
      }
      releasePortalQueue(false);
      state.walkGoalProgress = 0;
    }
    resetCustomZoneDraft();
    resetLinearRouteDraft();
    clearActiveGpsWatch();
    invalidatePendingOsmFetches();
    window.removeEventListener('deviceorientationabsolute', handleOrientation, true);
    window.removeEventListener('deviceorientation', handleOrientation, true);
    window.removeEventListener('devicemotion', handleDeviceMotionEvent);
    if (state.mode === 'indoor' && indoorTracker) {
      indoorTracker.onModeDeactivated(nowPerf(), captureCurrentIndoorReference());
    }
    state.mode = 'sim';
    syncPositionRecoveryUI();
    if (indoorBoundaryBanner) indoorBoundaryBanner.classList.add('hidden');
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
    clearPendingTutorialAction();
    state.tutorialStep = 0;
    tutorialCard.classList.add('hidden');
    if (!state.running) state.hasStartedOnce = false;
    state.score = 0;
    state.starTokens = 0;
    state.level = 1;
    saveScoreRecord(0, 1, { resetStars: true });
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
    spawnParkTargets(false, { keepParkCenter: state.mode === 'indoor' });
    renderLevelRules();
    applyLanguage();
    if (announce) speakSystem(t().msgScoreReset);
  }

  btnCallHome.addEventListener('click', () => { toggleCallHome(); });
  btnCalibrateHeading.addEventListener('click', () => { calibrateHeadingForward(); });
  if (btnCalibrateHeadingIndoor) btnCalibrateHeadingIndoor.addEventListener('click', () => { calibrateHeadingForward(); });
  btnVictoryCollection.addEventListener('click', openCollection);
  btnPlayAgain.addEventListener('click', () => {
    const wasLevelBanner = Boolean(state.levelBannerOpen);
    dismissLevelBanner();
    // Continue from a level-up banner must preserve player position, carried creatures, deferred respawns, and pending portal delivery.
    if (wasLevelBanner || state.carriedCreatures.length > 0 || state.deferredPortalRespawn) {
      renderUI(undefined, true);
      return;
    }
    if (state.targets.filter((tg) => !tg.found).length === 0 && state.pendingRespawns.length === 0) {
      if (state.mode === 'sim') { state.player.x = 0; state.player.y = 0; }
      spawnParkTargets(true, { keepParkCenter: state.mode === 'indoor' });
    } else {
      renderUI(undefined, true);
    }
  });
  btnResetScore.addEventListener('click', () => {
    if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(t().resetScoreConfirm)) {
      return;
    }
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

  if (btnCopyDiag) {
    btnCopyDiag.addEventListener('click', async () => {
      const report = buildDiagnosticsReport();
      let copied = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(report);
          copied = true;
        }
      } catch (_) {}
      const msg = copied ? t().diagCopied : (t().diagCopyFailed || report.slice(0, 140));
      if (copied && typeof playHeadsetAck === 'function') playHeadsetAck();
      addLog(msg);
      speakSystem(msg, true);
    });
  }

  const ALLOWED_REPORT_CATEGORIES = new Set([
    'sound', 'movement', 'direction', 'screen_reader', 'gps', 'story', 'offline', 'freeze', 'other'
  ]);

  function getGeneralPlatformCategory() {
    const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
    if (/Android/i.test(ua)) return 'Android';
    if (/Mobile/i.test(ua)) return 'Mobile';
    return 'Browser';
  }

  const ALLOWED_DIAG_EVENT_TAGS = new Set([
    'info', 'error', 'audio', 'gps', 'motion', 'sensor', 'story', 'riddle',
    'movement', 'boundary', 'storage', 'offline', 'permission', 'practice', 'tutorial', 'portal'
  ]);
  const ALLOWED_PLATFORMS = new Set(['iOS', 'Android', 'Mobile', 'Browser']);
  const ALLOWED_MODES = new Set(['indoor', 'gps', 'sim']);
  const ALLOWED_AGES = new Set(['under6', 'age6to12', 'adult']);
  const ALLOWED_TONES = new Set(['auto', 'kid', 'explorer']);
  const ALLOWED_AUDIO_STATES = new Set(['running', 'suspended', 'interrupted', 'closed', 'idle']);
  const ALLOWED_PERMS = new Set(['granted', 'denied', 'prompt', 'unsupported', 'unknown', 'pending']);
  const ALLOWED_GPS_BUCKETS = new Set(['none', '<=10m', '11-30m', '>30m']);
  const MAX_PENDING_BUG_REPORTS = 5;

  function inferReportCategory(rawCategory, typedNote) {
    if (ALLOWED_REPORT_CATEGORIES.has(rawCategory) && rawCategory !== 'other') return rawCategory;
    const s = String(typedNote || '').toLowerCase();
    // Check screen-reader/accessibility keywords BEFORE sound so "VoiceOver lost focus" is never misclassified as sound.
    if (/voiceover|talkback|screen\s*reader|focus|fókus|skjáles|skærmlæs|a11y|aðgeng|tilgæng/.test(s)) return 'screen_reader';
    if (/movement|step|walk|motion|gyro|skref|ganga|hreyf|skridt|bevæg/.test(s)) return 'movement';
    if (/dir|turn|compass|north|heading|stefn|snún|retning|drej/.test(s)) return 'direction';
    if (/sound|audio|voice|speech|hljóð|tal|lyd/.test(s)) return 'sound';
    if (/gps|outdoor|úti|uden/.test(s)) return 'gps';
    if (/story|chapter|saga|kafl|historie|kapitel/.test(s)) return 'story';
    if (/offline|cache|netteng|án nets/.test(s)) return 'offline';
    if (/freeze|frozen|stuck|crash|stopp|fros/.test(s)) return 'freeze';
    return ALLOWED_REPORT_CATEGORIES.has(rawCategory) ? rawCategory : 'other';
  }

  function sanitizeSafeDiagnosticsObject(parsed) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const permsIn = (parsed.perms && typeof parsed.perms === 'object' && !Array.isArray(parsed.perms)) ? parsed.perms : {};
    const countsIn = (parsed.eventCounts && typeof parsed.eventCounts === 'object' && !Array.isArray(parsed.eventCounts)) ? parsed.eventCounts : {};
    const safeCounts = {};
    for (const k of Object.keys(countsIn)) {
      if (ALLOWED_DIAG_EVENT_TAGS.has(k)) {
        const n = Number(countsIn[k]);
        if (Number.isFinite(n) && n >= 0) safeCounts[k] = Math.min(9999, Math.floor(n));
      }
    }
    // Reconstruct strictly from allowlisted fields; discard all unknown or injected properties.
    return {
      schema: 'safe-v2',
      platform: ALLOWED_PLATFORMS.has(parsed.platform) ? parsed.platform : getGeneralPlatformCategory(),
      mode: ALLOWED_MODES.has(parsed.mode) ? parsed.mode : 'indoor',
      lang: ['is', 'en', 'da'].includes(parsed.lang) ? parsed.lang : 'is',
      ageProfile: ALLOWED_AGES.has(parsed.ageProfile) ? parsed.ageProfile : 'age6to12',
      toneStyle: ALLOWED_TONES.has(parsed.toneStyle) ? parsed.toneStyle : 'auto',
      srMode: Boolean(parsed.srMode),
      speechOn: Boolean(parsed.speechOn),
      portalOn: Boolean(parsed.portalOn),
      audioState: ALLOWED_AUDIO_STATES.has(parsed.audioState) ? parsed.audioState : 'idle',
      perms: {
        motion: ALLOWED_PERMS.has(permsIn.motion) ? permsIn.motion : 'unknown',
        orientation: ALLOWED_PERMS.has(permsIn.orientation) ? permsIn.orientation : 'unknown',
        geo: ALLOWED_PERMS.has(permsIn.geo) ? permsIn.geo : 'unknown'
      },
      gpsAccuracyBucket: ALLOWED_GPS_BUCKETS.has(parsed.gpsAccuracyBucket) ? parsed.gpsAccuracyBucket : 'none',
      indoorAreaType: parsed.indoorAreaType === 'room' ? 'room' : 'radius',
      catchesTotal: Number.isFinite(Number(parsed.catchesTotal)) ? Math.max(0, Math.min(99999, Math.floor(Number(parsed.catchesTotal)))) : 0,
      level: Number.isFinite(Number(parsed.level)) ? Math.max(1, Math.min(10, Math.floor(Number(parsed.level)))) : 1,
      eventCounts: safeCounts
    };
  }

  function buildTransmissibleDiagnostics() {
    const gpsReadiness = (typeof getGpsReadinessState === 'function') ? getGpsReadinessState() : null;
    const gpsAcc = Number(state.gpsAccuracy);
    const hasUsableGpsAcc = Boolean(
      Number.isFinite(gpsAcc) && gpsAcc > 0 &&
      (Boolean(gpsReadiness && gpsReadiness.ready) || Boolean(state.gpsOrigin && state.gpsLatestLatLon))
    );
    const gpsBucket = !hasUsableGpsAcc
      ? 'none'
      : (gpsAcc <= 10 ? '<=10m' : (gpsAcc <= 30 ? '11-30m' : '>30m'));
    const eventCounts = {};
    if (diag && typeof diag.getEventCounts === 'function') {
      const rawCounts = diag.getEventCounts();
      for (const k of Object.keys(rawCounts || {})) {
        if (ALLOWED_DIAG_EVENT_TAGS.has(k)) {
          eventCounts[k] = Math.min(9999, Math.floor(Number(rawCounts[k]) || 0));
        }
      }
    }
    const safeObj = sanitizeSafeDiagnosticsObject({
      schema: 'safe-v2',
      platform: getGeneralPlatformCategory(),
      mode: state.mode,
      lang: state.lang,
      ageProfile: state.ageProfile,
      toneStyle: state.toneStyle,
      srMode: Boolean(chkSrMode && chkSrMode.checked),
      speechOn: Boolean(chkSpeech && chkSpeech.checked),
      portalOn: Boolean(isHomePortalActive()),
      audioState: audioCtx ? audioCtx.state : 'idle',
      perms: {
        motion: state.permissions.motion || 'unknown',
        orientation: state.permissions.orientation || 'unknown',
        geo: state.permissions.geolocation || 'unknown'
      },
      gpsAccuracyBucket: gpsBucket,
      indoorAreaType: isIndoorRoomActive() ? 'room' : 'radius',
      catchesTotal: Number(state.catchesTotal) || 0,
      level: Number(state.level) || 1,
      eventCounts
    });
    return JSON.stringify(safeObj);
  }

  function scrubReportCoords(str) {
    return String(str || '')
      // Encoded map-sharing links, URLs, and base64 JSON payloads (zero location-bearing links may leave the phone)
      .replace(/https?:\/\/\S+/gi, '[redacted-url]')
      .replace(/\b(?:share|route|zone)=[A-Za-z0-9_~.%-]{8,}/gi, '[redacted-share]')
      .replace(/\beyJ[A-Za-z0-9_=-]{8,}/g, '[redacted-token]')
      // geo: URI and URL-embedded coordinates (@64.14,-21.94, q=, ll=, center=, bbox=, mlat/mlon)
      .replace(/geo:\s*-?\d{1,2}[.,]\d+\s*[,;]\s*-?\d{1,3}[.,]\d+/gi, '[redacted-coords]')
      .replace(/(@|[?&](?:q|ll|sll|center|point|loc|bbox)=)-?\d{1,3}[.,]\d{2,}(?:\s*[,;+\s]\s*-?\d{1,3}[.,]\d{2,})+/gi, '$1[redacted-coords]')
      .replace(/([?&](?:mlat|mlon|lat|lon|lng)=)-?\d{1,3}[.,]\d+/gi, '$1[redacted]')
      // Degrees, minutes, seconds (DMS) with international, Icelandic (A/V), or Danish (Ø/V) compass letters
      .replace(/(?:\b[NSEWAVØ]\s*)?\d{1,3}\s*°\s*\d{1,2}\s*['′]\s*\d{1,2}(?:[.,]\d+)?\s*["″]?\s*[NSEWAVØ]?\b/gi, '[redacted-coords]')
      // Degrees and decimal minutes (DDM) e.g. "64° 08.796' N, 21° 56.556' W" or "N 64° 08,796 V"
      .replace(/(?:\b[NSEWAVØ]\s*)?\d{1,3}\s*°\s*\d{1,2}[.,]\d+\s*['′]?\s*[NSEWAVØ]?\b/gi, '[redacted-coords]')
      // Compass-letter decimal degrees (international N/S/E/W, Icelandic N/S/A/V, Danish N/S/Ø/V)
      .replace(/\b[NS]\s*\d{1,2}[.,]\d{2,}\s*°?\s*[,;/\s]+\s*[EWAVØ]\s*\d{1,3}[.,]\d{2,}\s*°?/gi, '[redacted-coords]')
      .replace(/\b\d{1,2}[.,]\d{2,}\s*°?\s*[NS]\s*[,;/\s]+\s*\d{1,3}[.,]\d{2,}\s*°?\s*[EWAVØ]\b/gi, '[redacted-coords]')
      .replace(/\b\d{1,3}[.,]\d{2,}\s*°?\s*[NSEWAVØ]\b/gi, '[redacted-coords]')
      // Plain decimal / decimal-comma / semicolon coordinate pairs
      .replace(/(^|[^0-9])-?\d{1,2}[.,]\d{3,}\s*[,;/\s]\s*-?\d{1,3}[.,]\d{3,}(?=$|[^0-9])/g, '$1[redacted-coords]')
      // Labelled coordinates (English, Icelandic, Danish)
      .replace(/\b(lat|lon|lng|latitude|longitude|breidd|lengd|bbox)\s*[:=]\s*-?\d{1,3}[.,]\d+(?:\s*,\s*-?\d{1,3}[.,]\d+)*/gi, '$1:[redacted]')
      // Private room/zone/route names
      .replace(/\b(room|zone|route)\s*[:=]\s*"[^"]*"/gi, '$1:[redacted]');
  }

  function sanitizeBugReportPayload(raw) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    const category = inferReportCategory(src.category, src.note);
    // Strict allowlist: never transmit unrestricted free-text notes, raw URLs, raw user-agent, private names, or unknown fields.
    let safeDiagObj = null;
    if (typeof src.diagnostics === 'string' && src.diagnostics.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(src.diagnostics);
        if (parsed && parsed.schema === 'safe-v2') {
          safeDiagObj = sanitizeSafeDiagnosticsObject(parsed);
        }
      } catch (_) {}
    } else if (src.diagnostics && typeof src.diagnostics === 'object' && src.diagnostics.schema === 'safe-v2') {
      safeDiagObj = sanitizeSafeDiagnosticsObject(src.diagnostics);
    }
    const safeDiag = safeDiagObj ? JSON.stringify(safeDiagObj) : buildTransmissibleDiagnostics();
    return {
      clientId: String(src.clientId || `rep-${nowEpoch()}-${Math.random().toString(36).slice(2, 8)}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
      version: String(src.version || 'dev').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 32),
      lang: ['is', 'en', 'da'].includes(src.lang) ? src.lang : state.lang,
      mode: ['indoor', 'gps', 'sim'].includes(src.mode) ? src.mode : state.mode,
      srMode: Boolean(src.srMode),
      category,
      device: getGeneralPlatformCategory(),
      note: `category:${category}`,
      diagnostics: safeDiag
    };
  }

  let pendingBugReportsMem = null;

  function loadPendingBugReports() {
    try {
      const raw = safeStore.getItem(PENDING_REPORT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const arr = Array.isArray(parsed) ? parsed : (parsed && typeof parsed === 'object' ? [parsed] : []);
        const clean = arr.filter((x) => x && typeof x === 'object').map((x) => sanitizeBugReportPayload(x));
        pendingBugReportsMem = clean;
        return clean;
      }
    } catch (_) {}
    return Array.isArray(pendingBugReportsMem) ? pendingBugReportsMem.map((x) => sanitizeBugReportPayload(x)) : [];
  }

  function savePendingBugReports(list) {
    const clean = Array.isArray(list) ? list.slice(0, MAX_PENDING_BUG_REPORTS).map((x) => sanitizeBugReportPayload(x)) : [];
    pendingBugReportsMem = clean;
    try {
      if (!clean.length) {
        safeStore.removeItem(PENDING_REPORT_KEY);
        return { ok: true, durable: true };
      }
      safeStore.setItem(PENDING_REPORT_KEY, JSON.stringify(clean));
      const durable = safeStore.getItem(PENDING_REPORT_KEY) !== null;
      return { ok: true, durable };
    } catch (_) {
      return { ok: false, durable: false };
    }
  }

  function enqueuePendingBugReport(payload) {
    const queue = loadPendingBugReports();
    const cleanPayload = sanitizeBugReportPayload(payload);
    const cid = cleanPayload.clientId;
    const existingIdx = cid ? queue.findIndex((item) => item && item.clientId === cid) : -1;
    if (existingIdx >= 0) {
      queue[existingIdx] = cleanPayload;
      return savePendingBugReports(queue);
    }
    // Never silently discard the oldest queued report when queue reaches capacity.
    if (queue.length >= MAX_PENDING_BUG_REPORTS) {
      return { ok: false, durable: false, reason: 'queue_full' };
    }
    queue.push(cleanPayload);
    return savePendingBugReports(queue);
  }

  function removePendingBugReportById(clientId) {
    if (!clientId) return;
    const queue = loadPendingBugReports().filter((item) => item && item.clientId !== clientId);
    savePendingBugReports(queue);
  }

  function hasPendingBugReport() {
    return loadPendingBugReports().length > 0;
  }

  function updateBetaBannerLabel() {
    const L = t();
    const count = loadPendingBugReports().length;
    let label = L.betaBannerSummary;
    if (count > 1 && typeof L.betaBannerPendingCount === 'function') {
      label = L.betaBannerPendingCount(count);
    } else if (count === 1) {
      label = L.betaBannerPending || L.betaBannerSummary;
    }
    const el = $('betaBannerSummary');
    if (el) setTextIfChanged(el, label);
  }

  function isValidBugReportAck(res, data) {
    if (!res || !res.ok) return false;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    if (data.ok !== true) return false;
    return typeof data.id === 'string' && data.id.trim().length > 0;
  }

  function setReportStatus(msg, statusEl, sysKeys = null) {
    const targetEl = statusEl || reportStatusText;
    if (targetEl) setTextIfChanged(targetEl, msg);
    addLog(msg);
    speakSystem(msg, true, sysKeys);
  }

  let bugReportSending = false;
  async function submitBugReport(noteEl, statusEl, categoryEl = null) {
    if (bugReportSending) return;
    const typedNote = noteEl ? String(noteEl.value || '').trim().slice(0, 300) : '';
    const selectedCategory = categoryEl && categoryEl.value ? String(categoryEl.value) : null;
    if (typedNote) {
      // Retain unrestricted notes strictly locally; only structured category + allowlisted diagnostics are transmitted
      try {
        const prev = JSON.parse(safeStore.getItem('soundseekers_local_notes_v1') || '[]');
        const list = Array.isArray(prev) ? prev.slice(-9) : [];
        list.push({ at: nowEpoch(), note: typedNote });
        safeStore.setItem('soundseekers_local_notes_v1', JSON.stringify(list));
      } catch (_) {}
    }
    let payload = null;
    if (!typedNote && (!selectedCategory || selectedCategory === 'other')) {
      const queued = loadPendingBugReports();
      if (queued.length) payload = queued[0];
    }
    if (!payload || typeof payload !== 'object') {
      const verEl = $('appVersionBadge');
      const verStr = verEl && verEl.textContent ? verEl.textContent.trim() : 'dev';
      payload = {
        clientId: `rep-${nowEpoch()}-${Math.random().toString(36).slice(2, 8)}`,
        version: verStr,
        lang: state.lang,
        mode: state.mode,
        srMode: !!(chkSrMode && chkSrMode.checked),
        category: inferReportCategory(selectedCategory, typedNote),
        device: getGeneralPlatformCategory(),
        note: typedNote,
        diagnostics: buildTransmissibleDiagnostics()
      };
    } else if (!payload.clientId) {
      payload.clientId = `rep-${nowEpoch()}-${Math.random().toString(36).slice(2, 8)}`;
    }
    // Always enforce explicit field allowlist and re-scrub before queuing or sending (covers legacy queued reports)
    payload = sanitizeBugReportPayload(payload);

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const enq = enqueuePendingBugReport(payload);
      updateBetaBannerLabel();
      if (enq && enq.ok && enq.durable) {
        if (noteEl) noteEl.value = '';
        setReportStatus(t().reportSavedOffline, statusEl, ['report_offline']);
      } else if (enq && enq.reason === 'queue_full') {
        setReportStatus(t().reportQueueFull, statusEl);
      } else {
        setReportStatus(t().msgSaveFailed, statusEl);
      }
      return;
    }

    bugReportSending = true;
    if (btnSendReport) btnSendReport.disabled = true;
    if (btnBetaSendReport) btnBetaSendReport.disabled = true;
    if (statusEl) setTextIfChanged(statusEl, t().reportSending);
    const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
    try {
      const res = await fetch(BUG_REPORT_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: ctrl ? ctrl.signal : undefined
      });
      if (res.status === 429) {
        enqueuePendingBugReport(payload);
        updateBetaBannerLabel();
        setReportStatus(t().reportRateLimited, statusEl);
        return;
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json().catch(() => null);
      if (!isValidBugReportAck(res, data)) {
        throw new Error('Invalid report acknowledgement');
      }
      removePendingBugReportById(payload.clientId);
      updateBetaBannerLabel();
      if (noteEl) noteEl.value = '';
      haptic([20, 40, 20]);
      if (typeof playHeadsetAck === 'function') playHeadsetAck();
      const refId = String(data.id);
      setReportStatus(t().reportSentOk(refId), statusEl, ['report_sent']);
    } catch (_) {
      const enq = enqueuePendingBugReport(payload);
      updateBetaBannerLabel();
      if (enq && enq.reason === 'queue_full') {
        setReportStatus(t().reportQueueFull, statusEl);
      } else {
        setReportStatus((enq && enq.ok && enq.durable) ? t().reportSendFailed : t().msgSaveFailed, statusEl, (enq && enq.ok && enq.durable) ? ['report_offline'] : null);
      }
    } finally {
      if (timer) clearTimeout(timer);
      bugReportSending = false;
      if (btnSendReport) btnSendReport.disabled = false;
      if (btnBetaSendReport) btnBetaSendReport.disabled = false;
    }
  }

  async function flushPendingBugReport() {
    if (bugReportSending || !hasPendingBugReport()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const queue = loadPendingBugReports();
    if (!queue.length) return;
    bugReportSending = true;
    try {
      for (const rawItem of queue) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const item = sanitizeBugReportPayload(rawItem);
        const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
        try {
          const res = await fetch(BUG_REPORT_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(item),
            signal: ctrl ? ctrl.signal : undefined
          });
          // Permanently invalid 400 report must not block subsequent valid reports indefinitely
          if (res.status === 400) {
            removePendingBugReportById(item.clientId);
            updateBetaBannerLabel();
            continue;
          }
          if (!res.ok) break;
          const data = await res.json().catch(() => null);
          if (!isValidBugReportAck(res, data)) break;
          removePendingBugReportById(item.clientId);
          updateBetaBannerLabel();
          const refId = String(data.id);
          const msg = t().reportAutoSent ? t().reportAutoSent(refId) : t().reportSentOk(refId);
          addLog(msg);
          if (!state.running && !isBrowsingMenus()) {
            if (betaReportStatusText) setTextIfChanged(betaReportStatusText, msg);
            if (reportStatusText) setTextIfChanged(reportStatusText, msg);
          }
        } catch (_) {
          break;
        } finally {
          if (timer) clearTimeout(timer);
        }
      }
    } finally {
      bugReportSending = false;
    }
  }

  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('online', () => { flushPendingBugReport(); });
  }
  updateBetaBannerLabel();
  if (hasPendingBugReport() && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    setTimeout(() => { flushPendingBugReport(); }, 1200);
  }

  if (btnSendReport) {
    btnSendReport.addEventListener('click', () => submitBugReport(bugReportNoteInput, reportStatusText, $('bugCategorySelect')));
  }
  if (btnBetaSendReport) {
    btnBetaSendReport.addEventListener('click', () => submitBugReport(betaReportNoteInput, betaReportStatusText, $('betaBugCategorySelect')));
  }

  btnCopyOm.addEventListener('click', async () => {
    const text = buildOmReportText();
    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch (_) {}
    if (copied && typeof playHeadsetAck === 'function') playHeadsetAck();
    speakSystem(copied ? t().omCopied : text.slice(0, 180), true);
  });

  btnExportOm.addEventListener('click', () => {
    const csv = buildOmCsv();
    let exported = false;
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
      exported = true;
    } catch (_) {}
    if (exported) {
      if (typeof playHeadsetAck === 'function') playHeadsetAck();
      speakSystem(t().exportOmBtn ? `${stripTrailingIcon(t().exportOmBtn)}.` : t().omCopied, true);
    }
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

  const indoorPdr = new PdrMotion.IndoorPdrEngine();
  const outdoorPdr = new PdrMotion.IndoorPdrEngine({ outdoorLegacy: true });

  let motionEventCount = 0;
  function handleDeviceMotionEvent(ev) {
    if (DEV_SIM_ENABLED && devSim.sensorsUnavailable) return;
    // MOV-006: Ignore all movement, scoring, and calibration samples while the app is hidden.
    if (typeof document !== 'undefined' && document.hidden) {
      if (state.mode === 'indoor' && (state.running || state.sessionConfigured || state.wasHiddenWhileRunning) && hasUnobservedMotionSample(ev)) {
        if (indoorTracker) {
          indoorTracker.onObservedMotionWhileSuspended(nowPerf());
          syncIndoorTrackerToState();
        } else {
          state.unobservedMotionWhileSuspended = true;
          state.indoorTrackingConfidence = 'interrupted';
        }
      }
      if (typeof indoorPdr !== 'undefined' && indoorPdr && typeof indoorPdr.clearPendingMotion === 'function') {
        indoorPdr.clearPendingMotion();
      }
      return;
    }
    motionEventCount++;
    const roomRec = isIndoorRoomRecording();
    const strideCalActive = Boolean(state.strideCal && state.strideCal.active);
    const practiceActive = Boolean(typeof practiceState !== 'undefined' && practiceState.active && !practiceState.paused);
    if (!state.running && !roomRec && !strideCalActive && !practiceActive) {
      if (state.mode === 'indoor' && state.sessionConfigured && hasUnobservedMotionSample(ev)) {
        if (indoorTracker) {
          indoorTracker.onObservedMotionWhileSuspended(nowPerf());
          syncIndoorTrackerToState();
        } else {
          state.unobservedMotionWhileSuspended = true;
          state.indoorTrackingConfidence = 'interrupted';
        }
      }
      return;
    }
    if (state.mode === 'indoor' && !isIndoorMovementAllowed() && !roomRec && !strideCalActive && !practiceActive) return;
    const now = nowPerf();
    const isOutdoorMotion = (state.mode === 'gps' && !practiceActive && !roomRec && !strideCalActive);
    const activePdr = isOutdoorMotion ? outdoorPdr : indoorPdr;
    const prevHeading = practiceActive ? practiceState.practicePlayer.heading : state.player.heading;
    activePdr.headingDeg = prevHeading;

    // Practice always uses indoor gyro/orientation fusion regardless of outdoor GPS/course heading settings.
    // MOV-003: Also allow gyro fallback in indoor compass mode if orientation events have stalled (>2.5s).
    const orientStalled = Boolean(state.lastOrientationAt && (now - state.lastOrientationAt > 2500));
    const useGyroHeading = practiceActive || (state.mode === 'indoor' && (state.indoorHeadingMode === 'gyro' || !state.hasOrientationHeading || orientStalled));
    const res = activePdr.update({
      nowMs: now,
      accWithGrav: ev.accelerationIncludingGravity,
      linAcc: ev.acceleration,
      rotationRate: ev.rotationRate,
      polaritySign: detectGravityPolaritySign(),
      sensMode: state.indoorStepSens || 'medium',
      baseStrideM: state.strideM || 0.52,
      adaptiveStride: state.adaptiveStride !== false,
      calibratedSwingRef: (!isOutdoorMotion && state.strideActiveSource === 'calibrated' && Number.isFinite(state.personalSwingRef)) ? state.personalSwingRef : null,
      shakeEnabled: !!chkShakeGreet.checked && !state.activeMovement && !state.activeRiddle && state.running && !practiceActive,
      allowGyroHeading: useGyroHeading || !!state.activeMovement || practiceActive
    });

    if (!isOutdoorMotion && (res.hasValidAccel || res.gyroUpdated || (res.gyroStationary && !res.gyroFrozen))) {
      recordIndoorMotionGap(now, state.lastMotionEventAt);
      state.lastMotionEventAt = now;
    }
    if (!isOutdoorMotion && (res.gyroUpdated || (res.gyroStationary && !res.gyroFrozen))) {
      state.lastGyroValidAt = now;
      if (res.gyroUpdated) {
        if (practiceActive) {
          practiceState.lastGyroRawCompassDeg = state.lastRawCompassDeg;
        } else {
          state.lastGyroRawCompassDeg = state.lastRawCompassDeg;
        }
      }
    }

    if (practiceActive) {
      if (document.hidden || practiceState.boundarySuspended || practiceState.phase === 'boundary_recovery' || practiceState.phase === 'need_safe_origin' || practiceState.phase === 'awaiting_permission' || practiceState.phase === 'paused_after_permission' || practiceState.phase === 'done') {
        return;
      }
      // Empty motion events must never refresh sensor health.
      if (!res.hasValidAccel && !res.hasValidRot) return;
      if (res.hasValidAccel) practiceState.lastValidAccelAt = now;
      if (res.hasValidRot && (res.gyroUpdated || res.gyroStationary)) {
        practiceState.lastValidHeadingAt = now;
      }
      practiceState.lastSensorPacketAt = now;
      practiceState.sensorStatus = 'active';
      updatePracticeSession({
        headingDeg: (useGyroHeading && res.gyroUpdated) ? res.headingDeg : null,
        stepCount: res.step ? (res.stepCount || 1) : 0,
        distanceM: res.step ? (res.strideM || state.strideM || 0.52) : 0,
        stepHeadingDeg: res.step && typeof res.stepHeadingDeg === 'number' ? res.stepHeadingDeg : null,
        jump: Boolean(res.jump),
        sensorLive: Boolean(res.hasValidRot && (res.gyroUpdated || res.gyroStationary))
      });
      return;
    }

    if (state.mode === 'gps' && state.running) {
      if (res.hasValidAccel) state.outdoorMotionSeenAt = now;
      if (res.step) state.lastOutdoorStepAt = now;
    }

    if (useGyroHeading && res.gyroUpdated) {
      state.player.heading = res.headingDeg;
    }
    if (strideCalActive) {
      if (res.step) {
        state.strideCal.steps = (state.strideCal.steps || 0) + (res.stepCount || 1);
        if (!Array.isArray(state.strideCal.stepSwings)) state.strideCal.stepSwings = [];
        if (Array.isArray(res.stepSwings)) {
          for (const sw of res.stepSwings) {
            if (typeof sw === 'number' && Number.isFinite(sw) && sw >= 0.4 && state.strideCal.stepSwings.length < 200) {
              state.strideCal.stepSwings.push(sw);
            }
          }
        } else if (typeof res.rawSwing === 'number' && Number.isFinite(res.rawSwing) && res.rawSwing >= 0.4 && state.strideCal.stepSwings.length < 200) {
          state.strideCal.stepSwings.push(res.rawSwing);
        }
        if (state.indoorStepTick) playFootstepSound();
        syncStrideCalUI();
      }
      return;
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
    // Never mutate live gameplay, audio, or #srLive while browsing Quick Setup or Settings
    if (isBrowsingMenus()) return;
    // Keep 3D Gyro heading locked while thinking about a riddle, while ignoring steps/jumps/shakes
    if (state.activeRiddle) return;

    if (state.activeMovement) {
      if (res.gyroUpdated && (useGyroHeading || !state.hasOrientationHeading || state.headingMode === 'course')) {
        state.player.heading = res.headingDeg;
        feedMovementHeading(res.headingDeg);
        // If rotation completed or closed the movement challenge, do not access cleared state.activeMovement
        if (!state.activeMovement) return;
      }
      if (res.jump) {
        recordDiag('movement', `detect jump expected=${state.activeMovement.challenge.action}`);
        recordMovementAction('jump', false);
        return;
      }
      if (res.step) {
        // SAF-002: Conservatively track physical displacement and check indoor boundaries during sensor-driven step challenges.
        if (state.mode === 'indoor') {
          const useH = typeof res.stepHeadingDeg === 'number' ? res.stepHeadingDeg : state.player.heading;
          const headRad = (useH * Math.PI) / 180;
          const stepLen = res.strideM || state.strideM || 0.52;
          const prevX = state.player.x;
          const prevY = state.player.y;
          state.player.x = prevX + Math.sin(headRad) * stepLen;
          state.player.y = prevY + Math.cos(headRad) * stepLen;
          recordPlayerMovement(prevX, prevY, state.player.x, state.player.y);
          if (evaluateAndAnnounceBoundary(now, activePlayRadiusM())) {
            return;
          }
        }
        const mvNow = state.activeMovement;
        if (!mvNow) return;
        const count = Math.max(1, Math.min(res.stepCount || 1, mvNow.challenge.action === 'steps' ? (mvNow.challenge.targetCount - mvNow.progress) : 1));
        recordDiag('movement', `detect step x${count} expected=${mvNow.challenge.action}`);
        for (let si = 0; si < count && state.activeMovement === mvNow; si++) {
          recordMovementAction('steps', false);
        }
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
      state.lastIndoorStepAt = now;
      if (indoorDriftLeash) indoorDriftLeash.onStep(stepLen, useHeading);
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
      if (indoorTracker) indoorTracker.updateLiveReference(captureCurrentIndoorReference());
      evaluateAndAnnounceBoundary(now, activePlayRadiusM());
      if (state.indoorStepTick) playFootstepSound();
      dismissLevelBanner();
      tick();
      return;
    }

    if (state.mode === 'indoor' && res.gyroUpdated) {
      const hDiff = Math.abs(((state.player.heading - prevHeading + 540) % 360) - 180);
      if (hDiff >= 0.4 && now - (state.lastHeadingTickAt || 0) >= 40) {
        state.lastHeadingTickAt = now;
        tick();
      }
    }
  }
  window.addEventListener('devicemotion', handleDeviceMotionEvent);
  // Suppress indoor step counting briefly only when actively tapping UI buttons/controls
  // so resting a thumb on the phone edge while walking never blocks real steps.
  const suppressStepsOnTouch = (ev) => {
    const tgt = ev && ev.target;
    if (tgt && typeof tgt.closest === 'function' && !tgt.closest('button, input, select, summary, a')) return;
    if (state.mode === 'indoor' && state.running && typeof indoorPdr !== 'undefined' && indoorPdr) {
      indoorPdr.suppressMotion(nowPerf(), 220);
    }
  };
  document.addEventListener('touchstart', suppressStepsOnTouch, { passive: true });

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
      enableIndoorMode(false, { keepTab: true, fromModeSwitch: true, wasRunning: state.running });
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
    });
  }
  if (btnResetCenterNow) {
    btnResetCenterNow.addEventListener('click', () => {
      if (state.mode !== 'indoor') {
        syncPositionRecoveryUI();
        return;
      }
      recenterIndoorHome(false, false);
    });
  }
  if (btnBeckon) {
    btnBeckon.addEventListener('click', () => {
      if (btnBeckon.getAttribute('aria-disabled') === 'true') return;
      beckonNearestCreature();
    });
  }

  function handleLanguageSelection(newLang) {
    if (!Object.prototype.hasOwnProperty.call(I18N, newLang)) return;
    if (state.collectionPreviewTimerId) {
      clearSchedTimeout(state.collectionPreviewTimerId);
      state.collectionPreviewTimerId = null;
    }
    state.collectionPreviewPlaying = false;
    if (typeof stopFairytaleChorus === 'function') stopFairytaleChorus();
    stopAllVoice();
    state.lang = newLang;
    if (typeof activeOfflinePrepReqId !== 'undefined') {
      activeOfflinePrepReqId++;
      activeOfflinePrepLang = null;
      activeOfflinePrepMissingChapters = 0;
      const offEl = $('offlinePrepStatus');
      if (offEl) setTextIfChanged(offEl, '');
    }
    if (langSelect) setValIfChanged(langSelect, state.lang);
    if (homeLangSelect) setValIfChanged(homeLangSelect, state.lang);
    loadExternalAudioBundle(state.lang);
    applyLanguage({ langChanged: true });
    savePrefs();
  }

  langSelect.addEventListener('change', (e) => handleLanguageSelection(e.target.value));
  if (homeLangSelect) {
    homeLangSelect.addEventListener('change', (e) => handleLanguageSelection(e.target.value));
  }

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
    savePrefs();
    // Never teleport the player or destroy an active encounter; apply immediately when idle before play starts,
    // or schedule missing respawns when count increases mid-hunt.
    if (!state.running && !state.activeRiddle && !state.activeMovement && state.tutorialStep === 0 && state.catchesTotal === 0) {
      spawnParkTargets(false, { keepParkCenter: true });
    } else if (state.running && !state.introAwaitingChoice && state.tutorialStep === 0 && !state.activeRiddle && !state.activeMovement && !isPortalDeliveryPending()) {
      const targetMax = getActiveLevelRules().maxActive;
      const activeNow = state.targets.filter((tg) => !tg.found).length;
      const deficit = targetMax - (activeNow + state.pendingRespawns.length);
      if (deficit > 0) {
        for (let k = 0; k < deficit; k++) {
          scheduleRespawn(0.5 + k * 0.5, 'active_count', null);
        }
      }
    }
    renderUI(undefined, true);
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
      if (startPromptCard && !startPromptCard.classList.contains('hidden')) {
        startPromptDraftRadiusM = state.indoorRadiusM;
        if (startPromptIndoorRadius) startPromptIndoorRadius.value = state.indoorRadiusM.toFixed(1);
        if (startPromptIndoorRadiusVal) setTextIfChanged(startPromptIndoorRadiusVal, `${state.indoorRadiusM.toFixed(1)} m`);
      }
      if (indoorRadiusVal) setTextIfChanged(indoorRadiusVal, `${state.indoorRadiusM.toFixed(1)} m`);
      syncSliderAria();
    });
    indoorRadiusSlider.addEventListener('change', () => {
      savePrefs();
      if (state.mode === 'indoor') {
        if (!state.running && !state.activeRiddle && !state.activeMovement && state.tutorialStep === 0 && state.catchesTotal === 0 && state.targets.length === 0) {
          spawnParkTargets(false, { keepParkCenter: true });
        } else {
          reconcileIndoorTargetsAfterConfigChange();
        }
      }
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
      if (state.mode === 'indoor') {
        if (!validateIndoorCalibration().valid) {
          enterIndoorNoValidPlacementRecovery({ clearUnfound: true, fallbackMsg: t().msgInvalidIndoorCalibration });
        } else {
          reconcileIndoorTargetsAfterConfigChange({ checkCaptureRadius: true });
        }
      }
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
  const STRIDE_PRESETS = { under6: 0.38, child_young: 0.44, child_older: 0.52, adult: 0.66 };
  if (strideProfileSelect) {
    strideProfileSelect.addEventListener('change', (e) => {
      const prof = ['under6', 'child_young', 'child_older', 'adult', 'custom'].includes(e.target.value) ? e.target.value : 'custom';
      state.strideProfile = prof;
      if (STRIDE_PRESETS[prof]) {
        state.strideM = STRIDE_PRESETS[prof];
        state.strideActiveSource = 'preset';
        if (strideSlider) strideSlider.value = state.strideM.toFixed(2);
        if (strideVal) strideVal.textContent = `${state.strideM.toFixed(2)} m`;
        syncSliderAria();
      } else if (prof === 'custom' && Number.isFinite(state.personalStrideM)) {
        state.strideM = state.personalStrideM;
        state.strideActiveSource = state.personalStrideSource || 'manual';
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
      const opening = !state.quickDrawerOpen;
      setQuickDrawerOpen(opening);
      if (opening && !quickDrawerReturnFocusEl) quickDrawerReturnFocusEl = btnQuickSettings;
    });
  }
  if (btnCloseQuickSettings) {
    btnCloseQuickSettings.addEventListener('click', () => {
      setQuickDrawerOpen(false, 'auto');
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
  let checkUpdateInProgress = false;
  let updateStatusFlip = false;
  if (btnCheckUpdate) {
    btnCheckUpdate.addEventListener('click', async () => {
      if (checkUpdateInProgress) return;
      checkUpdateInProgress = true;
      const updateStatusEl = $('updateStatusText');
      const setUpdateStatus = (msg) => {
        if (!msg) return;
        devSim.lastSpokenText = String(msg);
        addLog(msg);
        if (updateStatusEl) {
          updateStatusFlip = !updateStatusFlip;
          // Alternating trailing NBSP forces iOS VoiceOver & TalkBack to re-announce identical repeated checks
          updateStatusEl.textContent = updateStatusFlip ? `${msg}\u00A0` : String(msg);
        } else {
          announceSR(msg);
        }
      };
      const verEl = $('appVersionBadge');
      const verStr = verEl && verEl.textContent ? verEl.textContent.trim() : '';
      const withVer = (base) => (verStr && !verStr.includes('__APP_VERSION__') ? `${base} (${verStr})` : base);
      const startedAt = Date.now();
      const settleForVoiceOver = async (minMs = 450) => {
        if (DEV_SIM_ENABLED) return;
        const remain = minMs - (Date.now() - startedAt);
        if (remain > 0) await new Promise((r) => setTimeout(r, remain));
      };

      // Unlock Web Audio synchronously inside tap gesture so subtle confirmation chime works on iOS Safari
      try { initAudio(); } catch (_) {}
      setUpdateStatus(t().msgUpdateChecking);
      const nav = (typeof window !== 'undefined' && window.navigator) ? window.navigator : (typeof navigator !== 'undefined' ? navigator : null);
      if (nav && nav.onLine === false) {
        await settleForVoiceOver(350);
        try { playHeadsetAck('step'); } catch (_) {}
        setUpdateStatus(t().msgUpdateOffline || t().msgCleanUpdateOffline);
        checkUpdateInProgress = false;
        return;
      }
      let checkFailedOffline = false;
      let checkedWithSw = false;
      const sw = (nav && 'serviceWorker' in nav) ? nav.serviceWorker : null;
      let controllerChanged = false;
      let onEarlyCtrl = null;
      try {
        if (sw && typeof sw.getRegistration === 'function') {
          const reg = await sw.getRegistration();
          if (reg) {
            checkedWithSw = true;
            const prevActive = reg.active || null;
            if (typeof sw.addEventListener === 'function') {
              onEarlyCtrl = () => { controllerChanged = true; };
              sw.addEventListener('controllerchange', onEarlyCtrl, { once: true });
            }
            let updTimer = null;
            await Promise.race([
              Promise.resolve(reg.update()),
              new Promise((_, reject) => { updTimer = setTimeout(() => reject(new Error('update timeout')), 8000); })
            ]).finally(() => { if (updTimer) clearTimeout(updTimer); });
            // Because sw.js calls skipWaiting() + clients.claim(), a fast update can activate
            // BEFORE reg.update() resolves (leaving reg.waiting and reg.installing null).
            if (controllerChanged || (reg.active && reg.active !== prevActive)) {
              try { playHeadsetAck('confirm'); } catch (_) {}
              setUpdateStatus(t().msgUpdateFound || t().msgCleanUpdateDone);
              checkUpdateInProgress = false;
              location.reload();
              return;
            }
            const pending = reg.waiting || reg.installing;
            if (pending) {
              const activated = await new Promise((resolve) => {
                let done = false;
                const finish = (ok) => { if (!done) { done = true; clearTimeout(timer); resolve(ok); } };
                const timer = setTimeout(() => finish(false), 15000);
                const onCtrl = () => finish(true);
                if (typeof sw.addEventListener === 'function') {
                  sw.addEventListener('controllerchange', onCtrl, { once: true });
                }
                if (pending.state === 'installed' || pending.state === 'activated') {
                  try { pending.postMessage({ type: 'SKIP_WAITING' }); } catch (_) {}
                  if (pending.state === 'activated') finish(true);
                } else if (typeof pending.addEventListener === 'function') {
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
                try { playHeadsetAck('confirm'); } catch (_) {}
                setUpdateStatus(t().msgUpdateFound || t().msgCleanUpdateDone);
                checkUpdateInProgress = false;
                location.reload();
                return;
              }
            }
          }
        }
      } catch (_) {
        checkFailedOffline = true;
      } finally {
        if (onEarlyCtrl && sw && typeof sw.removeEventListener === 'function') {
          try { sw.removeEventListener('controllerchange', onEarlyCtrl); } catch (_) {}
        }
        checkUpdateInProgress = false;
      }
      await settleForVoiceOver(450);
      try { playHeadsetAck(checkFailedOffline || !checkedWithSw ? 'step' : 'confirm'); } catch (_) {}
      setUpdateStatus(
        checkFailedOffline
          ? (t().msgUpdateOffline || t().msgCleanUpdateOffline)
          : (checkedWithSw ? withVer(t().msgUpdateLatest) : (t().msgUpdateUnable || withVer(t().msgUpdateLatest)))
      );
    });
  }

  let cleanUpdateInProgress = false;
  async function performCleanUpdateAndReset() {
    if (cleanUpdateInProgress) return false;
    const L = t();
    if (typeof window.confirm === 'function' && !window.confirm(L.cleanUpdateConfirm)) return false;
    cleanUpdateInProgress = true;
    if (btnCleanUpdate) btnCleanUpdate.setAttribute('aria-busy', 'true');
    const clearBusy = () => {
      cleanUpdateInProgress = false;
      if (btnCleanUpdate) btnCleanUpdate.removeAttribute('aria-busy');
    };
    const loc = (typeof window !== 'undefined' && window.location) ? window.location : (typeof location !== 'undefined' ? location : null);
    const nav = (typeof window !== 'undefined' && window.navigator) ? window.navigator : (typeof navigator !== 'undefined' ? navigator : null);
    const isHttp = Boolean(loc && loc.protocol && loc.protocol.startsWith('http'));

    // Never wipe offline caches or unregister the Service Worker while offline on http/https.
    // Query param ?online_check bypasses sw.js offline cache fallback so dead cellular zones cannot spoof 200 OK.
    if (isHttp) {
      if (nav && nav.onLine === false) {
        clearBusy();
        speakSystem(L.msgCleanUpdateOffline, true);
        return false;
      }
      if (typeof fetch === 'function') {
        let reachable = false;
        let abortTimer = null;
        try {
          const ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
          if (ctrl) abortTimer = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 4000);
          const fetchOpts = { cache: 'no-store' };
          if (ctrl) fetchOpts.signal = ctrl.signal;
          const res = await fetch(`./manifest.json?online_check=${Date.now()}`, fetchOpts);
          if (res && res.ok) {
            const manifestObj = await res.json().catch(() => null);
            const manifestValid = Boolean(manifestObj && typeof manifestObj === 'object' && manifestObj.name && manifestObj.start_url);
            if (manifestValid) {
              const shellRes = await fetch(`./index.html?online_check=${Date.now()}`, fetchOpts);
              if (shellRes && shellRes.ok && !shellRes.redirected) {
                const shellHtml = await shellRes.text().catch(() => '');
                reachable = Boolean(shellHtml && shellHtml.includes('id="mainPlayCard"') && shellHtml.includes('id="srLive"'));
              }
            }
          }
        } catch (_) {
          reachable = false;
        } finally {
          if (abortTimer) clearTimeout(abortTimer);
        }
        if (!reachable) {
          clearBusy();
          speakSystem(L.msgCleanUpdateOffline, true);
          return false;
        }
      }
    }

    // Stop active gameplay/GPS timers first so nothing writes back to localStorage mid-wipe.
    try {
      state.running = false;
      stopTickLoop();
      clearActiveGpsWatch();
    invalidatePendingOsmFetches();
    } catch (_) {}

    // Remove ONLY Hljóðleit-owned localStorage keys (safe for sibling apps on kelipeli.github.io).
    try {
      if (typeof localStorage !== 'undefined' && typeof localStorage.removeItem === 'function') {
        const ownKeys = new Set(Object.values(storage.KEYS || {}));
        ownKeys.add(OSM_CACHE_KEY);
        ownKeys.forEach((k) => {
          if (k) {
            try { localStorage.removeItem(k); } catch (_) {}
          }
        });
        if (typeof localStorage.key === 'function' && Number.isFinite(localStorage.length)) {
          for (let i = localStorage.length - 1; i >= 0; i--) {
            const k = localStorage.key(i);
            if (k && (k.startsWith('soundseekers_') || k.startsWith('hljodleit_'))) {
              try { localStorage.removeItem(k); } catch (_) {}
            }
          }
        }
      }
    } catch (_) {}

    // Delete ONLY Hljóðleit app-shell Cache Storage buckets (prefixed hljodleit-, preserving
    // content-hashed hljodleit-audio-* packs so Clean Update avoids a 16 MB voice re-download on mobile data).
    if (isHttp) {
      try {
        const cacheApi = (typeof window !== 'undefined' && window.caches) ? window.caches : (typeof caches !== 'undefined' ? caches : null);
        if (cacheApi && typeof cacheApi.keys === 'function') {
          const keys = await cacheApi.keys();
          await Promise.all(
            keys
              .filter((k) => typeof k === 'string' && k.startsWith('hljodleit-') && !k.startsWith('hljodleit-audio-'))
              .map((k) => cacheApi.delete(k).catch(() => false))
          );
        }
      } catch (_) {}

      // Unregister ONLY the Service Worker scoped to this app's directory.
      try {
        if (nav && 'serviceWorker' in nav && nav.serviceWorker) {
          let appScope = null;
          if (typeof URL === 'function' && loc && loc.href) {
            try { appScope = new URL('./', loc.href).href; } catch (_) {}
          }
          if (typeof nav.serviceWorker.getRegistration === 'function') {
            const reg = await nav.serviceWorker.getRegistration('./');
            if (reg && (!appScope || !reg.scope || reg.scope === appScope)) {
              await reg.unregister().catch(() => false);
            }
          } else if (typeof nav.serviceWorker.getRegistrations === 'function') {
            const regs = await nav.serviceWorker.getRegistrations();
            await Promise.all(
              regs
                .filter((r) => !appScope || !r.scope || r.scope === appScope)
                .map((r) => r.unregister().catch(() => false))
            );
          }
        }
      } catch (_) {}
    }

    speakSystem(L.msgCleanUpdateDone, true);
    const doReload = () => {
      clearBusy();
      try {
        if (isHttp && typeof loc.replace === 'function') {
          loc.replace(`${loc.pathname}?clean=${Date.now()}`);
        } else if (loc && typeof loc.reload === 'function') {
          loc.reload();
        }
      } catch (_) {}
    };
    if (DEV_SIM_ENABLED) {
      doReload();
    } else {
      setTimeout(doReload, 750);
    }
    return true;
  }

  if (btnCleanUpdate) {
    btnCleanUpdate.addEventListener('click', () => { performCleanUpdateAndReset(); });
  }

  if (btnOpenOutdoorQuick) {
    btnOpenOutdoorQuick.addEventListener('click', () => {
      // Exploring Outdoor setup must never destroy an active indoor game or start GPS silently
      state.quickDrawerPane = 'outdoor';
      setQuickDrawerOpen(true);
    });
  }

  chkRiddlesEnabled.addEventListener('change', (e) => {
    state.riddlesExplicitUserSet = true;
    state.riddlesUserOverride = e.target.checked ? 'on' : 'off';
    if (e.target.checked && state.introHunt && state.introHunt.active) {
      state.introHunt.active = false;
    }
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
        if (state.tutorialStep === 5) {
          completePendingEscortsWithoutReturn({ respawnIfNeeded: false, announce: false });
          if (isBrowsingMenus()) {
            schedulePendingTutorialAction('finish', 0, { silentDone: false, firstDeliveredId: null });
          } else {
            endTutorial(true);
          }
        } else {
          completePendingEscortsWithoutReturn({ respawnIfNeeded: true, announce: true });
        }
      }
      if (state.tutorialStep > 0) {
        tutorialStepBadge.textContent = t().tutStepBadge(Math.min(state.tutorialStep, tutorialTotalSteps()), tutorialTotalSteps());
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
    if (state.ageProfile === 'under6' && !chkCalmMode.checked) {
      chkCalmMode.checked = true;
    }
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
        if (!isBrowsingMenus()) renderUI(undefined, true);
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
  if (btnShareBannerOutdoor) btnShareBannerOutdoor.addEventListener('click', async () => {
    hideShareImportBanner(false);
    dismissWelcomeCard(false);
    await enableGpsMode({ keepTab: true });
    setQuickDrawerOpen(true);
  });
  if (btnShareBannerClose) btnShareBannerClose.addEventListener('click', () => hideShareImportBanner(true));

  function applyOutdoorSpawnMin(val, opts = {}) {
    const parsed = parseInt(val, 10);
    if (!Number.isFinite(parsed)) return;
    const prevMin = state.outdoorSpawnMinM;
    const prevMax = state.outdoorSpawnMaxM;
    state.outdoorSpawnMinM = Math.min(120, Math.max(5, parsed));
    if (state.outdoorSpawnMaxM > 0 && state.outdoorSpawnMaxM < state.outdoorSpawnMinM) {
      state.outdoorSpawnMaxM = state.outdoorSpawnMinM;
    }
    const changed = state.outdoorSpawnMinM !== prevMin || state.outdoorSpawnMaxM !== prevMax;
    syncOutdoorModeUI();
    if (spawnMaxInput) spawnMaxInput.value = String(state.outdoorSpawnMaxM);
    syncStartPromptCard();
    if (opts.respawn && (!opts.skipIfUnchanged || changed)) {
      savePrefs();
      if (state.mode !== 'indoor' && state.tutorialStep === 0 && state.targets.length > 0) {
        spawnParkTargets(false);
      }
    }
    if (opts.announce) {
      const { minM, maxM, exact } = getOutdoorSpawnRange();
      const L = t();
      speakSystem(exact ? L.spawnDistSummaryExact(minM) : L.spawnDistSummaryRange(minM, maxM), true);
    }
  }

  function applyOutdoorSpawnMax(val, opts = {}) {
    const parsed = parseInt(val, 10);
    if (!Number.isFinite(parsed)) return;
    const prev = state.outdoorSpawnMaxM;
    let clamped = Math.min(200, Math.max(0, parsed));
    // Never leave outdoorSpawnMaxM in the 1..(minM-1) dead zone where aria-valuetext disagrees with getOutdoorSpawnRange()
    if (clamped > 0 && clamped < state.outdoorSpawnMinM) {
      if (prev >= state.outdoorSpawnMinM && clamped < prev) {
        clamped = 0;
      } else if (prev === 0 && clamped > 0) {
        clamped = state.outdoorSpawnMinM;
      } else {
        clamped = clamped < Math.ceil(state.outdoorSpawnMinM / 2) ? 0 : state.outdoorSpawnMinM;
      }
    }
    state.outdoorSpawnMaxM = clamped;
    const changed = state.outdoorSpawnMaxM !== prev;
    syncOutdoorModeUI();
    if (opts.respawn && spawnMaxInput) spawnMaxInput.value = String(state.outdoorSpawnMaxM);
    syncStartPromptCard();
    if (opts.respawn && (!opts.skipIfUnchanged || changed)) {
      savePrefs();
      if (state.mode !== 'indoor' && state.tutorialStep === 0 && state.targets.length > 0) {
        spawnParkTargets(false);
      }
    }
    if (opts.announce) {
      const { minM, maxM, exact } = getOutdoorSpawnRange();
      const L = t();
      speakSystem(exact ? L.spawnDistSummaryExact(minM) : L.spawnDistSummaryRange(minM, maxM), true);
    }
  }

  if (spawnMinInput) {
    spawnMinInput.addEventListener('input', () => applyOutdoorSpawnMin(spawnMinInput.value, { respawn: false }));
    spawnMinInput.addEventListener('change', () => applyOutdoorSpawnMin(spawnMinInput.value, { respawn: true }));
  }
  if (btnSpawnMinDec) {
    btnSpawnMinDec.addEventListener('click', () => applyOutdoorSpawnMin(state.outdoorSpawnMinM - 5, { respawn: true, announce: true, skipIfUnchanged: true }));
  }
  if (btnSpawnMinInc) {
    btnSpawnMinInc.addEventListener('click', () => applyOutdoorSpawnMin(state.outdoorSpawnMinM + 5, { respawn: true, announce: true, skipIfUnchanged: true }));
  }

  if (spawnMaxInput) {
    spawnMaxInput.addEventListener('input', () => applyOutdoorSpawnMax(spawnMaxInput.value, { respawn: false }));
    spawnMaxInput.addEventListener('change', () => applyOutdoorSpawnMax(spawnMaxInput.value, { respawn: true }));
  }
  if (btnSpawnMaxDec) {
    btnSpawnMaxDec.addEventListener('click', () => {
      const cur = state.outdoorSpawnMaxM || 0;
      const next = cur <= state.outdoorSpawnMinM ? 0 : Math.max(state.outdoorSpawnMinM, cur - 5);
      applyOutdoorSpawnMax(next, { respawn: true, announce: true, skipIfUnchanged: true });
    });
  }
  if (btnSpawnMaxInc) {
    btnSpawnMaxInc.addEventListener('click', () => {
      const cur = state.outdoorSpawnMaxM || 0;
      const next = (cur === 0 || cur < state.outdoorSpawnMinM)
        ? Math.min(200, state.outdoorSpawnMinM + 5)
        : Math.min(200, cur + 5);
      applyOutdoorSpawnMax(next, { respawn: true, announce: true, skipIfUnchanged: true });
    });
  }

  if (btnOutdoorRecenter) {
    btnOutdoorRecenter.addEventListener('click', () => {
      if (state.outdoorAreaMode === 'custom' && hasActiveCustomZone()) {
        moveCustomZoneHomeHere();
        return;
      }
      state.parkCenter = { x: state.player.x, y: state.player.y };
      const activeOfflineKey = getOfflinePresetMap(state.osm.preset)
        ? state.osm.preset
        : (getOfflinePresetMap(state.osm.autoOfflinePack) ? state.osm.autoOfflinePack : '');
      if (state.mode === 'gps' && state.gpsOrigin && state.osm.mode !== 'off') {
        if (activeOfflineKey) {
          applyOfflinePresetPaths(activeOfflineKey, state.gpsOrigin, { quiet: true, fallbackToPresetOrigin: false });
        } else if (!state.osm.preset) {
          const lat = state.gpsOrigin.lat + state.player.y / 111320;
          const lon = state.gpsOrigin.lon + state.player.x / (111320 * Math.max(0.2, Math.cos((state.gpsOrigin.lat * Math.PI) / 180)));
          fetchOsmMapForOrigin({ lat, lon }, { quiet: true, useGpsFrame: true });
        }
      }
      if (state.mode !== 'indoor' && state.tutorialStep === 0 && state.targets.length > 0) {
        spawnParkTargets(false, { keepParkCenter: true });
      }
      updateGpsStatusUI();
      renderUI(undefined, true);
      speakSystem(t().msgOutdoorRecentered, true);
    });
  }

  const lblSpreadInfoEl = $('lblSpreadInfo');
  radiusSlider.addEventListener('input', (e) => {
    const parsed = parseInt(e.target.value, 10);
    if (!Number.isFinite(parsed)) return;
    state.playRadiusM = Math.min(250, Math.max(12, parsed));
    setTextIfChanged(radiusVal, `${state.playRadiusM} m`);
    syncOutdoorModeUI();
    if (lblSpreadInfoEl) setTextIfChanged(lblSpreadInfoEl, t().spreadInfo(Math.round(getSpreadProtocol(state.playRadiusM, Math.max(2, getActiveLevelRules().maxActive)).minCreatureSep)));
    if (state.mode !== 'indoor') {
      renderUI(undefined, false);
    }
  });

  radiusSlider.addEventListener('change', () => {
    savePrefs();
    addLog(t().msgRadiusSet(state.playRadiusM));
    if (state.mode === 'indoor' || !isOutdoorCircularRadiusActive()) return;
    const capR = captureRadius();
    const maxBound = Math.max(capR + 2, state.playRadiusM * 0.96);
    const activeOthers = [];
    for (const tg of state.targets) {
      if (tg.found) continue;
      const dHome = Math.hypot(tg.x - state.parkCenter.x, tg.y - state.parkCenter.y);
      if (dHome <= maxBound && isPointSafe(tg.x, tg.y, false)) {
        activeOthers.push(tg);
        continue;
      }
      const scale = dHome > 1e-6 ? (maxBound / dHome) : 1;
      const candX = dHome > maxBound ? (state.parkCenter.x + (tg.x - state.parkCenter.x) * scale) : tg.x;
      const candY = dHome > maxBound ? (state.parkCenter.y + (tg.y - state.parkCenter.y) * scale) : tg.y;
      const candDPlayer = Math.hypot(candX - state.player.x, candY - state.player.y);
      const minPeer = activeOthers.reduce((m, o) => Math.min(m, Math.hypot(candX - o.x, candY - o.y)), Infinity);
      if (isPointSafe(candX, candY, true) && candDPlayer > capR && minPeer >= 2.0) {
        tg.x = candX;
        tg.y = candY;
        tg._lastSafeX = candX;
        tg._lastSafeY = candY;
        activeOthers.push(tg);
      } else {
        const nextPos = pickOutdoorPosition(state.player, activeOthers);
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
    state.targets = state.targets.filter((tg) => !tg._dropAfterShrink);
    if (state.targets.filter((tg) => !tg.found).length === 0 && state.running) {
      state.running = false;
      state.pendingRespawns = [];
      state.deferredPortalRespawn = null;
      stopTickLoop();
      btnStart.classList.remove('warn');
      btnStart.classList.add('primary');
      btnAnnounce.disabled = true;
      setLabelWithIcon(btnStart, state.toneStyle === 'explorer' ? t().explorerStartBtn : t().start);
      syncSessionControlRow();
      if (!isBrowsingMenus()) speakSystem(t().msgNoSafeSpawnRecover || t().msgNoSafeSpawn, true);
    }
    renderUI(undefined, true);
  });

  function syncChallengePauseUI() {
    const L = t();
    const encPauseLbl = state.running ? L.pause : L.resume;
    if (btnRiddlePause) setLabelWithIcon(btnRiddlePause, encPauseLbl);
    if (btnMovementPause) setLabelWithIcon(btnMovementPause, encPauseLbl);
    if (state.activeRiddle && riddleChoices && typeof riddleChoices.querySelectorAll === 'function') {
      const btns = riddleChoices.querySelectorAll('button');
      for (let i = 0; i < btns.length; i++) {
        btns[i].disabled = !state.running;
        setAttrIfChanged(btns[i], 'aria-disabled', state.running ? 'false' : 'true');
      }
    }
    if (state.activeMovement) {
      if (btnMovementStep) {
        btnMovementStep.disabled = !state.running;
        setAttrIfChanged(btnMovementStep, 'aria-disabled', state.running ? 'false' : 'true');
      }
      if (btnMovementSkip) {
        btnMovementSkip.disabled = !state.running;
        setAttrIfChanged(btnMovementSkip, 'aria-disabled', state.running ? 'false' : 'true');
      }
    }
  }

  function setGameRunning(shouldRun, fromHeadset = false) {
    recordDiag('run', `req=${shouldRun} was=${state.running} mode=${state.mode} audio=${audioCtx ? audioCtx.state : 'none'}`);
    ensureAudioRunning();
    if (shouldRun && !state.running) {
      if (state.indoorStarting) indoorStartSuperseded = true;
      if (state.mode === 'indoor') {
        const calCheck = validateIndoorCalibration();
        if (!calCheck.valid) {
          enterIndoorNoValidPlacementRecovery({ clearUnfound: true, fallbackMsg: t().msgInvalidIndoorCalibration });
          return;
        }
      }
      if (isOutdoorRecordingActive() && typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(t().msgRecordingActiveWarn)) {
        return;
      }
      cancelIndoorRoomMapping(false, false);
      cancelStrideCalibration(false);
      resetCustomZoneDraft();
      resetLinearRouteDraft();
      setQuickDrawerOpen(false);
      dismissWelcomeCard(false);
      closeStartPrompt(false);
      if (!state.hasStartedOnce || state.targets.length === 0) {
        state.callHomeActive = false;
      }
      state.sessionConfigured = true;
      if (state.mode === 'gps' && state.gpsFilterState) {
        GpsNav.resetGpsFilterState(state.gpsFilterState);
      }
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
          const unsupported = perm.orientation === 'unsupported' || perm.motion === 'unsupported';
          const denied = perm.orientation === 'denied' || perm.motion === 'denied' || unsupported;
          if (denied !== state.indoorFallbackControls) {
            state.indoorFallbackControls = denied;
            applyDisplayVisibility();
            if (state.running && !(typeof document !== 'undefined' && document.hidden)) {
              if (unsupported) speakSystem(t().msgMotionUnsupportedPlay || t().msgMotionUnsupported || t().msgMotionDenied, true);
              else if (denied) speakSystem(t().msgMotionDenied, true, ['motion_denied']);
            }
          }
        }
      });
      state.running = true;
      state.lastTickAt = nowPerf();
      if (state.mode === 'indoor') {
        resumeIndoorMotion();
        rearmIndoorSensorWatchdog(nowPerf());
      } else if (state.mode === 'gps' && typeof outdoorPdr !== 'undefined' && outdoorPdr) {
        outdoorPdr.onResume();
      }
      if (state.mode === 'indoor') {
        if (indoorTracker) {
          const prevSnap = indoorTracker.getSnapshot();
          if (!prevSnap.sessionActive) {
            indoorTracker.establishSession(captureCurrentIndoorReference(), nowPerf());
            syncPositionRecoveryUI();
          } else {
            const snap = indoorTracker.onResume(nowPerf());
            syncIndoorTrackerToState();
            if (snap.confirmationRequired) {
              presentPositionConfirmationUI(snap.reason || 'unobserved_pause_motion', { silent: false });
            } else {
              syncPositionRecoveryUI();
            }
          }
        }
      }
      requestWakeLock();
      startMediaAnchor();
      btnStart.classList.remove('primary');
      btnStart.classList.add('warn');
      btnAnnounce.disabled = false;
      if (isPositionConfirmationRequired()) {
        // Suppress ordinary hunt-start and movement announcements while position confirmation is unresolved.
        startTickLoop();
        setLabelWithIcon(btnStart, t().pause);
        syncChallengePauseUI();
        applyDisplayVisibility();
        renderUI(undefined, true);
        return;
      }
      if (state.tutorialStep > 0) {
        if (flushPendingTutorialActionIfReady()) {
          // Pending tutorial transition executed cleanly once
        } else if (state.tutorialPendingAction || isBrowsingMenus() || isAudioRecoveryBlocking() || (audioCtx && audioCtx.state === 'interrupted')) {
          // Keep pending tutorial transition or wait for menu/audio recovery to clear
        } else if (state.activeRiddle) {
          playActiveRiddleAudio();
        } else {
          repeatTutorialInstruction();
        }
      } else if (
        state.targets.length === 0 ||
        (!state.introAwaitingChoice && !isPortalDeliveryPending() && state.pendingRespawns.length === 0 && state.targets.every((tg) => tg.found))
      ) {
        state.hasStartedOnce = true;
        if (!spawnParkTargets(true, { keepParkCenter: state.mode === 'indoor' })) {
          return;
        }
      } else if (!state.hasStartedOnce) {
        state.hasStartedOnce = true;
        state.om.walkedSinceCatch = 0;
        const preWalkDist = Math.hypot(state.player.x - state.parkCenter.x, state.player.y - state.parkCenter.y);
        if (state.mode === 'gps' && state.outdoorAreaMode === 'radius' && preWalkDist > 3) {
          if (!spawnParkTargets(true)) {
            return;
          }
        } else if (state.mode === 'gps' && !isGpsReady()) {
          speakSystem(t().msgGpsWait, true, ['gps_wait']);
        } else {
          const activeCnt = state.targets.filter((x) => !x.found).length;
          speakSystem(t().msgStartDyn(activeCnt, isRiddlesActive()), true, ['start_round']);
        }
      } else if (state.activeMovement) {
        playActiveMovementAudio(true);
      } else if (state.activeRiddle) {
        playActiveRiddleAudio();
      } else {
        // Brief orientation reminder on resume so the player reconstructs their spatial target
        const dest = getActiveNavigationDestination();
        if (dest && dest.kind === 'portal') {
          const hRel = relativeAngleDeg(dest.dx, dest.dy, state.player.heading);
          speakSystem(t().msgResumeOrient(t().msgCallHomeHint(directionPhrase(hRel), Math.max(0, Math.round(dest.dist)))), true, ['resume_round']);
        } else if (dest && dest.kind === 'creature' && dest.target) {
          const cRel = relativeAngleDeg(dest.dx, dest.dy, state.player.heading);
          const cName = dest.target.arch.names[state.lang];
          speakSystem(t().msgResumeOrient(t().msgHint(cName, directionPhrase(cRel), distancePhrase(dest.dist))), true, ['resume_round']);
        } else {
          speakSystem(t().msgResume, true, ['resume_round']);
        }
      }
      startTickLoop();
      setLabelWithIcon(btnStart, t().pause);
      syncChallengePauseUI();
      syncSessionControlRow();
      applyDisplayVisibility();
      renderUI(undefined, true);
      if (!audioCtx || audioCtx.state !== 'running') {
        showAudioRecoveryBanner();
      }
      tick();
    } else if (!shouldRun && state.running) {
      state.running = false;
      stopTickLoop();
      indoorPdr.onPause();
      indoorPdr.clearPendingMotion();
      if (state.mode === 'gps' && typeof outdoorPdr !== 'undefined' && outdoorPdr) outdoorPdr.onPause();
      if (state.mode === 'gps' && state.gpsFilterState) {
        GpsNav.resetGpsFilterState(state.gpsFilterState);
      }
      if (state.mode === 'indoor') {
        if (indoorTracker) {
          indoorTracker.onPause(nowPerf(), captureCurrentIndoorReference());
          syncIndoorTrackerToState();
        }
      }
      clearMovementHintTimer();
      cancelRadarPeek();
      btnAnnounce.disabled = true;
      if (state.levelVoiceTimerId) {
        clearSchedTimeout(state.levelVoiceTimerId);
        state.levelVoiceTimerId = null;
      }
      clearTutorialTimer();
      if (state.tutorialPendingAction) tutorialPendingDue = true;
      stopAllTargetSfxSources();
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
      audioResumePromise = null;
      lastAudioResumeAttemptAt = 0;
      const hasResumableWork = Boolean(
        state.targets.some((tg) => !tg.found) ||
        state.carriedCreatures.length > 0 ||
        state.pendingRespawns.length > 0 ||
        state.deferredPortalRespawn
      );
      const showResumeOnPause = Boolean(state.hasStartedOnce && state.sessionConfigured && hasResumableWork);
      setLabelWithIcon(btnStart, showResumeOnPause ? t().resume : (state.toneStyle === 'explorer' ? t().explorerStartBtn : t().start));
      syncChallengePauseUI();
      syncSessionControlRow();
      applyDisplayVisibility();
      renderUI(undefined, true);
    }
  }

  // iOS Safari safety net: if a system permission dialog or VoiceOver briefly suspends AudioContext or mediaAnchor,
  // any user touch/click while running or recording immediately revives both inside a fresh gesture.
  function resumeAudioOnGesture() {
    if ((state.running || isOutdoorRecordingActive()) && audioCtx && audioCtx.state !== 'running') {
      safeResumeAudioContext(true);
      playSilentUnlockBuffer();
    }
    if ((state.running || isOutdoorRecordingActive()) && state.headsetMode !== 'off' && mediaAnchor && mediaAnchor.paused) {
      reassertMediaAnchor();
    }
  }
  document.addEventListener('touchstart', resumeAudioOnGesture, { passive: true });
  document.addEventListener('click', resumeAudioOnGesture, { passive: true });

  btnStart.addEventListener('click', () => {
    if (state.indoorStarting && !state.running && !indoorStartSuperseded) return;
    const promptOpen = Boolean(startPromptCard && !startPromptCard.classList.contains('hidden'));
    if (!state.running && !state.sessionConfigured && !promptOpen && state.tutorialStep === 0 && (state.mode === 'indoor' || state.mode === 'gps')) {
      openStartPrompt();
      return;
    }
    if (!state.running && promptOpen) {
      closeStartPrompt(false);
      state.sessionConfigured = true;
      if (state.mode === 'indoor') {
        startIndoorFromCenter({ allowIntroHunt: true });
        return;
      }
    }
    setGameRunning(!state.running, false);
  });

  if (startPromptIndoorRadius) {
    startPromptIndoorRadius.addEventListener('input', (e) => {
      applyProvisionalIndoorRadius(e.target.value);
    });
  }
  if (btnStartPromptIndoorChange) {
    btnStartPromptIndoorChange.addEventListener('click', () => {
      if (!startPromptCard || startPromptCard.classList.contains('hidden')) return;
      startPromptDraftRadiusM = startPromptSnapshot ? startPromptSnapshot.indoorRadiusM : state.indoorRadiusM;
      startPromptIndoorView = 'configure';
      syncStartPromptCard();
      if (startPromptTitle) focusSafely(startPromptTitle);
      announceStartPromptHeading();
    });
  }
  if (btnStartPromptIndoorBack) {
    btnStartPromptIndoorBack.addEventListener('click', () => {
      if (!startPromptCard || startPromptCard.classList.contains('hidden')) return;
      restoreIndoorFromSnapshot();
      startPromptIndoorView = 'returning';
      syncStartPromptCard();
      if (startPromptTitle) focusSafely(startPromptTitle);
      announceStartPromptHeading();
    });
  }
  if (btnStartPromptIndoorSame) {
    btnStartPromptIndoorSame.addEventListener('click', () => {
      if (state.indoorStarting || state.running || !startPromptCard || startPromptCard.classList.contains('hidden')) return;
      restoreIndoorFromSnapshot();
      if (!validateIndoorCalibration().valid) {
        speakSystem(t().msgInvalidIndoorCalibration, true);
        startPromptIndoorView = 'configure';
        syncStartPromptCard();
        if (startPromptTitle) focusSafely(startPromptTitle);
        return;
      }
      state.sessionConfigured = true;
      startIndoorFromCenter({ allowIntroHunt: true });
      closeStartPrompt(true);
    });
  }
  if (btnStartPromptIndoorGo) {
    btnStartPromptIndoorGo.addEventListener('click', () => {
      if (state.indoorStarting || state.running || !startPromptCard || startPromptCard.classList.contains('hidden')) return;
      state.indoorRadiusM = startPromptDraftRadiusM;
      state.indoorPlayMode = 'radius';
      if (!validateIndoorCalibration().valid) {
        speakSystem(t().msgInvalidIndoorCalibration, true);
        startPromptIndoorView = 'configure';
        syncStartPromptCard();
        if (startPromptTitle) focusSafely(startPromptTitle);
        return;
      }
      state.sessionConfigured = true;
      state.hasPlayedIndoorBefore = true;
      syncIndoorRadiusControls(state.indoorRadiusM);
      startIndoorFromCenter({ allowIntroHunt: true });
      savePrefs();
      closeStartPrompt(true);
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
  if (btnStrideCalStart) btnStrideCalStart.addEventListener('click', () => { startStrideCalibration(); });
  if (btnStrideCalFinish) btnStrideCalFinish.addEventListener('click', () => { finishStrideCalibration(); });
  if (btnStrideCalCancel) btnStrideCalCancel.addEventListener('click', () => { cancelStrideCalibration(); });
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
  }
  if (btnStartPromptSame) {
    btnStartPromptSame.addEventListener('click', () => {
      closeStartPrompt(true);
      state.sessionConfigured = true;
      state.hasPlayedOutdoorBefore = true;
      savePrefs();
      setGameRunning(true, false);
    });
  }
  if (btnStartPromptOsmArea) {
    btnStartPromptOsmArea.addEventListener('click', () => {
      const modeChanged = state.outdoorAreaMode !== 'area';
      state.outdoorAreaMode = 'area';
      if (outdoorAreaModeSelect) outdoorAreaModeSelect.value = 'area';
      if (state.osm.mode === 'off') {
        if (getOfflinePresetMap(state.osm.preset)) {
          state.osm.mode = 'paths_only';
          state.osm.autoFlippedPathsOnly = true;
          if (osmModeSelect) osmModeSelect.value = 'paths_only';
        } else {
          state.osm.mode = 'parks_paths';
          if (osmModeSelect) osmModeSelect.value = 'parks_paths';
        }
      }
      syncOutdoorModeUI();
      state.hasPlayedOutdoorBefore = true;
      state.sessionConfigured = true;
      savePrefs();
      closeStartPrompt(true);
      if (!state.osm.active) {
        fetchOsmMapForOrigin(state.gpsOrigin || null, { forceRespawn: true });
      } else if (modeChanged && state.tutorialStep === 0 && state.targets.length > 0) {
        spawnParkTargets(false);
      }
      setGameRunning(true, false);
    });
  }
  if (btnStartPromptRadius) {
    btnStartPromptRadius.addEventListener('click', () => {
      state.outdoorAreaMode = 'radius';
      if (outdoorAreaModeSelect) outdoorAreaModeSelect.value = 'radius';
      syncOutdoorModeUI();
      state.hasPlayedOutdoorBefore = true;
      state.sessionConfigured = true;
      savePrefs();
      closeStartPrompt(true);
      if (state.tutorialStep === 0 && state.targets.length > 0) spawnParkTargets(false);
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
      closeStartPrompt(true);
      if (!hasActiveLinearRoute() && state.osm.mode !== 'off' && !state.osm.active) {
        fetchOsmMapForOrigin(state.gpsOrigin || null, { forceRespawn: true });
      } else if (modeChanged && state.tutorialStep === 0 && state.targets.length > 0) {
        spawnParkTargets(false);
      }
      setGameRunning(true, false);
    });
  }
  if (btnCloseQuickSettingsBottom) {
    btnCloseQuickSettingsBottom.addEventListener('click', () => {
      setQuickDrawerOpen(false, 'auto');
    });
  }
  if (btnOpenIndoorQuick) {
    btnOpenIndoorQuick.addEventListener('click', () => {
      // Exploring Indoor setup must never destroy an active outdoor game
      state.quickDrawerPane = 'indoor';
      setQuickDrawerOpen(true);
    });
  }
  if (spawnPresetSelect) {
    spawnPresetSelect.addEventListener('change', (e) => {
      const v = e.target.value;
      if (v === 'custom') {
        if (secSpawnCustom) secSpawnCustom.open = true;
        return;
      }
      const presetMap = { short: [10, 20], normal: [15, 30], long: [25, 50] };
      const pair = presetMap[v];
      if (!pair) return;
      state.outdoorSpawnMinM = pair[0];
      state.outdoorSpawnMaxM = pair[1];
      syncOutdoorModeUI();
      syncStartPromptCard();
      savePrefs();
      if (state.mode !== 'indoor' && state.tutorialStep === 0 && state.targets.length > 0) {
        spawnParkTargets(false);
      }
      const L = t();
      speakSystem(L.spawnDistSummaryRange(pair[0], pair[1]), true);
    });
  }
  if (chkSpawnExact) {
    chkSpawnExact.addEventListener('change', (e) => {
      const nextMax = e.target.checked ? 0 : Math.min(200, state.outdoorSpawnMinM + 10);
      applyOutdoorSpawnMax(nextMax, { respawn: true, announce: true });
    });
  }
  if (btnStartPromptCustomize) {
    btnStartPromptCustomize.addEventListener('click', () => {
      state.sessionConfigured = true;
      closeStartPrompt(false);
      setQuickDrawerOpen(true);
    });
  }
  if (btnStartPromptCancel) {
    btnStartPromptCancel.addEventListener('click', () => closeStartPrompt(true, { cancelled: true }));
  }
  if (btnNavLearn) {
    btnNavLearn.addEventListener('click', () => {
      if (welcomeCard) welcomeCard.classList.add('hidden');
      if (document.body && document.body.classList) document.body.classList.remove('first-run');
      if (typeof openLearningMenu === 'function') openLearningMenu();
    });
  }
  if (btnWelcomePlayNow) {
    btnWelcomePlayNow.addEventListener('click', () => {
      dismissWelcomeCard(false);
      if (state.mode === 'indoor' || state.mode === 'gps') {
        openStartPrompt();
      } else {
        setGameRunning(true, false);
      }
    });
  }
  let audioRecoveryInFlight = null;
  async function attemptAudioRecovery(opts = {}) {
    if (audioRecoveryInFlight) return audioRecoveryInFlight;
    const fromForeground = Boolean(opts && opts.fromForeground);
    audioRecoveryInFlight = (async () => {
      await ensureAudioRunning(!fromForeground);
      const audioReady = Boolean(audioCtx && audioCtx.state === 'running');
      if (!audioReady) {
        if (!fromForeground) {
          showAudioRecoveryBanner({ silent: true, skipFocus: true });
          if (audioCtx && audioCtx.state === 'interrupted') {
            announceSR(t().audioRecoveryDesc, true);
          } else {
            speakSystem(t().audioRecoveryDesc, true);
          }
        }
        return false;
      }

      // Carrying creature(s) home via Fairytale Portal: restore home guidance audio without requiring unfound targets
      if (isPortalDeliveryPending()) {
        const hdx = state.parkCenter.x - state.player.x;
        const hdy = state.parkCenter.y - state.player.y;
        const homeDist = Math.hypot(hdx, hdy);
        try {
          if (homePanner && typeof playFairytalePortalBeacon === 'function' && homeDist > 0.35) {
            state.lastPortalBeaconAt = nowPerf();
            state.portalBeaconHoldUntil = 0;
            playFairytalePortalBeacon(homePanner.input, 1.0);
          }
          announcePortalDirection();
        } catch (_) {
          if (!fromForeground) {
            showAudioRecoveryBanner({ silent: true, skipFocus: true });
            speakSystem(t().audioRecoveryDesc, true);
          }
          return false;
        }
        hideAudioRecoveryBanner();
        state.lastTickAt = nowPerf();
        if (!fromForeground) restorePlayFocus();
        return true;
      }

      // Active hunting: verify required creature audio buffer and playback
      sfxLoadPromise = null;
      await loadEmbeddedSfx();
      const nearest = getNearestUnfound();
      const activeTargets = state.targets.filter((tg) => !tg.found);
      if (activeTargets.length === 0 && audioCtx && audioCtx.state === 'running') {
        hideAudioRecoveryBanner();
        state.lastTickAt = nowPerf();
        if (flushPendingTutorialActionIfReady()) {
          if (!fromForeground) restorePlayFocus();
          return true;
        }
        if (!state.pendingRespawns.length && !state.deferredPortalRespawn && !state.introAwaitingChoice) {
          spawnParkTargets(false, { keepParkCenter: state.mode === 'indoor' });
        }
        if (!fromForeground) restorePlayFocus();
        return true;
      }
      const allBuffersReady = activeTargets.length > 0 && activeTargets.every((tg) => Boolean(getCreatureSfxBuffer(tg.arch)));
      if (allBuffersReady && nearest && nearest.target && playCreatureSfx(nearest.target, 1.0)) {
        hideAudioRecoveryBanner();
        state.lastTickAt = nowPerf();
        flushPendingTutorialActionIfReady();
        if (!fromForeground) restorePlayFocus();
        return true;
      }
      if (!fromForeground) {
        showAudioRecoveryBanner({ silent: true, skipFocus: true });
        speakSystem(t().audioRecoveryDesc, true);
      }
      return false;
    })().finally(() => {
      audioRecoveryInFlight = null;
    });
    return audioRecoveryInFlight;
  }

  if (btnAudioRecoveryRetry) {
    btnAudioRecoveryRetry.addEventListener('click', async () => {
      await attemptAudioRecovery({ fromForeground: false });
    });
  }
  if (btnAudioRecoveryRestart) {
    btnAudioRecoveryRestart.addEventListener('click', () => restartCurrentHunt(true));
  }
  if (btnAudioRecoveryExit) {
    btnAudioRecoveryExit.addEventListener('click', () => exitCurrentHunt());
  }
  if (btnPosRecoveryStationary) {
    btnPosRecoveryStationary.addEventListener('click', () => {
      if (state.mode !== 'indoor') {
        syncPositionRecoveryUI();
        return;
      }
      if (indoorTracker) {
        const res = indoorTracker.confirmStationary(nowPerf(), { isRunning: Boolean(state.running) });
        syncPositionRecoveryUI();
        if (!res.ok) return;
        if (res.reference) {
          state.player.x = res.reference.x;
          state.player.y = res.reference.y;
          state.player.heading = res.reference.heading;
          state.parkCenter = { ...res.reference.parkCenter };
        }
      }
      resumeIndoorMotion();
      rearmIndoorSensorWatchdog(nowPerf());
      state.lastTickAt = nowPerf();
      if (state.running) {
        flushPendingTutorialActionIfReady();
        evaluateAndAnnounceBoundary(nowPerf(), activePlayRadiusM());
        tick();
      }
      renderUI(undefined, true);
      restorePlayFocus();
      speakSystem(t().msgPosRecoveryConfirmedSame, true);
    });
  }
  if (btnPosRecoveryRecenter) {
    btnPosRecoveryRecenter.addEventListener('click', () => {
      if (state.mode !== 'indoor') {
        syncPositionRecoveryUI();
        return;
      }
      recenterIndoorHome(false, false);
      restorePlayFocus();
    });
  }
  if (btnIntroNextHunt) {
    btnIntroNextHunt.addEventListener('click', () => {
      if (!state.introAwaitingChoice && introNextActionCard && introNextActionCard.classList.contains('hidden')) return;
      hideIntroNextActionCard();
      state.introHunt = { active: false, completed: true, creatureId: 'cricket' };
      state.introHuntCompleted = true;
      savePrefs();
      const spawnedOk = spawnParkTargets(true, { keepParkCenter: state.mode === 'indoor' });
      if (!spawnedOk) return;
      if (!state.running) setGameRunning(true, false);
      else {
        state.lastTickAt = nowPerf();
        tick();
      }
      restorePlayFocus();
    });
  }
  if (btnIntroOpenCollection) {
    btnIntroOpenCollection.addEventListener('click', () => {
      hideIntroNextActionCard();
      if (state.running) setGameRunning(false, true);
      switchTab('collection', true);
    });
  }
  if (btnRestartHunt) {
    btnRestartHunt.addEventListener('click', () => restartCurrentHunt());
  }
  if (btnExitHunt) {
    btnExitHunt.addEventListener('click', () => exitCurrentHunt());
  }
  [
    ['btnPresetRoom2', 2],
    ['btnPresetRoom3', 3],
    ['btnPresetRoom5', 5]
  ].forEach(([btnId, radiusValM]) => {
    const el = $(btnId);
    if (!el) return;
    el.addEventListener('click', () => {
      applyProvisionalIndoorRadius(radiusValM);
    });
  });
  if ($('btnBackFromCollection')) {
    $('btnBackFromCollection').addEventListener('click', () => {
      switchTab('play', false);
      restorePlayFocus();
    });
  }
  if ($('btnBackFromSettings')) {
    $('btnBackFromSettings').addEventListener('click', () => {
      switchTab('play', false);
      restorePlayFocus();
    });
  }
  if ($('btnCheckGpsStatus')) {
    $('btnCheckGpsStatus').addEventListener('click', () => {
      updateGpsStatusUI();
      if (state.permissions && state.permissions.geolocation === 'denied' && state.mode === 'sim') {
        speakSystem(t().msgGpsDenied, true);
      } else if (state.mode === 'gps' && isGpsReady() && Number.isFinite(state.gpsAccuracy)) {
        speakSystem(t().msgCheckGpsReady(Math.round(state.gpsAccuracy)), true);
      } else {
        speakSystem(t().msgCheckGpsWait, true);
      }
    });
  }

  btnMode.addEventListener('click', () => enableGpsMode());
  if (btnIndoorMode) btnIndoorMode.addEventListener('click', () => enableIndoorMode(false, { fromModeSwitch: true, wasRunning: state.running }));
  if (btnRecenterHome) btnRecenterHome.addEventListener('click', () => { setQuickDrawerOpen(false, 'play'); recenterIndoorHome(); });
  if (strideSlider) {
    strideSlider.addEventListener('input', (e) => {
      const nextStride = Math.min(0.85, Math.max(0.32, Math.round((parseFloat(e.target.value) || 0.52) * 100) / 100));
      state.strideM = nextStride;
      state.personalStrideM = nextStride;
      state.personalSwingRef = null;
      state.personalStrideSource = 'manual';
      state.strideActiveSource = 'manual';
      state.strideProfile = 'custom';
      if (strideProfileSelect) strideProfileSelect.value = 'custom';
      if (strideVal) strideVal.textContent = `${state.strideM.toFixed(2)} m`;
      syncSliderAria();
    });
    strideSlider.addEventListener('change', () => {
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
      speakSystem(t().msgSafeSpotsCleared, true);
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
      state.osm.autoFlippedPathsOnly = false;
      if (state.osm.mode === 'off') {
        invalidatePendingOsmFetches();
        state.osm.active = false;
      }
      savePrefs();
      updateOsmStatusUI();
      syncOutdoorModeUI();
      if (state.mode !== 'indoor') {
        if (state.osm.mode !== 'off' && !state.osm.active) {
          fetchOsmMapForOrigin(state.gpsOrigin || null, { forceRespawn: true, manual: true });
        } else if (state.tutorialStep === 0) {
          spawnParkTargets(false);
        }
      }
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
      state.osm.autoOfflinePack = '';
      if (getOfflinePresetMap(state.osm.preset)) {
        const offMap = getOfflinePresetMap(state.osm.preset);
        let autoSwitched = false;
        if (state.osm.mode !== 'paths_only') {
          state.osm.mode = 'paths_only';
          state.osm.autoFlippedPathsOnly = true;
          if (osmModeSelect) osmModeSelect.value = 'paths_only';
          autoSwitched = true;
        }
        if (state.outdoorAreaMode === 'radius') {
          state.outdoorAreaMode = 'area';
          if (outdoorAreaModeSelect) outdoorAreaModeSelect.value = 'area';
          syncOutdoorModeUI();
          autoSwitched = true;
        }
        savePrefs();
        fetchOsmMapForOrigin(OSM_PRESETS[state.osm.preset], { forceRespawn: true, manual: true });
        syncStartPromptCard();
        if (autoSwitched && typeof t().msgPresetAutoSwitched === 'function') {
          const pName = (offMap && offMap.name) || state.osm.preset;
          speakSystem(t().msgPresetAutoSwitched(pName), true);
        }
        return;
      }
      if (!state.osm.preset) {
        clearOsmMapData({ statusKey: 'osmStatusIdle' });
        if (state.osm.autoFlippedPathsOnly) {
          state.osm.mode = 'parks_paths';
          state.osm.autoFlippedPathsOnly = false;
          if (osmModeSelect) osmModeSelect.value = 'parks_paths';
        }
        savePrefs();
        updateOsmStatusUI();
        syncOutdoorModeUI();
        syncStartPromptCard();
        if (state.mode === 'gps' && state.gpsOrigin && state.osm.mode !== 'off') {
          fetchOsmMapForOrigin(state.gpsOrigin, { forceRespawn: true, manual: true });
        } else {
          speakSystem(t().msgOsmPresetCleared, true);
          if (state.mode !== 'indoor' && state.tutorialStep === 0 && state.targets.length > 0) {
            spawnParkTargets(false);
          }
        }
        renderUI();
        return;
      }
      if (state.osm.autoFlippedPathsOnly) {
        state.osm.mode = 'parks_paths';
        state.osm.autoFlippedPathsOnly = false;
        if (osmModeSelect) osmModeSelect.value = 'parks_paths';
      }
      savePrefs();
      if (OSM_PRESETS[state.osm.preset]) {
        fetchOsmMapForOrigin(OSM_PRESETS[state.osm.preset], { forceRespawn: true, manual: true, useGpsFrame: state.mode === 'gps' });
      }
      syncStartPromptCard();
    });
  }
  if (btnFetchOsm) {
    btnFetchOsm.addEventListener('click', () => fetchOsmMapForOrigin(null, { forceRespawn: true, manual: true, useGpsFrame: state.mode === 'gps' }));
  }
  btnRespawn.addEventListener('click', () => {
    if (state.mode === 'sim') { state.player.x = 0; state.player.y = 0; }
    spawnParkTargets(true, { keepParkCenter: state.mode === 'indoor' });
    closeSettings();
  });
  btnDropHere.addEventListener('click', () => { dropCustomTargetHere(); closeSettings(); });

  function handleSrModeChange() {
    if (chkSrMode.checked) stopAllVoice();
    else {
      ['srLive', 'quickDrawerSrLive', 'storySrLive', 'learningSrLive', 'indoorRoomSrLive', 'startPromptSrLive'].forEach((id) => {
        const el = $(id);
        if (el) el.textContent = '';
      });
    }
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
        handleLanguageSelection(lang);
      } else {
        syncWelcomeCard();
      }
    });
  };
  bindWelcomeLang(btnWelcomeLangIs, 'is');
  bindWelcomeLang(btnWelcomeLangEn, 'en');
  bindWelcomeLang(btnWelcomeLangDa, 'da');
  const bindWelcomeAge = (btn, profile) => {
    if (!btn) return;
    btn.addEventListener('click', () => {
      if (state.ageProfile === profile) {
        syncWelcomeCard();
        return;
      }
      applyAgeProfile(profile);
    });
  };
  bindWelcomeAge(btnWelcomeAgeUnder6, 'under6');
  bindWelcomeAge(btnWelcomeAge6to12, 'age6to12');
  bindWelcomeAge(btnWelcomeAgeAdult, 'adult');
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
  if (btnWelcomeLearn) {
    btnWelcomeLearn.addEventListener('click', () => {
      if (welcomeCard) welcomeCard.classList.add('hidden');
      if (document.body && document.body.classList) document.body.classList.remove('first-run');
      openLearningMenu();
    });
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
  if (btnCviAction) btnCviAction.addEventListener('click', () => {
    interactWithNearest();
  });
  if (btnCviCallHome) btnCviCallHome.addEventListener('click', () => toggleCallHome());
  if (btnCviPause) btnCviPause.addEventListener('click', () => {
    setGameRunning(false, false);
    restorePlayFocus();
  });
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
  [chkFocusDuck, chkSrMode, chkHomeAnchor, chkAmbientBreeze, chkStepSounds, chkShakeGreet, chkHeadShadow, chkAutoAnnounce, chkFocusSparkle, chkSpeech].filter(Boolean).forEach((chk) => {
    chk.addEventListener('change', savePrefs);
  });

  btnAnnounce.addEventListener('click', () => { announceNearest(); });
  btnInteract.addEventListener('click', () => {
    interactWithNearest();
  });

  btnRepeatRiddle.addEventListener('click', () => {
    if (!state.activeRiddle) return;
    playActiveRiddleAudio();
  });
  if (btnRiddlePause) {
    btnRiddlePause.addEventListener('click', () => {
      if (!state.activeRiddle) return;
      setGameRunning(!state.running, false);
      focusSafely(btnRiddlePause);
    });
  }

  if (btnRepeatMovement) {
    btnRepeatMovement.addEventListener('click', () => {
      if (!state.activeMovement) return;
      playActiveMovementAudio(true);
    });
  }
  if (btnMovementPause) {
    btnMovementPause.addEventListener('click', () => {
      if (!state.activeMovement) return;
      setGameRunning(!state.running, false);
      focusSafely(btnMovementPause);
    });
  }
  if (btnMovementStep) {
    btnMovementStep.addEventListener('click', () => {
      if (!state.activeMovement) return;
      recordMovementAction(state.activeMovement.challenge.action, true);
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
      if (typeof practiceState !== 'undefined' && practiceState.open) {
        e.preventDefault();
        exitPracticeSession(true);
        return;
      }
      if (startPromptCard && !startPromptCard.classList.contains('hidden')) {
        e.preventDefault();
        closeStartPrompt(true, { cancelled: true });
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
      if (welcomeCard && !welcomeCard.classList.contains('hidden')) {
        e.preventDefault();
        dismissWelcomeCard(true);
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
        nowEpochMs: devSim.clockOverride ? devSim.epochMs : Date.now(),
        lang: state.lang,
        mode: state.mode,
        running: state.running,
        tickLoopActive: Boolean(tickTimer),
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
        introHunt: state.introHunt ? { ...state.introHunt } : { active: false, completed: false, creatureId: 'cricket' },
        introHuntCompleted: Boolean(state.introHuntCompleted),
        introAwaitingChoice: Boolean(state.introAwaitingChoice),
        indoorTrackingConfidence: state.indoorTrackingConfidence || 'reliable',
        positionRecoveryOpen: Boolean(positionRecoveryBanner && !positionRecoveryBanner.classList.contains('hidden')),
        audioRecoveryOpen: Boolean(state.audioRecoveryOpen),
        introNextActionOpen: Boolean(introNextActionCard && !introNextActionCard.classList.contains('hidden')),
        streak: state.streak,
        catchesTotal: state.catchesTotal,
        roundEscapes: state.roundEscapes,
        roundHints: state.roundHints,
        roundAttempts: state.roundAttempts,
        playRadiusM: state.playRadiusM,
        indoorPlayMode: state.indoorPlayMode,
        indoorRoom: { ...state.indoorRoom },
        outdoorAreaMode: state.outdoorAreaMode,
        hasPlayedIndoorBefore: !!state.hasPlayedIndoorBefore,
        savedIndoorRoom: hasActiveIndoorRoom()
          ? { name: state.indoorRoom.name || '', widthM: state.indoorRoom.widthM, lengthM: state.indoorRoom.lengthM }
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
        personalStrideM: Number.isFinite(state.personalStrideM) ? state.personalStrideM : null,
        personalSwingRef: Number.isFinite(state.personalSwingRef) ? state.personalSwingRef : null,
        personalStrideSource: state.personalStrideSource || null,
        strideActiveSource: state.strideActiveSource || 'age_default',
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
        ttsBufferCount: voice.getTtsBufferCount(),
        carriedCreatures: state.carriedCreatures.map((c) => ({ ...c })),
        omEfficiencyCount: state.om.efficiencies.length,
        omLastNavigationType: state.om.events.length ? state.om.events[state.om.events.length - 1].navigationType : null,
        activeMovement: state.activeMovement ? {
          creatureId: state.activeMovement.target.arch.id,
          id: state.activeMovement.challenge.id,
          tier: state.activeMovement.challenge.tier,
          action: state.activeMovement.challenge.action,
          targetCount: state.activeMovement.challenge.targetCount,
          calmSafe: state.activeMovement.challenge.calmSafe,
          progress: state.activeMovement.progress,
          hintsUsed: state.activeMovement.hintsUsed,
          autoRemindersUsed: state.activeMovement.autoRemindersUsed || 0,
          wrongAttempts: state.activeMovement.wrongAttempts || 0,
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
        osm: { active: state.osm.active, mode: state.osm.mode, avoidStairs: state.osm.avoidStairs, statusKey: state.osm.statusKey, isOfflinePack: !!state.osm.isOfflinePack, preset: state.osm.preset, counts: { ...state.osm.counts } },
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
            wrongTries: tg.wrongTries,
            lastPlayedAt: tg.lastPlayedAt
          };
        }),
        lastCallHomePulseAt: state.lastCallHomePulseAt,
        sfxBusGain: sfxBus && sfxBus.gain ? sfxBus.gain.value : null,
        lastSpokenText: devSim.lastSpokenText
      }),
      setPlayer: ({ x, y, heading } = {}) => {
        const prevX = state.player.x;
        const prevY = state.player.y;
        if (typeof x === 'number' && Number.isFinite(x)) state.player.x = x;
        if (typeof y === 'number' && Number.isFinite(y)) state.player.y = y;
        if (typeof heading === 'number' && Number.isFinite(heading)) {
          state.player.heading = normalizeDeg(heading);
          indoorPdr.headingDeg = state.player.heading;
          if (typeof indoorPdr.syncHeadingReference === 'function') indoorPdr.syncHeadingReference();
        }
        if (state.player.x !== prevX || state.player.y !== prevY) {
          recordPlayerMovement(prevX, prevY, state.player.x, state.player.y);
        }
        if (state.mode === 'indoor' && indoorTracker) {
          indoorTracker.updateLiveReference(captureCurrentIndoorReference());
        }
        if (state.mode === 'gps' && state.gpsOrigin && !state.gpsSignalLost) {
          state.lastGpsTrustedObsAt = nowPerf();
          state.lastGpsAnyObsAt = state.lastGpsTrustedObsAt;
        }
        tick();
        renderUI(undefined, true);
        return { ...state.player };
      },
      turn: (deltaDeg) => {
        state.player.heading = normalizeDeg(state.player.heading + (Number(deltaDeg) || 0));
        indoorPdr.headingDeg = state.player.heading;
        if (typeof indoorPdr.syncHeadingReference === 'function') indoorPdr.syncHeadingReference();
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
        if (state.mode === 'gps' && !state.gpsOrigin) {
          state.gpsOrigin = { lat: 64.1466, lon: -21.9426 };
          state.gpsHasFix = true;
          state.gpsLost = false;
          state.gpsAccuracy = 5;
          state.gpsLastFixAt = nowPerf();
          state.lastGpsTrustedObsAt = nowPerf();
          state.lastGpsAnyObsAt = state.lastGpsTrustedObsAt;
        }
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
        emitFix: ({ lat, lon, accuracy = 8, timestamp = undefined } = {}) => {
          if (typeof devSim.geoWatchSuccess === 'function') {
            const payload = { coords: { latitude: lat, longitude: lon, accuracy } };
            if (timestamp !== undefined) payload.timestamp = timestamp;
            devSim.geoWatchSuccess(payload);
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
            devSim.perfMs = Math.max(2500, state.lastTickAt || performance.now(), (indoorPdr.lastSampleMs || 0) + 50);
            devSim.epochMs = Date.now();
          } else if (devSim.perfMs - lastShakeRef <= 1850) {
            devSim.perfMs = lastShakeRef + 1900;
          }
          if (Number.isFinite(indoorPdr.lastSampleMs) && devSim.perfMs <= indoorPdr.lastSampleMs) {
            devSim.perfMs = indoorPdr.lastSampleMs + 50;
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
        isPointSafe: (x, y, forSpawn = true) => isPointSafe(x, y, forSpawn),
        getGpsReadiness: (opts) => getGpsReadinessState(opts)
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
          sfxBusGain: sfxBus && sfxBus.gain ? sfxBus.gain.value : null,
          reverbBusGain: reverbBus && reverbBus.gain ? reverbBus.gain.value : null,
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
          if (kind === 'tts') voice.deleteTtsBuffer(key);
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
      },
      learning: {
        getState: () => ({
          open: practiceState.open,
          view: practiceState.view,
          active: practiceState.active,
          exerciseId: practiceState.exerciseId,
          difficulty: practiceState.difficulty,
          phase: practiceState.phase,
          paused: practiceState.paused,
          attempts: practiceState.attempts,
          completedAttempts: practiceState.completedAttempts,
          audioReady: typeof isPracticeAudioReady === 'function' ? isPracticeAudioReady() : Boolean(practiceState.audioReady),
          hintsUsed: practiceState.hintsUsed,
          targetDirectionDeg: practiceState.targetDirectionDeg,
          targetDistanceM: practiceState.targetDistanceM,
          practiceHome: { ...practiceState.practiceHome },
          practicePlayer: { ...practiceState.practicePlayer },
          accumTurnDeg: practiceState.accumTurnDeg,
          stepCount: practiceState.stepCount,
          activeSources: practiceState.activeAudioSources.length,
          activePanners: practiceState.activePanners.length,
          scheduledTimers: practiceState.scheduledTimers.length,
          soundHistory: soundHistory.map((h) => h.lessonId),
          lastPreviewPanner: practiceState.lastPreviewPanner,
          lastHomePanner: practiceState.lastHomePanner,
          boundaryWarned: practiceState.boundaryWarned,
          boundarySuspended: practiceState.boundarySuspended,
          pausedFromHidden: practiceState.pausedFromHidden,
          memoryReady: practiceState.memoryReady,
          loopCycles: practiceState.loopCycles,
          targetDirKey: practiceState.targetDirKey,
          targetClock: practiceState.targetClock,
          nearFarDists: practiceState.nearFarDists.slice(),
          adventureStage: practiceState.adventureStage,
          mvType: practiceState.mvType,
          mvTargetDeg: practiceState.mvTargetDeg
        }),
        getObjective: () => getCurrentPracticeObjective(),
        getPlayedSounds: () => practiceState.playedSoundLog.slice(),
        clearPlayedSounds: () => { practiceState.playedSoundLog.length = 0; },
        openHub: () => openLearningMenu(),
        openSounds: () => openSoundLibrary(),
        playLesson: (id) => playLearningSound(id),
        playCreaturePreview: (id, opts) => playCreatureSpatialPreview(id, opts),
        startExercise: (id, diff, opts) => startPracticeSession(id, diff, Object.assign({ skipReadiness: !(opts && opts.runReadinessCheck) }, opts || {})),
        nextAttempt: () => startPracticeAttempt(),
        evaluateAttempt: (input) => evaluatePracticeAttempt(input),
        triggerLoopTick: () => playPracticeLoopSound(),
        pause: () => pausePracticeSession(),
        resume: () => resumePracticeSession(),
        exit: () => exitPracticeSession(false),
        openWhatHeard: () => openWhatDidIHear(),
        recordSound: (id) => recordMeaningfulSound(id)
      },
      story: {
        getState: () => ({
          open: storyState.open,
          sceneId: storyState.sceneId,
          idx: storyState.idx,
          eventId: storyState.events[storyState.idx] ? storyState.events[storyState.idx].eventId : null,
          totalEvents: storyState.events.length,
          playing: storyState.playing,
          paused: storyState.paused,
          waitingChoice: storyState.waitingChoice,
          missingAudio: storyState.missingAudio,
          selectedBranchId: storyState.selectedBranchId,
          sessionId: storyState.sessionId,
          activeTimers: storyState.timers.length,
          transcriptOpen: storyState.transcriptOpen,
          lastPlayedClipId: storyState.lastPlayedClipId,
          lastReactionKey: storyState.lastReactionKey,
          completed: storyState.completed
        }),
        buildSequence: (sceneId, firstCreature, branchId) => buildStorySequence(sceneId, firstCreature, branchId),
        openScene: (sceneId, opts) => openStoryScene(sceneId, opts),
        pause: () => pauseStoryPlayer(),
        resume: () => resumeStoryPlayer(),
        stepBack: () => stepBackStoryPlayer(),
        restart: () => restartStoryPlayer(),
        stepForward: () => playStoryEventAt(storyState.idx + 1),
        choose: (optionId) => selectStoryChoice(optionId),
        retryMissing: () => retryMissingStoryClip(),
        readMissingLine: () => readMissingStoryLine(),
        continueMissing: () => continueMissingStoryLine(),
        close: (opts) => closeStoryPlayer(opts),
        playReaction: (creatureId, phase, opts) => playCharacterReaction(creatureId, phase, opts),
        getReactionHistory: () => devSim.reactionClipsPlayed.slice(),
        clearReactionHistory: () => { devSim.reactionClipsPlayed.length = 0; },
        getMeadowCreatures: () => getMeadowCreatures(loadCollection(), storage.loadStoryProgress(state.ageProfile)).map((c) => c.id),
        getProgress: () => storage.loadStoryProgress(state.ageProfile),
        getMilestones: (ageProfile) => storage.getStoryMilestones(ageProfile || state.ageProfile),
        recordHomecoming: (ids, opts) => storage.recordStoryHomecoming(ids, Object.assign({ ageProfile: state.ageProfile }, opts || {})),
        setTempScene: (() => {
          const priorScenes = new Map();
          return (sceneId, sceneObj, clipsMap) => {
            if (!StoryBank) return false;
            if (sceneObj === null) {
              if (priorScenes.has(sceneId)) {
                StoryBank.scenes[sceneId] = priorScenes.get(sceneId);
                priorScenes.delete(sceneId);
              } else {
                delete StoryBank.scenes[sceneId];
              }
            } else {
              if (!priorScenes.has(sceneId) && Object.prototype.hasOwnProperty.call(StoryBank.scenes, sceneId)) {
                priorScenes.set(sceneId, StoryBank.scenes[sceneId]);
              }
              StoryBank.scenes[sceneId] = sceneObj;
              if (clipsMap) Object.assign(StoryBank.clips, clipsMap);
            }
            lastCollectionSig = '';
            renderCollection();
            return true;
          };
        })()
      },
      privacy: {
        scrubReportCoords: (text) => scrubReportCoords(text),
        sanitizeBugReportPayload: (payload) => sanitizeBugReportPayload(payload)
      }
    };
  }

  // =========================================================================
  // 13. Learn the Sounds, Practise a Skill & "What Did I Just Hear?"
  // =========================================================================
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
      try { panner.disconnect(); } catch (_) {}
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
      try { s.onended = null; } catch (_) {}
      try { s.stop(); } catch (_) {}
      try { s.disconnect(); } catch (_) {}
    }
    while (practiceState.activePanners.length) {
      const p = practiceState.activePanners.pop();
      try { p.disconnect(); } catch (_) {}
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
    sfxLoadPromise = null;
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
    if (!audioCtx || audioCtx.state !== 'running' || !sfxBus || !buf) {
      const errReason = (!audioCtx || audioCtx.state !== 'running')
        ? `ctx_${audioCtx ? audioCtx.state : 'missing'}`
        : 'missing_buffer';
      if (!opts.silentFallback) speakSystem(Llearn().audioMissingFallback, true);
      if (typeof opts.onError === 'function') opts.onError(errReason);
      return false;
    }
    if (!opts.preserveOtherSources) {
      stopLearningAudioNodesOnly();
    }
    const panner = new HeadShadowPanner(audioCtx, sfxBus, reverbBus);
    if (opts.trackSpec) panner._practiceTrack = opts.trackSpec;
    panner.update(distM, relDeg, 8, chkHeadShadow ? chkHeadShadow.checked : true, true);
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
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    src._cancelled = false;
    const normGain = audioCtx.createGain();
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
      try { src.disconnect(); } catch (_) {}
      try { normGain.disconnect(); } catch (_) {}
      try { panner.disconnect(); } catch (_) {}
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
      try { src.disconnect(); } catch (_) {}
      try { normGain.disconnect(); } catch (_) {}
      try { panner.disconnect(); } catch (_) {}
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
    if (!audioCtx || !sfxBus) return false;
    const homeDir = getDirectionToPracticeHome();
    const dist = homeDir.dist;
    const rel = dist > 0.05 ? homeDir.rel : 0;
    const panner = new HeadShadowPanner(audioCtx, sfxBus, reverbBus);
    panner._practiceTrack = { mode: 'home', isPortal: Boolean(isPortal) };
    panner.update(Math.max(0.5, dist), rel, 8, chkHeadShadow ? chkHeadShadow.checked : true, true);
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
      if (audioCtx && sfxBus) {
        const panner = new HeadShadowPanner(audioCtx, sfxBus, reverbBus);
        panner.update(2.2, 0, 8, true, true);
        practiceState.activePanners.push(panner);
        learningSounds.playHomeBrookPulse(panner.input);
      }
      return true;
    }
    if (lesson.soundType === 'home_beacon') {
      if (audioCtx && sfxBus) {
        const panner = new HeadShadowPanner(audioCtx, sfxBus, reverbBus);
        panner.update(2.5, 0, 8, true, true);
        practiceState.activePanners.push(panner);
        learningSounds.playCallHomeBeacon(panner.input);
      }
      return true;
    }
    if (lesson.soundType === 'portal_beacon') {
      if (audioCtx && sfxBus) {
        const panner = new HeadShadowPanner(audioCtx, sfxBus, reverbBus);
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
    const headShadow = chkHeadShadow ? chkHeadShadow.checked : true;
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
    if (typeof closeStoryPlayer === 'function' && typeof storyState !== 'undefined' && storyState && storyState.open) {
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

  function startPracticeSession(exerciseId, difficulty = null, opts = {}) {
    if (state.running) setGameRunning(false, false);
    stopLearningSound({ clearWatchdog: true });
    const ex = PRACTICE_EXERCISES.find((e) => e.id === exerciseId);
    if (!ex) return false;
    if (difficulty && ['learn', 'practise', 'challenge'].includes(difficulty)) {
      practiceState.difficulty = difficulty;
    }
    const needsSensors = isSensorDependentExercise(ex);
    if (needsSensors && DEV_SIM_ENABLED && devSim.sensorsUnavailable) {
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
      (DEV_SIM_ENABLED && (devSim.permissions.motion !== null || devSim.permissions.orientation !== null)) ||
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
      } else if (audioCtx && sfxBus) {
        const panner = new HeadShadowPanner(audioCtx, sfxBus, reverbBus);
        panner._practiceTrack = { mode: 'home', isPortal: false };
        panner.update(Math.max(0.5, obj.distM), obj.relDeg, 8, chkHeadShadow ? chkHeadShadow.checked : true, true);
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
    if (jump && exId === 'movement_practice' && practiceState.mvType === 'jump' && !(chkCalmMode && chkCalmMode.checked)) {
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
      if (restoredWelcome && welcomeCard && !welcomeCard.classList.contains('hidden')) {
        focusSafely($('welcomeTitle') || welcomeCard);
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

  // =========================================================================
  // 14. Interactive Fairytale Story Player & Character Reactions (Phase 1)
  // =========================================================================
  const storyState = {
    open: false,
    sceneId: null,
    firstHomecomingCreature: null,
    events: [],
    idx: 0,
    playing: false,
    paused: false,
    waitingChoice: false,
    missingAudio: false,
    choiceEvent: null,
    selectedBranchId: null,
    completed: false,
    sessionId: 0,
    timers: [],
    returnTab: 'play',
    returnFocusEl: null,
    returnFocusId: null,
    returnFocusChapterId: null,
    transcriptOpen: false,
    lastTranscriptSig: '',
    lastChoiceSig: '',
    lastPlayedClipId: null,
    lastReactionKey: null,
    lastReactionAt: -10000
  };

  function getStoryUi() {
    const L = t();
    return (L && L.storyUi) ? L.storyUi : {};
  }

  function getStorySpeakerName(speakerId) {
    const ch = StoryBank && StoryBank.characters && StoryBank.characters[speakerId];
    if (ch && ch.names && ch.names[state.lang]) return ch.names[state.lang];
    return speakerId || '';
  }

  function clearStoryTimers() {
    while (storyState.timers.length) {
      clearSchedTimeout(storyState.timers.pop());
    }
  }

  function stopStoryAudio() {
    clearStoryTimers();
    stopAllVoice();
    if (typeof stopStorySfx === 'function') stopStorySfx();
  }

  function schedStoryTimer(fn, ms) {
    const tid = schedTimeout(() => {
      const i = storyState.timers.indexOf(tid);
      if (i >= 0) storyState.timers.splice(i, 1);
      fn();
    }, ms);
    storyState.timers.push(tid);
    return tid;
  }

  // Canonical sequence builder: always reconstructs cleanly from the unchanged StoryBank
  function buildStorySequence(sceneId, firstHomecomingCreature, selectedBranchId) {
    if (!StoryBank || !StoryBank.scenes || !StoryBank.scenes[sceneId]) return [];
    const scene = StoryBank.scenes[sceneId];
    const pipFirst = firstHomecomingCreature === 'cricket';
    const flat = [];
    let seq = 0;
    const pushEv = (ev, prefix) => {
      const tag = ev.clip || ev.sfx || ev.id || ev.type;
      flat.push({ ...ev, eventId: `${prefix}_${seq++}_${tag}` });
    };
    (scene.events || []).forEach((ev) => {
      if (ev.type === 'branch_if_pip_first') {
        const chosen = pipFirst ? (ev.pipEvents || []) : (ev.otherEvents || []);
        const pfx = pipFirst ? 'open_pip' : 'open_other';
        chosen.forEach((sub) => pushEv(sub, pfx));
      } else if (ev.type === 'choice') {
        pushEv(ev, 'choice');
        if (selectedBranchId) {
          const opt = (ev.options || []).find((o) => o.id === selectedBranchId);
          if (opt && Array.isArray(opt.events)) {
            opt.events.forEach((sub, bi) => {
              flat.push({ ...sub, _branchId: opt.id, eventId: `branch_${opt.id}_${bi}_${sub.clip || sub.sfx || sub.type}` });
            });
          }
        }
      } else {
        pushEv(ev, 'main');
      }
    });
    return flat;
  }

  function getStoryClipText(clip) {
    if (!clip) return '';
    return clip[state.lang] || '';
  }

  function renderStoryTranscript(force = false) {
    const body = $('storyTranscriptBody');
    if (!body || !StoryBank) return;
    const sig = `${state.lang}|${storyState.sceneId}|${storyState.firstHomecomingCreature || ''}|${storyState.selectedBranchId || ''}|${storyState.events.length}`;
    if (!force && sig === storyState.lastTranscriptSig) return;
    storyState.lastTranscriptSig = sig;
    body.innerHTML = '';
    storyState.events.forEach((ev) => {
      if ((ev.type === 'dialogue' || ev.type === 'line') && StoryBank.clips[ev.clip]) {
        const clip = StoryBank.clips[ev.clip];
        const p = document.createElement('p');
        p.textContent = `${getStorySpeakerName(clip.speaker)}: ${getStoryClipText(clip)}`;
        body.appendChild(p);
      }
    });
  }

  function renderStoryChoiceUI(ev, force = false) {
    const wrap = $('storyChoiceWrap');
    const promptEl = $('storyChoicePrompt');
    const btnsEl = $('storyChoiceButtons');
    if (!wrap || !btnsEl || !ev) return;
    const sUi = getStoryUi();
    const promptTxt = (ev.prompt && ev.prompt[state.lang]) || sUi.choicePrompt;
    if (promptEl) setTextIfChanged(promptEl, promptTxt);
    const sig = `${state.lang}|${ev.id || ev.eventId || ''}|${(ev.options || []).map((o) => o.id).join(',')}`;
    if (force || sig !== storyState.lastChoiceSig) {
      storyState.lastChoiceSig = sig;
      btnsEl.innerHTML = '';
      (ev.options || []).forEach((opt) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'primary';
        btn.setAttribute('data-choice-id', opt.id);
        const lbls = opt.labels || opt.label || {};
        btn.textContent = lbls[state.lang] || opt.id;
        btn.addEventListener('click', () => selectStoryChoice(opt.id));
        btnsEl.appendChild(btn);
      });
    }
    wrap.classList.remove('hidden');
  }

  function syncStoryPlayerLocale(langChanged = false) {
    const sUi = getStoryUi();
    if ($('btnStoryBack10')) setTextIfChanged($('btnStoryBack10'), sUi.btnPrevDialogue);
    if ($('btnStoryRestart')) setTextIfChanged($('btnStoryRestart'), sUi.btnRestart);
    if ($('btnStoryClose')) setTextIfChanged($('btnStoryClose'), sUi.btnClose);
    if ($('btnStoryTranscript')) {
      setTextIfChanged($('btnStoryTranscript'), storyState.transcriptOpen ? sUi.btnHideTranscript : sUi.btnTranscript);
      setAttrIfChanged($('btnStoryTranscript'), 'aria-expanded', storyState.transcriptOpen ? 'true' : 'false');
    }
    if ($('storyTranscriptHeading')) setTextIfChanged($('storyTranscriptHeading'), sUi.transcriptHeading);
    if ($('btnStoryStartRescue')) setTextIfChanged($('btnStoryStartRescue'), sUi.btnStartRescue);
    if ($('btnStoryNextPreview')) setTextIfChanged($('btnStoryNextPreview'), sUi.btnNextPreview);
    if ($('btnStoryListenAgain')) setTextIfChanged($('btnStoryListenAgain'), sUi.btnListenAgain);
    if ($('btnStoryReturnBook')) setTextIfChanged($('btnStoryReturnBook'), sUi.btnReturnStorybook);
    if ($('btnStoryReturnPlay')) setTextIfChanged($('btnStoryReturnPlay'), sUi.btnReturnPlay);
    if ($('storyMissingText')) setTextIfChanged($('storyMissingText'), sUi.statusMissingClip);
    if ($('btnStoryRetry')) setTextIfChanged($('btnStoryRetry'), sUi.btnRetryRecording);
    if ($('btnStoryReadLine')) setTextIfChanged($('btnStoryReadLine'), sUi.btnReadLine);
    if ($('btnStoryContinueLine')) setTextIfChanged($('btnStoryContinueLine'), sUi.btnContinueLine);
    if ($('btnStoryMissingClose')) setTextIfChanged($('btnStoryMissingClose'), sUi.btnClose);
    if ($('btnStoryPlayPause')) {
      setTextIfChanged($('btnStoryPlayPause'), storyState.playing ? sUi.btnPause : (storyState.paused ? sUi.btnResume : sUi.btnPlay));
    }
    if (!storyState.open || !StoryBank || !storyState.sceneId) return;
    const scene = StoryBank.scenes[storyState.sceneId];
    if (scene && $('storyPlayerTitle')) {
      const titles = scene.titles || scene.title || {};
      setTextIfChanged($('storyPlayerTitle'), titles[state.lang] || '');
    }
    if ($('storyPlayerStatus')) {
      const statusText = storyState.missingAudio
        ? sUi.statusMissingClip
        : (storyState.waitingChoice
          ? sUi.statusChoiceReady
          : (storyState.completed ? sUi.statusDone : (storyState.paused ? sUi.statusPaused : sUi.statusPlaying)));
      setTextIfChanged($('storyPlayerStatus'), statusText);
    }
    renderStoryTranscript(langChanged);
    const curEv = storyState.events[storyState.idx];
    if (curEv && (curEv.type === 'dialogue' || curEv.type === 'line') && StoryBank.clips[curEv.clip]) {
      const clip = StoryBank.clips[curEv.clip];
      if ($('storyPlayerSpeaker')) setTextIfChanged($('storyPlayerSpeaker'), getStorySpeakerName(clip.speaker));
      if ($('storyPlayerLine')) setTextIfChanged($('storyPlayerLine'), getStoryClipText(clip));
    }
    if (storyState.waitingChoice && storyState.choiceEvent) {
      renderStoryChoiceUI(storyState.choiceEvent, langChanged);
    }
    if (langChanged && storyState.playing && !storyState.waitingChoice && !storyState.missingAudio && !storyState.completed) {
      storyState.sessionId++;
      stopStoryAudio();
      playStoryEventAt(storyState.idx);
    }
  }

  function selectStoryChoice(optionId) {
    if (!storyState.open || !storyState.waitingChoice || !storyState.choiceEvent) return false;
    const ev = storyState.choiceEvent;
    const opt = (ev.options || []).find((o) => o.id === optionId);
    if (!opt) return false;
    const choiceEventId = ev.eventId;
    storyState.waitingChoice = false;
    storyState.missingAudio = false;
    storyState.selectedBranchId = opt.id;
    storyState.choiceEvent = null;
    // Move focus to a stable surviving element BEFORE hiding the choice controls so focus never drops to document.body
    if ($('storyPlayerLine')) focusSafely($('storyPlayerLine'));
    else if ($('btnStoryPlayPause')) focusSafely($('btnStoryPlayPause'));
    if ($('storyChoiceWrap')) $('storyChoiceWrap').classList.add('hidden');
    if ($('storyMissingWrap')) $('storyMissingWrap').classList.add('hidden');
    // Reconstruct canonical sequence cleanly from unchanged StoryBank so branch is inserted exactly once
    storyState.events = buildStorySequence(storyState.sceneId, storyState.firstHomecomingCreature, opt.id);
    const choiceIdx = storyState.events.findIndex((e) => e.eventId === choiceEventId);
    const nextIdx = choiceIdx >= 0 ? choiceIdx + 1 : storyState.idx + 1;
    storyState.playing = true;
    storyState.paused = false;
    renderStoryTranscript(true);
    syncStoryPlayerLocale(false);
    playStoryEventAt(nextIdx);
    return true;
  }

  function finishStoryScene() {
    storyState.playing = false;
    storyState.paused = false;
    storyState.waitingChoice = false;
    storyState.missingAudio = false;
    storyState.completed = true;
    clearStoryTimers();
    if ($('storyMissingWrap')) $('storyMissingWrap').classList.add('hidden');
    if (storyState.sceneId) {
      // Teaser/preview scenes must not mark full chapters completed or unlock later chapters
      if (!/_teaser$|_preview$/i.test(storyState.sceneId)) {
        storage.markStoryChapterCompleted(storyState.sceneId, storyState.selectedBranchId);
      }
      storage.saveStoryCheckpoint(null, 0, null, null, storyState.sceneId);
    }
    const curScene = (StoryBank && StoryBank.scenes) ? StoryBank.scenes[storyState.sceneId] : null;
    const nextPreviewId = (curScene && curScene.nextPreviewSceneId && StoryBank.scenes[curScene.nextPreviewSceneId])
      ? curScene.nextPreviewSceneId
      : (storyState.sceneId === 'ch1' && StoryBank && StoryBank.scenes && StoryBank.scenes.ch2_teaser ? 'ch2_teaser' : null);
    storyState.nextPreviewSceneId = nextPreviewId;
    const finishWrap = $('storyFinishWrap');
    if (finishWrap) finishWrap.classList.remove('hidden');
    const rescueWrap = $('btnStoryStartRescueWrap');
    if (rescueWrap) rescueWrap.classList.toggle('hidden', storyState.sceneId !== 'intro');
    const nextWrap = $('btnStoryNextPreviewWrap');
    if (nextWrap) nextWrap.classList.toggle('hidden', !nextPreviewId);
    syncStoryPlayerLocale(false);
    renderCollection();
    const sUi = getStoryUi();
    announceSR(sUi.statusDone);
    const focusTarget = (storyState.sceneId === 'intro' && $('btnStoryStartRescue'))
      ? $('btnStoryStartRescue')
      : ((nextPreviewId && $('btnStoryNextPreview')) ? $('btnStoryNextPreview') : $('btnStoryReturnBook'));
    if (focusTarget) focusSafely(focusTarget);
  }

  function showMissingStoryAudio(reason = 'clip_missing') {
    storyState.playing = false;
    storyState.paused = true;
    storyState.missingAudio = true;
    storyState.missingReason = reason;
    clearStoryTimers();
    if ($('storyMissingWrap')) $('storyMissingWrap').classList.remove('hidden');
    syncStoryPlayerLocale(false);
    const interrupted = reason === 'audio_interrupted';
    const msg = interrupted ? (t().msgAudioInterruptedStory || getStoryUi().missingAudio) : (getStoryUi() && getStoryUi().missingAudio);
    if (interrupted && $('storyPlayerStatus') && msg) setTextIfChanged($('storyPlayerStatus'), msg);
    if (msg) announceSR(msg, true);
    if ($('btnStoryRetry')) focusSafely($('btnStoryRetry'));
  }

  async function retryMissingStoryClip() {
    if (!storyState.open || !storyState.missingAudio) return false;
    const mySid = ++storyState.sessionId;
    const ev = storyState.events[storyState.idx];
    const LL = Llearn();
    if (LL.storyRetryLoading) announceSR(LL.storyRetryLoading, true);
    const clipId = ev && ev.clip ? `${state.lang}|story|${ev.clip}` : null;
    let packOk = true;
    if (clipId && voice && typeof voice.ensurePackLoaded === 'function') {
      try {
        packOk = await voice.ensurePackLoaded({ lang: state.lang, clipId });
      } catch (_) {
        packOk = false;
      }
    }
    if (!storyState.open || storyState.sessionId !== mySid) return false;
    if (!packOk || (clipId && voice && typeof voice.hasClipData === 'function' && !voice.hasClipData(clipId))) {
      if (LL.storyRetryFailed) announceSR(LL.storyRetryFailed, true);
      if ($('btnStoryRetry')) focusSafely($('btnStoryRetry'));
      return false;
    }
    storyState.missingAudio = false;
    // Relocate focus away from the hidden recovery button before hiding #storyMissingWrap
    if ($('storyPlayerLine')) focusSafely($('storyPlayerLine'));
    if ($('storyMissingWrap')) $('storyMissingWrap').classList.add('hidden');
    storyState.playing = true;
    storyState.paused = false;
    syncStoryPlayerLocale(false);
    if (LL.storyRetrySuccess) announceSR(LL.storyRetrySuccess, true);
    playStoryEventAt(storyState.idx);
    return true;
  }

  function readMissingStoryLine() {
    if (!storyState.open || !storyState.missingAudio) return false;
    const ev = storyState.events[storyState.idx];
    const clip = ev && StoryBank && StoryBank.clips ? StoryBank.clips[ev.clip] : null;
    if (!clip) return continueMissingStoryLine();
    const lineText = getStoryClipText(clip);
    const fullSpoken = `${getStorySpeakerName(clip.speaker)}: ${lineText}`;
    ++storyState.sessionId;
    // Always route fallback dialogue through the in-modal #storySrLive region when SR mode is on (or speech is off)
    // and keep the player on the current line until they deliberately choose Continue.
    if ((chkSrMode && chkSrMode.checked) || !chkSpeech || !chkSpeech.checked) {
      announceSR(fullSpoken, true);
      return true;
    }
    if (chkSpeech && chkSpeech.checked) {
      speakSystem(fullSpoken, true, null, true);
      return true;
    }
    return false;
  }

  function continueMissingStoryLine() {
    if (!storyState.open) return false;
    storyState.missingAudio = false;
    if ($('storyMissingWrap')) $('storyMissingWrap').classList.add('hidden');
    if ($('storyPlayerLine')) focusSafely($('storyPlayerLine'));
    storyState.playing = true;
    storyState.paused = false;
    syncStoryPlayerLocale(false);
    playStoryEventAt(storyState.idx + 1);
    return true;
  }

  function playStoryEventAt(idx) {
    if (!storyState.open) return;
    if (idx < 0) idx = 0;
    if (idx >= storyState.events.length) {
      finishStoryScene();
      return;
    }
    storyState.idx = idx;
    storyState.missingAudio = false;
    if ($('storyMissingWrap')) $('storyMissingWrap').classList.add('hidden');
    storyState.sessionId++;
    const mySid = storyState.sessionId;
    stopStoryAudio();
    const ev = storyState.events[idx];
    if (storyState.sceneId) {
      storage.saveStoryCheckpoint(storyState.sceneId, idx, storyState.selectedBranchId, ev.eventId || null);
    }
    if (ev.type === 'end' || ev.type === 'complete') {
      finishStoryScene();
      return;
    }
    if (ev.type === 'choice') {
      storyState.playing = false;
      storyState.paused = false;
      storyState.waitingChoice = true;
      storyState.choiceEvent = ev;
      renderStoryChoiceUI(ev, false);
      syncStoryPlayerLocale(false);
      // Focus the question heading directly (no duplicate live-region announcement)
      if ($('storyChoicePrompt')) focusSafely($('storyChoicePrompt'));
      return;
    }
    if (ev.type === 'pause') {
      const waitMs = Math.max(80, Number(ev.ms) || 500);
      schedStoryTimer(() => {
        if (storyState.open && storyState.playing && storyState.sessionId === mySid) {
          playStoryEventAt(idx + 1);
        }
      }, waitMs);
      return;
    }
    if (ev.type === 'sfx') {
      const isCurrentCue = () => storyState.open && storyState.playing && storyState.sessionId === mySid;
      const nextCue = () => { if (isCurrentCue()) playStoryEventAt(idx + 1); };
      const synthFallback = () => {
        if (!isCurrentCue()) return;
        const sfxDur = (typeof playStorySfx === 'function') ? playStorySfx(ev.sfx) : 450;
        schedStoryTimer(nextCue, Math.max(120, Number(ev.durationMs) || sfxDur || 850));
      };
      if (!sounds.startStoryScore || !sounds.startStoryScore(ev.sfx, nextCue, synthFallback)) synthFallback();
      return;
    }
    if (ev.type === 'dialogue' || ev.type === 'line') {
      const clip = StoryBank && StoryBank.clips ? StoryBank.clips[ev.clip] : null;
      if (!clip) {
        playStoryEventAt(idx + 1);
        return;
      }
      const lineText = getStoryClipText(clip);
      storyState.lastPlayedClipId = ev.clip;
      if ($('storyPlayerSpeaker')) setTextIfChanged($('storyPlayerSpeaker'), getStorySpeakerName(clip.speaker));
      if ($('storyPlayerLine')) setTextIfChanged($('storyPlayerLine'), lineText);
      const advanceNext = () => {
        if (!storyState.open || !storyState.playing || storyState.sessionId !== mySid) return;
        const postPause = Number(ev.pauseAfterMs) || 180;
        schedStoryTimer(() => {
          if (storyState.open && storyState.playing && storyState.sessionId === mySid) {
            playStoryEventAt(idx + 1);
          }
        }, postPause);
      };
      let clipMissing = false;
      voice.playClip('story', ev.clip, {
        ignoreSpeechToggle: true,
        interrupt: true,
        onFallback: (_interrupt, reason) => {
          clipMissing = true;
          if (storyState.open && storyState.sessionId === mySid) {
            showMissingStoryAudio(reason || 'clip_missing');
          }
        },
        onEnded: () => {
          if (clipMissing || !storyState.open || !storyState.playing || storyState.sessionId !== mySid) return;
          advanceNext();
        }
      });
    }
  }

  function resolveStoryCheckpointPosition(events, cp) {
    if (!cp || !events.length) return 0;
    if (cp.eventId) {
      const found = events.findIndex((e) => e.eventId === cp.eventId);
      if (found >= 0) return found;
    }
    if (Number.isFinite(cp.eventIdx) && cp.eventIdx >= 0 && cp.eventIdx < events.length) {
      const candidate = events[cp.eventIdx];
      if (candidate && candidate.type !== 'end' && candidate.type !== 'complete') {
        return cp.eventIdx;
      }
    }
    // Safe fallback for broken v1.26.0 checkpoints (out-of-bounds index): return to choice event if present, else 0; never silently complete
    const choiceIdx = events.findIndex((e) => e.type === 'choice');
    return choiceIdx >= 0 ? choiceIdx : 0;
  }

  function openStoryScene(sceneId, opts = {}) {
    if (!StoryBank || !StoryBank.scenes || !StoryBank.scenes[sceneId]) return false;
    stopFairytaleChorus();
    if (typeof exitPracticeSession === 'function' && practiceState && practiceState.open) {
      exitPracticeSession(false);
    }
    if (state.running) setGameRunning(false, false);
    storyState.sessionId++;
    stopStoryAudio();

    const prog = storage.loadStoryProgress(state.ageProfile);
    const sceneCp = (prog.checkpoints && prog.checkpoints[sceneId])
      ? prog.checkpoints[sceneId]
      : ((prog.checkpoint && prog.checkpoint.sceneId === sceneId) ? prog.checkpoint : null);
    const cp = opts.resumeFromCheckpoint ? sceneCp : null;
    const restoredBranch = (cp && cp.branchId) ? cp.branchId : null;

    storyState.open = true;
    storyState.sceneId = sceneId;
    storyState.firstHomecomingCreature = prog.firstHomecomingCreature || null;
    storyState.selectedBranchId = restoredBranch;
    storyState.events = buildStorySequence(sceneId, storyState.firstHomecomingCreature, restoredBranch);
    storyState.idx = 0;
    storyState.playing = false;
    storyState.paused = false;
    storyState.waitingChoice = false;
    storyState.missingAudio = false;
    storyState.choiceEvent = null;
    storyState.completed = false;
    storyState.transcriptOpen = false;
    storyState.lastTranscriptSig = '';
    storyState.lastChoiceSig = '';
    storyState.returnTab = opts.returnTab || state.activeTab || 'play';
    const activeEl = (typeof document !== 'undefined' && document.activeElement && document.activeElement !== document.body)
      ? document.activeElement
      : null;
    storyState.returnFocusEl = activeEl;
    storyState.returnFocusId = (activeEl && activeEl.id) ? activeEl.id : null;
    storyState.returnFocusChapterId = (activeEl && typeof activeEl.getAttribute === 'function') ? activeEl.getAttribute('data-chapter-id') : null;

    if (sceneId === 'intro' && prog.introStatus !== 'completed') {
      storage.setStoryIntroStatus('in_progress');
    }
    if (welcomeCard) welcomeCard.classList.add('hidden');
    if (document.body && document.body.classList) document.body.classList.remove('first-run');
    if ($('storyChoiceWrap')) $('storyChoiceWrap').classList.add('hidden');
    if ($('storyMissingWrap')) $('storyMissingWrap').classList.add('hidden');
    if ($('storyFinishWrap')) $('storyFinishWrap').classList.add('hidden');
    if ($('storyTranscriptWrap')) $('storyTranscriptWrap').classList.add('hidden');
    if ($('storyPlayerCard')) $('storyPlayerCard').classList.remove('hidden');

    initAudio();
    ensureAudioRunning();

    const startIdx = cp ? resolveStoryCheckpointPosition(storyState.events, cp) : 0;
    storyState.idx = startIdx;
    syncStoryPlayerLocale(false);
    syncModalIsolation();
    if ($('storyPlayerTitle')) focusSafely($('storyPlayerTitle'));

    if (opts.autoPlay !== false) {
      storyState.playing = true;
      storyState.paused = false;
      syncStoryPlayerLocale(false);
      playStoryEventAt(startIdx);
    }
    return true;
  }

  function pauseStoryPlayer() {
    if (!storyState.open || !storyState.playing) return false;
    storyState.playing = false;
    storyState.paused = true;
    storyState.sessionId++;
    stopStoryAudio();
    syncStoryPlayerLocale(false);
    return true;
  }

  function resumeStoryPlayer() {
    if (!storyState.open || storyState.waitingChoice) return false;
    if (storyState.missingAudio) return retryMissingStoryClip();
    if (storyState.completed) return restartStoryPlayer();
    storyState.playing = true;
    storyState.paused = false;
    initAudio();
    ensureAudioRunning();
    syncStoryPlayerLocale(false);
    playStoryEventAt(storyState.idx);
    return true;
  }

  function stepBackStoryPlayer() {
    if (!storyState.open) return false;
    storyState.sessionId++;
    stopStoryAudio();
    storyState.waitingChoice = false;
    storyState.missingAudio = false;
    storyState.choiceEvent = null;
    storyState.completed = false;
    if ($('storyChoiceWrap')) $('storyChoiceWrap').classList.add('hidden');
    if ($('storyMissingWrap')) $('storyMissingWrap').classList.add('hidden');
    if ($('storyFinishWrap')) $('storyFinishWrap').classList.add('hidden');

    // Step back 1 dialogue line (or land cleanly on the decision if stepping back across a choice)
    const choiceIdx = storyState.events.findIndex((e) => e.type === 'choice');
    let targetIdx = Math.max(0, storyState.idx - 1);
    while (targetIdx > 0) {
      const ev = storyState.events[targetIdx];
      if (ev && (ev.type === 'dialogue' || ev.type === 'line' || ev.type === 'choice')) break;
      targetIdx--;
    }

    // If rewinding to or before a decision, clear previous branch selection and reconstruct canonical sequence
    if (storyState.selectedBranchId && choiceIdx >= 0 && targetIdx <= choiceIdx) {
      const targetEvId = storyState.events[targetIdx] ? storyState.events[targetIdx].eventId : null;
      storyState.selectedBranchId = null;
      storyState.events = buildStorySequence(storyState.sceneId, storyState.firstHomecomingCreature, null);
      const mapped = targetEvId ? storyState.events.findIndex((e) => e.eventId === targetEvId) : targetIdx;
      targetIdx = mapped >= 0 ? mapped : Math.min(targetIdx, Math.max(0, storyState.events.length - 1));
      renderStoryTranscript(true);
    }

    storyState.playing = true;
    storyState.paused = false;
    syncStoryPlayerLocale(false);
    playStoryEventAt(targetIdx);
    return true;
  }

  function restartStoryPlayer() {
    if (!storyState.open || !storyState.sceneId) return false;
    storyState.sessionId++;
    stopStoryAudio();
    storyState.selectedBranchId = null;
    storyState.events = buildStorySequence(storyState.sceneId, storyState.firstHomecomingCreature, null);
    storyState.idx = 0;
    storyState.waitingChoice = false;
    storyState.missingAudio = false;
    storyState.choiceEvent = null;
    storyState.completed = false;
    storyState.playing = true;
    storyState.paused = false;
    if ($('storyChoiceWrap')) $('storyChoiceWrap').classList.add('hidden');
    if ($('storyMissingWrap')) $('storyMissingWrap').classList.add('hidden');
    if ($('storyFinishWrap')) $('storyFinishWrap').classList.add('hidden');
    renderStoryTranscript(true);
    syncStoryPlayerLocale(false);
    playStoryEventAt(0);
    return true;
  }

  function isElementVisibleForFocus(el) {
    if (!el || el.disabled) return false;
    if (typeof document.contains === 'function' && !document.contains(el)) return false;
    let cur = el;
    while (cur && cur !== document.body) {
      if (cur.classList && cur.classList.contains('hidden')) return false;
      if (cur.hidden) return false;
      cur = cur.parentNode;
    }
    return true;
  }

  function closeStoryPlayer(opts = {}) {
    if (!storyState.open) return false;
    const wasIntro = storyState.sceneId === 'intro';
    const wasCompleted = storyState.completed;
    const closedIdx = storyState.idx;
    storyState.open = false;
    storyState.playing = false;
    storyState.paused = false;
    storyState.waitingChoice = false;
    storyState.missingAudio = false;
    storyState.choiceEvent = null;
    storyState.sessionId++;
    stopStoryAudio();

    if (wasIntro && !wasCompleted) {
      if (opts.skipped || closedIdx === 0) {
        storage.setStoryIntroStatus('skipped');
        storage.saveStoryCheckpoint(null, 0, null, null, 'intro');
      } else {
        storage.setStoryIntroStatus('in_progress');
      }
    }

    if ($('storyPlayerCard')) $('storyPlayerCard').classList.add('hidden');
    syncModalIsolation();
    renderCollection();
    const targetTab = opts.returnTab !== undefined ? opts.returnTab : (opts.returnToTab === false ? 'play' : storyState.returnTab);
    const restoredWelcome = !state.onboardingDone && targetTab === 'play';
    if (restoredWelcome) {
      syncWelcomeCard();
      syncModalIsolation();
    }
    if (targetTab && targetTab !== state.activeTab) {
      switchTab(targetTab, true);
      if (restoredWelcome && welcomeCard && !welcomeCard.classList.contains('hidden')) {
        focusSafely($('welcomeTitle') || welcomeCard);
      }
      return true;
    }
    if (restoredWelcome && welcomeCard && !welcomeCard.classList.contains('hidden')) {
      focusSafely($('welcomeTitle') || welcomeCard);
      return true;
    }
    flushPendingTutorialActionIfReady();

    // Restore focus to surviving originating control, recreated Storybook control, or safe visible tab fallback
    let focusTarget = null;
    if (isElementVisibleForFocus(storyState.returnFocusEl)) {
      focusTarget = storyState.returnFocusEl;
    } else if (storyState.returnFocusChapterId && storybookGrid && typeof storybookGrid.querySelector === 'function') {
      const recreated = storybookGrid.querySelector(`button[data-chapter-id="${storyState.returnFocusChapterId}"]`);
      if (isElementVisibleForFocus(recreated)) focusTarget = recreated;
    } else if (storyState.returnFocusId && isElementVisibleForFocus($(storyState.returnFocusId))) {
      focusTarget = $(storyState.returnFocusId);
    }

    if (focusTarget) {
      focusSafely(focusTarget);
    } else if (state.activeTab === 'collection') {
      focusSafely($('btnHearStoryIntro') || $('btnBackFromCollection') || tabCollection);
    } else {
      restorePlayFocus();
    }
    return true;
  }

  const REACTION_PHASE_MAP = {
    disc: 'discovery',
    discovery: 'discovery',
    greet: 'greeting',
    greeting: 'greeting',
    escort: 'escort',
    home: 'homecoming',
    homecoming: 'homecoming'
  };

  function playCharacterReaction(creatureId, phase, opts = {}) {
    if (state.toneStyle === 'explorer') return false;
    if (isBrowsingMenus() || storyState.open || state.activeRiddle || state.activeMovement) return false;
    if (!(chkSpeech && chkSpeech.checked) || (chkSrMode && chkSrMode.checked)) return false;
    const now = nowPerf();
    if (!opts.chainedAfterVoice && (now < (state.boundaryPriorityUntil || 0) || now < (state.accomplishmentHoldUntil || 0))) return false;
    // Lower priority than active O&M/safety/navigation speech unless explicitly chained after it
    if (!opts.chainedAfterVoice && voice.isBusy()) return false;
    const normPhase = REACTION_PHASE_MAP[phase] || phase;
    // Story consistency: do not introduce already-rescued Pip or Bubbles as newly lost
    if (normPhase === 'discovery') {
      const prog = storage.loadStoryProgress(state.ageProfile);
      if (prog && prog.homecomingsByCreature && (prog.homecomingsByCreature[creatureId] || 0) > 0) {
        if (opts && opts.target) opts.target._discReacted = true;
        return false;
      }
    }
    if (!opts.chainedAfterVoice && now - storyState.lastReactionAt < 3500) return false;
    const reactionsByCreature = (StoryBank && StoryBank.reactions) ? StoryBank.reactions[creatureId] : null;
    const pool = reactionsByCreature && reactionsByCreature[normPhase];
    if (!Array.isArray(pool) || !pool.length) return false;
    const candidates = pool.length > 1 ? pool.filter((k) => k !== storyState.lastReactionKey) : pool;
    const chosen = candidates[Math.floor(rand() * candidates.length)] || pool[0];
    storyState.lastReactionKey = chosen;
    storyState.lastReactionAt = now;
    const clipEntry = DEV_SIM_ENABLED
      ? { creatureId, phase: normPhase, clip: chosen, lang: state.lang, at: now, playbackStarted: false, playbackCompleted: false }
      : null;
    if (clipEntry) {
      devSim.reactionClipsPlayed.push(clipEntry);
      if (devSim.reactionClipsPlayed.length > 50) devSim.reactionClipsPlayed.shift();
    }
    const playPromise = voice.playClip('story', chosen, {
      interrupt: false,
      onEnded: () => {
        if (clipEntry) clipEntry.playbackCompleted = true;
        if (typeof opts.onEnded === 'function') opts.onEnded();
      }
    });
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise.then((started) => {
        if (clipEntry) clipEntry.playbackStarted = Boolean(started);
      }).catch(() => {});
    }
    return true;
  }

  // Story UI event bindings
  if ($('btnWelcomeHearStory')) {
    $('btnWelcomeHearStory').addEventListener('click', () => {
      openStoryScene('intro', { returnTab: 'play' });
    });
  }
  if ($('btnHearStoryIntro')) {
    $('btnHearStoryIntro').addEventListener('click', () => {
      openStoryScene('intro', { returnTab: 'collection' });
    });
  }
  if ($('btnContinueStory')) {
    $('btnContinueStory').addEventListener('click', () => {
      const prog = storage.loadStoryProgress();
      if (prog.checkpoint && prog.checkpoint.sceneId) {
        openStoryScene(prog.checkpoint.sceneId, { returnTab: 'collection', resumeFromCheckpoint: true });
      }
    });
  }
  if ($('btnStoryTeaser')) {
    $('btnStoryTeaser').addEventListener('click', () => {
      openStoryScene('ch2_teaser', { returnTab: 'collection' });
    });
  }
  if ($('btnStoryPlayPause')) {
    $('btnStoryPlayPause').addEventListener('click', () => {
      if (storyState.playing) pauseStoryPlayer();
      else resumeStoryPlayer();
    });
  }
  if ($('btnStoryBack10')) $('btnStoryBack10').addEventListener('click', () => stepBackStoryPlayer());
  if ($('btnStoryRestart')) $('btnStoryRestart').addEventListener('click', () => restartStoryPlayer());
  if ($('btnStoryTranscript')) {
    $('btnStoryTranscript').addEventListener('click', () => {
      storyState.transcriptOpen = !storyState.transcriptOpen;
      if ($('storyTranscriptWrap')) $('storyTranscriptWrap').classList.toggle('hidden', !storyState.transcriptOpen);
      syncStoryPlayerLocale(false);
    });
  }
  if ($('btnStoryClose')) $('btnStoryClose').addEventListener('click', () => closeStoryPlayer());
  if ($('btnStoryRetry')) $('btnStoryRetry').addEventListener('click', () => retryMissingStoryClip());
  if ($('btnStoryReadLine')) $('btnStoryReadLine').addEventListener('click', () => readMissingStoryLine());
  if ($('btnStoryContinueLine')) $('btnStoryContinueLine').addEventListener('click', () => continueMissingStoryLine());
  if ($('btnStoryMissingClose')) $('btnStoryMissingClose').addEventListener('click', () => closeStoryPlayer());
  if ($('btnStoryStartRescue')) {
    $('btnStoryStartRescue').addEventListener('click', () => {
      // Close story player synchronously and launch startTutorial inside the same user tap for iOS motion permissions
      closeStoryPlayer({ returnToTab: false });
      startTutorial();
    });
  }
  if ($('btnStoryNextPreview')) {
    $('btnStoryNextPreview').addEventListener('click', () => {
      openStoryScene(storyState.nextPreviewSceneId || 'ch2_teaser', { returnTab: storyState.returnTab });
    });
  }
  if ($('btnStoryListenAgain')) $('btnStoryListenAgain').addEventListener('click', () => restartStoryPlayer());
  if ($('btnStoryReturnBook')) $('btnStoryReturnBook').addEventListener('click', () => closeStoryPlayer({ returnTab: 'collection' }));
  if ($('btnStoryReturnPlay')) $('btnStoryReturnPlay').addEventListener('click', () => closeStoryPlayer({ returnTab: 'play' }));

  let activeOfflinePrepReqId = 0;
  let activeOfflinePrepLang = null;
  let activeOfflinePrepMissingChapters = 0;

  async function prepareOfflineAudioForLang(targetLang = state.lang) {
    const LL = Llearn();
    const statusEl = $('offlinePrepStatus');
    const reqId = ++activeOfflinePrepReqId;
    activeOfflinePrepLang = targetLang;
    // Request persistent storage & advisory estimate where supported without hardcoding storage caps.
    try {
      if (navigator.storage && typeof navigator.storage.persist === 'function') {
        await navigator.storage.persist().catch(() => false);
      }
      if (navigator.storage && typeof navigator.storage.estimate === 'function') {
        await navigator.storage.estimate().catch(() => null);
      }
    } catch (_) {}

    if (reqId !== activeOfflinePrepReqId) return false;

    const hasSw = ('serviceWorker' in navigator) && navigator.serviceWorker && navigator.serviceWorker.ready && typeof navigator.serviceWorker.ready.then === 'function';
    if (!hasSw) {
      if (statusEl && LL.offlineUnavailable) setTextIfChanged(statusEl, LL.offlineUnavailable);
      return false;
    }

    let urls = ['./audio_sfx.json', `./audio_${targetLang}.json`];
    let missingChapters = 0;
    try {
      const manifest = voice && typeof voice.loadBinaryManifest === 'function'
        ? await voice.loadBinaryManifest()
        : null;
      if (manifest && Array.isArray(manifest.packs) && manifest.packs.length > 0) {
        urls = ['./audio_packs_manifest.json'];
        manifest.packs.forEach((p) => {
          if (p.kind === 'sfx' || (p.kind === 'tts' && p.lang === targetLang)) {
            if (p.indexUrl) urls.push(p.indexUrl);
            if (p.binUrl) urls.push(p.binUrl);
          }
        });
        const cov = manifest.chapterCoverage && manifest.chapterCoverage[targetLang];
        if (cov && typeof cov === 'object') {
          missingChapters = Object.values(cov).filter((c) => c && !c.complete).length;
        }
      }
    } catch (_) {}

    if (reqId !== activeOfflinePrepReqId) return false;

    try {
      const reg = await navigator.serviceWorker.ready;
      if (reqId !== activeOfflinePrepReqId || targetLang !== state.lang) return false;
      const worker = (reg && reg.active) || navigator.serviceWorker.controller;
      if (worker && typeof worker.postMessage === 'function') {
        activeOfflinePrepMissingChapters = missingChapters;
        if (statusEl && LL.offlineDownloading) {
          setTextIfChanged(statusEl, LL.offlineDownloading(0, urls.length));
        }
        worker.postMessage({ type: 'WARM_AUDIO', urls, lang: targetLang, requestId: reqId });
        return true;
      }
    } catch (_) {}

    if (statusEl && LL.offlineUnavailable) {
      setTextIfChanged(statusEl, LL.offlineUnavailable);
    }
    return false;
  }

  if ($('btnOfflinePrepare')) {
    $('btnOfflinePrepare').addEventListener('click', () => {
      prepareOfflineAudioForLang(state.lang);
    });
  }

  // Boot cleanly in Icelandic (Indoor Mode by default, restoring saved preferences)
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    if (typeof navigator.serviceWorker.addEventListener === 'function') {
      navigator.serviceWorker.addEventListener('message', (ev) => {
        const msg = ev && ev.data;
        if (!msg || typeof msg !== 'object') return;
        // Ignore stale progress/result messages from an earlier language or superseded request
        if (msg.requestId !== undefined && msg.requestId !== null && msg.requestId !== activeOfflinePrepReqId) return;
        if (msg.lang && msg.lang !== state.lang) return;
        const LL = Llearn();
        const statusEl = $('offlinePrepStatus');
        if (!statusEl) return;
        if (msg.type === 'OFFLINE_PREP_PROGRESS' && LL.offlineDownloading) {
          setTextIfChanged(statusEl, LL.offlineDownloading(msg.completedCount || 0, msg.totalCount || 0));
        } else if (msg.type === 'OFFLINE_PREP_RESULT') {
          if (msg.quotaExceeded && LL.offlineQuotaFull) {
            setTextIfChanged(statusEl, LL.offlineQuotaFull);
          } else if (!msg.ok && LL.offlineInterrupted) {
            setTextIfChanged(statusEl, LL.offlineInterrupted);
          } else if (msg.ok && activeOfflinePrepMissingChapters > 0 && LL.offlinePartial) {
            setTextIfChanged(statusEl, LL.offlinePartial(activeOfflinePrepMissingChapters));
          } else if (msg.ok && LL.offlineReady) {
            const doneLang = msg.lang || state.lang;
            const langNames = { is: state.lang === 'is' ? 'íslenski' : (state.lang === 'da' ? 'islandsk' : 'Icelandic'), en: state.lang === 'is' ? 'enski' : (state.lang === 'da' ? 'engelsk' : 'English'), da: state.lang === 'is' ? 'danski' : (state.lang === 'da' ? 'dansk' : 'Danish') };
            setTextIfChanged(statusEl, LL.offlineReady(langNames[doneLang] || doneLang));
          }
        }
      });
    }
    navigator.serviceWorker.register('./sw.js').then(() => {
      prepareOfflineAudioForLang(state.lang);
    }).catch(() => {});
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
  if (state.osm.preset && getOfflinePresetMap(state.osm.preset) && state.osm.mode !== 'off') {
    applyOfflinePresetPaths(state.osm.preset, OSM_PRESETS[state.osm.preset], { quiet: true, fallbackToPresetOrigin: true });
  }
  loadExternalAudioBundle(state.lang);
  if (state.mode === 'indoor') attachIndoorOrientationListeners();
  spawnParkTargets(false);
  renderRoutes();
  applyLanguage();
  if (welcomeCard && !welcomeCard.classList.contains('hidden') && $('welcomeTitle')) {
    focusSafely($('welcomeTitle'));
  }
  try {
    const stStatus = storage && typeof storage.getStorageStatus === 'function' ? storage.getStorageStatus() : 'ok';
    if (stStatus === 'unavailable' || stStatus === 'session_memory') {
      const sb = $('storageStatusBanner');
      const warnTxt = t().msgStorageSessionOnly;
      if (sb && warnTxt) {
        setTextIfChanged(sb, warnTxt);
        sb.classList.remove('hidden');
      }
      if (warnTxt) speakSystem(warnTxt, false);
    }
  } catch (_) {}
  tryImportShareFromUrl();
  try {
    if (typeof location !== 'undefined' && /[?&]clean=/.test(location.search || '') && typeof history !== 'undefined' && typeof history.replaceState === 'function') {
      history.replaceState(null, '', location.pathname);
    }
  } catch (_) {}
})();

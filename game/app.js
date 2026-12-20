/**
 * @module game/app
 * Thin SoundSeekers 2.0 application composition root (ADR-001 flat two-tier layout).
 * Wires Layer-2 engine modules, Layer-1 domain/UI controllers, preferences load/save,
 * lifecycle recovery, and boot orchestration without duplicating domain logic.
 */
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
      } catch (_) { void _; /* expected optional API / best-effort teardown */ }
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
  const clockRuntime = { prng: null };
  function setSeededRng(seed) {
    let a = (Number(seed) >>> 0) || 1;
    clockRuntime.prng = () => {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t0 = Math.imul(a ^ (a >>> 15), 1 | a);
      t0 = (t0 + Math.imul(t0 ^ (t0 >>> 7), 61 | t0)) ^ t0;
      return ((t0 ^ (t0 >>> 14)) >>> 0) / 4294967296;
    };
  }
  function clearSeededRng() { clockRuntime.prng = null; }
  const rand = () => (clockRuntime.prng ? clockRuntime.prng() : Math.random());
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

  const _mod_UiA11y = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./ui-a11y.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.UiA11y);
  if (!_mod_UiA11y || typeof _mod_UiA11y.createUiA11yController !== 'function') {
    throw new Error('SoundSeekers requires game/ui-a11y.js to be loaded before game/app.js');
  }
  const { stripTrailingIcon, setTextIfChanged, setAttrIfChanged, setValIfChanged, setLabelWithIcon } = _mod_UiA11y;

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

  function getCreatureFact(creatureOrId, lang = (typeof state !== 'undefined' && state ? state.lang : 'is')) {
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
  const CoreEventTapMod = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./core-event-tap.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.CoreEventTap);
  const CoreStateSchemaMod = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./core-state-schema.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.CoreStateSchema);
  if (!CoreEventTapMod || typeof CoreEventTapMod.createEventTap !== 'function') {
    throw new Error('SoundSeekers requires game/core-event-tap.js to be loaded before game/app.js');
  }
  if (!CoreStateSchemaMod || typeof CoreStateSchemaMod.createInitialGameState !== 'function') {
    throw new Error('SoundSeekers requires game/core-state-schema.js to be loaded before game/app.js');
  }
  const eventTap = CoreEventTapMod.createEventTap();
  function emitLifecycleEvent(type, buildPayload) {
    if (eventTap.subscriberCount() > 0) {
      eventTap.emit(type, buildPayload(), nowEpoch());
    }
  }
  const state = CoreStateSchemaMod.createInitialGameState({
    nowPerfMs: nowPerf(),
    nowEpochMs: nowEpoch(),
    seal: Boolean(DEV_SIM_ENABLED)
  });

  const audioRuntime = { audioCtx: null, masterGain: null, compressor: null, sfxBus: null, reverbBus: null, voiceBus: null, reverbNode: null, homePanner: null, sfxLoadPromise: null, sfxLoadInFlight: false, sfxLoadGen: 0, meadowSessionId: 0, audioRecoveryInFlight: null };
  const sessionRuntime = { tickTimer: null, lastSafeSpotsSig: '', tutorialStartedFromPausedSession: false, inBeckonSyncTick: false };
  const startPromptRuntime = { startPromptSnapshot: null, startPromptIndoorView: 'configure', startPromptDraftRadiusM: 5.0 };
  const sensorRuntime = { lastSensorStatusAt: 0, lastTiltAlpha: NaN, lastTiltBeta: NaN, lastTiltGamma: NaN, lastTiltScreen: NaN, lastTiltHeading: 0, motionEventCount: 0, gpsSessionSeq: 0, gpsRecoveryAnnounceSeq: 0, indoorStartSuperseded: false };
  function startTickLoop() {
    if (!sessionRuntime.tickTimer) sessionRuntime.tickTimer = setInterval(tick, 65);
  }
  function stopTickLoop() {
    if (sessionRuntime.tickTimer) {
      clearInterval(sessionRuntime.tickTimer);
      sessionRuntime.tickTimer = null;
    }
  }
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
    getCtx: () => audioRuntime.audioCtx,
    getVoiceBus: () => audioRuntime.voiceBus,
    getLang: () => state.lang,
    getVolume: () => (volSlider ? parseFloat(volSlider.value) : 0.85),
    isSpeechAllowed: () => !chkSrMode.checked && chkSpeech.checked,
    ensureAudioRunning: () => ensureAudioRunning(),
    onSfxUpdated: () => {
      if (audioRuntime.audioCtx) {
        audioRuntime.sfxLoadPromise = null;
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
    getCtx: () => audioRuntime.audioCtx,
    getSfxBus: () => audioRuntime.sfxBus,
    getVoiceBus: () => audioRuntime.voiceBus,
    isStepSoundsEnabled: () => Boolean(chkStepSounds && chkStepSounds.checked),
    haptic
  });
  const learningSounds = HljodleitSounds.createSoundPack({
    audio: SpatialAudio,
    getCtx: () => audioRuntime.audioCtx,
    getSfxBus: () => audioRuntime.sfxBus,
    getVoiceBus: () => audioRuntime.voiceBus,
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
  const PENDING_REPORT_KEY = window.HljodleitStorage.KEYS.PENDING_REPORT;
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

  const _calEngine = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('../engine/calibration-controller.js')
    : (window.AudioGameEngine && window.AudioGameEngine.CalibrationController);
  const _indoorSessionEngineMod = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('../engine/indoor-session.js')
    : (window.AudioGameEngine && window.AudioGameEngine.IndoorSession);
  const _outdoorSessionEngineMod = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('../engine/outdoor-session.js')
    : (window.AudioGameEngine && window.AudioGameEngine.OutdoorSession);
  const _sensorProviderEngine = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('../engine/sensor-provider.js')
    : (window.AudioGameEngine && window.AudioGameEngine.SensorProvider);
  if (!_calEngine || !_indoorSessionEngineMod || !_outdoorSessionEngineMod || !_sensorProviderEngine) {
    throw new Error('SoundSeekers requires engine/sensor-provider.js, calibration-controller.js, indoor-session.js, and outdoor-session.js');
  }
  const _indoorSessionEngine = _indoorSessionEngineMod.createIndoorSessionController();
  const _outdoorSessionEngine = Object.assign(_outdoorSessionEngineMod.createOutdoorSessionController(), {
    GPS_THRESHOLDS: _outdoorSessionEngineMod.GPS_THRESHOLDS
  });

  function isIndoorRoomActive() {
    return state.mode === 'indoor' && _indoorSessionEngine.isIndoorRoomActive(state);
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

  const _mod_AudioRecovery = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./audio-recovery.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.AudioRecovery);
  if (!_mod_AudioRecovery || typeof _mod_AudioRecovery.createAudioRecoveryController !== 'function') {
    throw new Error('SoundSeekers requires game/audio-recovery.js to be loaded before game/app.js');
  }
  const _mod_AudioCreatures = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./audio-creatures.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.AudioCreatures);
  if (!_mod_AudioCreatures || typeof _mod_AudioCreatures.createAudioCreaturesController !== 'function') {
    throw new Error('SoundSeekers requires game/audio-creatures.js to be loaded before game/app.js');
  }
  const _mod_AudioDirector = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./audio-director.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.AudioDirector);
  if (!_mod_AudioDirector || typeof _mod_AudioDirector.createAudioDirectorController !== 'function') {
    throw new Error('SoundSeekers requires game/audio-director.js to be loaded before game/app.js');
  }

  const _audioRecovery = _mod_AudioRecovery.createAudioRecoveryController({
    state, t,
    audioRecoveryBanner, audioRecoveryTitle, audioRecoveryDesc,
    btnAudioRecoveryRetry, btnAudioRecoveryRestart, btnAudioRecoveryExit, chkSrMode,
    setTextIfChanged,
    getAudioCtx: () => audioRuntime.audioCtx,
    getAudioResumePromise: () => _audioDirector.getAudioResumePromise(),
    getCreatureSfxBuffer: (...a) => getCreatureSfxBuffer(...a),
    getDevSim: () => devSim,
    getSfxLoadInFlight: () => audioRuntime.sfxLoadInFlight,
    isBrowsingMenus: (...a) => isBrowsingMenus(...a),
    isFocusInside: (...a) => isFocusInside(...a),
    focusSafely: (...a) => focusSafely(...a),
    restorePlayFocus: (...a) => restorePlayFocus(...a),
    speakSystem: (...a) => speakSystem(...a),
    syncModalIsolation: (...a) => syncModalIsolation(...a)
  });

  const _audioDirector = _mod_AudioDirector.createAudioDirectorController({
    state, t, voice, EMBEDDED_AUDIO, SpatialAudio, HeadShadowPanner,
    volSlider, chkHeadShadow, chkSrMode, chkSpeech,
    activeSynthUtterances,
    assertPlaybackAudioSession: (...a) => assertPlaybackAudioSession(...a),
    createAudioGraph: (...a) => createAudioGraph(...a),
    getAudioCtx: () => audioRuntime.audioCtx,
    getSfxBus: () => audioRuntime.sfxBus,
    getReverbBus: () => audioRuntime.reverbBus,
    getVoiceBus: () => audioRuntime.voiceBus,
    setAudioGraph: (g) => {
      audioRuntime.audioCtx = g.ctx;
      audioRuntime.compressor = g.compressor;
      audioRuntime.masterGain = g.masterGain;
      audioRuntime.sfxBus = g.sfxBus;
      audioRuntime.reverbBus = g.reverbBus;
      audioRuntime.voiceBus = g.voiceBus;
      audioRuntime.reverbNode = g.reverbNode;
      audioRuntime.homePanner = new HeadShadowPanner(audioRuntime.audioCtx, audioRuntime.sfxBus, audioRuntime.reverbBus);
    },
    getMediaAnchor: () => mediaAnchor,
    getDevSim: () => devSim,
    addLog: (...a) => addLog(...a),
    announceSR: (...a) => announceSR(...a),
    buildSilentWavDataUri: (...a) => buildSilentWavDataUri(...a),
    clearSchedTimeout, schedTimeout, nowPerf,
    directionPhrase: (...a) => directionPhrase(...a),
    getLevelConfig: (...a) => getLevelConfig(...a),
    getNearestUnfound: (...a) => getNearestUnfound(...a),
    getPortalCarryCapacity: (...a) => getPortalCarryCapacity(...a),
    handleHeadsetAction: (...a) => handleHeadsetAction(...a),
    isBrowsingMenus: (...a) => isBrowsingMenus(...a),
    isGpsReady: (...a) => isGpsReady(...a),
    isOutdoorRecordingActive: (...a) => isOutdoorRecordingActive(...a),
    isPortalDeliveryPending: (...a) => isPortalDeliveryPending(...a),
    loadEmbeddedSfx: (...a) => loadEmbeddedSfx(...a),
    playTestSweepTone: (...a) => playTestSweepTone(...a),
    recordDiag: (...a) => recordDiag(...a),
    relativeAngleDeg,
    setGameRunning: (...a) => setGameRunning(...a),
    showAudioRecoveryBanner: (...a) => showAudioRecoveryBanner(...a),
    trackSynthUtterance: (...a) => trackSynthUtterance(...a)
  });

  const _audioCreatures = _mod_AudioCreatures.createAudioCreaturesController({
    state, t, voice, storage, EMBEDDED_AUDIO, SFX_DECODE_TIMEOUT_MS, HeadShadowPanner,
    sfxBuffers, sfxNormGains, btnFairytaleChorus, chkHeadShadow,
    base64ToArrayBuffer, computeBufferNormGain,
    getAudioCtx: () => audioRuntime.audioCtx,
    getSfxBus: () => audioRuntime.sfxBus,
    getReverbBus: () => audioRuntime.reverbBus,
    getAudioResumePromise: () => _audioDirector.getAudioResumePromise(),
    getSfxLoadPromise: () => audioRuntime.sfxLoadPromise,
    setSfxLoadPromise: (v) => { audioRuntime.sfxLoadPromise = v; },
    getSfxLoadInFlight: () => audioRuntime.sfxLoadInFlight,
    setSfxLoadInFlight: (v) => { audioRuntime.sfxLoadInFlight = Boolean(v); },
    getSfxLoadGen: () => audioRuntime.sfxLoadGen,
    nextSfxLoadGen: () => ++audioRuntime.sfxLoadGen,
    getMeadowSessionId: () => audioRuntime.meadowSessionId,
    nextMeadowSessionId: () => ++audioRuntime.meadowSessionId,
    getCreatureSfxBuffer: (...a) => getCreatureSfxBuffer(...a),
    getCreatureSfxNormGain: (...a) => getCreatureSfxNormGain(...a),
    getMeadowCreatures: (...a) => getMeadowCreatures(...a),
    loadCollection: (...a) => loadCollection(...a),
    hasEmbeddedLangAudio: (...a) => hasEmbeddedLangAudio(...a),
    loadExternalAudioBundle: (...a) => loadExternalAudioBundle(...a),
    isAudioContextUnavailable: (...a) => isAudioContextUnavailable(...a),
    isBrowsingMenus: (...a) => isBrowsingMenus(...a),
    showAudioRecoveryBanner: (...a) => showAudioRecoveryBanner(...a),
    hideAudioRecoveryBanner: (...a) => hideAudioRecoveryBanner(...a),
    flushPendingTutorialActionIfReady: (...a) => flushPendingTutorialActionIfReady(...a),
    playFallbackCreatureNote: (...a) => playFallbackCreatureNote(...a),
    playAmbientBreezePulse: (...a) => playAmbientBreezePulse(...a),
    playFairytalePortalBeacon: (...a) => playFairytalePortalBeacon(...a),
    playStoryKnockMotif: (...a) => playStoryKnockMotif(...a),
    updateContinuousSpeechDucking: (...a) => updateContinuousSpeechDucking(...a),
    initAudio: (...a) => initAudio(...a),
    ensureAudioRunning: (...a) => ensureAudioRunning(...a),
    stopAllVoice: (...a) => stopAllVoice(...a),
    stopStorySfx: (...a) => stopStorySfx(...a),
    announceSR: (...a) => announceSR(...a),
    setLabelWithIcon, setAttrIfChanged, clearSchedTimeout, schedTimeout, nowPerf, rand
  });

  function decodeSfxWithTimeout(ctx, rawBuf, timeoutMs = SFX_DECODE_TIMEOUT_MS) { return _mod_AudioCreatures.decodeSfxWithTimeout(ctx, rawBuf, timeoutMs); }
  async function loadEmbeddedSfx() { return _audioCreatures.loadEmbeddedSfx(); }
  function playSilentUnlockBuffer() { return _audioDirector.playSilentUnlockBuffer(); }
  function initAudio(opts) { return _audioDirector.initAudio(opts); }
  function safeResumeAudioContext(fromGesture = false) { return _audioDirector.safeResumeAudioContext(fromGesture); }
  async function ensureAudioRunning(fromGesture = false) { return _audioDirector.ensureAudioRunning(fromGesture); }
  function isVoiceSpeaking() { return _audioDirector.isVoiceSpeaking(); }
  function updateContinuousSpeechDucking() { return _audioDirector.updateContinuousSpeechDucking(); }
  function stopAllTargetSfxSources() { return _audioCreatures.stopAllTargetSfxSources(); }
  function silenceDirectionalAudioForGpsLoss() { return _audioCreatures.silenceDirectionalAudioForGpsLoss(); }
  function isAudioContextUnavailable() { return _audioRecovery.isAudioContextUnavailable(); }
  function isAudioRecoveryBlocking() { return _audioRecovery.isAudioRecoveryBlocking(); }
  function checkAudioReadinessForGameplayAction(target) { return _audioRecovery.checkAudioReadinessForGameplayAction(target); }
  function playCreatureSfx(tg, duckGain = 1.0) { return _audioCreatures.playCreatureSfx(tg, duckGain); }
  function clearTestAudioTimers() { return _audioDirector.clearTestAudioTimers(); }
  function stopActiveVoiceNodesOnly(opts) { return _audioDirector.stopActiveVoiceNodesOnly(opts); }
  function stopAllVoice() { return _audioDirector.stopAllVoice(); }
  function hasNativeSpeechVoice(locale) { return _audioDirector.hasNativeSpeechVoice(locale); }
  function playSysClipQueue(sysKeys, onEnded = null, queueOpts = null) { return _audioDirector.playSysClipQueue(sysKeys, onEnded, queueOpts); }
  function playPiperClip(creatureId, lineKey, fallbackText, onEnded = null, interrupt = true) { return _audioDirector.playPiperClip(creatureId, lineKey, fallbackText, onEnded, interrupt); }
  async function testAudio3D() { return _audioDirector.testAudio3D(); }

  // VoiceOver-safe focus helpers: never yank focus unexpectedly, ONLY relocate focus when a focused card/panel hides

  const _uiA11y = _mod_UiA11y.createUiA11yController({
    $, state, t,
    audioRecoveryBanner, betaBannerWrap, btnAnnounce, btnCviAction, btnCviHint,
    btnCviPause, btnDeliverPortal, btnMode, btnMovementPause, btnMovementStep,
    btnQuickSettings, btnRiddlePause, btnStart, btnTutorial, chkSrMode,
    cviFocusCard, indoorBoundaryBanner, indoorRoomCard, introNextActionCard,
    mainPlayCard, movementCard, movementTitle, portalBanner, positionRecoveryBanner,
    quickIndoorPane, quickOutdoorPane, quickSettingsDrawer, radarCard, riddleCard,
    riddleTitle, srLive, startPromptCard, tutorialCard, tutorialTitle, victoryCard,
    welcomeCard,
    flushPendingTutorialActionIfReady: (...a) => flushPendingTutorialActionIfReady(...a),
    isPortalDeliveryPending: (...a) => isPortalDeliveryPending(...a),
    pauseStoryPlayer: (...a) => pauseStoryPlayer(...a),
    renderUI: (...a) => renderUI(...a),
    updateGpsStatusUI: (...a) => updateGpsStatusUI(...a),
    updateIndoorSensorStatus: (...a) => updateIndoorSensorStatus(...a),
    getDevSim: () => devSim,
    getPracticeState: () => (typeof practiceState !== 'undefined' ? practiceState : null),
    getStoryState: () => (typeof storyState !== 'undefined' ? storyState : null)
  });
  const { isFocusInside, focusSafely, isElementFocusableVisible, restorePlayFocus, isBrowsingMenus, syncQuickDrawerMode, syncModalIsolation, setQuickDrawerOpen, getQuickDrawerReturnFocusEl, setQuickDrawerReturnFocusEl } = _uiA11y;

  const _mod_FlowOnboarding = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./flow-onboarding.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.FlowOnboarding);
  if (!_mod_FlowOnboarding || typeof _mod_FlowOnboarding.createFlowOnboardingController !== 'function') {
    throw new Error('SoundSeekers requires game/flow-onboarding.js to be loaded before game/app.js');
  }
  const _flowOnboarding = _mod_FlowOnboarding.createFlowOnboardingController({
    $, state, t,
    welcomeCard, welcomeAgeHint, btnWelcomeAgeUnder6, btnWelcomeAge6to12, btnWelcomeAgeAdult,
    btnWelcomeDone, btnWelcomeTutorial, btnWelcomeLearn, btnWelcomeTestAudio,
    btnWelcomeLangIs, btnWelcomeLangEn, btnWelcomeLangDa, btnWelcomeSr, chkSrMode,
    startPromptCard, startPromptTitle, startPromptDesc, startPromptIndoorPane, startPromptOutdoorPane,
    startPromptIndoorReturningView, startPromptIndoorSameWrap, startPromptIndoorConfigView,
    startPromptIndoorBackWrap, startPromptIndoorRadius, startPromptIndoorRadiusVal,
    startPromptOutdoorSummary, startPromptOutdoorRadius, startPromptOutdoorRadiusVal, startPromptSameWrap,
    btnStartPromptCancel, btnStartPromptIndoorSame, btnStartPromptIndoorChange, btnStartPromptIndoorBack,
    btnStartPromptIndoorGo, btnStartPromptMapRoom, btnStartPromptSame, btnStartPromptOsmArea,
    btnStartPromptRadius, btnStartPromptArea, btnStartPromptLinear, btnStartPromptCustomize,
    btnStart, radiusSlider, radiusVal, outdoorAreaModeSelect,
    setTextIfChanged, setAttrIfChanged,
    announceStartPromptHeading: (...a) => announceStartPromptHeading(...a),
    captureStartPromptSnapshot: (...a) => captureStartPromptSnapshot(...a),
    ensureAudioRunning: (...a) => ensureAudioRunning(...a),
    focusSafely: (...a) => focusSafely(...a),
    getOfflinePresetMap: (...a) => getOfflinePresetMap(...a),
    getOutdoorSpawnRange: (...a) => getOutdoorSpawnRange(...a),
    getStartPromptDraftRadiusM: () => startPromptRuntime.startPromptDraftRadiusM,
    setStartPromptDraftRadiusM: (v) => { startPromptRuntime.startPromptDraftRadiusM = v; },
    getStartPromptIndoorView: () => startPromptRuntime.startPromptIndoorView,
    setStartPromptIndoorView: (v) => { startPromptRuntime.startPromptIndoorView = v; },
    getStartPromptSnapshot: () => startPromptRuntime.startPromptSnapshot,
    setStartPromptSnapshot: (v) => { startPromptRuntime.startPromptSnapshot = v; },
    hasSnapshotPreviousIndoorArea: (...a) => hasSnapshotPreviousIndoorArea(...a),
    isHomePortalActive: (...a) => isHomePortalActive(...a),
    renderUI: (...a) => renderUI(...a),
    restoreIndoorFromSnapshot: (...a) => restoreIndoorFromSnapshot(...a),
    restorePlayFocus: (...a) => restorePlayFocus(...a),
    savePrefs: (...a) => savePrefs(...a),
    setGameRunning: (...a) => setGameRunning(...a),
    setQuickDrawerOpen: (...a) => setQuickDrawerOpen(...a),
    speakSystem: (...a) => speakSystem(...a),
    switchTab: (...a) => switchTab(...a),
    syncIndoorPresetAria: (...a) => syncIndoorPresetAria(...a),
    syncModalIsolation: (...a) => syncModalIsolation(...a),
    syncSliderAria: (...a) => syncSliderAria(...a)
  });
  function syncWelcomeCard() { return _flowOnboarding.syncWelcomeCard(); }
  function dismissWelcomeCard(restoreFocus = false) { return _flowOnboarding.dismissWelcomeCard(restoreFocus); }
  function reopenWelcomeCard() { return _flowOnboarding.reopenWelcomeCard(); }
  function getOutdoorLastTimeSummary(L) { return _flowOnboarding.getOutdoorLastTimeSummary(L); }
  function hasSnapshotIndoorRoom(src) { return _flowOnboarding.hasSnapshotIndoorRoom(src); }
  function getIndoorLastTimeSummary(L, source) { return _flowOnboarding.getIndoorLastTimeSummary(L, source); }



  const _mod_SessionIndoor = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./session-indoor.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.SessionIndoor);
  if (!_mod_SessionIndoor || typeof _mod_SessionIndoor.createSessionIndoorController !== 'function') {
    throw new Error('SoundSeekers requires game/session-indoor.js to be loaded before game/app.js');
  }
  const _sessionIndoor = _mod_SessionIndoor.createSessionIndoorController({
    $, state, storage, t,
    btnClearIndoorRoom, btnClearRoomWrap, btnQuickMapRoom, btnRoomCancel,
    btnRoomCorner2, btnRoomFinish, btnStartPromptMapRoom, btnStrideCalCancel,
    btnStrideCalFinish, btnStrideCalStart, indoorRoomCard, indoorRoomList,
    indoorRoomNameInput, indoorRoomStatus, indoorRoomTitle, roomCorner2Wrap,
    roomFinishWrap, startPromptCard, startPromptTitle, strideCalActiveWrap,
    strideCalStartWrap, strideCalStatus, strideProfileSelect, strideSlider,
    strideVal,
    attachIndoorOrientationListeners: (...a) => attachIndoorOrientationListeners(...a),
    captureCurrentIndoorReference: (...a) => captureCurrentIndoorReference(...a),
    clearActiveGpsWatch: (...a) => clearActiveGpsWatch(...a),
    clearLastIndoorRoomsSig: (...a) => clearLastIndoorRoomsSig(...a),
    closeRiddle: (...a) => closeRiddle(...a),
    closeStartPrompt: (...a) => closeStartPrompt(...a),
    dismissWelcomeCard: (...a) => dismissWelcomeCard(...a),
    endTutorial: (...a) => endTutorial(...a),
    ensureAudioRunning: (...a) => ensureAudioRunning(...a),
    focusSafely: (...a) => focusSafely(...a),
    getIndoorDriftLeash: () => (typeof indoorDriftLeash !== 'undefined' ? indoorDriftLeash : null),
    getIndoorPdr: () => (typeof indoorPdr !== 'undefined' ? indoorPdr : null),
    getIndoorTracker: () => (typeof indoorTracker !== 'undefined' ? indoorTracker : null),
    hasActiveIndoorRoom: (...a) => hasActiveIndoorRoom(...a),
    initAudio: (...a) => initAudio(...a),
    isFocusInside: (...a) => isFocusInside(...a),
    isHomePortalActive: (...a) => isHomePortalActive(...a),
    isIndoorRoomRecording: (...a) => isIndoorRoomRecording(...a),
    loadSavedIndoorRooms: (...a) => loadSavedIndoorRooms(...a),
    nowEpoch, nowPerf,
    openStartPrompt: (...a) => openStartPrompt(...a),
    playRoomCornerChime: (...a) => playRoomCornerChime(...a),
    playRoomFinishChord: (...a) => playRoomFinishChord(...a),
    recordDiag: (...a) => recordDiag(...a),
    renderIndoorRoomList: (...a) => renderIndoorRoomList(...a),
    renderUI: (...a) => renderUI(...a),
    requestMotionPermissions: (...a) => requestMotionPermissions(...a),
    requestWakeLock: (...a) => requestWakeLock(...a),
    restorePlayFocus: (...a) => restorePlayFocus(...a),
    savePrefs: (...a) => savePrefs(...a),
    setAttrIfChanged, setGameRunning: (...a) => setGameRunning(...a),
    setQuickDrawerOpen: (...a) => setQuickDrawerOpen(...a),
    setTextIfChanged, setValIfChanged,
    spawnParkTargets: (...a) => spawnParkTargets(...a),
    speakSystem: (...a) => speakSystem(...a),
    startMediaAnchor: (...a) => startMediaAnchor(...a),
    switchTab: (...a) => switchTab(...a),
    syncModalIsolation: (...a) => syncModalIsolation(...a),
    syncPositionRecoveryUI: (...a) => syncPositionRecoveryUI(...a),
    syncSliderAria: (...a) => syncSliderAria(...a),
    syncStartPromptCard: (...a) => syncStartPromptCard(...a),
    validateIndoorCalibration: (...a) => validateIndoorCalibration(...a)
  });
  function loadSavedIndoorRoomById(id) { return _sessionIndoor.loadSavedIndoorRoomById(id); }
  function deleteSavedIndoorRoomById(id) { return _sessionIndoor.deleteSavedIndoorRoomById(id); }
  function syncStrideCalUI() { return _sessionIndoor.syncStrideCalUI(); }
  async function startStrideCalibration() { return _sessionIndoor.startStrideCalibration(); }
  function finishStrideCalibration() { return _sessionIndoor.finishStrideCalibration(); }
  function cancelStrideCalibration(announce = true) { return _sessionIndoor.cancelStrideCalibration(announce); }
  function syncIndoorRoomUI(opts = {}) { return _sessionIndoor.syncIndoorRoomUI(opts); }
  async function startIndoorRoomMapping() { return _sessionIndoor.startIndoorRoomMapping(); }
  function markIndoorRoomCorner2() { return _sessionIndoor.markIndoorRoomCorner2(); }
  function finishIndoorRoomMapping() { return _sessionIndoor.finishIndoorRoomMapping(); }
  function cancelIndoorRoomMapping(restoreFocus = true, announce = true) { return _sessionIndoor.cancelIndoorRoomMapping(restoreFocus, announce); }
  function clearIndoorRoomMode(announce = true) { return _sessionIndoor.clearIndoorRoomMode(announce); }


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
    startPromptRuntime.startPromptDraftRadiusM = clamped;
    state.indoorRadiusM = clamped;
    syncIndoorRadiusControls(clamped);
  }

  function restoreIndoorFromSnapshot() {
    if (!startPromptRuntime.startPromptSnapshot) return;
    state.indoorRadiusM = startPromptRuntime.startPromptSnapshot.indoorRadiusM;
    state.indoorPlayMode = startPromptRuntime.startPromptSnapshot.indoorPlayMode;
    state.indoorRoom.name = startPromptRuntime.startPromptSnapshot.indoorRoom.name;
    state.indoorRoom.widthM = startPromptRuntime.startPromptSnapshot.indoorRoom.widthM;
    state.indoorRoom.lengthM = startPromptRuntime.startPromptSnapshot.indoorRoom.lengthM;
    state.indoorRoom.halfW = startPromptRuntime.startPromptSnapshot.indoorRoom.halfW;
    state.indoorRoom.halfL = startPromptRuntime.startPromptSnapshot.indoorRoom.halfL;
    startPromptRuntime.startPromptDraftRadiusM = startPromptRuntime.startPromptSnapshot.indoorRadiusM;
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

  function syncStartPromptCard() { return _flowOnboarding.syncStartPromptCard(); }
  function openStartPrompt(opts = {}) { return _flowOnboarding.openStartPrompt(opts); }
  function closeStartPrompt(restoreFocus = false, opts = {}) { return _flowOnboarding.closeStartPrompt(restoreFocus, opts); }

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

  const _mod_UiSettings = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./ui-settings.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.UiSettings);
  if (!_mod_UiSettings || typeof _mod_UiSettings.createUiSettingsController !== 'function') {
    throw new Error('SoundSeekers requires game/ui-settings.js to be loaded before game/app.js');
  }
  const _uiSettings = _mod_UiSettings.createUiSettingsController({
    $, state, storage, t, HELP_CONTENT,
    ageProfileSelect, chkAmbientBreeze, chkAutoAnnounce, chkCalmMode,
    chkComputerControls, chkCviFocus, chkFocusDuck, chkFocusSparkle,
    chkHeadShadow, chkHighContrast, chkHomeAnchor, chkModeIndoor, chkModeOutdoor,
    chkRiddlesEnabled, chkShakeGreet, chkShowCreatures, chkShowHud, chkShowRadar,
    chkShowStats, chkSpeech, chkSrMode, chkStepSounds, creatureList,
    diffSelect, dirStyleSelect, displayModeSelect, distStyleSelect, levelHud,
    panelCollection, panelPlay, panelSettings, phoneSimPad, pillModeIndoor,
    pillModeOutdoor, radarCard, simControls, soundHistory, statsGrid,
    stepSensSelect, strideProfileSelect, strideSlider, strideVal,
    tabCollection, tabPlay, tabSettings, visualSubTogglesWrap, volSlider,
    cancelStrideCalibration: (...a) => cancelStrideCalibration(...a),
    clearSchedTimeout,
    closeMovementChallenge: (...a) => closeMovementChallenge(...a),
    closeRiddle: (...a) => closeRiddle(...a),
    drawRadar: (...a) => drawRadar(...a),
    flushPendingLogs: (...a) => flushPendingLogs(...a),
    flushPendingTutorialActionIfReady: (...a) => flushPendingTutorialActionIfReady(...a),
    focusSafely: (...a) => focusSafely(...a),
    getActiveLevelRules: (...a) => getActiveLevelRules(...a),
    getLevelForScore: (...a) => getLevelForScore(...a),
    hasActiveIndoorRoom: (...a) => hasActiveIndoorRoom(...a),
    isFocusInside: (...a) => isFocusInside(...a),
    isHomePortalActive: (...a) => isHomePortalActive(...a),
    isPortalDeliveryPending: (...a) => isPortalDeliveryPending(...a),
    renderCollection: (...a) => renderCollection(...a),
    renderLevelRules: (...a) => renderLevelRules(...a),
    renderRoutes: (...a) => renderRoutes(...a),
    renderSafeSpots: (...a) => renderSafeSpots(...a),
    renderUI: (...a) => renderUI(...a),
    restorePlayFocus: (...a) => restorePlayFocus(...a),
    schedTimeout,
    scheduleRespawn: (...a) => scheduleRespawn(...a),
    setAttrIfChanged,
    setQuickDrawerOpen: (...a) => setQuickDrawerOpen(...a),
    setTextIfChanged,
    spawnParkTargets: (...a) => spawnParkTargets(...a),
    speakSystem: (...a) => speakSystem(...a),
    stopAllTargetSfxSources: (...a) => stopAllTargetSfxSources(...a),
    stopAllVoice: (...a) => stopAllVoice(...a),
    stopFairytaleChorus: (...a) => stopFairytaleChorus(...a),
    syncOutdoorModeUI: (...a) => syncOutdoorModeUI(...a),
    syncQuickDrawerMode: (...a) => syncQuickDrawerMode(...a),
    syncSliderAria: (...a) => syncSliderAria(...a),
    syncWelcomeCard: (...a) => syncWelcomeCard(...a),
    updateAgeProfileSummary: (...a) => updateAgeProfileSummary(...a),
    updateGpsStatusUI: (...a) => updateGpsStatusUI(...a),
    updateIndoorSensorStatus: (...a) => updateIndoorSensorStatus(...a),
    updateOsmStatusUI: (...a) => updateOsmStatusUI(...a),
    updateSummaryBox: (...a) => updateSummaryBox(...a)
  });
  const { OSM_CACHE_KEY, PREFS_SCHEMA_VERSION, applyAgeProfile, syncModeCheckboxes, cancelRadarPeek, triggerRadarPeek, applyDisplayVisibility, switchTab, loadUsedMovementIds, saveUsedMovementIds, loadUsedRiddleKeys, saveUsedRiddleKeys, loadScoreRecord, saveScoreRecord, savePrefs, applyThemeFlags } = _uiSettings;

  function applyLoadedEnum(val, allowed, setter, el, fallback) {
    if (val && allowed.includes(val)) {
      setter(val);
      if (el) el.value = String(val);
    } else if (fallback !== undefined) {
      setter(fallback);
      if (el) el.value = String(fallback);
    }
  }
  function applyLoadedNumRange(val, min, max, roundFn, setter, el, fmtVal) {
    if (typeof val !== 'number' || !Number.isFinite(val)) return;
    const clamped = Math.min(max, Math.max(min, roundFn ? roundFn(val) : val));
    setter(clamped);
    if (el) el.value = fmtVal ? fmtVal.input(clamped) : String(clamped);
    if (fmtVal && fmtVal.labelEl) fmtVal.labelEl.textContent = fmtVal.label(clamped);
  }
  function applyLoadedBool(val, setter, el, fallback) {
    if (typeof val === 'boolean') {
      setter(val);
      if (el) el.checked = val;
    } else if (fallback !== undefined) {
      setter(fallback);
      if (el) el.checked = fallback;
    }
  }
  function applyLoadedCheckbox(val, el) {
    if (typeof val === 'boolean' && el) el.checked = val;
  }
  function applyLoadedRoomPrefs(savedRoom, indoorPlayMode) {
    if (savedRoom && typeof savedRoom === 'object') {
      const w = Number(savedRoom.widthM);
      const l = Number(savedRoom.lengthM);
      if (Number.isFinite(w) && Number.isFinite(l) && w >= 1.5 && l >= 1.5 && w <= 25 && l <= 25) {
        state.indoorRoom.name = typeof savedRoom.name === 'string' ? savedRoom.name.slice(0, 28) : '';
        state.indoorRoom.widthM = w;
        state.indoorRoom.lengthM = l;
        state.indoorRoom.halfW = w / 2;
        state.indoorRoom.halfL = l / 2;
      }
    }
    state.indoorPlayMode = (indoorPlayMode === 'room' && hasActiveIndoorRoom()) ? 'room' : 'radius';
  }
  function applyLoadedVolume(vol) {
    if (typeof vol !== 'number' || !Number.isFinite(vol)) return;
    const clampedVol = Math.min(1, Math.max(0, vol));
    volSlider.value = String(clampedVol);
    volVal.textContent = `${Math.round(clampedVol * 100)}%`;
    if (audioRuntime.masterGain) audioRuntime.masterGain.gain.value = clampedVol;
  }
  function applyExplicitPersonalStride(personalStrideM, personalSwingRef, personalStrideSource, strideActiveSource) {
    if (typeof personalStrideM === 'number' && Number.isFinite(personalStrideM)) {
      state.personalStrideM = Math.min(0.85, Math.max(0.32, Math.round(personalStrideM * 100) / 100));
      state.personalSwingRef = (typeof personalSwingRef === 'number' && Number.isFinite(personalSwingRef))
        ? Math.min(10.0, Math.max(1.2, Math.round(personalSwingRef * 100) / 100))
        : null;
      state.personalStrideSource = (personalStrideSource === 'calibrated' || personalStrideSource === 'manual') ? personalStrideSource : 'manual';
    } else {
      state.personalStrideM = null;
      state.personalSwingRef = null;
      state.personalStrideSource = null;
    }
    if (['age_default', 'preset', 'manual', 'calibrated'].includes(strideActiveSource)) {
      state.strideActiveSource = strideActiveSource;
    } else if (state.strideProfile === 'custom' && Number.isFinite(state.personalStrideM) && Math.abs(state.strideM - state.personalStrideM) < 0.005) {
      state.strideActiveSource = state.personalStrideSource || 'manual';
    } else {
      state.strideActiveSource = STRIDE_PRESETS[state.strideProfile] ? 'preset' : 'age_default';
    }
  }
  function applyLegacyStrideSource(strideProfile, strideM, ageProfile) {
    const isLegacyUnder6Default = ageProfile === 'under6' && Math.abs(strideM - 0.38) < 0.005;
    if (strideProfile === 'custom' && typeof strideM === 'number' && Number.isFinite(strideM) && !isLegacyUnder6Default) {
      state.personalStrideM = Math.min(0.85, Math.max(0.32, Math.round(strideM * 100) / 100));
      state.personalStrideSource = 'manual';
      state.strideActiveSource = 'manual';
      return;
    }
    state.strideActiveSource = (strideProfile && STRIDE_PRESETS[strideProfile]) ? 'preset' : 'age_default';
  }
  function applyLoadedStridePrefs(hasExplicitPersonal, personalStrideM, personalSwingRef, personalStrideSource, strideActiveSource, strideProfile, strideM, ageProfile) {
    if (hasExplicitPersonal) applyExplicitPersonalStride(personalStrideM, personalSwingRef, personalStrideSource, strideActiveSource);
    else applyLegacyStrideSource(strideProfile, strideM, ageProfile);
  }
  function applyLoadedLangPref(lang) {
    if (typeof lang === 'string' && Object.prototype.hasOwnProperty.call(I18N, lang)) {
      state.lang = lang;
      langSelect.value = lang;
    }
  }
  function applyLoadedOverridesAndCalm(riddlesOverrideRaw, movementChallengesEnabled, homePortalOverrideRaw, calmMode, ageProfile) {
    const riddlesOverride = (riddlesOverrideRaw === 'on' || riddlesOverrideRaw === 'off') ? riddlesOverrideRaw : null;
    state.riddlesUserOverride = riddlesOverride;
    chkRiddlesEnabled.checked = (riddlesOverride === 'on');
    if (riddlesOverride) state.riddlesExplicitUserSet = true;
    applyLoadedBool(movementChallengesEnabled, (v) => { state.movementChallengesEnabled = v; }, chkMovementChallenges, true);
    state.homePortalOverride = (homePortalOverrideRaw === 'on' || homePortalOverrideRaw === 'off') ? homePortalOverrideRaw : null;
    if (typeof syncHomePortalCheckbox === 'function') syncHomePortalCheckbox();
    applyLoadedCheckbox(calmMode, chkCalmMode);
    if (ageProfile === 'under6' && chkCalmMode) chkCalmMode.checked = true;
  }
  function applyLoadedOutdoorSpawnRange(minVal, maxVal) {
    applyLoadedNumRange(minVal, 5, 120, Math.round, (v) => { state.outdoorSpawnMinM = v; }, spawnMinInput);
    applyLoadedNumRange(maxVal, 0, 200, Math.round, (v) => { state.outdoorSpawnMaxM = v; });
    if (state.outdoorSpawnMaxM > 0 && state.outdoorSpawnMaxM < state.outdoorSpawnMinM) state.outdoorSpawnMaxM = state.outdoorSpawnMinM;
    if (spawnMaxInput) spawnMaxInput.value = String(state.outdoorSpawnMaxM);
  }
  function applyLoadedStringId(val, setter) {
    if (typeof val === 'string' && val) setter(val);
  }
  function applyLoadedIntroCompleted(val) {
    const fallback = (state.hasPlayedIndoorBefore || (loadCollection().total || 0) > 0) ? true : undefined;
    applyLoadedBool(val, (v) => { state.introHuntCompleted = v; }, null, fallback);
  }
  function finalizeLoadedPrefs(needsMigration) {
    applyThemeFlags();
    if (typeof applyDisplayVisibility === 'function') applyDisplayVisibility();
    if (typeof renderSafeSpots === 'function') renderSafeSpots();
    if (needsMigration) savePrefs();
  }
  function applyLoadedMigratedEnum(version, minVer, val, allowed, setter, el, fallback) {
    const eligible = Number.isFinite(version) && version >= minVer;
    applyLoadedEnum(eligible ? val : null, allowed, setter, el, fallback);
  }
  function applyLoadedPrefsNumericEnum(rawVal, allowed, setter, el) {
    const num = Number(rawVal);
    if (allowed.includes(num)) applyLoadedEnum(num, allowed, setter, el);
  }
  function applyLoadedPrefsStrictNumberEnum(rawVal, allowed, setter, el) {
    if (typeof rawVal === 'number') applyLoadedEnum(rawVal, allowed, setter, el);
  }
  function applyLoadedStringifiedEnum(rawVal, allowed, setter, el) {
    if (rawVal) applyLoadedEnum(String(rawVal), allowed, setter, el);
  }
  function applyLoadedSafeSpots(rawSpots) {
    if (!Array.isArray(rawSpots)) return;
    state.safeSpots = rawSpots
      .filter((s) => s && typeof s.x === 'number' && Number.isFinite(s.x) && typeof s.y === 'number' && Number.isFinite(s.y) && typeof s.radius === 'number' && Number.isFinite(s.radius))
      .map((s, idx) => ({
        id: s.id || `sp-${idx}`,
        name: String(s.name || t().safeSpotDefaultName(idx + 1)),
        x: s.x,
        y: s.y,
        radius: Math.min(25, Math.max(0.5, s.radius))
      }));
  }
  function applyLoadedOsmPrefs(osmMode, autoFlippedPathsOnly, avoidStairs, osmPreset) {
    applyLoadedEnum(osmMode, ['parks_paths', 'paths_only', 'off'], (v) => { state.osm.mode = v; }, osmModeSelect);
    applyLoadedBool(autoFlippedPathsOnly, (v) => { state.osm.autoFlippedPathsOnly = v; });
    applyLoadedBool(avoidStairs, (v) => { state.osm.avoidStairs = v; }, chkAvoidStairs);
    if (typeof osmPreset === 'string' && osmPresetSelect && ['', 'klambratun', 'laugardalur', 'tjornin', 'vedurstofuhaed', 'raudavatn', 'oskjuhlid'].includes(osmPreset)) {
      state.osm.preset = osmPreset;
      osmPresetSelect.value = osmPreset;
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
      applyLoadedLangPref(p.lang);
      applyLoadedEnum(p.difficulty, ['easy', 'medium', 'hard'], (v) => { state.difficulty = v; }, diffSelect);
      applyLoadedNumRange(p.playRadiusM, 12, 250, Math.round, (v) => { state.playRadiusM = v; }, radiusSlider);
      applyLoadedEnum(p.outdoorAreaMode, ['radius', 'area', 'custom', 'linear'], (v) => { state.outdoorAreaMode = v; }, outdoorAreaModeSelect);
      applyLoadedBool(p.hasPlayedOutdoorBefore, (v) => { state.hasPlayedOutdoorBefore = v; });
      applyLoadedBool(p.hasPlayedIndoorBefore, (v) => { state.hasPlayedIndoorBefore = v; });
      applyLoadedIntroCompleted(p.introHuntCompleted);
      applyLoadedRoomPrefs(p.savedIndoorRoom, p.indoorPlayMode);
      state.starTokens = loadScoreRecord().starTokens || 0;
      applyLoadedStringId(p.activeCustomZoneId, (v) => { state.customZone.activeZoneId = v; });
      applyLoadedStringId(p.activeLinearRouteId, (v) => { state.linearRoute.activeRouteId = v; });
      applyLoadedPrefsNumericEnum(p.linearTurnAngleDeg, [25, 45, 90], (v) => { state.linearRoute.turnAngleDeg = v; }, linearTurnAngleSelect);
      applyLoadedOutdoorSpawnRange(p.outdoorSpawnMinM, p.outdoorSpawnMaxM);
      applyLoadedPrefsNumericEnum(p.walkGoalCount, [0, 3, 5, 8], (v) => { state.walkGoalCount = v; }, walkGoalSelect);
      applyLoadedStringifiedEnum(p.activeCountPref, ['auto', '1', '2', '3', '4', '5'], (v) => { state.activeCountPref = v; }, activeCountSelect);
      applyLoadedEnum(p.dirStyle, ['clock', 'simple'], (v) => { state.dirStyle = v; }, dirStyleSelect);
      applyLoadedEnum(p.distStyle, ['meters', 'words'], (v) => { state.distStyle = v; }, distStyleSelect);
      applyLoadedEnum(p.headingMode, ['compass', 'auto', 'course'], (v) => { state.headingMode = v; }, headingModeSelect);
      applyLoadedEnum(p.headsetMode, ['handsfree', 'pausesafe', 'off'], (v) => { state.headsetMode = v; }, headsetModeSelect, 'handsfree');
      applyLoadedOverridesAndCalm(p.riddlesUserOverride, p.movementChallengesEnabled, p.homePortalOverride, p.calmMode, p.ageProfile);
      applyLoadedCheckbox(p.focusDuck, chkFocusDuck);
      applyLoadedCheckbox(p.highContrast, chkHighContrast);
      applyLoadedBool(p.cviFocus, (v) => { state.cviFocus = v; }, chkCviFocus);
      applyLoadedEnum(p.toneStyle, ['fairytale', 'explorer'], (v) => { state.toneStyle = v; }, toneStyleSelect);
      applyLoadedVolume(p.volume);
      applyLoadedCheckbox(p.srMode, chkSrMode);
      applyLoadedEnum(p.displayMode, ['simple', 'visual'], (v) => { state.displayMode = v; });
      applyLoadedBool(p.showRadar, (v) => { state.showRadar = v; });
      applyLoadedBool(p.showHud, (v) => { state.showHud = v; });
      applyLoadedBool(p.showStats, (v) => { state.showStats = v; });
      applyLoadedBool(p.showCreatures, (v) => { state.showCreatures = v; });
      applyLoadedPrefsStrictNumberEnum(p.simTurnStepDeg, [15, 30, 45], (v) => { state.simTurnStepDeg = v; }, simTurnStepSelect);
      applyLoadedNumRange(p.indoorRadiusM, 2, 20, null, (v) => { state.indoorRadiusM = v; }, indoorRadiusSlider, { input: String, labelEl: indoorRadiusVal, label: (v) => `${v.toFixed(1)} m` });
      applyLoadedNumRange(p.indoorCatchRadiusM, 0.8, 1.5, null, (v) => { state.indoorCatchRadiusM = v; }, indoorCatchSlider, { input: String, labelEl: indoorCatchVal, label: (v) => `${v.toFixed(1)} m` });
      applyLoadedNumRange(p.jumpLureM, 0.2, 1.5, (v) => Math.round(v * 20) / 20, (v) => { state.jumpLureM = v; }, jumpLureSlider, { input: (v) => v.toFixed(2), labelEl: jumpLureVal, label: formatLureDist });
      applyLoadedMigratedEnum(p.prefsVersion, 2, p.indoorStepSens, ['very_light', 'light', 'medium', 'firm'], (v) => { state.indoorStepSens = v; }, stepSensSelect, 'medium');
      applyLoadedEnum(p.ageProfile, ['under6', 'age6to12', 'adult'], (v) => { state.ageProfile = v; }, ageProfileSelect);
      applyLoadedBool(p.indoorStepTick, (v) => { state.indoorStepTick = v; }, chkIndoorStepTick);
      applyLoadedMigratedEnum(p.prefsVersion, 3, p.indoorHeadingMode, ['gyro', 'compass'], (v) => { state.indoorHeadingMode = v; }, indoorHeadingSelect, 'gyro');
      applyLoadedCheckbox(p.homeAnchor, chkHomeAnchor);
      applyLoadedCheckbox(p.ambientBreeze, chkAmbientBreeze);
      applyLoadedCheckbox(p.stepSounds, chkStepSounds);
      applyLoadedCheckbox(p.shakeGreet, chkShakeGreet);
      applyLoadedCheckbox(p.headShadow, chkHeadShadow);
      applyLoadedCheckbox(p.autoAnnounce, chkAutoAnnounce);
      applyLoadedCheckbox(p.focusSparkle, chkFocusSparkle);
      applyLoadedCheckbox(p.speech, chkSpeech);
      applyLoadedBool(p.showComputerControls, (v) => { state.showComputerControls = v; }, chkComputerControls);
      applyLoadedEnum(p.strideProfile, ['under6', 'child_young', 'child_older', 'adult', 'custom'], (v) => { state.strideProfile = v; }, strideProfileSelect);
      applyLoadedBool(p.adaptiveStride, (v) => { state.adaptiveStride = v; }, chkAdaptiveStride);
      applyLoadedNumRange(p.strideM, 0.32, 0.85, null, (v) => { state.strideM = v; }, strideSlider, { input: (v) => v.toFixed(2), labelEl: strideVal, label: (v) => `${v.toFixed(2)} m` });
      applyLoadedStridePrefs(Object.prototype.hasOwnProperty.call(p, 'personalStrideM'), p.personalStrideM, p.personalSwingRef, p.personalStrideSource, p.strideActiveSource, p.strideProfile, p.strideM, p.ageProfile);
      applyLoadedSafeSpots(p.safeSpots);
      applyLoadedOsmPrefs(p.osmMode, p.autoFlippedPathsOnly, p.avoidStairs, p.osmPreset);
      applyLoadedBool(p.onboardingDone, (v) => { state.onboardingDone = v; }, null, true);
      finalizeLoadedPrefs(!Number.isFinite(p.prefsVersion) || p.prefsVersion < 3);
    } catch (err) {
      recordDiag('storage', `loadPrefs failed: ${err && err.message ? err.message : String(err)}`);
    }
  }

  // STORYBOOK_CHAPTERS loaded from game/content.js

  function loadCollection() { return storage.loadCollection(); }
  function recordDiscovery(creatureId) { storage.recordDiscovery(creatureId); }
  function recordPortalDelivery(count = 1) { storage.recordPortalDelivery(count); }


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

  function stopFairytaleChorus() { return _audioCreatures.stopFairytaleChorus(); }
  async function toggleFairytaleChorus() { return _audioCreatures.toggleFairytaleChorus(); }

  const _mod_UiHud = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./ui-hud.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.UiHud);
  if (!_mod_UiHud || typeof _mod_UiHud.createUiHudController !== 'function') {
    throw new Error('SoundSeekers requires game/ui-hud.js to be loaded before game/app.js');
  }
  const _uiHud = _mod_UiHud.createUiHudController({
    $, state, storage, t, CREATURES, Geo, STORYBOOK_CHAPTERS, StoryBank,
    betaBannerWrap, betaReportBanner, btnAnnounce, btnBeckon, btnCallHome,
    btnCviAction, btnCviCallHome, btnCviHint, btnDeliverPortal, btnFairytaleChorus,
    btnInteract, btnResetCenterNow, btnSaveRoute, collectionGrid, collectionStats,
    creatureList, cviFocusCard, cviFocusGlyph, cviFocusRing, hudLevelBadge,
    hudProgressFill, hudRuleLine, hudScoreText, hudStreakBadge,
    indoorBoundaryBanner, indoorBoundarySub, indoorBoundaryTitle, indoorRoomList,
    mainPlayCard, modePill, portalBanner, portalBannerSub, portalBannerTitle,
    radiusSlider, radiusVal, routeList, statFound, statHeading, statNearest,
    storybookGrid,
    activePlayRadiusM: (...a) => activePlayRadiusM(...a),
    addLog: (...a) => addLog(...a),
    announceSR: (...a) => announceSR(...a),
    applyDisplayVisibility: (...a) => applyDisplayVisibility(...a),
    captureRadius: (...a) => captureRadius(...a),
    cardinalFromDeg: (...a) => cardinalFromDeg(...a),
    clearSchedTimeout,
    clearTargets: (...a) => clearTargets(...a),
    clockFaceFromRelDeg: (...a) => clockFaceFromRelDeg(...a),
    closeSettings: (...a) => closeSettings(...a),
    createTarget: (...a) => createTarget(...a),
    deleteSavedIndoorRoomById: (...a) => deleteSavedIndoorRoomById(...a),
    directionPhrase: (...a) => directionPhrase(...a),
    dismissLevelBanner: (...a) => dismissLevelBanner(...a),
    distancePhrase: (...a) => distancePhrase(...a),
    drawRadar: (...a) => drawRadar(...a),
    ensureAudioRunning: (...a) => ensureAudioRunning(...a),
    focusSafely: (...a) => focusSafely(...a),
    getActiveLevelRules: (...a) => getActiveLevelRules(...a),
    getAudioCtx: () => audioRuntime.audioCtx,
    getCreatureFact: (...a) => getCreatureFact(...a),
    getCreatureSfxBuffer: (...a) => getCreatureSfxBuffer(...a),
    getMasterGain: () => audioRuntime.masterGain,
    getMeadowCreatures: (...a) => getMeadowCreatures(...a),
    getNearestUnfound: (...a) => getNearestUnfound(...a),
    getOutdoorSpawnRange: (...a) => getOutdoorSpawnRange(...a),
    getPortalCarryCapacity: (...a) => getPortalCarryCapacity(...a),
    getSfxBus: () => audioRuntime.sfxBus,
    getSpreadProtocol: (...a) => getSpreadProtocol(...a),
    hasActiveCustomZone: (...a) => hasActiveCustomZone(...a),
    hasActiveLinearRoute: (...a) => hasActiveLinearRoute(...a),
    initAudio: (...a) => initAudio(...a),
    isAudioRecoveryBlocking: (...a) => isAudioRecoveryBlocking(...a),
    isFocusInside: (...a) => isFocusInside(...a),
    isGpsReady: (...a) => isGpsReady(...a),
    isHomePortalActive: (...a) => isHomePortalActive(...a),
    isIndoorRoomActive: (...a) => isIndoorRoomActive(...a),
    isPlayerOutsideIndoorBounds: (...a) => isPlayerOutsideIndoorBounds(...a),
    isPositionConfirmationRequired: (...a) => isPositionConfirmationRequired(...a),
    isRiddlesActive: (...a) => isRiddlesActive(...a),
    loadCollection: (...a) => loadCollection(...a),
    loadEmbeddedSfx: (...a) => loadEmbeddedSfx(...a),
    loadSavedIndoorRoomById: (...a) => loadSavedIndoorRoomById(...a),
    normalizeDeg, nowEpoch, nowPerf,
    openStoryScene: (...a) => openStoryScene(...a),
    playPiperClip: (...a) => playPiperClip(...a),
    portalRadiusM: (...a) => portalRadiusM(...a),
    relativeAngleDeg,
    renderSafeSpots: (...a) => renderSafeSpots(...a),
    resetRoundStats: (...a) => resetRoundStats(...a),
    restorePlayFocus: (...a) => restorePlayFocus(...a),
    savePrefs: (...a) => savePrefs(...a),
    schedTimeout, setAttrIfChanged, setLabelWithIcon, setTextIfChanged,
    speakSystem: (...a) => speakSystem(...a),
    stopAllVoice: (...a) => stopAllVoice(...a),
    stopFairytaleChorus: (...a) => stopFairytaleChorus(...a),
    stripTrailingIcon,
    switchTab: (...a) => switchTab(...a),
    syncIndoorRoomUI: (...a) => syncIndoorRoomUI(...a),
    syncSliderAria: (...a) => syncSliderAria(...a),
    syncStartPromptCard: (...a) => syncStartPromptCard(...a),
    syncStrideCalUI: (...a) => syncStrideCalUI(...a),
    updateOsmStatusUI: (...a) => updateOsmStatusUI(...a)
  });
  const { loadSavedIndoorRooms, renderIndoorRoomList, clearLastIndoorRoomsSig, renderCollection, openCollection, clearLastCollectionSig, loadSavedRoutes, renderRoutes } = _uiHud;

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

  const _mod_OpsDevBridge = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./ops-dev-bridge.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.OpsDevBridge);
  if (!_mod_OpsDevBridge || typeof _mod_OpsDevBridge.createOpsDevBridgeController !== 'function') {
    throw new Error('SoundSeekers requires game/ops-dev-bridge.js to be loaded before game/app.js');
  }
  const _OpsDevBridge = _mod_OpsDevBridge.createOpsDevBridgeController({
    get_ALLOWED_REPORT_CATEGORIES: () => (typeof ALLOWED_REPORT_CATEGORIES !== 'undefined' ? ALLOWED_REPORT_CATEGORIES : null),
    HljodleitRules,
    _audioDirector,
    _uiA11y,
    get_audioCtx: () => audioRuntime.audioCtx,
    chkSpeech,
    chkSrMode,
    get_diag: () => (typeof diag !== 'undefined' ? diag : null),
    getGpsReadinessState: (...a) => getGpsReadinessState(...a),
    getLevelConfig: (...a) => getLevelConfig(...a),
    isBrowsingMenus: (...a) => isBrowsingMenus(...a),
    isHomePortalActive: (...a) => isHomePortalActive(...a),
    isIndoorRoomActive: (...a) => isIndoorRoomActive(...a),
    levelRulesList,
    logBox,
    omSummaryBox,
    get_pendingLogEntries: () => (typeof pendingLogEntries !== 'undefined' ? pendingLogEntries : null),
    state,
    t
  });
  function buildOmReportText() { return _OpsDevBridge.buildOmReportText(); }
  function buildOmCsv() { return _OpsDevBridge.buildOmCsv(); }
  function renderLevelRules() { return _OpsDevBridge.renderLevelRules(); }
  function announceSR(text, forceLive = false) { return _OpsDevBridge.announceSR(text, forceLive); }
  function speakSystem(text, interrupt = true, sysKeys = null, skipLog = false, onEnded = null, queueOpts = null) { return _OpsDevBridge.speakSystem(text, interrupt, sysKeys, skipLog, onEnded, queueOpts); }
  function flushPendingLogs() { return _OpsDevBridge.flushPendingLogs(); }
  function addLog(text) { return _OpsDevBridge.addLog(text); }
  function getGeneralPlatformCategory() { return _OpsDevBridge.getGeneralPlatformCategory(); }
  function inferReportCategory(rawCategory, typedNote) { return _OpsDevBridge.inferReportCategory(rawCategory, typedNote); }
  function sanitizeSafeDiagnosticsObject(parsed) { return _OpsDevBridge.sanitizeSafeDiagnosticsObject(parsed); }
  function buildTransmissibleDiagnostics() { return _OpsDevBridge.buildTransmissibleDiagnostics(); }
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

  const _mod_OpsLifecycle = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./ops-lifecycle.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.OpsLifecycle);
  if (!_mod_OpsLifecycle || typeof _mod_OpsLifecycle.createOpsLifecycleController !== 'function') {
    throw new Error('SoundSeekers requires game/ops-lifecycle.js to be loaded before game/app.js');
  }
  const _OpsLifecycle = _mod_OpsLifecycle.createOpsLifecycleController({
    $,
    DEV_SIM_ENABLED,
    Llearn: (...a) => Llearn(...a),
    OSM_CACHE_KEY,
    get_audioCtx: () => audioRuntime.audioCtx,
    btnCleanUpdate,
    chkAutoAnnounce,
    chkCalmMode,
    chkFocusDuck,
    chkHeadShadow,
    chkRiddlesEnabled,
    chkSpeech,
    chkSrMode,
    clearActiveGpsWatch: (...a) => clearActiveGpsWatch(...a),
    get_diag: () => (typeof diag !== 'undefined' ? diag : null),
    hasActiveCustomZone: (...a) => hasActiveCustomZone(...a),
    hasActiveLinearRoute: (...a) => hasActiveLinearRoute(...a),
    get_indoorPdr: () => (typeof indoorPdr !== 'undefined' ? indoorPdr : null),
    invalidatePendingOsmFetches: (...a) => invalidatePendingOsmFetches(...a),
    isHomePortalActive: (...a) => isHomePortalActive(...a),
    isMovementChallengesActive: (...a) => isMovementChallengesActive(...a),
    isRiddlesActive: (...a) => isRiddlesActive(...a),
    isVoiceSpeaking: (...a) => isVoiceSpeaking(...a),
    get_motionEventCount: () => sensorRuntime.motionEventCount,
    relativeAngleDeg: (...a) => relativeAngleDeg(...a),
    setTextIfChanged: (...a) => setTextIfChanged(...a),
    speakSystem: (...a) => speakSystem(...a),
    state,
    stopTickLoop: (...a) => stopTickLoop(...a),
    storage,
    t,
    voice
  });
  function buildDiagnosticsReport() { return _OpsLifecycle.buildDiagnosticsReport(); }
  async function performCleanUpdateAndReset() { return _OpsLifecycle.performCleanUpdateAndReset(); }
  async function prepareOfflineAudioForLang(targetLang = state.lang) { return _OpsLifecycle.prepareOfflineAudioForLang(targetLang); }

  const pendingLogEntries = [];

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

  const _mod_PlayCustomZone = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./play-custom-zone.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.PlayCustomZone);
  if (!_mod_PlayCustomZone || typeof _mod_PlayCustomZone.createCustomZoneController !== 'function') {
    throw new Error('SoundSeekers requires game/play-custom-zone.js to be loaded before game/app.js');
  }
  const _customZone = _mod_PlayCustomZone.createCustomZoneController({
    $, state, storage, t, Geo, GpsNav, addLog: (...a) => addLog(...a),
    closeOutdoorImport: (...a) => closeOutdoorImport(...a), computePolygonMetrics,
    drawRadar: (...a) => drawRadar(...a), explainRecordingGpsUnavailable: (...a) => explainRecordingGpsUnavailable(...a),
    focusSafely: (...a) => focusSafely(...a), getCurrentEarthLatLon: (...a) => getCurrentEarthLatLon(...a),
    gpsToMeters, haptic, hasLiveGpsFixForRecording: (...a) => hasLiveGpsFixForRecording(...a),
    isFocusInside: (...a) => isFocusInside(...a), isHomePortalActive: (...a) => isHomePortalActive(...a),
    metersOffsetToLatLon, nowEpoch, releaseWakeLock: (...a) => releaseWakeLock(...a),
    renderUI: (...a) => renderUI(...a), requestWakeLock: (...a) => requestWakeLock(...a),
    resetLinearRouteDraft: (...a) => resetLinearRouteDraft(...a), savePrefs: (...a) => savePrefs(...a),
    setAttrIfChanged, setGameRunning: (...a) => setGameRunning(...a), setLabelWithIcon, setTextIfChanged,
    shareCustomZoneById: (...a) => shareCustomZoneById(...a), spawnParkTargets: (...a) => spawnParkTargets(...a),
    speakSystem: (...a) => speakSystem(...a), startMediaAnchor: (...a) => startMediaAnchor(...a),
    stopMediaAnchor: (...a) => stopMediaAnchor(...a), syncOutdoorModeUI: (...a) => syncOutdoorModeUI(...a),
    updateGpsStatusUI: (...a) => updateGpsStatusUI(...a),
    getBtnZoneCancelHome: () => btnZoneCancelHome, getBtnZoneCancelRecord: () => btnZoneCancelRecord,
    getBtnZoneFinishCorners: () => btnZoneFinishCorners, getBtnZoneHomeCenter: () => btnZoneHomeCenter,
    getBtnZoneHomeHere: () => btnZoneHomeHere, getBtnZoneImportToggle: () => btnZoneImportToggle,
    getBtnZoneMarkCorner: () => btnZoneMarkCorner, getBtnZoneMoveHome: () => btnZoneMoveHome,
    getBtnZoneStart: () => btnZoneStart, getBtnZoneUndoCorner: () => btnZoneUndoCorner,
    getCustomZoneHomePrompt: () => customZoneHomePrompt, getCustomZoneHomeStep: () => customZoneHomeStep,
    getCustomZoneIdleRow: () => customZoneIdleRow, getCustomZoneList: () => customZoneList,
    getCustomZoneMoveHomeWrap: () => customZoneMoveHomeWrap, getCustomZoneNameInput: () => customZoneNameInput,
    getCustomZoneNameRow: () => customZoneNameRow, getCustomZoneRecordRow: () => customZoneRecordRow,
    getCustomZoneStatus: () => customZoneStatus
  });
  const { hasActiveCustomZone, loadSavedCustomZones, saveCustomZoneRecord, reprojectActiveCustomZone, renderCustomZoneUI, isOutdoorRecordingActive, syncRecordingWakeAndMedia, resetCustomZoneDraft, startCustomZoneRecording, cancelCustomZoneRecording, markCustomZoneCorner, undoCustomZoneCorner, finishCustomZoneCorners, finalizeCustomZoneHome, moveCustomZoneHomeHere, loadCustomZoneById, deleteCustomZoneById, clearLastCustomZonesSig } = _customZone;
  // =========================================================================
  // Linear / Trail Mode: Recorded GPS Routes with Auto Turn Detection (25/45/90 deg)
  // =========================================================================
  const _mod_PlayLinearRoute = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./play-linear-route.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.PlayLinearRoute);
  if (!_mod_PlayLinearRoute || typeof _mod_PlayLinearRoute.createLinearRouteController !== 'function') {
    throw new Error('SoundSeekers requires game/play-linear-route.js to be loaded before game/app.js');
  }
  const _linearRoute = _mod_PlayLinearRoute.createLinearRouteController({
    state, storage, t, GpsNav,
    closeOutdoorImport: (...a) => closeOutdoorImport(...a), computeLatLonPathMeters,
    drawRadar: (...a) => drawRadar(...a), explainRecordingGpsUnavailable: (...a) => explainRecordingGpsUnavailable(...a),
    focusSafely: (...a) => focusSafely(...a), getCurrentEarthLatLon: (...a) => getCurrentEarthLatLon(...a),
    getPolylineTurnVertices, gpsToMeters, haptic, isFocusInside: (...a) => isFocusInside(...a),
    isHomePortalActive: (...a) => isHomePortalActive(...a), nowEpoch,
    playLinearAutoTurnPing: (...a) => playLinearAutoTurnPing(...a), renderUI: (...a) => renderUI(...a),
    resetCustomZoneDraft: (...a) => resetCustomZoneDraft(...a), savePrefs: (...a) => savePrefs(...a),
    setAttrIfChanged, setGameRunning: (...a) => setGameRunning(...a), setLabelWithIcon, setTextIfChanged, setValIfChanged,
    shareLinearRouteById: (...a) => shareLinearRouteById(...a), simplifyLinearRoutePoints,
    spawnParkTargets: (...a) => spawnParkTargets(...a), speakSystem: (...a) => speakSystem(...a),
    syncOutdoorModeUI: (...a) => syncOutdoorModeUI(...a), syncRecordingWakeAndMedia: (...a) => syncRecordingWakeAndMedia(...a),
    updateGpsStatusUI: (...a) => updateGpsStatusUI(...a),
    getBtnLinearCancel: () => btnLinearCancel, getBtnLinearFinish: () => btnLinearFinish,
    getBtnLinearImportToggle: () => btnLinearImportToggle, getBtnLinearMarkPt: () => btnLinearMarkPt,
    getBtnLinearStart: () => btnLinearStart, getBtnLinearUndoPt: () => btnLinearUndoPt,
    getBtnLinearUseOsm: () => btnLinearUseOsm, getLinearClearActiveWrap: () => linearClearActiveWrap,
    getLinearRouteIdleRow: () => linearRouteIdleRow, getLinearRouteList: () => linearRouteList,
    getLinearRouteNameInput: () => linearRouteNameInput, getLinearRouteNameRow: () => linearRouteNameRow,
    getLinearRouteRecordRow: () => linearRouteRecordRow, getLinearRouteStatus: () => linearRouteStatus,
    getLinearTurnAngleSelect: () => linearTurnAngleSelect
  });
  const { hasActiveLinearRoute, loadSavedLinearRoutes, saveLinearRouteRecord, reprojectActiveLinearRoute, renderLinearRouteUI, resetLinearRouteDraft, startLinearRouteRecording, cancelLinearRouteRecording, markLinearRoutePoint, undoLinearRoutePoint, feedLinearRouteGpsPoint, finishLinearRouteRecording, loadLinearRouteById, clearActiveLinearRoute, deleteLinearRouteById, clearLastLinearRoutesSig } = _linearRoute;
  // =========================================================================
  // Compact Offline-Safe Share Link & Import (codec loaded from engine/spatial-geometry.js)
  // =========================================================================
  const _mod_OpsShareLinks = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./ops-share-links.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.OpsShareLinks);
  if (!_mod_OpsShareLinks || typeof _mod_OpsShareLinks.createShareLinksController !== 'function') {
    throw new Error('SoundSeekers requires game/ops-share-links.js to be loaded before game/app.js');
  }
  const _shareLinks = _mod_OpsShareLinks.createShareLinksController({
    state, t, speakSystem: (...a) => speakSystem(...a), focusSafely: (...a) => focusSafely(...a),
    isFocusInside: (...a) => isFocusInside(...a), setTextIfChanged, playHeadsetAck: (...a) => playHeadsetAck(...a),
    Geo, OSM_PRESETS, computeLatLonPathMeters, computePolygonMetrics, decodeOutdoorSharePayload,
    encodeOutdoorSharePayload, gpsToMeters, isHomePortalActive: (...a) => isHomePortalActive(...a),
    isPolygonSelfIntersecting, metersOffsetToLatLon, nowEpoch,
    savePrefs: (...a) => savePrefs(...a), spawnParkTargets: (...a) => spawnParkTargets(...a),
    syncOutdoorModeUI: (...a) => syncOutdoorModeUI(...a), renderUI: (...a) => renderUI(...a),
    loadCustomZoneById: (...a) => loadCustomZoneById(...a), loadLinearRouteById: (...a) => loadLinearRouteById(...a),
    loadSavedCustomZones: (...a) => loadSavedCustomZones(...a), loadSavedLinearRoutes: (...a) => loadSavedLinearRoutes(...a),
    saveCustomZoneRecord: (...a) => saveCustomZoneRecord(...a), saveLinearRouteRecord: (...a) => saveLinearRouteRecord(...a),
    renderCustomZoneUI: (...a) => renderCustomZoneUI(...a), renderLinearRouteUI: (...a) => renderLinearRouteUI(...a),
    setLastCustomZonesSig: () => clearLastCustomZonesSig(), setLastLinearRoutesSig: () => clearLastLinearRoutesSig(),
    getBtnStart: () => btnStart, getBtnZoneStart: () => btnZoneStart, getBtnLinearStart: () => btnLinearStart,
    getOutdoorImportInput: () => outdoorImportInput, getOutdoorImportRow: () => outdoorImportRow,
    getShareImportBanner: () => shareImportBanner, getShareImportBannerText: () => shareImportBannerText
  });
  const { buildShareLink, deliverShareLink, shareCustomZoneById, shareLinearRouteById, openOutdoorImport, closeOutdoorImport, importOutdoorShareString, showShareImportBanner, hideShareImportBanner, tryImportShareFromUrl } = _shareLinks;

  function clearTargets() {
    if (state.levelVoiceTimerId) {
      clearSchedTimeout(state.levelVoiceTimerId);
      state.levelVoiceTimerId = null;
    }
    state.targets.forEach((tg) => {
      if (tg._activeSfxSource) {
        try { tg._activeSfxSource.stop(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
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
      panner: audioRuntime.audioCtx ? new HeadShadowPanner(audioRuntime.audioCtx, audioRuntime.sfxBus, audioRuntime.reverbBus) : null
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

  const _mod_SessionOutdoor = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./session-outdoor.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.SessionOutdoor);
  if (!_mod_SessionOutdoor || typeof _mod_SessionOutdoor.createSessionOutdoorController !== 'function') {
    throw new Error('SoundSeekers requires game/session-outdoor.js to be loaded before game/app.js');
  }
  const _sessionOutdoor = _mod_SessionOutdoor.createSessionOutdoorController({
    $, state, t, DEV_SIM_ENABLED, Geo, GpsNav, OSM_CACHE_KEY, OSM_PRESETS,
    btnSpawnMaxDec, btnSpawnMaxInc, btnSpawnMinDec, btnSpawnMinInc,
    chkSpawnExact, gpsStatusText, osmModeSelect, osmStatusText,
    outdoorAreaModeSelect, outdoorCustomZoneWrap, outdoorLinearRouteWrap,
    outdoorRadiusWrap, safeStore, spawnMaxInput, spawnMaxVal,
    spawnMinInput, spawnMinVal, spawnPresetSelect,
    addLog: (...a) => addLog(...a),
    captureRadius: (...a) => captureRadius(...a),
    detectNearbyOfflinePreset: (...a) => detectNearbyOfflinePreset(...a),
    devSim,
    evaluateOsmPointSafety: (...a) => evaluateOsmPointSafety(...a),
    getOfflinePresetMap: (...a) => getOfflinePresetMap(...a),
    getOutdoorSpawnRange: (...a) => getOutdoorSpawnRange(...a),
    hasActiveCustomZone: (...a) => hasActiveCustomZone(...a),
    hasActiveLinearRoute: (...a) => hasActiveLinearRoute(...a),
    isBrowsingMenus: (...a) => isBrowsingMenus(...a),
    isGpsReady: (...a) => isGpsReady(...a),
    nowEpoch, nowPerf,
    parseOverpassToLocalMap: (...a) => parseOverpassToLocalMap(...a),
    renderCustomZoneUI: (...a) => renderCustomZoneUI(...a),
    renderLinearRouteUI: (...a) => renderLinearRouteUI(...a),
    renderUI: (...a) => renderUI(...a),
    setAttrIfChanged, setTextIfChanged, setValIfChanged,
    spawnParkTargets: (...a) => spawnParkTargets(...a),
    speakSystem: (...a) => speakSystem(...a),
    syncSliderAria: (...a) => syncSliderAria(...a),
    translateOsmLocalData: (...a) => translateOsmLocalData(...a)
  });
  function invalidatePendingOsmFetches() { return _sessionOutdoor.invalidatePendingOsmFetches(); }
  function applyOfflinePresetPaths(presetKey, frameOrigin, opts = {}) { return _sessionOutdoor.applyOfflinePresetPaths(presetKey, frameOrigin, opts); }
  function clearOsmMapData(opts = {}) { return _sessionOutdoor.clearOsmMapData(opts); }
  function applyOsmDataToState(parsed, origin) { return _sessionOutdoor.applyOsmDataToState(parsed, origin); }
  function isPointSafe(x, y, forSpawn = true, requireParkOrPath = true) { return _sessionOutdoor.isPointSafe(x, y, forSpawn, requireParkOrPath); }
  function updateGpsStatusUI() { return _sessionOutdoor.updateGpsStatusUI(); }
  function isOutdoorCircularRadiusActive() { return _sessionOutdoor.isOutdoorCircularRadiusActive(); }
  function syncOutdoorModeUI() { return _sessionOutdoor.syncOutdoorModeUI(); }
  function updateOsmStatusUI() { return _sessionOutdoor.updateOsmStatusUI(); }
  async function fetchOsmMapForOrigin(forceOrigin = null, opts = {}) { return _sessionOutdoor.fetchOsmMapForOrigin(forceOrigin, opts); }

  function renderSafeSpots() {
    if (!safeSpotList) return;
    const L = t();
    const sig = `${state.lang}|${JSON.stringify(state.safeSpots.map((s) => [s.id, s.name, s.radius]))}`;
    if (sig === sessionRuntime.lastSafeSpotsSig) return;
    sessionRuntime.lastSafeSpotsSig = sig;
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
  const _mod_PlaySpawn = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./play-spawn.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.PlaySpawn);
  if (!_mod_PlaySpawn || typeof _mod_PlaySpawn.createPlaySpawnController !== 'function') {
    throw new Error('SoundSeekers requires game/play-spawn.js to be loaded before game/app.js');
  }
  const _PlaySpawn = _mod_PlaySpawn.createPlaySpawnController({
    AudioWorld,
    CREATURES,
    Geo,
    activePlayRadiusM: (...a) => activePlayRadiusM(...a),
    addLog: (...a) => addLog(...a),
    get_audioCtx: () => audioRuntime.audioCtx,
    btnAnnounce,
    btnStart,
    captureRadius: (...a) => captureRadius(...a),
    chkHeadShadow,
    clearTargets: (...a) => clearTargets(...a),
    closeRiddle: (...a) => closeRiddle(...a),
    computeTargetTimeLimit,
    createTarget: (...a) => createTarget(...a),
    dismissLevelBanner: (...a) => dismissLevelBanner(...a),
    getActiveLevelRules: (...a) => getActiveLevelRules(...a),
    getCreatureById: (...a) => getCreatureById(...a),
    getOutdoorSpawnRange: (...a) => getOutdoorSpawnRange(...a),
    haptic: (...a) => haptic(...a),
    hasActiveCustomZone: (...a) => hasActiveCustomZone(...a),
    hasActiveLinearRoute: (...a) => hasActiveLinearRoute(...a),
    isBrowsingMenus: (...a) => isBrowsingMenus(...a),
    isIndoorRoomActive: (...a) => isIndoorRoomActive(...a),
    isPointSafe: (...a) => isPointSafe(...a),
    isRiddlesActive: (...a) => isRiddlesActive(...a),
    loadCollection: (...a) => loadCollection(...a),
    normalizeDeg,
    nowEpoch,
    nowPerf,
    openStartPrompt: (...a) => openStartPrompt(...a),
    playRespawnChime,
    playScurrySound,
    rand,
    recordDiag: (...a) => recordDiag(...a),
    relativeAngleDeg,
    renderUI: (...a) => renderUI(...a),
    resetRoundStats: (...a) => resetRoundStats(...a),
    setLabelWithIcon,
    speakSystem: (...a) => speakSystem(...a),
    startPromptCard,
    state,
    stopTickLoop: (...a) => stopTickLoop(...a),
    syncSessionControlRow: (...a) => syncSessionControlRow(...a),
    t,
    updateSummaryBox: (...a) => updateSummaryBox(...a)
  });
  function buildWorldContext(extra = {}) { return _PlaySpawn.buildWorldContext(extra); }
  function getSpreadProtocol(radiusM, count = CREATURES.length) { return _PlaySpawn.getSpreadProtocol(radiusM, count); }
  function pickOutdoorPosition(anchor, others = [], opts = {}) { return _PlaySpawn.pickOutdoorPosition(anchor, others, opts); }
  function clampToRing(pt, center, minR, maxR) { return _PlaySpawn.clampToRing(pt, center, minR, maxR); }
  function computeSpreadPositions(count, center, protocol) { return _PlaySpawn.computeSpreadPositions(count, center, protocol); }
  function pickScurryPosition(movingTarget, protocol) { return _PlaySpawn.pickScurryPosition(movingTarget, protocol); }
  function isPointInsideIndoorPlacementBounds(x, y) { return _PlaySpawn.isPointInsideIndoorPlacementBounds(x, y); }
  function enterIndoorNoValidPlacementRecovery(opts = {}) { return _PlaySpawn.enterIndoorNoValidPlacementRecovery(opts); }
  function reconcileIndoorTargetsAfterConfigChange(opts = {}) { return _PlaySpawn.reconcileIndoorTargetsAfterConfigChange(opts); }
  function computeIntroductoryIndoorPosition() { return _PlaySpawn.computeIntroductoryIndoorPosition(); }
  function spawnParkTargets(announce = true, opts = {}) { return _PlaySpawn.spawnParkTargets(announce, opts); }
  function scheduleRespawn(delaySec, reason, avoidArchId) { return _PlaySpawn.scheduleRespawn(delaySec, reason, avoidArchId); }
  function spawnSingleCreature(avoidArchId, reason) { return _PlaySpawn.spawnSingleCreature(avoidArchId, reason); }
  function refreshActiveTimersOnCatch(rules) { return _PlaySpawn.refreshActiveTimersOnCatch(rules); }
  function handleCreatureEscape(tg, rules) {
    const res = _PlaySpawn.handleCreatureEscape(tg, rules);
    emitLifecycleEvent('creature_escaped', () => ({ uid: tg && tg.uid ? tg.uid : '', creatureId: tg && tg.arch ? tg.arch.id : '', mode: state.mode, roundEscapes: state.roundEscapes }));
    return res;
  }
  function dropCustomTargetHere() { return _PlaySpawn.dropCustomTargetHere(); }
  function getNearestUnfound() { return _PlaySpawn.getNearestUnfound(); }

  // =========================================================================
  // 6b. Playable 4-Step Interactive Tutorial (Works in Indoor Mode & Phone Mode!)
  // =========================================================================
  const _mod_FlowTutorial = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./flow-tutorial.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.FlowTutorial);
  if (!_mod_FlowTutorial || typeof _mod_FlowTutorial.createFlowTutorialController !== 'function') {
    throw new Error('SoundSeekers requires game/flow-tutorial.js to be loaded before game/app.js');
  }
  const _flowTutorial = _mod_FlowTutorial.createFlowTutorialController({
    state, t, GpsNav,
    tutorialCard, tutorialStepBadge, tutorialText, tutorialTitle, portalBanner, chkSrMode,
    clearSchedTimeout, schedTimeout, nowPerf,
    focusSafely: (...a) => focusSafely(...a),
    getDevSim: () => devSim,
    getIndoorPdr: () => (typeof indoorPdr !== 'undefined' ? indoorPdr : null),
    getIndoorTracker: () => (typeof indoorTracker !== 'undefined' ? indoorTracker : null),
    getTutorialStartedFromPausedSession: () => sessionRuntime.tutorialStartedFromPausedSession,
    setTutorialStartedFromPausedSession: (v) => { sessionRuntime.tutorialStartedFromPausedSession = Boolean(v); },
    isAudioContextUnavailable: (...a) => isAudioContextUnavailable(...a),
    isAudioRecoveryBlocking: (...a) => isAudioRecoveryBlocking(...a),
    isBrowsingMenus: (...a) => isBrowsingMenus(...a),
    isFocusInside: (...a) => isFocusInside(...a),
    isHomePortalActive: (...a) => isHomePortalActive(...a),
    isPositionConfirmationRequired: (...a) => isPositionConfirmationRequired(...a),
    isRiddlesActive: (...a) => isRiddlesActive(...a),
    portalRadiusM: (...a) => portalRadiusM(...a),
    playCharacterReaction: (...a) => playCharacterReaction(...a),
    presentPositionConfirmationUI: (...a) => presentPositionConfirmationUI(...a),
    rearmIndoorSensorWatchdog: (...a) => rearmIndoorSensorWatchdog(...a),
    restorePlayFocus: (...a) => restorePlayFocus(...a),
    setGameRunning: (...a) => setGameRunning(...a),
    spawnParkTargets: (...a) => spawnParkTargets(...a),
    speakSystem: (...a) => speakSystem(...a),
    syncModalIsolation: (...a) => syncModalIsolation(...a),
    syncSessionControlRow: (...a) => syncSessionControlRow(...a)
  });
  function tutorialTotalSteps() { return _flowTutorial.tutorialTotalSteps(); }
  function getTutorialStepText(step) { return _flowTutorial.getTutorialStepText(step); }
  function getTutorialDoneText() { return _flowTutorial.getTutorialDoneText(); }
  function getTutorialStepClipKey(step) { return _flowTutorial.getTutorialStepClipKey(step); }
  function getTutorialDoneClipKey() { return _flowTutorial.getTutorialDoneClipKey(); }
  function setTutorialStep(step, opts = {}) { return _flowTutorial.setTutorialStep(step, opts); }
  function repeatTutorialInstruction() { return _flowTutorial.repeatTutorialInstruction(); }
  function clearTutorialTimer() { return _flowTutorial.clearTutorialTimer(); }
  function clearPendingTutorialAction() { return _flowTutorial.clearPendingTutorialAction(); }
  function flushPendingTutorialActionIfReady() { return _flowTutorial.flushPendingTutorialActionIfReady(); }
  function schedulePendingTutorialAction(fn, delayMs = 600, meta = null) { return _flowTutorial.schedulePendingTutorialAction(fn, delayMs, meta); }

  function hasIosMotionPermissionPrompt() {
    return (
      (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') ||
      (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function')
    );
  }

  function handleTutorialGpsPermResolved(needsIosPrompt) {
    attachIndoorOrientationListeners();
    return ensureAudioRunning().then(() => {
      if (!needsIosPrompt || state.tutorialStep !== 1 || !state.running) return;
      state.player.heading = 0;
      state.indoorOriginDeg = state.lastRawCompassDeg !== null ? state.lastRawCompassDeg : null;
      setTutorialStep(1, { focusTitle: true });
      tick();
    });
  }

  function handleTutorialIndoorPermResolved(perm, needsIosPrompt) {
    attachIndoorOrientationListeners();
    return ensureAudioRunning().then(() => {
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
      if (!needsIosPrompt || state.tutorialStep !== 1 || !state.running) return;
      if (typeof indoorPdr !== 'undefined' && indoorPdr) indoorPdr.reset();
      if (state.mode === 'indoor' && indoorDriftLeash) indoorDriftLeash.resetSession(nowPerf());
      state.player.x = 0;
      state.player.y = 0;
      state.player.heading = 0;
      state.indoorOriginDeg = state.lastRawCompassDeg !== null ? state.lastRawCompassDeg : null;
      setTutorialStep(1, { focusTitle: true });
      tick();
    });
  }

  function attachTutorialModePermissions(permPromise, needsIosPrompt) {
    if (state.mode === 'gps') {
      attachIndoorOrientationListeners();
      if (permPromise) permPromise.then(() => handleTutorialGpsPermResolved(needsIosPrompt));
    } else if (state.mode === 'indoor') {
      attachIndoorOrientationListeners();
      if (permPromise) permPromise.then((perm) => handleTutorialIndoorPermResolved(perm, needsIosPrompt));
    }
  }

  function resetTutorialPlayerState(preservePendingIndoorConfirm) {
    if (preservePendingIndoorConfirm) {
      return Number.isFinite(state.player.heading) ? state.player.heading : 0;
    }
    state.player.x = 0;
    state.player.y = 0;
    const initialHeading = (state.mode === 'gps' && Number.isFinite(state.player.heading)) ? state.player.heading : 0;
    state.player.heading = initialHeading;
    if (state.mode === 'gps') {
      state.gpsOrigin = null;
      state.gpsOriginAccuracy = Infinity;
      if (state.gpsFilterState) GpsNav.resetGpsFilterState(state.gpsFilterState);
    }
    state.indoorOriginDeg = state.lastRawCompassDeg !== null ? state.lastRawCompassDeg : null;
    state.parkCenter = { x: 0, y: 0 };
    return initialHeading;
  }

  function pickBestTutorialSafeSpot(initialHeading) {
    let bestSpot = null;
    let bestScore = -Infinity;
    let bestD = -1;
    for (const sp of state.safeSpots) {
      if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.y) || !Number.isFinite(sp.radius) || sp.radius <= 0) continue;
      if (!isPointInsideIndoorPlacementBounds(sp.x, sp.y) || !isPointSafe(sp.x, sp.y, true)) continue;
      const d = Math.hypot(sp.x, sp.y);
      const absFromRight = Math.abs(((relativeAngleDeg(sp.x - state.player.x, sp.y - state.player.y, initialHeading) - 90 + 540) % 360) - 180);
      const score = d - absFromRight * 0.02;
      if (score > bestScore) { bestScore = score; bestD = d; bestSpot = { x: sp.x, y: sp.y }; }
    }
    return bestSpot ? { x: bestSpot.x, y: bestSpot.y, dist: bestD } : null;
  }

  function clampIndoorTutorialDist(tutDist, rightRad) {
    if (!isIndoorRoomActive()) return Math.min(tutDist, Math.max(0, (state.indoorRadiusM || 4) * 0.90));
    const safeHalfW = Math.max(0, state.indoorRoom.halfW * 0.90);
    const safeHalfL = Math.max(0, state.indoorRoom.halfL * 0.90);
    const dx = Math.sin(rightRad);
    const dy = Math.cos(rightRad);
    const tX = Math.abs(dx) > 1e-6 ? safeHalfW / Math.abs(dx) : Infinity;
    const tY = Math.abs(dy) > 1e-6 ? safeHalfL / Math.abs(dy) : Infinity;
    return Math.min(tutDist, Math.max(0, Math.min(tX, tY)));
  }

  function resolveTutorialCricketPlacement(initialHeading) {
    let tutDist = state.mode === 'indoor' ? 3.0 : (state.mode === 'gps' ? 10.0 : 5.5);
    const rightRad = (normalizeDeg(initialHeading + 90) * Math.PI) / 180;
    let tutX = state.player.x + Math.sin(rightRad) * tutDist;
    let tutY = state.player.y + Math.cos(rightRad) * tutDist;
    if (state.mode !== 'indoor') return { ok: true, x: tutX, y: tutY, dist: tutDist };
    if (!validateIndoorCalibration().valid) {
      enterIndoorNoValidPlacementRecovery({ clearUnfound: true, fallbackMsg: t().msgInvalidIndoorCalibration });
      return { ok: false };
    }
    tutDist = clampIndoorTutorialDist(tutDist, rightRad);
    tutX = Math.sin(rightRad) * tutDist;
    tutY = Math.cos(rightRad) * tutDist;
    const hasSafeSpots = Array.isArray(state.safeSpots) && state.safeSpots.length > 0;
    if (!hasSafeSpots && isPointInsideIndoorPlacementBounds(tutX, tutY) && isPointSafe(tutX, tutY, true)) {
      return { ok: true, x: tutX, y: tutY, dist: tutDist };
    }
    const validPt = computeIntroductoryIndoorPosition();
    if (validPt) {
      return { ok: true, x: validPt.x, y: validPt.y, dist: Math.hypot(validPt.x - state.player.x, validPt.y - state.player.y) };
    }
    if (hasSafeSpots) {
      const best = pickBestTutorialSafeSpot(initialHeading);
      if (!best) {
        enterIndoorNoValidPlacementRecovery({ clearUnfound: true });
        return { ok: false };
      }
      return { ok: true, x: best.x, y: best.y, dist: best.dist };
    }
    return { ok: true, x: tutX, y: tutY, dist: tutDist };
  }

  function prepareTutorialUiAndDismissOverlays() {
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
  }

  function startTutorial(opts = {}) {
    if (!(opts && opts.skipConfirm) && state.hasStartedOnce && state.tutorialStep === 0 && typeof window.confirm === 'function' && !window.confirm(HELP_CONTENT[state.lang].tutorialWarning)) return false;
    if (state.tutorialStep === 0) sessionRuntime.tutorialStartedFromPausedSession = state.hasStartedOnce && !state.running;
    initAudio();
    const needsIosPrompt = hasIosMotionPermissionPrompt();
    const permPromise = (state.mode === 'gps' || state.mode === 'indoor') ? requestMotionPermissions() : null;
    prepareTutorialUiAndDismissOverlays();
    attachTutorialModePermissions(permPromise, needsIosPrompt);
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
    const initialHeading = resetTutorialPlayerState(preservePendingIndoorConfirm);
    if (state.mode === 'indoor' && indoorTracker && !preservePendingIndoorConfirm) {
      indoorTracker.establishSession(captureCurrentIndoorReference(), nowPerf());
      syncPositionRecoveryUI();
    }
    state.lastTickAt = nowPerf();
    const placement = resolveTutorialCricketPlacement(initialHeading);
    if (!placement.ok) return;
    state.tutorialStartDist = placement.dist;
    const arch = getCreatureById('cricket');
    state.targets.push(createTarget(arch, placement.x, placement.y, getActiveLevelRules(), {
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
    emitLifecycleEvent('hunt_started', () => ({ mode: state.mode, tutorial: true, targetCount: state.targets.length }));
    tick();
  }

  function endTutorial(completed, opts = {}) { return _flowTutorial.endTutorial(completed, opts); }

  // =========================================================================
  // 7. Riddle Encounter + Scurry & Reset (VoiceOver + Touch + Headset Friendly)
  // =========================================================================
  const _mod_PlayRiddle = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./play-riddle.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.PlayRiddle);
  if (!_mod_PlayRiddle || typeof _mod_PlayRiddle.createPlayRiddleController !== 'function') {
    throw new Error('SoundSeekers requires game/play-riddle.js to be loaded before game/app.js');
  }
  const _PlayRiddle = _mod_PlayRiddle.createPlayRiddleController({
    CREATURES,
    EMBEDDED_AUDIO,
    MOVEMENT_CHALLENGES,
    activeSynthUtterances,
    announceSR: (...a) => announceSR(...a),
    get_audioCtx: () => audioRuntime.audioCtx,
    chkCalmMode,
    chkSpeech,
    chkSrMode,
    clearSchedTimeout,
    focusSafely: (...a) => focusSafely(...a),
    getActiveLevelRules: (...a) => getActiveLevelRules(...a),
    getCreatureSfxBuffer: (...a) => getCreatureSfxBuffer(...a),
    getCreatureSfxId: (...a) => getCreatureSfxId(...a),
    getCreatureSfxNormGain: (...a) => getCreatureSfxNormGain(...a),
    hasNativeSpeechVoice: (...a) => hasNativeSpeechVoice(...a),
    isFocusInside: (...a) => isFocusInside(...a),
    isRiddlesActive: (...a) => isRiddlesActive(...a),
    loadExternalAudioBundle,
    nowPerf,
    playPiperClip: (...a) => playPiperClip(...a),
    playSysClipQueue: (...a) => playSysClipQueue(...a),
    rand,
    restorePlayFocus: (...a) => restorePlayFocus(...a),
    riddleCard,
    riddleChoices,
    riddleQuestion,
    riddleTitle,
    saveUsedMovementIds: (...a) => saveUsedMovementIds(...a),
    saveUsedRiddleKeys: (...a) => saveUsedRiddleKeys(...a),
    schedTimeout,
    setLabelWithIcon,
    sfxBuffers,
    get_sfxBus: () => audioRuntime.sfxBus,
    state,
    stopAllVoice: (...a) => stopAllVoice(...a),
    submitRiddleAnswer: (...a) => submitRiddleAnswer(...a),
    syncModalIsolation: (...a) => syncModalIsolation(...a),
    t,
    trackSynthUtterance,
    tutorialCard,
    tutorialTitle,
    updateContinuousSpeechDucking: (...a) => updateContinuousSpeechDucking(...a),
    updateMediaMetadata: (...a) => updateMediaMetadata(...a),
    victoryCard,
    voice,
    get_voiceBus: () => audioRuntime.voiceBus
  });
  function getRiddlePool(arch) { return _PlayRiddle.getRiddlePool(arch); }
  function highlightRiddleChoice(idx, announce = true) { return _PlayRiddle.highlightRiddleChoice(idx, announce); }
  function buildSoundMatchRiddle(target) { return _PlayRiddle.buildSoundMatchRiddle(target); }
  function speakRiddleChoices(riddle) { return _PlayRiddle.speakRiddleChoices(riddle); }
  function playActiveRiddleAudio() { return _PlayRiddle.playActiveRiddleAudio(); }
  function pickNextRiddle(target) { return _PlayRiddle.pickNextRiddle(target); }
  function renderRiddleChoiceLabel(btn, idx, choiceText, iconStr) { return _PlayRiddle.renderRiddleChoiceLabel(btn, idx, choiceText, iconStr); }
  function startRiddle(target) { return _PlayRiddle.startRiddle(target); }
  function refreshActiveRiddleLocale() { return _PlayRiddle.refreshActiveRiddleLocale(); }
  function closeRiddle() { return _PlayRiddle.closeRiddle(); }
  function getMovementTierForProfile() { return _PlayRiddle.getMovementTierForProfile(); }
  function getMovementMaxHintsForProfile() { return _PlayRiddle.getMovementMaxHintsForProfile(); }
  function isMovementChallengesActive() { return _PlayRiddle.isMovementChallengesActive(); }
  function shouldTriggerMovementChallenge(target) { return _PlayRiddle.shouldTriggerMovementChallenge(target); }
  function pickNextMovementChallenge(forcedId = null) { return _PlayRiddle.pickNextMovementChallenge(forcedId); }

  const _mod_PlayMovement = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./play-movement.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.PlayMovement);
  if (!_mod_PlayMovement || typeof _mod_PlayMovement.createPlayMovementController !== 'function') {
    throw new Error('SoundSeekers requires game/play-movement.js to be loaded before game/app.js');
  }
  const _PlayMovement = _mod_PlayMovement.createPlayMovementController({
    EMBEDDED_AUDIO,
    HljodleitRules,
    MOVEMENT_CHALLENGES,
    MOVEMENT_HINTS,
    activePlayRadiusM: (...a) => activePlayRadiusM(...a),
    announceSR: (...a) => announceSR(...a),
    get_audioCtx: () => audioRuntime.audioCtx,
    btnMovementPause,
    btnMovementSkip,
    btnMovementStep,
    btnRepeatMovement,
    btnRiddlePause,
    clearSchedTimeout,
    completeCreatureCatch: (...a) => completeCreatureCatch(...a),
    computeTargetTimeLimit,
    focusSafely: (...a) => focusSafely(...a),
    getActiveLevelRules: (...a) => getActiveLevelRules(...a),
    getMismatchHintId: (...a) => getMismatchHintId(...a),
    getMovementMaxHintsForProfile: (...a) => getMovementMaxHintsForProfile(...a),
    getRemainingIndoorClearanceM: (...a) => getRemainingIndoorClearanceM(...a),
    getSpreadProtocol: (...a) => getSpreadProtocol(...a),
    haptic: (...a) => haptic(...a),
    get_indoorPdr: () => (typeof indoorPdr !== 'undefined' ? indoorPdr : null),
    isBrowsingMenus: (...a) => isBrowsingMenus(...a),
    isFocusInside: (...a) => isFocusInside(...a),
    movementCard,
    movementHint,
    movementProgress,
    movementQuestion,
    movementTitle,
    nowPerf,
    pickNextMovementChallenge: (...a) => pickNextMovementChallenge(...a),
    pickScurryPosition,
    playMovementMismatchTone: (...a) => playMovementMismatchTone(...a),
    playMovementStepNote: (...a) => playMovementStepNote(...a),
    playPiperClip: (...a) => playPiperClip(...a),
    playScurrySound,
    rand,
    recordDiag: (...a) => recordDiag(...a),
    renderUI: (...a) => renderUI(...a),
    restorePlayFocus: (...a) => restorePlayFocus(...a),
    schedTimeout,
    setLabelWithIcon,
    speakSystem: (...a) => speakSystem(...a),
    state,
    syncModalIsolation: (...a) => syncModalIsolation(...a),
    t,
    tutorialCard,
    tutorialTitle,
    updateMediaMetadata: (...a) => updateMediaMetadata(...a),
    updateSummaryBox: (...a) => updateSummaryBox(...a),
    victoryCard
  });
  function renderMovementCard() { return _PlayMovement.renderMovementCard(); }
  function clearMovementHintTimer() { return _PlayMovement.clearMovementHintTimer(); }
  function getStallHintId(mv) { return _PlayMovement.getStallHintId(mv); }
  function playMovementHintClip(hintId) { return _PlayMovement.playMovementHintClip(hintId); }
  function scheduleMovementHintTimer(delayMs) { return _PlayMovement.scheduleMovementHintTimer(delayMs); }
  function playActiveMovementAudio(scheduleHint = true) { return _PlayMovement.playActiveMovementAudio(scheduleHint); }
  function startMovementChallenge(target, forcedId = null) { return _PlayMovement.startMovementChallenge(target, forcedId); }
  function closeMovementChallenge() { return _PlayMovement.closeMovementChallenge(); }
  function failMovementChallengeToScurry() { return _PlayMovement.failMovementChallengeToScurry(); }
  function skipMovementChallenge() { return _PlayMovement.skipMovementChallenge(); }
  function recordMovementAction(actionType, fromAccessibleBtn = false, opts = null) { return _PlayMovement.recordMovementAction(actionType, fromAccessibleBtn, opts); }
  function feedMovementHeading(newHeadingDeg) { return _PlayMovement.feedMovementHeading(newHeadingDeg); }

  // =========================================================================
  // 7c. Fairytale Portal Home Base (Escort Rescued Creatures Home + Drift Reset)
  // =========================================================================
  const _mod_PlayPortal = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./play-portal.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.PlayPortal);
  if (!_mod_PlayPortal || typeof _mod_PlayPortal.createPlayPortalController !== 'function') {
    throw new Error('SoundSeekers requires game/play-portal.js to be loaded before game/app.js');
  }
  const _PlayPortal = _mod_PlayPortal.createPlayPortalController({
    CREATURES,
    StoryBank,
    _audioDirector,
    activePlayRadiusM: (...a) => activePlayRadiusM(...a),
    addLog: (...a) => addLog(...a),
    announceSR: (...a) => announceSR(...a),
    get_audioCtx: () => audioRuntime.audioCtx,
    btnPlayAgain,
    chkHomePortal,
    chkRiddlesEnabled,
    chkSrMode,
    clearSchedTimeout,
    get_devSim: () => (typeof devSim !== 'undefined' ? devSim : null),
    directionPhrase,
    directionSysKey,
    distancePhrase,
    distanceSysKey,
    getActiveLevelRules: (...a) => getActiveLevelRules(...a),
    getLevelForScore: (...a) => getLevelForScore(...a),
    getTutorialDoneText: (...a) => getTutorialDoneText(...a),
    haptic: (...a) => haptic(...a),
    hasNativeSpeechVoice: (...a) => hasNativeSpeechVoice(...a),
    get_indoorPdr: () => (typeof indoorPdr !== 'undefined' ? indoorPdr : null),
    isAudioContextUnavailable: (...a) => isAudioContextUnavailable(...a),
    isAudioRecoveryBlocking: (...a) => isAudioRecoveryBlocking(...a),
    isBrowsingMenus: (...a) => isBrowsingMenus(...a),
    isFocusInside: (...a) => isFocusInside(...a),
    isGpsReady: (...a) => isGpsReady(...a),
    isIndoorRoomActive: (...a) => isIndoorRoomActive(...a),
    isPositionConfirmationRequired: (...a) => isPositionConfirmationRequired(...a),
    loadScoreRecord: (...a) => loadScoreRecord(...a),
    nowEpoch,
    nowPerf,
    playCharacterReaction: (...a) => playCharacterReaction(...a),
    playFairytalePortalOpenFanfare: (...a) => playFairytalePortalOpenFanfare(...a),
    playLevelUpFanfare: (...a) => playLevelUpFanfare(...a),
    playPiperClip: (...a) => playPiperClip(...a),
    portalBanner,
    recordPortalDelivery: (...a) => recordPortalDelivery(...a),
    relativeAngleDeg,
    renderCollection: (...a) => renderCollection(...a),
    renderLevelRules: (...a) => renderLevelRules(...a),
    renderUI: (...a) => renderUI(...a),
    restorePlayFocus: (...a) => restorePlayFocus(...a),
    savePrefs: (...a) => savePrefs(...a),
    saveScoreRecord: (...a) => saveScoreRecord(...a),
    schedTimeout,
    schedulePendingTutorialAction: (...a) => schedulePendingTutorialAction(...a),
    scheduleRespawn: (...a) => scheduleRespawn(...a),
    setLabelWithIcon,
    showAudioRecoveryBanner: (...a) => showAudioRecoveryBanner(...a),
    showIntroNextActionCard: (...a) => showIntroNextActionCard(...a),
    spawnParkTargets,
    speakSystem: (...a) => speakSystem(...a),
    state,
    storage,
    syncModalIsolation: (...a) => syncModalIsolation(...a),
    t,
    updateMediaMetadata: (...a) => updateMediaMetadata(...a),
    updateSummaryBox: (...a) => updateSummaryBox(...a),
    victoryCard,
    victoryRule,
    victoryStats,
    victoryTitle
  });
  function isHomePortalActive() { return _PlayPortal.isHomePortalActive(); }
  function getPortalCarryCapacity() { return _PlayPortal.getPortalCarryCapacity(); }
  function portalRadiusM() { return _PlayPortal.portalRadiusM(); }
  function isPortalDeliveryPending() { return _PlayPortal.isPortalDeliveryPending(); }
  function syncHomePortalCheckbox() { return _PlayPortal.syncHomePortalCheckbox(); }
  function advanceWalkGoalRescues(count) { return _PlayPortal.advanceWalkGoalRescues(count); }
  function completePendingEscortsWithoutReturn(opts = {}) { return _PlayPortal.completePendingEscortsWithoutReturn(opts); }
  function releasePortalQueue(respawnIfNeeded = true) { return _PlayPortal.releasePortalQueue(respawnIfNeeded); }
  function playPortalVoice(clipKey, fairytaleMsg, explorerMsg, onDone = null, announce = true) { return _PlayPortal.playPortalVoice(clipKey, fairytaleMsg, explorerMsg, onDone, announce); }
  function buildPortalCarryGuidance(name) { return _PlayPortal.buildPortalCarryGuidance(name); }
  function announcePortalDirection() { return _PlayPortal.announcePortalDirection(); }
  function triggerLevelUp(newLevel, opts = {}) { return _PlayPortal.triggerLevelUp(newLevel, opts); }
  function recordAndAnnounceStoryHomecoming(creatureIds, opts = {}) { return _PlayPortal.recordAndAnnounceStoryHomecoming(creatureIds, opts); }
  function deliverCarriedToPortal(opts = {}) {
    const carriedCount = Array.isArray(state.carriedCreatures) ? state.carriedCreatures.length : 0;
    const delivered = _PlayPortal.deliverCarriedToPortal(opts);
    if (delivered && carriedCount > 0) {
      emitLifecycleEvent('portal_delivered', () => ({ deliveredCount: carriedCount, mode: state.mode, score: state.score, level: state.level }));
    }
    return delivered;
  }

  const _mod_PlayEncounter = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./play-encounter.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.PlayEncounter);
  if (!_mod_PlayEncounter || typeof _mod_PlayEncounter.createPlayEncounterController !== 'function') {
    throw new Error('SoundSeekers requires game/play-encounter.js to be loaded before game/app.js');
  }
  const _PlayEncounter = _mod_PlayEncounter.createPlayEncounterController({
    DEV_SIM_ENABLED,
    EMBEDDED_AUDIO,
    Geo,
    _flowTutorial,
    activePlayRadiusM: (...a) => activePlayRadiusM(...a),
    addLog: (...a) => addLog(...a),
    advanceWalkGoalRescues: (...a) => advanceWalkGoalRescues(...a),
    announcePortalDirection: (...a) => announcePortalDirection(...a),
    announceSR: (...a) => announceSR(...a),
    get_audioCtx: () => audioRuntime.audioCtx,
    buildPortalCarryGuidance: (...a) => buildPortalCarryGuidance(...a),
    buildSpokenOmSummary: (...a) => buildSpokenOmSummary(...a),
    calculateCatchScore: (...a) => calculateCatchScore(...a),
    captureRadius: (...a) => captureRadius(...a),
    checkAudioReadinessForGameplayAction: (...a) => checkAudioReadinessForGameplayAction(...a),
    chkSrMode,
    clearTutorialTimer: (...a) => clearTutorialTimer(...a),
    closeMovementChallenge: (...a) => closeMovementChallenge(...a),
    closeRiddle: (...a) => closeRiddle(...a),
    computeTargetTimeLimit,
    deliverCarriedToPortal: (...a) => deliverCarriedToPortal(...a),
    directionPhrase,
    directionSysKey,
    distancePhrase,
    distanceSysKey,
    getActiveLevelRules: (...a) => getActiveLevelRules(...a),
    getLevelConfig: (...a) => getLevelConfig(...a),
    getLevelForScore: (...a) => getLevelForScore(...a),
    getNearestUnfound: (...a) => getNearestUnfound(...a),
    getPortalCarryCapacity: (...a) => getPortalCarryCapacity(...a),
    getPosRecoveryDesc: (...a) => getPosRecoveryDesc(...a),
    getRiddlePool: (...a) => getRiddlePool(...a),
    getSpreadProtocol: (...a) => getSpreadProtocol(...a),
    getTutorialDoneText: (...a) => getTutorialDoneText(...a),
    haptic: (...a) => haptic(...a),
    hasActiveCustomZone: (...a) => hasActiveCustomZone(...a),
    hasActiveLinearRoute: (...a) => hasActiveLinearRoute(...a),
    isAudioRecoveryBlocking: (...a) => isAudioRecoveryBlocking(...a),
    isGpsReady: (...a) => isGpsReady(...a),
    isHomePortalActive: (...a) => isHomePortalActive(...a),
    isIndoorRoomActive: (...a) => isIndoorRoomActive(...a),
    isOutdoorCircularRadiusActive: (...a) => isOutdoorCircularRadiusActive(...a),
    isPointInsideIndoorPlacementBounds: (...a) => isPointInsideIndoorPlacementBounds(...a),
    isPointSafe: (...a) => isPointSafe(...a),
    isPortalDeliveryPending: (...a) => isPortalDeliveryPending(...a),
    isPositionConfirmationRequired: (...a) => isPositionConfirmationRequired(...a),
    isRiddlesActive: (...a) => isRiddlesActive(...a),
    loadCollection: (...a) => loadCollection(...a),
    nowEpoch,
    nowPerf,
    pickScurryPosition,
    playBeckonChime: (...a) => playBeckonChime(...a),
    playCelebrationFanfare: (...a) => playCelebrationFanfare(...a),
    playCharacterReaction: (...a) => playCharacterReaction(...a),
    playJumpNearChime: (...a) => playJumpNearChime(...a),
    playLevelUpFanfare: (...a) => playLevelUpFanfare(...a),
    playPiperClip: (...a) => playPiperClip(...a),
    playPortalVoice: (...a) => playPortalVoice(...a),
    playScurrySound,
    portalRadiusM,
    rand,
    recordAndAnnounceStoryHomecoming: (...a) => recordAndAnnounceStoryHomecoming(...a),
    recordDiscovery: (...a) => recordDiscovery(...a),
    refreshActiveTimersOnCatch: (...a) => refreshActiveTimersOnCatch(...a),
    relativeAngleDeg,
    renderCollection: (...a) => renderCollection(...a),
    renderUI: (...a) => renderUI(...a),
    savePrefs: (...a) => savePrefs(...a),
    saveScoreRecord: (...a) => saveScoreRecord(...a),
    schedTimeout,
    schedulePendingTutorialAction: (...a) => schedulePendingTutorialAction(...a),
    scheduleRespawn: (...a) => scheduleRespawn(...a),
    setTutorialStep: (...a) => setTutorialStep(...a),
    shouldTriggerMovementChallenge: (...a) => shouldTriggerMovementChallenge(...a),
    showIntroNextActionCard: (...a) => showIntroNextActionCard(...a),
    speakSystem: (...a) => speakSystem(...a),
    startMovementChallenge: (...a) => startMovementChallenge(...a),
    startRiddle: (...a) => startRiddle(...a),
    state,
    storage,
    t,
    tick: (...a) => tick(...a),
    triggerLevelUp: (...a) => triggerLevelUp(...a),
    updateMediaMetadata: (...a) => updateMediaMetadata(...a),
    updateSummaryBox: (...a) => updateSummaryBox(...a),
    set_inBeckonSyncTick: (v) => { sessionRuntime.inBeckonSyncTick = Boolean(v); }
  });
  function interactWithNearest() { return _PlayEncounter.interactWithNearest(); }
  function completeCreatureCatch(target) {
    const wasFound = Boolean(target && target.found);
    const res = _PlayEncounter.completeCreatureCatch(target);
    if (!wasFound && target && target.found) {
      emitLifecycleEvent('creature_caught', () => ({ uid: target.uid || '', creatureId: target.arch ? target.arch.id : '', mode: state.mode, score: state.score, level: state.level }));
    }
    return res;
  }
  function submitRiddleAnswer(choiceIdx) { return _PlayEncounter.submitRiddleAnswer(choiceIdx); }
  function formatLureDist(meters) { return _PlayEncounter.formatLureDist(meters); }
  function beckonNearestCreature(opts = {}) { return _PlayEncounter.beckonNearestCreature(opts); }
  function getActiveNavigationDestination() { return _PlayEncounter.getActiveNavigationDestination(); }
  function announceNearest(opts = {}) { return _PlayEncounter.announceNearest(opts); }
  function getTargetRemainingDeadlineSec(target, rules) { return _PlayEncounter.getTargetRemainingDeadlineSec(target, rules); }

  // =========================================================================
  // 8. Main Update Loop (with Moving Creatures on Medium/Hard + Tutorial)
  // =========================================================================
  const _mod_PlayTick = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./play-tick.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.PlayTick);
  if (!_mod_PlayTick || typeof _mod_PlayTick.createPlayTickController !== 'function') {
    throw new Error('SoundSeekers requires game/play-tick.js to be loaded before game/app.js');
  }
  const _PlayTick = _mod_PlayTick.createPlayTickController({
    $,
    AudioWorld,
    EMBEDDED_AUDIO,
    GpsNav,
    HeadShadowPanner,
    _audioDirector,
    activePlayRadiusM: (...a) => activePlayRadiusM(...a),
    addLog: (...a) => addLog(...a),
    get_audioCtx: () => audioRuntime.audioCtx,
    btnAnnounce,
    btnStart,
    captureRadius: (...a) => captureRadius(...a),
    cardinalFromDeg,
    chkAmbientBreeze,
    chkAutoAnnounce,
    chkFocusDuck,
    chkFocusSparkle,
    chkHeadShadow,
    chkHomeAnchor,
    chkSpeech,
    chkSrMode,
    clearPendingTutorialAction: (...a) => clearPendingTutorialAction(...a),
    clearTargets: (...a) => clearTargets(...a),
    closeMovementChallenge: (...a) => closeMovementChallenge(...a),
    creatureWanderSpeed: (...a) => creatureWanderSpeed(...a),
    deliverCarriedToPortal: (...a) => deliverCarriedToPortal(...a),
    directionPhrase,
    directionSysKey,
    dismissLevelBanner: (...a) => dismissLevelBanner(...a),
    distancePhrase,
    distanceSysKey,
    enterIndoorNoValidPlacementRecovery: (...a) => enterIndoorNoValidPlacementRecovery(...a),
    getActiveLevelRules: (...a) => getActiveLevelRules(...a),
    getActiveNavigationDestination: (...a) => getActiveNavigationDestination(...a),
    getCreatureSfxBuffer: (...a) => getCreatureSfxBuffer(...a),
    getCurrentAdventureObjectiveReminder: (...a) => getCurrentAdventureObjectiveReminder(...a),
    getNearestUnfound: (...a) => getNearestUnfound(...a),
    getOutdoorSpawnRange: (...a) => getOutdoorSpawnRange(...a),
    getSpreadProtocol: (...a) => getSpreadProtocol(...a),
    getTargetRemainingDeadlineSec: (...a) => getTargetRemainingDeadlineSec(...a),
    get_gpsRecoveryAnnounceSeq: () => sensorRuntime.gpsRecoveryAnnounceSeq,
    set_gpsRecoveryAnnounceSeq: (v) => { sensorRuntime.gpsRecoveryAnnounceSeq = v; return v; },
    handleCreatureEscape: (...a) => handleCreatureEscape(...a),
    haptic: (...a) => haptic(...a),
    hasActiveCustomZone: (...a) => hasActiveCustomZone(...a),
    hasActiveLinearRoute: (...a) => hasActiveLinearRoute(...a),
    get_homePanner: () => audioRuntime.homePanner,
    get_inBeckonSyncTick: () => sessionRuntime.inBeckonSyncTick,
    get_indoorDriftLeash: () => (typeof indoorDriftLeash !== 'undefined' ? indoorDriftLeash : null),
    get_indoorPdr: () => (typeof indoorPdr !== 'undefined' ? indoorPdr : null),
    get_indoorTracker: () => (typeof indoorTracker !== 'undefined' ? indoorTracker : null),
    isAudioRecoveryBlocking: (...a) => isAudioRecoveryBlocking(...a),
    isBrowsingMenus: (...a) => isBrowsingMenus(...a),
    isGpsReady: (...a) => isGpsReady(...a),
    isHomePortalActive: (...a) => isHomePortalActive(...a),
    isIndoorMovementAllowed: (...a) => isIndoorMovementAllowed(...a),
    isIndoorRoomActive: (...a) => isIndoorRoomActive(...a),
    isOutdoorCircularRadiusActive: (...a) => isOutdoorCircularRadiusActive(...a),
    isPointInsideIndoorPlacementBounds: (...a) => isPointInsideIndoorPlacementBounds(...a),
    isPointSafe: (...a) => isPointSafe(...a),
    isPortalDeliveryPending: (...a) => isPortalDeliveryPending(...a),
    isPositionConfirmationRequired: (...a) => isPositionConfirmationRequired(...a),
    isVoiceSpeaking: (...a) => isVoiceSpeaking(...a),
    get_lastSensorStatusAt: () => sensorRuntime.lastSensorStatusAt,
    normalizeDeg,
    nowPerf,
    pickOutdoorPosition,
    playAlignmentChime,
    playAmbientBreezePulse,
    playBoundaryRustle,
    playCallHomeBeacon,
    playCharacterReaction: (...a) => playCharacterReaction(...a),
    playCreatureSfx: (...a) => playCreatureSfx(...a),
    playFairytalePortalBeacon,
    playHomeBrookPulse,
    playLinearEndChime,
    playLinearTurnAheadChime,
    playNearExcitementChirp,
    playPortalVoice: (...a) => playPortalVoice(...a),
    playRespawnChime,
    playTimerTick,
    portalRadiusM,
    presentPositionConfirmationUI: (...a) => presentPositionConfirmationUI(...a),
    rand,
    reconcileIndoorTargetsAfterConfigChange: (...a) => reconcileIndoorTargetsAfterConfigChange(...a),
    recordDiag: (...a) => recordDiag(...a),
    relativeAngleDeg,
    renderUI: (...a) => renderUI(...a),
    get_reverbBus: () => audioRuntime.reverbBus,
    safeResumeAudioContext: (...a) => safeResumeAudioContext(...a),
    setLabelWithIcon,
    setTextIfChanged,
    setTutorialStep: (...a) => setTutorialStep(...a),
    get_sfxBus: () => audioRuntime.sfxBus,
    get_sfxLoadInFlight: () => audioRuntime.sfxLoadInFlight,
    showAudioRecoveryBanner: (...a) => showAudioRecoveryBanner(...a),
    silenceDirectionalAudioForGpsLoss: (...a) => silenceDirectionalAudioForGpsLoss(...a),
    spawnParkTargets,
    spawnSingleCreature,
    speakSystem: (...a) => speakSystem(...a),
    state,
    stopTickLoop: (...a) => stopTickLoop(...a),
    syncIndoorTrackerToState: (...a) => syncIndoorTrackerToState(...a),
    syncSessionControlRow: (...a) => syncSessionControlRow(...a),
    t,
    updateContinuousSpeechDucking: (...a) => updateContinuousSpeechDucking(...a),
    updateGpsStatusUI: (...a) => updateGpsStatusUI(...a),
    updateMediaMetadata: (...a) => updateMediaMetadata(...a),
    voice,
    get_voiceBus: () => audioRuntime.voiceBus,
    set_lastSensorStatusAt: (v) => { sensorRuntime.lastSensorStatusAt = v; }
  });
  function getRemainingIndoorClearanceM() { return _PlayTick.getRemainingIndoorClearanceM(); }
  function evaluateAndAnnounceBoundary(now, activeR) { return _PlayTick.evaluateAndAnnounceBoundary(now, activeR); }
  function tick() { return _PlayTick.tick(); }
  function updateIndoorSensorStatus(force = false) { return _PlayTick.updateIndoorSensorStatus(force); }

  // =========================================================================
  // 9. UI & Radar Rendering
  // =========================================================================
  // HELP_CONTENT loaded from game/i18n.js

  const _mod_UiLanguage = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./ui-language.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.UiLanguage);
  if (!_mod_UiLanguage || typeof _mod_UiLanguage.createUiLanguageController !== 'function') {
    throw new Error('SoundSeekers requires game/ui-language.js to be loaded before game/app.js');
  }
  const _uiLanguage = _mod_UiLanguage.createUiLanguageController({
    $, state, t, HELP_CONTENT,
    betaReportNoteInput, btnAddSafeSpot, btnAnnounce, btnBeckon, btnBetaSendReport,
    btnCalibrateHeading, btnCalibrateHeadingIndoor, btnCallHome, btnCheckUpdate,
    btnCleanUpdate, btnClearSafeSpots, btnCloseQuickSettings,
    btnCloseQuickSettingsBottom, btnCopyDiag, btnCopyOm, btnCviAction, btnCviHint,
    btnCviPause, btnDeliverPortal, btnDropHere, btnExportOm, btnFairytaleChorus,
    btnFetchOsm, btnHomeCheckInPlay, btnIndoorMode, btnIndoorStartCenter, btnMode,
    btnMovementPause, btnMovementSkip, btnMovementStep, btnOpenIndoorQuick,
    btnOpenOutdoorQuick, btnOutdoorImportApply, btnOutdoorImportCancel,
    btnOutdoorRecenter, btnPlayAgain, btnRadarPeek, btnRecenterHome,
    btnRepeatMovement, btnRepeatRiddle, btnRepeatTutorial, btnResetCenterNow,
    btnResetScore, btnRespawn, btnRiddlePause, btnSaveRoute, btnSendReport,
    btnShareBannerClose, btnShareBannerOutdoor, btnSimMode, btnSkipTutorial,
    btnSpeakOm, btnStart, btnTestAudio, btnToggleRadarEdit, btnVictoryCollection,
    bugReportNoteInput, chkSrMode, homeLangSelect, indoorBoundaryBanner,
    indoorBoundaryTitle, indoorCatchSlider, indoorCatchVal, indoorRadiusSlider,
    indoorRadiusVal, introNextActionCard, introNextDesc, introNextTitle,
    jumpLureSlider, jumpLureVal, langSelect, movementTitle, osmPresetSelect,
    outdoorImportInput, radiusSlider, riddleTitle, routeNameInput,
    safeSpotNameInput, safeSpotRadiusSlider, safeSpotRadiusVal, spawnMaxInput,
    spawnMinInput, startPromptIndoorRadius, startPromptOutdoorRadius,
    strideSlider, strideVal, tabCollection, tabPlay, tabSettings,
    tutorialStepBadge, tutorialText, tutorialTitle, victoryRule, victoryTitle,
    volSlider,
    applyDisplayVisibility: (...a) => applyDisplayVisibility(...a),
    clearTtsBuffers: (...a) => clearTtsBuffers(...a),
    formatLureDist: (...a) => formatLureDist(...a),
    getActiveLevelRules: (...a) => getActiveLevelRules(...a),
    getCreatureById: (...a) => getCreatureById(...a),
    getPosRecoveryDesc: (...a) => getPosRecoveryDesc(...a),
    getTutorialStepText: (...a) => getTutorialStepText(...a),
    isBrowsingMenus: (...a) => isBrowsingMenus(...a),
    playActiveMovementAudio: (...a) => playActiveMovementAudio(...a),
    pruneInactiveWebAudioLangs: (...a) => pruneInactiveWebAudioLangs(...a),
    refreshActiveRiddleLocale: (...a) => refreshActiveRiddleLocale(...a),
    renderCollection: (...a) => renderCollection(...a),
    renderCustomZoneUI: (...a) => renderCustomZoneUI(...a),
    renderLevelRules: (...a) => renderLevelRules(...a),
    renderLinearRouteUI: (...a) => renderLinearRouteUI(...a),
    renderMovementCard: (...a) => renderMovementCard(...a),
    renderRoutes: (...a) => renderRoutes(...a),
    renderSafeSpots: (...a) => renderSafeSpots(...a),
    renderUI: (...a) => renderUI(...a),
    setAttrIfChanged, setLabelWithIcon, setTextIfChanged, setValIfChanged,
    stripTrailingIcon,
    syncHomePortalCheckbox: (...a) => syncHomePortalCheckbox(...a),
    syncIndoorRoomUI: (...a) => syncIndoorRoomUI(...a),
    syncLearningLabels: (...a) => syncLearningLabels(...a),
    syncModalIsolation: (...a) => syncModalIsolation(...a),
    syncOutdoorModeUI: (...a) => syncOutdoorModeUI(...a),
    syncQuickDrawerMode: (...a) => syncQuickDrawerMode(...a),
    syncStartPromptCard: (...a) => syncStartPromptCard(...a),
    syncStoryPlayerLocale: (...a) => syncStoryPlayerLocale(...a),
    syncStrideCalUI: (...a) => syncStrideCalUI(...a),
    syncWelcomeCard: (...a) => syncWelcomeCard(...a),
    tutorialTotalSteps: (...a) => tutorialTotalSteps(...a),
    updateAgeProfileSummary: (...a) => updateAgeProfileSummary(...a),
    updateBetaBannerLabel: (...a) => updateBetaBannerLabel(...a),
    updateIndoorSensorStatus: (...a) => updateIndoorSensorStatus(...a),
    updateMediaMetadata: (...a) => updateMediaMetadata(...a),
    updateOsmStatusUI: (...a) => updateOsmStatusUI(...a),
    updateSummaryBox: (...a) => updateSummaryBox(...a)
  });
  const { applyLanguage, syncSliderAria } = _uiLanguage;

  function renderUI(nearestOverride, force = true) {
    return _uiHud.renderUI(nearestOverride, force);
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
  const _mod_PlayControls = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./play-controls.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.PlayControls);
  if (!_mod_PlayControls || typeof _mod_PlayControls.createPlayControlsController !== 'function') {
    throw new Error('SoundSeekers requires game/play-controls.js to be loaded before game/app.js');
  }
  const _PlayControls = _mod_PlayControls.createPlayControlsController({
    $,
    GpsNav,
    Llearn: (...a) => Llearn(...a),
    _audioDirector,
    activeSynthUtterances,
    announceNearest: (...a) => announceNearest(...a),
    attemptAudioRecovery: (...a) => attemptAudioRecovery(...a),
    get_audioCtx: () => audioRuntime.audioCtx,
    btnAnnounce,
    btnIntroNextHunt,
    btnIntroOpenCollection,
    btnStart,
    cancelIndoorRoomMapping: (...a) => cancelIndoorRoomMapping(...a),
    cancelStrideCalibration: (...a) => cancelStrideCalibration(...a),
    captureCurrentIndoorReference: (...a) => captureCurrentIndoorReference(...a),
    chkSpeech,
    chkSrMode,
    clearMovementHintTimer: (...a) => clearMovementHintTimer(...a),
    clearPendingTutorialAction: (...a) => clearPendingTutorialAction(...a),
    clearTargets: (...a) => clearTargets(...a),
    clearTestAudioTimers: (...a) => clearTestAudioTimers(...a),
    closeMovementChallenge: (...a) => closeMovementChallenge(...a),
    closeRiddle: (...a) => closeRiddle(...a),
    get_devSim: () => (typeof devSim !== 'undefined' ? devSim : null),
    directionPhrase,
    directionSysKey,
    ensureAudioRunning: (...a) => ensureAudioRunning(...a),
    finalizeCustomZoneHome: (...a) => finalizeCustomZoneHome(...a),
    flushPendingTutorialActionIfReady: (...a) => flushPendingTutorialActionIfReady(...a),
    focusSafely: (...a) => focusSafely(...a),
    getCurrentAdventureObjectiveReminder: (...a) => getCurrentAdventureObjectiveReminder(...a),
    getStallHintId: (...a) => getStallHintId(...a),
    hasNativeSpeechVoice: (...a) => hasNativeSpeechVoice(...a),
    hideAudioRecoveryBanner: (...a) => hideAudioRecoveryBanner(...a),
    highlightRiddleChoice: (...a) => highlightRiddleChoice(...a),
    get_indoorPdr: () => (typeof indoorPdr !== 'undefined' ? indoorPdr : null),
    get_indoorTracker: () => (typeof indoorTracker !== 'undefined' ? indoorTracker : null),
    initAudio: (...a) => initAudio(...a),
    interactWithNearest: (...a) => interactWithNearest(...a),
    introNextActionCard,
    introNextDesc,
    introNextTitle,
    isAudioContextUnavailable: (...a) => isAudioContextUnavailable(...a),
    isBrowsingMenus: (...a) => isBrowsingMenus(...a),
    isFocusInside: (...a) => isFocusInside(...a),
    isGpsReady: (...a) => isGpsReady(...a),
    isIndoorRoomRecording: (...a) => isIndoorRoomRecording(...a),
    isOutdoorRecordingActive: (...a) => isOutdoorRecordingActive(...a),
    isPositionConfirmationRequired: (...a) => isPositionConfirmationRequired(...a),
    loadEmbeddedSfx: (...a) => loadEmbeddedSfx(...a),
    markCustomZoneCorner: (...a) => markCustomZoneCorner(...a),
    markLinearRoutePoint: (...a) => markLinearRoutePoint(...a),
    normalizeDeg,
    nowPerf,
    openStartPrompt: (...a) => openStartPrompt(...a),
    pausePracticeSession: (...a) => pausePracticeSession(...a),
    pauseStoryPlayer: (...a) => pauseStoryPlayer(...a),
    playActiveMovementAudio: (...a) => playActiveMovementAudio(...a),
    playActiveRiddleAudio: (...a) => playActiveRiddleAudio(...a),
    playCompassTick,
    playFootstepSound,
    playHeadsetAck,
    playMovementHintClip: (...a) => playMovementHintClip(...a),
    playSysClipQueue: (...a) => playSysClipQueue(...a),
    get_practiceState: () => (typeof practiceState !== 'undefined' ? practiceState : null),
    presentPositionConfirmationUI: (...a) => presentPositionConfirmationUI(...a),
    rearmIndoorSensorWatchdog: (...a) => rearmIndoorSensorWatchdog(...a),
    recordMovementAction: (...a) => recordMovementAction(...a),
    recordPlayerMovement: (...a) => recordPlayerMovement(...a),
    relativeAngleDeg,
    releasePortalQueue: (...a) => releasePortalQueue(...a),
    renderMovementCard: (...a) => renderMovementCard(...a),
    renderUI: (...a) => renderUI(...a),
    resetIndoorSensorWatchdog: (...a) => resetIndoorSensorWatchdog(...a),
    restorePlayFocus: (...a) => restorePlayFocus(...a),
    resumeIndoorMotion: (...a) => resumeIndoorMotion(...a),
    safeResumeAudioContext: (...a) => safeResumeAudioContext(...a),
    scheduleMovementHintTimer: (...a) => scheduleMovementHintTimer(...a),
    sessionControlRowWrap,
    setGameRunning: (...a) => setGameRunning(...a),
    setLabelWithIcon,
    setTextIfChanged,
    showAudioRecoveryBanner: (...a) => showAudioRecoveryBanner(...a),
    simStepMeters,
    spawnParkTargets,
    speakSystem: (...a) => speakSystem(...a),
    startPromptCard,
    startTickLoop: (...a) => startTickLoop(...a),
    state,
    stopAllTargetSfxSources: (...a) => stopAllTargetSfxSources(...a),
    stopAllVoice: (...a) => stopAllVoice(...a),
    stopFairytaleChorus: (...a) => stopFairytaleChorus(...a),
    stopTickLoop: (...a) => stopTickLoop(...a),
    get_storyState: () => (typeof storyState !== 'undefined' ? storyState : null),
    stripTrailingIcon,
    submitRiddleAnswer: (...a) => submitRiddleAnswer(...a),
    syncIndoorTrackerToState: (...a) => syncIndoorTrackerToState(...a),
    syncModalIsolation: (...a) => syncModalIsolation(...a),
    syncPositionRecoveryUI: (...a) => syncPositionRecoveryUI(...a),
    t,
    tick: (...a) => tick(...a),
    trackSynthUtterance,
    tutorialCard,
    tutorialStartedFromPausedSession: sessionRuntime.tutorialStartedFromPausedSession,
    updateContinuousSpeechDucking: (...a) => updateContinuousSpeechDucking(...a),
    validateIndoorCalibration: (...a) => validateIndoorCalibration(...a),
    victoryCard,
    voice,
    set_sfxLoadPromise: (v) => { audioRuntime.sfxLoadPromise = v; return v; }
  });
  function dismissLevelBanner() { return _PlayControls.dismissLevelBanner(); }
  function moveSim(dirSign) { return _PlayControls.moveSim(dirSign); }
  function turnSim(deltaDeg) { return _PlayControls.turnSim(deltaDeg); }
  function calibrateHeadingForward() { return _PlayControls.calibrateHeadingForward(); }
  function toggleCallHome() { return _PlayControls.toggleCallHome(); }
  function syncMediaSessionHandlers(forceClear = false) { return _PlayControls.syncMediaSessionHandlers(forceClear); }
  function reassertMediaAnchor() { return _PlayControls.reassertMediaAnchor(); }
  function startMediaAnchor() { return _PlayControls.startMediaAnchor(); }
  function stopMediaAnchor(keepHandlers = false) { return _PlayControls.stopMediaAnchor(keepHandlers); }
  function updateMediaMetadata(force = false) { return _PlayControls.updateMediaMetadata(force); }
  function speakSingleRiddleChoice(riddle, selIdx) { return _PlayControls.speakSingleRiddleChoice(riddle, selIdx); }
  function handleHeadsetAction(gesture, sourceAction = 'media') { return _PlayControls.handleHeadsetAction(gesture, sourceAction); }
  async function requestWakeLock() { return _PlayControls.requestWakeLock(); }
  async function releaseWakeLock() { return _PlayControls.releaseWakeLock(); }
  function recoverForegroundSession(ev) { return _PlayControls.recoverForegroundSession(ev); }
  function showIntroNextActionCard(creatureName) { return _PlayControls.showIntroNextActionCard(creatureName); }
  function hideIntroNextActionCard() { return _PlayControls.hideIntroNextActionCard(); }
  function syncSessionControlRow() { return _PlayControls.syncSessionControlRow(); }
  function restartCurrentHunt(fromGesture = false) { return _PlayControls.restartCurrentHunt(fromGesture); }
  function exitCurrentHunt() { return _PlayControls.exitCurrentHunt(); }
  document.addEventListener('visibilitychange', recoverForegroundSession);
  window.addEventListener('focus', recoverForegroundSession);
  window.addEventListener('pageshow', recoverForegroundSession);
  window.addEventListener('pagehide', recoverForegroundSession);

  const _mod_PlaySensors = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./play-sensors.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.PlaySensors);
  if (!_mod_PlaySensors || typeof _mod_PlaySensors.createPlaySensorsController !== 'function') {
    throw new Error('SoundSeekers requires game/play-sensors.js to be loaded before game/app.js');
  }
  const _PlaySensors = _mod_PlaySensors.createPlaySensorsController({
    DEV_SIM_ENABLED,
    PdrMotion,
    activePlayRadiusM: (...a) => activePlayRadiusM(...a),
    beckonNearestCreature: (...a) => beckonNearestCreature(...a),
    captureCurrentIndoorReference: (...a) => captureCurrentIndoorReference(...a),
    chkShakeGreet,
    get_devSim: () => (typeof devSim !== 'undefined' ? devSim : null),
    dismissLevelBanner: (...a) => dismissLevelBanner(...a),
    evaluateAndAnnounceBoundary: (...a) => evaluateAndAnnounceBoundary(...a),
    feedMovementHeading: (...a) => feedMovementHeading(...a),
    handleDeviceMotionEvent,
    handleOrientation,
    hasUnobservedMotionSample: (...a) => hasUnobservedMotionSample(...a),
    get_indoorDriftLeash: () => (typeof indoorDriftLeash !== 'undefined' ? indoorDriftLeash : null),
    get_indoorPdr: () => (typeof indoorPdr !== 'undefined' ? indoorPdr : null),
    get_indoorTracker: () => (typeof indoorTracker !== 'undefined' ? indoorTracker : null),
    interactWithNearest: (...a) => interactWithNearest(...a),
    isBrowsingMenus: (...a) => isBrowsingMenus(...a),
    isIndoorMovementAllowed: (...a) => isIndoorMovementAllowed(...a),
    isIndoorRoomActive: (...a) => isIndoorRoomActive(...a),
    isIndoorRoomRecording: (...a) => isIndoorRoomRecording(...a),
    isPortalDeliveryPending: (...a) => isPortalDeliveryPending(...a),
    get_lastTiltAlpha: () => sensorRuntime.lastTiltAlpha,
    get_lastTiltBeta: () => sensorRuntime.lastTiltBeta,
    get_lastTiltGamma: () => sensorRuntime.lastTiltGamma,
    get_lastTiltHeading: () => sensorRuntime.lastTiltHeading,
    get_lastTiltScreen: () => sensorRuntime.lastTiltScreen,
    get_motionEventCount: () => sensorRuntime.motionEventCount,
    normalizeDeg,
    nowPerf,
    get_outdoorPdr: () => (typeof outdoorPdr !== 'undefined' ? outdoorPdr : null),
    playFootstepSound,
    playIndoorJumpFallbackChime: (...a) => playIndoorJumpFallbackChime(...a),
    get_practiceState: () => (typeof practiceState !== 'undefined' ? practiceState : null),
    recordDiag: (...a) => recordDiag(...a),
    recordIndoorMotionGap: (...a) => recordIndoorMotionGap(...a),
    recordMovementAction: (...a) => recordMovementAction(...a),
    recordPlayerMovement: (...a) => recordPlayerMovement(...a),
    smoothHeading,
    state,
    syncIndoorRoomUI: (...a) => syncIndoorRoomUI(...a),
    syncIndoorTrackerToState: (...a) => syncIndoorTrackerToState(...a),
    syncStrideCalUI: (...a) => syncStrideCalUI(...a),
    tick: (...a) => tick(...a),
    updatePracticeSession: (...a) => updatePracticeSession(...a),
    set_motionEventCount: (v) => { sensorRuntime.motionEventCount = v; return v; },
    set_lastTiltAlpha: (v) => { sensorRuntime.lastTiltAlpha = v; return v; },
    set_lastTiltBeta: (v) => { sensorRuntime.lastTiltBeta = v; return v; },
    set_lastTiltGamma: (v) => { sensorRuntime.lastTiltGamma = v; return v; },
    set_lastTiltScreen: (v) => { sensorRuntime.lastTiltScreen = v; return v; },
    set_lastTiltHeading: (v) => { sensorRuntime.lastTiltHeading = v; return v; }
  });
  async function requestMotionPermissions() { return _PlaySensors.requestMotionPermissions(); }
  function attachIndoorOrientationListeners() { return _PlaySensors.attachIndoorOrientationListeners(); }
  function isPracticeHeadingSession() { return _PlaySensors.isPracticeHeadingSession(); }
  function getActiveSessionHeading() { return _PlaySensors.getActiveSessionHeading(); }
  function setActiveSessionHeading(deg) { return _PlaySensors.setActiveSessionHeading(deg); }
  function getCachedTiltHeading(alpha, beta, gamma, screenAngle) { return _PlaySensors.getCachedTiltHeading(alpha, beta, gamma, screenAngle); }
  function handleOrientation(ev) { return _PlaySensors.handleOrientation(ev); }
  function detectGravityPolaritySign() { return _PlaySensors.detectGravityPolaritySign(); }
  function handleDeviceMotionEvent(ev) { return _PlaySensors.handleDeviceMotionEvent(ev); }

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

  const GPS_THRESHOLDS = _outdoorSessionEngine.GPS_THRESHOLDS;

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

  function getGpsReadinessState(opts = {}) { return _outdoorSessionEngine.getGpsReadinessState(state, nowPerf(), opts); }

  function isGpsReady() {
    return getGpsReadinessState({ forRecording: false }).ready;
  }

  function clearActiveGpsWatch() {
    sensorRuntime.gpsSessionSeq++;
    sensorRuntime.gpsRecoveryAnnounceSeq++;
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
        try { navigator.geolocation.clearWatch(state.gpsWatchId); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      }
      devSim.geoWatchSuccess = null;
      devSim.geoWatchError = null;
      state.gpsWatchId = null;
      state.gpsWatchIsSim = false;
    }
  }

  function validateIndoorCalibration() { return _calEngine.validateIndoorCalibration(state); }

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

  function getCurrentIndoorRoomGeometry() { return _indoorSessionEngine.getCurrentIndoorRoomGeometry(state); }
  function captureCurrentIndoorReference() { return _indoorSessionEngine.captureIndoorReference(state); }

  function syncIndoorTrackerToState() {
    if (!indoorTracker) return null;
    const snap = indoorTracker.getSnapshot();
    state.indoorTrackingConfidence = snap.confidence;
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

  const suspendedMotionMonitor = _indoorSessionEngine.suspendedMotionMonitor;
  function resetSuspendedMotionMonitor() { return _indoorSessionEngine.resetSuspendedMotionMonitor(); }
  function resetIndoorSensorWatchdog(now = nowPerf()) {
    _indoorSessionEngine.resetSuspendedMotionMonitor();
    const patch = _indoorSessionEngineMod.buildWatchdogResetPatch(now);
    state.indoorSensorWatchdogAnchorAt = patch.indoorSensorWatchdogAnchorAt;
    state.lastMotionEventAt = patch.lastMotionEventAt;
    state.lastOrientationPacketAt = patch.lastOrientationPacketAt;
    state.lastGyroValidAt = patch.lastGyroValidAt;
    state.lastLeashHeadingDeg = patch.lastLeashHeadingDeg;
    if (Array.isArray(state.indoorSensorGapWindow)) state.indoorSensorGapWindow.length = 0;
    else state.indoorSensorGapWindow = patch.indoorSensorGapWindow;
    return patch;
  }
  function rearmIndoorSensorWatchdog(now = nowPerf()) {
    _indoorSessionEngine.resetSuspendedMotionMonitor();
    const patch = _indoorSessionEngineMod.buildWatchdogRearmPatch(now);
    state.indoorSensorWatchdogAnchorAt = patch.indoorSensorWatchdogAnchorAt;
    if (Array.isArray(state.indoorSensorGapWindow)) state.indoorSensorGapWindow.length = 0;
    else state.indoorSensorGapWindow = patch.indoorSensorGapWindow;
    return patch;
  }
  function recordIndoorMotionGap(now, prevAt) {
    const entry = _indoorSessionEngineMod.evaluateMotionGap(state.indoorSensorWatchdogAnchorAt, now, prevAt);
    if (entry) {
      if (!Array.isArray(state.indoorSensorGapWindow)) state.indoorSensorGapWindow = [];
      state.indoorSensorGapWindow.push(entry);
      if (state.indoorSensorGapWindow.length > _indoorSessionEngineMod.MAX_GAP_WINDOW_SIZE) state.indoorSensorGapWindow.shift();
    }
    return entry;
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
          try { tg._activeSfxSource.stop(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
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
    emitLifecycleEvent('position_recovery', () => ({ reason, mode: state.mode, silent: Boolean(opts && opts.silent) }));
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

  function showAudioRecoveryBanner(opts = {}) { return _audioRecovery.showAudioRecoveryBanner(opts); }
  function hideAudioRecoveryBanner() { return _audioRecovery.hideAudioRecoveryBanner(); }


  const _mod_PlayModes = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./play-modes.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.PlayModes);
  if (!_mod_PlayModes || typeof _mod_PlayModes.createPlayModesController !== 'function') {
    throw new Error('SoundSeekers requires game/play-modes.js to be loaded before game/app.js');
  }
  const _PlayModes = _mod_PlayModes.createPlayModesController({
    DEV_SIM_ENABLED,
    EMBEDDED_AUDIO,
    GPS_THRESHOLDS,
    Geo,
    GpsNav,
    OSM_PRESETS,
    addLog: (...a) => addLog(...a),
    applyDisplayVisibility: (...a) => applyDisplayVisibility(...a),
    applyLanguage: (...a) => applyLanguage(...a),
    applyOfflinePresetPaths: (...a) => applyOfflinePresetPaths(...a),
    applyOsmDataToState: (...a) => applyOsmDataToState(...a),
    attachIndoorOrientationListeners: (...a) => attachIndoorOrientationListeners(...a),
    get_audioCtx: () => audioRuntime.audioCtx,
    btnAnnounce,
    btnStart,
    cancelIndoorRoomMapping: (...a) => cancelIndoorRoomMapping(...a),
    cancelStrideCalibration: (...a) => cancelStrideCalibration(...a),
    captureCurrentIndoorReference: (...a) => captureCurrentIndoorReference(...a),
    chkSpeech,
    chkSrMode,
    clearActiveGpsWatch: (...a) => clearActiveGpsWatch(...a),
    clearOsmMapData: (...a) => clearOsmMapData(...a),
    clearTargets: (...a) => clearTargets(...a),
    closeSettings: (...a) => closeSettings(...a),
    closeStartPrompt: (...a) => closeStartPrompt(...a),
    get_devSim: () => (typeof devSim !== 'undefined' ? devSim : null),
    dismissLevelBanner: (...a) => dismissLevelBanner(...a),
    endTutorial: (...a) => endTutorial(...a),
    ensureAudioRunning: (...a) => ensureAudioRunning(...a),
    feedLinearRouteGpsPoint: (...a) => feedLinearRouteGpsPoint(...a),
    fetchOsmMapForOrigin: (...a) => fetchOsmMapForOrigin(...a),
    getCreatureById: (...a) => getCreatureById(...a),
    getCurrentAdventureObjectiveReminder: (...a) => getCurrentAdventureObjectiveReminder(...a),
    getCurrentIndoorRoomGeometry: (...a) => getCurrentIndoorRoomGeometry(...a),
    getOfflinePresetMap: (...a) => getOfflinePresetMap(...a),
    get_gpsRecoveryAnnounceSeq: () => sensorRuntime.gpsRecoveryAnnounceSeq,
    get_gpsSessionSeq: () => sensorRuntime.gpsSessionSeq,
    handleDeviceMotionEvent,
    handleOrientation,
    haptic,
    hideAudioRecoveryBanner: (...a) => hideAudioRecoveryBanner(...a),
    hideIntroNextActionCard: (...a) => hideIntroNextActionCard(...a),
    indoorBoundaryBanner,
    get_indoorDriftLeash: () => (typeof indoorDriftLeash !== 'undefined' ? indoorDriftLeash : null),
    get_indoorPdr: () => (typeof indoorPdr !== 'undefined' ? indoorPdr : null),
    get_indoorStartSuperseded: () => sensorRuntime.indoorStartSuperseded,
    get_indoorTracker: () => (typeof indoorTracker !== 'undefined' ? indoorTracker : null),
    initAudio: (...a) => initAudio(...a),
    invalidatePendingOsmFetches: (...a) => invalidatePendingOsmFetches(...a),
    isAudioRecoveryBlocking: (...a) => isAudioRecoveryBlocking(...a),
    isBrowsingMenus: (...a) => isBrowsingMenus(...a),
    isEligibleForIntroHunt: (...a) => isEligibleForIntroHunt(...a),
    isGpsReady: (...a) => isGpsReady(...a),
    isIndoorRoomActive: (...a) => isIndoorRoomActive(...a),
    isOutdoorRecordingActive: (...a) => isOutdoorRecordingActive(...a),
    isPositionConfirmationRequired: (...a) => isPositionConfirmationRequired(...a),
    nowEpoch,
    nowPerf,
    openStartPrompt: (...a) => openStartPrompt(...a),
    osmModeSelect,
    osmPresetSelect,
    get_outdoorPdr: () => (typeof outdoorPdr !== 'undefined' ? outdoorPdr : null),
    playZoneLoopClosePing: (...a) => playZoneLoopClosePing(...a),
    presentPositionConfirmationUI: (...a) => presentPositionConfirmationUI(...a),
    reassertMediaAnchor: (...a) => reassertMediaAnchor(...a),
    recordDiag: (...a) => recordDiag(...a),
    recordPlayerMovement: (...a) => recordPlayerMovement(...a),
    releasePortalQueue: (...a) => releasePortalQueue(...a),
    renderLinearRouteUI: (...a) => renderLinearRouteUI(...a),
    renderUI: (...a) => renderUI(...a),
    reprojectActiveCustomZone: (...a) => reprojectActiveCustomZone(...a),
    reprojectActiveLinearRoute: (...a) => reprojectActiveLinearRoute(...a),
    requestMotionPermissions: (...a) => requestMotionPermissions(...a),
    requestWakeLock: (...a) => requestWakeLock(...a),
    resetCustomZoneDraft: (...a) => resetCustomZoneDraft(...a),
    resetIndoorSensorWatchdog: (...a) => resetIndoorSensorWatchdog(...a),
    resetLinearRouteDraft: (...a) => resetLinearRouteDraft(...a),
    savePrefs: (...a) => savePrefs(...a),
    setLabelWithIcon,
    setQuickDrawerOpen: (...a) => setQuickDrawerOpen(...a),
    setValIfChanged,
    showAudioRecoveryBanner: (...a) => showAudioRecoveryBanner(...a),
    silenceDirectionalAudioForGpsLoss: (...a) => silenceDirectionalAudioForGpsLoss(...a),
    simControls,
    spawnParkTargets,
    speakSystem: (...a) => speakSystem(...a),
    startMediaAnchor: (...a) => startMediaAnchor(...a),
    startPromptCard,
    startTickLoop: (...a) => startTickLoop(...a),
    state,
    stopTickLoop: (...a) => stopTickLoop(...a),
    switchTab: (...a) => switchTab(...a),
    syncPositionRecoveryUI: (...a) => syncPositionRecoveryUI(...a),
    syncSessionControlRow: (...a) => syncSessionControlRow(...a),
    t,
    tick: (...a) => tick(...a),
    translateOsmLocalData: (...a) => translateOsmLocalData(...a),
    updateContinuousSpeechDucking: (...a) => updateContinuousSpeechDucking(...a),
    updateGpsStatusUI: (...a) => updateGpsStatusUI(...a),
    updateOsmStatusUI: (...a) => updateOsmStatusUI(...a),
    validateIndoorCalibration: (...a) => validateIndoorCalibration(...a),
    get_voiceBus: () => audioRuntime.voiceBus,
    set_indoorStartSuperseded: (v) => { sensorRuntime.indoorStartSuperseded = v; return v; },
    set_gpsSessionSeq: (v) => { sensorRuntime.gpsSessionSeq = v; return v; },
    set_gpsRecoveryAnnounceSeq: (v) => { sensorRuntime.gpsRecoveryAnnounceSeq = v; return v; }
  });
  function emitModeChangedIfNeeded(prevMode) {
    if (state.mode !== prevMode) emitLifecycleEvent('mode_changed', () => ({ from: prevMode, to: state.mode }));
  }
  async function enableIndoorMode(autoStart = false, opts = {}) { const prev = state.mode; const r = await _PlayModes.enableIndoorMode(autoStart, opts); emitModeChangedIfNeeded(prev); return r; }
  async function startIndoorFromCenter(opts = {}) { const prev = state.mode; const r = await _PlayModes.startIndoorFromCenter(opts); emitModeChangedIfNeeded(prev); return r; }
  async function enableGpsMode(opts = {}) { const prev = state.mode; const r = await _PlayModes.enableGpsMode(opts); emitModeChangedIfNeeded(prev); return r; }
  function enableSimMode(opts = {}) { const prev = state.mode; const r = _PlayModes.enableSimMode(opts); emitModeChangedIfNeeded(prev); return r; }

  function closeSettings() {
    switchTab('play');
  }

  // =========================================================================
  // 11. Event Listeners
  // =========================================================================
  function createControllerRegistry() {
    return (typeof _mod_UiA11y !== 'undefined' && _mod_UiA11y && typeof _mod_UiA11y.createListenerRegistry === 'function')
      ? _mod_UiA11y.createListenerRegistry()
      : { on(el, type, fn, opts) { if (el && el.addEventListener) el.addEventListener(type, fn, opts); }, size() { return 0; }, dispose() {} };
  }
  const _mod_UiGameplayBindings = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./ui-gameplay-bindings.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.UiGameplayBindings);
  if (!_mod_UiGameplayBindings || typeof _mod_UiGameplayBindings.createUiGameplayBindingsController !== 'function') {
    throw new Error('SoundSeekers requires game/ui-gameplay-bindings.js to be loaded before game/app.js');
  }
  const _UiGameplayBindings = _mod_UiGameplayBindings.createUiGameplayBindingsController({
    $,
    addLog: (...a) => addLog(...a),
    announceNearest: (...a) => announceNearest(...a),
    applyLanguage: (...a) => applyLanguage(...a),
    get_audioCtx: () => audioRuntime.audioCtx,
    btnAnnounce,
    btnCalibrateHeading,
    btnCalibrateHeadingIndoor,
    btnCallHome,
    btnCopyDiag,
    btnInteract,
    btnMovementPause,
    btnMovementSkip,
    btnMovementStep,
    btnPlayAgain,
    btnRepeatMovement,
    btnRepeatRiddle,
    btnRepeatTutorial,
    btnResetScore,
    btnRiddlePause,
    btnSaveRoute,
    btnSkipTutorial,
    btnSpeakOm,
    btnTutorial,
    btnVictoryCollection,
    buildDiagnosticsReport: (...a) => buildDiagnosticsReport(...a),
    buildSpokenOmSummary: (...a) => buildSpokenOmSummary(...a),
    calibrateHeadingForward: (...a) => calibrateHeadingForward(...a),
    cancelIndoorRoomMapping: (...a) => cancelIndoorRoomMapping(...a),
    chkRiddlesEnabled,
    chkSrMode,
    clearPendingTutorialAction: (...a) => clearPendingTutorialAction(...a),
    closeOutdoorImport: (...a) => closeOutdoorImport(...a),
    closeStartPrompt: (...a) => closeStartPrompt(...a),
    dismissLevelBanner: (...a) => dismissLevelBanner(...a),
    dismissWelcomeCard: (...a) => dismissWelcomeCard(...a),
    endTutorial: (...a) => endTutorial(...a),
    ensureAudioRunning: (...a) => ensureAudioRunning(...a),
    exitPracticeSession: (...a) => exitPracticeSession(...a),
    focusSafely: (...a) => focusSafely(...a),
    handleDeviceMotionEvent,
    handleHeadsetAction: (...a) => handleHeadsetAction(...a),
    get_indoorPdr: () => (typeof indoorPdr !== 'undefined' ? indoorPdr : null),
    interactWithNearest: (...a) => interactWithNearest(...a),
    isIndoorRoomRecording: (...a) => isIndoorRoomRecording(...a),
    mainTabList,
    get_masterGain: () => audioRuntime.masterGain,
    moveSim: (...a) => moveSim(...a),
    nowPerf: (...a) => nowPerf(...a),
    openCollection: (...a) => openCollection(...a),
    outdoorImportRow,
    phoneSwipeSurface,
    playActiveMovementAudio: (...a) => playActiveMovementAudio(...a),
    playActiveRiddleAudio: (...a) => playActiveRiddleAudio(...a),
    playHeadsetAck: (...a) => playHeadsetAck(...a),
    get_practiceState: () => (typeof practiceState !== 'undefined' ? practiceState : null),
    recordMovementAction: (...a) => recordMovementAction(...a),
    releasePortalQueue: (...a) => releasePortalQueue(...a),
    renderLevelRules: (...a) => renderLevelRules(...a),
    renderUI: (...a) => renderUI(...a),
    repeatTutorialInstruction: (...a) => repeatTutorialInstruction(...a),
    riddleCard,
    saveCurrentRoute: (...a) => saveCurrentRoute(...a),
    savePrefs: (...a) => savePrefs(...a),
    saveScoreRecord: (...a) => saveScoreRecord(...a),
    setGameRunning: (...a) => setGameRunning(...a),
    setQuickDrawerOpen: (...a) => setQuickDrawerOpen(...a),
    skipMovementChallenge: (...a) => skipMovementChallenge(...a),
    spawnParkTargets: (...a) => spawnParkTargets(...a),
    speakSystem: (...a) => speakSystem(...a),
    startPromptCard,
    startTutorial: (...a) => startTutorial(...a),
    state,
    submitRiddleAnswer: (...a) => submitRiddleAnswer(...a),
    switchTab: (...a) => switchTab(...a),
    syncSliderAria: (...a) => syncSliderAria(...a),
    t,
    get_tabCollection: () => (typeof tabCollection !== 'undefined' ? tabCollection : null),
    tabPlay,
    tabSettings,
    toggleCallHome: (...a) => toggleCallHome(...a),
    turnSim: (...a) => turnSim(...a),
    tutorialCard,
    volSlider,
    volVal,
    walkGoalSelect,
    welcomeCard,
    registry: createControllerRegistry()
  });
  _UiGameplayBindings.bind();

  const ALLOWED_REPORT_CATEGORIES = new Set([
    'sound', 'movement', 'direction', 'screen_reader', 'gps', 'story', 'offline', 'freeze', 'other'
  ]);

  const MAX_PENDING_BUG_REPORTS = 5;

  const _mod_OpsBugReporter = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./ops-bug-reporter.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.OpsBugReporter);
  if (!_mod_OpsBugReporter || typeof _mod_OpsBugReporter.createBugReporterController !== 'function') {
    throw new Error('SoundSeekers requires game/ops-bug-reporter.js to be loaded before game/app.js');
  }
  const _bugReporter = _mod_OpsBugReporter.createBugReporterController({
    $, state, storage, safeStore, t, addLog: (...a) => addLog(...a), speakSystem: (...a) => speakSystem(...a),
    setTextIfChanged, BUG_REPORT_ENDPOINT, MAX_PENDING_BUG_REPORTS, PENDING_REPORT_KEY,
    buildTransmissibleDiagnostics: (...a) => buildTransmissibleDiagnostics(...a),
    getGeneralPlatformCategory: (...a) => getGeneralPlatformCategory(...a),
    inferReportCategory: (...a) => inferReportCategory(...a),
    isBrowsingMenus: (...a) => isBrowsingMenus(...a), nowEpoch,
    haptic: (...a) => haptic(...a),
    playHeadsetAck: (...a) => playHeadsetAck(...a),
    sanitizeSafeDiagnosticsObject: (...a) => sanitizeSafeDiagnosticsObject(...a),
    getBugReportNoteInput: () => bugReportNoteInput, getBetaReportNoteInput: () => betaReportNoteInput,
    getReportStatusText: () => reportStatusText, getBetaReportStatusText: () => betaReportStatusText,
    getBtnSendReport: () => btnSendReport, getBtnBetaSendReport: () => btnBetaSendReport,
    getChkSrMode: () => chkSrMode, recordDiag: (...a) => recordDiag(...a)
  });
  const { scrubReportCoords, sanitizeBugReportPayload, loadPendingBugReports, savePendingBugReports, enqueuePendingBugReport, removePendingBugReportById, hasPendingBugReport, updateBetaBannerLabel, isValidBugReportAck, setReportStatus, submitBugReport, flushPendingBugReport } = _bugReporter;

  btnCopyOm.addEventListener('click', async () => {
    const text = buildOmReportText();
    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch (err) {
      recordDiag('storage', `btnCopyOm clipboard failed: ${err && err.message ? err.message : String(err)}`);
    }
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
    } catch (err) {
      recordDiag('error', `btnExportOm CSV failed: ${err && err.message ? err.message : String(err)}`);
    }
    if (exported) {
      if (typeof playHeadsetAck === 'function') playHeadsetAck();
      speakSystem(t().exportOmBtn ? `${stripTrailingIcon(t().exportOmBtn)}.` : t().omCopied, true);
    } else {
      speakSystem(state.lang === 'en' ? 'Could not export CSV report.' : (state.lang === 'da' ? 'Kunne ikke eksportere CSV-rapport.' : 'Ekki tókst að flytja út CSV-skýrslu.'), true);
    }
  });

    // Swipe gestures on active riddle card (disabled when Screen Reader Mode is ON so tapping choices 1-3 is rock-solid)

  // =========================================================================
  // Indoor 3D Attitude, Heading & Walking-Band Step Engine (shared from engine/pdr-motion.js)
  // =========================================================================

  const indoorPdr = new PdrMotion.IndoorPdrEngine();
  const outdoorPdr = new PdrMotion.IndoorPdrEngine({ outdoorLegacy: true });

  // Top Mode Checkboxes (Indoor ON by default, Outdoor)
  const _mod_UiSettingsBindings = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./ui-settings-bindings.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.UiSettingsBindings);
  if (!_mod_UiSettingsBindings || typeof _mod_UiSettingsBindings.createUiSettingsBindingsController !== 'function') {
    throw new Error('SoundSeekers requires game/ui-settings-bindings.js to be loaded before game/app.js');
  }
  const _UiSettingsBindings = _mod_UiSettingsBindings.createUiSettingsBindingsController({
    $,
    _OpsLifecycle,
    DEV_SIM_ENABLED,
    I18N,
    OSM_PRESETS,
    get_STRIDE_PRESETS: () => (typeof STRIDE_PRESETS !== 'undefined' ? STRIDE_PRESETS : null),
    activeCountSelect,
    activePlayRadiusM: (...a) => activePlayRadiusM(...a),
    addLog: (...a) => addLog(...a),
    addSafeSpot: (...a) => addSafeSpot(...a),
    ageProfileSelect,
    announceNearest: (...a) => announceNearest(...a),
    announceSR: (...a) => announceSR(...a),
    announceStartPromptHeading: (...a) => announceStartPromptHeading(...a),
    applyAgeProfile: (...a) => applyAgeProfile(...a),
    applyDisplayVisibility: (...a) => applyDisplayVisibility(...a),
    applyLanguage: (...a) => applyLanguage(...a),
    applyOfflinePresetPaths: (...a) => applyOfflinePresetPaths(...a),
    applyProvisionalIndoorRadius: (...a) => applyProvisionalIndoorRadius(...a),
    applyThemeFlags: (...a) => applyThemeFlags(...a),
    attemptAudioRecovery: (...a) => attemptAudioRecovery(...a),
    get_audioCtx: () => audioRuntime.audioCtx,
    beckonNearestCreature: (...a) => beckonNearestCreature(...a),
    btnAddSafeSpot,
    btnAnnounce,
    btnAudioRecoveryExit,
    btnAudioRecoveryRestart,
    btnAudioRecoveryRetry,
    btnBeckon,
    btnCheckUpdate,
    btnCleanUpdate,
    btnClearIndoorRoom,
    btnClearSafeSpots,
    btnCloseQuickSettings,
    btnCloseQuickSettingsBottom,
    btnCviAction,
    btnCviCallHome,
    btnCviExit,
    btnCviHint,
    btnCviPause,
    btnDeliverPortal,
    btnDropHere,
    btnExitHunt,
    btnFairytaleChorus,
    btnFetchOsm,
    btnHomeCheckInPlay,
    btnIndoorMode,
    btnIndoorStartCenter,
    btnIntroNextHunt,
    btnIntroOpenCollection,
    btnLinearCancel,
    btnLinearFinish,
    btnLinearImportToggle,
    btnLinearMarkPt,
    btnLinearStart,
    btnLinearUndoPt,
    btnLinearUseOsm,
    btnMode,
    btnNavLearn,
    btnOpenIndoorQuick,
    btnOpenOutdoorQuick,
    btnOutdoorImportApply,
    btnOutdoorImportCancel,
    btnOutdoorRecenter,
    btnPosRecoveryRecenter,
    btnPosRecoveryStationary,
    btnQuickMapRoom,
    btnQuickSettings,
    btnRadarPeek,
    btnRecenterHome,
    btnReopenWelcome,
    btnResetCenterNow,
    btnRespawn,
    btnRestartHunt,
    btnRoomCancel,
    btnRoomCorner2,
    btnRoomFinish,
    btnShareBannerClose,
    btnShareBannerOutdoor,
    btnSimMode,
    btnSpawnMaxDec,
    btnSpawnMaxInc,
    btnSpawnMinDec,
    btnSpawnMinInc,
    btnStart,
    btnStartPromptArea,
    btnStartPromptCancel,
    btnStartPromptCustomize,
    btnStartPromptIndoorBack,
    btnStartPromptIndoorChange,
    btnStartPromptIndoorGo,
    btnStartPromptIndoorSame,
    btnStartPromptLinear,
    btnStartPromptMapRoom,
    btnStartPromptOsmArea,
    btnStartPromptRadius,
    btnStartPromptSame,
    btnStrideCalCancel,
    btnStrideCalFinish,
    btnStrideCalStart,
    btnTestAudio,
    btnToggleRadarEdit,
    btnWelcomeAge6to12,
    btnWelcomeAgeAdult,
    btnWelcomeAgeUnder6,
    btnWelcomeDone,
    btnWelcomeLangDa,
    btnWelcomeLangEn,
    btnWelcomeLangIs,
    btnWelcomeLearn,
    btnWelcomePlayNow,
    btnWelcomeSr,
    btnWelcomeTestAudio,
    btnWelcomeTutorial,
    btnZoneCancelHome,
    btnZoneCancelRecord,
    btnZoneFinishCorners,
    btnZoneHomeCenter,
    btnZoneHomeHere,
    btnZoneImportToggle,
    btnZoneMarkCorner,
    btnZoneMoveHome,
    btnZoneStart,
    btnZoneUndoCorner,
    cancelCustomZoneRecording: (...a) => cancelCustomZoneRecording(...a),
    cancelIndoorRoomMapping: (...a) => cancelIndoorRoomMapping(...a),
    cancelLinearRouteRecording: (...a) => cancelLinearRouteRecording(...a),
    cancelStrideCalibration: (...a) => cancelStrideCalibration(...a),
    captureRadius: (...a) => captureRadius(...a),
    chkAdaptiveStride,
    chkAmbientBreeze,
    chkAutoAnnounce,
    chkAvoidStairs,
    chkCalmMode,
    chkComputerControls,
    chkCviFocus,
    chkFocusDuck,
    chkFocusSparkle,
    chkHeadShadow,
    chkHighContrast,
    chkHomeAnchor,
    chkHomePortal,
    chkIndoorStepTick,
    chkModeIndoor,
    chkModeOutdoor,
    chkMovementChallenges,
    chkRiddlesEnabled,
    chkShakeGreet,
    chkShowCreatures,
    chkShowHud,
    chkShowRadar,
    chkShowStats,
    chkSpawnExact,
    chkSpeech,
    chkSrMode,
    chkStepSounds,
    clearActiveLinearRoute: (...a) => clearActiveLinearRoute(...a),
    clearIndoorRoomMode: (...a) => clearIndoorRoomMode(...a),
    clearOsmMapData: (...a) => clearOsmMapData(...a),
    clearSchedTimeout: (...a) => clearSchedTimeout(...a),
    closeMovementChallenge: (...a) => closeMovementChallenge(...a),
    closeOutdoorImport: (...a) => closeOutdoorImport(...a),
    closeRiddle: (...a) => closeRiddle(...a),
    closeSettings: (...a) => closeSettings(...a),
    closeStartPrompt: (...a) => closeStartPrompt(...a),
    completePendingEscortsWithoutReturn: (...a) => completePendingEscortsWithoutReturn(...a),
    computeTargetTimeLimit: (...a) => computeTargetTimeLimit(...a),
    deliverCarriedToPortal: (...a) => deliverCarriedToPortal(...a),
    get_devSim: () => (typeof devSim !== 'undefined' ? devSim : null),
    diffSelect,
    dirStyleSelect,
    dismissWelcomeCard: (...a) => dismissWelcomeCard(...a),
    displayModeSelect,
    distStyleSelect,
    dropCustomTargetHere: (...a) => dropCustomTargetHere(...a),
    enableGpsMode: (...a) => enableGpsMode(...a),
    enableIndoorMode: (...a) => enableIndoorMode(...a),
    enableSimMode: (...a) => enableSimMode(...a),
    endTutorial: (...a) => endTutorial(...a),
    enterIndoorNoValidPlacementRecovery: (...a) => enterIndoorNoValidPlacementRecovery(...a),
    evaluateAndAnnounceBoundary: (...a) => evaluateAndAnnounceBoundary(...a),
    exitCurrentHunt: (...a) => exitCurrentHunt(...a),
    fetchOsmMapForOrigin: (...a) => fetchOsmMapForOrigin(...a),
    finalizeCustomZoneHome: (...a) => finalizeCustomZoneHome(...a),
    finishCustomZoneCorners: (...a) => finishCustomZoneCorners(...a),
    finishIndoorRoomMapping: (...a) => finishIndoorRoomMapping(...a),
    finishLinearRouteRecording: (...a) => finishLinearRouteRecording(...a),
    finishStrideCalibration: (...a) => finishStrideCalibration(...a),
    flushPendingTutorialActionIfReady: (...a) => flushPendingTutorialActionIfReady(...a),
    focusSafely: (...a) => focusSafely(...a),
    formatLureDist: (...a) => formatLureDist(...a),
    getActiveLevelRules: (...a) => getActiveLevelRules(...a),
    getOfflinePresetMap: (...a) => getOfflinePresetMap(...a),
    getOutdoorSpawnRange: (...a) => getOutdoorSpawnRange(...a),
    getQuickDrawerReturnFocusEl: (...a) => getQuickDrawerReturnFocusEl(...a),
    getSpreadProtocol: (...a) => getSpreadProtocol(...a),
    hasActiveCustomZone: (...a) => hasActiveCustomZone(...a),
    hasActiveLinearRoute: (...a) => hasActiveLinearRoute(...a),
    headingModeSelect,
    headsetModeSelect,
    hideIntroNextActionCard: (...a) => hideIntroNextActionCard(...a),
    hideShareImportBanner: (...a) => hideShareImportBanner(...a),
    homeLangSelect,
    importOutdoorShareString: (...a) => importOutdoorShareString(...a),
    indoorCatchSlider,
    indoorCatchVal,
    indoorHeadingSelect,
    indoorRadiusSlider,
    indoorRadiusVal,
    get_indoorStartSuperseded: () => sensorRuntime.indoorStartSuperseded,
    get_indoorTracker: () => (typeof indoorTracker !== 'undefined' ? indoorTracker : null),
    initAudio: (...a) => initAudio(...a),
    interactWithNearest: (...a) => interactWithNearest(...a),
    introNextActionCard,
    invalidatePendingOsmFetches: (...a) => invalidatePendingOsmFetches(...a),
    isBrowsingMenus: (...a) => isBrowsingMenus(...a),
    isGpsReady: (...a) => isGpsReady(...a),
    isHomePortalActive: (...a) => isHomePortalActive(...a),
    isOutdoorCircularRadiusActive: (...a) => isOutdoorCircularRadiusActive(...a),
    isOutdoorRecordingActive: (...a) => isOutdoorRecordingActive(...a),
    isPointSafe: (...a) => isPointSafe(...a),
    isPortalDeliveryPending: (...a) => isPortalDeliveryPending(...a),
    jumpLureSlider,
    jumpLureVal,
    langSelect,
    linearTurnAngleSelect,
    loadCustomZoneById: (...a) => loadCustomZoneById(...a),
    loadExternalAudioBundle: (...a) => loadExternalAudioBundle(...a),
    loadLinearRouteById: (...a) => loadLinearRouteById(...a),
    markCustomZoneCorner: (...a) => markCustomZoneCorner(...a),
    markIndoorRoomCorner2: (...a) => markIndoorRoomCorner2(...a),
    markLinearRoutePoint: (...a) => markLinearRoutePoint(...a),
    mediaAnchor,
    moveCustomZoneHomeHere: (...a) => moveCustomZoneHomeHere(...a),
    nowPerf: (...a) => nowPerf(...a),
    openLearningMenu: (...a) => openLearningMenu(...a),
    openOutdoorImport: (...a) => openOutdoorImport(...a),
    openStartPrompt: (...a) => openStartPrompt(...a),
    osmModeSelect,
    osmPresetSelect,
    outdoorAreaModeSelect,
    outdoorImportInput,
    performCleanUpdateAndReset: (...a) => performCleanUpdateAndReset(...a),
    pickOutdoorPosition: (...a) => pickOutdoorPosition(...a),
    playHeadsetAck: (...a) => playHeadsetAck(...a),
    playSilentUnlockBuffer: (...a) => playSilentUnlockBuffer(...a),
    radarCanvas,
    radiusSlider,
    radiusVal,
    rearmIndoorSensorWatchdog: (...a) => rearmIndoorSensorWatchdog(...a),
    reassertMediaAnchor: (...a) => reassertMediaAnchor(...a),
    recenterIndoorHome: (...a) => recenterIndoorHome(...a),
    reconcileIndoorTargetsAfterConfigChange: (...a) => reconcileIndoorTargetsAfterConfigChange(...a),
    renderLevelRules: (...a) => renderLevelRules(...a),
    renderLinearRouteUI: (...a) => renderLinearRouteUI(...a),
    renderSafeSpots: (...a) => renderSafeSpots(...a),
    renderUI: (...a) => renderUI(...a),
    reopenWelcomeCard: (...a) => reopenWelcomeCard(...a),
    reprojectActiveCustomZone: (...a) => reprojectActiveCustomZone(...a),
    reprojectActiveLinearRoute: (...a) => reprojectActiveLinearRoute(...a),
    resetCustomZoneDraft: (...a) => resetCustomZoneDraft(...a),
    resetLinearRouteDraft: (...a) => resetLinearRouteDraft(...a),
    restartCurrentHunt: (...a) => restartCurrentHunt(...a),
    restoreIndoorFromSnapshot: (...a) => restoreIndoorFromSnapshot(...a),
    restorePlayFocus: (...a) => restorePlayFocus(...a),
    resumeIndoorMotion: (...a) => resumeIndoorMotion(...a),
    safeResumeAudioContext: (...a) => safeResumeAudioContext(...a),
    safeSpotRadiusSlider,
    safeSpotRadiusVal,
    savePrefs: (...a) => savePrefs(...a),
    schedulePendingTutorialAction: (...a) => schedulePendingTutorialAction(...a),
    scheduleRespawn: (...a) => scheduleRespawn(...a),
    secSpawnCustom,
    setGameRunning: (...a) => setGameRunning(...a),
    setLabelWithIcon: (...a) => setLabelWithIcon(...a),
    setQuickDrawerOpen: (...a) => setQuickDrawerOpen(...a),
    setQuickDrawerReturnFocusEl: (...a) => setQuickDrawerReturnFocusEl(...a),
    setTextIfChanged: (...a) => setTextIfChanged(...a),
    setValIfChanged: (...a) => setValIfChanged(...a),
    simTurnStepSelect,
    spawnMaxInput,
    spawnMinInput,
    spawnParkTargets: (...a) => spawnParkTargets(...a),
    spawnPresetSelect,
    speakSystem: (...a) => speakSystem(...a),
    startCustomZoneRecording: (...a) => startCustomZoneRecording(...a),
    startIndoorFromCenter: (...a) => startIndoorFromCenter(...a),
    startIndoorRoomMapping: (...a) => startIndoorRoomMapping(...a),
    startLinearRouteRecording: (...a) => startLinearRouteRecording(...a),
    startMediaAnchor: (...a) => startMediaAnchor(...a),
    startPromptCard,
    get_startPromptDraftRadiusM: () => startPromptRuntime.startPromptDraftRadiusM,
    startPromptIndoorRadius,
    startPromptIndoorRadiusVal,
    startPromptOutdoorRadius,
    startPromptOutdoorRadiusVal,
    get_startPromptSnapshot: () => startPromptRuntime.startPromptSnapshot,
    startPromptTitle,
    startStrideCalibration: (...a) => startStrideCalibration(...a),
    startTutorial: (...a) => startTutorial(...a),
    state,
    stepSensSelect,
    stopAllVoice: (...a) => stopAllVoice(...a),
    stopFairytaleChorus: (...a) => stopFairytaleChorus(...a),
    stopMediaAnchor: (...a) => stopMediaAnchor(...a),
    stopTickLoop: (...a) => stopTickLoop(...a),
    strideProfileSelect,
    strideSlider,
    strideVal,
    switchTab: (...a) => switchTab(...a),
    syncIndoorRadiusControls: (...a) => syncIndoorRadiusControls(...a),
    syncMediaSessionHandlers: (...a) => syncMediaSessionHandlers(...a),
    syncModeCheckboxes: (...a) => syncModeCheckboxes(...a),
    syncOutdoorModeUI: (...a) => syncOutdoorModeUI(...a),
    syncPositionRecoveryUI: (...a) => syncPositionRecoveryUI(...a),
    syncSessionControlRow: (...a) => syncSessionControlRow(...a),
    syncSliderAria: (...a) => syncSliderAria(...a),
    syncStartPromptCard: (...a) => syncStartPromptCard(...a),
    syncWelcomeCard: (...a) => syncWelcomeCard(...a),
    t,
    testAudio3D: (...a) => testAudio3D(...a),
    tick: (...a) => tick(...a),
    toggleCallHome: (...a) => toggleCallHome(...a),
    toggleFairytaleChorus: (...a) => toggleFairytaleChorus(...a),
    toggleRadarEdit: (...a) => toggleRadarEdit(...a),
    toneStyleSelect,
    triggerRadarPeek: (...a) => triggerRadarPeek(...a),
    tutorialStepBadge,
    tutorialTotalSteps: (...a) => tutorialTotalSteps(...a),
    undoCustomZoneCorner: (...a) => undoCustomZoneCorner(...a),
    undoLinearRoutePoint: (...a) => undoLinearRoutePoint(...a),
    updateGpsStatusUI: (...a) => updateGpsStatusUI(...a),
    updateOsmStatusUI: (...a) => updateOsmStatusUI(...a),
    updateSummaryBox: (...a) => updateSummaryBox(...a),
    validateIndoorCalibration: (...a) => validateIndoorCalibration(...a),
    welcomeCard,
    set_startPromptDraftRadiusM: (v) => { startPromptRuntime.startPromptDraftRadiusM = v; return v; },
    set_startPromptIndoorView: (v) => { startPromptRuntime.startPromptIndoorView = v; return v; },
    registry: createControllerRegistry()
  });
  _UiSettingsBindings.bind();
  const STRIDE_PRESETS = _calEngine.STRIDE_PRESETS;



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

  function requestRunPermissionsAndSync() {
    requestMotionPermissions().then((perm) => {
      if (state.mode === 'indoor' || state.mode === 'gps') attachIndoorOrientationListeners();
      ensureAudioRunning();
      if (state.mode !== 'indoor' || !perm) return;
      const unsupported = perm.orientation === 'unsupported' || perm.motion === 'unsupported';
      const denied = perm.orientation === 'denied' || perm.motion === 'denied' || unsupported;
      if (denied === state.indoorFallbackControls) return;
      state.indoorFallbackControls = denied;
      applyDisplayVisibility();
      if (!state.running || (typeof document !== 'undefined' && document.hidden)) return;
      if (unsupported) speakSystem(t().msgMotionUnsupportedPlay || t().msgMotionUnsupported || t().msgMotionDenied, true);
      else if (denied) speakSystem(t().msgMotionDenied, true, ['motion_denied']);
    });
  }

  function resumeModeSensorsAndTracker() {
    if (state.mode === 'indoor') {
      resumeIndoorMotion();
      rearmIndoorSensorWatchdog(nowPerf());
      if (!indoorTracker) return;
      const prevSnap = indoorTracker.getSnapshot();
      if (!prevSnap.sessionActive) {
        indoorTracker.establishSession(captureCurrentIndoorReference(), nowPerf());
        syncPositionRecoveryUI();
        return;
      }
      const snap = indoorTracker.onResume(nowPerf());
      syncIndoorTrackerToState();
      if (snap.confirmationRequired) presentPositionConfirmationUI(snap.reason || 'unobserved_pause_motion', { silent: false });
      else syncPositionRecoveryUI();
      return;
    }
    if (state.mode === 'gps' && typeof outdoorPdr !== 'undefined' && outdoorPdr) outdoorPdr.onResume();
  }

  function syncStartButtonState(isRunning) {
    btnStart.classList.toggle('primary', !isRunning);
    btnStart.classList.toggle('warn', isRunning);
    btnAnnounce.disabled = !isRunning;
    if (isRunning) {
      setLabelWithIcon(btnStart, t().pause);
      return;
    }
    const hasResumableWork = Boolean(
      state.targets.some((tg) => !tg.found) ||
      state.carriedCreatures.length > 0 ||
      state.pendingRespawns.length > 0 ||
      state.deferredPortalRespawn
    );
    const showResumeOnPause = Boolean(state.hasStartedOnce && state.sessionConfigured && hasResumableWork);
    setLabelWithIcon(btnStart, showResumeOnPause ? t().resume : (state.toneStyle === 'explorer' ? t().explorerStartBtn : t().start));
  }

  function announceResumeOrientation() {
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

  function announceSessionToggle(fromHeadset) {
    if (!fromHeadset) return;
    announceSR(t().msgHeadsetPaused);
    addLog(t().msgHeadsetPaused);
  }

  function shouldSpawnOnStart() {
    return (
      state.targets.length === 0 ||
      (!state.introAwaitingChoice && !isPortalDeliveryPending() && state.pendingRespawns.length === 0 && state.targets.every((tg) => tg.found))
    );
  }

  function announceOrSpawnOnStart() {
    if (state.tutorialStep > 0) {
      if (flushPendingTutorialActionIfReady()) return true;
      if (state.tutorialPendingAction || isBrowsingMenus() || isAudioRecoveryBlocking() || (audioRuntime.audioCtx && audioRuntime.audioCtx.state === 'interrupted')) return true;
      if (state.activeRiddle) playActiveRiddleAudio();
      else repeatTutorialInstruction();
      return true;
    }
    if (shouldSpawnOnStart()) {
      state.hasStartedOnce = true;
      return spawnParkTargets(true, { keepParkCenter: state.mode === 'indoor' });
    }
    if (!state.hasStartedOnce) {
      state.hasStartedOnce = true;
      state.om.walkedSinceCatch = 0;
      const preWalkDist = Math.hypot(state.player.x - state.parkCenter.x, state.player.y - state.parkCenter.y);
      if (state.mode === 'gps' && state.outdoorAreaMode === 'radius' && preWalkDist > 3) return spawnParkTargets(true);
      if (state.mode === 'gps' && !isGpsReady()) speakSystem(t().msgGpsWait, true, ['gps_wait']);
      else speakSystem(t().msgStartDyn(state.targets.filter((x) => !x.found).length, isRiddlesActive()), true, ['start_round']);
      return true;
    }
    if (state.activeMovement) playActiveMovementAudio(true);
    else if (state.activeRiddle) playActiveRiddleAudio();
    else announceResumeOrientation();
    return true;
  }

  function canStartRunningSession() {
    if (state.mode === 'indoor' && !validateIndoorCalibration().valid) {
      enterIndoorNoValidPlacementRecovery({ clearUnfound: true, fallbackMsg: t().msgInvalidIndoorCalibration });
      return false;
    }
    if (isOutdoorRecordingActive() && typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(t().msgRecordingActiveWarn)) {
      return false;
    }
    return true;
  }

  function startRunningSession() {
    if (state.indoorStarting) sensorRuntime.indoorStartSuperseded = true;
    if (!canStartRunningSession()) return;
    cancelIndoorRoomMapping(false, false);
    cancelStrideCalibration(false);
    resetCustomZoneDraft();
    resetLinearRouteDraft();
    setQuickDrawerOpen(false);
    dismissWelcomeCard(false);
    closeStartPrompt(false);
    if (!state.hasStartedOnce || state.targets.length === 0) state.callHomeActive = false;
    state.sessionConfigured = true;
    if (state.mode === 'gps' && state.gpsFilterState) GpsNav.resetGpsFilterState(state.gpsFilterState);
    if (state.mode === 'gps' && !state.hasPlayedOutdoorBefore) {
      state.hasPlayedOutdoorBefore = true;
      savePrefs();
    }
    requestRunPermissionsAndSync();
    state.running = true;
    state.lastTickAt = nowPerf();
    resumeModeSensorsAndTracker();
    requestWakeLock();
    startMediaAnchor();
    syncStartButtonState(true);
    if (isPositionConfirmationRequired()) {
      startTickLoop();
      syncChallengePauseUI();
      applyDisplayVisibility();
      renderUI(undefined, true);
      return;
    }
    if (!announceOrSpawnOnStart()) return;
    startTickLoop();
    syncChallengePauseUI();
    syncSessionControlRow();
    applyDisplayVisibility();
    renderUI(undefined, true);
    if (!audioRuntime.audioCtx || audioRuntime.audioCtx.state !== 'running') showAudioRecoveryBanner();
    emitLifecycleEvent('hunt_started', () => ({ mode: state.mode, tutorial: state.tutorialStep > 0, targetCount: state.targets.length }));
    tick();
  }

  function pauseRunningSession(fromHeadset) {
    state.running = false;
    stopTickLoop();
    indoorPdr.onPause();
    indoorPdr.clearPendingMotion();
    if (state.mode === 'gps' && typeof outdoorPdr !== 'undefined' && outdoorPdr) outdoorPdr.onPause();
    if (state.mode === 'gps' && state.gpsFilterState) GpsNav.resetGpsFilterState(state.gpsFilterState);
    if (state.mode === 'indoor' && indoorTracker) {
      indoorTracker.onPause(nowPerf(), captureCurrentIndoorReference());
      syncIndoorTrackerToState();
    }
    clearMovementHintTimer();
    cancelRadarPeek();
    if (state.levelVoiceTimerId) {
      clearSchedTimeout(state.levelVoiceTimerId);
      state.levelVoiceTimerId = null;
    }
    clearTutorialTimer();
    if (state.tutorialPendingAction) _flowTutorial.markTutorialPendingDue();
    stopAllTargetSfxSources();
    stopAllVoice();
    if (!isOutdoorRecordingActive()) {
      releaseWakeLock();
      stopMediaAnchor(state.headsetMode === 'pausesafe');
    }
    announceSessionToggle(fromHeadset);
    if (audioRuntime.audioCtx && audioRuntime.audioCtx.state === 'running') audioRuntime.audioCtx.suspend();
    _audioDirector.clearAudioResumePromise();
    _audioDirector.clearLastAudioResumeAttemptAt();
    syncStartButtonState(false);
    syncChallengePauseUI();
    syncSessionControlRow();
    applyDisplayVisibility();
    renderUI(undefined, true);
  }

  function setGameRunning(shouldRun, fromHeadset = false) {
    recordDiag('run', `req=${shouldRun} was=${state.running} mode=${state.mode} audio=${audioRuntime.audioCtx ? audioRuntime.audioCtx.state : 'none'}`);
    ensureAudioRunning();
    if (shouldRun && !state.running) startRunningSession();
    else if (!shouldRun && state.running) pauseRunningSession(fromHeadset);
  }

  // iOS Safari safety net: if a system permission dialog or VoiceOver briefly suspends AudioContext or mediaAnchor,
  // any user touch/click while running or recording immediately revives both inside a fresh gesture.
  async function attemptAudioRecovery(opts = {}) {
    if (audioRuntime.audioRecoveryInFlight) return audioRuntime.audioRecoveryInFlight;
    const fromForeground = Boolean(opts && opts.fromForeground);
    audioRuntime.audioRecoveryInFlight = (async () => {
      await ensureAudioRunning(!fromForeground);
      const audioReady = Boolean(audioRuntime.audioCtx && audioRuntime.audioCtx.state === 'running');
      if (!audioReady) {
        if (!fromForeground) {
          showAudioRecoveryBanner({ silent: true, skipFocus: true });
          if (audioRuntime.audioCtx && audioRuntime.audioCtx.state === 'interrupted') {
            announceSR(t().audioRecoveryDesc, true);
          } else {
            speakSystem(t().audioRecoveryDesc, true);
          }
        }
        emitLifecycleEvent('audio_recovery', () => ({ recovered: false, reason: 'audio_not_running', audioState: audioRuntime.audioCtx ? audioRuntime.audioCtx.state : 'none' }));
        return false;
      }

      // Carrying creature(s) home via Fairytale Portal: restore home guidance audio without requiring unfound targets
      if (isPortalDeliveryPending()) {
        const hdx = state.parkCenter.x - state.player.x;
        const hdy = state.parkCenter.y - state.player.y;
        const homeDist = Math.hypot(hdx, hdy);
        try {
          if (audioRuntime.homePanner && typeof playFairytalePortalBeacon === 'function' && homeDist > 0.35) {
            state.lastPortalBeaconAt = nowPerf();
            state.portalBeaconHoldUntil = 0;
            playFairytalePortalBeacon(audioRuntime.homePanner.input, 1.0);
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
        emitLifecycleEvent('audio_recovery', () => ({ recovered: true, path: 'portal' }));
        if (!fromForeground) restorePlayFocus();
        return true;
      }

      // Active hunting: verify required creature audio buffer and playback
      audioRuntime.sfxLoadPromise = null;
      await loadEmbeddedSfx();
      const nearest = getNearestUnfound();
      const activeTargets = state.targets.filter((tg) => !tg.found);
      if (activeTargets.length === 0 && audioRuntime.audioCtx && audioRuntime.audioCtx.state === 'running') {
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
        emitLifecycleEvent('audio_recovery', () => ({ recovered: true, path: 'sfx' }));
        if (!fromForeground) restorePlayFocus();
        return true;
      }
      if (!fromForeground) {
        showAudioRecoveryBanner({ silent: true, skipFocus: true });
        speakSystem(t().audioRecoveryDesc, true);
      }
      return false;
    })().finally(() => {
      audioRuntime.audioRecoveryInFlight = null;
    });
    return audioRuntime.audioRecoveryInFlight;
  }



  // Development-only deterministic simulation & inspection API (invisible in normal play)
  const _mod_OpsDevApi = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./ops-dev-api.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.OpsDevApi);
  if (!_mod_OpsDevApi || typeof _mod_OpsDevApi.createOpsDevApiController !== 'function') {
    throw new Error('SoundSeekers requires game/ops-dev-api.js to be loaded before game/app.js');
  }
  const _OpsDevApi = _mod_OpsDevApi.createOpsDevApiController({
    CREATURES,
    DEV_SIM_ENABLED,
    EMBEDDED_AUDIO,
    OSM_PRESETS,
    StoryBank,
    activePlayRadiusM: (...a) => activePlayRadiusM(...a),
    announceNearest: (...a) => announceNearest(...a),
    get_audioCtx: () => audioRuntime.audioCtx,
    beckonNearestCreature: (...a) => beckonNearestCreature(...a),
    buildStorySequence: (...a) => buildStorySequence(...a),
    captureCurrentIndoorReference: (...a) => captureCurrentIndoorReference(...a),
    captureRadius: (...a) => captureRadius(...a),
    clearLastCollectionSig: (...a) => clearLastCollectionSig(...a),
    clearSeededRng: (...a) => clearSeededRng(...a),
    clearTargets: (...a) => clearTargets(...a),
    closeStoryPlayer: (...a) => closeStoryPlayer(...a),
    computeDistanceCues,
    continueMissingStoryLine: (...a) => continueMissingStoryLine(...a),
    createTarget: (...a) => createTarget(...a),
    deliverCarriedToPortal: (...a) => deliverCarriedToPortal(...a),
    detectGravityPolaritySign: (...a) => detectGravityPolaritySign(...a),
    get_devSim: () => (typeof devSim !== 'undefined' ? devSim : null),
    distanceSysKey: (...a) => distanceSysKey(...a),
    enableGpsMode: (...a) => enableGpsMode(...a),
    enableIndoorMode: (...a) => enableIndoorMode(...a),
    enableSimMode: (...a) => enableSimMode(...a),
    endTutorial: (...a) => endTutorial(...a),
    ensureAudioRunning: (...a) => ensureAudioRunning(...a),
    evaluatePracticeAttempt: (...a) => evaluatePracticeAttempt(...a),
    exitPracticeSession: (...a) => exitPracticeSession(...a),
    fetchOsmMapForOrigin: (...a) => fetchOsmMapForOrigin(...a),
    getActiveLevelRules: (...a) => getActiveLevelRules(...a),
    getCurrentPracticeObjective: (...a) => getCurrentPracticeObjective(...a),
    getGpsReadinessState: (...a) => getGpsReadinessState(...a),
    getLevelConfig,
    getLevelForScore,
    getMeadowCreatures: (...a) => getMeadowCreatures(...a),
    getNearestUnfound: (...a) => getNearestUnfound(...a),
    getPortalCarryCapacity: (...a) => getPortalCarryCapacity(...a),
    handleDeviceMotionEvent,
    handleHeadsetAction: (...a) => handleHeadsetAction(...a),
    handleOrientation,
    hasActiveIndoorRoom: (...a) => hasActiveIndoorRoom(...a),
    get_homePanner: () => audioRuntime.homePanner,
    get_indoorPdr: () => (typeof indoorPdr !== 'undefined' ? indoorPdr : null),
    get_indoorTracker: () => (typeof indoorTracker !== 'undefined' ? indoorTracker : null),
    interactWithNearest: (...a) => interactWithNearest(...a),
    introNextActionCard,
    isHomePortalActive: (...a) => isHomePortalActive(...a),
    isMovementChallengesActive: (...a) => isMovementChallengesActive(...a),
    isOutdoorRecordingActive: (...a) => isOutdoorRecordingActive(...a),
    isPointSafe: (...a) => isPointSafe(...a),
    isPracticeAudioReady: (...a) => isPracticeAudioReady(...a),
    isRiddlesActive: (...a) => isRiddlesActive(...a),
    isVoiceSpeaking: (...a) => isVoiceSpeaking(...a),
    loadCollection: (...a) => loadCollection(...a),
    get_masterGain: () => audioRuntime.masterGain,
    metersOffsetToLatLon: (...a) => metersOffsetToLatLon(...a),
    normalizeDeg: (...a) => normalizeDeg(...a),
    nowEpoch: (...a) => nowEpoch(...a),
    nowPerf: (...a) => nowPerf(...a),
    openLearningMenu: (...a) => openLearningMenu(...a),
    openSoundLibrary: (...a) => openSoundLibrary(...a),
    openStoryScene: (...a) => openStoryScene(...a),
    openWhatDidIHear: (...a) => openWhatDidIHear(...a),
    pausePracticeSession: (...a) => pausePracticeSession(...a),
    pauseStoryPlayer: (...a) => pauseStoryPlayer(...a),
    playCharacterReaction: (...a) => playCharacterReaction(...a),
    playCreatureSpatialPreview: (...a) => playCreatureSpatialPreview(...a),
    playLearningSound: (...a) => playLearningSound(...a),
    playPracticeLoopSound: (...a) => playPracticeLoopSound(...a),
    playStoryEventAt: (...a) => playStoryEventAt(...a),
    positionRecoveryBanner,
    get_practiceState: () => (typeof practiceState !== 'undefined' ? practiceState : null),
    rand: (...a) => rand(...a),
    readMissingStoryLine: (...a) => readMissingStoryLine(...a),
    recenterIndoorHome: (...a) => recenterIndoorHome(...a),
    recordMeaningfulSound: (...a) => recordMeaningfulSound(...a),
    recordMovementAction: (...a) => recordMovementAction(...a),
    recordPlayerMovement: (...a) => recordPlayerMovement(...a),
    recoverForegroundSession: (...a) => recoverForegroundSession(...a),
    relativeAngleDeg: (...a) => relativeAngleDeg(...a),
    renderCollection: (...a) => renderCollection(...a),
    renderUI: (...a) => renderUI(...a),
    repeatTutorialInstruction: (...a) => repeatTutorialInstruction(...a),
    restartStoryPlayer: (...a) => restartStoryPlayer(...a),
    resumePracticeSession: (...a) => resumePracticeSession(...a),
    resumeStoryPlayer: (...a) => resumeStoryPlayer(...a),
    retryMissingStoryClip: (...a) => retryMissingStoryClip(...a),
    get_reverbBus: () => audioRuntime.reverbBus,
    sanitizeBugReportPayload: (...a) => sanitizeBugReportPayload(...a),
    scrubReportCoords: (...a) => scrubReportCoords(...a),
    selectStoryChoice: (...a) => selectStoryChoice(...a),
    setGameRunning: (...a) => setGameRunning(...a),
    setSeededRng: (...a) => setSeededRng(...a),
    sfxBuffers,
    get_sfxBus: () => audioRuntime.sfxBus,
    skipMovementChallenge: (...a) => skipMovementChallenge(...a),
    soundHistory,
    srLive,
    startMovementChallenge: (...a) => startMovementChallenge(...a),
    startPracticeAttempt: (...a) => startPracticeAttempt(...a),
    startPracticeSession: (...a) => startPracticeSession(...a),
    startPromptCard,
    startTutorial: (...a) => startTutorial(...a),
    state,
    stepBackStoryPlayer: (...a) => stepBackStoryPlayer(...a),
    storage,
    get_storyState: () => (typeof storyState !== 'undefined' ? storyState : null),
    submitRiddleAnswer: (...a) => submitRiddleAnswer(...a),
    switchTab: (...a) => switchTab(...a),
    tick: (...a) => tick(...a),
    get_tickTimer: () => sessionRuntime.tickTimer,
    toggleCallHome: (...a) => toggleCallHome(...a),
    voice,
    volSlider,
    set_sfxLoadPromise: (v) => { audioRuntime.sfxLoadPromise = v; return v; },
    subscribeEvents: (fn) => eventTap.subscribe(fn),
    registry: createControllerRegistry()
  });
  _OpsDevApi.install();

  // =========================================================================
  // 13. Learn the Sounds, Practise a Skill & "What Did I Just Hear?"
  // =========================================================================
  const _mod_LearnAudioPractice = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./learn-audio-practice.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.LearnAudioPractice);
  if (!_mod_LearnAudioPractice || typeof _mod_LearnAudioPractice.createLearnAudioPracticeController !== 'function') {
    throw new Error('SoundSeekers requires game/learn-audio-practice.js to be loaded before game/app.js');
  }
  const _mod_LearnHubController = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./learn-hub-controller.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.LearnHubController);
  if (!_mod_LearnHubController || typeof _mod_LearnHubController.createLearnHubController !== 'function') {
    throw new Error('SoundSeekers requires game/learn-hub-controller.js to be loaded before game/app.js');
  }
  const _learnSharedDeps = {
    $, state, storage, t, CREATURES, I18N, HELP_CONTENT, HljodleitRules, DEV_SIM_ENABLED,
    SOUND_CATEGORIES, SOUND_LESSONS, SOUND_QUIZ_ITEMS, PRACTICE_EXERCISES,
    HeadShadowPanner, learningSounds, soundHistory,
    captureRadius: (...a) => captureRadius(...a), directionPhrase: (...a) => directionPhrase(...a),
    ensureAudioRunning: (...a) => ensureAudioRunning(...a), focusSafely: (...a) => focusSafely(...a),
    getCreatureFact: (...a) => getCreatureFact(...a), getCreatureSfxBuffer: (...a) => getCreatureSfxBuffer(...a),
    getCreatureSfxId: (...a) => getCreatureSfxId(...a), getCreatureSfxNormGain: (...a) => getCreatureSfxNormGain(...a),
    indoorPdr, initAudio: (...a) => initAudio(...a), isElementFocusableVisible: (...a) => isElementFocusableVisible(...a),
    isIndoorRoomActive: (...a) => isIndoorRoomActive(...a), loadEmbeddedSfx: (...a) => loadEmbeddedSfx(...a),
    normalizeDeg, nowPerf, rand, relativeAngleDeg,
    requestMotionPermissions: (...a) => requestMotionPermissions(...a), restorePlayFocus: (...a) => restorePlayFocus(...a),
    schedTimeout, clearSchedTimeout, setGameRunning: (...a) => setGameRunning(...a), setTextIfChanged,
    speakSystem: (...a) => speakSystem(...a), syncModalIsolation: (...a) => syncModalIsolation(...a),
    syncWelcomeCard: (...a) => syncWelcomeCard(...a),
    attachIndoorOrientationListeners: (...a) => attachIndoorOrientationListeners(...a),
    closeStoryPlayer: (...a) => closeStoryPlayer(...a), startTutorial: (...a) => startTutorial(...a),
    getAudioCtx: () => audioRuntime.audioCtx, getSfxBus: () => audioRuntime.sfxBus, getReverbBus: () => audioRuntime.reverbBus,
    getSfxLoadPromise: () => audioRuntime.sfxLoadPromise, clearSfxLoadPromise: () => { audioRuntime.sfxLoadPromise = null; },
    flushPendingTutorialActionIfReady: (...a) => flushPendingTutorialActionIfReady(...a),
    distancePhrase: (...a) => distancePhrase(...a),
    getChkCalmMode: () => chkCalmMode,
    getChkHeadShadow: () => chkHeadShadow, getWelcomeCard: () => welcomeCard,
    getStoryState: () => storyState, getDevSim: () => devSim
  };
  const _learnAudio = _mod_LearnAudioPractice.createLearnAudioPracticeController(Object.assign({}, _learnSharedDeps, {
    startPracticeSession: (...a) => _learnHub.startPracticeSession(...a),
    startPracticeAttempt: (...a) => _learnHub.startPracticeAttempt(...a),
    repeatPracticeInstruction: (...a) => _learnHub.repeatPracticeInstruction(...a),
    pausePracticeSession: (...a) => _learnHub.pausePracticeSession(...a),
    resumePracticeSession: (...a) => _learnHub.resumePracticeSession(...a),
    exitPracticeSession: (...a) => _learnHub.exitPracticeSession(...a),
    openPracticeProgress: (...a) => _learnHub.openPracticeProgress(...a),
    openWhatDidIHear: (...a) => _learnHub.openWhatDidIHear(...a)
  }));
  const { practiceState, Llearn, schedulePannerCleanup, getPracticeCaptureRadiusM, getPracticeHomeRadiusM, getPracticeBoundaryMarginM, isPracticeExerciseWalking, getDirectionToPracticeHome, getPracticeCreatureId, getReadinessHintText, isPracticeActionAllowed, getCurrentPracticeObjective, scheduleLearningTimer, clearPracticeHoldTimer, clearPracticeSensorWatchdog, clearReadinessProgressTimer, stopLearningAudioNodesOnly, stopLearningSound, isListeningDependentExercise, isPracticeAudioReady, syncPracticeAnswerControls, markPracticeAudioStarted, retryPracticeAudio, enterPracticeAudioRecovery, playCreatureSpatialPreview, playPracticeHomeSpatialBeacon, playLearningSound, updateActivePracticePanners, showLearningView, syncLearningLabels, openLearningMenu, openSoundLibrary, openSoundCategoryList, openSoundLesson, openCreatureSoundExplorer, showSoundQuizSummary, openSoundQuiz, openSkillsMenu, isSensorDependentExercise, pickPracticeChoice, getPracticeAvailSpaceM, isPracticeOutOfBounds, isPracticeNearBoundary, getRemainingPracticeSpaceM, getPracticeSensorRequirements, isPracticeSafetyBlocked, schedulePracticeSensorWatchdog, showPracticeSafeOriginPrompt, retryPracticeSensors, scheduleReadinessProgressTimer, startMovementReadinessCheck } = _learnAudio;
  const _learnHub = _mod_LearnHubController.createLearnHubController(Object.assign({}, _learnSharedDeps, {
    practiceState,
    Llearn, schedulePannerCleanup, getPracticeCaptureRadiusM, getPracticeHomeRadiusM, getPracticeBoundaryMarginM, isPracticeExerciseWalking, getDirectionToPracticeHome, getPracticeCreatureId, getReadinessHintText, isPracticeActionAllowed, getCurrentPracticeObjective, scheduleLearningTimer, clearPracticeHoldTimer, clearPracticeSensorWatchdog, clearReadinessProgressTimer, stopLearningAudioNodesOnly, stopLearningSound, isListeningDependentExercise, isPracticeAudioReady, syncPracticeAnswerControls, markPracticeAudioStarted, retryPracticeAudio, enterPracticeAudioRecovery, playCreatureSpatialPreview, playPracticeHomeSpatialBeacon, playLearningSound, updateActivePracticePanners, showLearningView, syncLearningLabels, openLearningMenu, openSoundLibrary, openSoundCategoryList, openSoundLesson, openCreatureSoundExplorer, showSoundQuizSummary, openSoundQuiz, openSkillsMenu, isSensorDependentExercise, pickPracticeChoice, getPracticeAvailSpaceM, isPracticeOutOfBounds, isPracticeNearBoundary, getRemainingPracticeSpaceM, getPracticeSensorRequirements, isPracticeSafetyBlocked, schedulePracticeSensorWatchdog, showPracticeSafeOriginPrompt, retryPracticeSensors, scheduleReadinessProgressTimer, startMovementReadinessCheck
  }));
  const { startPracticeSession, startPracticeAttempt, playSpatialMemoryCue, playNearFarComparison, playPracticeLoopSound, evaluatePracticeAlignmentHold, checkPracticeBoundaryAfterStep, updatePracticeSession, evaluatePracticeAttempt, repeatPracticeInstruction, pausePracticeSession, resumePracticeSession, completePracticeSession, exitPracticeSession, openPracticeProgress, openWhatDidIHear } = _learnHub;
  // =========================================================================
  // 14. Interactive Fairytale Story Player & Character Reactions (Phase 1)
  // =========================================================================
  const _mod_StoryPlayer = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./story-player.js')
    : (window.SoundSeekersModules && window.SoundSeekersModules.StoryPlayer);
  if (!_mod_StoryPlayer || typeof _mod_StoryPlayer.createStoryPlayerController !== 'function') {
    throw new Error('SoundSeekers requires game/story-player.js to be loaded before game/app.js');
  }
  const _storyPlayer = _mod_StoryPlayer.createStoryPlayerController({
    $, state, storage, t, Llearn: (...a) => Llearn(...a), StoryBank, sounds, voice, DEV_SIM_ENABLED,
    announceSR: (...a) => announceSR(...a), speakSystem: (...a) => speakSystem(...a),
    focusSafely: (...a) => focusSafely(...a), restorePlayFocus: (...a) => restorePlayFocus(...a),
    syncModalIsolation: (...a) => syncModalIsolation(...a), syncWelcomeCard: (...a) => syncWelcomeCard(...a),
    setAttrIfChanged, setTextIfChanged, schedTimeout, clearSchedTimeout, nowPerf,
    ensureAudioRunning: (...a) => ensureAudioRunning(...a), initAudio: (...a) => initAudio(...a),
    stopAllVoice: (...a) => stopAllVoice(...a), stopFairytaleChorus: (...a) => stopFairytaleChorus(...a),
    playStorySfx: (...a) => playStorySfx(...a), stopStorySfx: (...a) => stopStorySfx(...a),
    exitPracticeSession: (...a) => exitPracticeSession(...a),
    flushPendingTutorialActionIfReady: (...a) => flushPendingTutorialActionIfReady(...a),
    isBrowsingMenus: (...a) => isBrowsingMenus(...a), renderCollection: (...a) => renderCollection(...a),
    setGameRunning: (...a) => setGameRunning(...a), startTutorial: (...a) => startTutorial(...a),
    switchTab: (...a) => switchTab(...a), rand,
    getDevSim: () => devSim, getPracticeState: () => practiceState, getWelcomeCard: () => welcomeCard,
    getTabCollection: () => tabCollection, getChkSpeech: () => chkSpeech, getChkSrMode: () => chkSrMode,
    getStorybookGrid: () => storybookGrid
  });
  const { storyState, getStoryUi, getStorySpeakerName, clearStoryTimers, stopStoryAudio, schedStoryTimer, buildStorySequence, getStoryClipText, renderStoryTranscript, renderStoryChoiceUI, syncStoryPlayerLocale, selectStoryChoice, finishStoryScene, showMissingStoryAudio, retryMissingStoryClip, readMissingStoryLine, continueMissingStoryLine, playStoryEventAt, resolveStoryCheckpointPosition, openStoryScene, pauseStoryPlayer, resumeStoryPlayer, stepBackStoryPlayer, restartStoryPlayer, isElementVisibleForFocus, closeStoryPlayer, playCharacterReaction } = _storyPlayer;


  if ($('btnOfflinePrepare')) {
    $('btnOfflinePrepare').addEventListener('click', () => {
      prepareOfflineAudioForLang(state.lang);
    });
  }

  function getOfflineLangDisplayName(doneLang, uiLang) {
    const table = {
      is: { is: 'íslenski', da: 'islandsk', en: 'Icelandic' },
      en: { is: 'enski', da: 'engelsk', en: 'English' },
      da: { is: 'danski', da: 'dansk', en: 'Danish' }
    };
    const row = table[doneLang];
    if (!row) return doneLang;
    return row[uiLang] || row.en;
  }

  function formatOfflinePrepStatus(msg, prepState, LL) {
    if (msg.type === 'OFFLINE_PREP_PROGRESS') {
      return LL.offlineDownloading ? LL.offlineDownloading(msg.completedCount || 0, msg.totalCount || 0) : null;
    }
    if (msg.type !== 'OFFLINE_PREP_RESULT') return null;
    if (msg.quotaExceeded) return LL.offlineQuotaFull || null;
    if (!msg.ok) return LL.offlineInterrupted || null;
    if (prepState.missingChapters > 0) return LL.offlinePartial ? LL.offlinePartial(prepState.missingChapters) : null;
    if (!LL.offlineReady) return null;
    const doneLang = msg.lang || state.lang;
    return LL.offlineReady(getOfflineLangDisplayName(doneLang, state.lang));
  }

  function handleServiceWorkerMessage(ev) {
    const msg = ev && ev.data;
    if (!msg || typeof msg !== 'object') return;
    // Ignore stale progress/result messages from an earlier language or superseded request
    const prepState = _OpsLifecycle.getOfflinePrepState();
    if (msg.requestId !== undefined && msg.requestId !== null && msg.requestId !== prepState.reqId) return;
    if (msg.lang && msg.lang !== state.lang) return;
    const statusEl = $('offlinePrepStatus');
    if (!statusEl) return;
    const nextText = formatOfflinePrepStatus(msg, prepState, Llearn());
    if (nextText) setTextIfChanged(statusEl, nextText);
  }

  // Boot cleanly in Icelandic (Indoor Mode by default, restoring saved preferences)
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    if (typeof navigator.serviceWorker.addEventListener === 'function') {
      navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessage);
    }
    navigator.serviceWorker.register('./sw.js').then(() => {
      prepareOfflineAudioForLang(state.lang);
    }).catch((err) => { void err; });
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
  } catch (_) { void _; /* expected optional API / best-effort teardown */ }
  tryImportShareFromUrl();
  try {
    if (typeof location !== 'undefined' && /[?&]clean=/.test(location.search || '') && typeof history !== 'undefined' && typeof history.replaceState === 'function') {
      history.replaceState(null, '', location.pathname);
    }
  } catch (_) { void _; /* expected optional API / best-effort teardown */ }
})();

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const PlayTick = require('../game/play-tick.js');

test('PlayTick pure classifiers: play eligibility & timer gates', () => {
  const { isPlayActive, isRoaming, isOutdoorModePlay, areTimersActive } = PlayTick.pure;
  assert.equal(isPlayActive({ running: true, activeRiddle: null, activeMovement: null }, true), true);
  assert.equal(isPlayActive({ running: false, activeRiddle: null, activeMovement: null }, true), false);
  assert.equal(isPlayActive({ running: true, activeRiddle: {}, activeMovement: null }, true), false);
  assert.equal(isPlayActive({ running: true, activeRiddle: null, activeMovement: null }, false), false);
  assert.equal(isRoaming({ running: true, activeRiddle: null, activeMovement: null, callHomeActive: false }, true), true);
  assert.equal(isRoaming({ running: true, activeRiddle: null, activeMovement: null, callHomeActive: true }, true), false);
  assert.equal(isOutdoorModePlay({ running: true, mode: 'gps', outdoorAreaMode: 'linear', tutorialStep: 0, callHomeActive: false }, true, 'linear'), true);
  assert.equal(isOutdoorModePlay({ running: true, mode: 'indoor', outdoorAreaMode: 'linear', tutorialStep: 0, callHomeActive: false }, true, 'linear'), false);
  assert.equal(areTimersActive(
    { running: true, activeRiddle: null, activeMovement: null, tutorialStep: 0, settingsOpen: false, collectionOpen: false, quickDrawerOpen: false, levelBannerOpen: false, callHomeActive: false },
    { audioReady: true, gpsReady: true, portalEscortFull: false }
  ), true);
  assert.equal(areTimersActive(
    { running: true, activeRiddle: null, activeMovement: null, tutorialStep: 0, settingsOpen: true, collectionOpen: false, quickDrawerOpen: false, levelBannerOpen: false, callHomeActive: false },
    { audioReady: true, gpsReady: true, portalEscortFull: false }
  ), false);
});

test('PlayTick pure classifiers: indoor sensor watchdog stall classification', () => {
  const { classifyIndoorStallReason } = PlayTick.pure;
  assert.equal(classifyIndoorStallReason(false, 8000, 8000, true, false, 0), 'no_first_sensor_sample');
  assert.equal(classifyIndoorStallReason(false, 8000, 1000, true, false, 0), 'motion_sensor_stall');
  assert.equal(classifyIndoorStallReason(false, 4000, 4000, true, false, 0), null);
  assert.equal(classifyIndoorStallReason(true, 6000, 6000, true, false, 0), 'sensor_stall');
  assert.equal(classifyIndoorStallReason(true, 6000, 1000, true, false, 0), 'motion_sensor_stall');
  assert.equal(classifyIndoorStallReason(true, 1000, 8000, true, false, 0), 'heading_sensor_stall');
  assert.equal(classifyIndoorStallReason(true, 1000, 8000, true, true, 0), null);
  assert.equal(classifyIndoorStallReason(true, 1000, 1000, true, true, 6000), 'sensor_stall');
});

test('PlayTick pure classifiers: target auto-announce tiers, home beacon, tutorial transitions', () => {
  const { classifyTargetAutoAnnounce, selectHomeBeaconMode, computeTutorialTransition } = PlayTick.pure;
  assert.equal(classifyTargetAutoAnnounce({ announcedNear: false }, 0.5, 1.0, 2.0, 4.0, 500, false), 'near');
  assert.equal(classifyTargetAutoAnnounce({ announcedNear: false }, 0.9, 1.0, 2.0, 4.0, 1300, false), 'near');
  assert.equal(classifyTargetAutoAnnounce({ announcedNear: false }, 0.9, 1.0, 2.0, 4.0, 500, false), null);
  assert.equal(classifyTargetAutoAnnounce({ announcedClose: false }, 1.5, 1.0, 2.0, 4.0, 1600, false), 'close');
  assert.equal(classifyTargetAutoAnnounce({ announcedFar: false }, 3.0, 1.0, 2.0, 4.0, 2600, true), 'far');

  const dHome = { isHomePortalActive: () => true, chkHomeAnchor: { checked: true } };
  assert.equal(selectHomeBeaconMode(dHome, { callHomeActive: true, carriedCreatures: [] }, 5, 1000), 'call_home');
  assert.equal(selectHomeBeaconMode(dHome, { callHomeActive: false, carriedCreatures: [{}], portalBeaconHoldUntil: 0 }, 5, 1000), 'portal');
  assert.equal(selectHomeBeaconMode(dHome, { callHomeActive: false, carriedCreatures: [], portalBeaconHoldUntil: 0 }, 5, 1000), 'anchor');
  assert.equal(selectHomeBeaconMode(dHome, { callHomeActive: false, carriedCreatures: [], portalBeaconHoldUntil: 0 }, 1.0, 1000), null);

  assert.equal(computeTutorialTransition({ tutorialStep: 1, tutorialStartDist: 4 }, 90, 0.8, 1.0), 'arrive');
  assert.equal(computeTutorialTransition({ tutorialStep: 1, tutorialStartDist: 4 }, 20, 3.0, 1.0), 'align');
  assert.equal(computeTutorialTransition({ tutorialStep: 2, tutorialStartDist: 4 }, 20, 3.1, 1.0), 'advance');
  assert.equal(computeTutorialTransition({ tutorialStep: 2, tutorialStartDist: 4 }, 20, 3.5, 1.0), null);
});

test('PlayTick controller reset/dispose is idempotent and handles missing deps error', () => {
  assert.throws(() => PlayTick.createPlayTickController(null), /deps object is required/);
  const ctrl = PlayTick.createPlayTickController({});
  ctrl.reset();
  ctrl.dispose();
  ctrl.dispose();
});

test('PlayTick GPS recovery sequence uses getter/setter instead of ++function NaN bug', () => {
  let seq = 0;
  let capturedOnEnd = null;
  const spoken = [];
  const state = {
    mode: 'gps',
    lang: 'en',
    running: true,
    gpsUnreliableAnnounced: true,
    gpsSignalLost: false,
    lastDisplayedReady: true,
    lastTickAt: 0,
    levelBannerOpen: false,
    tutorialStep: 0,
    activeRiddle: null,
    activeMovement: null,
    callHomeActive: false,
    settingsOpen: false,
    collectionOpen: false,
    quickDrawerOpen: false,
    pendingRespawns: [],
    targets: [],
    player: { x: 0, y: 0, heading: 0 },
    parkCenter: { x: 0, y: 0 },
    boundaryPriorityUntil: 0
  };
  const ctrl = PlayTick.createPlayTickController({
    state,
    relativeAngleDeg: () => 0,
    AudioWorld: { evaluatePlayerBoundary: () => false },
    isIndoorRoomActive: () => false,
    hasActiveCustomZone: () => false,
    isHomePortalActive: () => false,
    isVoiceSpeaking: () => false,
    hasActiveLinearRoute: () => false,
    chkHomeAnchor: { checked: false },
    chkAmbientBreeze: { checked: false },
    get_indoorTracker: () => null,
    get_inBeckonSyncTick: () => false,
    nowPerf: () => 1000,
    creatureWanderSpeed: () => 0,
    activePlayRadiusM: () => 25,
    isPortalDeliveryPending: () => false,
    updateContinuousSpeechDucking: () => {},
    isPositionConfirmationRequired: () => false,
    isBrowsingMenus: () => false,
    isAudioRecoveryBlocking: () => false,
    get_audioCtx: () => ({ state: 'running' }),
    get_voiceBus: () => ({}),
    isGpsReady: () => true,
    get_gpsRecoveryAnnounceSeq: () => seq,
    set_gpsRecoveryAnnounceSeq: (v) => { seq = v; return v; },
    get_inBeckonSyncTick: () => false,
    getActiveLevelRules: () => ({ calmMode: true, latePolicy: 'full' }),
    getCurrentAdventureObjectiveReminder: () => 'Follow the owl!',
    t: () => ({ msgGpsRecovered: 'GPS back', msgGpsRecoveredObjective: (r) => `GPS back. ${r}` }),
    chkSrMode: { checked: false },
    chkSpeech: { checked: true },
    EMBEDDED_AUDIO: { tts: { 'en|sys|gps_recovered': 'stub' } },
    speakSystem: (msg, pri, keys, q, onEnd) => { spoken.push(msg); if (onEnd) capturedOnEnd = onEnd; },
    getNearestUnfound: () => null,
    captureRadius: () => 1.0,
    getOutdoorSpawnRange: () => ({ maxM: 20 }),
    getActiveNavigationDestination: () => null,
    chkFocusSparkle: { checked: false },
    headsetMode: 'off',
    updateMediaMetadata: () => {},
    renderUI: () => {},
    get_homePanner: () => null
  });
  ctrl.tick();
  assert.equal(seq, 1, 'gpsRecoveryAnnounceSeq must increment cleanly to 1 (not NaN)');
  assert.ok(typeof capturedOnEnd === 'function', 'onClipEnd callback should be registered');
  capturedOnEnd();
  assert.equal(spoken.length, 2, 'follow-up objective reminder must fire when seq matches');
  assert.equal(spoken[0], 'GPS back. Follow the owl!');
  assert.equal(spoken[1], 'Follow the owl!');
  // Stale callback after seq bump must be ignored
  seq = 2;
  capturedOnEnd();
  assert.equal(spoken.length, 2, 'stale callback must not speak after seq increments');
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const StoryPlayerMod = require('../game/story-player.js');
const LearnAudioMod = require('../game/learn-audio-practice.js');
const LearnHubMod = require('../game/learn-hub-controller.js');
const BugReporterMod = require('../game/ops-bug-reporter.js');
const ShareLinksMod = require('../game/ops-share-links.js');
const LinearRouteMod = require('../game/play-linear-route.js');
const CustomZoneMod = require('../game/play-custom-zone.js');

const noop = () => {};

test('Wave 1 modules fail fast when deps object is missing', () => {
  assert.throws(() => StoryPlayerMod.createStoryPlayerController(), /deps object is required/);
  assert.throws(() => LearnAudioMod.createLearnAudioPracticeController(), /deps object is required/);
  assert.throws(() => LearnHubMod.createLearnHubController(), /deps object is required/);
  assert.throws(() => BugReporterMod.createBugReporterController(), /deps object is required/);
  assert.throws(() => ShareLinksMod.createShareLinksController(), /deps object is required/);
  assert.throws(() => LinearRouteMod.createLinearRouteController(), /deps object is required/);
  assert.throws(() => CustomZoneMod.createCustomZoneController(), /deps object is required/);
});

test('ops-bug-reporter scrubs sensitive coordinates, validates ACKs, and resets cleanly', () => {
  const saved = [];
  const ctrl = BugReporterMod.createBugReporterController({
    $: () => null,
    state: { lang: 'en', mode: 'indoor' },
    storage: {
      loadPendingReports: () => saved.slice(),
      savePendingReports: (list) => { saved.length = 0; saved.push(...list); return true; }
    },
    safeStore: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    t: () => ({ reportSentOk: (id) => `ok:${id}`, reportQueueFull: 'full', reportSendFailed: 'fail', msgSaveFailed: 'savefail' }),
    addLog: noop,
    speakSystem: noop,
    setTextIfChanged: noop,
    BUG_REPORT_ENDPOINT: 'https://example.invalid/report',
    MAX_PENDING_BUG_REPORTS: 5,
    PENDING_REPORT_KEY: 'pending_test',
    buildTransmissibleDiagnostics: () => ({}),
    getGeneralPlatformCategory: () => 'desktop',
    inferReportCategory: () => 'bug',
    isBrowsingMenus: () => false,
    nowEpoch: () => 1700000000000,
    haptic: noop,
    playHeadsetAck: noop,
    sanitizeSafeDiagnosticsObject: (o) => o,
    getBugReportNoteInput: () => null,
    getBetaReportNoteInput: () => null,
    getReportStatusText: () => null,
    getBetaReportStatusText: () => null,
    getBtnSendReport: () => null,
    getBtnBetaSendReport: () => null,
    getChkSrMode: () => null
  });

  const scrubbed = ctrl.scrubReportCoords('At 64.1466, -21.9426 https://example.com/?share=abcdef12345 room:"Living"');
  assert.ok(!scrubbed.includes('64.1466'), 'decimal lat must be scrubbed');
  assert.ok(!scrubbed.includes('21.9426'), 'decimal lon must be scrubbed');
  assert.ok(!scrubbed.includes('https://'), 'URL must be scrubbed');
  assert.ok(!scrubbed.includes('Living'), 'private room name must be scrubbed');

  assert.equal(ctrl.isValidBugReportAck({ ok: true, status: 200 }, { ok: true, id: 'abc-123' }), true);
  assert.equal(ctrl.isValidBugReportAck({ ok: true, status: 200 }, { ok: false }), false);
  assert.equal(ctrl.isValidBugReportAck({ ok: true, status: 200 }, null), false);

  ctrl.reset();
  ctrl.dispose();
});

test('ops-share-links builds share URLs and guards linear/zone focus fallback getter', () => {
  const ctrl = ShareLinksMod.createShareLinksController({
    state: { outdoorAreaMode: 'linear' },
    t: () => ({ msgImportInvalid: 'invalid' }),
    speakSystem: noop,
    focusSafely: noop,
    isFocusInside: () => false,
    setTextIfChanged: noop,
    playHeadsetAck: noop,
    Geo: {},
    OSM_PRESETS: { klambratun: { lat: 64.14, lon: -21.91 } },
    computeLatLonPathMeters: () => 0,
    computePolygonMetrics: () => null,
    decodeOutdoorSharePayload: () => null,
    encodeOutdoorSharePayload: () => 'CODE123',
    gpsToMeters: () => ({ x: 0, y: 0 }),
    isHomePortalActive: () => false,
    isPolygonSelfIntersecting: () => false,
    metersOffsetToLatLon: () => ({ lat: 0, lon: 0 }),
    nowEpoch: () => 1700000000000,
    savePrefs: noop,
    spawnParkTargets: noop,
    syncOutdoorModeUI: noop,
    renderUI: noop,
    loadCustomZoneById: noop,
    loadLinearRouteById: noop,
    loadSavedCustomZones: () => [],
    loadSavedLinearRoutes: () => [],
    saveCustomZoneRecord: () => true,
    saveLinearRouteRecord: () => true,
    renderCustomZoneUI: noop,
    renderLinearRouteUI: noop,
    setLastCustomZonesSig: noop,
    setLastLinearRoutesSig: noop,
    getBtnStart: () => null,
    getBtnZoneStart: () => null,
    getBtnLinearStart: () => null,
    getOutdoorImportInput: () => null,
    getOutdoorImportRow: () => null,
    getShareImportBanner: () => null,
    getShareImportBannerText: () => null
  });

  assert.equal(ctrl.buildShareLink('TESTCODE'), 'https://kelipeli.github.io/hljodleit/?share=TESTCODE');
  assert.equal(ctrl.importOutdoorShareString('invalid', { silent: true }), false);
  ctrl.closeOutdoorImport(true);
  ctrl.reset();
  ctrl.dispose();
});

test('play-linear-route and play-custom-zone expose active checks, reset, and dispose', () => {
  const state = {
    linearRoute: { activeRoute: null, localLine: [] },
    customZone: { activeZone: null, localPoly: [] }
  };
  const baseDeps = {
    $: () => null, state, storage: {}, t: () => ({}), GpsNav: {},
    closeOutdoorImport: noop, drawRadar: noop, explainRecordingGpsUnavailable: noop,
    focusSafely: noop, getCurrentEarthLatLon: () => null, gpsToMeters: () => ({ x: 0, y: 0 }),
    haptic: noop, isFocusInside: () => false, isHomePortalActive: () => false, nowEpoch: () => 0,
    renderUI: noop, savePrefs: noop, setAttrIfChanged: noop, setGameRunning: noop,
    setLabelWithIcon: noop, setTextIfChanged: noop, spawnParkTargets: noop, speakSystem: noop,
    syncOutdoorModeUI: noop, updateGpsStatusUI: noop
  };
  const linear = LinearRouteMod.createLinearRouteController({
    ...baseDeps,
    computeLatLonPathMeters: () => 0, getPolylineTurnVertices: () => [],
    playLinearAutoTurnPing: noop, resetCustomZoneDraft: noop, setValIfChanged: noop,
    shareLinearRouteById: noop, simplifyLinearRoutePoints: (pts) => pts,
    syncRecordingWakeAndMedia: noop,
    getBtnLinearCancel: () => null, getBtnLinearFinish: () => null, getBtnLinearImportToggle: () => null,
    getBtnLinearMarkPt: () => null, getBtnLinearStart: () => null, getBtnLinearUndoPt: () => null,
    getBtnLinearUseOsm: () => null, getLinearClearActiveWrap: () => null, getLinearRouteIdleRow: () => null,
    getLinearRouteList: () => null, getLinearRouteNameInput: () => null, getLinearRouteNameRow: () => null,
    getLinearRouteRecordRow: () => null, getLinearRouteStatus: () => null, getLinearTurnAngleSelect: () => null
  });
  const zone = CustomZoneMod.createCustomZoneController({
    ...baseDeps,
    Geo: {}, OSM_PRESETS: {}, addLog: noop, computePolygonMetrics: () => null,
    hasLiveGpsFixForRecording: () => false, metersOffsetToLatLon: () => ({ lat: 0, lon: 0 }),
    releaseWakeLock: noop, requestWakeLock: noop, resetLinearRouteDraft: noop,
    shareCustomZoneById: noop, startMediaAnchor: noop, stopMediaAnchor: noop,
    getBtnZoneCancelHome: () => null, getBtnZoneCancelRecord: () => null, getBtnZoneFinishCorners: () => null,
    getBtnZoneHomeCenter: () => null, getBtnZoneHomeHere: () => null, getBtnZoneImportToggle: () => null,
    getBtnZoneMarkCorner: () => null, getBtnZoneMoveHome: () => null, getBtnZoneStart: () => null,
    getBtnZoneUndoCorner: () => null, getCustomZoneHomePrompt: () => null, getCustomZoneHomeStep: () => null,
    getCustomZoneIdleRow: () => null, getCustomZoneList: () => null, getCustomZoneMoveHomeWrap: () => null,
    getCustomZoneNameInput: () => null, getCustomZoneNameRow: () => null, getCustomZoneRecordRow: () => null,
    getCustomZoneStatus: () => null
  });

  assert.equal(linear.hasActiveLinearRoute(), false);
  state.linearRoute.activeRoute = { id: 'r1' };
  state.linearRoute.localLine = [{ x: 0, y: 0 }, { x: 10, y: 0 }];
  assert.equal(linear.hasActiveLinearRoute(), true);

  assert.equal(zone.hasActiveCustomZone(), false);
  state.customZone.activeZone = { id: 'z1' };
  state.customZone.localPoly = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }];
  assert.equal(zone.hasActiveCustomZone(), true);

  linear.reset();
  linear.dispose();
  zone.reset();
  zone.dispose();
});

test('learn-audio-practice, learn-hub-controller, and story-player initialize, expose state, reset, and dispose', () => {
  const shared = {
    $: () => null, state: { lang: 'en', mode: 'indoor', running: false, player: { x: 0, y: 0, heading: 0 } },
    storage: {}, t: () => ({}), CREATURES: [], I18N: { en: {} }, HELP_CONTENT: { en: {} },
    HljodleitRules: {}, DEV_SIM_ENABLED: false, SOUND_CATEGORIES: [], SOUND_LESSONS: [],
    SOUND_QUIZ_ITEMS: [], PRACTICE_EXERCISES: [], HeadShadowPanner: {}, learningSounds: {}, soundHistory: [],
    captureRadius: () => 1.5, directionPhrase: () => '', distancePhrase: () => '',
    ensureAudioRunning: noop, focusSafely: noop, flushPendingTutorialActionIfReady: noop,
    getCreatureFact: () => '', getCreatureSfxBuffer: () => null, getCreatureSfxId: () => '',
    getCreatureSfxNormGain: () => 1, indoorPdr: {}, initAudio: noop,
    isElementFocusableVisible: () => false, isIndoorRoomActive: () => false, loadEmbeddedSfx: noop,
    normalizeDeg: (d) => d, nowPerf: () => 0, rand: () => 0.5, relativeAngleDeg: () => 0,
    requestMotionPermissions: noop, restorePlayFocus: noop, schedTimeout: () => 1, clearSchedTimeout: noop,
    setGameRunning: noop, setTextIfChanged: noop, speakSystem: noop, syncModalIsolation: noop,
    syncWelcomeCard: noop, attachIndoorOrientationListeners: noop, closeStoryPlayer: noop, startTutorial: noop,
    getAudioCtx: () => null, getSfxBus: () => null, getReverbBus: () => null,
    getSfxLoadPromise: () => null, clearSfxLoadPromise: noop,
    getChkCalmMode: () => null, getChkHeadShadow: () => null, getWelcomeCard: () => null,
    getStoryState: () => ({ open: false }), getDevSim: () => ({})
  };
  const learnAudio = LearnAudioMod.createLearnAudioPracticeController({
    ...shared,
    startPracticeSession: noop, startPracticeAttempt: noop, repeatPracticeInstruction: noop,
    pausePracticeSession: noop, resumePracticeSession: noop, exitPracticeSession: noop,
    openPracticeProgress: noop, openWhatDidIHear: noop
  });
  const learnHub = LearnHubMod.createLearnHubController({ ...shared, ...learnAudio });
  const story = StoryPlayerMod.createStoryPlayerController({
    $: () => null, state: shared.state, storage: {}, t: () => ({}), Llearn: () => ({}),
    StoryBank: {}, sounds: {}, voice: {}, DEV_SIM_ENABLED: false,
    announceSR: noop, speakSystem: noop, focusSafely: noop, restorePlayFocus: noop,
    syncModalIsolation: noop, syncWelcomeCard: noop, setAttrIfChanged: noop, setTextIfChanged: noop,
    schedTimeout: () => 1, clearSchedTimeout: noop, nowPerf: () => 0,
    ensureAudioRunning: noop, initAudio: noop, stopAllVoice: noop, stopFairytaleChorus: noop,
    playStorySfx: noop, stopStorySfx: noop, exitPracticeSession: noop,
    flushPendingTutorialActionIfReady: noop, isBrowsingMenus: () => false, renderCollection: noop,
    setGameRunning: noop, startTutorial: noop, switchTab: noop, rand: () => 0.5,
    getDevSim: () => ({}), getPracticeState: () => learnAudio.practiceState,
    getWelcomeCard: () => null, getTabCollection: () => null, getChkSpeech: () => null,
    getChkSrMode: () => null, getStorybookGrid: () => null
  });

  assert.equal(learnAudio.practiceState.open, false);
  assert.equal(story.storyState.open, false);
  assert.equal(typeof learnHub.startPracticeSession, 'function');
  assert.equal(typeof learnHub.evaluatePracticeAttempt, 'function');

  learnHub.reset();
  learnHub.dispose();
  learnAudio.reset();
  learnAudio.dispose();
  story.reset();
  story.dispose();
});

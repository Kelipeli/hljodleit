'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const OpsLifecycleMod = require('../game/ops-lifecycle.js');
const LearnAudioPracticeMod = require('../game/learn-audio-practice.js');
const StorageMod = require('../game/storage.js');
const OpsBugReporterMod = require('../game/ops-bug-reporter.js');
const PlayTickMod = require('../game/play-tick.js');

test('ops-lifecycle handles omitted targetLang, exposes getOfflinePrepState(), and invalidates via cancelOfflinePrep()', async () => {
  const statusEl = { textContent: 'downloading' };
  const ctrl = OpsLifecycleMod.createOpsLifecycleController({
    state: { lang: 'en' },
    Llearn: () => ({ offlineUnavailable: 'unavailable' }),
    $: (id) => (id === 'offlinePrepStatus' ? statusEl : null),
    setTextIfChanged: (el, txt) => { el.textContent = txt; }
  });
  ctrl.reset();
  assert.deepEqual(ctrl.getOfflinePrepState(), { reqId: 0, lang: null, missingChapters: 0 });
  const ok = await ctrl.prepareOfflineAudioForLang(); // no args -> must NOT throw ReferenceError
  assert.equal(ok, false);
  const afterRun = ctrl.getOfflinePrepState();
  assert.equal(afterRun.reqId, 1);
  assert.equal(afterRun.lang, 'en');
  ctrl.cancelOfflinePrep();
  const afterCancel = ctrl.getOfflinePrepState();
  assert.equal(afterCancel.reqId, 2);
  assert.equal(afterCancel.lang, null);
  assert.equal(afterCancel.missingChapters, 0);
  assert.equal(statusEl.textContent, '');
});

test('learn-audio-practice default parameters work cleanly when optional arguments are omitted', () => {
  const ctrl = LearnAudioPracticeMod.createLearnAudioPracticeController({
    state: { indoorRadiusM: 5, indoorRoom: { halfW: 3, halfL: 4 }, strideM: 0.52 },
    isIndoorRoomActive: () => false
  });
  ctrl.practiceState.mvType = 'steps';
  ctrl.practiceState.practicePlayer.x = 1;
  ctrl.practiceState.practicePlayer.y = 0;
  assert.equal(ctrl.isPracticeExerciseWalking('movement_practice'), true);
  assert.equal(ctrl.getRemainingPracticeSpaceM(), 4);
  assert.deepEqual(ctrl.getPracticeSensorRequirements('movement_practice'), { needsHeading: false, needsAccel: true });
  ctrl.dispose();
});

test('storage.js loadStoryProgress() quarantines corrupt JSON under __corrupt_backup', () => {
  const backing = new Map();
  const mockStore = {
    getItem: (k) => (backing.has(k) ? backing.get(k) : null),
    setItem: (k, v) => { backing.set(k, String(v)); },
    removeItem: (k) => { backing.delete(k); }
  };
  const events = [];
  const st = StorageMod.createStorage(mockStore, {
    onCorruptRead: (key, backupKey) => events.push({ key, backupKey })
  });
  backing.set(StorageMod.KEYS.STORY_PROGRESS, '{corrupt-story');
  const prog = st.loadStoryProgress('age6to12');
  assert.equal(typeof prog, 'object');
  assert.equal(backing.get(`${StorageMod.KEYS.STORY_PROGRESS}__corrupt_backup`), '{corrupt-story');
  assert.equal(events.length, 1);
  assert.equal(events[0].key, StorageMod.KEYS.STORY_PROGRESS);
});

test('ops-bug-reporter logs storage diagnostics via injected recordDiag on corrupt pending queue', () => {
  const logs = [];
  const ctrl = OpsBugReporterMod.createBugReporterController({
    $: () => null,
    t: () => ({}),
    state: { lang: 'en', mode: 'indoor' },
    safeStore: { getItem: () => '{bad-json', setItem() {}, removeItem() {} },
    PENDING_REPORT_KEY: 'soundseekers_pending_report_v1',
    MAX_PENDING_BUG_REPORTS: 5,
    getBugReportNoteInput: () => null,
    getBetaReportNoteInput: () => null,
    getReportStatusText: () => null,
    getBetaReportStatusText: () => null,
    getBtnSendReport: () => null,
    getBtnBetaSendReport: () => null,
    getChkSrMode: () => null,
    recordDiag: (tag, msg) => logs.push({ tag, msg })
  });
  const res = ctrl.loadPendingBugReports();
  assert.deepEqual(res, []);
  assert.ok(logs.length >= 1);
  assert.ok(logs.every((l) => l.tag === 'storage'));
});

test('play-tick.js tick() runs safely in pure Node when document is undefined', () => {
  assert.equal(typeof globalThis.document, 'undefined');
  const state = {
    mode: 'indoor',
    running: true,
    tutorialStep: 0,
    activeRiddle: null,
    activeMovement: null,
    indoorFallbackControls: false,
    introAwaitingChoice: false,
    settingsOpen: false,
    collectionOpen: false,
    quickDrawerOpen: false,
    levelBannerOpen: false,
    callHomeActive: false,
    indoorSensorWatchdogAnchorAt: 0,
    lastMotionEventAt: 1000,
    lastOrientationPacketAt: 1000,
    lastGyroValidAt: 1000,
    indoorSensorGapWindow: [],
    lastTickAt: 950,
    targets: [],
    pendingRespawns: [],
    player: { x: 0, y: 0, heading: 0 },
    parkCenter: { x: 0, y: 0 },
    indoorRadiusM: 5,
    indoorRoom: { halfW: 3, halfL: 4 }
  };
  const noop = () => {};
  const ctrl = PlayTickMod.createPlayTickController({
    state,
    nowPerf: () => 1000,
    creatureWanderSpeed: () => 0,
    activePlayRadiusM: () => 5,
    isPortalDeliveryPending: () => false,
    updateContinuousSpeechDucking: noop,
    isBrowsingMenus: () => false,
    isAudioRecoveryBlocking: () => false,
    get_indoorTracker: () => null,
    isPositionConfirmationRequired: () => false,
    isIndoorMovementAllowed: () => false,
    isAudioReady: () => true,
    isGpsReady: () => true,
    get_audioCtx: () => null,
    get_homePanner: () => null,
    get_indoorPdr: () => null,
    get_inBeckonSyncTick: () => false,
    captureRadius: () => 1,
    getActiveLevelRules: () => ({}),
    getNearestUnfound: () => null,
    getOutdoorSpawnRange: () => ({ minM: 5, maxM: 20 }),
    isIndoorRoomActive: () => false,
    isPlayerOutsideIndoorBounds: () => false,
    renderUI: noop,
    updateIndoorSensorStatus: noop,
    syncPositionRecoveryUI: noop,
    checkAudioRecovery: noop,
    isAudioContextRunning: () => false,
    chkSrMode: { checked: false },
    chkHeadShadow: { checked: false }
  });
  assert.doesNotThrow(() => ctrl.tick());
  ctrl.dispose();
});

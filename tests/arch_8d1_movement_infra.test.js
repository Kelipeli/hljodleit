'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const SensorProviderMod = require('../engine/sensor-provider.js');
const IndoorSessionMod = require('../engine/indoor-session.js');
const PlaySensorsMod = require('../game/play-sensors.js');
const PlayControlsMod = require('../game/play-controls.js');
const PlayMovementMod = require('../game/play-movement.js');

function noop() {}

function makeSensorsDeps(overrides = {}) {
  const calls = [];
  const state = {
    mode: 'indoor',
    running: true,
    sessionConfigured: true,
    wasHiddenWhileRunning: false,
    indoorPlayMode: 'room',
    indoorRoom: { widthM: 4, lengthM: 4, halfW: 2, halfL: 2, legDistM: 0, legSteps: 0 },
    indoorRadiusM: 5,
    indoorHeadingMode: 'compass',
    indoorStepSens: 'medium',
    indoorStepTick: true,
    strideM: 0.6,
    strideActiveSource: 'preset',
    personalSwingRef: null,
    adaptiveStride: true,
    hasAbsoluteCompass: false,
    hasOrientationHeading: false,
    relativeFallbackOffsetDeg: 0,
    headingOffsetDeg: 0,
    headingMode: 'compass',
    indoorOriginDeg: null,
    lastAbsoluteOrientationAt: 0,
    lastOrientationAt: 0,
    lastOrientationPacketAt: 0,
    lastMotionEventAt: 0,
    lastGyroValidAt: 0,
    lastRawCompassDeg: null,
    lastGyroRawCompassDeg: null,
    lastHeadingTickAt: 0,
    lastTickAt: 0,
    lastIndoorStepAt: 0,
    lastShakeAt: 0,
    outdoorMotionSeenAt: 0,
    lastOutdoorStepAt: 0,
    jumpLureM: 0.5,
    permissions: { motion: 'unknown', orientation: 'unknown' },
    player: { x: 0, y: 0, heading: 0 },
    parkCenter: { x: 0, y: 0 },
    strideCal: { active: false, steps: 0, stepSwings: [] },
    activeMovement: null,
    activeRiddle: null,
    indoorTrackingConfidence: 'high'
  };
  let nowMs = 1000;
  let motionCount = 0;
  const cache = { a: NaN, b: NaN, g: NaN, s: NaN, h: 0 };
  const pdr = {
    headingDeg: 0,
    hasGyro: false,
    shouldUseOrientationFallback: () => true,
    markFallbackToOrientation: () => { calls.push('markFallback'); pdr.hasGyro = false; },
    onOrientationFallback: () => { calls.push('onOrientationFallback'); },
    noteExternalTurnRate: (r) => calls.push(['turnRate', Math.round(r)]),
    clearPendingMotion: () => calls.push('clearPendingMotion'),
    update: () => ({ hasValidAccel: true, hasValidRot: false, gyroUpdated: false, gyroStationary: false, gyroFrozen: false, step: false, jump: false, shake: false, headingDeg: pdr.headingDeg })
  };
  const base = {
    DEV_SIM_ENABLED: false,
    PdrMotion: {
      detectGravityPolaritySign: () => 1,
      computeTiltCompensatedHeading: (a, b, g, s) => ((360 - a + s) % 360 + 360) % 360
    },
    activePlayRadiusM: () => 5,
    beckonNearestCreature: () => false,
    captureCurrentIndoorReference: () => ({ x: state.player.x, y: state.player.y, heading: state.player.heading }),
    chkShakeGreet: { checked: false },
    get_devSim: () => ({ sensorsUnavailable: false, permissions: { motion: null, orientation: null }, polaritySign: undefined }),
    dismissLevelBanner: () => calls.push('dismissLevelBanner'),
    evaluateAndAnnounceBoundary: () => { calls.push('boundary'); return false; },
    feedMovementHeading: (h) => calls.push(['feedHeading', h]),
    handleDeviceMotionEvent: noop,
    handleOrientation: noop,
    hasUnobservedMotionSample: () => true,
    get_indoorDriftLeash: () => ({ onStep: (len, h) => calls.push(['leashStep', len, h]) }),
    get_indoorPdr: () => pdr,
    get_outdoorPdr: () => pdr,
    get_indoorTracker: () => ({
      onObservedMotionWhileSuspended: () => calls.push('obsSuspended'),
      updateLiveReference: () => calls.push('updateLiveRef')
    }),
    interactWithNearest: () => calls.push('interact'),
    isBrowsingMenus: () => false,
    isIndoorMovementAllowed: () => true,
    isIndoorRoomActive: () => state.indoorPlayMode === 'room',
    isIndoorRoomRecording: () => false,
    isPortalDeliveryPending: () => false,
    get_lastTiltAlpha: () => cache.a,
    get_lastTiltBeta: () => cache.b,
    get_lastTiltGamma: () => cache.g,
    get_lastTiltScreen: () => cache.s,
    get_lastTiltHeading: () => cache.h,
    set_lastTiltAlpha: (v) => { cache.a = v; },
    set_lastTiltBeta: (v) => { cache.b = v; },
    set_lastTiltGamma: (v) => { cache.g = v; },
    set_lastTiltScreen: (v) => { cache.s = v; },
    set_lastTiltHeading: (v) => { cache.h = v; },
    get_motionEventCount: () => motionCount,
    set_motionEventCount: (v) => { motionCount = v; },
    normalizeDeg: (d) => (((d % 360) + 360) % 360),
    nowPerf: () => nowMs,
    playFootstepSound: () => calls.push('footstep'),
    playIndoorJumpFallbackChime: () => calls.push('jumpChime'),
    get_practiceState: () => null,
    recordDiag: (k, m) => calls.push(['diag', k, m]),
    recordIndoorMotionGap: (n, prev) => calls.push(['gap', n, prev]),
    recordMovementAction: (a) => calls.push(['mvAction', a]),
    recordPlayerMovement: (px, py, nx, ny) => calls.push(['move', px, py, nx, ny]),
    smoothHeading: (_cur, target, _alpha) => target,
    state,
    syncIndoorRoomUI: () => calls.push('syncRoomUI'),
    syncIndoorTrackerToState: () => calls.push('syncTracker'),
    syncStrideCalUI: () => calls.push('syncStrideUI'),
    tick: () => calls.push('tick'),
    updatePracticeSession: (u) => calls.push(['practiceUpdate', u])
  };
  const deps = Object.assign(base, overrides);
  return { deps, state, calls, pdr, setNow: (t) => { nowMs = t; } };
}

function makeControlsDeps(overrides = {}) {
  const calls = [];
  let nowMs = 5000;
  const state = {
    lang: 'en',
    mode: 'indoor',
    running: true,
    sessionConfigured: true,
    wasHiddenWhileRunning: false,
    activeTab: 'play',
    quickDrawerOpen: false,
    quickDrawerPane: 'indoor',
    headsetMode: 'handsfree',
    lastHeadsetActionAt: 0,
    levelBannerOpen: false,
    callHomeActive: false,
    activeMovement: null,
    movementOpenedAt: 0,
    activeRiddle: null,
    riddleOpenedAt: 0,
    customZone: null,
    linearRoute: null,
    indoorRoom: { pending: false },
    strideCal: { active: false, pending: false },
    gpsFilterState: {},
    audioRecoveryOpen: false,
    tutorialPendingAction: null,
    lastTickAt: 0,
    player: { x: 0, y: 0, heading: 0 },
    parkCenter: { x: 0, y: 5 }
  };
  const tracker = {
    hidden: false,
    getSnapshot: () => ({ hidden: tracker.hidden }),
    onBackgroundEntry: () => { tracker.hidden = true; calls.push('bgEntry'); },
    onForegroundReturn: () => { tracker.hidden = false; calls.push('fgReturn'); return { enteredConfirmation: false, state: {} }; }
  };
  const pdr = {
    clearPendingMotion: () => calls.push('clearPendingMotion'),
    onResume: () => calls.push('pdrResume')
  };
  const base = {
    $: () => null,
    state,
    t: () => ({
      msgCallHomeOn: (d, m) => `home ${d} ${m}`,
      msgCallHomeOff: 'home off',
      msgCallHomeHint: (d, m) => `hint ${d} ${m}`,
      msgForegroundResumeReminder: (r) => `resume ${r}`
    }),
    Llearn: () => ({
      practiceBoundaryPausedSafety: 'boundary_safety',
      practiceNeedSafeOrigin: 'need_origin',
      practiceResumedFromHidden: 'resumed_practice'
    }),
    GpsNav: { resetGpsFilterState: () => calls.push('resetGpsFilter') },
    _audioDirector: {
      syncMediaSessionHandlers: noop,
      reassertMediaAnchor: () => calls.push('reassertAnchor'),
      startMediaAnchor: () => calls.push('startAnchor'),
      stopMediaAnchor: noop,
      updateMediaMetadata: () => calls.push('updateMeta'),
      requestWakeLock: async () => calls.push('wakeLock'),
      releaseWakeLock: async () => noop,
      getAudioResumePromise: () => null,
      isResumeRejectedUntilGesture: () => false
    },
    get_audioCtx: () => ({ state: 'running' }),
    get_storyState: () => null,
    get_practiceState: () => null,
    get_indoorTracker: () => tracker,
    get_indoorPdr: () => pdr,
    isIndoorRoomRecording: () => false,
    isOutdoorRecordingActive: () => false,
    isBrowsingMenus: () => false,
    isAudioContextUnavailable: () => false,
    isPositionConfirmationRequired: () => false,
    isGpsReady: () => true,
    isFocusInside: () => false,
    nowPerf: () => nowMs,
    ensureAudioRunning: () => { calls.push('ensureAudio'); return Promise.resolve(); },
    cancelIndoorRoomMapping: () => calls.push('cancelRoom'),
    cancelStrideCalibration: () => calls.push('cancelStride'),
    pauseStoryPlayer: () => calls.push('pauseStory'),
    pausePracticeSession: () => calls.push('pausePractice'),
    captureCurrentIndoorReference: () => ({ x: 0, y: 0, heading: 0 }),
    syncIndoorTrackerToState: () => calls.push('syncTracker'),
    clearMovementHintTimer: () => calls.push('clearHintTimer'),
    stopAllTargetSfxSources: () => calls.push('stopSfx'),
    stopAllVoice: () => calls.push('stopVoice'),
    resumeIndoorMotion: () => calls.push('resumeIndoorMotion'),
    rearmIndoorSensorWatchdog: () => calls.push('rearmWatchdog'),
    presentPositionConfirmationUI: () => calls.push('presentConfirm'),
    syncPositionRecoveryUI: () => calls.push('syncRecoveryUI'),
    attemptAudioRecovery: () => calls.push('attemptAudioRecovery'),
    showAudioRecoveryBanner: () => calls.push('showAudioBanner'),
    scheduleMovementHintTimer: (ms) => calls.push(['schedHint', ms]),
    flushPendingTutorialActionIfReady: () => false,
    getCurrentAdventureObjectiveReminder: () => 'listen',
    speakSystem: (m) => calls.push(['speak', m]),
    focusSafely: () => calls.push('focus'),
    setGameRunning: (r) => { state.running = r; calls.push(['setRunning', r]); },
    playHeadsetAck: (k) => calls.push(['ack', k]),
    relativeAngleDeg: () => 0,
    directionPhrase: () => 'ahead',
    directionSysKey: () => 'dir_ahead',
    playActiveMovementAudio: () => calls.push('playMvAudio'),
    renderMovementCard: () => calls.push('renderMvCard'),
    playMovementHintClip: () => calls.push('playMvHint'),
    getStallHintId: () => 'stall_1',
    recordMovementAction: (a) => calls.push(['recMv', a]),
    submitRiddleAnswer: (i) => calls.push(['submitRiddle', i]),
    highlightRiddleChoice: (i) => calls.push(['highlightRiddle', i]),
    playActiveRiddleAudio: () => calls.push('playRiddleAudio'),
    interactWithNearest: () => calls.push('interactNearest'),
    announceNearest: () => calls.push('announceNearest'),
    markCustomZoneCorner: () => { calls.push('markCorner'); return true; },
    finalizeCustomZoneHome: () => { calls.push('finalizeHome'); return true; },
    markLinearRoutePoint: () => { calls.push('markLinear'); return true; },
    initAudio: noop,
    renderUI: noop,
    chkSrMode: { checked: true },
    chkSpeech: { checked: false },
    syncModalIsolation: noop,
    restorePlayFocus: noop
  };
  const deps = Object.assign(base, overrides);
  return { deps, state, calls, tracker, setNow: (t) => { nowMs = t; } };
}

test('SensorProvider checks needsPermissionPrompt, preserves sequential iOS ordering and shared fallback', async () => {
  const seq = [];
  const winPlain = { DeviceMotionEvent: function () {}, DeviceOrientationEvent: function () {} };
  const spPlain = SensorProviderMod.createSensorProvider({ windowRef: winPlain });
  assert.equal(spPlain.needsPermissionPrompt(), false);

  const winIos = {
    DeviceMotionEvent: Object.assign(function () {}, {
      requestPermission: async () => { seq.push('motion'); return 'granted'; }
    }),
    DeviceOrientationEvent: Object.assign(function () {}, {
      requestPermission: async () => { seq.push('orientation'); throw new Error('shared dialog'); }
    })
  };
  const spIos = SensorProviderMod.createSensorProvider({ windowRef: winIos });
  assert.equal(spIos.needsPermissionPrompt(), true);
  const res = await spIos.requestPermissions();
  assert.deepEqual(seq, ['motion', 'orientation']);
  assert.equal(res.motion, 'granted');
  // Shared iOS fallback: orientation stays granted when motion succeeded.
  assert.equal(res.orientation, 'granted');
  assert.ok(res.orientationError);

  // Motion denied short-circuits orientation prompt.
  let orientCalled = false;
  const spDenied = SensorProviderMod.createSensorProvider({
    windowRef: {
      DeviceMotionEvent: Object.assign(function () {}, { requestPermission: async () => 'denied' }),
      DeviceOrientationEvent: Object.assign(function () {}, { requestPermission: async () => { orientCalled = true; return 'granted'; } })
    }
  });
  const deniedRes = await spDenied.requestPermissions();
  assert.equal(deniedRes.motion, 'denied');
  assert.equal(deniedRes.orientation, 'denied');
  assert.equal(orientCalled, false);

  // Idempotent dispose.
  spIos.dispose();
  spIos.dispose();
  spPlain.dispose();
  spDenied.dispose();
});

test('play-sensors routes permissions and attach through mock SensorProvider and disposes idempotently', async () => {
  const spCalls = [];
  const mockProvider = {
    requestPermissions: async (override) => {
      spCalls.push(['requestPermissions', override || null]);
      return override ? { ...override } : { motion: 'granted', orientation: 'granted' };
    },
    attach: () => { spCalls.push(['attach']); return true; },
    detach: () => { spCalls.push(['detach']); return true; },
    dispose: () => { spCalls.push(['dispose']); }
  };
  const { deps, state } = makeSensorsDeps({ sensorProvider: mockProvider });
  const ctrl = PlaySensorsMod.createPlaySensorsController(deps);

  const p1 = await ctrl.requestMotionPermissions();
  assert.deepEqual(p1, { orientation: 'granted', motion: 'granted' });
  assert.equal(state.permissions.motion, 'granted');
  assert.equal(state.permissions.orientation, 'granted');

  // Cached fast path skips second provider call.
  const p2 = await ctrl.requestMotionPermissions();
  assert.deepEqual(p2, { orientation: 'granted', motion: 'granted' });
  assert.equal(spCalls.filter((c) => c[0] === 'requestPermissions').length, 1);

  ctrl.attachIndoorOrientationListeners();
  assert.equal(spCalls.filter((c) => c[0] === 'attach').length, 1);

  // Idempotent dispose (does not destroy caller-injected provider).
  ctrl.dispose();
  ctrl.dispose();
});

test('play-sensors handleOrientation routes webkit absolute, relative timeout rebase, and healthy gyro', () => {
  const prevWin = globalThis.window;
  globalThis.window = { screen: { orientation: { angle: 0 } } };
  try {
    const { deps, state, calls, pdr, setNow } = makeSensorsDeps();
    const ctrl = PlaySensorsMod.createPlaySensorsController(deps);

    ctrl.handleOrientation({ type: 'deviceorientation', webkitCompassHeading: 90, alpha: null });
    assert.equal(state.hasAbsoluteCompass, true);
    assert.equal(state.lastRawCompassDeg, 90);
    assert.equal(state.indoorOriginDeg, 90);

    // After >2.5s without absolute event, relative event rebases origin seamlessly.
    setNow(5000);
    ctrl.handleOrientation({ type: 'deviceorientation', alpha: 180, beta: 0, gamma: 0 });
    assert.equal(state.hasAbsoluteCompass, false);
    assert.equal(state.indoorOriginDeg, 180);

    // Healthy gyro delegates to onOrientationFallback and adopts pdr.headingDeg after update.
    state.indoorHeadingMode = 'gyro';
    pdr.hasGyro = true;
    pdr.shouldUseOrientationFallback = () => false;
    pdr.onOrientationFallback = () => { calls.push('onOrientationFallback'); pdr.headingDeg = 45; };
    ctrl.handleOrientation({ type: 'deviceorientationabsolute', alpha: 10, beta: 0, gamma: 0, absolute: true });
    assert.ok(calls.includes('onOrientationFallback'));
    assert.equal(state.player.heading, 45);
    ctrl.dispose();
  } finally {
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
});

test('play-sensors handleDeviceMotionEvent handles hidden, indoor step clamp, stride cal, room leg, and movement', () => {
  const prevDoc = globalThis.document;
  globalThis.document = { hidden: true };
  try {
    const { deps, state, calls, pdr, setNow } = makeSensorsDeps();
    const ctrl = PlaySensorsMod.createPlaySensorsController(deps);

    // Hidden MOV-006 branch flags unobserved motion and clears pending motion.
    ctrl.handleDeviceMotionEvent({ acceleration: { x: 1, y: 0, z: 0 } });
    assert.ok(calls.includes('obsSuspended'));
    assert.ok(calls.includes('clearPendingMotion'));

    globalThis.document.hidden = false;
    setNow(2000);
    state.player.x = 2.9;
    state.player.y = 0;
    state.player.heading = 90;
    pdr.update = () => ({ hasValidAccel: true, step: true, strideM: 1.0, stepCount: 1, stepHeadingDeg: 90, headingDeg: 90 });
    ctrl.handleDeviceMotionEvent({});
    // Soft drift ceiling for halfW=2 is 2+1 = 3.0m.
    assert.equal(state.player.x, 3.0);
    assert.ok(calls.includes('footstep'));
    assert.ok(calls.includes('tick'));

    // Stride calibration collects step & swing sample.
    state.strideCal = { active: true, steps: 0, stepSwings: [] };
    pdr.update = () => ({ hasValidAccel: true, step: true, stepCount: 1, rawSwing: 2.5 });
    ctrl.handleDeviceMotionEvent({});
    assert.equal(state.strideCal.steps, 1);
    assert.deepEqual(state.strideCal.stepSwings, [2.5]);
    assert.ok(calls.includes('syncStrideUI'));

    // Room mapping tracks leg distance and steps.
    state.strideCal.active = false;
    deps.isIndoorRoomRecording = () => true;
    pdr.update = () => ({ hasValidAccel: true, step: true, strideM: 0.5, stepCount: 1 });
    ctrl.handleDeviceMotionEvent({});
    assert.equal(state.indoorRoom.legDistM, 0.5);
    assert.equal(state.indoorRoom.legSteps, 1);

    // Active movement jump action.
    deps.isIndoorRoomRecording = () => false;
    state.activeMovement = { challenge: { action: 'jump', targetCount: 1 }, progress: 0 };
    pdr.update = () => ({ hasValidAccel: true, jump: true });
    ctrl.handleDeviceMotionEvent({});
    assert.ok(calls.some((c) => Array.isArray(c) && c[0] === 'mvAction' && c[1] === 'jump'));

    ctrl.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('play-controls handleHeadsetAction covers recording exception, pause-safe, lockouts, and command routing', () => {
  const { deps, state, calls, setNow } = makeControlsDeps();
  const ctrl = PlayControlsMod.createPlayControlsController(deps);

  // Off mode rejects immediately.
  state.headsetMode = 'off';
  assert.equal(ctrl.handleHeadsetAction('single'), false);

  // Outdoor recording exception works even while browsing outdoor quick drawer.
  state.headsetMode = 'handsfree';
  state.quickDrawerOpen = true;
  state.quickDrawerPane = 'outdoor';
  state.customZone = { phase: 'recording' };
  deps.isBrowsingMenus = () => true;
  assert.equal(ctrl.handleHeadsetAction('single'), true);
  assert.ok(calls.includes('markCorner'));

  // Debounce blocks rapid repeat within 450ms.
  setNow(5100);
  assert.equal(ctrl.handleHeadsetAction('single'), false);

  // Standard hands-free primary/secondary/tertiary routing.
  state.customZone = null;
  state.quickDrawerOpen = false;
  deps.isBrowsingMenus = () => false;
  setNow(6000);
  assert.equal(ctrl.handleHeadsetAction('single'), true);
  assert.ok(calls.includes('interactNearest'));

  setNow(7000);
  assert.equal(ctrl.handleHeadsetAction('double'), true);
  assert.ok(calls.includes('announceNearest'));

  // Riddle primary 1200ms lockout protects against accidental catch double-click.
  state.activeRiddle = { selectedIdx: 0, riddle: { choices: ['A'] } };
  state.riddleOpenedAt = 7500;
  setNow(8000);
  assert.equal(ctrl.handleHeadsetAction('single'), false);
  setNow(9000);
  assert.equal(ctrl.handleHeadsetAction('single'), true);
  assert.ok(calls.some((c) => Array.isArray(c) && c[0] === 'submitRiddle'));

  // Pause-safe single click pauses running game.
  state.activeRiddle = null;
  state.headsetMode = 'pausesafe';
  setNow(10000);
  assert.equal(ctrl.handleHeadsetAction('single'), true);
  assert.equal(state.running, false);

  ctrl.dispose();
  ctrl.dispose();
});

test('play-controls recoverForegroundSession handles background entry, practice recovery, and indoor foreground return', () => {
  const prevDoc = globalThis.document;
  globalThis.document = { hidden: true };
  try {
    const { deps, state, calls, tracker } = makeControlsDeps();
    const ctrl = PlayControlsMod.createPlayControlsController(deps);

    state.indoorRoom.pending = true;
    state.strideCal.pending = true;
    ctrl.recoverForegroundSession({ type: 'visibilitychange' });
    assert.ok(calls.includes('cancelRoom'));
    assert.ok(calls.includes('cancelStride'));
    assert.ok(calls.includes('bgEntry'));
    assert.equal(state.wasHiddenWhileRunning, true);
    assert.ok(calls.includes('clearPendingMotion'));

    // Foreground return with hidden indoor tracker rearms watchdog and speaks reminder.
    globalThis.document.hidden = false;
    ctrl.recoverForegroundSession({ type: 'visibilitychange' });
    assert.equal(tracker.hidden, false);
    assert.ok(calls.includes('fgReturn'));
    assert.ok(calls.includes('rearmWatchdog'));
    assert.ok(calls.some((c) => Array.isArray(c) && c[0] === 'speak' && c[1] === 'resume listen'));

    // Practice boundary recovery must not auto-clear.
    deps.get_practiceState = () => ({ active: true, boundarySuspended: true, phase: 'boundary_recovery' });
    ctrl.recoverForegroundSession({ type: 'visibilitychange' });
    assert.ok(calls.some((c) => Array.isArray(c) && c[0] === 'speak' && c[1] === 'boundary_safety'));

    ctrl.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('indoor-session pure patch helpers and backward-compatible methods cap gap window', () => {
  const ctrl = IndoorSessionMod.createIndoorSessionController();
  const resetPatch = ctrl.buildWatchdogResetPatch(123);
  assert.deepEqual(resetPatch, {
    indoorSensorWatchdogAnchorAt: 123,
    lastMotionEventAt: 0,
    lastOrientationPacketAt: 0,
    lastGyroValidAt: 0,
    lastLeashHeadingDeg: null,
    indoorSensorGapWindow: []
  });
  assert.deepEqual(ctrl.buildWatchdogRearmPatch(456), {
    indoorSensorWatchdogAnchorAt: 456,
    indoorSensorGapWindow: []
  });
  assert.equal(ctrl.evaluateMotionGap(100, 1500, 800), null); // gap <= 1000ms
  assert.equal(ctrl.evaluateMotionGap(100, 2500, 50), null);  // prevAt <= anchor
  assert.deepEqual(ctrl.evaluateMotionGap(100, 2500, 500), { at: 2500, gapMs: 2000 });

  const state = { indoorSensorWatchdogAnchorAt: 0, indoorSensorGapWindow: [] };
  const retReset = ctrl.resetWatchdog(state, 100);
  assert.equal(retReset.indoorSensorWatchdogAnchorAt, 100);
  assert.equal(state.indoorSensorWatchdogAnchorAt, 100);
  for (let i = 0; i < 40; i++) {
    ctrl.recordMotionGap(state, 2000 + i * 2000, 500 + i * 2000);
  }
  assert.equal(state.indoorSensorGapWindow.length, IndoorSessionMod.MAX_GAP_WINDOW_SIZE);
  ctrl.dispose();
});

test('play-movement feedMovementHeading accumulates turns, ignores jitter, and triggers action', () => {
  const actions = [];
  const state = {
    lang: 'en',
    running: true,
    ageProfile: 'child',
    movementOpenedAt: 0,
    activeMovement: {
      challenge: { action: 'turn_left', targetCount: 1 },
      progress: 0,
      turnAccumDeg: 0,
      lastHeadingDeg: 90,
      lastTurnAt: 0,
      lastWrongTurnAt: 0,
      target: { arch: { names: { en: 'Fox' }, icon: '' } }
    }
  };
  const ctrl = PlayMovementMod.createPlayMovementController({
    state,
    isBrowsingMenus: () => false,
    nowPerf: () => 5000,
    recordDiag: noop,
    playMovementStepNote: () => actions.push('note'),
    haptic: noop,
    isFocusInside: () => false,
    clearSchedTimeout: noop,
    syncModalIsolation: noop,
    updateMediaMetadata: noop,
    completeCreatureCatch: () => actions.push('catch')
  });
  // Tiny jitter ignored without moving lastHeadingDeg.
  ctrl.feedMovementHeading(89);
  assert.equal(state.activeMovement.lastHeadingDeg, 90);
  // Cumulative turn past 72° triggers completion.
  ctrl.feedMovementHeading(50);
  ctrl.feedMovementHeading(10);
  assert.deepEqual(actions, ['note', 'catch']);
  ctrl.dispose();
});

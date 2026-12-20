'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const PlayModesMod = require('../game/play-modes.js');
const SessionIndoorMod = require('../game/session-indoor.js');
const SessionOutdoorMod = require('../game/session-outdoor.js');
const OpsLifecycleMod = require('../game/ops-lifecycle.js');
const OpsShareLinksMod = require('../game/ops-share-links.js');

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cls) => cls.forEach((c) => set.add(c)),
    remove: (...cls) => cls.forEach((c) => set.delete(c)),
    contains: (c) => set.has(c),
    toggle: (c, force) => {
      if (force === undefined) {
        if (set.has(c)) { set.delete(c); return false; }
        set.add(c); return true;
      }
      if (force) set.add(c); else set.delete(c);
      return Boolean(force);
    }
  };
}

function makeEl(hidden = false) {
  const attrs = {};
  return {
    textContent: '',
    value: '',
    placeholder: '',
    checked: false,
    disabled: false,
    classList: makeClassList(hidden ? ['hidden'] : []),
    setAttribute: (k, v) => { attrs[k] = String(v); },
    removeAttribute: (k) => { delete attrs[k]; },
    getAttribute: (k) => attrs[k]
  };
}

function makeBaseLang() {
  return {
    start: 'Start',
    explorerStartBtn: 'Explore',
    pause: 'Pause',
    msgInvalidIndoorCalibration: 'invalid_cal',
    msgRoomTooSmallForCatchRadius: 'room_too_small',
    msgRoomLoaded: (n, w, l) => `loaded:${n}:${w}x${l}`,
    msgRoomDeleted: 'room_deleted',
    msgRoomSwitchedRadius: 'switched_radius',
    msgWaitingMotionPermission: 'waiting_perm',
    msgStrideCalMotionDenied: 'stride_denied',
    msgMotionUnsupported: 'motion_unsupported',
    msgMotionUnsupportedPlay: 'motion_unsupported_play',
    msgMotionDenied: 'motion_denied',
    msgMotionDeniedOutdoor: 'motion_denied_outdoor',
    msgStrideCalStart: 'stride_start',
    msgStrideCalNeedSteps: 'need_steps',
    msgStrideCalImplausible: (s, r) => `implausible:${s}:${r}`,
    msgStrideCalDone: (m, s) => `stride_done:${m}:${s}`,
    msgStrideCalCancelled: 'stride_cancelled',
    msgRoomMotionDenied: 'room_denied',
    msgRoomStart: 'room_start',
    msgRoomBelowMin: (m) => `below_min:${m}`,
    msgRoomTooShort: 'too_short',
    msgRoomCorner2: (w) => `corner2:${w}`,
    msgRoomDone: (w, l) => `room_done:${w}x${l}`,
    msgRoomCancelled: 'room_cancelled',
    msgSaveFailed: 'save_failed',
    msgIndoorStart: 'indoor_start',
    msgIndoorCenterReady: (r, c) => `center_ready:${r}:${c}`,
    msgIntroHuntStart: (n) => `intro:${n}`,
    lastIndoorRoom: (w, l) => `last_room:${w}x${l}`,
    indoorRoomDefaultName: (n) => `Room ${n}`,
    roomCorner2Btn: 'Corner 2',
    roomFinishBtn: 'Finish',
    startPromptCancelBtn: 'Cancel',
    startPromptMapRoomBtn: 'Map Room',
    clearIndoorRoomBtn: 'Clear Room',
    indoorRoomNamePlaceholder: 'Name',
    indoorRoomNameAria: 'Room Name',
    indoorRoomAria: 'Room Mapping',
    indoorRoomTitle: 'Map',
    roomStatusWall1: (m, s) => `w1:${m}:${s}`,
    roomStatusWall2: (w1, m, s) => `w2:${w1}:${m}:${s}`,
    msgRoomMinHint: (m) => `min:${m}`,
    strideCalStartBtn: 'Start Cal',
    strideCalFinishBtn: 'Finish Cal',
    strideCalCancelBtn: 'Cancel Cal',
    strideCalStatusActive: (s) => `steps:${s}`,
    msgGpsUnsupported: 'gps_unsupported',
    msgGpsDenied: 'gps_denied',
    msgGpsWait: 'gps_wait',
    msgGpsError: 'gps_error',
    msgGpsUnreliableStop: 'gps_unreliable',
    msgGpsRecovered: 'gps_recovered',
    msgGpsRecoveredObjective: (rem) => `gps_recovered:${rem || ''}`,
    msgOsmOutOfArea: (p) => `out_of_area:${p}`,
    msgOsmAutoOffline: (p) => `auto_offline:${p}`,
    msgZoneNearStart: 'near_start',
    gpsZoneLinearSaved: (n, l) => `lin_saved:${n}:${l}`,
    gpsZoneLinear: (p) => `lin:${p}`,
    gpsZoneCustom: (n, w, h) => `custom:${n}:${w}x${h}`,
    gpsZoneArea: (pk, pa) => `area:${pk}:${pa}`,
    gpsZoneRadius: (r) => `rad:${r}`,
    gpsStatusDenied: 'denied',
    gpsStatusLocked: (a, z) => `locked:${a}:${z}`,
    gpsStatusWaiting: 'waiting',
    osmFallbackNotice: 'osm_off',
    osmStatusIdle: 'osm_idle',
    osmStatusOffline: 'osm_offline',
    osmStatusNone: 'osm_none',
    osmStatusLoading: 'osm_loading',
    osmStatusReady: (pk, pa, h, s) => `osm_ready:${pk}:${pa}:${h}:${s}`,
    osmStatusOfflinePaths: (p, n, t) => `offline_paths:${p}:${n}/${t}`,
    spawnExactShort: 'Exact',
    spawnMinDecAria: 'min-',
    spawnMinIncAria: 'min+',
    spawnMaxDecAria: 'max-',
    spawnMaxDecExactAria: 'max-exact',
    spawnMaxIncAria: 'max+',
    spawnMaxIncFromExactAria: (n) => `max+${n}`,
    spawnDistSummaryExact: (m) => `exact:${m}`,
    spawnDistSummaryRange: (a, b) => `range:${a}-${b}`,
    spawnDistRadiusClampNote: (e, r) => `clamp:${e}/${r}`,
    msgImportInvalid: 'import_invalid',
    msgImportZoneOk: (n, w, h) => `zone_ok:${n}:${w}x${h}`,
    msgImportRouteOk: (n, l) => `route_ok:${n}:${l}`,
    customZoneDefaultName: (n) => `Zone ${n}`,
    linearRouteDefaultName: (n) => `Route ${n}`,
    msgShareCopied: (n) => `copied:${n}`,
    msgShareReady: (n) => `ready:${n}`,
    cleanUpdateConfirm: 'confirm?',
    msgCleanUpdateOffline: 'update_offline',
    msgCleanUpdateDone: 'update_done',
    presetKlambratun: 'Klambratún',
    presetRaudavatn: 'Rauðavatn',
    presetOskjuhlid: 'Öskjuhlíð'
  };
}

function withGlobalOverrides(overrides, fn) {
  const prev = new Map();
  for (const [k, v] of Object.entries(overrides)) {
    prev.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  }
  const restore = () => {
    for (const [k, desc] of prev.entries()) {
      if (desc) Object.defineProperty(globalThis, k, desc);
      else delete globalThis[k];
    }
  };
  let result;
  try {
    result = fn();
  } catch (err) {
    restore();
    throw err;
  }
  if (result && typeof result.then === 'function') {
    return result.finally(restore);
  }
  restore();
  return result;
}

// =========================================================================
// 1. game/session-indoor.js
// =========================================================================
test('session-indoor loadSavedIndoorRoomById restores explicit named fields when calibration fails', () => {
  const spoken = [];
  const state = {
    mode: 'indoor',
    tutorialStep: 0,
    running: false,
    targets: [],
    indoorPlayMode: 'radius',
    indoorRoom: { name: 'Living', widthM: 5, lengthM: 6, halfW: 2.5, halfL: 3, phase: 'idle' },
    indoorCatchRadiusM: 1.0,
    hasPlayedIndoorBefore: false,
    activeRiddle: null
  };
  const rooms = [
    { id: 'tiny', name: 'Closet', widthM: 1.0, lengthM: 1.0 },
    { id: 'hall', name: 'Hall', widthM: 6.0, lengthM: 8.0 }
  ];
  const ctrl = SessionIndoorMod.createSessionIndoorController({
    state,
    t: makeBaseLang,
    loadSavedIndoorRooms: () => rooms,
    validateIndoorCalibration: () => ({ valid: state.indoorRoom.widthM >= 2 }),
    speakSystem: (m) => spoken.push(m),
    closeRiddle: () => {},
    savePrefs: () => {},
    renderIndoorRoomList: () => {},
    isIndoorRoomRecording: () => false,
    syncStartPromptCard: () => {},
    spawnParkTargets: () => true,
    renderUI: () => {},
    setTextIfChanged: (el, txt) => { el.textContent = txt; },
    setAttrIfChanged: () => {}
  });

  // Missing room ID returns false
  assert.equal(ctrl.loadSavedIndoorRoomById('missing'), false);

  // Invalid calibration restores every single field explicitly and reverts indoorPlayMode
  assert.equal(ctrl.loadSavedIndoorRoomById('tiny'), false);
  assert.deepEqual(state.indoorRoom, { name: 'Living', widthM: 5, lengthM: 6, halfW: 2.5, halfL: 3, phase: 'idle' });
  assert.equal(state.indoorPlayMode, 'radius');
  assert.equal(spoken.at(-1), 'room_too_small');

  // Valid room updates all fields and announces load
  assert.equal(ctrl.loadSavedIndoorRoomById('hall'), true);
  assert.deepEqual(state.indoorRoom, { name: 'Hall', widthM: 6, lengthM: 8, halfW: 3, halfL: 4, phase: 'idle' });
  assert.equal(state.indoorPlayMode, 'room');
  assert.equal(state.hasPlayedIndoorBefore, true);
  assert.equal(spoken.at(-1), 'loaded:Hall:6.0x8.0');
});

test('session-indoor stride calibration guards stale sessions, permission denials, implausible strides, and saves valid median swing', async () => {
  const spoken = [];
  const diag = [];
  const statusEl = makeEl();
  let permResult = { motion: 'unsupported', orientation: 'granted' };
  const state = {
    tutorialStep: 0,
    running: false,
    strideCal: { active: false, pending: false, sessionId: 0, steps: 0, targetDistM: 5.0 },
    strideM: 0.6,
    personalStrideM: null,
    personalSwingRef: null,
    personalStrideSource: 'default',
    strideActiveSource: 'default',
    strideProfile: 'medium'
  };
  const ctrl = SessionIndoorMod.createSessionIndoorController({
    state,
    t: makeBaseLang,
    strideCalStatus: statusEl,
    initAudio: () => {},
    endTutorial: () => {},
    setGameRunning: () => {},
    requestMotionPermissions: async () => permResult,
    ensureAudioRunning: async () => {},
    attachIndoorOrientationListeners: () => {},
    getIndoorPdr: () => ({ reset() {} }),
    setTextIfChanged: (el, txt) => { el.textContent = txt; },
    setValIfChanged: () => {},
    syncSliderAria: () => {},
    savePrefs: () => {},
    playRoomFinishChord: () => {},
    recordDiag: (tag, msg) => diag.push({ tag, msg }),
    focusSafely: () => {},
    speakSystem: (m) => spoken.push(m)
  });

  // Unsupported permission
  assert.equal(await ctrl.startStrideCalibration(), false);
  assert.equal(statusEl.textContent, 'stride_denied');

  // Denied permission
  permResult = { motion: 'denied', orientation: 'granted' };
  assert.equal(await ctrl.startStrideCalibration(), false);
  assert.equal(state.strideCal.pending, false);

  // Superseded during await
  permResult = { motion: 'granted', orientation: 'granted' };
  const pendingStart = ctrl.startStrideCalibration();
  ctrl.cancelStrideCalibration(false);
  assert.equal(await pendingStart, false);

  // Happy start + finish guards
  assert.equal(await ctrl.startStrideCalibration(), true);
  assert.equal(state.strideCal.active, true);
  state.strideCal.steps = 2;
  assert.equal(ctrl.finishStrideCalibration(), false);
  assert.equal(spoken.at(-1), 'need_steps');

  // Implausible stride (5 / 20 = 0.25 < 0.32)
  state.strideCal.steps = 20;
  assert.equal(ctrl.finishStrideCalibration(), false);
  assert.match(spoken.at(-1), /^implausible:20:0\.25/);

  // Valid calibration (5 / 10 = 0.50m)
  state.strideCal.steps = 10;
  state.strideCal.stepSwings = [1.8, 0.2, 2.4, 2.0, NaN];
  assert.equal(ctrl.finishStrideCalibration(), true);
  assert.equal(state.strideM, 0.5);
  assert.equal(state.personalSwingRef, 2.0);
  assert.equal(state.strideCal.active, false);
  assert.ok(diag.some((d) => d.tag === 'stride_cal' && d.msg.includes('stride=0.50m')));
});

test('session-indoor room mapping guards hidden/denied returns, wall minimums, and saves valid rooms', async () => {
  const spoken = [];
  const openedPrompts = [];
  const drawerCalls = [];
  const state = {
    mode: 'gps',
    activeTab: 'settings',
    quickDrawerOpen: false,
    tutorialStep: 0,
    running: false,
    indoorCatchRadiusM: 1.0,
    indoorPlayMode: 'radius',
    indoorRoom: { sessionId: 0, pending: false, phase: 'idle', wall1M: 0, wall2M: 0, legDistM: 0, legSteps: 0, returnSurface: 'play' }
  };
  const startPromptCard = makeEl(false); // visible
  const indoorRoomCard = makeEl(true);
  const indoorRoomStatus = makeEl();
  const nameInput = makeEl();
  nameInput.value = 'Kitchen';
  let permResult = { motion: 'denied', orientation: 'granted' };
  let saveOk = false;

  const ctrl = SessionIndoorMod.createSessionIndoorController({
    state,
    t: makeBaseLang,
    startPromptCard,
    indoorRoomCard,
    indoorRoomStatus,
    indoorRoomNameInput: nameInput,
    btnStartPromptMapRoom: makeEl(),
    btnQuickMapRoom: makeEl(),
    initAudio: () => {},
    startMediaAnchor: () => {},
    closeStartPrompt: () => { startPromptCard.classList.add('hidden'); },
    dismissWelcomeCard: () => {},
    setQuickDrawerOpen: (open, tab) => drawerCalls.push({ open, tab }),
    switchTab: () => {},
    clearActiveGpsWatch: () => {},
    getIndoorTracker: () => null,
    getIndoorPdr: () => ({ reset() {}, clearPendingMotion() {} }),
    getIndoorDriftLeash: () => ({ resetSession() {} }),
    isIndoorRoomRecording: () => state.indoorRoom.phase === 'wall1' || state.indoorRoom.phase === 'wall2',
    hasActiveIndoorRoom: () => false,
    isFocusInside: () => false,
    syncModalIsolation: () => {},
    setTextIfChanged: (el, txt) => { el.textContent = txt; },
    setAttrIfChanged: () => {},
    focusSafely: () => {},
    requestMotionPermissions: async () => permResult,
    ensureAudioRunning: async () => {},
    attachIndoorOrientationListeners: () => {},
    requestWakeLock: () => {},
    openStartPrompt: (o) => openedPrompts.push(o),
    restorePlayFocus: () => {},
    speakSystem: (m) => spoken.push(m),
    playRoomCornerChime: () => {},
    playRoomFinishChord: () => {},
    loadSavedIndoorRooms: () => [],
    nowEpoch: () => 1700000000000,
    nowPerf: () => 1000,
    storage: { saveIndoorRoomRecord: () => saveOk, deleteIndoorRoomRecord: () => {} },
    clearLastIndoorRoomsSig: () => {},
    recordDiag: () => {},
    savePrefs: () => {},
    renderIndoorRoomList: () => {},
    renderUI: () => {},
    isHomePortalActive: () => false,
    syncStartPromptCard: () => {},
    spawnParkTargets: () => true,
    $: () => null
  });

  // Denied from start_prompt reopens configure prompt
  assert.equal(await ctrl.startIndoorRoomMapping(), false);
  assert.equal(openedPrompts.at(-1).initialIndoorView, 'configure');
  assert.equal(spoken.at(-1), 'room_denied');

  // Denied from quick_drawer reopens quick drawer
  state.quickDrawerOpen = true;
  assert.equal(await ctrl.startIndoorRoomMapping(), false);
  assert.equal(drawerCalls.at(-1).open, true);

  // Successful start + wall1/wall2 guards + save failure + save success
  state.quickDrawerOpen = false;
  permResult = { motion: 'granted', orientation: 'granted' };
  assert.equal(await ctrl.startIndoorRoomMapping(), true);
  assert.equal(state.indoorRoom.phase, 'wall1');
  assert.match(indoorRoomStatus.textContent, /^w1:0\.0:0 min:/);

  state.indoorRoom.legDistM = 1.0;
  assert.equal(ctrl.markIndoorRoomCorner2(), false);
  assert.equal(spoken.at(-1), 'below_min:1.0');

  state.indoorRoom.legDistM = 3.5;
  assert.equal(ctrl.markIndoorRoomCorner2(), true);
  assert.equal(state.indoorRoom.phase, 'wall2');
  assert.equal(state.indoorRoom.wall1M, 3.5);

  state.indoorRoom.legDistM = 0.05;
  assert.equal(ctrl.finishIndoorRoomMapping(), false);
  assert.equal(spoken.at(-1), 'too_short');

  state.indoorRoom.legDistM = 4.0;
  assert.equal(ctrl.finishIndoorRoomMapping(), false); // saveOk === false
  assert.equal(spoken.at(-1), 'save_failed');

  saveOk = true;
  assert.equal(ctrl.finishIndoorRoomMapping(), true);
  assert.equal(state.indoorRoom.name, 'Kitchen');
  assert.equal(state.indoorRoom.widthM, 4.0);
  assert.equal(state.indoorRoom.lengthM, 3.5);
  assert.equal(state.indoorPlayMode, 'room');
  assert.equal(spoken.at(-1), 'room_done:4.0x3.5');
});

// =========================================================================
// 2. game/session-outdoor.js
// =========================================================================
function makeOutdoorFixture() {
  const logs = [];
  const spoken = [];
  const osmStatusText = makeEl();
  const gpsStatusText = makeEl();
  const lblSpawnDistInfo = makeEl();
  const state = {
    mode: 'gps',
    tutorialStep: 0,
    running: true,
    catchesTotal: 0,
    playRadiusM: 40,
    outdoorAreaMode: 'radius',
    outdoorSpawnMinM: 10,
    outdoorSpawnMaxM: 20,
    player: { x: 0, y: 0 },
    parkCenter: { x: 0, y: 0 },
    gpsOrigin: { lat: 64.135, lon: -21.9 },
    gpsAccuracy: 5,
    permissions: { geolocation: 'granted' },
    targets: [],
    activeRiddle: null,
    activeMovement: null,
    customZone: { activeZone: { name: 'Yard', widthM: 20, heightM: 30 } },
    linearRoute: { activeRoute: { name: 'Trail', lengthM: 120 } },
    osm: {
      active: false,
      mode: 'parks_paths',
      preset: '',
      parks: [],
      paths: [],
      hazards: [],
      streetLines: [],
      majorStreetLines: [],
      barrierLines: [],
      stairPaths: [],
      sampledPaths: [],
      counts: { parks: 0, paths: 0, hazards: 0, stairs: 0 },
      origin: null,
      fetchedCenter: null,
      fetchedRadiusM: 0,
      isOfflinePack: false,
      autoOfflinePack: '',
      autoFlippedPathsOnly: false,
      statusKey: 'osmStatusIdle',
      statusArgs: []
    }
  };
  const offlineMap = {
    name: 'Rauðavatn',
    origin: { lat: 64.135, lon: -21.9 },
    radiusM: 3000,
    pathCount: 3,
    paths: [
      [0, 0, 10, 0, 20, 10], // inside window
      [5000, 5000, 5010, 5010], // outside window
      [1, 2] // degenerate < 4 coords
    ]
  };
  const cache = new Map();
  let fetchImpl = async () => ({ elements: [] });
  let nearbyOffline = '';
  const deps = {
    state,
    logs,
    spoken,
    osmStatusText,
    gpsStatusText,
    outdoorAreaModeSelect: makeEl(),
    spawnMinInput: makeEl(),
    spawnMaxInput: makeEl(),
    osmModeSelect: makeEl(),
    spawnPresetSelect: makeEl(),
    chkSpawnExact: makeEl(),
    spawnMinVal: makeEl(),
    spawnMaxVal: makeEl(),
    btnSpawnMinDec: makeEl(),
    btnSpawnMinInc: makeEl(),
    btnSpawnMaxDec: makeEl(),
    btnSpawnMaxInc: makeEl(),
    OSM_PRESETS: { klambratun: { lat: 64.138, lon: -21.91 }, raudavatn: { lat: 64.135, lon: -21.9 } },
    OSM_CACHE_KEY: 'osm_cache',
    DEV_SIM_ENABLED: false,
    devSim: { networkMode: 'online', mockOsmPayload: null },
    safeStore: {},
    t: makeBaseLang,
    $: (id) => (id === 'lblSpawnDistInfo' ? lblSpawnDistInfo : null),
    getOfflinePresetMap: (k) => (k === 'raudavatn' ? offlineMap : null),
    detectNearbyOfflinePreset: () => nearbyOffline,
    getOutdoorSpawnRange: () => ({ minM: state.outdoorSpawnMinM, maxM: state.outdoorSpawnMaxM, exact: state.outdoorSpawnMaxM === 0 }),
    captureRadius: () => 2,
    isBrowsingMenus: () => false,
    isGpsReady: () => Boolean(state.gpsOrigin),
    hasActiveCustomZone: () => state.outdoorAreaMode === 'custom',
    hasActiveLinearRoute: () => state.outdoorAreaMode === 'linear',
    renderCustomZoneUI: () => {},
    renderLinearRouteUI: () => {},
    renderUI: () => {},
    syncSliderAria: () => {},
    setTextIfChanged: (el, txt) => { el.textContent = txt; },
    setValIfChanged: (el, v) => { el.value = v; },
    setAttrIfChanged: (el, k, v) => { el.setAttribute(k, v); },
    addLog: (m) => logs.push(m),
    speakSystem: (m) => spoken.push(m),
    spawnParkTargets: () => {},
    nowPerf: () => 1000,
    nowEpoch: () => 1700000000000,
    evaluateOsmPointSafety: () => true,
    parseOverpassToLocalMap: (data) => data,
    translateOsmLocalData: (d, dx, dy) => ({ ...d, shiftedBy: { dx, dy } }),
    Geo: {
      gpsToMeters: (lat, lon, origin) => ({ x: (lon - origin.lon) * 48000, y: (lat - origin.lat) * 111000 }),
      sampleOsmPaths: (o) => o.paths || []
    },
    GpsNav: {
      fetchOsmMapData: (...args) => fetchImpl(...args),
      writeOsmCache: (store, key, val) => cache.set(key, val),
      readOsmCache: (store, key) => cache.get(key) || null
    }
  };
  return {
    deps,
    state,
    cache,
    offlineMap,
    setFetch: (fn) => { fetchImpl = fn; },
    setNearbyOffline: (v) => { nearbyOffline = v; },
    ctrl: SessionOutdoorMod.createSessionOutdoorController(deps)
  };
}

test('session-outdoor applyOfflinePresetPaths caches bboxes, filters window, and handles far fallback', () => {
  const fx = makeOutdoorFixture();
  assert.equal(fx.ctrl.applyOfflinePresetPaths('unknown', null), null);

  const res = fx.ctrl.applyOfflinePresetPaths('raudavatn', { lat: 64.135, lon: -21.9 }, { manual: true });
  assert.equal(res.paths.length, 1);
  assert.ok(fx.offlineMap._pathBboxes instanceof Float32Array);
  assert.equal(fx.state.osm.isOfflinePack, true);
  assert.equal(fx.deps.osmStatusText.textContent, 'offline_paths:Rauðavatn:1/3');
  assert.equal(fx.deps.spoken.at(-1), 'offline_paths:Rauðavatn:1/3');

  // Far origin with fallbackToPresetOrigin anchors back on preset origin
  const resFar = fx.ctrl.applyOfflinePresetPaths('raudavatn', { lat: 65.0, lon: -20.0 }, { fallbackToPresetOrigin: true, quiet: true });
  assert.equal(resFar.paths.length, 1);
  assert.deepEqual(fx.state.osm.origin, fx.offlineMap.origin);
});

test('session-outdoor fetchOsmMapForOrigin handles stale-seq, preserveExistingOnError, cache shift, and offline pack fallback', async () => {
  const fx = makeOutdoorFixture();
  fx.state.osm.preset = 'klambratun';

  // Stale fetch invalidated before promise resolves
  let resolveFetch;
  fx.setFetch(() => new Promise((r) => { resolveFetch = r; }));
  const stalePromise = fx.ctrl.fetchOsmMapForOrigin();
  fx.ctrl.invalidatePendingOsmFetches();
  resolveFetch({ parks: [[]], paths: [], hazards: [], counts: { parks: 1, paths: 0, hazards: 0, stairs: 0 } });
  assert.equal(await stalePromise, null);

  // Valid fetch succeeds and caches
  fx.setFetch(async () => ({ parks: [[]], paths: [[]], hazards: [], streetLines: [], barrierLines: [], counts: { parks: 1, paths: 1, hazards: 0, stairs: 0 } }));
  const ok = await fx.ctrl.fetchOsmMapForOrigin(null, { manual: true });
  assert.equal(ok.counts.parks, 1);
  assert.equal(fx.cache.has('preset:klambratun'), true);
  assert.equal(fx.deps.osmStatusText.textContent, 'osm_ready:1:1:0:0');

  // Empty response with preserveExistingOnError returns null and preserves active map
  fx.setFetch(async () => ({ parks: [], paths: [], hazards: [], streetLines: [], barrierLines: [], counts: { parks: 0, paths: 0, hazards: 0, stairs: 0 } }));
  assert.equal(await fx.ctrl.fetchOsmMapForOrigin(null, { preserveExistingOnError: true }), null);
  assert.equal(fx.state.osm.active, true);

  // Network error restores shifted cached map
  fx.cache.set('preset:klambratun', {
    origin: { lat: 64.136, lon: -21.9 },
    parks: [[]],
    paths: [],
    hazards: [],
    counts: { parks: 1, paths: 0, hazards: 0, stairs: 0 }
  });
  fx.setFetch(async () => { throw new Error('offline'); });
  const restored = await fx.ctrl.fetchOsmMapForOrigin(null, { manual: true });
  assert.ok(restored.shiftedBy);

  // Network error with no cache & nearby offline pack in GPS mode auto-activates pack
  fx.cache.clear();
  fx.state.osm.preset = '';
  fx.state.osm.active = false;
  fx.setNearbyOffline('raudavatn');
  const autoRes = await fx.ctrl.fetchOsmMapForOrigin();
  assert.equal(autoRes.paths.length, 1);
  assert.equal(fx.state.osm.autoOfflinePack, 'raudavatn');
  assert.equal(fx.state.osm.mode, 'paths_only');

  // No cache & no nearby pack clears map and sets offline status
  fx.state.osm.preset = 'klambratun';
  fx.state.osm.active = false;
  fx.setNearbyOffline('');
  assert.equal(await fx.ctrl.fetchOsmMapForOrigin(), null);
  assert.equal(fx.state.osm.statusKey, 'osmStatusOffline');

  // updateGpsStatusUI branches
  fx.state.outdoorAreaMode = 'linear';
  fx.ctrl.updateGpsStatusUI();
  assert.match(fx.deps.gpsStatusText.textContent, /^locked:5:lin_saved:Trail:120$/);
  fx.state.outdoorAreaMode = 'custom';
  fx.ctrl.updateGpsStatusUI();
  assert.match(fx.deps.gpsStatusText.textContent, /^locked:5:custom:Yard:20x30$/);
  fx.state.mode = 'sim';
  fx.state.permissions.geolocation = 'denied';
  fx.ctrl.updateGpsStatusUI();
  assert.equal(fx.deps.gpsStatusText.textContent, 'denied');
});

// =========================================================================
// 3. game/ops-lifecycle.js
// =========================================================================
test('ops-lifecycle buildDiagnosticsReport formats state and performCleanUpdateAndReset guards offline and wipes only owned keys/caches', async () => {
  const spoken = [];
  const diag = [];
  const deletedCaches = [];
  const removedKeys = [];
  const unregisteredScopes = [];
  const replaced = [];
  const btnCleanUpdate = makeEl();

  const storeData = new Map([
    ['hljodleit_prefs', '1'],
    ['soundseekers_meta', '2'],
    ['other_app_key', 'keep'],
    ['osm_cache_v1', '3']
  ]);
  const mockLocalStorage = {
    get length() { return storeData.size; },
    key: (i) => Array.from(storeData.keys())[i] || null,
    removeItem: (k) => { removedKeys.push(k); storeData.delete(k); }
  };

  let confirmOk = false;
  let onlineFlag = false;
  let fetchResponder = async () => ({ ok: false });

  const ctrl = OpsLifecycleMod.createOpsLifecycleController({
    state: {
      lang: 'en', ageProfile: 'adult', mode: 'gps', outdoorAreaMode: 'radius', indoorPlayMode: 'radius',
      running: true, sessionConfigured: true, hasStartedOnce: true,
      permissions: { geolocation: 'granted', motion: 'granted', orientation: 'granted' },
      player: { x: 1, y: 2, heading: 90 },
      indoorRadiusM: 4, indoorCatchRadiusM: 1, strideM: 0.6, indoorStepSens: 1,
      playRadiusM: 35, outdoorSpawnMinM: 10, outdoorSpawnMaxM: 20, gpsAccuracy: 5, outdoorMotionSeenAt: 10,
      level: 2, score: 50, catchesTotal: 5, difficulty: 'normal', activeCountPref: 3, tutorialStep: 0,
      headingMode: 'compass', headsetMode: 'auto', carriedCreatures: [], pendingRespawns: [],
      targets: [{ found: false, x: 4, y: 6, arch: { id: 'cricket' } }],
      osm: { active: true, mode: 'parks_paths', preset: 'klambratun', counts: { paths: 2, parks: 1 } }
    },
    btnCleanUpdate,
    DEV_SIM_ENABLED: true,
    OSM_CACHE_KEY: 'osm_cache_v1',
    storage: { KEYS: { PREFS: 'hljodleit_prefs' } },
    t: makeBaseLang,
    Llearn: () => ({ offlineUnavailable: 'unavail', offlineDownloading: (a, b) => `${a}/${b}` }),
    $: (id) => (id === 'appVersionBadge' ? { textContent: '2.0.1' } : (id === 'offlinePrepStatus' ? makeEl() : null)),
    relativeAngleDeg: () => 45,
    isRiddlesActive: () => true,
    isMovementChallengesActive: () => false,
    isHomePortalActive: () => true,
    hasActiveCustomZone: () => false,
    hasActiveLinearRoute: () => false,
    isVoiceSpeaking: () => false,
    get_audioCtx: () => ({ state: 'running' }),
    get_indoorPdr: () => ({ steps: 7 }),
    get_motionEventCount: () => 12,
    get_diag: () => ({ formatReport: (obj) => obj }),
    stopTickLoop: () => {},
    clearActiveGpsWatch: () => {},
    invalidatePendingOsmFetches: () => {},
    recordDiag: (tag, msg) => diag.push({ tag, msg }),
    speakSystem: (m) => spoken.push(m),
    setTextIfChanged: (el, txt) => { el.textContent = txt; }
  });
  ctrl.reset();

  // Diagnostics report
  const rep = ctrl.buildDiagnosticsReport();
  assert.equal(rep.version, '2.0.1');
  assert.match(rep.targetsSummary, /^1\/1 active \[cricket@5\.0m\(45deg\)\]/);
  assert.match(rep.toggles, /riddles=on/);
  assert.match(rep.mapState, /preset=klambratun/);

  await withGlobalOverrides({
    window: {
      confirm: () => confirmOk,
      location: { protocol: 'https:', href: 'https://example.com/hljodleit/', pathname: '/hljodleit/', replace: (u) => replaced.push(u) },
      navigator: {
        get onLine() { return onlineFlag; },
        serviceWorker: {
          getRegistration: async () => ({ scope: 'https://example.com/hljodleit/', unregister: async () => { unregisteredScopes.push('app'); return true; } })
        }
      },
      caches: {
        keys: async () => ['hljodleit-shell-v1', 'hljodleit-audio-en-abc', 'sibling-app-v1'],
        delete: async (k) => { deletedCaches.push(k); return true; }
      }
    },
    localStorage: mockLocalStorage,
    fetch: (url) => fetchResponder(url)
  }, async () => {
    // User cancels confirm
    assert.equal(await ctrl.performCleanUpdateAndReset(), false);

    // Offline nav.onLine === false
    confirmOk = true;
    onlineFlag = false;
    assert.equal(await ctrl.performCleanUpdateAndReset(), false);
    assert.equal(spoken.at(-1), 'update_offline');

    // Online flag true, but fetch returns invalid shell
    onlineFlag = true;
    fetchResponder = async () => ({ ok: true, json: async () => ({ name: 'App', start_url: './' }), text: async () => '<html>bad</html>' });
    assert.equal(await ctrl.performCleanUpdateAndReset(), false);
    assert.equal(spoken.at(-1), 'update_offline');

    // Reachable happy path
    fetchResponder = async (url) => {
      if (url.includes('manifest.json')) return { ok: true, json: async () => ({ name: 'App', start_url: './' }) };
      return { ok: true, redirected: false, text: async () => '<div id="mainPlayCard"></div><div id="srLive"></div>' };
    };
    assert.equal(await ctrl.performCleanUpdateAndReset(), true);
    assert.equal(storeData.has('other_app_key'), true);
    assert.equal(storeData.has('hljodleit_prefs'), false);
    assert.equal(storeData.has('soundseekers_meta'), false);
    assert.deepEqual(deletedCaches, ['hljodleit-shell-v1']);
    assert.deepEqual(unregisteredScopes, ['app']);
    assert.equal(replaced.length, 1);
    assert.ok(replaced[0].startsWith('/hljodleit/?clean='));
    assert.equal(btnCleanUpdate.getAttribute('aria-busy'), undefined);
  });
});

test('ops-lifecycle prepareOfflineAudioForLang collects binary manifest URLs and counts missing chapters', async () => {
  const posted = [];
  const statusEl = makeEl();
  const ctrl = OpsLifecycleMod.createOpsLifecycleController({
    state: { lang: 'is' },
    Llearn: () => ({ offlineUnavailable: 'unavail', offlineDownloading: (a, b) => `dl:${a}/${b}` }),
    $: (id) => (id === 'offlinePrepStatus' ? statusEl : null),
    setTextIfChanged: (el, txt) => { el.textContent = txt; },
    recordDiag: () => {},
    voice: {
      loadBinaryManifest: async () => ({
        packs: [
          { kind: 'sfx', indexUrl: './sfx.idx', binUrl: './sfx.bin' },
          { kind: 'tts', lang: 'is', indexUrl: './is.idx', binUrl: './is.bin' },
          { kind: 'tts', lang: 'en', indexUrl: './en.idx', binUrl: './en.bin' }
        ],
        chapterCoverage: { is: { ch1: { complete: true }, ch2: { complete: false }, ch3: { complete: false } } }
      })
    }
  });
  ctrl.reset();
  await withGlobalOverrides({
    navigator: {
      storage: { persist: async () => true, estimate: async () => ({}) },
      serviceWorker: {
        ready: Promise.resolve({ active: { postMessage: (msg) => posted.push(msg) } })
      }
    }
  }, async () => {
    assert.equal(await ctrl.prepareOfflineAudioForLang('is'), true);
    assert.equal(posted.length, 1);
    assert.deepEqual(posted[0].urls, ['./audio_packs_manifest.json', './sfx.idx', './sfx.bin', './is.idx', './is.bin']);
    assert.equal(ctrl.getOfflinePrepState().missingChapters, 2);
    assert.equal(statusEl.textContent, 'dl:0/5');
  });
});

// =========================================================================
// 4. game/ops-share-links.js
// =========================================================================
function makeShareFixture() {
  const spoken = [];
  const savedZones = [];
  const savedRoutes = [];
  const banner = makeEl(true);
  const bannerText = makeEl();
  const importRow = makeEl(true);
  const importInput = makeEl();
  let payload = null;
  let saveOk = true;
  let selfIntersecting = false;
  let areaM2 = 100;
  let pathLenM = 50;

  const ctrl = OpsShareLinksMod.createShareLinksController({
    state: { mode: 'gps', tutorialStep: 0, outdoorAreaMode: 'radius', gpsOrigin: { lat: 64.135, lon: -21.9 }, lastShareUrl: '' },
    OSM_PRESETS: { klambratun: { lat: 64.135, lon: -21.9 } },
    t: makeBaseLang,
    decodeOutdoorSharePayload: () => payload,
    encodeOutdoorSharePayload: (p) => JSON.stringify(p),
    gpsToMeters: (lat, lon, origin) => ({ x: (lon - origin.lon) * 48000, y: (lat - origin.lat) * 111000 }),
    metersOffsetToLatLon: (x, y, origin) => ({ lat: origin.lat + y / 111000, lon: origin.lon + x / 48000 }),
    isPolygonSelfIntersecting: () => selfIntersecting,
    computePolygonMetrics: () => ({ areaM2, widthM: 10, heightM: 10, safeCenter: { x: 5, y: 5 } }),
    computeLatLonPathMeters: () => pathLenM,
    Geo: { pointInPolygon: (x, y) => x >= 0 && x <= 10 && y >= 0 && y <= 10 },
    loadSavedCustomZones: () => savedZones,
    loadSavedLinearRoutes: () => savedRoutes,
    saveCustomZoneRecord: (z) => { if (!saveOk) return false; savedZones.push(z); return true; },
    saveLinearRouteRecord: (r) => { if (!saveOk) return false; savedRoutes.push(r); return true; },
    setLastCustomZonesSig: () => {},
    setLastLinearRoutesSig: () => {},
    loadCustomZoneById: () => {},
    loadLinearRouteById: () => {},
    syncOutdoorModeUI: () => {},
    savePrefs: () => {},
    spawnParkTargets: () => {},
    isHomePortalActive: () => false,
    renderCustomZoneUI: () => {},
    renderLinearRouteUI: () => {},
    renderUI: () => {},
    setTextIfChanged: (el, txt) => { el.textContent = txt; },
    getShareImportBanner: () => banner,
    getShareImportBannerText: () => bannerText,
    getOutdoorImportRow: () => importRow,
    getOutdoorImportInput: () => importInput,
    getBtnZoneStart: () => makeEl(),
    getBtnLinearStart: () => makeEl(),
    getBtnStart: () => makeEl(),
    isFocusInside: () => false,
    focusSafely: () => {},
    speakSystem: (m) => spoken.push(m),
    nowEpoch: () => 1700000000000
  });
  return {
    ctrl, spoken, savedZones, savedRoutes, banner, bannerText,
    setPayload: (p) => { payload = p; },
    setSaveOk: (v) => { saveOk = v; },
    setSelfIntersecting: (v) => { selfIntersecting = v; },
    setAreaM2: (v) => { areaM2 = v; },
    setPathLenM: (v) => { pathLenM = v; }
  };
}

test('ops-share-links importOutdoorShareString validates v1/v2 zones and linear routes thoroughly', () => {
  const fx = makeShareFixture();

  // Invalid envelope
  fx.setPayload(null);
  assert.equal(fx.ctrl.importOutdoorShareString('bad'), false);
  assert.equal(fx.spoken.at(-1), 'import_invalid');

  // Zone: too few corners, out-of-range v2, self-intersecting, tiny area
  fx.setPayload({ v: 2, t: 'z', m: [[0, 0], [10, 0]] });
  assert.equal(fx.ctrl.importOutdoorShareString('x'), false);
  fx.setPayload({ v: 2, t: 'z', m: [[0, 0], [3000, 0], [0, 10]] });
  assert.equal(fx.ctrl.importOutdoorShareString('x'), false);
  fx.setPayload({ v: 2, t: 'z', m: [[0, 0], [10, 0], [10, 10], [0, 10]] });
  fx.setSelfIntersecting(true);
  assert.equal(fx.ctrl.importOutdoorShareString('x'), false);
  fx.setSelfIntersecting(false);
  fx.setAreaM2(10);
  assert.equal(fx.ctrl.importOutdoorShareString('x'), false);

  // Zone: valid v2 with home point + banner
  fx.setAreaM2(100);
  fx.setPayload({ v: 2, t: 'z', n: 'Park', hm: 'h', m: [[0, 0], [10, 0], [10, 10], [0, 10]], ho: [2, 2] });
  assert.equal(fx.ctrl.importOutdoorShareString('x', { showBanner: true }), true);
  assert.equal(fx.savedZones.length, 1);
  assert.equal(fx.bannerText.textContent, 'zone_ok:Park:10x10');

  // Zone: valid v1 duplicate reuses ID
  fx.setPayload({ v: 1, t: 'z', n: 'ParkV1', c: fx.savedZones[0].corners.map((c) => [c.lat, c.lon]), h: [64.13502, -21.8999] });
  assert.equal(fx.ctrl.importOutdoorShareString('x'), true);
  assert.equal(fx.savedZones[1].id, fx.savedZones[0].id);

  // Zone: save failure
  fx.setSaveOk(false);
  assert.equal(fx.ctrl.importOutdoorShareString('x'), false);
  assert.equal(fx.spoken.at(-1), 'save_failed');
  fx.setSaveOk(true);

  // Route: invalid length, out-of-range v2, too short
  fx.setPayload({ v: 2, t: 'r', m: [[0, 0]] });
  assert.equal(fx.ctrl.importOutdoorShareString('x'), false);
  fx.setPayload({ v: 2, t: 'r', m: [[0, 0], [6000, 0]] });
  assert.equal(fx.ctrl.importOutdoorShareString('x'), false);
  fx.setPayload({ v: 2, t: 'r', m: [[0, 0], [5, 0]] });
  fx.setPathLenM(5);
  assert.equal(fx.ctrl.importOutdoorShareString('x'), false);

  // Route: valid v2 + valid v1 duplicate
  fx.setPathLenM(60);
  fx.setPayload({ v: 2, t: 'r', n: 'Walk', a: 45, m: [[0, 0], [40, 0], [40, 20]] });
  assert.equal(fx.ctrl.importOutdoorShareString('x', { showBanner: true }), true);
  assert.equal(fx.savedRoutes.length, 1);
  assert.equal(fx.savedRoutes[0].turnAngleDeg, 45);
  assert.equal(fx.bannerText.textContent, 'route_ok:Walk:60');

  fx.setPayload({ v: 1, t: 'r', n: 'WalkV1', p: fx.savedRoutes[0].points.map((p) => [p.lat, p.lon]) });
  assert.equal(fx.ctrl.importOutdoorShareString('x'), true);
  assert.equal(fx.savedRoutes[1].id, fx.savedRoutes[0].id);
});

// =========================================================================
// 5. game/play-modes.js
// =========================================================================
function makePlayModesFixture() {
  const spoken = [];
  const logs = [];
  const diag = [];
  const state = {
    mode: 'sim',
    lang: 'en',
    toneStyle: 'classic',
    running: false,
    indoorStarting: false,
    gpsStarting: false,
    tutorialStep: 0,
    sessionConfigured: false,
    hasStartedOnce: false,
    hasPlayedIndoorBefore: false,
    indoorFallbackControls: false,
    hasAbsoluteCompass: false,
    indoorOriginDeg: null,
    indoorRadiusM: 4,
    indoorCatchRadiusM: 1,
    indoorRoom: { widthM: 4, lengthM: 5 },
    introHunt: null,
    introHuntCompleted: false,
    catchesTotal: 0,
    targets: [],
    player: { x: 0, y: 0, heading: 0 },
    parkCenter: { x: 0, y: 0 },
    permissions: { geolocation: 'prompt', motion: 'granted', orientation: 'granted' },
    gpsOrigin: null,
    gpsOriginAccuracy: Infinity,
    gpsAccuracy: null,
    gpsLatestLatLon: null,
    gpsSignalLost: false,
    gpsUnreliableAnnounced: false,
    gpsPendingConfirm: null,
    gpsContradiction: null,
    gpsRecoveryEligibility: null,
    gpsLastContradictionRecoveryAt: 0,
    gpsInterferenceRecovery: null,
    gpsRejectedClusters: [],
    gpsFilterState: {},
    lastGpsMoveAt: 0,
    lastGpsTrustedObsAt: 0,
    lastGpsAnyObsAt: 0,
    lastGpsObsEpochMs: 0,
    gpsReceiptLagMs: 0,
    lastOutdoorStepAt: 0,
    outdoorMotionSeenAt: 0,
    headingMode: 'compass',
    osm: { active: false, mode: 'parks_paths', preset: '', autoOfflinePack: '', autoFlippedPathsOnly: false, origin: null, fetchedCenter: null },
    linearRoute: null,
    customZone: null,
    boundaryPriorityUntil: 0,
    lastDisplayedReady: null
  };
  let nowPerfVal = 10000;
  let nowEpochVal = 1700000010000;
  let indoorStartSuperseded = false;
  let gpsSessionSeq = 0;
  let gpsRecoveryAnnounceSeq = 0;
  let filterFn = () => ({ action: 'lock', acc: 5, origin: { lat: 64.135, lon: -21.9 }, originAccuracy: 5 });
  const devSim = { permissions: { geolocation: 'granted' }, geoWatchNextId: 1, geoWatchSuccess: null, geoWatchError: null };
  let calValid = true;
  let permResult = { motion: 'granted', orientation: 'granted' };
  let indoorTracker = null;
  let startPromptOpened = 0;
  let clearedOsm = 0;
  let fetchedOsm = 0;

  const deps = {
    state,
    spoken,
    logs,
    diag,
    DEV_SIM_ENABLED: true,
    get_devSim: () => devSim,
    GPS_THRESHOLDS: { gameplayMaxAgeMs: 18000, gameplayMaxAccM: 25 },
    OSM_PRESETS: { klambratun: { lat: 64.135, lon: -21.9 } },
    EMBEDDED_AUDIO: { tts: {} },
    btnStart: makeEl(),
    btnAnnounce: makeEl(),
    simControls: makeEl(),
    startPromptCard: makeEl(true),
    indoorBoundaryBanner: makeEl(true),
    osmPresetSelect: makeEl(),
    osmModeSelect: makeEl(),
    chkSrMode: makeEl(),
    chkSpeech: makeEl(),
    t: makeBaseLang,
    validateIndoorCalibration: () => ({ valid: calValid }),
    openStartPrompt: () => { startPromptOpened++; },
    closeStartPrompt: () => {},
    set_indoorStartSuperseded: (v) => { indoorStartSuperseded = v; },
    get_indoorStartSuperseded: () => indoorStartSuperseded,
    set_gpsSessionSeq: (v) => { gpsSessionSeq = v; return v; },
    get_gpsSessionSeq: () => gpsSessionSeq,
    set_gpsRecoveryAnnounceSeq: (v) => { gpsRecoveryAnnounceSeq = v; return v; },
    get_gpsRecoveryAnnounceSeq: () => gpsRecoveryAnnounceSeq,
    invalidatePendingOsmFetches: () => {},
    cancelStrideCalibration: () => {},
    cancelIndoorRoomMapping: () => {},
    hideAudioRecoveryBanner: () => {},
    hideIntroNextActionCard: () => {},
    initAudio: () => {},
    requestMotionPermissions: async () => permResult,
    startMediaAnchor: () => {},
    reassertMediaAnchor: () => {},
    clearActiveGpsWatch: () => {},
    ensureAudioRunning: async () => {},
    get_indoorPdr: () => ({ reset() {} }),
    get_outdoorPdr: () => ({ reset() {} }),
    get_indoorDriftLeash: () => ({ resetSession() {} }),
    get_indoorTracker: () => indoorTracker,
    get_audioCtx: () => ({ state: 'running' }),
    get_voiceBus: () => ({}),
    resetIndoorSensorWatchdog: () => {},
    attachIndoorOrientationListeners: () => {},
    endTutorial: () => {},
    releasePortalQueue: () => {},
    resetCustomZoneDraft: () => {},
    resetLinearRouteDraft: () => {},
    captureCurrentIndoorReference: () => ({ x: 0, y: 0, heading: 0, parkCenter: { x: 0, y: 0 } }),
    getCurrentIndoorRoomGeometry: () => null,
    syncPositionRecoveryUI: () => {},
    presentPositionConfirmationUI: () => {},
    isEligibleForIntroHunt: () => false,
    savePrefs: () => {},
    requestWakeLock: () => {},
    startTickLoop: () => {},
    stopTickLoop: () => {},
    spawnParkTargets: () => {},
    syncSessionControlRow: () => {},
    switchTab: () => {},
    setQuickDrawerOpen: () => {},
    applyLanguage: () => {},
    showAudioRecoveryBanner: () => {},
    tick: () => {},
    isPositionConfirmationRequired: () => false,
    isAudioRecoveryBlocking: () => false,
    isIndoorRoomActive: () => false,
    isOutdoorRecordingActive: () => false,
    isBrowsingMenus: () => false,
    isGpsReady: () => Boolean(state.gpsOrigin),
    getCreatureById: () => null,
    clearTargets: () => {},
    clearOsmMapData: () => { clearedOsm++; state.osm.active = false; },
    applyDisplayVisibility: () => {},
    closeSettings: () => {},
    updateGpsStatusUI: () => {},
    updateOsmStatusUI: () => {},
    renderUI: () => {},
    renderLinearRouteUI: () => {},
    setValIfChanged: (el, v) => { el.value = v; },
    setLabelWithIcon: (el, txt) => { el.textContent = txt; },
    addLog: (m) => logs.push(m),
    speakSystem: (m) => spoken.push(m),
    recordDiag: (tag, msg) => diag.push({ tag, msg }),
    silenceDirectionalAudioForGpsLoss: () => {},
    updateContinuousSpeechDucking: () => {},
    getCurrentAdventureObjectiveReminder: () => 'find_next',
    getOfflinePresetMap: () => null,
    reprojectActiveCustomZone: () => {},
    reprojectActiveLinearRoute: () => {},
    fetchOsmMapForOrigin: () => { fetchedOsm++; },
    applyOfflinePresetPaths: () => {},
    translateOsmLocalData: (d) => d,
    applyOsmDataToState: () => {},
    dismissLevelBanner: () => {},
    recordPlayerMovement: () => {},
    feedLinearRouteGpsPoint: () => {},
    playZoneLoopClosePing: () => {},
    haptic: () => {},
    nowPerf: () => nowPerfVal,
    nowEpoch: () => nowEpochVal,
    Geo: { gpsToMeters: (lat, lon, o) => ({ x: (lon - o.lon) * 48000, y: (lat - o.lat) * 111000 }) },
    GpsNav: {
      createGpsFilterState: () => ({}),
      resetGpsFilterState: () => {},
      filterGpsPosition: (opts) => filterFn(opts),
      checkLoopCloseAlert: () => true
    },
    handleOrientation: () => {},
    handleDeviceMotionEvent: () => {}
  };
  return {
    deps, state, devSim, spoken, diag, logs,
    getStartPromptOpened: () => startPromptOpened,
    getClearedOsm: () => clearedOsm,
    getFetchedOsm: () => fetchedOsm,
    advance: (ms) => { nowPerfVal += ms; nowEpochVal += ms; },
    setCalValid: (v) => { calValid = v; },
    setPerm: (p) => { permResult = p; },
    setFilter: (fn) => { filterFn = fn; },
    setIndoorTracker: (tr) => { indoorTracker = tr; },
    ctrl: PlayModesMod.createPlayModesController(deps)
  };
}

test('play-modes enableIndoorMode covers calibration guard, motion denied, and fromModeSwitch pause/prompt', async () => {
  const fx = makePlayModesFixture();
  fx.setCalValid(false);
  await fx.ctrl.enableIndoorMode(true);
  assert.equal(fx.getStartPromptOpened(), 1);
  assert.equal(fx.state.running, false);

  fx.setCalValid(true);
  fx.state.targets = [{ found: false }];
  fx.setPerm({ motion: 'unsupported', orientation: 'granted' });
  await fx.ctrl.enableIndoorMode(true);
  assert.equal(fx.state.indoorFallbackControls, true);
  assert.equal(fx.state.running, true);
  assert.equal(fx.spoken.at(-1), 'motion_unsupported_play');

  // Switch from running outdoor with tracker returning no reference -> opens setup prompt
  fx.state.mode = 'gps';
  fx.state.running = true;
  fx.setPerm({ motion: 'granted', orientation: 'granted' });
  fx.setIndoorTracker({
    onModeRestored: () => ({ restoredReference: null, requiresConfirmation: false, state: {} }),
    onPause: () => {},
    onModeDeactivated: () => {}
  });
  await fx.ctrl.enableIndoorMode(false, { fromModeSwitch: true, wasRunning: true });
  assert.equal(fx.state.running, false);
  assert.equal(fx.getStartPromptOpened(), 2);
});

test('play-modes onGpsPos validates stale/OOO fixes, gap confirmation, contradiction rollback, recovery, and out-of-area preset reset', async () => {
  const fx = makePlayModesFixture();
  await fx.ctrl.enableGpsMode();
  assert.equal(fx.state.mode, 'gps');
  assert.equal(typeof fx.devSim.geoWatchSuccess, 'function');

  // 1. Stale OS timestamp rejected
  fx.devSim.geoWatchSuccess({
    coords: { latitude: 64.135, longitude: -21.9, accuracy: 5 },
    timestamp: fx.deps.nowEpoch() - 25000
  });
  assert.ok(fx.diag.some((d) => d.msg.startsWith('stale_os_ts')));

  // 2. Lock succeeds and triggers OSM fetch
  const lockTs = fx.deps.nowEpoch();
  fx.devSim.geoWatchSuccess({ coords: { latitude: 64.135, longitude: -21.9, accuracy: 5 }, timestamp: lockTs });
  assert.ok(fx.state.gpsOrigin);
  assert.equal(fx.getFetchedOsm(), 1);

  // 3. Duplicate/OOO timestamp rejected
  fx.devSim.geoWatchSuccess({ coords: { latitude: 64.135, longitude: -21.9, accuracy: 5 }, timestamp: lockTs });
  assert.ok(fx.diag.some((d) => d.msg === 'stale_or_ooo_os_ts'));

  // 4. Gap confirm pending + rapid burst blocked + valid corroboration accepted
  fx.state.running = true;
  fx.advance(1000);
  fx.setFilter(() => ({ action: 'rejected_spike', needsConfirm: true, acc: 6, jump: 30 }));
  fx.devSim.geoWatchSuccess({ coords: { latitude: 64.1352, longitude: -21.9, accuracy: 6 }, timestamp: fx.deps.nowEpoch() });
  assert.ok(fx.state.gpsPendingConfirm);

  fx.advance(200); // < 750ms rapid correlated burst
  fx.devSim.geoWatchSuccess({ coords: { latitude: 64.1352, longitude: -21.9, accuracy: 6 }, timestamp: fx.deps.nowEpoch() });
  assert.ok(fx.diag.some((d) => d.msg === 'rapid_correlated_confirm_blocked'));

  fx.advance(1000); // >= 750ms corroborated
  fx.setFilter((opts) => opts.confirmedAfterGap
    ? { action: 'move', isRecovery: true, acc: 6, jump: 30, prevX: 0, prevY: 0, x: 0, y: 22, walkCredit: 0 }
    : { action: 'rejected_spike', needsConfirm: false, acc: 6, jump: 30 });
  fx.devSim.geoWatchSuccess({ coords: { latitude: 64.1352, longitude: -21.9, accuracy: 6 }, timestamp: fx.deps.nowEpoch() });
  assert.ok(fx.state.gpsRecoveryEligibility);
  assert.equal(fx.state.player.y, 22);

  // 5. Contradiction cluster recovery rollback after 3 corroborated fixes spanning >= 1500ms
  fx.setFilter((opts) => opts.confirmedAfterGap
    ? { action: 'move', isRecovery: true, acc: 6, jump: 22, prevX: 0, prevY: 22, x: 0, y: 0, walkCredit: 0 }
    : { action: 'rejected_spike', needsConfirm: false, duringRefine: false, acc: 6, jump: 22 });
  for (let i = 0; i < 3; i++) {
    fx.advance(900);
    fx.devSim.geoWatchSuccess({ coords: { latitude: 64.135, longitude: -21.9, accuracy: 6 }, timestamp: fx.deps.nowEpoch() });
  }
  assert.ok(fx.diag.some((d) => d.msg.startsWith('contradiction_recovery')));
  assert.equal(fx.state.gpsRecoveryEligibility, null);
  assert.equal(fx.state.player.y, 0);

  // 6. Low accuracy announces stop, then recovery announces gps_recovered
  fx.advance(1000);
  fx.setFilter(() => ({ action: 'low_accuracy', acc: 60 }));
  fx.devSim.geoWatchSuccess({ coords: { latitude: 64.135, longitude: -21.9, accuracy: 60 }, timestamp: fx.deps.nowEpoch() });
  assert.equal(fx.state.gpsUnreliableAnnounced, true);

  fx.advance(1000);
  fx.setFilter(() => ({ action: 'jitter', acc: 5 }));
  fx.devSim.geoWatchSuccess({ coords: { latitude: 64.135, longitude: -21.9, accuracy: 5 }, timestamp: fx.deps.nowEpoch() });
  assert.equal(fx.state.gpsUnreliableAnnounced, false);
  assert.equal(fx.spoken.at(-1), 'gps_recovered:find_next');

  // 7. Refine with out-of-area preset clears preset
  fx.state.osm.preset = 'klambratun';
  fx.advance(1000);
  fx.setFilter(() => ({ action: 'refine', acc: 4, origin: { lat: 64.5, lon: -21.9 }, originAccuracy: 4 }));
  fx.devSim.geoWatchSuccess({ coords: { latitude: 64.5, longitude: -21.9, accuracy: 4 }, timestamp: fx.deps.nowEpoch() });
  assert.equal(fx.state.osm.preset, '');
  assert.ok(fx.getClearedOsm() >= 1);

  // 8. Error code 2 triggers signal loss, code 1 reverts to sim mode
  await withGlobalOverrides({ window: { removeEventListener: () => {} } }, () => {
    fx.devSim.geoWatchError({ code: 2, message: 'lost' });
    assert.equal(fx.state.gpsSignalLost, true);
    fx.devSim.geoWatchError({ code: 1, message: 'denied' });
    assert.equal(fx.state.mode, 'sim');
    assert.equal(fx.state.permissions.geolocation, 'denied');
  });
});

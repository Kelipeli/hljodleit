'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const DiagnosticsMod = require('../game/diagnostics.js');
const FlowOnboardingMod = require('../game/flow-onboarding.js');
const OpsDevBridgeMod = require('../game/ops-dev-bridge.js');
const OpsDevApiMod = require('../game/ops-dev-api.js');
const UiLanguageMod = require('../game/ui-language.js');
const UiSettingsMod = require('../game/ui-settings.js');
const UiGameplayBindingsMod = require('../game/ui-gameplay-bindings.js');
const CoreStateSchemaMod = require('../game/core-state-schema.js');

const noop = () => {};

function createMockElement(id = '', opts = {}) {
  const attrs = new Map();
  const classes = new Set(opts.hidden ? ['hidden'] : []);
  const listeners = [];
  let _innerHTML = '';
  const el = {
    id,
    tagName: (opts.tagName || 'div').toUpperCase(),
    textContent: opts.textContent || '',
    value: opts.value !== undefined ? String(opts.value) : '',
    placeholder: '',
    checked: Boolean(opts.checked),
    disabled: Boolean(opts.disabled),
    hidden: Boolean(opts.hidden),
    tabIndex: 0,
    style: {},
    className: '',
    children: [],
    options: opts.options || [],
    parentNode: null,
    get innerHTML() { return _innerHTML; },
    set innerHTML(val) {
      _innerHTML = String(val || '');
      if (_innerHTML === '') el.children = [];
    },
    get lastChild() { return el.children.length ? el.children[el.children.length - 1] : null; },
    classList: {
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      contains: (c) => classes.has(c),
      toggle: (c, force) => {
        const next = force !== undefined ? Boolean(force) : !classes.has(c);
        if (next) classes.add(c); else classes.delete(c);
        return next;
      }
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    hasAttribute: (k) => attrs.has(k),
    removeAttribute: (k) => attrs.delete(k),
    addEventListener(type, fn, options) {
      listeners.push({ type, fn, options });
    },
    removeEventListener(type, fn) {
      const idx = listeners.findIndex((r) => r.type === type && r.fn === fn);
      if (idx >= 0) listeners.splice(idx, 1);
    },
    dispatch(type, event = {}) {
      for (const rec of listeners.slice()) {
        if (rec.type === type) rec.fn({ target: el, preventDefault: noop, ...event });
      }
    },
    listenerCount(type) {
      return type ? listeners.filter((r) => r.type === type).length : listeners.length;
    },
    appendChild(child) {
      if (child) child.parentNode = el;
      el.children.push(child);
      return child;
    },
    prepend(child) {
      if (child) child.parentNode = el;
      el.children.unshift(child);
      return child;
    },
    removeChild(child) {
      const idx = el.children.indexOf(child);
      if (idx >= 0) el.children.splice(idx, 1);
      return child;
    },
    closest() { return null; }
  };
  return el;
}

function createMockRegistry() {
  const entries = [];
  let disposeCount = 0;
  return {
    on(target, type, listener, options) {
      if (!target || typeof target.addEventListener !== 'function' || typeof listener !== 'function') return noop;
      target.addEventListener(type, listener, options);
      const rec = { target, type, listener, options, active: true };
      entries.push(rec);
      return () => {
        if (!rec.active) return;
        rec.active = false;
        if (typeof target.removeEventListener === 'function') target.removeEventListener(type, listener, options);
      };
    },
    size() { return entries.filter((e) => e.active).length; },
    disposeCalls() { return disposeCount; },
    dispose() {
      disposeCount += 1;
      while (entries.length > 0) {
        const rec = entries.pop();
        if (!rec.active) continue;
        rec.active = false;
        if (rec.target && typeof rec.target.removeEventListener === 'function') {
          rec.target.removeEventListener(rec.type, rec.listener, rec.options);
        }
      }
    }
  };
}

function installFakeDomGlobals(fn) {
  const prevDocument = globalThis.document;
  const prevWindow = globalThis.window;
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const body = createMockElement('body');
  const documentElement = { lang: 'is' };
  const docEl = createMockElement('document');
  docEl.body = body;
  docEl.documentElement = documentElement;
  docEl.title = '';
  docEl.activeElement = body;
  docEl.createElement = (tag) => createMockElement('', { tagName: tag });
  const winEl = createMockElement('window');
  winEl.confirm = () => true;
  globalThis.document = docEl;
  globalThis.window = winEl;
  Object.defineProperty(globalThis, 'navigator', {
    value: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)' },
    configurable: true,
    writable: true
  });
  try {
    return fn({ docEl, winEl, body, documentElement });
  } finally {
    globalThis.document = prevDocument;
    globalThis.window = prevWindow;
    if (prevNavDesc) Object.defineProperty(globalThis, 'navigator', prevNavDesc);
    else delete globalThis.navigator;
  }
}

function makeLocaleBundle(lang) {
  return new Proxy({
    title: `Title-${lang}`,
    subtitle: `Sub-${lang}`,
    explorerSubtitle: `ExpSub-${lang}`,
    tabPlay: `Play-${lang} P`,
    tabCollection: `Collection-${lang} C`,
    tabSettings: `Settings-${lang} S`,
    presetKlambratun: `Klambratun-${lang}`,
    presetLaugardalur: `Laugardalur-${lang}`,
    presetTjornin: `Tjornin-${lang}`,
    presetVedurstofuhaed: `Vedurstofuhaed-${lang}`,
    presetRaudavatn: `Raudavatn-${lang}`,
    presetOskjuhlid: `Oskjuhlid-${lang}`,
    spawnExactShort: `Exact-${lang}`,
    safety: `<b>Safe-${lang}</b>`,
    quickStartItems: [`Q1-${lang}`, `Q2-${lang}`],
    countFixed: (n) => `Count-${lang}-${n}`,
    tutStepBadge: (a, b) => `${lang}:${a}/${b}`,
    levelNames: [`L1-${lang}`, `L2-${lang}`],
    levelUpTitle: (l, n) => `Up-${lang}-${l}-${n}`,
    levelRuleSummary: () => `Rule-${lang}`,
    continueLevelBtn: (l) => `Cont-${lang}-${l}`,
    introNextTitle: (n) => `Next-${lang}-${n}`,
    introNextDesc: (n) => `Desc-${lang}-${n}`,
    lastOutdoorCustom: (n) => `Custom(${n})`,
    lastOutdoorLinear: (n) => `Linear(${n})`,
    lastOutdoorArea: 'Area',
    lastOutdoorRadius: (r) => `Radius(${r})`,
    lastIndoorRoom: (w, l) => `Room(${w}x${l})`,
    lastIndoorRadius: (r) => `InRadius(${r})`,
    startPromptIndoorReturningDescRoom: (w, l, p, e) => `RetRoom:${w}x${l}:${p}:${e}`,
    startPromptIndoorReturningDescRadius: (r, p, e) => `RetRad:${r}:${p}:${e}`,
    startPromptIndoorUsePreviousBtn: (s) => `UsePrev:${s}`,
    startPromptSameBtn: (s) => `Same:${s}`,
    startPromptCurrentBtn: (s) => `Curr:${s}`,
    startPromptOutdoorSummary: (s) => `OutSum:${s}`,
    startPromptRadiusBtn: (r) => `RadBtn:${r}`,
    levelRuleRow: (cfg) => `<span>LVL-${cfg.level}-${lang}</span>`,
    storyUi: { btnHearIntro: `HearIntro-${lang}` },
    learning: { offlinePrepareBtn: `Prep-${lang}` }
  }, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (typeof prop === 'symbol') return undefined;
      return `${lang}:${String(prop)}`;
    }
  });
}

// =========================================================================
// 1. game/diagnostics.js
// =========================================================================

test('diagnostics: ring buffer caps entries, sanitizes tags, and returns defensive copies', () => {
  let tMs = 1234;
  const logger = DiagnosticsMod.createDiagnosticsLogger({
    maxEntries: 5,
    nowPerf: () => tMs
  });

  logger.record('  GPS!@#$$%^', 'first');
  tMs = 2500;
  logger.record('ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890', 'truncated-tag');
  tMs = 3000;
  logger.record('', 'empty-tag');
  logger.record('audio', 'a1');
  logger.record('audio', 'a2');
  logger.record('error', 'overflow-evicts-first');

  const events = logger.getEvents();
  assert.equal(events.length, 5);
  assert.equal(events[0], '[2.5s] abcdefghijklmnopqrstuvwx: truncated-tag');
  assert.equal(events[1], '[3.0s] info: empty-tag');
  assert.equal(events[4], '[3.0s] error: overflow-evicts-first');

  // Defensive copy check
  events.push('mutated');
  assert.equal(logger.getEvents().length, 5);

  const counts = logger.getEventCounts();
  assert.equal(counts.gps, 1);
  assert.equal(counts.abcdefghijklmnopqrstuvwx, 1);
  assert.equal(counts.info, 1);
  assert.equal(counts.audio, 2);
  assert.equal(counts.error, 1);
  counts.gps = 999;
  assert.equal(logger.getEventCounts().gps, 1);
});

test('diagnostics: clamps invalid maxEntries (<5 or non-finite) to 120', () => {
  const loggerSmall = DiagnosticsMod.createDiagnosticsLogger({ maxEntries: 2, nowPerf: () => 0 });
  const loggerNaN = DiagnosticsMod.createDiagnosticsLogger({ maxEntries: NaN, nowPerf: () => 0 });
  for (let i = 0; i < 125; i += 1) {
    loggerSmall.record('info', `e${i}`);
    loggerNaN.record('info', `n${i}`);
  }
  assert.equal(loggerSmall.getEvents().length, 120);
  assert.equal(loggerSmall.getEvents()[0], '[0.0s] info: e5');
  assert.equal(loggerNaN.getEvents().length, 120);
  assert.equal(loggerNaN.getEvents()[0], '[0.0s] info: n5');
});

test('diagnostics: formatReport renders full, partial, and null snapshots accurately', () => {
  const logger = DiagnosticsMod.createDiagnosticsLogger({ maxEntries: 10, nowPerf: () => 4000 });
  logger.record('gps', 'fix=8m');

  const emptyReport = logger.formatReport(null);
  assert.match(emptyReport, /Hljodleit \/ SoundSeekers Local Diagnostics/);
  assert.match(emptyReport, /Version: unknown\n/);
  assert.match(emptyReport, /acc=n\/a/);
  assert.match(emptyReport, /spawn=\?-\?m/);
  assert.doesNotMatch(emptyReport, /Gameplay:/);
  assert.doesNotMatch(emptyReport, /Toggles:/);
  assert.match(emptyReport, /Recent events \(1\):\n\[4\.0s\] gps: fix=8m/);

  const fullReport = logger.formatReport({
    version: '2.0.1',
    platform: 'iOS',
    lang: 'en',
    ageProfile: 'adult',
    mode: 'gps',
    subMode: 'area',
    running: true,
    sessionConfigured: true,
    hasStartedOnce: true,
    audioState: 'running',
    voiceSpeaking: true,
    synthState: 'idle',
    permGeo: 'granted',
    permMotion: 'granted',
    permOrient: 'prompt',
    playerX: 1.26,
    playerY: -3.44,
    playerHeading: 89.6,
    indoorRadiusM: 5,
    indoorCatchRadiusM: 1,
    strideM: 0.65,
    indoorStepSens: 'firm',
    indoorSteps: 12,
    motionEvents: 88,
    playRadiusM: 40,
    spawnMinM: 10,
    spawnMaxM: 25,
    gpsAccuracy: 6,
    stepGateActive: true,
    level: 3,
    score: 210,
    catchesTotal: 7,
    difficulty: 'hard',
    activeCountPref: '3',
    tutorialStep: 0,
    toggles: 'sr=true',
    mapState: 'osm=active',
    encounterState: 'riddle',
    targetsSummary: '2 active'
  });

  assert.match(fullReport, /Version: 2\.0\.1 \| Platform: iOS/);
  assert.match(fullReport, /Lang: en \| Age: adult \| Mode: gps \(area\)/);
  assert.match(fullReport, /Player: x=1\.3m, y=-3\.4m, h=90deg/);
  assert.match(fullReport, /Outdoor: r=40m, spawn=10-25m, acc=6m, stepGate=true/);
  assert.match(fullReport, /Gameplay: lvl=3, score=210, catches=7, diff=hard, activePref=3, tutStep=0/);
  assert.match(fullReport, /Toggles: sr=true/);
  assert.match(fullReport, /Map: osm=active/);
  assert.match(fullReport, /Encounter: riddle/);
  assert.match(fullReport, /Targets: 2 active/);

  logger.clear();
  assert.equal(logger.getEvents().length, 0);
  assert.deepEqual(logger.getEventCounts(), {});

  logger.record('info', 'x');
  logger.reset();
  assert.equal(logger.getEvents().length, 0);

  logger.record('info', 'y');
  logger.dispose();
  assert.equal(logger.getEvents().length, 0);
});

// =========================================================================
// 2. game/flow-onboarding.js
// =========================================================================

test('flow-onboarding: constructor rejects missing or non-object deps', () => {
  assert.throws(() => FlowOnboardingMod.createFlowOnboardingController(), /deps object is required/);
  assert.throws(() => FlowOnboardingMod.createFlowOnboardingController(null), /deps object is required/);
});

test('flow-onboarding: syncWelcomeCard, dismissWelcomeCard, and reopenWelcomeCard handle all states', () => {
  installFakeDomGlobals(({ body }) => {
    const els = {};
    const getEl = (id) => (els[id] || (els[id] = createMockElement(id)));
    const state = CoreStateSchemaMod.createInitialGameState();
    state.lang = 'en';
    state.ageProfile = 'under6';
    const welcomeCard = createMockElement('welcomeCard', { hidden: true });
    const chkSrMode = createMockElement('chkSrMode', { checked: true });
    const L = makeLocaleBundle('en');
    const calls = [];

    const ctrl = FlowOnboardingMod.createFlowOnboardingController({
      $: getEl,
      state,
      t: () => L,
      welcomeCard,
      chkSrMode,
      btnWelcomeAgeUnder6: createMockElement('btnWelcomeAgeUnder6'),
      btnWelcomeAge6to12: createMockElement('btnWelcomeAge6to12'),
      btnWelcomeAgeAdult: createMockElement('btnWelcomeAgeAdult'),
      btnWelcomeLangIs: createMockElement('btnWelcomeLangIs'),
      btnWelcomeLangEn: createMockElement('btnWelcomeLangEn'),
      btnWelcomeLangDa: createMockElement('btnWelcomeLangDa'),
      btnWelcomeDone: createMockElement('btnWelcomeDone'),
      btnWelcomeTutorial: createMockElement('btnWelcomeTutorial'),
      btnWelcomeLearn: createMockElement('btnWelcomeLearn'),
      btnWelcomeTestAudio: createMockElement('btnWelcomeTestAudio'),
      btnWelcomeSr: createMockElement('btnWelcomeSr'),
      welcomeAgeHint: createMockElement('welcomeAgeHint'),
      setTextIfChanged: (el, txt) => { if (el) el.textContent = String(txt); },
      setAttrIfChanged: (el, k, v) => { if (el) el.setAttribute(k, v); },
      savePrefs: () => calls.push('savePrefs'),
      syncModalIsolation: () => calls.push('syncModal'),
      restorePlayFocus: () => calls.push('restoreFocus'),
      speakSystem: (m) => calls.push(`speak:${m}`),
      setGameRunning: (r) => { state.running = r; calls.push(`running:${r}`); },
      switchTab: (tab) => calls.push(`tab:${tab}`),
      setQuickDrawerOpen: (o) => calls.push(`drawer:${o}`),
      focusSafely: (el) => calls.push(`focus:${el && el.id}`)
    });

    ctrl.syncWelcomeCard();
    assert.equal(welcomeCard.classList.contains('hidden'), false);
    assert.equal(body.classList.contains('first-run'), true);
    assert.equal(ctrl.deps.btnWelcomeLangEn.getAttribute('aria-pressed'), 'true');
    assert.equal(ctrl.deps.btnWelcomeLangIs.getAttribute('aria-pressed'), 'false');
    assert.equal(ctrl.deps.btnWelcomeAgeUnder6.getAttribute('aria-pressed'), 'true');
    assert.equal(ctrl.deps.btnWelcomeSr.getAttribute('aria-pressed'), 'true');
    assert.equal(ctrl.deps.btnWelcomeSr.textContent, L.welcomeSrOn);

    // Dismiss saves prefs and restores focus
    ctrl.dismissWelcomeCard(true);
    assert.equal(state.onboardingDone, true);
    assert.equal(welcomeCard.classList.contains('hidden'), true);
    assert.equal(body.classList.contains('first-run'), false);
    assert.ok(calls.includes('savePrefs'));
    assert.ok(calls.includes('restoreFocus'));

    // Hidden when onboardingDone
    ctrl.syncWelcomeCard();
    assert.equal(welcomeCard.classList.contains('hidden'), true);

    // Reopen blocked during active encounter
    state.activeRiddle = { id: 'r1' };
    assert.equal(ctrl.reopenWelcomeCard(), false);
    assert.ok(calls.some((c) => c.startsWith('speak:')));

    // Reopen succeeds when idle, stops running game, focuses welcomeTitle
    state.activeRiddle = null;
    state.running = true;
    assert.equal(ctrl.reopenWelcomeCard(), true);
    assert.equal(state.running, false);
    assert.equal(state.onboardingDone, false);
    assert.equal(welcomeCard.classList.contains('hidden'), false);
    assert.ok(calls.includes('focus:welcomeTitle'));

    ctrl.reset();
    ctrl.dispose();
  });
});

test('flow-onboarding: syncStartPromptIndoor, syncStartPromptOutdoor, open/close cancel restore', () => {
  const els = {};
  const getEl = (id) => (els[id] || (els[id] = createMockElement(id)));
  const state = CoreStateSchemaMod.createInitialGameState();
  state.toneStyle = 'explorer';
  state.indoorPlayMode = 'room';
  state.indoorRoom = { widthM: 4.0, lengthM: 6.0 };
  state.indoorRadiusM = 5.0;
  state.playRadiusM = 35;

  let snapshot = null;
  let indoorView = 'returning';
  let draftRadius = 5.0;
  const L = makeLocaleBundle('en');
  L.explorerStartPromptIndoorTitlePortal = 'ExpPortalTitle';
  L.explorerStartPromptIndoorDescPortal = 'ExpPortalDesc';
  L.explorerStartPromptIndoorBtnPortal = 'ExpPortalBtn';
  let restoredIndoor = false;
  let rendered = false;

  const startPromptCard = createMockElement('startPromptCard', { hidden: true });
  const radiusSlider = createMockElement('radiusSlider', { value: '35' });
  const radiusVal = createMockElement('radiusVal');
  const outdoorAreaModeSelect = createMockElement('outdoorAreaModeSelect', { value: 'radius' });

  const ctrl = FlowOnboardingMod.createFlowOnboardingController({
    $: getEl,
    state,
    t: () => L,
    startPromptCard,
    startPromptTitle: createMockElement('startPromptTitle'),
    startPromptDesc: createMockElement('startPromptDesc'),
    startPromptIndoorPane: createMockElement('startPromptIndoorPane'),
    startPromptOutdoorPane: createMockElement('startPromptOutdoorPane'),
    startPromptIndoorReturningView: createMockElement('startPromptIndoorReturningView'),
    startPromptIndoorSameWrap: createMockElement('startPromptIndoorSameWrap'),
    startPromptIndoorConfigView: createMockElement('startPromptIndoorConfigView'),
    startPromptIndoorBackWrap: createMockElement('startPromptIndoorBackWrap'),
    btnStartPromptIndoorSame: createMockElement('btnStartPromptIndoorSame'),
    btnStartPromptIndoorChange: createMockElement('btnStartPromptIndoorChange'),
    btnStartPromptIndoorBack: createMockElement('btnStartPromptIndoorBack'),
    startPromptIndoorRadius: createMockElement('startPromptIndoorRadius'),
    startPromptIndoorRadiusVal: createMockElement('startPromptIndoorRadiusVal'),
    btnStartPromptIndoorGo: createMockElement('btnStartPromptIndoorGo'),
    btnStartPromptMapRoom: createMockElement('btnStartPromptMapRoom'),
    startPromptOutdoorSummary: createMockElement('startPromptOutdoorSummary'),
    startPromptOutdoorRadius: createMockElement('startPromptOutdoorRadius'),
    startPromptOutdoorRadiusVal: createMockElement('startPromptOutdoorRadiusVal'),
    startPromptSameWrap: createMockElement('startPromptSameWrap'),
    btnStartPromptSame: createMockElement('btnStartPromptSame'),
    btnStartPromptOsmArea: createMockElement('btnStartPromptOsmArea'),
    btnStartPromptRadius: createMockElement('btnStartPromptRadius'),
    btnStartPromptArea: createMockElement('btnStartPromptArea'),
    btnStartPromptLinear: createMockElement('btnStartPromptLinear'),
    btnStartPromptCustomize: createMockElement('btnStartPromptCustomize'),
    btnStartPromptCancel: createMockElement('btnStartPromptCancel'),
    btnStart: createMockElement('btnStart'),
    radiusSlider,
    radiusVal,
    outdoorAreaModeSelect,
    setTextIfChanged: (el, txt) => { if (el) el.textContent = String(txt); },
    setAttrIfChanged: (el, k, v) => { if (el) el.setAttribute(k, v); },
    isHomePortalActive: () => true,
    getStartPromptSnapshot: () => snapshot,
    setStartPromptSnapshot: (s) => { snapshot = s; },
    captureStartPromptSnapshot: () => ({ indoorRadiusM: 5.0, indoorPlayMode: state.indoorPlayMode, indoorRoom: { ...state.indoorRoom }, playRadiusM: 35, outdoorAreaMode: 'radius' }),
    hasSnapshotPreviousIndoorArea: (s) => Boolean(s && s.indoorRoom && s.indoorRoom.widthM >= 1.5),
    getStartPromptIndoorView: () => indoorView,
    setStartPromptIndoorView: (v) => { indoorView = v; },
    getStartPromptDraftRadiusM: () => draftRadius,
    setStartPromptDraftRadiusM: (r) => { draftRadius = r; },
    syncIndoorPresetAria: noop,
    getOfflinePresetMap: (k) => (k === 'klambratun' ? { name: 'Klambratun' } : null),
    getOutdoorSpawnRange: () => ({ minM: 10, maxM: 20, exact: false }),
    ensureAudioRunning: noop,
    setQuickDrawerOpen: noop,
    syncModalIsolation: noop,
    focusSafely: noop,
    announceStartPromptHeading: noop,
    restoreIndoorFromSnapshot: () => { restoredIndoor = true; },
    syncSliderAria: noop,
    renderUI: () => { rendered = true; }
  });

  // Returning view with room summary
  ctrl.openStartPrompt();
  assert.equal(indoorView, 'returning');
  assert.equal(ctrl.deps.startPromptDesc.textContent, 'RetRoom:4.0x6.0:true:true');
  assert.equal(ctrl.deps.btnStartPromptIndoorSame.textContent, 'UsePrev:Room(4.0x6.0)');
  assert.equal(ctrl.deps.startPromptIndoorConfigView.classList.contains('hidden'), true);
  assert.equal(ctrl.deps.btnStartPromptIndoorGo.textContent, 'ExpPortalBtn');

  // Switch to configure view (no previous area forces configure even if view was returning)
  ctrl.deps.hasSnapshotPreviousIndoorArea = () => false;
  indoorView = 'returning';
  ctrl.syncStartPromptIndoor(L);
  assert.equal(indoorView, 'configure');
  assert.equal(ctrl.deps.startPromptTitle.textContent, 'ExpPortalTitle');
  assert.equal(ctrl.deps.startPromptDesc.textContent, 'ExpPortalDesc');

  // Outdoor summaries across custom, linear, area, radius
  state.outdoorAreaMode = 'custom';
  state.customZone.activeZone = { name: 'ParkA' };
  assert.equal(ctrl.getOutdoorLastTimeSummary(L), 'Custom(ParkA) • 10–20 m');
  state.outdoorAreaMode = 'linear';
  state.linearRoute.activeRoute = { name: 'PathB' };
  state.osm.preset = 'klambratun';
  assert.equal(ctrl.getOutdoorLastTimeSummary(L), 'Linear(PathB) (Klambratun) • 10–20 m');
  state.outdoorAreaMode = 'area';
  assert.equal(ctrl.getOutdoorLastTimeSummary(L), 'Area (Klambratun) • 10–20 m');
  state.outdoorAreaMode = 'radius';
  state.mode = 'gps';
  ctrl.syncStartPromptCard();
  assert.equal(ctrl.deps.btnStartPromptSame.textContent, 'Curr:Radius(35) (Klambratun) • 10–20 m');

  // Cancel close restores snapshot values
  state.playRadiusM = 80;
  state.outdoorAreaMode = 'area';
  ctrl.closeStartPrompt(true, { cancelled: true });
  assert.equal(restoredIndoor, true);
  assert.equal(rendered, true);
  assert.equal(state.playRadiusM, 35);
  assert.equal(state.outdoorAreaMode, 'radius');
  assert.equal(snapshot, null);
  assert.equal(startPromptCard.classList.contains('hidden'), true);
});

// =========================================================================
// 3. game/ops-dev-bridge.js
// =========================================================================

test('ops-dev-bridge: categorizes reports, enforces allowlist, buffers logs, and resets cached sig', () => {
  installFakeDomGlobals(() => {
    const state = CoreStateSchemaMod.createInitialGameState();
    state.mode = 'gps';
    state.lang = 'en';
    state.gpsAccuracy = 18;
    state.gpsOrigin = { lat: 64.1, lon: -21.9 };
    state.gpsLatestLatLon = { lat: 64.1, lon: -21.9 };
    state.catchesTotal = 4;
    state.level = 2;

    const levelRulesList = createMockElement('levelRulesList');
    const logBox = createMockElement('logBox');
    const pendingLogEntries = [];
    let browsingMenus = true;
    const allowedCats = new Set(['other', 'sound', 'movement', 'direction', 'screen_reader', 'gps', 'story', 'offline', 'freeze']);
    const diag = DiagnosticsMod.createDiagnosticsLogger({ nowPerf: () => 0 });
    diag.record('gps', 'ok');
    diag.record('secret_pii', 'lat=64.1');

    const ctrl = OpsDevBridgeMod.createOpsDevBridgeController({
      state,
      levelRulesList,
      logBox,
      chkSrMode: { checked: true },
      chkSpeech: { checked: false },
      getLevelConfig: (lvl) => ({ level: lvl }),
      t: () => makeLocaleBundle(state.lang),
      get_pendingLogEntries: () => pendingLogEntries,
      isBrowsingMenus: () => browsingMenus,
      get_ALLOWED_REPORT_CATEGORIES: () => allowedCats,
      getGpsReadinessState: () => ({ ready: true }),
      get_diag: () => diag,
      get_audioCtx: () => ({ state: 'running' }),
      isHomePortalActive: () => true,
      isIndoorRoomActive: () => false
    });

    assert.throws(() => OpsDevBridgeMod.createOpsDevBridgeController(null), /deps object is required/);

    // Screen reader must win over sound when both match
    assert.equal(ctrl.inferReportCategory('other', 'VoiceOver audio lost focus'), 'screen_reader');
    assert.equal(ctrl.inferReportCategory('other', 'skref virka ekki'), 'movement');
    assert.equal(ctrl.inferReportCategory('other', 'compass heading wrong'), 'direction');
    assert.equal(ctrl.inferReportCategory('other', 'no sound playing'), 'sound');
    assert.equal(ctrl.inferReportCategory('other', 'gps drift'), 'gps');
    assert.equal(ctrl.inferReportCategory('other', 'story chapter'), 'story');
    assert.equal(ctrl.inferReportCategory('other', 'offline cache broken'), 'offline');
    assert.equal(ctrl.inferReportCategory('other', 'app freeze crash'), 'freeze');
    assert.equal(ctrl.inferReportCategory('gps', 'sounds quiet'), 'gps');
    assert.equal(ctrl.inferReportCategory('bogus', 'unmatched note'), 'other');
    assert.equal(ctrl.getGeneralPlatformCategory(), 'iOS');

    // Strict allowlist sanitizer strips unknown/injected fields and clamps numbers
    assert.equal(ctrl.sanitizeSafeDiagnosticsObject(null), null);
    assert.equal(ctrl.sanitizeSafeDiagnosticsObject([]), null);
    const cleaned = ctrl.sanitizeSafeDiagnosticsObject({
      platform: 'EvilOS',
      mode: 'gps',
      lang: 'xx',
      ageProfile: 'adult',
      toneStyle: 'explorer',
      srMode: 1,
      speechOn: 0,
      portalOn: true,
      audioState: 'bad',
      perms: { motion: 'granted', orientation: 'bad', geo: 'denied' },
      gpsAccuracyBucket: '<=10m',
      indoorAreaType: 'room',
      catchesTotal: 9999999,
      level: -3,
      eventCounts: { audio: 5.9, evil: 10, gps: 50000, error: -1 },
      lat: 64.1466,
      userEmail: 'a@b.com'
    });
    assert.equal(cleaned.schema, 'safe-v2');
    assert.equal(cleaned.platform, 'iOS');
    assert.equal(cleaned.lang, 'is');
    assert.equal(cleaned.audioState, 'idle');
    assert.equal(cleaned.perms.orientation, 'unknown');
    assert.equal(cleaned.catchesTotal, 99999);
    assert.equal(cleaned.level, 1);
    assert.deepEqual(cleaned.eventCounts, { audio: 5, gps: 9999 });
    assert.equal('lat' in cleaned, false);
    assert.equal('userEmail' in cleaned, false);

    // Transmissible diagnostics JSON
    const tx = JSON.parse(ctrl.buildTransmissibleDiagnostics());
    assert.equal(tx.gpsAccuracyBucket, '11-30m');
    assert.deepEqual(tx.eventCounts, { gps: 1 });
    assert.equal(tx.srMode, true);
    assert.equal(tx.speechOn, false);

    // Buffering & 35-item cap
    for (let i = 0; i < 40; i += 1) ctrl.addLog(`msg-${i}`);
    assert.equal(pendingLogEntries.length, 35);
    browsingMenus = false;
    ctrl.flushPendingLogs();
    assert.equal(pendingLogEntries.length, 0);
    assert.equal(logBox.children.length, 35);

    // Real reset() clears lastLevelRulesSig so renderLevelRules re-renders
    ctrl.renderLevelRules();
    assert.equal(levelRulesList.children.length, 5);
    levelRulesList.children.length = 0;
    ctrl.renderLevelRules();
    assert.equal(levelRulesList.children.length, 0); // cached sig skipped re-render
    ctrl.reset();
    ctrl.renderLevelRules();
    assert.equal(levelRulesList.children.length, 5); // reset cleared lastLevelRulesSig

    levelRulesList.children.length = 0;
    ctrl.dispose();
    ctrl.renderLevelRules();
    assert.equal(levelRulesList.children.length, 5);
  });
});

// =========================================================================
// 4. game/ops-dev-api.js
// =========================================================================

test('ops-dev-api: install idempotency, DEV_SIM_ENABLED guard, state/movement/events, and dispose', () => {
  installFakeDomGlobals(({ winEl }) => {
    const state = CoreStateSchemaMod.createInitialGameState();
    state.starTokens = 7;
    state.score = 120;
    state.targets = [{
      uid: 't1',
      arch: { id: 'cricket', names: { is: 'Engispretta', en: 'Cricket', da: 'Græshoppe' } },
      x: 0,
      y: 4,
      found: false,
      elapsedSec: 1,
      timeLimitSec: 30,
      wrongTries: 0,
      lastPlayedAt: 0
    }];
    const reg = createMockRegistry();
    const devSim = { clockOverride: false, perfMs: 0, epochMs: 0, timers: new Map(), lastSpokenText: 'hi', reactionClipsPlayed: [] };
    const indoorPdr = { steps: 3, jumps: 1, lastStrideM: 0.55, headingDeg: 0, syncHeadingReference: noop };
    const subscribed = [];

    assert.throws(() => OpsDevApiMod.createOpsDevApiController(null), /deps object is required/);

    // Guard: does not install when DEV_SIM_ENABLED is false
    const disabledCtrl = OpsDevApiMod.createOpsDevApiController({ DEV_SIM_ENABLED: false });
    disabledCtrl.install();
    assert.equal(winEl.__SOUNDSEEKERS_DEV__, undefined);

    const ctrl = OpsDevApiMod.createOpsDevApiController({
      DEV_SIM_ENABLED: true,
      registry: reg,
      state,
      OSM_PRESETS: { klambratun: { lat: 64.138, lon: -21.915 } },
      CREATURES: [{ id: 'cricket', names: { is: 'Engispretta', en: 'Cricket', da: 'Græshoppe' } }],
      get_devSim: () => devSim,
      get_tickTimer: () => 42,
      get_indoorPdr: () => indoorPdr,
      get_indoorTracker: () => null,
      get_sfxBus: () => ({ gain: { value: 0.8 } }),
      voice: { getTtsBufferCount: () => 2 },
      subscribeEvents: (fn) => { subscribed.push(fn); return () => subscribed.pop(); },
      setSeededRng: noop,
      clearSeededRng: noop,
      getLevelConfig: (lvl) => ({ level: lvl }),
      getLevelForScore: () => 2,
      hasActiveIndoorRoom: () => false,
      activePlayRadiusM: () => 5,
      captureRadius: () => 1,
      isRiddlesActive: () => false,
      isMovementChallengesActive: () => true,
      isHomePortalActive: () => true,
      getPortalCarryCapacity: () => 2,
      isOutdoorRecordingActive: () => false,
      relativeAngleDeg: () => 0,
      normalizeDeg: (d) => ((d % 360) + 360) % 360,
      recordPlayerMovement: noop,
      captureCurrentIndoorReference: () => ({}),
      nowPerf: () => 1000,
      nowEpoch: () => 2000,
      tick: noop,
      renderUI: noop,
      clearTargets: () => { state.targets = []; },
      createTarget: (arch, x, y, _rules, opts) => ({ uid: opts.uid, arch, x, y, found: false, elapsedSec: 0, timeLimitSec: 30, wrongTries: 0, lastPlayedAt: 0 }),
      getActiveLevelRules: () => ({ maxActive: 3 }),
      metersOffsetToLatLon: (x, y, o) => ({ lat: o.lat + y / 111320, lon: o.lon + x / 50000 })
    });

    ctrl.install();
    const api = winEl.__SOUNDSEEKERS_DEV__;
    assert.ok(api);
    assert.equal(ctrl.bound, true);
    // Second install is idempotent
    ctrl.install();
    assert.equal(winEl.__SOUNDSEEKERS_DEV__, api);

    const snap = api.getState();
    assert.equal(snap.tickLoopActive, true);
    assert.equal(snap.starTokens, 7);
    assert.equal(snap.starCrowns, 2);
    assert.equal(snap.targets.length, 1);
    assert.equal(snap.targets[0].dist, 4);
    assert.equal(snap.sfxBusGain, 0.8);

    const unsub = api.subscribeEvents(noop);
    assert.equal(subscribed.length, 1);
    unsub();
    assert.equal(subscribed.length, 0);

    const p = api.setPlayer({ x: 1, y: 2, heading: -10 });
    assert.deepEqual(p, { x: 1, y: 2, heading: 350 });
    assert.equal(api.turn(20), 10);
    assert.equal(api.moveCreature('nonexistent', { x: 9, y: 9 }), false);
    assert.equal(api.moveCreature('t1', { x: 1, y: 6 }), true);
    assert.equal(api.walkTowardCreature('t1', 1.5, true), 2.5);
    assert.equal(api.walkAwayFromCreature('t1', 1.0), 3.5);
    assert.equal(api.spawnEncounter({ creatureId: 'cricket', distM: 5, bearingRelDeg: 0 }).x !== undefined, true);
    assert.equal(api.setCreatures([{ id: 'cricket', x: 2, y: 3 }]), 1);

    ctrl.dispose();
    assert.equal(ctrl.bound, false);
    assert.equal(reg.disposeCalls(), 1);
    ctrl.reset();
    assert.equal(reg.disposeCalls(), 2);
  });
});

// =========================================================================
// 5. game/ui-language.js
// =========================================================================

test('ui-language: applyLanguage updates is/en/da, OSM preset options, slider aria, and reset clears cache', () => {
  installFakeDomGlobals(({ docEl, documentElement }) => {
    const els = {};
    const getEl = (id) => (els[id] || (els[id] = createMockElement(id)));
    const state = CoreStateSchemaMod.createInitialGameState();
    state.indoorRadiusM = 4.5;
    state.indoorCatchRadiusM = 1.2;
    state.strideM = 0.58;
    state.playRadiusM = 50;
    state.outdoorSpawnMinM = 12;
    state.outdoorSpawnMaxM = 0;

    const presetOpts = [
      createMockElement('', { value: 'klambratun' }),
      createMockElement('', { value: 'laugardalur' }),
      createMockElement('', { value: 'unknown_preset' })
    ];
    const osmPresetSelect = createMockElement('osmPresetSelect', { options: presetOpts });
    const spawnMaxInput = createMockElement('spawnMaxInput');
    const volSlider = createMockElement('volSlider', { value: '0.75' });
    const safeSpotRadiusSlider = createMockElement('safeSpotRadiusSlider', { value: 'not-a-number' });
    const events = [];

    const ctrl = UiLanguageMod.createUiLanguageController({
      $: getEl,
      state,
      t: () => makeLocaleBundle(state.lang),
      HELP_CONTENT: { is: { title: 'H-is', faq: [['Q', 'A']] }, en: { title: 'H-en', faq: [['Q', 'A']] }, da: { title: 'H-da', faq: [['Q', 'A']] } },
      osmPresetSelect,
      spawnMaxInput,
      volSlider,
      safeSpotRadiusSlider,
      indoorRadiusSlider: createMockElement('indoorRadiusSlider'),
      indoorCatchSlider: createMockElement('indoorCatchSlider'),
      jumpLureSlider: createMockElement('jumpLureSlider'),
      strideSlider: createMockElement('strideSlider'),
      radiusSlider: createMockElement('radiusSlider'),
      spawnMinInput: createMockElement('spawnMinInput'),
      startPromptIndoorRadius: createMockElement('startPromptIndoorRadius'),
      startPromptOutdoorRadius: createMockElement('startPromptOutdoorRadius'),
      tabPlay: createMockElement('tabPlay'),
      tabCollection: createMockElement('tabCollection'),
      tabSettings: createMockElement('tabSettings'),
      btnCloseQuickSettings: createMockElement('btnCloseQuickSettings'),
      btnCalibrateHeading: createMockElement('btnCalibrateHeading'),
      btnSaveRoute: createMockElement('btnSaveRoute'),
      btnSkipTutorial: createMockElement('btnSkipTutorial'),
      tutorialTitle: createMockElement('tutorialTitle'),
      tutorialStepBadge: createMockElement('tutorialStepBadge'),
      tutorialText: createMockElement('tutorialText'),
      btnResetScore: createMockElement('btnResetScore'),
      btnStart: createMockElement('btnStart'),
      btnMode: createMockElement('btnMode'),
      btnCallHome: createMockElement('btnCallHome'),
      btnRespawn: createMockElement('btnRespawn'),
      btnDropHere: createMockElement('btnDropHere'),
      btnAnnounce: createMockElement('btnAnnounce'),
      btnRepeatRiddle: createMockElement('btnRepeatRiddle'),
      btnPlayAgain: createMockElement('btnPlayAgain'),
      btnVictoryCollection: createMockElement('btnVictoryCollection'),
      btnCopyOm: createMockElement('btnCopyOm'),
      btnExportOm: createMockElement('btnExportOm'),
      victoryTitle: createMockElement('victoryTitle'),
      victoryRule: createMockElement('victoryRule'),
      chkSrMode: createMockElement('chkSrMode'),
      setTextIfChanged: (el, v) => { if (el) el.textContent = String(v); },
      setLabelWithIcon: (el, v) => { if (el) el.textContent = String(v); },
      setAttrIfChanged: (el, k, v) => { if (el) el.setAttribute(k, v); },
      setValIfChanged: (el, v) => { if (el) el.value = String(v); },
      stripTrailingIcon: (v) => String(v),
      formatLureDist: (m) => `${m}m lure`,
      syncWelcomeCard: noop,
      syncModalIsolation: noop,
      getPosRecoveryDesc: () => 'pos',
      updateAgeProfileSummary: noop,
      syncQuickDrawerMode: noop,
      updateIndoorSensorStatus: noop,
      syncOutdoorModeUI: noop,
      renderCustomZoneUI: noop,
      renderLinearRouteUI: noop,
      syncHomePortalCheckbox: noop,
      tutorialTotalSteps: () => 5,
      getTutorialStepText: () => 'step',
      renderSafeSpots: () => events.push('safeSpots'),
      renderRoutes: () => events.push('routes'),
      updateOsmStatusUI: noop,
      clearTtsBuffers: () => events.push('clearTts'),
      pruneInactiveWebAudioLangs: (l) => events.push(`prune:${l}`),
      applyDisplayVisibility: noop,
      renderLevelRules: noop,
      updateSummaryBox: noop,
      refreshActiveRiddleLocale: () => events.push('refreshRiddle'),
      renderMovementCard: noop,
      playActiveMovementAudio: noop,
      renderCollection: () => events.push('renderCollection'),
      introNextActionCard: null,
      btnMovementStep: null,
      renderUI: noop,
      isBrowsingMenus: () => true
    });

    assert.throws(() => UiLanguageMod.createUiLanguageController(null), /deps object is required/);

    for (const lang of ['is', 'en', 'da']) {
      state.lang = lang;
      state.activeRiddle = { id: 'r1' };
      ctrl.applyLanguage({ langChanged: true });
      assert.equal(documentElement.lang, lang);
      assert.equal(docEl.title, `Title-${lang}`);
      assert.equal(presetOpts[0].textContent, `Klambratun-${lang}`);
      assert.equal(presetOpts[1].textContent, `Laugardalur-${lang}`);
      assert.equal(presetOpts[2].textContent, '');
      assert.equal(volSlider.getAttribute('aria-valuetext'), '75%');
      assert.equal(safeSpotRadiusSlider.getAttribute('aria-valuetext'), '2.5 m');
      assert.equal(spawnMaxInput.getAttribute('aria-valuetext'), `Exact-${lang} (12 m)`);
    }
    assert.ok(events.includes('clearTts'));
    assert.ok(events.includes('prune:da'));
    assert.ok(events.includes('safeSpots'));
    assert.ok(events.includes('routes'));
    assert.ok(events.includes('refreshRiddle'));

    // Explorer tone switches subtitle
    state.toneStyle = 'explorer';
    ctrl.applyLanguage({ langChanged: false });
    assert.equal(getEl('uiSubtitle').textContent, 'ExpSub-da');

    // reset/dispose clears cached safety html & re-writes uiSafety
    const safetyEl = getEl('uiSafety');
    safetyEl.innerHTML = 'stale';
    ctrl.applyLanguage({ langChanged: false });
    assert.equal(safetyEl.innerHTML, 'stale'); // cached
    ctrl.dispose();
    ctrl.applyLanguage({ langChanged: false });
    assert.equal(safetyEl.innerHTML, '<b>Safe-da</b>');
  });
});

// =========================================================================
// 6. game/ui-settings.js
// =========================================================================

test('ui-settings: switchTab, applyDisplayVisibility, applyAgeProfile, radar peek, and dispose', () => {
  installFakeDomGlobals(({ body }) => {
    const els = {};
    const getEl = (id) => (els[id] || (els[id] = createMockElement(id)));
    const state = CoreStateSchemaMod.createInitialGameState();
    state.strideActiveSource = 'calibrated';
    state.personalStrideM = 0.61;
    const saved = [];
    const clearedTimers = [];
    let nextTimer = 1;
    const timers = new Map();

    const tabPlay = createMockElement('tabPlay');
    const tabCollection = createMockElement('tabCollection');
    const tabSettings = createMockElement('tabSettings');
    const panelPlay = createMockElement('panelPlay');
    const panelCollection = createMockElement('panelCollection', { hidden: true });
    const panelSettings = createMockElement('panelSettings', { hidden: true });
    const radarCard = createMockElement('radarCard', { hidden: true });
    const levelHud = createMockElement('levelHud', { hidden: true });
    const statsGrid = createMockElement('statsGrid', { hidden: true });
    const creatureList = createMockElement('creatureList', { hidden: true });
    const chkCalmMode = createMockElement('chkCalmMode');
    const chkHighContrast = createMockElement('chkHighContrast', { checked: true });

    const ctrl = UiSettingsMod.createUiSettingsController({
      $: getEl,
      state,
      t: () => makeLocaleBundle(state.lang),
      HELP_CONTENT: { is: { simulation: 'sim' } },
      storage: {
        KEYS: { OSM_CACHE: 'osm_k' },
        PREFS_SCHEMA_VERSION: 2,
        savePrefsRaw: (p) => saved.push(p),
        loadUsedMovementIds: () => ({}),
        saveUsedMovementIds: noop,
        loadUsedRiddleKeys: () => ({}),
        saveUsedRiddleKeys: noop,
        loadScoreRecord: () => ({}),
        saveScoreRecord: noop
      },
      tabPlay,
      tabCollection,
      tabSettings,
      panelPlay,
      panelCollection,
      panelSettings,
      radarCard,
      levelHud,
      statsGrid,
      creatureList,
      phoneSimPad: createMockElement('phoneSimPad'),
      simControls: createMockElement('simControls'),
      soundHistory: [],
      chkCalmMode,
      chkHighContrast,
      chkFocusDuck: createMockElement('chkFocusDuck'),
      chkSrMode: createMockElement('chkSrMode'),
      chkHomeAnchor: createMockElement('chkHomeAnchor'),
      chkStepSounds: createMockElement('chkStepSounds'),
      chkShakeGreet: createMockElement('chkShakeGreet'),
      chkHeadShadow: createMockElement('chkHeadShadow'),
      chkAutoAnnounce: createMockElement('chkAutoAnnounce'),
      chkFocusSparkle: createMockElement('chkFocusSparkle'),
      chkSpeech: createMockElement('chkSpeech'),
      volSlider: createMockElement('volSlider', { value: '0.8' }),
      setTextIfChanged: noop,
      setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
      syncQuickDrawerMode: noop,
      setQuickDrawerOpen: noop,
      stopAllTargetSfxSources: noop,
      stopAllVoice: noop,
      cancelStrideCalibration: noop,
      isFocusInside: () => false,
      restorePlayFocus: noop,
      focusSafely: noop,
      flushPendingTutorialActionIfReady: noop,
      hasActiveIndoorRoom: () => false,
      updateAgeProfileSummary: noop,
      getLevelForScore: () => 2,
      isPortalDeliveryPending: () => false,
      speakSystem: noop,
      schedTimeout: (fn) => { const id = nextTimer++; timers.set(id, fn); return id; },
      clearSchedTimeout: (id) => { clearedTimers.push(id); timers.delete(id); }
    });

    assert.throws(() => UiSettingsMod.createUiSettingsController(null), /deps object is required/);

    // Invalid tab falls back to 'play'
    ctrl.switchTab('collection', false);
    assert.equal(state.activeTab, 'collection');
    assert.equal(state.collectionOpen, true);
    assert.equal(panelCollection.hidden, false);
    assert.equal(panelPlay.hidden, true);
    assert.equal(tabCollection.getAttribute('aria-selected'), 'true');
    assert.equal(tabPlay.tabIndex, -1);

    ctrl.switchTab('nonexistent', false);
    assert.equal(state.activeTab, 'play');
    assert.equal(panelPlay.hidden, false);

    // Display visibility toggles + CVI focus hides radar while running
    state.displayMode = 'visual';
    state.showRadar = true;
    state.showHud = true;
    state.showStats = true;
    state.showCreatures = true;
    state.cviFocus = true;
    state.running = true;
    ctrl.applyDisplayVisibility();
    assert.equal(radarCard.classList.contains('hidden'), true);
    assert.equal(levelHud.classList.contains('hidden'), false);
    assert.equal(statsGrid.classList.contains('hidden'), false);
    assert.equal(creatureList.classList.contains('hidden'), false);
    assert.equal(body.classList.contains('high-contrast'), true);

    // applyAgeProfile preserves explicit calibrated personal stride
    ctrl.applyAgeProfile('under6', { save: true });
    assert.equal(state.ageProfile, 'under6');
    assert.equal(state.dirStyle, 'simple');
    assert.equal(chkCalmMode.checked, true);
    assert.equal(state.strideM, 0.52); // preserved (did not overwrite with 0.38)
    assert.equal(saved.length, 1);
    assert.equal(saved[0].prefsVersion, 2);

    // Radar peek timer is cancelled cleanly on dispose()
    state.showRadar = false;
    ctrl.triggerRadarPeek();
    assert.equal(state.radarPeekActive, true);
    assert.equal(timers.size, 1);
    ctrl.dispose();
    assert.equal(state.radarPeekActive, false);
    assert.equal(clearedTimers.length, 1);
  });
});

// =========================================================================
// 7. game/ui-gameplay-bindings.js
// =========================================================================

test('ui-gameplay-bindings: bind idempotency, dispose symmetry, keyboard/nav & guards', () => {
  installFakeDomGlobals(({ docEl, winEl }) => {
    const state = CoreStateSchemaMod.createInitialGameState();
    const reg = createMockRegistry();
    const calls = [];
    const els = {};
    const getEl = (id) => (els[id] || (els[id] = createMockElement(id)));
    const tabPlay = createMockElement('tabPlay');
    const tabCollection = createMockElement('tabCollection');
    const tabSettings = createMockElement('tabSettings');
    const mainTabList = createMockElement('mainTabList');
    const walkGoalSelect = createMockElement('walkGoalSelect');
    const btnRepeatRiddle = createMockElement('btnRepeatRiddle');
    const btnMovementStep = createMockElement('btnMovementStep');
    const btnPlayAgain = createMockElement('btnPlayAgain');

    const ctrl = UiGameplayBindingsMod.createUiGameplayBindingsController({
      $: getEl,
      registry: reg,
      state,
      t: () => makeLocaleBundle('en'),
      btnCallHome: createMockElement('btnCallHome'),
      btnCalibrateHeading: createMockElement('btnCalibrateHeading'),
      btnVictoryCollection: createMockElement('btnVictoryCollection'),
      btnPlayAgain,
      btnResetScore: createMockElement('btnResetScore'),
      tabPlay,
      get_tabCollection: () => tabCollection,
      tabSettings,
      mainTabList,
      btnSaveRoute: createMockElement('btnSaveRoute'),
      walkGoalSelect,
      riddleCard: createMockElement('riddleCard'),
      chkSrMode: createMockElement('chkSrMode'),
      btnTutorial: createMockElement('btnTutorial'),
      btnSkipTutorial: createMockElement('btnSkipTutorial'),
      btnAnnounce: createMockElement('btnAnnounce'),
      btnInteract: createMockElement('btnInteract'),
      btnRepeatRiddle,
      btnMovementStep,
      volSlider: createMockElement('volSlider', { value: '0.5' }),
      volVal: createMockElement('volVal'),
      tutorialCard: createMockElement('tutorialCard'),
      chkRiddlesEnabled: createMockElement('chkRiddlesEnabled'),
      switchTab: (name) => calls.push(`tab:${name}`),
      savePrefs: () => calls.push('savePrefs'),
      playActiveRiddleAudio: () => calls.push('riddleAudio'),
      recordMovementAction: () => calls.push('moveAct'),
      dismissLevelBanner: () => calls.push('dismissBanner'),
      renderUI: () => calls.push('renderUI'),
      spawnParkTargets: () => calls.push('spawn'),
      isIndoorRoomRecording: () => false,
      get_practiceState: () => ({ open: false }),
      setQuickDrawerOpen: (o) => calls.push(`drawer:${o}`),
      handleHeadsetAction: (a) => calls.push(`headset:${a}`),
      get_masterGain: () => null,
      get_audioCtx: () => null,
      syncSliderAria: noop,
      get_indoorPdr: () => null,
      toggleCallHome: noop,
      calibrateHeadingForward: noop,
      openCollection: noop,
      saveCurrentRoute: noop,
      startTutorial: noop,
      endTutorial: noop,
      announceNearest: noop,
      interactWithNearest: noop,
      moveSim: noop,
      turnSim: noop,
      handleDeviceMotionEvent: noop
    });

    assert.throws(() => UiGameplayBindingsMod.createUiGameplayBindingsController(null), /deps object is required/);

    ctrl.bind();
    const boundCount = reg.size();
    assert.ok(boundCount > 10);
    // Idempotent second bind does not duplicate listeners
    ctrl.bind();
    assert.equal(reg.size(), boundCount);

    // Guard: repeat riddle & movement step do nothing when inactive
    btnRepeatRiddle.dispatch('click');
    btnMovementStep.dispatch('click');
    assert.deepEqual(calls, []);

    // walkGoalSelect rejects invalid value -> 0
    walkGoalSelect.value = '99';
    walkGoalSelect.dispatch('change', { target: walkGoalSelect });
    assert.equal(state.walkGoalCount, 0);
    walkGoalSelect.value = '5';
    walkGoalSelect.dispatch('change', { target: walkGoalSelect });
    assert.equal(state.walkGoalCount, 5);

    // btnPlayAgain preserves carried creatures (does not respawn)
    state.carriedCreatures = [{ id: 'cricket' }];
    btnPlayAgain.dispatch('click');
    assert.ok(calls.includes('dismissBanner'));
    assert.ok(calls.includes('renderUI'));
    assert.equal(calls.includes('spawn'), false);

    // Tab keyboard navigation
    state.activeTab = 'play';
    mainTabList.dispatch('keydown', { key: 'ArrowRight' });
    mainTabList.dispatch('keydown', { key: 'ArrowLeft' });
    mainTabList.dispatch('keydown', { key: 'End' });
    mainTabList.dispatch('keydown', { key: 'Home' });
    assert.ok(calls.includes('tab:collection'));
    assert.ok(calls.includes('tab:settings'));

    // Headset key ignored when headsetMode === 'off'
    calls.length = 0;
    state.headsetMode = 'off';
    docEl.dispatch('keydown', { key: 'MediaPlayPause' });
    assert.deepEqual(calls, []);
    state.headsetMode = 'handsfree';
    docEl.dispatch('keydown', { key: 'MediaPlayPause' });
    assert.deepEqual(calls, ['headset:single']);

    // Escape closes quickDrawer
    state.quickDrawerOpen = true;
    docEl.dispatch('keydown', { key: 'Escape' });
    assert.ok(calls.includes('drawer:false'));

    // Dispose unbinds all listeners and allows clean re-bind
    ctrl.dispose();
    assert.equal(ctrl.bound, false);
    assert.equal(reg.size(), 0);
    assert.equal(winEl.listenerCount('devicemotion'), 0);
    ctrl.bind();
    assert.equal(reg.size(), boundCount);
    ctrl.dispose();
  });
});

// =========================================================================
// 8. game/core-state-schema.js
// =========================================================================

test('core-state-schema: decomposed assertStateInvariants catches every violation class', () => {
  const valid = CoreStateSchemaMod.createInitialGameState();
  const resOk = CoreStateSchemaMod.assertStateInvariants(valid);
  assert.equal(resOk.ok, true);
  assert.equal(resOk.violations.length, 0);
  assert.equal(CoreStateSchemaMod.assertStateInvariants(null, { enabled: false }), resOk);

  // Non-object / array / null
  assert.equal(CoreStateSchemaMod.assertStateInvariants(null).ok, false);
  assert.equal(CoreStateSchemaMod.assertStateInvariants([]).ok, false);

  // Counters, level, player coords, enums, bounded arrays, om bounds, contradictions
  const bad = CoreStateSchemaMod.createInitialGameState();
  bad.score = -1;
  bad.streak = NaN;
  bad.level = 0;
  bad.player = { x: Infinity, y: NaN, heading: 'north' };
  bad.mode = 'invalid';
  bad.displayMode = '3d';
  bad.targets = 'not-an-array';
  bad.safeSpots = new Array(501);
  bad.om.efficiencies = 'bad';
  bad.om.events = new Array(10001);
  bad.activeRiddle = {};
  bad.activeMovement = {};
  bad.indoorStarting = true;
  bad.gpsStarting = true;

  const badRes = CoreStateSchemaMod.assertStateInvariants(bad);
  assert.equal(badRes.ok, false);
  assert.ok(badRes.violations.some((v) => v.includes('score')));
  assert.ok(badRes.violations.some((v) => v.includes('streak')));
  assert.ok(badRes.violations.some((v) => v.includes('level')));
  assert.ok(badRes.violations.some((v) => v.includes('player.x')));
  assert.ok(badRes.violations.some((v) => v.includes('player.y')));
  assert.ok(badRes.violations.some((v) => v.includes('player.heading')));
  assert.ok(badRes.violations.some((v) => v.includes('mode')));
  assert.ok(badRes.violations.some((v) => v.includes('displayMode')));
  assert.ok(badRes.violations.some((v) => v.includes('targets must be an array')));
  assert.ok(badRes.violations.some((v) => v.includes('safeSpots length 501')));
  assert.ok(badRes.violations.some((v) => v.includes('om.efficiencies must be an array')));
  assert.ok(badRes.violations.some((v) => v.includes('om.events length 10001')));
  assert.ok(badRes.violations.some((v) => v.includes('activeRiddle and activeMovement')));
  assert.ok(badRes.violations.some((v) => v.includes('indoorStarting and gpsStarting')));

  // throwOnError option throws Error carrying .violations
  assert.throws(
    () => CoreStateSchemaMod.assertStateInvariants(bad, { throwOnError: true }),
    (err) => err instanceof Error && Array.isArray(err.violations) && err.violations.length >= 14
  );

  // Missing player object branch
  const noPlayer = CoreStateSchemaMod.createInitialGameState();
  noPlayer.player = null;
  assert.ok(CoreStateSchemaMod.assertStateInvariants(noPlayer).violations.includes('player must be a non-null object'));

  // getSessionPhase precedence
  assert.equal(CoreStateSchemaMod.getSessionPhase(null), 'idle');
  assert.equal(CoreStateSchemaMod.getSessionPhase({ audioRecoveryOpen: true, running: true }), 'audio_recovery');
  assert.equal(CoreStateSchemaMod.getSessionPhase({ indoorTrackingConfidence: 'confirm_required', running: true }), 'position_recovery');
  assert.equal(CoreStateSchemaMod.getSessionPhase({ introAwaitingChoice: true, running: true }), 'intro_choice');
  assert.equal(CoreStateSchemaMod.getSessionPhase({ running: true }), 'running');
  assert.equal(CoreStateSchemaMod.getSessionPhase({ running: false }), 'paused');

  // resetDomain unknown throws, apply=false returns copy without mutating
  assert.throws(() => CoreStateSchemaMod.resetDomain(valid, 'noSuchDomain'), RangeError);
  valid.score = 55;
  const freshCopy = CoreStateSchemaMod.resetDomain(valid, 'gameplay', { apply: false });
  assert.equal(freshCopy.score, 0);
  assert.equal(valid.score, 55);
  CoreStateSchemaMod.resetDomain(valid, 'gameplay', { apply: true });
  assert.equal(valid.score, 0);

  // seal option
  const sealed = CoreStateSchemaMod.createInitialGameState({ seal: true });
  assert.equal(Object.isSealed(sealed), true);
});

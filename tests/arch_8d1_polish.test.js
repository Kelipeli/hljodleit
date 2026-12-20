'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const RulesMod = require('../game/rules.js');
const FlowTutorialMod = require('../game/flow-tutorial.js');
const UiA11yMod = require('../game/ui-a11y.js');
const PlayCustomZoneMod = require('../game/play-custom-zone.js');
const PlayLinearRouteMod = require('../game/play-linear-route.js');
const UiSettingsMod = require('../game/ui-settings.js');
const UiLanguageMod = require('../game/ui-language.js');
const SoundsMod = require('../game/sounds.js');

const noop = () => {};

function createMockElement(id = '', opts = {}) {
  const attrs = new Map();
  const classes = new Set(opts.hidden ? ['hidden'] : []);
  const listeners = [];
  const added = [];
  const removed = [];
  let _innerHTML = '';
  const el = {
    id,
    tagName: (opts.tagName || 'div').toUpperCase(),
    type: opts.type || '',
    textContent: '',
    value: opts.value || '',
    placeholder: '',
    checked: Boolean(opts.checked),
    disabled: Boolean(opts.disabled),
    hidden: Boolean(opts.hidden),
    tabIndex: 0,
    inert: false,
    style: {},
    className: '',
    children: [],
    options: opts.options || [],
    parentElement: null,
    parentNode: null,
    focused: false,
    get innerHTML() { return _innerHTML; },
    set innerHTML(val) {
      _innerHTML = String(val || '');
      if (_innerHTML === '') el.children = [];
    },
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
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
      const rec = { type, fn, options };
      listeners.push(rec);
      added.push(rec);
    },
    removeEventListener(type, fn, options) {
      removed.push({ type, fn, options });
      const idx = listeners.findIndex((r) => r.type === type && r.fn === fn);
      if (idx >= 0) listeners.splice(idx, 1);
    },
    dispatch(type, event = {}) {
      for (const rec of listeners.slice()) {
        if (rec.type === type) rec.fn({ target: el, ...event });
      }
    },
    appendChild(child) {
      child.parentElement = el;
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    contains(target) {
      if (target === el) return true;
      return el.children.some((c) => (typeof c.contains === 'function' ? c.contains(target) : c === target));
    },
    focus() {
      el.focused = true;
      if (global.document) global.document.activeElement = el;
    },
    _listeners: listeners,
    _added: added,
    _removed: removed
  };
  return el;
}

function withMockDocument(fn) {
  const prevDoc = global.document;
  const created = [];
  const doc = {
    documentElement: { lang: 'en' },
    title: '',
    body: createMockElement('body'),
    activeElement: null,
    createElement(tag) {
      const el = createMockElement('', { tagName: tag });
      created.push(el);
      return el;
    },
    createTextNode(text) {
      return { textContent: String(text) };
    },
    _created: created
  };
  doc.activeElement = doc.body;
  global.document = doc;
  try {
    return fn(doc);
  } finally {
    if (prevDoc === undefined) delete global.document;
    else global.document = prevDoc;
  }
}

function createFakeAudioCtx() {
  const ops = [];
  function makeParam(initial = 0) {
    return {
      value: initial,
      setValueAtTime: (v, t) => ops.push({ op: 'set', v, t }),
      linearRampToValueAtTime: (v, t) => ops.push({ op: 'lin', v, t }),
      exponentialRampToValueAtTime: (v, t) => ops.push({ op: 'exp', v, t })
    };
  }
  function makeNode(kind) {
    const node = {
      kind,
      type: '',
      buffer: null,
      frequency: makeParam(440),
      gain: makeParam(1),
      Q: makeParam(1),
      connect(dest) { ops.push({ op: 'connect', from: kind }); return dest; },
      disconnect() { ops.push({ op: 'disconnect', from: kind }); },
      start: (at) => ops.push({ op: 'start', kind, at }),
      stop: (at) => ops.push({ op: 'stop', kind, at })
    };
    return node;
  }
  return {
    currentTime: 0,
    state: 'running',
    ops,
    createGain: () => makeNode('gain'),
    createOscillator: () => makeNode('osc'),
    createBiquadFilter: () => makeNode('filter'),
    createBufferSource: () => makeNode('bufsrc'),
    createBuffer: (ch, len, sr) => ({
      numberOfChannels: ch,
      length: len,
      sampleRate: sr,
      getChannelData: () => new Float32Array(len)
    })
  };
}

// =========================================================================
// 1. rules.js — Difficulty registry, resolveRiddleDifficulty, calculateCatchScore
// =========================================================================

test('rules.js difficulty registry exports are frozen, safe, and validated', () => {
  assert.deepEqual(RulesMod.DIFFICULTY_ORDER, ['easy', 'medium', 'hard']);
  assert.equal(Object.isFrozen(RulesMod.DIFFICULTY_ORDER), true);

  const ids = RulesMod.getDifficultyIds();
  assert.deepEqual(ids, ['easy', 'medium', 'hard']);
  ids.push('extreme');
  assert.deepEqual(RulesMod.getDifficultyIds(), ['easy', 'medium', 'hard']);

  assert.equal(RulesMod.isValidDifficultyId('easy'), true);
  assert.equal(RulesMod.isValidDifficultyId('medium'), true);
  assert.equal(RulesMod.isValidDifficultyId('hard'), true);
  assert.equal(RulesMod.isValidDifficultyId('impossible'), false);
  assert.equal(RulesMod.isValidDifficultyId(null), false);
  assert.equal(RulesMod.isValidDifficultyId('__proto__'), false);
  assert.equal(RulesMod.isValidDifficultyId('toString'), false);

  const med = RulesMod.getDifficultyConfig('medium');
  assert.equal(med.id, 'medium');
  assert.equal(med.timeScale, 0.9);
  med.timeScale = 0.1;
  assert.equal(RulesMod.getDifficultyConfig('medium').timeScale, 0.9);

  assert.equal(RulesMod.getDifficultyConfig('unknown').id, 'easy');
});

test('rules.js resolveRiddleDifficulty decouples riddle tier from movement difficulty', () => {
  assert.equal(RulesMod.resolveRiddleDifficulty(null), 'easy');
  assert.equal(RulesMod.resolveRiddleDifficulty({}), 'easy');
  assert.equal(RulesMod.resolveRiddleDifficulty({ difficulty: 'medium' }), 'medium');
  assert.equal(RulesMod.resolveRiddleDifficulty({ difficulty: 'hard' }), 'hard');
  assert.equal(RulesMod.resolveRiddleDifficulty({ difficulty: 'bogus' }), 'easy');
  assert.equal(RulesMod.resolveRiddleDifficulty({ difficulty: 'easy', riddleDifficulty: 'hard' }), 'hard');
  assert.equal(RulesMod.resolveRiddleDifficulty({ difficulty: 'hard', riddleDifficulty: 'easy' }), 'easy');
  assert.equal(RulesMod.resolveRiddleDifficulty({ difficulty: 'medium', riddleDifficulty: 'invalid' }), 'medium');

  const defaultEasy = RulesMod.computeActiveLevelRules({ level: 1, difficulty: 'easy' });
  assert.equal(defaultEasy.wanderSpeed, 0);
  assert.equal(defaultEasy.riddleTier, 'easy');
  assert.equal(defaultEasy.latePolicy, 'full');

  const decoupled = RulesMod.computeActiveLevelRules({ level: 1, difficulty: 'easy', riddleDifficulty: 'hard' });
  assert.equal(decoupled.wanderSpeed, 0);
  assert.equal(decoupled.latePolicy, 'full');
  assert.equal(decoupled.maxActive, 1);
  assert.equal(decoupled.riddleTier, 'hard');

  const hardBase = RulesMod.computeActiveLevelRules({ level: 1, difficulty: 'hard' });
  assert.equal(hardBase.riddleTier, 'hard');
  assert.equal(hardBase.latePolicy, 'escape');
  assert.equal(hardBase.captureScale, 0.8);
});

test('rules.js computeActiveLevelRules applies profile fields consistently across levels and age profiles', () => {
  for (let level = 1; level <= 6; level += 1) {
    for (const ageProfile of ['under6', 'age6to12', 'adult']) {
      const easy = RulesMod.computeActiveLevelRules({ level, difficulty: 'easy', ageProfile });
      assert.equal(easy.wanderSpeed, 0);
      assert.equal(easy.latePolicy, 'full');
      assert.equal(easy.graceSec, 0);
      assert.equal(easy.maxActive, level === 1 ? 1 : 2);

      const med = RulesMod.computeActiveLevelRules({ level, difficulty: 'medium', ageProfile });
      assert.ok(med.wanderSpeed >= 0.55);
      if (ageProfile === 'adult' || ageProfile === 'under6') {
        assert.equal(med.latePolicy, 'full');
      } else {
        const expectedLate = level <= 1 ? 'full' : (level === 2 ? 'half' : (level === 3 ? 'grace_then_escape' : 'escape'));
        assert.equal(med.latePolicy, expectedLate);
      }

      const hard = RulesMod.computeActiveLevelRules({ level, difficulty: 'hard', ageProfile });
      assert.ok(hard.wanderSpeed >= 1.05);
      assert.ok(hard.captureScale <= 0.8);
      assert.equal(hard.riddleTier, 'hard');
      if (ageProfile === 'under6') {
        assert.equal(hard.latePolicy, 'full');
      } else {
        assert.equal(hard.latePolicy, 'escape');
        assert.equal(hard.graceSec, 0);
      }
    }
  }
});

test('rules.js calculateCatchScore covers under6, adult, and age6to12 policies', () => {
  const under6 = RulesMod.calculateCatchScore({
    ageProfile: 'under6',
    effRatio: 0.8,
    hintsSinceLastCatch: 0,
    target: { wrongTries: 0 }
  });
  assert.equal(under6.ageMode, 'under6');
  assert.equal(under6.total, 0);
  assert.equal(under6.starsEarned, 1);
  assert.equal(under6.calmMode, true);
  assert.equal(under6.effPct, 80);

  const l3 = RulesMod.getLevelConfig(3);
  const adultHardLate = RulesMod.calculateCatchScore({
    ageProfile: 'adult',
    difficulty: 'hard',
    rules: l3,
    target: { elapsedSec: 40, timeLimitSec: 30, wrongTries: 0 },
    effRatio: 0.9,
    hintsSinceLastCatch: 0,
    isFirstSpeciesDiscovery: true,
    streak: 3
  });
  assert.equal(adultHardLate.ageMode, 'adult');
  assert.equal(adultHardLate.onTime, false);
  assert.equal(adultHardLate.nextStreak, 0);
  assert.equal(adultHardLate.streakBonus, 0);
  assert.equal(adultHardLate.noHintBonus, 30);
  assert.equal(adultHardLate.newSpeciesBonus, 40);
  assert.equal(adultHardLate.earnedBase, Math.round(l3.basePoints * (0.6 + 0.6 * 0.9)));
  assert.equal(adultHardLate.total, adultHardLate.earnedBase + 30 + 40);

  const adultStreak = RulesMod.calculateCatchScore({
    ageProfile: 'adult',
    difficulty: 'medium',
    rules: l3,
    target: { elapsedSec: 99, timeLimitSec: 30, wrongTries: 0 },
    effRatio: 1.0,
    hintsSinceLastCatch: 1,
    streak: 2
  });
  assert.equal(adultStreak.onTime, true);
  assert.equal(adultStreak.nextStreak, 3);
  assert.equal(adultStreak.streakBonus, 30);
  assert.equal(adultStreak.noHintBonus, 0);

  const childCalm = RulesMod.calculateCatchScore({
    ageProfile: 'age6to12',
    rules: { basePoints: 100, speedBonusMax: 60, calmMode: true, riddlesActive: true, latePolicy: 'escape' },
    target: { elapsedSec: 120, timeLimitSec: 10, wrongTries: 0 },
    effRatio: 0.95,
    hintsSinceLastCatch: 0,
    isFirstSpeciesDiscovery: true,
    streak: 1
  });
  assert.equal(childCalm.onTime, true);
  assert.equal(childCalm.earnedBase, 100);
  assert.equal(childCalm.speedBonus, 60);
  assert.equal(childCalm.streakBonus, 20);
  assert.equal(childCalm.firstTryRiddleBonus, 25);
  assert.equal(childCalm.noHintBonus, 25);
  assert.equal(childCalm.newSpeciesBonus, 50);
  assert.equal(childCalm.total, 280);

  const lateBase = (latePolicy) => RulesMod.calculateCatchScore({
    ageProfile: 'age6to12',
    rules: { basePoints: 100, speedBonusMax: 50, calmMode: false, latePolicy },
    target: { elapsedSec: 50, timeLimitSec: 20, wrongTries: 1 },
    effRatio: 0.5,
    hintsSinceLastCatch: 0
  }).earnedBase;
  assert.equal(lateBase('full'), 100);
  assert.equal(lateBase('half'), 50);
  assert.equal(lateBase('grace_then_escape'), 40);
  assert.equal(lateBase('escape'), 0);
});

// =========================================================================
// 2. flow-tutorial.js — computeTutorialStepText, clip keys, endTutorial
// =========================================================================

test('flow-tutorial.js resolves step texts and clip keys across all modes', () => {
  const L = {
    tutStep1: 'S1', tutStep1Outdoor: 'S1O', tutStep1Indoor: 'S1I', tutStep1Phone: 'S1P',
    tutStep2: 'S2', tutStep2Outdoor: 'S2O',
    tutStep3: 'S3', tutStep3Outdoor: 'S3O', tutStep3Indoor: 'S3I', tutStep3Phone: 'S3P',
    tutStep4: 'S4', tutStep4Outdoor: 'S4O', tutStep4NoRiddle: 'S4N',
    tutStep5Portal: 'S5', tutStep5PortalAtHome: 'S5H',
    tutDone: 'DONE', tutDoneOutdoor: 'DONE_O', tutDoneIndoor: 'DONE_I', tutDonePhone: 'DONE_P'
  };
  const state = { mode: 'gps', indoorFallbackControls: false, carriedCreatures: [] };
  let riddlesActive = true;
  const ctrl = FlowTutorialMod.createFlowTutorialController({
    state,
    t: () => L,
    isRiddlesActive: () => riddlesActive,
    isHomePortalActive: () => true,
    portalRadiusM: () => 2.0
  });

  assert.equal(ctrl.tutorialTotalSteps(), 5);
  assert.equal(ctrl.getTutorialStepText(1), 'S1O');
  assert.equal(ctrl.getTutorialStepText(2), 'S2O');
  assert.equal(ctrl.getTutorialStepText(3), 'S3O');
  assert.equal(ctrl.getTutorialStepText(4), 'S4');
  assert.equal(ctrl.getTutorialStepClipKey(4), 'tut_s4_outdoor');
  assert.equal(ctrl.getTutorialStepText(99), '');
  assert.equal(ctrl.getTutorialStepClipKey(99), null);
  assert.equal(ctrl.getTutorialDoneText(), 'DONE_O');

  riddlesActive = false;
  assert.equal(ctrl.getTutorialStepText(4), 'S4N');
  assert.equal(ctrl.getTutorialStepClipKey(4), 'tut_s4_noriddle');

  state.mode = 'indoor';
  state.indoorFallbackControls = false;
  state.carriedCreatures = [{ caughtDistFromHome: 1.0 }];
  assert.equal(ctrl.getTutorialStepText(1), 'S1I');
  assert.equal(ctrl.getTutorialStepText(3), 'S3I');
  assert.equal(ctrl.getTutorialStepText(5), 'S5H');
  assert.equal(ctrl.getTutorialStepClipKey(5), 'tut_s5_portal_athome');

  state.indoorFallbackControls = true;
  state.carriedCreatures = [{ caughtDistFromHome: 4.0 }];
  assert.equal(ctrl.getTutorialStepText(1), 'S1P');
  assert.equal(ctrl.getTutorialStepText(3), 'S3P');
  assert.equal(ctrl.getTutorialStepText(5), 'S5');
  assert.equal(ctrl.getTutorialStepClipKey(5), 'tut_s5_portal');
});

test('flow-tutorial.js endTutorial resets invalid indoor pose and gps state cleanly', () => {
  const calls = [];
  const state = {
    mode: 'indoor',
    tutorialStep: 2,
    tutorialTimerId: null,
    tutorialPendingAction: null,
    carriedCreatures: [{ id: 'c1' }],
    om: { walkedSinceCatch: 5 },
    player: { x: NaN, y: 0, heading: 0 },
    running: true,
    hasStartedOnce: false,
    sessionConfigured: false,
    gpsOrigin: { lat: 64.1, lon: -21.9 },
    gpsOriginAccuracy: 5,
    gpsFilterState: {}
  };
  const ctrl = FlowTutorialMod.createFlowTutorialController({
    state,
    tutorialCard: createMockElement('tutorialCard'),
    portalBanner: createMockElement('portalBanner'),
    t: () => ({ tutDoneIndoor: 'Indoor done', tutDoneOutdoor: 'Outdoor done' }),
    isFocusInside: () => false,
    isHomePortalActive: () => false,
    clearSchedTimeout: noop,
    getIndoorTracker: () => ({ invalidateReference: (r) => calls.push(['inv', r]) }),
    getIndoorPdr: () => ({ clearPendingMotion: noop, reset: () => calls.push(['pdrReset']), headingDeg: 0 }),
    presentPositionConfirmationUI: (r) => calls.push(['confirm', r]),
    rearmIndoorSensorWatchdog: () => calls.push(['watchdog']),
    nowPerf: () => 100,
    GpsNav: { resetGpsFilterState: () => calls.push(['gpsReset']) },
    speakSystem: (txt) => calls.push(['speak', txt]),
    spawnParkTargets: (isSkip, opts) => calls.push(['spawn', isSkip, opts.keepParkCenter]),
    getTutorialStartedFromPausedSession: () => false,
    setTutorialStartedFromPausedSession: noop,
    setGameRunning: noop,
    syncSessionControlRow: () => calls.push(['syncRow']),
    syncModalIsolation: () => calls.push(['syncIso']),
    restorePlayFocus: noop
  });

  ctrl.endTutorial(true);
  assert.equal(state.player.x, 0);
  assert.deepEqual(calls.find((c) => c[0] === 'inv'), ['inv', 'invalid_pose']);
  assert.deepEqual(calls.find((c) => c[0] === 'confirm'), ['confirm', 'invalid_pose']);
  assert.deepEqual(calls.find((c) => c[0] === 'spawn'), ['spawn', false, true]);

  calls.length = 0;
  state.mode = 'gps';
  ctrl.endTutorial(false, { skipSpawn: true });
  assert.equal(state.gpsOrigin, null);
  assert.equal(state.gpsOriginAccuracy, Infinity);
  assert.ok(calls.some((c) => c[0] === 'gpsReset'));
  assert.ok(calls.some((c) => c[0] === 'pdrReset'));
  assert.ok(!calls.some((c) => c[0] === 'spawn'));
});

// =========================================================================
// 3. ui-a11y.js — listener registry, modal isolation, quick drawer, SR routing
// =========================================================================

test('ui-a11y.js createListenerRegistry detaches symmetrically and idempotently', () => {
  const reg = UiA11yMod.createListenerRegistry();
  const btn = createMockElement('btn');
  let hits = 0;
  const off1 = reg.on(btn, 'click', () => { hits += 1; });
  reg.on(btn, 'keydown', () => { hits += 10; });
  const noopOff = reg.on(null, 'click', noop);
  assert.equal(reg.size(), 2);
  btn.dispatch('click');
  assert.equal(hits, 1);
  off1();
  off1();
  assert.equal(reg.size(), 1);
  btn.dispatch('click');
  assert.equal(hits, 1);
  reg.dispose();
  reg.dispose();
  assert.equal(reg.size(), 0);
  assert.equal(btn._removed.length, 2);
  noopOff();
});

test('ui-a11y.js syncModalIsolation, setQuickDrawerOpen, and announceSR preserve a11y contracts', () => {
  withMockDocument((doc) => {
    const els = {};
    const ids = [
      'appHeader', 'modeSwitchBar', 'shareImportBanner', 'mainNav', 'mainContent',
      'panelPlay', 'panelCollection', 'panelSettings', 'storyPlayerCard', 'learningHubCard',
      'tutorialCard', 'victoryCard', 'riddleCard', 'movementCard', 'simControls',
      'quickDrawerTitle', 'quickDrawerSrLive', 'storySrLive', 'learningSrLive',
      'startPromptSrLive', 'indoorRoomSrLive'
    ];
    ids.forEach((id) => {
      els[id] = createMockElement(id, { hidden: ['storyPlayerCard', 'learningHubCard', 'tutorialCard', 'victoryCard', 'riddleCard', 'movementCard'].includes(id) });
    });
    const srLive = createMockElement('srLive');
    const quickDrawer = createMockElement('quickSettingsDrawer', { hidden: true });
    quickDrawer.appendChild(els.quickDrawerTitle);
    const btnQuick = createMockElement('btnQuickSettings');
    const btnAnnounce = createMockElement('btnAnnounce');
    const btnStart = createMockElement('btnStart');
    const mainPlayCard = createMockElement('mainPlayCard');
    const cviFocusCard = createMockElement('cviFocusCard');
    const startPromptCard = createMockElement('startPromptCard', { hidden: true });
    const indoorRoomCard = createMockElement('indoorRoomCard', { hidden: true });
    let storyPaused = false;
    let tutorialFlushed = false;
    const practiceState = { open: false };
    const storyState = { open: false, playing: false };
    const state = {
      activeTab: 'play',
      mode: 'indoor',
      running: true,
      quickDrawerOpen: false,
      quickDrawerPane: null,
      levelBannerOpen: false
    };

    const ctrl = UiA11yMod.createUiA11yController({
      $: (id) => els[id] || null,
      state,
      t: () => ({
        quickDrawerTitleIndoor: 'Indoor', quickDrawerTitleOutdoor: 'Outdoor',
        quickSettingsAriaIndoor: 'QS In', quickSettingsAriaOutdoor: 'QS Out',
        tutorialBtnIndoor: 'Tut In', tutorialBtnOutdoor: 'Tut Out', tutorialBtnPhone: 'Tut Phone',
        restartGps: 'Restart', switchToGps: 'GPS'
      }),
      btnAnnounce, btnQuickSettings: btnQuick, btnStart,
      chkSrMode: { checked: true },
      cviFocusCard, indoorRoomCard, mainPlayCard,
      quickSettingsDrawer: quickDrawer, srLive, startPromptCard,
      victoryCard: els.victoryCard, riddleCard: els.riddleCard,
      movementCard: els.movementCard, tutorialCard: els.tutorialCard,
      flushPendingTutorialActionIfReady: () => { tutorialFlushed = true; },
      isPortalDeliveryPending: () => false,
      pauseStoryPlayer: () => { storyPaused = true; },
      renderUI: noop,
      getPracticeState: () => practiceState,
      getStoryState: () => storyState
    });

    storyState.open = true;
    storyState.playing = true;
    btnAnnounce.focus();
    ctrl.setQuickDrawerOpen(true);
    assert.equal(storyPaused, true);
    assert.equal(els.appHeader.getAttribute('aria-hidden'), 'true');
    assert.equal(srLive.getAttribute('aria-hidden'), 'true');
    assert.equal(cviFocusCard.classList.contains('hidden'), true);
    assert.equal(doc.activeElement, els.quickDrawerTitle);

    ctrl.announceSR('Drawer hint');
    assert.equal(els.quickDrawerSrLive.textContent.trim(), 'Drawer hint');

    ctrl.setQuickDrawerOpen(false);
    assert.equal(tutorialFlushed, true);
    assert.equal(els.appHeader.hasAttribute('aria-hidden'), false);
    assert.equal(doc.activeElement, btnAnnounce);

    storyState.open = false;
    practiceState.open = true;
    ctrl.announceSR('Practice msg');
    assert.equal(els.learningSrLive.textContent.trim(), 'Practice msg');
    assert.equal(srLive.textContent.trim(), 'Practice msg');

    state.levelBannerOpen = true;
    els.victoryCard.classList.remove('hidden');
    ctrl.syncModalIsolation();
    assert.equal(els.victoryCard.getAttribute('role'), 'region');
    assert.equal(els.victoryCard.getAttribute('aria-modal'), 'false');

    ctrl.dispose();
  });
});

// =========================================================================
// 4. play-custom-zone.js & play-linear-route.js — listener detach on dispose
// =========================================================================

test('play-custom-zone.js tracks row listeners and detaches idempotently on dispose/reset', () => {
  withMockDocument((doc) => {
    const listEl = createMockElement('customZoneList');
    const calls = [];
    let zones = [{ id: 'z1', name: 'Yard', corners: [{}, {}, {}], widthM: 10, heightM: 12, areaM2: 120, homeMode: 'center' }];
    const state = {
      lang: 'en',
      mode: 'sim',
      customZone: { phase: 'idle', draftCorners: [], activeZoneId: null, activeZone: null, localPoly: [], metrics: null }
    };
    const ctrl = PlayCustomZoneMod.createCustomZoneController({
      state,
      t: () => ({
        btnZoneStart: 'Start', importItemBtn: 'Import', btnZoneMarkCorner: 'Mark',
        btnZoneUndoCorner: 'Undo', btnZoneFinishCorners: 'Finish', btnZoneCancelRecord: 'Cancel',
        btnZoneMoveHome: 'Move', customZoneNamePlaceholder: 'Name', customZoneNameAria: 'Name',
        btnZoneHomeHere: 'Here', btnZoneHomeCenter: 'Center', customZoneEmpty: 'Empty',
        loadRouteBtn: 'Load', shareItemBtn: 'Share', deleteRouteBtn: 'Delete',
        customZoneDefaultName: (n) => `Zone ${n}`, msgZoneDeleted: 'Deleted', msgZoneLoaded: () => 'Loaded'
      }),
      storage: {
        loadSavedCustomZones: () => zones,
        saveCustomZoneRecord: () => true,
        deleteCustomZoneRecord: (id) => { calls.push(['del', id]); }
      },
      getCustomZoneIdleRow: () => null,
      getCustomZoneNameRow: () => null,
      getCustomZoneRecordRow: () => null,
      getCustomZoneMoveHomeWrap: () => null,
      getBtnZoneStart: () => null,
      getBtnZoneImportToggle: () => null,
      getBtnZoneMarkCorner: () => null,
      getBtnZoneUndoCorner: () => null,
      getBtnZoneFinishCorners: () => null,
      getBtnZoneCancelRecord: () => null,
      getBtnZoneCancelHome: () => null,
      getBtnZoneMoveHome: () => null,
      getCustomZoneHomeStep: () => null,
      getCustomZoneHomePrompt: () => null,
      getCustomZoneNameInput: () => null,
      getBtnZoneHomeHere: () => null,
      getBtnZoneHomeCenter: () => null,
      getCustomZoneStatus: () => null,
      getCustomZoneList: () => listEl,
      setTextIfChanged: noop,
      setLabelWithIcon: noop,
      setAttrIfChanged: noop,
      shareCustomZoneById: (id) => calls.push(['share', id]),
      isFocusInside: () => false,
      savePrefs: noop,
      updateGpsStatusUI: noop,
      renderUI: noop,
      speakSystem: noop
    });

    ctrl.renderCustomZoneUI();
    const buttons = doc._created.filter((el) => el.tagName === 'BUTTON');
    assert.equal(buttons.length, 3);
    assert.equal(buttons.reduce((s, b) => s + b._listeners.length, 0), 3);

    buttons[1].dispatch('click');
    assert.deepEqual(calls, [['share', 'z1']]);

    // Trigger re-render with updated list: prior listeners must be detached before binding new ones
    zones = [{ id: 'z2', name: 'Park', corners: [{}, {}, {}], widthM: 20, heightM: 25, areaM2: 500, homeMode: 'here' }];
    ctrl.renderCustomZoneUI();
    assert.equal(buttons.reduce((s, b) => s + b._listeners.length, 0), 0);

    const buttons2 = doc._created.filter((el) => el.tagName === 'BUTTON').slice(3);
    assert.equal(buttons2.reduce((s, b) => s + b._listeners.length, 0), 3);

    ctrl.dispose();
    ctrl.dispose();
    assert.equal(buttons2.reduce((s, b) => s + b._listeners.length, 0), 0);
    assert.equal(buttons2.reduce((s, b) => s + b._removed.length, 0), 3);
  });
});

test('play-linear-route.js tracks row listeners and detaches idempotently on dispose/reset', () => {
  withMockDocument((doc) => {
    const listEl = createMockElement('linearRouteList');
    const calls = [];
    const routes = [{ id: 'r1', name: 'Trail', points: [{}, {}], lengthM: 80, turnAngleDeg: 25 }];
    const state = {
      lang: 'en',
      mode: 'sim',
      linearRoute: { recording: false, draftPoints: [], turnAngleDeg: 25, activeRouteId: null, activeRoute: null, localLine: [] }
    };
    const ctrl = PlayLinearRouteMod.createLinearRouteController({
      state,
      t: () => ({
        btnLinearStart: 'Start', btnLinearUseOsm: 'OSM', importItemBtn: 'Import',
        btnLinearMarkPt: 'Mark', btnLinearUndoPt: 'Undo', btnLinearFinish: 'Finish',
        btnLinearCancel: 'Cancel', linearRouteNamePlaceholder: 'Name', linearRouteNameAria: 'Name',
        linearRouteEmpty: 'Empty', loadRouteBtn: 'Load', shareItemBtn: 'Share', deleteRouteBtn: 'Delete',
        linearRouteDefaultName: (n) => `Route ${n}`
      }),
      storage: {
        loadSavedLinearRoutes: () => routes,
        saveLinearRouteRecord: () => true,
        deleteLinearRouteRecord: (id) => { calls.push(['del', id]); }
      },
      getLinearTurnAngleSelect: () => null,
      getLinearRouteIdleRow: () => null,
      getLinearClearActiveWrap: () => null,
      getLinearRouteNameRow: () => null,
      getLinearRouteRecordRow: () => null,
      getBtnLinearStart: () => null,
      getBtnLinearUseOsm: () => null,
      getBtnLinearImportToggle: () => null,
      getBtnLinearMarkPt: () => null,
      getBtnLinearUndoPt: () => null,
      getBtnLinearFinish: () => null,
      getBtnLinearCancel: () => null,
      getLinearRouteNameInput: () => null,
      getLinearRouteStatus: () => null,
      getLinearRouteList: () => listEl,
      setValIfChanged: noop,
      setTextIfChanged: noop,
      setLabelWithIcon: noop,
      setAttrIfChanged: noop,
      shareLinearRouteById: (id) => calls.push(['share', id])
    });

    ctrl.renderLinearRouteUI();
    const buttons = doc._created.filter((el) => el.tagName === 'BUTTON');
    assert.equal(buttons.length, 3);
    assert.equal(buttons.reduce((s, b) => s + b._listeners.length, 0), 3);

    buttons[1].dispatch('click');
    assert.deepEqual(calls, [['share', 'r1']]);

    ctrl.reset();
    ctrl.dispose();
    assert.equal(buttons.reduce((s, b) => s + b._listeners.length, 0), 0);
    assert.equal(buttons.reduce((s, b) => s + b._removed.length, 0), 3);
  });
});

// =========================================================================
// 5. ui-settings.js — applyDisplayVisibility & switchTab
// =========================================================================

test('ui-settings.js applyDisplayVisibility and switchTab update panels and teardown state', () => {
  const wraps = {
    btnRadarPeekWrap: createMockElement('btnRadarPeekWrap'),
    btnHomeCheckInPlayWrap: createMockElement('btnHomeCheckInPlayWrap'),
    btnCallHomeWrap: createMockElement('btnCallHomeWrap'),
    btnWhatDidIHearWrap: createMockElement('btnWhatDidIHearWrap'),
    btnBeckonWrap: createMockElement('btnBeckonWrap'),
    simulationModeNotice: createMockElement('simulationModeNotice')
  };
  const tabPlay = createMockElement('tabPlay');
  const tabCollection = createMockElement('tabCollection');
  const tabSettings = createMockElement('tabSettings');
  const panelPlay = createMockElement('panelPlay');
  const panelCollection = createMockElement('panelCollection', { hidden: true });
  const panelSettings = createMockElement('panelSettings', { hidden: true });
  const radarCard = createMockElement('radarCard');
  const phoneSimPad = createMockElement('phoneSimPad');
  const simControls = createMockElement('simControls');
  const visualSubTogglesWrap = createMockElement('visualSubTogglesWrap');
  const calls = [];
  const state = {
    lang: 'en',
    mode: 'indoor',
    indoorFallbackControls: true,
    showComputerControls: false,
    cviFocus: true,
    running: true,
    hasStartedOnce: true,
    displayMode: 'simple',
    showRadar: true,
    showHud: true,
    showStats: false,
    showCreatures: true,
    radarPeekActive: false,
    activeTab: 'play',
    quickDrawerOpen: true,
    collectionPreviewTimerId: 42,
    collectionPreviewPlaying: true
  };
  const ctrl = UiSettingsMod.createUiSettingsController({
    $: (id) => wraps[id] || null,
    state,
    storage: { KEYS: { OSM_CACHE: 'k' }, PREFS_SCHEMA_VERSION: 1 },
    HELP_CONTENT: { en: { simulation: 'Sim notice' } },
    soundHistory: [],
    radarCard, phoneSimPad, simControls, visualSubTogglesWrap,
    tabPlay, tabCollection, tabSettings, panelPlay, panelCollection, panelSettings,
    setTextIfChanged: noop,
    setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
    syncQuickDrawerMode: noop,
    setQuickDrawerOpen: () => calls.push('closeDrawer'),
    stopAllTargetSfxSources: () => calls.push('stopSfx'),
    stopAllVoice: () => calls.push('stopVoice'),
    cancelStrideCalibration: () => calls.push('cancelStride'),
    clearSchedTimeout: (id) => calls.push(['clearT', id]),
    stopFairytaleChorus: () => calls.push('stopChorus'),
    isFocusInside: () => false,
    flushPendingLogs: () => calls.push('logs'),
    updateSummaryBox: () => calls.push('summary'),
    renderCollection: () => calls.push('renderCol'),
    flushPendingTutorialActionIfReady: () => calls.push('flushTut'),
    renderUI: () => calls.push('renderUI'),
    restorePlayFocus: () => calls.push('restoreFocus')
  });

  ctrl.applyDisplayVisibility();
  assert.equal(radarCard.classList.contains('hidden'), true);
  assert.equal(simControls.classList.contains('hidden'), false);
  assert.equal(phoneSimPad.classList.contains('hidden'), true);
  assert.equal(visualSubTogglesWrap.classList.contains('hidden'), true);

  ctrl.switchTab('settings', false);
  assert.equal(state.activeTab, 'settings');
  assert.equal(panelSettings.hidden, false);
  assert.equal(panelPlay.hidden, true);
  assert.equal(tabSettings.getAttribute('aria-selected'), 'true');
  assert.equal(tabPlay.tabIndex, -1);
  assert.ok(calls.includes('closeDrawer'));
  assert.ok(calls.includes('stopSfx'));
  assert.ok(calls.includes('stopChorus'));
  assert.ok(calls.includes('logs'));
  assert.ok(calls.some((c) => Array.isArray(c) && c[0] === 'clearT' && c[1] === 42));

  ctrl.switchTab('invalid_tab', false);
  assert.equal(state.activeTab, 'play');
  assert.ok(calls.includes('flushTut'));
});

// =========================================================================
// 6. ui-language.js — decomposed helpers & OSM preset map
// =========================================================================

test('ui-language.js applyLanguage updates controls, OSM presets, and slider aria text', () => {
  withMockDocument(() => {
    const els = {};
    const optKlam = createMockElement('optKlam', { value: 'klambratun' });
    const optTjorn = createMockElement('optTjorn', { value: 'tjornin' });
    const osmPresetSelect = createMockElement('osmPresetSelect', { options: [optKlam, optTjorn] });
    const uiSafety = createMockElement('uiSafety');
    const btnStart = createMockElement('btnStart');
    const btnCallHome = createMockElement('btnCallHome');
    const volSlider = createMockElement('volSlider', { value: '0.75' });
    const victoryTitle = createMockElement('victoryTitle');
    const victoryRule = createMockElement('victoryRule');
    const btnPlayAgain = createMockElement('btnPlayAgain');
    let safeSpotsRendered = 0;
    const state = {
      lang: 'en',
      toneStyle: 'explorer',
      mode: 'sim',
      running: false,
      hasStartedOnce: true,
      sessionConfigured: true,
      targets: [{ found: false }],
      carriedCreatures: [],
      pendingRespawns: [],
      deferredPortalRespawn: null,
      tutorialStep: 0,
      activeTab: 'play',
      level: 2,
      levelBannerOpen: true,
      strideM: 0.65,
      indoorRadiusM: 3.0,
      indoorCatchRadiusM: 1.0,
      jumpLureM: 2.0,
      playRadiusM: 30,
      outdoorSpawnMinM: 15,
      outdoorSpawnMaxM: 30
    };
    const L = {
      title: 'T', subtitle: 'Sub', explorerSubtitle: 'Exp',
      tabPlay: 'Play', tabCollection: 'Col', tabSettings: 'Set',
      safety: '<b>Safe</b>', start: 'Start', resume: 'Resume', pause: 'Pause',
      explorerStartBtn: 'Go', presetKlambratun: 'Klambratún Park', presetTjornin: 'Tjörnin Pond',
      levelNames: ['One', 'Two'], levelUpTitle: (l, n) => `L${l} ${n}`,
      levelRuleSummary: () => 'Rule2', continueLevelBtn: (l) => `Cont ${l}`,
      victoryTitle: 'Win', playAgainBtn: 'Again', viewCollectionBtn: 'View',
      tutStepBadge: () => '1/4', tutorialTitle: 'Tut', skipTutorial: 'Skip',
      countFixed: (n) => String(n)
    };
    const ctrl = UiLanguageMod.createUiLanguageController({
      $: (id) => (id === 'uiSafety' ? uiSafety : (els[id] || null)),
      state,
      HELP_CONTENT: { en: { title: 'Help', faq: [] } },
      t: () => L,
      setTextIfChanged: (el, v) => { el.textContent = String(v); },
      setLabelWithIcon: (el, v) => { el.textContent = String(v); },
      setAttrIfChanged: (el, k, v) => el.setAttribute(k, v),
      setValIfChanged: (el, v) => { el.value = String(v); },
      stripTrailingIcon: (v) => String(v),
      formatLureDist: (m) => `${m} m`,
      getActiveLevelRules: () => ({}),
      btnStart, btnMode: createMockElement('btnMode'), btnResetScore: createMockElement('btnResetScore'),
      btnSaveRoute: createMockElement('btnSaveRoute'), btnSkipTutorial: createMockElement('btnSkip'),
      tutorialTitle: createMockElement('tutTitle'), tutorialStepBadge: createMockElement('tutBadge'),
      btnCalibrateHeading: createMockElement('btnCal'), btnCopyOm: createMockElement('btnCopyOm'),
      btnExportOm: createMockElement('btnExpOm'), btnCallHome, btnRespawn: createMockElement('btnResp'),
      btnDropHere: createMockElement('btnDrop'), btnAnnounce: createMockElement('btnAnn'),
      btnRepeatRiddle: createMockElement('btnRepR'), btnPlayAgain, victoryTitle, victoryRule,
      btnVictoryCollection: createMockElement('btnVC'), btnCloseQuickSettings: createMockElement('btnCloseQ'),
      chkSrMode: { checked: false }, osmPresetSelect, volSlider,
      clearTtsBuffers: noop, pruneInactiveWebAudioLangs: noop,
      syncWelcomeCard: noop, syncModalIsolation: noop, updateAgeProfileSummary: noop,
      syncQuickDrawerMode: noop, updateIndoorSensorStatus: noop, syncOutdoorModeUI: noop,
      getPosRecoveryDesc: () => 'desc',
      tutorialTotalSteps: () => 4,
      renderCustomZoneUI: noop, renderLinearRouteUI: noop, syncHomePortalCheckbox: noop,
      renderSafeSpots: () => { safeSpotsRendered += 1; }, renderRoutes: noop,
      updateOsmStatusUI: noop, applyDisplayVisibility: noop, renderLevelRules: noop,
      updateSummaryBox: noop, renderCollection: noop, renderUI: noop, isBrowsingMenus: () => true
    });

    ctrl.applyLanguage({ langChanged: true });
    assert.equal(btnStart.textContent, 'Resume');
    assert.equal(optKlam.textContent, 'Klambratún Park');
    assert.equal(optTjorn.textContent, 'Tjörnin Pond');
    assert.equal(uiSafety.innerHTML, '<b>Safe</b>');
    assert.equal(victoryTitle.textContent, 'L2 Two');
    assert.equal(btnPlayAgain.textContent, 'Cont 2');
    assert.equal(volSlider.getAttribute('aria-valuetext'), '75%');
    assert.equal(safeSpotsRendered, 1);

    ctrl.dispose();
  });
});

// =========================================================================
// 7. sounds.js — playStorySfx refactored tale_* and legacy dispatch
// =========================================================================

test('sounds.js playStorySfx handles tale_* and legacy cues via lookup tables', () => {
  const ctx = createFakeAudioCtx();
  const sfxBus = ctx.createGain();
  const pack = SoundsMod.createSoundPack({
    getCtx: () => ctx,
    getSfxBus: () => sfxBus,
    getVoiceBus: () => sfxBus
  });

  const taleCues = ['tale_drop', 'tale_rush', 'tale_brook_duet', 'tale_opening_brook', 'tale_opening_night', 'tale_opening_bridge', 'tale_chorus', 'tale_home'];
  for (const cue of taleCues) {
    const dur = pack.playStorySfx(cue);
    assert.equal(typeof dur, 'number');
    assert.ok(dur > 300, `${cue} should return positive duration`);
  }
  assert.equal(pack.playStorySfx('tale_does_not_exist'), 350);

  assert.equal(pack.playStorySfx('knock_motif'), 850);
  assert.equal(pack.playStorySfx('knock_motif_quiet'), 850);
  assert.equal(pack.playStorySfx('knock_fancy'), 950);
  assert.equal(pack.playStorySfx('portal_melody'), 1050);
  assert.equal(pack.playStorySfx('orchestra_tune'), 1350);
  assert.equal(pack.playStorySfx('magical_sneeze'), 800);
  assert.equal(pack.playStorySfx('wind_gust'), 1100);
  assert.equal(pack.playStorySfx('door_creak'), 700);
  assert.equal(pack.playStorySfx('kettle_whistle'), 750);
  assert.equal(pack.playStorySfx('keyhole_pop'), 350);
  assert.equal(pack.playStorySfx('portal_sniff'), 450);
  assert.equal(pack.playStorySfx('brook_offkey'), 1150);
  assert.equal(pack.playStorySfx('story_ending_theme'), 1200);
  assert.equal(pack.playStorySfx('unknown_legacy'), 350);
  assert.equal(pack.playStorySfx('__proto__'), 350);
  assert.ok(ctx.ops.length > 50);

  const silentPack = SoundsMod.createSoundPack({ getCtx: () => null });
  assert.equal(silentPack.playStorySfx('tale_chorus'), 450);
});

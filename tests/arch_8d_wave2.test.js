'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const UiA11yMod = require('../game/ui-a11y.js');
const UiSettingsMod = require('../game/ui-settings.js');
const UiHudMod = require('../game/ui-hud.js');
const UiLanguageMod = require('../game/ui-language.js');

const noop = () => {};

function makeEl(id = '', opts = {}) {
  const attrs = new Map();
  const classes = new Set(opts.hidden ? ['hidden'] : []);
  const listeners = new Map();
  return {
    id,
    textContent: '',
    innerHTML: '',
    value: '',
    disabled: false,
    hidden: !!opts.hidden,
    tabIndex: 0,
    style: {},
    children: [],
    className: '',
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
    addEventListener: (k, fn) => listeners.set(k, fn),
    appendChild(child) { this.children.push(child); },
    focus() { this.focused = true; },
    contains(other) { return other === this || this.children.includes(other); }
  };
}

test('Wave 2 modules fail fast when deps object is missing', () => {
  assert.throws(() => UiA11yMod.createUiA11yController(), /deps object is required/);
  assert.throws(() => UiSettingsMod.createUiSettingsController(), /deps object is required/);
  assert.throws(() => UiHudMod.createUiHudController(), /deps object is required/);
  assert.throws(() => UiLanguageMod.createUiLanguageController(), /deps object is required/);
});

test('ui-a11y static helpers strip icons safely and announceSR routes across all 6 live regions', () => {
  assert.equal(UiA11yMod.stripTrailingIcon('Start hunt ▶'), 'Start hunt');
  assert.equal(UiA11yMod.stripTrailingIcon('Plain text'), 'Plain text');

  const el = makeEl('lbl');
  assert.equal(UiA11yMod.setTextIfChanged(el, 'Hello'), true);
  assert.equal(UiA11yMod.setTextIfChanged(el, 'Hello'), false);
  assert.equal(UiA11yMod.setAttrIfChanged(el, 'aria-live', 'polite'), true);
  assert.equal(UiA11yMod.setAttrIfChanged(el, 'aria-live', 'polite'), false);

  const els = {
    srLive: makeEl('srLive'),
    quickDrawerSrLive: makeEl('quickDrawerSrLive'),
    storySrLive: makeEl('storySrLive'),
    learningSrLive: makeEl('learningSrLive'),
    startPromptSrLive: makeEl('startPromptSrLive'),
    indoorRoomSrLive: makeEl('indoorRoomSrLive'),
    quickSettingsDrawer: makeEl('quickSettingsDrawer', { hidden: true }),
    startPromptCard: makeEl('startPromptCard', { hidden: true }),
    indoorRoomCard: makeEl('indoorRoomCard', { hidden: true }),
    chkSrMode: { checked: true }
  };
  const state = { quickDrawerOpen: false, running: false, activeTab: 'play' };
  const practiceState = { open: false };
  const storyState = { open: false };
  const ctrl = UiA11yMod.createUiA11yController({
    $: (id) => els[id] || null,
    state,
    t: () => ({}),
    srLive: els.srLive,
    quickSettingsDrawer: els.quickSettingsDrawer,
    startPromptCard: els.startPromptCard,
    indoorRoomCard: els.indoorRoomCard,
    chkSrMode: els.chkSrMode,
    getDevSim: () => ({ lastSpokenText: '' }),
    getPracticeState: () => practiceState,
    getStoryState: () => storyState,
    flushPendingTutorialActionIfReady: noop,
    isPortalDeliveryPending: () => false,
    pauseStoryPlayer: noop,
    renderUI: noop,
    updateGpsStatusUI: noop,
    updateIndoorSensorStatus: noop
  });

  // Default fallback -> #srLive
  ctrl.announceSR('Fallback');
  assert.ok(els.srLive.textContent.startsWith('Fallback'));

  // Quick drawer priority -> #quickDrawerSrLive only
  state.quickDrawerOpen = true;
  els.quickSettingsDrawer.classList.remove('hidden');
  ctrl.announceSR('Quick');
  assert.ok(els.quickDrawerSrLive.textContent.startsWith('Quick'));
  state.quickDrawerOpen = false;
  els.quickSettingsDrawer.classList.add('hidden');

  // Story priority -> #storySrLive only
  storyState.open = true;
  ctrl.announceSR('Story');
  assert.ok(els.storySrLive.textContent.startsWith('Story'));
  storyState.open = false;

  // Learning priority -> #learningSrLive (plus intentional #srLive mirror)
  practiceState.open = true;
  ctrl.announceSR('Learn');
  assert.ok(els.learningSrLive.textContent.startsWith('Learn'));
  assert.ok(els.srLive.textContent.startsWith('Learn'));
  practiceState.open = false;

  // Start prompt priority
  els.startPromptCard.classList.remove('hidden');
  ctrl.announceSR('StartPrompt');
  assert.ok(els.startPromptSrLive.textContent.startsWith('StartPrompt'));
  els.startPromptCard.classList.add('hidden');

  // Indoor room priority
  els.indoorRoomCard.classList.remove('hidden');
  ctrl.announceSR('IndoorRoom');
  assert.ok(els.indoorRoomSrLive.textContent.startsWith('IndoorRoom'));

  ctrl.reset();
  ctrl.dispose();
});

test('ui-settings applies age profile defaults while preserving active personal stride', () => {
  const state = {
    ageProfile: 'adult',
    strideProfile: 'custom',
    strideM: 0.50,
    personalStrideM: 0.50,
    strideActiveSource: 'calibrated',
    score: 0,
    starTokens: 0,
    targets: [],
    pendingRespawns: [],
    tutorialStep: 0
  };
  let savedPrefs = null;
  const ctrl = UiSettingsMod.createUiSettingsController({
    $: () => null,
    state,
    storage: {
      KEYS: { OSM_CACHE: 'osm_k' },
      PREFS_SCHEMA_VERSION: 3,
      savePrefsRaw: (p) => { savedPrefs = p; }
    },
    t: () => ({}),
    HELP_CONTENT: { en: { simulation: '' } },
    chkCalmMode: { checked: false },
    chkRiddlesEnabled: { checked: false },
    chkFocusDuck: { checked: false },
    chkHighContrast: { checked: false },
    chkSrMode: { checked: false },
    chkHomeAnchor: { checked: false },
    chkStepSounds: { checked: false },
    chkShakeGreet: { checked: false },
    chkHeadShadow: { checked: false },
    chkAutoAnnounce: { checked: false },
    chkFocusSparkle: { checked: false },
    chkSpeech: { checked: false },
    volSlider: { value: '0.8' },
    soundHistory: [],
    getLevelForScore: () => 1,
    hasActiveIndoorRoom: () => false,
    isPortalDeliveryPending: () => false,
    isHomePortalActive: () => false,
    getActiveLevelRules: () => ({ maxActive: 2 }),
    updateAgeProfileSummary: noop,
    clearSchedTimeout: noop,
    schedTimeout: () => 1,
    setAttrIfChanged: noop,
    setTextIfChanged: noop,
    setQuickDrawerOpen: noop,
    syncQuickDrawerMode: noop,
    speakSystem: noop
  });

  ctrl.applyAgeProfile('under6', { save: false });
  assert.equal(state.ageProfile, 'under6');
  assert.equal(state.strideM, 0.50, 'active calibrated personal stride must persist across age profile change');

  // When using an age_default stride, switching age profile updates it
  state.strideActiveSource = 'age_default';
  ctrl.applyAgeProfile('adult', { save: false });
  assert.equal(state.strideM, 0.66);
  ctrl.applyAgeProfile('under6', { save: false });
  assert.equal(state.strideM, 0.38);

  ctrl.reset();
  ctrl.dispose();
  assert.equal(savedPrefs, null);
});

test('ui-hud and ui-language initialize, reset, and dispose cleanly', () => {
  const hud = UiHudMod.createUiHudController({
    $: () => null,
    state: { lang: 'en', mode: 'indoor', indoorPlayMode: 'radius', indoorRoom: {}, carriedCreatures: [], targets: [], pendingRespawns: [], player: { x: 0, y: 0, heading: 0 }, parkCenter: { x: 0, y: 0 } },
    storage: { loadSavedIndoorRooms: () => [], loadSavedRoutes: () => [] },
    t: () => ({}),
    CREATURES: [], Geo: {}, STORYBOOK_CHAPTERS: [], StoryBank: {},
    clearSchedTimeout: noop, schedTimeout: () => 1, normalizeDeg: (d) => d,
    nowEpoch: () => 0, nowPerf: () => 0, relativeAngleDeg: () => 0,
    setAttrIfChanged: noop, setLabelWithIcon: noop, setTextIfChanged: noop,
    stripTrailingIcon: UiA11yMod.stripTrailingIcon
  });
  assert.equal(typeof hud.renderUI, 'function');
  hud.clearLastCollectionSig();
  hud.clearLastIndoorRoomsSig();
  hud.clearLastRoutesSig();
  hud.reset();
  hud.dispose();

  const lang = UiLanguageMod.createUiLanguageController({
    $: () => null,
    state: { lang: 'en', indoorRadiusM: 5, indoorCatchRadiusM: 1, jumpLureM: 0.5, strideM: 0.5, playRadiusM: 30, outdoorSpawnMinM: 10, outdoorSpawnMaxM: 20 },
    t: () => ({ spawnExactShort: 'Exact' }),
    HELP_CONTENT: { en: { faq: [] } },
    formatLureDist: (v) => `${v} m`,
    setAttrIfChanged: noop, setLabelWithIcon: noop, setTextIfChanged: noop, setValIfChanged: noop,
    stripTrailingIcon: UiA11yMod.stripTrailingIcon
  });
  assert.equal(typeof lang.applyLanguage, 'function');
  lang.syncSliderAria();
  lang.reset();
  lang.dispose();
});

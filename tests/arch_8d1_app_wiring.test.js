'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { createGameEnv } = require('./dom_harness.js');
const UiA11yMod = require('../game/ui-a11y.js');

const APP_JS_PATH = path.join(__dirname, '..', 'game', 'app.js');

function readAppJs() {
  return fs.readFileSync(APP_JS_PATH, 'utf8');
}

test('loadPrefs keeps p.<key> visibility for contract-validator and restores prefs accurately', () => {
  const src = readAppJs();
  const start = src.indexOf('function loadPrefs(');
  assert.ok(start >= 0, 'function loadPrefs( must exist in game/app.js');
  const slice = src.slice(start, start + 18000);
  const found = new Set();
  for (const m of slice.matchAll(/\bp\.([A-Za-z_][A-Za-z0-9_]*)\b/g)) {
    found.add(m[1]);
  }
  for (const key of [
    'lang', 'difficulty', 'playRadiusM', 'outdoorAreaMode', 'savedIndoorRoom',
    'indoorPlayMode', 'indoorRadiusM', 'indoorCatchRadiusM', 'jumpLureM',
    'indoorStepSens', 'indoorHeadingMode', 'strideProfile', 'strideM',
    'personalStrideM', 'safeSpots', 'osmMode', 'osmPreset', 'avoidStairs',
    'onboardingDone', 'volume', 'headsetMode', 'riddlesUserOverride'
  ]) {
    assert.ok(found.has(key), `expected p.${key} inside loadPrefs slice`);
  }

  const env = createGameEnv({
    devSim: true,
    search: '?devsim=1',
    initialStorage: {
      soundseekers_prefs_v1: JSON.stringify({
        prefsVersion: 3,
        lang: 'en',
        difficulty: 'hard',
        playRadiusM: 90,
        indoorRadiusM: 7,
        indoorCatchRadiusM: 1.2,
        indoorStepSens: 'firm',
        indoorHeadingMode: 'compass',
        strideProfile: 'custom',
        strideM: 0.62,
        personalStrideM: 0.62,
        personalStrideSource: 'calibrated',
        strideActiveSource: 'calibrated',
        headsetMode: 'pausesafe',
        osmMode: 'paths_only',
        avoidStairs: true,
        onboardingDone: true,
        savedIndoorRoom: { name: 'Hall', widthM: 6, lengthM: 8 },
        indoorPlayMode: 'room',
        safeSpots: [{ id: 's1', name: 'Sofa', x: 1, y: 1, radius: 1.2 }]
      })
    }
  });
  try {
    const st = env.dev.getState();
    assert.equal(st.lang, 'en');
    assert.equal(st.difficulty, 'hard');
    assert.equal(st.playRadiusM, 90);
    assert.equal(st.indoorPlayMode, 'room');
    assert.equal(st.indoorRoom.name, 'Hall');
    assert.equal(st.osm.mode, 'paths_only');
    assert.equal(st.osm.avoidStairs, true);
    assert.equal(st.onboardingDone, true);
  } finally {
    env.cleanup();
  }
});

test('eventTap emits live post-commit lifecycle events via dev.subscribeEvents and unsubscribes cleanly', () => {
  const env = createGameEnv({ devSim: true, search: '?devsim=1' });
  const events = [];
  let unsub = null;
  try {
    assert.equal(typeof env.dev.subscribeEvents, 'function');
    unsub = env.dev.subscribeEvents((evt) => events.push(evt));

    env.dev.permissions.set({ geolocation: 'granted', motion: 'granted', orientation: 'granted' });
    env.dev.actions.enableSim();
    assert.ok(events.some((e) => e.type === 'mode_changed' && e.payload.to === 'sim'), 'expected mode_changed to sim');

    env.dev.actions.start();
    assert.ok(events.some((e) => e.type === 'hunt_started'), 'expected hunt_started on start');

    const countBefore = events.length;
    unsub();
    unsub = null;
    env.dev.actions.pause();
    env.dev.actions.start();
    assert.equal(events.length, countBefore, 'no events should fire after unsubscribe');
  } finally {
    if (typeof unsub === 'function') unsub();
    env.cleanup();
  }
});

test('controller ListenerRegistries are isolated so disposing one never removes another controller listeners', () => {
  const src = readAppJs();
  assert.ok(!src.includes('_uiA11yRegistry'), 'shared _uiA11yRegistry must be removed');
  const regMatches = src.match(/registry:\s*createControllerRegistry\(\)/g) || [];
  assert.equal(regMatches.length, 3, 'expected 3 independent controller registries (gameplay, settings, dev api)');

  const removed = [];
  const el = {
    addEventListener() {},
    removeEventListener(type, fn) { removed.push({ type, fn }); }
  };
  const rA = UiA11yMod.createListenerRegistry();
  const rB = UiA11yMod.createListenerRegistry();
  const fnA = () => {};
  const fnB = () => {};
  rA.on(el, 'click', fnA);
  rB.on(el, 'change', fnB);
  rA.dispose();
  assert.equal(rA.size(), 0);
  assert.equal(rB.size(), 1);
  assert.equal(removed.length, 1);
  assert.equal(removed[0].fn, fnA);
  rB.dispose();
  assert.equal(rB.size(), 0);
  assert.equal(removed.length, 2);
  assert.equal(removed[1].fn, fnB);
});

test('verified dead wiring props are removed and app.js applies pure indoor watchdog patches', () => {
  const src = readAppJs();
  assert.ok(!src.includes('get_startPromptIndoorView:'), 'UiSettingsBindings.get_startPromptIndoorView should be removed');
  assert.ok(!src.includes('get_sfxLoadPromise:'), 'dead get_sfxLoadPromise props should be removed');
  assert.ok(!src.includes('CalEngine: _calEngine'), 'SessionIndoor.CalEngine should be removed');
  assert.ok(!src.includes('IndoorSessionEngine: _indoorSessionEngine'), 'SessionIndoor.IndoorSessionEngine should be removed');
  assert.ok(!src.includes('OutdoorSessionEngine: _outdoorSessionEngine'), 'SessionOutdoor.OutdoorSessionEngine should be removed');

  // Ensure PlayEncounter no longer receives dead get_inBeckonSyncTick (PlayTick still uses it)
  const encStart = src.indexOf('createPlayEncounterController({');
  const encEnd = src.indexOf('});', encStart);
  assert.ok(!src.slice(encStart, encEnd).includes('get_inBeckonSyncTick'), 'PlayEncounter.get_inBeckonSyncTick should be removed');

  // Ensure PlayPortal and LinearRoute no longer receive dead $
  const portalStart = src.indexOf('createPlayPortalController({');
  const portalEnd = src.indexOf('});', portalStart);
  assert.ok(!/\b\$\s*,/.test(src.slice(portalStart, portalEnd)), 'PlayPortal.$ should be removed');

  const linStart = src.indexOf('createLinearRouteController({');
  const linEnd = src.indexOf('});', linStart);
  assert.ok(!/\b\$\s*,/.test(src.slice(linStart, linEnd)), 'LinearRoute.$ should be removed');

  // Ensure CustomZone no longer receives dead OSM_PRESETS
  const czStart = src.indexOf('createCustomZoneController({');
  const czEnd = src.indexOf('});', czStart);
  assert.ok(!src.slice(czStart, czEnd).includes('OSM_PRESETS'), 'CustomZone.OSM_PRESETS should be removed');

  // Ensure OpsDevBridge no longer receives dead voice
  const bridgeStart = src.indexOf('createOpsDevBridgeController({');
  const bridgeEnd = src.indexOf('});', bridgeStart);
  assert.ok(!/\bvoice\b/.test(src.slice(bridgeStart, bridgeEnd)), 'OpsDevBridge.voice should be removed');

  // Pure indoor watchdog patch helpers wired in app.js
  assert.ok(src.includes('buildWatchdogResetPatch('), 'app.js must apply pure buildWatchdogResetPatch');
  assert.ok(src.includes('buildWatchdogRearmPatch('), 'app.js must apply pure buildWatchdogRearmPatch');
  assert.ok(src.includes('evaluateMotionGap('), 'app.js must apply pure evaluateMotionGap');
  assert.ok(!src.includes('_indoorSessionEngine.resetWatchdog('), 'app.js should not call mutating resetWatchdog');
  assert.ok(!src.includes('_indoorSessionEngine.rearmWatchdog('), 'app.js should not call mutating rearmWatchdog');
  assert.ok(!src.includes('_indoorSessionEngine.recordMotionGap('), 'app.js should not call mutating recordMotionGap');
});

test('app.js routes all DOM/SW/window listeners through registries, uses loadModule, and wires narrow dom/a11y ports', () => {
  const src = readAppJs();
  assert.ok(src.includes('function loadModule('), 'app.js must define loadModule helper');
  assert.ok(src.includes('const appListenerRegistry = createControllerRegistry();'), 'app.js must define appListenerRegistry');
  assert.ok(src.includes('const safeSpotListRegistry = createControllerRegistry();'), 'app.js must define safeSpotListRegistry');
  assert.ok(src.includes('function disposeApp()'), 'app.js must define disposeApp()');
  assert.equal((src.match(/\.addEventListener\(/g) || []).length, 0, 'app.js must have 0 raw .addEventListener( calls');
  assert.ok(src.includes('safeSpotListRegistry.dispose();'), 'renderSafeSpots must dispose dynamic listeners before re-render');

  // Verify UiLanguage and UiSettingsBindings use narrow dom + a11y ports in app.js
  const langStart = src.indexOf('createUiLanguageController({');
  const langEnd = src.indexOf('});', langStart);
  const langBlock = src.slice(langStart, langEnd);
  assert.ok(/\bdom\b/.test(langBlock), 'UiLanguage must receive dom port');
  assert.ok(/a11y:\s*a11yPort/.test(langBlock), 'UiLanguage must receive a11y port');
  assert.ok(!/\bbtnStart\b/.test(langBlock), 'UiLanguage must not receive raw btnStart DOM prop');

  const sbStart = src.indexOf('createUiSettingsBindingsController({');
  const sbEnd = src.indexOf('});', sbStart);
  const sbBlock = src.slice(sbStart, sbEnd);
  assert.ok(/\bdom\b/.test(sbBlock), 'UiSettingsBindings must receive dom port');
  assert.ok(/a11y:\s*a11yPort/.test(sbBlock), 'UiSettingsBindings must receive a11y port');
  assert.ok(!/\bradarCanvas\b/.test(sbBlock), 'UiSettingsBindings must not receive raw radarCanvas DOM prop');
  assert.ok(!/\bchkModeIndoor\b/.test(sbBlock), 'UiSettingsBindings must not receive raw chkModeIndoor DOM prop');

  // Verify dom.get(id) caching & radarCanvas->'radar' mapping in UiSettingsBindings
  const UiSettingsBindingsMod = require('../game/ui-settings-bindings.js');
  const requestedIds = [];
  const fakeRadar = {
    addEventListener() {},
    removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    width: 100,
    height: 100
  };
  const cache = new Map();
  const domPort = {
    get(id) {
      requestedIds.push(id);
      if (id === 'radar') return fakeRadar;
      return cache.get(id) || null;
    }
  };
  const reg = UiA11yMod.createListenerRegistry();
  const sbCtrl = UiSettingsBindingsMod.createUiSettingsBindingsController({
    state: { mode: 'indoor', lang: 'en', targets: [], pendingRespawns: [], player: { x: 0, y: 0, heading: 0 }, osm: { mode: 'off' }, linearRoute: {}, customZone: {} },
    dom: domPort,
    a11y: { setTextIfChanged: () => {}, setValIfChanged: () => {}, setLabelWithIcon: () => {} },
    registry: reg
  });
  const prevDoc = globalThis.document;
  globalThis.document = { activeElement: null, hidden: false, body: { classList: { add() {}, remove() {} } }, addEventListener() {}, removeEventListener() {} };
  try {
    sbCtrl.bind();
    assert.ok(requestedIds.includes('radar'), 'UiSettingsBindings must resolve radar via dom.get("radar")');
    sbCtrl.dispose();
    assert.equal(reg.size(), 0);
  } finally {
    globalThis.document = prevDoc;
  }
});

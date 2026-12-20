'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const SensorMod = require('../engine/sensor-provider.js');
const CalMod = require('../engine/calibration-controller.js');
const IndoorMod = require('../engine/indoor-session.js');
const OutdoorMod = require('../engine/outdoor-session.js');
const SessionIndoorMod = require('../game/session-indoor.js');
const SessionOutdoorMod = require('../game/session-outdoor.js');

test('Wave 4 engine modules run purely in Node.js without document or localStorage', () => {
  assert.equal(typeof globalThis.document, 'undefined');
  assert.equal(typeof globalThis.localStorage, 'undefined');
  assert.equal(typeof SensorMod.createSensorProvider, 'function');
  assert.equal(typeof CalMod.createCalibrationController, 'function');
  assert.equal(typeof IndoorMod.createIndoorSessionController, 'function');
  assert.equal(typeof OutdoorMod.createOutdoorSessionController, 'function');
});

test('sensor-provider manages symmetric attach/detach/dispose and heading helpers', async () => {
  const attached = new Map();
  const mockWin = {
    addEventListener: (k, fn) => attached.set(k, fn),
    removeEventListener: (k) => attached.delete(k)
  };
  const sp = SensorMod.createSensorProvider({
    windowRef: mockWin,
    onDeviceMotion: () => {},
    onDeviceOrientation: () => {},
    onDeviceOrientationAbsolute: () => {}
  });
  assert.equal(sp.attach(), true);
  assert.equal(attached.size, 3);
  sp.detach();
  assert.equal(attached.size, 0);

  const perm = await sp.requestPermissions({ motion: 'granted', orientation: 'granted' });
  assert.deepEqual(perm, { motion: 'granted', orientation: 'granted' });
  assert.equal(SensorMod.shortestAngleDiffDeg(350, 10), 20);
  assert.equal(SensorMod.shortestAngleDiffDeg(10, 350), -20);
  assert.equal(SensorMod.computeEulerHeadingDeg(90, 0), 270);
  sp.dispose();
});

test('calibration-controller validates rooms and rejects implausible raw stride before clamping', () => {
  assert.equal(CalMod.STRIDE_PRESETS.under6, 0.38);
  assert.equal(CalMod.STRIDE_PRESETS.adult, 0.66);
  assert.equal(CalMod.floorDecimeter(3.49), 3.4);

  assert.equal(CalMod.validateIndoorCalibration({ indoorPlayMode: 'radius', indoorRadiusM: 5, indoorCatchRadiusM: 1 }).valid, true);
  assert.equal(CalMod.validateIndoorCalibration({ indoorPlayMode: 'radius', indoorRadiusM: 1, indoorCatchRadiusM: 1 }).valid, false);
  assert.equal(CalMod.validateIndoorCalibration({ indoorPlayMode: 'room', indoorRoom: { widthM: 2, lengthM: 2 }, indoorCatchRadiusM: 1.5 }).valid, false);
  assert.equal(CalMod.validateIndoorCalibration({ indoorPlayMode: 'room', indoorRoom: { widthM: 5, lengthM: 4 }, indoorCatchRadiusM: 1.0 }).valid, true);

  const cal = CalMod.createCalibrationController({ targetDistM: 5.0 });
  const p = cal.startPending();
  assert.ok(cal.activate(p.sessionId));
  assert.equal(cal.finish().reason, 'too_few_steps');
  for (let i = 0; i < 3; i++) cal.recordStep(2.0);
  // 5m / 3 steps = 1.67m -> implausible, rejected before clamping
  assert.equal(cal.finish().reason, 'implausible');
  for (let i = 0; i < 7; i++) cal.recordStep(2.4);
  const ok = cal.finish();
  assert.equal(ok.ok, true);
  assert.equal(ok.measuredStrideM, 0.5);
  assert.equal(ok.personalSwingRef, 2.4);
  cal.dispose();
});

test('indoor-session checks bounds, clamps steps softly, and records motion gaps', () => {
  const state = {
    mode: 'indoor',
    indoorPlayMode: 'room',
    indoorRadiusM: 5,
    indoorRoom: { widthM: 4, lengthM: 4, halfW: 2, halfL: 2 },
    player: { x: 0, y: 0, heading: 90 },
    parkCenter: { x: 0, y: 0 },
    indoorSensorGapWindow: [],
    indoorSensorWatchdogAnchorAt: 0
  };
  const ctrl = IndoorMod.createIndoorSessionController();
  assert.equal(ctrl.isIndoorRoomActive(state), true);
  assert.equal(ctrl.isPlayerOutsideIndoorBounds(state, 5), false);
  state.player.x = 2.5;
  assert.equal(ctrl.isPlayerOutsideIndoorBounds(state, 5), true);

  const clamped = ctrl.clampIndoorStepPosition(state, 10, -10, 5);
  assert.deepEqual(clamped, { x: 3, y: -3 });

  const resetPatch = IndoorMod.buildWatchdogResetPatch(100);
  assert.equal(resetPatch.indoorSensorWatchdogAnchorAt, 100);
  assert.equal(resetPatch.lastMotionEventAt, 0);
  assert.equal(resetPatch.lastOrientationPacketAt, 0);
  assert.equal(resetPatch.lastGyroValidAt, 0);
  assert.equal(resetPatch.lastLeashHeadingDeg, null);
  assert.deepEqual(resetPatch.indoorSensorGapWindow, []);

  assert.equal(IndoorMod.evaluateMotionGap(resetPatch.indoorSensorWatchdogAnchorAt, 500, 300), null);
  const gap = IndoorMod.evaluateMotionGap(resetPatch.indoorSensorWatchdogAnchorAt, 2500, 500);
  assert.deepEqual(gap, { at: 2500, gapMs: 2000 });

  const rearmPatch = IndoorMod.buildWatchdogRearmPatch(3000);
  assert.equal(rearmPatch.indoorSensorWatchdogAnchorAt, 3000);
  assert.deepEqual(rearmPatch.indoorSensorGapWindow, []);
  ctrl.dispose();
});

test('outdoor-session evaluates readiness, OSM radius clamp, and offline pack thresholds', () => {
  const ctrl = OutdoorMod.createOutdoorSessionController();
  assert.equal(ctrl.computeOsmQueryRadius(10), 85);
  assert.equal(ctrl.computeOsmQueryRadius(35), 85);
  assert.equal(ctrl.computeOsmQueryRadius(100), 220);
  assert.equal(ctrl.computeOsmQueryRadius(250), 280);
  assert.equal(ctrl.shouldSlideOfflinePack(70), true);
  assert.equal(ctrl.shouldSlideOfflinePack(20), false);
  assert.equal(ctrl.isOutsideOfflinePack(3400, 3000, 300), true);

  assert.equal(ctrl.getGpsReadinessState({ mode: 'indoor' }, 1000).status, 'not_applicable');
  assert.equal(ctrl.getGpsReadinessState({ mode: 'gps' }, 1000).status, 'waiting_fix');
  assert.equal(ctrl.getGpsReadinessState({ mode: 'gps', gpsSignalLost: true }, 1000).status, 'signal_lost');
  assert.equal(ctrl.getGpsReadinessState({ mode: 'gps', gpsOrigin: { lat: 0, lon: 0 }, lastGpsTrustedObsAt: 500, gpsAccuracy: 8 }, 1000).status, 'ready');
  assert.equal(ctrl.getGpsReadinessState({ mode: 'gps', gpsOrigin: { lat: 0, lon: 0 }, lastGpsTrustedObsAt: 500, gpsAccuracy: 80 }, 1000).status, 'poor_accuracy');
  assert.equal(ctrl.getGpsReadinessState({ mode: 'gps', gpsOrigin: { lat: 0, lon: 0 }, lastGpsTrustedObsAt: 500, gpsAccuracy: 8 }, 25000).status, 'stale');
  assert.equal(ctrl.getGpsReadinessState({ mode: 'gps', gpsOrigin: { lat: 0, lon: 0 }, lastGpsTrustedObsAt: 500, gpsAccuracy: 8, gpsPendingConfirm: { ts: 900 } }, 1000).status, 'recovering');
  ctrl.dispose();
});

test('game/session-indoor and game/session-outdoor fail fast on missing deps and reset/dispose cleanly', () => {
  assert.throws(() => SessionIndoorMod.createSessionIndoorController(), /deps object is required/);
  assert.throws(() => SessionOutdoorMod.createSessionOutdoorController(), /deps object is required/);

  const indoor = SessionIndoorMod.createSessionIndoorController({
    state: { strideCal: { active: false, pending: false, sessionId: 0 }, indoorRoom: { phase: 'idle', pending: false, sessionId: 0 } },
    isIndoorRoomRecording: () => false
  });
  indoor.reset();
  indoor.dispose();

  const outdoor = SessionOutdoorMod.createSessionOutdoorController({
    state: { osm: { active: false, mode: 'parks_paths' } }
  });
  assert.equal(outdoor.isOutdoorCircularRadiusActive(), false);
  outdoor.reset();
  outdoor.dispose();
});

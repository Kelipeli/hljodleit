'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const PdrMotion = require('../engine/pdr-motion');
const { relativeAngleDeg, clockFaceFromRelDeg } = require('../engine/spatial-geometry');
const { createPlaySensorsController } = require('../game/play-sensors');
const { createPlayTickController } = require('../game/play-tick');

test('slow seated turns update existing panners on the sensor event before a gameplay tick', () => {
  let now = 0;
  let menusOpen = false;
  let needsPosition = false;
  let motionEvents = 0;
  let tickCount = 0;
  const poses = [];
  const panner = { update: (distance, angle) => poses.push({ now, angle }) };
  const target = { x: Math.sin((2 * Math.PI) / 3), y: Math.cos((2 * Math.PI) / 3), panner };
  const state = {
    mode: 'indoor',
    running: true,
    indoorHeadingMode: 'gyro',
    parkCenter: { x: 0, y: 0 },
    player: { x: 0, y: 0, heading: 0 },
    targets: [target]
  };
  const shared = {
    state,
    activePlayRadiusM: () => 5,
    isBrowsingMenus: () => menusOpen,
    isIndoorMovementAllowed: () => true
  };
  const audio = createPlayTickController({
    ...shared,
    chkHeadShadow: { checked: true },
    relativeAngleDeg,
    isPositionConfirmationRequired: () => needsPosition,
    isAudioRecoveryBlocking: () => false,
    get_audioCtx: () => ({ state: 'running' }),
    get_homePanner: () => null
  });
  const pdr = new PdrMotion.IndoorPdrEngine({ gyroAxisOrder: 'w3c' });
  const sensors = createPlaySensorsController({
    ...shared,
    PdrMotion: { ...PdrMotion, detectGravityPolaritySign: () => 1 },
    chkShakeGreet: { checked: false },
    get_indoorPdr: () => pdr,
    get_devSim: () => ({ gyroAxisOrder: 'w3c' }),
    DEV_SIM_ENABLED: true,
    nowPerf: () => now,
    get_motionEventCount: () => motionEvents,
    set_motionEventCount: (n) => { motionEvents = n; },
    isIndoorRoomRecording: () => false,
    get_practiceState: () => null,
    recordIndoorMotionGap() {},
    refreshIndoorSpatialHeading: audio.refreshIndoorSpatialHeading,
    tick() { tickCount++; }
  });
  function sample(rate) {
    now += 1000 / 60;
    sensors.handleDeviceMotionEvent({
      accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 },
      acceleration: { x: 0, y: 0, z: 0 },
      rotationRate: { alpha: -rate, beta: 0, gamma: 0 }
    });
  }
  for (let i = 0; i < 120; i++) sample(0);
  assert.equal(clockFaceFromRelDeg(relativeAngleDeg(target.x, target.y, state.player.heading)), 4);

  // First sub-threshold 15 deg/s (0.25 deg/frame) sample updates panner immediately with 0 gameplay ticks
  sample(15);
  assert.equal(poses.at(-1)?.now, now);
  assert.equal(tickCount, 0, 'first sub-threshold sample must update panner before any tick');

  // Complete 6-second 90-degree seated turn
  for (let i = 1; i < 360; i++) sample(15);
  assert.ok(Math.abs(state.player.heading - 90) < 1e-6);
  const spokenAngle = relativeAngleDeg(target.x, target.y, state.player.heading);
  assert.equal(clockFaceFromRelDeg(spokenAngle), 1);
  assert.equal(poses.at(-1).angle, spokenAngle);
  assert.equal(pdr.steps, 0);
  assert.equal(state.player.x, 0);
  assert.equal(state.player.y, 0);
  assert.ok(tickCount > 0, 'accumulated heading ticks must also fire during 90-degree turn');

  // Suppress updates while menus are open or position confirmation is required
  const updates = poses.length;
  menusOpen = true;
  sample(15);
  menusOpen = false;
  needsPosition = true;
  sample(15);
  assert.equal(poses.length, updates);
});

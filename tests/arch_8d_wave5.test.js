'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const PlaySpawnMod = require('../game/play-spawn.js');
const PlayRiddleMod = require('../game/play-riddle.js');
const PlayMovementMod = require('../game/play-movement.js');
const PlayPortalMod = require('../game/play-portal.js');
const PlayEncounterMod = require('../game/play-encounter.js');
const PlayTickMod = require('../game/play-tick.js');

test('Wave 5A modules fail fast when deps object is missing', () => {
  assert.throws(() => PlaySpawnMod.createPlaySpawnController(), /deps object is required/);
  assert.throws(() => PlayRiddleMod.createPlayRiddleController(), /deps object is required/);
  assert.throws(() => PlayMovementMod.createPlayMovementController(), /deps object is required/);
  assert.throws(() => PlayPortalMod.createPlayPortalController(), /deps object is required/);
  assert.throws(() => PlayEncounterMod.createPlayEncounterController(), /deps object is required/);
  assert.throws(() => PlayTickMod.createPlayTickController(), /deps object is required/);
});

test('play-spawn finds nearest unfound target and respects reset/dispose', () => {
  const state = {
    player: { x: 0, y: 0, heading: 0 },
    targets: [
      { id: 'a', found: true, x: 1, y: 0 },
      { id: 'b', found: false, x: 5, y: 0 },
      { id: 'c', found: false, x: 3, y: 4 }
    ]
  };
  const ctrl = PlaySpawnMod.createPlaySpawnController({ state, CREATURES: [] });
  const nearest = ctrl.getNearestUnfound();
  assert.ok(nearest);
  assert.equal(nearest.target.id, 'b');
  assert.equal(nearest.dist, 5);
  ctrl.reset();
  ctrl.dispose();
});

test('play-portal computes carry capacity, portal radius, and delivery state', () => {
  const state = {
    mode: 'indoor',
    tutorialStep: 0,
    ageProfile: 'age6to12',
    homePortalOverride: 'on',
    indoorPlayMode: 'radius',
    indoorRadiusM: 5,
    carriedCreatures: [{ id: 'cricket' }]
  };
  const ctrl = PlayPortalMod.createPlayPortalController({
    state,
    captureRadius: () => 1.0,
    activePlayRadiusM: () => 5.0,
    isIndoorRoomActive: () => false
  });
  assert.equal(ctrl.isHomePortalActive(), true);
  assert.equal(ctrl.isPortalDeliveryPending(), true);
  assert.ok(ctrl.getPortalCarryCapacity() >= 1);
  assert.ok(ctrl.portalRadiusM() >= 1.0);
  ctrl.reset();
  ctrl.dispose();
});

test('play-tick computes indoor clearance and all Wave 5A controllers reset/dispose cleanly', () => {
  const state = {
    mode: 'indoor',
    indoorRoom: { halfW: 3, halfL: 4 },
    player: { x: 1, y: 2 },
    parkCenter: { x: 0, y: 0 }
  };
  const tickCtrl = PlayTickMod.createPlayTickController({
    state,
    isIndoorRoomActive: () => true,
    activePlayRadiusM: () => 5
  });
  assert.equal(tickCtrl.getRemainingIndoorClearanceM(), 2);
  tickCtrl.reset();
  tickCtrl.dispose();

  const riddle = PlayRiddleMod.createPlayRiddleController({ state: { lang: 'en' } });
  const movement = PlayMovementMod.createPlayMovementController({ state: { lang: 'en' } });
  const encounter = PlayEncounterMod.createPlayEncounterController({ state: { lang: 'en' } });
  assert.equal(encounter.formatLureDist(0.5), '50 cm');
  riddle.reset(); riddle.dispose();
  movement.reset(); movement.dispose();
  encounter.reset(); encounter.dispose();
});

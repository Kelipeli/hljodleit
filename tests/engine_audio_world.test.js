'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const World = require('../engine/audio-world.js');
const Geom = require('../engine/spatial-geometry.js');

test.describe('Engine Unit Tests: engine/audio-world.js', () => {
  test('loads cleanly via CommonJS require() with zero globalThis pollution and zero Hljodleit/DOM coupling', () => {
    assert.equal(globalThis.AudioGameEngine, undefined);
    const src = fs.readFileSync(path.join(__dirname, '..', 'engine', 'audio-world.js'), 'utf8');
    assert.ok(!/\b(document|window|Hljóðleit|SoundSeekers|CREATURES)\b/.test(src));
    for (const fn of [
      'computeSpreadProtocol', 'pickOutdoorPosition', 'computeSpreadPositions',
      'pickScurryPosition', 'stepTargetsWandering', 'evaluateBehindPlayerHop',
      'computeDynamicCallInterval', 'computeTargetDuckGain', 'evaluatePlayerBoundary'
    ]) {
      assert.equal(typeof World[fn], 'function', `Expected export ${fn}`);
    }
  });

  test('computes indoor/outdoor spread protocols and places targets strictly inside rooms, polygons, and trails', () => {
    const indoorProto = World.computeSpreadProtocol({ radiusM: 5, count: 3, captureRadiusM: 1.3, isIndoor: true });
    assert.equal(indoorProto.tier, 'indoor');
    assert.ok(indoorProto.minFromCenter >= 1.75 && indoorProto.maxFromCenter <= 4.5);

    // Indoor room placement stays strictly inside room rectangle
    const roomPts = World.computeSpreadPositions(3, { x: 0, y: 0 }, indoorProto, {
      isIndoor: true,
      captureRadiusM: 1.3,
      indoorRoom: { active: true, halfW: 2.5, halfL: 4.0 }
    });
    assert.equal(roomPts.length, 3);
    for (const pt of roomPts) {
      assert.ok(Math.abs(pt.x) <= 2.5 && Math.abs(pt.y) <= 4.0);
    }

    // Custom polygon placement stays strictly inside polygon
    const rectPoly = [{ x: -10, y: -10 }, { x: 10, y: -10 }, { x: 10, y: 10 }, { x: -10, y: 10 }];
    const pCustom = World.pickOutdoorPosition({ x: 0, y: 0 }, [], {
      outdoorAreaMode: 'custom',
      customPoly: rectPoly,
      customMetrics: Geom.computePolygonMetrics(rectPoly),
      spawnRange: { minM: 4, maxM: 9, exact: false }
    });
    assert.equal(Geom.pointInPolygon(pCustom.x, pCustom.y, rectPoly), true);

    // Linear trail placement stays on the trail ahead of player
    const line = [{ x: 0, y: 0 }, { x: 0, y: 40 }];
    const pTrail = World.pickOutdoorPosition({ x: 0, y: 0 }, [], {
      outdoorAreaMode: 'linear',
      linearLine: line,
      playerHeading: 0,
      spawnRange: { minM: 8, maxM: 20, exact: false },
      maxActive: 2
    });
    assert.ok(Math.abs(pTrail.x) < 0.01 && pTrail.y >= 6 && pTrail.y <= 24);
  });

  test('clamps wandering targets inside bounds, debounces behind-player hops, and evaluates ducking/boundaries', () => {
    const line = [{ x: 0, y: 0 }, { x: 0, y: 50 }];
    const tgs = [{ x: 4.4, y: 20, moveAngle: Math.PI / 2 }]; // moving East away from corridor
    for (let i = 0; i < 20; i++) {
      World.stepTargetsWandering(tgs, {
        dtSec: 0.1, wanderSpeed: 1.2, useLinearBound: true, linearLine: line, rand: () => 0.5
      });
    }
    assert.ok(tgs[0].x <= 4.55, `Linear wandering must not drift past 4.5m corridor, got x=${tgs[0].x}`);

    // Debounced behind-player hop
    const tg = { behindSinceAt: 0 };
    assert.equal(World.evaluateBehindPlayerHop(tg, { enabled: true, dist: 30, relDeg: 170, linearPassDist: 25, nowMs: 1000 }), false);
    assert.equal(World.evaluateBehindPlayerHop(tg, { enabled: true, dist: 30, relDeg: 170, linearPassDist: 25, nowMs: 2500 }), false);
    assert.equal(World.evaluateBehindPlayerHop(tg, { enabled: true, dist: 30, relDeg: 170, linearPassDist: 25, nowMs: 3100 }), true);

    // Dynamic call interval & ducking
    const nearInt = World.computeDynamicCallInterval(3000, 1.0, 10, true);
    const farInt = World.computeDynamicCallInterval(3000, 10.0, 10, true);
    assert.ok(nearInt <= farInt);
    assert.equal(World.computeTargetDuckGain({ isIndoor: false, focusDuckEnabled: true, facingNearest: true, isNearest: false, voiceSpeaking: true }), 0.48 * 0.25);

    // Player boundary evaluation (SAF-001: 0m outward padding — never enlarge configured indoor room or radius)
    assert.equal(World.evaluatePlayerBoundary({ mode: 'indoor', playerX: 0, playerY: 4.0, activeRadiusM: 4 }), true);
    assert.equal(World.evaluatePlayerBoundary({ mode: 'indoor', playerX: 0, playerY: 3.95, indoorRoom: { halfW: 2.0, halfL: 4.0 } }), false);
    assert.equal(World.evaluatePlayerBoundary({ mode: 'indoor', playerX: 0, playerY: 4.05, indoorRoom: { halfW: 2.0, halfL: 4.0 } }), true);
    assert.equal(World.evaluatePlayerBoundary({ mode: 'gps', outdoorAreaMode: 'linear', playerX: 100, playerY: 100 }), false);

    // Mapped room wandering must not trigger circular maxParkR bounce when room is elongated
    const roomTgs = [{ x: 0, y: 2.9, moveAngle: 0 }]; // heading North inside 2x4m room (hl*0.86 = 3.44m)
    World.stepTargetsWandering(roomTgs, {
      dtSec: 0.1, wanderSpeed: 1.0, maxParkR: 2.2, indoorRoom: { halfW: 2.0, halfL: 4.0 }, useCircleBound: true, rand: () => 0.5
    });
    assert.ok(roomTgs[0].y > 2.95, `Elongated mapped room target must move freely up to room wall, got y=${roomTgs[0].y}`);
  });
});

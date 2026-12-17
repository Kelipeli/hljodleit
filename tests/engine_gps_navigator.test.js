'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const GpsNav = require('../engine/gps-navigator.js');
const Geom = require('../engine/spatial-geometry.js');

test.describe('Engine Unit Tests: engine/gps-navigator.js', () => {
  test('loads cleanly via CommonJS require() with zero globalThis pollution and zero Hljodleit/DOM coupling', () => {
    assert.equal(globalThis.AudioGameEngine, undefined);
    const src = fs.readFileSync(path.join(__dirname, '..', 'engine', 'gps-navigator.js'), 'utf8');
    assert.ok(!/\b(document|window|Hljóðleit|SoundSeekers|CREATURES)\b/.test(src));
    for (const fn of [
      'filterGpsPosition', 'buildOverpassQuery', 'fetchOsmMapData', 'readOsmCache', 'writeOsmCache',
      'evaluatePolygonCornerAdd', 'validatePolygonDraft', 'checkLoopCloseAlert',
      'stepLinearRouteRecorder', 'evaluateLinearTrailGuidance'
    ]) {
      assert.equal(typeof GpsNav[fn], 'function', `Expected export ${fn}`);
    }
  });

  test('filters GPS lock, coarse-to-accurate refinement, multipath spikes, speed clamping, and course heading', () => {
    const origin = { lat: 64.1391, lon: -21.9154 };
    const lock = GpsNav.filterGpsPosition({ lat: origin.lat, lon: origin.lon, acc: 35, origin: null });
    assert.equal(lock.action, 'lock');
    assert.equal(lock.originAccuracy, 35);

    const refined = GpsNav.filterGpsPosition({
      lat: origin.lat + 0.00001, lon: origin.lon, acc: 8,
      origin: lock.origin, originAccuracy: 35, playerX: 0.5, playerY: 0.5, canRefineOrigin: true
    });
    assert.equal(refined.action, 'refine');
    assert.equal(refined.originAccuracy, 8);

    // Multipath spike rejection (> 25m in 1 second during active walking)
    const farPt = Geom.metersOffsetToLatLon(0, 60, origin);
    const spike = GpsNav.filterGpsPosition({
      lat: farPt.lat, lon: farPt.lon, acc: 8, origin, originAccuracy: 8,
      playerX: 0, playerY: 0, lastMoveAtMs: 1000, nowMs: 2000, gateBySpeed: true
    });
    assert.equal(spike.action, 'rejected_spike');

    // Speed clamp on moderate jump (20m in 1s -> clamped to 4.5m max step)
    const modPt = Geom.metersOffsetToLatLon(0, 20, origin);
    const clamped = GpsNav.filterGpsPosition({
      lat: modPt.lat, lon: modPt.lon, acc: 6, origin, originAccuracy: 6,
      playerX: 0, playerY: 0, playerHeading: 90, lastMoveAtMs: 1000, nowMs: 2000,
      gateBySpeed: true, headingMode: 'course'
    });
    assert.equal(clamped.action, 'move');
    assert.ok(clamped.stepDist <= 4.501, `expected clamped <= 4.5m, got ${clamped.stepDist}`);
    assert.equal(clamped.headingUpdated, true);
    assert.ok(clamped.heading < 90, 'course heading should blend toward North (0 deg)');

    // Step-gated standing-still suppression: blocks 2.0m GPS drift when motion sensors confirm 0 steps,
    // while allowing smooth walking/gliding > 3m (e.g. steady cane hand or wheelchair) and immediate stepping.
    const driftPt = Geom.metersOffsetToLatLon(0, 2.0, origin);
    const heldStill = GpsNav.filterGpsPosition({
      lat: driftPt.lat, lon: driftPt.lon, acc: 5, origin, originAccuracy: 5,
      playerX: 0, playerY: 0, lastMoveAtMs: 1000, nowMs: 2000,
      gateBySpeed: true, motionActive: true, recentStep: false
    });
    assert.equal(heldStill.action, 'jitter');
    assert.equal(heldStill.stepGated, true);

    const smoothWalkPt = Geom.metersOffsetToLatLon(0, 3.6, origin);
    const smoothWalking = GpsNav.filterGpsPosition({
      lat: smoothWalkPt.lat, lon: smoothWalkPt.lon, acc: 10, origin, originAccuracy: 10,
      playerX: 0, playerY: 0, lastMoveAtMs: 1000, nowMs: 2000,
      gateBySpeed: true, motionActive: true, recentStep: false
    });
    assert.equal(smoothWalking.action, 'move');

    const walking = GpsNav.filterGpsPosition({
      lat: driftPt.lat, lon: driftPt.lon, acc: 5, origin, originAccuracy: 5,
      playerX: 0, playerY: 0, lastMoveAtMs: 1000, nowMs: 2000,
      gateBySpeed: true, motionActive: true, recentStep: true
    });
    assert.equal(walking.action, 'move');
  });

  test('fetches Overpass with OSM v0.6 bbox fallback and bounds offline cache to 4 entries', async () => {
    const origin = { lat: 64.1391, lon: -21.9154 };
    const q = GpsNav.buildOverpassQuery(origin, 150);
    assert.ok(q.includes('around:150,64.1391,-21.9154'));

    const calls = [];
    const mockFetch = async (url) => {
      calls.push(url);
      if (url.includes('overpass-api.de')) {
        return { ok: false, status: 502 };
      }
      return { ok: true, status: 200, json: async () => ({ elements: [{ type: 'node', id: 1, lat: 64.1391, lon: -21.9154 }] }) };
    };
    const data = await GpsNav.fetchOsmMapData(origin, 120, { fetchFn: mockFetch });
    assert.equal(calls.length, 2);
    assert.ok(calls[1].includes('api.openstreetmap.org/api/0.6/map.json?bbox='));
    assert.equal(data.elements.length, 1);

    // Bounded cache eviction (max 4 entries)
    const mem = new Map();
    const storage = {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => mem.set(k, v)
    };
    for (let i = 1; i <= 6; i++) {
      GpsNav.writeOsmCache(storage, `k${i}`, { id: i }, { storageKey: 'osm_test', maxEntries: 4, nowMs: i * 1000 });
    }
    assert.equal(GpsNav.readOsmCache(storage, 'k1', 'osm_test'), null);
    assert.equal(GpsNav.readOsmCache(storage, 'k2', 'osm_test'), null);
    assert.equal(GpsNav.readOsmCache(storage, 'k6', 'osm_test').id, 6);
  });

  test('validates walked polygon corners, self-intersection, loop close, and streaming linear route turns', () => {
    const o = { lat: 64.1391, lon: -21.9154 };
    const c1 = o;
    const cClose = Geom.metersOffsetToLatLon(1, 0, o);
    assert.equal(GpsNav.evaluatePolygonCornerAdd([c1], cClose).reason, 'too_close');

    const rect = [
      o,
      Geom.metersOffsetToLatLon(20, 0, o),
      Geom.metersOffsetToLatLon(20, 15, o),
      Geom.metersOffsetToLatLon(0, 15, o)
    ];
    const valid = GpsNav.validatePolygonDraft(rect);
    assert.equal(valid.ok, true);
    assert.ok(valid.metrics.areaM2 > 250);
    assert.equal(GpsNav.checkLoopCloseAlert(rect, o.lat, o.lon, false), true);
    assert.equal(GpsNav.checkLoopCloseAlert(rect, o.lat, o.lon, true), false);

    // Streaming linear recorder: walk 12m North then turn 90 deg East for 10m
    const rec = { recording: true, turnAngleDeg: 45, draftPoints: [{ lat: o.lat, lon: o.lon }], refBearingDeg: null, prevLegPt: { lat: o.lat, lon: o.lon } };
    const pN1 = Geom.metersOffsetToLatLon(0, 7, o);
    const r1 = GpsNav.stepLinearRouteRecorder(rec, pN1.lat, pN1.lon, 5);
    assert.equal(r1.kind, 'ref_bearing');
    const pN2 = Geom.metersOffsetToLatLon(0, 14, o);
    GpsNav.stepLinearRouteRecorder(rec, pN2.lat, pN2.lon, 5);
    const pE1 = Geom.metersOffsetToLatLon(8, 14, o);
    const rTurn = GpsNav.stepLinearRouteRecorder(rec, pE1.lat, pE1.lon, 5);
    assert.equal(rTurn.added, true);
    assert.equal(rTurn.kind, 'turn');
    assert.equal(rec.draftPoints.length, 2);

    // Linear trail guidance: off-trail, upcoming right turn, endpoint
    const line = [{ x: 0, y: 0 }, { x: 0, y: 20 }, { x: 20, y: 20 }];
    const turns = Geom.getPolylineTurnVertices(line, 22);
    const gTurn = GpsNav.evaluateLinearTrailGuidance({
      playerX: 0, playerY: 12, playerHeading: 0, localLine: line, turnVertices: turns,
      nowMs: 20000, lastBoundaryWarnAt: 0, lastEndAnnouncedAt: 0, lastTurnCueAt: 0,
      announcedTurnKeys: {}, voiceSpeaking: false
    });
    assert.ok(gTurn.upcomingTurn && gTurn.upcomingTurn.isRight === true);

    const gOff = GpsNav.evaluateLinearTrailGuidance({
      playerX: -15, playerY: 10, playerHeading: 0, localLine: line, turnVertices: turns,
      nowMs: 20000, lastBoundaryWarnAt: 0
    });
    assert.ok(gOff.offTrail && gOff.offTrail.distM >= 14.9);
  });

  test('recovers player position after >15s GPS dropout under tree cover (acc 15-45m) while still blocking 1s multipath spikes', () => {
    const origin = { lat: 64.14, lon: -21.92 };
    const walked50m = Geom.metersOffsetToLatLon(0, 50, origin);
    // 1-second 50m jump at acc 16m is still rejected as a multipath spike
    const spike = GpsNav.filterGpsPosition({
      lat: walked50m.lat, lon: walked50m.lon, acc: 16,
      origin, originAccuracy: 6, playerX: 0, playerY: 0, playerHeading: 0,
      lastMoveAtMs: 10000, nowMs: 11000, gateBySpeed: true
    });
    assert.equal(spike.action, 'rejected_spike', '1s 50m jump at acc 16m must still be rejected');

    // OUT-001B: A single post-dropout (>15s) 50m jump must require corroboration (needsConfirm) so an isolated
    // erroneous GPS reading cannot falsely relocate the player; a corroborating second trustworthy fix recovers cleanly.
    const firstPostGap = GpsNav.filterGpsPosition({
      lat: walked50m.lat, lon: walked50m.lon, acc: 16,
      origin, originAccuracy: 6, playerX: 0, playerY: 0, playerHeading: 0,
      lastMoveAtMs: 10000, nowMs: 35000, gateBySpeed: true
    });
    assert.equal(firstPostGap.action, 'rejected_spike', 'Uncorroborated post-dropout 50m jump must require confirmation');
    assert.equal(firstPostGap.needsConfirm, true, 'First trustworthy post-dropout fix must arm confirmation');

    const walked51m = Geom.metersOffsetToLatLon(0, 51, origin);
    const recovered = GpsNav.filterGpsPosition({
      lat: walked51m.lat, lon: walked51m.lon, acc: 16,
      origin, originAccuracy: 6, playerX: 0, playerY: 0, playerHeading: 0,
      lastMoveAtMs: 10000, nowMs: 36000, gateBySpeed: true, confirmedAfterGap: true
    });
    assert.equal(recovered.action, 'move', 'Corroborated post-dropout (>15s) 50m walk at acc 16m must recover position');
    assert.equal(recovered.isRecovery, true, 'Corroborated recovery must be tagged isRecovery=true');
    assert.ok(Math.abs(recovered.y - 51) < 1.0, 'Corroborated recovery must snap cleanly to ~51m');
  });
});

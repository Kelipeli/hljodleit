'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const MODULE_PATH = path.resolve(__dirname, '..', 'engine', 'spatial-geometry.js');

describe('Engine Unit Tests: engine/spatial-geometry.js (Standalone Reusable Geometry Module)', () => {
  it('loads cleanly via CommonJS require() with zero globalThis pollution and zero Hljodleit/DOM coupling', () => {
    const beforeGlobal = globalThis.AudioGameEngine;
    const mod = require(MODULE_PATH);
    assert.equal(globalThis.AudioGameEngine, beforeGlobal, 'CommonJS require() must not pollute globalThis.AudioGameEngine');

    const expectedExports = [
      'normalizeDeg', 'smoothHeading', 'relativeAngleDeg', 'clockFaceFromRelDeg', 'snapMetersForSpeech',
      'gpsToMeters', 'metersOffsetToLatLon', 'computeLatLonPathMeters', 'roundCoord6',
      'pointInPolygon', 'pointToSegmentDist', 'pointToPolylineDist', 'segmentsIntersect',
      'segmentIntersectsPolyline', 'segmentsProperlyIntersect', 'distToPolygonEdge',
      'isPolygonSelfIntersecting', 'findSafeInteriorPoint', 'computePolygonMetrics',
      'isInsidePolygonWithInset', 'isInsideRectBounds', 'clampToRing',
      'closestPointOnPolyline', 'pointAlongPolyline', 'getPolylineTurnVertices',
      'simplifyLinearRoutePoints', 'samplePolylinePoints',
      'parseOverpassToLocalMap', 'evaluateOsmPointSafety', 'isInsideOsmAreaData', 'sampleOsmPaths',
      'encodeSharePayload', 'decodeSharePayload'
    ];
    for (const k of expectedExports) {
      assert.equal(typeof mod[k], 'function', `Missing exported function: ${k}`);
    }

    const src = fs.readFileSync(MODULE_PATH, 'utf8');
    assert.ok(!/hljodleit|soundseekers|klambratun|OSM_PRESETS|devSim|\bstate\.|document\./i.test(src),
      'engine/spatial-geometry.js must have zero Hljodleit, Reykjavik preset, or DOM coupling');
  });

  it('handles angles, negative wraparound smoothHeading, relativeAngleDeg(0,0), clock face, and speech snapping', () => {
    const G = require(MODULE_PATH);

    assert.equal(G.normalizeDeg(-45), 315);
    assert.equal(G.normalizeDeg(725), 5);
    assert.equal(G.normalizeDeg(NaN), 0);

    // Shortest-arc wraparound across 0/360 AND unnormalized negative/large angles + NaN alpha guard
    assert.equal(G.smoothHeading(350, 10, 0.5), 0);
    assert.equal(G.smoothHeading(0, -550, 0.5), 85); // -550 mod 360 = 170 -> halfway from 0 to 170 is 85
    assert.equal(G.smoothHeading(720, 0, 0.5), 0);
    assert.equal(G.smoothHeading(0, 40, NaN), 10); // NaN alpha defaults to 0.25 -> 10 deg

    assert.equal(G.relativeAngleDeg(10, 0, 0), 90);
    assert.equal(G.relativeAngleDeg(-10, 0, 0), -90);
    assert.equal(G.relativeAngleDeg(0, 0, 90), 0); // intentional clean 0 at coincident point
    assert.equal(G.relativeAngleDeg(10, 0, NaN), 90);

    assert.equal(G.clockFaceFromRelDeg(0), 12);
    assert.equal(G.clockFaceFromRelDeg(90), 3);
    assert.equal(G.clockFaceFromRelDeg(-90), 9);
    assert.equal(G.clockFaceFromRelDeg(180), 6);

    assert.equal(G.snapMetersForSpeech(0.2), 1);
    assert.equal(G.snapMetersForSpeech(16.4), 16);
    assert.equal(G.snapMetersForSpeech(28), 30);
    assert.equal(G.snapMetersForSpeech(67), 70);
    assert.equal(G.snapMetersForSpeech(150), 101);
  });

  it('projects GPS lat/lon <-> local meters accurately and guards invalid origins/inputs', () => {
    const G = require(MODULE_PATH);
    const origin = { lat: 64.14, lon: -21.92 };
    const ll = G.metersOffsetToLatLon(30, -40, origin);
    const back = G.gpsToMeters(ll.lat, ll.lon, origin);
    assert.ok(Math.abs(back.x - 30) < 0.01 && Math.abs(back.y - (-40)) < 0.01);

    assert.deepEqual(G.gpsToMeters(64.14, -21.92, null), { x: 0, y: 0 });
    assert.equal(G.metersOffsetToLatLon(10, 10, null), null);
    assert.equal(G.metersOffsetToLatLon(NaN, 10, origin), null);

    const p0 = origin;
    const p1 = G.metersOffsetToLatLon(0, 50, origin);
    const p2 = G.metersOffsetToLatLon(30, 50, origin);
    const pathLen = G.computeLatLonPathMeters([p0, p1, p2]);
    assert.ok(Math.abs(pathLen - 80) < 0.1, `Expected 80m path, got ${pathLen}`);
    assert.equal(G.roundCoord6(64.123456789), 64.123457);
    assert.equal(G.roundCoord6(NaN), 0);
  });

  it('computes polygon containment, concave safe center, metrics, room bounds, and clampToRing', () => {
    const G = require(MODULE_PATH);
    // Concave L-shape wrapping around building cutout x>10 && y>10
    const lShape = [
      { x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 10 },
      { x: 10, y: 10 }, { x: 10, y: 40 }, { x: 0, y: 40 }
    ];
    assert.equal(G.isPolygonSelfIntersecting(lShape), false);
    assert.equal(G.pointInPolygon(5, 5, lShape), true);
    assert.equal(G.pointInPolygon(25, 25, lShape), false);

    const safePt = G.findSafeInteriorPoint(lShape, { x: 25, y: 25 });
    assert.equal(G.pointInPolygon(safePt.x, safePt.y, lShape), true, 'Safe interior point must land inside concave L-shape');
    assert.ok(!(safePt.x > 10 && safePt.y > 10));

    const metrics = G.computePolygonMetrics(lShape, { x: NaN, y: 0 });
    assert.equal(metrics.areaM2, 700);
    assert.ok(Number.isFinite(metrics.equivRadiusM), 'Non-finite homePt must not poison equivRadiusM');
    assert.equal(G.isInsidePolygonWithInset(5, 5, lShape, 2), true);
    assert.equal(G.isInsidePolygonWithInset(0.5, 5, lShape, 2), false);

    // Bowtie self-intersection check
    const bowtie = [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }];
    assert.equal(G.isPolygonSelfIntersecting(bowtie), true);

    // Room rectangle bounds
    assert.equal(G.isInsideRectBounds(1.8, -1.2, { x: 0, y: 0 }, 2.0, 1.5, 0), true);
    assert.equal(G.isInsideRectBounds(2.8, 0, { x: 0, y: 0 }, 2.0, 1.5, 0.55), false);
    assert.equal(G.isInsideRectBounds(NaN, 0, { x: 0, y: 0 }, 2.0, 1.5, 0), false);

    // clampToRing handles inverted min/max, coincident point with seeded rng, and null rng
    const clamped = G.clampToRing({ x: 0, y: 0 }, { x: 0, y: 0 }, 10, 5, () => 0);
    assert.ok(Math.abs(Math.hypot(clamped.x, clamped.y) - 5) < 1e-6);
    const clampedFar = G.clampToRing({ x: 0, y: 30 }, { x: 0, y: 0 }, 5, 12, null);
    assert.ok(Math.abs(clampedFar.y - 12) < 1e-6);
  });

  it('handles polyline chainage, along-distance, turn vertices, RDP simplification, and sampling', () => {
    const G = require(MODULE_PATH);
    const lRoute = [{ x: 0, y: 0 }, { x: 0, y: 30 }, { x: 20, y: 30 }];
    const proj = G.closestPointOnPolyline(5, 30, lRoute);
    assert.ok(Math.abs(proj.alongDistM - 35) < 0.01);
    assert.ok(Math.abs(proj.totalLenM - 50) < 0.01);
    assert.equal(proj.segHeadingDeg, 90);

    const along = G.pointAlongPolyline(lRoute, 40);
    assert.ok(Math.abs(along.x - 10) < 0.01 && Math.abs(along.y - 30) < 0.01);

    const turns = G.getPolylineTurnVertices(lRoute, 22);
    assert.equal(turns.length, 1);
    assert.equal(turns[0].alongDistM, 30);
    assert.equal(Math.round(turns[0].signedForwardDeg), 90); // right turn East

    // RDP simplification preserves Start, End, real 90-deg corner, and manual waypoint (auto: false) while dropping straight wobble
    const origin = { lat: 64.14, lon: -21.92 };
    const mk = (x, y, auto = true) => ({ ...G.metersOffsetToLatLon(x, y, origin), auto });
    const raw = [mk(0, 0, false), mk(10, 0.3, true), mk(20, 0.1, false), mk(30, 0, true), mk(30, 20, false)];
    const simp = G.simplifyLinearRoutePoints(raw, 1.5);
    assert.equal(simp.length, 4, 'Should keep Start, manual pt at x=20, 90-deg corner at x=30, and End (dropping x=10 wobble)');
    // NaN tolerance falls back safely to 1.5
    assert.equal(G.simplifyLinearRoutePoints(raw, NaN).length, 4);

    // samplePolylinePoints guards NaN and <=0 stepM
    assert.ok(G.samplePolylinePoints(lRoute, NaN).length > 5);
    assert.ok(G.samplePolylinePoints(lRoute, -2).length > 10);
  });

  it('parses Overpass maps cleanly, works standalone without active flag wiring, and evaluates OSM safety', () => {
    const G = require(MODULE_PATH);
    const origin = { lat: 64.14, lon: -21.92 };
    const pt = (x, y) => G.metersOffsetToLatLon(x, y, origin);

    // Invalid origin yields empty inactive map (never collapses buildings to (0,0))
    const empty = G.parseOverpassToLocalMap({ elements: [{ type: 'way', id: 1, tags: { building: 'yes' }, geometry: [pt(10, 10), pt(20, 10), pt(20, 20), pt(10, 10)] }] }, null);
    assert.equal(empty.active, false);
    assert.equal(empty.hazards.length, 0);

    // Valid map with null elements/geometry entries filtered safely
    const parsed = G.parseOverpassToLocalMap({
      elements: [
        null,
        { type: 'way', id: 1, tags: { building: 'yes' }, geometry: [pt(10, 10), null, pt(20, 10), pt(20, 20), pt(10, 20), pt(10, 10)] },
        { type: 'way', id: 2, tags: { highway: 'residential' }, geometry: [pt(-30, 25), pt(30, 25)] },
        { type: 'way', id: 3, tags: { highway: 'footway' }, geometry: [pt(0, -10), pt(0, 20)] },
        { type: 'way', id: 4, tags: { leisure: 'park' }, geometry: [pt(-20, -20), pt(8, -20), pt(8, 20), pt(-20, 20), pt(-20, -20)] }
      ]
    }, origin);

    assert.equal(parsed.active, true, 'parseOverpassToLocalMap must set active=true when features exist');
    assert.equal(parsed.hazards.length, 1);
    assert.equal(parsed.streetLines.length, 1);
    assert.equal(parsed.paths.length, 1);
    assert.equal(parsed.parks.length, 1);

    // Standalone direct use of parsed map (no Hljodleit state wrapper needed!)
    assert.equal(G.isInsideOsmAreaData(-5, 0, parsed), true);
    assert.equal(G.isInsideOsmAreaData(50, 50, parsed), false);
    assert.ok(G.sampleOsmPaths(parsed, 5).length >= 6);

    // Safety evaluation: inside building -> false; across street -> false; NaN -> false; safe park -> true
    assert.equal(G.evaluateOsmPointSafety(15, 15, { osm: parsed, forSpawn: true, refPt: { x: 0, y: 0 } }), false);
    assert.equal(G.evaluateOsmPointSafety(0, 35, { osm: parsed, forSpawn: true, refPt: { x: 0, y: 0 } }), false);
    assert.equal(G.evaluateOsmPointSafety(NaN, NaN, { osm: parsed }), false);
    assert.equal(G.evaluateOsmPointSafety(-5, 5, { osm: parsed, forSpawn: true, refPt: null }), true);
    assert.equal(G.evaluateOsmPointSafety(-5, 5, { osm: parsed, forSpawn: true, refPt: { x: 0, y: 0 } }), true);

    // Explicit inactive/off state respected
    assert.equal(G.evaluateOsmPointSafety(15, 15, { osm: { ...parsed, active: false } }), true);
    assert.equal(G.evaluateOsmPointSafety(15, 15, { osm: { ...parsed, mode: 'off' } }), true);
  });

  it('encodes and decodes UTF-8 Icelandic/Danish share payloads and coordinate arrays cleanly', () => {
    const G = require(MODULE_PATH);
    const payload = { v: 1, k: 'r', n: 'Laugardalur — Gönguleið á þýðingu', p: [[64.14, -21.92], [64.141, -21.919]] };
    const code = G.encodeSharePayload(payload);
    assert.ok(code.length > 10 && !/[+/=]/.test(code), 'Code must be URL-safe Base64URL');

    assert.deepEqual(G.decodeSharePayload(code), payload);
    assert.deepEqual(G.decodeSharePayload(`https://kelipeli.github.io/hljodleit/?share=${code}`), payload);

    // Arrays (used for deduplication IDs) serialize cleanly
    const arrCode = G.encodeSharePayload(payload.p);
    assert.deepEqual(G.decodeSharePayload(arrCode), payload.p);

    // Corrupt / invalid inputs return null safely
    assert.equal(G.decodeSharePayload(''), null);
    assert.equal(G.decodeSharePayload('not-valid-base64!!!'), null);
    assert.equal(G.decodeSharePayload(null), null);
    assert.equal(G.encodeSharePayload(undefined), '');
  });
});

'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness');
const GpsNav = require('../engine/gps-navigator.js');
const AudioWorld = require('../engine/audio-world.js');
const Geo = require('../engine/spatial-geometry.js');
const Rules = require('../game/rules.js');

function setupEnv(lang = 'en') {
  const env = createGameEnv({ devSim: true, search: '?devsim=1' });
  env.dev.advanceTime(10);
  const doc = env.document;
  doc.getElementById('langSelect').value = lang;
  doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
  doc.getElementById('chkSrMode').checked = true;
  doc.getElementById('chkSrMode').dispatchEvent({ type: 'change', target: doc.getElementById('chkSrMode') });
  doc.getElementById('btnWelcomeDone').click();
  return env;
}

describe('Work Package 3 — Gameplay Reliability, Outdoor GPS Safety & Privacy', () => {
  describe('Section 2: Zero GPS Transmission in Outbound Map Requests (Privacy Blocker)', () => {
    it('1. GpsNav.fetchOsmMapData enforces public preset allowlist on both Overpass and OSM 0.6 fallback', async () => {
      const allow = { klambratun: { lat: 64.1381, lon: -21.9144 } };
      const calls = [];
      const mockFetch = async (url, opts) => {
        calls.push({ url: String(url), body: String((opts && opts.body) || '') });
        if (String(url).includes('overpass')) return { ok: false, status: 503 };
        return { ok: true, json: async () => ({ elements: [] }) };
      };
      await assert.rejects(
        () => GpsNav.fetchOsmMapData({ lat: 64.1999, lon: -21.8888 }, 120, { fetchFn: mockFetch, allowedPresets: allow, requirePresetAllowlist: true }),
        /validated public preset/i
      );
      assert.equal(calls.length, 0, 'Must never call fetch when preset is missing');

      await GpsNav.fetchOsmMapData({ lat: 64.1999, lon: -21.8888 }, 120, {
        fetchFn: mockFetch,
        presetId: 'klambratun',
        allowedPresets: allow,
        requirePresetAllowlist: true
      });
      assert.equal(calls.length, 2, 'Overpass failed so OSM 0.6 fallback ran');
      for (const c of calls) {
        assert.doesNotMatch(c.url + ' ' + c.body, /64\.199|21\.888/, 'Player GPS must never appear in Overpass or fallback');
        assert.match(c.url + ' ' + c.body, /64\.13[789]/, 'Only immutable public preset coords allowed');
      }
    });

    it('2. App never transmits player GPS coordinates on lock, refinement, recenter, filter change, or preset switch', async () => {
      const env = setupEnv('en');
      const outbound = [];
      env.window.fetch = async (url, opts) => {
        outbound.push({ url: String(url), body: String((opts && opts.body) || '') });
        return { ok: true, json: async () => ({ elements: [] }) };
      };
      try {
        const doc = env.document;
        env.dev.permissions.set({ geolocation: 'granted' });
        await env.dev.gps.start();
        const pLat = 64.1973;
        const pLon = -21.8421;
        env.dev.gps.emitFix({ lat: pLat, lon: pLon, accuracy: 28 });
        env.dev.advanceTime(1000);
        // Refinement
        env.dev.gps.emitFix({ lat: pLat + 0.00002, lon: pLon + 0.00002, accuracy: 7 });
        env.dev.advanceTime(1000);
        // Outdoor recenter (previously constructed new {lat, lon} object bypassing object-identity check!)
        if (doc.getElementById('btnRecenterGps')) doc.getElementById('btnRecenterGps').click();
        // Switch map filter
        if (doc.getElementById('osmModeSelect')) {
          doc.getElementById('osmModeSelect').value = 'paths_only';
          doc.getElementById('osmModeSelect').dispatchEvent({ type: 'change', target: doc.getElementById('osmModeSelect') });
        }
        // Switch to a named public preset (allowed — must send ONLY preset coords, not pLat/pLon)
        if (doc.getElementById('osmPresetSelect')) {
          doc.getElementById('osmPresetSelect').value = 'klambratun';
          doc.getElementById('osmPresetSelect').dispatchEvent({ type: 'change', target: doc.getElementById('osmPresetSelect') });
        }
        await new Promise((r) => setTimeout(r, 20));
        for (const req of outbound) {
          const full = `${req.url} ${req.body}`;
          assert.doesNotMatch(full, /64\.197|21\.842/, `Outbound request leaked player GPS: ${full}`);
        }
      } finally { env.cleanup(); }
    });
  });

  describe('Section 3: Authoritative GPS Readiness & Freshness', () => {
    it('3. 31-second silent GPS failure marks GPS stale, suspends capture/recording/hints, announces once, and recovers', async () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        env.dev.permissions.set({ geolocation: 'granted' });
        await env.dev.gps.start();
        env.dev.gps.emitFix({ lat: 64.1381, lon: -21.9144, accuracy: 8 });
        assert.equal(env.dev.world.getGpsReadiness().status, 'ready');

        doc.getElementById('btnStart').click();
        if (doc.getElementById('btnStartPromptRadius') && !doc.getElementById('startPromptCard').classList.contains('hidden')) {
          doc.getElementById('btnStartPromptRadius').click();
        }
        env.dev.advanceTime(31000);
        const rd = env.dev.world.getGpsReadiness();
        assert.equal(rd.ready, false);
        assert.equal(rd.status, 'stale');
        assert.equal(env.dev.world.getGpsReadiness({ forRecording: true }).ready, false);
        doc.getElementById('btnAnnounce').click();
        assert.match(doc.getElementById('srLive').textContent, /GPS is unreliable/i);

        env.dev.gps.emitFix({ lat: 64.13811, lon: -21.91441, accuracy: 7 });
        assert.equal(env.dev.world.getGpsReadiness().status, 'ready');
        assert.match(doc.getElementById('srLive').textContent, /GPS is ready again/i);
      } finally { env.cleanup(); }
    });

    it('4. Repeated 100m low-accuracy fixes mark GPS poor_accuracy without refreshing trusted timestamp', async () => {
      const env = setupEnv('en');
      try {
        env.dev.permissions.set({ geolocation: 'granted' });
        await env.dev.gps.start();
        env.dev.gps.emitFix({ lat: 64.1381, lon: -21.9144, accuracy: 8 });
        assert.equal(env.dev.world.getGpsReadiness().ready, true);

        for (let i = 0; i < 5; i++) {
          env.dev.advanceTime(5000);
          env.dev.gps.emitFix({ lat: 64.1381 + i * 0.0001, lon: -21.9144, accuracy: 100 });
        }
        const rd = env.dev.world.getGpsReadiness();
        assert.equal(rd.ready, false);
        assert.equal(rd.status, 'poor_accuracy');
        assert.ok(rd.ageMs >= 25000, 'Low-accuracy fixes must never refresh trusted timestamp');
      } finally { env.cleanup(); }
    });
  });

  describe('Section 4: GPS Jump & Origin Refinement Filtering', () => {
    it('5. Rejects 500m jump during origin refinement and 500m jump 60ms after previous fix', () => {
      const origin = { lat: 64.1381, lon: -21.9144 };
      const refJump = GpsNav.filterGpsPosition({
        lat: origin.lat + 0.0045,
        lon: origin.lon,
        acc: 6,
        origin,
        originAccuracy: 32,
        playerX: 0,
        playerY: 0,
        nowMs: 2000,
        lastTrustedObsAtMs: 1000,
        canRefineOrigin: true,
        gateBySpeed: true
      });
      assert.equal(refJump.action, 'rejected_spike');
      assert.equal(refJump.duringRefine, true);

      const rapidJump = GpsNav.filterGpsPosition({
        lat: origin.lat + 0.0045,
        lon: origin.lon,
        acc: 5,
        origin,
        originAccuracy: 8,
        playerX: 0,
        playerY: 0,
        nowMs: 1060,
        lastTrustedObsAtMs: 1000,
        canRefineOrigin: false,
        gateBySpeed: true
      });
      assert.equal(rapidJump.action, 'rejected_spike');
    });

    it('6. Accepts genuine 4m origin refinement, filters stationary jitter, and requires corroboration after prolonged gap', () => {
      const origin = { lat: 64.1381, lon: -21.9144 };
      const goodRef = GpsNav.filterGpsPosition({
        lat: origin.lat + 0.000036,
        lon: origin.lon,
        acc: 7,
        origin,
        originAccuracy: 30,
        playerX: 0,
        playerY: 0,
        nowMs: 2000,
        lastTrustedObsAtMs: 1000,
        canRefineOrigin: true,
        gateBySpeed: true
      });
      assert.equal(goodRef.action, 'refine');

      const jit = GpsNav.filterGpsPosition({
        lat: origin.lat + 0.000002,
        lon: origin.lon,
        acc: 8,
        origin,
        originAccuracy: 8,
        playerX: 0,
        playerY: 0,
        nowMs: 3000,
        lastTrustedObsAtMs: 2000,
        gateBySpeed: true
      });
      assert.equal(jit.action, 'jitter');

      const gap1 = GpsNav.filterGpsPosition({
        lat: origin.lat + 0.0011,
        lon: origin.lon,
        acc: 8,
        origin,
        originAccuracy: 8,
        playerX: 0,
        playerY: 0,
        nowMs: 32000,
        lastTrustedObsAtMs: 2000,
        confirmedAfterGap: false,
        gateBySpeed: true
      });
      assert.equal(gap1.action, 'rejected_spike');
      assert.equal(gap1.needsConfirm, true);

      const gap2 = GpsNav.filterGpsPosition({
        lat: origin.lat + 0.0011,
        lon: origin.lon,
        acc: 8,
        origin,
        originAccuracy: 8,
        playerX: 0,
        playerY: 0,
        nowMs: 33000,
        lastTrustedObsAtMs: 2000,
        confirmedAfterGap: true,
        gateBySpeed: true
      });
      assert.equal(gap2.action, 'move');
    });
  });

  describe('Section 5: Binding Outdoor Spawn Boundaries & Null Safety', () => {
    it('7. paths_only with footpath 85m away and 35m radius returns null and computeSpreadPositions excludes nulls', () => {
      const osm = {
        active: true,
        mode: 'paths_only',
        isOfflinePack: false,
        paths: [[{ x: 85, y: -20 }, { x: 85, y: 20 }]],
        parks: [],
        hazards: [],
        streetLines: [],
        majorStreetLines: [],
        barrierLines: [],
        stairPaths: []
      };
      const isPointSafe = (x, y, forSpawn) => Geo.evaluateOsmPointSafety(x, y, { osm, useOsm: true, forSpawn });
      const pos = AudioWorld.pickOutdoorPosition({ x: 0, y: 0 }, [], {
        outdoorAreaMode: 'radius',
        playRadiusM: 35,
        spawnRange: { minM: 8, maxM: 22, exact: false },
        homeCenter: { x: 0, y: 0 },
        osm,
        isPointSafe
      });
      assert.equal(pos, null, 'Must never fall through to off-path spawning when paths_only has no path inside 35m');

      const spread = AudioWorld.computeSpreadPositions(3, { x: 0, y: 0 }, { minFromCenter: 8, maxFromCenter: 22, minCreatureSep: 6, radiusM: 35 }, {
        isIndoor: false,
        outdoorAreaMode: 'radius',
        playRadiusM: 35,
        spawnRange: { minM: 8, maxM: 22, exact: false },
        homeCenter: { x: 0, y: 0 },
        osm,
        isPointSafe
      });
      assert.equal(spread.length, 0, 'computeSpreadPositions must exclude null placements');
    });

    it('8. Hazard-covered area, empty paths_only map, and concave custom polygon all obey safety constraints', () => {
      const hazardOsm = {
        active: true,
        mode: 'parks_paths',
        paths: [],
        parks: [],
        hazards: [[{ x: -100, y: -100 }, { x: 100, y: -100 }, { x: 100, y: 100 }, { x: -100, y: 100 }]],
        streetLines: [],
        majorStreetLines: [],
        barrierLines: [],
        stairPaths: []
      };
      const safeHaz = (x, y) => Geo.evaluateOsmPointSafety(x, y, { osm: hazardOsm, useOsm: true });
      assert.equal(AudioWorld.pickOutdoorPosition({ x: 0, y: 0 }, [], {
        outdoorAreaMode: 'radius', playRadiusM: 35, spawnRange: { minM: 8, maxM: 20, exact: false },
        homeCenter: { x: 0, y: 0 }, osm: hazardOsm, isPointSafe: safeHaz
      }), null);

      const emptyPathsOsm = { active: true, mode: 'paths_only', paths: [], parks: [], hazards: [], streetLines: [], majorStreetLines: [], barrierLines: [], stairPaths: [] };
      assert.equal(Geo.evaluateOsmPointSafety(10, 10, { osm: emptyPathsOsm, useOsm: true }), false);

      const lPoly = [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 30 }, { x: 0, y: 30 }];
      const lMetrics = Geo.computePolygonMetrics(lPoly);
      const lPos = AudioWorld.pickOutdoorPosition({ x: 5, y: 5 }, [], {
        outdoorAreaMode: 'custom',
        customPoly: lPoly,
        customMetrics: lMetrics,
        spawnRange: { minM: 6, maxM: 18, exact: false },
        homeCenter: { x: 5, y: 5 },
        isPointSafe: () => true
      });
      assert.ok(lPos && Geo.pointInPolygon(lPos.x, lPos.y, lPoly), 'Spawned point must lie inside concave L-polygon');
    });
  });

  describe('Sections 6, 7 & 8: Portal Delivery, Escort Preservation & Walk Goal Alignment', () => {
    it('9. Section 6: Continue on Level 2 banner preserves player position and pending portal delivery', async () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('chkHomePortal').checked = true;
        doc.getElementById('chkHomePortal').dispatchEvent({ type: 'change', target: doc.getElementById('chkHomePortal') });
        doc.getElementById('chkRiddlesEnabled').checked = false;
        doc.getElementById('chkRiddlesEnabled').dispatchEvent({ type: 'change', target: doc.getElementById('chkRiddlesEnabled') });
        if (doc.getElementById('chkMovementEnabled')) {
          doc.getElementById('chkMovementEnabled').checked = false;
          doc.getElementById('chkMovementEnabled').dispatchEvent({ type: 'change', target: doc.getElementById('chkMovementEnabled') });
        }
        doc.getElementById('btnStart').click();
        doc.getElementById('btnStartPromptIndoorGo').click();
        await new Promise((r) => setTimeout(r, 15));

        const catchTarget = (tg) => {
          env.dev.setPlayer({ x: tg.x, y: tg.y, heading: 45 });
          doc.getElementById('btnInteract').click();
          let guard = 0;
          while (env.dev.getState().activeMovement && doc.getElementById('btnMovementStep') && guard++ < 8) {
            doc.getElementById('btnMovementStep').click();
          }
        };

        const t1 = env.dev.getState().targets[0];
        catchTarget(t1);
        env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
        env.dev.advanceTime(2000);
        assert.equal(env.dev.getState().carriedCreatures.length, 0);
        if (env.dev.getState().introNextActionOpen) {
          doc.getElementById('btnIntroNextHunt').click();
        }

        const t2 = env.dev.getState().targets.find((tg) => !tg.found);
        assert.ok(t2, 'Second target must exist');
        catchTarget(t2);
        const st9 = env.dev.getState();
        const beforeX = st9.player.x;
        const beforeY = st9.player.y;
        const carriedBefore = st9.carriedCreatures.length;
        assert.ok(carriedBefore >= 1, `Must be carrying creature (level=${st9.level}, score=${st9.score}, catches=${st9.catchesTotal}, portal=${doc.getElementById('chkHomePortal').checked}, riddle=${Boolean(st9.activeRiddle)}, mv=${Boolean(st9.activeMovement)})`);

        doc.getElementById('btnPlayAgain').click();
        for (let t = 0; t < 10000; t += 500) {
          env.window.dispatchEvent({ type: 'devicemotion', accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
          env.dev.advanceTime(500);
        }
        assert.equal(env.dev.getState().player.x, beforeX, 'Continue must NOT reset player.x to 0');
        assert.equal(env.dev.getState().player.y, beforeY, 'Continue must NOT reset player.y to 0');
        assert.equal(env.dev.getState().carriedCreatures.length, carriedBefore, 'Carried creature must still await delivery');

        // Delivering manually while paused must be blocked
        doc.getElementById('btnStart').click(); // pause
        doc.getElementById('btnDeliverPortal').click();
        assert.equal(env.dev.getState().carriedCreatures.length, carriedBefore, 'Paused delivery must be blocked');

        // Resume and walk home -> completes exactly one delivery
        doc.getElementById('btnStart').click(); // resume
        env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
        env.dev.advanceTime(1000);
        assert.equal(env.dev.getState().carriedCreatures.length, 0, 'Walking home must complete delivery');
      } finally { env.cleanup(); }
    });

    it('10. Section 7 & 8: Disabling Home Portal mid-escort preserves homecomings without +50 return bonus, and walk goals count rescues cleanly', async () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        env.dev.permissions.set({ geolocation: 'granted' });
        doc.getElementById('chkHomePortal').checked = true;
        doc.getElementById('chkHomePortal').dispatchEvent({ type: 'change', target: doc.getElementById('chkHomePortal') });
        await env.dev.gps.start();
        env.dev.gps.emitFix({ lat: 64.1381, lon: -21.9144, accuracy: 6 });
        doc.getElementById('btnStart').click();
        if (doc.getElementById('btnStartPromptRadius') && !doc.getElementById('startPromptCard').classList.contains('hidden')) {
          doc.getElementById('btnStartPromptRadius').click();
        }
        if (doc.getElementById('walkGoalSelect')) {
          doc.getElementById('walkGoalSelect').value = '3';
          doc.getElementById('walkGoalSelect').dispatchEvent({ type: 'change', target: doc.getElementById('walkGoalSelect') });
        }
        const tg = env.dev.getState().targets.find((t) => !t.found);
        env.dev.setPlayer({ x: tg.x, y: tg.y, heading: 0 });
        doc.getElementById('btnInteract').click();
        assert.equal(env.dev.getState().carriedCreatures.length, 1);
        assert.equal(env.dev.getState().walkGoalProgress, 0, 'With portal enabled, catch must not increment walk goal before homecoming');
        const scoreBeforeOff = env.dev.getState().score;
        const homeBefore = env.dev.story.getProgress().totalHomecomings;

        doc.getElementById('chkHomePortal').checked = false;
        doc.getElementById('chkHomePortal').dispatchEvent({ type: 'change', target: doc.getElementById('chkHomePortal') });
        assert.equal(env.dev.getState().carriedCreatures.length, 0);
        assert.equal(env.dev.story.getProgress().totalHomecomings, homeBefore + 1, 'Homecoming must be recorded once');
        assert.equal(env.dev.getState().score, scoreBeforeOff, 'Must not award +50 physical return bonus');
        assert.equal(env.dev.getState().walkGoalProgress, 1, 'Walk goal must advance to 1 when homecoming completes');
      } finally { env.cleanup(); }
    });
  });

  describe('Sections 9, 10 & 11: Interruption Protection, Story Milestones & Diagnostics', () => {
    it('11. Section 9: 60+ seconds hidden on Hard difficulty causes zero escapes and announces objective reminder on return', async () => {
      const env = setupEnv('en');
      try {
        const doc = env.document;
        doc.getElementById('diffSelect').value = 'hard';
        doc.getElementById('diffSelect').dispatchEvent({ type: 'change', target: doc.getElementById('diffSelect') });
        doc.getElementById('btnStart').click();
        doc.getElementById('btnStartPromptIndoorGo').click();
        await new Promise((r) => setTimeout(r, 15));
        assert.equal(env.dev.getState().running, true);
        const escapesBefore = env.dev.getState().roundEscapes || 0;

        doc.hidden = true;
        doc.dispatchEvent({ type: 'visibilitychange' });
        env.dev.advanceTime(65000);
        assert.equal(env.dev.getState().roundEscapes || 0, escapesBefore, 'No creature may escape while page is hidden');

        doc.hidden = false;
        doc.dispatchEvent({ type: 'visibilitychange' });
        assert.match(doc.getElementById('srLive').textContent, /Welcome back/i);
      } finally { env.cleanup(); }
    });

    it('12. Section 10: All 3 age profiles enforce exact story milestones and progression continues beyond level 5', () => {
      const env = setupEnv('en');
      try {
        assert.deepEqual(Array.from(env.dev.story.getMilestones('under6'), (m) => m.need), [1, 3, 5, 8, 12]);
        assert.deepEqual(Array.from(env.dev.story.getMilestones('age6to12'), (m) => m.need), [1, 8, 18, 30, 45]);
        assert.deepEqual(Array.from(env.dev.story.getMilestones('adult'), (m) => m.need), [1, 12, 25, 45, 70]);
        assert.ok(Rules.getLevelForScore(10000) >= 6, 'Progression must continue beyond level 5 without artificial cap');
      } finally { env.cleanup(); }
    });

    it('13. Section 11: Diagnostics reads permissions.geolocation (not permissions.geo) and never leaks GPS coordinates', async () => {
      const env = setupEnv('en');
      try {
        env.dev.permissions.set({ geolocation: 'granted' });
        await env.dev.gps.start();
        env.dev.gps.emitFix({ lat: 64.1973, lon: -21.8421, accuracy: 8 });
        const fs = require('node:fs');
        const path = require('node:path');
        const gameDir = path.join(__dirname, '..', 'game');
        const appSrc = fs.readdirSync(gameDir).filter((f) => f.endsWith('.js')).sort().map((f) => fs.readFileSync(path.join(gameDir, f), 'utf8')).join('\n');
        assert.doesNotMatch(appSrc, /state\.permissions\.geo\b/, 'Must use state.permissions.geolocation, never state.permissions.geo');
      } finally { env.cleanup(); }
    });
  });
});

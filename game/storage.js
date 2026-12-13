(function (root) {
  'use strict';

  var geom = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('../engine/spatial-geometry.js')
    : (root && root.AudioGameEngine && root.AudioGameEngine.SpatialGeometry);

  var computeLatLonPathMeters = (geom && typeof geom.computeLatLonPathMeters === 'function')
    ? geom.computeLatLonPathMeters
    : function () { return 0; };

  var KEYS = {
    COLLECTION: 'soundseekers_collection_v1',
    ROUTES: 'soundseekers_routes_v1',
    CUSTOM_ZONES: 'soundseekers_custom_zones_v1',
    LINEAR_ROUTES: 'soundseekers_linear_routes_v1',
    INDOOR_ROOMS: 'soundseekers_indoor_rooms_v1',
    PREFS: 'soundseekers_prefs_v1',
    SCORE: 'soundseekers_score_v1',
    OSM_CACHE: 'soundseekers_osm_cache_v1',
    USED_RIDDLES: 'soundseekers_used_riddles_v1',
    USED_MOVEMENT: 'soundseekers_used_movement_v1',
    PRACTICE_PROGRESS: 'soundseekers_practice_progress_v1'
  };

  var PREFS_SCHEMA_VERSION = 3;

  function createStorage(storageObj) {
    var store = null;
    var blocked = false;
    if (storageObj) {
      store = storageObj;
    } else {
      try {
        if (typeof localStorage !== 'undefined' && localStorage) store = localStorage;
      } catch (_) {
        blocked = true;
        store = null;
      }
    }
    var memFallback = {};
    if (!store) {
      store = {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(memFallback, k) ? memFallback[k] : null; },
        setItem: function (k, v) { memFallback[k] = String(v); },
        removeItem: function (k) { delete memFallback[k]; }
      };
    }

    function safeGet(key, fallbackStr) {
      if (!store || typeof store.getItem !== 'function') return fallbackStr;
      try {
        var val = store.getItem(key);
        return val === null || val === undefined ? fallbackStr : val;
      } catch (_) {
        return fallbackStr;
      }
    }

    function safeSet(key, valObj) {
      if (!store || typeof store.setItem !== 'function') return false;
      var payload;
      try {
        payload = JSON.stringify(valObj);
      } catch (_) {
        return false;
      }
      try {
        store.setItem(key, payload);
        return true;
      } catch (_) {
        // Evict regenerable OSM map cache and retry once on QuotaExceededError so player progress still saves
        if (key !== 'soundseekers_osm_cache_v1' && typeof store.removeItem === 'function') {
          try {
            store.removeItem('soundseekers_osm_cache_v1');
            store.setItem(key, payload);
            return true;
          } catch (__) {}
        }
        return false;
      }
    }

    function loadUsedIdMap(key) {
      try {
        var raw = JSON.parse(safeGet(key, 'null'));
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
          var clean = {};
          var entries = Object.entries(raw);
          for (var i = 0; i < entries.length; i++) {
            var k = entries[i][0];
            var v = entries[i][1];
            if (Array.isArray(v)) {
              clean[k] = v.filter(function (x) { return typeof x === 'string'; }).slice(-120);
            }
          }
          return clean;
        }
      } catch (_) {}
      return {};
    }

    function saveUsedIdMap(key, mapObj) {
      return safeSet(key, mapObj || {});
    }

    function loadScoreRecord() {
      try {
        var rec = JSON.parse(safeGet(KEYS.SCORE, 'null'));
        if (rec && typeof rec === 'object' && !Array.isArray(rec)) {
          var bestScore = (typeof rec.bestScore === 'number' && Number.isFinite(rec.bestScore) && rec.bestScore >= 0)
            ? Math.floor(rec.bestScore)
            : 0;
          var bestLevel = (typeof rec.bestLevel === 'number' && Number.isFinite(rec.bestLevel) && rec.bestLevel >= 1)
            ? Math.min(6, Math.floor(rec.bestLevel))
            : 1;
          var starTokens = (typeof rec.starTokens === 'number' && Number.isFinite(rec.starTokens) && rec.starTokens >= 0)
            ? Math.floor(rec.starTokens)
            : 0;
          return { bestScore: bestScore, bestLevel: bestLevel, starTokens: starTokens };
        }
      } catch (_) {}
      return { bestScore: 0, bestLevel: 1, starTokens: 0 };
    }

    function saveScoreRecord(score, level, starTokens, opts) {
      var rec = loadScoreRecord();
      var safeScore = (typeof score === 'number' && Number.isFinite(score) && score >= 0) ? Math.floor(score) : 0;
      var safeLevel = (typeof level === 'number' && Number.isFinite(level) && level >= 1) ? Math.min(6, Math.floor(level)) : 1;
      var safeStars = (typeof starTokens === 'number' && Number.isFinite(starTokens) && starTokens >= 0) ? Math.floor(starTokens) : 0;
      rec.bestScore = Math.max(rec.bestScore || 0, safeScore);
      rec.bestLevel = Math.max(rec.bestLevel || 1, safeLevel);
      rec.starTokens = (opts && opts.resetStars) ? safeStars : Math.max(rec.starTokens || 0, safeStars);
      safeSet(KEYS.SCORE, rec);
      return rec;
    }

    function loadPrefsRaw() {
      try {
        var p = JSON.parse(safeGet(KEYS.PREFS, 'null'));
        return (p && typeof p === 'object' && !Array.isArray(p)) ? p : null;
      } catch (_) {
        return null;
      }
    }

    function savePrefsRaw(payload) {
      return safeSet(KEYS.PREFS, payload);
    }

    function loadCollection() {
      try {
        var parsed = JSON.parse(safeGet(KEYS.COLLECTION, '{"counts":{},"total":0,"portalDelivered":0}'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return { counts: {}, total: 0, portalDelivered: 0 };
        }
        var rawCounts = (parsed.counts && typeof parsed.counts === 'object' && !Array.isArray(parsed.counts)) ? parsed.counts : {};
        var counts = {};
        var entries = Object.entries(rawCounts);
        var countSum = 0;
        for (var i = 0; i < entries.length; i++) {
          var k = entries[i][0];
          var v = entries[i][1];
          if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
            counts[k] = Math.floor(v);
            countSum += counts[k];
          }
        }
        var total = (typeof parsed.total === 'number' && Number.isFinite(parsed.total) && parsed.total >= 0)
          ? Math.floor(parsed.total)
          : countSum;
        var portalDelivered = (typeof parsed.portalDelivered === 'number' && Number.isFinite(parsed.portalDelivered) && parsed.portalDelivered >= 0)
          ? Math.floor(parsed.portalDelivered)
          : 0;
        return { counts: counts, total: total, portalDelivered: portalDelivered };
      } catch (_) {
        return { counts: {}, total: 0, portalDelivered: 0 };
      }
    }

    function recordDiscovery(creatureId) {
      var col = loadCollection();
      col.counts[creatureId] = (col.counts[creatureId] || 0) + 1;
      col.total = (col.total || 0) + 1;
      safeSet(KEYS.COLLECTION, col);
      return col;
    }

    function recordPortalDelivery(count) {
      var col = loadCollection();
      var n = count === undefined ? 1 : count;
      col.portalDelivered = (col.portalDelivered || 0) + Math.max(0, Math.floor(n));
      safeSet(KEYS.COLLECTION, col);
      return col;
    }

    function loadSavedRoutes() {
      try {
        var parsed = JSON.parse(safeGet(KEYS.ROUTES, '[]'));
        if (!Array.isArray(parsed)) return [];
        return parsed
          .filter(function (rt) { return rt && typeof rt === 'object' && !Array.isArray(rt) && Array.isArray(rt.targets); })
          .map(function (rt, idx) {
            return Object.assign({}, rt, {
              name: String(rt.name || ('#' + (idx + 1))),
              radius: (typeof rt.radius === 'number' && Number.isFinite(rt.radius)) ? Math.min(250, Math.max(2, rt.radius)) : 35,
              targets: rt.targets.filter(function (pt) {
                return pt && typeof pt.x === 'number' && Number.isFinite(pt.x) && typeof pt.y === 'number' && Number.isFinite(pt.y);
              })
            });
          });
      } catch (_) {
        return [];
      }
    }

    function saveRoutesList(list, maxCount) {
      var cap = typeof maxCount === 'number' && maxCount > 0 ? maxCount : 8;
      return safeSet(KEYS.ROUTES, (Array.isArray(list) ? list : []).slice(0, cap));
    }

    function loadSavedCustomZones(defaultNameFn) {
      var mkName = typeof defaultNameFn === 'function' ? defaultNameFn : function (n) { return 'Zone ' + n; };
      try {
        var parsed = JSON.parse(safeGet(KEYS.CUSTOM_ZONES, '[]'));
        if (!Array.isArray(parsed)) return [];
        return parsed
          .filter(function (z) {
            return z && typeof z === 'object' && Array.isArray(z.corners) && z.corners.length >= 3 &&
              z.home && Number.isFinite(z.home.lat) && Number.isFinite(z.home.lon);
          })
          .map(function (z, idx) {
            return {
              id: String(z.id || ('cz-' + idx)),
              name: String(z.name || mkName(idx + 1)),
              corners: z.corners
                .filter(function (c) { return c && Number.isFinite(c.lat) && Number.isFinite(c.lon); })
                .map(function (c) { return { lat: c.lat, lon: c.lon }; }),
              home: { lat: z.home.lat, lon: z.home.lon },
              homeMode: z.homeMode === 'here' ? 'here' : 'center',
              widthM: Number.isFinite(z.widthM) ? Math.round(z.widthM) : 20,
              heightM: Number.isFinite(z.heightM) ? Math.round(z.heightM) : 20,
              areaM2: Number.isFinite(z.areaM2) ? Math.round(z.areaM2) : 400
            };
          })
          .filter(function (z) { return z.corners.length >= 3; })
          .slice(0, 12);
      } catch (_) {
        return [];
      }
    }

    function saveCustomZoneRecord(zone, defaultNameFn) {
      var zones = loadSavedCustomZones(defaultNameFn).filter(function (z) { return z.id !== zone.id; });
      zones.unshift(zone);
      return safeSet(KEYS.CUSTOM_ZONES, zones.slice(0, 12));
    }

    function deleteCustomZoneRecord(id, defaultNameFn) {
      var zones = loadSavedCustomZones(defaultNameFn).filter(function (z) { return z.id !== id; });
      return safeSet(KEYS.CUSTOM_ZONES, zones);
    }

    function loadSavedLinearRoutes(defaultNameFn) {
      var mkName = typeof defaultNameFn === 'function' ? defaultNameFn : function (n) { return 'Route ' + n; };
      try {
        var parsed = JSON.parse(safeGet(KEYS.LINEAR_ROUTES, '[]'));
        if (!Array.isArray(parsed)) return [];
        return parsed
          .filter(function (rt) { return rt && typeof rt === 'object' && Array.isArray(rt.points) && rt.points.length >= 2; })
          .map(function (rt, idx) {
            var points = rt.points
              .filter(function (p) { return p && Number.isFinite(p.lat) && Number.isFinite(p.lon); })
              .map(function (p) { return { lat: p.lat, lon: p.lon }; });
            var ang = Number(rt.turnAngleDeg);
            return {
              id: String(rt.id || ('lr-' + idx)),
              name: String(rt.name || mkName(idx + 1)),
              points: points,
              turnAngleDeg: (ang === 25 || ang === 45 || ang === 90) ? ang : 25,
              lengthM: Number.isFinite(rt.lengthM) ? Math.round(rt.lengthM) : Math.round(computeLatLonPathMeters(points))
            };
          })
          .filter(function (rt) { return rt.points.length >= 2; })
          .slice(0, 12);
      } catch (_) {
        return [];
      }
    }

    function saveLinearRouteRecord(route, defaultNameFn) {
      var list = loadSavedLinearRoutes(defaultNameFn).filter(function (r) { return r.id !== route.id; });
      list.unshift(route);
      return safeSet(KEYS.LINEAR_ROUTES, list.slice(0, 12));
    }

    function deleteLinearRouteRecord(id, defaultNameFn) {
      var list = loadSavedLinearRoutes(defaultNameFn).filter(function (r) { return r.id !== id; });
      return safeSet(KEYS.LINEAR_ROUTES, list);
    }

    function loadSavedIndoorRooms(defaultNameFn) {
      var mkName = typeof defaultNameFn === 'function' ? defaultNameFn : function (n) { return 'Room ' + n; };
      try {
        var parsed = JSON.parse(safeGet(KEYS.INDOOR_ROOMS, '[]'));
        if (!Array.isArray(parsed)) return [];
        return parsed
          .filter(function (r) {
            return r && typeof r === 'object' &&
              Number.isFinite(r.widthM) && r.widthM >= 1.5 && r.widthM <= 25 &&
              Number.isFinite(r.lengthM) && r.lengthM >= 1.5 && r.lengthM <= 25;
          })
          .map(function (r, idx) {
            return {
              id: String(r.id || ('room-' + idx)),
              name: String(r.name || mkName(idx + 1)).trim() || mkName(idx + 1),
              widthM: Math.round(r.widthM * 10) / 10,
              lengthM: Math.round(r.lengthM * 10) / 10
            };
          })
          .slice(0, 8);
      } catch (_) {
        return [];
      }
    }

    function saveIndoorRoomRecord(room, defaultNameFn) {
      if (!room || !Number.isFinite(room.widthM) || !Number.isFinite(room.lengthM)) return false;
      var list = loadSavedIndoorRooms(defaultNameFn).filter(function (r) { return r.id !== room.id; });
      list.unshift({
        id: String(room.id || ('room-' + Date.now())),
        name: String(room.name || '').trim() || (typeof defaultNameFn === 'function' ? defaultNameFn(list.length + 1) : ('Room ' + (list.length + 1))),
        widthM: Math.min(25, Math.max(1.5, Math.round(room.widthM * 10) / 10)),
        lengthM: Math.min(25, Math.max(1.5, Math.round(room.lengthM * 10) / 10))
      });
      return safeSet(KEYS.INDOOR_ROOMS, list.slice(0, 8));
    }

    function deleteIndoorRoomRecord(id, defaultNameFn) {
      var list = loadSavedIndoorRooms(defaultNameFn).filter(function (r) { return r.id !== id; });
      return safeSet(KEYS.INDOOR_ROOMS, list);
    }

    function loadPracticeProgress() {
      try {
        var parsed = JSON.parse(safeGet(KEYS.PRACTICE_PROGRESS, '{}'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        var clean = {};
        Object.keys(parsed).forEach(function (k) {
          var v = parsed[k];
          if (!v || typeof v !== 'object') return;
          clean[String(k).slice(0, 40)] = {
            attempts: Math.max(0, Math.floor(Number(v.attempts) || 0)),
            completed: Math.max(0, Math.floor(Number(v.completed) || 0)),
            hintsUsed: Math.max(0, Math.floor(Number(v.hintsUsed) || 0)),
            lastDifficulty: ['learn', 'practise', 'challenge'].includes(v.lastDifficulty) ? v.lastDifficulty : 'learn',
            bestAngleErrDeg: Number.isFinite(v.bestAngleErrDeg) ? Math.max(0, Math.round(v.bestAngleErrDeg)) : null,
            lastSteps: Number.isFinite(v.lastSteps) ? Math.max(0, Math.floor(v.lastSteps)) : null,
            retryFlag: Boolean(v.retryFlag)
          };
        });
        return clean;
      } catch (_) {
        return {};
      }
    }

    function recordPracticeResult(skillId, result) {
      if (!skillId) return false;
      var id = String(skillId).slice(0, 40);
      var map = loadPracticeProgress();
      var prev = map[id] || {
        attempts: 0,
        completed: 0,
        hintsUsed: 0,
        lastDifficulty: 'learn',
        bestAngleErrDeg: null,
        lastSteps: null,
        retryFlag: false
      };
      var r = (result && typeof result === 'object') ? result : {};
      prev.attempts += 1;
      if (r.completed) prev.completed += 1;
      prev.hintsUsed += Math.max(0, Math.floor(Number(r.hintsUsed) || 0));
      if (['learn', 'practise', 'challenge'].includes(r.difficulty)) prev.lastDifficulty = r.difficulty;
      if (Number.isFinite(r.angleErrDeg)) {
        var err = Math.max(0, Math.round(r.angleErrDeg));
        prev.bestAngleErrDeg = (prev.bestAngleErrDeg === null) ? err : Math.min(prev.bestAngleErrDeg, err);
      }
      if (Number.isFinite(r.steps)) {
        prev.lastSteps = Math.max(0, Math.floor(r.steps));
      }
      if (typeof r.retryFlag === 'boolean') prev.retryFlag = r.retryFlag;
      map[id] = prev;
      return safeSet(KEYS.PRACTICE_PROGRESS, map);
    }

    function clearPracticeProgress() {
      return safeSet(KEYS.PRACTICE_PROGRESS, {});
    }

    return {
      KEYS: KEYS,
      PREFS_SCHEMA_VERSION: PREFS_SCHEMA_VERSION,
      isBlocked: function () { return blocked; },
      rawStore: store,
      loadUsedMovementIds: function () { return loadUsedIdMap(KEYS.USED_MOVEMENT); },
      saveUsedMovementIds: function (m) { return saveUsedIdMap(KEYS.USED_MOVEMENT, m); },
      loadUsedRiddleKeys: function () { return loadUsedIdMap(KEYS.USED_RIDDLES); },
      saveUsedRiddleKeys: function (m) { return saveUsedIdMap(KEYS.USED_RIDDLES, m); },
      loadScoreRecord: loadScoreRecord,
      saveScoreRecord: saveScoreRecord,
      loadPrefsRaw: loadPrefsRaw,
      savePrefsRaw: savePrefsRaw,
      loadCollection: loadCollection,
      recordDiscovery: recordDiscovery,
      recordPortalDelivery: recordPortalDelivery,
      loadSavedRoutes: loadSavedRoutes,
      saveRoutesList: saveRoutesList,
      loadSavedCustomZones: loadSavedCustomZones,
      saveCustomZoneRecord: saveCustomZoneRecord,
      deleteCustomZoneRecord: deleteCustomZoneRecord,
      loadSavedLinearRoutes: loadSavedLinearRoutes,
      saveLinearRouteRecord: saveLinearRouteRecord,
      deleteLinearRouteRecord: deleteLinearRouteRecord,
      loadSavedIndoorRooms: loadSavedIndoorRooms,
      saveIndoorRoomRecord: saveIndoorRoomRecord,
      deleteIndoorRoomRecord: deleteIndoorRoomRecord,
      loadPracticeProgress: loadPracticeProgress,
      recordPracticeResult: recordPracticeResult,
      clearPracticeProgress: clearPracticeProgress
    };
  }

  var api = {
    KEYS: KEYS,
    PREFS_SCHEMA_VERSION: PREFS_SCHEMA_VERSION,
    createStorage: createStorage
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.HljodleitStorage = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

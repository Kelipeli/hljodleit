/**
 * @module game/storage
 * Encapsulated persistence layer owning all 14 SoundSeekers localStorage keys,
 * schema validation, corrupt-JSON quarantine, quota eviction, and in-memory fallback.
 */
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
    PRACTICE_PROGRESS: 'soundseekers_practice_progress_v1',
    STORY_PROGRESS: 'soundseekers_story_progress_v1',
    LOCAL_NOTES: 'soundseekers_local_notes_v1',
    PENDING_REPORT: 'soundseekers_pending_report_v1'
  };

  var PREFS_SCHEMA_VERSION = 3;

  var KNOWN_CHAPTER_RE = /^ch[1-9]\d*$/;

  var STORY_MILESTONES_BY_AGE = {
    under6: [
      { id: 'ch1', need: 1 },
      { id: 'ch2', need: 3 },
      { id: 'ch3', need: 5 },
      { id: 'ch4', need: 8 },
      { id: 'ch5', need: 12 }
    ],
    age6to12: [
      { id: 'ch1', need: 1 },
      { id: 'ch2', need: 8 },
      { id: 'ch3', need: 18 },
      { id: 'ch4', need: 30 },
      { id: 'ch5', need: 45 }
    ],
    adult: [
      { id: 'ch1', need: 1 },
      { id: 'ch2', need: 12 },
      { id: 'ch3', need: 25 },
      { id: 'ch4', need: 45 },
      { id: 'ch5', need: 70 }
    ]
  };

  function isSafeMapKey(k) {
    return typeof k === 'string' && k.length > 0 && k !== '__proto__' && k !== 'constructor' && k !== 'prototype';
  }

  function toNonNegInt(v) {
    var n = Number(v);
    return (Number.isFinite(n) && n >= 0) ? Math.floor(n) : 0;
  }

  function isNonNegFiniteNumber(v) {
    return typeof v === 'number' && Number.isFinite(v) && v >= 0;
  }

  function isKnownChapterId(id, allowedChapters) {
    if (typeof id !== 'string' || !KNOWN_CHAPTER_RE.test(id)) return false;
    if (!allowedChapters) return true;
    if (allowedChapters instanceof Set) return allowedChapters.has(id);
    if (Array.isArray(allowedChapters)) return allowedChapters.indexOf(id) !== -1;
    return true;
  }

  function isValidIntroStatus(status) {
    return status === 'in_progress' || status === 'skipped' || status === 'completed' || status === 'unseen';
  }

  function normalizeHomecomingsMap(rawMap) {
    var clean = {};
    if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return clean;
    Object.keys(rawMap).forEach(function (k) {
      if (!isSafeMapKey(k)) return;
      var n = toNonNegInt(rawMap[k]);
      if (n > 0) clean[String(k).slice(0, 24)] = n;
    });
    return clean;
  }

  function normalizeChapterIdList(rawList, allowedChapters) {
    if (!Array.isArray(rawList)) return [];
    return rawList.filter(function (x) {
      return isKnownChapterId(x, allowedChapters);
    }).slice(0, 12);
  }

  function normalizeCheckpointEntry(item) {
    if (!item || typeof item !== 'object' || typeof item.sceneId !== 'string') return null;
    return {
      sceneId: String(item.sceneId).slice(0, 32),
      eventIdx: toNonNegInt(item.eventIdx),
      branchId: typeof item.branchId === 'string' ? item.branchId.slice(0, 32) : null,
      eventId: typeof item.eventId === 'string' ? item.eventId.slice(0, 48) : null,
      updatedAt: toNonNegInt(item.updatedAt)
    };
  }

  function normalizeCheckpointsMap(rawMap) {
    var clean = {};
    if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return clean;
    Object.keys(rawMap).forEach(function (sid) {
      if (!isSafeMapKey(sid)) return;
      var entry = normalizeCheckpointEntry(rawMap[sid]);
      if (entry) clean[String(sid).slice(0, 32)] = entry;
    });
    return clean;
  }

  function normalizeCollectionRecord(parsed, validIds) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { counts: {}, total: 0, portalDelivered: 0 };
    }
    var allowSet = Array.isArray(validIds) ? new Set(validIds) : null;
    var rawCounts = (parsed.counts && typeof parsed.counts === 'object' && !Array.isArray(parsed.counts)) ? parsed.counts : {};
    var counts = {};
    var entries = Object.entries(rawCounts);
    var countSum = 0;
    var filteredOutAny = false;
    for (var i = 0; i < entries.length; i++) {
      var k = entries[i][0];
      var v = entries[i][1];
      if (!isSafeMapKey(k) || (allowSet && !allowSet.has(k))) {
        filteredOutAny = true;
        continue;
      }
      if (isNonNegFiniteNumber(v)) {
        counts[k] = Math.floor(v);
        countSum += counts[k];
      }
    }
    var total = (!filteredOutAny && isNonNegFiniteNumber(parsed.total))
      ? Math.floor(parsed.total)
      : countSum;
    var portalDelivered = isNonNegFiniteNumber(parsed.portalDelivered)
      ? Math.floor(parsed.portalDelivered)
      : 0;
    return { counts: counts, total: total, portalDelivered: portalDelivered };
  }

  function unlockChaptersForMilestones(prog, milestones) {
    if (!Array.isArray(milestones)) return;
    milestones.forEach(function (m) {
      if (prog.totalHomecomings >= m.need && prog.unlockedChapters.indexOf(m.id) === -1) {
        prog.unlockedChapters.push(m.id);
      }
    });
  }

  function defaultStoryProgress() {
    return {
      schemaVersion: 1,
      migrationVersion: 2,
      introHeard: false,
      introStatus: 'unseen',
      totalHomecomings: 0,
      homecomingsByCreature: {},
      firstHomecomingCreature: null,
      unlockedChapters: [],
      completedChapters: [],
      lastCompletedChapter: null,
      checkpoint: null,
      checkpoints: {},
      lastBranch: null,
      tutorialFirstRescueCounted: false
    };
  }

  function resolveStoryMilestonesList(ageProfile, milestonesOrOpts) {
    if (Array.isArray(milestonesOrOpts)) return milestonesOrOpts;
    if (milestonesOrOpts && Array.isArray(milestonesOrOpts.milestones)) return milestonesOrOpts.milestones;
    return STORY_MILESTONES_BY_AGE[ageProfile] || STORY_MILESTONES_BY_AGE.age6to12;
  }

  function resolveAllowedChapters(milestonesOrOpts) {
    if (milestonesOrOpts && !Array.isArray(milestonesOrOpts) && milestonesOrOpts.knownChapters) {
      return milestonesOrOpts.knownChapters;
    }
    return null;
  }

  function normalizeStoryProgress(raw, ageProfile, milestonesOrOpts) {
    var def = defaultStoryProgress();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return def;
    var allowedChapters = resolveAllowedChapters(milestonesOrOpts);
    var milestones = resolveStoryMilestonesList(ageProfile, milestonesOrOpts);
    def.migrationVersion = Math.max(1, Math.floor(Number(raw.migrationVersion) || 1));
    def.introHeard = Boolean(raw.introHeard);
    def.introStatus = isValidIntroStatus(raw.introStatus) ? raw.introStatus : (def.introHeard ? 'completed' : 'unseen');
    def.totalHomecomings = toNonNegInt(raw.totalHomecomings);
    def.homecomingsByCreature = normalizeHomecomingsMap(raw.homecomingsByCreature);
    if (typeof raw.firstHomecomingCreature === 'string' && raw.firstHomecomingCreature) {
      def.firstHomecomingCreature = raw.firstHomecomingCreature.slice(0, 24);
    }
    def.unlockedChapters = normalizeChapterIdList(raw.unlockedChapters, allowedChapters);
    def.completedChapters = normalizeChapterIdList(raw.completedChapters, allowedChapters);
    if (isKnownChapterId(raw.lastCompletedChapter, allowedChapters)) {
      def.lastCompletedChapter = raw.lastCompletedChapter;
    }
    def.checkpoint = normalizeCheckpointEntry(raw.checkpoint);
    def.checkpoints = normalizeCheckpointsMap(raw.checkpoints);
    // Migrate legacy single checkpoint into independent per-scene checkpoints map
    if (def.checkpoint && !def.checkpoints[def.checkpoint.sceneId]) {
      def.checkpoints[def.checkpoint.sceneId] = def.checkpoint;
    }
    if (typeof raw.lastBranch === 'string') def.lastBranch = raw.lastBranch.slice(0, 32);
    def.tutorialFirstRescueCounted = Boolean(raw.tutorialFirstRescueCounted);
    unlockChaptersForMilestones(def, milestones);
    return def;
  }

  function resolveInitialStore(storageObj) {
    if (storageObj) {
      return { store: storageObj, blocked: false, usingRealStore: true };
    }
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        return { store: localStorage, blocked: false, usingRealStore: true };
      }
    } catch (_) {
      return { store: null, blocked: true, usingRealStore: false };
    }
    return { store: null, blocked: false, usingRealStore: false };
  }

  function createStorage(storageObj, opts) {
    var cfg = (opts && typeof opts === 'object') ? opts : {};
    var init = resolveInitialStore(storageObj);
    var store = init.store;
    var blocked = init.blocked;
    var usingRealStore = init.usingRealStore;
    var memCache = {};
    var dirtyKeys = {};
    var storageStatus = blocked ? 'unavailable' : (usingRealStore ? 'durable' : 'session_memory');
    var warnedSessionOnly = false;
    var onStatusChange = typeof cfg.onStatusChange === 'function' ? cfg.onStatusChange : null;
    var onCorruptRead = typeof cfg.onCorruptRead === 'function' ? cfg.onCorruptRead : null;
    var onError = typeof cfg.onError === 'function' ? cfg.onError : null;
    var knownChapters = cfg.knownChapters || null;
    var PROBE_KEY = '__soundseekers_storage_probe_v1__';

    function reportStorageError(op, key, err) {
      if (!onError) return;
      try { onError(op, key, err); } catch (_) { void _; /* isolation guard around caller-supplied onError */ }
    }

    /**
     * Preserve a corrupt raw JSON payload under `<key>__corrupt_backup` before
     * returning defaults so a subsequent write never silently destroys user data.
     */
    function quarantineCorruptValue(key, rawValue, err) {
      if (rawValue === null || rawValue === undefined || rawValue === '' || rawValue === 'null') return;
      var backupKey = String(key) + '__corrupt_backup';
      if (store && typeof store.setItem === 'function') {
        try {
          store.setItem(backupKey, String(rawValue));
        } catch (_) {
          // Quota or blocked storage: keep backup in memory only.
          memCache[backupKey] = String(rawValue);
        }
      } else {
        memCache[backupKey] = String(rawValue);
      }
      if (onCorruptRead) {
        try { onCorruptRead(key, backupKey, err); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      }
    }

    function loadLocalNotes() {
      var rawStr = safeGet(KEYS.LOCAL_NOTES, '[]');
      try {
        var parsed = JSON.parse(rawStr);
        return Array.isArray(parsed) ? parsed : [];
      } catch (err) {
        quarantineCorruptValue(KEYS.LOCAL_NOTES, rawStr, err);
        return [];
      }
    }

    function saveLocalNotes(list) {
      var arr = Array.isArray(list) ? list : [];
      return safeSet(KEYS.LOCAL_NOTES, arr);
    }

    function loadPendingReports() {
      var rawStr = safeGet(KEYS.PENDING_REPORT, '[]');
      try {
        var parsed = JSON.parse(rawStr);
        return Array.isArray(parsed) ? parsed : [];
      } catch (err) {
        quarantineCorruptValue(KEYS.PENDING_REPORT, rawStr, err);
        return [];
      }
    }

    function savePendingReports(list) {
      var arr = Array.isArray(list) ? list : [];
      if (arr.length === 0) {
        delete memCache[KEYS.PENDING_REPORT];
        delete dirtyKeys[KEYS.PENDING_REPORT];
        if (store && typeof store.removeItem === 'function') {
          try {
            store.removeItem(KEYS.PENDING_REPORT);
          } catch (_) {
            void _; /* best-effort removal */
          }
        }
        return true;
      }
      return safeSet(KEYS.PENDING_REPORT, arr);
    }

    function clearOwnKeys() {
      var names = Object.keys(KEYS);
      for (var i = 0; i < names.length; i++) {
        var k = KEYS[names[i]];
        delete memCache[k];
        delete dirtyKeys[k];
        if (store && typeof store.removeItem === 'function') {
          try { store.removeItem(k); } catch (err) { reportStorageError('clearOwnKeys_remove_failed', k, err); }
        }
      }
    }

    function isQuotaError(err) {
      if (!err) return false;
      var name = String(err.name || '');
      var msg = String(err.message || '');
      return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        err.code === 22 || err.code === 1014 || /quota/i.test(msg);
    }

    function notifyStorageStatus(nextStatus) {
      var prev = storageStatus;
      storageStatus = nextStatus;
      if (nextStatus === 'session_memory' || nextStatus === 'unavailable') {
        if (!warnedSessionOnly) {
          warnedSessionOnly = true;
          if (onStatusChange) {
            try { onStatusChange(nextStatus, prev); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
          }
        }
      } else if (nextStatus === 'durable' && warnedSessionOnly) {
        warnedSessionOnly = false;
        if (onStatusChange) {
          try { onStatusChange('recovered', prev); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
        }
      }
    }

    function probeStoreAccess() {
      if (!usingRealStore || !store) return;
      if (typeof store.getItem !== 'function') {
        blocked = true;
        usingRealStore = false;
        store = null;
        notifyStorageStatus('unavailable');
        return;
      }
      var existingProbe = null;
      try {
        existingProbe = store.getItem(PROBE_KEY);
      } catch (_) {
        blocked = true;
        usingRealStore = false;
        store = null;
        notifyStorageStatus('unavailable');
        return;
      }
      if (existingProbe === null && typeof store.setItem === 'function' && typeof store.removeItem === 'function') {
        try {
          store.setItem(PROBE_KEY, '1');
          try { store.removeItem(PROBE_KEY); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
        } catch (probeErr) {
          notifyStorageStatus(isQuotaError(probeErr) ? 'session_memory' : 'unavailable');
        }
      }
    }

    probeStoreAccess();

    function flushPendingWrites() {
      if (!usingRealStore || !store || typeof store.setItem !== 'function') return false;
      var keys = Object.keys(dirtyKeys);
      if (!keys.length) return true;
      var allOk = true;
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (!Object.prototype.hasOwnProperty.call(memCache, k)) {
          delete dirtyKeys[k];
          continue;
        }
        try {
          store.setItem(k, memCache[k]);
          delete dirtyKeys[k];
        } catch (err) {
          if (k !== KEYS.OSM_CACHE && isQuotaError(err) && typeof store.removeItem === 'function') {
            try {
              store.removeItem(KEYS.OSM_CACHE);
              delete memCache[KEYS.OSM_CACHE];
              store.setItem(k, memCache[k]);
              delete dirtyKeys[k];
              continue;
            } catch (retryErr) {
              reportStorageError('flush_retry_failed', k, retryErr);
            }
          }
          allOk = false;
        }
      }
      if (allOk && Object.keys(dirtyKeys).length === 0) {
        notifyStorageStatus('durable');
      }
      return allOk;
    }

    function safeGet(key, fallbackStr) {
      if (dirtyKeys[key] || blocked || !usingRealStore) {
        return Object.prototype.hasOwnProperty.call(memCache, key) ? memCache[key] : fallbackStr;
      }
      if (!store || typeof store.getItem !== 'function') return fallbackStr;
      try {
        var val = store.getItem(key);
        if (val === null || val === undefined) return fallbackStr;
        memCache[key] = val;
        return val;
      } catch (_) {
        notifyStorageStatus('session_memory');
        return Object.prototype.hasOwnProperty.call(memCache, key) ? memCache[key] : fallbackStr;
      }
    }

    function safeSet(key, valObj) {
      var payload;
      try {
        payload = JSON.stringify(valObj);
      } catch (_) {
        return false;
      }
      // Always preserve latest state in memory so subsequent reads stay consistent within the session.
      memCache[key] = payload;
      if (blocked || !usingRealStore || !store || typeof store.setItem !== 'function') {
        dirtyKeys[key] = true;
        notifyStorageStatus(blocked ? 'unavailable' : 'session_memory');
        return false;
      }
      try {
        store.setItem(key, payload);
        delete dirtyKeys[key];
        if (Object.keys(dirtyKeys).length > 0) {
          flushPendingWrites();
        } else if (storageStatus !== 'durable') {
          notifyStorageStatus('durable');
        }
        return true;
      } catch (err) {
        // Evict ONLY regenerable OSM map cache on actual quota error — never player progress, routes, or story.
        if (key !== KEYS.OSM_CACHE && isQuotaError(err) && typeof store.removeItem === 'function') {
          try {
            store.removeItem(KEYS.OSM_CACHE);
            delete memCache[KEYS.OSM_CACHE];
            store.setItem(key, payload);
            delete dirtyKeys[key];
            if (Object.keys(dirtyKeys).length > 0) {
              flushPendingWrites();
            } else if (storageStatus !== 'durable') {
              notifyStorageStatus('durable');
            }
            return true;
          } catch (retryErr) {
            reportStorageError('safeSet_retry_failed', key, retryErr);
          }
        }
        dirtyKeys[key] = true;
        notifyStorageStatus(isQuotaError(err) ? 'session_memory' : 'unavailable');
        return false;
      }
    }

    function loadUsedIdMap(key) {
      var rawStr = safeGet(key, 'null');
      try {
        var raw = JSON.parse(rawStr);
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
          var clean = {};
          var entries = Object.entries(raw);
          for (var i = 0; i < entries.length; i++) {
            var k = entries[i][0];
            var v = entries[i][1];
            if (!isSafeMapKey(k)) continue;
            if (Array.isArray(v)) {
              clean[k] = v.filter(function (x) { return typeof x === 'string'; }).slice(-120);
            }
          }
          return clean;
        }
      } catch (err) {
        quarantineCorruptValue(key, rawStr, err);
      }
      return {};
    }

    function saveUsedIdMap(key, mapObj) {
      return safeSet(key, mapObj || {});
    }

    function loadScoreRecord() {
      var rawStr = safeGet(KEYS.SCORE, 'null');
      try {
        var rec = JSON.parse(rawStr);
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
      } catch (err) {
        quarantineCorruptValue(KEYS.SCORE, rawStr, err);
      }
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
      var rawStr = safeGet(KEYS.PREFS, 'null');
      try {
        var p = JSON.parse(rawStr);
        return (p && typeof p === 'object' && !Array.isArray(p)) ? p : null;
      } catch (err) {
        quarantineCorruptValue(KEYS.PREFS, rawStr, err);
        return null;
      }
    }

    function savePrefsRaw(payload) {
      return safeSet(KEYS.PREFS, payload);
    }

    function loadCollection(validIds) {
      var rawStr = safeGet(KEYS.COLLECTION, '{"counts":{},"total":0,"portalDelivered":0}');
      try {
        var parsed = JSON.parse(rawStr);
        return normalizeCollectionRecord(parsed, validIds);
      } catch (err) {
        quarantineCorruptValue(KEYS.COLLECTION, rawStr, err);
        return { counts: {}, total: 0, portalDelivered: 0 };
      }
    }

    function recordDiscovery(creatureId) {
      if (!isSafeMapKey(creatureId)) return loadCollection();
      // Ensure fresh players have an explicit story progress record so a first discovery never triggers legacy migration
      if (!safeGet(KEYS.STORY_PROGRESS, '')) {
        saveStoryProgress(loadStoryProgress());
      }
      var col = loadCollection();
      var prevCount = Object.prototype.hasOwnProperty.call(col.counts, creatureId) ? col.counts[creatureId] : 0;
      col.counts[creatureId] = prevCount + 1;
      col.total = (col.total || 0) + 1;
      safeSet(KEYS.COLLECTION, col);
      return col;
    }

    function recordPortalDelivery(count) {
      var col = loadCollection();
      var n = count === undefined ? 1 : Number(count);
      col.portalDelivered = toNonNegInt(col.portalDelivered) + toNonNegInt(n);
      safeSet(KEYS.COLLECTION, col);
      return col;
    }

    function loadSavedRoutes() {
      var rawStr = safeGet(KEYS.ROUTES, '[]');
      try {
        var parsed = JSON.parse(rawStr);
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
      } catch (err) {
        quarantineCorruptValue(KEYS.ROUTES, rawStr, err);
        return [];
      }
    }

    function saveRoutesList(list, maxCount) {
      var cap = typeof maxCount === 'number' && maxCount > 0 ? maxCount : 8;
      return safeSet(KEYS.ROUTES, (Array.isArray(list) ? list : []).slice(0, cap));
    }

    function loadSavedCustomZones(defaultNameFn) {
      var mkName = typeof defaultNameFn === 'function' ? defaultNameFn : function (n) { return 'Zone ' + n; };
      var rawStr = safeGet(KEYS.CUSTOM_ZONES, '[]');
      try {
        var parsed = JSON.parse(rawStr);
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
              widthM: (Number.isFinite(z.widthM) && z.widthM >= 0) ? Math.round(z.widthM) : 20,
              heightM: (Number.isFinite(z.heightM) && z.heightM >= 0) ? Math.round(z.heightM) : 20,
              areaM2: (Number.isFinite(z.areaM2) && z.areaM2 >= 0) ? Math.round(z.areaM2) : 400
            };
          })
          .filter(function (z) { return z.corners.length >= 3; })
          .slice(0, 12);
      } catch (err) {
        quarantineCorruptValue(KEYS.CUSTOM_ZONES, rawStr, err);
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
      var rawStr = safeGet(KEYS.LINEAR_ROUTES, '[]');
      try {
        var parsed = JSON.parse(rawStr);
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
              lengthM: (Number.isFinite(rt.lengthM) && rt.lengthM >= 0) ? Math.round(rt.lengthM) : Math.max(0, Math.round(computeLatLonPathMeters(points)))
            };
          })
          .filter(function (rt) { return rt.points.length >= 2; })
          .slice(0, 12);
      } catch (err) {
        quarantineCorruptValue(KEYS.LINEAR_ROUTES, rawStr, err);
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
      var rawStr = safeGet(KEYS.INDOOR_ROOMS, '[]');
      try {
        var parsed = JSON.parse(rawStr);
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
      } catch (err) {
        quarantineCorruptValue(KEYS.INDOOR_ROOMS, rawStr, err);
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
      var rawStr = safeGet(KEYS.PRACTICE_PROGRESS, '{}');
      try {
        var parsed = JSON.parse(rawStr);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        var clean = {};
        Object.keys(parsed).forEach(function (k) {
          if (!isSafeMapKey(k)) return;
          var v = parsed[k];
          if (!v || typeof v !== 'object') return;
          var safeId = String(k).slice(0, 40);
          if (!isSafeMapKey(safeId)) return;
          clean[safeId] = {
            attempts: toNonNegInt(v.attempts),
            completed: toNonNegInt(v.completed),
            hintsUsed: toNonNegInt(v.hintsUsed),
            lastDifficulty: ['learn', 'practise', 'challenge'].includes(v.lastDifficulty) ? v.lastDifficulty : 'learn',
            bestAngleErrDeg: Number.isFinite(v.bestAngleErrDeg) ? Math.max(0, Math.round(v.bestAngleErrDeg)) : null,
            lastSteps: Number.isFinite(v.lastSteps) ? Math.max(0, Math.floor(v.lastSteps)) : null,
            retryFlag: Boolean(v.retryFlag)
          };
        });
        return clean;
      } catch (err) {
        quarantineCorruptValue(KEYS.PRACTICE_PROGRESS, rawStr, err);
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
      prev.hintsUsed += toNonNegInt(r.hintsUsed);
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

    function getStoryMilestones(ageProfile) {
      var key = ageProfile;
      if (!key) {
        var savedPrefs = loadPrefsRaw();
        key = (savedPrefs && typeof savedPrefs.ageProfile === 'string') ? savedPrefs.ageProfile : 'age6to12';
      }
      return STORY_MILESTONES_BY_AGE[key] || STORY_MILESTONES_BY_AGE.age6to12;
    }

    function normalizeProgressWithStoreOptions(raw, ageProfile) {
      return normalizeStoryProgress(raw, ageProfile, {
        milestones: getStoryMilestones(ageProfile),
        knownChapters: knownChapters
      });
    }

    function applyLegacyChapterMigration(prog) {
      // Idempotent v2 migration: preserve historically unlocked chapters using max(total, portalDelivered)
      // against the original [1, 3, 5, 8, 12] milestones while keeping totalHomecomings separate and
      // never inventing creature-specific rescue histories.
      var legacyCol = loadCollection();
      var historicalCount = Math.max(legacyCol.total || 0, legacyCol.portalDelivered || 0);
      var deliveredCount = legacyCol.portalDelivered || 0;
      if (deliveredCount > prog.totalHomecomings) {
        prog.totalHomecomings = deliveredCount;
      }
      if (historicalCount > 0) {
        STORY_MILESTONES_BY_AGE.under6.forEach(function (m) {
          if (historicalCount >= m.need && prog.unlockedChapters.indexOf(m.id) === -1) {
            prog.unlockedChapters.push(m.id);
          }
        });
      }
      prog.migrationVersion = 2;
      return prog;
    }

    function loadStoryProgress(ageProfile) {
      var rawStr = safeGet(KEYS.STORY_PROGRESS, '');
      if (rawStr) {
        try {
          var rawParsed = JSON.parse(rawStr);
          if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
            throw new Error('non_object_story_progress');
          }
          var parsed = normalizeProgressWithStoreOptions(rawParsed, ageProfile);
          if (parsed.migrationVersion < 2) {
            applyLegacyChapterMigration(parsed);
            saveStoryProgress(parsed, ageProfile);
          }
          return parsed;
        } catch (err) {
          quarantineCorruptValue(KEYS.STORY_PROGRESS, rawStr, err);
        }
      }
      var migrated = defaultStoryProgress();
      var legacyCol = loadCollection();
      if ((legacyCol.total || 0) > 0 || (legacyCol.portalDelivered || 0) > 0) {
        applyLegacyChapterMigration(migrated);
      }
      return migrated;
    }

    function saveStoryProgress(prog, ageProfile) {
      var norm = normalizeProgressWithStoreOptions(prog, ageProfile);
      norm.migrationVersion = 2;
      return safeSet(KEYS.STORY_PROGRESS, norm);
    }

    function recordStoryHomecoming(creatureIds, opts) {
      var o = (opts && typeof opts === 'object') ? opts : {};
      var ids = Array.isArray(creatureIds) ? creatureIds : (creatureIds ? [creatureIds] : []);
      var prog = loadStoryProgress(o.ageProfile);
      if (o.fromTutorial) {
        // First guided tutorial rescue unlocks Chapter One; replaying tutorial never farms unlimited progress
        if (prog.tutorialFirstRescueCounted) return prog;
        prog.tutorialFirstRescueCounted = true;
      }
      var countToAdd = Math.max(1, ids.length);
      prog.totalHomecomings += countToAdd;
      ids.forEach(function (cid) {
        if (!cid) return;
        var key = String(cid).slice(0, 24);
        prog.homecomingsByCreature[key] = (prog.homecomingsByCreature[key] || 0) + 1;
        if (!prog.firstHomecomingCreature) prog.firstHomecomingCreature = key;
      });
      getStoryMilestones(o.ageProfile).forEach(function (m) {
        if (prog.totalHomecomings >= m.need && prog.unlockedChapters.indexOf(m.id) === -1) {
          prog.unlockedChapters.push(m.id);
        }
      });
      saveStoryProgress(prog, o.ageProfile);
      return prog;
    }

    function setStoryIntroStatus(status) {
      var prog = loadStoryProgress();
      var valid = (status === 'in_progress' || status === 'skipped' || status === 'completed' || status === 'unseen') ? status : 'completed';
      // Never downgrade a completed intro back to in_progress or skipped
      if (prog.introStatus === 'completed' && valid !== 'completed') return prog;
      prog.introStatus = valid;
      prog.introHeard = (valid === 'completed' || valid === 'skipped');
      saveStoryProgress(prog);
      return prog;
    }

    function markStoryIntroSeen() {
      return setStoryIntroStatus('completed');
    }

    function pickMostRecentMainCheckpoint(checkpoints) {
      if (!checkpoints || typeof checkpoints !== 'object') return null;
      var mainKeys = Object.keys(checkpoints).filter(function (k) { return isKnownChapterId(k, knownChapters) && checkpoints[k]; });
      if (!mainKeys.length) return null;
      mainKeys.sort(function (a, b) {
        var ta = Number(checkpoints[a] && checkpoints[a].updatedAt) || 0;
        var tb = Number(checkpoints[b] && checkpoints[b].updatedAt) || 0;
        if (tb !== ta) return tb - ta;
        return b.localeCompare(a);
      });
      return checkpoints[mainKeys[0]] || null;
    }

    function markStoryChapterCompleted(chapterId, branchId) {
      var prog = loadStoryProgress();
      if (chapterId && prog.completedChapters.indexOf(chapterId) === -1) {
        prog.completedChapters.push(chapterId);
      }
      if (chapterId) prog.lastCompletedChapter = chapterId;
      if (branchId) prog.lastBranch = branchId;
      if (chapterId === 'intro') {
        prog.introStatus = 'completed';
        prog.introHeard = true;
      }
      if (chapterId && prog.checkpoints && prog.checkpoints[chapterId]) {
        delete prog.checkpoints[chapterId];
      }
      if (prog.checkpoint && prog.checkpoint.sceneId === chapterId) {
        prog.checkpoint = pickMostRecentMainCheckpoint(prog.checkpoints);
      }
      saveStoryProgress(prog);
      return prog;
    }

    function saveStoryCheckpoint(sceneId, eventIdx, branchId, eventId, clearSceneId) {
      var prog = loadStoryProgress();
      if (!prog.checkpoints || typeof prog.checkpoints !== 'object') prog.checkpoints = {};
      if (!sceneId) {
        // Require explicit clearSceneId so closing an intro/teaser never accidentally erases an unfinished main chapter bookmark.
        var targetClear = clearSceneId ? String(clearSceneId) : null;
        if (targetClear && prog.checkpoints[targetClear]) delete prog.checkpoints[targetClear];
        if (targetClear && prog.checkpoint && prog.checkpoint.sceneId === targetClear) {
          prog.checkpoint = pickMostRecentMainCheckpoint(prog.checkpoints);
        }
        saveStoryProgress(prog);
        return prog;
      }
      var sid = String(sceneId).slice(0, 32);
      var entry = {
        sceneId: sid,
        eventIdx: Math.max(0, Math.floor(eventIdx || 0)),
        branchId: branchId ? String(branchId) : null,
        eventId: eventId ? String(eventId) : null,
        updatedAt: Date.now()
      };
      prog.checkpoints[sid] = entry;
      // Preserve unfinished main chapter bookmark when playing intro or teasers!
      var isMainChapter = isKnownChapterId(sid, knownChapters);
      var curIsMain = Boolean(prog.checkpoint && isKnownChapterId(prog.checkpoint.sceneId, knownChapters));
      if (isMainChapter) {
        prog.checkpoint = entry;
      } else if (!curIsMain) {
        prog.checkpoint = pickMostRecentMainCheckpoint(prog.checkpoints) || entry;
      }
      saveStoryProgress(prog);
      return prog;
    }

    return {
      KEYS: KEYS,
      PREFS_SCHEMA_VERSION: PREFS_SCHEMA_VERSION,
      isBlocked: function () { return blocked; },
      getStorageStatus: function () { return storageStatus; },
      getPendingWriteCount: function () { return Object.keys(dirtyKeys).length; },
      flushPendingWrites: flushPendingWrites,
      setOnStatusChange: function (fn) { onStatusChange = typeof fn === 'function' ? fn : null; },
      rawStore: store || {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(memCache, k) ? memCache[k] : null; },
        setItem: function (k, v) { memCache[k] = String(v); },
        removeItem: function (k) { delete memCache[k]; }
      },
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
      clearPracticeProgress: clearPracticeProgress,
      loadStoryProgress: loadStoryProgress,
      getStoryMilestones: getStoryMilestones,
      saveStoryProgress: saveStoryProgress,
      recordStoryHomecoming: recordStoryHomecoming,
      markStoryIntroSeen: markStoryIntroSeen,
      setStoryIntroStatus: setStoryIntroStatus,
      markStoryChapterCompleted: markStoryChapterCompleted,
      saveStoryCheckpoint: saveStoryCheckpoint,
      loadLocalNotes: loadLocalNotes,
      saveLocalNotes: saveLocalNotes,
      loadPendingReports: loadPendingReports,
      savePendingReports: savePendingReports,
      clearOwnKeys: clearOwnKeys,
      quarantineCorruptValue: quarantineCorruptValue,
      setOnCorruptRead: function (fn) { onCorruptRead = typeof fn === 'function' ? fn : null; },
      reset: function () {
        memCache = {};
        dirtyKeys = {};
      },
      dispose: function () {
        memCache = {};
        dirtyKeys = {};
      }
    };
  }

  var api = {
    KEYS: KEYS,
    PREFS_SCHEMA_VERSION: PREFS_SCHEMA_VERSION,
    KNOWN_CHAPTER_RE: KNOWN_CHAPTER_RE,
    STORY_MILESTONES_BY_AGE: STORY_MILESTONES_BY_AGE,
    isSafeMapKey: isSafeMapKey,
    toNonNegInt: toNonNegInt,
    isKnownChapterId: isKnownChapterId,
    normalizeCollectionRecord: normalizeCollectionRecord,
    defaultStoryProgress: defaultStoryProgress,
    normalizeStoryProgress: normalizeStoryProgress,
    createStorage: createStorage
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.HljodleitStorage = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

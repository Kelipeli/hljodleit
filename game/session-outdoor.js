/**
 * @module game/session-outdoor
 * Outdoor OSM Overpass fetch/cache lifecycle, offline trail pack projection,
 * GPS/OSM status readouts, and outdoor spawn-range UI synchronization.
 * Pure readiness/radius policies live in engine/outdoor-session.js.
 *
 * Extracted in Assignment 8D Wave 4 (ADR-001 flat two-tier UMD layout).
 */
(function (root) {
  'use strict';

function _invalidatePendingOsmFetches(d) {
    d.osmState.fetchSeq += 1;
  }

function _ensurePresetPathBboxes(map) {
    let bboxes = map._pathBboxes;
    if (bboxes && bboxes.length === map.paths.length * 4) return bboxes;
    bboxes = new Float32Array(map.paths.length * 4);
    for (let i = 0; i < map.paths.length; i++) {
      const flat = map.paths[i];
      const base = i * 4;
      if (!Array.isArray(flat) || flat.length < 4) {
        bboxes[base] = 1;
        bboxes[base + 1] = -1;
        bboxes[base + 2] = 1;
        bboxes[base + 3] = -1;
        continue;
      }
      let pMinX = Infinity, pMaxX = -Infinity, pMinY = Infinity, pMaxY = -Infinity;
      for (let j = 0; j < flat.length; j += 2) {
        const fx = flat[j];
        const fy = flat[j + 1];
        if (fx < pMinX) pMinX = fx;
        if (fx > pMaxX) pMaxX = fx;
        if (fy < pMinY) pMinY = fy;
        if (fy > pMaxY) pMaxY = fy;
      }
      bboxes[base] = pMinX;
      bboxes[base + 1] = pMaxX;
      bboxes[base + 2] = pMinY;
      bboxes[base + 3] = pMaxY;
    }
    map._pathBboxes = bboxes;
    return bboxes;
  }

function _extractLocalPresetPaths(map, bboxes, qMinX, qMaxX, qMinY, qMaxY, sx, sy) {
    const localPaths = [];
    for (let i = 0; i < map.paths.length; i++) {
      const base = i * 4;
      const pMinX = bboxes[base];
      const pMaxX = bboxes[base + 1];
      if (pMaxX < pMinX) continue;
      if (pMaxX < qMinX || pMinX > qMaxX || bboxes[base + 3] < qMinY || bboxes[base + 2] > qMaxY) continue;
      const flat = map.paths[i];
      const line = new Array(flat.length >> 1);
      for (let j = 0, k = 0; j < flat.length; j += 2, k++) {
        line[k] = { x: flat[j] + sx, y: flat[j + 1] + sy };
      }
      localPaths.push(line);
    }
    return localPaths;
  }

function _writeOfflinePathsToOsmState(d, localPaths, effOrigin, cx, cy, windowR, placeName, totalRecorded) {
    d.state.osm.parks = [];
    d.state.osm.paths = localPaths;
    d.state.osm.sampledPaths = d.Geo.sampleOsmPaths({ active: true, paths: localPaths }, 4.0);
    d.state.osm.hazards = [];
    d.state.osm.streetLines = [];
    d.state.osm.majorStreetLines = [];
    d.state.osm.barrierLines = [];
    d.state.osm.stairPaths = [];
    d.state.osm.counts = { parks: 0, paths: localPaths.length, hazards: 0, stairs: 0 };
    d.state.osm.origin = effOrigin;
    d.state.osm.fetchedCenter = { x: cx, y: cy };
    d.state.osm.fetchedRadiusM = windowR;
    d.state.osm.active = localPaths.length > 0;
    d.state.osm.isOfflinePack = localPaths.length > 0;
    if (localPaths.length === 0 && !d.state.osm.preset) {
      d.state.osm.autoOfflinePack = '';
    }
    d.state.osm.statusKey = localPaths.length > 0 ? 'osmStatusOfflinePaths' : 'osmStatusNone';
    d.state.osm.statusArgs = localPaths.length > 0 ? [placeName, localPaths.length, totalRecorded] : [];
  }

function _computeOfflinePresetFrame(d, map, frameOrigin, opts) {
    const refOrigin = (frameOrigin && Number.isFinite(frameOrigin.lat) && Number.isFinite(frameOrigin.lon))
      ? frameOrigin
      : map.origin;
    const shift = d.Geo.gpsToMeters(map.origin.lat, map.origin.lon, refOrigin);
    // If live GPS is far outside the 3 km area (> radius + 300 m), keep preset anchored on its own center for preview/testing
    const distFromAreaCenter = Math.hypot(shift.x, shift.y);
    const useOwnFrame = Boolean(opts.fallbackToPresetOrigin && distFromAreaCenter > (map.radiusM || 3000) + 300);
    const effOrigin = useOwnFrame ? map.origin : refOrigin;
    const sx = useOwnFrame ? 0 : shift.x;
    const sy = useOwnFrame ? 0 : shift.y;
    const cx = useOwnFrame ? 0 : (Number(d.state.player.x) || 0);
    const cy = useOwnFrame ? 0 : (Number(d.state.player.y) || 0);
    const spawnMax = d.getOutdoorSpawnRange().maxM;
    const windowR = Math.max(d.state.playRadiusM || 35, spawnMax * 2.2, 220) + 60;
    return { effOrigin, sx, sy, cx, cy, windowR };
  }

function _applyOfflinePresetPaths(d, presetKey, frameOrigin, opts = {}) {
    const map = d.getOfflinePresetMap(presetKey);
    if (!map || !map.origin || !Array.isArray(map.paths)) return null;
    _invalidatePendingOsmFetches(d);
    const { effOrigin, sx, sy, cx, cy, windowR } = _computeOfflinePresetFrame(d, map, frameOrigin, opts);
    const bboxes = _ensurePresetPathBboxes(map);
    const localPaths = _extractLocalPresetPaths(map, bboxes, cx - windowR - sx, cx + windowR - sx, cy - windowR - sy, cy + windowR - sy, sx, sy);

    const totalRecorded = map.pathCount || map.paths.length;
    const placeName = map.name || (presetKey === 'oskjuhlid' ? 'Öskjuhlíð' : 'Rauðavatn');
    _writeOfflinePathsToOsmState(d, localPaths, effOrigin, cx, cy, windowR, placeName, totalRecorded);
    if (!d.isBrowsingMenus() || opts.manual) _updateOsmStatusUI(d);
    _syncOutdoorModeUI(d);
    const statusLine = d.osmStatusText ? d.osmStatusText.textContent : `Offline paths (${localPaths.length})`;
    if (!opts.quiet) d.addLog(statusLine);
    if (opts.manual && statusLine) d.speakSystem(statusLine, true, null, true);
    _maybeRespawnAfterOsmLoad(d, opts);
    if (!d.isBrowsingMenus()) d.renderUI();
    return { paths: localPaths, counts: d.state.osm.counts };
  }

function _clearOsmMapData(d, opts = {}) {
    _invalidatePendingOsmFetches(d);
    d.state.osm.active = false;
    d.state.osm.isOfflinePack = false;
    d.state.osm.autoOfflinePack = '';
    d.state.osm.parks = [];
    d.state.osm.paths = [];
    d.state.osm.hazards = [];
    d.state.osm.streetLines = [];
    d.state.osm.majorStreetLines = [];
    d.state.osm.barrierLines = [];
    d.state.osm.stairPaths = [];
    d.state.osm.sampledPaths = [];
    d.state.osm.counts = { parks: 0, paths: 0, hazards: 0, stairs: 0 };
    if (opts.statusKey) {
      d.state.osm.statusKey = opts.statusKey;
      d.state.osm.statusArgs = opts.statusArgs || [];
    }
    if (true) _syncOutdoorModeUI(d);
  }

function _maybeRespawnAfterOsmLoad(d, opts = {}) {
    if (opts.quiet || d.state.tutorialStep !== 0 || d.state.targets.length === 0 || d.state.mode === 'indoor') return false;
    const playerMovedM = Math.hypot((d.state.player.x || 0) - (d.state.parkCenter.x || 0), (d.state.player.y || 0) - (d.state.parkCenter.y || 0));
    const usingRecordedArea = (d.state.outdoorAreaMode === 'linear' && d.hasActiveLinearRoute()) || (d.state.outdoorAreaMode === 'custom' && d.hasActiveCustomZone());
    const hasUnsafeTarget = d.state.targets.some((tg) => !tg.found && !_isPointSafe(d, tg.x, tg.y, false));
    const noCatchesYet = d.state.catchesTotal === 0 && !d.state.targets.some((tg) => tg.found);
    if (opts.forceRespawn || hasUnsafeTarget || ((d.state.running || noCatchesYet) && playerMovedM <= 2.5 && !usingRecordedArea)) {
      d.spawnParkTargets(false, { keepParkCenter: usingRecordedArea });
      return true;
    }
    return false;
  }

function _applyOsmDataToState(d, parsed, origin) {
    d.state.osm.parks = parsed.parks || [];
    d.state.osm.paths = parsed.paths || [];
    d.state.osm.hazards = parsed.hazards || [];
    d.state.osm.streetLines = parsed.streetLines || [];
    d.state.osm.majorStreetLines = parsed.majorStreetLines || [];
    d.state.osm.barrierLines = parsed.barrierLines || [];
    d.state.osm.stairPaths = parsed.stairPaths || [];
    d.state.osm.sampledPaths = d.Geo.sampleOsmPaths({ active: true, paths: d.state.osm.paths }, 4.0);
    d.state.osm.counts = parsed.counts || { parks: 0, paths: 0, hazards: 0, stairs: 0 };
    d.state.osm.origin = origin || null;
    d.state.osm.isOfflinePack = false;
    d.state.osm.autoOfflinePack = '';
    if (d.state.osm.autoFlippedPathsOnly) {
      d.state.osm.mode = 'parks_paths';
      d.state.osm.autoFlippedPathsOnly = false;
      if (d.osmModeSelect) d.setValIfChanged(d.osmModeSelect, 'parks_paths');
    }
    const total = d.state.osm.counts.parks + d.state.osm.counts.paths + d.state.osm.counts.hazards +
      d.state.osm.streetLines.length + d.state.osm.barrierLines.length;
    d.state.osm.active = total > 0 && d.state.osm.mode !== 'off';
    if (d.state.osm.active) {
      d.state.osm.statusKey = 'osmStatusReady';
      d.state.osm.statusArgs = [
        d.state.osm.counts.parks,
        d.state.osm.counts.paths,
        d.state.osm.counts.hazards,
        d.state.osm.counts.stairs
      ];
    } else {
      d.state.osm.statusKey = 'osmStatusNone';
      d.state.osm.statusArgs = [];
    }
    if (true) _syncOutdoorModeUI(d);
  }

function _isPointSafe(d, x, y, forSpawn = true, requireParkOrPath = true) {
    const useOsm = d.state.mode !== 'indoor' && d.state.osm && d.state.osm.active && d.state.osm.mode !== 'off';
    const refPt = d.state.mode === 'gps' ? d.state.player : (d.state.parkCenter || d.state.player);
    return d.evaluateOsmPointSafety(x, y, {
      osm: d.state.osm,
      preSampledOsmPaths: Array.isArray(d.state.osm.sampledPaths) && d.state.osm.sampledPaths.length > 0 ? d.state.osm.sampledPaths : null,
      useOsm,
      forSpawn,
      refPt,
      safeSpots: d.state.mode === 'gps' ? [] : d.state.safeSpots,
      requireParkOrPath
    });
  }

function _formatGpsZoneLabel(d, L) {
    const osmReady = Boolean(d.state.osm && d.state.osm.active && d.state.osm.mode !== 'off');
    if (d.state.outdoorAreaMode === 'linear') {
      return d.hasActiveLinearRoute()
        ? L.gpsZoneLinearSaved(d.state.linearRoute.activeRoute.name, d.state.linearRoute.activeRoute.lengthM)
        : L.gpsZoneLinear(osmReady ? ((d.state.osm.counts && d.state.osm.counts.paths) || 0) : 0);
    }
    if (d.state.outdoorAreaMode === 'custom' && d.hasActiveCustomZone()) {
      const z = d.state.customZone.activeZone;
      const m = d.state.customZone.metrics || z;
      return L.gpsZoneCustom(z.name, m.widthM, m.heightM);
    }
    if (d.state.outdoorAreaMode === 'area' && osmReady) {
      return L.gpsZoneArea((d.state.osm.counts && d.state.osm.counts.parks) || 0, (d.state.osm.counts && d.state.osm.counts.paths) || 0);
    }
    return L.gpsZoneRadius(d.state.playRadiusM);
  }

function _formatGpsStatusText(d, L, zone) {
    const geoPerm = d.state.permissions && d.state.permissions.geolocation;
    if (geoPerm === 'denied' && d.state.mode === 'sim') return L.gpsStatusDenied || L.msgGpsDenied;
    if (geoPerm === 'unsupported' && d.state.mode === 'sim') return L.msgGpsUnsupported;
    if (d.isGpsReady() && typeof d.state.gpsAccuracy === 'number' && Number.isFinite(d.state.gpsAccuracy)) {
      return L.gpsStatusLocked(Math.round(d.state.gpsAccuracy), zone);
    }
    return `${L.gpsStatusWaiting} • ${zone}`;
  }

function _updateGpsStatusUI(d) {
    if (!d.gpsStatusText) return;
    const L = d.t();
    const zone = _formatGpsZoneLabel(d, L);
    d.setTextIfChanged(d.gpsStatusText, _formatGpsStatusText(d, L, zone));
  }

function _isOutdoorCircularRadiusActive(d) {
    const osmEnabled = Boolean(d.state.osm && d.state.osm.active && d.state.osm.mode !== 'off');
    return d.state.outdoorAreaMode === 'radius' && !(osmEnabled && d.state.osm.isOfflinePack);
  }

function _syncSpawnStepButtons(d, L) {
    if (d.btnSpawnMinDec) {
      d.setAttrIfChanged(d.btnSpawnMinDec, 'aria-label', L.spawnMinDecAria);
      d.btnSpawnMinDec.disabled = false;
      d.setAttrIfChanged(d.btnSpawnMinDec, 'aria-disabled', d.state.outdoorSpawnMinM <= 5 ? 'true' : 'false');
    }
    if (d.btnSpawnMinInc) {
      d.setAttrIfChanged(d.btnSpawnMinInc, 'aria-label', L.spawnMinIncAria);
      d.btnSpawnMinInc.disabled = false;
      d.setAttrIfChanged(d.btnSpawnMinInc, 'aria-disabled', d.state.outdoorSpawnMinM >= 120 ? 'true' : 'false');
    }
    if (d.btnSpawnMaxDec) {
      const decToExact = d.state.outdoorSpawnMaxM > 0 && d.state.outdoorSpawnMaxM <= d.state.outdoorSpawnMinM;
      d.setAttrIfChanged(d.btnSpawnMaxDec, 'aria-label', decToExact && L.spawnMaxDecExactAria ? L.spawnMaxDecExactAria : L.spawnMaxDecAria);
      d.btnSpawnMaxDec.disabled = false;
      d.setAttrIfChanged(d.btnSpawnMaxDec, 'aria-disabled', d.state.outdoorSpawnMaxM <= 0 ? 'true' : 'false');
    }
    if (d.btnSpawnMaxInc) {
      const nextFromExact = Math.min(200, d.state.outdoorSpawnMinM + 5);
      const incAria = d.state.outdoorSpawnMaxM === 0 && typeof L.spawnMaxIncFromExactAria === 'function'
        ? L.spawnMaxIncFromExactAria(nextFromExact)
        : L.spawnMaxIncAria;
      d.setAttrIfChanged(d.btnSpawnMaxInc, 'aria-label', incAria);
      d.btnSpawnMaxInc.disabled = false;
      d.setAttrIfChanged(d.btnSpawnMaxInc, 'aria-disabled', d.state.outdoorSpawnMaxM >= 200 ? 'true' : 'false');
    }
  }

function _syncSpawnDistInfo(d, L) {
    const infoEl = d.$('lblSpawnDistInfo');
    if (!infoEl) return;
    const { minM, maxM, exact } = d.getOutdoorSpawnRange();
    let summaryTxt = exact ? L.spawnDistSummaryExact(minM) : L.spawnDistSummaryRange(minM, maxM);
    if (_isOutdoorCircularRadiusActive(d) && typeof L.spawnDistRadiusClampNote === 'function') {
      const effCap = Math.round(Math.max(d.captureRadius() + 2, (d.state.playRadiusM || 35) * 0.96));
      if (maxM > effCap) {
        summaryTxt = `${summaryTxt} ${L.spawnDistRadiusClampNote(effCap, d.state.playRadiusM || 35)}`;
      }
    }
    d.setTextIfChanged(infoEl, summaryTxt);
  }

function _syncOutdoorModeUI(d) {
    const L = d.t();
    d.setValIfChanged(d.outdoorAreaModeSelect, d.state.outdoorAreaMode);
    if (d.outdoorRadiusWrap) d.outdoorRadiusWrap.classList.toggle('hidden', d.state.outdoorAreaMode !== 'radius');
    if (d.outdoorCustomZoneWrap) d.outdoorCustomZoneWrap.classList.toggle('hidden', d.state.outdoorAreaMode !== 'custom');
    if (d.outdoorLinearRouteWrap) d.outdoorLinearRouteWrap.classList.toggle('hidden', d.state.outdoorAreaMode !== 'linear');
    if (d.state.outdoorAreaMode === 'custom') d.renderCustomZoneUI();
    if (d.state.outdoorAreaMode === 'linear') d.renderLinearRouteUI();
    d.setValIfChanged(d.spawnMinInput, d.state.outdoorSpawnMinM);
    d.setValIfChanged(d.spawnMaxInput, d.state.outdoorSpawnMaxM);
    if (d.spawnPresetSelect) {
      let presetVal = 'custom';
      if (d.state.outdoorSpawnMinM === 10 && d.state.outdoorSpawnMaxM === 20) presetVal = 'short';
      else if (d.state.outdoorSpawnMinM === 15 && d.state.outdoorSpawnMaxM === 30) presetVal = 'normal';
      else if (d.state.outdoorSpawnMinM === 25 && d.state.outdoorSpawnMaxM === 50) presetVal = 'long';
      d.setValIfChanged(d.spawnPresetSelect, presetVal);
    }
    if (d.chkSpawnExact) d.chkSpawnExact.checked = (d.state.outdoorSpawnMaxM === 0);
    if (d.spawnMinVal) d.setTextIfChanged(d.spawnMinVal, `${d.state.outdoorSpawnMinM} m`);
    if (d.spawnMaxVal) d.setTextIfChanged(d.spawnMaxVal, d.state.outdoorSpawnMaxM > 0 ? `${d.state.outdoorSpawnMaxM} m` : (L.spawnExactShort || 'Exact'));
    _syncSpawnStepButtons(d, L);
    if (typeof d.syncSliderAria === 'function') d.syncSliderAria();
    _syncSpawnDistInfo(d, L);
    _updateGpsStatusUI(d);
  }

function _updateOsmStatusUI(d) {
    if (!d.osmStatusText) return;
    const L = d.t();
    if (d.state.osm.mode === 'off') {
      d.setTextIfChanged(d.osmStatusText, L.osmFallbackNotice);
      _updateGpsStatusUI(d);
      return;
    }
    const entry = L[d.state.osm.statusKey || 'osmStatusIdle'];
    d.setTextIfChanged(d.osmStatusText, typeof entry === 'function' ? entry(...(d.state.osm.statusArgs || [])) : (entry || L.osmStatusIdle));
    _updateGpsStatusUI(d);
  }

function _resolveOsmFetchParams(d, forceOrigin, opts) {
    const validatedPresetId = (d.state.osm.preset && Object.prototype.hasOwnProperty.call(d.OSM_PRESETS, d.state.osm.preset) && !d.getOfflinePresetMap(d.state.osm.preset))
      ? d.state.osm.preset
      : null;
    const allowedNetworkOrigin = validatedPresetId
      ? { lat: d.OSM_PRESETS[validatedPresetId].lat, lon: d.OSM_PRESETS[validatedPresetId].lon }
      : null;
    // Strictly separate local projection frame (may use live GPS) from outbound network query coordinates (public preset allowlist ONLY).
    const frameOrigin = ((opts.useGpsFrame || (!forceOrigin && d.state.mode === 'gps')) && d.state.gpsOrigin)
      ? d.state.gpsOrigin
      : (forceOrigin || allowedNetworkOrigin || d.state.gpsOrigin || d.OSM_PRESETS.klambratun);
    const cacheAnchor = allowedNetworkOrigin || frameOrigin;
    const cacheKey = validatedPresetId ? `preset:${validatedPresetId}` : `${cacheAnchor.lat.toFixed(3)},${cacheAnchor.lon.toFixed(3)}`;
    const spawnMax = d.getOutdoorSpawnRange().maxM;
    const baseQ = d.state.outdoorAreaMode === 'radius' ? d.state.playRadiusM : Math.max(d.state.playRadiusM, spawnMax * 2.2, 120);
    const queryRadius = Math.max(85, Math.min(280, Math.round(baseQ + 40)));
    return { validatedPresetId, allowedNetworkOrigin, frameOrigin, cacheKey, queryRadius };
  }

function _isOsmFetchStale(d, myFetchSeq, myMode, myPreset) {
    return myFetchSeq !== d.osmState.fetchSeq || d.state.mode !== myMode || d.state.osm.mode === 'off' || d.state.osm.preset !== myPreset;
  }

function _countParsedOsmFeatures(parsed) {
    if (!parsed || !parsed.counts) return 0;
    return parsed.counts.parks + parsed.counts.paths + parsed.counts.hazards +
      (parsed.streetLines ? parsed.streetLines.length : 0) +
      (parsed.barrierLines ? parsed.barrierLines.length : 0);
  }

function _getOsmDataOrFetchPromise(d, validatedPresetId, allowedNetworkOrigin, queryRadius) {
    if (d.DEV_SIM_ENABLED && d.devSim.networkMode !== 'online') {
      throw new Error(`Simulated network ${d.devSim.networkMode}`);
    }
    if (d.DEV_SIM_ENABLED && d.devSim.mockOsmPayload) {
      return { isAsync: false, value: d.devSim.mockOsmPayload };
    }
    if (!validatedPresetId || !allowedNetworkOrigin) {
      throw new Error('Live GPS network map queries disabled for privacy');
    }
    return {
      isAsync: true,
      value: d.GpsNav.fetchOsmMapData(allowedNetworkOrigin, queryRadius, {
        presetId: validatedPresetId,
        allowedPresets: d.OSM_PRESETS,
        requirePresetAllowlist: true
      })
    };
  }

function _finalizeOsmLoadSuccess(d, dataObj, frameOrigin, queryRadius, opts, logReady) {
    _applyOsmDataToState(d, dataObj, frameOrigin);
    d.state.osm.fetchedCenter = { x: d.state.player.x, y: d.state.player.y };
    d.state.osm.fetchedRadiusM = queryRadius;
    if (!d.isBrowsingMenus() || opts.manual) _updateOsmStatusUI(d);
    if (logReady) {
      const readyLine = d.osmStatusText ? d.osmStatusText.textContent : 'OSM ready';
      if (!opts.quiet) d.addLog(readyLine);
      if (opts.manual && readyLine) d.speakSystem(readyLine, true, null, true);
    } else if (opts.manual && d.osmStatusText && d.osmStatusText.textContent) {
      d.speakSystem(d.osmStatusText.textContent, true, null, true);
    }
    if (!d.state.activeRiddle && !d.state.activeMovement) _maybeRespawnAfterOsmLoad(d, opts);
    if (!d.isBrowsingMenus()) d.renderUI();
    return dataObj;
  }

function _tryRestoreCachedOsmMap(d, cacheKey, frameOrigin, queryRadius, opts) {
    const cached = d.GpsNav.readOsmCache(d.safeStore, cacheKey, d.OSM_CACHE_KEY);
    if (!cached || !cached.origin || !Number.isFinite(cached.origin.lat) || !Number.isFinite(cached.origin.lon)) {
      return null;
    }
    let shifted = cached;
    if (frameOrigin) {
      const delta = d.Geo.gpsToMeters(cached.origin.lat, cached.origin.lon, frameOrigin);
      if (Math.hypot(delta.x, delta.y) > 0.5) {
        shifted = d.translateOsmLocalData(cached, delta.x, delta.y);
      }
    }
    return _finalizeOsmLoadSuccess(d, shifted, frameOrigin, queryRadius, opts, false);
  }

function _tryActivateNearbyOfflinePack(d, frameOrigin, opts) {
    const nearbyPack = !d.state.osm.preset ? d.detectNearbyOfflinePreset(frameOrigin) : '';
    if (!nearbyPack || d.state.mode !== 'gps') return { activated: false, result: null };
    d.state.osm.autoOfflinePack = nearbyPack;
    if (d.state.osm.mode !== 'paths_only') {
      d.state.osm.mode = 'paths_only';
      d.state.osm.autoFlippedPathsOnly = true;
      if (d.osmModeSelect) d.osmModeSelect.value = 'paths_only';
    }
    const offMap = d.getOfflinePresetMap(nearbyPack);
    const placeName = (offMap && offMap.name) || (nearbyPack === 'oskjuhlid' ? 'Öskjuhlíð' : 'Rauðavatn');
    const autoNotice = d.t().msgOsmAutoOffline ? d.t().msgOsmAutoOffline(placeName) : '';
    if (!opts.quiet && autoNotice) {
      d.addLog(autoNotice);
      if (!d.isBrowsingMenus()) d.speakSystem(autoNotice, false);
    }
    return {
      activated: true,
      result: _applyOfflinePresetPaths(d, nearbyPack, frameOrigin, Object.assign({ fallbackToPresetOrigin: false }, opts))
    };
  }

function _doesExistingOsmCoverFrame(d, frameOrigin, opts) {
    if (!opts.preserveExistingOnError || !d.state.osm.active || !d.state.osm.origin || !frameOrigin) return false;
    if (!Number.isFinite(d.state.osm.origin.lat) || !Number.isFinite(d.state.osm.origin.lon)) return false;
    const delta = d.Geo.gpsToMeters(d.state.osm.origin.lat, d.state.osm.origin.lon, frameOrigin);
    return Math.hypot(delta.x, delta.y) <= Math.max(120, (d.state.osm.fetchedRadiusM || 150) * 0.75);
  }

function _handleOsmFetchFailure(d, cacheKey, frameOrigin, queryRadius, opts) {
    const restored = _tryRestoreCachedOsmMap(d, cacheKey, frameOrigin, queryRadius, opts);
    if (restored) return restored;
    // Offline zero-setup safety net: if physically inside a bundled 3 km offline trail area (e.g. Rauðavatn or Öskjuhlíð), activate it automatically!
    const autoPack = _tryActivateNearbyOfflinePack(d, frameOrigin, opts);
    if (autoPack.activated) return autoPack.result;
    if (_doesExistingOsmCoverFrame(d, frameOrigin, opts)) {
      if (!d.isBrowsingMenus() || opts.manual) _updateOsmStatusUI(d);
      return null;
    }
    if (!opts.quiet) {
      _clearOsmMapData(d, { statusKey: 'osmStatusOffline' });
      if (!d.isBrowsingMenus() || opts.manual) _updateOsmStatusUI(d);
      if (opts.manual && d.osmStatusText && d.osmStatusText.textContent) d.speakSystem(d.osmStatusText.textContent, true, null, true);
      if (!d.isBrowsingMenus()) d.renderUI();
    }
    return null;
  }

async function _fetchOsmMapForOrigin(d, forceOrigin = null, opts = {}) {
    const myFetchSeq = ++d.osmState.fetchSeq;
    const myMode = d.state.mode;
    const myPreset = d.state.osm.preset;
    if (d.state.osm.preset && d.getOfflinePresetMap(d.state.osm.preset)) {
      const frame = (d.state.mode === 'gps' && d.state.gpsOrigin) ? d.state.gpsOrigin : (forceOrigin || d.OSM_PRESETS[d.state.osm.preset]);
      return _applyOfflinePresetPaths(d, d.state.osm.preset, frame, Object.assign({ fallbackToPresetOrigin: true }, opts));
    }
    const { validatedPresetId, allowedNetworkOrigin, frameOrigin, cacheKey, queryRadius } = _resolveOsmFetchParams(d, forceOrigin, opts);

    if (!opts.quiet) {
      d.state.osm.statusKey = 'osmLoading';
      d.state.osm.statusArgs = [];
      if (!d.isBrowsingMenus() || opts.manual) _updateOsmStatusUI(d);
    }
    d.state.osm.lastAutoFetchAt = d.nowPerf();

    try {
      const fetchSpec = _getOsmDataOrFetchPromise(d, validatedPresetId, allowedNetworkOrigin, queryRadius);
      const data = fetchSpec.isAsync ? await fetchSpec.value : fetchSpec.value;
      if (_isOsmFetchStale(d, myFetchSeq, myMode, myPreset)) return null;
      const parsed = d.parseOverpassToLocalMap(data, frameOrigin);
      if (opts.preserveExistingOnError && d.state.osm.active && _countParsedOsmFeatures(parsed) === 0) {
        return null;
      }
      d.GpsNav.writeOsmCache(d.safeStore, cacheKey, Object.assign({}, parsed, { origin: { lat: frameOrigin.lat, lon: frameOrigin.lon } }), { storageKey: d.OSM_CACHE_KEY, maxEntries: 4, nowMs: d.nowEpoch() });
      return _finalizeOsmLoadSuccess(d, parsed, frameOrigin, queryRadius, opts, true);
    } catch (err) {
      if (_isOsmFetchStale(d, myFetchSeq, myMode, myPreset)) return null;
      return _handleOsmFetchFailure(d, cacheKey, frameOrigin, queryRadius, opts);
    }
  }

  class SessionOutdoorController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createSessionOutdoorController: deps object is required');
      }
      this.deps = Object.assign({}, deps, { osmState: { fetchSeq: 0 } });
    }

    invalidatePendingOsmFetches() { return _invalidatePendingOsmFetches(this.deps); }
    applyOfflinePresetPaths(presetKey, frameOrigin, opts = {}) { return _applyOfflinePresetPaths(this.deps, presetKey, frameOrigin, opts); }
    clearOsmMapData(opts = {}) { return _clearOsmMapData(this.deps, opts); }
    applyOsmDataToState(parsed, origin) { return _applyOsmDataToState(this.deps, parsed, origin); }
    isPointSafe(x, y, forSpawn = true, requireParkOrPath = true) { return _isPointSafe(this.deps, x, y, forSpawn, requireParkOrPath); }
    updateGpsStatusUI() { return _updateGpsStatusUI(this.deps); }
    isOutdoorCircularRadiusActive() { return _isOutdoorCircularRadiusActive(this.deps); }
    syncOutdoorModeUI() { return _syncOutdoorModeUI(this.deps); }
    updateOsmStatusUI() { return _updateOsmStatusUI(this.deps); }
    fetchOsmMapForOrigin(forceOrigin = null, opts = {}) { return _fetchOsmMapForOrigin(this.deps, forceOrigin, opts); }

    reset() {
      this.invalidatePendingOsmFetches();
    }

    dispose() {
      this.reset();
    }
  }

  function createSessionOutdoorController(deps) {
    return new SessionOutdoorController(deps);
  }

  const api = { createSessionOutdoorController, SessionOutdoorController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.SessionOutdoor = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

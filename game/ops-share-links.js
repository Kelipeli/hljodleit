/**
 * @module game/ops-share-links
 * Offline-safe compact share link encoding, import/export, and validation for custom zones and linear routes.
 *
 * Extracted in Assignment 8D Wave 1 (ADR-001 flat two-tier UMD layout).
 * Exports:
 *   - createShareLinksController(deps) -> { buildShareLink, deliverShareLink, shareCustomZoneById, shareLinearRouteById, openOutdoorImport, closeOutdoorImport, importOutdoorShareString, showShareImportBanner, hideShareImportBanner, tryImportShareFromUrl, reset, dispose }
 */
(function (root) {
  'use strict';

  function createShareLinksController(deps) {
    if (!deps || typeof deps !== 'object') {
      throw new Error('createShareLinksController: deps object is required');
    }
    const {
      state, t, speakSystem, focusSafely, isFocusInside, setTextIfChanged, playHeadsetAck,
      Geo, OSM_PRESETS, computeLatLonPathMeters, computePolygonMetrics, decodeOutdoorSharePayload,
      encodeOutdoorSharePayload, gpsToMeters, isHomePortalActive, isPolygonSelfIntersecting,
      metersOffsetToLatLon, nowEpoch, savePrefs, spawnParkTargets, syncOutdoorModeUI, renderUI,
      loadCustomZoneById, loadLinearRouteById, loadSavedCustomZones, loadSavedLinearRoutes,
      saveCustomZoneRecord, saveLinearRouteRecord, renderCustomZoneUI, renderLinearRouteUI,
      setLastCustomZonesSig, setLastLinearRoutesSig,
      getBtnStart, getBtnZoneStart, getBtnLinearStart, getOutdoorImportInput, getOutdoorImportRow,
      getShareImportBanner, getShareImportBannerText
    } = deps;

  function buildShareLink(code) {
    try {
      if (typeof location !== 'undefined' && location.protocol && location.protocol.startsWith('http')) {
        const base = `${location.origin}${location.pathname}`;
        return `${base}?share=${code}`;
      }
    } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    return `https://kelipeli.github.io/hljodleit/?share=${code}`;
  }

  function deliverShareLink(name, code) {
    const url = buildShareLink(code);
    state.lastShareUrl = url;
    const L = t();
    if (typeof navigator.share === 'function') {
      try {
        navigator.share({ title: name, url }).catch((err) => { void err; });
      } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    }
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        Promise.resolve(navigator.clipboard.writeText(url)).then(
          () => {
            if (typeof playHeadsetAck === 'function') playHeadsetAck();
            speakSystem(L.msgShareCopied(name), true);
          },
          () => {
            speakSystem(L.msgShareReady(name), true);
          }
        );
        return url;
      } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    }
    speakSystem(L.msgShareReady(name), true);
    return url;
  }

  function shareCustomZoneById(id) {
    const found = loadSavedCustomZones().find((z) => z.id === id);
    if (!found || !Array.isArray(found.corners) || found.corners.length < 3) return null;
    // Privacy invariant: export ONLY relative meter geometry (zero GPS lat/lon coordinates)
    const origin = found.corners[0];
    const relCorners = found.corners.map((p) => {
      const m = gpsToMeters(p.lat, p.lon, origin);
      return [Math.round(m.x * 10) / 10, Math.round(m.y * 10) / 10];
    });
    const hM = found.home ? gpsToMeters(found.home.lat, found.home.lon, origin) : { x: 0, y: 0 };
    const code = encodeOutdoorSharePayload({
      v: 2,
      t: 'z',
      n: String(found.name || '').slice(0, 32),
      hm: found.homeMode === 'here' ? 'h' : 'c',
      m: relCorners,
      ho: [Math.round(hM.x * 10) / 10, Math.round(hM.y * 10) / 10]
    });
    return deliverShareLink(found.name, code);
  }

  function shareLinearRouteById(id) {
    const found = loadSavedLinearRoutes().find((r) => r.id === id);
    if (!found || !Array.isArray(found.points) || found.points.length < 2) return null;
    // Privacy invariant: export ONLY relative meter geometry (zero GPS lat/lon coordinates)
    const origin = found.points[0];
    const relPts = found.points.map((pt) => {
      const m = gpsToMeters(pt.lat, pt.lon, origin);
      return [Math.round(m.x * 10) / 10, Math.round(m.y * 10) / 10];
    });
    const code = encodeOutdoorSharePayload({
      v: 2,
      t: 'r',
      n: String(found.name || '').slice(0, 32),
      a: [25, 45, 90].includes(found.turnAngleDeg) ? found.turnAngleDeg : 25,
      m: relPts
    });
    return deliverShareLink(found.name, code);
  }

  let outdoorImportReturnEl = null;
  function openOutdoorImport(returnEl = null) {
    outdoorImportReturnEl = returnEl;
    if (getOutdoorImportRow()) getOutdoorImportRow().classList.remove('hidden');
    if (getOutdoorImportInput()) {
      getOutdoorImportInput().value = '';
      focusSafely(getOutdoorImportInput());
    }
  }

  function closeOutdoorImport(restoreFocus = true) {
    const hadFocus = isFocusInside(getOutdoorImportRow());
    if (getOutdoorImportRow()) getOutdoorImportRow().classList.add('hidden');
    if (getOutdoorImportInput()) getOutdoorImportInput().value = '';
    if (restoreFocus && hadFocus) {
      const fallback = state.outdoorAreaMode === 'linear' ? getBtnLinearStart() : getBtnZoneStart();
      if (outdoorImportReturnEl) focusSafely(outdoorImportReturnEl);
      else if (fallback) focusSafely(fallback);
    }
    outdoorImportReturnEl = null;
  }

  function importOutdoorShareString(raw, opts = {}) {
    const L = t();
    const data = decodeOutdoorSharePayload(raw);
    if (!data || (data.v !== 1 && data.v !== 2) || (data.t !== 'z' && data.t !== 'r')) {
      if (!opts.silent) speakSystem(L.msgImportInvalid, true);
      return false;
    }
    const safeName = String(data.n || '').trim().slice(0, 32);
    const localAnchor = state.gpsOrigin || OSM_PRESETS.klambratun;

    if (data.t === 'z') {
      const rawPts = data.v === 2 ? data.m : data.c;
      if (!Array.isArray(rawPts) || rawPts.length < 3 || rawPts.length > 8) {
        if (!opts.silent) speakSystem(L.msgImportInvalid, true);
        return false;
      }
      const corners = [];
      for (const pair of rawPts) {
        if (!Array.isArray(pair) || pair.length < 2) { if (!opts.silent) speakSystem(L.msgImportInvalid, true); return false; }
        const a = Number(pair[0]), b = Number(pair[1]);
        if (!Number.isFinite(a) || !Number.isFinite(b)) {
          if (!opts.silent) speakSystem(L.msgImportInvalid, true);
          return false;
        }
        if (data.v === 2) {
          if (Math.abs(a) > 2000 || Math.abs(b) > 2000) { if (!opts.silent) speakSystem(L.msgImportInvalid, true); return false; }
          corners.push(metersOffsetToLatLon(a, b, localAnchor));
        } else {
          if (Math.abs(a) > 90 || Math.abs(b) > 180) { if (!opts.silent) speakSystem(L.msgImportInvalid, true); return false; }
          corners.push({ lat: a, lon: b });
        }
      }
      const localDraft = corners.map((c) => gpsToMeters(c.lat, c.lon, corners[0]));
      if (isPolygonSelfIntersecting(localDraft)) {
        if (!opts.silent) speakSystem(L.msgImportInvalid, true);
        return false;
      }
      const metrics = computePolygonMetrics(localDraft);
      if (!metrics || metrics.areaM2 < 25) {
        if (!opts.silent) speakSystem(L.msgImportInvalid, true);
        return false;
      }
      const impCtr = metrics.safeCenter || metrics.centroid;
      let home = metersOffsetToLatLon(impCtr.x, impCtr.y, corners[0]);
      if (data.v === 2 && Array.isArray(data.ho) && data.ho.length >= 2) {
        const hx = Number(data.ho[0]), hy = Number(data.ho[1]);
        if (Number.isFinite(hx) && Number.isFinite(hy) && Geo.pointInPolygon(hx, hy, localDraft)) {
          home = metersOffsetToLatLon(hx, hy, corners[0]);
        }
      } else if (data.v === 1 && Array.isArray(data.h) && data.h.length >= 2) {
        const hLat = Number(data.h[0]), hLon = Number(data.h[1]);
        if (Number.isFinite(hLat) && Number.isFinite(hLon) && Math.abs(hLat) <= 90 && Math.abs(hLon) <= 180) {
          const hLocal = gpsToMeters(hLat, hLon, corners[0]);
          if (Geo.pointInPolygon(hLocal.x, hLocal.y, localDraft)) {
            home = { lat: hLat, lon: hLon };
          }
        }
      }
      const zoneGeomSig = (pts) => {
        if (!Array.isArray(pts) || !pts.length) return '';
        const p0 = pts[0];
        return pts.map((c) => {
          const m = gpsToMeters(c.lat, c.lon, p0);
          return `${Math.round(m.x * 2)},${Math.round(m.y * 2)}`;
        }).join(';');
      };
      const existingZones = loadSavedCustomZones();
      const targetSig = zoneGeomSig(corners);
      const dupZone = existingZones.find((z) => z && zoneGeomSig(z.corners) === targetSig);
      const zone = {
        id: dupZone ? dupZone.id : `cz-imp-${nowEpoch().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name: safeName || L.customZoneDefaultName(existingZones.length + 1),
        corners,
        home,
        homeMode: data.hm === 'h' ? 'here' : 'center',
        widthM: metrics.widthM,
        heightM: metrics.heightM,
        areaM2: metrics.areaM2,
        createdAt: nowEpoch()
      };
      if (!saveCustomZoneRecord(zone)) {
        if (!opts.silent) speakSystem(L.msgSaveFailed, true);
        return false;
      }
      setLastCustomZonesSig('');
      loadCustomZoneById(zone.id, { silent: true });
      state.outdoorAreaMode = 'custom';
      syncOutdoorModeUI();
      savePrefs();
      if (state.mode !== 'indoor' && state.tutorialStep === 0) {
        spawnParkTargets(false, { keepParkCenter: true });
      }
      closeOutdoorImport(false);
      renderCustomZoneUI();
      renderUI(undefined, true);
      const okMsg = L.msgImportZoneOk(zone.name, zone.widthM, zone.heightM);
      if (opts.showBanner) showShareImportBanner(okMsg);
      if (!opts.silent) speakSystem(okMsg, true);
      if (!opts.silent && !opts.showBanner && getBtnZoneStart()) focusSafely(getBtnZoneStart());
      return true;
    }

    // Linear Route import ('r')
    const rawRoutePts = data.v === 2 ? data.m : data.p;
    if (!Array.isArray(rawRoutePts) || rawRoutePts.length < 2 || rawRoutePts.length > 200) {
      if (!opts.silent) speakSystem(L.msgImportInvalid, true);
      return false;
    }
    const points = [];
    for (const pair of rawRoutePts) {
      if (!Array.isArray(pair) || pair.length < 2) { if (!opts.silent) speakSystem(L.msgImportInvalid, true); return false; }
      const a = Number(pair[0]), b = Number(pair[1]);
      if (!Number.isFinite(a) || !Number.isFinite(b)) {
        if (!opts.silent) speakSystem(L.msgImportInvalid, true);
        return false;
      }
      if (data.v === 2) {
        if (Math.abs(a) > 5000 || Math.abs(b) > 5000) { if (!opts.silent) speakSystem(L.msgImportInvalid, true); return false; }
        points.push(metersOffsetToLatLon(a, b, localAnchor));
      } else {
        if (Math.abs(a) > 90 || Math.abs(b) > 180) { if (!opts.silent) speakSystem(L.msgImportInvalid, true); return false; }
        points.push({ lat: a, lon: b });
      }
    }
    const lenM = computeLatLonPathMeters(points);
    if (lenM < 10) {
      if (!opts.silent) speakSystem(L.msgImportInvalid, true);
      return false;
    }
    const routeGeomSig = (pts) => {
      if (!Array.isArray(pts) || !pts.length) return '';
      const p0 = pts[0];
      return pts.map((c) => {
        const m = gpsToMeters(c.lat, c.lon, p0);
        return `${Math.round(m.x * 2)},${Math.round(m.y * 2)}`;
      }).join(';');
    };
    const existingRoutes = loadSavedLinearRoutes();
    const routeTargetSig = routeGeomSig(points);
    const dupRoute = existingRoutes.find((r) => r && routeGeomSig(r.points) === routeTargetSig);
    const route = {
      id: dupRoute ? dupRoute.id : `lr-imp-${nowEpoch().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: safeName || L.linearRouteDefaultName(existingRoutes.length + 1),
      points,
      turnAngleDeg: [25, 45, 90].includes(Number(data.a)) ? Number(data.a) : 25,
      lengthM: Math.round(lenM),
      createdAt: nowEpoch()
    };
    if (!saveLinearRouteRecord(route)) {
      if (!opts.silent) speakSystem(L.msgSaveFailed, true);
      return false;
    }
    setLastLinearRoutesSig('');
    loadLinearRouteById(route.id, { silent: true });
    state.outdoorAreaMode = 'linear';
    syncOutdoorModeUI();
    savePrefs();
    if (state.mode !== 'indoor' && state.tutorialStep === 0) {
      spawnParkTargets(false, { keepParkCenter: isHomePortalActive() });
    }
    closeOutdoorImport(false);
    renderLinearRouteUI();
    renderUI(undefined, true);
    const okMsg = L.msgImportRouteOk(route.name, route.lengthM);
    if (opts.showBanner) showShareImportBanner(okMsg);
    if (!opts.silent) speakSystem(okMsg, true);
    if (!opts.silent && !opts.showBanner && getBtnLinearStart()) focusSafely(getBtnLinearStart());
    return true;
  }

  function showShareImportBanner(msg) {
    if (!getShareImportBanner() || !getShareImportBannerText()) return;
    setTextIfChanged(getShareImportBannerText(), msg);
    getShareImportBanner().classList.remove('hidden');
  }

  function hideShareImportBanner(restoreFocus = false) {
    const hadFocus = isFocusInside(getShareImportBanner());
    if (getShareImportBanner()) getShareImportBanner().classList.add('hidden');
    if (restoreFocus && hadFocus && getBtnStart()) focusSafely(getBtnStart());
  }

  function tryImportShareFromUrl() {
    try {
      const search = (typeof location !== 'undefined' && (location.search || location.hash)) || '';
      if (!/[?#&]share=/.test(search)) return false;
      const ok = importOutdoorShareString(search, { silent: false, showBanner: true });
      if (ok && typeof history !== 'undefined' && typeof history.replaceState === 'function') {
        try { history.replaceState(null, '', location.pathname); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      }
      return ok;
    } catch (_) {
      return false;
    }
  }

    function reset() {
      hideShareImportBanner();
    }

    function dispose() {
      reset();
    }

    return {
      buildShareLink,
      deliverShareLink,
      shareCustomZoneById,
      shareLinearRouteById,
      openOutdoorImport,
      closeOutdoorImport,
      importOutdoorShareString,
      showShareImportBanner,
      hideShareImportBanner,
      tryImportShareFromUrl,
      reset,
      dispose
    };
  }

  const api = { createShareLinksController };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.OpsShareLinks = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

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

  function _buildShareLink(_c, code) {
    try {
      if (typeof location !== 'undefined' && location.protocol && location.protocol.startsWith('http')) {
        const base = `${location.origin}${location.pathname}`;
        return `${base}?share=${code}`;
      }
    } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    return `https://kelipeli.github.io/hljodleit/?share=${code}`;
  }

  function _deliverShareLink(_c, name, code) {
    const url = _buildShareLink(_c, code);
    _c.deps.state.lastShareUrl = url;
    const L = _c.deps.t();
    if (typeof navigator.share === 'function') {
      try {
        navigator.share({ title: name, url }).catch((err) => { void err; });
      } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    }
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        Promise.resolve(navigator.clipboard.writeText(url)).then(
          () => {
            if (typeof _c.deps.playHeadsetAck === 'function') _c.deps.playHeadsetAck();
            _c.deps.speakSystem(L.msgShareCopied(name), true);
          },
          () => {
            _c.deps.speakSystem(L.msgShareReady(name), true);
          }
        );
        return url;
      } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    }
    _c.deps.speakSystem(L.msgShareReady(name), true);
    return url;
  }

  function _shareCustomZoneById(_c, id) {
    const found = _c.deps.loadSavedCustomZones().find((z) => z.id === id);
    if (!found || !Array.isArray(found.corners) || found.corners.length < 3) return null;
    // Privacy invariant: export ONLY relative meter geometry (zero GPS lat/lon coordinates)
    const origin = found.corners[0];
    const relCorners = found.corners.map((p) => {
      const m = _c.deps.gpsToMeters(p.lat, p.lon, origin);
      return [Math.round(m.x * 10) / 10, Math.round(m.y * 10) / 10];
    });
    const hM = found.home ? _c.deps.gpsToMeters(found.home.lat, found.home.lon, origin) : { x: 0, y: 0 };
    const code = _c.deps.encodeOutdoorSharePayload({
      v: 2,
      t: 'z',
      n: String(found.name || '').slice(0, 32),
      hm: found.homeMode === 'here' ? 'h' : 'c',
      m: relCorners,
      ho: [Math.round(hM.x * 10) / 10, Math.round(hM.y * 10) / 10]
    });
    return _deliverShareLink(_c, found.name, code);
  }

  function _shareLinearRouteById(_c, id) {
    const found = _c.deps.loadSavedLinearRoutes().find((r) => r.id === id);
    if (!found || !Array.isArray(found.points) || found.points.length < 2) return null;
    // Privacy invariant: export ONLY relative meter geometry (zero GPS lat/lon coordinates)
    const origin = found.points[0];
    const relPts = found.points.map((pt) => {
      const m = _c.deps.gpsToMeters(pt.lat, pt.lon, origin);
      return [Math.round(m.x * 10) / 10, Math.round(m.y * 10) / 10];
    });
    const code = _c.deps.encodeOutdoorSharePayload({
      v: 2,
      t: 'r',
      n: String(found.name || '').slice(0, 32),
      a: [25, 45, 90].includes(found.turnAngleDeg) ? found.turnAngleDeg : 25,
      m: relPts
    });
    return _deliverShareLink(_c, found.name, code);
  }

  function _openOutdoorImport(_c, returnEl = null) {
    _c.outdoorImportReturnEl = returnEl;
    if (_c.deps.getOutdoorImportRow()) _c.deps.getOutdoorImportRow().classList.remove('hidden');
    if (_c.deps.getOutdoorImportInput()) {
      _c.deps.getOutdoorImportInput().value = '';
      _c.deps.focusSafely(_c.deps.getOutdoorImportInput());
    }
  }

  function _closeOutdoorImport(_c, restoreFocus = true) {
    const hadFocus = _c.deps.isFocusInside(_c.deps.getOutdoorImportRow());
    if (_c.deps.getOutdoorImportRow()) _c.deps.getOutdoorImportRow().classList.add('hidden');
    if (_c.deps.getOutdoorImportInput()) _c.deps.getOutdoorImportInput().value = '';
    if (restoreFocus && hadFocus) {
      const fallback = _c.deps.state.outdoorAreaMode === 'linear' ? _c.deps.getBtnLinearStart() : _c.deps.getBtnZoneStart();
      if (_c.outdoorImportReturnEl) _c.deps.focusSafely(_c.outdoorImportReturnEl);
      else if (fallback) _c.deps.focusSafely(fallback);
    }
    _c.outdoorImportReturnEl = null;
  }

  function _importOutdoorShareString(_c, raw, opts = {}) {
    const L = _c.deps.t();
    const data = _c.deps.decodeOutdoorSharePayload(raw);
    if (!data || (data.v !== 1 && data.v !== 2) || (data.t !== 'z' && data.t !== 'r')) {
      if (!opts.silent) _c.deps.speakSystem(L.msgImportInvalid, true);
      return false;
    }
    const safeName = String(data.n || '').trim().slice(0, 32);
    const localAnchor = _c.deps.state.gpsOrigin || _c.deps.OSM_PRESETS.klambratun;

    if (data.t === 'z') {
      const rawPts = data.v === 2 ? data.m : data.c;
      if (!Array.isArray(rawPts) || rawPts.length < 3 || rawPts.length > 8) {
        if (!opts.silent) _c.deps.speakSystem(L.msgImportInvalid, true);
        return false;
      }
      const corners = [];
      for (const pair of rawPts) {
        if (!Array.isArray(pair) || pair.length < 2) { if (!opts.silent) _c.deps.speakSystem(L.msgImportInvalid, true); return false; }
        const a = Number(pair[0]), b = Number(pair[1]);
        if (!Number.isFinite(a) || !Number.isFinite(b)) {
          if (!opts.silent) _c.deps.speakSystem(L.msgImportInvalid, true);
          return false;
        }
        if (data.v === 2) {
          if (Math.abs(a) > 2000 || Math.abs(b) > 2000) { if (!opts.silent) _c.deps.speakSystem(L.msgImportInvalid, true); return false; }
          corners.push(_c.deps.metersOffsetToLatLon(a, b, localAnchor));
        } else {
          if (Math.abs(a) > 90 || Math.abs(b) > 180) { if (!opts.silent) _c.deps.speakSystem(L.msgImportInvalid, true); return false; }
          corners.push({ lat: a, lon: b });
        }
      }
      const localDraft = corners.map((c) => _c.deps.gpsToMeters(c.lat, c.lon, corners[0]));
      if (_c.deps.isPolygonSelfIntersecting(localDraft)) {
        if (!opts.silent) _c.deps.speakSystem(L.msgImportInvalid, true);
        return false;
      }
      const metrics = _c.deps.computePolygonMetrics(localDraft);
      if (!metrics || metrics.areaM2 < 25) {
        if (!opts.silent) _c.deps.speakSystem(L.msgImportInvalid, true);
        return false;
      }
      const impCtr = metrics.safeCenter || metrics.centroid;
      let home = _c.deps.metersOffsetToLatLon(impCtr.x, impCtr.y, corners[0]);
      if (data.v === 2 && Array.isArray(data.ho) && data.ho.length >= 2) {
        const hx = Number(data.ho[0]), hy = Number(data.ho[1]);
        if (Number.isFinite(hx) && Number.isFinite(hy) && _c.deps.Geo.pointInPolygon(hx, hy, localDraft)) {
          home = _c.deps.metersOffsetToLatLon(hx, hy, corners[0]);
        }
      } else if (data.v === 1 && Array.isArray(data.h) && data.h.length >= 2) {
        const hLat = Number(data.h[0]), hLon = Number(data.h[1]);
        if (Number.isFinite(hLat) && Number.isFinite(hLon) && Math.abs(hLat) <= 90 && Math.abs(hLon) <= 180) {
          const hLocal = _c.deps.gpsToMeters(hLat, hLon, corners[0]);
          if (_c.deps.Geo.pointInPolygon(hLocal.x, hLocal.y, localDraft)) {
            home = { lat: hLat, lon: hLon };
          }
        }
      }
      const zoneGeomSig = (pts) => {
        if (!Array.isArray(pts) || !pts.length) return '';
        const p0 = pts[0];
        return pts.map((c) => {
          const m = _c.deps.gpsToMeters(c.lat, c.lon, p0);
          return `${Math.round(m.x * 2)},${Math.round(m.y * 2)}`;
        }).join(';');
      };
      const existingZones = _c.deps.loadSavedCustomZones();
      const targetSig = zoneGeomSig(corners);
      const dupZone = existingZones.find((z) => z && zoneGeomSig(z.corners) === targetSig);
      const zone = {
        id: dupZone ? dupZone.id : `cz-imp-${_c.deps.nowEpoch().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name: safeName || L.customZoneDefaultName(existingZones.length + 1),
        corners,
        home,
        homeMode: data.hm === 'h' ? 'here' : 'center',
        widthM: metrics.widthM,
        heightM: metrics.heightM,
        areaM2: metrics.areaM2,
        createdAt: _c.deps.nowEpoch()
      };
      if (!_c.deps.saveCustomZoneRecord(zone)) {
        if (!opts.silent) _c.deps.speakSystem(L.msgSaveFailed, true);
        return false;
      }
      _c.deps.setLastCustomZonesSig('');
      _c.deps.loadCustomZoneById(zone.id, { silent: true });
      _c.deps.state.outdoorAreaMode = 'custom';
      _c.deps.syncOutdoorModeUI();
      _c.deps.savePrefs();
      if (_c.deps.state.mode !== 'indoor' && _c.deps.state.tutorialStep === 0) {
        _c.deps.spawnParkTargets(false, { keepParkCenter: true });
      }
      _closeOutdoorImport(_c, false);
      _c.deps.renderCustomZoneUI();
      _c.deps.renderUI(undefined, true);
      const okMsg = L.msgImportZoneOk(zone.name, zone.widthM, zone.heightM);
      if (opts.showBanner) _showShareImportBanner(_c, okMsg);
      if (!opts.silent) _c.deps.speakSystem(okMsg, true);
      if (!opts.silent && !opts.showBanner && _c.deps.getBtnZoneStart()) _c.deps.focusSafely(_c.deps.getBtnZoneStart());
      return true;
    }

    // Linear Route import ('r')
    const rawRoutePts = data.v === 2 ? data.m : data.p;
    if (!Array.isArray(rawRoutePts) || rawRoutePts.length < 2 || rawRoutePts.length > 200) {
      if (!opts.silent) _c.deps.speakSystem(L.msgImportInvalid, true);
      return false;
    }
    const points = [];
    for (const pair of rawRoutePts) {
      if (!Array.isArray(pair) || pair.length < 2) { if (!opts.silent) _c.deps.speakSystem(L.msgImportInvalid, true); return false; }
      const a = Number(pair[0]), b = Number(pair[1]);
      if (!Number.isFinite(a) || !Number.isFinite(b)) {
        if (!opts.silent) _c.deps.speakSystem(L.msgImportInvalid, true);
        return false;
      }
      if (data.v === 2) {
        if (Math.abs(a) > 5000 || Math.abs(b) > 5000) { if (!opts.silent) _c.deps.speakSystem(L.msgImportInvalid, true); return false; }
        points.push(_c.deps.metersOffsetToLatLon(a, b, localAnchor));
      } else {
        if (Math.abs(a) > 90 || Math.abs(b) > 180) { if (!opts.silent) _c.deps.speakSystem(L.msgImportInvalid, true); return false; }
        points.push({ lat: a, lon: b });
      }
    }
    const lenM = _c.deps.computeLatLonPathMeters(points);
    if (lenM < 10) {
      if (!opts.silent) _c.deps.speakSystem(L.msgImportInvalid, true);
      return false;
    }
    const routeGeomSig = (pts) => {
      if (!Array.isArray(pts) || !pts.length) return '';
      const p0 = pts[0];
      return pts.map((c) => {
        const m = _c.deps.gpsToMeters(c.lat, c.lon, p0);
        return `${Math.round(m.x * 2)},${Math.round(m.y * 2)}`;
      }).join(';');
    };
    const existingRoutes = _c.deps.loadSavedLinearRoutes();
    const routeTargetSig = routeGeomSig(points);
    const dupRoute = existingRoutes.find((r) => r && routeGeomSig(r.points) === routeTargetSig);
    const route = {
      id: dupRoute ? dupRoute.id : `lr-imp-${_c.deps.nowEpoch().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: safeName || L.linearRouteDefaultName(existingRoutes.length + 1),
      points,
      turnAngleDeg: [25, 45, 90].includes(Number(data.a)) ? Number(data.a) : 25,
      lengthM: Math.round(lenM),
      createdAt: _c.deps.nowEpoch()
    };
    if (!_c.deps.saveLinearRouteRecord(route)) {
      if (!opts.silent) _c.deps.speakSystem(L.msgSaveFailed, true);
      return false;
    }
    _c.deps.setLastLinearRoutesSig('');
    _c.deps.loadLinearRouteById(route.id, { silent: true });
    _c.deps.state.outdoorAreaMode = 'linear';
    _c.deps.syncOutdoorModeUI();
    _c.deps.savePrefs();
    if (_c.deps.state.mode !== 'indoor' && _c.deps.state.tutorialStep === 0) {
      _c.deps.spawnParkTargets(false, { keepParkCenter: _c.deps.isHomePortalActive() });
    }
    _closeOutdoorImport(_c, false);
    _c.deps.renderLinearRouteUI();
    _c.deps.renderUI(undefined, true);
    const okMsg = L.msgImportRouteOk(route.name, route.lengthM);
    if (opts.showBanner) _showShareImportBanner(_c, okMsg);
    if (!opts.silent) _c.deps.speakSystem(okMsg, true);
    if (!opts.silent && !opts.showBanner && _c.deps.getBtnLinearStart()) _c.deps.focusSafely(_c.deps.getBtnLinearStart());
    return true;
  }

  function _showShareImportBanner(_c, msg) {
    if (!_c.deps.getShareImportBanner() || !_c.deps.getShareImportBannerText()) return;
    _c.deps.setTextIfChanged(_c.deps.getShareImportBannerText(), msg);
    _c.deps.getShareImportBanner().classList.remove('hidden');
  }

  function _hideShareImportBanner(_c, restoreFocus = false) {
    const hadFocus = _c.deps.isFocusInside(_c.deps.getShareImportBanner());
    if (_c.deps.getShareImportBanner()) _c.deps.getShareImportBanner().classList.add('hidden');
    if (restoreFocus && hadFocus && _c.deps.getBtnStart()) _c.deps.focusSafely(_c.deps.getBtnStart());
  }

  function _tryImportShareFromUrl(_c) {
    try {
      const search = (typeof location !== 'undefined' && (location.search || location.hash)) || '';
      if (!/[?#&]share=/.test(search)) return false;
      const ok = _importOutdoorShareString(_c, search, { silent: false, showBanner: true });
      if (ok && typeof history !== 'undefined' && typeof history.replaceState === 'function') {
        try { history.replaceState(null, '', location.pathname); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      }
      return ok;
    } catch (_) {
      return false;
    }
  }

  function _reset(_c) {
      _hideShareImportBanner(_c);
    }

  function _dispose(_c) {
      _reset(_c);
    }

  function createShareLinksController(deps) {
    if (!deps || typeof deps !== 'object') {
      throw new Error('createShareLinksController: deps object is required');
    }
    const _c = { deps };
    _c.outdoorImportReturnEl = null;
    return {
      buildShareLink(code) { return _buildShareLink(_c, code); },
      deliverShareLink(name, code) { return _deliverShareLink(_c, name, code); },
      shareCustomZoneById(id) { return _shareCustomZoneById(_c, id); },
      shareLinearRouteById(id) { return _shareLinearRouteById(_c, id); },
      openOutdoorImport(returnEl = null) { return _openOutdoorImport(_c, returnEl); },
      closeOutdoorImport(restoreFocus = true) { return _closeOutdoorImport(_c, restoreFocus); },
      importOutdoorShareString(raw, opts = {}) { return _importOutdoorShareString(_c, raw, opts); },
      showShareImportBanner(msg) { return _showShareImportBanner(_c, msg); },
      hideShareImportBanner(restoreFocus = false) { return _hideShareImportBanner(_c, restoreFocus); },
      tryImportShareFromUrl() { return _tryImportShareFromUrl(_c); },
      reset() { return _reset(_c); },
      dispose() { return _dispose(_c); }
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

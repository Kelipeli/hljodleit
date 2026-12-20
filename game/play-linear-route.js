/**
 * @module game/play-linear-route
 * Linear/trail GPS route recording, auto turn detection, persistence, rendering, and activation.
 *
 * Extracted in Assignment 8D Wave 1 (ADR-001 flat two-tier UMD layout).
 * Exports:
 *   - createLinearRouteController(deps) -> { hasActiveLinearRoute, loadSavedLinearRoutes, saveLinearRouteRecord, reprojectActiveLinearRoute, renderLinearRouteUI, resetLinearRouteDraft, startLinearRouteRecording, cancelLinearRouteRecording, markLinearRoutePoint, undoLinearRoutePoint, feedLinearRouteGpsPoint, finishLinearRouteRecording, loadLinearRouteById, clearActiveLinearRoute, deleteLinearRouteById, clearLastLinearRoutesSig, reset, dispose }
 */
(function (root) {
  'use strict';

  function _hasActiveLinearRoute(_c) {
    return Boolean(_c.deps.state.linearRoute && _c.deps.state.linearRoute.activeRoute && Array.isArray(_c.deps.state.linearRoute.localLine) && _c.deps.state.linearRoute.localLine.length >= 2);
  }

  function _loadSavedLinearRoutes(_c) { return _c.deps.storage.loadSavedLinearRoutes((n) => _c.deps.t().linearRouteDefaultName(n)); }

  function _saveLinearRouteRecord(_c, route) { return _c.deps.storage.saveLinearRouteRecord(route, (n) => _c.deps.t().linearRouteDefaultName(n)); }

  function _reprojectActiveLinearRoute(_c, opts = {}) {
    const lr = _c.deps.state.linearRoute;
    if (!lr || !lr.activeRoute || !Array.isArray(lr.activeRoute.points) || lr.activeRoute.points.length < 2) {
      if (lr) lr.localLine = [];
      return false;
    }
    const hasRealOrigin = Boolean(_c.deps.state.gpsOrigin);
    if (!hasRealOrigin && _c.deps.state.mode === 'sim') {
      _c.deps.state.gpsOrigin = { lat: lr.activeRoute.points[0].lat, lon: lr.activeRoute.points[0].lon };
    }
    const origin = _c.deps.state.gpsOrigin || { lat: lr.activeRoute.points[0].lat, lon: lr.activeRoute.points[0].lon };
    lr.localLine = lr.activeRoute.points.map((p) => _c.deps.gpsToMeters(p.lat, p.lon, origin));
    lr.turnVertices = _c.deps.getPolylineTurnVertices(lr.localLine, 22);
    if (opts.anchorHome && _c.deps.state.mode !== 'indoor' && _c.deps.state.outdoorAreaMode === 'linear' && _c.deps.isHomePortalActive() && lr.localLine.length >= 2 && (hasRealOrigin || _c.deps.state.mode === 'sim')) {
      _c.deps.state.parkCenter = { x: lr.localLine[0].x, y: lr.localLine[0].y };
    }
    return true;
  }

  function _createLocalListenerRegistry() {
    const entries = [];
    function on(target, type, listener, options) {
      if (!target || typeof target.addEventListener !== 'function' || typeof listener !== 'function') {
        return function noopOff() {};
      }
      target.addEventListener(type, listener, options);
      const rec = { target, type, listener, options, active: true };
      entries.push(rec);
      return function off() {
        if (!rec.active) return;
        rec.active = false;
        if (typeof target.removeEventListener === 'function') {
          target.removeEventListener(type, listener, options);
        }
      };
    }
    function size() {
      let n = 0;
      for (let i = 0; i < entries.length; i++) if (entries[i].active) n += 1;
      return n;
    }
    function dispose() {
      while (entries.length > 0) {
        const rec = entries.pop();
        if (!rec.active) continue;
        rec.active = false;
        if (rec.target && typeof rec.target.removeEventListener === 'function') {
          rec.target.removeEventListener(rec.type, rec.listener, rec.options);
        }
      }
    }
    return { on, size, dispose, reset: dispose };
  }

  function _syncLinearRouteButtons(_c, L, lr, isRec, hasActive) {
    const d = _c.deps;
    if (d.getLinearTurnAngleSelect()) d.setValIfChanged(d.getLinearTurnAngleSelect(), String(lr.turnAngleDeg));
    if (d.getLinearRouteIdleRow()) d.getLinearRouteIdleRow().classList.toggle('hidden', isRec);
    if (d.getLinearClearActiveWrap()) d.getLinearClearActiveWrap().classList.toggle('hidden', !hasActive);
    if (d.getLinearRouteNameRow()) d.getLinearRouteNameRow().classList.toggle('hidden', !isRec);
    if (d.getLinearRouteRecordRow()) d.getLinearRouteRecordRow().classList.toggle('hidden', !isRec);
    if (d.getBtnLinearStart()) d.setLabelWithIcon(d.getBtnLinearStart(), L.btnLinearStart);
    if (d.getBtnLinearUseOsm()) d.setLabelWithIcon(d.getBtnLinearUseOsm(), L.btnLinearUseOsm);
    if (d.getBtnLinearImportToggle()) d.setTextIfChanged(d.getBtnLinearImportToggle(), L.importItemBtn);
    if (d.getBtnLinearMarkPt()) d.setLabelWithIcon(d.getBtnLinearMarkPt(), L.btnLinearMarkPt);
    const btnUndo = d.getBtnLinearUndoPt();
    if (btnUndo) {
      const disUndo = lr.draftPoints.length <= 1;
      if (btnUndo.disabled !== disUndo) btnUndo.disabled = disUndo;
      d.setLabelWithIcon(btnUndo, L.btnLinearUndoPt);
    }
    const btnFin = d.getBtnLinearFinish();
    if (btnFin) {
      const curPt = d.getCurrentEarthLatLon({ requireLiveFix: true });
      const previewPts = lr.draftPoints.length ? (curPt ? [...lr.draftPoints, curPt] : [...lr.draftPoints]) : [];
      const disFinish = d.computeLatLonPathMeters(previewPts) < 10;
      if (btnFin.disabled !== disFinish) btnFin.disabled = disFinish;
      d.setLabelWithIcon(btnFin, L.btnLinearFinish);
    }
    if (d.getBtnLinearCancel()) d.setTextIfChanged(d.getBtnLinearCancel(), L.btnLinearCancel);
    const nameInput = d.getLinearRouteNameInput();
    if (nameInput) {
      if (nameInput.placeholder !== L.linearRouteNamePlaceholder) nameInput.placeholder = L.linearRouteNamePlaceholder;
      d.setAttrIfChanged(nameInput, 'aria-label', L.linearRouteNameAria);
    }
  }

  function _updateLinearRouteStatusText(_c, L, lr, isRec, hasActive) {
    const d = _c.deps;
    const statusEl = d.getLinearRouteStatus();
    if (!statusEl) return;
    let txt;
    if (isRec) {
      const curPt = d.getCurrentEarthLatLon({ requireLiveFix: true });
      const previewPts = lr.draftPoints.length ? (curPt ? [...lr.draftPoints, curPt] : [...lr.draftPoints]) : [];
      const lenM = Math.round(d.computeLatLonPathMeters(previewPts));
      txt = L.linearRouteRecordingStatus(lr.draftPoints.length, lenM, lr.turnAngleDeg);
    } else if (hasActive) {
      const rt = lr.activeRoute;
      txt = L.linearRouteActiveStatus(rt.name, rt.points.length, rt.lengthM, rt.turnAngleDeg);
    } else {
      txt = L.linearRouteEmpty;
    }
    d.setTextIfChanged(statusEl, txt);
  }

  function _buildLinearRouteRow(_c, L, lr, rt) {
    const row = document.createElement('div');
    row.className = 'route-row';
    const isCur = lr.activeRouteId === rt.id;
    if (isCur) row.setAttribute('aria-current', 'true');
    const info = document.createElement('span');
    const activeTag = isCur ? ` (${L.activeBadge || 'Active'})` : '';
    info.textContent = `${rt.name}${activeTag} (${rt.points.length} • ${rt.lengthM} m)`;
    const actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.gap = '6px';
    const btnLoad = document.createElement('button');
    btnLoad.type = 'button';
    btnLoad.className = 'small';
    btnLoad.textContent = L.loadRouteBtn;
    btnLoad.setAttribute('aria-label', `${L.loadRouteBtn}: ${rt.name}`);
    _c.listenerReg.on(btnLoad, 'click', () => _loadLinearRouteById(_c, rt.id));
    const btnShare = document.createElement('button');
    btnShare.type = 'button';
    btnShare.className = 'small';
    btnShare.textContent = L.shareItemBtn;
    btnShare.setAttribute('aria-label', `${L.shareItemBtn}: ${rt.name}`);
    _c.listenerReg.on(btnShare, 'click', () => _c.deps.shareLinearRouteById(rt.id));
    const btnDel = document.createElement('button');
    btnDel.type = 'button';
    btnDel.className = 'small warn';
    btnDel.textContent = L.deleteRouteBtn;
    btnDel.setAttribute('aria-label', `${L.deleteRouteBtn}: ${rt.name}`);
    _c.listenerReg.on(btnDel, 'click', () => _deleteLinearRouteById(_c, rt.id));
    actions.appendChild(btnLoad);
    actions.appendChild(btnShare);
    actions.appendChild(btnDel);
    row.appendChild(info);
    row.appendChild(actions);
    return row;
  }

  function _renderLinearRouteList(_c, L, lr) {
    const listEl = _c.deps.getLinearRouteList();
    if (!listEl) return;
    const routes = _loadSavedLinearRoutes(_c);
    const sig = `${_c.deps.state.lang}|${lr.activeRouteId || ''}|${routes.map((r) => `${r.id}:${r.name}:${r.lengthM}:${r.points.length}`).join('|')}`;
    if (sig === _c.lastLinearRoutesSig) return;
    _c.lastLinearRoutesSig = sig;
    _c.listenerReg.dispose();
    listEl.innerHTML = '';
    routes.forEach((rt) => { listEl.appendChild(_buildLinearRouteRow(_c, L, lr, rt)); });
  }

  function _renderLinearRouteUI(_c) {
    const L = _c.deps.t();
    const lr = _c.deps.state.linearRoute;
    const isRec = !!lr.recording;
    const hasActive = _hasActiveLinearRoute(_c);
    _syncLinearRouteButtons(_c, L, lr, isRec, hasActive);
    _updateLinearRouteStatusText(_c, L, lr, isRec, hasActive);
    _renderLinearRouteList(_c, L, lr);
  }

  function _resetLinearRouteDraft(_c) {
    const lr = _c.deps.state.linearRoute;
    if (!lr || !lr.recording) return;
    lr.recording = false;
    lr.draftPoints = [];
    lr.refBearingDeg = null;
    lr.prevLegPt = null;
    _renderLinearRouteUI(_c);
    _c.deps.syncRecordingWakeAndMedia();
  }

  function _startLinearRouteRecording(_c) {
    if (_c.deps.state.mode !== 'gps') {
      _c.deps.explainRecordingGpsUnavailable();
      return false;
    }
    if (_c.deps.state.running) _c.deps.setGameRunning(false, false);
    if (typeof _c.deps.resetCustomZoneDraft === 'function') _c.deps.resetCustomZoneDraft();
    if (typeof _c.deps.closeOutdoorImport === 'function') _c.deps.closeOutdoorImport(false);
    const lr = _c.deps.state.linearRoute;
    lr.recording = true;
    lr.refBearingDeg = null;
    const startPt = _c.deps.getCurrentEarthLatLon({ requireLiveFix: true });
    if (startPt) {
      lr.draftPoints = [{ lat: startPt.lat, lon: startPt.lon, acc: startPt.acc, auto: false, hasRealGps: true }];
      lr.prevLegPt = { lat: startPt.lat, lon: startPt.lon };
      _renderLinearRouteUI(_c);
      _c.deps.syncRecordingWakeAndMedia();
      _c.deps.speakSystem(_c.deps.t().msgLinearStart(lr.turnAngleDeg), true);
    } else {
      lr.draftPoints = [];
      lr.prevLegPt = null;
      _renderLinearRouteUI(_c);
      _c.deps.syncRecordingWakeAndMedia();
      _c.deps.explainRecordingGpsUnavailable();
    }
    if (_c.deps.getBtnLinearMarkPt()) _c.deps.focusSafely(_c.deps.getBtnLinearMarkPt());
    return true;
  }

  function _cancelLinearRouteRecording(_c) {
    const hadFocus = _c.deps.isFocusInside(_c.deps.getLinearRouteRecordRow()) || _c.deps.isFocusInside(_c.deps.getLinearRouteNameRow());
    const lr = _c.deps.state.linearRoute;
    lr.recording = false;
    lr.draftPoints = [];
    lr.refBearingDeg = null;
    lr.prevLegPt = null;
    _renderLinearRouteUI(_c);
    _c.deps.syncRecordingWakeAndMedia();
    _c.deps.speakSystem(_c.deps.t().msgLinearCancelled, true);
    if (hadFocus && _c.deps.getBtnLinearStart()) _c.deps.focusSafely(_c.deps.getBtnLinearStart());
  }

  function _markLinearRoutePoint(_c, isManual = true) {
    const lr = _c.deps.state.linearRoute;
    if (!lr.recording) return false;
    const L = _c.deps.t();
    const cur = _c.deps.getCurrentEarthLatLon({ requireLiveFix: true });
    if (!cur) {
      if (isManual) _c.deps.explainRecordingGpsUnavailable();
      return false;
    }
    if (lr.draftPoints.length > 0) {
      const last = lr.draftPoints[lr.draftPoints.length - 1];
      const delta = _c.deps.gpsToMeters(cur.lat, cur.lon, last);
      if (Math.hypot(delta.x, delta.y) < 2.5) {
        if (isManual) _c.deps.speakSystem(L.msgLinearTooClose, true);
        return false;
      }
    }
    lr.draftPoints.push({ lat: cur.lat, lon: cur.lon, acc: cur.acc, auto: !isManual, hasRealGps: true });
    lr.refBearingDeg = null;
    lr.prevLegPt = { lat: cur.lat, lon: cur.lon };
    _c.deps.haptic(25);
    const lenM = Math.round(_c.deps.computeLatLonPathMeters(lr.draftPoints));
    if (isManual) _c.deps.speakSystem(L.msgLinearManualPt(lr.draftPoints.length, lenM), true);
    _renderLinearRouteUI(_c);
    if (_c.deps.state.showRadar || _c.deps.state.radarPeekActive) _c.deps.drawRadar();
    return true;
  }

  function _undoLinearRoutePoint(_c) {
    const lr = _c.deps.state.linearRoute;
    if (!lr.recording || lr.draftPoints.length <= 1) return false;
    lr.draftPoints.pop();
    const last = lr.draftPoints[lr.draftPoints.length - 1];
    lr.refBearingDeg = null;
    lr.prevLegPt = { lat: last.lat, lon: last.lon };
    _c.deps.speakSystem(_c.deps.t().msgLinearUndone(lr.draftPoints.length), true);
    _renderLinearRouteUI(_c);
    if (_c.deps.state.showRadar || _c.deps.state.radarPeekActive) _c.deps.drawRadar();
    return true;
  }

  function _feedLinearRouteGpsPoint(_c, lat, lon, acc = 5) {
    const lr = _c.deps.state.linearRoute;
    const res = _c.deps.GpsNav.stepLinearRouteRecorder(lr, lat, lon, acc);
    if (res.kind === 'turn') {
      _c.deps.playLinearAutoTurnPing();
      _c.deps.haptic(25);
      _c.deps.speakSystem(_c.deps.t().msgLinearAutoTurn(res.pointCount, Math.round(res.turnDelta)), false);
    }
    if (res.kind !== 'none' && res.kind !== 'low_accuracy' && res.kind !== 'pending_turn') {
      _renderLinearRouteUI(_c);
    }
    if (res.added && (_c.deps.state.showRadar || _c.deps.state.radarPeekActive)) _c.deps.drawRadar();
    return res.added;
  }

  function _finishLinearRouteRecording(_c) {
    const lr = _c.deps.state.linearRoute;
    const L = _c.deps.t();
    if (!lr.recording) return false;
    const rawPts = lr.draftPoints.map((p) => ({ lat: p.lat, lon: p.lon, auto: p.auto !== false }));
    const endPt = _c.deps.getCurrentEarthLatLon({ requireLiveFix: true });
    if (endPt) {
      if (rawPts.length > 0) {
        const last = rawPts[rawPts.length - 1];
        const dEnd = _c.deps.gpsToMeters(endPt.lat, endPt.lon, last);
        if (Math.hypot(dEnd.x, dEnd.y) >= 3.0) {
          rawPts.push({ lat: endPt.lat, lon: endPt.lon, auto: false });
        }
      }
    }
    const pts = _c.deps.simplifyLinearRoutePoints(rawPts, 1.5);
    const totalM = _c.deps.computeLatLonPathMeters(pts);
    if (pts.length < 2 || totalM < 10) {
      _c.deps.speakSystem(L.msgLinearTooShort, true);
      return false;
    }

    const hadFocus = _c.deps.isFocusInside(_c.deps.getLinearRouteRecordRow()) || _c.deps.isFocusInside(_c.deps.getLinearRouteNameRow());
    const existingCount = _loadSavedLinearRoutes(_c).length;
    const rawName = _c.deps.getLinearRouteNameInput() ? _c.deps.getLinearRouteNameInput().value.trim() : '';
    const name = rawName || L.linearRouteDefaultName(existingCount + 1);
    const route = {
      id: `lr-${_c.deps.nowEpoch()}`,
      name,
      points: pts,
      turnAngleDeg: lr.turnAngleDeg,
      lengthM: Math.round(totalM),
      createdAt: _c.deps.nowEpoch()
    };

    if (!_saveLinearRouteRecord(_c, route)) {
      _c.deps.speakSystem(L.msgSaveFailed, true);
      return false;
    }
    lr.recording = false;
    lr.draftPoints = [];
    lr.refBearingDeg = null;
    lr.prevLegPt = null;
    lr.activeRouteId = route.id;
    lr.activeRoute = route;
    lr.lastEndpointReached = null;
    lr.leftStartEnough = false;
    lr.lastEndAnnouncedAt = 0;
    lr.announcedTurnKeys = {};
    lr.lastTurnCueAt = 0;
    if (_c.deps.getLinearRouteNameInput()) _c.deps.getLinearRouteNameInput().value = '';
    _c.deps.syncRecordingWakeAndMedia();

    _c.deps.state.outdoorAreaMode = 'linear';
    _reprojectActiveLinearRoute(_c, { anchorHome: true });
    _c.deps.syncOutdoorModeUI();
    _c.deps.savePrefs();
    if (_c.deps.state.mode !== 'indoor' && _c.deps.state.tutorialStep === 0) {
      _c.deps.spawnParkTargets(false, { keepParkCenter: _c.deps.isHomePortalActive() });
    }
    _c.lastLinearRoutesSig = '';
    _renderLinearRouteUI(_c);
    _c.deps.renderUI(undefined, true);
    _c.deps.speakSystem(L.msgLinearSaved(route.name, route.points.length, route.lengthM), true);
    if (hadFocus && _c.deps.getBtnLinearStart()) _c.deps.focusSafely(_c.deps.getBtnLinearStart());
    return true;
  }

  function _loadLinearRouteById(_c, id, opts = {}) {
    const routes = _loadSavedLinearRoutes(_c);
    const found = routes.find((r) => r.id === id);
    if (!found) return false;
    const lr = _c.deps.state.linearRoute;
    lr.recording = false;
    lr.draftPoints = [];
    lr.refBearingDeg = null;
    lr.prevLegPt = null;
    lr.activeRouteId = found.id;
    lr.activeRoute = found;
    lr.lastEndpointReached = null;
    lr.leftStartEnough = false;
    lr.lastEndAnnouncedAt = 0;
    lr.announcedTurnKeys = {};
    lr.lastTurnCueAt = 0;
    _c.deps.syncRecordingWakeAndMedia();
    if (!opts.silent) {
      _c.deps.state.outdoorAreaMode = 'linear';
    }
    _reprojectActiveLinearRoute(_c, { anchorHome: !opts.silent || _c.deps.state.outdoorAreaMode === 'linear' });
    if (!opts.silent) {
      _c.deps.syncOutdoorModeUI();
      _c.deps.savePrefs();
      if (_c.deps.state.mode !== 'indoor' && _c.deps.state.tutorialStep === 0) {
        _c.deps.spawnParkTargets(false, { keepParkCenter: _c.deps.isHomePortalActive() });
      }
      _c.deps.speakSystem(_c.deps.t().msgLinearLoaded(found.name, found.lengthM), true);
    }
    _c.lastLinearRoutesSig = '';
    _renderLinearRouteUI(_c);
    _c.deps.renderUI(undefined, true);
    return true;
  }

  function _clearActiveLinearRoute(_c) {
    const hadFocus = _c.deps.isFocusInside(_c.deps.getLinearClearActiveWrap());
    const lr = _c.deps.state.linearRoute;
    lr.activeRouteId = null;
    lr.activeRoute = null;
    lr.localLine = [];
    lr.turnVertices = [];
    lr.announcedTurnKeys = {};
    lr.lastEndpointReached = null;
    lr.leftStartEnough = false;
    _c.deps.savePrefs();
    _c.lastLinearRoutesSig = '';
    _renderLinearRouteUI(_c);
    _c.deps.updateGpsStatusUI();
    if (_c.deps.state.mode !== 'indoor' && _c.deps.state.outdoorAreaMode === 'linear' && _c.deps.state.tutorialStep === 0) {
      _c.deps.spawnParkTargets(false);
    }
    _c.deps.renderUI(undefined, true);
    _c.deps.speakSystem(_c.deps.t().msgLinearUseOsm, true);
    if (hadFocus && _c.deps.getBtnLinearStart()) _c.deps.focusSafely(_c.deps.getBtnLinearStart());
  }

  function _deleteLinearRouteById(_c, id) {
    const hadFocus = _c.deps.isFocusInside(_c.deps.getLinearRouteList());
    _c.deps.storage.deleteLinearRouteRecord(id, (n) => _c.deps.t().linearRouteDefaultName(n));
    const deletedActive = _c.deps.state.linearRoute.activeRouteId === id;
    if (deletedActive) {
      _c.deps.state.linearRoute.activeRouteId = null;
      _c.deps.state.linearRoute.activeRoute = null;
      _c.deps.state.linearRoute.localLine = [];
      _c.deps.state.linearRoute.turnVertices = [];
      _c.deps.state.linearRoute.announcedTurnKeys = {};
      _c.deps.state.linearRoute.lastEndpointReached = null;
      _c.deps.state.linearRoute.leftStartEnough = false;
      _c.deps.savePrefs();
    }
    _c.lastLinearRoutesSig = '';
    _renderLinearRouteUI(_c);
    if (deletedActive && _c.deps.state.mode !== 'indoor' && _c.deps.state.tutorialStep === 0 && (_c.deps.state.targets.length > 0 || _c.deps.state.running)) {
      _c.deps.spawnParkTargets(false);
    }
    _c.deps.updateGpsStatusUI();
    _c.deps.renderUI(undefined, true);
    _c.deps.speakSystem(_c.deps.t().msgLinearDeleted, true);
    if (hadFocus && _c.deps.getBtnLinearStart()) _c.deps.focusSafely(_c.deps.getBtnLinearStart());
  }

  function _clearLastLinearRoutesSig(_c) { _c.lastLinearRoutesSig = ""; }

  function _reset(_c) {
      _c.listenerReg.dispose();
      _clearLastLinearRoutesSig(_c);
      _resetLinearRouteDraft(_c);
    }

  function _dispose(_c) {
      _reset(_c);
    }

  function createLinearRouteController(deps) {
    if (!deps || typeof deps !== 'object') {
      throw new Error('createLinearRouteController: deps object is required');
    }
    const _c = { deps };
    _c.lastLinearRoutesSig = '';
    _c.listenerReg = _createLocalListenerRegistry();
    return {
      hasActiveLinearRoute() { return _hasActiveLinearRoute(_c); },
      loadSavedLinearRoutes() { return _loadSavedLinearRoutes(_c); },
      saveLinearRouteRecord(route) { return _saveLinearRouteRecord(_c, route); },
      reprojectActiveLinearRoute(opts = {}) { return _reprojectActiveLinearRoute(_c, opts); },
      renderLinearRouteUI() { return _renderLinearRouteUI(_c); },
      resetLinearRouteDraft() { return _resetLinearRouteDraft(_c); },
      startLinearRouteRecording() { return _startLinearRouteRecording(_c); },
      cancelLinearRouteRecording() { return _cancelLinearRouteRecording(_c); },
      markLinearRoutePoint(isManual = true) { return _markLinearRoutePoint(_c, isManual); },
      undoLinearRoutePoint() { return _undoLinearRoutePoint(_c); },
      feedLinearRouteGpsPoint(lat, lon, acc = 5) { return _feedLinearRouteGpsPoint(_c, lat, lon, acc); },
      finishLinearRouteRecording() { return _finishLinearRouteRecording(_c); },
      loadLinearRouteById(id, opts = {}) { return _loadLinearRouteById(_c, id, opts); },
      clearActiveLinearRoute() { return _clearActiveLinearRoute(_c); },
      deleteLinearRouteById(id) { return _deleteLinearRouteById(_c, id); },
      clearLastLinearRoutesSig() { return _clearLastLinearRoutesSig(_c); },
      reset() { return _reset(_c); },
      dispose() { return _dispose(_c); }
    };
  }

  const api = { createLinearRouteController };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.PlayLinearRoute = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

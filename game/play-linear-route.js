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

  function createLinearRouteController(deps) {
    if (!deps || typeof deps !== 'object') {
      throw new Error('createLinearRouteController: deps object is required');
    }
    const {
      $, state, storage, t, GpsNav,
      closeOutdoorImport, computeLatLonPathMeters, drawRadar, explainRecordingGpsUnavailable,
      focusSafely, getCurrentEarthLatLon, getPolylineTurnVertices, gpsToMeters, haptic,
      isFocusInside, isHomePortalActive, nowEpoch, playLinearAutoTurnPing, renderUI,
      resetCustomZoneDraft, savePrefs, setAttrIfChanged, setGameRunning, setLabelWithIcon,
      setTextIfChanged, setValIfChanged, shareLinearRouteById, simplifyLinearRoutePoints,
      spawnParkTargets, speakSystem, syncOutdoorModeUI, syncRecordingWakeAndMedia, updateGpsStatusUI,
      getBtnLinearCancel, getBtnLinearFinish, getBtnLinearImportToggle, getBtnLinearMarkPt,
      getBtnLinearStart, getBtnLinearUndoPt, getBtnLinearUseOsm, getLinearClearActiveWrap,
      getLinearRouteIdleRow, getLinearRouteList, getLinearRouteNameInput, getLinearRouteNameRow,
      getLinearRouteRecordRow, getLinearRouteStatus, getLinearTurnAngleSelect
    } = deps;

  function hasActiveLinearRoute() {
    return Boolean(state.linearRoute && state.linearRoute.activeRoute && Array.isArray(state.linearRoute.localLine) && state.linearRoute.localLine.length >= 2);
  }

  function loadSavedLinearRoutes() { return storage.loadSavedLinearRoutes((n) => t().linearRouteDefaultName(n)); }
  function saveLinearRouteRecord(route) { return storage.saveLinearRouteRecord(route, (n) => t().linearRouteDefaultName(n)); }

  function reprojectActiveLinearRoute(opts = {}) {
    const lr = state.linearRoute;
    if (!lr || !lr.activeRoute || !Array.isArray(lr.activeRoute.points) || lr.activeRoute.points.length < 2) {
      if (lr) lr.localLine = [];
      return false;
    }
    const hasRealOrigin = Boolean(state.gpsOrigin);
    if (!hasRealOrigin && state.mode === 'sim') {
      state.gpsOrigin = { lat: lr.activeRoute.points[0].lat, lon: lr.activeRoute.points[0].lon };
    }
    const origin = state.gpsOrigin || { lat: lr.activeRoute.points[0].lat, lon: lr.activeRoute.points[0].lon };
    lr.localLine = lr.activeRoute.points.map((p) => gpsToMeters(p.lat, p.lon, origin));
    lr.turnVertices = getPolylineTurnVertices(lr.localLine, 22);
    if (opts.anchorHome && state.mode !== 'indoor' && state.outdoorAreaMode === 'linear' && isHomePortalActive() && lr.localLine.length >= 2 && (hasRealOrigin || state.mode === 'sim')) {
      state.parkCenter = { x: lr.localLine[0].x, y: lr.localLine[0].y };
    }
    return true;
  }

  let lastLinearRoutesSig = '';
  function renderLinearRouteUI() {
    const L = t();
    const lr = state.linearRoute;
    const isRec = !!lr.recording;
    const hasActive = hasActiveLinearRoute();

    if (getLinearTurnAngleSelect()) setValIfChanged(getLinearTurnAngleSelect(), String(lr.turnAngleDeg));
    if (getLinearRouteIdleRow()) getLinearRouteIdleRow().classList.toggle('hidden', isRec);
    if (getLinearClearActiveWrap()) getLinearClearActiveWrap().classList.toggle('hidden', !hasActive);
    if (getLinearRouteNameRow()) getLinearRouteNameRow().classList.toggle('hidden', !isRec);
    if (getLinearRouteRecordRow()) getLinearRouteRecordRow().classList.toggle('hidden', !isRec);

    if (getBtnLinearStart()) setLabelWithIcon(getBtnLinearStart(), L.btnLinearStart);
    if (getBtnLinearUseOsm()) setLabelWithIcon(getBtnLinearUseOsm(), L.btnLinearUseOsm);
    if (getBtnLinearImportToggle()) setTextIfChanged(getBtnLinearImportToggle(), L.importItemBtn);
    if (getBtnLinearMarkPt()) setLabelWithIcon(getBtnLinearMarkPt(), L.btnLinearMarkPt);
    if (getBtnLinearUndoPt()) {
      const disUndo = lr.draftPoints.length <= 1;
      if (getBtnLinearUndoPt().disabled !== disUndo) getBtnLinearUndoPt().disabled = disUndo;
      setLabelWithIcon(getBtnLinearUndoPt(), L.btnLinearUndoPt);
    }
    if (getBtnLinearFinish()) {
      const curPt = getCurrentEarthLatLon({ requireLiveFix: true });
      const previewPts = lr.draftPoints.length ? (curPt ? [...lr.draftPoints, curPt] : [...lr.draftPoints]) : [];
      const disFinish = computeLatLonPathMeters(previewPts) < 10;
      if (getBtnLinearFinish().disabled !== disFinish) getBtnLinearFinish().disabled = disFinish;
      setLabelWithIcon(getBtnLinearFinish(), L.btnLinearFinish);
    }
    if (getBtnLinearCancel()) setTextIfChanged(getBtnLinearCancel(), L.btnLinearCancel);
    if (getLinearRouteNameInput()) {
      if (getLinearRouteNameInput().placeholder !== L.linearRouteNamePlaceholder) getLinearRouteNameInput().placeholder = L.linearRouteNamePlaceholder;
      setAttrIfChanged(getLinearRouteNameInput(), 'aria-label', L.linearRouteNameAria);
    }

    if (getLinearRouteStatus()) {
      let txt;
      if (isRec) {
        const curPt = getCurrentEarthLatLon({ requireLiveFix: true });
        const previewPts = lr.draftPoints.length ? (curPt ? [...lr.draftPoints, curPt] : [...lr.draftPoints]) : [];
        const lenM = Math.round(computeLatLonPathMeters(previewPts));
        txt = L.linearRouteRecordingStatus(lr.draftPoints.length, lenM, lr.turnAngleDeg);
      } else if (hasActive) {
        const rt = lr.activeRoute;
        txt = L.linearRouteActiveStatus(rt.name, rt.points.length, rt.lengthM, rt.turnAngleDeg);
      } else {
        txt = L.linearRouteEmpty;
      }
      setTextIfChanged(getLinearRouteStatus(), txt);
    }

    if (getLinearRouteList()) {
      const routes = loadSavedLinearRoutes();
      const sig = `${state.lang}|${lr.activeRouteId || ''}|${routes.map((r) => `${r.id}:${r.name}:${r.lengthM}:${r.points.length}`).join('|')}`;
      if (sig !== lastLinearRoutesSig) {
        lastLinearRoutesSig = sig;
        getLinearRouteList().innerHTML = '';
        routes.forEach((rt) => {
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
          btnLoad.addEventListener('click', () => loadLinearRouteById(rt.id));
          const btnShare = document.createElement('button');
          btnShare.type = 'button';
          btnShare.className = 'small';
          btnShare.textContent = L.shareItemBtn;
          btnShare.setAttribute('aria-label', `${L.shareItemBtn}: ${rt.name}`);
          btnShare.addEventListener('click', () => shareLinearRouteById(rt.id));
          const btnDel = document.createElement('button');
          btnDel.type = 'button';
          btnDel.className = 'small warn';
          btnDel.textContent = L.deleteRouteBtn;
          btnDel.setAttribute('aria-label', `${L.deleteRouteBtn}: ${rt.name}`);
          btnDel.addEventListener('click', () => deleteLinearRouteById(rt.id));
          actions.appendChild(btnLoad);
          actions.appendChild(btnShare);
          actions.appendChild(btnDel);
          row.appendChild(info);
          row.appendChild(actions);
          getLinearRouteList().appendChild(row);
        });
      }
    }
  }

  function resetLinearRouteDraft() {
    const lr = state.linearRoute;
    if (!lr || !lr.recording) return;
    lr.recording = false;
    lr.draftPoints = [];
    lr.refBearingDeg = null;
    lr.prevLegPt = null;
    renderLinearRouteUI();
    syncRecordingWakeAndMedia();
  }

  function startLinearRouteRecording() {
    if (state.mode !== 'gps') {
      explainRecordingGpsUnavailable();
      return false;
    }
    if (state.running) setGameRunning(false, false);
    if (typeof resetCustomZoneDraft === 'function') resetCustomZoneDraft();
    if (typeof closeOutdoorImport === 'function') closeOutdoorImport(false);
    const lr = state.linearRoute;
    lr.recording = true;
    lr.refBearingDeg = null;
    const startPt = getCurrentEarthLatLon({ requireLiveFix: true });
    if (startPt) {
      lr.draftPoints = [{ lat: startPt.lat, lon: startPt.lon, acc: startPt.acc, auto: false, hasRealGps: true }];
      lr.prevLegPt = { lat: startPt.lat, lon: startPt.lon };
      renderLinearRouteUI();
      syncRecordingWakeAndMedia();
      speakSystem(t().msgLinearStart(lr.turnAngleDeg), true);
    } else {
      lr.draftPoints = [];
      lr.prevLegPt = null;
      renderLinearRouteUI();
      syncRecordingWakeAndMedia();
      explainRecordingGpsUnavailable();
    }
    if (getBtnLinearMarkPt()) focusSafely(getBtnLinearMarkPt());
    return true;
  }

  function cancelLinearRouteRecording() {
    const hadFocus = isFocusInside(getLinearRouteRecordRow()) || isFocusInside(getLinearRouteNameRow());
    const lr = state.linearRoute;
    lr.recording = false;
    lr.draftPoints = [];
    lr.refBearingDeg = null;
    lr.prevLegPt = null;
    renderLinearRouteUI();
    syncRecordingWakeAndMedia();
    speakSystem(t().msgLinearCancelled, true);
    if (hadFocus && getBtnLinearStart()) focusSafely(getBtnLinearStart());
  }

  function markLinearRoutePoint(isManual = true) {
    const lr = state.linearRoute;
    if (!lr.recording) return false;
    const L = t();
    const cur = getCurrentEarthLatLon({ requireLiveFix: true });
    if (!cur) {
      if (isManual) explainRecordingGpsUnavailable();
      return false;
    }
    if (lr.draftPoints.length > 0) {
      const last = lr.draftPoints[lr.draftPoints.length - 1];
      const delta = gpsToMeters(cur.lat, cur.lon, last);
      if (Math.hypot(delta.x, delta.y) < 2.5) {
        if (isManual) speakSystem(L.msgLinearTooClose, true);
        return false;
      }
    }
    lr.draftPoints.push({ lat: cur.lat, lon: cur.lon, acc: cur.acc, auto: !isManual, hasRealGps: true });
    lr.refBearingDeg = null;
    lr.prevLegPt = { lat: cur.lat, lon: cur.lon };
    haptic(25);
    const lenM = Math.round(computeLatLonPathMeters(lr.draftPoints));
    if (isManual) speakSystem(L.msgLinearManualPt(lr.draftPoints.length, lenM), true);
    renderLinearRouteUI();
    if (state.showRadar || state.radarPeekActive) drawRadar();
    return true;
  }

  function undoLinearRoutePoint() {
    const lr = state.linearRoute;
    if (!lr.recording || lr.draftPoints.length <= 1) return false;
    lr.draftPoints.pop();
    const last = lr.draftPoints[lr.draftPoints.length - 1];
    lr.refBearingDeg = null;
    lr.prevLegPt = { lat: last.lat, lon: last.lon };
    speakSystem(t().msgLinearUndone(lr.draftPoints.length), true);
    renderLinearRouteUI();
    if (state.showRadar || state.radarPeekActive) drawRadar();
    return true;
  }

  // Streaming GPS turn detector (delegated to engine/gps-navigator.js)
  function feedLinearRouteGpsPoint(lat, lon, acc = 5) {
    const lr = state.linearRoute;
    const res = GpsNav.stepLinearRouteRecorder(lr, lat, lon, acc);
    if (res.kind === 'turn') {
      playLinearAutoTurnPing();
      haptic(25);
      speakSystem(t().msgLinearAutoTurn(res.pointCount, Math.round(res.turnDelta)), false);
    }
    if (res.kind !== 'none' && res.kind !== 'low_accuracy' && res.kind !== 'pending_turn') {
      renderLinearRouteUI();
    }
    if (res.added && (state.showRadar || state.radarPeekActive)) drawRadar();
    return res.added;
  }

  function finishLinearRouteRecording() {
    const lr = state.linearRoute;
    const L = t();
    if (!lr.recording) return false;
    const rawPts = lr.draftPoints.map((p) => ({ lat: p.lat, lon: p.lon, auto: p.auto !== false }));
    const endPt = getCurrentEarthLatLon({ requireLiveFix: true });
    if (endPt) {
      if (rawPts.length > 0) {
        const last = rawPts[rawPts.length - 1];
        const dEnd = gpsToMeters(endPt.lat, endPt.lon, last);
        if (Math.hypot(dEnd.x, dEnd.y) >= 3.0) {
          rawPts.push({ lat: endPt.lat, lon: endPt.lon, auto: false });
        }
      }
    }
    const pts = simplifyLinearRoutePoints(rawPts, 1.5);
    const totalM = computeLatLonPathMeters(pts);
    if (pts.length < 2 || totalM < 10) {
      speakSystem(L.msgLinearTooShort, true);
      return false;
    }

    const hadFocus = isFocusInside(getLinearRouteRecordRow()) || isFocusInside(getLinearRouteNameRow());
    const existingCount = loadSavedLinearRoutes().length;
    const rawName = getLinearRouteNameInput() ? getLinearRouteNameInput().value.trim() : '';
    const name = rawName || L.linearRouteDefaultName(existingCount + 1);
    const route = {
      id: `lr-${nowEpoch()}`,
      name,
      points: pts,
      turnAngleDeg: lr.turnAngleDeg,
      lengthM: Math.round(totalM),
      createdAt: nowEpoch()
    };

    if (!saveLinearRouteRecord(route)) {
      speakSystem(L.msgSaveFailed, true);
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
    if (getLinearRouteNameInput()) getLinearRouteNameInput().value = '';
    syncRecordingWakeAndMedia();

    state.outdoorAreaMode = 'linear';
    reprojectActiveLinearRoute({ anchorHome: true });
    syncOutdoorModeUI();
    savePrefs();
    if (state.mode !== 'indoor' && state.tutorialStep === 0) {
      spawnParkTargets(false, { keepParkCenter: isHomePortalActive() });
    }
    lastLinearRoutesSig = '';
    renderLinearRouteUI();
    renderUI(undefined, true);
    speakSystem(L.msgLinearSaved(route.name, route.points.length, route.lengthM), true);
    if (hadFocus && getBtnLinearStart()) focusSafely(getBtnLinearStart());
    return true;
  }

  function loadLinearRouteById(id, opts = {}) {
    const routes = loadSavedLinearRoutes();
    const found = routes.find((r) => r.id === id);
    if (!found) return false;
    const lr = state.linearRoute;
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
    syncRecordingWakeAndMedia();
    if (!opts.silent) {
      state.outdoorAreaMode = 'linear';
    }
    reprojectActiveLinearRoute({ anchorHome: !opts.silent || state.outdoorAreaMode === 'linear' });
    if (!opts.silent) {
      syncOutdoorModeUI();
      savePrefs();
      if (state.mode !== 'indoor' && state.tutorialStep === 0) {
        spawnParkTargets(false, { keepParkCenter: isHomePortalActive() });
      }
      speakSystem(t().msgLinearLoaded(found.name, found.lengthM), true);
    }
    lastLinearRoutesSig = '';
    renderLinearRouteUI();
    renderUI(undefined, true);
    return true;
  }

  function clearActiveLinearRoute() {
    const hadFocus = isFocusInside(getLinearClearActiveWrap());
    const lr = state.linearRoute;
    lr.activeRouteId = null;
    lr.activeRoute = null;
    lr.localLine = [];
    lr.turnVertices = [];
    lr.announcedTurnKeys = {};
    lr.lastEndpointReached = null;
    lr.leftStartEnough = false;
    savePrefs();
    lastLinearRoutesSig = '';
    renderLinearRouteUI();
    updateGpsStatusUI();
    if (state.mode !== 'indoor' && state.outdoorAreaMode === 'linear' && state.tutorialStep === 0) {
      spawnParkTargets(false);
    }
    renderUI(undefined, true);
    speakSystem(t().msgLinearUseOsm, true);
    if (hadFocus && getBtnLinearStart()) focusSafely(getBtnLinearStart());
  }

  function deleteLinearRouteById(id) {
    const hadFocus = isFocusInside(getLinearRouteList());
    storage.deleteLinearRouteRecord(id, (n) => t().linearRouteDefaultName(n));
    const deletedActive = state.linearRoute.activeRouteId === id;
    if (deletedActive) {
      state.linearRoute.activeRouteId = null;
      state.linearRoute.activeRoute = null;
      state.linearRoute.localLine = [];
      state.linearRoute.turnVertices = [];
      state.linearRoute.announcedTurnKeys = {};
      state.linearRoute.lastEndpointReached = null;
      state.linearRoute.leftStartEnough = false;
      savePrefs();
    }
    lastLinearRoutesSig = '';
    renderLinearRouteUI();
    if (deletedActive && state.mode !== 'indoor' && state.tutorialStep === 0 && (state.targets.length > 0 || state.running)) {
      spawnParkTargets(false);
    }
    updateGpsStatusUI();
    renderUI(undefined, true);
    speakSystem(t().msgLinearDeleted, true);
    if (hadFocus && getBtnLinearStart()) focusSafely(getBtnLinearStart());
  }

    function clearLastLinearRoutesSig() { lastLinearRoutesSig = ""; }


    function reset() {
      clearLastLinearRoutesSig();
      resetLinearRouteDraft();
    }

    function dispose() {
      reset();
    }

    return {
      hasActiveLinearRoute,
      loadSavedLinearRoutes,
      saveLinearRouteRecord,
      reprojectActiveLinearRoute,
      renderLinearRouteUI,
      resetLinearRouteDraft,
      startLinearRouteRecording,
      cancelLinearRouteRecording,
      markLinearRoutePoint,
      undoLinearRoutePoint,
      feedLinearRouteGpsPoint,
      finishLinearRouteRecording,
      loadLinearRouteById,
      clearActiveLinearRoute,
      deleteLinearRouteById,
      clearLastLinearRoutesSig,
      reset,
      dispose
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

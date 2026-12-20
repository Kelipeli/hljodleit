/**
 * @module game/play-custom-zone
 * Custom outdoor polygon zone recording, corner validation, home selection, rendering, and activation.
 *
 * Extracted in Assignment 8D Wave 1 (ADR-001 flat two-tier UMD layout).
 * Exports:
 *   - createCustomZoneController(deps) -> { hasActiveCustomZone, loadSavedCustomZones, saveCustomZoneRecord, reprojectActiveCustomZone, renderCustomZoneUI, isOutdoorRecordingActive, syncRecordingWakeAndMedia, resetCustomZoneDraft, startCustomZoneRecording, cancelCustomZoneRecording, markCustomZoneCorner, undoCustomZoneCorner, finishCustomZoneCorners, finalizeCustomZoneHome, moveCustomZoneHomeHere, loadCustomZoneById, deleteCustomZoneById, clearLastCustomZonesSig, reset, dispose }
 */
(function (root) {
  'use strict';

  function createCustomZoneController(deps) {
    if (!deps || typeof deps !== 'object') {
      throw new Error('createCustomZoneController: deps object is required');
    }
    const {
      $, state, storage, t, Geo, GpsNav, OSM_PRESETS, addLog,
      closeOutdoorImport, computePolygonMetrics, drawRadar, explainRecordingGpsUnavailable,
      focusSafely, getCurrentEarthLatLon, gpsToMeters, haptic, hasLiveGpsFixForRecording,
      isFocusInside, isHomePortalActive, metersOffsetToLatLon, nowEpoch, releaseWakeLock,
      renderUI, requestWakeLock, resetLinearRouteDraft, savePrefs, setAttrIfChanged,
      setGameRunning, setLabelWithIcon, setTextIfChanged, shareCustomZoneById,
      spawnParkTargets, speakSystem, startMediaAnchor, stopMediaAnchor, syncOutdoorModeUI, updateGpsStatusUI,
      getBtnZoneCancelHome, getBtnZoneCancelRecord, getBtnZoneFinishCorners, getBtnZoneHomeCenter,
      getBtnZoneHomeHere, getBtnZoneImportToggle, getBtnZoneMarkCorner, getBtnZoneMoveHome,
      getBtnZoneStart, getBtnZoneUndoCorner, getCustomZoneHomePrompt, getCustomZoneHomeStep,
      getCustomZoneIdleRow, getCustomZoneList, getCustomZoneMoveHomeWrap, getCustomZoneNameInput,
      getCustomZoneNameRow, getCustomZoneRecordRow, getCustomZoneStatus
    } = deps;

  function hasActiveCustomZone() {
    return Boolean(state.customZone && state.customZone.activeZone && Array.isArray(state.customZone.localPoly) && state.customZone.localPoly.length >= 3);
  }

  function loadSavedCustomZones() { return storage.loadSavedCustomZones((n) => t().customZoneDefaultName(n)); }
  function saveCustomZoneRecord(zone) { return storage.saveCustomZoneRecord(zone, (n) => t().customZoneDefaultName(n)); }

  function reprojectActiveCustomZone() {
    const cz = state.customZone;
    if (!cz || !cz.activeZone || !Array.isArray(cz.activeZone.corners) || cz.activeZone.corners.length < 3) {
      if (cz) { cz.localPoly = []; cz.metrics = null; }
      return false;
    }
    const hasRealOrigin = Boolean(state.gpsOrigin);
    if (!hasRealOrigin && state.mode === 'sim') {
      state.gpsOrigin = { lat: cz.activeZone.home.lat, lon: cz.activeZone.home.lon };
    }
    const origin = state.gpsOrigin || { lat: cz.activeZone.home.lat, lon: cz.activeZone.home.lon };
    const localPoly = cz.activeZone.corners.map((c) => gpsToMeters(c.lat, c.lon, origin));
    const localHome = gpsToMeters(cz.activeZone.home.lat, cz.activeZone.home.lon, origin);
    cz.localPoly = localPoly;
    cz.metrics = computePolygonMetrics(localPoly, localHome);
    if (state.mode !== 'indoor' && state.outdoorAreaMode === 'custom' && (hasRealOrigin || state.mode === 'sim')) {
      state.parkCenter = { x: localHome.x, y: localHome.y };
    }
    return true;
  }

  let lastCustomZonesSig = '';
  function renderCustomZoneUI() {
    const L = t();
    const cz = state.customZone;
    const phase = cz.phase || 'idle';
    const isRec = phase === 'recording';
    const isHome = phase === 'choose_home';
    const hasActive = hasActiveCustomZone();

    if (getCustomZoneIdleRow()) getCustomZoneIdleRow().classList.toggle('hidden', isRec || isHome);
    if (getCustomZoneNameRow()) getCustomZoneNameRow().classList.toggle('hidden', !(isRec || isHome));
    if (getCustomZoneRecordRow()) getCustomZoneRecordRow().classList.toggle('hidden', !isRec);
    if (getCustomZoneMoveHomeWrap()) getCustomZoneMoveHomeWrap().classList.toggle('hidden', !hasActive);
    if (getBtnZoneStart()) setLabelWithIcon(getBtnZoneStart(), L.btnZoneStart);
    if (getBtnZoneImportToggle()) setTextIfChanged(getBtnZoneImportToggle(), L.importItemBtn);
    if (getBtnZoneMarkCorner()) setLabelWithIcon(getBtnZoneMarkCorner(), L.btnZoneMarkCorner);
    if (getBtnZoneUndoCorner()) {
      const disUndo = cz.draftCorners.length === 0;
      if (getBtnZoneUndoCorner().disabled !== disUndo) getBtnZoneUndoCorner().disabled = disUndo;
      setLabelWithIcon(getBtnZoneUndoCorner(), L.btnZoneUndoCorner);
    }
    if (getBtnZoneFinishCorners()) {
      const disFin = cz.draftCorners.length < 3;
      if (getBtnZoneFinishCorners().disabled !== disFin) getBtnZoneFinishCorners().disabled = disFin;
      setLabelWithIcon(getBtnZoneFinishCorners(), L.btnZoneFinishCorners);
    }
    if (getBtnZoneCancelRecord()) setTextIfChanged(getBtnZoneCancelRecord(), L.btnZoneCancelRecord);
    if (getBtnZoneCancelHome()) setTextIfChanged(getBtnZoneCancelHome(), L.btnZoneCancelRecord);
    if (getBtnZoneMoveHome()) setLabelWithIcon(getBtnZoneMoveHome(), L.btnZoneMoveHome);
    if (getCustomZoneHomeStep()) {
      getCustomZoneHomeStep().classList.toggle('hidden', !isHome);
    }
    if (getCustomZoneHomePrompt() && isHome) {
      setTextIfChanged(getCustomZoneHomePrompt(), isHomePortalActive() ? L.customZoneHomePromptPortal : L.customZoneHomePromptBase);
    }
    if (getCustomZoneNameInput()) {
      if (getCustomZoneNameInput().placeholder !== L.customZoneNamePlaceholder) getCustomZoneNameInput().placeholder = L.customZoneNamePlaceholder;
      setAttrIfChanged(getCustomZoneNameInput(), 'aria-label', L.customZoneNameAria);
    }
    if (getBtnZoneHomeHere()) setLabelWithIcon(getBtnZoneHomeHere(), L.btnZoneHomeHere);
    if (getBtnZoneHomeCenter()) setLabelWithIcon(getBtnZoneHomeCenter(), L.btnZoneHomeCenter);

    if (getCustomZoneStatus()) {
      let txt;
      if (isRec) {
        let lastM = 0;
        if (cz.draftCorners.length >= 2) {
          const prev = cz.draftCorners[cz.draftCorners.length - 2];
          const cur = cz.draftCorners[cz.draftCorners.length - 1];
          const d = gpsToMeters(cur.lat, cur.lon, prev);
          lastM = Math.round(Math.hypot(d.x, d.y));
        }
        txt = L.customZoneRecordingStatus(cz.draftCorners.length, lastM);
      } else if (isHome) {
        txt = isHomePortalActive() ? L.customZoneHomePromptPortal : L.customZoneHomePromptBase;
      } else if (hasActive) {
        const z = cz.activeZone;
        const m = cz.metrics || z;
        const homeLbl = z.homeMode === 'here' ? L.customZoneHomeHereLbl : L.customZoneHomeCenterLbl;
        txt = L.customZoneActiveStatus(z.name, z.corners.length, m.widthM, m.heightM, m.areaM2, homeLbl);
      } else {
        txt = L.customZoneEmpty;
      }
      setTextIfChanged(getCustomZoneStatus(), txt);
    }

    if (getCustomZoneList()) {
      const zones = loadSavedCustomZones();
      const sig = `${state.lang}|${cz.activeZoneId || ''}|${zones.map((z) => `${z.id}:${z.name}:${z.widthM}x${z.heightM}:${z.homeMode}`).join('|')}`;
      if (sig !== lastCustomZonesSig) {
        lastCustomZonesSig = sig;
        getCustomZoneList().innerHTML = '';
        zones.forEach((z) => {
          const row = document.createElement('div');
          row.className = 'route-row';
          const isCur = cz.activeZoneId === z.id;
          if (isCur) row.setAttribute('aria-current', 'true');
          const info = document.createElement('span');
          const activeTag = isCur ? ` (${L.activeBadge || 'Active'})` : '';
          info.textContent = `${z.name}${activeTag} (${z.corners.length} • ${z.widthM}×${z.heightM} m)`;
          const actions = document.createElement('div');
          actions.style.display = 'flex';
          actions.style.gap = '6px';
          const btnLoad = document.createElement('button');
          btnLoad.type = 'button';
          btnLoad.className = 'small';
          btnLoad.textContent = L.loadRouteBtn;
          btnLoad.setAttribute('aria-label', `${L.loadRouteBtn}: ${z.name}`);
          btnLoad.addEventListener('click', () => loadCustomZoneById(z.id));
          const btnShare = document.createElement('button');
          btnShare.type = 'button';
          btnShare.className = 'small';
          btnShare.textContent = L.shareItemBtn;
          btnShare.setAttribute('aria-label', `${L.shareItemBtn}: ${z.name}`);
          btnShare.addEventListener('click', () => shareCustomZoneById(z.id));
          const btnDel = document.createElement('button');
          btnDel.type = 'button';
          btnDel.className = 'small warn';
          btnDel.textContent = L.deleteRouteBtn;
          btnDel.setAttribute('aria-label', `${L.deleteRouteBtn}: ${z.name}`);
          btnDel.addEventListener('click', () => deleteCustomZoneById(z.id));
          actions.appendChild(btnLoad);
          actions.appendChild(btnShare);
          actions.appendChild(btnDel);
          row.appendChild(info);
          row.appendChild(actions);
          getCustomZoneList().appendChild(row);
        });
      }
    }
  }

  function isOutdoorRecordingActive() {
    return Boolean((state.customZone && state.customZone.phase !== 'idle') || (state.linearRoute && state.linearRoute.recording));
  }

  function syncRecordingWakeAndMedia() {
    if (isOutdoorRecordingActive()) {
      requestWakeLock();
      if (state.headsetMode !== 'off') startMediaAnchor();
    } else if (!state.running) {
      releaseWakeLock();
      stopMediaAnchor(state.headsetMode === 'pausesafe');
    }
  }

  function resetCustomZoneDraft() {
    if (!state.customZone || state.customZone.phase === 'idle') return;
    state.customZone.phase = 'idle';
    state.customZone.draftCorners = [];
    state.customZone.draftMetrics = null;
    state.customZone.announcedLoopClose = false;
    renderCustomZoneUI();
    syncRecordingWakeAndMedia();
  }

  function startCustomZoneRecording() {
    if (state.mode !== 'gps') {
      explainRecordingGpsUnavailable();
      return false;
    }
    if (state.running) setGameRunning(false, false);
    if (typeof resetLinearRouteDraft === 'function') resetLinearRouteDraft();
    if (typeof closeOutdoorImport === 'function') closeOutdoorImport(false);
    state.customZone.phase = 'recording';
    state.customZone.draftCorners = [];
    state.customZone.draftMetrics = null;
    state.customZone.announcedLoopClose = false;
    renderCustomZoneUI();
    syncRecordingWakeAndMedia();
    speakSystem(hasLiveGpsFixForRecording() ? t().msgZoneStart : t().msgGpsWait, true);
    if (getBtnZoneMarkCorner()) focusSafely(getBtnZoneMarkCorner());
    return true;
  }

  function cancelCustomZoneRecording() {
    const hadFocus = isFocusInside(getCustomZoneHomeStep()) || isFocusInside($('getCustomZoneRecordRow()')) || isFocusInside(getCustomZoneNameRow());
    state.customZone.phase = 'idle';
    state.customZone.draftCorners = [];
    state.customZone.draftMetrics = null;
    state.customZone.announcedLoopClose = false;
    renderCustomZoneUI();
    syncRecordingWakeAndMedia();
    speakSystem(t().msgZoneCancelled, true);
    if (hadFocus && getBtnZoneStart()) focusSafely(getBtnZoneStart());
  }

  function markCustomZoneCorner() {
    const cz = state.customZone;
    if (cz.phase !== 'recording') return false;
    const L = t();
    const pt = getCurrentEarthLatLon({ requireLiveFix: true });
    if (!pt) {
      explainRecordingGpsUnavailable();
      return false;
    }
    const check = GpsNav.evaluatePolygonCornerAdd(cz.draftCorners, pt);
    if (!check.ok) {
      if (check.reason === 'max_corners') speakSystem(L.msgZoneMaxCorners, true);
      else if (check.reason === 'too_close') speakSystem(L.msgZoneCornerTooClose, true);
      return false;
    }
    cz.draftCorners.push({ lat: pt.lat, lon: pt.lon, acc: pt.acc });
    haptic(30);
    const accM = (typeof pt.acc === 'number' && Number.isFinite(pt.acc)) ? Math.round(pt.acc) : null;
    speakSystem(L.msgZoneCornerMarked(cz.draftCorners.length, Math.round(check.distFromPrev), accM), true);
    renderCustomZoneUI();
    if (state.showRadar || state.radarPeekActive) drawRadar();
    return true;
  }

  function undoCustomZoneCorner() {
    const cz = state.customZone;
    if (cz.phase !== 'recording' || !cz.draftCorners.length) return false;
    cz.draftCorners.pop();
    speakSystem(t().msgZoneCornerUndone(cz.draftCorners.length), true);
    renderCustomZoneUI();
    if (state.showRadar || state.radarPeekActive) drawRadar();
    return true;
  }

  function finishCustomZoneCorners() {
    const cz = state.customZone;
    const L = t();
    if (cz.phase !== 'recording') return false;
    const res = GpsNav.validatePolygonDraft(cz.draftCorners);
    if (!res.ok) {
      if (res.reason === 'need_min_corners') speakSystem(L.msgZoneNeed3, true);
      else if (res.reason === 'self_intersecting') speakSystem(L.msgZoneCrossed, true);
      else if (res.reason === 'too_small') speakSystem(L.msgZoneTooSmall, true);
      return false;
    }
    cz.draftMetrics = res.metrics;
    const narrowNote = res.narrow ? ` ${L.msgZoneNarrowWarn}` : '';
    // When returning creatures to Home Base (Fairytale Portal) is ON outdoors, always prompt user to choose Home Base!
    if (isHomePortalActive()) {
      cz.phase = 'choose_home';
      renderCustomZoneUI();
      speakSystem(`${L.customZoneHomePromptPortal}${narrowNote}`, true);
      if (getBtnZoneHomeHere()) focusSafely(getBtnZoneHomeHere());
      return true;
    }
    // When Home Base creature return is OFF outdoors, finalize directly with zone center (still movable anytime via Move Home Base Here!)
    if (narrowNote) addLog(L.msgZoneNarrowWarn);
    return finalizeCustomZoneHome('center');
  }

  function finalizeCustomZoneHome(homeMode = 'center') {
    const cz = state.customZone;
    const L = t();
    if (!cz.draftCorners || cz.draftCorners.length < 3) return false;
    const ref = cz.draftCorners[0];
    const localDraft = cz.draftCorners.map((c) => gpsToMeters(c.lat, c.lon, ref));
    const metrics = cz.draftMetrics || computePolygonMetrics(localDraft);
    if (!metrics || metrics.areaM2 < 25) return false;

    let homeLL;
    let finalHomeMode = homeMode === 'here' ? 'here' : 'center';
    if (finalHomeMode === 'here') {
      const cur = getCurrentEarthLatLon({ requireLiveFix: true });
      if (!cur) {
        explainRecordingGpsUnavailable();
        return false;
      }
      const hLocal = gpsToMeters(cur.lat, cur.lon, ref);
      if (Geo.pointInPolygon(hLocal.x, hLocal.y, localDraft)) {
        homeLL = { lat: cur.lat, lon: cur.lon };
      } else {
        const ctr = metrics.safeCenter || metrics.centroid;
        homeLL = metersOffsetToLatLon(ctr.x, ctr.y, ref);
        finalHomeMode = 'center';
      }
    } else {
      const ctr = metrics.safeCenter || metrics.centroid;
      homeLL = metersOffsetToLatLon(ctr.x, ctr.y, ref);
    }

    const existingCount = loadSavedCustomZones().length;
    const rawName = getCustomZoneNameInput() ? getCustomZoneNameInput().value.trim() : '';
    const name = rawName || L.customZoneDefaultName(existingCount + 1);
    const zone = {
      id: `cz-${nowEpoch()}`,
      name,
      corners: cz.draftCorners.map((c) => ({ lat: c.lat, lon: c.lon })),
      home: homeLL,
      homeMode: finalHomeMode,
      widthM: metrics.widthM,
      heightM: metrics.heightM,
      areaM2: metrics.areaM2,
      createdAt: nowEpoch()
    };

    const hadFocusInside = isFocusInside(getCustomZoneHomeStep()) || isFocusInside($('getCustomZoneRecordRow()')) || isFocusInside(getCustomZoneNameRow());
    if (!saveCustomZoneRecord(zone)) {
      speakSystem(L.msgSaveFailed, true);
      return false;
    }
    cz.phase = 'idle';
    cz.draftCorners = [];
    cz.draftMetrics = null;
    cz.announcedLoopClose = false;
    cz.activeZoneId = zone.id;
    cz.activeZone = zone;
    if (getCustomZoneNameInput()) getCustomZoneNameInput().value = '';
    syncRecordingWakeAndMedia();

    reprojectActiveCustomZone();
    state.outdoorAreaMode = 'custom';
    syncOutdoorModeUI();
    savePrefs();
    if (state.mode !== 'indoor' && state.tutorialStep === 0) {
      spawnParkTargets(false, { keepParkCenter: true });
    }
    renderCustomZoneUI();
    renderUI(undefined, true);
    const homeLbl = finalHomeMode === 'here' ? L.customZoneHomeHereLbl : L.customZoneHomeCenterLbl;
    speakSystem(L.msgZoneReady(zone.name, zone.corners.length, zone.widthM, zone.heightM, homeLbl, isHomePortalActive()), true);
    if (hadFocusInside && getBtnZoneStart()) focusSafely(getBtnZoneStart());
    return true;
  }

  function moveCustomZoneHomeHere() {
    const cz = state.customZone;
    if (!hasActiveCustomZone()) return false;
    const cur = getCurrentEarthLatLon({ requireLiveFix: true });
    if (!cur) {
      explainRecordingGpsUnavailable();
      return false;
    }
    const ref = cz.activeZone.corners[0];
    const localPoly = cz.activeZone.corners.map((c) => gpsToMeters(c.lat, c.lon, ref));
    const hLocal = gpsToMeters(cur.lat, cur.lon, ref);
    let nextHome = { lat: cur.lat, lon: cur.lon };
    let nextMode = 'here';
    if (!Geo.pointInPolygon(hLocal.x, hLocal.y, localPoly)) {
      const m = computePolygonMetrics(localPoly);
      const ctr = (m && (m.safeCenter || m.centroid)) || { x: 0, y: 0 };
      nextHome = metersOffsetToLatLon(ctr.x, ctr.y, ref);
      nextMode = 'center';
    }
    const prevHome = cz.activeZone.home;
    const prevMode = cz.activeZone.homeMode;
    cz.activeZone.home = nextHome;
    cz.activeZone.homeMode = nextMode;
    if (!saveCustomZoneRecord(cz.activeZone)) {
      cz.activeZone.home = prevHome;
      cz.activeZone.homeMode = prevMode;
      speakSystem(t().msgSaveFailed, true);
      return false;
    }
    reprojectActiveCustomZone();
    renderCustomZoneUI();
    renderUI(undefined, true);
    speakSystem(t().msgZoneHomeMoved, true);
    return true;
  }

  function loadCustomZoneById(id, opts = {}) {
    const zones = loadSavedCustomZones();
    const found = zones.find((z) => z.id === id);
    if (!found) return false;
    state.customZone.phase = 'idle';
    state.customZone.draftCorners = [];
    state.customZone.draftMetrics = null;
    state.customZone.activeZoneId = found.id;
    state.customZone.activeZone = found;
    reprojectActiveCustomZone();
    if (!opts.silent) {
      state.outdoorAreaMode = 'custom';
      syncOutdoorModeUI();
      savePrefs();
      if (state.mode !== 'indoor' && state.tutorialStep === 0) {
        spawnParkTargets(false, { keepParkCenter: true });
      }
      speakSystem(t().msgZoneLoaded(found.name, found.widthM, found.heightM), true);
    }
    renderCustomZoneUI();
    renderUI(undefined, true);
    return true;
  }

  function deleteCustomZoneById(id) {
    const hadFocus = isFocusInside(getCustomZoneList());
    storage.deleteCustomZoneRecord(id, (n) => t().customZoneDefaultName(n));
    const deletedActive = state.customZone.activeZoneId === id;
    if (deletedActive) {
      state.customZone.activeZoneId = null;
      state.customZone.activeZone = null;
      state.customZone.localPoly = [];
      state.customZone.metrics = null;
      savePrefs();
    }
    lastCustomZonesSig = '';
    renderCustomZoneUI();
    if (deletedActive && state.mode !== 'indoor' && state.tutorialStep === 0 && (state.targets.length > 0 || state.running)) {
      spawnParkTargets(false);
    }
    updateGpsStatusUI();
    renderUI(undefined, true);
    speakSystem(t().msgZoneDeleted, true);
    if (hadFocus && getBtnZoneStart()) focusSafely(getBtnZoneStart());
  }

    function clearLastCustomZonesSig() { lastCustomZonesSig = ""; }


    function reset() {
      clearLastCustomZonesSig();
      resetCustomZoneDraft();
    }

    function dispose() {
      reset();
    }

    return {
      hasActiveCustomZone,
      loadSavedCustomZones,
      saveCustomZoneRecord,
      reprojectActiveCustomZone,
      renderCustomZoneUI,
      isOutdoorRecordingActive,
      syncRecordingWakeAndMedia,
      resetCustomZoneDraft,
      startCustomZoneRecording,
      cancelCustomZoneRecording,
      markCustomZoneCorner,
      undoCustomZoneCorner,
      finishCustomZoneCorners,
      finalizeCustomZoneHome,
      moveCustomZoneHomeHere,
      loadCustomZoneById,
      deleteCustomZoneById,
      clearLastCustomZonesSig,
      reset,
      dispose
    };
  }

  const api = { createCustomZoneController };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.PlayCustomZone = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

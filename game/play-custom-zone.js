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

  function _hasActiveCustomZone(_c) {
    return Boolean(_c.deps.state.customZone && _c.deps.state.customZone.activeZone && Array.isArray(_c.deps.state.customZone.localPoly) && _c.deps.state.customZone.localPoly.length >= 3);
  }

  function _loadSavedCustomZones(_c) { return _c.deps.storage.loadSavedCustomZones((n) => _c.deps.t().customZoneDefaultName(n)); }

  function _saveCustomZoneRecord(_c, zone) { return _c.deps.storage.saveCustomZoneRecord(zone, (n) => _c.deps.t().customZoneDefaultName(n)); }

  function _reprojectActiveCustomZone(_c) {
    const cz = _c.deps.state.customZone;
    if (!cz || !cz.activeZone || !Array.isArray(cz.activeZone.corners) || cz.activeZone.corners.length < 3) {
      if (cz) { cz.localPoly = []; cz.metrics = null; }
      return false;
    }
    const hasRealOrigin = Boolean(_c.deps.state.gpsOrigin);
    if (!hasRealOrigin && _c.deps.state.mode === 'sim') {
      _c.deps.state.gpsOrigin = { lat: cz.activeZone.home.lat, lon: cz.activeZone.home.lon };
    }
    const origin = _c.deps.state.gpsOrigin || { lat: cz.activeZone.home.lat, lon: cz.activeZone.home.lon };
    const localPoly = cz.activeZone.corners.map((c) => _c.deps.gpsToMeters(c.lat, c.lon, origin));
    const localHome = _c.deps.gpsToMeters(cz.activeZone.home.lat, cz.activeZone.home.lon, origin);
    cz.localPoly = localPoly;
    cz.metrics = _c.deps.computePolygonMetrics(localPoly, localHome);
    if (_c.deps.state.mode !== 'indoor' && _c.deps.state.outdoorAreaMode === 'custom' && (hasRealOrigin || _c.deps.state.mode === 'sim')) {
      _c.deps.state.parkCenter = { x: localHome.x, y: localHome.y };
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

  function _syncCustomZoneHomeControls(_c, L, isHome) {
    const d = _c.deps;
    if (d.getBtnZoneCancelHome()) d.setTextIfChanged(d.getBtnZoneCancelHome(), L.btnZoneCancelRecord);
    if (d.getBtnZoneMoveHome()) d.setLabelWithIcon(d.getBtnZoneMoveHome(), L.btnZoneMoveHome);
    if (d.getCustomZoneHomeStep()) d.getCustomZoneHomeStep().classList.toggle('hidden', !isHome);
    if (d.getCustomZoneHomePrompt() && isHome) {
      d.setTextIfChanged(d.getCustomZoneHomePrompt(), d.isHomePortalActive() ? L.customZoneHomePromptPortal : L.customZoneHomePromptBase);
    }
    const nameInput = d.getCustomZoneNameInput();
    if (nameInput) {
      if (nameInput.placeholder !== L.customZoneNamePlaceholder) nameInput.placeholder = L.customZoneNamePlaceholder;
      d.setAttrIfChanged(nameInput, 'aria-label', L.customZoneNameAria);
    }
    if (d.getBtnZoneHomeHere()) d.setLabelWithIcon(d.getBtnZoneHomeHere(), L.btnZoneHomeHere);
    if (d.getBtnZoneHomeCenter()) d.setLabelWithIcon(d.getBtnZoneHomeCenter(), L.btnZoneHomeCenter);
  }

  function _syncCustomZoneButtons(_c, L, cz, isRec, isHome, hasActive) {
    const d = _c.deps;
    if (d.getCustomZoneIdleRow()) d.getCustomZoneIdleRow().classList.toggle('hidden', isRec || isHome);
    if (d.getCustomZoneNameRow()) d.getCustomZoneNameRow().classList.toggle('hidden', !(isRec || isHome));
    if (d.getCustomZoneRecordRow()) d.getCustomZoneRecordRow().classList.toggle('hidden', !isRec);
    if (d.getCustomZoneMoveHomeWrap()) d.getCustomZoneMoveHomeWrap().classList.toggle('hidden', !hasActive);
    if (d.getBtnZoneStart()) d.setLabelWithIcon(d.getBtnZoneStart(), L.btnZoneStart);
    if (d.getBtnZoneImportToggle()) d.setTextIfChanged(d.getBtnZoneImportToggle(), L.importItemBtn);
    if (d.getBtnZoneMarkCorner()) d.setLabelWithIcon(d.getBtnZoneMarkCorner(), L.btnZoneMarkCorner);
    const btnUndo = d.getBtnZoneUndoCorner();
    if (btnUndo) {
      const disUndo = cz.draftCorners.length === 0;
      if (btnUndo.disabled !== disUndo) btnUndo.disabled = disUndo;
      d.setLabelWithIcon(btnUndo, L.btnZoneUndoCorner);
    }
    const btnFin = d.getBtnZoneFinishCorners();
    if (btnFin) {
      const disFin = cz.draftCorners.length < 3;
      if (btnFin.disabled !== disFin) btnFin.disabled = disFin;
      d.setLabelWithIcon(btnFin, L.btnZoneFinishCorners);
    }
    if (d.getBtnZoneCancelRecord()) d.setTextIfChanged(d.getBtnZoneCancelRecord(), L.btnZoneCancelRecord);
    _syncCustomZoneHomeControls(_c, L, isHome);
  }

  function _updateCustomZoneStatusText(_c, L, cz, isRec, isHome, hasActive) {
    const d = _c.deps;
    const statusEl = d.getCustomZoneStatus();
    if (!statusEl) return;
    let txt;
    if (isRec) {
      let lastM = 0;
      if (cz.draftCorners.length >= 2) {
        const prev = cz.draftCorners[cz.draftCorners.length - 2];
        const cur = cz.draftCorners[cz.draftCorners.length - 1];
        const delta = d.gpsToMeters(cur.lat, cur.lon, prev);
        lastM = Math.round(Math.hypot(delta.x, delta.y));
      }
      txt = L.customZoneRecordingStatus(cz.draftCorners.length, lastM);
    } else if (isHome) {
      txt = d.isHomePortalActive() ? L.customZoneHomePromptPortal : L.customZoneHomePromptBase;
    } else if (hasActive) {
      const z = cz.activeZone;
      const m = cz.metrics || z;
      const homeLbl = z.homeMode === 'here' ? L.customZoneHomeHereLbl : L.customZoneHomeCenterLbl;
      txt = L.customZoneActiveStatus(z.name, z.corners.length, m.widthM, m.heightM, m.areaM2, homeLbl);
    } else {
      txt = L.customZoneEmpty;
    }
    d.setTextIfChanged(statusEl, txt);
  }

  function _buildCustomZoneRow(_c, L, cz, z) {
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
    _c.listenerReg.on(btnLoad, 'click', () => _loadCustomZoneById(_c, z.id));
    const btnShare = document.createElement('button');
    btnShare.type = 'button';
    btnShare.className = 'small';
    btnShare.textContent = L.shareItemBtn;
    btnShare.setAttribute('aria-label', `${L.shareItemBtn}: ${z.name}`);
    _c.listenerReg.on(btnShare, 'click', () => _c.deps.shareCustomZoneById(z.id));
    const btnDel = document.createElement('button');
    btnDel.type = 'button';
    btnDel.className = 'small warn';
    btnDel.textContent = L.deleteRouteBtn;
    btnDel.setAttribute('aria-label', `${L.deleteRouteBtn}: ${z.name}`);
    _c.listenerReg.on(btnDel, 'click', () => _deleteCustomZoneById(_c, z.id));
    actions.appendChild(btnLoad);
    actions.appendChild(btnShare);
    actions.appendChild(btnDel);
    row.appendChild(info);
    row.appendChild(actions);
    return row;
  }

  function _renderCustomZoneList(_c, L, cz) {
    const listEl = _c.deps.getCustomZoneList();
    if (!listEl) return;
    const zones = _loadSavedCustomZones(_c);
    const sig = `${_c.deps.state.lang}|${cz.activeZoneId || ''}|${zones.map((z) => `${z.id}:${z.name}:${z.widthM}x${z.heightM}:${z.homeMode}`).join('|')}`;
    if (sig === _c.lastCustomZonesSig) return;
    _c.lastCustomZonesSig = sig;
    _c.listenerReg.dispose();
    listEl.innerHTML = '';
    zones.forEach((z) => { listEl.appendChild(_buildCustomZoneRow(_c, L, cz, z)); });
  }

  function _renderCustomZoneUI(_c) {
    const L = _c.deps.t();
    const cz = _c.deps.state.customZone;
    const phase = cz.phase || 'idle';
    const isRec = phase === 'recording';
    const isHome = phase === 'choose_home';
    const hasActive = _hasActiveCustomZone(_c);
    _syncCustomZoneButtons(_c, L, cz, isRec, isHome, hasActive);
    _updateCustomZoneStatusText(_c, L, cz, isRec, isHome, hasActive);
    _renderCustomZoneList(_c, L, cz);
  }

  function _isOutdoorRecordingActive(_c) {
    return Boolean((_c.deps.state.customZone && _c.deps.state.customZone.phase !== 'idle') || (_c.deps.state.linearRoute && _c.deps.state.linearRoute.recording));
  }

  function _syncRecordingWakeAndMedia(_c) {
    if (_isOutdoorRecordingActive(_c)) {
      _c.deps.requestWakeLock();
      if (_c.deps.state.headsetMode !== 'off') _c.deps.startMediaAnchor();
    } else if (!_c.deps.state.running) {
      _c.deps.releaseWakeLock();
      _c.deps.stopMediaAnchor(_c.deps.state.headsetMode === 'pausesafe');
    }
  }

  function _resetCustomZoneDraft(_c) {
    if (!_c.deps.state.customZone || _c.deps.state.customZone.phase === 'idle') return;
    _c.deps.state.customZone.phase = 'idle';
    _c.deps.state.customZone.draftCorners = [];
    _c.deps.state.customZone.draftMetrics = null;
    _c.deps.state.customZone.announcedLoopClose = false;
    _renderCustomZoneUI(_c);
    _syncRecordingWakeAndMedia(_c);
  }

  function _startCustomZoneRecording(_c) {
    if (_c.deps.state.mode !== 'gps') {
      _c.deps.explainRecordingGpsUnavailable();
      return false;
    }
    if (_c.deps.state.running) _c.deps.setGameRunning(false, false);
    if (typeof _c.deps.resetLinearRouteDraft === 'function') _c.deps.resetLinearRouteDraft();
    if (typeof _c.deps.closeOutdoorImport === 'function') _c.deps.closeOutdoorImport(false);
    _c.deps.state.customZone.phase = 'recording';
    _c.deps.state.customZone.draftCorners = [];
    _c.deps.state.customZone.draftMetrics = null;
    _c.deps.state.customZone.announcedLoopClose = false;
    _renderCustomZoneUI(_c);
    _syncRecordingWakeAndMedia(_c);
    _c.deps.speakSystem(_c.deps.hasLiveGpsFixForRecording() ? _c.deps.t().msgZoneStart : _c.deps.t().msgGpsWait, true);
    if (_c.deps.getBtnZoneMarkCorner()) _c.deps.focusSafely(_c.deps.getBtnZoneMarkCorner());
    return true;
  }

  function _cancelCustomZoneRecording(_c) {
    const hadFocus = _c.deps.isFocusInside(_c.deps.getCustomZoneHomeStep()) || _c.deps.isFocusInside(_c.deps.$('getCustomZoneRecordRow()')) || _c.deps.isFocusInside(_c.deps.getCustomZoneNameRow());
    _c.deps.state.customZone.phase = 'idle';
    _c.deps.state.customZone.draftCorners = [];
    _c.deps.state.customZone.draftMetrics = null;
    _c.deps.state.customZone.announcedLoopClose = false;
    _renderCustomZoneUI(_c);
    _syncRecordingWakeAndMedia(_c);
    _c.deps.speakSystem(_c.deps.t().msgZoneCancelled, true);
    if (hadFocus && _c.deps.getBtnZoneStart()) _c.deps.focusSafely(_c.deps.getBtnZoneStart());
  }

  function _markCustomZoneCorner(_c) {
    const cz = _c.deps.state.customZone;
    if (cz.phase !== 'recording') return false;
    const L = _c.deps.t();
    const pt = _c.deps.getCurrentEarthLatLon({ requireLiveFix: true });
    if (!pt) {
      _c.deps.explainRecordingGpsUnavailable();
      return false;
    }
    const check = _c.deps.GpsNav.evaluatePolygonCornerAdd(cz.draftCorners, pt);
    if (!check.ok) {
      if (check.reason === 'max_corners') _c.deps.speakSystem(L.msgZoneMaxCorners, true);
      else if (check.reason === 'too_close') _c.deps.speakSystem(L.msgZoneCornerTooClose, true);
      return false;
    }
    cz.draftCorners.push({ lat: pt.lat, lon: pt.lon, acc: pt.acc });
    _c.deps.haptic(30);
    const accM = (typeof pt.acc === 'number' && Number.isFinite(pt.acc)) ? Math.round(pt.acc) : null;
    _c.deps.speakSystem(L.msgZoneCornerMarked(cz.draftCorners.length, Math.round(check.distFromPrev), accM), true);
    _renderCustomZoneUI(_c);
    if (_c.deps.state.showRadar || _c.deps.state.radarPeekActive) _c.deps.drawRadar();
    return true;
  }

  function _undoCustomZoneCorner(_c) {
    const cz = _c.deps.state.customZone;
    if (cz.phase !== 'recording' || !cz.draftCorners.length) return false;
    cz.draftCorners.pop();
    _c.deps.speakSystem(_c.deps.t().msgZoneCornerUndone(cz.draftCorners.length), true);
    _renderCustomZoneUI(_c);
    if (_c.deps.state.showRadar || _c.deps.state.radarPeekActive) _c.deps.drawRadar();
    return true;
  }

  function _finishCustomZoneCorners(_c) {
    const cz = _c.deps.state.customZone;
    const L = _c.deps.t();
    if (cz.phase !== 'recording') return false;
    const res = _c.deps.GpsNav.validatePolygonDraft(cz.draftCorners);
    if (!res.ok) {
      if (res.reason === 'need_min_corners') _c.deps.speakSystem(L.msgZoneNeed3, true);
      else if (res.reason === 'self_intersecting') _c.deps.speakSystem(L.msgZoneCrossed, true);
      else if (res.reason === 'too_small') _c.deps.speakSystem(L.msgZoneTooSmall, true);
      return false;
    }
    cz.draftMetrics = res.metrics;
    const narrowNote = res.narrow ? ` ${L.msgZoneNarrowWarn}` : '';
    // When returning creatures to Home Base (Fairytale Portal) is ON outdoors, always prompt user to choose Home Base!
    if (_c.deps.isHomePortalActive()) {
      cz.phase = 'choose_home';
      _renderCustomZoneUI(_c);
      _c.deps.speakSystem(`${L.customZoneHomePromptPortal}${narrowNote}`, true);
      if (_c.deps.getBtnZoneHomeHere()) _c.deps.focusSafely(_c.deps.getBtnZoneHomeHere());
      return true;
    }
    // When Home Base creature return is OFF outdoors, finalize directly with zone center (still movable anytime via Move Home Base Here!)
    if (narrowNote) _c.deps.addLog(L.msgZoneNarrowWarn);
    return _finalizeCustomZoneHome(_c, 'center');
  }

  function _finalizeCustomZoneHome(_c, homeMode = 'center') {
    const cz = _c.deps.state.customZone;
    const L = _c.deps.t();
    if (!cz.draftCorners || cz.draftCorners.length < 3) return false;
    const ref = cz.draftCorners[0];
    const localDraft = cz.draftCorners.map((c) => _c.deps.gpsToMeters(c.lat, c.lon, ref));
    const metrics = cz.draftMetrics || _c.deps.computePolygonMetrics(localDraft);
    if (!metrics || metrics.areaM2 < 25) return false;

    let homeLL;
    let finalHomeMode = homeMode === 'here' ? 'here' : 'center';
    if (finalHomeMode === 'here') {
      const cur = _c.deps.getCurrentEarthLatLon({ requireLiveFix: true });
      if (!cur) {
        _c.deps.explainRecordingGpsUnavailable();
        return false;
      }
      const hLocal = _c.deps.gpsToMeters(cur.lat, cur.lon, ref);
      if (_c.deps.Geo.pointInPolygon(hLocal.x, hLocal.y, localDraft)) {
        homeLL = { lat: cur.lat, lon: cur.lon };
      } else {
        const ctr = metrics.safeCenter || metrics.centroid;
        homeLL = _c.deps.metersOffsetToLatLon(ctr.x, ctr.y, ref);
        finalHomeMode = 'center';
      }
    } else {
      const ctr = metrics.safeCenter || metrics.centroid;
      homeLL = _c.deps.metersOffsetToLatLon(ctr.x, ctr.y, ref);
    }

    const existingCount = _loadSavedCustomZones(_c).length;
    const rawName = _c.deps.getCustomZoneNameInput() ? _c.deps.getCustomZoneNameInput().value.trim() : '';
    const name = rawName || L.customZoneDefaultName(existingCount + 1);
    const zone = {
      id: `cz-${_c.deps.nowEpoch()}`,
      name,
      corners: cz.draftCorners.map((c) => ({ lat: c.lat, lon: c.lon })),
      home: homeLL,
      homeMode: finalHomeMode,
      widthM: metrics.widthM,
      heightM: metrics.heightM,
      areaM2: metrics.areaM2,
      createdAt: _c.deps.nowEpoch()
    };

    const hadFocusInside = _c.deps.isFocusInside(_c.deps.getCustomZoneHomeStep()) || _c.deps.isFocusInside(_c.deps.$('getCustomZoneRecordRow()')) || _c.deps.isFocusInside(_c.deps.getCustomZoneNameRow());
    if (!_saveCustomZoneRecord(_c, zone)) {
      _c.deps.speakSystem(L.msgSaveFailed, true);
      return false;
    }
    cz.phase = 'idle';
    cz.draftCorners = [];
    cz.draftMetrics = null;
    cz.announcedLoopClose = false;
    cz.activeZoneId = zone.id;
    cz.activeZone = zone;
    if (_c.deps.getCustomZoneNameInput()) _c.deps.getCustomZoneNameInput().value = '';
    _syncRecordingWakeAndMedia(_c);

    _reprojectActiveCustomZone(_c);
    _c.deps.state.outdoorAreaMode = 'custom';
    _c.deps.syncOutdoorModeUI();
    _c.deps.savePrefs();
    if (_c.deps.state.mode !== 'indoor' && _c.deps.state.tutorialStep === 0) {
      _c.deps.spawnParkTargets(false, { keepParkCenter: true });
    }
    _renderCustomZoneUI(_c);
    _c.deps.renderUI(undefined, true);
    const homeLbl = finalHomeMode === 'here' ? L.customZoneHomeHereLbl : L.customZoneHomeCenterLbl;
    _c.deps.speakSystem(L.msgZoneReady(zone.name, zone.corners.length, zone.widthM, zone.heightM, homeLbl, _c.deps.isHomePortalActive()), true);
    if (hadFocusInside && _c.deps.getBtnZoneStart()) _c.deps.focusSafely(_c.deps.getBtnZoneStart());
    return true;
  }

  function _moveCustomZoneHomeHere(_c) {
    const cz = _c.deps.state.customZone;
    if (!_hasActiveCustomZone(_c)) return false;
    const cur = _c.deps.getCurrentEarthLatLon({ requireLiveFix: true });
    if (!cur) {
      _c.deps.explainRecordingGpsUnavailable();
      return false;
    }
    const ref = cz.activeZone.corners[0];
    const localPoly = cz.activeZone.corners.map((c) => _c.deps.gpsToMeters(c.lat, c.lon, ref));
    const hLocal = _c.deps.gpsToMeters(cur.lat, cur.lon, ref);
    let nextHome = { lat: cur.lat, lon: cur.lon };
    let nextMode = 'here';
    if (!_c.deps.Geo.pointInPolygon(hLocal.x, hLocal.y, localPoly)) {
      const m = _c.deps.computePolygonMetrics(localPoly);
      const ctr = (m && (m.safeCenter || m.centroid)) || { x: 0, y: 0 };
      nextHome = _c.deps.metersOffsetToLatLon(ctr.x, ctr.y, ref);
      nextMode = 'center';
    }
    const prevHome = cz.activeZone.home;
    const prevMode = cz.activeZone.homeMode;
    cz.activeZone.home = nextHome;
    cz.activeZone.homeMode = nextMode;
    if (!_saveCustomZoneRecord(_c, cz.activeZone)) {
      cz.activeZone.home = prevHome;
      cz.activeZone.homeMode = prevMode;
      _c.deps.speakSystem(_c.deps.t().msgSaveFailed, true);
      return false;
    }
    _reprojectActiveCustomZone(_c);
    _renderCustomZoneUI(_c);
    _c.deps.renderUI(undefined, true);
    _c.deps.speakSystem(_c.deps.t().msgZoneHomeMoved, true);
    return true;
  }

  function _loadCustomZoneById(_c, id, opts = {}) {
    const zones = _loadSavedCustomZones(_c);
    const found = zones.find((z) => z.id === id);
    if (!found) return false;
    _c.deps.state.customZone.phase = 'idle';
    _c.deps.state.customZone.draftCorners = [];
    _c.deps.state.customZone.draftMetrics = null;
    _c.deps.state.customZone.activeZoneId = found.id;
    _c.deps.state.customZone.activeZone = found;
    _reprojectActiveCustomZone(_c);
    if (!opts.silent) {
      _c.deps.state.outdoorAreaMode = 'custom';
      _c.deps.syncOutdoorModeUI();
      _c.deps.savePrefs();
      if (_c.deps.state.mode !== 'indoor' && _c.deps.state.tutorialStep === 0) {
        _c.deps.spawnParkTargets(false, { keepParkCenter: true });
      }
      _c.deps.speakSystem(_c.deps.t().msgZoneLoaded(found.name, found.widthM, found.heightM), true);
    }
    _renderCustomZoneUI(_c);
    _c.deps.renderUI(undefined, true);
    return true;
  }

  function _deleteCustomZoneById(_c, id) {
    const hadFocus = _c.deps.isFocusInside(_c.deps.getCustomZoneList());
    _c.deps.storage.deleteCustomZoneRecord(id, (n) => _c.deps.t().customZoneDefaultName(n));
    const deletedActive = _c.deps.state.customZone.activeZoneId === id;
    if (deletedActive) {
      _c.deps.state.customZone.activeZoneId = null;
      _c.deps.state.customZone.activeZone = null;
      _c.deps.state.customZone.localPoly = [];
      _c.deps.state.customZone.metrics = null;
      _c.deps.savePrefs();
    }
    _c.lastCustomZonesSig = '';
    _renderCustomZoneUI(_c);
    if (deletedActive && _c.deps.state.mode !== 'indoor' && _c.deps.state.tutorialStep === 0 && (_c.deps.state.targets.length > 0 || _c.deps.state.running)) {
      _c.deps.spawnParkTargets(false);
    }
    _c.deps.updateGpsStatusUI();
    _c.deps.renderUI(undefined, true);
    _c.deps.speakSystem(_c.deps.t().msgZoneDeleted, true);
    if (hadFocus && _c.deps.getBtnZoneStart()) _c.deps.focusSafely(_c.deps.getBtnZoneStart());
  }

  function _clearLastCustomZonesSig(_c) { _c.lastCustomZonesSig = ""; }

  function _reset(_c) {
      _c.listenerReg.dispose();
      _clearLastCustomZonesSig(_c);
      _resetCustomZoneDraft(_c);
    }

  function _dispose(_c) {
      _reset(_c);
    }

  function createCustomZoneController(deps) {
    if (!deps || typeof deps !== 'object') {
      throw new Error('createCustomZoneController: deps object is required');
    }
    const _c = { deps };
    _c.lastCustomZonesSig = '';
    _c.listenerReg = _createLocalListenerRegistry();
    return {
      hasActiveCustomZone() { return _hasActiveCustomZone(_c); },
      loadSavedCustomZones() { return _loadSavedCustomZones(_c); },
      saveCustomZoneRecord(zone) { return _saveCustomZoneRecord(_c, zone); },
      reprojectActiveCustomZone() { return _reprojectActiveCustomZone(_c); },
      renderCustomZoneUI() { return _renderCustomZoneUI(_c); },
      isOutdoorRecordingActive() { return _isOutdoorRecordingActive(_c); },
      syncRecordingWakeAndMedia() { return _syncRecordingWakeAndMedia(_c); },
      resetCustomZoneDraft() { return _resetCustomZoneDraft(_c); },
      startCustomZoneRecording() { return _startCustomZoneRecording(_c); },
      cancelCustomZoneRecording() { return _cancelCustomZoneRecording(_c); },
      markCustomZoneCorner() { return _markCustomZoneCorner(_c); },
      undoCustomZoneCorner() { return _undoCustomZoneCorner(_c); },
      finishCustomZoneCorners() { return _finishCustomZoneCorners(_c); },
      finalizeCustomZoneHome(homeMode = 'center') { return _finalizeCustomZoneHome(_c, homeMode); },
      moveCustomZoneHomeHere() { return _moveCustomZoneHomeHere(_c); },
      loadCustomZoneById(id, opts = {}) { return _loadCustomZoneById(_c, id, opts); },
      deleteCustomZoneById(id) { return _deleteCustomZoneById(_c, id); },
      clearLastCustomZonesSig() { return _clearLastCustomZonesSig(_c); },
      reset() { return _reset(_c); },
      dispose() { return _dispose(_c); }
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

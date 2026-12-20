/**
 * @module game/session-indoor
 * Indoor room mapping and 5-metre personal stride calibration UI adapter.
 * Pure calibration/geometry helpers live in engine/calibration-controller.js
 * and engine/indoor-session.js.
 *
 * Extracted in Assignment 8D Wave 4 (ADR-001 flat two-tier UMD layout).
 */
(function (root) {
  'use strict';

function _restoreIndoorRoomFields(d, prevRoom) {
    d.state.indoorRoom.name = prevRoom.name;
    d.state.indoorRoom.widthM = prevRoom.widthM;
    d.state.indoorRoom.lengthM = prevRoom.lengthM;
    d.state.indoorRoom.halfW = prevRoom.halfW;
    d.state.indoorRoom.halfL = prevRoom.halfL;
    d.state.indoorRoom.phase = prevRoom.phase;
  }

function _loadSavedIndoorRoomById(d, id) {
    const rooms = d.loadSavedIndoorRooms();
    const found = rooms.find((r) => r.id === id);
    if (!found) return false;
    const prevRoom = { name: d.state.indoorRoom.name, widthM: d.state.indoorRoom.widthM, lengthM: d.state.indoorRoom.lengthM, halfW: d.state.indoorRoom.halfW, halfL: d.state.indoorRoom.halfL, phase: d.state.indoorRoom.phase };
    const prevPlayMode = d.state.indoorPlayMode;
    d.state.indoorRoom.name = found.name;
    d.state.indoorRoom.widthM = found.widthM;
    d.state.indoorRoom.lengthM = found.lengthM;
    d.state.indoorRoom.halfW = found.widthM / 2;
    d.state.indoorRoom.halfL = found.lengthM / 2;
    d.state.indoorRoom.phase = 'idle';
    d.state.indoorPlayMode = 'room';
    const calCheck = d.validateIndoorCalibration();
    if (!calCheck.valid) {
      _restoreIndoorRoomFields(d, prevRoom);
      d.state.indoorPlayMode = prevPlayMode;
      d.speakSystem(d.t().msgRoomTooSmallForCatchRadius || d.t().msgInvalidIndoorCalibration, true);
      return false;
    }
    if (d.state.activeRiddle) d.closeRiddle();
    d.state.hasPlayedIndoorBefore = true;
    d.savePrefs();
    _syncIndoorRoomUI(d, { refreshList: true });
    d.syncStartPromptCard();
    let spawnedOk = true;
    if (d.state.mode === 'indoor' && d.state.tutorialStep === 0 && (d.state.targets.length > 0 || d.state.running)) {
      spawnedOk = d.spawnParkTargets(false);
    }
    d.renderUI(undefined, true);
    if (spawnedOk) {
      d.speakSystem(d.t().msgRoomLoaded(found.name, found.widthM.toFixed(1), found.lengthM.toFixed(1)), true);
    }
    return true;
  }

function _deleteSavedIndoorRoomById(d, id) {
    const hadFocus = d.isFocusInside(d.indoorRoomList);
    const prevRooms = d.loadSavedIndoorRooms();
    const targetRoom = prevRooms.find((r) => r.id === id);
    d.storage.deleteIndoorRoomRecord(id, (n) => d.t().indoorRoomDefaultName(n));
    d.clearLastIndoorRoomsSig();
    const deletedActive = Boolean(
      targetRoom &&
      d.state.indoorPlayMode === 'room' &&
      ((d.state.indoorRoom.name && d.state.indoorRoom.name === targetRoom.name) ||
        (Math.abs((d.state.indoorRoom.widthM || 0) - targetRoom.widthM) < 0.05 && Math.abs((d.state.indoorRoom.lengthM || 0) - targetRoom.lengthM) < 0.05))
    );
    if (deletedActive) {
      d.state.indoorRoom.name = '';
      _clearIndoorRoomMode(d, false);
    }
    d.renderIndoorRoomList();
    if (hadFocus && d.btnQuickMapRoom) d.focusSafely(d.btnQuickMapRoom);
    d.speakSystem(d.t().msgRoomDeleted, true);
  }

function _syncStrideCalUI(d) {
    const L = d.t();
    const active = Boolean(d.state.strideCal && d.state.strideCal.active);
    if (d.btnStrideCalStart) d.setTextIfChanged(d.btnStrideCalStart, L.strideCalStartBtn);
    if (d.btnStrideCalFinish) d.setTextIfChanged(d.btnStrideCalFinish, L.strideCalFinishBtn);
    if (d.btnStrideCalCancel) d.setTextIfChanged(d.btnStrideCalCancel, L.strideCalCancelBtn);
    if (d.strideCalStartWrap) d.strideCalStartWrap.classList.toggle('hidden', active);
    if (d.strideCalActiveWrap) d.strideCalActiveWrap.classList.toggle('hidden', !active);
    if (d.strideCalStatus) {
      d.setTextIfChanged(d.strideCalStatus, active ? L.strideCalStatusActive(d.state.strideCal.steps || 0) : '');
    }
  }

function _isStrideCalSessionStale(d, calSessionId) {
    return !d.state.strideCal || d.state.strideCal.sessionId !== calSessionId || !d.state.strideCal.pending;
  }

function _rejectStrideCalPermission(d, perm) {
    if (perm && perm.motion !== 'unsupported' && perm.motion !== 'denied' && perm.orientation !== 'denied') {
      return false;
    }
    d.state.strideCal.pending = false;
    const L = d.t();
    const msg = (!perm || perm.motion === 'unsupported')
      ? (L.msgStrideCalMotionDenied || L.msgMotionUnsupported || L.msgMotionDenied)
      : (L.msgStrideCalMotionDenied || L.msgMotionDenied);
    if (d.strideCalStatus) d.setTextIfChanged(d.strideCalStatus, msg);
    d.speakSystem(msg, true);
    return true;
  }

async function _startStrideCalibration(d) {
    d.initAudio();
    if (d.state.tutorialStep > 0) d.endTutorial(false, { skipSpawn: true });
    if (d.state.running) d.setGameRunning(false, false);
    const calSessionId = (d.state.strideCal && d.state.strideCal.sessionId ? d.state.strideCal.sessionId : 0) + 1;
    d.state.strideCal = { active: false, pending: true, sessionId: calSessionId, steps: 0, targetDistM: 5.0 };
    if (d.strideCalStatus && d.t().msgWaitingMotionPermission) d.setTextIfChanged(d.strideCalStatus, d.t().msgWaitingMotionPermission);
    const perm = await d.requestMotionPermissions();
    if (_isStrideCalSessionStale(d, calSessionId)) return false;
    if (typeof document !== 'undefined' && document.hidden) {
      d.state.strideCal.pending = false;
      return false;
    }
    if (_rejectStrideCalPermission(d, perm)) return false;
    await d.ensureAudioRunning();
    if (_isStrideCalSessionStale(d, calSessionId) || (typeof document !== 'undefined' && document.hidden)) {
      if (d.state.strideCal && d.state.strideCal.sessionId === calSessionId) d.state.strideCal.pending = false;
      return false;
    }
    d.attachIndoorOrientationListeners();
    if (d.getIndoorPdr()) d.getIndoorPdr().reset();
    d.state.strideCal = { active: true, pending: false, sessionId: calSessionId, steps: 0, targetDistM: 5.0, stepSwings: [] };
    _syncStrideCalUI(d);
    if (d.btnStrideCalFinish) d.focusSafely(d.btnStrideCalFinish);
    d.speakSystem(d.t().msgStrideCalStart, true, ['stride_cal_start']);
    return true;
  }

function _finishStrideCalibration(d) {
    if (!d.state.strideCal || !d.state.strideCal.active) return false;
    const steps = d.state.strideCal.steps || 0;
    if (steps < 3) {
      d.speakSystem(d.t().msgStrideCalNeedSteps, true);
      return false;
    }
    const targetDist = d.state.strideCal.targetDistM || 5.0;
    const rawMeasured = targetDist / steps;
    // MOV-011: Reject implausible stride results BEFORE clamping instead of silently saving clamped bounds.
    if (!Number.isFinite(rawMeasured) || rawMeasured < 0.32 || rawMeasured > 0.85) {
      d.recordDiag('stride_cal', `rejected steps=${steps} raw=${rawMeasured.toFixed(2)}m`);
      d.speakSystem(d.t().msgStrideCalImplausible(steps, rawMeasured.toFixed(2)), true);
      return false;
    }
    const measured = Math.round(rawMeasured * 100) / 100;
    const rawSwings = Array.isArray(d.state.strideCal.stepSwings)
      ? d.state.strideCal.stepSwings.filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0.4).sort((a, b) => a - b)
      : [];
    const medianSwing = rawSwings.length > 0
      ? rawSwings[Math.floor(rawSwings.length / 2)]
      : null;
    d.state.strideCal.active = false;
    d.state.strideM = measured;
    d.state.personalStrideM = measured;
    d.state.personalSwingRef = (medianSwing !== null) ? Math.min(10.0, Math.max(1.2, Math.round(medianSwing * 100) / 100)) : null;
    d.state.personalStrideSource = 'calibrated';
    d.state.strideActiveSource = 'calibrated';
    d.state.strideProfile = 'custom';
    if (d.strideProfileSelect) d.setValIfChanged(d.strideProfileSelect, 'custom');
    if (d.strideSlider) d.strideSlider.value = measured.toFixed(2);
    if (d.strideVal) d.setTextIfChanged(d.strideVal, `${measured.toFixed(2)} m`);
    d.syncSliderAria();
    _syncStrideCalUI(d);
    d.savePrefs();
    d.playRoomFinishChord();
    d.recordDiag('stride_cal', `steps=${steps} stride=${measured.toFixed(2)}m`);
    if (d.btnStrideCalStart) d.focusSafely(d.btnStrideCalStart);
    d.speakSystem(d.t().msgStrideCalDone(measured.toFixed(2), steps), true, ['stride_cal_done']);
    return true;
  }

function _cancelStrideCalibration(d, announce = true) {
    if (!d.state.strideCal || (!d.state.strideCal.active && !d.state.strideCal.pending)) return;
    d.state.strideCal.sessionId = (d.state.strideCal.sessionId || 0) + 1;
    d.state.strideCal.pending = false;
    d.state.strideCal.active = false;
    d.state.strideCal.steps = 0;
    _syncStrideCalUI(d);
    if (announce && d.btnStrideCalStart) d.focusSafely(d.btnStrideCalStart);
    if (announce) d.speakSystem(d.t().msgStrideCalCancelled, true);
  }

function _syncIndoorRoomRecordingStatus(d, L) {
    const onWall1 = d.state.indoorRoom.phase === 'wall1';
    if (d.roomCorner2Wrap) d.roomCorner2Wrap.classList.toggle('hidden', !onWall1);
    if (d.roomFinishWrap) d.roomFinishWrap.classList.toggle('hidden', onWall1);
    if (!d.indoorRoomStatus) return;
    const legM = (d.state.indoorRoom.legDistM || 0).toFixed(1);
    const legS = d.state.indoorRoom.legSteps || 0;
    const capR = Math.max(0.8, Math.min(1.5, d.state.indoorCatchRadiusM || 1.0));
    const minSideM = Math.max(1.5, Math.ceil(((capR / 0.90 / Math.SQRT2) * 2) * 10) / 10).toFixed(1);
    const minHint = typeof L.msgRoomMinHint === 'function' ? ' ' + L.msgRoomMinHint(minSideM) : '';
    const statusMsg = d.state.indoorRoom.pending && L.msgWaitingMotionPermission
      ? L.msgWaitingMotionPermission
      : (onWall1
        ? L.roomStatusWall1(legM, legS) + minHint
        : L.roomStatusWall2((d.state.indoorRoom.wall1M || 0).toFixed(1), legM, legS) + minHint);
    d.setTextIfChanged(d.indoorRoomStatus, statusMsg);
  }

function _syncIndoorRoomUI(d, opts = {}) {
    const L = d.t();
    if (d.btnQuickMapRoom && L.startPromptMapRoomBtn) d.setTextIfChanged(d.btnQuickMapRoom, L.startPromptMapRoomBtn);
    if (d.btnClearIndoorRoom && L.clearIndoorRoomBtn) d.setTextIfChanged(d.btnClearIndoorRoom, L.clearIndoorRoomBtn);
    if (d.btnClearRoomWrap) d.btnClearRoomWrap.classList.toggle('hidden', !(d.state.indoorPlayMode === 'room' && d.hasActiveIndoorRoom()));
    if (d.indoorRoomNameInput) {
      if (d.indoorRoomNameInput.placeholder !== L.indoorRoomNamePlaceholder) d.indoorRoomNameInput.placeholder = L.indoorRoomNamePlaceholder;
      d.setAttrIfChanged(d.indoorRoomNameInput, 'aria-label', L.indoorRoomNameAria);
    }
    if (opts && opts.refreshList) d.renderIndoorRoomList();
    if (!d.indoorRoomCard) return;
    const rec = d.isIndoorRoomRecording();
    if (d.indoorRoomCard.classList.contains('hidden') === rec) {
      d.indoorRoomCard.classList.toggle('hidden', !rec);
      d.syncModalIsolation();
    }
    d.setAttrIfChanged(d.indoorRoomCard, 'aria-label', L.indoorRoomAria);
    if (d.indoorRoomTitle) d.setTextIfChanged(d.indoorRoomTitle, L.indoorRoomTitle);
    if (d.btnRoomCorner2) d.setTextIfChanged(d.btnRoomCorner2, L.roomCorner2Btn);
    if (d.btnRoomFinish) d.setTextIfChanged(d.btnRoomFinish, L.roomFinishBtn);
    if (d.btnRoomCancel) d.setTextIfChanged(d.btnRoomCancel, L.startPromptCancelBtn);
    if (rec) _syncIndoorRoomRecordingStatus(d, L);
  }

function _handleIndoorRoomPermissionDenied(d, perm) {
    const hadFocus = d.isFocusInside(d.indoorRoomCard);
    const returnSurface = d.state.indoorRoom.returnSurface;
    d.state.indoorRoom.pending = false;
    d.state.indoorRoom.phase = 'idle';
    d.state.indoorRoom.returnSurface = 'play';
    _syncIndoorRoomUI(d);
    if (returnSurface === 'start_prompt' && d.startPromptCard) {
      d.openStartPrompt({ initialIndoorView: 'configure', silent: true });
      if (d.btnStartPromptMapRoom) d.focusSafely(d.btnStartPromptMapRoom);
    } else if (returnSurface === 'quick_drawer') {
      d.setQuickDrawerOpen(true, 'play');
      if (d.btnQuickMapRoom) d.focusSafely(d.btnQuickMapRoom);
    } else if (hadFocus) {
      d.restorePlayFocus();
    }
    const msg = (!perm || perm.motion === 'unsupported')
      ? (d.t().msgMotionUnsupported || d.t().msgMotionDenied)
      : (d.t().msgRoomMotionDenied || d.t().msgMotionDenied);
    d.speakSystem(msg, true);
    return false;
  }

function _resetIndoorRoomMappingSession(d, mapSessionId) {
    d.state.indoorRoom.sessionId = mapSessionId;
    d.state.indoorRoom.pending = true;
    d.state.indoorRoom.phase = 'wall1';
    d.state.indoorRoom.wall1M = 0;
    d.state.indoorRoom.wall2M = 0;
    d.state.indoorRoom.legDistM = 0;
    d.state.indoorRoom.legSteps = 0;
    if (d.getIndoorPdr()) d.getIndoorPdr().reset();
    if (d.getIndoorDriftLeash()) d.getIndoorDriftLeash().resetSession(d.nowPerf());
  }

function _isIndoorRoomSessionStale(d, mapSessionId, requireWall1) {
    if (d.state.indoorRoom.sessionId !== mapSessionId || !d.state.indoorRoom.pending) return true;
    if (requireWall1 && d.state.indoorRoom.phase !== 'wall1') return true;
    return false;
  }

async function _startIndoorRoomMapping(d) {
    d.initAudio();
    d.startMediaAnchor();
    const cameFromQuickDrawer = Boolean(d.state.quickDrawerOpen);
    const cameFromStartPrompt = Boolean(!cameFromQuickDrawer && d.startPromptCard && !d.startPromptCard.classList.contains('hidden'));
    d.state.indoorRoom.returnSurface = cameFromQuickDrawer ? 'quick_drawer' : (cameFromStartPrompt ? 'start_prompt' : 'play');
    d.state.indoorRoom.returnTab = d.state.activeTab;
    d.closeStartPrompt(false, { cancelled: cameFromStartPrompt });
    d.dismissWelcomeCard(false);
    d.setQuickDrawerOpen(false, 'none');
    d.switchTab('play', false);
    if (d.state.tutorialStep > 0) d.endTutorial(false, { skipSpawn: true });
    if (d.state.running) d.setGameRunning(false, false);
    d.clearActiveGpsWatch();
    d.state.mode = 'indoor';
    if (d.getIndoorTracker()) {
      d.getIndoorTracker().onModeRestored(d.nowPerf(), {
        freshCenterStart: true,
        freshReference: d.captureCurrentIndoorReference()
      });
      d.syncPositionRecoveryUI();
    }
    const mapSessionId = (d.state.indoorRoom.sessionId || 0) + 1;
    _resetIndoorRoomMappingSession(d, mapSessionId);
    _syncIndoorRoomUI(d);
    if (d.indoorRoomTitle) d.focusSafely(d.indoorRoomTitle);
    const perm = await d.requestMotionPermissions();
    // SAF-005: Ignore delayed permission completion if cancelled, superseded, or hidden.
    if (_isIndoorRoomSessionStale(d, mapSessionId, true)) return false;
    if (typeof document !== 'undefined' && document.hidden) {
      d.state.indoorRoom.pending = false;
      d.state.indoorRoom.phase = 'idle';
      _syncIndoorRoomUI(d);
      return false;
    }
    if (!perm || perm.motion === 'unsupported' || perm.motion === 'denied' || perm.orientation === 'denied') {
      return _handleIndoorRoomPermissionDenied(d, perm);
    }
    await d.ensureAudioRunning();
    if (_isIndoorRoomSessionStale(d, mapSessionId, false) || (typeof document !== 'undefined' && document.hidden)) {
      if (d.state.indoorRoom.sessionId === mapSessionId) {
        d.state.indoorRoom.pending = false;
        d.state.indoorRoom.phase = 'idle';
        _syncIndoorRoomUI(d);
      }
      return false;
    }
    d.state.indoorRoom.pending = false;
    _syncIndoorRoomUI(d);
    d.attachIndoorOrientationListeners();
    d.requestWakeLock();
    d.speakSystem(d.t().msgRoomStart, true, ['room_start']);
    return true;
  }

function _markIndoorRoomCorner2(d) {
    if (!d.state.indoorRoom || d.state.indoorRoom.phase !== 'wall1') return false;
    // SAF-004: Conservative downward rounding; never silently enlarge a measured wall below 1.5m.
    const rawM = d.state.indoorRoom.legDistM || 0;
    const w1 = Math.min(25, Math.floor(rawM * 10) / 10);
    if (w1 < 1.5) {
      d.speakSystem(rawM > 0.1 ? d.t().msgRoomBelowMin(w1.toFixed(1)) : d.t().msgRoomTooShort, true);
      return false;
    }
    d.state.indoorRoom.wall1M = w1;
    d.state.indoorRoom.legDistM = 0;
    d.state.indoorRoom.legSteps = 0;
    d.state.indoorRoom.phase = 'wall2';
    if (d.getIndoorPdr()) d.getIndoorPdr().clearPendingMotion();
    d.playRoomCornerChime();
    _syncIndoorRoomUI(d);
    if (d.btnRoomFinish) d.focusSafely(d.btnRoomFinish);
    d.speakSystem(d.t().msgRoomCorner2(w1.toFixed(1)), true, ['room_corner2']);
    return true;
  }

function _finishIndoorRoomMapping(d) {
    if (!d.state.indoorRoom || d.state.indoorRoom.phase !== 'wall2') return false;
    // SAF-004: Conservative downward rounding; never silently enlarge a measured wall below 1.5m.
    const rawM = d.state.indoorRoom.legDistM || 0;
    const w2 = Math.min(25, Math.floor(rawM * 10) / 10);
    if (w2 < 1.5) {
      d.speakSystem(rawM > 0.1 ? d.t().msgRoomBelowMin(w2.toFixed(1)) : d.t().msgRoomTooShort, true);
      return false;
    }
    const w1 = d.state.indoorRoom.wall1M || 0;
    if (w1 < 1.5) {
      d.speakSystem(d.t().msgRoomBelowMin(w1.toFixed(1)), true);
      return false;
    }
    const capR = Math.max(0.8, Math.min(1.5, d.state.indoorCatchRadiusM || 1.0));
    if (Math.hypot((w2 / 2) * 0.90, (w1 / 2) * 0.90) <= capR) {
      d.speakSystem(d.t().msgRoomTooSmallForCatchRadius || d.t().msgInvalidIndoorCalibration, true);
      return false;
    }
    const existingRooms = d.loadSavedIndoorRooms();
    const rawRoomName = d.indoorRoomNameInput ? d.indoorRoomNameInput.value.trim() : '';
    const roomName = rawRoomName || d.t().indoorRoomDefaultName(existingRooms.length + 1);
    const saved = d.storage.saveIndoorRoomRecord({ id: `room-${d.nowEpoch()}`, name: roomName, widthM: w2, lengthM: w1 }, (n) => d.t().indoorRoomDefaultName(n));
    if (!saved) {
      d.speakSystem(d.t().msgSaveFailed, true);
      return false;
    }
    d.state.indoorRoom.name = roomName;
    d.state.indoorRoom.wall2M = w2;
    d.state.indoorRoom.lengthM = w1;
    d.state.indoorRoom.widthM = w2;
    d.state.indoorRoom.halfL = w1 / 2;
    d.state.indoorRoom.halfW = w2 / 2;
    d.state.indoorRoom.legDistM = 0;
    d.state.indoorRoom.legSteps = 0;
    d.state.indoorRoom.phase = 'idle';
    d.state.indoorPlayMode = 'room';
    d.state.hasPlayedIndoorBefore = true;
    d.state.sessionConfigured = false;
    if (d.indoorRoomNameInput) d.indoorRoomNameInput.value = '';
    d.clearLastIndoorRoomsSig();
    d.recordDiag('room', `saved ${w2.toFixed(1)}x${w1.toFixed(1)}m`);
    d.savePrefs();
    d.playRoomFinishChord();
    _syncIndoorRoomUI(d, { refreshList: true });
    if (d.startPromptCard) {
      d.openStartPrompt({ initialIndoorView: 'returning', silent: true });
    }
    d.renderUI(undefined, true);
    d.speakSystem(d.t().msgRoomDone(w2.toFixed(1), w1.toFixed(1), d.isHomePortalActive()), true);
    return true;
  }

function _cancelIndoorRoomMapping(d, restoreFocus = true, announce = true) {
    if (!d.isIndoorRoomRecording() && !(d.state.indoorRoom && d.state.indoorRoom.pending)) return;
    const hadFocus = d.isFocusInside(d.indoorRoomCard);
    const returnSurface = d.state.indoorRoom.returnSurface || 'play';
    d.state.indoorRoom.returnSurface = null;
    d.state.indoorRoom.sessionId = (d.state.indoorRoom.sessionId || 0) + 1;
    d.state.indoorRoom.pending = false;
    d.state.indoorRoom.phase = 'idle';
    d.state.indoorRoom.legDistM = 0;
    d.state.indoorRoom.legSteps = 0;
    _syncIndoorRoomUI(d);
    if (restoreFocus && hadFocus) {
      if (returnSurface === 'quick_drawer') {
        d.state.quickDrawerPane = 'indoor';
        d.setQuickDrawerOpen(true);
        const target = d.$('btnQuickMapRoom') || d.$('quickDrawerTitle');
        if (target) d.focusSafely(target);
      } else if (returnSurface === 'start_prompt' && d.startPromptCard) {
        d.openStartPrompt({
          initialIndoorView: 'configure',
          focusEl: d.btnStartPromptMapRoom || d.startPromptTitle,
          silent: true
        });
      } else {
        d.restorePlayFocus();
      }
    }
    if (announce) d.speakSystem(d.t().msgRoomCancelled, true);
  }

function _clearIndoorRoomMode(d, announce = true) {
    if (d.state.activeRiddle) d.closeRiddle();
    d.state.indoorPlayMode = 'radius';
    d.savePrefs();
    _syncIndoorRoomUI(d, { refreshList: true });
    d.syncStartPromptCard();
    let spawnedOk = true;
    if (d.state.mode === 'indoor' && d.state.targets.length > 0 && d.state.tutorialStep === 0) {
      spawnedOk = d.spawnParkTargets(false);
    }
    d.renderUI(undefined, true);
    if (announce && spawnedOk) d.speakSystem(d.t().msgRoomSwitchedRadius, true);
  }

  class SessionIndoorController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createSessionIndoorController: deps object is required');
      }
      this.deps = deps;
    }

    loadSavedIndoorRoomById(id) { return _loadSavedIndoorRoomById(this.deps, id); }
    deleteSavedIndoorRoomById(id) { return _deleteSavedIndoorRoomById(this.deps, id); }
    syncStrideCalUI() { return _syncStrideCalUI(this.deps); }
    startStrideCalibration() { return _startStrideCalibration(this.deps); }
    finishStrideCalibration() { return _finishStrideCalibration(this.deps); }
    cancelStrideCalibration(announce = true) { return _cancelStrideCalibration(this.deps, announce); }
    syncIndoorRoomUI(opts = {}) { return _syncIndoorRoomUI(this.deps, opts); }
    startIndoorRoomMapping() { return _startIndoorRoomMapping(this.deps); }
    markIndoorRoomCorner2() { return _markIndoorRoomCorner2(this.deps); }
    finishIndoorRoomMapping() { return _finishIndoorRoomMapping(this.deps); }
    cancelIndoorRoomMapping(restoreFocus = true, announce = true) { return _cancelIndoorRoomMapping(this.deps, restoreFocus, announce); }
    clearIndoorRoomMode(announce = true) { return _clearIndoorRoomMode(this.deps, announce); }

    reset() {
      this.cancelStrideCalibration(false);
      this.cancelIndoorRoomMapping(false, false);
    }

    dispose() {
      this.reset();
    }
  }

  function createSessionIndoorController(deps) {
    return new SessionIndoorController(deps);
  }

  const api = { createSessionIndoorController, SessionIndoorController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.SessionIndoor = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

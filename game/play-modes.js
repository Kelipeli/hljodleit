/**
 * @module game/play-modes
 * Indoor, Outdoor GPS (including filter/recovery orchestration), and Simulation mode transitions.
 *
 * Extracted in Assignment 8D Wave 5B (ADR-001 flat two-tier UMD layout).
 * Uses _d as the injected deps parameter so local loop variables cannot shadow it.
 */
(function (root) {
  'use strict';

async function _enableIndoorMode(_d, autoStart = false, opts = {}) {
    if (_d.state.indoorStarting) return;
    if (autoStart) {
      const calCheck = _d.validateIndoorCalibration();
      if (!calCheck.valid) {
        _d.state.running = false;
        if (_d.startPromptCard) _d.openStartPrompt({ initialIndoorView: 'configure', silent: true, initialAnnouncement: _d.t().msgInvalidIndoorCalibration });
        else _d.speakSystem(_d.t().msgInvalidIndoorCalibration, true);
        return;
      }
    }
    _d.state.indoorStarting = true;
    _d.set_indoorStartSuperseded(false);
    try {
      _d.invalidatePendingOsmFetches();
      _d.cancelStrideCalibration(false);
      if (autoStart) _d.cancelIndoorRoomMapping(false, false);
      _d.hideAudioRecoveryBanner();
      _d.hideIntroNextActionCard();
      // Unlock Web Audio and kick off iOS Motion & Orientation permission synchronously BEFORE mediaAnchor/DOM churn!
      _d.initAudio();
      const permPromise = _d.requestMotionPermissions();
      if (autoStart) _d.startMediaAnchor();
      _d.clearActiveGpsWatch();
    _d.invalidatePendingOsmFetches();
      const perm = await permPromise;
      // Critical on iOS Safari: permission dialogs can interrupt AudioContext, so resume & reassert right after!
      await _d.ensureAudioRunning(true);
      if (autoStart) _d.reassertMediaAnchor();

      const motionUnsupported = perm.orientation === 'unsupported' || perm.motion === 'unsupported';
      const motionDenied = perm.orientation === 'denied' || perm.motion === 'denied' || motionUnsupported;
      const hiddenAfterAwait = Boolean(typeof document !== 'undefined' && document.hidden);
      _d.state.indoorFallbackControls = motionDenied;
      _d.state.hasAbsoluteCompass = false;
      _d.state.indoorOriginDeg = null;
      if (typeof _d.get_indoorPdr() !== 'undefined' && _d.get_indoorPdr()) _d.get_indoorPdr().reset();
      _d.resetIndoorSensorWatchdog(_d.nowPerf());
      _d.attachIndoorOrientationListeners();

      const modeChanged = _d.state.mode !== 'indoor';
      if (modeChanged) {
        if (_d.state.tutorialStep > 0) _d.endTutorial(false, { skipSpawn: true });
        _d.closeStartPrompt(false);
        _d.state.sessionConfigured = false;
        if (!autoStart && !_d.state.running) _d.state.hasStartedOnce = false;
        _d.releasePortalQueue(false);
        if (typeof _d.resetCustomZoneDraft === 'function') _d.resetCustomZoneDraft();
        if (typeof _d.resetLinearRouteDraft === 'function') _d.resetLinearRouteDraft();
        _d.state.walkGoalProgress = 0;
      }
      _d.state.mode = 'indoor';
      _d.state.lastBoundaryWarnAt = 0;
      if (_d.indoorBoundaryBanner) _d.indoorBoundaryBanner.classList.add('hidden');
      _d.state.gpsAccuracy = null;
      let restoredIndoor = null;
      let shouldOpenIndoorSetup = false;
      if (autoStart) {
        if (_d.get_indoorDriftLeash()) _d.get_indoorDriftLeash().resetSession(_d.nowPerf());
        _d.state.player.x = 0;
        _d.state.player.y = 0;
        _d.state.player.heading = 0;
        _d.state.parkCenter = { x: 0, y: 0 };
        if (_d.get_indoorTracker()) {
          _d.get_indoorTracker().onModeRestored(_d.nowPerf(), {
            freshCenterStart: true,
            freshReference: _d.captureCurrentIndoorReference()
          });
        }
        _d.syncPositionRecoveryUI();
      } else if (_d.get_indoorTracker()) {
        restoredIndoor = _d.get_indoorTracker().onModeRestored(_d.nowPerf(), {
          freshCenterStart: false,
          currentRoomGeometry: _d.getCurrentIndoorRoomGeometry(),
          isRunning: Boolean(_d.state.running)
        });
        if (restoredIndoor.restoredReference) {
          _d.state.player.x = restoredIndoor.restoredReference.x;
          _d.state.player.y = restoredIndoor.restoredReference.y;
          _d.state.player.heading = restoredIndoor.restoredReference.heading;
          _d.state.parkCenter = { ...restoredIndoor.restoredReference.parkCenter };
          _d.state.sessionConfigured = true;
        } else {
          _d.state.player.x = 0;
          _d.state.player.y = 0;
          _d.state.player.heading = 0;
          _d.state.parkCenter = { x: 0, y: 0 };
        }
        if (restoredIndoor.requiresConfirmation) {
          _d.presentPositionConfirmationUI(restoredIndoor.state.reason || 'mode_restored_unresolved', { silent: Boolean(opts && opts.silent) });
        } else {
          if (opts && opts.fromModeSwitch && (opts.wasRunning || _d.state.running)) {
            // Never silently establish a new indoor physical centre from an active outdoor session.
            _d.state.running = false;
            _d.state.sessionConfigured = false;
            _d.stopTickLoop();
            _d.btnStart.classList.remove('warn');
            _d.btnStart.classList.add('primary');
            _d.btnAnnounce.disabled = true;
            _d.setLabelWithIcon(_d.btnStart, _d.state.toneStyle === 'explorer' ? _d.t().explorerStartBtn : _d.t().start);
            shouldOpenIndoorSetup = true;
          }
          _d.syncPositionRecoveryUI();
        }
      } else {
        _d.state.player.x = 0;
        _d.state.player.y = 0;
        _d.state.player.heading = 0;
        _d.state.parkCenter = { x: 0, y: 0 };
        _d.syncPositionRecoveryUI();
      }
      if (autoStart && _d.get_indoorStartSuperseded()) {
        return;
      }
      if (autoStart && !hiddenAfterAwait) {
        const allowIntro = Boolean(opts && (opts.allowIntroHunt === true || opts.isFirstIndoorPlay === true));
        const isFirstIntroHunt = Boolean(allowIntro && _d.isEligibleForIntroHunt());
        _d.state.introHunt = { active: isFirstIntroHunt, completed: !!_d.state.introHuntCompleted, creatureId: 'cricket' };
        _d.closeStartPrompt(false);
        _d.state.sessionConfigured = true;
        _d.state.hasPlayedIndoorBefore = true;
        _d.savePrefs();
        _d.state.running = true;
        _d.state.hasStartedOnce = true;
        _d.state.lastTickAt = _d.nowPerf();
        _d.requestWakeLock();
        _d.startMediaAnchor();
        _d.btnStart.classList.remove('primary');
        _d.btnStart.classList.add('warn');
        _d.btnAnnounce.disabled = false;
        _d.setLabelWithIcon(_d.btnStart, _d.t().pause);
      } else if (hiddenAfterAwait && autoStart) {
        _d.state.sessionConfigured = true;
        _d.state.running = false;
        if (_d.get_indoorTracker()) _d.get_indoorTracker().onPause(_d.nowPerf(), _d.captureCurrentIndoorReference());
      }
      if (_d.state.running) _d.startTickLoop();
      else _d.stopTickLoop();
      if (modeChanged || autoStart || _d.state.targets.length === 0) {
        _d.spawnParkTargets(false, { keepParkCenter: Boolean(restoredIndoor && restoredIndoor.restoredReference) });
      }
      _d.syncSessionControlRow();
      if (!(opts && opts.keepTab)) _d.switchTab('play');
      if (autoStart && !hiddenAfterAwait) _d.setQuickDrawerOpen(false, 'play');
      _d.applyLanguage();
      if (shouldOpenIndoorSetup && _d.startPromptCard && !hiddenAfterAwait) {
        _d.openStartPrompt();
        return;
      }
      if (hiddenAfterAwait) return;
      if (autoStart && (!_d.get_audioCtx() || _d.get_audioCtx().state !== 'running')) {
        _d.showAudioRecoveryBanner();
      }
      if (autoStart && _d.state.targets.length === 0) return;
      if (autoStart) _d.tick();
      if (opts && opts.silent) return;
      if (_d.isPositionConfirmationRequired() || _d.isAudioRecoveryBlocking()) return;
      if (motionDenied) {
        if (motionUnsupported) {
          _d.speakSystem(_d.t().msgMotionUnsupportedPlay || _d.t().msgMotionUnsupported || _d.t().msgMotionDenied, true);
        } else {
          _d.speakSystem(_d.t().msgMotionDenied, true, ['motion_denied']);
        }
      } else {
        const L = _d.t();
        let msg;
        if (autoStart && _d.state.introHunt && _d.state.introHunt.active) {
          const pip = _d.getCreatureById('cricket');
          const pipName = pip && pip.names ? (pip.names[_d.state.lang] || pip.names.en) : 'Pip';
          msg = L.msgIntroHuntStart(pipName);
        } else if (autoStart && _d.isIndoorRoomActive()) {
          const w = Number(_d.state.indoorRoom.widthM || 3).toFixed(1);
          const l = Number(_d.state.indoorRoom.lengthM || 3).toFixed(1);
          msg = `${L.lastIndoorRoom(w, l)} — ${L.msgIndoorStart}`;
        } else {
          msg = autoStart
            ? L.msgIndoorCenterReady(_d.state.indoorRadiusM.toFixed(1), _d.state.indoorCatchRadiusM.toFixed(1))
            : L.msgIndoorStart;
        }
        _d.speakSystem(msg);
      }
    } finally {
      _d.state.indoorStarting = false;
    }
  }

async function _startIndoorFromCenter(_d, opts = {}) {
    return _enableIndoorMode(_d, true, opts);
  }

async function _enableGpsMode(_d, opts = {}) {
    const simGeoPerm = _d.DEV_SIM_ENABLED ? _d.get_devSim().permissions.geolocation : null;
    const hasNativeGeo = ('geolocation' in navigator) && navigator.geolocation && typeof navigator.geolocation.watchPosition === 'function';
    if (simGeoPerm === 'unsupported' || (!_d.DEV_SIM_ENABLED && !hasNativeGeo)) {
      _d.state.permissions.geolocation = 'unsupported';
      _enableSimMode(_d, { silent: true });
      _d.updateGpsStatusUI();
      _d.speakSystem(_d.t().msgGpsUnsupported, true);
      return;
    }
    if (_d.state.gpsStarting) return;
    _d.state.gpsStarting = true;
    try {
      _d.initAudio();
      _d.clearActiveGpsWatch();
    _d.invalidatePendingOsmFetches();

      const gpsMotionPerm = await _d.requestMotionPermissions();
      const gpsMotionDenied = Boolean(gpsMotionPerm && (gpsMotionPerm.motion === 'denied' || gpsMotionPerm.orientation === 'denied' || gpsMotionPerm.motion === 'unsupported' || gpsMotionPerm.orientation === 'unsupported'));
      await _d.ensureAudioRunning();

      _d.state.indoorFallbackControls = false;
      _d.state.hasAbsoluteCompass = false;
      _d.state.relativeFallbackOffsetDeg = 0;
      _d.state.indoorOriginDeg = null;
      _d.state.gpsSignalLost = false;
      _d.state.gpsUnreliableAnnounced = false;
      _d.attachIndoorOrientationListeners();

      if (_d.state.tutorialStep > 0) {
        _d.endTutorial(false, { skipSpawn: true });
      }
      // Clear any previous indoor/phone targets so they cannot be caught before GPS locks
      _d.clearTargets();
      _d.releasePortalQueue(false);
      _d.closeStartPrompt(false);
      _d.cancelIndoorRoomMapping(false, false);
      _d.cancelStrideCalibration(false);
      _d.resetCustomZoneDraft();
      _d.resetLinearRouteDraft();
      _d.state.sessionConfigured = false;
      if (!_d.state.running) _d.state.hasStartedOnce = false;
      if (_d.state.mode === 'indoor' && _d.get_indoorTracker()) {
        _d.get_indoorTracker().onModeDeactivated(_d.nowPerf(), _d.captureCurrentIndoorReference());
      }
      _d.state.mode = 'gps';
      _d.syncPositionRecoveryUI();
      if (_d.indoorBoundaryBanner) _d.indoorBoundaryBanner.classList.add('hidden');
      _d.state.gpsOrigin = null;
      _d.state.gpsLatestLatLon = null;
      _d.state.gpsOriginAccuracy = Infinity;
      _d.state.gpsAccuracy = null;
      _d.state.lastGpsMoveAt = 0;
      _d.state.lastGpsTrustedObsAt = 0;
      _d.state.lastGpsAnyObsAt = 0;
      _d.state.lastGpsObsEpochMs = 0;
      _d.state.gpsReceiptLagMs = 0;
      _d.clearOsmMapData({ statusKey: 'osmStatusIdle' });
      _d.state.osm.origin = null;
      _d.state.osm.fetchedCenter = null;
      _d.state.lastDisplayedReady = null;
      _d.state.lastOutdoorStepAt = 0;
      _d.state.outdoorMotionSeenAt = 0;
      _d.resetIndoorSensorWatchdog(_d.nowPerf());
      if (typeof _d.get_outdoorPdr() !== 'undefined' && _d.get_outdoorPdr()) _d.get_outdoorPdr().reset({ preserveGyroBias: false });
      _d.state.player.x = 0;
      _d.state.player.y = 0;
      _d.state.parkCenter = { x: 0, y: 0 };
      _d.simControls.classList.add('hidden');
      if (_d.state.running) _d.startTickLoop();
      else _d.stopTickLoop();
      if (_d.state.running || _d.isOutdoorRecordingActive()) _d.startMediaAnchor();
      _d.applyLanguage();
      if (!(opts && opts.keepTab)) _d.closeSettings();
      if (gpsMotionDenied && _d.t().msgMotionDeniedOutdoor) {
        _d.speakSystem(`${_d.t().msgMotionDeniedOutdoor} ${_d.t().msgGpsWait}`, true, null);
      } else {
        _d.speakSystem(_d.t().msgGpsWait, true, ['gps_wait']);
      }

      const myGpsSession = _d.set_gpsSessionSeq(_d.get_gpsSessionSeq() + 1);
      let autoFetchedOsmForOrigin = false;
      const onGpsPos = (pos) => {
        if (myGpsSession !== _d.get_gpsSessionSeq() || _d.state.mode !== 'gps') return;
        if (!pos || !pos.coords) return;
        const { latitude, longitude, accuracy } = pos.coords;
        if (typeof latitude !== 'number' || !Number.isFinite(latitude) || typeof longitude !== 'number' || !Number.isFinite(longitude)) return;
        _d.state.permissions.geolocation = 'granted';
        const nowGps = _d.nowPerf();
        const rawObsTs = (typeof pos.timestamp === 'number' && Number.isFinite(pos.timestamp) && pos.timestamp > 1e12)
          ? pos.timestamp
          : null;
        const fixAge = rawObsTs !== null ? Math.max(0, _d.nowEpoch() - rawObsTs) : 0;
        // Reject stale OS-cached fixes (e.g. >18s old on foreground resume) without refreshing trusted timestamp.
        if (fixAge > _d.GPS_THRESHOLDS.gameplayMaxAgeMs) {
          _d.recordDiag('gps', `stale_os_ts age=${Math.round(fixAge / 1000)}s`);
          return;
        }
        // Reject duplicate or out-of-order observations compared to last accepted trusted observation (OUT-001C).
        if (rawObsTs !== null && _d.state.lastGpsObsEpochMs > 0 && rawObsTs <= _d.state.lastGpsObsEpochMs) {
          _d.recordDiag('gps', 'stale_or_ooo_os_ts');
          return;
        }
        const MIN_CONFIRM_SEP_MS = 750;
        const anyProgress = _d.state.catchesTotal > 0 || _d.state.targets.some((tg) => tg.found);
        let confirmedAfterGap = false;
        if (_d.state.gpsPendingConfirm) {
          const pendAge = nowGps - _d.state.gpsPendingConfirm.ts;
          const canCorroborateAcc = Number.isFinite(accuracy) && accuracy <= 25;
          if (!canCorroborateAcc) {
            if (pendAge > 12000) _d.state.gpsPendingConfirm = null;
          } else {
            const pendDelta = _d.Geo.gpsToMeters(latitude, longitude, _d.state.gpsPendingConfirm);
            const pendAcc = Number.isFinite(_d.state.gpsPendingConfirm.acc) ? _d.state.gpsPendingConfirm.acc : 10;
            const curAcc = accuracy;
            const maxAgreeM = Math.min(20, Math.max(8, (pendAcc + curAcc) * 0.5 + (Math.max(0, pendAge) / 1000) * 2.2));
            const agreesWithPending = Math.hypot(pendDelta.x, pendDelta.y) <= maxAgreeM;
            const obsDelta = (rawObsTs !== null && _d.state.gpsPendingConfirm.obsTs !== null)
              ? (rawObsTs - _d.state.gpsPendingConfirm.obsTs)
              : null;
            // Require genuinely newer observation timestamp when valid timestamps are available (OUT-001C).
            if (obsDelta !== null && obsDelta <= 0) {
              _d.recordDiag('gps', 'duplicate_or_ooo_confirm_ts');
              return;
            }
            // Require minimum temporal separation (>= 750ms) to prevent rapid correlated bursts from confirming (OUT-001D / ALPHA-02).
            if (agreesWithPending && (pendAge < MIN_CONFIRM_SEP_MS || (obsDelta !== null && obsDelta < MIN_CONFIRM_SEP_MS))) {
              _d.recordDiag('gps', 'rapid_correlated_confirm_blocked');
              return;
            }
            if (pendAge >= MIN_CONFIRM_SEP_MS && pendAge <= 12000 && agreesWithPending) {
              confirmedAfterGap = true;
            }
            _d.state.gpsPendingConfirm = null;
          }
        }
        const filterOpts = {
          lat: latitude,
          lon: longitude,
          acc: accuracy,
          origin: _d.state.gpsOrigin,
          originAccuracy: _d.state.gpsOriginAccuracy,
          playerX: _d.state.player.x,
          playerY: _d.state.player.y,
          playerHeading: _d.state.player.heading,
          lastMoveAtMs: _d.state.lastGpsMoveAt,
          lastTrustedObsAtMs: _d.state.lastGpsTrustedObsAt,
          lastAnyObsAtMs: _d.state.lastGpsAnyObsAt,
          nowMs: nowGps,
          confirmedAfterGap,
          canRefineOrigin: !anyProgress && _d.state.tutorialStep === 0 && !_d.isOutdoorRecordingActive(),
          gateBySpeed: _d.state.running && !_d.isOutdoorRecordingActive(),
          motionActive: Boolean(_d.state.running && !_d.isOutdoorRecordingActive() && _d.state.outdoorMotionSeenAt > 0 && (nowGps - _d.state.outdoorMotionSeenAt) <= 4000),
          recentStep: Boolean(_d.state.lastOutdoorStepAt > 0 && (nowGps - _d.state.lastOutdoorStepAt) <= 3200),
          headingMode: _d.state.headingMode,
          hasAbsoluteCompass: _d.state.hasAbsoluteCompass,
          filterState: _d.state.gpsFilterState || (_d.state.gpsFilterState = _d.GpsNav.createGpsFilterState())
        };
        // Expire bounded post-gap contradiction recovery eligibility after 20s or 3 trusted follow-up fixes (OUT-001E).
        if (_d.state.gpsRecoveryEligibility && (nowGps > _d.state.gpsRecoveryEligibility.expiresAtMs || _d.state.gpsRecoveryEligibility.trustedFollowups >= 3)) {
          _d.state.gpsRecoveryEligibility = null;
          _d.state.gpsContradiction = null;
        }
        let filt = _d.GpsNav.filterGpsPosition(filterOpts);
        if (filt.action === 'ignore') return;
        const acc = filt.acc;
        let didContradictionRollback = false;
        // Bounded contradiction-cluster recovery is ONLY eligible following a recently accepted post-gap relocation (OUT-001D / OUT-001E).
        const isContradictionEligible = Boolean(
          _d.state.gpsRecoveryEligibility &&
          nowGps <= _d.state.gpsRecoveryEligibility.expiresAtMs &&
          _d.state.gpsRecoveryEligibility.trustedFollowups < 3
        );
        if (isContradictionEligible && filt.action === 'rejected_spike' && !filt.needsConfirm && !filt.duringRefine && Number.isFinite(acc) && acc <= 25) {
          const prevC = _d.state.gpsContradiction;
          if (prevC && (nowGps - prevC.lastTs) <= 12000) {
            const cAge = nowGps - prevC.lastTs;
            const cDelta = _d.Geo.gpsToMeters(latitude, longitude, prevC);
            const cMaxAgree = Math.min(20, Math.max(8, (prevC.acc + acc) * 0.5 + (Math.max(0, cAge) / 1000) * 2.2));
            const cObsDelta = (rawObsTs !== null && prevC.lastObsTs !== null) ? (rawObsTs - prevC.lastObsTs) : null;
            if (Math.hypot(cDelta.x, cDelta.y) <= cMaxAgree) {
              if (cAge >= MIN_CONFIRM_SEP_MS && (cObsDelta === null || cObsDelta >= MIN_CONFIRM_SEP_MS)) {
                prevC.count += 1;
                prevC.lat = latitude;
                prevC.lon = longitude;
                prevC.acc = acc;
                prevC.lastTs = nowGps;
                prevC.lastObsTs = rawObsTs;
              }
            } else {
              _d.state.gpsContradiction = { lat: latitude, lon: longitude, acc, count: 1, firstTs: nowGps, lastTs: nowGps, firstObsTs: rawObsTs, lastObsTs: rawObsTs };
            }
          } else {
            _d.state.gpsContradiction = { lat: latitude, lon: longitude, acc, count: 1, firstTs: nowGps, lastTs: nowGps, firstObsTs: rawObsTs, lastObsTs: rawObsTs };
          }
          const curC = _d.state.gpsContradiction;
          const inCooldown = _d.state.gpsLastContradictionRecoveryAt > 0 && (nowGps - _d.state.gpsLastContradictionRecoveryAt) < 10000;
          const reqCount = inCooldown ? 5 : 3;
          const reqSpanMs = inCooldown ? 3500 : 1500;
          const spanMs = nowGps - curC.firstTs;
          const obsSpanMs = (rawObsTs !== null && curC.firstObsTs !== null) ? (rawObsTs - curC.firstObsTs) : spanMs;
          if (curC.count >= reqCount && spanMs >= reqSpanMs && obsSpanMs >= reqSpanMs) {
            _d.state.gpsContradiction = null;
            _d.state.gpsRecoveryEligibility = null; // Consume eligibility on rollback to prevent oscillation
            _d.state.gpsLastContradictionRecoveryAt = nowGps;
            didContradictionRollback = true;
            filt = _d.GpsNav.filterGpsPosition(Object.assign({}, filterOpts, { confirmedAfterGap: true }));
            _d.recordDiag('gps', `contradiction_recovery count=${curC.count} span=${Math.round(spanMs)}ms`);
          } else if (curC.count >= 2 && _d.state.running && _d.state.gpsOrigin) {
            _d.silenceDirectionalAudioForGpsLoss();
          }
        }
        // Distinguish time since trusted movement, actual observation silence, and rejected clusters (VERIFIER-7C3D-01):
        // A cluster born physically implausible must never gain trust just by persisting, while a new returning coherent
        // cluster at a plausible pedestrian displacement over dtTrusted can recover cleanly after 3 corroborated fixes.
        // Poor-accuracy spikes (acc > 25m) are ignored here so reacquisition noise never poisons gpsRejectedClusters.
        if (!isContradictionEligible && filt.action === 'rejected_spike' && !filt.needsConfirm && !filt.duringRefine && filt.reason !== 'post_gap_low_trust' && Number.isFinite(acc) && acc <= 25) {
          if (!Array.isArray(_d.state.gpsRejectedClusters)) _d.state.gpsRejectedClusters = [];
          _d.state.gpsRejectedClusters = _d.state.gpsRejectedClusters.filter((c) => (nowGps - c.lastTs) <= 15000);
          const dtTrustedSec = _d.state.lastGpsTrustedObsAt > 0
            ? Math.max(0, (nowGps - _d.state.lastGpsTrustedObsAt) / 1000)
            : 0;
          const maxPlausibleM = dtTrustedSec * 2.8 + Math.min(5, acc * 0.35);
          const isPlausibleForTrustedDt = Boolean(
            dtTrustedSec >= 5 &&
            Number.isFinite(filt.jump) && filt.jump <= maxPlausibleM
          );
          let matchedImplausible = null;
          for (let i = 0; i < _d.state.gpsRejectedClusters.length; i++) {
            const c = _d.state.gpsRejectedClusters[i];
            const cAgeMs = Math.max(0, nowGps - c.lastTs);
            const dFirst = _d.Geo.gpsToMeters(latitude, longitude, { lat: c.firstLat, lon: c.firstLon });
            const agreeFirst = Math.min(22, Math.max(15, (c.acc + acc) * 0.5 + 10));
            let matched = Math.hypot(dFirst.x, dFirst.y) <= agreeFirst;
            if (!matched && c.implausibleCount >= 3 && cAgeMs <= 4000) {
              const dLast = _d.Geo.gpsToMeters(latitude, longitude, { lat: c.lat, lon: c.lon });
              const agreeLast = Math.min(18, Math.max(10, (c.acc + acc) * 0.5 + Math.min(8, (cAgeMs / 1000) * 2.2)));
              matched = Math.hypot(dLast.x, dLast.y) <= agreeLast;
            }
            if (matched) {
              matchedImplausible = c;
              break;
            }
          }
          if (matchedImplausible) {
            const prevAgeMs = Math.max(0, nowGps - matchedImplausible.lastTs);
            if (!isPlausibleForTrustedDt) matchedImplausible.implausibleCount += 1;
            if (matchedImplausible.implausibleCount >= 3 && prevAgeMs <= 4000) {
              matchedImplausible.lat = latitude;
              matchedImplausible.lon = longitude;
              matchedImplausible.acc = acc;
            }
            matchedImplausible.lastTs = nowGps;
            matchedImplausible.lastObsTs = rawObsTs;
            matchedImplausible.count += 1;
            if (_d.state.gpsInterferenceRecovery && (nowGps - _d.state.gpsInterferenceRecovery.lastTs) > 12000) {
              _d.state.gpsInterferenceRecovery = null;
            }
          } else {
            if (!isPlausibleForTrustedDt) {
              _d.state.gpsRejectedClusters.push({
                firstLat: latitude,
                firstLon: longitude,
                lat: latitude,
                lon: longitude,
                acc,
                firstTs: nowGps,
                lastTs: nowGps,
                firstObsTs: rawObsTs,
                lastObsTs: rawObsTs,
                count: 1,
                implausibleCount: 1
              });
              if (_d.state.gpsRejectedClusters.length > 16) {
                let evictIdx = 0;
                for (let i = 1; i < _d.state.gpsRejectedClusters.length; i++) {
                  const a = _d.state.gpsRejectedClusters[i];
                  const b = _d.state.gpsRejectedClusters[evictIdx];
                  if (a.count < b.count || (a.count === b.count && a.lastTs < b.lastTs)) {
                    evictIdx = i;
                  }
                }
                _d.state.gpsRejectedClusters.splice(evictIdx, 1);
              }
            } else {
              const prevR = _d.state.gpsInterferenceRecovery;
              if (prevR && (nowGps - prevR.lastTs) <= 12000) {
                const rAge = nowGps - prevR.lastTs;
                const rObsDelta = (rawObsTs !== null && prevR.lastObsTs !== null) ? (rawObsTs - prevR.lastObsTs) : null;
                if (rObsDelta !== null && rObsDelta <= 0) {
                  _d.recordDiag('gps', 'duplicate_or_ooo_interference_ts');
                  return;
                }
                const rDelta = _d.Geo.gpsToMeters(latitude, longitude, prevR);
                const rMaxAgree = Math.min(20, Math.max(8, (prevR.acc + acc) * 0.5 + (Math.max(0, rAge) / 1000) * 2.2));
                if (Math.hypot(rDelta.x, rDelta.y) <= rMaxAgree) {
                  if (rAge >= MIN_CONFIRM_SEP_MS && (rObsDelta === null || rObsDelta >= MIN_CONFIRM_SEP_MS)) {
                    prevR.count += 1;
                    prevR.lat = latitude;
                    prevR.lon = longitude;
                    prevR.acc = acc;
                    prevR.lastTs = nowGps;
                    prevR.lastObsTs = rawObsTs;
                  }
                } else {
                  _d.state.gpsInterferenceRecovery = { lat: latitude, lon: longitude, acc, count: 1, firstTs: nowGps, lastTs: nowGps, firstObsTs: rawObsTs, lastObsTs: rawObsTs };
                }
              } else {
                _d.state.gpsInterferenceRecovery = { lat: latitude, lon: longitude, acc, count: 1, firstTs: nowGps, lastTs: nowGps, firstObsTs: rawObsTs, lastObsTs: rawObsTs };
              }
              const curR = _d.state.gpsInterferenceRecovery;
              const rSpanMs = nowGps - curR.firstTs;
              const rObsSpanMs = (rawObsTs !== null && curR.firstObsTs !== null) ? (rawObsTs - curR.firstObsTs) : rSpanMs;
              if (curR.count >= 3 && rSpanMs >= 1500 && rObsSpanMs >= 1500) {
                _d.state.gpsInterferenceRecovery = null;
                _d.state.gpsRejectedClusters = [];
                filt = _d.GpsNav.filterGpsPosition(Object.assign({}, filterOpts, { confirmedAfterGap: true }));
                _d.recordDiag('gps', `interference_cluster_recovery count=${curR.count} span=${Math.round(rSpanMs)}ms dtTrusted=${Math.round(dtTrustedSec)}s`);
              } else if (_d.state.running && _d.state.gpsOrigin) {
                _d.silenceDirectionalAudioForGpsLoss();
              }
            }
          }
        }
        const isAcceptedFix = filt.action === 'lock' || filt.action === 'refine' || filt.action === 'move' || filt.action === 'jitter';
        if (isAcceptedFix) {
          _d.state.gpsPendingConfirm = null;
          _d.state.gpsContradiction = null;
          _d.state.gpsInterferenceRecovery = null;
          _d.state.gpsRejectedClusters = [];
          if (filt.action === 'move' && filt.isRecovery) {
            _d.state.gpsRecoveryAwaitingFollowup = true;
          } else {
            _d.state.gpsRecoveryAwaitingFollowup = false;
          }
          if (filt.action === 'move' && filt.isRecovery && !didContradictionRollback) {
            // Open bounded recovery eligibility window (20s or 3 trusted follow-up fixes) after a post-gap relocation.
            _d.state.gpsRecoveryEligibility = {
              acceptedAtMs: nowGps,
              expiresAtMs: nowGps + 20000,
              trustedFollowups: 0,
              prevX: filt.prevX,
              prevY: filt.prevY
            };
          } else if (filt.action === 'lock' || filt.action === 'refine') {
            _d.state.gpsRecoveryEligibility = null;
          } else if (_d.state.gpsRecoveryEligibility && (filt.action === 'move' || filt.action === 'jitter')) {
            _d.state.gpsRecoveryEligibility.trustedFollowups += 1;
            if (_d.state.gpsRecoveryEligibility.trustedFollowups >= 3) {
              _d.state.gpsRecoveryEligibility = null;
            }
          }
        }
        if (isAcceptedFix || filt.action === 'low_accuracy') {
          _d.state.gpsAccuracy = Number.isFinite(acc) ? acc : null;
        }
        if (filt.action === 'low_accuracy') {
          if (_d.state.running && _d.state.gpsOrigin) _d.silenceDirectionalAudioForGpsLoss();
          if (_d.state.running && _d.state.gpsOrigin && !_d.state.gpsUnreliableAnnounced && !_d.isBrowsingMenus()) {
            _d.state.gpsUnreliableAnnounced = true;
            _d.speakSystem(_d.t().msgGpsUnreliableStop, true);
          }
          if (!_d.isBrowsingMenus()) {
            _d.updateGpsStatusUI();
            _d.renderUI(undefined, true);
          }
          return;
        }
        if (filt.action === 'rejected_spike' && filt.needsConfirm) {
          _d.state.gpsPendingConfirm = { lat: latitude, lon: longitude, acc, ts: nowGps, obsTs: rawObsTs };
          if (_d.state.running && _d.state.gpsOrigin) _d.silenceDirectionalAudioForGpsLoss();
          _d.recordDiag('gps', `gap_confirm_pending jump=${Math.round(filt.jump || 0)}m acc=${Math.round(acc)}m`);
          if (!_d.isBrowsingMenus()) {
            _d.updateGpsStatusUI();
            _d.renderUI(undefined, true);
          }
          return;
        }
        if (isAcceptedFix) {
          const wasInterrupted = Boolean(_d.state.gpsSignalLost || _d.state.gpsUnreliableAnnounced);
          _d.state.lastGpsTrustedObsAt = nowGps;
          _d.state.lastGpsAnyObsAt = nowGps;
          if (rawObsTs !== null) _d.state.lastGpsObsEpochMs = rawObsTs;
          _d.state.gpsReceiptLagMs = fixAge;
          _d.state.gpsLatestLatLon = { lat: latitude, lon: longitude, acc, ts: nowGps - fixAge, lagMs: fixAge };
          if (wasInterrupted && acc <= _d.GPS_THRESHOLDS.gameplayMaxAccM) {
            _d.state.gpsSignalLost = false;
            _d.state.gpsUnreliableAnnounced = false;
            _d.updateContinuousSpeechDucking();
            if (!_d.isBrowsingMenus()) {
              const myRecSeq = _d.set_gpsRecoveryAnnounceSeq(_d.get_gpsRecoveryAnnounceSeq() + 1);
              const rem = _d.getCurrentAdventureObjectiveReminder();
              const recMsg = typeof _d.t().msgGpsRecoveredObjective === 'function' ? _d.t().msgGpsRecoveredObjective(rem) : _d.t().msgGpsRecovered;
              _d.state.boundaryPriorityUntil = Math.max(_d.state.boundaryPriorityUntil || 0, nowGps + 2500);
              const hasRecordedRecoveryClip = Boolean(!_d.chkSrMode.checked && _d.chkSpeech.checked && _d.get_audioCtx() && _d.get_voiceBus() && _d.EMBEDDED_AUDIO.tts && _d.EMBEDDED_AUDIO.tts[`${_d.state.lang}|sys|gps_recovered`]);
              const onRecoveredClipEnd = (hasRecordedRecoveryClip && rem) ? () => {
                if (myRecSeq !== _d.get_gpsRecoveryAnnounceSeq() || !_d.state.running || _d.state.mode !== 'gps' || !_d.isGpsReady() || _d.isBrowsingMenus() || _d.state.activeRiddle || _d.state.activeMovement || _d.chkSrMode.checked) return;
                const liveRem = _d.getCurrentAdventureObjectiveReminder();
                if (liveRem) _d.speakSystem(liveRem, false, null, true);
              } : null;
              _d.speakSystem(recMsg, true, ['gps_recovered'], false, onRecoveredClipEnd);
            }
          }
        }

        const syncGpsPresetForOrigin = (origin) => {
          if (!_d.state.osm.preset) return false;
          const offMap = _d.getOfflinePresetMap(_d.state.osm.preset);
          const presetOrigin = (offMap && offMap.origin) || _d.OSM_PRESETS[_d.state.osm.preset];
          if (!presetOrigin) return false;
          const d = _d.Geo.gpsToMeters(origin.lat, origin.lon, presetOrigin);
          const distM = Math.hypot(d.x, d.y);
          const maxDist = offMap ? ((offMap.radiusM || 3000) + 300) : 2500;
          if (distM > maxDist) {
            const prevPreset = _d.state.osm.preset;
            const L = _d.t();
            const presetLabelMap = {
              klambratun: L.presetKlambratun,
              laugardalur: L.presetLaugardalur,
              tjornin: L.presetTjornin,
              vedurstofuhaed: L.presetVedurstofuhaed,
              raudavatn: L.presetRaudavatn,
              oskjuhlid: L.presetOskjuhlid
            };
            const presetName = (offMap && offMap.name) || presetLabelMap[prevPreset] || prevPreset;
            _d.state.osm.preset = '';
            _d.clearOsmMapData({ statusKey: 'osmStatusIdle' });
            if (_d.osmPresetSelect) _d.setValIfChanged(_d.osmPresetSelect, '');
            if (_d.state.osm.autoFlippedPathsOnly) {
              _d.state.osm.mode = 'parks_paths';
              _d.state.osm.autoFlippedPathsOnly = false;
              if (_d.osmModeSelect) _d.setValIfChanged(_d.osmModeSelect, 'parks_paths');
            }
            _d.savePrefs();
            if (!_d.isBrowsingMenus()) _d.updateOsmStatusUI();
            if (typeof L.msgOsmOutOfArea === 'function') {
              const outMsg = L.msgOsmOutOfArea(presetName);
              _d.addLog(outMsg);
              if (!_d.isBrowsingMenus()) _d.speakSystem(outMsg, false);
            }
            return false;
          }
          if (offMap && _d.state.osm.mode !== 'off') {
            _d.applyOfflinePresetPaths(_d.state.osm.preset, origin, { quiet: true, fallbackToPresetOrigin: false });
            return true;
          }
          return false;
        };

        if (filt.action === 'lock') {
          _d.invalidatePendingOsmFetches();
          _d.recordDiag('gps', `lock acc=${Math.round(acc)}m`);
          _d.state.gpsOrigin = filt.origin;
          _d.state.gpsOriginAccuracy = filt.originAccuracy;
          _d.state.player.x = 0;
          _d.state.player.y = 0;
          _d.state.lastGpsMoveAt = nowGps;
          _d.reprojectActiveCustomZone();
          _d.reprojectActiveLinearRoute({ anchorHome: true });
          if (_d.state.linearRoute && _d.state.linearRoute.recording && (_d.state.linearRoute.draftPoints.length === 0 || (_d.state.linearRoute.draftPoints.length === 1 && !_d.state.linearRoute.draftPoints[0].hasRealGps))) {
            _d.state.linearRoute.draftPoints = [{ lat: latitude, lon: longitude, acc, auto: false, hasRealGps: true }];
            _d.state.linearRoute.prevLegPt = { lat: latitude, lon: longitude };
            _d.renderLinearRouteUI();
          }
          const appliedOfflinePreset = syncGpsPresetForOrigin(_d.state.gpsOrigin);
          if (_d.state.tutorialStep === 0) _d.spawnParkTargets(true);
          _d.addLog(`GPS lock (±${Math.round(acc)}m)`);
          if (_d.state.osm.mode !== 'off' && !appliedOfflinePreset && !autoFetchedOsmForOrigin) {
            autoFetchedOsmForOrigin = true;
            _d.fetchOsmMapForOrigin(_d.state.gpsOrigin);
          }
        } else if (filt.action === 'refine') {
          _d.invalidatePendingOsmFetches();
          _d.state.gpsOrigin = filt.origin;
          _d.state.gpsOriginAccuracy = filt.originAccuracy;
          _d.state.player.x = 0;
          _d.state.player.y = 0;
          _d.state.lastGpsMoveAt = nowGps;
          _d.reprojectActiveCustomZone();
          _d.reprojectActiveLinearRoute({ anchorHome: true });
          const appliedOfflinePreset = syncGpsPresetForOrigin(_d.state.gpsOrigin);
          if (!appliedOfflinePreset) {
            if (_d.state.osm.mode !== 'off' && _d.state.osm.autoOfflinePack && _d.getOfflinePresetMap(_d.state.osm.autoOfflinePack)) {
              _d.applyOfflinePresetPaths(_d.state.osm.autoOfflinePack, _d.state.gpsOrigin, { quiet: true, fallbackToPresetOrigin: false });
            } else if (_d.state.osm.active && _d.state.osm.origin && Number.isFinite(_d.state.osm.origin.lat) && Number.isFinite(_d.state.osm.origin.lon)) {
              const shift = _d.Geo.gpsToMeters(_d.state.osm.origin.lat, _d.state.osm.origin.lon, _d.state.gpsOrigin);
              if (Math.hypot(shift.x, shift.y) > 0.01) {
                const shifted = _d.translateOsmLocalData(_d.state.osm, shift.x, shift.y);
                _d.applyOsmDataToState(shifted, _d.state.gpsOrigin);
                _d.state.osm.fetchedCenter = { x: 0, y: 0 };
              }
            }
          }
          _d.spawnParkTargets(false);
          _d.addLog(`GPS refined (±${Math.round(acc)}m)`);
          if (_d.state.osm.mode !== 'off' && !appliedOfflinePreset) {
            const keepExisting = Boolean(_d.state.osm.active);
            _d.fetchOsmMapForOrigin(_d.state.gpsOrigin, { quiet: keepExisting, preserveExistingOnError: keepExisting });
          }
        } else if (filt.action === 'rejected_spike') {
          if (!filt.needsConfirm && filt.reason !== 'post_gap_low_trust') {
            _d.state.lastGpsAnyObsAt = nowGps;
          }
          _d.recordDiag('gps', `spike jump=${Math.round(filt.jump || 0)}m acc=${Math.round(acc)}m`);
          if (!_d.isBrowsingMenus()) {
            _d.updateGpsStatusUI();
            _d.renderUI(undefined, true);
          }
          return;
        } else if (filt.action === 'move') {
          if (filt.jump >= 2.0) _d.dismissLevelBanner();
          _d.state.lastGpsMoveAt = nowGps;
          if (!filt.isRecovery) {
            _d.recordPlayerMovement(filt.prevX, filt.prevY, filt.x, filt.y, filt.walkCredit);
          }
          _d.state.player.x = filt.x;
          _d.state.player.y = filt.y;
          if (!filt.isRecovery && _d.state.linearRoute && _d.state.linearRoute.recording) {
            _d.feedLinearRouteGpsPoint(latitude, longitude, acc);
          }
          if (!filt.isRecovery && _d.state.customZone && _d.state.customZone.phase === 'recording' && _d.GpsNav.checkLoopCloseAlert(_d.state.customZone.draftCorners, latitude, longitude, _d.state.customZone.announcedLoopClose, 5.5)) {
            _d.state.customZone.announcedLoopClose = true;
            _d.playZoneLoopClosePing();
            _d.haptic([25, 35, 25]);
            _d.speakSystem(_d.t().msgZoneNearStart, false, ['zone_near_start']);
          }
          if (filt.headingUpdated) {
            _d.state.player.heading = filt.heading;
          }
          // Slide offline recorded preset path window along with the walker across the 3 km area (zero network)
          const activeOfflineKey = _d.getOfflinePresetMap(_d.state.osm.preset)
            ? _d.state.osm.preset
            : (_d.getOfflinePresetMap(_d.state.osm.autoOfflinePack) ? _d.state.osm.autoOfflinePack : '');
          if (_d.state.osm.mode !== 'off' && activeOfflineKey && _d.state.tutorialStep === 0) {
            const fc = _d.state.osm.fetchedCenter || { x: 0, y: 0 };
            if (Math.hypot(filt.x - fc.x, filt.y - fc.y) >= 65) {
              _d.applyOfflinePresetPaths(activeOfflineKey, _d.state.gpsOrigin, { quiet: true, fallbackToPresetOrigin: false });
            }
          }
          if (_d.state.running && !filt.isRecovery) _d.tick();
        }
        if (!_d.isBrowsingMenus()) {
          _d.updateGpsStatusUI();
          _d.renderUI(undefined, true);
        }
      };

      const onGpsErr = (err) => {
        if (myGpsSession !== _d.get_gpsSessionSeq() || _d.state.mode !== 'gps') return;
        const code = err && typeof err.code === 'number' ? err.code : 2;
        const detail = err && err.message ? err.message : 'unavailable';
        _d.addLog(`GPS (${code}): ${detail}`);
        if (code === 1) {
          _d.state.permissions.geolocation = 'denied';
          _d.clearActiveGpsWatch();
          _d.invalidatePendingOsmFetches();
          _enableSimMode(_d, { silent: true });
          _d.updateGpsStatusUI();
          _d.speakSystem(_d.t().msgGpsDenied, true);
          return;
        }
        if (!_d.state.gpsSignalLost) {
          _d.state.gpsSignalLost = true;
          if (_d.state.gpsFilterState) _d.GpsNav.resetGpsFilterState(_d.state.gpsFilterState);
          _d.silenceDirectionalAudioForGpsLoss();
          if (!_d.isBrowsingMenus()) {
            _d.state.lastDisplayedReady = false;
            _d.updateGpsStatusUI();
            _d.state.gpsUnreliableAnnounced = Boolean(_d.state.running && _d.state.gpsOrigin);
            _d.speakSystem(_d.state.gpsUnreliableAnnounced ? _d.t().msgGpsUnreliableStop : _d.t().msgGpsError, true);
          }
        }
      };

      if (_d.DEV_SIM_ENABLED && (simGeoPerm !== null || !hasNativeGeo)) {
        _d.state.gpsWatchId = _d.get_devSim().geoWatchNextId++;
        _d.state.gpsWatchIsSim = true;
        _d.get_devSim().geoWatchSuccess = onGpsPos;
        _d.get_devSim().geoWatchError = onGpsErr;
        if (simGeoPerm === 'denied') {
          onGpsErr({ code: 1, message: 'User denied Geolocation' });
        }
      } else {
        _d.get_devSim().geoWatchSuccess = _d.DEV_SIM_ENABLED ? onGpsPos : null;
        _d.get_devSim().geoWatchError = _d.DEV_SIM_ENABLED ? onGpsErr : null;
        _d.state.gpsWatchIsSim = false;
        _d.state.gpsWatchId = navigator.geolocation.watchPosition(
          onGpsPos,
          onGpsErr,
          { enableHighAccuracy: true, maximumAge: 1000, timeout: 12000 }
        );
      }
    } finally {
      _d.state.gpsStarting = false;
    }
  }

function _enableSimMode(_d, opts = {}) {
    const wasNonSim = _d.state.mode !== 'sim';
    if (wasNonSim) {
      if (_d.state.tutorialStep > 0) {
        _d.endTutorial(false, { skipSpawn: true });
        _d.clearTargets();
      }
      _d.releasePortalQueue(false);
      _d.state.walkGoalProgress = 0;
    }
    _d.resetCustomZoneDraft();
    _d.resetLinearRouteDraft();
    _d.clearActiveGpsWatch();
    _d.invalidatePendingOsmFetches();
    window.removeEventListener('deviceorientationabsolute', _d.handleOrientation, true);
    window.removeEventListener('deviceorientation', _d.handleOrientation, true);
    window.removeEventListener('devicemotion', _d.handleDeviceMotionEvent);
    if (_d.state.mode === 'indoor' && _d.get_indoorTracker()) {
      _d.get_indoorTracker().onModeDeactivated(_d.nowPerf(), _d.captureCurrentIndoorReference());
    }
    _d.state.mode = 'sim';
    _d.syncPositionRecoveryUI();
    if (_d.indoorBoundaryBanner) _d.indoorBoundaryBanner.classList.add('hidden');
    _d.state.indoorFallbackControls = false;
    _d.state.indoorOriginDeg = null;
    _d.state.gpsAccuracy = null;
    _d.state.gpsSignalLost = false;
    if (wasNonSim && _d.state.tutorialStep === 0) {
      _d.state.player.x = 0;
      _d.state.player.y = 0;
      _d.state.player.heading = 0;
      _d.spawnParkTargets(false);
    }
    _d.applyDisplayVisibility();
    _d.applyLanguage();
    if (!opts || !opts.silent) {
      _d.addLog(_d.t().msgSimBack);
    }
  }

  class PlayModesController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createPlayModesController: deps object is required');
      }
      this.deps = deps;
    }

    async enableIndoorMode(autoStart = false, opts = {}) { return _enableIndoorMode(this.deps, autoStart, opts); }
    async startIndoorFromCenter(opts = {}) { return _startIndoorFromCenter(this.deps, opts); }
    async enableGpsMode(opts = {}) { return _enableGpsMode(this.deps, opts); }
    enableSimMode(opts = {}) { return _enableSimMode(this.deps, opts); }

    reset() {}
    dispose() { this.reset(); }
  }

  function createPlayModesController(deps) {
    return new PlayModesController(deps);
  }

  const api = { createPlayModesController, PlayModesController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.PlayModes = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

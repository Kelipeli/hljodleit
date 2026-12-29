/**
 * @module game/play-tick
 * Main update loop as a zero-allocation frame pipeline (class-free factory,
 * pure eligibility predicates/classifiers, and ordered phase executors), plus
 * indoor/outdoor boundary evaluation and sensor status line formatting.
 *
 * Phase 2 Challenger D wildcard architecture (ADR-001 flat two-tier UMD layout).
 */
(function (root) {
  'use strict';

  function createTickFrame() {
    return resetTickFrame({ pose: { dx: 0, dy: 0, dist: 0, relDeg: 0 }, activeTargets: [], others: [] });
  }

  function resetTickFrame(f) {
    f.now = 0; f.dtSec = 0; f.activeR = 0; f.maxParkR = 0; f.wanderSpeed = 0;
    f.portalEscortFull = false; f.audioReady = false; f.gpsReady = false;
    f.isIndoor = false; f.boundaryOutThisTick = false; f.nearest = null;
    f.capR = 0; f.audioRangeM = 0; f.farThresh = 0; f.closeThresh = 0;
    f.facingNearest = false; f.linearPassDist = 0; f.activeUnfoundCount = 0;
    f.pose.dx = 0; f.pose.dy = 0; f.pose.dist = 0; f.pose.relDeg = 0;
    f.activeTargets.length = 0;
    f.others.length = 0;
    return f;
  }

  // --- Pure predicates & classifiers (zero side effects, zero allocations) ---

  function isPlayActive(s, gpsReady) {
    return Boolean(s.running && gpsReady && !s.activeRiddle && !s.activeMovement);
  }

  function isRoaming(s, gpsReady) {
    return Boolean(isPlayActive(s, gpsReady) && !s.callHomeActive);
  }

  function isOutdoorModePlay(s, gpsReady, areaMode) {
    return Boolean(isRoaming(s, gpsReady) && s.mode === 'gps' && s.outdoorAreaMode === areaMode && s.tutorialStep === 0);
  }

  function areTimersActive(s, f) {
    return Boolean(
      isRoaming(s, f.gpsReady) && f.audioReady && s.tutorialStep === 0 &&
      !s.settingsOpen && !s.collectionOpen && !s.quickDrawerOpen &&
      !s.levelBannerOpen && !f.portalEscortFull
    );
  }

  function areRespawnsActive(s, f) {
    return Boolean(
      isPlayActive(s, f.gpsReady) && f.audioReady && s.tutorialStep === 0 &&
      !s.settingsOpen && !s.collectionOpen && !s.quickDrawerOpen &&
      !s.levelBannerOpen && !f.portalEscortFull
    );
  }

  function isPausedOverlay(d) {
    return Boolean(d.isBrowsingMenus() || d.isAudioRecoveryBlocking() || d.state.introAwaitingChoice);
  }

  function classifyIndoorStallReason(hasMotion, motionAgeMs, orientAgeMs, hasOrientPacket, gyroLive, gapSumMs) {
    if (!hasMotion && motionAgeMs >= 8000) return orientAgeMs >= 8000 ? 'no_first_sensor_sample' : 'motion_sensor_stall';
    if (!hasMotion) return null;
    if (motionAgeMs >= 6000) return orientAgeMs >= 6000 ? 'sensor_stall' : 'motion_sensor_stall';
    if (!gyroLive && hasOrientPacket && orientAgeMs >= 8000) return 'heading_sensor_stall';
    return gapSumMs >= 6000 ? 'sensor_stall' : null;
  }

  function classifyTargetAutoAnnounce(tg, dist, capR, closeThresh, farThresh, sinceMs, isGps) {
    const nearCd = isGps ? 1800 : 1200;
    const midCd = isGps ? 2500 : 1500;
    if (dist <= capR && !tg.announcedNear && (sinceMs >= nearCd || dist <= capR * 0.75)) return 'near';
    if (dist <= closeThresh && dist > capR && !tg.announcedClose && sinceMs >= midCd) return 'close';
    if (dist <= farThresh && dist > closeThresh && !tg.announcedFar && sinceMs >= midCd) return 'far';
    return null;
  }

  function selectHomeBeaconMode(d, s, homeDist, now) {
    if (s.callHomeActive) return 'call_home';
    if (d.isHomePortalActive() && s.carriedCreatures.length > 0 && homeDist > 0.35 && now >= (s.portalBeaconHoldUntil || 0)) return 'portal';
    return (d.chkHomeAnchor.checked && homeDist > 2.5) ? 'anchor' : null;
  }

  function computeTutorialTransition(s, absRel, dist, capR) {
    if (dist <= capR && s.tutorialStep < 4) return 'arrive';
    if (s.tutorialStep === 1 && absRel <= 28) return 'align';
    if (s.tutorialStep === 2 && s.tutorialStartDist > 0 && dist <= s.tutorialStartDist - 0.75) return 'advance';
    return null;
  }

  function fillUnfoundTargets(targets, out, exclude) {
    out.length = 0;
    for (let i = 0; i < targets.length; i++) {
      const tg = targets[i];
      if (tg && !tg.found && tg !== exclude) out.push(tg);
    }
    return out;
  }

  function renderPlayTabIfVisible(d, nearest) {
    if (d.state.activeTab === 'play' && !d.state.quickDrawerOpen) d.renderUI(nearest, false);
  }

  // --- Shared boundary helpers ---

  function getRemainingIndoorClearanceM(d) {
    const s = d.state;
    const dx = Math.abs(s.player.x - s.parkCenter.x);
    const dy = Math.abs(s.player.y - s.parkCenter.y);
    if (d.isIndoorRoomActive()) return Math.max(0, Math.min(s.indoorRoom.halfW - dx, s.indoorRoom.halfL - dy));
    return Math.max(0, d.activePlayRadiusM() - Math.hypot(dx, dy));
  }

  function playBoundaryFeedback(d, hapticPattern) {
    const ctx = d.get_audioCtx();
    if (ctx && ctx.state === 'running') {
      try {
        d.playBoundaryRustle();
      } catch (err) {
        if (typeof d.recordDiag === 'function') {
          d.recordDiag('audio', 'boundary_rustle_failed: ' + (err && err.message ? err.message : String(err)));
        }
      }
    }
    d.haptic(hapticPattern);
  }

  function announceBoundaryCrossing(d, now, homeRel) {
    const s = d.state;
    const isIndoor = s.mode === 'indoor';
    const cooldownMs = isIndoor ? 14000 : 8000;
    if (s.boundaryOutActive && s.lastBoundaryWarnAt && now - s.lastBoundaryWarnAt <= cooldownMs) return;
    s.boundaryOutActive = true;
    s.boundaryNearWarned = true;
    s.boundaryPriorityUntil = now + 6500;
    playBoundaryFeedback(d, [40, 60, 40]);
    if (s.activeMovement) d.closeMovementChallenge();
    const dirPhrase = d.directionPhrase(homeRel);
    const dirKey = d.directionSysKey(homeRel);
    const msg = isIndoor ? d.t().msgBoundaryIndoor(dirPhrase) : d.t().msgBoundary(dirPhrase);
    const sysKeys = isIndoor ? ['boundary_indoor', dirKey] : ['boundary', dirKey];
    if (d.speakSystem(msg, true, sysKeys) !== false) s.lastBoundaryWarnAt = now;
  }

  function evaluateIndoorNearBoundary(d, now, activeR) {
    const s = d.state;
    const roomActive = d.isIndoorRoomActive();
    const baseMarginM = Math.max(0.45, (s.strideM || 0.52) * 1.1);
    const minHalfSpanM = roomActive ? Math.min(s.indoorRoom.halfW || activeR, s.indoorRoom.halfL || activeR) : activeR;
    const leash = d.get_indoorDriftLeash();
    const marginM = leash ? leash.computeAdaptiveNearMarginM(baseMarginM, minHalfSpanM) : baseMarginM;
    const nearEdge = d.AudioWorld.evaluatePlayerNearBoundary({
      mode: s.mode, playerX: s.player.x, playerY: s.player.y,
      homeCenter: s.parkCenter, activeRadiusM: activeR,
      indoorRoom: roomActive ? s.indoorRoom : null, marginM
    });
    if (nearEdge && !s.boundaryNearWarned) {
      s.boundaryNearWarned = true;
      s.boundaryPriorityUntil = now + 3500;
      playBoundaryFeedback(d, [25, 35, 25]);
      d.speakSystem(d.t().msgBoundaryNearIndoor, true);
    } else if (!nearEdge) {
      s.boundaryNearWarned = false;
    }
  }

  function evaluateAndAnnounceBoundary(d, now, activeR) {
    const s = d.state;
    if (s.customZone && s.customZone.phase !== 'idle') return false;
    if (s.callHomeActive && s.mode !== 'indoor') return false;
    const homeRel = d.relativeAngleDeg(s.parkCenter.x - s.player.x, s.parkCenter.y - s.player.y, s.player.heading);
    const outOfBounds = d.AudioWorld.evaluatePlayerBoundary({
      mode: s.mode, outdoorAreaMode: s.outdoorAreaMode,
      playerX: s.player.x, playerY: s.player.y, homeCenter: s.parkCenter, activeRadiusM: activeR,
      indoorRoom: d.isIndoorRoomActive() ? s.indoorRoom : null,
      customPoly: d.hasActiveCustomZone() ? s.customZone.localPoly : null, osm: s.osm
    });
    if (outOfBounds) { announceBoundaryCrossing(d, now, homeRel); return true; }
    s.boundaryOutActive = false;
    if (s.mode === 'indoor' && typeof d.AudioWorld.evaluatePlayerNearBoundary === 'function') {
      evaluateIndoorNearBoundary(d, now, activeR);
    }
    return false;
  }

  // --- Phase 1: Indoor sensor watchdog, movement suspension, drift leash, pause gate ---

  function pruneSensorGapWindow(gapWindow, now) {
    if (!Array.isArray(gapWindow) || gapWindow.length === 0) return 0;
    let sum = 0, writeIdx = 0;
    for (let i = 0; i < gapWindow.length; i++) {
      const g = gapWindow[i];
      if (now - g.at <= 15000) { gapWindow[writeIdx++] = g; sum += g.gapMs; }
    }
    gapWindow.length = writeIdx;
    return sum;
  }

  function checkIndoorSensorWatchdog(d, now) {
    const s = d.state;
    const eligible = (
      s.mode === 'indoor' && s.running && s.tutorialStep === 0 && !s.activeRiddle &&
      !s.indoorFallbackControls && !isPausedOverlay(d) && d.get_indoorTracker() && !d.isPositionConfirmationRequired()
    );
    if (!eligible) return false;
    const anchor = s.indoorSensorWatchdogAnchorAt || 0;
    const hasMotion = s.lastMotionEventAt > anchor;
    const motionAgeMs = now - Math.max(anchor, s.lastMotionEventAt || 0);
    const orientAgeMs = now - Math.max(anchor, s.lastOrientationPacketAt || 0);
    const pdr = d.get_indoorPdr() || null;
    const gyroLive = Boolean(pdr && pdr.hasGyro && !pdr.gyroFrozen && (now - (s.lastGyroValidAt || 0) < 6000));
    const gapSumMs = pruneSensorGapWindow(s.indoorSensorGapWindow, now);
    const ongoingGapMs = (hasMotion && motionAgeMs > 1000) ? motionAgeMs : 0;
    const reason = classifyIndoorStallReason(hasMotion, motionAgeMs, orientAgeMs, s.lastOrientationPacketAt > 0, gyroLive, gapSumMs + ongoingGapMs);
    if (!reason) return false;
    d.get_indoorTracker().onMissingSensorCoverage(now, reason);
    d.syncIndoorTrackerToState();
    d.presentPositionConfirmationUI(reason);
    renderPlayTabIfVisible(d, undefined);
    return true;
  }

  function stepIndoorDriftLeash(d, now, dtSec) {
    const leash = d.get_indoorDriftLeash();
    if (!leash) return;
    const s = d.state;
    const pdr = d.get_indoorPdr();
    const curH = Number.isFinite(s.player.heading) ? s.player.heading : 0;
    const prevH = Number.isFinite(s.lastLeashHeadingDeg) ? s.lastLeashHeadingDeg : curH;
    s.lastLeashHeadingDeg = curH;
    leash.onTime(dtSec, {
      moving: Boolean(now - (s.lastIndoorStepAt || 0) < 2500),
      headingSource: (pdr && pdr.hasGyro) ? 'gyro' : 'compass',
      dTurnRad: (Math.abs(((curH - prevH + 540) % 360) - 180) * Math.PI) / 180
    });
  }

  function runIndoorSafetyGate(d, f) {
    const s = d.state;
    if (checkIndoorSensorWatchdog(d, f.now)) return true;
    if (d.isPositionConfirmationRequired() || (f.isIndoor && s.running && !d.isIndoorMovementAllowed())) {
      renderPlayTabIfVisible(d, undefined);
      return true;
    }
    if (f.isIndoor && s.running) {
      stepIndoorDriftLeash(d, f.now, f.dtSec);
      f.boundaryOutThisTick = evaluateAndAnnounceBoundary(d, f.now, f.activeR);
      if (isPausedOverlay(d)) { renderPlayTabIfVisible(d, undefined); return true; }
      return false;
    }
    return isPausedOverlay(d);
  }

  // --- Phase 2: Empty-hunt auto-spawn ---

  function ensureActiveHuntTargets(d, f) {
    const s = d.state;
    const eligible = (
      s.tutorialStep === 0 && !f.portalEscortFull && !s.activeRiddle && !s.activeMovement &&
      !s.levelBannerOpen && s.pendingRespawns.length === 0 && !s.deferredPortalRespawn
    );
    if (!eligible) { s.emptyHuntElapsedSec = 0; return true; }
    if (s.targets.length > 0 && s.targets.every((tg) => tg.found)) {
      s.emptyHuntElapsedSec = 0;
      return Boolean(d.spawnParkTargets(false, { keepParkCenter: f.isIndoor }));
    }
    if (s.targets.length === 0 && s.running) {
      s.emptyHuntElapsedSec = (s.emptyHuntElapsedSec || 0) + f.dtSec;
      if (s.emptyHuntElapsedSec < 2.0) return true;
      s.emptyHuntElapsedSec = 0;
      return Boolean(d.spawnParkTargets(false, { keepParkCenter: f.isIndoor }));
    }
    s.emptyHuntElapsedSec = 0;
    return true;
  }

  // --- Phase 3: Audio & GPS readiness sync ---

  function announceGpsRecovery(d, now) {
    const s = d.state;
    s.gpsUnreliableAnnounced = false;
    d.updateContinuousSpeechDucking();
    if (d.isBrowsingMenus()) return;
    const prevRecSeq = (typeof d.get_gpsRecoveryAnnounceSeq === 'function' ? d.get_gpsRecoveryAnnounceSeq() : d.gpsRecoveryAnnounceSeq) || 0;
    const myRecSeq = typeof d.set_gpsRecoveryAnnounceSeq === 'function'
      ? d.set_gpsRecoveryAnnounceSeq(prevRecSeq + 1)
      : (d.gpsRecoveryAnnounceSeq = prevRecSeq + 1);
    const rem = d.getCurrentAdventureObjectiveReminder();
    const tObj = d.t();
    const recMsg = typeof tObj.msgGpsRecoveredObjective === 'function' ? tObj.msgGpsRecoveredObjective(rem) : tObj.msgGpsRecovered;
    s.boundaryPriorityUntil = Math.max(s.boundaryPriorityUntil || 0, now + 2500);
    const hasClip = Boolean(
      !d.chkSrMode.checked && d.chkSpeech.checked && d.get_audioCtx() &&
      d.get_voiceBus() && d.EMBEDDED_AUDIO.tts && d.EMBEDDED_AUDIO.tts[`${s.lang}|sys|gps_recovered`]
    );
    const onClipEnd = (hasClip && rem) ? () => {
      const liveRecSeq = typeof d.get_gpsRecoveryAnnounceSeq === 'function' ? d.get_gpsRecoveryAnnounceSeq() : d.gpsRecoveryAnnounceSeq;
      if (myRecSeq !== liveRecSeq || !isPlayActive(s, d.isGpsReady()) || s.mode !== 'gps' || d.isBrowsingMenus() || d.chkSrMode.checked) return;
      const liveRem = d.getCurrentAdventureObjectiveReminder();
      if (liveRem) d.speakSystem(liveRem, false, null, true);
    } : null;
    d.speakSystem(recMsg, true, ['gps_recovered'], false, onClipEnd);
  }

  function syncGpsReadiness(d, f) {
    const s = d.state;
    const ctx = d.get_audioCtx();
    f.audioReady = !ctx || ctx.state === 'running';
    f.gpsReady = d.isGpsReady();
    if (s.mode !== 'gps') return;
    if (f.gpsReady !== s.lastDisplayedReady) {
      s.lastDisplayedReady = f.gpsReady;
      d.updateGpsStatusUI();
    }
    if (!s.running) return;
    if (!f.gpsReady) {
      d.silenceDirectionalAudioForGpsLoss();
      if (s.gpsOrigin && !s.gpsUnreliableAnnounced) {
        s.gpsUnreliableAnnounced = true;
        d.speakSystem(d.t().msgGpsUnreliableStop, true);
      }
    } else if (s.gpsUnreliableAnnounced && !s.gpsSignalLost) {
      announceGpsRecovery(d, f.now);
    }
  }

  // --- Phase 4: Pending respawns & target deadlines ---

  function handleNoSafeSpawnRecovery(d, isIndoor) {
    const s = d.state;
    s.pendingRespawns = [];
    s.deferredPortalRespawn = null;
    s.emptyHuntElapsedSec = 0;
    const msg = d.t().msgNoSafeSpawnRecover || d.t().msgNoSafeSpawn;
    if (isIndoor) {
      d.enterIndoorNoValidPlacementRecovery({ clearUnfound: true, fallbackMsg: msg });
      return;
    }
    d.clearTargets();
    s.running = false;
    d.stopTickLoop();
    d.btnStart.classList.remove('warn');
    d.btnStart.classList.add('primary');
    d.btnAnnounce.disabled = true;
    d.setLabelWithIcon(d.btnStart, s.toneStyle === 'explorer' ? d.t().explorerStartBtn : d.t().start);
    d.syncSessionControlRow();
    d.renderUI(undefined, true);
    if (!d.isBrowsingMenus()) d.speakSystem(msg, true);
  }

  function stepPendingRespawns(d, f) {
    const s = d.state;
    for (let i = s.pendingRespawns.length - 1; i >= 0; i--) {
      const item = s.pendingRespawns[i];
      item.remainingSec -= f.dtSec;
      if (item.remainingSec > 0) continue;
      if (d.spawnSingleCreature(item.avoidArchId, item.reason)) {
        s.pendingRespawns.splice(i, 1);
        continue;
      }
      const nextRetry = (item.retryCount || 0) + 1;
      item.retryCount = nextRetry;
      item.remainingSec = Math.min(8, 1.5 * Math.pow(2, Math.min(nextRetry - 1, 2)));
      if (nextRetry >= 3 && !s.targets.some((tg) => !tg.found)) {
        handleNoSafeSpawnRecovery(d, f.isIndoor);
        return true;
      }
    }
    return false;
  }

  function maybeWarnTargetDeadline(d, f, tg, rules) {
    const s = d.state;
    const remSec = d.getTargetRemainingDeadlineSec(tg, rules);
    const totalLimit = (tg.timeLimitSec || 0) + (rules.latePolicy === 'grace_then_escape' ? (tg.graceSec || 0) : 0);
    if (!tg.warnedHalf && totalLimit > 0 && tg.elapsedSec >= totalLimit * 0.5) {
      tg.warnedHalf = true;
      if (!d.voice.isBusy() && f.now >= (s.boundaryPriorityUntil || 0)) d.playTimerTick(false);
    }
    if (tg.warnedUrgent || remSec === null || remSec > 8 || remSec <= 0) return;
    tg.warnedUrgent = true;
    d.playTimerTick(true);
    if (d.chkAutoAnnounce.checked && !d.voice.isBusy() && f.now >= (s.accomplishmentHoldUntil || 0) && f.now >= (s.boundaryPriorityUntil || 0)) {
      d.speakSystem(d.t().msgHurry(tg.arch.names[s.lang], Math.ceil(remSec)), false, ['hurry']);
    }
  }

  function stepRespawnsAndDeadlines(d, f) {
    const s = d.state;
    if (d.get_inBeckonSyncTick()) return false;
    // Allow pendingRespawns to finish during manual Call Home outside portal delivery while keeping escape deadlines paused.
    if (areRespawnsActive(s, f) && stepPendingRespawns(d, f)) return true;
    if (!areTimersActive(s, f)) return false;
    const rules = d.getActiveLevelRules();
    const nearestNow = d.getNearestUnfound();
    const canEscape = !rules.calmMode && (rules.latePolicy === 'escape' || rules.latePolicy === 'grace_then_escape');
    let escapedTarget = null;
    for (const tg of s.targets) {
      if (tg.found || tg.noTimeout) continue;
      tg.elapsedSec += (s.mode !== 'gps' || !nearestNow || nearestNow.target === tg) ? f.dtSec : f.dtSec * 0.25;
      if (!rules.calmMode && nearestNow && nearestNow.target === tg && rules.latePolicy !== 'full') {
        maybeWarnTargetDeadline(d, f, tg, rules);
      }
      if (canEscape && !escapedTarget) {
        const remEscape = d.getTargetRemainingDeadlineSec(tg, rules);
        if (remEscape !== null && remEscape <= 0) escapedTarget = tg;
      }
    }
    if (escapedTarget) d.handleCreatureEscape(escapedTarget, rules);
    return false;
  }

  // --- Phase 5: Target wandering ---

  function stepTargetWandering(d, f) {
    const s = d.state;
    if (!isRoaming(s, f.gpsReady) || f.wanderSpeed <= 0) return;
    const activeTargets = fillUnfoundTargets(s.targets, f.activeTargets, null);
    const protocol = d.getSpreadProtocol(f.activeR, Math.max(2, activeTargets.length));
    const useRoomBound = d.isIndoorRoomActive();
    const osmActive = Boolean(!f.isIndoor && s.osm && s.osm.active && s.osm.mode !== 'off');
    d.AudioWorld.stepTargetsWandering(activeTargets, {
      isIndoor: f.isIndoor, osmActive, osm: osmActive ? s.osm : null,
      dtSec: f.dtSec, wanderSpeed: f.wanderSpeed, repelRadius: protocol.repelRadius,
      maxParkR: f.isIndoor ? protocol.maxFromCenter : f.maxParkR, homeCenter: s.parkCenter,
      indoorRoom: useRoomBound ? s.indoorRoom : null,
      useCustomBound: s.mode === 'gps' && s.outdoorAreaMode === 'custom' && d.hasActiveCustomZone(),
      customPoly: d.hasActiveCustomZone() ? s.customZone.localPoly : null,
      useLinearBound: s.mode === 'gps' && s.outdoorAreaMode === 'linear' && d.hasActiveLinearRoute(),
      linearLine: d.hasActiveLinearRoute() ? s.linearRoute.localLine : null,
      useCircleBound: f.isIndoor ? !useRoomBound : d.isOutdoorCircularRadiusActive(),
      safeSpots: s.mode === 'gps' ? [] : s.safeSpots, rand: d.rand, isPointSafe: d.isPointSafe
    });
    if (f.isIndoor && activeTargets.some((tg) => !d.isPointInsideIndoorPlacementBounds(tg.x, tg.y) || !d.isPointSafe(tg.x, tg.y, true))) {
      d.reconcileIndoorTargetsAfterConfigChange();
    }
  }

  // --- Phase 6: Target sensing, relocation, spatial calls, auto-announcements ---

  function relocateTargetToOutdoorPos(d, f, tg, requireForwardArc, diagTag) {
    const s = d.state;
    const others = fillUnfoundTargets(s.targets, f.others, tg);
    const nextPos = d.pickOutdoorPosition({ x: s.player.x, y: s.player.y }, others);
    if (!nextPos) return false;
    const nextDx = nextPos.x - s.player.x;
    const nextDy = nextPos.y - s.player.y;
    const nextRel = d.relativeAngleDeg(nextDx, nextDy, s.player.heading);
    if (requireForwardArc && (Math.abs(nextRel) > 125 || Math.hypot(nextPos.x - tg.x, nextPos.y - tg.y) < 3)) return false;

    tg.x = nextPos.x; tg.y = nextPos.y;
    tg.announcedFar = false; tg.announcedClose = false; tg.announcedNear = false;
    tg.lastAutoAnnounceAt = f.now;
    f.pose.dx = nextDx; f.pose.dy = nextDy;
    f.pose.dist = Math.hypot(nextDx, nextDy);
    f.pose.relDeg = nextRel;
    if (tg.panner && d.get_audioCtx()) {
      tg.panner.update(f.pose.dist, f.pose.relDeg, f.audioRangeM, d.chkHeadShadow.checked, f.isIndoor);
      d.playRespawnChime(tg.panner.input);
    }
    const label = requireForwardArc ? 'dist' : 'newDist';
    d.recordDiag('respawn', `${diagTag} ${tg.arch.id} ${label}=${f.pose.dist.toFixed(1)}m`);
    d.addLog(d.t().msgLinearAutoAhead(tg.arch.names[s.lang]));
    return true;
  }

  function maybeRelocateOutdoorTarget(d, f, tg) {
    const s = d.state;
    if (d.AudioWorld.evaluateBehindPlayerHop(tg, {
      enabled: isOutdoorModePlay(s, f.gpsReady, 'linear'),
      dist: f.pose.dist, relDeg: f.pose.relDeg, linearPassDist: f.linearPassDist, nowMs: f.now
    })) {
      relocateTargetToOutdoorPos(d, f, tg, true, 'linear-hop');
      return;
    }
    if (!isOutdoorModePlay(s, f.gpsReady, 'area')) return;
    if (f.pose.dist <= Math.max(45, d.getOutdoorSpawnRange().maxM * 1.5)) { tg._areaFarSince = 0; return; }
    if (!tg._areaFarSince) tg._areaFarSince = f.now;
    if (f.now - tg._areaFarSince >= 4000) {
      tg._areaFarSince = 0;
      relocateTargetToOutdoorPos(d, f, tg, false, 'area-hop');
    }
  }

  function maybePlayCreatureCall(d, f, tg, dist) {
    const s = d.state;
    const sfxBuf = d.getCreatureSfxBuffer(tg.arch);
    const minClipMs = (sfxBuf && Number.isFinite(sfxBuf.duration) && sfxBuf.duration > 0) ? Math.round(sfxBuf.duration * 1000) + 250 : 0;
    const dynamicInterval = Math.max(d.AudioWorld.computeDynamicCallInterval(tg.arch.intervalMs, dist, f.audioRangeM, f.isIndoor), minClipMs);
    const staggerReady = f.activeUnfoundCount < 3 || (f.now - (s.lastAnyCreatureCallAt || 0) >= 850) || (f.now - tg.lastPlayedAt >= dynamicInterval + 1400);
    const ctx = d.get_audioCtx();
    if (!isRoaming(s, f.gpsReady) || !ctx || f.now - tg.lastPlayedAt < dynamicInterval || !staggerReady) return;
    if (ctx.state !== 'running') {
      if ((ctx.state === 'interrupted' || ctx.state === 'closed') && d._audioDirector.isResumeRejected() && !d.isBrowsingMenus()) {
        d.showAudioRecoveryBanner();
      } else {
        d.safeResumeAudioContext(false);
      }
      return;
    }
    if (d.get_sfxLoadInFlight()) return;
    const played = d.playCreatureSfx(tg, d.AudioWorld.computeTargetDuckGain({
      isIndoor: f.isIndoor, focusDuckEnabled: d.chkFocusDuck.checked,
      facingNearest: f.facingNearest, isNearest: f.nearest && f.nearest.target === tg,
      portalEscortFull: f.portalEscortFull,
      // Single-stage centralized bus ducking in audio-director.js already ducks sfxBus & reverbBus to 0.28 during speech.
      voiceSpeaking: false
    }));
    if (played !== false) {
      tg.lastPlayedAt = f.now;
      s.lastAnyCreatureCallAt = f.now;
    }
  }

  function canAutoAnnounceTarget(d, s, f, tg) {
    const isNearest = Boolean(f.nearest && f.nearest.target === tg);
    const boundaryBusy = f.now < (s.boundaryPriorityUntil || 0);
    const holdBusy = f.now < (s.accomplishmentHoldUntil || 0);
    const srBusy = Boolean(d.chkSrMode && d.chkSrMode.checked && f.now < (s.srBusyUntilMs || 0));
    return Boolean(
      !d.get_inBeckonSyncTick() && !f.boundaryOutThisTick && isNearest && isRoaming(s, f.gpsReady) &&
      s.activeTab === 'play' && !s.quickDrawerOpen && !f.portalEscortFull && !boundaryBusy &&
      !holdBusy && !d.voice.isBusy() && !srBusy && s.tutorialStep === 0 && d.chkAutoAnnounce.checked
    );
  }

  function maybeAutoAnnounceNearest(d, f, tg, dist, relDeg) {
    const s = d.state;
    if (!canAutoAnnounceTarget(d, s, f, tg)) return;
    const name = tg.arch.names[s.lang];
    const dirText = d.directionPhrase(relDeg), dirKey = d.directionSysKey(relDeg);
    const distText = d.distancePhrase(dist), distKey = d.distanceSysKey(dist);
    const tier = classifyTargetAutoAnnounce(tg, dist, f.capR, f.closeThresh, f.farThresh, f.now - (tg.lastAutoAnnounceAt || 0), s.mode === 'gps');
    if (!tier) return;
    tg.lastAutoAnnounceAt = f.now;
    if (tier === 'near') {
      tg.announcedNear = true;
      d.haptic([25, 40, 25]);
      d.speakSystem(d.t().msgNearPrompt(name), true, ['near']);
      return;
    }
    const liveCueOpts = {
      shouldAbort: () => Boolean(tg.found || !isRoaming(s, true)),
      resolveKey: (idx, origKey) => {
        if (idx !== 1 && idx !== 2) return origKey;
        const ldx = tg.x - s.player.x, ldy = tg.y - s.player.y;
        return idx === 1 ? d.directionSysKey(d.relativeAngleDeg(ldx, ldy, s.player.heading)) : d.distanceSysKey(Math.hypot(ldx, ldy));
      }
    };
    const isClose = tier === 'close';
    const msg = isClose ? d.t().msgDistClose(name, dirText, distText) : d.t().msgDistFar(name, dirText, distText);
    if (d.speakSystem(msg, false, [`name_${tg.arch.id}`, dirKey, distKey], false, null, liveCueOpts) !== false) {
      if (isClose) tg.announcedClose = true; else tg.announcedFar = true;
    }
  }

  function updateSingleTarget(d, f, tg) {
    const s = d.state, ctx = d.get_audioCtx(), p = f.pose;
    if (!tg.panner && ctx) tg.panner = new d.HeadShadowPanner(ctx, d.get_sfxBus(), d.get_reverbBus());
    p.dx = tg.x - s.player.x; p.dy = tg.y - s.player.y;
    p.dist = Math.hypot(p.dx, p.dy);
    p.relDeg = d.relativeAngleDeg(p.dx, p.dy, s.player.heading);
    maybeRelocateOutdoorTarget(d, f, tg);
    if (tg.panner) tg.panner.update(p.dist, p.relDeg, f.audioRangeM, d.chkHeadShadow.checked, f.isIndoor);
    if (tg.announcedNear && p.dist > f.capR + (f.isIndoor ? 1.5 : 4)) tg.announcedNear = false;
    if (tg.playedNearChirp && p.dist > f.capR * 2.2) {
      tg.playedNearChirp = false;
    } else if (
      isRoaming(s, f.gpsReady) && (s.tutorialStep === 0 || s.tutorialStep === 3) &&
      tg.panner && ctx && p.dist <= f.capR * 1.45 && p.dist > f.capR && !tg.playedNearChirp
    ) {
      tg.playedNearChirp = true;
      // Single-stage bus ducking handles speech attenuation on sfxBus/reverbBus (avoid double-ducking).
      d.playNearExcitementChirp(tg.panner.input, 1.0);
    }
    maybePlayCreatureCall(d, f, tg, p.dist);
    maybeAutoAnnounceNearest(d, f, tg, p.dist, p.relDeg);
  }

  function updateTargetsAndOutdoorBoundary(d, f) {
    const s = d.state;
    f.nearest = d.getNearestUnfound();
    f.capR = d.captureRadius();
    f.audioRangeM = f.isIndoor ? f.activeR : Math.max(15, d.getOutdoorSpawnRange().maxM);
    f.farThresh = Math.max(f.capR + 1.5, Math.round(f.audioRangeM * 0.58));
    f.closeThresh = Math.max(f.capR + (f.isIndoor ? 0.8 : 3), Math.round(f.audioRangeM * 0.28));
    f.facingNearest = Boolean(f.nearest && Math.abs(d.relativeAngleDeg(f.nearest.dx, f.nearest.dy, s.player.heading)) <= 25);
    f.linearPassDist = Math.max(25, d.getOutdoorSpawnRange().maxM * 1.4);
    // SAF-001: Evaluate outdoor boundary safety BEFORE target auto-announcements (including while a riddle modal is open).
    if (!f.isIndoor && s.running && f.gpsReady && !d.isBrowsingMenus()) {
      f.boundaryOutThisTick = evaluateAndAnnounceBoundary(d, f.now, f.activeR);
    }
    let count = 0;
    for (let i = 0; i < s.targets.length; i++) if (s.targets[i] && !s.targets[i].found) count++;
    f.activeUnfoundCount = count;
    for (let i = 0; i < s.targets.length; i++) {
      const tg = s.targets[i];
      if (!tg.found) updateSingleTarget(d, f, tg);
    }
  }

  // --- Phase 7: Home beacon, portal, linear trail, tutorial, reactions, render ---

  function refreshIndoorSpatialHeading(d) {
    const s = d.state;
    if (s.mode !== 'indoor' || !isPlayActive(s, true) || isPausedOverlay(d) ||
        d.isPositionConfirmationRequired() || !d.isIndoorMovementAllowed() ||
        d.get_audioCtx()?.state !== 'running') return;

    const radius = d.activePlayRadiusM();
    const headShadow = d.chkHeadShadow.checked;
    const player = s.player;
    for (const target of s.targets) {
      if (!target?.panner || target.found) continue;
      const dx = target.x - player.x, dy = target.y - player.y;
      target.panner.update(Math.hypot(dx, dy), d.relativeAngleDeg(dx, dy, player.heading), radius, headShadow, true);
    }
    const homePanner = d.get_homePanner();
    if (homePanner) {
      const dx = s.parkCenter.x - player.x, dy = s.parkCenter.y - player.y;
      homePanner.update(Math.hypot(dx, dy), d.relativeAngleDeg(dx, dy, player.heading), radius, headShadow, true);
    }
  }

  function updatePortalArrival(d, f, homeDist) {
    const s = d.state;
    if (!d.isHomePortalActive() || s.carriedCreatures.length === 0 || (s.mode === 'gps' && s.gpsRecoveryAwaitingFollowup)) return;
    const pRad = d.portalRadiusM();
    const nearOuter = (s.mode === 'indoor') ? (pRad * 1.45) : (pRad + 3.0);
    const resetDist = Math.max(pRad * 2.2, nearOuter + 2.0);
    if (s.portalAnnouncedNear && homeDist > resetDist) s.portalAnnouncedNear = false;
    const anyFromOutside = s.carriedCreatures.some((c) => (c.caughtDistFromHome || 0) > pRad * 0.85);
    const srReady = !d.chkSrMode || !d.chkSrMode.checked || f.now >= (s.srBusyUntilMs || 0);
    if (homeDist <= pRad && anyFromOutside) {
      d.deliverCarriedToPortal({ silentFocus: true });
    } else if (
      homeDist <= nearOuter && homeDist > pRad && !s.portalAnnouncedNear && anyFromOutside &&
      f.now >= (s.boundaryPriorityUntil || 0) &&
      (s.mode !== 'indoor' || (srReady && !d.voice.isBusy() && f.now >= (s.accomplishmentHoldUntil || 0)))
    ) {
      // Outdoors, fire the portal approach chime + spoken arrival cue immediately upon entering (pRad, nearOuter]
      // even if a catch celebration hold is still active, so brisk walkers never pass silently into auto-delivery.
      // Safety boundary warnings (boundaryPriorityUntil) always take precedence.
      s.portalAnnouncedNear = true;
      if (typeof d.playHomeCheckInChime === 'function') d.playHomeCheckInChime();
      d.haptic([25, 35, 25]);
      d.playPortalVoice('near', d.t().msgPortalNear, d.t().explorerMsgNear, null, true);
    }
  }

  function updateLinearTrailGuidance(d, f) {
    const s = d.state;
    if (s.mode !== 'gps' || s.outdoorAreaMode !== 'linear' || !d.hasActiveLinearRoute() || s.tutorialStep !== 0 || s.linearRoute.recording || s.callHomeActive) return;
    const lr = s.linearRoute;
    const guide = d.GpsNav.evaluateLinearTrailGuidance({
      playerX: s.player.x, playerY: s.player.y, playerHeading: s.player.heading,
      localLine: lr.localLine, turnVertices: lr.turnVertices,
      lastEndpointReached: lr.lastEndpointReached, leftStartEnough: lr.leftStartEnough,
      announcedTurnKeys: lr.announcedTurnKeys, nowMs: f.now,
      lastBoundaryWarnAt: s.lastBoundaryWarnAt, lastEndAnnouncedAt: lr.lastEndAnnouncedAt,
      lastTurnCueAt: lr.lastTurnCueAt, voiceSpeaking: d.isVoiceSpeaking()
    });
    lr.leftStartEnough = guide.leftStartEnough;
    if (guide.offTrail) {
      d.playBoundaryRustle();
      d.haptic([40, 60, 40]);
      const msg = d.t().msgLinearOffTrail(Math.round(guide.offTrail.distM), d.directionPhrase(guide.offTrail.backRelDeg));
      if (d.speakSystem(msg, true, ['off_trail', d.directionSysKey(guide.offTrail.backRelDeg)]) !== false) s.lastBoundaryWarnAt = f.now;
    } else if (guide.endpointReached) {
      d.playLinearEndChime();
      d.haptic([35, 50, 35]);
      if (d.speakSystem(d.t().msgLinearEndReached(lr.activeRoute.name), true, ['route_end']) !== false) {
        lr.lastEndpointReached = guide.endpointReached;
        lr.lastEndAnnouncedAt = f.now;
        lr.announcedTurnKeys = {};
      }
    } else if (guide.upcomingTurn && f.now >= (s.accomplishmentHoldUntil || 0) && f.now >= (s.boundaryPriorityUntil || 0)) {
      if (!lr.announcedTurnKeys) lr.announcedTurnKeys = {};
      lr.announcedTurnKeys[guide.upcomingTurn.tKey] = true;
      lr.lastTurnCueAt = f.now;
      d.playLinearTurnAheadChime(guide.upcomingTurn.isRight);
      d.haptic(25);
      d.speakSystem(d.t().msgLinearTurnAhead(guide.upcomingTurn.isRight), false, [guide.upcomingTurn.isRight ? 'turn_right_ahead' : 'turn_left_ahead']);
    }
  }

  function updateHomePortalAndTrail(d, f) {
    const s = d.state;
    if (!isPlayActive(s, f.gpsReady) || !d.get_audioCtx()) return;
    const hdx = s.parkCenter.x - s.player.x, hdy = s.parkCenter.y - s.player.y;
    const homeDist = Math.hypot(hdx, hdy);
    const homePanner = d.get_homePanner();
    if (homePanner) homePanner.update(homeDist, d.relativeAngleDeg(hdx, hdy, s.player.heading), f.activeR, d.chkHeadShadow.checked, f.isIndoor);
    // Single-stage centralized bus ducking handles speech attenuation on sfxBus/reverbBus (avoid double-ducking).
    // Keep portal-owned state.lastPortalBeaconDuck synced live every tick so it is never stale between pulses.
    const liveBusDuck = (s.mode === 'gps' && !f.gpsReady) ? 0 : (d.isVoiceSpeaking() ? 0.28 : 1.0);
    s.lastPortalBeaconDuck = liveBusDuck;
    const mode = homePanner ? selectHomeBeaconMode(d, s, homeDist, f.now) : null;
    if (mode === 'call_home' && f.now - s.lastCallHomePulseAt > 1250) {
      s.lastCallHomePulseAt = f.now; d.playCallHomeBeacon(homePanner.input, 1.0);
    } else if (mode === 'portal' && f.now - s.lastPortalBeaconAt > 1650) {
      s.lastPortalBeaconAt = f.now; d.playFairytalePortalBeacon(homePanner.input, 1.0);
    } else if (mode === 'anchor' && f.now - s.lastHomePulseAt > 1900) {
      s.lastHomePulseAt = f.now; d.playHomeBrookPulse(homePanner.input, 1.0);
    }
    if (d.chkAmbientBreeze && d.chkAmbientBreeze.checked && f.now - (s.lastAmbientBreezeAt || 0) >= 3400) {
      s.lastAmbientBreezeAt = f.now; d.playAmbientBreezePulse(1.0);
    }
    if (!d.isBrowsingMenus() && f.gpsReady) {
      updatePortalArrival(d, f, homeDist);
      updateLinearTrailGuidance(d, f);
    }
  }

  function updateTutorialAndDiscovery(d, f) {
    const s = d.state, nearest = f.nearest;
    if (!s.running || !f.gpsReady || d.isBrowsingMenus() || !nearest) return;
    if (s.tutorialStep > 0 && !(s.mode === 'gps' && s.gpsRecoveryAwaitingFollowup)) {
      const transition = computeTutorialTransition(s, Math.abs(d.relativeAngleDeg(nearest.dx, nearest.dy, s.player.heading)), nearest.dist, f.capR);
      if (transition === 'arrive') { d.clearPendingTutorialAction(); d.setTutorialStep(4); }
      else if (transition === 'align') { d.playAlignmentChime(); d.setTutorialStep(2); }
      else if (transition === 'advance') { d.clearPendingTutorialAction(); d.setTutorialStep(3); }
    }
    if (
      s.tutorialStep === 0 && nearest.dist > f.capR + 0.5 && nearest.dist <= 3.5 &&
      !nearest.target._discReacted && !d.isPortalDeliveryPending() && !s.activeRiddle && !s.activeMovement &&
      d.playCharacterReaction(nearest.target.arch.id, 'discovery', { target: nearest.target })
    ) {
      nearest.target._discReacted = true;
    }
  }

  function maybePlayAlignmentChime(d, f) {
    const s = d.state, alignDest = d.getActiveNavigationDestination();
    if (!isPlayActive(s, f.gpsReady) || !f.audioReady || !d.chkFocusSparkle.checked || !alignDest || alignDest.dist <= alignDest.captureR) return;
    const absRel = Math.abs(d.relativeAngleDeg(alignDest.dx, alignDest.dy, s.player.heading));
    if (absRel <= 15 && f.now - s.lastAlignChimeAt > 2600 && !d.voice.isBusy() && f.now >= (s.boundaryPriorityUntil || 0)) {
      s.lastAlignChimeAt = f.now;
      d.playAlignmentChime();
    }
  }

  // --- Main orchestrator (readable phase pipeline, zero allocations) ---

  function runTick(d, f) {
    const s = d.state, now = d.nowPerf();
    f.now = now;
    f.dtSec = Math.min(0.25, Math.max(0.01, (now - s.lastTickAt) / 1000));
    s.lastTickAt = now;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (s.levelBannerOpen && now >= s.levelBannerAutoCloseAt) d.dismissLevelBanner();

    f.isIndoor = s.mode === 'indoor';
    f.wanderSpeed = d.creatureWanderSpeed();
    f.activeR = d.activePlayRadiusM();
    f.maxParkR = f.activeR * 0.92;
    f.portalEscortFull = d.isPortalDeliveryPending();
    f.boundaryOutThisTick = false;
    d.updateContinuousSpeechDucking();

    if (runIndoorSafetyGate(d, f)) return;
    if (!ensureActiveHuntTargets(d, f)) return;
    syncGpsReadiness(d, f);
    if (stepRespawnsAndDeadlines(d, f)) return;
    stepTargetWandering(d, f);
    updateTargetsAndOutdoorBoundary(d, f);
    updateHomePortalAndTrail(d, f);
    updateTutorialAndDiscovery(d, f);
    maybePlayAlignmentChime(d, f);
    renderPlayTabIfVisible(d, f.nearest);
    if (s.running && s.headsetMode !== 'off') d.updateMediaMetadata(false);
  }

  function updateIndoorSensorStatus(d, force = false) {
    const el = d.$('indoorSensorStatus');
    if (!el) return;
    const now = d.nowPerf();
    if (!force && (d.isBrowsingMenus() || now - d.get_lastSensorStatusAt() < 400)) return;
    d.set_lastSensorStatusAt(now);
    const L = d.t(), s = d.state;
    const h = Math.round(d.normalizeDeg(s.player.heading));
    const pdr = d.get_indoorPdr();
    const src = s.indoorFallbackControls
      ? (L.sensorSrcFallback || 'Fallback')
      : (s.indoorHeadingMode === 'gyro' || !s.hasOrientationHeading ? (L.sensorSrcGyro || '3D Gyro') : (L.sensorSrcCompass || 'Compass'));
    const ctx = d.get_audioCtx();
    const rawAud = ctx ? ctx.state : 'idle';
    const audMap = { running: L.audioStateRunning || 'running', suspended: L.audioStateSuspended || 'suspended', interrupted: L.audioStateInterrupted || 'interrupted', idle: L.audioStateIdle || 'idle' };
    if (typeof L.sensorStatusLine === 'function') {
      d.setTextIfChanged(el, L.sensorStatusLine(h, d.cardinalFromDeg(h), pdr ? pdr.steps : 0, src, audMap[rawAud] || rawAud));
    }
  }

  // --- Class-free composable controller factory with reusable frame context ---

  function createPlayTickController(deps) {
    if (!deps || typeof deps !== 'object') throw new Error('createPlayTickController: deps object is required');
    const frame = createTickFrame();
    const reset = () => resetTickFrame(frame);
    return {
      deps,
      getRemainingIndoorClearanceM: () => getRemainingIndoorClearanceM(deps),
      evaluateAndAnnounceBoundary: (now, activeR) => evaluateAndAnnounceBoundary(deps, now, activeR),
      tick: () => runTick(deps, frame),
      refreshIndoorSpatialHeading: () => refreshIndoorSpatialHeading(deps),
      updateIndoorSensorStatus: (force = false) => updateIndoorSensorStatus(deps, force),
      reset,
      dispose: reset
    };
  }

  const api = {
    createPlayTickController,
    PlayTickController: createPlayTickController,
    pure: {
      isPlayActive,
      isRoaming,
      isOutdoorModePlay,
      areTimersActive,
      isPausedOverlay,
      classifyIndoorStallReason,
      classifyTargetAutoAnnounce,
      selectHomeBeaconMode,
      computeTutorialTransition
    }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.PlayTick = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

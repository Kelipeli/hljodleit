/**
 * @module game/play-tick
 * Main update loop (decomposed into cohesive helpers), indoor/outdoor boundary evaluation, and sensor status line.
 *
 * Extracted in Assignment 8D Wave 5A (ADR-001 flat two-tier UMD layout).
 */
(function (root) {
  'use strict';

function _getRemainingIndoorClearanceM(d) {
    if (d.isIndoorRoomActive()) {
      return Math.max(0, Math.min(
        d.state.indoorRoom.halfW - Math.abs(d.state.player.x - d.state.parkCenter.x),
        d.state.indoorRoom.halfL - Math.abs(d.state.player.y - d.state.parkCenter.y)
      ));
    }
    const r = d.activePlayRadiusM();
    return Math.max(0, r - Math.hypot(d.state.player.x - d.state.parkCenter.x, d.state.player.y - d.state.parkCenter.y));
  }

function _evaluateAndAnnounceBoundary(d, now, activeR) {
    if (d.state.customZone && d.state.customZone.phase !== 'idle') return false;
    if (d.state.callHomeActive && d.state.mode !== 'indoor') return false;
    const hdx = d.state.parkCenter.x - d.state.player.x;
    const hdy = d.state.parkCenter.y - d.state.player.y;
    const homeRel = d.relativeAngleDeg(hdx, hdy, d.state.player.heading);
    const outOfBounds = d.AudioWorld.evaluatePlayerBoundary({
      mode: d.state.mode,
      outdoorAreaMode: d.state.outdoorAreaMode,
      playerX: d.state.player.x,
      playerY: d.state.player.y,
      homeCenter: d.state.parkCenter,
      activeRadiusM: activeR,
      indoorRoom: d.isIndoorRoomActive() ? d.state.indoorRoom : null,
      customPoly: d.hasActiveCustomZone() ? d.state.customZone.localPoly : null,
      osm: d.state.osm
    });

    if (outOfBounds) {
      const boundaryWarnCooldownMs = d.state.mode === 'indoor' ? 14000 : 8000;
      // Separate first-warning eligibility from repeat cooldown so crossing immediately after start announces at once.
      const isFirstCrossing = !d.state.boundaryOutActive;
      const cooldownElapsed = !d.state.lastBoundaryWarnAt || (now - d.state.lastBoundaryWarnAt > boundaryWarnCooldownMs);
      if (isFirstCrossing || cooldownElapsed) {
        d.state.boundaryOutActive = true;
        d.state.boundaryNearWarned = true;
        d.state.boundaryPriorityUntil = now + 6500;
        if (d.get_audioCtx() && d.get_audioCtx().state === 'running') {
          try { d.playBoundaryRustle(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
        }
        d.haptic([40, 60, 40]);
        if (d.state.activeMovement) {
          d.closeMovementChallenge();
        }
        const msg = d.state.mode === 'indoor'
          ? d.t().msgBoundaryIndoor(d.directionPhrase(homeRel))
          : d.t().msgBoundary(d.directionPhrase(homeRel));
        const sysKeys = d.state.mode === 'indoor'
          ? ['boundary_indoor', d.directionSysKey(homeRel)]
          : ['boundary', d.directionSysKey(homeRel)];
        const dispatched = d.speakSystem(msg, true, sysKeys);
        if (dispatched !== false) d.state.lastBoundaryWarnAt = now;
      }
      return true;
    }

    // Returned inside boundary: reset active crossing state so next crossing announces immediately.
    d.state.boundaryOutActive = false;

    if (d.state.mode === 'indoor' && typeof d.AudioWorld.evaluatePlayerNearBoundary === 'function') {
      const baseMarginM = Math.max(0.45, (d.state.strideM || 0.52) * 1.1);
      const roomMinHalfSpanM = d.isIndoorRoomActive()
        ? Math.min(d.state.indoorRoom.halfW || activeR, d.state.indoorRoom.halfL || activeR)
        : activeR;
      const marginM = (typeof d.get_indoorDriftLeash() !== 'undefined' && d.get_indoorDriftLeash())
        ? d.get_indoorDriftLeash().computeAdaptiveNearMarginM(baseMarginM, roomMinHalfSpanM)
        : baseMarginM;
      const nearEdge = d.AudioWorld.evaluatePlayerNearBoundary({
        mode: d.state.mode,
        playerX: d.state.player.x,
        playerY: d.state.player.y,
        homeCenter: d.state.parkCenter,
        activeRadiusM: activeR,
        indoorRoom: d.isIndoorRoomActive() ? d.state.indoorRoom : null,
        marginM
      });
      if (nearEdge && !d.state.boundaryNearWarned) {
        d.state.boundaryNearWarned = true;
        d.state.boundaryPriorityUntil = now + 3500;
        if (d.get_audioCtx() && d.get_audioCtx().state === 'running') {
          try { d.playBoundaryRustle(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
        }
        d.haptic([25, 35, 25]);
        d.speakSystem(d.t().msgBoundaryNearIndoor, true);
      } else if (!nearEdge) {
        d.state.boundaryNearWarned = false;
      }
    }
    return false;
  }

function _tick(d) {
    const now = d.nowPerf();
    const dtSec = Math.min(0.25, Math.max(0.01, (now - d.state.lastTickAt) / 1000));
    d.state.lastTickAt = now;

    // Freeze gameplay deadlines, wandering, relocation, and announcements while page is hidden.
    if (typeof document !== 'undefined' && document.hidden) return;

    if (d.state.levelBannerOpen && now >= d.state.levelBannerAutoCloseAt) {
      d.dismissLevelBanner();
    }

    const wanderSpeed = d.creatureWanderSpeed();
    const activeR = d.activePlayRadiusM();
    const maxParkR = activeR * 0.92;
    const portalEscortFull = d.isPortalDeliveryPending();
    d.updateContinuousSpeechDucking();
    // Independent indoor sensor coverage watchdog: catches total stall (6s), motion-only stall
    // masked by continuing orientation (6s), no-first-sample (8s), heading-only stall when gyro is
    // unavailable (8s), and cumulative burst gaps >= 6s in a 15s sliding window.
    if (
      d.state.mode === 'indoor' &&
      d.state.running &&
      (typeof document === 'undefined' || !document.hidden) &&
      d.state.tutorialStep === 0 &&
      !d.state.activeRiddle &&
      !d.state.indoorFallbackControls &&
      !d.isBrowsingMenus() &&
      !d.isAudioRecoveryBlocking() &&
      !d.state.introAwaitingChoice &&
      d.get_indoorTracker() &&
      !d.isPositionConfirmationRequired()
    ) {
      const anchor = d.state.indoorSensorWatchdogAnchorAt || 0;
      const hasMotionSinceAnchor = d.state.lastMotionEventAt > anchor;
      const motionAgeMs = now - Math.max(anchor, d.state.lastMotionEventAt || 0);
      const orientAgeMs = now - Math.max(anchor, d.state.lastOrientationPacketAt || 0);
      const pdrRef = d.get_indoorPdr() || null;
      const gyroLive = Boolean(pdrRef && pdrRef.hasGyro && !pdrRef.gyroFrozen && (now - (d.state.lastGyroValidAt || 0) < 6000));
      let gapSumMs = 0;
      if (Array.isArray(d.state.indoorSensorGapWindow) && d.state.indoorSensorGapWindow.length > 0) {
        let wIdx = 0;
        for (let i = 0; i < d.state.indoorSensorGapWindow.length; i++) {
          const g = d.state.indoorSensorGapWindow[i];
          if (now - g.at <= 15000) {
            d.state.indoorSensorGapWindow[wIdx++] = g;
            gapSumMs += g.gapMs;
          }
        }
        d.state.indoorSensorGapWindow.length = wIdx;
      }
      const ongoingGapMs = (hasMotionSinceAnchor && motionAgeMs > 1000) ? motionAgeMs : 0;
      let stallReason = null;
      if (!hasMotionSinceAnchor && motionAgeMs >= 8000 && orientAgeMs >= 8000) {
        stallReason = 'no_first_sensor_sample';
      } else if (!hasMotionSinceAnchor && motionAgeMs >= 8000) {
        stallReason = 'motion_sensor_stall';
      } else if (hasMotionSinceAnchor && motionAgeMs >= 6000 && orientAgeMs >= 6000) {
        stallReason = 'sensor_stall';
      } else if (hasMotionSinceAnchor && motionAgeMs >= 6000) {
        stallReason = 'motion_sensor_stall';
      } else if (hasMotionSinceAnchor && !gyroLive && d.state.lastOrientationPacketAt > 0 && orientAgeMs >= 8000) {
        stallReason = 'heading_sensor_stall';
      } else if (hasMotionSinceAnchor && (gapSumMs + ongoingGapMs) >= 6000) {
        stallReason = 'sensor_stall';
      }
      if (stallReason) {
        d.get_indoorTracker().onMissingSensorCoverage(now, stallReason);
        d.syncIndoorTrackerToState();
        d.presentPositionConfirmationUI(stallReason);
        if (d.state.activeTab === 'play' && !d.state.quickDrawerOpen) d.renderUI(undefined, false);
        return;
      }
    }
    // Keep indoor boundary monitoring operational whenever live indoor displacement is tracked,
    // even while audio recovery, introductory completion choices, or menus are open.
    // When position confirmation is required, suspend movement-dependent gameplay and misleading guidance.
    if (d.isPositionConfirmationRequired() || (d.state.mode === 'indoor' && d.state.running && !d.isIndoorMovementAllowed())) {
      if (d.state.activeTab === 'play' && !d.state.quickDrawerOpen) d.renderUI(undefined, false);
      return;
    }
    let boundaryOutThisTick = false;
    if (d.state.mode === 'indoor' && d.state.running) {
      if (d.get_indoorDriftLeash()) {
        const headingSource = (typeof d.get_indoorPdr() !== 'undefined' && d.get_indoorPdr() && d.get_indoorPdr().hasGyro) ? 'gyro' : 'compass';
        const curH = Number.isFinite(d.state.player.heading) ? d.state.player.heading : 0;
        const prevH = Number.isFinite(d.state.lastLeashHeadingDeg) ? d.state.lastLeashHeadingDeg : curH;
        const dTurnRad = (Math.abs(((curH - prevH + 540) % 360) - 180) * Math.PI) / 180;
        d.state.lastLeashHeadingDeg = curH;
        d.get_indoorDriftLeash().onTime(dtSec, { moving: Boolean(now - (d.state.lastIndoorStepAt || 0) < 2500), headingSource, dTurnRad });
      }
      boundaryOutThisTick = _evaluateAndAnnounceBoundary(d, now, activeR);
      if (d.isBrowsingMenus() || d.isAudioRecoveryBlocking() || d.state.introAwaitingChoice) {
        if (d.state.activeTab === 'play' && !d.state.quickDrawerOpen) d.renderUI(undefined, false);
        return;
      }
    } else if (d.isBrowsingMenus() || d.isAudioRecoveryBlocking() || d.state.introAwaitingChoice) {
      return;
    }
    if (
      d.state.tutorialStep === 0 &&
      !d.isPortalDeliveryPending() &&
      !d.state.activeRiddle &&
      !d.state.activeMovement &&
      !d.state.levelBannerOpen &&
      d.state.pendingRespawns.length === 0 &&
      !d.state.deferredPortalRespawn
    ) {
      if (d.state.targets.length > 0 && d.state.targets.every((tg) => tg.found)) {
        d.state.emptyHuntElapsedSec = 0;
        if (!d.spawnParkTargets(false, { keepParkCenter: d.state.mode === 'indoor' })) {
          return;
        }
      } else if (d.state.targets.length === 0 && d.state.running) {
        d.state.emptyHuntElapsedSec = (d.state.emptyHuntElapsedSec || 0) + dtSec;
        if (d.state.emptyHuntElapsedSec >= 2.0) {
          d.state.emptyHuntElapsedSec = 0;
          if (!d.spawnParkTargets(false, { keepParkCenter: d.state.mode === 'indoor' })) {
            return;
          }
        }
      } else {
        d.state.emptyHuntElapsedSec = 0;
      }
    } else {
      d.state.emptyHuntElapsedSec = 0;
    }
    const audioReady = !d.get_audioCtx() || d.get_audioCtx().state === 'running';
    const gpsReady = d.isGpsReady();
    if (d.state.mode === 'gps' && gpsReady !== d.state.lastDisplayedReady) {
      d.state.lastDisplayedReady = gpsReady;
      d.updateGpsStatusUI();
    }
    if (d.state.mode === 'gps' && d.state.running && !gpsReady) {
      d.silenceDirectionalAudioForGpsLoss();
      if (d.state.gpsOrigin && !d.state.gpsUnreliableAnnounced) {
        d.state.gpsUnreliableAnnounced = true;
        d.speakSystem(d.t().msgGpsUnreliableStop, true);
      }
    } else if (d.state.mode === 'gps' && d.state.running && gpsReady && d.state.gpsUnreliableAnnounced && !d.state.gpsSignalLost) {
      d.state.gpsUnreliableAnnounced = false;
      d.updateContinuousSpeechDucking();
      if (!d.isBrowsingMenus()) {
        const myRecSeq = ++d.gpsRecoveryAnnounceSeq;
        const rem = d.getCurrentAdventureObjectiveReminder();
        const recMsg = typeof d.t().msgGpsRecoveredObjective === 'function' ? d.t().msgGpsRecoveredObjective(rem) : d.t().msgGpsRecovered;
        d.state.boundaryPriorityUntil = Math.max(d.state.boundaryPriorityUntil || 0, now + 2500);
        const hasRecordedRecoveryClip = Boolean(!d.chkSrMode.checked && d.chkSpeech.checked && d.get_audioCtx() && d.get_voiceBus() && d.EMBEDDED_AUDIO.tts && d.EMBEDDED_AUDIO.tts[`${d.state.lang}|sys|gps_recovered`]);
        const onRecoveredClipEnd = (hasRecordedRecoveryClip && rem) ? () => {
          if (myRecSeq !== d.gpsRecoveryAnnounceSeq || !d.state.running || d.state.mode !== 'gps' || !d.isGpsReady() || d.isBrowsingMenus() || d.state.activeRiddle || d.state.activeMovement || d.chkSrMode.checked) return;
          const liveRem = d.getCurrentAdventureObjectiveReminder();
          if (liveRem) d.speakSystem(liveRem, false, null, true);
        } : null;
        d.speakSystem(recMsg, true, ['gps_recovered'], false, onRecoveredClipEnd);
      }
    }
    const timersActive = d.state.running && audioReady && gpsReady && !d.state.activeRiddle && !d.state.activeMovement && d.state.tutorialStep === 0
      && !d.state.settingsOpen && !d.state.collectionOpen && !d.state.quickDrawerOpen && !d.state.levelBannerOpen && !d.state.callHomeActive && !portalEscortFull;

    // Per-level Respawn Protocol & Catch-Speed Timers (paused during riddles/modals/call-home)
    if (timersActive && !d.get_inBeckonSyncTick()) {
      for (let i = d.state.pendingRespawns.length - 1; i >= 0; i--) {
        d.state.pendingRespawns[i].remainingSec -= dtSec;
        if (d.state.pendingRespawns[i].remainingSec <= 0) {
          const item = d.state.pendingRespawns[i];
          const spawnedOk = d.spawnSingleCreature(item.avoidArchId, item.reason);
          if (spawnedOk) {
            d.state.pendingRespawns.splice(i, 1);
          } else {
            const nextRetry = (item.retryCount || 0) + 1;
            item.retryCount = nextRetry;
            item.remainingSec = Math.min(8, 1.5 * Math.pow(2, Math.min(nextRetry - 1, 2)));
            const activeLeft = d.state.targets.filter((tg) => !tg.found).length;
            if (nextRetry >= 3 && activeLeft === 0) {
              d.state.pendingRespawns = [];
              d.state.deferredPortalRespawn = null;
              d.state.emptyHuntElapsedSec = 0;
              if (d.state.mode === 'indoor') {
                d.enterIndoorNoValidPlacementRecovery({ clearUnfound: true, fallbackMsg: d.t().msgNoSafeSpawnRecover || d.t().msgNoSafeSpawn });
              } else {
                d.clearTargets();
                d.state.running = false;
                d.stopTickLoop();
                d.btnStart.classList.remove('warn');
                d.btnStart.classList.add('primary');
                d.btnAnnounce.disabled = true;
                d.setLabelWithIcon(d.btnStart, d.state.toneStyle === 'explorer' ? d.t().explorerStartBtn : d.t().start);
                d.syncSessionControlRow();
                d.renderUI(undefined, true);
                if (!d.isBrowsingMenus()) d.speakSystem(d.t().msgNoSafeSpawnRecover || d.t().msgNoSafeSpawn, true);
              }
              return;
            }
          }
        }
      }

      const rules = d.getActiveLevelRules();
      const nearestNow = d.getNearestUnfound();
      const canEscape = !rules.calmMode && (rules.latePolicy === 'escape' || rules.latePolicy === 'grace_then_escape');
      let escapedTarget = null;

      for (const tg of d.state.targets) {
        if (tg.found || tg.noTimeout) continue;
        const isFocusedOutdoors = d.state.mode !== 'gps' || !nearestNow || nearestNow.target === tg;
        tg.elapsedSec += isFocusedOutdoors ? dtSec : dtSec * 0.25;

        if (!rules.calmMode && nearestNow && nearestNow.target === tg && rules.latePolicy !== 'full') {
          const remSec = d.getTargetRemainingDeadlineSec(tg, rules);
          const totalLimit = (tg.timeLimitSec || 0) + (rules.latePolicy === 'grace_then_escape' ? (tg.graceSec || 0) : 0);
          if (!tg.warnedHalf && totalLimit > 0 && tg.elapsedSec >= totalLimit * 0.5) {
            tg.warnedHalf = true;
            if (!d.voice.isBusy() && now >= (d.state.boundaryPriorityUntil || 0)) d.playTimerTick(false);
          }
          if (!tg.warnedUrgent && remSec !== null && remSec <= 8 && remSec > 0) {
            tg.warnedUrgent = true;
            d.playTimerTick(true);
            if (d.chkAutoAnnounce.checked && !d.voice.isBusy() && now >= (d.state.accomplishmentHoldUntil || 0) && now >= (d.state.boundaryPriorityUntil || 0)) {
              d.speakSystem(d.t().msgHurry(tg.arch.names[d.state.lang], Math.ceil(remSec)), false, ['hurry']);
            }
          }
        }

        if (canEscape && !escapedTarget) {
          const remEscape = d.getTargetRemainingDeadlineSec(tg, rules);
          if (remEscape !== null && remEscape <= 0) {
            escapedTarget = tg;
          }
        }
      }

      if (escapedTarget) {
        d.handleCreatureEscape(escapedTarget, rules);
      }
    }

    // Move creatures gently while keeping spread-protocol separation (delegated to engine/audio-world.js)
    if (d.state.running && gpsReady && !d.state.activeRiddle && !d.state.activeMovement && !d.state.callHomeActive && wanderSpeed > 0) {
      const activeTargets = d.state.targets.filter((x) => !x.found);
      const protocol = d.getSpreadProtocol(activeR, Math.max(2, activeTargets.length));
      const useRoomBound = d.isIndoorRoomActive();
      d.AudioWorld.stepTargetsWandering(activeTargets, {
        isIndoor: d.state.mode === 'indoor',
        osmActive: Boolean(d.state.mode !== 'indoor' && d.state.osm && d.state.osm.active && d.state.osm.mode !== 'off'),
        osm: (d.state.mode !== 'indoor' && d.state.osm && d.state.osm.active && d.state.osm.mode !== 'off') ? d.state.osm : null,
        dtSec,
        wanderSpeed,
        repelRadius: protocol.repelRadius,
        maxParkR: d.state.mode === 'indoor' ? protocol.maxFromCenter : maxParkR,
        homeCenter: d.state.parkCenter,
        indoorRoom: useRoomBound ? d.state.indoorRoom : null,
        useCustomBound: d.state.mode === 'gps' && d.state.outdoorAreaMode === 'custom' && d.hasActiveCustomZone(),
        customPoly: d.hasActiveCustomZone() ? d.state.customZone.localPoly : null,
        useLinearBound: d.state.mode === 'gps' && d.state.outdoorAreaMode === 'linear' && d.hasActiveLinearRoute(),
        linearLine: d.hasActiveLinearRoute() ? d.state.linearRoute.localLine : null,
        useCircleBound: d.state.mode === 'indoor'
          ? !useRoomBound
          : d.isOutdoorCircularRadiusActive(),
        safeSpots: d.state.mode === 'gps' ? [] : d.state.safeSpots,
        rand: d.rand,
        isPointSafe: d.isPointSafe
      });
      if (d.state.mode === 'indoor' && activeTargets.some((tg) => !d.isPointInsideIndoorPlacementBounds(tg.x, tg.y) || !d.isPointSafe(tg.x, tg.y, true))) {
        d.reconcileIndoorTargetsAfterConfigChange();
      }
    }

    const nearest = d.getNearestUnfound();
    const capR = d.captureRadius();
    const audioRangeM = d.state.mode === 'indoor' ? activeR : Math.max(15, d.getOutdoorSpawnRange().maxM);
    const farThresh = Math.max(capR + 1.5, Math.round(audioRangeM * 0.58));
    const closeThresh = Math.max(capR + (d.state.mode === 'indoor' ? 0.8 : 3), Math.round(audioRangeM * 0.28));
    const facingNearest = nearest && Math.abs(d.relativeAngleDeg(nearest.dx, nearest.dy, d.state.player.heading)) <= 25;
    const linearPassDist = Math.max(25, d.getOutdoorSpawnRange().maxM * 1.4);

    // SAF-001: Evaluate outdoor boundary safety BEFORE target auto-announcements so boundary warnings take priority on the same tick.
    if (d.state.mode !== 'indoor' && d.state.running && gpsReady && !d.state.activeRiddle && !d.isBrowsingMenus()) {
      boundaryOutThisTick = _evaluateAndAnnounceBoundary(d, now, activeR);
    }

    const activeUnfoundCount = d.state.targets.reduce((n, x) => n + (x && !x.found ? 1 : 0), 0);
    for (const tg of d.state.targets) {
      if (tg.found) continue;
      if (!tg.panner && d.get_audioCtx()) tg.panner = new d.HeadShadowPanner(d.get_audioCtx(), d.get_sfxBus(), d.get_reverbBus());

      let dx = tg.x - d.state.player.x;
      let dy = tg.y - d.state.player.y;
      let dist = Math.hypot(dx, dy);
      let relDeg = d.relativeAngleDeg(dx, dy, d.state.player.heading);

      // In Linear / Trail Mode, debounced behind-player hop (delegated to engine/audio-world.js)
      if (d.AudioWorld.evaluateBehindPlayerHop(tg, {
        enabled: d.state.running && gpsReady && d.state.mode === 'gps' && d.state.outdoorAreaMode === 'linear' && d.state.tutorialStep === 0 && !d.state.activeRiddle && !d.state.activeMovement && !d.state.callHomeActive,
        dist,
        relDeg,
        linearPassDist,
        nowMs: now
      })) {
        const others = d.state.targets.filter((o) => !o.found && o !== tg);
        const nextPos = d.pickOutdoorPosition({ x: d.state.player.x, y: d.state.player.y }, others);
        if (nextPos) {
          const nextDx = nextPos.x - d.state.player.x;
          const nextDy = nextPos.y - d.state.player.y;
          const nextRel = d.relativeAngleDeg(nextDx, nextDy, d.state.player.heading);
          const movedDist = Math.hypot(nextPos.x - tg.x, nextPos.y - tg.y);
          if (Math.abs(nextRel) <= 125 && movedDist >= 3) {
            tg.x = nextPos.x;
            tg.y = nextPos.y;
            tg.announcedFar = false;
            tg.announcedClose = false;
            tg.announcedNear = false;
            tg.lastAutoAnnounceAt = now;
            dx = nextDx;
            dy = nextDy;
            dist = Math.hypot(dx, dy);
            relDeg = nextRel;
            if (tg.panner && d.get_audioCtx()) {
              tg.panner.update(dist, relDeg, audioRangeM, d.chkHeadShadow.checked, d.state.mode === 'indoor');
              d.playRespawnChime(tg.panner.input);
            }
            d.recordDiag('respawn', `linear-hop ${tg.arch.id} dist=${dist.toFixed(1)}m`);
            d.addLog(d.t().msgLinearAutoAhead(tg.arch.names[d.state.lang]));
          }
        }
      } else if (d.state.running && gpsReady && d.state.mode === 'gps' && d.state.outdoorAreaMode === 'area' && d.state.tutorialStep === 0 && !d.state.activeRiddle && !d.state.activeMovement && !d.state.callHomeActive) {
        // In Outdoor Area Mode, relocate stranded creatures into the player's current spawn ring if they drift far away
        const areaHopDist = Math.max(45, d.getOutdoorSpawnRange().maxM * 1.5);
        if (dist > areaHopDist) {
          if (!tg._areaFarSince) tg._areaFarSince = now;
          if (now - tg._areaFarSince >= 4000) {
            tg._areaFarSince = 0;
            const others = d.state.targets.filter((o) => !o.found && o !== tg);
            const nextPos = d.pickOutdoorPosition({ x: d.state.player.x, y: d.state.player.y }, others);
            if (nextPos) {
              const nextDx = nextPos.x - d.state.player.x;
              const nextDy = nextPos.y - d.state.player.y;
              tg.x = nextPos.x;
              tg.y = nextPos.y;
              tg.announcedFar = false;
              tg.announcedClose = false;
              tg.announcedNear = false;
              tg.lastAutoAnnounceAt = now;
              dx = nextDx;
              dy = nextDy;
              dist = Math.hypot(dx, dy);
              relDeg = d.relativeAngleDeg(dx, dy, d.state.player.heading);
              if (tg.panner && d.get_audioCtx()) {
                tg.panner.update(dist, relDeg, audioRangeM, d.chkHeadShadow.checked, d.state.mode === 'indoor');
                d.playRespawnChime(tg.panner.input);
              }
              d.recordDiag('respawn', `area-hop ${tg.arch.id} newDist=${dist.toFixed(1)}m`);
              d.addLog(d.t().msgLinearAutoAhead(tg.arch.names[d.state.lang]));
            }
          }
        } else {
          tg._areaFarSince = 0;
        }
      }

      if (tg.panner) tg.panner.update(dist, relDeg, audioRangeM, d.chkHeadShadow.checked, d.state.mode === 'indoor');

      // Reset arrival announcement if player walked far away (supports dropped waypoints)
      if (tg.announcedNear && dist > capR + (d.state.mode === 'indoor' ? 1.5 : 4)) {
        tg.announcedNear = false;
      }
      // Subtle distance-reactive "almost there!" 3D sparkle when nearing catch range
      if (tg.playedNearChirp && dist > capR * 2.2) {
        tg.playedNearChirp = false;
      } else if (d.state.running && gpsReady && !d.state.activeRiddle && !d.state.activeMovement && !d.state.callHomeActive && (d.state.tutorialStep === 0 || d.state.tutorialStep === 3) && tg.panner && d.get_audioCtx() && dist <= capR * 1.45 && dist > capR && !tg.playedNearChirp) {
        tg.playedNearChirp = true;
        d.playNearExcitementChirp(tg.panner.input, d.isVoiceSpeaking() ? 0.25 : 1.0);
      }

      const sfxBufForInterval = d.getCreatureSfxBuffer(tg.arch);
      const minClipIntervalMs = (sfxBufForInterval && Number.isFinite(sfxBufForInterval.duration) && sfxBufForInterval.duration > 0)
        ? Math.round(sfxBufForInterval.duration * 1000) + 250
        : 0;
      const dynamicInterval = Math.max(
        d.AudioWorld.computeDynamicCallInterval(tg.arch.intervalMs, dist, audioRangeM, d.state.mode === 'indoor'),
        minClipIntervalMs
      );
      const sinceAnyCallMs = now - (d.state.lastAnyCreatureCallAt || 0);
      const callStaggerReady = activeUnfoundCount < 3 || sinceAnyCallMs >= 850 || (now - tg.lastPlayedAt >= dynamicInterval + 1400);

      if (d.state.running && gpsReady && !d.state.activeRiddle && !d.state.activeMovement && !d.state.callHomeActive && d.get_audioCtx() && now - tg.lastPlayedAt >= dynamicInterval && callStaggerReady) {
        if (d.get_audioCtx().state !== 'running') {
          if ((d.get_audioCtx().state === 'interrupted' || d.get_audioCtx().state === 'closed') && d._audioDirector.isResumeRejected() && !d.isBrowsingMenus()) {
            d.showAudioRecoveryBanner();
          } else {
            d.safeResumeAudioContext(false);
          }
        } else if (!d.get_sfxLoadInFlight()) {
          tg.lastPlayedAt = now;
          d.state.lastAnyCreatureCallAt = now;
          const duckGain = d.AudioWorld.computeTargetDuckGain({
            isIndoor: d.state.mode === 'indoor',
            focusDuckEnabled: d.chkFocusDuck.checked,
            facingNearest,
            isNearest: nearest && nearest.target === tg,
            portalEscortFull,
            voiceSpeaking: d.isVoiceSpeaking()
          });
          d.playCreatureSfx(tg, duckGain);
        }
      }

      const isNearestTarget = Boolean(nearest && nearest.target === tg);
      const boundaryPriorityActive = now < (d.state.boundaryPriorityUntil || 0);
      const accomplishmentHoldActive = now < (d.state.accomplishmentHoldUntil || 0);
      const srAutoBusy = Boolean(d.chkSrMode && d.chkSrMode.checked && now < (d.state.srBusyUntilMs || 0));
      if (!d.get_inBeckonSyncTick() && !boundaryOutThisTick && isNearestTarget && d.state.running && gpsReady && d.state.activeTab === 'play' && !d.state.quickDrawerOpen && !d.state.activeRiddle && !d.state.activeMovement && !d.state.callHomeActive && !portalEscortFull && !boundaryPriorityActive && !accomplishmentHoldActive && !d.voice.isBusy() && !srAutoBusy && d.state.tutorialStep === 0 && d.chkAutoAnnounce.checked) {
        const name = tg.arch.names[d.state.lang];
        const dirText = d.directionPhrase(relDeg);
        const dirKey = d.directionSysKey(relDeg);
        const distText = d.distancePhrase(dist);
        const distKey = d.distanceSysKey(dist);
        const sinceLastAnnounceMs = now - (tg.lastAutoAnnounceAt || 0);
        const gpsMode = d.state.mode === 'gps';
        const liveCueOpts = {
          shouldAbort: () => Boolean(tg.found || !d.state.running || d.state.activeRiddle || d.state.activeMovement || d.state.callHomeActive),
          resolveKey: (idx, origKey) => {
            if (idx !== 1 && idx !== 2) return origKey;
            const ldx = tg.x - d.state.player.x;
            const ldy = tg.y - d.state.player.y;
            if (idx === 1) return d.directionSysKey(d.relativeAngleDeg(ldx, ldy, d.state.player.heading));
            return d.distanceSysKey(Math.hypot(ldx, ldy));
          }
        };
        if (dist <= capR && !tg.announcedNear && (sinceLastAnnounceMs >= (gpsMode ? 1800 : 1200) || dist <= capR * 0.75)) {
          tg.announcedNear = true;
          tg.lastAutoAnnounceAt = now;
          d.haptic([25, 40, 25]);
          d.speakSystem(d.t().msgNearPrompt(name), true, ['near']);
        } else if (dist <= closeThresh && dist > capR && !tg.announcedClose && sinceLastAnnounceMs >= (gpsMode ? 2500 : 1500)) {
          tg.announcedClose = true;
          tg.lastAutoAnnounceAt = now;
          d.speakSystem(d.t().msgDistClose(name, dirText, distText), false, [`name_${tg.arch.id}`, dirKey, distKey], false, null, liveCueOpts);
        } else if (dist <= farThresh && dist > closeThresh && !tg.announcedFar && sinceLastAnnounceMs >= (gpsMode ? 2500 : 1500)) {
          tg.announcedFar = true;
          tg.lastAutoAnnounceAt = now;
          d.speakSystem(d.t().msgDistFar(name, dirText, distText), false, [`name_${tg.arch.id}`, dirKey, distKey], false, null, liveCueOpts);
        }
      }
    }

    // Home-base audio anchor + Call-Home Beacon + Play-boundary safety cue
    if (d.state.running && gpsReady && !d.state.activeRiddle && !d.state.activeMovement && d.get_audioCtx()) {
      const hdx = d.state.parkCenter.x - d.state.player.x;
      const hdy = d.state.parkCenter.y - d.state.player.y;
      const homeDist = Math.hypot(hdx, hdy);
      const homeRel = d.relativeAngleDeg(hdx, hdy, d.state.player.heading);

      if (d.get_homePanner()) d.get_homePanner().update(homeDist, homeRel, activeR, d.chkHeadShadow.checked, d.state.mode === 'indoor');
      const homeBeaconDuck = d.isVoiceSpeaking() ? 0.22 : 1.0;

      if (d.state.callHomeActive && d.get_homePanner()) {
        if (now - d.state.lastCallHomePulseAt > 1250) {
          d.state.lastCallHomePulseAt = now;
          d.state.lastPortalBeaconDuck = homeBeaconDuck;
          d.playCallHomeBeacon(d.get_homePanner().input, homeBeaconDuck);
        }
      } else if (d.isHomePortalActive() && d.state.carriedCreatures.length > 0 && d.get_homePanner() && homeDist > 0.35 && now >= (d.state.portalBeaconHoldUntil || 0)) {
        if (now - d.state.lastPortalBeaconAt > 1650) {
          d.state.lastPortalBeaconAt = now;
          d.state.lastPortalBeaconDuck = homeBeaconDuck;
          d.playFairytalePortalBeacon(d.get_homePanner().input, homeBeaconDuck);
        }
      } else if (d.chkHomeAnchor.checked && d.get_homePanner() && homeDist > 2.5) {
        if (now - d.state.lastHomePulseAt > 1900) {
          d.state.lastHomePulseAt = now;
          d.playHomeBrookPulse(d.get_homePanner().input, homeBeaconDuck);
        }
      }

      // Optional gentle ambient meadow breeze (off by default, ducks cleanly during speech)
      if (d.chkAmbientBreeze && d.chkAmbientBreeze.checked && now - (d.state.lastAmbientBreezeAt || 0) >= 3400) {
        d.state.lastAmbientBreezeAt = now;
        d.playAmbientBreezePulse(homeBeaconDuck);
      }

      // Fairytale Portal arrival detection, boundary warnings, and linear trail guidance pause while browsing menus or when GPS is unreliable
      if (!d.isBrowsingMenus() && gpsReady) {
        if (d.isHomePortalActive() && d.state.carriedCreatures.length > 0 && !(d.state.mode === 'gps' && d.state.gpsRecoveryAwaitingFollowup)) {
          const pRad = d.portalRadiusM();
          const anyFromOutside = d.state.carriedCreatures.some((c) => (c.caughtDistFromHome || 0) > pRad * 0.85);
          if (homeDist <= pRad && anyFromOutside) {
            d.deliverCarriedToPortal({ silentFocus: true });
          } else if (homeDist <= pRad * 1.45 && homeDist > pRad && !d.state.portalAnnouncedNear && anyFromOutside && !d.voice.isBusy() && now >= (d.state.boundaryPriorityUntil || 0) && now >= (d.state.accomplishmentHoldUntil || 0)) {
            d.state.portalAnnouncedNear = true;
            d.haptic([25, 35, 25]);
            d.playPortalVoice('near', d.t().msgPortalNear, d.t().explorerMsgNear, null, true);
          }
        }

        // Recorded Linear Trail O&M guidance (delegated to engine/gps-navigator.js)
        if (d.state.mode === 'gps' && d.state.outdoorAreaMode === 'linear' && d.hasActiveLinearRoute() && d.state.tutorialStep === 0 && !d.state.linearRoute.recording && !d.state.callHomeActive) {
          const lr = d.state.linearRoute;
          const guide = d.GpsNav.evaluateLinearTrailGuidance({
            playerX: d.state.player.x,
            playerY: d.state.player.y,
            playerHeading: d.state.player.heading,
            localLine: lr.localLine,
            turnVertices: lr.turnVertices,
            lastEndpointReached: lr.lastEndpointReached,
            leftStartEnough: lr.leftStartEnough,
            announcedTurnKeys: lr.announcedTurnKeys,
            nowMs: now,
            lastBoundaryWarnAt: d.state.lastBoundaryWarnAt,
            lastEndAnnouncedAt: lr.lastEndAnnouncedAt,
            lastTurnCueAt: lr.lastTurnCueAt,
            voiceSpeaking: d.isVoiceSpeaking()
          });
          lr.leftStartEnough = guide.leftStartEnough;
          if (guide.offTrail) {
            d.playBoundaryRustle();
            d.haptic([40, 60, 40]);
            const dispatched = d.speakSystem(d.t().msgLinearOffTrail(Math.round(guide.offTrail.distM), d.directionPhrase(guide.offTrail.backRelDeg)), true, ['off_trail', d.directionSysKey(guide.offTrail.backRelDeg)]);
            if (dispatched !== false) d.state.lastBoundaryWarnAt = now;
          } else if (guide.endpointReached) {
            d.playLinearEndChime();
            d.haptic([35, 50, 35]);
            const dispatched = d.speakSystem(d.t().msgLinearEndReached(lr.activeRoute.name), true, ['route_end']);
            if (dispatched !== false) {
              lr.lastEndpointReached = guide.endpointReached;
              lr.lastEndAnnouncedAt = now;
              lr.announcedTurnKeys = {};
            }
          } else if (guide.upcomingTurn && now >= (d.state.accomplishmentHoldUntil || 0) && now >= (d.state.boundaryPriorityUntil || 0)) {
            if (!lr.announcedTurnKeys) lr.announcedTurnKeys = {};
            lr.announcedTurnKeys[guide.upcomingTurn.tKey] = true;
            lr.lastTurnCueAt = now;
            d.playLinearTurnAheadChime(guide.upcomingTurn.isRight);
            d.haptic(25);
            d.speakSystem(d.t().msgLinearTurnAhead(guide.upcomingTurn.isRight), false, [guide.upcomingTurn.isRight ? 'turn_right_ahead' : 'turn_left_ahead']);
          }
        }
      }
    }

    // Tutorial automatic step progression (never strands player if they walk straight up to the creature!)
    if (d.state.running && gpsReady && !(d.state.mode === 'gps' && d.state.gpsRecoveryAwaitingFollowup) && !d.isBrowsingMenus() && nearest && d.state.tutorialStep > 0) {
      const absRel = Math.abs(d.relativeAngleDeg(nearest.dx, nearest.dy, d.state.player.heading));
      if (nearest.dist <= capR && d.state.tutorialStep < 4) {
        d.clearPendingTutorialAction();
        d.setTutorialStep(4);
      } else if (d.state.tutorialStep === 1 && absRel <= 28) {
        d.playAlignmentChime();
        d.setTutorialStep(2);
      } else if (d.state.tutorialStep === 2 && d.state.tutorialStartDist > 0 && nearest.dist <= d.state.tutorialStartDist - 0.75) {
        d.clearPendingTutorialAction();
        d.setTutorialStep(3);
      }
    }

    // Named character first-discovery reaction (low priority: never interrupts active speech, riddles, or movement)
    if (d.state.running && gpsReady && !d.isBrowsingMenus() && d.state.tutorialStep === 0 && nearest && nearest.dist > capR + 0.5 && nearest.dist <= 3.5 && !nearest.target._discReacted && !d.isPortalDeliveryPending() && !d.state.activeRiddle && !d.state.activeMovement) {
      if (d.playCharacterReaction(nearest.target.arch.id, 'discovery', { target: nearest.target })) {
        nearest.target._discReacted = true;
      }
    }

    const alignDest = d.getActiveNavigationDestination();
    if (d.state.running && gpsReady && audioReady && !d.state.activeRiddle && !d.state.activeMovement && d.chkFocusSparkle.checked && alignDest && alignDest.dist > alignDest.captureR) {
      const absRel = Math.abs(d.relativeAngleDeg(alignDest.dx, alignDest.dy, d.state.player.heading));
      if (absRel <= 15 && now - d.state.lastAlignChimeAt > 2600 && !d.voice.isBusy() && now >= (d.state.boundaryPriorityUntil || 0)) {
        d.state.lastAlignChimeAt = now;
        d.playAlignmentChime();
      }
    }

    if (d.state.activeTab === 'play' && !d.state.quickDrawerOpen) {
      d.renderUI(nearest, false);
    }
    if (d.state.running && d.state.headsetMode !== 'off') d.updateMediaMetadata(false);
  }

function _updateIndoorSensorStatus(d, force = false) {
    const el = d.$('indoorSensorStatus');
    if (!el) return;
    const now = d.nowPerf();
    // Never live-mutate #indoorSensorStatus from background sensors while Quick Settings or Settings is open
    // (even when paused and even if Screen Reader Mode is unchecked, to keep VoiceOver / TalkBack focus rock-solid).
    if (!force && (d.isBrowsingMenus() || now - d.get_lastSensorStatusAt() < 400)) return;
    d.set_lastSensorStatusAt(now);
    const L = d.t();
    const h = Math.round(d.normalizeDeg(d.state.player.heading));
    const c = d.cardinalFromDeg(h);
    const steps = (typeof d.get_indoorPdr() !== 'undefined' && d.get_indoorPdr()) ? d.get_indoorPdr().steps : 0;
    const src = d.state.indoorFallbackControls
      ? (L.sensorSrcFallback || 'Fallback')
      : (d.state.indoorHeadingMode === 'gyro' || !d.state.hasOrientationHeading
        ? (L.sensorSrcGyro || '3D Gyro')
        : (L.sensorSrcCompass || 'Compass'));
    const rawAud = d.get_audioCtx() ? d.get_audioCtx().state : 'idle';
    const audMap = {
      running: L.audioStateRunning || 'running',
      suspended: L.audioStateSuspended || 'suspended',
      interrupted: L.audioStateInterrupted || 'interrupted',
      idle: L.audioStateIdle || 'idle'
    };
    const aud = audMap[rawAud] || rawAud;
    if (typeof L.sensorStatusLine === 'function') {
      d.setTextIfChanged(el, L.sensorStatusLine(h, c, steps, src, aud));
    }
  }

  class PlayTickController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createPlayTickController: deps object is required');
      }
      this.deps = deps;
    }

    getRemainingIndoorClearanceM() { return _getRemainingIndoorClearanceM(this.deps); }
    evaluateAndAnnounceBoundary(now, activeR) { return _evaluateAndAnnounceBoundary(this.deps, now, activeR); }
    tick() { return _tick(this.deps); }
    updateIndoorSensorStatus(force = false) { return _updateIndoorSensorStatus(this.deps, force); }

    reset() {}
    dispose() { this.reset(); }
  }

  function createPlayTickController(deps) {
    return new PlayTickController(deps);
  }

  const api = { createPlayTickController, PlayTickController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.PlayTick = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

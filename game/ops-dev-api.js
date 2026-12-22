/**
 * @module game/ops-dev-api
 * Development-only deterministic simulation and state-inspection bridge (window.__SOUNDSEEKERS_DEV__).
 *
 * Extracted in Assignment 8D Wave 5C (ADR-001 flat two-tier UMD layout).
 * Uses _d as the injected deps parameter and ListenerRegistry for symmetric dispose().
 */
(function (root) {
  'use strict';

  function _install(_d) {
  if (_d.DEV_SIM_ENABLED && typeof window !== 'undefined') {
    const metersToGps = (x, y, origin) => _d.metersOffsetToLatLon(x, y, origin || _d.state.gpsOrigin || _d.OSM_PRESETS.klambratun);
    const resolveTarget = (indexOrId = 0) => {
      if (typeof indexOrId === 'number') return _d.state.targets[indexOrId] || null;
      return _d.state.targets.find((tg) => tg.uid === indexOrId || tg.arch.id === indexOrId) || null;
    };
    const advanceClock = (ms, stepMs = 65) => {
      if (!_d.get_devSim().clockOverride) {
        _d.get_devSim().clockOverride = true;
        _d.get_devSim().perfMs = _d.state.lastTickAt || performance.now();
        _d.get_devSim().epochMs = Date.now();
      }
      let rem = Math.max(0, Number(ms) || 0);
      const step = Math.max(5, Number(stepMs) || 65);
      while (rem > 0) {
        const dt = Math.min(step, rem);
        _d.get_devSim().perfMs += dt;
        _d.get_devSim().epochMs += dt;
        rem -= dt;
        const due = Array.from(_d.get_devSim().timers.entries())
          .filter(([, item]) => item.dueAt <= _d.get_devSim().perfMs)
          .sort((a, b) => a[1].dueAt - b[1].dueAt);
        for (const [id, item] of due) {
          if (!_d.get_devSim().timers.has(id)) continue;
          _d.get_devSim().timers.delete(id);
          item.fn();
        }
        _d.tick();
      }
      _d.renderUI(undefined, true);
      return _d.get_devSim().perfMs;
    };

    window.__SOUNDSEEKERS_DEV__ = {
      setSeed: _d.setSeededRng,
      clearSeed: _d.clearSeededRng,
      advanceTime: advanceClock,
      subscribeEvents: (fn) => (typeof _d.subscribeEvents === 'function' ? _d.subscribeEvents(fn) : () => {}),
      getLevelConfig: (lvl) => _d.getLevelConfig(lvl),
      getLevelForScore: (s) => _d.getLevelForScore(s),
      getState: () => ({
        nowEpochMs: _d.get_devSim().clockOverride ? _d.get_devSim().epochMs : Date.now(),
        lang: _d.state.lang,
        mode: _d.state.mode,
        running: _d.state.running,
        tickLoopActive: Boolean(_d.get_tickTimer()),
        activeTab: _d.state.activeTab,
        onboardingDone: _d.state.onboardingDone,
        cviFocus: _d.state.cviFocus,
        toneStyle: _d.state.toneStyle,
        radarPeekActive: _d.state.radarPeekActive,
        displayMode: _d.state.displayMode,
        showComputerControls: _d.state.showComputerControls,
        difficulty: _d.state.difficulty,
        level: _d.state.level,
        score: _d.state.score,
        starTokens: _d.state.starTokens || 0,
        starCrowns: Math.floor((_d.state.starTokens || 0) / 3),
        startPromptOpen: Boolean(_d.startPromptCard && !_d.startPromptCard.classList.contains('hidden')),
        introHunt: _d.state.introHunt ? { ..._d.state.introHunt } : { active: false, completed: false, creatureId: 'cricket' },
        introHuntCompleted: Boolean(_d.state.introHuntCompleted),
        introAwaitingChoice: Boolean(_d.state.introAwaitingChoice),
        indoorTrackingConfidence: _d.state.indoorTrackingConfidence || 'reliable',
        positionRecoveryOpen: Boolean(_d.positionRecoveryBanner && !_d.positionRecoveryBanner.classList.contains('hidden')),
        audioRecoveryOpen: Boolean(_d.state.audioRecoveryOpen),
        introNextActionOpen: Boolean(_d.introNextActionCard && !_d.introNextActionCard.classList.contains('hidden')),
        streak: _d.state.streak,
        catchesTotal: _d.state.catchesTotal,
        roundEscapes: _d.state.roundEscapes,
        roundHints: _d.state.roundHints,
        roundAttempts: _d.state.roundAttempts,
        playRadiusM: _d.state.playRadiusM,
        indoorPlayMode: _d.state.indoorPlayMode,
        indoorRoom: { ..._d.state.indoorRoom },
        outdoorAreaMode: _d.state.outdoorAreaMode,
        hasPlayedIndoorBefore: !!_d.state.hasPlayedIndoorBefore,
        savedIndoorRoom: _d.hasActiveIndoorRoom()
          ? { name: _d.state.indoorRoom.name || '', widthM: _d.state.indoorRoom.widthM, lengthM: _d.state.indoorRoom.lengthM }
          : null,
        hasPlayedOutdoorBefore: !!_d.state.hasPlayedOutdoorBefore,
        activeCustomZoneId: _d.state.customZone ? _d.state.customZone.activeZoneId : null,
        activeLinearRouteId: _d.state.linearRoute ? _d.state.linearRoute.activeRouteId : null,
        linearTurnAngleDeg: _d.state.linearRoute ? _d.state.linearRoute.turnAngleDeg : 25,
        outdoorSpawnMinM: _d.state.outdoorSpawnMinM,
        outdoorSpawnMaxM: _d.state.outdoorSpawnMaxM,
        walkGoalCount: _d.state.walkGoalCount,
        walkGoalProgress: _d.state.walkGoalProgress,
        indoorRadiusM: _d.state.indoorRadiusM,
        indoorCatchRadiusM: _d.state.indoorCatchRadiusM,
        jumpLureM: _d.state.jumpLureM,
        strideM: _d.state.strideM,
        strideProfile: _d.state.strideProfile,
        personalStrideM: Number.isFinite(_d.state.personalStrideM) ? _d.state.personalStrideM : null,
        personalSwingRef: Number.isFinite(_d.state.personalSwingRef) ? _d.state.personalSwingRef : null,
        personalStrideSource: _d.state.personalStrideSource || null,
        strideActiveSource: _d.state.strideActiveSource || 'age_default',
        adaptiveStride: _d.state.adaptiveStride,
        indoorSteps: _d.get_indoorPdr().steps,
        indoorJumps: _d.get_indoorPdr().jumps,
        lastStrideM: _d.get_indoorPdr().lastStrideM,
        activeRadiusM: _d.activePlayRadiusM(),
        captureRadiusM: _d.captureRadius(),
        riddlesActive: _d.isRiddlesActive(),
        movementChallengesEnabled: _d.state.movementChallengesEnabled,
        movementChallengesActive: _d.isMovementChallengesActive(),
        homePortalActive: _d.isHomePortalActive(),
        homePortalOverride: _d.state.homePortalOverride,
        portalCarryCap: _d.getPortalCarryCapacity(),
        portalDeliveredTotal: _d.state.portalDeliveredTotal,
        ttsBufferCount: _d.voice.getTtsBufferCount(),
        carriedCreatures: _d.state.carriedCreatures.map((c) => ({ ...c })),
        omEfficiencyCount: _d.state.om.efficiencies.length,
        omLastNavigationType: _d.state.om.events.length ? _d.state.om.events[_d.state.om.events.length - 1].navigationType : null,
        activeMovement: _d.state.activeMovement ? {
          creatureId: _d.state.activeMovement.target.arch.id,
          id: _d.state.activeMovement.challenge.id,
          tier: _d.state.activeMovement.challenge.tier,
          action: _d.state.activeMovement.challenge.action,
          targetCount: _d.state.activeMovement.challenge.targetCount,
          calmSafe: _d.state.activeMovement.challenge.calmSafe,
          progress: _d.state.activeMovement.progress,
          hintsUsed: _d.state.activeMovement.hintsUsed,
          autoRemindersUsed: _d.state.activeMovement.autoRemindersUsed || 0,
          wrongAttempts: _d.state.activeMovement.wrongAttempts || 0,
          maxHints: _d.state.activeMovement.maxHints
        } : null,
        tutorialStep: _d.state.tutorialStep,
        tutorialPendingAction: _d.state.tutorialPendingAction,
        callHomeActive: _d.state.callHomeActive,
        indoorFallbackControls: _d.state.indoorFallbackControls,
        gpsSignalLost: _d.state.gpsSignalLost,
        gpsAccuracy: _d.state.gpsAccuracy,
        gpsOrigin: _d.state.gpsOrigin ? { ..._d.state.gpsOrigin } : null,
        permissions: { ..._d.state.permissions },
        player: { ..._d.state.player },
        parkCenter: { ..._d.state.parkCenter },
        safeSpots: _d.state.safeSpots.map((s) => ({ ...s })),
        customZone: {
          phase: _d.state.customZone.phase,
          draftCount: _d.state.customZone.draftCorners.length,
          announcedLoopClose: !!_d.state.customZone.announcedLoopClose,
          activeZoneId: _d.state.customZone.activeZoneId,
          activeZone: _d.state.customZone.activeZone ? { ..._d.state.customZone.activeZone } : null,
          localPoly: _d.state.customZone.localPoly.map((p) => ({ ...p })),
          metrics: _d.state.customZone.metrics ? { ..._d.state.customZone.metrics } : null
        },
        linearRoute: {
          recording: !!_d.state.linearRoute.recording,
          turnAngleDeg: _d.state.linearRoute.turnAngleDeg,
          draftCount: _d.state.linearRoute.draftPoints.length,
          draftPoints: _d.state.linearRoute.draftPoints.map((p) => ({ ...p })),
          activeRouteId: _d.state.linearRoute.activeRouteId,
          activeRoute: _d.state.linearRoute.activeRoute ? { ..._d.state.linearRoute.activeRoute } : null,
          localLine: _d.state.linearRoute.localLine.map((p) => ({ ...p })),
          lastEndpointReached: _d.state.linearRoute.lastEndpointReached
        },
        lastShareUrl: _d.state.lastShareUrl,
        recordingActive: _d.isOutdoorRecordingActive(),
        osm: { active: _d.state.osm.active, mode: _d.state.osm.mode, avoidStairs: _d.state.osm.avoidStairs, statusKey: _d.state.osm.statusKey, isOfflinePack: !!_d.state.osm.isOfflinePack, preset: _d.state.osm.preset, counts: { ..._d.state.osm.counts } },
        pendingRespawns: _d.state.pendingRespawns.map((r) => ({ ...r })),
        activeRiddle: _d.state.activeRiddle ? {
          creatureId: _d.state.activeRiddle.target.arch.id,
          key: _d.state.activeRiddle.riddle.key,
          isSoundMatch: !!_d.state.activeRiddle.riddle.isSoundMatch,
          q: _d.state.activeRiddle.riddle.q,
          choices: _d.state.activeRiddle.riddle.choices.slice(),
          correct: _d.state.activeRiddle.riddle.correct,
          selectedIdx: _d.state.activeRiddle.selectedIdx
        } : null,
        targets: _d.state.targets.map((tg, idx) => {
          const dx = tg.x - _d.state.player.x;
          const dy = tg.y - _d.state.player.y;
          return {
            idx,
            uid: tg.uid,
            id: tg.arch.id,
            name: tg.arch.names[_d.state.lang],
            x: tg.x,
            y: tg.y,
            found: tg.found,
            dist: Math.hypot(dx, dy),
            relDeg: _d.relativeAngleDeg(dx, dy, _d.state.player.heading),
            elapsedSec: tg.elapsedSec,
            timeLimitSec: tg.timeLimitSec,
            wrongTries: tg.wrongTries,
            lastPlayedAt: tg.lastPlayedAt
          };
        }),
        lastCallHomePulseAt: _d.state.lastCallHomePulseAt,
        sfxBusGain: _d.get_sfxBus() && _d.get_sfxBus().gain ? _d.get_sfxBus().gain.value : null,
        lastSpokenText: _d.get_devSim().lastSpokenText
      }),
      setPlayer: ({ x, y, heading } = {}) => {
        const prevX = _d.state.player.x;
        const prevY = _d.state.player.y;
        if (typeof x === 'number' && Number.isFinite(x)) _d.state.player.x = x;
        if (typeof y === 'number' && Number.isFinite(y)) _d.state.player.y = y;
        if (typeof heading === 'number' && Number.isFinite(heading)) {
          _d.state.player.heading = _d.normalizeDeg(heading);
          _d.get_indoorPdr().headingDeg = _d.state.player.heading;
          if (typeof _d.get_indoorPdr().syncHeadingReference === 'function') _d.get_indoorPdr().syncHeadingReference();
        }
        if (_d.state.player.x !== prevX || _d.state.player.y !== prevY) {
          _d.recordPlayerMovement(prevX, prevY, _d.state.player.x, _d.state.player.y);
        }
        if (_d.state.mode === 'indoor' && _d.get_indoorTracker()) {
          _d.get_indoorTracker().updateLiveReference(_d.captureCurrentIndoorReference());
        }
        if (_d.state.mode === 'gps' && _d.state.gpsOrigin && !_d.state.gpsSignalLost) {
          _d.state.lastGpsTrustedObsAt = _d.nowPerf();
          _d.state.lastGpsAnyObsAt = _d.state.lastGpsTrustedObsAt;
        }
        _d.tick();
        _d.renderUI(undefined, true);
        return { ..._d.state.player };
      },
      turn: (deltaDeg) => {
        _d.state.player.heading = _d.normalizeDeg(_d.state.player.heading + (Number(deltaDeg) || 0));
        _d.get_indoorPdr().headingDeg = _d.state.player.heading;
        if (typeof _d.get_indoorPdr().syncHeadingReference === 'function') _d.get_indoorPdr().syncHeadingReference();
        _d.tick();
        _d.renderUI(undefined, true);
        return _d.state.player.heading;
      },
      walkTowardCreature: (indexOrId = 0, stepM = 1.0, alignHeading = true) => {
        const tg = resolveTarget(indexOrId);
        if (!tg) return null;
        const dx = tg.x - _d.state.player.x;
        const dy = tg.y - _d.state.player.y;
        const dist = Math.hypot(dx, dy);
        if (alignHeading && dist > 1e-6) {
          _d.state.player.heading = _d.normalizeDeg((Math.atan2(dx, dy) * 180) / Math.PI);
        }
        const move = Math.min(dist, Math.max(0, Number(stepM) || 0));
        const prevX = _d.state.player.x;
        const prevY = _d.state.player.y;
        if (dist > 1e-6) {
          _d.state.player.x += (dx / dist) * move;
          _d.state.player.y += (dy / dist) * move;
          _d.recordPlayerMovement(prevX, prevY, _d.state.player.x, _d.state.player.y);
        }
        _d.tick();
        _d.renderUI(undefined, true);
        return Math.hypot(tg.x - _d.state.player.x, tg.y - _d.state.player.y);
      },
      walkAwayFromCreature: (indexOrId = 0, stepM = 1.0) => {
        const tg = resolveTarget(indexOrId);
        if (!tg) return null;
        const dx = _d.state.player.x - tg.x;
        const dy = _d.state.player.y - tg.y;
        const dist = Math.hypot(dx, dy);
        const nx = dist > 1e-6 ? dx / dist : Math.sin((_d.state.player.heading * Math.PI) / 180);
        const ny = dist > 1e-6 ? dy / dist : Math.cos((_d.state.player.heading * Math.PI) / 180);
        const prevX = _d.state.player.x;
        const prevY = _d.state.player.y;
        _d.state.player.x += nx * (Number(stepM) || 0);
        _d.state.player.y += ny * (Number(stepM) || 0);
        _d.recordPlayerMovement(prevX, prevY, _d.state.player.x, _d.state.player.y);
        _d.tick();
        _d.renderUI(undefined, true);
        return Math.hypot(tg.x - _d.state.player.x, tg.y - _d.state.player.y);
      },
      setCreatures: (specs = []) => {
        _d.clearTargets();
        const rules = _d.getActiveLevelRules();
        specs.forEach((sp, i) => {
          const arch = _d.CREATURES.find((c) => c.id === sp.id) || _d.CREATURES[i % _d.CREATURES.length];
          _d.state.targets.push(_d.createTarget(arch, Number(sp.x) || 0, Number(sp.y) || 0, rules, {
            uid: sp.uid || `sim-${arch.id}-${i}`,
            noTimeout: sp.noTimeout !== undefined ? !!sp.noTimeout : false,
            moveAngle: sp.moveAngle,
            lastPlayedAt: sp.lastPlayedAt
          }));
        });
        _d.tick();
        _d.renderUI(undefined, true);
        return _d.state.targets.length;
      },
      moveCreature: (indexOrId, { x, y } = {}) => {
        const tg = resolveTarget(indexOrId);
        if (!tg) return false;
        if (typeof x === 'number' && Number.isFinite(x)) tg.x = x;
        if (typeof y === 'number' && Number.isFinite(y)) tg.y = y;
        _d.tick();
        _d.renderUI(undefined, true);
        return true;
      },
      spawnEncounter: ({ creatureId = 'cricket', distM = 5, bearingRelDeg = 0, noTimeout = true } = {}) => {
        if (_d.state.mode === 'gps' && !_d.state.gpsOrigin) {
          _d.state.gpsOrigin = { lat: 64.1466, lon: -21.9426 };
          _d.state.gpsAccuracy = 5;
          _d.state.lastGpsTrustedObsAt = _d.nowPerf();
          _d.state.lastGpsAnyObsAt = _d.state.lastGpsTrustedObsAt;
        }
        _d.clearTargets();
        const arch = _d.CREATURES.find((c) => c.id === creatureId) || _d.CREATURES[0];
        const absRad = (_d.normalizeDeg(_d.state.player.heading + bearingRelDeg) * Math.PI) / 180;
        const x = _d.state.player.x + Math.sin(absRad) * distM;
        const y = _d.state.player.y + Math.cos(absRad) * distM;
        _d.state.targets.push(_d.createTarget(arch, x, y, _d.getActiveLevelRules(), {
          uid: `enc-${arch.id}-${_d.nowEpoch()}`,
          noTimeout: !!noTimeout,
          lastPlayedAt: _d.nowPerf() - 5000
        }));
        _d.tick();
        _d.renderUI(undefined, true);
        return { x, y };
      },
      gps: {
        start: () => _d.enableGpsMode(),
        emitFix: ({ lat, lon, accuracy = 8, timestamp = undefined } = {}) => {
          if (typeof _d.get_devSim().geoWatchSuccess === 'function') {
            const payload = { coords: { latitude: lat, longitude: lon, accuracy } };
            if (timestamp !== undefined) payload.timestamp = timestamp;
            _d.get_devSim().geoWatchSuccess(payload);
            return true;
          }
          return false;
        },
        emitLocalMeters: ({ x = 0, y = 0, accuracy = 8, origin = null } = {}) => {
          const g = metersToGps(x, y, origin);
          if (typeof _d.get_devSim().geoWatchSuccess === 'function') {
            _d.get_devSim().geoWatchSuccess({ coords: { latitude: g.lat, longitude: g.lon, accuracy } });
            return true;
          }
          return false;
        },
        emitNoisyFix: ({ x = 0, y = 0, jitterM = 2.0, accuracy = 12 } = {}) => {
          const ang = _d.rand() * Math.PI * 2;
          const r = _d.rand() * jitterM;
          const g = metersToGps(x + Math.sin(ang) * r, y + Math.cos(ang) * r);
          if (typeof _d.get_devSim().geoWatchSuccess === 'function') {
            _d.get_devSim().geoWatchSuccess({ coords: { latitude: g.lat, longitude: g.lon, accuracy } });
            return true;
          }
          return false;
        },
        walkRoute: (waypoints = [], stepM = 2.0, accuracy = 6) => {
          if (!Array.isArray(waypoints) || !waypoints.length) return 0;
          let fixes = 0;
          let curX = _d.state.player.x;
          let curY = _d.state.player.y;
          for (const wp of waypoints) {
            const tx = Number(wp.x) || 0;
            const ty = Number(wp.y) || 0;
            const segDist = Math.hypot(tx - curX, ty - curY);
            const steps = Math.max(1, Math.ceil(segDist / Math.max(0.5, stepM)));
            for (let s = 1; s <= steps; s++) {
              const nx = curX + ((tx - curX) * s) / steps;
              const ny = curY + ((ty - curY) * s) / steps;
              const g = metersToGps(nx, ny);
              if (typeof _d.get_devSim().geoWatchSuccess === 'function') {
                _d.get_devSim().geoWatchSuccess({ coords: { latitude: g.lat, longitude: g.lon, accuracy } });
                fixes++;
              }
              advanceClock(500, 100);
            }
            curX = tx;
            curY = ty;
          }
          return fixes;
        },
        loseSignal: (code = 2, message = 'GPS signal lost') => {
          if (typeof _d.get_devSim().geoWatchError === 'function') {
            _d.get_devSim().geoWatchError({ code, message });
            return true;
          }
          return false;
        },
        recover: async ({ x = 0, y = 0, accuracy = 6 } = {}) => {
          _d.get_devSim().permissions.geolocation = 'granted';
          if (_d.state.mode !== 'gps' || !_d.get_devSim().geoWatchSuccess) {
            await _d.enableGpsMode();
          }
          const g = metersToGps(x, y);
          if (typeof _d.get_devSim().geoWatchSuccess === 'function') {
            _d.get_devSim().geoWatchSuccess({ coords: { latitude: g.lat, longitude: g.lon, accuracy } });
            return true;
          }
          return false;
        }
      },
      sensors: {
        setPolarity: (sign = null) => {
          _d.get_devSim().polaritySign = (sign === -1 || sign === 1) ? sign : undefined;
        },
        setCompass: (deg, { absolute = true, jitterDeg = 0, ios = false } = {}) => {
          const noisy = _d.normalizeDeg((Number(deg) || 0) + (jitterDeg ? (_d.rand() - 0.5) * 2 * jitterDeg : 0));
          if (ios) {
            _d.handleOrientation({ type: 'deviceorientation', webkitCompassHeading: noisy, _forceSimGyro: true });
          } else {
            _d.handleOrientation({
              type: absolute ? 'deviceorientationabsolute' : 'deviceorientation',
              absolute: !!absolute,
              alpha: _d.normalizeDeg(360 - noisy),
              _forceSimGyro: true
            });
          }
          _d.tick();
          return _d.state.player.heading;
        },
        setGyro: (headingClockDeg, { jitterDeg = 0 } = {}) => {
          const noisy = _d.normalizeDeg((Number(headingClockDeg) || 0) + (jitterDeg ? (_d.rand() - 0.5) * 2 * jitterDeg : 0));
          _d.handleOrientation({ type: 'deviceorientation', absolute: false, alpha: _d.normalizeDeg(360 - noisy), _forceSimGyro: true });
          _d.tick();
          return _d.state.player.heading;
        },
        walkIndoorSteps: (count = 1, { intervalMs = 520, vertAmp = 2.4, hz = 60, iosPolarity = false } = {}) => {
          if (!_d.get_devSim().clockOverride) {
            _d.get_devSim().clockOverride = true;
            _d.get_devSim().perfMs = _d.state.lastTickAt || performance.now();
            _d.get_devSim().epochMs = Date.now();
          }
          const prevPol = _d.get_devSim().polaritySign;
          if (iosPolarity) _d.get_devSim().polaritySign = -1;
          const pol = _d.detectGravityPolaritySign();
          const dtMs = 1000 / hz;
          const feedRest = (durMs) => {
            const nRest = Math.max(1, Math.round(durMs / dtMs));
            for (let r = 0; r < nRest; r++) {
              _d.get_devSim().perfMs += dtMs;
              _d.get_devSim().epochMs += dtMs;
              _d.handleDeviceMotionEvent({
                accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 * pol },
                acceleration: { x: 0, y: 0, z: 0 }
              });
            }
          };
          if (!_d.get_indoorPdr().bpInitialized) feedRest(220);
          const n = Math.max(0, Math.floor(Number(count) || 0));
          for (let s = 0; s < n; s++) {
            const samplesPerStep = Math.max(8, Math.round(intervalMs / dtMs));
            for (let k = 0; k < samplesPerStep; k++) {
              _d.get_devSim().perfMs += dtMs;
              _d.get_devSim().epochMs += dtMs;
              const phase = (k / samplesPerStep) * 2 * Math.PI;
              const vertWave = -0.85 * vertAmp * Math.cos(phase) + 0.30 * vertAmp * Math.sin(2 * phase);
              const swayX = 0.25 * vertAmp * Math.sin(phase * 0.5);
              _d.handleDeviceMotionEvent({
                accelerationIncludingGravity: { x: swayX * pol, y: 0, z: (9.81 + vertWave) * pol },
                acceleration: { x: swayX, y: 0, z: vertWave }
              });
            }
          }
          feedRest(200);
          _d.get_devSim().polaritySign = prevPol;
          _d.renderUI(undefined, true);
          return { ..._d.state.player };
        },
        turnGyro3D: (deltaDeg = 45, { durationMs = 500, upright80 = false, wobbleAmp = 0, hz = 60 } = {}) => {
          if (!_d.get_devSim().clockOverride) {
            _d.get_devSim().clockOverride = true;
            _d.get_devSim().perfMs = _d.state.lastTickAt || performance.now();
            _d.get_devSim().epochMs = Date.now();
          }
          const pol = _d.detectGravityPolaritySign();
          const pitchRad = ((upright80 ? 80 : 15) * Math.PI) / 180;
          const uy = Math.sin(pitchRad);
          const uz = Math.cos(pitchRad);
          const dtMs = 1000 / hz;
          const samples = Math.max(6, Math.round(durationMs / dtMs));
          const settleN = Math.round(220 / dtMs);
          _d.get_indoorPdr().mahony.reset();
          for (let r = 0; r < settleN; r++) {
            _d.get_devSim().perfMs += dtMs;
            _d.get_devSim().epochMs += dtMs;
            _d.handleDeviceMotionEvent({
              accelerationIncludingGravity: { x: 0, y: 9.81 * uy * pol, z: 9.81 * uz * pol },
              acceleration: { x: 0, y: 0, z: 0 },
              rotationRate: { alpha: 0, beta: 0, gamma: 0 }
            });
          }
          const yawRateDegPerSec = (deltaDeg / (samples * dtMs)) * 1000;
          for (let k = 0; k < samples; k++) {
            _d.get_devSim().perfMs += dtMs;
            _d.get_devSim().epochMs += dtMs;
            const wob = wobbleAmp * Math.sin((k / samples) * 4 * Math.PI);
            _d.handleDeviceMotionEvent({
              accelerationIncludingGravity: {
                x: 0.4 * wob * pol,
                y: (9.81 + wob) * uy * pol,
                z: (9.81 + wob) * uz * pol
              },
              acceleration: { x: 0.4 * wob, y: wob * uy, z: wob * uz },
              rotationRate: {
                alpha: -yawRateDegPerSec * uz,
                beta: 0,
                gamma: -yawRateDegPerSec * uy
              }
            });
          }
          for (let r = 0; r < 10; r++) {
            _d.get_devSim().perfMs += dtMs;
            _d.get_devSim().epochMs += dtMs;
            _d.handleDeviceMotionEvent({
              accelerationIncludingGravity: { x: 0, y: 9.81 * uy * pol, z: 9.81 * uz * pol },
              acceleration: { x: 0, y: 0, z: 0 },
              rotationRate: { alpha: 0, beta: 0, gamma: 0 }
            });
          }
          _d.renderUI(undefined, true);
          return _d.state.player.heading;
        },
        tapScreen: ({ hz = 60 } = {}) => {
          if (!_d.get_devSim().clockOverride) {
            _d.get_devSim().clockOverride = true;
            _d.get_devSim().perfMs = _d.state.lastTickAt || performance.now();
            _d.get_devSim().epochMs = Date.now();
          }
          const pol = _d.detectGravityPolaritySign();
          const dtMs = 1000 / hz;
          const spikes = [0, 0, -0.55, +1.35, -0.35, 0, 0, 0];
          for (const sp of spikes) {
            _d.get_devSim().perfMs += dtMs;
            _d.get_devSim().epochMs += dtMs;
            _d.handleDeviceMotionEvent({
              accelerationIncludingGravity: { x: 0, y: 0, z: (9.81 + sp) * pol },
              acceleration: { x: 0, y: 0, z: sp }
            });
          }
          for (let r = 0; r < 12; r++) {
            _d.get_devSim().perfMs += dtMs;
            _d.get_devSim().epochMs += dtMs;
            _d.handleDeviceMotionEvent({
              accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 * pol },
              acceleration: { x: 0, y: 0, z: 0 }
            });
          }
          _d.renderUI(undefined, true);
          return _d.get_indoorPdr().steps;
        },
        jump: ({ hz = 60 } = {}) => {
          if (!_d.get_devSim().clockOverride) {
            _d.get_devSim().clockOverride = true;
            _d.get_devSim().perfMs = _d.state.lastTickAt || performance.now();
            _d.get_devSim().epochMs = Date.now();
          }
          const pol = _d.detectGravityPolaritySign();
          const dtMs = 1000 / hz;
          for (let r = 0; r < 12; r++) {
            _d.get_devSim().perfMs += dtMs;
            _d.get_devSim().epochMs += dtMs;
            _d.handleDeviceMotionEvent({
              accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 * pol },
              acceleration: { x: 0, y: 0, z: 0 }
            });
          }
          for (let i = 0; i < 6; i++) {
            _d.get_devSim().perfMs += dtMs;
            _d.get_devSim().epochMs += dtMs;
            _d.handleDeviceMotionEvent({
              accelerationIncludingGravity: { x: 0, y: 0, z: 13.2 * pol },
              acceleration: { x: 0, y: 0, z: 13.2 - 9.81 }
            });
          }
          for (let i = 0; i < 11; i++) {
            _d.get_devSim().perfMs += dtMs;
            _d.get_devSim().epochMs += dtMs;
            _d.handleDeviceMotionEvent({
              accelerationIncludingGravity: { x: 0, y: 0, z: 1.4 * pol },
              acceleration: { x: 0, y: 0, z: 1.4 - 9.81 }
            });
          }
          const post = [18.5, 19.2, 14.0, 8.8, 11.1, 10.9, 9.81, 9.81];
          for (const mag of post) {
            _d.get_devSim().perfMs += dtMs;
            _d.get_devSim().epochMs += dtMs;
            _d.handleDeviceMotionEvent({
              accelerationIncludingGravity: { x: 0, y: 0, z: mag * pol },
              acceleration: { x: 0, y: 0, z: mag - 9.81 }
            });
          }
          for (let r = 0; r < 24; r++) {
            _d.get_devSim().perfMs += dtMs;
            _d.get_devSim().epochMs += dtMs;
            _d.handleDeviceMotionEvent({
              accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 * pol },
              acceleration: { x: 0, y: 0, z: 0 }
            });
          }
          _d.renderUI(undefined, true);
          return { jumps: _d.get_indoorPdr().jumps, steps: _d.get_indoorPdr().steps };
        },
        shakePhone: () => {
          const lastShakeRef = Math.max(_d.state.lastShakeAt || 0, _d.get_indoorPdr().lastShakeMs || 0);
          if (!_d.get_devSim().clockOverride) {
            _d.get_devSim().clockOverride = true;
            _d.get_devSim().perfMs = Math.max(2500, _d.state.lastTickAt || performance.now(), (_d.get_indoorPdr().lastSampleMs || 0) + 50);
            _d.get_devSim().epochMs = Date.now();
          } else if (_d.get_devSim().perfMs - lastShakeRef <= 1850) {
            _d.get_devSim().perfMs = lastShakeRef + 1900;
          }
          if (Number.isFinite(_d.get_indoorPdr().lastSampleMs) && _d.get_devSim().perfMs <= _d.get_indoorPdr().lastSampleMs) {
            _d.get_devSim().perfMs = _d.get_indoorPdr().lastSampleMs + 50;
          }
          const pol = _d.detectGravityPolaritySign();
          _d.handleDeviceMotionEvent({ accelerationIncludingGravity: { x: 16 * pol, y: 0, z: 9.81 * pol }, acceleration: { x: 15.5, y: 0, z: 0 } });
          _d.get_devSim().perfMs += 160;
          _d.get_devSim().epochMs += 160;
          _d.handleDeviceMotionEvent({ accelerationIncludingGravity: { x: -16 * pol, y: 0, z: 9.81 * pol }, acceleration: { x: -15.5, y: 0, z: 0 } });
          _d.renderUI(undefined, true);
        },
        setUnavailable: (flag = true) => {
          _d.get_devSim().sensorsUnavailable = !!flag;
        }
      },
      permissions: {
        set: ({ geolocation, orientation, motion } = {}) => {
          if (geolocation !== undefined) _d.get_devSim().permissions.geolocation = geolocation;
          if (orientation !== undefined) _d.get_devSim().permissions.orientation = orientation;
          if (motion !== undefined) _d.get_devSim().permissions.motion = motion;
          return { ..._d.get_devSim().permissions };
        }
      },
      world: {
        loadMockOsm: async (overpassData, origin = null) => {
          _d.get_devSim().mockOsmPayload = overpassData;
          return _d.fetchOsmMapForOrigin(origin);
        },
        setNetworkMode: (mode = 'online') => {
          _d.get_devSim().networkMode = mode;
        },
        isPointSafe: (x, y, forSpawn = true) => _d.isPointSafe(x, y, forSpawn),
        getGpsReadiness: (opts) => _d.getGpsReadinessState(opts)
      },
      lifecycle: {
        setHidden: (hidden) => {
          try {
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => !!hidden });
            Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
          } catch (_) { void _; /* expected optional API / best-effort teardown */ }
          document.dispatchEvent(new Event('visibilitychange'));
        },
        interruptAudio: async () => {
          const ctx = _d.get_audioCtx();
          if (!ctx) return 'uninitialized';
          if (typeof ctx._setSimState === 'function') {
            ctx._setSimState('interrupted');
            if (typeof ctx.dispatchEvent === 'function') {
              try { ctx.dispatchEvent(new Event('statechange')); } catch (_) { void _; }
            }
            return ctx.state;
          }
          if (typeof ctx.suspend === 'function') {
            const waitStateChange = (ctx.state === 'running' && typeof ctx.addEventListener === 'function')
              ? new Promise((resolve) => {
                  let settled = false;
                  const done = () => {
                    if (settled) return;
                    settled = true;
                    try { ctx.removeEventListener('statechange', onChange); } catch (_) { void _; }
                    clearTimeout(tid);
                    resolve();
                  };
                  const onChange = () => { if (ctx.state !== 'running') done(); };
                  const tid = setTimeout(done, 1000);
                  ctx.addEventListener('statechange', onChange);
                })
              : null;
            try { await ctx.suspend(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
            if (waitStateChange && ctx.state === 'running') await waitStateChange;
          }
          return ctx.state;
        },
        resumeAudio: async () => {
          await _d.ensureAudioRunning(true);
          _d.recoverForegroundSession();
          return _d.get_audioCtx() ? _d.get_audioCtx().state : 'uninitialized';
        }
      },
      audio: {
        computeDistanceCues: (distM, radiusM, indoor) => _d.computeDistanceCues(distM, radiusM, indoor),
        distanceSysKey: (distM) => _d.distanceSysKey(distM),
        inspect: () => ({
          ctxState: _d.get_audioCtx() ? _d.get_audioCtx().state : 'uninitialized',
          masterVolume: _d.get_masterGain() ? _d.get_masterGain().gain.value : parseFloat(_d.volSlider.value),
          sfxBusGain: _d.get_sfxBus() && _d.get_sfxBus().gain ? _d.get_sfxBus().gain.value : null,
          reverbBusGain: _d.get_reverbBus() && _d.get_reverbBus().gain ? _d.get_reverbBus().gain.value : null,
          isVoiceSpeaking: _d.isVoiceSpeaking(),
          lastSpokenText: _d.get_devSim().lastSpokenText,
          srLiveText: _d.srLive ? _d.srLive.textContent : '',
          sfxLoadedIds: Object.keys(_d.sfxBuffers),
          lastPortalBeaconDuck: _d.state.lastPortalBeaconDuck ?? 1.0,
          homePanner: _d.get_homePanner() ? {
            distGain: _d.get_homePanner().distGain.gain.value,
            wetGain: _d.get_homePanner().wetSend ? _d.get_homePanner().wetSend.gain.value : 0,
            pinnaHz: _d.get_homePanner().pinnaLPF.frequency.value,
            leftGain: _d.get_homePanner().leftGain.gain.value,
            rightGain: _d.get_homePanner().rightGain.gain.value,
            leftDelay: _d.get_homePanner().leftDelay.delayTime.value,
            rightDelay: _d.get_homePanner().rightDelay.delayTime.value,
            leftShadowHz: _d.get_homePanner().leftShadow.frequency.value,
            rightShadowHz: _d.get_homePanner().rightShadow.frequency.value
          } : null,
          targets: _d.state.targets.map((tg) => {
            const dx = tg.x - _d.state.player.x;
            const dy = tg.y - _d.state.player.y;
            const dist = Math.hypot(dx, dy);
            const relDeg = _d.relativeAngleDeg(dx, dy, _d.state.player.heading);
            const p = tg.panner;
            return {
              id: tg.arch.id,
              found: tg.found,
              dist,
              relDeg,
              lastDuckGain: tg.lastDuckGain ?? 1.0,
              panner: p ? {
                distGain: p.distGain.gain.value,
                wetGain: p.wetSend ? p.wetSend.gain.value : 0,
                pinnaHz: p.pinnaLPF.frequency.value,
                leftGain: p.leftGain.gain.value,
                rightGain: p.rightGain.gain.value,
                leftDelay: p.leftDelay.delayTime.value,
                rightDelay: p.rightDelay.delayTime.value,
                leftShadowHz: p.leftShadow.frequency.value,
                rightShadowHz: p.rightShadow.frequency.value
              } : null
            };
          })
        }),
        setClipData: (kind, key, b64) => {
          if (!_d.EMBEDDED_AUDIO[kind]) _d.EMBEDDED_AUDIO[kind] = {};
          if (b64 === null || b64 === undefined) delete _d.EMBEDDED_AUDIO[kind][key];
          else _d.EMBEDDED_AUDIO[kind][key] = b64;
          if (kind === 'tts') _d.voice.deleteTtsBuffer(key);
          if (kind === 'sfx') { delete _d.sfxBuffers[key]; _d.set_sfxLoadPromise(null); }
        }
      },
      actions: {
        start: () => _d.setGameRunning(true, false),
        pause: () => _d.setGameRunning(false, false),
        hint: () => _d.announceNearest(),
        beckon: () => _d.beckonNearestCreature(),
        checkInHome: (resetHeading = false) => _d.recenterIndoorHome(false, resetHeading),
        interact: () => _d.interactWithNearest(),
        answerRiddle: (idx) => _d.submitRiddleAnswer(idx),
        startMovementChallenge: (forcedId = null) => {
          const nearest = _d.getNearestUnfound();
          return nearest ? _d.startMovementChallenge(nearest.target, forcedId) : false;
        },
        movementStep: () => _d.state.activeMovement ? _d.recordMovementAction(_d.state.activeMovement.challenge.action, true) : false,
        skipMovement: () => _d.skipMovementChallenge(),
        deliverPortal: () => _d.deliverCarriedToPortal({ manualCheckIn: true }),
        startTutorial: () => _d.startTutorial(),
        repeatTutorial: () => _d.repeatTutorialInstruction(),
        skipTutorial: () => _d.endTutorial(false),
        enableIndoor: (autoStart = true) => _d.enableIndoorMode(autoStart),
        enableSim: () => _d.enableSimMode(),
        enableGps: () => _d.enableGpsMode(),
        callHome: () => _d.toggleCallHome(),
        switchTab: (tab) => _d.switchTab(tab, false),
        headset: (gesture, source = 'media') => _d.handleHeadsetAction(gesture, source)
      },
      learning: {
        getState: () => ({
          open: _d.get_practiceState().open,
          view: _d.get_practiceState().view,
          active: _d.get_practiceState().active,
          exerciseId: _d.get_practiceState().exerciseId,
          difficulty: _d.get_practiceState().difficulty,
          phase: _d.get_practiceState().phase,
          paused: _d.get_practiceState().paused,
          attempts: _d.get_practiceState().attempts,
          completedAttempts: _d.get_practiceState().completedAttempts,
          audioReady: typeof _d.isPracticeAudioReady === 'function' ? _d.isPracticeAudioReady() : Boolean(_d.get_practiceState().audioReady),
          hintsUsed: _d.get_practiceState().hintsUsed,
          targetDirectionDeg: _d.get_practiceState().targetDirectionDeg,
          targetDistanceM: _d.get_practiceState().targetDistanceM,
          practiceHome: { ..._d.get_practiceState().practiceHome },
          practicePlayer: { ..._d.get_practiceState().practicePlayer },
          accumTurnDeg: _d.get_practiceState().accumTurnDeg,
          stepCount: _d.get_practiceState().stepCount,
          activeSources: _d.get_practiceState().activeAudioSources.length,
          activePanners: _d.get_practiceState().activePanners.length,
          scheduledTimers: _d.get_practiceState().scheduledTimers.length,
          soundHistory: _d.soundHistory.map((h) => h.lessonId),
          lastPreviewPanner: _d.get_practiceState().lastPreviewPanner,
          lastHomePanner: _d.get_practiceState().lastHomePanner,
          boundaryWarned: _d.get_practiceState().boundaryWarned,
          boundarySuspended: _d.get_practiceState().boundarySuspended,
          pausedFromHidden: _d.get_practiceState().pausedFromHidden,
          memoryReady: _d.get_practiceState().memoryReady,
          loopCycles: _d.get_practiceState().loopCycles,
          targetDirKey: _d.get_practiceState().targetDirKey,
          targetClock: _d.get_practiceState().targetClock,
          nearFarDists: _d.get_practiceState().nearFarDists.slice(),
          adventureStage: _d.get_practiceState().adventureStage,
          mvType: _d.get_practiceState().mvType,
          mvTargetDeg: _d.get_practiceState().mvTargetDeg
        }),
        getObjective: () => _d.getCurrentPracticeObjective(),
        getPlayedSounds: () => _d.get_practiceState().playedSoundLog.slice(),
        clearPlayedSounds: () => { _d.get_practiceState().playedSoundLog.length = 0; },
        openHub: () => _d.openLearningMenu(),
        openSounds: () => _d.openSoundLibrary(),
        playLesson: (id) => _d.playLearningSound(id),
        playCreaturePreview: (id, opts) => _d.playCreatureSpatialPreview(id, opts),
        startExercise: (id, diff, opts) => _d.startPracticeSession(id, diff, Object.assign({ skipReadiness: !(opts && opts.runReadinessCheck) }, opts || {})),
        nextAttempt: () => _d.startPracticeAttempt(),
        evaluateAttempt: (input) => _d.evaluatePracticeAttempt(input),
        triggerLoopTick: () => _d.playPracticeLoopSound(),
        pause: () => _d.pausePracticeSession(),
        resume: () => _d.resumePracticeSession(),
        exit: () => _d.exitPracticeSession(false),
        openWhatHeard: () => _d.openWhatDidIHear(),
        recordSound: (id) => _d.recordMeaningfulSound(id)
      },
      story: {
        getState: () => ({
          open: _d.get_storyState().open,
          sceneId: _d.get_storyState().sceneId,
          idx: _d.get_storyState().idx,
          eventId: _d.get_storyState().events[_d.get_storyState().idx] ? _d.get_storyState().events[_d.get_storyState().idx].eventId : null,
          totalEvents: _d.get_storyState().events.length,
          playing: _d.get_storyState().playing,
          paused: _d.get_storyState().paused,
          waitingChoice: _d.get_storyState().waitingChoice,
          missingAudio: _d.get_storyState().missingAudio,
          selectedBranchId: _d.get_storyState().selectedBranchId,
          sessionId: _d.get_storyState().sessionId,
          activeTimers: _d.get_storyState().timers.length,
          transcriptOpen: _d.get_storyState().transcriptOpen,
          lastPlayedClipId: _d.get_storyState().lastPlayedClipId,
          lastReactionKey: _d.get_storyState().lastReactionKey,
          completed: _d.get_storyState().completed
        }),
        buildSequence: (sceneId, firstCreature, branchId) => _d.buildStorySequence(sceneId, firstCreature, branchId),
        openScene: (sceneId, opts) => _d.openStoryScene(sceneId, opts),
        pause: () => _d.pauseStoryPlayer(),
        resume: () => _d.resumeStoryPlayer(),
        stepBack: () => _d.stepBackStoryPlayer(),
        restart: () => _d.restartStoryPlayer(),
        stepForward: () => _d.playStoryEventAt(_d.get_storyState().idx + 1),
        choose: (optionId) => _d.selectStoryChoice(optionId),
        retryMissing: () => _d.retryMissingStoryClip(),
        readMissingLine: () => _d.readMissingStoryLine(),
        continueMissing: () => _d.continueMissingStoryLine(),
        close: (opts) => _d.closeStoryPlayer(opts),
        playReaction: (creatureId, phase, opts) => _d.playCharacterReaction(creatureId, phase, opts),
        getReactionHistory: () => _d.get_devSim().reactionClipsPlayed.slice(),
        clearReactionHistory: () => { _d.get_devSim().reactionClipsPlayed.length = 0; },
        getMeadowCreatures: () => _d.getMeadowCreatures(_d.loadCollection(), _d.storage.loadStoryProgress(_d.state.ageProfile)).map((c) => c.id),
        getProgress: () => _d.storage.loadStoryProgress(_d.state.ageProfile),
        getMilestones: (ageProfile) => _d.storage.getStoryMilestones(ageProfile || _d.state.ageProfile),
        recordHomecoming: (ids, opts) => _d.storage.recordStoryHomecoming(ids, Object.assign({ ageProfile: _d.state.ageProfile }, opts || {})),
        setTempScene: (() => {
          const priorScenes = new Map();
          return (sceneId, sceneObj, clipsMap) => {
            if (!_d.StoryBank) return false;
            if (sceneObj === null) {
              if (priorScenes.has(sceneId)) {
                _d.StoryBank.scenes[sceneId] = priorScenes.get(sceneId);
                priorScenes.delete(sceneId);
              } else {
                delete _d.StoryBank.scenes[sceneId];
              }
            } else {
              if (!priorScenes.has(sceneId) && Object.prototype.hasOwnProperty.call(_d.StoryBank.scenes, sceneId)) {
                priorScenes.set(sceneId, _d.StoryBank.scenes[sceneId]);
              }
              _d.StoryBank.scenes[sceneId] = sceneObj;
              if (clipsMap) Object.assign(_d.StoryBank.clips, clipsMap);
            }
            _d.clearLastCollectionSig();
            _d.renderCollection();
            return true;
          };
        })()
      },
      privacy: {
        scrubReportCoords: (text) => _d.scrubReportCoords(text),
        sanitizeBugReportPayload: (payload) => _d.sanitizeBugReportPayload(payload)
      }
    };
  }
  }

  class OpsDevApiController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createOpsDevApiController: deps object is required');
      }
      this.deps = deps;
      this.bound = false;
      this.registry = deps.registry || null;
    }

    install() {
      if (this.bound) return this;
      this.bound = true;
      _install(this.deps);
      return this;
    }

    reset() {
      if (this.registry && typeof this.registry.dispose === 'function') {
        this.registry.dispose();
      }
      this.bound = false;
    }

    dispose() {
      this.reset();
    }
  }

  function createOpsDevApiController(deps) {
    return new OpsDevApiController(deps);
  }

  const api = { createOpsDevApiController, OpsDevApiController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.OpsDevApi = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

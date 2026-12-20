/**
 * @module game/play-sensors
 * iOS/Android motion & orientation permissions, tilt-compensated heading cache, orientation & devicemotion event routers.
 *
 * Extracted in Assignment 8D Wave 5B (ADR-001 flat two-tier UMD layout).
 * Uses _d as the injected deps parameter so local loop variables cannot shadow it.
 */
(function (root) {
  'use strict';

async function _requestMotionPermissions(_d) {
    // Skip redundant iOS permission awaits once granted in this session so user gestures stay synchronous for Web Audio
    if (
      !(_d.DEV_SIM_ENABLED && (_d.get_devSim().permissions.motion !== null || _d.get_devSim().permissions.orientation !== null)) &&
      _d.state.permissions.motion === 'granted' &&
      _d.state.permissions.orientation === 'granted'
    ) {
      return { orientation: 'granted', motion: 'granted' };
    }
    // Sequential iOS-safe permission flow: Motion & Orientation share a single iOS system dialog;
    // calling both concurrently in Promise.all can cause Safari to reject the second request.
    let motion = 'granted';
    let orientation = 'granted';

    if (_d.DEV_SIM_ENABLED && _d.get_devSim().permissions.motion !== null) {
      motion = _d.get_devSim().permissions.motion;
    } else if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      try {
        motion = (await DeviceMotionEvent.requestPermission()) || 'denied';
      } catch (_) {
        motion = 'denied';
      }
    } else if (typeof DeviceMotionEvent === 'undefined') {
      motion = 'unsupported';
    }

    if (_d.DEV_SIM_ENABLED && _d.get_devSim().permissions.orientation !== null) {
      orientation = _d.get_devSim().permissions.orientation;
    } else if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      if (motion === 'denied') {
        orientation = 'denied';
      } else {
        try {
          orientation = (await DeviceOrientationEvent.requestPermission()) || 'denied';
        } catch (_) {
          // If DeviceMotionEvent already succeeded, iOS has already granted the shared Motion & Orientation permission.
          orientation = motion === 'granted' ? 'granted' : 'denied';
        }
      }
    } else if (typeof DeviceOrientationEvent === 'undefined') {
      orientation = 'unsupported';
    }

    _d.state.permissions.orientation = orientation;
    _d.state.permissions.motion = motion;
    return { orientation, motion };
  }

function _attachIndoorOrientationListeners(_d) {
    // Always re-attach BOTH orientation and motion listeners after iOS permission grants so Safari starts streaming events.
    window.removeEventListener('deviceorientationabsolute', _d.handleOrientation, true);
    window.removeEventListener('deviceorientation', _d.handleOrientation, true);
    window.removeEventListener('devicemotion', _d.handleDeviceMotionEvent);
    window.addEventListener('deviceorientationabsolute', _d.handleOrientation, true);
    window.addEventListener('deviceorientation', _d.handleOrientation, true);
    if (typeof _d.handleDeviceMotionEvent === 'function') {
      window.removeEventListener('devicemotion', _d.handleDeviceMotionEvent);
      window.addEventListener('devicemotion', _d.handleDeviceMotionEvent);
    }
  }

function _isPracticeHeadingSession(_d) {
    return Boolean(typeof _d.get_practiceState() !== 'undefined' && _d.get_practiceState() && _d.get_practiceState().active);
  }

function _getActiveSessionHeading(_d) {
    if (_isPracticeHeadingSession(_d)) {
      return Number.isFinite(_d.get_practiceState().practicePlayer.heading) ? _d.get_practiceState().practicePlayer.heading : 0;
    }
    return Number.isFinite(_d.state.player.heading) ? _d.state.player.heading : 0;
  }

function _setActiveSessionHeading(_d, deg) {
    const norm = _d.normalizeDeg(deg);
    if (_isPracticeHeadingSession(_d)) {
      _d.get_practiceState().practicePlayer.heading = norm;
    } else {
      _d.state.player.heading = norm;
    }
    if (typeof _d.get_indoorPdr() !== 'undefined' && _d.get_indoorPdr()) _d.get_indoorPdr().headingDeg = norm;
    return norm;
  }

function _getCachedTiltHeading(_d, alpha, beta, gamma, screenAngle) {
    if (alpha === _d.get_lastTiltAlpha() && beta === _d.get_lastTiltBeta() && gamma === _d.get_lastTiltGamma() && screenAngle === _d.get_lastTiltScreen()) {
      return _d.get_lastTiltHeading();
    }
    const h = _d.PdrMotion.computeTiltCompensatedHeading(alpha, beta, gamma, screenAngle);
    _d.set_lastTiltAlpha(alpha);
    _d.set_lastTiltBeta(beta);
    _d.set_lastTiltGamma(gamma);
    _d.set_lastTiltScreen(screenAngle);
    _d.set_lastTiltHeading(h);
    return h;
  }

function _handleOrientation(_d, ev) {
    if (_d.DEV_SIM_ENABLED && _d.get_devSim().sensorsUnavailable) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const practiceActive = _isPracticeHeadingSession(_d);
    if (!practiceActive && _d.state.mode !== 'gps' && _d.state.mode !== 'indoor') return;
    if (practiceActive && (_d.get_practiceState().paused || _d.get_practiceState().boundarySuspended || _d.get_practiceState().phase === 'boundary_recovery' || _d.get_practiceState().phase === 'need_safe_origin' || _d.get_practiceState().phase === 'awaiting_permission' || _d.get_practiceState().phase === 'paused_after_permission' || _d.get_practiceState().phase === 'done')) {
      return;
    }

    const now = _d.nowPerf();
    const isAbsEvent = ev.type === 'deviceorientationabsolute' || ev.absolute === true;
    const screenAngle = (window.screen && window.screen.orientation && window.screen.orientation.angle) || window.orientation || 0;
    const hasWebkit = typeof ev.webkitCompassHeading === 'number' && Number.isFinite(ev.webkitCompassHeading);
    const hasAlpha = typeof ev.alpha === 'number' && Number.isFinite(ev.alpha);
    if (!hasWebkit && !hasAlpha) return;

    // Determine raw orientation heading, supporting seamless fallback from absolute to relative if absolute disappears.
    let rawHeading = null;
    const useIndoorFlow = practiceActive || _d.state.mode === 'indoor';
    if (hasWebkit) {
      _d.state.hasAbsoluteCompass = true;
      _d.state.relativeFallbackOffsetDeg = 0;
      _d.state.lastAbsoluteOrientationAt = now;
      rawHeading = ev.webkitCompassHeading;
    } else if (isAbsEvent) {
      _d.state.hasAbsoluteCompass = true;
      _d.state.relativeFallbackOffsetDeg = 0;
      _d.state.lastAbsoluteOrientationAt = now;
      rawHeading = (useIndoorFlow && _d.PdrMotion && typeof _d.PdrMotion.computeTiltCompensatedHeading === 'function')
        ? _getCachedTiltHeading(_d, ev.alpha, ev.beta, ev.gamma, screenAngle)
        : (360 - ev.alpha + screenAngle);
    } else {
      // Relative deviceorientation event
      const absTimedOut = Boolean(_d.state.hasAbsoluteCompass && _d.state.lastAbsoluteOrientationAt && (now - _d.state.lastAbsoluteOrientationAt > 2500));
      if (absTimedOut) {
        // Absolute stream disappeared: smoothly rebase origin so virtual heading stays continuous on relative fallback.
        const relNorm = _d.normalizeDeg(
          (useIndoorFlow && _d.PdrMotion && typeof _d.PdrMotion.computeTiltCompensatedHeading === 'function')
            ? _getCachedTiltHeading(_d, ev.alpha, ev.beta, ev.gamma, screenAngle)
            : (360 - ev.alpha + screenAngle)
        );
        const curH = _getActiveSessionHeading(_d);
        if (practiceActive) {
          _d.get_practiceState().orientOriginDeg = _d.normalizeDeg(relNorm - curH);
        } else if (_d.state.mode === 'indoor') {
          _d.state.indoorOriginDeg = _d.normalizeDeg(relNorm - curH);
        } else {
          _d.state.relativeFallbackOffsetDeg = _d.normalizeDeg(relNorm - curH - (_d.state.headingOffsetDeg || 0));
        }
        _d.state.hasAbsoluteCompass = false;
      }
      if (useIndoorFlow || !_d.state.hasAbsoluteCompass) {
        rawHeading = (useIndoorFlow && _d.PdrMotion && typeof _d.PdrMotion.computeTiltCompensatedHeading === 'function')
          ? _getCachedTiltHeading(_d, ev.alpha, ev.beta, ev.gamma, screenAngle)
          : (360 - ev.alpha + screenAngle);
      }
    }

    if (rawHeading === null) return;
    const normRaw = _d.normalizeDeg(rawHeading);
    if (useIndoorFlow) {
      _d.state.lastOrientationPacketAt = now;
    }
    const prevRaw = _d.state.lastRawCompassDeg;
    const prevAt = _d.state.lastOrientationAt || 0;

    // Compute how far raw orientation moved since our last gyro anchor to detect sensor disagreement.
    let orientDeltaFromGyro = 0;
    if (practiceActive) {
      if (_d.get_practiceState().lastGyroRawCompassDeg !== null && _d.get_practiceState().lastGyroRawCompassDeg !== undefined) {
        orientDeltaFromGyro = Math.abs(((normRaw - _d.get_practiceState().lastGyroRawCompassDeg + 540) % 360) - 180);
      }
    } else if (_d.state.lastGyroRawCompassDeg !== null && _d.state.lastGyroRawCompassDeg !== undefined) {
      orientDeltaFromGyro = Math.abs(((normRaw - _d.state.lastGyroRawCompassDeg + 540) % 360) - 180);
    }

    if (useIndoorFlow && (practiceActive || _d.state.indoorHeadingMode === 'gyro')) {
      const pdr = _d.get_indoorPdr() || null;
      const shouldFallback = !pdr || ev._forceSimGyro || pdr.shouldUseOrientationFallback({
        nowMs: now,
        orientDeltaDeg: orientDeltaFromGyro,
        gyroTimeoutMs: 2500
      });
      if (pdr && pdr.hasGyro && !shouldFallback) {
        // Gyro is healthy and driving heading: feed magnetometer innovation & stillness OLS to M3sw
        // without overwriting heading with raw magnetic interference.
        _d.state.lastRawCompassDeg = normRaw;
        if (typeof pdr.onOrientationFallback === 'function') {
          pdr.headingDeg = _getActiveSessionHeading(_d);
          pdr.onOrientationFallback(
            ev.alpha,
            hasWebkit ? ev.webkitCompassHeading : null,
            screenAngle,
            now,
            ev.beta,
            ev.gamma
          );
          if (pdr.hasGyro) {
            if (practiceActive) {
              _d.get_practiceState().practicePlayer.heading = pdr.headingDeg;
            } else {
              _d.state.player.heading = pdr.headingDeg;
            }
            if (practiceActive) {
              if (_d.get_practiceState().lastGyroRawCompassDeg === null || _d.get_practiceState().lastGyroRawCompassDeg === undefined) {
                _d.get_practiceState().lastGyroRawCompassDeg = normRaw;
              }
              _d.get_practiceState().lastValidHeadingAt = now;
              _d.get_practiceState().lastSensorPacketAt = now;
            } else if (_d.state.lastGyroRawCompassDeg === null || _d.state.lastGyroRawCompassDeg === undefined) {
              _d.state.lastGyroRawCompassDeg = normRaw;
            }
            return;
          }
          // Internal fallback occurred inside onOrientationFallback(): sync origin & process transition packet immediately.
          if (practiceActive) {
            _d.get_practiceState().orientOriginDeg = _d.normalizeDeg(normRaw - pdr.headingDeg);
            _d.get_practiceState().practicePlayer.heading = pdr.headingDeg;
            _d.get_practiceState().lastGyroRawCompassDeg = null;
          } else {
            _d.state.indoorOriginDeg = _d.normalizeDeg(normRaw - pdr.headingDeg);
            _d.state.player.heading = pdr.headingDeg;
            _d.state.lastGyroRawCompassDeg = null;
          }
          _d.state.hasOrientationHeading = true;
          _d.state.lastOrientationAt = now;
          return;
        }
        if (practiceActive) {
          if (_d.get_practiceState().lastGyroRawCompassDeg === null || _d.get_practiceState().lastGyroRawCompassDeg === undefined) {
            _d.get_practiceState().lastGyroRawCompassDeg = normRaw;
          }
          _d.get_practiceState().lastValidHeadingAt = now;
          _d.get_practiceState().lastSensorPacketAt = now;
        } else if (_d.state.lastGyroRawCompassDeg === null || _d.state.lastGyroRawCompassDeg === undefined) {
          _d.state.lastGyroRawCompassDeg = normRaw;
        }
        return;
      }
      if (pdr && pdr.hasGyro && shouldFallback) {
        // Switching from gyro to orientation: preserve the ACTIVE session's virtual heading (never stale main-game heading!).
        pdr.markFallbackToOrientation(now);
        const activeH = _getActiveSessionHeading(_d);
        if (practiceActive) {
          _d.get_practiceState().orientOriginDeg = _d.normalizeDeg(normRaw - activeH);
          _d.get_practiceState().lastGyroRawCompassDeg = null;
        } else {
          _d.state.indoorOriginDeg = _d.normalizeDeg(normRaw - activeH);
          _d.state.lastGyroRawCompassDeg = null;
        }
      }
    }

    _d.state.lastRawCompassDeg = normRaw;
    _d.state.hasOrientationHeading = true;
    _d.state.lastOrientationAt = now;

    if (prevRaw !== null && prevAt > 0 && now > prevAt && now - prevAt < 600) {
      const dHeading = Math.abs(((normRaw - prevRaw + 540) % 360) - 180);
      const turnRate = dHeading / Math.max(0.016, (now - prevAt) / 1000);
      const turnTargetPdr = (_d.state.mode === 'gps' && !practiceActive)
        ? (_d.get_outdoorPdr() || null)
        : (_d.get_indoorPdr() || null);
      if (turnTargetPdr && typeof turnTargetPdr.noteExternalTurnRate === 'function') {
        turnTargetPdr.noteExternalTurnRate(turnRate, now);
      }
    }

    if (practiceActive) {
      if (_d.get_practiceState().orientOriginDeg === null || _d.get_practiceState().orientOriginDeg === undefined) {
        _d.get_practiceState().orientOriginDeg = _d.normalizeDeg(normRaw - _getActiveSessionHeading(_d));
      }
      const relHeading = _d.normalizeDeg(normRaw - _d.get_practiceState().orientOriginDeg);
      const nextH = _d.smoothHeading(_d.get_practiceState().practicePlayer.heading, relHeading, ev._forceSimGyro ? 1.0 : 0.45);
      _setActiveSessionHeading(_d, nextH);
      _d.get_practiceState().lastValidHeadingAt = now;
      _d.get_practiceState().lastSensorPacketAt = now;
      _d.get_practiceState().sensorStatus = 'active';
      _d.updatePracticeSession({ headingDeg: nextH, sensorLive: true });
      return;
    }

    if (_d.state.mode === 'indoor') {
      if (_d.state.indoorOriginDeg === null) {
        _d.state.indoorOriginDeg = _d.normalizeDeg(normRaw - (Number.isFinite(_d.state.player.heading) ? _d.state.player.heading : 0));
      }
      const prevHeading = _d.state.player.heading;
      const relHeading = _d.normalizeDeg(normRaw - _d.state.indoorOriginDeg);
      _d.state.player.heading = _d.smoothHeading(_d.state.player.heading, relHeading, ev._forceSimGyro ? 1.0 : 0.45);
      if (typeof _d.get_indoorPdr() !== 'undefined' && _d.get_indoorPdr()) _d.get_indoorPdr().headingDeg = _d.state.player.heading;
      if (_d.state.running && _d.state.activeMovement && !_d.isBrowsingMenus()) _d.feedMovementHeading(_d.state.player.heading);
      const hDiff = Math.abs(((_d.state.player.heading - prevHeading + 540) % 360) - 180);
      if (_d.state.running && !_d.isBrowsingMenus() && hDiff >= 0.8) {
        if (ev._forceSimGyro || (now - (_d.state.lastHeadingTickAt || 0) >= 40 && now - (_d.state.lastTickAt || 0) >= 40)) {
          _d.state.lastHeadingTickAt = now;
          _d.tick();
        }
      }
    } else if (_d.state.headingMode === 'compass' || _d.state.headingMode === 'auto') {
      const effOffset = (_d.state.headingOffsetDeg || 0) + (_d.state.hasAbsoluteCompass ? 0 : (_d.state.relativeFallbackOffsetDeg || 0));
      const calibrated = _d.normalizeDeg(normRaw - effOffset);
      _d.state.player.heading = _d.smoothHeading(_d.state.player.heading, calibrated, 0.28);
      if (_d.state.running && _d.state.activeMovement && !_d.isBrowsingMenus()) _d.feedMovementHeading(_d.state.player.heading);
    }
  }

function _detectGravityPolaritySign(_d) {
    return _d.PdrMotion.detectGravityPolaritySign(
      typeof navigator !== 'undefined' ? navigator : null,
      _d.DEV_SIM_ENABLED ? _d.get_devSim().polaritySign : undefined
    );
  }


function _handleDeviceMotionEvent(_d, ev) {
    if (_d.DEV_SIM_ENABLED && _d.get_devSim().sensorsUnavailable) return;
    // MOV-006: Ignore all movement, scoring, and calibration samples while the app is hidden.
    if (typeof document !== 'undefined' && document.hidden) {
      if (_d.state.mode === 'indoor' && (_d.state.running || _d.state.sessionConfigured || _d.state.wasHiddenWhileRunning) && _d.hasUnobservedMotionSample(ev)) {
        if (_d.get_indoorTracker()) {
          _d.get_indoorTracker().onObservedMotionWhileSuspended(_d.nowPerf());
          _d.syncIndoorTrackerToState();
        } else {
            _d.state.indoorTrackingConfidence = 'interrupted';
        }
      }
      if (typeof _d.get_indoorPdr() !== 'undefined' && _d.get_indoorPdr() && typeof _d.get_indoorPdr().clearPendingMotion === 'function') {
        _d.get_indoorPdr().clearPendingMotion();
      }
      return;
    }
    _d.set_motionEventCount(_d.get_motionEventCount() + 1);
    const roomRec = _d.isIndoorRoomRecording();
    const strideCalActive = Boolean(_d.state.strideCal && _d.state.strideCal.active);
    const practiceActive = Boolean(typeof _d.get_practiceState() !== 'undefined' && _d.get_practiceState().active && !_d.get_practiceState().paused);
    if (!_d.state.running && !roomRec && !strideCalActive && !practiceActive) {
      if (_d.state.mode === 'indoor' && _d.state.sessionConfigured && _d.hasUnobservedMotionSample(ev)) {
        if (_d.get_indoorTracker()) {
          _d.get_indoorTracker().onObservedMotionWhileSuspended(_d.nowPerf());
          _d.syncIndoorTrackerToState();
        } else {
            _d.state.indoorTrackingConfidence = 'interrupted';
        }
      }
      return;
    }
    if (_d.state.mode === 'indoor' && !_d.isIndoorMovementAllowed() && !roomRec && !strideCalActive && !practiceActive) return;
    const now = _d.nowPerf();
    const isOutdoorMotion = (_d.state.mode === 'gps' && !practiceActive && !roomRec && !strideCalActive);
    const activePdr = isOutdoorMotion ? _d.get_outdoorPdr() : _d.get_indoorPdr();
    const prevHeading = practiceActive ? _d.get_practiceState().practicePlayer.heading : _d.state.player.heading;
    activePdr.headingDeg = prevHeading;

    // Practice always uses indoor gyro/orientation fusion regardless of outdoor GPS/course heading settings.
    // MOV-003: Also allow gyro fallback in indoor compass mode if orientation events have stalled (>2.5s).
    const orientStalled = Boolean(_d.state.lastOrientationAt && (now - _d.state.lastOrientationAt > 2500));
    const useGyroHeading = practiceActive || (_d.state.mode === 'indoor' && (_d.state.indoorHeadingMode === 'gyro' || !_d.state.hasOrientationHeading || orientStalled));
    const res = activePdr.update({
      nowMs: now,
      accWithGrav: ev.accelerationIncludingGravity,
      linAcc: ev.acceleration,
      rotationRate: ev.rotationRate,
      polaritySign: _detectGravityPolaritySign(_d),
      sensMode: _d.state.indoorStepSens || 'medium',
      baseStrideM: _d.state.strideM || 0.52,
      adaptiveStride: _d.state.adaptiveStride !== false,
      calibratedSwingRef: (!isOutdoorMotion && _d.state.strideActiveSource === 'calibrated' && Number.isFinite(_d.state.personalSwingRef)) ? _d.state.personalSwingRef : null,
      shakeEnabled: !!_d.chkShakeGreet.checked && !_d.state.activeMovement && !_d.state.activeRiddle && _d.state.running && !practiceActive,
      allowGyroHeading: useGyroHeading || !!_d.state.activeMovement || practiceActive
    });

    if (!isOutdoorMotion && (res.hasValidAccel || res.gyroUpdated || (res.gyroStationary && !res.gyroFrozen))) {
      _d.recordIndoorMotionGap(now, _d.state.lastMotionEventAt);
      _d.state.lastMotionEventAt = now;
    }
    if (!isOutdoorMotion && (res.gyroUpdated || (res.gyroStationary && !res.gyroFrozen))) {
      _d.state.lastGyroValidAt = now;
      if (res.gyroUpdated) {
        if (practiceActive) {
          _d.get_practiceState().lastGyroRawCompassDeg = _d.state.lastRawCompassDeg;
        } else {
          _d.state.lastGyroRawCompassDeg = _d.state.lastRawCompassDeg;
        }
      }
    }

    if (practiceActive) {
      if (document.hidden || _d.get_practiceState().boundarySuspended || _d.get_practiceState().phase === 'boundary_recovery' || _d.get_practiceState().phase === 'need_safe_origin' || _d.get_practiceState().phase === 'awaiting_permission' || _d.get_practiceState().phase === 'paused_after_permission' || _d.get_practiceState().phase === 'done') {
        return;
      }
      // Empty motion events must never refresh sensor health.
      if (!res.hasValidAccel && !res.hasValidRot) return;
      if (res.hasValidAccel) _d.get_practiceState().lastValidAccelAt = now;
      if (res.hasValidRot && (res.gyroUpdated || res.gyroStationary)) {
        _d.get_practiceState().lastValidHeadingAt = now;
      }
      _d.get_practiceState().lastSensorPacketAt = now;
      _d.get_practiceState().sensorStatus = 'active';
      _d.updatePracticeSession({
        headingDeg: (useGyroHeading && res.gyroUpdated) ? res.headingDeg : null,
        stepCount: res.step ? (res.stepCount || 1) : 0,
        distanceM: res.step ? (res.strideM || _d.state.strideM || 0.52) : 0,
        stepHeadingDeg: res.step && typeof res.stepHeadingDeg === 'number' ? res.stepHeadingDeg : null,
        jump: Boolean(res.jump),
        sensorLive: Boolean(res.hasValidRot && (res.gyroUpdated || res.gyroStationary))
      });
      return;
    }

    if (_d.state.mode === 'gps' && _d.state.running) {
      if (res.hasValidAccel) _d.state.outdoorMotionSeenAt = now;
      if (res.step) _d.state.lastOutdoorStepAt = now;
    }

    if (useGyroHeading && res.gyroUpdated) {
      _d.state.player.heading = res.headingDeg;
    }
    if (strideCalActive) {
      if (res.step) {
        _d.state.strideCal.steps = (_d.state.strideCal.steps || 0) + (res.stepCount || 1);
        if (!Array.isArray(_d.state.strideCal.stepSwings)) _d.state.strideCal.stepSwings = [];
        if (Array.isArray(res.stepSwings)) {
          for (const sw of res.stepSwings) {
            if (typeof sw === 'number' && Number.isFinite(sw) && sw >= 0.4 && _d.state.strideCal.stepSwings.length < 200) {
              _d.state.strideCal.stepSwings.push(sw);
            }
          }
        } else if (typeof res.rawSwing === 'number' && Number.isFinite(res.rawSwing) && res.rawSwing >= 0.4 && _d.state.strideCal.stepSwings.length < 200) {
          _d.state.strideCal.stepSwings.push(res.rawSwing);
        }
        if (_d.state.indoorStepTick) _d.playFootstepSound();
        _d.syncStrideCalUI();
      }
      return;
    }
    if (roomRec) {
      if (res.step) {
        const stepLen = res.strideM || _d.state.strideM || 0.52;
        _d.state.indoorRoom.legDistM = (_d.state.indoorRoom.legDistM || 0) + stepLen;
        _d.state.indoorRoom.legSteps = (_d.state.indoorRoom.legSteps || 0) + (res.stepCount || 1);
        if (_d.state.indoorStepTick) _d.playFootstepSound();
        _d.syncIndoorRoomUI();
      }
      return;
    }
    // Never mutate live gameplay, audio, or #srLive while browsing Quick Setup or Settings
    if (_d.isBrowsingMenus()) return;
    // Keep 3D Gyro heading locked while thinking about a riddle, while ignoring steps/jumps/shakes
    if (_d.state.activeRiddle) return;

    if (_d.state.activeMovement) {
      if (res.gyroUpdated && (useGyroHeading || !_d.state.hasOrientationHeading || _d.state.headingMode === 'course')) {
        _d.state.player.heading = res.headingDeg;
        _d.feedMovementHeading(res.headingDeg);
        // If rotation completed or closed the movement challenge, do not access cleared state.activeMovement
        if (!_d.state.activeMovement) return;
      }
      if (res.jump) {
        _d.recordDiag('movement', `detect jump expected=${_d.state.activeMovement.challenge.action}`);
        _d.recordMovementAction('jump', false);
        return;
      }
      if (res.step) {
        // SAF-002: Conservatively track physical displacement and check indoor boundaries during sensor-driven step challenges.
        if (_d.state.mode === 'indoor') {
          const useH = typeof res.stepHeadingDeg === 'number' ? res.stepHeadingDeg : _d.state.player.heading;
          const headRad = (useH * Math.PI) / 180;
          const stepLen = res.strideM || _d.state.strideM || 0.52;
          const prevX = _d.state.player.x;
          const prevY = _d.state.player.y;
          _d.state.player.x = prevX + Math.sin(headRad) * stepLen;
          _d.state.player.y = prevY + Math.cos(headRad) * stepLen;
          _d.recordPlayerMovement(prevX, prevY, _d.state.player.x, _d.state.player.y);
          if (_d.evaluateAndAnnounceBoundary(now, _d.activePlayRadiusM())) {
            return;
          }
        }
        const mvNow = _d.state.activeMovement;
        if (!mvNow) return;
        const count = Math.max(1, Math.min(res.stepCount || 1, mvNow.challenge.action === 'steps' ? (mvNow.challenge.targetCount - mvNow.progress) : 1));
        _d.recordDiag('movement', `detect step x${count} expected=${mvNow.challenge.action}`);
        for (let si = 0; si < count && _d.state.activeMovement === mvNow; si++) {
          _d.recordMovementAction('steps', false);
        }
        return;
      }
      return;
    }

    if (res.shake) {
      _d.state.lastShakeAt = now;
      _d.interactWithNearest();
      return;
    }

    if (_d.state.mode === 'indoor' && res.jump) {
      const lured = _d.beckonNearestCreature({ fromJump: true, stepM: _d.state.jumpLureM });
      if (!lured && !_d.isPortalDeliveryPending() && _d.state.indoorStepTick) {
        _d.playIndoorJumpFallbackChime();
      }
      return;
    }

    if (_d.state.mode === 'indoor' && res.step) {
      const useHeading = typeof res.stepHeadingDeg === 'number' ? res.stepHeadingDeg : _d.state.player.heading;
      const headRad = (useHeading * Math.PI) / 180;
      const stepLen = res.strideM || _d.state.strideM || 0.52;
      _d.state.lastIndoorStepAt = now;
      if (_d.get_indoorDriftLeash()) _d.get_indoorDriftLeash().onStep(stepLen, useHeading);
      const prevX = _d.state.player.x;
      const prevY = _d.state.player.y;
      let nx = prevX + Math.sin(headRad) * stepLen;
      let ny = prevY + Math.cos(headRad) * stepLen;
      // Soft indoor drift ceiling: prevent PDR drift from running away 15–30 m outside the room so returning or resetting is always effortless
      if (_d.isIndoorRoomActive()) {
        const maxX = _d.state.indoorRoom.halfW + 1.0;
        const maxY = _d.state.indoorRoom.halfL + 1.0;
        nx = Math.max(_d.state.parkCenter.x - maxX, Math.min(_d.state.parkCenter.x + maxX, nx));
        ny = Math.max(_d.state.parkCenter.y - maxY, Math.min(_d.state.parkCenter.y + maxY, ny));
      } else {
        const maxDriftR = _d.activePlayRadiusM() * 1.25 + 0.5;
        const nextDistFromCenter = Math.hypot(nx - _d.state.parkCenter.x, ny - _d.state.parkCenter.y);
        if (nextDistFromCenter > maxDriftR) {
          const scale = maxDriftR / nextDistFromCenter;
          nx = _d.state.parkCenter.x + (nx - _d.state.parkCenter.x) * scale;
          ny = _d.state.parkCenter.y + (ny - _d.state.parkCenter.y) * scale;
        }
      }
      _d.recordPlayerMovement(prevX, prevY, nx, ny);
      _d.state.player.x = nx;
      _d.state.player.y = ny;
      if (_d.get_indoorTracker()) _d.get_indoorTracker().updateLiveReference(_d.captureCurrentIndoorReference());
      _d.evaluateAndAnnounceBoundary(now, _d.activePlayRadiusM());
      if (_d.state.indoorStepTick) _d.playFootstepSound();
      _d.dismissLevelBanner();
      _d.tick();
      return;
    }

    if (_d.state.mode === 'indoor' && res.gyroUpdated) {
      const hDiff = Math.abs(((_d.state.player.heading - prevHeading + 540) % 360) - 180);
      if (hDiff >= 0.4 && now - (_d.state.lastHeadingTickAt || 0) >= 40) {
        _d.state.lastHeadingTickAt = now;
        _d.tick();
      }
    }
  }

  class PlaySensorsController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createPlaySensorsController: deps object is required');
      }
      this.deps = deps;
    }

    async requestMotionPermissions() { return _requestMotionPermissions(this.deps); }
    attachIndoorOrientationListeners() { return _attachIndoorOrientationListeners(this.deps); }
    isPracticeHeadingSession() { return _isPracticeHeadingSession(this.deps); }
    getActiveSessionHeading() { return _getActiveSessionHeading(this.deps); }
    setActiveSessionHeading(deg) { return _setActiveSessionHeading(this.deps, deg); }
    getCachedTiltHeading(alpha, beta, gamma, screenAngle) { return _getCachedTiltHeading(this.deps, alpha, beta, gamma, screenAngle); }
    handleOrientation(ev) { return _handleOrientation(this.deps, ev); }
    detectGravityPolaritySign() { return _detectGravityPolaritySign(this.deps); }
    handleDeviceMotionEvent(ev) { return _handleDeviceMotionEvent(this.deps, ev); }

    reset() {}
    dispose() { this.reset(); }
  }

  function createPlaySensorsController(deps) {
    return new PlaySensorsController(deps);
  }

  const api = { createPlaySensorsController, PlaySensorsController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.PlaySensors = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

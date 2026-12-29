/**
 * @module game/play-sensors
 * iOS/Android motion & orientation permissions, tilt-compensated heading cache,
 * orientation & devicemotion event routers wired through engine/sensor-provider.js.
 *
 * Extracted in Assignment 8D Wave 5B; decomposed & SensorProvider-wired in 8D.1.
 * Uses _d as the injected deps parameter so local loop variables cannot shadow it.
 */
(function (root) {
  'use strict';

  function _resolveSensorProviderMod() {
    if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
      try {
        return require('../engine/sensor-provider.js');
      } catch (_) {
        // Fallback to global registry below when loaded outside repo relative path.
        return (root && root.AudioGameEngine && root.AudioGameEngine.SensorProvider) || null;
      }
    }
    return (root && root.AudioGameEngine && root.AudioGameEngine.SensorProvider) || null;
  }

  function _getSensorProvider(ctrl) {
    const _d = ctrl.deps;
    if (_d.sensorProvider) return _d.sensorProvider;
    const winRef = typeof window !== 'undefined' ? window : null;
    if (ctrl._ownedSensorProvider) {
      ctrl._ownedSensorProvider.windowRef = winRef;
      ctrl._ownedSensorProvider.onDeviceOrientationAbsolute = _d.handleOrientation || null;
      ctrl._ownedSensorProvider.onDeviceOrientation = _d.handleOrientation || null;
      ctrl._ownedSensorProvider.onDeviceMotion = typeof _d.handleDeviceMotionEvent === 'function' ? _d.handleDeviceMotionEvent : null;
      return ctrl._ownedSensorProvider;
    }
    const mod = _resolveSensorProviderMod();
    if (!mod || typeof mod.createSensorProvider !== 'function') return null;
    ctrl._ownedSensorProvider = mod.createSensorProvider({
      windowRef: winRef,
      onDeviceOrientationAbsolute: _d.handleOrientation || null,
      onDeviceOrientation: _d.handleOrientation || null,
      onDeviceMotion: typeof _d.handleDeviceMotionEvent === 'function' ? _d.handleDeviceMotionEvent : null
    });
    return ctrl._ownedSensorProvider;
  }

  function _getDevSimPermissionOverrides(_d) {
    if (!_d.DEV_SIM_ENABLED) return { motion: null, orientation: null };
    const ds = typeof _d.get_devSim === 'function' ? _d.get_devSim() : null;
    const perms = ds && ds.permissions;
    return {
      motion: perms && perms.motion !== null ? perms.motion : null,
      orientation: perms && perms.orientation !== null ? perms.orientation : null
    };
  }

  async function _requestMotionPermissionAxis(_d, provider, overrideMotion) {
    if (overrideMotion !== null) return overrideMotion;
    if (provider && typeof provider.requestMotionPermission === 'function') {
      const res = await provider.requestMotionPermission();
      return (res && res.status) || 'denied';
    }
    if (typeof DeviceMotionEvent === 'undefined') return 'unsupported';
    if (typeof DeviceMotionEvent.requestPermission !== 'function') return 'granted';
    try {
      return (await DeviceMotionEvent.requestPermission()) || 'denied';
    } catch (_) {
      return 'denied';
    }
  }

  async function _requestOrientationPermissionAxis(_d, provider, overrideOrientation, motionStatus) {
    if (overrideOrientation !== null) return overrideOrientation;
    if (provider && typeof provider.requestOrientationPermission === 'function') {
      const res = await provider.requestOrientationPermission(motionStatus);
      return (res && res.status) || 'denied';
    }
    if (typeof DeviceOrientationEvent === 'undefined') return 'unsupported';
    if (typeof DeviceOrientationEvent.requestPermission !== 'function') return 'granted';
    if (motionStatus === 'denied') return 'denied';
    try {
      return (await DeviceOrientationEvent.requestPermission()) || 'denied';
    } catch (_) {
      // If DeviceMotionEvent already succeeded, iOS has already granted the shared Motion & Orientation permission.
      return motionStatus === 'granted' ? 'granted' : 'denied';
    }
  }

  async function _requestMotionPermissions(ctrl) {
    const _d = ctrl.deps;
    const overrides = _getDevSimPermissionOverrides(_d);
    const hasOverride = overrides.motion !== null || overrides.orientation !== null;
    // Skip redundant iOS permission awaits once granted in this session so user gestures stay synchronous for Web Audio
    if (!hasOverride && _d.state.permissions.motion === 'granted' && _d.state.permissions.orientation === 'granted') {
      return { orientation: 'granted', motion: 'granted' };
    }
    const provider = _getSensorProvider(ctrl);
    let motion = 'granted';
    let orientation = 'granted';

    if (provider && typeof provider.requestPermissions === 'function' && overrides.motion !== null && overrides.orientation !== null) {
      const res = await provider.requestPermissions({ motion: overrides.motion, orientation: overrides.orientation });
      motion = (res && res.motion) || overrides.motion;
      orientation = (res && res.orientation) || overrides.orientation;
    } else if (provider && typeof provider.requestPermissions === 'function' && !hasOverride) {
      // Sequential iOS-safe permission flow delegated to SensorProvider.
      const res = await provider.requestPermissions();
      motion = (res && res.motion) || 'denied';
      orientation = (res && res.orientation) || 'denied';
    } else {
      motion = await _requestMotionPermissionAxis(_d, provider, overrides.motion);
      orientation = await _requestOrientationPermissionAxis(_d, provider, overrides.orientation, motion);
    }

    _d.state.permissions.orientation = orientation;
    _d.state.permissions.motion = motion;
    return { orientation, motion };
  }

  function _attachIndoorOrientationListeners(ctrl) {
    const _d = ctrl.deps;
    // Always re-attach BOTH orientation and motion listeners after iOS permission grants so Safari starts streaming events.
    const provider = _getSensorProvider(ctrl);
    if (provider && typeof provider.attach === 'function') {
      provider.attach();
      return;
    }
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

  function _isPracticePhaseBlocked(ps) {
    return Boolean(
      ps.boundarySuspended ||
      ps.phase === 'boundary_recovery' ||
      ps.phase === 'need_safe_origin' ||
      ps.phase === 'awaiting_permission' ||
      ps.phase === 'paused_after_permission' ||
      ps.phase === 'done'
    );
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

  function _computeTiltOrEulerHeading(_d, ev, useIndoorFlow, screenAngle) {
    if (useIndoorFlow && _d.PdrMotion && typeof _d.PdrMotion.computeTiltCompensatedHeading === 'function') {
      return _getCachedTiltHeading(_d, ev.alpha, ev.beta, ev.gamma, screenAngle);
    }
    return 360 - ev.alpha + screenAngle;
  }

  function _rebaseRelativeOrientationOrigin(_d, practiceActive, relNorm) {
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

  function _resolveRawOrientationHeading(_d, ev, practiceActive, useIndoorFlow, screenAngle, now, isAbsEvent, hasWebkit) {
    if (hasWebkit) {
      _d.state.hasAbsoluteCompass = true;
      _d.state.relativeFallbackOffsetDeg = 0;
      _d.state.lastAbsoluteOrientationAt = now;
      return ev.webkitCompassHeading;
    }
    if (isAbsEvent) {
      _d.state.hasAbsoluteCompass = true;
      _d.state.relativeFallbackOffsetDeg = 0;
      _d.state.lastAbsoluteOrientationAt = now;
      return _computeTiltOrEulerHeading(_d, ev, useIndoorFlow, screenAngle);
    }
    // Relative deviceorientation event: smoothly rebase origin if absolute compass timed out.
    const absTimedOut = Boolean(_d.state.hasAbsoluteCompass && _d.state.lastAbsoluteOrientationAt && (now - _d.state.lastAbsoluteOrientationAt > 2500));
    if (absTimedOut) {
      const relNorm = _d.normalizeDeg(_computeTiltOrEulerHeading(_d, ev, useIndoorFlow, screenAngle));
      _rebaseRelativeOrientationOrigin(_d, practiceActive, relNorm);
    }
    if (useIndoorFlow || !_d.state.hasAbsoluteCompass) {
      return _computeTiltOrEulerHeading(_d, ev, useIndoorFlow, screenAngle);
    }
    return null;
  }

  function _computeOrientDeltaFromGyro(_d, practiceActive, normRaw) {
    const anchor = practiceActive ? _d.get_practiceState().lastGyroRawCompassDeg : _d.state.lastGyroRawCompassDeg;
    if (anchor === null || anchor === undefined) return 0;
    return Math.abs(((normRaw - anchor + 540) % 360) - 180);
  }

  function _syncGyroHeadingMetadata(_d, practiceActive, normRaw, now) {
    if (practiceActive) {
      const ps = _d.get_practiceState();
      if (ps.lastGyroRawCompassDeg === null || ps.lastGyroRawCompassDeg === undefined) {
        ps.lastGyroRawCompassDeg = normRaw;
      }
      ps.lastValidHeadingAt = now;
      ps.lastSensorPacketAt = now;
      return;
    }
    if (_d.state.lastGyroRawCompassDeg === null || _d.state.lastGyroRawCompassDeg === undefined) {
      _d.state.lastGyroRawCompassDeg = normRaw;
    }
  }

  function _syncGyroInternalFallbackOrigin(_d, practiceActive, normRaw, headingDeg, now) {
    if (practiceActive) {
      const ps = _d.get_practiceState();
      ps.orientOriginDeg = _d.normalizeDeg(normRaw - headingDeg);
      ps.practicePlayer.heading = headingDeg;
      ps.lastGyroRawCompassDeg = null;
    } else {
      _d.state.indoorOriginDeg = _d.normalizeDeg(normRaw - headingDeg);
      _d.state.player.heading = headingDeg;
      _d.state.lastGyroRawCompassDeg = null;
    }
    _d.state.hasOrientationHeading = true;
    _d.state.lastOrientationAt = now;
  }

  function _handleIndoorGyroOrientation(_d, ev, practiceActive, normRaw, hasWebkit, screenAngle, now, orientDeltaFromGyro) {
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
        pdr.onOrientationFallback(ev.alpha, hasWebkit ? ev.webkitCompassHeading : null, screenAngle, now, ev.beta, ev.gamma);
        if (pdr.hasGyro) {
          if (practiceActive) _d.get_practiceState().practicePlayer.heading = pdr.headingDeg;
          else _d.state.player.heading = pdr.headingDeg;
          _syncGyroHeadingMetadata(_d, practiceActive, normRaw, now);
          return true;
        }
        // Internal fallback occurred inside onOrientationFallback(): sync origin & process transition packet immediately.
        _syncGyroInternalFallbackOrigin(_d, practiceActive, normRaw, pdr.headingDeg, now);
        return true;
      }
      _syncGyroHeadingMetadata(_d, practiceActive, normRaw, now);
      return true;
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
    return false;
  }

  function _recordTurnRateFromOrientation(_d, practiceActive, prevRaw, prevAt, normRaw, now) {
    if (prevRaw === null || prevAt <= 0 || now <= prevAt || now - prevAt >= 600) return;
    const dHeading = Math.abs(((normRaw - prevRaw + 540) % 360) - 180);
    const turnRate = dHeading / Math.max(0.016, (now - prevAt) / 1000);
    const turnTargetPdr = (_d.state.mode === 'gps' && !practiceActive)
      ? (_d.get_outdoorPdr() || null)
      : (_d.get_indoorPdr() || null);
    if (turnTargetPdr && typeof turnTargetPdr.noteExternalTurnRate === 'function') {
      turnTargetPdr.noteExternalTurnRate(turnRate, now);
    }
  }

  function _applyPracticeOrientation(_d, ev, normRaw, now) {
    const ps = _d.get_practiceState();
    if (ps.orientOriginDeg === null || ps.orientOriginDeg === undefined) {
      ps.orientOriginDeg = _d.normalizeDeg(normRaw - _getActiveSessionHeading(_d));
    }
    const relHeading = _d.normalizeDeg(normRaw - ps.orientOriginDeg);
    const nextH = _d.smoothHeading(ps.practicePlayer.heading, relHeading, ev._forceSimGyro ? 1.0 : 0.45);
    _setActiveSessionHeading(_d, nextH);
    ps.lastValidHeadingAt = now;
    ps.lastSensorPacketAt = now;
    ps.sensorStatus = 'active';
    _d.updatePracticeSession({ headingDeg: nextH, sensorLive: true });
  }

  function _applyIndoorOrientation(_d, ev, normRaw, now, ctrl) {
    if (_d.state.indoorOriginDeg === null) {
      _d.state.indoorOriginDeg = _d.normalizeDeg(normRaw - (Number.isFinite(_d.state.player.heading) ? _d.state.player.heading : 0));
    }
    const prevHeading = _d.state.player.heading;
    const relHeading = _d.normalizeDeg(normRaw - _d.state.indoorOriginDeg);
    _d.state.player.heading = _d.smoothHeading(_d.state.player.heading, relHeading, ev._forceSimGyro ? 1.0 : 0.45);
    if (typeof _d.get_indoorPdr() !== 'undefined' && _d.get_indoorPdr()) _d.get_indoorPdr().headingDeg = _d.state.player.heading;
    if (_d.state.running && _d.state.activeMovement && !_d.isBrowsingMenus()) _d.feedMovementHeading(_d.state.player.heading);
    if (_d.state.player.heading !== prevHeading && typeof _d.refreshIndoorSpatialHeading === 'function') _d.refreshIndoorSpatialHeading();
    const hDiff = _accumHeadingDelta(ctrl, _d.state.player.heading, prevHeading);
    if (_d.state.running && !_d.isBrowsingMenus() && hDiff >= 0.8) {
      if (ev._forceSimGyro || (now - (_d.state.lastHeadingTickAt || 0) >= 33 && now - (_d.state.lastTickAt || 0) >= 33)) {
        _d.state.lastHeadingTickAt = now;
        if (ctrl) ctrl._lastTickedHeadingDeg = _d.state.player.heading;
        _d.tick();
      }
    }
  }

  function _applyOutdoorOrientation(_d, normRaw) {
    if (_d.state.headingMode !== 'compass' && _d.state.headingMode !== 'auto') return;
    const effOffset = (_d.state.headingOffsetDeg || 0) + (_d.state.hasAbsoluteCompass ? 0 : (_d.state.relativeFallbackOffsetDeg || 0));
    const calibrated = _d.normalizeDeg(normRaw - effOffset);
    _d.state.player.heading = _d.smoothHeading(_d.state.player.heading, calibrated, 0.28);
    if (_d.state.running && _d.state.activeMovement && !_d.isBrowsingMenus()) _d.feedMovementHeading(_d.state.player.heading);
  }

  function _handleOrientation(_d, ev, ctrl) {
    if (_d.DEV_SIM_ENABLED && _d.get_devSim().sensorsUnavailable) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const practiceActive = _isPracticeHeadingSession(_d);
    if (!practiceActive && _d.state.mode !== 'gps' && _d.state.mode !== 'indoor') return;
    if (practiceActive && (_d.get_practiceState().paused || _isPracticePhaseBlocked(_d.get_practiceState()))) return;

    const hasWebkit = typeof ev.webkitCompassHeading === 'number' && Number.isFinite(ev.webkitCompassHeading);
    const hasAlpha = typeof ev.alpha === 'number' && Number.isFinite(ev.alpha);
    if (!hasWebkit && !hasAlpha) return;

    const now = _d.nowPerf();
    const isAbsEvent = ev.type === 'deviceorientationabsolute' || ev.absolute === true;
    const screenAngle = (window.screen && window.screen.orientation && window.screen.orientation.angle) || window.orientation || 0;
    const useIndoorFlow = practiceActive || _d.state.mode === 'indoor';

    const rawHeading = _resolveRawOrientationHeading(_d, ev, practiceActive, useIndoorFlow, screenAngle, now, isAbsEvent, hasWebkit);
    if (rawHeading === null) return;

    const normRaw = _d.normalizeDeg(rawHeading);
    if (useIndoorFlow) _d.state.lastOrientationPacketAt = now;
    const prevRaw = _d.state.lastRawCompassDeg;
    const prevAt = _d.state.lastOrientationAt || 0;

    if (useIndoorFlow && (practiceActive || _d.state.indoorHeadingMode === 'gyro')) {
      const orientDeltaFromGyro = _computeOrientDeltaFromGyro(_d, practiceActive, normRaw);
      if (_handleIndoorGyroOrientation(_d, ev, practiceActive, normRaw, hasWebkit, screenAngle, now, orientDeltaFromGyro)) return;
    }

    _d.state.lastRawCompassDeg = normRaw;
    _d.state.hasOrientationHeading = true;
    _d.state.lastOrientationAt = now;
    _recordTurnRateFromOrientation(_d, practiceActive, prevRaw, prevAt, normRaw, now);

    if (practiceActive) _applyPracticeOrientation(_d, ev, normRaw, now);
    else if (_d.state.mode === 'indoor') _applyIndoorOrientation(_d, ev, normRaw, now, ctrl);
    else _applyOutdoorOrientation(_d, normRaw);
  }

  function _detectGravityPolaritySign(_d) {
    return _d.PdrMotion.detectGravityPolaritySign(
      typeof navigator !== 'undefined' ? navigator : null,
      _d.DEV_SIM_ENABLED ? _d.get_devSim().polaritySign : undefined
    );
  }

  function _detectGyroAxisOrder(_d) {
    if (_d.PdrMotion && typeof _d.PdrMotion.detectGyroAxisOrder === 'function') {
      const ds = _d.DEV_SIM_ENABLED && typeof _d.get_devSim === 'function' ? _d.get_devSim() : null;
      if (ds && (ds.gyroAxisOrder === 'w3c' || ds.gyroAxisOrder === 'ios_xyz')) return ds.gyroAxisOrder;
      return _d.PdrMotion.detectGyroAxisOrder(typeof navigator !== 'undefined' ? navigator : null);
    }
    return 'w3c';
  }

  function _flagUnobservedIndoorMotion(_d, ev) {
    if (!_d.hasUnobservedMotionSample(ev)) return;
    if (_d.get_indoorTracker()) {
      _d.get_indoorTracker().onObservedMotionWhileSuspended(_d.nowPerf());
      _d.syncIndoorTrackerToState();
    } else {
      _d.state.indoorTrackingConfidence = 'interrupted';
    }
  }

  function _handleHiddenDeviceMotion(_d, ev) {
    if (_d.state.mode === 'indoor' && (_d.state.running || _d.state.sessionConfigured || _d.state.wasHiddenWhileRunning)) {
      _flagUnobservedIndoorMotion(_d, ev);
    }
    const pdr = _d.get_indoorPdr();
    if (pdr && typeof pdr.clearPendingMotion === 'function') pdr.clearPendingMotion();
  }

  function _buildMotionUpdateInput(_d, ev, now, isOutdoorMotion, useGyroHeading, practiceActive) {
    const calibratedSwingRef = (!isOutdoorMotion && _d.state.strideActiveSource === 'calibrated' && Number.isFinite(_d.state.personalSwingRef))
      ? _d.state.personalSwingRef
      : null;
    const ds = _d.DEV_SIM_ENABLED && typeof _d.get_devSim === 'function' ? _d.get_devSim() : null;
    const explicitAxis = ds && (ds.gyroAxisOrder === 'w3c' || ds.gyroAxisOrder === 'ios_xyz') ? ds.gyroAxisOrder : null;
    const pdr = _d.get_indoorPdr();
    if (pdr && !isOutdoorMotion && !explicitAxis && typeof pdr.initialAxisOrder === 'string' && !pdr._axisSeededByHost) {
      const detectedOrder = _detectGyroAxisOrder(_d);
      pdr.initialAxisOrder = detectedOrder;
      pdr.gyroAxisOrder = detectedOrder;
      pdr._axisSeededByHost = true;
    }
    return {
      nowMs: now,
      accWithGrav: ev.accelerationIncludingGravity,
      linAcc: ev.acceleration,
      rotationRate: ev.rotationRate,
      polaritySign: _detectGravityPolaritySign(_d),
      gyroAxisOrder: isOutdoorMotion ? 'w3c' : (explicitAxis || 'auto'),
      sensMode: _d.state.indoorStepSens || 'medium',
      baseStrideM: _d.state.strideM || 0.52,
      adaptiveStride: _d.state.adaptiveStride !== false,
      calibratedSwingRef,
      shakeEnabled: !!_d.chkShakeGreet.checked && !_d.state.activeMovement && !_d.state.activeRiddle && _d.state.running && !practiceActive,
      allowGyroHeading: useGyroHeading || !!_d.state.activeMovement || practiceActive
    };
  }

  function _recordIndoorMotionHealth(_d, res, now, practiceActive) {
    const gyroOk = Boolean(res.gyroUpdated || (res.gyroStationary && !res.gyroFrozen));
    if (res.hasValidAccel || gyroOk) {
      _d.recordIndoorMotionGap(now, _d.state.lastMotionEventAt);
      _d.state.lastMotionEventAt = now;
    }
    if (!gyroOk) return;
    _d.state.lastGyroValidAt = now;
    if (!res.gyroUpdated) return;
    if (practiceActive) _d.get_practiceState().lastGyroRawCompassDeg = _d.state.lastRawCompassDeg;
    else _d.state.lastGyroRawCompassDeg = _d.state.lastRawCompassDeg;
  }

  function _applyPracticeMotion(_d, res, now, useGyroHeading) {
    const ps = _d.get_practiceState();
    if (document.hidden || _isPracticePhaseBlocked(ps)) return;
    // Empty motion events must never refresh sensor health.
    if (!res.hasValidAccel && !res.hasValidRot) return;
    if (res.hasValidAccel) ps.lastValidAccelAt = now;
    const sensorLive = Boolean(res.hasValidRot && (res.gyroUpdated || res.gyroStationary));
    if (sensorLive) ps.lastValidHeadingAt = now;
    ps.lastSensorPacketAt = now;
    ps.sensorStatus = 'active';
    _d.updatePracticeSession({
      headingDeg: (useGyroHeading && res.gyroUpdated) ? res.headingDeg : null,
      stepCount: res.step ? (res.stepCount || 1) : 0,
      distanceM: res.step ? (res.strideM || _d.state.strideM || 0.52) : 0,
      stepHeadingDeg: res.step && typeof res.stepHeadingDeg === 'number' ? res.stepHeadingDeg : null,
      jump: Boolean(res.jump),
      sensorLive
    });
  }

  function _pushCalSwingSample(swings, sw) {
    if (typeof sw === 'number' && Number.isFinite(sw) && sw >= 0.4 && swings.length < 200) {
      swings.push(sw);
    }
  }

  function _applyStrideCalMotion(_d, res) {
    if (!res.step) return;
    const cal = _d.state.strideCal;
    cal.steps = (cal.steps || 0) + (res.stepCount || 1);
    if (!Array.isArray(cal.stepSwings)) cal.stepSwings = [];
    if (Array.isArray(res.stepSwings)) {
      for (const sw of res.stepSwings) _pushCalSwingSample(cal.stepSwings, sw);
    } else {
      _pushCalSwingSample(cal.stepSwings, res.rawSwing);
    }
    if (_d.state.indoorStepTick) _d.playFootstepSound();
    _d.syncStrideCalUI();
  }

  function _applyRoomMappingMotion(_d, res) {
    if (!res.step) return;
    const stepLen = res.strideM || _d.state.strideM || 0.52;
    _d.state.indoorRoom.legDistM = (_d.state.indoorRoom.legDistM || 0) + stepLen;
    _d.state.indoorRoom.legSteps = (_d.state.indoorRoom.legSteps || 0) + (res.stepCount || 1);
    if (_d.state.indoorStepTick) _d.playFootstepSound();
    _d.syncIndoorRoomUI();
  }

  function _applyActiveMovementStep(_d, res, now) {
    // SAF-002: Conservatively track physical displacement and check indoor boundaries during sensor-driven step challenges.
    if (_d.state.mode === 'indoor') {
      const useH = typeof res.stepHeadingDeg === 'number' ? res.stepHeadingDeg : _d.state.player.heading;
      const headRad = (useH * Math.PI) / 180;
      const stepLen = res.strideM || _d.state.strideM || 0.52;
      _d.state.lastIndoorStepAt = now;
      if (_d.get_indoorDriftLeash()) _d.get_indoorDriftLeash().onStep(stepLen, useH);
      const prevX = _d.state.player.x;
      const prevY = _d.state.player.y;
      const clamped = _clampIndoorPosition(_d, prevX + Math.sin(headRad) * stepLen, prevY + Math.cos(headRad) * stepLen);
      _d.state.player.x = clamped.x;
      _d.state.player.y = clamped.y;
      _d.recordPlayerMovement(prevX, prevY, clamped.x, clamped.y);
      if (_d.get_indoorTracker()) _d.get_indoorTracker().updateLiveReference(_d.captureCurrentIndoorReference());
      if (_d.evaluateAndAnnounceBoundary(now, _d.activePlayRadiusM())) return;
    }
    const mvNow = _d.state.activeMovement;
    if (!mvNow) return;
    const maxCount = mvNow.challenge.action === 'steps' ? (mvNow.challenge.targetCount - mvNow.progress) : 1;
    const count = Math.max(1, Math.min(res.stepCount || 1, maxCount));
    _d.recordDiag('movement', `detect step x${count} expected=${mvNow.challenge.action}`);
    for (let si = 0; si < count && _d.state.activeMovement === mvNow; si++) {
      _d.recordMovementAction('steps', false);
    }
  }

  function _applyActiveMovementMotion(_d, res, now, useGyroHeading) {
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
    if (res.step) _applyActiveMovementStep(_d, res, now);
  }

  function _clampIndoorPosition(_d, nx, ny) {
    // Soft indoor drift ceiling: prevent PDR drift from running away 15–30 m outside the room so returning or resetting is always effortless
    if (_d.isIndoorRoomActive()) {
      const maxX = _d.state.indoorRoom.halfW + 1.0;
      const maxY = _d.state.indoorRoom.halfL + 1.0;
      return {
        x: Math.max(_d.state.parkCenter.x - maxX, Math.min(_d.state.parkCenter.x + maxX, nx)),
        y: Math.max(_d.state.parkCenter.y - maxY, Math.min(_d.state.parkCenter.y + maxY, ny))
      };
    }
    const maxDriftR = _d.activePlayRadiusM() * 1.25 + 0.5;
    const nextDistFromCenter = Math.hypot(nx - _d.state.parkCenter.x, ny - _d.state.parkCenter.y);
    if (nextDistFromCenter > maxDriftR) {
      const scale = maxDriftR / nextDistFromCenter;
      return {
        x: _d.state.parkCenter.x + (nx - _d.state.parkCenter.x) * scale,
        y: _d.state.parkCenter.y + (ny - _d.state.parkCenter.y) * scale
      };
    }
    return { x: nx, y: ny };
  }

  function _applyIndoorStepMotion(_d, res, now) {
    const useHeading = typeof res.stepHeadingDeg === 'number' ? res.stepHeadingDeg : _d.state.player.heading;
    const headRad = (useHeading * Math.PI) / 180;
    const stepLen = res.strideM || _d.state.strideM || 0.52;
    _d.state.lastIndoorStepAt = now;
    if (_d.get_indoorDriftLeash()) _d.get_indoorDriftLeash().onStep(stepLen, useHeading);
    const prevX = _d.state.player.x;
    const prevY = _d.state.player.y;
    const clamped = _clampIndoorPosition(_d, prevX + Math.sin(headRad) * stepLen, prevY + Math.cos(headRad) * stepLen);
    _d.recordPlayerMovement(prevX, prevY, clamped.x, clamped.y);
    _d.state.player.x = clamped.x;
    _d.state.player.y = clamped.y;
    if (_d.get_indoorTracker()) _d.get_indoorTracker().updateLiveReference(_d.captureCurrentIndoorReference());
    _d.evaluateAndAnnounceBoundary(now, _d.activePlayRadiusM());
    if (_d.state.indoorStepTick) _d.playFootstepSound();
    _d.dismissLevelBanner();
    _d.tick();
  }

  function _shouldSkipInactiveOrBlockedMotion(_d, ev, roomRec, strideCalActive, practiceActive) {
    if (!_d.state.running && !roomRec && !strideCalActive && !practiceActive) {
      if (_d.state.mode === 'indoor' && _d.state.sessionConfigured) _flagUnobservedIndoorMotion(_d, ev);
      return true;
    }
    return Boolean(_d.state.mode === 'indoor' && !_d.isIndoorMovementAllowed() && !roomRec && !strideCalActive && !practiceActive);
  }

  function _accumHeadingDelta(ctrl, curHeading, fallbackPrev) {
    if (ctrl && (ctrl._lastTickedHeadingDeg === null || !Number.isFinite(ctrl._lastTickedHeadingDeg))) {
      if (Number.isFinite(fallbackPrev)) ctrl._lastTickedHeadingDeg = fallbackPrev;
    }
    const ref = (ctrl && typeof ctrl._lastTickedHeadingDeg === 'number' && Number.isFinite(ctrl._lastTickedHeadingDeg))
      ? ctrl._lastTickedHeadingDeg
      : fallbackPrev;
    const rawDiff = ((curHeading - ref) % 360 + 540) % 360 - 180;
    return Math.abs(rawDiff);
  }

  function _dispatchLiveGameplayMotion(_d, res, now, useGyroHeading, prevHeading, ctrl) {
    // Never mutate live gameplay, audio, or #srLive while browsing Quick Setup or Settings
    if (_d.isBrowsingMenus()) return;
    // Keep 3D Gyro heading locked while thinking about a riddle, while ignoring steps/jumps/shakes
    if (_d.state.activeRiddle) return;
    if (_d.state.activeMovement) { _applyActiveMovementMotion(_d, res, now, useGyroHeading); return; }
    if (res.shake) { _d.state.lastShakeAt = now; _d.interactWithNearest(); return; }
    if (_d.state.mode !== 'indoor') return;
    if (res.jump) {
      const lured = _d.beckonNearestCreature({ fromJump: true, stepM: _d.state.jumpLureM });
      if (!lured && !_d.isPortalDeliveryPending() && _d.state.indoorStepTick) _d.playIndoorJumpFallbackChime();
      return;
    }
    if (res.step) { _applyIndoorStepMotion(_d, res, now); return; }
    if (res.gyroUpdated) {
      // Update existing audio cues immediately on sub-threshold turns without waiting for a gameplay tick.
      if (useGyroHeading && _d.state.player.heading !== prevHeading && typeof _d.refreshIndoorSpatialHeading === 'function') _d.refreshIndoorSpatialHeading();
      const hDiff = _accumHeadingDelta(ctrl, _d.state.player.heading, prevHeading);
      if (hDiff >= 0.8 && now - (_d.state.lastHeadingTickAt || 0) >= 33) {
        _d.state.lastHeadingTickAt = now;
        if (ctrl) ctrl._lastTickedHeadingDeg = _d.state.player.heading;
        _d.tick();
      }
    }
  }

  function _handleDeviceMotionEvent(_d, ev, ctrl) {
    if (_d.DEV_SIM_ENABLED && _d.get_devSim().sensorsUnavailable) return;
    // MOV-006: Ignore all movement, scoring, and calibration samples while the app is hidden.
    if (typeof document !== 'undefined' && document.hidden) {
      _handleHiddenDeviceMotion(_d, ev);
      return;
    }
    _d.set_motionEventCount(_d.get_motionEventCount() + 1);
    const roomRec = _d.isIndoorRoomRecording();
    const strideCalActive = Boolean(_d.state.strideCal && _d.state.strideCal.active);
    const practiceObj = _d.get_practiceState();
    const practiceActive = Boolean(practiceObj && practiceObj.active && !practiceObj.paused);
    if (_shouldSkipInactiveOrBlockedMotion(_d, ev, roomRec, strideCalActive, practiceActive)) return;

    const now = _d.nowPerf();
    const isOutdoorMotion = (_d.state.mode === 'gps' && !practiceActive && !roomRec && !strideCalActive);
    const activePdr = isOutdoorMotion ? _d.get_outdoorPdr() : _d.get_indoorPdr();
    const prevHeading = practiceActive ? practiceObj.practicePlayer.heading : _d.state.player.heading;
    activePdr.headingDeg = prevHeading;

    // Practice always uses indoor gyro/orientation fusion regardless of outdoor GPS/course heading settings.
    // MOV-003: Also allow gyro fallback in indoor compass mode if orientation events have stalled (>2.5s).
    const orientStalled = Boolean(_d.state.lastOrientationAt && (now - _d.state.lastOrientationAt > 2500));
    const useGyroHeading = practiceActive || (_d.state.mode === 'indoor' && (_d.state.indoorHeadingMode === 'gyro' || !_d.state.hasOrientationHeading || orientStalled));
    const res = activePdr.update(_buildMotionUpdateInput(_d, ev, now, isOutdoorMotion, useGyroHeading, practiceActive));

    if (!isOutdoorMotion) _recordIndoorMotionHealth(_d, res, now, practiceActive);
    if (practiceActive) { _applyPracticeMotion(_d, res, now, useGyroHeading); return; }
    if (_d.state.mode === 'gps' && _d.state.running) {
      if (res.hasValidAccel) _d.state.outdoorMotionSeenAt = now;
      if (res.step) _d.state.lastOutdoorStepAt = now;
    }
    if (useGyroHeading && res.gyroUpdated) _d.state.player.heading = res.headingDeg;
    if (strideCalActive) { _applyStrideCalMotion(_d, res); return; }
    if (roomRec) { _applyRoomMappingMotion(_d, res); return; }
    _dispatchLiveGameplayMotion(_d, res, now, useGyroHeading, prevHeading, ctrl);
  }

  class PlaySensorsController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createPlaySensorsController: deps object is required');
      }
      this.deps = deps;
      this._ownedSensorProvider = null;
      this._lastTickedHeadingDeg = null;
    }

    async requestMotionPermissions() { return _requestMotionPermissions(this); }
    attachIndoorOrientationListeners() { return _attachIndoorOrientationListeners(this); }
    isPracticeHeadingSession() { return _isPracticeHeadingSession(this.deps); }
    getActiveSessionHeading() { return _getActiveSessionHeading(this.deps); }
    setActiveSessionHeading(deg) { return _setActiveSessionHeading(this.deps, deg); }
    getCachedTiltHeading(alpha, beta, gamma, screenAngle) { return _getCachedTiltHeading(this.deps, alpha, beta, gamma, screenAngle); }
    handleOrientation(ev) { return _handleOrientation(this.deps, ev, this); }
    detectGravityPolaritySign() { return _detectGravityPolaritySign(this.deps); }
    handleDeviceMotionEvent(ev) { return _handleDeviceMotionEvent(this.deps, ev, this); }

    reset() {
      this._lastTickedHeadingDeg = null;
      if (this._ownedSensorProvider && typeof this._ownedSensorProvider.detach === 'function') {
        this._ownedSensorProvider.detach();
      }
    }

    dispose() {
      this.reset();
      if (this._ownedSensorProvider && typeof this._ownedSensorProvider.dispose === 'function') {
        this._ownedSensorProvider.dispose();
        this._ownedSensorProvider = null;
      }
    }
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

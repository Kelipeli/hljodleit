/**
 * @module engine/indoor-session
 * Pure, DOM-free indoor session geometry, sensor watchdog, suspended-motion
 * monitor, and soft drift-ceiling helpers wrapping IndoorPdrEngine and
 * IndoorTrackingController without modifying any movement mathematics.
 *
 * Extracted in Assignment 8D Wave 4 (ADR-001 Layer 2 reusable engine).
 */
(function (root) {
  'use strict';

  function isIndoorRoomActive(state) {
    return Boolean(
      state &&
      state.indoorPlayMode === 'room' &&
      state.indoorRoom &&
      Number.isFinite(state.indoorRoom.halfW) &&
      Number.isFinite(state.indoorRoom.halfL) &&
      state.indoorRoom.halfW >= 0.75 &&
      state.indoorRoom.halfL >= 0.75
    );
  }

  function isPlayerOutsideIndoorBounds(state, activeRadiusM = 5.0) {
    if (!state || state.mode !== 'indoor' || !state.player || !state.parkCenter) return false;
    const dx = state.player.x - state.parkCenter.x;
    const dy = state.player.y - state.parkCenter.y;
    if (isIndoorRoomActive(state)) {
      return Math.abs(dx) > state.indoorRoom.halfW || Math.abs(dy) > state.indoorRoom.halfL;
    }
    return Math.hypot(dx, dy) > activeRadiusM;
  }

  function getCurrentIndoorRoomGeometry(state) {
    return {
      playMode: isIndoorRoomActive(state) ? 'room' : 'radius',
      radiusM: Number(state && state.indoorRadiusM) || 3,
      room: state && state.indoorRoom ? { ...state.indoorRoom } : null
    };
  }

  function captureIndoorReference(state) {
    return {
      x: state.player.x,
      y: state.player.y,
      heading: state.player.heading,
      parkCenter: { x: state.parkCenter.x, y: state.parkCenter.y },
      roomGeometry: getCurrentIndoorRoomGeometry(state)
    };
  }

  function clampIndoorStepPosition(state, nextX, nextY, activeRadiusM) {
    if (isIndoorRoomActive(state)) {
      const capX = state.indoorRoom.halfW + 1.0;
      const capY = state.indoorRoom.halfL + 1.0;
      return {
        x: Math.max(state.parkCenter.x - capX, Math.min(state.parkCenter.x + capX, nextX)),
        y: Math.max(state.parkCenter.y - capY, Math.min(state.parkCenter.y + capY, nextY))
      };
    }
    const maxR = Math.max(1.0, (Number(activeRadiusM) || 5.0) * 1.25 + 0.5);
    const dx = nextX - state.parkCenter.x;
    const dy = nextY - state.parkCenter.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= maxR || dist <= 0) return { x: nextX, y: nextY };
    const scale = maxR / dist;
    return { x: state.parkCenter.x + dx * scale, y: state.parkCenter.y + dy * scale };
  }

  const MAX_GAP_WINDOW_SIZE = 32;
  const MIN_GAP_MS = 1000;

  function buildWatchdogResetPatch(now = 0) {
    return {
      indoorSensorWatchdogAnchorAt: now,
      lastMotionEventAt: 0,
      lastOrientationPacketAt: 0,
      lastGyroValidAt: 0,
      lastLeashHeadingDeg: null,
      indoorSensorGapWindow: []
    };
  }

  function buildWatchdogRearmPatch(now = 0) {
    return {
      indoorSensorWatchdogAnchorAt: now,
      indoorSensorGapWindow: []
    };
  }

  function evaluateMotionGap(anchorAt, now, prevAt) {
    const anchor = anchorAt || 0;
    if (prevAt > anchor && now > prevAt && (now - prevAt) > MIN_GAP_MS) {
      return { at: now, gapMs: now - prevAt };
    }
    return null;
  }

  class IndoorSessionController {
    constructor(deps = {}) {
      this.deps = deps;
      this.suspendedMotionMonitor = { lastAtMs: 0, accelStreak: 0, rotAccumDeg: 0 };
    }

    isIndoorRoomActive(state) { return isIndoorRoomActive(state); }
    isPlayerOutsideIndoorBounds(state, activeRadiusM) { return isPlayerOutsideIndoorBounds(state, activeRadiusM); }
    getCurrentIndoorRoomGeometry(state) { return getCurrentIndoorRoomGeometry(state); }
    captureIndoorReference(state) { return captureIndoorReference(state); }
    clampIndoorStepPosition(state, nextX, nextY, activeRadiusM) { return clampIndoorStepPosition(state, nextX, nextY, activeRadiusM); }
    buildWatchdogResetPatch(now = 0) { return buildWatchdogResetPatch(now); }
    buildWatchdogRearmPatch(now = 0) { return buildWatchdogRearmPatch(now); }
    evaluateMotionGap(anchorAt, now, prevAt) { return evaluateMotionGap(anchorAt, now, prevAt); }

    resetSuspendedMotionMonitor() {
      this.suspendedMotionMonitor.lastAtMs = 0;
      this.suspendedMotionMonitor.accelStreak = 0;
      this.suspendedMotionMonitor.rotAccumDeg = 0;
    }

    resetWatchdog(state, now = 0) {
      this.resetSuspendedMotionMonitor();
      const patch = buildWatchdogResetPatch(now);
      state.indoorSensorWatchdogAnchorAt = patch.indoorSensorWatchdogAnchorAt;
      state.lastMotionEventAt = patch.lastMotionEventAt;
      state.lastOrientationPacketAt = patch.lastOrientationPacketAt;
      state.lastGyroValidAt = patch.lastGyroValidAt;
      state.lastLeashHeadingDeg = patch.lastLeashHeadingDeg;
      if (Array.isArray(state.indoorSensorGapWindow)) state.indoorSensorGapWindow.length = 0;
      else state.indoorSensorGapWindow = patch.indoorSensorGapWindow;
      return patch;
    }

    rearmWatchdog(state, now = 0) {
      this.resetSuspendedMotionMonitor();
      const patch = buildWatchdogRearmPatch(now);
      state.indoorSensorWatchdogAnchorAt = patch.indoorSensorWatchdogAnchorAt;
      if (Array.isArray(state.indoorSensorGapWindow)) state.indoorSensorGapWindow.length = 0;
      else state.indoorSensorGapWindow = patch.indoorSensorGapWindow;
      return patch;
    }

    recordMotionGap(state, now, prevAt) {
      const entry = evaluateMotionGap(state.indoorSensorWatchdogAnchorAt, now, prevAt);
      if (entry) {
        if (!Array.isArray(state.indoorSensorGapWindow)) state.indoorSensorGapWindow = [];
        state.indoorSensorGapWindow.push(entry);
        if (state.indoorSensorGapWindow.length > MAX_GAP_WINDOW_SIZE) state.indoorSensorGapWindow.shift();
      }
      return entry;
    }

    reset() {
      this.resetSuspendedMotionMonitor();
    }

    dispose() {
      this.reset();
    }
  }

  function createIndoorSessionController(deps) {
    return new IndoorSessionController(deps);
  }

  const api = {
    MAX_GAP_WINDOW_SIZE,
    isIndoorRoomActive,
    isPlayerOutsideIndoorBounds,
    getCurrentIndoorRoomGeometry,
    captureIndoorReference,
    clampIndoorStepPosition,
    buildWatchdogResetPatch,
    buildWatchdogRearmPatch,
    evaluateMotionGap,
    IndoorSessionController,
    createIndoorSessionController
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.AudioGameEngine = root.AudioGameEngine || {};
    root.AudioGameEngine.IndoorSession = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

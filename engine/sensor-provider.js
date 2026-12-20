/**
 * @module engine/sensor-provider
 * Pure, DOM-free motion and orientation sensor permission & listener adapter.
 * Accepts an explicit window-like EventTarget so it runs identically in browsers
 * and Node.js tests, with symmetric attach/detach/dispose cleanup.
 *
 * Extracted in Assignment 8D Wave 4 (ADR-001 Layer 2 reusable engine).
 */
(function (root) {
  'use strict';

  function shortestAngleDiffDeg(a, b) {
    return ((b - a + 540) % 360) - 180;
  }

  function computeEulerHeadingDeg(alphaDeg, screenAngleDeg = 0) {
    const a = Number(alphaDeg);
    if (!Number.isFinite(a)) return null;
    const s = Number.isFinite(Number(screenAngleDeg)) ? Number(screenAngleDeg) : 0;
    return (((360 - a + s) % 360) + 360) % 360;
  }

  class SensorProvider {
    constructor(deps = {}) {
      this.windowRef = deps.windowRef || (typeof window !== 'undefined' ? window : null);
      this.onDeviceMotion = typeof deps.onDeviceMotion === 'function' ? deps.onDeviceMotion : null;
      this.onDeviceOrientation = typeof deps.onDeviceOrientation === 'function' ? deps.onDeviceOrientation : null;
      this.onDeviceOrientationAbsolute = typeof deps.onDeviceOrientationAbsolute === 'function' ? deps.onDeviceOrientationAbsolute : null;
      this.permissionState = { motion: 'unknown', orientation: 'unknown' };
      this.attached = false;
    }

    getMotionEventCtor() {
      const w = this.windowRef;
      if (w && w.DeviceMotionEvent && (typeof w.DeviceMotionEvent === 'function' || typeof w.DeviceMotionEvent === 'object')) {
        return w.DeviceMotionEvent;
      }
      if (w && 'DeviceMotionEvent' in w) return null;
      if (typeof DeviceMotionEvent !== 'undefined' && DeviceMotionEvent) return DeviceMotionEvent;
      return null;
    }

    getOrientationEventCtor() {
      const w = this.windowRef;
      if (w && w.DeviceOrientationEvent && (typeof w.DeviceOrientationEvent === 'function' || typeof w.DeviceOrientationEvent === 'object')) {
        return w.DeviceOrientationEvent;
      }
      if (w && 'DeviceOrientationEvent' in w) return null;
      if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent) return DeviceOrientationEvent;
      return null;
    }

    needsPermissionPrompt() {
      const dm = this.getMotionEventCtor();
      const dor = this.getOrientationEventCtor();
      return Boolean(
        (dm && typeof dm.requestPermission === 'function') ||
        (dor && typeof dor.requestPermission === 'function')
      );
    }

    async requestMotionPermission() {
      const dm = this.getMotionEventCtor();
      if (!dm) return { status: 'unsupported', error: null };
      if (typeof dm.requestPermission !== 'function') return { status: 'granted', error: null };
      try {
        const res = await dm.requestPermission();
        return { status: res || 'denied', error: null };
      } catch (err) {
        return { status: 'denied', error: String((err && err.message) || err || 'permission_error') };
      }
    }

    async requestOrientationPermission(motionStatus = 'unknown') {
      const dor = this.getOrientationEventCtor();
      if (!dor) return { status: 'unsupported', error: null };
      if (typeof dor.requestPermission !== 'function') return { status: 'granted', error: null };
      if (motionStatus === 'denied') return { status: 'denied', error: null };
      try {
        const res = await dor.requestPermission();
        return { status: res || 'denied', error: null };
      } catch (err) {
        // If DeviceMotionEvent already succeeded, iOS has already granted the shared Motion & Orientation permission.
        const fallbackStatus = motionStatus === 'granted' ? 'granted' : 'denied';
        return { status: fallbackStatus, error: String((err && err.message) || err || 'permission_error') };
      }
    }

    async requestPermissions(override = null) {
      if (override && typeof override === 'object') {
        this.permissionState = {
          motion: override.motion || 'granted',
          orientation: override.orientation || 'granted'
        };
        return { ...this.permissionState };
      }
      const motionRes = await this.requestMotionPermission();
      // Sequential await avoids iOS Safari silently dropping the second prompt.
      const orientRes = await this.requestOrientationPermission(motionRes.status);
      const out = { motion: motionRes.status, orientation: orientRes.status };
      if (motionRes.error) out.motionError = motionRes.error;
      if (orientRes.error) out.orientationError = orientRes.error;
      this.permissionState = { motion: out.motion, orientation: out.orientation };
      return out;
    }

    attach() {
      const w = this.windowRef;
      if (!w || typeof w.addEventListener !== 'function') return false;
      this.detach();
      if (this.onDeviceOrientationAbsolute) {
        w.addEventListener('deviceorientationabsolute', this.onDeviceOrientationAbsolute, true);
      }
      if (this.onDeviceOrientation) {
        w.addEventListener('deviceorientation', this.onDeviceOrientation, true);
      }
      if (this.onDeviceMotion) {
        w.addEventListener('devicemotion', this.onDeviceMotion);
      }
      this.attached = true;
      return true;
    }

    detach() {
      const w = this.windowRef;
      if (!w || typeof w.removeEventListener !== 'function') {
        this.attached = false;
        return false;
      }
      if (this.onDeviceOrientationAbsolute) {
        w.removeEventListener('deviceorientationabsolute', this.onDeviceOrientationAbsolute, true);
      }
      if (this.onDeviceOrientation) {
        w.removeEventListener('deviceorientation', this.onDeviceOrientation, true);
      }
      if (this.onDeviceMotion) {
        w.removeEventListener('devicemotion', this.onDeviceMotion);
      }
      this.attached = false;
      return true;
    }

    reset() {
      this.detach();
      this.permissionState = { motion: 'unknown', orientation: 'unknown' };
    }

    dispose() {
      this.reset();
      this.onDeviceMotion = null;
      this.onDeviceOrientation = null;
      this.onDeviceOrientationAbsolute = null;
      this.windowRef = null;
    }
  }

  function createSensorProvider(deps) {
    return new SensorProvider(deps);
  }

  const api = {
    SensorProvider,
    createSensorProvider,
    shortestAngleDiffDeg,
    computeEulerHeadingDeg
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.AudioGameEngine = root.AudioGameEngine || {};
    root.AudioGameEngine.SensorProvider = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

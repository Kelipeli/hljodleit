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
      if (w && typeof w.DeviceMotionEvent === 'function') return w.DeviceMotionEvent;
      if (typeof DeviceMotionEvent === 'function') return DeviceMotionEvent;
      return null;
    }

    getOrientationEventCtor() {
      const w = this.windowRef;
      if (w && typeof w.DeviceOrientationEvent === 'function') return w.DeviceOrientationEvent;
      if (typeof DeviceOrientationEvent === 'function') return DeviceOrientationEvent;
      return null;
    }

    async requestPermissions(override = null) {
      if (override && typeof override === 'object') {
        this.permissionState = {
          motion: override.motion || 'granted',
          orientation: override.orientation || 'granted'
        };
        return { ...this.permissionState };
      }
      const dm = this.getMotionEventCtor();
      const dor = this.getOrientationEventCtor();
      const out = { motion: 'granted', orientation: 'granted' };
      if (!dm) {
        out.motion = 'unsupported';
      } else if (typeof dm.requestPermission === 'function') {
        try {
          out.motion = await dm.requestPermission();
        } catch (err) {
          out.motion = 'denied';
          out.motionError = String((err && err.message) || err || 'permission_error');
        }
      }
      // Sequential await avoids iOS Safari silently dropping the second prompt.
      if (!dor) {
        out.orientation = 'unsupported';
      } else if (typeof dor.requestPermission === 'function') {
        try {
          out.orientation = await dor.requestPermission();
        } catch (err) {
          out.orientation = 'denied';
          out.orientationError = String((err && err.message) || err || 'permission_error');
        }
      }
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

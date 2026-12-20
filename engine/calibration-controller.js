/**
 * @module engine/calibration-controller
 * Pure, DOM-free personal stride calibration state machine and indoor room
 * geometry validator. Rejects implausible raw measurements before clamping.
 *
 * Extracted in Assignment 8D Wave 4 (ADR-001 Layer 2 reusable engine).
 */
(function (root) {
  'use strict';

  const STRIDE_PRESETS = Object.freeze({
    under6: 0.38,
    child_young: 0.44,
    child_older: 0.52,
    adult: 0.66
  });

  const STRIDE_BOUNDS = Object.freeze({
    minM: 0.32,
    maxM: 0.85,
    minSteps: 3,
    defaultTargetDistM: 5.0,
    minSwingRef: 1.2,
    maxSwingRef: 10.0
  });

  const ROOM_BOUNDS = Object.freeze({
    minSideM: 1.5,
    maxSideM: 25.0,
    minRadiusM: 2.0,
    maxRadiusM: 20.0,
    minCatchM: 0.8,
    maxCatchM: 1.5,
    safeMarginRatio: 0.90
  });

  function floorDecimeter(valM) {
    const n = Number(valM);
    if (!Number.isFinite(n)) return 0;
    return Math.floor(n * 10) / 10;
  }

  function validateIndoorCalibration(config) {
    const cfg = config || {};
    const capR = Math.max(ROOM_BOUNDS.minCatchM, Math.min(ROOM_BOUNDS.maxCatchM, cfg.indoorCatchRadiusM || 1.0));
    if (cfg.indoorPlayMode === 'room') {
      const room = cfg.indoorRoom || {};
      const w = Number(room.widthM);
      const l = Number(room.lengthM);
      if (!Number.isFinite(w) || !Number.isFinite(l) || w < ROOM_BOUNDS.minSideM || l < ROOM_BOUNDS.minSideM || w > ROOM_BOUNDS.maxSideM || l > ROOM_BOUNDS.maxSideM) {
        return { valid: false, reason: 'invalid_room_dimensions' };
      }
      const maxSafeCorner = Math.hypot((w / 2) * ROOM_BOUNDS.safeMarginRatio, (l / 2) * ROOM_BOUNDS.safeMarginRatio);
      if (maxSafeCorner <= capR) {
        return { valid: false, reason: 'space_too_small_for_capture_radius' };
      }
      return { valid: true, reason: null };
    }
    const r = Number(cfg.indoorRadiusM);
    if (!Number.isFinite(r) || r < ROOM_BOUNDS.minRadiusM || r > ROOM_BOUNDS.maxRadiusM || (r * ROOM_BOUNDS.safeMarginRatio) <= capR) {
      return { valid: false, reason: 'invalid_radius' };
    }
    return { valid: true, reason: null };
  }

  function evaluateMeasuredStride(targetDistM, steps, stepSwings = []) {
    const nSteps = Number(steps) || 0;
    if (nSteps < STRIDE_BOUNDS.minSteps) {
      return { ok: false, reason: 'too_few_steps', steps: nSteps };
    }
    const dist = Number(targetDistM) || STRIDE_BOUNDS.defaultTargetDistM;
    const rawMeasured = dist / nSteps;
    if (!Number.isFinite(rawMeasured) || rawMeasured < STRIDE_BOUNDS.minM || rawMeasured > STRIDE_BOUNDS.maxM) {
      return { ok: false, reason: 'implausible', steps: nSteps, rawMeasured };
    }
    const measured = Math.round(rawMeasured * 100) / 100;
    const rawSwings = Array.isArray(stepSwings)
      ? stepSwings.filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0.4).sort((a, b) => a - b)
      : [];
    const medianSwing = rawSwings.length > 0 ? rawSwings[Math.floor(rawSwings.length / 2)] : null;
    const personalSwingRef = medianSwing !== null
      ? Math.min(STRIDE_BOUNDS.maxSwingRef, Math.max(STRIDE_BOUNDS.minSwingRef, Math.round(medianSwing * 100) / 100))
      : null;
    return { ok: true, steps: nSteps, rawMeasured, measuredStrideM: measured, personalSwingRef };
  }

  class CalibrationController {
    constructor(deps = {}) {
      this.targetDistM = Number(deps.targetDistM) || STRIDE_BOUNDS.defaultTargetDistM;
      this.sessionId = 0;
      this.reset();
    }

    startPending() {
      this.sessionId += 1;
      this.session = { active: false, pending: true, sessionId: this.sessionId, steps: 0, targetDistM: this.targetDistM, stepSwings: [] };
      return this.session;
    }

    activate(sessionId) {
      if (!this.session || this.session.sessionId !== sessionId || !this.session.pending) return null;
      this.session = { active: true, pending: false, sessionId, steps: 0, targetDistM: this.targetDistM, stepSwings: [] };
      return this.session;
    }

    recordStep(swingVal = null) {
      if (!this.session || !this.session.active) return false;
      this.session.steps += 1;
      if (typeof swingVal === 'number' && Number.isFinite(swingVal) && swingVal >= 0.4) {
        this.session.stepSwings.push(swingVal);
      }
      return true;
    }

    finish() {
      if (!this.session || !this.session.active) return { ok: false, reason: 'not_active' };
      const res = evaluateMeasuredStride(this.session.targetDistM, this.session.steps, this.session.stepSwings);
      if (res.ok) this.session.active = false;
      return res;
    }

    cancel() {
      this.sessionId += 1;
      this.session = { active: false, pending: false, sessionId: this.sessionId, steps: 0, targetDistM: this.targetDistM, stepSwings: [] };
      return this.session;
    }

    reset() {
      this.session = { active: false, pending: false, sessionId: this.sessionId, steps: 0, targetDistM: this.targetDistM, stepSwings: [] };
    }

    dispose() {
      this.reset();
    }
  }

  function createCalibrationController(deps) {
    return new CalibrationController(deps);
  }

  const api = {
    STRIDE_PRESETS,
    STRIDE_BOUNDS,
    ROOM_BOUNDS,
    floorDecimeter,
    validateIndoorCalibration,
    evaluateMeasuredStride,
    CalibrationController,
    createCalibrationController
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.AudioGameEngine = root.AudioGameEngine || {};
    root.AudioGameEngine.CalibrationController = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

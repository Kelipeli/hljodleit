/**
 * @module engine/outdoor-session
 * Pure, DOM-free outdoor GPS session policy helpers: readiness thresholds,
 * readiness state classification, OSM query radius clamping, and offline trail
 * pack window policies. Zero changes to GPS filtering mathematics.
 *
 * Extracted in Assignment 8D Wave 4 (ADR-001 Layer 2 reusable engine).
 */
(function (root) {
  'use strict';

  const GPS_THRESHOLDS = Object.freeze({
    gameplayMaxAgeMs: 18000,
    gameplayMaxAccM: 50,
    recordingMaxAgeMs: 10000,
    recordingMaxAccM: 25
  });

  function computeOsmQueryRadius(playRadiusM) {
    const r = Number(playRadiusM) || 35;
    return Math.min(280, Math.max(85, Math.round(r * 2.2)));
  }

  function shouldSlideOfflinePack(distFromLastAnchorM, thresholdM = 65) {
    return Number.isFinite(distFromLastAnchorM) && distFromLastAnchorM >= thresholdM;
  }

  function isOutsideOfflinePack(distFromPackOriginM, packRadiusM, bufferM = 300) {
    return Number.isFinite(distFromPackOriginM) && Number.isFinite(packRadiusM) && distFromPackOriginM > (packRadiusM + bufferM);
  }

  function getGpsReadinessState(state, nowMs, opts = {}) {
    if (!state || state.mode !== 'gps') {
      return { ready: true, status: 'not_applicable', ageMs: 0, acc: null };
    }
    const forRecording = Boolean(opts && opts.forRecording);
    const maxAgeMs = forRecording ? GPS_THRESHOLDS.recordingMaxAgeMs : GPS_THRESHOLDS.gameplayMaxAgeMs;
    const maxAccM = forRecording ? GPS_THRESHOLDS.recordingMaxAccM : GPS_THRESHOLDS.gameplayMaxAccM;
    const now = Number(nowMs) || 0;
    const ageMs = state.lastGpsTrustedObsAt > 0
      ? Math.max(0, now - state.lastGpsTrustedObsAt + (state.gpsReceiptLagMs || 0))
      : Infinity;
    const acc = state.gpsAccuracy;
    if (state.gpsSignalLost) {
      return { ready: false, status: 'signal_lost', ageMs, acc };
    }
    if (!state.gpsOrigin || state.lastGpsTrustedObsAt <= 0) {
      return { ready: false, status: 'waiting_fix', ageMs, acc };
    }
    if (state.gpsPendingConfirm && (now - state.gpsPendingConfirm.ts) <= 12000) {
      return { ready: false, status: 'recovering', ageMs, acc };
    }
    if (state.gpsInterferenceRecovery && (now - state.gpsInterferenceRecovery.lastTs) <= 12000) {
      return { ready: false, status: 'recovering', ageMs, acc };
    }
    const hasActiveRecoveryElig = Boolean(
      state.gpsRecoveryEligibility &&
      now <= state.gpsRecoveryEligibility.expiresAtMs &&
      state.gpsRecoveryEligibility.trustedFollowups < 3
    );
    if (hasActiveRecoveryElig && state.gpsContradiction && state.gpsContradiction.count >= 2 && (now - state.gpsContradiction.lastTs) <= 12000) {
      return { ready: false, status: 'recovering', ageMs, acc };
    }
    if (typeof acc === 'number' && Number.isFinite(acc) && acc > maxAccM) {
      return { ready: false, status: 'poor_accuracy', ageMs, acc };
    }
    if (ageMs > maxAgeMs) {
      return { ready: false, status: 'stale', ageMs, acc };
    }
    return { ready: true, status: 'ready', ageMs, acc };
  }

  class OutdoorSessionController {
    constructor(deps = {}) {
      this.deps = deps;
      this.osmFetchSeq = 0;
      this.gpsSessionSeq = 0;
    }

    nextOsmFetchSeq() { return ++this.osmFetchSeq; }
    getOsmFetchSeq() { return this.osmFetchSeq; }
    nextGpsSessionSeq() { return ++this.gpsSessionSeq; }
    getGpsSessionSeq() { return this.gpsSessionSeq; }
    computeOsmQueryRadius(playRadiusM) { return computeOsmQueryRadius(playRadiusM); }
    shouldSlideOfflinePack(distM, thresholdM) { return shouldSlideOfflinePack(distM, thresholdM); }
    isOutsideOfflinePack(distM, packRadiusM, bufferM) { return isOutsideOfflinePack(distM, packRadiusM, bufferM); }
    getGpsReadinessState(state, nowEpochMs, opts) { return getGpsReadinessState(state, nowEpochMs, opts); }

    reset() {
      this.osmFetchSeq += 1;
      this.gpsSessionSeq += 1;
    }

    dispose() {
      this.reset();
    }
  }

  function createOutdoorSessionController(deps) {
    return new OutdoorSessionController(deps);
  }

  const api = {
    GPS_THRESHOLDS,
    computeOsmQueryRadius,
    shouldSlideOfflinePack,
    isOutsideOfflinePack,
    getGpsReadinessState,
    OutdoorSessionController,
    createOutdoorSessionController
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.AudioGameEngine = root.AudioGameEngine || {};
    root.AudioGameEngine.OutdoorSession = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

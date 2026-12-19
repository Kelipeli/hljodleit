// =========================================================================
// AudioGameEngine.TrackingConfidence
// Centralised indoor tracking confidence & physical reference state machine.
// Zero external dependencies, zero DOM/audio/gameplay coupling.
// Works in Browser (<script>) and Node.js (require).
// =========================================================================
(function (root) {
  'use strict';

  // Conservative engineering heuristic: mobile OSes often halt devicemotion
  // delivery completely while an app is backgrounded. Suspensions at or above
  // this duration without motion samples are treated as missing sensor coverage
  // rather than proof that the player remained stationary.
  const DEFAULT_PROLONGED_BACKGROUND_CONFIRM_MS = 15000;

  function cloneRoomGeometry(geom) {
    if (!geom || typeof geom !== 'object') return null;
    const room = geom.room && typeof geom.room === 'object'
      ? {
          widthM: Number(geom.room.widthM) || 0,
          lengthM: Number(geom.room.lengthM) || 0,
          originX: Number(geom.room.originX) || 0,
          originY: Number(geom.room.originY) || 0,
          headingDeg: Number(geom.room.headingDeg) || 0,
          calibrated: Boolean(geom.room.calibrated)
        }
      : null;
    return {
      playMode: geom.playMode === 'room' ? 'room' : 'radius',
      radiusM: Number(geom.radiusM) || 0,
      room
    };
  }

  function isValidReference(ref) {
    if (!ref || typeof ref !== 'object') return false;
    if (!Number.isFinite(ref.x) || !Number.isFinite(ref.y) || !Number.isFinite(ref.heading)) return false;
    const pc = ref.parkCenter;
    if (!pc || typeof pc !== 'object' || !Number.isFinite(pc.x) || !Number.isFinite(pc.y)) return false;
    return true;
  }

  function cloneReference(ref) {
    if (!isValidReference(ref)) return null;
    return {
      x: Number(ref.x),
      y: Number(ref.y),
      heading: Number(ref.heading),
      parkCenter: { x: Number(ref.parkCenter.x), y: Number(ref.parkCenter.y) },
      roomGeometry: cloneRoomGeometry(ref.roomGeometry),
      valid: true
    };
  }

  function isRoomGeometryCompatible(savedGeom, currentGeom) {
    if (!savedGeom || !currentGeom) return true;
    const aMode = savedGeom.playMode === 'room' ? 'room' : 'radius';
    const bMode = currentGeom.playMode === 'room' ? 'room' : 'radius';
    if (aMode !== bMode) return false;
    if (aMode === 'radius') {
      return Math.abs((Number(savedGeom.radiusM) || 0) - (Number(currentGeom.radiusM) || 0)) < 0.01;
    }
    const ra = savedGeom.room;
    const rb = currentGeom.room;
    if (!ra || !rb) return false;
    return Math.abs(ra.widthM - rb.widthM) < 0.01 && Math.abs(ra.lengthM - rb.lengthM) < 0.01;
  }

  class IndoorTrackingController {
    constructor(opts = {}) {
      const threshold = Number(opts.prolongedBackgroundMs);
      this.prolongedBackgroundMs = Number.isFinite(threshold) && threshold > 0
        ? threshold
        : DEFAULT_PROLONGED_BACKGROUND_CONFIRM_MS;
      this.reset();
    }

    reset() {
      this._state = {
        confidence: 'reliable', // 'reliable' | 'interrupted' | 'confirm_required'
        sessionActive: false,
        modeActive: true,
        paused: false,
        hidden: false,
        hiddenAtMs: null,
        unobservedMotion: false,
        missingSensorCoverage: false,
        reason: null,
        reference: null
      };
      return this.getSnapshot();
    }

    hasValidReference() {
      return Boolean(this._state.reference && this._state.reference.valid && isValidReference(this._state.reference));
    }

    isConfirmationRequired() {
      return Boolean(this._state.modeActive && this._state.confidence === 'confirm_required');
    }

    isMovementAllowed() {
      return Boolean(
        this._state.modeActive &&
        this._state.confidence === 'reliable' &&
        !this._state.paused &&
        !this._state.hidden
      );
    }

    canConfirmStationary() {
      return Boolean(this._state.modeActive && this._state.sessionActive && this.hasValidReference());
    }

    getConfidence() {
      return this._state.confidence;
    }

    getReference() {
      return cloneReference(this._state.reference);
    }

    getSnapshot() {
      const s = this._state;
      return {
        confidence: s.confidence,
        sessionActive: s.sessionActive,
        modeActive: s.modeActive,
        paused: s.paused,
        hidden: s.hidden,
        hiddenAtMs: s.hiddenAtMs,
        unobservedMotion: s.unobservedMotion,
        missingSensorCoverage: s.missingSensorCoverage,
        reason: s.reason,
        hasValidReference: this.hasValidReference(),
        canConfirmStationary: this.canConfirmStationary(),
        confirmationRequired: this.isConfirmationRequired(),
        movementAllowed: this.isMovementAllowed(),
        reference: cloneReference(s.reference)
      };
    }

    establishSession(reference, nowMs = 0) {
      const cloned = cloneReference(reference);
      this._state.modeActive = true;
      this._state.paused = false;
      this._state.hidden = false;
      this._state.hiddenAtMs = null;
      this._state.unobservedMotion = false;
      this._state.missingSensorCoverage = false;
      if (!cloned) {
        this._state.sessionActive = false;
        this._state.reference = null;
        this._state.confidence = 'confirm_required';
        this._state.reason = 'no_valid_reference';
      } else {
        this._state.sessionActive = true;
        this._state.reference = cloned;
        this._state.confidence = 'reliable';
        this._state.reason = null;
      }
      return this.getSnapshot();
    }

    updateLiveReference(reference) {
      const s = this._state;
      if (!s.modeActive || !s.sessionActive || s.confidence !== 'reliable' || s.paused || s.hidden) {
        return false;
      }
      const cloned = cloneReference(reference);
      if (!cloned) return false;
      s.reference = cloned;
      return true;
    }

    invalidateReference(reason = 'reference_discarded') {
      const s = this._state;
      s.reference = null;
      if (s.sessionActive) {
        s.confidence = 'confirm_required';
        s.reason = reason;
      }
      return this.getSnapshot();
    }

    onPause(nowMs = 0, liveReference = null) {
      const s = this._state;
      if (!s.modeActive || !s.sessionActive) return this.getSnapshot();
      if (s.confidence === 'reliable' && !s.paused && !s.hidden && liveReference) {
        const cloned = cloneReference(liveReference);
        if (cloned) s.reference = cloned;
      }
      s.paused = true;
      if (s.confidence !== 'confirm_required') {
        s.confidence = 'interrupted';
      }
      return this.getSnapshot();
    }

    onResume(nowMs = 0) {
      const s = this._state;
      if (!s.modeActive || !s.sessionActive) return this.getSnapshot();
      s.paused = false;
      if (s.hidden) {
        if (s.confidence !== 'confirm_required') s.confidence = 'interrupted';
        return this.getSnapshot();
      }
      if (!this.hasValidReference()) {
        s.confidence = 'confirm_required';
        s.reason = 'no_valid_reference';
      } else if (s.confidence === 'confirm_required') {
        // Preserve existing unresolved confirmation
      } else if (s.unobservedMotion) {
        s.confidence = 'confirm_required';
        s.reason = 'unobserved_pause_motion';
      } else if (s.missingSensorCoverage) {
        s.confidence = 'confirm_required';
        s.reason = 'prolonged_background_no_sensors';
      } else {
        s.confidence = 'reliable';
        s.reason = null;
      }
      return this.getSnapshot();
    }

    onBackgroundEntry(nowMs = 0, liveReference = null) {
      const s = this._state;
      if (!s.modeActive || !s.sessionActive) return this.getSnapshot();
      if (s.confidence === 'reliable' && !s.paused && !s.hidden && liveReference) {
        const cloned = cloneReference(liveReference);
        if (cloned) s.reference = cloned;
      }
      s.hidden = true;
      if (!Number.isFinite(s.hiddenAtMs) && Number.isFinite(nowMs)) {
        s.hiddenAtMs = nowMs;
      }
      // Never clear unobservedMotion or missingSensorCoverage when another interruption begins
      if (s.confidence !== 'confirm_required') {
        s.confidence = 'interrupted';
      }
      return this.getSnapshot();
    }

    onForegroundReturn(nowMs = 0) {
      const s = this._state;
      const hiddenDurMs = (s.hidden && Number.isFinite(s.hiddenAtMs) && Number.isFinite(nowMs))
        ? Math.max(0, nowMs - s.hiddenAtMs)
        : 0;
      s.hidden = false;
      s.hiddenAtMs = null;
      if (!s.modeActive || !s.sessionActive) {
        return { hiddenDurMs, enteredConfirmation: false, state: this.getSnapshot() };
      }
      const prevConf = s.confidence;
      if (hiddenDurMs >= this.prolongedBackgroundMs) {
        s.missingSensorCoverage = true;
      }
      if (!this.hasValidReference()) {
        s.confidence = 'confirm_required';
        s.reason = 'no_valid_reference';
      } else if (s.confidence === 'confirm_required') {
        // Preserve unresolved confirmation
      } else if (s.unobservedMotion) {
        s.confidence = 'confirm_required';
        s.reason = 'unobserved_background_motion';
      } else if (s.missingSensorCoverage) {
        s.confidence = 'confirm_required';
        s.reason = 'prolonged_background_no_sensors';
      } else if (s.paused) {
        s.confidence = 'interrupted';
      } else {
        s.confidence = 'reliable';
        s.reason = null;
      }
      return {
        hiddenDurMs,
        enteredConfirmation: prevConf !== 'confirm_required' && s.confidence === 'confirm_required',
        state: this.getSnapshot()
      };
    }

    onObservedMotionWhileSuspended(nowMs = 0) {
      const s = this._state;
      if (!s.modeActive || !s.sessionActive) return this.getSnapshot();
      if (s.paused || s.hidden || s.confidence === 'interrupted') {
        s.unobservedMotion = true;
        if (s.confidence !== 'confirm_required') {
          s.confidence = 'interrupted';
        }
      }
      return this.getSnapshot();
    }

    onMissingSensorCoverage(nowMs = 0, reason = 'missing_sensor_coverage') {
      const s = this._state;
      if (!s.modeActive || !s.sessionActive) return this.getSnapshot();
      s.missingSensorCoverage = true;
      if (!s.paused && !s.hidden) {
        s.confidence = 'confirm_required';
        s.reason = reason;
      } else if (s.confidence !== 'confirm_required') {
        s.confidence = 'interrupted';
      }
      return this.getSnapshot();
    }

    onRestart(nowMs = 0) {
      const s = this._state;
      if (!s.modeActive) return { enteredConfirmation: false, state: this.getSnapshot() };
      const prevConf = s.confidence;
      s.paused = false;
      if (!s.sessionActive || !this.hasValidReference()) {
        s.confidence = 'confirm_required';
        s.reason = 'no_valid_reference';
      } else if (s.confidence === 'confirm_required') {
        // Preserve existing unresolved confirmation
      } else if (s.unobservedMotion) {
        s.confidence = 'confirm_required';
        s.reason = 'unobserved_pause_motion';
      } else if (s.missingSensorCoverage || s.hidden) {
        s.confidence = 'confirm_required';
        s.reason = 'restart_unresolved';
      } else {
        s.confidence = 'reliable';
        s.reason = null;
      }
      return {
        enteredConfirmation: prevConf !== 'confirm_required' && s.confidence === 'confirm_required',
        state: this.getSnapshot()
      };
    }

    confirmStationary(nowMs = 0, opts = {}) {
      const s = this._state;
      if (!s.modeActive) {
        return { ok: false, reason: 'mode_inactive', reference: null, state: this.getSnapshot() };
      }
      if (s.hidden) {
        return { ok: false, reason: 'app_hidden', reference: null, state: this.getSnapshot() };
      }
      if (!s.sessionActive || !this.hasValidReference()) {
        return { ok: false, reason: 'no_valid_reference', reference: null, state: this.getSnapshot() };
      }
      if (opts && typeof opts.isRunning === 'boolean') {
        s.paused = !opts.isRunning;
      }
      s.unobservedMotion = false;
      s.missingSensorCoverage = false;
      s.confidence = 'reliable';
      s.reason = null;
      return { ok: true, reason: null, reference: cloneReference(s.reference), state: this.getSnapshot() };
    }

    recenterExplicit(reference, nowMs = 0, opts = {}) {
      const s = this._state;
      if (!s.modeActive) {
        return { ok: false, reason: 'mode_inactive', reference: null, state: this.getSnapshot() };
      }
      const cloned = cloneReference(reference);
      if (!cloned) {
        return { ok: false, reason: 'invalid_reference', reference: null, state: this.getSnapshot() };
      }
      s.sessionActive = true;
      if (opts && typeof opts.isRunning === 'boolean') {
        s.paused = !opts.isRunning;
      }
      s.reference = cloned;
      s.unobservedMotion = false;
      s.missingSensorCoverage = false;
      s.confidence = 'reliable';
      s.reason = null;
      return { ok: true, reason: null, reference: cloneReference(s.reference), state: this.getSnapshot() };
    }

    onModeDeactivated(nowMs = 0, liveReference = null) {
      const s = this._state;
      if (s.modeActive && s.sessionActive && liveReference) {
        // Snapshot the last indoor coordinates before another mode overwrites shared player state,
        // but never resurrect an explicitly invalidated reference.
        if (s.confidence === 'reliable' && this.hasValidReference()) {
          const cloned = cloneReference(liveReference);
          if (cloned) s.reference = cloned;
        }
      }
      s.modeActive = false;
      return this.getSnapshot();
    }

    onModeRestored(nowMs = 0, opts = {}) {
      const s = this._state;
      const freshCenterStart = Boolean(opts && opts.freshCenterStart);
      if (freshCenterStart) {
        const snap = this.establishSession(opts.freshReference, nowMs);
        return {
          restoredReference: snap.reference,
          requiresConfirmation: snap.confirmationRequired,
          canConfirmStationary: snap.canConfirmStationary,
          state: snap
        };
      }
      s.modeActive = true;
      if (opts && typeof opts.isRunning === 'boolean') {
        s.paused = !opts.isRunning;
      }
      if (!s.sessionActive) {
        s.confidence = 'reliable';
        s.reason = null;
        return {
          restoredReference: null,
          requiresConfirmation: false,
          canConfirmStationary: false,
          state: this.getSnapshot()
        };
      }
      const compatible = this.hasValidReference() &&
        isRoomGeometryCompatible(s.reference.roomGeometry, opts ? opts.currentRoomGeometry : null);
      if (!compatible) {
        s.reference = null;
        s.confidence = 'confirm_required';
        s.reason = 'no_valid_reference';
        return {
          restoredReference: null,
          requiresConfirmation: true,
          canConfirmStationary: false,
          state: this.getSnapshot()
        };
      }
      // Returning to an existing indoor session after leaving indoor mode cannot assume stationary position.
      s.missingSensorCoverage = true;
      if (s.confidence !== 'confirm_required') {
        s.confidence = 'confirm_required';
        s.reason = 'mode_restored_unresolved';
      }
      return {
        restoredReference: cloneReference(s.reference),
        requiresConfirmation: true,
        canConfirmStationary: true,
        state: this.getSnapshot()
      };
    }

    terminateSession() {
      const modeActive = this._state.modeActive;
      this.reset();
      this._state.modeActive = modeActive;
      return this.getSnapshot();
    }
  }

  /**
   * Pure 4-state (x, y, heading, gyroBias) indoor dead-reckoning uncertainty propagator.
   * Tracks honest position & heading uncertainty without claiming physical wall detection.
   * Position-only recenter zeroes (x, y) variance while preserving heading & bias covariance.
   */
  class CovarianceDriftLeash {
    constructor(opts = {}) {
      this.sigmaPos0 = Number.isFinite(opts.sigmaPos0) ? opts.sigmaPos0 : 0.15;
      this.sigmaHeading0Rad = ((Number.isFinite(opts.sigmaHeading0Deg) ? opts.sigmaHeading0Deg : 4.0) * Math.PI) / 180;
      this.sigmaHeadingRecenterRad = ((Number.isFinite(opts.sigmaHeadingRecenterDeg) ? opts.sigmaHeadingRecenterDeg : 12.0) * Math.PI) / 180;
      this.sigmaBias0RadPerS = ((Number.isFinite(opts.gyroBiasDps) ? opts.gyroBiasDps : 0.35) * Math.PI) / 180;
      this.gyroArwRadPerSqrtS = ((Number.isFinite(opts.gyroArwDegPerSqrtS) ? opts.gyroArwDegPerSqrtS : 0.5) * Math.PI) / 180;
      this.turnScaleErr = Number.isFinite(opts.turnScaleErr) ? opts.turnScaleErr : 0.025;
      this.stepAlongFrac = Number.isFinite(opts.stepAlongFrac) ? opts.stepAlongFrac : 0.14;
      this.stepCrossFrac = Number.isFinite(opts.stepCrossFrac) ? opts.stepCrossFrac : 0.06;
      this.strideScaleFrac = Number.isFinite(opts.strideScaleFrac) ? opts.strideScaleFrac : 0.12;
      this.compassSigmaRad = ((Number.isFinite(opts.compassSigmaDeg) ? opts.compassSigmaDeg : 15.0) * Math.PI) / 180;
      this.resetSession(0);
    }

    resetSession(nowMs = 0) {
      this._resetInternal(nowMs, true, true);
    }

    resetPositionOnly(nowMs = 0) {
      this._resetInternal(nowMs, false, false);
    }

    resetPositionAndHeading(nowMs = 0) {
      this._resetInternal(nowMs, true, false);
    }

    _resetInternal(nowMs, headingReset, isSessionStart) {
      this.lastAnchorMs = Number.isFinite(nowMs) ? nowMs : 0;
      this.stepsSinceAnchor = 0;
      this.distWalkedM = 0;
      this.dxNet = 0;
      this.dyNet = 0;
      const p0 = this.sigmaPos0 * this.sigmaPos0;
      const b0 = this.sigmaBias0RadPerS * this.sigmaBias0RadPerS;
      if (!this.P || isSessionStart) {
        const th0 = this.sigmaHeading0Rad * this.sigmaHeading0Rad;
        this.P = [
          [p0, 0, 0, 0],
          [0, p0, 0, 0],
          [0, 0, th0, 0],
          [0, 0, 0, b0]
        ];
      } else {
        const prevTh = this.P[2][2];
        const prevB = this.P[3][3];
        const prevThB = this.P[2][3];
        const th = headingReset ? (this.sigmaHeadingRecenterRad * this.sigmaHeadingRecenterRad) : prevTh;
        const thB = headingReset ? 0 : prevThB;
        this.P = [
          [p0, 0, 0, 0],
          [0, p0, 0, 0],
          [0, 0, th, thB],
          [0, 0, thB, prevB]
        ];
      }
      this._syncOutputs();
    }

    _syncOutputs() {
      const netDist = Math.hypot(this.dxNet, this.dyNet);
      const scaleVar = (this.strideScaleFrac * netDist) * (this.strideScaleFrac * netDist);
      this.sigmaPosM = Math.sqrt(Math.max(0, this.P[0][0] + this.P[1][1] + scaleVar));
      this.sigmaHeadingRad = Math.min(Math.PI, Math.sqrt(Math.max(0, this.P[2][2])));
      this.sigmaHeadingDeg = (this.sigmaHeadingRad * 180) / Math.PI;
    }

    onTime(dtSec, { moving = false, headingSource = 'gyro', dTurnRad = 0 } = {}) {
      if (!Number.isFinite(dtSec) || dtSec <= 0) return;
      const P = this.P;
      if (headingSource === 'gyro') {
        const effDt = moving ? dtSec : dtSec * 0.15;
        for (let i = 0; i < 4; i++) P[i][2] += P[i][3] * effDt;
        for (let j = 0; j < 4; j++) P[2][j] += P[3][j] * effDt;
        const arw = this.gyroArwRadPerSqrtS * this.gyroArwRadPerSqrtS * effDt;
        const turnNoise = (this.turnScaleErr * Math.abs(dTurnRad || 0));
        P[2][2] += arw + turnNoise * turnNoise;
        if (P[2][2] > Math.PI * Math.PI) {
          const sc = Math.PI / Math.sqrt(P[2][2]);
          P[2][2] = Math.PI * Math.PI;
          P[0][2] *= sc; P[2][0] *= sc;
          P[1][2] *= sc; P[2][1] *= sc;
          P[2][3] *= sc; P[3][2] *= sc;
        }
      } else {
        P[0][2] = 0; P[2][0] = 0;
        P[1][2] = 0; P[2][1] = 0;
        P[2][2] = this.compassSigmaRad * this.compassSigmaRad;
        P[2][3] = 0;
        P[3][2] = 0;
      }
      this._syncOutputs();
    }

    onStep(stepLenM, headingDeg) {
      if (!Number.isFinite(stepLenM) || stepLenM <= 0) return;
      const headingRad = ((Number.isFinite(headingDeg) ? headingDeg : 0) * Math.PI) / 180;
      this.stepsSinceAnchor += 1;
      this.distWalkedM += stepLenM;
      const s = Math.sin(headingRad);
      const c = Math.cos(headingRad);
      this.dxNet += s * stepLenM;
      this.dyNet += c * stepLenM;

      const P = this.P;
      // Jacobian for x += L*sin(th), y += L*cos(th): dx/dth = L*cos(th), dy/dth = -L*sin(th)
      const jx = stepLenM * c;
      const jy = -stepLenM * s;
      const p02 = P[0][2], p12 = P[1][2], p22 = P[2][2], p23 = P[2][3];
      P[0][0] += 2 * jx * p02 + jx * jx * p22;
      P[1][1] += 2 * jy * p12 + jy * jy * p22;
      P[0][1] += jx * p12 + jy * p02 + jx * jy * p22;
      P[1][0] = P[0][1];
      P[0][2] += jx * p22; P[2][0] = P[0][2];
      P[1][2] += jy * p22; P[2][1] = P[1][2];
      P[0][3] += jx * p23; P[3][0] = P[0][3];
      P[1][3] += jy * p23; P[3][1] = P[1][3];

      const varAlong = (this.stepAlongFrac * stepLenM) * (this.stepAlongFrac * stepLenM);
      const varCross = (this.stepCrossFrac * stepLenM) * (this.stepCrossFrac * stepLenM);
      P[0][0] += s * s * varAlong + c * c * varCross;
      P[1][1] += c * c * varAlong + s * s * varCross;
      const qxy = s * c * (varAlong - varCross);
      P[0][1] += qxy;
      P[1][0] = P[0][1];
      this._syncOutputs();
    }

    computeAdaptiveNearMarginM(baseMarginM, roomMinHalfSpanM) {
      const base = Number.isFinite(baseMarginM) ? baseMarginM : 0.50;
      const rMin = Number.isFinite(roomMinHalfSpanM) && roomMinHalfSpanM > 0 ? roomMinHalfSpanM : 2.0;
      const cap = Math.max(0.40, 0.45 * rMin);
      return Math.min(cap, base + 0.85 * this.sigmaPosM);
    }

    getSnapshot() {
      return {
        sigmaPosM: this.sigmaPosM,
        sigmaHeadingDeg: this.sigmaHeadingDeg,
        stepsSinceAnchor: this.stepsSinceAnchor,
        distWalkedM: this.distWalkedM
      };
    }
  }

  const api = {
    DEFAULT_PROLONGED_BACKGROUND_CONFIRM_MS,
    isValidReference,
    cloneReference,
    isRoomGeometryCompatible,
    IndoorTrackingController,
    CovarianceDriftLeash
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.AudioGameEngine = root.AudioGameEngine || {};
    root.AudioGameEngine.TrackingConfidence = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));

// =========================================================================
// AudioGameEngine.PdrMotion
// Reusable Indoor 3D Attitude, Heading & Walking-Band Step Engine
// 6-axis Mahony gravity quaternion adapted from Sensor Zoo (https://github.com/tszheichoi/sensor-zoo),
// Copyright (c) 2026 Kelvin Tsz Hei Choi, licensed under the MIT License.
// Zero external dependencies, zero DOM coupling, works in Browser and Node.
// =========================================================================
(function (root) {
  'use strict';

  function normalizeDeg(deg) {
    if (typeof deg !== 'number' || !Number.isFinite(deg)) return 0;
    return ((deg % 360) + 360) % 360;
  }

  function quatNormalize(q) {
    const norm = Math.hypot(q[0], q[1], q[2], q[3]);
    if (!Number.isFinite(norm) || norm === 0) return [1, 0, 0, 0];
    return [q[0] / norm, q[1] / norm, q[2] / norm, q[3] / norm];
  }

  function quatRotateVec(q, v) {
    const w = q[0], x = q[1], y = q[2], z = q[3];
    const vx = v[0], vy = v[1], vz = v[2];
    const cx1 = y * vz - z * vy;
    const cy1 = z * vx - x * vz;
    const cz1 = x * vy - y * vx;
    const tx = cx1 + w * vx;
    const ty = cy1 + w * vy;
    const tz = cz1 + w * vz;
    const cx2 = y * tz - z * ty;
    const cy2 = z * tx - x * tz;
    const cz2 = x * ty - y * tx;
    return [vx + 2 * cx2, vy + 2 * cy2, vz + 2 * cz2];
  }

  function initQuatFromGravity(ax, ay, az) {
    const norm = Math.hypot(ax, ay, az);
    if (Number.isFinite(norm) && Math.abs(norm - 9.81) < 3.5 && norm > 0) {
      const gx = ax / norm, gy = ay / norm, gz = az / norm;
      const vx = -gy, vy = gx;
      const vNorm = Math.hypot(vx, vy);
      if (vNorm < 1e-6) {
        return gz > 0 ? [1, 0, 0, 0] : [0, 1, 0, 0];
      }
      const angle = Math.acos(Math.max(-1, Math.min(1, gz)));
      const half = angle / 2;
      const s = Math.sin(half) / vNorm;
      return quatNormalize([Math.cos(half), -vx * s, -vy * s, 0]);
    }
    return [1, 0, 0, 0];
  }

  class Mahony6AxisGravity {
    constructor(kP = 0.85, kI = 0.015) {
      this.kP = kP;
      this.kI = kI;
      this.q = [1, 0, 0, 0];
      this.integralError = [0, 0, 0];
      this.initialized = false;
    }

    reset() {
      this.q = [1, 0, 0, 0];
      this.integralError = [0, 0, 0];
      this.initialized = false;
    }

    update(ax, ay, az, gxRad, gyRad, gzRad, dt) {
      if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(az) ||
          !Number.isFinite(gxRad) || !Number.isFinite(gyRad) || !Number.isFinite(gzRad) ||
          !Number.isFinite(dt) || dt <= 0) {
        const qConj = [this.q[0], -this.q[1], -this.q[2], -this.q[3]];
        return quatRotateVec(qConj, [0, 0, 1]);
      }
      if (!this.initialized) {
        this.q = initQuatFromGravity(ax, ay, az);
        this.initialized = true;
      }
      const q = this.q;
      const accelNorm = Math.hypot(ax, ay, az);
      let eax = 0, eay = 0, eaz = 0;
      const trustWeight = (accelNorm > 6.5 && accelNorm < 13.5) ? 1.0 : 0.15;
      if (accelNorm > 0.1) {
        const anx = ax / accelNorm, any = ay / accelNorm, anz = az / accelNorm;
        const qConj = [q[0], -q[1], -q[2], -q[3]];
        const est = quatRotateVec(qConj, [0, 0, 1]);
        eax = (any * est[2] - anz * est[1]) * trustWeight;
        eay = (anz * est[0] - anx * est[2]) * trustWeight;
        eaz = (anx * est[1] - any * est[0]) * trustWeight;
      }
      if (this.kI > 0 && trustWeight === 1.0) {
        this.integralError[0] += this.kI * eax * dt;
        this.integralError[1] += this.kI * eay * dt;
        this.integralError[2] += this.kI * eaz * dt;
      }
      const cx = gxRad + this.kP * eax + this.integralError[0];
      const cy = gyRad + this.kP * eay + this.integralError[1];
      const cz = gzRad + this.kP * eaz + this.integralError[2];
      const qDot = [
        0.5 * (-q[1] * cx - q[2] * cy - q[3] * cz),
        0.5 * (q[0] * cx + q[2] * cz - q[3] * cy),
        0.5 * (q[0] * cy - q[1] * cz + q[3] * cx),
        0.5 * (q[0] * cz + q[1] * cy - q[2] * cx)
      ];
      this.q = quatNormalize([
        q[0] + qDot[0] * dt,
        q[1] + qDot[1] * dt,
        q[2] + qDot[2] * dt,
        q[3] + qDot[3] * dt
      ]);
      const qConj = [this.q[0], -this.q[1], -this.q[2], -this.q[3]];
      return quatRotateVec(qConj, [0, 0, 1]);
    }
  }

  function detectGravityPolaritySign(nav, overrideSign) {
    if (overrideSign === 1 || overrideSign === -1) return overrideSign;
    const navObj = nav !== undefined ? nav : (typeof navigator !== 'undefined' ? navigator : null);
    if (!navObj) return 1;
    const ua = navObj.userAgent || '';
    const isIOS = /iPad|iPhone|iPod/i.test(ua) || (navObj.platform === 'MacIntel' && (navObj.maxTouchPoints || 0) > 1);
    return isIOS ? -1 : 1;
  }

  const PRESET_MEDIUM = { minProm: 1.02, minPeak: 0.48, minLobeMs: 90, minGapMs: 310 };
  const PRESET_FIRM = { minProm: 1.45, minPeak: 0.68, minLobeMs: 100, minGapMs: 340 };
  const PDR_SENSITIVITY_PRESETS = {
    very_light: { minProm: 0.62, minPeak: 0.30, minLobeMs: 80,  minGapMs: 270 },
    gentle:     { minProm: 0.78, minPeak: 0.37, minLobeMs: 85,  minGapMs: 280 },
    light:      { minProm: 0.85, minPeak: 0.40, minLobeMs: 85,  minGapMs: 290 },
    medium:     { ...PRESET_MEDIUM },
    hand:       { ...PRESET_MEDIUM },
    firm:       { ...PRESET_FIRM },
    pocket:     { ...PRESET_FIRM }
  };

  function resolveSensConfig(sensMode, sensConfig) {
    const base = PDR_SENSITIVITY_PRESETS[sensMode] || PDR_SENSITIVITY_PRESETS.medium;
    if (!sensConfig || typeof sensConfig !== 'object') return base;
    return {
      minProm: (typeof sensConfig.minProm === 'number' && Number.isFinite(sensConfig.minProm)) ? sensConfig.minProm : base.minProm,
      minPeak: (typeof sensConfig.minPeak === 'number' && Number.isFinite(sensConfig.minPeak)) ? sensConfig.minPeak : base.minPeak,
      minLobeMs: (typeof sensConfig.minLobeMs === 'number' && Number.isFinite(sensConfig.minLobeMs)) ? sensConfig.minLobeMs : base.minLobeMs,
      minGapMs: (typeof sensConfig.minGapMs === 'number' && Number.isFinite(sensConfig.minGapMs)) ? sensConfig.minGapMs : base.minGapMs
    };
  }

  function finiteNum(v, fallback = 0) {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  class IndoorPdrEngine {
    constructor() {
      this.mahony = new Mahony6AxisGravity(0.85, 0.015);
      this.reset();
    }

    reset(opts = {}) {
      const preserveGyroBias = opts && opts.preserveGyroBias === false ? false : true;
      const savedBias = (preserveGyroBias && this.gyroBias &&
        Number.isFinite(this.gyroBias.x) && Number.isFinite(this.gyroBias.y) && Number.isFinite(this.gyroBias.z))
        ? { x: this.gyroBias.x, y: this.gyroBias.y, z: this.gyroBias.z }
        : { x: 0, y: 0, z: 0 };
      const savedBiasLearned = Boolean(preserveGyroBias && this.gyroBiasLearned);
      this.mahony.reset();
      this.steps = 0;
      this.jumps = 0;
      this.shakes = 0;
      this.x = 0;
      this.y = 0;
      this.headingDeg = 0;
      this.lastStrideM = 0;
      this.lastSampleMs = null;
      this.hasGyro = false;
      this.hasGyroPacket = false;
      this.lastGyroPacketMs = 0;
      this.lastGyroUsableMs = 0;
      this.lastAccelPacketMs = 0;
      this.gyroUsableStreak = 0;
      this.gyroFrozen = false;
      this.gyroFrozenSinceMs = null;
      this.lastRawGyroTriplet = null;
      this.fallbackHysteresisUntilMs = 0;
      this.orientOriginDeg = null;
      this.lastOrientDeg = null;
      this.gravEst = null;
      this.lpFast = 0;
      this.lpSlow = 0;
      this.bpInitialized = false;
      this.gyroBias = savedBias;
      this.gyroBiasLearned = savedBiasLearned;
      this.stillSinceMs = null;
      this.recentRotPeakDegPerSec = 0;
      this.recentYawPeakDegPerSec = 0;
      this.inPositiveLobe = false;
      this.lobeStartMs = 0;
      this.lobePeakBp = 0;
      this.lobePeakHorizMag = 0;
      this.lobePeakVertAbs = 0;
      this.recentValleyBp = 0;
      this.recentValleyMs = -9999;
      this.cycleRawMin = 0;
      this.cycleRawMax = 0;
      this.lastStepMs = -9999;
      this.firstStepCandidate = null;
      this.suppressStepsUntilMs = -9999;
      this.pendingStep = null;
      this.unloadedStartMs = null;
      this.unloadedEndMs = null;
      this.minFlightMag = 9.81;
      this.lastJumpMs = -9999;
      this.shakePeaks = [];
      this.lastShakeMs = -9999;
      this.externalTurnRateDegPerSec = 0;
      this.externalTurnRateAtMs = -9999;
    }

    /**
     * Result contract for IndoorPdrEngine.update():
     * - step: true when one or more rhythmic walking steps commit.
     * - strideM: TOTAL distance in meters for this committed event (already summed across stepCount steps — consumers must apply once, never multiply by stepCount).
     * - stepCount: integer number of steps committed in this event (1 normally, 2 when onset candidate commits with second step).
     * - stepHeadingDeg: heading in degrees recorded at step detection.
     * - hasValidAccel / hasValidRot / gyroStationary / gyroUpdated: sensor health and heading-source telemetry.
     */
    _makeResult(overrides) {
      return {
        step: false,
        strideM: 0,
        stepCount: 0,
        stepHeadingDeg: null,
        jump: false,
        shake: false,
        gyroUpdated: false,
        hasValidAccel: false,
        hasValidRot: false,
        gyroStationary: false,
        gyroFrozen: Boolean(this.gyroFrozen),
        hasUsableGyro: Boolean(this.hasGyro),
        headingDeg: this.headingDeg,
        x: this.x,
        y: this.y,
        ...overrides
      };
    }

    /**
     * Reusable heading-source selector: decides whether orientation/compass should drive heading
     * instead of 3D gyroscope integration without flapping on isolated noise.
     */
    shouldUseOrientationFallback({ nowMs, orientDeltaDeg = 0, gyroTimeoutMs = 2500 } = {}) {
      if (!Number.isFinite(nowMs)) return !this.hasGyro;
      // If gyro has never produced an accepted rotation, always allow orientation/compass.
      if (!this.hasGyro) return true;
      // Gyro packet stream interrupted.
      if (!this.lastGyroPacketMs || (nowMs - this.lastGyroPacketMs > gyroTimeoutMs)) return true;
      // Sensor disagreement: orientation clearly rotated while gyro is frozen or produced no usable health refresh.
      const dOrient = Math.abs(Number(orientDeltaDeg) || 0);
      if (dOrient >= 12 && (this.gyroFrozen || !this.lastGyroUsableMs || (nowMs - this.lastGyroUsableMs > 800))) return true;
      return false;
    }

    markFallbackToOrientation(nowMs) {
      this.hasGyro = false;
      this.gyroUsableStreak = 0;
      if (Number.isFinite(nowMs)) {
        this.fallbackHysteresisUntilMs = nowMs + 600;
      }
    }

    noteExternalTurnRate(degPerSec, nowMs) {
      if (!Number.isFinite(degPerSec) || !Number.isFinite(nowMs)) return;
      this.externalTurnRateDegPerSec = Math.max(this.externalTurnRateDegPerSec * 0.5, Math.abs(degPerSec));
      this.externalTurnRateAtMs = nowMs;
    }

    suppressMotion(nowMs, durationMs = 380) {
      if (!Number.isFinite(nowMs)) return;
      const dur = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 380;
      this.suppressStepsUntilMs = Math.max(this.suppressStepsUntilMs, nowMs + dur);
      this.pendingStep = null;
      this.firstStepCandidate = null;
      this.inPositiveLobe = false;
      this.lobePeakBp = 0;
      this.lobePeakHorizMag = 0;
      this.lobePeakVertAbs = 0;
    }

    clearPendingMotion() {
      this.pendingStep = null;
      this.inPositiveLobe = false;
      this.lobePeakBp = 0;
      this.lobePeakHorizMag = 0;
      this.lobePeakVertAbs = 0;
      this.firstStepCandidate = null;
      this.lastSampleMs = null;
    }

    onPause() {
      this.pendingStep = null;
      this.lastSampleMs = null;
    }

    onResume() {
      this.lastSampleMs = null;
      if (!this.hasGyro && this.lastOrientDeg !== null) {
        this.orientOriginDeg = normalizeDeg(this.lastOrientDeg - this.headingDeg);
      }
    }

    recenterPositionOnly() {
      const drift = Math.hypot(this.x, this.y);
      this.x = 0;
      this.y = 0;
      return drift;
    }

    recenterPositionAndHeading() {
      const drift = Math.hypot(this.x, this.y);
      this.x = 0;
      this.y = 0;
      this.headingDeg = 0;
      this.orientOriginDeg = this.lastOrientDeg;
      return drift;
    }

    onOrientationFallback(alphaDeg, webkitCompass, screenAngle = 0, nowMs = null) {
      const safeScreenAngle = finiteNum(screenAngle, 0);
      let raw = null;
      if (typeof webkitCompass === 'number' && Number.isFinite(webkitCompass)) {
        raw = webkitCompass;
      } else if (typeof alphaDeg === 'number' && Number.isFinite(alphaDeg)) {
        raw = 360 - alphaDeg + safeScreenAngle;
      }
      if (raw === null) return;
      const norm = normalizeDeg(raw);
      const prevOrient = this.lastOrientDeg;
      this.lastOrientDeg = norm;
      const orientDelta = prevOrient !== null ? Math.abs(((norm - prevOrient + 540) % 360) - 180) : 0;
      if (this.hasGyro) {
        if (nowMs !== null && this.shouldUseOrientationFallback({ nowMs, orientDeltaDeg: orientDelta, gyroTimeoutMs: 2500 })) {
          this.markFallbackToOrientation(nowMs);
          this.orientOriginDeg = normalizeDeg(norm - this.headingDeg);
        } else {
          return;
        }
      }
      if (this.orientOriginDeg === null) this.orientOriginDeg = normalizeDeg(norm - this.headingDeg);
      const rel = normalizeDeg(norm - this.orientOriginDeg);
      const diff = ((rel - this.headingDeg + 540) % 360) - 180;
      this.headingDeg = normalizeDeg(this.headingDeg + diff * 0.30);
    }

    update(sample) {
      if (!sample || typeof sample !== 'object') {
        return this._makeResult();
      }
      const {
        nowMs,
        accWithGrav,
        linAcc,
        rotationRate,
        polaritySign: rawPolarity = 1,
        sensMode = 'medium',
        sensConfig = null,
        baseStrideM: rawStride = 0.52,
        adaptiveStride = true,
        shakeEnabled = true,
        allowGyroHeading = true,
        shakeCooldownMs: rawShakeCooldown = 1600
      } = sample;

      if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) {
        return this._makeResult();
      }

      const hasRot = Boolean(
        rotationRate && typeof rotationRate === 'object' &&
        (
          (typeof rotationRate.alpha === 'number' && Number.isFinite(rotationRate.alpha)) ||
          (typeof rotationRate.beta === 'number' && Number.isFinite(rotationRate.beta)) ||
          (typeof rotationRate.gamma === 'number' && Number.isFinite(rotationRate.gamma))
        )
      );

      const hasFiniteAccel = Boolean(
        accWithGrav && typeof accWithGrav === 'object' &&
        typeof accWithGrav.x === 'number' && Number.isFinite(accWithGrav.x) &&
        typeof accWithGrav.y === 'number' && Number.isFinite(accWithGrav.y) &&
        typeof accWithGrav.z === 'number' && Number.isFinite(accWithGrav.z)
      );
      const rawAx = hasFiniteAccel ? Number(accWithGrav.x) : 0;
      const rawAy = hasFiniteAccel ? Number(accWithGrav.y) : 0;
      const rawAz = hasFiniteAccel ? Number(accWithGrav.z) : 0;
      const rawAccelMag = hasFiniteAccel ? Math.hypot(rawAx, rawAy, rawAz) : 0;
      // Reject continuous dead-zero {0,0,0} packets while allowing brief <600ms freefall during a jump.
      const hasValidAccel = hasFiniteAccel && (rawAccelMag > 0.25 || (this.lastAccelPacketMs > 0 && nowMs - this.lastAccelPacketMs < 600));

      if (!hasValidAccel && !hasRot) {
        // MOV-007: Invalid/null packets must never establish or preserve free-fall jump flag.
        this.unloadedStartMs = null;
        this.unloadedEndMs = null;
        return this._makeResult();
      }

      // Only genuine non-zero accelerometer magnitudes renew the 600ms freefall grace window
      // so continuous dead-zero {0,0,0} streams cannot perpetually keep hasValidAccel=true.
      if (rawAccelMag > 0.25) this.lastAccelPacketMs = nowMs;
      if (hasRot) {
        this.hasGyroPacket = true;
        this.lastGyroPacketMs = nowMs;
      }

      const polaritySign = (rawPolarity === -1 || rawPolarity === 1) ? rawPolarity : 1;
      const baseStrideM = (typeof rawStride === 'number' && Number.isFinite(rawStride) && rawStride > 0) ? rawStride : 0.52;
      const shakeCooldownMs = (typeof rawShakeCooldown === 'number' && Number.isFinite(rawShakeCooldown) && rawShakeCooldown >= 0) ? rawShakeCooldown : 1600;

      if (this.lastSampleMs !== null && nowMs <= this.lastSampleMs) {
        return this._makeResult({ hasValidAccel, hasValidRot: hasRot });
      }
      const dt = (this.lastSampleMs === null || nowMs - this.lastSampleMs > 500)
        ? 1 / 60
        : Math.min(0.12, Math.max(0.004, (nowMs - this.lastSampleMs) / 1000));
      this.lastSampleMs = nowMs;

      const ax = rawAx * polaritySign;
      const ay = rawAy * polaritySign;
      const az = rawAz * polaritySign;
      const accelMag = hasValidAccel ? Math.hypot(ax, ay, az) : 9.81;

      let gxDeg = hasRot ? finiteNum(rotationRate.beta, 0) : 0;
      let gyDeg = hasRot ? finiteNum(rotationRate.gamma, 0) : 0;
      let gzDeg = hasRot ? finiteNum(rotationRate.alpha, 0) : 0;
      const rawGyroMag = Math.hypot(gxDeg, gyDeg, gzDeg);
      const rotDecay = Math.exp(-dt / 0.22);
      this.recentRotPeakDegPerSec = Math.max(this.recentRotPeakDegPerSec * rotDecay, rawGyroMag);

      if (hasRot) {
        // Detect frozen zero gyro (exact {0,0,0} triplet sustained for >= 450ms)
        const exactZero = (gxDeg === 0 && gyDeg === 0 && gzDeg === 0);
        if (exactZero) {
          if (this.gyroFrozenSinceMs === null) this.gyroFrozenSinceMs = nowMs;
          this.gyroFrozen = (nowMs - this.gyroFrozenSinceMs >= 450);
        } else {
          this.gyroFrozenSinceMs = null;
          this.gyroFrozen = false;
        }

        // Restrict gyro bias learning strictly to verified rest (< 1.2 deg/s for >= 800ms) so slow deliberate turns are never eaten as drift
        const corrPreMag = Math.hypot(gxDeg - this.gyroBias.x, gyDeg - this.gyroBias.y, gzDeg - this.gyroBias.z);
        const restGyroOk = this.gyroBiasLearned ? (corrPreMag < 0.65) : (rawGyroMag < 1.2);
        if (hasValidAccel && Math.abs(accelMag - 9.81) < 0.35 && restGyroOk && !this.gyroFrozen) {
          if (this.stillSinceMs === null) this.stillSinceMs = nowMs;
          if (nowMs - this.stillSinceMs >= 800) {
            const bAlpha = Math.min(0.06, dt / 4.0);
            this.gyroBias.x = Math.max(-1.5, Math.min(1.5, this.gyroBias.x + bAlpha * (gxDeg - this.gyroBias.x)));
            this.gyroBias.y = Math.max(-1.5, Math.min(1.5, this.gyroBias.y + bAlpha * (gyDeg - this.gyroBias.y)));
            this.gyroBias.z = Math.max(-1.5, Math.min(1.5, this.gyroBias.z + bAlpha * (gzDeg - this.gyroBias.z)));
            const postMag = Math.hypot(gxDeg - this.gyroBias.x, gyDeg - this.gyroBias.y, gzDeg - this.gyroBias.z);
            if (nowMs - this.stillSinceMs >= 2500 && postMag < 0.35) {
              this.gyroBiasLearned = true;
            }
          }
        } else {
          this.stillSinceMs = null;
        }
        gxDeg -= this.gyroBias.x;
        gyDeg -= this.gyroBias.y;
        gzDeg -= this.gyroBias.z;
      }

      let upVec;
      if (hasRot && hasValidAccel) {
        const deg2rad = Math.PI / 180;
        upVec = this.mahony.update(ax, ay, az, gxDeg * deg2rad, gyDeg * deg2rad, gzDeg * deg2rad, dt);
      } else if (hasValidAccel) {
        if (!this.gravEst) {
          this.gravEst = [ax, ay, az];
        } else {
          const gAlpha = 1 - Math.exp(-dt / 0.65);
          this.gravEst[0] += gAlpha * (ax - this.gravEst[0]);
          this.gravEst[1] += gAlpha * (ay - this.gravEst[1]);
          this.gravEst[2] += gAlpha * (az - this.gravEst[2]);
        }
        const gNorm = Math.hypot(this.gravEst[0], this.gravEst[1], this.gravEst[2]) || 1;
        upVec = [this.gravEst[0] / gNorm, this.gravEst[1] / gNorm, this.gravEst[2] / gNorm];
      } else {
        upVec = [0, 0, 1];
      }

      let yawRateDegPerSec = 0;
      let gyroUpdated = false;
      let gyroStationary = false;
      if (hasRot) {
        const rawYaw = -(gxDeg * upVec[0] + gyDeg * upVec[1] + gzDeg * upVec[2]);
        yawRateDegPerSec = Math.max(-420, Math.min(420, rawYaw));
        const corrGyroMag = Math.hypot(gxDeg, gyDeg, gzDeg);
        const inHandheldDeadband = (this.gyroBiasLearned ? corrGyroMag < 0.70 : rawGyroMag < 1.2) && Math.abs(yawRateDegPerSec) < 0.70;
        if (inHandheldDeadband) {
          gyroStationary = true;
          this.gyroUsableStreak = 0;
          // P0-1 fix: healthy stationary gyro refreshes usable timestamp so magnetic spikes while standing still do not force compass fallback.
          if (this.hasGyro && !this.gyroFrozen) {
            this.lastGyroUsableMs = nowMs;
          }
        } else if (allowGyroHeading && (Math.abs(yawRateDegPerSec) > 0.35 || this.stillSinceMs === null)) {
          this.gyroUsableStreak++;
          const pastHysteresis = nowMs >= this.fallbackHysteresisUntilMs || this.gyroUsableStreak >= 3 || Math.abs(yawRateDegPerSec) >= 5.0;
          if (this.hasGyro || pastHysteresis) {
            this.headingDeg = normalizeDeg(this.headingDeg + yawRateDegPerSec * dt);
            this.hasGyro = true;
            this.lastGyroUsableMs = nowMs;
            gyroUpdated = true;
          }
        }
      }
      // Track decaying horizontal yaw rate (body turning in place), NOT wrist pitch/roll during forward walking
      this.recentYawPeakDegPerSec = Math.max(this.recentYawPeakDegPerSec * rotDecay, Math.abs(yawRateDegPerSec));

      if (!hasValidAccel) {
        this.unloadedStartMs = null;
        this.unloadedEndMs = null;
        return this._makeResult({ gyroUpdated, hasValidAccel: false, hasValidRot: hasRot, gyroStationary });
      }

      const projUp = ax * upVec[0] + ay * upVec[1] + az * upVec[2];
      // Orientation- & polarity-independent acceleration magnitude so turning/tilting never injects fake steps
      const vertDyn = accelMag - 9.81;
      const hx = ax - projUp * upVec[0];
      const hy = ay - projUp * upVec[1];
      const hz = az - projUp * upVec[2];
      const horizMag = Math.hypot(hx, hy, hz);
      const dynMag = (linAcc && typeof linAcc === 'object')
        ? Math.hypot(finiteNum(linAcc.x, 0), finiteNum(linAcc.y, 0), finiteNum(linAcc.z, 0))
        : Math.hypot(vertDyn, horizMag);

      // 1. 3-Stage Jump Freefall & Landing Rebound Guard
      if (accelMag < 3.8) {
        this.pendingStep = null;
        this.firstStepCandidate = null;
        if (this.unloadedStartMs === null) {
          this.unloadedStartMs = nowMs;
          this.minFlightMag = accelMag;
        } else {
          this.minFlightMag = Math.min(this.minFlightMag, accelMag);
        }
        if (nowMs - this.unloadedStartMs >= 70) {
          this.unloadedEndMs = nowMs;
        }
      } else {
        this.unloadedStartMs = null;
      }

      if (
        this.unloadedEndMs !== null &&
        nowMs - this.unloadedEndMs <= 450 &&
        accelMag >= 15.0 &&
        this.minFlightMag < 3.5 &&
        nowMs - this.lastJumpMs > 900
      ) {
        this.jumps++;
        this.lastJumpMs = nowMs;
        this.unloadedEndMs = null;
        this.minFlightMag = 9.81;
        this.pendingStep = null;
        this.shakePeaks = [];
        this.suppressStepsUntilMs = nowMs + 580;
        this.inPositiveLobe = false;
        this.lobePeakBp = 0;
        return this._makeResult({ jump: true, gyroUpdated, hasValidAccel: true, hasValidRot: hasRot, gyroStationary });
      }
      if (this.unloadedEndMs !== null && nowMs - this.unloadedEndMs > 450) {
        this.unloadedEndMs = null;
        this.minFlightMag = 9.81;
      }

      // 2. 2-Peak Lateral Shake Detector (requires release below 6.5 m/s² OR horizontal sign reversal so one sustained push cannot fire twice)
      if (this.shakeArmed === undefined) this.shakeArmed = true;
      const curShakeSign = Math.abs(hx) >= Math.abs(hy) ? (hx >= 0 ? 1 : -1) : (hy >= 0 ? 1 : -1);
      if (dynMag < 6.5 || (this.lastShakeSign && curShakeSign !== this.lastShakeSign && dynMag > 10.0)) {
        this.shakeArmed = true;
      }
      if (shakeEnabled && nowMs - this.lastJumpMs > 650 && dynMag > 12.2 && (horizMag >= Math.abs(vertDyn) * 0.75 || dynMag > 14.5)) {
        this.pendingStep = null;
        this.shakePeaks = this.shakePeaks.filter((t0) => nowMs - t0 <= 750);
        const lastPk = this.shakePeaks.length ? this.shakePeaks[this.shakePeaks.length - 1] : -9999;
        if (this.shakeArmed && nowMs - lastPk >= 90) {
          this.shakePeaks.push(nowMs);
          this.shakeArmed = false;
          this.lastShakeSign = curShakeSign;
        }
        this.suppressStepsUntilMs = Math.max(this.suppressStepsUntilMs, nowMs + 420);
        this.inPositiveLobe = false;
        if (this.shakePeaks.length >= 2 && nowMs - this.lastShakeMs > shakeCooldownMs) {
          this.shakes++;
          this.lastShakeMs = nowMs;
          this.shakePeaks = [];
          this.shakeArmed = false;
          return this._makeResult({ shake: true, gyroUpdated, hasValidAccel: true, hasValidRot: hasRot, gyroStationary });
        }
        return this._makeResult({ gyroUpdated, hasValidAccel: true, hasValidRot: hasRot, gyroStationary });
      }

      // 3. Rate-Aware Walking Bandpass (0.70 Hz - 3.2 Hz) on Vertical Axis
      const alphaFast = 1 - Math.exp(-2 * Math.PI * 3.2 * dt);
      const alphaSlow = 1 - Math.exp(-2 * Math.PI * 0.70 * dt);
      if (!this.bpInitialized) {
        this.lpFast = vertDyn;
        this.lpSlow = vertDyn;
        this.bpInitialized = true;
      } else {
        this.lpFast += alphaFast * (vertDyn - this.lpFast);
        this.lpSlow += alphaSlow * (vertDyn - this.lpSlow);
      }
      const bp = this.lpFast - this.lpSlow;

      if (nowMs < this.suppressStepsUntilMs) {
        this.inPositiveLobe = false;
        this.lobePeakBp = 0;
        this.lobePeakHorizMag = 0;
        this.lobePeakVertAbs = 0;
        this.recentValleyBp = Math.min(0, bp);
        return this._makeResult({ gyroUpdated, hasValidAccel: true, hasValidRot: hasRot, gyroStationary });
      }

      const cfg = resolveSensConfig(sensMode, sensConfig);
      const extTurn = (nowMs - this.externalTurnRateAtMs <= 350) ? this.externalTurnRateDegPerSec : 0;
      // Scale step thresholds only during actual body yaw turns (turning in place), never during natural handheld wrist pitch/roll
      const effectiveTurnRate = Math.max(Math.abs(yawRateDegPerSec), extTurn, this.recentYawPeakDegPerSec * 0.9);
      const turnScale = effectiveTurnRate > 90 ? 2.8 : (effectiveTurnRate > 55 ? 1.9 : (effectiveTurnRate > 40 ? 1.35 : 1.0));
      const reqProm = cfg.minProm * turnScale;
      const reqPeak = cfg.minPeak * turnScale;

      if (bp <= 0) {
        const valleyStale = nowMs - this.recentValleyMs > 1100;
        if (valleyStale || bp < this.recentValleyBp) {
          this.recentValleyBp = bp;
          this.recentValleyMs = nowMs;
        }
        this.cycleRawMin = valleyStale ? Math.min(0, vertDyn) : Math.min(this.cycleRawMin, vertDyn);
      }

      if (!this.inPositiveLobe) {
        if (bp > 0.08) {
          this.inPositiveLobe = true;
          this.lobeStartMs = nowMs;
          this.lobePeakBp = bp;
          this.lobePeakHorizMag = horizMag;
          this.lobePeakVertAbs = Math.abs(vertDyn);
          this.cycleRawMax = vertDyn;
        }
      } else {
        if (bp > this.lobePeakBp) this.lobePeakBp = bp;
        if (horizMag > this.lobePeakHorizMag) this.lobePeakHorizMag = horizMag;
        if (Math.abs(vertDyn) > this.lobePeakVertAbs) this.lobePeakVertAbs = Math.abs(vertDyn);
        if (vertDyn > this.cycleRawMax) this.cycleRawMax = vertDyn;

        const lobeDurMs = nowMs - this.lobeStartMs;
        if (bp <= Math.max(0.05, this.lobePeakBp * 0.50)) {
          const prom = this.lobePeakBp - (nowMs - this.recentValleyMs <= 1100 ? this.recentValleyBp : 0);
          const validTiming =
            lobeDurMs >= cfg.minLobeMs &&
            lobeDurMs <= 850 &&
            nowMs - this.lastStepMs >= cfg.minGapMs;
          // Only reject strong horizontal-only waving/shaking; never reject natural forward-back arm swing or phone tilt while walking
          const horizDominated = this.lobePeakHorizMag > Math.max(4.8, this.lobePeakVertAbs * 3.4);

          this.inPositiveLobe = false;
          const rawSwing = Math.max(0.4, this.cycleRawMax - this.cycleRawMin);
          this.cycleRawMin = Math.min(0, vertDyn);
          this.cycleRawMax = 0;
          this.recentValleyBp = Math.min(0, bp);
          this.recentValleyMs = nowMs;

          if (validTiming && !horizDominated && this.lobePeakBp >= reqPeak && prom >= reqProm && accelMag >= 4.0) {
            let stepLenM = baseStrideM;
            if (adaptiveStride) {
              const kWeinberg = baseStrideM / Math.pow(4.5, 0.25);
              const rawLen = kWeinberg * Math.pow(rawSwing, 0.25);
              stepLenM = Math.min(baseStrideM * 1.20, Math.max(baseStrideM * 0.55, rawLen));
            }
            // Standing-still onset gate: crisp steps commit immediately; gentle first bumps wait for a 2nd rhythmic step
            const candValid = this.firstStepCandidate && nowMs <= this.firstStepCandidate.expiresAtMs;
            const inWalkingCadence = (nowMs - this.lastStepMs <= 1800) || candValid;
            const crispFirstStep = this.lobePeakBp >= reqPeak * 1.18 && prom >= reqProm * 1.18;
            if (!inWalkingCadence && !crispFirstStep) {
              this.firstStepCandidate = {
                strideM: stepLenM,
                headingDeg: this.headingDeg,
                detectedAtMs: nowMs,
                expiresAtMs: nowMs + 1600
              };
            } else {
              const extraSteps = candValid ? 1 : 0;
              const extraStride = candValid ? this.firstStepCandidate.strideM : 0;
              this.firstStepCandidate = null;
              this.pendingStep = {
                commitAtMs: nowMs + 85,
                strideM: stepLenM + extraStride,
                lastStrideM: stepLenM,
                stepCount: 1 + extraSteps,
                headingDeg: this.headingDeg,
                detectedAtMs: nowMs
              };
            }
          }
        }
      }

      if (this.pendingStep && nowMs >= this.pendingStep.commitAtMs) {
        const committed = this.pendingStep;
        this.pendingStep = null;
        this.steps += committed.stepCount || 1;
        this.lastStepMs = committed.detectedAtMs;
        this.lastStrideM = committed.lastStrideM || committed.strideM;
        const rad = (committed.headingDeg * Math.PI) / 180;
        this.x += Math.sin(rad) * committed.strideM;
        this.y += Math.cos(rad) * committed.strideM;
        return this._makeResult({
          step: true,
          strideM: committed.strideM,
          stepCount: committed.stepCount || 1,
          stepHeadingDeg: committed.headingDeg,
          gyroUpdated,
          hasValidAccel: true,
          hasValidRot: hasRot,
          gyroStationary
        });
      }

      return this._makeResult({ gyroUpdated, hasValidAccel: true, hasValidRot: hasRot, gyroStationary });
    }
  }

  const api = {
    normalizeDeg,
    quatNormalize,
    quatRotateVec,
    initQuatFromGravity,
    Mahony6AxisGravity,
    PDR_SENSITIVITY_PRESETS,
    detectGravityPolaritySign,
    IndoorPdrEngine
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.AudioGameEngine = root.AudioGameEngine || {};
    root.AudioGameEngine.PdrMotion = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));

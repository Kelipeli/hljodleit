// =========================================================================
// AudioGameEngine.PdrMotion
// Reusable Indoor 3D Attitude, Heading & Wide-Band Hybrid Step Engine
// 6-axis Mahony gravity quaternion adapted from Sensor Zoo (https://github.com/tszheichoi/sensor-zoo),
// Copyright (c) 2026 Kelvin Tsz Hei Choi, licensed under the MIT License.
// Zero external dependencies, zero DOM coupling, works in Browser and Node.
// =========================================================================
(function (root) {
  'use strict';

  const PDR_DEFAULTS = Object.freeze({
    GRAVITY_NOMINAL_MS2: 9.81,
    ACCEL_CLAMP_MS2: 120.0,
    GYRO_CLAMP_DEG_S: 2000.0,
    YAW_CLAMP_DEG_S: 420.0,
    DT_MIN_S: 0.001,
    DT_MAX_S: 0.25,
    DT_GAP_RESET_MS: 1000,
    MAHONY_KP: 0.85,
    MAHONY_KI: 0.015,
    MAHONY_CENTRIPETAL_GYRO_DEG_S: 60.0,
    GYRO_BIAS_CLAMP_DEG_S: 3.5,
    GYRO_REST_ACCEL_TOL_MS2: 0.35,
    GYRO_REST_DWELL_MS: 800,
    GYRO_BIAS_CONVERGE_MS: 2500,
    GYRO_FROZEN_DWELL_MS: 450,
    GYRO_TIMEOUT_MS: 2500,
    ORIENT_DISAGREE_DEG: 12.0,
    BP_HPF_HZ: 0.35,
    BP_LPF_HZ: 2.8,
    HF_HPF_HZ: 3.5,
    UNITY_GAIN_SCALE: 1.42,
    STRIDE_MIN_M: 0.15,
    STRIDE_MAX_M: 2.0,
    STRIDE_DEFAULT_M: 0.52,
    WEINBERG_DEFAULT_SWING_REF_MS2: 4.5,
    WEINBERG_SWING_MIN_MS2: 1.2,
    WEINBERG_SWING_MAX_MS2: 10.0,
    LOBE_MAX_DUR_MS: 1550,
    VALLEY_EXPIRY_MS: 2600,
    ONSET_EXPIRY_MS: 2700,
    TURN_ONSET_RATE_DEG_S: 22.0
  });

  function normalizeDeg(deg) {
    if (typeof deg !== 'number' || !Number.isFinite(deg)) return 0;
    return ((deg % 360) + 360) % 360;
  }

  function shortestAngleDiffDeg(fromDeg, toDeg) {
    const a = normalizeDeg(fromDeg);
    const b = normalizeDeg(toDeg);
    let d = ((b - a + 540) % 360) - 180;
    if (d < -180) d += 360;
    return d;
  }

  /**
   * Singularity-free W3C DeviceOrientation heading projection.
   * Uses R = Rz(alpha) * Rx(beta) * Ry(gamma) and projects screen-right onto
   * horizontal ENU so upright portrait (beta ~ 90 deg) avoids Euler gimbal lock.
   */
  function computeTiltCompensatedHeading(alphaDeg, betaDeg, gammaDeg, screenAngleDeg = 0) {
    const safeAlpha = (typeof alphaDeg === 'number' && Number.isFinite(alphaDeg)) ? alphaDeg : 0;
    const safeScreen = (typeof screenAngleDeg === 'number' && Number.isFinite(screenAngleDeg)) ? screenAngleDeg : 0;
    const hasBeta = typeof betaDeg === 'number' && Number.isFinite(betaDeg);
    const hasGamma = typeof gammaDeg === 'number' && Number.isFinite(gammaDeg);
    if (!hasBeta || !hasGamma) {
      return normalizeDeg(360 - safeAlpha + safeScreen);
    }
    const deg2rad = Math.PI / 180;
    const a = safeAlpha * deg2rad;
    const b = betaDeg * deg2rad;
    const g = gammaDeg * deg2rad;
    const s = safeScreen * deg2rad;

    const ca = Math.cos(a), sa = Math.sin(a);
    const cb = Math.cos(b), sb = Math.sin(b);
    const cg = Math.cos(g), sg = Math.sin(g);

    const r11 = ca * cg - sa * sb * sg;
    const r21 = sa * cg + ca * sb * sg;
    const r12 = -sa * cb;
    const r22 = ca * cb;
    const r13 = ca * sg + sa * sb * cg;
    const r23 = sa * sg - ca * sb * cg;

    const cs = Math.cos(s), ss = Math.sin(s);
    const rightE = r11 * cs - r12 * ss;
    const rightN = r21 * cs - r22 * ss;
    if (Math.hypot(rightE, rightN) >= 0.20) {
      return normalizeDeg(Math.atan2(-rightN, rightE) * (180 / Math.PI));
    }
    const backE = -r13;
    const backN = -r23;
    if (Math.hypot(backE, backN) >= 0.20) {
      return normalizeDeg(Math.atan2(backE, backN) * (180 / Math.PI));
    }
    return normalizeDeg(360 - safeAlpha + safeScreen);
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
    if (Number.isFinite(norm) && Math.abs(norm - PDR_DEFAULTS.GRAVITY_NOMINAL_MS2) < 3.5 && norm > 0) {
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

  /**
   * Sample-rate-invariant 2nd-order bilinear Butterworth biquad (LPF or HPF).
   * Zero allocations in process(), cached coefficients when dt is steady.
   */
  class BilinearBiquad {
    constructor(type, fcHz) {
      this.type = type;
      this.fcHz = fcHz;
      this.lastDt = -1;
      this.b0 = 1; this.b1 = 0; this.b2 = 0;
      this.a1 = 0; this.a2 = 0;
      this.x1 = 0; this.x2 = 0;
      this.y1 = 0; this.y2 = 0;
      this.initialized = false;
    }

    reset() {
      this.lastDt = -1;
      this.x1 = 0; this.x2 = 0;
      this.y1 = 0; this.y2 = 0;
      this.initialized = false;
    }

    _updateCoeffs(dt) {
      if (Math.abs(dt - this.lastDt) < 1e-4) return;
      this.lastDt = dt;
      const fs = 1 / dt;
      const fc = Math.min(this.fcHz, fs * 0.44);
      const K = Math.tan(Math.PI * fc * dt);
      const K2 = K * K;
      const sqrt2K = Math.SQRT2 * K;
      const norm = 1 / (1 + sqrt2K + K2);
      if (this.type === 'lpf') {
        this.b0 = K2 * norm;
        this.b1 = 2 * this.b0;
        this.b2 = this.b0;
      } else {
        this.b0 = norm;
        this.b1 = -2 * this.b0;
        this.b2 = this.b0;
      }
      this.a1 = 2 * (K2 - 1) * norm;
      this.a2 = (1 - sqrt2K + K2) * norm;
    }

    process(x, dt) {
      this._updateCoeffs(dt);
      if (!this.initialized) {
        this.initialized = true;
        this.x1 = x;
        this.x2 = x;
        this.y1 = (this.type === 'lpf') ? x : 0;
        this.y2 = this.y1;
        return this.y1;
      }
      const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
      this.x2 = this.x1;
      this.x1 = x;
      this.y2 = this.y1;
      this.y1 = y;
      return y;
    }
  }

  /**
   * Zero-allocation 6-axis Mahony gravity estimator with centripetal spin guard.
   */
  class Mahony6AxisGravity {
    constructor(kP = PDR_DEFAULTS.MAHONY_KP, kI = PDR_DEFAULTS.MAHONY_KI) {
      this.kP = kP;
      this.kI = kI;
      this.q = [1, 0, 0, 0];
      this.integralError = [0, 0, 0];
      this._upVec = [0, 0, 1];
      this.initialized = false;
    }

    reset() {
      this.q[0] = 1; this.q[1] = 0; this.q[2] = 0; this.q[3] = 0;
      this.integralError[0] = 0; this.integralError[1] = 0; this.integralError[2] = 0;
      this._upVec[0] = 0; this._upVec[1] = 0; this._upVec[2] = 1;
      this.initialized = false;
    }

    _writeUpFromQ() {
      const w = this.q[0], x = this.q[1], y = this.q[2], z = this.q[3];
      // Rotate [0, 0, 1] by qConj = [w, -x, -y, -z]
      this._upVec[0] = 2 * (x * z - w * y);
      this._upVec[1] = 2 * (y * z + w * x);
      this._upVec[2] = 1 - 2 * (x * x + y * y);
      return this._upVec;
    }

    update(ax, ay, az, gxRad, gyRad, gzRad, dt) {
      if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(az) ||
          !Number.isFinite(gxRad) || !Number.isFinite(gyRad) || !Number.isFinite(gzRad) ||
          !Number.isFinite(dt) || dt <= 0) {
        return this._writeUpFromQ();
      }
      if (!this.initialized) {
        const initQ = initQuatFromGravity(ax, ay, az);
        this.q[0] = initQ[0]; this.q[1] = initQ[1]; this.q[2] = initQ[2]; this.q[3] = initQ[3];
        this.initialized = true;
      }
      const q = this.q;
      const accelNorm = Math.hypot(ax, ay, az);
      const gyroNormDeg = Math.hypot(gxRad, gyRad, gzRad) * (180 / Math.PI);
      const spinAtten = gyroNormDeg > PDR_DEFAULTS.MAHONY_CENTRIPETAL_GYRO_DEG_S ? 0.12 : 1.0;
      let eax = 0, eay = 0, eaz = 0;
      const trustWeight = ((accelNorm > 6.5 && accelNorm < 13.5) ? 1.0 : 0.15) * spinAtten;
      if (accelNorm > 0.1) {
        const anx = ax / accelNorm, any = ay / accelNorm, anz = az / accelNorm;
        const est = this._writeUpFromQ();
        eax = (any * est[2] - anz * est[1]) * trustWeight;
        eay = (anz * est[0] - anx * est[2]) * trustWeight;
        eaz = (anx * est[1] - any * est[0]) * trustWeight;
      }
      if (this.kI > 0 && trustWeight >= 0.99) {
        this.integralError[0] += this.kI * eax * dt;
        this.integralError[1] += this.kI * eay * dt;
        this.integralError[2] += this.kI * eaz * dt;
      }
      const cx = gxRad + this.kP * eax + this.integralError[0];
      const cy = gyRad + this.kP * eay + this.integralError[1];
      const cz = gzRad + this.kP * eaz + this.integralError[2];
      const q0 = q[0], q1 = q[1], q2 = q[2], q3 = q[3];
      const n0 = q0 + 0.5 * (-q1 * cx - q2 * cy - q3 * cz) * dt;
      const n1 = q1 + 0.5 * (q0 * cx + q2 * cz - q3 * cy) * dt;
      const n2 = q2 + 0.5 * (q0 * cy - q1 * cz + q3 * cx) * dt;
      const n3 = q3 + 0.5 * (q0 * cz + q1 * cy - q2 * cx) * dt;
      const norm = Math.hypot(n0, n1, n2, n3);
      if (Number.isFinite(norm) && norm > 0) {
        q[0] = n0 / norm; q[1] = n1 / norm; q[2] = n2 / norm; q[3] = n3 / norm;
      } else {
        q[0] = 1; q[1] = 0; q[2] = 0; q[3] = 0;
      }
      return this._writeUpFromQ();
    }
  }

  let cachedUa = null;
  let cachedPolaritySign = 1;
  function detectGravityPolaritySign(nav, overrideSign) {
    if (overrideSign === 1 || overrideSign === -1) return overrideSign;
    const navObj = nav !== undefined ? nav : (typeof navigator !== 'undefined' ? navigator : null);
    if (!navObj) return 1;
    const ua = String(navObj.userAgent || '') + '|' + String(navObj.platform || '') + '|' + String(navObj.maxTouchPoints || 0);
    if (ua === cachedUa) return cachedPolaritySign;
    const isIOS = /iPad|iPhone|iPod/i.test(navObj.userAgent || '') || (navObj.platform === 'MacIntel' && (navObj.maxTouchPoints || 0) > 1);
    cachedUa = ua;
    cachedPolaritySign = isIOS ? -1 : 1;
    return cachedPolaritySign;
  }

  const PRESET_MEDIUM = Object.freeze({ minProm: 1.02, minPeak: 0.48, minLobeMs: 90, minGapMs: 310 });
  const PRESET_FIRM = Object.freeze({ minProm: 1.45, minPeak: 0.68, minLobeMs: 100, minGapMs: 340 });
  const PDR_SENSITIVITY_PRESETS = Object.freeze({
    very_light: Object.freeze({ minProm: 0.62, minPeak: 0.30, minLobeMs: 80,  minGapMs: 270 }),
    gentle:     Object.freeze({ minProm: 0.78, minPeak: 0.37, minLobeMs: 85,  minGapMs: 280 }),
    light:      Object.freeze({ minProm: 0.88, minPeak: 0.42, minLobeMs: 85,  minGapMs: 295 }),
    medium:     PRESET_MEDIUM,
    normal:     PRESET_MEDIUM,
    hand:       PRESET_MEDIUM,
    firm:       PRESET_FIRM,
    pocket:     PRESET_FIRM
  });

  function resolveSensConfig(sensMode, sensConfig) {
    const base = PDR_SENSITIVITY_PRESETS[sensMode] || PDR_SENSITIVITY_PRESETS.medium;
    if (sensConfig && typeof sensConfig === 'object') {
      const minProm = Number.isFinite(sensConfig.minProm) ? Math.max(0.25, sensConfig.minProm) : base.minProm;
      const minPeak = Number.isFinite(sensConfig.minPeak) ? Math.max(0.12, sensConfig.minPeak) : base.minPeak;
      const minLobeMs = Number.isFinite(sensConfig.minLobeMs) ? Math.max(40, sensConfig.minLobeMs) : base.minLobeMs;
      const minGapMs = Number.isFinite(sensConfig.minGapMs) ? Math.max(200, sensConfig.minGapMs) : base.minGapMs;
      return { minProm, minPeak, minLobeMs, minGapMs };
    }
    return base;
  }

  function finiteNum(val, fallback = 0) {
    return (typeof val === 'number' && Number.isFinite(val)) ? val : fallback;
  }

  function clampNum(val, minV, maxV) {
    if (val < minV) return minV;
    if (val > maxV) return maxV;
    return val;
  }

  class IndoorPdrEngine {
    constructor(config = {}) {
      const kP = Number.isFinite(config.mahonyKp) ? config.mahonyKp : PDR_DEFAULTS.MAHONY_KP;
      const kI = Number.isFinite(config.mahonyKi) ? config.mahonyKi : PDR_DEFAULTS.MAHONY_KI;
      this.mahony = new Mahony6AxisGravity(kP, kI);
      this.bpHpf = new BilinearBiquad('hpf', PDR_DEFAULTS.BP_HPF_HZ);
      this.bpLpf = new BilinearBiquad('lpf', PDR_DEFAULTS.BP_LPF_HZ);
      this.hfHpf = new BilinearBiquad('hpf', PDR_DEFAULTS.HF_HPF_HZ);
      this.gyroBias = { x: 0, y: 0, z: 0 };
      this.gyroBiasLearned = false;
      this.reset({ preserveGyroBias: false });
    }

    reset(opts = {}) {
      const preserveGyroBias = opts && opts.preserveGyroBias === false ? false : true;
      const savedBias = (preserveGyroBias && this.gyroBias &&
        Number.isFinite(this.gyroBias.x) && Number.isFinite(this.gyroBias.y) && Number.isFinite(this.gyroBias.z))
        ? { x: this.gyroBias.x, y: this.gyroBias.y, z: this.gyroBias.z }
        : { x: 0, y: 0, z: 0 };
      const savedBiasLearned = Boolean(preserveGyroBias && this.gyroBiasLearned);

      this.mahony.reset();
      this.bpHpf.reset();
      this.bpLpf.reset();
      this.hfHpf.reset();
      this.steps = 0;
      this.jumps = 0;
      this.shakes = 0;
      this.x = 0;
      this.y = 0;
      this.headingDeg = 0;
      this.lastStrideM = 0;
      this.lastSampleMs = null;
      this.prevDtSec = 1 / 60;
      this.hasGyro = false;
      this.lastGyroPacketMs = -Infinity;
      this.lastGyroUsableMs = -Infinity;
      this.lastAccelPacketMs = -Infinity;
      this.gyroUsableStreak = 0;
      this.gyroFrozen = false;
      this.gyroFrozenSinceMs = null;
      this.fallbackHysteresisUntilMs = -Infinity;
      this.orientOriginDeg = null;
      this.lastOrientDeg = null;
      this.lastOrientMs = null;
      this.lastGyroAnchorOrientDeg = null;
      this.magFastDeg = null;
      this.magSlowDeg = null;
      this.magOscSign = 0;
      this.magAnomalyUntilMs = -Infinity;
      this.magCleanSinceMs = null;
      this.gravEst = null;
      this.gRef = PDR_DEFAULTS.GRAVITY_NOMINAL_MS2;
      this.lpFast = 0;
      this.lpSlow = 0;
      this.bpInitialized = false;
      this.bpEnv = 0;
      this.hfEnv = 0;
      this.noiseFloor = 0.08;
      this.gyroBias = savedBias;
      this.gyroBiasLearned = savedBiasLearned;
      this.stillSinceMs = null;
      this.recentRotPeakDegPerSec = 0;
      this.recentYawPeakDegPerSec = 0;
      this.inPositiveLobe = false;
      this.lobeStartMs = 0;
      this.lobePeakBp = 0;
      this.lobePeakMs = 0;
      this.lobePeakHeadingDeg = 0;
      this.lobePeakHorizMag = 0;
      this.lobePeakVertAbs = 0;
      this.lobePeakHfRatio = 0;
      this.recentValleyBp = 0;
      this.recentValleyMs = -Infinity;
      this.cycleRawMin = 0;
      this.cycleRawMax = 0;
      this.lastStepMs = -Infinity;
      this.lastCandMs = -Infinity;
      this.lastLobeDurMs = 0;
      this.cadenceMs = 600;
      this.cadenceConfidence = 0;
      this.recentPeaks = [];
      this.turnOnsetBuf = [];
      this.firstStepCandidate = null;
      this.suppressStepsUntilMs = -Infinity;
      this.pendingStep = null;
      this.unloadedStartMs = null;
      this.unloadedEndMs = null;
      this.minFlightMag = PDR_DEFAULTS.GRAVITY_NOMINAL_MS2;
      this.lastJumpMs = -Infinity;
      this.shakePeaks = [];
      this.lastShakeMs = -Infinity;
      this.shakeArmed = true;
      this.lastShakeSign = 0;
      this.externalTurnRateDegPerSec = 0;
      this.externalTurnRateAtMs = -Infinity;
    }

    _makeResult(overrides) {
      return {
        step: false,
        strideM: 0,
        stepCount: 0,
        stepHeadingDeg: null,
        rawSwing: 0,
        stepSwings: null,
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

    shouldUseOrientationFallback({ nowMs, orientDeltaDeg = 0, gyroTimeoutMs = PDR_DEFAULTS.GYRO_TIMEOUT_MS } = {}) {
      if (!Number.isFinite(nowMs)) return !this.hasGyro;
      if (!this.hasGyro) return true;
      if (!Number.isFinite(this.lastGyroPacketMs) || (nowMs - this.lastGyroPacketMs > gyroTimeoutMs)) return true;
      const dOrient = Math.abs(Number(orientDeltaDeg) || 0);
      if (dOrient >= PDR_DEFAULTS.ORIENT_DISAGREE_DEG &&
          (this.gyroFrozen || !Number.isFinite(this.lastGyroUsableMs) || (nowMs - this.lastGyroUsableMs > 800))) {
        return true;
      }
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
      this.turnOnsetBuf = [];
      this.inPositiveLobe = false;
      this.lobePeakBp = 0;
      this.lobePeakHorizMag = 0;
      this.lobePeakVertAbs = 0;
      this.lobePeakHfRatio = 0;
    }

    clearPendingMotion() {
      this.pendingStep = null;
      this.inPositiveLobe = false;
      this.lobePeakBp = 0;
      this.lobePeakHorizMag = 0;
      this.lobePeakVertAbs = 0;
      this.lobePeakHfRatio = 0;
      this.firstStepCandidate = null;
      this.turnOnsetBuf = [];
      this.recentValleyBp = 0;
      this.recentValleyMs = -Infinity;
      this.cycleRawMin = 0;
      this.cycleRawMax = 0;
      this.unloadedStartMs = null;
      this.unloadedEndMs = null;
      this.minFlightMag = PDR_DEFAULTS.GRAVITY_NOMINAL_MS2;
      this.shakePeaks = [];
      this.shakeArmed = true;
      this.lastShakeSign = 0;
      this.stillSinceMs = null;
      this.recentYawPeakDegPerSec = 0;
      this.externalTurnRateDegPerSec = 0;
      this.lastSampleMs = null;
      this.bpHpf.reset();
      this.bpLpf.reset();
      this.hfHpf.reset();
    }

    onPause() {
      this.clearPendingMotion();
    }

    onResume() {
      this.clearPendingMotion();
      this.gyroUsableStreak = 0;
      if (!this.hasGyro && this.lastOrientDeg !== null) {
        this.orientOriginDeg = normalizeDeg(this.lastOrientDeg - this.headingDeg);
      }
    }

    recenterPositionOnly() {
      const drift = Math.hypot(this.x, this.y);
      this.x = 0;
      this.y = 0;
      this.clearPendingMotion();
      return drift;
    }

    recenterPositionAndHeading() {
      const drift = Math.hypot(this.x, this.y);
      this.x = 0;
      this.y = 0;
      this.headingDeg = 0;
      this.orientOriginDeg = this.lastOrientDeg;
      this.lastGyroAnchorOrientDeg = this.lastOrientDeg;
      this.clearPendingMotion();
      return drift;
    }

    onOrientationFallback(alphaDeg, webkitCompass, screenAngle = 0, nowMs = null, betaDeg = null, gammaDeg = null) {
      const safeScreenAngle = finiteNum(screenAngle, 0);
      let raw = null;
      if (typeof webkitCompass === 'number' && Number.isFinite(webkitCompass)) {
        raw = webkitCompass;
      } else if (typeof alphaDeg === 'number' && Number.isFinite(alphaDeg)) {
        raw = computeTiltCompensatedHeading(alphaDeg, betaDeg, gammaDeg, safeScreenAngle);
      }
      if (raw === null) return;
      const norm = normalizeDeg(raw);
      const prevOrient = this.lastOrientDeg;
      const prevOrientMs = this.lastOrientMs;
      this.lastOrientDeg = norm;
      if (nowMs !== null && Number.isFinite(nowMs)) {
        this.lastOrientMs = nowMs;
      }
      if (this.orientOriginDeg === null) {
        this.orientOriginDeg = normalizeDeg(norm - this.headingDeg);
      }
      if (this.lastGyroAnchorOrientDeg === null) {
        this.lastGyroAnchorOrientDeg = norm;
      }

      // Fast-vs-slow circular magnetometer EMA for indoor metal oscillation lockout
      const dtOrient = (nowMs !== null && Number.isFinite(nowMs) && prevOrientMs !== null && nowMs > prevOrientMs)
        ? clampNum((nowMs - prevOrientMs) / 1000, 0.005, 0.5)
        : 0.02;
      if (this.magFastDeg === null || this.magSlowDeg === null) {
        this.magFastDeg = norm;
        this.magSlowDeg = norm;
      } else {
        const aFast = 1 - Math.exp(-dtOrient / 0.14);
        const aSlow = 1 - Math.exp(-dtOrient / 1.10);
        this.magFastDeg = normalizeDeg(this.magFastDeg + shortestAngleDiffDeg(this.magFastDeg, norm) * aFast);
        this.magSlowDeg = normalizeDeg(this.magSlowDeg + shortestAngleDiffDeg(this.magSlowDeg, norm) * aSlow);
        const oscDiff = shortestAngleDiffDeg(this.magSlowDeg, this.magFastDeg);
        const fastErr = Math.abs(shortestAngleDiffDeg(this.magFastDeg, norm));
        if (Math.abs(oscDiff) > 5.0) {
          const sign = oscDiff > 0 ? 1 : -1;
          if (this.magOscSign !== 0 && sign !== this.magOscSign && nowMs !== null && Number.isFinite(nowMs)) {
            this.magAnomalyUntilMs = nowMs + 10000;
          }
          this.magOscSign = sign;
        }
        if (fastErr > 3.5) {
          this.magCleanSinceMs = null;
        } else if (this.magCleanSinceMs === null && nowMs !== null && Number.isFinite(nowMs)) {
          this.magCleanSinceMs = nowMs;
        }
      }

      const stepDelta = prevOrient !== null ? Math.abs(shortestAngleDiffDeg(prevOrient, norm)) : 0;
      const anchorDelta = Math.abs(shortestAngleDiffDeg(this.lastGyroAnchorOrientDeg, norm));
      const orientDelta = Math.max(stepDelta, anchorDelta);

      if (this.hasGyro) {
        if (nowMs !== null && this.shouldUseOrientationFallback({ nowMs, orientDeltaDeg: orientDelta, gyroTimeoutMs: PDR_DEFAULTS.GYRO_TIMEOUT_MS })) {
          this.markFallbackToOrientation(nowMs);
          this.orientOriginDeg = normalizeDeg((this.lastGyroAnchorOrientDeg !== null ? this.lastGyroAnchorOrientDeg : norm) - this.headingDeg);
        } else {
          // Clean steady compass anchoring (only when no metal oscillation lockout and steady for >= 0.55s)
          const magLockedOut = (nowMs !== null && Number.isFinite(nowMs) && nowMs < this.magAnomalyUntilMs);
          const cleanDwellOk = (nowMs !== null && Number.isFinite(nowMs) && this.magCleanSinceMs !== null && (nowMs - this.magCleanSinceMs >= 550));
          if (!magLockedOut && cleanDwellOk && !this.gyroFrozen) {
            const relClean = normalizeDeg(norm - this.orientOriginDeg);
            const diffClean = shortestAngleDiffDeg(this.headingDeg, relClean);
            const anchorAlpha = 1 - Math.exp(-dtOrient / 0.18);
            this.headingDeg = normalizeDeg(this.headingDeg + diffClean * anchorAlpha);
          }
          return;
        }
      }
      const rel = normalizeDeg(norm - this.orientOriginDeg);
      const diff = shortestAngleDiffDeg(this.headingDeg, rel);
      this.headingDeg = normalizeDeg(this.headingDeg + diff * 0.35);
    }

    _computeStride(rawSwing, baseStrideM, adaptiveStride, calibratedSwingRef) {
      if (!adaptiveStride) return baseStrideM;
      const swingRef = (typeof calibratedSwingRef === 'number' && Number.isFinite(calibratedSwingRef) && calibratedSwingRef > 0)
        ? clampNum(calibratedSwingRef, PDR_DEFAULTS.WEINBERG_SWING_MIN_MS2, PDR_DEFAULTS.WEINBERG_SWING_MAX_MS2)
        : PDR_DEFAULTS.WEINBERG_DEFAULT_SWING_REF_MS2;
      const kWeinberg = baseStrideM / Math.pow(swingRef, 0.25);
      const rawLen = kWeinberg * Math.pow(rawSwing, 0.25);
      return clampNum(rawLen, baseStrideM * 0.55, baseStrideM * 1.20);
    }

    _isImpulsiveTapOrShake(lobePeakBp, lobePeakVert, lobePeakHfRatio, lobeDurMs) {
      if (lobeDurMs < 72) return true;
      if (lobePeakHfRatio > 1.12) return true;
      if (lobePeakVert > 4.5 && (lobePeakBp / Math.max(0.01, lobePeakVert)) < 0.38) return true;
      return false;
    }

    _commitStepNow(committed, extraFields) {
      this.steps += committed.stepCount || 1;
      this.lastStepMs = committed.detectedAtMs;
      this.lastStrideM = committed.lastStrideM || committed.strideM;
      if (committed.prevStep) {
        const r1 = (committed.prevStep.headingDeg * Math.PI) / 180;
        this.x += Math.sin(r1) * committed.prevStep.strideM;
        this.y += Math.cos(r1) * committed.prevStep.strideM;
        const r2 = (committed.headingDeg * Math.PI) / 180;
        this.x += Math.sin(r2) * committed.lastStrideM;
        this.y += Math.cos(r2) * committed.lastStrideM;
      } else {
        const rad = (committed.headingDeg * Math.PI) / 180;
        const applyDist = committed.applyStrideM != null ? committed.applyStrideM : committed.strideM;
        this.x += Math.sin(rad) * applyDist;
        this.y += Math.cos(rad) * applyDist;
      }
      return this._makeResult({
        step: true,
        strideM: committed.strideM,
        stepCount: committed.stepCount || 1,
        stepHeadingDeg: committed.headingDeg,
        rawSwing: committed.rawSwing || 0,
        stepSwings: committed.stepSwings || null,
        ...extraFields
      });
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
        baseStrideM: rawStride = PDR_DEFAULTS.STRIDE_DEFAULT_M,
        adaptiveStride = true,
        calibratedSwingRef = null,
        shakeEnabled = true,
        jumpEnabled = true,
        allowGyroHeading = true,
        shakeCooldownMs: rawShakeCooldown = 1600
      } = sample;

      if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) {
        return this._makeResult();
      }

      const rawAx0 = accWithGrav && typeof accWithGrav === 'object' ? accWithGrav.x : null;
      const rawAy0 = accWithGrav && typeof accWithGrav === 'object' ? accWithGrav.y : null;
      const rawAz0 = accWithGrav && typeof accWithGrav === 'object' ? accWithGrav.z : null;
      const hasFiniteAccel =
        typeof rawAx0 === 'number' && Number.isFinite(rawAx0) &&
        typeof rawAy0 === 'number' && Number.isFinite(rawAy0) &&
        typeof rawAz0 === 'number' && Number.isFinite(rawAz0);
      const accLimPre = PDR_DEFAULTS.ACCEL_CLAMP_MS2;
      const rawAccelMagPre = hasFiniteAccel
        ? Math.hypot(clampNum(rawAx0, -accLimPre, accLimPre), clampNum(rawAy0, -accLimPre, accLimPre), clampNum(rawAz0, -accLimPre, accLimPre))
        : 0;
      // OUT-013A: Reject continuous dead-zero {0,0,0} packets while allowing brief <600ms freefall during a jump.
      const hasValidAccel = hasFiniteAccel && (rawAccelMagPre > 0.25 || (Number.isFinite(this.lastAccelPacketMs) && nowMs - this.lastAccelPacketMs < 600));

      const hasRot = Boolean(
        rotationRate && typeof rotationRate === 'object' && (
          (typeof rotationRate.alpha === 'number' && Number.isFinite(rotationRate.alpha)) ||
          (typeof rotationRate.beta === 'number' && Number.isFinite(rotationRate.beta)) ||
          (typeof rotationRate.gamma === 'number' && Number.isFinite(rotationRate.gamma))
        )
      );

      if (!hasValidAccel && !hasRot) {
        this.unloadedStartMs = null;
        this.unloadedEndMs = null;
        return this._makeResult();
      }

      if (rawAccelMagPre > 0.25) this.lastAccelPacketMs = nowMs;
      if (hasRot) this.lastGyroPacketMs = nowMs;

      // Reject duplicate or out-of-order timestamps without mutating lastSampleMs or integrating phantom yaw.
      if (this.lastSampleMs !== null && nowMs <= this.lastSampleMs) {
        return this._makeResult({ hasValidAccel, hasValidRot: hasRot });
      }

      // Large time gap resets stale pending steps and bandpass state (ADV-05).
      if (this.lastSampleMs !== null && (nowMs - this.lastSampleMs) > PDR_DEFAULTS.DT_GAP_RESET_MS) {
        this.clearPendingMotion();
      }

      const rawDtSec = this.lastSampleMs === null ? (1 / 60) : (nowMs - this.lastSampleMs) / 1000;
      // Allow up to 0.25s for genuine low-rate streams (e.g. 5 Hz), but cap sudden single-packet gaps after fast streams
      const maxDtAllowed = this.prevDtSec >= 0.12 ? PDR_DEFAULTS.DT_MAX_S : 0.08;
      const dt = (this.lastSampleMs === null || rawDtSec > 0.5)
        ? (1 / 60)
        : clampNum(rawDtSec, PDR_DEFAULTS.DT_MIN_S, maxDtAllowed);
      this.prevDtSec = clampNum(rawDtSec, PDR_DEFAULTS.DT_MIN_S, PDR_DEFAULTS.DT_MAX_S);
      this.lastSampleMs = nowMs;

      const polaritySign = (rawPolarity === -1 || rawPolarity === 1) ? rawPolarity : 1;
      const baseStrideM = (typeof rawStride === 'number' && Number.isFinite(rawStride) && rawStride > 0)
        ? clampNum(rawStride, PDR_DEFAULTS.STRIDE_MIN_M, PDR_DEFAULTS.STRIDE_MAX_M)
        : PDR_DEFAULTS.STRIDE_DEFAULT_M;
      const shakeCooldownMs = (typeof rawShakeCooldown === 'number' && Number.isFinite(rawShakeCooldown) && rawShakeCooldown >= 0)
        ? rawShakeCooldown
        : 1600;

      // Clamp extreme finite spikes (e.g. 1e308) to prevent filter poisoning (ADV-02).
      const accLim = PDR_DEFAULTS.ACCEL_CLAMP_MS2;
      const ax = hasValidAccel ? clampNum(rawAx0 * polaritySign, -accLim, accLim) : 0;
      const ay = hasValidAccel ? clampNum(rawAy0 * polaritySign, -accLim, accLim) : 0;
      const az = hasValidAccel ? clampNum(rawAz0 * polaritySign, -accLim, accLim) : PDR_DEFAULTS.GRAVITY_NOMINAL_MS2;
      const accelMag = hasValidAccel ? Math.hypot(ax, ay, az) : PDR_DEFAULTS.GRAVITY_NOMINAL_MS2;

      const gyroLim = PDR_DEFAULTS.GYRO_CLAMP_DEG_S;
      let gxDeg = hasRot ? clampNum(finiteNum(rotationRate.beta, 0), -gyroLim, gyroLim) : 0;
      let gyDeg = hasRot ? clampNum(finiteNum(rotationRate.gamma, 0), -gyroLim, gyroLim) : 0;
      let gzDeg = hasRot ? clampNum(finiteNum(rotationRate.alpha, 0), -gyroLim, gyroLim) : 0;
      const rawGyroMag = Math.hypot(gxDeg, gyDeg, gzDeg);
      const rotDecay = Math.exp(-dt / 0.22);
      this.recentRotPeakDegPerSec = Math.max(this.recentRotPeakDegPerSec * rotDecay, rawGyroMag);

      if (hasRot) {
        const exactZero = (gxDeg === 0 && gyDeg === 0 && gzDeg === 0);
        if (exactZero) {
          if (this.gyroFrozenSinceMs === null) this.gyroFrozenSinceMs = nowMs;
          this.gyroFrozen = (nowMs - this.gyroFrozenSinceMs >= PDR_DEFAULTS.GYRO_FROZEN_DWELL_MS);
        } else {
          this.gyroFrozenSinceMs = null;
          this.gyroFrozen = false;
        }

        const corrPreMag = Math.hypot(gxDeg - this.gyroBias.x, gyDeg - this.gyroBias.y, gzDeg - this.gyroBias.z);
        const restGyroOk = this.gyroBiasLearned ? (corrPreMag < 0.65) : (rawGyroMag < 1.2);
        if (hasValidAccel && Math.abs(accelMag - this.gRef) < PDR_DEFAULTS.GYRO_REST_ACCEL_TOL_MS2 && restGyroOk && !this.gyroFrozen) {
          if (this.stillSinceMs === null) this.stillSinceMs = nowMs;
          if (nowMs - this.stillSinceMs >= PDR_DEFAULTS.GYRO_REST_DWELL_MS) {
            const gAlpha = 1 - Math.exp(-dt / 4.0);
            this.gRef += gAlpha * (accelMag - this.gRef);
            const bAlpha = Math.min(0.08, dt / 2.5);
            const bLim = PDR_DEFAULTS.GYRO_BIAS_CLAMP_DEG_S;
            this.gyroBias.x = clampNum(this.gyroBias.x + bAlpha * (gxDeg - this.gyroBias.x), -bLim, bLim);
            this.gyroBias.y = clampNum(this.gyroBias.y + bAlpha * (gyDeg - this.gyroBias.y), -bLim, bLim);
            this.gyroBias.z = clampNum(this.gyroBias.z + bAlpha * (gzDeg - this.gyroBias.z), -bLim, bLim);
            const postMag = Math.hypot(gxDeg - this.gyroBias.x, gyDeg - this.gyroBias.y, gzDeg - this.gyroBias.z);
            if (nowMs - this.stillSinceMs >= PDR_DEFAULTS.GYRO_BIAS_CONVERGE_MS && postMag < 0.35) {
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
        yawRateDegPerSec = clampNum(rawYaw, -PDR_DEFAULTS.YAW_CLAMP_DEG_S, PDR_DEFAULTS.YAW_CLAMP_DEG_S);
        const corrGyroMag = Math.hypot(gxDeg, gyDeg, gzDeg);
        const inHandheldDeadband = (this.gyroBiasLearned ? corrGyroMag < 0.70 : rawGyroMag < 1.2) && Math.abs(yawRateDegPerSec) < 0.70;
        if (inHandheldDeadband) {
          gyroStationary = true;
          this.gyroUsableStreak = 0;
          if (this.hasGyro && !this.gyroFrozen) {
            this.lastGyroUsableMs = nowMs;
            if (this.lastOrientDeg !== null) this.lastGyroAnchorOrientDeg = this.lastOrientDeg;
          }
        } else if (allowGyroHeading && !this.gyroFrozen && (Math.abs(yawRateDegPerSec) > 0.35 || this.stillSinceMs === null)) {
          this.gyroUsableStreak++;
          const pastHysteresis = nowMs >= this.fallbackHysteresisUntilMs || this.gyroUsableStreak >= 3 || Math.abs(yawRateDegPerSec) >= 5.0;
          if (this.hasGyro || pastHysteresis) {
            this.headingDeg = normalizeDeg(this.headingDeg + yawRateDegPerSec * dt);
            this.hasGyro = true;
            this.lastGyroUsableMs = nowMs;
            if (this.lastOrientDeg !== null) this.lastGyroAnchorOrientDeg = this.lastOrientDeg;
            gyroUpdated = true;
          }
        }
      }
      this.recentYawPeakDegPerSec = Math.max(this.recentYawPeakDegPerSec * rotDecay, Math.abs(yawRateDegPerSec));

      if (!hasValidAccel) {
        this.unloadedStartMs = null;
        this.unloadedEndMs = null;
        return this._makeResult({ gyroUpdated, hasValidAccel: false, hasValidRot: hasRot, gyroStationary });
      }

      const projUp = ax * upVec[0] + ay * upVec[1] + az * upVec[2];
      // Use true gravity-projected vertical acceleration when 6-axis Mahony is aligned;
      // fall back to accelMag during transient large Mahony tilt-lag to avoid pitch-snap spikes.
      const vertDyn = (hasRot && Math.abs(projUp - accelMag) <= 1.5) ? (projUp - this.gRef) : (accelMag - this.gRef);
      const hx = ax - projUp * upVec[0];
      const hy = ay - projUp * upVec[1];
      const hz = az - projUp * upVec[2];
      const horizMag = Math.hypot(hx, hy, hz);
      const dynMag = (linAcc && typeof linAcc === 'object')
        ? Math.hypot(
            clampNum(finiteNum(linAcc.x, 0), -accLim, accLim),
            clampNum(finiteNum(linAcc.y, 0), -accLim, accLim),
            clampNum(finiteNum(linAcc.z, 0), -accLim, accLim)
          )
        : Math.hypot(vertDyn, horizMag);

      // 1. 3-Stage Jump Freefall & Landing Rebound Guard
      if (jumpEnabled) {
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
          this.minFlightMag = PDR_DEFAULTS.GRAVITY_NOMINAL_MS2;
          this.pendingStep = null;
          this.shakePeaks = [];
          this.suppressStepsUntilMs = nowMs + 580;
          this.inPositiveLobe = false;
          this.lobePeakBp = 0;
          return this._makeResult({ jump: true, gyroUpdated, hasValidAccel: true, hasValidRot: hasRot, gyroStationary });
        }
        if (this.unloadedEndMs !== null && nowMs - this.unloadedEndMs > 450) {
          this.unloadedEndMs = null;
          this.minFlightMag = PDR_DEFAULTS.GRAVITY_NOMINAL_MS2;
        }
      }

      // 2. 2-Peak Lateral Shake Detector
      const curShakeSign = Math.abs(hx) >= Math.abs(hy) ? (hx >= 0 ? 1 : -1) : (hy >= 0 ? 1 : -1);
      if (dynMag < 6.5 || (this.lastShakeSign && curShakeSign !== this.lastShakeSign && dynMag > 10.0)) {
        this.shakeArmed = true;
      }
      if (shakeEnabled && nowMs - this.lastJumpMs > 650 && dynMag > 12.2 && (horizMag >= Math.abs(vertDyn) * 0.75 || dynMag > 14.5)) {
        this.pendingStep = null;
        let writeIdx = 0;
        for (let i = 0; i < this.shakePeaks.length; i++) {
          if (nowMs - this.shakePeaks[i] <= 750) {
            this.shakePeaks[writeIdx++] = this.shakePeaks[i];
          }
        }
        this.shakePeaks.length = writeIdx;
        const lastPk = this.shakePeaks.length ? this.shakePeaks[this.shakePeaks.length - 1] : -Infinity;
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

      // 3. Sample-Rate-Invariant 2nd-Order Butterworth Walking Bandpass (0.35 - 2.8 Hz) + 3.5 Hz HF Tracker
      const bpHp = this.bpHpf.process(vertDyn, dt);
      const bp = this.bpLpf.process(bpHp, dt);
      const hf = this.hfHpf.process(vertDyn, dt);
      this.bpInitialized = true;
      this.lpFast = bp;
      this.lpSlow = vertDyn - bp;

      const envAlpha = 1 - Math.exp(-dt / 0.16);
      this.bpEnv += envAlpha * (Math.abs(bp) - this.bpEnv);
      this.hfEnv += envAlpha * (Math.abs(hf) - this.hfEnv);
      const hfRatio = this.hfEnv / Math.max(0.15, this.bpEnv);

      if (Math.abs(bp) < 0.35 && Math.abs(vertDyn) < 0.50) {
        const nfAlpha = 1 - Math.exp(-dt / 1.5);
        this.noiseFloor = clampNum(this.noiseFloor + nfAlpha * (Math.abs(bp) - this.noiseFloor), 0.04, 0.25);
      }

      const maxIdleMs = Math.max(PDR_DEFAULTS.ONSET_EXPIRY_MS, this.cadenceMs * 1.75);
      if (nowMs - this.lastCandMs > maxIdleMs) {
        this.cadenceConfidence = Math.max(0, this.cadenceConfidence - dt * 1.5);
        if (this.cadenceConfidence === 0) {
          this.recentPeaks = [];
          this.turnOnsetBuf = [];
        }
      }

      const telemetry = { gyroUpdated, hasValidAccel: true, hasValidRot: hasRot, gyroStationary };

      if (nowMs < this.suppressStepsUntilMs) {
        this.inPositiveLobe = false;
        this.lobePeakBp = 0;
        this.lobePeakHorizMag = 0;
        this.lobePeakVertAbs = 0;
        this.lobePeakHfRatio = 0;
        this.recentValleyBp = 0;
        this.bpHpf.reset();
        this.bpLpf.reset();
        this.hfHpf.reset();
        if (this.pendingStep && nowMs >= this.pendingStep.commitAtMs) {
          const c = this.pendingStep;
          this.pendingStep = null;
          return this._commitStepNow(c, telemetry);
        }
        return this._makeResult(telemetry);
      }

      const cfg = resolveSensConfig(sensMode, sensConfig);
      const extTurn = (nowMs - this.externalTurnRateAtMs <= 350) ? this.externalTurnRateDegPerSec : 0;
      const effTurn = Math.max(Math.abs(yawRateDegPerSec), extTurn, this.recentYawPeakDegPerSec * 0.85);

      if (bp <= 0) {
        const valleyStale = nowMs - this.recentValleyMs > PDR_DEFAULTS.VALLEY_EXPIRY_MS;
        if (valleyStale || bp < this.recentValleyBp) {
          this.recentValleyBp = bp;
          this.recentValleyMs = nowMs;
        }
        this.cycleRawMin = valleyStale ? Math.min(0, vertDyn) : Math.min(this.cycleRawMin, vertDyn);
      }

      let flushedCommit = null;

      if (!this.inPositiveLobe) {
        if (bp > 0.12) {
          this.inPositiveLobe = true;
          this.lobeStartMs = nowMs;
          this.lobePeakBp = bp;
          this.lobePeakMs = nowMs;
          this.lobePeakHeadingDeg = this.headingDeg;
          this.lobePeakHorizMag = horizMag;
          this.lobePeakVertAbs = Math.abs(vertDyn);
          this.lobePeakHfRatio = hfRatio;
          this.cycleRawMax = vertDyn;
        }
      } else {
        if (bp > this.lobePeakBp) {
          this.lobePeakBp = bp;
          this.lobePeakMs = nowMs;
          this.lobePeakHeadingDeg = this.headingDeg;
          this.lobePeakHfRatio = hfRatio;
        }
        if (horizMag > this.lobePeakHorizMag) this.lobePeakHorizMag = horizMag;
        if (Math.abs(vertDyn) > this.lobePeakVertAbs) this.lobePeakVertAbs = Math.abs(vertDyn);
        if (vertDyn > this.cycleRawMax) this.cycleRawMax = vertDyn;

        const lobeDurMs = nowMs - this.lobeStartMs;
        if (bp <= Math.max(0.08, this.lobePeakBp * 0.85)) {
          const hasValley = (nowMs - this.recentValleyMs <= PDR_DEFAULTS.VALLEY_EXPIRY_MS) && (this.recentValleyBp < -0.15);
          const prom = hasValley ? (this.lobePeakBp - this.recentValleyBp) : (this.lobePeakBp * 1.9);
          const gapMs = this.lobePeakMs - this.lastCandMs;

          this.inPositiveLobe = false;
          const rawSwing = Math.max(0.4, this.cycleRawMax - this.cycleRawMin);
          this.cycleRawMin = Math.min(0, vertDyn);
          this.cycleRawMax = 0;
          this.recentValleyBp = Math.min(0, bp);
          this.recentValleyMs = nowMs;

          const slowRefractory = this.lastLobeDurMs > 320 ? Math.min(1000, this.lastLobeDurMs * 1.45) : 0;
          const minGap = Math.max(
            slowRefractory,
            this.cadenceConfidence >= 0.4
              ? Math.max(270, Math.min(cfg.minGapMs, this.cadenceMs * 0.52))
              : cfg.minGapMs
          );
          const validTiming = lobeDurMs <= PDR_DEFAULTS.LOBE_MAX_DUR_MS && gapMs >= minGap;
          const isTapOrShake = this._isImpulsiveTapOrShake(this.lobePeakBp, this.lobePeakVertAbs, this.lobePeakHfRatio, lobeDurMs);
          const horizDominated = this.lobePeakHorizMag > Math.max(4.5, this.lobePeakVertAbs * 3.2) ||
            (this.lobePeakHorizMag > 2.6 && this.lobePeakHorizMag > this.lobePeakVertAbs * 2.2);

          if (validTiming && !isTapOrShake && !horizDominated && accelMag >= 4.0) {
            const candValid = this.firstStepCandidate && this.lobePeakMs <= this.firstStepCandidate.expiresAtMs;
            const inActiveWalk = this.cadenceConfidence >= 0.40 || (this.lobePeakMs - this.lastStepMs <= maxIdleMs);
            const scaledMinPeak = cfg.minPeak * PDR_DEFAULTS.UNITY_GAIN_SCALE;

            const onBeat = this.cadenceConfidence >= 0.35 && Math.abs(gapMs - this.cadenceMs) / Math.max(350, this.cadenceMs) < 0.34;
            let dominantPeak = scaledMinPeak;
            for (let i = 0; i < this.recentPeaks.length; i++) {
              if (this.recentPeaks[i] > dominantPeak) dominantPeak = this.recentPeaks[i];
            }
            const reqPeak = onBeat
              ? Math.max(this.noiseFloor * 4.0, Math.min(scaledMinPeak * 0.62, dominantPeak * 0.40))
              : Math.max(this.noiseFloor * 4.2, scaledMinPeak * 0.78);
            const reqProm = reqPeak * 1.85;
            const notFilterRing = this.lobePeakVertAbs >= reqPeak * 0.68;

            if (notFilterRing && this.lobePeakBp >= reqPeak && prom >= reqProm) {
              this.lastLobeDurMs = lobeDurMs;
              const stepLenM = this._computeStride(rawSwing, baseStrideM, adaptiveStride, calibratedSwingRef);

              // Turning-onset consistency gate: when starting from standstill while actively turning,
              // require 3 rhythmic steps before committing (separates curved walk from turning in place).
              const activeTurnNow = Math.max(Math.abs(yawRateDegPerSec), extTurn);
              if (!inActiveWalk && activeTurnNow > PDR_DEFAULTS.TURN_ONSET_RATE_DEG_S) {
                let wIdx = 0;
                for (let i = 0; i < this.turnOnsetBuf.length; i++) {
                  if (this.lobePeakMs - this.turnOnsetBuf[i].detectedAtMs <= 5000) {
                    this.turnOnsetBuf[wIdx++] = this.turnOnsetBuf[i];
                  }
                }
                this.turnOnsetBuf.length = wIdx;
                this.turnOnsetBuf.push({
                  strideM: stepLenM,
                  rawSwing,
                  headingDeg: this.lobePeakHeadingDeg,
                  detectedAtMs: this.lobePeakMs,
                  peakBp: this.lobePeakBp
                });
                this.lastCandMs = this.lobePeakMs;

                if (this.turnOnsetBuf.length >= 3) {
                  const len = this.turnOnsetBuf.length;
                  const c0 = this.turnOnsetBuf[len - 3];
                  const c1 = this.turnOnsetBuf[len - 2];
                  const c2 = this.turnOnsetBuf[len - 1];
                  const dt1 = c1.detectedAtMs - c0.detectedAtMs;
                  const dt2 = c2.detectedAtMs - c1.detectedAtMs;
                  const periodMatch = Math.abs(dt2 - dt1) / Math.max(350, dt1) < 0.25;
                  const pMin = Math.min(c0.peakBp, c1.peakBp, c2.peakBp);
                  const pMax = Math.max(c0.peakBp, c1.peakBp, c2.peakBp);
                  if (periodMatch && (pMin / pMax) >= 0.68) {
                    this.cadenceMs = (dt1 + dt2) / 2;
                    this.cadenceConfidence = 0.75;
                    this.recentPeaks = [c0.peakBp, c1.peakBp, c2.peakBp];
                    this.lastStepMs = c2.detectedAtMs;
                    for (const prev of [c0, c1]) {
                      const r = (prev.headingDeg * Math.PI) / 180;
                      this.x += Math.sin(r) * prev.strideM;
                      this.y += Math.cos(r) * prev.strideM;
                    }
                    this.turnOnsetBuf = [];
                    if (this.pendingStep) {
                      flushedCommit = this.pendingStep;
                    }
                    this.pendingStep = {
                      commitAtMs: nowMs,
                      strideM: c0.strideM + c1.strideM + c2.strideM,
                      applyStrideM: c2.strideM,
                      lastStrideM: c2.strideM,
                      stepCount: 3,
                      headingDeg: c2.headingDeg,
                      detectedAtMs: c2.detectedAtMs,
                      rawSwing: c2.rawSwing,
                      stepSwings: [c0.rawSwing, c1.rawSwing, c2.rawSwing],
                      prevStep: null
                    };
                  } else {
                    this.turnOnsetBuf = [c1, c2];
                  }
                }
              } else {
                // Normal non-turning onset or active walking
                this.turnOnsetBuf = [];
                if (gapMs >= 290 && gapMs <= PDR_DEFAULTS.ONSET_EXPIRY_MS) {
                  if (this.cadenceConfidence === 0) {
                    this.cadenceMs = gapMs;
                    this.cadenceConfidence = 0.45;
                  } else {
                    const relErr = Math.abs(gapMs - this.cadenceMs) / Math.max(350, this.cadenceMs);
                    if (relErr < 0.35) {
                      this.cadenceMs = this.cadenceMs * 0.72 + gapMs * 0.28;
                      this.cadenceConfidence = Math.min(1.0, this.cadenceConfidence + 0.25);
                    } else {
                      this.cadenceMs = this.cadenceMs * 0.50 + gapMs * 0.50;
                      this.cadenceConfidence = Math.max(0.20, this.cadenceConfidence - 0.15);
                    }
                  }
                }
                this.lastCandMs = this.lobePeakMs;
                this.recentPeaks.push(this.lobePeakBp);
                if (this.recentPeaks.length > 4) this.recentPeaks.shift();

                const crispFirstStep = this.lobePeakBp >= scaledMinPeak * 1.45 && prom >= scaledMinPeak * 2.4;
                if (!inActiveWalk && !candValid && !crispFirstStep) {
                  this.firstStepCandidate = {
                    strideM: stepLenM,
                    rawSwing,
                    headingDeg: this.lobePeakHeadingDeg,
                    detectedAtMs: this.lobePeakMs,
                    expiresAtMs: this.lobePeakMs + PDR_DEFAULTS.ONSET_EXPIRY_MS
                  };
                } else {
                  const prevStep = candValid ? this.firstStepCandidate : null;
                  const extraSteps = prevStep ? 1 : 0;
                  const extraStride = prevStep ? prevStep.strideM : 0;
                  this.firstStepCandidate = null;
                  if (this.pendingStep) {
                    flushedCommit = this.pendingStep;
                  }
                  this.pendingStep = {
                    commitAtMs: nowMs,
                    strideM: stepLenM + extraStride,
                    lastStrideM: stepLenM,
                    stepCount: 1 + extraSteps,
                    headingDeg: this.lobePeakHeadingDeg,
                    detectedAtMs: this.lobePeakMs,
                    rawSwing,
                    stepSwings: prevStep ? [prevStep.rawSwing, rawSwing] : [rawSwing],
                    prevStep
                  };
                }
              }
            }
          }
        }
      }

      if (flushedCommit) {
        return this._commitStepNow(flushedCommit, telemetry);
      }

      if (this.pendingStep && nowMs >= this.pendingStep.commitAtMs) {
        const committed = this.pendingStep;
        this.pendingStep = null;
        return this._commitStepNow(committed, telemetry);
      }

      return this._makeResult(telemetry);
    }
  }

  const api = {
    PDR_DEFAULTS,
    normalizeDeg,
    shortestAngleDiffDeg,
    computeTiltCompensatedHeading,
    quatNormalize,
    quatRotateVec,
    initQuatFromGravity,
    BilinearBiquad,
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

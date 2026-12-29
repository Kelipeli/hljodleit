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
    BP_HPF_HZ: 0.52,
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
    ONSET_EXPIRY_MS: 3200,
    TURN_ONSET_RATE_DEG_S: 22.0,
    RAPID_SPIN_SUPPRESS_DEG_S: 58.0,
    COMP_TURN_PAUSE_DEG_S: 6.0
  });

  // M3sw stillness-corroborated gyro bias & innovation-gated magnetometer trust parameters.
  const M3SW_CFG = Object.freeze({
    biasPerAxisLim: 3.5,
    biasGateMarginDegS: 0.5,
    uncalBlindMaxDegS: 1.2,
    accelStdMax: 0.30,
    accelMeanTol: 0.45,
    gyroStdMax: 1.0,
    statsTauSec: 0.28,
    biasDwellMs: 1400,
    biasConvergeMs: 2200,
    magStillRateMaxDegS: 1.15,
    magStillRmsMaxDeg: 4.5,
    magStillSlopeSeMult: 1.0,
    magStepJumpDeg: 9.0,
    magDevMaxDeg: 5.0,
    magRateMaxDegS: 4.5,
    magRecoverTolDeg: 8.0,
    magRecoverDwellMs: 550,
    compGainTauSec: 1.2,
    compMaxPullDegS: 4.5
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

  let cachedNavUa = null;
  let cachedNavPlatform = null;
  let cachedNavTouch = -1;
  let cachedPolaritySign = 1;
  function detectGravityPolaritySign(nav, overrideSign) {
    if (overrideSign === 1 || overrideSign === -1) return overrideSign;
    const navObj = nav !== undefined ? nav : (typeof navigator !== 'undefined' ? navigator : null);
    if (!navObj) return 1;
    const ua = navObj.userAgent || '';
    const plat = navObj.platform || '';
    const touch = navObj.maxTouchPoints || 0;
    if (ua === cachedNavUa && plat === cachedNavPlatform && touch === cachedNavTouch) return cachedPolaritySign;
    const isIOS = /iPad|iPhone|iPod/i.test(ua) || (plat === 'MacIntel' && touch > 1);
    cachedNavUa = ua;
    cachedNavPlatform = plat;
    cachedNavTouch = touch;
    cachedPolaritySign = isIOS ? -1 : 1;
    return cachedPolaritySign;
  }

  let cachedAxisUa = null;
  let cachedAxisPlatform = null;
  let cachedAxisTouch = -1;
  let cachedAxisOrder = 'w3c';
  function detectGyroAxisOrder(nav, overrideOrder) {
    if (overrideOrder === 'w3c' || overrideOrder === 'ios_xyz') return overrideOrder;
    const navObj = nav !== undefined ? nav : (typeof navigator !== 'undefined' ? navigator : null);
    if (!navObj) return 'w3c';
    const ua = navObj.userAgent || '';
    const plat = navObj.platform || '';
    const touch = navObj.maxTouchPoints || 0;
    if (ua === cachedAxisUa && plat === cachedAxisPlatform && touch === cachedAxisTouch) return cachedAxisOrder;
    // Verified on real iOS 18.7 Safari trace: WebKit emits rotationRate.{alpha,beta,gamma} = (X,Y,Z).
    const isIOS = /iPad|iPhone|iPod/i.test(ua) || (plat === 'MacIntel' && touch > 1);
    cachedAxisUa = ua;
    cachedAxisPlatform = plat;
    cachedAxisTouch = touch;
    cachedAxisOrder = isIOS ? 'ios_xyz' : 'w3c';
    return cachedAxisOrder;
  }

  function mapRotationAxes(rotationRate, hasRotA, hasRotB, hasRotG, axisOrder, gyroLim) {
    const a = hasRotA ? clampNum(rotationRate.alpha, -gyroLim, gyroLim) : 0;
    const b = hasRotB ? clampNum(rotationRate.beta, -gyroLim, gyroLim) : 0;
    const g = hasRotG ? clampNum(rotationRate.gamma, -gyroLim, gyroLim) : 0;
    if (axisOrder === 'ios_xyz') {
      return { gxRaw: a, gyRaw: b, gzRaw: g, hasAll: hasRotA && hasRotB && hasRotG };
    }
    return { gxRaw: b, gyRaw: g, gzRaw: a, hasAll: hasRotA && hasRotB && hasRotG };
  }

  const PRESET_MEDIUM = Object.freeze({ minProm: 1.02, minPeak: 0.48, minLobeMs: 90, minGapMs: 310, bpScale: 0.62, entryBp: 0.10, valleyBp: -0.10 });
  const PRESET_FIRM = Object.freeze({ minProm: 1.45, minPeak: 0.68, minLobeMs: 100, minGapMs: 340, bpScale: 1.00, entryBp: 0.12, valleyBp: -0.14 });
  const PDR_SENSITIVITY_PRESETS = Object.freeze({
    very_light: Object.freeze({ minProm: 0.62, minPeak: 0.30, minLobeMs: 80,  minGapMs: 270, bpScale: 0.46, entryBp: 0.075, valleyBp: -0.07 }),
    gentle:     Object.freeze({ minProm: 0.78, minPeak: 0.37, minLobeMs: 85,  minGapMs: 280, bpScale: 0.52, entryBp: 0.085, valleyBp: -0.08 }),
    light:      Object.freeze({ minProm: 0.88, minPeak: 0.42, minLobeMs: 85,  minGapMs: 295, bpScale: 0.55, entryBp: 0.085, valleyBp: -0.085 }),
    medium:     PRESET_MEDIUM,
    normal:     PRESET_MEDIUM,
    hand:       PRESET_MEDIUM,
    firm:       PRESET_FIRM,
    pocket:     PRESET_FIRM
  });

  function resolveSensConfig(sensMode, sensConfig) {
    const base = PDR_SENSITIVITY_PRESETS[sensMode] || PDR_SENSITIVITY_PRESETS.medium;
    if (sensConfig && typeof sensConfig === 'object') {
      const customMinProm = Number.isFinite(sensConfig.minProm);
      const customMinPeak = Number.isFinite(sensConfig.minPeak);
      const minProm = customMinProm ? Math.max(0.25, sensConfig.minProm) : base.minProm;
      const minPeak = customMinPeak ? Math.max(0.12, sensConfig.minPeak) : base.minPeak;
      const minLobeMs = Number.isFinite(sensConfig.minLobeMs) ? Math.max(40, sensConfig.minLobeMs) : base.minLobeMs;
      const minGapMs = Number.isFinite(sensConfig.minGapMs) ? Math.max(200, sensConfig.minGapMs) : base.minGapMs;
      return { minProm, minPeak, minLobeMs, minGapMs, customMinProm, customMinPeak, bpScale: base.bpScale || 1.0, entryBp: base.entryBp || 0.12, valleyBp: base.valleyBp || -0.15 };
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
      this.outdoorLegacy = Boolean(config && config.outdoorLegacy);
      this.initialAxisOrder = (config && (config.gyroAxisOrder === 'ios_xyz' || config.gyroAxisOrder === 'w3c'))
        ? config.gyroAxisOrder
        : 'w3c';
      this.gyroAxisOrder = this.initialAxisOrder;
      this.mahony = new Mahony6AxisGravity(kP, kI);
      this.bpHpf = new BilinearBiquad('hpf', PDR_DEFAULTS.BP_HPF_HZ);
      this.bpLpf = new BilinearBiquad('lpf', PDR_DEFAULTS.BP_LPF_HZ);
      this.hfHpf = new BilinearBiquad('hpf', PDR_DEFAULTS.HF_HPF_HZ);
      this.gyroBias = { x: 0, y: 0, z: 0 };
      this.gyroBiasLearned = false;
      this.recentPeaks = [];
      this.turnOnsetBuf = [];
      this.shakePeaks = [];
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
      this.gravEst = null;
      this.gRef = PDR_DEFAULTS.GRAVITY_NOMINAL_MS2;
      this.lpFast = 0;
      this.lpSlow = 0;
      this.bpInitialized = false;
      this.bpEnv = 0;
      this.hfEnv = 0;
      this.noiseFloor = 0.06;
      this.gyroBias = savedBias;
      this.gyroBiasLearned = savedBiasLearned;
      this.gyroAxisOrder = this.initialAxisOrder || 'w3c';
      this._axisWin = { active: false, startMs: 0, prevOrientDeg: null, accumOrientDeg: 0, intW3c: 0, intIos: 0, pathW3c: 0, pathIos: 0, matches: 0, mismatches: 0, locked: false };
      this.stillSinceMs = null;
      this.recentYawPeakDegPerSec = 0;
      this.inPositiveLobe = false;
      this.lobeStartMs = 0;
      this.lobePeakBp = 0;
      this.lobePeakMs = 0;
      this.lobePeakHeadingDeg = 0;
      this.lobePeakHorizMag = 0;
      this.lobePeakVertAbs = 0;
      this.lobePeakVertPos = 0;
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
      this.recentPeaks.length = 0;
      this.turnOnsetBuf.length = 0;
      this.firstStepCandidate = null;
      this.suppressStepsUntilMs = -Infinity;
      this.unloadedStartMs = null;
      this.unloadedEndMs = null;
      this.minFlightMag = PDR_DEFAULTS.GRAVITY_NOMINAL_MS2;
      this.lastJumpMs = -Infinity;
      this.shakePeaks.length = 0;
      this.lastShakeMs = -Infinity;
      this.shakeArmed = true;
      this.lastShakeSign = 0;
      this.externalTurnRateDegPerSec = 0;
      this.externalTurnRateAtMs = -Infinity;
      this._fs = {
        statsInit: false,
        accMean: PDR_DEFAULTS.GRAVITY_NOMINAL_MS2, accVar: 0,
        gxMean: 0, gyMean: 0, gzMean: 0,
        gxVar: 0, gyVar: 0, gzVar: 0,
        accSteady: false, gyroSteady: false,
        stillCandStartMs: null,
        gyroN: 0, gyroSumX: 0, gyroSumY: 0, gyroSumZ: 0,
        magN: 0, magT0Ms: null, magBaseDeg: 0, magUnwrapPrev: 0,
        sumT: 0, sumT2: 0, sumY: 0, sumY2: 0, sumTY: 0,
        magLastMs: -Infinity,
        innovRefDeg: null, innovEmaDeg: null, innovFastDeg: null, innovSlowDeg: null,
        innovDevDeg: 0, innovRateDegPerSec: 0,
        magTrusted: false, magCleanAccumMs: 0
      };
    }

    _resetStillCand() {
      const f = this._fs;
      f.stillCandStartMs = null;
      f.gyroN = 0; f.gyroSumX = 0; f.gyroSumY = 0; f.gyroSumZ = 0;
      f.magN = 0; f.magT0Ms = null; f.magBaseDeg = 0; f.magUnwrapPrev = 0;
      f.sumT = 0; f.sumT2 = 0; f.sumY = 0; f.sumY2 = 0; f.sumTY = 0;
    }

    _pushMagOls(norm, nowMs) {
      const f = this._fs;
      f.magLastMs = nowMs;
      if (this.gyroBiasLearned || f.stillCandStartMs === null) return;
      if (f.magN === 0) {
        f.magT0Ms = nowMs; f.magBaseDeg = norm; f.magUnwrapPrev = 0;
        f.magN = 1; f.sumT = 0; f.sumT2 = 0; f.sumY = 0; f.sumY2 = 0; f.sumTY = 0;
      } else {
        const tSec = (nowMs - f.magT0Ms) / 1000;
        const y = f.magUnwrapPrev + shortestAngleDiffDeg(normalizeDeg(f.magBaseDeg + f.magUnwrapPrev), norm);
        f.magUnwrapPrev = y; f.magN += 1;
        f.sumT += tSec; f.sumT2 += tSec * tSec; f.sumY += y; f.sumY2 += y * y; f.sumTY += tSec * y;
      }
    }

    _evalMagOls(nowMs) {
      const f = this._fs;
      if (f.magN < 12 || f.magT0Ms === null || (nowMs - f.magT0Ms) < M3SW_CFG.biasDwellMs) return { ok: false, meanDeg: null };
      const n = f.magN;
      const denom = n * f.sumT2 - f.sumT * f.sumT;
      if (denom <= 1e-6) return { ok: false, meanDeg: null };
      const slope = (n * f.sumTY - f.sumT * f.sumY) / denom;
      const intercept = (f.sumY - slope * f.sumT) / n;
      const rss = Math.max(0, f.sumY2 - intercept * f.sumY - slope * f.sumTY);
      const rms = Math.sqrt(rss / n);
      const seSlope = n > 2 ? Math.sqrt((rss / (n - 2)) / (denom / n)) : Infinity;
      return {
        ok: (Math.abs(slope) + M3SW_CFG.magStillSlopeSeMult * seSlope) < M3SW_CFG.magStillRateMaxDegS && rms < M3SW_CFG.magStillRmsMaxDeg,
        meanDeg: normalizeDeg(f.magBaseDeg + f.sumY / n)
      };
    }

    syncHeadingReference() {
      const f = this._fs;
      if (!f) return;
      const ref = this.lastOrientDeg !== null ? normalizeDeg(this.headingDeg - this.lastOrientDeg) : null;
      f.innovRefDeg = ref;
      f.innovEmaDeg = ref;
      f.innovFastDeg = ref;
      f.innovSlowDeg = ref;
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
      this.firstStepCandidate = null;
      this.turnOnsetBuf.length = 0;
      this.inPositiveLobe = false;
      this.lobePeakBp = 0;
      this.lobePeakHorizMag = 0;
      this.lobePeakVertAbs = 0;
      this.lobePeakVertPos = 0;
      this.lobePeakHfRatio = 0;
    }

    clearPendingMotion() {
      this.inPositiveLobe = false;
      this.lobePeakBp = 0;
      this.lobePeakHorizMag = 0;
      this.lobePeakVertAbs = 0;
      this.lobePeakVertPos = 0;
      this.lobePeakHfRatio = 0;
      this.firstStepCandidate = null;
      this.turnOnsetBuf.length = 0;
      this.recentValleyBp = 0;
      this.recentValleyMs = -Infinity;
      this.cycleRawMin = 0;
      this.cycleRawMax = 0;
      this.unloadedStartMs = null;
      this.unloadedEndMs = null;
      this.minFlightMag = PDR_DEFAULTS.GRAVITY_NOMINAL_MS2;
      this.shakePeaks.length = 0;
      this.shakeArmed = true;
      this.lastShakeSign = 0;
      this.stillSinceMs = null;
      this.recentYawPeakDegPerSec = 0;
      this.externalTurnRateDegPerSec = 0;
      this.lastSampleMs = null;
      this.prevDtSec = 1 / 60;
      if (this._axisWin) this._axisWin.active = false;
      this.bpInitialized = false;
      this.bpHpf.reset();
      this.bpLpf.reset();
      this.hfHpf.reset();
    }

    onPause() {
      this.clearPendingMotion();
      if (this._fs) {
        this._fs.statsInit = false;
        this._fs.accSteady = false;
        this._fs.gyroSteady = false;
        this._resetStillCand();
        this._fs.innovEmaDeg = this._fs.innovRefDeg;
        this._fs.innovFastDeg = null;
        this._fs.innovSlowDeg = null;
        this._fs.innovDevDeg = 0;
        this._fs.innovRateDegPerSec = 0;
        this._fs.magTrusted = this._fs.innovRefDeg !== null;
        this._fs.magCleanAccumMs = 0;
      }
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
      this.syncHeadingReference();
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
      if (nowMs !== null && Number.isFinite(nowMs)) {
        this._pushMagOls(norm, nowMs);
      }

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

      const dtOrient = (nowMs !== null && Number.isFinite(nowMs) && prevOrientMs !== null && nowMs > prevOrientMs)
        ? clampNum((nowMs - prevOrientMs) / 1000, 0.005, 0.5)
        : 0.02;

      const f = this._fs;
      const innov = normalizeDeg(this.headingDeg - norm);
      if (f.innovRefDeg === null) {
        f.innovRefDeg = innov;
        f.innovEmaDeg = innov;
        f.innovFastDeg = innov;
        f.innovSlowDeg = innov;
        f.innovDevDeg = 0;
        f.magTrusted = true;
        f.magCleanAccumMs = 0;
      } else {
        const aFast = 1 - Math.exp(-dtOrient / 0.14);
        const aSlow = 1 - Math.exp(-dtOrient / 1.20);
        const aDev = 1 - Math.exp(-dtOrient / 0.35);
        const dEma = shortestAngleDiffDeg(f.innovEmaDeg, innov);
        f.innovEmaDeg = normalizeDeg(f.innovEmaDeg + dEma * aFast);
        if (f.innovFastDeg === null) { f.innovFastDeg = innov; f.innovSlowDeg = innov; }
        f.innovFastDeg = normalizeDeg(f.innovFastDeg + shortestAngleDiffDeg(f.innovFastDeg, innov) * aFast);
        f.innovSlowDeg = normalizeDeg(f.innovSlowDeg + shortestAngleDiffDeg(f.innovSlowDeg, innov) * aSlow);
        f.innovDevDeg += aDev * (Math.abs(shortestAngleDiffDeg(f.innovEmaDeg, innov)) - f.innovDevDeg);
        f.innovRateDegPerSec = shortestAngleDiffDeg(f.innovSlowDeg, f.innovFastDeg) / 1.06;

        const errFromRef = Math.abs(shortestAngleDiffDeg(f.innovRefDeg, innov));
        const emaErrFromRef = Math.abs(shortestAngleDiffDeg(f.innovRefDeg, f.innovEmaDeg));
        const magOsc = f.innovDevDeg > M3SW_CFG.magDevMaxDeg;
        const magRamp = Math.abs(f.innovRateDegPerSec) > M3SW_CFG.magRateMaxDegS;
        const magJump = Math.abs(dEma) > M3SW_CFG.magStepJumpDeg || emaErrFromRef > M3SW_CFG.magStepJumpDeg;

        if (f.magTrusted) {
          if (magOsc || magRamp || magJump) { f.magTrusted = false; f.magCleanAccumMs = 0; }
          else f.magCleanAccumMs += dtOrient * 1000;
        } else if (emaErrFromRef <= M3SW_CFG.magRecoverTolDeg && !magOsc && !magRamp && errFromRef <= M3SW_CFG.magRecoverTolDeg * 1.4) {
          f.magCleanAccumMs += dtOrient * 1000;
          if (f.magCleanAccumMs >= M3SW_CFG.magRecoverDwellMs) f.magTrusted = true;
        } else {
          f.magCleanAccumMs = 0;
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
          const calStillBlock = this.gyroBiasLearned && f.accSteady && f.gyroSteady;
          const turningFast = !this.outdoorLegacy && Math.abs(this.recentYawPeakDegPerSec) > PDR_DEFAULTS.COMP_TURN_PAUSE_DEG_S;
          if (f.magTrusted && !this.gyroFrozen && !calStillBlock && !turningFast && f.magCleanAccumMs >= 350) {
            const targetH = normalizeDeg(norm + f.innovRefDeg);
            const err = shortestAngleDiffDeg(this.headingDeg, targetH);
            const alpha = 1 - Math.exp(-dtOrient / M3SW_CFG.compGainTauSec);
            const maxStep = M3SW_CFG.compMaxPullDegS * dtOrient;
            this.headingDeg = normalizeDeg(this.headingDeg + clampNum(err * alpha, -maxStep, maxStep));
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
      if (lobePeakVert > 2.2 && (lobePeakBp / Math.max(0.01, lobePeakVert)) < 0.42) return true;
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
        gyroAxisOrder = 'w3c',
        shakeCooldownMs: rawShakeCooldown = 1600
      } = sample;

      if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) {
        return this._makeResult();
      }

      const outdoorLegacy = this.outdoorLegacy;
      const rawAx0 = accWithGrav && typeof accWithGrav === 'object' ? accWithGrav.x : null;
      const rawAy0 = accWithGrav && typeof accWithGrav === 'object' ? accWithGrav.y : null;
      const rawAz0 = accWithGrav && typeof accWithGrav === 'object' ? accWithGrav.z : null;
      const hasFiniteAccel =
        typeof rawAx0 === 'number' && Number.isFinite(rawAx0) &&
        typeof rawAy0 === 'number' && Number.isFinite(rawAy0) &&
        typeof rawAz0 === 'number' && Number.isFinite(rawAz0);
      const polaritySign = (rawPolarity === -1 || rawPolarity === 1) ? rawPolarity : 1;
      const accLim = PDR_DEFAULTS.ACCEL_CLAMP_MS2;
      const ax = hasFiniteAccel ? clampNum(rawAx0 * polaritySign, -accLim, accLim) : 0;
      const ay = hasFiniteAccel ? clampNum(rawAy0 * polaritySign, -accLim, accLim) : 0;
      const az = hasFiniteAccel ? clampNum(rawAz0 * polaritySign, -accLim, accLim) : PDR_DEFAULTS.GRAVITY_NOMINAL_MS2;
      const rawAccelMagPre = hasFiniteAccel ? Math.hypot(ax, ay, az) : 0;
      // OUT-013A: Reject continuous dead-zero {0,0,0} packets while allowing brief <600ms freefall during a jump.
      const hasValidAccel = hasFiniteAccel && (rawAccelMagPre > 0.25 || (Number.isFinite(this.lastAccelPacketMs) && nowMs - this.lastAccelPacketMs < 600));

      const hasRotA = Boolean(rotationRate && typeof rotationRate === 'object' && typeof rotationRate.alpha === 'number' && Number.isFinite(rotationRate.alpha));
      const hasRotB = Boolean(rotationRate && typeof rotationRate === 'object' && typeof rotationRate.beta === 'number' && Number.isFinite(rotationRate.beta));
      const hasRotG = Boolean(rotationRate && typeof rotationRate === 'object' && typeof rotationRate.gamma === 'number' && Number.isFinite(rotationRate.gamma));
      const hasRot = hasRotA || hasRotB || hasRotG;
      const hasAllRot = hasRotA && hasRotB && hasRotG;

      if (!hasValidAccel && !hasRot) {
        this.unloadedStartMs = null;
        this.unloadedEndMs = null;
        return this._makeResult();
      }

      if (rawAccelMagPre > 0.25) this.lastAccelPacketMs = nowMs;
      if (hasRot) this.lastGyroPacketMs = nowMs;

      // Reject duplicate or out-of-order timestamps without mutating lastSampleMs or integrating phantom yaw.
      if (this.lastSampleMs !== null && nowMs <= this.lastSampleMs) {
        if (this._axisWin && nowMs < this.lastSampleMs) this._axisWin.active = false;
        return this._makeResult({ hasValidAccel, hasValidRot: hasRot });
      }

      const prevSampleMs = this.lastSampleMs;
      const prevHeading = this.headingDeg;
      if (!outdoorLegacy && prevSampleMs !== null && (nowMs - prevSampleMs) > PDR_DEFAULTS.DT_GAP_RESET_MS) {
        this.clearPendingMotion();
      }

      const rawDtSec = prevSampleMs === null ? (1 / 60) : (nowMs - prevSampleMs) / 1000;
      let dt;
      if (outdoorLegacy) {
        dt = (prevSampleMs === null || rawDtSec > 0.5 || rawDtSec < 0)
          ? (1 / 60)
          : Math.min(0.12, Math.max(0.004, rawDtSec));
      } else {
        // Allow up to 0.25s for genuine low-rate streams (e.g. 5 Hz), but cap sudden single-packet gaps after fast streams.
        const maxDtAllowed = this.prevDtSec >= 0.12 ? PDR_DEFAULTS.DT_MAX_S : 0.08;
        dt = (prevSampleMs === null || rawDtSec > 0.5)
          ? (1 / 60)
          : clampNum(rawDtSec, PDR_DEFAULTS.DT_MIN_S, maxDtAllowed);
        if (prevSampleMs !== null && rawDtSec <= 0.5) {
          this.prevDtSec = clampNum(rawDtSec, PDR_DEFAULTS.DT_MIN_S, PDR_DEFAULTS.DT_MAX_S);
        }
      }
      this.lastSampleMs = nowMs;

      const baseStrideM = (typeof rawStride === 'number' && Number.isFinite(rawStride) && rawStride > 0)
        ? (outdoorLegacy ? rawStride : clampNum(rawStride, PDR_DEFAULTS.STRIDE_MIN_M, PDR_DEFAULTS.STRIDE_MAX_M))
        : PDR_DEFAULTS.STRIDE_DEFAULT_M;
      const shakeCooldownMs = (typeof rawShakeCooldown === 'number' && Number.isFinite(rawShakeCooldown) && rawShakeCooldown >= 0)
        ? rawShakeCooldown
        : 1600;

      const accelMag = hasValidAccel ? rawAccelMagPre : PDR_DEFAULTS.GRAVITY_NOMINAL_MS2;
      const gyroLim = PDR_DEFAULTS.GYRO_CLAMP_DEG_S;
      const activeAxisOrder = outdoorLegacy
        ? 'w3c'
        : ((gyroAxisOrder === 'ios_xyz' || gyroAxisOrder === 'w3c')
          ? gyroAxisOrder
          : (this.gyroAxisOrder || 'w3c'));
      if (!outdoorLegacy && (gyroAxisOrder === 'ios_xyz' || gyroAxisOrder === 'w3c')) {
        this.gyroAxisOrder = gyroAxisOrder;
      }
      const mapped = mapRotationAxes(rotationRate, hasRotA, hasRotB, hasRotG, activeAxisOrder, gyroLim);
      const gxRaw = mapped.gxRaw;
      const gyRaw = mapped.gyRaw;
      const gzRaw = mapped.gzRaw;
      const rawGyroMag = Math.hypot(gxRaw, gyRaw, gzRaw);
      let gxDeg = gxRaw;
      let gyDeg = gyRaw;
      let gzDeg = gzRaw;
      const rotDecay = Math.exp(-dt / 0.22);
      let suppressDriftThisTick = false;

      if (outdoorLegacy) {
        if (hasRot) {
          if (hasValidAccel && Math.abs(accelMag - 9.81) < 0.35 && rawGyroMag < 1.2) {
            if (this.stillSinceMs === null) this.stillSinceMs = nowMs;
            if (nowMs - this.stillSinceMs >= 800) {
              const bAlpha = Math.min(0.06, dt / 4.0);
              this.gyroBias.x = clampNum(this.gyroBias.x + bAlpha * (gxDeg - this.gyroBias.x), -1.5, 1.5);
              this.gyroBias.y = clampNum(this.gyroBias.y + bAlpha * (gyDeg - this.gyroBias.y), -1.5, 1.5);
              this.gyroBias.z = clampNum(this.gyroBias.z + bAlpha * (gzDeg - this.gyroBias.z), -1.5, 1.5);
            }
          } else {
            this.stillSinceMs = null;
          }
          gxDeg -= this.gyroBias.x;
          gyDeg -= this.gyroBias.y;
          gzDeg -= this.gyroBias.z;
        }
      } else {
        const f = this._fs;
        const exactZero = hasAllRot && gxRaw === 0 && gyRaw === 0 && gzRaw === 0;
        if (hasAllRot) {
          if (exactZero) {
            if (this.gyroFrozenSinceMs === null) this.gyroFrozenSinceMs = nowMs;
            this.gyroFrozen = (nowMs - this.gyroFrozenSinceMs >= PDR_DEFAULTS.GYRO_FROZEN_DWELL_MS);
          } else {
            this.gyroFrozenSinceMs = null;
            this.gyroFrozen = false;
          }
        } else if (hasRot) {
          // Partial-NaN rotation packets cannot bridge a frozen window, and any non-zero finite axis clears freeze.
          this.gyroFrozenSinceMs = null;
          if (gxRaw !== 0 || gyRaw !== 0 || gzRaw !== 0) {
            this.gyroFrozen = false;
          }
        }

        if (!f.statsInit || rawDtSec > 1.0) {
          f.statsInit = true;
          f.accMean = accelMag; f.accVar = 0;
          f.gxMean = gxRaw; f.gyMean = gyRaw; f.gzMean = gzRaw;
          f.gxVar = 0; f.gyVar = 0; f.gzVar = 0;
        } else {
          const a = 1 - Math.exp(-dt / M3SW_CFG.statsTauSec);
          const da = accelMag - f.accMean; f.accMean += a * da; f.accVar = (1 - a) * (f.accVar + a * da * da);
          const dx = gxRaw - f.gxMean; f.gxMean += a * dx; f.gxVar = (1 - a) * (f.gxVar + a * dx * dx);
          const dy = gyRaw - f.gyMean; f.gyMean += a * dy; f.gyVar = (1 - a) * (f.gyVar + a * dy * dy);
          const dz = gzRaw - f.gzMean; f.gzMean += a * dz; f.gzVar = (1 - a) * (f.gzVar + a * dz * dz);
        }

        f.accSteady = hasValidAccel && Math.sqrt(Math.max(0, f.accVar)) < M3SW_CFG.accelStdMax && Math.abs(f.accMean - this.gRef) < M3SW_CFG.accelMeanTol;
        f.gyroSteady = hasAllRot && !exactZero &&
          Math.max(Math.sqrt(Math.max(0, f.gxVar)), Math.sqrt(Math.max(0, f.gyVar)), Math.sqrt(Math.max(0, f.gzVar))) < M3SW_CFG.gyroStdMax;
        const maxAxisMean = Math.max(Math.abs(f.gxMean), Math.abs(f.gyMean), Math.abs(f.gzMean));
        const meanMag = Math.hypot(f.gxMean, f.gyMean, f.gzMean);
        const corrMeanMag = Math.hypot(f.gxMean - this.gyroBias.x, f.gyMean - this.gyroBias.y, f.gzMean - this.gyroBias.z);
        const withinBiasRange = this.gyroBiasLearned
          ? (corrMeanMag < 0.70)
          : (maxAxisMean <= M3SW_CFG.biasPerAxisLim + M3SW_CFG.biasGateMarginDegS);

        if (f.accSteady && f.gyroSteady && withinBiasRange && !this.gyroFrozen) {
          if (f.stillCandStartMs === null) {
            f.stillCandStartMs = nowMs;
            this.stillSinceMs = nowMs;
            f.gyroN = 0; f.gyroSumX = 0; f.gyroSumY = 0; f.gyroSumZ = 0; f.magN = 0;
          }
          f.gyroN += 1; f.gyroSumX += gxRaw; f.gyroSumY += gyRaw; f.gyroSumZ += gzRaw;
          const dwellMs = nowMs - f.stillCandStartMs;
          const inBlind = !this.gyroBiasLearned && meanMag < M3SW_CFG.uncalBlindMaxDegS;
          const inLearned = this.gyroBiasLearned && corrMeanMag < 0.70;
          const magFresh = (nowMs - f.magLastMs) <= 600;
          const magCorrob = (!this.gyroBiasLearned && !inBlind && magFresh && dwellMs >= M3SW_CFG.biasDwellMs)
            ? this._evalMagOls(nowMs)
            : { ok: false, meanDeg: null };

          if (dwellMs >= M3SW_CFG.biasDwellMs && f.gyroN >= 8 && (inLearned || inBlind || magCorrob.ok)) {
            const mX = f.gyroSumX / f.gyroN;
            const mY = f.gyroSumY / f.gyroN;
            const mZ = f.gyroSumZ / f.gyroN;
            const bLim = M3SW_CFG.biasPerAxisLim;
            const bAlpha = magCorrob.ok ? Math.min(0.35, dt / 0.20) : Math.min(0.10, dt / 1.5);
            this.gyroBias.x = clampNum(this.gyroBias.x + bAlpha * (mX - this.gyroBias.x), -bLim, bLim);
            this.gyroBias.y = clampNum(this.gyroBias.y + bAlpha * (mY - this.gyroBias.y), -bLim, bLim);
            this.gyroBias.z = clampNum(this.gyroBias.z + bAlpha * (mZ - this.gyroBias.z), -bLim, bLim);
            if (magCorrob.ok) suppressDriftThisTick = true;
            const gAlpha = 1 - Math.exp(-dt / 4.0);
            this.gRef += gAlpha * (f.accMean - this.gRef);

            const postMag = Math.hypot(mX - this.gyroBias.x, mY - this.gyroBias.y, mZ - this.gyroBias.z);
            if (dwellMs >= M3SW_CFG.biasConvergeMs && postMag < 0.35 && !this.gyroBiasLearned) {
              this.gyroBiasLearned = true;
              if (magCorrob.ok && f.innovRefDeg !== null && magCorrob.meanDeg !== null) {
                this.headingDeg = normalizeDeg(magCorrob.meanDeg + f.innovRefDeg);
                f.innovEmaDeg = f.innovRefDeg;
                f.innovFastDeg = f.innovRefDeg;
                f.innovSlowDeg = f.innovRefDeg;
              }
            }
          }
        } else {
          this.stillSinceMs = null;
          this._resetStillCand();
        }
        if (hasRot) {
          gxDeg -= this.gyroBias.x;
          gyDeg -= this.gyroBias.y;
          gzDeg -= this.gyroBias.z;
        }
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
        const inHandheldDeadband = outdoorLegacy
          ? (rawGyroMag < 1.2 && Math.abs(yawRateDegPerSec) < 0.70)
          : ((this.gyroBiasLearned ? corrGyroMag < 0.70 : rawGyroMag < 1.2) && Math.abs(yawRateDegPerSec) < 0.70);
        if (inHandheldDeadband) {
          gyroStationary = true;
          this.gyroUsableStreak = 0;
          if (!outdoorLegacy && this.hasGyro && !this.gyroFrozen) {
            this.lastGyroUsableMs = nowMs;
            if (this.lastOrientDeg !== null) this.lastGyroAnchorOrientDeg = this.lastOrientDeg;
          }
        } else if (allowGyroHeading && (outdoorLegacy || !this.gyroFrozen) && (Math.abs(yawRateDegPerSec) > 0.35 || this.stillSinceMs === null)) {
          this.gyroUsableStreak++;
          const pastHysteresis = nowMs >= this.fallbackHysteresisUntilMs || this.gyroUsableStreak >= 3 || Math.abs(yawRateDegPerSec) >= 5.0;
          if (this.hasGyro || pastHysteresis) {
            this.headingDeg = normalizeDeg(this.headingDeg + yawRateDegPerSec * dt);
            this.hasGyro = true;
            this.lastGyroUsableMs = nowMs;
            if (!outdoorLegacy && this.lastOrientDeg !== null) this.lastGyroAnchorOrientDeg = this.lastOrientDeg;
            gyroUpdated = true;
          }
        }
      }
      if (!outdoorLegacy && suppressDriftThisTick && !this.gyroBiasLearned) {
        this.headingDeg = prevHeading;
        gyroUpdated = false;
      }
      this.recentYawPeakDegPerSec = Math.max(this.recentYawPeakDegPerSec * rotDecay, Math.abs(yawRateDegPerSec));

      // Online gyro axis-order self-verifier (only when caller passes gyroAxisOrder: 'auto' and orientation is live).
      // Deliberately NOT gated on _fs.magTrusted because a wrong axis order blows up innovation and clears magTrusted.
      const orientFresh = this.lastOrientDeg !== null && (this.lastOrientMs === null || (nowMs - this.lastOrientMs <= 250 && nowMs >= this.lastOrientMs - 50));
      if (!outdoorLegacy && gyroAxisOrder === 'auto' && !this._axisWin.locked) {
        const aw = this._axisWin;
        if (!hasAllRot || !hasValidAccel || !orientFresh) {
          aw.active = false;
        } else {
          const rawA = clampNum(rotationRate.alpha, -gyroLim, gyroLim);
          const rawB = clampNum(rotationRate.beta, -gyroLim, gyroLim);
          const rawG = clampNum(rotationRate.gamma, -gyroLim, gyroLim);
          const yawW3c = -(rawB * upVec[0] + rawG * upVec[1] + rawA * upVec[2]);
          const yawIos = -(rawA * upVec[0] + rawB * upVec[1] + rawG * upVec[2]);
          if (!aw.active) {
            if (Math.abs(yawW3c) > 10 || Math.abs(yawIos) > 10) {
              aw.active = true;
              aw.startMs = nowMs;
              aw.prevOrientDeg = this.lastOrientDeg;
              aw.accumOrientDeg = 0;
              aw.intW3c = yawW3c * dt;
              aw.intIos = yawIos * dt;
              aw.pathW3c = Math.abs(yawW3c * dt);
              aw.pathIos = Math.abs(yawIos * dt);
            }
          } else {
            const dur = nowMs - aw.startMs;
            if (dur < 0 || dur > 2400) {
              aw.active = false;
            } else {
              const dW3c = yawW3c * dt;
              const dIos = yawIos * dt;
              aw.intW3c += dW3c;
              aw.intIos += dIos;
              aw.pathW3c += Math.abs(dW3c);
              aw.pathIos += Math.abs(dIos);
              aw.accumOrientDeg += shortestAngleDiffDeg(aw.prevOrientDeg, this.lastOrientDeg);
              aw.prevOrientDeg = this.lastOrientDeg;
              const dOri = aw.accumOrientDeg;
              const absOri = Math.abs(dOri);
              if (dur >= 450 && absOri >= 18) {
                // Skip reversing turns where orientation lag (e.g. WebKit ~250ms) creates spurious sign mismatch.
                const uniW3c = aw.pathW3c >= 12 && Math.abs(aw.intW3c) >= aw.pathW3c * 0.80;
                const uniIos = aw.pathIos >= 12 && Math.abs(aw.intIos) >= aw.pathIos * 0.80;
                const curUni = activeAxisOrder === 'ios_xyz' ? uniIos : uniW3c;
                const altUni = activeAxisOrder === 'ios_xyz' ? uniW3c : uniIos;
                const eW3c = Math.abs(aw.intW3c - dOri);
                const eIos = Math.abs(aw.intIos - dOri);
                const curErr = activeAxisOrder === 'ios_xyz' ? eIos : eW3c;
                const altErr = activeAxisOrder === 'ios_xyz' ? eW3c : eIos;
                const curInt = activeAxisOrder === 'ios_xyz' ? aw.intIos : aw.intW3c;
                const altInt = activeAxisOrder === 'ios_xyz' ? aw.intW3c : aw.intIos;
                const altOrder = activeAxisOrder === 'ios_xyz' ? 'w3c' : 'ios_xyz';
                const matchTol = Math.max(6, absOri * 0.25);
                const rejectTol = Math.max(12, absOri * 0.55);
                if (curUni && curErr <= matchTol && altErr >= rejectTol) {
                  aw.matches += 1;
                  aw.mismatches = 0;
                  if (aw.matches >= 2) aw.locked = true;
                } else if (altUni && altErr <= matchTol && curErr >= rejectTol && Math.abs(altInt) >= 15) {
                  aw.mismatches += 1;
                  aw.matches = 0;
                  // Require 2 independent clean unidirectional mismatches to avoid single-turn magnet/tilt false locks.
                  if (aw.mismatches >= 2) {
                    this.gyroAxisOrder = altOrder;
                    this.initialAxisOrder = altOrder;
                    this.gyroBias = { x: 0, y: 0, z: 0 };
                    this.gyroBiasLearned = false;
                    if (allowGyroHeading && !this.gyroFrozen) {
                      this.headingDeg = normalizeDeg(this.headingDeg + clampNum(altInt - curInt, -60, 60));
                      gyroUpdated = true;
                    }
                    this.syncHeadingReference();
                    if (this.lastOrientDeg !== null) {
                      this.orientOriginDeg = normalizeDeg(this.lastOrientDeg - this.headingDeg);
                      this.lastGyroAnchorOrientDeg = this.lastOrientDeg;
                    }
                    aw.mismatches = 0;
                    aw.matches = 0;
                    aw.locked = true;
                  }
                }
                aw.active = false;
              }
            }
          }
        }
      }

      if (!hasValidAccel) {
        this.unloadedStartMs = null;
        this.unloadedEndMs = null;
        return this._makeResult({ gyroUpdated, hasValidAccel: false, hasValidRot: hasRot, gyroStationary });
      }

      const projUp = ax * upVec[0] + ay * upVec[1] + az * upVec[2];
      // Outdoor legacy uses magnitude-only vertical dynamic accel (exact 084f4f0 parity);
      // indoor uses gravity-projected vertical accel when 6-axis Mahony is aligned.
      const vertDyn = outdoorLegacy
        ? (accelMag - 9.81)
        : ((hasRot && Math.abs(projUp - accelMag) <= 1.5) ? (projUp - this.gRef) : (accelMag - this.gRef));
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
          this.shakePeaks.length = 0;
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
          this.shakePeaks.length = 0;
          this.shakeArmed = false;
          return this._makeResult({ shake: true, gyroUpdated, hasValidAccel: true, hasValidRot: hasRot, gyroStationary });
        }
        return this._makeResult({ gyroUpdated, hasValidAccel: true, hasValidRot: hasRot, gyroStationary });
      }

      const telemetry = { gyroUpdated, hasValidAccel: true, hasValidRot: hasRot, gyroStationary };
      const cfg = resolveSensConfig(sensMode, sensConfig);
      const extTurn = (nowMs - this.externalTurnRateAtMs <= 350) ? this.externalTurnRateDegPerSec : 0;

      // Exact frozen 084f4f0 outdoor EMA bandpass & step detector (preserves outdoor GPS stepGatedStill parity).
      if (outdoorLegacy) {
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
          return this._makeResult(telemetry);
        }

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
            const validTiming = lobeDurMs >= cfg.minLobeMs && lobeDurMs <= 850 && nowMs - this.lastStepMs >= cfg.minGapMs;
            const horizDominated = this.lobePeakHorizMag > Math.max(4.8, this.lobePeakVertAbs * 3.4);

            this.inPositiveLobe = false;
            const rawSwing = Math.max(0.4, this.cycleRawMax - this.cycleRawMin);
            this.cycleRawMin = Math.min(0, vertDyn);
            this.cycleRawMax = 0;
            this.recentValleyBp = Math.min(0, bp);
            this.recentValleyMs = nowMs;

            if (validTiming && !horizDominated && this.lobePeakBp >= reqPeak && prom >= reqProm && accelMag >= 4.0) {
              const stepLenM = this._computeStride(rawSwing, baseStrideM, adaptiveStride, null);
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
                const prevStep = candValid ? this.firstStepCandidate : null;
                this.firstStepCandidate = null;
                return this._commitStepNow({
                  strideM: stepLenM + (prevStep ? prevStep.strideM : 0),
                  lastStrideM: stepLenM,
                  stepCount: prevStep ? 2 : 1,
                  headingDeg: this.headingDeg,
                  detectedAtMs: nowMs,
                  rawSwing,
                  stepSwings: prevStep ? [rawSwing, rawSwing] : [rawSwing],
                  prevStep
                }, telemetry);
              }
            }
          }
        }
        return this._makeResult(telemetry);
      }

      // Skip bandpass filter computation entirely during jump/shake step suppression windows.
      if (nowMs < this.suppressStepsUntilMs) {
        this.inPositiveLobe = false;
        this.lobePeakBp = 0;
        this.lobePeakHorizMag = 0;
        this.lobePeakVertAbs = 0;
        this.lobePeakVertPos = 0;
        this.lobePeakHfRatio = 0;
        this.recentValleyBp = 0;
        if (this.bpInitialized) {
          this.bpHpf.reset();
          this.bpLpf.reset();
          this.hfHpf.reset();
          this.bpInitialized = false;
        }
        return this._makeResult(telemetry);
      }

      // 3. Sample-Rate-Invariant 2nd-Order Butterworth Walking Bandpass (0.52 - 2.8 Hz) + 3.5 Hz HF Tracker
      const bpHp = this.bpHpf.process(vertDyn, dt);
      const bp = this.bpLpf.process(bpHp, dt);
      const hf = this.hfHpf.process(vertDyn, dt);
      this.bpInitialized = true;

      const envAlpha = 1 - Math.exp(-dt / 0.16);
      this.bpEnv += envAlpha * (Math.abs(bp) - this.bpEnv);
      this.hfEnv += envAlpha * (Math.abs(hf) - this.hfEnv);
      const hfRatio = this.hfEnv / Math.max(0.15, this.bpEnv);

      const maxIdleMs = Math.max(PDR_DEFAULTS.ONSET_EXPIRY_MS, this.cadenceMs * 1.75);
      if (nowMs - this.lastCandMs > maxIdleMs) {
        this.cadenceConfidence = Math.max(0, this.cadenceConfidence - dt * 1.5);
        if (this.cadenceConfidence === 0) {
          this.recentPeaks.length = 0;
          this.turnOnsetBuf.length = 0;
        }
      }

      // Only update resting noise floor when not in active walking (avoids choking gentle/wheelchair zero-crossings
      // while still raising noiseFloor under continuous narrowband vibration).
      if (this.cadenceConfidence === 0 && Math.abs(bp) < 0.35 && Math.abs(vertDyn) < 0.50 && (nowMs - this.lastCandMs > 2000)) {
        const nfAlpha = 1 - Math.exp(-dt / 1.5);
        this.noiseFloor = clampNum(this.noiseFloor + nfAlpha * (Math.abs(bp) - this.noiseFloor), 0.025, 0.25);
      }

      if (bp <= 0) {
        const valleyStale = nowMs - this.recentValleyMs > PDR_DEFAULTS.VALLEY_EXPIRY_MS;
        if (valleyStale || bp < this.recentValleyBp) {
          this.recentValleyBp = bp;
          this.recentValleyMs = nowMs;
        }
        this.cycleRawMin = valleyStale ? Math.min(0, vertDyn) : Math.min(this.cycleRawMin, vertDyn);
      }

      const entryBp = cfg.entryBp || 0.10;
      const valleyBpGate = cfg.valleyBp || -0.10;
      if (!this.inPositiveLobe) {
        if (bp > entryBp) {
          this.inPositiveLobe = true;
          this.lobeStartMs = nowMs;
          this.lobePeakBp = bp;
          this.lobePeakMs = nowMs;
          this.lobePeakHeadingDeg = this.headingDeg;
          this.lobePeakHorizMag = horizMag;
          this.lobePeakVertAbs = Math.abs(vertDyn);
          this.lobePeakVertPos = vertDyn;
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
        if (vertDyn > this.lobePeakVertPos) this.lobePeakVertPos = vertDyn;
        if (vertDyn > this.cycleRawMax) this.cycleRawMax = vertDyn;

        const lobeDurMs = nowMs - this.lobeStartMs;
        if (bp <= Math.max(entryBp * 0.65, this.lobePeakBp * 0.85)) {
          const hasValley = (nowMs - this.recentValleyMs <= PDR_DEFAULTS.VALLEY_EXPIRY_MS) && (this.recentValleyBp < valleyBpGate);
          const prom = hasValley ? (this.lobePeakBp - this.recentValleyBp) : (this.lobePeakBp * 1.9);
          const gapMs = this.lobePeakMs - this.lastCandMs;

          this.inPositiveLobe = false;
          const rawSwing = Math.max(0.4, this.cycleRawMax - this.cycleRawMin);
          this.cycleRawMin = Math.min(0, vertDyn);
          this.cycleRawMax = 0;
          this.recentValleyBp = Math.min(0, bp);
          this.recentValleyMs = nowMs;

          const slowRefractory = this.lastLobeDurMs > 420 ? Math.min(720, this.lastLobeDurMs * 1.15) : 0;
          const minGap = Math.max(
            slowRefractory,
            this.cadenceConfidence >= 0.4
              ? Math.max(270, Math.min(cfg.minGapMs, this.cadenceMs * 0.50))
              : cfg.minGapMs
          );
          const validTiming = lobeDurMs >= cfg.minLobeMs && lobeDurMs <= PDR_DEFAULTS.LOBE_MAX_DUR_MS && gapMs >= minGap;
          const isTapOrShake = this._isImpulsiveTapOrShake(this.lobePeakBp, this.lobePeakVertAbs, this.lobePeakHfRatio, lobeDurMs);
          const candValidPre = this.firstStepCandidate && this.lobePeakMs <= this.firstStepCandidate.expiresAtMs;
          const inActiveWalkPre = this.cadenceConfidence >= 0.40 || (this.lobePeakMs - this.lastStepMs <= maxIdleMs);
          const horizDominated = this.lobePeakHorizMag > Math.max(4.5, this.lobePeakVertAbs * 3.2) ||
            (this.lobePeakHorizMag > 1.35 && this.lobePeakHorizMag > this.lobePeakVertAbs * 2.8);

          if (validTiming && !isTapOrShake && !horizDominated && accelMag >= 4.0) {
            const candValid = candValidPre;
            const inActiveWalk = inActiveWalkPre;
            const scaledMinPeak = cfg.customMinPeak
              ? cfg.minPeak * PDR_DEFAULTS.UNITY_GAIN_SCALE
              : cfg.minPeak * PDR_DEFAULTS.UNITY_GAIN_SCALE * (cfg.bpScale || 1.0);

            const onBeat = this.cadenceConfidence >= 0.35 && Math.abs(gapMs - this.cadenceMs) / Math.max(350, this.cadenceMs) < 0.38;
            let dominantPeak = scaledMinPeak;
            for (let i = 0; i < this.recentPeaks.length; i++) {
              if (this.recentPeaks[i] > dominantPeak) dominantPeak = this.recentPeaks[i];
            }
            const reqPeak = onBeat
              ? Math.max(this.noiseFloor * 3.6, Math.min(scaledMinPeak * 0.72, dominantPeak * 0.38))
              : Math.max(this.noiseFloor * 3.8, scaledMinPeak * 0.85);
            const reqProm = Math.max(
              cfg.customMinProm ? cfg.minProm : 0,
              scaledMinPeak * (onBeat ? 1.35 : 1.70),
              reqPeak * 1.80
            );
            const notFilterRing = this.lobePeakVertPos >= reqPeak * 0.68;

            if (notFilterRing && this.lobePeakBp >= reqPeak && prom >= reqProm) {
              this.lastLobeDurMs = lobeDurMs;
              const stepLenM = this._computeStride(rawSwing, baseStrideM, adaptiveStride, calibratedSwingRef);

              // Separate rapid spinning/chair-turns from moderate curved walking.
              const activeTurnNow = Math.max(Math.abs(yawRateDegPerSec), extTurn);
              const recentSpin = this.recentYawPeakDegPerSec > PDR_DEFAULTS.RAPID_SPIN_SUPPRESS_DEG_S + 8;
              const turnCentrifugalBump = (activeTurnNow > PDR_DEFAULTS.RAPID_SPIN_SUPPRESS_DEG_S || recentSpin) &&
                this.lobePeakHorizMag > this.lobePeakVertAbs * 0.65;
              const turningOnsetNow = activeTurnNow > PDR_DEFAULTS.TURN_ONSET_RATE_DEG_S ||
                (this.recentYawPeakDegPerSec > PDR_DEFAULTS.TURN_ONSET_RATE_DEG_S && this.lobePeakHorizMag > Math.max(1.8, this.lobePeakVertAbs * 1.05));
              if (turnCentrifugalBump) {
                this.turnOnsetBuf.length = 0;
              } else if (!inActiveWalk && (activeTurnNow > PDR_DEFAULTS.RAPID_SPIN_SUPPRESS_DEG_S || (recentSpin && this.lobePeakHorizMag > this.lobePeakVertAbs * 0.55))) {
                this.turnOnsetBuf.length = 0;
              } else if (!inActiveWalk && turningOnsetNow) {
                const cleanVertical = (
                  this.lobePeakHfRatio <= 0.85 &&
                  lobeDurMs >= 135 &&
                  this.lobePeakHorizMag <= Math.min(1.5, this.lobePeakVertAbs * 0.65)
                );
                if (!cleanVertical) {
                  this.turnOnsetBuf.length = 0;
                } else {
                  let wIdx = 0;
                  for (let i = 0; i < this.turnOnsetBuf.length; i++) {
                    if (this.lobePeakMs - this.turnOnsetBuf[i].detectedAtMs <= 4500) {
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

                  // Moderate curved walking (22-58 deg/s) with clean vertical gait: confirm on 2 steps (no 3-step teleport).
                  if (this.turnOnsetBuf.length >= 2) {
                    const len = this.turnOnsetBuf.length;
                    const c0 = this.turnOnsetBuf[len - 2];
                    const c1 = this.turnOnsetBuf[len - 1];
                    const dt1 = c1.detectedAtMs - c0.detectedAtMs;
                    const pMin = Math.min(c0.peakBp, c1.peakBp);
                    const pMax = Math.max(c0.peakBp, c1.peakBp);
                    if (dt1 >= 290 && dt1 <= 2200 && (pMin / pMax) >= 0.45) {
                      this.cadenceMs = dt1;
                      this.cadenceConfidence = 0.65;
                      this.recentPeaks.length = 0;
                      this.recentPeaks.push(c0.peakBp, c1.peakBp);
                      this.lastStepMs = c1.detectedAtMs;
                      this.turnOnsetBuf.length = 0;
                      return this._commitStepNow({
                        strideM: c0.strideM + c1.strideM,
                        lastStrideM: c1.strideM,
                        stepCount: 2,
                        headingDeg: c1.headingDeg,
                        detectedAtMs: c1.detectedAtMs,
                        rawSwing: c1.rawSwing,
                        stepSwings: [c0.rawSwing, c1.rawSwing],
                        prevStep: c0
                      }, telemetry);
                    }
                  }
                  if (this.turnOnsetBuf.length > 2) this.turnOnsetBuf.splice(0, this.turnOnsetBuf.length - 2);
                }
              } else {
                // Normal non-turning onset or active walking
                this.turnOnsetBuf.length = 0;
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

                // Clean waveform-verified single step from standstill: lets blind children take 1 careful step,
                // stop >3s to listen, and still get immediate credit without allowing taps/sway/fidgets/rest-noise.
                const bpVertGain = this.lobePeakVertPos > 0.01 ? (this.lobePeakBp / this.lobePeakVertPos) : 0;
                const cleanSingleStep = (
                  this.lobePeakBp >= Math.max(0.58, scaledMinPeak * 1.25) &&
                  prom >= Math.max(0.85, scaledMinPeak * 1.95) &&
                  lobeDurMs >= 115 && lobeDurMs <= 920 &&
                  this.lobePeakHfRatio <= 0.65 &&
                  bpVertGain >= 0.42 &&
                  this.lobePeakHorizMag <= Math.min(1.5, this.lobePeakVertAbs * 0.85) &&
                  this.lobePeakVertPos >= 0.98 &&
                  activeTurnNow <= 15 &&
                  this.noiseFloor < 0.13
                );
                const crispFirstStep = cleanSingleStep || (
                  this.lobePeakBp >= scaledMinPeak * 1.45 &&
                  prom >= scaledMinPeak * 2.4 &&
                  this.lobePeakHorizMag <= Math.max(1.8, this.lobePeakVertAbs * 1.15) &&
                  this.lobePeakHfRatio <= 0.72 &&
                  bpVertGain >= 0.40 &&
                  this.noiseFloor < 0.13
                );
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
                  return this._commitStepNow({
                    strideM: stepLenM + extraStride,
                    lastStrideM: stepLenM,
                    stepCount: 1 + extraSteps,
                    headingDeg: this.lobePeakHeadingDeg,
                    detectedAtMs: this.lobePeakMs,
                    rawSwing,
                    stepSwings: prevStep ? [prevStep.rawSwing, rawSwing] : [rawSwing],
                    prevStep
                  }, telemetry);
                }
              }
            }
          }
        }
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
    detectGyroAxisOrder,
    IndoorPdrEngine
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.AudioGameEngine = root.AudioGameEngine || {};
    root.AudioGameEngine.PdrMotion = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));

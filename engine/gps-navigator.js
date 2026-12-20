/**
 * @module engine/gps-navigator
 * Pure outdoor GPS filtering, recovery state machine, OSM preset fetch/cache,
 * and geographic boundary utilities (math frozen in Assignment 8D).
 */
(function (root) {
  'use strict';

  var geom = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./spatial-geometry.js')
    : (root && root.AudioGameEngine && root.AudioGameEngine.SpatialGeometry);

  if (!geom) {
    throw new Error('AudioGameEngine.GpsNavigator requires AudioGameEngine.SpatialGeometry');
  }

  var normalizeDeg = geom.normalizeDeg;
  var smoothHeading = geom.smoothHeading;
  var relativeAngleDeg = geom.relativeAngleDeg;
  var gpsToMeters = geom.gpsToMeters;
  var isPolygonSelfIntersecting = geom.isPolygonSelfIntersecting;
  var computePolygonMetrics = geom.computePolygonMetrics;
  var closestPointOnPolyline = geom.closestPointOnPolyline;

  function clampVal(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function smoothstep(x) {
    var c = clampVal(x, 0, 1);
    return c * c * (3 - 2 * c);
  }

  function smoothstepRange(e0, e1, x) {
    return smoothstep((x - e0) / (e1 - e0));
  }

  // Centralized, frozen physical configuration for the outdoor GPS movement estimator.
  // Suffixes denote physical units: _M (metres), _MPS (metres/sec), _S (seconds), _MS (milliseconds).
  var GPS_FILTER_CONFIG = Object.freeze({
    // Multi-scale sliding ring buffer (zero-allocation Float64Array, bounded at 70 samples).
    BUF_CAP: 70,                  // Maximum stored samples (fixed ~1.7 KB typed-array footprint)
    BUF_MIN_DT_S: 0.45,           // Minimum inter-sample interval so 250-500ms GPS preserves full 33s span
    BUF_SHORT_SPAN_S: 9.0,        // Short-horizon motion classifier span (responsive to turns/starts)
    BUF_LONG_SPAN_S: 33.0,        // Long-horizon persistence span (distinguishes monotonic slow walk from <30s drift)
    MAX_GAP_RESET_MS: 6000,       // Silence threshold above which stateful kinematics reset cleanly

    // Exact small-sample HAC-adjusted F-test classifier thresholds (disabled when acc > 25m).
    CLS_MAX_ACC_M: 25.0,          // Upper reported-accuracy bound for statistical motion classification
    CLS_SHORT_MIN_SPAN_S: 2.5,    // Minimum span for short-horizon OLS F-test
    CLS_LONG_MIN_SPAN_S: 7.0,     // Minimum span for long-horizon OLS F-test
    CLS_PERSIST_SPAN_S: 31.0,     // Sustained straight-line persistence horizon for very slow zero-step walking
    CLS_MIN_VOLS_MPS: 0.15,       // Lower OLS speed ramp onset (m/s)
    CLS_FULL_VOLS_MPS: 0.30,      // Upper OLS speed ramp saturation (m/s)

    // Regime 1: Hysteresis-gated Kalman-scaled centroid (stationary & slow zero-step walking).
    CENT_W_SIGMA: 2.2,            // Empirical noise variance weight in steady-state RW Kalman tau
    CENT_W_ACC: 0.13,             // Reported accuracy weight in steady-state RW Kalman tau
    CENT_Q_STILL: 0.064,          // Process noise variance (m^2/s^2) for slow-walk centroid tracking
    CENT_TAU_MIN_S: 2.2,          // Minimum centroid smoothing time constant (s)
    CENT_TAU_MAX_S: 18.0,         // Maximum centroid smoothing time constant (s)
    CENT_TAU_FOLLOW_S: 0.90,      // Output follow time constant once centroid gate opens (s)
    CENT_GATE_OPEN_MIN_M: 1.80,   // Minimum centroid displacement to unlock stationary hold (m)
    CENT_GATE_OPEN_SIG: 1.60,     // Noise-scaled multiplier for centroid unlock threshold
    CENT_GATE_OPEN_ACC: 0.04,     // Accuracy-scaled additive margin for centroid unlock (m/m)
    CENT_GATE_CLOSE_FRAC: 0.35,   // Hysteresis re-lock fraction of gateOpen

    // Regime 2: Adaptive 2D Constant-Velocity Kalman filter (active walking & fast missed-step walking).
    CV_HANDOFF_LO_MPS: 0.62,      // Lower speed ramp for missed-step handoff from centroid to CV-Kalman (m/s)
    CV_HANDOFF_HI_MPS: 0.84,      // Upper speed ramp for missed-step handoff to CV-Kalman (m/s)
    CV_Q_WALK: 0.16,              // Nominal pedestrian acceleration variance (m^2/s^4)
    CV_Q_MANEUVER: 2.2,           // Elevated maneuver acceleration variance during turns/starts (m^2/s^4)
    CV_NIS_LO: 4.0,               // Lower 2D Normalized Innovation Squared threshold for maneuver inflation
    CV_NIS_HI: 12.0,              // Upper 2D NIS threshold for full maneuver inflation
    CV_R_FLOOR_M2: 0.09,          // Minimum measurement variance floor (0.30m std -> 0.09 m^2)
    CV_R_ACC_SCALE: 0.06,         // Reported accuracy contribution to measurement std
    CV_HUBER_K: 2.8,              // Huber robust innovation clipping factor (in sigma units)
    CV_MAX_SPEED_MPS: 2.4,        // Pedestrian velocity clamp (m/s)

    // Causal Adaptive Leash Odometer (O(1) walking-credit accounting; triangle-inequality invariant).
    LEASH_STILL_ACC_MULT: 0.52,   // Stationary leash radius per metre of reported accuracy
    LEASH_NOMOT_BOOST: 1.35,      // Extra stationary leash margin when motion sensor is unavailable
    LEASH_STILL_MIN_M: 3.0,       // Minimum stationary leash radius (m)
    LEASH_STILL_MAX_M: 7.0,       // Maximum stationary leash radius (m)
    LEASH_WALK_SLOW_M: 0.55,      // Walking leash radius at slow speed (suppresses lateral zig-zag inflation)
    LEASH_WALK_FAST_M: 0.22,      // Walking leash radius at normal/brisk speed (preserves crisp turns)
    LEASH_UNLOCK_LO_M: 3.0,       // Coherent leash drag onset for walking-mode unlock (m)
    LEASH_UNLOCK_HI_M: 6.0,       // Coherent leash drag saturation for walking-mode unlock (m)
    LEASH_MAX_SHRINK_MPS: 1.25    // Maximum rate at which escrow leash shrinks during catch-up release (m/s)
  });

  function createRingBuffer(cap) {
    return {
      cap: cap,
      t: new Float64Array(cap),
      x: new Float64Array(cap),
      y: new Float64Array(cap),
      head: 0,
      length: 0
    };
  }

  function resetRingBuffer(buf) {
    buf.head = 0;
    buf.length = 0;
  }

  function pushRingSample(buf, tSec, x, y, maxSpanS) {
    var cap = buf.cap;
    if (buf.length > 0) {
      var lastIdx = (buf.head + buf.length - 1) % cap;
      if ((tSec - buf.t[lastIdx]) < GPS_FILTER_CONFIG.BUF_MIN_DT_S) return;
    }
    var writeIdx;
    if (buf.length < cap) {
      writeIdx = (buf.head + buf.length) % cap;
      buf.length += 1;
    } else {
      writeIdx = buf.head;
      buf.head = (buf.head + 1) % cap;
    }
    buf.t[writeIdx] = tSec;
    buf.x[writeIdx] = x;
    buf.y[writeIdx] = y;
    while (buf.length > 2 && (tSec - buf.t[buf.head]) > maxSpanS) {
      buf.head = (buf.head + 1) % cap;
      buf.length -= 1;
    }
  }

  // Exact small-sample HAC-adjusted F-test on ring buffer buf[startOffset .. buf.length - 1].
  // Computes exact -log10(p) under F(2, df2): 0.5 * df2 * log10(1 + fHac / df2).
  // All timestamps are shifted by t0 to preserve IEEE-754 precision on epoch timestamps.
  function classifyMotionBuffer(buf, startOffset, acc, anchorX, anchorY, minSpanS) {
    var totalLen = buf.length;
    var n = totalLen - startOffset;
    if (n < 5) {
      return { ready: false, rawConf: 0, vOls: 0, vx: 0, vy: 0, sigmaHat: 0.8, slopeCos: 0, negLog10P: 0, span: 0 };
    }
    var cap = buf.cap;
    var head = buf.head;
    var tArr = buf.t, xArr = buf.x, yArr = buf.y;
    var idx0 = (head + startOffset) % cap;
    var idxEnd = (head + totalLen - 1) % cap;
    var t0 = tArr[idx0];
    var span = tArr[idxEnd] - t0;
    if (span < minSpanS) {
      return { ready: false, rawConf: 0, vOls: 0, vx: 0, vy: 0, sigmaHat: 0.8, slopeCos: 0, negLog10P: 0, span: span };
    }

    var k, idx, sumT = 0, sumX = 0, sumY = 0;
    for (k = startOffset; k < totalLen; k++) {
      idx = (head + k) % cap;
      sumT += tArr[idx] - t0;
      sumX += xArr[idx];
      sumY += yArr[idx];
    }
    var mt = sumT / n;
    var mx = sumX / n;
    var my = sumY / n;

    var stt = 0, stx = 0, sty = 0, sst = 0;
    for (k = startOffset; k < totalLen; k++) {
      idx = (head + k) % cap;
      var dt = (tArr[idx] - t0) - mt;
      var dx = xArr[idx] - mx;
      var dy = yArr[idx] - my;
      stt += dt * dt;
      stx += dt * dx;
      sty += dt * dy;
      sst += dx * dx + dy * dy;
    }
    var vx = stt > 1e-6 ? stx / stt : 0;
    var vy = stt > 1e-6 ? sty / stt : 0;
    var vOls = Math.hypot(vx, vy);
    var ssr = (vx * vx + vy * vy) * stt;
    var sse = Math.max(1e-9, sst - ssr);
    var df2 = n - 2;
    var fStat = df2 * (ssr / sse);
    var resRms = Math.sqrt(sse / Math.max(1, df2));

    var sumDp2 = 0, resDot = 0, resN0 = 0, resN1 = 0, prevEx = 0, prevEy = 0, prevIdx = idx0;
    for (k = startOffset; k < totalLen; k++) {
      idx = (head + k) % cap;
      var dti = (tArr[idx] - t0) - mt;
      var ex = (xArr[idx] - mx) - vx * dti;
      var ey = (yArr[idx] - my) - vy * dti;
      if (k > startOffset) {
        var dpx = xArr[idx] - xArr[prevIdx];
        var dpy = yArr[idx] - yArr[prevIdx];
        sumDp2 += dpx * dpx + dpy * dpy;
        resDot += ex * prevEx + ey * prevEy;
        resN0 += prevEx * prevEx + prevEy * prevEy;
        resN1 += ex * ex + ey * ey;
      }
      prevEx = ex;
      prevEy = ey;
      prevIdx = idx;
    }
    var sigmaHat = Math.sqrt(sumDp2 / (n - 1)) / Math.SQRT2;
    var rhoRes = (resN0 > 1e-9 && resN1 > 1e-9) ? clampVal(resDot / Math.sqrt(resN0 * resN1), -0.95, 0.95) : 0;
    var rhoCorr = clampVal(rhoRes + 2.0 / n, 0, 0.88);
    var hacFactor = (1 - rhoCorr) / (1 + rhoCorr);
    var fHac = fStat * hacFactor;
    var negLog10P = 0.5 * df2 * Math.log10(1 + fHac / df2);
    var snrHac = ((vOls * span) / Math.max(0.35, resRms, sigmaHat * 0.75)) * Math.sqrt(hacFactor);

    var slopeCos = 0;
    var slopeGate = 1.0;
    if (n >= 6) {
      var mid = startOffset + Math.floor(n / 2);
      var n1 = mid - startOffset;
      var n2 = totalLen - mid;
      var st1 = 0, sx1 = 0, sy1 = 0, st2 = 0, sx2 = 0, sy2 = 0;
      for (k = startOffset; k < mid; k++) { idx = (head + k) % cap; st1 += tArr[idx] - t0; sx1 += xArr[idx]; sy1 += yArr[idx]; }
      for (k = mid; k < totalLen; k++) { idx = (head + k) % cap; st2 += tArr[idx] - t0; sx2 += xArr[idx]; sy2 += yArr[idx]; }
      st1 /= n1; sx1 /= n1; sy1 /= n1;
      st2 /= n2; sx2 /= n2; sy2 /= n2;
      var tt1 = 0, tx1 = 0, ty1 = 0, tt2 = 0, tx2 = 0, ty2 = 0, d;
      for (k = startOffset; k < mid; k++) { idx = (head + k) % cap; d = (tArr[idx] - t0) - st1; tt1 += d * d; tx1 += d * (xArr[idx] - sx1); ty1 += d * (yArr[idx] - sy1); }
      for (k = mid; k < totalLen; k++) { idx = (head + k) % cap; d = (tArr[idx] - t0) - st2; tt2 += d * d; tx2 += d * (xArr[idx] - sx2); ty2 += d * (yArr[idx] - sy2); }
      var vx1 = tt1 > 1e-6 ? tx1 / tt1 : 0;
      var vy1 = tt1 > 1e-6 ? ty1 / tt1 : 0;
      var vx2 = tt2 > 1e-6 ? tx2 / tt2 : 0;
      var vy2 = tt2 > 1e-6 ? ty2 / tt2 : 0;
      var hm1 = Math.hypot(vx1, vy1);
      var hm2 = Math.hypot(vx2, vy2);
      slopeCos = (hm1 > 1e-6 && hm2 > 1e-6) ? ((vx1 * vx2 + vy1 * vy2) / (hm1 * hm2)) : 0;
      slopeGate = smoothstepRange(-0.10, 0.45, slopeCos);
    }

    var endX = xArr[idxEnd];
    var endY = yArr[idxEnd];
    var ancDist = Math.max(Math.hypot(mx - anchorX, my - anchorY), 0.7 * Math.hypot(endX - anchorX, endY - anchorY));
    var ancRatio = ancDist / Math.max(1.4, acc * 0.24);
    var rawConf = smoothstepRange(1.2, 2.8, negLog10P)
      * smoothstepRange(1.7, 3.8, snrHac)
      * slopeGate
      * smoothstepRange(GPS_FILTER_CONFIG.CLS_MIN_VOLS_MPS, GPS_FILTER_CONFIG.CLS_FULL_VOLS_MPS, vOls)
      * smoothstepRange(0.50, 1.30, ancRatio);

    return {
      ready: true, rawConf: rawConf, vOls: vOls, vx: vx, vy: vy,
      sigmaHat: sigmaHat, slopeCos: slopeCos, negLog10P: negLog10P, span: span
    };
  }

  // Causal Adaptive Leash Odometer (O(1) time & space).
  // Mathematical invariant (Triangle Inequality): cumulative walkCredit <= cumulative stepDist
  // for all non-negative leash radii; zero double-crediting, causal, non-retroactive.
  function updateWalkCreditLeash(fs, isMove, curX, curY, prevX, prevY, acc, dtFix, motionActive) {
    var C = GPS_FILTER_CONFIG;
    var rawRStill = clampVal(
      acc * C.LEASH_STILL_ACC_MULT * (motionActive ? 1.0 : C.LEASH_NOMOT_BOOST),
      C.LEASH_STILL_MIN_M,
      C.LEASH_STILL_MAX_M
    );
    // Scale stationary leash with empirical noise so noiseless short walks (sigma -> 0) credit cleanly
    // while noisy stationary drift (sigma >= 0.55m) retains the full 3.0-7.0m escrow radius.
    var noiseFactor = smoothstepRange(0.18, 0.55, fs.sigmaEma);
    var rStill = clampVal(Math.max(0.55, rawRStill * noiseFactor), 0.55, C.LEASH_STILL_MAX_M);
    if (!fs.creditInit) {
      fs.creditInit = true;
      fs.creditX = prevX;
      fs.creditY = prevY;
      fs.creditR = rStill;
      fs.creditDragVx = 0;
      fs.creditDragVy = 0;
      fs.creditDragScalar = 0;
      fs.creditDragRate = 0;
      fs.creditWalkMode = 0;
    }

    var ed = Math.hypot(fs.vx || 0, fs.vy || 0);
    var effSpd = Math.max(ed, fs.creditDragRate);
    var fastT = smoothstepRange(0.50, 0.95, effSpd);
    var rWalk = clampVal(C.LEASH_WALK_SLOW_M * (1 - fastT) + C.LEASH_WALK_FAST_M * fastT, 0.18, 1.05);

    var distNow = Math.hypot(curX - fs.creditX, curY - fs.creditY);
    var cohDrag = Math.hypot(fs.creditDragVx, fs.creditDragVy);
    var straightness = fs.creditDragScalar > 0.5 ? (cohDrag / (fs.creditDragScalar + 0.5)) : 0;
    var straightGate = smoothstepRange(0.315, 0.63, straightness);
    var sustainedStepEv = motionActive ? smoothstepRange(0.65, 0.88, fs.stepRateEma) : 0;
    var stepDistEv = sustainedStepEv * smoothstepRange(2.2, 4.0, Math.max(distNow, fs.creditWalkMode * fs.creditDragScalar * Math.max(straightGate, 0.4)));
    var effectiveDrag = Math.max(cohDrag, fs.creditWalkMode * fs.creditDragScalar * straightGate);
    var dragEv = smoothstepRange(C.LEASH_UNLOCK_LO_M, C.LEASH_UNLOCK_HI_M, effectiveDrag);

    var activeEv = Math.max(stepDistEv, dragEv);
    var tauMode = activeEv > fs.creditWalkMode ? 1.6 : 6.0;
    fs.creditWalkMode += (1 - Math.exp(-dtFix / tauMode)) * (activeEv - fs.creditWalkMode);

    var rTarget = rStill * (1 - fs.creditWalkMode) + rWalk * fs.creditWalkMode;
    var desiredR = fs.creditR + (1 - Math.exp(-dtFix / (rTarget < fs.creditR ? 1.8 : 6.0))) * (rTarget - fs.creditR);
    var maxShrink = C.LEASH_MAX_SHRINK_MPS * dtFix;
    fs.creditR = desiredR < fs.creditR ? Math.max(desiredR, fs.creditR - maxShrink) : desiredR;

    var decayVec = Math.exp(-dtFix / 18.0);
    var decayScalar = Math.exp(-dtFix / 12.0);
    var decayRate = Math.exp(-dtFix / 5.0);
    fs.creditDragVx *= decayVec;
    fs.creditDragVy *= decayVec;
    fs.creditDragScalar *= decayScalar;
    fs.creditDragRate *= decayRate;

    if (!isMove) return 0;

    var dx = curX - fs.creditX;
    var dy = curY - fs.creditY;
    var dist = Math.hypot(dx, dy);
    if (dist <= fs.creditR || dist < 1e-9) return 0;

    var excess = dist - fs.creditR;
    var ux = dx / dist;
    var uy = dy / dist;
    fs.creditX += ux * excess;
    fs.creditY += uy * excess;
    fs.creditDragVx += ux * excess;
    fs.creditDragVy += uy * excess;
    fs.creditDragScalar = Math.min(14.0, fs.creditDragScalar + excess);
    fs.creditDragRate += (1 - decayRate) * Math.min(2.5, excess / dtFix);
    var dvMag = Math.hypot(fs.creditDragVx, fs.creditDragVy);
    if (dvMag > 14.0) {
      fs.creditDragVx *= 14.0 / dvMag;
      fs.creditDragVy *= 14.0 / dvMag;
    }
    return excess;
  }

  function createGpsFilterState() {
    return resetGpsFilterState({});
  }

  function resetGpsFilterState(fs) {
    if (!fs || typeof fs !== 'object') return fs;
    fs.initialized = false;
    fs.originLat = null;
    fs.originLon = null;
    fs.lastRawX = 0;
    fs.lastRawY = 0;
    fs.lastRawMs = -Infinity;
    fs.lastOutX = null;
    fs.lastOutY = null;
    fs.lastStepMs = -Infinity;
    fs.prevStep = false;
    fs.nObs = 0;
    if (fs.win && fs.win.t && fs.win.cap === GPS_FILTER_CONFIG.BUF_CAP) {
      resetRingBuffer(fs.win);
    } else {
      fs.win = createRingBuffer(GPS_FILTER_CONFIG.BUF_CAP);
    }
    fs.px = 0;
    fs.py = 0;
    fs.vx = 0;
    fs.vy = 0;
    fs.p00 = 2.0;
    fs.p01 = 0;
    fs.p11 = 0.5;
    fs.sigmaEma = 0.8;
    fs.centX = 0;
    fs.centY = 0;
    fs.anchorX = 0;
    fs.anchorY = 0;
    fs.anchorInit = false;
    fs.moveConf = 0;
    fs.stillFast = 0;
    fs.stillSlow = 0;
    fs.stillConf = 0;
    fs.stillLocked = true;
    fs.stepRateEma = 0;
    fs.creditInit = false;
    fs.creditX = 0;
    fs.creditY = 0;
    fs.creditR = 4.0;
    fs.creditDragVx = 0;
    fs.creditDragVy = 0;
    fs.creditDragScalar = 0;
    fs.creditDragRate = 0;
    fs.creditWalkMode = 0;
    return fs;
  }

  function filterGpsPosition(params) {
    if (!params || typeof params !== 'object') return { action: 'ignore' };
    var lat = params.lat;
    var lon = params.lon;
    if (typeof lat !== 'number' || !Number.isFinite(lat) || typeof lon !== 'number' || !Number.isFinite(lon)) {
      return { action: 'ignore' };
    }
    var rawAcc = params.acc;
    var acc = (typeof rawAcc === 'number' && Number.isFinite(rawAcc) && rawAcc >= 0) ? rawAcc : 999;
    var origin = params.origin || null;
    var originAcc = (typeof params.originAccuracy === 'number' && Number.isFinite(params.originAccuracy))
      ? params.originAccuracy
      : Infinity;
    var prevX = Number.isFinite(params.playerX) ? params.playerX : 0;
    var prevY = Number.isFinite(params.playerY) ? params.playerY : 0;
    var curHeading = Number.isFinite(params.playerHeading) ? params.playerHeading : 0;

    var fs = (params.filterState && typeof params.filterState === 'object') ? params.filterState : null;

    if (!origin || !Number.isFinite(origin.lat) || !Number.isFinite(origin.lon)) {
      if (fs) resetGpsFilterState(fs);
      if (acc > 65) {
        return { action: 'low_accuracy', acc: acc };
      }
      return {
        action: 'lock',
        origin: { lat: lat, lon: lon },
        originAccuracy: acc,
        x: 0,
        y: 0,
        acc: acc
      };
    }

    var p = gpsToMeters(lat, lon, origin);
    var jump = Math.hypot(p.x - prevX, p.y - prevY);
    var nowMs = Number.isFinite(params.nowMs) ? params.nowMs : 0;
    var lastMoveAtMs = Number.isFinite(params.lastMoveAtMs) ? params.lastMoveAtMs : 0;
    var lastObsAtMs = Number.isFinite(params.lastTrustedObsAtMs) && params.lastTrustedObsAtMs > 0
      ? params.lastTrustedObsAtMs
      : lastMoveAtMs;
    var lastAnyObsAtMs = Number.isFinite(params.lastAnyObsAtMs) && params.lastAnyObsAtMs > 0
      ? Math.max(lastObsAtMs, params.lastAnyObsAtMs)
      : lastObsAtMs;
    var dtSilence = lastAnyObsAtMs > 0 ? Math.max(0, (nowMs - lastAnyObsAtMs) / 1000) : 0;
    var recentFix = dtSilence <= 15;
    var effectiveDt = Math.max(0.15, dtSilence);
    var gateBySpeed = Boolean(params.gateBySpeed) && recentFix && lastObsAtMs > 0;
    var maxPlausibleStep = Math.max(2.8, effectiveDt * 2.8);

    // Validate displacement BEFORE accepting an origin refinement so a 500m jump with improved accuracy is rejected.
    // Only attempt origin refinement on recent fixes (or first fix); post-gap fixes must flow to post-gap confirmation.
    if (
      params.canRefineOrigin &&
      (recentFix || lastObsAtMs === 0) &&
      acc <= 50 &&
      Math.hypot(prevX, prevY) <= 2.5 &&
      ((originAcc > 25 && acc < 20) || (originAcc > 12 && acc <= 10 && acc <= originAcc * 0.6))
    ) {
      var maxRefineJump = Math.max(25, Math.min(45, (Number.isFinite(originAcc) ? originAcc : 30) + acc));
      if (jump > maxRefineJump) {
        if (fs) resetGpsFilterState(fs);
        return { action: 'rejected_spike', jump: jump, acc: acc, duringRefine: true };
      }
      if (fs) resetGpsFilterState(fs);
      return {
        action: 'refine',
        origin: { lat: lat, lon: lon },
        originAccuracy: acc,
        x: 0,
        y: 0,
        acc: acc
      };
    }

    if (acc > 50) {
      if (fs) resetGpsFilterState(fs);
      return { action: 'low_accuracy', acc: acc };
    }

    // Reject implausible jumps for both rapid fixes (< 150ms) and recent fixes (<= 15s), regardless of reported accuracy,
    // unless explicitly corroborated by bounded post-gap or contradiction-cluster recovery (acc <= 25m).
    if (
      !(params.confirmedAfterGap && acc <= 25) &&
      (
        (recentFix && lastObsAtMs > 0 && jump > Math.max(200, effectiveDt * 12)) ||
        (recentFix && acc > 12 && jump > Math.max(35, acc * 2.5)) ||
        (gateBySpeed && jump > Math.max(25, maxPlausibleStep * 1.5))
      )
    ) {
      if (fs) resetGpsFilterState(fs);
      return { action: 'rejected_spike', jump: jump, acc: acc };
    }
    var isPostGap = !recentFix && lastObsAtMs > 0;
    if (isPostGap && jump > 20 && !params.confirmedAfterGap) {
      if (fs) resetGpsFilterState(fs);
      if (acc > 25) {
        return { action: 'rejected_spike', jump: jump, acc: acc, reason: 'post_gap_low_trust' };
      }
      return { action: 'rejected_spike', jump: jump, acc: acc, needsConfirm: true, candidateLat: lat, candidateLon: lon };
    }
    if (params.confirmedAfterGap && acc > 25) {
      if (fs) resetGpsFilterState(fs);
      return { action: 'rejected_spike', jump: jump, acc: acc, reason: 'post_gap_low_trust' };
    }

    var isRecovery = Boolean(params.confirmedAfterGap);
    var minJump = acc <= 8 ? 0.55 : (acc <= 15 ? 1.0 : (acc <= 25 ? 1.8 : 2.5));
    var motionActive = Boolean(params.motionActive);
    var recentStep = Boolean(params.recentStep);
    var stepGatedStill = motionActive && !recentStep;
    var alphaBase = acc <= 8 ? 0.48 : (acc <= 15 ? 0.35 : (acc <= 25 ? 0.24 : 0.16));
    var alpha = alphaBase;
    var outStillConf = 0;
    var statefulDx = null;
    var statefulDy = null;
    var statefulDt = 1.0;
    var statefulRegime = 0; // 1 = centroid follow, 2 = CV-Kalman

    if (isRecovery) {
      if (fs) resetGpsFilterState(fs);
    } else if (fs) {
      var C = GPS_FILTER_CONFIG;
      // 7C.5 Adaptive 2D CV-Kalman + Multi-Scale HAC F-Test + Hysteresis Centroid + Causal Adaptive Leash Odometer:
      // State lifecycle: lock -> refine -> move/jitter -> low_accuracy/rejected_spike/isRecovery (each resets fs).
      // Inputs: lat/lon (deg), acc (m), nowMs (ms), playerX/Y (m). Outputs: x/y (m), stepDist (m), walkCredit (m).
      // Complexity: O(W) with W <= 70 (zero per-fix heap allocations via fixed Float64Array ring buffer).
      // 1. Ignore out-of-order timestamps or same-timestamp duplicate observations without wiping state (Echo A7a).
      if (
        fs.initialized &&
        fs.originLat === origin.lat &&
        fs.originLon === origin.lon &&
        Number.isFinite(nowMs) &&
        (nowMs < fs.lastRawMs || (nowMs === fs.lastRawMs && Math.hypot(p.x - fs.lastRawX, p.y - fs.lastRawY) < 2.0)) &&
        (fs.lastOutX === null || Math.hypot(prevX - fs.lastOutX, prevY - fs.lastOutY) <= 1e-5)
      ) {
        fs.lastOutX = prevX;
        fs.lastOutY = prevY;
        return { action: 'jitter', jump: jump, acc: acc, stepGated: stepGatedStill };
      }

      if (
        !fs.initialized ||
        fs.originLat !== origin.lat ||
        fs.originLon !== origin.lon ||
        !Number.isFinite(nowMs) ||
        nowMs <= fs.lastRawMs ||
        (nowMs - fs.lastRawMs) > C.MAX_GAP_RESET_MS ||
        (fs.lastOutX !== null && Math.hypot(prevX - fs.lastOutX, prevY - fs.lastOutY) > 1e-5)
      ) {
        resetGpsFilterState(fs);
      }

      var dt = fs.initialized ? Math.max(0.05, (nowMs - fs.lastRawMs) / 1000) : 1.0;
      statefulDt = dt;
      var tSec = nowMs / 1000;
      var rEff = fs.sigmaEma * fs.sigmaEma * C.CENT_W_SIGMA + (acc * C.CENT_W_ACC) * (acc * C.CENT_W_ACC);
      var tauCentBase = clampVal(Math.sqrt(rEff / C.CENT_Q_STILL), C.CENT_TAU_MIN_S, C.CENT_TAU_MAX_S);

      if (!fs.initialized) {
        fs.px = prevX;
        fs.py = prevY;
        fs.vx = 0;
        fs.vy = 0;
        fs.sigmaEma = clampVal(acc * 0.06, 0.25, 0.80);
        fs.centX = prevX;
        fs.centY = prevY;
        fs.anchorX = prevX;
        fs.anchorY = prevY;
        fs.anchorInit = true;
        fs.lastRawX = p.x;
        fs.lastRawY = p.y;
        fs.lastRawMs = nowMs;
        fs.originLat = origin.lat;
        fs.originLon = origin.lon;
        fs.initialized = true;
        fs.nObs = 1;
        pushRingSample(fs.win, tSec, p.x, p.y, C.BUF_LONG_SPAN_S);
        fs.stillConf = stepGatedStill ? 0.92 : 0.0;
        fs.moveConf = stepGatedStill ? 0.0 : 1.0;
        fs.stillLocked = stepGatedStill;
        if (recentStep) {
          fs.lastStepMs = nowMs;
          fs.stepRateEma = 0.5;
        }
        fs.prevStep = recentStep;

        var aC0 = 1 - Math.exp(-dt / tauCentBase);
        fs.centX += aC0 * (p.x - fs.centX);
        fs.centY += aC0 * (p.y - fs.centY);

        if ((stepGatedStill && jump <= Math.max(3.6, acc * 0.35)) || jump < minJump) {
          updateWalkCreditLeash(fs, false, prevX, prevY, prevX, prevY, acc, dt, motionActive);
          fs.lastOutX = prevX;
          fs.lastOutY = prevY;
          return { action: 'jitter', jump: jump, acc: acc, stepGated: stepGatedStill };
        }
        var a0 = acc <= 8 ? 0.45 : (acc <= 15 ? 0.35 : 0.22);
        statefulDx = (p.x - prevX) * a0;
        statefulDy = (p.y - prevY) * a0;
        statefulRegime = 2;
        outStillConf = fs.stillConf;
      } else {
        // Preserve full 33s temporal span under high-rate (250ms/500ms) GPS fixes (Echo A7b)
        pushRingSample(fs.win, tSec, p.x, p.y, C.BUF_LONG_SPAN_S);

        if (motionActive) {
          var aSt = 1 - Math.exp(-dt / (recentStep ? 1.0 : 1.5));
          fs.stepRateEma += aSt * ((recentStep ? 1 : 0) - fs.stepRateEma);
        } else {
          fs.stepRateEma = 0;
        }
        if (recentStep) fs.lastStepMs = nowMs;

        var shortStart = 0;
        while (shortStart < fs.win.length - 5 && (tSec - fs.win.t[(fs.win.head + shortStart) % fs.win.cap]) > C.BUF_SHORT_SPAN_S) {
          shortStart++;
        }
        var emptyCls = { ready: false, rawConf: 0, vOls: 0, vx: 0, vy: 0, sigmaHat: 0.8, slopeCos: 0, negLog10P: 0, span: 0 };
        var clsShort = acc <= C.CLS_MAX_ACC_M ? classifyMotionBuffer(fs.win, shortStart, acc, fs.anchorX, fs.anchorY, C.CLS_SHORT_MIN_SPAN_S) : emptyCls;
        var clsLong = (acc <= C.CLS_MAX_ACC_M && shortStart > 0)
          ? classifyMotionBuffer(fs.win, 0, acc, fs.anchorX, fs.anchorY, C.CLS_LONG_MIN_SPAN_S)
          : clsShort;

        var rawConf = Math.max(clsShort.rawConf, clsLong.rawConf);
        var vOls = clsShort.rawConf >= clsLong.rawConf ? clsShort.vOls : clsLong.vOls;
        var ready = clsShort.ready || clsLong.ready;

        var rawDiffSig = Math.hypot(p.x - fs.lastRawX - fs.vx * dt, p.y - fs.lastRawY - fs.vy * dt) / Math.SQRT2;
        var sigObs = ready ? Math.min(clsShort.sigmaHat || rawDiffSig, rawDiffSig * 1.5) : rawDiffSig;
        var aSig = 1 - Math.exp(-dt / 4.0);
        fs.sigmaEma += aSig * (clampVal(sigObs, 0.15, 4.0) - fs.sigmaEma);

        if (ready) {
          var tauC = rawConf > fs.moveConf ? 1.2 : 1.0;
          var aC = 1 - Math.exp(-dt / tauC);
          fs.moveConf += aC * (rawConf - fs.moveConf);
        }

        // Long-horizon monotonic persistence (>= 31s sustained straight-line motion with short/long agreement)
        var persistConf = 0;
        if (clsLong.ready && clsShort.ready && clsLong.span >= C.CLS_PERSIST_SPAN_S && clsLong.vOls >= 0.18 && clsShort.vOls >= 0.15 && jump > 0.25) {
          var slCos = (clsShort.vx * clsLong.vx + clsShort.vy * clsLong.vy) / Math.max(1e-6, clsShort.vOls * clsLong.vOls);
          var dispAlign = ((p.x - prevX) * clsLong.vx + (p.y - prevY) * clsLong.vy) / Math.max(1e-6, jump * clsLong.vOls);
          persistConf = smoothstepRange(1.6, 3.2, clsLong.negLog10P)
            * smoothstepRange(0.50, 0.85, clsLong.slopeCos)
            * smoothstepRange(0.45, 0.80, slCos)
            * smoothstepRange(0.20, 0.65, dispAlign)
            * smoothstepRange(0.25, 0.80, jump)
            * smoothstepRange(0.18, 0.30, clsLong.vOls)
            * smoothstepRange(0.15, 0.25, clsShort.vOls);
        }

        var tauCent = tauCentBase * (1 - persistConf * (1 - 0.38));
        var aCent = 1 - Math.exp(-dt / tauCent);
        fs.centX += aCent * (p.x - fs.centX);
        fs.centY += aCent * (p.y - fs.centY);
        var cdx = fs.centX - prevX;
        var cdy = fs.centY - prevY;
        var centDisp = Math.hypot(cdx, cdy);

        var justStopped = stepGatedStill && (nowMs - fs.lastStepMs) <= 3000;
        var targetStill;
        if (!motionActive || recentStep) {
          targetStill = 0;
        } else {
          var carry = clampVal((fs.stepRateEma - 0.55) / 0.35, 0, 1) * 0.4;
          targetStill = clampVal(1 - Math.max(fs.moveConf, rawConf * 0.85, persistConf, carry), 0, 1);
        }
        var aStill = 1 - Math.exp(-dt / (targetStill > fs.stillConf ? 1.8 : 0.6));
        fs.stillConf += aStill * (targetStill - fs.stillConf);
        if (!motionActive) fs.stillConf = 0;
        outStillConf = fs.stillConf;

        if (stepGatedStill && !justStopped && !ready && fs.nObs <= 3 && !fs.stillLocked) {
          fs.moveConf = 0;
          fs.stillLocked = true;
        }
        var vShort = clsShort.ready ? clsShort.vOls : vOls;
        var useCvPred = (!stepGatedStill)
          ? 1.0
          : (justStopped ? 0.0 : smoothstepRange(C.CV_HANDOFF_LO_MPS, C.CV_HANDOFF_HI_MPS, Math.min(vOls, vShort)) * smoothstepRange(0.25, 0.60, fs.moveConf));

        if (stepGatedStill && !justStopped && useCvPred < 0.15) {
          // Regime 1: Hysteresis-gated Kalman-scaled centroid (stationary & slow missed-step walking)
          var centNoiseFactor = Math.sqrt(clampVal(aCent / (2 - aCent), 0.03, 0.50));
          var gateOpen = Math.max(C.CENT_GATE_OPEN_MIN_M, fs.sigmaEma * C.CENT_GATE_OPEN_SIG * (centNoiseFactor / 0.30) + acc * C.CENT_GATE_OPEN_ACC);
          var gateClose = gateOpen * C.CENT_GATE_CLOSE_FRAC;
          if (fs.stillLocked) {
            if (centDisp > gateOpen || persistConf > 0.5) fs.stillLocked = false;
          } else {
            if (centDisp < gateClose && fs.moveConf < 0.15 && persistConf < 0.15) fs.stillLocked = true;
          }

          if (fs.stillLocked) {
            fs.vx *= Math.exp(-dt / 0.5);
            fs.vy *= Math.exp(-dt / 0.5);
            fs.lastRawX = p.x;
            fs.lastRawY = p.y;
            fs.lastRawMs = nowMs;
            fs.nObs += 1;
            fs.prevStep = recentStep;
            updateWalkCreditLeash(fs, false, prevX, prevY, prevX, prevY, acc, dt, motionActive);
            fs.lastOutX = prevX;
            fs.lastOutY = prevY;
            return { action: 'jitter', jump: jump, acc: acc, stepGated: true };
          }

          var leadX = persistConf * 0.65 * clsLong.vx * tauCent;
          var leadY = persistConf * 0.65 * clsLong.vy * tauCent;
          var aFollow = 1 - Math.exp(-dt / C.CENT_TAU_FOLLOW_S);
          statefulDx = (cdx + leadX) * aFollow;
          statefulDy = (cdy + leadY) * aFollow;
          statefulRegime = 1;
          fs.vx *= Math.exp(-dt / 0.6);
          fs.vy *= Math.exp(-dt / 0.6);
          fs.lastRawX = p.x;
          fs.lastRawY = p.y;
          fs.lastRawMs = nowMs;
          fs.nObs += 1;
          fs.prevStep = recentStep;
        } else {
          // Regime 2: Adaptive 2D CV-Kalman (NIS maneuver-adaptive + Huber weighting + reversal damping)
          if (stepGatedStill && fs.prevStep) {
            fs.vx *= 0.20;
            fs.vy *= 0.20;
          } else if (justStopped) {
            var decStop = Math.exp(-dt / 0.65);
            fs.vx *= decStop;
            fs.vy *= decStop;
          }

          var predX = fs.px + fs.vx * dt * useCvPred;
          var predY = fs.py + fs.vy * dt * useCvPred;
          var innovX = p.x - predX;
          var innovY = p.y - predY;
          var innovNorm = Math.hypot(innovX, innovY);

          var vNormPre = Math.hypot(fs.vx, fs.vy);
          if (vNormPre > 0.25 && innovNorm > 0.5) {
            var cosAng = (innovX * fs.vx + innovY * fs.vy) / (innovNorm * vNormPre);
            if (cosAng < -0.25) {
              var revDamp = clampVal(1 + cosAng * 0.7, 0.25, 1.0);
              fs.vx *= revDamp;
              fs.vy *= revDamp;
            }
          }

          var rMeas = Math.max(C.CV_R_FLOOR_M2, fs.sigmaEma * fs.sigmaEma * 0.90 + (acc * C.CV_R_ACC_SCALE) * (acc * C.CV_R_ACC_SCALE));
          var dt2 = dt * dt, dt3 = dt2 * dt, dt4 = dt2 * dt2;
          var p00Pre = fs.p00 + 2 * dt * fs.p01 + dt2 * fs.p11 + 0.25 * dt4 * C.CV_Q_WALK;
          var nis = (innovX * innovX + innovY * innovY) / Math.max(0.25, p00Pre + rMeas);
          var maneuverT = smoothstepRange(C.CV_NIS_LO, C.CV_NIS_HI, nis);
          var qEff = C.CV_Q_WALK + maneuverT * (C.CV_Q_MANEUVER - C.CV_Q_WALK);

          var p00 = fs.p00 + 2 * dt * fs.p01 + dt2 * fs.p11 + 0.25 * dt4 * qEff;
          var p01 = fs.p01 + dt * fs.p11 + 0.5 * dt3 * qEff;
          var p11 = fs.p11 + dt2 * qEff;
          var S = p00 + rMeas;
          var kp = p00 / S;
          var kv = p01 / S;

          var sigmaS = Math.sqrt(2 * S);
          var huberW = innovNorm > C.CV_HUBER_K * sigmaS ? (C.CV_HUBER_K * sigmaS) / innovNorm : 1.0;
          kp *= huberW;
          kv *= huberW;

          var knx = predX + kp * innovX;
          var kny = predY + kp * innovY;
          fs.vx = fs.vx + kv * innovX;
          fs.vy = fs.vy + kv * innovY;
          var vNorm = Math.hypot(fs.vx, fs.vy);
          if (vNorm > C.CV_MAX_SPEED_MPS) {
            fs.vx *= C.CV_MAX_SPEED_MPS / vNorm;
            fs.vy *= C.CV_MAX_SPEED_MPS / vNorm;
          }

          fs.p00 = Math.max(0.05, (1 - kp) * p00);
          fs.p01 = (1 - kp) * p01;
          fs.p11 = Math.max(0.02, p11 - kv * p01);
          fs.stillLocked = justStopped;
          fs.lastRawX = p.x;
          fs.lastRawY = p.y;
          fs.lastRawMs = nowMs;
          fs.nObs += 1;
          fs.prevStep = recentStep;

          statefulDx = knx - prevX;
          statefulDy = kny - prevY;
          statefulRegime = 2;
        }
      }
    } else {
      if (stepGatedStill && jump <= Math.min(3.0, Math.max(2.0, acc * 0.30))) {
        return { action: 'jitter', jump: jump, acc: acc, stepGated: true };
      }
      if (jump < minJump) {
        return { action: 'jitter', jump: jump, acc: acc };
      }
      if (stepGatedStill) alpha *= 0.55;
    }

    var dxStep, dyStep, stepDist;
    if (isRecovery) {
      // Confirmed post-gap displacement (2 consistent fixes <=25m acc within 20m): snap directly so
      // partial-EMA residual error cannot trigger a cascading spike-rejection deadlock on Fix 3+.
      dxStep = p.x - prevX;
      dyStep = p.y - prevY;
      stepDist = Math.hypot(dxStep, dyStep);
    } else if (statefulDx !== null) {
      dxStep = statefulDx;
      dyStep = statefulDy;
      stepDist = Math.hypot(dxStep, dyStep);
      if (gateBySpeed && stepDist > maxPlausibleStep && stepDist > 1e-9) {
        var scaleS = maxPlausibleStep / stepDist;
        dxStep *= scaleS;
        dyStep *= scaleS;
        stepDist = maxPlausibleStep;
      }
    } else {
      dxStep = (p.x - prevX) * alpha;
      dyStep = (p.y - prevY) * alpha;
      stepDist = Math.hypot(dxStep, dyStep);
      if (gateBySpeed && stepDist > maxPlausibleStep && stepDist > 1e-9) {
        var scale = maxPlausibleStep / stepDist;
        dxStep *= scale;
        dyStep *= scale;
        stepDist = maxPlausibleStep;
      }
    }

    var nx = prevX + dxStep;
    var ny = prevY + dyStep;
    var walkCredit = isRecovery ? 0 : stepDist;
    if (fs && !isRecovery) {
      fs.px = nx;
      fs.py = ny;
      if (statefulRegime === 2) {
        fs.centX = nx;
        fs.centY = ny;
      }
      var aAncM = 1 - Math.exp(-statefulDt / (3.0 + 25.0 * fs.stillConf * fs.stillConf));
      fs.anchorX += aAncM * (nx - fs.anchorX);
      fs.anchorY += aAncM * (ny - fs.anchorY);
      fs.lastOutX = nx;
      fs.lastOutY = ny;
      walkCredit = updateWalkCreditLeash(fs, true, nx, ny, prevX, prevY, acc, statefulDt, motionActive);
    }
    var nextHeading = curHeading;
    var headingUpdated = false;
    var headingMode = params.headingMode || 'auto';
    var hasAbsCompass = Boolean(params.hasAbsoluteCompass);
    if (!isRecovery && (headingMode === 'course' || (headingMode === 'auto' && acc <= 15 && (!hasAbsCompass || jump >= 4.0))) && jump >= 1.5) {
      var courseDeg = normalizeDeg((Math.atan2(nx - prevX, ny - prevY) * 180) / Math.PI);
      var blend = headingMode === 'auto' ? 0.35 : 0.45;
      nextHeading = smoothHeading(curHeading, courseDeg, blend);
      headingUpdated = true;
    }

    return {
      action: 'move',
      isRecovery: isRecovery,
      prevX: prevX,
      prevY: prevY,
      x: nx,
      y: ny,
      jump: jump,
      stepDist: stepDist,
      walkCredit: walkCredit,
      stillConf: outStillConf,
      heading: nextHeading,
      headingUpdated: headingUpdated,
      acc: acc
    };
  }

  function buildOverpassQuery(origin, queryRadiusM) {
    var r = Math.max(20, Math.round(Number(queryRadiusM) || 120));
    var lat = (Number(origin && origin.lat) || 0).toFixed(4);
    var lon = (Number(origin && origin.lon) || 0).toFixed(4);
    return '[out:json][timeout:8];(' +
      'way["leisure"](around:' + r + ',' + lat + ',' + lon + ');' +
      'way["landuse"](around:' + r + ',' + lat + ',' + lon + ');' +
      'way["natural"](around:' + r + ',' + lat + ',' + lon + ');' +
      'way["highway"](around:' + r + ',' + lat + ',' + lon + ');' +
      'way["building"](around:' + r + ',' + lat + ',' + lon + ');' +
      'way["waterway"](around:' + r + ',' + lat + ',' + lon + ');' +
      'way["barrier"](around:' + r + ',' + lat + ',' + lon + ');' +
      'way["amenity"="parking"](around:' + r + ',' + lat + ',' + lon + ');' +
      ');(._;>;);out body;';
  }

  async function fetchOsmMapData(origin, queryRadiusM, opts) {
    var options = opts && typeof opts === 'object' ? opts : {};
    var queryOrigin = origin;
    if (options.requirePresetAllowlist || options.allowedPresets) {
      var allow = options.allowedPresets;
      var pid = options.presetId;
      if (!allow || typeof allow !== 'object' || !pid || !Object.prototype.hasOwnProperty.call(allow, pid)) {
        throw new Error('Network map queries require a validated public preset');
      }
      var presetEntry = allow[pid];
      if (!presetEntry || !Number.isFinite(presetEntry.lat) || !Number.isFinite(presetEntry.lon)) {
        throw new Error('Invalid public preset coordinates');
      }
      // Resolve network query coordinates strictly from the immutable public preset allowlist.
      queryOrigin = { lat: Number(presetEntry.lat), lon: Number(presetEntry.lon) };
    }
    if (!queryOrigin || !Number.isFinite(queryOrigin.lat) || !Number.isFinite(queryOrigin.lon)) {
      throw new Error('Invalid origin');
    }
    var fetchFn = typeof options.fetchFn === 'function'
      ? options.fetchFn
      : (typeof fetch === 'function' ? fetch : null);
    if (!fetchFn) {
      throw new Error('fetch is unavailable');
    }
    var r = Math.max(20, Math.round(Number(queryRadiusM) || 120));
    var query = buildOverpassQuery(queryOrigin, r);
    var overpassTimeoutMs = Number.isFinite(options.overpassTimeoutMs) ? options.overpassTimeoutMs : 8000;
    var osmFallbackTimeoutMs = Number.isFinite(options.osmFallbackTimeoutMs) ? options.osmFallbackTimeoutMs : 9000;

    var fetchWithTimeout = async function (url, reqOpts, ms) {
      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, ms) : null;
      try {
        var merged = Object.assign({ referrerPolicy: 'no-referrer', credentials: 'omit' }, reqOpts || {}, { signal: ctrl ? ctrl.signal : undefined });
        var res = await fetchFn(url, merged);
        if (!res || !res.ok) throw new Error('HTTP ' + (res ? res.status : 'unknown'));
        return await res.json();
      } finally {
        if (timer) clearTimeout(timer);
      }
    };

    try {
      return await fetchWithTimeout('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'data=' + encodeURIComponent(query)
      }, overpassTimeoutMs);
    } catch (_) {
      var dLat = r / 111320;
      var dLon = r / (111320 * Math.max(0.2, Math.cos((queryOrigin.lat * Math.PI) / 180)));
      var bbox = (queryOrigin.lon - dLon).toFixed(5) + ',' + (queryOrigin.lat - dLat).toFixed(5) + ',' +
        (queryOrigin.lon + dLon).toFixed(5) + ',' + (queryOrigin.lat + dLat).toFixed(5);
      return await fetchWithTimeout('https://api.openstreetmap.org/api/0.6/map.json?bbox=' + bbox, {}, osmFallbackTimeoutMs);
    }
  }

  function readOsmCache(storage, cacheKey, storageKey) {
    if (!storage || typeof storage.getItem !== 'function' || !cacheKey || !storageKey) return null;
    try {
      var rawStore = JSON.parse(storage.getItem(storageKey) || '{}');
      var store = (rawStore && typeof rawStore === 'object' && !Array.isArray(rawStore)) ? rawStore : {};
      return store[cacheKey] || null;
    } catch (_) {
      return null;
    }
  }

  function writeOsmCache(storage, cacheKey, parsedData, opts) {
    if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function' || !cacheKey) {
      return false;
    }
    var options = opts && typeof opts === 'object' ? opts : {};
    var storageKey = options.storageKey || 'osm_cache_v1';
    var maxEntries = (typeof options.maxEntries === 'number' && Number.isFinite(options.maxEntries) && options.maxEntries >= 1)
      ? Math.floor(options.maxEntries)
      : 4;
    var nowMs = Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
    try {
      var rawStore = JSON.parse(storage.getItem(storageKey) || '{}');
      var store = (rawStore && typeof rawStore === 'object' && !Array.isArray(rawStore)) ? rawStore : {};
      store[cacheKey] = Object.assign({}, parsedData, { _cachedAt: nowMs });
      var keys = Object.keys(store);
      if (keys.length > maxEntries) {
        keys.sort(function (a, b) {
          return ((store[b] && store[b]._cachedAt) || 0) - ((store[a] && store[a]._cachedAt) || 0);
        });
        for (var i = maxEntries; i < keys.length; i++) {
          delete store[keys[i]];
        }
      }
      storage.setItem(storageKey, JSON.stringify(store));
      return true;
    } catch (_) {
      return false;
    }
  }

  function evaluatePolygonCornerAdd(draftCorners, pt, opts) {
    var options = opts && typeof opts === 'object' ? opts : {};
    var maxCorners = Number.isFinite(options.maxCorners) ? options.maxCorners : 8;
    var minSpacingM = Number.isFinite(options.minSpacingM) ? options.minSpacingM : 2.5;
    var list = Array.isArray(draftCorners) ? draftCorners : [];
    if (list.length >= maxCorners) {
      return { ok: false, reason: 'max_corners', distFromPrev: 0 };
    }
    if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) {
      return { ok: false, reason: 'invalid_point', distFromPrev: 0 };
    }
    var distFromPrev = 0;
    if (list.length > 0) {
      var prev = list[list.length - 1];
      var delta = gpsToMeters(pt.lat, pt.lon, prev);
      distFromPrev = Math.hypot(delta.x, delta.y);
      if (distFromPrev < minSpacingM) {
        return { ok: false, reason: 'too_close', distFromPrev: distFromPrev };
      }
    }
    return { ok: true, reason: null, distFromPrev: distFromPrev };
  }

  function validatePolygonDraft(draftCorners, opts) {
    var options = opts && typeof opts === 'object' ? opts : {};
    var minCorners = Number.isFinite(options.minCorners) ? options.minCorners : 3;
    var minAreaM2 = Number.isFinite(options.minAreaM2) ? options.minAreaM2 : 25;
    var narrowMinDimM = Number.isFinite(options.narrowMinDimM) ? options.narrowMinDimM : 10;
    var list = Array.isArray(draftCorners) ? draftCorners : [];
    if (list.length < minCorners) {
      return { ok: false, reason: 'need_min_corners', metrics: null, localDraft: [], narrow: false };
    }
    var ref = list[0];
    var localDraft = list.map(function (c) { return gpsToMeters(c.lat, c.lon, ref); });
    if (isPolygonSelfIntersecting(localDraft)) {
      return { ok: false, reason: 'self_intersecting', metrics: null, localDraft: localDraft, narrow: false };
    }
    var metrics = computePolygonMetrics(localDraft);
    if (!metrics || metrics.areaM2 < minAreaM2) {
      return { ok: false, reason: 'too_small', metrics: metrics, localDraft: localDraft, narrow: false };
    }
    return {
      ok: true,
      reason: null,
      metrics: metrics,
      localDraft: localDraft,
      narrow: metrics.minDim < narrowMinDimM
    };
  }

  function checkLoopCloseAlert(draftCorners, lat, lon, alreadyAnnounced, threshM) {
    if (alreadyAnnounced || !Array.isArray(draftCorners) || draftCorners.length < 3) return false;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
    var limit = Number.isFinite(threshM) ? threshM : 5.5;
    var firstC = draftCorners[0];
    if (!firstC || !Number.isFinite(firstC.lat) || !Number.isFinite(firstC.lon)) return false;
    var dFirst = gpsToMeters(lat, lon, firstC);
    return Math.hypot(dFirst.x, dFirst.y) <= limit;
  }

  function stepLinearRouteRecorder(recState, lat, lon, acc) {
    var accuracy = typeof acc === 'number' ? acc : 5;
    if (!recState || !recState.recording || !Array.isArray(recState.draftPoints) || !recState.draftPoints.length) {
      return { added: false, kind: 'none', pointCount: recState && Array.isArray(recState.draftPoints) ? recState.draftPoints.length : 0 };
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return { added: false, kind: 'none', pointCount: recState.draftPoints.length };
    }
    if (typeof accuracy === 'number' && accuracy > 25) {
      return { added: false, kind: 'low_accuracy', pointCount: recState.draftPoints.length };
    }

    var cur = { lat: lat, lon: lon };
    var lastSaved = recState.draftPoints[recState.draftPoints.length - 1];
    var fromLast = gpsToMeters(cur.lat, cur.lon, lastSaved);
    var distFromLast = Math.hypot(fromLast.x, fromLast.y);

    if (recState.refBearingDeg === null || recState.refBearingDeg === undefined) {
      if (distFromLast >= 6.0) {
        recState.refBearingDeg = normalizeDeg((Math.atan2(fromLast.x, fromLast.y) * 180) / Math.PI);
        recState.prevLegPt = cur;
        return { added: false, kind: 'ref_bearing', pointCount: recState.draftPoints.length };
      }
      return { added: false, kind: 'none', pointCount: recState.draftPoints.length };
    }

    var prevLeg = recState.prevLegPt || lastSaved;
    var fromPrev = gpsToMeters(cur.lat, cur.lon, prevLeg);
    var distFromPrev = Math.hypot(fromPrev.x, fromPrev.y);
    if (distFromPrev < 2.0) {
      return { added: false, kind: 'none', pointCount: recState.draftPoints.length };
    }

    var localBearing = normalizeDeg((Math.atan2(fromPrev.x, fromPrev.y) * 180) / Math.PI);
    var turnDelta = Math.abs(((localBearing - recState.refBearingDeg + 540) % 360) - 180);

    if (turnDelta < 18) {
      recState.prevLegPt = cur;
      if (distFromLast >= 45.0) {
        recState.draftPoints.push({ lat: cur.lat, lon: cur.lon, acc: accuracy, auto: true });
        recState.refBearingDeg = localBearing;
        return { added: true, kind: 'straight_breadcrumb', turnDelta: turnDelta, pointCount: recState.draftPoints.length };
      }
      return { added: false, kind: 'straight_advance', turnDelta: turnDelta, pointCount: recState.draftPoints.length };
    }

    if (distFromPrev < 6.0) {
      return { added: false, kind: 'pending_turn', turnDelta: turnDelta, pointCount: recState.draftPoints.length };
    }

    var turnAngleDeg = Number(recState.turnAngleDeg) || 25;
    var effectiveThreshold = turnAngleDeg === 90 ? 82 : turnAngleDeg;
    if (turnDelta >= effectiveThreshold) {
      var apexVec = gpsToMeters(prevLeg.lat, prevLeg.lon, lastSaved);
      var apexDist = Math.hypot(apexVec.x, apexVec.y);
      var turnPt = apexDist >= 4.0 ? prevLeg : cur;
      recState.draftPoints.push({ lat: turnPt.lat, lon: turnPt.lon, acc: accuracy, auto: true });
      recState.refBearingDeg = localBearing;
      recState.prevLegPt = cur;
      return { added: true, kind: 'turn', turnDelta: turnDelta, pointCount: recState.draftPoints.length };
    }

    if (distFromLast >= 45.0) {
      recState.draftPoints.push({ lat: cur.lat, lon: cur.lon, acc: accuracy, auto: true });
      recState.refBearingDeg = localBearing;
      recState.prevLegPt = cur;
      return { added: true, kind: 'curve_breadcrumb', turnDelta: turnDelta, pointCount: recState.draftPoints.length };
    }

    return { added: false, kind: 'none', turnDelta: turnDelta, pointCount: recState.draftPoints.length };
  }

  function evaluateLinearTrailGuidance(params) {
    if (!params || !Array.isArray(params.localLine) || params.localLine.length < 2) {
      return { offTrail: null, endpointReached: null, upcomingTurn: null, leftStartEnough: Boolean(params && params.leftStartEnough) };
    }
    var px = Number.isFinite(params.playerX) ? params.playerX : 0;
    var py = Number.isFinite(params.playerY) ? params.playerY : 0;
    var heading = Number.isFinite(params.playerHeading) ? params.playerHeading : 0;
    var nowMs = Number.isFinite(params.nowMs) ? params.nowMs : 0;
    var line = params.localLine;

    var closest = closestPointOnPolyline(px, py, line);
    var offTrail = null;
    if (closest.dist > 12.0 && nowMs - (params.lastBoundaryWarnAt || 0) > 8000) {
      offTrail = {
        distM: closest.dist,
        backRelDeg: relativeAngleDeg(closest.x - px, closest.y - py, heading)
      };
    }

    var startPt = line[0];
    var endPt = line[line.length - 1];
    var dStart = Math.hypot(px - startPt.x, py - startPt.y);
    var dEnd = Math.hypot(px - endPt.x, py - endPt.y);
    var totalLen = (closest && Number.isFinite(closest.totalLenM) && closest.totalLenM > 0)
      ? closest.totalLenM
      : Math.hypot(endPt.x - startPt.x, endPt.y - startPt.y);
    var endHitDist = Math.min(8.0, Math.max(2.5, totalLen * 0.25));
    var rearmDist = Math.min(15.0, Math.max(3.5, totalLen * 0.35));
    var leftStartEnough = Boolean(params.leftStartEnough);
    if (dStart >= rearmDist && dEnd >= rearmDist) leftStartEnough = true;
    else if (totalLen < 25 && (
      (params.lastEndpointReached !== 'end' && dStart >= rearmDist) ||
      (params.lastEndpointReached === 'end' && dEnd >= rearmDist)
    )) leftStartEnough = true;

    var hitEnd = dEnd <= endHitDist && params.lastEndpointReached !== 'end' && (leftStartEnough || dStart >= rearmDist);
    var hitStart = dStart <= endHitDist && params.lastEndpointReached === 'end' && leftStartEnough;
    var endpointReached = null;
    var upcomingTurn = null;

    if ((hitEnd || hitStart) && nowMs - (params.lastEndAnnouncedAt || 0) > 15000) {
      endpointReached = hitEnd ? 'end' : 'start';
      leftStartEnough = false;
    } else if (
      closest.dist <= 10.0 &&
      !params.voiceSpeaking &&
      Array.isArray(params.turnVertices) &&
      params.turnVertices.length > 0 &&
      nowMs - (params.lastTurnCueAt || 0) > 6000
    ) {
      var headingDiff = Math.abs(((heading - closest.segHeadingDeg + 540) % 360) - 180);
      var travelDir = headingDiff <= 95 ? 1 : -1;
      var announced = params.announcedTurnKeys || {};
      var best = null;
      var bestAhead = Infinity;
      for (var i = 0; i < params.turnVertices.length; i++) {
        var tv = params.turnVertices[i];
        var aheadM = (tv.alongDistM - closest.alongDistM) * travelDir;
        if (aheadM < 3.0 || aheadM > 14.0) continue;
        var tKey = tv.index + ':' + travelDir;
        if (announced[tKey]) continue;
        if (aheadM < bestAhead) {
          bestAhead = aheadM;
          best = { tv: tv, tKey: tKey, aheadM: aheadM };
        }
      }
      if (best) {
        var signedTurn = travelDir === 1 ? best.tv.signedForwardDeg : -best.tv.signedForwardDeg;
        upcomingTurn = {
          isRight: signedTurn > 0,
          aheadM: best.aheadM,
          tKey: best.tKey
        };
      }
    }

    return {
      closest: closest,
      offTrail: offTrail,
      endpointReached: endpointReached,
      upcomingTurn: upcomingTurn,
      leftStartEnough: leftStartEnough
    };
  }

  var api = {
    createGpsFilterState: createGpsFilterState,
    resetGpsFilterState: resetGpsFilterState,
    filterGpsPosition: filterGpsPosition,
    buildOverpassQuery: buildOverpassQuery,
    fetchOsmMapData: fetchOsmMapData,
    readOsmCache: readOsmCache,
    writeOsmCache: writeOsmCache,
    evaluatePolygonCornerAdd: evaluatePolygonCornerAdd,
    validatePolygonDraft: validatePolygonDraft,
    checkLoopCloseAlert: checkLoopCloseAlert,
    stepLinearRouteRecorder: stepLinearRouteRecorder,
    evaluateLinearTrailGuidance: evaluateLinearTrailGuidance
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.AudioGameEngine = root.AudioGameEngine || {};
    root.AudioGameEngine.GpsNavigator = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

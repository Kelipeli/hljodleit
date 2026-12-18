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

  function euroAlpha(cutoffHz, dt) {
    var tau = 1 / (2 * Math.PI * (cutoffHz > 0.001 ? cutoffHz : 0.001));
    return 1 / (1 + tau / (dt > 0.05 ? dt : 0.05));
  }

  // O(W) sliding-buffer HAC-adjusted OLS motion classifier (W <= 12, ~9.5s).
  // Separates genuine walking (even with 100% missed steps and sigma=0.8-1.6m noise)
  // from both white and AR(1) rho=0.7-0.9 stationary GPS drift.
  function classifyMotionWindow(buf, acc, anchorX, anchorY) {
    var n = buf.length;
    if (n < 4) return { ready: false, rawConf: 0, vOls: 0 };
    var t0 = buf[0].t;
    var span = buf[n - 1].t - t0;
    if (span < 2.0) return { ready: false, rawConf: 0, vOls: 0 };

    var i, sumT = 0, sumX = 0, sumY = 0;
    for (i = 0; i < n; i++) {
      sumT += buf[i].t - t0;
      sumX += buf[i].x;
      sumY += buf[i].y;
    }
    var mt = sumT / n;
    var mx = sumX / n;
    var my = sumY / n;

    var stt = 0, stx = 0, sty = 0, sst = 0;
    for (i = 0; i < n; i++) {
      var dt = (buf[i].t - t0) - mt;
      var dx = buf[i].x - mx;
      var dy = buf[i].y - my;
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
    var fStat = (n - 2) * (ssr / sse);
    var resRms = Math.sqrt(sse / Math.max(1, n - 2));

    var sumDp2 = 0, resDot = 0, resN0 = 0, resN1 = 0, prevEx = 0, prevEy = 0;
    for (i = 0; i < n; i++) {
      var dti = (buf[i].t - t0) - mt;
      var ex = (buf[i].x - mx) - vx * dti;
      var ey = (buf[i].y - my) - vy * dti;
      if (i > 0) {
        var dpx = buf[i].x - buf[i - 1].x;
        var dpy = buf[i].y - buf[i - 1].y;
        sumDp2 += dpx * dpx + dpy * dpy;
        resDot += ex * prevEx + ey * prevEy;
        resN0 += prevEx * prevEx + prevEy * prevEy;
        resN1 += ex * ex + ey * ey;
      }
      prevEx = ex;
      prevEy = ey;
    }
    var sigmaHat = Math.sqrt(sumDp2 / (n - 1)) / Math.SQRT2;
    var rhoRes = (resN0 > 1e-9 && resN1 > 1e-9) ? clampVal(resDot / Math.sqrt(resN0 * resN1), -0.95, 0.95) : 0;
    var rhoCorr = clampVal(rhoRes + 2.0 / n, 0, 0.88);
    var hacFactor = (1 - rhoCorr) / (1 + rhoCorr);
    var fHac = fStat * hacFactor;
    var snrHac = ((vOls * span) / Math.max(0.35, resRms, sigmaHat * 0.75)) * Math.sqrt(hacFactor);

    var slopeGate = 1.0;
    if (n >= 6) {
      var mid = Math.floor(n / 2);
      var n2 = n - mid;
      var st1 = 0, sx1 = 0, sy1 = 0, st2 = 0, sx2 = 0, sy2 = 0;
      for (i = 0; i < mid; i++) { st1 += buf[i].t; sx1 += buf[i].x; sy1 += buf[i].y; }
      for (i = mid; i < n; i++) { st2 += buf[i].t; sx2 += buf[i].x; sy2 += buf[i].y; }
      st1 /= mid; sx1 /= mid; sy1 /= mid;
      st2 /= n2; sx2 /= n2; sy2 /= n2;
      var tt1 = 0, tx1 = 0, ty1 = 0, tt2 = 0, tx2 = 0, ty2 = 0, d;
      for (i = 0; i < mid; i++) { d = buf[i].t - st1; tt1 += d * d; tx1 += d * (buf[i].x - sx1); ty1 += d * (buf[i].y - sy1); }
      for (i = mid; i < n; i++) { d = buf[i].t - st2; tt2 += d * d; tx2 += d * (buf[i].x - sx2); ty2 += d * (buf[i].y - sy2); }
      var vx1 = tt1 > 1e-6 ? tx1 / tt1 : 0;
      var vy1 = tt1 > 1e-6 ? ty1 / tt1 : 0;
      var vx2 = tt2 > 1e-6 ? tx2 / tt2 : 0;
      var vy2 = tt2 > 1e-6 ? ty2 / tt2 : 0;
      var hm1 = Math.hypot(vx1, vy1);
      var hm2 = Math.hypot(vx2, vy2);
      var slopeCos = (hm1 > 1e-6 && hm2 > 1e-6) ? ((vx1 * vx2 + vy1 * vy2) / (hm1 * hm2)) : 0;
      slopeGate = smoothstepRange(-0.10, 0.50, slopeCos);
    }

    var ancRatio = Math.hypot(mx - anchorX, my - anchorY) / Math.max(1.3, acc * 0.32);
    var rawConf = smoothstepRange(2.2, 8.5, fHac)
      * smoothstepRange(1.6, 3.8, snrHac)
      * slopeGate
      * smoothstepRange(0.14, 0.34, vOls)
      * smoothstepRange(0.50, 1.35, ancRatio);
    return { ready: true, rawConf: rawConf, vOls: vOls };
  }

  function createGpsFilterState() {
    return {
      initialized: false,
      originLat: null,
      originLon: null,
      lastRawX: 0,
      lastRawY: 0,
      lastRawMs: -Infinity,
      lastOutX: null,
      lastOutY: null,
      lastStepMs: -Infinity,
      stillMs: 0,
      vx: 0,
      vy: 0,
      vxSlow: 0,
      vySlow: 0,
      speedEma: 0,
      resEma: 1.5,
      nObs: 0,
      win: [],
      moveConf: 0,
      anchorX: 0,
      anchorY: 0,
      anchorInit: false,
      stillFast: 0,
      stillSlow: 0,
      stillConf: 0,
      stepRateEma: 0
    };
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
    fs.stillMs = 0;
    fs.vx = 0;
    fs.vy = 0;
    fs.vxSlow = 0;
    fs.vySlow = 0;
    fs.speedEma = 0;
    fs.resEma = 1.5;
    fs.nObs = 0;
    if (Array.isArray(fs.win)) fs.win.length = 0;
    else fs.win = [];
    fs.moveConf = 0;
    fs.anchorX = 0;
    fs.anchorY = 0;
    fs.anchorInit = false;
    fs.stillFast = 0;
    fs.stillSlow = 0;
    fs.stillConf = 0;
    fs.stepRateEma = 0;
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
    var outCreditWeight = 1;

    if (isRecovery) {
      if (fs) resetGpsFilterState(fs);
    } else if (fs) {
      // 7C.4b HAC-OLS + Dual-Timescale Hysteresis Pedestrian One Euro filter:
      // - Zero hard deadzones (strictly positive damping floors)
      // - Separates noisy missed-step walking from white & AR(1) stationary drift
      // - Decouples filter position maintenance from in-game walking credit
      if (
        !fs.initialized ||
        fs.originLat !== origin.lat ||
        fs.originLon !== origin.lon ||
        !Number.isFinite(nowMs) ||
        nowMs <= fs.lastRawMs ||
        (nowMs - fs.lastRawMs) > 6000 ||
        (fs.lastOutX !== null && Math.hypot(prevX - fs.lastOutX, prevY - fs.lastOutY) > 1e-5)
      ) {
        resetGpsFilterState(fs);
      }
      var dtFix = fs.initialized ? Math.max(0.05, (nowMs - fs.lastRawMs) / 1000) : 1.0;
      if (fs.initialized) {
        var rawDx = p.x - fs.lastRawX;
        var rawDy = p.y - fs.lastRawY;
        var rawStep = Math.hypot(rawDx, rawDy);
        var predRes = Math.hypot(p.x - (fs.lastRawX + fs.vx * dtFix), p.y - (fs.lastRawY + fs.vy * dtFix));
        var rawSpeed = rawStep / dtFix;
        var capSpd = rawSpeed > 3.5 ? 3.5 / rawSpeed : 1;
        var vxInst = (rawDx / dtFix) * capSpd;
        var vyInst = (rawDy / dtFix) * capSpd;
        var aD = euroAlpha(0.18, dtFix);
        var aSlowV = euroAlpha(0.055, dtFix);
        if (fs.nObs === 0) {
          fs.vx = vxInst;
          fs.vy = vyInst;
          fs.vxSlow = vxInst * 0.5;
          fs.vySlow = vyInst * 0.5;
          fs.speedEma = Math.min(rawSpeed, 3.5);
          fs.resEma = Math.min(predRes, 5.0);
        } else {
          fs.vx += aD * (vxInst - fs.vx);
          fs.vy += aD * (vyInst - fs.vy);
          fs.vxSlow += aSlowV * (vxInst - fs.vxSlow);
          fs.vySlow += aSlowV * (vyInst - fs.vySlow);
          fs.speedEma += aD * (Math.min(rawSpeed, 3.5) - fs.speedEma);
          fs.resEma += aD * (Math.min(predRes, 10.0) - fs.resEma);
        }
        fs.nObs += 1;
      } else {
        fs.anchorX = prevX;
        fs.anchorY = prevY;
        fs.anchorInit = true;
        if (stepGatedStill) {
          fs.stillFast = 0.65;
          fs.stillSlow = 0.65;
          fs.stillConf = 0.65;
        }
      }
      fs.stillMs = stepGatedStill ? (fs.initialized ? fs.stillMs + dtFix * 1000 : 0) : 0;
      if (recentStep) fs.lastStepMs = nowMs;
      fs.lastRawX = p.x;
      fs.lastRawY = p.y;
      fs.lastRawMs = nowMs;
      fs.originLat = origin.lat;
      fs.originLon = origin.lon;
      fs.initialized = true;

      var tSec = nowMs / 1000;
      if (!Array.isArray(fs.win)) fs.win = [];
      fs.win.push({ t: tSec, x: p.x, y: p.y });
      while (fs.win.length > 12 || (fs.win.length > 2 && (tSec - fs.win[0].t) > 9.5)) {
        fs.win.shift();
      }

      if (motionActive) {
        var aStep = 1 - Math.exp(-dtFix / (recentStep ? 1.05 : 1.50));
        fs.stepRateEma += aStep * ((recentStep ? 1 : 0) - fs.stepRateEma);
      } else {
        fs.stepRateEma = 0;
      }

      var cls = acc <= 25 ? classifyMotionWindow(fs.win, acc, fs.anchorX, fs.anchorY) : { ready: false, rawConf: 0, vOls: 0 };
      if (cls.ready) {
        var cAlpha = cls.rawConf > fs.moveConf ? euroAlpha(0.06, dtFix) : euroAlpha(0.22, dtFix);
        fs.moveConf += cAlpha * (cls.rawConf - fs.moveConf);
      }

      var ed = Math.hypot(fs.vx, fs.vy);
      var edSlow = Math.hypot(fs.vxSlow, fs.vySlow);
      var coh = fs.nObs >= 2 ? ed / (fs.speedEma + 0.08) : 0;
      var cohSlow = fs.nObs >= 2 ? edSlow / (fs.speedEma + 0.08) : 0;
      var cleanTrack = clampVal(1 - (fs.resEma - 0.30) / 0.70, 0, 1);
      var cleanBreakout = (acc <= 25 && fs.nObs >= 2)
        ? clampVal((coh - 0.62) / 0.24, 0, 1) * clampVal((ed - 0.26) / 0.30, 0, 1) * cleanTrack
        : 0;
      var slowSnr = edSlow / (0.20 + 0.22 * Math.min(fs.resEma, 6.0));
      var kinVelMove = clampVal((slowSnr - 0.24) / 0.52, 0, 1) * clampVal((cohSlow - 0.32) / 0.36, 0, 1);
      var breakout = clampVal(Math.max(fs.moveConf, cleanBreakout), 0, 1);

      var stillEv;
      if (motionActive) {
        if (recentStep) {
          var stepTrust = fs.stillConf > 0.55 ? Math.max(fs.stepRateEma, breakout, 0.10) : 1.0;
          stillEv = clampVal(1 - stepTrust, 0, 1);
        } else {
          var activeWalkCarry = clampVal((fs.stepRateEma - 0.40) / 0.40, 0, 1) * 0.65;
          stillEv = clampVal(1 - Math.max(breakout, activeWalkCarry), 0, 1);
        }
      } else {
        var noMotMove = cls.ready
          ? Math.max(fs.moveConf, cleanBreakout, kinVelMove * 0.75)
          : Math.max(cleanBreakout, kinVelMove);
        stillEv = (cls.ready || fs.nObs >= 3) ? clampVal(1 - noMotMove, 0, 1) : 0;
      }

      var fastWake = (recentStep && (fs.stepRateEma > 0.45 || fs.stillConf < 0.55)) || (stepGatedStill && breakout > 0.40);
      var aFastC = 1 - Math.exp(-dtFix / (stillEv > fs.stillFast ? (motionActive ? 2.0 : 2.8) : (fastWake ? 0.35 : 0.65)));
      var aSlowC = 1 - Math.exp(-dtFix / (stillEv > fs.stillSlow ? (motionActive ? 4.5 : 5.5) : (fastWake ? 0.75 : 1.35)));
      fs.stillFast += aFastC * (stillEv - fs.stillFast);
      fs.stillSlow += aSlowC * (stillEv - fs.stillSlow);

      var stillConf = fs.stillFast < fs.stillSlow
        ? (0.78 * fs.stillFast + 0.22 * fs.stillSlow)
        : (0.35 * fs.stillFast + 0.65 * fs.stillSlow);
      if (!motionActive) stillConf = Math.min(stillConf, 0.85);
      if (acc > 25) stillConf = stepGatedStill ? Math.min(stillConf, 0.65) : 0;
      fs.stillConf = clampVal(stillConf, 0, 1);
      outStillConf = fs.stillConf;
      outCreditWeight = 1 - smoothstep((fs.stillConf - 0.28) / 0.32);

      var effSpeed = acc <= 25 ? ed * clampVal((coh - 0.55) / 0.38, 0, 1) * cleanTrack : 0;
      var olsBoost = (acc <= 25 && cls.vOls > 0 && fs.moveConf > 0.15) ? (cls.vOls * fs.moveConf * 0.55) : 0;
      var fc = 0.06 * clampVal(10 / Math.max(5, acc), 0.35, 1.25) + 0.72 * Math.max(effSpeed, olsBoost);
      var alphaMove = (effSpeed > 0 || olsBoost > 0)
        ? Math.max(alphaBase, Math.min(0.86, euroAlpha(fc, dtFix)))
        : alphaBase;

      var dampFloor = stepGatedStill
        ? alphaBase * 0.04
        : (!motionActive ? alphaBase * 0.22 : alphaBase * 0.08);
      var dampT = smoothstep((fs.stillConf - 0.22) / 0.78);
      alpha = alphaMove * (1 - dampT) + dampFloor * dampT;

      var effMinJump = minJump * (1 - 0.70 * clampVal((Math.max(effSpeed, olsBoost) - 0.15) / 0.40, 0, 1)) * (1 + 1.15 * dampT);
      if (stepGatedStill && breakout < 0.15 && fs.stepRateEma < 0.35) {
        var stepGuard = Math.min(2.2, Math.max(1.6, acc * 0.22)) * (1 - breakout);
        if (stepGuard > effMinJump) effMinJump = stepGuard;
      }
      if (jump < effMinJump) {
        var aAncJ = 1 - Math.exp(-dtFix / (3.0 + 30.0 * fs.stillConf * fs.stillConf));
        fs.anchorX += aAncJ * (prevX - fs.anchorX);
        fs.anchorY += aAncJ * (prevY - fs.anchorY);
        fs.lastOutX = prevX;
        fs.lastOutY = prevY;
        return { action: 'jitter', jump: jump, acc: acc, stepGated: stepGatedStill };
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
    if (fs && !isRecovery) {
      var aAncM = 1 - Math.exp(-dtFix / (3.0 + 30.0 * fs.stillConf * fs.stillConf));
      fs.anchorX += aAncM * (nx - fs.anchorX);
      fs.anchorY += aAncM * (ny - fs.anchorY);
      fs.lastOutX = nx;
      fs.lastOutY = ny;
    }
    var walkCredit = isRecovery ? 0 : stepDist * outCreditWeight;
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

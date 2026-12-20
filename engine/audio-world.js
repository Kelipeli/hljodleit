/**
 * @module engine/audio-world
 * Pure spatial audio world rules: creature wandering, permitted-area clamping,
 * boundary checks, and safe-point placement (math frozen in Assignment 8D).
 */
(function (root) {
  'use strict';

  var geom = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./spatial-geometry.js')
    : (root && root.AudioGameEngine && root.AudioGameEngine.SpatialGeometry);

  if (!geom) {
    throw new Error('AudioGameEngine.AudioWorld requires AudioGameEngine.SpatialGeometry');
  }

  var normalizeDeg = geom.normalizeDeg;
  var relativeAngleDeg = geom.relativeAngleDeg;
  var pointInPolygon = geom.pointInPolygon;
  var distToPolygonEdge = geom.distToPolygonEdge;
  var computePolygonMetrics = geom.computePolygonMetrics;
  var isInsidePolygonWithInset = geom.isInsidePolygonWithInset;
  var isInsideRectBounds = geom.isInsideRectBounds;
  var clampToRing = geom.clampToRing;
  var closestPointOnPolyline = geom.closestPointOnPolyline;
  var pointAlongPolyline = geom.pointAlongPolyline;
  var isInsideOsmAreaData = geom.isInsideOsmAreaData;
  var sampleOsmPaths = geom.sampleOsmPaths;
  var evaluateOsmPointSafety = geom.evaluateOsmPointSafety;

  function normalizeRoom(room) {
    if (!room || room.active === false) return null;
    if (!Number.isFinite(room.halfW) || !Number.isFinite(room.halfL) || room.halfW <= 0 || room.halfL <= 0) return null;
    return room;
  }

  function indoorRectHalfBound(halfDim, frac) {
    var f = Number.isFinite(frac) ? frac : 0.90;
    return Math.min(halfDim * 0.90, Math.max(0.25, halfDim * f));
  }

  function isPointInSafeSpots(x, y, safeSpots) {
    if (!Array.isArray(safeSpots) || !safeSpots.length) return true;
    for (var i = 0; i < safeSpots.length; i++) {
      var sp = safeSpots[i];
      if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.y) || !Number.isFinite(sp.radius) || sp.radius <= 0) continue;
      if (Math.hypot(x - sp.x, y - sp.y) <= sp.radius + 1e-6) return true;
    }
    return false;
  }

  function computeSpreadProtocol(params) {
    var p = params || {};
    var radiusM = Number.isFinite(p.radiusM) ? p.radiusM : 15;
    var count = Math.max(1, Math.floor(Number(p.count) || 1));
    var capR = Number.isFinite(p.captureRadiusM) ? p.captureRadiusM : 2.5;
    if (p.isIndoor === true || (p.isIndoor === undefined && radiusM <= 12)) {
      var maxIn = Math.max(0.25, radiusM * 0.90);
      var desiredMinIn = Math.max(capR + 0.45, radiusM * 0.28);
      var minIn = Math.min(maxIn * 0.88, desiredMinIn);
      if (minIn >= maxIn) minIn = maxIn * 0.75;
      var idealSepIn = (2 * radiusM * 0.65) / Math.sqrt(Math.max(2, count));
      var minSepIn = Math.max(capR * 1.15, Math.min(maxIn * 1.1, idealSepIn));
      var repelIn = Math.max(capR * 1.25, minSepIn * 0.55);
      return {
        tier: 'indoor',
        radiusM: radiusM,
        minFromCenter: minIn,
        maxFromCenter: maxIn,
        minCreatureSep: minSepIn,
        repelRadius: repelIn
      };
    }
    var sr = p.spawnRange || { minM: 8, maxM: 25, exact: false };
    var isRadius = (p.outdoorAreaMode || 'radius') === 'radius';
    var boundCap = isRadius ? Math.max(capR + 1.5, radiusM * 0.94) : 250;
    var minFromCenter = Math.min(boundCap, Math.max(capR + 1.0, sr.minM));
    var maxFromCenter = sr.exact ? minFromCenter : Math.min(boundCap, Math.max(minFromCenter, sr.maxM));
    var span = Math.max(12, maxFromCenter);
    var tier = span <= 25 ? 'compact' : (span <= 60 ? 'park' : 'wide');
    var idealSep = (2 * span * 0.65) / Math.sqrt(Math.max(2, count));
    var minCreatureSep = Math.max(capR * 1.5, Math.min(maxFromCenter * 1.15, idealSep));
    var repelRadius = Math.max(capR * 1.6, minCreatureSep * 0.6);
    return {
      tier: tier,
      radiusM: radiusM,
      minFromCenter: minFromCenter,
      maxFromCenter: maxFromCenter,
      exact: Boolean(sr.exact),
      minCreatureSep: minCreatureSep,
      repelRadius: repelRadius
    };
  }

  function pickOutdoorPosition(anchor, others, ctx) {
    var c = ctx || {};
    var rand = typeof c.rand === 'function' ? c.rand : Math.random;
    var isPointSafe = typeof c.isPointSafe === 'function' ? c.isPointSafe : function () { return true; };
    var sr = c.spawnRange || { minM: 8, maxM: 25, exact: false };
    var minM = sr.minM;
    var maxM = sr.maxM;
    var exact = Boolean(sr.exact);
    var mode = c.outdoorAreaMode || 'radius';
    var capR = Number.isFinite(c.captureRadiusM) ? c.captureRadiusM : 2.5;
    var playRadiusM = Number.isFinite(c.playRadiusM) ? c.playRadiusM : 30;
    var homeCenter = c.homeCenter || { x: 0, y: 0 };
    var playerHeading = Number.isFinite(c.playerHeading) ? c.playerHeading : 0;
    var otherList = Array.isArray(others) ? others : [];

    var osm = c.osm || null;
    var hasOsm = Boolean(osm && osm.active && osm.mode !== 'off');
    var hasOsmArea = hasOsm && ((osm.parks && osm.parks.length > 0) || (osm.paths && osm.paths.length > 0));
    var hasOsmPaths = hasOsm && osm.paths && osm.paths.length > 0;
    var isOfflineFreeRoam = Boolean(hasOsm && osm.isOfflinePack);
    var enforceHomeCircle = mode === 'radius' && !isOfflineFreeRoam;

    var playBound = Math.max(capR + 2, playRadiusM * 0.96);
    var effMin = enforceHomeCircle ? Math.min(playBound, Math.max(capR + 0.8, minM)) : Math.max(capR + 0.8, minM);
    var effMax = enforceHomeCircle
      ? (exact ? effMin : Math.min(playBound, Math.max(effMin, maxM)))
      : (exact ? effMin : Math.max(effMin, maxM));
    var tol = exact ? 2.5 : 0;

    var minOtherSep = Math.max(capR * 1.4, Math.min(effMax * 0.7, 10));
    var scoreCandidate = function (cx, cy, extraBonus) {
      var d = Math.hypot(cx - anchor.x, cy - anchor.y);
      var distErr = d < effMin ? (effMin - d) : (d > effMax ? (d - effMax) : 0);
      var minOther = minOtherSep;
      if (otherList.length) {
        minOther = Infinity;
        for (var i = 0; i < otherList.length; i++) {
          var distO = Math.hypot(cx - otherList[i].x, cy - otherList[i].y);
          if (distO < minOther) minOther = distO;
        }
      }
      var sc = (extraBonus || 0) - distErr * 35 + Math.min(minOther, minOtherSep * 1.5) * 4;
      if (minOther >= minOtherSep) sc += 120;
      else if (otherList.length > 0 && minOther < 2.0) sc -= (2.0 - minOther) * 60;
      return sc;
    };

    var cachedOsmPathPts = Array.isArray(c.preSampledOsmPaths) ? c.preSampledOsmPaths : null;
    var getOsmPathPts = function (stepM) {
      if (!cachedOsmPathPts) cachedOsmPathPts = sampleOsmPaths(osm, stepM || 4.0);
      return cachedOsmPathPts;
    };
    // Points already sampled directly from osm.paths satisfy the <= 6 m path check by construction;
    // when no hazards, streets, barriers, or avoided stairs are present (such as bundled offline trail packs),
    // skip the redundant O(P * L) polyline rescan while still verifying isPointSafe whenever any obstacle layer exists.
    var hasObstacleLayers = Boolean(
      osm && (
        (osm.hazards && osm.hazards.length > 0) ||
        (osm.streetLines && osm.streetLines.length > 0) ||
        (osm.majorStreetLines && osm.majorStreetLines.length > 0) ||
        (osm.barrierLines && osm.barrierLines.length > 0) ||
        (osm.avoidStairs && osm.stairPaths && osm.stairPaths.length > 0)
      )
    );
    var hasCallerSafeSpots = Array.isArray(c.safeSpots) && c.safeSpots.length > 0;
    var isSampledPathPointSafe = function (x, y) {
      if (!hasObstacleLayers && !hasCallerSafeSpots && osm && osm.active && osm.mode !== 'off' && hasOsmPaths) return true;
      return isPointSafe(x, y, true);
    };
    var isPointHazardSafe = function (x, y) {
      if (typeof c.isPointHazardSafe === 'function') return c.isPointHazardSafe(x, y, true);
      if (hasOsm && typeof evaluateOsmPointSafety === 'function') {
        return evaluateOsmPointSafety(x, y, {
          osm: osm,
          useOsm: true,
          forSpawn: true,
          refPt: anchor,
          safeSpots: Array.isArray(c.safeSpots) ? c.safeSpots : null,
          requireParkOrPath: false
        });
      }
      return isPointSafe(x, y, true);
    };
    var pickSafeOsmPathFallback = function (boundCenter, boundR) {
      if (!hasOsmPaths) return null;
      var pts = getOsmPathPts(4.0);
      var bestPt = null;
      var bestSc = -Infinity;
      var minSafeD = Math.max(capR + 0.8, 3.0);
      var maxFallbackD = Math.max(effMax * 4, 240);
      for (var i = 0; i < pts.length; i++) {
        var pt = pts[i];
        var d = Math.hypot(pt.x - anchor.x, pt.y - anchor.y);
        if (d < minSafeD || d > maxFallbackD) continue;
        if (boundCenter && Number.isFinite(boundR) && Math.hypot(pt.x - boundCenter.x, pt.y - boundCenter.y) > boundR) continue;
        if (!isSampledPathPointSafe(pt.x, pt.y)) continue;
        var rel = Math.abs(relativeAngleDeg(pt.x - anchor.x, pt.y - anchor.y, playerHeading));
        var sc = scoreCandidate(pt.x, pt.y, (1 - rel / 180) * 45 + rand() * 18);
        if (sc > bestSc) { bestSc = sc; bestPt = { x: pt.x, y: pt.y }; }
      }
      return bestPt;
    };

    // 1. LINEAR / TRAIL MODE
    if (mode === 'linear') {
      var best = null;
      var bestScore = -Infinity;
      var line = Array.isArray(c.linearLine) && c.linearLine.length >= 2 ? c.linearLine : null;
      if (line) {
        var proj = closestPointOnPolyline(anchor.x, anchor.y, line);
        var totalLen = proj.totalLenM || 0;
        if (totalLen >= 8) {
          var totalSlots = Math.max(1, Number(c.maxActive) || 1);
          var slotFrac = totalSlots > 1 ? Math.min(1, otherList.length / (totalSlots - 1)) : 0.35;
          var targetSlotDist = exact ? effMin : (effMin + (effMax - effMin) * slotFrac);
          var headingDiff = Math.abs(((playerHeading - proj.segHeadingDeg + 540) % 360) - 180);
          var primaryDir = headingDiff <= 95 ? 1 : -1;
          var dMin = Math.max(capR + 0.8, effMin - Math.max(tol, 2));
          var dMax = effMax + Math.max(tol, 3);
          var dirs = [primaryDir, -primaryDir];
          for (var di = 0; di < dirs.length; di++) {
            var dir = dirs[di];
            for (var alongStep = dMin; alongStep <= dMax + 0.01; alongStep += 2.5) {
              var s = proj.alongDistM + dir * alongStep;
              if (s < 0 || s > totalLen) continue;
              var pt = pointAlongPolyline(line, s);
              if (!pt || !isPointSafe(pt.x, pt.y, true)) continue;
              if (Math.hypot(pt.x - anchor.x, pt.y - anchor.y) < capR + 0.8) continue;
              var dirBonus = dir === primaryDir ? 180 : 40;
              var staggerBonus = -Math.abs(alongStep - targetSlotDist) * 14;
              var sc = scoreCandidate(pt.x, pt.y, dirBonus + staggerBonus + (rand() * 10));
              if (sc > bestScore) { bestScore = sc; best = { x: pt.x, y: pt.y }; }
            }
            if (best) return best;
          }
          // Relax preferred spawn distance along the recorded trail before ever giving up (never spawn beyond trail endpoints)
          for (var sRelax = 0; sRelax <= totalLen + 0.01; sRelax += 2.0) {
            var rpt = pointAlongPolyline(line, Math.min(totalLen, sRelax));
            if (!rpt || !isPointSafe(rpt.x, rpt.y, true)) continue;
            var rDist = Math.hypot(rpt.x - anchor.x, rpt.y - anchor.y);
            if (rDist < capR + 0.6) continue;
            var rsc = scoreCandidate(rpt.x, rpt.y, -Math.abs(rDist - targetSlotDist) * 8 + (rand() * 10));
            if (rsc > bestScore) { bestScore = rsc; best = { x: rpt.x, y: rpt.y }; }
          }
          return best;
        }
        return null;
      }
      if (hasOsmPaths) {
        var pathPts = getOsmPathPts(3.5);
        var cones = [68, 105, 180];
        for (var ci = 0; ci < cones.length; ci++) {
          var maxCone = cones[ci];
          for (var pi = 0; pi < pathPts.length; pi++) {
            var ppt = pathPts[pi];
            var d = Math.hypot(ppt.x - anchor.x, ppt.y - anchor.y);
            if (d < Math.max(capR + 0.8, effMin - Math.max(tol, 3)) || d > effMax + Math.max(tol, 4)) continue;
            var rel = Math.abs(relativeAngleDeg(ppt.x - anchor.x, ppt.y - anchor.y, playerHeading));
            if (rel > maxCone) continue;
            if (!isSampledPathPointSafe(ppt.x, ppt.y)) continue;
            var forwardBonus = (1 - rel / 180) * 180 + (rand() * 22);
            var psc = scoreCandidate(ppt.x, ppt.y, forwardBonus);
            if (psc > bestScore) { bestScore = psc; best = { x: ppt.x, y: ppt.y }; }
          }
          if (best) return best;
        }
        var widePathPt = pickSafeOsmPathFallback(null, null);
        if (widePathPt) return widePathPt;
      }
      if (hasOsm && osm.mode === 'paths_only') return null;
      var hazardSafeFallback = null;
      var hazardSafeScore = -Infinity;
      for (var sIdx = 0; sIdx < 36; sIdx++) {
        var spreadDeg = sIdx < 24 ? 38 : 75;
        var relAng = (rand() * 2 - 1) * spreadDeg;
        var worldRad = (normalizeDeg(playerHeading + relAng) * Math.PI) / 180;
        var fd = exact ? effMin : (effMin + rand() * (effMax - effMin));
        var cx = anchor.x + Math.sin(worldRad) * fd;
        var cy = anchor.y + Math.cos(worldRad) * fd;
        if (isPointSafe(cx, cy, true)) {
          var fsc = scoreCandidate(cx, cy, (1 - Math.abs(relAng) / 90) * 140);
          if (fsc > bestScore) { bestScore = fsc; best = { x: cx, y: cy }; }
        } else if (isPointHazardSafe(cx, cy)) {
          var hsc = scoreCandidate(cx, cy, (1 - Math.abs(relAng) / 90) * 140);
          if (hsc > hazardSafeScore) { hazardSafeScore = hsc; hazardSafeFallback = { x: cx, y: cy }; }
        }
      }
      return best || hazardSafeFallback || null;
    }

    // 1b. CUSTOM WALKED BOUNDARY MODE
    var poly = Array.isArray(c.customPoly) && c.customPoly.length >= 3 ? c.customPoly : null;
    if (mode === 'custom') {
      if (!poly) return null;
      if (geom && typeof geom.validateCustomPolygon === 'function' && !geom.validateCustomPolygon(poly).valid) {
        return null;
      }
      var metrics = c.customMetrics || computePolygonMetrics(poly);
      var safeInset = metrics ? metrics.safeInsetM : 1.5;
      var polyCap = metrics && Number.isFinite(metrics.equivRadiusM) ? Math.max(capR + 1.5, metrics.equivRadiusM * 0.92) : effMax;
      var cMin = Math.min(effMin, polyCap);
      var cMax = exact ? cMin : Math.min(effMax, Math.max(cMin, polyCap));
      var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (var k = 0; k < poly.length; k++) {
        if (!poly[k] || !Number.isFinite(poly[k].x) || !Number.isFinite(poly[k].y)) return null;
        if (poly[k].x < minX) minX = poly[k].x;
        if (poly[k].x > maxX) maxX = poly[k].x;
        if (poly[k].y < minY) minY = poly[k].y;
        if (poly[k].y > maxY) maxY = poly[k].y;
      }
      var cBest = null;
      var cBestScore = -Infinity;
      var cFallback = null;
      var cFallbackScore = -Infinity;
      var considerCustomCand = function (ux, uy, extraBonus) {
        var ud = Math.hypot(ux - anchor.x, uy - anchor.y);
        var usc = scoreCandidate(ux, uy, extraBonus);
        if (ud > capR + 0.02) {
          if (usc > cBestScore) { cBestScore = usc; cBest = { x: ux, y: uy }; }
        } else if (usc > cFallbackScore) {
          cFallbackScore = usc; cFallback = { x: ux, y: uy };
        }
      };
      for (var cs = 0; cs < 64; cs++) {
        var ang = rand() * Math.PI * 2;
        var cd = exact ? cMin : (cMin + rand() * (cMax - cMin));
        var ccx = anchor.x + Math.sin(ang) * cd;
        var ccy = anchor.y + Math.cos(ang) * cd;
        if (!isInsidePolygonWithInset(ccx, ccy, poly, safeInset) || !isPointSafe(ccx, ccy, true)) continue;
        considerCustomCand(ccx, ccy, 80 + rand() * 25);
      }
      var insets = [safeInset, 0.4, 1e-6];
      for (var ii = 0; ii < insets.length; ii++) {
        if (cBest) break;
        var inset = insets[ii];
        for (var us = 0; us < 90; us++) {
          var ucx = minX + rand() * (maxX - minX);
          var ucy = minY + rand() * (maxY - minY);
          if (!isInsidePolygonWithInset(ucx, ucy, poly, inset)) continue;
          if (!isPointSafe(ucx, ucy, true)) continue;
          var ud = Math.hypot(ucx - anchor.x, ucy - anchor.y);
          if (ud < capR + 0.5 && us < 70) continue;
          considerCustomCand(ucx, ucy, rand() * 25);
        }
      }
      if (cBest) return cBest;
      if (cFallback) return cFallback;
      var safeCenterPt = (metrics && metrics.safeCenter && isInsidePolygonWithInset(metrics.safeCenter.x, metrics.safeCenter.y, poly, 1e-6))
        ? metrics.safeCenter
        : (geom && typeof geom.findSafeInteriorPoint === 'function' ? geom.findSafeInteriorPoint(poly, null) : null);
      if (safeCenterPt && isInsidePolygonWithInset(safeCenterPt.x, safeCenterPt.y, poly, 1e-6) && isPointSafe(safeCenterPt.x, safeCenterPt.y, true)) {
        return { x: safeCenterPt.x, y: safeCenterPt.y };
      }
      return null;
    }

    // 2. AREA MODE (OSM parks/walkways — free roam around current position)
    if (mode === 'area' && hasOsmArea) {
      var aBest = null;
      var aBestScore = -Infinity;
      var aPathPts = getOsmPathPts(4.0);
      for (var ap = 0; ap < aPathPts.length; ap++) {
        var apt = aPathPts[ap];
        var ad = Math.hypot(apt.x - anchor.x, apt.y - anchor.y);
        if (ad < Math.max(capR + 0.8, effMin - Math.max(tol, 3)) || ad > effMax + Math.max(tol, 4)) continue;
        if (!isSampledPathPointSafe(apt.x, apt.y)) continue;
        var arel = Math.abs(relativeAngleDeg(apt.x - anchor.x, apt.y - anchor.y, playerHeading));
        var asc = scoreCandidate(apt.x, apt.y, (1 - arel / 180) * 60 + rand() * 35);
        if (asc > aBestScore) { aBestScore = asc; aBest = { x: apt.x, y: apt.y }; }
      }
      if (osm.mode !== 'paths_only') {
        for (var as = 0; as < 48; as++) {
          var aang = rand() * Math.PI * 2;
          var adist = exact ? effMin : (effMin + rand() * (effMax - effMin));
          var acx = anchor.x + Math.sin(aang) * adist;
          var acy = anchor.y + Math.cos(aang) * adist;
          if (!isInsideOsmAreaData(acx, acy, osm) || !isPointSafe(acx, acy, true)) continue;
          var ar2 = Math.abs(relativeAngleDeg(acx - anchor.x, acy - anchor.y, playerHeading));
          var asc2 = scoreCandidate(acx, acy, (1 - ar2 / 180) * 50 + rand() * 35);
          if (asc2 > aBestScore) { aBestScore = asc2; aBest = { x: acx, y: acy }; }
        }
      }
      if (aBest) return aBest;
      var areaWidePath = pickSafeOsmPathFallback(null, null);
      if (areaWidePath) return areaWidePath;
      if (osm && osm.active && osm.mode === 'paths_only') return null;
    }

    // 3. RADIUS MODE (and graceful fallback)
    // When walking-path-only mode is selected, footpath restriction is binding: NEVER fall through to off-path spawning.
    if (osm && osm.active && osm.mode === 'paths_only') {
      if (!hasOsmPaths) return null;
      var pBest = null;
      var pBestScore = -Infinity;
      var pPts = getOsmPathPts(4.0);
      var enforceRadiusCap = mode === 'radius' && !osm.isOfflinePack && Math.hypot(anchor.x - homeCenter.x, anchor.y - homeCenter.y) <= playBound;
      for (var pp = 0; pp < pPts.length; pp++) {
        var ppt = pPts[pp];
        var pd = Math.hypot(ppt.x - anchor.x, ppt.y - anchor.y);
        if (pd < Math.max(capR + 0.8, effMin - Math.max(tol, 3)) || pd > effMax + Math.max(tol, 4)) continue;
        if (enforceRadiusCap && Math.hypot(ppt.x - homeCenter.x, ppt.y - homeCenter.y) > playBound) continue;
        if (!isSampledPathPointSafe(ppt.x, ppt.y)) continue;
        var pRel = Math.abs(relativeAngleDeg(ppt.x - anchor.x, ppt.y - anchor.y, playerHeading));
        var pSc = scoreCandidate(ppt.x, ppt.y, (1 - pRel / 180) * 55 + rand() * 35);
        if (pSc > pBestScore) { pBestScore = pSc; pBest = { x: ppt.x, y: ppt.y }; }
      }
      if (pBest) return pBest;
      var safeTrailPt = enforceRadiusCap
        ? pickSafeOsmPathFallback(homeCenter, playBound)
        : pickSafeOsmPathFallback(null, null);
      return safeTrailPt || null;
    }

    var rBest = null;
    var rBestScore = -Infinity;
    var rFallback = null;
    var rFallbackScore = -Infinity;
    var rHazardSafe = null;
    var rHazardSafeScore = -Infinity;
    var rHazardFallback = null;
    var rHazardFallbackScore = -Infinity;
    var baseAng = typeof c.sectorCenterDeg === 'number' ? c.sectorCenterDeg : rand() * 360;
    var sectorSpan = typeof c.sectorSpanDeg === 'number' ? c.sectorSpanDeg : 360;
    for (var rs = 0; rs < 48; rs++) {
      var angDeg = rs < 30 ? (baseAng + (rand() - 0.5) * sectorSpan) : (rand() * 360);
      var angRad = (angDeg * Math.PI) / 180;
      var rd = exact ? effMin : (effMin + rand() * (effMax - effMin));
      var rcx = anchor.x + Math.sin(angRad) * rd;
      var rcy = anchor.y + Math.cos(angRad) * rd;
      if (enforceHomeCircle) {
        var fromHome = Math.hypot(rcx - homeCenter.x, rcy - homeCenter.y);
        if (fromHome > playBound) {
          if (rs < 36) continue;
          // Distribute clamped circle-rim candidates around the full circle when anchor sits outside playBound
          var rimAng = (otherList.length > 0 || rs >= 40) ? (rand() * Math.PI * 2) : Math.atan2(rcx - homeCenter.x, rcy - homeCenter.y);
          var rimFrac = rs >= 42 ? (0.45 + rand() * 0.55) : 1.0;
          rcx = homeCenter.x + Math.sin(rimAng) * playBound * rimFrac;
          rcy = homeCenter.y + Math.cos(rimAng) * playBound * rimFrac;
        }
      }
      var rPlayerDist = Math.hypot(rcx - anchor.x, rcy - anchor.y);
      if (isPointSafe(rcx, rcy, true)) {
        var rsc = scoreCandidate(rcx, rcy, rand() * 20);
        if (rPlayerDist > capR + 0.02) {
          if (rsc > rBestScore) { rBestScore = rsc; rBest = { x: rcx, y: rcy }; }
        } else if (rsc > rFallbackScore) {
          rFallbackScore = rsc; rFallback = { x: rcx, y: rcy };
        }
      } else if (isPointHazardSafe(rcx, rcy)) {
        var rhsc = scoreCandidate(rcx, rcy, rand() * 20);
        if (rPlayerDist > capR + 0.02) {
          if (rhsc > rHazardSafeScore) { rHazardSafeScore = rhsc; rHazardSafe = { x: rcx, y: rcy }; }
        } else if (rhsc > rHazardFallbackScore) {
          rHazardFallbackScore = rhsc; rHazardFallback = { x: rcx, y: rcy };
        }
      }
    }
    if (rBest) return rBest;
    if (hasOsmPaths) {
      var capRadiusFallback = mode === 'radius' && !osm.isOfflinePack && Math.hypot(anchor.x - homeCenter.x, anchor.y - homeCenter.y) <= playBound;
      var anySafeOsmPath = capRadiusFallback
        ? pickSafeOsmPathFallback(homeCenter, playBound)
        : pickSafeOsmPathFallback(null, null);
      if (anySafeOsmPath) return anySafeOsmPath;
    }
    return rFallback || rHazardSafe || rHazardFallback || null;
  }

  function computeSpreadPositions(count, center, protocol, ctx) {
    var c = ctx || {};
    var rand = typeof c.rand === 'function' ? c.rand : Math.random;
    var isPointSafe = typeof c.isPointSafe === 'function' ? c.isPointSafe : function () { return true; };
    var safeSpots = Array.isArray(c.safeSpots) ? c.safeSpots : [];
    var hasSafeSpots = safeSpots.length > 0;
    var minFromCenter = protocol.minFromCenter;
    var maxFromCenter = protocol.maxFromCenter;
    var minCreatureSep = protocol.minCreatureSep;
    var n = Math.max(0, Math.floor(Number(count) || 0));
    var sectors = [];
    for (var si = 0; si < n; si++) sectors.push(si);
    sectors.sort(function () { return rand() - 0.5; });
    var baseRotation = rand() * (360 / Math.max(1, n));
    var placed = [];

    if (!c.isIndoor && !hasSafeSpots) {
      var anchor = c.playerPos || center;
      var sectorSpan = 360 / Math.max(1, n);
      var preSampledOsmPaths = (c.osm && c.osm.active && c.osm.mode !== 'off' && Array.isArray(c.osm.paths) && c.osm.paths.length > 0)
        ? sampleOsmPaths(c.osm, 4.0)
        : null;
      for (var oi = 0; oi < n; oi++) {
        var sectorCenterDeg = baseRotation + sectors[oi] * sectorSpan;
        var candPos = pickOutdoorPosition(anchor, placed, Object.assign({}, c, {
          sectorCenterDeg: sectorCenterDeg,
          sectorSpanDeg: sectorSpan * 0.85,
          preSampledOsmPaths: preSampledOsmPaths
        }));
        if (candPos && Number.isFinite(candPos.x) && Number.isFinite(candPos.y)) {
          placed.push(candPos);
        }
      }
      return placed;
    }

    var sampleInSafeSpot = function () {
      var sp = safeSpots[Math.floor(rand() * safeSpots.length)];
      var ang = rand() * Math.PI * 2;
      var r = Math.sqrt(rand()) * sp.radius;
      return { x: sp.x + Math.sin(ang) * r, y: sp.y + Math.cos(ang) * r };
    };

    var room = normalizeRoom(c.indoorRoom);
    var playerPos = (c.playerPos && Number.isFinite(c.playerPos.x) && Number.isFinite(c.playerPos.y)) ? c.playerPos : center;
    var capR = Number.isFinite(c.captureRadiusM) ? c.captureRadiusM : 1.3;
    var minOutsidePlayerDist = capR + 0.02;
    var indoorMaxR = (c.isIndoor && Number.isFinite(protocol.radiusM))
      ? Math.min(maxFromCenter, Math.max(0.25, protocol.radiusM * 0.90))
      : maxFromCenter;
    var effectiveMaxFromCenter = c.isIndoor ? indoorMaxR : maxFromCenter;
    var effectiveMinFromCenter = c.isIndoor ? Math.min(minFromCenter, effectiveMaxFromCenter * 0.88) : minFromCenter;
    var insideIndoorBound = function (x, y) {
      if (room) {
        var bhw = indoorRectHalfBound(room.halfW, 0.90);
        var bhl = indoorRectHalfBound(room.halfL, 0.90);
        return Math.abs(x - center.x) <= bhw + 1e-6 &&
          Math.abs(y - center.y) <= bhl + 1e-6;
      }
      if (c.isIndoor) {
        return Math.hypot(x - center.x, y - center.y) <= effectiveMaxFromCenter + 1e-6;
      }
      return true;
    };
    var isValidPlacedPoint = function (x, y) {
      if (!isPointSafe(x, y, true)) return false;
      if (!insideIndoorBound(x, y)) return false;
      if (hasSafeSpots && !isPointInSafeSpots(x, y, safeSpots)) return false;
      return true;
    };
    var buildDeterministicIndoorCandidates = function () {
      var list = [];
      if (hasSafeSpots) {
        for (var si = 0; si < safeSpots.length; si++) {
          var sp = safeSpots[si];
          if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.y) || !Number.isFinite(sp.radius) || sp.radius <= 0) continue;
          list.push({ x: sp.x, y: sp.y });
          for (var fracIdx = 0; fracIdx < 2; fracIdx++) {
            var rf = fracIdx === 0 ? 0.95 : 0.65;
            for (var deg = 0; deg < 360; deg += 30) {
              var dr = (deg * Math.PI) / 180;
              list.push({ x: sp.x + Math.sin(dr) * sp.radius * rf, y: sp.y + Math.cos(dr) * sp.radius * rf });
            }
          }
        }
        return list;
      }
      if (room) {
        var dhw = indoorRectHalfBound(room.halfW, 0.90);
        var dhl = indoorRectHalfBound(room.halfL, 0.90);
        for (var sx = -1; sx <= 1; sx += 1) {
          for (var sy = -1; sy <= 1; sy += 1) {
            if (sx === 0 && sy === 0) continue;
            list.push({ x: center.x + sx * dhw, y: center.y + sy * dhl });
          }
        }
        return list;
      }
      if (c.isIndoor) {
        for (var cdeg = 0; cdeg < 360; cdeg += 30) {
          var cr = (cdeg * Math.PI) / 180;
          list.push({ x: center.x + Math.sin(cr) * effectiveMaxFromCenter, y: center.y + Math.cos(cr) * effectiveMaxFromCenter });
        }
      }
      return list;
    };
    var detIndoorCandidates = null;
    var scoreIndoorPeer = function (cand, curBestPt, curBestScore) {
      if (placed.length === 0) {
        var dp = Math.hypot(cand.x - playerPos.x, cand.y - playerPos.y);
        if (dp > curBestScore) return { pt: cand, score: dp };
        return { pt: curBestPt, score: curBestScore };
      }
      var minNeighborDist = Infinity;
      for (var pi = 0; pi < placed.length; pi++) {
        var nd = Math.hypot(cand.x - placed[pi].x, cand.y - placed[pi].y);
        if (nd < minNeighborDist) minNeighborDist = nd;
      }
      if (minNeighborDist > curBestScore) return { pt: cand, score: minNeighborDist };
      return { pt: curBestPt, score: curBestScore };
    };

    for (var i = 0; i < n; i++) {
      var sectorIdx = sectors[i];
      var sSpan = 360 / Math.max(1, n);
      var bestPt = null;
      var bestScore = -1;
      var fallbackPt = null;
      var fallbackScore = -1;
      var attempts = 44;
      for (var s = 0; s < attempts; s++) {
        var cand;
        if (hasSafeSpots) {
          cand = sampleInSafeSpot();
          if (!insideIndoorBound(cand.x, cand.y)) continue;
        } else if (room) {
          var fracBound = s >= attempts - 10 ? 0.90 : 0.84;
          var hw = indoorRectHalfBound(room.halfW, fracBound);
          var hl = indoorRectHalfBound(room.halfL, fracBound);
          cand = {
            x: center.x + (rand() * 2 - 1) * hw,
            y: center.y + (rand() * 2 - 1) * hl
          };
        } else {
          var jitter = (rand() - 0.5) * sSpan * 0.72;
          var angRad = ((baseRotation + sectorIdx * sSpan + jitter) * Math.PI) / 180;
          var rFrac = (i + 0.25 + rand() * 0.65) / n;
          var dist = effectiveMinFromCenter + (effectiveMaxFromCenter - effectiveMinFromCenter) * Math.min(1, Math.max(0, rFrac));
          cand = { x: center.x + Math.sin(angRad) * dist, y: center.y + Math.cos(angRad) * dist };
        }
        if (!isValidPlacedPoint(cand.x, cand.y)) continue;
        var pDist = Math.hypot(cand.x - playerPos.x, cand.y - playerPos.y);
        if (!c.isIndoor || pDist > minOutsidePlayerDist) {
          var nextBest = scoreIndoorPeer(cand, bestPt, bestScore);
          bestPt = nextBest.pt;
          bestScore = nextBest.score;
          if (placed.length === 0 && bestScore > minOutsidePlayerDist + 0.2) break;
        } else {
          var nextFb = scoreIndoorPeer(cand, fallbackPt, fallbackScore);
          fallbackPt = nextFb.pt;
          fallbackScore = nextFb.score;
        }
      }

      if (c.isIndoor && !bestPt) {
        if (!detIndoorCandidates) detIndoorCandidates = buildDeterministicIndoorCandidates();
        for (var dci = 0; dci < detIndoorCandidates.length; dci++) {
          var dc = detIndoorCandidates[dci];
          if (!isValidPlacedPoint(dc.x, dc.y)) continue;
          var dcDist = Math.hypot(dc.x - playerPos.x, dc.y - playerPos.y);
          if (dcDist > minOutsidePlayerDist) {
            var db = scoreIndoorPeer(dc, bestPt, bestScore);
            bestPt = db.pt;
            bestScore = db.score;
          } else {
            var df = scoreIndoorPeer(dc, fallbackPt, fallbackScore);
            fallbackPt = df.pt;
            fallbackScore = df.score;
          }
        }
      }

      if (!bestPt && fallbackPt) bestPt = fallbackPt;
      if (!bestPt && !c.isIndoor && !hasSafeSpots && c.osm && c.osm.active && c.osm.mode !== 'off' && c.osm.paths && c.osm.paths.length > 0) {
        var path = c.osm.paths[i % c.osm.paths.length];
        var pt = path[Math.floor(rand() * path.length)];
        if (pt && isValidPlacedPoint(pt.x, pt.y)) bestPt = { x: pt.x, y: pt.y };
      }
      if (bestPt) placed.push(bestPt);
    }

    var respectsPlayerClearance = function (oldPt, nx, ny) {
      if (!c.isIndoor) return true;
      var oldD = Math.hypot(oldPt.x - playerPos.x, oldPt.y - playerPos.y);
      if (oldD <= minOutsidePlayerDist) return true;
      return Math.hypot(nx - playerPos.x, ny - playerPos.y) > minOutsidePlayerDist;
    };

    for (var iter = 0; iter < 16; iter++) {
      for (var a = 0; a < placed.length; a++) {
        for (var b = a + 1; b < placed.length; b++) {
          var dx = placed[b].x - placed[a].x;
          var dy = placed[b].y - placed[a].y;
          var distAB = Math.hypot(dx, dy);
          if (distAB < minCreatureSep) {
            var push = (minCreatureSep - distAB) * 0.5;
            var nx = distAB > 1e-6 ? dx / distAB : Math.cos(a + b);
            var ny = distAB > 1e-6 ? dy / distAB : Math.sin(a + b);
            var p1x = placed[a].x - nx * push;
            var p1y = placed[a].y - ny * push;
            var p2x = placed[b].x + nx * push;
            var p2y = placed[b].y + ny * push;
            if (isValidPlacedPoint(p1x, p1y) && respectsPlayerClearance(placed[a], p1x, p1y)) { placed[a].x = p1x; placed[a].y = p1y; }
            if (isValidPlacedPoint(p2x, p2y) && respectsPlayerClearance(placed[b], p2x, p2y)) { placed[b].x = p2x; placed[b].y = p2y; }
          }
        }
      }
      if (room || !hasSafeSpots) {
        for (var ci = 0; ci < placed.length; ci++) {
          var clamped;
          if (room) {
            var chw = indoorRectHalfBound(room.halfW, 0.90);
            var chl = indoorRectHalfBound(room.halfL, 0.90);
            clamped = {
              x: Math.max(center.x - chw, Math.min(center.x + chw, placed[ci].x)),
              y: Math.max(center.y - chl, Math.min(center.y + chl, placed[ci].y))
            };
          } else {
            clamped = clampToRing(placed[ci], center, effectiveMinFromCenter, effectiveMaxFromCenter, rand);
          }
          if (isValidPlacedPoint(clamped.x, clamped.y) && respectsPlayerClearance(placed[ci], clamped.x, clamped.y)) placed[ci] = clamped;
        }
      }
    }
    return placed;
  }

  function pickScurryPosition(others, protocol, ctx) {
    var c = ctx || {};
    var rand = typeof c.rand === 'function' ? c.rand : Math.random;
    var isPointSafe = typeof c.isPointSafe === 'function' ? c.isPointSafe : function () { return true; };
    var safeSpots = Array.isArray(c.safeSpots) ? c.safeSpots : [];
    var hasSafeSpots = safeSpots.length > 0;
    var otherList = Array.isArray(others) ? others : [];
    var playerPos = c.playerPos || { x: 0, y: 0 };
    var homeCenter = c.homeCenter || { x: 0, y: 0 };

    if (!c.isIndoor && !hasSafeSpots) {
      return pickOutdoorPosition({ x: playerPos.x, y: playerPos.y }, otherList, c);
    }

    var minFromCenter = protocol.minFromCenter;
    var maxFromCenter = protocol.maxFromCenter;
    var minCreatureSep = protocol.minCreatureSep;
    var activeR = Number.isFinite(c.activeRadiusM) ? c.activeRadiusM : protocol.radiusM;
    var capR = Number.isFinite(c.captureRadiusM) ? c.captureRadiusM : 1.3;
    var minPlayerSep = Math.max(capR + 0.6, activeR * 0.35);
    var room = normalizeRoom(c.indoorRoom);
    var indoorMaxR = (c.isIndoor && Number.isFinite(activeR))
      ? Math.min(maxFromCenter, Math.max(0.25, activeR * 0.90))
      : maxFromCenter;
    var effectiveMaxFromCenter = c.isIndoor ? indoorMaxR : maxFromCenter;
    var effectiveMinFromCenter = c.isIndoor ? Math.min(minFromCenter, effectiveMaxFromCenter * 0.88) : minFromCenter;

    var insideIndoorBound = function (x, y) {
      if (room) {
        var bhw = indoorRectHalfBound(room.halfW, 0.90);
        var bhl = indoorRectHalfBound(room.halfL, 0.90);
        return Math.abs(x - homeCenter.x) <= bhw + 1e-6 &&
          Math.abs(y - homeCenter.y) <= bhl + 1e-6;
      }
      if (c.isIndoor) {
        return Math.hypot(x - homeCenter.x, y - homeCenter.y) <= effectiveMaxFromCenter + 1e-6;
      }
      return true;
    };

    var bestPos = null;
    var bestScore = -Infinity;
    var bestFallback = null;
    var bestFallbackScore = -Infinity;
    var minOutsidePlayerDist = capR + 0.02;

    var considerScurry = function (cx, cy) {
      if (!isPointSafe(cx, cy, true) || !insideIndoorBound(cx, cy)) return;
      if (hasSafeSpots && !isPointInSafeSpots(cx, cy, safeSpots)) return;
      var playerDist = Math.hypot(cx - playerPos.x, cy - playerPos.y);
      var minOtherDist = maxFromCenter;
      if (otherList.length) {
        minOtherDist = Infinity;
        for (var i = 0; i < otherList.length; i++) {
          var od = Math.hypot(cx - otherList[i].x, cy - otherList[i].y);
          if (od < minOtherDist) minOtherDist = od;
        }
      }
      var score = Math.min(playerDist, minOtherDist);
      if (playerDist >= minPlayerSep && minOtherDist >= minCreatureSep * 0.75) {
        score += 1000;
      } else if (playerDist >= minPlayerSep) {
        score += 400;
      }
      if (playerDist > minOutsidePlayerDist) {
        if (score > bestScore) { bestScore = score; bestPos = { x: cx, y: cy }; }
      } else if (score > bestFallbackScore) {
        bestFallbackScore = score; bestFallback = { x: cx, y: cy };
      }
    };

    for (var s = 0; s < 48; s++) {
      var cx, cy;
      if (hasSafeSpots) {
        var sp = safeSpots[Math.floor(rand() * safeSpots.length)];
        var sang = rand() * Math.PI * 2;
        var sr = Math.sqrt(rand()) * sp.radius;
        cx = sp.x + Math.sin(sang) * sr;
        cy = sp.y + Math.cos(sang) * sr;
        if (!insideIndoorBound(cx, cy)) continue;
      } else if (room) {
        var hw = indoorRectHalfBound(room.halfW, s >= 38 ? 0.90 : 0.84);
        var hl = indoorRectHalfBound(room.halfL, s >= 38 ? 0.90 : 0.84);
        cx = homeCenter.x + (rand() * 2 - 1) * hw;
        cy = homeCenter.y + (rand() * 2 - 1) * hl;
      } else {
        var ang = rand() * Math.PI * 2;
        var dist = effectiveMinFromCenter + rand() * (effectiveMaxFromCenter - effectiveMinFromCenter);
        cx = homeCenter.x + Math.sin(ang) * dist;
        cy = homeCenter.y + Math.cos(ang) * dist;
      }
      considerScurry(cx, cy);
    }

    if (c.isIndoor && !bestPos) {
      if (hasSafeSpots) {
        for (var si = 0; si < safeSpots.length; si++) {
          var spt = safeSpots[si];
          if (!spt || !Number.isFinite(spt.x) || !Number.isFinite(spt.y) || !Number.isFinite(spt.radius) || spt.radius <= 0) continue;
          considerScurry(spt.x, spt.y);
          for (var deg = 0; deg < 360; deg += 30) {
            var rad = (deg * Math.PI) / 180;
            considerScurry(spt.x + Math.sin(rad) * spt.radius * 0.95, spt.y + Math.cos(rad) * spt.radius * 0.95);
          }
        }
      } else if (room) {
        var dhw = indoorRectHalfBound(room.halfW, 0.90);
        var dhl = indoorRectHalfBound(room.halfL, 0.90);
        for (var sx = -1; sx <= 1; sx += 1) {
          for (var sy = -1; sy <= 1; sy += 1) {
            if (sx === 0 && sy === 0) continue;
            considerScurry(homeCenter.x + sx * dhw, homeCenter.y + sy * dhl);
          }
        }
      } else {
        for (var cdeg = 0; cdeg < 360; cdeg += 30) {
          var crad = (cdeg * Math.PI) / 180;
          considerScurry(homeCenter.x + Math.sin(crad) * effectiveMaxFromCenter, homeCenter.y + Math.cos(crad) * effectiveMaxFromCenter);
        }
      }
    }
    return bestPos || bestFallback;
  }

  function stepTargetsWandering(activeTargets, params) {
    if (!Array.isArray(activeTargets) || !activeTargets.length) return;
    var p = params || {};
    var dtSec = Number.isFinite(p.dtSec) ? p.dtSec : 0.065;
    var wanderSpeed = Number.isFinite(p.wanderSpeed) ? p.wanderSpeed : 0;
    if (wanderSpeed <= 0) return;

    var rand = typeof p.rand === 'function' ? p.rand : Math.random;
    var isPointSafe = typeof p.isPointSafe === 'function' ? p.isPointSafe : function () { return true; };
    var repelRadius = Number.isFinite(p.repelRadius) ? p.repelRadius : 3.0;
    var maxParkR = Number.isFinite(p.maxParkR) ? p.maxParkR : 20;
    var homeCenter = p.homeCenter || { x: 0, y: 0 };
    var room = normalizeRoom(p.indoorRoom);
    var customPoly = Array.isArray(p.customPoly) && p.customPoly.length >= 3 ? p.customPoly : null;
    var linearLine = Array.isArray(p.linearLine) && p.linearLine.length >= 2 ? p.linearLine : null;
    var useRoomBound = Boolean(room);
    var useCustomBound = Boolean(p.useCustomBound && customPoly);
    var useLinearBound = Boolean(p.useLinearBound && linearLine);
    var useCircleBound = Boolean(p.useCircleBound);

    var safeSpots = Array.isArray(p.safeSpots) && p.safeSpots.length ? p.safeSpots : null;
    var isExplicitOutdoor = p.isIndoor === false;
    var isIndoorMode = typeof p.isIndoor === 'boolean' ? p.isIndoor : Boolean(useRoomBound || safeSpots);
    var osmObj = (p.osm && typeof p.osm === 'object' && p.osm.active !== false && p.osm.mode !== 'off') ? p.osm : null;
    var osmActive = Boolean(p.osmActive || osmObj);
    var strictPermittedCheck = isIndoorMode || Boolean(safeSpots) || osmActive || (!isExplicitOutdoor && !useCustomBound && !useLinearBound);
    var checkInsideIndoorModeBounds = function (x, y) {
      if (useRoomBound) {
        var bhw = indoorRectHalfBound(room.halfW, 0.86);
        var bhl = indoorRectHalfBound(room.halfL, 0.86);
        return isInsideRectBounds(x, y, homeCenter, bhw, bhl, 0);
      }
      if (useCircleBound && !useCustomBound && !useLinearBound) {
        return Math.hypot(x - homeCenter.x, y - homeCenter.y) <= maxParkR + 1e-6;
      }
      return true;
    };
    var isIndoorCandidatePermitted = function (x, y) {
      return checkInsideIndoorModeBounds(x, y) && isPointSafe(x, y, false) && (!safeSpots || isPointInSafeSpots(x, y, safeSpots));
    };
    var clampToIndoorModeBounds = function (x, y) {
      if (useRoomBound) {
        var bhw = indoorRectHalfBound(room.halfW, 0.86);
        var bhl = indoorRectHalfBound(room.halfL, 0.86);
        return {
          x: Math.max(homeCenter.x - bhw, Math.min(homeCenter.x + bhw, x)),
          y: Math.max(homeCenter.y - bhl, Math.min(homeCenter.y + bhl, y))
        };
      }
      if (useCircleBound && !useCustomBound && !useLinearBound) {
        var d = Math.hypot(x - homeCenter.x, y - homeCenter.y);
        if (d > maxParkR && d > 1e-6) {
          var sc = maxParkR / d;
          return { x: homeCenter.x + (x - homeCenter.x) * sc, y: homeCenter.y + (y - homeCenter.y) * sc };
        }
      }
      return { x: x, y: y };
    };
    var recoverInvalidIndoorTarget = function (tg) {
      if (safeSpots) {
        var ordered = safeSpots.slice().sort(function (a, b) {
          return Math.hypot(tg.x - a.x, tg.y - a.y) - Math.hypot(tg.x - b.x, tg.y - b.y);
        });
        for (var si = 0; si < ordered.length; si++) {
          var sp = ordered[si];
          var dx = tg.x - sp.x;
          var dy = tg.y - sp.y;
          var d = Math.hypot(dx, dy);
          var ux = d > 1e-6 ? dx / d : 0;
          var uy = d > 1e-6 ? dy / d : 0;
          var fracs = [0.85, 0.5, 0];
          for (var fi = 0; fi < fracs.length; fi++) {
            var rx = sp.x + ux * sp.radius * fracs[fi];
            var ry = sp.y + uy * sp.radius * fracs[fi];
            var cl = clampToIndoorModeBounds(rx, ry);
            if (isIndoorCandidatePermitted(cl.x, cl.y)) {
              return cl;
            }
          }
        }
      } else {
        for (var stepIdx = 1; stepIdx <= 10; stepIdx++) {
          var frac = stepIdx / 10;
          var rx = tg.x + (homeCenter.x - tg.x) * frac;
          var ry = tg.y + (homeCenter.y - tg.y) * frac;
          var cl = clampToIndoorModeBounds(rx, ry);
          if (isIndoorCandidatePermitted(cl.x, cl.y)) {
            return cl;
          }
        }
      }
      return null;
    };

    for (var i = 0; i < activeTargets.length; i++) {
      var tg = activeTargets[i];
      if (isIndoorMode && !isIndoorCandidatePermitted(tg.x, tg.y)) {
        var recovered = recoverInvalidIndoorTarget(tg);
        if (recovered) {
          tg.x = recovered.x;
          tg.y = recovered.y;
          tg._lastSafeX = recovered.x;
          tg._lastSafeY = recovered.y;
          tg.moveAngle = Math.atan2(homeCenter.x - recovered.x, homeCenter.y - recovered.y);
        } else {
          tg._lastSafeX = NaN;
          tg._lastSafeY = NaN;
        }
        continue;
      }
      if (typeof tg.moveAngle !== 'number') tg.moveAngle = rand() * Math.PI * 2;
      tg.moveAngle += (rand() - 0.5) * 0.35 * dtSec * 4;

      var repX = 0;
      var repY = 0;
      for (var j = 0; j < activeTargets.length; j++) {
        if (i === j) continue;
        var other = activeTargets[j];
        var ndx = tg.x - other.x;
        var ndy = tg.y - other.y;
        var ndist = Math.hypot(ndx, ndy);
        if (ndist > 1e-4 && ndist < repelRadius) {
          var weight = (repelRadius - ndist) / repelRadius;
          repX += (ndx / ndist) * weight;
          repY += (ndy / ndist) * weight;
        }
      }
      if (repX !== 0 || repY !== 0) {
        var awayAngle = Math.atan2(repX, repY);
        var diff = awayAngle - tg.moveAngle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        tg.moveAngle += diff * Math.min(1, 3.0 * dtSec);
      }

      if (useCircleBound && !useRoomBound && !useCustomBound && !useLinearBound) {
        var distFromOrigin = Math.hypot(tg.x - homeCenter.x, tg.y - homeCenter.y);
        if (distFromOrigin > maxParkR) {
          var angleToCenter = Math.atan2(homeCenter.x - tg.x, homeCenter.y - tg.y);
          tg.moveAngle = angleToCenter + (rand() - 0.5) * 0.4;
        }
      }

      var nx = tg.x + Math.sin(tg.moveAngle) * wanderSpeed * dtSec;
      var ny = tg.y + Math.cos(tg.moveAngle) * wanderSpeed * dtSec;

      var insideModeBounds = true;
      if (useRoomBound) {
        var hw = indoorRectHalfBound(room.halfW, 0.86);
        var hl = indoorRectHalfBound(room.halfL, 0.86);
        if (!isInsideRectBounds(nx, ny, homeCenter, hw, hl, 0)) {
          insideModeBounds = false;
          tg.moveAngle = Math.atan2(homeCenter.x - tg.x, homeCenter.y - tg.y) + (rand() - 0.5) * 0.5;
        }
      } else if (useCustomBound) {
        var curIn = pointInPolygon(tg.x, tg.y, customPoly);
        var nextIn = pointInPolygon(nx, ny, customPoly);
        var crossesPolyEdge = geom && typeof geom.segmentIntersectsPolygon === 'function'
          ? geom.segmentIntersectsPolygon(tg.x, tg.y, nx, ny, customPoly)
          : false;
        if ((!nextIn || crossesPolyEdge) && (curIn || Math.hypot(nx - homeCenter.x, ny - homeCenter.y) >= Math.hypot(tg.x - homeCenter.x, tg.y - homeCenter.y))) {
          insideModeBounds = false;
          tg.moveAngle = Math.atan2(homeCenter.x - tg.x, homeCenter.y - tg.y) + (rand() - 0.5) * 0.5;
        }
      } else if (useLinearBound) {
        var curProj = closestPointOnPolyline(tg.x, tg.y, linearLine);
        var nextProj = closestPointOnPolyline(nx, ny, linearLine);
        var pastStart = nextProj.alongDistM <= 1e-4 && linearLine.length >= 2 &&
          ((nx - linearLine[0].x) * (linearLine[1].x - linearLine[0].x) + (ny - linearLine[0].y) * (linearLine[1].y - linearLine[0].y)) < 0;
        var lastIdx = linearLine.length - 1;
        var pastEnd = nextProj.alongDistM >= (nextProj.totalLenM - 1e-4) && linearLine.length >= 2 &&
          ((nx - linearLine[lastIdx].x) * (linearLine[lastIdx].x - linearLine[lastIdx - 1].x) + (ny - linearLine[lastIdx].y) * (linearLine[lastIdx].y - linearLine[lastIdx - 1].y)) > 0;
        if (pastStart || pastEnd || (nextProj.dist > 2.0 && nextProj.dist >= curProj.dist)) {
          insideModeBounds = false;
          if (pastStart || pastEnd) {
            var midPt = pointAlongPolyline(linearLine, nextProj.totalLenM * 0.5) || curProj;
            tg.moveAngle = Math.atan2(midPt.x - tg.x, midPt.y - tg.y) + (rand() - 0.5) * 0.4;
          } else {
            tg.moveAngle = Math.atan2(curProj.x - tg.x, curProj.y - tg.y) + (rand() - 0.5) * 0.5;
          }
        }
      } else if (useCircleBound) {
        var curD = Math.hypot(tg.x - homeCenter.x, tg.y - homeCenter.y);
        var nextD = Math.hypot(nx - homeCenter.x, ny - homeCenter.y);
        if (nextD > maxParkR && nextD >= curD) {
          insideModeBounds = false;
          tg.moveAngle = Math.atan2(homeCenter.x - tg.x, homeCenter.y - tg.y) + (rand() - 0.5) * 0.4;
        }
      }

      var needSafeCheck = strictPermittedCheck
        || !Number.isFinite(tg._lastSafeX) || !Number.isFinite(tg._lastSafeY)
        || Math.hypot(nx - tg._lastSafeX, ny - tg._lastSafeY) >= 0.35;
      var moveAllowed = insideModeBounds;
      var angleAdjusted = false;
      if (insideModeBounds && needSafeCheck) {
        var nextSafe = true;
        var checkedOsmViaSegment = false;
        if (geom && typeof geom.evaluateMovementSegmentSafety === 'function' && osmObj) {
          nextSafe = geom.evaluateMovementSegmentSafety(tg.x, tg.y, nx, ny, {
            osm: osmObj,
            useOsm: true,
            // Custom polygon entry/crossing was already verified above at lines 974-979.
            customPoly: null,
            safeSpots: safeSpots,
            requireParkOrPath: true
          });
          checkedOsmViaSegment = true;
        }
        if (nextSafe && !checkedOsmViaSegment) {
          if (osmActive && !osmObj) {
            // Opaque isPointSafe callback with osmActive=true: check sub-segments at <=0.01m spacing to catch narrow strips
            var segLen = Math.hypot(nx - tg.x, ny - tg.y);
            var subSteps = Math.max(1, Math.min(100, Math.ceil(segLen / 0.01)));
            for (var ss = 1; ss <= subSteps; ss++) {
              var tf = ss / subSteps;
              if (!isPointSafe(tg.x + (nx - tg.x) * tf, tg.y + (ny - tg.y) * tf, false)) {
                nextSafe = false;
                break;
              }
            }
          } else {
            nextSafe = isPointSafe(nx, ny, false);
          }
          if (nextSafe && safeSpots && !isPointInSafeSpots(nx, ny, safeSpots)) nextSafe = false;
        }
        if (nextSafe) {
          tg._lastSafeX = nx;
          tg._lastSafeY = ny;
        } else if (!strictPermittedCheck && !isPointSafe(tg.x, tg.y, false)) {
          // Outdoor target already stepped across a hazard edge during a cached move: revert to last known safe position
          // if valid (or block further penetration and steer back toward homeCenter), and never cache invalid coords.
          var prevSafeX = tg._lastSafeX;
          var prevSafeY = tg._lastSafeY;
          tg._lastSafeX = NaN;
          tg._lastSafeY = NaN;
          if (Number.isFinite(prevSafeX) && Number.isFinite(prevSafeY) && isPointSafe(prevSafeX, prevSafeY, false)) {
            tg.x = prevSafeX;
            tg.y = prevSafeY;
            tg._lastSafeX = prevSafeX;
            tg._lastSafeY = prevSafeY;
            tg.moveAngle += Math.PI + (rand() - 0.5) * 0.4;
          } else {
            tg.moveAngle = Math.atan2(homeCenter.x - tg.x, homeCenter.y - tg.y) + (rand() - 0.5) * 0.4;
          }
          angleAdjusted = true;
          moveAllowed = false;
        } else {
          moveAllowed = false;
          if (safeSpots) {
            var nearestSp = safeSpots[0];
            var nearestD = Infinity;
            for (var spi = 0; spi < safeSpots.length; spi++) {
              var spDist = Math.hypot(tg.x - safeSpots[spi].x, tg.y - safeSpots[spi].y);
              if (spDist < nearestD) { nearestD = spDist; nearestSp = safeSpots[spi]; }
            }
            if (nearestSp) {
              tg.moveAngle = Math.atan2(nearestSp.x - tg.x, nearestSp.y - tg.y) + (rand() - 0.5) * 0.4;
              angleAdjusted = true;
            }
          }
        }
      }
      if (moveAllowed) {
        tg.x = nx;
        tg.y = ny;
      } else if (insideModeBounds && !angleAdjusted) {
        tg.moveAngle += Math.PI * 0.75 + (rand() - 0.5) * 0.6;
      }
    }
  }

  function evaluateBehindPlayerHop(tg, params) {
    var p = params || {};
    var isPassedBehind = Boolean(p.enabled) && p.dist > p.linearPassDist && Math.abs(p.relDeg) > 125;
    if (!isPassedBehind) {
      tg.behindSinceAt = 0;
      return false;
    }
    var nowMs = Number.isFinite(p.nowMs) ? p.nowMs : 0;
    var cooldownMs = Number.isFinite(p.cooldownMs) ? p.cooldownMs : 5000;
    if (tg.lastHopAt && nowMs - tg.lastHopAt < cooldownMs) {
      return false;
    }
    if (!tg.behindSinceAt) tg.behindSinceAt = nowMs;
    if (p.dist > p.linearPassDist + 15 || nowMs - tg.behindSinceAt >= 2000) {
      tg.behindSinceAt = 0;
      tg.lastHopAt = nowMs;
      return true;
    }
    return false;
  }

  function computeDynamicCallInterval(baseIntervalMs, distM, audioRangeM, isIndoor) {
    var safeDist = Number.isFinite(distM) ? Math.max(0, distM) : 0;
    var safeRange = Number.isFinite(audioRangeM) ? Math.max(2, audioRangeM * 0.7) : 10;
    var speedFactor = Math.max(0.58, Math.min(1.0, safeDist / safeRange));
    var baseMult = isIndoor ? 0.82 : 1.2;
    var minInt = isIndoor ? 1450 : 2000;
    return Math.max(minInt, (Number(baseIntervalMs) || 2600) * baseMult * speedFactor);
  }

  function computeTargetDuckGain(params) {
    var p = params || {};
    var duckFactor = p.isIndoor ? 0.72 : 0.48;
    var duckGain = (p.focusDuckEnabled && p.facingNearest && !p.isNearest) ? duckFactor : 1.0;
    if (p.portalEscortFull) duckGain *= 0.25;
    if (p.voiceSpeaking) duckGain *= 0.25;
    return duckGain;
  }

  function evaluatePlayerBoundary(params) {
    var p = params || {};
    var px = Number.isFinite(p.playerX) ? p.playerX : 0;
    var py = Number.isFinite(p.playerY) ? p.playerY : 0;
    var homeCenter = p.homeCenter || { x: 0, y: 0 };
    var activeR = Number.isFinite(p.activeRadiusM) ? p.activeRadiusM : 15;
    var homeDist = Math.hypot(homeCenter.x - px, homeCenter.y - py);

    if (p.mode === 'indoor') {
      var roomB = normalizeRoom(p.indoorRoom);
      if (roomB) {
        // SAF-001: Never pad configured indoor room boundaries outward (0m external tolerance).
        return !isInsideRectBounds(px, py, homeCenter, roomB.halfW, roomB.halfL, 0);
      }
      // SAF-001: Treat reaching the configured indoor radius as the safety boundary (no 115% outward enlargement).
      return homeDist >= activeR;
    }
    if (p.outdoorAreaMode === 'linear') {
      return false;
    }
    if (p.outdoorAreaMode === 'custom' && Array.isArray(p.customPoly) && p.customPoly.length >= 3) {
      return !pointInPolygon(px, py, p.customPoly) && distToPolygonEdge(px, py, p.customPoly) > 3.0;
    }
    var osmEnabled = Boolean(p.osm && p.osm.active && p.osm.mode !== 'off');
    if (p.outdoorAreaMode === 'area' && osmEnabled && ((p.osm.parks && p.osm.parks.length > 0) || (p.osm.paths && p.osm.paths.length > 0))) {
      return !isInsideOsmAreaData(px, py, p.osm);
    }
    if (osmEnabled && p.osm.isOfflinePack) {
      return false;
    }
    return homeDist > activeR * 1.05;
  }

  function evaluatePlayerNearBoundary(params) {
    var p = params || {};
    if (p.mode !== 'indoor') return false;
    var px = Number.isFinite(p.playerX) ? p.playerX : 0;
    var py = Number.isFinite(p.playerY) ? p.playerY : 0;
    var homeCenter = p.homeCenter || { x: 0, y: 0 };
    var activeR = Number.isFinite(p.activeRadiusM) ? p.activeRadiusM : 5;
    var marginM = (typeof p.marginM === 'number' && Number.isFinite(p.marginM) && p.marginM > 0) ? p.marginM : 0.55;
    var roomB = normalizeRoom(p.indoorRoom);
    if (roomB) {
      var innerW = Math.max(0.4, roomB.halfW - marginM);
      var innerL = Math.max(0.4, roomB.halfL - marginM);
      return !isInsideRectBounds(px, py, homeCenter, innerW, innerL, 0);
    }
    var homeDist = Math.hypot(homeCenter.x - px, homeCenter.y - py);
    return homeDist >= Math.max(0.4, activeR - marginM);
  }

  var api = {
    computeSpreadProtocol: computeSpreadProtocol,
    pickOutdoorPosition: pickOutdoorPosition,
    computeSpreadPositions: computeSpreadPositions,
    pickScurryPosition: pickScurryPosition,
    stepTargetsWandering: stepTargetsWandering,
    evaluateBehindPlayerHop: evaluateBehindPlayerHop,
    computeDynamicCallInterval: computeDynamicCallInterval,
    computeTargetDuckGain: computeTargetDuckGain,
    evaluatePlayerBoundary: evaluatePlayerBoundary,
    evaluatePlayerNearBoundary: evaluatePlayerNearBoundary
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.AudioGameEngine = root.AudioGameEngine || {};
    root.AudioGameEngine.AudioWorld = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

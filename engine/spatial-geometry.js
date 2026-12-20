// =========================================================================
// AudioGameEngine.SpatialGeometry
// Reusable 2D Spatial Geometry, Earth/Meter Projection, Trail, OSM Safety & Share Codec
// Zero external dependencies, zero DOM coupling, works in Browser and Node.
// =========================================================================
(function (root) {
  'use strict';

  function isValidOrigin(origin) {
    return Boolean(origin && typeof origin === 'object' && Number.isFinite(origin.lat) && Number.isFinite(origin.lon));
  }

  // -------------------------------------------------------------------------
  // 1. Angles, Bearings & Distance Snapping
  // -------------------------------------------------------------------------
  function normalizeDeg(deg) {
    if (typeof deg !== 'number' || !Number.isFinite(deg)) return 0;
    return ((deg % 360) + 360) % 360;
  }

  function smoothHeading(currentDeg, targetDeg, alpha = 0.25) {
    const cur = normalizeDeg(currentDeg);
    const tgt = normalizeDeg(targetDeg);
    const rawAlpha = (typeof alpha === 'number' && Number.isFinite(alpha)) ? alpha : 0.25;
    const a = Math.max(0, Math.min(1, rawAlpha));
    const diff = ((tgt - cur + 540) % 360) - 180;
    return normalizeDeg(cur + diff * a);
  }

  function relativeAngleDeg(dx, dy, playerHeadingDeg) {
    if (typeof dx !== 'number' || !Number.isFinite(dx) || typeof dy !== 'number' || !Number.isFinite(dy)) return 0;
    if (dx === 0 && dy === 0) return 0;
    const heading = normalizeDeg(playerHeadingDeg);
    const bearingDeg = normalizeDeg((Math.atan2(dx, dy) * 180) / Math.PI);
    let rel = normalizeDeg(bearingDeg - heading);
    if (rel > 180) rel -= 360;
    return rel;
  }

  function clockFaceFromRelDeg(relDeg) {
    let hour = Math.round(normalizeDeg(relDeg) / 30) % 12;
    if (hour === 0) hour = 12;
    return hour;
  }

  function snapMetersForSpeech(distM) {
    const n = Number(distM);
    const d = Math.max(0, Number.isFinite(n) ? n : 0);
    if (d <= 20.4) return Math.max(1, Math.round(d));
    if (d < 52.5) return Math.round(d / 5) * 5;
    if (d <= 105) return Math.round(d / 10) * 10;
    return 101;
  }

  // -------------------------------------------------------------------------
  // 2. Earth / Local Meter Projections
  // -------------------------------------------------------------------------
  function gpsToMeters(lat, lon, origin) {
    if (!isValidOrigin(origin) || typeof lat !== 'number' || !Number.isFinite(lat) || typeof lon !== 'number' || !Number.isFinite(lon)) {
      return { x: 0, y: 0 };
    }
    return {
      x: (lon - origin.lon) * 111320 * Math.cos((origin.lat * Math.PI) / 180),
      y: (lat - origin.lat) * 111320
    };
  }

  function metersOffsetToLatLon(x, y, origin) {
    if (!isValidOrigin(origin) || typeof x !== 'number' || !Number.isFinite(x) || typeof y !== 'number' || !Number.isFinite(y)) {
      return null;
    }
    const cosLat = Math.max(0.05, Math.cos((origin.lat * Math.PI) / 180));
    return {
      lat: origin.lat + (y / 111320),
      lon: origin.lon + (x / (111320 * cosLat))
    };
  }

  function computeLatLonPathMeters(pts) {
    if (!Array.isArray(pts) || pts.length < 2) return 0;
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      if (!isValidOrigin(pts[i - 1]) || !isValidOrigin(pts[i])) continue;
      const d = gpsToMeters(pts[i].lat, pts[i].lon, pts[i - 1]);
      total += Math.hypot(d.x, d.y);
    }
    return total;
  }

  function roundCoord6(n) {
    const v = Number(n);
    return Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : 0;
  }

  // -------------------------------------------------------------------------
  // 3. 2D Segments, Polygons, Rooms & Rings
  // -------------------------------------------------------------------------
  function pointInPolygon(px, py, poly) {
    if (!Number.isFinite(px) || !Number.isFinite(py) || !Array.isArray(poly) || poly.length < 3) return false;
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x, yi = poly[i].y;
      const xj = poly[j].x, yj = poly[j].y;
      const intersect = ((yi > py) !== (yj > py)) &&
        (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function pointToSegmentDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq <= 1e-12) return Math.hypot(px - ax, py - ay);
    const u = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    return Math.hypot(px - (ax + u * dx), py - (ay + u * dy));
  }

  function pointToPolylineDist(px, py, line) {
    if (!Number.isFinite(px) || !Number.isFinite(py) || !Array.isArray(line) || line.length === 0) return Infinity;
    if (line.length === 1) return Math.hypot(px - line[0].x, py - line[0].y);
    let best = Infinity;
    for (let i = 0; i < line.length - 1; i++) {
      const d = pointToSegmentDist(px, py, line[i].x, line[i].y, line[i + 1].x, line[i + 1].y);
      if (d < best) best = d;
    }
    return best;
  }

  function segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
    const ccw = (p1x, p1y, p2x, p2y, p3x, p3y) =>
      (p3y - p1y) * (p2x - p1x) - (p2y - p1y) * (p3x - p1x);
    const d1 = ccw(ax, ay, bx, by, cx, cy);
    const d2 = ccw(ax, ay, bx, by, dx, dy);
    const d3 = ccw(cx, cy, dx, dy, ax, ay);
    const d4 = ccw(cx, cy, dx, dy, bx, by);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
        ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
      return true;
    }
    const onSeg = (p1x, p1y, p2x, p2y, qx, qy) =>
      Math.abs(ccw(p1x, p1y, p2x, p2y, qx, qy)) < 1e-9 &&
      qx >= Math.min(p1x, p2x) - 1e-9 && qx <= Math.max(p1x, p2x) + 1e-9 &&
      qy >= Math.min(p1y, p2y) - 1e-9 && qy <= Math.max(p1y, p2y) + 1e-9;
    return onSeg(ax, ay, bx, by, cx, cy) || onSeg(ax, ay, bx, by, dx, dy) ||
           onSeg(cx, cy, dx, dy, ax, ay) || onSeg(cx, cy, dx, dy, bx, by);
  }

  function segmentIntersectsPolyline(ax, ay, bx, by, line) {
    if (!Array.isArray(line) || line.length < 2) return false;
    for (let i = 0; i < line.length - 1; i++) {
      if (segmentsIntersect(ax, ay, bx, by, line[i].x, line[i].y, line[i + 1].x, line[i + 1].y)) {
        return true;
      }
    }
    return false;
  }

  function segmentsProperlyIntersect(a, b, c, d) {
    if (!a || !b || !c || !d) return false;
    const ccw = (p1, p2, p3) => (p3.y - p1.y) * (p2.x - p1.x) - (p2.y - p1.y) * (p3.x - p1.x);
    const d1 = ccw(a, b, c);
    const d2 = ccw(a, b, d);
    const d3 = ccw(c, d, a);
    const d4 = ccw(c, d, b);
    return ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) &&
      ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6));
  }

  function distToPolygonEdge(x, y, poly, maxDist) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Array.isArray(poly) || poly.length < 2) return Infinity;
    const hasEarlyExit = typeof maxDist === 'number' && Number.isFinite(maxDist);
    let minD = Infinity;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const d = pointToSegmentDist(x, y, a.x, a.y, b.x, b.y);
      if (d < minD) {
        minD = d;
        if (hasEarlyExit && minD <= maxDist) return minD;
      }
    }
    return minD;
  }

  function isPolygonSelfIntersecting(poly) {
    const n = Array.isArray(poly) ? poly.length : 0;
    if (n < 4) return false;
    const eps = 1e-6;
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        const c = poly[j];
        const d = poly[(j + 1) % n];
        if (segmentsProperlyIntersect(a, b, c, d)) return true;
        // Catch vertex-touching figure-8s and vertex-on-edge pinches between non-adjacent edges
        if (
          pointToSegmentDist(a.x, a.y, c.x, c.y, d.x, d.y) <= eps ||
          pointToSegmentDist(b.x, b.y, c.x, c.y, d.x, d.y) <= eps ||
          pointToSegmentDist(c.x, c.y, a.x, a.y, b.x, b.y) <= eps ||
          pointToSegmentDist(d.x, d.y, a.x, a.y, b.x, b.y) <= eps
        ) {
          return true;
        }
      }
    }
    return false;
  }

  const _polyValidateCache = typeof WeakMap === 'function' ? new WeakMap() : null;

  function validateCustomPolygon(poly) {
    if (!Array.isArray(poly) || poly.length < 3) {
      return { valid: false, reason: 'too_few_vertices', areaM2: 0 };
    }
    let area2 = 0;
    let perim = 0;
    let sumX = 0;
    let sumY = 0;
    let sig = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (!a || !b || !Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(b.x) || !Number.isFinite(b.y)) {
        return { valid: false, reason: 'non_finite_vertex', areaM2: 0 };
      }
      area2 += a.x * b.y - b.x * a.y;
      perim += Math.hypot(b.x - a.x, b.y - a.y);
      sumX += a.x;
      sumY += a.y;
      sig += (i + 1) * (a.x * 13.37 + a.y * 7.91);
    }
    if (_polyValidateCache) {
      const hit = _polyValidateCache.get(poly);
      if (hit && hit.len === poly.length && hit.sumX === sumX && hit.sumY === sumY && hit.sig === sig) {
        return hit.res;
      }
    }
    const areaM2 = Math.abs(area2) * 0.5;
    let res;
    if (!(areaM2 > 1e-4) || !(perim > 1e-4)) {
      res = { valid: false, reason: 'zero_area', areaM2 };
    } else if (isPolygonSelfIntersecting(poly)) {
      res = { valid: false, reason: 'self_intersecting', areaM2 };
    } else {
      res = { valid: true, reason: 'ok', areaM2, perim };
    }
    if (_polyValidateCache) {
      _polyValidateCache.set(poly, { len: poly.length, sumX, sumY, sig, res });
    }
    return res;
  }

  function findSafeInteriorPoint(poly, preferredPt = null) {
    const check = validateCustomPolygon(poly);
    if (!check.valid) return null;
    const MIN_INTERIOR_CLR = 1e-6;
    if (preferredPt && Number.isFinite(preferredPt.x) && Number.isFinite(preferredPt.y) &&
        pointInPolygon(preferredPt.x, preferredPt.y, poly) &&
        distToPolygonEdge(preferredPt.x, preferredPt.y, poly) > MIN_INTERIOR_CLR) {
      return { x: preferredPt.x, y: preferredPt.y };
    }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of poly) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    if (maxX - minX <= 1e-6 || maxY - minY <= 1e-6) return null;
    let best = null;
    let bestClearance = MIN_INTERIOR_CLR;
    const consider = (x, y) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (!pointInPolygon(x, y, poly)) return;
      const clr = distToPolygonEdge(x, y, poly);
      if (clr > bestClearance) {
        bestClearance = clr;
        best = { x, y };
      }
    };
    const steps = 11;
    for (let ix = 1; ix < steps; ix++) {
      const x = minX + ((maxX - minX) * ix) / steps;
      for (let iy = 1; iy < steps; iy++) {
        const y = minY + ((maxY - minY) * iy) / steps;
        consider(x, y);
      }
    }
    if (best) return best;

    // Deterministic scanline interior midpoint fallback for thin, concave, L-shaped, or U-shaped polygons
    const n = poly.length;
    const ys = Array.from(new Set(poly.map((p) => p.y))).sort((a, b) => a - b);
    for (let yi = 0; yi + 1 < ys.length; yi++) {
      if (ys[yi + 1] - ys[yi] <= 1e-6) continue;
      const yMid = (ys[yi] + ys[yi + 1]) * 0.5;
      const xsCross = [];
      for (let i = 0; i < n; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % n];
        if ((a.y <= yMid && b.y > yMid) || (b.y <= yMid && a.y > yMid)) {
          const t = (yMid - a.y) / (b.y - a.y);
          xsCross.push(a.x + t * (b.x - a.x));
        }
      }
      xsCross.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xsCross.length; k += 2) {
        consider((xsCross[k] + xsCross[k + 1]) * 0.5, yMid);
      }
    }
    const xs = Array.from(new Set(poly.map((p) => p.x))).sort((a, b) => a - b);
    for (let xi = 0; xi + 1 < xs.length; xi++) {
      if (xs[xi + 1] - xs[xi] <= 1e-6) continue;
      const xMid = (xs[xi] + xs[xi + 1]) * 0.5;
      const ysCross = [];
      for (let i = 0; i < n; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % n];
        if ((a.x <= xMid && b.x > xMid) || (b.x <= xMid && a.x > xMid)) {
          const t = (xMid - a.x) / (b.x - a.x);
          ysCross.push(a.y + t * (b.y - a.y));
        }
      }
      ysCross.sort((a, b) => a - b);
      for (let k = 0; k + 1 < ysCross.length; k += 2) {
        consider(xMid, (ysCross[k] + ysCross[k + 1]) * 0.5);
      }
    }
    return best;
  }

  function computePolygonMetrics(poly, homePt = null) {
    if (!Array.isArray(poly) || poly.length < 3) return null;
    let area2 = 0;
    let cxSum = 0;
    let cySum = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const cross = a.x * b.y - b.x * a.y;
      area2 += cross;
      cxSum += (a.x + b.x) * cross;
      cySum += (a.y + b.y) * cross;
    }
    const areaM2 = Math.abs(area2) * 0.5;
    let centroid;
    if (Math.abs(area2) > 1e-4) {
      centroid = { x: cxSum / (3 * area2), y: cySum / (3 * area2) };
    } else {
      centroid = {
        x: poly.reduce((s, p) => s + p.x, 0) / poly.length,
        y: poly.reduce((s, p) => s + p.y, 0) / poly.length
      };
    }
    let bestLen = 0;
    let ux = 1;
    let uy = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len > bestLen) {
        bestLen = len;
        ux = (b.x - a.x) / len;
        uy = (b.y - a.y) / len;
      }
    }
    const vx = -uy;
    const vy = ux;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const p of poly) {
      const pu = p.x * ux + p.y * uy;
      const pv = p.x * vx + p.y * vy;
      if (pu < minU) minU = pu;
      if (pu > maxU) maxU = pu;
      if (pv < minV) minV = pv;
      if (pv > maxV) maxV = pv;
    }
    const spanA = Math.max(1, maxU - minU);
    const spanB = Math.max(1, maxV - minV);
    const widthM = Math.round(Math.max(spanA, spanB));
    const heightM = Math.round(Math.min(spanA, spanB));
    const minDim = Math.min(spanA, spanB);
    const safeInsetM = Math.min(2.5, Math.max(0.5, minDim * 0.14));
    const safeCenter = findSafeInteriorPoint(poly, centroid);
    const ref = (homePt && Number.isFinite(homePt.x) && Number.isFinite(homePt.y)) ? homePt : (safeCenter || centroid);
    const equivRadiusM = Math.max(12, Math.round(poly.reduce((m, p) => Math.max(m, Math.hypot(p.x - ref.x, p.y - ref.y)), 0)));
    return { areaM2: Math.round(areaM2), centroid, safeCenter, widthM, heightM, minDim, safeInsetM, equivRadiusM };
  }

  function isInsidePolygonWithInset(x, y, poly, insetM = 0) {
    if (!pointInPolygon(x, y, poly)) return false;
    const inset = (typeof insetM === 'number' && Number.isFinite(insetM)) ? insetM : 0;
    if (inset > 0 && distToPolygonEdge(x, y, poly) < inset) return false;
    return true;
  }

  function isInsideRectBounds(x, y, center, halfW, halfL, padM = 0) {
    if (!center || !Number.isFinite(x) || !Number.isFinite(y) ||
        !Number.isFinite(center.x) || !Number.isFinite(center.y) ||
        !Number.isFinite(halfW) || !Number.isFinite(halfL)) {
      return false;
    }
    const pad = (typeof padM === 'number' && Number.isFinite(padM)) ? padM : 0;
    return Math.abs(x - center.x) <= (halfW + pad) && Math.abs(y - center.y) <= (halfL + pad);
  }

  function clampToRing(pt, center, minR, maxR, rng) {
    const cx = (center && Number.isFinite(center.x)) ? center.x : 0;
    const cy = (center && Number.isFinite(center.y)) ? center.y : 0;
    const px = (pt && Number.isFinite(pt.x)) ? pt.x : cx;
    const py = (pt && Number.isFinite(pt.y)) ? pt.y : cy;
    const rA = Number.isFinite(minR) ? Math.max(0, minR) : 0;
    const rB = Number.isFinite(maxR) ? Math.max(0, maxR) : rA;
    const lo = Math.min(rA, rB);
    const hi = Math.max(rA, rB);
    const randFn = typeof rng === 'function' ? rng : Math.random;
    const dx = px - cx;
    const dy = py - cy;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-6) {
      const ang = randFn() * Math.PI * 2;
      return { x: cx + Math.sin(ang) * lo, y: cy + Math.cos(ang) * lo };
    }
    const clamped = Math.min(hi, Math.max(lo, dist));
    const scale = clamped / dist;
    return { x: cx + dx * scale, y: cy + dy * scale };
  }

  // -------------------------------------------------------------------------
  // 4. Polylines, Trails, Turn Vertices & Simplification
  // -------------------------------------------------------------------------
  function closestPointOnPolyline(x, y, line) {
    let best = { x: 0, y: 0, dist: Infinity, alongDistM: 0, totalLenM: 0, segIndex: 0, segHeadingDeg: 0 };
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Array.isArray(line) || line.length === 0) return best;
    if (line.length === 1) {
      const d = Math.hypot(x - line[0].x, y - line[0].y);
      return { x: line[0].x, y: line[0].y, dist: d, alongDistM: 0, totalLenM: 0, segIndex: 0, segHeadingDeg: 0 };
    }
    let cumLen = 0;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1];
      const b = line[i];
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const segLen = Math.hypot(abx, aby);
      const len2 = abx * abx + aby * aby;
      let tFrac = 0;
      if (len2 > 1e-9) {
        tFrac = Math.max(0, Math.min(1, ((x - a.x) * abx + (y - a.y) * aby) / len2));
      }
      const px = a.x + abx * tFrac;
      const py = a.y + aby * tFrac;
      const d = Math.hypot(x - px, y - py);
      if (d < best.dist) {
        best = {
          x: px,
          y: py,
          dist: d,
          alongDistM: cumLen + segLen * tFrac,
          totalLenM: 0,
          segIndex: i - 1,
          segHeadingDeg: segLen > 1e-6 ? normalizeDeg((Math.atan2(abx, aby) * 180) / Math.PI) : 0
        };
      }
      cumLen += segLen;
    }
    best.totalLenM = cumLen;
    return best;
  }

  function pointAlongPolyline(line, targetDistM) {
    if (!Array.isArray(line) || line.length === 0) return null;
    if (line.length === 1) return { x: line[0].x, y: line[0].y, headingDeg: 0, segIndex: 0 };
    const n = Number(targetDistM);
    let rem = Math.max(0, Number.isFinite(n) ? n : 0);
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1];
      const b = line[i];
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const segLen = Math.hypot(abx, aby);
      const headingDeg = segLen > 1e-6 ? normalizeDeg((Math.atan2(abx, aby) * 180) / Math.PI) : 0;
      if (rem <= segLen || i === line.length - 1) {
        const frac = segLen > 1e-6 ? Math.max(0, Math.min(1, rem / segLen)) : 0;
        return { x: a.x + abx * frac, y: a.y + aby * frac, headingDeg, segIndex: i - 1 };
      }
      rem -= segLen;
    }
    const last = line[line.length - 1];
    return { x: last.x, y: last.y, headingDeg: 0, segIndex: line.length - 2 };
  }

  function getPolylineTurnVertices(line, minTurnDeg = 22) {
    const turns = [];
    if (!Array.isArray(line) || line.length < 3) return turns;
    const minDeg = (typeof minTurnDeg === 'number' && Number.isFinite(minTurnDeg)) ? minTurnDeg : 22;
    let cumLen = 0;
    for (let i = 1; i < line.length - 1; i++) {
      const a = line[i - 1];
      const b = line[i];
      const c = line[i + 1];
      const len1 = Math.hypot(b.x - a.x, b.y - a.y);
      const len2 = Math.hypot(c.x - b.x, c.y - b.y);
      cumLen += len1;
      if (len1 < 2.0 || len2 < 2.0) continue;
      const b1 = normalizeDeg((Math.atan2(b.x - a.x, b.y - a.y) * 180) / Math.PI);
      const b2 = normalizeDeg((Math.atan2(c.x - b.x, c.y - b.y) * 180) / Math.PI);
      const signedForwardDeg = ((b2 - b1 + 540) % 360) - 180;
      if (Math.abs(signedForwardDeg) >= minDeg) {
        turns.push({ index: i, alongDistM: cumLen, signedForwardDeg });
      }
    }
    return turns;
  }

  function simplifyLinearRoutePoints(rawPts, toleranceM = 1.5) {
    if (!Array.isArray(rawPts) || rawPts.length <= 2) {
      return Array.isArray(rawPts) ? rawPts.map((p) => ({ lat: p.lat, lon: p.lon })) : [];
    }
    const tol = (typeof toleranceM === 'number' && Number.isFinite(toleranceM) && toleranceM >= 0) ? toleranceM : 1.5;
    const origin = rawPts[0];
    const mPts = rawPts.map((p) => gpsToMeters(p.lat, p.lon, origin));
    const perpDist = (pt, a, b) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len2 = dx * dx + dy * dy;
      if (len2 <= 1e-9) return Math.hypot(pt.x - a.x, pt.y - a.y);
      const tFrac = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / len2));
      return Math.hypot(pt.x - (a.x + dx * tFrac), pt.y - (a.y + dy * tFrac));
    };
    const rdpSpan = (iStart, iEnd, keepSet) => {
      keepSet.add(iStart);
      keepSet.add(iEnd);
      if (iEnd - iStart <= 1) return;
      let maxD = -1;
      let maxIdx = -1;
      for (let i = iStart + 1; i < iEnd; i++) {
        const d = perpDist(mPts[i], mPts[iStart], mPts[iEnd]);
        if (d > maxD) { maxD = d; maxIdx = i; }
      }
      if (maxD > tol && maxIdx > iStart) {
        rdpSpan(iStart, maxIdx, keepSet);
        rdpSpan(maxIdx, iEnd, keepSet);
      }
    };
    const pinned = [0];
    for (let i = 1; i < rawPts.length - 1; i++) {
      if (rawPts[i] && rawPts[i].auto === false) pinned.push(i);
    }
    pinned.push(rawPts.length - 1);
    const keep = new Set();
    for (let k = 0; k < pinned.length - 1; k++) {
      rdpSpan(pinned[k], pinned[k + 1], keep);
    }
    return Array.from(keep).sort((a, b) => a - b).map((idx) => ({ lat: rawPts[idx].lat, lon: rawPts[idx].lon }));
  }

  function samplePolylinePoints(line, stepM = 3.5) {
    const pts = [];
    if (!Array.isArray(line) || line.length === 0) return pts;
    const rawStep = (typeof stepM === 'number' && Number.isFinite(stepM)) ? stepM : 3.5;
    const step = Math.max(0.25, rawStep);
    pts.push({ x: line[0].x, y: line[0].y });
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1];
      const b = line[i];
      const segLen = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.min(5000, Math.max(1, Math.floor(segLen / step)));
      for (let k = 1; k <= steps; k++) {
        const frac = k / steps;
        pts.push({ x: a.x + (b.x - a.x) * frac, y: a.y + (b.y - a.y) * frac });
      }
    }
    return pts;
  }

  // -------------------------------------------------------------------------
  // 5. OpenStreetMap Local Map Parsing & Point Safety
  // -------------------------------------------------------------------------
  function parseOverpassToLocalMap(data, origin) {
    const empty = {
      active: false,
      parks: [],
      paths: [],
      hazards: [],
      streetLines: [],
      majorStreetLines: [],
      barrierLines: [],
      stairPaths: [],
      counts: { parks: 0, paths: 0, hazards: 0, stairs: 0 }
    };
    if (!isValidOrigin(origin)) return empty;

    const nodes = Object.create(null);
    const elements = (data && Array.isArray(data.elements)) ? data.elements : [];
    for (const el of elements) {
      if (el && el.type === 'node' && typeof el.lat === 'number' && Number.isFinite(el.lat) && typeof el.lon === 'number' && Number.isFinite(el.lon)) {
        nodes[el.id] = el;
      }
    }

    const parks = [];
    const paths = [];
    const hazards = [];
    const streetLines = [];
    const majorStreetLines = [];
    const barrierLines = [];
    const stairPaths = [];

    const majorStreetTypes = new Set([
      'motorway', 'motorway_link', 'trunk', 'trunk_link',
      'primary', 'primary_link', 'secondary', 'secondary_link'
    ]);
    const streetTypes = new Set([
      'motorway', 'motorway_link', 'trunk', 'trunk_link',
      'primary', 'primary_link', 'secondary', 'secondary_link',
      'tertiary', 'tertiary_link', 'unclassified', 'residential', 'service', 'road'
    ]);
    const footTypes = new Set(['footway', 'path', 'pedestrian', 'track', 'living_street']);
    const parkLeisure = new Set(['park', 'playground', 'garden', 'pitch', 'recreation_ground', 'dog_park']);
    const parkLanduse = new Set(['grass', 'meadow', 'recreation_ground', 'village_green', 'forest', 'orchard', 'greenfield']);
    const parkNatural = new Set(['grassland', 'wood', 'heath']);

    for (const el of elements) {
      if (!el || el.type !== 'way' || !el.tags) continue;
      let rawPts = null;
      if (Array.isArray(el.geometry) && el.geometry.length >= 2) {
        rawPts = el.geometry.filter((pt) => isValidOrigin(pt));
      } else if (Array.isArray(el.nodes) && el.nodes.length >= 2) {
        rawPts = el.nodes.map((id) => nodes[id]).filter((pt) => isValidOrigin(pt));
      }
      if (!rawPts || rawPts.length < 2) continue;

      const pts = rawPts.map((pt) => {
        const m = gpsToMeters(pt.lat, pt.lon, origin);
        return { x: Math.round(m.x * 100) / 100, y: Math.round(m.y * 100) / 100 };
      });
      const tags = el.tags;
      const isClosed = pts.length >= 4 &&
        Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 1.5;

      if (tags.natural === 'cliff') {
        if (isClosed && pts.length >= 4) hazards.push(pts);
        else barrierLines.push(pts);
        continue;
      }

      const isHazardPoly = Boolean(
        tags.building ||
        tags.natural === 'water' ||
        tags.natural === 'wetland' ||
        tags.waterway === 'riverbank' ||
        tags.amenity === 'parking' ||
        ['construction', 'industrial', 'railway', 'basin'].includes(tags.landuse)
      );
      if (isHazardPoly && pts.length >= 3) {
        hazards.push(pts);
        continue;
      }

      if (tags.highway === 'steps') {
        stairPaths.push(pts);
        continue;
      }

      if (tags.highway && streetTypes.has(tags.highway)) {
        streetLines.push(pts);
        if (majorStreetTypes.has(tags.highway)) {
          majorStreetLines.push(pts);
        }
        continue;
      }

      if (tags.waterway || tags.railway || tags.barrier) {
        if (isClosed && tags.waterway) hazards.push(pts);
        else barrierLines.push(pts);
        continue;
      }

      if (tags.highway && footTypes.has(tags.highway)) {
        paths.push(pts);
      }

      const isParkPoly = Boolean(
        (tags.leisure && parkLeisure.has(tags.leisure)) ||
        (tags.landuse && parkLanduse.has(tags.landuse)) ||
        (tags.natural && parkNatural.has(tags.natural))
      );
      if (isParkPoly && pts.length >= 3) {
        parks.push(pts);
      }
    }

    const total = parks.length + paths.length + hazards.length + streetLines.length + barrierLines.length;
    return {
      active: total > 0,
      parks,
      paths,
      hazards,
      streetLines,
      majorStreetLines,
      barrierLines,
      stairPaths,
      counts: {
        parks: parks.length,
        paths: paths.length,
        hazards: hazards.length,
        stairs: stairPaths.length
      }
    };
  }

  function getPolyBbox(pts) {
    if (!Array.isArray(pts) || pts.length === 0) return null;
    if (pts._bbox && pts._bboxLen === pts.length) return pts._bbox;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (!p) continue;
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const bbox = { minX, maxX, minY, maxY };
    try { pts._bbox = bbox; pts._bboxLen = pts.length; } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    return bbox;
  }

  function pointNearBbox(x, y, pts, pad) {
    const b = getPolyBbox(pts);
    if (!b) return false;
    return x >= b.minX - pad && x <= b.maxX + pad && y >= b.minY - pad && y <= b.maxY + pad;
  }

  function segNearBbox(x1, y1, x2, y2, pts, pad = 0) {
    const b = getPolyBbox(pts);
    if (!b) return false;
    const p = Number.isFinite(pad) ? pad : 0;
    const sMinX = x1 < x2 ? x1 : x2;
    const sMaxX = x1 > x2 ? x1 : x2;
    const sMinY = y1 < y2 ? y1 : y2;
    const sMaxY = y1 > y2 ? y1 : y2;
    return sMaxX >= b.minX - p && sMinX <= b.maxX + p && sMaxY >= b.minY - p && sMinY <= b.maxY + p;
  }

  function segmentToSegmentDist(ax, ay, bx, by, cx, cy, dx, dy) {
    if (segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy)) return 0;
    return Math.min(
      pointToSegmentDist(ax, ay, cx, cy, dx, dy),
      pointToSegmentDist(bx, by, cx, cy, dx, dy),
      pointToSegmentDist(cx, cy, ax, ay, bx, by),
      pointToSegmentDist(dx, dy, ax, ay, bx, by)
    );
  }

  function segmentToPolylineDist(x1, y1, x2, y2, line) {
    if (!Array.isArray(line) || line.length < 2) return Infinity;
    let best = Infinity;
    for (let i = 1; i < line.length; i++) {
      const d = segmentToSegmentDist(x1, y1, x2, y2, line[i - 1].x, line[i - 1].y, line[i].x, line[i].y);
      if (d < best) best = d;
      if (best === 0) return 0;
    }
    return best;
  }

  function segmentIntersectsPolygon(x1, y1, x2, y2, poly) {
    if (!Array.isArray(poly) || poly.length < 3) return false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      if (segmentsIntersect(x1, y1, x2, y2, poly[j].x, poly[j].y, poly[i].x, poly[i].y)) {
        return true;
      }
    }
    return false;
  }

  function evaluateMovementSegmentSafety(x1, y1, x2, y2, opts = {}) {
    if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) return false;
    const {
      osm = null,
      useOsm = true,
      customPoly = null,
      circleBound = null,
      rectBound = null,
      safeSpots = null,
      requireParkOrPath = false
    } = opts || {};

    if (circleBound && Number.isFinite(circleBound.maxR)) {
      const cx = Number.isFinite(circleBound.cx) ? circleBound.cx : 0;
      const cy = Number.isFinite(circleBound.cy) ? circleBound.cy : 0;
      if (Math.hypot(x2 - cx, y2 - cy) > circleBound.maxR + 1e-6) return false;
    }
    if (rectBound && Number.isFinite(rectBound.halfW) && Number.isFinite(rectBound.halfL)) {
      const center = rectBound.center || { x: 0, y: 0 };
      if (!isInsideRectBounds(x2, y2, center, rectBound.halfW, rectBound.halfL, 0)) return false;
    }
    if (Array.isArray(customPoly) && customPoly.length >= 3) {
      if (!pointInPolygon(x2, y2, customPoly)) return false;
      if (segmentIntersectsPolygon(x1, y1, x2, y2, customPoly)) return false;
    }

    const osmActive = Boolean(useOsm && osm && osm.active !== false && osm.mode !== 'off');
    if (osmActive) {
      const hazards = Array.isArray(osm.hazards) ? osm.hazards : [];
      const streetLines = Array.isArray(osm.streetLines) ? osm.streetLines : [];
      const majorStreetLines = Array.isArray(osm.majorStreetLines) ? osm.majorStreetLines : [];
      const barrierLines = Array.isArray(osm.barrierLines) ? osm.barrierLines : [];
      const stairPaths = Array.isArray(osm.stairPaths) ? osm.stairPaths : [];

      for (const poly of hazards) {
        if (!segNearBbox(x1, y1, x2, y2, poly, 0)) continue;
        if (pointInPolygon(x2, y2, poly) || segmentIntersectsPolygon(x1, y1, x2, y2, poly)) return false;
      }
      for (const road of streetLines) {
        if (!segNearBbox(x1, y1, x2, y2, road, 3.2)) continue;
        if (segmentToPolylineDist(x1, y1, x2, y2, road) <= 3.2) return false;
      }
      for (const road of majorStreetLines) {
        if (!segNearBbox(x1, y1, x2, y2, road, 5.0)) continue;
        if (segmentToPolylineDist(x1, y1, x2, y2, road) <= 5.0) return false;
      }
      for (const bar of barrierLines) {
        if (!segNearBbox(x1, y1, x2, y2, bar, 2.2)) continue;
        if (segmentToPolylineDist(x1, y1, x2, y2, bar) <= 2.2) return false;
      }
      if (osm.avoidStairs) {
        for (const st of stairPaths) {
          if (!segNearBbox(x1, y1, x2, y2, st, 2.5)) continue;
          if (segmentToPolylineDist(x1, y1, x2, y2, st) <= 2.5) return false;
        }
      }
      if (requireParkOrPath && !evaluateOsmPointSafety(x2, y2, { osm, useOsm: true, forSpawn: false, requireParkOrPath: true })) {
        return false;
      }
    }

    if (Array.isArray(safeSpots) && safeSpots.length > 0) {
      const endInSpot = safeSpots.some((sp) => sp && Number.isFinite(sp.x) && Number.isFinite(sp.y) && Math.hypot(x2 - sp.x, y2 - sp.y) <= sp.radius + 1e-6);
      if (!endInSpot) return false;
    }

    return true;
  }

  function evaluateOsmPointSafety(x, y, opts = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const { osm = null, useOsm = true, forSpawn = true, refPt = null, safeSpots = null, requireParkOrPath = true } = opts || {};
    const osmActive = Boolean(useOsm && osm && osm.active !== false && osm.mode !== 'off');

    if (osmActive) {
      const hazards = Array.isArray(osm.hazards) ? osm.hazards : [];
      const streetLines = Array.isArray(osm.streetLines) ? osm.streetLines : [];
      const majorStreetLines = Array.isArray(osm.majorStreetLines) ? osm.majorStreetLines : [];
      const barrierLines = Array.isArray(osm.barrierLines) ? osm.barrierLines : [];
      const stairPaths = Array.isArray(osm.stairPaths) ? osm.stairPaths : [];

      for (const poly of hazards) {
        if (pointNearBbox(x, y, poly, 0) && pointInPolygon(x, y, poly)) return false;
      }
      for (const road of streetLines) {
        if (pointNearBbox(x, y, road, 3.2) && pointToPolylineDist(x, y, road) <= 3.2) return false;
      }
      for (const road of majorStreetLines) {
        if (pointNearBbox(x, y, road, 5.0) && pointToPolylineDist(x, y, road) <= 5.0) return false;
      }
      for (const bar of barrierLines) {
        if (pointNearBbox(x, y, bar, 2.2) && pointToPolylineDist(x, y, bar) <= 2.2) return false;
      }
      if (osm.avoidStairs) {
        for (const st of stairPaths) {
          if (pointNearBbox(x, y, st, 2.5) && pointToPolylineDist(x, y, st) <= 2.5) return false;
        }
      }
      if (forSpawn && refPt && Number.isFinite(refPt.x) && Number.isFinite(refPt.y)) {
        for (const road of streetLines) {
          if (segNearBbox(refPt.x, refPt.y, x, y, road) && segmentIntersectsPolyline(refPt.x, refPt.y, x, y, road)) return false;
        }
        for (const road of majorStreetLines) {
          if (segNearBbox(refPt.x, refPt.y, x, y, road) && segmentIntersectsPolyline(refPt.x, refPt.y, x, y, road)) return false;
        }
        for (const bar of barrierLines) {
          if (segNearBbox(refPt.x, refPt.y, x, y, bar) && segmentIntersectsPolyline(refPt.x, refPt.y, x, y, bar)) return false;
        }
        for (const poly of hazards) {
          if (!Array.isArray(poly) || poly.length < 3 || !segNearBbox(refPt.x, refPt.y, x, y, poly)) continue;
          if (pointInPolygon(refPt.x, refPt.y, poly)) continue;
          const closed = poly.concat([poly[0]]);
          if (segmentIntersectsPolyline(refPt.x, refPt.y, x, y, closed)) return false;
        }
      }
    }

    if (Array.isArray(safeSpots) && safeSpots.length > 0) {
      return safeSpots.some((sp) => sp && Number.isFinite(sp.x) && Number.isFinite(sp.y) && Math.hypot(x - sp.x, y - sp.y) <= sp.radius);
    }

    if (osmActive && requireParkOrPath) {
      const paths = Array.isArray(osm.paths) ? osm.paths : [];
      const parks = Array.isArray(osm.parks) ? osm.parks : [];
      if (osm.mode === 'paths_only') {
        if (paths.length === 0) return false;
        return paths.some((line) => pointNearBbox(x, y, line, 6.0) && pointToPolylineDist(x, y, line) <= 6.0);
      }
      if (osm.mode === 'parks_paths' && (parks.length > 0 || paths.length > 0)) {
        const inPark = parks.some((poly) => pointNearBbox(x, y, poly, 0) && pointInPolygon(x, y, poly));
        if (inPark) return true;
        return paths.some((line) => pointNearBbox(x, y, line, 12.0) && pointToPolylineDist(x, y, line) <= 12.0);
      }
    }

    return true;
  }

  function isInsideOsmAreaData(x, y, osm) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !osm || osm.active === false) return false;
    const parks = Array.isArray(osm.parks) ? osm.parks : [];
    const paths = Array.isArray(osm.paths) ? osm.paths : [];
    if (parks.some((poly) => pointNearBbox(x, y, poly, 0) && pointInPolygon(x, y, poly))) return true;
    return paths.some((line) => pointNearBbox(x, y, line, 12.0) && pointToPolylineDist(x, y, line) <= 12.0);
  }

  function sampleOsmPaths(osm, stepM = 4.0) {
    const pts = [];
    if (!osm || osm.active === false || !Array.isArray(osm.paths)) return pts;
    for (const line of osm.paths) {
      pts.push(...samplePolylinePoints(line, stepM));
    }
    return pts;
  }

  // -------------------------------------------------------------------------
  // 6. Compact Offline-Safe Share Payload Codec (UTF-8 Base64URL)
  // -------------------------------------------------------------------------
  function encodeSharePayload(value) {
    let json;
    try {
      json = JSON.stringify(value);
    } catch (_) {
      return '';
    }
    if (typeof json !== 'string') return '';
    let b64 = '';
    if (typeof Buffer !== 'undefined') {
      b64 = Buffer.from(json, 'utf8').toString('base64');
    } else if (typeof TextEncoder !== 'undefined' && typeof btoa === 'function') {
      const bytes = new TextEncoder().encode(json);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      b64 = btoa(bin);
    } else if (typeof btoa === 'function') {
      b64 = btoa(unescape(encodeURIComponent(json)));
    }
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function decodeSharePayload(raw) {
    if (typeof raw !== 'string') return null;
    let token = raw.trim();
    if (!token) return null;
    const m = token.match(/[?#&]share=([A-Za-z0-9_-]+)/);
    if (m) token = m[1];
    token = token.replace(/[^A-Za-z0-9_-]/g, '');
    if (!token || token.length > 12000) return null;
    try {
      let b64 = token.replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      let json;
      if (typeof Buffer !== 'undefined') {
        json = Buffer.from(b64, 'base64').toString('utf8');
      } else if (typeof TextDecoder !== 'undefined' && typeof atob === 'function') {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        json = new TextDecoder('utf-8').decode(bytes);
      } else if (typeof atob === 'function') {
        json = decodeURIComponent(escape(atob(b64)));
      } else {
        return null;
      }
      const parsed = JSON.parse(json);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  const api = {
    normalizeDeg,
    smoothHeading,
    relativeAngleDeg,
    clockFaceFromRelDeg,
    snapMetersForSpeech,
    gpsToMeters,
    metersOffsetToLatLon,
    computeLatLonPathMeters,
    roundCoord6,
    pointInPolygon,
    pointToSegmentDist,
    pointToPolylineDist,
    segmentsIntersect,
    segmentIntersectsPolyline,
    segmentsProperlyIntersect,
    segmentToSegmentDist,
    segmentToPolylineDist,
    segmentIntersectsPolygon,
    evaluateMovementSegmentSafety,
    distToPolygonEdge,
    isPolygonSelfIntersecting,
    validateCustomPolygon,
    findSafeInteriorPoint,
    computePolygonMetrics,
    isInsidePolygonWithInset,
    isInsideRectBounds,
    clampToRing,
    closestPointOnPolyline,
    pointAlongPolyline,
    getPolylineTurnVertices,
    simplifyLinearRoutePoints,
    samplePolylinePoints,
    parseOverpassToLocalMap,
    evaluateOsmPointSafety,
    isInsideOsmAreaData,
    sampleOsmPaths,
    encodeSharePayload,
    decodeSharePayload
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.AudioGameEngine = root.AudioGameEngine || {};
    root.AudioGameEngine.SpatialGeometry = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));

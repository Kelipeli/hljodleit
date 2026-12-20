// =========================================================================
// HljodleitRadarRenderer
// Pure 2D canvas radar renderer for Hljóðleit / SoundSeekers (optional visual/sighted helper).
// Zero external dependencies, zero state mutation, testable in Node with mock 2D context.
// =========================================================================
(function (root) {
  'use strict';

  function _toRadarCoords(wx, wy, state, cx, cy, scale) {
    return {
      x: cx + (wx - state.player.x) * scale,
      y: cy - (wy - state.player.y) * scale
    };
  }

  function _intersectsViewport(pts, bounds) {
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    return !(maxX < bounds.minX || minX > bounds.maxX || maxY < bounds.minY || minY > bounds.maxY);
  }

  function _drawRangeRings(ctx, cx, cy, activeR, scale) {
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    var fracs = [0.25, 0.5, 0.75, 1.0];
    for (var i = 0; i < fracs.length; i++) {
      ctx.beginPath();
      ctx.arc(cx, cy, activeR * fracs[i] * scale, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function _drawOsmPoly(ctx, poly, fill, stroke, bounds, state, cx, cy, scale) {
    if (!poly || poly.length < 3 || !_intersectsViewport(poly, bounds)) return;
    ctx.beginPath();
    var p0 = _toRadarCoords(poly[0].x, poly[0].y, state, cx, cy, scale);
    ctx.moveTo(p0.x, p0.y);
    for (var i = 1; i < poly.length; i++) {
      var pi = _toRadarCoords(poly[i].x, poly[i].y, state, cx, cy, scale);
      ctx.lineTo(pi.x, pi.y);
    }
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  }

  function _drawOsmLines(ctx, lines, stroke, width, dash, bounds, state, cx, cy, scale) {
    if (!lines || !lines.length) return;
    ctx.save();
    ctx.setLineDash(dash || []);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width || 1.5;
    ctx.beginPath();
    var drewAny = false;
    for (var li = 0; li < lines.length; li++) {
      var line = lines[li];
      if (!line || line.length < 2 || !_intersectsViewport(line, bounds)) continue;
      drewAny = true;
      var p0 = _toRadarCoords(line[0].x, line[0].y, state, cx, cy, scale);
      ctx.moveTo(p0.x, p0.y);
      for (var i = 1; i < line.length; i++) {
        var pi = _toRadarCoords(line[i].x, line[i].y, state, cx, cy, scale);
        ctx.lineTo(pi.x, pi.y);
      }
    }
    if (drewAny) ctx.stroke();
    ctx.restore();
  }

  function _drawOsmOverlays(ctx, view) {
    var state = view.state;
    if (state.mode === 'indoor' || !state.osm || !state.osm.active || state.osm.mode === 'off') return;
    var halfWorldX = (view.w / 2) / Math.max(1e-6, view.scale) + 2;
    var halfWorldY = (view.h / 2) / Math.max(1e-6, view.scale) + 2;
    var bounds = {
      minX: state.player.x - halfWorldX,
      maxX: state.player.x + halfWorldX,
      minY: state.player.y - halfWorldY,
      maxY: state.player.y + halfWorldY
    };
    var parks = state.osm.parks || [];
    for (var pi = 0; pi < parks.length; pi++) {
      _drawOsmPoly(ctx, parks[pi], 'rgba(34, 197, 94, 0.14)', 'rgba(34, 197, 94, 0.35)', bounds, state, view.cx, view.cy, view.scale);
    }
    var hazards = state.osm.hazards || [];
    for (var hi = 0; hi < hazards.length; hi++) {
      _drawOsmPoly(ctx, hazards[hi], 'rgba(239, 68, 68, 0.20)', 'rgba(239, 68, 68, 0.45)', bounds, state, view.cx, view.cy, view.scale);
    }
    _drawOsmLines(ctx, state.osm.paths, 'rgba(203, 213, 225, 0.55)', 1.5, [3, 3], bounds, state, view.cx, view.cy, view.scale);
    _drawOsmLines(ctx, state.osm.streetLines, 'rgba(248, 113, 113, 0.72)', 2.0, [], bounds, state, view.cx, view.cy, view.scale);
    if (state.osm.avoidStairs) {
      _drawOsmLines(ctx, state.osm.stairPaths, 'rgba(245, 158, 11, 0.85)', 2.2, [2, 2], bounds, state, view.cx, view.cy, view.scale);
    }
  }

  function _drawSafeSpots(ctx, view) {
    var state = view.state;
    if (state.mode === 'gps' || !state.safeSpots || state.safeSpots.length === 0) return;
    for (var i = 0; i < state.safeSpots.length; i++) {
      var sp = state.safeSpots[i];
      var pos = _toRadarCoords(sp.x, sp.y, state, view.cx, view.cy, view.scale);
      var sr = Math.max(4, sp.radius * view.scale);
      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, sr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#bae6fd';
      ctx.font = '10px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(sp.name, pos.x, pos.y - sr - 4);
      ctx.restore();
    }
  }

  function _drawLinearRoute(ctx, view, params) {
    var state = view.state;
    var lr = state.linearRoute;
    var hasDraft = Boolean(lr && lr.recording && lr.draftPoints.length >= 2);
    if (state.mode === 'indoor' || state.outdoorAreaMode !== 'linear' || (!params.hasActiveLinearRoute && !hasDraft)) return;
    var refOrig = state.gpsOrigin || lr.draftPoints[0] || (lr.activeRoute && lr.activeRoute.points[0]);
    var lrPts = hasDraft
      ? lr.draftPoints.map(function (p) { return view.gpsToMeters(p.lat, p.lon, refOrig); })
      : lr.localLine;
    if (!lrPts || lrPts.length < 2) return;
    ctx.save();
    ctx.strokeStyle = hasDraft ? '#fbbf24' : '#a78bfa';
    ctx.lineWidth = 2.5;
    ctx.setLineDash(hasDraft ? [6, 4] : []);
    ctx.beginPath();
    var p0 = _toRadarCoords(lrPts[0].x, lrPts[0].y, state, view.cx, view.cy, view.scale);
    ctx.moveTo(p0.x, p0.y);
    for (var li = 1; li < lrPts.length; li++) {
      var pi = _toRadarCoords(lrPts[li].x, lrPts[li].y, state, view.cx, view.cy, view.scale);
      ctx.lineTo(pi.x, pi.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    for (var idx = 0; idx < lrPts.length; idx++) {
      var pt = _toRadarCoords(lrPts[idx].x, lrPts[idx].y, state, view.cx, view.cy, view.scale);
      ctx.fillStyle = hasDraft ? '#fbbf24' : '#c4b5fd';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = 'bold 9px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(String(idx + 1), pt.x, pt.y - 6);
    }
    ctx.restore();
  }

  function _drawCustomZonePoly(ctx, view) {
    var state = view.state;
    var cz = state.customZone;
    var isDraft = cz.phase === 'recording' && cz.draftCorners.length >= 2;
    var refOrigC = state.gpsOrigin || cz.draftCorners[0] || (cz.activeZone && cz.activeZone.home);
    var pts = isDraft
      ? cz.draftCorners.map(function (c) { return view.gpsToMeters(c.lat, c.lon, refOrigC); })
      : cz.localPoly;
    if (!pts || pts.length < 2) return;
    ctx.save();
    ctx.strokeStyle = isDraft ? '#fbbf24' : '#34d399';
    ctx.fillStyle = isDraft ? 'rgba(251, 191, 36, 0.10)' : 'rgba(52, 211, 153, 0.14)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    var p0 = _toRadarCoords(pts[0].x, pts[0].y, state, view.cx, view.cy, view.scale);
    ctx.moveTo(p0.x, p0.y);
    for (var ci = 1; ci < pts.length; ci++) {
      var pi = _toRadarCoords(pts[ci].x, pts[ci].y, state, view.cx, view.cy, view.scale);
      ctx.lineTo(pi.x, pi.y);
    }
    if (!isDraft && pts.length >= 3) {
      ctx.closePath();
      ctx.fill();
    }
    ctx.stroke();
    ctx.setLineDash([]);
    for (var idx = 0; idx < pts.length; idx++) {
      var pt = _toRadarCoords(pts[idx].x, pts[idx].y, state, view.cx, view.cy, view.scale);
      ctx.fillStyle = isDraft ? '#fbbf24' : '#34d399';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (pts.length <= 12) {
        ctx.font = 'bold 9px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText(String(idx + 1), pt.x, pt.y - 6);
      }
    }
    ctx.restore();
  }

  function _drawPortalOrHome(ctx, view, params, homePos) {
    if (params.isHomePortalActive) {
      var carrying = Boolean(view.state.carriedCreatures && view.state.carriedCreatures.length > 0);
      var pR = Math.max(8, view.portalR * view.scale);
      var pulse = carrying ? (0.55 + 0.35 * Math.sin(view.now / 260)) : 0.35;
      ctx.save();
      ctx.fillStyle = 'rgba(251, 191, 36, ' + (carrying ? 0.24 : 0.12) + ')';
      ctx.strokeStyle = 'rgba(251, 191, 36, ' + pulse + ')';
      ctx.lineWidth = carrying ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.arc(homePos.x, homePos.y, pR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 13px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText('✦', homePos.x, homePos.y + 5);
      ctx.restore();
    } else if (params.homeAnchorEnabled) {
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 14px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText('⌂', homePos.x, homePos.y + 5);
    }
  }

  function _drawBoundaryAndHome(ctx, view, params) {
    var state = view.state;
    var homePos = _toRadarCoords(state.parkCenter.x, state.parkCenter.y, state, view.cx, view.cy, view.scale);
    var hasCustomDraft = Boolean(state.customZone && state.customZone.draftCorners.length >= 2);
    var drawCustomPoly = state.mode !== 'indoor' && state.outdoorAreaMode === 'custom' && (params.hasActiveCustomZone || hasCustomDraft);
    if (drawCustomPoly) {
      _drawCustomZonePoly(ctx, view);
    } else if (params.isIndoorRoomActive && state.indoorRoom && state.indoorRoom.halfW > 0 && state.indoorRoom.halfL > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 2;
      var rw = state.indoorRoom.halfW * 2 * view.scale;
      var rl = state.indoorRoom.halfL * 2 * view.scale;
      ctx.strokeRect(homePos.x - rw / 2, homePos.y - rl / 2, rw, rl);
      ctx.restore();
    } else {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(homePos.x, homePos.y, view.activeR * view.scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    _drawPortalOrHome(ctx, view, params, homePos);
  }

  function _drawStaticGuides(ctx, view, headRad) {
    // Outer play-radius ring label
    ctx.fillStyle = '#475569';
    ctx.font = '10px system-ui';
    ctx.textAlign = 'left';
    var radLabel = (view.state.mode === 'indoor' ? view.activeR.toFixed(1) : Math.round(view.activeR)) + 'm';
    ctx.fillText(radLabel, view.cx + view.activeR * view.scale - 26, view.cy - 6);

    // Capture ring
    ctx.strokeStyle = 'rgba(34, 197, 94, 0.4)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(view.cx, view.cy, view.capR * view.scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Compass cardinals
    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 12px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(view.cardinals[0], view.cx, 15);
    ctx.fillText(view.cardinals[4], view.cx, view.h - 5);
    ctx.fillText(view.cardinals[2], view.w - 12, view.cy + 4);
    ctx.fillText(view.cardinals[6], 12, view.cy + 4);

    // Player facing cone
    var coneHalf = (15 * Math.PI) / 180;
    ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.beginPath();
    ctx.moveTo(view.cx, view.cy);
    ctx.arc(view.cx, view.cy, view.maxRangeM * view.scale, headRad - coneHalf, headRad + coneHalf);
    ctx.closePath();
    ctx.fill();
  }

  function _drawTargetTimer(ctx, tg, px, py) {
    var remFrac = Math.max(0, 1 - (tg.elapsedSec || 0) / tg.timeLimitSec);
    ctx.beginPath();
    ctx.arc(px, py, 14, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * remFrac);
    ctx.strokeStyle = remFrac > 0.4 ? '#4ade80' : remFrac > 0.2 ? '#f59e0b' : '#ef4444';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    if (remFrac <= 0.2) {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.PI / 4);
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(-13, -13, 26, 26);
      ctx.restore();
    }
  }

  function _drawSingleTarget(ctx, tg, view) {
    var pos = _toRadarCoords(tg.x, tg.y, view.state, view.cx, view.cy, view.scale);
    var px = pos.x;
    var py = pos.y;
    var showRipple = !tg.found && tg.lastRippleAt && (view.now - tg.lastRippleAt < 1100);
    if (showRipple) {
      var p = (view.now - tg.lastRippleAt) / 1100;
      ctx.save();
      ctx.globalAlpha = 0.75 * (1 - p);
      ctx.strokeStyle = tg.arch.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 8 + p * 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(px, py, tg.found ? 6 : 11, 0, Math.PI * 2);
    ctx.fillStyle = tg.found ? '#334155' : tg.arch.color;
    ctx.fill();
    if (view.nearest && view.nearest.target === tg && !tg.found) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    if (!tg.found && tg.arch.icon) {
      ctx.font = '13px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(tg.arch.icon, px, py + 4.5);
    }
    var showTimer = !tg.found && view.state.tutorialStep === 0 && !tg.noTimeout && !view.rulesNow.calmMode && view.rulesNow.level >= 2 && tg.timeLimitSec > 0;
    if (showTimer) _drawTargetTimer(ctx, tg, px, py);
    if (!tg.found && tg.arch && tg.arch.names && tg.arch.names[view.state.lang]) {
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 11px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(tg.arch.names[view.state.lang].split(/[\s-]/)[0], px, py - 16);
    }
  }

  function _drawTargets(ctx, view) {
    var targets = view.state.targets || [];
    for (var i = 0; i < targets.length; i++) {
      _drawSingleTarget(ctx, targets[i], view);
    }
  }

  function _drawPlayerMarker(ctx, cx, cy, headRad) {
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(headRad) * 18, cy + Math.sin(headRad) * 18);
    ctx.stroke();
  }

  function drawRadarFrame(params) {
    if (!params || !params.radarCtx || !params.radarCanvas || !params.state) return false;
    var radarCtx = params.radarCtx;
    var radarCanvas = params.radarCanvas;
    var activeR = Number.isFinite(params.activeRadiusM) ? params.activeRadiusM : 15;
    var w = radarCanvas.width;
    var h = radarCanvas.height;
    var maxRangeM = activeR * 1.1;
    var view = {
      state: params.state,
      nearest: params.nearest || null,
      activeR: activeR,
      capR: Number.isFinite(params.captureRadiusM) ? params.captureRadiusM : 2.5,
      portalR: Number.isFinite(params.portalRadiusM) ? params.portalRadiusM : 2.0,
      gpsToMeters: typeof params.gpsToMeters === 'function' ? params.gpsToMeters : function () { return { x: 0, y: 0 }; },
      now: Number.isFinite(params.nowMs) ? params.nowMs : ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()),
      cardinals: Array.isArray(params.cardinals) && params.cardinals.length >= 7 ? params.cardinals : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],
      rulesNow: params.rules || { calmMode: false, level: 1 },
      w: w,
      h: h,
      cx: w / 2,
      cy: h / 2,
      maxRangeM: maxRangeM,
      scale: (w * 0.44) / Math.max(0.5, maxRangeM)
    };
    var headRad = ((view.state.player.heading - 90) * Math.PI) / 180;

    radarCtx.clearRect(0, 0, w, h);
    _drawRangeRings(radarCtx, view.cx, view.cy, view.activeR, view.scale);
    _drawOsmOverlays(radarCtx, view);
    _drawSafeSpots(radarCtx, view);
    _drawLinearRoute(radarCtx, view, params);
    _drawBoundaryAndHome(radarCtx, view, params);
    _drawStaticGuides(radarCtx, view, headRad);
    _drawTargets(radarCtx, view);
    _drawPlayerMarker(radarCtx, view.cx, view.cy, headRad);
    return true;
  }

  var api = { drawRadarFrame: drawRadarFrame };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.HljodleitRadarRenderer = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

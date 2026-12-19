// =========================================================================
// HljodleitRadarRenderer
// Pure 2D canvas radar renderer for Hljóðleit / SoundSeekers (optional visual/sighted helper).
// Zero external dependencies, zero state mutation, testable in Node with mock 2D context.
// =========================================================================
(function (root) {
  'use strict';

  function drawRadarFrame(params) {
    if (!params || !params.radarCtx || !params.radarCanvas || !params.state) return false;
    var radarCtx = params.radarCtx;
    var radarCanvas = params.radarCanvas;
    var state = params.state;
    var nearest = params.nearest || null;
    var activeR = Number.isFinite(params.activeRadiusM) ? params.activeRadiusM : 15;
    var capR = Number.isFinite(params.captureRadiusM) ? params.captureRadiusM : 2.5;
    var portalR = Number.isFinite(params.portalRadiusM) ? params.portalRadiusM : 2.0;
    var gpsToMeters = typeof params.gpsToMeters === 'function' ? params.gpsToMeters : function () { return { x: 0, y: 0 }; };
    var now = Number.isFinite(params.nowMs) ? params.nowMs : ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now());
    var cardinals = Array.isArray(params.cardinals) && params.cardinals.length >= 7 ? params.cardinals : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    var rulesNow = params.rules || { calmMode: false, level: 1 };

    var w = radarCanvas.width;
    var h = radarCanvas.height;
    var cx = w / 2;
    var cy = h / 2;
    var maxRangeM = activeR * 1.1;
    var scale = (w * 0.44) / Math.max(0.5, maxRangeM);

    radarCtx.clearRect(0, 0, w, h);

    // Scaled range rings centered on player (25%, 50%, 75%, 100% of play radius)
    radarCtx.strokeStyle = '#1e293b';
    radarCtx.lineWidth = 1;
    [0.25, 0.5, 0.75, 1.0].forEach(function (frac) {
      var r = activeR * frac;
      radarCtx.beginPath();
      radarCtx.arc(cx, cy, r * scale, 0, Math.PI * 2);
      radarCtx.stroke();
    });

    // OpenStreetMap parks, paths & hazard outlines (outdoor)
    if (state.mode !== 'indoor' && state.osm && state.osm.active && state.osm.mode !== 'off') {
      var halfWorldX = (w / 2) / Math.max(1e-6, scale) + 2;
      var halfWorldY = (h / 2) / Math.max(1e-6, scale) + 2;
      var vMinX = state.player.x - halfWorldX;
      var vMaxX = state.player.x + halfWorldX;
      var vMinY = state.player.y - halfWorldY;
      var vMaxY = state.player.y + halfWorldY;
      var intersectsViewport = function (pts) {
        var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (var i = 0; i < pts.length; i++) {
          var p = pts[i];
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
        return !(maxX < vMinX || minX > vMaxX || maxY < vMinY || minY > vMaxY);
      };
      var toRx = function (wx) { return cx + (wx - state.player.x) * scale; };
      var toRy = function (wy) { return cy - (wy - state.player.y) * scale; };
      var drawPoly = function (poly, fill, stroke) {
        if (!poly || poly.length < 3 || !intersectsViewport(poly)) return;
        radarCtx.beginPath();
        radarCtx.moveTo(toRx(poly[0].x), toRy(poly[0].y));
        for (var i = 1; i < poly.length; i++) radarCtx.lineTo(toRx(poly[i].x), toRy(poly[i].y));
        radarCtx.closePath();
        if (fill) { radarCtx.fillStyle = fill; radarCtx.fill(); }
        if (stroke) { radarCtx.strokeStyle = stroke; radarCtx.lineWidth = 1; radarCtx.stroke(); }
      };
      var drawLines = function (lines, stroke, width, dash) {
        if (!lines || !lines.length) return;
        radarCtx.save();
        radarCtx.setLineDash(dash || []);
        radarCtx.strokeStyle = stroke;
        radarCtx.lineWidth = width || 1.5;
        radarCtx.beginPath();
        var drewAny = false;
        for (var li = 0; li < lines.length; li++) {
          var line = lines[li];
          if (!line || line.length < 2 || !intersectsViewport(line)) continue;
          drewAny = true;
          radarCtx.moveTo(toRx(line[0].x), toRy(line[0].y));
          for (var i = 1; i < line.length; i++) radarCtx.lineTo(toRx(line[i].x), toRy(line[i].y));
        }
        if (drewAny) radarCtx.stroke();
        radarCtx.restore();
      };
      (state.osm.parks || []).forEach(function (p) { drawPoly(p, 'rgba(34, 197, 94, 0.14)', 'rgba(34, 197, 94, 0.35)'); });
      (state.osm.hazards || []).forEach(function (hz) { drawPoly(hz, 'rgba(239, 68, 68, 0.20)', 'rgba(239, 68, 68, 0.45)'); });
      drawLines(state.osm.paths, 'rgba(203, 213, 225, 0.55)', 1.5, [3, 3]);
      drawLines(state.osm.streetLines, 'rgba(248, 113, 113, 0.72)', 2.0, []);
      if (state.osm.avoidStairs) {
        drawLines(state.osm.stairPaths, 'rgba(245, 158, 11, 0.85)', 2.2, [2, 2]);
      }
    }

    // User-defined indoor Safe Spots with custom radii (never drawn on outdoor GPS radar)
    if (state.mode !== 'gps' && state.safeSpots && state.safeSpots.length > 0) {
      state.safeSpots.forEach(function (sp) {
        var sx = cx + (sp.x - state.player.x) * scale;
        var sy = cy - (sp.y - state.player.y) * scale;
        var sr = Math.max(4, sp.radius * scale);
        radarCtx.save();
        radarCtx.fillStyle = 'rgba(56, 189, 248, 0.12)';
        radarCtx.strokeStyle = '#38bdf8';
        radarCtx.lineWidth = 1.5;
        radarCtx.setLineDash([4, 4]);
        radarCtx.beginPath();
        radarCtx.arc(sx, sy, sr, 0, Math.PI * 2);
        radarCtx.fill();
        radarCtx.stroke();
        radarCtx.setLineDash([]);
        radarCtx.fillStyle = '#bae6fd';
        radarCtx.font = '10px system-ui';
        radarCtx.textAlign = 'center';
        radarCtx.fillText(sp.name, sx, sy - sr - 4);
        radarCtx.restore();
      });
    }

    // Recorded Linear Trail Route outline + turn waypoints
    if (state.mode !== 'indoor' && state.outdoorAreaMode === 'linear' && (params.hasActiveLinearRoute || (state.linearRoute && state.linearRoute.recording && state.linearRoute.draftPoints.length >= 2))) {
      var isDraftLr = state.linearRoute.recording && state.linearRoute.draftPoints.length >= 2;
      var refOrig = state.gpsOrigin || state.linearRoute.draftPoints[0] || (state.linearRoute.activeRoute && state.linearRoute.activeRoute.points[0]);
      var lrPts = isDraftLr
        ? state.linearRoute.draftPoints.map(function (p) { return gpsToMeters(p.lat, p.lon, refOrig); })
        : state.linearRoute.localLine;
      if (lrPts && lrPts.length >= 2) {
        radarCtx.save();
        radarCtx.strokeStyle = isDraftLr ? '#fbbf24' : '#a78bfa';
        radarCtx.lineWidth = 2.5;
        radarCtx.setLineDash(isDraftLr ? [6, 4] : []);
        radarCtx.beginPath();
        radarCtx.moveTo(cx + (lrPts[0].x - state.player.x) * scale, cy - (lrPts[0].y - state.player.y) * scale);
        for (var li = 1; li < lrPts.length; li++) {
          radarCtx.lineTo(cx + (lrPts[li].x - state.player.x) * scale, cy - (lrPts[li].y - state.player.y) * scale);
        }
        radarCtx.stroke();
        radarCtx.setLineDash([]);
        lrPts.forEach(function (pt, idx) {
          var px = cx + (pt.x - state.player.x) * scale;
          var py = cy - (pt.y - state.player.y) * scale;
          radarCtx.fillStyle = isDraftLr ? '#fbbf24' : '#c4b5fd';
          radarCtx.beginPath();
          radarCtx.arc(px, py, 3.2, 0, Math.PI * 2);
          radarCtx.fill();
          radarCtx.font = 'bold 9px system-ui';
          radarCtx.textAlign = 'center';
          radarCtx.fillText(String(idx + 1), px, py - 6);
        });
        radarCtx.restore();
      }
    }

    // True park boundary & Home-Base Anchor marker centered at parkCenter
    var homePx = cx + (state.parkCenter.x - state.player.x) * scale;
    var homePy = cy - (state.parkCenter.y - state.player.y) * scale;
    var drawCustomPoly = state.mode !== 'indoor' && state.outdoorAreaMode === 'custom' && (params.hasActiveCustomZone || (state.customZone && state.customZone.draftCorners.length >= 2));
    if (drawCustomPoly) {
      var isDraft = state.customZone.phase === 'recording' && state.customZone.draftCorners.length >= 2;
      var refOrigC = state.gpsOrigin || state.customZone.draftCorners[0] || (state.customZone.activeZone && state.customZone.activeZone.home);
      var pts = isDraft
        ? state.customZone.draftCorners.map(function (c) { return gpsToMeters(c.lat, c.lon, refOrigC); })
        : state.customZone.localPoly;
      if (pts && pts.length >= 2) {
        radarCtx.save();
        radarCtx.strokeStyle = isDraft ? '#fbbf24' : '#34d399';
        radarCtx.fillStyle = isDraft ? 'rgba(251, 191, 36, 0.10)' : 'rgba(52, 211, 153, 0.14)';
        radarCtx.lineWidth = 2;
        radarCtx.setLineDash([6, 4]);
        radarCtx.beginPath();
        radarCtx.moveTo(cx + (pts[0].x - state.player.x) * scale, cy - (pts[0].y - state.player.y) * scale);
        for (var ci = 1; ci < pts.length; ci++) {
          radarCtx.lineTo(cx + (pts[ci].x - state.player.x) * scale, cy - (pts[ci].y - state.player.y) * scale);
        }
        if (!isDraft && pts.length >= 3) {
          radarCtx.closePath();
          radarCtx.fill();
        }
        radarCtx.stroke();
        radarCtx.setLineDash([]);
        pts.forEach(function (pt, idx) {
          var px = cx + (pt.x - state.player.x) * scale;
          var py = cy - (pt.y - state.player.y) * scale;
          radarCtx.fillStyle = isDraft ? '#fbbf24' : '#34d399';
          radarCtx.beginPath();
          radarCtx.arc(px, py, 3.5, 0, Math.PI * 2);
          radarCtx.fill();
          if (pts.length <= 12) {
            radarCtx.font = 'bold 9px system-ui';
            radarCtx.textAlign = 'center';
            radarCtx.fillText(String(idx + 1), px, py - 6);
          }
        });
        radarCtx.restore();
      }
    } else if (params.isIndoorRoomActive && state.indoorRoom && state.indoorRoom.halfW > 0 && state.indoorRoom.halfL > 0) {
      radarCtx.save();
      radarCtx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      radarCtx.setLineDash([5, 4]);
      radarCtx.lineWidth = 2;
      var rw = state.indoorRoom.halfW * 2 * scale;
      var rl = state.indoorRoom.halfL * 2 * scale;
      radarCtx.strokeRect(homePx - rw / 2, homePy - rl / 2, rw, rl);
      radarCtx.restore();
    } else {
      radarCtx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
      radarCtx.setLineDash([5, 5]);
      radarCtx.beginPath();
      radarCtx.arc(homePx, homePy, activeR * scale, 0, Math.PI * 2);
      radarCtx.stroke();
      radarCtx.setLineDash([]);
    }

    if (params.isHomePortalActive) {
      var carrying = state.carriedCreatures && state.carriedCreatures.length > 0;
      var pR = Math.max(8, portalR * scale);
      var pulse = carrying ? (0.55 + 0.35 * Math.sin(now / 260)) : 0.35;
      radarCtx.save();
      radarCtx.fillStyle = 'rgba(251, 191, 36, ' + (carrying ? 0.24 : 0.12) + ')';
      radarCtx.strokeStyle = 'rgba(251, 191, 36, ' + pulse + ')';
      radarCtx.lineWidth = carrying ? 2.5 : 1.5;
      radarCtx.beginPath();
      radarCtx.arc(homePx, homePy, pR, 0, Math.PI * 2);
      radarCtx.fill();
      radarCtx.stroke();
      radarCtx.fillStyle = '#fde68a';
      radarCtx.font = 'bold 13px system-ui';
      radarCtx.textAlign = 'center';
      radarCtx.fillText('✦', homePx, homePy + 5);
      radarCtx.restore();
    } else if (params.homeAnchorEnabled) {
      radarCtx.fillStyle = '#38bdf8';
      radarCtx.font = 'bold 14px system-ui';
      radarCtx.textAlign = 'center';
      radarCtx.fillText('⌂', homePx, homePy + 5);
    }

    // Outer play-radius ring label
    radarCtx.fillStyle = '#475569';
    radarCtx.font = '10px system-ui';
    radarCtx.textAlign = 'left';
    radarCtx.fillText((state.mode === 'indoor' ? activeR.toFixed(1) : Math.round(activeR)) + 'm', cx + activeR * scale - 26, cy - 6);

    // Capture ring
    radarCtx.strokeStyle = 'rgba(34, 197, 94, 0.4)';
    radarCtx.setLineDash([4, 4]);
    radarCtx.beginPath();
    radarCtx.arc(cx, cy, capR * scale, 0, Math.PI * 2);
    radarCtx.stroke();
    radarCtx.setLineDash([]);

    // Compass cardinals
    radarCtx.fillStyle = '#64748b';
    radarCtx.font = 'bold 12px system-ui';
    radarCtx.textAlign = 'center';
    radarCtx.fillText(cardinals[0], cx, 15);
    radarCtx.fillText(cardinals[4], cx, h - 5);
    radarCtx.fillText(cardinals[2], w - 12, cy + 4);
    radarCtx.fillText(cardinals[6], 12, cy + 4);

    // Player facing cone
    var headRad = ((state.player.heading - 90) * Math.PI) / 180;
    var coneHalf = (15 * Math.PI) / 180;
    radarCtx.fillStyle = 'rgba(56, 189, 248, 0.16)';
    radarCtx.beginPath();
    radarCtx.moveTo(cx, cy);
    radarCtx.arc(cx, cy, maxRangeM * scale, headRad - coneHalf, headRad + coneHalf);
    radarCtx.closePath();
    radarCtx.fill();

    // Creatures + expanding acoustic ripple waves + short-name labels
    (state.targets || []).forEach(function (tg) {
      var px = cx + (tg.x - state.player.x) * scale;
      var py = cy - (tg.y - state.player.y) * scale;

      if (!tg.found && tg.lastRippleAt && now - tg.lastRippleAt < 1100) {
        var p = (now - tg.lastRippleAt) / 1100;
        var ripR = 8 + p * 26;
        radarCtx.save();
        radarCtx.globalAlpha = 0.75 * (1 - p);
        radarCtx.strokeStyle = tg.arch.color;
        radarCtx.lineWidth = 2;
        radarCtx.beginPath();
        radarCtx.arc(px, py, ripR, 0, Math.PI * 2);
        radarCtx.stroke();
        radarCtx.restore();
      }

      radarCtx.beginPath();
      radarCtx.arc(px, py, tg.found ? 6 : 11, 0, Math.PI * 2);
      radarCtx.fillStyle = tg.found ? '#334155' : tg.arch.color;
      radarCtx.fill();
      if (nearest && nearest.target === tg && !tg.found) {
        radarCtx.strokeStyle = '#ffffff';
        radarCtx.lineWidth = 2.5;
        radarCtx.stroke();
      }

      if (!tg.found && tg.arch.icon) {
        radarCtx.font = '13px system-ui';
        radarCtx.textAlign = 'center';
        radarCtx.fillText(tg.arch.icon, px, py + 4.5);
      }

      if (!tg.found && state.tutorialStep === 0 && !tg.noTimeout && !rulesNow.calmMode && rulesNow.level >= 2 && tg.timeLimitSec > 0) {
        var remFrac = Math.max(0, 1 - (tg.elapsedSec || 0) / tg.timeLimitSec);
        radarCtx.beginPath();
        radarCtx.arc(px, py, 14, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * remFrac);
        radarCtx.strokeStyle = remFrac > 0.4 ? '#4ade80' : remFrac > 0.2 ? '#f59e0b' : '#ef4444';
        radarCtx.lineWidth = 2.5;
        radarCtx.stroke();
        if (remFrac <= 0.2) {
          radarCtx.save();
          radarCtx.translate(px, py);
          radarCtx.rotate(Math.PI / 4);
          radarCtx.strokeStyle = '#fde047';
          radarCtx.lineWidth = 1.8;
          radarCtx.strokeRect(-13, -13, 26, 26);
          radarCtx.restore();
        }
      }

      if (!tg.found && tg.arch && tg.arch.names && tg.arch.names[state.lang]) {
        radarCtx.fillStyle = '#e2e8f0';
        radarCtx.font = 'bold 11px system-ui';
        radarCtx.textAlign = 'center';
        radarCtx.fillText(tg.arch.names[state.lang].split(/[\s-]/)[0], px, py - 16);
      }
    });

    // Player dot + arrow
    radarCtx.fillStyle = '#38bdf8';
    radarCtx.beginPath();
    radarCtx.arc(cx, cy, 6, 0, Math.PI * 2);
    radarCtx.fill();
    radarCtx.strokeStyle = '#ffffff';
    radarCtx.lineWidth = 2.5;
    radarCtx.beginPath();
    radarCtx.moveTo(cx, cy);
    radarCtx.lineTo(cx + Math.cos(headRad) * 18, cy + Math.sin(headRad) * 18);
    radarCtx.stroke();
    return true;
  }

  var api = { drawRadarFrame: drawRadarFrame };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.HljodleitRadarRenderer = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

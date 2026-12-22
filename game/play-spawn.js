/**
 * @module game/play-spawn
 * Creature spawning, spread protocol, safe spots, indoor placement recovery, and escape handling.
 *
 * Extracted in Assignment 8D Wave 5A (ADR-001 flat two-tier UMD layout).
 */
(function (root) {
  'use strict';

function _buildWorldContext(d, extra = {}) {
    return Object.assign({
      rand: d.rand,
      isPointSafe: d.isPointSafe,
      isPointHazardSafe: (x, y, forSpawn = true) => d.isPointSafe(x, y, forSpawn, false),
      isIndoor: d.state.mode === 'indoor',
      outdoorAreaMode: d.state.outdoorAreaMode || 'radius',
      captureRadiusM: d.captureRadius(),
      activeRadiusM: d.activePlayRadiusM(),
      playRadiusM: d.state.playRadiusM,
      spawnRange: d.getOutdoorSpawnRange(),
      homeCenter: d.state.parkCenter,
      playerPos: d.state.player,
      playerHeading: d.state.player.heading,
      safeSpots: d.state.mode === 'gps' ? [] : d.state.safeSpots,
      indoorRoom: d.isIndoorRoomActive() ? d.state.indoorRoom : null,
      osm: d.state.mode === 'indoor' ? null : d.state.osm,
      preSampledOsmPaths: d.state.mode === 'indoor' ? null : (Array.isArray(d.state.osm.sampledPaths) && d.state.osm.sampledPaths.length > 0 ? d.state.osm.sampledPaths : null),
      linearLine: d.hasActiveLinearRoute() ? d.state.linearRoute.localLine : null,
      customPoly: d.hasActiveCustomZone() ? d.state.customZone.localPoly : null,
      customMetrics: d.hasActiveCustomZone() ? d.state.customZone.metrics : null,
      maxActive: d.getActiveLevelRules().maxActive
    }, extra);
  }

function _getSpreadProtocol(d, radiusM, count = d.CREATURES.length) {
    return d.AudioWorld.computeSpreadProtocol({
      radiusM,
      count,
      captureRadiusM: d.captureRadius(),
      isIndoor: d.state.mode === 'indoor',
      outdoorAreaMode: d.state.outdoorAreaMode || 'radius',
      spawnRange: d.getOutdoorSpawnRange()
    });
  }

function _pickOutdoorPosition(d, anchor, others = [], opts = {}) {
    return d.AudioWorld.pickOutdoorPosition(anchor, others, _buildWorldContext(d, opts));
  }

function _clampToRing(d, pt, center, minR, maxR) {
    return d.Geo.clampToRing(pt, center, minR, maxR, d.rand);
  }

function _computeSpreadPositions(d, count, center, protocol) {
    return d.AudioWorld.computeSpreadPositions(count, center, protocol, _buildWorldContext(d));
  }

function _pickScurryPosition(d, movingTarget, protocol) {
    const others = d.state.targets.filter((tg) => !tg.found && tg !== movingTarget);
    return d.AudioWorld.pickScurryPosition(others, protocol, _buildWorldContext(d));
  }

function _isPointInsideIndoorPlacementBounds(d, x, y) {
    const center = d.state.parkCenter || { x: 0, y: 0 };
    if (d.isIndoorRoomActive()) {
      const bhw = Math.min(d.state.indoorRoom.halfW * 0.90, Math.max(0.25, d.state.indoorRoom.halfW * 0.90));
      const bhl = Math.min(d.state.indoorRoom.halfL * 0.90, Math.max(0.25, d.state.indoorRoom.halfL * 0.90));
      return Math.abs(x - center.x) <= bhw + 1e-6 && Math.abs(y - center.y) <= bhl + 1e-6;
    }
    const r = Number(d.state.indoorRadiusM);
    if (!Number.isFinite(r) || r < 2 || r > 20) return false;
    const maxSafeR = Math.max(0.25, r * 0.90);
    return Math.hypot(x - center.x, y - center.y) <= maxSafeR + 1e-6;
  }

function _disconnectAndPruneTargets(d, shouldRemove) {
    d.state.targets = d.state.targets.filter((tg) => {
      if (!shouldRemove(tg)) return true;
      if (tg.panner) tg.panner.disconnect();
      return false;
    });
  }

function _enterIndoorNoValidPlacementRecovery(d, opts = {}) {
    d.state.running = false;
    d.state.pendingRespawns = [];
    d.state.deferredPortalRespawn = null;
    d.state.emptyHuntElapsedSec = 0;
    d.stopTickLoop();
    d.btnStart.classList.remove('warn');
    d.btnStart.classList.add('primary');
    d.btnAnnounce.disabled = true;
    d.setLabelWithIcon(d.btnStart, d.state.toneStyle === 'explorer' ? d.t().explorerStartBtn : d.t().start);
    if (opts.clearUnfound) {
      _disconnectAndPruneTargets(d, (tg) => !tg.found);
    }
    d.syncSessionControlRow();
    const hasSafeSpots = Array.isArray(d.state.safeSpots) && d.state.safeSpots.length > 0;
    const msg = hasSafeSpots
      ? (d.t().msgNoSafeSpawnRecover || d.t().msgNoSafeSpawn)
      : (opts.fallbackMsg || d.t().msgInvalidIndoorCalibration);
    if (d.startPromptCard && (!opts.skipPrompt)) {
      d.openStartPrompt({
        initialIndoorView: 'configure',
        silent: true,
        initialAnnouncement: (opts.announce !== false && msg) ? msg : null
      });
    } else if (opts.announce !== false && msg) {
      d.speakSystem(msg, true);
    }
  }

function _isIndoorTargetPlacementValid(d, tg, px, py, capR, checkCaptureRadius) {
    if (!_isPointInsideIndoorPlacementBounds(d, tg.x, tg.y) || !d.isPointSafe(tg.x, tg.y, true)) return false;
    if (checkCaptureRadius && Math.hypot(tg.x - px, tg.y - py) <= capR) return false;
    return true;
  }

function _reconcileStandardIndoorTargets(d, invalidTargets, validTargets, activeCount, px, py, capR, opts) {
    const protocol = _getSpreadProtocol(d, d.activePlayRadiusM(), Math.max(2, activeCount));
    const ctx = _buildWorldContext(d);
    const occupied = validTargets.map((tg) => ({ x: tg.x, y: tg.y }));
    const unplaceable = new Set();

    for (const tg of invalidTargets) {
      const nextPos = d.AudioWorld.pickScurryPosition(occupied, protocol, ctx);
      const validNext = nextPos && _isPointInsideIndoorPlacementBounds(d, nextPos.x, nextPos.y) && d.isPointSafe(nextPos.x, nextPos.y, true);
      if (!validNext) {
        unplaceable.add(tg);
        continue;
      }
      if (opts.checkCaptureRadius && Math.hypot(nextPos.x - px, nextPos.y - py) <= capR) {
        // Only keep creature at current valid spot if no point exists beyond enlarged capture radius
        if (_isPointInsideIndoorPlacementBounds(d, tg.x, tg.y) && d.isPointSafe(tg.x, tg.y, true)) continue;
      }
      if (d.state.activeRiddle && d.state.activeRiddle.target === tg) d.closeRiddle();
      tg.x = nextPos.x;
      tg.y = nextPos.y;
      tg._lastSafeX = nextPos.x;
      tg._lastSafeY = nextPos.y;
      occupied.push({ x: nextPos.x, y: nextPos.y });
    }

    if (unplaceable.size > 0) {
      if (d.state.activeRiddle && unplaceable.has(d.state.activeRiddle.target)) d.closeRiddle();
      _disconnectAndPruneTargets(d, (tg) => unplaceable.has(tg));
    }
  }

function _reconcileIndoorTargetsAfterConfigChange(d, opts = {}) {
    if (d.state.mode !== 'indoor' || d.state.tutorialStep > 0) return;
    const activeTargets = d.state.targets.filter((tg) => !tg.found);
    if (activeTargets.length === 0) return;
    const capR = d.captureRadius();
    const px = Number.isFinite(d.state.player.x) ? d.state.player.x : 0;
    const py = Number.isFinite(d.state.player.y) ? d.state.player.y : 0;
    const isTargetValid = (tg) => _isIndoorTargetPlacementValid(d, tg, px, py, capR, opts.checkCaptureRadius);
    const invalidTargets = activeTargets.filter((tg) => !isTargetValid(tg));
    if (invalidTargets.length === 0) return;

    if (d.state.introHunt && d.state.introHunt.active) {
      const pos = _computeIntroductoryIndoorPosition(d);
      if (!pos) {
        if (d.state.activeRiddle) d.closeRiddle();
        _enterIndoorNoValidPlacementRecovery(d, { clearUnfound: true, announce: opts.announce !== false });
        return;
      }
      if (d.state.activeRiddle && d.state.activeRiddle.target === invalidTargets[0]) d.closeRiddle();
      invalidTargets[0].x = pos.x;
      invalidTargets[0].y = pos.y;
      return;
    }

    const validTargets = activeTargets.filter((tg) => isTargetValid(tg));
    _reconcileStandardIndoorTargets(d, invalidTargets, validTargets, activeTargets.length, px, py, capR, opts);

    if (d.state.targets.filter((tg) => !tg.found).length === 0) {
      _enterIndoorNoValidPlacementRecovery(d, { clearUnfound: true, announce: opts.announce !== false });
    }
  }

function _sampleSafeSpotCandidates(safeSpots) {
    const samples = [];
    for (const sp of safeSpots) {
      if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.y) || !Number.isFinite(sp.radius) || sp.radius <= 0) continue;
      samples.push({ x: sp.x, y: sp.y });
      for (const frac of [0.35, 0.7, 0.95]) {
        for (let deg = 0; deg < 360; deg += 30) {
          const rad = (deg * Math.PI) / 180;
          samples.push({
            x: sp.x + Math.sin(rad) * sp.radius * frac,
            y: sp.y + Math.cos(rad) * sp.radius * frac
          });
        }
      }
    }
    return samples;
  }

function _pickValidSafeSpotFallback(d, px, py, capR) {
    const hasSafeSpots = d.state.mode === 'indoor' && Array.isArray(d.state.safeSpots) && d.state.safeSpots.length > 0;
    if (!hasSafeSpots) return null;
    const samples = _sampleSafeSpotCandidates(d.state.safeSpots);
    let bestSpotPt = null;
    let bestSpotDist = -1;
    for (const pt of samples) {
      if (!_isPointInsideIndoorPlacementBounds(d, pt.x, pt.y)) continue;
      if (!d.isPointSafe(pt.x, pt.y, true)) continue;
      const dPlayer = Math.hypot(pt.x - px, pt.y - py);
      if (dPlayer > bestSpotDist) {
        bestSpotDist = dPlayer;
        bestSpotPt = pt;
      }
    }
    return bestSpotDist > capR ? bestSpotPt : null;
  }

function _pickBestIndoorCandidate(d, candidates, px, py, capR) {
    let best = null;
    let bestDistFromPlayer = -1;
    for (const pt of candidates) {
      if (!d.isPointSafe(pt.x, pt.y, true)) continue;
      const dPlayer = Math.hypot(pt.x - px, pt.y - py);
      if (dPlayer > capR + 0.01) return pt;
      if (dPlayer > bestDistFromPlayer) {
        bestDistFromPlayer = dPlayer;
        best = pt;
      }
    }
    if (bestDistFromPlayer > capR) return best;
    return _pickValidSafeSpotFallback(d, px, py, capR);
  }

function _computeIndoorRoomIntroPosition(d, center, px, py, capR, baseHeading) {
    const safeHalfW = Math.max(0, d.state.indoorRoom.halfW * 0.90);
    const safeHalfL = Math.max(0, d.state.indoorRoom.halfL * 0.90);
    if (safeHalfW <= 0 || safeHalfL <= 0) return null;

    const candidates = [];
    const bearings = [
      baseHeading + 35,
      baseHeading - 35,
      baseHeading + 120,
      baseHeading - 120,
      45, 135, 225, 315, 0, 90, 180, 270
    ];
    for (const b of bearings) {
      const rad = (d.normalizeDeg(b) * Math.PI) / 180;
      const dx = Math.sin(rad);
      const dy = Math.cos(rad);
      const tX = Math.abs(dx) > 1e-6 ? safeHalfW / Math.abs(dx) : Infinity;
      const tY = Math.abs(dy) > 1e-6 ? safeHalfL / Math.abs(dy) : Infinity;
      const tMax = Math.min(tX, tY);
      if (!Number.isFinite(tMax) || tMax <= 0) continue;
      const desiredD = Math.min(tMax, Math.max(capR + 0.35, tMax * 0.72));
      for (const distCand of [desiredD, tMax]) {
        const cx = center.x + Math.max(-safeHalfW, Math.min(safeHalfW, dx * distCand));
        const cy = center.y + Math.max(-safeHalfL, Math.min(safeHalfL, dy * distCand));
        candidates.push({ x: cx, y: cy });
      }
    }
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        candidates.push({ x: center.x + sx * safeHalfW, y: center.y + sy * safeHalfL });
      }
    }
    return _pickBestIndoorCandidate(d, candidates, px, py, capR);
  }

function _computeIndoorRadiusIntroPosition(d, center, px, py, capR, baseHeading) {
    const r = Number(d.state.indoorRadiusM);
    if (!Number.isFinite(r) || r < 2 || r > 20) return null;
    const maxSafeR = r * 0.90;
    const desiredR = Math.min(maxSafeR, Math.max(capR + 0.35, r * 0.65));
    const bearings = [
      baseHeading + 35,
      baseHeading - 35,
      baseHeading + 145,
      baseHeading - 145,
      0, 90, 180, 270
    ];
    // If player is away from center (e.g., near a wall during Restart), also include opposite bearing from center
    const offX = px - center.x;
    const offY = py - center.y;
    if (Math.hypot(offX, offY) > 0.15) {
      bearings.unshift((Math.atan2(-offX, -offY) * 180) / Math.PI);
    }

    const candidates = [];
    for (const b of bearings) {
      const rad = (d.normalizeDeg(b) * Math.PI) / 180;
      for (const distCand of [desiredR, maxSafeR]) {
        const clampedD = Math.min(maxSafeR, distCand);
        candidates.push({
          x: center.x + Math.sin(rad) * clampedD,
          y: center.y + Math.cos(rad) * clampedD
        });
      }
    }
    return _pickBestIndoorCandidate(d, candidates, px, py, capR);
  }

function _computeIntroductoryIndoorPosition(d) {
    const center = d.state.parkCenter || { x: 0, y: 0 };
    const px = Number.isFinite(d.state.player.x) ? d.state.player.x : center.x;
    const py = Number.isFinite(d.state.player.y) ? d.state.player.y : center.y;
    const capR = d.captureRadius();
    const baseHeading = Number.isFinite(d.state.player.heading) ? d.state.player.heading : 0;

    if (d.isIndoorRoomActive()) {
      return _computeIndoorRoomIntroPosition(d, center, px, py, capR, baseHeading);
    }
    return _computeIndoorRadiusIntroPosition(d, center, px, py, capR, baseHeading);
  }

function _handleEmptySpawnRecovery(d) {
    if (d.state.mode === 'indoor') {
      _enterIndoorNoValidPlacementRecovery(d, { clearUnfound: true, fallbackMsg: d.t().msgNoSafeSpawnRecover || d.t().msgNoSafeSpawn });
      return;
    }
    d.state.running = false;
    d.state.pendingRespawns = [];
    d.state.deferredPortalRespawn = null;
    d.state.emptyHuntElapsedSec = 0;
    d.stopTickLoop();
    d.btnStart.classList.remove('warn');
    d.btnStart.classList.add('primary');
    d.btnAnnounce.disabled = true;
    d.setLabelWithIcon(d.btnStart, d.state.toneStyle === 'explorer' ? d.t().explorerStartBtn : d.t().start);
    d.syncSessionControlRow();
    if (!d.isBrowsingMenus()) {
      d.speakSystem(d.t().msgNoSafeSpawnRecover || d.t().msgNoSafeSpawn, true);
    }
  }

function _trySpawnIntroHuntTarget(d, rules) {
    if (!(d.state.introHunt && d.state.introHunt.active && d.state.mode === 'indoor' && d.state.tutorialStep === 0)) {
      return null;
    }
    const pipArch = d.getCreatureById('cricket');
    if (!pipArch) return null;
    const pos = _computeIntroductoryIndoorPosition(d);
    if (!pos) {
      _enterIndoorNoValidPlacementRecovery(d, { clearUnfound: true });
      return false;
    }
    d.state.targets.push(d.createTarget(pipArch, pos.x, pos.y, rules, {
      uid: `intro-${pipArch.id}-${d.nowEpoch()}`,
      lastPlayedAt: d.nowPerf() - pipArch.intervalMs + 250,
      noTimeout: true
    }));
    if (!d.isBrowsingMenus()) d.renderUI();
    d.resetRoundStats();
    return true;
  }

function _spawnParkTargets(d, announce = true, opts = {}) {
    d.clearTargets();
    if (!opts.keepBanner) d.dismissLevelBanner();
    if (d.state.mode === 'indoor') {
      if (!opts.keepParkCenter) d.state.parkCenter = { x: 0, y: 0 };
    } else if (!opts.keepParkCenter && !(d.state.outdoorAreaMode === 'custom' && d.hasActiveCustomZone())) {
      d.state.parkCenter = { x: d.state.player.x, y: d.state.player.y };
    }

    const rules = d.getActiveLevelRules();
    const introResult = _trySpawnIntroHuntTarget(d, rules);
    if (introResult !== null) return introResult;

    const ROUND_SIZE = Math.min(rules.maxActive, d.CREATURES.length);
    const col = d.loadCollection();
    const undiscovered = d.CREATURES.filter((c) => !(col.counts[c.id] > 0)).sort(() => d.rand() - 0.5);
    const discovered = d.CREATURES.filter((c) => (col.counts[c.id] || 0) > 0).sort(() => d.rand() - 0.5);
    const roundCreatures = [...undiscovered, ...discovered].slice(0, ROUND_SIZE);

    const protocol = _getSpreadProtocol(d, d.activePlayRadiusM(), roundCreatures.length);
    let positions = _computeSpreadPositions(d, roundCreatures.length, d.state.parkCenter, protocol);
    // 8G.1 Section 6: In tiny indoor rooms, never silently spawn inside captureRadius() causing unintended immediate capture.
    if (d.state.mode === 'indoor' && d.state.tutorialStep === 0) {
      const px = Number.isFinite(d.state.player.x) ? d.state.player.x : 0;
      const py = Number.isFinite(d.state.player.y) ? d.state.player.y : 0;
      const capR = d.captureRadius();
      positions = positions.filter((pos) => pos && Math.hypot(pos.x - px, pos.y - py) > capR);
    }

    roundCreatures.forEach((arch, idx) => {
      const pos = positions[idx];
      if (!pos) return;
      d.state.targets.push(d.createTarget(arch, pos.x, pos.y, rules, {
        uid: `${arch.id}-${d.nowEpoch()}-${idx}`,
        // Make the first creature call almost immediately on start so the player never wonders if audio is working
        lastPlayedAt: idx === 0 ? (d.nowPerf() - arch.intervalMs + 250) : undefined
      }));
    });

    if (!d.isBrowsingMenus()) d.renderUI();
    d.resetRoundStats();
    if (positions.length === 0) {
      _handleEmptySpawnRecovery(d);
      return false;
    }
    if (announce && d.state.running && !d.isBrowsingMenus()) {
      d.speakSystem(d.t().msgStartDyn(d.state.targets.length, d.isRiddlesActive()), true, ['start_round']);
    }
    return true;
  }

function _scheduleRespawn(d, delaySec, reason, avoidArchId) {
    d.state.pendingRespawns.push({
      remainingSec: Math.max(0.5, delaySec || 2.0),
      reason,
      avoidArchId,
      retryCount: 0
    });
  }

function _spawnSingleCreature(d, avoidArchId, reason) {
    const rules = d.getActiveLevelRules();
    const activeTargets = d.state.targets.filter((tg) => !tg.found);
    if (activeTargets.length >= rules.maxActive) return true;

    const activeIds = new Set(activeTargets.map((tg) => tg.arch.id));
    const col = d.loadCollection();
    const candidates = d.CREATURES
      .filter((c) => !activeIds.has(c.id))
      .sort((a, b) => {
        const aAvoid = a.id === avoidArchId ? 1 : 0;
        const bAvoid = b.id === avoidArchId ? 1 : 0;
        if (aAvoid !== bAvoid) return aAvoid - bAvoid;
        const aNew = (col.counts[a.id] || 0) === 0 ? 0 : 1;
        const bNew = (col.counts[b.id] || 0) === 0 ? 0 : 1;
        if (aNew !== bNew) return aNew - bNew;
        return d.rand() - 0.5;
      });

    const arch = candidates[0] || d.CREATURES[Math.floor(d.rand() * d.CREATURES.length)];
    const activeR = d.activePlayRadiusM();
    const protocol = _getSpreadProtocol(d, activeR, rules.maxActive);
    const pos = _pickScurryPosition(d, null, protocol);
    const tooCloseIndoor = Boolean(
      pos && d.state.mode === 'indoor' && d.state.tutorialStep === 0 &&
      Math.hypot(pos.x - (Number.isFinite(d.state.player.x) ? d.state.player.x : 0), pos.y - (Number.isFinite(d.state.player.y) ? d.state.player.y : 0)) <= d.captureRadius()
    );
    if (!pos || tooCloseIndoor) {
      d.recordDiag('spawn', `no_safe_spot reason=${reason || 'respawn'}`);
      const nowSp = d.nowPerf();
      const lastAnn = Number.isFinite(d.state.lastNoSafeSpawnAnnouncedAt) ? d.state.lastNoSafeSpawnAnnouncedAt : -Infinity;
      if (activeTargets.length === 0 && d.state.running && !d.isBrowsingMenus() && (nowSp - lastAnn >= 12000)) {
        d.state.lastNoSafeSpawnAnnouncedAt = nowSp;
        d.speakSystem(d.t().msgNoSafeSpawnRecover || d.t().msgNoSafeSpawn, true);
      }
      return false;
    }

    // Only remove oldest caught target pill once a valid replacement position exists
    const foundIdx = d.state.targets.findIndex((tg) => tg.found);
    if (foundIdx >= 0) {
      if (d.state.targets[foundIdx].panner) d.state.targets[foundIdx].panner.disconnect();
      d.state.targets.splice(foundIdx, 1);
    }

    const tg = d.createTarget(arch, pos.x, pos.y, rules);

    if (tg.panner && d.get_audioCtx()) {
      const dx = tg.x - d.state.player.x;
      const dy = tg.y - d.state.player.y;
      const dist = Math.hypot(dx, dy);
      const relDeg = d.relativeAngleDeg(dx, dy, d.state.player.heading);
      const audioRangeM = d.state.mode === 'indoor' ? activeR : Math.max(15, d.getOutdoorSpawnRange().maxM);
      tg.panner.update(dist, relDeg, audioRangeM, d.chkHeadShadow.checked, d.state.mode === 'indoor');
      d.playRespawnChime(tg.panner.input);
    }

    d.state.targets.push(tg);
    d.addLog(d.t().logRespawn(arch.names[d.state.lang], reason));
    if (!d.isBrowsingMenus()) d.renderUI();
    return true;
  }

function _refreshActiveTimersOnCatch(d, rules) {
    for (const tg of d.state.targets) {
      if (tg.found || tg.noTimeout) continue;
      const dx = tg.x - d.state.player.x;
      const dy = tg.y - d.state.player.y;
      const dist = Math.hypot(dx, dy);
      const relDeg = d.relativeAngleDeg(dx, dy, d.state.player.heading);
      tg.startDist = Math.round(dist * 10) / 10;
      tg.startSide = relDeg < -15 ? 'left' : relDeg > 15 ? 'right' : 'center';
      tg.elapsedSec = 0;
      tg.timeLimitSec = d.computeTargetTimeLimit(rules, dist);
      tg.graceSec = rules.graceSec || 0;
      tg.warnedHalf = false;
      tg.warnedUrgent = false;
    }
  }

function _handleCreatureEscape(d, tg, rules) {
    const name = tg.arch.names[d.state.lang];
    if (tg._activeSfxSource) {
      try { tg._activeSfxSource.stop(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      tg._activeSfxSource = null;
    }
    if (d.get_audioCtx() && tg.panner) {
      d.playScurrySound(d.get_audioCtx(), tg.panner.input);
      const oldPanner = tg.panner;
      const schedule = typeof d.schedTimeout === 'function' ? d.schedTimeout : setTimeout;
      schedule(() => { try { oldPanner.disconnect(); } catch (_) { void _; /* expected optional API / best-effort teardown */ } }, 750);
      tg.panner = null;
    }
    const idx = d.state.targets.indexOf(tg);
    if (idx >= 0) d.state.targets.splice(idx, 1);

    d.state.streak = 0;
    d.state.roundEscapes++;

    // Stagger remaining timers so two creatures never cascade-escape simultaneously
    const totalDeadline = (item) => item.timeLimitSec + (rules.latePolicy === 'grace_then_escape' ? (item.graceSec || 0) : 0);
    for (const other of d.state.targets) {
      if (other.found || other.noTimeout) continue;
      const rem = totalDeadline(other) - other.elapsedSec;
      if (rem < 5) {
        other.elapsedSec = Math.max(0, totalDeadline(other) - 5);
      }
    }

    _scheduleRespawn(d, rules.respawnDelaySec, 'escape', tg.arch.id);
    d.state.hudFlashText = d.t().escapedToast(name);
    d.state.hudFlashType = 'warn';
    d.state.hudFlashUntil = d.nowPerf() + 4500;

    d.haptic([30, 30]);
    d.speakSystem(d.t().msgEscaped(name), false, ['escaped']);
    d.updateSummaryBox();
    d.renderUI();
  }

function _dropCustomTargetHere(d) {
    const arch = d.CREATURES[d.state.targets.length % d.CREATURES.length];
    d.dismissLevelBanner();
    d.state.targets.push(d.createTarget(arch, d.state.player.x, d.state.player.y, d.getActiveLevelRules(), {
      uid: `custom-${d.nowEpoch()}`,
      lastPlayedAt: d.nowPerf(),
      announcedFar: true,
      announcedClose: true,
      announcedNear: true,
      noTimeout: true
    }));
    d.speakSystem(d.t().msgDropped(arch.names[d.state.lang]));
    d.renderUI();
  }

function _getNearestUnfound(d) {
    let best = null;
    let bestDist = Infinity;
    for (const tg of d.state.targets) {
      if (tg.found) continue;
      const dx = tg.x - d.state.player.x;
      const dy = tg.y - d.state.player.y;
      const dist = Math.hypot(dx, dy);
      if (dist < bestDist) {
        bestDist = dist;
        best = { target: tg, dx, dy, dist };
      }
    }
    return best;
  }

  class PlaySpawnController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createPlaySpawnController: deps object is required');
      }
      this.deps = deps;
    }

    buildWorldContext(extra = {}) { return _buildWorldContext(this.deps, extra); }
    getSpreadProtocol(radiusM, count = this.deps.CREATURES.length) { return _getSpreadProtocol(this.deps, radiusM, count); }
    pickOutdoorPosition(anchor, others = [], opts = {}) { return _pickOutdoorPosition(this.deps, anchor, others, opts); }
    clampToRing(pt, center, minR, maxR) { return _clampToRing(this.deps, pt, center, minR, maxR); }
    computeSpreadPositions(count, center, protocol) { return _computeSpreadPositions(this.deps, count, center, protocol); }
    pickScurryPosition(movingTarget, protocol) { return _pickScurryPosition(this.deps, movingTarget, protocol); }
    isPointInsideIndoorPlacementBounds(x, y) { return _isPointInsideIndoorPlacementBounds(this.deps, x, y); }
    enterIndoorNoValidPlacementRecovery(opts = {}) { return _enterIndoorNoValidPlacementRecovery(this.deps, opts); }
    reconcileIndoorTargetsAfterConfigChange(opts = {}) { return _reconcileIndoorTargetsAfterConfigChange(this.deps, opts); }
    computeIntroductoryIndoorPosition() { return _computeIntroductoryIndoorPosition(this.deps); }
    spawnParkTargets(announce = true, opts = {}) { return _spawnParkTargets(this.deps, announce, opts); }
    scheduleRespawn(delaySec, reason, avoidArchId) { return _scheduleRespawn(this.deps, delaySec, reason, avoidArchId); }
    spawnSingleCreature(avoidArchId, reason) { return _spawnSingleCreature(this.deps, avoidArchId, reason); }
    refreshActiveTimersOnCatch(rules) { return _refreshActiveTimersOnCatch(this.deps, rules); }
    handleCreatureEscape(tg, rules) { return _handleCreatureEscape(this.deps, tg, rules); }
    dropCustomTargetHere() { return _dropCustomTargetHere(this.deps); }
    getNearestUnfound() { return _getNearestUnfound(this.deps); }

    reset() {}
    dispose() { this.reset(); }
  }

  function createPlaySpawnController(deps) {
    return new PlaySpawnController(deps);
  }

  const api = { createPlaySpawnController, PlaySpawnController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.PlaySpawn = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

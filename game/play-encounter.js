/**
 * @module game/play-encounter
 * Nearest interaction, creature catch completion, riddle answer submission, lure/beckon, and navigation announcements.
 *
 * Extracted in Assignment 8D Wave 5A (ADR-001 flat two-tier UMD layout).
 */
(function (root) {
  'use strict';

function _interactWithNearest(d) {
    if (!d.state.running || d.state.activeRiddle || d.state.activeMovement || d.isAudioRecoveryBlocking() || d.state.introAwaitingChoice || d.isPositionConfirmationRequired()) return;
    if (!d.checkAudioReadinessForGameplayAction(null)) return;
    if (!d.isGpsReady()) {
      if (d.state.mode === 'gps') d.speakSystem(d.t().msgGpsUnreliableStop, true);
      return;
    }
    if (d.isPortalDeliveryPending()) {
      const homeDist = Math.hypot(d.state.parkCenter.x - d.state.player.x, d.state.parkCenter.y - d.state.player.y);
      const tutorialStep5Forgiving = d.state.tutorialStep === 5 && d.state.mode === 'indoor' && (
        homeDist <= Math.max(d.portalRadiusM() * 1.6, 2.2) ||
        d.state.carriedCreatures.every((c) => (c.caughtDistFromHome || 0) <= d.portalRadiusM() * 0.85)
      );
      if (homeDist <= d.portalRadiusM() || tutorialStep5Forgiving) {
        d.deliverCarriedToPortal();
      } else {
        d.announcePortalDirection();
      }
      return;
    }
    const nearest = d.getNearestUnfound();
    if (nearest && nearest.dist <= d.captureRadius()) {
      if (!d.checkAudioReadinessForGameplayAction(nearest.target)) return;
      if (d.shouldTriggerMovementChallenge(nearest.target)) d.startMovementChallenge(nearest.target);
      else if (d.isRiddlesActive()) d.startRiddle(nearest.target);
      else _completeCreatureCatch(d, nearest.target);
    } else {
      _announceNearest(d, { fromInteract: true });
    }
  }

function _completeCreatureCatch(d, target) {
    if (!target || target.found) return;
    const L = d.t();
    const name = target.arch.names[d.state.lang];
    target.found = true;
    if (target._activeSfxSource) {
      try { target._activeSfxSource.stop(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      target._activeSfxSource = null;
    }
    if (target.panner) { target.panner.disconnect(); target.panner = null; }
    d.closeRiddle();
    d.closeMovementChallenge();

    const colBefore = d.loadCollection();
    const isNewSpecies = !(colBefore.counts[target.arch.id] > 0);
    d.recordDiscovery(target.arch.id);

    if (d.state.tutorialStep > 0) {
      d.playCelebrationFanfare();
      if (d.isHomePortalActive()) {
        const homeDistNow = Math.hypot(d.state.player.x - d.state.parkCenter.x, d.state.player.y - d.state.parkCenter.y);
        d.state.carriedCreatures.push({
          id: target.arch.id,
          icon: target.arch.icon || '✨',
          caughtAt: d.nowPerf(),
          caughtDistFromHome: homeDistNow
        });
        d.state.portalAnnouncedNear = false;
        d.state.portalBeaconHoldUntil = d.nowPerf() + 4000;
        d.setTutorialStep(5);
        d.updateSummaryBox();
        d.renderUI(undefined, true);
        return;
      }
      d.storage.recordStoryHomecoming([target.arch.id], { fromTutorial: true, ageProfile: d.state.ageProfile });
      d.playPiperClip(target.arch.id, 'win', d.getTutorialDoneText());
      d.schedulePendingTutorialAction('finish', 2600, {
        silentDone: false,
        firstDeliveredId: null
      });
      d.renderCollection();
      d.updateSummaryBox();
      d.renderUI();
      return;
    }

    const rules = d.getActiveLevelRules();
    const rawWalkedM = Math.max(0, d.state.om.walkedSinceCatch || 0);
    const straightStart = target.startDist || 1;
    const navigationType = target.assisted
      ? 'assisted'
      : ((rawWalkedM < 0.8 || straightStart < 1.0) ? 'insufficient_movement' : 'independent');
    const effRatio = navigationType === 'independent'
      ? Math.min(1.0, Math.max(0.2, straightStart / Math.max(0.5, rawWalkedM)))
      : null;
    const effPct = effRatio !== null ? Math.round(effRatio * 100) : null;
    if (navigationType === 'independent' && effRatio !== null) {
      d.state.om.efficiencies.push(effRatio);
      if (d.state.om.efficiencies.length > 500) d.state.om.efficiencies.shift();
    }
    if (target.startSide === 'left') {
      d.state.om.leftCatches++;
      d.state.om.leftSecSum += (target.elapsedSec || 0);
    } else if (target.startSide === 'right') {
      d.state.om.rightCatches++;
      d.state.om.rightSecSum += (target.elapsedSec || 0);
    }

    const res = d.calculateCatchScore(target, rules, isNewSpecies, effRatio);
    if (res.ageMode === 'under6') {
      d.state.starTokens = (d.state.starTokens || 0) + (res.starsEarned || 1);
    } else {
      d.state.score += res.total;
    }
    d.state.streak = res.nextStreak;
    d.state.catchesTotal++;
    d.state.hintsSinceLastCatch = 0;
    d.state.om.walkedSinceCatch = 0;
    d.state.accomplishmentHoldUntil = Math.max(d.state.accomplishmentHoldUntil || 0, d.nowPerf() + 2600);
    const avgEffPct = d.state.om.efficiencies.length
      ? Math.round((d.state.om.efficiencies.reduce((a, b) => a + b, 0) / d.state.om.efficiencies.length) * 100)
      : (effPct !== null ? effPct : 0);
    const under6Crowns = Math.floor((d.state.starTokens || 0) / 3);
    const under6InCrown = (d.state.starTokens || 0) % 3;
    const under6GotCrown = res.ageMode === 'under6' && under6InCrown === 0 && (d.state.starTokens || 0) > 0;
    if (under6GotCrown && under6Crowns + 1 > d.state.level) {
      d.state.level = under6Crowns + 1;
    }
    let walkGoalCompletedNow = 0;
    if (!d.isHomePortalActive()) {
      walkGoalCompletedNow = d.advanceWalkGoalRescues(1);
    }

    d.state.om.events.push({
      time: new Date(d.nowEpoch()).toISOString().slice(11, 19),
      level: d.state.level,
      creatureId: target.arch.id,
      creature: name,
      side: target.startSide || 'center',
      distStart: Math.round(straightStart),
      walkedM: Math.round(rawWalkedM),
      navigationType,
      efficiencyPct: effPct,
      elapsedSec: Math.round((target.elapsedSec || 0) * 10) / 10,
      points: res.total,
      mode: d.state.mode
    });
    if (d.state.om.events.length > 500) d.state.om.events.shift();
    d.saveScoreRecord(d.state.score, d.state.level);

    const adultToast = navigationType === 'assisted'
      ? (L.adultCatchToastAssisted || L.adultCatchToast(effPct || 0, res.noHint))
      : (navigationType === 'insufficient_movement'
        ? (L.adultCatchToastShort || L.adultCatchToast(effPct || 0, res.noHint))
        : L.adultCatchToast(effPct, res.noHint));
    const catchToastText = res.ageMode === 'under6'
      ? L.under6CatchToast(under6GotCrown ? 3 : under6InCrown, under6GotCrown)
      : (res.ageMode === 'adult' ? adultToast : L.catchToast(res));
    d.state.hudFlashText = catchToastText;
    d.state.hudFlashType = 'flash';
    d.state.hudFlashUntil = d.nowPerf() + 5500;

    if (d.state.mode === 'indoor') {
    }
    let portalBagFull = false;
    let catchUnlockText = '';
    if (d.isHomePortalActive()) {
      const homeDistNow = Math.hypot(d.state.player.x - d.state.parkCenter.x, d.state.player.y - d.state.parkCenter.y);
      d.state.carriedCreatures.push({
        id: target.arch.id,
        icon: target.arch.icon || '✨',
        caughtAt: d.nowPerf(),
        caughtDistFromHome: homeDistNow
      });
      d.state.portalAnnouncedNear = false;
      d.state.portalBeaconHoldUntil = d.nowPerf() + 7000;
      portalBagFull = d.state.carriedCreatures.length >= d.getPortalCarryCapacity();
      if (d.state.introHunt && d.state.introHunt.active) {
        d.playCelebrationFanfare();
        d.haptic([40, 50, 80]);
        d.state.deferredPortalRespawn = { avoidArchId: target.arch.id, delaySec: rules.respawnDelaySec };
        d.playPortalVoice(
          'carry_1',
          L.msgIntroHuntPortalReturn(name, false),
          L.msgIntroHuntPortalReturn(name, true),
          () => { d.state.portalBeaconHoldUntil = 0; },
          true
        );
        d.renderCollection();
        d.renderUI(undefined, true);
        return;
      }
    } else {
      // When Fairytale Portal is disabled, completing a catch counts as a completed rescue/homecoming (not a portal delivery)
      const homeRes = d.recordAndAnnounceStoryHomecoming([target.arch.id], { fromTutorial: false });
      catchUnlockText = homeRes.unlockText || '';
      d.renderCollection();
      if (d.state.introHunt && d.state.introHunt.active) {
        d.state.introHunt.active = false;
        d.state.introHunt.completed = true;
        d.state.introHuntCompleted = true;
        d.savePrefs();
        d.playCelebrationFanfare();
        d.haptic([40, 50, 80]);
        d.showIntroNextActionCard(name);
        d.renderUI(undefined, true);
        return;
      }
    }

    const portalGuidanceText = portalBagFull ? d.buildPortalCarryGuidance(name) : '';
    const newLevel = res.ageMode === 'under6' ? d.state.level : d.getLevelForScore(d.state.score);
    if (res.ageMode !== 'under6' && newLevel > d.state.level) {
      const winKey = (d.rand() < 0.5 && d.EMBEDDED_AUDIO.tts[`${d.state.lang}|${target.arch.id}|win2`]) ? 'win2' : 'win';
      if (portalBagFull) {
        d.state.deferredPortalRespawn = { avoidArchId: target.arch.id, delaySec: rules.respawnDelaySec, spawnFullWave: true };
      }
      const speakWalkGoalDone = (walkGoalCompletedNow > 0 && !d.chkSrMode.checked) ? () => {
        d.speakSystem(d.buildSpokenOmSummary(walkGoalCompletedNow), true);
      } : null;
      const portalSrHint = portalGuidanceText ? ` ${portalGuidanceText}` : '';
      const unlockSrHint = catchUnlockText ? ` ${catchUnlockText}` : '';
      const walkGoalSr = (walkGoalCompletedNow > 0 && d.chkSrMode.checked) ? ` ${d.buildSpokenOmSummary(walkGoalCompletedNow)}` : '';
      const playLvlVoice = d.triggerLevelUp(newLevel, {
        deferSpawn: portalBagFull,
        waitForExternalChain: true,
        leadToast: (walkGoalCompletedNow > 0 ? `${L.walkGoalDoneToast(walkGoalCompletedNow)} ${catchToastText}` : catchToastText) + unlockSrHint + portalSrHint + walkGoalSr,
        afterLevelVoice: portalBagFull ? () => {
          if (!d.state.running || d.state.activeRiddle || d.state.activeMovement || !d.isPortalDeliveryPending()) return;
          const carriedCount = d.state.carriedCreatures.length;
          const pKey = carriedCount > 1 ? 'bag_full' : 'carry_1';
          const pMsg = portalGuidanceText || (carriedCount > 1 ? L.msgPortalBagFull(carriedCount) : L.msgPortalCarry1(name));
          const eMsg = portalGuidanceText || (carriedCount > 1 ? L.explorerMsgBagFull(carriedCount) : L.explorerMsgCarry1(name));
          d.state.portalBeaconHoldUntil = d.nowPerf() + 7500;
          const afterEscortLvl = () => {
            d.state.portalBeaconHoldUntil = 0;
            const played = d.playCharacterReaction(target.arch.id, 'escort', { chainedAfterVoice: true, onEnded: speakWalkGoalDone });
            if (!played && speakWalkGoalDone) speakWalkGoalDone();
          };
          d.playPortalVoice(pKey, pMsg, eMsg, afterEscortLvl, false);
        } : () => {
          d.state.portalBeaconHoldUntil = 0;
          const reactPhase = d.isHomePortalActive() ? 'greeting' : 'homecoming';
          const played = d.playCharacterReaction(target.arch.id, reactPhase, { chainedAfterVoice: true, onEnded: speakWalkGoalDone });
          if (!played && speakWalkGoalDone) speakWalkGoalDone();
        }
      });
      d.playPiperClip(target.arch.id, winKey, catchToastText, playLvlVoice, true);
      return;
    }

    if (under6GotCrown) d.playLevelUpFanfare();
    else d.playCelebrationFanfare();
    d.haptic([40, 50, 80]);
    d.refreshActiveTimersOnCatch(rules);

    if (portalBagFull) {
      d.state.deferredPortalRespawn = { avoidArchId: target.arch.id, delaySec: rules.respawnDelaySec };
    } else {
      d.scheduleRespawn(rules.respawnDelaySec, 'catch', target.arch.id);
    }

    const curCfg = d.getLevelConfig(d.state.level);
    const adultWinMsg = navigationType === 'assisted' && typeof L.msgAdultCatchAssisted === 'function'
      ? L.msgAdultCatchAssisted(name, d.state.streak)
      : (navigationType === 'insufficient_movement' && typeof L.msgAdultCatchShort === 'function'
        ? L.msgAdultCatchShort(name, d.state.streak)
        : L.msgAdultCatch(name, effPct || 0, res.noHint, d.state.streak, avgEffPct));
    const winMsg = res.ageMode === 'under6'
      ? (under6GotCrown ? L.msgUnder6Crown(name, under6Crowns) : L.msgUnder6Star(name, under6InCrown))
      : (res.ageMode === 'adult'
        ? adultWinMsg
        : (rules.riddlesActive
          ? L.msgWinScore(name, res.total, d.state.score, curCfg.nextPoints)
          : L.msgCaughtNoRiddle(name, res.total, d.state.score, curCfg.nextPoints)));
    const portalCarrySr = portalGuidanceText ? ` ${portalGuidanceText}` : '';
    const unlockCarrySr = catchUnlockText ? ` ${catchUnlockText}` : '';
    const walkGoalSr = (walkGoalCompletedNow > 0 && d.chkSrMode.checked) ? ` ${d.buildSpokenOmSummary(walkGoalCompletedNow)}` : '';
    d.announceSR(`${winMsg}${unlockCarrySr}${portalCarrySr}${walkGoalSr}`);
    const winKey = (d.rand() < 0.5 && d.EMBEDDED_AUDIO.tts[`${d.state.lang}|${target.arch.id}|win2`]) ? 'win2' : 'win';
    const speakWalkGoalDone = walkGoalCompletedNow > 0 ? () => {
      d.speakSystem(d.buildSpokenOmSummary(walkGoalCompletedNow), false);
    } : null;
    const portalEnabled = d.isHomePortalActive();
    const afterWin = portalBagFull ? () => {
      if (!d.state.running || d.state.activeRiddle || d.state.activeMovement || !d.isPortalDeliveryPending()) return;
      const carriedCount = d.state.carriedCreatures.length;
      const curHomeDist = Math.hypot(d.state.player.x - d.state.parkCenter.x, d.state.player.y - d.state.parkCenter.y);
      d.state.portalBeaconHoldUntil = d.nowPerf() + 7500;
      const afterEscortVoice = () => {
        d.state.portalBeaconHoldUntil = 0;
        const played = d.playCharacterReaction(target.arch.id, 'escort', { chainedAfterVoice: true, onEnded: speakWalkGoalDone });
        if (!played && speakWalkGoalDone) speakWalkGoalDone();
      };
      if (curHomeDist <= d.portalRadiusM() * 0.85) {
        d.playPortalVoice('near', L.msgPortalNear, L.explorerMsgNear, afterEscortVoice, false);
        return;
      }
      const pKey = carriedCount > 1 ? 'bag_full' : 'carry_1';
      const pMsg = carriedCount > 1 ? L.msgPortalBagFull(carriedCount) : L.msgPortalCarry1(name);
      const eMsg = carriedCount > 1 ? L.explorerMsgBagFull(carriedCount) : L.explorerMsgCarry1(name);
      d.playPortalVoice(pKey, pMsg, eMsg, afterEscortVoice, false);
    } : () => {
      d.state.portalBeaconHoldUntil = 0;
      const reactPhase = portalEnabled ? 'greeting' : 'homecoming';
      const played = d.playCharacterReaction(target.arch.id, reactPhase, { chainedAfterVoice: true, onEnded: speakWalkGoalDone });
      if (!played && speakWalkGoalDone) speakWalkGoalDone();
    };
    if (walkGoalCompletedNow > 0) {
      d.state.hudFlashText = L.walkGoalDoneToast(walkGoalCompletedNow);
      d.state.hudFlashType = 'flash';
      d.state.hudFlashUntil = d.nowPerf() + 6500;
      d.playLevelUpFanfare();
      if (d.chkSrMode.checked) {
        d.addLog(d.buildSpokenOmSummary(walkGoalCompletedNow));
      }
    }
    d.playPiperClip(target.arch.id, winKey, winMsg, afterWin);
    d.updateSummaryBox();
    d.renderUI(undefined, true);
    d.updateMediaMetadata(true);
  }

function _submitRiddleAnswer(d, choiceIdx) {
    if (!d.state.activeRiddle || !d.state.running) return;
    if (d.state.mode === 'gps' && !d.isGpsReady()) return;
    if (d.state.mode === 'indoor' && d.isPositionConfirmationRequired()) return;
    if (d.isAudioRecoveryBlocking()) return;
    const { target, riddle } = d.state.activeRiddle;
    if (!target || target.found || !d.state.targets.includes(target)) {
      d.closeRiddle();
      return;
    }
    const name = target.arch.names[d.state.lang];
    d.state.roundAttempts++;

    if (choiceIdx === riddle.correct) {
      _completeCreatureCatch(d, target);
    } else {
      d.haptic(60);
      d.closeRiddle();

      // In tutorial, keep cricket right where it is and give honest retry feedback without saying it moved!
      if (d.state.tutorialStep > 0) {
        const retryMsg = typeof d.t().msgTutorialRiddleRetry === 'function'
          ? d.t().msgTutorialRiddleRetry(name)
          : d.t().msgScurry(name);
        d.speakSystem(retryMsg, true);
        d.renderUI();
        return;
      }

      if (d.get_audioCtx() && target.panner) d.playScurrySound(d.get_audioCtx(), target.panner.input);
      const scurryMsg = d.t().msgScurry(name);
      d.announceSR(scurryMsg);
      const wrongKey = (d.rand() < 0.5 && d.EMBEDDED_AUDIO.tts[`${d.state.lang}|${target.arch.id}|wrong2`]) ? 'wrong2' : 'wrong';
      d.playPiperClip(target.arch.id, wrongKey, scurryMsg);

      d.state.streak = 0;
      target.wrongTries = (target.wrongTries || 0) + 1;

      // Scurry to a spread-aware hiding spot strictly within the active indoor or outdoor play area
      const rules = d.getActiveLevelRules();
      const activeCount = Math.max(2, d.state.targets.filter((x) => !x.found).length);
      const protocol = d.getSpreadProtocol(d.activePlayRadiusM(), activeCount);
      const pos = d.pickScurryPosition(target, protocol);
      if (pos) {
        target.x = pos.x;
        target.y = pos.y;
      }
      target.announcedFar = false;
      target.announcedClose = false;
      target.announcedNear = false;
      target.lastAutoAnnounceAt = d.nowPerf();
      if (!target.noTimeout) {
        const newDist = Math.hypot(target.x - d.state.player.x, target.y - d.state.player.y);
        target.timeLimitSec = d.computeTargetTimeLimit(rules, newDist);
        target.graceSec = rules.graceSec || 0;
        target.elapsedSec = 0;
        target.warnedHalf = false;
        target.warnedUrgent = false;
      }
      const pool = d.getRiddlePool(target.arch);
      target.riddleIndex = (target.riddleIndex + 1) % pool.length;
      d.updateSummaryBox();
      d.renderUI();
    }
  }

function _formatLureDist(d, meters) {
    const m = Math.min(1.5, Math.max(0.2, Number(meters) || 0.5));
    if (m < 0.995) return `${Math.round(m * 100)} cm`;
    return `${m.toFixed(2).replace(/0$/, '')} m`;
  }


function _beckonNearestCreature(d, opts = {}) {
    if (!d.state.running || d.state.activeRiddle || d.state.activeMovement || d.isPortalDeliveryPending()) return false;
    if (d.isAudioRecoveryBlocking() || d.state.introAwaitingChoice) return false;
    if (d.get_audioCtx() && d.get_audioCtx().state === 'interrupted') return false;
    if (d.state.mode === 'gps' && !d.isGpsReady()) return false;
    if (d.state.mode === 'indoor' && d.isPositionConfirmationRequired()) return false;
    const nearest = d.getNearestUnfound();
    if (!nearest) return false;
    const capR = d.captureRadius();
    const beckonMaxR = (d.state.mode === 'indoor' && d.isIndoorRoomActive())
      ? Math.max(3.5, Math.hypot(d.state.indoorRoom.widthM, d.state.indoorRoom.lengthM))
      : Math.max(3.5, d.activePlayRadiusM() * 1.9);
    const fromJump = !!(opts && opts.fromJump);
    const now = d.nowPerf();
    const cooldownMs = fromJump ? 700 : (d.state.mode === 'indoor' ? 1800 : 1500);
    if (nearest.dist <= capR) {
      if (fromJump) {
        if (now - d.state.lastBeckonAt < cooldownMs) return false;
        d.state.lastBeckonAt = now;
        d.playJumpNearChime();
        d.addLog(d.t().msgNearPrompt(nearest.target.arch.names[d.state.lang]));
        d.announceSR(d.t().msgNearPrompt(nearest.target.arch.names[d.state.lang]));
        return true;
      }
      const beforeCatch = d.state.catchesTotal;
      _interactWithNearest(d);
      return d.state.catchesTotal > beforeCatch || Boolean(d.state.activeRiddle) || Boolean(d.state.activeMovement);
    }
    if (nearest.dist > beckonMaxR) return false;
    if (now - d.state.lastBeckonAt < cooldownMs) return false;

    const tg = nearest.target;
    const defaultBeckonMax = d.state.mode === 'indoor' ? 0.85 : 1.4;
    const defaultBeckonMin = d.state.mode === 'indoor' ? 0.35 : 0.5;
    const rawStep = (opts && typeof opts.stepM === 'number' && Number.isFinite(opts.stepM))
      ? Math.min(1.5, Math.max(0.2, opts.stepM))
      : Math.min(defaultBeckonMax, Math.max(defaultBeckonMin, nearest.dist - capR * 0.72));
    const minStopDist = Math.max(0.35, capR * 0.5);
    const stepCloser = fromJump
      ? Math.min(rawStep, Math.max(0, nearest.dist - minStopDist))
      : Math.min(rawStep, Math.max(0, nearest.dist - 0.1));
    const ux = nearest.dx / Math.max(0.01, nearest.dist);
    const uy = nearest.dy / Math.max(0.01, nearest.dist);

    const isBeckonCandidateValid = (cx, cy) => {
      if (d.state.mode === 'indoor') {
        return d.isPointInsideIndoorPlacementBounds(cx, cy) && d.isPointSafe(cx, cy, true);
      }
      const useCustom = d.state.outdoorAreaMode === 'custom' && d.hasActiveCustomZone();
      const osmEnabled = Boolean(d.state.osm && d.state.osm.active && d.state.osm.mode !== 'off');
      const useCircle = d.isOutdoorCircularRadiusActive();
      if (typeof d.Geo.evaluateMovementSegmentSafety === 'function') {
        const segOk = d.Geo.evaluateMovementSegmentSafety(tg.x, tg.y, cx, cy, {
          osm: osmEnabled ? d.state.osm : null,
          useOsm: osmEnabled,
          customPoly: useCustom ? d.state.customZone.localPoly : null,
          circleBound: useCircle ? { cx: d.state.parkCenter.x, cy: d.state.parkCenter.y, maxR: d.activePlayRadiusM() } : null,
          requireParkOrPath: Boolean(osmEnabled && d.state.osm.mode === 'paths_only')
        });
        if (!segOk) return false;
      } else {
        if (useCustom && !d.Geo.pointInPolygon(cx, cy, d.state.customZone.localPoly)) return false;
        if (useCircle && Math.hypot(cx - d.state.parkCenter.x, cy - d.state.parkCenter.y) > d.activePlayRadiusM() + 1e-6) return false;
      }
      return d.isPointSafe(cx, cy, false);
    };

    const reducesPlayerDist = (cx, cy) => Math.hypot(cx - d.state.player.x, cy - d.state.player.y) < nearest.dist - 0.015;
    let nextPos = null;
    for (const frac of [1.0, 0.5, 0.25]) {
      let cx = tg.x - ux * stepCloser * frac;
      let cy = tg.y - uy * stepCloser * frac;
      if (d.state.mode !== 'indoor' && d.state.outdoorAreaMode === 'linear' && d.hasActiveLinearRoute()) {
        const proj = d.Geo.closestPointOnPolyline(cx, cy, d.state.linearRoute.localLine);
        if (proj && Number.isFinite(proj.x) && Number.isFinite(proj.y)) {
          cx = proj.x;
          cy = proj.y;
        }
        if (Math.hypot(cx - tg.x, cy - tg.y) <= 0.02 || !reducesPlayerDist(cx, cy)) continue;
      }
      if (isBeckonCandidateValid(cx, cy) && reducesPlayerDist(cx, cy)) {
        nextPos = { x: cx, y: cy };
        break;
      }
      // If drifted indoor player is outside placement bounds, project candidate onto the valid indoor boundary (only if closer to player).
      if (d.state.mode === 'indoor') {
        const center = d.state.parkCenter || { x: 0, y: 0 };
        if (d.isIndoorRoomActive()) {
          const maxX = Math.max(0.3, d.state.indoorRoom.halfW * 0.90);
          const maxY = Math.max(0.3, d.state.indoorRoom.halfL * 0.90);
          const clampedX = Math.max(center.x - maxX, Math.min(center.x + maxX, cx));
          const clampedY = Math.max(center.y - maxY, Math.min(center.y + maxY, cy));
          if (Math.hypot(clampedX - tg.x, clampedY - tg.y) > 0.02 && reducesPlayerDist(clampedX, clampedY) && isBeckonCandidateValid(clampedX, clampedY)) {
            nextPos = { x: clampedX, y: clampedY };
            break;
          }
        } else {
          const maxR = Math.max(0.3, d.activePlayRadiusM() * 0.90);
          const relX = cx - center.x;
          const relY = cy - center.y;
          const relDist = Math.hypot(relX, relY);
          if (relDist > maxR && relDist > 1e-6) {
            const clampedX = center.x + (relX / relDist) * maxR;
            const clampedY = center.y + (relY / relDist) * maxR;
            if (Math.hypot(clampedX - tg.x, clampedY - tg.y) > 0.02 && reducesPlayerDist(clampedX, clampedY) && isBeckonCandidateValid(clampedX, clampedY)) {
              nextPos = { x: clampedX, y: clampedY };
              break;
            }
          }
        }
      }
    }
    if (!nextPos) return false;

    d.state.lastBeckonAt = now;
    tg.x = nextPos.x;
    tg.y = nextPos.y;
    tg._lastSafeX = nextPos.x;
    tg._lastSafeY = nextPos.y;
    tg.assisted = true;
    tg.lastAutoAnnounceAt = now;

    d.playBeckonChime();
    d.haptic(25);
    const msg = d.t().msgBeckoned(tg.arch.names[d.state.lang]);
    if (fromJump) {
      // Pure Web Audio feedback on jump so iOS speechSynthesis never hijacks AVAudioSession or ducks 3D SFX.
      // Nudge creature timer so the player immediately hears it call from its new, closer position after the chime.
      d.addLog(msg);
      d.announceSR(msg);
      tg.lastPlayedAt = Math.min(tg.lastPlayedAt || 0, now - 1250);
    } else {
      d.speakSystem(msg, true, [`name_${tg.arch.id}`, 'beckoned']);
      tg.lastPlayedAt = Math.min(tg.lastPlayedAt || 0, now - 1250);
    }
    d.set_inBeckonSyncTick(true);
    try {
      d.tick();
    } finally {
      d.set_inBeckonSyncTick(false);
    }
    d.renderUI(undefined, true);
    return true;
  }

function _getActiveNavigationDestination(d) {
    if (d.state.callHomeActive) {
      const dx = d.state.parkCenter.x - d.state.player.x;
      const dy = d.state.parkCenter.y - d.state.player.y;
      return { kind: 'home', x: d.state.parkCenter.x, y: d.state.parkCenter.y, dx, dy, dist: Math.hypot(dx, dy), captureR: d.portalRadiusM() };
    }
    if (d.isPortalDeliveryPending()) {
      const dx = d.state.parkCenter.x - d.state.player.x;
      const dy = d.state.parkCenter.y - d.state.player.y;
      return { kind: 'portal', x: d.state.parkCenter.x, y: d.state.parkCenter.y, dx, dy, dist: Math.hypot(dx, dy), captureR: d.portalRadiusM() };
    }
    const nearest = d.getNearestUnfound();
    if (!nearest) return null;
    return { kind: 'creature', target: nearest.target, x: nearest.target.x, y: nearest.target.y, dx: nearest.dx, dy: nearest.dy, dist: nearest.dist, captureR: d.captureRadius() };
  }

function _announceNearest(d, opts = {}) {
    if (!d.state.running) {
      d.speakSystem(d.t().msgPausedHint, true, ['paused_hint']);
      return;
    }
    if (d.isPositionConfirmationRequired()) {
      d.speakSystem(`${d.t().posRecoveryTitle}. ${d.getPosRecoveryDesc()}`, true);
      return;
    }
    if (d.state.mode === 'gps' && !d.isGpsReady()) {
      d.speakSystem(d.t().msgGpsUnreliableStop, true);
      return;
    }
    if (d.state.callHomeActive) {
      const hdx = d.state.parkCenter.x - d.state.player.x;
      const hdy = d.state.parkCenter.y - d.state.player.y;
      const dist = Math.max(0, Math.round(Math.hypot(hdx, hdy)));
      const rel = d.relativeAngleDeg(hdx, hdy, d.state.player.heading);
      d.speakSystem(d.t().msgCallHomeHint(d.directionPhrase(rel), dist), true, ['home_beacon', d.directionSysKey(rel)]);
      return;
    }
    if (!(opts && opts.fromInteract)) {
      d.state.roundHints++;
      if (d.state.tutorialStep === 0 && !d.isPortalDeliveryPending()) d.state.hintsSinceLastCatch++;
      d.updateSummaryBox();
    }
    if (d.isPortalDeliveryPending()) {
      d.announcePortalDirection();
      return;
    }
    const nearest = d.getNearestUnfound();
    if (!nearest) {
      d.speakSystem(d.state.pendingRespawns.length > 0 ? d.t().respawningBadge : d.t().msgAllFound, true, ['all_found']);
      return;
    }
    const name = nearest.target.arch.names[d.state.lang];
    const relDeg = d.relativeAngleDeg(nearest.dx, nearest.dy, d.state.player.heading);
    const dirText = d.directionPhrase(relDeg);
    const dirKey = d.directionSysKey(relDeg);
    const distText = d.distancePhrase(nearest.dist);
    const distKey = d.distanceSysKey(nearest.dist);

    const otherTargets = d.state.targets
      .filter((tg) => !tg.found && tg !== nearest.target)
      .map((tg) => {
        const od = Math.hypot(tg.x - d.state.player.x, tg.y - d.state.player.y);
        return `${tg.arch.names[d.state.lang]} ${d.distancePhrase(od)}`;
      });
    const othersSuffix = otherTargets.length > 0 ? ` (${otherTargets.join(', ')})` : '';

    const isNearNow = nearest.dist <= d.captureRadius();
    const rulesForHint = (!isNearNow && d.state.tutorialStep === 0) ? d.getActiveLevelRules() : null;
    const remSecForHint = rulesForHint ? _getTargetRemainingDeadlineSec(d, nearest.target, rulesForHint) : null;
    const hintMsg = isNearNow
      ? (d.t().msgNearPrompt(name) + othersSuffix)
      : ((rulesForHint && remSecForHint !== null && rulesForHint.level >= 2)
        ? (d.t().msgHintTimed(name, dirText, distText, Math.max(1, Math.ceil(remSecForHint))) + othersSuffix)
        : (d.t().msgHint(name, dirText, distText) + othersSuffix));

    let onHintDone = null;
    if (d.state.tutorialStep === 2) {
      const isSr = Boolean(d.chkSrMode && d.chkSrMode.checked);
      const srDelayMs = Math.max(4200, Math.min(7500, Math.round((hintMsg.length / 12) * 1000) + 800));
      // Safety cap in case audio context is muted/unavailable (or mocked speechSynthesis in devSim)
      const fireStep3 = d.schedulePendingTutorialAction('step3', isSr ? srDelayMs : (d.DEV_SIM_ENABLED ? 2200 : 7500));
      if (!isSr) {
        onHintDone = () => {
          if (d.state.tutorialPendingAction !== 'step3' || d.state.tutorialStep !== 2 || d._flowTutorial.isTutorialPendingDue()) return;
          d.clearTutorialTimer();
          d.state.tutorialTimerId = d.schedTimeout(fireStep3, 450);
        };
      }
    }

    nearest.target.lastAutoAnnounceAt = d.nowPerf();
    if (isNearNow) {
      nearest.target.announcedNear = true;
      d.speakSystem(hintMsg, true, ['near'], false, onHintDone);
    } else if (rulesForHint && remSecForHint !== null && rulesForHint.level >= 2) {
      d.speakSystem(hintMsg, true, [`name_${nearest.target.arch.id}`, dirKey, distKey], false, onHintDone);
    } else {
      d.speakSystem(hintMsg, true, [`name_${nearest.target.arch.id}`, dirKey, distKey], false, onHintDone);
    }
  }

function _getTargetRemainingDeadlineSec(d, target, rules) {
    if (!target || target.noTimeout || !rules || rules.calmMode || rules.latePolicy === 'full') return null;
    const totalLimit = (target.timeLimitSec || 0) + (rules.latePolicy === 'grace_then_escape' ? (target.graceSec || 0) : 0);
    return Math.max(0, totalLimit - (target.elapsedSec || 0));
  }

  class PlayEncounterController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createPlayEncounterController: deps object is required');
      }
      this.deps = deps;
    }

    interactWithNearest() { return _interactWithNearest(this.deps); }
    completeCreatureCatch(target) { return _completeCreatureCatch(this.deps, target); }
    submitRiddleAnswer(choiceIdx) { return _submitRiddleAnswer(this.deps, choiceIdx); }
    formatLureDist(meters) { return _formatLureDist(this.deps, meters); }
    beckonNearestCreature(opts = {}) { return _beckonNearestCreature(this.deps, opts); }
    getActiveNavigationDestination() { return _getActiveNavigationDestination(this.deps); }
    announceNearest(opts = {}) { return _announceNearest(this.deps, opts); }
    getTargetRemainingDeadlineSec(target, rules) { return _getTargetRemainingDeadlineSec(this.deps, target, rules); }

    reset() {}
    dispose() { this.reset(); }
  }

  function createPlayEncounterController(deps) {
    return new PlayEncounterController(deps);
  }

  const api = { createPlayEncounterController, PlayEncounterController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.PlayEncounter = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

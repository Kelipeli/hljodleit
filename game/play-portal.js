/**
 * @module game/play-portal
 * Home portal rules, carrying capacity, walk-goal progress, level-up transitions, story homecoming, and portal delivery.
 *
 * Extracted in Assignment 8D Wave 5A (ADR-001 flat two-tier UMD layout).
 */
(function (root) {
  'use strict';

function _isHomePortalActive(d) {
    if (d.state.homePortalOverride === 'on') return true;
    if (d.state.homePortalOverride === 'off') return false;
    // Assignment 8G owner decision: portal OFF by default for under6 players so youngest players catch freely.
    return d.state.mode === 'indoor' && d.state.ageProfile !== 'under6';
  }

function _getPortalCarryCapacity(d) {
    if (d.state.tutorialStep > 0 || d.state.mode === 'indoor' || d.state.ageProfile === 'under6') return 1;
    return 3;
  }

function _portalRadiusM(d) {
    // Assignment 8G owner decision: 3.0 m outdoor portal radius for older players (age6to12, adult); preserve 4.5 m for under6.
    if (d.state.mode !== 'indoor') return d.state.ageProfile === 'under6' ? 4.5 : 3.0;
    const r = d.isIndoorRoomActive()
      ? Math.min(d.state.indoorRoom.halfW || 2.0, d.state.indoorRoom.halfL || 2.0)
      : (d.state.indoorRadiusM || 5.0);
    const base = Math.max(1.15, d.state.indoorCatchRadiusM || 1.0);
    return r <= 3.5 ? Math.min(base, Math.max(0.75, r * 0.34)) : base;
  }

function _isPortalProximityRequired(d) {
    // Assignment 8G.1 owner specification:
    // under6 may manually deliver from anywhere within active game when portal is enabled;
    // age6to12 and adult MUST be within portalRadiusM() (3.0 m outdoor default, room-scaled indoor).
    return d.state.ageProfile !== 'under6';
  }

function _getPortalDistanceM(d) {
    const cx = (d.state.parkCenter && Number.isFinite(d.state.parkCenter.x)) ? d.state.parkCenter.x : 0;
    const cy = (d.state.parkCenter && Number.isFinite(d.state.parkCenter.y)) ? d.state.parkCenter.y : 0;
    const px = (d.state.player && Number.isFinite(d.state.player.x)) ? d.state.player.x : 0;
    const py = (d.state.player && Number.isFinite(d.state.player.y)) ? d.state.player.y : 0;
    return Math.hypot(cx - px, cy - py);
  }

function _isPortalDeliveryWithinRange(d, homeDist) {
    if (!_isPortalProximityRequired(d)) return true;
    const dist = Number.isFinite(homeDist) ? homeDist : _getPortalDistanceM(d);
    return dist <= _portalRadiusM(d);
  }

const _portalOutOfRangeHintAt = new WeakMap();

function _announcePortalOutOfRange(d) {
    const now = typeof d.nowPerf === 'function' ? d.nowPerf() : Date.now();
    const lastAt = _portalOutOfRangeHintAt.has(d) ? _portalOutOfRangeHintAt.get(d) : -Infinity;
    if (now - lastAt < 2500) return;
    _portalOutOfRangeHintAt.set(d, now);
    _announcePortalDirection(d);
  }

function _isPortalDeliveryPending(d) {
    return _isHomePortalActive(d) && d.state.carriedCreatures.length >= _getPortalCarryCapacity(d);
  }

function _syncHomePortalCheckbox(d) {
    if (d.chkHomePortal) d.chkHomePortal.checked = _isHomePortalActive(d);
  }

function _advanceWalkGoalRescues(d, count) {
    if (d.state.mode !== 'gps' || !(d.state.walkGoalCount > 0) || !(count > 0)) return 0;
    d.state.walkGoalProgress += count;
    if (d.state.walkGoalProgress >= d.state.walkGoalCount) {
      const completedGoal = d.state.walkGoalCount;
      d.state.walkGoalProgress = d.state.walkGoalProgress % d.state.walkGoalCount;
      return completedGoal;
    }
    return 0;
  }

function _completePendingEscortsWithoutReturn(d, opts = {}) {
    if (!d.state.carriedCreatures || !d.state.carriedCreatures.length) {
      _releasePortalQueue(d, Boolean(opts.respawnIfNeeded));
      return 0;
    }
    const carried = d.state.carriedCreatures.slice();
    const count = carried.length;
    d.state.carriedCreatures = [];
    d.state.portalAnnouncedNear = false;
    // Clear Call Home upon completing delivery so isRoaming()/areTimersActive() resume and pendingRespawns never freeze.
    if (d.state.callHomeActive) {
      d.state.callHomeActive = false;
      if (typeof d.updateMediaMetadata === 'function') d.updateMediaMetadata(true);
    }
    d.state.portalDeliveredTotal += count;
    d.recordPortalDelivery(count);
    d.storage.recordStoryHomecoming(carried.map((c) => c.id), { fromTutorial: d.state.tutorialStep > 0, ageProfile: d.state.ageProfile });
    const goalDone = _advanceWalkGoalRescues(d, count);
    if (d.portalBanner) d.portalBanner.classList.add('hidden');
    if (d.state.introHunt && d.state.introHunt.active) {
      const firstArch = d.CREATURES.find((c) => c.id === carried[0].id);
      const firstName = firstArch ? firstArch.names[d.state.lang] : '';
      d.state.introHunt.active = false;
      d.state.introHunt.completed = true;
      d.state.introHuntCompleted = true;
      if (d.state.ageProfile === 'under6') {
        d.state.starTokens = (d.state.starTokens || 0) + 1;
      } else {
        d.state.score += count * 50;
      }
      d.saveScoreRecord(d.state.score, d.state.level);
      d.savePrefs();
      _releasePortalQueue(d, false);
      d.renderCollection();
      d.updateSummaryBox();
      d.showIntroNextActionCard(firstName || (firstArch && firstArch.id) || '');
      d.renderUI(undefined, true);
      return count;
    }
    _releasePortalQueue(d, opts.respawnIfNeeded !== false);
    if (opts.announce !== false && !d.isBrowsingMenus()) {
      const L = d.t();
      const baseMsg = typeof L.msgPortalEscortCompletedOff === 'function' ? L.msgPortalEscortCompletedOff(count) : '';
      const goalMsg = goalDone && typeof L.msgWalkGoalDone === 'function' ? ` ${L.msgWalkGoalDone(goalDone)}` : '';
      if (baseMsg) d.speakSystem(`${baseMsg}${goalMsg}`, true);
    }
    d.renderCollection();
    d.updateSummaryBox();
    d.renderUI(undefined, true);
    return count;
  }

function _releasePortalQueue(d, respawnIfNeeded = true) {
    d.state.carriedCreatures = [];
    d.state.portalAnnouncedNear = false;
    // Clear Call Home upon completing delivery so isRoaming()/areTimersActive() resume and pendingRespawns never freeze.
    if (d.state.callHomeActive) {
      d.state.callHomeActive = false;
      if (typeof d.updateMediaMetadata === 'function') d.updateMediaMetadata(true);
    }
    // Separate escort return distance/hints from the next creature hunt's O&M efficiency
    d.state.om.walkedSinceCatch = 0;
    d.state.hintsSinceLastCatch = 0;
    const def = d.state.deferredPortalRespawn;
    d.state.deferredPortalRespawn = null;
    if (respawnIfNeeded && def && d.state.tutorialStep === 0) {
      const activeLeft = d.state.targets.filter((tg) => !tg.found).length;
      if (def.spawnFullWave) {
        d.spawnParkTargets(false, { keepBanner: d.state.levelBannerOpen, keepParkCenter: _isHomePortalActive(d) });
      } else if (activeLeft + d.state.pendingRespawns.length < d.getActiveLevelRules().maxActive) {
        d.scheduleRespawn(Math.min(1.5, def.delaySec || 1.5), 'catch', def.avoidArchId);
      }
    }
  }

function _playPortalVoice(d, clipKey, fairytaleMsg, explorerMsg, onDone = null, announce = true) {
    if (d.state.toneStyle === 'explorer' && explorerMsg) {
      if (d.chkSrMode && d.chkSrMode.checked) {
        if (announce) d.announceSR(explorerMsg);
        if (typeof onDone === 'function') onDone();
        return;
      }
      if (d.hasNativeSpeechVoice(d.t().locale)) {
        d.speakSystem(explorerMsg, true, null, !announce, onDone);
      } else {
        // iOS Safari has no built-in Icelandic speechSynthesis voice; play the recorded Piper clip so Explorer Home Base is never dead-silent
        d.get_devSim().lastSpokenText = String(explorerMsg);
        d.playPiperClip('portal', clipKey, announce ? explorerMsg : null, onDone, true);
      }
      return;
    }
    if (announce && fairytaleMsg) d.announceSR(fairytaleMsg);
    d.playPiperClip('portal', clipKey, fairytaleMsg, onDone, true);
  }

function _buildPortalCarryGuidance(d, name) {
    const L = d.t();
    const hdx = d.state.parkCenter.x - d.state.player.x;
    const hdy = d.state.parkCenter.y - d.state.player.y;
    const dist = Math.hypot(hdx, hdy);
    const rel = d.relativeAngleDeg(hdx, hdy, d.state.player.heading);
    const dirText = d.directionPhrase(rel);
    const distText = d.distancePhrase(dist);
    if (dist <= _portalRadiusM(d)) {
      return typeof L.msgPortalCarryAtHome === 'function' ? L.msgPortalCarryAtHome(name) : L.msgPortalNear;
    }
    if (Math.abs(rel) <= 30 && typeof L.msgPortalCarryAhead === 'function') {
      return L.msgPortalCarryAhead(name, distText);
    }
    if (Math.abs(rel) >= 150 && typeof L.msgPortalCarryBehind === 'function') {
      return L.msgPortalCarryBehind(name, distText);
    }
    if (typeof L.msgPortalCarryDir === 'function') {
      return L.msgPortalCarryDir(name, dirText, distText);
    }
    return L.msgPortalCarryShort(name);
  }

function _announcePortalDirection(d) {
    d.state.portalBeaconHoldUntil = 0;
    const L = d.t();
    const hdx = d.state.parkCenter.x - d.state.player.x;
    const hdy = d.state.parkCenter.y - d.state.player.y;
    const dist = Math.hypot(hdx, hdy);
    const rel = d.relativeAngleDeg(hdx, hdy, d.state.player.heading);
    const dirText = d.directionPhrase(rel);
    const distText = d.distancePhrase(dist);
    if (dist <= _portalRadiusM(d)) {
      _playPortalVoice(d, 'near', L.msgPortalNear, L.explorerMsgNear, null, true);
    } else {
      const isExp = d.state.toneStyle === 'explorer';
      const msg = (isExp && typeof L.explorerMsgPortalHint === 'function')
        ? L.explorerMsgPortalHint(dirText, distText)
        : L.msgPortalHint(dirText, distText);
      d.speakSystem(msg, true, ['home_beacon', d.directionSysKey(rel), d.distanceSysKey(dist)]);
    }
  }

function _triggerLevelUp(d, newLevel, opts = {}) {
    const L = d.t();
    d.state.level = newLevel;
    let unlockedRiddlesNow = false;
    if (newLevel >= 2 && d.state.riddlesUserOverride !== 'off' && !d.chkRiddlesEnabled.checked) {
      d.chkRiddlesEnabled.checked = true;
      unlockedRiddlesNow = true;
    }
    d.saveScoreRecord(d.state.score, d.state.level);
    d.playLevelUpFanfare();
    d.haptic([60, 40, 60, 40, 120]);

    const nextRules = d.getActiveLevelRules();
    const lvlName = L.levelNames[Math.min(newLevel - 1, L.levelNames.length - 1)];
    const ruleSummary = L.levelRuleSummary(nextRules);
    const rec = d.loadScoreRecord();

    const snapSec = Math.max(1, Math.round((d.nowEpoch() - d.state.roundStartedAt) / 1000));
    const snapHints = d.state.roundHints;
    const snapAttempts = d.state.roundAttempts;
    const snapEscapes = d.state.roundEscapes;

    if (!opts.deferSpawn) {
      d.spawnParkTargets(false, { keepBanner: true, keepParkCenter: true });
    }
    d.state.levelBannerOpen = true;
    d.state.levelBannerAutoCloseAt = d.nowPerf() + 8000;
    d.setLabelWithIcon(d.victoryTitle, L.levelUpTitle(newLevel, lvlName));
    d.victoryStats.textContent = L.summaryText(
      snapSec, snapHints, snapAttempts, L.diffShort[d.state.difficulty],
      d.activePlayRadiusM(), d.state.score, d.state.level, rec.bestScore, rec.bestLevel,
      d.state.catchesTotal, snapEscapes
    );
    d.victoryRule.textContent = unlockedRiddlesNow ? `${L.msgRiddlesUnlocked} • ${ruleSummary}` : ruleSummary;
    d.setLabelWithIcon(d.btnPlayAgain, L.continueLevelBtn(newLevel));
    d.victoryCard.classList.remove('hidden');
    d.syncModalIsolation();

    const lvlMsg = L.msgLevelUp(newLevel, lvlName, unlockedRiddlesNow ? `${L.msgRiddlesUnlocked} ${ruleSummary}` : ruleSummary);
    d.addLog(lvlMsg);
    const leadToast = opts.leadToast ? `${opts.leadToast} ` : '';
    d.announceSR(`${leadToast}${lvlMsg}`);
    if (d.state.levelVoiceTimerId) d.clearSchedTimeout(d.state.levelVoiceTimerId);
    let levelVoiceFired = false;
    const playLevelUpVoice = () => {
      if (levelVoiceFired) return;
      levelVoiceFired = true;
      if (d.state.levelVoiceTimerId) {
        d.clearSchedTimeout(d.state.levelVoiceTimerId);
        d.state.levelVoiceTimerId = null;
      }
      if (d.state.running && !d.isBrowsingMenus() && !d.state.activeRiddle && !d.state.activeMovement && !d.chkSrMode.checked) {
        d.speakSystem(lvlMsg, true, unlockedRiddlesNow ? ['levelup', 'riddles_unlocked'] : ['levelup'], true, opts.afterLevelVoice || null);
      } else if (d.state.running && !d.isBrowsingMenus() && typeof opts.afterLevelVoice === 'function') {
        opts.afterLevelVoice();
      }
    };
    if (opts.waitForExternalChain) {
      // Safety fallback only if the preceding clip fails to invoke onEnded (longest win clip en|puffin|win is ~6.9s)
      d.state.levelVoiceTimerId = d.schedTimeout(playLevelUpVoice, 8500);
    } else {
      d.state.levelVoiceTimerId = d.schedTimeout(playLevelUpVoice, 2200);
    }

    d.renderLevelRules();
    d.updateSummaryBox();
    d.renderUI(undefined, true);
    d.updateMediaMetadata(true);
    return playLevelUpVoice;
  }

function _recordAndAnnounceStoryHomecoming(d, creatureIds, opts = {}) {
    const beforeProg = d.storage.loadStoryProgress(d.state.ageProfile);
    const beforeSet = new Set(beforeProg.unlockedChapters || []);
    const afterProg = d.storage.recordStoryHomecoming(creatureIds, {
      fromTutorial: Boolean(opts && opts.fromTutorial),
      ageProfile: d.state.ageProfile
    });
    const newlyUnlocked = (afterProg.unlockedChapters || []).filter((id) => !beforeSet.has(id));
    if (!d.state.announcedChapterUnlocks) d.state.announcedChapterUnlocks = new Set();
    const L = d.t();
    const unlockMsgs = [];
    for (const chId of newlyUnlocked) {
      if (d.state.announcedChapterUnlocks.has(chId)) continue;
      d.state.announcedChapterUnlocks.add(chId);
      const scene = d.StoryBank && d.StoryBank.scenes ? d.StoryBank.scenes[chId] : null;
      const titlesObj = scene && (scene.titles || scene.title);
      const rawTitle = (titlesObj && (titlesObj[d.state.lang] || titlesObj.en)) || chId;
      const title = String(rawTitle).replace(/^[^—]+—\s*/, '').trim() || rawTitle;
      const numMatch = /^ch(\d+)$/.exec(chId);
      const num = numMatch ? Number(numMatch[1]) : 1;
      if (chId === 'ch1' && typeof L.msgStoryChapterUnlockedFirst === 'function') {
        unlockMsgs.push(L.msgStoryChapterUnlockedFirst(title));
      } else if (typeof L.msgStoryChapterUnlocked === 'function') {
        unlockMsgs.push(L.msgStoryChapterUnlocked(num, title));
      }
    }
    const unlockText = unlockMsgs.join(' ');
    if (unlockText) {
      d.state.accomplishmentHoldUntil = Math.max(d.state.accomplishmentHoldUntil || 0, d.nowPerf() + 3000);
      d.addLog(unlockText);
    }
    return { progress: afterProg, newlyUnlocked, unlockText };
  }

function _canDeliverToPortal(d, opts) {
    if (!d.state.carriedCreatures.length) return false;
    // Prevent portal delivery bonuses while paused, inside an unrelated modal, waiting for intro choice, audio recovery, position confirmation, or while outdoor GPS is unreliable.
    if (!d.state.running || d.state.activeRiddle || d.state.activeMovement || d.isBrowsingMenus() || d.isAudioRecoveryBlocking() || d.state.introAwaitingChoice || d.isPositionConfirmationRequired()) return false;
    if (d.isAudioContextUnavailable()) {
      const ctxState = d.get_audioCtx().state;
      if (ctxState === 'interrupted' || ctxState === 'closed' || !d._audioDirector.getAudioResumePromise()) {
        d.showAudioRecoveryBanner();
      }
      return false;
    }
    if (d.state.introHunt && d.state.introHunt.active && (!d.get_audioCtx() || d.get_audioCtx().state !== 'running' || !d.state.introHunt.audioVerified)) {
      return false;
    }
    if (d.state.mode === 'gps' && !d.isGpsReady()) {
      if (opts && opts.manualCheckIn) d.speakSystem(d.t().msgGpsUnreliableStop, true);
      return false;
    }
    if (!_isPortalDeliveryWithinRange(d)) {
      if (opts && opts.manualCheckIn) _announcePortalOutOfRange(d);
      return false;
    }
    return true;
  }

function _deliverTutorialPortal(d, carried, firstDeliveredId) {
    const tutHomeRes = _recordAndAnnounceStoryHomecoming(d, carried.map((c) => c.id), { fromTutorial: true });
    d.playFairytalePortalOpenFanfare();
    d.haptic([40, 35, 60, 35, 90]);
    const doneMsg = tutHomeRes.unlockText ? `${d.getTutorialDoneText()} ${tutHomeRes.unlockText}` : d.getTutorialDoneText();
    const fireFinish = d.schedulePendingTutorialAction('finish', 2600, {
      silentDone: true,
      firstDeliveredId
    });
    _playPortalVoice(d, 'delivered_1', doneMsg, doneMsg, fireFinish, true);
    d.renderCollection();
    d.updateSummaryBox();
    d.renderUI(undefined, true);
  }

function _deliverIntroHuntPortal(d, count, firstArch, firstName) {
    d.state.introHunt.active = false;
    d.state.introHunt.completed = true;
    d.state.introHuntCompleted = true;
    if (d.state.ageProfile === 'under6') {
      d.state.starTokens = (d.state.starTokens || 0) + 1;
    } else {
      d.state.score += count * 50;
    }
    d.saveScoreRecord(d.state.score, d.state.level);
    d.savePrefs();
    d.playFairytalePortalOpenFanfare();
    d.haptic([40, 35, 60, 35, 90]);
    d.renderCollection();
    d.showIntroNextActionCard(firstName || (firstArch && firstArch.id) || '');
    d.renderUI(undefined, true);
  }

function _makePortalHomecomingHandler(d, firstDeliveredId) {
    return firstDeliveredId ? () => {
      d.playCharacterReaction(firstDeliveredId, 'homecoming', { chainedAfterVoice: true });
    } : null;
  }

function _deliverUnder6Portal(d, count, firstDeliveredId, L) {
    d.state.starTokens = (d.state.starTokens || 0) + 1;
    const crowns = Math.floor(d.state.starTokens / 3);
    const inCrown = d.state.starTokens % 3;
    const gotCrown = inCrown === 0;
    if (gotCrown && crowns + 1 > d.state.level) d.state.level = crowns + 1;
    d.saveScoreRecord(d.state.score, d.state.level);
    d.state.hudFlashText = L.under6CatchToast(gotCrown ? 3 : inCrown, gotCrown);
    d.state.hudFlashType = 'flash';
    d.state.hudFlashUntil = d.nowPerf() + 5000;
    const starMsg = gotCrown ? L.msgUnder6PortalCrown(crowns) : L.msgUnder6PortalStar(count, inCrown);
    if (gotCrown) d.playLevelUpFanfare();
    else d.playFairytalePortalOpenFanfare();
    d.haptic([40, 35, 60, 35, 90]);
    _playPortalVoice(d, count > 1 ? 'delivered_many' : 'delivered_1', starMsg, starMsg, _makePortalHomecomingHandler(d, firstDeliveredId), true);
  }

function _deliverStandardPortal(d, count, firstName, firstDeliveredId, portalHomeRes, portalWalkGoalDone, L) {
    const bonus = count * 50;
    d.state.score += bonus;
    d.saveScoreRecord(d.state.score, d.state.level);

    d.state.hudFlashText = L.portalBonusToast(count, bonus);
    d.state.hudFlashType = 'flash';
    d.state.hudFlashUntil = d.nowPerf() + 5000;

    const msgBase = count > 1 ? L.msgPortalDeliveredMany(count, bonus) : L.msgPortalDelivered1(firstName, bonus);
    const expBase = count > 1 ? L.explorerMsgDeliveredMany(count, bonus) : L.explorerMsgDelivered1(firstName, bonus);
    const goalSuffix = (portalWalkGoalDone && typeof L.msgWalkGoalDone === 'function') ? ` ${L.msgWalkGoalDone(portalWalkGoalDone)}` : '';
    const unlockSuffix = portalHomeRes.unlockText ? ` ${portalHomeRes.unlockText}` : '';
    const msg = `${msgBase}${unlockSuffix}${goalSuffix}`;
    const expMsg = `${expBase}${unlockSuffix}${goalSuffix}`;
    const clipKey = count > 1 ? 'delivered_many' : 'delivered_1';
    const afterHome = _makePortalHomecomingHandler(d, firstDeliveredId);

    const newLevel = d.getLevelForScore(d.state.score);
    if (newLevel > d.state.level) {
      const playLvlVoice = _triggerLevelUp(d, newLevel, { deferSpawn: false, leadToast: L.portalBonusToast(count, bonus), waitForExternalChain: true, afterLevelVoice: afterHome });
      _playPortalVoice(d, clipKey, msg, expMsg, playLvlVoice, false);
      return true;
    }

    d.playFairytalePortalOpenFanfare();
    d.haptic([40, 35, 60, 35, 90]);
    _playPortalVoice(d, clipKey, msg, expMsg, afterHome, true);
    return false;
  }

function _triggerPostPortalRespawn(d, def) {
    const activeLeft = d.state.targets.filter((tg) => !tg.found).length;
    if (def && def.spawnFullWave) {
      d.spawnParkTargets(false, { keepBanner: d.state.levelBannerOpen, keepParkCenter: _isHomePortalActive(d) });
    } else if (def) {
      d.scheduleRespawn(Math.min(1.8, def.delaySec || 1.8), 'catch', def.avoidArchId);
    } else if (activeLeft === 0 && d.state.pendingRespawns.length === 0) {
      d.spawnParkTargets(false, { keepParkCenter: _isHomePortalActive(d) });
    }
  }

function _deliverCarriedToPortal(d, opts = {}) {
    if (!_canDeliverToPortal(d, opts)) return false;
    const hadPortalFocus = d.isFocusInside(d.portalBanner);
    const L = d.t();
    const carried = d.state.carriedCreatures.slice();
    const count = carried.length;
    d.state.carriedCreatures = [];
    d.state.portalAnnouncedNear = false;
    // Clear Call Home upon completing delivery so isRoaming()/areTimersActive() resume and pendingRespawns never freeze.
    if (d.state.callHomeActive) {
      d.state.callHomeActive = false;
      if (typeof d.updateMediaMetadata === 'function') d.updateMediaMetadata(true);
    }
    // Separate escort return distance/hints from the next creature hunt's O&M efficiency
    d.state.om.walkedSinceCatch = 0;
    d.state.hintsSinceLastCatch = 0;

    const firstArch = d.CREATURES.find((c) => c.id === carried[0].id);
    const firstName = firstArch ? firstArch.names[d.state.lang] : '';

    // Preserve estimated indoor player coordinates, heading, and calibrated room center on delivery;
    // only clear transient motion buffers (explicit recentering remains available via recenterIndoorHome).
    if (d.state.mode === 'indoor' && typeof d.get_indoorPdr() !== 'undefined' && d.get_indoorPdr()) {
      d.get_indoorPdr().clearPendingMotion();
    }

    if (d.portalBanner) d.portalBanner.classList.add('hidden');
    if (hadPortalFocus) d.restorePlayFocus();

    // Tutorial Step 5 completion: sending the tutorial Cricket through the Fairytale Portal finishes Tutorial!
    const firstDeliveredId = carried[0] ? carried[0].id : null;
    if (d.state.tutorialStep > 0) {
      _deliverTutorialPortal(d, carried, firstDeliveredId);
      return true;
    }

    d.state.portalDeliveredTotal += count;
    d.recordPortalDelivery(count);
    const portalHomeRes = _recordAndAnnounceStoryHomecoming(d, carried.map((c) => c.id), { fromTutorial: false });
    d.state.accomplishmentHoldUntil = Math.max(d.state.accomplishmentHoldUntil || 0, d.nowPerf() + 2600);
    const portalWalkGoalDone = _advanceWalkGoalRescues(d, count);
    const def = d.state.deferredPortalRespawn;
    d.state.deferredPortalRespawn = null;

    if (d.state.introHunt && d.state.introHunt.active) {
      _deliverIntroHuntPortal(d, count, firstArch, firstName);
      return true;
    }

    // Under-6: reward Fairytale Portal delivery with a joyful Star Token / Star Crown (zero point numbers!)
    if (d.state.ageProfile === 'under6') {
      _deliverUnder6Portal(d, count, firstDeliveredId, L);
    } else if (_deliverStandardPortal(d, count, firstName, firstDeliveredId, portalHomeRes, portalWalkGoalDone, L)) {
      return true;
    }

    _triggerPostPortalRespawn(d, def);
    d.renderCollection();
    d.updateSummaryBox();
    d.renderUI(undefined, true);
    d.updateMediaMetadata(true);
    return true;
  }

  class PlayPortalController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createPlayPortalController: deps object is required');
      }
      this.deps = deps;
    }

    isHomePortalActive() { return _isHomePortalActive(this.deps); }
    getPortalCarryCapacity() { return _getPortalCarryCapacity(this.deps); }
    portalRadiusM() { return _portalRadiusM(this.deps); }
    isPortalProximityRequired() { return _isPortalProximityRequired(this.deps); }
    getPortalDistanceM() { return _getPortalDistanceM(this.deps); }
    isPortalDeliveryWithinRange(homeDist) { return _isPortalDeliveryWithinRange(this.deps, homeDist); }
    isPortalDeliveryPending() { return _isPortalDeliveryPending(this.deps); }
    syncHomePortalCheckbox() { return _syncHomePortalCheckbox(this.deps); }
    advanceWalkGoalRescues(count) { return _advanceWalkGoalRescues(this.deps, count); }
    completePendingEscortsWithoutReturn(opts = {}) { return _completePendingEscortsWithoutReturn(this.deps, opts); }
    releasePortalQueue(respawnIfNeeded = true) { return _releasePortalQueue(this.deps, respawnIfNeeded); }
    playPortalVoice(clipKey, fairytaleMsg, explorerMsg, onDone = null, announce = true) { return _playPortalVoice(this.deps, clipKey, fairytaleMsg, explorerMsg, onDone, announce); }
    buildPortalCarryGuidance(name) { return _buildPortalCarryGuidance(this.deps, name); }
    announcePortalDirection() { return _announcePortalDirection(this.deps); }
    triggerLevelUp(newLevel, opts = {}) { return _triggerLevelUp(this.deps, newLevel, opts); }
    recordAndAnnounceStoryHomecoming(creatureIds, opts = {}) { return _recordAndAnnounceStoryHomecoming(this.deps, creatureIds, opts); }
    deliverCarriedToPortal(opts = {}) { return _deliverCarriedToPortal(this.deps, opts); }

    reset() { _portalOutOfRangeHintAt.delete(this.deps); }
    dispose() { this.reset(); }
  }

  function createPlayPortalController(deps) {
    return new PlayPortalController(deps);
  }

  const api = { createPlayPortalController, PlayPortalController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.PlayPortal = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

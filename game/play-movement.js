/**
 * @module game/play-movement
 * Movement challenge card rendering, hint timers, audio playback, action recording, and heading tracking.
 *
 * Extracted in Assignment 8D Wave 5A (ADR-001 flat two-tier UMD layout).
 */
(function (root) {
  'use strict';

function _renderMovementCard(d) {
    const mv = d.state.activeMovement;
    if (!mv || !d.movementCard) return;
    const L = d.t();
    const ch = mv.challenge;
    const hintsLeft = Math.max(0, mv.maxHints - mv.hintsUsed);
    const promptText = (ch.langs && ch.langs[d.state.lang]) || ch.langs.en;
    d.setLabelWithIcon(d.movementTitle, `${mv.target.arch.names[d.state.lang]} — ${L.movementCardTitle} ${mv.target.arch.icon || ''}`.trim());
    if (d.movementQuestion) d.movementQuestion.textContent = promptText;
    if (d.movementProgress) d.movementProgress.textContent = L.movementProgressText(mv.progress, ch.targetCount, hintsLeft);
    if (d.btnRepeatMovement) d.setLabelWithIcon(d.btnRepeatMovement, L.repeatMovement);
    const encPauseLbl = d.state.running ? L.pause : L.resume;
    if (d.btnRiddlePause) d.setLabelWithIcon(d.btnRiddlePause, encPauseLbl);
    if (d.btnMovementPause) d.setLabelWithIcon(d.btnMovementPause, encPauseLbl);
    if (d.btnMovementStep) d.setLabelWithIcon(d.btnMovementStep, L.movementStepBtn(ch.action));
    if (d.btnMovementSkip) d.btnMovementSkip.textContent = L.movementSkipBtn;
    if (d.movementHint) d.movementHint.textContent = L.movementHintIdle(ch.action);
  }

function _clearMovementHintTimer(d) {
    if (d.state.movementHintTimerId) {
      d.clearSchedTimeout(d.state.movementHintTimerId);
      d.state.movementHintTimerId = null;
    }
  }

function _getStallHintId(d, mv) {
    return d.HljodleitRules.getStallHintId(mv.challenge.action, mv.progress);
  }

function _playMovementHintClip(d, hintId) {
    const mv = d.state.activeMovement;
    if (!mv) return;
    const entry = d.MOVEMENT_HINTS[hintId];
    const hintText = entry ? (entry[d.state.lang] || entry.en) : '';
    if (hintText) d.announceSR(hintText);
    d.playPiperClip('mv', hintId, hintText, () => {
      if (d.state.activeMovement === mv && d.state.running) _scheduleMovementHintTimer(d);
    }, true);
  }

function _scheduleMovementHintTimer(d, delayMs) {
    _clearMovementHintTimer(d);
    const mv = d.state.activeMovement;
    if (!mv || !d.state.running || d.isBrowsingMenus()) return;
    const maxAuto = typeof mv.maxAutoReminders === 'number' ? mv.maxAutoReminders : 2;
    if ((mv.autoRemindersUsed || 0) >= maxAuto) return;
    const waitMs = typeof delayMs === 'number' && Number.isFinite(delayMs)
      ? delayMs
      : (d.state.ageProfile === 'under6' ? 14000 : 12000);
    d.state.movementHintTimerId = d.schedTimeout(() => {
      d.state.movementHintTimerId = null;
      if (!d.state.activeMovement || d.state.activeMovement !== mv || !d.state.running || d.isBrowsingMenus()) return;
      if ((mv.autoRemindersUsed || 0) >= maxAuto) return;
      // Automatic reminders never consume a player's wrong-attempt allowance!
      mv.autoRemindersUsed = (mv.autoRemindersUsed || 0) + 1;
      const hintId = _getStallHintId(d, mv);
      _renderMovementCard(d);
      _playMovementHintClip(d, hintId);
    }, waitMs);
  }

function _playActiveMovementAudio(d, scheduleHint = true) {
    const mv = d.state.activeMovement;
    if (!mv) return;
    _clearMovementHintTimer(d);
    // Generous safety fallback only if spoken audio never fires onEnded; primary timer starts after instructions finish.
    if (scheduleHint) _scheduleMovementHintTimer(d, 18000);
    const promptText = (mv.challenge.langs && mv.challenge.langs[d.state.lang]) || mv.challenge.langs.en;
    d.announceSR(promptText);
    d.playPiperClip('mv', mv.challenge.id, promptText, () => {
      if (scheduleHint && d.state.activeMovement === mv && d.state.running) {
        _scheduleMovementHintTimer(d);
      }
    }, true);
  }

function _startMovementChallenge(d, target, forcedId = null) {
    if (!target) return false;
    if (d.state.levelVoiceTimerId) {
      d.clearSchedTimeout(d.state.levelVoiceTimerId);
      d.state.levelVoiceTimerId = null;
    }
    if (d.state.levelBannerOpen) {
      d.state.levelBannerOpen = false;
      d.victoryCard.classList.add('hidden');
    }
    let challenge = d.pickNextMovementChallenge(forcedId);
    // SAF-002: When indoors without a forced challenge ID, avoid forward-step or jump challenges if remaining clearance is tight.
    if (!forcedId && d.state.mode === 'indoor' && challenge && (challenge.action === 'steps' || challenge.action === 'jump')) {
      const remClearance = d.getRemainingIndoorClearanceM();
      const needed = challenge.action === 'steps'
        ? ((challenge.targetCount || 2) * (d.state.strideM || 0.52) + Math.max(0.45, (d.state.strideM || 0.52) * 1.1))
        : 2.0;
      if (remClearance < needed) {
        const turnPool = d.MOVEMENT_CHALLENGES.filter((c) => c.action === 'turn_left' || c.action === 'turn_right');
        if (turnPool.length) {
          challenge = turnPool[Math.floor(d.rand() * turnPool.length)];
        }
      }
    }
    const maxWrong = d.getMovementMaxHintsForProfile();
    d.state.activeMovement = {
      target,
      challenge,
      progress: 0,
      hintsUsed: 0,
      maxHints: maxWrong,
      wrongAttempts: 0,
      maxWrongAttempts: maxWrong,
      autoRemindersUsed: 0,
      maxAutoReminders: 2,
      turnAccumDeg: 0,
      lastHeadingDeg: d.state.player.heading,
      lastTurnAt: 0,
      lastWrongTurnAt: 0,
      straySteps: 0
    };
    d.state.movementOpenedAt = d.nowPerf();
    d.recordDiag('movement', `start ${challenge.action} target=${challenge.targetCount} mode=${d.state.mode}/${d.state.outdoorAreaMode}`);
    if (typeof d.get_indoorPdr() !== 'undefined' && d.get_indoorPdr()) d.get_indoorPdr().clearPendingMotion();
    _renderMovementCard(d);
    if (d.movementCard) d.movementCard.classList.remove('hidden');
    d.syncModalIsolation();
    if (d.movementTitle && typeof d.movementTitle.focus === 'function') {
      try { d.movementTitle.focus({ preventScroll: true }); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    }
    _playActiveMovementAudio(d, true);
    d.renderUI(undefined, true);
    d.updateMediaMetadata(true);
    return true;
  }

function _closeMovementChallenge(d) {
    const hadFocus = d.isFocusInside(d.movementCard);
    _clearMovementHintTimer(d);
    d.state.activeMovement = null;
    if (d.movementCard) d.movementCard.classList.add('hidden');
    d.syncModalIsolation();
    if (hadFocus) {
      if (d.state.tutorialStep > 0 && d.tutorialCard && !d.tutorialCard.classList.contains('hidden')) {
        d.focusSafely(d.tutorialTitle);
      } else {
        d.restorePlayFocus();
      }
    }
    d.updateMediaMetadata(true);
  }

function _failMovementChallengeToScurry(d) {
    const mv = d.state.activeMovement;
    if (!mv) return;
    const target = mv.target;
    const name = target.arch.names[d.state.lang];
    d.haptic(60);
    _closeMovementChallenge(d);
    if (d.get_audioCtx() && target.panner) d.playScurrySound(d.get_audioCtx(), target.panner.input);
    const scurryMsg = d.t().msgScurry(name);
    d.announceSR(scurryMsg);
    const wrongKey = (d.rand() < 0.5 && d.EMBEDDED_AUDIO.tts[`${d.state.lang}|${target.arch.id}|wrong2`]) ? 'wrong2' : 'wrong';
    d.playPiperClip(target.arch.id, wrongKey, scurryMsg);

    d.state.streak = 0;
    target.wrongTries = (target.wrongTries || 0) + 1;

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
    d.updateSummaryBox();
    d.renderUI(undefined, true);
  }

function _skipMovementChallenge(d) {
    const mv = d.state.activeMovement;
    if (!mv) return;
    const target = mv.target;
    target._mvDone = true;
    const name = target.arch.names[d.state.lang];
    _closeMovementChallenge(d);
    const msg = d.t().msgMovementSkipped(name);
    d.speakSystem(msg, true);
    d.renderUI(undefined, true);
  }

function _recordMovementAction(d, actionType, fromAccessibleBtn = false, opts = null) {
    const mv = d.state.activeMovement;
    if (!mv || !d.state.running) return false;
    if (d.isAudioRecoveryBlocking && d.isAudioRecoveryBlocking()) return false;
    // Block sensor-driven walking steps while position confirmation is required or outdoor GPS is unready;
    // keep stationary turns and the explicit accessible button fallback (#btnMovementStep) usable.
    if (!fromAccessibleBtn && (actionType === 'steps' || actionType === 'step')) {
      if (d.isPositionConfirmationRequired && d.isPositionConfirmationRequired()) return false;
      if (d.state.mode === 'gps' && d.isGpsReady && !d.isGpsReady()) return false;
    }
    const expected = mv.challenge.action;
    const preserveTurnAccum = Boolean(opts && opts.preserveTurnAccum);

    if (actionType === expected) {
      mv.progress++;
      if (!preserveTurnAccum) mv.turnAccumDeg = 0;
      mv.straySteps = 0;
      d.playMovementStepNote(mv.progress);
      d.haptic(25);
      if (mv.progress >= mv.challenge.targetCount) {
        mv.target._mvDone = true;
        const tgt = mv.target;
        _closeMovementChallenge(d);
        d.completeCreatureCatch(tgt);
        return true;
      }
      _renderMovementCard(d);
      d.updateMediaMetadata(true);
      _scheduleMovementHintTimer(d);
      return true;
    }

    if (fromAccessibleBtn) return false;

    // Ignore natural foot-shifting while turning or preparing to jump
    if (actionType === 'steps' && (expected === 'turn_left' || expected === 'turn_right')) {
      return false;
    }
    if (actionType === 'steps' && expected === 'jump') {
      mv.straySteps = (mv.straySteps || 0) + 1;
      if (mv.straySteps < 3) return false;
      mv.straySteps = 0;
    }

    _clearMovementHintTimer(d);
    const maxWrong = typeof mv.maxWrongAttempts === 'number' ? mv.maxWrongAttempts : mv.maxHints;
    const wrongCount = typeof mv.wrongAttempts === 'number' ? mv.wrongAttempts : mv.hintsUsed;
    if (wrongCount < maxWrong) {
      mv.wrongAttempts = wrongCount + 1;
      mv.hintsUsed = mv.wrongAttempts;
      d.playMovementMismatchTone();
      d.haptic(35);
      _renderMovementCard(d);
      const hintId = d.getMismatchHintId(expected, actionType);
      _playMovementHintClip(d, hintId);
      return false;
    }

    _failMovementChallengeToScurry(d);
    return false;
  }

function _processTurnAccumulation(d, mv, now, wantLeft, leftThresh, rightThresh) {
    const targetDir = wantLeft ? 'turn_left' : 'turn_right';
    const wrongDir = wantLeft ? 'turn_right' : 'turn_left';
    const targetThresh = wantLeft ? leftThresh : rightThresh;
    const wrongThresh = wantLeft ? rightThresh : leftThresh;
    const targetSign = wantLeft ? -1 : 1;

    while (d.state.activeMovement === mv && (targetSign * mv.turnAccumDeg) >= targetThresh) {
      mv.turnAccumDeg -= targetSign * targetThresh;
      mv.lastTurnAt = now;
      d.recordDiag('movement', `detect ${targetDir} expected=${mv.challenge.action}`);
      _recordMovementAction(d, targetDir, false, { preserveTurnAccum: true });
    }
    if (d.state.activeMovement === mv && (-targetSign * mv.turnAccumDeg) >= wrongThresh && (now - (mv.lastWrongTurnAt || 0) >= 450)) {
      mv.turnAccumDeg += targetSign * wrongThresh;
      mv.lastWrongTurnAt = now;
      d.recordDiag('movement', `detect ${wrongDir} expected=${mv.challenge.action}`);
      _recordMovementAction(d, wrongDir, false, { preserveTurnAccum: true });
    }
  }

function _feedMovementHeading(d, newHeadingDeg) {
    const mv = d.state.activeMovement;
    if (!mv || !d.state.running || d.isBrowsingMenus()) return;
    const wantLeft = mv.challenge.action === 'turn_left';
    const wantRight = mv.challenge.action === 'turn_right';
    // Ignore unrelated heading changes during stepping or jumping challenges
    if (!wantLeft && !wantRight) {
      mv.lastHeadingDeg = newHeadingDeg;
      return;
    }
    const now = d.nowPerf();
    const prev = typeof mv.lastHeadingDeg === 'number' ? mv.lastHeadingDeg : newHeadingDeg;
    const delta = ((newHeadingDeg - prev + 540) % 360) - 180;
    // Ignore tiny sub-1.5° compass jitter WITHOUT advancing lastHeadingDeg so smooth 60 Hz turns still accumulate!
    if (Math.abs(delta) < 1.5) return;
    mv.lastHeadingDeg = newHeadingDeg;
    if (Math.abs(delta) > 150) return;
    // Adult cane-wobble grace: ignore wrong-turn wobble during the first 2.5s settle window
    const isAdult = d.state.ageProfile === 'adult';
    const inAdultSettleGrace = isAdult && (now - (d.state.movementOpenedAt || 0) < 2500);
    if (inAdultSettleGrace && ((wantLeft && delta > 0) || (wantRight && delta < 0))) return;
    mv.turnAccumDeg = (mv.turnAccumDeg || 0) + delta;

    // Require 72° for simple single-turn prompts and 82° per quarter-turn for multi-turn 180°/270°/360° exercises,
    // preserving legitimate rotational overshoot across continuous turns without artificial cooldown blocks.
    const baseTurnThresh = (mv.challenge.targetCount >= 2) ? 82 : 72;
    const leftThresh = (isAdult && wantRight) ? 78 : (wantLeft ? baseTurnThresh : 72);
    const rightThresh = (isAdult && wantLeft) ? 78 : (wantRight ? baseTurnThresh : 72);
    _processTurnAccumulation(d, mv, now, wantLeft, leftThresh, rightThresh);
  }

  class PlayMovementController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createPlayMovementController: deps object is required');
      }
      this.deps = deps;
    }

    renderMovementCard() { return _renderMovementCard(this.deps); }
    clearMovementHintTimer() { return _clearMovementHintTimer(this.deps); }
    getStallHintId(mv) { return _getStallHintId(this.deps, mv); }
    playMovementHintClip(hintId) { return _playMovementHintClip(this.deps, hintId); }
    scheduleMovementHintTimer(delayMs) { return _scheduleMovementHintTimer(this.deps, delayMs); }
    playActiveMovementAudio(scheduleHint = true) { return _playActiveMovementAudio(this.deps, scheduleHint); }
    startMovementChallenge(target, forcedId = null) { return _startMovementChallenge(this.deps, target, forcedId); }
    closeMovementChallenge() { return _closeMovementChallenge(this.deps); }
    failMovementChallengeToScurry() { return _failMovementChallengeToScurry(this.deps); }
    skipMovementChallenge() { return _skipMovementChallenge(this.deps); }
    recordMovementAction(actionType, fromAccessibleBtn = false, opts = null) { return _recordMovementAction(this.deps, actionType, fromAccessibleBtn, opts); }
    feedMovementHeading(newHeadingDeg) { return _feedMovementHeading(this.deps, newHeadingDeg); }

    reset() {}
    dispose() { this.reset(); }
  }

  function createPlayMovementController(deps) {
    return new PlayMovementController(deps);
  }

  const api = { createPlayMovementController, PlayMovementController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.PlayMovement = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

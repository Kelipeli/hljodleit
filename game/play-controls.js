/**
 * @module game/play-controls
 * Simulation controls, Call-Home toggle, headset gestures, foreground recovery, intro next-action card, restart, and exit hunt.
 *
 * Extracted in Assignment 8D Wave 5B (ADR-001 flat two-tier UMD layout).
 * Uses _d as the injected deps parameter so local loop variables cannot shadow it.
 */
(function (root) {
  'use strict';

function _dismissLevelBanner(_d) {
    if (_d.state.levelBannerOpen || (_d.victoryCard && !_d.victoryCard.classList.contains('hidden'))) {
      const hadFocus = _d.isFocusInside(_d.victoryCard);
      const lostFocus = typeof document !== 'undefined' && (!document.activeElement || document.activeElement === document.body);
      _d.state.levelBannerOpen = false;
      if (_d.victoryCard) _d.victoryCard.classList.add('hidden');
      _d.syncModalIsolation();
      if (hadFocus || lostFocus) _d.restorePlayFocus();
    }
  }

function _moveSim(_d, dirSign) {
    const allowIndoorFallback = _d.state.mode === 'indoor' && !!_d.state.indoorFallbackControls;
    if (_d.state.mode !== 'sim' && !allowIndoorFallback) return;
    _dismissLevelBanner(_d);
    const prevX = _d.state.player.x;
    const prevY = _d.state.player.y;
    const unitStep = allowIndoorFallback ? (_d.state.strideM || 0.55) : _d.simStepMeters();
    const step = unitStep * dirSign;
    const rad = (_d.state.player.heading * Math.PI) / 180;
    _d.state.player.x += Math.sin(rad) * step;
    _d.state.player.y += Math.cos(rad) * step;
    _d.recordPlayerMovement(prevX, prevY, _d.state.player.x, _d.state.player.y);
    _d.playFootstepSound();
    _d.tick();
  }

function _turnSim(_d, deltaDeg) {
    const allowIndoorFallback = _d.state.mode === 'indoor' && !!_d.state.indoorFallbackControls;
    if (_d.state.mode !== 'sim' && !allowIndoorFallback) return;
    _dismissLevelBanner(_d);
    _d.state.player.heading = _d.normalizeDeg(_d.state.player.heading + deltaDeg);
    _d.playCompassTick();
    _d.tick();
  }

function _calibrateHeadingForward(_d) {
    if (_d.state.mode === 'gps') {
      // Outdoors uses true north-referenced coordinates: never zero arbitrary headings against north
      _d.state.headingOffsetDeg = 0;
      _d.speakSystem(_d.t().msgCalibrateOutdoorInfo, true);
      _d.tick();
      return;
    } else if (_d.state.mode === 'indoor') {
      _d.state.indoorOriginDeg = Number.isFinite(_d.state.lastRawCompassDeg) ? _d.state.lastRawCompassDeg : null;
      _d.state.player.heading = 0;
      _d.state.lastLeashHeadingDeg = null;
      if (typeof _d.get_indoorPdr() !== 'undefined' && _d.get_indoorPdr()) {
        _d.get_indoorPdr().headingDeg = 0;
        if (typeof _d.get_indoorPdr().syncHeadingReference === 'function') _d.get_indoorPdr().syncHeadingReference();
      }
    } else {
      _d.state.player.heading = 0;
    }
    _d.speakSystem(_d.t().msgCalibrated, true, ['cal_done']);
    _d.tick();
  }

function _toggleCallHome(_d) {
    _d.initAudio();
    if (!_d.state.callHomeActive && _d.state.mode === 'gps' && !_d.isGpsReady()) {
      _d.speakSystem(_d.t().msgGpsUnreliableStop, true);
      return;
    }
    _d.state.callHomeActive = !_d.state.callHomeActive;
    _d.state.lastTickAt = _d.nowPerf();
    if (_d.state.callHomeActive) {
      const hdx = _d.state.parkCenter.x - _d.state.player.x;
      const hdy = _d.state.parkCenter.y - _d.state.player.y;
      const dist = Math.max(0, Math.round(Math.hypot(hdx, hdy)));
      const rel = _d.relativeAngleDeg(hdx, hdy, _d.state.player.heading);
      _d.speakSystem(_d.t().msgCallHomeOn(_d.directionPhrase(rel), dist), true, ['home_beacon', _d.directionSysKey(rel)]);
    } else {
      _d.speakSystem(_d.t().msgCallHomeOff, true, ['call_home_off']);
    }
    _d.renderUI();
    _updateMediaMetadata(_d, true);
  }

  // =========================================================================
  // Headset Media Controls Protocol (MediaSession + Silent WAV Anchor from engine/spatial-audio.js)
  // =========================================================================
function _syncMediaSessionHandlers(_d, forceClear = false) { return _d._audioDirector.syncMediaSessionHandlers(forceClear); }
function _reassertMediaAnchor(_d) { return _d._audioDirector.reassertMediaAnchor(); }
function _startMediaAnchor(_d) { return _d._audioDirector.startMediaAnchor(); }
function _stopMediaAnchor(_d, keepHandlers = false) { return _d._audioDirector.stopMediaAnchor(keepHandlers); }
function _updateMediaMetadata(_d, force = false) { return _d._audioDirector.updateMediaMetadata(force); }

function _speakSingleRiddleChoice(_d, riddle, selIdx) {
    if (!riddle || _d.chkSrMode.checked || !_d.chkSpeech.checked) return;
    _d.stopAllVoice();
    if (riddle.isSoundMatch && Array.isArray(riddle.choiceIds) && riddle.choiceIds[selIdx]) {
      _d.playSysClipQueue([`num_${selIdx + 1}`, `name_${riddle.choiceIds[selIdx]}`]);
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && _d.hasNativeSpeechVoice(_d.t().locale)) {
      let utt = null;
      try {
        utt = new SpeechSynthesisUtterance(`${selIdx + 1}. ${riddle.choices[selIdx]}`);
        utt.lang = _d.t().locale;
        utt.rate = 1.0;
        const doneSingle = () => {
          _d.activeSynthUtterances.delete(utt);
          if (_d.activeSynthUtterances.size === 0) _d.voice.setSynthSpeakUntil(0);
          _d.updateContinuousSpeechDucking();
        };
        _d.trackSynthUtterance(utt);
        _d.voice.setSynthSpeakUntil(_d.nowPerf() + Math.min(9000, Math.max(4000, String(riddle.choices[selIdx] || '').length * 80)));
        _d.updateContinuousSpeechDucking();
        utt.onend = doneSingle;
        utt.onerror = doneSingle;
        window.speechSynthesis.speak(utt);
        return;
      } catch (_) {
        if (utt) _d.activeSynthUtterances.delete(utt);
      }
    }
    _d.playSysClipQueue([`num_${selIdx + 1}`]);
  }

function _handleHeadsetAction(_d, gesture, sourceAction = 'media') {
    if (_d.state.headsetMode === 'off') return false;
    if (_d.get_audioCtx() && (_d.get_audioCtx().state === 'interrupted' || _d.get_audioCtx().state === 'suspended')) {
      if (_d.state.running) {
        _d.ensureAudioRunning();
        _reassertMediaAnchor(_d);
      } else if (_d.get_audioCtx().state === 'interrupted') {
        return false;
      }
    }

    // Keep OS media session playing during hands-free single-click pauses (before any early lockout return)
    if (_d.state.running && _d.state.headsetMode === 'handsfree' && sourceAction === 'pause') {
      _reassertMediaAnchor(_d);
    }

    // Narrowly scoped hands-free recording exception: allow designated single-click marking while
    // Outdoor Quick Settings is open for an explicitly active boundary or linear route recording session,
    // without allowing unrelated headset actions or accidental gameplay resume.
    const outdoorRecordingEligible = Boolean(
      gesture === 'single' &&
      _d.state.activeTab === 'play' &&
      !(typeof _d.get_storyState() !== 'undefined' && _d.get_storyState() && _d.get_storyState().open) &&
      !(typeof _d.get_practiceState() !== 'undefined' && _d.get_practiceState() && _d.get_practiceState().open) &&
      (!_d.state.quickDrawerOpen || _d.state.quickDrawerPane === 'outdoor') &&
      (
        (_d.state.customZone && (_d.state.customZone.phase === 'recording' || _d.state.customZone.phase === 'choose_home')) ||
        (_d.state.linearRoute && _d.state.linearRoute.recording)
      )
    );
    if (outdoorRecordingEligible) {
      const nowRec = _d.nowPerf();
      if (nowRec - _d.state.lastHeadsetActionAt < 450) return false;
      _d.state.lastHeadsetActionAt = nowRec;
      if (_d.state.customZone && _d.state.customZone.phase === 'recording') return _d.markCustomZoneCorner();
      if (_d.state.customZone && _d.state.customZone.phase === 'choose_home') return _d.finalizeCustomZoneHome('here');
      if (_d.state.linearRoute && _d.state.linearRoute.recording) return _d.markLinearRoutePoint(true);
    }

    if (_d.isBrowsingMenus()) return false;

    const now = _d.nowPerf();
    if (now - _d.state.lastHeadsetActionAt < 450) return false;
    _d.state.lastHeadsetActionAt = now;

    if (!_d.state.running) {
      if (gesture === 'single' && (_d.state.headsetMode === 'pausesafe' || sourceAction === 'play' || sourceAction === 'key')) {
        _d.setGameRunning(true, true);
        return true;
      }
      return false;
    }

    if (_d.state.headsetMode === 'pausesafe' && gesture === 'single') {
      _d.playHeadsetAck('beacon');
      _d.setGameRunning(false, true);
      return true;
    }

    const cmd = _d.state.headsetMode === 'handsfree'
      ? (gesture === 'single' ? 'primary' : gesture === 'double' ? 'secondary' : 'tertiary')
      : (gesture === 'double' ? 'primary' : gesture === 'triple' ? 'secondary' : null);
    if (!cmd) return false;

    if (_d.state.levelBannerOpen) _dismissLevelBanner(_d);

    if (_d.state.callHomeActive) {
      if (cmd === 'primary' || cmd === 'tertiary') {
        _d.playHeadsetAck('beacon');
        _toggleCallHome(_d);
        return true;
      }
      if (cmd === 'secondary') {
        _d.playHeadsetAck('step');
        const hdx = _d.state.parkCenter.x - _d.state.player.x;
        const hdy = _d.state.parkCenter.y - _d.state.player.y;
        const dist = Math.max(0, Math.round(Math.hypot(hdx, hdy)));
        const rel = _d.relativeAngleDeg(hdx, hdy, _d.state.player.heading);
        _d.speakSystem(_d.t().msgCallHomeHint(_d.directionPhrase(rel), dist), true, ['home_beacon', _d.directionSysKey(rel)]);
        return true;
      }
    }

    if (_d.state.activeMovement) {
      if (cmd === 'primary') {
        if (now - _d.state.movementOpenedAt < 1200) return false;
        _d.playHeadsetAck('step');
        _d.playActiveMovementAudio(true);
        return true;
      }
      if (cmd === 'secondary') {
        const mv = _d.state.activeMovement;
        _d.playHeadsetAck('step');
        if (mv.hintsUsed < mv.maxHints) {
          mv.hintsUsed++;
          _d.renderMovementCard();
          _d.playMovementHintClip(_d.getStallHintId(mv));
        } else {
          _d.playActiveMovementAudio(true);
        }
        return true;
      }
      if (cmd === 'tertiary') {
        _d.playHeadsetAck('confirm');
        _d.recordMovementAction(_d.state.activeMovement.challenge.action, true);
        return true;
      }
    }

    if (_d.state.activeRiddle) {
      if (cmd === 'primary') {
        // 1200 ms lockout prevents a child's extra catch click from accidentally submitting choice #1
        if (now - _d.state.riddleOpenedAt < 1200) return false;
        _d.playHeadsetAck('confirm');
        _d.submitRiddleAnswer(_d.state.activeRiddle.selectedIdx);
        _updateMediaMetadata(_d, true);
        return true;
      }
      if (cmd === 'secondary') {
        _d.playHeadsetAck('step');
        _d.highlightRiddleChoice(_d.state.activeRiddle.selectedIdx + 1, true);
        _speakSingleRiddleChoice(_d, _d.state.activeRiddle.riddle, _d.state.activeRiddle.selectedIdx);
        return true;
      }
      if (cmd === 'tertiary') {
        _d.playHeadsetAck('step');
        _d.playActiveRiddleAudio();
        return true;
      }
    }

    if (cmd === 'primary') {
      _d.playHeadsetAck('confirm');
      _d.interactWithNearest();
      _updateMediaMetadata(_d, true);
      return true;
    }
    if (cmd === 'secondary') {
      _d.playHeadsetAck('step');
      _d.announceNearest();
      return true;
    }
    if (cmd === 'tertiary') {
      _d.playHeadsetAck('beacon');
      _toggleCallHome(_d);
      return true;
    }
    return false;
  }

async function _requestWakeLock(_d) { return _d._audioDirector.requestWakeLock(); }
async function _releaseWakeLock(_d) { return _d._audioDirector.releaseWakeLock(); }

function _recoverForegroundSession(_d, ev) {
    if (document.hidden || (ev && ev.type === 'pagehide')) {
      if (_d.isIndoorRoomRecording() || (_d.state.indoorRoom && _d.state.indoorRoom.pending)) _d.cancelIndoorRoomMapping(false, false);
      if (_d.state.strideCal && (_d.state.strideCal.active || _d.state.strideCal.pending)) _d.cancelStrideCalibration(false);
      if (typeof _d.get_storyState() !== 'undefined' && _d.get_storyState() && _d.get_storyState().open && _d.get_storyState().playing) {
        _d.pauseStoryPlayer();
      }
      if (typeof _d.get_practiceState() !== 'undefined' && _d.get_practiceState() && _d.get_practiceState().active && !_d.get_practiceState().paused) {
        _d.pausePracticeSession({ fromHidden: true });
      }
      // Protect ordinary adventures from hidden-page timeouts, escape penalties, and movement challenge hints.
      if (_d.state.mode === 'indoor' && (_d.state.running || _d.state.sessionConfigured)) {
        if (_d.get_indoorTracker()) {
          _d.get_indoorTracker().onBackgroundEntry(_d.nowPerf(), _d.captureCurrentIndoorReference());
          _d.syncIndoorTrackerToState();
        }
      }
      if (_d.state.mode === 'gps' && _d.state.gpsFilterState) {
        _d.GpsNav.resetGpsFilterState(_d.state.gpsFilterState);
      }
      if (_d.state.running) {
        _d.state.wasHiddenWhileRunning = true;
        _d.state.lastTickAt = _d.nowPerf();
        _d.clearMovementHintTimer();
      }
      _d.stopAllTargetSfxSources();
      _d.stopAllVoice();
      if (typeof _d.clearTestAudioTimers === 'function') _d.clearTestAudioTimers();
      if (typeof _d.stopFairytaleChorus === 'function') _d.stopFairytaleChorus();
      if (typeof _d.get_indoorPdr() !== 'undefined' && _d.get_indoorPdr() && typeof _d.get_indoorPdr().clearPendingMotion === 'function') {
        _d.get_indoorPdr().clearPendingMotion();
      }
      return;
    }
    if (typeof _d.get_practiceState() !== 'undefined' && _d.get_practiceState() && _d.get_practiceState().active) {
      // Never clear boundary or safe-origin recovery automatically on foreground return
      if (_d.get_practiceState().boundarySuspended || _d.get_practiceState().phase === 'boundary_recovery') {
        _d.speakSystem(_d.Llearn().practiceBoundaryPausedSafety, true);
        if (_d.$('btnExBoundarySafeRestart')) _d.focusSafely(_d.$('btnExBoundarySafeRestart'));
        return;
      }
      if (_d.get_practiceState().phase === 'need_safe_origin') {
        _d.speakSystem(_d.Llearn().practiceNeedSafeOrigin, true);
        if (_d.$('btnExConfirmSafeOrigin')) _d.focusSafely(_d.$('btnExConfirmSafeOrigin'));
        return;
      }
      if (_d.get_practiceState().pausedFromHidden && _d.get_practiceState().paused) {
        _d.get_practiceState().pausedFromHidden = false;
        _d.speakSystem(_d.Llearn().practiceResumedFromHidden, true);
        if (_d.$('btnExPause')) _d.focusSafely(_d.$('btnExPause'));
        return;
      }
    }
    // Always process indoor foreground return for configured sessions (even if paused while hidden!)
    let indoorFgRes = null;
    if (_d.state.mode === 'indoor' && _d.get_indoorTracker() && _d.get_indoorTracker().getSnapshot().hidden) {
      indoorFgRes = _d.get_indoorTracker().onForegroundReturn(_d.nowPerf());
      _d.syncIndoorTrackerToState();
      _d.resumeIndoorMotion();
      _d.rearmIndoorSensorWatchdog(_d.nowPerf());
      if (indoorFgRes.enteredConfirmation && _d.state.running) {
        _d.presentPositionConfirmationUI(indoorFgRes.state.reason || 'unobserved_background_motion', { returningFromHidden: true });
      } else {
        _d.syncPositionRecoveryUI();
      }
    }
    if (_d.state.running || _d.isOutdoorRecordingActive()) {
      const returningFromHidden = Boolean(_d.state.wasHiddenWhileRunning);
      _d.state.wasHiddenWhileRunning = false;
      _d.state.lastTickAt = _d.nowPerf();
      const resumePromise = _d.ensureAudioRunning();
      _requestWakeLock(_d);
      if (_d.state.headsetMode !== 'off') _startMediaAnchor(_d);
      if (returningFromHidden && _d.state.running) {
        if (_d.state.mode === 'indoor' && !indoorFgRes) {
          if (typeof _d.get_indoorPdr() !== 'undefined' && _d.get_indoorPdr()) {
            _d.get_indoorPdr().onResume();
            _d.get_indoorPdr().clearPendingMotion();
          }
          _d.syncPositionRecoveryUI();
        }
        if (_d.state.audioRecoveryOpen) {
          _d.attemptAudioRecovery({ fromForeground: true });
        } else if (_d.isAudioContextUnavailable() && (_d.get_audioCtx().state === 'interrupted' || _d.get_audioCtx().state === 'closed' || (!_d._audioDirector.getAudioResumePromise() && _d._audioDirector.isResumeRejectedUntilGesture()))) {
          _d.showAudioRecoveryBanner();
        }
        if (_d.state.activeMovement) {
          _d.scheduleMovementHintTimer(9000);
        }
        if (!_d.state.audioRecoveryOpen && (!_d.get_audioCtx() || _d.get_audioCtx().state === 'running') && !_d.isBrowsingMenus() && !_d.state.activeRiddle && !_d.state.activeMovement && !_d.isPositionConfirmationRequired() && (_d.state.mode !== 'gps' || _d.isGpsReady())) {
          if (!_d.flushPendingTutorialActionIfReady()) {
            const rem = _d.getCurrentAdventureObjectiveReminder();
            const msg = typeof _d.t().msgForegroundResumeReminder === 'function' ? _d.t().msgForegroundResumeReminder(rem) : '';
            if (msg) _d.speakSystem(msg, false);
          }
        } else if (_d.state.tutorialPendingAction && resumePromise && typeof resumePromise.then === 'function') {
          resumePromise.then(() => { _d.flushPendingTutorialActionIfReady(); }).catch((err) => { void err; });
        }
      }
    }
  }

function _showIntroNextActionCard(_d, creatureName) {
    _d.state.introAwaitingChoice = true;
    _d.state.pendingRespawns = [];
    _d.state.deferredPortalRespawn = null;
    if (Array.isArray(_d.state.targets)) {
      for (const tg of _d.state.targets) {
        if (tg && tg._activeSfxSource) {
          try { tg._activeSfxSource.stop(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
          tg._activeSfxSource = null;
        }
      }
    }
    const L = _d.t();
    if (_d.introNextTitle) _d.setTextIfChanged(_d.introNextTitle, L.introNextTitle(creatureName));
    if (_d.introNextDesc) _d.setTextIfChanged(_d.introNextDesc, L.introNextDesc(creatureName));
    if (_d.btnIntroNextHunt) _d.setTextIfChanged(_d.btnIntroNextHunt, L.introNextHuntBtn);
    if (_d.btnIntroOpenCollection) _d.setTextIfChanged(_d.btnIntroOpenCollection, _d.stripTrailingIcon(L.tabCollection));
    if (_d.introNextActionCard) _d.introNextActionCard.classList.remove('hidden');
    if (!_d.isBrowsingMenus()) {
      if (_d.introNextTitle) _d.focusSafely(_d.introNextTitle);
      const didFocus = Boolean(_d.introNextTitle && document.activeElement === _d.introNextTitle);
      const msg = `${L.introNextTitle(creatureName)} ${L.introNextDesc(creatureName)}`;
      if (didFocus && _d.chkSrMode && _d.chkSrMode.checked) {
        _d.get_devSim().lastSpokenText = msg;
      } else {
        _d.speakSystem(msg, true);
      }
    }
  }

function _hideIntroNextActionCard(_d) {
    _d.state.introAwaitingChoice = false;
    if (_d.introNextActionCard) _d.introNextActionCard.classList.add('hidden');
  }

function _syncSessionControlRow(_d) {
    if (_d.sessionControlRowWrap) {
      const showControls = Boolean((_d.state.running || _d.state.sessionConfigured) && _d.state.tutorialStep === 0);
      _d.sessionControlRowWrap.classList.toggle('hidden', !showControls);
    }
  }

function _restartCurrentHunt(_d, fromGesture = false) {
    _d.stopAllVoice();
    const wasAudioRecovery = Boolean(_d.state.audioRecoveryOpen);
    const audioInterrupted = Boolean(_d.get_audioCtx() && _d.get_audioCtx().state === 'interrupted');
    const droppedCarried = Array.isArray(_d.state.carriedCreatures) ? _d.state.carriedCreatures.length : 0;
    if (_d.state.tutorialStep > 0) {
      _d.clearPendingTutorialAction();
      _d.state.tutorialStep = 0;
      if (_d.tutorialCard) _d.tutorialCard.classList.add('hidden');
      _d.tutorialStartedFromPausedSession = false;
    }
    if (!audioInterrupted) _d.hideAudioRecoveryBanner();
    _hideIntroNextActionCard(_d);
    _d.closeRiddle();
    _d.closeMovementChallenge();
    _d.releasePortalQueue(false);
    _d.state.pendingRespawns = [];
    _d.state.deferredPortalRespawn = null;

    let keepPosConfirmation = false;
    let restartConfirmReason = 'restart_unresolved';
    if (_d.state.mode === 'indoor') {
      const calCheck = _d.validateIndoorCalibration();
      const hasValidCoords = Number.isFinite(_d.state.player.x) && Number.isFinite(_d.state.player.y) && Number.isFinite(_d.state.player.heading);
      if (!calCheck.valid || !hasValidCoords) {
        _d.state.running = false;
        _d.stopTickLoop();
        if (_d.startPromptCard) _d.openStartPrompt({ initialIndoorView: 'configure', silent: true, initialAnnouncement: _d.t().msgInvalidIndoorCalibration });
        else _d.speakSystem(_d.t().msgInvalidIndoorCalibration, true);
        return;
      }
      if (_d.get_indoorTracker()) {
        const rst = _d.get_indoorTracker().onRestart(_d.nowPerf());
        _d.syncIndoorTrackerToState();
        keepPosConfirmation = Boolean(rst.state.confirmationRequired);
        restartConfirmReason = rst.state.reason || 'restart_unresolved';
      } else {
        keepPosConfirmation = _d.isPositionConfirmationRequired();
      }
      // Preserve current physical position, heading, calibrated parkCenter, room dimensions,
      // and any unresolved position confirmation state.
    }

    _d.state.sessionConfigured = true;
    _d.state.running = true;
    _d.state.lastTickAt = _d.nowPerf();
    if (typeof _d.get_indoorPdr() !== 'undefined' && _d.get_indoorPdr()) {
      _d.get_indoorPdr().onResume();
      _d.get_indoorPdr().clearPendingMotion();
    }
    _d.btnStart.classList.remove('primary');
    _d.btnStart.classList.add('warn');
    _d.btnAnnounce.disabled = false;
    _d.setLabelWithIcon(_d.btnStart, _d.t().pause);
    _d.startTickLoop();
    const spawnedOk = _d.spawnParkTargets(false, { keepParkCenter: _d.state.mode === 'indoor' });
    _syncSessionControlRow(_d);
    _d.syncPositionRecoveryUI();
    _d.renderUI(undefined, true);
    if (!spawnedOk) return;
    if (keepPosConfirmation) {
      _d.presentPositionConfirmationUI(restartConfirmReason);
      return;
    }
    if (wasAudioRecovery || audioInterrupted) {
      _d.safeResumeAudioContext(Boolean(fromGesture));
      _d.set_sfxLoadPromise(null);
      _d.loadEmbeddedSfx().then(() => {
        if (_d.state.running) _d.tick();
      });
    } else {
      _d.tick();
    }
    if (audioInterrupted && _d.get_audioCtx() && _d.get_audioCtx().state === 'interrupted') {
      _d.showAudioRecoveryBanner();
    } else {
      const L = _d.t();
      const carriedNote = (droppedCarried > 0 && typeof L.msgHuntReleasedCarried === 'function')
        ? ` ${L.msgHuntReleasedCarried(droppedCarried)}`
        : '';
      _d.speakSystem(`${L.msgHuntRestarted}${carriedNote}`, true);
    }
  }

function _exitCurrentHunt(_d) {
    const droppedCarried = Array.isArray(_d.state.carriedCreatures) ? _d.state.carriedCreatures.length : 0;
    _d.hideAudioRecoveryBanner();
    _hideIntroNextActionCard(_d);
    if (_d.get_indoorTracker()) {
      _d.get_indoorTracker().terminateSession();
    }
    _d.syncPositionRecoveryUI();
    _d.closeRiddle();
    _d.closeMovementChallenge();
    _d.releasePortalQueue(false);
    _d.clearPendingTutorialAction();
    _d.state.tutorialStep = 0;
    if (_d.tutorialCard) _d.tutorialCard.classList.add('hidden');
    _d.tutorialStartedFromPausedSession = false;
    if (_d.state.introHunt) _d.state.introHunt.active = false;
    if (_d.state.running) _d.setGameRunning(false, false);
    else _d.stopAllVoice();
    _d.state.sessionConfigured = false;
    _d.resetIndoorSensorWatchdog(_d.nowPerf());
    _d.clearTargets();
    _d.setLabelWithIcon(_d.btnStart, _d.state.toneStyle === 'explorer' ? _d.t().explorerStartBtn : _d.t().start);
    _syncSessionControlRow(_d);
    _d.renderUI(undefined, true);
    if (_d.btnStart) _d.focusSafely(_d.btnStart);
    const L = _d.t();
    const carriedNote = (droppedCarried > 0 && typeof L.msgHuntReleasedCarried === 'function')
      ? ` ${L.msgHuntReleasedCarried(droppedCarried)}`
      : '';
    _d.speakSystem(`${L.msgHuntExited}${carriedNote}`, true);
  }

  class PlayControlsController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createPlayControlsController: deps object is required');
      }
      this.deps = deps;
    }

    dismissLevelBanner() { return _dismissLevelBanner(this.deps); }
    moveSim(dirSign) { return _moveSim(this.deps, dirSign); }
    turnSim(deltaDeg) { return _turnSim(this.deps, deltaDeg); }
    calibrateHeadingForward() { return _calibrateHeadingForward(this.deps); }
    toggleCallHome() { return _toggleCallHome(this.deps); }
    syncMediaSessionHandlers(forceClear = false) { return _syncMediaSessionHandlers(this.deps, forceClear); }
    reassertMediaAnchor() { return _reassertMediaAnchor(this.deps); }
    startMediaAnchor() { return _startMediaAnchor(this.deps); }
    stopMediaAnchor(keepHandlers = false) { return _stopMediaAnchor(this.deps, keepHandlers); }
    updateMediaMetadata(force = false) { return _updateMediaMetadata(this.deps, force); }
    speakSingleRiddleChoice(riddle, selIdx) { return _speakSingleRiddleChoice(this.deps, riddle, selIdx); }
    handleHeadsetAction(gesture, sourceAction = 'media') { return _handleHeadsetAction(this.deps, gesture, sourceAction); }
    async requestWakeLock() { return _requestWakeLock(this.deps); }
    async releaseWakeLock() { return _releaseWakeLock(this.deps); }
    recoverForegroundSession(ev) { return _recoverForegroundSession(this.deps, ev); }
    showIntroNextActionCard(creatureName) { return _showIntroNextActionCard(this.deps, creatureName); }
    hideIntroNextActionCard() { return _hideIntroNextActionCard(this.deps); }
    syncSessionControlRow() { return _syncSessionControlRow(this.deps); }
    restartCurrentHunt(fromGesture = false) { return _restartCurrentHunt(this.deps, fromGesture); }
    exitCurrentHunt() { return _exitCurrentHunt(this.deps); }

    reset() {}
    dispose() { this.reset(); }
  }

  function createPlayControlsController(deps) {
    return new PlayControlsController(deps);
  }

  const api = { createPlayControlsController, PlayControlsController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.PlayControls = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

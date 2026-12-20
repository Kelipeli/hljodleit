/**
 * @module game/story-player
 * Interactive Fairytale Story Player, branching dialogue, transcript, checkpoints, and character reactions.
 *
 * Extracted in Assignment 8D Wave 1 (ADR-001 flat two-tier UMD layout).
 * Exports:
 *   - createStoryPlayerController(deps) -> { storyState, getStoryUi, getStorySpeakerName, clearStoryTimers, stopStoryAudio, schedStoryTimer, buildStorySequence, getStoryClipText, renderStoryTranscript, renderStoryChoiceUI, syncStoryPlayerLocale, selectStoryChoice, finishStoryScene, showMissingStoryAudio, retryMissingStoryClip, readMissingStoryLine, continueMissingStoryLine, playStoryEventAt, resolveStoryCheckpointPosition, openStoryScene, pauseStoryPlayer, resumeStoryPlayer, stepBackStoryPlayer, restartStoryPlayer, isElementVisibleForFocus, closeStoryPlayer, playCharacterReaction, reset, dispose }
 */
(function (root) {
  'use strict';

  function _getStoryUi(_c) {
    const L = _c.deps.t();
    return (L && L.storyUi) ? L.storyUi : {};
  }

  function _getStorySpeakerName(_c, speakerId) {
    const ch = _c.deps.StoryBank && _c.deps.StoryBank.characters && _c.deps.StoryBank.characters[speakerId];
    if (ch && ch.names && ch.names[_c.deps.state.lang]) return ch.names[_c.deps.state.lang];
    return speakerId || '';
  }

  function _clearStoryTimers(_c) {
    while (_c.storyState.timers.length) {
      _c.deps.clearSchedTimeout(_c.storyState.timers.pop());
    }
  }

  function _stopStoryAudio(_c) {
    _clearStoryTimers(_c);
    _c.deps.stopAllVoice();
    if (typeof _c.deps.stopStorySfx === 'function') _c.deps.stopStorySfx();
  }

  function _schedStoryTimer(_c, fn, ms) {
    const tid = _c.deps.schedTimeout(() => {
      const i = _c.storyState.timers.indexOf(tid);
      if (i >= 0) _c.storyState.timers.splice(i, 1);
      fn();
    }, ms);
    _c.storyState.timers.push(tid);
    return tid;
  }

  function _buildStorySequence(_c, sceneId, firstHomecomingCreature, selectedBranchId) {
    if (!_c.deps.StoryBank || !_c.deps.StoryBank.scenes || !_c.deps.StoryBank.scenes[sceneId]) return [];
    const scene = _c.deps.StoryBank.scenes[sceneId];
    const pipFirst = firstHomecomingCreature === 'cricket';
    const flat = [];
    let seq = 0;
    const pushEv = (ev, prefix) => {
      const tag = ev.clip || ev.sfx || ev.id || ev.type;
      flat.push({ ...ev, eventId: `${prefix}_${seq++}_${tag}` });
    };
    (scene.events || []).forEach((ev) => {
      if (ev.type === 'branch_if_pip_first') {
        const chosen = pipFirst ? (ev.pipEvents || []) : (ev.otherEvents || []);
        const pfx = pipFirst ? 'open_pip' : 'open_other';
        chosen.forEach((sub) => pushEv(sub, pfx));
      } else if (ev.type === 'choice') {
        pushEv(ev, 'choice');
        if (selectedBranchId) {
          const opt = (ev.options || []).find((o) => o.id === selectedBranchId);
          if (opt && Array.isArray(opt.events)) {
            opt.events.forEach((sub, bi) => {
              flat.push({ ...sub, _branchId: opt.id, eventId: `branch_${opt.id}_${bi}_${sub.clip || sub.sfx || sub.type}` });
            });
          }
        }
      } else {
        pushEv(ev, 'main');
      }
    });
    return flat;
  }

  function _getStoryClipText(_c, clip) {
    if (!clip) return '';
    return clip[_c.deps.state.lang] || '';
  }

  function _renderStoryTranscript(_c, force = false) {
    const body = _c.deps.$('storyTranscriptBody');
    if (!body || !_c.deps.StoryBank) return;
    const sig = `${_c.deps.state.lang}|${_c.storyState.sceneId}|${_c.storyState.firstHomecomingCreature || ''}|${_c.storyState.selectedBranchId || ''}|${_c.storyState.events.length}`;
    if (!force && sig === _c.storyState.lastTranscriptSig) return;
    _c.storyState.lastTranscriptSig = sig;
    body.innerHTML = '';
    _c.storyState.events.forEach((ev) => {
      if ((ev.type === 'dialogue' || ev.type === 'line') && _c.deps.StoryBank.clips[ev.clip]) {
        const clip = _c.deps.StoryBank.clips[ev.clip];
        const p = document.createElement('p');
        p.textContent = `${_getStorySpeakerName(_c, clip.speaker)}: ${_getStoryClipText(_c, clip)}`;
        body.appendChild(p);
      }
    });
  }

  function _renderStoryChoiceUI(_c, ev, force = false) {
    const wrap = _c.deps.$('storyChoiceWrap');
    const promptEl = _c.deps.$('storyChoicePrompt');
    const btnsEl = _c.deps.$('storyChoiceButtons');
    if (!wrap || !btnsEl || !ev) return;
    const sUi = _getStoryUi(_c);
    const promptTxt = (ev.prompt && ev.prompt[_c.deps.state.lang]) || sUi.choicePrompt;
    if (promptEl) _c.deps.setTextIfChanged(promptEl, promptTxt);
    const sig = `${_c.deps.state.lang}|${ev.id || ev.eventId || ''}|${(ev.options || []).map((o) => o.id).join(',')}`;
    if (force || sig !== _c.storyState.lastChoiceSig) {
      _c.storyState.lastChoiceSig = sig;
      btnsEl.innerHTML = '';
      (ev.options || []).forEach((opt) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'primary';
        btn.setAttribute('data-choice-id', opt.id);
        const lbls = opt.labels || opt.label || {};
        btn.textContent = lbls[_c.deps.state.lang] || opt.id;
        btn.addEventListener('click', () => _selectStoryChoice(_c, opt.id));
        btnsEl.appendChild(btn);
      });
    }
    wrap.classList.remove('hidden');
  }

  function _syncStoryPlayerLocale(_c, langChanged = false) {
    const sUi = _getStoryUi(_c);
    if (_c.deps.$('btnStoryBack10')) _c.deps.setTextIfChanged(_c.deps.$('btnStoryBack10'), sUi.btnPrevDialogue);
    if (_c.deps.$('btnStoryRestart')) _c.deps.setTextIfChanged(_c.deps.$('btnStoryRestart'), sUi.btnRestart);
    if (_c.deps.$('btnStoryClose')) _c.deps.setTextIfChanged(_c.deps.$('btnStoryClose'), sUi.btnClose);
    if (_c.deps.$('btnStoryTranscript')) {
      _c.deps.setTextIfChanged(_c.deps.$('btnStoryTranscript'), _c.storyState.transcriptOpen ? sUi.btnHideTranscript : sUi.btnTranscript);
      _c.deps.setAttrIfChanged(_c.deps.$('btnStoryTranscript'), 'aria-expanded', _c.storyState.transcriptOpen ? 'true' : 'false');
    }
    if (_c.deps.$('storyTranscriptHeading')) _c.deps.setTextIfChanged(_c.deps.$('storyTranscriptHeading'), sUi.transcriptHeading);
    if (_c.deps.$('btnStoryStartRescue')) _c.deps.setTextIfChanged(_c.deps.$('btnStoryStartRescue'), sUi.btnStartRescue);
    if (_c.deps.$('btnStoryNextPreview')) _c.deps.setTextIfChanged(_c.deps.$('btnStoryNextPreview'), sUi.btnNextPreview);
    if (_c.deps.$('btnStoryListenAgain')) _c.deps.setTextIfChanged(_c.deps.$('btnStoryListenAgain'), sUi.btnListenAgain);
    if (_c.deps.$('btnStoryReturnBook')) _c.deps.setTextIfChanged(_c.deps.$('btnStoryReturnBook'), sUi.btnReturnStorybook);
    if (_c.deps.$('btnStoryReturnPlay')) _c.deps.setTextIfChanged(_c.deps.$('btnStoryReturnPlay'), sUi.btnReturnPlay);
    if (_c.deps.$('storyMissingText')) _c.deps.setTextIfChanged(_c.deps.$('storyMissingText'), sUi.statusMissingClip);
    if (_c.deps.$('btnStoryRetry')) _c.deps.setTextIfChanged(_c.deps.$('btnStoryRetry'), sUi.btnRetryRecording);
    if (_c.deps.$('btnStoryReadLine')) _c.deps.setTextIfChanged(_c.deps.$('btnStoryReadLine'), sUi.btnReadLine);
    if (_c.deps.$('btnStoryContinueLine')) _c.deps.setTextIfChanged(_c.deps.$('btnStoryContinueLine'), sUi.btnContinueLine);
    if (_c.deps.$('btnStoryMissingClose')) _c.deps.setTextIfChanged(_c.deps.$('btnStoryMissingClose'), sUi.btnClose);
    if (_c.deps.$('btnStoryPlayPause')) {
      _c.deps.setTextIfChanged(_c.deps.$('btnStoryPlayPause'), _c.storyState.playing ? sUi.btnPause : (_c.storyState.paused ? sUi.btnResume : sUi.btnPlay));
    }
    if (!_c.storyState.open || !_c.deps.StoryBank || !_c.storyState.sceneId) return;
    const scene = _c.deps.StoryBank.scenes[_c.storyState.sceneId];
    if (scene && _c.deps.$('storyPlayerTitle')) {
      const titles = scene.titles || scene.title || {};
      _c.deps.setTextIfChanged(_c.deps.$('storyPlayerTitle'), titles[_c.deps.state.lang] || '');
    }
    if (_c.deps.$('storyPlayerStatus')) {
      const statusText = _c.storyState.missingAudio
        ? sUi.statusMissingClip
        : (_c.storyState.waitingChoice
          ? sUi.statusChoiceReady
          : (_c.storyState.completed ? sUi.statusDone : (_c.storyState.paused ? sUi.statusPaused : sUi.statusPlaying)));
      _c.deps.setTextIfChanged(_c.deps.$('storyPlayerStatus'), statusText);
    }
    _renderStoryTranscript(_c, langChanged);
    const curEv = _c.storyState.events[_c.storyState.idx];
    if (curEv && (curEv.type === 'dialogue' || curEv.type === 'line') && _c.deps.StoryBank.clips[curEv.clip]) {
      const clip = _c.deps.StoryBank.clips[curEv.clip];
      if (_c.deps.$('storyPlayerSpeaker')) _c.deps.setTextIfChanged(_c.deps.$('storyPlayerSpeaker'), _getStorySpeakerName(_c, clip.speaker));
      if (_c.deps.$('storyPlayerLine')) _c.deps.setTextIfChanged(_c.deps.$('storyPlayerLine'), _getStoryClipText(_c, clip));
    }
    if (_c.storyState.waitingChoice && _c.storyState.choiceEvent) {
      _renderStoryChoiceUI(_c, _c.storyState.choiceEvent, langChanged);
    }
    if (langChanged && _c.storyState.playing && !_c.storyState.waitingChoice && !_c.storyState.missingAudio && !_c.storyState.completed) {
      _c.storyState.sessionId++;
      _stopStoryAudio(_c);
      _playStoryEventAt(_c, _c.storyState.idx);
    }
  }

  function _selectStoryChoice(_c, optionId) {
    if (!_c.storyState.open || !_c.storyState.waitingChoice || !_c.storyState.choiceEvent) return false;
    const ev = _c.storyState.choiceEvent;
    const opt = (ev.options || []).find((o) => o.id === optionId);
    if (!opt) return false;
    const choiceEventId = ev.eventId;
    _c.storyState.waitingChoice = false;
    _c.storyState.missingAudio = false;
    _c.storyState.selectedBranchId = opt.id;
    _c.storyState.choiceEvent = null;
    // Move focus to a stable surviving element BEFORE hiding the choice controls so focus never drops to document.body
    if (_c.deps.$('storyPlayerLine')) _c.deps.focusSafely(_c.deps.$('storyPlayerLine'));
    else if (_c.deps.$('btnStoryPlayPause')) _c.deps.focusSafely(_c.deps.$('btnStoryPlayPause'));
    if (_c.deps.$('storyChoiceWrap')) _c.deps.$('storyChoiceWrap').classList.add('hidden');
    if (_c.deps.$('storyMissingWrap')) _c.deps.$('storyMissingWrap').classList.add('hidden');
    // Reconstruct canonical sequence cleanly from unchanged StoryBank so branch is inserted exactly once
    _c.storyState.events = _buildStorySequence(_c, _c.storyState.sceneId, _c.storyState.firstHomecomingCreature, opt.id);
    const choiceIdx = _c.storyState.events.findIndex((e) => e.eventId === choiceEventId);
    const nextIdx = choiceIdx >= 0 ? choiceIdx + 1 : _c.storyState.idx + 1;
    _c.storyState.playing = true;
    _c.storyState.paused = false;
    _renderStoryTranscript(_c, true);
    _syncStoryPlayerLocale(_c, false);
    _playStoryEventAt(_c, nextIdx);
    return true;
  }

  function _finishStoryScene(_c) {
    _c.storyState.playing = false;
    _c.storyState.paused = false;
    _c.storyState.waitingChoice = false;
    _c.storyState.missingAudio = false;
    _c.storyState.completed = true;
    _clearStoryTimers(_c);
    if (_c.deps.$('storyMissingWrap')) _c.deps.$('storyMissingWrap').classList.add('hidden');
    if (_c.storyState.sceneId) {
      // Teaser/preview scenes must not mark full chapters completed or unlock later chapters
      if (!/_teaser$|_preview$/i.test(_c.storyState.sceneId)) {
        _c.deps.storage.markStoryChapterCompleted(_c.storyState.sceneId, _c.storyState.selectedBranchId);
      }
      _c.deps.storage.saveStoryCheckpoint(null, 0, null, null, _c.storyState.sceneId);
    }
    const curScene = (_c.deps.StoryBank && _c.deps.StoryBank.scenes) ? _c.deps.StoryBank.scenes[_c.storyState.sceneId] : null;
    const nextPreviewId = (curScene && curScene.nextPreviewSceneId && _c.deps.StoryBank.scenes[curScene.nextPreviewSceneId])
      ? curScene.nextPreviewSceneId
      : (_c.storyState.sceneId === 'ch1' && _c.deps.StoryBank && _c.deps.StoryBank.scenes && _c.deps.StoryBank.scenes.ch2_teaser ? 'ch2_teaser' : null);
    _c.storyState.nextPreviewSceneId = nextPreviewId;
    const finishWrap = _c.deps.$('storyFinishWrap');
    if (finishWrap) finishWrap.classList.remove('hidden');
    const rescueWrap = _c.deps.$('btnStoryStartRescueWrap');
    if (rescueWrap) rescueWrap.classList.toggle('hidden', _c.storyState.sceneId !== 'intro');
    const nextWrap = _c.deps.$('btnStoryNextPreviewWrap');
    if (nextWrap) nextWrap.classList.toggle('hidden', !nextPreviewId);
    _syncStoryPlayerLocale(_c, false);
    _c.deps.renderCollection();
    const sUi = _getStoryUi(_c);
    _c.deps.announceSR(sUi.statusDone);
    const focusTarget = (_c.storyState.sceneId === 'intro' && _c.deps.$('btnStoryStartRescue'))
      ? _c.deps.$('btnStoryStartRescue')
      : ((nextPreviewId && _c.deps.$('btnStoryNextPreview')) ? _c.deps.$('btnStoryNextPreview') : _c.deps.$('btnStoryReturnBook'));
    if (focusTarget) _c.deps.focusSafely(focusTarget);
  }

  function _showMissingStoryAudio(_c, reason = 'clip_missing') {
    _c.storyState.playing = false;
    _c.storyState.paused = true;
    _c.storyState.missingAudio = true;
    _c.storyState.missingReason = reason;
    _clearStoryTimers(_c);
    if (_c.deps.$('storyMissingWrap')) _c.deps.$('storyMissingWrap').classList.remove('hidden');
    _syncStoryPlayerLocale(_c, false);
    const interrupted = reason === 'audio_interrupted';
    const msg = interrupted ? (_c.deps.t().msgAudioInterruptedStory || _getStoryUi(_c).missingAudio) : (_getStoryUi(_c) && _getStoryUi(_c).missingAudio);
    if (interrupted && _c.deps.$('storyPlayerStatus') && msg) _c.deps.setTextIfChanged(_c.deps.$('storyPlayerStatus'), msg);
    if (msg) _c.deps.announceSR(msg, true);
    if (_c.deps.$('btnStoryRetry')) _c.deps.focusSafely(_c.deps.$('btnStoryRetry'));
  }

  async function _retryMissingStoryClip(_c) {
    if (!_c.storyState.open || !_c.storyState.missingAudio) return false;
    const mySid = ++_c.storyState.sessionId;
    const ev = _c.storyState.events[_c.storyState.idx];
    const LL = _c.deps.Llearn();
    if (LL.storyRetryLoading) _c.deps.announceSR(LL.storyRetryLoading, true);
    const clipId = ev && ev.clip ? `${_c.deps.state.lang}|story|${ev.clip}` : null;
    let packOk = true;
    if (clipId && _c.deps.voice && typeof _c.deps.voice.ensurePackLoaded === 'function') {
      try {
        packOk = await _c.deps.voice.ensurePackLoaded({ lang: _c.deps.state.lang, clipId });
      } catch (_) {
        packOk = false;
      }
    }
    if (!_c.storyState.open || _c.storyState.sessionId !== mySid) return false;
    if (!packOk || (clipId && _c.deps.voice && typeof _c.deps.voice.hasClipData === 'function' && !_c.deps.voice.hasClipData(clipId))) {
      if (LL.storyRetryFailed) _c.deps.announceSR(LL.storyRetryFailed, true);
      if (_c.deps.$('btnStoryRetry')) _c.deps.focusSafely(_c.deps.$('btnStoryRetry'));
      return false;
    }
    _c.storyState.missingAudio = false;
    // Relocate focus away from the hidden recovery button before hiding #storyMissingWrap
    if (_c.deps.$('storyPlayerLine')) _c.deps.focusSafely(_c.deps.$('storyPlayerLine'));
    if (_c.deps.$('storyMissingWrap')) _c.deps.$('storyMissingWrap').classList.add('hidden');
    _c.storyState.playing = true;
    _c.storyState.paused = false;
    _syncStoryPlayerLocale(_c, false);
    if (LL.storyRetrySuccess) _c.deps.announceSR(LL.storyRetrySuccess, true);
    _playStoryEventAt(_c, _c.storyState.idx);
    return true;
  }

  function _readMissingStoryLine(_c) {
    if (!_c.storyState.open || !_c.storyState.missingAudio) return false;
    const ev = _c.storyState.events[_c.storyState.idx];
    const clip = ev && _c.deps.StoryBank && _c.deps.StoryBank.clips ? _c.deps.StoryBank.clips[ev.clip] : null;
    if (!clip) return _continueMissingStoryLine(_c);
    const lineText = _getStoryClipText(_c, clip);
    const fullSpoken = `${_getStorySpeakerName(_c, clip.speaker)}: ${lineText}`;
    ++_c.storyState.sessionId;
    // Always route fallback dialogue through the in-modal #storySrLive region when SR mode is on (or speech is off)
    // and keep the player on the current line until they deliberately choose Continue.
    if ((_c.deps.getChkSrMode() && _c.deps.getChkSrMode().checked) || !_c.deps.getChkSpeech() || !_c.deps.getChkSpeech().checked) {
      _c.deps.announceSR(fullSpoken, true);
      return true;
    }
    if (_c.deps.getChkSpeech() && _c.deps.getChkSpeech().checked) {
      _c.deps.speakSystem(fullSpoken, true, null, true);
      return true;
    }
    return false;
  }

  function _continueMissingStoryLine(_c) {
    if (!_c.storyState.open) return false;
    _c.storyState.missingAudio = false;
    if (_c.deps.$('storyMissingWrap')) _c.deps.$('storyMissingWrap').classList.add('hidden');
    if (_c.deps.$('storyPlayerLine')) _c.deps.focusSafely(_c.deps.$('storyPlayerLine'));
    _c.storyState.playing = true;
    _c.storyState.paused = false;
    _syncStoryPlayerLocale(_c, false);
    _playStoryEventAt(_c, _c.storyState.idx + 1);
    return true;
  }

  function _playStoryEventAt(_c, idx) {
    if (!_c.storyState.open) return;
    if (idx < 0) idx = 0;
    if (idx >= _c.storyState.events.length) {
      _finishStoryScene(_c);
      return;
    }
    _c.storyState.idx = idx;
    _c.storyState.missingAudio = false;
    if (_c.deps.$('storyMissingWrap')) _c.deps.$('storyMissingWrap').classList.add('hidden');
    _c.storyState.sessionId++;
    const mySid = _c.storyState.sessionId;
    _stopStoryAudio(_c);
    const ev = _c.storyState.events[idx];
    if (_c.storyState.sceneId) {
      _c.deps.storage.saveStoryCheckpoint(_c.storyState.sceneId, idx, _c.storyState.selectedBranchId, ev.eventId || null);
    }
    if (ev.type === 'end' || ev.type === 'complete') {
      _finishStoryScene(_c);
      return;
    }
    if (ev.type === 'choice') {
      _c.storyState.playing = false;
      _c.storyState.paused = false;
      _c.storyState.waitingChoice = true;
      _c.storyState.choiceEvent = ev;
      _renderStoryChoiceUI(_c, ev, false);
      _syncStoryPlayerLocale(_c, false);
      // Focus the question heading directly (no duplicate live-region announcement)
      if (_c.deps.$('storyChoicePrompt')) _c.deps.focusSafely(_c.deps.$('storyChoicePrompt'));
      return;
    }
    if (ev.type === 'pause') {
      const waitMs = Math.max(80, Number(ev.ms) || 500);
      _schedStoryTimer(_c, () => {
        if (_c.storyState.open && _c.storyState.playing && _c.storyState.sessionId === mySid) {
          _playStoryEventAt(_c, idx + 1);
        }
      }, waitMs);
      return;
    }
    if (ev.type === 'sfx') {
      const isCurrentCue = () => _c.storyState.open && _c.storyState.playing && _c.storyState.sessionId === mySid;
      const nextCue = () => { if (isCurrentCue()) _playStoryEventAt(_c, idx + 1); };
      const synthFallback = () => {
        if (!isCurrentCue()) return;
        const sfxDur = (typeof _c.deps.playStorySfx === 'function') ? _c.deps.playStorySfx(ev.sfx) : 450;
        _schedStoryTimer(_c, nextCue, Math.max(120, Number(ev.durationMs) || sfxDur || 850));
      };
      if (!_c.deps.sounds.startStoryScore || !_c.deps.sounds.startStoryScore(ev.sfx, nextCue, synthFallback)) synthFallback();
      return;
    }
    if (ev.type === 'dialogue' || ev.type === 'line') {
      const clip = _c.deps.StoryBank && _c.deps.StoryBank.clips ? _c.deps.StoryBank.clips[ev.clip] : null;
      if (!clip) {
        _playStoryEventAt(_c, idx + 1);
        return;
      }
      const lineText = _getStoryClipText(_c, clip);
      _c.storyState.lastPlayedClipId = ev.clip;
      if (_c.deps.$('storyPlayerSpeaker')) _c.deps.setTextIfChanged(_c.deps.$('storyPlayerSpeaker'), _getStorySpeakerName(_c, clip.speaker));
      if (_c.deps.$('storyPlayerLine')) _c.deps.setTextIfChanged(_c.deps.$('storyPlayerLine'), lineText);
      const advanceNext = () => {
        if (!_c.storyState.open || !_c.storyState.playing || _c.storyState.sessionId !== mySid) return;
        const postPause = Number(ev.pauseAfterMs) || 180;
        _schedStoryTimer(_c, () => {
          if (_c.storyState.open && _c.storyState.playing && _c.storyState.sessionId === mySid) {
            _playStoryEventAt(_c, idx + 1);
          }
        }, postPause);
      };
      let clipMissing = false;
      _c.deps.voice.playClip('story', ev.clip, {
        ignoreSpeechToggle: true,
        interrupt: true,
        onFallback: (_interrupt, reason) => {
          clipMissing = true;
          if (_c.storyState.open && _c.storyState.sessionId === mySid) {
            _showMissingStoryAudio(_c, reason || 'clip_missing');
          }
        },
        onEnded: () => {
          if (clipMissing || !_c.storyState.open || !_c.storyState.playing || _c.storyState.sessionId !== mySid) return;
          advanceNext();
        }
      });
    }
  }

  function _resolveStoryCheckpointPosition(_c, events, cp) {
    if (!cp || !events.length) return 0;
    if (cp.eventId) {
      const found = events.findIndex((e) => e.eventId === cp.eventId);
      if (found >= 0) return found;
    }
    if (Number.isFinite(cp.eventIdx) && cp.eventIdx >= 0 && cp.eventIdx < events.length) {
      const candidate = events[cp.eventIdx];
      if (candidate && candidate.type !== 'end' && candidate.type !== 'complete') {
        return cp.eventIdx;
      }
    }
    // Safe fallback for broken v1.26.0 checkpoints (out-of-bounds index): return to choice event if present, else 0; never silently complete
    const choiceIdx = events.findIndex((e) => e.type === 'choice');
    return choiceIdx >= 0 ? choiceIdx : 0;
  }

  function _openStoryScene(_c, sceneId, opts = {}) {
    if (!_c.deps.StoryBank || !_c.deps.StoryBank.scenes || !_c.deps.StoryBank.scenes[sceneId]) return false;
    _c.deps.stopFairytaleChorus();
    if (typeof _c.deps.exitPracticeSession === 'function' && _c.deps.getPracticeState() && _c.deps.getPracticeState().open) {
      _c.deps.exitPracticeSession(false);
    }
    if (_c.deps.state.running) _c.deps.setGameRunning(false, false);
    _c.storyState.sessionId++;
    _stopStoryAudio(_c);

    const prog = _c.deps.storage.loadStoryProgress(_c.deps.state.ageProfile);
    const sceneCp = (prog.checkpoints && prog.checkpoints[sceneId])
      ? prog.checkpoints[sceneId]
      : ((prog.checkpoint && prog.checkpoint.sceneId === sceneId) ? prog.checkpoint : null);
    const cp = opts.resumeFromCheckpoint ? sceneCp : null;
    const restoredBranch = (cp && cp.branchId) ? cp.branchId : null;

    _c.storyState.open = true;
    _c.storyState.sceneId = sceneId;
    _c.storyState.firstHomecomingCreature = prog.firstHomecomingCreature || null;
    _c.storyState.selectedBranchId = restoredBranch;
    _c.storyState.events = _buildStorySequence(_c, sceneId, _c.storyState.firstHomecomingCreature, restoredBranch);
    _c.storyState.idx = 0;
    _c.storyState.playing = false;
    _c.storyState.paused = false;
    _c.storyState.waitingChoice = false;
    _c.storyState.missingAudio = false;
    _c.storyState.choiceEvent = null;
    _c.storyState.completed = false;
    _c.storyState.transcriptOpen = false;
    _c.storyState.lastTranscriptSig = '';
    _c.storyState.lastChoiceSig = '';
    _c.storyState.returnTab = opts.returnTab || _c.deps.state.activeTab || 'play';
    const activeEl = (typeof document !== 'undefined' && document.activeElement && document.activeElement !== document.body)
      ? document.activeElement
      : null;
    _c.storyState.returnFocusEl = activeEl;
    _c.storyState.returnFocusId = (activeEl && activeEl.id) ? activeEl.id : null;
    _c.storyState.returnFocusChapterId = (activeEl && typeof activeEl.getAttribute === 'function') ? activeEl.getAttribute('data-chapter-id') : null;

    if (sceneId === 'intro' && prog.introStatus !== 'completed') {
      _c.deps.storage.setStoryIntroStatus('in_progress');
    }
    if (_c.deps.getWelcomeCard()) _c.deps.getWelcomeCard().classList.add('hidden');
    if (document.body && document.body.classList) document.body.classList.remove('first-run');
    if (_c.deps.$('storyChoiceWrap')) _c.deps.$('storyChoiceWrap').classList.add('hidden');
    if (_c.deps.$('storyMissingWrap')) _c.deps.$('storyMissingWrap').classList.add('hidden');
    if (_c.deps.$('storyFinishWrap')) _c.deps.$('storyFinishWrap').classList.add('hidden');
    if (_c.deps.$('storyTranscriptWrap')) _c.deps.$('storyTranscriptWrap').classList.add('hidden');
    if (_c.deps.$('storyPlayerCard')) _c.deps.$('storyPlayerCard').classList.remove('hidden');

    _c.deps.initAudio();
    _c.deps.ensureAudioRunning();

    const startIdx = cp ? _resolveStoryCheckpointPosition(_c, _c.storyState.events, cp) : 0;
    _c.storyState.idx = startIdx;
    _syncStoryPlayerLocale(_c, false);
    _c.deps.syncModalIsolation();
    if (_c.deps.$('storyPlayerTitle')) _c.deps.focusSafely(_c.deps.$('storyPlayerTitle'));

    if (opts.autoPlay !== false) {
      _c.storyState.playing = true;
      _c.storyState.paused = false;
      _syncStoryPlayerLocale(_c, false);
      _playStoryEventAt(_c, startIdx);
    }
    return true;
  }

  function _pauseStoryPlayer(_c) {
    if (!_c.storyState.open || !_c.storyState.playing) return false;
    _c.storyState.playing = false;
    _c.storyState.paused = true;
    _c.storyState.sessionId++;
    _stopStoryAudio(_c);
    _syncStoryPlayerLocale(_c, false);
    return true;
  }

  function _resumeStoryPlayer(_c) {
    if (!_c.storyState.open || _c.storyState.waitingChoice) return false;
    if (_c.storyState.missingAudio) return _retryMissingStoryClip(_c);
    if (_c.storyState.completed) return _restartStoryPlayer(_c);
    _c.storyState.playing = true;
    _c.storyState.paused = false;
    _c.deps.initAudio();
    _c.deps.ensureAudioRunning();
    _syncStoryPlayerLocale(_c, false);
    _playStoryEventAt(_c, _c.storyState.idx);
    return true;
  }

  function _stepBackStoryPlayer(_c) {
    if (!_c.storyState.open) return false;
    _c.storyState.sessionId++;
    _stopStoryAudio(_c);
    _c.storyState.waitingChoice = false;
    _c.storyState.missingAudio = false;
    _c.storyState.choiceEvent = null;
    _c.storyState.completed = false;
    if (_c.deps.$('storyChoiceWrap')) _c.deps.$('storyChoiceWrap').classList.add('hidden');
    if (_c.deps.$('storyMissingWrap')) _c.deps.$('storyMissingWrap').classList.add('hidden');
    if (_c.deps.$('storyFinishWrap')) _c.deps.$('storyFinishWrap').classList.add('hidden');

    // Step back 1 dialogue line (or land cleanly on the decision if stepping back across a choice)
    const choiceIdx = _c.storyState.events.findIndex((e) => e.type === 'choice');
    let targetIdx = Math.max(0, _c.storyState.idx - 1);
    while (targetIdx > 0) {
      const ev = _c.storyState.events[targetIdx];
      if (ev && (ev.type === 'dialogue' || ev.type === 'line' || ev.type === 'choice')) break;
      targetIdx--;
    }

    // If rewinding to or before a decision, clear previous branch selection and reconstruct canonical sequence
    if (_c.storyState.selectedBranchId && choiceIdx >= 0 && targetIdx <= choiceIdx) {
      const targetEvId = _c.storyState.events[targetIdx] ? _c.storyState.events[targetIdx].eventId : null;
      _c.storyState.selectedBranchId = null;
      _c.storyState.events = _buildStorySequence(_c, _c.storyState.sceneId, _c.storyState.firstHomecomingCreature, null);
      const mapped = targetEvId ? _c.storyState.events.findIndex((e) => e.eventId === targetEvId) : targetIdx;
      targetIdx = mapped >= 0 ? mapped : Math.min(targetIdx, Math.max(0, _c.storyState.events.length - 1));
      _renderStoryTranscript(_c, true);
    }

    _c.storyState.playing = true;
    _c.storyState.paused = false;
    _syncStoryPlayerLocale(_c, false);
    _playStoryEventAt(_c, targetIdx);
    return true;
  }

  function _restartStoryPlayer(_c) {
    if (!_c.storyState.open || !_c.storyState.sceneId) return false;
    _c.storyState.sessionId++;
    _stopStoryAudio(_c);
    _c.storyState.selectedBranchId = null;
    _c.storyState.events = _buildStorySequence(_c, _c.storyState.sceneId, _c.storyState.firstHomecomingCreature, null);
    _c.storyState.idx = 0;
    _c.storyState.waitingChoice = false;
    _c.storyState.missingAudio = false;
    _c.storyState.choiceEvent = null;
    _c.storyState.completed = false;
    _c.storyState.playing = true;
    _c.storyState.paused = false;
    if (_c.deps.$('storyChoiceWrap')) _c.deps.$('storyChoiceWrap').classList.add('hidden');
    if (_c.deps.$('storyMissingWrap')) _c.deps.$('storyMissingWrap').classList.add('hidden');
    if (_c.deps.$('storyFinishWrap')) _c.deps.$('storyFinishWrap').classList.add('hidden');
    _renderStoryTranscript(_c, true);
    _syncStoryPlayerLocale(_c, false);
    _playStoryEventAt(_c, 0);
    return true;
  }

  function _isElementVisibleForFocus(_c, el) {
    if (!el || el.disabled) return false;
    if (typeof document.contains === 'function' && !document.contains(el)) return false;
    let cur = el;
    while (cur && cur !== document.body) {
      if (cur.classList && cur.classList.contains('hidden')) return false;
      if (cur.hidden) return false;
      cur = cur.parentNode;
    }
    return true;
  }

  function _closeStoryPlayer(_c, opts = {}) {
    if (!_c.storyState.open) return false;
    const wasIntro = _c.storyState.sceneId === 'intro';
    const wasCompleted = _c.storyState.completed;
    const closedIdx = _c.storyState.idx;
    _c.storyState.open = false;
    _c.storyState.playing = false;
    _c.storyState.paused = false;
    _c.storyState.waitingChoice = false;
    _c.storyState.missingAudio = false;
    _c.storyState.choiceEvent = null;
    _c.storyState.sessionId++;
    _stopStoryAudio(_c);

    if (wasIntro && !wasCompleted) {
      if (opts.skipped || closedIdx === 0) {
        _c.deps.storage.setStoryIntroStatus('skipped');
        _c.deps.storage.saveStoryCheckpoint(null, 0, null, null, 'intro');
      } else {
        _c.deps.storage.setStoryIntroStatus('in_progress');
      }
    }

    if (_c.deps.$('storyPlayerCard')) _c.deps.$('storyPlayerCard').classList.add('hidden');
    _c.deps.syncModalIsolation();
    _c.deps.renderCollection();
    const targetTab = opts.returnTab !== undefined ? opts.returnTab : (opts.returnToTab === false ? 'play' : _c.storyState.returnTab);
    const restoredWelcome = !_c.deps.state.onboardingDone && targetTab === 'play';
    if (restoredWelcome) {
      _c.deps.syncWelcomeCard();
      _c.deps.syncModalIsolation();
    }
    if (targetTab && targetTab !== _c.deps.state.activeTab) {
      _c.deps.switchTab(targetTab, true);
      if (restoredWelcome && _c.deps.getWelcomeCard() && !_c.deps.getWelcomeCard().classList.contains('hidden')) {
        _c.deps.focusSafely(_c.deps.$('welcomeTitle') || _c.deps.getWelcomeCard());
      }
      return true;
    }
    if (restoredWelcome && _c.deps.getWelcomeCard() && !_c.deps.getWelcomeCard().classList.contains('hidden')) {
      _c.deps.focusSafely(_c.deps.$('welcomeTitle') || _c.deps.getWelcomeCard());
      return true;
    }
    _c.deps.flushPendingTutorialActionIfReady();

    // Restore focus to surviving originating control, recreated Storybook control, or safe visible tab fallback
    let focusTarget = null;
    if (_isElementVisibleForFocus(_c, _c.storyState.returnFocusEl)) {
      focusTarget = _c.storyState.returnFocusEl;
    } else if (_c.storyState.returnFocusChapterId && _c.deps.getStorybookGrid() && typeof _c.deps.getStorybookGrid().querySelector === 'function') {
      const recreated = _c.deps.getStorybookGrid().querySelector(`button[data-chapter-id="${_c.storyState.returnFocusChapterId}"]`);
      if (_isElementVisibleForFocus(_c, recreated)) focusTarget = recreated;
    } else if (_c.storyState.returnFocusId && _isElementVisibleForFocus(_c, _c.deps.$(_c.storyState.returnFocusId))) {
      focusTarget = _c.deps.$(_c.storyState.returnFocusId);
    }

    if (focusTarget) {
      _c.deps.focusSafely(focusTarget);
    } else if (_c.deps.state.activeTab === 'collection') {
      _c.deps.focusSafely(_c.deps.$('btnHearStoryIntro') || _c.deps.$('btnBackFromCollection') || _c.deps.getTabCollection());
    } else {
      _c.deps.restorePlayFocus();
    }
    return true;
  }

  function _playCharacterReaction(_c, creatureId, phase, opts = {}) {
    if (_c.deps.state.toneStyle === 'explorer') return false;
    if (_c.deps.isBrowsingMenus() || _c.storyState.open || _c.deps.state.activeRiddle || _c.deps.state.activeMovement) return false;
    if (!(_c.deps.getChkSpeech() && _c.deps.getChkSpeech().checked) || (_c.deps.getChkSrMode() && _c.deps.getChkSrMode().checked)) return false;
    const now = _c.deps.nowPerf();
    if (!opts.chainedAfterVoice && (now < (_c.deps.state.boundaryPriorityUntil || 0) || now < (_c.deps.state.accomplishmentHoldUntil || 0))) return false;
    // Lower priority than active O&M/safety/navigation speech unless explicitly chained after it
    if (!opts.chainedAfterVoice && _c.deps.voice.isBusy()) return false;
    const normPhase = _c.REACTION_PHASE_MAP[phase] || phase;
    // Story consistency: do not introduce already-rescued Pip or Bubbles as newly lost
    if (normPhase === 'discovery') {
      const prog = _c.deps.storage.loadStoryProgress(_c.deps.state.ageProfile);
      if (prog && prog.homecomingsByCreature && (prog.homecomingsByCreature[creatureId] || 0) > 0) {
        if (opts && opts.target) opts.target._discReacted = true;
        return false;
      }
    }
    if (!opts.chainedAfterVoice && now - _c.storyState.lastReactionAt < 3500) return false;
    const reactionsByCreature = (_c.deps.StoryBank && _c.deps.StoryBank.reactions) ? _c.deps.StoryBank.reactions[creatureId] : null;
    const pool = reactionsByCreature && reactionsByCreature[normPhase];
    if (!Array.isArray(pool) || !pool.length) return false;
    const candidates = pool.length > 1 ? pool.filter((k) => k !== _c.storyState.lastReactionKey) : pool;
    const chosen = candidates[Math.floor(_c.deps.rand() * candidates.length)] || pool[0];
    _c.storyState.lastReactionKey = chosen;
    _c.storyState.lastReactionAt = now;
    const clipEntry = _c.deps.DEV_SIM_ENABLED
      ? { creatureId, phase: normPhase, clip: chosen, lang: _c.deps.state.lang, at: now, playbackStarted: false, playbackCompleted: false }
      : null;
    if (clipEntry) {
      _c.deps.getDevSim().reactionClipsPlayed.push(clipEntry);
      if (_c.deps.getDevSim().reactionClipsPlayed.length > 50) _c.deps.getDevSim().reactionClipsPlayed.shift();
    }
    const playPromise = _c.deps.voice.playClip('story', chosen, {
      interrupt: false,
      onEnded: () => {
        if (clipEntry) clipEntry.playbackCompleted = true;
        if (typeof opts.onEnded === 'function') opts.onEnded();
      }
    });
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise.then((started) => {
        if (clipEntry) clipEntry.playbackStarted = Boolean(started);
      }).catch(() => {});
    }
    return true;
  }

  function _reset(_c) {
      _clearStoryTimers(_c);
      _stopStoryAudio(_c);
      _c.storyState.open = false;
      _c.storyState.playing = false;
      _c.storyState.paused = false;
    }

  function _dispose(_c) {
      _reset(_c);
    }

  function _bindFactoryListeners(_c) {
    if (_c.deps.$('btnWelcomeHearStory')) {
    _c.deps.$('btnWelcomeHearStory').addEventListener('click', () => {
      _openStoryScene(_c, 'intro', { returnTab: 'play' });
    });
  }
  if (_c.deps.$('btnHearStoryIntro')) {
    _c.deps.$('btnHearStoryIntro').addEventListener('click', () => {
      _openStoryScene(_c, 'intro', { returnTab: 'collection' });
    });
  }
  if (_c.deps.$('btnContinueStory')) {
    _c.deps.$('btnContinueStory').addEventListener('click', () => {
      const prog = _c.deps.storage.loadStoryProgress();
      if (prog.checkpoint && prog.checkpoint.sceneId) {
        _openStoryScene(_c, prog.checkpoint.sceneId, { returnTab: 'collection', resumeFromCheckpoint: true });
      }
    });
  }
  if (_c.deps.$('btnStoryTeaser')) {
    _c.deps.$('btnStoryTeaser').addEventListener('click', () => {
      _openStoryScene(_c, 'ch2_teaser', { returnTab: 'collection' });
    });
  }
  if (_c.deps.$('btnStoryPlayPause')) {
    _c.deps.$('btnStoryPlayPause').addEventListener('click', () => {
      if (_c.storyState.playing) _pauseStoryPlayer(_c);
      else _resumeStoryPlayer(_c);
    });
  }
  if (_c.deps.$('btnStoryBack10')) _c.deps.$('btnStoryBack10').addEventListener('click', () => _stepBackStoryPlayer(_c));
    if (_c.deps.$('btnStoryRestart')) _c.deps.$('btnStoryRestart').addEventListener('click', () => _restartStoryPlayer(_c));
    if (_c.deps.$('btnStoryTranscript')) {
    _c.deps.$('btnStoryTranscript').addEventListener('click', () => {
      _c.storyState.transcriptOpen = !_c.storyState.transcriptOpen;
      if (_c.deps.$('storyTranscriptWrap')) _c.deps.$('storyTranscriptWrap').classList.toggle('hidden', !_c.storyState.transcriptOpen);
      _syncStoryPlayerLocale(_c, false);
    });
  }
  if (_c.deps.$('btnStoryClose')) _c.deps.$('btnStoryClose').addEventListener('click', () => _closeStoryPlayer(_c));
    if (_c.deps.$('btnStoryRetry')) _c.deps.$('btnStoryRetry').addEventListener('click', () => _retryMissingStoryClip(_c));
    if (_c.deps.$('btnStoryReadLine')) _c.deps.$('btnStoryReadLine').addEventListener('click', () => _readMissingStoryLine(_c));
    if (_c.deps.$('btnStoryContinueLine')) _c.deps.$('btnStoryContinueLine').addEventListener('click', () => _continueMissingStoryLine(_c));
    if (_c.deps.$('btnStoryMissingClose')) _c.deps.$('btnStoryMissingClose').addEventListener('click', () => _closeStoryPlayer(_c));
    if (_c.deps.$('btnStoryStartRescue')) {
    _c.deps.$('btnStoryStartRescue').addEventListener('click', () => {
      // Close story player synchronously and launch startTutorial inside the same user tap for iOS motion permissions
      _closeStoryPlayer(_c, { returnToTab: false });
      _c.deps.startTutorial();
    });
  }
  if (_c.deps.$('btnStoryNextPreview')) {
    _c.deps.$('btnStoryNextPreview').addEventListener('click', () => {
      _openStoryScene(_c, _c.storyState.nextPreviewSceneId || 'ch2_teaser', { returnTab: _c.storyState.returnTab });
    });
  }
  if (_c.deps.$('btnStoryListenAgain')) _c.deps.$('btnStoryListenAgain').addEventListener('click', () => _restartStoryPlayer(_c));
    if (_c.deps.$('btnStoryReturnBook')) _c.deps.$('btnStoryReturnBook').addEventListener('click', () => _closeStoryPlayer(_c, { returnTab: 'collection' }));
    if (_c.deps.$('btnStoryReturnPlay')) _c.deps.$('btnStoryReturnPlay').addEventListener('click', () => _closeStoryPlayer(_c, { returnTab: 'play' }));
  }

  function createStoryPlayerController(deps) {
    if (!deps || typeof deps !== 'object') {
      throw new Error('createStoryPlayerController: deps object is required');
    }
    const _c = { deps };
    _c.storyState = {
    open: false,
    sceneId: null,
    firstHomecomingCreature: null,
    events: [],
    idx: 0,
    playing: false,
    paused: false,
    waitingChoice: false,
    missingAudio: false,
    choiceEvent: null,
    selectedBranchId: null,
    completed: false,
    sessionId: 0,
    timers: [],
    returnTab: 'play',
    returnFocusEl: null,
    returnFocusId: null,
    returnFocusChapterId: null,
    transcriptOpen: false,
    lastTranscriptSig: '',
    lastChoiceSig: '',
    lastPlayedClipId: null,
    lastReactionKey: null,
    lastReactionAt: -10000
  };
    _c.REACTION_PHASE_MAP = {
    disc: 'discovery',
    discovery: 'discovery',
    greet: 'greeting',
    greeting: 'greeting',
    escort: 'escort',
    home: 'homecoming',
    homecoming: 'homecoming'
  };
    _bindFactoryListeners(_c);
    return {
      storyState: _c.storyState,
      getStoryUi() { return _getStoryUi(_c); },
      getStorySpeakerName(speakerId) { return _getStorySpeakerName(_c, speakerId); },
      clearStoryTimers() { return _clearStoryTimers(_c); },
      stopStoryAudio() { return _stopStoryAudio(_c); },
      schedStoryTimer(fn, ms) { return _schedStoryTimer(_c, fn, ms); },
      buildStorySequence(sceneId, firstHomecomingCreature, selectedBranchId) { return _buildStorySequence(_c, sceneId, firstHomecomingCreature, selectedBranchId); },
      getStoryClipText(clip) { return _getStoryClipText(_c, clip); },
      renderStoryTranscript(force = false) { return _renderStoryTranscript(_c, force); },
      renderStoryChoiceUI(ev, force = false) { return _renderStoryChoiceUI(_c, ev, force); },
      syncStoryPlayerLocale(langChanged = false) { return _syncStoryPlayerLocale(_c, langChanged); },
      selectStoryChoice(optionId) { return _selectStoryChoice(_c, optionId); },
      finishStoryScene() { return _finishStoryScene(_c); },
      showMissingStoryAudio(reason = 'clip_missing') { return _showMissingStoryAudio(_c, reason); },
      async retryMissingStoryClip() { return _retryMissingStoryClip(_c); },
      readMissingStoryLine() { return _readMissingStoryLine(_c); },
      continueMissingStoryLine() { return _continueMissingStoryLine(_c); },
      playStoryEventAt(idx) { return _playStoryEventAt(_c, idx); },
      resolveStoryCheckpointPosition(events, cp) { return _resolveStoryCheckpointPosition(_c, events, cp); },
      openStoryScene(sceneId, opts = {}) { return _openStoryScene(_c, sceneId, opts); },
      pauseStoryPlayer() { return _pauseStoryPlayer(_c); },
      resumeStoryPlayer() { return _resumeStoryPlayer(_c); },
      stepBackStoryPlayer() { return _stepBackStoryPlayer(_c); },
      restartStoryPlayer() { return _restartStoryPlayer(_c); },
      isElementVisibleForFocus(el) { return _isElementVisibleForFocus(_c, el); },
      closeStoryPlayer(opts = {}) { return _closeStoryPlayer(_c, opts); },
      playCharacterReaction(creatureId, phase, opts = {}) { return _playCharacterReaction(_c, creatureId, phase, opts); },
      reset() { return _reset(_c); },
      dispose() { return _dispose(_c); }
    };
  }

  const api = { createStoryPlayerController };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.StoryPlayer = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

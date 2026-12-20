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

  function createStoryPlayerController(deps) {
    if (!deps || typeof deps !== 'object') {
      throw new Error('createStoryPlayerController: deps object is required');
    }
    const {
      $, state, storage, t, Llearn, StoryBank, sounds, voice, DEV_SIM_ENABLED,
      announceSR, speakSystem, focusSafely, restorePlayFocus, syncModalIsolation, syncWelcomeCard,
      setAttrIfChanged, setTextIfChanged, schedTimeout, clearSchedTimeout, nowPerf,
      ensureAudioRunning, initAudio, stopAllVoice, stopFairytaleChorus, playStorySfx, stopStorySfx,
      exitPracticeSession, flushPendingTutorialActionIfReady, isBrowsingMenus, renderCollection,
      setGameRunning, startTutorial, switchTab, rand,
      getDevSim, getPracticeState, getWelcomeCard, getTabCollection,
      getChkSpeech, getChkSrMode, getStorybookGrid
    } = deps;

  const storyState = {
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

  function getStoryUi() {
    const L = t();
    return (L && L.storyUi) ? L.storyUi : {};
  }

  function getStorySpeakerName(speakerId) {
    const ch = StoryBank && StoryBank.characters && StoryBank.characters[speakerId];
    if (ch && ch.names && ch.names[state.lang]) return ch.names[state.lang];
    return speakerId || '';
  }

  function clearStoryTimers() {
    while (storyState.timers.length) {
      clearSchedTimeout(storyState.timers.pop());
    }
  }

  function stopStoryAudio() {
    clearStoryTimers();
    stopAllVoice();
    if (typeof stopStorySfx === 'function') stopStorySfx();
  }

  function schedStoryTimer(fn, ms) {
    const tid = schedTimeout(() => {
      const i = storyState.timers.indexOf(tid);
      if (i >= 0) storyState.timers.splice(i, 1);
      fn();
    }, ms);
    storyState.timers.push(tid);
    return tid;
  }

  // Canonical sequence builder: always reconstructs cleanly from the unchanged StoryBank
  function buildStorySequence(sceneId, firstHomecomingCreature, selectedBranchId) {
    if (!StoryBank || !StoryBank.scenes || !StoryBank.scenes[sceneId]) return [];
    const scene = StoryBank.scenes[sceneId];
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

  function getStoryClipText(clip) {
    if (!clip) return '';
    return clip[state.lang] || '';
  }

  function renderStoryTranscript(force = false) {
    const body = $('storyTranscriptBody');
    if (!body || !StoryBank) return;
    const sig = `${state.lang}|${storyState.sceneId}|${storyState.firstHomecomingCreature || ''}|${storyState.selectedBranchId || ''}|${storyState.events.length}`;
    if (!force && sig === storyState.lastTranscriptSig) return;
    storyState.lastTranscriptSig = sig;
    body.innerHTML = '';
    storyState.events.forEach((ev) => {
      if ((ev.type === 'dialogue' || ev.type === 'line') && StoryBank.clips[ev.clip]) {
        const clip = StoryBank.clips[ev.clip];
        const p = document.createElement('p');
        p.textContent = `${getStorySpeakerName(clip.speaker)}: ${getStoryClipText(clip)}`;
        body.appendChild(p);
      }
    });
  }

  function renderStoryChoiceUI(ev, force = false) {
    const wrap = $('storyChoiceWrap');
    const promptEl = $('storyChoicePrompt');
    const btnsEl = $('storyChoiceButtons');
    if (!wrap || !btnsEl || !ev) return;
    const sUi = getStoryUi();
    const promptTxt = (ev.prompt && ev.prompt[state.lang]) || sUi.choicePrompt;
    if (promptEl) setTextIfChanged(promptEl, promptTxt);
    const sig = `${state.lang}|${ev.id || ev.eventId || ''}|${(ev.options || []).map((o) => o.id).join(',')}`;
    if (force || sig !== storyState.lastChoiceSig) {
      storyState.lastChoiceSig = sig;
      btnsEl.innerHTML = '';
      (ev.options || []).forEach((opt) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'primary';
        btn.setAttribute('data-choice-id', opt.id);
        const lbls = opt.labels || opt.label || {};
        btn.textContent = lbls[state.lang] || opt.id;
        btn.addEventListener('click', () => selectStoryChoice(opt.id));
        btnsEl.appendChild(btn);
      });
    }
    wrap.classList.remove('hidden');
  }

  function syncStoryPlayerLocale(langChanged = false) {
    const sUi = getStoryUi();
    if ($('btnStoryBack10')) setTextIfChanged($('btnStoryBack10'), sUi.btnPrevDialogue);
    if ($('btnStoryRestart')) setTextIfChanged($('btnStoryRestart'), sUi.btnRestart);
    if ($('btnStoryClose')) setTextIfChanged($('btnStoryClose'), sUi.btnClose);
    if ($('btnStoryTranscript')) {
      setTextIfChanged($('btnStoryTranscript'), storyState.transcriptOpen ? sUi.btnHideTranscript : sUi.btnTranscript);
      setAttrIfChanged($('btnStoryTranscript'), 'aria-expanded', storyState.transcriptOpen ? 'true' : 'false');
    }
    if ($('storyTranscriptHeading')) setTextIfChanged($('storyTranscriptHeading'), sUi.transcriptHeading);
    if ($('btnStoryStartRescue')) setTextIfChanged($('btnStoryStartRescue'), sUi.btnStartRescue);
    if ($('btnStoryNextPreview')) setTextIfChanged($('btnStoryNextPreview'), sUi.btnNextPreview);
    if ($('btnStoryListenAgain')) setTextIfChanged($('btnStoryListenAgain'), sUi.btnListenAgain);
    if ($('btnStoryReturnBook')) setTextIfChanged($('btnStoryReturnBook'), sUi.btnReturnStorybook);
    if ($('btnStoryReturnPlay')) setTextIfChanged($('btnStoryReturnPlay'), sUi.btnReturnPlay);
    if ($('storyMissingText')) setTextIfChanged($('storyMissingText'), sUi.statusMissingClip);
    if ($('btnStoryRetry')) setTextIfChanged($('btnStoryRetry'), sUi.btnRetryRecording);
    if ($('btnStoryReadLine')) setTextIfChanged($('btnStoryReadLine'), sUi.btnReadLine);
    if ($('btnStoryContinueLine')) setTextIfChanged($('btnStoryContinueLine'), sUi.btnContinueLine);
    if ($('btnStoryMissingClose')) setTextIfChanged($('btnStoryMissingClose'), sUi.btnClose);
    if ($('btnStoryPlayPause')) {
      setTextIfChanged($('btnStoryPlayPause'), storyState.playing ? sUi.btnPause : (storyState.paused ? sUi.btnResume : sUi.btnPlay));
    }
    if (!storyState.open || !StoryBank || !storyState.sceneId) return;
    const scene = StoryBank.scenes[storyState.sceneId];
    if (scene && $('storyPlayerTitle')) {
      const titles = scene.titles || scene.title || {};
      setTextIfChanged($('storyPlayerTitle'), titles[state.lang] || '');
    }
    if ($('storyPlayerStatus')) {
      const statusText = storyState.missingAudio
        ? sUi.statusMissingClip
        : (storyState.waitingChoice
          ? sUi.statusChoiceReady
          : (storyState.completed ? sUi.statusDone : (storyState.paused ? sUi.statusPaused : sUi.statusPlaying)));
      setTextIfChanged($('storyPlayerStatus'), statusText);
    }
    renderStoryTranscript(langChanged);
    const curEv = storyState.events[storyState.idx];
    if (curEv && (curEv.type === 'dialogue' || curEv.type === 'line') && StoryBank.clips[curEv.clip]) {
      const clip = StoryBank.clips[curEv.clip];
      if ($('storyPlayerSpeaker')) setTextIfChanged($('storyPlayerSpeaker'), getStorySpeakerName(clip.speaker));
      if ($('storyPlayerLine')) setTextIfChanged($('storyPlayerLine'), getStoryClipText(clip));
    }
    if (storyState.waitingChoice && storyState.choiceEvent) {
      renderStoryChoiceUI(storyState.choiceEvent, langChanged);
    }
    if (langChanged && storyState.playing && !storyState.waitingChoice && !storyState.missingAudio && !storyState.completed) {
      storyState.sessionId++;
      stopStoryAudio();
      playStoryEventAt(storyState.idx);
    }
  }

  function selectStoryChoice(optionId) {
    if (!storyState.open || !storyState.waitingChoice || !storyState.choiceEvent) return false;
    const ev = storyState.choiceEvent;
    const opt = (ev.options || []).find((o) => o.id === optionId);
    if (!opt) return false;
    const choiceEventId = ev.eventId;
    storyState.waitingChoice = false;
    storyState.missingAudio = false;
    storyState.selectedBranchId = opt.id;
    storyState.choiceEvent = null;
    // Move focus to a stable surviving element BEFORE hiding the choice controls so focus never drops to document.body
    if ($('storyPlayerLine')) focusSafely($('storyPlayerLine'));
    else if ($('btnStoryPlayPause')) focusSafely($('btnStoryPlayPause'));
    if ($('storyChoiceWrap')) $('storyChoiceWrap').classList.add('hidden');
    if ($('storyMissingWrap')) $('storyMissingWrap').classList.add('hidden');
    // Reconstruct canonical sequence cleanly from unchanged StoryBank so branch is inserted exactly once
    storyState.events = buildStorySequence(storyState.sceneId, storyState.firstHomecomingCreature, opt.id);
    const choiceIdx = storyState.events.findIndex((e) => e.eventId === choiceEventId);
    const nextIdx = choiceIdx >= 0 ? choiceIdx + 1 : storyState.idx + 1;
    storyState.playing = true;
    storyState.paused = false;
    renderStoryTranscript(true);
    syncStoryPlayerLocale(false);
    playStoryEventAt(nextIdx);
    return true;
  }

  function finishStoryScene() {
    storyState.playing = false;
    storyState.paused = false;
    storyState.waitingChoice = false;
    storyState.missingAudio = false;
    storyState.completed = true;
    clearStoryTimers();
    if ($('storyMissingWrap')) $('storyMissingWrap').classList.add('hidden');
    if (storyState.sceneId) {
      // Teaser/preview scenes must not mark full chapters completed or unlock later chapters
      if (!/_teaser$|_preview$/i.test(storyState.sceneId)) {
        storage.markStoryChapterCompleted(storyState.sceneId, storyState.selectedBranchId);
      }
      storage.saveStoryCheckpoint(null, 0, null, null, storyState.sceneId);
    }
    const curScene = (StoryBank && StoryBank.scenes) ? StoryBank.scenes[storyState.sceneId] : null;
    const nextPreviewId = (curScene && curScene.nextPreviewSceneId && StoryBank.scenes[curScene.nextPreviewSceneId])
      ? curScene.nextPreviewSceneId
      : (storyState.sceneId === 'ch1' && StoryBank && StoryBank.scenes && StoryBank.scenes.ch2_teaser ? 'ch2_teaser' : null);
    storyState.nextPreviewSceneId = nextPreviewId;
    const finishWrap = $('storyFinishWrap');
    if (finishWrap) finishWrap.classList.remove('hidden');
    const rescueWrap = $('btnStoryStartRescueWrap');
    if (rescueWrap) rescueWrap.classList.toggle('hidden', storyState.sceneId !== 'intro');
    const nextWrap = $('btnStoryNextPreviewWrap');
    if (nextWrap) nextWrap.classList.toggle('hidden', !nextPreviewId);
    syncStoryPlayerLocale(false);
    renderCollection();
    const sUi = getStoryUi();
    announceSR(sUi.statusDone);
    const focusTarget = (storyState.sceneId === 'intro' && $('btnStoryStartRescue'))
      ? $('btnStoryStartRescue')
      : ((nextPreviewId && $('btnStoryNextPreview')) ? $('btnStoryNextPreview') : $('btnStoryReturnBook'));
    if (focusTarget) focusSafely(focusTarget);
  }

  function showMissingStoryAudio(reason = 'clip_missing') {
    storyState.playing = false;
    storyState.paused = true;
    storyState.missingAudio = true;
    storyState.missingReason = reason;
    clearStoryTimers();
    if ($('storyMissingWrap')) $('storyMissingWrap').classList.remove('hidden');
    syncStoryPlayerLocale(false);
    const interrupted = reason === 'audio_interrupted';
    const msg = interrupted ? (t().msgAudioInterruptedStory || getStoryUi().missingAudio) : (getStoryUi() && getStoryUi().missingAudio);
    if (interrupted && $('storyPlayerStatus') && msg) setTextIfChanged($('storyPlayerStatus'), msg);
    if (msg) announceSR(msg, true);
    if ($('btnStoryRetry')) focusSafely($('btnStoryRetry'));
  }

  async function retryMissingStoryClip() {
    if (!storyState.open || !storyState.missingAudio) return false;
    const mySid = ++storyState.sessionId;
    const ev = storyState.events[storyState.idx];
    const LL = Llearn();
    if (LL.storyRetryLoading) announceSR(LL.storyRetryLoading, true);
    const clipId = ev && ev.clip ? `${state.lang}|story|${ev.clip}` : null;
    let packOk = true;
    if (clipId && voice && typeof voice.ensurePackLoaded === 'function') {
      try {
        packOk = await voice.ensurePackLoaded({ lang: state.lang, clipId });
      } catch (_) {
        packOk = false;
      }
    }
    if (!storyState.open || storyState.sessionId !== mySid) return false;
    if (!packOk || (clipId && voice && typeof voice.hasClipData === 'function' && !voice.hasClipData(clipId))) {
      if (LL.storyRetryFailed) announceSR(LL.storyRetryFailed, true);
      if ($('btnStoryRetry')) focusSafely($('btnStoryRetry'));
      return false;
    }
    storyState.missingAudio = false;
    // Relocate focus away from the hidden recovery button before hiding #storyMissingWrap
    if ($('storyPlayerLine')) focusSafely($('storyPlayerLine'));
    if ($('storyMissingWrap')) $('storyMissingWrap').classList.add('hidden');
    storyState.playing = true;
    storyState.paused = false;
    syncStoryPlayerLocale(false);
    if (LL.storyRetrySuccess) announceSR(LL.storyRetrySuccess, true);
    playStoryEventAt(storyState.idx);
    return true;
  }

  function readMissingStoryLine() {
    if (!storyState.open || !storyState.missingAudio) return false;
    const ev = storyState.events[storyState.idx];
    const clip = ev && StoryBank && StoryBank.clips ? StoryBank.clips[ev.clip] : null;
    if (!clip) return continueMissingStoryLine();
    const lineText = getStoryClipText(clip);
    const fullSpoken = `${getStorySpeakerName(clip.speaker)}: ${lineText}`;
    ++storyState.sessionId;
    // Always route fallback dialogue through the in-modal #storySrLive region when SR mode is on (or speech is off)
    // and keep the player on the current line until they deliberately choose Continue.
    if ((getChkSrMode() && getChkSrMode().checked) || !getChkSpeech() || !getChkSpeech().checked) {
      announceSR(fullSpoken, true);
      return true;
    }
    if (getChkSpeech() && getChkSpeech().checked) {
      speakSystem(fullSpoken, true, null, true);
      return true;
    }
    return false;
  }

  function continueMissingStoryLine() {
    if (!storyState.open) return false;
    storyState.missingAudio = false;
    if ($('storyMissingWrap')) $('storyMissingWrap').classList.add('hidden');
    if ($('storyPlayerLine')) focusSafely($('storyPlayerLine'));
    storyState.playing = true;
    storyState.paused = false;
    syncStoryPlayerLocale(false);
    playStoryEventAt(storyState.idx + 1);
    return true;
  }

  function playStoryEventAt(idx) {
    if (!storyState.open) return;
    if (idx < 0) idx = 0;
    if (idx >= storyState.events.length) {
      finishStoryScene();
      return;
    }
    storyState.idx = idx;
    storyState.missingAudio = false;
    if ($('storyMissingWrap')) $('storyMissingWrap').classList.add('hidden');
    storyState.sessionId++;
    const mySid = storyState.sessionId;
    stopStoryAudio();
    const ev = storyState.events[idx];
    if (storyState.sceneId) {
      storage.saveStoryCheckpoint(storyState.sceneId, idx, storyState.selectedBranchId, ev.eventId || null);
    }
    if (ev.type === 'end' || ev.type === 'complete') {
      finishStoryScene();
      return;
    }
    if (ev.type === 'choice') {
      storyState.playing = false;
      storyState.paused = false;
      storyState.waitingChoice = true;
      storyState.choiceEvent = ev;
      renderStoryChoiceUI(ev, false);
      syncStoryPlayerLocale(false);
      // Focus the question heading directly (no duplicate live-region announcement)
      if ($('storyChoicePrompt')) focusSafely($('storyChoicePrompt'));
      return;
    }
    if (ev.type === 'pause') {
      const waitMs = Math.max(80, Number(ev.ms) || 500);
      schedStoryTimer(() => {
        if (storyState.open && storyState.playing && storyState.sessionId === mySid) {
          playStoryEventAt(idx + 1);
        }
      }, waitMs);
      return;
    }
    if (ev.type === 'sfx') {
      const isCurrentCue = () => storyState.open && storyState.playing && storyState.sessionId === mySid;
      const nextCue = () => { if (isCurrentCue()) playStoryEventAt(idx + 1); };
      const synthFallback = () => {
        if (!isCurrentCue()) return;
        const sfxDur = (typeof playStorySfx === 'function') ? playStorySfx(ev.sfx) : 450;
        schedStoryTimer(nextCue, Math.max(120, Number(ev.durationMs) || sfxDur || 850));
      };
      if (!sounds.startStoryScore || !sounds.startStoryScore(ev.sfx, nextCue, synthFallback)) synthFallback();
      return;
    }
    if (ev.type === 'dialogue' || ev.type === 'line') {
      const clip = StoryBank && StoryBank.clips ? StoryBank.clips[ev.clip] : null;
      if (!clip) {
        playStoryEventAt(idx + 1);
        return;
      }
      const lineText = getStoryClipText(clip);
      storyState.lastPlayedClipId = ev.clip;
      if ($('storyPlayerSpeaker')) setTextIfChanged($('storyPlayerSpeaker'), getStorySpeakerName(clip.speaker));
      if ($('storyPlayerLine')) setTextIfChanged($('storyPlayerLine'), lineText);
      const advanceNext = () => {
        if (!storyState.open || !storyState.playing || storyState.sessionId !== mySid) return;
        const postPause = Number(ev.pauseAfterMs) || 180;
        schedStoryTimer(() => {
          if (storyState.open && storyState.playing && storyState.sessionId === mySid) {
            playStoryEventAt(idx + 1);
          }
        }, postPause);
      };
      let clipMissing = false;
      voice.playClip('story', ev.clip, {
        ignoreSpeechToggle: true,
        interrupt: true,
        onFallback: (_interrupt, reason) => {
          clipMissing = true;
          if (storyState.open && storyState.sessionId === mySid) {
            showMissingStoryAudio(reason || 'clip_missing');
          }
        },
        onEnded: () => {
          if (clipMissing || !storyState.open || !storyState.playing || storyState.sessionId !== mySid) return;
          advanceNext();
        }
      });
    }
  }

  function resolveStoryCheckpointPosition(events, cp) {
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

  function openStoryScene(sceneId, opts = {}) {
    if (!StoryBank || !StoryBank.scenes || !StoryBank.scenes[sceneId]) return false;
    stopFairytaleChorus();
    if (typeof exitPracticeSession === 'function' && getPracticeState() && getPracticeState().open) {
      exitPracticeSession(false);
    }
    if (state.running) setGameRunning(false, false);
    storyState.sessionId++;
    stopStoryAudio();

    const prog = storage.loadStoryProgress(state.ageProfile);
    const sceneCp = (prog.checkpoints && prog.checkpoints[sceneId])
      ? prog.checkpoints[sceneId]
      : ((prog.checkpoint && prog.checkpoint.sceneId === sceneId) ? prog.checkpoint : null);
    const cp = opts.resumeFromCheckpoint ? sceneCp : null;
    const restoredBranch = (cp && cp.branchId) ? cp.branchId : null;

    storyState.open = true;
    storyState.sceneId = sceneId;
    storyState.firstHomecomingCreature = prog.firstHomecomingCreature || null;
    storyState.selectedBranchId = restoredBranch;
    storyState.events = buildStorySequence(sceneId, storyState.firstHomecomingCreature, restoredBranch);
    storyState.idx = 0;
    storyState.playing = false;
    storyState.paused = false;
    storyState.waitingChoice = false;
    storyState.missingAudio = false;
    storyState.choiceEvent = null;
    storyState.completed = false;
    storyState.transcriptOpen = false;
    storyState.lastTranscriptSig = '';
    storyState.lastChoiceSig = '';
    storyState.returnTab = opts.returnTab || state.activeTab || 'play';
    const activeEl = (typeof document !== 'undefined' && document.activeElement && document.activeElement !== document.body)
      ? document.activeElement
      : null;
    storyState.returnFocusEl = activeEl;
    storyState.returnFocusId = (activeEl && activeEl.id) ? activeEl.id : null;
    storyState.returnFocusChapterId = (activeEl && typeof activeEl.getAttribute === 'function') ? activeEl.getAttribute('data-chapter-id') : null;

    if (sceneId === 'intro' && prog.introStatus !== 'completed') {
      storage.setStoryIntroStatus('in_progress');
    }
    if (getWelcomeCard()) getWelcomeCard().classList.add('hidden');
    if (document.body && document.body.classList) document.body.classList.remove('first-run');
    if ($('storyChoiceWrap')) $('storyChoiceWrap').classList.add('hidden');
    if ($('storyMissingWrap')) $('storyMissingWrap').classList.add('hidden');
    if ($('storyFinishWrap')) $('storyFinishWrap').classList.add('hidden');
    if ($('storyTranscriptWrap')) $('storyTranscriptWrap').classList.add('hidden');
    if ($('storyPlayerCard')) $('storyPlayerCard').classList.remove('hidden');

    initAudio();
    ensureAudioRunning();

    const startIdx = cp ? resolveStoryCheckpointPosition(storyState.events, cp) : 0;
    storyState.idx = startIdx;
    syncStoryPlayerLocale(false);
    syncModalIsolation();
    if ($('storyPlayerTitle')) focusSafely($('storyPlayerTitle'));

    if (opts.autoPlay !== false) {
      storyState.playing = true;
      storyState.paused = false;
      syncStoryPlayerLocale(false);
      playStoryEventAt(startIdx);
    }
    return true;
  }

  function pauseStoryPlayer() {
    if (!storyState.open || !storyState.playing) return false;
    storyState.playing = false;
    storyState.paused = true;
    storyState.sessionId++;
    stopStoryAudio();
    syncStoryPlayerLocale(false);
    return true;
  }

  function resumeStoryPlayer() {
    if (!storyState.open || storyState.waitingChoice) return false;
    if (storyState.missingAudio) return retryMissingStoryClip();
    if (storyState.completed) return restartStoryPlayer();
    storyState.playing = true;
    storyState.paused = false;
    initAudio();
    ensureAudioRunning();
    syncStoryPlayerLocale(false);
    playStoryEventAt(storyState.idx);
    return true;
  }

  function stepBackStoryPlayer() {
    if (!storyState.open) return false;
    storyState.sessionId++;
    stopStoryAudio();
    storyState.waitingChoice = false;
    storyState.missingAudio = false;
    storyState.choiceEvent = null;
    storyState.completed = false;
    if ($('storyChoiceWrap')) $('storyChoiceWrap').classList.add('hidden');
    if ($('storyMissingWrap')) $('storyMissingWrap').classList.add('hidden');
    if ($('storyFinishWrap')) $('storyFinishWrap').classList.add('hidden');

    // Step back 1 dialogue line (or land cleanly on the decision if stepping back across a choice)
    const choiceIdx = storyState.events.findIndex((e) => e.type === 'choice');
    let targetIdx = Math.max(0, storyState.idx - 1);
    while (targetIdx > 0) {
      const ev = storyState.events[targetIdx];
      if (ev && (ev.type === 'dialogue' || ev.type === 'line' || ev.type === 'choice')) break;
      targetIdx--;
    }

    // If rewinding to or before a decision, clear previous branch selection and reconstruct canonical sequence
    if (storyState.selectedBranchId && choiceIdx >= 0 && targetIdx <= choiceIdx) {
      const targetEvId = storyState.events[targetIdx] ? storyState.events[targetIdx].eventId : null;
      storyState.selectedBranchId = null;
      storyState.events = buildStorySequence(storyState.sceneId, storyState.firstHomecomingCreature, null);
      const mapped = targetEvId ? storyState.events.findIndex((e) => e.eventId === targetEvId) : targetIdx;
      targetIdx = mapped >= 0 ? mapped : Math.min(targetIdx, Math.max(0, storyState.events.length - 1));
      renderStoryTranscript(true);
    }

    storyState.playing = true;
    storyState.paused = false;
    syncStoryPlayerLocale(false);
    playStoryEventAt(targetIdx);
    return true;
  }

  function restartStoryPlayer() {
    if (!storyState.open || !storyState.sceneId) return false;
    storyState.sessionId++;
    stopStoryAudio();
    storyState.selectedBranchId = null;
    storyState.events = buildStorySequence(storyState.sceneId, storyState.firstHomecomingCreature, null);
    storyState.idx = 0;
    storyState.waitingChoice = false;
    storyState.missingAudio = false;
    storyState.choiceEvent = null;
    storyState.completed = false;
    storyState.playing = true;
    storyState.paused = false;
    if ($('storyChoiceWrap')) $('storyChoiceWrap').classList.add('hidden');
    if ($('storyMissingWrap')) $('storyMissingWrap').classList.add('hidden');
    if ($('storyFinishWrap')) $('storyFinishWrap').classList.add('hidden');
    renderStoryTranscript(true);
    syncStoryPlayerLocale(false);
    playStoryEventAt(0);
    return true;
  }

  function isElementVisibleForFocus(el) {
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

  function closeStoryPlayer(opts = {}) {
    if (!storyState.open) return false;
    const wasIntro = storyState.sceneId === 'intro';
    const wasCompleted = storyState.completed;
    const closedIdx = storyState.idx;
    storyState.open = false;
    storyState.playing = false;
    storyState.paused = false;
    storyState.waitingChoice = false;
    storyState.missingAudio = false;
    storyState.choiceEvent = null;
    storyState.sessionId++;
    stopStoryAudio();

    if (wasIntro && !wasCompleted) {
      if (opts.skipped || closedIdx === 0) {
        storage.setStoryIntroStatus('skipped');
        storage.saveStoryCheckpoint(null, 0, null, null, 'intro');
      } else {
        storage.setStoryIntroStatus('in_progress');
      }
    }

    if ($('storyPlayerCard')) $('storyPlayerCard').classList.add('hidden');
    syncModalIsolation();
    renderCollection();
    const targetTab = opts.returnTab !== undefined ? opts.returnTab : (opts.returnToTab === false ? 'play' : storyState.returnTab);
    const restoredWelcome = !state.onboardingDone && targetTab === 'play';
    if (restoredWelcome) {
      syncWelcomeCard();
      syncModalIsolation();
    }
    if (targetTab && targetTab !== state.activeTab) {
      switchTab(targetTab, true);
      if (restoredWelcome && getWelcomeCard() && !getWelcomeCard().classList.contains('hidden')) {
        focusSafely($('welcomeTitle') || getWelcomeCard());
      }
      return true;
    }
    if (restoredWelcome && getWelcomeCard() && !getWelcomeCard().classList.contains('hidden')) {
      focusSafely($('welcomeTitle') || getWelcomeCard());
      return true;
    }
    flushPendingTutorialActionIfReady();

    // Restore focus to surviving originating control, recreated Storybook control, or safe visible tab fallback
    let focusTarget = null;
    if (isElementVisibleForFocus(storyState.returnFocusEl)) {
      focusTarget = storyState.returnFocusEl;
    } else if (storyState.returnFocusChapterId && getStorybookGrid() && typeof getStorybookGrid().querySelector === 'function') {
      const recreated = getStorybookGrid().querySelector(`button[data-chapter-id="${storyState.returnFocusChapterId}"]`);
      if (isElementVisibleForFocus(recreated)) focusTarget = recreated;
    } else if (storyState.returnFocusId && isElementVisibleForFocus($(storyState.returnFocusId))) {
      focusTarget = $(storyState.returnFocusId);
    }

    if (focusTarget) {
      focusSafely(focusTarget);
    } else if (state.activeTab === 'collection') {
      focusSafely($('btnHearStoryIntro') || $('btnBackFromCollection') || getTabCollection());
    } else {
      restorePlayFocus();
    }
    return true;
  }

  const REACTION_PHASE_MAP = {
    disc: 'discovery',
    discovery: 'discovery',
    greet: 'greeting',
    greeting: 'greeting',
    escort: 'escort',
    home: 'homecoming',
    homecoming: 'homecoming'
  };

  function playCharacterReaction(creatureId, phase, opts = {}) {
    if (state.toneStyle === 'explorer') return false;
    if (isBrowsingMenus() || storyState.open || state.activeRiddle || state.activeMovement) return false;
    if (!(getChkSpeech() && getChkSpeech().checked) || (getChkSrMode() && getChkSrMode().checked)) return false;
    const now = nowPerf();
    if (!opts.chainedAfterVoice && (now < (state.boundaryPriorityUntil || 0) || now < (state.accomplishmentHoldUntil || 0))) return false;
    // Lower priority than active O&M/safety/navigation speech unless explicitly chained after it
    if (!opts.chainedAfterVoice && voice.isBusy()) return false;
    const normPhase = REACTION_PHASE_MAP[phase] || phase;
    // Story consistency: do not introduce already-rescued Pip or Bubbles as newly lost
    if (normPhase === 'discovery') {
      const prog = storage.loadStoryProgress(state.ageProfile);
      if (prog && prog.homecomingsByCreature && (prog.homecomingsByCreature[creatureId] || 0) > 0) {
        if (opts && opts.target) opts.target._discReacted = true;
        return false;
      }
    }
    if (!opts.chainedAfterVoice && now - storyState.lastReactionAt < 3500) return false;
    const reactionsByCreature = (StoryBank && StoryBank.reactions) ? StoryBank.reactions[creatureId] : null;
    const pool = reactionsByCreature && reactionsByCreature[normPhase];
    if (!Array.isArray(pool) || !pool.length) return false;
    const candidates = pool.length > 1 ? pool.filter((k) => k !== storyState.lastReactionKey) : pool;
    const chosen = candidates[Math.floor(rand() * candidates.length)] || pool[0];
    storyState.lastReactionKey = chosen;
    storyState.lastReactionAt = now;
    const clipEntry = DEV_SIM_ENABLED
      ? { creatureId, phase: normPhase, clip: chosen, lang: state.lang, at: now, playbackStarted: false, playbackCompleted: false }
      : null;
    if (clipEntry) {
      getDevSim().reactionClipsPlayed.push(clipEntry);
      if (getDevSim().reactionClipsPlayed.length > 50) getDevSim().reactionClipsPlayed.shift();
    }
    const playPromise = voice.playClip('story', chosen, {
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

  // Story UI event bindings
  if ($('btnWelcomeHearStory')) {
    $('btnWelcomeHearStory').addEventListener('click', () => {
      openStoryScene('intro', { returnTab: 'play' });
    });
  }
  if ($('btnHearStoryIntro')) {
    $('btnHearStoryIntro').addEventListener('click', () => {
      openStoryScene('intro', { returnTab: 'collection' });
    });
  }
  if ($('btnContinueStory')) {
    $('btnContinueStory').addEventListener('click', () => {
      const prog = storage.loadStoryProgress();
      if (prog.checkpoint && prog.checkpoint.sceneId) {
        openStoryScene(prog.checkpoint.sceneId, { returnTab: 'collection', resumeFromCheckpoint: true });
      }
    });
  }
  if ($('btnStoryTeaser')) {
    $('btnStoryTeaser').addEventListener('click', () => {
      openStoryScene('ch2_teaser', { returnTab: 'collection' });
    });
  }
  if ($('btnStoryPlayPause')) {
    $('btnStoryPlayPause').addEventListener('click', () => {
      if (storyState.playing) pauseStoryPlayer();
      else resumeStoryPlayer();
    });
  }
  if ($('btnStoryBack10')) $('btnStoryBack10').addEventListener('click', () => stepBackStoryPlayer());
  if ($('btnStoryRestart')) $('btnStoryRestart').addEventListener('click', () => restartStoryPlayer());
  if ($('btnStoryTranscript')) {
    $('btnStoryTranscript').addEventListener('click', () => {
      storyState.transcriptOpen = !storyState.transcriptOpen;
      if ($('storyTranscriptWrap')) $('storyTranscriptWrap').classList.toggle('hidden', !storyState.transcriptOpen);
      syncStoryPlayerLocale(false);
    });
  }
  if ($('btnStoryClose')) $('btnStoryClose').addEventListener('click', () => closeStoryPlayer());
  if ($('btnStoryRetry')) $('btnStoryRetry').addEventListener('click', () => retryMissingStoryClip());
  if ($('btnStoryReadLine')) $('btnStoryReadLine').addEventListener('click', () => readMissingStoryLine());
  if ($('btnStoryContinueLine')) $('btnStoryContinueLine').addEventListener('click', () => continueMissingStoryLine());
  if ($('btnStoryMissingClose')) $('btnStoryMissingClose').addEventListener('click', () => closeStoryPlayer());
  if ($('btnStoryStartRescue')) {
    $('btnStoryStartRescue').addEventListener('click', () => {
      // Close story player synchronously and launch startTutorial inside the same user tap for iOS motion permissions
      closeStoryPlayer({ returnToTab: false });
      startTutorial();
    });
  }
  if ($('btnStoryNextPreview')) {
    $('btnStoryNextPreview').addEventListener('click', () => {
      openStoryScene(storyState.nextPreviewSceneId || 'ch2_teaser', { returnTab: storyState.returnTab });
    });
  }
  if ($('btnStoryListenAgain')) $('btnStoryListenAgain').addEventListener('click', () => restartStoryPlayer());
  if ($('btnStoryReturnBook')) $('btnStoryReturnBook').addEventListener('click', () => closeStoryPlayer({ returnTab: 'collection' }));
  if ($('btnStoryReturnPlay')) $('btnStoryReturnPlay').addEventListener('click', () => closeStoryPlayer({ returnTab: 'play' }));

    function reset() {
      clearStoryTimers();
      stopStoryAudio();
      storyState.open = false;
      storyState.playing = false;
      storyState.paused = false;
    }

    function dispose() {
      reset();
    }

    return {
      storyState,
      getStoryUi,
      getStorySpeakerName,
      clearStoryTimers,
      stopStoryAudio,
      schedStoryTimer,
      buildStorySequence,
      getStoryClipText,
      renderStoryTranscript,
      renderStoryChoiceUI,
      syncStoryPlayerLocale,
      selectStoryChoice,
      finishStoryScene,
      showMissingStoryAudio,
      retryMissingStoryClip,
      readMissingStoryLine,
      continueMissingStoryLine,
      playStoryEventAt,
      resolveStoryCheckpointPosition,
      openStoryScene,
      pauseStoryPlayer,
      resumeStoryPlayer,
      stepBackStoryPlayer,
      restartStoryPlayer,
      isElementVisibleForFocus,
      closeStoryPlayer,
      playCharacterReaction,
      reset,
      dispose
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

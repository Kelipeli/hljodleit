/**
 * @module game/play-riddle
 * Riddle pool selection, sound-match riddles, TTS choice speaking, locale refresh, and movement challenge eligibility.
 *
 * Extracted in Assignment 8D Wave 5A (ADR-001 flat two-tier UMD layout).
 */
(function (root) {
  'use strict';

function _getRiddlePool(d, arch) {
    const diff = d.state.tutorialStep > 0 ? 'easy' : d.getActiveLevelRules().riddleTier;
    return arch.riddles[d.state.lang][diff] || arch.riddles[d.state.lang].easy;
  }

function _highlightRiddleChoice(d, idx, announce = true) {
    if (!d.state.activeRiddle) return;
    const { riddle } = d.state.activeRiddle;
    const count = riddle.choices.length;
    d.state.activeRiddle.selectedIdx = ((idx % count) + count) % count;
    const buttons = d.riddleChoices.querySelectorAll('button');
    buttons.forEach((b, i) => {
      const isSel = announce && i === d.state.activeRiddle.selectedIdx;
      b.classList.toggle('selected', isSel);
      if (announce) b.setAttribute('aria-pressed', isSel ? 'true' : 'false');
      else b.removeAttribute('aria-pressed');
    });
    if (announce) {
      const sel = d.state.activeRiddle.selectedIdx;
      d.announceSR(`${sel + 1}. ${riddle.choices[sel]}`);
      if (!d.chkSrMode.checked && d.chkSpeech.checked) {
        if (typeof d.stopAllVoice === 'function') d.stopAllVoice();
        if (riddle.isSoundMatch && Array.isArray(riddle.choiceIds) && riddle.choiceIds[sel] && d.EMBEDDED_AUDIO && d.EMBEDDED_AUDIO.tts && d.EMBEDDED_AUDIO.tts[`${d.state.lang}|sys|name_${riddle.choiceIds[sel]}`]) {
          d.playSysClipQueue([`num_${sel + 1}`, `name_${riddle.choiceIds[sel]}`]);
        } else {
          _speakChoiceTextViaSynth(d, `${sel + 1}. ${riddle.choices[sel]}`);
        }
      }
    }
    d.updateMediaMetadata(true);
  }

function _buildSoundMatchRiddle(d, target) {
    const useCaught = d.rand() < 0.5;
    const soundArch = useCaught ? target.arch : d.CREATURES[Math.floor(d.rand() * d.CREATURES.length)];
    const others = d.CREATURES.filter((c) => c.id !== soundArch.id).sort(() => d.rand() - 0.5).slice(0, 2);
    const options = [soundArch, ...others].sort(() => d.rand() - 0.5);
    return {
      key: 'sound_match',
      isSoundMatch: true,
      soundCreatureId: soundArch.id,
      soundSfxId: d.getCreatureSfxId(soundArch),
      q: d.t().soundMatchQuestion,
      choices: options.map((c) => c.names[d.state.lang]),
      choiceIcons: options.map((c) => c.icon || ''),
      choiceIds: options.map((c) => c.id),
      correct: options.findIndex((c) => c.id === soundArch.id)
    };
  }

function _getNoAudioContinueBtn(d) {
    if (d && d.btnRiddleContinueNoAudio) return d.btnRiddleContinueNoAudio;
    return (typeof document !== 'undefined' && typeof document.getElementById === 'function')
      ? document.getElementById('btnRiddleContinueNoAudio')
      : null;
  }

function _setNoAudioContinueVisible(d, visible) {
    const wrap = (typeof document !== 'undefined' && typeof document.getElementById === 'function')
      ? document.getElementById('btnRiddleContinueNoAudioWrap')
      : null;
    const btn = _getNoAudioContinueBtn(d);
    if (!btn) return;
    if (visible) {
      if (d.t && d.t().riddleContinueNoAudioBtn) {
        btn.textContent = d.t().riddleContinueNoAudioBtn;
        btn.setAttribute('aria-label', d.t().riddleContinueNoAudioBtn);
      }
      if (wrap) wrap.classList.remove('hidden');
      else btn.classList.remove('hidden');
    } else {
      if (wrap) wrap.classList.add('hidden');
      else btn.classList.add('hidden');
    }
  }

function _hasCompleteSoundMatchClips(d) {
    const tts = d.EMBEDDED_AUDIO && d.EMBEDDED_AUDIO.tts;
    if (!tts) return false;
    const lang = d.state.lang;
    if (!tts[`${lang}|sys|sound_match`] || !tts[`${lang}|sys|num_1`] || !tts[`${lang}|sys|num_2`] || !tts[`${lang}|sys|num_3`]) {
      return false;
    }
    let nameCount = 0;
    for (let i = 0; i < (d.CREATURES || []).length; i++) {
      if (tts[`${lang}|sys|name_${d.CREATURES[i].id}`]) nameCount += 1;
    }
    return nameCount >= 3;
  }

function _speakChoiceTextViaSynth(d, text) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !window.speechSynthesis || typeof window.speechSynthesis.speak !== 'function') {
      return false;
    }
    let utt = null;
    try {
      utt = new SpeechSynthesisUtterance(text);
      utt.lang = d.t().locale;
      utt.rate = 1.0;
      const doneChoice = () => {
        d.activeSynthUtterances.delete(utt);
        if (d.activeSynthUtterances.size === 0) d.voice.setSynthSpeakUntil(0);
        d.updateContinuousSpeechDucking();
      };
      d.trackSynthUtterance(utt);
      d.voice.setSynthSpeakUntil(d.nowPerf() + Math.min(9000, Math.max(4000, String(text || '').length * 80)));
      d.updateContinuousSpeechDucking();
      utt.onend = doneChoice;
      utt.onerror = doneChoice;
      if (window.speechSynthesis.paused && typeof window.speechSynthesis.resume === 'function') {
        try { window.speechSynthesis.resume(); } catch (_) { void _; }
      }
      window.speechSynthesis.speak(utt);
      return true;
    } catch (_) {
      if (utt) d.activeSynthUtterances.delete(utt);
      return false;
    }
  }

function _speakRiddleChoices(d, riddle) {
    if (!d.state.activeRiddle) return;
    const choicesSpoken = riddle.choices.map((c, i) => `${i + 1}: ${c}`).join('. ');
    if (d.chkSrMode.checked) {
      _setNoAudioContinueVisible(d, false);
      d.announceSR(`${riddle.q} ${choicesSpoken}.`);
      return;
    }
    d.announceSR(choicesSpoken);
    if (!d.chkSpeech.checked) {
      _setNoAudioContinueVisible(d, false);
      return;
    }

    if (riddle.isSoundMatch && Array.isArray(riddle.choiceIds)) {
      const seqKeys = [];
      riddle.choiceIds.forEach((cid, i) => {
        seqKeys.push(`num_${i + 1}`, `name_${cid}`);
      });
      const audioCtx = typeof d.get_audioCtx === 'function' ? d.get_audioCtx() : null;
      const tts = d.EMBEDDED_AUDIO && d.EMBEDDED_AUDIO.tts;
      const hasAllClips = Boolean(
        audioCtx && audioCtx.state === 'running' && d.get_voiceBus && d.get_voiceBus() && tts &&
        seqKeys.every((k) => Boolean(tts[`${d.state.lang}|sys|${k}`]))
      );
      if (hasAllClips) {
        _setNoAudioContinueVisible(d, false);
        d.playSysClipQueue(seqKeys);
        return;
      }
    }
    // 8G.1: Attempt speechSynthesis even when getVoices() does not advertise a matching locale voice
    // (e.g. iOS Safari Icelandic or headless environments). Keep SR mode strictly separate above.
    const spoke = _speakChoiceTextViaSynth(d, choicesSpoken);
    _setNoAudioContinueVisible(d, !spoke);
  }

function _playActiveRiddleAudio(d) {
    if (!d.state.activeRiddle) return;
    const { target, riddle } = d.state.activeRiddle;
    d.stopAllVoice();

    const mySeq = d.voice.getSeqId();
    if (riddle.isSoundMatch) {
      const playSampleAndChoices = () => {
        if (mySeq !== d.voice.getSeqId() || !d.state.activeRiddle || d.state.activeRiddle.riddle !== riddle) return;
        const buf = (riddle.soundSfxId && d.sfxBuffers && d.sfxBuffers[riddle.soundSfxId])
          ? d.sfxBuffers[riddle.soundSfxId]
          : d.getCreatureSfxBuffer(riddle.soundCreatureId);
        if (buf && d.get_audioCtx() && d.get_sfxBus()) {
          const src = d.get_audioCtx().createBufferSource();
          src.buffer = buf;
          const g = d.get_audioCtx().createGain();
          g.gain.value = d.getCreatureSfxNormGain(riddle.soundCreatureId, 1.0);
          src.connect(g).connect(d.get_sfxBus());
          src.start();
          const delayMs = Math.min(2400, Math.max(900, Math.round(buf.duration * 1000)));
          if (d.state.riddleAudioTimerId) d.clearSchedTimeout(d.state.riddleAudioTimerId);
          d.state.riddleAudioTimerId = d.schedTimeout(() => {
            d.state.riddleAudioTimerId = null;
            if (mySeq === d.voice.getSeqId() && d.state.activeRiddle && d.state.activeRiddle.riddle === riddle) {
              _speakRiddleChoices(d, riddle);
            }
          }, delayMs);
        } else {
          _speakRiddleChoices(d, riddle);
        }
      };
      if (d.chkSpeech.checked && !d.chkSrMode.checked && d.get_audioCtx() && d.get_voiceBus() && d.EMBEDDED_AUDIO.tts[`${d.state.lang}|sys|sound_match`]) {
        d.playSysClipQueue(['sound_match'], playSampleAndChoices);
      } else {
        playSampleAndChoices();
      }
      return;
    }

    if (d.chkSrMode.checked) {
      // Give VoiceOver ~380ms to announce the Riddle heading before creature voice starts
      d.state.riddleAudioTimerId = d.schedTimeout(() => {
        d.state.riddleAudioTimerId = null;
        if (mySeq === d.voice.getSeqId() && d.state.activeRiddle && d.state.activeRiddle.riddle === riddle) {
          d.playPiperClip(target.arch.id, riddle.key, null, () => _speakRiddleChoices(d, riddle), false);
        }
      }, 380);
      return;
    }
    d.playPiperClip(target.arch.id, riddle.key, riddle.q, () => _speakRiddleChoices(d, riddle), false);
  }

function _pickNextRiddle(d, target) {
    const diff = d.state.tutorialStep > 0 ? 'easy' : d.getActiveLevelRules().riddleTier;
    const langRiddles = target.arch.riddles[d.state.lang] || {};
    const pool = langRiddles[diff] || langRiddles.easy;
    if (!pool || !pool.length) return null;
    if (d.state.tutorialStep > 0) return pool[0];

    // Track seen riddle keys per creature across ALL tiers (persisted in localStorage) so tier overlaps
    // and browser reloads never repeat solved riddles, and never pick the immediately previous riddle on wraparound.
    const cid = target.arch.id;
    if (!Array.isArray(d.state.usedRiddleKeys[cid])) {
      d.state.usedRiddleKeys[cid] = [];
    }
    const used = d.state.usedRiddleKeys[cid];
    const lastKey = used.length ? used[used.length - 1] : null;

    let activePool = pool;
    let unseen = activePool.filter((item) => !used.includes(item.key));

    // If current tier is exhausted, dip into adjacent tiers for fresh riddles before wrapping
    if (unseen.length === 0) {
      const fallbackTiers = diff === 'easy' ? ['medium', 'hard'] : (diff === 'medium' ? ['hard', 'easy'] : ['medium', 'easy']);
      for (const ft of fallbackTiers) {
        const fPool = langRiddles[ft] || [];
        const fUnseen = fPool.filter((item) => !used.includes(item.key));
        if (fUnseen.length > 0) {
          activePool = fPool;
          unseen = fUnseen;
          break;
        }
      }
    }

    if (unseen.length === 0) {
      // All riddles for this creature have been seen -> reset cycle while excluding the immediately previous riddle
      d.state.usedRiddleKeys[cid] = lastKey ? [lastKey] : [];
      unseen = pool.filter((item) => item.key !== lastKey);
      if (unseen.length === 0) unseen = pool.slice();
      activePool = pool;
    }

    const picked = unseen[Math.floor(d.rand() * unseen.length)] || activePool[0];
    d.state.usedRiddleKeys[cid].push(picked.key);
    d.saveUsedRiddleKeys();
    const idx = activePool.indexOf(picked);
    if (idx >= 0) target.riddleIndex = idx;
    return picked;
  }

function _renderRiddleChoiceLabel(d, btn, idx, choiceText, iconStr) {
    const base = `${idx + 1}. ${choiceText}`;
    if (iconStr) d.setLabelWithIcon(btn, `${base} ${iconStr}`);
    else btn.textContent = base;
  }

function _createChoiceListenerTracker() {
    const entries = [];
    function on(target, type, listener, options) {
      if (!target || typeof target.addEventListener !== 'function' || typeof listener !== 'function') {
        return function noopOff() {};
      }
      target.addEventListener(type, listener, options);
      const rec = { target, type, listener, options, active: true };
      entries.push(rec);
      return function off() {
        if (!rec.active) return;
        rec.active = false;
        if (typeof target.removeEventListener === 'function') {
          target.removeEventListener(type, listener, options);
        }
      };
    }
    function size() {
      let n = 0;
      for (let i = 0; i < entries.length; i++) if (entries[i].active) n += 1;
      return n;
    }
    function dispose() {
      while (entries.length > 0) {
        const rec = entries.pop();
        if (!rec.active) continue;
        rec.active = false;
        if (rec.target && typeof rec.target.removeEventListener === 'function') {
          rec.target.removeEventListener(rec.type, rec.listener, rec.options);
        }
      }
    }
    return { on, size, dispose, reset: dispose };
  }

function _startRiddle(d, target, choiceListeners) {
    if (d.state.levelVoiceTimerId) {
      d.clearSchedTimeout(d.state.levelVoiceTimerId);
      d.state.levelVoiceTimerId = null;
    }
    if (d.state.levelBannerOpen) {
      d.state.levelBannerOpen = false;
      d.victoryCard.classList.add('hidden');
    }
    const hasDecodedSfx = Boolean(d.getCreatureSfxBuffer(target && target.arch));
    const useSoundMatch = hasDecodedSfx && d.state.tutorialStep === 0 && d.state.catchesTotal >= 2 && d.rand() < 0.30;
    if (useSoundMatch && (!d.EMBEDDED_AUDIO.tts || !d.EMBEDDED_AUDIO.tts[`${d.state.lang}|sys|sound_match`])) {
      d.loadExternalAudioBundle(d.state.lang);
    }
    const pool = _getRiddlePool(d, target.arch);
    let riddle = useSoundMatch ? _buildSoundMatchRiddle(d, target) : (_pickNextRiddle(d, target) || pool[0]);
    if (riddle && riddle.isSoundMatch && !d.getCreatureSfxBuffer(riddle.soundCreatureId)) {
      riddle = _pickNextRiddle(d, target) || pool[0];
    }
    d.state.activeRiddle = { target, riddle, selectedIdx: 0 };
    d.state.riddleOpenedAt = d.nowPerf();

    d.setLabelWithIcon(d.riddleTitle, riddle.isSoundMatch ? d.t().soundMatchTitle : `${target.arch.names[d.state.lang]} ${target.arch.icon || ''}`.trim());
    d.riddleQuestion.textContent = riddle.q;
    if (choiceListeners) choiceListeners.dispose();
    d.riddleChoices.innerHTML = '';

    riddle.choices.forEach((choiceText, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const icon = Array.isArray(riddle.choiceIcons) ? riddle.choiceIcons[idx] : '';
      _renderRiddleChoiceLabel(d, btn, idx, choiceText, icon);
      const onClick = (ev) => {
        ev.stopPropagation();
        d.submitRiddleAnswer(idx);
      };
      if (choiceListeners) {
        choiceListeners.on(btn, 'click', onClick);
      } else {
        btn.addEventListener('click', onClick);
      }
      d.riddleChoices.appendChild(btn);
    });

    d.riddleCard.classList.remove('hidden');
    const canSpeakChoices = d.chkSrMode.checked || !d.chkSpeech.checked || (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis && typeof window.speechSynthesis.speak === 'function') || (riddle.isSoundMatch && _hasCompleteSoundMatchClips(d));
    _setNoAudioContinueVisible(d, !canSpeakChoices);
    d.syncModalIsolation();
    _highlightRiddleChoice(d, 0, false);
    if (d.riddleTitle && typeof d.riddleTitle.focus === 'function') {
      try { d.riddleTitle.focus({ preventScroll: true }); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    }
    _playActiveRiddleAudio(d);
  }

function _refreshActiveRiddleLocale(d) {
    if (!d.state.activeRiddle) return;
    const { target, riddle, selectedIdx } = d.state.activeRiddle;
    let nextRiddle = riddle;
    if (riddle.isSoundMatch && Array.isArray(riddle.choiceIds)) {
      nextRiddle = {
        ...riddle,
        q: d.t().soundMatchQuestion,
        choices: riddle.choiceIds.map((cid) => {
          const arch = d.CREATURES.find((c) => c.id === cid) || target.arch;
          return arch.names[d.state.lang];
        }),
        choiceIcons: riddle.choiceIds.map((cid) => {
          const arch = d.CREATURES.find((c) => c.id === cid) || target.arch;
          return arch.icon || '';
        })
      };
    } else {
      const langRiddles = target.arch.riddles[d.state.lang] || {};
      const allPool = [...(langRiddles.easy || []), ...(langRiddles.medium || []), ...(langRiddles.hard || [])];
      nextRiddle = allPool.find((item) => item.key === riddle.key) || _getRiddlePool(d, target.arch)[0];
    }
    d.state.activeRiddle = { target, riddle: nextRiddle, selectedIdx };
    d.setLabelWithIcon(d.riddleTitle, nextRiddle.isSoundMatch ? d.t().soundMatchTitle : `${target.arch.names[d.state.lang]} ${target.arch.icon || ''}`.trim());
    d.riddleQuestion.textContent = nextRiddle.q;
    const noAudBtn = _getNoAudioContinueBtn(d);
    if (noAudBtn && !noAudBtn.classList.contains('hidden') && d.t && d.t().riddleContinueNoAudioBtn) {
      noAudBtn.textContent = d.t().riddleContinueNoAudioBtn;
      noAudBtn.setAttribute('aria-label', d.t().riddleContinueNoAudioBtn);
    }
    const buttons = d.riddleChoices.querySelectorAll('button');
    nextRiddle.choices.forEach((choiceText, idx) => {
      const icon = Array.isArray(nextRiddle.choiceIcons) ? nextRiddle.choiceIcons[idx] : '';
      if (buttons[idx]) _renderRiddleChoiceLabel(d, buttons[idx], idx, choiceText, icon);
    });
    _highlightRiddleChoice(d, selectedIdx, false);
    if (d.state.running) _playActiveRiddleAudio(d);
  }

function _closeRiddle(d, choiceListeners) {
    const hadFocus = d.isFocusInside(d.riddleCard);
    if (choiceListeners) choiceListeners.dispose();
    if (d.state.riddleAudioTimerId) {
      d.clearSchedTimeout(d.state.riddleAudioTimerId);
      d.state.riddleAudioTimerId = null;
    }
    d.state.activeRiddle = null;
    _setNoAudioContinueVisible(d, false);
    d.riddleCard.classList.add('hidden');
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

  // =========================================================================
  // 7b. Movement Challenges Engine (Indoor & Outdoor, Age-Profile Hints 3/1/0)
  // =========================================================================
function _getMovementTierForProfile(d) {
    if (d.state.ageProfile === 'under6') return 'easy';
    if (d.state.ageProfile === 'adult') return 'hard';
    return 'medium';
  }

function _getMovementMaxHintsForProfile(d) {
    if (d.state.ageProfile === 'under6') return 3;
    if (d.state.ageProfile === 'adult') return 0;
    return 1;
  }

function _isMovementChallengesActive(d) {
    if (d.state.tutorialStep > 0) return false;
    if (!d.state.movementChallengesEnabled) return false;
    return d.state.mode === 'indoor' || d.state.mode === 'gps';
  }

function _shouldTriggerMovementChallenge(d, target) {
    if (d.state.introHunt && d.state.introHunt.active) return false;
    if (!_isMovementChallengesActive(d) || !target || target._mvDone) return false;
    if (!d.isRiddlesActive()) {
      return d.state.catchesTotal >= 1 && (d.state.catchesTotal % 2 === 1);
    }
    return d.state.catchesTotal >= 2 && (d.state.catchesTotal % 3 === 2);
  }

function _pickNextMovementChallenge(d, forcedId = null) {
    if (forcedId) {
      const exact = d.MOVEMENT_CHALLENGES.find((c) => c.id === forcedId);
      if (exact) return exact;
    }
    const calmOnly = d.state.ageProfile === 'under6' || !!(d.chkCalmMode && d.chkCalmMode.checked);
    const preferredTier = _getMovementTierForProfile(d);
    const tierOrder = preferredTier === 'easy'
      ? ['easy', 'medium', 'hard']
      : (preferredTier === 'hard' ? ['hard', 'medium', 'easy'] : ['medium', 'easy', 'hard']);

    const eligible = d.MOVEMENT_CHALLENGES.filter((c) => !calmOnly || c.calmSafe);
    const bucketKey = `${preferredTier}${calmOnly ? '_calm' : ''}`;
    if (!d.state.usedMovementIds || typeof d.state.usedMovementIds !== 'object') d.state.usedMovementIds = {};
    const usedArr = Array.isArray(d.state.usedMovementIds[bucketKey]) ? d.state.usedMovementIds[bucketKey] : [];
    const usedSet = new Set(usedArr);

    let chosen = null;
    for (const tier of tierOrder) {
      const pool = eligible.filter((c) => c.tier === tier && !usedSet.has(c.id));
      if (pool.length > 0) {
        chosen = pool[Math.floor(d.rand() * pool.length)];
        break;
      }
    }
    if (!chosen) {
      const lastId = usedArr.length > 0 ? usedArr[usedArr.length - 1] : null;
      const primaryPool = eligible.filter((c) => c.tier === preferredTier);
      const wrapPool = primaryPool.length > 0 ? primaryPool : eligible;
      const nonRepeat = wrapPool.filter((c) => c.id !== lastId);
      const pickFrom = nonRepeat.length > 0 ? nonRepeat : wrapPool;
      chosen = pickFrom[Math.floor(d.rand() * pickFrom.length)] || d.MOVEMENT_CHALLENGES[0];
      d.state.usedMovementIds[bucketKey] = [chosen.id];
    } else {
      d.state.usedMovementIds[bucketKey] = [...usedArr.slice(-119), chosen.id];
    }
    d.saveUsedMovementIds();
    return chosen;
  }

  class PlayRiddleController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createPlayRiddleController: deps object is required');
      }
      this.deps = deps;
      this._choiceListeners = _createChoiceListenerTracker();
    }

    getRiddlePool(arch) { return _getRiddlePool(this.deps, arch); }
    highlightRiddleChoice(idx, announce = true) { return _highlightRiddleChoice(this.deps, idx, announce); }
    buildSoundMatchRiddle(target) { return _buildSoundMatchRiddle(this.deps, target); }
    speakRiddleChoices(riddle) { return _speakRiddleChoices(this.deps, riddle); }
    playActiveRiddleAudio() { return _playActiveRiddleAudio(this.deps); }
    pickNextRiddle(target) { return _pickNextRiddle(this.deps, target); }
    renderRiddleChoiceLabel(btn, idx, choiceText, iconStr) { return _renderRiddleChoiceLabel(this.deps, btn, idx, choiceText, iconStr); }
    startRiddle(target) { return _startRiddle(this.deps, target, this._choiceListeners); }
    refreshActiveRiddleLocale() { return _refreshActiveRiddleLocale(this.deps); }
    closeRiddle() { return _closeRiddle(this.deps, this._choiceListeners); }
    getMovementTierForProfile() { return _getMovementTierForProfile(this.deps); }
    getMovementMaxHintsForProfile() { return _getMovementMaxHintsForProfile(this.deps); }
    isMovementChallengesActive() { return _isMovementChallengesActive(this.deps); }
    shouldTriggerMovementChallenge(target) { return _shouldTriggerMovementChallenge(this.deps, target); }
    pickNextMovementChallenge(forcedId = null) { return _pickNextMovementChallenge(this.deps, forcedId); }

    reset() {
      this._choiceListeners.dispose();
    }
    dispose() { this.reset(); }
  }

  function createPlayRiddleController(deps) {
    return new PlayRiddleController(deps);
  }

  const api = { createPlayRiddleController, PlayRiddleController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.PlayRiddle = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

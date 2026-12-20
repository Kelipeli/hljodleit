/**
 * @module game/ui-a11y
 * Screen-reader live region routing (6 regions), VoiceOver-safe focus helpers,
 * modal background isolation (inert/aria-hidden), quick-drawer focus return,
 * and icon-safe DOM text/attribute utilities.
 *
 * Extracted in Assignment 8D Wave 2 (ADR-001 flat two-tier UMD layout).
 * Preserves all VoiceOver/TalkBack invariants, including the #learningSrLive
 * mirror to #srLive while #srLive is aria-hidden="true" and inert.
 */
(function (root) {
  'use strict';

  const TRAILING_ICON_RE = /^(.*?)\s+((?:[\p{Extended_Pictographic}\p{Emoji_Presentation}\u2190-\u21FF\u25A0-\u27BF\u2B00-\u2BFF]\uFE0F?\s*)+)$/u;
  function stripTrailingIcon(text) {
    const s = String(text ?? '');
    const m = s.match(TRAILING_ICON_RE);
    return m && m[1] ? m[1] : s;
  }
  function setTextIfChanged(el, text) {
    if (!el || text === undefined) return false;
    const next = String(text);
    el._lastRichLabel = undefined;
    if (el.textContent === next) return false;
    el.textContent = next;
    return true;
  }

  function setAttrIfChanged(el, attr, val) {
    if (!el || val === undefined) return false;
    const next = String(val);
    if (el.getAttribute(attr) === next) return false;
    el.setAttribute(attr, next);
    return true;
  }

  function setValIfChanged(el, val) {
    if (!el || val === undefined) return false;
    if (typeof document !== 'undefined' && document.activeElement === el) return false;
    const next = String(val);
    if (el.value === next) return false;
    el.value = next;
    return true;
  }

  function setLabelWithIcon(el, text) {
    if (!el || text === undefined) return;
    const s = String(text);
    if (el._lastRichLabel === s) return;
    el._lastRichLabel = s;
    const m = s.match(TRAILING_ICON_RE);
    if (!m || !m[1]) {
      el.textContent = s;
      return;
    }
    el.textContent = '';
    el.appendChild(document.createTextNode(m[1]));
    const iconSpan = document.createElement('span');
    iconSpan.setAttribute('aria-hidden', 'true');
    iconSpan.textContent = ` ${m[2]}`;
    el.appendChild(iconSpan);
  }

  function createUiA11yController(deps) {
    if (!deps || typeof deps !== 'object') {
      throw new Error('createUiA11yController: deps object is required');
    }
    const {
      $, state, t,
      audioRecoveryBanner, betaBannerWrap, btnAnnounce, btnCviAction, btnCviHint,
      btnCviPause, btnDeliverPortal, btnMode, btnMovementPause, btnMovementStep,
      btnQuickSettings, btnRiddlePause, btnStart, btnTutorial, chkSrMode,
      cviFocusCard, indoorBoundaryBanner, indoorRoomCard, introNextActionCard,
      mainPlayCard, movementCard, movementTitle, portalBanner, positionRecoveryBanner,
      quickIndoorPane, quickOutdoorPane, quickSettingsDrawer, radarCard, riddleCard,
      riddleTitle, srLive, startPromptCard, tutorialCard, tutorialTitle, victoryCard,
      welcomeCard,
      flushPendingTutorialActionIfReady, isPortalDeliveryPending, pauseStoryPlayer,
      renderUI, updateGpsStatusUI, updateIndoorSensorStatus,
      getDevSim, getPracticeState, getStoryState
    } = deps;

    let modalIsoCache = null;
    let lastModalIsoKey = '';
    let quickDrawerReturnFocusEl = null;
    let srAnnounceFlip = false;

  function isFocusInside(container) {
    if (!container || typeof document === 'undefined' || !document.activeElement) return false;
    const active = document.activeElement;
    if (active === container) return true;
    if (typeof container.contains === 'function') return container.contains(active);
    let cur = active.parentElement;
    while (cur) {
      if (cur === container) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  function focusSafely(el) {
    if (!el || typeof el.focus !== 'function') return;
    try { el.focus({ preventScroll: true }); } catch (_) {
      try { el.focus(); } catch (__) { void __; /* expected optional API / best-effort teardown */ }
    }
    try {
      if (typeof el.getBoundingClientRect === 'function' && typeof window !== 'undefined' && typeof el.scrollIntoView === 'function') {
        const rect = el.getBoundingClientRect();
        const vh = window.innerHeight || 0;
        if (vh > 0 && (rect.top < 0 || rect.bottom > vh)) {
          el.scrollIntoView({ block: 'nearest' });
        }
      }
    } catch (_) { void _; /* expected optional API / best-effort teardown */ }
  }

  function isElementFocusableVisible(el) {
    if (!el || typeof el.focus !== 'function' || el.disabled) return false;
    let cur = el;
    while (cur && cur !== document.body) {
      if (cur.classList && cur.classList.contains('hidden')) return false;
      if (typeof cur.hasAttribute === 'function' && (cur.hasAttribute('inert') || cur.getAttribute('aria-hidden') === 'true')) return false;
      cur = cur.parentNode;
    }
    return true;
  }

  function isCardVisible(el) {
    return Boolean(el && !el.classList.contains('hidden'));
  }

  function isButtonEnabled(el) {
    return Boolean(el && !el.disabled);
  }

  function resolveCviFocusTarget() {
    if (isButtonEnabled(btnCviHint)) return btnCviHint;
    if (isButtonEnabled(btnCviAction)) return btnCviAction;
    return btnCviPause || null;
  }

  function resolvePlayFocusTarget() {
    if (isCardVisible(riddleCard)) {
      if (!state.running && isButtonEnabled(btnRiddlePause)) return btnRiddlePause;
      return riddleTitle || null;
    }
    if (isCardVisible(movementCard)) {
      if (!state.running && isButtonEnabled(btnMovementPause)) return btnMovementPause;
      if (isButtonEnabled(btnMovementStep)) return btnMovementStep;
      return movementTitle || null;
    }
    if (isCardVisible(tutorialCard)) return tutorialTitle || null;
    if (isCardVisible(portalBanner) && isPortalDeliveryPending() && isButtonEnabled(btnDeliverPortal)) {
      return btnDeliverPortal;
    }
    if (isCardVisible(cviFocusCard)) return resolveCviFocusTarget();
    return isButtonEnabled(btnAnnounce) ? btnAnnounce : (btnStart || null);
  }

  function restorePlayFocus() {
    if (state.activeTab !== 'play') return;
    const target = resolvePlayFocusTarget();
    if (target) focusSafely(target);
  }

  function isBrowsingMenus() {
    return Boolean(
      state.quickDrawerOpen ||
      state.activeTab !== 'play' ||
      ((typeof getPracticeState === 'function' && getPracticeState() && getPracticeState().open)) ||
      ((typeof getStoryState === 'function' && getStoryState() && getStoryState().open))
    );
  }

  function syncQuickDrawerButtons(L, isIndoor) {
    if (btnQuickSettings) {
      setAttrIfChanged(btnQuickSettings, 'aria-label', state.mode === 'indoor' ? L.quickSettingsAriaIndoor : L.quickSettingsAriaOutdoor);
      setAttrIfChanged(btnQuickSettings, 'aria-expanded', state.quickDrawerOpen ? 'true' : 'false');
    }
    if (quickSettingsDrawer) {
      quickSettingsDrawer.classList.toggle('hidden', !state.quickDrawerOpen);
    }
    if (btnTutorial) {
      const tutLbl = isIndoor ? L.tutorialBtnIndoor : (state.mode === 'gps' ? L.tutorialBtnOutdoor : L.tutorialBtnPhone);
      setLabelWithIcon(btnTutorial, tutLbl || L.tutorialBtn);
    }
    if (btnMode) {
      setLabelWithIcon(btnMode, state.mode === 'gps' ? L.restartGps : L.switchToGps);
    }
  }

  function syncQuickDrawerMode(drawerJustOpened = false) {
    const L = t();
    const isIndoor = state.quickDrawerPane ? (state.quickDrawerPane === 'indoor') : (state.mode === 'indoor');
    if (quickIndoorPane) quickIndoorPane.classList.toggle('hidden', !isIndoor);
    if (quickOutdoorPane) quickOutdoorPane.classList.toggle('hidden', isIndoor);
    if ($('quickDrawerTitle')) {
      setLabelWithIcon($('quickDrawerTitle'), isIndoor ? L.quickDrawerTitleIndoor : L.quickDrawerTitleOutdoor);
    }
    syncQuickDrawerButtons(L, isIndoor);
    if (!drawerJustOpened || !state.quickDrawerOpen) return;
    if (isIndoor && typeof updateIndoorSensorStatus === 'function') updateIndoorSensorStatus(true);
    else if (!isIndoor && typeof updateGpsStatusUI === 'function') updateGpsStatusUI();
  }

  function setBackgroundInert(el, isolated) {
    if (!el) return;
    const isCurrentlyIsolated = el.getAttribute('aria-hidden') === 'true' && el.hasAttribute('inert');
    if (isolated) {
      if (isCurrentlyIsolated) return;
      el.setAttribute('aria-hidden', 'true');
      el.setAttribute('inert', '');
      try { el.inert = true; } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    } else {
      if (!el.hasAttribute('aria-hidden') && !el.hasAttribute('inert')) return;
      el.removeAttribute('aria-hidden');
      el.removeAttribute('inert');
      try { el.inert = false; } catch (_) { void _; /* expected optional API / best-effort teardown */ }
    }
  }

    function buildModalIsoCache() {
      const storyCardEl = $('storyPlayerCard');
      const learningCardEl = $('learningHubCard');
      return {
        storyCardEl,
        learningCardEl,
        shellBg: [$('appHeader'), $('modeSwitchBar'), $('shareImportBanner'), $('mainNav'), $('mainContent')],
        outerBg: [$('appHeader'), $('modeSwitchBar'), $('shareImportBanner'), $('mainNav')],
        tabPanels: [$('panelPlay'), $('panelCollection'), $('panelSettings')],
        playCardSiblings: [
          betaBannerWrap, welcomeCard, $('tutorialCard'), $('victoryCard'), $('riddleCard'), $('movementCard'),
          portalBanner, indoorBoundaryBanner, audioRecoveryBanner, positionRecoveryBanner, introNextActionCard,
          learningCardEl, startPromptCard, indoorRoomCard, cviFocusCard,
          mainPlayCard, $('simControls'), radarCard
        ]
      };
    }

    function resolveActiveModal(cache, isVisible, nonBlockingToast) {
      const { storyCardEl, learningCardEl } = cache;
      if (state.quickDrawerOpen && isVisible(quickSettingsDrawer)) return { activeIdx: 0, activeEl: quickSettingsDrawer, activeMode: 'drawer', isolateSrLive: true };
      if (isVisible(storyCardEl)) return { activeIdx: 1, activeEl: storyCardEl, activeMode: 'story', isolateSrLive: true };
      if (isVisible(learningCardEl)) return { activeIdx: 2, activeEl: learningCardEl, activeMode: 'play', isolateSrLive: true };
      if (isVisible(startPromptCard)) return { activeIdx: 3, activeEl: startPromptCard, activeMode: 'play', isolateSrLive: true };
      if (isVisible(indoorRoomCard)) return { activeIdx: 4, activeEl: indoorRoomCard, activeMode: 'play', isolateSrLive: true };
      if (isVisible(audioRecoveryBanner)) return { activeIdx: 5, activeEl: audioRecoveryBanner, activeMode: 'play', isolateSrLive: false };
      if (isVisible(positionRecoveryBanner)) return { activeIdx: 6, activeEl: positionRecoveryBanner, activeMode: 'play', isolateSrLive: false };
      if (isVisible(riddleCard)) return { activeIdx: 7, activeEl: riddleCard, activeMode: 'play', isolateSrLive: false };
      if (isVisible(movementCard)) return { activeIdx: 8, activeEl: movementCard, activeMode: 'play', isolateSrLive: false };
      if (isVisible(victoryCard) && !nonBlockingToast) return { activeIdx: 9, activeEl: victoryCard, activeMode: 'play', isolateSrLive: false };
      if (isVisible(welcomeCard)) return { activeIdx: 10, activeEl: welcomeCard, activeMode: 'play', isolateSrLive: false };
      return { activeIdx: -1, activeEl: null, activeMode: '', isolateSrLive: false };
    }

    function addNonNullToSet(set, list, exclude) {
      for (let i = 0; i < list.length; i++) {
        const el = list[i];
        if (el && el !== exclude) set.add(el);
      }
    }

    function collectIsolatedElements(cache, modal) {
      const shouldIsolate = new Set();
      if (modal.activeIdx < 0) return shouldIsolate;
      if (modal.activeMode === 'drawer') {
        addNonNullToSet(shouldIsolate, cache.shellBg, null);
      } else if (modal.activeMode === 'story') {
        addNonNullToSet(shouldIsolate, cache.outerBg, null);
        addNonNullToSet(shouldIsolate, cache.tabPanels, null);
      } else {
        addNonNullToSet(shouldIsolate, cache.outerBg, null);
        addNonNullToSet(shouldIsolate, cache.playCardSiblings, modal.activeEl);
      }
      if (modal.isolateSrLive && srLive) shouldIsolate.add(srLive);
      return shouldIsolate;
    }

    function applyIsolationList(list, shouldIsolate) {
      for (let i = 0; i < list.length; i++) setBackgroundInert(list[i], shouldIsolate.has(list[i]));
    }

    function syncModalIsolation() {
      if (!modalIsoCache) modalIsoCache = buildModalIsoCache();
      const nonBlockingToast = Boolean(state.levelBannerOpen && state.running);
      if (victoryCard) {
        setAttrIfChanged(victoryCard, 'role', nonBlockingToast ? 'region' : 'dialog');
        setAttrIfChanged(victoryCard, 'aria-modal', nonBlockingToast ? 'false' : 'true');
      }
      const modal = resolveActiveModal(modalIsoCache, isCardVisible, nonBlockingToast);
      const isoKey = `${modal.activeIdx}|${modal.activeMode}|${modal.isolateSrLive ? 1 : 0}|${nonBlockingToast ? 1 : 0}`;
      if (isoKey === lastModalIsoKey) return;
      lastModalIsoKey = isoKey;

      const shouldIsolate = collectIsolatedElements(modalIsoCache, modal);
      applyIsolationList(modalIsoCache.shellBg, shouldIsolate);
      applyIsolationList(modalIsoCache.tabPanels, shouldIsolate);
      applyIsolationList(modalIsoCache.playCardSiblings, shouldIsolate);
      if (srLive) setBackgroundInert(srLive, shouldIsolate.has(srLive));
    }

  function captureQuickDrawerReturnFocus() {
    if (typeof document === 'undefined' || !document.activeElement || document.activeElement === document.body) return null;
    if (welcomeCard && isFocusInside(welcomeCard)) return null;
    return document.activeElement;
  }

  function pausePlayingStoryForDrawer() {
    const sState = typeof getStoryState === 'function' ? getStoryState() : null;
    if (sState && sState.open && sState.playing && typeof pauseStoryPlayer === 'function') {
      pauseStoryPlayer();
    }
  }

  function restoreQuickDrawerFocus(restoreTarget, wasFocusedInside) {
    const returnEl = quickDrawerReturnFocusEl;
    quickDrawerReturnFocusEl = null;
    const lostFocus = typeof document !== 'undefined' && (!document.activeElement || document.activeElement === document.body);
    if (!wasFocusedInside && !lostFocus) return;
    if (restoreTarget === 'button' && isElementFocusableVisible(btnQuickSettings)) {
      focusSafely(btnQuickSettings);
    } else if (returnEl && isElementFocusableVisible(returnEl)) {
      focusSafely(returnEl);
    } else if (state.activeTab === 'play') {
      restorePlayFocus();
    } else if (isElementFocusableVisible(btnQuickSettings)) {
      focusSafely(btnQuickSettings);
    }
  }

  function setQuickDrawerOpen(open, restoreTarget = 'auto') {
    const nextOpen = Boolean(open);
    const wasOpen = Boolean(state.quickDrawerOpen);
    const wasFocusedInside = !nextOpen && isFocusInside(quickSettingsDrawer);
    if (nextOpen && !wasOpen) quickDrawerReturnFocusEl = captureQuickDrawerReturnFocus();
    state.quickDrawerOpen = nextOpen;
    if (nextOpen) {
      pausePlayingStoryForDrawer();
      if (cviFocusCard) cviFocusCard.classList.add('hidden');
      if (mainPlayCard) mainPlayCard.classList.remove('hidden');
    } else {
      state.quickDrawerPane = null;
    }
    syncQuickDrawerMode(nextOpen && !wasOpen);
    syncModalIsolation();
    if (nextOpen && !wasOpen && $('quickDrawerTitle')) focusSafely($('quickDrawerTitle'));
    if (!nextOpen && (wasOpen || wasFocusedInside) && restoreTarget !== 'none') {
      restoreQuickDrawerFocus(restoreTarget, wasFocusedInside);
    }
    if (!nextOpen && wasOpen) {
      flushPendingTutorialActionIfReady();
      if (state.activeTab === 'play' && typeof renderUI === 'function') renderUI(undefined, true);
    }
  }

    function resolveSrLiveTarget() {
      if (state.quickDrawerOpen && isCardVisible(quickSettingsDrawer) && $('quickDrawerSrLive')) {
        return { primary: $('quickDrawerSrLive'), mirror: null };
      }
      const sState = typeof getStoryState === 'function' ? getStoryState() : null;
      if (sState && sState.open && $('storySrLive')) return { primary: $('storySrLive'), mirror: null };
      const pState = typeof getPracticeState === 'function' ? getPracticeState() : null;
      // Preserve #srLive mirror for existing accessibility tests while modal isolation sets #srLive aria-hidden="true".
      if (pState && pState.open && $('learningSrLive')) return { primary: $('learningSrLive'), mirror: srLive };
      if (isCardVisible(startPromptCard) && $('startPromptSrLive')) return { primary: $('startPromptSrLive'), mirror: null };
      if (isCardVisible(indoorRoomCard) && $('indoorRoomSrLive')) return { primary: $('indoorRoomSrLive'), mirror: null };
      return { primary: srLive, mirror: null };
    }

    function announceSR(text, forceLive = false) {
      if (!text) return;
      const devSimObj = typeof getDevSim === 'function' ? getDevSim() : null;
      if (devSimObj) devSimObj.lastSpokenText = String(text);
      // Strictly mutually exclusive: only write to #srLive when Screen Reader Only mode is checked
      // (or when both Speech and SR are off so an explicit hint never produces total silence).
      if (!srLive || (!forceLive && (!chkSrMode || !chkSrMode.checked))) return;
      srAnnounceFlip = !srAnnounceFlip;
      const msg = srAnnounceFlip ? `${text}\u00A0` : String(text);
      // Route modal announcements exclusively to the active dialog's persistent live region (background #srLive is isolated).
      const target = resolveSrLiveTarget();
      if (target.primary) target.primary.textContent = msg;
      if (target.mirror) target.mirror.textContent = msg;
    }

    function getQuickDrawerReturnFocusEl() { return quickDrawerReturnFocusEl; }
    function setQuickDrawerReturnFocusEl(el) { quickDrawerReturnFocusEl = el; }

    function reset() {
      lastModalIsoKey = '';
      quickDrawerReturnFocusEl = null;
      srAnnounceFlip = false;
    }

    function dispose() {
      reset();
      modalIsoCache = null;
    }

    return {
      isFocusInside,
      focusSafely,
      isElementFocusableVisible,
      restorePlayFocus,
      isBrowsingMenus,
      syncQuickDrawerMode,
      syncModalIsolation,
      setQuickDrawerOpen,
      announceSR,
      getQuickDrawerReturnFocusEl,
      setQuickDrawerReturnFocusEl,
      reset,
      dispose
    };
  }

  /**
   * Symmetric DOM/global event listener registry.
   * Call `reg.on(target, type, fn, opts)` instead of raw `addEventListener`,
   * and `reg.dispose()` to remove every registered listener symmetrically.
   */
  function createListenerRegistry() {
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

  const api = {
    stripTrailingIcon,
    setTextIfChanged,
    setAttrIfChanged,
    setValIfChanged,
    setLabelWithIcon,
    createListenerRegistry,
    createUiA11yController
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.UiA11y = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

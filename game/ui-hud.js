/**
 * @module game/ui-hud
 * Main play HUD, CVI Focus card, portal/boundary banners, creature list DOM reuse,
 * collection/storybook view, saved routes list, and saved indoor room list.
 *
 * Extracted in Assignment 8D Wave 2 (ADR-001 flat two-tier UMD layout).
 * renderUI() is decomposed into focused helpers for low cyclomatic complexity.
 */
(function (root) {
  'use strict';

  function createUiHudController(deps) {
    if (!deps || typeof deps !== 'object') {
      throw new Error('createUiHudController: deps object is required');
    }
    const {
      $, state, storage, t, CREATURES, Geo, STORYBOOK_CHAPTERS, StoryBank,
      betaBannerWrap, betaReportBanner, btnAnnounce, btnBeckon, btnCallHome,
      btnCviAction, btnCviCallHome, btnCviHint, btnDeliverPortal, btnFairytaleChorus,
      btnInteract, btnResetCenterNow, btnSaveRoute, collectionGrid, collectionStats,
      creatureList, cviFocusCard, cviFocusGlyph, cviFocusRing, hudLevelBadge,
      hudProgressFill, hudRuleLine, hudScoreText, hudStreakBadge,
      indoorBoundaryBanner, indoorBoundarySub, indoorBoundaryTitle, indoorRoomList,
      mainPlayCard, modePill, portalBanner, portalBannerSub, portalBannerTitle,
      radiusSlider, radiusVal, routeList, statFound, statHeading, statNearest,
      storybookGrid,
      activePlayRadiusM, addLog, announceSR, applyDisplayVisibility, captureRadius,
      cardinalFromDeg, clearSchedTimeout, clearTargets, clockFaceFromRelDeg, closeSettings,
      createTarget, deleteSavedIndoorRoomById, directionPhrase, dismissLevelBanner,
      distancePhrase, drawRadar, ensureAudioRunning, focusSafely,
      getActiveLevelRules, getAudioCtx, getCreatureFact, getCreatureSfxBuffer,
      getMasterGain, getMeadowCreatures, getNearestUnfound, getOutdoorSpawnRange,
      getPortalCarryCapacity, getSfxBus, getSpreadProtocol, hasActiveCustomZone,
      hasActiveLinearRoute, initAudio, isAudioRecoveryBlocking, isFocusInside,
      isGpsReady, isHomePortalActive, isIndoorRoomActive, isPlayerOutsideIndoorBounds,
      isPositionConfirmationRequired, isRiddlesActive, loadCollection,
      loadEmbeddedSfx, loadSavedIndoorRoomById, normalizeDeg, nowEpoch, nowPerf,
      openStoryScene, playPiperClip, portalRadiusM, relativeAngleDeg,
      renderSafeSpots, resetRoundStats, restorePlayFocus, savePrefs, schedTimeout,
      setAttrIfChanged, setLabelWithIcon, setTextIfChanged, speakSystem,
      stopAllVoice, stopFairytaleChorus, stripTrailingIcon, switchTab,
      syncIndoorRoomUI, syncSliderAria, syncStartPromptCard, syncStrideCalUI,
      updateOsmStatusUI
    } = deps;

    let lastIndoorRoomsSig = '';
    let lastCollectionSig = '';
    let lastRoutesSig = '';
    let lastCreatureListHtml = '';

    function clearLastIndoorRoomsSig() { lastIndoorRoomsSig = ''; }
    function clearLastCollectionSig() { lastCollectionSig = ''; }
    function clearLastRoutesSig() { lastRoutesSig = ''; }

  function loadSavedIndoorRooms() { return storage.loadSavedIndoorRooms((n) => t().indoorRoomDefaultName(n)); }

  function renderIndoorRoomList() {
    if (!indoorRoomList) return;
    const L = t();
    const rooms = loadSavedIndoorRooms();
    const sig = `${state.lang}|${state.indoorPlayMode}|${state.indoorRoom.name || ''}|${JSON.stringify(rooms.map((r) => [r.id, r.name, r.widthM, r.lengthM]))}`;
    if (sig === lastIndoorRoomsSig) return;
    lastIndoorRoomsSig = sig;
    indoorRoomList.innerHTML = '';
    rooms.forEach((rm) => {
      const row = document.createElement('div');
      row.className = 'route-item';
      const span = document.createElement('span');
      span.textContent = `${rm.name} (${rm.widthM.toFixed(1)}×${rm.lengthM.toFixed(1)} m)`;
      const acts = document.createElement('div');
      acts.className = 'btn-row';
      acts.style.gap = '6px';
      const btnLoad = document.createElement('button');
      btnLoad.type = 'button';
      btnLoad.className = 'small';
      btnLoad.textContent = L.loadRouteBtn;
      btnLoad.setAttribute('aria-label', `${L.loadRouteBtn}: ${rm.name}`);
      btnLoad.addEventListener('click', () => loadSavedIndoorRoomById(rm.id));
      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'small warn';
      btnDel.textContent = L.deleteRouteBtn;
      btnDel.setAttribute('aria-label', `${L.deleteRouteBtn}: ${rm.name}`);
      btnDel.addEventListener('click', () => deleteSavedIndoorRoomById(rm.id));
      acts.appendChild(btnLoad);
      acts.appendChild(btnDel);
      row.appendChild(span);
      row.appendChild(acts);
      indoorRoomList.appendChild(row);
    });
  }

    function updateCollectionHeader(L, sUi, col, storyProg, milestones) {
      const uniqueFound = CREATURES.filter((c) => (col.counts[c.id] || 0) > 0).length;
      const homecomingsTotal = storyProg.totalHomecomings || 0;
      const unlockedSet = new Set(Array.isArray(storyProg.unlockedChapters) ? storyProg.unlockedChapters : []);
      const completedSet = new Set(Array.isArray(storyProg.completedChapters) ? storyProg.completedChapters : []);
      setTextIfChanged(collectionStats, uniqueFound === 0 && L.msgEmptyCollection
        ? L.msgEmptyCollection
        : L.collectionStats(uniqueFound, CREATURES.length, col.total || 0, Math.max(col.portalDelivered || 0, homecomingsTotal)));
      const meadowCreatures = getMeadowCreatures(col, storyProg);
      if (btnFairytaleChorus) {
        btnFairytaleChorus.disabled = meadowCreatures.length === 0;
        const chorusIdleLbl = state.toneStyle === 'explorer' ? L.explorerChorusBtn : L.btnFairytaleChorus;
        setLabelWithIcon(btnFairytaleChorus, state.collectionChorusPlaying ? L.btnStopChorus : chorusIdleLbl);
        setAttrIfChanged(btnFairytaleChorus, 'aria-pressed', state.collectionChorusPlaying ? 'true' : 'false');
      }
      const btnHearIntro = $('btnHearStoryIntro');
      if (btnHearIntro && sUi.btnHearIntro) setTextIfChanged(btnHearIntro, sUi.btnHearIntro);
      const contWrap = $('btnContinueStoryWrap');
      const contBtn = $('btnContinueStory');
      const hasCheckpoint = Boolean(storyProg.checkpoint && storyProg.checkpoint.sceneId);
      if (contWrap) contWrap.classList.toggle('hidden', !hasCheckpoint);
      if (contBtn) {
        const isIntroCp = hasCheckpoint && storyProg.checkpoint.sceneId === 'intro';
        const contLabel = isIntroCp ? sUi.btnContinueIntro : sUi.btnContinueStory;
        if (contLabel) setTextIfChanged(contBtn, contLabel);
      }
      const teaserWrap = $('btnStoryTeaserWrap');
      const teaserBtn = $('btnStoryTeaser');
      if (teaserWrap) teaserWrap.classList.toggle('hidden', !completedSet.has('ch1'));
      if (teaserBtn && sUi.btnCh2Teaser) setTextIfChanged(teaserBtn, sUi.btnCh2Teaser);
      const needByChapter = {};
      milestones.forEach((m) => { needByChapter[m.id] = m.need; });
      return { homecomingsTotal, unlockedSet, completedSet, hasCheckpoint, meadowCreatures, needByChapter };
    }

    function renderStorybookCards(L, sUi, ctx) {
      if (!storybookGrid) return;
      const { homecomingsTotal, unlockedSet, completedSet, needByChapter } = ctx;
      storybookGrid.innerHTML = '';
      STORYBOOK_CHAPTERS.forEach((ch) => {
        const interactiveScene = (StoryBank && StoryBank.scenes && StoryBank.scenes[ch.id]) ? StoryBank.scenes[ch.id] : null;
        const isInteractive = Boolean(interactiveScene);
        const needCount = Number.isFinite(needByChapter[ch.id]) ? needByChapter[ch.id] : ch.need;
        const unlocked = homecomingsTotal >= needCount || unlockedSet.has(ch.id);
        const card = document.createElement('div');
        card.className = 'story-chapter' + (unlocked ? ' unlocked' : '');
        const badgeHtml = unlocked ? '<span aria-hidden="true">✨</span>' : '<span aria-hidden="true">🔒</span>';
        const displayTitle = isInteractive ? ((interactiveScene.titles && interactiveScene.titles[state.lang]) || ch.title[state.lang]) : ch.title[state.lang];
        const customDesc = isInteractive && interactiveScene.descriptions && interactiveScene.descriptions[state.lang];
        const displayDesc = unlocked
          ? (isInteractive ? (completedSet.has(ch.id) ? sUi.btnListenAgain : (customDesc || (ch.id === 'ch1' ? sUi.ch1TeaserDesc : ch.text[state.lang]))) : ch.text[state.lang])
          : L.chapterLocked(needCount);
        card.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <strong>${displayTitle}</strong>
            <span class="badge ${unlocked ? 'found' : ''}">${badgeHtml}</span>
          </div>
          <div style="font-size:0.88rem; color:${unlocked ? '#e2e8f0' : 'var(--muted)'};">${displayDesc}</div>
        `;
        if (unlocked) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'small';
          btn.setAttribute('data-chapter-id', ch.id);
          const btnLbl = isInteractive ? sUi.btnPlay : L.readChapterBtn;
          setLabelWithIcon(btn, btnLbl);
          btn.setAttribute('aria-label', `${stripTrailingIcon(btnLbl)}: ${displayTitle}`);
          btn.addEventListener('click', async () => {
            stopFairytaleChorus();
            if (isInteractive) {
              openStoryScene(ch.id, { returnTab: 'collection' });
              return;
            }
            initAudio();
            await ensureAudioRunning();
            if (!state.collectionOpen) return;
            const chapterText = ch.text[state.lang];
            stopAllVoice();
            announceSR(chapterText);
            state.collectionPreviewPlaying = true;
            playPiperClip('story', ch.id, chapterText, () => { state.collectionPreviewPlaying = false; }, false);
          });
          card.appendChild(btn);
        }
        storybookGrid.appendChild(card);
      });
    }

    function renderCreatureCollectionCards(L, col) {
      collectionGrid.innerHTML = '';
      CREATURES.forEach((c) => {
        const count = col.counts[c.id] || 0;
        const unlocked = count > 0;
        const item = document.createElement('div');
        item.className = 'collection-item' + (unlocked ? ' unlocked' : '');
        const badgeHtml = unlocked ? `×${count}` : '<span aria-hidden="true">🔒</span>';
        item.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <strong>${c.names[state.lang]} <span aria-hidden="true" style="color:${c.color}">${c.icon || '●'}</span></strong>
            <span class="badge ${unlocked ? 'found' : ''}">${badgeHtml}</span>
          </div>
          <div style="font-size:0.86rem; color:var(--muted);">${unlocked ? getCreatureFact(c, state.lang) : L.collectionLocked}</div>
        `;
        if (unlocked) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'small';
          setLabelWithIcon(btn, L.playSoundBtn);
          btn.setAttribute('aria-label', `${stripTrailingIcon(L.playSoundBtn)}: ${c.names[state.lang]}`);
          btn.addEventListener('click', async () => {
            stopFairytaleChorus();
            initAudio();
            await loadEmbeddedSfx();
            if (!state.collectionOpen) return;
            const buf = getCreatureSfxBuffer(c);
            const audioCtx = getAudioCtx();
            if (buf && audioCtx) {
              const src = audioCtx.createBufferSource();
              src.buffer = buf;
              src.connect(getSfxBus() || getMasterGain());
              src.start();
            }
            const factText = getCreatureFact(c, state.lang);
            announceSR(factText);
            const delayMs = buf ? 900 : 0;
            if (state.collectionPreviewTimerId) clearSchedTimeout(state.collectionPreviewTimerId);
            state.collectionPreviewTimerId = schedTimeout(() => {
              state.collectionPreviewTimerId = null;
              if (state.collectionOpen) {
                state.collectionPreviewPlaying = true;
                playPiperClip(c.id, 'fact', factText, () => { state.collectionPreviewPlaying = false; });
              }
            }, delayMs);
          });
          item.appendChild(btn);
        }
        collectionGrid.appendChild(item);
      });
    }

    function renderCollection() {
      const L = t();
      const sUi = L.storyUi || {};
      const col = loadCollection();
      const storyProg = storage.loadStoryProgress(state.ageProfile);
      const milestones = storage.getStoryMilestones(state.ageProfile);
      const ctx = updateCollectionHeader(L, sUi, col, storyProg, milestones);
      const sig = `${state.lang}|${state.ageProfile}|${col.total || 0}|${col.portalDelivered || 0}|${ctx.homecomingsTotal}|${ctx.meadowCreatures.length}|${Array.from(ctx.unlockedSet).join(',')}|${Array.from(ctx.completedSet).join(',')}|${ctx.hasCheckpoint ? storyProg.checkpoint.sceneId : ''}|${CREATURES.map((c) => `${c.id}:${col.counts[c.id] || 0}`).join(',')}`;
      if (sig === lastCollectionSig) return;
      lastCollectionSig = sig;
      renderStorybookCards(L, sUi, ctx);
      renderCreatureCollectionCards(L, col);
    }

    function openCollection() {
      switchTab('collection');
    }

    function loadSavedRoutes() { return storage.loadSavedRoutes(); }

  function renderRoutes() {
    const L = t();
    const routes = loadSavedRoutes();
    const sig = `${state.lang}|${JSON.stringify(routes.map((r) => [r.name, r.radius, r.targets.map((pt) => [pt.id, pt.x, pt.y])]))}`;
    if (sig === lastRoutesSig) return;
    lastRoutesSig = sig;
    routeList.innerHTML = '';
    routes.forEach((rt, idx) => {
      const row = document.createElement('div');
      row.className = 'route-row';
      const label = document.createElement('span');
      label.textContent = `${rt.name} (${rt.targets.length} • ${rt.radius}m)`;
      row.appendChild(label);
      const actions = document.createElement('div');
      actions.className = 'btn-row';
      const btnLoad = document.createElement('button');
      btnLoad.type = 'button';
      btnLoad.className = 'small';
      btnLoad.textContent = L.loadRouteBtn;
      btnLoad.setAttribute('aria-label', `${L.loadRouteBtn}: ${rt.name}`);
      btnLoad.addEventListener('click', () => {
        // Validate every target against the active play area BEFORE clearing the current game
        const curRadius = activePlayRadiusM();
        const isIndoor = state.mode === 'indoor';
        const roomActive = isIndoor && isIndoorRoomActive();
        const modeMismatch = Boolean(isIndoor && rt.mode === 'gps');
        const emptyTargets = !Array.isArray(rt.targets) || rt.targets.length === 0;
        const outOfRange = emptyTargets || rt.targets.some((pt) => {
          if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return true;
          if (roomActive) {
            return Math.abs(pt.x) > state.indoorRoom.halfW * 0.90 + 1e-6 || Math.abs(pt.y) > state.indoorRoom.halfL * 0.90 + 1e-6;
          }
          if (isIndoor) {
            return Math.hypot(pt.x, pt.y) > Math.max(0.25, (state.indoorRadiusM || curRadius) * 0.90) + 1e-6;
          }
          return false;
        });
        if (modeMismatch || outOfRange || (isIndoor && Number(rt.radius) > 20)) {
          speakSystem(L.msgRouteIncompatible, true);
          return;
        }
        clearTargets();
        dismissLevelBanner();
        if (!isIndoor) {
          state.playRadiusM = Math.min(250, Math.max(12, Math.round(rt.radius || state.playRadiusM)));
          radiusSlider.value = String(state.playRadiusM);
          syncSliderAria();
          state.parkCenter = { x: state.player.x, y: state.player.y };
          if (Array.isArray(rt.safeSpots)) {
            state.safeSpots = rt.safeSpots
              .filter((sp) => sp && typeof sp.x === 'number' && Number.isFinite(sp.x) && typeof sp.y === 'number' && Number.isFinite(sp.y))
              .map((sp, spIdx) => ({
                id: sp.id || `sp-${spIdx}`,
                name: String(sp.name || L.safeSpotDefaultName(spIdx + 1)),
                x: sp.x,
                y: sp.y,
                radius: Math.min(25, Math.max(0.5, Number(sp.radius) || 2.5))
              }));
            if (typeof renderSafeSpots === 'function') renderSafeSpots();
            savePrefs();
          }
        }
        if (rt.osm && rt.osm.active) {
          const srcOsm = rt.osm;
          state.osm.active = Boolean(srcOsm.active);
          if (srcOsm.mode && ['parks_paths', 'paths_only', 'off'].includes(srcOsm.mode)) state.osm.mode = srcOsm.mode;
          if (Array.isArray(srcOsm.parks)) state.osm.parks = srcOsm.parks;
          if (Array.isArray(srcOsm.paths)) {
            state.osm.paths = srcOsm.paths;
            state.osm.sampledPaths = Geo.sampleOsmPaths({ active: true, paths: state.osm.paths }, 4.0);
          }
          if (Array.isArray(srcOsm.hazards)) state.osm.hazards = srcOsm.hazards;
          if (Array.isArray(srcOsm.streetLines)) state.osm.streetLines = srcOsm.streetLines;
          if (Array.isArray(srcOsm.majorStreetLines)) state.osm.majorStreetLines = srcOsm.majorStreetLines;
          if (Array.isArray(srcOsm.barrierLines)) state.osm.barrierLines = srcOsm.barrierLines;
          if (Array.isArray(srcOsm.stairPaths)) state.osm.stairPaths = srcOsm.stairPaths;
          if (srcOsm.counts && typeof srcOsm.counts === 'object') {
            state.osm.counts = {
              parks: Number(srcOsm.counts.parks) || 0,
              paths: Number(srcOsm.counts.paths) || 0,
              hazards: Number(srcOsm.counts.hazards) || 0,
              stairs: Number(srcOsm.counts.stairs) || 0
            };
          }
          if (srcOsm.origin && Number.isFinite(srcOsm.origin.lat) && Number.isFinite(srcOsm.origin.lon)) {
            state.osm.origin = { lat: srcOsm.origin.lat, lon: srcOsm.origin.lon };
          }
          if (typeof srcOsm.statusKey === 'string') state.osm.statusKey = srcOsm.statusKey;
          if (Array.isArray(srcOsm.statusArgs)) state.osm.statusArgs = srcOsm.statusArgs;
          if (typeof srcOsm.preset === 'string') state.osm.preset = srcOsm.preset;
          if (typeof srcOsm.isOfflinePack === 'boolean') state.osm.isOfflinePack = srcOsm.isOfflinePack;
          if (typeof updateOsmStatusUI === 'function') updateOsmStatusUI();
        }
        rt.targets.forEach((pt, i) => {
          const arch = CREATURES.find((c) => c.id === pt.id) || CREATURES[i % CREATURES.length];
          state.targets.push(createTarget(arch, state.parkCenter.x + pt.x, state.parkCenter.y + pt.y, getActiveLevelRules(), {
            uid: `route-${nowEpoch()}-${i}`
          }));
        });
        resetRoundStats();
        renderUI();
        speakSystem(L.routeLoaded(rt.name));
        closeSettings();
      });
      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'small';
      btnDel.textContent = L.deleteRouteBtn;
      btnDel.setAttribute('aria-label', `${L.deleteRouteBtn}: ${rt.name}`);
      btnDel.addEventListener('click', () => {
        const hadFocus = document.activeElement === btnDel;
        const list = loadSavedRoutes();
        const removed = list.splice(idx, 1)[0];
        storage.saveRoutesList(list, 8);
        renderRoutes();
        if (hadFocus) {
          const remainingDel = routeList ? routeList.querySelectorAll('button.small') : [];
          if (remainingDel.length > 0) focusSafely(remainingDel[Math.min(idx * 2, remainingDel.length - 1)]);
          else if (btnSaveRoute) focusSafely(btnSaveRoute);
        }
        if (removed) {
          const delMsg = `${L.deleteRouteBtn}: ${removed.name}`;
          addLog(delMsg);
          speakSystem(delMsg, true);
        }
      });
      actions.appendChild(btnLoad);
      actions.appendChild(btnDel);
      row.appendChild(actions);
      routeList.appendChild(row);
    });
  }

  function formatModeLabel(L) {
    if (state.mode === 'gps') {
      if (!isGpsReady()) {
        return `${L.modeGps} (${L.modeGpsWaiting || 'Waiting for GPS'})`;
      }
      return (state.gpsAccuracy !== null && Number.isFinite(state.gpsAccuracy))
        ? `${L.modeGps} (±${Math.round(state.gpsAccuracy)}m)`
        : L.modeGps;
    }
    if (state.mode === 'indoor') {
      return stripTrailingIcon(L.modeIndoor);
    }
    return L.modeSim;
  }

    function computeHudGeometry(nearest) {
      const portalActive = isHomePortalActive();
      const carriedCount = state.carriedCreatures.length;
      const portalCap = getPortalCarryCapacity();
      const portalEscortFull = portalActive && carriedCount >= portalCap;
      const homeDx = state.parkCenter.x - state.player.x;
      const homeDy = state.parkCenter.y - state.player.y;
      const homeDist = Math.hypot(homeDx, homeDy);
      const atPortal = homeDist <= portalRadiusM();
      const showCviCard = !!state.cviFocus && state.running && state.activeTab === 'play' && !state.quickDrawerOpen && !state.activeRiddle && !state.activeMovement;
      const showPortalBanner = !showCviCard && portalActive && carriedCount > 0 && !state.activeRiddle && !state.activeMovement;
      const showIndoorBoundaryBanner = !showCviCard && state.mode === 'indoor' && state.running && state.tutorialStep === 0 && !state.activeRiddle && !state.activeMovement && isPlayerOutsideIndoorBounds();
      return { portalActive, carriedCount, portalCap, portalEscortFull, homeDx, homeDy, homeDist, atPortal, showCviCard, showPortalBanner, showIndoorBoundaryBanner };
    }

    function syncHudVisibilityAndButtons(geom, nearest, capR, activeR) {
      const { portalEscortFull, showCviCard, showPortalBanner, showIndoorBoundaryBanner } = geom;
      const portalBannerVisChanged = Boolean(portalBanner && portalBanner.classList.contains('hidden') === showPortalBanner);
      if (portalBannerVisChanged) portalBanner.classList.toggle('hidden', !showPortalBanner);

      const boundaryBannerVisChanged = Boolean(indoorBoundaryBanner && indoorBoundaryBanner.classList.contains('hidden') === showIndoorBoundaryBanner);
      if (boundaryBannerVisChanged) {
        const hadBoundaryFocus = !showIndoorBoundaryBanner && isFocusInside(indoorBoundaryBanner);
        indoorBoundaryBanner.classList.toggle('hidden', !showIndoorBoundaryBanner);
        if (hadBoundaryFocus) restorePlayFocus();
      }

      const nextInteractUnavailable = portalEscortFull
        ? (!state.running || !!state.activeRiddle || !!state.activeMovement)
        : (!nearest || !state.running || nearest.dist > capR || !!state.activeRiddle || !!state.activeMovement);
      const nextInteractNativeDisabled = portalEscortFull
        ? (!state.running || !!state.activeRiddle || !!state.activeMovement)
        : (!nearest || !state.running || !!state.activeRiddle || !!state.activeMovement);
      const nextInteractAriaDisabled = (!nextInteractNativeDisabled && nextInteractUnavailable) ? 'true' : 'false';
      const interactStateChanged = Boolean(btnInteract && (btnInteract.disabled !== nextInteractNativeDisabled || btnInteract.getAttribute('aria-disabled') !== nextInteractAriaDisabled));
      if (interactStateChanged) {
        btnInteract.disabled = nextInteractNativeDisabled;
        if (nextInteractAriaDisabled === 'true') btnInteract.setAttribute('aria-disabled', 'true');
        else btnInteract.removeAttribute('aria-disabled');
      }

      const cviVisChanged = Boolean(cviFocusCard && cviFocusCard.classList.contains('hidden') === showCviCard);
      if (cviVisChanged) {
        const hadCviFocus = !showCviCard && isFocusInside(cviFocusCard);
        const hadMainFocus = showCviCard && isFocusInside(mainPlayCard);
        cviFocusCard.classList.toggle('hidden', !showCviCard);
        if (mainPlayCard) mainPlayCard.classList.toggle('hidden', showCviCard);
        if (typeof applyDisplayVisibility === 'function') applyDisplayVisibility();
        if (hadCviFocus || hadMainFocus) restorePlayFocus();
      } else if (mainPlayCard && mainPlayCard.classList.contains('hidden') !== showCviCard) {
        mainPlayCard.classList.toggle('hidden', showCviCard);
      }

      if (betaBannerWrap) {
        const hideBeta = Boolean(state.running);
        if (betaBannerWrap.classList.contains('hidden') !== hideBeta) {
          if (hideBeta && betaReportBanner) betaReportBanner.open = false;
          betaBannerWrap.classList.toggle('hidden', hideBeta);
        }
      }
      if (showCviCard) {
        if (btnCviHint && btnCviHint.disabled !== !state.running) btnCviHint.disabled = !state.running;
        if (btnCviAction) {
          if (btnCviAction.disabled !== nextInteractNativeDisabled) btnCviAction.disabled = nextInteractNativeDisabled;
          if (nextInteractAriaDisabled === 'true') {
            if (btnCviAction.getAttribute('aria-disabled') !== 'true') btnCviAction.setAttribute('aria-disabled', 'true');
          } else if (btnCviAction.hasAttribute('aria-disabled')) {
            btnCviAction.removeAttribute('aria-disabled');
          }
        }
      }
      syncBeckonButtonState(nearest, capR, activeR, portalEscortFull);
      return interactStateChanged || portalBannerVisChanged || boundaryBannerVisChanged || cviVisChanged;
    }

    function syncBeckonButtonState(nearest, capR, activeR, portalEscortFull) {
      if (!btnBeckon) return;
      const beckonMaxR = (state.mode === 'indoor' && isIndoorRoomActive())
        ? Math.max(3.5, Math.hypot(state.indoorRoom.widthM, state.indoorRoom.lengthM))
        : Math.max(3.5, activeR * 1.9);
      const beckonBlockedCommon = !nearest || !state.running || isAudioRecoveryBlocking() || state.introAwaitingChoice || (state.mode === 'gps' && !isGpsReady()) || (state.mode === 'indoor' && isPositionConfirmationRequired()) || nearest.dist > beckonMaxR || !!state.activeRiddle || !!state.activeMovement || portalEscortFull;
      const beckonSoftDisabled = !beckonBlockedCommon && nearest.dist <= capR;
      if (btnBeckon.disabled !== beckonBlockedCommon) btnBeckon.disabled = beckonBlockedCommon;
      if (beckonSoftDisabled) {
        if (btnBeckon.getAttribute('aria-disabled') !== 'true') btnBeckon.setAttribute('aria-disabled', 'true');
      } else if (btnBeckon.hasAttribute('aria-disabled')) {
        btnBeckon.removeAttribute('aria-disabled');
      }
    }

    function renderCviCardContent(L, geom, nearest, capR, activeR) {
      if (!geom.showCviCard) return;
      const isExp = state.toneStyle === 'explorer';
      if (btnCviHint) setTextIfChanged(btnCviHint, stripTrailingIcon(L.announceBtn));
      if (btnCviAction) {
        const actLbl = geom.portalEscortFull
          ? stripTrailingIcon(isExp ? L.explorerPortalDeliverBtn : L.portalDeliverBtn)
          : (nearest
            ? stripTrailingIcon(nearest.dist <= capR ? L.interactReady(nearest.target.arch.names[state.lang]) : L.interactFar(Math.round(nearest.dist)))
            : stripTrailingIcon(L.allFoundBtn));
        setTextIfChanged(btnCviAction, actLbl);
      }
      const cviColor = geom.portalEscortFull ? '#fde047' : (nearest ? (nearest.target.arch.color || '#fde047') : '#fde047');
      const cviIcon = geom.portalEscortFull ? '✦' : (nearest ? (nearest.target.arch.icon || '●') : '✦');
      const proxDist = geom.portalEscortFull ? geom.homeDist : (nearest ? nearest.dist : activeR);
      const proxScale = Math.min(1.22, Math.max(0.84, 1.22 - 0.38 * Math.min(1, proxDist / Math.max(2, activeR))));
      if (cviFocusGlyph) {
        setTextIfChanged(cviFocusGlyph, cviIcon);
        if (cviFocusGlyph.style.color !== cviColor) cviFocusGlyph.style.color = cviColor;
      }
      if (cviFocusRing) {
        if (cviFocusRing.style.borderColor !== cviColor) cviFocusRing.style.borderColor = cviColor;
        const nextTf = `scale(${proxScale.toFixed(2)})`;
        if (cviFocusRing.style.transform !== nextTf) cviFocusRing.style.transform = nextTf;
      }
    }

    function renderPortalAndBoundaryBanners(L, geom) {
      if (portalBanner && geom.showPortalBanner) {
        const isExp = state.toneStyle === 'explorer';
        const carriedNames = state.carriedCreatures.map((c) => {
          const a = CREATURES.find((x) => x.id === c.id);
          return a ? a.names[state.lang] : c.id;
        }).join(', ');
        const homeRel = relativeAngleDeg(geom.homeDx, geom.homeDy, state.player.heading);
        setLabelWithIcon(portalBannerTitle, isExp ? L.explorerPortalBannerTitle(geom.carriedCount, geom.portalCap) : L.portalBannerTitle(geom.carriedCount, geom.portalCap));
        const portalSub = (isExp && typeof L.explorerPortalBannerSub === 'function')
          ? L.explorerPortalBannerSub(carriedNames, distancePhrase(geom.homeDist), directionPhrase(homeRel))
          : L.portalBannerSub(carriedNames, distancePhrase(geom.homeDist), directionPhrase(homeRel));
        setTextIfChanged(portalBannerSub, portalSub);
        if (btnDeliverPortal) setLabelWithIcon(btnDeliverPortal, isExp ? L.explorerPortalDeliverBtn : (L.portalBannerDeliverBtn || L.portalDeliverBtn));
      }
      if (indoorBoundaryBanner && geom.showIndoorBoundaryBanner) {
        const homeRel = relativeAngleDeg(geom.homeDx, geom.homeDy, state.player.heading);
        if (indoorBoundaryTitle && L.indoorBoundaryTitle) setTextIfChanged(indoorBoundaryTitle, L.indoorBoundaryTitle);
        if (indoorBoundarySub && L.indoorBoundarySub) setTextIfChanged(indoorBoundarySub, L.indoorBoundarySub(directionPhrase(homeRel)));
        if (btnResetCenterNow && L.resetCenterNowBtn) setTextIfChanged(btnResetCenterNow, L.resetCenterNowBtn);
      }
    }

    function formatActiveRadiusLabel(L, activeR) {
      if (state.mode === 'indoor') {
        return isIndoorRoomActive()
          ? L.indoorRoomModePill(state.indoorRoom.widthM.toFixed(1), state.indoorRoom.lengthM.toFixed(1))
          : `${activeR.toFixed(1)} m`;
      }
      const sp = getOutdoorSpawnRange();
      const spTxt = sp.exact ? `${sp.minM} m` : `${sp.minM}–${sp.maxM} m`;
      if (state.outdoorAreaMode === 'linear') {
        return hasActiveLinearRoute()
          ? `${state.linearRoute.activeRoute.name} (${state.linearRoute.activeRoute.lengthM} m)`
          : `${L.optOutdoorLinear.split(' ')[0]} ${spTxt}`;
      }
      if (state.outdoorAreaMode === 'custom' && hasActiveCustomZone()) {
        const m = state.customZone.metrics || state.customZone.activeZone;
        return `${state.customZone.activeZone.name} ${m.widthM}×${m.heightM} m`;
      }
      if (state.outdoorAreaMode === 'area') return `${L.optOutdoorArea.split(' ')[0]} ${spTxt}`;
      return `${Math.round(activeR)} m (${spTxt})`;
    }

    function renderLevelHud(L, rules, now) {
      if (state.ageProfile === 'under6') {
        const crowns = Math.floor((state.starTokens || 0) / 3);
        const inCrown = (state.starTokens || 0) % 3;
        setTextIfChanged(hudLevelBadge, L.starCrownBadge(crowns));
        setTextIfChanged(hudScoreText, L.starTokenLabel(inCrown, crowns));
        hudStreakBadge.classList.add('hidden');
        const nextW = `${Math.round((inCrown / 3) * 100)}%`;
        if (hudProgressFill.style.width !== nextW) hudProgressFill.style.width = nextW;
      } else if (state.ageProfile === 'adult') {
        const avgEffPct = state.om.efficiencies.length
          ? Math.round((state.om.efficiencies.reduce((a, b) => a + b, 0) / state.om.efficiencies.length) * 100)
          : 100;
        const lvlName = L.levelNames[Math.min(state.level - 1, L.levelNames.length - 1)];
        setLabelWithIcon(hudLevelBadge, L.levelLabel(state.level, lvlName));
        setTextIfChanged(hudScoreText, L.adultHudPrecision(avgEffPct, state.catchesTotal));
        if (state.streak >= 2) { setLabelWithIcon(hudStreakBadge, L.streakBadge(state.streak)); hudStreakBadge.classList.remove('hidden'); }
        else hudStreakBadge.classList.add('hidden');
        const nextW = `${Math.max(0, Math.min(100, avgEffPct))}%`;
        if (hudProgressFill.style.width !== nextW) hudProgressFill.style.width = nextW;
      } else {
        const lvlName = L.levelNames[Math.min(state.level - 1, L.levelNames.length - 1)];
        setLabelWithIcon(hudLevelBadge, L.levelLabel(state.level, lvlName));
        setTextIfChanged(hudScoreText, L.scoreProgress(state.score, rules.nextPoints));
        if (state.streak >= 2) { setLabelWithIcon(hudStreakBadge, L.streakBadge(state.streak)); hudStreakBadge.classList.remove('hidden'); }
        else hudStreakBadge.classList.add('hidden');
        const span = Math.max(1, rules.nextPoints - rules.pointsRequired);
        const nextW = `${Math.max(0, Math.min(100, Math.round(((state.score - rules.pointsRequired) / span) * 100)))}%`;
        if (hudProgressFill.style.width !== nextW) hudProgressFill.style.width = nextW;
      }
      const nextRuleCls = (now < state.hudFlashUntil && state.hudFlashText)
        ? `level-rule-line ${state.hudFlashType || 'flash'}`
        : 'level-rule-line';
      if (hudRuleLine.className !== nextRuleCls) hudRuleLine.className = nextRuleCls;
      if (now < state.hudFlashUntil && state.hudFlashText) {
        setTextIfChanged(hudRuleLine, state.hudFlashText);
      } else {
        const respawnNote = state.pendingRespawns.length > 0 ? ` • ${L.respawningBadge}` : '';
        setTextIfChanged(hudRuleLine, `${L.levelRuleSummary(rules)}${respawnNote}`);
      }
    }

    function renderInteractAndNearest(L, geom, nearest, capR, force) {
      const callHomeCls = Boolean(state.callHomeActive);
      setLabelWithIcon(btnCallHome, callHomeCls ? L.callHomeActiveBtn : L.callHomeBtn);
      if (btnCallHome.classList.contains('active') !== callHomeCls) btnCallHome.classList.toggle('active', callHomeCls);
      if (btnCviCallHome) {
        setLabelWithIcon(btnCviCallHome, callHomeCls ? L.callHomeActiveBtn : L.callHomeBtn);
        if (btnCviCallHome.classList.contains('active') !== callHomeCls) btnCviCallHome.classList.toggle('active', callHomeCls);
      }
      if (geom.portalEscortFull) {
        const isExp = state.toneStyle === 'explorer';
        if (btnAnnounce) setLabelWithIcon(btnAnnounce, (isExp && L.explorerPortalAnnounceBtn) ? L.explorerPortalAnnounceBtn : L.portalAnnounceBtn);
        if (btnInteract) {
          const dis = !state.running || !!state.activeRiddle || !!state.activeMovement;
          if (btnInteract.disabled !== dis) btnInteract.disabled = dis;
          const deliverLbl = (isExp && L.explorerPortalDeliverBtn) ? L.explorerPortalDeliverBtn : L.portalDeliverBtn;
          const walkLbl = (isExp && typeof L.explorerPortalInteractWalkBtn === 'function')
            ? L.explorerPortalInteractWalkBtn(distancePhrase(geom.homeDist))
            : L.portalInteractWalkBtn(distancePhrase(geom.homeDist));
          setLabelWithIcon(btnInteract, geom.atPortal ? deliverLbl : walkLbl);
        }
        return;
      }
      if (btnAnnounce) setLabelWithIcon(btnAnnounce, L.announceBtn);
      if (state.mode === 'gps' && !isGpsReady()) {
        const waitTxt = L.modeGpsWaiting || 'Waiting for GPS';
        if (state.showStats || force) setTextIfChanged(statNearest, waitTxt);
        if (!btnInteract.disabled) btnInteract.disabled = true;
        if (btnInteract.hasAttribute('aria-disabled')) btnInteract.removeAttribute('aria-disabled');
        setTextIfChanged(btnInteract, waitTxt);
      } else if (nearest) {
        const rel = relativeAngleDeg(nearest.dx, nearest.dy, state.player.heading);
        const clock = clockFaceFromRelDeg(rel);
        const name = nearest.target.arch.names[state.lang];
        const distStr = state.mode === 'indoor' ? nearest.dist.toFixed(1) : String(Math.round(nearest.dist));
        if (state.showStats || force) {
          setTextIfChanged(statNearest, state.dirStyle === 'simple'
            ? `${distStr}m • ${directionPhrase(rel)}`
            : `${distStr}m • ${L.oclock(clock)}`);
        }
        const nextNativeDisabled = !state.running || !!state.activeRiddle || !!state.activeMovement;
        const outOfReach = nearest.dist > capR;
        if (btnInteract.disabled !== nextNativeDisabled) btnInteract.disabled = nextNativeDisabled;
        if (!nextNativeDisabled && outOfReach) {
          if (btnInteract.getAttribute('aria-disabled') !== 'true') btnInteract.setAttribute('aria-disabled', 'true');
        } else if (btnInteract.hasAttribute('aria-disabled')) {
          btnInteract.removeAttribute('aria-disabled');
        }
        setTextIfChanged(btnInteract, nearest.dist <= capR
          ? (isRiddlesActive() ? L.interactReady(name) : L.interactGreetNoRiddle(name))
          : L.interactFar(state.mode === 'indoor' ? Number(nearest.dist.toFixed(1)) : Math.round(nearest.dist)));
      } else {
        const idleTxt = state.introAwaitingChoice ? (L.introNextHuntReadyStatus || L.introNextHuntBtn) : (state.pendingRespawns.length > 0 ? L.respawningBadge : L.allFoundStat);
        if (state.showStats || force) setTextIfChanged(statNearest, idleTxt);
        if (!btnInteract.disabled) btnInteract.disabled = true;
        setTextIfChanged(btnInteract, state.introAwaitingChoice ? (L.introNextHuntReadyStatus || L.introNextHuntBtn) : (state.pendingRespawns.length > 0 ? L.respawningBadge : L.allFoundBtn));
      }
    }

    function renderCreatureListDom(L, rules, nearest) {
      const idsKey = state.targets.map((tg) => `${tg.id || tg.arch.id}:${state.lang}`).join('|');
      const canReuse = creatureList && creatureList._lastIdsKey === idsKey && creatureList._rowNodes && creatureList._rowNodes.length === state.targets.length;
      if (canReuse) {
        for (let i = 0; i < state.targets.length; i++) {
          const tg = state.targets[i];
          const row = creatureList._rowNodes[i];
          const rawDist = Math.hypot(tg.x - state.player.x, tg.y - state.player.y);
          const dist = state.mode === 'indoor' ? rawDist.toFixed(1) : Math.round(rawDist);
          const cls = 'creature-pill' + (tg.found ? ' found' : nearest && nearest.target === tg ? ' nearest' : '');
          if (row.pill.className !== cls) row.pill.className = cls;
          let badgeClass = tg.found ? 'found' : '';
          let badgeText = tg.found ? L.badgeFound : `${dist}m`;
          let showTimerIcon = false;
          if (!tg.found && state.tutorialStep === 0 && !tg.noTimeout && !rules.calmMode && rules.level >= 2) {
            const rem = Math.ceil((tg.timeLimitSec || 0) - (tg.elapsedSec || 0));
            if (rem <= 0) { badgeClass = 'urgent'; badgeText = `${dist}m • ${L.overtimeBadge}`; }
            else { if (rem <= 6) badgeClass = 'urgent'; else if (rem <= 12) badgeClass = 'warn'; badgeText = `${dist}m • ${rem}s `; showTimerIcon = true; }
          }
          const bCls = `badge ${badgeClass}`;
          if (row.badge.className !== bCls) row.badge.className = bCls;
          const bHtml = showTimerIcon ? `${badgeText}<span aria-hidden="true">⏱</span>` : badgeText;
          if (row.lastBadgeHtml !== bHtml) { row.lastBadgeHtml = bHtml; row.badge.innerHTML = bHtml; lastCreatureListHtml = ''; }
        }
        return;
      }
      const creatureHtml = state.targets.map((tg) => {
        const rawDist = Math.hypot(tg.x - state.player.x, tg.y - state.player.y);
        const dist = state.mode === 'indoor' ? rawDist.toFixed(1) : Math.round(rawDist);
        const cls = 'creature-pill' + (tg.found ? ' found' : nearest && nearest.target === tg ? ' nearest' : '');
        let badgeClass = tg.found ? 'found' : '';
        let badgeText = tg.found ? L.badgeFound : `${dist}m`;
        if (!tg.found && state.tutorialStep === 0 && !tg.noTimeout && !rules.calmMode && rules.level >= 2) {
          const rem = Math.ceil((tg.timeLimitSec || 0) - (tg.elapsedSec || 0));
          if (rem <= 0) { badgeClass = 'urgent'; badgeText = `${dist}m • ${L.overtimeBadge}`; }
          else { if (rem <= 6) badgeClass = 'urgent'; else if (rem <= 12) badgeClass = 'warn'; badgeText = `${dist}m • ${rem}s <span aria-hidden="true">⏱</span>`; }
        }
        return `<div class="${cls}"><span>${tg.arch.names[state.lang]} <span aria-hidden="true">${tg.arch.icon || '●'}</span></span><span class="badge ${badgeClass}">${badgeText}</span></div>`;
      }).join('');
      if (creatureHtml !== lastCreatureListHtml) {
        lastCreatureListHtml = creatureHtml;
        creatureList.innerHTML = creatureHtml;
        const pills = creatureList.children || [];
        const rows = [];
        for (let i = 0; i < pills.length; i++) {
          const pill = pills[i];
          const badge = pill && pill.children && pill.children[1];
          if (pill && badge) rows.push({ pill, badge, lastBadgeHtml: badge.innerHTML || '' });
        }
        if (rows.length === state.targets.length) { creatureList._lastIdsKey = idsKey; creatureList._rowNodes = rows; }
        else { creatureList._lastIdsKey = ''; creatureList._rowNodes = null; }
      }
    }

    function renderUI(nearestOverride, force = true) {
      const L = t();
      const nearest = nearestOverride !== undefined ? nearestOverride : getNearestUnfound();
      const capR = captureRadius();
      const rules = getActiveLevelRules();
      const now = nowPerf();
      const activeR = activePlayRadiusM();

      if ((state.showRadar || state.radarPeekActive) && state.activeTab === 'play' && (force || !state.lastRadarDrawAt || now - state.lastRadarDrawAt >= 100)) {
        state.lastRadarDrawAt = now;
        drawRadar(nearest);
      }
      if (btnAnnounce && btnAnnounce.disabled !== !state.running) btnAnnounce.disabled = !state.running;
      const geom = computeHudGeometry(nearest);
      const urgentChanged = syncHudVisibilityAndButtons(geom, nearest, capR, activeR);
      if (!force && !urgentChanged && now - state.lastUiRenderAt < 280) return;
      state.lastUiRenderAt = now;

      renderCviCardContent(L, geom, nearest, capR, activeR);
      renderPortalAndBoundaryBanners(L, geom);
      if (force) {
        if (typeof syncStartPromptCard === 'function') syncStartPromptCard();
        if (typeof syncIndoorRoomUI === 'function') syncIndoorRoomUI();
        if (typeof syncStrideCalUI === 'function') syncStrideCalUI();
      }
      const rLabel = formatActiveRadiusLabel(L, activeR);
      const goalTag = (state.mode === 'gps' && state.walkGoalCount > 0) ? ` • ${state.walkGoalProgress}/${state.walkGoalCount}` : '';
      setTextIfChanged(modePill, `${formatModeLabel(L)} • ${rLabel} • ${L.diffShort[state.difficulty]} • L${state.level}${goalTag}`);
      setTextIfChanged(radiusVal, `${state.playRadiusM} m`);
      setTextIfChanged($('lblSpreadInfo'), L.spreadInfo(Math.round(getSpreadProtocol(state.playRadiusM, Math.max(2, rules.maxActive)).minCreatureSep)));

      if (state.showHud || force) renderLevelHud(L, rules, now);
      if (state.showStats || force) {
        const h = Math.round(normalizeDeg(state.player.heading));
        setTextIfChanged(statHeading, `${h}° ${cardinalFromDeg(h)}`);
        if (state.tutorialStep > 0) {
          setTextIfChanged($('lblFound'), L.found);
          setTextIfChanged(statFound, `${state.targets.filter((x) => x.found).length} / ${state.targets.length}`);
        } else {
          setTextIfChanged($('lblFound'), L.caughtLabel);
          setTextIfChanged(statFound, `${state.catchesTotal}`);
        }
      }
      renderInteractAndNearest(L, geom, nearest, capR, force);
      if (state.showCreatures || force) renderCreatureListDom(L, rules, nearest);
    }

    function reset() {
      lastIndoorRoomsSig = '';
      lastCollectionSig = '';
      lastRoutesSig = '';
      lastCreatureListHtml = '';
    }

    function dispose() {
      reset();
    }

    return {
      loadSavedIndoorRooms,
      renderIndoorRoomList,
      clearLastIndoorRoomsSig,
      renderCollection,
      openCollection,
      clearLastCollectionSig,
      loadSavedRoutes,
      renderRoutes,
      clearLastRoutesSig,
      renderUI,
      reset,
      dispose
    };
  }

  const api = { createUiHudController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.UiHud = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

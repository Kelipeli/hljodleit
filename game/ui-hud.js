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

  const _SpatialGeo = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('../engine/spatial-geometry.js')
    : (root && root.AudioGameEngine && root.AudioGameEngine.SpatialGeometry);

  function _createLocalRegistry() {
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

  function _resetDynReg(_c, key) {
    if (!_c.dynRegs[key]) _c.dynRegs[key] = _createLocalRegistry();
    _c.dynRegs[key].dispose();
    return _c.dynRegs[key];
  }

  function _clearLastIndoorRoomsSig(_c) { _c.lastIndoorRoomsSig = ''; }

  function _clearLastCollectionSig(_c) { _c.lastCollectionSig = ''; }

  function _clearLastRoutesSig(_c) { _c.lastRoutesSig = ''; }

  function _loadSavedIndoorRooms(_c) { return _c.deps.storage.loadSavedIndoorRooms((n) => _c.deps.t().indoorRoomDefaultName(n)); }

  function _renderIndoorRoomList(_c) {
    if (!_c.deps.indoorRoomList) return;
    const L = _c.deps.t();
    const rooms = _loadSavedIndoorRooms(_c);
    const sig = `${_c.deps.state.lang}|${_c.deps.state.indoorPlayMode}|${_c.deps.state.indoorRoom.name || ''}|${JSON.stringify(rooms.map((r) => [r.id, r.name, r.widthM, r.lengthM]))}`;
    if (sig === _c.lastIndoorRoomsSig) return;
    _c.lastIndoorRoomsSig = sig;
    const reg = _resetDynReg(_c, 'indoorRooms');
    _c.deps.indoorRoomList.innerHTML = '';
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
      reg.on(btnLoad, 'click', () => _c.deps.loadSavedIndoorRoomById(rm.id));
      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'small warn';
      btnDel.textContent = L.deleteRouteBtn;
      btnDel.setAttribute('aria-label', `${L.deleteRouteBtn}: ${rm.name}`);
      reg.on(btnDel, 'click', () => _c.deps.deleteSavedIndoorRoomById(rm.id));
      acts.appendChild(btnLoad);
      acts.appendChild(btnDel);
      row.appendChild(span);
      row.appendChild(acts);
      _c.deps.indoorRoomList.appendChild(row);
    });
  }

  function _updateCollectionHeader(_c, L, sUi, col, storyProg, milestones) {
      const uniqueFound = _c.deps.CREATURES.filter((c) => (col.counts[c.id] || 0) > 0).length;
      const homecomingsTotal = storyProg.totalHomecomings || 0;
      const unlockedSet = new Set(Array.isArray(storyProg.unlockedChapters) ? storyProg.unlockedChapters : []);
      const completedSet = new Set(Array.isArray(storyProg.completedChapters) ? storyProg.completedChapters : []);
      _c.deps.setTextIfChanged(_c.deps.collectionStats, uniqueFound === 0 && L.msgEmptyCollection
        ? L.msgEmptyCollection
        : L.collectionStats(uniqueFound, _c.deps.CREATURES.length, col.total || 0, Math.max(col.portalDelivered || 0, homecomingsTotal)));
      const meadowCreatures = _c.deps.getMeadowCreatures(col, storyProg);
      if (_c.deps.btnFairytaleChorus) {
        _c.deps.btnFairytaleChorus.disabled = meadowCreatures.length === 0;
        const chorusIdleLbl = _c.deps.state.toneStyle === 'explorer' ? L.explorerChorusBtn : L.btnFairytaleChorus;
        _c.deps.setLabelWithIcon(_c.deps.btnFairytaleChorus, _c.deps.state.collectionChorusPlaying ? L.btnStopChorus : chorusIdleLbl);
        _c.deps.setAttrIfChanged(_c.deps.btnFairytaleChorus, 'aria-pressed', _c.deps.state.collectionChorusPlaying ? 'true' : 'false');
      }
      const btnHearIntro = _c.deps.$('btnHearStoryIntro');
      if (btnHearIntro && sUi.btnHearIntro) _c.deps.setTextIfChanged(btnHearIntro, sUi.btnHearIntro);
      const contWrap = _c.deps.$('btnContinueStoryWrap');
      const contBtn = _c.deps.$('btnContinueStory');
      const hasCheckpoint = Boolean(storyProg.checkpoint && storyProg.checkpoint.sceneId);
      if (contWrap) contWrap.classList.toggle('hidden', !hasCheckpoint);
      if (contBtn) {
        const isIntroCp = hasCheckpoint && storyProg.checkpoint.sceneId === 'intro';
        const contLabel = isIntroCp ? sUi.btnContinueIntro : sUi.btnContinueStory;
        if (contLabel) _c.deps.setTextIfChanged(contBtn, contLabel);
      }
      const teaserWrap = _c.deps.$('btnStoryTeaserWrap');
      const teaserBtn = _c.deps.$('btnStoryTeaser');
      if (teaserWrap) teaserWrap.classList.toggle('hidden', !completedSet.has('ch1'));
      if (teaserBtn && sUi.btnCh2Teaser) _c.deps.setTextIfChanged(teaserBtn, sUi.btnCh2Teaser);
      const needByChapter = {};
      milestones.forEach((m) => { needByChapter[m.id] = m.need; });
      return { homecomingsTotal, unlockedSet, completedSet, hasCheckpoint, meadowCreatures, needByChapter };
    }

  function _resolveStorybookCardDisplay(_c, L, sUi, ch, ctx) {
    const lang = _c.deps.state.lang;
    const scenes = _c.deps.StoryBank && _c.deps.StoryBank.scenes;
    const interactiveScene = (scenes && scenes[ch.id]) ? scenes[ch.id] : null;
    const isInteractive = Boolean(interactiveScene);
    const needCount = Number.isFinite(ctx.needByChapter[ch.id]) ? ctx.needByChapter[ch.id] : ch.need;
    const unlocked = ctx.homecomingsTotal >= needCount || ctx.unlockedSet.has(ch.id);
    const displayTitle = (isInteractive && interactiveScene.titles && interactiveScene.titles[lang]) || ch.title[lang];
    let displayDesc;
    if (!unlocked) {
      displayDesc = L.chapterLocked(needCount);
    } else if (!isInteractive) {
      displayDesc = ch.text[lang];
    } else if (ctx.completedSet.has(ch.id)) {
      displayDesc = sUi.btnListenAgain;
    } else {
      const customDesc = interactiveScene.descriptions && interactiveScene.descriptions[lang];
      displayDesc = customDesc || (ch.id === 'ch1' ? sUi.ch1TeaserDesc : ch.text[lang]);
    }
    return { isInteractive, unlocked, displayTitle, displayDesc };
  }

  function _playStorybookChapter(_c, ch, isInteractive) {
    _c.deps.stopFairytaleChorus();
    if (isInteractive) {
      _c.deps.openStoryScene(ch.id, { returnTab: 'collection' });
      return;
    }
    _c.deps.initAudio();
    return _c.deps.ensureAudioRunning().then(() => {
      if (!_c.deps.state.collectionOpen) return;
      const chapterText = ch.text[_c.deps.state.lang];
      _c.deps.stopAllVoice();
      _c.deps.announceSR(chapterText);
      _c.deps.state.collectionPreviewPlaying = true;
      _c.deps.playPiperClip('story', ch.id, chapterText, () => { _c.deps.state.collectionPreviewPlaying = false; }, false);
    });
  }

  function _renderStorybookCard(_c, reg, L, sUi, ch, ctx) {
    const info = _resolveStorybookCardDisplay(_c, L, sUi, ch, ctx);
    const card = document.createElement('div');
    card.className = 'story-chapter' + (info.unlocked ? ' unlocked' : '');
    const badgeHtml = info.unlocked ? '<span aria-hidden="true">✨</span>' : '<span aria-hidden="true">🔒</span>';
    card.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
        <strong>${info.displayTitle}</strong>
        <span class="badge ${info.unlocked ? 'found' : ''}">${badgeHtml}</span>
      </div>
      <div style="font-size:0.88rem; color:${info.unlocked ? '#e2e8f0' : 'var(--muted)'};">${info.displayDesc}</div>
    `;
    if (info.unlocked) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'small';
      btn.setAttribute('data-chapter-id', ch.id);
      const btnLbl = info.isInteractive ? sUi.btnPlay : L.readChapterBtn;
      _c.deps.setLabelWithIcon(btn, btnLbl);
      btn.setAttribute('aria-label', `${_c.deps.stripTrailingIcon(btnLbl)}: ${info.displayTitle}`);
      reg.on(btn, 'click', () => _playStorybookChapter(_c, ch, info.isInteractive));
      card.appendChild(btn);
    }
    _c.deps.storybookGrid.appendChild(card);
  }

  function _renderStorybookCards(_c, L, sUi, ctx) {
      if (!_c.deps.storybookGrid) return;
      const reg = _resetDynReg(_c, 'storybook');
      _c.deps.storybookGrid.innerHTML = '';
      _c.deps.STORYBOOK_CHAPTERS.forEach((ch) => {
        _renderStorybookCard(_c, reg, L, sUi, ch, ctx);
      });
    }

  function _renderCreatureCollectionCards(_c, L, col) {
      const reg = _resetDynReg(_c, 'collection');
      _c.deps.collectionGrid.innerHTML = '';
      _c.deps.CREATURES.forEach((c) => {
        const count = col.counts[c.id] || 0;
        const unlocked = count > 0;
        const item = document.createElement('div');
        item.className = 'collection-item' + (unlocked ? ' unlocked' : '');
        const badgeHtml = unlocked ? `×${count}` : '<span aria-hidden="true">🔒</span>';
        item.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <strong>${c.names[_c.deps.state.lang]} <span aria-hidden="true" style="color:${c.color}">${c.icon || '●'}</span></strong>
            <span class="badge ${unlocked ? 'found' : ''}">${badgeHtml}</span>
          </div>
          <div style="font-size:0.86rem; color:var(--muted);">${unlocked ? _c.deps.getCreatureFact(c, _c.deps.state.lang) : L.collectionLocked}</div>
        `;
        if (unlocked) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'small';
          _c.deps.setLabelWithIcon(btn, L.playSoundBtn);
          btn.setAttribute('aria-label', `${_c.deps.stripTrailingIcon(L.playSoundBtn)}: ${c.names[_c.deps.state.lang]}`);
          reg.on(btn, 'click', async () => {
            _c.deps.stopFairytaleChorus();
            _c.deps.initAudio();
            await _c.deps.loadEmbeddedSfx();
            if (!_c.deps.state.collectionOpen) return;
            const buf = _c.deps.getCreatureSfxBuffer(c);
            const audioCtx = _c.deps.getAudioCtx();
            if (buf && audioCtx) {
              const src = audioCtx.createBufferSource();
              src.buffer = buf;
              src.connect(_c.deps.getSfxBus() || _c.deps.getMasterGain());
              src.start();
            }
            const factText = _c.deps.getCreatureFact(c, _c.deps.state.lang);
            _c.deps.announceSR(factText);
            const delayMs = buf ? 900 : 0;
            if (_c.deps.state.collectionPreviewTimerId) _c.deps.clearSchedTimeout(_c.deps.state.collectionPreviewTimerId);
            _c.deps.state.collectionPreviewTimerId = _c.deps.schedTimeout(() => {
              _c.deps.state.collectionPreviewTimerId = null;
              if (_c.deps.state.collectionOpen) {
                _c.deps.state.collectionPreviewPlaying = true;
                _c.deps.playPiperClip(c.id, 'fact', factText, () => { _c.deps.state.collectionPreviewPlaying = false; });
              }
            }, delayMs);
          });
          item.appendChild(btn);
        }
        _c.deps.collectionGrid.appendChild(item);
      });
    }

  function _renderCollection(_c) {
      const L = _c.deps.t();
      const sUi = L.storyUi || {};
      const col = _c.deps.loadCollection();
      const storyProg = _c.deps.storage.loadStoryProgress(_c.deps.state.ageProfile);
      const milestones = _c.deps.storage.getStoryMilestones(_c.deps.state.ageProfile);
      const ctx = _updateCollectionHeader(_c, L, sUi, col, storyProg, milestones);
      const sig = `${_c.deps.state.lang}|${_c.deps.state.ageProfile}|${col.total || 0}|${col.portalDelivered || 0}|${ctx.homecomingsTotal}|${ctx.meadowCreatures.length}|${Array.from(ctx.unlockedSet).join(',')}|${Array.from(ctx.completedSet).join(',')}|${ctx.hasCheckpoint ? storyProg.checkpoint.sceneId : ''}|${_c.deps.CREATURES.map((c) => `${c.id}:${col.counts[c.id] || 0}`).join(',')}`;
      if (sig === _c.lastCollectionSig) return;
      _c.lastCollectionSig = sig;
      _renderStorybookCards(_c, L, sUi, ctx);
      _renderCreatureCollectionCards(_c, L, col);
    }

  function _openCollection(_c) {
      _c.deps.switchTab('collection');
    }

  function _loadSavedRoutes(_c) { return _c.deps.storage.loadSavedRoutes(); }

  function _isRouteCompatible(_c, rt, isIndoor) {
    if (isIndoor && rt.mode === 'gps') return false;
    if (isIndoor && Number(rt.radius) > 20) return false;
    if (!Array.isArray(rt.targets) || rt.targets.length === 0) return false;
    const curRadius = _c.deps.activePlayRadiusM();
    const roomActive = isIndoor && _c.deps.isIndoorRoomActive();
    return !rt.targets.some((pt) => {
      if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return true;
      if (roomActive) {
        return Math.abs(pt.x) > _c.deps.state.indoorRoom.halfW * 0.90 + 1e-6 || Math.abs(pt.y) > _c.deps.state.indoorRoom.halfL * 0.90 + 1e-6;
      }
      if (isIndoor) {
        return Math.hypot(pt.x, pt.y) > Math.max(0.25, (_c.deps.state.indoorRadiusM || curRadius) * 0.90) + 1e-6;
      }
      return false;
    });
  }

  function _applyRouteSafeSpots(_c, rt, L) {
    if (!Array.isArray(rt.safeSpots)) return;
    _c.deps.state.safeSpots = rt.safeSpots
      .filter((sp) => sp && typeof sp.x === 'number' && Number.isFinite(sp.x) && typeof sp.y === 'number' && Number.isFinite(sp.y))
      .map((sp, spIdx) => ({
        id: sp.id || `sp-${spIdx}`,
        name: String(sp.name || L.safeSpotDefaultName(spIdx + 1)),
        x: sp.x,
        y: sp.y,
        radius: Math.min(25, Math.max(0.5, Number(sp.radius) || 2.5))
      }));
    if (typeof _c.deps.renderSafeSpots === 'function') _c.deps.renderSafeSpots();
    _c.deps.savePrefs();
  }

  function _applyRouteOsmData(_c, srcOsm) {
    const osm = _c.deps.state.osm;
    osm.active = Boolean(srcOsm.active);
    if (srcOsm.mode && ['parks_paths', 'paths_only', 'off'].includes(srcOsm.mode)) osm.mode = srcOsm.mode;
    if (Array.isArray(srcOsm.parks)) osm.parks = srcOsm.parks;
    if (Array.isArray(srcOsm.paths)) {
      osm.paths = srcOsm.paths;
      osm.sampledPaths = (_c.deps.Geo || _SpatialGeo).sampleOsmPaths({ active: true, paths: osm.paths }, 4.0);
    }
    if (Array.isArray(srcOsm.hazards)) osm.hazards = srcOsm.hazards;
    if (Array.isArray(srcOsm.streetLines)) osm.streetLines = srcOsm.streetLines;
    if (Array.isArray(srcOsm.majorStreetLines)) osm.majorStreetLines = srcOsm.majorStreetLines;
    if (Array.isArray(srcOsm.barrierLines)) osm.barrierLines = srcOsm.barrierLines;
    if (Array.isArray(srcOsm.stairPaths)) osm.stairPaths = srcOsm.stairPaths;
    if (srcOsm.counts && typeof srcOsm.counts === 'object') {
      osm.counts = {
        parks: Number(srcOsm.counts.parks) || 0,
        paths: Number(srcOsm.counts.paths) || 0,
        hazards: Number(srcOsm.counts.hazards) || 0,
        stairs: Number(srcOsm.counts.stairs) || 0
      };
    }
    if (srcOsm.origin && Number.isFinite(srcOsm.origin.lat) && Number.isFinite(srcOsm.origin.lon)) {
      osm.origin = { lat: srcOsm.origin.lat, lon: srcOsm.origin.lon };
    }
    if (typeof srcOsm.statusKey === 'string') osm.statusKey = srcOsm.statusKey;
    if (Array.isArray(srcOsm.statusArgs)) osm.statusArgs = srcOsm.statusArgs;
    if (typeof srcOsm.preset === 'string') osm.preset = srcOsm.preset;
    if (typeof srcOsm.isOfflinePack === 'boolean') osm.isOfflinePack = srcOsm.isOfflinePack;
    if (typeof _c.deps.updateOsmStatusUI === 'function') _c.deps.updateOsmStatusUI();
  }

  function _loadSavedRoute(_c, rt, L) {
    const isIndoor = _c.deps.state.mode === 'indoor';
    if (!_isRouteCompatible(_c, rt, isIndoor)) {
      _c.deps.speakSystem(L.msgRouteIncompatible, true);
      return;
    }
    _c.deps.clearTargets();
    _c.deps.dismissLevelBanner();
    if (!isIndoor) {
      _c.deps.state.playRadiusM = Math.min(250, Math.max(12, Math.round(rt.radius || _c.deps.state.playRadiusM)));
      _c.deps.radiusSlider.value = String(_c.deps.state.playRadiusM);
      _c.deps.syncSliderAria();
      _c.deps.state.parkCenter = { x: _c.deps.state.player.x, y: _c.deps.state.player.y };
      _applyRouteSafeSpots(_c, rt, L);
    }
    if (rt.osm && rt.osm.active) _applyRouteOsmData(_c, rt.osm);
    rt.targets.forEach((pt, i) => {
      const arch = _c.deps.CREATURES.find((c) => c.id === pt.id) || _c.deps.CREATURES[i % _c.deps.CREATURES.length];
      _c.deps.state.targets.push(_c.deps.createTarget(arch, _c.deps.state.parkCenter.x + pt.x, _c.deps.state.parkCenter.y + pt.y, _c.deps.getActiveLevelRules(), {
        uid: `route-${_c.deps.nowEpoch()}-${i}`
      }));
    });
    _c.deps.resetRoundStats();
    _renderUI(_c);
    _c.deps.speakSystem(L.routeLoaded(rt.name));
    _c.deps.closeSettings();
  }

  function _deleteSavedRoute(_c, btnDel, idx, L) {
    const hadFocus = document.activeElement === btnDel;
    const list = _loadSavedRoutes(_c);
    const removed = list.splice(idx, 1)[0];
    _c.deps.storage.saveRoutesList(list, 8);
    _renderRoutes(_c);
    if (hadFocus) {
      const remainingDel = _c.deps.routeList ? _c.deps.routeList.querySelectorAll('button.small') : [];
      if (remainingDel.length > 0) _c.deps.focusSafely(remainingDel[Math.min(idx * 2, remainingDel.length - 1)]);
      else if (_c.deps.btnSaveRoute) _c.deps.focusSafely(_c.deps.btnSaveRoute);
    }
    if (removed) {
      const delMsg = `${L.deleteRouteBtn}: ${removed.name}`;
      _c.deps.addLog(delMsg);
      _c.deps.speakSystem(delMsg, true);
    }
  }

  function _renderRoutes(_c) {
    const L = _c.deps.t();
    const routes = _loadSavedRoutes(_c);
    const sig = `${_c.deps.state.lang}|${JSON.stringify(routes.map((r) => [r.name, r.radius, r.targets.map((pt) => [pt.id, pt.x, pt.y])]))}`;
    if (sig === _c.lastRoutesSig) return;
    _c.lastRoutesSig = sig;
    const reg = _resetDynReg(_c, 'routes');
    _c.deps.routeList.innerHTML = '';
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
      reg.on(btnLoad, 'click', () => _loadSavedRoute(_c, rt, L));
      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'small';
      btnDel.textContent = L.deleteRouteBtn;
      btnDel.setAttribute('aria-label', `${L.deleteRouteBtn}: ${rt.name}`);
      reg.on(btnDel, 'click', () => _deleteSavedRoute(_c, btnDel, idx, L));
      actions.appendChild(btnLoad);
      actions.appendChild(btnDel);
      row.appendChild(actions);
      _c.deps.routeList.appendChild(row);
    });
  }

  function _formatModeLabel(_c, L) {
    if (_c.deps.state.mode === 'gps') {
      if (!_c.deps.isGpsReady()) {
        return `${L.modeGps} (${L.modeGpsWaiting || 'Waiting for GPS'})`;
      }
      return (_c.deps.state.gpsAccuracy !== null && Number.isFinite(_c.deps.state.gpsAccuracy))
        ? `${L.modeGps} (±${Math.round(_c.deps.state.gpsAccuracy)}m)`
        : L.modeGps;
    }
    if (_c.deps.state.mode === 'indoor') {
      return _c.deps.stripTrailingIcon(L.modeIndoor);
    }
    return L.modeSim;
  }

  function _computeHudGeometry(_c, nearest) {
      const portalActive = _c.deps.isHomePortalActive();
      const carriedCount = _c.deps.state.carriedCreatures.length;
      const portalCap = _c.deps.getPortalCarryCapacity();
      const portalEscortFull = portalActive && carriedCount >= portalCap;
      const portalProximityRequired = _c.deps.state.ageProfile !== 'under6';
      const homeDx = _c.deps.state.parkCenter.x - _c.deps.state.player.x;
      const homeDy = _c.deps.state.parkCenter.y - _c.deps.state.player.y;
      const homeDist = Math.hypot(homeDx, homeDy);
      const atPortal = homeDist <= _c.deps.portalRadiusM();
      const canDeliverNow = !portalProximityRequired || atPortal;
      const partialBagPortalFallback = portalActive && carriedCount > 0 && !portalEscortFull && !nearest;
      const showCviCard = !!_c.deps.state.cviFocus && _c.deps.state.running && _c.deps.state.activeTab === 'play' && !_c.deps.state.quickDrawerOpen && !_c.deps.state.activeRiddle && !_c.deps.state.activeMovement;
      const showPortalBanner = !showCviCard && portalActive && carriedCount > 0 && !_c.deps.state.activeRiddle && !_c.deps.state.activeMovement;
      const showIndoorBoundaryBanner = !showCviCard && _c.deps.state.mode === 'indoor' && _c.deps.state.running && _c.deps.state.tutorialStep === 0 && !_c.deps.state.activeRiddle && !_c.deps.state.activeMovement && _c.deps.isPlayerOutsideIndoorBounds();
      return { portalActive, carriedCount, portalCap, portalEscortFull, portalProximityRequired, canDeliverNow, partialBagPortalFallback, homeDx, homeDy, homeDist, atPortal, showCviCard, showPortalBanner, showIndoorBoundaryBanner };
    }

  function _setAriaDisabled(btn, ariaDis) {
    if (!btn) return;
    if (ariaDis === 'true') {
      if (btn.getAttribute('aria-disabled') !== 'true') btn.setAttribute('aria-disabled', 'true');
    } else if (btn.hasAttribute('aria-disabled')) {
      btn.removeAttribute('aria-disabled');
    }
  }

  function _syncInteractButtonState(_c, geom, nearest, capR) {
    const blocked = !_c.deps.state.running || !!_c.deps.state.activeRiddle || !!_c.deps.state.activeMovement;
    const isPortalAct = geom.portalEscortFull || geom.partialBagPortalFallback;
    const nativeDisabled = isPortalAct ? blocked : (!nearest || blocked);
    const unavailable = isPortalAct ? (blocked || !geom.canDeliverNow) : (!nearest || nearest.dist > capR || blocked);
    const ariaDisabled = (!nativeDisabled && unavailable) ? 'true' : 'false';
    const btn = _c.deps.btnInteract;
    const changed = Boolean(btn && (btn.disabled !== nativeDisabled || (btn.getAttribute('aria-disabled') || 'false') !== ariaDisabled));
    if (btn && changed) {
      btn.disabled = nativeDisabled;
      _setAriaDisabled(btn, ariaDisabled);
    }
    return { nativeDisabled, ariaDisabled, changed };
  }

  function _syncCviCardVisibility(_c, showCviCard) {
    const card = _c.deps.cviFocusCard;
    const changed = Boolean(card && card.classList.contains('hidden') === showCviCard);
    if (changed) {
      const hadCviFocus = !showCviCard && _c.deps.isFocusInside(card);
      const hadMainFocus = showCviCard && _c.deps.isFocusInside(_c.deps.mainPlayCard);
      card.classList.toggle('hidden', !showCviCard);
      if (_c.deps.mainPlayCard) _c.deps.mainPlayCard.classList.toggle('hidden', showCviCard);
      if (typeof _c.deps.applyDisplayVisibility === 'function') _c.deps.applyDisplayVisibility();
      if (hadCviFocus || hadMainFocus) _c.deps.restorePlayFocus();
    } else if (_c.deps.mainPlayCard && _c.deps.mainPlayCard.classList.contains('hidden') !== showCviCard) {
      _c.deps.mainPlayCard.classList.toggle('hidden', showCviCard);
    }
    return changed;
  }

  function _syncHudVisibilityAndButtons(_c, geom, nearest, capR, activeR) {
      const { portalEscortFull, showCviCard, showPortalBanner, showIndoorBoundaryBanner } = geom;
      const portalBannerVisChanged = Boolean(_c.deps.portalBanner && _c.deps.portalBanner.classList.contains('hidden') === showPortalBanner);
      if (portalBannerVisChanged) _c.deps.portalBanner.classList.toggle('hidden', !showPortalBanner);

      const boundaryBannerVisChanged = Boolean(_c.deps.indoorBoundaryBanner && _c.deps.indoorBoundaryBanner.classList.contains('hidden') === showIndoorBoundaryBanner);
      if (boundaryBannerVisChanged) {
        const hadBoundaryFocus = !showIndoorBoundaryBanner && _c.deps.isFocusInside(_c.deps.indoorBoundaryBanner);
        _c.deps.indoorBoundaryBanner.classList.toggle('hidden', !showIndoorBoundaryBanner);
        if (hadBoundaryFocus) _c.deps.restorePlayFocus();
      }

      const interact = _syncInteractButtonState(_c, geom, nearest, capR);
      const cviVisChanged = _syncCviCardVisibility(_c, showCviCard);

      if (_c.deps.betaBannerWrap) {
        const hideBeta = Boolean(_c.deps.state.running);
        if (_c.deps.betaBannerWrap.classList.contains('hidden') !== hideBeta) {
          if (hideBeta && _c.deps.betaReportBanner) _c.deps.betaReportBanner.open = false;
          _c.deps.betaBannerWrap.classList.toggle('hidden', hideBeta);
        }
      }
      if (showCviCard) {
        if (_c.deps.btnCviHint && _c.deps.btnCviHint.disabled !== !_c.deps.state.running) _c.deps.btnCviHint.disabled = !_c.deps.state.running;
        if (_c.deps.btnCviAction) {
          if (_c.deps.btnCviAction.disabled !== interact.nativeDisabled) _c.deps.btnCviAction.disabled = interact.nativeDisabled;
          _setAriaDisabled(_c.deps.btnCviAction, interact.ariaDisabled);
        }
      }
      _syncBeckonButtonState(_c, nearest, capR, activeR, portalEscortFull);
      return interact.changed || portalBannerVisChanged || boundaryBannerVisChanged || cviVisChanged;
    }

  function _syncBeckonButtonState(_c, nearest, capR, activeR, portalEscortFull) {
      if (!_c.deps.btnBeckon) return;
      const beckonMaxR = (_c.deps.state.mode === 'indoor' && _c.deps.isIndoorRoomActive())
        ? Math.max(3.5, Math.hypot(_c.deps.state.indoorRoom.widthM, _c.deps.state.indoorRoom.lengthM))
        : Math.max(3.5, activeR * 1.9);
      const beckonBlockedCommon = !nearest || !_c.deps.state.running || Boolean(_c.deps.state.callHomeActive) || _c.deps.isAudioRecoveryBlocking() || _c.deps.state.introAwaitingChoice || (_c.deps.state.mode === 'gps' && !_c.deps.isGpsReady()) || (_c.deps.state.mode === 'indoor' && _c.deps.isPositionConfirmationRequired()) || nearest.dist > beckonMaxR || !!_c.deps.state.activeRiddle || !!_c.deps.state.activeMovement || portalEscortFull;
      const beckonSoftDisabled = !beckonBlockedCommon && nearest.dist <= capR;
      if (_c.deps.btnBeckon.disabled !== beckonBlockedCommon) _c.deps.btnBeckon.disabled = beckonBlockedCommon;
      if (beckonSoftDisabled) {
        if (_c.deps.btnBeckon.getAttribute('aria-disabled') !== 'true') _c.deps.btnBeckon.setAttribute('aria-disabled', 'true');
      } else if (_c.deps.btnBeckon.hasAttribute('aria-disabled')) {
        _c.deps.btnBeckon.removeAttribute('aria-disabled');
      }
    }

  function _renderCviCardContent(_c, L, geom, nearest, capR, activeR) {
      if (!geom.showCviCard) return;
      const isExp = _c.deps.state.toneStyle === 'explorer';
      if (_c.deps.btnCviHint) _c.deps.setTextIfChanged(_c.deps.btnCviHint, _c.deps.stripTrailingIcon(L.announceBtn));
      if (_c.deps.btnCviAction) {
        const actLbl = geom.portalEscortFull
          ? _c.deps.stripTrailingIcon(isExp ? L.explorerPortalDeliverBtn : L.portalDeliverBtn)
          : (nearest
            ? _c.deps.stripTrailingIcon(nearest.dist <= capR ? L.interactReady(nearest.target.arch.names[_c.deps.state.lang]) : L.interactFar(Math.round(nearest.dist)))
            : _c.deps.stripTrailingIcon(L.allFoundBtn));
        _c.deps.setTextIfChanged(_c.deps.btnCviAction, actLbl);
      }
      const cviColor = geom.portalEscortFull ? '#fde047' : (nearest ? (nearest.target.arch.color || '#fde047') : '#fde047');
      const cviIcon = geom.portalEscortFull ? '✦' : (nearest ? (nearest.target.arch.icon || '●') : '✦');
      const proxDist = geom.portalEscortFull ? geom.homeDist : (nearest ? nearest.dist : activeR);
      const proxScale = Math.min(1.22, Math.max(0.84, 1.22 - 0.38 * Math.min(1, proxDist / Math.max(2, activeR))));
      if (_c.deps.cviFocusGlyph) {
        _c.deps.setTextIfChanged(_c.deps.cviFocusGlyph, cviIcon);
        if (_c.deps.cviFocusGlyph.style.color !== cviColor) _c.deps.cviFocusGlyph.style.color = cviColor;
      }
      if (_c.deps.cviFocusRing) {
        if (_c.deps.cviFocusRing.style.borderColor !== cviColor) _c.deps.cviFocusRing.style.borderColor = cviColor;
        const nextTf = `scale(${proxScale.toFixed(2)})`;
        if (_c.deps.cviFocusRing.style.transform !== nextTf) _c.deps.cviFocusRing.style.transform = nextTf;
      }
    }

  function _renderPortalAndBoundaryBanners(_c, L, geom) {
      if (_c.deps.portalBanner && geom.showPortalBanner) {
        const isExp = _c.deps.state.toneStyle === 'explorer';
        const carriedNames = _c.deps.state.carriedCreatures.map((c) => {
          const a = _c.deps.CREATURES.find((x) => x.id === c.id);
          return a ? a.names[_c.deps.state.lang] : c.id;
        }).join(', ');
        const homeRel = (_c.deps.relativeAngleDeg || (_SpatialGeo && _SpatialGeo.relativeAngleDeg))(geom.homeDx, geom.homeDy, _c.deps.state.player.heading);
        _c.deps.setLabelWithIcon(_c.deps.portalBannerTitle, isExp ? L.explorerPortalBannerTitle(geom.carriedCount, geom.portalCap) : L.portalBannerTitle(geom.carriedCount, geom.portalCap));
        const portalSub = (isExp && typeof L.explorerPortalBannerSub === 'function')
          ? L.explorerPortalBannerSub(carriedNames, _c.deps.distancePhrase(geom.homeDist), _c.deps.directionPhrase(homeRel))
          : L.portalBannerSub(carriedNames, _c.deps.distancePhrase(geom.homeDist), _c.deps.directionPhrase(homeRel));
        _c.deps.setTextIfChanged(_c.deps.portalBannerSub, portalSub);
        if (_c.deps.btnDeliverPortal) {
          _c.deps.setLabelWithIcon(_c.deps.btnDeliverPortal, isExp ? L.explorerPortalDeliverBtn : (L.portalBannerDeliverBtn || L.portalDeliverBtn));
          const deliverAriaDis = (!_c.deps.state.running || !!_c.deps.state.activeRiddle || !!_c.deps.state.activeMovement || !geom.canDeliverNow) ? 'true' : 'false';
          _setAriaDisabled(_c.deps.btnDeliverPortal, deliverAriaDis);
        }
      }
      if (_c.deps.indoorBoundaryBanner && geom.showIndoorBoundaryBanner) {
        const homeRel = (_c.deps.relativeAngleDeg || (_SpatialGeo && _SpatialGeo.relativeAngleDeg))(geom.homeDx, geom.homeDy, _c.deps.state.player.heading);
        if (_c.deps.indoorBoundaryTitle && L.indoorBoundaryTitle) _c.deps.setTextIfChanged(_c.deps.indoorBoundaryTitle, L.indoorBoundaryTitle);
        if (_c.deps.indoorBoundarySub && L.indoorBoundarySub) _c.deps.setTextIfChanged(_c.deps.indoorBoundarySub, L.indoorBoundarySub(_c.deps.directionPhrase(homeRel)));
        if (_c.deps.btnResetCenterNow && L.resetCenterNowBtn) _c.deps.setTextIfChanged(_c.deps.btnResetCenterNow, L.resetCenterNowBtn);
      }
    }

  function _formatActiveRadiusLabel(_c, L, activeR) {
      if (_c.deps.state.mode === 'indoor') {
        return _c.deps.isIndoorRoomActive()
          ? L.indoorRoomModePill(_c.deps.state.indoorRoom.widthM.toFixed(1), _c.deps.state.indoorRoom.lengthM.toFixed(1))
          : `${activeR.toFixed(1)} m`;
      }
      const sp = _c.deps.getOutdoorSpawnRange();
      const spTxt = sp.exact ? `${sp.minM} m` : `${sp.minM}–${sp.maxM} m`;
      if (_c.deps.state.outdoorAreaMode === 'linear') {
        return _c.deps.hasActiveLinearRoute()
          ? `${_c.deps.state.linearRoute.activeRoute.name} (${_c.deps.state.linearRoute.activeRoute.lengthM} m)`
          : `${L.optOutdoorLinear.split(' ')[0]} ${spTxt}`;
      }
      if (_c.deps.state.outdoorAreaMode === 'custom' && _c.deps.hasActiveCustomZone()) {
        const m = _c.deps.state.customZone.metrics || _c.deps.state.customZone.activeZone;
        return `${_c.deps.state.customZone.activeZone.name} ${m.widthM}×${m.heightM} m`;
      }
      if (_c.deps.state.outdoorAreaMode === 'area') return `${L.optOutdoorArea.split(' ')[0]} ${spTxt}`;
      return `${Math.round(activeR)} m (${spTxt})`;
    }

  function _renderLevelHud(_c, L, rules, now) {
      if (_c.deps.state.ageProfile === 'under6') {
        const crowns = Math.floor((_c.deps.state.starTokens || 0) / 3);
        const inCrown = (_c.deps.state.starTokens || 0) % 3;
        _c.deps.setTextIfChanged(_c.deps.hudLevelBadge, L.starCrownBadge(crowns));
        _c.deps.setTextIfChanged(_c.deps.hudScoreText, L.starTokenLabel(inCrown, crowns));
        _c.deps.hudStreakBadge.classList.add('hidden');
        const nextW = `${Math.round((inCrown / 3) * 100)}%`;
        if (_c.deps.hudProgressFill.style.width !== nextW) _c.deps.hudProgressFill.style.width = nextW;
      } else if (_c.deps.state.ageProfile === 'adult') {
        const avgEffPct = _c.deps.state.om.efficiencies.length
          ? Math.round((_c.deps.state.om.efficiencies.reduce((a, b) => a + b, 0) / _c.deps.state.om.efficiencies.length) * 100)
          : 100;
        const lvlName = L.levelNames[Math.min(_c.deps.state.level - 1, L.levelNames.length - 1)];
        _c.deps.setLabelWithIcon(_c.deps.hudLevelBadge, L.levelLabel(_c.deps.state.level, lvlName));
        _c.deps.setTextIfChanged(_c.deps.hudScoreText, L.adultHudPrecision(avgEffPct, _c.deps.state.catchesTotal));
        if (_c.deps.state.streak >= 2) { _c.deps.setLabelWithIcon(_c.deps.hudStreakBadge, L.streakBadge(_c.deps.state.streak)); _c.deps.hudStreakBadge.classList.remove('hidden'); }
        else _c.deps.hudStreakBadge.classList.add('hidden');
        const nextW = `${Math.max(0, Math.min(100, avgEffPct))}%`;
        if (_c.deps.hudProgressFill.style.width !== nextW) _c.deps.hudProgressFill.style.width = nextW;
      } else {
        const lvlName = L.levelNames[Math.min(_c.deps.state.level - 1, L.levelNames.length - 1)];
        _c.deps.setLabelWithIcon(_c.deps.hudLevelBadge, L.levelLabel(_c.deps.state.level, lvlName));
        _c.deps.setTextIfChanged(_c.deps.hudScoreText, L.scoreProgress(_c.deps.state.score, rules.nextPoints));
        if (_c.deps.state.streak >= 2) { _c.deps.setLabelWithIcon(_c.deps.hudStreakBadge, L.streakBadge(_c.deps.state.streak)); _c.deps.hudStreakBadge.classList.remove('hidden'); }
        else _c.deps.hudStreakBadge.classList.add('hidden');
        const span = Math.max(1, rules.nextPoints - rules.pointsRequired);
        const nextW = `${Math.max(0, Math.min(100, Math.round(((_c.deps.state.score - rules.pointsRequired) / span) * 100)))}%`;
        if (_c.deps.hudProgressFill.style.width !== nextW) _c.deps.hudProgressFill.style.width = nextW;
      }
      const nextRuleCls = (now < _c.deps.state.hudFlashUntil && _c.deps.state.hudFlashText)
        ? `level-rule-line ${_c.deps.state.hudFlashType || 'flash'}`
        : 'level-rule-line';
      if (_c.deps.hudRuleLine.className !== nextRuleCls) _c.deps.hudRuleLine.className = nextRuleCls;
      if (now < _c.deps.state.hudFlashUntil && _c.deps.state.hudFlashText) {
        _c.deps.setTextIfChanged(_c.deps.hudRuleLine, _c.deps.state.hudFlashText);
      } else {
        const respawnNote = _c.deps.state.pendingRespawns.length > 0 ? ` • ${L.respawningBadge}` : '';
        _c.deps.setTextIfChanged(_c.deps.hudRuleLine, `${L.levelRuleSummary(rules)}${respawnNote}`);
      }
    }

  function _syncCallHomeButtons(_c, L) {
    const active = Boolean(_c.deps.state.callHomeActive);
    const label = active ? L.callHomeActiveBtn : L.callHomeBtn;
    const pressedStr = active ? 'true' : 'false';
    const setAria = (el) => {
      if (!el) return;
      if (typeof _c.deps.setAttrIfChanged === 'function') _c.deps.setAttrIfChanged(el, 'aria-pressed', pressedStr);
      else if (typeof el.setAttribute === 'function') el.setAttribute('aria-pressed', pressedStr);
    };
    _c.deps.setLabelWithIcon(_c.deps.btnCallHome, label);
    setAria(_c.deps.btnCallHome);
    if (_c.deps.btnCallHome.classList.contains('active') !== active) _c.deps.btnCallHome.classList.toggle('active', active);
    if (_c.deps.btnCviCallHome) {
      _c.deps.setLabelWithIcon(_c.deps.btnCviCallHome, label);
      setAria(_c.deps.btnCviCallHome);
      if (_c.deps.btnCviCallHome.classList.contains('active') !== active) _c.deps.btnCviCallHome.classList.toggle('active', active);
    }
  }

  function _renderPortalEscortControls(_c, L, geom) {
    const isExp = _c.deps.state.toneStyle === 'explorer';
    if (_c.deps.btnAnnounce) {
      _c.deps.setLabelWithIcon(_c.deps.btnAnnounce, (isExp && L.explorerPortalAnnounceBtn) ? L.explorerPortalAnnounceBtn : L.portalAnnounceBtn);
    }
    const btn = _c.deps.btnInteract;
    if (!btn) return;
    const dis = !_c.deps.state.running || !!_c.deps.state.activeRiddle || !!_c.deps.state.activeMovement;
    if (btn.disabled !== dis) btn.disabled = dis;
    const deliverLbl = (isExp && L.explorerPortalDeliverBtn) ? L.explorerPortalDeliverBtn : L.portalDeliverBtn;
    const distPhrase = _c.deps.distancePhrase(geom.homeDist);
    const walkLbl = (isExp && typeof L.explorerPortalInteractWalkBtn === 'function')
      ? L.explorerPortalInteractWalkBtn(distPhrase)
      : L.portalInteractWalkBtn(distPhrase);
    _c.deps.setLabelWithIcon(btn, geom.canDeliverNow ? deliverLbl : walkLbl);
  }

  function _renderGpsWaitingControls(_c, L, force) {
    const waitTxt = L.modeGpsWaiting || 'Waiting for GPS';
    if (_c.deps.state.showStats || force) _c.deps.setTextIfChanged(_c.deps.statNearest, waitTxt);
    if (!_c.deps.btnInteract.disabled) _c.deps.btnInteract.disabled = true;
    _setAriaDisabled(_c.deps.btnInteract, 'false');
    _c.deps.setTextIfChanged(_c.deps.btnInteract, waitTxt);
  }

  function _renderNearestTargetControls(_c, L, nearest, capR, force) {
    const rel = (_c.deps.relativeAngleDeg || (_SpatialGeo && _SpatialGeo.relativeAngleDeg))(nearest.dx, nearest.dy, _c.deps.state.player.heading);
    const clock = (_c.deps.clockFaceFromRelDeg || (_SpatialGeo && _SpatialGeo.clockFaceFromRelDeg))(rel);
    const name = nearest.target.arch.names[_c.deps.state.lang];
    const isIndoor = _c.deps.state.mode === 'indoor';
    const distStr = isIndoor ? nearest.dist.toFixed(1) : String(Math.round(nearest.dist));
    if (_c.deps.state.showStats || force) {
      _c.deps.setTextIfChanged(_c.deps.statNearest, _c.deps.state.dirStyle === 'simple'
        ? `${distStr}m • ${_c.deps.directionPhrase(rel)}`
        : `${distStr}m • ${L.oclock(clock)}`);
    }
    const nativeDisabled = !_c.deps.state.running || !!_c.deps.state.activeRiddle || !!_c.deps.state.activeMovement;
    const outOfReach = nearest.dist > capR;
    if (_c.deps.btnInteract.disabled !== nativeDisabled) _c.deps.btnInteract.disabled = nativeDisabled;
    _setAriaDisabled(_c.deps.btnInteract, (!nativeDisabled && outOfReach) ? 'true' : 'false');
    const readyLabel = _c.deps.isRiddlesActive() ? L.interactReady(name) : L.interactGreetNoRiddle(name);
    const farDist = isIndoor ? Number(nearest.dist.toFixed(1)) : Math.round(nearest.dist);
    _c.deps.setTextIfChanged(_c.deps.btnInteract, outOfReach ? L.interactFar(farDist) : readyLabel);
  }

  function _renderIdleTargetControls(_c, L, force) {
    const idleLabel = _c.deps.state.introAwaitingChoice
      ? (L.introNextHuntReadyStatus || L.introNextHuntBtn)
      : (_c.deps.state.pendingRespawns.length > 0 ? L.respawningBadge : null);
    if (_c.deps.state.showStats || force) _c.deps.setTextIfChanged(_c.deps.statNearest, idleLabel || L.allFoundStat);
    if (!_c.deps.btnInteract.disabled) _c.deps.btnInteract.disabled = true;
    _c.deps.setTextIfChanged(_c.deps.btnInteract, idleLabel || L.allFoundBtn);
  }

  function _renderInteractAndNearest(_c, L, geom, nearest, capR, force) {
    _syncCallHomeButtons(_c, L);
    if (geom.portalEscortFull || geom.partialBagPortalFallback) {
      _renderPortalEscortControls(_c, L, geom);
      return;
    }
    if (_c.deps.btnAnnounce) _c.deps.setLabelWithIcon(_c.deps.btnAnnounce, L.announceBtn);
    if (_c.deps.state.mode === 'gps' && !_c.deps.isGpsReady()) {
      _renderGpsWaitingControls(_c, L, force);
    } else if (nearest) {
      _renderNearestTargetControls(_c, L, nearest, capR, force);
    } else {
      _renderIdleTargetControls(_c, L, force);
    }
  }

  function _computeCreatureBadge(_c, L, rules, tg) {
    const rawDist = Math.hypot(tg.x - _c.deps.state.player.x, tg.y - _c.deps.state.player.y);
    const dist = _c.deps.state.mode === 'indoor' ? rawDist.toFixed(1) : Math.round(rawDist);
    if (tg.found) return { badgeClass: 'found', badgeText: L.badgeFound, showTimerIcon: false };
    let badgeClass = '';
    let badgeText = `${dist}m`;
    let showTimerIcon = false;
    if (_c.deps.state.tutorialStep === 0 && !tg.noTimeout && !rules.calmMode && rules.level >= 2) {
      const rem = Math.ceil((tg.timeLimitSec || 0) - (tg.elapsedSec || 0));
      if (rem <= 0) {
        badgeClass = 'urgent';
        badgeText = `${dist}m • ${L.overtimeBadge}`;
      } else {
        badgeClass = rem <= 6 ? 'urgent' : (rem <= 12 ? 'warn' : '');
        badgeText = `${dist}m • ${rem}s `;
        showTimerIcon = true;
      }
    }
    return { badgeClass, badgeText, showTimerIcon };
  }

  function _renderCreatureListDom(_c, L, rules, nearest) {
    const idsKey = _c.deps.state.targets.map((tg) => `${tg.id || tg.arch.id}:${_c.deps.state.lang}`).join('|');
    const canReuse = _c.deps.creatureList && _c.deps.creatureList._lastIdsKey === idsKey && _c.deps.creatureList._rowNodes && _c.deps.creatureList._rowNodes.length === _c.deps.state.targets.length;
    if (canReuse) {
      for (let i = 0; i < _c.deps.state.targets.length; i++) {
        const tg = _c.deps.state.targets[i];
        const row = _c.deps.creatureList._rowNodes[i];
        const cls = 'creature-pill' + (tg.found ? ' found' : (nearest && nearest.target === tg ? ' nearest' : ''));
        if (row.pill.className !== cls) row.pill.className = cls;
        const b = _computeCreatureBadge(_c, L, rules, tg);
        const bCls = `badge ${b.badgeClass}`;
        if (row.badge.className !== bCls) row.badge.className = bCls;
        const bHtml = b.showTimerIcon ? `${b.badgeText}<span aria-hidden="true">⏱</span>` : b.badgeText;
        if (row.lastBadgeHtml !== bHtml) { row.lastBadgeHtml = bHtml; row.badge.innerHTML = bHtml; _c.lastCreatureListHtml = ''; }
      }
      return;
    }
    const creatureHtml = _c.deps.state.targets.map((tg) => {
      const cls = 'creature-pill' + (tg.found ? ' found' : (nearest && nearest.target === tg ? ' nearest' : ''));
      const b = _computeCreatureBadge(_c, L, rules, tg);
      const bHtml = b.showTimerIcon ? `${b.badgeText}<span aria-hidden="true">⏱</span>` : b.badgeText;
      return `<div class="${cls}"><span>${tg.arch.names[_c.deps.state.lang]} <span aria-hidden="true">${tg.arch.icon || '●'}</span></span><span class="badge ${b.badgeClass}">${bHtml}</span></div>`;
    }).join('');
    if (creatureHtml !== _c.lastCreatureListHtml) {
      _c.lastCreatureListHtml = creatureHtml;
      _c.deps.creatureList.innerHTML = creatureHtml;
      const pills = _c.deps.creatureList.children || [];
      const rows = [];
      for (let i = 0; i < pills.length; i++) {
        const pill = pills[i];
        const badge = pill && pill.children && pill.children[1];
        if (pill && badge) rows.push({ pill, badge, lastBadgeHtml: badge.innerHTML || '' });
      }
      if (rows.length === _c.deps.state.targets.length) { _c.deps.creatureList._lastIdsKey = idsKey; _c.deps.creatureList._rowNodes = rows; }
      else { _c.deps.creatureList._lastIdsKey = ''; _c.deps.creatureList._rowNodes = null; }
    }
  }

  function _renderUI(_c, nearestOverride, force = true) {
      const L = _c.deps.t();
      const nearest = nearestOverride !== undefined ? nearestOverride : _c.deps.getNearestUnfound();
      const capR = _c.deps.captureRadius();
      const rules = _c.deps.getActiveLevelRules();
      const now = _c.deps.nowPerf();
      const activeR = _c.deps.activePlayRadiusM();

      if ((_c.deps.state.showRadar || _c.deps.state.radarPeekActive) && _c.deps.state.activeTab === 'play' && (force || !_c.deps.state.lastRadarDrawAt || now - _c.deps.state.lastRadarDrawAt >= 100)) {
        _c.deps.state.lastRadarDrawAt = now;
        _c.deps.drawRadar(nearest);
      }
      if (_c.deps.btnAnnounce && _c.deps.btnAnnounce.disabled !== !_c.deps.state.running) _c.deps.btnAnnounce.disabled = !_c.deps.state.running;
      const geom = _computeHudGeometry(_c, nearest);
      const urgentChanged = _syncHudVisibilityAndButtons(_c, geom, nearest, capR, activeR);
      if (!force && !urgentChanged && now - _c.deps.state.lastUiRenderAt < 280) return;
      _c.deps.state.lastUiRenderAt = now;

      _renderCviCardContent(_c, L, geom, nearest, capR, activeR);
      _renderPortalAndBoundaryBanners(_c, L, geom);
      if (force) {
        if (typeof _c.deps.syncStartPromptCard === 'function') _c.deps.syncStartPromptCard();
        if (typeof _c.deps.syncIndoorRoomUI === 'function') _c.deps.syncIndoorRoomUI();
        if (typeof _c.deps.syncStrideCalUI === 'function') _c.deps.syncStrideCalUI();
      }
      const rLabel = _formatActiveRadiusLabel(_c, L, activeR);
      const goalTag = (_c.deps.state.mode === 'gps' && _c.deps.state.walkGoalCount > 0) ? ` • ${_c.deps.state.walkGoalProgress}/${_c.deps.state.walkGoalCount}` : '';
      _c.deps.setTextIfChanged(_c.deps.modePill, `${_formatModeLabel(_c, L)} • ${rLabel} • ${L.diffShort[_c.deps.state.difficulty]} • L${_c.deps.state.level}${goalTag}`);
      _c.deps.setTextIfChanged(_c.deps.radiusVal, `${_c.deps.state.playRadiusM} m`);
      _c.deps.setTextIfChanged(_c.deps.$('lblSpreadInfo'), L.spreadInfo(Math.round(_c.deps.getSpreadProtocol(_c.deps.state.playRadiusM, Math.max(2, rules.maxActive)).minCreatureSep)));

      if (_c.deps.state.showHud || force) _renderLevelHud(_c, L, rules, now);
      if (_c.deps.state.showStats || force) {
        const h = Math.round((_c.deps.normalizeDeg || (_SpatialGeo && _SpatialGeo.normalizeDeg))(_c.deps.state.player.heading));
        _c.deps.setTextIfChanged(_c.deps.statHeading, `${h}° ${_c.deps.cardinalFromDeg(h)}`);
        if (_c.deps.state.tutorialStep > 0) {
          _c.deps.setTextIfChanged(_c.deps.$('lblFound'), L.found);
          _c.deps.setTextIfChanged(_c.deps.statFound, `${_c.deps.state.targets.filter((x) => x.found).length} / ${_c.deps.state.targets.length}`);
        } else {
          _c.deps.setTextIfChanged(_c.deps.$('lblFound'), L.caughtLabel);
          _c.deps.setTextIfChanged(_c.deps.statFound, `${_c.deps.state.catchesTotal}`);
        }
      }
      _renderInteractAndNearest(_c, L, geom, nearest, capR, force);
      if (_c.deps.state.showCreatures || force) _renderCreatureListDom(_c, L, rules, nearest);
    }

  function _reset(_c) {
      _c.lastIndoorRoomsSig = '';
      _c.lastCollectionSig = '';
      _c.lastRoutesSig = '';
      _c.lastCreatureListHtml = '';
    }

  function _dispose(_c) {
      Object.keys(_c.dynRegs).forEach((k) => { _c.dynRegs[k].dispose(); });
      _reset(_c);
    }

  function createUiHudController(deps) {
    if (!deps || typeof deps !== 'object') {
      throw new Error('createUiHudController: deps object is required');
    }
    const _c = { deps, dynRegs: {} };
    _c.lastIndoorRoomsSig = '';
    _c.lastCollectionSig = '';
    _c.lastRoutesSig = '';
    _c.lastCreatureListHtml = '';
    return {
      loadSavedIndoorRooms() { return _loadSavedIndoorRooms(_c); },
      renderIndoorRoomList() { return _renderIndoorRoomList(_c); },
      clearLastIndoorRoomsSig() { return _clearLastIndoorRoomsSig(_c); },
      renderCollection() { return _renderCollection(_c); },
      openCollection() { return _openCollection(_c); },
      clearLastCollectionSig() { return _clearLastCollectionSig(_c); },
      loadSavedRoutes() { return _loadSavedRoutes(_c); },
      renderRoutes() { return _renderRoutes(_c); },
      clearLastRoutesSig() { return _clearLastRoutesSig(_c); },
      renderUI(nearestOverride, force = true) { return _renderUI(_c, nearestOverride, force); },
      reset() { return _reset(_c); },
      dispose() { return _dispose(_c); }
    };
  }

  const api = { createUiHudController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.UiHud = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

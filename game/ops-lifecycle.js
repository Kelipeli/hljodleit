/**
 * @module game/ops-lifecycle
 * Diagnostics report formatting, clean PWA update & local data wipe, and offline audio pack warming.
 *
 * Extracted in Assignment 8D Wave 5C (ADR-001 flat two-tier UMD layout).
 */
(function (root) {
  'use strict';

  let cleanUpdateInProgress = false;
  let activeOfflinePrepReqId = 0;
  let activeOfflinePrepLang = null;
  let activeOfflinePrepMissingChapters = 0;

function _formatDiagTargetsSummary(_d) {
    const unfound = _d.state.targets.filter((tg) => !tg.found);
    const targetsList = unfound.map((tg) => {
      const dx = tg.x - _d.state.player.x;
      const dy = tg.y - _d.state.player.y;
      const d = Math.hypot(dx, dy).toFixed(1);
      const rel = Math.round(_d.relativeAngleDeg(dx, dy, _d.state.player.heading));
      return `${tg.arch.id}@${d}m(${rel}deg)`;
    });
    return `${unfound.length}/${_d.state.targets.length} active${targetsList.length ? ' [' + targetsList.join(', ') + ']' : ''}, pendingRespawns=${_d.state.pendingRespawns.length}`;
  }

function _formatDiagToggles(_d) {
    return [
      `riddles=${_d.isRiddlesActive() ? 'on' : 'off'}(chk=${!!(_d.chkRiddlesEnabled && _d.chkRiddlesEnabled.checked)},ov=${_d.state.riddlesUserOverride || 'auto'})`,
      `move=${_d.isMovementChallengesActive() ? 'on' : 'off'}`,
      `portal=${_d.isHomePortalActive() ? 'on' : 'off'}(carried=${_d.state.carriedCreatures.length})`,
      `calm=${!!(_d.chkCalmMode && _d.chkCalmMode.checked)}`,
      `sr=${!!(_d.chkSrMode && _d.chkSrMode.checked)}`,
      `speech=${!!(_d.chkSpeech && _d.chkSpeech.checked)}`,
      `autoAnn=${!!(_d.chkAutoAnnounce && _d.chkAutoAnnounce.checked)}`,
      `focusDuck=${!!(_d.chkFocusDuck && _d.chkFocusDuck.checked)}`,
      `headShadow=${!!(_d.chkHeadShadow && _d.chkHeadShadow.checked)}`,
      `heading=${_d.state.headingMode}`,
      `headset=${_d.state.headsetMode}`
    ].join(', ');
  }

function _formatDiagMapState(_d) {
    const osmCounts = (_d.state.osm && _d.state.osm.counts) || {};
    return [
      `areaMode=${_d.state.outdoorAreaMode}`,
      `osm=${Boolean(_d.state.osm && _d.state.osm.active)}(${_d.state.osm ? _d.state.osm.mode : 'off'})`,
      `preset=${(_d.state.osm && _d.state.osm.preset) || 'auto'}`,
      `paths=${osmCounts.paths || 0}`,
      `parks=${osmCounts.parks || 0}`,
      `bldg=${osmCounts.buildings || 0}`,
      `roads=${osmCounts.roads || 0}`,
      `customZone=${_d.hasActiveCustomZone()}`,
      `linearRoute=${_d.hasActiveLinearRoute()}`
    ].join(', ');
  }

function _formatDiagEncounterState(_d) {
    const mv = _d.state.activeMovement;
    const rid = _d.state.activeRiddle;
    return [
      `riddle=${rid ? (rid.target.arch.id + ':' + (rid.riddle && rid.riddle.key ? rid.riddle.key : 'q')) : 'none'}`,
      `movement=${mv ? (mv.challenge.action + ' ' + mv.progress + '/' + mv.challenge.targetCount + ' hints=' + mv.hintsUsed + '/' + mv.maxHints) : 'none'}`,
      `hasOrient=${_d.state.hasOrientationHeading}`
    ].join(', ');
  }

function _buildDiagnosticsReport(_d) {
    const ss = (typeof window !== 'undefined' && window.speechSynthesis) ? window.speechSynthesis : null;
    const verEl = _d.$('appVersionBadge');
    const verStr = verEl && verEl.textContent ? verEl.textContent.trim() : 'dev';
    const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
    const platform = /iPad|iPhone|iPod/i.test(ua) ? 'iOS' : (/Android/i.test(ua) ? 'Android' : 'Web');
    const targetsSummary = _formatDiagTargetsSummary(_d);
    const toggles = _formatDiagToggles(_d);
    const mapState = _formatDiagMapState(_d);
    const encounterState = _formatDiagEncounterState(_d);
    const diag = _d.get_diag();
    const recentEvs = (diag && typeof diag.getEvents === 'function') ? diag.getEvents() : [];
    let lastRecoverableError = 'none';
    for (let i = recentEvs.length - 1; i >= 0; i--) {
      if (/\b(error|fail|failed|rejected|lost|denied|invalid|no_safe_spot|blocked|unreliable)\b/i.test(recentEvs[i])) {
        lastRecoverableError = recentEvs[i];
        break;
      }
    }
    const room = _d.state.indoorRoom;
    const indoorRoomSize = (room && room.widthM && room.lengthM && _d.state.indoorPlayMode === 'room')
      ? `${Number(room.widthM).toFixed(1)}x${Number(room.lengthM).toFixed(1)}m`
      : null;
    const trackingConfidence = _d.state.mode === 'indoor'
      ? `indoor(${_d.state.posRecoveryReason || (_d.state.running ? 'ok' : 'paused')})`
      : (_d.state.mode === 'gps'
        ? `gps(acc=${_d.state.gpsAccuracy !== null && _d.state.gpsAccuracy !== undefined ? Math.round(_d.state.gpsAccuracy) + 'm' : 'n/a'},lost=${Boolean(_d.state.gpsSignalLost)})`
        : 'sim');
    const buildIdMatch = verStr.match(/([0-9]+\.[0-9]+\.[0-9]+[^\s]*)/);
    const buildId = buildIdMatch ? buildIdMatch[1] : verStr;

    return diag.formatReport({
      version: verStr,
      buildId,
      platform,
      lang: _d.state.lang,
      ageProfile: _d.state.ageProfile,
      mode: _d.state.mode,
      subMode: _d.state.mode === 'gps' ? _d.state.outdoorAreaMode : _d.state.indoorPlayMode,
      running: _d.state.running,
      sessionConfigured: _d.state.sessionConfigured,
      hasStartedOnce: _d.state.hasStartedOnce,
      audioState: _d.get_audioCtx() ? _d.get_audioCtx().state : 'none',
      voiceSpeaking: _d.isVoiceSpeaking(),
      synthState: ss ? `${ss.speaking}/${ss.pending}` : 'n/a',
      permGeo: _d.state.permissions.geolocation,
      permMotion: _d.state.permissions.motion,
      permOrient: _d.state.permissions.orientation,
      playerX: _d.state.player.x,
      playerY: _d.state.player.y,
      playerHeading: _d.state.player.heading,
      indoorRadiusM: _d.state.indoorRadiusM,
      indoorRoomSize,
      indoorCatchRadiusM: _d.state.indoorCatchRadiusM,
      strideM: _d.state.strideM,
      indoorStepSens: _d.state.indoorStepSens,
      indoorSteps: (typeof _d.get_indoorPdr() !== 'undefined' && _d.get_indoorPdr()) ? _d.get_indoorPdr().steps : 0,
      motionEvents: _d.get_motionEventCount(),
      playRadiusM: _d.state.playRadiusM,
      spawnMinM: _d.state.outdoorSpawnMinM,
      spawnMaxM: _d.state.outdoorSpawnMaxM,
      gpsAccuracy: _d.state.gpsAccuracy,
      stepGateActive: _d.state.outdoorMotionSeenAt > 0,
      trackingConfidence,
      lastRecoverableError,
      level: _d.state.level,
      score: _d.state.score,
      catchesTotal: _d.state.catchesTotal,
      difficulty: _d.state.difficulty,
      activeCountPref: _d.state.activeCountPref,
      tutorialStep: _d.state.tutorialStep,
      toggles,
      mapState,
      encounterState,
      targetsSummary
    });
  }

async function _verifyOnlineForCleanUpdate(nav) {
    if (nav && nav.onLine === false) return false;
    if (typeof fetch !== 'function') return true;
    let reachable = false;
    let abortTimer = null;
    try {
      const ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
      if (ctrl) abortTimer = setTimeout(() => { try { ctrl.abort(); } catch (_) { void _; /* expected optional API / best-effort teardown */ } }, 4000);
      const fetchOpts = { cache: 'no-store' };
      if (ctrl) fetchOpts.signal = ctrl.signal;
      const res = await fetch(`./manifest.json?online_check=${Date.now()}`, fetchOpts);
      if (res && res.ok) {
        const manifestObj = await res.json().catch(() => null);
        const manifestValid = Boolean(manifestObj && typeof manifestObj === 'object' && manifestObj.name && manifestObj.start_url);
        if (manifestValid) {
          const shellRes = await fetch(`./index.html?online_check=${Date.now()}`, fetchOpts);
          if (shellRes && shellRes.ok && !shellRes.redirected) {
            const shellHtml = await shellRes.text().catch(() => '');
            reachable = Boolean(shellHtml && shellHtml.includes('id="mainPlayCard"') && shellHtml.includes('id="srLive"'));
          }
        }
      }
    } catch (_) {
      reachable = false;
    } finally {
      if (abortTimer) clearTimeout(abortTimer);
    }
    return reachable;
  }

function _removeLocalStorageKeySafe(_d, k, label) {
    if (!k) return;
    try {
      localStorage.removeItem(k);
    } catch (rmErr) {
      _d.recordDiag('storage', `cleanUpdate ${label} ${k}: ${rmErr && rmErr.message ? rmErr.message : String(rmErr)}`);
    }
  }

function _wipeOwnLocalStorageKeys(_d) {
    try {
      if (typeof localStorage === 'undefined' || typeof localStorage.removeItem !== 'function') return;
      const ownKeys = new Set(Object.values(_d.storage.KEYS || {}));
      ownKeys.add(_d.OSM_CACHE_KEY);
      ownKeys.forEach((k) => _removeLocalStorageKeySafe(_d, k, 'remove'));
      if (typeof localStorage.key !== 'function' || !Number.isFinite(localStorage.length)) return;
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && (k.startsWith('soundseekers_') || k.startsWith('hljodleit_'))) {
          _removeLocalStorageKeySafe(_d, k, 'sweep');
        }
      }
    } catch (err) {
      _d.recordDiag('storage', `cleanUpdate localStorage wipe failed: ${err && err.message ? err.message : String(err)}`);
    }
  }

async function _deleteAppShellCaches(_d) {
    try {
      const cacheApi = (typeof window !== 'undefined' && window.caches) ? window.caches : (typeof caches !== 'undefined' ? caches : null);
      if (!cacheApi || typeof cacheApi.keys !== 'function') return;
      const keys = await cacheApi.keys();
      await Promise.all(
        keys
          .filter((k) => typeof k === 'string' && k.startsWith('hljodleit-') && !k.startsWith('hljodleit-audio-'))
          .map((k) => cacheApi.delete(k).catch(() => false))
      );
    } catch (err) {
      if (_d && typeof _d.recordDiag === 'function') {
        _d.recordDiag('offline', `cleanUpdate cache delete failed: ${err && err.message ? err.message : String(err)}`);
      }
    }
  }

async function _unregisterScopedServiceWorker(_d, loc, nav) {
    try {
      if (!nav || !('serviceWorker' in nav) || !nav.serviceWorker) return;
      let appScope = null;
      if (typeof URL === 'function' && loc && loc.href) {
        try { appScope = new URL('./', loc.href).href; } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      }
      if (typeof nav.serviceWorker.getRegistration === 'function') {
        const reg = await nav.serviceWorker.getRegistration('./');
        if (reg && (!appScope || !reg.scope || reg.scope === appScope)) {
          await reg.unregister().catch(() => false);
        }
      } else if (typeof nav.serviceWorker.getRegistrations === 'function') {
        const regs = await nav.serviceWorker.getRegistrations();
        await Promise.all(
          regs
            .filter((r) => !appScope || !r.scope || r.scope === appScope)
            .map((r) => r.unregister().catch(() => false))
        );
      }
    } catch (err) {
      if (_d && typeof _d.recordDiag === 'function') {
        _d.recordDiag('offline', `cleanUpdate SW unregister failed: ${err && err.message ? err.message : String(err)}`);
      }
    }
  }

function _performReloadAfterCleanUpdate(_d, loc, isHttp, clearBusy) {
    clearBusy();
    try {
      if (isHttp && typeof loc.replace === 'function') {
        loc.replace(`${loc.pathname}?clean=${Date.now()}`);
      } else if (loc && typeof loc.reload === 'function') {
        loc.reload();
      }
    } catch (err) {
      if (_d && typeof _d.recordDiag === 'function') {
        _d.recordDiag('error', `cleanUpdate reload failed: ${err && err.message ? err.message : String(err)}`);
      }
    }
  }

async function _performCleanUpdateAndReset(_d) {
    if (cleanUpdateInProgress) return false;
    const L = _d.t();
    if (typeof window.confirm === 'function' && !window.confirm(L.cleanUpdateConfirm)) return false;
    cleanUpdateInProgress = true;
    if (_d.btnCleanUpdate) _d.btnCleanUpdate.setAttribute('aria-busy', 'true');
    const clearBusy = () => {
      cleanUpdateInProgress = false;
      if (_d.btnCleanUpdate) _d.btnCleanUpdate.removeAttribute('aria-busy');
    };
    const loc = (typeof window !== 'undefined' && window.location) ? window.location : (typeof location !== 'undefined' ? location : null);
    const nav = (typeof window !== 'undefined' && window.navigator) ? window.navigator : (typeof navigator !== 'undefined' ? navigator : null);
    const isHttp = Boolean(loc && loc.protocol && loc.protocol.startsWith('http'));

    // Never wipe offline caches or unregister the Service Worker while offline on http/https.
    // Query param ?online_check bypasses sw.js offline cache fallback so dead cellular zones cannot spoof 200 OK.
    if (isHttp) {
      const reachable = await _verifyOnlineForCleanUpdate(nav);
      if (!reachable) {
        clearBusy();
        _d.speakSystem(L.msgCleanUpdateOffline, true);
        return false;
      }
    }

    // Stop active gameplay/GPS timers first so nothing writes back to localStorage mid-wipe.
    try {
      _d.state.running = false;
      _d.stopTickLoop();
      _d.clearActiveGpsWatch();
      _d.invalidatePendingOsmFetches();
    } catch (err) {
      _d.recordDiag('error', `cleanUpdate stop failed: ${err && err.message ? err.message : String(err)}`);
    }

    // Remove ONLY Hljóðleit-owned localStorage keys (safe for sibling apps on kelipeli.github.io).
    _wipeOwnLocalStorageKeys(_d);

    // Delete ONLY Hljóðleit app-shell Cache Storage buckets (prefixed hljodleit-, preserving
    // content-hashed hljodleit-audio-* packs so Clean Update avoids a 16 MB voice re-download on mobile data).
    if (isHttp) {
      await _deleteAppShellCaches(_d);
      // Unregister ONLY the Service Worker scoped to this app's directory.
      await _unregisterScopedServiceWorker(_d, loc, nav);
    }

    _d.speakSystem(L.msgCleanUpdateDone, true);
    const doReload = () => _performReloadAfterCleanUpdate(_d, loc, isHttp, clearBusy);
    if (_d.DEV_SIM_ENABLED) {
      doReload();
    } else {
      setTimeout(doReload, 750);
    }
    return true;
  }

async function _requestPersistentStorageAdvisory() {
    try {
      if (navigator.storage && typeof navigator.storage.persist === 'function') {
        await navigator.storage.persist().catch(() => false);
      }
      if (navigator.storage && typeof navigator.storage.estimate === 'function') {
        await navigator.storage.estimate().catch(() => null);
      }
    } catch (_) { void _; /* expected optional API / best-effort teardown */ }
  }

async function _collectOfflineAudioUrls(_d, targetLang) {
    let urls = ['./audio_sfx.json', `./audio_${targetLang}.json`];
    let missingChapters = 0;
    try {
      const manifest = _d.voice && typeof _d.voice.loadBinaryManifest === 'function'
        ? await _d.voice.loadBinaryManifest()
        : null;
      if (manifest && Array.isArray(manifest.packs) && manifest.packs.length > 0) {
        urls = ['./audio_packs_manifest.json'];
        manifest.packs.forEach((p) => {
          if (p.kind === 'sfx' || (p.kind === 'tts' && p.lang === targetLang)) {
            if (p.indexUrl) urls.push(p.indexUrl);
            if (p.binUrl) urls.push(p.binUrl);
          }
        });
        const cov = manifest.chapterCoverage && manifest.chapterCoverage[targetLang];
        if (cov && typeof cov === 'object') {
          missingChapters = Object.values(cov).filter((c) => c && !c.complete).length;
        }
      }
    } catch (err) {
      _d.recordDiag('offline', `loadBinaryManifest failed: ${err && err.message ? err.message : String(err)}`);
    }
    return { urls, missingChapters };
  }

async function _prepareOfflineAudioForLang(_d, targetLang) {
    const lang = targetLang !== undefined ? targetLang : _d.state.lang;
    targetLang = lang;
    const LL = _d.Llearn();
    const statusEl = _d.$('offlinePrepStatus');
    const reqId = ++activeOfflinePrepReqId;
    activeOfflinePrepLang = targetLang;
    // Request persistent storage & advisory estimate where supported without hardcoding storage caps.
    await _requestPersistentStorageAdvisory();

    if (reqId !== activeOfflinePrepReqId) return false;

    const hasSw = ('serviceWorker' in navigator) && navigator.serviceWorker && navigator.serviceWorker.ready && typeof navigator.serviceWorker.ready.then === 'function';
    if (!hasSw) {
      if (statusEl && LL.offlineUnavailable) _d.setTextIfChanged(statusEl, LL.offlineUnavailable);
      return false;
    }

    const { urls, missingChapters } = await _collectOfflineAudioUrls(_d, targetLang);

    if (reqId !== activeOfflinePrepReqId) return false;

    try {
      const reg = await navigator.serviceWorker.ready;
      if (reqId !== activeOfflinePrepReqId || targetLang !== _d.state.lang) return false;
      const worker = (reg && reg.active) || navigator.serviceWorker.controller;
      if (worker && typeof worker.postMessage === 'function') {
        activeOfflinePrepMissingChapters = missingChapters;
        if (statusEl && LL.offlineDownloading) {
          _d.setTextIfChanged(statusEl, LL.offlineDownloading(0, urls.length));
        }
        worker.postMessage({ type: 'WARM_AUDIO', urls, lang: targetLang, requestId: reqId });
        return true;
      }
    } catch (err) {
      _d.recordDiag('offline', `SW WARM_AUDIO failed: ${err && err.message ? err.message : String(err)}`);
    }

    if (statusEl && LL.offlineUnavailable) {
      _d.setTextIfChanged(statusEl, LL.offlineUnavailable);
    }
    return false;
  }

  class OpsLifecycleController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createOpsLifecycleController: deps object is required');
      }
      this.deps = deps;
    }

    buildDiagnosticsReport() { return _buildDiagnosticsReport(this.deps); }
    async performCleanUpdateAndReset() { return _performCleanUpdateAndReset(this.deps); }
    async prepareOfflineAudioForLang(targetLang) { return _prepareOfflineAudioForLang(this.deps, targetLang); }

    getOfflinePrepState() {
      return {
        reqId: activeOfflinePrepReqId,
        lang: activeOfflinePrepLang,
        missingChapters: activeOfflinePrepMissingChapters
      };
    }

    cancelOfflinePrep() {
      activeOfflinePrepReqId++;
      activeOfflinePrepLang = null;
      activeOfflinePrepMissingChapters = 0;
      const offEl = this.deps && typeof this.deps.$ === 'function' ? this.deps.$('offlinePrepStatus') : null;
      if (offEl && typeof this.deps.setTextIfChanged === 'function') this.deps.setTextIfChanged(offEl, '');
    }

    reset() {
      cleanUpdateInProgress = false;
      activeOfflinePrepReqId = 0;
      activeOfflinePrepLang = null;
      activeOfflinePrepMissingChapters = 0;
    }

    dispose() {
      this.reset();
    }
  }

  function createOpsLifecycleController(deps) {
    return new OpsLifecycleController(deps);
  }

  const api = { createOpsLifecycleController, OpsLifecycleController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.OpsLifecycle = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

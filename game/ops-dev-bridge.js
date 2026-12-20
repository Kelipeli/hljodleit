/**
 * @module game/ops-dev-bridge
 * O&M CSV/text report builder, buffered activity log flusher, and privacy-allowlisted diagnostic sanitizer.
 *
 * Extracted in Assignment 8D Wave 5B (ADR-001 flat two-tier UMD layout).
 * Uses _d as the injected deps parameter so local loop variables cannot shadow it.
 */
(function (root) {
  'use strict';

function _buildOmReportText(_d) {
    return _d.HljodleitRules.buildOmReportText(_d.omSummaryBox.textContent, _d.state.om.events);
  }

function _buildOmCsv(_d) {
    return _d.HljodleitRules.buildOmCsv(_d.state.om.events);
  }

  let lastLevelRulesSig = '';
function _renderLevelRules(_d) {
    const L = _d.t();
    if (!_d.levelRulesList) return;
    const sig = `${_d.state.lang}|${_d.state.level}`;
    if (sig === lastLevelRulesSig) return;
    lastLevelRulesSig = sig;
    _d.levelRulesList.innerHTML = '';
    for (let lvl = 1; lvl <= 5; lvl++) {
      const cfg = _d.getLevelConfig(lvl);
      const row = document.createElement('div');
      row.className = 'rule-row' + (_d.state.level === lvl ? ' current' : '');
      row.innerHTML = L.levelRuleRow(cfg);
      _d.levelRulesList.appendChild(row);
    }
  }

function _announceSR(_d, text, forceLive = false) {
    return _d._uiA11y.announceSR(text, forceLive);
  }

function _speakSystem(_d, text, interrupt = true, sysKeys = null, skipLog = false, onEnded = null, queueOpts = null) {
    return _d._audioDirector.speakSystem(text, interrupt, sysKeys, skipLog, onEnded, queueOpts);
  }


function _flushPendingLogs(_d) {
    if (!_d.logBox || _d.get_pendingLogEntries().length === 0) return;
    while (_d.get_pendingLogEntries().length > 0) {
      const el = document.createElement('div');
      el.textContent = _d.get_pendingLogEntries().shift();
      _d.logBox.prepend(el);
      while (_d.logBox.children.length > 35) _d.logBox.removeChild(_d.logBox.lastChild);
    }
  }

function _addLog(_d, text) {
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const entry = `[${time}] ${text}`;
    if (_d.isBrowsingMenus()) {
      _d.get_pendingLogEntries().push(entry);
      if (_d.get_pendingLogEntries().length > 35) _d.get_pendingLogEntries().shift();
      return;
    }
    if (!_d.logBox) return;
    const el = document.createElement('div');
    el.textContent = entry;
    _d.logBox.prepend(el);
    while (_d.logBox.children.length > 35) _d.logBox.removeChild(_d.logBox.lastChild);
  }

function _getGeneralPlatformCategory(_d) {
    const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
    if (/Android/i.test(ua)) return 'Android';
    if (/Mobile/i.test(ua)) return 'Mobile';
    return 'Browser';
  }

  const ALLOWED_DIAG_EVENT_TAGS = new Set([
    'info', 'error', 'audio', 'gps', 'motion', 'sensor', 'story', 'riddle',
    'movement', 'boundary', 'storage', 'offline', 'permission', 'practice', 'tutorial', 'portal'
  ]);
  const ALLOWED_PLATFORMS = new Set(['iOS', 'Android', 'Mobile', 'Browser']);
  const ALLOWED_MODES = new Set(['indoor', 'gps', 'sim']);
  const ALLOWED_AGES = new Set(['under6', 'age6to12', 'adult']);
  const ALLOWED_TONES = new Set(['auto', 'kid', 'explorer']);
  const ALLOWED_AUDIO_STATES = new Set(['running', 'suspended', 'interrupted', 'closed', 'idle']);
  const ALLOWED_PERMS = new Set(['granted', 'denied', 'prompt', 'unsupported', 'unknown', 'pending']);
  const ALLOWED_GPS_BUCKETS = new Set(['none', '<=10m', '11-30m', '>30m']);


function _inferReportCategory(_d, rawCategory, typedNote) {
    if (_d.get_ALLOWED_REPORT_CATEGORIES().has(rawCategory) && rawCategory !== 'other') return rawCategory;
    const s = String(typedNote || '').toLowerCase();
    // Check screen-reader/accessibility keywords BEFORE sound so "VoiceOver lost focus" is never misclassified as sound.
    if (/voiceover|talkback|screen\s*reader|focus|fókus|skjáles|skærmlæs|a11y|aðgeng|tilgæng/.test(s)) return 'screen_reader';
    if (/movement|step|walk|motion|gyro|skref|ganga|hreyf|skridt|bevæg/.test(s)) return 'movement';
    if (/dir|turn|compass|north|heading|stefn|snún|retning|drej/.test(s)) return 'direction';
    if (/sound|audio|voice|speech|hljóð|tal|lyd/.test(s)) return 'sound';
    if (/gps|outdoor|úti|uden/.test(s)) return 'gps';
    if (/story|chapter|saga|kafl|historie|kapitel/.test(s)) return 'story';
    if (/offline|cache|netteng|án nets/.test(s)) return 'offline';
    if (/freeze|frozen|stuck|crash|stopp|fros/.test(s)) return 'freeze';
    return _d.get_ALLOWED_REPORT_CATEGORIES().has(rawCategory) ? rawCategory : 'other';
  }

function _sanitizeSafeDiagnosticsObject(_d, parsed) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const permsIn = (parsed.perms && typeof parsed.perms === 'object' && !Array.isArray(parsed.perms)) ? parsed.perms : {};
    const countsIn = (parsed.eventCounts && typeof parsed.eventCounts === 'object' && !Array.isArray(parsed.eventCounts)) ? parsed.eventCounts : {};
    const safeCounts = {};
    for (const k of Object.keys(countsIn)) {
      if (ALLOWED_DIAG_EVENT_TAGS.has(k)) {
        const n = Number(countsIn[k]);
        if (Number.isFinite(n) && n >= 0) safeCounts[k] = Math.min(9999, Math.floor(n));
      }
    }
    // Reconstruct strictly from allowlisted fields; discard all unknown or injected properties.
    return {
      schema: 'safe-v2',
      platform: ALLOWED_PLATFORMS.has(parsed.platform) ? parsed.platform : _getGeneralPlatformCategory(_d),
      mode: ALLOWED_MODES.has(parsed.mode) ? parsed.mode : 'indoor',
      lang: ['is', 'en', 'da'].includes(parsed.lang) ? parsed.lang : 'is',
      ageProfile: ALLOWED_AGES.has(parsed.ageProfile) ? parsed.ageProfile : 'age6to12',
      toneStyle: ALLOWED_TONES.has(parsed.toneStyle) ? parsed.toneStyle : 'auto',
      srMode: Boolean(parsed.srMode),
      speechOn: Boolean(parsed.speechOn),
      portalOn: Boolean(parsed.portalOn),
      audioState: ALLOWED_AUDIO_STATES.has(parsed.audioState) ? parsed.audioState : 'idle',
      perms: {
        motion: ALLOWED_PERMS.has(permsIn.motion) ? permsIn.motion : 'unknown',
        orientation: ALLOWED_PERMS.has(permsIn.orientation) ? permsIn.orientation : 'unknown',
        geo: ALLOWED_PERMS.has(permsIn.geo) ? permsIn.geo : 'unknown'
      },
      gpsAccuracyBucket: ALLOWED_GPS_BUCKETS.has(parsed.gpsAccuracyBucket) ? parsed.gpsAccuracyBucket : 'none',
      indoorAreaType: parsed.indoorAreaType === 'room' ? 'room' : 'radius',
      catchesTotal: Number.isFinite(Number(parsed.catchesTotal)) ? Math.max(0, Math.min(99999, Math.floor(Number(parsed.catchesTotal)))) : 0,
      level: Number.isFinite(Number(parsed.level)) ? Math.max(1, Math.min(10, Math.floor(Number(parsed.level)))) : 1,
      eventCounts: safeCounts
    };
  }

function _buildTransmissibleDiagnostics(_d) {
    const gpsReadiness = (typeof _d.getGpsReadinessState === 'function') ? _d.getGpsReadinessState() : null;
    const gpsAcc = Number(_d.state.gpsAccuracy);
    const hasUsableGpsAcc = Boolean(
      Number.isFinite(gpsAcc) && gpsAcc > 0 &&
      (Boolean(gpsReadiness && gpsReadiness.ready) || Boolean(_d.state.gpsOrigin && _d.state.gpsLatestLatLon))
    );
    const gpsBucket = !hasUsableGpsAcc
      ? 'none'
      : (gpsAcc <= 10 ? '<=10m' : (gpsAcc <= 30 ? '11-30m' : '>30m'));
    const eventCounts = {};
    if (_d.get_diag() && typeof _d.get_diag().getEventCounts === 'function') {
      const rawCounts = _d.get_diag().getEventCounts();
      for (const k of Object.keys(rawCounts || {})) {
        if (ALLOWED_DIAG_EVENT_TAGS.has(k)) {
          eventCounts[k] = Math.min(9999, Math.floor(Number(rawCounts[k]) || 0));
        }
      }
    }
    const safeObj = _sanitizeSafeDiagnosticsObject(_d, {
      schema: 'safe-v2',
      platform: _getGeneralPlatformCategory(_d),
      mode: _d.state.mode,
      lang: _d.state.lang,
      ageProfile: _d.state.ageProfile,
      toneStyle: _d.state.toneStyle,
      srMode: Boolean(_d.chkSrMode && _d.chkSrMode.checked),
      speechOn: Boolean(_d.chkSpeech && _d.chkSpeech.checked),
      portalOn: Boolean(_d.isHomePortalActive()),
      audioState: _d.get_audioCtx() ? _d.get_audioCtx().state : 'idle',
      perms: {
        motion: _d.state.permissions.motion || 'unknown',
        orientation: _d.state.permissions.orientation || 'unknown',
        geo: _d.state.permissions.geolocation || 'unknown'
      },
      gpsAccuracyBucket: gpsBucket,
      indoorAreaType: _d.isIndoorRoomActive() ? 'room' : 'radius',
      catchesTotal: Number(_d.state.catchesTotal) || 0,
      level: Number(_d.state.level) || 1,
      eventCounts
    });
    return JSON.stringify(safeObj);
  }

  class OpsDevBridgeController {
    constructor(deps) {
      if (!deps || typeof deps !== 'object') {
        throw new Error('createOpsDevBridgeController: deps object is required');
      }
      this.deps = deps;
    }

    buildOmReportText() { return _buildOmReportText(this.deps); }
    buildOmCsv() { return _buildOmCsv(this.deps); }
    renderLevelRules() { return _renderLevelRules(this.deps); }
    announceSR(text, forceLive = false) { return _announceSR(this.deps, text, forceLive); }
    speakSystem(text, interrupt = true, sysKeys = null, skipLog = false, onEnded = null, queueOpts = null) { return _speakSystem(this.deps, text, interrupt, sysKeys, skipLog, onEnded, queueOpts); }
    flushPendingLogs() { return _flushPendingLogs(this.deps); }
    addLog(text) { return _addLog(this.deps, text); }
    getGeneralPlatformCategory() { return _getGeneralPlatformCategory(this.deps); }
    inferReportCategory(rawCategory, typedNote) { return _inferReportCategory(this.deps, rawCategory, typedNote); }
    sanitizeSafeDiagnosticsObject(parsed) { return _sanitizeSafeDiagnosticsObject(this.deps, parsed); }
    buildTransmissibleDiagnostics() { return _buildTransmissibleDiagnostics(this.deps); }

    reset() {
      lastLevelRulesSig = '';
    }
    dispose() { this.reset(); }
  }

  function createOpsDevBridgeController(deps) {
    return new OpsDevBridgeController(deps);
  }

  const api = { createOpsDevBridgeController, OpsDevBridgeController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.OpsDevBridge = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

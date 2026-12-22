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

  const ALLOWED_SPEAK_PATHS = new Set(['none', 'sr_only', 'neural_pack', 'speech_synthesis']);
  const ALLOWED_INDOOR_HEADING_MODES = new Set(['gyro', 'compass']);
  const ALLOWED_HEADING_MODES = new Set(['compass', 'auto', 'course']);
  const ALLOWED_STEP_SENS = new Set(['very_light', 'light', 'medium', 'firm']);
  const ALLOWED_HEADSET_MODES = new Set(['handsfree', 'pausesafe', 'off']);
  const DETAILED_DIAG_MAX_BYTES = 9500;

  function _cleanInt(val, minV, maxV, fallback = 0) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(minV, Math.min(maxV, Math.floor(n)));
  }

  function _cleanNum(val, minV, maxV, decimals = 2, fallback = 0) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    const clamped = Math.max(minV, Math.min(maxV, n));
    const scale = Math.pow(10, decimals);
    return Math.round(clamped * scale) / scale;
  }

  function _cleanStr(val, maxLen, scrub) {
    if (val === null || val === undefined) return '';
    return scrub(String(val)).trim().slice(0, maxLen);
  }

  function _sanitizeLastSpeak(raw, scrub) {
    const ls = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    const keysIn = Array.isArray(ls.keys) ? ls.keys.slice(0, 8) : [];
    const safeKeys = keysIn.map((k) => _cleanStr(k, 40, scrub)).filter(Boolean);
    return {
      path: ALLOWED_SPEAK_PATHS.has(ls.path) ? ls.path : 'none',
      reason: _cleanStr(ls.reason || 'none', 40, scrub) || 'none',
      keys: safeKeys,
      missingKey: ls.missingKey ? _cleanStr(ls.missingKey, 48, scrub) : null,
      lang: ['is', 'en', 'da'].includes(ls.lang) ? ls.lang : null,
      atMs: _cleanInt(ls.atMs, 0, 1e9, 0),
      error: ls.error ? _cleanStr(ls.error, 60, scrub) : null
    };
  }

  function _sanitizeAudioDiag(raw, scrub) {
    const a = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    return {
      ctxState: ALLOWED_AUDIO_STATES.has(a.ctxState) ? a.ctxState : 'idle',
      sampleRate: _cleanInt(a.sampleRate, 0, 192000, 0),
      voiceSpeaking: Boolean(a.voiceSpeaking),
      synthSpeaking: Boolean(a.synthSpeaking),
      synthPending: Boolean(a.synthPending),
      synthVoicesCount: _cleanInt(a.synthVoicesCount, 0, 2000, 0),
      synthLangVoicesCount: _cleanInt(a.synthLangVoicesCount, 0, 500, 0),
      ttsKeysCount: _cleanInt(a.ttsKeysCount, 0, 20000, 0),
      langSysKeysCount: _cleanInt(a.langSysKeysCount, 0, 5000, 0),
      sfxKeysCount: _cleanInt(a.sfxKeysCount, 0, 5000, 0),
      lastSpeak: _sanitizeLastSpeak(a.lastSpeak, scrub)
    };
  }

  function _sanitizeSensorsDiag(raw, scrub) {
    const s = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    const b = (s.gyroBias && typeof s.gyroBias === 'object' && !Array.isArray(s.gyroBias)) ? s.gyroBias : {};
    return {
      indoorHeadingMode: ALLOWED_INDOOR_HEADING_MODES.has(s.indoorHeadingMode) ? s.indoorHeadingMode : 'gyro',
      headingMode: ALLOWED_HEADING_MODES.has(s.headingMode) ? s.headingMode : 'auto',
      indoorStepSens: ALLOWED_STEP_SENS.has(s.indoorStepSens) ? s.indoorStepSens : 'medium',
      strideM: _cleanNum(s.strideM, 0.1, 2.5, 2, 0.52),
      strideActiveSource: _cleanStr(s.strideActiveSource || 'age_default', 24, scrub) || 'age_default',
      hasGyro: Boolean(s.hasGyro),
      gyroFrozen: Boolean(s.gyroFrozen),
      gyroBiasLearned: Boolean(s.gyroBiasLearned),
      magTrusted: Boolean(s.magTrusted),
      gyroBias: {
        x: _cleanNum(b.x, -10, 10, 3, 0),
        y: _cleanNum(b.y, -10, 10, 3, 0),
        z: _cleanNum(b.z, -10, 10, 3, 0)
      },
      hasOrientationHeading: Boolean(s.hasOrientationHeading),
      hasAbsoluteCompass: Boolean(s.hasAbsoluteCompass),
      headingDeg: _cleanInt(s.headingDeg, 0, 360, 0),
      indoorSteps: _cleanInt(s.indoorSteps, 0, 1000000, 0),
      motionEventCount: _cleanInt(s.motionEventCount, 0, 100000000, 0),
      lastMotionAgeMs: _cleanInt(s.lastMotionAgeMs, -1, 86400000, -1),
      lastGyroAgeMs: _cleanInt(s.lastGyroAgeMs, -1, 86400000, -1),
      lastOrientAgeMs: _cleanInt(s.lastOrientAgeMs, -1, 86400000, -1),
      trackingConfidence: _cleanStr(s.trackingConfidence || 'unknown', 48, scrub) || 'unknown'
    };
  }

  function _sanitizeTogglesDiag(raw) {
    const tg = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    return {
      riddles: Boolean(tg.riddles),
      move: Boolean(tg.move),
      portal: Boolean(tg.portal),
      calm: Boolean(tg.calm),
      headShadow: Boolean(tg.headShadow),
      focusDuck: Boolean(tg.focusDuck),
      autoAnn: Boolean(tg.autoAnn),
      headset: ALLOWED_HEADSET_MODES.has(tg.headset) ? tg.headset : 'handsfree'
    };
  }

  function _sanitizeDetailedDiagnosticsObject(_d, parsed, scrubFn) {
    const base = _sanitizeSafeDiagnosticsObject(_d, parsed);
    if (!base) return null;
    const scrub = typeof scrubFn === 'function' ? scrubFn : (s) => String(s || '');
    const swIn = (parsed.sw && typeof parsed.sw === 'object' && !Array.isArray(parsed.sw)) ? parsed.sw : {};
    const eventsIn = Array.isArray(parsed.recentEvents) ? parsed.recentEvents.slice(-40) : [];
    const safeEvents = eventsIn.map((e) => _cleanStr(e, 160, scrub)).filter(Boolean);
    const out = {
      ...base,
      schema: 'detailed-v1',
      ua: _cleanStr(parsed.ua, 160, scrub),
      sw: {
        controlled: Boolean(swIn.controlled),
        version: _cleanStr(swIn.version || 'dev', 32, scrub) || 'dev'
      },
      audio: _sanitizeAudioDiag(parsed.audio, scrub),
      sensors: _sanitizeSensorsDiag(parsed.sensors, scrub),
      toggles: _sanitizeTogglesDiag(parsed.toggles),
      recentEvents: safeEvents
    };
    while (out.recentEvents.length > 0 && JSON.stringify(out).length > DETAILED_DIAG_MAX_BYTES) {
      out.recentEvents.shift();
    }
    return out;
  }

  function _countLangSysKeys(ttsMap, lang) {
    if (!ttsMap || typeof ttsMap !== 'object') return { total: 0, langSys: 0 };
    const prefix = `${lang || 'is'}|sys|`;
    const keys = Object.keys(ttsMap);
    let langSys = 0;
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].startsWith(prefix)) langSys++;
    }
    return { total: keys.length, langSys };
  }

  function _sensorAgeMs(nowMs, ts) {
    return (typeof ts === 'number' && Number.isFinite(ts) && ts > 0 && nowMs >= ts)
      ? Math.round(nowMs - ts)
      : -1;
  }

  function _buildDetailedTransmissibleDiagnostics(_d, scrubFn) {
    const base = JSON.parse(_buildTransmissibleDiagnostics(_d));
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    const ua = nav && nav.userAgent ? String(nav.userAgent).slice(0, 160) : '';
    const swControlled = Boolean(nav && nav.serviceWorker && nav.serviceWorker.controller);
    const verEl = (typeof document !== 'undefined' && document.getElementById) ? document.getElementById('appVersionBadge') : null;
    const appVersion = verEl && verEl.textContent ? verEl.textContent.trim() : 'dev';
    const ctx = typeof _d.get_audioCtx === 'function' ? _d.get_audioCtx() : null;
    const ss = (typeof window !== 'undefined' && window.speechSynthesis) ? window.speechSynthesis : null;
    const langPrefix = String(_d.state.lang || 'is').toLowerCase();
    let synthVoices = [];
    try {
      synthVoices = (ss && typeof ss.getVoices === 'function') ? (ss.getVoices() || []) : [];
    } catch (_) {
      synthVoices = [];
    }
    const langVoicesCount = synthVoices.filter((v) => v && v.lang && String(v.lang).toLowerCase().startsWith(langPrefix)).length;
    const bundle = _d.EMBEDDED_AUDIO || null;
    const ttsCounts = _countLangSysKeys(bundle && bundle.tts, langPrefix);
    const sfxKeysCount = (bundle && bundle.sfx && typeof bundle.sfx === 'object') ? Object.keys(bundle.sfx).length : 0;
    const lastSpeak = typeof _d.getLastSpeakDiag === 'function'
      ? _d.getLastSpeakDiag()
      : (_d._audioDirector && typeof _d._audioDirector.getLastSpeakDiag === 'function' ? _d._audioDirector.getLastSpeakDiag() : null);
    const pdr = typeof _d.get_indoorPdr === 'function' ? _d.get_indoorPdr() : null;
    const nowMs = typeof _d.nowPerf === 'function' ? _d.nowPerf() : Date.now();
    const diag = typeof _d.get_diag === 'function' ? _d.get_diag() : null;
    const recentEvents = (diag && typeof diag.getEvents === 'function') ? diag.getEvents().slice(-40) : [];
    const s = _d.state;
    const trackingConfidence = s.mode === 'indoor'
      ? `indoor(${s.indoorTrackingConfidence || s.posRecoveryReason || (s.running ? 'ok' : 'paused')})`
      : (s.mode === 'gps' ? `gps(lost=${Boolean(s.gpsSignalLost)})` : 'sim');
    const raw = {
      ...base,
      schema: 'detailed-v1',
      ua,
      sw: { controlled: swControlled, version: appVersion },
      audio: {
        ctxState: ctx ? ctx.state : 'idle',
        sampleRate: ctx && Number.isFinite(ctx.sampleRate) ? ctx.sampleRate : 0,
        voiceSpeaking: typeof _d.isVoiceSpeaking === 'function' ? Boolean(_d.isVoiceSpeaking()) : false,
        synthSpeaking: Boolean(ss && ss.speaking),
        synthPending: Boolean(ss && ss.pending),
        synthVoicesCount: synthVoices.length,
        synthLangVoicesCount: langVoicesCount,
        ttsKeysCount: ttsCounts.total,
        langSysKeysCount: ttsCounts.langSys,
        sfxKeysCount,
        lastSpeak: lastSpeak || undefined
      },
      sensors: {
        indoorHeadingMode: s.indoorHeadingMode || 'gyro',
        headingMode: s.headingMode || 'auto',
        indoorStepSens: s.indoorStepSens || 'medium',
        strideM: s.strideM,
        strideActiveSource: s.strideActiveSource || 'age_default',
        hasGyro: Boolean(pdr && pdr.hasGyro),
        gyroFrozen: Boolean(pdr && pdr.gyroFrozen),
        gyroBiasLearned: Boolean(pdr && pdr.gyroBiasLearned),
        magTrusted: Boolean(pdr && pdr._fs && pdr._fs.magTrusted),
        gyroBias: (pdr && pdr.gyroBias) ? pdr.gyroBias : { x: 0, y: 0, z: 0 },
        hasOrientationHeading: Boolean(s.hasOrientationHeading),
        hasAbsoluteCompass: Boolean(s.hasAbsoluteCompass),
        headingDeg: s.player && Number.isFinite(s.player.heading) ? Math.round(((s.player.heading % 360) + 360) % 360) : 0,
        indoorSteps: pdr && Number.isFinite(pdr.steps) ? pdr.steps : 0,
        motionEventCount: typeof _d.get_motionEventCount === 'function' ? _d.get_motionEventCount() : 0,
        lastMotionAgeMs: _sensorAgeMs(nowMs, s.lastMotionEventAt),
        lastGyroAgeMs: _sensorAgeMs(nowMs, s.lastGyroValidAt),
        lastOrientAgeMs: _sensorAgeMs(nowMs, s.lastOrientationAt),
        trackingConfidence
      },
      toggles: {
        riddles: typeof _d.isRiddlesActive === 'function' ? Boolean(_d.isRiddlesActive()) : false,
        move: typeof _d.isMovementChallengesActive === 'function' ? Boolean(_d.isMovementChallengesActive()) : false,
        portal: Boolean(_d.isHomePortalActive()),
        calm: Boolean(_d.chkCalmMode && _d.chkCalmMode.checked),
        headShadow: Boolean(_d.chkHeadShadow && _d.chkHeadShadow.checked),
        focusDuck: Boolean(_d.chkFocusDuck && _d.chkFocusDuck.checked),
        autoAnn: Boolean(_d.chkAutoAnnounce && _d.chkAutoAnnounce.checked),
        headset: s.headsetMode || 'handsfree'
      },
      recentEvents
    };
    const sanitized = _sanitizeDetailedDiagnosticsObject(_d, raw, scrubFn);
    return JSON.stringify(sanitized);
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
    sanitizeDetailedDiagnosticsObject(parsed, scrubFn) { return _sanitizeDetailedDiagnosticsObject(this.deps, parsed, scrubFn); }
    buildDetailedTransmissibleDiagnostics(scrubFn) { return _buildDetailedTransmissibleDiagnostics(this.deps, scrubFn); }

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

/**
 * @module game/ops-bug-reporter
 * Privacy-preserving bug report sanitizer, coordinate scrubber, pending queue (via storage.js), and submission.
 *
 * Extracted in Assignment 8D Wave 1 (ADR-001 flat two-tier UMD layout).
 * Exports:
 *   - createBugReporterController(deps) -> { scrubReportCoords, sanitizeBugReportPayload, loadPendingBugReports, savePendingBugReports, enqueuePendingBugReport, removePendingBugReportById, hasPendingBugReport, updateBetaBannerLabel, isValidBugReportAck, setReportStatus, submitBugReport, flushPendingBugReport, reset, dispose }
 */
(function (root) {
  'use strict';

  function createBugReporterController(deps) {
    if (!deps || typeof deps !== 'object') {
      throw new Error('createBugReporterController: deps object is required');
    }
    const {
      $, state, storage, safeStore, t, addLog, speakSystem, setTextIfChanged,
      BUG_REPORT_ENDPOINT, MAX_PENDING_BUG_REPORTS, PENDING_REPORT_KEY,
      buildTransmissibleDiagnostics, getGeneralPlatformCategory, inferReportCategory,
      isBrowsingMenus, nowEpoch, haptic, playHeadsetAck, sanitizeSafeDiagnosticsObject,
      buildDetailedTransmissibleDiagnostics, sanitizeDetailedDiagnosticsObject,
      getChkDetailedBugReport, getChkBetaDetailedBugReport, savePrefs,
      getBugReportNoteInput, getBetaReportNoteInput, getReportStatusText, getBetaReportStatusText,
      getBtnSendReport, getBtnBetaSendReport, getChkSrMode, recordDiag
    } = deps;

  function scrubReportCoords(str) {
    return String(str || '')
      // Encoded map-sharing links, URLs, and base64 JSON payloads (zero location-bearing links may leave the phone)
      .replace(/https?:\/\/\S+/gi, '[redacted-url]')
      .replace(/\b(?:share|route|zone)=[A-Za-z0-9_~.%-]{8,}/gi, '[redacted-share]')
      .replace(/\beyJ[A-Za-z0-9_=-]{8,}/g, '[redacted-token]')
      // geo: URI and URL-embedded coordinates (@64.14,-21.94, q=, ll=, center=, bbox=, mlat/mlon)
      .replace(/geo:\s*-?\d{1,2}[.,]\d+\s*[,;]\s*-?\d{1,3}[.,]\d+/gi, '[redacted-coords]')
      .replace(/(@|[?&](?:q|ll|sll|center|point|loc|bbox)=)-?\d{1,3}[.,]\d{2,}(?:\s*[,;+\s]\s*-?\d{1,3}[.,]\d{2,})+/gi, '$1[redacted-coords]')
      .replace(/([?&](?:mlat|mlon|lat|lon|lng)=)-?\d{1,3}[.,]\d+/gi, '$1[redacted]')
      // Degrees, minutes, seconds (DMS) with international, Icelandic (A/V), or Danish (Ø/V) compass letters
      .replace(/(?:\b[NSEWAVØ]\s*)?\d{1,3}\s*°\s*\d{1,2}\s*['′]\s*\d{1,2}(?:[.,]\d+)?\s*["″]?\s*[NSEWAVØ]?\b/gi, '[redacted-coords]')
      // Degrees and decimal minutes (DDM) e.g. "64° 08.796' N, 21° 56.556' W" or "N 64° 08,796 V"
      .replace(/(?:\b[NSEWAVØ]\s*)?\d{1,3}\s*°\s*\d{1,2}[.,]\d+\s*['′]?\s*[NSEWAVØ]?\b/gi, '[redacted-coords]')
      // Compass-letter decimal degrees (international N/S/E/W, Icelandic N/S/A/V, Danish N/S/Ø/V)
      .replace(/\b[NS]\s*\d{1,2}[.,]\d{2,}\s*°?\s*[,;/\s]+\s*[EWAVØ]\s*\d{1,3}[.,]\d{2,}\s*°?/gi, '[redacted-coords]')
      .replace(/\b\d{1,2}[.,]\d{2,}\s*°?\s*[NS]\s*[,;/\s]+\s*\d{1,3}[.,]\d{2,}\s*°?\s*[EWAVØ]\b/gi, '[redacted-coords]')
      .replace(/\b\d{1,3}[.,]\d{2,}\s*°?\s*[NSEWAVØ]\b/gi, '[redacted-coords]')
      // Plain decimal / decimal-comma / semicolon coordinate pairs
      .replace(/(^|[^0-9])-?\d{1,2}[.,]\d{3,}\s*[,;/\s]\s*-?\d{1,3}[.,]\d{3,}(?=$|[^0-9])/g, '$1[redacted-coords]')
      // Labelled coordinates (English, Icelandic, Danish)
      .replace(/\b(lat|lon|lng|latitude|longitude|breidd|lengd|bbox)\s*[:=]\s*-?\d{1,3}[.,]\d+(?:\s*,\s*-?\d{1,3}[.,]\d+)*/gi, '$1:[redacted]')
      // Private room/zone/route names
      .replace(/\b(room|zone|route)\s*[:=]\s*"[^"]*"/gi, '$1:[redacted]');
  }

  function parseSafeDiagnostics(rawDiag, sanitizeFn, onError) {
    if (typeof rawDiag === 'string' && rawDiag.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(rawDiag);
        return (parsed && parsed.schema === 'safe-v2') ? sanitizeFn(parsed) : null;
      } catch (err) {
        if (typeof onError === 'function') onError(err);
        return null;
      }
    }
    if (rawDiag && typeof rawDiag === 'object' && rawDiag.schema === 'safe-v2') {
      return sanitizeFn(rawDiag);
    }
    return null;
  }

  function isDetailedModeEnabled(explicitFlag) {
    if (typeof explicitFlag === 'boolean') return explicitFlag;
    const c1 = typeof getChkDetailedBugReport === 'function' ? getChkDetailedBugReport() : null;
    const c2 = typeof getChkBetaDetailedBugReport === 'function' ? getChkBetaDetailedBugReport() : null;
    return Boolean((c1 && c1.checked) || (c2 && c2.checked));
  }

  function parseDetailedDiagnostics(rawDiag, sanitizeFn, onError) {
    if (typeof sanitizeFn !== 'function') return null;
    if (typeof rawDiag === 'string' && rawDiag.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(rawDiag);
        return (parsed && parsed.schema === 'detailed-v1') ? sanitizeFn(parsed, scrubReportCoords) : null;
      } catch (err) {
        if (typeof onError === 'function') onError(err);
        return null;
      }
    }
    if (rawDiag && typeof rawDiag === 'object' && rawDiag.schema === 'detailed-v1') {
      return sanitizeFn(rawDiag, scrubReportCoords);
    }
    return null;
  }

  function sanitizeBugReportPayload(raw) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    const category = inferReportCategory(src.category, src.note);
    const detailed = Boolean(src.detailed);
    if (detailed) {
      const detDiagObj = parseDetailedDiagnostics(src.diagnostics, sanitizeDetailedDiagnosticsObject, (err) => {
        if (typeof recordDiag === 'function') {
          recordDiag('storage', `sanitizeBugReportPayload detailed parse failed: ${err && err.message ? err.message : String(err)}`);
        }
      });
      const detDiag = detDiagObj
        ? JSON.stringify(detDiagObj)
        : (typeof buildDetailedTransmissibleDiagnostics === 'function'
          ? buildDetailedTransmissibleDiagnostics(scrubReportCoords)
          : buildTransmissibleDiagnostics());
      const scrubbedNote = scrubReportCoords(String(src.note || '')).trim().slice(0, 300);
      return {
        clientId: String(src.clientId || `rep-${nowEpoch()}-${Math.random().toString(36).slice(2, 8)}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
        version: String(src.version || 'dev').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 32),
        lang: ['is', 'en', 'da'].includes(src.lang) ? src.lang : state.lang,
        mode: ['indoor', 'gps', 'sim'].includes(src.mode) ? src.mode : state.mode,
        srMode: Boolean(src.srMode),
        category,
        device: getGeneralPlatformCategory(),
        detailed: true,
        note: scrubbedNote || `category:${category}`,
        diagnostics: detDiag
      };
    }
    // Strict allowlist: never transmit unrestricted free-text notes, raw URLs, raw user-agent, private names, or unknown fields.
    const safeDiagObj = parseSafeDiagnostics(src.diagnostics, sanitizeSafeDiagnosticsObject, (err) => {
      if (typeof recordDiag === 'function') {
        recordDiag('storage', `sanitizeBugReportPayload diagnostics parse failed: ${err && err.message ? err.message : String(err)}`);
      }
    });
    const safeDiag = safeDiagObj ? JSON.stringify(safeDiagObj) : buildTransmissibleDiagnostics();
    return {
      clientId: String(src.clientId || `rep-${nowEpoch()}-${Math.random().toString(36).slice(2, 8)}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
      version: String(src.version || 'dev').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 32),
      lang: ['is', 'en', 'da'].includes(src.lang) ? src.lang : state.lang,
      mode: ['indoor', 'gps', 'sim'].includes(src.mode) ? src.mode : state.mode,
      srMode: Boolean(src.srMode),
      category,
      device: getGeneralPlatformCategory(),
      note: `category:${category}`,
      diagnostics: safeDiag
    };
  }

  let pendingBugReportsMem = null;

  function hasStoragePendingApi() {
    return Boolean(
      storage &&
      typeof storage.loadPendingReports === 'function' &&
      typeof storage.savePendingReports === 'function'
    );
  }

  function sanitizeReportList(rawList) {
    const arr = Array.isArray(rawList) ? rawList : (rawList && typeof rawList === 'object' ? [rawList] : []);
    return arr.filter((x) => x && typeof x === 'object').map((x) => sanitizeBugReportPayload(x));
  }

  function loadPendingBugReports() {
    try {
      if (hasStoragePendingApi()) {
        const clean = sanitizeReportList(storage.loadPendingReports());
        pendingBugReportsMem = clean;
        return clean;
      }
      const raw = safeStore.getItem(PENDING_REPORT_KEY);
      if (raw) {
        const clean = sanitizeReportList(JSON.parse(raw));
        pendingBugReportsMem = clean;
        return clean;
      }
    } catch (err) {
      if (typeof recordDiag === 'function') recordDiag('storage', `loadPendingBugReports failed: ${err && err.message ? err.message : String(err)}`);
    }
    return Array.isArray(pendingBugReportsMem) ? pendingBugReportsMem.map((x) => sanitizeBugReportPayload(x)) : [];
  }

  function savePendingBugReports(list) {
    const clean = Array.isArray(list) ? list.slice(0, MAX_PENDING_BUG_REPORTS).map((x) => sanitizeBugReportPayload(x)) : [];
    pendingBugReportsMem = clean;
    try {
      if (hasStoragePendingApi()) {
        const savedOk = storage.savePendingReports(clean);
        return { ok: true, durable: Boolean(savedOk) };
      }
      if (!clean.length) {
        safeStore.removeItem(PENDING_REPORT_KEY);
        return { ok: true, durable: true };
      }
      safeStore.setItem(PENDING_REPORT_KEY, JSON.stringify(clean));
      const durable = safeStore.getItem(PENDING_REPORT_KEY) !== null;
      return { ok: true, durable };
    } catch (err) {
      if (typeof recordDiag === 'function') recordDiag('storage', `savePendingBugReports failed: ${err && err.message ? err.message : String(err)}`);
      return { ok: false, durable: false };
    }
  }

  function enqueuePendingBugReport(payload) {
    const queue = loadPendingBugReports();
    const cleanPayload = sanitizeBugReportPayload(payload);
    const cid = cleanPayload.clientId;
    const existingIdx = cid ? queue.findIndex((item) => item && item.clientId === cid) : -1;
    if (existingIdx >= 0) {
      queue[existingIdx] = cleanPayload;
      return savePendingBugReports(queue);
    }
    // Never silently discard the oldest queued report when queue reaches capacity.
    if (queue.length >= MAX_PENDING_BUG_REPORTS) {
      return { ok: false, durable: false, reason: 'queue_full' };
    }
    queue.push(cleanPayload);
    return savePendingBugReports(queue);
  }

  function removePendingBugReportById(clientId) {
    if (!clientId) return;
    const queue = loadPendingBugReports().filter((item) => item && item.clientId !== clientId);
    savePendingBugReports(queue);
  }

  function hasPendingBugReport() {
    return loadPendingBugReports().length > 0;
  }

  function updateBetaBannerLabel() {
    const L = t();
    const count = loadPendingBugReports().length;
    let label = L.betaBannerSummary;
    if (count > 1 && typeof L.betaBannerPendingCount === 'function') {
      label = L.betaBannerPendingCount(count);
    } else if (count === 1) {
      label = L.betaBannerPending || L.betaBannerSummary;
    }
    const el = $('betaBannerSummary');
    if (el) setTextIfChanged(el, label);
  }

  function isValidBugReportAck(res, data) {
    if (!res || !res.ok) return false;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    if (data.ok !== true) return false;
    return typeof data.id === 'string' && data.id.trim().length > 0;
  }

  function setReportStatus(msg, statusEl, sysKeys = null) {
    const targetEl = statusEl || getReportStatusText();
    if (targetEl) setTextIfChanged(targetEl, msg);
    addLog(msg);
    speakSystem(msg, true, sysKeys);
  }

  let bugReportSending = false;

  function persistLocalNote(typedNote) {
    if (!typedNote) return;
    // Retain unrestricted notes strictly locally; only structured category + allowlisted diagnostics are transmitted
    const prev = storage.loadLocalNotes();
    const list = Array.isArray(prev) ? prev.slice(-9) : [];
    list.push({ at: nowEpoch(), note: typedNote });
    storage.saveLocalNotes(list);
  }

  function makeReportClientId() {
    return `rep-${nowEpoch()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function resolveReportPayload(typedNote, selectedCategory, detailedMode = false) {
    let payload = null;
    if (!typedNote && (!selectedCategory || selectedCategory === 'other')) {
      const queued = loadPendingBugReports();
      if (queued.length) payload = queued[0];
    }
    if (!payload || typeof payload !== 'object') {
      const verEl = $('appVersionBadge');
      const verStr = verEl && verEl.textContent ? verEl.textContent.trim() : 'dev';
      const useDetailed = Boolean(detailedMode);
      payload = {
        clientId: makeReportClientId(),
        version: verStr,
        lang: state.lang,
        mode: state.mode,
        srMode: !!(getChkSrMode() && getChkSrMode().checked),
        category: inferReportCategory(selectedCategory, typedNote),
        device: getGeneralPlatformCategory(),
        detailed: useDetailed,
        note: typedNote,
        diagnostics: useDetailed && typeof buildDetailedTransmissibleDiagnostics === 'function'
          ? buildDetailedTransmissibleDiagnostics(scrubReportCoords)
          : buildTransmissibleDiagnostics()
      };
    } else if (!payload.clientId) {
      payload.clientId = makeReportClientId();
    }
    // Always enforce explicit field allowlist and re-scrub before queuing or sending (covers legacy queued reports)
    return sanitizeBugReportPayload(payload);
  }

  function setSubmitButtonsDisabled(disabled) {
    const btn = getBtnSendReport();
    if (btn) btn.disabled = disabled;
    const betaBtn = getBtnBetaSendReport();
    if (betaBtn) betaBtn.disabled = disabled;
  }

  function reportQueueOutcome(enq, statusEl, noteEl, okMsg, failMsg, okKeys) {
    updateBetaBannerLabel();
    if (enq && enq.ok && enq.durable) {
      if (noteEl) noteEl.value = '';
      setReportStatus(okMsg, statusEl, okKeys);
    } else if (enq && enq.reason === 'queue_full') {
      setReportStatus(t().reportQueueFull, statusEl);
    } else {
      setReportStatus(failMsg, statusEl);
    }
  }

  async function postBugReport(payload) {
    const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
    try {
      const res = await fetch(BUG_REPORT_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: ctrl ? ctrl.signal : undefined
      });
      return res;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function isBrowserOffline() {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  }

  function handleSubmitSuccess(payload, data, noteEl, statusEl) {
    removePendingBugReportById(payload.clientId);
    updateBetaBannerLabel();
    if (noteEl) noteEl.value = '';
    haptic([20, 40, 20]);
    if (typeof playHeadsetAck === 'function') playHeadsetAck();
    setReportStatus(t().reportSentOk(String(data.id)), statusEl, ['report_sent']);
  }

  async function submitBugReport(noteEl, statusEl, categoryEl = null) {
    if (bugReportSending) return;
    const typedNote = noteEl ? String(noteEl.value || '').trim().slice(0, 300) : '';
    const selectedCategory = categoryEl && categoryEl.value ? String(categoryEl.value) : null;
    const detailedMode = isDetailedModeEnabled();
    persistLocalNote(typedNote);
    const payload = resolveReportPayload(typedNote, selectedCategory, detailedMode);

    if (isBrowserOffline()) {
      const enq = enqueuePendingBugReport(payload);
      reportQueueOutcome(enq, statusEl, noteEl, t().reportSavedOffline, t().msgSaveFailed, ['report_offline']);
      return;
    }

    bugReportSending = true;
    setSubmitButtonsDisabled(true);
    if (statusEl) setTextIfChanged(statusEl, t().reportSending);
    try {
      const res = await postBugReport(payload);
      if (res.status === 429) {
        enqueuePendingBugReport(payload);
        updateBetaBannerLabel();
        setReportStatus(t().reportRateLimited, statusEl);
        return;
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json().catch(() => null);
      if (!isValidBugReportAck(res, data)) {
        throw new Error('Invalid report acknowledgement');
      }
      handleSubmitSuccess(payload, data, noteEl, statusEl);
    } catch (_) {
      const enq = enqueuePendingBugReport(payload);
      reportQueueOutcome(enq, statusEl, null, t().reportSendFailed, t().msgSaveFailed, ['report_offline']);
    } finally {
      bugReportSending = false;
      setSubmitButtonsDisabled(false);
    }
  }

  function announceAutoSentReport(refId) {
    const L = t();
    const msg = L.reportAutoSent ? L.reportAutoSent(refId) : L.reportSentOk(refId);
    addLog(msg);
    if (!state.running && !isBrowsingMenus()) {
      const betaEl = getBetaReportStatusText();
      if (betaEl) setTextIfChanged(betaEl, msg);
      const statusEl = getReportStatusText();
      if (statusEl) setTextIfChanged(statusEl, msg);
    }
  }

  async function flushSinglePendingItem(rawItem) {
    if (!rawItem || typeof rawItem !== 'object') return 'continue';
    const item = sanitizeBugReportPayload(rawItem);
    try {
      const res = await postBugReport(item);
      // Permanently invalid 400 report must not block subsequent valid reports indefinitely
      if (res.status === 400) {
        removePendingBugReportById(item.clientId);
        updateBetaBannerLabel();
        return 'continue';
      }
      if (!res.ok) return 'break';
      const data = await res.json().catch(() => null);
      if (!isValidBugReportAck(res, data)) return 'break';
      removePendingBugReportById(item.clientId);
      updateBetaBannerLabel();
      announceAutoSentReport(String(data.id));
      return 'continue';
    } catch (_) {
      return 'break';
    }
  }

  async function flushPendingBugReport() {
    if (bugReportSending || !hasPendingBugReport() || isBrowserOffline()) return;
    const queue = loadPendingBugReports();
    if (!queue.length) return;
    bugReportSending = true;
    try {
      for (const rawItem of queue) {
        const step = await flushSinglePendingItem(rawItem);
        if (step === 'break') break;
      }
    } finally {
      bugReportSending = false;
    }
  }

  const boundListeners = [];
  let autoFlushTimer = null;

  function bindListener(target, type, handler) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, handler);
    boundListeners.push({ target, type, handler });
  }

  function detachListeners() {
    while (boundListeners.length > 0) {
      const entry = boundListeners.pop();
      if (entry.target && typeof entry.target.removeEventListener === 'function') {
        entry.target.removeEventListener(entry.type, entry.handler);
      }
    }
    if (autoFlushTimer !== null) {
      clearTimeout(autoFlushTimer);
      autoFlushTimer = null;
    }
  }

  if (typeof window !== 'undefined' && window.addEventListener) {
    bindListener(window, 'online', () => { flushPendingBugReport(); });
  }
  updateBetaBannerLabel();
  if (hasPendingBugReport() && !isBrowserOffline()) {
    autoFlushTimer = setTimeout(() => {
      autoFlushTimer = null;
      flushPendingBugReport();
    }, 1200);
  }

  const chkDet = typeof getChkDetailedBugReport === 'function' ? getChkDetailedBugReport() : null;
  const chkBetaDet = typeof getChkBetaDetailedBugReport === 'function' ? getChkBetaDetailedBugReport() : null;
  function syncDetailedCheckboxes(sourceEl) {
    const val = Boolean(sourceEl && sourceEl.checked);
    if (chkDet && chkDet !== sourceEl) chkDet.checked = val;
    if (chkBetaDet && chkBetaDet !== sourceEl) chkBetaDet.checked = val;
    if (typeof savePrefs === 'function') savePrefs();
  }
  bindListener(chkDet, 'change', () => syncDetailedCheckboxes(chkDet));
  bindListener(chkBetaDet, 'change', () => syncDetailedCheckboxes(chkBetaDet));
  bindListener(getBtnSendReport(), 'click', () => submitBugReport(getBugReportNoteInput(), getReportStatusText(), $('bugCategorySelect')));
  bindListener(getBtnBetaSendReport(), 'click', () => submitBugReport(getBetaReportNoteInput(), getBetaReportStatusText(), $('betaBugCategorySelect')));

    function reset() {
      detachListeners();
      pendingBugReportsMem = null;
      bugReportSending = false;
    }

    function dispose() {
      reset();
    }

    return {
      scrubReportCoords,
      sanitizeBugReportPayload,
      loadPendingBugReports,
      savePendingBugReports,
      enqueuePendingBugReport,
      removePendingBugReportById,
      hasPendingBugReport,
      updateBetaBannerLabel,
      isValidBugReportAck,
      setReportStatus,
      submitBugReport,
      flushPendingBugReport,
      reset,
      dispose
    };
  }

  const api = { createBugReporterController };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.OpsBugReporter = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

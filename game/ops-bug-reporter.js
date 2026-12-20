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

  function sanitizeBugReportPayload(raw) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    const category = inferReportCategory(src.category, src.note);
    // Strict allowlist: never transmit unrestricted free-text notes, raw URLs, raw user-agent, private names, or unknown fields.
    let safeDiagObj = null;
    if (typeof src.diagnostics === 'string' && src.diagnostics.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(src.diagnostics);
        if (parsed && parsed.schema === 'safe-v2') {
          safeDiagObj = sanitizeSafeDiagnosticsObject(parsed);
        }
      } catch (err) {
        if (typeof recordDiag === 'function') recordDiag('storage', `sanitizeBugReportPayload diagnostics parse failed: ${err && err.message ? err.message : String(err)}`);
      }
    } else if (src.diagnostics && typeof src.diagnostics === 'object' && src.diagnostics.schema === 'safe-v2') {
      safeDiagObj = sanitizeSafeDiagnosticsObject(src.diagnostics);
    }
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

  function loadPendingBugReports() {
    try {
      const raw = safeStore.getItem(PENDING_REPORT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const arr = Array.isArray(parsed) ? parsed : (parsed && typeof parsed === 'object' ? [parsed] : []);
        const clean = arr.filter((x) => x && typeof x === 'object').map((x) => sanitizeBugReportPayload(x));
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
  async function submitBugReport(noteEl, statusEl, categoryEl = null) {
    if (bugReportSending) return;
    const typedNote = noteEl ? String(noteEl.value || '').trim().slice(0, 300) : '';
    const selectedCategory = categoryEl && categoryEl.value ? String(categoryEl.value) : null;
    if (typedNote) {
      // Retain unrestricted notes strictly locally; only structured category + allowlisted diagnostics are transmitted
      const prev = storage.loadLocalNotes();
      const list = Array.isArray(prev) ? prev.slice(-9) : [];
      list.push({ at: nowEpoch(), note: typedNote });
      storage.saveLocalNotes(list);
    }
    let payload = null;
    if (!typedNote && (!selectedCategory || selectedCategory === 'other')) {
      const queued = loadPendingBugReports();
      if (queued.length) payload = queued[0];
    }
    if (!payload || typeof payload !== 'object') {
      const verEl = $('appVersionBadge');
      const verStr = verEl && verEl.textContent ? verEl.textContent.trim() : 'dev';
      payload = {
        clientId: `rep-${nowEpoch()}-${Math.random().toString(36).slice(2, 8)}`,
        version: verStr,
        lang: state.lang,
        mode: state.mode,
        srMode: !!(getChkSrMode() && getChkSrMode().checked),
        category: inferReportCategory(selectedCategory, typedNote),
        device: getGeneralPlatformCategory(),
        note: typedNote,
        diagnostics: buildTransmissibleDiagnostics()
      };
    } else if (!payload.clientId) {
      payload.clientId = `rep-${nowEpoch()}-${Math.random().toString(36).slice(2, 8)}`;
    }
    // Always enforce explicit field allowlist and re-scrub before queuing or sending (covers legacy queued reports)
    payload = sanitizeBugReportPayload(payload);

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const enq = enqueuePendingBugReport(payload);
      updateBetaBannerLabel();
      if (enq && enq.ok && enq.durable) {
        if (noteEl) noteEl.value = '';
        setReportStatus(t().reportSavedOffline, statusEl, ['report_offline']);
      } else if (enq && enq.reason === 'queue_full') {
        setReportStatus(t().reportQueueFull, statusEl);
      } else {
        setReportStatus(t().msgSaveFailed, statusEl);
      }
      return;
    }

    bugReportSending = true;
    if (getBtnSendReport()) getBtnSendReport().disabled = true;
    if (getBtnBetaSendReport()) getBtnBetaSendReport().disabled = true;
    if (statusEl) setTextIfChanged(statusEl, t().reportSending);
    const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
    try {
      const res = await fetch(BUG_REPORT_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: ctrl ? ctrl.signal : undefined
      });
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
      removePendingBugReportById(payload.clientId);
      updateBetaBannerLabel();
      if (noteEl) noteEl.value = '';
      haptic([20, 40, 20]);
      if (typeof playHeadsetAck === 'function') playHeadsetAck();
      const refId = String(data.id);
      setReportStatus(t().reportSentOk(refId), statusEl, ['report_sent']);
    } catch (_) {
      const enq = enqueuePendingBugReport(payload);
      updateBetaBannerLabel();
      if (enq && enq.reason === 'queue_full') {
        setReportStatus(t().reportQueueFull, statusEl);
      } else {
        setReportStatus((enq && enq.ok && enq.durable) ? t().reportSendFailed : t().msgSaveFailed, statusEl, (enq && enq.ok && enq.durable) ? ['report_offline'] : null);
      }
    } finally {
      if (timer) clearTimeout(timer);
      bugReportSending = false;
      if (getBtnSendReport()) getBtnSendReport().disabled = false;
      if (getBtnBetaSendReport()) getBtnBetaSendReport().disabled = false;
    }
  }

  async function flushPendingBugReport() {
    if (bugReportSending || !hasPendingBugReport()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const queue = loadPendingBugReports();
    if (!queue.length) return;
    bugReportSending = true;
    try {
      for (const rawItem of queue) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const item = sanitizeBugReportPayload(rawItem);
        const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
        try {
          const res = await fetch(BUG_REPORT_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(item),
            signal: ctrl ? ctrl.signal : undefined
          });
          // Permanently invalid 400 report must not block subsequent valid reports indefinitely
          if (res.status === 400) {
            removePendingBugReportById(item.clientId);
            updateBetaBannerLabel();
            continue;
          }
          if (!res.ok) break;
          const data = await res.json().catch(() => null);
          if (!isValidBugReportAck(res, data)) break;
          removePendingBugReportById(item.clientId);
          updateBetaBannerLabel();
          const refId = String(data.id);
          const msg = t().reportAutoSent ? t().reportAutoSent(refId) : t().reportSentOk(refId);
          addLog(msg);
          if (!state.running && !isBrowsingMenus()) {
            if (getBetaReportStatusText()) setTextIfChanged(getBetaReportStatusText(), msg);
            if (getReportStatusText()) setTextIfChanged(getReportStatusText(), msg);
          }
        } catch (_) {
          break;
        } finally {
          if (timer) clearTimeout(timer);
        }
      }
    } finally {
      bugReportSending = false;
    }
  }

  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('online', () => { flushPendingBugReport(); });
  }
  updateBetaBannerLabel();
  if (hasPendingBugReport() && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    setTimeout(() => { flushPendingBugReport(); }, 1200);
  }

  if (getBtnSendReport()) {
    getBtnSendReport().addEventListener('click', () => submitBugReport(getBugReportNoteInput(), getReportStatusText(), $('bugCategorySelect')));
  }
  if (getBtnBetaSendReport()) {
    getBtnBetaSendReport().addEventListener('click', () => submitBugReport(getBetaReportNoteInput(), getBetaReportStatusText(), $('betaBugCategorySelect')));
  }

    function reset() {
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

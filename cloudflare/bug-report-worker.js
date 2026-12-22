// Cloudflare Worker: Hljóðleit / SoundSeekers 1-Tap Error Report Relay
// Stores sanitized reports in free Cloudflare D1 (env.DB) and optionally forwards
// them to GitHub Issues when env.GITHUB_TOKEN + env.GITHUB_REPO are configured.

const ALLOWED_ORIGINS = new Set([
  'https://kelipeli.github.io',
  'https://soundseekers-v2-private.pages.dev',
  'http://127.0.0.1',
  'http://localhost'
]);

const MAX_BODY_BYTES = 16384;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX = 5;

const ALLOWED_CATEGORIES = new Set(['sound', 'movement', 'direction', 'screen_reader', 'gps', 'story', 'offline', 'freeze', 'other']);
const ALLOWED_PLATFORMS = new Set(['iOS', 'Android', 'Mobile', 'Browser']);
const ALLOWED_MODES = new Set(['indoor', 'gps', 'sim']);
const ALLOWED_AGES = new Set(['under6', 'age6to12', 'adult']);
const ALLOWED_TONES = new Set(['auto', 'kid', 'explorer']);
const ALLOWED_AUDIO_STATES = new Set(['running', 'suspended', 'interrupted', 'closed', 'idle']);
const ALLOWED_PERMS = new Set(['granted', 'denied', 'prompt', 'unsupported', 'unknown', 'pending']);
const ALLOWED_GPS_BUCKETS = new Set(['none', '<=10m', '11-30m', '>30m']);
const ALLOWED_EVENT_TAGS = new Set([
  'info', 'error', 'audio', 'gps', 'motion', 'sensor', 'story', 'riddle',
  'movement', 'boundary', 'storage', 'offline', 'permission', 'practice', 'tutorial', 'portal'
]);
const ALLOWED_SPEAK_PATHS = new Set(['none', 'sr_only', 'neural_pack', 'speech_synthesis']);
const ALLOWED_INDOOR_HEADING_MODES = new Set(['gyro', 'compass']);
const ALLOWED_HEADING_MODES = new Set(['compass', 'auto', 'course']);
const ALLOWED_STEP_SENS = new Set(['very_light', 'light', 'medium', 'firm']);
const ALLOWED_HEADSET_MODES = new Set(['handsfree', 'pausesafe', 'off']);

function getCorsOrigin(request) {
  const origin = request.headers.get('Origin') || '';
  if (!origin) return 'https://kelipeli.github.io';
  try {
    const u = new URL(origin);
    const base = u.protocol + '//' + u.hostname;
    if (ALLOWED_ORIGINS.has(origin) || ALLOWED_ORIGINS.has(base)) {
      return origin;
    }
  } catch (_) {}
  return '';
}

function corsHeaders(origin) {
  const h = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  };
  if (origin) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Methods'] = 'POST, GET, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Content-Type';
    h['Vary'] = 'Origin';
  }
  return h;
}

function scrubCoordinates(text) {
  return String(text || '')
    .replace(/https?:\/\/\S+/gi, '[redacted-url]')
    .replace(/\b(?:share|route|zone)=[A-Za-z0-9_~.%-]{8,}/gi, '[redacted-share]')
    .replace(/\beyJ[A-Za-z0-9_=-]{8,}/g, '[redacted-token]')
    .replace(/geo:\s*-?\d{1,2}[.,]\d+\s*[,;]\s*-?\d{1,3}[.,]\d+/gi, '[redacted-coords]')
    .replace(/(@|[?&](?:q|ll|sll|center|point|loc|bbox)=)-?\d{1,3}[.,]\d{2,}(?:\s*[,;+\s]\s*-?\d{1,3}[.,]\d{2,})+/gi, '$1[redacted-coords]')
    .replace(/([?&](?:mlat|mlon|lat|lon|lng)=)-?\d{1,3}[.,]\d+/gi, '$1[redacted]')
    .replace(/(?:\b[NSEWAVØ]\s*)?\d{1,3}\s*°\s*\d{1,2}\s*['′]\s*\d{1,2}(?:[.,]\d+)?\s*["″]?\s*[NSEWAVØ]?\b/gi, '[redacted-coords]')
    .replace(/(?:\b[NSEWAVØ]\s*)?\d{1,3}\s*°\s*\d{1,2}[.,]\d+\s*['′]?\s*[NSEWAVØ]?\b/gi, '[redacted-coords]')
    .replace(/\b[NS]\s*\d{1,2}[.,]\d{2,}\s*°?\s*[,;\/\s]+\s*[EWAVØ]\s*\d{1,3}[.,]\d{2,}\s*°?/gi, '[redacted-coords]')
    .replace(/\b\d{1,2}[.,]\d{2,}\s*°?\s*[NS]\s*[,;\/\s]+\s*\d{1,3}[.,]\d{2,}\s*°?\s*[EWAVØ]\b/gi, '[redacted-coords]')
    .replace(/\b\d{1,3}[.,]\d{2,}\s*°?\s*[NSEWAVØ]\b/gi, '[redacted-coords]')
    .replace(/(^|[^0-9])-?\d{1,2}[.,]\d{3,}\s*[,;\/\s]\s*-?\d{1,3}[.,]\d{3,}(?=$|[^0-9])/g, '$1[redacted-coords]')
    .replace(/\b(lat|lon|lng|latitude|longitude|breidd|lengd|bbox)\s*[:=]\s*-?\d{1,3}[.,]\d+(?:\s*,\s*-?\d{1,3}[.,]\d+)*/gi, '$1:[redacted]')
    .replace(/\b(room|zone|route)\s*[:=]\s*"[^"]*"/gi, '$1:[redacted]');
}

function cleanInt(val, minV, maxV, fallback = 0) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(minV, Math.min(maxV, Math.floor(n)));
}

function cleanNum(val, minV, maxV, decimals = 2, fallback = 0) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  const clamped = Math.max(minV, Math.min(maxV, n));
  const scale = Math.pow(10, decimals);
  return Math.round(clamped * scale) / scale;
}

function cleanStr(val, maxLen) {
  if (val === null || val === undefined) return '';
  return scrubCoordinates(String(val)).trim().slice(0, maxLen);
}

function buildSafeBaseObject(parsed) {
  const permsIn = (parsed.perms && typeof parsed.perms === 'object' && !Array.isArray(parsed.perms)) ? parsed.perms : {};
  const countsIn = (parsed.eventCounts && typeof parsed.eventCounts === 'object' && !Array.isArray(parsed.eventCounts)) ? parsed.eventCounts : {};
  const safeCounts = {};
  for (const k of Object.keys(countsIn)) {
    if (ALLOWED_EVENT_TAGS.has(k)) {
      const n = Number(countsIn[k]);
      if (Number.isFinite(n) && n >= 0) safeCounts[k] = Math.min(9999, Math.floor(n));
    }
  }
  return {
    schema: 'safe-v2',
    platform: ALLOWED_PLATFORMS.has(parsed.platform) ? parsed.platform : 'Browser',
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
    catchesTotal: cleanInt(parsed.catchesTotal, 0, 99999, 0),
    level: cleanInt(parsed.level, 1, 10, 1),
    eventCounts: safeCounts
  };
}

function sanitizeDetailedDiagnostics(parsed) {
  const base = buildSafeBaseObject(parsed);
  const swIn = (parsed.sw && typeof parsed.sw === 'object' && !Array.isArray(parsed.sw)) ? parsed.sw : {};
  const audioIn = (parsed.audio && typeof parsed.audio === 'object' && !Array.isArray(parsed.audio)) ? parsed.audio : {};
  const lsIn = (audioIn.lastSpeak && typeof audioIn.lastSpeak === 'object' && !Array.isArray(audioIn.lastSpeak)) ? audioIn.lastSpeak : {};
  const sensIn = (parsed.sensors && typeof parsed.sensors === 'object' && !Array.isArray(parsed.sensors)) ? parsed.sensors : {};
  const biasIn = (sensIn.gyroBias && typeof sensIn.gyroBias === 'object' && !Array.isArray(sensIn.gyroBias)) ? sensIn.gyroBias : {};
  const togIn = (parsed.toggles && typeof parsed.toggles === 'object' && !Array.isArray(parsed.toggles)) ? parsed.toggles : {};
  const eventsIn = Array.isArray(parsed.recentEvents) ? parsed.recentEvents.slice(-40) : [];
  const lsKeysIn = Array.isArray(lsIn.keys) ? lsIn.keys.slice(0, 8) : [];
  const out = {
    ...base,
    schema: 'detailed-v1',
    ua: cleanStr(parsed.ua, 160),
    sw: {
      controlled: Boolean(swIn.controlled),
      version: cleanStr(swIn.version || 'dev', 32) || 'dev'
    },
    audio: {
      ctxState: ALLOWED_AUDIO_STATES.has(audioIn.ctxState) ? audioIn.ctxState : 'idle',
      sampleRate: cleanInt(audioIn.sampleRate, 0, 192000, 0),
      voiceSpeaking: Boolean(audioIn.voiceSpeaking),
      synthSpeaking: Boolean(audioIn.synthSpeaking),
      synthPending: Boolean(audioIn.synthPending),
      synthVoicesCount: cleanInt(audioIn.synthVoicesCount, 0, 2000, 0),
      synthLangVoicesCount: cleanInt(audioIn.synthLangVoicesCount, 0, 500, 0),
      ttsKeysCount: cleanInt(audioIn.ttsKeysCount, 0, 20000, 0),
      langSysKeysCount: cleanInt(audioIn.langSysKeysCount, 0, 5000, 0),
      sfxKeysCount: cleanInt(audioIn.sfxKeysCount, 0, 5000, 0),
      lastSpeak: {
        path: ALLOWED_SPEAK_PATHS.has(lsIn.path) ? lsIn.path : 'none',
        reason: cleanStr(lsIn.reason || 'none', 40) || 'none',
        keys: lsKeysIn.map((k) => cleanStr(k, 40)).filter(Boolean),
        missingKey: lsIn.missingKey ? cleanStr(lsIn.missingKey, 48) : null,
        lang: ['is', 'en', 'da'].includes(lsIn.lang) ? lsIn.lang : null,
        atMs: cleanInt(lsIn.atMs, 0, 1e9, 0),
        error: lsIn.error ? cleanStr(lsIn.error, 60) : null
      }
    },
    sensors: {
      indoorHeadingMode: ALLOWED_INDOOR_HEADING_MODES.has(sensIn.indoorHeadingMode) ? sensIn.indoorHeadingMode : 'gyro',
      headingMode: ALLOWED_HEADING_MODES.has(sensIn.headingMode) ? sensIn.headingMode : 'auto',
      indoorStepSens: ALLOWED_STEP_SENS.has(sensIn.indoorStepSens) ? sensIn.indoorStepSens : 'medium',
      strideM: cleanNum(sensIn.strideM, 0.1, 2.5, 2, 0.52),
      strideActiveSource: cleanStr(sensIn.strideActiveSource || 'age_default', 24) || 'age_default',
      hasGyro: Boolean(sensIn.hasGyro),
      gyroFrozen: Boolean(sensIn.gyroFrozen),
      gyroBiasLearned: Boolean(sensIn.gyroBiasLearned),
      magTrusted: Boolean(sensIn.magTrusted),
      gyroBias: {
        x: cleanNum(biasIn.x, -10, 10, 3, 0),
        y: cleanNum(biasIn.y, -10, 10, 3, 0),
        z: cleanNum(biasIn.z, -10, 10, 3, 0)
      },
      hasOrientationHeading: Boolean(sensIn.hasOrientationHeading),
      hasAbsoluteCompass: Boolean(sensIn.hasAbsoluteCompass),
      headingDeg: cleanInt(sensIn.headingDeg, 0, 360, 0),
      indoorSteps: cleanInt(sensIn.indoorSteps, 0, 1000000, 0),
      motionEventCount: cleanInt(sensIn.motionEventCount, 0, 100000000, 0),
      lastMotionAgeMs: cleanInt(sensIn.lastMotionAgeMs, -1, 86400000, -1),
      lastGyroAgeMs: cleanInt(sensIn.lastGyroAgeMs, -1, 86400000, -1),
      lastOrientAgeMs: cleanInt(sensIn.lastOrientAgeMs, -1, 86400000, -1),
      trackingConfidence: cleanStr(sensIn.trackingConfidence || 'unknown', 48) || 'unknown'
    },
    toggles: {
      riddles: Boolean(togIn.riddles),
      move: Boolean(togIn.move),
      portal: Boolean(togIn.portal),
      calm: Boolean(togIn.calm),
      headShadow: Boolean(togIn.headShadow),
      focusDuck: Boolean(togIn.focusDuck),
      autoAnn: Boolean(togIn.autoAnn),
      headset: ALLOWED_HEADSET_MODES.has(togIn.headset) ? togIn.headset : 'handsfree'
    },
    recentEvents: eventsIn.map((e) => cleanStr(e, 160)).filter(Boolean)
  };
  while (out.recentEvents.length > 0 && JSON.stringify(out).length > 9500) {
    out.recentEvents.shift();
  }
  return JSON.stringify(out);
}

function sanitizeStructuredDiagnostics(rawDiag) {
  let parsed = null;
  if (typeof rawDiag === 'string') {
    try { parsed = JSON.parse(rawDiag); } catch (_) { parsed = null; }
  } else if (rawDiag && typeof rawDiag === 'object' && !Array.isArray(rawDiag)) {
    parsed = rawDiag;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return JSON.stringify({ schema: 'safe-v2', invalidInputRejected: true });
  }
  if (parsed.schema === 'detailed-v1') {
    return sanitizeDetailedDiagnostics(parsed);
  }
  return JSON.stringify(buildSafeBaseObject(parsed));
}

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function createGitHubIssue(env, report) {
  const token = env.GITHUB_TOKEN;
  const repo = env.GITHUB_REPO || 'Kelipeli/hljodleit';
  if (!token || !repo) return { created: false, reason: 'not_configured' };

  const titlePrefix = '[Report ' + report.version + ']';
  const shortNote = report.note ? report.note.slice(0, 72) : 'Diagnostics (' + report.lang + ', ' + report.mode + ')';
  const title = titlePrefix + ' ' + shortNote;

  const bodyLines = [
    '## Tester Error Report (' + report.id + ')',
    '- **App Version:** ' + report.version,
    '- **Language:** ' + report.lang,
    '- **Mode:** ' + report.mode,
    '- **Screen Reader Mode:** ' + (report.srMode ? 'ON' : 'OFF'),
    '- **Device:** ' + report.device,
    '- **Submitted (UTC):** ' + report.createdAt,
    '',
    '### Tester Note',
    report.note ? report.note : '_No note provided._',
    '',
    '### Sanitized Diagnostics',
    '```text',
    report.diagnostics,
    '```'
  ];

  const res = await fetch('https://api.github.com/repos/' + repo + '/issues', {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer ' + token,
      'Accept': 'application/vnd.github+json',
      'User-Agent': 'hljodleit-bug-report-worker/1.0',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      title,
      body: bodyLines.join('\n'),
      labels: ['tester-report']
    })
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    return { created: false, status: res.status, error: errText.slice(0, 200) };
  }
  const json = await res.json();
  return { created: true, number: json.number, url: json.html_url };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = getCorsOrigin(request);
    const headers = corsHeaders(origin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: origin ? 204 : 403, headers });
    }

    if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
      return new Response(JSON.stringify({
        ok: true,
        service: 'hljodleit-bug-report',
        githubForwarding: Boolean(env.GITHUB_TOKEN)
      }), { status: 200, headers });
    }

    if (request.method !== 'POST' || url.pathname !== '/report') {
      return new Response(JSON.stringify({ ok: false, error: 'Not found' }), { status: 404, headers });
    }

    if (!origin) {
      return new Response(JSON.stringify({ ok: false, error: 'Origin not allowed' }), { status: 403, headers });
    }

    const rawText = await request.text();
    if (!rawText || rawText.length > MAX_BODY_BYTES) {
      return new Response(JSON.stringify({ ok: false, error: 'Payload too large or empty' }), { status: 413, headers });
    }

    let payload;
    try {
      payload = JSON.parse(rawText);
    } catch (_) {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON' }), { status: 400, headers });
    }

    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const ipHash = (await sha256Hex(ip)).slice(0, 16);
    const nowMs = Date.now();

    if (!env.DB) {
      return new Response(JSON.stringify({ ok: false, error: 'Storage unavailable' }), { status: 503, headers });
    }

    const rawClientId = String(payload.clientId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
    const id = rawClientId || ('rpt-' + nowMs.toString(36) + '-' + Math.random().toString(36).slice(2, 6));

    if (rawClientId) {
      try {
        const existing = await env.DB.prepare(
          'SELECT id, github_issue_url FROM bug_reports WHERE id = ?'
        ).bind(id).first();
        if (existing && existing.id) {
          return new Response(JSON.stringify({
            ok: true,
            id: existing.id,
            duplicate: true,
            githubIssue: null
          }), { status: 200, headers });
        }
      } catch (_) {}
    }

    try {
      const sinceIso = new Date(nowMs - RATE_LIMIT_WINDOW_MS).toISOString();
      const cntRow = await env.DB.prepare(
        'SELECT COUNT(*) AS cnt FROM bug_reports WHERE ip_hash = ? AND created_at >= ?'
      ).bind(ipHash, sinceIso).first();
      if (cntRow && Number(cntRow.cnt) >= RATE_LIMIT_MAX) {
        return new Response(JSON.stringify({ ok: false, error: 'Too many reports, please wait a few minutes' }), { status: 429, headers });
      }
    } catch (_) {}

    const rawCat = String(payload.category || (typeof payload.note === 'string' && payload.note.startsWith('category:') ? payload.note.slice(9) : '') || 'other').trim().toLowerCase();
    const safeCategory = ALLOWED_CATEGORIES.has(rawCat) ? rawCat : 'other';
    const isDetailed = payload.detailed === true;
    const safeNote = isDetailed
      ? (scrubCoordinates(String(payload.note || '')).trim().slice(0, 300) || ('category:' + safeCategory))
      : ('category:' + safeCategory);
    const report = {
      id,
      createdAt: new Date(nowMs).toISOString(),
      version: String(payload.version || 'unknown').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 32) || 'unknown',
      lang: ['is', 'en', 'da'].includes(payload.lang) ? payload.lang : 'is',
      mode: ALLOWED_MODES.has(payload.mode) ? payload.mode : 'indoor',
      srMode: Boolean(payload.srMode),
      device: ALLOWED_PLATFORMS.has(payload.device) ? payload.device : 'Browser',
      note: scrubCoordinates(safeNote),
      diagnostics: scrubCoordinates(sanitizeStructuredDiagnostics(payload.diagnostics))
    };

    if (!report.diagnostics && !report.note) {
      return new Response(JSON.stringify({ ok: false, error: 'Empty report' }), { status: 400, headers });
    }

    try {
      await env.DB.prepare(
        'INSERT INTO bug_reports (id, created_at, ip_hash, version, lang, mode, sr_mode, device, note, diagnostics, github_issue_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).bind(
        report.id,
        report.createdAt,
        ipHash,
        report.version,
        report.lang,
        report.mode,
        report.srMode ? 1 : 0,
        report.device,
        report.note,
        report.diagnostics,
        ''
      ).run();
    } catch (dbErr) {
      return new Response(JSON.stringify({ ok: false, error: 'Storage error' }), { status: 500, headers });
    }

    let ghResult = { created: false };
    try {
      ghResult = await createGitHubIssue(env, report);
      if (ghResult.created && ghResult.url) {
        await env.DB.prepare('UPDATE bug_reports SET github_issue_url = ? WHERE id = ?')
          .bind(ghResult.url, report.id)
          .run()
          .catch(() => {});
      }
    } catch (err) {
      ghResult = { created: false, error: String(err && err.message || err).slice(0, 120) };
    }

    return new Response(JSON.stringify({
      ok: true,
      id: report.id,
      githubIssue: ghResult.created ? ghResult.number : null
    }), { status: 201, headers });
  }
};

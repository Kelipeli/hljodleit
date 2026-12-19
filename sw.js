const CACHE_NAME = 'hljodleit-pwa-v5';
const AUDIO_CACHE_NAME = 'hljodleit-audio-v5';
const AUDIO_PACK_META = {};
const NETWORK_TIMEOUT_MS = 2500;
const CORE_ASSETS = [
  './index.html'
];
const OPTIONAL_ASSETS = [
  './motion-lab.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './HOW_TO_PLAY_IS.txt',
  './HOW_TO_PLAY_EN.txt',
  './HOW_TO_PLAY_DA.txt'
];

function isValidJsonResponse(res) {
  if (!res || !res.ok) return false;
  const ct = res.headers && typeof res.headers.get === 'function'
    ? String(res.headers.get('content-type') || '').toLowerCase()
    : '';
  // Allow empty content-type only when test/local server omits it, but reject HTML captive-portal responses
  if (ct.includes('text/html')) return false;
  return !ct || ct.includes('json') || ct.includes('octet-stream') || ct.includes('text/plain');
}

async function sha256HexBytes(buf) {
  if (typeof crypto === 'undefined' || !crypto.subtle || typeof crypto.subtle.digest !== 'function') return null;
  const digest = await crypto.subtle.digest('SHA-256', buf);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

const IN_FLIGHT_WARM = new Map();
const AUDIO_ASSET_RE = /(audio_(?:sfx|is|en|da|bundle)\.json|audio_packs_manifest\.json|audio_[a-z0-9_]+\.pack\.(?:bin|json))(?:\?|$)/;

function isValidAudioAssetContentType(res, isBinary) {
  if (!res || !res.ok) return false;
  const ct = res.headers && typeof res.headers.get === 'function'
    ? String(res.headers.get('content-type') || '').toLowerCase()
    : '';
  if (ct.includes('text/html')) return false;
  if (isBinary) return !ct || ct.includes('octet-stream') || ct.includes('audio') || ct.includes('binary');
  return !ct || ct.includes('json') || ct.includes('octet-stream') || ct.includes('text/plain');
}

async function isValidAudioPackResponse(res, packUrl = '') {
  const u = String(packUrl || (res && res.url) || '');
  const packMatch = u.match(AUDIO_ASSET_RE);
  const packName = packMatch ? packMatch[1] : '';
  const isBinary = packName.endsWith('.pack.bin');
  if (!isValidAudioAssetContentType(res, isBinary)) return false;
  try {
    const meta = (packName && AUDIO_PACK_META && AUDIO_PACK_META[packName]) ? AUDIO_PACK_META[packName] : null;
    if (isBinary) {
      if (typeof res.clone !== 'function') return true;
      const buf = await res.clone().arrayBuffer();
      if (!buf || buf.byteLength <= 0) return false;
      if (meta && meta.byteLength && buf.byteLength !== meta.byteLength) return false;
      if (meta && meta.sha256 && typeof crypto !== 'undefined' && crypto.subtle) {
        const actualSha = await sha256HexBytes(buf);
        if (!actualSha || actualSha !== meta.sha256) return false;
      }
      return true;
    }
    if (typeof res.clone === 'function' && typeof res.json === 'function') {
      if (meta && (meta.sha256 || meta.byteLength)) {
        let rawBuf = null;
        const hashClone = res.clone();
        if (typeof hashClone.arrayBuffer === 'function') {
          rawBuf = await hashClone.arrayBuffer();
        } else if (typeof hashClone.text === 'function' && typeof TextEncoder === 'function') {
          rawBuf = new TextEncoder().encode(await hashClone.text());
        }
        if (!rawBuf) return false;
        if (meta.byteLength && rawBuf.byteLength !== meta.byteLength) return false;
        if (meta.sha256 && typeof crypto !== 'undefined' && crypto.subtle) {
          const actualSha = await sha256HexBytes(rawBuf);
          if (!actualSha || actualSha !== meta.sha256) return false;
        }
      }
      const parsed = await res.clone().json();
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
      if (packName === 'audio_packs_manifest.json') {
        return parsed.format === 'hljodleit-bin-manifest-v1' && Array.isArray(parsed.packs) && parsed.packs.length > 0;
      }
      if (packName.endsWith('.pack.json')) {
        if (parsed.format !== 'hljodleit-bin-v1' || !parsed.entries || typeof parsed.entries !== 'object') return false;
        const keys = Object.keys(parsed.entries);
        if (!keys.length || (meta && meta.minKeys && keys.length < meta.minKeys)) return false;
        const maxLen = Number(parsed.byteLength) || 0;
        if (maxLen <= 0) return false;
        return keys.every((k) => {
          const sp = parsed.entries[k];
          return Array.isArray(sp) && sp.length >= 2 && sp[0] >= 0 && sp[1] > 0 && (sp[0] + sp[1]) <= maxLen;
        });
      }
      const minValLen = (meta && meta.minKeys) ? 64 : 1;
      const allValuesValid = (mapObj, keys) => keys.every((k) => {
        const v = mapObj[k];
        return typeof v === 'string' && v.trim().length >= minValLen;
      });
      if (packName === 'audio_sfx.json') {
        const sfxMap = parsed.sfx;
        if (!sfxMap || typeof sfxMap !== 'object' || Array.isArray(sfxMap)) return false;
        const keys = Object.keys(sfxMap);
        if (keys.length === 0) return false;
        if (meta && meta.minKeys && keys.length < meta.minKeys) return false;
        return allValuesValid(sfxMap, keys);
      }
      const langMatch = packName.match(/^audio_(is|en|da)\.json$/);
      if (langMatch) {
        const prefix = langMatch[1] + '|';
        const ttsMap = parsed.tts;
        if (!ttsMap || typeof ttsMap !== 'object' || Array.isArray(ttsMap)) return false;
        const keys = Object.keys(ttsMap);
        if (keys.length === 0) return false;
        if (meta && meta.minKeys && keys.length < meta.minKeys) return false;
        if (!keys.every((k) => k.startsWith(prefix))) return false;
        return allValuesValid(ttsMap, keys);
      }
      const hasSfx = Boolean(parsed.sfx && typeof parsed.sfx === 'object' && Object.keys(parsed.sfx).length > 0 && allValuesValid(parsed.sfx, Object.keys(parsed.sfx)));
      const hasTts = Boolean(parsed.tts && typeof parsed.tts === 'object' && Object.keys(parsed.tts).length > 0 && allValuesValid(parsed.tts, Object.keys(parsed.tts)));
      return hasSfx || hasTts;
    }
    return true;
  } catch (_) {
    return false;
  }
}

// Per-pack cache replacement: only evict the specific pack URL from older audio caches once a valid
// replacement is stored, and only delete an old audio cache when it no longer holds any needed packs.
async function cleanupReplacedPackInOldCaches(packReqOrUrl) {
  try {
    const keys = await caches.keys();
    const oldKeys = keys.filter((k) => k.startsWith('hljodleit-audio-') && k !== AUDIO_CACHE_NAME);
    await Promise.all(oldKeys.map(async (k) => {
      const oldCache = await caches.open(k);
      if (packReqOrUrl && typeof oldCache.delete === 'function') {
        await oldCache.delete(packReqOrUrl, { ignoreSearch: true }).catch(() => {});
      }
      if (typeof oldCache.keys === 'function') {
        const remaining = await oldCache.keys();
        if (!remaining || remaining.length === 0) {
          await caches.delete(k);
        }
      }
    }));
  } catch (_) {}
}

async function matchFallbackOldAudioCache(req) {
  try {
    const keys = await caches.keys();
    const oldAudioKeys = keys.filter((k) => k.startsWith('hljodleit-audio-') && k !== AUDIO_CACHE_NAME);
    for (const k of oldAudioKeys) {
      const oldCache = await caches.open(k);
      const hit = await oldCache.match(req, { ignoreSearch: true });
      if (hit) return hit;
    }
  } catch (_) {}
  return null;
}

async function notifyClients(payload) {
  try {
    if (!self.clients || typeof self.clients.matchAll !== 'function') return;
    const list = await self.clients.matchAll({ includeUncontrolled: true });
    for (const c of list) {
      if (c && typeof c.postMessage === 'function') c.postMessage(payload);
    }
  } catch (_) {}
}

async function warmSingleAudioUrl(cache, rawUrl) {
  if (IN_FLIGHT_WARM.has(rawUrl)) return IN_FLIGHT_WARM.get(rawUrl);
  const p = (async () => {
    const existing = await cache.match(rawUrl, { ignoreSearch: true });
    if (existing && await isValidAudioPackResponse(existing, rawUrl)) {
      await cleanupReplacedPackInOldCaches(rawUrl);
      return { url: rawUrl, ok: true, cached: true, quotaExceeded: false };
    }
    if (existing && typeof cache.delete === 'function') {
      await cache.delete(rawUrl, { ignoreSearch: true }).catch(() => {});
    }
    let res;
    let ac = null;
    let timerId = null;
    try {
      const fetchOpts = {};
      if (typeof AbortController === 'function' && typeof setTimeout === 'function') {
        ac = new AbortController();
        fetchOpts.signal = ac.signal;
        timerId = setTimeout(() => { try { ac.abort(); } catch (_) {} }, 15000);
      }
      res = await fetch(rawUrl, fetchOpts);
    } catch (netErr) {
      return { url: rawUrl, ok: false, reason: 'network_error', quotaExceeded: false };
    } finally {
      if (timerId !== null && typeof clearTimeout === 'function') clearTimeout(timerId);
    }
    if (!await isValidAudioPackResponse(res, rawUrl)) {
      return { url: rawUrl, ok: false, reason: 'invalid_pack', quotaExceeded: false };
    }
    try {
      await cache.put(rawUrl, res.clone());
      // Verify cached pack can be read back cleanly before claiming offline readiness.
      const readBack = await cache.match(rawUrl, { ignoreSearch: true });
      if (!readBack) {
        return { url: rawUrl, ok: false, reason: 'readback_failed', quotaExceeded: false };
      }
      await cleanupReplacedPackInOldCaches(rawUrl);
      return { url: rawUrl, ok: true, cached: false, quotaExceeded: false };
    } catch (err) {
      const isQuota = Boolean(err && (err.name === 'QuotaExceededError' || /quota/i.test(String(err.message || ''))));
      return { url: rawUrl, ok: false, reason: isQuota ? 'quota_exceeded' : 'cache_write_failed', quotaExceeded: isQuota };
    }
  })().finally(() => {
    IN_FLIGHT_WARM.delete(rawUrl);
  });
  IN_FLIGHT_WARM.set(rawUrl, p);
  return p;
}

async function warmAudioUrls(urls, meta) {
  const lang = meta && meta.lang ? String(meta.lang) : null;
  const requestId = meta && meta.requestId !== undefined ? meta.requestId : null;
  if (!Array.isArray(urls) || !urls.length) return { ok: true, lang, requestId, completedCount: 0, totalCount: 0, failedUrls: [], quotaExceeded: false };
  const validUrls = urls.filter((u) => typeof u === 'string' && AUDIO_ASSET_RE.test(u));
  if (!validUrls.length) return { ok: true, lang, requestId, completedCount: 0, totalCount: 0, failedUrls: [], quotaExceeded: false };
  const cache = await caches.open(AUDIO_CACHE_NAME);
  let completedCount = 0;
  let quotaExceeded = false;
  const failedUrls = [];
  for (let i = 0; i < validUrls.length; i++) {
    const u = validUrls[i];
    const r = await warmSingleAudioUrl(cache, u);
    if (r.ok) {
      completedCount++;
    } else {
      failedUrls.push({ url: u, reason: r.reason || 'failed' });
      if (r.quotaExceeded) quotaExceeded = true;
    }
    await notifyClients({
      type: 'OFFLINE_PREP_PROGRESS',
      lang,
      requestId,
      url: u,
      completedCount,
      totalCount: validUrls.length,
      failedCount: failedUrls.length,
      quotaExceeded
    });
  }
  const summary = {
    type: 'OFFLINE_PREP_RESULT',
    lang,
    requestId,
    ok: failedUrls.length === 0,
    completedCount,
    totalCount: validUrls.length,
    failedUrls,
    quotaExceeded
  };
  await notifyClients(summary);
  return summary;
}

const VERIFIED_AUDIO_CACHE_PATHS = new Set();

async function isValidAppShellResponse(res, pathname) {
  if (!res || !res.ok) return false;
  // Reject unexpected cross-origin redirects (e.g., captive portals or SSO sign-in pages)
  if (res.redirected && res.url && self.location && self.location.origin) {
    try {
      const finalUrl = new URL(res.url);
      if (finalUrl.origin !== self.location.origin) return false;
    } catch (_) {
      return false;
    }
  }
  const lowerPath = String(pathname || '').toLowerCase();
  const isHtmlShell = lowerPath === '/' || lowerPath.endsWith('/') || lowerPath.endsWith('/index.html') || lowerPath === './' || lowerPath === './index.html';
  if (isHtmlShell) {
    const ct = res.headers && typeof res.headers.get === 'function' ? String(res.headers.get('content-type') || '').toLowerCase() : '';
    if (ct && !ct.includes('text/html') && !ct.includes('application/xhtml')) return false;
    try {
      const html = await res.clone().text();
      if (!html || html.length < 200) return false;
      const hasMarkers = html.includes('id="mainPlayCard"') && html.includes('id="srLive"');
      const hasBrand = /hlj[oó][dð]leit|soundseekers/i.test(html);
      return Boolean(hasMarkers && hasBrand);
    } catch (_) {
      return false;
    }
  }
  if (lowerPath.endsWith('/manifest.json') || lowerPath === './manifest.json') {
    const ct = res.headers && typeof res.headers.get === 'function' ? String(res.headers.get('content-type') || '').toLowerCase() : '';
    if (ct.includes('text/html')) return false;
    try {
      const obj = await res.clone().json();
      return Boolean(obj && typeof obj === 'object' && obj.name && obj.start_url);
    } catch (_) {
      return false;
    }
  }
  if (lowerPath.endsWith('.js') || lowerPath.endsWith('.mjs')) {
    const ct = res.headers && typeof res.headers.get === 'function' ? String(res.headers.get('content-type') || '').toLowerCase() : '';
    if (ct.includes('text/html')) return false;
    try {
      const body = await res.clone().text();
      if (/^\s*<!doctype\s+html|^\s*<html[\s>]/i.test(body)) return false;
    } catch (_) {
      return false;
    }
    return true;
  }
  if (lowerPath.endsWith('.png')) {
    const ct = res.headers && typeof res.headers.get === 'function' ? String(res.headers.get('content-type') || '').toLowerCase() : '';
    if (ct && !ct.includes('image/')) return false;
    return true;
  }
  if (lowerPath.endsWith('.txt')) {
    const ct = res.headers && typeof res.headers.get === 'function' ? String(res.headers.get('content-type') || '').toLowerCase() : '';
    if (ct.includes('text/html')) return false;
    return true;
  }
  if (lowerPath.endsWith('.html')) {
    const ct = res.headers && typeof res.headers.get === 'function' ? String(res.headers.get('content-type') || '').toLowerCase() : '';
    if (ct && !ct.includes('text/html') && !ct.includes('application/xhtml')) return false;
    try {
      const html = await res.clone().text();
      if (!html || html.length < 100) return false;
      return /hlj[oó][dð]leit|soundseekers|motion lab/i.test(html);
    } catch (_) {
      return false;
    }
  }
  return true;
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME)
      .then(async (c) => {
        // Core app shell MUST succeed AND pass validation before activating (rejects captive portals / truncated HTML).
        await Promise.all(CORE_ASSETS.map(async (url) => {
          const req = typeof Request === 'function' ? new Request(url, { cache: 'reload' }) : url;
          const res = await fetch(req);
          if (!res || !res.ok) throw new Error('Core asset fetch failed: ' + url);
          const okShell = await isValidAppShellResponse(res, url);
          if (!okShell) throw new Error('Invalid core asset response: ' + url);
          await c.put(url, res);
        }));
        await Promise.allSettled(OPTIONAL_ASSETS.map(async (url) => {
          const res = await fetch(url);
          if (res && res.ok && await isValidAppShellResponse(res, url)) {
            await c.put(url, res);
          }
        }));
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          // Preserve prior hljodleit-audio-* caches until a fresh validated audio pack is written to AUDIO_CACHE_NAME
          .filter((k) => k.startsWith('hljodleit-') && !k.startsWith('hljodleit-audio-') && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (e) => {
  if (!e.data) return;
  if (e.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (e.data.type === 'WARM_AUDIO' && Array.isArray(e.data.urls)) {
    const p = warmAudioUrls(e.data.urls, { lang: e.data.lang || null, requestId: e.data.requestId }).catch(() => {});
    if (typeof e.waitUntil === 'function') e.waitUntil(p);
  }
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  let reqUrl;
  try {
    reqUrl = new URL(e.request.url);
  } catch (_) {
    return;
  }
  if (reqUrl.origin !== self.location.origin) return;
  if (reqUrl.searchParams && reqUrl.searchParams.has('online_check')) return;

  // Serve split binary/JSON audio packs cache-first from content-hashed AUDIO_CACHE_NAME;
  // verify cached integrity against manifest checksums once per SW lifetime (detects same-length corruption)
  // and validate replacements before deleting previous working copies.
  if (AUDIO_ASSET_RE.test(reqUrl.pathname)) {
    e.respondWith(
      caches.open(AUDIO_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(e.request, { ignoreSearch: true });
        if (cached) {
          if (VERIFIED_AUDIO_CACHE_PATHS.has(reqUrl.pathname)) {
            return cached;
          }
          const cachedValid = await isValidAudioPackResponse(cached.clone(), reqUrl.pathname);
          if (cachedValid) {
            VERIFIED_AUDIO_CACHE_PATHS.add(reqUrl.pathname);
            return cached;
          }
          // Corrupt cached pack detected: remove it and repair only this pack from network/fallback
          VERIFIED_AUDIO_CACHE_PATHS.delete(reqUrl.pathname);
          try { await cache.delete(e.request, { ignoreSearch: true }); } catch (_) {}
        }
        try {
          const res = await fetch(e.request);
          if (await isValidAudioPackResponse(res, reqUrl.pathname)) {
            VERIFIED_AUDIO_CACHE_PATHS.add(reqUrl.pathname);
            const writePromise = cache.put(e.request, res.clone())
              .then(() => cleanupReplacedPackInOldCaches(e.request))
              .catch((err) => {
                const isQuota = Boolean(err && (err.name === 'QuotaExceededError' || /quota/i.test(String(err.message || ''))));
                return notifyClients({ type: 'OFFLINE_PREP_RESULT', ok: false, url: reqUrl.pathname, quotaExceeded: isQuota, failedUrls: [{ url: reqUrl.pathname, reason: isQuota ? 'quota_exceeded' : 'cache_write_failed' }] });
              });
            if (typeof e.waitUntil === 'function') e.waitUntil(writePromise);
            else await writePromise;
            return res;
          }
          // Reject corrupt/malformed network replacement: fall back to last valid cached pack, never serve corrupt bytes as 200 OK
          const fallbackInvalid = await matchFallbackOldAudioCache(e.request);
          if (fallbackInvalid && await isValidAudioPackResponse(fallbackInvalid.clone(), reqUrl.pathname)) {
            return fallbackInvalid;
          }
          return new Response('Corrupt audio pack rejected', { status: 503, statusText: 'Service Unavailable' });
        } catch (_) {
          const fallbackOld = await matchFallbackOldAudioCache(e.request);
          if (fallbackOld && await isValidAudioPackResponse(fallbackOld.clone(), reqUrl.pathname)) {
            return fallbackOld;
          }
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        }
      })
    );
    return;
  }

  async function matchFromAppCache(req) {
    const cache = await caches.open(CACHE_NAME);
    const direct = await cache.match(req);
    if (direct) return direct;
    const ignoreQuery = await cache.match(req, { ignoreSearch: true });
    if (ignoreQuery) return ignoreQuery;
    if (req.mode === 'navigate') {
      const fallbackDoc = (await cache.match('./index.html')) || (await cache.match('./'));
      if (fallbackDoc) return fallbackDoc;
    }
    return null;
  }

  e.respondWith((async () => {
    const cached = await matchFromAppCache(e.request).catch(() => null);
    const isMainAppNav = e.request.mode === 'navigate' && (reqUrl.pathname.endsWith('/') || reqUrl.pathname.endsWith('/index.html'));
    const checkPath = isMainAppNav ? './index.html' : reqUrl.pathname;
    const networkPromise = fetch(e.request).then(async (res) => {
      if (res && res.ok) {
        const valid = await isValidAppShellResponse(res, checkPath);
        if (!valid) return null;
        // Strip private query parameters when caching main app shell
        const cacheKey = isMainAppNav ? './index.html' : (reqUrl.search ? reqUrl.pathname : e.request);
        const writeP = caches.open(CACHE_NAME).then((c) => c.put(cacheKey, res.clone())).catch(() => {});
        if (typeof e.waitUntil === 'function') e.waitUntil(writeP);
        else await writeP;
        return res;
      }
      return null;
    });

    if (cached) {
      let timerId = null;
      const guardedNet = networkPromise.then(
        (res) => {
          if (timerId !== null && typeof clearTimeout === 'function') clearTimeout(timerId);
          return (res && res.ok) ? res : cached;
        },
        () => {
          if (timerId !== null && typeof clearTimeout === 'function') clearTimeout(timerId);
          return cached;
        }
      );
      if (typeof e.waitUntil === 'function') e.waitUntil(guardedNet);
      if (typeof setTimeout === 'function') {
        const timeoutPromise = new Promise((resolve) => {
          timerId = setTimeout(() => resolve(cached), NETWORK_TIMEOUT_MS);
        });
        return Promise.race([guardedNet, timeoutPromise]);
      }
      return guardedNet;
    }

    try {
      const netRes = await networkPromise;
      if (netRes) return netRes;
      return new Response('Offline', { status: 503, statusText: 'Offline' });
    } catch (_) {
      return new Response('Offline', { status: 503, statusText: 'Offline' });
    }
  })());
});

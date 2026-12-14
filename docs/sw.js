const CACHE_NAME = 'hljodleit-pwa-v1.26.4';
const AUDIO_CACHE_NAME = 'hljodleit-audio-v2-49b3aaacd3';
const AUDIO_PACK_META = {"audio_da.json":{"minKeys":505,"sha256":"be64a13125c1eab7f4612ed80de2cb5cef3b5ca763b3d28f29ee7da6220e3eb2"},"audio_en.json":{"minKeys":505,"sha256":"302ac8277bb524b4518f9c4d7023bc260837de4346ad64611e64725aa0bcd8a4"},"audio_is.json":{"minKeys":505,"sha256":"3f004b8bb2eece4d3cc310723c3c7050836f8df0eb9c8d4cfd8d6621ec1ddcac"},"audio_sfx.json":{"minKeys":7,"sha256":"887785ec05ce4433408fb3f99bab63555e4df167e4895f63e3c5393b232a827a"}};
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

async function isValidAudioPackResponse(res, packUrl = '') {
  if (!isValidJsonResponse(res)) return false;
  try {
    if (typeof res.clone === 'function' && typeof res.json === 'function') {
      const u = String(packUrl || (res && res.url) || '');
      const packMatch = u.match(/(audio_(?:sfx|is|en|da)\.json)(?:\?|$)/);
      const packName = packMatch ? packMatch[1] : '';
      const meta = (packName && AUDIO_PACK_META && AUDIO_PACK_META[packName]) ? AUDIO_PACK_META[packName] : null;
      // Cryptographic integrity check against final serialised production file bytes
      if (meta && meta.sha256 && typeof crypto !== 'undefined' && crypto.subtle) {
        let rawBuf = null;
        const hashClone = res.clone();
        if (typeof hashClone.arrayBuffer === 'function') {
          rawBuf = await hashClone.arrayBuffer();
        } else if (typeof hashClone.text === 'function' && typeof TextEncoder === 'function') {
          rawBuf = new TextEncoder().encode(await hashClone.text());
        }
        if (!rawBuf) return false;
        const actualSha = await sha256HexBytes(rawBuf);
        if (!actualSha || actualSha !== meta.sha256) return false;
      }
      const parsed = await res.clone().json();
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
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

async function warmAudioUrls(urls) {
  if (!Array.isArray(urls) || !urls.length) return;
  const cache = await caches.open(AUDIO_CACHE_NAME);
  await Promise.allSettled(urls.map(async (rawUrl) => {
    if (typeof rawUrl !== 'string' || !/audio_(sfx|is|en|da)\.json$/.test(rawUrl)) return;
    const existing = await cache.match(rawUrl, { ignoreSearch: true });
    if (existing && await isValidAudioPackResponse(existing, rawUrl)) {
      await cleanupReplacedPackInOldCaches(rawUrl);
      return;
    }
    if (existing && typeof cache.delete === 'function') {
      await cache.delete(rawUrl, { ignoreSearch: true }).catch(() => {});
    }
    const res = await fetch(rawUrl);
    if (await isValidAudioPackResponse(res, rawUrl)) {
      try {
        await cache.put(rawUrl, res.clone());
        await cleanupReplacedPackInOldCaches(rawUrl);
      } catch (_) {
        // Storage quota failure: retain any working older pack untouched
      }
    }
  }));
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME)
      .then(async (c) => {
        // Core app shell MUST succeed before activating; bypass HTTP cache so freshly published releases are never stale.
        await Promise.all(CORE_ASSETS.map((url) => c.add(typeof Request === 'function' ? new Request(url, { cache: 'reload' }) : url)));
        await Promise.allSettled(OPTIONAL_ASSETS.map((url) => c.add(url)));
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
    const p = warmAudioUrls(e.data.urls).catch(() => {});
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

  // Serve split per-language audio packs (and legacy audio_bundle.json) cache-first from content-hashed
  // AUDIO_CACHE_NAME; validate JSON before caching and keep previous audio cache as offline fallback.
  if (/\/audio_(sfx|is|en|da|bundle)\.json$/.test(reqUrl.pathname)) {
    e.respondWith(
      caches.open(AUDIO_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(e.request, { ignoreSearch: true });
        if (cached) return cached;
        try {
          const res = await fetch(e.request);
          if (await isValidAudioPackResponse(res, reqUrl.pathname)) {
            const writePromise = cache.put(e.request, res.clone()).then(() => cleanupReplacedPackInOldCaches(e.request)).catch(() => {});
            if (typeof e.waitUntil === 'function') e.waitUntil(writePromise);
            else await writePromise;
            return res;
          }
          // Reject corrupt/malformed network replacement by falling back to the last valid cached pack
          const fallbackInvalid = await matchFallbackOldAudioCache(e.request);
          if (fallbackInvalid) return fallbackInvalid;
          return res;
        } catch (_) {
          const fallbackOld = await matchFallbackOldAudioCache(e.request);
          if (fallbackOld) return fallbackOld;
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
    const networkPromise = fetch(e.request).then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        const isMainAppNav = e.request.mode === 'navigate' && (reqUrl.pathname.endsWith('/') || reqUrl.pathname.endsWith('/index.html'));
        const cacheKey = isMainAppNav ? './index.html' : e.request;
        caches.open(CACHE_NAME).then((c) => c.put(cacheKey, copy)).catch(() => {});
      }
      return res;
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
      return await networkPromise;
    } catch (_) {
      return new Response('Offline', { status: 503, statusText: 'Offline' });
    }
  })());
});

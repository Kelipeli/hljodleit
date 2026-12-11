const CACHE_NAME = 'hljodleit-pwa-v1.23.10';
const AUDIO_CACHE_NAME = 'hljodleit-audio-76843ce254';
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

async function warmAudioUrls(urls) {
  if (!Array.isArray(urls) || !urls.length) return;
  const cache = await caches.open(AUDIO_CACHE_NAME);
  await Promise.allSettled(urls.map(async (rawUrl) => {
    if (typeof rawUrl !== 'string' || !/audio_(sfx|is|en|da)\.json$/.test(rawUrl)) return;
    const existing = await cache.match(rawUrl, { ignoreSearch: true });
    if (existing) return;
    const res = await fetch(rawUrl);
    if (isValidJsonResponse(res)) {
      await cache.put(rawUrl, res.clone());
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
          .filter((k) => k.startsWith('hljodleit-') && k !== CACHE_NAME && k !== AUDIO_CACHE_NAME)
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
  // AUDIO_CACHE_NAME so code-only releases reuse cached audio with 0 extra mobile downloads.
  if (/\/audio_(sfx|is|en|da|bundle)\.json$/.test(reqUrl.pathname)) {
    e.respondWith(
      caches.open(AUDIO_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(e.request, { ignoreSearch: true });
        if (cached) return cached;
        try {
          const res = await fetch(e.request);
          if (isValidJsonResponse(res)) cache.put(e.request, res.clone()).catch(() => {});
          return res;
        } catch (_) {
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

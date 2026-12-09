const CACHE_NAME = 'hljodleit-pwa-v1.22.4';
const AUDIO_CACHE_NAME = 'hljodleit-audio-ec2d1bc07b';
const NETWORK_TIMEOUT_MS = 2500;
const ASSETS = [
  './index.html',
  './motion-lab.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './HOW_TO_PLAY_IS.txt',
  './HOW_TO_PLAY_EN.txt',
  './HOW_TO_PLAY_DA.txt'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME)
      .then((c) => Promise.allSettled(ASSETS.map((url) => c.add(url))))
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
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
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
          if (res && res.ok) cache.put(e.request, res.clone()).catch(() => {});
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
          return res;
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

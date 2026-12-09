const CACHE_NAME = 'hljodleit-pwa-v1.22.3';
const AUDIO_CACHE_NAME = 'hljodleit-audio-ec2d1bc07b';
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

  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          const isMainAppNav = e.request.mode === 'navigate' && (reqUrl.pathname.endsWith('/') || reqUrl.pathname.endsWith('/index.html'));
          const cacheKey = isMainAppNav ? './index.html' : e.request;
          caches.open(CACHE_NAME).then((c) => c.put(cacheKey, copy)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        const direct = await cache.match(e.request);
        if (direct) return direct;
        const ignoreQuery = await cache.match(e.request, { ignoreSearch: true });
        if (ignoreQuery) return ignoreQuery;
        if (e.request.mode === 'navigate') {
          const fallbackDoc = (await cache.match('./index.html')) || (await cache.match('./'));
          if (fallbackDoc) return fallbackDoc;
        }
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      })
  );
});

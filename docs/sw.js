const CACHE_NAME = 'hljodleit-pwa-v1.5.0';
const ASSETS = ['./index.html', './audio_bundle.json', './motion-lab.html', './manifest.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME)
      .then((c) => Promise.allSettled(ASSETS.map((url) => c.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))).then(() => self.clients.claim())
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

  // Serve the large audio_bundle.json cache-first so repeat mobile launches use 0 cellular data and load instantly;
  // CACHE_NAME bumps on every release in embed_audio.py, so new audio bundles refresh cleanly on version update.
  if (reqUrl.pathname.endsWith('/audio_bundle.json') || reqUrl.pathname === '/audio_bundle.json') {
    e.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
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
          caches.open(CACHE_NAME).then((c) => c.put(e.request, copy)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const direct = await caches.match(e.request);
        if (direct) return direct;
        const ignoreQuery = await caches.match(e.request, { ignoreSearch: true });
        if (ignoreQuery) return ignoreQuery;
        if (e.request.mode === 'navigate') {
          const fallbackDoc = (await caches.match('./index.html')) || (await caches.match('./'));
          if (fallbackDoc) return fallbackDoc;
        }
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      })
  );
});

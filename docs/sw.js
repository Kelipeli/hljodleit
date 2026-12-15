const CACHE_NAME = 'hljodleit-pwa-v1.27.0';
const AUDIO_CACHE_NAME = 'hljodleit-audio-v2-bc02805e51';
const AUDIO_PACK_META = {"audio_da_core.pack.bin":{"byteLength":11522413,"kind":"bin","sha256":"6d873c3e59b05741045ba79ebebbe78ed0738682a4f0e2431c885814748b4217"},"audio_da_core.pack.json":{"byteLength":14293,"kind":"index","minKeys":443,"sha256":"bcdbbb162671ed6755e27dc66b06ed5ad8c0eb13317784d86d72099c33b4dee9"},"audio_da_story_ch1.pack.bin":{"byteLength":1620007,"kind":"bin","sha256":"44dea1034760690845fdb14fa11fabd9bf8c55647186b5d68ec536d16eafab8a"},"audio_da_story_ch1.pack.json":{"byteLength":2619,"kind":"index","minKeys":59,"sha256":"24529a3239fbebb63f0fbc819708c7cbfeb1b13d1857d0ff3943efad6897ee0f"},"audio_da_story_ch2.pack.bin":{"byteLength":68074,"kind":"bin","sha256":"eaabff3d96470220cffa429b3b379694a49082265aad0c514dc045ab229ce196"},"audio_da_story_ch2.pack.json":{"byteLength":358,"kind":"index","minKeys":3,"sha256":"6f8707930b31585c4850da5797f9b7d40d84b91e37f8253ef6b11c1da22d08eb"},"audio_en_core.pack.bin":{"byteLength":13011498,"kind":"bin","sha256":"4db0abe3654ab8a3c81c2e00fc12b08ade8811ce67ffafbc78eaa4c6d1847685"},"audio_en_core.pack.json":{"byteLength":14351,"kind":"index","minKeys":443,"sha256":"6bf1a2efdeea79665eee31b07783c087170aeac7303d861ecc6d0264122d092a"},"audio_en_story_ch1.pack.bin":{"byteLength":1768593,"kind":"bin","sha256":"010f8b1d0fabf7fd8a21cdbdb18cf6ea0fa69852e162545cb6cd29b37bd98192"},"audio_en_story_ch1.pack.json":{"byteLength":2626,"kind":"index","minKeys":59,"sha256":"de07a28e615efadc9e6cfd4dc6ae1e1e74d9517dfafd96afbd3e6feed97b6acd"},"audio_en_story_ch2.pack.bin":{"byteLength":72619,"kind":"bin","sha256":"3e56ac452a02e62cabf9b06b12a981e2cd31b7b60963b7e47fb47869ce9858c8"},"audio_en_story_ch2.pack.json":{"byteLength":358,"kind":"index","minKeys":3,"sha256":"8cfa556bb5f8c3af218321643bfd2b7c8a2877ee62939d8aa6ba816c690604c7"},"audio_is_core.pack.bin":{"byteLength":13130958,"kind":"bin","sha256":"5844bf82bec87b6f6e690ea461ddad8f8b79a05ff2c53cb0cbb38c29e432ae65"},"audio_is_core.pack.json":{"byteLength":14361,"kind":"index","minKeys":443,"sha256":"e29f71d7f74dbf477c99fe274d1268e9f3751c2058137d4584665ce813921d48"},"audio_is_story_ch1.pack.bin":{"byteLength":1779720,"kind":"bin","sha256":"f44dcfeac1af9eba931e25e46ea9b962f1197edaeaed9a0b489981a79ebdc068"},"audio_is_story_ch1.pack.json":{"byteLength":2627,"kind":"index","minKeys":59,"sha256":"2f22de0acaecb2c5a6a6edca2529814205b4893e5bc845e341aee44794eb3dce"},"audio_is_story_ch2.pack.bin":{"byteLength":837571,"kind":"bin","sha256":"7c09cdb8bcee430f9e9538fc87bf4e79ca0057d9f220a5b264ea611353e95b65"},"audio_is_story_ch2.pack.json":{"byteLength":1175,"kind":"index","minKeys":27,"sha256":"9b87a75b958a5938be9b626d01454bd09120c6454af9df84e7a4349ae9856964"},"audio_packs_manifest.json":{"byteLength":4759,"kind":"manifest","sha256":"d9e401739aad59321d62f13e4e6e88e8ee5b5e9e7b0fb977b85b17b3cecb1369"},"audio_sfx.pack.bin":{"byteLength":132894,"kind":"bin","sha256":"3182434f1b317e3e28493959ef7a21ce04617cf917e056feeb3e9eaf35bace51"},"audio_sfx.pack.json":{"byteLength":382,"kind":"index","minKeys":7,"sha256":"78971b84fbe414532766b8e667a8f78a918e6bbfe7f76e79189750d360ff4cde"}};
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
    try {
      res = await fetch(rawUrl);
    } catch (netErr) {
      return { url: rawUrl, ok: false, reason: 'network_error', quotaExceeded: false };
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

async function warmAudioUrls(urls) {
  if (!Array.isArray(urls) || !urls.length) return { ok: true, completedCount: 0, totalCount: 0, failedUrls: [], quotaExceeded: false };
  const validUrls = urls.filter((u) => typeof u === 'string' && AUDIO_ASSET_RE.test(u));
  if (!validUrls.length) return { ok: true, completedCount: 0, totalCount: 0, failedUrls: [], quotaExceeded: false };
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
      url: u,
      completedCount,
      totalCount: validUrls.length,
      failedCount: failedUrls.length,
      quotaExceeded
    });
  }
  const summary = {
    type: 'OFFLINE_PREP_RESULT',
    ok: failedUrls.length === 0,
    completedCount,
    totalCount: validUrls.length,
    failedUrls,
    quotaExceeded
  };
  await notifyClients(summary);
  return summary;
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

  // Serve split binary/JSON audio packs cache-first from content-hashed AUDIO_CACHE_NAME;
  // validate checksum/schema before caching and report storage write failures to clients.
  if (AUDIO_ASSET_RE.test(reqUrl.pathname)) {
    e.respondWith(
      caches.open(AUDIO_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(e.request, { ignoreSearch: true });
        if (cached) return cached;
        try {
          const res = await fetch(e.request);
          if (await isValidAudioPackResponse(res, reqUrl.pathname)) {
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

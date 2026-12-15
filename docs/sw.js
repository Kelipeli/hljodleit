const CACHE_NAME = 'hljodleit-pwa-v1.27.1';
const AUDIO_CACHE_NAME = 'hljodleit-audio-v2-decda2ac67';
const AUDIO_PACK_META = {"audio_da_core.pack.bin":{"byteLength":11522413,"kind":"bin","sha256":"6d873c3e59b05741045ba79ebebbe78ed0738682a4f0e2431c885814748b4217"},"audio_da_core.pack.json":{"byteLength":14293,"kind":"index","minKeys":443,"sha256":"bcdbbb162671ed6755e27dc66b06ed5ad8c0eb13317784d86d72099c33b4dee9"},"audio_da_story_ch1.pack.bin":{"byteLength":1620007,"kind":"bin","sha256":"44dea1034760690845fdb14fa11fabd9bf8c55647186b5d68ec536d16eafab8a"},"audio_da_story_ch1.pack.json":{"byteLength":2619,"kind":"index","minKeys":59,"sha256":"24529a3239fbebb63f0fbc819708c7cbfeb1b13d1857d0ff3943efad6897ee0f"},"audio_da_story_ch2.pack.bin":{"byteLength":751332,"kind":"bin","sha256":"301cba427007427bd4d277a3b4e35023f86fb746fda830028976a3dda79a4d88"},"audio_da_story_ch2.pack.json":{"byteLength":1306,"kind":"index","minKeys":31,"sha256":"9c8d471edda34d040b5a480fb182f016814fa64d9951e0a62a2b783d9a7d2068"},"audio_da_story_ch3.pack.bin":{"byteLength":687648,"kind":"bin","sha256":"5972a70cdbebb94292bc45436058dd3f4d0da95e2efffadf340ae6005cfded41"},"audio_da_story_ch3.pack.json":{"byteLength":1185,"kind":"index","minKeys":28,"sha256":"422d8768e0ba870218f0b33f45102111e8f55d616e8d535a8fff1a7db00c066e"},"audio_da_story_ch4.pack.bin":{"byteLength":612902,"kind":"bin","sha256":"6379a55bd41c8de8821f76620be948e988ecb5dfca322750ab31d4e3d7f912a1"},"audio_da_story_ch4.pack.json":{"byteLength":1117,"kind":"index","minKeys":26,"sha256":"3acb13b204a37dcb8bed6aea44abb3bcd457d090ec797430631abb71fe409f69"},"audio_da_story_ch5.pack.bin":{"byteLength":726637,"kind":"bin","sha256":"441d9cb5aa46e2049feb0526fc993a30ed4eea32d0ec13471d5b4a5e246ad735"},"audio_da_story_ch5.pack.json":{"byteLength":1320,"kind":"index","minKeys":32,"sha256":"b37dd65b978ae0c8814745df4da8eae6488fd4c89788a0fccaba554c45aae4ff"},"audio_en_core.pack.bin":{"byteLength":13011498,"kind":"bin","sha256":"4db0abe3654ab8a3c81c2e00fc12b08ade8811ce67ffafbc78eaa4c6d1847685"},"audio_en_core.pack.json":{"byteLength":14351,"kind":"index","minKeys":443,"sha256":"6bf1a2efdeea79665eee31b07783c087170aeac7303d861ecc6d0264122d092a"},"audio_en_story_ch1.pack.bin":{"byteLength":1768593,"kind":"bin","sha256":"010f8b1d0fabf7fd8a21cdbdb18cf6ea0fa69852e162545cb6cd29b37bd98192"},"audio_en_story_ch1.pack.json":{"byteLength":2626,"kind":"index","minKeys":59,"sha256":"de07a28e615efadc9e6cfd4dc6ae1e1e74d9517dfafd96afbd3e6feed97b6acd"},"audio_en_story_ch2.pack.bin":{"byteLength":791299,"kind":"bin","sha256":"9a923c17b37003856a90fd2811d5c34b1c8f0bbc18cd28664d4df7a45066f094"},"audio_en_story_ch2.pack.json":{"byteLength":1307,"kind":"index","minKeys":31,"sha256":"06efcc4be2c99c1379d6e7d74497648e2cc71b7be5b42386ad0a3545e4b1c635"},"audio_en_story_ch3.pack.bin":{"byteLength":724478,"kind":"bin","sha256":"0e67bbcabc88846a1927d7da50e5608e1a920c8067ba873f0d17d598e41d6664"},"audio_en_story_ch3.pack.json":{"byteLength":1185,"kind":"index","minKeys":28,"sha256":"3b4b8d949ba25adfb42234aa2035ccc40c06c10357f4c370c35a46fdb5a68f9a"},"audio_en_story_ch4.pack.bin":{"byteLength":618701,"kind":"bin","sha256":"9b3c89f7ae04a605963afcc57d97a5204da19f7b50785ac16c8ccf4eef1d37b1"},"audio_en_story_ch4.pack.json":{"byteLength":1119,"kind":"index","minKeys":26,"sha256":"c00864aee2a494eac9652dfc2188364659f8f6f990721a487d975317a91b35c4"},"audio_en_story_ch5.pack.bin":{"byteLength":721152,"kind":"bin","sha256":"400eab08f079e2baf5b154c9aad10468bac4d292ea6d9089ab9c5dab100160ab"},"audio_en_story_ch5.pack.json":{"byteLength":1320,"kind":"index","minKeys":32,"sha256":"793793edf4cfc6622f6f1e66337602086002ff01f03e59817216e500bf6fdb47"},"audio_is_core.pack.bin":{"byteLength":13130958,"kind":"bin","sha256":"5844bf82bec87b6f6e690ea461ddad8f8b79a05ff2c53cb0cbb38c29e432ae65"},"audio_is_core.pack.json":{"byteLength":14361,"kind":"index","minKeys":443,"sha256":"e29f71d7f74dbf477c99fe274d1268e9f3751c2058137d4584665ce813921d48"},"audio_is_story_ch1.pack.bin":{"byteLength":1779720,"kind":"bin","sha256":"f44dcfeac1af9eba931e25e46ea9b962f1197edaeaed9a0b489981a79ebdc068"},"audio_is_story_ch1.pack.json":{"byteLength":2627,"kind":"index","minKeys":59,"sha256":"2f22de0acaecb2c5a6a6edca2529814205b4893e5bc845e341aee44794eb3dce"},"audio_is_story_ch2.pack.bin":{"byteLength":1038781,"kind":"bin","sha256":"30c6e1f16b861fa78fb00848be29ab2ab915f2660290e8a20a78ac2ebe55c3d7"},"audio_is_story_ch2.pack.json":{"byteLength":1313,"kind":"index","minKeys":31,"sha256":"ef347dbc1b4e7ca70f7c1c0814253591afba8a51e9510cb14c786719aab1377e"},"audio_is_story_ch3.pack.bin":{"byteLength":759275,"kind":"bin","sha256":"2417d0bf2c1ab1c4f0c6dc85ff509a8748111ad9e6d721d09a8ee94d5dcb3408"},"audio_is_story_ch3.pack.json":{"byteLength":1185,"kind":"index","minKeys":28,"sha256":"2d06236336895c7c15ed51269e66e0a0332380a868078cfca0bb2ca824ed1b30"},"audio_is_story_ch4.pack.bin":{"byteLength":648012,"kind":"bin","sha256":"847658e446ff6f9fea5b7e3c46098aa4de74cb6a8bceb69a457b7da26b82b870"},"audio_is_story_ch4.pack.json":{"byteLength":1118,"kind":"index","minKeys":26,"sha256":"9b7162e92240c2e15f7792e25377d1c4015fcc2f84422a100d59ec075b68007f"},"audio_is_story_ch5.pack.bin":{"byteLength":882117,"kind":"bin","sha256":"16c52a98dbd44f849e0a74f024efd0092d4498fc6ac1dcde641cd2ade304570c"},"audio_is_story_ch5.pack.json":{"byteLength":1320,"kind":"index","minKeys":32,"sha256":"05da873f3b2e4cb7b29e982629eec43bbd73f567d62deb6967d413c1d19ff4bc"},"audio_packs_manifest.json":{"byteLength":8043,"kind":"manifest","sha256":"11e783b5dc5e89533c105cdd9fa7247f1664bce27e6c44c0053fd526370a49ce"},"audio_sfx.pack.bin":{"byteLength":132894,"kind":"bin","sha256":"3182434f1b317e3e28493959ef7a21ce04617cf917e056feeb3e9eaf35bace51"},"audio_sfx.pack.json":{"byteLength":382,"kind":"index","minKeys":7,"sha256":"78971b84fbe414532766b8e667a8f78a918e6bbfe7f76e79189750d360ff4cde"}};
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

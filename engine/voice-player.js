// =========================================================================
// AudioGameEngine.VoicePlayer
// Reusable Multi-Language Offline Audio Pack Loader, 40-Clip LRU Voice Cache,
// Single-Channel Web Audio Voice Queue & iOS Safari HTMLAudio Blob Fallback.
// Zero external dependencies, zero DOM coupling, works in Browser and Node.
// =========================================================================
(function (root) {
  'use strict';

  var spatialAudio = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./spatial-audio.js')
    : (root && root.AudioGameEngine && root.AudioGameEngine.SpatialAudio);

  if (!spatialAudio) {
    throw new Error('AudioGameEngine.VoicePlayer requires AudioGameEngine.SpatialAudio');
  }

  var base64ToArrayBuffer = spatialAudio.base64ToArrayBuffer;
  var LruBufferCache = spatialAudio.LruBufferCache;

  function toClampedInt(val, min, fallback) {
    return (typeof val === 'number' && Number.isFinite(val) && val >= min)
      ? Math.floor(val)
      : fallback;
  }

  function resolveFnHook(cfg, key, fallback) {
    return typeof cfg[key] === 'function' ? cfg[key] : fallback;
  }

  function defaultNowPerf() {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  }

  function defaultIsHttpEnv() {
    return typeof location !== 'undefined' && location.protocol && location.protocol.startsWith('http');
  }

  function resolveVoicePlayerConfig(hooks) {
    var cfg = (hooks && typeof hooks === 'object') ? hooks : {};
    var supportedLangs = (Array.isArray(cfg.supportedLangs) && cfg.supportedLangs.length)
      ? cfg.supportedLangs.slice()
      : ['is', 'en', 'da'];
    var defaultFetch = typeof fetch === 'function' ? fetch : null;
    return {
      bundle: cfg.bundle || { sfx: {}, tts: {} },
      isStandalone: Boolean(cfg.isStandalone),
      supportedLangs: supportedLangs,
      maxCache: toClampedInt(cfg.maxTtsCache, 1, 40),
      maxTtsBytes: toClampedInt(cfg.maxTtsBytes, 1024, 14 * 1024 * 1024),
      bundleWaitMs: toClampedInt(cfg.bundleWaitMs, 0, 150),
      decodeTimeoutMs: toClampedInt(cfg.decodeTimeoutMs, 1, 10000),
      getCtx: resolveFnHook(cfg, 'getCtx', function () { return null; }),
      getVoiceBus: resolveFnHook(cfg, 'getVoiceBus', function () { return null; }),
      getLang: resolveFnHook(cfg, 'getLang', function () { return supportedLangs[0]; }),
      getVolume: resolveFnHook(cfg, 'getVolume', function () { return 0.85; }),
      isSpeechAllowed: resolveFnHook(cfg, 'isSpeechAllowed', function () { return true; }),
      ensureAudioRunning: resolveFnHook(cfg, 'ensureAudioRunning', function () { return Promise.resolve(); }),
      onSfxUpdated: resolveFnHook(cfg, 'onSfxUpdated', null),
      onStopAll: resolveFnHook(cfg, 'onStopAll', null),
      onStateChange: resolveFnHook(cfg, 'onStateChange', null),
      onError: resolveFnHook(cfg, 'onError', null),
      nowPerf: resolveFnHook(cfg, 'nowPerf', defaultNowPerf),
      fetchFn: resolveFnHook(cfg, 'fetchFn', defaultFetch),
      isHttpEnv: resolveFnHook(cfg, 'isHttpEnv', defaultIsHttpEnv)
    };
  }

  function inferChapterFromClipId(clipId) {
    if (!clipId || typeof clipId !== 'string') return 'core';
    var parts = clipId.split('|');
    if (parts.length < 3 || !parts[1] || !parts[2]) return null;
    if (parts[1] === 'story') {
      var cid = parts[2];
      var m = /^ch(\d+)t?_/.exec(cid);
      if (m) {
        var chNum = parseInt(m[1], 10);
        if (Number.isFinite(chNum) && chNum >= 1) return 'ch' + chNum;
      }
      if (/^(?:ch[1-9]\d*|(?:intro|meadow|pip|bubbles)_.+)$/.test(cid)) {
        return 'ch1';
      }
      return null;
    }
    return 'core';
  }

  function matchesExpectedPackSpec(idxObj, binByteLength, keyCount, expectedSpec) {
    if (!expectedSpec || typeof expectedSpec !== 'object') return true;
    if (expectedSpec.packId && String(idxObj.packId || '') !== String(expectedSpec.packId)) return false;
    if (expectedSpec.kind && String(idxObj.kind || 'tts') !== String(expectedSpec.kind)) return false;
    if (expectedSpec.lang !== undefined && (idxObj.lang || null) !== (expectedSpec.lang || null)) return false;
    if (expectedSpec.chapter !== undefined && (idxObj.chapter || null) !== (expectedSpec.chapter || null)) return false;
    if (Number.isInteger(expectedSpec.byteLength) && expectedSpec.byteLength !== binByteLength) return false;
    if (Number.isInteger(expectedSpec.clipCount) && expectedSpec.clipCount !== keyCount) return false;
    if (expectedSpec.sha256 && idxObj.sha256 && idxObj.sha256 !== expectedSpec.sha256) return false;
    return true;
  }

  function collectValidatedEntrySpans(entries, keys, kind, lang, binByteLength) {
    var spans = [];
    var langPrefix = (kind !== 'sfx' && lang) ? (lang + '|') : null;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (!k || (langPrefix && !k.startsWith(langPrefix))) return null;
      var span = entries[k];
      if (!Array.isArray(span) || span.length < 2) return null;
      var off = span[0];
      var len = span[1];
      if (!Number.isInteger(off) || !Number.isInteger(len) || off < 0 || len <= 0 || (off + len) > binByteLength) {
        return null;
      }
      spans.push([off, off + len]);
    }
    return spans;
  }

  function hasOverlappingSpans(spans) {
    spans.sort(function (a, b) { return a[0] - b[0]; });
    for (var j = 1; j < spans.length; j++) {
      if (spans[j][0] < spans[j - 1][1]) return true;
    }
    return false;
  }

  function validateBinaryIndex(idxObj, binByteLength, expectedSpec) {
    if (!idxObj || typeof idxObj !== 'object' || idxObj.format !== 'hljodleit-bin-v1') return false;
    if (!idxObj.entries || typeof idxObj.entries !== 'object' || Array.isArray(idxObj.entries)) return false;
    if (!Number.isInteger(idxObj.byteLength) || idxObj.byteLength <= 0 || idxObj.byteLength !== binByteLength) return false;
    var keys = Object.keys(idxObj.entries);
    if (!keys.length) return false;
    if (!matchesExpectedPackSpec(idxObj, binByteLength, keys.length, expectedSpec)) return false;
    var spans = collectValidatedEntrySpans(idxObj.entries, keys, idxObj.kind, idxObj.lang, binByteLength);
    if (!spans) return false;
    return !hasOverlappingSpans(spans);
  }

  function findPacksById(packs, packId) {
    var matched = [];
    for (var i = 0; i < packs.length; i++) {
      if (packs[i].packId === packId) matched.push(packs[i]);
    }
    return matched;
  }

  function resolvePacksFromClipMap(manifest, clipId) {
    if (!clipId || !manifest.clipPackMap || typeof manifest.clipPackMap !== 'object' || Array.isArray(manifest.clipPackMap)) {
      return null;
    }
    if (Object.prototype.hasOwnProperty.call(manifest.clipPackMap, clipId)) {
      var authPackId = manifest.clipPackMap[clipId];
      if (typeof authPackId !== 'string' || !authPackId) return [];
      var found = findPacksById(manifest.packs, authPackId);
      return found.length ? [found[0]] : [];
    }
    // If manifest provides an authoritative story clipPackMap and a story clip is absent, do not guess ch1
    var cParts = String(clipId).split('|');
    if (cParts.length >= 3 && cParts[1] === 'story' && Object.keys(manifest.clipPackMap).length > 0) {
      return [];
    }
    return null;
  }

  function filterPacksByChapter(packs, lang, chapter) {
    var matched = [];
    for (var j = 0; j < packs.length; j++) {
      var p = packs[j];
      if (chapter === 'sfx') {
        if (p.kind === 'sfx') matched.push(p);
      } else if (p.kind === 'tts' && p.lang === lang && (!chapter || (p.chapter || 'core') === chapter)) {
        matched.push(p);
      }
    }
    return matched;
  }

  function createVoicePlayer(hooks) {
    var cfg = resolveVoicePlayerConfig(hooks);
    var bundle = cfg.bundle;
    var isStandalone = cfg.isStandalone;
    var supportedLangs = cfg.supportedLangs;
    var maxCache = cfg.maxCache;
    var maxTtsBytes = cfg.maxTtsBytes;
    var bundleWaitMs = cfg.bundleWaitMs;
    var decodeTimeoutMs = cfg.decodeTimeoutMs;
    var ttsCache = new LruBufferCache(maxCache, maxTtsBytes);
    var binaryPacks = {}; // packId -> { kind, lang, buffer: ArrayBuffer, entries: { clipId: [offset, len] }, byteLength, sha256 }
    var binaryClipMap = {}; // clipId -> { packId, offset, length }
    var binarySfxMap = {}; // sfxId -> { packId, offset, length }
    var binaryManifest = null;
    var binaryManifestUnavailable = false;
    var binaryManifestPromise = null;
    var binaryPackPromises = {};

    var getCtx = cfg.getCtx;
    var getVoiceBus = cfg.getVoiceBus;
    var getLang = cfg.getLang;
    var getVolume = cfg.getVolume;
    var isSpeechAllowed = cfg.isSpeechAllowed;
    var ensureAudioRunning = cfg.ensureAudioRunning;
    var onSfxUpdated = cfg.onSfxUpdated;
    var onStopAll = cfg.onStopAll;
    var onStateChange = cfg.onStateChange;
    var onError = cfg.onError;
    var nowPerf = cfg.nowPerf;
    var fetchFn = cfg.fetchFn;
    var isHttpEnv = cfg.isHttpEnv;

    function reportError(context, err) {
      if (onError) {
        try { onError(context, err); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      }
    }

    function notifyStateChange() {
      if (onStateChange) {
        try { onStateChange(); } catch (err) { reportError('onStateChange', err); }
      }
    }

    var audioLangPromises = {};
    var packStates = {};
    var externalSfxPromise = null;
    var externalLegacyPromise = null;
    var langAudioCache = Object.create(null);
    function invalidateLangAudioCache() {
      langAudioCache = Object.create(null);
    }

    async function computeSha256Hex(arrayBuf) {
      if (!arrayBuf) return '';
      if (typeof crypto !== 'undefined' && crypto && crypto.subtle && typeof crypto.subtle.digest === 'function') {
        var digest = await crypto.subtle.digest('SHA-256', arrayBuf);
        var bytes = new Uint8Array(digest);
        var hex = '';
        for (var i = 0; i < bytes.length; i++) {
          hex += bytes[i].toString(16).padStart(2, '0');
        }
        return hex;
      }
      if (typeof require === 'function') {
        try {
          var nodeCrypto = require('crypto');
          return nodeCrypto.createHash('sha256').update(Buffer.from(arrayBuf)).digest('hex');
        } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      }
      return '';
    }

    var seqId = 0;
    var pendingPlayCount = 0;
    var voiceSafetyUntil = 0;
    var synthSpeakUntil = 0;
    var synthStartGraceUntil = 0;
    var currentVoiceSource = null;
    var currentVoiceClipId = null;
    var currentVoiceCancel = null;
    var currentHtmlAudio = null;
    var activePendingReleases = [];

    function releaseAllPendingPlays() {
      if (!activePendingReleases.length) return;
      var list = activePendingReleases;
      activePendingReleases = [];
      for (var i = 0; i < list.length; i++) {
        try { list[i](); } catch (err) { reportError('releasePendingPlay', err); }
      }
    }

    function resolveFallbackReason(currentReason) {
      if (currentReason && currentReason !== 'clip_missing') return currentReason;
      var ctxNow = getCtx();
      if (ctxNow && typeof ctxNow.state === 'string' && ctxNow.state !== 'running') {
        return 'audio_interrupted';
      }
      return currentReason || 'clip_missing';
    }

    function decodeAudioWithTimeout(ctx, rawArr, registerCancel) {
      return new Promise(function (resolve, reject) {
        var settled = false;
        var timerId = null;
        var finish = function (isReject, val) {
          if (settled) return;
          settled = true;
          if (timerId !== null && typeof clearTimeout === 'function') {
            clearTimeout(timerId);
            timerId = null;
          }
          if (typeof registerCancel === 'function') registerCancel(null);
          if (isReject) reject(val);
          else resolve(val);
        };
        if (typeof registerCancel === 'function') {
          registerCancel(function () { finish(true, new Error('decode_cancelled')); });
        }
        if (typeof setTimeout === 'function') {
          timerId = setTimeout(function () { finish(true, new Error('decode_timeout')); }, decodeTimeoutMs);
        }
        try {
          Promise.resolve(ctx.decodeAudioData(rawArr)).then(
            function (buf) { finish(false, buf); },
            function (err) { finish(true, err); }
          );
        } catch (syncErr) {
          finish(true, syncErr);
        }
      });
    }

    function fetchWithTimeout(url, opts, timeoutMs) {
      if (!fetchFn) return Promise.reject(new Error('no_fetch'));
      var ms = (typeof timeoutMs === 'number' && timeoutMs > 0) ? timeoutMs : 15000;
      var fetchOpts = Object.assign({}, opts || {});
      var ac = null;
      var timerId = null;
      if (typeof AbortController === 'function' && typeof setTimeout === 'function' && !fetchOpts.signal) {
        try {
          ac = new AbortController();
          fetchOpts.signal = ac.signal;
          timerId = setTimeout(function () { try { ac.abort(); } catch (_) { void _; /* expected optional API / best-effort teardown */ } }, ms);
        } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      }
      return Promise.resolve().then(function () {
        return fetchFn(url, fetchOpts);
      }).finally(function () {
        if (timerId !== null && typeof clearTimeout === 'function') clearTimeout(timerId);
      });
    }

    function hasLangAudio(lang) {
      var key = String(lang || '');
      if (Object.prototype.hasOwnProperty.call(langAudioCache, key)) {
        return langAudioCache[key];
      }
      var prefix = key + '|';
      var found = false;
      if (bundle && bundle.tts) {
        var keys = Object.keys(bundle.tts);
        for (var i = 0; i < keys.length; i++) {
          if (keys[i].startsWith(prefix)) { found = true; break; }
        }
      }
      if (!found) {
        var bKeys = Object.keys(binaryClipMap);
        for (var j = 0; j < bKeys.length; j++) {
          if (bKeys[j].startsWith(prefix)) { found = true; break; }
        }
      }
      langAudioCache[key] = found;
      return found;
    }

    function hasClipData(clipId) {
      return Boolean((binaryClipMap && binaryClipMap[clipId]) || (bundle && bundle.tts && bundle.tts[clipId]));
    }

    function getClipArrayBuffer(clipId) {
      var ref = binaryClipMap[clipId];
      if (ref) {
        var pack = binaryPacks[ref.packId];
        if (pack && pack.buffer && ref.offset >= 0 && ref.length > 0 && (ref.offset + ref.length) <= pack.buffer.byteLength) {
          return pack.buffer.slice(ref.offset, ref.offset + ref.length);
        }
      }
      var b64 = bundle && bundle.tts && bundle.tts[clipId];
      if (b64) return base64ToArrayBuffer(b64);
      return null;
    }

    function getSfxArrayBuffer(sfxId) {
      var ref = binarySfxMap[sfxId];
      if (ref) {
        var pack = binaryPacks[ref.packId];
        if (pack && pack.buffer && ref.offset >= 0 && ref.length > 0 && (ref.offset + ref.length) <= pack.buffer.byteLength) {
          return pack.buffer.slice(ref.offset, ref.offset + ref.length);
        }
      }
      var b64 = bundle && bundle.sfx && bundle.sfx[sfxId];
      if (b64) return base64ToArrayBuffer(b64);
      return null;
    }

    function registerBinaryPack(idxObj, binBuf, expectedSpec) {
      if (!binBuf || !validateBinaryIndex(idxObj, binBuf.byteLength, expectedSpec)) return false;
      var packId = String(idxObj.packId || 'pack');
      binaryPacks[packId] = {
        packId: packId,
        kind: idxObj.kind || 'tts',
        lang: idxObj.lang || null,
        chapter: idxObj.chapter || null,
        version: idxObj.version || '',
        sha256: idxObj.sha256 || (expectedSpec && expectedSpec.sha256) || '',
        byteLength: binBuf.byteLength,
        buffer: binBuf,
        entries: idxObj.entries
      };
      packStates[packId] = { status: 'ready', error: null };
      if (idxObj.kind !== 'sfx') invalidateLangAudioCache();
      var targetMap = idxObj.kind === 'sfx' ? binarySfxMap : binaryClipMap;
      var keys = Object.keys(idxObj.entries);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var span = idxObj.entries[k];
        targetMap[k] = { packId: packId, offset: span[0], length: span[1] };
        if (idxObj.kind === 'sfx' && bundle && bundle.sfx && !bundle.sfx[k]) {
          bundle.sfx[k] = '__BIN__';
        } else if (idxObj.kind !== 'sfx' && bundle && bundle.tts && !bundle.tts[k]) {
          bundle.tts[k] = '__BIN__';
        }
      }
      if (idxObj.kind === 'sfx' && onSfxUpdated) onSfxUpdated();
      return true;
    }

    function loadBinaryPack(packSpec) {
      if (!packSpec || !packSpec.packId || !packSpec.indexUrl || !packSpec.binUrl || !fetchFn) return Promise.resolve(false);
      var pid = String(packSpec.packId);
      if (binaryPacks[pid] && packStates[pid] && packStates[pid].status === 'ready') return Promise.resolve(true);
      if (binaryPackPromises[pid]) return binaryPackPromises[pid];
      packStates[pid] = { status: 'loading', error: null };
      binaryPackPromises[pid] = Promise.all([
        fetchWithTimeout(packSpec.indexUrl, null, 15000).then(function (r) { return (r && r.ok) ? r.json() : null; }),
        fetchWithTimeout(packSpec.binUrl, null, 15000).then(function (r) { return (r && r.ok && typeof r.arrayBuffer === 'function') ? r.arrayBuffer() : null; })
      ]).then(async function (pair) {
        var idxObj = pair[0];
        var binBuf = pair[1];
        if (!idxObj || !binBuf) {
          packStates[pid] = { status: 'failed', error: 'fetch_failed' };
          delete binaryPackPromises[pid];
          return false;
        }
        // Ignore stale language downloads if player switched languages mid-flight
        if (packSpec.kind === 'tts' && packSpec.lang && getLang() && packSpec.lang !== getLang()) {
          packStates[pid] = { status: 'unloaded', error: 'stale_lang' };
          delete binaryPackPromises[pid];
          return false;
        }
        if (!validateBinaryIndex(idxObj, binBuf.byteLength, packSpec)) {
          packStates[pid] = { status: 'failed', error: 'invalid_index' };
          delete binaryPackPromises[pid];
          return false;
        }
        var expectedSha = packSpec.sha256 || idxObj.sha256 || '';
        if (expectedSha) {
          var actualSha = await computeSha256Hex(binBuf);
          if (!actualSha) {
            packStates[pid] = { status: 'failed', error: 'checksum_unavailable' };
            delete binaryPackPromises[pid];
            return false;
          }
          if (actualSha !== expectedSha) {
            packStates[pid] = { status: 'failed', error: 'checksum_mismatch' };
            delete binaryPackPromises[pid];
            return false;
          }
        }
        // Re-check stale language after async SHA-256 verification so mid-hash language switches drop obsolete packs.
        if (packSpec.kind === 'tts' && packSpec.lang && getLang() && packSpec.lang !== getLang()) {
          packStates[pid] = { status: 'unloaded', error: 'stale_lang' };
          delete binaryPackPromises[pid];
          return false;
        }
        if (!registerBinaryPack(idxObj, binBuf, packSpec)) {
          packStates[pid] = { status: 'failed', error: 'register_failed' };
          delete binaryPackPromises[pid];
          return false;
        }
        delete binaryPackPromises[pid];
        return true;
      }).catch(function () {
        packStates[pid] = { status: 'failed', error: 'network_error' };
        delete binaryPackPromises[pid];
        return false;
      });
      return binaryPackPromises[pid];
    }

    function loadBinaryManifest() {
      if (binaryManifest) return Promise.resolve(binaryManifest);
      if (binaryManifestUnavailable) return Promise.resolve(null);
      if (binaryManifestPromise) return binaryManifestPromise;
      if (!fetchFn || !isHttpEnv()) return Promise.resolve(null);
      binaryManifestPromise = Promise.resolve()
        .then(function () { return fetchWithTimeout('./audio_packs_manifest.json', null, 6000); })
        .then(function (res) {
          if (!res || !res.ok) {
            // Only mark permanently unavailable on explicit 404; temporary 5xx/network errors stay recoverable!
            if (res && res.status === 404) binaryManifestUnavailable = true;
            binaryManifestPromise = null;
            return null;
          }
          return res.json();
        })
        .then(function (data) {
          if (!data) {
            binaryManifestPromise = null;
            return null;
          }
          if (data.format !== 'hljodleit-bin-manifest-v1' || !Array.isArray(data.packs)) {
            if (data && typeof data === 'object' && (data.tts || data.sfx)) {
              if (data.sfx && typeof data.sfx === 'object') { Object.assign(bundle.sfx, data.sfx); if (onSfxUpdated) onSfxUpdated(); }
              if (data.tts && typeof data.tts === 'object') { Object.assign(bundle.tts, data.tts); pruneInactiveLangs(getLang()); }
            }
            binaryManifestUnavailable = true;
            binaryManifestPromise = null;
            return null;
          }
          binaryManifest = data;
          binaryManifestPromise = null;
          return data;
        })
        .catch(function () {
          // Temporary network failure must remain recoverable on subsequent Retry
          binaryManifestPromise = null;
          return null;
        });
      return binaryManifestPromise;
    }

    function pruneInactiveLangs(activeLang) {
      var keepPrefix = activeLang + '|';
      ttsCache.pruneByPrefix(keepPrefix);
      if (isStandalone) return;
      if (bundle && bundle.tts) {
        var keys = Object.keys(bundle.tts);
        for (var i = 0; i < keys.length; i++) {
          if (!keys[i].startsWith(keepPrefix)) delete bundle.tts[keys[i]];
        }
      }
      var langKeys = Object.keys(audioLangPromises);
      for (var j = 0; j < langKeys.length; j++) {
        if (langKeys[j] !== activeLang) delete audioLangPromises[langKeys[j]];
      }
      var pIds = Object.keys(binaryPacks);
      for (var k = 0; k < pIds.length; k++) {
        var pk = binaryPacks[pIds[k]];
        if (pk && pk.kind === 'tts' && pk.lang && pk.lang !== activeLang) {
          delete binaryPacks[pIds[k]];
          delete binaryPackPromises[pIds[k]];
          delete packStates[pIds[k]];
        }
      }
      var cKeys = Object.keys(binaryClipMap);
      for (var m = 0; m < cKeys.length; m++) {
        if (!cKeys[m].startsWith(keepPrefix)) delete binaryClipMap[cKeys[m]];
      }
      invalidateLangAudioCache();
    }

    function fetchLegacyAudioBundle() {
      if (externalLegacyPromise) return externalLegacyPromise;
      if (!fetchFn) return Promise.resolve(false);
      externalLegacyPromise = fetchFn('./audio_bundle.json')
        .then(function (res) { return (res && res.ok) ? res.json() : null; })
        .then(function (data) {
          if (!data || typeof data !== 'object') {
            externalLegacyPromise = null;
            return false;
          }
          if (data.sfx && typeof data.sfx === 'object') Object.assign(bundle.sfx, data.sfx);
          if (data.tts && typeof data.tts === 'object') {
            Object.assign(bundle.tts, data.tts);
            invalidateLangAudioCache();
          }
          if (onSfxUpdated) onSfxUpdated();
          return true;
        })
        .catch(function () {
          externalLegacyPromise = null;
          return false;
        });
      return externalLegacyPromise;
    }

    function resolvePacksForRequest(manifest, opts) {
      if (!manifest || !Array.isArray(manifest.packs)) return [];
      var lang = opts.lang || getLang() || supportedLangs[0];
      var clipId = opts.clipId || null;

      // 1. Explicit packId always takes highest priority
      if (opts.packId) {
        return findPacksById(manifest.packs, opts.packId);
      }

      // 2. Authoritative manifest clipPackMap lookup when present
      var mapped = resolvePacksFromClipMap(manifest, clipId);
      if (mapped !== null) {
        return mapped;
      }

      // 3. Fallback to explicit chapter or legacy clipId inference
      var chapter = opts.chapter || (clipId ? inferChapterFromClipId(clipId) : null);
      if (clipId && chapter === null) return [];
      return filterPacksByChapter(manifest.packs, lang, chapter);
    }

    function ensurePackLoaded(req) {
      var opts = (req && typeof req === 'object') ? req : {};
      var wantPackId = opts.packId || null;
      if (opts.clipId && hasClipData(opts.clipId)) return Promise.resolve(true);
      if (wantPackId && binaryPacks[wantPackId]) return Promise.resolve(true);
      if (!fetchFn || !isHttpEnv()) return Promise.resolve(false);
      return loadBinaryManifest().then(function (manifest) {
        if (!manifest || !Array.isArray(manifest.packs)) return false;
        var matched = resolvePacksForRequest(manifest, opts);
        if (!matched.length) return false;
        return Promise.all(matched.map(function (p) { return loadBinaryPack(p); })).then(function (results) {
          var packsOk = results.length > 0 && results.every(Boolean);
          if (!packsOk) return false;
          if (opts.clipId) return hasClipData(opts.clipId);
          return true;
        });
      });
    }

    function queuePackLoadTask(pack) {
      return binaryPacks[pack.packId] ? Promise.resolve(true) : loadBinaryPack(pack);
    }

    function partitionManifestTasks(packs, lang, hasSfx, includeAllChapters) {
      var sfxTasks = [];
      var coreTasks = [];
      var storyTasks = [];
      for (var i = 0; i < packs.length; i++) {
        var p = packs[i];
        if (p.kind === 'sfx') {
          if (!hasSfx && !binaryPacks[p.packId]) sfxTasks.push(loadBinaryPack(p));
          continue;
        }
        if (p.kind !== 'tts' || p.lang !== lang) continue;
        var ch = p.chapter || 'core';
        if (ch === 'core') {
          coreTasks.push(queuePackLoadTask(p));
        } else if (includeAllChapters || ch === 'ch1') {
          storyTasks.push(queuePackLoadTask(p));
        }
      }
      return { sfxTasks: sfxTasks, coreTasks: coreTasks, storyTasks: storyTasks };
    }

    function loadManifestPackGroups(manifest, lang, hasSfx, includeAllChapters) {
      var groups = partitionManifestTasks(manifest.packs, lang, hasSfx, includeAllChapters);
      if (!groups.sfxTasks.length && !groups.coreTasks.length && !groups.storyTasks.length) {
        return Promise.resolve(Boolean(hasSfx && hasLangAudio(lang)));
      }
      return Promise.all([
        Promise.all(groups.sfxTasks),
        Promise.all(groups.coreTasks),
        Promise.all(groups.storyTasks)
      ]).then(function (results) {
        pruneInactiveLangs(getLang());
        var sfxResults = results[0];
        var coreResults = results[1];
        var sfxOk = sfxResults.length === 0 ? true : sfxResults.every(Boolean);
        // Core speech or SFX failure must NEVER be reported as a successful bundle load.
        var coreOk = coreResults.length === 0 ? hasLangAudio(lang) : coreResults.every(Boolean);
        return Boolean(sfxOk && coreOk);
      });
    }

    function loadExternalBundle(targetLang, opts) {
      var options = (opts && typeof opts === 'object') ? opts : {};
      var lang = supportedLangs.indexOf(targetLang) >= 0 ? targetLang : (getLang() || supportedLangs[0]);
      var hasSfx = Boolean((bundle && bundle.sfx && Object.keys(bundle.sfx).length > 0) || Object.keys(binarySfxMap).length > 0);
      var includeAllChapters = Boolean(options.includeAllChapters);
      if (!fetchFn || !isHttpEnv()) {
        return Promise.resolve(Boolean(hasSfx && hasLangAudio(lang)));
      }

      if (binaryManifestUnavailable) {
        return loadLegacyJsonPacks(lang, hasSfx, hasLangAudio(lang));
      }
      return loadBinaryManifest().then(function (manifest) {
        if (manifest && Array.isArray(manifest.packs) && manifest.packs.length > 0) {
          return loadManifestPackGroups(manifest, lang, hasSfx, includeAllChapters);
        }
        return loadLegacyJsonPacks(lang, hasSfx, hasLangAudio(lang));
      });
    }

    function loadLegacyJsonPacks(lang, hasSfx, hasLang) {
      var tasks = [];
      if (!hasSfx) {
        if (!externalSfxPromise) {
          externalSfxPromise = fetchFn('./audio_sfx.json')
            .then(function (res) {
              if (res && res.status === 404) return '404';
              return (res && res.ok) ? res.json() : null;
            })
            .then(function (data) {
              if (data === '404') { externalSfxPromise = null; return '404'; }
              if (!data || typeof data !== 'object') { externalSfxPromise = null; return 'err'; }
              if (data.sfx && typeof data.sfx === 'object') Object.assign(bundle.sfx, data.sfx);
              if (onSfxUpdated) onSfxUpdated();
              return 'ok';
            })
            .catch(function () {
              externalSfxPromise = null;
              return 'err';
            });
        }
        tasks.push(externalSfxPromise);
      }

      if (!hasLang) {
        if (!audioLangPromises[lang]) {
          audioLangPromises[lang] = fetchFn('./audio_' + lang + '.json')
            .then(function (res) {
              if (res && res.status === 404) return '404';
              return (res && res.ok) ? res.json() : null;
            })
            .then(function (data) {
              if (data === '404') { delete audioLangPromises[lang]; return '404'; }
              if (!data || typeof data !== 'object') { delete audioLangPromises[lang]; return 'err'; }
              if (data.tts && typeof data.tts === 'object') {
                Object.assign(bundle.tts, data.tts);
                invalidateLangAudioCache();
                pruneInactiveLangs(getLang());
              }
              return 'ok';
            })
            .catch(function () {
              delete audioLangPromises[lang];
              return 'err';
            });
        }
        tasks.push(audioLangPromises[lang]);
      }

      return Promise.all(tasks).then(function (results) {
        if (results.indexOf('404') >= 0) return fetchLegacyAudioBundle();
        return results.every(function (r) { return r === 'ok'; });
      });
    }

    function stopHtmlFallbackAudio() {
      if (currentHtmlAudio) {
        try {
          currentHtmlAudio.pause();
          if (currentHtmlAudio._blobUrl && typeof URL !== 'undefined' && URL.revokeObjectURL) {
            URL.revokeObjectURL(currentHtmlAudio._blobUrl);
          }
        } catch (_) { void _; /* expected optional API / best-effort teardown */ }
        currentHtmlAudio = null;
      }
    }

    function stopActiveNodesOnly(opts) {
      var cancelSynth = !(opts && opts.cancelSynth === false);
      if (cancelSynth) {
        var inGrace = nowPerf() < synthStartGraceUntil;
        synthSpeakUntil = 0;
        synthStartGraceUntil = 0;
        var ss = (typeof root !== 'undefined' && root && root.speechSynthesis)
          ? root.speechSynthesis
          : (typeof speechSynthesis !== 'undefined' ? speechSynthesis : null);
        // Only invoke speechSynthesis.cancel() when speech is actually active, pending, or within iOS startup grace
        if (ss && typeof ss.cancel === 'function' && (ss.speaking || ss.pending || inGrace)) {
          try { ss.cancel(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
        }
      }
      if (currentVoiceClipId) {
        ttsCache.unprotect(currentVoiceClipId);
        currentVoiceClipId = null;
      }
      if (currentVoiceSource) {
        try { currentVoiceSource.onended = null; currentVoiceSource.stop(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
        currentVoiceSource = null;
      }
      stopHtmlFallbackAudio();
    }

    function cancelPreviousVoice(context) {
      if (!currentVoiceCancel) return;
      var cancel = currentVoiceCancel;
      currentVoiceCancel = null;
      try { cancel(); } catch (err) { reportError(context || 'cancel_voice', err); }
    }

    function stopAll() {
      seqId++;
      voiceSafetyUntil = 0;
      releaseAllPendingPlays();
      if (onStopAll) {
        try { onStopAll(); } catch (err) { reportError('onStopAll', err); }
      }
      cancelPreviousVoice('stopAll_cancel');
      stopActiveNodesOnly({ cancelSynth: true });
    }

    function isSpeaking() {
      var now = nowPerf();
      var ss = (typeof root !== 'undefined' && root && root.speechSynthesis)
        ? root.speechSynthesis
        : (typeof speechSynthesis !== 'undefined' ? speechSynthesis : null);
      var synthSpeaking = now < synthSpeakUntil && (Boolean(ss && (ss.speaking || ss.pending)) || now < synthStartGraceUntil);
      var clipSpeaking = Boolean(currentVoiceSource || currentHtmlAudio || currentVoiceCancel) && now < voiceSafetyUntil;
      return Boolean(synthSpeaking || clipSpeaking);
    }

    function isBusy() {
      return isSpeaking() || pendingPlayCount > 0;
    }

    function awaitBriefly(promise) {
      if (bundleWaitMs <= 0) return Promise.resolve();
      return new Promise(function (resolve) {
        var settled = false;
        var finish = function () {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        };
        var timer = setTimeout(finish, bundleWaitMs);
        Promise.resolve(promise).then(finish, finish);
      });
    }

    function awaitBundleBriefly(targetLang) {
      return awaitBriefly(loadExternalBundle(targetLang));
    }

    function isPlayStale(mySeq, targetLang, ignoreSpeechToggle) {
      return mySeq !== seqId || getLang() !== targetLang || (!ignoreSpeechToggle && !isSpeechAllowed());
    }

    function revokeBlobUrlSafe(blobUrl) {
      if (blobUrl && typeof URL !== 'undefined' && URL.revokeObjectURL) {
        try { URL.revokeObjectURL(blobUrl); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      }
    }

    function cleanupHtmlAudioAttempt(el, blobUrl) {
      if (el && currentHtmlAudio === el) {
        stopHtmlFallbackAudio();
        return;
      }
      if (el) {
        try { el.pause(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      }
      revokeBlobUrlSafe(blobUrl);
    }

    function resolveDecodedClipBuffer(ctx, clipId, registerCancel, isCancelled) {
      var cached = ttsCache.get(clipId);
      if (cached) return Promise.resolve(cached);
      var rawArr = getClipArrayBuffer(clipId);
      if (!rawArr || !rawArr.byteLength) return Promise.reject(new Error('Empty clip bytes'));
      return decodeAudioWithTimeout(ctx, rawArr, registerCancel).then(function (decodedBuf) {
        if (isCancelled()) return null;
        return ttsCache.set(clipId, decodedBuf);
      });
    }

    function playSingleQueueBuffer(ctx, bus, clipId, clipBuf, isLast, qState) {
      return new Promise(function (resolve) {
        var settled = false;
        var gapTimer = null;
        var cancelCurrent;
        var finish = function () {
          if (settled) return;
          settled = true;
          ttsCache.unprotect(clipId);
          if (gapTimer) { clearTimeout(gapTimer); gapTimer = null; }
          if (currentVoiceCancel === cancelCurrent) currentVoiceCancel = null;
          notifyStateChange();
          resolve();
        };
        cancelCurrent = function () { qState.cancelled = true; finish(); };
        currentVoiceCancel = cancelCurrent;
        stopActiveNodesOnly();
        var src = ctx.createBufferSource();
        src._isVoice = true;
        src.buffer = clipBuf;
        var g = ctx.createGain();
        g.gain.value = 1.15;
        src.connect(g).connect(bus);
        var clipMs = Math.round(((clipBuf && clipBuf.duration) || 2) * 1000);
        voiceSafetyUntil = nowPerf() + Math.min(18000, Math.max(600, clipMs + 400));
        currentVoiceSource = src;
        currentVoiceClipId = clipId;
        src.onended = function () {
          if (currentVoiceSource === src) {
            currentVoiceSource = null;
            if (currentVoiceClipId === clipId) currentVoiceClipId = null;
          }
          if (!isLast) gapTimer = setTimeout(finish, 90);
          else finish();
        };
        try {
          src.start();
          notifyStateChange();
        } catch (startErr) {
          if (typeof console !== 'undefined' && console.warn) console.warn('voice-player start failed', startErr);
          finish();
        }
      });
    }

    function isQueueAborted(qState, shouldAbort, index) {
      return Boolean(qState.cancelled || qState.mySeq !== seqId || (shouldAbort && shouldAbort(index)));
    }

    async function playSingleQueueClip(ctx, bus, clipId, qState, shouldAbort, index, isLast) {
      if (!hasClipData(clipId)) return;
      try {
        var registerCancel = function (fn) { qState.activeDecodeCancel = fn; };
        var isCancelled = function () { return isQueueAborted(qState, shouldAbort, index); };
        var clipBuf = await resolveDecodedClipBuffer(ctx, clipId, registerCancel, isCancelled);
        if (!clipBuf || isCancelled()) return;
        ttsCache.protect(clipId);
        await playSingleQueueBuffer(ctx, bus, clipId, clipBuf, isLast, qState);
      } catch (qErr) {
        if (typeof console !== 'undefined' && console.warn) console.warn('voice-player queue clip failed', qErr);
      }
    }

    function createQueueSentinel(qState) {
      return function () {
        qState.cancelled = true;
        if (qState.activeDecodeCancel) {
          var cd = qState.activeDecodeCancel;
          qState.activeDecodeCancel = null;
          cd();
        }
      };
    }

    function normalizeQueueOpts(opts) {
      var options = (opts && typeof opts === 'object') ? opts : {};
      return {
        onEnded: typeof options.onEnded === 'function' ? options.onEnded : null,
        category: options.category || 'sys',
        resolveKey: typeof options.resolveKey === 'function' ? options.resolveKey : null,
        shouldAbort: typeof options.shouldAbort === 'function' ? options.shouldAbort : null
      };
    }

    async function playClipQueue(sysKeys, opts) {
      var qOpts = normalizeQueueOpts(opts);
      if (!isSpeechAllowed() || !Array.isArray(sysKeys) || !sysKeys.length) {
        if (qOpts.onEnded) qOpts.onEnded();
        return;
      }
      var qState = { mySeq: seqId, cancelled: false, activeDecodeCancel: null };
      var queueSentinel = createQueueSentinel(qState);
      cancelPreviousVoice('playClipQueue_prev_cancel');
      currentVoiceCancel = queueSentinel;
      voiceSafetyUntil = nowPerf() + 3000;
      try {
        var targetLang = getLang();
        await ensureAudioRunning();
        if (!hasLangAudio(targetLang)) {
          await awaitBundleBriefly(targetLang);
        }
        var ctx = getCtx();
        var bus = getVoiceBus();
        if (qState.cancelled || isPlayStale(qState.mySeq, targetLang, false) || !ctx || !bus) {
          if (!qState.cancelled && qState.mySeq === seqId && qOpts.onEnded) qOpts.onEnded();
          return;
        }
        for (var i = 0; i < sysKeys.length; i++) {
          if (isQueueAborted(qState, qOpts.shouldAbort, i)) return;
          var key = qOpts.resolveKey ? qOpts.resolveKey(i, sysKeys[i]) : sysKeys[i];
          if (!key) continue;
          var clipId = targetLang + '|' + qOpts.category + '|' + key;
          await playSingleQueueClip(ctx, bus, clipId, qState, qOpts.shouldAbort, i, i >= sysKeys.length - 1);
        }
        if (!qState.cancelled && qState.mySeq === seqId && qOpts.onEnded) qOpts.onEnded();
      } finally {
        if (currentVoiceCancel === queueSentinel) currentVoiceCancel = null;
        notifyStateChange();
      }
    }

    function ensureClipAvailable(clipId, targetLang) {
      if (hasClipData(clipId)) return Promise.resolve();
      var packP = binaryManifest
        ? ensurePackLoaded({ lang: targetLang, clipId: clipId })
        : loadExternalBundle(targetLang).then(function () {
            return hasClipData(clipId) ? true : ensurePackLoaded({ lang: targetLang, clipId: clipId });
          });
      return awaitBriefly(packP);
    }

    async function ensureRunningAudioContext(ctx, mySeq) {
      if (typeof ctx.state === 'string' && ctx.state !== 'running') {
        await ensureAudioRunning();
      }
      if (mySeq !== seqId) return { ok: false, aborted: true, reason: null };
      if (typeof ctx.state === 'string' && ctx.state !== 'running') {
        return { ok: false, aborted: false, reason: 'audio_interrupted' };
      }
      return { ok: true, aborted: false, reason: null };
    }

    function startWebAudioClipSource(ctx, bus, clipId, clipBuf, mySeq, onEnded) {
      cancelPreviousVoice('playClip_prev_cancel');
      stopActiveNodesOnly();
      ttsCache.protect(clipId);
      var src = ctx.createBufferSource();
      src._isVoice = true;
      src.buffer = clipBuf;
      var g = ctx.createGain();
      g.gain.value = 1.25;
      src.connect(g).connect(bus);
      src.onended = function () {
        ttsCache.unprotect(clipId);
        if (currentVoiceSource === src) {
          currentVoiceSource = null;
          if (currentVoiceClipId === clipId) currentVoiceClipId = null;
        }
        notifyStateChange();
        if (mySeq === seqId && onEnded) onEnded();
      };
      src.start();
      var clipMs = Math.round(((clipBuf && clipBuf.duration) || 3) * 1000);
      voiceSafetyUntil = nowPerf() + Math.min(18000, Math.max(600, clipMs + 400));
      currentVoiceSource = src;
      currentVoiceClipId = clipId;
      notifyStateChange();
    }

    async function tryPlayViaWebAudio(clipId, mySeq, onEnded, setCancelDecode, isCancelled) {
      var ctx = getCtx();
      var bus = getVoiceBus();
      if (!ctx || !bus) return { played: false, aborted: false, fallbackReason: null };
      var localReason = null;
      try {
        var clipBuf = await resolveDecodedClipBuffer(ctx, clipId, setCancelDecode, isCancelled);
        if (!clipBuf || mySeq !== seqId) return { played: false, aborted: true, fallbackReason: localReason };
        var runRes = await ensureRunningAudioContext(ctx, mySeq);
        if (runRes.aborted) return { played: false, aborted: true, fallbackReason: localReason };
        if (!runRes.ok) {
          localReason = runRes.reason;
          throw new Error('AudioContext not running: ' + ctx.state);
        }
        startWebAudioClipSource(ctx, bus, clipId, clipBuf, mySeq, onEnded);
        return { played: true, aborted: false, fallbackReason: localReason };
      } catch (err) {
        ttsCache.unprotect(clipId);
        notifyStateChange();
        if (mySeq !== seqId) return { played: false, aborted: true, fallbackReason: localReason };
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('Web Audio clip decode error, falling back to HTMLAudioElement:', clipId, err);
        }
        return { played: false, aborted: false, fallbackReason: localReason };
      }
    }

    async function tryPlayViaHtmlAudio(clipId, mySeq, onEnded, onFallback, fallbackReason) {
      var AudioCtor = (typeof Audio !== 'undefined') ? Audio : (root && root.Audio);
      if (typeof AudioCtor !== 'function' || typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
        return { played: false, aborted: false, fallbackReason: fallbackReason };
      }
      var el = null;
      var blobUrl = null;
      try {
        if (mySeq !== seqId) return { played: false, aborted: true, fallbackReason: fallbackReason };
        stopActiveNodesOnly();
        var blobBytes = getClipArrayBuffer(clipId);
        if (!blobBytes || !blobBytes.byteLength) throw new Error('Empty clip bytes');
        blobUrl = URL.createObjectURL(new Blob([blobBytes], { type: 'audio/mpeg' }));
        el = new AudioCtor(blobUrl);
        el._blobUrl = blobUrl;
        el.playsInline = true;
        var rawVol = Number(getVolume());
        el.volume = Math.min(1, Math.max(0.1, Number.isFinite(rawVol) ? rawVol : 0.85));
        voiceSafetyUntil = nowPerf() + 15000;
        currentHtmlAudio = el;
        el.onended = function () {
          if (currentHtmlAudio === el) currentHtmlAudio = null;
          revokeBlobUrlSafe(blobUrl);
          if (mySeq === seqId && onEnded) onEnded();
        };
        el.onerror = function () {
          if (currentHtmlAudio === el) currentHtmlAudio = null;
          revokeBlobUrlSafe(blobUrl);
          if (mySeq !== seqId) return;
          if (onFallback) onFallback(false, resolveFallbackReason(fallbackReason));
          if (onEnded) onEnded();
        };
        await el.play();
        if (mySeq !== seqId) {
          cleanupHtmlAudioAttempt(el, blobUrl);
          return { played: false, aborted: true, fallbackReason: fallbackReason };
        }
        return { played: true, aborted: false, fallbackReason: fallbackReason };
      } catch (htmlErr) {
        cleanupHtmlAudioAttempt(el, blobUrl);
        if (mySeq !== seqId) return { played: false, aborted: true, fallbackReason: fallbackReason };
        voiceSafetyUntil = 0;
        var resolvedReason = resolveFallbackReason(fallbackReason);
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('HTMLAudio fallback error:', clipId, htmlErr);
        }
        return { played: false, aborted: false, fallbackReason: resolvedReason };
      }
    }

    function registerPendingPlay(onReleaseCancel) {
      var released = false;
      var release = function () {
        if (released) return;
        released = true;
        pendingPlayCount = Math.max(0, pendingPlayCount - 1);
        var idx = activePendingReleases.indexOf(release);
        if (idx >= 0) activePendingReleases.splice(idx, 1);
        onReleaseCancel();
      };
      pendingPlayCount++;
      activePendingReleases.push(release);
      return {
        isReleased: function () { return released; },
        release: release
      };
    }

    async function playClip(groupId, lineKey, opts) {
      var options = (opts && typeof opts === 'object') ? opts : {};
      var onEnded = typeof options.onEnded === 'function' ? options.onEnded : null;
      var onFallback = typeof options.onFallback === 'function' ? options.onFallback : null;
      var interrupt = options.interrupt !== false;
      var ignoreToggle = Boolean(options.ignoreSpeechToggle);
      if (!ignoreToggle && !isSpeechAllowed()) {
        if (onEnded) onEnded();
        return false;
      }

      if (interrupt) {
        stopAll();
        stopHtmlFallbackAudio();
      } else if (isBusy()) {
        return false;
      }
      var mySeq = seqId;
      var targetLang = getLang();
      var fallbackReason = 'clip_missing';
      var cancelDecode = null;
      var token = registerPendingPlay(function () {
        if (cancelDecode) {
          var cd = cancelDecode;
          cancelDecode = null;
          cd();
        }
      });
      try {
        voiceSafetyUntil = nowPerf() + 3000;
        await ensureAudioRunning();
        if (isPlayStale(mySeq, targetLang, ignoreToggle)) return false;

        var clipId = targetLang + '|' + groupId + '|' + lineKey;
        if (!hasClipData(clipId)) {
          await ensureClipAvailable(clipId, targetLang);
          if (isPlayStale(mySeq, targetLang, ignoreToggle)) return false;
        }

        if (hasClipData(clipId)) {
          var webRes = await tryPlayViaWebAudio(
            clipId,
            mySeq,
            onEnded,
            function (fn) { cancelDecode = fn; },
            function () { return mySeq !== seqId || token.isReleased(); }
          );
          if (webRes.played) return true;
          if (webRes.aborted) return false;
          if (webRes.fallbackReason) fallbackReason = webRes.fallbackReason;

          var htmlRes = await tryPlayViaHtmlAudio(clipId, mySeq, onEnded, onFallback, fallbackReason);
          if (htmlRes.played) return true;
          if (htmlRes.aborted) return false;
          if (htmlRes.fallbackReason) fallbackReason = htmlRes.fallbackReason;
        }

        voiceSafetyUntil = 0;
        fallbackReason = resolveFallbackReason(fallbackReason);
        if (onFallback) onFallback(interrupt, fallbackReason);
        if (onEnded) onEnded();
        return false;
      } finally {
        token.release();
      }
    }

    return {
      getSeqId: function () { return seqId; },
      hasLangAudio: hasLangAudio,
      pruneInactiveLangs: pruneInactiveLangs,
      loadExternalBundle: loadExternalBundle,
      getExternalSfxPromise: function () { return externalSfxPromise; },
      getTtsBuffer: function (id) { return ttsCache.get(id); },
      setTtsBuffer: function (id, buf) { return ttsCache.set(id, buf); },
      deleteTtsBuffer: function (id) { return ttsCache.delete(id); },
      clearTtsBuffers: function () { ttsCache.clear(); },
      getTtsBufferCount: function () { return ttsCache.size; },
      getTtsBufferBytes: function () { return ttsCache.totalBytes; },
      getClipArrayBuffer: getClipArrayBuffer,
      getSfxArrayBuffer: getSfxArrayBuffer,
      hasClipData: hasClipData,
      registerBinaryPack: registerBinaryPack,
      validateBinaryIndex: validateBinaryIndex,
      loadBinaryPack: loadBinaryPack,
      loadBinaryManifest: loadBinaryManifest,
      ensurePackLoaded: ensurePackLoaded,
      getPackStates: function () {
        var out = {};
        var ids = Object.keys(packStates);
        for (var i = 0; i < ids.length; i++) out[ids[i]] = Object.assign({}, packStates[ids[i]]);
        return out;
      },
      getBinaryPackStats: function () {
        var ids = Object.keys(binaryPacks);
        var bytes = 0;
        for (var i = 0; i < ids.length; i++) bytes += binaryPacks[ids[i]].byteLength || 0;
        return { packCount: ids.length, packIds: ids, totalPackBytes: bytes, decodedBytes: ttsCache.totalBytes, decodedCount: ttsCache.size };
      },
      setSynthSpeakUntil: function (ms) {
        var val = Number(ms) || 0;
        synthSpeakUntil = val;
        if (val > 0) {
          synthStartGraceUntil = Math.min(val, nowPerf() + 600);
        } else {
          synthStartGraceUntil = 0;
        }
      },
      getSynthSpeakUntil: function () { return synthSpeakUntil; },
      setVoiceSafetyUntil: function (ms) { voiceSafetyUntil = ms; },
      isSpeaking: isSpeaking,
      isBusy: isBusy,
      stopHtmlFallbackAudio: stopHtmlFallbackAudio,
      stopActiveNodesOnly: stopActiveNodesOnly,
      stopAll: stopAll,
      playClipQueue: playClipQueue,
      playClip: playClip,
      dispose: function () {
        stopAll();
        ttsCache.clear();
      },
      reset: function () {
        stopAll();
        ttsCache.clear();
      }
    };
  }

  var api = {
    createVoicePlayer: createVoicePlayer,
    inferChapterFromClipId: inferChapterFromClipId,
    validateBinaryIndex: validateBinaryIndex
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.AudioGameEngine = root.AudioGameEngine || {};
    root.AudioGameEngine.VoicePlayer = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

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

  function createVoicePlayer(hooks) {
    var cfg = (hooks && typeof hooks === 'object') ? hooks : {};
    var bundle = cfg.bundle || { sfx: {}, tts: {} };
    var isStandalone = Boolean(cfg.isStandalone);
    var supportedLangs = Array.isArray(cfg.supportedLangs) && cfg.supportedLangs.length
      ? cfg.supportedLangs.slice()
      : ['is', 'en', 'da'];
    var maxCache = (typeof cfg.maxTtsCache === 'number' && Number.isFinite(cfg.maxTtsCache) && cfg.maxTtsCache >= 1)
      ? Math.floor(cfg.maxTtsCache)
      : 40;
    var maxTtsBytes = (typeof cfg.maxTtsBytes === 'number' && Number.isFinite(cfg.maxTtsBytes) && cfg.maxTtsBytes >= 1024)
      ? Math.floor(cfg.maxTtsBytes)
      : 14 * 1024 * 1024;
    var bundleWaitMs = (typeof cfg.bundleWaitMs === 'number' && Number.isFinite(cfg.bundleWaitMs) && cfg.bundleWaitMs >= 0)
      ? Math.floor(cfg.bundleWaitMs)
      : 150;
    var decodeTimeoutMs = (typeof cfg.decodeTimeoutMs === 'number' && Number.isFinite(cfg.decodeTimeoutMs) && cfg.decodeTimeoutMs > 0)
      ? Math.floor(cfg.decodeTimeoutMs)
      : 10000;
    var ttsCache = new LruBufferCache(maxCache, maxTtsBytes);
    var binaryPacks = {}; // packId -> { kind, lang, buffer: ArrayBuffer, entries: { clipId: [offset, len] }, byteLength, sha256 }
    var binaryClipMap = {}; // clipId -> { packId, offset, length }
    var binarySfxMap = {}; // sfxId -> { packId, offset, length }
    var binaryManifest = null;
    var binaryManifestUnavailable = false;
    var binaryManifestPromise = null;
    var binaryPackPromises = {};

    var getCtx = typeof cfg.getCtx === 'function' ? cfg.getCtx : function () { return null; };
    var getVoiceBus = typeof cfg.getVoiceBus === 'function' ? cfg.getVoiceBus : function () { return null; };
    var getLang = typeof cfg.getLang === 'function' ? cfg.getLang : function () { return supportedLangs[0]; };
    var getVolume = typeof cfg.getVolume === 'function' ? cfg.getVolume : function () { return 0.85; };
    var isSpeechAllowed = typeof cfg.isSpeechAllowed === 'function' ? cfg.isSpeechAllowed : function () { return true; };
    var ensureAudioRunning = typeof cfg.ensureAudioRunning === 'function' ? cfg.ensureAudioRunning : function () { return Promise.resolve(); };
    var onSfxUpdated = typeof cfg.onSfxUpdated === 'function' ? cfg.onSfxUpdated : null;
    var onStopAll = typeof cfg.onStopAll === 'function' ? cfg.onStopAll : null;
    var onStateChange = typeof cfg.onStateChange === 'function' ? cfg.onStateChange : null;
    function notifyStateChange() {
      if (onStateChange) {
        try { onStateChange(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      }
    }
    var nowPerf = typeof cfg.nowPerf === 'function'
      ? cfg.nowPerf
      : function () { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); };
    var fetchFn = typeof cfg.fetchFn === 'function'
      ? cfg.fetchFn
      : (typeof fetch === 'function' ? fetch : null);
    var isHttpEnv = typeof cfg.isHttpEnv === 'function'
      ? cfg.isHttpEnv
      : function () { return typeof location !== 'undefined' && location.protocol && location.protocol.startsWith('http'); };

    var audioLangPromises = {};
    var packStates = {};
    var externalSfxPromise = null;
    var externalLegacyPromise = null;
    var langAudioCache = Object.create(null);
    function invalidateLangAudioCache() {
      langAudioCache = Object.create(null);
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
        if (/^(?:ch[1-5]|(?:intro|meadow|pip|bubbles)_.+)$/.test(cid)) {
          return 'ch1';
        }
        return null;
      }
      return 'core';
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
        try { list[i](); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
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

    function validateBinaryIndex(idxObj, binByteLength, expectedSpec) {
      if (!idxObj || typeof idxObj !== 'object' || idxObj.format !== 'hljodleit-bin-v1') return false;
      if (!idxObj.entries || typeof idxObj.entries !== 'object' || Array.isArray(idxObj.entries)) return false;
      if (!Number.isInteger(idxObj.byteLength) || idxObj.byteLength <= 0 || idxObj.byteLength !== binByteLength) return false;
      var keys = Object.keys(idxObj.entries);
      if (!keys.length) return false;
      if (expectedSpec && typeof expectedSpec === 'object') {
        if (expectedSpec.packId && String(idxObj.packId || '') !== String(expectedSpec.packId)) return false;
        if (expectedSpec.kind && String(idxObj.kind || 'tts') !== String(expectedSpec.kind)) return false;
        if (expectedSpec.lang !== undefined && (idxObj.lang || null) !== (expectedSpec.lang || null)) return false;
        if (expectedSpec.chapter !== undefined && (idxObj.chapter || null) !== (expectedSpec.chapter || null)) return false;
        if (Number.isInteger(expectedSpec.byteLength) && expectedSpec.byteLength !== binByteLength) return false;
        if (Number.isInteger(expectedSpec.clipCount) && expectedSpec.clipCount !== keys.length) return false;
        if (expectedSpec.sha256 && idxObj.sha256 && idxObj.sha256 !== expectedSpec.sha256) return false;
      }
      var spans = [];
      var langPrefix = (idxObj.kind !== 'sfx' && idxObj.lang) ? (idxObj.lang + '|') : null;
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (!k || (langPrefix && !k.startsWith(langPrefix))) return false;
        var span = idxObj.entries[k];
        if (!Array.isArray(span) || span.length < 2) return false;
        var off = span[0];
        var len = span[1];
        if (!Number.isInteger(off) || !Number.isInteger(len) || off < 0 || len <= 0 || (off + len) > binByteLength) {
          return false;
        }
        spans.push([off, off + len]);
      }
      spans.sort(function (a, b) { return a[0] - b[0]; });
      for (var j = 1; j < spans.length; j++) {
        if (spans[j][0] < spans[j - 1][1]) return false;
      }
      return true;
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
      var wantPackId = opts.packId || null;
      var clipId = opts.clipId || null;
      var explicitChapter = opts.chapter || null;
      var matched = [];

      // 1. Explicit packId always takes highest priority
      if (wantPackId) {
        for (var i = 0; i < manifest.packs.length; i++) {
          if (manifest.packs[i].packId === wantPackId) matched.push(manifest.packs[i]);
        }
        return matched;
      }

      // 2. Authoritative manifest clipPackMap lookup when present
      if (clipId && manifest.clipPackMap && typeof manifest.clipPackMap === 'object' && !Array.isArray(manifest.clipPackMap)) {
        if (Object.prototype.hasOwnProperty.call(manifest.clipPackMap, clipId)) {
          var authPackId = manifest.clipPackMap[clipId];
          if (typeof authPackId === 'string' && authPackId) {
            for (var a = 0; a < manifest.packs.length; a++) {
              if (manifest.packs[a].packId === authPackId) {
                matched.push(manifest.packs[a]);
                break;
              }
            }
          }
          return matched;
        }
        // If manifest provides an authoritative story clipPackMap and a story clip is absent, do not guess ch1
        var cParts = String(clipId).split('|');
        if (cParts.length >= 3 && cParts[1] === 'story' && Object.keys(manifest.clipPackMap).length > 0) {
          return [];
        }
      }

      // 3. Fallback to explicit chapter or legacy clipId inference
      var chapter = explicitChapter || (clipId ? inferChapterFromClipId(clipId) : null);
      if (clipId && chapter === null) return [];
      for (var j = 0; j < manifest.packs.length; j++) {
        var p = manifest.packs[j];
        if (chapter === 'sfx') {
          if (p.kind === 'sfx') matched.push(p);
        } else if (p.kind === 'tts' && p.lang === lang && (!chapter || (p.chapter || 'core') === chapter)) {
          matched.push(p);
        }
      }
      return matched;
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
          var sfxTasks = [];
          var coreTasks = [];
          var storyTasks = [];
          for (var i = 0; i < manifest.packs.length; i++) {
            var p = manifest.packs[i];
            if (p.kind === 'sfx') {
              if (!hasSfx && !binaryPacks[p.packId]) sfxTasks.push(loadBinaryPack(p));
            } else if (p.kind === 'tts' && p.lang === lang) {
              var ch = p.chapter || 'core';
              if (ch === 'core') {
                coreTasks.push(binaryPacks[p.packId] ? Promise.resolve(true) : loadBinaryPack(p));
              } else if (includeAllChapters || ch === 'ch1') {
                storyTasks.push(binaryPacks[p.packId] ? Promise.resolve(true) : loadBinaryPack(p));
              }
            }
          }
          var allTasks = sfxTasks.concat(coreTasks, storyTasks);
          if (!allTasks.length) {
            return Boolean(hasSfx && hasLangAudio(lang));
          }
          return Promise.all([
            Promise.all(sfxTasks),
            Promise.all(coreTasks),
            Promise.all(storyTasks)
          ]).then(function (groups) {
            pruneInactiveLangs(getLang());
            var sfxResults = groups[0];
            var coreResults = groups[1];
            var sfxOk = sfxResults.length === 0 ? true : sfxResults.every(Boolean);
            // Core speech or SFX failure must NEVER be reported as a successful bundle load.
            var coreOk = coreResults.length === 0 ? hasLangAudio(lang) : coreResults.every(Boolean);
            if (!sfxOk || !coreOk) return false;
            return true;
          });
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

    function stopAll() {
      seqId++;
      voiceSafetyUntil = 0;
      releaseAllPendingPlays();
      if (onStopAll) {
        try { onStopAll(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      }
      if (currentVoiceCancel) {
        var cancel = currentVoiceCancel;
        currentVoiceCancel = null;
        try { cancel(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      }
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

    async function playClipQueue(sysKeys, opts) {
      var options = (opts && typeof opts === 'object') ? opts : {};
      var onEnded = typeof options.onEnded === 'function' ? options.onEnded : null;
      var category = options.category || 'sys';
      var resolveKey = typeof options.resolveKey === 'function' ? options.resolveKey : null;
      var shouldAbort = typeof options.shouldAbort === 'function' ? options.shouldAbort : null;
      if (!isSpeechAllowed() || !Array.isArray(sysKeys) || !sysKeys.length) {
        if (onEnded) onEnded();
        return;
      }
      var mySeq = seqId;
      var cancelled = false;
      var activeQueueDecodeCancel = null;
      var queueSentinel = function () {
        cancelled = true;
        if (activeQueueDecodeCancel) {
          var cd = activeQueueDecodeCancel;
          activeQueueDecodeCancel = null;
          cd();
        }
      };
      if (currentVoiceCancel) {
        var prevQueueCancel = currentVoiceCancel;
        currentVoiceCancel = null;
        try { prevQueueCancel(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
      }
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
        if (cancelled || mySeq !== seqId || getLang() !== targetLang || !isSpeechAllowed() || !ctx || !bus || !sysKeys.length) {
          if (!cancelled && mySeq === seqId && onEnded) onEnded();
          return;
        }
        for (var i = 0; i < sysKeys.length; i++) {
          if (cancelled || mySeq !== seqId || (shouldAbort && shouldAbort(i))) return;
          var key = resolveKey ? resolveKey(i, sysKeys[i]) : sysKeys[i];
          if (!key) continue;
          var clipId = targetLang + '|' + category + '|' + key;
          if (!hasClipData(clipId)) continue;
          try {
            var clipBuf = ttsCache.get(clipId);
            if (!clipBuf) {
              var rawArr = getClipArrayBuffer(clipId);
              if (!rawArr || !rawArr.byteLength) continue;
              var qDecoded = await decodeAudioWithTimeout(ctx, rawArr, function (fn) { activeQueueDecodeCancel = fn; });
              if (cancelled || mySeq !== seqId || (shouldAbort && shouldAbort(i))) return;
              clipBuf = ttsCache.set(clipId, qDecoded);
            }
            if (cancelled || mySeq !== seqId || (shouldAbort && shouldAbort(i))) return;
            ttsCache.protect(clipId);
            await new Promise(function (resolve) {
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
              cancelCurrent = function () { cancelled = true; finish(); };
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
              var isLast = i >= sysKeys.length - 1;
              src.onended = function () {
                if (currentVoiceSource === src) {
                  currentVoiceSource = null;
                  if (currentVoiceClipId === clipId) currentVoiceClipId = null;
                }
                if (!isLast) gapTimer = setTimeout(finish, 90);
                else finish();
              };
              try { src.start(); } catch (startErr) { if (typeof console !== 'undefined' && console.warn) console.warn('voice-player start failed', startErr); finish(); }
            });
          } catch (qErr) {
            if (typeof console !== 'undefined' && console.warn) console.warn('voice-player queue clip failed', qErr);
          }
        }
        if (!cancelled && mySeq === seqId && onEnded) onEnded();
      } finally {
        if (currentVoiceCancel === queueSentinel) currentVoiceCancel = null;
        notifyStateChange();
      }
    }

    async function playClip(groupId, lineKey, opts) {
      var options = (opts && typeof opts === 'object') ? opts : {};
      var onEnded = typeof options.onEnded === 'function' ? options.onEnded : null;
      var onFallback = typeof options.onFallback === 'function' ? options.onFallback : null;
      var interrupt = options.interrupt !== false;
      var allowPlayback = Boolean(options.ignoreSpeechToggle) || isSpeechAllowed();
      if (!allowPlayback) {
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
      var playReleased = false;
      var cancelDecode = null;
      var releasePending = function () {
        if (playReleased) return;
        playReleased = true;
        pendingPlayCount = Math.max(0, pendingPlayCount - 1);
        var idx = activePendingReleases.indexOf(releasePending);
        if (idx >= 0) activePendingReleases.splice(idx, 1);
        if (cancelDecode) {
          var cd = cancelDecode;
          cancelDecode = null;
          cd();
        }
      };
      pendingPlayCount++;
      activePendingReleases.push(releasePending);
      try {
        voiceSafetyUntil = nowPerf() + 3000;
        await ensureAudioRunning();
        if (mySeq !== seqId || getLang() !== targetLang || (!options.ignoreSpeechToggle && !isSpeechAllowed())) return false;

        var clipId = targetLang + '|' + groupId + '|' + lineKey;
        if (!hasClipData(clipId)) {
          var packP = binaryManifest
            ? ensurePackLoaded({ lang: targetLang, clipId: clipId })
            : loadExternalBundle(targetLang).then(function () {
                return hasClipData(clipId) ? true : ensurePackLoaded({ lang: targetLang, clipId: clipId });
              });
          await awaitBriefly(packP);
          if (mySeq !== seqId || getLang() !== targetLang || (!options.ignoreSpeechToggle && !isSpeechAllowed())) return false;
        }

        if (hasClipData(clipId)) {
          var ctx = getCtx();
          var bus = getVoiceBus();
          if (ctx && bus) {
            try {
              var clipBuf = ttsCache.get(clipId);
              if (!clipBuf) {
                var rawArr2 = getClipArrayBuffer(clipId);
                if (!rawArr2 || !rawArr2.byteLength) throw new Error('Empty clip bytes');
                var decodedBuf = await decodeAudioWithTimeout(ctx, rawArr2, function (fn) { cancelDecode = fn; });
                if (mySeq !== seqId || playReleased) return false;
                clipBuf = ttsCache.set(clipId, decodedBuf);
              }
              if (mySeq !== seqId) return false;
              if (typeof ctx.state === 'string' && ctx.state !== 'running') {
                await ensureAudioRunning();
              }
              if (mySeq !== seqId) return false;
              if (typeof ctx.state === 'string' && ctx.state !== 'running') {
                fallbackReason = 'audio_interrupted';
                throw new Error('AudioContext not running: ' + ctx.state);
              }
              if (currentVoiceCancel) {
                var prevCancel = currentVoiceCancel;
                currentVoiceCancel = null;
                try { prevCancel(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
              }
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
              return true;
            } catch (err) {
              ttsCache.unprotect(clipId);
              notifyStateChange();
              if (mySeq !== seqId) return false;
              if (typeof console !== 'undefined' && console.warn) {
                console.warn('Web Audio clip decode error, falling back to HTMLAudioElement:', clipId, err);
              }
            }
          }

          var AudioCtor = (typeof Audio !== 'undefined') ? Audio : (root && root.Audio);
          if (typeof AudioCtor === 'function' && typeof Blob !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
            var el = null;
            var blobUrl = null;
            try {
              if (mySeq !== seqId) return false;
              stopActiveNodesOnly();
              var blobBytes = getClipArrayBuffer(clipId);
              if (!blobBytes || !blobBytes.byteLength) throw new Error('Empty clip bytes');
              var blob = new Blob([blobBytes], { type: 'audio/mpeg' });
              blobUrl = URL.createObjectURL(blob);
              el = new AudioCtor(blobUrl);
              el._blobUrl = blobUrl;
              el.playsInline = true;
              var rawVol = Number(getVolume());
              el.volume = Math.min(1, Math.max(0.1, Number.isFinite(rawVol) ? rawVol : 0.85));
              voiceSafetyUntil = nowPerf() + 15000;
              currentHtmlAudio = el;
              el.onended = function () {
                if (currentHtmlAudio === el) currentHtmlAudio = null;
                try { URL.revokeObjectURL(blobUrl); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
                if (mySeq === seqId && onEnded) onEnded();
              };
              el.onerror = function () {
                if (currentHtmlAudio === el) currentHtmlAudio = null;
                try { URL.revokeObjectURL(blobUrl); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
                if (mySeq === seqId) {
                  if (onFallback) onFallback(false, resolveFallbackReason(fallbackReason));
                  if (onEnded) onEnded();
                }
              };
              await el.play();
              if (mySeq !== seqId) {
                if (currentHtmlAudio === el) stopHtmlFallbackAudio();
                else {
                  try { el.pause(); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
                  try { URL.revokeObjectURL(blobUrl); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
                }
                return false;
              }
              return true;
            } catch (htmlErr) {
              if (el && currentHtmlAudio === el) stopHtmlFallbackAudio();
              else {
                if (el) { try { el.pause(); } catch (_) { void _; /* expected optional API / best-effort teardown */ } }
                if (blobUrl && typeof URL !== 'undefined' && URL.revokeObjectURL) {
                  try { URL.revokeObjectURL(blobUrl); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
                }
              }
              if (mySeq !== seqId) return false;
              voiceSafetyUntil = 0;
              fallbackReason = resolveFallbackReason(fallbackReason);
              if (typeof console !== 'undefined' && console.warn) {
                console.warn('HTMLAudio fallback error:', clipId, htmlErr);
              }
            }
          }
        }

        voiceSafetyUntil = 0;
        fallbackReason = resolveFallbackReason(fallbackReason);
        if (onFallback) onFallback(interrupt, fallbackReason);
        if (onEnded) onEnded();
        return false;
      } finally {
        releasePending();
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

  var api = { createVoicePlayer: createVoicePlayer };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.AudioGameEngine = root.AudioGameEngine || {};
    root.AudioGameEngine.VoicePlayer = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

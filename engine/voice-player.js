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
    var externalSfxPromise = null;
    var externalLegacyPromise = null;

    var seqId = 0;
    var voiceSafetyUntil = 0;
    var synthSpeakUntil = 0;
    var synthStartGraceUntil = 0;
    var currentVoiceSource = null;
    var currentVoiceCancel = null;
    var currentHtmlAudio = null;

    function hasLangAudio(lang) {
      var prefix = lang + '|';
      if (bundle && bundle.tts) {
        var keys = Object.keys(bundle.tts);
        for (var i = 0; i < keys.length; i++) {
          if (keys[i].startsWith(prefix)) return true;
        }
      }
      var bKeys = Object.keys(binaryClipMap);
      for (var j = 0; j < bKeys.length; j++) {
        if (bKeys[j].startsWith(prefix)) return true;
      }
      return false;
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

    function validateBinaryIndex(idxObj, binByteLength) {
      if (!idxObj || typeof idxObj !== 'object' || idxObj.format !== 'hljodleit-bin-v1') return false;
      if (!idxObj.entries || typeof idxObj.entries !== 'object' || Array.isArray(idxObj.entries)) return false;
      if (typeof idxObj.byteLength !== 'number' || idxObj.byteLength <= 0 || idxObj.byteLength !== binByteLength) return false;
      var keys = Object.keys(idxObj.entries);
      if (!keys.length) return false;
      for (var i = 0; i < keys.length; i++) {
        var span = idxObj.entries[keys[i]];
        if (!Array.isArray(span) || span.length < 2) return false;
        var off = span[0];
        var len = span[1];
        if (typeof off !== 'number' || typeof len !== 'number' || off < 0 || len <= 0 || (off + len) > binByteLength) {
          return false;
        }
      }
      return true;
    }

    function registerBinaryPack(idxObj, binBuf) {
      if (!binBuf || !validateBinaryIndex(idxObj, binBuf.byteLength)) return false;
      var packId = String(idxObj.packId || 'pack');
      binaryPacks[packId] = {
        packId: packId,
        kind: idxObj.kind || 'tts',
        lang: idxObj.lang || null,
        chapter: idxObj.chapter || null,
        version: idxObj.version || '',
        sha256: idxObj.sha256 || '',
        byteLength: binBuf.byteLength,
        buffer: binBuf,
        entries: idxObj.entries
      };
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
      if (binaryPacks[packSpec.packId]) return Promise.resolve(true);
      if (binaryPackPromises[packSpec.packId]) return binaryPackPromises[packSpec.packId];
      binaryPackPromises[packSpec.packId] = Promise.all([
        fetchFn(packSpec.indexUrl).then(function (r) { return (r && r.ok) ? r.json() : null; }),
        fetchFn(packSpec.binUrl).then(function (r) { return (r && r.ok && typeof r.arrayBuffer === 'function') ? r.arrayBuffer() : null; })
      ]).then(function (pair) {
        var idxObj = pair[0];
        var binBuf = pair[1];
        if (!idxObj || !binBuf || !registerBinaryPack(idxObj, binBuf)) {
          delete binaryPackPromises[packSpec.packId];
          return false;
        }
        return true;
      }).catch(function () {
        delete binaryPackPromises[packSpec.packId];
        return false;
      });
      return binaryPackPromises[packSpec.packId];
    }

    function loadBinaryManifest() {
      if (binaryManifest) return Promise.resolve(binaryManifest);
      if (binaryManifestUnavailable) return Promise.resolve(null);
      if (binaryManifestPromise) return binaryManifestPromise;
      if (!fetchFn || !isHttpEnv()) return Promise.resolve(null);
      binaryManifestPromise = Promise.resolve()
        .then(function () { return fetchFn('./audio_packs_manifest.json'); })
        .then(function (res) {
          if (!res || !res.ok) {
            binaryManifestUnavailable = true;
            return null;
          }
          return res.json();
        })
        .then(function (data) {
          if (!data || data.format !== 'hljodleit-bin-manifest-v1' || !Array.isArray(data.packs)) {
            if (data && typeof data === 'object' && (data.tts || data.sfx)) {
              if (data.sfx && typeof data.sfx === 'object') { Object.assign(bundle.sfx, data.sfx); if (onSfxUpdated) onSfxUpdated(); }
              if (data.tts && typeof data.tts === 'object') { Object.assign(bundle.tts, data.tts); pruneInactiveLangs(getLang()); }
            }
            binaryManifestUnavailable = true;
            binaryManifestPromise = null;
            return null;
          }
          binaryManifest = data;
          return data;
        })
        .catch(function () {
          binaryManifestUnavailable = true;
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
        }
      }
      var cKeys = Object.keys(binaryClipMap);
      for (var m = 0; m < cKeys.length; m++) {
        if (!cKeys[m].startsWith(keepPrefix)) delete binaryClipMap[cKeys[m]];
      }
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
          if (data.tts && typeof data.tts === 'object') Object.assign(bundle.tts, data.tts);
          if (onSfxUpdated) onSfxUpdated();
          return true;
        })
        .catch(function () {
          externalLegacyPromise = null;
          return false;
        });
      return externalLegacyPromise;
    }

    function loadExternalBundle(targetLang) {
      var lang = supportedLangs.indexOf(targetLang) >= 0 ? targetLang : (getLang() || supportedLangs[0]);
      var hasSfx = Boolean((bundle && bundle.sfx && Object.keys(bundle.sfx).length > 0) || Object.keys(binarySfxMap).length > 0);
      var hasLang = hasLangAudio(lang);
      if (hasSfx && hasLang) return Promise.resolve(true);
      if (!fetchFn || !isHttpEnv()) return Promise.resolve(false);

      if (binaryManifestUnavailable) {
        return loadLegacyJsonPacks(lang, hasSfx, hasLang);
      }
      return loadBinaryManifest().then(function (manifest) {
        if (manifest && Array.isArray(manifest.packs) && manifest.packs.length > 0) {
          var binTasks = [];
          for (var i = 0; i < manifest.packs.length; i++) {
            var p = manifest.packs[i];
            if (!hasSfx && p.kind === 'sfx') binTasks.push(loadBinaryPack(p));
            if (!hasLang && p.kind === 'tts' && p.lang === lang) binTasks.push(loadBinaryPack(p));
          }
          if (binTasks.length > 0) {
            return Promise.all(binTasks).then(function (results) {
              pruneInactiveLangs(getLang());
              if (results.some(Boolean)) return true;
              return loadLegacyJsonPacks(lang, hasSfx, hasLang);
            });
          }
        }
        return loadLegacyJsonPacks(lang, hasSfx, hasLang);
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
        } catch (_) {}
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
          try { ss.cancel(); } catch (_) {}
        }
      }
      if (currentVoiceSource) {
        try { currentVoiceSource.onended = null; currentVoiceSource.stop(); } catch (_) {}
        currentVoiceSource = null;
      }
      stopHtmlFallbackAudio();
    }

    function stopAll() {
      seqId++;
      voiceSafetyUntil = 0;
      if (onStopAll) {
        try { onStopAll(); } catch (_) {}
      }
      if (currentVoiceCancel) {
        var cancel = currentVoiceCancel;
        currentVoiceCancel = null;
        try { cancel(); } catch (_) {}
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

    function awaitBundleBriefly(targetLang) {
      var loadP = loadExternalBundle(targetLang);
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
        Promise.resolve(loadP).then(finish, finish);
      });
    }

    async function playClipQueue(sysKeys, opts) {
      var options = (opts && typeof opts === 'object') ? opts : {};
      var onEnded = typeof options.onEnded === 'function' ? options.onEnded : null;
      var category = options.category || 'sys';
      if (!isSpeechAllowed() || !Array.isArray(sysKeys) || !sysKeys.length) {
        if (onEnded) onEnded();
        return;
      }
      var mySeq = seqId;
      var cancelled = false;
      var queueSentinel = function () { cancelled = true; };
      currentVoiceCancel = queueSentinel;
      voiceSafetyUntil = nowPerf() + 9000;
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
          if (cancelled || mySeq !== seqId) return;
          var key = sysKeys[i];
          var clipId = targetLang + '|' + category + '|' + key;
          if (!hasClipData(clipId)) continue;
          try {
            var clipBuf = ttsCache.get(clipId);
            if (!clipBuf) {
              var rawArr = getClipArrayBuffer(clipId);
              if (!rawArr || !rawArr.byteLength) continue;
              clipBuf = ttsCache.set(clipId, await ctx.decodeAudioData(rawArr));
            }
            if (cancelled || mySeq !== seqId) return;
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
              voiceSafetyUntil = nowPerf() + Math.min(18000, Math.max(3000, clipMs + 1500));
              currentVoiceSource = src;
              var isLast = i >= sysKeys.length - 1;
              src.onended = function () {
                if (currentVoiceSource === src) currentVoiceSource = null;
                if (!isLast) gapTimer = setTimeout(finish, 90);
                else finish();
              };
              try { src.start(); } catch (_) { finish(); }
            });
          } catch (_) {}
        }
        if (!cancelled && mySeq === seqId && onEnded) onEnded();
      } finally {
        if (currentVoiceCancel === queueSentinel) currentVoiceCancel = null;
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
      }
      var mySeq = seqId;
      var targetLang = getLang();
      voiceSafetyUntil = nowPerf() + 9000;
      await ensureAudioRunning();
      if (mySeq !== seqId || getLang() !== targetLang || (!options.ignoreSpeechToggle && !isSpeechAllowed())) return false;

      var clipId = targetLang + '|' + groupId + '|' + lineKey;
      if (!hasClipData(clipId) && !hasLangAudio(targetLang)) {
        await awaitBundleBriefly(targetLang);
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
              clipBuf = ttsCache.set(clipId, await ctx.decodeAudioData(rawArr2));
            }
            if (mySeq !== seqId) return false;
            if (ctx.state !== 'running') {
              await ensureAudioRunning();
            }
            if (mySeq !== seqId) return false;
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
              if (currentVoiceSource === src) currentVoiceSource = null;
              if (mySeq === seqId && onEnded) onEnded();
            };
            src.start();
            var clipMs = Math.round(((clipBuf && clipBuf.duration) || 3) * 1000);
            voiceSafetyUntil = nowPerf() + Math.min(18000, Math.max(3000, clipMs + 1500));
            currentVoiceSource = src;
            return true;
          } catch (err) {
            ttsCache.unprotect(clipId);
            if (typeof console !== 'undefined' && console.warn) {
              console.warn('Web Audio clip decode error, falling back to HTMLAudioElement:', clipId, err);
            }
          }
        }

        var AudioCtor = (typeof Audio !== 'undefined') ? Audio : (root && root.Audio);
        if (typeof AudioCtor === 'function' && typeof Blob !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
          try {
            if (mySeq !== seqId) return false;
            stopActiveNodesOnly();
            var blobBytes = getClipArrayBuffer(clipId);
            if (!blobBytes || !blobBytes.byteLength) throw new Error('Empty clip bytes');
            var blob = new Blob([blobBytes], { type: 'audio/mpeg' });
            var blobUrl = URL.createObjectURL(blob);
            var el = new AudioCtor(blobUrl);
            el._blobUrl = blobUrl;
            el.playsInline = true;
            var rawVol = Number(getVolume());
            el.volume = Math.min(1, Math.max(0.1, Number.isFinite(rawVol) ? rawVol : 0.85));
            voiceSafetyUntil = nowPerf() + 15000;
            currentHtmlAudio = el;
            el.onended = function () {
              if (currentHtmlAudio === el) currentHtmlAudio = null;
              try { URL.revokeObjectURL(blobUrl); } catch (_) {}
              if (mySeq === seqId && onEnded) onEnded();
            };
            el.onerror = function () {
              if (currentHtmlAudio === el) currentHtmlAudio = null;
              try { URL.revokeObjectURL(blobUrl); } catch (_) {}
              if (mySeq === seqId) {
                if (onFallback) onFallback(false);
                if (onEnded) onEnded();
              }
            };
            await el.play();
            if (mySeq !== seqId) {
              if (currentHtmlAudio === el) stopHtmlFallbackAudio();
              return false;
            }
            return true;
          } catch (htmlErr) {
            if (mySeq !== seqId) return false;
            if (currentHtmlAudio === el) stopHtmlFallbackAudio();
            voiceSafetyUntil = 0;
            if (typeof console !== 'undefined' && console.warn) {
              console.warn('HTMLAudio fallback error:', clipId, htmlErr);
            }
          }
        }
      }

      voiceSafetyUntil = 0;
      if (onFallback) onFallback(interrupt);
      if (onEnded) onEnded();
      return false;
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
      loadBinaryPack: loadBinaryPack,
      loadBinaryManifest: loadBinaryManifest,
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
      stopHtmlFallbackAudio: stopHtmlFallbackAudio,
      stopActiveNodesOnly: stopActiveNodesOnly,
      stopAll: stopAll,
      playClipQueue: playClipQueue,
      playClip: playClip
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

'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const VoicePlayer = require('../engine/voice-player.js');

const ROOT = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT, 'docs');

function makeMockAudioCtx() {
  const started = [];
  return {
    state: 'running',
    started,
    resume: async () => {},
    decodeAudioData: async (ab) => ({ duration: 0.2, byteLength: ab.byteLength }),
    createGain: () => ({ gain: { value: 1 }, connect: (d) => d }),
    createBufferSource: () => {
      const src = {
        buffer: null,
        onended: null,
        connect: (d) => d,
        start: () => {
          started.push(src);
          setTimeout(() => { if (src.onended) src.onended(); }, 1);
        },
        stop: () => { src._stopped = true; }
      };
      return src;
    }
  };
}

function makeDocsFetch(manifestOverride, fetchedLog, overrides = {}) {
  return async (url) => {
    if (fetchedLog) fetchedLog.push(url);
    const clean = String(url).replace(/^\.\//, '');
    if (overrides[clean]) {
      return overrides[clean](url);
    }
    if (clean === 'audio_packs_manifest.json' && manifestOverride) {
      const body = JSON.stringify(manifestOverride);
      return {
        ok: true,
        status: 200,
        json: async () => JSON.parse(body),
        arrayBuffer: async () => Buffer.from(body, 'utf8')
      };
    }
    const fullPath = path.join(DOCS_DIR, clean);
    if (!fs.existsSync(fullPath)) {
      return { ok: false, status: 404 };
    }
    const buf = fs.readFileSync(fullPath);
    return {
      ok: true,
      status: 200,
      json: async () => JSON.parse(buf.toString('utf8')),
      arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
    };
  };
}

function loadAllPublishedStoryClips() {
  const manifest = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, 'audio_packs_manifest.json'), 'utf8'));
  const clips = [];
  const clipPackMap = {};
  for (const p of manifest.packs) {
    if (p.kind !== 'tts' || !p.chapter) continue;
    const idx = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, p.indexUrl.replace(/^\.\//, '')), 'utf8'));
    for (const clipId of Object.keys(idx.entries)) {
      clips.push({
        clipId,
        lang: p.lang,
        packId: p.packId,
        chapter: p.chapter
      });
      clipPackMap[clipId] = p.packId;
    }
  }
  return { manifest, clips, clipPackMap };
}

function buildMiniPack(packId, lang, chapter, clipBytesMap) {
  const chunks = [];
  const entries = {};
  let offset = 0;
  for (const k of Object.keys(clipBytesMap).sort()) {
    const b = clipBytesMap[k];
    chunks.push(b);
    entries[k] = [offset, b.length];
    offset += b.length;
  }
  const binBuf = Buffer.concat(chunks);
  const sha256 = crypto.createHash('sha256').update(binBuf).digest('hex');
  const idxObj = {
    format: 'hljodleit-bin-v1',
    packId,
    kind: 'tts',
    lang,
    chapter,
    version: sha256.slice(0, 10),
    sha256,
    byteLength: binBuf.length,
    clipCount: Object.keys(entries).length,
    entries
  };
  const idxBuf = Buffer.from(JSON.stringify(idxObj), 'utf8');
  const indexSha256 = crypto.createHash('sha256').update(idxBuf).digest('hex');
  return {
    packSpec: {
      packId,
      kind: 'tts',
      lang,
      chapter,
      binUrl: `./${packId}.pack.bin`,
      indexUrl: `./${packId}.pack.json`,
      sha256,
      indexSha256,
      byteLength: binBuf.length,
      clipCount: idxObj.clipCount,
      complete: true
    },
    idxObj,
    binBuf
  };
}

describe('Audio Foundation — Routing, Manifests, Fault Tolerance & Offline Playback', () => {
  it('1 & 2. Routes all 528 published story clips (including all 9 ch2t previews) through fresh VoicePlayers using legacy manifest without fetching unrelated chapters', async () => {
    const { clips } = loadAllPublishedStoryClips();
    assert.equal(clips.length, 528, 'Expected 528 total published story clips across is/en/da');

    const failures = [];
    for (const item of clips) {
      const fetched = [];
      const vp = VoicePlayer.createVoicePlayer({
        bundle: { sfx: {}, tts: {} },
        isStandalone: false,
        getLang: () => item.lang,
        isHttpEnv: () => true,
        fetchFn: makeDocsFetch(null, fetched)
      });

      const ok = await vp.ensurePackLoaded({ lang: item.lang, clipId: item.clipId });
      const hasData = vp.hasClipData(item.clipId);
      const fetchedPacks = fetched.filter((u) => u.endsWith('.pack.bin'));
      const expectedBin = `./${item.packId}.pack.bin`;

      if (!ok || !hasData || fetchedPacks.length !== 1 || fetchedPacks[0] !== expectedBin) {
        failures.push({ clipId: item.clipId, expectedBin, ok, hasData, fetchedPacks });
      }
    }

    assert.equal(failures.length, 0, `Routing failures: ${JSON.stringify(failures)}`);
  });

  it('3 & 13. Uses authoritative manifest clipPackMap to route custom/future packs without relying on filename prefixes', async () => {
    const fakeMp3 = Buffer.concat([Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x00', 'binary'), Buffer.alloc(96, 0x33)]);
    const ch1Pack = buildMiniPack('audio_en_story_ch1', 'en', 'ch1', { 'en|story|intro_nar_01': fakeMp3 });
    const ch6Pack = buildMiniPack('audio_en_story_ch6', 'en', 'ch6', { 'en|story|forest_secret_01': fakeMp3 });
    const manifest = {
      format: 'hljodleit-bin-manifest-v1',
      version: 'v-test',
      audioSha: 'abc1234567',
      packs: [ch1Pack.packSpec, ch6Pack.packSpec],
      clipPackMap: {
        'en|story|intro_nar_01': 'audio_en_story_ch1',
        'en|story|forest_secret_01': 'audio_en_story_ch6'
      }
    };

    const fetched = [];
    const vp = VoicePlayer.createVoicePlayer({
      bundle: { sfx: {}, tts: {} },
      isStandalone: false,
      getLang: () => 'en',
      isHttpEnv: () => true,
      fetchFn: async (url) => {
        fetched.push(url);
        if (url === './audio_packs_manifest.json') return { ok: true, status: 200, json: async () => manifest };
        if (url === './audio_en_story_ch6.pack.json') return { ok: true, status: 200, json: async () => ch6Pack.idxObj };
        if (url === './audio_en_story_ch6.pack.bin') return { ok: true, status: 200, arrayBuffer: async () => ch6Pack.binBuf.buffer.slice(ch6Pack.binBuf.byteOffset, ch6Pack.binBuf.byteOffset + ch6Pack.binBuf.byteLength) };
        return { ok: false, status: 404 };
      }
    });

    const ok = await vp.ensurePackLoaded({ lang: 'en', clipId: 'en|story|forest_secret_01' });
    assert.equal(ok, true);
    assert.equal(vp.hasClipData('en|story|forest_secret_01'), true);
    assert.deepEqual(
      fetched.filter((u) => u.endsWith('.pack.bin')),
      ['./audio_en_story_ch6.pack.bin'],
      'Must fetch ONLY the authoritative pack declared in clipPackMap'
    );
  });

  it('5, 6 & 7. Rejects unknown, missing, and absent-from-pack clips without falling back to ch1 or downloading other chapters', async () => {
    const { manifest, clipPackMap } = loadAllPublishedStoryClips();
    const manifestWithMap = { ...manifest, clipPackMap };
    const legacyManifest = { ...manifest };
    delete legacyManifest.clipPackMap;

    // Unknown clip under authoritative manifest -> fetches zero packs, returns false
    const fetchedUnknown = [];
    const vp1 = VoicePlayer.createVoicePlayer({
      bundle: { sfx: {}, tts: {} },
      isStandalone: false,
      getLang: () => 'en',
      isHttpEnv: () => true,
      fetchFn: makeDocsFetch(manifestWithMap, fetchedUnknown)
    });
    const okUnknown = await vp1.ensurePackLoaded({ lang: 'en', clipId: 'en|story|future_unknown_99' });
    assert.equal(okUnknown, false);
    assert.equal(fetchedUnknown.filter((u) => u.endsWith('.pack.bin')).length, 0);

    // Unknown future chapter under legacy manifest -> does NOT silently default to ch1
    const fetchedFuture = [];
    const vp2 = VoicePlayer.createVoicePlayer({
      bundle: { sfx: {}, tts: {} },
      isStandalone: false,
      getLang: () => 'en',
      isHttpEnv: () => true,
      fetchFn: makeDocsFetch(legacyManifest, fetchedFuture)
    });
    const okFuture = await vp2.ensurePackLoaded({ lang: 'en', clipId: 'en|story|ch9_pip_01' });
    assert.equal(okFuture, false);
    assert.equal(fetchedFuture.filter((u) => u.endsWith('.pack.bin')).length, 0);

    // Available pack that does NOT contain the requested clip -> returns false (never false-positive true)
    const fetchedAbsent = [];
    const vp3 = VoicePlayer.createVoicePlayer({
      bundle: { sfx: {}, tts: {} },
      isStandalone: false,
      getLang: () => 'en',
      isHttpEnv: () => true,
      fetchFn: makeDocsFetch(legacyManifest, fetchedAbsent)
    });
    const okAbsent = await vp3.ensurePackLoaded({ lang: 'en', clipId: 'en|story|ch2_does_not_exist' });
    assert.equal(okAbsent, false, 'ensurePackLoaded must return false when loaded pack lacks requested clip');
    assert.equal(vp3.hasClipData('en|story|ch2_does_not_exist'), false);
    assert.deepEqual(fetchedAbsent.filter((u) => u.endsWith('.pack.bin')), ['./audio_en_story_ch2.pack.bin']);

    // playClip on missing recording calls onFallback cleanly
    let fallbackCount = 0;
    const played = await vp3.playClip('story', 'ch2_does_not_exist', {
      onFallback: () => { fallbackCount++; }
    });
    assert.equal(played, false);
    assert.equal(fallbackCount, 1);
  });

  it('8, 9, 10 & 11. Rejects corrupted index, corrupted binary hash, missing pack (404), and partial/truncated download', async () => {
    const fakeMp3 = Buffer.concat([Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x00', 'binary'), Buffer.alloc(128, 0x44)]);
    const goodPack = buildMiniPack('audio_en_story_ch2', 'en', 'ch2', { 'en|story|ch2t_pip_01': fakeMp3 });
    const manifest = {
      format: 'hljodleit-bin-manifest-v1',
      version: 'v-test',
      audioSha: 'abc1234567',
      packs: [goodPack.packSpec],
      clipPackMap: { 'en|story|ch2t_pip_01': 'audio_en_story_ch2' }
    };

    const cases = [
      {
        name: 'corrupted index',
        expectedError: 'invalid_index',
        idxResp: async () => ({ ok: true, status: 200, json: async () => ({ ...goodPack.idxObj, entries: { 'en|story|ch2t_pip_01': [0, 999999] } }) }),
        binResp: async () => ({ ok: true, status: 200, arrayBuffer: async () => goodPack.binBuf.buffer.slice(goodPack.binBuf.byteOffset, goodPack.binBuf.byteOffset + goodPack.binBuf.byteLength) })
      },
      {
        name: 'corrupted binary SHA-256',
        expectedError: 'checksum_mismatch',
        idxResp: async () => ({ ok: true, status: 200, json: async () => goodPack.idxObj }),
        binResp: async () => {
          const bad = Buffer.from(goodPack.binBuf);
          bad[bad.length - 1] ^= 0xff;
          return { ok: true, status: 200, arrayBuffer: async () => bad.buffer.slice(bad.byteOffset, bad.byteOffset + bad.byteLength) };
        }
      },
      {
        name: 'missing pack (404)',
        expectedError: 'fetch_failed',
        idxResp: async () => ({ ok: false, status: 404 }),
        binResp: async () => ({ ok: false, status: 404 })
      },
      {
        name: 'partial download (truncated buffer)',
        expectedError: 'invalid_index',
        idxResp: async () => ({ ok: true, status: 200, json: async () => goodPack.idxObj }),
        binResp: async () => {
          const partial = goodPack.binBuf.subarray(0, Math.floor(goodPack.binBuf.length / 2));
          return { ok: true, status: 200, arrayBuffer: async () => partial.buffer.slice(partial.byteOffset, partial.byteOffset + partial.byteLength) };
        }
      }
    ];

    for (const c of cases) {
      const vp = VoicePlayer.createVoicePlayer({
        bundle: { sfx: {}, tts: {} },
        isStandalone: false,
        getLang: () => 'en',
        isHttpEnv: () => true,
        fetchFn: async (url) => {
          if (url === './audio_packs_manifest.json') return { ok: true, status: 200, json: async () => manifest };
          if (url === './audio_en_story_ch2.pack.json') return c.idxResp();
          if (url === './audio_en_story_ch2.pack.bin') return c.binResp();
          return { ok: false, status: 404 };
        }
      });
      const ok = await vp.ensurePackLoaded({ lang: 'en', clipId: 'en|story|ch2t_pip_01' });
      assert.equal(ok, false, `${c.name}: must fail`);
      assert.equal(vp.hasClipData('en|story|ch2t_pip_01'), false, `${c.name}: must not register clip`);
      assert.equal(vp.getPackStates().audio_en_story_ch2.error, c.expectedError, `${c.name}: expected error ${c.expectedError}`);
    }
  });

  it('14. Discards stale language pack cleanly if active language switches mid-download', async () => {
    const fakeMp3 = Buffer.concat([Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x00', 'binary'), Buffer.alloc(96, 0x55)]);
    const isPack = buildMiniPack('audio_is_story_ch2', 'is', 'ch2', { 'is|story|ch2t_pip_01': fakeMp3 });
    const manifest = {
      format: 'hljodleit-bin-manifest-v1',
      version: 'v-test',
      audioSha: 'abc1234567',
      packs: [isPack.packSpec],
      clipPackMap: { 'is|story|ch2t_pip_01': 'audio_is_story_ch2' }
    };

    let activeLang = 'is';
    let releaseBin;
    const vp = VoicePlayer.createVoicePlayer({
      bundle: { sfx: {}, tts: {} },
      isStandalone: false,
      getLang: () => activeLang,
      isHttpEnv: () => true,
      fetchFn: (url) => {
        if (url === './audio_packs_manifest.json') return Promise.resolve({ ok: true, status: 200, json: async () => manifest });
        if (url === './audio_is_story_ch2.pack.json') return Promise.resolve({ ok: true, status: 200, json: async () => isPack.idxObj });
        if (url === './audio_is_story_ch2.pack.bin') {
          return new Promise((resolve) => {
            releaseBin = () => resolve({
              ok: true,
              status: 200,
              arrayBuffer: async () => isPack.binBuf.buffer.slice(isPack.binBuf.byteOffset, isPack.binBuf.byteOffset + isPack.binBuf.byteLength)
            });
          });
        }
        return Promise.resolve({ ok: false, status: 404 });
      }
    });

    const loadP = vp.ensurePackLoaded({ lang: 'is', clipId: 'is|story|ch2t_pip_01' });
    await new Promise((r) => setTimeout(r, 15));
    // Switch language to English before Icelandic download completes
    activeLang = 'en';
    vp.pruneInactiveLangs('en');
    releaseBin();

    const ok = await loadP;
    assert.equal(ok, false);
    assert.equal(vp.hasClipData('is|story|ch2t_pip_01'), false);
    assert.equal(vp.getPackStates().audio_is_story_ch2.error, 'stale_lang');
  });

  it('15. Plays cached story clips completely offline with zero network calls once pack is loaded', async () => {
    const ctx = makeMockAudioCtx();
    const bus = {};
    let online = true;
    let offlineCalls = 0;

    const docsFetch = makeDocsFetch(null, null);
    const vp = VoicePlayer.createVoicePlayer({
      bundle: { sfx: {}, tts: {} },
      isStandalone: false,
      getCtx: () => ctx,
      getVoiceBus: () => bus,
      getLang: () => 'en',
      isHttpEnv: () => true,
      fetchFn: async (url) => {
        if (!online) {
          offlineCalls++;
          throw new Error('Offline');
        }
        return docsFetch(url);
      }
    });

    const loaded = await vp.ensurePackLoaded({ lang: 'en', clipId: 'en|story|ch2t_pip_01' });
    assert.equal(loaded, true);

    // Go completely offline
    online = false;
    const played = await vp.playClip('story', 'ch2t_pip_01');
    assert.equal(played, true, 'Previously loaded clip must play offline');
    assert.equal(offlineCalls, 0, 'Offline playback of loaded clip must make zero network requests');
    assert.equal(ctx.started.length, 1);
  });
});

'use strict';

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createGameEnv } = require('./dom_harness');
const VoicePlayer = require('../engine/voice-player.js');
const StoryContent = require('../game/story-content.js');
const Storage = require('../game/storage.js');

const ROOT = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT, 'docs');
const _activeEnvs = [];
afterEach(() => {
  while (_activeEnvs.length) _activeEnvs.pop().cleanup();
});

function setupEnv(lang = 'is') {
  const env = createGameEnv({ devSim: true, search: '?devsim=1' });
  _activeEnvs.push(env);
  env.dev.advanceTime(10);
  const doc = env.document;
  doc.getElementById('langSelect').value = lang;
  doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
  doc.getElementById('btnWelcomeDone').click();
  return env;
}

function makeFakeMp3Bytes(size = 256, fillByte = 0x55) {
  const buf = Buffer.alloc(size, fillByte);
  // Valid MPEG-1 Layer III sync header
  buf[0] = 0xff;
  buf[1] = 0xfb;
  buf[2] = 0x90;
  buf[3] = 0x00;
  return buf;
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

describe('Work Package 4 — Story Dialogue, Audio Integrity, Retry, Bookmarks & Accessibility', () => {
  describe('Section 1-3: Repaired Story Dialogue, Manifest States & Published Binary Packs', () => {
    it('1. Published binary packs contain all 513 story clips with valid SHA-256 and repaired clips marked requires_listening_review', () => {
      const manifest = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, 'audio_packs_manifest.json'), 'utf8'));
      const storyManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'story_audio_manifest.json'), 'utf8'));
      assert.equal(manifest.packs.length, 19, 'Published manifest must contain 19 binary packs (1 SFX + 18 language/chapter packs)');

      const loadedStoryClips = new Set();
      for (const p of manifest.packs) {
        const binBuf = fs.readFileSync(path.join(DOCS_DIR, p.binUrl.replace(/^\.\//, '')));
        const idxObj = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, p.indexUrl.replace(/^\.\//, '')), 'utf8'));
        assert.equal(sha256Hex(binBuf), p.sha256, `SHA-256 mismatch for ${p.packId}`);
        assert.equal(binBuf.length, p.byteLength, `byteLength mismatch for ${p.packId}`);
        for (const [cid, [off, len]] of Object.entries(idxObj.entries)) {
          if (cid.includes('|story|')) {
            loadedStoryClips.add(cid);
            assert.ok(len > 500, `Story clip ${cid} must not be truncated (${len} bytes)`);
          }
        }
      }
      assert.ok(loadedStoryClips.size >= 513, `All 513 story clips (171 x 3 languages) must exist in published packs (found ${loadedStoryClips.size})`);
      for (const manifestKey of Object.keys(storyManifest.clips)) {
        assert.ok(loadedStoryClips.has(manifestKey), `Published packs missing story manifest clip ${manifestKey}`);
      }

      const repairedAndFlagged = [
        'en|story|ch2_p06',
        'en|story|ch2_p07',
        'da|story|ch3_g06',
        'da|story|ch3_g07',
        'da|story|ch5_b03',
        'da|story|ch4_b01',
        'is|story|ch1_granny_07',
        'is|story|ch1_pip_05'
      ];
      for (const key of repairedAndFlagged) {
        assert.ok(loadedStoryClips.has(key), `Missing published clip ${key}`);
        const entry = storyManifest.clips[key];
        assert.ok(entry, `Missing manifest entry for ${key}`);
        assert.equal(
          entry.validation_status,
          'requires_listening_review',
          `${key} must remain requires_listening_review until human listening review`
        );
      }

      // Verify corrected boundary durations for the 6 repaired clips
      assert.ok(storyManifest.clips['en|story|ch2_p06'].durationSec < 2.5, 'en|story|ch2_p06 no longer includes "It fits!"');
      assert.ok(storyManifest.clips['en|story|ch2_p07'].durationSec > 2.2, 'en|story|ch2_p07 now includes "It fits!"');
      assert.ok(storyManifest.clips['da|story|ch3_g06'].durationSec < 7.5, 'da|story|ch3_g06 no longer includes opening of ch3_g07');
      assert.ok(storyManifest.clips['da|story|ch3_g07'].durationSec > 4.5, 'da|story|ch3_g07 now includes opening sentence');
      assert.ok(storyManifest.clips['da|story|ch5_b03'].durationSec < 2.5, 'da|story|ch5_b03 no longer includes ch5_b04 dialogue');
      assert.ok(storyManifest.clips['da|story|ch4_b01'].durationSec > 3.8, 'da|story|ch4_b01 now preserves opening "Glimrende."');
    });
  });

  describe('Section 4-5: Per-Pack Download Tracking, Retry Recovery & Strict Binary Validation', () => {
    it('2. Failed Icelandic Chapter 5 download recovers on Retry without reload, while core speech stays usable', async () => {
      const coreBytes = makeFakeMp3Bytes(300, 0x11);
      const ch5Bytes = makeFakeMp3Bytes(400, 0x22);
      const manifest = {
        format: 'hljodleit-bin-manifest-v1',
        packs: [
          {
            packId: 'is_core', kind: 'tts', lang: 'is', chapter: 'core',
            indexUrl: './audio_is_core.pack.json', binUrl: './audio_is_core.pack.bin',
            clipCount: 1, byteLength: coreBytes.length, sha256: sha256Hex(coreBytes)
          },
          {
            packId: 'is_story_ch5', kind: 'tts', lang: 'is', chapter: 'ch5',
            indexUrl: './audio_is_story_ch5.pack.json', binUrl: './audio_is_story_ch5.pack.bin',
            clipCount: 1, byteLength: ch5Bytes.length, sha256: sha256Hex(ch5Bytes)
          }
        ]
      };
      let ch5Online = false;
      let ch5FetchCount = 0;

      const mockFetch = async (url) => {
        const u = String(url);
        if (u.endsWith('audio_packs_manifest.json')) {
          return { ok: true, status: 200, json: async () => manifest };
        }
        if (u.endsWith('audio_is_core.pack.json')) {
          return { ok: true, status: 200, json: async () => ({ format: 'hljodleit-bin-v1', packId: 'is_core', kind: 'tts', lang: 'is', chapter: 'core', clipCount: 1, byteLength: coreBytes.length, entries: { 'is|sys|ready': [0, coreBytes.length] } }) };
        }
        if (u.endsWith('audio_is_core.pack.bin')) {
          return { ok: true, status: 200, arrayBuffer: async () => coreBytes.buffer.slice(coreBytes.byteOffset, coreBytes.byteOffset + coreBytes.byteLength) };
        }
        if (u.endsWith('audio_is_story_ch5.pack.json')) {
          ch5FetchCount++;
          if (!ch5Online) return { ok: false, status: 503 };
          return { ok: true, status: 200, json: async () => ({ format: 'hljodleit-bin-v1', packId: 'is_story_ch5', kind: 'tts', lang: 'is', chapter: 'ch5', clipCount: 1, byteLength: ch5Bytes.length, entries: { 'is|story|ch5_n01': [0, ch5Bytes.length] } }) };
        }
        if (u.endsWith('audio_is_story_ch5.pack.bin')) {
          if (!ch5Online) return { ok: false, status: 503 };
          return { ok: true, status: 200, arrayBuffer: async () => ch5Bytes.buffer.slice(ch5Bytes.byteOffset, ch5Bytes.byteOffset + ch5Bytes.byteLength) };
        }
        return { ok: false, status: 404 };
      };

      const vp = VoicePlayer.createVoicePlayer({
        bundle: { sfx: {}, tts: {} },
        getLang: () => 'is',
        isHttpEnv: () => true,
        fetchFn: mockFetch
      });

      const bundleOk = await vp.loadExternalBundle('is');
      assert.equal(bundleOk, true, 'Core bundle loads cleanly');
      assert.equal(vp.hasClipData('is|sys|ready'), true, 'Core gameplay clip is available');
      assert.equal(vp.getPackStates()['is_story_ch5'], undefined, 'Chapter 5 is not eagerly downloaded during core load');

      // First Chapter 5 attempt fails offline
      const firstTry = await vp.ensurePackLoaded({ lang: 'is', clipId: 'is|story|ch5_n01' });
      assert.equal(firstTry, false, 'Chapter 5 load fails while offline');
      assert.equal(vp.getPackStates()['is_story_ch5'].status, 'failed', 'Pack state transitions to failed');
      assert.equal(vp.hasClipData('is|sys|ready'), true, 'Core gameplay speech remains available after chapter failure');
      assert.equal(ch5FetchCount, 1);

      // Connectivity returns -> Retry issues genuine 2nd fetch without page reload
      ch5Online = true;
      const retryOk = await vp.ensurePackLoaded({ lang: 'is', clipId: 'is|story|ch5_n01' });
      assert.equal(retryOk, true, 'Retry succeeds once connectivity returns');
      assert.equal(ch5FetchCount, 2, 'Retry must initiate a genuine second download request');
      assert.equal(vp.getPackStates()['is_story_ch5'].status, 'ready');
      assert.equal(vp.hasClipData('is|story|ch5_n01'), true, 'Chapter 5 clip is now playable');
    });

    it('3. Failed English core pack returns false (never reports success) and temporary manifest failure recovers', async () => {
      const enCoreBytes = makeFakeMp3Bytes(300, 0x33);
      const manifest = {
        format: 'hljodleit-bin-manifest-v1',
        packs: [
          {
            packId: 'en_core', kind: 'tts', lang: 'en', chapter: 'core',
            indexUrl: './audio_en_core.pack.json', binUrl: './audio_en_core.pack.bin',
            clipCount: 1, byteLength: enCoreBytes.length, sha256: sha256Hex(enCoreBytes)
          }
        ]
      };
      let manifestOnline = false;
      let coreOnline = false;

      const mockFetch = async (url) => {
        const u = String(url);
        if (u.endsWith('audio_packs_manifest.json')) {
          if (!manifestOnline) return { ok: false, status: 503 };
          return { ok: true, status: 200, json: async () => manifest };
        }
        if (u.endsWith('audio_en_core.pack.json')) {
          if (!coreOnline) return { ok: false, status: 503 };
          return { ok: true, status: 200, json: async () => ({ format: 'hljodleit-bin-v1', packId: 'en_core', kind: 'tts', lang: 'en', chapter: 'core', clipCount: 1, byteLength: enCoreBytes.length, entries: { 'en|sys|ready': [0, enCoreBytes.length] } }) };
        }
        if (u.endsWith('audio_en_core.pack.bin')) {
          if (!coreOnline) return { ok: false, status: 503 };
          return { ok: true, status: 200, arrayBuffer: async () => enCoreBytes.buffer.slice(enCoreBytes.byteOffset, enCoreBytes.byteOffset + enCoreBytes.byteLength) };
        }
        return { ok: false, status: 404 };
      };

      const vp = VoicePlayer.createVoicePlayer({
        bundle: { sfx: {}, tts: {} },
        getLang: () => 'en',
        isHttpEnv: () => true,
        fetchFn: mockFetch
      });

      // Temporary 503 manifest failure
      assert.equal(await vp.loadBinaryManifest(), null, 'Temporary manifest failure returns null');

      // Manifest recovers, but en_core still 503 -> must return false!
      manifestOnline = true;
      const failedCore = await vp.loadExternalBundle('en');
      assert.equal(failedCore, false, 'Failed English core pack must never be reported as successful bundle load');
      assert.equal(vp.getPackStates()['en_core'].status, 'failed');

      // Core recovers -> loadExternalBundle succeeds
      coreOnline = true;
      const recoveredCore = await vp.loadExternalBundle('en');
      assert.equal(recoveredCore, true, 'Bundle load succeeds after core pack recovers');
      assert.equal(vp.hasClipData('en|sys|ready'), true);
    });

    it('4. Rejects zero-filled corrupt binary pack of identical byteLength, wrong-language pack, overlapping spans, and preserves prior valid pack', async () => {
      const validBytes = makeFakeMp3Bytes(320, 0x44);
      const zeroCorruptBytes = Buffer.alloc(320, 0x00); // Exact same byte length, wrong SHA-256!
      const validSpec = {
        packId: 'en_core', kind: 'tts', lang: 'en', chapter: 'core',
        indexUrl: './audio_en_core.pack.json', binUrl: './audio_en_core.pack.bin',
        clipCount: 1, byteLength: validBytes.length, sha256: sha256Hex(validBytes)
      };
      let serveCorrupt = true;
      let fetchCalls = 0;

      const mockFetch = async (url) => {
        const u = String(url);
        if (u.endsWith('audio_en_core.pack.json')) {
          fetchCalls++;
          return { ok: true, status: 200, json: async () => ({ format: 'hljodleit-bin-v1', packId: 'en_core', kind: 'tts', lang: 'en', chapter: 'core', clipCount: 1, byteLength: validBytes.length, entries: { 'en|sys|ok': [0, validBytes.length] } }) };
        }
        if (u.endsWith('audio_en_core.pack.bin')) {
          const b = serveCorrupt ? zeroCorruptBytes : validBytes;
          return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
        }
        return { ok: false, status: 404 };
      };

      const vp = VoicePlayer.createVoicePlayer({
        bundle: { sfx: {}, tts: {} },
        getLang: () => 'en',
        fetchFn: mockFetch
      });

      // Concurrent requests for the same pack deduplicate to 1 fetch, and reject zero-filled corrupt bytes via SHA-256
      const [r1, r2] = await Promise.all([vp.loadBinaryPack(validSpec), vp.loadBinaryPack(validSpec)]);
      assert.equal(r1, false, 'Zero-filled corrupt pack of identical byte length must be rejected');
      assert.equal(r2, false);
      assert.equal(fetchCalls, 1, 'Concurrent requests for same pack must share a single download');
      assert.equal(vp.hasClipData('en|sys|ok'), false);

      // Valid pack loads cleanly
      serveCorrupt = false;
      assert.equal(await vp.loadBinaryPack(validSpec), true);
      assert.equal(vp.hasClipData('en|sys|ok'), true);

      // Wrong-language pack, overlapping spans, and mismatched clipCount must be rejected AND preserve existing valid audio
      const wrongLangOk = vp.registerBinaryPack(
        { format: 'hljodleit-bin-v1', packId: 'en_core', kind: 'tts', lang: 'is', chapter: 'core', clipCount: 1, byteLength: 320, entries: { 'is|sys|bad': [0, 320] } },
        validBytes.buffer.slice(validBytes.byteOffset, validBytes.byteOffset + validBytes.byteLength),
        validSpec
      );
      assert.equal(wrongLangOk, false, 'Wrong-language pack must be rejected');

      const overlapOk = vp.registerBinaryPack(
        { format: 'hljodleit-bin-v1', packId: 'en_core', kind: 'tts', lang: 'en', chapter: 'core', clipCount: 2, byteLength: 320, entries: { 'en|sys|a': [0, 200], 'en|sys|b': [150, 150] } },
        validBytes.buffer.slice(validBytes.byteOffset, validBytes.byteOffset + validBytes.byteLength),
        Object.assign({}, validSpec, { clipCount: 2 })
      );
      assert.equal(overlapOk, false, 'Overlapping clip spans must be rejected');
      assert.equal(vp.hasClipData('en|sys|ok'), true, 'Previously validated audio must be preserved after rejected replacement');
    });

    it('5. Suspended AudioContext never hangs playClip waiting for onended', async () => {
      const fakeMp3 = makeFakeMp3Bytes(128, 0x77);
      const suspendedCtx = {
        state: 'suspended',
        decodeAudioData: async () => ({ duration: 1.5, length: 44100, numberOfChannels: 1 }),
        createBufferSource: () => ({ connect() { return this; }, start() { throw new Error('Must not start on suspended context'); } }),
        createGain: () => ({ gain: { value: 1 }, connect() { return this; } })
      };
      let fallbackCalled = false;
      const vp = VoicePlayer.createVoicePlayer({
        bundle: { sfx: {}, tts: { 'en|story|intro_01': fakeMp3.toString('base64') } },
        getLang: () => 'en',
        getCtx: () => suspendedCtx,
        getVoiceBus: () => ({}),
        ensureAudioRunning: async () => false // stays suspended
      });

      const played = await vp.playClip('story', 'intro_01', {
        ignoreSpeechToggle: true,
        onFallback: () => { fallbackCalled = true; }
      });
      assert.equal(played, false);
      assert.equal(fallbackCalled, true, 'Suspended AudioContext must trigger fallback instead of hanging permanently');
    });
  });

  describe('Section 6: Story Bookmark Preservation Across Chapters, Intro & Teasers', () => {
    it('6. Skipping introduction never erases an unfinished Chapter 2 bookmark; teaser preserves Chapter 3; multiple chapters resolve to most recent', () => {
      const mem = new Map();
      const store = Storage.createStorage({
        getItem: (k) => (mem.has(k) ? mem.get(k) : null),
        setItem: (k, v) => mem.set(k, String(v)),
        removeItem: (k) => mem.delete(k)
      });

      // Start Chapter 2 and listen to several lines
      store.saveStoryCheckpoint('ch2', 5, 'spoon', 'ev_ch2_5');
      // Open intro, then skip intro explicitly
      store.saveStoryCheckpoint('intro', 0, null, 'ev_intro_0');
      store.setStoryIntroStatus('skipped');
      store.saveStoryCheckpoint(null, 0, null, null, 'intro');

      let prog = store.loadStoryProgress();
      assert.ok(prog.checkpoints.ch2, 'Chapter 2 bookmark must survive skipping the introduction');
      assert.equal(prog.checkpoints.ch2.eventIdx, 5);
      assert.equal(prog.checkpoints.ch2.branchId, 'spoon');
      assert.equal(prog.checkpoints.intro, undefined, 'Intro bookmark must be cleared explicitly');
      assert.equal(prog.checkpoint.sceneId, 'ch2', 'Continue Story must still point to Chapter 2');

      // Even an accidental unqualified clear (no clearSceneId) must not wipe ch2
      store.saveStoryCheckpoint(null, 0, null, null);
      prog = store.loadStoryProgress();
      assert.ok(prog.checkpoints.ch2, 'Unqualified clear must not erase ch2 bookmark');

      // Interrupted Chapter 3 followed by Chapter 2 teaser completion
      store.saveStoryCheckpoint('ch3', 7, 'branch_a', 'ev_ch3_7');
      store.saveStoryCheckpoint('ch2_teaser', 2, null, 'ev_t2');
      store.markStoryChapterCompleted('ch2_teaser');
      prog = store.loadStoryProgress();
      assert.ok(prog.checkpoints.ch3, 'Finishing a teaser must preserve unfinished Chapter 3 bookmark');
      assert.equal(prog.checkpoint.sceneId, 'ch3', 'Continue Story points to most recently interrupted main chapter (ch3)');

      // Restarting ch3 preserves ch2
      store.saveStoryCheckpoint('ch3', 0, null, null);
      prog = store.loadStoryProgress();
      assert.equal(prog.checkpoints.ch2.eventIdx, 5, 'Restarting Chapter 3 must preserve Chapter 2 bookmark');
    });

    it('7. UI integration: closing Chapter 2 then opening and skipping Introduction preserves Chapter 2 checkpoint', () => {
      const env = setupEnv('en');
      const doc = env.document;
      // Save an unfinished Ch2 checkpoint via UI
      env.dev.story.openScene('ch2');
      env.dev.advanceTime(100);
      doc.getElementById('btnStoryClose').click();
      // Open intro and close at idx 0 (skips intro)
      env.dev.story.openScene('intro');
      doc.getElementById('btnStoryClose').click();
      const raw = JSON.parse(env.window.localStorage.getItem('soundseekers_story_progress_v1'));
      assert.ok(raw && raw.checkpoints && raw.checkpoints.ch2, 'Chapter 2 bookmark must remain in localStorage after skipping intro');
      assert.equal(raw.checkpoint.sceneId, 'ch2', 'Main Continue Story checkpoint must remain ch2');
    });
  });

  describe('Section 7-8: Story Missing-Audio Accessibility & Honest Offline Readiness', () => {
    it('8. Story Player routes missing-audio dialogue exclusively to in-modal #storySrLive, keeps player on current line, and isolates #srLive', async () => {
      const env = setupEnv('en');
      const doc = env.document;
      doc.getElementById('chkSrMode').checked = true;
      doc.getElementById('chkSrMode').dispatchEvent({ type: 'change', target: doc.getElementById('chkSrMode') });

      const storyCard = doc.getElementById('storyPlayerCard');
      const storySrLive = doc.getElementById('storySrLive');
      const globalSrLive = doc.getElementById('srLive');
      assert.ok(storySrLive, '#storySrLive must exist inside #storyPlayerCard');
      assert.equal(storyCard.contains(storySrLive), true, '#storySrLive must be a descendant of #storyPlayerCard');

      // Open intro (no embedded audio in bare harness -> first dialogue triggers missingAudio cleanly)
      env.dev.story.openScene('intro');
      assert.equal(globalSrLive.getAttribute('aria-hidden'), 'true', 'Background #srLive must be isolated when Story Player modal is open');
      // Step to the first dialogue event if idx 0 is an SFX cue
      for (let step = 0; step < 6 && !env.dev.story.getState().missingAudio; step++) {
        await new Promise((r) => setTimeout(r, 15));
        env.dev.advanceTime(1200);
        if (!env.dev.story.getState().missingAudio) env.dev.story.stepForward();
      }
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(env.dev.story.getState().missingAudio, true, 'Missing audio recovery UI should be active');

      // Clear global srLive to verify zero duplicate writes
      globalSrLive.textContent = '';
      const idxBefore = env.dev.story.getState().idx;
      doc.getElementById('btnStoryReadLine').click();
      assert.ok(storySrLive.textContent.trim().length > 5, 'Read this line must write speaker + dialogue to #storySrLive');
      assert.equal(globalSrLive.textContent, '', 'Must not duplicate fallback dialogue into global #srLive');
      assert.equal(env.dev.story.getState().idx, idxBefore, 'Read this line must keep player on current line until Continue is pressed');
      env.dev.story.close();
    });

    it('9. Prepare Offline Audio never claims complete offline readiness when Service Worker is unavailable', async () => {
      const env = setupEnv('is');
      const doc = env.document;
      // In jsdom/harness, navigator.serviceWorker is absent -> clicking Prepare Offline Audio must report offlineUnavailable
      doc.getElementById('btnOfflinePrepare').click();
      await new Promise((r) => setTimeout(r, 20));
      const statusText = doc.getElementById('offlinePrepStatus').textContent;
      assert.ok(statusText.length > 0, 'Offline prep status must be populated');
      assert.ok(!/tilbúinn án nets|ready offline|klar offline/i.test(statusText), `Must never claim offline ready without SW, got: "${statusText}"`);
    });
  });

  describe('Section 9: Complete Story Route Verification Across All Chapters, Branches & Languages', () => {
    it('10. Every story route (intro, ch1 Pip & alt, ch2_teaser, ch2-ch5 x 3 branches) resolves all clips across is, en, da', () => {
      const bank = StoryContent;
      const manifest = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, 'audio_packs_manifest.json'), 'utf8'));
      const publishedClips = new Set();
      for (const p of manifest.packs) {
        const idxObj = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, p.indexUrl.replace(/^\.\//, '')), 'utf8'));
        for (const cid of Object.keys(idxObj.entries)) publishedClips.add(cid);
      }

      const routesToCheck = [
        { sceneId: 'intro', opts: {} },
        { sceneId: 'ch2_teaser', opts: {} },
        { sceneId: 'ch1', opts: { firstHomecomingCreature: 'cricket' } },
        { sceneId: 'ch1', opts: { firstHomecomingCreature: 'owl' } }
      ];
      for (const ch of ['ch1', 'ch2', 'ch3', 'ch4', 'ch5']) {
        const scene = bank.scenes[ch];
        assert.ok(scene, `Scene ${ch} must exist`);
        const choiceEv = (scene.events || []).find((e) => e.type === 'choice');
        assert.ok(choiceEv && Array.isArray(choiceEv.options) && choiceEv.options.length === 3, `${ch} must have 3 choices`);
        for (const opt of choiceEv.options) {
          routesToCheck.push({ sceneId: ch, opts: { branchId: opt.id, firstHomecomingCreature: 'cricket' } });
        }
      }

      let verifiedRoutes = 0;
      for (const route of routesToCheck) {
        const scene = bank.scenes[route.sceneId];
        const rawEvents = [];
        for (const ev of (scene.events || [])) {
          if (ev.type === 'branch_ref' && scene.branches && route.opts.branchId && scene.branches[route.opts.branchId]) {
            rawEvents.push(...scene.branches[route.opts.branchId]);
          } else if (ev.onlyIfFirstCreature) {
            if (route.opts.firstHomecomingCreature === ev.onlyIfFirstCreature) rawEvents.push(ev);
          } else if (ev.unlessFirstCreature) {
            if (route.opts.firstHomecomingCreature !== ev.unlessFirstCreature) rawEvents.push(ev);
          } else {
            rawEvents.push(ev);
          }
        }
        assert.ok(rawEvents.length > 0, `Route ${route.sceneId} (${JSON.stringify(route.opts)}) must produce events`);
        let dialogueCount = 0;
        for (const ev of rawEvents) {
          if (ev.type === 'dialogue' || ev.type === 'line') {
            dialogueCount++;
            const clip = bank.clips[ev.clip];
            assert.ok(clip, `Missing clip metadata ${ev.clip} in ${route.sceneId}`);
            assert.ok(clip.speaker, `Missing speaker for ${ev.clip}`);
            for (const lang of ['is', 'en', 'da']) {
              assert.ok(typeof clip[lang] === 'string' && clip[lang].trim().length > 0, `Missing ${lang} text for ${ev.clip}`);
              assert.ok(publishedClips.has(`${lang}|story|${ev.clip}`), `Missing published MP3 ${lang}|story|${ev.clip}`);
            }
          }
        }
        assert.ok(dialogueCount >= 3, `Route ${route.sceneId} must contain dialogue`);
        verifiedRoutes++;
      }
      assert.equal(verifiedRoutes, 19, 'Verified all 19 distinct story routes across 3 languages');
    });
  });
});

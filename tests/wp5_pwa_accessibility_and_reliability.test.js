'use strict';

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { createGameEnv } = require('./dom_harness');
const Storage = require('../game/storage.js');

const ROOT = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT, 'docs');
const _activeEnvs = [];
afterEach(() => {
  while (_activeEnvs.length) _activeEnvs.pop().cleanup();
});

function setupEnv(lang = 'en') {
  const env = createGameEnv({ devSim: true, search: '?devsim=1' });
  _activeEnvs.push(env);
  env.dev.advanceTime(10);
  const doc = env.document;
  doc.getElementById('langSelect').value = lang;
  doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
  doc.getElementById('chkSrMode').checked = true;
  doc.getElementById('chkSrMode').dispatchEvent({ type: 'change', target: doc.getElementById('chkSrMode') });
  doc.getElementById('btnWelcomeDone').click();
  return env;
}

describe('Work Package 5 — Offline PWA Integrity, Resilient Storage, Privacy & Accessibility', () => {
  describe('Section 1 & 9: Prevent Fictitious GPS Recordings & Hands-Free Outdoor Recording', () => {
    it('1. Blocks outdoor boundary and trail recording while in Indoor mode without destroying indoor state', () => {
      const env = setupEnv('en');
      const doc = env.document;
      assert.equal(env.dev.getState().mode, 'indoor');

      // Open Outdoor Quick Settings while in Indoor mode
      doc.getElementById('btnOpenOutdoorQuick').click();
      assert.equal(env.dev.getState().mode, 'indoor', 'Opening Outdoor Quick Settings must not silently activate GPS');

      // Select Walked Boundary and try to start recording while still indoors
      const modeSel = doc.getElementById('outdoorAreaModeSelect');
      modeSel.value = 'custom';
      modeSel.dispatchEvent({ type: 'change', target: modeSel });
      doc.getElementById('btnZoneStart').click();
      assert.equal(env.dev.getState().customZone.phase, 'idle', 'Must not start boundary recording in indoor mode');

      // Attempt linear route recording in indoor mode
      modeSel.value = 'linear';
      modeSel.dispatchEvent({ type: 'change', target: modeSel });
      doc.getElementById('btnLinearStart').click();
      assert.equal(env.dev.getState().linearRoute.recording, false, 'Must not start linear route recording in indoor mode');
    });

    it('2. Rejects recording on missing, denied, stale, or inaccurate GPS, preserves draft during loss, and allows headset marking in Outdoor Quick Settings', async () => {
      const env = setupEnv('en');
      const doc = env.document;
      env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
      doc.getElementById('chkModeOutdoor').click();
      await new Promise((r) => setTimeout(r, 15));

      // Open Outdoor Quick Settings and select Walked Boundary
      doc.getElementById('btnOpenOutdoorQuick').click();
      const modeSel = doc.getElementById('outdoorAreaModeSelect');
      modeSel.value = 'custom';
      modeSel.dispatchEvent({ type: 'change', target: modeSel });

      // Start recording without any GPS fix yet -> Mark Corner must reject
      doc.getElementById('btnZoneStart').click();
      assert.equal(env.dev.getState().customZone.phase, 'recording');
      doc.getElementById('btnZoneMarkCorner').click();
      assert.equal(env.dev.getState().customZone.draftCount, 0, 'Must reject marking without a live GPS fix');

      // Poor accuracy (80m) must be rejected for recording
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 80 });
      doc.getElementById('btnZoneMarkCorner').click();
      assert.equal(env.dev.getState().customZone.draftCount, 0, 'Must reject inaccurate GPS fix');

      // Valid live fix (5m) -> hands-free headset single click marks Corner 1 EVEN WHILE Outdoor Quick Settings is open!
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5 });
      env.dev.advanceTime(600);
      const markedViaHeadset = env.dev.actions.headset('single', 'media');
      assert.equal(markedViaHeadset, true, 'Headset single click must mark corner during active recording in Outdoor Quick Settings');
      assert.equal(env.dev.getState().customZone.draftCount, 1);

      // Duplicate headset gesture within debounce window (<450ms) is ignored
      env.dev.gps.emitLocalMeters({ x: 25, y: 0, accuracy: 5 });
      env.dev.advanceTime(100);
      assert.equal(env.dev.actions.headset('single', 'media'), false, 'Duplicate headset gesture must be debounced');
      assert.equal(env.dev.getState().customZone.draftCount, 1);

      // Stale GPS fix (>20s later) rejects Corner 2 while preserving Corner 1 draft!
      env.dev.advanceTime(25000);
      doc.getElementById('btnZoneMarkCorner').click();
      assert.equal(env.dev.getState().customZone.draftCount, 1, 'Stale GPS must reject Corner 2 and preserve Corner 1');

      // GPS recovers -> Corner 2 succeeds via headset
      env.dev.gps.emitLocalMeters({ x: 25, y: 0, accuracy: 5 });
      env.dev.advanceTime(600);
      assert.equal(env.dev.actions.headset('single', 'media'), true);
      assert.equal(env.dev.getState().customZone.draftCount, 2, 'Recovered GPS must allow continuing the preserved draft');

      // Unrelated headset double click while Quick Settings is open must NOT resume gameplay
      assert.equal(env.dev.actions.headset('double', 'media'), false);
      assert.equal(env.dev.getState().running, false, 'Headset gesture must not accidentally resume gameplay while Quick Settings is open');
    });
  });

  describe('Section 2: Resilient Storage Under Blocked, Quota-Exceeded & Recovery Conditions', () => {
    it('3. Preserves collection, story homecomings, Chapter 1 unlock, and bookmarks in memory when localStorage is full, warns once, and flushes cleanly on recovery without duplicates', () => {
      const backing = new Map();
      let quotaFull = true;
      const statusEvents = [];
      const mockStore = {
        getItem: (k) => (backing.has(k) ? backing.get(k) : null),
        setItem: (k, v) => {
          if (quotaFull) {
            const err = new Error('QuotaExceededError');
            err.name = 'QuotaExceededError';
            throw err;
          }
          backing.set(k, String(v));
        },
        removeItem: (k) => backing.delete(k)
      };

      const st = Storage.createStorage(mockStore, {
        onStatusChange: (s) => statusEvents.push(s)
      });

      // Simulate Melody Owl rescue + portal delivery + story homecoming while storage is full
      st.recordDiscovery('owl');
      st.recordPortalDelivery(1);
      const progAfter = st.recordStoryHomecoming('owl', { ageProfile: 'age6to12' });
      st.saveStoryCheckpoint('ch1', 4, 'knock', 'ev4');

      // Subsequent reads must return full in-memory state despite full localStorage
      const col = st.loadCollection();
      assert.equal(col.counts.owl, 1, 'Melody Owl discovery must persist in memory');
      assert.equal(col.portalDelivered, 1, 'Portal delivery must persist in memory');
      assert.equal(progAfter.totalHomecomings, 1, 'Story homecoming count must advance in memory');
      assert.ok(progAfter.unlockedChapters.includes('ch1'), 'Chapter 1 must unlock in memory');
      assert.equal(st.loadStoryProgress('age6to12').checkpoint.sceneId, 'ch1');
      assert.equal(st.getStorageStatus(), 'session_memory');
      assert.deepEqual(statusEvents, ['session_memory'], 'Session-only warning must fire exactly once');

      // Storage recovers -> next write flushes all pending dirty keys cleanly without duplicating rewards
      quotaFull = false;
      st.saveScoreRecord(150, 2, 3);
      assert.equal(st.getStorageStatus(), 'durable');
      assert.equal(st.getPendingWriteCount(), 0);
      assert.deepEqual(statusEvents, ['session_memory', 'recovered'], 'Recovery confirmation must fire once');

      // Verify durable persistence directly from backing store with zero duplicate counts
      const reloaded = Storage.createStorage(mockStore);
      assert.equal(reloaded.loadCollection().counts.owl, 1);
      assert.equal(reloaded.loadStoryProgress('age6to12').totalHomecomings, 1);
      assert.equal(reloaded.loadScoreRecord().bestScore, 150);
    });

    it('4. Evicts only regenerable OSM cache on quota error and works cleanly when storage is completely blocked', () => {
      const backing = new Map([[Storage.KEYS.OSM_CACHE, '{"big":true}']]);
      const mockStore = {
        getItem: (k) => (backing.has(k) ? backing.get(k) : null),
        setItem: (k, v) => {
          if (backing.has(Storage.KEYS.OSM_CACHE) && k !== Storage.KEYS.OSM_CACHE) {
            const err = new Error('QuotaExceededError');
            err.name = 'QuotaExceededError';
            throw err;
          }
          backing.set(k, String(v));
        },
        removeItem: (k) => backing.delete(k)
      };
      const st = Storage.createStorage(mockStore);
      st.recordDiscovery('cricket');
      assert.equal(backing.has(Storage.KEYS.OSM_CACHE), false, 'Regenerable OSM cache must be evicted on quota error');
      assert.equal(st.loadCollection().counts.cricket, 1, 'Player progress must save after evicting OSM cache');

      // Completely blocked storage (null) keeps session state usable
      const blockedSt = Storage.createStorage(null);
      blockedSt.recordDiscovery('fox');
      assert.equal(blockedSt.loadCollection().counts.fox, 1);
    });
  });

  describe('Section 3 & 4: Service Worker App-Shell & Cached Audio Pack Integrity Validation', () => {
    it('5. Rejects captive portal HTML on navigation and install, and rejects same-byte-length corrupt cached audio pack', async () => {
      const swCode = fs.readFileSync(path.join(DOCS_DIR, 'sw.js'), 'utf8');
      const manifest = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, 'audio_packs_manifest.json'), 'utf8'));
      const ch3Spec = manifest.packs.find((p) => p.lang === 'is' && p.chapter === 'ch3');
      const realCh3Buf = fs.readFileSync(path.join(DOCS_DIR, ch3Spec.binUrl.replace(/^\.\//, '')));
      const corruptCh3Buf = Buffer.alloc(realCh3Buf.length, 0x00); // Exact same byte length, invalid SHA-256!

      const listeners = {};
      const stores = new Map();
      const makeCache = (name) => {
        if (!stores.has(name)) stores.set(name, new Map());
        const map = stores.get(name);
        return {
          match: async (req) => {
            const key = typeof req === 'string' ? req : req.url;
            if (map.has(key)) return map.get(key);
            for (const [k, v] of map.entries()) {
              if (k.endsWith(key.replace(/^\.\//, '')) || key.endsWith(k.replace(/^\.\//, ''))) return v;
            }
            return null;
          },
          put: async (req, res) => { map.set(typeof req === 'string' ? req : req.url, res); },
          delete: async (req) => {
            const key = typeof req === 'string' ? req : req.url;
            for (const k of Array.from(map.keys())) {
              if (k === key || k.endsWith(key.replace(/^\.\//, '')) || key.endsWith(k.replace(/^\.\//, ''))) map.delete(k);
            }
            return true;
          },
          add: async () => {}
        };
      };

      const makeResp = (body, status = 200, contentType = 'text/html') => ({
        ok: status >= 200 && status < 300,
        status,
        redirected: false,
        url: 'https://kelipeli.github.io/hljodleit/index.html',
        headers: { get: (h) => (String(h).toLowerCase() === 'content-type' ? contentType : null) },
        clone() { return makeResp(body, status, contentType); },
        text: async () => (typeof body === 'string' ? body : body.toString('utf8')),
        json: async () => JSON.parse(typeof body === 'string' ? body : body.toString('utf8')),
        arrayBuffer: async () => {
          const b = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
          return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
        }
      });

      const validShellHtml = '<!doctype html><html><head><title>Hljóðleit</title></head><body>' + ' '.repeat(220) + '<div id="mainPlayCard"></div><div id="srLive"></div></body></html>';
      const captivePortalHtml = '<!doctype html><html><head><title>Wi-Fi Sign In</title></head><body><h1>Please log in to Wi-Fi</h1></body></html>';
      let serveCaptive = true;
      let serveCorruptAudioOnNet = true;

      const sandbox = {
        URL,
        Response: function (b, init) { return makeResp(b, (init && init.status) || 200, 'text/plain'); },
        crypto: {
          subtle: {
            digest: async (_alg, ab) => {
              const hash = crypto.createHash('sha256').update(Buffer.from(ab)).digest();
              return hash.buffer.slice(hash.byteOffset, hash.byteOffset + hash.byteLength);
            }
          }
        },
        caches: {
          open: async (name) => makeCache(name),
          keys: async () => Array.from(stores.keys()),
          delete: async (k) => stores.delete(k)
        },
        fetch: async (req) => {
          const u = typeof req === 'string' ? req : req.url;
          if (u.includes('audio_packs_manifest.json')) return makeResp(JSON.stringify(manifest), 200, 'application/json');
          if (u.includes('audio_is_story_ch3.pack.bin')) {
            return makeResp(serveCorruptAudioOnNet ? corruptCh3Buf : realCh3Buf, 200, 'application/octet-stream');
          }
          if (u.includes('index.html') || u.endsWith('/')) {
            return makeResp(serveCaptive ? captivePortalHtml : validShellHtml, 200, 'text/html');
          }
          return makeResp(JSON.stringify({ name: 'Hljóðleit', start_url: './index.html' }), 200, 'application/json');
        },
        self: {
          location: { origin: 'https://kelipeli.github.io', href: 'https://kelipeli.github.io/hljodleit/sw.js' },
          addEventListener: (ev, fn) => { listeners[ev] = fn; },
          skipWaiting: async () => {},
          clients: { claim: async () => {}, matchAll: async () => [] }
        },
        setTimeout,
        clearTimeout
      };
      vm.runInNewContext(swCode, sandbox);

      // Seed working app shell + corrupt cached audio pack of exact same byte length
      const appCacheName = swCode.match(/const CACHE_NAME = '([^']+)'/)[1];
      const audioCacheName = swCode.match(/const AUDIO_CACHE_NAME = '([^']+)'/)[1];
      const appCache = await sandbox.caches.open(appCacheName);
      await appCache.put('./index.html', makeResp(validShellHtml, 200, 'text/html'));
      const audioCache = await sandbox.caches.open(audioCacheName);
      await audioCache.put('./audio_packs_manifest.json', makeResp(JSON.stringify(manifest), 200, 'application/json'));
      await audioCache.put(`https://kelipeli.github.io/hljodleit/audio_is_story_ch3.pack.bin`, makeResp(corruptCh3Buf, 200, 'application/octet-stream'));

      // 1. Captive portal HTTP 200 during navigation must be rejected and cached valid shell served!
      let navResPromise;
      listeners.fetch({
        request: { method: 'GET', mode: 'navigate', url: 'https://kelipeli.github.io/hljodleit/index.html' },
        respondWith: (p) => { navResPromise = p; },
        waitUntil: () => {}
      });
      const navRes = await navResPromise;
      const navText = await navRes.text();
      assert.ok(navText.includes('id="mainPlayCard"'), 'Captive portal must be rejected and cached Hljóðleit shell preserved');
      assert.ok(!navText.includes('Wi-Fi Sign In'), 'Must never serve or cache captive portal HTML');

      // 2. Corrupt cached is_story_ch3.pack.bin (exact same length) must be detected and NEVER returned as 200 OK!
      let audioResPromise;
      listeners.fetch({
        request: { method: 'GET', mode: 'cors', url: 'https://kelipeli.github.io/hljodleit/audio_is_story_ch3.pack.bin' },
        respondWith: (p) => { audioResPromise = p; },
        waitUntil: () => {}
      });
      const corruptRes = await audioResPromise;
      assert.equal(corruptRes.status, 503, 'Corrupt cached pack + corrupt network pack must return 503, never 200 OK');

      // 3. When network recovers with valid bytes, SW repairs and serves 200 OK
      serveCorruptAudioOnNet = false;
      let fixedAudioPromise;
      listeners.fetch({
        request: { method: 'GET', mode: 'cors', url: 'https://kelipeli.github.io/hljodleit/audio_is_story_ch3.pack.bin' },
        respondWith: (p) => { fixedAudioPromise = p; },
        waitUntil: () => {}
      });
      const fixedRes = await fixedAudioPromise;
      assert.equal(fixedRes.status, 200, 'Valid replacement pack must succeed with 200 OK');
    });
  });

  describe('Section 5, 10 & 11: Diagnostic Privacy Allowlist, Queue Reliability & Category Accuracy', () => {
    it('6. Strips injected unknown fields from queued safe-v2 diagnostics, fixes category/permission accuracy, rejects HTML 200 ack, and enforces non-evicting queue cap', async () => {
      const env = setupEnv('en');
      const doc = env.document;

      // Seed a queued report containing a synthetic injected private field inside safe-v2 diagnostics
      const injectedQueue = [{
        clientId: 'rep-test-priv-1',
        version: '1.27.7',
        lang: 'en',
        mode: 'indoor',
        srMode: true,
        category: 'other',
        note: 'VoiceOver lost focus at 64.1412, -21.9426',
        diagnostics: JSON.stringify({
          schema: 'safe-v2',
          platform: 'iOS',
          mode: 'indoor',
          lang: 'en',
          secretInjectedField: '64.1412,-21.9426-private-home',
          eventCounts: { audio: 2, secretTag: 99 }
        })
      }];
      env.window.localStorage.setItem('soundseekers_pending_report_v1', JSON.stringify(injectedQueue));

      // Capture outgoing request body and simulate HTML 200 first (must NOT delete queued report!)
      const sentBodies = [];
      let returnHtmlAck = true;
      env.window.fetch = async (_url, opts) => {
        sentBodies.push(JSON.parse(opts.body));
        if (returnHtmlAck) {
          return { ok: true, status: 200, json: async () => { throw new Error('Unexpected HTML'); } };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true, id: 'srv-ok-1' }) };
      };

      // Submit queued report while server returns HTML 200
      doc.getElementById('btnSendReport').click();
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(sentBodies.length, 1);
      const parsedDiag = JSON.parse(sentBodies[0].diagnostics);
      assert.equal(parsedDiag.secretInjectedField, undefined, 'Injected unknown property must be stripped');
      assert.equal(parsedDiag.eventCounts.secretTag, undefined, 'Unknown event counter tag must be stripped');
      assert.equal(parsedDiag.eventCounts.audio, 2, 'Allowed event counter must be preserved');
      assert.equal(sentBodies[0].category, 'screen_reader', '"VoiceOver lost focus" must classify as screen_reader, not sound');
      assert.ok(!JSON.stringify(sentBodies[0]).includes('64.1412'), 'No coordinates may appear in outgoing payload');

      // Because server returned HTML 200 (not { ok: true, id }), report MUST remain queued with same clientId!
      const stillQueued = JSON.parse(env.window.localStorage.getItem('soundseekers_pending_report_v1'));
      assert.equal(stillQueued.length, 1, 'HTML 200 must keep report queued');
      assert.equal(stillQueued[0].clientId, 'rep-test-priv-1', 'Original clientId must be preserved across retries');

      // Now return valid JSON acknowledgement -> report is removed
      returnHtmlAck = false;
      doc.getElementById('btnSendReport').click();
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(env.window.localStorage.getItem('soundseekers_pending_report_v1'), null, 'Valid { ok: true, id } ack removes queued report');

      // Test queue capacity (5): 6th report must NOT silently discard the oldest report!
      const fiveReports = [1, 2, 3, 4, 5].map((i) => ({
        clientId: `rep-q-${i}`,
        version: '1.27.7',
        lang: 'en',
        mode: 'indoor',
        category: 'movement',
        diagnostics: JSON.stringify({ schema: 'safe-v2' })
      }));
      env.window.localStorage.setItem('soundseekers_pending_report_v1', JSON.stringify(fiveReports));
      env.window.fetch = async () => { throw new Error('offline'); };
      doc.getElementById('bugCategorySelect').value = 'gps';
      doc.getElementById('bugReportNoteInput').value = 'Movement issue';
      doc.getElementById('btnSendReport').click();
      await new Promise((r) => setTimeout(r, 30));
      const afterSix = JSON.parse(env.window.localStorage.getItem('soundseekers_pending_report_v1'));
      assert.equal(afterSix.length, 5);
      assert.equal(afterSix[0].clientId, 'rep-q-1', '6th report must never silently discard oldest report');
      assert.ok(doc.getElementById('betaBannerSummary').textContent.includes('5'), 'Banner must announce actual pending count (5)');
    });
  });

  describe('Section 6, 7, 8 & 12: Paused Challenges, Modal SR Routing, Focus Restoration & A11y Cleanup', () => {
    it('7. Paused riddle updates button label to Resume, disables choices, keeps focus on Pause/Resume, and returns focus from Settings', () => {
      const env = setupEnv('en');
      const doc = env.document;
      env.dev.permissions.set({ motion: 'granted', orientation: 'granted' });
      const chkRid = doc.getElementById('chkRiddlesEnabled');
      chkRid.checked = true;
      chkRid.dispatchEvent({ type: 'change', target: chkRid });
      const chkMv = doc.getElementById('chkMovementChallenges');
      chkMv.checked = false;
      chkMv.dispatchEvent({ type: 'change', target: chkMv });
      doc.getElementById('btnStart').click();
      if (!doc.getElementById('startPromptCard').classList.contains('hidden') && doc.getElementById('btnStartPromptIndoorGo')) {
        doc.getElementById('btnStartPromptIndoorGo').click();
      }
      if (!env.dev.getState().running && env.dev.actions.start) env.dev.actions.start();
      env.dev.advanceTime(100);
      env.dev.spawnEncounter({ creatureId: 'cricket', distM: 1.0, bearingRelDeg: 0 });
      env.dev.actions.interact();
      assert.equal(doc.getElementById('riddleCard').classList.contains('hidden'), false, 'Riddle card should be open');

      // Pause inside riddle
      const btnPause = doc.getElementById('btnRiddlePause');
      btnPause.click();
      assert.equal(env.dev.getState().running, false);
      assert.ok(/resume/i.test(btnPause.textContent), `Paused riddle button must say Resume, got "${btnPause.textContent}"`);
      assert.equal(doc.activeElement && doc.activeElement.id, 'btnRiddlePause', 'Focus must remain on Pause/Resume button');
      const choiceBtns = doc.getElementById('riddleChoices').querySelectorAll('button');
      assert.ok(choiceBtns.length > 0 && choiceBtns.every((b) => b.disabled), 'Riddle choices must be disabled while paused');

      // Open Settings then press Back to Play -> focus must return to paused riddle, not generic Play tab!
      doc.getElementById('tabSettings').click();
      doc.getElementById('btnBackFromSettings').click();
      assert.equal(doc.activeElement && doc.activeElement.id, 'btnRiddlePause', 'Returning from Settings must focus active paused riddle');

      // Resume -> riddle choices re-enable cleanly and button changes back to Pause
      btnPause.click();
      assert.equal(env.dev.getState().running, true);
      assert.ok(/pause/i.test(btnPause.textContent), 'Resumed riddle button must say Pause');
      assert.ok(choiceBtns.every((b) => !b.disabled), 'Riddle choices must re-enable after Resume');

      // Also verify paused Movement Challenge disables action controls and updates button label
      choiceBtns[env.dev.getState().activeRiddle.correct].click();
      env.dev.advanceTime(1500);
      const chkPortal = doc.getElementById('chkHomePortal');
      if (chkPortal && chkPortal.checked) {
        chkPortal.checked = false;
        chkPortal.dispatchEvent({ type: 'change', target: chkPortal });
      }
      chkRid.checked = false;
      chkRid.dispatchEvent({ type: 'change', target: chkRid });
      chkMv.checked = true;
      chkMv.dispatchEvent({ type: 'change', target: chkMv });
      env.dev.spawnEncounter({ creatureId: 'owl', distM: 1.0, bearingRelDeg: 0 });
      env.dev.actions.interact();
      assert.equal(doc.getElementById('movementCard').classList.contains('hidden'), false, 'Movement challenge card should be open');
      const btnMvPause = doc.getElementById('btnMovementPause');
      btnMvPause.click();
      assert.equal(env.dev.getState().running, false);
      assert.ok(/resume/i.test(btnMvPause.textContent), 'Paused movement button must say Resume');
      assert.equal(doc.getElementById('btnMovementStep').disabled, true, 'Movement step button must be disabled while paused');
      assert.equal(doc.activeElement && doc.activeElement.id, 'btnMovementPause');
      btnMvPause.click();
      assert.equal(env.dev.getState().running, true);
      assert.equal(doc.getElementById('btnMovementStep').disabled, false, 'Movement step button must re-enable after Resume');
    });

    it('8. Room mapping routes corner-too-early announcement to #indoorRoomSrLive (not #srLive) and restores Indoor Quick Setup on Cancel', async () => {
      const env = setupEnv('en');
      const doc = env.document;
      env.dev.permissions.set({ motion: 'granted', orientation: 'granted' });

      // Check English startup accessible names (Section 12)
      assert.equal(doc.getElementById('indoorRoomSizeGroup').getAttribute('aria-label'), 'Distance from center (radius)', 'English distance-from-center group must not say Stærð rýmis or Fjarlægð frá miðju');
      const tabPlayAria = doc.getElementById('tabPlay').getAttribute('aria-label') || '';
      assert.equal(tabPlayAria, 'Play', `Play tab accessible name must be clean "Play" without decorative symbols, got "${tabPlayAria}"`);

      // Open Indoor Quick Setup -> Map Room -> attempt Corner 2 too early -> Cancel
      doc.getElementById('btnQuickSettings').click();
      assert.equal(doc.getElementById('srLive').getAttribute('aria-hidden'), 'true', 'Background #srLive isolated when Quick Drawer open');

      doc.getElementById('btnQuickMapRoom').click();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(doc.getElementById('indoorRoomCard').classList.contains('hidden'), false);
      assert.equal(doc.getElementById('srLive').getAttribute('aria-hidden'), 'true', 'Background #srLive isolated when Room Mapping modal open');

      doc.getElementById('srLive').textContent = '';
      doc.getElementById('btnRoomCorner2').click();
      assert.ok(doc.getElementById('indoorRoomSrLive').textContent.trim().length > 5, 'Corner-too-early warning must write to #indoorRoomSrLive');
      assert.equal(doc.getElementById('srLive').textContent, '', 'Must not simultaneously write to global #srLive');

      // Cancel room mapping -> must return to Indoor Quick Setup (NOT dump focus onto btnStart)
      doc.getElementById('btnRoomCancel').focus();
      doc.getElementById('btnRoomCancel').click();
      assert.equal(doc.getElementById('quickSettingsDrawer').classList.contains('hidden'), false, 'Cancelling Room Mapping opened from Quick Setup must restore Quick Setup');
      assert.notEqual(doc.activeElement && doc.activeElement.id, 'btnStart', 'Must not dump focus to btnStart');
    });
  });
});

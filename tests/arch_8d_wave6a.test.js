'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const StorageMod = require('../game/storage.js');
const DiagnosticsMod = require('../game/diagnostics.js');
const VoicePlayerMod = require('../engine/voice-player.js');
const CoreStateSchemaMod = require('../game/core-state-schema.js');

test('storage.js quarantines corrupt JSON across all persistent loaders and resets in-memory cache', () => {
  const backing = new Map();
  const mockStore = {
    getItem: (k) => (backing.has(k) ? backing.get(k) : null),
    setItem: (k, v) => { backing.set(k, String(v)); },
    removeItem: (k) => { backing.delete(k); }
  };
  const corruptEvents = [];
  const st = StorageMod.createStorage(mockStore, {
    onCorruptRead: (key, backupKey) => corruptEvents.push({ key, backupKey })
  });

  const cases = [
    ['SCORE', () => st.loadScoreRecord()],
    ['PREFS', () => st.loadPrefsRaw()],
    ['COLLECTION', () => st.loadCollection()],
    ['ROUTES', () => st.loadSavedRoutes()],
    ['CUSTOM_ZONES', () => st.loadSavedCustomZones()],
    ['LINEAR_ROUTES', () => st.loadSavedLinearRoutes()],
    ['INDOOR_ROOMS', () => st.loadSavedIndoorRooms()],
    ['PRACTICE_PROGRESS', () => st.loadPracticeProgress()]
  ];

  for (const [keyName, loader] of cases) {
    const k = StorageMod.KEYS[keyName];
    backing.set(k, '{not-valid-json');
    loader();
    assert.equal(backing.get(`${k}__corrupt_backup`), '{not-valid-json', `${keyName} must preserve corrupt backup`);
  }
  assert.equal(corruptEvents.length, cases.length);

  // reset()/dispose() clear in-memory cache without deleting durable storage
  st.reset();
  st.dispose();
  assert.equal(backing.has(StorageMod.KEYS.SCORE), true);
});

test('diagnostics and voice-player expose working reset() and dispose() lifecycle contracts', () => {
  const diag = DiagnosticsMod.createDiagnosticsLogger({ maxEntries: 10, nowPerf: () => 1 });
  diag.record('info', 'hello');
  assert.equal(diag.getEvents().length, 1);
  diag.reset();
  assert.equal(diag.getEvents().length, 0);
  diag.record('audio', 'bye');
  diag.dispose();
  assert.equal(diag.getEvents().length, 0);

  const vp = VoicePlayerMod.createVoicePlayer({ getAudioCtx: () => null, getVoiceBus: () => null });
  vp.setTtsBuffer('sample', { duration: 1, numberOfChannels: 1, length: 100 });
  assert.equal(vp.getTtsBufferCount(), 1);
  vp.dispose();
  assert.equal(vp.getTtsBufferCount(), 0);
  vp.reset();
  assert.equal(vp.getTtsBufferCount(), 0);
});

test('every state.<key> write across game/*.js is explicitly declared in core-state-schema.js', () => {
  const declared = new Set(Object.keys(CoreStateSchemaMod.createInitialGameState()));
  const gDir = path.join(ROOT, 'game');
  const undeclared = [];
  for (const f of fs.readdirSync(gDir).filter((x) => x.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(gDir, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
    for (const m of src.matchAll(/\b(?:_d\.|d\.)?state\.([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:=(?!=)|\+=|-=|\+\+|--)/g)) {
      if (!declared.has(m[1])) undeclared.push(`${f}:${m[1]}`);
    }
  }
  assert.deepEqual(undeclared, []);
});

test('all core non-data modules have a JSDoc header and zero empty catch blocks', () => {
  const dataFiles = new Set(['game/story-score.js', 'game/raudavatn-paths.js', 'game/oskjuhlid-paths.js']);
  const missingHeaders = [];
  const emptyCatches = [];
  for (const dir of ['engine', 'game']) {
    for (const f of fs.readdirSync(path.join(ROOT, dir)).filter((x) => x.endsWith('.js'))) {
      const rel = `${dir}/${f}`;
      if (dataFiles.has(rel)) continue;
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      if (!/^\s*(?:\/\*\*|\/\/[^\n]{15,})/.test(src.slice(0, 600))) missingHeaders.push(rel);
      const clean = src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
      const emptyRe = /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/g;
      let m;
      while ((m = emptyRe.exec(clean)) !== null) {
        emptyCatches.push(`${rel}:L${clean.slice(0, m.index).split('\n').length}`);
      }
    }
  }
  assert.deepEqual(missingHeaders, []);
  assert.deepEqual(emptyCatches, []);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const StorageMod = require('../game/storage.js');
const OpsBugReporterMod = require('../game/ops-bug-reporter.js');

const noop = () => {};

function makeMemStore() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    _map: map
  };
}

function makeFakeTarget() {
  const added = [];
  const removed = [];
  const active = new Map();
  return {
    added,
    removed,
    active,
    addEventListener(type, fn) {
      added.push({ type, fn });
      if (!active.has(type)) active.set(type, []);
      active.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      removed.push({ type, fn });
      const list = active.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    emit(type) {
      const list = (active.get(type) || []).slice();
      for (const fn of list) fn();
    }
  };
}

function makeBaseBugReporterDeps(overrides = {}) {
  const saved = [];
  const logs = [];
  const statusHistory = [];
  const storage = {
    loadLocalNotes: () => [],
    saveLocalNotes: () => true,
    loadPendingReports: () => saved.slice(),
    savePendingReports: (list) => {
      saved.length = 0;
      saved.push(...list);
      return true;
    }
  };
  return {
    saved,
    logs,
    statusHistory,
    deps: {
      $: () => null,
      state: { lang: 'en', mode: 'indoor', running: false },
      storage,
      safeStore: {
        getItem: () => { throw new Error('safeStore.getItem must not be called when storage API is present'); },
        setItem: () => { throw new Error('safeStore.setItem must not be called when storage API is present'); },
        removeItem: () => { throw new Error('safeStore.removeItem must not be called when storage API is present'); }
      },
      t: () => ({
        betaBannerSummary: 'Beta',
        betaBannerPending: 'Beta (1)',
        betaBannerPendingCount: (n) => `Beta (${n})`,
        reportSending: 'Sending...',
        reportSavedOffline: 'Saved offline',
        reportQueueFull: 'Queue full',
        reportRateLimited: 'Rate limited',
        reportSendFailed: 'Send failed',
        msgSaveFailed: 'Save failed',
        reportSentOk: (id) => `Sent:${id}`,
        reportAutoSent: (id) => `AutoSent:${id}`
      }),
      addLog: (msg) => logs.push(msg),
      speakSystem: noop,
      setTextIfChanged: (el, msg) => {
        if (el) el.textContent = msg;
        statusHistory.push(msg);
      },
      BUG_REPORT_ENDPOINT: 'https://example.invalid/report',
      MAX_PENDING_BUG_REPORTS: 2,
      PENDING_REPORT_KEY: StorageMod.KEYS.PENDING_REPORT,
      buildTransmissibleDiagnostics: () => JSON.stringify({ schema: 'safe-v2', ok: true }),
      getGeneralPlatformCategory: () => 'desktop',
      inferReportCategory: (cat) => cat || 'bug',
      isBrowsingMenus: () => false,
      nowEpoch: () => 1700000000000,
      haptic: noop,
      playHeadsetAck: noop,
      sanitizeSafeDiagnosticsObject: (o) => o,
      getBugReportNoteInput: () => null,
      getBetaReportNoteInput: () => null,
      getReportStatusText: () => null,
      getBetaReportStatusText: () => null,
      getBtnSendReport: () => null,
      getBtnBetaSendReport: () => null,
      getChkSrMode: () => null,
      recordDiag: noop,
      ...overrides
    }
  };
}

test('storage exports STORY_MILESTONES_BY_AGE and pure validators as single source of truth', () => {
  assert.ok(StorageMod.STORY_MILESTONES_BY_AGE);
  assert.deepEqual(Object.keys(StorageMod.STORY_MILESTONES_BY_AGE).sort(), ['adult', 'age6to12', 'under6']);
  assert.ok(StorageMod.KNOWN_CHAPTER_RE instanceof RegExp);
  assert.equal(typeof StorageMod.isSafeMapKey, 'function');
  assert.equal(typeof StorageMod.toNonNegInt, 'function');
  assert.equal(typeof StorageMod.isKnownChapterId, 'function');
  assert.equal(typeof StorageMod.normalizeCollectionRecord, 'function');
  assert.equal(typeof StorageMod.defaultStoryProgress, 'function');
  assert.equal(typeof StorageMod.normalizeStoryProgress, 'function');

  assert.equal(StorageMod.isSafeMapKey('owl'), true);
  assert.equal(StorageMod.isSafeMapKey('__proto__'), false);
  assert.equal(StorageMod.isSafeMapKey('constructor'), false);
  assert.equal(StorageMod.isSafeMapKey('prototype'), false);
  assert.equal(StorageMod.isSafeMapKey(''), false);

  assert.equal(StorageMod.toNonNegInt(4.9), 4);
  assert.equal(StorageMod.toNonNegInt(-3), 0);
  assert.equal(StorageMod.toNonNegInt(NaN), 0);
  assert.equal(StorageMod.toNonNegInt(Infinity), 0);
});

test('storage accepts ch1..ch5 and ch6+ chapter IDs while rejecting invalid chapter IDs', () => {
  const validIds = ['ch1', 'ch2', 'ch3', 'ch4', 'ch5', 'ch6', 'ch10', 'ch99'];
  const invalidIds = ['ch0', 'ch01', 'ch', 'foo', '../x', 'ch-1', 'CH1', 'ch1a', '', null, undefined, 1];

  for (const id of validIds) {
    assert.equal(StorageMod.isKnownChapterId(id), true, `Expected valid chapter ID: ${id}`);
  }
  for (const id of invalidIds) {
    assert.equal(StorageMod.isKnownChapterId(id), false, `Expected invalid chapter ID: ${String(id)}`);
  }

  const mem = makeMemStore();
  const st = StorageMod.createStorage(mem);
  st.saveStoryProgress({
    migrationVersion: 2,
    unlockedChapters: [...validIds.slice(0, 7), ...invalidIds],
    completedChapters: ['ch1', 'ch6', 'ch0', '../x', 'foo'],
    lastCompletedChapter: 'ch6'
  });

  const loaded = st.loadStoryProgress('age6to12');
  assert.deepEqual(loaded.unlockedChapters, ['ch1', 'ch2', 'ch3', 'ch4', 'ch5', 'ch6', 'ch10']);
  assert.deepEqual(loaded.completedChapters, ['ch1', 'ch6']);
  assert.equal(loaded.lastCompletedChapter, 'ch6');

  // Optional injected chapter registry narrows valid positive IDs
  const restricted = StorageMod.createStorage(makeMemStore(), {
    knownChapters: ['ch1', 'ch2', 'ch6']
  });
  restricted.saveStoryProgress({
    migrationVersion: 2,
    unlockedChapters: ['ch1', 'ch6', 'ch7', 'ch0', '../x'],
    completedChapters: ['ch2', 'ch6', 'ch8'],
    lastCompletedChapter: 'ch7'
  });
  const restrictedLoaded = restricted.loadStoryProgress('age6to12');
  assert.deepEqual(restrictedLoaded.unlockedChapters, ['ch1', 'ch6']);
  assert.deepEqual(restrictedLoaded.completedChapters, ['ch2', 'ch6']);
  assert.equal(restrictedLoaded.lastCompletedChapter, null);

  // Checkpoint main-chapter classification accepts ch6+ and rejects ch0
  st.saveStoryCheckpoint('ch6', 3, 'a', 'ev-1');
  assert.equal(st.loadStoryProgress('age6to12').checkpoint.sceneId, 'ch6');
  st.saveStoryCheckpoint('ch0', 1, null, 'ev-0');
  assert.equal(st.loadStoryProgress('age6to12').checkpoint.sceneId, 'ch6');
});

test('storage quarantines corrupt JSON across all 12 persistent loader paths', () => {
  const mem = makeMemStore();
  const events = [];
  const st = StorageMod.createStorage(mem, {
    onCorruptRead: (key, backupKey) => events.push({ key, backupKey })
  });

  const cases = [
    ['LOCAL_NOTES', () => st.loadLocalNotes(), []],
    ['PENDING_REPORT', () => st.loadPendingReports(), []],
    ['USED_MOVEMENT', () => st.loadUsedMovementIds(), {}],
    ['USED_RIDDLES', () => st.loadUsedRiddleKeys(), {}],
    ['SCORE', () => st.loadScoreRecord(), { bestScore: 0, bestLevel: 1, starTokens: 0 }],
    ['PREFS', () => st.loadPrefsRaw(), null],
    ['COLLECTION', () => st.loadCollection(), { counts: {}, total: 0, portalDelivered: 0 }],
    ['ROUTES', () => st.loadSavedRoutes(), []],
    ['CUSTOM_ZONES', () => st.loadSavedCustomZones(), []],
    ['LINEAR_ROUTES', () => st.loadSavedLinearRoutes(), []],
    ['INDOOR_ROOMS', () => st.loadSavedIndoorRooms(), []],
    ['PRACTICE_PROGRESS', () => st.loadPracticeProgress(), {}],
    ['STORY_PROGRESS', () => st.loadStoryProgress('age6to12'), null]
  ];

  for (const [keyName, loader, expected] of cases) {
    const k = StorageMod.KEYS[keyName];
    const bad = `{corrupt-${keyName}`;
    mem.setItem(k, bad);
    const val = loader();
    if (keyName === 'STORY_PROGRESS') {
      assert.equal(val.schemaVersion, 1);
      assert.equal(val.totalHomecomings, 0);
    } else {
      assert.deepEqual(val, expected, `${keyName} must return safe default`);
    }
    assert.equal(mem.getItem(`${k}__corrupt_backup`), bad, `${keyName} must preserve corrupt backup`);
    mem.removeItem(k);
  }

  assert.equal(events.length, cases.length);
  assert.deepEqual(events.map((e) => e.key), cases.map(([keyName]) => StorageMod.KEYS[keyName]));
  // Ensure savePrefsRaw / loadPrefsRaw / rawStore / reset / dispose contracts remain intact
  assert.equal(st.savePrefsRaw({ lang: 'is' }), true);
  assert.deepEqual(st.loadPrefsRaw(), { lang: 'is' });
  assert.equal(st.rawStore, mem);
  st.reset();
  st.dispose();
});

test('ops-bug-reporter routes pending report persistence through storage API instead of safeStore', () => {
  const { saved, deps } = makeBaseBugReporterDeps();
  let loadCalls = 0;
  let saveCalls = 0;
  const origLoad = deps.storage.loadPendingReports;
  const origSave = deps.storage.savePendingReports;
  deps.storage.loadPendingReports = () => { loadCalls += 1; return origLoad(); };
  deps.storage.savePendingReports = (list) => { saveCalls += 1; return origSave(list); };

  const ctrl = OpsBugReporterMod.createBugReporterController(deps);
  assert.ok(loadCalls >= 1, 'init must read pending reports via storage.loadPendingReports');

  const enq1 = ctrl.enqueuePendingBugReport({ clientId: 'r1', category: 'audio', note: '64.1466, -21.9426' });
  assert.deepEqual(enq1, { ok: true, durable: true });
  assert.equal(saveCalls, 1);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].clientId, 'r1');

  const enq2 = ctrl.enqueuePendingBugReport({ clientId: 'r2', category: 'gps' });
  assert.deepEqual(enq2, { ok: true, durable: true });
  assert.equal(ctrl.loadPendingBugReports().length, 2);

  // Queue full does not discard oldest report
  const enq3 = ctrl.enqueuePendingBugReport({ clientId: 'r3', category: 'other' });
  assert.deepEqual(enq3, { ok: false, durable: false, reason: 'queue_full' });
  assert.deepEqual(ctrl.loadPendingBugReports().map((r) => r.clientId), ['r1', 'r2']);

  ctrl.removePendingBugReportById('r1');
  assert.deepEqual(ctrl.loadPendingBugReports().map((r) => r.clientId), ['r2']);
  ctrl.dispose();
});

test('ops-bug-reporter falls back gracefully when only safeStore is provided', () => {
  const store = makeMemStore();
  const ctrl = OpsBugReporterMod.createBugReporterController({
    $: () => null,
    state: { lang: 'en', mode: 'indoor' },
    safeStore: store,
    t: () => ({ betaBannerSummary: 'Beta' }),
    addLog: noop,
    speakSystem: noop,
    setTextIfChanged: noop,
    BUG_REPORT_ENDPOINT: 'https://example.invalid/report',
    MAX_PENDING_BUG_REPORTS: 5,
    PENDING_REPORT_KEY: StorageMod.KEYS.PENDING_REPORT,
    buildTransmissibleDiagnostics: () => JSON.stringify({ schema: 'safe-v2' }),
    getGeneralPlatformCategory: () => 'desktop',
    inferReportCategory: () => 'bug',
    isBrowsingMenus: () => false,
    nowEpoch: () => 1700000000000,
    haptic: noop,
    playHeadsetAck: noop,
    sanitizeSafeDiagnosticsObject: (o) => o,
    getBugReportNoteInput: () => null,
    getBetaReportNoteInput: () => null,
    getReportStatusText: () => null,
    getBetaReportStatusText: () => null,
    getBtnSendReport: () => null,
    getBtnBetaSendReport: () => null,
    getChkSrMode: () => null,
    recordDiag: noop
  });

  assert.deepEqual(ctrl.savePendingBugReports([{ clientId: 'fallback-1', category: 'bug' }]), { ok: true, durable: true });
  assert.equal(ctrl.loadPendingBugReports().length, 1);
  assert.deepEqual(ctrl.savePendingBugReports([]), { ok: true, durable: true });
  assert.equal(store.getItem(StorageMod.KEYS.PENDING_REPORT), null);
  ctrl.dispose();
});

test('ops-bug-reporter detaches all listeners symmetrically and idempotently on dispose/reset', () => {
  const origWindow = globalThis.window;
  const fakeWindow = makeFakeTarget();
  const btnSend = makeFakeTarget();
  const btnBetaSend = makeFakeTarget();
  globalThis.window = fakeWindow;

  try {
    const { deps } = makeBaseBugReporterDeps({
      getBtnSendReport: () => btnSend,
      getBtnBetaSendReport: () => btnBetaSend
    });
    const ctrl = OpsBugReporterMod.createBugReporterController(deps);

    assert.equal(fakeWindow.added.length, 1);
    assert.equal(fakeWindow.added[0].type, 'online');
    assert.equal(btnSend.added.length, 1);
    assert.equal(btnSend.added[0].type, 'click');
    assert.equal(btnBetaSend.added.length, 1);
    assert.equal(btnBetaSend.added[0].type, 'click');

    // First dispose detaches all 3 listeners cleanly
    ctrl.dispose();
    assert.equal(fakeWindow.removed.length, 1);
    assert.equal(fakeWindow.active.get('online').length, 0);
    assert.equal(btnSend.removed.length, 1);
    assert.equal(btnSend.active.get('click').length, 0);
    assert.equal(btnBetaSend.removed.length, 1);
    assert.equal(btnBetaSend.active.get('click').length, 0);

    // Repeated dispose() and reset() are idempotent
    ctrl.dispose();
    ctrl.reset();
    assert.equal(fakeWindow.removed.length, 1);
    assert.equal(btnSend.removed.length, 1);
    assert.equal(btnBetaSend.removed.length, 1);
  } finally {
    if (origWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = origWindow;
    }
  }
});

test('ops-bug-reporter submitBugReport and flushPendingBugReport handle ACK, 429, and 400 cleanly', async () => {
  const origFetch = globalThis.fetch;
  const origNav = globalThis.navigator;
  const calls = [];
  let mode = 'ok';
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, clientId: body.clientId });
    if (mode === '429') return { ok: false, status: 429, json: async () => ({}) };
    if (mode === '400') return { ok: false, status: 400, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ ok: true, id: `ack-${body.clientId}` }) };
  };
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });

  try {
    const statusEl = { textContent: '' };
    const noteEl = { value: 'audio crackle' };
    const { saved, deps, logs } = makeBaseBugReporterDeps();
    const ctrl = OpsBugReporterMod.createBugReporterController(deps);

    // 429 queues report without clearing note
    mode = '429';
    await ctrl.submitBugReport(noteEl, statusEl, null);
    assert.equal(saved.length, 1);
    assert.equal(statusEl.textContent, 'Rate limited');
    assert.equal(noteEl.value, 'audio crackle');

    // Successful submit clears note and removes matching queued report
    mode = 'ok';
    await ctrl.submitBugReport({ value: '' }, statusEl, null);
    assert.equal(saved.length, 0);
    assert.ok(statusEl.textContent.startsWith('Sent:ack-'));

    // Flush drops permanent 400 and delivers subsequent valid item
    ctrl.enqueuePendingBugReport({ clientId: 'bad-400', category: 'bug' });
    ctrl.enqueuePendingBugReport({ clientId: 'good-200', category: 'audio' });
    let flushIdx = 0;
    globalThis.fetch = async (url, init) => {
      flushIdx += 1;
      const body = JSON.parse(init.body);
      if (flushIdx === 1) return { ok: false, status: 400, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ ok: true, id: `flushed-${body.clientId}` }) };
    };
    await ctrl.flushPendingBugReport();
    assert.equal(saved.length, 0);
    assert.ok(logs.some((m) => m.includes('AutoSent:flushed-good-200')));
    ctrl.dispose();
  } finally {
    globalThis.fetch = origFetch;
    if (origNav === undefined) {
      delete globalThis.navigator;
    } else {
      Object.defineProperty(globalThis, 'navigator', { value: origNav, configurable: true });
    }
  }
});

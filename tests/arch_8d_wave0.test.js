'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const EventTapMod = require('../game/core-event-tap.js');
const StateSchemaMod = require('../game/core-state-schema.js');
const StorageMod = require('../game/storage.js');

function makeMockStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _map: map
  };
}

test('core-event-tap zero-alloc fast path, delivery, isolation, unsubscribe, dispose', () => {
  const errors = [];
  const tap = EventTapMod.createEventTap({ onError: (err, type) => errors.push({ err, type }) });
  assert.equal(tap.subscriberCount(), 0);
  tap.emit('noop', { a: 1 }, 100);

  const seen = [];
  const unsub1 = tap.subscribe((evt) => seen.push(evt));
  const unsub2 = tap.subscribe(() => { throw new Error('observer boom'); });
  assert.equal(tap.subscriberCount(), 2);

  tap.emit('catch', { id: 'cricket' }, 250);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].type, 'catch');
  assert.equal(seen[0].payload.id, 'cricket');
  assert.equal(seen[0].tsMs, 250);
  assert.equal(errors.length, 1);

  unsub1();
  unsub2();
  assert.equal(tap.subscriberCount(), 0);
  tap.dispose();
  tap.subscribe(() => seen.push('never'));
  assert.equal(tap.subscriberCount(), 0);
});

test('core-state-schema declares all active keys, omits 6 dead keys, and seals when requested', () => {
  const s = StateSchemaMod.createInitialGameState({ nowPerfMs: 123, nowEpochMs: 456, seal: true });
  assert.equal(s.lastTickAt, 123);
  assert.equal(s.roundStartedAt, 456);
  // Previously undeclared active keys are now declared
  for (const k of ['introHunt', 'srBusyUntilMs', 'boundaryOutActive', 'audioRecoveryOpen', 'gpsFilterState', 'lastPortalBeaconDuck']) {
    assert.ok(Object.prototype.hasOwnProperty.call(s, k), `Expected declared key: ${k}`);
  }
  // Verified dead/write-only keys are omitted
  for (const dead of ['gpsHasFix', 'gpsLost', 'gpsLastFixAt', 'hiddenAtMs', 'unobservedMotionWhileSuspended', 'levelCatches']) {
    assert.equal(Object.prototype.hasOwnProperty.call(s, dead), false, `Dead key should be omitted: ${dead}`);
  }
  assert.equal(Object.isSealed(s), true);
  assert.equal(StateSchemaMod.getSessionPhase(s), StateSchemaMod.SESSION_PHASE.PAUSED);
  s.running = true;
  assert.equal(StateSchemaMod.getSessionPhase(s), StateSchemaMod.SESSION_PHASE.RUNNING);
  s.audioRecoveryOpen = true;
  assert.equal(StateSchemaMod.getSessionPhase(s), StateSchemaMod.SESSION_PHASE.AUDIO_RECOVERY);
});

test('storage.js encapsulates all 14 keys, quarantines corrupt JSON, and clears own keys', () => {
  const raw = makeMockStorage();
  const corruptEvents = [];
  const store = StorageMod.createStorage(raw, {
    onCorruptRead: (key, backupKey) => corruptEvents.push({ key, backupKey })
  });
  assert.equal(Object.keys(StorageMod.KEYS).length, 14);
  assert.equal(StorageMod.KEYS.LOCAL_NOTES, 'soundseekers_local_notes_v1');
  assert.equal(StorageMod.KEYS.PENDING_REPORT, 'soundseekers_pending_report_v1');

  raw.setItem(StorageMod.KEYS.LOCAL_NOTES, '{corrupt');
  assert.deepEqual(store.loadLocalNotes(), []);
  assert.equal(raw.getItem(StorageMod.KEYS.LOCAL_NOTES + '__corrupt_backup'), '{corrupt');
  assert.equal(corruptEvents.length, 1);

  store.saveLocalNotes([{ note: 'test' }]);
  assert.deepEqual(store.loadLocalNotes(), [{ note: 'test' }]);
  store.savePendingReports([{ id: 'r1' }]);
  assert.deepEqual(store.loadPendingReports(), [{ id: 'r1' }]);

  raw.setItem('unrelated_key', 'keep-me');
  store.clearOwnKeys();
  assert.equal(raw.getItem(StorageMod.KEYS.LOCAL_NOTES), null);
  assert.equal(raw.getItem(StorageMod.KEYS.PENDING_REPORT), null);
  assert.equal(raw.getItem('unrelated_key'), 'keep-me');
});

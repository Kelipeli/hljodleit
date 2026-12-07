'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const StorageMod = require('../game/storage.js');

function makeMemStorage(failWrites = false) {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      if (failWrites) throw new Error('QuotaExceededError');
      map.set(k, String(v));
    }
  };
}

test.describe('Game Layer Unit Tests: game/storage.js', () => {
  test('recovers cleanly from corrupt, non-object, and QuotaExceeded storage states', () => {
    const mem = makeMemStorage(false);
    mem.setItem(StorageMod.KEYS.COLLECTION, '{broken');
    mem.setItem(StorageMod.KEYS.SCORE, '[]');
    mem.setItem(StorageMod.KEYS.ROUTES, '{"not":"array"}');
    mem.setItem(StorageMod.KEYS.CUSTOM_ZONES, 'null');
    mem.setItem(StorageMod.KEYS.LINEAR_ROUTES, '"bad"');
    mem.setItem(StorageMod.KEYS.USED_RIDDLES, '[1,2]');

    const st = StorageMod.createStorage(mem);
    assert.deepEqual(st.loadCollection(), { counts: {}, total: 0, portalDelivered: 0 });
    assert.deepEqual(st.loadScoreRecord(), { bestScore: 0, bestLevel: 1, starTokens: 0 });
    assert.deepEqual(st.loadSavedRoutes(), []);
    assert.deepEqual(st.loadSavedCustomZones(), []);
    assert.deepEqual(st.loadSavedLinearRoutes(), []);
    assert.deepEqual(st.loadUsedRiddleKeys(), {});

    const quotaSt = StorageMod.createStorage(makeMemStorage(true));
    assert.equal(quotaSt.savePrefsRaw({ lang: 'is' }), false);
    assert.equal(quotaSt.saveScoreRecord(500, 2, 3).bestScore, 500);
  });

  test('persists scores, collections, used IDs, routes, custom zones, and linear routes with bounds', () => {
    const mem = makeMemStorage(false);
    const st = StorageMod.createStorage(mem);

    st.saveScoreRecord(450, 2, 4);
    st.saveScoreRecord(200, 1, 2);
    assert.deepEqual(st.loadScoreRecord(), { bestScore: 450, bestLevel: 2, starTokens: 4 });

    st.recordDiscovery('owl');
    st.recordDiscovery('owl');
    st.recordPortalDelivery(2);
    assert.deepEqual(st.loadCollection(), { counts: { owl: 2 }, total: 2, portalDelivered: 2 });

    // Bounds used ID arrays to 120 strings
    const many = Array.from({ length: 150 }, (_, i) => `k${i}`);
    st.saveUsedRiddleKeys({ owl: [...many, 99, null] });
    assert.equal(st.loadUsedRiddleKeys().owl.length, 120);
    assert.equal(st.loadUsedRiddleKeys().owl[0], 'k30');

    // Custom zones & linear routes roundtrip + delete
    st.saveCustomZoneRecord({
      id: 'z1', name: 'Yard',
      corners: [{ lat: 64.1, lon: -21.9 }, { lat: 64.1002, lon: -21.9 }, { lat: 64.1002, lon: -21.8996 }],
      home: { lat: 64.1001, lon: -21.8998 }, homeMode: 'center', widthM: 22, heightM: 20, areaM2: 300
    });
    assert.equal(st.loadSavedCustomZones().length, 1);
    st.deleteCustomZoneRecord('z1');
    assert.equal(st.loadSavedCustomZones().length, 0);

    st.saveLinearRouteRecord({
      id: 'r1', name: 'Park Path', turnAngleDeg: 45,
      points: [{ lat: 64.1, lon: -21.9 }, { lat: 64.1005, lon: -21.9 }]
    });
    const lr = st.loadSavedLinearRoutes();
    assert.equal(lr.length, 1);
    assert.equal(lr[0].turnAngleDeg, 45);
    assert.ok(lr[0].lengthM > 40);
    st.deleteLinearRouteRecord('r1');
    assert.equal(st.loadSavedLinearRoutes().length, 0);
  });
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const StateSchemaMod = require('../game/core-state-schema.js');
const EventTapMod = require('../game/core-event-tap.js');

const EXPECTED_DOMAINS = [
  'application',
  'session',
  'gameplay',
  'encounter',
  'creature',
  'portal',
  'tutorial',
  'adventure',
  'audio',
  'sensor',
  'tracking',
  'accessibility',
  'preferences',
  'persistence',
  'diagnostics'
];

test('STATE_OWNERSHIP_DOMAINS covers all 15 domains and 100% (184/184) of declared state keys exactly once', () => {
  const domains = StateSchemaMod.STATE_OWNERSHIP_DOMAINS;
  assert.ok(domains && typeof domains === 'object');
  assert.equal(Object.isFrozen(domains), true);

  const domainNames = Object.keys(domains).sort();
  assert.deepEqual(domainNames, [...EXPECTED_DOMAINS].sort());
  assert.equal(domainNames.length, 15);

  const declaredKeys = Object.keys(StateSchemaMod.createInitialGameState());
  assert.equal(declaredKeys.length, 184);
  const declaredSet = new Set(declaredKeys);

  const seenOwner = new Map();
  const duplicates = [];
  const unknownKeys = [];

  for (const name of EXPECTED_DOMAINS) {
    const def = domains[name];
    assert.equal(Object.isFrozen(def), true, `Domain ${name} should be frozen`);
    assert.equal(typeof def.ownerModule, 'string', `Domain ${name} missing ownerModule`);
    assert.ok(def.ownerModule.length > 0, `Domain ${name} has empty ownerModule`);
    assert.ok(Array.isArray(def.allowedMutators), `Domain ${name} allowedMutators must be array`);
    assert.equal(Object.isFrozen(def.allowedMutators), true);
    assert.ok(Array.isArray(def.keys) && def.keys.length > 0, `Domain ${name} keys must be non-empty array`);
    assert.equal(Object.isFrozen(def.keys), true);
    assert.equal(typeof def.persisted, 'boolean', `Domain ${name} persisted must be boolean`);
    assert.equal(typeof def.resetPolicy, 'string', `Domain ${name} resetPolicy must be string`);
    assert.equal(typeof def.invariants, 'string', `Domain ${name} invariants must be string`);

    for (const k of def.keys) {
      if (!declaredSet.has(k)) unknownKeys.push(`${name}:${k}`);
      if (seenOwner.has(k)) duplicates.push(`${k} (${seenOwner.get(k)} & ${name})`);
      seenOwner.set(k, name);
    }
  }

  const missingKeys = declaredKeys.filter((k) => !seenOwner.has(k));
  assert.deepEqual(unknownKeys, [], `Unknown keys in domains: ${unknownKeys.join(', ')}`);
  assert.deepEqual(duplicates, [], `Duplicate keys across domains: ${duplicates.join(', ')}`);
  assert.deepEqual(missingKeys, [], `Missing declared keys: ${missingKeys.join(', ')}`);
  assert.equal(seenOwner.size, 184);
});

test('assertStateInvariants passes valid state, short-circuits when disabled, and flags violations', () => {
  const valid = StateSchemaMod.createInitialGameState({ nowPerfMs: 10, nowEpochMs: 100 });
  const okRes = StateSchemaMod.assertStateInvariants(valid);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.violations.length, 0);

  // Disabled fast path ignores invalid state
  const bad = StateSchemaMod.createInitialGameState();
  bad.score = -5;
  bad.player.x = NaN;
  bad.mode = 'invalid_mode';
  bad.indoorTrackingConfidence = 'unknown';
  bad.difficulty = 'extreme';
  bad.activeRiddle = { id: 'r1' };
  bad.activeMovement = { id: 'm1' };
  bad.indoorStarting = true;
  bad.gpsStarting = true;
  bad.targets = new Array(201);

  const disabledRes = StateSchemaMod.assertStateInvariants(bad, { enabled: false });
  assert.equal(disabledRes.ok, true);
  assert.equal(disabledRes.violations.length, 0);

  const res = StateSchemaMod.assertStateInvariants(bad);
  assert.equal(res.ok, false);
  const joined = res.violations.join('\n');
  assert.match(joined, /score/);
  assert.match(joined, /player\.x/);
  assert.match(joined, /mode/);
  assert.match(joined, /indoorTrackingConfidence/);
  assert.match(joined, /difficulty/);
  assert.match(joined, /activeRiddle and activeMovement/);
  assert.match(joined, /indoorStarting and gpsStarting/);
  assert.match(joined, /targets/);

  assert.throws(
    () => StateSchemaMod.assertStateInvariants(bad, { throwOnError: true }),
    (err) => err instanceof Error && Array.isArray(err.violations) && err.violations.length >= 8
  );
});

test('resetDomain applies and returns fresh domain defaults without touching other domains', () => {
  const s = StateSchemaMod.createInitialGameState();
  s.score = 42;
  s.streak = 5;
  s.activeTab = 'settings';
  s.tutorialStep = 3;
  s.tutorialPendingAction = 'walk';
  s.targets.push({ id: 'fox' });

  // Return defaults only without mutating state
  const defaultsOnly = StateSchemaMod.resetDomain(s, 'tutorial', { apply: false });
  assert.equal(defaultsOnly.tutorialStep, 0);
  assert.equal(defaultsOnly.tutorialPendingAction, null);
  assert.equal(s.tutorialStep, 3);
  assert.deepEqual(Object.keys(defaultsOnly).sort(), [...StateSchemaMod.STATE_OWNERSHIP_DOMAINS.tutorial.keys].sort());

  // Apply directly to state; unrelated domains untouched
  const out = StateSchemaMod.resetDomain(s, 'tutorial');
  assert.equal(out, s);
  assert.equal(s.tutorialStep, 0);
  assert.equal(s.tutorialPendingAction, null);
  assert.equal(s.score, 42);
  assert.equal(s.activeTab, 'settings');
  assert.equal(s.targets.length, 1);

  // Fresh array/object instances on each reset (no shared mutable refs)
  const creatureA = StateSchemaMod.resetDomain(null, 'creature');
  const creatureB = StateSchemaMod.resetDomain(null, 'creature');
  assert.notEqual(creatureA.targets, creatureB.targets);
  creatureA.targets.push('x');
  assert.equal(creatureB.targets.length, 0);

  assert.throws(() => StateSchemaMod.resetDomain(s, 'nonexistent_domain'), RangeError);
});

test('core-event-tap exports canonical EVENT_TYPES and skips freezing on zero-subscriber fast path', () => {
  assert.deepEqual(EventTapMod.EVENT_TYPES, {
    HUNT_STARTED: 'hunt_started',
    CREATURE_CAUGHT: 'creature_caught',
    CREATURE_ESCAPED: 'creature_escaped',
    PORTAL_DELIVERED: 'portal_delivered',
    MODE_CHANGED: 'mode_changed',
    POSITION_RECOVERY: 'position_recovery',
    AUDIO_RECOVERY: 'audio_recovery'
  });
  assert.equal(Object.isFrozen(EventTapMod.EVENT_TYPES), true);

  const tap = EventTapMod.createEventTap();
  const payload = { id: 'puffin', nested: { count: 1 } };
  tap.emit(EventTapMod.EVENT_TYPES.CREATURE_CAUGHT, payload, 100);
  assert.equal(Object.isFrozen(payload), false);
  assert.equal(Object.isFrozen(payload.nested), false);
  payload.nested.count = 2;
  assert.equal(payload.nested.count, 2);
});

test('core-event-tap freezes event & nested plain payloads for active subscribers and handles cycles & non-plain objects', () => {
  const tap = EventTapMod.createEventTap();
  const received = [];
  const unsub = tap.subscribe((evt) => received.push(evt));

  const buf = Buffer.from('hi');
  const dt = new Date(1000);
  const cyclic = { name: 'root', items: [{ label: 'a' }], buf, dt };
  cyclic.self = cyclic;

  tap.emit(EventTapMod.EVENT_TYPES.MODE_CHANGED, cyclic, 500);
  assert.equal(received.length, 1);

  const evt = received[0];
  assert.equal(Object.isFrozen(evt), true);
  assert.equal(Object.isFrozen(evt.payload), true);
  assert.equal(Object.isFrozen(evt.payload.items), true);
  assert.equal(Object.isFrozen(evt.payload.items[0]), true);
  assert.equal(evt.payload.self, evt.payload);
  // Non-plain objects are skipped safely
  assert.equal(evt.payload.buf, buf);
  assert.equal(evt.payload.dt, dt);
  assert.equal(Object.isFrozen(dt), false);

  assert.throws(() => { evt.type = 'tampered'; }, TypeError);
  assert.throws(() => { evt.payload.name = 'tampered'; }, TypeError);
  assert.throws(() => { evt.payload.items[0].label = 'tampered'; }, TypeError);

  unsub();
  unsub(); // idempotent
  assert.equal(tap.subscriberCount(), 0);
});

test('core-event-tap isolates throwing subscribers, routes errors to onError, and dispose is idempotent', () => {
  const errors = [];
  const seen = [];
  const tap = EventTapMod.createEventTap({
    onError: (err, type) => errors.push({ message: err.message, type })
  });

  const unsubBad = tap.subscribe(() => { throw new Error('boom'); });
  const unsubGood = tap.subscribe((evt) => seen.push(evt.type));

  tap.emit(EventTapMod.EVENT_TYPES.PORTAL_DELIVERED, { count: 1 }, 999);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].message, 'boom');
  assert.equal(errors[0].type, 'portal_delivered');
  assert.deepEqual(seen, ['portal_delivered']);

  // Also safe if getter exists on payload (not invoked during freeze)
  let getterCalled = 0;
  const withGetter = Object.defineProperty({}, 'secret', {
    enumerable: true,
    get() { getterCalled += 1; return 42; }
  });
  tap.emit(EventTapMod.EVENT_TYPES.AUDIO_RECOVERY, withGetter, 1000);
  assert.equal(getterCalled, 0);
  assert.equal(Object.isFrozen(withGetter), true);

  unsubBad();
  unsubGood();
  tap.dispose();
  tap.dispose(); // idempotent
  tap.subscribe(() => seen.push('after-dispose'));
  tap.emit(EventTapMod.EVENT_TYPES.HUNT_STARTED, {}, 1001);
  assert.equal(tap.subscriberCount(), 0);
  assert.equal(seen.length, 2);
});

test('core-event-tap recursively freezes cross-realm vm plain objects and arrays', () => {
  const vm = require('node:vm');
  const tap = EventTapMod.createEventTap();
  let received = null;
  const unsub = tap.subscribe((evt) => { received = evt; });

  const foreignPayload = vm.runInNewContext('({ nested: { x: 1 }, list: [1, 2], createdAt: new Date(0) })');
  tap.emit(EventTapMod.EVENT_TYPES.HUNT_STARTED, foreignPayload, 2000);

  assert.equal(Object.isFrozen(received), true);
  assert.equal(Object.isFrozen(received.payload), true);
  assert.equal(Object.isFrozen(received.payload.nested), true);
  assert.equal(Object.isFrozen(received.payload.list), true);
  assert.equal(Object.isFrozen(received.payload.createdAt), false);
  assert.throws(() => {
    'use strict';
    received.payload.nested.x = 99;
  }, TypeError);
  assert.equal(received.payload.nested.x, 1);

  unsub();
  tap.dispose();
});

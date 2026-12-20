'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const UiA11yMod = require('../game/ui-a11y.js');
const OpsLifecycleMod = require('../game/ops-lifecycle.js');
const OpsDevApiMod = require('../game/ops-dev-api.js');
const UiGameplayBindingsMod = require('../game/ui-gameplay-bindings.js');
const UiSettingsBindingsMod = require('../game/ui-settings-bindings.js');

test('ListenerRegistry attaches, tracks size, supports individual off(), and removes symmetrically on dispose()', () => {
  const added = [];
  const removed = [];
  const fakeEl = {
    addEventListener(type, fn, opts) { added.push({ type, fn, opts }); },
    removeEventListener(type, fn, opts) { removed.push({ type, fn, opts }); }
  };
  const reg = UiA11yMod.createListenerRegistry();
  const fn1 = () => {};
  const fn2 = () => {};
  const off1 = reg.on(fakeEl, 'click', fn1, { passive: true });
  reg.on(fakeEl, 'keydown', fn2, true);
  assert.equal(reg.size(), 2);
  assert.equal(added.length, 2);
  off1();
  off1(); // idempotent
  assert.equal(reg.size(), 1);
  assert.equal(removed.length, 1);
  assert.equal(removed[0].type, 'click');
  assert.equal(removed[0].fn, fn1);
  reg.dispose();
  assert.equal(reg.size(), 0);
  assert.equal(removed.length, 2);
  assert.equal(removed[1].type, 'keydown');
  assert.equal(removed[1].fn, fn2);
  // Null target is safe no-op
  const offNull = reg.on(null, 'click', () => {});
  offNull();
  assert.equal(reg.size(), 0);
});

test('Wave 5C modules fail fast when deps object is missing', () => {
  assert.throws(() => OpsLifecycleMod.createOpsLifecycleController(), /deps object is required/);
  assert.throws(() => OpsDevApiMod.createOpsDevApiController(), /deps object is required/);
  assert.throws(() => UiGameplayBindingsMod.createUiGameplayBindingsController(), /deps object is required/);
  assert.throws(() => UiSettingsBindingsMod.createUiSettingsBindingsController(), /deps object is required/);
});

test('Wave 5C controllers reset and dispose cleanly (including registry teardown)', () => {
  let disposed = 0;
  const fakeReg = { on() {}, size() { return 0; }, dispose() { disposed += 1; } };
  const lc = OpsLifecycleMod.createOpsLifecycleController({ state: { lang: 'en' } });
  const dev = OpsDevApiMod.createOpsDevApiController({ state: { lang: 'en' }, DEV_SIM_ENABLED: false });
  const gp = UiGameplayBindingsMod.createUiGameplayBindingsController({ state: { lang: 'en' }, registry: fakeReg });
  const st = UiSettingsBindingsMod.createUiSettingsBindingsController({ state: { lang: 'en' }, registry: fakeReg });
  lc.reset(); lc.dispose();
  dev.reset(); dev.dispose();
  gp.dispose();
  st.dispose();
  assert.equal(disposed, 2);
});

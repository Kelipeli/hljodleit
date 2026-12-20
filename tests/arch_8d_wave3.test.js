'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const AudioRecoveryMod = require('../game/audio-recovery.js');
const AudioCreaturesMod = require('../game/audio-creatures.js');
const AudioDirectorMod = require('../game/audio-director.js');
const FlowOnboardingMod = require('../game/flow-onboarding.js');
const FlowTutorialMod = require('../game/flow-tutorial.js');

const noop = () => {};

test('Wave 3 modules fail fast when deps object is missing', () => {
  assert.throws(() => AudioRecoveryMod.createAudioRecoveryController(), /deps object is required/);
  assert.throws(() => AudioCreaturesMod.createAudioCreaturesController(), /deps object is required/);
  assert.throws(() => AudioDirectorMod.createAudioDirectorController(), /deps object is required/);
  assert.throws(() => FlowOnboardingMod.createFlowOnboardingController(), /deps object is required/);
  assert.throws(() => FlowTutorialMod.createFlowTutorialController(), /deps object is required/);
});

test('audio-recovery tracks blocking state and stops active target SFX on banner', () => {
  let stopped = false;
  const state = {
    audioRecoveryOpen: false,
    running: true,
    targets: [{ _activeSfxSource: { stop: () => { stopped = true; } } }]
  };
  const ctrl = AudioRecoveryMod.createAudioRecoveryController({
    state,
    t: () => ({ audioRecoveryTitle: 'Paused', audioRecoveryDesc: 'Tap retry' }),
    setTextIfChanged: noop,
    getAudioCtx: () => ({ state: 'suspended' }),
    getAudioResumePromise: () => null,
    getCreatureSfxBuffer: () => null,
    getSfxLoadInFlight: () => false,
    isBrowsingMenus: () => false,
    isFocusInside: () => false,
    focusSafely: noop,
    restorePlayFocus: noop,
    speakSystem: noop,
    syncModalIsolation: noop
  });

  assert.equal(ctrl.isAudioContextUnavailable(), true);
  assert.equal(ctrl.isAudioRecoveryBlocking(), false);
  assert.equal(ctrl.checkAudioReadinessForGameplayAction(null), false);
  assert.equal(ctrl.isAudioRecoveryBlocking(), true);
  assert.equal(stopped, true);
  ctrl.hideAudioRecoveryBanner();
  assert.equal(ctrl.isAudioRecoveryBlocking(), false);
  ctrl.dispose();
});

test('audio-creatures decodeSfxWithTimeout resolves and rejects cleanly', async () => {
  const okBuf = await AudioCreaturesMod.decodeSfxWithTimeout({ decodeAudioData: async () => ({ duration: 1 }) }, new ArrayBuffer(4), 100);
  assert.equal(okBuf.duration, 1);

  await assert.rejects(
    () => AudioCreaturesMod.decodeSfxWithTimeout({ decodeAudioData: () => new Promise(() => {}) }, new ArrayBuffer(4), 20),
    /sfx_decode_timeout/
  );

  const ctrl = AudioCreaturesMod.createAudioCreaturesController({
    state: { targets: [], collectionChorusTimers: [], collectionChorusNodes: [] },
    clearSchedTimeout: noop,
    nextMeadowSessionId: () => 1,
    stopAllVoice: noop
  });
  ctrl.reset();
  ctrl.dispose();
});

test('audio-director exposes resume status helpers, reset, and dispose', () => {
  const ctrl = AudioDirectorMod.createAudioDirectorController({
    state: { running: false, mode: 'indoor', headsetMode: 'off', wakeLock: null },
    t: () => ({}),
    voice: { isSpeaking: () => false, stopAll: noop, stopActiveNodesOnly: noop },
    clearSchedTimeout: noop,
    getMediaAnchor: () => null,
    getAudioCtx: () => null,
    getSfxBus: () => null,
    getReverbBus: () => null
  });
  assert.equal(ctrl.getAudioResumePromise(), null);
  assert.equal(ctrl.isResumeRejected(), false);
  assert.equal(ctrl.isResumeRejectedUntilGesture(), false);
  ctrl.clearLastAudioResumeAttemptAt();
  ctrl.reset();
  ctrl.dispose();
});

test('flow-onboarding and flow-tutorial enforce pure helpers, reset, and dispose', () => {
  assert.equal(FlowOnboardingMod.hasSnapshotIndoorRoom({ indoorRoom: { widthM: 4, lengthM: 3 } }), true);
  assert.equal(FlowOnboardingMod.hasSnapshotIndoorRoom({ indoorRoom: { widthM: 1, lengthM: 3 } }), false);

  const onb = FlowOnboardingMod.createFlowOnboardingController({
    $: () => null,
    state: { onboardingDone: false, mode: 'indoor', osm: {}, playRadiusM: 35, indoorRadiusM: 5, indoorPlayMode: 'radius', indoorRoom: { widthM: 0, lengthM: 0 } },
    t: () => ({ lastIndoorRadius: (r) => `R:${r}`, lastOutdoorRadius: (r) => `O:${r}` }),
    getOfflinePresetMap: () => null,
    getOutdoorSpawnRange: () => ({ minM: 10, maxM: 20, exact: false }),
    getStartPromptSnapshot: () => null
  });
  assert.equal(onb.getIndoorLastTimeSummary(onb.deps.t()), 'R:5.0');
  onb.reset();
  onb.dispose();

  let timerSeq = 1;
  const tut = FlowTutorialMod.createFlowTutorialController({
    state: { mode: 'indoor', tutorialStep: 1, carriedCreatures: [], indoorFallbackControls: false },
    t: () => ({ tutStep1Indoor: 'Step 1', tutDoneIndoor: 'Done' }),
    isHomePortalActive: () => true,
    isRiddlesActive: () => false,
    portalRadiusM: () => 1.5,
    schedTimeout: () => ++timerSeq,
    clearSchedTimeout: noop
  });
  assert.equal(tut.tutorialTotalSteps(), 5);
  assert.equal(tut.getTutorialStepText(1), 'Step 1');
  assert.equal(tut.getTutorialDoneClipKey(), 'tut_done_indoor');
  tut.reset();
  tut.dispose();
});

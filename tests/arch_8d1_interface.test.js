'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const UiA11yMod = require('../game/ui-a11y.js');
const UiSettingsBindingsMod = require('../game/ui-settings-bindings.js');
const UiHudMod = require('../game/ui-hud.js');
const StoryPlayerMod = require('../game/story-player.js');
const LearnAudioMod = require('../game/learn-audio-practice.js');
const LearnHubMod = require('../game/learn-hub-controller.js');
const RadarMod = require('../game/radar-renderer.js');
const RulesMod = require('../game/rules.js');

const noop = () => {};

function createTrackedElement(id = '', opts = {}) {
  const attrs = new Map();
  const classes = new Set(opts.hidden ? ['hidden'] : []);
  const listeners = [];
  const removed = [];
  let _innerHTML = '';
  const el = {
    id,
    tagName: (opts.tagName || 'div').toUpperCase(),
    type: opts.type || '',
    textContent: '',
    get innerHTML() { return _innerHTML; },
    set innerHTML(val) {
      _innerHTML = String(val || '');
      if (_innerHTML === '') el.children = [];
    },
    value: opts.value || '',
    checked: Boolean(opts.checked),
    disabled: false,
    hidden: Boolean(opts.hidden),
    open: false,
    tabIndex: 0,
    style: {},
    children: [],
    className: '',
    parentElement: null,
    parentNode: null,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
      toggle: (c, force) => {
        const next = force !== undefined ? Boolean(force) : !classes.has(c);
        if (next) classes.add(c); else classes.delete(c);
        return next;
      }
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    hasAttribute: (k) => attrs.has(k),
    removeAttribute: (k) => attrs.delete(k),
    addEventListener(type, fn, options) {
      listeners.push({ type, fn, options });
      if (opts.onAdd) opts.onAdd(el, type, fn, options);
    },
    removeEventListener(type, fn, options) {
      removed.push({ type, fn, options });
      const idx = listeners.findIndex((r) => r.type === type && r.fn === fn);
      if (idx >= 0) listeners.splice(idx, 1);
      if (opts.onRemove) opts.onRemove(el, type, fn, options);
    },
    dispatch(type, event = {}) {
      for (const rec of listeners.slice()) {
        if (rec.type === type) rec.fn({ target: el, ...event });
      }
    },
    appendChild(child) {
      child.parentElement = el;
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    removeChild(child) {
      const idx = el.children.indexOf(child);
      if (idx >= 0) el.children.splice(idx, 1);
      child.parentElement = null;
      child.parentNode = null;
      return child;
    },
    querySelectorAll(sel) {
      if (sel === 'button') return el.children.filter((c) => c.tagName === 'BUTTON');
      return el.children.filter((c) => c.tagName === 'BUTTON' && c.className.includes('small'));
    },
    querySelector: () => null,
    focus() { el.focused = true; },
    contains(other) { return other === el || el.children.includes(other); },
    get _listeners() { return listeners; },
    get _removed() { return removed; }
  };
  return el;
}

function withFakeDocument(fn) {
  const prevDoc = globalThis.document;
  const created = [];
  const fakeDoc = {
    activeElement: null,
    hidden: false,
    body: { classList: { add: noop, remove: noop } },
    addEventListener: noop,
    removeEventListener: noop,
    createElement(tag) {
      const el = createTrackedElement(`${tag}_${created.length}`, { tagName: tag });
      created.push(el);
      return el;
    },
    createTextNode(txt) { return { textContent: String(txt) }; },
    contains: () => true
  };
  globalThis.document = fakeDoc;
  try {
    return fn(fakeDoc, created);
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
}

function makeMockLearningLang() {
  return {
    skills: {
      find_direction: { name: 'Dir', desc: 'Find dir' },
      turn_to_sound: { name: 'Turn', desc: 'Turn to sound' },
      clock_directions: { name: 'Clock', desc: 'Face clock' },
      near_far: { name: 'NearFar', desc: 'Compare' },
      walk_to_sound: { name: 'Walk', desc: 'Walk to sound' },
      find_home: { name: 'Home', desc: 'Find home' },
      spatial_memory: { name: 'Mem', desc: 'Remember' },
      selective_listening: { name: 'Sel', desc: 'Listen carefully' },
      movement_practice: { name: 'Move', desc: 'Practice move' },
      practice_adventure: { name: 'Adv', desc: 'Adventure' }
    },
    catNames: { essential: 'Essential', creatures: 'Creatures' },
    lessons: {
      creature_call: { title: 'Call', mean: 'Mean', when: 'When', action: 'Act' },
      beacon: { title: 'Beacon', mean: 'Home', when: 'Lost', action: 'Follow' }
    },
    dirLeft: 'Left', dirRight: 'Right', dirAhead: 'Ahead', dirBehind: 'Behind',
    dirFrontLeft: 'Front Left', dirFrontRight: 'Front Right',
    nearPrompt: 'Which is closer?', nearFirst: 'First', nearSecond: 'Second', nearExplain: 'Louder is closer',
    nearCorrect: 'Yes!', nearWrong: 'Try again', nearWaitBoth: 'Wait both',
    mvStepsLabel: '3 steps', mvTurnLeftLabel: 'Left', mvTurnRightLabel: 'Right', mvTurn180Label: 'Turn around',
    mvHintSteps: (n) => `${n} steps`, mvHintTurn: (l) => `Turn ${l}`,
    findHomeWalkOutHint: 'Walk out', findHomeStage1: 'Walk out first', findHomeStage3Return: 'Walk home',
    turnHintHoldStill: 'Hold still', turnHintPassedLeft: 'Passed left', turnHintPassedRight: 'Passed right',
    turnHintFartherRight: 'More right', turnHintFartherLeft: 'More left',
    memWaitListen: 'Listen first', memRecallReady: 'Recall now',
    memFeedbackClose: (e) => `Close ${e}`, memTryAgain: (e, s) => `Try ${e} ${s}`,
    sideLeft: 'left', sideRight: 'right',
    clockIntroBtn: 'Intro', clockIntroText: 'Clock text',
    quizTitle: 'Quiz', quizPrompt: 'Which?', quizReplay: 'Replay', quizClue: 'Clue', quizExplain: 'Explain',
    quizSkip: 'Skip', quizFinish: 'Finish', quizNextBtn: 'Next', quizWaitSound: 'Wait',
    quizCorrect: (t) => `Ok ${t}`, quizWrong: (t) => `No ${t}`, quizSummary: (s, tot) => `${s}/${tot}`,
    quizPlayAgainBtn: 'Again', quizReviewMissedBtn: 'Review', quizReturnLearningBtn: 'Back',
    exConfirm: 'Confirm', exHearTargetOnly: 'Solo',
    readinessTurnGood: 'Good turn', readinessTurnBack: 'Turn back', readinessTurnReady: 'Turn ready',
    readinessWalkSteps: 'Walk 2 steps', readinessStepsGood: 'Steps good',
    readinessHintTurnRight: 'Hint turn right', readinessHintTurnBack: 'Hint turn back', readinessHintWalkSteps: 'Hint walk',
    readinessRetryBtn: 'Retry', readinessSkipBtn: 'Skip',
    creaturePracticeIntro: (n) => `Find ${n}`,
    findDirWrong: (c, d) => `Wrong ${c} ${d}`,
    advWalkOutFirst: 'Walk out', advFoundNowHome: 'Go home', advReturnCloser: (d) => `Closer ${d}`,
    doneTitle: 'Done!',
    practiceBoundaryReached: (p) => `Boundary ${p}`, practiceBoundaryNear: (p) => `Near ${p}`,
    practiceSafeRestartBtn: 'Safe restart', practiceNeedSafeOrigin: 'Origin',
    practiceSensorsInterrupted: 'Interrupted', practiceSensorsNoData: 'No data', practiceSensorsPending: 'Pending',
    practiceSensorRetryBtn: 'Retry sensors', practiceSensorStationaryBtn: 'Listening',
    motionDeniedPractice: 'Denied', spaceTooSmall: 'Small', audioMissingFallback: 'Missing', nearRetrySoundBtn: 'Retry audio'
  };
}

test('ui-settings-bindings uses explicit display checkbox mapping (no dynamic bracket write)', () => {
  withFakeDocument(() => {
    const reg = UiA11yMod.createListenerRegistry();
    const state = {
      displayMode: 'simple',
      showRadar: false,
      showHud: false,
      showStats: false,
      showCreatures: false,
      targets: [],
      pendingRespawns: [],
      player: { x: 0, y: 0, heading: 0 },
      parkCenter: { x: 0, y: 0 },
      osm: { mode: 'off', active: false, preset: '' },
      linearRoute: { turnAngleDeg: 25 },
      customZone: {}
    };
    const chks = {
      chkShowRadar: createTrackedElement('chkShowRadar', { type: 'checkbox' }),
      chkShowHud: createTrackedElement('chkShowHud', { type: 'checkbox' }),
      chkShowStats: createTrackedElement('chkShowStats', { type: 'checkbox' }),
      chkShowCreatures: createTrackedElement('chkShowCreatures', { type: 'checkbox' })
    };
    let visCalls = 0;
    let saveCalls = 0;
    const ctrl = UiSettingsBindingsMod.createUiSettingsBindingsController({
      $: () => null,
      state,
      registry: reg,
      ...chks,
      applyDisplayVisibility: () => { visCalls += 1; },
      renderUI: noop,
      savePrefs: () => { saveCalls += 1; }
    });
    ctrl.bind();

    chks.chkShowRadar.checked = true;
    chks.chkShowRadar.dispatch('change');
    assert.equal(state.showRadar, true);
    assert.equal(state.displayMode, 'visual');

    chks.chkShowHud.checked = true;
    chks.chkShowHud.dispatch('change');
    assert.equal(state.showHud, true);

    chks.chkShowStats.checked = true;
    chks.chkShowStats.dispatch('change');
    assert.equal(state.showStats, true);

    chks.chkShowCreatures.checked = true;
    chks.chkShowCreatures.dispatch('change');
    assert.equal(state.showCreatures, true);

    // Turning all four off reverts displayMode back to 'simple'
    for (const el of Object.values(chks)) {
      el.checked = false;
      el.dispatch('change');
    }
    assert.equal(state.displayMode, 'simple');
    assert.equal(visCalls, 8);
    assert.equal(saveCalls, 8);

    ctrl.dispose();
    assert.equal(reg.size(), 0);
    ctrl.dispose(); // idempotent
    assert.equal(reg.size(), 0);
  });
});

test('ui-settings-bindings SW update check disposes early controllerchange & statechange via registry (no raw removeEventListener)', async () => {
  const prevDoc = globalThis.document;
  const prevNav = globalThis.navigator;
  const prevWin = globalThis.window;
  globalThis.document = {
    activeElement: null, hidden: false,
    body: { classList: { add: noop, remove: noop } },
    addEventListener: noop, removeEventListener: noop
  };
  try {
    const reg = UiA11yMod.createListenerRegistry();
    const swEvents = { added: [], removed: [], rawRemoved: 0 };
    const pendingWorker = {
      state: 'installing',
      added: [],
      removed: [],
      postMessage() {},
      addEventListener(type, fn, opts) { this.added.push({ type, fn, opts }); },
      removeEventListener(type, fn, opts) {
        this.removed.push({ type, fn, opts });
        this.state = 'disposed';
      }
    };
    const fakeSw = {
      async getRegistration() {
        return {
          active: { id: 'v1' },
          waiting: null,
          installing: pendingWorker,
          async update() {}
        };
      },
      addEventListener(type, fn, opts) { swEvents.added.push({ type, fn, opts }); },
      removeEventListener(type, fn, opts) {
        swEvents.rawRemoved += 1;
        swEvents.removed.push({ type, fn, opts });
      }
    };
    Object.defineProperty(globalThis, 'navigator', { value: { onLine: true, serviceWorker: fakeSw }, configurable: true });
    globalThis.window = { navigator: { onLine: true, serviceWorker: fakeSw } };

    const statusEl = createTrackedElement('updateStatusText');
    const btnCheck = createTrackedElement('btnCheckUpdate');
    const logs = [];
    const ctrl = UiSettingsBindingsMod.createUiSettingsBindingsController({
      $: (id) => (id === 'updateStatusText' ? statusEl : null),
      state: { mode: 'indoor', lang: 'en', targets: [], pendingRespawns: [], player: { x: 0, y: 0, heading: 0 }, osm: { mode: 'off' }, linearRoute: {}, customZone: {} },
      registry: reg,
      DEV_SIM_ENABLED: true,
      btnCheckUpdate: btnCheck,
      get_devSim: () => ({ lastSpokenText: '' }),
      addLog: (m) => logs.push(m),
      announceSR: noop,
      initAudio: noop,
      playHeadsetAck: noop,
      t: () => ({
        msgUpdateChecking: 'Checking...',
        msgUpdateLatest: 'Up to date',
        msgUpdateOffline: 'Offline',
        msgUpdateUnable: 'Unable'
      })
    });
    ctrl.bind();

    // Trigger click and allow redundant worker transition to finish check cleanly
    btnCheck.dispatch('click');
    await new Promise((r) => setTimeout(r, 20));
    const stateListener = pendingWorker.added.find((x) => x.type === 'statechange');
    assert.ok(stateListener, 'expected statechange listener registered on pending worker');
    pendingWorker.state = 'redundant';
    stateListener.fn();
    await new Promise((r) => setTimeout(r, 20));

    // Both early controllerchange, wait controllerchange, and statechange MUST be removed symmetrically
    assert.equal(swEvents.added.length, 2);
    assert.equal(swEvents.removed.length, 2);
    assert.equal(pendingWorker.removed.length, 1);

    // Verify reset clears updateStatusFlip and checkUpdateInProgress cleanly
    const firstFinal = statusEl.textContent;
    ctrl.reset();
    assert.equal(reg.size(), 0);
    ctrl.bind();
    pendingWorker.state = 'installing';
    btnCheck.dispatch('click');
    await new Promise((r) => setTimeout(r, 15));
    const stateListener2 = pendingWorker.added.filter((x) => x.type === 'statechange')[1];
    assert.ok(stateListener2, 'update check should re-register statechange after reset()');
    pendingWorker.state = 'redundant';
    stateListener2.fn();
    await new Promise((r) => setTimeout(r, 15));
    assert.ok(logs.length >= 3, 'update check should run again after reset()');
    assert.ok(firstFinal.includes('Up to date'));
    ctrl.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    globalThis.window = prevWin;
    Object.defineProperty(globalThis, 'navigator', { value: prevNav, configurable: true });
  }
});

test('story-player detaches all static & dynamic choice listeners idempotently on dispose()', () => {
  withFakeDocument(() => {
    const ids = [
      'btnWelcomeHearStory', 'btnHearStoryIntro', 'btnContinueStory', 'btnStoryTeaser',
      'btnStoryPlayPause', 'btnStoryBack10', 'btnStoryRestart', 'btnStoryTranscript',
      'btnStoryClose', 'btnStoryRetry', 'btnStoryReadLine', 'btnStoryContinueLine',
      'btnStoryMissingClose', 'btnStoryStartRescue', 'btnStoryNextPreview',
      'btnStoryListenAgain', 'btnStoryReturnBook', 'btnStoryReturnPlay',
      'storyChoiceWrap', 'storyChoicePrompt', 'storyChoiceButtons'
    ];
    const els = {};
    for (const id of ids) els[id] = createTrackedElement(id);
    const ctrl = StoryPlayerMod.createStoryPlayerController({
      $: (id) => els[id] || null,
      state: { lang: 'en', ageProfile: 'age6to12', toneStyle: 'fairytale', activeTab: 'play', onboardingDone: true },
      StoryBank: { scenes: {}, clips: {}, characters: {}, reactions: {} },
      storage: { loadStoryProgress: () => ({}), saveStoryCheckpoint: noop, markStoryChapterCompleted: noop, setStoryIntroStatus: noop },
      voice: { playClip: () => Promise.resolve(true), isBusy: () => false },
      sounds: {},
      t: () => ({ storyUi: { choicePrompt: 'Choose:' } }),
      Llearn: () => ({}),
      schedTimeout: () => 1,
      clearSchedTimeout: noop,
      stopAllVoice: noop,
      stopFairytaleChorus: noop,
      setTextIfChanged: UiA11yMod.setTextIfChanged,
      setAttrIfChanged: UiA11yMod.setAttrIfChanged,
      focusSafely: noop,
      announceSR: noop,
      speakSystem: noop,
      renderCollection: noop,
      syncModalIsolation: noop,
      restorePlayFocus: noop,
      flushPendingTutorialActionIfReady: noop,
      isBrowsingMenus: () => false,
      getChkSpeech: () => ({ checked: true }),
      getChkSrMode: () => ({ checked: false }),
      getWelcomeCard: () => null,
      getStorybookGrid: () => null,
      getTabCollection: () => null,
      getPracticeState: () => ({ open: false }),
      nowPerf: () => 1000,
      rand: () => 0.1
    });

    // Verify all 18 static buttons attached exactly 1 listener each
    const staticBtns = ids.slice(0, 18).map((id) => els[id]);
    for (const btn of staticBtns) assert.equal(btn._listeners.length, 1, `missing listener on ${btn.id}`);

    // Render dynamic choice buttons twice; old choice buttons must be detached before re-render
    ctrl.renderStoryChoiceUI({ id: 'c1', options: [{ id: 'a', labels: { en: 'A' } }, { id: 'b', labels: { en: 'B' } }] }, true);
    const firstChoiceBtns = els.storyChoiceButtons.children.slice();
    assert.equal(firstChoiceBtns.length, 2);
    assert.equal(firstChoiceBtns[0]._listeners.length, 1);

    ctrl.renderStoryChoiceUI({ id: 'c2', options: [{ id: 'c', labels: { en: 'C' } }] }, true);
    assert.equal(firstChoiceBtns[0]._listeners.length, 0, 'old choice button listener must be detached on re-render');
    const secondChoiceBtns = els.storyChoiceButtons.children.slice();
    assert.equal(secondChoiceBtns[0]._listeners.length, 1);

    ctrl.dispose();
    for (const btn of staticBtns) assert.equal(btn._listeners.length, 0, `listener leaked on ${btn.id}`);
    assert.equal(secondChoiceBtns[0]._listeners.length, 0, 'choice listener leaked on dispose()');
    const removedCountAfterFirst = staticBtns[0]._removed.length;
    ctrl.dispose(); // idempotent
    assert.equal(staticBtns[0]._removed.length, removedCountAfterFirst);
  });
});

test('learn-audio-practice detaches dynamic listeners and computes all objective types', () => {
  withFakeDocument(() => {
    const els = {
      learningHubCard: createTrackedElement('learningHubCard'),
      learningSoundCatList: createTrackedElement('learningSoundCatList'),
      learningSoundItemList: createTrackedElement('learningSoundItemList'),
      learningCreaturePicker: createTrackedElement('learningCreaturePicker'),
      learningSkillList: createTrackedElement('learningSkillList'),
      learningExActions: createTrackedElement('learningExActions'),
      learningExInstruction: createTrackedElement('learningExInstruction')
    };
    const LL = makeMockLearningLang();
    const ctrl = LearnAudioMod.createLearnAudioPracticeController({
      $: (id) => els[id] || null,
      state: { lang: 'en', mode: 'indoor', indoorRadiusM: 5, strideM: 0.52, indoorRoom: { halfW: 3, halfL: 3 } },
      t: () => ({ learning: LL }),
      I18N: { en: { learning: LL } },
      CREATURES: [{ id: 'cricket', names: { en: 'Pip' } }, { id: 'owl', names: { en: 'Owl' } }],
      SOUND_CATEGORIES: [{ id: 'essential', lessonIds: ['creature_call', 'beacon'] }],
      SOUND_LESSONS: [{ id: 'creature_call', soundType: 'creature', creatureId: 'cricket' }],
      SOUND_QUIZ_ITEMS: [],
      PRACTICE_EXERCISES: [{ id: 'turn_to_sound', requiresWalking: false }],
      HljodleitRules: RulesMod,
      storage: { loadPracticeProgress: () => ({}) },
      relativeAngleDeg: (dx, dy, h) => (((Math.atan2(dx, dy) * 180) / Math.PI - h + 540) % 360) - 180,
      directionPhrase: (deg) => `${Math.round(deg)}deg`,
      distancePhrase: (d) => `${d.toFixed(1)}m`,
      schedTimeout: () => 1,
      clearSchedTimeout: noop,
      setTextIfChanged: UiA11yMod.setTextIfChanged,
      syncModalIsolation: noop,
      focusSafely: noop,
      speakSystem: noop,
      isIndoorRoomActive: () => false,
      nowPerf: () => 1000,
      startPracticeSession: noop,
      startPracticeAttempt: noop
    });

    ctrl.openSoundLibrary();
    ctrl.openSoundCategoryList('essential');
    ctrl.openCreatureSoundExplorer('owl');
    ctrl.openSkillsMenu();
    ctrl.practiceState.open = true;
    ctrl.practiceState.active = true;
    ctrl.practiceState.sessionId = 1;
    ctrl.practiceState.attemptToken = 1;
    ctrl.enterPracticeAudioRecovery('missing_buffer', 1, 1);

    const trackedDynamic = [
      ...els.learningSoundCatList.children,
      ...els.learningSoundItemList.children,
      ...els.learningCreaturePicker.children,
      ...els.learningSkillList.children,
      ...els.learningExActions.children
    ];
    assert.ok(trackedDynamic.length >= 6);
    for (const btn of trackedDynamic) assert.equal(btn._listeners.length, 1);

    // Exercise every objective branch of decomposed getCurrentPracticeObjective
    ctrl.practiceState.phase = 'readiness';
    ctrl.practiceState.readiness.step = 'turn_back';
    assert.equal(ctrl.getCurrentPracticeObjective().objectiveType, 'readiness');

    ctrl.practiceState.phase = 'active';
    ctrl.practiceState.exerciseId = 'near_far';
    assert.equal(ctrl.getCurrentPracticeObjective().objectiveType, 'comparison');

    ctrl.practiceState.exerciseId = 'movement_practice';
    ctrl.practiceState.mvType = 'steps';
    assert.equal(ctrl.getCurrentPracticeObjective().objectiveType, 'movement');

    ctrl.practiceState.exerciseId = 'walk_to_sound';
    ctrl.practiceState.practiceTargets = [{ id: 'cricket', x: 0, y: 0.5 }];
    ctrl.practiceState.stepCount = 1;
    assert.equal(ctrl.getCurrentPracticeObjective().canComplete, true);

    ctrl.practiceState.exerciseId = 'find_home';
    ctrl.practiceState.phase = 'return_home';
    ctrl.practiceState.practicePlayer = { x: 0, y: 0.2, heading: 0 };
    assert.equal(ctrl.getCurrentPracticeObjective().objectiveType, 'home');

    ctrl.practiceState.exerciseId = 'practice_adventure';
    ctrl.practiceState.adventureStage = 2;
    ctrl.practiceState.adventureGreetSteps = 0;
    ctrl.practiceState.adventureGreetDistM = 2;
    ctrl.practiceState.stepCount = 2;
    assert.equal(ctrl.getCurrentPracticeObjective().objectiveType, 'portal');

    ctrl.practiceState.exerciseId = 'turn_to_sound';
    ctrl.practiceState.startingHeadingDeg = 0;
    ctrl.practiceState.targetDirectionDeg = 90;
    ctrl.practiceState.practicePlayer.heading = 135; // overshot past tolerance
    assert.equal(ctrl.getCurrentPracticeObjective().hintText, 'Passed left');

    // Dispose detaches EVERY dynamic listener idempotently
    ctrl.dispose();
    for (const btn of trackedDynamic) assert.equal(btn._listeners.length, 0, `leaked listener on ${btn.id}`);
    const rem0 = trackedDynamic[0]._removed.length;
    ctrl.dispose();
    assert.equal(trackedDynamic[0]._removed.length, rem0);
  });
});

test('learn-hub-controller detaches all static & action listeners and executes decomposed session/attempt/update flows', () => {
  withFakeDocument(() => {
    const els = {
      btnLearnToPlay: createTrackedElement('btnLearnToPlay'),
      btnExPause: createTrackedElement('btnExPause'),
      btnExRepeat: createTrackedElement('btnExRepeat'),
      learningExActions: createTrackedElement('learningExActions'),
      learningExDoneWrap: createTrackedElement('learningExDoneWrap'),
      learningExControlsWrap: createTrackedElement('learningExControlsWrap'),
      learningExInstruction: createTrackedElement('learningExInstruction'),
      learningExDoneSummary: createTrackedElement('learningExDoneSummary')
    };
    const LL = makeMockLearningLang();
    const ps = {
      open: true, active: false, paused: false, pausedFromHidden: false, permissionGrantedWhileHidden: false,
      exerciseId: null, difficulty: 'learn', phase: 'idle', sessionId: 0, attemptToken: 0, loopToken: 0,
      attempts: 0, completedAttempts: 0, hintsUsed: 0, alignedSinceMs: 0, accumTurnDeg: 0, lastHeadingDeg: 0,
      stepCount: 0, startingHeadingDeg: 0, targetDirectionDeg: 90, mvType: 'turn_right', mvTargetDeg: 90, mvTargetSteps: 3,
      practiceHome: { x: 0, y: 0 }, physicalPos: { x: 0, y: 0 }, practicePlayer: { x: 0, y: 0, heading: 0 },
      practiceTargets: [], nearFarDists: [1.4, 7.5], nearFarReady: true, memoryReady: true,
      audioReady: true, audioReadyAttemptToken: 0, audioFailed: false, boundaryWarned: false, boundarySuspended: false,
      readiness: { active: false, step: 'idle', verifiedTurn: false, verifiedWalk: false, needsWalk: false, startHeadingDeg: 0, accumTurnDeg: 0, steps: 0, lastProgressAt: 0 }
    };
    let completed = false;
    const ctrl = LearnHubMod.createLearnHubController({
      $: (id) => els[id] || null,
      practiceState: ps,
      state: { lang: 'en', mode: 'indoor', running: false, player: { x: 0, y: 0, heading: 0 }, permissions: { motion: 'granted', orientation: 'granted' } },
      CREATURES: [{ id: 'cricket', names: { en: 'Pip' } }],
      PRACTICE_EXERCISES: [
        { id: 'find_direction', requiresWalking: false },
        { id: 'turn_to_sound', requiresWalking: false }
      ],
      SOUND_LESSONS: [],
      SOUND_CATEGORIES: [],
      SOUND_QUIZ_ITEMS: [],
      HELP_CONTENT: { en: { tutorialWarning: 'Warn' } },
      HljodleitRules: RulesMod,
      Llearn: () => LL,
      t: () => ({ oclock: (c) => `${c} o'clock` }),
      storage: { recordPracticeResult: () => { completed = true; }, loadPracticeProgress: () => ({}), clearPracticeProgress: noop },
      learningSounds: {
        playAlignmentChime: noop, playMovementStepNote: noop, playNearExcitementChirp: noop,
        playHomeCheckInChime: noop, playCelebrationFanfare: noop, playFairytalePortalOpenFanfare: noop, playBoundaryRustle: noop
      },
      isSensorDependentExercise: (ex) => ex.id !== 'find_direction',
      getPracticeAvailSpaceM: () => 5,
      getPracticeCaptureRadiusM: () => 0.85,
      getPracticeBoundaryMarginM: () => 0.6,
      captureRadius: () => 1.0,
      getRemainingPracticeSpaceM: () => 4,
      isPracticeNearBoundary: () => false,
      isPracticeOutOfBounds: () => false,
      isPracticeSafetyBlocked: () => false,
      isPracticeAudioReady: () => true,
      isPracticeActionAllowed: () => true,
      getPracticeSensorRequirements: (id) => ({ needsHeading: id === 'turn_to_sound', needsAccel: false }),
      getPracticeCreatureId: () => 'cricket',
      getCurrentPracticeObjective: () => ({ objectiveType: 'direction', relDeg: 0, distM: 2.2, canComplete: true, hintText: 'hint' }),
      getDirectionToPracticeHome: () => ({ dist: 0, rel: 0, phrase: 'ahead' }),
      getPracticeHomeRadiusM: () => 0.75,
      pickPracticeChoice: (_k, pool) => pool[0],
      normalizeDeg: (d) => ((d % 360) + 360) % 360,
      directionPhrase: () => 'ahead',
      setTextIfChanged: UiA11yMod.setTextIfChanged,
      stopLearningSound: noop,
      syncLearningLabels: noop,
      showLearningView: noop,
      attachIndoorOrientationListeners: noop,
      requestMotionPermissions: () => null,
      startMovementReadinessCheck: noop,
      schedulePracticeSensorWatchdog: noop,
      clearPracticeSensorWatchdog: noop,
      scheduleReadinessProgressTimer: noop,
      clearReadinessProgressTimer: noop,
      playCreatureSpatialPreview: noop,
      playPracticeHomeSpatialBeacon: noop,
      updateActivePracticePanners: noop,
      scheduleLearningTimer: noop,
      clearPracticeHoldTimer: noop,
      markPracticeAudioStarted: noop,
      enterPracticeAudioRecovery: noop,
      speakSystem: noop,
      focusSafely: noop,
      syncModalIsolation: noop,
      flushPendingTutorialActionIfReady: noop,
      restorePlayFocus: noop,
      getWelcomeCard: () => null,
      nowPerf: () => 1000,
      getChkCalmMode: () => ({ checked: false }),
      soundHistory: []
    });

    assert.equal(els.btnLearnToPlay._listeners.length, 1);
    assert.equal(ctrl.startPracticeSession('find_direction', 'learn'), true);
    assert.equal(els.learningExActions.children.length > 0, true);
    const dirBtns = els.learningExActions.children.slice();
    assert.equal(dirBtns[0]._listeners.length, 1);

    // Evaluate correct choice via decomposed _evalFindDirection
    assert.equal(ctrl.evaluatePracticeAttempt({ selectedDir: ps.targetDirKey }), true);
    assert.equal(completed, true);
    assert.equal(dirBtns[0]._listeners.length, 0, 'action buttons detached on completePracticeSession');

    // Verify readiness heading progression inside decomposed updatePracticeSession
    ps.active = true;
    ps.paused = false;
    ps.phase = 'readiness';
    ps.exerciseId = 'turn_to_sound';
    ps.readiness.active = true;
    ps.readiness.step = 'turn_right';
    ps.readiness.accumTurnDeg = 0;
    ps.readiness.startHeadingDeg = 0;
    ps.readiness.needsWalk = false;
    ps.lastHeadingDeg = 0;
    ctrl.updatePracticeSession({ headingDeg: 40 });
    assert.equal(ps.readiness.step, 'turn_back');
    ctrl.updatePracticeSession({ headingDeg: 5 });
    assert.equal(ps.readiness.verifiedTurn, true);

    ctrl.dispose();
    assert.equal(els.btnLearnToPlay._listeners.length, 0);
    assert.equal(els.btnExPause._listeners.length, 0);
    assert.equal(els.btnExRepeat._listeners.length, 0);
    ctrl.dispose(); // idempotent
    assert.equal(els.btnLearnToPlay._listeners.length, 0);
  });
});

test('ui-hud detaches dynamic list listeners and renders portal/GPS/nearest/idle states', () => {
  withFakeDocument(() => {
    const els = {
      indoorRoomList: createTrackedElement('indoorRoomList'),
      routeList: createTrackedElement('routeList'),
      btnCallHome: createTrackedElement('btnCallHome'),
      btnCviCallHome: createTrackedElement('btnCviCallHome'),
      btnAnnounce: createTrackedElement('btnAnnounce'),
      btnInteract: createTrackedElement('btnInteract'),
      btnBeckon: createTrackedElement('btnBeckon'),
      statNearest: createTrackedElement('statNearest'),
      statHeading: createTrackedElement('statHeading'),
      statFound: createTrackedElement('statFound'),
      modePill: createTrackedElement('modePill'),
      radiusVal: createTrackedElement('radiusVal'),
      hudLevelBadge: createTrackedElement('hudLevelBadge'),
      hudScoreText: createTrackedElement('hudScoreText'),
      hudStreakBadge: createTrackedElement('hudStreakBadge'),
      hudProgressFill: createTrackedElement('hudProgressFill'),
      hudRuleLine: createTrackedElement('hudRuleLine'),
      creatureList: createTrackedElement('creatureList'),
      portalBanner: createTrackedElement('portalBanner', { hidden: true }),
      indoorBoundaryBanner: createTrackedElement('indoorBoundaryBanner', { hidden: true }),
      cviFocusCard: createTrackedElement('cviFocusCard', { hidden: true }),
      mainPlayCard: createTrackedElement('mainPlayCard')
    };
    const state = {
      lang: 'en', mode: 'indoor', indoorPlayMode: 'radius', indoorRoom: { name: 'Lab' },
      running: true, activeTab: 'play', quickDrawerOpen: false, showRadar: false, showHud: true,
      showStats: true, showCreatures: true, dirStyle: 'clock', difficulty: 'easy', level: 1, score: 0,
      streak: 0, catchesTotal: 0, tutorialStep: 0, playRadiusM: 15, carriedCreatures: [],
      pendingRespawns: [], targets: [], player: { x: 0, y: 0, heading: 0 }, parkCenter: { x: 0, y: 0 },
      lastUiRenderAt: -1000, hudFlashUntil: 0, callHomeActive: false, ageProfile: 'age6to12',
      outdoorAreaMode: 'radius', osm: { active: false }
    };
    const L = {
      loadRouteBtn: 'Load', deleteRouteBtn: 'Delete', callHomeBtn: 'Call Home', callHomeActiveBtn: 'Active',
      portalAnnounceBtn: 'Portal', portalDeliverBtn: 'Deliver', portalInteractWalkBtn: (d) => `Walk ${d}`,
      announceBtn: 'Hint', modeGps: 'GPS', modeGpsWaiting: 'Waiting GPS', modeIndoor: 'Indoor', modeSim: 'Sim',
      diffShort: { easy: 'E' }, spreadInfo: (m) => `${m}m`, levelNames: ['One'],
      levelLabel: (l, n) => `L${l} ${n}`, scoreProgress: (s, n) => `${s}/${n}`, streakBadge: (s) => `x${s}`,
      levelRuleSummary: () => 'Rules', respawningBadge: 'Respawn', badgeFound: 'Found', overtimeBadge: 'OT',
      allFoundStat: 'All found', allFoundBtn: 'Done', found: 'Found', caughtLabel: 'Caught',
      oclock: (c) => `${c} o'clock`, interactReady: (n) => `Greet ${n}`, interactGreetNoRiddle: (n) => `Hi ${n}`,
      interactFar: (d) => `Far ${d}m`, indoorRoomDefaultName: (n) => `Room ${n}`
    };
    const ctrl = UiHudMod.createUiHudController({
      $: (id) => els[id] || null,
      state,
      t: () => L,
      storage: {
        loadSavedIndoorRooms: () => [{ id: 'r1', name: 'Den', widthM: 4, lengthM: 5 }],
        loadSavedRoutes: () => [{ name: 'Walk1', radius: 20, targets: [{ id: 'cricket', x: 1, y: 1 }] }]
      },
      CREATURES: [{ id: 'cricket', names: { en: 'Pip' }, icon: '♪', color: '#4ade80' }],
      ...els,
      setTextIfChanged: UiA11yMod.setTextIfChanged,
      setLabelWithIcon: UiA11yMod.setLabelWithIcon,
      stripTrailingIcon: UiA11yMod.stripTrailingIcon,
      getNearestUnfound: () => null,
      captureRadius: () => 1.5,
      getActiveLevelRules: () => ({ level: 1, maxActive: 2, calmMode: true, pointsRequired: 0, nextPoints: 10 }),
      nowPerf: () => 2000,
      activePlayRadiusM: () => 5,
      isHomePortalActive: () => false,
      getPortalCarryCapacity: () => 2,
      portalRadiusM: () => 1.5,
      isPlayerOutsideIndoorBounds: () => false,
      isIndoorRoomActive: () => false,
      isGpsReady: () => false,
      isAudioRecoveryBlocking: () => false,
      isPositionConfirmationRequired: () => false,
      isFocusInside: () => false,
      isRiddlesActive: () => true,
      relativeAngleDeg: () => 0,
      clockFaceFromRelDeg: () => 12,
      directionPhrase: () => 'ahead',
      distancePhrase: (d) => `${d.toFixed(1)}m`,
      normalizeDeg: (d) => d,
      cardinalFromDeg: () => 'N',
      getSpreadProtocol: () => ({ minCreatureSep: 2 }),
      getOutdoorSpawnRange: () => ({ minM: 10, maxM: 20, exact: false }),
      loadSavedIndoorRoomById: noop,
      deleteSavedIndoorRoomById: noop
    });

    ctrl.renderIndoorRoomList();
    ctrl.renderRoutes();
    const roomBtns = els.indoorRoomList.children[0].children[1].children;
    const routeBtns = els.routeList.children[0].children[1].children;
    assert.equal(roomBtns[0]._listeners.length, 1);
    assert.equal(routeBtns[0]._listeners.length, 1);

    // Exercise GPS waiting and idle render paths
    state.mode = 'gps';
    ctrl.renderUI(null, true);
    assert.equal(els.btnInteract.textContent, 'Waiting GPS');
    assert.equal(els.btnInteract.disabled, true);

    state.mode = 'indoor';
    ctrl.renderUI(null, true);
    assert.equal(els.btnInteract.textContent, 'Done');

    // Nearest target out of reach vs in reach
    const nearTarget = { target: { arch: { names: { en: 'Pip' }, color: '#4ade80', icon: '♪' }, x: 0, y: 3 }, dx: 0, dy: 3, dist: 3 };
    ctrl.renderUI(nearTarget, true);
    assert.equal(els.btnInteract.getAttribute('aria-disabled'), 'true');
    assert.equal(els.btnInteract.textContent, 'Far 3m');

    ctrl.dispose();
    assert.equal(roomBtns[0]._listeners.length, 0);
    assert.equal(routeBtns[0]._listeners.length, 0);
  });
});

test('radar-renderer drawRadarFrame renders all decomposed layers cleanly', () => {
  assert.equal(RadarMod.drawRadarFrame(null), false);
  const ops = [];
  const ctx = {
    clearRect: () => ops.push('clearRect'),
    beginPath: () => ops.push('beginPath'),
    closePath: () => ops.push('closePath'),
    moveTo: () => {},
    lineTo: () => {},
    arc: () => ops.push('arc'),
    fill: () => ops.push('fill'),
    stroke: () => ops.push('stroke'),
    strokeRect: () => ops.push('strokeRect'),
    setLineDash: () => {},
    save: () => ops.push('save'),
    restore: () => ops.push('restore'),
    translate: () => {},
    rotate: () => {},
    fillText: (t) => ops.push(`text:${t}`)
  };
  const ok = RadarMod.drawRadarFrame({
    radarCtx: ctx,
    radarCanvas: { width: 240, height: 240 },
    activeRadiusM: 20,
    captureRadiusM: 2.5,
    portalRadiusM: 2.0,
    nowMs: 1000,
    isHomePortalActive: true,
    hasActiveLinearRoute: true,
    hasActiveCustomZone: false,
    rules: { calmMode: false, level: 2 },
    gpsToMeters: (lat, lon) => ({ x: lon * 10, y: lat * 10 }),
    state: {
      mode: 'gps',
      lang: 'en',
      tutorialStep: 0,
      outdoorAreaMode: 'linear',
      player: { x: 0, y: 0, heading: 90 },
      parkCenter: { x: 1, y: 1 },
      carriedCreatures: [{ id: 'cricket' }],
      osm: {
        active: true,
        mode: 'parks_paths',
        avoidStairs: true,
        parks: [[{ x: -2, y: -2 }, { x: 2, y: -2 }, { x: 0, y: 3 }]],
        hazards: [[{ x: 1, y: 1 }, { x: 3, y: 1 }, { x: 2, y: 3 }]],
        paths: [[{ x: -3, y: 0 }, { x: 3, y: 0 }]],
        streetLines: [[{ x: -3, y: 2 }, { x: 3, y: 2 }]],
        stairPaths: [[{ x: 0, y: -2 }, { x: 0, y: 2 }]]
      },
      linearRoute: {
        recording: false,
        draftPoints: [],
        localLine: [{ x: 0, y: 0 }, { x: 5, y: 0 }]
      },
      targets: [{
        x: 3, y: 4, found: false, lastRippleAt: 800, elapsedSec: 9, timeLimitSec: 10,
        arch: { color: '#4ade80', icon: '♪', names: { en: 'Pip Cricket' } }
      }]
    },
    nearest: null
  });
  assert.equal(ok, true);
  assert.ok(ops.includes('clearRect'));
  assert.ok(ops.includes('strokeRect'), 'urgent timer diamond should be drawn when remFrac <= 0.2');
  assert.ok(ops.includes('text:✦'), 'portal beacon should be drawn');
  assert.ok(ops.includes('text:Pip'), 'target short name should be drawn');
});

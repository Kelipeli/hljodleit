'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const PlayEncounterMod = require('../game/play-encounter.js');
const PlayPortalMod = require('../game/play-portal.js');
const PlaySpawnMod = require('../game/play-spawn.js');
const PlayRiddleMod = require('../game/play-riddle.js');

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cls) => cls.forEach((c) => set.add(c)),
    remove: (...cls) => cls.forEach((c) => set.delete(c)),
    toggle: (c, force) => {
      if (force === undefined) {
        if (set.has(c)) { set.delete(c); return false; }
        set.add(c); return true;
      }
      if (force) set.add(c);
      else set.delete(c);
      return Boolean(force);
    },
    contains: (c) => set.has(c)
  };
}

function makeFakeElement(tag = 'div') {
  const listeners = [];
  const attrs = new Map();
  const children = [];
  return {
    tagName: tag.toUpperCase(),
    type: '',
    textContent: '',
    _innerHTML: '',
    disabled: false,
    checked: false,
    focused: false,
    classList: makeClassList(),
    get innerHTML() { return this._innerHTML; },
    set innerHTML(val) {
      this._innerHTML = val;
      if (val === '') children.length = 0;
    },
    appendChild(child) { children.push(child); return child; },
    querySelectorAll(sel) {
      if (sel === 'button') return children.filter((c) => c.tagName === 'BUTTON');
      return [];
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    focus() { this.focused = true; },
    addEventListener(type, fn, opts) {
      listeners.push({ type, fn, opts, active: true });
    },
    removeEventListener(type, fn, opts) {
      for (const rec of listeners) {
        if (rec.active && rec.type === type && rec.fn === fn && rec.opts === opts) {
          rec.active = false;
        }
      }
    },
    click() {
      for (const rec of listeners.slice()) {
        if (rec.active && rec.type === 'click') {
          rec.fn({ stopPropagation() {} });
        }
      }
    },
    get _listeners() { return listeners; },
    activeListenerCount(type) {
      return listeners.filter((r) => r.active && (!type || r.type === type)).length;
    }
  };
}

function makeLocale() {
  return {
    locale: 'en-US',
    start: 'Start',
    explorerStartBtn: 'Begin',
    respawningBadge: 'Respawning...',
    msgAllFound: 'All found',
    msgPausedHint: 'Paused',
    msgGpsUnreliableStop: 'GPS unreliable',
    msgNoSafeSpawn: 'No safe spawn',
    msgNoSafeSpawnRecover: 'No safe spawn recover',
    msgInvalidIndoorCalibration: 'Invalid calibration',
    msgStartDyn: (n, r) => `Start ${n} ${r}`,
    msgEscaped: (name) => `${name} escaped`,
    escapedToast: (name) => `Escaped: ${name}`,
    msgDropped: (name) => `Dropped ${name}`,
    logRespawn: (name, reason) => `Respawn ${name} (${reason})`,
    msgNearPrompt: (name) => `Near ${name}`,
    msgHint: (name, dir, dist) => `Hint ${name} ${dir} ${dist}`,
    msgHintTimed: (name, dir, dist, s) => `Timed ${name} ${dir} ${dist} ${s}s`,
    msgCallHomeHint: (dir, dist) => `Home ${dir} ${dist}m`,
    msgBeckoned: (name) => `Beckoned ${name}`,
    msgScurry: (name) => `${name} scurried`,
    msgTutorialRiddleRetry: (name) => `Retry ${name}`,
    msgPortalNear: 'Portal near',
    explorerMsgNear: 'Home near',
    msgPortalBagFull: (n) => `Bag full ${n}`,
    explorerMsgBagFull: (n) => `Exp bag full ${n}`,
    msgPortalCarry1: (name) => `Carry ${name}`,
    explorerMsgCarry1: (name) => `Exp carry ${name}`,
    msgPortalCarryAtHome: (name) => `At home ${name}`,
    msgPortalCarryAhead: (name, dist) => `Ahead ${name} ${dist}`,
    msgPortalCarryBehind: (name, dist) => `Behind ${name} ${dist}`,
    msgPortalCarryDir: (name, dir, dist) => `Dir ${name} ${dir} ${dist}`,
    msgPortalCarryShort: (name) => `Short ${name}`,
    msgPortalHint: (dir, dist) => `Portal ${dir} ${dist}`,
    explorerMsgPortalHint: (dir, dist) => `Exp portal ${dir} ${dist}`,
    msgPortalDelivered1: (name, bonus) => `Delivered ${name} +${bonus}`,
    msgPortalDeliveredMany: (n, bonus) => `Delivered ${n} +${bonus}`,
    explorerMsgDelivered1: (name, bonus) => `Exp delivered ${name} +${bonus}`,
    explorerMsgDeliveredMany: (n, bonus) => `Exp delivered ${n} +${bonus}`,
    msgPortalEscortCompletedOff: (n) => `Escort off ${n}`,
    msgIntroHuntPortalReturn: (name, exp) => `Intro return ${name} ${exp}`,
    portalBonusToast: (n, bonus) => `Bonus ${n} +${bonus}`,
    catchToast: (res) => `Caught +${res.total}`,
    adultCatchToast: (eff, noHint) => `Adult ${eff} ${noHint}`,
    adultCatchToastAssisted: 'Adult assisted',
    adultCatchToastShort: 'Adult short',
    msgAdultCatch: (name, eff, noHint, streak, avg) => `AdultWin ${name} ${eff} ${noHint} ${streak} ${avg}`,
    msgAdultCatchAssisted: (name, streak) => `AdultWinAssisted ${name} ${streak}`,
    msgAdultCatchShort: (name, streak) => `AdultWinShort ${name} ${streak}`,
    under6CatchToast: (inCrown, gotCrown) => `Star ${inCrown} crown=${gotCrown}`,
    msgUnder6Star: (name, inCrown) => `U6Star ${name} ${inCrown}`,
    msgUnder6Crown: (name, crowns) => `U6Crown ${name} ${crowns}`,
    msgUnder6PortalStar: (n, inCrown) => `U6PStar ${n} ${inCrown}`,
    msgUnder6PortalCrown: (crowns) => `U6PCrown ${crowns}`,
    msgWinScore: (name, pts, score, next) => `Win ${name} +${pts} (${score}/${next})`,
    msgCaughtNoRiddle: (name, pts, score, next) => `NoRiddle ${name} +${pts} (${score}/${next})`,
    walkGoalDoneToast: (n) => `Goal done ${n}`,
    msgWalkGoalDone: (n) => `Walk goal ${n}`,
    levelNames: ['Meadow', 'Forest', 'Mountain'],
    diffShort: { easy: 'Easy', medium: 'Med', hard: 'Hard' },
    levelRuleSummary: (r) => `Rules L${r.level}`,
    levelUpTitle: (l, n) => `L${l} ${n}`,
    summaryText: (sec, h, a, d, r, s, l, bs, bl, c, e) => `${sec}s ${s} L${l} ${c} ${e}`,
    msgRiddlesUnlocked: 'Riddles unlocked',
    continueLevelBtn: (l) => `Continue L${l}`,
    msgLevelUp: (l, n, extra) => `LevelUp ${l} ${n} ${extra}`,
    msgStoryChapterUnlockedFirst: (t) => `First chapter: ${t}`,
    msgStoryChapterUnlocked: (num, t) => `Chapter ${num}: ${t}`,
    soundMatchTitle: 'Sound Match',
    soundMatchQuestion: 'Which creature?'
  };
}

function makeCreature(id, name, icon = '✨') {
  return {
    id,
    icon,
    intervalMs: 2000,
    names: { en: name, is: name + '_is' },
    riddles: {
      en: {
        easy: [{ key: `${id}_e1`, q: `${name} easy 1?`, choices: ['A', 'B'], correct: 0 }, { key: `${id}_e2`, q: `${name} easy 2?`, choices: ['C', 'D'], correct: 1 }],
        medium: [{ key: `${id}_m1`, q: `${name} med 1?`, choices: ['E', 'F'], correct: 0 }],
        hard: [{ key: `${id}_h1`, q: `${name} hard 1?`, choices: ['G', 'H'], correct: 1 }]
      },
      is: {
        easy: [{ key: `${id}_e1`, q: `${name} is easy 1?`, choices: ['A', 'B'], correct: 0 }]
      }
    }
  };
}

// =========================================================================
// 1. play-spawn.js
// =========================================================================

test('play-spawn handles indoor bounds, recovery, reconciliation, and intro positioning', () => {
  const calls = { spoke: [], prompt: [], stopped: 0, disconnected: 0, closedRiddle: 0 };
  const btnStart = makeFakeElement('button');
  btnStart.classList.add('warn');
  const btnAnnounce = makeFakeElement('button');
  const startPromptCard = makeFakeElement('div');
  const L = makeLocale();
  const cricket = makeCreature('cricket', 'Pip', '🦗');
  const fox = makeCreature('fox', 'Vix', '🦊');

  const state = {
    mode: 'indoor',
    lang: 'en',
    toneStyle: 'fairytale',
    running: true,
    tutorialStep: 0,
    outdoorAreaMode: 'radius',
    playRadiusM: 12,
    indoorRadiusM: 5,
    indoorRoom: { halfW: 3, halfL: 2.5 },
    parkCenter: { x: 0, y: 0 },
    player: { x: 0, y: 0, heading: 0 },
    safeSpots: [],
    osm: { active: false, sampledPaths: [] },
    linearRoute: { localLine: [] },
    customZone: { localPoly: [], metrics: null },
    pendingRespawns: [{ remainingSec: 2 }],
    deferredPortalRespawn: { avoidArchId: 'cricket' },
    emptyHuntElapsedSec: 4,
    introHunt: { active: false },
    activeRiddle: null,
    targets: [
      { id: 't1', arch: cricket, found: false, x: 9, y: 9, panner: { disconnect() { calls.disconnected++; }, update() {} } },
      { id: 't2', arch: fox, found: true, x: 0.5, y: 0.5, panner: { disconnect() { calls.disconnected++; }, update() {} } }
    ]
  };

  let roomActive = true;
  let nextScurry = { x: 1.5, y: 1.0 };
  const d = {
    state,
    CREATURES: [cricket, fox],
    btnStart,
    btnAnnounce,
    startPromptCard,
    rand: () => 0.25,
    isPointSafe: () => true,
    captureRadius: () => 1.0,
    activePlayRadiusM: () => 5.0,
    getOutdoorSpawnRange: () => ({ minM: 2, maxM: 12 }),
    isIndoorRoomActive: () => roomActive,
    hasActiveLinearRoute: () => false,
    hasActiveCustomZone: () => false,
    getActiveLevelRules: () => ({ maxActive: 2, level: 1, graceSec: 0 }),
    getCreatureById: (id) => [cricket, fox].find((c) => c.id === id) || null,
    AudioWorld: {
      computeSpreadProtocol: (cfg) => ({ ...cfg }),
      pickOutdoorPosition: (a) => a,
      computeSpreadPositions: (n) => Array.from({ length: n }, (_, i) => ({ x: i + 1.5, y: 0 })),
      pickScurryPosition: () => nextScurry
    },
    Geo: { clampToRing: (pt) => pt },
    normalizeDeg: (deg) => ((deg % 360) + 360) % 360,
    relativeAngleDeg: () => 25,
    computeTargetTimeLimit: () => 30,
    nowEpoch: () => 1700000000000,
    nowPerf: () => 5000,
    clearTargets() { state.targets = []; },
    dismissLevelBanner() {},
    isBrowsingMenus: () => false,
    renderUI() {},
    resetRoundStats() {},
    loadCollection: () => ({ counts: {} }),
    createTarget: (arch, x, y, rules, extra) => ({ arch, x, y, found: false, ...extra }),
    stopTickLoop() { calls.stopped++; },
    setLabelWithIcon(el, txt) { el.textContent = txt; },
    syncSessionControlRow() {},
    openStartPrompt(opts) { calls.prompt.push(opts); },
    speakSystem(msg) { calls.spoke.push(msg); },
    closeRiddle() { calls.closedRiddle++; state.activeRiddle = null; },
    recordDiag() {},
    addLog() {},
    updateSummaryBox() {},
    haptic() {},
    playScurrySound() {},
    playRespawnChime() {},
    get_audioCtx: () => null,
    chkHeadShadow: { checked: false },
    t: () => L
  };

  const ctrl = PlaySpawnMod.createPlaySpawnController(d);

  // Indoor placement bounds (room vs radius vs invalid)
  assert.equal(ctrl.isPointInsideIndoorPlacementBounds(2.5, 2.0), true);
  assert.equal(ctrl.isPointInsideIndoorPlacementBounds(3.5, 0), false);
  roomActive = false;
  assert.equal(ctrl.isPointInsideIndoorPlacementBounds(4.0, 0), true);
  assert.equal(ctrl.isPointInsideIndoorPlacementBounds(5.0, 0), false);
  state.indoorRadiusM = 1;
  assert.equal(ctrl.isPointInsideIndoorPlacementBounds(0, 0), false);
  state.indoorRadiusM = 5;
  roomActive = true;

  // Reconcile relocates out-of-bounds target and closes its riddle
  state.activeRiddle = { target: state.targets[0] };
  ctrl.reconcileIndoorTargetsAfterConfigChange({ checkCaptureRadius: true });
  assert.equal(state.targets[0].x, 1.5);
  assert.equal(state.targets[0].y, 1.0);
  assert.equal(calls.closedRiddle, 1);

  // Reconcile with unplaceable target prunes and triggers recovery
  state.targets[0].x = 12;
  state.targets[0].y = 12;
  nextScurry = null;
  state.running = true;
  ctrl.reconcileIndoorTargetsAfterConfigChange({ announce: true });
  assert.equal(state.running, false);
  assert.equal(calls.disconnected, 1);
  assert.equal(calls.stopped, 1);
  assert.equal(btnAnnounce.disabled, true);
  assert.equal(btnStart.classList.contains('primary'), true);
  assert.equal(calls.prompt.length, 1);

  // Intro position: room mode & radius mode with offset player & safeSpot fallback
  const roomPos = ctrl.computeIntroductoryIndoorPosition();
  assert.ok(roomPos);
  assert.ok(Math.hypot(roomPos.x, roomPos.y) > 1.0);

  roomActive = false;
  state.player = { x: 2.0, y: 0, heading: 90 };
  const radPos = ctrl.computeIntroductoryIndoorPosition();
  assert.ok(radPos);
  assert.ok(radPos.x < state.player.x); // opposite bearing from center considered

  // SafeSpot fallback when primary points unsafe
  state.safeSpots = [{ x: -3, y: 0, radius: 1.0 }];
  d.isPointSafe = (x) => x < -2.0;
  state.player = { x: 0, y: 0, heading: 0 };
  const fallbackPos = ctrl.computeIntroductoryIndoorPosition();
  assert.ok(fallbackPos);
  assert.ok(fallbackPos.x < -2.0);
  d.isPointSafe = () => true;

  // Empty spawn recovery in outdoor mode
  state.mode = 'gps';
  state.running = true;
  d.AudioWorld.computeSpreadPositions = () => [];
  assert.equal(ctrl.spawnParkTargets(true), false);
  assert.equal(state.running, false);
  assert.ok(calls.spoke.includes(L.msgNoSafeSpawnRecover));

  // Intro hunt spawn in indoor mode
  state.mode = 'indoor';
  state.introHunt = { active: true };
  state.running = true;
  assert.equal(ctrl.spawnParkTargets(false), true);
  assert.equal(state.targets.length, 1);
  assert.equal(state.targets[0].noTimeout, true);

  ctrl.reset();
  ctrl.dispose();
});

test('play-spawn spawns single replacement, refreshes timers, handles escape, and drops custom target', () => {
  const L = makeLocale();
  const cricket = makeCreature('cricket', 'Pip', '🦗');
  const fox = makeCreature('fox', 'Vix', '🦊');
  const events = [];
  const state = {
    mode: 'gps',
    lang: 'en',
    running: true,
    streak: 4,
    roundEscapes: 0,
    outdoorAreaMode: 'radius',
    playRadiusM: 12,
    parkCenter: { x: 0, y: 0 },
    player: { x: 0, y: 0, heading: 0 },
    safeSpots: [],
    osm: { active: false, sampledPaths: [] },
    pendingRespawns: [],
    targets: [
      { arch: cricket, found: true, x: 1, y: 1, panner: { disconnect() { events.push('disc_old'); }, update() {} } },
      { arch: fox, found: false, x: 4, y: 0, elapsedSec: 28, timeLimitSec: 30, graceSec: 5, noTimeout: false }
    ]
  };
  let scurryPos = { x: 5, y: 2 };
  const ctrl = PlaySpawnMod.createPlaySpawnController({
    state,
    CREATURES: [cricket, fox],
    rand: () => 0.1,
    isPointSafe: () => true,
    captureRadius: () => 1.0,
    activePlayRadiusM: () => 10,
    getOutdoorSpawnRange: () => ({ minM: 2, maxM: 10 }),
    isIndoorRoomActive: () => false,
    hasActiveLinearRoute: () => false,
    hasActiveCustomZone: () => false,
    getActiveLevelRules: () => ({ maxActive: 2, latePolicy: 'grace_then_escape', graceSec: 5, respawnDelaySec: 3 }),
    AudioWorld: {
      computeSpreadProtocol: (c) => c,
      pickScurryPosition: () => scurryPos
    },
    relativeAngleDeg: () => 30,
    computeTargetTimeLimit: () => 40,
    loadCollection: () => ({ counts: { fox: 2 } }),
    createTarget: (arch, x, y, rules, extra) => ({
      arch, x, y, found: false,
      panner: { input: {}, update() { events.push('pan_upd'); }, disconnect() {} },
      ...extra
    }),
    get_audioCtx: () => ({}),
    chkHeadShadow: { checked: true },
    playRespawnChime: () => events.push('respawn_chime'),
    playScurrySound: () => events.push('scurry'),
    recordDiag: (k) => events.push(`diag:${k}`),
    isBrowsingMenus: () => false,
    nowPerf: () => 20000,
    nowEpoch: () => 1700000000000,
    addLog: (m) => events.push(`log:${m}`),
    speakSystem: (m) => events.push(`speak:${m}`),
    haptic: () => events.push('haptic'),
    dismissLevelBanner: () => {},
    updateSummaryBox: () => {},
    renderUI: () => {},
    t: () => L
  });

  // Spawn replacement removes oldest found target & updates panner
  assert.equal(ctrl.spawnSingleCreature('fox', 'catch'), true);
  assert.ok(events.includes('disc_old'));
  assert.ok(events.includes('pan_upd'));
  assert.ok(events.includes('respawn_chime'));

  // No safe spot logs diag and announces when 0 active
  scurryPos = null;
  state.targets = [];
  assert.equal(ctrl.spawnSingleCreature('fox', 'escape'), false);
  assert.ok(events.includes('diag:spawn'));
  assert.ok(events.includes(`speak:${L.msgNoSafeSpawnRecover}`));

  // Refresh timers resets elapsedSec and sets startSide
  state.targets = [
    { arch: fox, found: false, x: 4, y: 0, elapsedSec: 15, noTimeout: false },
    { arch: cricket, found: false, x: 2, y: 0, elapsedSec: 10, noTimeout: true }
  ];
  ctrl.refreshActiveTimersOnCatch({ graceSec: 5 });
  assert.equal(state.targets[0].elapsedSec, 0);
  assert.equal(state.targets[0].startSide, 'right');
  assert.equal(state.targets[0].timeLimitSec, 40);
  assert.equal(state.targets[1].elapsedSec, 10);

  // Escape removes escaped target, staggers other target remaining time >= 5s, schedules respawn
  const escaping = { arch: cricket, found: false, x: 3, y: 0, _activeSfxSource: { stop() { events.push('stop_sfx'); } }, panner: null };
  state.targets = [
    escaping,
    { arch: fox, found: false, x: 4, y: 0, elapsedSec: 33, timeLimitSec: 30, graceSec: 5, noTimeout: false }
  ];
  ctrl.handleCreatureEscape(escaping, { latePolicy: 'grace_then_escape', respawnDelaySec: 3 });
  assert.equal(state.streak, 0);
  assert.equal(state.roundEscapes, 1);
  assert.equal(state.pendingRespawns.length, 1);
  assert.equal(state.targets[0].elapsedSec, 30); // total 35 - 5 = 30
  assert.ok(events.includes('stop_sfx'));
  assert.ok(events.includes('haptic'));

  // Drop custom target
  ctrl.dropCustomTargetHere();
  assert.equal(state.targets.length, 2);
  assert.equal(state.targets[1].noTimeout, true);
});

// =========================================================================
// 2. play-encounter.js
// =========================================================================

test('play-encounter covers catch completion (tutorial, standard, under6, adult, level-up, portal bag full)', () => {
  const L = makeLocale();
  const cricket = makeCreature('cricket', 'Pip', '🦗');
  const calls = { spoken: [], sr: [], portalVoice: [], piper: [], fanfare: 0, lvlFanfare: 0, lvlUp: 0, respawn: [], introCard: 0, nextAction: [] };

  function makeEncounter(stateOverrides = {}, depOverrides = {}) {
    const state = Object.assign({
      running: true,
      lang: 'en',
      mode: 'gps',
      tutorialStep: 0,
      ageProfile: 'age6to12',
      score: 0,
      level: 1,
      streak: 0,
      catchesTotal: 0,
      starTokens: 0,
      hintsSinceLastCatch: 2,
      roundHints: 0,
      roundAttempts: 0,
      lastBeckonAt: 0,
      carriedCreatures: [],
      pendingRespawns: [],
      parkCenter: { x: 0, y: 0 },
      player: { x: 0, y: 0, heading: 0 },
      introHunt: { active: false },
      activeRiddle: null,
      activeMovement: null,
      om: { walkedSinceCatch: 5, efficiencies: [], leftCatches: 0, leftSecSum: 0, rightCatches: 0, rightSecSum: 0, events: [] },
      targets: []
    }, stateOverrides);

    const d = Object.assign({
      state,
      EMBEDDED_AUDIO: { tts: {} },
      chkSrMode: { checked: false },
      t: () => L,
      nowPerf: () => 10000,
      nowEpoch: () => 1700000000000,
      rand: () => 0.1,
      closeRiddle() { state.activeRiddle = null; },
      closeMovementChallenge() { state.activeMovement = null; },
      loadCollection: () => ({ counts: {} }),
      recordDiscovery() {},
      playCelebrationFanfare() { calls.fanfare++; },
      playLevelUpFanfare() { calls.lvlFanfare++; },
      isHomePortalActive: () => false,
      getPortalCarryCapacity: () => 1,
      portalRadiusM: () => 4.5,
      isPortalDeliveryPending: () => state.carriedCreatures.length >= 1,
      setTutorialStep(s) { state.tutorialStep = s; },
      getTutorialDoneText: () => 'Tutorial done!',
      schedulePendingTutorialAction(name) { calls.nextAction.push(name); return () => {}; },
      storage: { recordStoryHomecoming() {} },
      recordAndAnnounceStoryHomecoming: () => ({ unlockText: 'Unlocked Ch1' }),
      getActiveLevelRules: () => ({ level: 1, respawnDelaySec: 2, riddlesActive: true, graceSec: 0 }),
      calculateCatchScore: () => ({ ageMode: state.ageProfile, total: 100, nextStreak: state.streak + 1, starsEarned: 1, noHint: true }),
      advanceWalkGoalRescues: () => 0,
      saveScoreRecord() {},
      savePrefs() {},
      haptic() {},
      playPortalVoice: (k, p, e, onDone) => { calls.portalVoice.push(k); if (onDone) onDone(); },
      showIntroNextActionCard() { calls.introCard++; },
      buildPortalCarryGuidance: (name) => `Guide ${name}`,
      getLevelForScore: (sc) => (sc >= 200 ? 2 : 1),
      triggerLevelUp: (lvl, opts) => { calls.lvlUp++; return () => { if (opts.afterLevelVoice) opts.afterLevelVoice(); }; },
      buildSpokenOmSummary: (n) => `OM ${n}`,
      refreshActiveTimersOnCatch() {},
      scheduleRespawn: (sec, reason, id) => calls.respawn.push({ sec, reason, id }),
      getLevelConfig: () => ({ nextPoints: 200 }),
      announceSR: (m) => calls.sr.push(m),
      speakSystem: (m) => calls.spoken.push(m),
      playPiperClip: (id, key, msg, onDone) => { calls.piper.push({ id, key, msg }); if (onDone) onDone(); },
      playCharacterReaction: () => false,
      addLog() {},
      renderCollection() {},
      updateSummaryBox() {},
      renderUI() {},
      updateMediaMetadata() {}
    }, depOverrides);

    return { ctrl: PlayEncounterMod.createPlayEncounterController(d), state, d };
  }

  // Tutorial catch with portal inactive
  const tut1 = makeEncounter({ tutorialStep: 4 });
  tut1.ctrl.completeCreatureCatch({ arch: cricket, found: false, _activeSfxSource: { stop() {} }, panner: { disconnect() {} } });
  assert.ok(calls.nextAction.includes('finish'));

  // Tutorial catch with portal active -> step 5
  const tut2 = makeEncounter({ tutorialStep: 4 }, { isHomePortalActive: () => true });
  tut2.ctrl.completeCreatureCatch({ arch: cricket, found: false });
  assert.equal(tut2.state.tutorialStep, 5);
  assert.equal(tut2.state.carriedCreatures.length, 1);

  // Standard catch triggers level-up + portalBagFull escort chain
  const lvl = makeEncounter(
    { score: 150, level: 1 },
    { isHomePortalActive: () => true, getPortalCarryCapacity: () => 1 }
  );
  lvl.ctrl.completeCreatureCatch({ arch: cricket, found: false, startDist: 4, startSide: 'left', elapsedSec: 12 });
  assert.equal(calls.lvlUp, 1);
  assert.ok(lvl.state.deferredPortalRespawn && lvl.state.deferredPortalRespawn.spawnFullWave);
  assert.equal(lvl.state.om.leftCatches, 1);
  assert.ok(calls.portalVoice.includes('carry_1'));

  // Under-6 catch earning a crown (3rd star)
  const u6 = makeEncounter({ ageProfile: 'under6', starTokens: 2, level: 1 });
  u6.ctrl.completeCreatureCatch({ arch: cricket, found: false, startDist: 0.5, elapsedSec: 5 });
  assert.equal(u6.state.starTokens, 3);
  assert.equal(u6.state.level, 2);
  assert.equal(calls.lvlFanfare, 1);

  // Adult catch with walk goal completed and portal bag full near home
  const ad = makeEncounter(
    { ageProfile: 'adult', player: { x: 0.5, y: 0, heading: 0 } },
    { isHomePortalActive: () => false, advanceWalkGoalRescues: () => 3 }
  );
  ad.ctrl.completeCreatureCatch({ arch: cricket, found: false, assisted: true, startDist: 3, startSide: 'right', elapsedSec: 8 });
  assert.equal(ad.state.om.rightCatches, 1);
  assert.equal(ad.state.hudFlashText, L.walkGoalDoneToast(3));
  assert.ok(calls.spoken.some((m) => m === 'OM 3'));

  // IntroHunt catch without portal finishes introHunt immediately
  const intro = makeEncounter({ introHunt: { active: true } }, { isHomePortalActive: () => false });
  intro.ctrl.completeCreatureCatch({ arch: cricket, found: false });
  assert.equal(intro.state.introHunt.completed, true);
  assert.equal(calls.introCard, 1);
});

test('play-encounter covers interact, riddle submit, beckon/lure, navigation destination, and announceNearest', () => {
  const L = makeLocale();
  const cricket = makeCreature('cricket', 'Pip', '🦗');
  const fox = makeCreature('fox', 'Vix', '🦊');
  const events = [];
  const state = {
    running: true,
    lang: 'en',
    mode: 'indoor',
    outdoorAreaMode: 'radius',
    tutorialStep: 0,
    catchesTotal: 0,
    roundHints: 0,
    roundAttempts: 0,
    hintsSinceLastCatch: 0,
    lastBeckonAt: 0,
    streak: 3,
    callHomeActive: false,
    carriedCreatures: [],
    pendingRespawns: [],
    parkCenter: { x: 0, y: 0 },
    player: { x: 0, y: 0, heading: 0 },
    indoorRoom: { widthM: 6, lengthM: 6, halfW: 3, halfL: 3 },
    activeRiddle: null,
    activeMovement: null,
    introAwaitingChoice: false,
    targets: [
      { arch: cricket, found: false, x: 2.5, y: 0, lastPlayedAt: 10000, riddleIndex: 0, elapsedSec: 4, timeLimitSec: 20, graceSec: 5, noTimeout: false, panner: { input: {} } },
      { arch: fox, found: false, x: 0, y: 4, lastPlayedAt: 10000 }
    ]
  };
  let inSync = false;
  let roomActive = true;
  const d = {
    state,
    EMBEDDED_AUDIO: { tts: {} },
    DEV_SIM_ENABLED: true,
    chkSrMode: { checked: false },
    Geo: {
      evaluateMovementSegmentSafety: () => true,
      closestPointOnPolyline: (x, y) => ({ x, y }),
      pointInPolygon: () => true
    },
    t: () => L,
    nowPerf: () => 20000,
    rand: () => 0.2,
    get_audioCtx: () => ({ state: 'running' }),
    isAudioRecoveryBlocking: () => false,
    isPositionConfirmationRequired: () => false,
    isGpsReady: () => true,
    isPortalDeliveryPending: () => state.carriedCreatures.length > 0,
    isIndoorRoomActive: () => roomActive,
    isOutdoorCircularRadiusActive: () => true,
    hasActiveCustomZone: () => false,
    hasActiveLinearRoute: () => false,
    isPointInsideIndoorPlacementBounds: (x, y) => Math.abs(x) <= 2.7 && Math.abs(y) <= 2.7,
    isPointSafe: () => true,
    captureRadius: () => 1.0,
    portalRadiusM: () => 1.5,
    activePlayRadiusM: () => 5.0,
    getNearestUnfound: () => {
      const t = state.targets[0];
      const dx = t.x - state.player.x;
      const dy = t.y - state.player.y;
      return { target: t, dx, dy, dist: Math.hypot(dx, dy) };
    },
    checkAudioReadinessForGameplayAction: () => true,
    shouldTriggerMovementChallenge: () => false,
    isRiddlesActive: () => true,
    startRiddle: () => events.push('start_riddle'),
    closeRiddle: () => { state.activeRiddle = null; events.push('close_riddle'); },
    playBeckonChime: () => events.push('beckon_chime'),
    playJumpNearChime: () => events.push('jump_near'),
    playScurrySound: () => events.push('scurry_sfx'),
    playPiperClip: (id, key) => events.push(`piper:${key}`),
    haptic: () => {},
    addLog: (m) => events.push(`log:${m}`),
    announceSR: (m) => events.push(`sr:${m}`),
    speakSystem: (m, int, keys, q, cb) => { events.push(`speak:${m}`); if (cb) cb(); },
    set_inBeckonSyncTick: (v) => { inSync = v; events.push(`sync:${v}`); },
    tick: () => { assert.equal(inSync, true); events.push('tick'); },
    renderUI: () => {},
    updateSummaryBox: () => {},
    getActiveLevelRules: () => ({ level: 2, calmMode: false, latePolicy: 'grace_then_escape', graceSec: 5 }),
    getSpreadProtocol: () => ({}),
    pickScurryPosition: () => ({ x: 1.8, y: 1.5 }),
    computeTargetTimeLimit: () => 25,
    getRiddlePool: () => [{ key: 'k1' }, { key: 'k2' }],
    relativeAngleDeg: () => 90,
    directionPhrase: () => 'right',
    directionSysKey: () => 'right',
    distancePhrase: (m) => `${m.toFixed(1)} m`,
    distanceSysKey: () => 'dist_near',
    schedulePendingTutorialAction: (name) => { state.tutorialPendingAction = name; return () => events.push('tut_step3'); },
    _flowTutorial: { isTutorialPendingDue: () => false },
    clearTutorialTimer: () => {},
    schedTimeout: (fn) => { fn(); return 1; },
    deliverCarriedToPortal: () => events.push('deliver'),
    announcePortalDirection: () => events.push('portal_dir')
  };

  const ctrl = PlayEncounterMod.createPlayEncounterController(d);

  // formatLureDist
  assert.equal(ctrl.formatLureDist(0.45), '45 cm');
  assert.equal(ctrl.formatLureDist(1.2), '1.2 m');

  // getActiveNavigationDestination
  assert.equal(ctrl.getActiveNavigationDestination().kind, 'creature');
  state.carriedCreatures = [{ id: 'cricket' }];
  assert.equal(ctrl.getActiveNavigationDestination().kind, 'portal');
  state.callHomeActive = true;
  assert.equal(ctrl.getActiveNavigationDestination().kind, 'home');
  state.callHomeActive = false;

  // interactWithNearest in tutorialStep 5 forgiving portal delivery
  state.tutorialStep = 5;
  state.player = { x: 1.8, y: 0, heading: 0 };
  ctrl.interactWithNearest();
  assert.ok(events.includes('deliver'));
  state.carriedCreatures = [];
  state.tutorialStep = 0;
  state.player = { x: 0, y: 0, heading: 0 };

  // beckonNearestCreature pulls target closer inside indoor room
  assert.equal(ctrl.beckonNearestCreature({ fromJump: true }), true);
  assert.ok(state.targets[0].x < 2.5);
  assert.equal(state.targets[0].assisted, true);
  assert.ok(events.includes('beckon_chime'));
  assert.ok(events.includes('sync:true'));
  assert.ok(events.includes('sync:false'));

  // beckonNearestCreature inside capture radius with fromJump plays near chime
  state.lastBeckonAt = 0;
  state.targets[0].x = 0.5;
  assert.equal(ctrl.beckonNearestCreature({ fromJump: true }), true);
  assert.ok(events.includes('jump_near'));

  // interactWithNearest within capture radius opens riddle
  ctrl.interactWithNearest();
  assert.ok(events.includes('start_riddle'));

  // submitRiddleAnswer wrong answer in tutorial keeps target in place
  state.tutorialStep = 1;
  state.activeRiddle = { target: state.targets[0], riddle: { correct: 0 } };
  ctrl.submitRiddleAnswer(1);
  assert.equal(state.targets[0].x, 0.5);
  assert.ok(events.some((e) => e.includes('Retry Pip')));

  // submitRiddleAnswer wrong answer in normal play scurries target and resets streak
  state.tutorialStep = 0;
  state.activeRiddle = { target: state.targets[0], riddle: { correct: 0 } };
  ctrl.submitRiddleAnswer(1);
  assert.equal(state.streak, 0);
  assert.equal(state.targets[0].x, 1.8);
  assert.equal(state.targets[0].riddleIndex, 1);
  assert.ok(events.includes('scurry_sfx'));

  // getTargetRemainingDeadlineSec (25s timeLimit + 5s grace - 0s elapsed = 30s)
  assert.equal(ctrl.getTargetRemainingDeadlineSec(state.targets[0], d.getActiveLevelRules()), 30);
  assert.equal(ctrl.getTargetRemainingDeadlineSec(state.targets[0], { calmMode: true }), null);

  // announceNearest timed hint and tutorial step 2 scheduling
  state.tutorialStep = 0;
  ctrl.announceNearest();
  assert.ok(events.some((e) => e.includes('Timed Pip right')));
  assert.equal(state.roundHints, 1);

  state.tutorialStep = 2;
  ctrl.announceNearest();
  assert.ok(events.includes('tut_step3'));
});

// =========================================================================
// 3. play-portal.js
// =========================================================================

test('play-portal covers guidance, story homecoming, level-up, escort-off, and full portal delivery paths', () => {
  const L = makeLocale();
  const cricket = makeCreature('cricket', 'Pip', '🦗');
  const events = [];
  const portalBanner = makeFakeElement('div');
  const victoryCard = makeFakeElement('div');
  const victoryTitle = makeFakeElement('h2');
  const victoryStats = makeFakeElement('p');
  const victoryRule = makeFakeElement('p');
  const btnPlayAgain = makeFakeElement('button');
  const chkRiddlesEnabled = { checked: false };
  const chkHomePortal = { checked: false };

  function makePortal(stateOverrides = {}, depOverrides = {}) {
    const state = Object.assign({
      mode: 'indoor',
      lang: 'en',
      running: true,
      tutorialStep: 0,
      ageProfile: 'age6to12',
      toneStyle: 'fairytale',
      homePortalOverride: 'on',
      indoorRadiusM: 5,
      indoorCatchRadiusM: 1.0,
      indoorRoom: { halfW: 2.0, halfL: 2.0 },
      score: 0,
      level: 1,
      starTokens: 0,
      difficulty: 'easy',
      roundStartedAt: 1000,
      roundHints: 0,
      roundAttempts: 0,
      roundEscapes: 0,
      catchesTotal: 1,
      walkGoalCount: 2,
      walkGoalProgress: 0,
      portalDeliveredTotal: 0,
      portalAnnouncedNear: true,
      portalBeaconHoldUntil: 5000,
      parkCenter: { x: 0, y: 0 },
      player: { x: 0, y: 0, heading: 0 },
      carriedCreatures: [{ id: 'cricket' }],
      pendingRespawns: [],
      targets: [],
      deferredPortalRespawn: null,
      introHunt: { active: false, audioVerified: true },
      om: { walkedSinceCatch: 4 },
      hintsSinceLastCatch: 1
    }, stateOverrides);

    let storyUnlocked = ['ch1'];
    const d = Object.assign({
      state,
      CREATURES: [cricket],
      StoryBank: { scenes: { ch1: { titles: { en: 'I — Dawn Meadow' } }, ch2d1: { titles: { en: 'II — Pine Song' } } } },
      portalBanner,
      victoryCard,
      victoryTitle,
      victoryStats,
      victoryRule,
      btnPlayAgain,
      chkRiddlesEnabled,
      chkHomePortal,
      chkSrMode: { checked: false },
      t: () => L,
      nowPerf: () => 10000,
      nowEpoch: () => 10000,
      isIndoorRoomActive: () => true,
      isBrowsingMenus: () => false,
      isAudioRecoveryBlocking: () => false,
      isPositionConfirmationRequired: () => false,
      isAudioContextUnavailable: () => false,
      isGpsReady: () => true,
      isFocusInside: () => true,
      restorePlayFocus: () => events.push('restore_focus'),
      get_audioCtx: () => ({ state: 'running' }),
      _audioDirector: { getAudioResumePromise: () => null },
      get_indoorPdr: () => ({ clearPendingMotion: () => events.push('pdr_clear') }),
      get_devSim: () => ({}),
      showAudioRecoveryBanner: () => events.push('recovery_banner'),
      hasNativeSpeechVoice: () => false,
      playPiperClip: (cat, key, msg, onDone) => { events.push(`piper:${cat}:${key}`); if (onDone) onDone(); },
      playCharacterReaction: (id, phase) => { events.push(`react:${id}:${phase}`); },
      playFairytalePortalOpenFanfare: () => events.push('portal_fanfare'),
      playLevelUpFanfare: () => events.push('lvl_fanfare'),
      haptic: () => {},
      announceSR: (m) => events.push(`sr:${m}`),
      speakSystem: (m, int, keys, q, cb) => { events.push(`speak:${m}`); if (cb) cb(); },
      addLog: () => {},
      recordPortalDelivery: (n) => events.push(`record:${n}`),
      storage: {
        loadStoryProgress: () => ({ unlockedChapters: [] }),
        recordStoryHomecoming: () => ({ unlockedChapters: storyUnlocked })
      },
      saveScoreRecord: () => {},
      savePrefs: () => {},
      loadScoreRecord: () => ({ bestScore: 200, bestLevel: 2 }),
      getActiveLevelRules: () => ({ level: state.level, maxActive: 2 }),
      getLevelForScore: (sc) => (sc >= 100 ? 2 : 1),
      activePlayRadiusM: () => 5.0,
      setLabelWithIcon: (el, txt) => { el.textContent = txt; },
      syncModalIsolation: () => {},
      schedTimeout: (fn) => { fn(); return 42; },
      clearSchedTimeout: () => {},
      renderLevelRules: () => {},
      renderCollection: () => {},
      updateSummaryBox: () => {},
      renderUI: () => {},
      updateMediaMetadata: () => {},
      showIntroNextActionCard: (name) => events.push(`intro_card:${name}`),
      spawnParkTargets: () => events.push('spawn_wave'),
      scheduleRespawn: () => events.push('sched_respawn'),
      schedulePendingTutorialAction: () => () => events.push('tut_finish'),
      getTutorialDoneText: () => 'Done!',
      relativeAngleDeg: () => 0,
      directionPhrase: () => 'ahead',
      directionSysKey: () => 'ahead',
      distancePhrase: (m) => `${Math.round(m)}m`,
      distanceSysKey: () => 'far'
    }, depOverrides);

    return { ctrl: PlayPortalMod.createPlayPortalController(d), state, d };
  }

  // Carry guidance branches
  const g = makePortal();
  g.ctrl.syncHomePortalCheckbox();
  assert.equal(chkHomePortal.checked, true);
  assert.equal(g.ctrl.buildPortalCarryGuidance('Pip'), 'At home Pip');
  g.state.player = { x: 0, y: 4, heading: 0 };
  assert.ok(g.ctrl.buildPortalCarryGuidance('Pip').startsWith('Ahead'));
  g.d.relativeAngleDeg = () => 180;
  assert.ok(g.ctrl.buildPortalCarryGuidance('Pip').startsWith('Behind'));
  g.d.relativeAngleDeg = () => 90;
  assert.ok(g.ctrl.buildPortalCarryGuidance('Pip').startsWith('Dir'));

  // Story homecoming unlock & dedup
  const h1 = g.ctrl.recordAndAnnounceStoryHomecoming(['cricket']);
  assert.ok(h1.unlockText.includes('Dawn Meadow'));
  const h2 = g.ctrl.recordAndAnnounceStoryHomecoming(['cricket']);
  assert.equal(h2.unlockText, '');

  // Explorer fallback when no native voice
  g.state.toneStyle = 'explorer';
  g.ctrl.playPortalVoice('near', 'fairytale', 'explorer');
  assert.ok(events.includes('piper:portal:near'));

  // announcePortalDirection (near & far)
  g.state.player = { x: 0, y: 0, heading: 0 };
  g.ctrl.announcePortalDirection();
  g.state.player = { x: 0, y: 5, heading: 0 };
  g.ctrl.announcePortalDirection();
  g.state.toneStyle = 'fairytale';
  g.ctrl.announcePortalDirection();
  assert.ok(events.some((e) => e.includes('Exp portal')));
  assert.ok(events.some((e) => e.includes('Portal ahead')));

  // Delivery blocked when audio unavailable triggers recovery banner
  const blocked = makePortal({}, {
    isAudioContextUnavailable: () => true,
    get_audioCtx: () => ({ state: 'interrupted' })
  });
  assert.equal(blocked.ctrl.deliverCarriedToPortal(), false);
  assert.ok(events.includes('recovery_banner'));

  // Tutorial step 5 delivery
  const tut = makePortal({ tutorialStep: 5 });
  assert.equal(tut.ctrl.deliverCarriedToPortal(), true);
  assert.ok(events.includes('pdr_clear'));
  assert.ok(events.includes('restore_focus'));
  assert.ok(events.includes('tut_finish'));

  // Under-6 crown delivery
  const u6 = makePortal({ ageProfile: 'under6', starTokens: 2, level: 1, deferredPortalRespawn: { avoidArchId: 'cricket', delaySec: 1 } });
  assert.equal(u6.ctrl.deliverCarriedToPortal(), true);
  assert.equal(u6.state.starTokens, 3);
  assert.equal(u6.state.level, 2);
  assert.ok(events.includes('lvl_fanfare'));
  assert.ok(events.includes('sched_respawn'));

  // Standard delivery triggering level-up + unlocking riddles
  const std = makePortal({ score: 80, level: 1 });
  assert.equal(std.ctrl.deliverCarriedToPortal(), true);
  assert.equal(std.state.score, 130);
  assert.equal(std.state.level, 2);
  assert.equal(chkRiddlesEnabled.checked, true);

  // Intro hunt delivery
  const intro = makePortal({ introHunt: { active: true, audioVerified: true } });
  assert.equal(intro.ctrl.deliverCarriedToPortal(), true);
  assert.equal(intro.state.introHunt.completed, true);
  assert.ok(events.includes('intro_card:Pip'));

  // Complete pending escorts without return (GPS walk goal completion)
  const off = makePortal({ mode: 'gps', walkGoalCount: 2, walkGoalProgress: 1, carriedCreatures: [{ id: 'cricket' }] });
  assert.equal(off.ctrl.completePendingEscortsWithoutReturn({ announce: true }), 1);
  assert.equal(off.state.portalDeliveredTotal, 1);
  assert.equal(off.state.walkGoalProgress, 0);
});

// =========================================================================
// 4. play-riddle.js (including tracked listener disposal)
// =========================================================================

test('play-riddle tracks choice button listeners symmetrically across restart, closeRiddle, reset, and dispose', () => {
  const L = makeLocale();
  const cricket = makeCreature('cricket', 'Pip', '🦗');
  const fox = makeCreature('fox', 'Vix', '🦊');
  const riddleCard = makeFakeElement('div');
  const riddleTitle = makeFakeElement('h2');
  const riddleQuestion = makeFakeElement('p');
  const riddleChoices = makeFakeElement('div');
  const victoryCard = makeFakeElement('div');
  const tutorialCard = makeFakeElement('div');
  const tutorialTitle = makeFakeElement('h2');

  const submitted = [];
  const origDocument = global.document;
  global.document = { createElement: (tag) => makeFakeElement(tag) };

  try {
    const state = {
      lang: 'en',
      running: true,
      tutorialStep: 0,
      ageProfile: 'age6to12',
      catchesTotal: 0,
      movementChallengesEnabled: true,
      mode: 'indoor',
      levelBannerOpen: true,
      levelVoiceTimerId: 99,
      riddleAudioTimerId: null,
      usedRiddleKeys: {},
      usedMovementIds: {},
      activeRiddle: null
    };

    const d = {
      state,
      CREATURES: [cricket, fox],
      MOVEMENT_CHALLENGES: [
        { id: 'mv1', tier: 'easy', calmSafe: true },
        { id: 'mv2', tier: 'medium', calmSafe: true },
        { id: 'mv3', tier: 'hard', calmSafe: false }
      ],
      EMBEDDED_AUDIO: { tts: {} },
      riddleCard,
      riddleTitle,
      riddleQuestion,
      riddleChoices,
      victoryCard,
      tutorialCard,
      tutorialTitle,
      chkSrMode: { checked: false },
      chkSpeech: { checked: false },
      chkCalmMode: { checked: false },
      t: () => L,
      rand: () => 0.1,
      nowPerf: () => 1000,
      clearSchedTimeout: () => {},
      schedTimeout: () => 1,
      getActiveLevelRules: () => ({ riddleTier: 'easy' }),
      getCreatureSfxBuffer: () => null,
      getCreatureSfxId: (arch) => arch.id,
      loadExternalAudioBundle: () => {},
      saveUsedRiddleKeys: () => {},
      saveUsedMovementIds: () => {},
      setLabelWithIcon: (el, txt) => { el.textContent = txt; },
      syncModalIsolation: () => {},
      announceSR: () => {},
      updateMediaMetadata: () => {},
      stopAllVoice: () => {},
      voice: { getSeqId: () => 1, setSynthSpeakUntil: () => {} },
      playPiperClip: (id, key, q, onDone) => { if (onDone) onDone(); },
      playSysClipQueue: (keys, onDone) => { if (onDone) onDone(); },
      submitRiddleAnswer: (idx) => submitted.push(idx),
      isFocusInside: () => true,
      focusSafely: (el) => el.focus(),
      restorePlayFocus: () => {},
      isRiddlesActive: () => true
    };

    const ctrl = PlayRiddleMod.createPlayRiddleController(d);
    const target = { arch: cricket, riddleIndex: 0 };

    // Start riddle attaches 2 tracked listeners
    ctrl.startRiddle(target);
    assert.equal(victoryCard.classList.contains('hidden'), true);
    assert.equal(state.levelBannerOpen, false);
    const firstButtons = riddleChoices.querySelectorAll('button');
    assert.equal(firstButtons.length, 2);
    assert.equal(firstButtons.reduce((n, b) => n + b.activeListenerCount('click'), 0), 2);
    assert.equal(ctrl._choiceListeners.size(), 2);

    // Click invokes submitRiddleAnswer
    firstButtons[1].click();
    assert.deepEqual(submitted, [1]);

    // Restarting startRiddle detaches old button listeners before creating new ones
    ctrl.startRiddle(target);
    assert.equal(firstButtons.reduce((n, b) => n + b.activeListenerCount('click'), 0), 0);
    const secondButtons = riddleChoices.querySelectorAll('button');
    assert.equal(secondButtons.reduce((n, b) => n + b.activeListenerCount('click'), 0), 2);

    // highlightRiddleChoice wraps negatively & positively
    ctrl.highlightRiddleChoice(-1, true);
    assert.equal(state.activeRiddle.selectedIdx, 1);
    assert.equal(secondButtons[1].getAttribute('aria-pressed'), 'true');

    // refreshActiveRiddleLocale updates text in Icelandic
    state.lang = 'is';
    ctrl.refreshActiveRiddleLocale();
    assert.ok(riddleQuestion.textContent.includes('is easy'));
    state.lang = 'en';

    // closeRiddle detaches all choice listeners symmetrically
    ctrl.closeRiddle();
    assert.equal(state.activeRiddle, null);
    assert.equal(secondButtons.reduce((n, b) => n + b.activeListenerCount('click'), 0), 0);
    assert.equal(ctrl._choiceListeners.size(), 0);

    // Reset & dispose are symmetric and idempotent
    ctrl.startRiddle(target);
    const thirdButtons = riddleChoices.querySelectorAll('button');
    assert.equal(thirdButtons.reduce((n, b) => n + b.activeListenerCount('click'), 0), 2);
    ctrl.reset();
    assert.equal(thirdButtons.reduce((n, b) => n + b.activeListenerCount('click'), 0), 0);
    ctrl.dispose();
    ctrl.dispose();
    assert.equal(ctrl._choiceListeners.size(), 0);

    // Movement challenge helpers
    assert.equal(ctrl.getMovementTierForProfile(), 'medium');
    assert.equal(ctrl.getMovementMaxHintsForProfile(), 1);
    assert.equal(ctrl.isMovementChallengesActive(), true);
    state.catchesTotal = 2;
    assert.equal(ctrl.shouldTriggerMovementChallenge({ _mvDone: false }), true);
    assert.equal(ctrl.pickNextMovementChallenge('mv3').id, 'mv3');
    d.chkCalmMode.checked = true;
    const picked = ctrl.pickNextMovementChallenge();
    assert.equal(picked.calmSafe, true);

    // buildSoundMatchRiddle & pickNextRiddle wraparound exclusion
    const sm = ctrl.buildSoundMatchRiddle(target);
    assert.equal(sm.isSoundMatch, true);
    assert.equal(sm.choiceIds[sm.correct], sm.soundCreatureId);

    state.usedRiddleKeys = {};
    const r1 = ctrl.pickNextRiddle(target);
    const r2 = ctrl.pickNextRiddle(target);
    const r3 = ctrl.pickNextRiddle(target);
    const r4 = ctrl.pickNextRiddle(target);
    assert.ok(r1 && r2 && r3 && r4);
    assert.notEqual(r4.key, r3.key);

    // speakRiddleChoices (SR mode and sound-match clip queue)
    const srMsgs = [];
    const clipQueues = [];
    d.announceSR = (m) => srMsgs.push(m);
    d.playSysClipQueue = (keys, onDone) => { clipQueues.push(keys); if (onDone) onDone(); };
    state.activeRiddle = { target, riddle: sm, selectedIdx: 0 };
    d.chkSrMode.checked = true;
    ctrl.speakRiddleChoices(sm);
    assert.ok(srMsgs.length >= 1);

    d.chkSrMode.checked = false;
    d.chkSpeech.checked = true;
    d.get_audioCtx = () => ({ state: 'running' });
    d.get_voiceBus = () => ({});
    d.EMBEDDED_AUDIO.tts = { 'en|sys|sound_match': 'stub' };
    sm.choiceIds.forEach((cid, i) => {
      d.EMBEDDED_AUDIO.tts[`en|sys|num_${i + 1}`] = 'stub';
      d.EMBEDDED_AUDIO.tts[`en|sys|name_${cid}`] = 'stub';
    });
    ctrl.speakRiddleChoices(sm);
    assert.equal(clipQueues.length, 1);

    // playActiveRiddleAudio (sound-match with buffer + SR normal riddle)
    let startedBuf = 0;
    d.get_audioCtx = () => ({
      createBufferSource: () => ({ connect: () => ({ connect: () => {} }), start: () => { startedBuf++; }, buffer: null }),
      createGain: () => ({ gain: { value: 1 }, connect: () => ({ connect: () => {} }) })
    });
    d.get_sfxBus = () => ({});
    d.get_voiceBus = () => ({});
    d.getCreatureSfxNormGain = () => 1.0;
    d.getCreatureSfxBuffer = () => ({ duration: 1.0 });
    d.EMBEDDED_AUDIO.tts = { 'en|sys|sound_match': 'stub' };
    d.schedTimeout = (fn) => { fn(); return 7; };
    ctrl.playActiveRiddleAudio();
    assert.equal(startedBuf, 1);

    let srPiperPlayed = 0;
    d.playPiperClip = (id, key, q, onDone) => { srPiperPlayed++; if (onDone) onDone(); };
    state.activeRiddle = { target, riddle: r1, selectedIdx: 0 };
    d.chkSrMode.checked = true;
    ctrl.playActiveRiddleAudio();
    assert.equal(srPiperPlayed, 1);
  } finally {
    global.document = origDocument;
  }
});

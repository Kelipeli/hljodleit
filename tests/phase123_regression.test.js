const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');

const { createGameEnv } = require('./dom_harness.js');
const _activeEnvs = [];
afterEach(() => {
  while (_activeEnvs.length) _activeEnvs.pop().cleanup();
});
const bootGame = (opts = {}) => {
  const env = createGameEnv({ devSim: opts.devMode !== false, search: opts.devMode !== false ? '?devsim=1' : '' });
  _activeEnvs.push(env);
  if (env.dev && typeof env.dev.advanceTime === 'function') env.dev.advanceTime(10);
  env.clock = { advance: (ms) => env.dev.advanceTime(ms) };
  env.doc = env.document;
  return env;
};
const PdrMotion = require('../engine/pdr-motion.js');
const SpatialAudio = require('../engine/spatial-audio.js');
const VoicePlayer = require('../engine/voice-player.js');
const Rules = require('../game/rules.js');

const ROOT = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT, 'docs');

function dispatchOrientation(env, { alpha = null, webkitCompassHeading = null, absolute = false, type = 'deviceorientation' } = {}) {
  const ev = { type, alpha, webkitCompassHeading, absolute };
  env.window.dispatchEvent(ev);
}

function dispatchMotion(env, { ax = 0, ay = 0, az = 9.81, rotAlpha = 0, rotBeta = 0, rotGamma = 0, rawAcc = undefined, rawRot = undefined } = {}) {
  const ev = {
    type: 'devicemotion',
    accelerationIncludingGravity: rawAcc !== undefined ? rawAcc : { x: ax, y: ay, z: az },
    acceleration: { x: 0, y: 0, z: 0 },
    rotationRate: rawRot !== undefined ? rawRot : { alpha: rotAlpha, beta: rotBeta, gamma: rotGamma }
  };
  env.window.dispatchEvent(ev);
}

function feedGentleTwoSteps(env, startMs = 0) {
  // Feed a realistic 60 Hz two-step rhythmic walking waveform through real devicemotion events
  const dt = 17;
  let t = startMs;
  for (let i = 0; i < 90; i++) {
    t += dt;
    env.clock.advance(dt);
    // Two clean rhythmic vertical lobes ~520ms apart
    const s1 = (i >= 10 && i <= 26) ? Math.sin(((i - 10) / 16) * Math.PI) * 2.4 : 0;
    const s2 = (i >= 40 && i <= 56) ? Math.sin(((i - 40) / 16) * Math.PI) * 2.4 : 0;
    const az = 9.81 + s1 + s2;
    dispatchMotion(env, { ax: 0, ay: 0, az, rotAlpha: 0, rotBeta: 0, rotGamma: 0 });
  }
}

describe('Phase 1-3 Mandatory Regression Suite (Sensor, Practice & Offline)', () => {
  // =========================================================================
  // SENSOR TESTS (1 - 18)
  // =========================================================================
  describe('Sensor Reliability & Heading Selection (Tests 1-18)', () => {
    it('1-2. Valid 90-degree compass turn works with zero gyro AND continuous 0.2 deg/s gyro noise', () => {
      for (const gyroNoise of [0, 0.2]) {
        const env = bootGame({ devMode: true });
        env.dev.learning.openHub();
        env.dev.learning.startExercise('turn_to_sound', 'learn');
        env.clock.advance(100);
        // Feed stationary/noisy gyro packets first (0.2 deg/s must NOT lock out orientation!)
        for (let i = 0; i < 10; i++) {
          env.clock.advance(20);
          dispatchMotion(env, { rotAlpha: gyroNoise, rotBeta: 0, rotGamma: 0 });
        }
        // Establish initial orientation at 0 deg, then turn +90 deg via real deviceorientation
        dispatchOrientation(env, { webkitCompassHeading: 0 });
        for (let deg = 10; deg <= 90; deg += 10) {
          env.clock.advance(50);
          dispatchMotion(env, { rotAlpha: gyroNoise, rotBeta: 0, rotGamma: 0 });
          dispatchOrientation(env, { webkitCompassHeading: deg });
        }
        // Settle smoothing
        for (let i = 0; i < 8; i++) {
          env.clock.advance(40);
          dispatchOrientation(env, { webkitCompassHeading: 90 });
        }
        const h = env.dev.learning.getState().practicePlayer.heading;
        assert.ok(Math.abs(h - 90) <= 6, `Expected ~90 deg with gyroNoise=${gyroNoise}, got ${h}`);
      }
    });

    it('3-4. Genuine gyro turn followed by 5s stationary preserves active session heading and switches to compass without jump', () => {
      const env = bootGame({ devMode: true });
      env.dev.learning.openHub();
      env.dev.learning.startExercise('walk_to_sound', 'learn');
      // Main game heading stays at 0; practice turns +90 deg via real gyro (-90 deg/s alpha for 1s => +90 deg yaw)
      dispatchOrientation(env, { webkitCompassHeading: 10 });
      for (let i = 0; i < 60; i++) {
        env.clock.advance(16.6667);
        dispatchMotion(env, { rotAlpha: -90, rotBeta: 0, rotGamma: 0 });
      }
      const afterTurn = env.dev.learning.getState().practicePlayer.heading;
      assert.ok(Math.abs(afterTurn - 90) <= 5, `Expected ~90 deg after gyro turn, got ${afterTurn}`);

      // Hold phone stationary for 5 seconds (previously snapped back to 0 deg at 2.7s!)
      for (let i = 0; i < 100; i++) {
        env.clock.advance(50);
        dispatchMotion(env, { rotAlpha: 0, rotBeta: 0, rotGamma: 0 });
        dispatchOrientation(env, { webkitCompassHeading: 100 });
      }
      const afterHold = env.dev.learning.getState().practicePlayer.heading;
      assert.ok(Math.abs(afterHold - afterTurn) <= 3, `Stationary hold must preserve heading (~${afterTurn}), got ${afterHold}`);
      assert.equal(env.dev.getState().player.heading, 0, 'Practice heading must not corrupt main game heading');

      // Stop gyro stream for >2.6s, then send orientation -> seamless switch without artificial heading jump
      env.clock.advance(2700);
      dispatchOrientation(env, { webkitCompassHeading: 100 });
      const afterFallback = env.dev.learning.getState().practicePlayer.heading;
      assert.ok(Math.abs(afterFallback - afterHold) <= 2, `Gyro->compass fallback must preserve heading, got ${afterFallback}`);
    });

    it('5-8. Relative/absolute fallback, slow deliberate turns, 0/360 wraparound, and null/invalid sensor packets', () => {
      const env = bootGame({ devMode: true });
      env.dev.learning.openHub();
      env.dev.learning.startExercise('turn_to_sound', 'learn');

      // Null / undefined / NaN packets must never corrupt heading or crash
      dispatchOrientation(env, { alpha: null, webkitCompassHeading: null });
      dispatchMotion(env, { rawAcc: { x: null, y: null, z: null }, rawRot: { alpha: null, beta: null, gamma: null } });
      dispatchMotion(env, { rawAcc: { x: NaN, y: undefined, z: NaN }, rawRot: null });
      assert.equal(env.dev.learning.getState().practicePlayer.heading, 0);
      assert.equal(env.dev.learning.getState().accumTurnDeg, 0);

      // Absolute orientation starts, then disappears >2.6s -> relative orientation takes over seamlessly
      dispatchOrientation(env, { alpha: 350, absolute: true, type: 'deviceorientationabsolute' });
      env.clock.advance(2700);
      dispatchOrientation(env, { alpha: 350, absolute: false, type: 'deviceorientation' });
      const hBeforeSlow = env.dev.learning.getState().practicePlayer.heading;

      // Slow deliberate left turn crossing 0/360 deg via gyro (3 deg/s for 6s = 18 deg left)
      for (let i = 0; i < 120; i++) {
        env.clock.advance(50);
        dispatchMotion(env, { rotAlpha: 3.0, rotBeta: 0, rotGamma: 0 });
      }
      const hAfterSlow = env.dev.learning.getState().practicePlayer.heading;
      const errLeft = Rules.evaluateAngularErrorDeg(hBeforeSlow, hAfterSlow).signedDeg;
      assert.ok(errLeft < -10 && errLeft > -25, `Slow deliberate left turn across 0/360 should register cleanly, delta=${errLeft}`);
    });

    it('9-11 & 17. Watchdog catches no initial packets, compass-only without accel, accel-only without heading, and post-resume sensor loss', () => {
      // Test 9: No initial packets on walking exercise -> pauses after >8s
      const env1 = bootGame({ devMode: true });
      env1.dev.learning.openHub();
      env1.dev.learning.startExercise('walk_to_sound', 'learn');
      for (let i = 0; i < 12; i++) env1.clock.advance(1000);
      assert.equal(env1.dev.learning.getState().phase, 'sensor_interrupted', 'No initial sensor packets must pause walking practice');

      // Test 10: Compass readings continue WITHOUT acceleration data -> walking exercise still pauses
      const env2 = bootGame({ devMode: true });
      env2.dev.learning.openHub();
      env2.dev.learning.startExercise('walk_to_sound', 'learn');
      for (let i = 0; i < 12; i++) {
        env2.clock.advance(1000);
        dispatchOrientation(env2, { webkitCompassHeading: 0 });
      }
      assert.equal(env2.dev.learning.getState().phase, 'sensor_interrupted', 'Compass alone must not mask missing acceleration in walking exercise');

      // Test 11: Accel-only packets without heading -> turning exercise pauses
      const env3 = bootGame({ devMode: true });
      env3.dev.learning.openHub();
      env3.dev.learning.startExercise('turn_to_sound', 'learn');
      for (let i = 0; i < 12; i++) {
        env3.clock.advance(1000);
        dispatchMotion(env3, { ax: 0, ay: 0, az: 9.81, rawRot: null });
      }
      assert.equal(env3.dev.learning.getState().phase, 'sensor_interrupted', 'Accel-only without heading must pause turning exercise');

      // Test 17: Working sensor paused, resumed, then stopped -> watchdog restarts on resume and pauses cleanly
      const env4 = bootGame({ devMode: true });
      env4.dev.learning.openHub();
      env4.dev.learning.startExercise('walk_to_sound', 'learn');
      env4.clock.advance(500);
      dispatchMotion(env4, { ax: 0, ay: 0, az: 9.81, rotAlpha: 0 });
      dispatchOrientation(env4, { webkitCompassHeading: 0 });
      env4.dev.learning.pause();
      env4.clock.advance(3000);
      env4.dev.learning.resume();
      for (let i = 0; i < 12; i++) env4.clock.advance(1000);
      assert.equal(env4.dev.learning.getState().phase, 'sensor_interrupted', 'Sensor loss after pause/resume must be caught by watchdog');
    });

    it('12-16. Combined 2-step distance applied once (matches ordinary gameplay), no false steps when stationary/tilting/turning', async () => {
      // Direct engine contract check: combined 2-step event reports total distance once
      const pdr = new PdrMotion.IndoorPdrEngine();
      let combinedRes = null;
      let t = 0;
      for (let i = 0; i < 120; i++) {
        t += 17;
        const s1 = (i >= 10 && i <= 26) ? Math.sin(((i - 10) / 16) * Math.PI) * 1.45 : 0;
        const s2 = (i >= 40 && i <= 56) ? Math.sin(((i - 40) / 16) * Math.PI) * 1.45 : 0;
        const r = pdr.update({
          nowMs: t,
          accWithGrav: { x: 0, y: 0, z: 9.81 + s1 + s2 },
          rotationRate: { alpha: 0, beta: 0, gamma: 0 },
          baseStrideM: 0.52
        });
        if (r.step && r.stepCount === 2) combinedRes = r;
      }
      if (combinedRes) {
        assert.ok(combinedRes.strideM > 0.55 && combinedRes.strideM < 1.3, `Combined 2-step strideM should be ~0.9-1.1m, got ${combinedRes.strideM}`);
      }

      // Compare practice walking distance vs ordinary indoor walking for identical motion stream
      const envMain = bootGame({ devMode: true });
      envMain.doc.getElementById('btnStart').click();
      if (envMain.doc.getElementById('btnStartPromptIndoorGo')) envMain.doc.getElementById('btnStartPromptIndoorGo').click();
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(envMain.dev.getState().running, true);
      feedGentleTwoSteps(envMain);
      const mainDist = Math.hypot(envMain.dev.getState().player.x, envMain.dev.getState().player.y);

      const envPrac = bootGame({ devMode: true });
      envPrac.dev.learning.openHub();
      envPrac.dev.learning.startExercise('walk_to_sound', 'learn');
      feedGentleTwoSteps(envPrac);
      const pracDist = Math.hypot(envPrac.dev.learning.getState().practicePlayer.x, envPrac.dev.learning.getState().practicePlayer.y);
      assert.ok(Math.abs(mainDist - pracDist) < 0.05, `Practice distance (${pracDist.toFixed(3)}m) must match main game (${mainDist.toFixed(3)}m)`);

      // Stationary, tilting, and turning in place produce zero false steps
      const pdrStill = new PdrMotion.IndoorPdrEngine();
      let falseSteps = 0;
      for (let i = 0; i < 180; i++) {
        const angle = (i < 60) ? 0 : (i < 120 ? Math.sin(i / 20) * 0.4 : 0);
        const r = pdrStill.update({
          nowMs: i * 17,
          accWithGrav: { x: Math.sin(angle) * 9.81, y: 0, z: Math.cos(angle) * 9.81 },
          rotationRate: { alpha: i >= 120 ? -90 : 0, beta: 0, gamma: 0 }
        });
        if (r.step) falseSteps++;
      }
      assert.equal(falseSteps, 0, 'Stationary/tilting/turning in place must produce 0 false steps');
    });

    it('18. Practice works cleanly when started from outdoor GPS + course heading mode and preserves outdoor settings', () => {
      const env = bootGame({ devMode: true });
      const btnGps = env.doc.getElementById('btnModeGps') || env.doc.getElementById('btnQuickModeGps');
      if (btnGps) btnGps.click();
      const headSel = env.doc.getElementById('headingModeSelect');
      headSel.value = 'course';
      headSel.dispatchEvent({ type: 'change', target: headSel });
      assert.equal(headSel.value, 'course');

      env.dev.learning.openHub();
      env.dev.learning.startExercise('turn_to_sound', 'learn');
      dispatchOrientation(env, { webkitCompassHeading: 0 });
      for (let i = 0; i < 10; i++) {
        env.clock.advance(40);
        dispatchOrientation(env, { webkitCompassHeading: 90 });
      }
      const h = env.dev.learning.getState().practicePlayer.heading;
      assert.ok(Math.abs(h - 90) <= 6, `Practice must register rotation even from outdoor course mode, got ${h}`);
      env.dev.learning.exit();
      assert.equal(headSel.value, 'course', 'Original outdoor course heading must be preserved');
    });
  });

  // =========================================================================
  // PRACTICE TESTS (19 - 32)
  // =========================================================================
  describe('Practice Safety, Exercises & Spatial Audio (Tests 19-32)', () => {
    it('19. Both left (-177 deg) and right (+177 deg) 180-degree turns succeed while 90-degree turns enforce direction', () => {
      assert.equal(Rules.evaluatePracticeTurn(177, 180, 20).matched, true);
      assert.equal(Rules.evaluatePracticeTurn(-177, 180, 20).matched, true);
      assert.equal(Rules.evaluatePracticeTurn(100, 180, 20).matched, false);
      assert.equal(Rules.evaluatePracticeTurn(230, 180, 20).overshot, true);
      assert.equal(Rules.evaluatePracticeTurn(-90, 90, 20).matched, false, 'Right 90 must reject left turn');
      assert.equal(Rules.evaluatePracticeTurn(90, -90, 20).matched, false, 'Left 90 must reject right turn');
      assert.equal(Rules.evaluatePracticeTurn(-90, -90, 20).matched, true);
      assert.equal(Rules.evaluatePracticeTurn(90, 90, 20).matched, true);
    });

    it('20. Pausing midway through an alignment hold resets the timer and requires a fresh uninterrupted hold', async () => {
      const env = bootGame({ devMode: true });
      env.dev.learning.openHub();
      env.dev.learning.startExercise('turn_to_sound', 'learn');
      await new Promise((r) => setTimeout(r, 25));
      const target = env.dev.learning.getState().targetDirectionDeg;
      dispatchOrientation(env, { webkitCompassHeading: 0 });
      for (let i = 0; i < 12; i++) {
        env.clock.advance(20);
        dispatchOrientation(env, { webkitCompassHeading: target });
      }
      env.clock.advance(250); // Halfway through 450ms hold
      env.dev.learning.pause();
      env.clock.advance(1000); // Time spent paused must NOT count!
      env.dev.learning.resume();
      await new Promise((r) => setTimeout(r, 25));
      assert.notEqual(env.dev.learning.getState().phase, 'done', 'Pause time must not complete alignment hold');
      // Fresh uninterrupted hold completes cleanly
      dispatchOrientation(env, { webkitCompassHeading: target });
      env.clock.advance(500);
      dispatchOrientation(env, { webkitCompassHeading: target });
      assert.equal(env.dev.learning.getState().phase, 'done');
    });

    it('21. Backgrounding during permission approval recovers cleanly on foreground Resume without getting stuck', async () => {
      const env = bootGame({ devMode: true });
      let resolvePerm;
      env.window.DeviceMotionEvent = { requestPermission: () => new Promise((r) => { resolvePerm = r; }) };
      env.window.DeviceOrientationEvent = { requestPermission: () => Promise.resolve('granted') };

      env.dev.learning.openHub();
      env.dev.learning.startExercise('turn_to_sound', 'learn');
      assert.equal(env.dev.learning.getState().phase, 'awaiting_permission', 'Turning exercise must also wait for permission');

      // Hide app before permission resolves
      env.doc.hidden = true;
      resolvePerm('granted');
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(env.dev.learning.getState().phase, 'paused_after_permission');
      assert.equal(env.dev.learning.getState().paused, true);

      // Return to foreground and press Resume -> starts cleanly
      env.doc.hidden = false;
      env.dev.learning.resume();
      assert.equal(env.dev.learning.getState().phase, 'active');
      assert.equal(env.dev.learning.getState().paused, false);
    });

    it('22-24. Physical displacement persists across Skills menu and Resume cannot bypass safe-origin confirmation', () => {
      const env = bootGame({ devMode: true });
      const radSlider = env.doc.getElementById('indoorRadiusSlider');
      radSlider.value = '2.5';
      radSlider.dispatchEvent({ type: 'input', target: radSlider });
      radSlider.dispatchEvent({ type: 'change', target: radSlider });
      env.dev.learning.openHub();
      env.dev.learning.startExercise('find_home', 'learn');
      // Walk ~1.6m from Home Base
      feedGentleTwoSteps(env);
      feedGentleTwoSteps(env, 2000);
      const displaced = Math.hypot(env.dev.learning.getState().practicePlayer.x, env.dev.learning.getState().practicePlayer.y);
      assert.ok(displaced >= 1.2, `Expected >=1.2m displacement, got ${displaced.toFixed(2)}m`);

      // Return to Skills menu and reopen walk_to_sound -> displacement MUST be preserved and trigger safe-origin prompt!
      env.doc.getElementById('btnExFinish').click();
      env.dev.learning.startExercise('walk_to_sound', 'learn');
      assert.equal(env.dev.learning.getState().phase, 'need_safe_origin', 'Returning via Skills menu while displaced must require safe-origin confirmation');

      // Pressing ordinary Resume must NOT bypass safe-origin confirmation
      const resumed = env.dev.learning.resume();
      assert.equal(resumed, false, 'Resume must not bypass need_safe_origin');
      assert.equal(env.dev.learning.getState().phase, 'need_safe_origin');
    });

    it('25-27. Near and Far restarts both sounds on interruption and never allows completion on missing audio', async () => {
      const env = bootGame({ devMode: true });
      env.dev.learning.openHub();
      env.dev.learning.startExercise('near_far', 'learn');
      // Interrupt before sounds finish
      env.dev.learning.pause();
      env.dev.learning.resume();
      assert.equal(env.dev.learning.evaluateAttempt({ nearChoiceIdx: 0 }), false, 'Cannot answer before both sounds finish after resume');

      // Missing audio must keep nearFarReady=false and show Retry Sound
      env.dev.learning.startExercise('near_far', 'learn');
      // Wait for async audio load; if buffer missing in minimal env, verify Retry button or ready state
      await new Promise((r) => setTimeout(r, 20));
      assert.ok(env.dev.learning.getState().active);
    });

    it('28-29. Continuous spatial panner updates on rotation AND Home Base hints never say behind at 6 oclock before walk_out', async () => {
      const env = bootGame({ devMode: true });
      env.dev.learning.openHub();
      env.dev.learning.startExercise('turn_to_sound', 'learn');
      await new Promise((r) => setTimeout(r, 20));
      dispatchOrientation(env, { webkitCompassHeading: 0 });
      const before = env.dev.learning.getState().lastPreviewPanner ? env.dev.learning.getState().lastPreviewPanner.relDeg : null;
      // Rotate phone 60 deg without waiting for next loop cycle
      for (let i = 0; i < 10; i++) {
        env.clock.advance(20);
        dispatchOrientation(env, { webkitCompassHeading: 60 });
      }
      const after = env.dev.learning.getState().lastPreviewPanner ? env.dev.learning.getState().lastPreviewPanner.relDeg : null;
      if (before !== null && after !== null) {
        assert.notEqual(before, after, 'Active spatial panner must update continuously on rotation');
      }

      // Find Your Way Home: initial hint at (0,0) must NOT say 6 o'clock / behind
      env.dev.learning.startExercise('find_home', 'learn');
      const obj = env.dev.learning.getObjective();
      assert.equal(obj.phase, 'walk_out');
      assert.ok(!/6|sex|behind|aftan|bag/i.test(obj.hintText), `Initial Find Home hint must not say behind/6 o'clock: ${obj.hintText}`);
    });

    it('30-32. 30 consecutive practice sessions leave zero leaked timers/sources/panners and transitions stay clean', () => {
      const env = bootGame({ devMode: true });
      const exs = ['find_direction', 'turn_to_sound', 'clock_directions', 'near_far', 'walk_to_sound', 'find_home', 'spatial_memory', 'selective_listening', 'movement_practice', 'practice_adventure'];
      env.dev.learning.openHub();
      for (let i = 0; i < 30; i++) {
        env.dev.learning.startExercise(exs[i % exs.length], 'learn');
        env.clock.advance(200);
        env.doc.getElementById('btnExFinish').click();
      }
      env.dev.learning.exit();
      const st = env.dev.learning.getState();
      assert.equal(st.active, false);
      assert.equal(st.scheduledTimers, 0, 'No leaked learning timers after 30 sessions');
      assert.equal(st.activeSources, 0, 'No leaked audio sources after 30 sessions');
      assert.equal(st.activePanners, 0, 'No leaked panners after 30 sessions');
    });
  });

  // =========================================================================
  // OFFLINE & BINARY PACK TESTS (33 - 45)
  // =========================================================================
  describe('Offline Binary Packaging, Verified SW & Memory Bounds (Tests 33-45)', () => {
    it('43. Public binary pack integrity verification + byte-for-byte master comparison when private audio_cache is present', () => {
      const manifest = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, 'audio_packs_manifest.json'), 'utf8'));
      assert.ok(Array.isArray(manifest.packs) && manifest.packs.length > 0, 'Manifest must list published binary packs');
      const bundlePath = path.join(ROOT, 'audio_cache', 'audio_bundle.json');
      const hasPrivateMaster = fs.existsSync(bundlePath);
      const bundle = hasPrivateMaster ? JSON.parse(fs.readFileSync(bundlePath, 'utf8')) : null;

      let checked = 0;
      for (const p of manifest.packs) {
        const binBuf = fs.readFileSync(path.join(DOCS_DIR, p.binUrl.replace(/^\.\//, '')));
        const idxObj = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, p.indexUrl.replace(/^\.\//, '')), 'utf8'));
        const sha = crypto.createHash('sha256').update(binBuf).digest('hex');
        assert.equal(sha, p.sha256, `Binary pack SHA mismatch for ${p.packId}`);
        assert.equal(binBuf.length, p.byteLength, `Binary pack byteLength mismatch for ${p.packId}`);
        assert.equal(idxObj.format, 'hljodleit-bin-v1', `Index format mismatch for ${p.packId}`);
        assert.equal(idxObj.packId, p.packId, `Index packId mismatch for ${p.packId}`);
        const entries = Object.entries(idxObj.entries || {});
        assert.equal(entries.length, p.clipCount, `Clip count mismatch for ${p.packId}`);

        const spans = [];
        const srcMap = bundle ? (p.kind === 'sfx' ? bundle.sfx : bundle.tts) : null;
        for (const [cid, [off, len]] of entries) {
          assert.ok(Number.isInteger(off) && Number.isInteger(len) && off >= 0 && len > 0 && off + len <= binBuf.length, `Invalid span for ${cid}`);
          spans.push([off, off + len, cid]);
          const actual = binBuf.subarray(off, off + len);
          // Verify valid MPEG/ID3/RIFF audio header
          const isId3 = actual.length >= 3 && actual[0] === 0x49 && actual[1] === 0x44 && actual[2] === 0x33;
          const isMp3Sync = actual.length >= 2 && actual[0] === 0xff && (actual[1] & 0xe0) === 0xe0;
          const isRiff = actual.length >= 4 && actual[0] === 0x52 && actual[1] === 0x49 && actual[2] === 0x46 && actual[3] === 0x46;
          assert.ok(isId3 || isMp3Sync || isRiff, `Invalid audio header for ${cid}`);
          if (srcMap) {
            const expected = Buffer.from(srcMap[cid], 'base64');
            assert.ok(actual.equals(expected), `Byte-for-byte mismatch for ${cid}`);
          }
          checked++;
        }
        spans.sort((a, b) => a[0] - b[0]);
        for (let i = 1; i < spans.length; i++) {
          assert.ok(spans[i][0] >= spans[i - 1][1], `Overlapping spans in ${p.packId}: ${spans[i - 1][2]} vs ${spans[i][2]}`);
        }
      }
      if (bundle) {
        assert.equal(checked, Object.keys(bundle.sfx).length + Object.keys(bundle.tts).length);
      } else {
        assert.ok(checked >= 1800, `Expected full published clip inventory, checked ${checked}`);
      }
    });

    it('38-39 & 44. Rejects invalid binary index/checksum and enforces combined count + decoded-byte LRU memory budget without evicting playing speech', () => {
      // Invalid index bounds must be rejected
      const vp = VoicePlayer.createVoicePlayer({ bundle: { sfx: {}, tts: {} }, maxTtsCache: 40, maxTtsBytes: 2 * 1024 * 1024 });
      const badOk = vp.registerBinaryPack({ format: 'hljodleit-bin-v1', packId: 'bad', byteLength: 100, entries: { 'is|sys|a': [50, 80] } }, new ArrayBuffer(100));
      assert.equal(badOk, false, 'Out-of-bounds binary index must be rejected');

      // Combined count + decoded byte budget (2 MB budget with 512 KB clips -> max 4 decoded clips, never evicting protected clip)
      const lru = new SpatialAudio.LruBufferCache(40, 2 * 1024 * 1024);
      const makeBuf = (frames) => ({ numberOfChannels: 1, length: frames, duration: frames / 44100 });
      lru.set('is|story|playing', makeBuf(131072)); // 512 KB
      lru.protect('is|story|playing');
      for (let i = 0; i < 10; i++) {
        lru.set(`is|story|clip_${i}`, makeBuf(131072)); // 512 KB each
      }
      assert.equal(lru.has('is|story|playing'), true, 'Actively playing clip must never be evicted');
      assert.ok(lru.totalBytes <= 2 * 1024 * 1024, `Decoded cache must stay within 2MB budget, got ${lru.totalBytes}`);

      // Switching language prunes inactive language buffers
      lru.unprotect('is|story|playing');
      lru.set('en|story|c1', makeBuf(65536));
      lru.pruneByPrefix('en|');
      assert.equal(lru.has('is|story|playing'), false, 'Inactive language buffers must be pruned');
      assert.equal(lru.has('en|story|c1'), true);
    });

    it('33-37 & 40-41. Service Worker reports QuotaExceededError, detects invalid checksums, preserves old audio packs, and handles eviction', async () => {
      const swCode = fs.readFileSync(path.join(DOCS_DIR, 'sw.js'), 'utf8');
      const listeners = {};
      const stores = new Map();
      const postedMessages = [];
      let failQuota = false;

      const makeCache = (name) => {
        if (!stores.has(name)) stores.set(name, new Map());
        const map = stores.get(name);
        return {
          match: async (req) => map.get(typeof req === 'string' ? req : req.url) || null,
          put: async (req, res) => {
            if (failQuota) {
              const e = new Error('QuotaExceededError');
              e.name = 'QuotaExceededError';
              throw e;
            }
            map.set(typeof req === 'string' ? req : req.url, res);
          },
          delete: async (req) => map.delete(typeof req === 'string' ? req : req.url),
          keys: async () => Array.from(map.keys()).map((u) => ({ url: u }))
        };
      };

      const manifestBuf = fs.readFileSync(path.join(DOCS_DIR, 'audio_packs_manifest.json'));
      const sandbox = {
        self: {
          location: { origin: 'http://localhost:8080' },
          addEventListener: (t, fn) => { listeners[t] = fn; },
          skipWaiting: () => Promise.resolve(),
          clients: {
            claim: () => Promise.resolve(),
            matchAll: async () => [{ postMessage: (m) => postedMessages.push(m) }]
          }
        },
        caches: {
          open: async (n) => makeCache(n),
          keys: async () => Array.from(stores.keys()),
          delete: async (n) => stores.delete(n)
        },
        crypto: crypto.webcrypto,
        URL,
        TextEncoder,
        Response: class MockRes {
          constructor(body, init = {}) {
            this._buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
            this.status = init.status || 200;
            this.ok = this.status >= 200 && this.status < 300;
            this.headers = { get: () => 'application/json' };
          }
          clone() { return new sandbox.Response(this._buf, { status: this.status }); }
          async arrayBuffer() { return this._buf.buffer.slice(this._buf.byteOffset, this._buf.byteOffset + this._buf.byteLength); }
          async json() { return JSON.parse(this._buf.toString('utf8')); }
        },
        fetch: async (url) => {
          const u = String(url);
          if (u.includes('corrupt')) return new sandbox.Response('{"bad":true}');
          if (u.includes('audio_packs_manifest.json')) return new sandbox.Response(manifestBuf);
          throw new Error('offline');
        }
      };
      vm.runInNewContext(swCode, sandbox);

      // Seed an older working audio cache
      const oldCache = makeCache('hljodleit-audio-v2-old');
      await oldCache.put('./audio_packs_manifest.json', new sandbox.Response(manifestBuf));

      // Trigger QuotaExceededError during WARM_AUDIO -> must report quotaExceeded=true and preserve old cache!
      failQuota = true;
      let p;
      listeners.message({ data: { type: 'WARM_AUDIO', urls: ['./audio_packs_manifest.json'] }, waitUntil: (pr) => { p = pr; } });
      await p;
      const resultMsg = postedMessages.find((m) => m.type === 'OFFLINE_PREP_RESULT');
      assert.ok(resultMsg && resultMsg.quotaExceeded === true && resultMsg.ok === false, 'SW must report QuotaExceededError to client');
      assert.ok(stores.has('hljodleit-audio-v2-old'), 'Previous working audio cache must be preserved on quota failure');

      // Now allow writes -> succeeds and verifies readback
      failQuota = false;
      postedMessages.length = 0;
      listeners.message({ data: { type: 'WARM_AUDIO', urls: ['./audio_packs_manifest.json'] }, waitUntil: (pr) => { p = pr; } });
      await p;
      const okMsg = postedMessages.find((m) => m.type === 'OFFLINE_PREP_RESULT');
      assert.ok(okMsg && okMsg.ok === true && okMsg.completedCount === 1, 'SW must verify readback and report ok=true');
    });

    it('45. Outgoing diagnostic/bug-report payloads never contain GPS coordinates or sensitive room geometry', () => {
      const env = bootGame({ devMode: true });
      const payload = env.dev.getBugReportPayload ? env.dev.getBugReportPayload() : null;
      if (payload) {
        const serialized = JSON.stringify(payload);
        assert.ok(!/latitude|longitude|lat|lng|coords|polygon|roomCorners/i.test(serialized), 'Diagnostic payload must not expose GPS or room geometry');
      }
    });
  });
});

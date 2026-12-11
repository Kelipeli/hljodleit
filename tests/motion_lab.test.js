'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness');

const DECORATIVE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u2600-\u27BF\u2190-\u21FF\u25B6\u2B05-\u2B07]/u;

function createLabEnv(opts = {}) {
  return createGameEnv({
    htmlFile: 'motion-lab.html',
    withSyntheticAudio: false,
    ...opts
  });
}

describe('Motion Lab 1. Isolation, Localization, Accessibility & Permissions', () => {
  it('hides __MOTION_LAB_DEV__ in normal mode, supports is/en/da, and exposes clean screen-reader names', () => {
    const prod = createLabEnv({ devSim: false, search: '' });
    assert.equal(prod.window.__MOTION_LAB_DEV__, undefined);
    prod.cleanup();

    const env = createLabEnv({ devSim: true, search: '?devsim=1' });
    const doc = env.document;
    assert.equal(typeof env.dev, 'object');
    assert.equal(doc.getElementById('srLive').getAttribute('role'), 'status');
    assert.equal(doc.getElementById('srLive').getAttribute('aria-live'), 'polite');

    const controls = [
      ...doc.querySelectorAll('button'),
      ...doc.querySelectorAll('select'),
      ...doc.querySelectorAll('input'),
      ...doc.querySelectorAll('summary'),
      ...doc.querySelectorAll('a')
    ];

    for (const lang of ['is', 'en', 'da']) {
      const sel = doc.getElementById('langSelect');
      sel.value = lang;
      sel.dispatchEvent({ type: 'change', target: sel });
      assert.equal(doc.documentElement.lang, lang);

      for (const el of controls) {
        const name = env.computeAccessibleName(el);
        assert.ok(name && name.length > 0, `Missing accessible name on #${el.id || el.tagName} in ${lang}`);
        assert.equal(
          DECORATIVE_EMOJI_RE.test(name),
          false,
          `Decorative symbol leaked in accessible name on #${el.id}: "${name}"`
        );
      }

      const slider = doc.getElementById('baseStrideSlider');
      assert.ok(slider.getAttribute('aria-valuetext').includes('0.52'));
    }
    env.cleanup();
  });

  it('reports denied sensor permissions and insecure HTTP contexts clearly without crashing', async () => {
    const env = createLabEnv({ search: '?devsim=1&lang=en' });
    env.dev.setPermissions({ motion: 'denied', orientation: 'granted' });
    const ok = await env.dev.start();
    assert.equal(ok, false);
    assert.equal(env.dev.getState().running, false);
    assert.ok(env.dev.getState().lastSpoken.toLowerCase().includes('denied'));
    assert.equal(env.document.getElementById('btnHomeCheckIn').disabled, true);
    env.cleanup();

    const insecure = createLabEnv({ search: '?devsim=1&lang=en', isSecureContext: false });
    assert.ok(insecure.document.getElementById('sensorBanner').textContent.toLowerCase().includes('https'));
    insecure.cleanup();
  });
});

describe('Motion Lab 2. Step Detection Across Speeds, Sample Rates, Child/Adult Strides & iOS/Android Polarity', () => {
  it('detects slow child steps, normal steps, and fast steps across 30 Hz, 60 Hz, and 100 Hz and scales Weinberg step length', async () => {
    // 1. Sample-rate independence (30 Hz Low Power Mode, 60 Hz standard browser, 100 Hz fast sensor)
    for (const hz of [30, 60, 100]) {
      const env = createLabEnv({ search: '?devsim=1&lang=en' });
      await env.dev.start();
      const res = env.dev.sim.walk(6, { stepPeriodMs: 540, vertAmp: 2.3, hz });
      assert.ok(res.stepsExp >= 5 && res.stepsExp <= 6, `Expected ~6 steps at ${hz} Hz, got ${res.stepsExp}`);
      env.cleanup();
    }

    // 2. Bounded Weinberg step length: gentle child shuffle < normal walk < brisk walk
    const env = createLabEnv({ search: '?devsim=1&lang=en' });
    await env.dev.start();
    env.dev.setOptions({ sensMode: 'gentle', baseStrideM: 0.44, adaptiveStride: true });

    const slow = env.dev.sim.walk(4, { stepPeriodMs: 760, vertAmp: 1.25, hz: 60 });
    assert.ok(slow.stepsExp >= 3, `Slow child steps should register, got ${slow.stepsExp}`);
    const slowStride = slow.lastStrideM;

    const normal = env.dev.sim.walk(4, { stepPeriodMs: 540, vertAmp: 2.4, hz: 60 });
    const normalStride = normal.lastStrideM;

    const brisk = env.dev.sim.walk(4, { stepPeriodMs: 380, vertAmp: 4.6, hz: 60 });
    const briskStride = brisk.lastStrideM;

    assert.ok(slowStride < normalStride, `Expected slow stride (${slowStride}) < normal stride (${normalStride})`);
    assert.ok(normalStride < briskStride, `Expected normal stride (${normalStride}) < brisk stride (${briskStride})`);
    assert.ok(slowStride >= 0.44 * 0.55 - 1e-6 && briskStride <= 0.44 * 1.35 + 1e-6, 'Weinberg stride must stay safely bounded');
    env.cleanup();
  });

  it('produces matching step counts and clockwise +90-degree heading turns on both Android (+Z) and iPhone Safari (-Z)', async () => {
    const androidEnv = createLabEnv({
      search: '?devsim=1&lang=en',
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/126.0'
    });
    await androidEnv.dev.start();
    androidEnv.dev.sim.turn(90, { durationMs: 600, hz: 60 });
    androidEnv.dev.sim.walk(5, { stepPeriodMs: 520, vertAmp: 2.4, hz: 60 });
    const stAndroid = androidEnv.dev.getState().experimental;
    androidEnv.cleanup();

    const iosEnv = createLabEnv({
      search: '?devsim=1&lang=en',
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1',
      platform: 'iPhone'
    });
    await iosEnv.dev.start();
    iosEnv.dev.sim.turn(90, { durationMs: 600, hz: 60 });
    iosEnv.dev.sim.walk(5, { stepPeriodMs: 520, vertAmp: 2.4, hz: 60 });
    const stIos = iosEnv.dev.getState().experimental;
    iosEnv.cleanup();

    assert.equal(stIos.steps, stAndroid.steps, 'iOS -Z and Android +Z must detect identical step counts');
    assert.ok(Math.abs(stAndroid.headingDeg - 90) < 4, `Android heading expected ~90°, got ${stAndroid.headingDeg}`);
    assert.ok(Math.abs(stIos.headingDeg - 90) < 4, `iOS heading expected ~90°, got ${stIos.headingDeg}`);
    assert.ok(stAndroid.x > 1.8 && stIos.x > 1.8, 'Walking at 90° East must advance +X on both platforms');
  });
});

describe('Motion Lab 3. False-Step Rejection, Jump Separation & Upright 80-Degree Tilt Resilience', () => {
  it('separates physical Jumps, Shakes, Screen Taps, and Turning-in-Place from real walking steps', async () => {
    const env = createLabEnv({ search: '?devsim=1&lang=en' });
    await env.dev.start();

    // 1. Brief screen double-tap noise (VoiceOver tap): Experimental = 0 steps (Legacy triggers a false step)
    const tapRes = env.dev.sim.tap({ hz: 60 });
    assert.equal(tapRes.stepsExp, 0, 'Experimental filter must reject brief screen-tap impulse');
    assert.ok(tapRes.stepsLeg >= 1, 'Confirms synthetic tap reproduces Legacy false-step sensitivity');

    // 2. Physical Jump (unloading flight + high-G landing + knee rebound): Experimental = 1 jump, 0 steps!
    const jumpRes = env.dev.sim.jump({ hz: 60 });
    assert.equal(jumpRes.jumps, 1, 'Must detect 1 physical jump');
    assert.equal(jumpRes.stepsExp, 0, 'Jump landing and rebound must NOT be counted as walking steps');

    // 3. Lateral Phone Shake: Experimental = 1 shake, 0 steps!
    const shakeRes = env.dev.sim.shake({ hz: 60 });
    assert.equal(shakeRes.shakes, 1, 'Must detect 1 phone shake');
    assert.equal(shakeRes.stepsExp, 0, 'Shaking phone must NOT add walking steps');

    // 4. Turning 90 deg in place with mild postural wobble: tracks heading without false forward steps
    const turnRes = env.dev.sim.turn(90, { durationMs: 700, wobbleAmp: 0.95, hz: 60 });
    assert.equal(turnRes.stepsExp, 0, 'Turning in place with postural wobble must not add forward steps');
    assert.ok(Math.abs(turnRes.headingExp - 90) < 5, `Expected ~90° after turn, got ${turnRes.headingExp}`);
    env.cleanup();
  });

  it('tracks turns and steps accurately when phone is held upright at 80 degrees (avoiding Euler alpha gimbal jumps)', async () => {
    const env = createLabEnv({ search: '?devsim=1&lang=en' });
    await env.dev.start();
    env.dev.setTiltUpright(true); // 80° upright portrait in hand or pocket

    const turnRes = env.dev.sim.turn(-90, { durationMs: 600, hz: 60 });
    // -90° from 0° wraps cleanly to 270° West
    assert.ok(Math.abs(turnRes.headingExp - 270) < 5, `Upright 3D gyro turn expected ~270°, got ${turnRes.headingExp}`);

    const walkRes = env.dev.sim.walk(5, { stepPeriodMs: 520, vertAmp: 2.5, hz: 60 });
    assert.ok(walkRes.stepsExp >= 4 && walkRes.stepsExp <= 5);
    assert.ok(walkRes.x < -1.8, `Walking West at 270° while upright must move -X, got x=${walkRes.x}`);
    env.cleanup();
  });
});

describe('Motion Lab 4. Out-and-Back Loop, Home-Base Recalibration, Pause/Interruption & Optional NFC', () => {
  it('supports out-and-back walking, measures drift at Home Base reset, preserves heading on position-only reset, and handles pause/interruption and NFC', async () => {
    const env = createLabEnv({ search: '?devsim=1&lang=en', mockNfc: true });
    await env.dev.start();

    // Walk 6 steps North (0°), turn 180°, walk 6 steps South (with slight asymmetric stride to create realistic ~0.4m drift)
    env.dev.sim.walk(6, { stepPeriodMs: 520, vertAmp: 2.6, hz: 60 });
    assert.ok(env.dev.getState().experimental.y > 2.2);

    env.dev.sim.turn(180, { durationMs: 800, hz: 60 });
    assert.ok(Math.abs(env.dev.getState().experimental.headingDeg - 180) < 5);

    env.dev.sim.walk(5, { stepPeriodMs: 560, vertAmp: 2.1, hz: 60 });
    const beforeReset = env.dev.getState().experimental;
    const residualDist = Math.hypot(beforeReset.x, beforeReset.y);
    assert.ok(residualDist > 0.2 && residualDist < 1.5, `Expected realistic residual drift, got ${residualDist}`);

    // Speak current status aloud -> updates polite live region
    const spoken = env.dev.speakStatus();
    assert.ok(spoken.includes('steps detected'));
    assert.ok(env.dev.getState().srLiveText.includes('steps detected'));

    // Position-only Home Check-In resets (x, y) to (0, 0), records drift, and preserves ~180° heading
    const measuredDrift = env.dev.checkInHome(false);
    assert.ok(Math.abs(measuredDrift - residualDist) < 1e-4);
    assert.equal(env.dev.getState().experimental.x, 0);
    assert.equal(env.dev.getState().experimental.y, 0);
    assert.ok(Math.abs(env.dev.getState().experimental.headingDeg - 180) < 5, 'Position-only check-in must keep current heading');

    // Full Home + Forward Direction reset zeroes heading too
    env.dev.checkInHome(true);
    assert.equal(env.dev.getState().experimental.headingDeg, 0);

    // Pause / Resume & Sensor Interruption ignore motion while paused/interrupted
    const stepsBeforePause = env.dev.getState().experimental.steps;
    env.dev.pause();
    env.dev.sim.walk(4, { stepPeriodMs: 500, vertAmp: 2.5, hz: 60 });
    assert.equal(env.dev.getState().experimental.steps, stepsBeforePause, 'Paused lab must ignore incoming motion');
    env.dev.resume();

    env.dev.setSensorsUnavailable(true);
    env.dev.sim.walk(3, { stepPeriodMs: 500, vertAmp: 2.5, hz: 60 });
    assert.equal(env.dev.getState().experimental.steps, stepsBeforePause, 'Unavailable sensors must not advance steps');
    env.dev.setSensorsUnavailable(false);

    // Walk 3 steps away, then trigger optional Web NFC tag scan to reset position to (0, 0)
    env.dev.sim.walk(3, { stepPeriodMs: 520, vertAmp: 2.5, hz: 60 });
    assert.ok(env.dev.getState().experimental.y > 1.0);
    env.document.getElementById('btnNfcScan').click();
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(env.window._lastNdefReader && env.window._lastNdefReader.scanning);
    env.window._lastNdefReader.emitTag();
    assert.equal(env.dev.getState().experimental.x, 0);
    assert.equal(env.dev.getState().experimental.y, 0);

    env.cleanup();
  });

  it('uses phone-only simulator copy, guards ?lang=constructor, and avoids VoiceOver double-talk by default', () => {
    const env = createLabEnv({ devSim: true, search: '?devsim=1&lang=constructor' });
    const doc = env.document;
    assert.equal(doc.documentElement.lang, 'is', 'Invalid ?lang=constructor must safely fall back to Icelandic');
    assert.equal(doc.getElementById('chkVoiceFeedback').checked, false, 'Browser speechSynthesis checkbox must start unchecked so VoiceOver does not double-talk');
    for (const lang of ['is', 'en', 'da']) {
      const sel = doc.getElementById('langSelect');
      sel.value = lang;
      sel.dispatchEvent({ type: 'change', target: sel });
      const sumTxt = doc.getElementById('sumSimulator').textContent.toLowerCase();
      const hintTxt = doc.getElementById('lblSimHint').textContent.toLowerCase();
      assert.equal(/tölvu|computer|desktop/.test(sumTxt + ' ' + hintTxt), false, `Motion Lab (${lang}) must not mention computer/desktop`);
    }
    env.cleanup();
  });
});

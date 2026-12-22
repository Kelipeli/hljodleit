'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createGameEnv, getGameParts } = require('./dom_harness');

const DECORATIVE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u2600-\u27BF\u2190-\u21FF\u25B6\u2B05-\u2B07]/u;

function loadAudioBundle() {
  const bundlePath = path.resolve(__dirname, '..', 'audio_cache', 'audio_bundle.json');
  if (fs.existsSync(bundlePath)) {
    return JSON.parse(fs.readFileSync(bundlePath, 'utf8'));
  }
  const docsDir = path.resolve(__dirname, '..', 'docs');
  // Support published compact binary audio pack format (audio_packs_manifest.json + *.pack.json + *.pack.bin)
  const manifestPath = path.join(docsDir, 'audio_packs_manifest.json');
  if (fs.existsSync(manifestPath)) {
    const crypto = require('node:crypto');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const bundle = { sfx: {}, tts: {} };
    const packFiles = (manifest.packs || []).map((p) => ({
      id: p.id,
      idx: p.indexUrl,
      bin: p.binUrl,
      bucket: p.kind,
      expectedBinSha: p.sha256,
      expectedIdxSha: p.indexSha256
    }));
    for (const pf of packFiles) {
      const idxPath = path.join(docsDir, pf.idx);
      const binPath = path.join(docsDir, pf.bin);
      if (!fs.existsSync(idxPath)) throw new Error(`Missing pack index ${pf.idx}`);
      if (!fs.existsSync(binPath)) throw new Error(`Missing pack binary ${pf.bin}`);
      const idxRaw = fs.readFileSync(idxPath);
      if (pf.expectedIdxSha) {
        assert.equal(crypto.createHash('sha256').update(idxRaw).digest('hex'), pf.expectedIdxSha, `Index SHA-256 mismatch for ${pf.idx}`);
      }
      const idxData = JSON.parse(idxRaw.toString('utf8'));
      const binBuf = fs.readFileSync(binPath);
      const binSha = crypto.createHash('sha256').update(binBuf).digest('hex');
      assert.equal(binSha, idxData.sha256, `Binary SHA-256 mismatch against index for ${pf.bin}`);
      if (pf.expectedBinSha) {
        assert.equal(binSha, pf.expectedBinSha, `Binary SHA-256 mismatch against manifest for ${pf.bin}`);
      }
      for (const [k, [start, size]] of Object.entries(idxData.entries || {})) {
        assert.ok(Number.isInteger(start) && Number.isInteger(size) && start >= 0 && size > 0 && start + size <= binBuf.length,
          `Invalid clip bounds for ${k} in ${pf.bin}`);
        bundle[pf.bucket][k] = binBuf.subarray(start, start + size).toString('base64');
      }
    }
    if (Object.keys(bundle.sfx).length > 0 || Object.keys(bundle.tts).length > 0) {
      return bundle;
    }
  }
  const packs = ['audio_sfx.json', 'audio_is.json', 'audio_en.json', 'audio_da.json'];
  if (packs.every((name) => fs.existsSync(path.join(docsDir, name)))) {
    const bundle = { sfx: {}, tts: {} };
    for (const name of packs) {
      const part = JSON.parse(fs.readFileSync(path.join(docsDir, name), 'utf8'));
      Object.assign(bundle.sfx, part.sfx || {});
      Object.assign(bundle.tts, part.tts || {});
    }
    return bundle;
  }
  const docsHtml = fs.readFileSync(path.resolve(__dirname, '..', 'docs', 'index.html'), 'utf8');
  const m = docsHtml.match(/const EMBEDDED_AUDIO = (\{[\s\S]*?\});\r?\n/);
  if (!m) throw new Error('Neither audio_cache/audio_bundle.json nor published binary packs nor embedded docs/index.html bundle found');
  return JSON.parse(m[1]);
}

describe('1. Production Isolation, Bundle Integrity & Localization Parity', () => {
  it('hides simulation API completely in normal player mode and exposes it only in dev mode', () => {
    const prod = createGameEnv({ devSim: false, search: '' });
    assert.equal(prod.window.__SOUNDSEEKERS_DEV__, undefined);
    assert.equal(prod.document.getElementById('devPanel'), null);
    prod.cleanup();

    const devEnv = createGameEnv({ devSim: true, search: '?devsim=1' });
    assert.equal(typeof devEnv.dev, 'object');
    assert.equal(typeof devEnv.dev.advanceTime, 'function');
    assert.equal(devEnv.document.getElementById('devPanel'), null);
    devEnv.cleanup();
  });

  it('verifies audio_bundle.json has all 7 SFX and 1227 iOS-compatible MPEG-1 Layer III TTS clips, and docs/ split packs stay under 20 MB', () => {
    const raw = loadAudioBundle();
    const sfxKeys = Object.keys(raw.sfx || {});
    const ttsKeys = Object.keys(raw.tts || {});
    assert.equal(sfxKeys.length, 7, 'Expected all 7 creature SFX clips');
    assert.ok(ttsKeys.length >= 1227, `Expected at least 1227 TTS clips, got ${ttsKeys.length}`);

    const docsDir = path.resolve(__dirname, '..', 'docs');
    assert.equal(fs.existsSync(path.join(docsDir, 'audio_bundle.json')), false, 'Monolithic docs/audio_bundle.json must be replaced by binary split packs');
    const manifestPath = path.join(docsDir, 'audio_packs_manifest.json');
    assert.ok(fs.existsSync(manifestPath), 'Missing docs/audio_packs_manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.equal(manifest.format, 'hljodleit-bin-manifest-v1');
    const sfxPackSpec = manifest.packs.find((p) => p.kind === 'sfx');
    assert.ok(sfxPackSpec, 'Missing SFX binary pack in manifest');
    const sfxIdx = JSON.parse(fs.readFileSync(path.join(docsDir, sfxPackSpec.indexUrl.replace(/^\.\//, '')), 'utf8'));
    assert.equal(Object.keys(sfxIdx.entries || {}).length, 7);
    let splitTtsTotal = 0;
    for (const lang of ['is', 'en', 'da']) {
      const langPacks = manifest.packs.filter((p) => p.kind === 'tts' && p.lang === lang);
      assert.ok(langPacks.length >= 2, `Expected core + story binary packs for ${lang}`);
      let langBytes = 0;
      let langClips = 0;
      for (const lp of langPacks) {
        const binPath = path.join(docsDir, lp.binUrl.replace(/^\.\//, ''));
        const idxPath = path.join(docsDir, lp.indexUrl.replace(/^\.\//, ''));
        assert.ok(fs.existsSync(binPath) && fs.existsSync(idxPath), `Missing binary pack files for ${lp.packId}`);
        const binBuf = fs.readFileSync(binPath);
        const idxObj = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
        assert.equal(binBuf.length, lp.byteLength, `Byte length mismatch for ${lp.packId}`);
        langBytes += binBuf.length;
        const keys = Object.keys(idxObj.entries || {});
        assert.ok(keys.every((k) => k.startsWith(`${lang}|`)), `Unexpected keys in ${lp.packId}`);
        langClips += keys.length;
      }
      const sizeMb = langBytes / 1048576;
      assert.ok(sizeMb < 20, `Binary audio packs for ${lang} too large: ${sizeMb.toFixed(1)} MB`);
      assert.ok(langClips >= 400, `Unexpected clip count for ${lang}: ${langClips}`);
      splitTtsTotal += langClips;
    }
    assert.equal(splitTtsTotal, ttsKeys.length, 'Split binary language packs must contain every TTS clip');

    let mpeg2Count = 0;
    for (const [k, b64] of Object.entries(raw.tts)) {
      assert.ok(typeof b64 === 'string' && b64.length > 64, `Empty TTS clip: ${k}`);
      const buf = Buffer.from(b64.slice(0, 64), 'base64');
      // Check for MPEG-2 frame header (0xFF 0xF3 / 0xF2) which fails Web Audio decode on iOS Safari
      let offset = 0;
      if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33 && buf.length >= 10) {
        const id3Size = ((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f);
        const full = Buffer.from(b64, 'base64');
        offset = 10 + id3Size;
        if (offset + 2 < full.length && full[offset] === 0xFF && (full[offset + 1] & 0xF8) === 0xF0) {
          mpeg2Count++;
        }
      } else if (buf[0] === 0xFF && (buf[1] & 0xF8) === 0xF0) {
        mpeg2Count++;
      }
    }
    assert.equal(mpeg2Count, 0, 'Zero TTS clips may use 24kHz MPEG-2 Layer III');
  });

  it('maintains 100% translation key parity across Icelandic, English, and Danish', () => {
    const env = createGameEnv();
    const { fullHtml } = getGameParts();
    assert.ok(!fullHtml.includes('role="application"'), 'Must not use role="application"');

    const langSelect = env.document.getElementById('langSelect');
    for (const lang of ['is', 'en', 'da']) {
      langSelect.value = lang;
      langSelect.dispatchEvent({ type: 'change', target: langSelect });
      assert.equal(env.document.documentElement.lang, lang);
      assert.ok(env.document.title.length > 0);
      assert.ok(!env.document.getElementById('btnStart').textContent.includes('undefined'));
      assert.ok(!env.document.getElementById('btnAnnounce').textContent.includes('undefined'));
    }
    env.cleanup();
  });
});

describe('2. Spatial Audio, Distance Curves, Speech Ducking & Recovery', () => {
  it('decreases creature volume monotonically with distance and enforces indoor audibility floor', async () => {
    const env = createGameEnv();
    env.dev.actions.enableSim();
    env.dev.actions.start();

    const outdoorDistances = [2, 5, 10, 20, 40, 80];
    const outdoorGains = [];
    const outdoorWets = [];
    for (const d of outdoorDistances) {
      env.dev.spawnEncounter({ creatureId: 'cricket', distM: d, bearingRelDeg: 0 });
      const info = env.dev.audio.inspect().targets[0];
      outdoorGains.push(info.panner.distGain);
      outdoorWets.push(info.panner.wetGain);
      assert.ok(info.panner.distGain >= 0.03 && info.panner.distGain <= 1.0);
    }
    for (let i = 1; i < outdoorGains.length; i++) {
      assert.ok(outdoorGains[i] < outdoorGains[i - 1], `Outdoor gain at step ${i} must decrease`);
      assert.ok(outdoorWets[i] > outdoorWets[i - 1], `Outdoor reverb wet ratio at step ${i} must increase`);
    }

    // Switch to Indoor Mode and verify clear step-by-step volume contrast (>10 dB across 1m..4m) and audibility floor
    await env.dev.actions.enableIndoor(true);
    const indoorDistances = [1, 2, 4, 7, 10, 15];
    const indoorGains = [];
    for (const d of indoorDistances) {
      env.dev.spawnEncounter({ creatureId: 'frog', distM: d, bearingRelDeg: 0 });
      const info = env.dev.audio.inspect().targets[0];
      indoorGains.push(info.panner.distGain);
      assert.ok(info.panner.distGain >= 0.055 && info.panner.distGain <= 1.0, `Indoor gain ${info.panner.distGain} at ${d}m out of bounds`);
    }
    for (let i = 1; i < indoorGains.length; i++) {
      assert.ok(indoorGains[i] < indoorGains[i - 1], `Indoor gain at ${indoorDistances[i]}m must strictly decrease`);
    }
    // Clear dynamic contrast across a typical 4m room (>= 10 dB, ratio >= 3.2x)
    const in1 = env.dev.audio.computeDistanceCues(1, 4, true).atten;
    const in4 = env.dev.audio.computeDistanceCues(4, 4, true).atten;
    assert.ok(in1 / in4 >= 3.2, `Expected strong indoor 1m vs 4m contrast (>=3.2x), got ${(in1 / in4).toFixed(2)}x`);
    // Distant outdoor creatures (35m park edge) drop clearly in volume vs near while staying audible (>= 0.04)
    const out35 = env.dev.audio.computeDistanceCues(35, 35, false).atten;
    assert.ok(out35 >= 0.04 && out35 <= 0.09, `Expected outdoor 35m gain in [0.04, 0.09], got ${out35}`);
    env.cleanup();
  });

  it('applies accurate left/right ILD, ITD, head-shadow LPF, and front/back pinna cues when turning', () => {
    const env = createGameEnv();
    env.dev.actions.start();
    env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
    // Creature placed 10m East (+90 deg when facing North 0 deg)
    env.dev.setCreatures([{ id: 'owl', x: 10, y: 0, noTimeout: true }]);

    let p = env.dev.audio.inspect().targets[0].panner;
    assert.ok(p.rightGain > p.leftGain * 3, 'Creature on right must be louder in right ear');
    assert.ok(p.leftDelay > 0.0005 && p.rightDelay === 0, 'Far left ear must have Woodworth ITD delay');
    assert.ok(p.leftShadowHz < 2000 && p.rightShadowHz === 18000, 'Far left ear must have head-shadow lowpass');

    // Turn right 90 deg to face creature directly ahead (heading = 90 deg)
    env.dev.setPlayer({ heading: 90 });
    const aheadP = env.dev.audio.inspect().targets[0].panner;
    assert.ok(Math.abs(aheadP.leftGain - aheadP.rightGain) < 1e-6, 'Facing creature must center L/R gain');
    assert.ok(aheadP.leftDelay < 1e-7 && aheadP.rightDelay < 1e-7, 'Facing creature must have zero ITD');
    const aheadPinnaHz = aheadP.pinnaHz;

    // Turn another 90 deg (heading = 180 deg) so creature is now on left (-90 deg)
    env.dev.setPlayer({ heading: 180 });
    p = env.dev.audio.inspect().targets[0].panner;
    assert.ok(p.leftGain > p.rightGain * 3, 'Creature on left must be louder in left ear');
    assert.ok(p.rightDelay > 0.0005 && p.leftDelay === 0, 'Far right ear must have ITD delay');

    // Turn to 270 deg so creature is directly behind (180 deg)
    env.dev.setPlayer({ heading: 270 });
    const behindP = env.dev.audio.inspect().targets[0].panner;
    assert.ok(behindP.pinnaHz < aheadPinnaHz * 0.35, `Behind pinna LPF (${behindP.pinnaHz}) must be darker than ahead (${aheadPinnaHz})`);

    // Disable Head Shadow option and verify ITD/shadow LPF turn off cleanly while stereo pan remains
    const chkHeadShadow = env.document.getElementById('chkHeadShadow');
    chkHeadShadow.click();
    env.dev.setPlayer({ heading: 0 });
    const simplePan = env.dev.audio.inspect().targets[0].panner;
    assert.equal(simplePan.leftDelay, 0);
    assert.equal(simplePan.rightDelay, 0);
    assert.equal(simplePan.leftShadowHz, 18000);
    assert.ok(simplePan.rightGain > simplePan.leftGain);
    env.cleanup();
  });

  it('ducks non-focused creatures when facing nearest AND ducks creature SFX while voice speech is active', async () => {
    const env = createGameEnv();
    env.dev.actions.enableSim();
    const langSelect = env.document.getElementById('langSelect');
    langSelect.value = 'en';
    langSelect.dispatchEvent({ type: 'change', target: langSelect });

    // Turn off auto-announce for baseline non-speech focus-ducking check so distance milestone TTS doesn't auto-fire
    env.document.getElementById('chkAutoAnnounce').click();
    env.dev.actions.start();
    await new Promise((r) => setTimeout(r, 10));
    env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
    env.dev.setCreatures([
      { id: 'cricket', x: 0, y: 8, noTimeout: true, lastPlayedAt: -9999 },
      { id: 'frog', x: 12, y: 0, noTimeout: true, lastPlayedAt: -9999 }
    ]);

    env.speechSynthesis.cancel();
    const ctx = env.audioContexts[0];
    ctx.activeBufferSources.slice().forEach((s) => s.finishPlayback());
    env.dev.advanceTime(2500);
    let snap = env.dev.audio.inspect();
    assert.equal(snap.isVoiceSpeaking, false);
    assert.equal(snap.targets[0].lastDuckGain, 1.0);
    assert.ok(Math.abs(snap.targets[1].lastDuckGain - 0.48) < 0.01);

    // Trigger spoken hint -> offline Piper voice becomes active -> centralized sfxBus ducks to 0.28 (single-stage, no double-ducking).
    // Historical 8F note: prior to Assignment 8F, targets[0].lastDuckGain was ALSO multiplied by 0.25 (0.28 * 0.25 = 0.07, -23.1 dB).
    env.dev.actions.hint();
    assert.equal(env.dev.audio.inspect().isVoiceSpeaking, true);
    env.dev.advanceTime(150, 50);
    snap = env.dev.audio.inspect();
    assert.ok(snap.sfxBusGain <= 0.30, `Expected sfxBus ducked to ~0.28 during speech, got ${snap.sfxBusGain}`);
    env.dev.advanceTime(3350, 250);
    snap = env.dev.audio.inspect();
    assert.equal(snap.targets[0].lastDuckGain, 1.0, `Expected single-stage bus ducking (no per-source voice multiplier), got ${snap.targets[0].lastDuckGain}`);

    // Finish queued voice playback -> creature SFX returns to full 1.0
    for (let i = 0; i < 4; i++) {
      await new Promise((r) => setTimeout(r, 105));
      ctx.activeBufferSources.slice().forEach((s) => s.finishPlayback());
    }
    await new Promise((r) => setTimeout(r, 110));
    env.speechSynthesis.finishLatest();
    assert.equal(env.dev.audio.inspect().isVoiceSpeaking, false);
    env.dev.advanceTime(3500);
    assert.equal(env.dev.audio.inspect().targets[0].lastDuckGain, 1.0);
    env.cleanup();
  });

  it('recovers AudioContext from initial suspended state and simulated background/interruption, and handles corrupt/missing MP3s', async () => {
    const env = createGameEnv({ startAudioSuspended: true });
    // Before user gesture, no AudioContext is running
    assert.equal(env.dev.audio.inspect().ctxState, 'uninitialized');

    // User clicks Start -> AudioContext initializes & resumes to running (confirming pre-start prompt starts gameplay)
    env.document.getElementById('btnStart').click();
    env.document.getElementById('btnStartPromptIndoorGo').click();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(env.dev.audio.inspect().ctxState, 'running');

    // Simulate iOS interruption + backgrounding + returning to foreground
    env.dev.lifecycle.interruptAudio();
    assert.equal(env.dev.audio.inspect().ctxState, 'interrupted');
    env.dev.lifecycle.setHidden(true);
    env.dev.lifecycle.setHidden(false);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(env.dev.audio.inspect().ctxState, 'running');

    // Corrupt all easy cricket riddle MP3s -> Web Audio decode fails -> falls back cleanly to HTMLAudioElement Blob
    const badB64 = Buffer.from('BAD!corrupt_mp3_payload').toString('base64');
    for (const rk of ['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9']) {
      env.dev.audio.setClipData('tts', `is|cricket|${rk}`, badB64);
    }
    env.document.getElementById('chkRiddlesEnabled').click();
    env.dev.setSeed(1);
    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 1.0, bearingRelDeg: 0 });
    const prevHtmlCount = env.htmlAudios.length;
    env.dev.actions.interact();
    await new Promise((r) => setTimeout(r, 25));
    assert.ok(env.htmlAudios.length > prevHtmlCount, 'Corrupt WebAudio MP3 must fall back to HTMLAudioElement');

    // Missing TTS clip altogether -> falls back to SpeechSynthesis without hanging
    env.dev.actions.answerRiddle(env.dev.getState().activeRiddle.correct);
    for (const rk of ['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9']) {
      env.dev.audio.setClipData('tts', `is|frog|${rk}`, null);
    }
    env.dev.spawnEncounter({ creatureId: 'frog', distM: 1.0, bearingRelDeg: 0 });
    const prevUtt = env.utterances.length;
    env.dev.actions.interact();
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(env.utterances.length > prevUtt, 'Missing embedded clip must fall back to SpeechSynthesis');
    env.cleanup();
  });
});

describe('3. Movement, Indoor Mode, GPS Filtering, Permissions & Obstacles', () => {
  it('produces identical deterministic spawns for the same seed and handles 360-degree heading wraparound', () => {
    const envA = createGameEnv();
    envA.dev.setSeed(12345);
    envA.document.getElementById('activeCountSelect').value = '4';
    envA.document.getElementById('activeCountSelect').dispatchEvent({ type: 'change', target: envA.document.getElementById('activeCountSelect') });
    const targetsA = envA.dev.getState().targets.map((t) => ({ id: t.id, x: t.x, y: t.y }));

    const envB = createGameEnv();
    envB.dev.setSeed(12345);
    envB.document.getElementById('activeCountSelect').value = '4';
    envB.document.getElementById('activeCountSelect').dispatchEvent({ type: 'change', target: envB.document.getElementById('activeCountSelect') });
    const targetsB = envB.dev.getState().targets.map((t) => ({ id: t.id, x: t.x, y: t.y }));
    assert.deepEqual(JSON.parse(JSON.stringify(targetsA)), JSON.parse(JSON.stringify(targetsB)));

    envA.dev.setPlayer({ heading: 355 });
    assert.equal(envA.dev.turn(15), 10);
    assert.equal(envA.dev.turn(-20), 350);
    envA.cleanup();
    envB.cleanup();
  });

  it('keeps indoor wrong-answer scurries inside indoor radius, preserves decimal sub-4m hints, and isolates outdoor radius slider', async () => {
    const env = createGameEnv();
    const langSelect = env.document.getElementById('langSelect');
    langSelect.value = 'en';
    langSelect.dispatchEvent({ type: 'change', target: langSelect });

    const indoorSlider = env.document.getElementById('indoorRadiusSlider');
    indoorSlider.value = '4.0';
    indoorSlider.dispatchEvent({ type: 'input', target: indoorSlider });
    indoorSlider.dispatchEvent({ type: 'change', target: indoorSlider });

    await env.dev.actions.enableIndoor(true);
    assert.equal(env.dev.getState().mode, 'indoor');
    assert.equal(env.dev.getState().activeRadiusM, 4.0);

    // Regression check: changing outdoor radiusSlider while in Indoor Mode must NOT clobber indoor modePill or targets
    const beforeUid = env.dev.getState().targets[0].uid;
    const radiusSlider = env.document.getElementById('radiusSlider');
    radiusSlider.value = '90';
    radiusSlider.dispatchEvent({ type: 'input', target: radiusSlider });
    radiusSlider.dispatchEvent({ type: 'change', target: radiusSlider });
    assert.ok(env.document.getElementById('modePill').textContent.includes('4.0 m'));
    assert.equal(env.dev.getState().targets[0].uid, beforeUid);

    // Default distance style is meters: at 1.4m indoors, hint reports "1 meter" cleanly; #btnInteract stays focusable via aria-disabled
    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 1.4, bearingRelDeg: 0 });
    assert.equal(env.document.getElementById('btnInteract').disabled, false);
    assert.equal(env.document.getElementById('btnInteract').getAttribute('aria-disabled'), 'true');
    env.dev.actions.hint();
    assert.ok(env.dev.audio.inspect().lastSpokenText.includes('1 meter'), `Expected 1 meter in hint, got: ${env.dev.audio.inspect().lastSpokenText}`);

    // Step closer using simulated indoor accelerometer steps + relative gyro
    env.dev.sensors.setGyro(0);
    env.dev.sensors.walkIndoorSteps(1);
    assert.ok(env.dev.getState().targets[0].dist <= 1.0, 'One 0.55m step from 1.4m brings player within 1.0m catch range');

    // Enable riddles, open riddle via 2-peak phone shake, answer WRONG -> creature must scurry WITHIN 4.0m indoor radius!
    env.document.getElementById('chkRiddlesEnabled').click();
    env.dev.setSeed(77);
    env.dev.sensors.shakePhone();
    const riddle = env.dev.getState().activeRiddle;
    assert.ok(riddle, '2-peak shake must trigger riddle when within indoor catch radius');
    const wrongChoice = (riddle.correct + 1) % riddle.choices.length;
    env.dev.actions.answerRiddle(wrongChoice);

    const afterTarget = env.dev.getState().targets[0];
    const distFromCenter = Math.hypot(afterTarget.x - env.dev.getState().parkCenter.x, afterTarget.y - env.dev.getState().parkCenter.y);
    assert.ok(distFromCenter <= 4.05, `Indoor scurry landed ${distFromCenter.toFixed(2)}m from center (exceeded 4.0m indoor radius!)`);
    env.cleanup();
  });

  it('provides on-screen indoor fallback controls when iPhone motion sensor permission is denied', async () => {
    const env = createGameEnv({ iosPermissionPrompt: true, iosOrientationPerm: 'denied', iosMotionPerm: 'denied' });
    await env.dev.actions.enableIndoor(true);
    const st = env.dev.getState();
    assert.equal(st.mode, 'indoor');
    assert.equal(st.indoorFallbackControls, true);
    assert.equal(env.document.getElementById('phoneSimPad').classList.contains('hidden'), false, 'Single accessible movement control set must be visible when indoor sensors are denied');
    assert.equal(env.document.getElementById('simControls').classList.contains('hidden'), true, 'Duplicate movement controls must stay hidden when indoor sensors are denied');

    // Pressing Walk Forward moves by indoor stride (0.52m) rather than outdoor step
    env.document.getElementById('btnPhoneWalkFwd').click();
    assert.ok(Math.abs(env.dev.getState().player.y - 0.52) < 0.01);
    env.cleanup();
  });

  it('handles GPS route walking, jitter/spike filtering, signal loss, permission denial fallback, and recovery', async () => {
    const env = createGameEnv();
    const langSelect = env.document.getElementById('langSelect');
    langSelect.value = 'en';
    langSelect.dispatchEvent({ type: 'change', target: langSelect });

    // 1. Deny geolocation -> announces clearly and falls back to Simulator mode (never stranded!)
    env.dev.permissions.set({ geolocation: 'denied' });
    await env.dev.gps.start();
    assert.equal(env.dev.getState().mode, 'sim');
    assert.ok(env.dev.audio.inspect().lastSpokenText.toLowerCase().includes('permission'));

    // 2. Grant geolocation later -> locks coarse origin, refines to accurate origin, filters jitter & >50m spikes, walks route
    env.dev.permissions.set({ geolocation: 'granted' });
    await env.dev.gps.start();
    assert.equal(env.dev.getState().mode, 'gps');
    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 38 }); // Coarse lock
    env.dev.gps.emitLocalMeters({ x: 2, y: 2, accuracy: 6 });  // Satellite refinement re-anchors (0,0)
    assert.equal(env.dev.getState().player.x, 0);
    assert.equal(env.dev.getState().player.y, 0);

    // Standing jitter < 0.8m ignored
    env.dev.gps.emitLocalMeters({ x: 0.3, y: 0.3, accuracy: 5 });
    assert.equal(env.dev.getState().player.x, 0);

    // Poor accuracy spike (>50m) ignored
    env.dev.gps.emitLocalMeters({ x: 95, y: 95, accuracy: 85 });
    assert.equal(env.dev.getState().player.x, 0);

    // Switch outdoor heading to GPS walking course and walk North along a route
    const hm = env.document.getElementById('headingModeSelect');
    hm.value = 'course';
    hm.dispatchEvent({ type: 'change', target: hm });
    env.dev.gps.walkRoute([{ x: 0, y: 6 }, { x: 0, y: 14 }], 2.0, 5);
    assert.ok(env.dev.getState().player.y > 8, 'Player must advance North along GPS route');

    // Signal loss & recovery
    env.dev.gps.loseSignal(2, 'Position unavailable');
    assert.equal(env.dev.getState().gpsSignalLost, true);
    assert.ok(env.dev.audio.inspect().lastSpokenText.toLowerCase().includes('unavailable'));
    await env.dev.gps.recover({ x: 0, y: 15, accuracy: 5 });
    assert.equal(env.dev.getState().gpsSignalLost, false);
    assert.ok(env.dev.audio.inspect().lastSpokenText.toLowerCase().includes('restored'));
    env.cleanup();
  });

  it('enforces OpenStreetMap buildings, roads, no-street-crossing, stairs, Safe Spots, and offline fallback', async () => {
    const env = createGameEnv();
    env.dev.actions.enableSim();
    const origin = { lat: 64.1381, lon: -21.9144 };
    const mToLat = (my) => origin.lat + my / 111320;
    const mToLon = (mx) => origin.lon + mx / (111320 * Math.cos((origin.lat * Math.PI) / 180));
    const pt = (x, y) => ({ lat: mToLat(y), lon: mToLon(x) });

    const mockOverpass = {
      elements: [
        // Park polygon covering (-30,-30) to (30,30)
        { type: 'way', id: 1, tags: { leisure: 'park' }, geometry: [pt(-30, -30), pt(30, -30), pt(30, 30), pt(-30, 30), pt(-30, -30)] },
        // Building inside park at (8..16, 8..16)
        { type: 'way', id: 2, tags: { building: 'yes' }, geometry: [pt(8, 8), pt(16, 8), pt(16, 16), pt(8, 16), pt(8, 8)] },
        // Street running horizontally at y = 20 across the park
        { type: 'way', id: 3, tags: { highway: 'residential' }, geometry: [pt(-35, 20), pt(35, 20)] },
        // Higher-traffic primary road at y = -25 (enforces 5.0 m buffer instead of 3.2 m)
        { type: 'way', id: 5, tags: { highway: 'primary' }, geometry: [pt(-35, -25), pt(35, -25)] },
        // Stairs at (-10, 5) to (-10, 10)
        { type: 'way', id: 4, tags: { highway: 'steps' }, geometry: [pt(-10, 5), pt(-10, 10)] }
      ]
    };

    await env.dev.world.loadMockOsm(mockOverpass, origin);
    assert.equal(env.dev.getState().osm.active, true);
    assert.equal(env.dev.world.isPointSafe(5, -10, true), true, 'Open park lawn is safe');
    assert.equal(env.dev.world.isPointSafe(12, 12, true), false, 'Inside building polygon must be unsafe');
    assert.equal(env.dev.world.isPointSafe(0, 19, true), false, 'Within 3.2m of residential road must be unsafe');
    assert.equal(env.dev.world.isPointSafe(0, 16, true), true, '4.0m from residential road stays safe');
    assert.equal(env.dev.world.isPointSafe(0, -21, true), false, 'Within 5.0m of primary/major road must be unsafe');
    assert.equal(env.dev.world.isPointSafe(0, -19, true), true, '6.0m from primary/major road is safe');
    assert.equal(env.dev.world.isPointSafe(0, 26, true), false, 'Across street from player center (0,0) must be blocked by No-Street-Crossing rule');
    assert.equal(env.dev.world.isPointSafe(-10, 7, true), false, 'Stairs must be avoided when Avoid Stairs is checked');

    // Offline fallback uses cached OSM map for same origin, and falls back gracefully for uncached origin
    env.dev.world.setNetworkMode('offline');
    const cached = await env.dev.world.loadMockOsm(null, origin);
    assert.ok(cached, 'Must load cached OSM map when offline');
    const uncached = await env.dev.world.loadMockOsm(null, { lat: 65.0, lon: -18.0 });
    assert.equal(uncached, null);
    assert.equal(env.dev.getState().osm.statusKey, 'osmStatusOffline');

    // User-defined Safe Spot confines spawns strictly inside spot radius, and Tap Radar auto-reveals radar
    assert.equal(env.document.getElementById('radarCard').classList.contains('hidden'), true);
    env.document.getElementById('btnToggleRadarEdit').click();
    assert.equal(env.document.getElementById('radarCard').classList.contains('hidden'), false, 'Tap Radar must reveal hidden radar');
    assert.equal(env.dev.getState().activeTab, 'play');

    env.dev.setPlayer({ x: -6, y: -6 });
    env.document.getElementById('safeSpotNameInput').value = 'Living Room';
    env.document.getElementById('safeSpotRadiusSlider').value = '2.0';
    env.document.getElementById('btnAddSafeSpot').click();
    env.dev.setPlayer({ x: 0, y: 0 });
    env.document.getElementById('btnRespawn').click();
    for (const tg of env.dev.getState().targets) {
      const distToSpot = Math.hypot(tg.x - (-6), tg.y - (-6));
      assert.ok(distToSpot <= 2.05, `Target spawned at ${distToSpot}m outside 2.0m Safe Spot`);
    }
    env.cleanup();
  });
});

describe('4. Complete 4-Step Tutorial Journey, Pause/Resume Resilience & Skip', () => {
  it('walks through Steps 1 -> 2 -> 3 -> 4, survives pause/resume mid-timers, supports Repeat Instruction, and handles wrong answers kindly', () => {
    const env = createGameEnv();
    env.dev.actions.enableSim();
    env.document.getElementById('chkComputerControls').click();
    const langSelect = env.document.getElementById('langSelect');
    langSelect.value = 'en';
    langSelect.dispatchEvent({ type: 'change', target: langSelect });

    env.document.getElementById('btnTutorial').click();
    assert.equal(env.dev.getState().tutorialStep, 1);
    assert.equal(env.document.getElementById('tutorialCard').classList.contains('hidden'), false);

    // Turning away (left) must NOT advance Step 1
    env.document.getElementById('btnTurnLeft').click();
    assert.equal(env.dev.getState().tutorialStep, 1);

    // Repeat Instruction button: in Game TTS mode (#chkSrMode OFF), #srLive stays silent (no double-talk!);
    // in Screen Reader Only mode (#chkSrMode ON), #srLive mutates distinctly on repeated clicks so VoiceOver re-speaks!
    const srEl = env.document.getElementById('srLive');
    assert.equal(srEl.getAttribute('role'), 'status');
    env.document.getElementById('btnRepeatTutorial').click();
    assert.equal(srEl.textContent, '', 'Game TTS mode must keep #srLive empty so VoiceOver does not talk over built-in TTS');
    env.document.getElementById('chkSrMode').click();
    env.document.getElementById('btnRepeatTutorial').click();
    const firstSr = srEl.textContent;
    assert.ok(firstSr.includes('Step 1'));
    env.document.getElementById('btnRepeatTutorial').click();
    const secondSr = srEl.textContent;
    assert.ok(secondSr.includes('Step 1'));
    assert.notEqual(firstSr, secondSr, 'Repeated instructions must mutate #srLive distinctly so VoiceOver re-speaks them');
    env.document.getElementById('chkSrMode').click();
    assert.equal(srEl.textContent, '', 'Unchecking Screen Reader Only must clear #srLive');

    // Turn right to face 90 deg East -> automatically advances to Step 2
    env.dev.setPlayer({ heading: 90 });
    assert.equal(env.dev.getState().tutorialStep, 2);

    // Stepping backward away from the creature must NOT advance Step 2
    env.document.getElementById('btnWalkBack').click();
    assert.equal(env.dev.getState().tutorialStep, 2);

    // Press Hint -> schedules transition to Step 3; pause & resume mid-timer must NOT strand tutorial!
    env.document.getElementById('btnAnnounce').click();
    env.dev.advanceTime(800);
    env.dev.actions.pause();
    assert.equal(env.dev.getState().running, false);
    assert.equal(env.dev.getState().tutorialPendingAction, 'step3');
    env.dev.actions.start();
    assert.equal(env.dev.getState().tutorialStep, 3, 'Resuming after pausing during Step 2->3 timer must advance to Step 3');

    // Walk forward until within 2.2m Phone tutorial capture radius -> advances to Step 4
    while (env.dev.getState().tutorialStep === 3) {
      env.document.getElementById('btnWalkFwd').click();
    }
    assert.equal(env.dev.getState().tutorialStep, 4);

    // Open riddle and submit a WRONG answer first -> Cricket stays right next to child!
    env.document.getElementById('btnInteract').click();
    const riddle1 = env.dev.getState().activeRiddle;
    assert.ok(riddle1);
    env.dev.actions.answerRiddle((riddle1.correct + 1) % riddle1.choices.length);
    assert.equal(env.dev.getState().tutorialStep, 4);
    assert.ok(env.dev.getState().targets[0].dist <= 4.5, 'Tutorial wrong answer must keep creature in catch range');

    // Re-open riddle, submit CORRECT answer, pause & resume during 2600ms completion fanfare -> completes cleanly!
    env.document.getElementById('btnInteract').click();
    const riddle2 = env.dev.getState().activeRiddle;
    env.dev.actions.answerRiddle(riddle2.correct);
    env.dev.advanceTime(600);
    env.dev.actions.pause();
    assert.equal(env.dev.getState().tutorialPendingAction, 'finish');
    env.dev.actions.start();
    assert.equal(env.dev.getState().tutorialStep, 0, 'Tutorial must finish cleanly after pause/resume');
    assert.equal(env.document.getElementById('tutorialCard').classList.contains('hidden'), true);
    assert.ok(env.dev.getState().targets.length >= 1, 'Real park adventure targets must spawn after tutorial');

    // Skipping tutorial from any step cleans up cleanly
    for (const stepToSkip of [1, 2, 3, 4]) {
      env.document.getElementById('btnTutorial').click();
      if (stepToSkip >= 2) env.dev.setPlayer({ heading: 90 });
      if (stepToSkip >= 3) { env.document.getElementById('btnAnnounce').click(); env.dev.advanceTime(2400); }
      if (stepToSkip >= 4) env.dev.walkTowardCreature(0, 10);
      assert.equal(env.dev.getState().tutorialStep, stepToSkip);
      env.document.getElementById('btnSkipTutorial').click();
      assert.equal(env.dev.getState().tutorialStep, 0);
      assert.equal(env.document.getElementById('tutorialCard').classList.contains('hidden'), true);
    }
    env.cleanup();
  });
});

describe('5. Controls, Tabs, Settings Persistence & Corrupt Storage Resilience', () => {
  it('exercises tabs, accordions, sliders, selects, toggles, routes, and persists cleanly across reload', () => {
    const env = createGameEnv();
    const doc = env.document;

    // Keyboard arrow navigation across top-level tabs + Escape back to Play
    const tabList = doc.getElementById('mainTabList');
    tabList.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
    assert.equal(env.dev.getState().activeTab, 'collection');
    assert.equal(doc.getElementById('tabCollection').getAttribute('aria-selected'), 'true');
    assert.equal(doc.getElementById('panelCollection').hidden, false);
    assert.equal(doc.getElementById('panelPlay').hidden, true);

    tabList.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
    assert.equal(env.dev.getState().activeTab, 'settings');
    doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(env.dev.getState().activeTab, 'play');

    // Verify flat collapsed-by-default Settings hierarchy (7 top-level sections, Advanced promoted out of General)
    env.dev.actions.switchTab('settings');
    const secVoiceA11y = doc.getElementById('secVoiceA11y');
    const secIndoor = doc.getElementById('secIndoor');
    const secGps = doc.getElementById('secGps');
    const secGeneral = doc.getElementById('secGeneral');
    const secUpdates = doc.getElementById('secUpdates');
    const secAdvanced = doc.getElementById('secAdvanced');
    const secGuide = doc.getElementById('secGuide');
    assert.equal(secIndoor.open, false, 'Top-level Settings sections must start collapsed for fast swipe access');
    assert.equal(secGeneral.contains(secAdvanced), false, 'Advanced Settings must be a top-level peer, not nested inside General');
    assert.ok(secVoiceA11y && secUpdates && secGuide, 'Voice/A11y, Updates, and Guide top-level sections must exist');
    for (const det of [secVoiceA11y, secGeneral, secIndoor, secGps, secUpdates, secAdvanced, secGuide]) {
      const sumEl = det.children[0];
      if (!det.open) sumEl.click();
      assert.equal(det.open, true);
    }

    doc.getElementById('langSelect').value = 'da';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
    doc.getElementById('diffSelect').value = 'medium';
    doc.getElementById('diffSelect').dispatchEvent({ type: 'change', target: doc.getElementById('diffSelect') });
    doc.getElementById('volSlider').value = '0.6';
    doc.getElementById('volSlider').dispatchEvent({ type: 'input', target: doc.getElementById('volSlider') });
    doc.getElementById('volSlider').dispatchEvent({ type: 'change', target: doc.getElementById('volSlider') });
    doc.getElementById('chkHighContrast').click();
    assert.equal(doc.body.classList.contains('high-contrast'), true);

    // Save a custom route and verify Load/Delete controls
    doc.getElementById('routeNameInput').value = 'Fælledparken';
    doc.getElementById('btnSaveRoute').click();
    const routeBtns = doc.getElementById('routeList').querySelectorAll('button');
    assert.equal(routeBtns.length, 2);
    assert.ok(env.computeAccessibleName(routeBtns[0]).includes('Fælledparken'));

    // Reload with saved localStorage and verify settings persisted without loss
    const savedMap = Object.fromEntries(env.storage._map.entries());
    env.cleanup();

    const reloaded = createGameEnv({ initialStorage: savedMap });
    assert.equal(reloaded.dev.getState().lang, 'da');
    assert.equal(reloaded.dev.getState().difficulty, 'medium');
    assert.equal(reloaded.document.getElementById('volSlider').value, '0.6');
    assert.equal(reloaded.document.body.classList.contains('high-contrast'), true);
    assert.equal(reloaded.document.getElementById('routeList').querySelectorAll('button').length, 2);
    reloaded.cleanup();
  });

  it('recovers cleanly from corrupt, null, non-array, NaN, and QuotaExceeded localStorage states', () => {
    const corruptCases = [
      {
        soundseekers_prefs_v1: '{broken_json',
        soundseekers_collection_v1: 'null',
        soundseekers_routes_v1: '{}',
        soundseekers_score_v1: '"not_an_object"',
        soundseekers_osm_cache_v1: 'null'
      },
      {
        soundseekers_prefs_v1: JSON.stringify({
          lang: 'xx_invalid',
          playRadiusM: null,
          volume: -99,
          indoorRadiusM: 9999,
          indoorCatchRadiusM: 0.01,
          safeSpots: [null, { x: 'bad', y: 2, radius: 3 }, { name: 'Valid', x: 1, y: 2, radius: 3 }]
        }),
        soundseekers_collection_v1: JSON.stringify({ counts: 'invalid', total: -50 }),
        soundseekers_routes_v1: JSON.stringify([null, { name: 'BadTargets', targets: 'not_array' }, { name: 'Good', radius: 30, targets: [{ id: 'owl', x: 5, y: 5 }, { id: 'owl', x: null, y: 2 }] }]),
        soundseekers_score_v1: JSON.stringify({ bestScore: -100, bestLevel: 99 })
      }
    ];

    for (const initialStorage of corruptCases) {
      const env = createGameEnv({ initialStorage, storageQuotaError: true });
      const st = env.dev.getState();
      assert.ok(['is', 'en', 'da'].includes(st.lang));
      assert.ok(Number.isFinite(st.playRadiusM) && st.playRadiusM >= 12 && st.playRadiusM <= 250);
      assert.ok(Number.isFinite(st.indoorRadiusM) && st.indoorRadiusM >= 2 && st.indoorRadiusM <= 20);
      assert.ok(Number.isFinite(st.indoorCatchRadiusM) && st.indoorCatchRadiusM >= 0.8 && st.indoorCatchRadiusM <= 1.5);
      env.dev.actions.switchTab('collection');
      env.dev.actions.switchTab('settings');
      env.dev.actions.start();
      env.cleanup();
    }
  });
});

describe('6. Screen-Reader Accessible Names & Gameplay Edge Cases', () => {
  it('ensures every interactive control has a clean, non-empty accessible name with zero decorative emoji noise', () => {
    const env = createGameEnv({
      initialStorage: {
        soundseekers_collection_v1: JSON.stringify({ counts: { cricket: 2, puffin: 1 }, total: 3 })
      }
    });
    const doc = env.document;
    // Add a safe spot and a route so dynamic list buttons are also audited
    doc.getElementById('safeSpotNameInput').value = 'Stofa';
    doc.getElementById('btnAddSafeSpot').click();
    doc.getElementById('routeNameInput').value = 'Klambratún';
    doc.getElementById('btnSaveRoute').click();
    env.dev.actions.switchTab('collection');
    env.dev.actions.switchTab('settings');

    const controls = doc.querySelectorAll('button, select, input, summary');
    assert.ok(controls.length >= 40, `Expected at least 40 interactive controls, found ${controls.length}`);

    for (const el of controls) {
      const name = env.computeAccessibleName(el);
      assert.ok(name.length > 0, `Control <${el.tagName.toLowerCase()} id="${el.id}"> is missing an accessible name`);
      assert.equal(
        DECORATIVE_EMOJI_RE.test(name),
        false,
        `Control <${el.tagName.toLowerCase()} id="${el.id}"> leaked decorative symbol in accessible name: "${name}"`
      );
    }

    // Check difficulty <option> strings do not contain colored circle emojis
    for (const opt of doc.getElementById('diffSelect').options) {
      assert.equal(DECORATIVE_EMOJI_RE.test(opt.textContent), false, `Difficulty option leaked emoji: ${opt.textContent}`);
    }

    // Check live regions and zero programmatic blur
    assert.equal(doc.getElementById('srLive').getAttribute('aria-live'), 'polite');
    assert.equal(doc.getElementById('logBox').getAttribute('aria-live'), null);
    assert.equal(doc._blurCount, 0, 'Settings/controls must never call .blur() which drops VoiceOver focus');
    env.cleanup();
  });

  it('handles 0 creatures, 5 creatures, 0m on-top encounters, 200m far encounters, rapid repeated clicks, mid-riddle language switch, and collection tab audio cleanup', () => {
    const env = createGameEnv({
      initialStorage: {
        soundseekers_collection_v1: JSON.stringify({ counts: { cricket: 1 }, total: 1 })
      }
    });
    const doc = env.document;
    env.dev.actions.start();

    // 1. Zero creatures on map
    env.dev.setCreatures([]);
    env.dev.actions.hint();
    env.dev.actions.interact();
    assert.equal(doc.getElementById('btnInteract').disabled, true);

    // 2. Five simultaneous creatures + 200m far encounter + 0m on-top encounter
    env.dev.setCreatures([
      { id: 'cricket', x: 0, y: 0, noTimeout: true },
      { id: 'frog', x: 0, y: 200, noTimeout: true },
      { id: 'owl', x: -25, y: 15, noTimeout: true },
      { id: 'puffin', x: 30, y: -10, noTimeout: true },
      { id: 'fox', x: -15, y: -25, noTimeout: true }
    ]);
    env.dev.advanceTime(500);
    assert.equal(doc.getElementById('btnInteract').disabled, false, '0m encounter must be immediately catchable');

    // 3. Rapid repeated clicks on Start/Hint/Interact/Tabs + mid-riddle language switch
    doc.getElementById('chkRiddlesEnabled').click();
    for (let i = 0; i < 6; i++) doc.getElementById('btnInteract').click();
    assert.ok(env.dev.getState().activeRiddle, 'Rapid clicks on Interact must open a single clean riddle');
    // Choices must start neutral (no aria-pressed="true")
    const choiceBtns = doc.getElementById('riddleChoices').querySelectorAll('button');
    assert.equal(choiceBtns[0].getAttribute('aria-pressed'), null);

    // Switch language mid-riddle -> riddle text & choices update immediately to English
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
    assert.equal(env.dev.getState().lang, 'en');
    assert.ok(doc.getElementById('riddleQuestion').textContent.length > 5);

    // 4. Collection preview audio stops cleanly when switching away from Collection tab
    env.dev.actions.switchTab('collection');
    const playSoundBtn = doc.getElementById('collectionGrid').querySelector('button');
    assert.ok(playSoundBtn);
    playSoundBtn.click();
    env.dev.advanceTime(1000);
    env.dev.actions.switchTab('play');
    assert.equal(env.dev.audio.inspect().isVoiceSpeaking, false, 'Leaving Collection tab must stop collection fact preview voice');
    env.cleanup();
  });
});

describe('7. Phone Simulator Touch/Pointer Gestures, Riddle Swipes & Headset Controls', () => {
  it('handles Phone Simulator swipes, turn-step increments, 2-finger double-tap rescue, and disables riddle swipes in Screen Reader mode', () => {
    const env = createGameEnv();
    const doc = env.document;
    doc.getElementById('btnSimMode').click();
    assert.equal(env.dev.getState().mode, 'sim');
    const pad = doc.getElementById('phoneSwipeSurface');

    // Change turn increment to 30 deg
    const turnSel = doc.getElementById('simTurnStepSelect');
    turnSel.value = '30';
    turnSel.dispatchEvent({ type: 'change', target: turnSel });

    // Swipe right on phone simulator -> auto-starts game and turns +30 deg
    pad.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 100, clientY: 150 }] });
    pad.dispatchEvent({ type: 'touchend', touches: [], changedTouches: [{ clientX: 180, clientY: 150 }] });
    assert.equal(env.dev.getState().running, true);
    assert.equal(env.dev.getState().player.heading, 30);

    // Pointer drag up -> walks forward
    const prevY = env.dev.getState().player.y;
    pad.dispatchEvent({ type: 'pointerdown', pointerType: 'mouse', clientX: 150, clientY: 200 });
    pad.dispatchEvent({ type: 'pointerup', pointerType: 'mouse', clientX: 150, clientY: 120 });
    assert.ok(env.dev.getState().player.y > prevY);

    // Place creature within catch range, enable riddles, and trigger 2-finger double-tap on phone pad
    doc.getElementById('chkRiddlesEnabled').click();
    env.dev.spawnEncounter({ creatureId: 'owl', distM: 1.5, bearingRelDeg: 0 });
    pad.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 100, clientY: 100 }, { clientX: 140, clientY: 100 }] });
    pad.dispatchEvent({ type: 'touchend', touches: [], changedTouches: [{ clientX: 100, clientY: 100 }] });
    env.dev.advanceTime(200);
    pad.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 100, clientY: 100 }, { clientX: 140, clientY: 100 }] });
    pad.dispatchEvent({ type: 'touchend', touches: [], changedTouches: [{ clientX: 100, clientY: 100 }] });
    assert.ok(env.dev.getState().activeRiddle, 'Two-finger double-tap must open riddle');

    // With Screen Reader Mode ON, swiping on riddle card must NOT submit an answer accidentally
    doc.getElementById('chkSrMode').click();
    env.dev.advanceTime(800);
    const riddleCard = doc.getElementById('riddleCard');
    riddleCard.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 180, clientY: 150 }] });
    riddleCard.dispatchEvent({ type: 'touchend', touches: [], changedTouches: [{ clientX: 60, clientY: 150 }] });
    assert.ok(env.dev.getState().activeRiddle, 'Screen Reader Mode must block accidental swipe submission on riddle card');
    env.cleanup();
  });

  it('supports Hands-Free (default ON) and Pause-Safe headset buttons, iOS media anchor, seek fallback, and 1200ms post-riddle lockout', () => {
    const env = createGameEnv();
    env.dev.actions.enableSim();
    const doc = env.document;
    const hs = doc.getElementById('headsetModeSelect');
    const anchor = doc.getElementById('mediaAnchor');
    assert.equal(hs.value, 'handsfree', 'Headset media controls must default to handsfree (ON by default)');
    assert.equal(anchor.classList.contains('hidden'), false, 'mediaAnchor must not use display:none so iOS Safari Now Playing claims it');
    env.dev.actions.start();
    assert.ok(anchor.src && anchor.src.length > 10, 'Starting game in handsfree mode must populate mediaAnchor src');
    doc.getElementById('chkRiddlesEnabled').click();
    env.dev.spawnEncounter({ creatureId: 'puffin', distM: 1.5, bearingRelDeg: 0 });

    // Single click in hands-free mode opens riddle
    env.dev.advanceTime(600);
    assert.equal(env.dev.actions.headset('single', 'pause'), true);
    const riddle = env.dev.getState().activeRiddle;
    assert.ok(riddle);

    // Extra click within 1200ms lockout must NOT accidentally submit choice #1
    env.dev.advanceTime(500);
    assert.equal(env.dev.actions.headset('single', 'pause'), false);
    assert.ok(env.dev.getState().activeRiddle);

    // Double click (including seekforward fallback) cycles selection to correct choice, then after 1200ms single click submits it
    while (env.dev.getState().activeRiddle.selectedIdx !== riddle.correct) {
      env.dev.advanceTime(500);
      env.dev.actions.headset('double', 'seekforward');
    }
    env.dev.advanceTime(1300);
    assert.equal(env.dev.actions.headset('single', 'pause'), true);
    assert.equal(env.dev.getState().activeRiddle, null);
    assert.equal(env.dev.getState().catchesTotal, 1);

    // Pausing in hands-free releases OS Now Playing cleanly so music/podcasts work while paused
    env.dev.actions.pause();
    assert.equal(env.navigator.mediaSession.playbackState, 'none', 'Pausing in handsfree must release Now Playing cleanly');
    env.dev.actions.start();

    // Pause-safe mode: single click pauses game
    hs.value = 'pausesafe';
    hs.dispatchEvent({ type: 'change', target: hs });
    env.dev.advanceTime(600);
    assert.equal(env.dev.actions.headset('single', 'pause'), true);
    assert.equal(env.dev.getState().running, false);
    env.cleanup();
  });
});

describe('8. Level Progression, Escape Timers, Calm Mode, Call-Home, Boundary Alert & O&M Export', () => {
  it('auto-levels to Level 2 unlocking riddles, pauses timers in Call-Home/Calm Mode, alerts at indoor/outdoor boundaries, and exports O&M data', async () => {
    const env = createGameEnv();
    env.dev.actions.enableSim();
    const doc = env.document;
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
    env.dev.actions.start();

    // Catch creatures on Level 1 (no riddles) until reaching Level 2 (>= 350 pts)
    while (env.dev.getState().level < 2) {
      env.dev.spawnEncounter({ creatureId: 'bee', distM: 1.0, bearingRelDeg: 0, noTimeout: false });
      env.dev.actions.interact();
    }
    assert.equal(env.dev.getState().level, 2);
    assert.equal(env.dev.getState().riddlesActive, true, 'Reaching Level 2 must auto-unlock riddles');
    assert.equal(doc.getElementById('victoryCard').classList.contains('hidden'), false);
    // Dismiss level banner automatically after 8s
    env.dev.advanceTime(8500);
    assert.equal(doc.getElementById('victoryCard').classList.contains('hidden'), true);

    // Call-Home pauses creature elapsedSec timer
    env.dev.spawnEncounter({ creatureId: 'fox', distM: 15, bearingRelDeg: 45, noTimeout: false });
    const elapsedBefore = env.dev.getState().targets[0].elapsedSec;
    env.dev.actions.callHome();
    assert.equal(env.dev.getState().callHomeActive, true);
    env.dev.advanceTime(3000);
    assert.equal(env.dev.getState().targets[0].elapsedSec, elapsedBefore, 'Call-Home must pause catch timers');
    env.dev.actions.callHome();
    assert.equal(env.dev.getState().callHomeActive, false);

    // Hard difficulty escape vs Calm Mode protection
    doc.getElementById('diffSelect').value = 'hard';
    doc.getElementById('diffSelect').dispatchEvent({ type: 'change', target: doc.getElementById('diffSelect') });
    env.dev.spawnEncounter({ creatureId: 'frog', distM: 20, bearingRelDeg: 0, noTimeout: false });
    const limitSec = env.dev.getState().targets[0].timeLimitSec;
    env.dev.advanceTime((limitSec + 2) * 1000, 200);
    assert.equal(env.dev.getState().roundEscapes, 1, 'Hard difficulty target must escape when timer expires');

    // Calm Cane-Safe Mode prevents escape even past timeLimitSec
    doc.getElementById('chkCalmMode').click();
    env.dev.spawnEncounter({ creatureId: 'chime', distM: 20, bearingRelDeg: 0, noTimeout: false });
    const calmLimit = env.dev.getState().targets[0].timeLimitSec;
    env.dev.advanceTime((calmLimit + 5) * 1000, 200);
    assert.equal(env.dev.getState().roundEscapes, 1, 'Calm Mode must never let creatures escape');

    // SAF-001: Indoor boundary safety warning triggers at the exact configured indoorRadiusM (no 115% outward enlargement)
    await env.dev.actions.enableIndoor(true);
    for (let t = 0; t < 9000; t += 250) {
      env.window.dispatchEvent({ type: 'devicemotion', accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
      env.dev.advanceTime(250);
    }
    env.dev.setPlayer({ x: 0, y: 6.5 }); // > 5.0m
    env.dev.advanceTime(200);
    assert.ok(/edge of your indoor play area|outside the play area/i.test(env.dev.audio.inspect().lastSpokenText), 'Indoor boundary warning must fire outside indoor circle');

    // Copy O&M report & Reset Score
    doc.getElementById('btnCopyOm').click();
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(env.navigator._copied && env.navigator._copied.includes('Walk:'));
    doc.getElementById('btnResetScore').click();
    assert.equal(env.dev.getState().level, 1);
    assert.equal(env.dev.getState().score, 0);
    env.cleanup();
  });
});

describe('9. Complete Creature Riddle & Embedded Audio Key Coverage Audit', () => {
  it('verifies every riddle across all 7 creatures, 3 languages, and 3 tiers has valid choices and embedded TTS audio', () => {
    const bundle = loadAudioBundle();
    const env = createGameEnv();
    const doc = env.document;
    doc.getElementById('chkRiddlesEnabled').click();
    env.dev.actions.start();

    const creatureIds = ['cricket', 'frog', 'chime', 'owl', 'puffin', 'fox', 'bee'];
    let checkedRiddles = 0;
    for (const lang of ['is', 'en', 'da']) {
      doc.getElementById('langSelect').value = lang;
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      for (const diff of ['easy', 'medium', 'hard']) {
        doc.getElementById('diffSelect').value = diff;
        doc.getElementById('diffSelect').dispatchEvent({ type: 'change', target: doc.getElementById('diffSelect') });
        for (const cid of creatureIds) {
          assert.ok(bundle.sfx[cid], `Missing SFX for ${cid}`);
          assert.ok(bundle.tts[`${lang}|${cid}|win`], `Missing win clip for ${lang}|${cid}`);
          assert.ok(bundle.tts[`${lang}|${cid}|wrong`], `Missing wrong clip for ${lang}|${cid}`);
          assert.ok(bundle.tts[`${lang}|${cid}|fact`], `Missing fact clip for ${lang}|${cid}`);
          // Cycle through 5 riddles in this pool
          for (let i = 0; i < 5; i++) {
            env.dev.spawnEncounter({ creatureId: cid, distM: 0.6, bearingRelDeg: 0 });
            // Keep catchesTotal < 2 so Sound-Match doesn't mask standard riddles
            env.dev.actions.interact();
            const r = env.dev.getState().activeRiddle;
            assert.ok(r, `Missing riddle for ${lang}/${diff}/${cid}`);
            assert.ok(r.q && r.q.length > 5);
            assert.equal(r.choices.length, 3);
            assert.ok(r.correct >= 0 && r.correct < 3);
            assert.ok(bundle.tts[`${lang}|${cid}|${r.key}`], `Missing embedded TTS clip for ${lang}|${cid}|${r.key}`);
            checkedRiddles++;
          }
        }
      }
    }
    assert.equal(checkedRiddles, 7 * 3 * 3 * 5);
    env.cleanup();
  });
});

describe('10. Focus Restoration, Slider ValueText, Audio Test Cleanup, Puffin Riddle & Offline Service Worker', () => {
  it('relocates focus cleanly to Play controls when closing Riddle, Tutorial, Level Banner, or Settings actions', async () => {
    const env = createGameEnv();
    const doc = env.document;

    // 1. Settings action button (#btnIndoorStartCenter) hides #panelSettings -> focus moves to #btnAnnounce
    env.dev.actions.switchTab('settings');
    const indoorBtn = doc.getElementById('btnIndoorStartCenter');
    indoorBtn.focus();
    await env.dev.actions.enableIndoor(true);
    assert.equal(doc.getElementById('panelSettings').hidden, true);
    assert.equal(doc.activeElement, doc.getElementById('btnAnnounce'), 'Closing Settings via Start Indoor must move focus to Play Hint button');

    // 2. Starting Tutorial focuses #tutorialTitle; skipping Tutorial while focused inside #tutorialCard restores Play focus
    doc.getElementById('btnTutorial').click();
    assert.equal(doc.activeElement, doc.getElementById('tutorialTitle'), 'Starting Tutorial must focus Tutorial heading');
    const skipBtn = doc.getElementById('btnSkipTutorial');
    skipBtn.focus();
    skipBtn.click();
    assert.equal(doc.getElementById('tutorialCard').classList.contains('hidden'), true);
    assert.equal(doc.activeElement, doc.getElementById('btnAnnounce'), 'Skipping Tutorial must restore focus to Play Hint button');

    // 3. Answering a Riddle while focused on a choice button restores focus to Play controls (never hidden card or body)
    doc.getElementById('chkRiddlesEnabled').click();
    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 1.0, bearingRelDeg: 0 });
    env.dev.actions.interact();
    assert.equal(doc.activeElement, doc.getElementById('riddleTitle'));
    const choiceBtns = doc.getElementById('riddleChoices').querySelectorAll('button');
    const correctIdx = env.dev.getState().activeRiddle.correct;
    choiceBtns[correctIdx].focus();
    choiceBtns[correctIdx].click();
    assert.equal(doc.getElementById('riddleCard').classList.contains('hidden'), true);
    assert.equal(doc.activeElement, doc.getElementById('btnAnnounce'), 'Closing Riddle must restore focus to Play Hint button');

    // 4. Dismissing Level-Up banner while focused on #btnPlayAgain restores focus to Play controls
    if (doc.getElementById('chkHomePortal').checked) doc.getElementById('chkHomePortal').click();
    while (env.dev.getState().level < 2) {
      env.dev.spawnEncounter({ creatureId: 'frog', distM: 1.0, bearingRelDeg: 0 });
      env.dev.actions.interact();
      const idx = env.dev.getState().activeRiddle.correct;
      env.dev.actions.answerRiddle(idx);
    }
    assert.equal(doc.getElementById('victoryCard').classList.contains('hidden'), false);
    const playAgainBtn = doc.getElementById('btnPlayAgain');
    playAgainBtn.focus();
    playAgainBtn.click();
    assert.equal(doc.getElementById('victoryCard').classList.contains('hidden'), true);
    assert.equal(doc.activeElement, doc.getElementById('btnAnnounce'), 'Dismissing Level-Up card must restore focus to Play Hint button');

    // 5. Settings action while paused (#btnResetScore) moves focus to #btnStart
    env.dev.actions.pause();
    env.dev.actions.switchTab('settings');
    const resetBtn = doc.getElementById('btnResetScore');
    resetBtn.focus();
    resetBtn.click();
    assert.equal(doc.getElementById('panelSettings').hidden, true);
    assert.equal(doc.activeElement, doc.getElementById('btnStart'), 'Closing Settings while paused must focus Start button');
    env.cleanup();
  });

  it('maintains human-readable aria-valuetext on all 6 range sliders, region role on swipe pad, clean 3D test timers, and solvable Icelandic Puffin h1 riddle', async () => {
    const env = createGameEnv();
    const doc = env.document;

    // Region role on Phone Swipe Surface
    assert.equal(doc.getElementById('phoneSwipeSurface').getAttribute('role'), 'region');

    // Initial aria-valuetext on all 6 range sliders
    assert.equal(doc.getElementById('volSlider').getAttribute('aria-valuetext'), '85%');
    assert.equal(doc.getElementById('indoorRadiusSlider').getAttribute('aria-valuetext'), '5.0 m');
    assert.equal(doc.getElementById('indoorCatchSlider').getAttribute('aria-valuetext'), '1.0 m');
    assert.equal(doc.getElementById('strideSlider').getAttribute('aria-valuetext'), '0.52 m');
    assert.equal(doc.getElementById('safeSpotRadiusSlider').getAttribute('aria-valuetext'), '2.0 m');
    assert.equal(doc.getElementById('radiusSlider').getAttribute('aria-valuetext'), '35 m');

    // Live updates at min/max values
    const updates = [
      ['volSlider', '0.4', '40%'],
      ['indoorRadiusSlider', '2', '2.0 m'],
      ['indoorCatchSlider', '1.4', '1.4 m'],
      ['jumpLureSlider', '0.20', '20 cm'],
      ['jumpLureSlider', '1.50', '1.5 m'],
      ['strideSlider', '0.7', '0.70 m'],
      ['safeSpotRadiusSlider', '3.5', '3.5 m'],
      ['radiusSlider', '120', '120 m']
    ];
    for (const [id, val, expected] of updates) {
      const el = doc.getElementById(id);
      el.value = val;
      el.dispatchEvent({ type: 'input', target: el });
      assert.equal(el.getAttribute('aria-valuetext'), expected, `Slider #${id} aria-valuetext mismatch`);
    }

    // Rapid clicks on Test 3D Sound + pause cleans up scheduled timers without throwing
    const testBtn = doc.getElementById('btnTestAudio');
    testBtn.click();
    testBtn.click();
    await new Promise((r) => setTimeout(r, 10));
    env.dev.actions.start();
    env.dev.actions.pause();
    env.dev.advanceTime(1500, 150);

    // Verify Icelandic Puffin hard riddle h1 is the solvable Sailboat riddle matching English & Danish
    doc.getElementById('langSelect').value = 'is';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
    doc.getElementById('diffSelect').value = 'hard';
    doc.getElementById('diffSelect').dispatchEvent({ type: 'change', target: doc.getElementById('diffSelect') });
    doc.getElementById('chkRiddlesEnabled').click();
    env.dev.actions.start();

    let foundH1 = null;
    for (let i = 0; i < 15 && !foundH1; i++) {
      env.dev.spawnEncounter({ creatureId: 'puffin', distM: 1.0, bearingRelDeg: 0 });
      env.dev.actions.interact();
      const r = env.dev.getState().activeRiddle;
      if (r.key === 'h1') foundH1 = r;
    }
    assert.ok(foundH1, 'Must find puffin/is/hard/h1 riddle');
    assert.ok(foundH1.q.includes('segl'), `Expected sailboat riddle in Icelandic, got: ${foundH1.q}`);
    assert.equal(foundH1.choices[0], 'Seglbátur');
    assert.equal(foundH1.correct, 0);
    env.cleanup();
  });

  it('verifies sw.js caches same-origin GET assets, serves query-string offline navigation from cache, and returns 503 Response on uncached offline misses', async () => {
    const vm = require('node:vm');
    const swCode = fs.readFileSync(path.resolve(__dirname, '..', 'docs', 'sw.js'), 'utf8');
    const appCacheName = swCode.match(/const CACHE_NAME = '([^']+)'/)[1];
    const audioCacheName = swCode.match(/const AUDIO_CACHE_NAME = '([^']+)'/)[1];
    const store = new Map();
    const listeners = {};
    let networkOnline = true;

    class MockResponse {
      constructor(body, init = {}) {
        this.body = body;
        this.status = init.status || 200;
        this.statusText = init.statusText || 'OK';
        this.ok = this.status >= 200 && this.status < 300;
      }
      clone() {
        return new MockResponse(this.body, { status: this.status, statusText: this.statusText });
      }
      async text() {
        return String(this.body || '');
      }
      async json() {
        return JSON.parse(String(this.body || 'null'));
      }
    }

    const normalizeKey = (reqOrUrl, ignoreSearch = false) => {
      const raw = typeof reqOrUrl === 'string' ? reqOrUrl : reqOrUrl.url;
      const u = new URL(raw, 'http://localhost:8767/');
      if (ignoreSearch) u.search = '';
      return u.href;
    };

    const namedStores = new Map();
    const deletedCaches = [];
    const getStore = (name) => {
      if (!namedStores.has(name)) namedStores.set(name, new Map());
      return namedStores.get(name);
    };
    const makeCacheObj = (name) => {
      const store = getStore(name);
      return {
        async add(url) {
          store.set(normalizeKey(url), new MockResponse(`cached:${url}`, { status: 200 }));
        },
        async put(req, res) {
          store.set(normalizeKey(req), res);
        },
        async match(req, opts = {}) {
          return store.get(normalizeKey(req, Boolean(opts.ignoreSearch))) || undefined;
        }
      };
    };

    let fetchDelayMs = 0;
    const sandbox = {
      URL,
      Response: MockResponse,
      Promise,
      setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 40)),
      clearTimeout,
      self: {
        location: new URL('http://localhost:8767/sw.js'),
        skipWaiting: () => Promise.resolve(),
        clients: { claim: () => Promise.resolve() },
        addEventListener(type, fn) { listeners[type] = fn; }
      },
      caches: {
        open: async (name) => makeCacheObj(name),
        keys: async () => ['old-cache', 'hljodleit-pwa-v3', ...namedStores.keys()],
        delete: async (name) => { deletedCaches.push(name); namedStores.delete(name); return true; },
        match: async (req, opts = {}) => {
          for (const store of namedStores.values()) {
            const hit = store.get(normalizeKey(req, Boolean(opts.ignoreSearch)));
            if (hit) return hit;
          }
          return undefined;
        }
      },
      fetch: async (req) => {
        fetchCount++;
        if (fetchDelayMs > 0) await new Promise((r) => setTimeout(r, fetchDelayMs));
        if (!networkOnline) throw new Error('Offline');
        const u = typeof req === 'string' ? req : req.url;
        if (u.endsWith('manifest.json')) {
          return new MockResponse(JSON.stringify({ name: 'Hljóðleit', start_url: './index.html' }), { status: 200 });
        }
        if (/audio_.*\.json/i.test(u)) {
          return new MockResponse(JSON.stringify({ tts: { 'is|sys|ok': 'AAAA' }, sfx: { chime: 'AAAA' } }), { status: 200 });
        }
        if (u.endsWith('/') || u.endsWith('/index.html') || u === './' || u === './index.html') {
          return new MockResponse(`live:<!doctype html><html><title>Hljóðleit</title><body>${' '.repeat(220)}<div id="mainPlayCard"></div><div id="srLive"></div><!-- ${u} --></body></html>`, { status: 200 });
        }
        return new MockResponse(`live:${u}`, { status: 200 });
      }
    };
    let fetchCount = 0;

    vm.runInNewContext(swCode, sandbox);

    // Trigger install to populate core precache (must NOT precache 35MB audio_bundle.json during install)
    let installPromise;
    listeners.install({ waitUntil: (p) => { installPromise = p; } });
    await installPromise;

    // Helper to dispatch fetch event
    const dispatchFetch = async (request) => {
      let responded = null;
      listeners.fetch({
        request,
        respondWith(p) { responded = p; }
      });
      return responded ? await responded : null;
    };

    // 1. Cross-origin POST/GET requests are ignored cleanly (not intercepted)
    const crossOrigin = await dispatchFetch({ method: 'POST', url: 'https://overpass-api.de/api/interpreter', mode: 'cors' });
    assert.equal(crossOrigin, null, 'Cross-origin POST must bypass service worker');

    // 1b. Split per-language audio packs (audio_is.json, audio_sfx.json) are served cache-first from AUDIO_CACHE_NAME and survive activate cleanup
    const firstAudio = await dispatchFetch({ method: 'GET', url: 'http://localhost:8767/audio_is.json', mode: 'cors' });
    assert.ok(firstAudio && firstAudio.ok);
    const countAfterFirst = fetchCount;
    const secondAudio = await dispatchFetch({ method: 'GET', url: 'http://localhost:8767/audio_is.json', mode: 'cors' });
    assert.ok(secondAudio && secondAudio.ok);
    assert.equal(fetchCount, countAfterFirst, 'Cached audio_is.json must be served cache-first with 0 network fetches');

    // Activate deletes obsolete app caches while preserving the separate AUDIO_CACHE_NAME
    let activatePromise;
    listeners.activate({ waitUntil: (p) => { activatePromise = p; } });
    await activatePromise;
    assert.ok(deletedCaches.includes('hljodleit-pwa-v3'), 'Obsolete Hljóðleit caches must be cleaned up on activate');
    assert.ok(!deletedCaches.includes('old-cache'), 'Foreign same-origin caches must NOT be deleted on activate');
    assert.ok(namedStores.has(audioCacheName), 'Separate audio cache must be preserved across activate');
    assert.ok(!namedStores.get(appCacheName).has('http://localhost:8767/audio_is.json'), 'App shell cache must not duplicate audio_is.json');

    // 2. Offline navigation with query string (?devsim=1 or ?lang=en) resolves cached index shell
    networkOnline = false;
    const navRes = await dispatchFetch({ method: 'GET', url: 'http://localhost:8767/index.html?lang=en', mode: 'navigate' });
    assert.ok(navRes && navRes.ok, 'Offline query-string navigation must resolve cached HTML');

    const rootNavRes = await dispatchFetch({ method: 'GET', url: 'http://localhost:8767/unknown-subroute', mode: 'navigate' });
    assert.ok(rootNavRes && rootNavRes.ok, 'Offline navigation fallback must serve ./index.html');

    // 3. Offline uncached non-navigation GET returns a valid 503 Response (never undefined)
    const missRes = await dispatchFetch({ method: 'GET', url: 'http://localhost:8767/missing-icon.png', mode: 'no-cors' });
    assert.ok(missRes instanceof MockResponse, 'Uncached offline asset must return a Response instance');
    assert.equal(missRes.status, 503);

    // 4. Slow / hanging network falls back to cached response after NETWORK_TIMEOUT_MS and refreshes cache in background
    networkOnline = true;
    fetchDelayMs = 120;
    const t0 = Date.now();
    const slowRes = await dispatchFetch({ method: 'GET', url: 'http://localhost:8767/index.html', mode: 'navigate' });
    const elapsedMs = Date.now() - t0;
    assert.ok(slowRes && slowRes.ok, 'Slow network must resolve cached app shell');
    assert.ok(String(slowRes.body || '').includes('id="mainPlayCard"') || String(slowRes.body || '').startsWith('cached:'), `Expected cached fallback on slow network, got: ${slowRes.body}`);
    assert.ok(elapsedMs < 110, `Timeout fallback should resolve before slow 120 ms network, took ${elapsedMs} ms`);
    await new Promise((r) => setTimeout(r, 140));
    const refreshedEntry = namedStores.get(appCacheName).get('http://localhost:8767/index.html');
    assert.ok(refreshedEntry && String(refreshedEntry.body || '').startsWith('live:'), 'Background network completion must refresh CACHE_NAME');
    fetchDelayMs = 0;
  });
});

describe('11. Indoor Default Boot, Top Mode Checkboxes, iPhone Swipes, Indoor Tutorial & 3D PDR Engine', () => {
  it('starts in Indoor Mode by default, switches modes via top checkboxes, and hides computer controls unless enabled in Settings', async () => {
    const env = createGameEnv();
    const doc = env.document;

    // 1. Default boot state is Indoor Mode with only Indoor & Outdoor checkboxes on the Home screen
    const bootState = env.dev.getState();
    assert.equal(bootState.mode, 'indoor');
    assert.equal(bootState.activeRadiusM, 5.0);
    assert.equal(doc.getElementById('chkModeIndoor').checked, true);
    assert.equal(doc.getElementById('chkModePhone'), null, 'Phone checkbox must be removed from the Home screen');
    assert.equal(doc.getElementById('chkModeOutdoor').checked, false);
    assert.equal(doc.getElementById('simControls').classList.contains('hidden'), true);
    assert.equal(doc.getElementById('phoneSimPad').classList.contains('hidden'), true);
    assert.equal(doc.getElementById('btnHomeCheckInPlay').classList.contains('hidden'), false);
    assert.equal(doc.getElementById('btnBeckon').classList.contains('hidden'), false);

    // Clicking already-active Indoor checkbox keeps Indoor checked
    doc.getElementById('chkModeIndoor').click();
    assert.equal(doc.getElementById('chkModeIndoor').checked, true);
    assert.equal(env.dev.getState().mode, 'indoor');

    // 2. Switching to Phone Mode via Advanced Settings button shows Phone Pad, unchecks Indoor/Outdoor, keeps computer D-pad hidden
    doc.getElementById('btnSimMode').click();
    assert.equal(env.dev.getState().mode, 'sim');
    assert.equal(doc.getElementById('chkModeIndoor').checked, false);
    assert.equal(doc.getElementById('chkModeOutdoor').checked, false);
    assert.equal(doc.getElementById('phoneSimPad').classList.contains('hidden'), false);
    assert.equal(doc.getElementById('simControls').classList.contains('hidden'), true, 'Computer D-pad must stay hidden in Phone Mode unless enabled in Settings');

    // 3. Toggling Show Computer Controls in Settings reveals computer D-pad and persists across reload
    doc.getElementById('chkComputerControls').click();
    assert.equal(doc.getElementById('simControls').classList.contains('hidden'), false);
    const saved = Object.fromEntries(env.storage._map.entries());
    const reloaded = createGameEnv({ initialStorage: saved });
    assert.equal(reloaded.dev.getState().showComputerControls, true);
    assert.equal(reloaded.document.getElementById('simControls').classList.contains('hidden'), false);
    reloaded.cleanup();

    // 4. Clicking Outdoor checkbox switches to GPS Mode and syncs checkboxes
    env.dev.permissions.set({ geolocation: 'granted' });
    doc.getElementById('chkModeOutdoor').click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(env.dev.getState().mode, 'gps');
    assert.equal(doc.getElementById('chkModeOutdoor').checked, true);
    assert.equal(doc.getElementById('chkModeIndoor').checked, false);
    env.cleanup();
  });

  it('prevents iOS scroll cancellation on Phone Mode swipes, supports continuous drag, and recovers swipes on touchcancel', () => {
    const env = createGameEnv();
    const doc = env.document;
    doc.getElementById('btnSimMode').click();
    const pad = doc.getElementById('phoneSwipeSurface');

    // 1. Vertical swipe up calls preventDefault() on touchmove (stopping iOS Safari scroll) and walks forward
    pad.dispatchEvent({ type: 'touchstart', cancelable: true, touches: [{ clientX: 150, clientY: 220 }] });
    const moveEv = { type: 'touchmove', cancelable: true, touches: [{ clientX: 150, clientY: 185 }] };
    pad.dispatchEvent(moveEv);
    assert.equal(moveEv.defaultPrevented, true, 'touchmove on phoneSwipeSurface must preventDefault to stop iOS scroll cancellation');
    pad.dispatchEvent({ type: 'touchend', cancelable: true, touches: [], changedTouches: [{ clientX: 150, clientY: 185 }] });
    assert.equal(env.dev.getState().running, true);
    const yAfterUp = env.dev.getState().player.y;
    assert.ok(yAfterUp > 1.0, `Expected forward step on vertical swipe up, got y=${yAfterUp}`);

    // 2. Short 26px horizontal flick left turns -15 deg (345 deg)
    pad.dispatchEvent({ type: 'touchstart', cancelable: true, touches: [{ clientX: 150, clientY: 150 }] });
    pad.dispatchEvent({ type: 'touchmove', cancelable: true, touches: [{ clientX: 122, clientY: 150 }] });
    pad.dispatchEvent({ type: 'touchend', cancelable: true, touches: [], changedTouches: [{ clientX: 122, clientY: 150 }] });
    assert.equal(env.dev.getState().player.heading, 345);

    // 3. Continuous 1-finger drag right across 110px fires two +15 deg turns mid-drag without double-firing on touchend
    pad.dispatchEvent({ type: 'touchstart', cancelable: true, touches: [{ clientX: 50, clientY: 150 }] });
    pad.dispatchEvent({ type: 'touchmove', cancelable: true, touches: [{ clientX: 102, clientY: 150 }] }); // +52px -> 1st turn (0 deg)
    pad.dispatchEvent({ type: 'touchmove', cancelable: true, touches: [{ clientX: 156, clientY: 150 }] }); // +54px -> 2nd turn (15 deg)
    pad.dispatchEvent({ type: 'touchend', cancelable: true, touches: [], changedTouches: [{ clientX: 160, clientY: 150 }] });
    assert.equal(env.dev.getState().player.heading, 15, 'Continuous drag must step twice and not double-fire on lift');

    // 4. Simulated iOS touchcancel after a 34px downward swipe still recovers and steps backward
    const yBeforeCancel = env.dev.getState().player.y;
    pad.dispatchEvent({ type: 'touchstart', cancelable: true, touches: [{ clientX: 150, clientY: 120 }] });
    pad.dispatchEvent({ type: 'touchmove', cancelable: true, touches: [{ clientX: 150, clientY: 154 }] });
    pad.dispatchEvent({ type: 'touchcancel', touches: [] });
    assert.ok(env.dev.getState().player.y < yBeforeCancel, 'Swipe interrupted by touchcancel must still execute from last tracked touch');
    env.cleanup();
  });

  it('completes the Tutorial in Indoor Mode using 3D gyro + walking steps even when the player walks straight in without pressing Hint', () => {
    const env = createGameEnv();
    const doc = env.document;
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });

    // Start Tutorial while in default Indoor Mode -> must STAY in Indoor Mode with a 3.0m Cricket!
    doc.getElementById('btnTutorial').click();
    let st = env.dev.getState();
    assert.equal(st.mode, 'indoor', 'Starting Tutorial in Indoor Mode must preserve Indoor Mode');
    assert.equal(st.tutorialStep, 1);
    assert.ok(Math.abs(st.targets[0].dist - 3.0) < 0.05, `Expected 3.0m indoor tutorial Cricket, got ${st.targets[0].dist}`);
    assert.equal(st.captureRadiusM, 1.25);

    // Step 1: Turn 90 deg right with phone held upright at 80 deg using 3D gyroscope -> advances to Step 2
    env.dev.sensors.turnGyro3D(90, { upright80: true });
    st = env.dev.getState();
    assert.ok(Math.abs(st.player.heading - 90) <= 5, `Expected ~90 deg upright 3D gyro heading, got ${st.player.heading}`);
    assert.equal(st.tutorialStep, 2);

    // Walk straight toward the Cricket WITHOUT pressing Hint -> must advance to Step 3 and then Step 4 (never stranded!)
    env.dev.sensors.walkIndoorSteps(2, { vertAmp: 2.4 });
    assert.equal(env.dev.getState().tutorialStep, 3, 'Walking >= 0.75m closer during Step 2 must auto-advance to Step 3');

    env.dev.sensors.walkIndoorSteps(2, { vertAmp: 2.4 });
    st = env.dev.getState();
    assert.equal(st.tutorialStep, 4, 'Reaching indoor tutorial capture radius must auto-advance to Step 4');
    assert.equal(st.riddlesActive, true, 'Riddles must always be active during Tutorial');

    // Open tutorial riddle and answer correctly -> enters Step 5 (Fairytale Portal escort indoors)!
    doc.getElementById('btnInteract').click();
    const r = env.dev.getState().activeRiddle;
    assert.ok(r, 'Tutorial catch must open the tutorial riddle');
    env.dev.actions.answerRiddle(r.correct);
    assert.equal(env.dev.getState().tutorialStep, 5, 'Indoor Tutorial must advance to Step 5 Fairytale Portal escort');
    assert.equal(env.dev.getState().carriedCreatures.length, 1);
    assert.equal(doc.getElementById('tutorialStepBadge').textContent, 'Step 5 / 5');

    // Return to Home Base (0,0) -> auto-delivers Cricket through Fairytale Portal and finishes Tutorial cleanly!
    env.dev.setPlayer({ x: 0, y: 0, heading: 270 });
    env.dev.advanceTime(2800);
    assert.equal(env.dev.getState().tutorialStep, 0);
    assert.equal(doc.getElementById('tutorialCard').classList.contains('hidden'), true);
    env.cleanup();
  });

  it('rejects screen taps & jumps in Indoor 3D PDR, scales child/Weinberg stride, preserves creatures on Home Check-In, and beckons nearby creatures', async () => {
    const env = createGameEnv();
    const doc = env.document;
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
    await env.dev.actions.enableIndoor(true);

    // 1. Screen taps and vertical jumps produce 0 false walking steps
    for (let i = 0; i < 4; i++) env.dev.sensors.tapScreen();
    assert.equal(env.dev.getState().indoorSteps, 0, 'VoiceOver screen taps must not count as steps');
    const jumpRes = env.dev.sensors.jump();
    assert.equal(jumpRes.jumps, 1, 'Airborne jump must be detected');
    assert.equal(jumpRes.steps, 0, 'Jump push-off and landing rebound must produce 0 false steps');

    // 2. Child 6-9 yr preset (0.44m) + gentle vs brisk Weinberg adaptive stride + iOS (-Z) polarity parity
    const profSel = doc.getElementById('strideProfileSelect');
    profSel.value = 'child_young';
    profSel.dispatchEvent({ type: 'change', target: profSel });
    assert.equal(env.dev.getState().strideM, 0.44);

    env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
    env.dev.sensors.walkIndoorSteps(3, { vertAmp: 1.4, intervalMs: 600 });
    const gentleStride = env.dev.getState().lastStrideM;
    env.dev.sensors.walkIndoorSteps(3, { vertAmp: 4.0, intervalMs: 420 });
    const briskStride = env.dev.getState().lastStrideM;
    assert.ok(briskStride > gentleStride, `Expected brisk Weinberg stride (${briskStride}) > gentle stride (${gentleStride})`);

    const stepsBeforeIos = env.dev.getState().indoorSteps;
    env.dev.sensors.walkIndoorSteps(5, { vertAmp: 2.4, iosPolarity: true });
    assert.equal(env.dev.getState().indoorSteps - stepsBeforeIos, 5, 'iPhone -Z gravity polarity must count exact 5 steps');

    // 3. Non-destructive Home Check-In resets player to (0,0) WITHOUT wiping active creatures!
    env.dev.setCreatures([{ id: 'owl', uid: 'keep-owl-1', x: 2.6, y: 1.2, noTimeout: true }]);
    env.dev.setPlayer({ x: 1.4, y: -0.9, heading: 65 });
    doc.getElementById('btnHomeCheckInPlay').click();
    const afterHome = env.dev.getState();
    assert.equal(afterHome.player.x, 0);
    assert.equal(afterHome.player.y, 0);
    assert.equal(afterHome.player.heading, 65, 'Position-only Home Check-In must preserve current facing direction');
    assert.equal(afterHome.targets[0].uid, 'keep-owl-1', 'Home Check-In must preserve active creatures');
    assert.equal(afterHome.targets[0].x, 2.6);

    // 4. Default Meter Hint + Simple-Words Distance Setting + Storybook Beckon Closer brings blocked creature into catch range
    env.dev.spawnEncounter({ creatureId: 'fox', distM: 1.8, bearingRelDeg: 0 });
    env.dev.actions.hint();
    assert.ok(env.dev.audio.inspect().lastSpokenText.toLowerCase().includes('2 meters'), 'Default indoor hint must report meters');
    const distSelect = doc.getElementById('distStyleSelect');
    distSelect.value = 'words';
    distSelect.dispatchEvent({ type: 'change', target: distSelect });
    env.dev.actions.hint();
    assert.ok(env.dev.audio.inspect().lastSpokenText.toLowerCase().includes('very close'), 'Simple-words mode must speak very close');
    assert.equal(doc.getElementById('btnInteract').disabled, false);
    assert.equal(doc.getElementById('btnInteract').getAttribute('aria-disabled'), 'true');

    doc.getElementById('btnBeckon').click();
    const distAfterBeckon = env.dev.getState().targets[0].dist;
    assert.ok(distAfterBeckon < 1.8, `Beckon Closer must coax creature closer (now ${distAfterBeckon.toFixed(2)}m)`);
    assert.ok(distAfterBeckon <= env.dev.getState().captureRadiusM + 0.05, 'Creature at 1.8m must step into catch range on Beckon');
    assert.equal(doc.getElementById('btnInteract').disabled, false);
    env.cleanup();
  });

  it('supports VoiceOver Phone Mode tap buttons and completes the Tutorial with Screen Reader Mode ON', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10); // activate deterministic devSim clock

    // Enable Screen Reader / VoiceOver mode + switch to Phone Mode
    doc.getElementById('chkSrMode').click();
    doc.getElementById('btnSimMode').click();
    assert.equal(env.dev.getState().mode, 'sim');
    assert.equal(doc.getElementById('phoneSimPad').classList.contains('hidden'), false);
    assert.equal(doc.getElementById('simControls').classList.contains('hidden'), true);

    // Tapping Phone Mode Right button auto-starts game and turns without requiring touch swipes
    doc.getElementById('btnPhoneTurnRight').click();
    assert.equal(env.dev.getState().running, true);
    assert.equal(env.dev.getState().player.heading, 15);
    doc.getElementById('btnPhoneWalkFwd').click();
    assert.ok(Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y) > 0.5);

    // Start Tutorial in Phone Mode -> tutorialTitle has aria-describedby="tutorialText", Step 1 is active
    doc.getElementById('btnTutorial').click();
    assert.equal(doc.getElementById('tutorialTitle').getAttribute('aria-describedby'), 'tutorialText');
    assert.equal(env.dev.getState().tutorialStep, 1);

    // Complete Step 1 -> 2 using only VoiceOver-accessible btnPhoneTurnRight taps (6 x 15 deg = 90 deg)
    for (let i = 0; i < 6; i++) doc.getElementById('btnPhoneTurnRight').click();
    assert.equal(env.dev.getState().tutorialStep, 2, 'Tapping Phone Turn Right must advance Tutorial Step 1 -> 2');

    // Complete Step 2 -> 3 -> 4 using only btnPhoneWalkFwd taps
    for (let i = 0; i < 6 && env.dev.getState().tutorialStep < 4; i++) {
      doc.getElementById('btnPhoneWalkFwd').click();
    }
    assert.equal(env.dev.getState().tutorialStep, 4, 'Tapping Phone Forward must advance Tutorial to Step 4');
    assert.equal(doc.getElementById('btnInteract').disabled, false);

    // Answer tutorial riddle -> completes cleanly
    doc.getElementById('btnInteract').click();
    const r = env.dev.getState().activeRiddle;
    assert.ok(r, 'Tutorial rescue button must open riddle');
    env.dev.actions.answerRiddle(r.correct);
    env.dev.advanceTime(2800);
    assert.equal(env.dev.getState().tutorialStep, 0);

    // Verify Indoor Tutorial updates instructions to tap/swipe text if motion permission is denied
    env.dev.permissions.set({ orientation: 'denied', motion: 'denied' });
    doc.getElementById('chkModeIndoor').click();
    await new Promise((r2) => setTimeout(r2, 20));
    doc.getElementById('btnTutorial').click();
    await new Promise((r2) => setTimeout(r2, 20));
    assert.equal(doc.getElementById('phoneSimPad').classList.contains('hidden'), false);
    assert.ok(doc.getElementById('tutorialText').textContent.includes('Hægri'), 'Denied motion in Indoor Tutorial must switch text to tap/swipe instructions');
    env.cleanup();
  });

  it('lures creatures closer on Indoor jumps using configurable jumpLureSlider (default 50 cm, range 20 cm to 1.5 m)', async () => {
    const env = createGameEnv();
    const doc = env.document;
    await env.dev.actions.enableIndoor(true);

    // 1. Verify default 50 cm (0.50 m) and slider bounds (0.20 m .. 1.50 m)
    const slider = doc.getElementById('jumpLureSlider');
    assert.equal(env.dev.getState().jumpLureM, 0.5);
    assert.equal(slider.min, '0.20');
    assert.equal(slider.max, '1.50');
    assert.equal(slider.getAttribute('aria-valuetext'), '50 cm');

    // 2. Jump with default 50 cm lures creature from 3.0 m -> 2.5 m (0 false steps)
    env.dev.spawnEncounter({ creatureId: 'owl', distM: 3.0, bearingRelDeg: 0 });
    const j1 = env.dev.sensors.jump();
    assert.equal(j1.jumps, 1);
    assert.equal(j1.steps, 0);
    assert.ok(Math.abs(env.dev.getState().targets[0].dist - 2.5) < 0.05, `Expected ~2.5m after 50cm jump lure, got ${env.dev.getState().targets[0].dist}`);

    // 3. Lower slider to 20 cm (0.20 m) -> next jump lures 2.5 m -> 2.3 m
    slider.value = '0.20';
    slider.dispatchEvent({ type: 'input', target: slider });
    slider.dispatchEvent({ type: 'change', target: slider });
    assert.equal(env.dev.getState().jumpLureM, 0.2);
    assert.equal(slider.getAttribute('aria-valuetext'), '20 cm');
    env.dev.advanceTime(1200);
    env.dev.sensors.jump();
    assert.ok(Math.abs(env.dev.getState().targets[0].dist - 2.3) < 0.05, `Expected ~2.3m after 20cm jump lure, got ${env.dev.getState().targets[0].dist}`);

    // 4. Raise slider to 1.5 m (1.50 m) -> lures 2.3 m -> 0.8 m (into catch range without overshooting behind player) and persists across reload
    slider.value = '1.50';
    slider.dispatchEvent({ type: 'input', target: slider });
    slider.dispatchEvent({ type: 'change', target: slider });
    assert.equal(env.dev.getState().jumpLureM, 1.5);
    assert.equal(slider.getAttribute('aria-valuetext'), '1.5 m');
    env.dev.advanceTime(1200);
    env.dev.sensors.jump();
    assert.ok(Math.abs(env.dev.getState().targets[0].dist - 0.8) < 0.05, `Expected ~0.8m after 1.5m jump lure, got ${env.dev.getState().targets[0].dist}`);
    assert.equal(doc.getElementById('btnInteract').disabled, false);

    // 5. Persistence across reload
    const saved = Object.fromEntries(env.storage._map.entries());
    const reloaded = createGameEnv({ initialStorage: saved });
    assert.equal(reloaded.dev.getState().jumpLureM, 1.5);
    assert.equal(reloaded.document.getElementById('jumpLureSlider').getAttribute('aria-valuetext'), '1.5 m');
    reloaded.cleanup();
    env.cleanup();
  });

  it('uses CoreMotion compass heading cleanly on iPhone, registers 0 false steps while turning in place, and recovers from stuck speechSynthesis', async () => {
    const env = createGameEnv();
    const doc = env.document;
    await env.dev.actions.enableIndoor(true);
    // Explicitly test CoreMotion Compass mode option (default indoors is now 3D Gyro)
    doc.getElementById('indoorHeadingSelect').value = 'compass';
    doc.getElementById('indoorHeadingSelect').dispatchEvent({ type: 'change', target: doc.getElementById('indoorHeadingSelect') });

    // 1. Turning 180 deg via iPhone webkitCompassHeading rotates heading cleanly to 180 deg with 0 false steps
    const emitIosCompass = (deg) => env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: deg });
    emitIosCompass(0);
    for (let deg = 15; deg <= 180; deg += 15) {
      env.dev.advanceTime(120);
      emitIosCompass(deg);
      // Inject hand-turn accelerometer wobble (±0.65 m/s^2) during turn -> must count 0 false steps!
      env.window.dispatchEvent({
        type: 'devicemotion',
        accelerationIncludingGravity: { x: 0.4, y: 0.3, z: -(9.81 + (deg % 30 === 0 ? 0.65 : -0.65)) },
        rotationRate: { alpha: -90, beta: 5, gamma: -10 }
      });
    }
    // Settle heading at 180 deg
    for (let i = 0; i < 6; i++) {
      env.dev.advanceTime(60);
      emitIosCompass(180);
    }
    const st = env.dev.getState();
    assert.ok(Math.abs(st.player.heading - 180) <= 5, `Expected iPhone CoreMotion heading ~180 deg, got ${st.player.heading}`);
    assert.equal(st.indoorSteps, 0, 'Turning 180 deg in place with hand wobble must produce 0 false steps');
    assert.equal(st.player.x, 0);
    assert.equal(st.player.y, 0);

    // 2. Live sensor readout in Indoor Settings updates cleanly and translates per language
    env.dev.actions.switchTab('settings');
    env.dev.advanceTime(500);
    const sensorTxt = doc.getElementById('indoorSensorStatus').textContent;
    assert.ok(/17\d°|180°/.test(sensorTxt) && sensorTxt.includes('Áttaviti'), `Expected live ~180° Icelandic Áttaviti status, got: ${sensorTxt}`);

    // 3. Stuck iOS speechSynthesis.speaking=true (e.g. tutorial voice) expires automatically via synthSpeakUntil instead of permanently ducking creatures
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
    assert.ok(doc.getElementById('indoorSensorStatus').textContent.includes('Compass'), 'English sensor readout must show Compass');
    env.dev.actions.switchTab('play');
    doc.getElementById('btnTutorial').click();
    assert.equal(env.dev.audio.inspect().isVoiceSpeaking, true);
    env.dev.advanceTime(10000); // Simulate iOS forgetting to fire onend while speaking stays true
    assert.equal(env.dev.audio.inspect().isVoiceSpeaking, false, 'Stuck speechSynthesis must not keep creature audio permanently ducked');
    env.cleanup();
  });

  it('keeps Screen Reader (#srLive) and Built-in Game TTS strictly mutually exclusive so they never talk over each other', async () => {
    const env = createGameEnv();
    const doc = env.document;
    const srEl = doc.getElementById('srLive');
    await env.dev.actions.enableIndoor(true);
    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 2.5, bearingRelDeg: 90 });

    // 1. Default (Game TTS Only — chkSrMode OFF): Hint plays game TTS (Piper/speech) while #srLive stays completely silent
    assert.equal(doc.getElementById('chkSrMode').checked, false);
    const prevSources = env.audioContexts[0].activeBufferSources.length;
    doc.getElementById('btnAnnounce').click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(srEl.textContent, '', 'Built-in Game TTS mode must NOT write to #srLive (prevents VoiceOver talking over game TTS)');
    assert.ok(env.audioContexts[0].activeBufferSources.length > prevSources || env.dev.audio.inspect().isVoiceSpeaking, 'Game TTS must play when chkSrMode is OFF');

    // 2. Screen Reader Only (chkSrMode ON): Hint & Riddle/Win write to #srLive while ALL game TTS (Piper & speechSynthesis) stay 100% muted
    doc.getElementById('chkSrMode').click();
    const srcBeforeSr = env.audioContexts[0].activeBufferSources.length;
    doc.getElementById('btnAnnounce').click();
    await new Promise((r) => setTimeout(r, 15));
    assert.ok(srEl.textContent.length > 5, 'Screen Reader Only mode must populate #srLive for VoiceOver/TalkBack');
    assert.equal(env.dev.audio.inspect().isVoiceSpeaking, false, 'Game voice must stay silent in Screen Reader Only mode');
    assert.equal(env.audioContexts[0].activeBufferSources.length, srcBeforeSr, 'Piper system clips must stay silent in Screen Reader Only mode');

    // Even catching a creature (playPiperClip win) must NOT play Piper MP3 over VoiceOver!
    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.6, bearingRelDeg: 0 });
    const srcBeforeCatch = env.audioContexts[0].activeBufferSources.length;
    const voiceBeforeCatch = env.audioContexts[0].startedSources.filter((s) => s && s._isVoice).length;
    const htmlBeforeCatch = env.htmlAudios.length;
    doc.getElementById('btnInteract').click();
    await new Promise((r) => setTimeout(r, 20));
    const voiceAfterCatch = env.audioContexts[0].startedSources.filter((s) => s && s._isVoice).length;
    assert.equal(voiceAfterCatch, voiceBeforeCatch, 'Piper win clip must stay silent in Screen Reader Only mode');
    assert.ok(env.audioContexts[0].activeBufferSources.length <= srcBeforeCatch, 'Active audio sources must not increase on catch in Screen Reader Only mode');
    assert.equal(env.htmlAudios.length, htmlBeforeCatch, 'HTMLAudio TTS fallback must stay silent in Screen Reader Only mode');
    env.cleanup();
  });

  it('migrates legacy v1.2 prefs once, keeps Settings mode buttons safe, saves indoor route radius, caps OSM cache at 4, and removes legacy stubs', async () => {
    // 1. Legacy v1.2 prefs (no prefsVersion) auto-migrate light -> medium and v3 default indoorHeadingMode -> gyro
    const legacyStorage = {
      soundseekers_prefs_v1: JSON.stringify({
        indoorHeadingMode: 'compass',
        indoorStepSens: 'light',
        headsetMode: 'handsfree',
        indoorRadiusM: 6.5
      })
    };
    const env = createGameEnv({ initialStorage: legacyStorage });
    const doc = env.document;
    assert.equal(doc.getElementById('indoorHeadingSelect').value, 'gyro', 'v3 migration must default indoor heading to 3D Gyro');
    assert.equal(doc.getElementById('stepSensSelect').value, 'medium', 'Legacy light pref must migrate to medium');
    assert.equal(doc.getElementById('headsetModeSelect').value, 'handsfree', 'Headset preference preserves handsfree cleanly');
    assert.equal(env.dev.getState().indoorRadiusM, 6.5, 'Unrelated user prefs must be preserved during migration');

    // Explicit v3 user choice of compass persists across reload
    doc.getElementById('indoorHeadingSelect').value = 'compass';
    doc.getElementById('indoorHeadingSelect').dispatchEvent({ type: 'change', target: doc.getElementById('indoorHeadingSelect') });
    const savedV3 = Object.fromEntries(env.storage._map.entries());
    const reloadedV3 = createGameEnv({ initialStorage: savedV3 });
    assert.equal(reloadedV3.document.getElementById('indoorHeadingSelect').value, 'compass', 'Explicit prefsVersion 3 user choice must persist');
    reloadedV3.cleanup();

    // 2. Settings mode buttons stay in Indoor/GPS instead of dropping into Phone Simulator Mode
    doc.getElementById('btnIndoorMode').click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(env.dev.getState().mode, 'indoor', 'Clicking Indoor button while in Indoor Mode must stay in Indoor Mode');

    env.dev.permissions.set({ geolocation: 'granted' });
    doc.getElementById('btnMode').click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(env.dev.getState().mode, 'gps');
    doc.getElementById('btnMode').click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(env.dev.getState().mode, 'gps', 'Clicking Outdoor GPS button while in GPS Mode must stay in GPS Mode');

    // 3. Saving a route indoors stores active indoor radius (6.5m), not outdoor radius (35m)
    await env.dev.actions.enableIndoor(true);
    doc.getElementById('routeNameInput').value = 'Living Room Route';
    doc.getElementById('btnSaveRoute').click();
    const savedRoutes = JSON.parse(env.storage._map.get('soundseekers_routes_v1') || '[]');
    assert.equal(savedRoutes[0].radius, 6.5, 'Indoor route must save indoorRadiusM instead of outdoor playRadiusM');

    // 4. OSM cache caps at 4 most recent locations
    const mockOsm = { elements: [{ type: 'way', id: 1, tags: { leisure: 'park' }, geometry: [{ lat: 64.13, lon: -21.91 }, { lat: 64.131, lon: -21.91 }, { lat: 64.131, lon: -21.909 }, { lat: 64.13, lon: -21.91 }] }] };
    for (let i = 0; i < 6; i++) {
      env.dev.advanceTime(100);
      await env.dev.world.loadMockOsm(mockOsm, { lat: 64.10 + i * 0.01, lon: -21.90 });
    }
    const osmCache = JSON.parse(env.storage._map.get('soundseekers_osm_cache_v1') || '{}');
    assert.equal(Object.keys(osmCache).length, 4, 'OSM cache must evict older entries and stay capped at 4');

    // 5. Dead legacy stubs removed from DOM
    assert.equal(doc.getElementById('eyesFreePad'), null);
    assert.equal(doc.getElementById('chkEyesFree'), null);
    assert.equal(doc.getElementById('simControlModeSelect'), null);
    env.cleanup();
  });

  it('loads split per-language audio packs on demand, retries after transient failure, and falls back to legacy audio_bundle.json', async () => {
    const requested = [];
    let sfxAttempts = 0;
    const validMp3B64 = Buffer.from([0xFF, 0xFB, 0x90, 0x64, 0x00, 0x00, 0x00, 0x00]).toString('base64');
    const env = createGameEnv({
      withSyntheticAudio: false,
      fetch: async (url) => {
        const u = String(url);
        requested.push(u);
        if (u.includes('audio_sfx.json')) {
          sfxAttempts++;
          if (sfxAttempts === 1) throw new Error('Transient cellular drop');
          return { ok: true, status: 200, json: async () => ({ sfx: { cricket: validMp3B64 } }) };
        }
        if (u.includes('audio_is.json')) {
          return { ok: true, status: 200, json: async () => ({ tts: { 'is|sys|near': validMp3B64 } }) };
        }
        if (u.includes('audio_en.json')) {
          return { ok: true, status: 200, json: async () => ({ tts: { 'en|sys|near': validMp3B64 } }) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      }
    });

    // Boot fetched audio_sfx.json (failed once) + audio_is.json ONLY (must NOT fetch audio_en.json or audio_da.json)
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(sfxAttempts, 1);
    assert.ok(requested.some((u) => u.includes('audio_is.json')));
    assert.ok(!requested.some((u) => u.includes('audio_en.json') || u.includes('audio_da.json')), 'Must only fetch active language pack on boot');

    // Tapping Start retries audio_sfx.json and decodes SFX cleanly
    env.document.getElementById('btnStart').click();
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(sfxAttempts, 2, 'Start must retry fetching audio_sfx.json after initial transient failure');
    assert.ok(env.dev.audio.inspect().sfxLoadedIds.includes('cricket'), 'Fetched SFX bundle must decode into sfxBuffers');

    // Switching language to English fetches audio_en.json on demand
    const langSel = env.document.getElementById('langSelect');
    langSel.value = 'en';
    langSel.dispatchEvent({ type: 'change', target: langSel });
    await new Promise((r) => setTimeout(r, 15));
    assert.ok(requested.some((u) => u.includes('audio_en.json')), 'Switching to English must fetch audio_en.json on demand');
    env.cleanup();

    // Case 2: audio_sfx.json succeeds on boot while audio_is.json drops -> tapping Start retries audio_is.json;
    // switching to English with delayed audio_en.json -> playPiperClip awaits audio_en.json before speaking!
    let isAttempts = 0;
    let enResolved = false;
    const env2 = createGameEnv({
      withSyntheticAudio: false,
      fetch: async (url) => {
        const u = String(url);
        if (u.includes('audio_sfx.json')) {
          return { ok: true, status: 200, json: async () => ({ sfx: { cricket: validMp3B64 } }) };
        }
        if (u.includes('audio_is.json')) {
          isAttempts++;
          if (isAttempts === 1) throw new Error('Transient cellular drop on is pack');
          return { ok: true, status: 200, json: async () => ({ tts: { 'is|sys|near': validMp3B64 } }) };
        }
        if (u.includes('audio_en.json')) {
          await new Promise((r) => setTimeout(r, 25));
          enResolved = true;
          return { ok: true, status: 200, json: async () => ({ tts: { 'en|cricket|win': validMp3B64, 'en|cricket|win2': validMp3B64 } }) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      }
    });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(isAttempts, 1);
    env2.document.getElementById('btnStart').click();
    env2.document.getElementById('btnStartPromptIndoorGo').click();
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(isAttempts, 2, 'Start must retry dropped audio_is.json even when audio_sfx.json already loaded');

    // Switch to English (takes 25ms) and immediately catch a creature -> voice awaits audio_en.json!
    const ls2 = env2.document.getElementById('langSelect');
    ls2.value = 'en';
    ls2.dispatchEvent({ type: 'change', target: ls2 });
    env2.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.4, bearingRelDeg: 0 });
    env2.dev.actions.interact();
    await new Promise((r) => setTimeout(r, 45));
    assert.equal(enResolved, true, 'Delayed audio_en.json must resolve cleanly for immediate playback');
    env2.cleanup();
  });

  it('keeps jump-to-lure audio glitch-free (no speechSynthesis or false landing shake) and supports meters vs far/pretty close/very close distance cues', async () => {
    const sharedStorage = {};
    const env = createGameEnv({ initialStorage: sharedStorage });
    const doc = env.document;
    env.dev.advanceTime(10);
    await env.dev.actions.enableIndoor(true);
    env.dev.actions.start();
    await new Promise((r) => setTimeout(r, 15));

    // Place creature at 3.8m ahead in default 4m indoor room
    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 3.8, bearingRelDeg: 0 });
    env.speechSynthesis.cancel();
    const uttBeforeJump = env.utterances.length;
    const gainBeforeJump = env.dev.audio.inspect().targets[0].panner.distGain;

    // Physical jump to lure -> must NOT call speechSynthesis, must NOT leave voice speaking, and volume must rise
    env.dev.sensors.jump();
    // Simulate landing rebound spikes right after jump (120ms & 240ms) -> must NOT falsely trigger shake rescue
    env.dev.advanceTime(120);
    env.window.dispatchEvent({
      type: 'devicemotion',
      accelerationIncludingGravity: { x: 14.5, y: 1.0, z: 9.81 },
      acceleration: { x: 14.5, y: 1.0, z: 0 },
      rotationRate: { alpha: 0, beta: 0, gamma: 0 }
    });
    env.dev.advanceTime(120);
    env.window.dispatchEvent({
      type: 'devicemotion',
      accelerationIncludingGravity: { x: -15.0, y: 1.0, z: 9.81 },
      acceleration: { x: -15.0, y: 1.0, z: 0 },
      rotationRate: { alpha: 0, beta: 0, gamma: 0 }
    });

    assert.equal(env.utterances.length, uttBeforeJump, 'Jump lure must never invoke speechSynthesis on iOS');
    assert.equal(env.dev.audio.inspect().isVoiceSpeaking, false, 'Jump lure must not duck creature SFX');
    const gainAfterJump = env.dev.audio.inspect().targets[0].panner.distGain;
    assert.ok(gainAfterJump > gainBeforeJump * 1.12, `Jump lure closer must raise volume clearly (${gainBeforeJump.toFixed(3)} -> ${gainAfterJump.toFixed(3)})`);

    // Verify distance cues default to meters (Icelandic) and use offline Piper clips (no speechSynthesis)
    const distSelect = doc.getElementById('distStyleSelect');
    assert.equal(distSelect.value, 'meters', 'Distance cues must default to meters');
    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 3.6, bearingRelDeg: 90 });
    const uttBeforeHint = env.utterances.length;
    env.dev.actions.hint();
    assert.ok(env.dev.audio.inspect().lastSpokenText.includes('4 metrar'), `Expected Icelandic meters in hint, got: ${env.dev.audio.inspect().lastSpokenText}`);
    assert.equal(env.utterances.length, uttBeforeHint, 'Icelandic meter hint must play offline Piper clips, not speechSynthesis');

    // Switch to Simple Words mode (for younger kids) -> verify all 3 bands in Icelandic and English
    distSelect.value = 'words';
    distSelect.dispatchEvent({ type: 'change', target: distSelect });

    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 3.8, bearingRelDeg: 90 });
    env.dev.actions.hint();
    assert.ok(env.dev.audio.inspect().lastSpokenText.includes('langt í burtu'), `Expected far band, got: ${env.dev.audio.inspect().lastSpokenText}`);

    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 2.5, bearingRelDeg: 90 });
    env.dev.actions.hint();
    assert.ok(env.dev.audio.inspect().lastSpokenText.includes('nokkuð nálægt'), `Expected pretty close band, got: ${env.dev.audio.inspect().lastSpokenText}`);

    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 1.6, bearingRelDeg: 90 });
    env.dev.actions.hint();
    assert.ok(env.dev.audio.inspect().lastSpokenText.includes('mjög nálægt'), `Expected very close band, got: ${env.dev.audio.inspect().lastSpokenText}`);

    // Switch to English and check exact bands + offline Piper playback
    const langSelect = doc.getElementById('langSelect');
    langSelect.value = 'en';
    langSelect.dispatchEvent({ type: 'change', target: langSelect });
    const uttEnBefore = env.utterances.length;
    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 3.8, bearingRelDeg: 90 });
    env.dev.actions.hint();
    assert.ok(env.dev.audio.inspect().lastSpokenText.includes('far away'), `Expected English far away, got: ${env.dev.audio.inspect().lastSpokenText}`);
    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 2.5, bearingRelDeg: 90 });
    env.dev.actions.hint();
    assert.ok(env.dev.audio.inspect().lastSpokenText.includes('pretty close'), `Expected English pretty close, got: ${env.dev.audio.inspect().lastSpokenText}`);
    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 1.6, bearingRelDeg: 90 });
    env.dev.actions.hint();
    assert.ok(env.dev.audio.inspect().lastSpokenText.includes('very close'), `Expected English very close, got: ${env.dev.audio.inspect().lastSpokenText}`);
    assert.equal(env.utterances.length, uttEnBefore, 'English hints with offline Piper clips must stay inside Web Audio');

    // Small 3m bedroom (Danish) & small 12m outdoor yard still reach all 3 word bands cleanly
    const indoorSlider = doc.getElementById('indoorRadiusSlider');
    indoorSlider.value = '3.0';
    indoorSlider.dispatchEvent({ type: 'input', target: indoorSlider });
    indoorSlider.dispatchEvent({ type: 'change', target: indoorSlider });
    langSelect.value = 'da';
    langSelect.dispatchEvent({ type: 'change', target: langSelect });
    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 2.7, bearingRelDeg: 90 });
    env.dev.actions.hint();
    assert.ok(env.dev.audio.inspect().lastSpokenText.includes('langt væk'), `3m room edge must say far in Danish, got: ${env.dev.audio.inspect().lastSpokenText}`);

    // Exhaustive meter-clip sweep: every 0.5m from 0..150m (including 52.5m) maps to an existing offline clip across is/en/da
    const realBundle = loadAudioBundle();
    distSelect.value = 'meters';
    distSelect.dispatchEvent({ type: 'change', target: distSelect });
    for (let d = 0; d <= 150; d += 0.5) {
      const key = env.dev.audio.distanceSysKey(d);
      for (const lang of ['is', 'en', 'da']) {
        assert.ok(realBundle.tts[`${lang}|sys|${key}`], `Missing offline clip ${lang}|sys|${key} for ${d}m`);
      }
    }
    distSelect.value = 'words';
    distSelect.dispatchEvent({ type: 'change', target: distSelect });

    // Verify distStyle persists across reload
    const persisted = Object.fromEntries(env.storage._map.entries());
    env.cleanup();
    const env2 = createGameEnv({ initialStorage: persisted });
    assert.equal(env2.document.getElementById('distStyleSelect').value, 'words', 'distStyle must persist across reload');
    env2.cleanup();
  });

  it('supports 4-level Indoor step sensitivity (including very_light for soft steps), persists across reload, and still rejects taps', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    await env.dev.actions.enableIndoor(true);
    env.dev.actions.start();

    const stepSel = doc.getElementById('stepSensSelect');
    assert.equal(stepSel.value, 'medium');

    // Soft indoor steps (vertAmp 0.90) are rejected in 'firm' mode but counted cleanly in 'very_light' mode
    stepSel.value = 'firm';
    stepSel.dispatchEvent({ type: 'change', target: stepSel });
    const beforeFirm = env.dev.getState().indoorSteps;
    env.dev.sensors.walkIndoorSteps(3, { vertAmp: 0.90, intervalMs: 520 });
    assert.equal(env.dev.getState().indoorSteps - beforeFirm, 0, 'Firm sensitivity must ignore very soft steps');

    stepSel.value = 'very_light';
    stepSel.dispatchEvent({ type: 'change', target: stepSel });
    const beforeVeryLight = env.dev.getState().indoorSteps;
    env.dev.sensors.walkIndoorSteps(3, { vertAmp: 0.90, intervalMs: 520 });
    assert.equal(env.dev.getState().indoorSteps - beforeVeryLight, 3, 'Very light sensitivity must detect soft indoor steps');

    // Screen taps still register 0 false steps even on very_light
    const beforeTaps = env.dev.getState().indoorSteps;
    for (let i = 0; i < 4; i++) env.dev.sensors.tapScreen();
    assert.equal(env.dev.getState().indoorSteps - beforeTaps, 0, 'Screen taps must still be rejected on very_light');

    // Persistence across reload
    const saved = Object.fromEntries(env.storage._map.entries());
    env.cleanup();
    const reloaded = createGameEnv({ initialStorage: saved });
    assert.equal(reloaded.document.getElementById('stepSensSelect').value, 'very_light', 'very_light sensitivity must persist');
    reloaded.cleanup();
  });

  it('persists seen riddle history across reloads, never repeats tier overlaps or back-to-back on wraparound, and exposes 27 unique riddles per creature', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    await env.dev.actions.enableIndoor(true);
    env.dev.actions.start();
    doc.getElementById('chkRiddlesEnabled').click();
    if (doc.getElementById('chkMovementChallenges').checked) {
      doc.getElementById('chkMovementChallenges').click();
    }
    if (doc.getElementById('chkHomePortal').checked) {
      doc.getElementById('chkHomePortal').click();
    }

    // Open 27 consecutive non-sound-match riddles for frog -> must see all 27 unique keys (spilling from easy -> medium -> hard) with 0 repeats!
    const seen = [];
    for (let i = 0; i < 65 && seen.length < 27; i++) {
      env.dev.spawnEncounter({ creatureId: 'frog', distM: 0.4, bearingRelDeg: 0 });
      env.dev.actions.interact();
      const r = env.dev.getState().activeRiddle;
      assert.ok(r, 'Expected active riddle');
      if (!r.isSoundMatch) {
        assert.ok(!seen.includes(r.key), `Riddle key ${r.key} repeated before all 27 unique frog riddles were exhausted (seen=${seen.length})`);
        seen.push(r.key);
      }
      env.dev.actions.answerRiddle(r.correct);
      env.window.dispatchEvent({ type: 'devicemotion', accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
      env.dev.advanceTime(200);
    }
    assert.equal(seen.length, 27, `Expected 27 unique riddles for frog before wraparound, got ${seen.length}`);

    // 28th riddle wraps cleanly and MUST NOT repeat the immediately previous riddle back-to-back
    const lastKeyBeforeWrap = seen[seen.length - 1];
    let wrapKey = null;
    for (let i = 0; i < 6 && !wrapKey; i++) {
      env.dev.spawnEncounter({ creatureId: 'frog', distM: 0.4, bearingRelDeg: 0 });
      env.dev.actions.interact();
      const r = env.dev.getState().activeRiddle;
      if (!r.isSoundMatch) wrapKey = r.key;
      env.dev.actions.answerRiddle(r.correct);
    }
    assert.ok(wrapKey && wrapKey !== lastKeyBeforeWrap, `Wraparound must not repeat immediately previous key ${lastKeyBeforeWrap}`);

    // Reload with persisted storage: seen history in soundseekers_used_riddles_v1 survives reload!
    const saved = Object.fromEntries(env.storage._map.entries());
    assert.ok(saved.soundseekers_used_riddles_v1, 'Riddle history must be saved to localStorage');
    env.cleanup();

    const env2 = createGameEnv({ initialStorage: saved });
    env2.dev.advanceTime(10);
    await env2.dev.actions.enableIndoor(true);
    env2.dev.actions.start();
    if (!env2.document.getElementById('chkRiddlesEnabled').checked) {
      env2.document.getElementById('chkRiddlesEnabled').click();
    }
    env2.dev.spawnEncounter({ creatureId: 'frog', distM: 0.4, bearingRelDeg: 0 });
    env2.dev.actions.interact();
    const rAfterReload = env2.dev.getState().activeRiddle;
    assert.ok(rAfterReload && (rAfterReload.isSoundMatch || rAfterReload.key !== wrapKey), 'Persisted riddle history must avoid repeating last solved riddle across reload');
    env2.cleanup();
  });
});

describe('12. Mode-Aware Quick-Settings Drawer, Age Profiles (<6/6-12/Adult), Outdoor Tutorial & Multilingual Manual', () => {
  it('swaps Home Quick-Settings drawer between Indoor and Outdoor panes, updates tutorial button label, and auto-collapses on Start/Tutorial/Tab switch', async () => {
    const env = createGameEnv();
    const doc = env.document;
    doc.getElementById('btnWelcomeDone').click();

    const btnQuick = doc.getElementById('btnQuickSettings');
    const drawer = doc.getElementById('quickSettingsDrawer');
    const indoorPane = doc.getElementById('quickIndoorPane');
    const outdoorPane = doc.getElementById('quickOutdoorPane');
    const btnTut = doc.getElementById('btnTutorial');

    // Closed by default in Indoor mode
    assert.equal(drawer.classList.contains('hidden'), true);
    assert.equal(btnQuick.getAttribute('aria-expanded'), 'false');
    assert.ok(btnTut.textContent.includes('Innanhúss'), `Expected Indoor tutorial label, got: ${btnTut.textContent}`);

    // Open drawer -> Indoor pane visible, Outdoor pane hidden (focusing mimics real browser button click)
    btnQuick.focus();
    btnQuick.click();
    assert.equal(drawer.classList.contains('hidden'), false);
    assert.equal(btnQuick.getAttribute('aria-expanded'), 'true');
    assert.equal(indoorPane.classList.contains('hidden'), false);
    assert.equal(outdoorPane.classList.contains('hidden'), true);

    // Switch to Outdoor mode -> drawer stays open, swaps to Outdoor pane, updates tutorial & Restart GPS labels
    env.dev.permissions.set({ geolocation: 'granted' });
    doc.getElementById('chkModeOutdoor').click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(env.dev.getState().mode, 'gps');
    assert.equal(drawer.classList.contains('hidden'), false, 'Switching Indoor -> Outdoor while paused must keep drawer open');
    assert.equal(indoorPane.classList.contains('hidden'), true);
    assert.equal(outdoorPane.classList.contains('hidden'), false);
    assert.ok(btnTut.textContent.includes('Utandyra'), `Expected Outdoor tutorial label, got: ${btnTut.textContent}`);
    assert.ok(doc.getElementById('btnMode').textContent.includes('Endurræsa'), `Expected Restart GPS label in Outdoor mode, got: ${doc.getElementById('btnMode').textContent}`);

    // Switching Outdoor -> Indoor while paused symmetrically keeps the drawer open and swaps back to Indoor pane
    doc.getElementById('chkModeIndoor').click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(env.dev.getState().mode, 'indoor');
    assert.equal(drawer.classList.contains('hidden'), false, 'Switching Outdoor -> Indoor while paused must keep drawer open');
    assert.equal(indoorPane.classList.contains('hidden'), false);
    assert.equal(outdoorPane.classList.contains('hidden'), true);

    // Clicking Close button inside drawer closes drawer and returns focus to #btnQuickSettings
    const closeBtn = doc.getElementById('btnCloseQuickSettings');
    closeBtn.focus();
    closeBtn.click();
    assert.equal(drawer.classList.contains('hidden'), true);
    assert.equal(doc.activeElement && doc.activeElement.id, 'btnQuickSettings', 'Closing Quick Settings manually must restore focus to toggle button');

    // Auto-collapses when starting game or switching to Settings tab
    btnQuick.click();
    assert.equal(drawer.classList.contains('hidden'), false);
    env.dev.actions.start();
    assert.equal(drawer.classList.contains('hidden'), true, 'Starting game must auto-collapse Quick Settings drawer');

    env.dev.actions.pause();
    btnQuick.click();
    assert.equal(drawer.classList.contains('hidden'), false);
    env.dev.actions.switchTab('settings');
    assert.equal(drawer.classList.contains('hidden'), true, 'Switching tabs must auto-collapse Quick Settings drawer');
    env.cleanup();
  });

  it('applies Age Profiles (<6 keeps riddles OFF by default but toggleable ON, 6-12 default, Adult riddles ON) and persists across reload', async () => {
    const env = createGameEnv();
    const doc = env.document;
    const ageSel = doc.getElementById('ageProfileSelect');

    // Default profile is 6-12
    assert.equal(ageSel.value, 'age6to12');

    // Switch to Under 6: Riddles OFF, Calm Mode ON, simple dirs, words distance, 0.38m stride, light step sens
    ageSel.value = 'under6';
    ageSel.dispatchEvent({ type: 'change', target: ageSel });
    assert.equal(doc.getElementById('chkRiddlesEnabled').checked, false, 'Under-6 profile must keep Riddles OFF by default');
    assert.equal(doc.getElementById('chkCalmMode').checked, true, 'Under-6 profile must enable Calm Mode');
    assert.equal(doc.getElementById('dirStyleSelect').value, 'simple');
    assert.equal(doc.getElementById('distStyleSelect').value, 'words');
    assert.equal(doc.getElementById('stepSensSelect').value, 'light');
    assert.ok(Math.abs(env.dev.getState().strideM - 0.38) < 0.01);

    // Verify riddles stay OFF on catch under Under-6
    await env.dev.actions.enableIndoor(true);
    env.dev.spawnEncounter({ creatureId: 'bee', distM: 0.5, bearingRelDeg: 0 });
    env.dev.actions.interact();
    assert.equal(env.dev.getState().activeRiddle, null, 'Under-6 must catch without a riddle while Riddles are OFF');
    // Deliver rescued bee through Fairytale Portal so next encounter can start
    env.dev.actions.deliverPortal();

    // Parent/teacher can still toggle Riddles back ON manually while staying on Under-6!
    doc.getElementById('chkRiddlesEnabled').click();
    assert.equal(doc.getElementById('chkRiddlesEnabled').checked, true);
    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.5, bearingRelDeg: 0 });
    env.dev.actions.interact();
    assert.ok(env.dev.getState().activeRiddle, 'Toggling Riddles ON manually must work even in Under-6 profile');
    env.dev.actions.answerRiddle(env.dev.getState().activeRiddle.correct);

    // Switch to Adult profile -> Riddles ON, Calm OFF, clock dirs, meters, 0.66m stride
    ageSel.value = 'adult';
    ageSel.dispatchEvent({ type: 'change', target: ageSel });
    assert.equal(doc.getElementById('chkRiddlesEnabled').checked, true);
    assert.equal(doc.getElementById('chkCalmMode').checked, false);
    assert.equal(doc.getElementById('dirStyleSelect').value, 'clock');
    assert.equal(doc.getElementById('distStyleSelect').value, 'meters');
    assert.ok(Math.abs(env.dev.getState().strideM - 0.66) < 0.01);

    // Persists across reload
    const saved = Object.fromEntries(env.storage._map.entries());
    env.cleanup();
    const reloaded = createGameEnv({ initialStorage: saved });
    assert.equal(reloaded.document.getElementById('ageProfileSelect').value, 'adult');
    assert.equal(reloaded.document.getElementById('chkRiddlesEnabled').checked, true);
    reloaded.cleanup();
  });

  it('runs a dedicated Outdoor Tutorial in GPS mode, survives GPS lock/refinement without wiping target, and completes via GPS walk', async () => {
    const env = createGameEnv();
    const doc = env.document;
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
    env.dev.permissions.set({ geolocation: 'granted' });
    doc.getElementById('chkModeOutdoor').click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(env.dev.getState().mode, 'gps');

    // Simulate having already walked 20m away from initial GPS fix before starting Outdoor Tutorial
    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 8 });
    env.dev.gps.walkRoute([{ x: 20, y: 0 }], 2.0, 5);

    doc.getElementById('btnTutorial').click();
    const st = env.dev.getState();
    assert.equal(st.mode, 'gps', 'Outdoor tutorial must stay in Outdoor (GPS) mode');
    assert.equal(st.tutorialStep, 1);
    assert.equal(st.targets.length, 1);
    const tutUid = st.targets[0].uid;
    assert.ok(st.targets[0].dist >= 8.5 && st.targets[0].dist <= 11.5, `Expected ~10m Outdoor tutorial target, got ${st.targets[0].dist}`);
    const step1Txt = doc.getElementById('tutorialText').textContent;
    assert.ok(step1Txt.toLowerCase().includes('outdoor') || step1Txt.toLowerCase().includes('open space'), `Expected Outdoor tutorial copy, got: ${step1Txt}`);

    // Coarse initial GPS lock + satellite refinement during active Outdoor Tutorial must anchor at (0,0) and NEVER wipe the tutorial cricket
    env.dev.gps.emitLocalMeters({ x: 20, y: 0, accuracy: 38 });
    env.dev.gps.emitLocalMeters({ x: 0.5, y: 0, accuracy: 6 });
    const afterLock = env.dev.getState();
    assert.equal(afterLock.tutorialStep, 1);
    assert.equal(afterLock.targets.length, 1);
    assert.equal(afterLock.targets[0].uid, tutUid, 'GPS lock/refinement must never overwrite the active Outdoor Tutorial target');
    assert.ok(Math.abs(afterLock.player.x) < 1.0 && Math.abs(afterLock.player.y) < 1.0, `Player must stay anchored near (0,0), got (${afterLock.player.x}, ${afterLock.player.y})`);

    // Turn East toward the 10m cricket and walk to it via GPS fixes -> reaches Step 4 and catches cleanly
    env.dev.setPlayer({ heading: 90 });
    env.dev.advanceTime(200);
    assert.equal(env.dev.getState().tutorialStep, 2);
    env.dev.gps.walkRoute([{ x: 2, y: 0 }, { x: 5, y: 0 }, { x: 9, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 0 }], 1.5, 5);
    env.dev.advanceTime(300);
    assert.equal(env.dev.getState().tutorialStep, 4, 'Walking ~10m East via GPS must advance Outdoor Tutorial to Step 4');
    env.dev.actions.interact();
    assert.ok(env.dev.getState().activeRiddle, 'Step 4 catch must open tutorial riddle');
    env.dev.actions.answerRiddle(env.dev.getState().activeRiddle.correct);
    env.dev.advanceTime(3000);
    assert.equal(env.dev.getState().tutorialStep, 0, 'Solving Outdoor Tutorial riddle must complete tutorial');
    assert.equal(env.dev.getState().mode, 'gps');
    env.cleanup();
  });

  it('provides complete, distinct Quick Start Guide and 4-part User Manual in IS, EN, and DA with zero duplicate HTML IDs', () => {
    const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
    const bodyHtml = html.split('<script>')[0];
    const idMatches = [...bodyHtml.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(idMatches.length, new Set(idMatches).size, 'index.html must contain zero duplicate element IDs');

    const env = createGameEnv();
    const doc = env.document;
    const guideIds = ['sumGuide', 'qsItem1', 'qsItem2', 'qsItem3', 'qsItem4', 'qsItem5', 'manBodyIndoor', 'manBodyOutdoor', 'manBodyVoice', 'manBodyGame'];
    const byLang = {};
    for (const lang of ['is', 'en', 'da']) {
      doc.getElementById('langSelect').value = lang;
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      byLang[lang] = {};
      for (const id of guideIds) {
        const txt = (doc.getElementById(id).textContent || '').trim();
        assert.ok(txt.length > 15, `Expected non-empty translated text for #${id} in ${lang}`);
        byLang[lang][id] = txt;
      }
      // Verify localized sensor status has zero English leaks in IS & DA
      const sensorTxt = doc.getElementById('indoorSensorStatus').textContent;
      if (lang === 'is') assert.ok(!/\b(Compass|Fallback|running|idle|suspended)\b/i.test(sensorTxt), `Untranslated sensor token in IS: ${sensorTxt}`);
      if (lang === 'da') assert.ok(!/\b(Compass|Fallback|running|idle|suspended)\b/i.test(sensorTxt), `Untranslated sensor token in DA: ${sensorTxt}`);
    }
    for (const id of guideIds) {
      assert.notEqual(byLang.is[id], byLang.en[id], `#${id} must differ between IS and EN`);
      assert.notEqual(byLang.da[id], byLang.en[id], `#${id} must differ between DA and EN`);
      assert.notEqual(byLang.is[id], byLang.da[id], `#${id} must differ between IS and DA`);
    }
    env.cleanup();
  });
});

describe('13. Outdoor Radius / Area / Linear Modes, Decoupled Min-Max Spawn Distance & GPS Improvements', () => {
  it('decouples Play Radius from Creature Spawn Distance (Min..Max and Max=0 exact) for both initial spawns and respawns', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.permissions.set({ geolocation: 'granted' });
    doc.getElementById('chkModeOutdoor').click();
    await new Promise((r) => setTimeout(r, 15));
    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 6 });
    env.dev.actions.start();

    // 1. Set big 150m Play Radius + exact 20m spawn distance (Min=20, Max=0)
    const rad = doc.getElementById('radiusSlider');
    rad.value = '150';
    rad.dispatchEvent({ type: 'input', target: rad });
    rad.dispatchEvent({ type: 'change', target: rad });

    const minIn = doc.getElementById('spawnMinInput');
    const maxIn = doc.getElementById('spawnMaxInput');
    minIn.value = '20';
    minIn.dispatchEvent({ type: 'input', target: minIn });
    minIn.dispatchEvent({ type: 'change', target: minIn });
    maxIn.value = '0';
    maxIn.dispatchEvent({ type: 'input', target: maxIn });
    maxIn.dispatchEvent({ type: 'change', target: maxIn });

    const tg0 = env.dev.getState().targets[0];
    assert.ok(Math.abs(tg0.dist - 20) <= 0.6, `Expected exact 20m spawn when Max=0, got ${tg0.dist}m`);

    // 2. Changing Play Radius from 150m -> 80m must NOT shift creature position or spawn distance!
    const xBefore = tg0.x;
    const yBefore = tg0.y;
    rad.value = '80';
    rad.dispatchEvent({ type: 'input', target: rad });
    rad.dispatchEvent({ type: 'change', target: rad });
    const tgAfterRad = env.dev.getState().targets[0];
    assert.ok(Math.abs(tgAfterRad.x - xBefore) < 0.01 && Math.abs(tgAfterRad.y - yBefore) < 0.01, 'Changing Play Radius must not move creatures already inside boundary');

    // 3. Walk 40m North, catch creature, wait for respawn -> respawn MUST measure exact 20m from player's CURRENT position!
    env.dev.setPlayer({ x: 0, y: 40 });
    env.dev.spawnEncounter({ creatureId: 'owl', distM: 1.0, bearingRelDeg: 0 });
    env.dev.actions.interact(); // Level 1 catch (no riddle) -> schedules respawn
    env.dev.advanceTime(4500, 200);
    const respawned = env.dev.getState().targets.find((t) => !t.found);
    assert.ok(respawned, 'Expected respawned creature after catch');
    const distFromPlayer = Math.hypot(respawned.x - 0, respawned.y - 40);
    assert.ok(Math.abs(distFromPlayer - 20) <= 1.0, `Expected respawn ~20m from player's current (0,40) spot, got ${distFromPlayer.toFixed(1)}m`);

    // 4. Switch to range 15..25m and verify persistence across reload
    minIn.value = '15';
    minIn.dispatchEvent({ type: 'change', target: minIn });
    maxIn.value = '25';
    maxIn.dispatchEvent({ type: 'change', target: maxIn });
    const ranged = env.dev.getState().targets[0];
    assert.ok(ranged.dist >= 14.5 && ranged.dist <= 25.5, `Expected 15..25m spawn, got ${ranged.dist}m`);

    const saved = Object.fromEntries(env.storage._map.entries());
    env.cleanup();
    const reloaded = createGameEnv({ initialStorage: saved });
    assert.equal(reloaded.dev.getState().outdoorSpawnMinM, 15);
    assert.equal(reloaded.dev.getState().outdoorSpawnMaxM, 25);
    reloaded.cleanup();
  });

  it('supports OSM Area Mode (park polygon boundary + spawns inside park) and guards Outdoor Tutorial against async OSM overwrites', async () => {
    const env = createGameEnv();
    const doc = env.document;
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
    env.dev.permissions.set({ geolocation: 'granted' });
    doc.getElementById('chkModeOutdoor').click();
    await new Promise((r) => setTimeout(r, 15));

    const origin = { lat: 64.14, lon: -21.92 };
    const cosLat = Math.cos((origin.lat * Math.PI) / 180);
    const pt = (x, y) => ({ lat: origin.lat + y / 111320, lon: origin.lon + x / (111320 * cosLat) });
    const mockPark = {
      elements: [
        // Big 160m x 160m park polygon centered around (0, 40): x in [-80..80], y in [-20..120]
        { type: 'way', id: 10, tags: { leisure: 'park' }, geometry: [pt(-80, -20), pt(80, -20), pt(80, 120), pt(-80, 120), pt(-80, -20)] },
        // Footpath inside park
        { type: 'way', id: 11, tags: { highway: 'footway' }, geometry: [pt(0, -10), pt(0, 110)] }
      ]
    };

    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 6 });
    await env.dev.world.loadMockOsm(mockPark, origin);
    env.dev.actions.start();

    // Switch to Area Mode -> Play Radius slider hides cleanly
    const modeSel = doc.getElementById('outdoorAreaModeSelect');
    modeSel.value = 'area';
    modeSel.dispatchEvent({ type: 'change', target: modeSel });
    assert.equal(doc.getElementById('outdoorRadiusWrap').classList.contains('hidden'), true, 'Play Radius must hide in Area Mode');

    // Creature spawns inside the OSM park at 15..30m from player
    const tg = env.dev.getState().targets[0];
    assert.ok(tg.dist >= 12 && tg.dist <= 34, `Expected Area Mode spawn within ~15..30m, got ${tg.dist}m`);
    assert.ok(env.dev.world.isPointSafe(tg.x, tg.y, true), 'Area Mode spawn must be inside safe OSM park');

    // Walking 60m North (past default 35m playRadiusM) while still inside park must NOT trigger boundary warning
    env.dev.advanceTime(9000, 250);
    env.dev.setPlayer({ x: 0, y: 60 });
    env.dev.advanceTime(300);
    assert.ok(!env.dev.audio.inspect().lastSpokenText.toLowerCase().includes('outside the play area'), 'Inside OSM park must NOT fire circular boundary warning');

    // Stepping outside park polygon (y = 145) triggers boundary warning
    env.dev.setPlayer({ x: 0, y: 145 });
    env.dev.advanceTime(300);
    assert.ok(env.dev.audio.inspect().lastSpokenText.toLowerCase().includes('outside the play area'), 'Leaving OSM park in Area Mode must trigger boundary warning');

    // Audit #1 regression: async OSM load arriving during active Outdoor Tutorial must NOT wipe tutorial cricket!
    doc.getElementById('btnTutorial').click();
    const tutUid = env.dev.getState().targets[0].uid;
    await env.dev.world.loadMockOsm(mockPark, origin);
    assert.equal(env.dev.getState().tutorialStep, 1);
    assert.equal(env.dev.getState().targets.length, 1);
    assert.equal(env.dev.getState().targets[0].uid, tutUid, 'Async OSM fetch must never wipe an active Outdoor Tutorial target');
    env.cleanup();
  });

  it('supports Linear / Trail Mode: spawns ahead along OSM walkways, disables circular boundary alarms, and hops passed creatures ahead', async () => {
    const env = createGameEnv();
    const doc = env.document;
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
    env.dev.permissions.set({ geolocation: 'granted' });
    doc.getElementById('chkModeOutdoor').click();
    await new Promise((r) => setTimeout(r, 15));

    const origin = { lat: 64.14, lon: -21.92 };
    const cosLat = Math.cos((origin.lat * Math.PI) / 180);
    const pt = (x, y) => ({ lat: origin.lat + y / 111320, lon: origin.lon + x / (111320 * cosLat) });
    const mockTrail = {
      elements: [
        // Straight walkway heading North from y = -10 to y = 160
        { type: 'way', id: 20, tags: { highway: 'footway' }, geometry: [pt(0, -10), pt(0, 160)] }
      ]
    };

    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5 });
    await env.dev.world.loadMockOsm(mockTrail, origin);
    env.dev.setPlayer({ x: 0, y: 0, heading: 0 }); // Facing North along walkway
    env.dev.actions.start();

    // Switch to Linear Mode with 15..25m spawn distance
    const modeSel = doc.getElementById('outdoorAreaModeSelect');
    modeSel.value = 'linear';
    modeSel.dispatchEvent({ type: 'change', target: modeSel });
    const minIn = doc.getElementById('spawnMinInput');
    const maxIn = doc.getElementById('spawnMaxInput');
    minIn.value = '15';
    minIn.dispatchEvent({ type: 'change', target: minIn });
    maxIn.value = '25';
    maxIn.dispatchEvent({ type: 'change', target: maxIn });

    assert.equal(doc.getElementById('outdoorRadiusWrap').classList.contains('hidden'), true, 'Play Radius must hide in Linear Mode');

    // Creature must spawn AHEAD (North, y > 10, near x = 0 walkway)
    const tg = env.dev.getState().targets[0];
    assert.ok(tg.y >= 12 && tg.y <= 29, `Expected Linear spawn ahead along North path (y in 12..29), got (${tg.x.toFixed(1)}, ${tg.y.toFixed(1)})`);
    assert.ok(Math.abs(tg.x) <= 4.0, `Expected Linear spawn to follow OSM walkway near x=0, got x=${tg.x.toFixed(1)}`);

    // Walking 90m North along trail triggers ZERO circular boundary warnings AND auto-hops passed behind-you creature ahead!
    env.dev.advanceTime(9000, 250);
    env.dev.setPlayer({ x: 0, y: 90, heading: 0 });
    env.dev.advanceTime(250);
    assert.ok(!env.dev.audio.inspect().lastSpokenText.toLowerCase().includes('outside the play area'), 'Linear Mode must never fire circular boundary alarms');
    const hopped = env.dev.getState().targets[0];
    assert.ok(hopped.y > 90, `Passed creature left behind at y=${tg.y.toFixed(1)} must automatically hop ahead of player at y=90, got y=${hopped.y.toFixed(1)}`);

    // Multipath GPS teleport spike (>50m jump with degraded 20m accuracy) must be rejected cleanly
    const yBeforeSpike = env.dev.getState().player.y;
    env.dev.gps.emitLocalMeters({ x: 0, y: yBeforeSpike + 75, accuracy: 20 });
    assert.equal(env.dev.getState().player.y, yBeforeSpike, 'Degraded-accuracy 75m GPS multipath spike must be rejected');
    env.cleanup();
  });
});

describe('14. Movement Challenges (Gemini Audio, Age-Profile Hints 3/1/0, Calm Filter & Real Motion Sensors)', () => {
  it('embeds all 300 Movement Challenge audio clips (90 challenges + 10 hints x 3 langs) and persists Settings toggle (ON by default)', () => {
    const raw = loadAudioBundle();
    const bank = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'scripts', 'movement_challenges_bank.json'), 'utf8'));
    let present = 0;
    for (const lang of ['is', 'en', 'da']) {
      for (const h of bank.hints) {
        const key = `${lang}|mv|${h.id}`;
        assert.ok(raw.tts[key] && raw.tts[key].length > 100, `Missing Movement hint audio clip: ${key}`);
        present++;
      }
      for (const ch of bank.challenges) {
        const key = `${lang}|mv|${ch.id}`;
        assert.ok(raw.tts[key] && raw.tts[key].length > 100, `Missing Movement challenge audio clip: ${key}`);
        present++;
      }
    }
    assert.equal(present, 300, 'Expected all 300 Movement Challenge + hint clips in audio_bundle.json');

    // Settings toggle ON by default and persists OFF across reload
    const env = createGameEnv();
    const chk = env.document.getElementById('chkMovementChallenges');
    assert.equal(chk.checked, true, 'Movement Challenges must be ON by default');
    assert.equal(env.dev.getState().movementChallengesEnabled, true);
    chk.click();
    assert.equal(chk.checked, false);
    assert.equal(env.dev.getState().movementChallengesEnabled, false);
    const saved = Object.fromEntries(env.storage._map.entries());
    env.cleanup();

    const reloaded = createGameEnv({ initialStorage: saved });
    assert.equal(reloaded.document.getElementById('chkMovementChallenges').checked, false, 'Movement Challenges OFF state must persist');
    reloaded.cleanup();
  });

  it('triggers on cadence, enforces Calm Mode (no jumps), and completes via real jump, step, and compass-turn sensors Indoor & Outdoor', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.setSeed(2026);
    env.dev.advanceTime(10);
    await env.dev.actions.enableIndoor(true);
    env.dev.actions.start();

    // Catch #1 (Level 1, Riddles OFF): instant joyful catch without movement challenge
    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.4, bearingRelDeg: 0 });
    env.dev.actions.interact();
    assert.equal(env.dev.getState().activeMovement, null, 'First catch must be instant joy');
    assert.equal(env.dev.getState().catchesTotal, 1);
    env.dev.actions.deliverPortal();

    // Catch #2 (Level 1, Riddles OFF): triggers Movement Challenge automatically!
    env.dev.spawnEncounter({ creatureId: 'frog', distM: 0.4, bearingRelDeg: 0 });
    env.dev.actions.interact();
    const mvAuto = env.dev.getState().activeMovement;
    assert.ok(mvAuto, 'Catch #2 with Riddles OFF must trigger a Movement Challenge');
    assert.equal(mvAuto.maxHints, 1, 'Default 6-12 Age Profile must grant 1 retry hint');
    assert.equal(doc.getElementById('movementCard').classList.contains('hidden'), false);
    env.dev.actions.skipMovement();
    assert.equal(env.dev.getState().activeMovement, null);

    // 1. Real accelerometer JUMP detection completes a jump challenge (mv_e_j3 = 2 jumps)
    env.dev.spawnEncounter({ creatureId: 'frog', distM: 0.4, bearingRelDeg: 0 });
    assert.equal(env.dev.actions.startMovementChallenge('mv_e_j3'), true);
    env.dev.sensors.jump();
    assert.equal(env.dev.getState().activeMovement.progress, 1, 'First physical jump must advance progress to 1/2');
    env.dev.advanceTime(500);
    env.dev.sensors.jump();
    assert.equal(env.dev.getState().activeMovement, null, 'Second physical jump must complete challenge and catch creature');
    assert.equal(env.dev.getState().catchesTotal, 2);

    // 2. Real accelerometer STEPS detection works in Outdoor GPS mode too (mv_e_s1 = 2 steps)
    env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
    await env.dev.actions.enableGps();
    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5 });
    env.dev.actions.start();
    env.dev.spawnEncounter({ creatureId: 'owl', distM: 1.0, bearingRelDeg: 0 });
    assert.equal(env.dev.actions.startMovementChallenge('mv_e_s1'), true);
    env.dev.sensors.walkIndoorSteps(2, { intervalMs: 520, vertAmp: 2.8 });
    assert.equal(env.dev.getState().activeMovement, null, '2 physical steps in Outdoor GPS mode must complete step challenge');
    assert.equal(env.dev.getState().catchesTotal, 3);

    // 3. Real compass TURN detection completes turn_left (mv_e_l1 = 1 left turn)
    await env.dev.actions.enableIndoor(true);
    env.dev.actions.start();
    env.dev.sensors.setCompass(180);
    env.dev.spawnEncounter({ creatureId: 'fox', distM: 0.4, bearingRelDeg: 0 });
    assert.equal(env.dev.actions.startMovementChallenge('mv_e_l1'), true);
    env.dev.advanceTime(500);
    env.dev.sensors.setCompass(105); // -75 deg left turn
    assert.equal(env.dev.getState().activeMovement, null, 'Left compass turn (-75 deg) must complete turn_left challenge');
    assert.equal(env.dev.getState().catchesTotal, 4);

    // 4. Calm Mode (and <6 default) NEVER picks jump challenges (calmSafe=false) across 30 consecutive draws!
    const ageSel = doc.getElementById('ageProfileSelect');
    ageSel.value = 'under6';
    ageSel.dispatchEvent({ type: 'change', target: ageSel });
    assert.equal(doc.getElementById('chkCalmMode').checked, true);
    for (let i = 0; i < 30; i++) {
      env.dev.spawnEncounter({ creatureId: 'bee', distM: 0.4, bearingRelDeg: 0 });
      env.dev.actions.startMovementChallenge();
      const mv = env.dev.getState().activeMovement;
      assert.ok(mv && mv.calmSafe === true && mv.action !== 'jump', `Calm Mode picked unsafe challenge ${mv && mv.id}`);
      env.dev.actions.skipMovement();
    }
    env.cleanup();
  });

  it('enforces Age Profile retry hints (under6=3, age6to12=1, adult=0), stall hints, language switch, and focus restoration', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    await env.dev.actions.enableIndoor(true);
    env.dev.actions.start();
    const ageSel = doc.getElementById('ageProfileSelect');

    // Under-6: 3 retry hints -> 3 wrong turns give gentle hints without scurrying, 4th wrong turn scurries!
    ageSel.value = 'under6';
    ageSel.dispatchEvent({ type: 'change', target: ageSel });
    env.dev.sensors.setCompass(0);
    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.4, bearingRelDeg: 0 });
    env.dev.actions.startMovementChallenge('mv_e_l1'); // turn_left
    assert.equal(env.dev.getState().activeMovement.maxHints, 3);
    for (let wrong = 1; wrong <= 3; wrong++) {
      env.dev.advanceTime(600);
      env.dev.sensors.setCompass((wrong * 75) % 360); // wrong direction (right!)
      assert.ok(env.dev.getState().activeMovement, `Under-6 must stay open on wrong turn #${wrong}`);
      assert.equal(env.dev.getState().activeMovement.hintsUsed, wrong);
    }
    // 4th wrong turn (hints exhausted) scurries playfully
    env.dev.advanceTime(600);
    env.dev.sensors.setCompass(300); // +75 from 225 -> 300
    assert.equal(env.dev.getState().activeMovement, null, '4th wrong turn after 3 hints must scurry');

    // 6-12: 1 retry hint -> stall timer fires gentle automatic reminder without consuming wrong-attempt allowance (WP6 Section 3)
    ageSel.value = 'age6to12';
    ageSel.dispatchEvent({ type: 'change', target: ageSel });
    env.dev.spawnEncounter({ creatureId: 'puffin', distM: 0.4, bearingRelDeg: 0 });
    env.dev.actions.startMovementChallenge('mv_m_s1');
    assert.equal(env.dev.getState().activeMovement.maxHints, 1);
    env.dev.advanceTime(19000, 200);
    assert.equal(env.dev.getState().activeMovement.autoRemindersUsed, 1, 'Stall timer must fire 1 automatic reminder for 6-12');
    assert.equal(env.dev.getState().activeMovement.hintsUsed, 0, 'Automatic reminder must NOT consume wrong-attempt retry allowance');

    // Mid-challenge language switch updates card text immediately; accessible button completes & restores focus
    const qIs = doc.getElementById('movementQuestion').textContent;
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
    const qEn = doc.getElementById('movementQuestion').textContent;
    assert.notEqual(qIs, qEn, 'Switching language mid-challenge must update prompt text');
    doc.getElementById('btnMovementStep').focus();
    const rem = env.dev.getState().activeMovement.targetCount - env.dev.getState().activeMovement.progress;
    for (let k = 0; k < rem; k++) doc.getElementById('btnMovementStep').click();
    assert.equal(env.dev.getState().activeMovement, null);
    assert.equal(doc.activeElement, doc.getElementById('btnAnnounce'), 'Closing Movement Challenge must restore focus to Play controls');

    // Adult: 0 retry hints -> deliberate wrong turn after initial 2.5s cane-settle grace scurries immediately!
    ageSel.value = 'adult';
    ageSel.dispatchEvent({ type: 'change', target: ageSel });
    env.dev.sensors.setCompass(180);
    env.dev.spawnEncounter({ creatureId: 'fox', distM: 0.4, bearingRelDeg: 0 });
    env.dev.actions.startMovementChallenge('mv_h_l1'); // turn_left
    assert.equal(env.dev.getState().activeMovement.maxHints, 0);
    env.dev.advanceTime(2600);
    env.dev.sensors.setCompass(260); // +80 deg right (deliberate wrong turn after settle grace!)
    assert.equal(env.dev.getState().activeMovement, null, 'Adult profile (0 hints) must scurry immediately on deliberate wrong turn');
    env.cleanup();
  });
});

describe('15. Fairytale Portal Home Base (Default Indoor ON, Toggle, 3D Escort, Auto-Delivery & Drift Reset)', () => {
  it('embeds all 18 Fairytale Portal audio clips (is/en/da x 6), defaults ON indoors & OFF outdoors, and persists toggle override', async () => {
    const raw = loadAudioBundle();
    const keys = ['carry_1', 'bag_full', 'delivered_1', 'delivered_many', 'near', 'hint'];
    for (const lang of ['is', 'en', 'da']) {
      for (const k of keys) {
        const clipId = `${lang}|portal|${k}`;
        assert.ok(raw.tts[clipId] && raw.tts[clipId].length > 100, `Missing Fairytale Portal clip: ${clipId}`);
      }
    }

    const env = createGameEnv();
    const doc = env.document;
    const chk = doc.getElementById('chkHomePortal');

    // Default Indoor: ON
    assert.equal(env.dev.getState().mode, 'indoor');
    assert.equal(env.dev.getState().homePortalActive, true, 'Fairytale Portal must be ON by default in Indoor Mode');
    assert.equal(chk.checked, true);

    // Default Outdoor (without explicit override): OFF
    env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
    await env.dev.actions.enableGps();
    assert.equal(env.dev.getState().homePortalActive, false, 'Fairytale Portal must default OFF in Outdoor Mode');
    assert.equal(chk.checked, false);

    // Explicit toggle ON in Outdoor Mode works and persists across reload!
    chk.click();
    assert.equal(env.dev.getState().homePortalActive, true);
    assert.equal(env.dev.getState().homePortalOverride, 'on');
    assert.equal(env.dev.getState().portalCarryCap, 3, 'Outdoor Fairytale Portal carry capacity must be 3');

    const saved = Object.fromEntries(env.storage._map.entries());
    env.cleanup();
    const reloaded = createGameEnv({ initialStorage: saved });
    assert.equal(reloaded.dev.getState().homePortalOverride, 'on');
    assert.equal(reloaded.document.getElementById('chkHomePortal').checked, true);
    reloaded.cleanup();
  });

  it('escorts rescued indoor creatures back to Fairytale Portal with auto-delivery, +50 bonus, drift reset, and clean mid-escort toggle OFF', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    await env.dev.actions.enableIndoor(true);
    env.dev.actions.start();
    if (doc.getElementById('chkMovementChallenges').checked) doc.getElementById('chkMovementChallenges').click();

    // Walk out 3.2m from Home Base and catch a creature -> carried (1/1), Portal Banner appears!
    env.dev.setPlayer({ x: 0, y: 3.2, heading: 0 });
    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.4, bearingRelDeg: 0 });
    env.dev.actions.interact();

    const st1 = env.dev.getState();
    assert.equal(st1.carriedCreatures.length, 1, 'Rescued indoor creature must be carried back to Fairytale Portal');
    assert.equal(st1.portalDeliveredTotal, 0);
    assert.equal(doc.getElementById('portalBanner').classList.contains('hidden'), false, 'Portal banner must be visible while carrying');
    const scoreBeforeDelivery = st1.score;

    // Asking for a hint while carrying at capacity announces direction to Fairytale Portal
    env.dev.actions.hint();
    assert.ok(env.dev.audio.inspect().lastSpokenText.toLowerCase().includes('ævintýrahlið') || env.dev.audio.inspect().lastSpokenText.toLowerCase().includes('portal'));

    // Walk back into Home Base portal radius -> auto-delivers, awards +50 bonus, and preserves estimated indoor coordinates!
    env.dev.setPlayer({ x: 0.35, y: 0.45, heading: 180 });
    env.dev.advanceTime(200);
    const st2 = env.dev.getState();
    assert.equal(st2.carriedCreatures.length, 0, 'Walking back to Home Base must auto-deliver carried creature through portal');
    assert.equal(st2.portalDeliveredTotal, 1);
    assert.equal(st2.score, scoreBeforeDelivery + 50, 'Delivering 1 creature must award +50 Portal Bonus');
    assert.ok(Math.abs(st2.player.x - 0.35) < 0.01, 'Indoor Portal delivery must preserve estimated X coordinate');
    assert.ok(Math.abs(st2.player.y - 0.45) < 0.01, 'Indoor Portal delivery must preserve estimated Y coordinate');
    assert.equal(doc.getElementById('portalBanner').classList.contains('hidden'), true);

    // Manual Home Check-In while drifted 3m away delivers carried friend AND resets drift!
    env.dev.setPlayer({ x: 2.8, y: 1.5, heading: 90 });
    env.dev.spawnEncounter({ creatureId: 'frog', distM: 0.4, bearingRelDeg: 0 });
    env.dev.actions.interact();
    assert.equal(env.dev.getState().carriedCreatures.length, 1);
    env.dev.actions.checkInHome(false);
    const st3 = env.dev.getState();
    assert.equal(st3.carriedCreatures.length, 0, 'Home Check-In while carrying must deliver through Fairytale Portal');
    assert.equal(st3.portalDeliveredTotal, 2);
    assert.equal(st3.player.x, 0);
    assert.equal(st3.player.y, 0);

    // Toggling Fairytale Portal OFF mid-escort cleanly releases carried creatures without stranding the player
    env.dev.setPlayer({ x: 0, y: 2.5, heading: 0 });
    env.dev.spawnEncounter({ creatureId: 'owl', distM: 0.4, bearingRelDeg: 0 });
    env.dev.actions.interact();
    if (env.dev.getState().activeRiddle) {
      env.dev.actions.answerRiddle(env.dev.getState().activeRiddle.correct);
    }
    assert.equal(env.dev.getState().carriedCreatures.length, 1);
    doc.getElementById('chkHomePortal').click();
    assert.equal(env.dev.getState().homePortalActive, false);
    assert.equal(env.dev.getState().carriedCreatures.length, 0, 'Turning Fairytale Portal OFF must release carried queue cleanly');
    assert.equal(doc.getElementById('portalBanner').classList.contains('hidden'), true);
    env.cleanup();
  });

  it('supports carrying up to 3 friends in Outdoor Mode when Fairytale Portal is toggled ON and awards +150 batch bonus', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
    await env.dev.actions.enableGps();
    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5 });
    env.dev.actions.start();
    if (doc.getElementById('chkMovementChallenges').checked) doc.getElementById('chkMovementChallenges').click();
    doc.getElementById('chkHomePortal').click(); // Turn Fairytale Portal ON outdoors!

    // Rescue 3 creatures at 20m away -> carry 1/3, 2/3, 3/3 (solving riddle if Level 2 auto-unlocks)!
    env.dev.setPlayer({ x: 0, y: 20, heading: 0 });
    for (const cid of ['cricket', 'frog', 'bee']) {
      env.dev.spawnEncounter({ creatureId: cid, distM: 1.0, bearingRelDeg: 0 });
      env.dev.actions.interact();
      if (env.dev.getState().activeRiddle) {
        env.dev.actions.answerRiddle(env.dev.getState().activeRiddle.correct);
      }
    }
    assert.equal(env.dev.getState().carriedCreatures.length, 3, 'Outdoor Portal must hold up to 3 creatures before full');
    const beforeBonus = env.dev.getState().score;

    // Walk back to Outdoor Home Base (0, 0) -> auto-delivers all 3 with +150 bonus!
    env.dev.setPlayer({ x: 0, y: 1.5, heading: 180 });
    env.dev.advanceTime(200);
    const after = env.dev.getState();
    assert.equal(after.carriedCreatures.length, 0);
    assert.equal(after.portalDeliveredTotal, 3);
    assert.equal(after.score, beforeBonus + 150, 'Delivering 3 creatures must award +150 Portal Bonus');
    env.cleanup();
  });

  it('guards all audit edge cases: Portal bonus level-up, focus restore, beckon block, reset/mode cleanup, Calm close, bank sync & headset gestures', async () => {
    // 1. Embedded MOVEMENT_CHALLENGES & MOVEMENT_HINTS in game/content.js (resolved via getGameParts) must stay 100% synced with scripts/movement_challenges_bank.json
    const { scriptCode } = getGameParts();
    const bank = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'scripts', 'movement_challenges_bank.json'), 'utf8'));
    const mHints = scriptCode.match(/const MOVEMENT_HINTS = (\{[^\n]+\});/);
    const mCh = scriptCode.match(/const MOVEMENT_CHALLENGES = (\[[^\n]+\]);/);
    assert.ok(mHints && mCh, 'Embedded MOVEMENT_HINTS and MOVEMENT_CHALLENGES must exist in resolved game script');
    const embeddedCh = JSON.parse(mCh[1]);
    assert.deepEqual(embeddedCh, bank.challenges, 'Embedded MOVEMENT_CHALLENGES must match scripts/movement_challenges_bank.json');
    const embeddedHints = JSON.parse(mHints[1]);
    assert.equal(Object.keys(embeddedHints).length, bank.hints.length);

    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    await env.dev.actions.enableIndoor(true);
    env.dev.actions.start();

    // 2. Respawn / clearTargets closes an open Movement Challenge cleanly
    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.4, bearingRelDeg: 0 });
    env.dev.actions.startMovementChallenge('mv_e_j3'); // jump challenge (2 jumps)
    assert.ok(env.dev.getState().activeMovement);
    doc.getElementById('btnRespawn').click();
    assert.equal(env.dev.getState().activeMovement, null, 'Respawn/clearTargets must close active Movement Challenge');
    assert.equal(doc.getElementById('movementCard').classList.contains('hidden'), true);

    // 3. Enabling Calm Mode mid-challenge closes an unsafe jump challenge
    env.dev.spawnEncounter({ creatureId: 'frog', distM: 0.4, bearingRelDeg: 0 });
    env.dev.actions.startMovementChallenge('mv_e_j3');
    assert.equal(env.dev.getState().activeMovement.calmSafe, false);
    doc.getElementById('chkCalmMode').click();
    assert.equal(env.dev.getState().activeMovement, null, 'Turning Calm Mode ON must close an active unsafe jump challenge');
    doc.getElementById('chkCalmMode').click(); // back off

    // 4. Headset gestures during Movement Challenge: 1-click lockout/repeat, 2-click hint, 3-click accessible +1 step
    env.dev.spawnEncounter({ creatureId: 'fox', distM: 0.4, bearingRelDeg: 0 });
    env.dev.actions.startMovementChallenge('mv_e_s1'); // 2 steps, 6-12 has 1 hint
    assert.equal(env.dev.actions.headset('single'), false, '1-click within 1200ms lockout must be ignored');
    env.dev.advanceTime(1300);
    assert.equal(env.dev.actions.headset('single'), true, '1-click after lockout repeats Movement Challenge');
    env.dev.advanceTime(600);
    assert.equal(env.dev.actions.headset('double'), true, '2-click speaks a Movement Challenge hint');
    assert.equal(env.dev.getState().activeMovement.hintsUsed, 1);
    env.dev.advanceTime(600);
    assert.equal(env.dev.actions.headset('triple'), true, '3-click counts +1 accessible movement step');
    assert.equal(env.dev.getState().activeMovement.progress, 1);
    env.dev.advanceTime(600);
    assert.equal(env.dev.actions.headset('triple'), true, 'Second 3-click completes Movement Challenge');
    assert.equal(env.dev.getState().activeMovement, null);

    // 5. While carrying at full Portal capacity: beckon is blocked, #btnDeliverPortal restores focus to #btnAnnounce
    assert.equal(env.dev.getState().carriedCreatures.length, 1);
    assert.equal(env.dev.actions.beckon(), false, 'Beckon must be blocked while Fairytale Portal satchel is full');
    assert.equal(doc.getElementById('btnBeckon').disabled, true);
    const deliverBtn = doc.getElementById('btnDeliverPortal');
    deliverBtn.focus();
    deliverBtn.click();
    assert.equal(env.dev.getState().carriedCreatures.length, 0);
    assert.equal(doc.activeElement, doc.getElementById('btnAnnounce'), 'Delivering via #btnDeliverPortal must restore focus to Play controls');

    // 6. Portal bonus crossing Level 2 threshold (>=350) triggers Level 2 & unlocks riddles!
    if (doc.getElementById('chkMovementChallenges').checked) doc.getElementById('chkMovementChallenges').click();
    // Catch 1 more creature (score ~310..330) OR set up score near 320 and deliver
    doc.getElementById('btnResetScore').click();
    assert.equal(env.dev.getState().portalDeliveredTotal, 0, 'Reset Score must reset portalDeliveredTotal');
    assert.equal(env.dev.getState().carriedCreatures.length, 0);
    // Catch #1 (already-discovered fox, 1 hint + slow catch -> ~115..150 pts) + deliver (+50 -> ~165..200)
    env.dev.setPlayer({ x: 0, y: 2.5, heading: 0 });
    env.dev.spawnEncounter({ creatureId: 'fox', distM: 0.4, bearingRelDeg: 0, noTimeout: false });
    env.dev.actions.hint();
    for (let t = 0; t < 45000; t += 500) {
      env.window.dispatchEvent({ type: 'devicemotion', accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
      env.dev.advanceTime(500, 500);
    }
    env.dev.actions.interact();
    // 8G.1 owner specification: age6to12/adult MUST return within portalRadiusM() before manual delivery.
    assert.equal(env.dev.actions.deliverPortal(), false, 'Remote delivery at 2.5m must be rejected for age6to12');
    env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
    env.dev.actions.deliverPortal();
    assert.equal(env.dev.getState().level, 1);
    // Catch #2 (slow catch with hint -> puts score in 300..349, still Level 1 until Portal +50!)
    env.dev.setPlayer({ x: 0, y: 2.5, heading: 0 });
    env.dev.spawnEncounter({ creatureId: 'fox', distM: 0.4, bearingRelDeg: 0, noTimeout: false });
    env.dev.actions.hint();
    for (let t = 0; t < 45000; t += 500) {
      env.window.dispatchEvent({ type: 'devicemotion', accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
      env.dev.advanceTime(500, 500);
    }
    env.dev.actions.interact();
    const preDelivery = env.dev.getState();
    assert.ok(preDelivery.score >= 300 && preDelivery.score < 350, `Expected score in 300..349 before portal bonus, got ${preDelivery.score}`);
    assert.equal(preDelivery.level, 1);
    env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
    env.dev.actions.deliverPortal(); // +50 Portal Bonus pushes score >= 350 -> MUST level up to Level 2!
    const postDelivery = env.dev.getState();
    assert.equal(postDelivery.level, 2, 'Portal delivery bonus crossing 350 pts must trigger Level 2');
    assert.equal(postDelivery.riddlesActive, true, 'Portal-triggered Level 2 must auto-unlock riddles');

    // 7. Switching mode clears stale carried creatures
    env.dev.setPlayer({ x: 0, y: 2.5, heading: 0 });
    env.dev.spawnEncounter({ creatureId: 'bee', distM: 0.4, bearingRelDeg: 0 });
    env.dev.actions.interact();
    if (env.dev.getState().activeRiddle) env.dev.actions.answerRiddle(env.dev.getState().activeRiddle.correct);
    assert.equal(env.dev.getState().carriedCreatures.length, 1);
    env.dev.actions.enableSim();
    assert.equal(env.dev.getState().carriedCreatures.length, 0, 'Switching mode must clear carried portal creatures');
    env.cleanup();
  });

  it('keeps screen-reader focus rock-steady inside Quick Settings and Settings menus without background tick/GPS/DOM churn', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    await env.dev.actions.enableIndoor(true);
    env.dev.actions.start();

    // 1. Open Quick Settings drawer and turn compass + advance time -> ZERO background mutations to indoorSensorStatus or srLive!
    doc.getElementById('btnQuickSettings').click();
    assert.equal(doc.getElementById('quickSettingsDrawer').classList.contains('hidden'), false);
    const sensorBefore = doc.getElementById('indoorSensorStatus').textContent;
    const srBefore = doc.getElementById('srLive').textContent;
    env.dev.sensors.setCompass(45);
    env.dev.advanceTime(2500, 100);
    env.dev.sensors.setCompass(135);
    env.dev.advanceTime(1000, 100);
    assert.equal(doc.getElementById('indoorSensorStatus').textContent, sensorBefore, 'Background tick must not mutate #indoorSensorStatus while Quick Settings is open');
    assert.equal(doc.getElementById('srLive').textContent, srBefore, 'Background auto-announce must not interrupt #srLive while Quick Settings is open');

    // 2. Interacting with Quick Settings controls keeps focus anchored on the exact active control
    for (const id of ['chkSrMode', 'chkCalmMode', 'chkHomePortal']) {
      const el = doc.getElementById(id);
      el.focus();
      el.click();
      assert.equal(doc.activeElement, el, `Clicking #${id} must never steal or jump screen-reader focus`);
    }

    // 3. Switching directly to Settings tab while Quick Settings is open closes drawer cleanly without fighting focus
    const tabSettings = doc.getElementById('tabSettings');
    tabSettings.focus();
    tabSettings.click();
    assert.equal(env.dev.getState().activeTab, 'settings');
    assert.equal(doc.getElementById('quickSettingsDrawer').classList.contains('hidden'), true);
    assert.equal(doc.activeElement, tabSettings, 'Opening Settings tab must keep focus on Settings tab instead of jumping to Play');

    // 4. Changing selects inside Settings (Difficulty, Age Profile) never moves focus away
    const diffSel = doc.getElementById('diffSelect');
    diffSel.focus();
    diffSel.value = 'medium';
    diffSel.dispatchEvent({ type: 'change', target: diffSel });
    assert.equal(doc.activeElement, diffSel, 'Changing Difficulty must keep focus on #diffSelect');

    const ageSel = doc.getElementById('ageProfileSelect');
    ageSel.focus();
    ageSel.value = 'adult';
    ageSel.dispatchEvent({ type: 'change', target: ageSel });
    assert.equal(doc.activeElement, ageSel, 'Changing Age Profile must keep focus on #ageProfileSelect');

    // 5. Toggling Outdoor Mode from the top bar while browsing Settings keeps user on Settings tab
    env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
    const chkOut = doc.getElementById('chkModeOutdoor');
    chkOut.focus();
    chkOut.click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(env.dev.getState().activeTab, 'settings', 'Top-bar Outdoor toggle must not yank user out of Settings tab');
    assert.equal(doc.activeElement, chkOut, 'Top-bar Outdoor toggle must keep focus on #chkModeOutdoor');
    env.cleanup();
  });

  it('spatializes Home Base / Fairytale Portal beacon in full 3D indoors, ducks it during voice, and prevents overlapping voices across Portal + Level-Up', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
    await env.dev.actions.enableIndoor(true);
    env.dev.actions.start();
    if (doc.getElementById('chkMovementChallenges').checked) doc.getElementById('chkMovementChallenges').click();

    // 1. Walk 3.5m North of Home Base (0,0) and catch a creature -> carrying 1/1 back to Home Base
    env.dev.setPlayer({ x: 0, y: 3.5, heading: 90 }); // Facing East -> Home Base (0,0) is 90 deg to the RIGHT!
    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.4, bearingRelDeg: 0 });
    env.dev.actions.interact();
    assert.equal(env.dev.getState().carriedCreatures.length, 1);

    // Check 3D homePanner cues as player rotates around the room!
    env.dev.advanceTime(200);
    const hpRight = env.dev.audio.inspect().homePanner;
    assert.ok(hpRight, 'homePanner must be active');
    assert.ok(hpRight.rightGain > hpRight.leftGain * 5, `Home Base on right must have strong ILD (>5x), got R=${hpRight.rightGain.toFixed(2)} L=${hpRight.leftGain.toFixed(2)}`);
    assert.ok(hpRight.leftDelay > 0.0005 && hpRight.rightDelay === 0, 'Home Base on right must apply Woodworth ITD to far left ear');
    assert.ok(hpRight.leftShadowHz < 1000 && hpRight.rightShadowHz === 18000, `Home Base far ear must apply crisp head-shadow LPF (<1000 Hz), got ${hpRight.leftShadowHz}`);
    assert.ok(hpRight.wetGain <= 0.35, `Indoor wet reverb must stay subtle (<=0.35) to preserve stereo localization, got ${hpRight.wetGain}`);

    // Turn to face Home Base directly ahead (South, heading = 180 deg)
    env.dev.setPlayer({ x: 0, y: 3.5, heading: 180 });
    env.dev.advanceTime(150);
    const hpAhead = env.dev.audio.inspect().homePanner;
    assert.ok(Math.abs(hpAhead.leftGain - hpAhead.rightGain) < 0.05, 'Facing Home Base must center L/R gain');

    // Turn left so Home Base is 90 deg to the LEFT (heading = 270 deg)
    env.dev.setPlayer({ x: 0, y: 3.5, heading: 270 });
    env.dev.advanceTime(150);
    const hpLeft = env.dev.audio.inspect().homePanner;
    assert.ok(hpLeft.leftGain > hpLeft.rightGain * 5, 'Home Base on left must be louder in left ear');
    assert.ok(hpLeft.rightShadowHz < 1000 && hpLeft.leftShadowHz === 18000, 'Home Base far right ear must apply head-shadow LPF');

    // Turn away so Home Base is directly BEHIND (heading = 0 deg) -> pinna LPF dims significantly
    env.dev.setPlayer({ x: 0, y: 3.5, heading: 0 });
    env.dev.advanceTime(150);
    const hpBehind = env.dev.audio.inspect().homePanner;
    assert.ok(hpBehind.pinnaHz < hpAhead.pinnaHz * 0.35, `Behind Home Base pinnaHz (${hpBehind.pinnaHz}) must be darker than ahead (${hpAhead.pinnaHz})`);

    // 2. Portal beacon ducks via centralized sfxBus (~0.28x, single-stage, no double-ducking) while voice is speaking (never shouts over instructions!).
    // Historical 8F note: prior to Assignment 8F, lastPortalBeaconDuck was 0.22 multiplied on top of sfxBus=0.28 (0.0616, -24.21 dB) and stayed stale between pulses.
    env.dev.actions.hint(); // starts voice speaking
    assert.equal(env.dev.audio.inspect().isVoiceSpeaking, true);
    env.dev.advanceTime(2200);
    assert.ok(env.dev.audio.inspect().lastPortalBeaconDuck <= 0.30, `Portal beacon must duck to ~0.28 during voice speech, got ${env.dev.audio.inspect().lastPortalBeaconDuck}`);

    // 3. Single-channel voice mutex: rapid hints + Portal catch + Level-Up never leave >1 active voice BufferSource playing simultaneously!
    const ctx = env.audioContexts[0];
    const activeVoiceCount = () => ctx.activeBufferSources.filter((s) => !s.stopped && s._isVoice).length;
    env.dev.actions.hint();
    env.dev.actions.hint();
    await new Promise((r) => setTimeout(r, 25));
    assert.ok(activeVoiceCount() <= 1, `Voice mutex violated on rapid hints: expected <=1 active voice clip, got ${activeVoiceCount()}`);

    // Deliver carried creature through Portal -> still <= 1 active voice clip!
    env.dev.actions.deliverPortal();
    await new Promise((r) => setTimeout(r, 25));
    assert.ok(activeVoiceCount() <= 1, `Voice mutex violated on Portal delivery: expected <=1 active voice clip, got ${activeVoiceCount()}`);

    // Clean up and finish test
    env.cleanup();
  });

  it('defaults indoors to 3D Gyro (metal-immune & active during riddles), auto-delivers Portal in 2.5m rooms, updates Quick Settings sensor preview, hides redundant Indoor button, and guards boundary/jump audio', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
    await env.dev.actions.enableIndoor(true);
    if (doc.getElementById('chkMovementChallenges').checked) doc.getElementById('chkMovementChallenges').click();

    // 1. Default indoors is 3D Gyro; redundant Settings Indoor button wrapper is hidden while in Indoor Mode
    assert.equal(doc.getElementById('indoorHeadingSelect').value, 'gyro', 'Indoor heading must default to 3D Gyro');
    assert.equal(doc.getElementById('settingsIndoorSwitchWrap').classList.contains('hidden'), true, 'Redundant Indoor button must hide while already in Indoor Mode');

    // Emit 3D Gyro clockwise turn (+90 deg over 1s) -> heading advances cleanly and ignores magnetic compass interference!
    for (let i = 0; i < 60; i++) {
      env.dev.advanceTime(16.67);
      env.window.dispatchEvent({
        type: 'devicemotion',
        accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 },
        rotationRate: { alpha: -90, beta: 0, gamma: 0 }
      });
    }
    const afterGyro = env.dev.getState().player.heading;
    assert.ok(afterGyro >= 80 && afterGyro <= 100, `3D Gyro must track +90 deg turn cleanly, got ${afterGyro}`);
    // Magnetic compass spike to 260 deg must be ignored while 3D Gyro is active!
    env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: 260 });
    assert.ok(Math.abs(env.dev.getState().player.heading - afterGyro) < 2, '3D Gyro indoors must ignore magnetic compass interference');

    // 2. Gyro keeps tracking heading while a Riddle is open (without counting steps!)
    doc.getElementById('chkRiddlesEnabled').checked = true;
    doc.getElementById('chkRiddlesEnabled').dispatchEvent({ type: 'change', target: doc.getElementById('chkRiddlesEnabled') });
    env.dev.setPlayer({ x: 0, y: 2.0, heading: 0 });
    env.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.4, bearingRelDeg: 0 });
    env.dev.actions.interact();
    assert.ok(env.dev.getState().activeRiddle, 'Riddle must be open');
    for (let i = 0; i < 30; i++) {
      env.dev.advanceTime(16.67);
      env.window.dispatchEvent({
        type: 'devicemotion',
        accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 },
        rotationRate: { alpha: -90, beta: 0, gamma: 0 }
      });
    }
    assert.ok(env.dev.getState().player.heading >= 35 && env.dev.getState().player.heading <= 55, `3D Gyro must keep tracking turns during Riddle, got ${env.dev.getState().player.heading}`);
    env.dev.actions.answerRiddle(env.dev.getState().activeRiddle.correct);
    env.dev.actions.deliverPortal();

    // 3. Small 2.5m bedroom: catching 0.9m from center auto-delivers when walking back to (0,0)!
    doc.getElementById('chkRiddlesEnabled').checked = false;
    doc.getElementById('chkRiddlesEnabled').dispatchEvent({ type: 'change', target: doc.getElementById('chkRiddlesEnabled') });
    const rSlider = doc.getElementById('indoorRadiusSlider');
    rSlider.value = '2.5';
    rSlider.dispatchEvent({ type: 'input', target: rSlider });
    env.dev.setPlayer({ x: 0, y: 0.9, heading: 0 });
    env.dev.spawnEncounter({ creatureId: 'frog', distM: 0.3, bearingRelDeg: 0 });
    env.dev.actions.interact();
    assert.equal(env.dev.getState().carriedCreatures.length, 1);
    env.dev.setPlayer({ x: 0.1, y: 0.1, heading: 180 });
    env.dev.advanceTime(200);
    assert.equal(env.dev.getState().carriedCreatures.length, 0, 'Small 2.5m bedroom catch 0.9m from center must auto-deliver on return to center');

    // 4. SAF-001: Crossing the configured indoor boundary MUST announce Stop safety immediately (never suppressed by grace behind win voice)
    env.dev.setPlayer({ x: 0, y: 2.0, heading: 0 });
    env.dev.spawnEncounter({ creatureId: 'bee', distM: 0.3, bearingRelDeg: 0 });
    env.dev.actions.interact();
    env.dev.setPlayer({ x: 0, y: 4.5, heading: 0 }); // past 2.5m bedroom boundary right after catch
    env.dev.advanceTime(120);
    assert.ok(/stop.*edge of your indoor play area/i.test(env.dev.audio.inspect().lastSpokenText), 'SAF-001: Actual boundary crossing must immediately take priority over catch voice');
    env.dev.actions.deliverPortal();

    // 5. Zero background #indoorSensorStatus or #logBox churn while Quick Settings / Settings is open (even paused & SR mode OFF)
    env.dev.actions.pause();
    doc.getElementById('btnQuickSettings').click();
    const beforeTxt = doc.getElementById('indoorSensorStatus').textContent;
    const beforeLogs = doc.getElementById('logBox').children.length;
    env.dev.advanceTime(500);
    for (let i = 0; i < 30; i++) {
      env.dev.advanceTime(16.67);
      env.window.dispatchEvent({
        type: 'devicemotion',
        accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 },
        rotationRate: { alpha: -120, beta: 0, gamma: 0 }
      });
    }
    const afterTxt = doc.getElementById('indoorSensorStatus').textContent;
    assert.equal(afterTxt, beforeTxt, `Quick Settings #indoorSensorStatus must NOT churn live while drawer is open (protects VoiceOver/TalkBack focus), changed to: ${afterTxt}`);
    assert.equal(doc.getElementById('logBox').children.length, beforeLogs, 'Background events must not mutate #logBox while Quick Settings is open');
    env.cleanup();
  });
});

describe('16. Critic & Focus Group Roadmap Milestones (Onboarding, 5-Step Tutorial, Storybook, CVI, Adult Grace, Walk Goals)', () => {
  it('M1: renders 3-tap Welcome Card on first visit, uses radio semantics on mode bar, and declutters Quick Settings', () => {
    const env = createGameEnv();
    const doc = env.document;

    // 1. Radio semantics on top mode bar
    const radioGrp = doc.getElementById('modeRadioGroup');
    const rIndoor = doc.getElementById('chkModeIndoor');
    const rOutdoor = doc.getElementById('chkModeOutdoor');
    assert.equal(radioGrp.getAttribute('role'), 'radiogroup');
    assert.equal(rIndoor.type, 'radio');
    assert.equal(rOutdoor.type, 'radio');
    assert.equal(rIndoor.getAttribute('name'), 'playMode');
    assert.equal(rOutdoor.getAttribute('name'), 'playMode');

    // 2. Quick Settings decluttered for indoor calibration while unifying outdoor OSM map controls & status in one pane
    const drawer = doc.getElementById('quickSettingsDrawer');
    assert.equal(drawer.contains(doc.getElementById('stepSensSelect')), false);
    assert.equal(drawer.contains(doc.getElementById('jumpLureSlider')), false);
    assert.equal(doc.getElementById('secIndoor').contains(doc.getElementById('stepSensSelect')), true);
    assert.equal(doc.getElementById('secIndoor').contains(doc.getElementById('jumpLureSlider')), true);
    assert.equal(doc.getElementById('quickOutdoorPane').contains(doc.getElementById('osmPresetSelect')), true);
    assert.equal(doc.getElementById('quickOutdoorPane').contains(doc.getElementById('btnFetchOsm')), true);
    assert.equal(doc.getElementById('quickOutdoorPane').contains(doc.getElementById('osmStatusText')), true);
    assert.equal(doc.getElementById('secGps').contains(doc.getElementById('btnOpenOutdoorQuick')), true);

    // 3. First-run Welcome Card visible on fresh storage; 3-tap setup updates language, age profile, and SR mode cleanly
    const card = doc.getElementById('welcomeCard');
    assert.equal(card.classList.contains('hidden'), false);
    assert.equal(env.dev.getState().onboardingDone, false);

    doc.getElementById('btnWelcomeLangEn').click();
    assert.equal(env.dev.getState().lang, 'en');
    assert.equal(doc.getElementById('btnWelcomeLangEn').getAttribute('aria-pressed'), 'true');
    assert.equal(doc.getElementById('btnWelcomeLangIs').getAttribute('aria-pressed'), 'false');

    doc.getElementById('btnWelcomeAgeUnder6').click();
    assert.equal(doc.getElementById('ageProfileSelect').value, 'under6');
    assert.equal(doc.getElementById('chkCalmMode').checked, true);
    assert.equal(doc.getElementById('btnWelcomeAgeUnder6').getAttribute('aria-pressed'), 'true');

    doc.getElementById('btnWelcomeSr').click();
    assert.equal(doc.getElementById('chkSrMode').checked, true);
    assert.equal(doc.getElementById('btnWelcomeSr').getAttribute('aria-pressed'), 'true');

    // Dismissing with Ready button hides card, persists onboardingDone=true, and focuses #btnStart
    const doneBtn = doc.getElementById('btnWelcomeDone');
    doneBtn.focus();
    doneBtn.click();
    assert.equal(card.classList.contains('hidden'), true);
    assert.equal(env.dev.getState().onboardingDone, true);
    assert.equal(doc.activeElement, doc.getElementById('btnStart'));

    // Reload stays dismissed and preserves chosen setup
    const saved = Object.fromEntries(env.storage._map.entries());
    env.cleanup();
    const reloaded = createGameEnv({ initialStorage: saved });
    assert.equal(reloaded.dev.getState().onboardingDone, true);
    assert.equal(reloaded.document.getElementById('welcomeCard').classList.contains('hidden'), true);
    assert.equal(reloaded.dev.getState().lang, 'en');
    assert.equal(reloaded.document.getElementById('chkSrMode').checked, true);
    reloaded.cleanup();

    // Auto-dismiss on Start (brand new user clicking Start directly)
    const fresh = createGameEnv();
    assert.equal(fresh.document.getElementById('welcomeCard').classList.contains('hidden'), false);
    fresh.document.getElementById('btnStart').click();
    assert.equal(fresh.document.getElementById('welcomeCard').classList.contains('hidden'), true);
    assert.equal(fresh.dev.getState().onboardingDone, true);
    fresh.cleanup();
  });

  // Assignment 8G owner decision update: under6 now defaults to Home Portal OFF (4-step tutorial) so youngest
  // players can catch freely. The 5-step portal escort and mid-Step-5 toggle OFF paths remain tested explicitly below.
  it('M2: defaults Under-6 to 4-step no-portal tutorial indoors, and runs 5-step Fairytale Portal tutorial when explicitly enabled', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });

    // 1. Under-6 profile defaults to Riddles OFF AND Home Portal OFF (4-step tutorial, no forced quiz or escort).
    const ageSel = doc.getElementById('ageProfileSelect');
    ageSel.value = 'under6';
    ageSel.dispatchEvent({ type: 'change', target: ageSel });
    assert.equal(doc.getElementById('chkRiddlesEnabled').checked, false);
    assert.equal(doc.getElementById('chkHomePortal').checked, false);

    doc.getElementById('btnTutorial').click();
    assert.equal(env.dev.getState().tutorialStep, 1);
    assert.equal(doc.getElementById('tutorialStepBadge').textContent, 'Step 1 / 4');
    assert.equal(env.dev.getState().riddlesActive, false, 'Under-6 Tutorial must not force riddles when Riddles are OFF');

    // Walk up to the Cricket -> catches directly and finishes without portal escort when portal is OFF
    env.dev.setPlayer({ x: 2.2, y: 0, heading: 90 });
    assert.equal(env.dev.getState().tutorialStep, 4);
    assert.ok(!doc.getElementById('tutorialText').textContent.toLowerCase().includes('riddle'), 'Under-6 Step 4 copy must not mention riddles');
    doc.getElementById('btnInteract').click();
    assert.equal(env.dev.getState().activeRiddle, null, 'Under-6 Tutorial catch must NOT open a riddle');
    assert.equal(env.dev.getState().carriedCreatures.length, 0);
    env.dev.advanceTime(2800);
    assert.equal(env.dev.getState().tutorialStep, 0);

    // 2. Explicitly enable Fairytale Portal for Under-6: Tutorial uses 5 steps and teaches Step 5 Portal escort!
    doc.getElementById('chkHomePortal').click();
    assert.equal(doc.getElementById('chkHomePortal').checked, true);
    doc.getElementById('btnTutorial').click();
    assert.equal(env.dev.getState().tutorialStep, 1);
    assert.equal(doc.getElementById('tutorialStepBadge').textContent, 'Step 1 / 5');
    env.dev.setPlayer({ x: 2.2, y: 0, heading: 90 });
    doc.getElementById('btnInteract').click();
    assert.equal(env.dev.getState().tutorialStep, 5, 'With Portal explicitly ON, Under-6 Tutorial advances to Step 5 Portal');
    assert.equal(env.dev.getState().carriedCreatures.length, 1);

    // Tapping Send Home via Portal finishes Tutorial cleanly
    doc.getElementById('btnDeliverPortal').click();
    env.dev.advanceTime(2800);
    assert.equal(env.dev.getState().tutorialStep, 0);
    assert.equal(env.dev.getState().carriedCreatures.length, 0);

    // 3. Toggling Portal OFF mid-Step 5 finishes tutorial cleanly instead of stranding the player
    doc.getElementById('btnTutorial').click();
    env.dev.setPlayer({ x: 2.2, y: 0, heading: 90 });
    doc.getElementById('btnInteract').click();
    assert.equal(env.dev.getState().tutorialStep, 5);
    doc.getElementById('chkHomePortal').click();
    assert.equal(env.dev.getState().tutorialStep, 0, 'Turning Portal OFF during Step 5 must finish tutorial cleanly');
    assert.equal(env.dev.getState().carriedCreatures.length, 0);

    // 4. Re-starting Tutorial with Portal OFF uses 4 steps (Step 1 / 4)
    doc.getElementById('btnTutorial').click();
    assert.equal(doc.getElementById('tutorialStepBadge').textContent, 'Step 1 / 4');
    env.cleanup();
  });

  it('M3: unlocks Fairytale Storybook chapters, persists portal deliveries, verifies 15 Gemini TTS story clips, and cleans up 3D chorus on tab switch', async () => {
    // 1. Verify all 15 Fairytale Storybook chapter clips exist in audio_bundle.json
    const raw = loadAudioBundle();
    for (const lang of ['is', 'en', 'da']) {
      for (const ch of ['ch1', 'ch2', 'ch3', 'ch4', 'ch5']) {
        assert.ok(raw.tts[`${lang}|story|${ch}`], `Missing storybook clip ${lang}|story|${ch}`);
      }
    }

    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });

    // 2. Initially 0 rescues -> Chorus button disabled, 0 unlocked chapters
    env.dev.actions.switchTab('collection');
    assert.equal(doc.getElementById('btnFairytaleChorus').disabled, true);
    assert.equal(doc.getElementById('storybookGrid').querySelectorAll('.unlocked').length, 0);

    // 3. Rescue 1 creature and deliver through Fairytale Portal -> unlocks Chapter 1, persists portalDelivered=1, enables Chorus!
    env.dev.actions.switchTab('play');
    await env.dev.actions.enableIndoor(true);
    if (doc.getElementById('chkMovementChallenges').checked) doc.getElementById('chkMovementChallenges').click();
    env.dev.spawnEncounter({ creatureId: 'owl', distM: 0.4, bearingRelDeg: 0 });
    env.dev.actions.interact();
    assert.equal(env.dev.getState().carriedCreatures.length, 1);
    env.dev.actions.deliverPortal();

    env.dev.actions.switchTab('collection');
    assert.equal(doc.getElementById('btnFairytaleChorus').disabled, false);
    assert.ok(doc.getElementById('collectionStats').textContent.includes('Through Portal: 1'));
    const unlockedChs = doc.getElementById('storybookGrid').querySelectorAll('.unlocked');
    assert.equal(unlockedChs.length, 1, '1 rescue must unlock Chapter 1');

    // Read Chapter 1 plays audio cleanly, and Visit Fairytale Land chorus stops cleanly on tab switch
    const readBtn = unlockedChs[0].querySelector('button');
    assert.ok(readBtn, 'Unlocked chapter must have a Read Chapter button');
    readBtn.click();
    await new Promise((r) => setTimeout(r, 15));

    const chorusBtn = doc.getElementById('btnFairytaleChorus');
    chorusBtn.click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(chorusBtn.getAttribute('aria-pressed'), 'true');

    env.dev.actions.switchTab('play');
    assert.equal(chorusBtn.getAttribute('aria-pressed'), 'false', 'Leaving Collection tab must stop Fairytale Land 3D chorus');

    // Persists portalDelivered across reload
    const saved = Object.fromEntries(env.storage._map.entries());
    env.cleanup();
    const reloaded = createGameEnv({ initialStorage: saved });
    reloaded.document.getElementById('langSelect').value = 'en';
    reloaded.document.getElementById('langSelect').dispatchEvent({ type: 'change', target: reloaded.document.getElementById('langSelect') });
    reloaded.dev.actions.switchTab('collection');
    assert.ok(reloaded.document.getElementById('collectionStats').textContent.includes('Through Portal: 1'));
    assert.equal(reloaded.document.getElementById('storybookGrid').querySelectorAll('.unlocked').length, 1);
    reloaded.cleanup();
  });

  it('M4: moves High Contrast Sunlight toggle to Quick Settings, provides pure-black CVI Focus View, and auto-hides 2.5s Radar Peek', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);

    // 1. High Contrast / Sunlight lives in Quick Settings (fast walk toggle), CVI Focus lives in Settings -> Voice, Cues & Accessibility
    const drawer = doc.getElementById('quickSettingsDrawer');
    assert.equal(drawer.contains(doc.getElementById('chkHighContrast')), true);
    assert.equal(doc.getElementById('secVoiceA11y').contains(doc.getElementById('chkCviFocus')), true);

    // 2. 2.5-second Radar Peek shows #radarCard briefly in Simple mode and auto-hides after 2500ms
    assert.equal(doc.getElementById('radarCard').classList.contains('hidden'), true);
    assert.equal(doc.getElementById('btnRadarPeek').classList.contains('hidden'), false);
    doc.getElementById('btnRadarPeek').click();
    assert.equal(env.dev.getState().radarPeekActive, true);
    assert.equal(doc.getElementById('radarCard').classList.contains('hidden'), false);
    env.dev.advanceTime(2600);
    assert.equal(env.dev.getState().radarPeekActive, false);
    assert.equal(doc.getElementById('radarCard').classList.contains('hidden'), true);

    // Pausing or switching tabs cancels an active Radar Peek cleanly
    await env.dev.actions.enableIndoor(true);
    doc.getElementById('btnRadarPeek').click();
    assert.equal(env.dev.getState().radarPeekActive, true);
    env.dev.actions.pause();
    assert.equal(env.dev.getState().radarPeekActive, false);
    assert.equal(doc.getElementById('radarCard').classList.contains('hidden'), true);

    // 3. CVI Focus View shows single glowing target during active play, updates glyph for Portal escort, and exits cleanly with focus restoration
    doc.getElementById('chkCviFocus').click();
    assert.equal(env.dev.getState().cviFocus, true);
    assert.equal(doc.getElementById('cviFocusCard').classList.contains('hidden'), true, 'CVI Focus stays hidden while paused');

    env.dev.actions.start();
    env.dev.spawnEncounter({ creatureId: 'owl', distM: 0.5, bearingRelDeg: 0 });
    assert.equal(doc.getElementById('cviFocusCard').classList.contains('hidden'), false);
    assert.equal(doc.getElementById('btnCviAction').disabled, false);

    // Exit CVI Focus while focused on #btnCviExit restores focus cleanly to Play controls
    const exitBtn = doc.getElementById('btnCviExit');
    exitBtn.focus();
    exitBtn.click();
    assert.equal(env.dev.getState().cviFocus, false);
    assert.equal(doc.getElementById('cviFocusCard').classList.contains('hidden'), true);
    assert.equal(doc.activeElement, doc.getElementById('btnAnnounce'));

    // Re-enable CVI Focus and verify persistence across reload
    doc.getElementById('chkCviFocus').click();
    const saved = Object.fromEntries(env.storage._map.entries());
    env.cleanup();
    const reloaded = createGameEnv({ initialStorage: saved });
    assert.equal(reloaded.dev.getState().cviFocus, true);
    assert.equal(reloaded.document.getElementById('chkCviFocus').checked, true);
    reloaded.cleanup();
  });

  it('M5: protects Adult turn challenges from white-cane wobble (75 deg threshold + 2.5s settle grace) and persists optional Explorer tone', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    await env.dev.actions.enableIndoor(true);
    env.dev.actions.start();

    const ageSel = doc.getElementById('ageProfileSelect');
    ageSel.value = 'adult';
    ageSel.dispatchEvent({ type: 'change', target: ageSel });

    // 1. Wrong-direction 80 deg wobble during initial 2.5s cane-settle grace does NOT scurry adult!
    env.dev.sensors.setCompass(0);
    env.dev.spawnEncounter({ creatureId: 'fox', distM: 0.4, bearingRelDeg: 0 });
    env.dev.actions.startMovementChallenge('mv_h_l1'); // turn_left
    env.dev.advanceTime(800);
    env.dev.sensors.setCompass(80); // +80 deg right during settle grace
    assert.ok(env.dev.getState().activeMovement, 'Wrong-direction wobble during 2.5s cane-settle grace must not scurry adult');

    // 2. After 2.5s settle grace, a 65 deg wobble (< 75 deg threshold) STILL does not scurry adult!
    env.dev.advanceTime(2000);
    env.dev.sensors.setCompass(145); // +65 deg from 80 -> below 75 deg threshold
    assert.ok(env.dev.getState().activeMovement, '65 deg wrong-direction cane adjustment must not scurry adult');

    // 3. Deliberate +80 deg wrong turn after settle grace DOES scurry cleanly
    env.dev.advanceTime(500);
    env.dev.sensors.setCompass(225); // +80 deg from 145
    assert.equal(env.dev.getState().activeMovement, null, 'Deliberate 80 deg wrong turn after grace must scurry adult');

    // 4. Optional Explorer Tone swaps UI copy across is/en/da and persists across reload
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
    const toneSel = doc.getElementById('toneStyleSelect');
    assert.equal(toneSel.value, 'fairytale');
    toneSel.value = 'explorer';
    toneSel.dispatchEvent({ type: 'change', target: toneSel });
    assert.equal(env.dev.getState().toneStyle, 'explorer');
    assert.ok(doc.getElementById('uiSubtitle').textContent.includes('Orientation & Mobility'));
    assert.ok(doc.getElementById('lblHomePortal').textContent.includes('Home Base'));
    assert.ok(doc.getElementById('collectionHeading').textContent.includes('Acoustic Log'));

    const saved = Object.fromEntries(env.storage._map.entries());
    env.cleanup();
    const reloaded = createGameEnv({ initialStorage: saved });
    assert.equal(reloaded.dev.getState().toneStyle, 'explorer');
    assert.equal(reloaded.document.getElementById('toneStyleSelect').value, 'explorer');
    reloaded.cleanup();
  });

  it('M6: tracks Outdoor Walk Goals (3/5/8 rescues), speaks O&M trip summary on completion and via Speak O&M button, and persists preference', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
    env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
    doc.getElementById('chkModeOutdoor').click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(env.dev.getState().mode, 'gps');

    // Disable movement challenges, riddles, and Home Portal so 3 outdoor rescues complete directly on catch (WP3 Section 8)
    if (doc.getElementById('chkMovementChallenges').checked) doc.getElementById('chkMovementChallenges').click();
    if (doc.getElementById('chkRiddlesEnabled').checked) doc.getElementById('chkRiddlesEnabled').click();
    if (doc.getElementById('chkHomePortal') && doc.getElementById('chkHomePortal').checked) doc.getElementById('chkHomePortal').click();

    // 1. Set Walk Goal to 3 rescues
    const goalSel = doc.getElementById('walkGoalSelect');
    goalSel.value = '3';
    goalSel.dispatchEvent({ type: 'change', target: goalSel });
    assert.equal(env.dev.getState().walkGoalCount, 3);
    assert.equal(env.dev.getState().walkGoalProgress, 0);

    env.dev.actions.start();
    // 2. Complete 2 rescues -> progress = 2
    for (let i = 0; i < 2; i++) {
      env.dev.spawnEncounter({ creatureId: 'owl', distM: 1.0, bearingRelDeg: 0 });
      env.dev.actions.interact();
    }
    assert.equal(env.dev.getState().walkGoalProgress, 2);

    // 3. 3rd rescue completes Walk Goal (resets progress to 0 and logs/speaks O&M summary!)
    doc.getElementById('chkSrMode').click();
    env.dev.spawnEncounter({ creatureId: 'fox', distM: 1.0, bearingRelDeg: 0 });
    env.dev.actions.interact();
    if (env.dev.getState().activeRiddle) env.dev.actions.answerRiddle(env.dev.getState().activeRiddle.correct);
    assert.equal(env.dev.getState().walkGoalProgress, 0, 'Completing Walk Goal must reset progress for next walk');
    assert.ok(doc.getElementById('srLive').textContent.includes('Walk Goal of 3 rescues'), `Expected Walk Goal O&M summary in #srLive, got: ${doc.getElementById('srLive').textContent}`);

    // 4. Tapping Speak Walk Summary button in Settings announces full walk metrics cleanly
    doc.getElementById('btnSpeakOm').click();
    assert.ok(doc.getElementById('srLive').textContent.includes('Walk summary: 3 rescues'), `Expected spoken Walk summary, got: ${doc.getElementById('srLive').textContent}`);

    // 5. Persists walkGoalCount across reload
    const saved = Object.fromEntries(env.storage._map.entries());
    env.cleanup();
    const reloaded = createGameEnv({ initialStorage: saved });
    assert.equal(reloaded.dev.getState().walkGoalCount, 3);
    assert.equal(reloaded.document.getElementById('walkGoalSelect').value, '3');
    reloaded.cleanup();
  });

  it('v1.8.1 polish: hides mainPlayCard under CVI Focus (with Pause), displays Walk Goal progress on modePill, speaks neutral Explorer check-in, and syncs manuals', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });

    // 1. Full-hide CVI Focus hides #mainPlayCard during active play and restores it cleanly via #btnCviPause
    await env.dev.actions.enableIndoor(true);
    doc.getElementById('chkCviFocus').click();
    assert.equal(doc.getElementById('cviFocusCard').classList.contains('hidden'), false);
    assert.equal(doc.getElementById('mainPlayCard').classList.contains('hidden'), true, 'CVI Focus must hide #mainPlayCard completely');
    const cviPause = doc.getElementById('btnCviPause');
    cviPause.focus();
    cviPause.click();
    assert.equal(env.dev.getState().running, false);
    assert.equal(doc.getElementById('cviFocusCard').classList.contains('hidden'), true);
    assert.equal(doc.getElementById('mainPlayCard').classList.contains('hidden'), false, 'Pausing from CVI Focus must restore #mainPlayCard');
    assert.equal(doc.activeElement, doc.getElementById('btnStart'), 'Pausing from CVI Focus must restore focus to Start');
    doc.getElementById('chkCviFocus').click(); // turn back off

    // 2. Neutral Explorer spoken check-in uses Home Base phrasing instead of Fairytale Portal MP3
    doc.getElementById('toneStyleSelect').value = 'explorer';
    doc.getElementById('toneStyleSelect').dispatchEvent({ type: 'change', target: doc.getElementById('toneStyleSelect') });
    doc.getElementById('chkSrMode').click();
    if (doc.getElementById('chkMovementChallenges').checked) doc.getElementById('chkMovementChallenges').click();
    env.dev.actions.start();
    env.dev.spawnEncounter({ creatureId: 'owl', distM: 0.4, bearingRelDeg: 0 });
    env.dev.actions.interact();
    env.dev.actions.deliverPortal();
    assert.ok(doc.getElementById('srLive').textContent.includes('Home Base check-in complete'), `Expected Explorer Home Base check-in, got: ${doc.getElementById('srLive').textContent}`);

    // 3. Walk Goal progress renders live on #modePill in Outdoor Mode
    env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
    doc.getElementById('chkModeOutdoor').click();
    await new Promise((r) => setTimeout(r, 15));
    const goalSel = doc.getElementById('walkGoalSelect');
    goalSel.value = '5';
    goalSel.dispatchEvent({ type: 'change', target: goalSel });
    env.dev.actions.start();
    env.dev.spawnEncounter({ creatureId: 'fox', distM: 1.0, bearingRelDeg: 0 });
    env.dev.actions.interact();
    // WP3 Section 8: With Home Portal active, a rescue completes on Home Base delivery
    if (env.dev.getState().carriedCreatures.length > 0) env.dev.actions.deliverPortal();
    assert.ok(doc.getElementById('modePill').textContent.includes('1/5'), `Expected live 1/5 Walk Goal tag on #modePill, got: ${doc.getElementById('modePill').textContent}`);

    // 4. Built-in Indoor Manual accurately points Step Sensitivity to Settings -> Indoor Mode
    assert.ok(doc.getElementById('manBodyIndoor').textContent.includes('Settings → Indoor Fine-Tuning'));
    env.cleanup();
  });

  it('v1.14.0 Menu & Onboarding polish: live age hint, Welcome Tutorial/3D-Test/Reopen, mode-aware Settings accordions, Escape dismissal, and clean select labels', async () => {
    const env = createGameEnv();
    try {
    const doc = env.document;
    env.dev.advanceTime(10);

    // 1. Switch to English via Welcome Card pill -> verifies speaker + head-tracking headphone hint, live age summary, and 0.52m stride consistency
    doc.getElementById('btnWelcomeLangEn').click();
    assert.ok(/speaker/i.test(doc.getElementById('welcomeSub').textContent), 'Welcome subtitle should note phone speaker playability');
    assert.ok(/head-tracking headphone/i.test(doc.getElementById('welcomeSub').textContent), 'Welcome subtitle should recommend head-tracking headphones');
    const ageHint = doc.getElementById('welcomeAgeHint');
    assert.ok(/creatures|puzzles|points/i.test(ageHint.textContent), `Default 6-12 welcome age hint must show friendly summary, got: ${ageHint.textContent}`);

    doc.getElementById('btnWelcomeAgeUnder6').click();
    assert.ok(/Gentle play|No time pressure/i.test(ageHint.textContent), 'Welcome age hint must update live for Under 6');
    doc.getElementById('btnWelcomeAge6to12').click();
    assert.ok(Math.abs(env.dev.getState().strideM - 0.52) < 0.001, `6-12 profile strideM must match 0.52m preset, got ${env.dev.getState().strideM}`);
    assert.ok(/creatures|puzzles|points/i.test(ageHint.textContent));

    // 2. Test 3D Sound button on Welcome Card runs audio test without dismissing card; Start Tutorial dismisses card and starts Step 1
    doc.getElementById('btnWelcomeTestAudio').click();
    assert.equal(doc.getElementById('welcomeCard').classList.contains('hidden'), false, 'Test 3D Sound should keep Welcome Card open');
    doc.getElementById('btnWelcomeTutorial').click();
    assert.equal(doc.getElementById('welcomeCard').classList.contains('hidden'), true, 'Start Tutorial from Welcome Card must dismiss Welcome Card');
    assert.equal(env.dev.getState().tutorialStep, 1, 'Start Tutorial from Welcome Card must enter Tutorial Step 1');
    doc.getElementById('btnSkipTutorial').click();

    // 3. Reopen Welcome Setup from Settings pauses running game, switches to Play tab, re-shows Welcome Card, and focuses title
    doc.getElementById('tabSettings').click();
    assert.equal(doc.getElementById('btnReopenWelcome').textContent, 'Reopen Welcome Setup');
    assert.equal(doc.getElementById('secIndoor').open, false, 'Top-level Settings sections must remain collapsed by default in Indoor Mode');
    assert.equal(doc.getElementById('secGps').open, false, 'Top-level Settings sections must remain collapsed by default');

    // Switching to Outdoor while on Settings keeps Settings accordions cleanly collapsed (no surprise DOM expansion)
    env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
    doc.getElementById('chkModeOutdoor').click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(doc.getElementById('secGps').open, false, 'Switching to Outdoor on Settings must not force-expand Outdoor accordion');
    assert.equal(doc.getElementById('secIndoor').open, false, 'Switching to Outdoor on Settings must keep Indoor accordion collapsed');

    // Reopen Quick Setup brings user back to Play with Welcome Card visible and focused
    doc.getElementById('btnReopenWelcome').click();
    assert.equal(env.dev.getState().activeTab, 'play');
    assert.equal(doc.getElementById('welcomeCard').classList.contains('hidden'), false, 'Reopen Quick Setup must show Welcome Card');
    assert.equal(doc.activeElement && doc.activeElement.id, 'welcomeTitle', 'Reopen Quick Setup must focus #welcomeTitle');
    doc.getElementById('btnWelcomeDone').click();

    // 4. Quick Settings Drawer focuses #quickDrawerTitle on open, and Escape closes it with focus restored to #btnQuickSettings
    const btnQs = doc.getElementById('btnQuickSettings');
    const qsDrawer = doc.getElementById('quickSettingsDrawer');
    btnQs.click();
    assert.equal(qsDrawer.classList.contains('hidden'), false, 'Quick Settings drawer must open on click');
    assert.equal(btnQs.getAttribute('aria-expanded'), 'true');
    assert.equal(doc.activeElement && doc.activeElement.id, 'quickDrawerTitle', 'Opening Quick Settings must focus #quickDrawerTitle for TalkBack/VoiceOver');
    doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(qsDrawer.classList.contains('hidden'), true, 'Escape key must close Quick Settings drawer');
    assert.equal(btnQs.getAttribute('aria-expanded'), 'false');
    assert.equal(doc.activeElement && doc.activeElement.id, 'btnQuickSettings', 'Escape closing Quick Settings must restore focus to Quick Settings button');

    // 5. Escape closes Outdoor Import panel when open
    doc.getElementById('btnZoneImportToggle').click();
    assert.equal(doc.getElementById('outdoorImportRow').classList.contains('hidden'), false);
    doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(doc.getElementById('outdoorImportRow').classList.contains('hidden'), true, 'Escape key must close Outdoor Import row');

    // 6. Clean VoiceOver options: zero flag emojis in #langSelect and concise labels in #headsetModeSelect
    const langOpts = Array.from(doc.getElementById('langSelect').children).map((o) => o.textContent);
    for (const txt of langOpts) {
      assert.equal(/[\u{1F1E6}-\u{1F1FF}]/u.test(txt), false, `Language option must not contain flag emoji: ${txt}`);
    }
    const hsOpts = Array.from(doc.getElementById('headsetModeSelect').children).map((o) => o.textContent);
    for (const txt of hsOpts) {
      assert.ok(txt.length > 0 && txt.length <= 40, `Headset option must be concise (<=40 chars), got (${txt.length}): ${txt}`);
    }

    // 7. Zero keyboard or desktop mentions remain in the UI across all 3 languages
    assert.equal(doc.getElementById('uiKbdHint'), null, '#uiKbdHint must be removed');
    for (const lang of ['is', 'en', 'da']) {
      doc.getElementById('langSelect').value = lang;
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      const checkedTexts = [
        doc.getElementById('grpAdvPhone').textContent,
        doc.getElementById('lblPhoneModeNote').textContent,
        doc.getElementById('lblComputerControls').textContent
      ].join(' ');
      assert.equal(/keyboard|lyklabor|tastatur|WASD|desktop|computer|tölv/i.test(checkedTexts), false, `Found keyboard/desktop text in ${lang}: ${checkedTexts}`);
    }

    // 8. PWA manifest icons exist and are pre-cached in sw.js; ttsBuffers clears cleanly on language switch
    const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'docs', 'manifest.json'), 'utf8'));
    assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2, 'manifest.json must declare 192 and 512 icons');
    for (const ic of manifest.icons) {
      const iconFile = path.join(__dirname, '..', 'docs', ic.src.replace(/^\.\//, ''));
      assert.ok(fs.existsSync(iconFile) && fs.statSync(iconFile).size > 1000, `Missing or empty PWA icon: ${ic.src}`);
    }
    const swSrc = fs.readFileSync(path.join(__dirname, '..', 'docs', 'sw.js'), 'utf8');
    assert.ok(swSrc.includes('icon-192.png') && swSrc.includes('icon-512.png'), 'sw.js must pre-cache PWA icons');
    assert.equal(env.dev.getState().ttsBufferCount, 0, 'Language switch must clear decoded ttsBuffers cache');
    } finally {
      env.cleanup();
    }
  });
});

describe('17. Custom Walked GPS Boundary (Perimeter Mode) & Outdoor Home Base Selection', () => {
  it('walks a 50m x 18m rectangular GPS perimeter, guards close/crossed corners, ends with Home Base selection when Portal is ON, and keeps spawns & scurries strictly inside', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
    env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
    doc.getElementById('chkModeOutdoor').click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(env.dev.getState().mode, 'gps');

    // Turn Outdoor Fairytale Portal (Home Base Return) ON so perimeter setup ends with Home Base selection!
    if (!doc.getElementById('chkHomePortal').checked) doc.getElementById('chkHomePortal').click();
    if (doc.getElementById('chkMovementChallenges').checked) doc.getElementById('chkMovementChallenges').click();
    if (doc.getElementById('chkRiddlesEnabled').checked) doc.getElementById('chkRiddlesEnabled').click();

    // Switch Outdoor Area Mode to 'custom' (Walked Boundary)
    const modeSel = doc.getElementById('outdoorAreaModeSelect');
    modeSel.value = 'custom';
    modeSel.dispatchEvent({ type: 'change', target: modeSel });
    assert.equal(doc.getElementById('outdoorCustomZoneWrap').classList.contains('hidden'), false);
    assert.equal(doc.getElementById('outdoorRadiusWrap').classList.contains('hidden'), true);

    // Emit initial GPS lock at Corner 1 (0, 0)
    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5 });
    doc.getElementById('btnZoneStart').click();
    assert.equal(env.dev.getState().customZone.phase, 'recording');

    // Mark Corner 1 via hands-free headset single click!
    env.dev.actions.headset('single', 'media');
    assert.equal(env.dev.getState().customZone.draftCount, 1);

    // Duplicate mark < 2.5m from Corner 1 must be rejected cleanly
    env.dev.gps.emitLocalMeters({ x: 1.0, y: 0.5, accuracy: 5 });
    doc.getElementById('btnZoneMarkCorner').click();
    assert.equal(env.dev.getState().customZone.draftCount, 1, 'Corner within 2.5m of previous corner must be rejected');

    // Walk along 50m x 18m rectangle: Corner 2 (50, 0), Corner 3 (50, 18)
    env.dev.gps.emitLocalMeters({ x: 50, y: 0, accuracy: 5 });
    doc.getElementById('btnZoneMarkCorner').click();
    env.dev.gps.emitLocalMeters({ x: 50, y: 18, accuracy: 5 });
    doc.getElementById('btnZoneMarkCorner').click();

    // Test self-intersecting bowtie rejection: drop a crossed Corner 4 at (25, -10) -> must refuse Finish Boundary!
    env.dev.gps.emitLocalMeters({ x: 25, y: -10, accuracy: 5 });
    doc.getElementById('btnZoneMarkCorner').click();
    assert.equal(env.dev.getState().customZone.draftCount, 4);
    doc.getElementById('btnZoneFinishCorners').click();
    assert.equal(env.dev.getState().customZone.phase, 'recording', 'Self-intersecting bowtie boundary must be rejected');

    // Undo crossed Corner 4 and mark true Corner 4 at (0, 18) -> Finish Boundary enters Step 2: Choose Home Base!
    doc.getElementById('btnZoneUndoCorner').click();
    assert.equal(env.dev.getState().customZone.draftCount, 3);
    env.dev.gps.emitLocalMeters({ x: 0, y: 18, accuracy: 5 });
    doc.getElementById('btnZoneMarkCorner').click();
    assert.equal(env.dev.getState().customZone.draftCount, 4);

    doc.getElementById('btnZoneFinishCorners').click();
    assert.equal(env.dev.getState().customZone.phase, 'choose_home', 'With Outdoor Portal ON, finishing corners must open Home Base choice step');
    assert.equal(doc.getElementById('customZoneHomeStep').classList.contains('hidden'), false);

    // Walk to the schoolyard gate at (2, 9), name the zone, and choose "Set Home Base Where I Stand"!
    env.dev.gps.emitLocalMeters({ x: 2, y: 9, accuracy: 5 });
    doc.getElementById('customZoneNameInput').value = 'Schoolyard North';
    doc.getElementById('btnZoneHomeHere').click();

    const st = env.dev.getState();
    assert.equal(st.customZone.phase, 'idle');
    assert.equal(st.customZone.activeZone.name, 'Schoolyard North');
    assert.equal(st.customZone.activeZone.homeMode, 'here');
    assert.ok(Math.abs(st.customZone.metrics.widthM - 50) <= 2, `Expected ~50m length, got ${st.customZone.metrics.widthM}`);
    assert.ok(Math.abs(st.customZone.metrics.heightM - 18) <= 2, `Expected ~18m width, got ${st.customZone.metrics.heightM}`);
    assert.ok(Math.hypot(st.parkCenter.x - 2, st.parkCenter.y - 9) < 0.5, `Expected Home Base at gate (2,9), got (${st.parkCenter.x.toFixed(1)}, ${st.parkCenter.y.toFixed(1)})`);

    // Verify all spawned creatures stay strictly inside the 50m x 18m rectangle with inner safety margin!
    env.dev.actions.start();
    assert.ok(st.targets.length > 0);
    for (const tg of st.targets) {
      assert.ok(tg.x >= 0.5 && tg.x <= 49.5, `Target x=${tg.x.toFixed(1)} escaped 0..50m rectangle`);
      assert.ok(tg.y >= 0.5 && tg.y <= 17.5, `Target y=${tg.y.toFixed(1)} escaped 0..18m rectangle`);
    }

    // Verify 3m out-of-bounds hysteresis: 1.5m outside edge does NOT warn, 5m outside DOES warn!
    env.dev.setPlayer({ x: 25, y: 19.5, heading: 0 });
    const warnBefore = env.dev.audio.inspect().lastSpokenText;
    env.dev.advanceTime(150);
    assert.equal(env.dev.audio.inspect().lastSpokenText, warnBefore, '1.5m GPS wobble past edge must not trigger boundary alarm');

    env.dev.advanceTime(9000);
    env.dev.setPlayer({ x: 25, y: 23.5, heading: 0 }); // 5.5m outside edge -> warns!
    assert.ok(env.dev.audio.inspect().lastSpokenText.toLowerCase().includes('outside'), `Expected out-of-bounds warning at 5.5m past fence, got: ${env.dev.audio.inspect().lastSpokenText}`);

    // Verify Peek Map radar renders walked polygon without errors
    doc.getElementById('btnRadarPeek').click();
    env.dev.advanceTime(100);

    // Reload persistence: saved lat/lon zone survives reload and stays selected
    const saved = Object.fromEntries(env.storage._map.entries());
    env.cleanup();
    const reloaded = createGameEnv({ initialStorage: saved });
    assert.equal(reloaded.dev.getState().outdoorAreaMode, 'custom');
    assert.equal(reloaded.dev.getState().customZone.activeZone.name, 'Schoolyard North');
    assert.equal(reloaded.dev.getState().customZone.localPoly.length, 4);
    reloaded.cleanup();
  });

  it('auto-finalizes with zone center when Outdoor Portal is OFF, supports Move Home Base Here, and cleans up on zone delete', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
    env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
    doc.getElementById('chkModeOutdoor').click();
    await new Promise((r) => setTimeout(r, 15));

    // Outdoor Portal is OFF by default -> Finish Boundary finalizes directly to centroid without extra step!
    assert.equal(env.dev.getState().homePortalActive, false);
    const modeSel = doc.getElementById('outdoorAreaModeSelect');
    modeSel.value = 'custom';
    modeSel.dispatchEvent({ type: 'change', target: modeSel });

    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 4 });
    doc.getElementById('btnZoneStart').click();
    for (const pt of [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 20 }, { x: 0, y: 20 }]) {
      env.dev.gps.emitLocalMeters({ x: pt.x, y: pt.y, accuracy: 4 });
      doc.getElementById('btnZoneMarkCorner').click();
    }
    // Name the custom boundary BEFORE finishing even while Outdoor Portal is OFF!
    assert.equal(doc.getElementById('customZoneNameRow').classList.contains('hidden'), false, 'Zone name input must be visible while recording even when Outdoor Portal is OFF');
    doc.getElementById('customZoneNameInput').value = 'Quiet Lawn';
    doc.getElementById('btnZoneFinishCorners').click();
    assert.equal(env.dev.getState().customZone.phase, 'idle');
    assert.equal(env.dev.getState().customZone.activeZone.name, 'Quiet Lawn');
    assert.equal(env.dev.getState().customZone.activeZone.homeMode, 'center');
    assert.ok(Math.hypot(env.dev.getState().parkCenter.x - 20, env.dev.getState().parkCenter.y - 10) < 0.5, 'Centroid Home Base must be at (20, 10)');

    // Move Home Base Here updates Home Base to (5, 10) and persists
    env.dev.gps.emitLocalMeters({ x: 5, y: 10, accuracy: 4 });
    doc.getElementById('btnZoneMoveHome').click();
    assert.equal(env.dev.getState().customZone.activeZone.homeMode, 'here');
    assert.ok(Math.hypot(env.dev.getState().parkCenter.x - 5, env.dev.getState().parkCenter.y - 10) < 0.5);

    // Deleting the saved zone while focused inside #customZoneList clears active zone and restores focus to #btnZoneStart
    const delBtn = doc.getElementById('customZoneList').querySelectorAll('button')[2];
    assert.ok(delBtn);
    delBtn.focus();
    delBtn.click();
    assert.equal(env.dev.getState().customZone.activeZone, null);
    assert.equal(doc.activeElement, doc.getElementById('btnZoneStart'));
    env.cleanup();
  });
});

describe('18. Linear / Trail Mode: Record GPS Route with Configurable Turn Detection (25 / 45 / 90 deg)', () => {
  it('auto-detects turns according to selected threshold (25 vs 45 vs 90 deg), drops turn apexes, saves offline, and spawns creatures along the recorded route', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
    env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
    doc.getElementById('chkModeOutdoor').click();
    await new Promise((r) => setTimeout(r, 15));

    // Switch Outdoor Mode to Linear -> Record Route panel visible, default turn angle = 25 deg
    const modeSel = doc.getElementById('outdoorAreaModeSelect');
    modeSel.value = 'linear';
    modeSel.dispatchEvent({ type: 'change', target: modeSel });
    assert.equal(doc.getElementById('outdoorLinearRouteWrap').classList.contains('hidden'), false);
    const turnSel = doc.getElementById('linearTurnAngleSelect');
    assert.equal(turnSel.value, '25');

    // 1. Test 45 deg threshold: a 35 deg bend does NOT drop an auto point, while a 90 deg turn DOES!
    turnSel.value = '45';
    turnSel.dispatchEvent({ type: 'change', target: turnSel });
    assert.equal(env.dev.getState().linearRoute.turnAngleDeg, 45);

    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 4 });
    doc.getElementById('btnLinearStart').click();
    assert.equal(env.dev.getState().linearRoute.recording, true);
    assert.equal(env.dev.getState().linearRoute.draftCount, 1);

    // Walk East 20m, then bend 35 deg NE for 15m -> must stay at 1 point (35 < 45 deg)
    env.dev.gps.walkRoute([{ x: 10, y: 0 }, { x: 20, y: 0 }], 5, 4);
    env.dev.gps.walkRoute([{ x: 28.2, y: 5.7 }, { x: 32.3, y: 8.6 }], 5, 4);
    assert.equal(env.dev.getState().linearRoute.draftCount, 1, '35 deg bend must not trigger 45 deg turn detector');
    doc.getElementById('btnLinearCancel').click();
    assert.equal(env.dev.getState().linearRoute.recording, false);

    // 2. Test 25 deg threshold on the SAME 35 deg bend -> MUST auto-drop a turn point!
    turnSel.value = '25';
    turnSel.dispatchEvent({ type: 'change', target: turnSel });
    env.dev.setPlayer({ x: 0, y: 0, heading: 90 });
    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 4 });
    doc.getElementById('btnLinearStart').click();
    env.dev.gps.walkRoute([{ x: 10, y: 0 }, { x: 20, y: 0 }], 5, 4);
    env.dev.gps.walkRoute([{ x: 28.2, y: 5.7 }, { x: 34.0, y: 9.8 }], 5, 4);
    assert.equal(env.dev.getState().linearRoute.draftCount, 2, '35 deg bend must auto-record a turn point at 25 deg threshold');
    doc.getElementById('btnLinearCancel').click();

    // 3. Test 90 deg threshold: a 60 deg bend does NOT trigger, while a crisp 90 deg L-shaped school walk DOES drop the exact turn apex!
    turnSel.value = '90';
    turnSel.dispatchEvent({ type: 'change', target: turnSel });
    env.dev.setPlayer({ x: 0, y: 0, heading: 90 });
    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 4 });
    doc.getElementById('btnLinearStart').click();
    env.dev.gps.walkRoute([{ x: 10, y: 0 }, { x: 20, y: 0 }], 5, 4);
    env.dev.gps.walkRoute([{ x: 25, y: 8.66 }, { x: 30, y: 17.32 }], 5, 4);
    assert.equal(env.dev.getState().linearRoute.draftCount, 1, '60 deg bend must not trigger 90 deg corner detector');

    // Switching Outdoor Mode away from linear while recording cleanly cancels active draft
    modeSel.value = 'radius';
    modeSel.dispatchEvent({ type: 'change', target: modeSel });
    assert.equal(env.dev.getState().linearRoute.recording, false, 'Switching away from linear mode must cancel in-progress route draft');
    modeSel.value = 'linear';
    modeSel.dispatchEvent({ type: 'change', target: modeSel });

    env.dev.setPlayer({ x: 0, y: 0, heading: 90 });
    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 4 });
    doc.getElementById('btnLinearStart').click();
    env.dev.gps.walkRoute([{ x: 10, y: 0 }, { x: 20, y: 0 }, { x: 30, y: 0 }], 5, 4);
    env.dev.gps.walkRoute([{ x: 30, y: 10 }, { x: 30, y: 20 }, { x: 30, y: 30 }], 5, 4);
    assert.equal(env.dev.getState().linearRoute.draftCount, 2, '90 deg corner must auto-drop exact turn apex');

    doc.getElementById('linearRouteNameInput').value = 'School Trail';
    doc.getElementById('btnLinearFinish').click();
    const st = env.dev.getState();
    assert.equal(st.linearRoute.recording, false);
    assert.equal(st.linearRoute.activeRoute.name, 'School Trail');
    assert.equal(st.linearRoute.activeRoute.points.length, 3, 'Saved L-route must have Start + 90-deg Turn Apex + End');
    assert.ok(st.linearRoute.activeRoute.lengthM >= 55 && st.linearRoute.activeRoute.lengthM <= 65, `Expected ~60m trail, got ${st.linearRoute.activeRoute.lengthM}`);
    assert.ok(doc.getElementById('modePill').textContent.includes('School Trail'));

    // With OSM completely OFF, spawning from (0,0) facing East (90 deg) places creatures along the recorded East leg (y ~ 0, x in 10..35)!
    env.dev.setPlayer({ x: 0, y: 0, heading: 90 });
    doc.getElementById('spawnMinInput').value = '15';
    doc.getElementById('spawnMinInput').dispatchEvent({ type: 'change', target: doc.getElementById('spawnMinInput') });
    doc.getElementById('spawnMaxInput').value = '25';
    doc.getElementById('spawnMaxInput').dispatchEvent({ type: 'change', target: doc.getElementById('spawnMaxInput') });
    env.dev.actions.start();
    const tgs = env.dev.getState().targets;
    assert.ok(tgs.length > 0);
    for (const tg of tgs) {
      assert.ok(Math.abs(tg.y) <= 2.5 && tg.x >= 10 && tg.x <= 30.5, `Creature (${tg.x.toFixed(1)}, ${tg.y.toFixed(1)}) must spawn along recorded East trail leg`);
    }

    // Verify Radar draws recorded trail without errors
    doc.getElementById('btnRadarPeek').click();
    env.dev.advanceTime(100);

    // Reload persistence: saved route + 90 deg turn angle preference survive reload!
    const saved = Object.fromEntries(env.storage._map.entries());
    env.cleanup();
    const reloaded = createGameEnv({ initialStorage: saved });
    assert.equal(reloaded.dev.getState().outdoorAreaMode, 'linear');
    assert.equal(reloaded.dev.getState().linearRoute.turnAngleDeg, 90);
    assert.equal(reloaded.dev.getState().linearRoute.activeRoute.name, 'School Trail');
    assert.equal(reloaded.dev.getState().linearRoute.localLine.length, 3);
    reloaded.cleanup();
  });

  it('supports manual/headset waypoint marking, Undo, Use OSM Paths toggle, and Delete with clean focus restoration', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
    doc.getElementById('chkModeOutdoor').click();
    await new Promise((r) => setTimeout(r, 15));
    const modeSel = doc.getElementById('outdoorAreaModeSelect');
    modeSel.value = 'linear';
    modeSel.dispatchEvent({ type: 'change', target: modeSel });

    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 4 });
    doc.getElementById('btnLinearStart').click();

    // Mark Point via headset single click at (0, 15), then Undo, then mark again & save
    env.dev.gps.emitLocalMeters({ x: 0, y: 15, accuracy: 4 });
    env.dev.actions.headset('single', 'media');
    assert.equal(env.dev.getState().linearRoute.draftCount, 2);
    doc.getElementById('btnLinearUndoPt').click();
    assert.equal(env.dev.getState().linearRoute.draftCount, 1);

    env.dev.gps.emitLocalMeters({ x: 0, y: 20, accuracy: 4 });
    doc.getElementById('btnLinearMarkPt').click();
    assert.equal(env.dev.getState().linearRoute.draftCount, 2);
    doc.getElementById('btnLinearFinish').click();
    assert.ok(env.dev.getState().linearRoute.activeRoute);

    // Switch back to OSM paths cleanly
    const useOsmBtn = doc.getElementById('btnLinearUseOsm');
    useOsmBtn.focus();
    useOsmBtn.click();
    assert.equal(env.dev.getState().linearRoute.activeRoute, null);
    assert.equal(doc.activeElement, doc.getElementById('btnLinearStart'));

    // Reload saved route from list, then delete it and verify focus restoration
    const listBtns = doc.getElementById('linearRouteList').querySelectorAll('button');
    assert.equal(listBtns.length, 3);
    listBtns[0].click(); // Load
    assert.ok(env.dev.getState().linearRoute.activeRoute);
    const delBtn = doc.getElementById('linearRouteList').querySelectorAll('button')[2];
    delBtn.focus();
    delBtn.click();
    assert.equal(env.dev.getState().linearRoute.activeRoute, null);
    assert.equal(doc.activeElement, doc.getElementById('btnLinearStart'));
    env.cleanup();
  });

  it('keeps mediaAnchor awake while recording, guides off-trail & end-of-route turnaround, staggers trail spawns, signals Corner-1 loop close, and shares/imports zones & routes', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
    env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
    doc.getElementById('chkModeOutdoor').click();
    await new Promise((r) => setTimeout(r, 15));

    // 1. Custom Boundary: mediaAnchor starts while recording, Corner-1 proximity cue fires after 3+ corners, and Share link exports cleanly
    const modeSel = doc.getElementById('outdoorAreaModeSelect');
    modeSel.value = 'custom';
    modeSel.dispatchEvent({ type: 'change', target: modeSel });
    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 4 });
    doc.getElementById('btnZoneStart').click();
    assert.equal(env.dev.getState().recordingActive, true);
    assert.equal(doc.getElementById('mediaAnchor').paused, false, 'mediaAnchor must play during Custom Boundary recording for iOS headset clicks');

    doc.getElementById('btnZoneMarkCorner').click(); // (0,0)
    env.dev.gps.emitLocalMeters({ x: 40, y: 0, accuracy: 4 });
    doc.getElementById('btnZoneMarkCorner').click(); // (40,0)
    env.dev.gps.emitLocalMeters({ x: 40, y: 20, accuracy: 4 });
    doc.getElementById('btnZoneMarkCorner').click(); // (40,20)
    env.dev.gps.emitLocalMeters({ x: 0, y: 20, accuracy: 4 });
    doc.getElementById('btnZoneMarkCorner').click(); // (0,20)

    // Walk back within 5m of Corner 1 -> triggers loop-close proximity hint!
    env.dev.gps.emitLocalMeters({ x: 2, y: 1, accuracy: 4 });
    assert.equal(env.dev.getState().customZone.announcedLoopClose, true, 'Returning within 5.5m of Corner 1 must trigger loop-close cue');
    doc.getElementById('customZoneNameInput').value = 'Park Rect';
    doc.getElementById('btnZoneFinishCorners').click();
    assert.equal(env.dev.getState().recordingActive, false);
    assert.equal(doc.getElementById('mediaAnchor').paused, true, 'mediaAnchor must pause cleanly after finishing recording while game is paused');

    // Share Custom Zone -> produces compact ?share= URL
    const zoneShareBtn = doc.getElementById('customZoneList').querySelectorAll('button')[1];
    zoneShareBtn.click();
    const zoneShareUrl = env.dev.getState().lastShareUrl;
    assert.ok(zoneShareUrl.includes('?share='), `Expected share URL, got ${zoneShareUrl}`);

    // 2. Linear Mode: mediaAnchor active during recording, staggered 1D spawns, off-trail drift cue, end-of-route turnaround, Portal Home Base anchor, and Share link
    modeSel.value = 'linear';
    modeSel.dispatchEvent({ type: 'change', target: modeSel });
    const chkPortal = doc.getElementById('chkHomePortal');
    chkPortal.checked = true;
    chkPortal.dispatchEvent({ type: 'change', target: chkPortal });

    env.dev.setPlayer({ x: 0, y: 0, heading: 90 });
    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 4 });
    doc.getElementById('btnLinearStart').click();
    assert.equal(doc.getElementById('mediaAnchor').paused, false, 'mediaAnchor must play during Linear Route recording');
    env.dev.gps.walkRoute([{ x: 30, y: 0 }, { x: 60, y: 0 }], 6, 4);
    doc.getElementById('linearRouteNameInput').value = 'Straight Path';
    doc.getElementById('btnLinearFinish').click();
    assert.equal(doc.getElementById('mediaAnchor').paused, true);
    // Outdoor Home Base anchored cleanly to route start (0, 0) when Portal is ON!
    assert.ok(Math.hypot(env.dev.getState().parkCenter.x, env.dev.getState().parkCenter.y) < 1.0, 'Linear Home Base should anchor to route start when Portal is ON');

    // Staggered 1D spawns across 15..55m for 3 simultaneous creatures: spread out along the trail instead of clumping
    env.dev.setPlayer({ x: 0, y: 0, heading: 90 });
    const cntSel = doc.getElementById('activeCountSelect');
    cntSel.value = '3';
    cntSel.dispatchEvent({ type: 'change', target: cntSel });
    doc.getElementById('spawnMinInput').value = '15';
    doc.getElementById('spawnMinInput').dispatchEvent({ type: 'change', target: doc.getElementById('spawnMinInput') });
    doc.getElementById('spawnMaxInput').value = '55';
    doc.getElementById('spawnMaxInput').dispatchEvent({ type: 'change', target: doc.getElementById('spawnMaxInput') });
    env.dev.actions.start();
    const xs = env.dev.getState().targets.map((tg) => tg.x).sort((a, b) => a - b);
    assert.equal(xs.length, 3, 'Should spawn 3 creatures along recorded trail');
    assert.ok((xs[2] - xs[0]) >= 22, `Creatures should stagger across 15..55m, got x=[${xs.map((v) => v.toFixed(1)).join(', ')}]`);

    // Gentle off-trail drift cue when > 12m sideways off the recorded trail
    env.dev.advanceTime(9000);
    env.dev.setPlayer({ x: 25, y: 16, heading: 90 });
    env.dev.advanceTime(80);
    assert.ok(env.utterances.some((u) => /off the trail/i.test(u.text)), 'Drifting >12m sideways must speak gentle off-trail guidance');

    // End-of-route turnaround callout when arriving within 8m of the far end (60, 0)
    env.dev.advanceTime(16000);
    env.dev.setPlayer({ x: 56, y: 0, heading: 90 });
    env.dev.advanceTime(80);
    assert.equal(env.dev.getState().linearRoute.lastEndpointReached, 'end');
    assert.ok(env.utterances.some((u) => /End of Straight Path reached/i.test(u.text)), 'Reaching end of trail must announce turnaround');

    // Share Linear Route link
    env.dev.actions.pause();
    const routeShareBtn = doc.getElementById('linearRouteList').querySelectorAll('button')[1];
    routeShareBtn.click();
    const routeShareUrl = env.dev.getState().lastShareUrl;
    assert.ok(routeShareUrl.includes('?share='));
    env.cleanup();

    // 3. Fresh phone imports BOTH shared zone & shared route cleanly, and rejects garbage safely!
    const phone2 = createGameEnv();
    const d2 = phone2.document;
    phone2.dev.advanceTime(10);
    d2.getElementById('langSelect').value = 'en';
    d2.getElementById('langSelect').dispatchEvent({ type: 'change', target: d2.getElementById('langSelect') });
    phone2.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
    d2.getElementById('chkModeOutdoor').click();
    await new Promise((r) => setTimeout(r, 15));

    // Invalid code rejected gracefully
    const m2 = d2.getElementById('outdoorAreaModeSelect');
    m2.value = 'custom'; m2.dispatchEvent({ type: 'change', target: m2 });
    d2.getElementById('btnZoneImportToggle').click();
    assert.equal(d2.getElementById('outdoorImportRow').classList.contains('hidden'), false);
    d2.getElementById('outdoorImportInput').value = 'not-a-valid-code!!!';
    d2.getElementById('btnOutdoorImportApply').click();
    assert.equal(phone2.dev.getState().customZone.activeZone, null);

    // Valid zone share link imports & activates Park Rect
    d2.getElementById('outdoorImportInput').value = zoneShareUrl;
    d2.getElementById('btnOutdoorImportApply').click();
    assert.equal(phone2.dev.getState().outdoorAreaMode, 'custom');
    assert.equal(phone2.dev.getState().customZone.activeZone.name, 'Park Rect');
    assert.equal(d2.getElementById('outdoorImportRow').classList.contains('hidden'), true);

    // Valid route share link imports & activates Straight Path (and re-importing the same link does not duplicate it!)
    d2.getElementById('btnZoneImportToggle').click();
    d2.getElementById('outdoorImportInput').value = routeShareUrl;
    d2.getElementById('btnOutdoorImportApply').click();
    assert.equal(phone2.dev.getState().outdoorAreaMode, 'linear');
    assert.equal(phone2.dev.getState().linearRoute.activeRoute.name, 'Straight Path');
    assert.ok(phone2.dev.getState().linearRoute.localLine.length >= 2);
    d2.getElementById('btnLinearImportToggle').click();
    d2.getElementById('outdoorImportInput').value = routeShareUrl;
    d2.getElementById('btnOutdoorImportApply').click();
    assert.equal(d2.getElementById('linearRouteList').querySelectorAll('button').length, 3, 'Re-importing identical share link must deduplicate');
    phone2.cleanup();
  });

  it('applies Turf-inspired geometry: safe concave Home Base interior center, along-trail switchback spawning, upcoming turn previews, and Douglas-Peucker simplification', async () => {
    const env = createGameEnv();
    const doc = env.document;
    env.dev.advanceTime(10);
    doc.getElementById('langSelect').value = 'en';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
    env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
    doc.getElementById('chkModeOutdoor').click();
    await new Promise((r) => setTimeout(r, 15));

    // 1. Concave L-shaped schoolyard wrapping around a building:
    // Corners: (0,0) -> (40,0) -> (40,10) -> (10,10) -> (10,40) -> (0,40)
    // Geometric centroid sits near (15, 15) which is OUTSIDE the L-shape (inside the building cutout x>10 && y>10)!
    const modeSel = doc.getElementById('outdoorAreaModeSelect');
    modeSel.value = 'custom';
    modeSel.dispatchEvent({ type: 'change', target: modeSel });
    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 4 });
    doc.getElementById('btnZoneStart').click();
    for (const pt of [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 40 }, { x: 0, y: 40 }]) {
      env.dev.gps.emitLocalMeters({ x: pt.x, y: pt.y, accuracy: 4 });
      doc.getElementById('btnZoneMarkCorner').click();
    }
    doc.getElementById('customZoneNameInput').value = 'L-Shaped Yard';
    doc.getElementById('btnZoneFinishCorners').click();
    const pc = env.dev.getState().parkCenter;
    // Home Base ("Use zone center") MUST land strictly inside the L-shape (NOT in the building cutout x>10 && y>10!)
    assert.ok(pc.x >= 0 && pc.y >= 0 && !(pc.x > 10 && pc.y > 10), `Concave Home Base (${pc.x.toFixed(1)}, ${pc.y.toFixed(1)}) must land strictly inside L-shape, not inside building cutout`);

    // 2. U-shaped switchback trail: (0,0) -> (30,0) -> (30,10) -> (0,10)
    // Plus test Douglas-Peucker simplification preserves real corners while keeping straight wobbles lean!
    modeSel.value = 'linear';
    modeSel.dispatchEvent({ type: 'change', target: modeSel });
    const turnSel = doc.getElementById('linearTurnAngleSelect');
    turnSel.value = '25';
    turnSel.dispatchEvent({ type: 'change', target: turnSel });
    env.dev.setPlayer({ x: 0, y: 0, heading: 90 });
    env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 4 });
    doc.getElementById('btnLinearStart').click();
    env.dev.gps.walkRoute([{ x: 15, y: 0.4 }, { x: 30, y: 0 }], 6, 4); // tiny 0.4m wobble on straight leg
    env.dev.gps.walkRoute([{ x: 30, y: 10 }], 4, 4);                   // 90 deg LEFT turn North
    env.dev.gps.walkRoute([{ x: 15, y: 10 }, { x: 0, y: 10 }], 6, 4);  // 90 deg LEFT turn West (return leg only 10m away!)
    doc.getElementById('linearRouteNameInput').value = 'Switchback Trail';
    doc.getElementById('btnLinearFinish').click();
    const savedPts = env.dev.getState().linearRoute.activeRoute.points;
    assert.ok(savedPts.length >= 4 && savedPts.length <= 5, `Douglas-Peucker should keep crisp U-shape corners without wobble bloat, got ${savedPts.length} pts`);

    // Spawn from (5, 0) facing East (90 deg) with 14..18m spawn range -> MUST spawn along outbound East leg (y~0), NEVER cutting across to return leg (y=10)!
    env.dev.setPlayer({ x: 5, y: 0, heading: 90 });
    doc.getElementById('spawnMinInput').value = '14';
    doc.getElementById('spawnMinInput').dispatchEvent({ type: 'change', target: doc.getElementById('spawnMinInput') });
    doc.getElementById('spawnMaxInput').value = '18';
    doc.getElementById('spawnMaxInput').dispatchEvent({ type: 'change', target: doc.getElementById('spawnMaxInput') });
    env.dev.actions.start();
    for (const tg of env.dev.getState().targets) {
      assert.ok(Math.abs(tg.y) <= 2.0 && tg.x >= 17 && tg.x <= 26, `Along-trail spawn (${tg.x.toFixed(1)}, ${tg.y.toFixed(1)}) must stay on outbound East leg, not jump across switchback`);
    }

    // 3. Upcoming turn preview cues (GPS-honest "turn coming up" phrasing without misleading exact meter counts):
    // Forward at (21, 0) facing East -> approaching the 90 deg LEFT turn North at (30, 0)!
    doc.getElementById('chkAutoAnnounce').click(); // keep path clear of creature near-callout for clean turn preview test
    const ctx = env.audioContexts[0];
    ctx.activeBufferSources.slice().forEach((s) => s.finishPlayback());
    env.speechSynthesis.cancel();
    env.dev.advanceTime(9500);
    env.dev.setPlayer({ x: 21, y: 0, heading: 90 });
    env.dev.advanceTime(120);
    assert.ok(/Left turn coming up/i.test(env.dev.audio.inspect().lastSpokenText) && !/\d/.test(env.dev.audio.inspect().lastSpokenText), `Expected 'Left turn coming up.' preview cue without meters, got: ${env.dev.audio.inspect().lastSpokenText}`);

    // Reverse at (21, 10) facing East (walking back along the return leg toward (30, 10)) -> approaching 90 deg RIGHT turn South!
    ctx.activeBufferSources.slice().forEach((s) => s.finishPlayback());
    env.speechSynthesis.cancel();
    env.dev.advanceTime(9500);
    env.dev.setPlayer({ x: 21, y: 10, heading: 90 });
    env.dev.advanceTime(120);
    assert.ok(/Right turn coming up/i.test(env.dev.audio.inspect().lastSpokenText) && !/\d/.test(env.dev.audio.inspect().lastSpokenText), `Expected 'Right turn coming up.' reverse preview cue without meters, got: ${env.dev.audio.inspect().lastSpokenText}`);

    // Icelandic phrasing uses "Næsta beygja er til hægri/vinstri."
    doc.getElementById('langSelect').value = 'is';
    doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
    ctx.activeBufferSources.slice().forEach((s) => s.finishPlayback());
    env.speechSynthesis.cancel();
    env.dev.setPlayer({ x: 1, y: 10, heading: 270 });
    env.dev.advanceTime(16000); // reach start endpoint to reset announcedTurnKeys
    env.dev.gps.emitLocalMeters({ x: 1, y: 10, accuracy: 4 }); // keep GPS fresh across the 25.5s cooldown window (> 18s gameplayMaxAgeMs)
    ctx.activeBufferSources.slice().forEach((s) => s.finishPlayback());
    env.speechSynthesis.cancel();
    env.dev.advanceTime(9500);
    env.dev.setPlayer({ x: 21, y: 0, heading: 90 });
    env.dev.advanceTime(120);
    assert.ok(/Næsta beygja er til vinstri/i.test(env.dev.audio.inspect().lastSpokenText) && !/\d/.test(env.dev.audio.inspect().lastSpokenText), `Expected Icelandic 'Næsta beygja er til vinstri.' cue, got: ${env.dev.audio.inspect().lastSpokenText}`);
    env.cleanup();
  });

  it('v1.15.3 long-session fixes: clamps wandering creatures inside Walked Boundary & Linear Trail, scales outdoor timers + slows distant timers, and smooths Level 5+ pacing', async () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      env.dev.setSeed(1153);
      env.dev.advanceTime(10);
      env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
      env.dev.world.setNetworkMode('offline');
      await env.dev.actions.enableGps();
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5 });
      env.dev.advanceTime(500);

      // Turn on Hard difficulty so wanderSpeed >= 1.05 m/s immediately
      doc.getElementById('diffSelect').value = 'hard';
      doc.getElementById('diffSelect').dispatchEvent({ type: 'change', target: doc.getElementById('diffSelect') });

      // 1. Walked Custom Boundary (30m x 20m): wandering for 25s must NEVER escape polygon
      const areaSel = doc.getElementById('outdoorAreaModeSelect');
      areaSel.value = 'custom';
      areaSel.dispatchEvent({ type: 'change', target: areaSel });
      if (doc.getElementById('chkHomePortal').checked) doc.getElementById('chkHomePortal').click();
      doc.getElementById('btnZoneStart').click();
      for (const [x, y] of [[0, 0], [30, 0], [30, 20], [0, 20]]) {
        env.dev.gps.emitLocalMeters({ x, y, accuracy: 4 });
        env.dev.advanceTime(600);
        doc.getElementById('btnZoneMarkCorner').click();
      }
      doc.getElementById('btnZoneFinishCorners').click();
      env.dev.gps.emitLocalMeters({ x: 15, y: 10, accuracy: 4 });
      env.dev.actions.start();
      env.dev.advanceTime(25000, 250);
      for (const tg of env.dev.getState().targets) {
        if (tg.found) continue;
        assert.ok(tg.x >= -0.2 && tg.x <= 30.2 && tg.y >= -0.2 && tg.y <= 20.2,
          `Custom boundary wander escaped 30x20m fence: (${tg.x.toFixed(1)}, ${tg.y.toFixed(1)})`);
      }

      // 2. Linear Trail (straight North 0..60m): wandering for 25s must stay within 4.6m of trail
      env.dev.actions.pause();
      areaSel.value = 'linear';
      areaSel.dispatchEvent({ type: 'change', target: areaSel });
      // WP3 Section 3: Recording requires a fresh GPS fix (previous 25s wander had no GPS updates)
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 4 });
      doc.getElementById('btnLinearStart').click();
      for (let y = 0; y <= 60; y += 6) {
        env.dev.gps.emitLocalMeters({ x: 0, y, accuracy: 4 });
        env.dev.advanceTime(800);
      }
      doc.getElementById('btnLinearFinish').click();
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 4 });
      env.dev.actions.start();
      env.dev.advanceTime(25000, 250);
      for (const tg of env.dev.getState().targets) {
        if (tg.found) continue;
        assert.ok(Math.abs(tg.x) <= 4.7, `Linear trail wander drifted >4.5m off trail: x=${tg.x.toFixed(1)}, y=${tg.y.toFixed(1)}`);
      }

      // 3. Distance-aware outdoor timers + 0.25x background timer rate when hunting nearest creature
      env.dev.actions.pause();
      areaSel.value = 'radius';
      areaSel.dispatchEvent({ type: 'change', target: areaSel });
      // Two consistent fixes corroborate return to (0,0) after the 25s linear-trail gap (OUT-001B)
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5 });
      env.dev.advanceTime(1000);
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5 });
      env.dev.actions.start();
      env.dev.spawnEncounter({ creatureId: 'fox', distM: 32, bearingRelDeg: 0, noTimeout: false });
      const nearTg = env.dev.getState().targets[0];
      assert.ok(nearTg.timeLimitSec >= 50, `32m outdoor creature needs >=50s travel+orientation time, got ${nearTg.timeLimitSec}s`);

      // Spawn 2 real outdoor targets and confirm nearest ticks 4x faster (0.20s vs 0.05s per 200ms step) even if leader changes
      doc.getElementById('activeCountSelect').value = '2';
      doc.getElementById('activeCountSelect').dispatchEvent({ type: 'change', target: doc.getElementById('activeCountSelect') });
      doc.getElementById('btnRespawn').click();
      for (let step = 0; step < 20; step++) {
        const before = env.dev.getState().targets
          .filter((t) => !t.found)
          .sort((a, b) => a.dist - b.dist);
        assert.equal(before.length, 2, 'Expected 2 active outdoor targets');
        env.dev.advanceTime(200, 200);
        const after = env.dev.getState().targets;
        before.forEach((t, rank) => {
          const updated = after.find((x) => x.uid === t.uid);
          const diff = updated.elapsedSec - t.elapsedSec;
          const expected = rank === 0 ? 0.2 : 0.05;
          assert.ok(Math.abs(diff - expected) < 1e-6,
            `Outdoor timer step ${step} rank ${rank} expected +${expected}s, got +${diff.toFixed(4)}s`);
        });
      }

      // 4. Smooth Level 5+ progression curve (widening per-level point gaps & capped basePoints <= 250)
      const c5 = env.dev.getLevelConfig(5);
      const c6 = env.dev.getLevelConfig(6);
      const c10 = env.dev.getLevelConfig(10);
      assert.equal(c5.pointsRequired, 2450);
      assert.equal(c5.nextPoints, 3450);
      assert.ok((c10.nextPoints - c10.pointsRequired) > (c6.nextPoints - c6.pointsRequired),
        `Level 10 point span (${c10.nextPoints - c10.pointsRequired}) must exceed Level 6 span (${c6.nextPoints - c6.pointsRequired})`);
      assert.ok(c10.basePoints <= 250, `High-level basePoints must stay capped <=250, got ${c10.basePoints}`);
      assert.ok(env.dev.getLevelForScore(12000) <= 11, `12,000 pts must land <= Level 11 (got ${env.dev.getLevelForScore(12000)})`);
    } finally {
      env.cleanup();
    }
  });

  it('keeps Adult Linear Mode creatures anchored on trail, clamps 1s iOS GPS multipath jumps, avoids mid-walk OSM respawns, and debounces behind-player hops', async () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      env.dev.setSeed(1153);
      env.dev.advanceTime(10);
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
      env.dev.world.setNetworkMode('offline');

      // Switch to Adult profile (sets difficulty = medium) and Outdoor Linear Mode with a 60m straight North trail
      const ageSel = doc.getElementById('ageProfileSelect');
      ageSel.value = 'adult';
      ageSel.dispatchEvent({ type: 'change', target: ageSel });
      await env.dev.actions.enableGps();
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 6 });

      const areaSel = doc.getElementById('outdoorAreaModeSelect');
      areaSel.value = 'linear';
      areaSel.dispatchEvent({ type: 'change', target: areaSel });
      // WP3 Section 3: Recording requires a fresh GPS fix (previous 25s wander had no GPS updates)
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 4 });
      doc.getElementById('btnLinearStart').click();
      for (let y = 0; y <= 60; y += 10) {
        env.dev.gps.emitLocalMeters({ x: 0, y, accuracy: 5 });
        env.dev.advanceTime(800);
      }
      doc.getElementById('btnLinearFinish').click();
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 6 });
      env.dev.actions.start();

      // 1. Creatures in Adult Linear Mode stay completely anchored on trail (no wandering/jumping over 15s)
      const tg0 = env.dev.getState().targets[0];
      const origX = tg0.x;
      const origY = tg0.y;
      const origUid = tg0.uid;
      env.dev.advanceTime(15000, 250);
      const afterWander = env.dev.getState().targets[0];
      assert.equal(afterWander.uid, origUid, 'Creature must not randomly respawn while standing');
      assert.equal(afterWander.x, origX, 'Linear Mode creature must stay anchored on trail (x unchanged)');
      assert.equal(afterWander.y, origY, 'Linear Mode creature must stay anchored on trail (y unchanged)');

      // 2. A sudden 14m GPS multipath jump in 1 second (even at acc=8m) must be speed-clamped, not jump player 10+m closer
      env.dev.gps.emitLocalMeters({ x: 0, y: 2, accuracy: 8 });
      const yBeforeJump = env.dev.getState().player.y;
      env.dev.advanceTime(1000);
      env.dev.gps.emitLocalMeters({ x: 0, y: yBeforeJump + 14, accuracy: 8 });
      const yAfterJump = env.dev.getState().player.y;
      assert.ok((yAfterJump - yBeforeJump) <= 4.6, `1s 14m GPS spike must be speed-clamped <=4.5m, moved ${(yAfterJump - yBeforeJump).toFixed(2)}m`);

      // 3. A wild 35m GPS teleport in 1 second at acc=8m must be rejected completely
      env.dev.advanceTime(1000);
      env.dev.gps.emitLocalMeters({ x: 0, y: yAfterJump + 35, accuracy: 8 });
      assert.equal(env.dev.getState().player.y, yAfterJump, '1s 35m GPS teleport must be rejected even at acc=8m');

      // 4. Async OSM map load completing while a recorded Linear Route is active must NOT wipe/respawn active creatures
      const origin = { lat: 64.14, lon: -21.92 };
      const cosLat = Math.cos((origin.lat * Math.PI) / 180);
      const pt = (x, y) => ({ lat: origin.lat + y / 111320, lon: origin.lon + x / (111320 * cosLat) });
      env.dev.world.setNetworkMode('online');
      await env.dev.world.loadMockOsm({ elements: [{ type: 'way', id: 99, tags: { highway: 'footway' }, geometry: [pt(0, 0), pt(0, 80)] }] }, origin);
      assert.equal(env.dev.getState().targets[0].uid, origUid, 'Background OSM fetch must never wipe active recorded-route creatures mid-walk');

      // 5. Brief 500ms head turn looking away from a 30m creature must NOT immediately teleport it ahead
      env.dev.spawnEncounter({ creatureId: 'fox', distM: 32, bearingRelDeg: 0, noTimeout: true });
      const farUid = env.dev.getState().targets[0].uid;
      const farY = env.dev.getState().targets[0].y;
      env.dev.setPlayer({ heading: 180 }); // brief glance backward
      env.dev.advanceTime(500, 100);
      assert.equal(env.dev.getState().targets[0].uid, farUid);
      assert.equal(env.dev.getState().targets[0].y, farY, 'Brief 500ms backward glance must not teleport a 32m Linear creature');
    } finally {
      env.cleanup();
    }
  });
});

describe('19. iPhone Indoor Onboarding, Anti-Drift PDR & Outside-Area Recovery', () => {
  it('completes iPhone indoor onboarding after async permission prompt, survives dead-zero gyro packets, and never deadlocks Step 5 when catching from Home Base', async () => {
    const env = createGameEnv();
    const doc = env.document;
    try {
      env.dev.advanceTime(10);
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });

      // Simulate iOS Safari async DeviceMotionEvent.requestPermission() dialog
      let resolvePerm;
      env.window.DeviceMotionEvent = { requestPermission: () => new Promise((r) => { resolvePerm = r; }) };
      env.window.DeviceOrientationEvent = { requestPermission: () => Promise.resolve('granted') };

      // Tap Welcome Card "Start Tutorial" -> triggers iOS permission prompt
      doc.getElementById('btnWelcomeTutorial').click();
      assert.equal(env.dev.getState().tutorialStep, 1);
      // Simulate user tilting/turning while tapping Allow on iOS dialog
      env.dev.setPlayer({ x: 0.6, y: -0.4, heading: 42 });
      resolvePerm('granted');
      await new Promise((r) => setTimeout(r, 15));

      // After Allow resolves, Step 1 must re-zero position & heading and re-focus tutorialTitle
      const afterAllow = env.dev.getState();
      assert.equal(afterAllow.player.x, 0, 'Post-permission iOS reset must clear x');
      assert.equal(afterAllow.player.y, 0, 'Post-permission iOS reset must clear y');
      assert.equal(afterAllow.player.heading, 0, 'Post-permission iOS reset must clear heading');
      assert.equal(doc.activeElement && doc.activeElement.id, 'tutorialTitle');

      // Dead-zero rotationRate packets must NOT lock out webkitCompassHeading fallback
      for (let i = 0; i < 10; i++) {
        env.dev.advanceTime(16.67);
        env.window.dispatchEvent({
          type: 'devicemotion',
          accelerationIncludingGravity: { x: 0, y: 0, z: -9.81 },
          rotationRate: { alpha: 0, beta: 0, gamma: 0 }
        });
      }
      env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: 0 });
      for (let i = 0; i < 8; i++) {
        env.dev.advanceTime(30);
        env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: 90 });
      }
      assert.equal(env.dev.getState().tutorialStep, 2, 'Compass fallback must still advance Step 1 when gyro sends dead zeros');

      // Beckon the tutorial cricket all the way to player at Home Base (0,0) -> catch at Home Base
      for (let i = 0; i < 4; i++) {
        env.dev.advanceTime(2000);
        doc.getElementById('btnBeckon').click();
      }
      assert.equal(env.dev.getState().tutorialStep, 4, 'Beckoning cricket into catch range must reach Step 4');
      doc.getElementById('btnInteract').click();
      const r = env.dev.getState().activeRiddle;
      if (r) env.dev.actions.answerRiddle(r.correct);
      assert.equal(env.dev.getState().tutorialStep, 5);
      assert.ok(
        doc.getElementById('tutorialText').textContent.toLowerCase().includes('already standing at home base'),
        'Step 5 caught at Home Base must clearly explain how to open portal right away'
      );

      // Tapping main Rescue/Portal button (#btnInteract) must finish Step 5 without deadlocking!
      doc.getElementById('btnInteract').click();
      env.dev.advanceTime(2800);
      assert.equal(env.dev.getState().tutorialStep, 0, 'Tutorial Step 5 caught from Home Base must finish cleanly');
    } finally {
      env.cleanup();
    }
  });

  it('eliminates phantom steps from hand fidgets, phone tilts, lateral waves, touch gestures, and handheld gyro drift, and provides soft boundary clamping with one-tap recovery', async () => {
    const env = createGameEnv();
    const doc = env.document;
    try {
      env.dev.advanceTime(10);
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      await env.dev.actions.enableIndoor(true);
      env.dev.advanceTime(4500, 250);

      // 1. Handheld gyro micro-noise (0.45 deg/s) over 4 seconds must cause ~0 deg heading drift
      const startHead = env.dev.getState().player.heading;
      for (let i = 0; i < 240; i++) {
        env.dev.advanceTime(16.67);
        env.window.dispatchEvent({
          type: 'devicemotion',
          accelerationIncludingGravity: { x: 0.05, y: 0.05, z: -9.81 },
          rotationRate: { alpha: -0.45, beta: 0.2, gamma: -0.2 }
        });
      }
      const driftDeg = Math.abs(((env.dev.getState().player.heading - startHead + 540) % 360) - 180);
      assert.ok(driftDeg < 0.5, `Handheld gyro deadband must prevent heading drift, got ${driftDeg.toFixed(2)} deg`);

      // 2. Single isolated hand fidget (0.95 m/s²), fast phone pitch/tilt, lateral wave, and touch-guarded motion = 0 phantom steps
      const beforeNoise = env.dev.getState().indoorSteps;
      // Single gentle fidget
      env.dev.sensors.walkIndoorSteps(1, { vertAmp: 0.95, intervalMs: 520 });
      env.dev.advanceTime(1400);
      // Fast pitch tilt (raising phone to ear) with vertical bump
      for (let k = 0; k < 32; k++) {
        env.dev.advanceTime(16.67);
        const ph = (k / 32) * 2 * Math.PI;
        const v = -0.85 * 1.6 * Math.cos(ph);
        env.window.dispatchEvent({
          type: 'devicemotion',
          accelerationIncludingGravity: { x: 0, y: 0, z: -(9.81 + v) },
          rotationRate: { alpha: 0, beta: 110, gamma: 0 }
        });
      }
      env.dev.advanceTime(400);
      // Lateral phone swipe/wave (horizontal acceleration dominates vertical)
      for (let k = 0; k < 32; k++) {
        env.dev.advanceTime(16.67);
        const ph = (k / 32) * 2 * Math.PI;
        const v = -0.85 * 1.4 * Math.cos(ph);
        env.window.dispatchEvent({
          type: 'devicemotion',
          accelerationIncludingGravity: { x: 3.6 * Math.sin(ph), y: 0, z: -(9.81 + v) },
          rotationRate: { alpha: 0, beta: 0, gamma: 0 }
        });
      }
      // Screen touch gesture suppresses simultaneous bump
      doc.dispatchEvent({ type: 'touchstart', touches: [] });
      env.dev.sensors.walkIndoorSteps(1, { vertAmp: 2.4, intervalMs: 320 });
      assert.equal(env.dev.getState().indoorSteps, beforeNoise, 'Hand fidgets, phone tilts, lateral waves, and touch bumps must produce 0 phantom steps');

      // 3. Soft indoor drift ceiling prevents running away to 15-30m + recovery banner clears drift cleanly
      env.dev.advanceTime(500);
      env.dev.setCreatures([{ id: 'owl', uid: 'keep-indoor-owl', x: 2.0, y: 1.5, noTimeout: true }]);
      env.dev.sensors.walkIndoorSteps(25, { vertAmp: 2.4, intervalMs: 500 });
      const distAfter25 = Math.hypot(env.dev.getState().player.x, env.dev.getState().player.y);
      const maxAllowed = env.dev.getState().indoorRadiusM * 1.25 + 0.55;
      assert.ok(distAfter25 <= maxAllowed, `Indoor position must clamp softly near boundary (${maxAllowed}m), got ${distAfter25.toFixed(2)}m`);
      assert.ok(distAfter25 > env.dev.getState().indoorRadiusM * 1.15, 'Walking far outward should still cross boundary threshold to surface recovery');

      env.dev.advanceTime(200);
      const banner = doc.getElementById('indoorBoundaryBanner');
      assert.equal(banner.classList.contains('hidden'), false, 'Indoor outside-area recovery banner must be visible');
      const boundarySpoken = env.dev.audio.inspect().lastSpokenText.toLowerCase();
      // SAF-001: Indoor boundary alert leads with Stop + edge notice + At Home Base recovery guidance (no blind walk-back)
      assert.ok(boundarySpoken.includes('edge of your indoor play area') && boundarySpoken.includes('at home base'),
        `Indoor boundary alert must include actionable remedy instructions, got: "${boundarySpoken}"`);

      // Tapping Reset Center Here clears drift, hides banner, preserves creatures, and restores Play focus
      doc.getElementById('btnResetCenterNow').focus();
      doc.getElementById('btnResetCenterNow').click();
      assert.equal(env.dev.getState().player.x, 0);
      assert.equal(env.dev.getState().player.y, 0);
      assert.equal(banner.classList.contains('hidden'), true, 'Recovery banner must hide immediately after center reset');
      assert.equal(env.dev.getState().targets[0].uid, 'keep-indoor-owl', 'Reset Center Here must preserve active creatures');
    } finally {
      env.cleanup();
    }
  });

  it('shows mode-aware Pre-Start Prompt (indoor center/portal + radius, outdoor radius/area/linear + Same as last time) and skips prompt on Resume', async () => {
    const env = createGameEnv();
    const doc = env.document;
    try {
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });

      // 1. Fresh Indoor start opens Pre-Start Prompt with Portal wording + radius slider
      doc.getElementById('btnStart').click();
      assert.equal(env.dev.getState().startPromptOpen, true, 'Fresh indoor start must open pre-start prompt');
      assert.equal(doc.activeElement && doc.activeElement.id, 'startPromptTitle');
      assert.ok(doc.getElementById('startPromptTitle').textContent.toLowerCase().includes('portal'), 'Portal ON must prompt to choose Fairytale Portal');

      const inRad = doc.getElementById('startPromptIndoorRadius');
      inRad.value = '7.5';
      inRad.dispatchEvent({ type: 'input', target: inRad });
      assert.equal(env.dev.getState().indoorRadiusM, 7.5);
      assert.equal(doc.getElementById('indoorRadiusSlider').value, '7.5');

      // Confirming indoor prompt starts game; Pause -> Resume skips prompt cleanly
      doc.getElementById('btnStartPromptIndoorGo').click();
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(env.dev.getState().running, true);
      assert.equal(env.dev.getState().startPromptOpen, false);

      doc.getElementById('btnStart').click(); // Pause
      assert.equal(env.dev.getState().running, false);
      doc.getElementById('btnStart').click(); // Resume -> must NOT re-open pre-start prompt
      assert.equal(env.dev.getState().running, true);
      assert.equal(env.dev.getState().startPromptOpen, false);

      // 2. Outdoor Pre-Start Prompt hides "Same as last time" on first visit, then shows it with concrete summary on next session!
      env.dev.actions.pause();
      await env.dev.gps.start();
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5 });
      doc.getElementById('btnStart').click();
      assert.equal(env.dev.getState().startPromptOpen, true);
      assert.equal(doc.getElementById('startPromptSameWrap').classList.contains('hidden'), true, 'First outdoor session must hide Same as last time');

      const outRad = doc.getElementById('startPromptOutdoorRadius');
      outRad.value = '60';
      outRad.dispatchEvent({ type: 'input', target: outRad });
      assert.equal(env.dev.getState().playRadiusM, 60);
      assert.ok(doc.getElementById('btnStartPromptRadius').textContent.includes('60 m'));

      doc.getElementById('btnStartPromptRadius').click();
      assert.equal(env.dev.getState().running, true);
      assert.equal(env.dev.getState().hasPlayedOutdoorBefore, true);

      // Reload with saved prefs -> Outdoor Pre-Start Prompt now surfaces "Same as last time: Radius 60 m"
      const saved = Object.fromEntries(env.storage._map.entries());
      env.cleanup();
      const env2 = createGameEnv({ initialStorage: saved });
      try {
        await env2.dev.gps.start();
        env2.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5 });
        env2.document.getElementById('btnStart').click();
        assert.equal(env2.document.getElementById('startPromptSameWrap').classList.contains('hidden'), false, 'Returning outdoor player must see Same as last time');
        assert.ok(env2.document.getElementById('btnStartPromptSame').textContent.includes('60 m'));

        // Escape closes prompt and restores focus to #btnStart
        env2.document.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault() {} });
        assert.equal(env2.dev.getState().startPromptOpen, false);
        assert.equal(env2.document.activeElement && env2.document.activeElement.id, 'btnStart');
      } finally {
        env2.cleanup();
      }
      return;
    } finally {
      env.cleanup();
    }
  });

  it('adapts scoring by Age Profile: Under-6 Star Tokens & Star Crowns (zero points), 6-12 Adventure Points, and Adult O&M Precision % without rush penalties', async () => {
    const env = createGameEnv();
    const doc = env.document;
    try {
      env.dev.advanceTime(10);
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      if (doc.getElementById('chkMovementChallenges').checked) doc.getElementById('chkMovementChallenges').click();
      if (doc.getElementById('chkHomePortal').checked) doc.getElementById('chkHomePortal').click();
      doc.getElementById('chkSrMode').click(); // check exact spoken text via srLive / lastSpokenText

      // 1. Under-6: Magic Star Tokens & Star Crowns (3 stars = 1 crown), zero arcade point numbers!
      const ageSel = doc.getElementById('ageProfileSelect');
      ageSel.value = 'under6';
      ageSel.dispatchEvent({ type: 'change', target: ageSel });
      env.dev.actions.start();
      for (let i = 1; i <= 3; i++) {
        env.dev.spawnEncounter({ creatureId: 'fox', distM: 0.5, bearingRelDeg: 0 });
        env.dev.actions.interact();
      }
      assert.equal(env.dev.getState().starTokens, 3, 'Under-6 must earn 3 Star Tokens for 3 rescues');
      assert.equal(env.dev.getState().starCrowns, 1, '3 Star Tokens must award 1 Star Crown');
      assert.equal(env.dev.getState().score, 0, 'Under-6 must never accumulate meaningless arcade point numbers');
      assert.ok(env.dev.audio.inspect().lastSpokenText.toLowerCase().includes('star crown'), '3rd star must celebrate Star Crown');
      assert.ok(doc.getElementById('hudScoreText').textContent.toLowerCase().includes('star tokens'));

      // 2. Adult: O&M Precision % scoring (direct path + independent find) with no Medium-difficulty escape timer!
      ageSel.value = 'adult';
      ageSel.dispatchEvent({ type: 'change', target: ageSel });
      doc.getElementById('chkRiddlesEnabled').checked = false;
      doc.getElementById('chkRiddlesEnabled').dispatchEvent({ type: 'change', target: doc.getElementById('chkRiddlesEnabled') });
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      env.dev.spawnEncounter({ creatureId: 'owl', distM: 2.0, bearingRelDeg: 0, noTimeout: false });
      // Wait well past normal timer on Medium -> Adult must NOT lose creature to rush escape
      for (let t = 0; t < 90000; t += 1000) {
        env.window.dispatchEvent({ type: 'devicemotion', accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
        env.dev.advanceTime(1000);
      }
      assert.equal(env.dev.getState().roundEscapes, 0, 'Adult on Medium must never lose creature to a rush escape timer');
      // Walk independently to Melody Owl so O&M directness % is genuinely measured
      env.dev.sensors.walkIndoorSteps(4, { vertAmp: 2.5, intervalMs: 500 });
      const owlPos = env.dev.getState().targets[0];
      env.dev.setPlayer({ x: owlPos.x, y: owlPos.y, heading: 0 });
      env.dev.actions.interact();
      const adultSpoken = env.dev.audio.inspect().lastSpokenText.toLowerCase();
      assert.ok(adultSpoken.includes('direct path') && adultSpoken.includes('%'), `Adult catch must speak O&M directness %, got: "${adultSpoken}"`);
      assert.ok(doc.getElementById('hudScoreText').textContent.toLowerCase().includes('precision:'));
    } finally {
      env.cleanup();
    }
  });

  it('plays creature audio immediately on 3m indoor start (even recovering from iOS interrupted AudioContext) and supports Two-Wall Indoor Room Mapping with persistence', async () => {
    const env = createGameEnv({ startAudioSuspended: true });
    const doc = env.document;
    try {
      env.dev.advanceTime(10);
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });

      // 1. Start indoor game at 3.0 m radius via Pre-Start Prompt -> creature must call immediately without tapping other buttons
      doc.getElementById('btnStart').click();
      const inRad = doc.getElementById('startPromptIndoorRadius');
      inRad.value = '3.0';
      inRad.dispatchEvent({ type: 'input', target: inRad });
      doc.getElementById('btnStartPromptIndoorGo').click();
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(env.dev.getState().running, true);
      assert.equal(env.dev.audio.inspect().ctxState, 'running');
      env.dev.advanceTime(450, 65);
      const tgsNow = env.dev.getState().targets;
      assert.ok(tgsNow.length >= 1 && tgsNow.some((t) => t.dist <= 3.0), '3m indoor start must spawn creatures inside 3m');
      assert.ok(env.dev.audio.inspect().ctxState === 'running', 'AudioContext must stay running after indoor start');

      // Even if iOS transitions AudioContext to 'interrupted' mid-session, tick() must auto-resume it!
      env.dev.lifecycle.interruptAudio();
      assert.equal(env.dev.audio.inspect().ctxState, 'interrupted');
      env.dev.advanceTime(2500, 100);
      assert.equal(env.dev.audio.inspect().ctxState, 'running', 'tick() must auto-resume iOS interrupted AudioContext');

      // 2. Two-Wall Indoor Room Mapping: guards short walk, maps Wall 1 & Wall 2, saves room, spawns inside rectangle, and persists across reload!
      doc.getElementById('btnStart').click(); // Pause
      doc.getElementById('btnQuickSettings').click();
      doc.getElementById('btnQuickMapRoom').click();
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(doc.getElementById('indoorRoomCard').classList.contains('hidden'), false);
      assert.equal(env.dev.getState().indoorRoom.phase, 'wall1');

      // Guard: marking Corner 2 before walking 1.2m is rejected cleanly
      doc.getElementById('btnRoomCorner2').click();
      assert.equal(env.dev.getState().indoorRoom.phase, 'wall1', 'Must require >=1.2m walked before Corner 2');

      // Walk Wall 1 (~4.0m) -> Mark Corner 2 -> Walk Wall 2 (~3.0m) -> Finish Room
      env.dev.sensors.walkIndoorSteps(8, { vertAmp: 2.4, intervalMs: 500 });
      doc.getElementById('btnRoomCorner2').click();
      assert.equal(env.dev.getState().indoorRoom.phase, 'wall2');
      assert.ok(env.dev.getState().indoorRoom.wall1M >= 3.0, `Expected Wall 1 >= 3.0m, got ${env.dev.getState().indoorRoom.wall1M}`);

      env.dev.sensors.walkIndoorSteps(6, { vertAmp: 2.4, intervalMs: 500 });
      doc.getElementById('btnRoomFinish').click();
      const mapped = env.dev.getState();
      assert.equal(mapped.indoorRoom.phase, 'idle');
      assert.equal(mapped.indoorPlayMode, 'room');
      assert.ok(mapped.indoorRoom.widthM >= 2.2 && mapped.indoorRoom.lengthM >= 3.0);
      assert.equal(mapped.startPromptOpen, true, 'Finishing room mapping must open Pre-Start Prompt ready to launch');
      assert.equal(doc.getElementById('startPromptIndoorSameWrap').classList.contains('hidden'), false);
      assert.ok(doc.getElementById('btnStartPromptIndoorSame').textContent.includes('Room'));

      // Start via "Same as last time: Room ..." -> all spawned creatures stay strictly inside the mapped room rectangle!
      doc.getElementById('btnStartPromptIndoorSame').click();
      await new Promise((r) => setTimeout(r, 15));
      const roomSt = env.dev.getState();
      assert.equal(roomSt.running, true);
      assert.ok(doc.getElementById('modePill').textContent.includes('Room'), 'Mode pill must show mapped room dimensions');
      for (const tg of roomSt.targets) {
        assert.ok(Math.abs(tg.x) <= roomSt.indoorRoom.halfW + 0.05 && Math.abs(tg.y) <= roomSt.indoorRoom.halfL + 0.05,
          `Creature (${tg.x.toFixed(2)}, ${tg.y.toFixed(2)}) must spawn inside mapped room box`);
      }

      // Persist across reload & verify Use Radius Mode switch works cleanly
      const saved = Object.fromEntries(env.storage._map.entries());
      env.cleanup();
      const reloaded = createGameEnv({ initialStorage: saved });
      try {
        assert.equal(reloaded.dev.getState().indoorPlayMode, 'room');
        assert.ok(reloaded.dev.getState().indoorRoom.widthM >= 2.2);
        reloaded.document.getElementById('btnClearIndoorRoom').click();
        assert.equal(reloaded.dev.getState().indoorPlayMode, 'radius');
      } finally {
        reloaded.cleanup();
      }
      return;
    } finally {
      env.cleanup();
    }
  });
});








describe('20. Audit fixes: help, fallback and tutorial safety', () => {
  it('keeps first-run choices focused and translates every FAQ question and answer', () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      assert.ok(doc.body.classList.contains('first-run'));
      for (const lang of ['is', 'en', 'da']) {
        doc.getElementById('langSelect').value = lang;
        doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
        assert.ok(doc.getElementById('faqHeading').textContent);
        for (let i = 0; i < 18; i++) {
          assert.ok(doc.getElementById(`faqQ${i}`).textContent, `${lang} question ${i}`);
          assert.ok(doc.getElementById(`faqA${i}`).textContent, `${lang} answer ${i}`);
        }
        for (const manId of ['manSumHowTo', 'manBodyHowTo', 'manSumIndoor', 'manBodyIndoor', 'manSumOutdoor', 'manBodyOutdoor', 'manSumVoice', 'manBodyVoice', 'manSumSettings', 'manBodySettings', 'manSumGame', 'manBodyGame']) {
          assert.ok(doc.getElementById(manId).textContent, `${lang} manual ${manId}`);
        }
        assert.equal(doc.getElementById('homeLangSelect').value, lang);
      }
      // Home screen language selector stays synced with Settings language selector
      const homeLang = doc.getElementById('homeLangSelect');
      homeLang.value = 'da';
      homeLang.dispatchEvent({ type: 'change', target: homeLang });
      assert.equal(doc.getElementById('langSelect').value, 'da');
      assert.equal(env.dev.getState().lang, 'da');
      homeLang.value = 'is';
      homeLang.dispatchEvent({ type: 'change', target: homeLang });
      assert.equal(doc.getElementById('langSelect').value, 'is');
      doc.getElementById('btnWelcomeDone').click();
      assert.equal(doc.body.classList.contains('first-run'), false);
    } finally { env.cleanup(); }
  });

  it('prevents start/resume loops in indoor and outdoor modes, starts linear mode directly, and speed-clamps first GPS move after lock', async () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      doc.getElementById('homeLangSelect').value = 'en';
      doc.getElementById('homeLangSelect').dispatchEvent({ type: 'change', target: doc.getElementById('homeLangSelect') });
      doc.getElementById('btnWelcomeDone').click();

      // 1. Fresh indoor start opens prompt once; tapping btnStart again while prompt is open starts instead of looping
      doc.getElementById('btnStart').click();
      assert.equal(env.dev.getState().startPromptOpen, true);
      assert.ok(!/resume/i.test(doc.getElementById('btnStart').textContent), 'Unstarted session must never say Resume');
      doc.getElementById('btnStart').click();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(env.dev.getState().running, true, 'Second tap on Start while prompt is open must start instead of looping');
      assert.equal(env.dev.getState().startPromptOpen, false);

      // Pause -> Outdoor switch must not label Start as Resume and must start Linear Mode immediately
      doc.getElementById('btnStart').click();
      assert.equal(env.dev.getState().running, false);
      env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
      await env.dev.actions.enableGps();
      assert.ok(!/resume/i.test(doc.getElementById('btnStart').textContent), 'Unstarted Outdoor mode must say Start, not Resume');

      // Initial GPS lock must arm lastGpsMoveAt so a 14m cold-start jump 1s later is speed-clamped (not teleporting 8m)
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 8 });
      doc.getElementById('btnStart').click();
      assert.equal(env.dev.getState().startPromptOpen, true);
      doc.getElementById('btnStartPromptLinear').click();
      assert.equal(env.dev.getState().running, true, 'Choosing Linear Trail from Pre-Start Prompt must start play immediately');
      assert.equal(env.dev.getState().outdoorAreaMode, 'linear');

      env.dev.advanceTime(1000);
      env.dev.gps.emitLocalMeters({ x: 0, y: 14, accuracy: 8 });
      assert.ok(env.dev.getState().player.y <= 3.0, `First GPS move 1s after lock must be speed-clamped <=2.8m, moved ${env.dev.getState().player.y.toFixed(2)}m`);

      // Non-interrupting upcoming turn TTS must NOT be cut off by concurrent tick updates or non-interrupting cues
      const origCancel = env.speechSynthesis.cancel.bind(env.speechSynthesis);
      let cancelCalls = 0;
      env.speechSynthesis.cancel = () => { cancelCalls++; return origCancel(); };
      env.dev.actions.pause();
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5 });
      doc.getElementById('btnLinearStart').click();
      env.dev.advanceTime(800);
      env.dev.gps.emitLocalMeters({ x: 30, y: 0, accuracy: 5 });
      doc.getElementById('btnLinearMarkPt').click();
      env.dev.advanceTime(800);
      env.dev.gps.emitLocalMeters({ x: 30, y: 25, accuracy: 5 });
      doc.getElementById('btnLinearMarkPt').click();
      doc.getElementById('btnLinearFinish').click();
      env.dev.actions.start();
      env.dev.setCreatures([{ id: 'cricket', x: 30, y: 15, noTimeout: false }]);
      env.audioContexts[0].activeBufferSources.slice().forEach((s) => s.finishPlayback());
      env.speechSynthesis.finishLatest();
      env.dev.advanceTime(9500);
      cancelCalls = 0;
      env.dev.setPlayer({ x: 21, y: 0, heading: 90 });
      env.dev.advanceTime(120);
      assert.ok(/Left turn coming up/i.test(env.dev.audio.inspect().lastSpokenText), `Upcoming turn cue must play; got: ${env.dev.audio.inspect().lastSpokenText}`);
      const cancelsAfterTurn = cancelCalls;
      // Walk closer toward the creature and advance ticks while turn cue is still playing — must NOT call speechSynthesis.cancel()
      env.dev.setPlayer({ x: 26, y: 0, heading: 90 });
      env.dev.advanceTime(400, 65);
      assert.equal(cancelCalls, cancelsAfterTurn, 'Active upcoming-turn cue must not be cancelled mid-sentence by tick updates');

      // 5m Indoor Stride Calibration computes accurate stride length from steps and persists it
      doc.getElementById('btnStrideCalStart').click();
      await new Promise((r) => setTimeout(r, 15));
      env.dev.sensors.walkIndoorSteps(10);
      doc.getElementById('btnStrideCalFinish').click();
      assert.equal(env.dev.getState().strideM, 0.5, '10 steps over 5m must calibrate stride to 0.50m');

      // Named indoor room saves to list, reloads, and deletes cleanly
      doc.getElementById('indoorRoomNameInput').value = 'Hallway';
      doc.getElementById('btnQuickMapRoom').click();
      await new Promise((r) => setTimeout(r, 15));
      env.dev.sensors.walkIndoorSteps(8);
      doc.getElementById('btnRoomCorner2').click();
      env.dev.sensors.walkIndoorSteps(6);
      doc.getElementById('btnRoomFinish').click();
      assert.ok(doc.getElementById('indoorRoomList').textContent.includes('Hallway'), 'Saved named indoor room must appear in indoorRoomList');

      // Local Copy Diagnostics button produces a report without error
      let copiedDiag = '';
      env.window.navigator.clipboard = { writeText: async (txt) => { copiedDiag = txt; } };
      doc.getElementById('btnCopyDiag').click();
      await new Promise((r) => setTimeout(r, 15));
      assert.ok(copiedDiag.includes('Local Diagnostics') && copiedDiag.includes('Recent events'), 'Copy Diagnostics must copy local report');

      // Abandoning unfinished stride calibration or room mapping must cancel cleanly on Start so walking works
      doc.getElementById('btnStrideCalStart').click();
      await new Promise((r) => setTimeout(r, 15));
      env.dev.actions.start();
      assert.equal(env.dev.getState().running, true);
      const beforeStepY = env.dev.getState().player.y;
      env.dev.sensors.walkIndoorSteps(3);
      assert.ok(env.dev.getState().player.y > beforeStepY, 'Steps must work after abandoning unfinished stride calibration');

      // Deleting the currently active saved indoor room falls back to radius mode
      const delBtn = doc.getElementById('indoorRoomList').querySelectorAll('button').find((b) => String(b.className || '').includes('warn'));
      assert.ok(delBtn, 'Saved indoor room must have Delete button');
      delBtn.click();
      assert.equal(env.dev.getState().indoorPlayMode, 'radius', 'Deleting active room must fall back to radius mode');

      // Never-resolving audioCtx.resume() (iOS Safari post-permission hang) must NOT hang enableIndoorMode(true)
      env.dev.actions.pause();
      const ctxHang = env.audioContexts[0];
      ctxHang.state = 'suspended';
      ctxHang.resume = () => new Promise(() => {});
      const t0 = Date.now();
      await env.dev.actions.enableIndoor(true);
      assert.equal(env.dev.getState().running, true, 'Indoor start must complete even when audioCtx.resume() hangs');
      assert.ok(Date.now() - t0 < 1500, 'Resume timeout guard must finish promptly');
    } finally { env.cleanup(); }
  });

  it('identifies simulation after GPS denial and allows GPS to be retried', async () => {
    const env = createGameEnv();
    try {
      env.dev.permissions.set({ geolocation: 'denied', orientation: 'granted', motion: 'granted' });
      await env.dev.actions.enableGps();
      const notice = env.document.getElementById('simulationModeNotice');
      assert.equal(env.dev.getState().mode, 'sim');
      assert.equal(notice.hidden, false);
      assert.match(notice.textContent, /hermir/i);
      env.dev.permissions.set({ geolocation: 'granted' });
      await env.dev.actions.enableGps();
      assert.equal(env.dev.getState().mode, 'gps');
      assert.equal(notice.hidden, true);
    } finally { env.cleanup(); }
  });

  it('lets a player cancel the tutorial reset and restores paused state after skipping', async () => {
    const env = createGameEnv();
    try {
      await env.dev.actions.enableIndoor(true);
      env.dev.actions.pause();
      const before = env.dev.getState();
      let prompt = '';
      env.window.confirm = (message) => { prompt = message; return false; };
      env.dev.actions.startTutorial();
      assert.match(prompt, /lotu/i);
      assert.equal(env.dev.getState().tutorialStep, 0);
      assert.equal(env.dev.getState().running, false);
      assert.equal(env.dev.getState().targets[0].uid, before.targets[0].uid);
      env.window.confirm = () => true;
      env.dev.actions.startTutorial();
      assert.equal(env.dev.getState().tutorialStep, 1);
      env.dev.actions.skipTutorial();
      assert.equal(env.dev.getState().running, false);
    } finally { env.cleanup(); }
  });

  it('keeps CVI Focus button accessible names non-empty during gameplay across is/en/da', async () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      await env.dev.actions.enableIndoor(true);
      const chkCvi = doc.getElementById('chkCviFocus');
      chkCvi.checked = true;
      chkCvi.dispatchEvent({ type: 'change', target: chkCvi });
      env.dev.spawnEncounter({ creatureId: 'cricket', distM: 3.5, bearingRelDeg: 0 });
      for (const lang of ['is', 'en', 'da']) {
        doc.getElementById('langSelect').value = lang;
        doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
        env.dev.advanceTime(400, 100);
        const hintTxt = (doc.getElementById('btnCviHint').textContent || '').trim();
        const actTxt = (doc.getElementById('btnCviAction').textContent || '').trim();
        assert.ok(hintTxt.length > 0, `btnCviHint must have non-empty label in ${lang}`);
        assert.ok(actTxt.length > 0, `btnCviAction must have non-empty label in ${lang}`);
      }
      assert.equal(env.dev.getState().tickLoopActive, true, 'Tick loop must run while playing');
      env.dev.actions.pause();
      assert.equal(env.dev.getState().tickLoopActive, false, 'Tick loop must pause cleanly when paused to save battery');
      env.dev.actions.start();
      assert.equal(env.dev.getState().tickLoopActive, true, 'Tick loop must restart on resume');
    } finally { env.cleanup(); }
  });

  it('loads offline 3 km Rauðavatn (Paradísardalur / Skálinn) walking paths and spawns creatures close to recorded paths', async () => {
    const OfflineMaps = require('../game/raudavatn-paths.js');
    const Geo = require('../engine/spatial-geometry.js');
    assert.ok(OfflineMaps && OfflineMaps.raudavatn, 'game/raudavatn-paths.js must export raudavatn map');
    assert.equal(OfflineMaps.raudavatn.radiusM, 3000);
    assert.ok(OfflineMaps.raudavatn.paths.length >= 500, `Expected rich 3 km trail network, got ${OfflineMaps.raudavatn.paths.length}`);

    const minDistToRecordedPath = (x, y, frameOrigin) => {
      const shift = Geo.gpsToMeters(OfflineMaps.raudavatn.origin.lat, OfflineMaps.raudavatn.origin.lon, frameOrigin);
      let best = Infinity;
      for (const flat of OfflineMaps.raudavatn.paths) {
        const line = [];
        for (let i = 0; i < flat.length; i += 2) line.push({ x: flat[i] + shift.x, y: flat[i + 1] + shift.y });
        const d = Geo.pointToPolylineDist(x, y, line);
        if (d < best) best = d;
      }
      return best;
    };

    const env = createGameEnv();
    try {
      const doc = env.document;
      // Force completely offline network so we prove 0 Overpass/HTTP calls are required!
      env.dev.world.setNetworkMode('offline');
      const presetSel = doc.getElementById('osmPresetSelect');
      assert.ok(Array.from(presetSel.options).some((o) => o.value === 'raudavatn'), 'osmPresetSelect must include raudavatn');

      // Switch to Outdoor GPS mode and select Rauðavatn
      await env.dev.actions.enableGps();
      presetSel.value = 'raudavatn';
      presetSel.dispatchEvent({ type: 'change', target: presetSel });
      await env.dev.advanceTime(250);

      const stSkalinn = env.dev.getState();
      assert.equal(stSkalinn.osm.mode, 'paths_only', 'Selecting Rauðavatn must switch to walking-paths-only mode');
      assert.equal(stSkalinn.osm.active, true, 'Rauðavatn offline paths must activate without internet');
      assert.equal(stSkalinn.osm.statusKey, 'osmStatusOfflinePaths');
      assert.ok(stSkalinn.osm.counts.paths >= 10, `Expected nearby paths around Skálinn, got ${stSkalinn.osm.counts.paths}`);

      // Start Outdoor GPS mode and lock live GPS on the Rauðavatn shore walking trail (~530 m SW of Skálinn, inside 3 km radius)
      const lakeOrigin = { lat: 64.1110, lon: -21.7710 };
      env.dev.actions.start();
      assert.equal(env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5, origin: lakeOrigin }), true, 'Live GPS lock must succeed');
      env.dev.advanceTime(300);

      const stLake = env.dev.getState();
      assert.ok(stLake.gpsOrigin && Math.abs(stLake.gpsOrigin.lat - lakeOrigin.lat) < 1e-4, 'GPS origin must lock at Rauðavatn shore');
      assert.equal(stLake.osm.active, true, 'Offline paths must reproject to live GPS near Rauðavatn shore');
      assert.ok(stLake.osm.counts.paths >= 5, `Expected recorded paths near Rauðavatn shore, got ${stLake.osm.counts.paths}`);
      assert.ok(stLake.targets.length > 0, 'Creatures must spawn in Outdoor mode');
      for (const tg of stLake.targets) {
        assert.ok(Math.hypot(tg.x, tg.y) >= 10, `Outdoor creature must spawn at outdoor distance, got ${Math.hypot(tg.x, tg.y).toFixed(1)}m`);
        const dPath = minDistToRecordedPath(tg.x, tg.y, stLake.gpsOrigin);
        assert.ok(dPath <= 6.5, `Creature ${tg.archId} at (${tg.x.toFixed(1)}, ${tg.y.toFixed(1)}) must spawn close to a recorded Rauðavatn path, got ${dPath.toFixed(1)}m`);
      }

      // Verify persistence across reload
      const savedStore = Object.fromEntries(env.storage._map.entries());
      env.cleanup();
      const env2 = createGameEnv({ initialStorage: savedStore });
      try {
        assert.equal(env2.document.getElementById('osmPresetSelect').value, 'raudavatn');
        assert.equal(env2.dev.getState().osm.active, true, 'Reloading with saved Rauðavatn preset must preload offline paths');
      } finally { env2.cleanup(); }
    } finally {
      try { env.cleanup(); } catch (_) {}
    }
  });

  it('loads offline 3 km Öskjuhlíð (Perlan) walking paths and spawns creatures close to recorded paths', async () => {
    const OskPack = require('../game/oskjuhlid-paths.js');
    const Geo = require('../engine/spatial-geometry.js');
    assert.ok(OskPack && OskPack.oskjuhlid, 'game/oskjuhlid-paths.js must export oskjuhlid map');
    assert.equal(OskPack.oskjuhlid.radiusM, 3000);
    assert.ok(OskPack.oskjuhlid.paths.length >= 1000, `Expected rich 3 km Öskjuhlíð trail network, got ${OskPack.oskjuhlid.paths.length}`);

    const minDistToRecordedPath = (x, y, frameOrigin) => {
      const shift = Geo.gpsToMeters(OskPack.oskjuhlid.origin.lat, OskPack.oskjuhlid.origin.lon, frameOrigin);
      let best = Infinity;
      for (const flat of OskPack.oskjuhlid.paths) {
        const line = [];
        for (let i = 0; i < flat.length; i += 2) line.push({ x: flat[i] + shift.x, y: flat[i + 1] + shift.y });
        const d = Geo.pointToPolylineDist(x, y, line);
        if (d < best) best = d;
      }
      return best;
    };

    const env = createGameEnv();
    try {
      const doc = env.document;
      env.dev.world.setNetworkMode('offline');
      const presetSel = doc.getElementById('osmPresetSelect');
      assert.ok(Array.from(presetSel.options).some((o) => o.value === 'oskjuhlid'), 'osmPresetSelect must include oskjuhlid');

      await env.dev.actions.enableGps();
      presetSel.value = 'oskjuhlid';
      presetSel.dispatchEvent({ type: 'change', target: presetSel });
      await env.dev.advanceTime(250);

      const stPerlan = env.dev.getState();
      assert.equal(stPerlan.osm.mode, 'paths_only', 'Selecting Öskjuhlíð must switch to walking-paths-only mode');
      assert.equal(stPerlan.osm.active, true, 'Öskjuhlíð offline paths must activate without internet');
      assert.equal(stPerlan.osm.statusKey, 'osmStatusOfflinePaths');
      assert.ok(stPerlan.osm.counts.paths >= 20, `Expected nearby paths around Perlan, got ${stPerlan.osm.counts.paths}`);
      assert.ok((doc.getElementById('osmStatusText').textContent || '').includes('Öskjuhlíð'), 'Status text must name Öskjuhlíð');

      // Start Outdoor GPS mode and lock live GPS in Öskjuhlíð woods (~330 m SW of Perlan, inside 3 km radius)
      const woodsOrigin = { lat: 64.1265, lon: -21.9220 };
      env.dev.actions.start();
      assert.equal(env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5, origin: woodsOrigin }), true, 'Live GPS lock must succeed');
      env.dev.advanceTime(300);

      const stWoods = env.dev.getState();
      assert.ok(stWoods.gpsOrigin && Math.abs(stWoods.gpsOrigin.lat - woodsOrigin.lat) < 1e-4, 'GPS origin must lock in Öskjuhlíð woods');
      assert.equal(stWoods.osm.active, true, 'Offline paths must reproject to live GPS in Öskjuhlíð woods');
      assert.ok(stWoods.osm.counts.paths >= 10, `Expected recorded paths in Öskjuhlíð woods, got ${stWoods.osm.counts.paths}`);
      assert.ok(stWoods.targets.length > 0, 'Creatures must spawn in Outdoor mode');
      for (const tg of stWoods.targets) {
        assert.ok(Math.hypot(tg.x, tg.y) >= 10, `Outdoor creature must spawn at outdoor distance, got ${Math.hypot(tg.x, tg.y).toFixed(1)}m`);
        const dPath = minDistToRecordedPath(tg.x, tg.y, stWoods.gpsOrigin);
        assert.ok(dPath <= 6.5, `Creature ${tg.archId} at (${tg.x.toFixed(1)}, ${tg.y.toFixed(1)}) must spawn close to a recorded Öskjuhlíð path, got ${dPath.toFixed(1)}m`);
      }

      // Verify persistence across reload
      const savedStore = Object.fromEntries(env.storage._map.entries());
      env.cleanup();
      const env2 = createGameEnv({ initialStorage: savedStore });
      try {
        assert.equal(env2.document.getElementById('osmPresetSelect').value, 'oskjuhlid');
        assert.equal(env2.dev.getState().osm.active, true, 'Reloading with saved Öskjuhlíð preset must preload offline paths');
      } finally { env2.cleanup(); }
    } finally {
      try { env.cleanup(); } catch (_) {}
    }
  });

  it('prevents Rauðavatn 35m radius traps, isolates indoor Safe Spots from GPS, fixes Linear facing-away fallback, and fixes OSM cache origin shift & preset clearing', async () => {
    const AudioWorld = require('../engine/audio-world.js');
    const Geo = require('../engine/spatial-geometry.js');

    // 1. Linear mode facing away from only trail must widen to 360 deg on paths instead of returning unsafe off-trail fallback
    {
      const osm = { active: true, mode: 'paths_only', paths: [[{ x: -10, y: -20 }, { x: 10, y: -20 }]], parks: [], hazards: [], streetLines: [], majorStreetLines: [], barrierLines: [], stairPaths: [] };
      const isPointSafe = (x, y, fs) => Geo.evaluateOsmPointSafety(x, y, { osm, useOsm: true, forSpawn: fs, refPt: { x: 0, y: 0 } });
      const pt = AudioWorld.pickOutdoorPosition({ x: 0, y: 0 }, [], {
        outdoorAreaMode: 'linear',
        spawnRange: { minM: 15, maxM: 30, exact: false },
        captureRadiusM: 3.4,
        playRadiusM: 35,
        playerHeading: 0,
        osm,
        isPointSafe,
        rand: () => 0.5
      });
      assert.equal(isPointSafe(pt.x, pt.y, true), true, 'Linear mode must stay on loaded path even when player faces away');
    }

    // 2. Picking Rauðavatn switches radius -> area, keeps spawns on trail 70m down the path, and ignores indoor Safe Spots in GPS mode!
    const env = createGameEnv();
    try {
      const doc = env.document;
      env.dev.setSeed(42);
      env.dev.world.setNetworkMode('offline');

      // Add an indoor Safe Spot at (0, 0) — must NOT hijack Outdoor GPS mode!
      doc.getElementById('btnAddSafeSpot').click();
      assert.equal(env.dev.getState().safeSpots.length, 1);

      const presetSel = doc.getElementById('osmPresetSelect');
      presetSel.value = 'raudavatn';
      presetSel.dispatchEvent({ type: 'change', target: presetSel });
      assert.equal(env.dev.getState().outdoorAreaMode, 'area', 'Picking 3 km offline trail pack must switch out of 35m radius leash into area mode');
      assert.equal(env.dev.getState().osm.mode, 'paths_only');

      await env.dev.actions.enableGps();
      env.dev.gps.emitFix({ lat: 64.1110, lon: -21.7710, accuracy: 6 });
      env.dev.actions.start();
      const s0 = env.dev.getState();
      assert.ok(s0.targets[0].dist >= 10, `Indoor safe spot must not hijack outdoor GPS spawn (got ${s0.targets[0].dist}m)`);
      assert.equal(env.dev.world.isPointSafe(s0.targets[0].x, s0.targets[0].y, true), true);

      // Walk 70m along trail, catch, and respawn -> must stay on trail near player, not clamped behind at 35m!
      env.dev.setPlayer({ x: 70, y: 0, heading: 90 });
      env.dev.setCreatures([{ id: 'cricket', x: 70, y: 0, noTimeout: true }]);
      env.dev.actions.interact();
      env.dev.advanceTime(4500, 100);
      const respawned = env.dev.getState().targets.find((t) => !t.found);
      assert.ok(respawned, 'Expected respawned creature 70m down Rauðavatn trail');
      assert.equal(env.dev.world.isPointSafe(respawned.x, respawned.y, true), true, 'Respawn 70m down trail must remain safely on a trail');

      // Switching preset back to "" while physically offline at Rauðavatn auto-activates the bundled offline safety net
      presetSel.value = '';
      presetSel.dispatchEvent({ type: 'change', target: presetSel });
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(env.dev.getState().osm.active, true, 'Offline GPS inside Rauðavatn must auto-activate bundled offline trails');

      // Switching to Sim mode (or leaving Rauðavatn) and clearing preset clears stale Rauðavatn paths and restores parks_paths
      env.dev.actions.enableSim();
      presetSel.value = 'raudavatn';
      presetSel.dispatchEvent({ type: 'change', target: presetSel });
      assert.ok(env.dev.getState().osm.counts.paths > 0);
      presetSel.value = '';
      presetSel.dispatchEvent({ type: 'change', target: presetSel });
      assert.equal(env.dev.getState().osm.mode, 'parks_paths', 'Clearing auto-flipped offline preset must restore parks_paths');
      assert.equal(env.dev.getState().osm.counts.paths, 0, 'Clearing preset must remove stale Rauðavatn paths');
    } finally { env.cleanup(); }

    // 3. Live OSM loading while paused before Start must respawn targets, and offline cache must shift coordinates accurately!
    const env2 = createGameEnv();
    try {
      const doc = env2.document;
      env2.dev.setSeed(7);
      const mockOsm = {
        elements: [
          { type: 'node', id: 1, lat: 64.1400, lon: -21.9200 },
          { type: 'node', id: 2, lat: 64.1404, lon: -21.9200 },
          { type: 'way', id: 10, nodes: [1, 2], tags: { highway: 'footway' } }
        ]
      };
      const osmMode = doc.getElementById('osmModeSelect');
      osmMode.value = 'paths_only';
      osmMode.dispatchEvent({ type: 'change', target: osmMode });
      await env2.dev.actions.enableGps(); // paused (running === false)
      env2.dev.gps.emitFix({ lat: 64.1400, lon: -21.9200, accuracy: 6 });
      await env2.dev.world.loadMockOsm(mockOsm, { lat: 64.1400, lon: -21.9200 });
      const tgAfterOsm = env2.dev.getState().targets[0];
      assert.equal(env2.dev.world.isPointSafe(tgAfterOsm.x, tgAfterOsm.y, true), true, 'Live OSM arriving before Start must respawn targets onto OSM path');

      // Go offline ~19.4m east (same .toFixed(3) bucket 64.140,-21.920) -> cached path must shift ~19.4m west so (0,0) is off-path and (-19.4,0) is on-path!
      env2.dev.world.setNetworkMode('offline');
      await env2.dev.world.loadMockOsm(null, { lat: 64.1400, lon: -21.9196 });
      assert.equal(env2.dev.world.isPointSafe(0, 0, true), false, 'Offline cached OSM must shift by origin delta instead of treating ~19m off-path as safe');
      assert.equal(env2.dev.world.isPointSafe(-19.4, 0, true), true, 'Shifted cached OSM path must still be safe at its true real-world location');
    } finally { env2.cleanup(); }

    // 4. Stale saved Rauðavatn preset clears automatically when real GPS locks far away (e.g. Akureyri)
    const env3 = createGameEnv();
    try {
      const doc = env3.document;
      const presetSel = doc.getElementById('osmPresetSelect');
      presetSel.value = 'raudavatn';
      presetSel.dispatchEvent({ type: 'change', target: presetSel });
      env3.dev.world.setNetworkMode('offline');
      await env3.dev.actions.enableGps();
      env3.dev.gps.emitFix({ lat: 65.6835, lon: -18.0878, accuracy: 6 }); // Akureyri (~250 km away)
      assert.equal(doc.getElementById('osmPresetSelect').value, '', 'Real GPS far outside Rauðavatn must clear stale preset override');
    } finally { env3.cleanup(); }
  });

  it('provides interactive spawn distance steppers/sliders, full Pre-Start outdoor mode choices, and Clean Update & Reset in Settings', async () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });

      // 1. Interactive spawn distance sliders + -5m/+5m stepper buttons with aria-valuetext
      assert.equal(doc.getElementById('spawnMinInput').getAttribute('type'), 'range');
      assert.equal(doc.getElementById('spawnMaxInput').getAttribute('type'), 'range');
      assert.equal(doc.getElementById('spawnMinVal').textContent, '15 m');
      assert.equal(doc.getElementById('spawnMaxVal').textContent, '30 m');

      doc.getElementById('btnSpawnMinInc').click();
      assert.equal(env.dev.getState().outdoorSpawnMinM, 20);
      assert.equal(doc.getElementById('spawnMinVal').textContent, '20 m');
      assert.equal(doc.getElementById('spawnMinInput').getAttribute('aria-valuetext'), '20 m');

      doc.getElementById('btnSpawnMinDec').click();
      assert.equal(env.dev.getState().outdoorSpawnMinM, 15);

      // Step Max down to 15 then to 0 (Exact), verify aria-disabled keeps focusable button enabled, then step back up to 20
      doc.getElementById('btnSpawnMaxDec').click(); // 25
      doc.getElementById('btnSpawnMaxDec').click(); // 20
      doc.getElementById('btnSpawnMaxDec').click(); // 15
      doc.getElementById('btnSpawnMaxDec').click(); // 0 (Exact)
      assert.equal(env.dev.getState().outdoorSpawnMaxM, 0);
      assert.equal(doc.getElementById('spawnMaxVal').textContent, 'Exact');
      assert.equal(doc.getElementById('btnSpawnMaxDec').disabled, false, 'Boundary stepper must stay focusable via aria-disabled instead of native disabled');
      assert.equal(doc.getElementById('btnSpawnMaxDec').getAttribute('aria-disabled'), 'true');
      doc.getElementById('btnSpawnMaxInc').click(); // 20 (min + 5)
      assert.equal(env.dev.getState().outdoorSpawnMaxM, 20);

      // Sliding Min above Max keeps Max synchronized (never desynced aria-valuetext)
      const minSlider = doc.getElementById('spawnMinInput');
      const maxSlider = doc.getElementById('spawnMaxInput');
      minSlider.value = '45';
      minSlider.dispatchEvent({ type: 'change', target: minSlider });
      assert.equal(env.dev.getState().outdoorSpawnMinM, 45);
      assert.equal(env.dev.getState().outdoorSpawnMaxM, 45);
      assert.equal(maxSlider.getAttribute('aria-valuetext'), '45 m');

      // Sliding Max into 1..(min-1) dead zone snaps cleanly out of dead zone
      maxSlider.value = '10';
      maxSlider.dispatchEvent({ type: 'change', target: maxSlider });
      assert.equal(env.dev.getState().outdoorSpawnMaxM, 0, 'Decreasing Max below Min must snap cleanly to 0 (Exact)');
      assert.equal(maxSlider.value, '0');
      assert.equal(doc.getElementById('spawnMaxVal').textContent, 'Exact');

      // Reset back to 15-20 m for the Pre-Start summary check below
      minSlider.value = '15';
      minSlider.dispatchEvent({ type: 'change', target: minSlider });
      doc.getElementById('btnSpawnMaxInc').click(); // 20
      assert.equal(env.dev.getState().outdoorSpawnMinM, 15);
      assert.equal(env.dev.getState().outdoorSpawnMaxM, 20);

      // 2. Outdoor Pre-Start Prompt exposes OSM Park & Footpaths + Customize Setup
      await env.dev.actions.enableGps();
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 6 });
      doc.getElementById('btnStart').click();
      assert.equal(env.dev.getState().startPromptOpen, true);
      assert.ok((doc.getElementById('startPromptOutdoorSummary').textContent || '').includes('15–20 m'));
      doc.getElementById('btnStartPromptCustomize').click();
      assert.equal(env.dev.getState().startPromptOpen, false);
      assert.equal(doc.getElementById('quickSettingsDrawer').classList.contains('hidden'), false);

      doc.getElementById('btnCloseQuickSettings').click();
      doc.getElementById('btnStart').click();
      doc.getElementById('btnStartPromptOsmArea').click();
      assert.equal(env.dev.getState().outdoorAreaMode, 'area');
      assert.equal(env.dev.getState().running, true);

      // 3. Clean Update & Reset button respects cancel, aborts safely offline, and scopes online cleanup strictly to Hljóðleit
      let deletedCaches = [];
      let unregisteredScopes = [];
      let reloaded = false;
      env.storage.setItem('other_app_pref', '{"keep":true}');
      env.window.caches = {
        keys: async () => ['hljodleit-pwa-v1.22.0', 'hljodleit-audio-abc', 'other-app-cache-v1'],
        delete: async (k) => { deletedCaches.push(k); return true; }
      };
      env.window.location.href = 'https://kelipeli.github.io/hljodleit/index.html';
      env.window.URL = URL;
      env.window.navigator.serviceWorker = {
        getRegistrations: async () => [
          { scope: 'https://kelipeli.github.io/hljodleit/', unregister: async () => { unregisteredScopes.push('hljodleit'); return true; } },
          { scope: 'https://kelipeli.github.io/other-app/', unregister: async () => { unregisteredScopes.push('other-app'); return true; } }
        ]
      };
      env.window.location.reload = () => { reloaded = true; };
      env.window.location.replace = () => { reloaded = true; };

      assert.equal(doc.getElementById('btnCleanUpdate').getAttribute('aria-describedby'), 'lblCleanUpdateHint');
      assert.ok(env.storage._map.size > 1, 'Storage must have saved prefs before clean update');
      env.window.confirm = () => false;
      doc.getElementById('btnCleanUpdate').click();
      await new Promise((r) => setTimeout(r, 15));
      assert.ok(env.storage._map.size > 1, 'Cancelling Clean Update must preserve localStorage');
      assert.equal(deletedCaches.length, 0);

      // Offline guard: default mock fetch returns 503 -> must abort without wiping caches/SW/storage
      env.window.confirm = () => true;
      doc.getElementById('btnCleanUpdate').click();
      await new Promise((r) => setTimeout(r, 25));
      assert.ok(env.storage.getItem('soundseekers_prefs_v1'), 'Offline Clean Update must NOT wipe prefs');
      assert.equal(deletedCaches.length, 0, 'Offline Clean Update must NOT wipe caches');
      assert.equal(unregisteredScopes.length, 0, 'Offline Clean Update must NOT unregister SW');
      assert.equal(reloaded, false, 'Offline Clean Update must NOT force reload');

      // Online Clean Update: wipes ONLY Hljóðleit keys, non-audio hljodleit-* caches, and Hljóðleit SW scope
      env.window.fetch = async (url) => {
        const u = String(url || '');
        if (u.includes('manifest.json')) {
          return { ok: true, status: 200, json: async () => ({ name: 'Hljóðleit', start_url: './index.html' }) };
        }
        return {
          ok: true,
          status: 200,
          redirected: false,
          text: async () => '<!doctype html><html><title>Hljóðleit</title><body><div id="mainPlayCard"></div><div id="srLive"></div></body></html>'
        };
      };
      doc.getElementById('btnCleanUpdate').click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.storage.getItem('soundseekers_prefs_v1'), null, 'Online Clean Update must clear Hljóðleit prefs');
      assert.equal(env.storage.getItem('other_app_pref'), '{"keep":true}', 'Foreign app localStorage key on same origin must survive');
      assert.deepEqual(deletedCaches, ['hljodleit-pwa-v1.22.0'], 'Only non-audio hljodleit-* app caches may be deleted so 16 MB audio packs stay cached');
      assert.deepEqual(unregisteredScopes, ['hljodleit'], 'Only Hljóðleit SW scope may be unregistered');
      assert.equal(reloaded, true);

      // Verify sw.js precaches standalone manuals and scopes cache deletion & fallback to Hljóðleit
      const swSrc = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
      assert.ok(swSrc.includes('./HOW_TO_PLAY_IS.txt') && swSrc.includes('./HOW_TO_PLAY_EN.txt') && swSrc.includes('./HOW_TO_PLAY_DA.txt'));
      assert.ok(swSrc.includes("k.startsWith('hljodleit-')"), 'sw.js activate must only delete hljodleit- caches');
      assert.ok(swSrc.includes('const cache = await caches.open(CACHE_NAME);'), 'sw.js offline fallback must match inside CACHE_NAME');
    } finally { env.cleanup(); }
  });

  it('respawns initial creatures onto safe trails on offline OSM fallback, honors offline presets from Pre-Start, and isolates indoor Safe Spots copy/radar', async () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      doc.getElementById('homeLangSelect').value = 'en';
      doc.getElementById('homeLangSelect').dispatchEvent({ type: 'change', target: doc.getElementById('homeLangSelect') });
      doc.getElementById('btnWelcomeDone').click();

      // Safe Spots heading says Indoor only (not Indoor & Outdoor)
      const safeTitle = doc.getElementById('lblSafeSpots').textContent || '';
      assert.ok(safeTitle.includes('Indoor') && !safeTitle.includes('Outdoor'), `Safe Spots title should be indoor-only, got: ${safeTitle}`);

      // 1. Auto-offline Rauðavatn activation on fresh GPS lock respawns initial creatures onto safe trails & logs notice
      env.dev.world.setNetworkMode('offline');
      await env.dev.actions.enableGps();
      env.dev.gps.emitFix({ lat: 64.1110, lon: -21.7710, accuracy: 6 });
      await new Promise((r) => setTimeout(r, 30));
      const stAuto = env.dev.getState();
      assert.equal(stAuto.osm.isOfflinePack, true, 'Auto-offline Rauðavatn pack must activate when offline inside area');
      assert.ok(stAuto.osm.counts.paths >= 5, `Offline trails must be loaded (got ${stAuto.osm.counts.paths})`);
      assert.ok(stAuto.targets.length >= 1);
      // Every initial target should now be safe on the loaded walking trails
      for (const tg of stAuto.targets) {
        assert.equal(env.dev.world.isPointSafe(tg.x, tg.y, true), true, 'Initial target must respawn onto a safe offline trail');
      }
      assert.ok((doc.getElementById('logBox').textContent || '').includes('offline trail map activated automatically'), 'Auto-offline notice must be logged');

      // 2. Re-enabling OSM from Pre-Start Prompt when raudavatn preset is selected works offline without hitting Overpass
      const presetSel = doc.getElementById('osmPresetSelect');
      presetSel.value = 'raudavatn';
      presetSel.dispatchEvent({ type: 'change', target: presetSel });
      await new Promise((r) => setTimeout(r, 20));
      const osmModeSel = doc.getElementById('osmModeSelect');
      osmModeSel.value = 'off';
      osmModeSel.dispatchEvent({ type: 'change', target: osmModeSel });
      doc.getElementById('btnStart').click();
      doc.getElementById('btnStartPromptOsmArea').click();
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(env.dev.getState().osm.isOfflinePack, true, 'Pre-Start OSM Area must reload offline preset even with gpsOrigin set');
      assert.equal(env.dev.getState().osm.active, true);

      // 3. Linear mode behind-player hop enforces cooldown so consecutive ticks cannot spam hops/chimes
      const AudioWorld = require('../engine/audio-world.js');
      const hopTg = { x: 0, y: -60, behindSinceAt: 0 };
      const hop1 = AudioWorld.evaluateBehindPlayerHop(hopTg, { enabled: true, dist: 60, relDeg: 180, linearPassDist: 35, nowMs: 10000 });
      const hop2 = AudioWorld.evaluateBehindPlayerHop(hopTg, { enabled: true, dist: 60, relDeg: 180, linearPassDist: 35, nowMs: 10065 });
      const hop3 = AudioWorld.evaluateBehindPlayerHop(hopTg, { enabled: true, dist: 60, relDeg: 180, linearPassDist: 35, nowMs: 14999 });
      const hop4 = AudioWorld.evaluateBehindPlayerHop(hopTg, { enabled: true, dist: 60, relDeg: 180, linearPassDist: 35, nowMs: 15000 });
      assert.equal(hop1, true, 'First behind-player hop beyond passDist+15 must trigger');
      assert.equal(hop2, false, 'Immediate next 65ms tick must be throttled by hop cooldown');
      assert.equal(hop3, false, 'Tick just before 5000ms cooldown must remain throttled');
      assert.equal(hop4, true, 'Tick once 5000ms cooldown elapses may retry');

      // 4. Distinct Guide disclosure heading vs FAQ heading across all languages
      for (const lang of ['is', 'en', 'da']) {
        doc.getElementById('langSelect').value = lang;
        doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
        const sumTxt = doc.getElementById('sumGuide').textContent;
        const faqTxt = doc.getElementById('faqHeading').textContent;
        assert.ok(sumTxt && faqTxt && sumTxt !== faqTxt, `${lang}: sumGuide and faqHeading must be distinct`);
      }
    } finally { env.cleanup(); }
  });

  it('opens Outdoor pane directly on btnOpenOutdoorQuick from Indoor mode and keeps #srLive silent during active-play Quick Settings browsing', async () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      doc.getElementById('homeLangSelect').value = 'en';
      doc.getElementById('homeLangSelect').dispatchEvent({ type: 'change', target: doc.getElementById('homeLangSelect') });
      doc.getElementById('btnWelcomeDone').click();

      // 1. From default Indoor mode, clicking btnOpenOutdoorQuick opens Outdoor pane WITHOUT destroying active indoor mode or starting GPS
      assert.equal(env.dev.getState().mode, 'indoor');
      doc.getElementById('btnOpenOutdoorQuick').click();
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(env.dev.getState().mode, 'indoor', 'Opening Outdoor setup shortcut must NOT silently switch active mode to GPS');
      assert.equal(doc.getElementById('quickSettingsDrawer').classList.contains('hidden'), false);
      assert.equal(doc.getElementById('quickOutdoorPane').classList.contains('hidden'), false, 'Outdoor pane must be visible');
      assert.equal(doc.getElementById('quickIndoorPane').classList.contains('hidden'), true, 'Indoor pane must remain hidden');
      assert.equal(doc.activeElement && doc.activeElement.id, 'quickDrawerTitle');

      // 2. During active play with Quick Settings open, background tick() boundary/timer checks must NOT mutate #srLive
      doc.getElementById('btnCloseQuickSettings').click();
      doc.getElementById('chkSrMode').checked = true;
      doc.getElementById('chkSrMode').dispatchEvent({ type: 'change', target: doc.getElementById('chkSrMode') });
      await env.dev.actions.enableGps();
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 5 });
      env.dev.actions.start();
      assert.equal(env.dev.getState().running, true);

      doc.getElementById('btnQuickSettings').click();
      assert.equal(doc.getElementById('quickSettingsDrawer').classList.contains('hidden'), false);
      const srEl = doc.getElementById('srLive');
      srEl.textContent = '';

      // Move far past boundary and advance time by 20s while Quick Settings stays open
      env.dev.setPlayer({ x: 120, y: 0, heading: 90 });
      env.dev.advanceTime(20000, 250);
      assert.equal(srEl.textContent, '', '#srLive must remain silent during active play while Quick Settings is open');
    } finally { env.cleanup(); }
  });

  it('survives GPS signal loss/recovery in Rauðavatn, Indoor->Outdoor->Indoor switches, reload persistence, Exact stepper aria-labels, file: Clean Update, and emoji-free SR text', async () => {
    const sharedStorage = new Map();
    const env = createGameEnv({ initialStorage: sharedStorage });
    try {
      const doc = env.document;
      doc.getElementById('homeLangSelect').value = 'en';
      doc.getElementById('homeLangSelect').dispatchEvent({ type: 'change', target: doc.getElementById('homeLangSelect') });
      doc.getElementById('btnWelcomeDone').click();

      // 1. Dynamic Exact-boundary aria-label on btnSpawnMaxDec / btnSpawnMaxInc + reload persistence
      const minSlider = doc.getElementById('spawnMinInput');
      const maxSlider = doc.getElementById('spawnMaxInput');
      minSlider.value = '25';
      minSlider.dispatchEvent({ type: 'change', target: minSlider });
      maxSlider.value = '25';
      maxSlider.dispatchEvent({ type: 'change', target: maxSlider });
      assert.ok((doc.getElementById('btnSpawnMaxDec').getAttribute('aria-label') || '').includes('Exact'), 'btnSpawnMaxDec must announce Exact when stepping from min to 0');
      doc.getElementById('btnSpawnMaxDec').click(); // -> 0 (Exact)
      assert.equal(env.dev.getState().outdoorSpawnMaxM, 0);
      assert.ok((doc.getElementById('btnSpawnMaxInc').getAttribute('aria-label') || '').includes('from Exact to 30'), 'btnSpawnMaxInc must announce stepping from Exact to min+5');

      // 2. Indoor Safe Spot -> switch to Outdoor Rauðavatn -> GPS signal loss & recovery -> switch back to Indoor
      doc.getElementById('btnAddSafeSpot').click();
      assert.equal(env.dev.getState().safeSpots.length, 1);
      const presetSel = doc.getElementById('osmPresetSelect');
      presetSel.value = 'raudavatn';
      presetSel.dispatchEvent({ type: 'change', target: presetSel });
      await env.dev.actions.enableGps();
      env.dev.gps.emitFix({ lat: 64.1110, lon: -21.7710, accuracy: 6 });
      env.dev.actions.start();
      assert.equal(env.dev.getState().mode, 'gps');
      assert.equal(env.dev.getState().osm.isOfflinePack, true);

      // Simulate GPS signal loss and recovery inside Rauðavatn
      env.dev.gps.loseSignal(2, 'Position unavailable');
      assert.equal(env.dev.getState().gpsSignalLost, true, 'GPS signal loss must be detected');
      env.dev.gps.emitFix({ lat: 64.1111, lon: -21.7709, accuracy: 7 });
      assert.equal(env.dev.getState().gpsSignalLost, false, 'GPS recovery must clear signal-lost flag');
      assert.equal(env.dev.getState().osm.isOfflinePack, true, 'Rauðavatn offline pack must stay active after recovery');

      // Switch back to Indoor mid-session -> Quick Settings must show Indoor pane and Safe Spots survive
      doc.getElementById('chkModeIndoor').checked = true;
      doc.getElementById('chkModeIndoor').dispatchEvent({ type: 'change', target: doc.getElementById('chkModeIndoor') });
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.getState().mode, 'indoor');
      assert.equal(env.dev.getState().safeSpots.length, 1);
      doc.getElementById('btnQuickSettings').click();
      assert.equal(doc.getElementById('quickIndoorPane').classList.contains('hidden'), false);
      assert.equal(doc.getElementById('quickOutdoorPane').classList.contains('hidden'), true);

      // 3. Emoji-free msgEscaped across is, en, da & no color-only "red banner" in Icelandic FAQ Q7
      const { I18N, HELP_CONTENT } = require('../game/i18n.js');
      for (const lang of ['is', 'en', 'da']) {
        assert.equal(/💨/.test(I18N[lang].msgEscaped('Fox')), false, `${lang} msgEscaped must not leak dash emoji to SR`);
      }
      assert.equal(/rauða borðanum/i.test(HELP_CONTENT.is.faq[6][1]), false, 'Icelandic FAQ Q7 must not rely on color-only "red banner" cue');

      // 3b. Ponytail & Focus Group regressions: ?online_check bypass in sw.js, Rauðavatn name on Pre-Start, hidden radius slider outside Radius mode, boundary stepper no-respawn, and CVI Call Home button
      const swSrc = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
      assert.ok(swSrc.includes("searchParams.has('online_check')"), 'sw.js must bypass offline cache for ?online_check probe');
      const presetSelCheck = doc.getElementById('osmPresetSelect');
      presetSelCheck.value = 'raudavatn';
      presetSelCheck.dispatchEvent({ type: 'change', target: presetSelCheck });
      await env.dev.actions.enableGps();
      env.dev.gps.emitFix({ lat: 64.1110, lon: -21.7710, accuracy: 6 });
      const beforeUid = env.dev.getState().targets[0] && env.dev.getState().targets[0].uid;
      // Stepping Max down while already at 0 (Exact / aria-disabled) must NOT respawn active outdoor creatures
      doc.getElementById('btnSpawnMaxDec').click();
      assert.equal(env.dev.getState().targets[0] && env.dev.getState().targets[0].uid, beforeUid, 'Tapping boundary stepper at limit must not respawn active creatures');
      doc.getElementById('btnStart').click();
      assert.ok((doc.getElementById('startPromptOutdoorSummary').textContent || '').includes('Rauðavatn'), 'Pre-Start outdoor summary must include Rauðavatn area name');
      assert.equal(doc.getElementById('startPromptOutdoorRadiusRow').classList.contains('hidden'), true, 'Pre-Start radius slider must stay hidden outside Radius mode');
      doc.getElementById('btnStartPromptCancel').click();
      assert.ok(doc.getElementById('btnCviCallHome'), 'CVI Focus card must include Call Home button');
      doc.getElementById('btnCviCallHome').click();
      assert.equal(env.dev.getState().callHomeActive, true, 'btnCviCallHome must toggle Call Home');
      doc.getElementById('btnCviCallHome').click();
      assert.equal(env.dev.getState().callHomeActive, false);

      // 4. Reload persistence: normalized spawn distances + autoFlippedPathsOnly survive reload
      const savedMap = Object.fromEntries(env.storage._map.entries());
      const env2 = createGameEnv({ initialStorage: savedMap });
      try {
        assert.equal(env2.dev.getState().outdoorSpawnMinM, 25);
        assert.equal(env2.dev.getState().outdoorSpawnMaxM, 0);
        // 5. file: protocol Clean Update resets Hljóðleit keys without touching SW or crashing
        env2.window.location.protocol = 'file:';
        let reloadedFile = false;
        env2.window.location.reload = () => { reloadedFile = true; };
        env2.window.confirm = () => true;
        env2.storage.setItem('foreign_file_key', 'stay');
        env2.document.getElementById('btnCleanUpdate').click();
        await new Promise((r) => setTimeout(r, 25));
        assert.equal(env2.storage.getItem('soundseekers_prefs_v1'), null);
        assert.equal(env2.storage.getItem('foreign_file_key'), 'stay');
        assert.equal(reloadedFile, true);
      } finally { env2.cleanup(); }
    } finally { env.cleanup(); }
  });

  it('applies Explorer portal wording, Pre-Start current-setup phrasing, accessible active zone/route badges, radius spawn clamping note, and out-of-area preset announcement', async () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      doc.getElementById('homeLangSelect').value = 'en';
      doc.getElementById('homeLangSelect').dispatchEvent({ type: 'change', target: doc.getElementById('homeLangSelect') });
      doc.getElementById('btnWelcomeDone').click();

      // 1. Explorer tone on indoor Pre-Start card and portal-return Play buttons
      const toneSel = doc.getElementById('toneStyleSelect');
      toneSel.value = 'explorer';
      toneSel.dispatchEvent({ type: 'change', target: toneSel });
      doc.getElementById('btnStart').click();
      assert.ok((doc.getElementById('startPromptTitle').textContent || '').includes('Home Base'), 'Explorer indoor Pre-Start title must say Home Base');
      assert.ok(!(doc.getElementById('startPromptTitle').textContent || '').includes('Fairytale Portal'), 'Explorer indoor Pre-Start title must not say Fairytale Portal');
      assert.ok((doc.getElementById('btnStartPromptIndoorGo').textContent || '').includes('Home Base'), 'Explorer indoor Pre-Start CTA must say Home Base');
      doc.getElementById('btnStartPromptIndoorGo').click();
      await new Promise((r) => setTimeout(r, 20));
      // Catch a creature indoors with Portal ON -> check portal return button wording
      assert.equal(env.dev.getState().running, true);
      doc.getElementById('chkMovementChallenges').checked = false;
      doc.getElementById('chkMovementChallenges').dispatchEvent({ type: 'change', target: doc.getElementById('chkMovementChallenges') });
      // Walk away from Home Base first, then catch a creature so portal return escort activates
      env.dev.sensors.walkIndoorSteps(6);
      env.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.5, bearingRelDeg: 0 });
      env.dev.actions.interact();
      assert.ok((doc.getElementById('btnAnnounce').textContent || '').includes('Home Base'), `Explorer portal hint button should say Home Base, got: ${doc.getElementById('btnAnnounce').textContent}`);
      assert.ok((doc.getElementById('btnInteract').textContent || '').includes('Home Base'), `Explorer portal return button should say Home Base, got: ${doc.getElementById('btnInteract').textContent}`);
      assert.ok((doc.getElementById('portalBannerSub').textContent || '').includes('Home Base'), `Explorer portal banner should say Home Base, got: ${doc.getElementById('portalBannerSub').textContent}`);
      doc.getElementById('btnStart').click(); // pause

      // 2. Radius-mode spawn clamping readout updates live with spawn & radius sliders
      const modeSel = doc.getElementById('outdoorAreaModeSelect');
      modeSel.value = 'radius';
      modeSel.dispatchEvent({ type: 'change', target: modeSel });
      const radiusSlider = doc.getElementById('radiusSlider');
      radiusSlider.value = '20';
      radiusSlider.dispatchEvent({ type: 'input', target: radiusSlider });
      const maxSlider = doc.getElementById('spawnMaxInput');
      maxSlider.value = '40';
      maxSlider.dispatchEvent({ type: 'change', target: maxSlider });
      const clampInfo = doc.getElementById('lblSpawnDistInfo').textContent || '';
      assert.ok(clampInfo.includes('Capped at about 19 m inside your 20 m radius'), `Expected radius clamp note, got: ${clampInfo}`);
      radiusSlider.value = '60';
      radiusSlider.dispatchEvent({ type: 'input', target: radiusSlider });
      assert.equal((doc.getElementById('lblSpawnDistInfo').textContent || '').includes('Capped at about'), false, 'Clamp note must clear when radius covers spawn max');

      // 3. Outdoor Pre-Start says "Start current setup:" before first outdoor run, then "Same as last time:" after
      modeSel.value = 'area';
      modeSel.dispatchEvent({ type: 'change', target: modeSel });
      await env.dev.actions.enableGps();
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 6 });
      doc.getElementById('btnStart').click();
      assert.ok((doc.getElementById('btnStartPromptSame').textContent || '').startsWith('Start current setup:'), `Expected "Start current setup:" before first outdoor run, got: ${doc.getElementById('btnStartPromptSame').textContent}`);
      doc.getElementById('btnStartPromptSame').click(); // runs outdoor once -> sets hasPlayedOutdoorBefore
      doc.getElementById('btnStart').click(); // pause
      doc.getElementById('btnStart').click(); // re-open Pre-Start
      assert.ok((doc.getElementById('btnStartPromptSame').textContent || '').startsWith('Same as last time:'), `Expected "Same as last time:" after first outdoor run, got: ${doc.getElementById('btnStartPromptSame').textContent}`);
      doc.getElementById('btnStartPromptCancel').click();

      // 4. Out-of-area preset GPS lock announces fallback and resets to Current GPS
      const presetSel = doc.getElementById('osmPresetSelect');
      presetSel.value = 'raudavatn';
      presetSel.dispatchEvent({ type: 'change', target: presetSel });
      assert.equal(presetSel.value, 'raudavatn');
      await env.dev.actions.enableGps();
      env.dev.gps.emitFix({ lat: 64.1424, lon: -21.9422, accuracy: 6 }); // Tjörnin (~9 km away from Rauðavatn)
      assert.equal(presetSel.value, '', 'Out-of-area GPS lock must clear preset back to Current GPS');
      const logItems = (doc.getElementById('logBox').textContent || '');
      assert.ok(logItems.includes('outside the Rauðavatn area'), `Expected out-of-area log notice, got: ${logItems}`);

      // 5. Saved custom zones and linear routes use localized "(Active)" + aria-current="true" instead of raw "● "
      env.storage.setItem('soundseekers_custom_zones_v1', JSON.stringify([
        { id: 'z1', name: 'School Yard', corners: [{ lat: 64.14, lon: -21.94 }, { lat: 64.14, lon: -21.939 }, { lat: 64.141, lon: -21.939 }], home: { lat: 64.1403, lon: -21.9393 }, widthM: 50, heightM: 50, areaM2: 1250, homeMode: 'center' }
      ]));
      env.storage.setItem('soundseekers_linear_routes_v1', JSON.stringify([
        { id: 'r1', name: 'River Path', points: [{ lat: 64.14, lon: -21.94 }, { lat: 64.141, lon: -21.94 }], lengthM: 110, turnAngleDeg: 45 }
      ]));
      modeSel.value = 'custom';
      modeSel.dispatchEvent({ type: 'change', target: modeSel });
      const zoneLoadBtn = doc.getElementById('customZoneList').querySelector('button');
      assert.ok(zoneLoadBtn, 'Saved custom zone must render Load button');
      zoneLoadBtn.click();
      const zoneRow = doc.getElementById('customZoneList').children[0];
      assert.equal(zoneRow.getAttribute('aria-current'), 'true', 'Active custom zone row must set aria-current="true"');
      assert.ok((zoneRow.textContent || '').includes('(Active)'), `Active custom zone must include (Active), got: ${zoneRow.textContent}`);
      assert.equal((zoneRow.textContent || '').includes('●'), false, 'Active custom zone must not include raw bullet glyph');

      modeSel.value = 'linear';
      modeSel.dispatchEvent({ type: 'change', target: modeSel });
      const routeLoadBtn = doc.getElementById('linearRouteList').querySelector('button');
      assert.ok(routeLoadBtn, 'Saved linear route must render Load button');
      routeLoadBtn.click();
      const routeRow = doc.getElementById('linearRouteList').children[0];
      assert.equal(routeRow.getAttribute('aria-current'), 'true', 'Active linear route row must set aria-current="true"');
      assert.ok((routeRow.textContent || '').includes('(Active)'), `Active linear route must include (Active), got: ${routeRow.textContent}`);
      assert.equal((routeRow.textContent || '').includes('●'), false, 'Active linear route must not include raw bullet glyph');
    } finally { env.cleanup(); }
  });

  it('enforces v1.23.0 menu clarity, landmarks, modal isolation, spawn presets, collapsed 7-section Settings, separated updates/erase, and concise labels', async () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      doc.getElementById('homeLangSelect').value = 'en';
      doc.getElementById('homeLangSelect').dispatchEvent({ type: 'change', target: doc.getElementById('homeLangSelect') });
      doc.getElementById('btnWelcomeDone').click();

      // 1. Valid landmarks & Play heading
      const mainEl = doc.getElementById('mainContent');
      const headerEl = doc.getElementById('appHeader');
      const navEl = doc.getElementById('mainNav');
      assert.ok(mainEl && headerEl && navEl, 'App must expose header, nav, and main landmarks');
      assert.equal(mainEl.contains(headerEl), false, '<header> must sit outside <main> to retain banner landmark role');
      assert.equal(navEl.contains(doc.getElementById('mainTabList')), true, '<nav> must wrap tablist');
      assert.ok(doc.getElementById('playHeading'), 'Play card must expose an h2 heading for VoiceOver rotor');

      // 2. Redundant slider readout spans all have aria-hidden="true"
      for (const spanId of ['indoorRadiusVal', 'radiusVal', 'startPromptIndoorRadiusVal', 'startPromptOutdoorRadiusVal', 'indoorCatchVal', 'strideVal', 'jumpLureVal', 'safeSpotRadiusVal', 'volVal', 'spawnMinVal', 'spawnMaxVal']) {
        assert.equal(doc.getElementById(spanId).getAttribute('aria-hidden'), 'true', `#${spanId} must be aria-hidden="true"`);
      }

      // 3. Modal isolation on Quick Setup Drawer + bottom Done button
      doc.getElementById('btnQuickSettings').click();
      assert.equal(doc.getElementById('quickSettingsDrawer').getAttribute('role'), 'dialog');
      assert.equal(doc.getElementById('quickSettingsDrawer').getAttribute('aria-modal'), 'true');
      assert.equal(mainEl.getAttribute('aria-hidden'), 'true', 'Opening Quick Setup must isolate <main> from screen readers');
      assert.equal(headerEl.getAttribute('aria-hidden'), 'true', 'Opening Quick Setup must isolate <header> from screen readers');
      doc.getElementById('btnCloseQuickSettingsBottom').click();
      assert.equal(doc.getElementById('quickSettingsDrawer').classList.contains('hidden'), true, 'Bottom Done button must close Quick Setup');
      assert.equal(mainEl.getAttribute('aria-hidden'), null, 'Closing Quick Setup must restore <main>');

      // 4. Modal isolation on Pre-Start Card + Customize marks sessionConfigured so Start launches immediately afterward
      await env.dev.actions.enableGps();
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 6 });
      doc.getElementById('btnStart').click();
      assert.equal(doc.getElementById('startPromptCard').getAttribute('role'), 'dialog');
      assert.equal(doc.getElementById('mainPlayCard').getAttribute('aria-hidden'), 'true', 'Open Pre-Start must isolate Play card');
      doc.getElementById('btnStartPromptCustomize').click();
      assert.equal(doc.getElementById('quickSettingsDrawer').classList.contains('hidden'), false);
      // Spawn distance presets & Exact distance checkbox
      const spPreset = doc.getElementById('spawnPresetSelect');
      spPreset.value = 'short';
      spPreset.dispatchEvent({ type: 'change', target: spPreset });
      assert.equal(env.dev.getState().outdoorSpawnMinM, 10);
      assert.equal(env.dev.getState().outdoorSpawnMaxM, 20);
      spPreset.value = 'long';
      spPreset.dispatchEvent({ type: 'change', target: spPreset });
      assert.equal(env.dev.getState().outdoorSpawnMinM, 25);
      assert.equal(env.dev.getState().outdoorSpawnMaxM, 50);
      const chkExact = doc.getElementById('chkSpawnExact');
      chkExact.checked = true;
      chkExact.dispatchEvent({ type: 'change', target: chkExact });
      assert.equal(env.dev.getState().outdoorSpawnMaxM, 0, 'Checking Exact distance must set outdoorSpawnMaxM to 0');
      assert.equal(spPreset.value, 'custom');
      chkExact.checked = false;
      chkExact.dispatchEvent({ type: 'change', target: chkExact });
      assert.equal(env.dev.getState().outdoorSpawnMaxM, 35);

      // Selecting Rauðavatn announces auto-switch out of Radius mode
      const modeSel = doc.getElementById('outdoorAreaModeSelect');
      modeSel.value = 'radius';
      modeSel.dispatchEvent({ type: 'change', target: modeSel });
      const presetSel = doc.getElementById('osmPresetSelect');
      presetSel.value = 'raudavatn';
      presetSel.dispatchEvent({ type: 'change', target: presetSel });
      assert.equal(env.dev.getState().outdoorAreaMode, 'area');
      assert.ok((env.dev.audio.inspect().lastSpokenText || '').includes('switched to Parks & footpaths'), `Expected spoken auto-switch notice, got: ${env.dev.audio.inspect().lastSpokenText}`);

      doc.getElementById('btnCloseQuickSettingsBottom').click();
      // Start now launches immediately without bouncing back to Pre-Start
      doc.getElementById('btnStart').click();
      assert.equal(env.dev.getState().startPromptOpen, false, 'Start after customizing Quick Setup must not re-open Pre-Start');
      assert.equal(env.dev.getState().running, true);
      doc.getElementById('btnStart').click(); // pause

      // 5. Settings: 7 collapsed top-level sections, separated safe Updates vs destructive Erase, hidden visual sub-toggles in Simple mode, Open Indoor Setup shortcut
      doc.getElementById('tabSettings').click();
      assert.equal(doc.getElementById('visualSubTogglesWrap').classList.contains('hidden'), true, 'Visual sub-toggles must stay hidden in Simple display mode');
      const dispSel = doc.getElementById('displayModeSelect');
      dispSel.value = 'visual';
      dispSel.dispatchEvent({ type: 'change', target: dispSel });
      assert.equal(doc.getElementById('visualSubTogglesWrap').classList.contains('hidden'), false, 'Visual sub-toggles must appear in Visual display mode');
      assert.equal(doc.getElementById('secUpdates').contains(doc.getElementById('btnCheckUpdate')), true, 'Safe Check for Update must live in App & Updates');
      assert.equal(doc.getElementById('secUpdates').contains(doc.getElementById('btnCleanUpdate')), false, 'Destructive erase must NOT live beside safe Check for Update');
      assert.equal(doc.getElementById('secAdvanced').contains(doc.getElementById('btnCleanUpdate')), true, 'Destructive erase must live in Advanced section');
      assert.ok((doc.getElementById('btnCleanUpdate').textContent || '').startsWith('Erase all saved data'), 'Destructive erase button must lead with honest consequence');

      // Concise checkbox labels linked with aria-describedby hints
      for (const [chkId, lblId, hintId] of [
        ['chkSrMode', 'lblSrMode', 'hintSrMode'],
        ['chkCalmMode', 'lblCalmMode', 'hintCalmMode'],
        ['chkHomePortal', 'lblHomePortal', 'hintHomePortal'],
        ['chkCviFocus', 'lblCviFocus', 'hintCviFocus'],
        ['chkRiddlesEnabled', 'lblRiddlesEnabled', 'hintRiddlesEnabled'],
        ['chkMovementChallenges', 'lblMovementChallenges', 'hintMovementChallenges']
      ]) {
        assert.equal(doc.getElementById(chkId).getAttribute('aria-describedby'), hintId);
        const words = (doc.getElementById(lblId).textContent || '').trim().split(/\s+/).length;
        assert.ok(words <= 6, `Checkbox label #${lblId} should stay concise (<=6 words), got ${words} words`);
      }

      // Open Indoor Setup shortcut from Settings opens Indoor Quick Setup WITHOUT destroying active GPS mode
      doc.getElementById('btnOpenIndoorQuick').click();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(env.dev.getState().mode, 'gps', 'Opening Indoor setup shortcut must NOT silently switch active GPS mode');
      assert.equal(doc.getElementById('quickSettingsDrawer').classList.contains('hidden'), false);
      assert.equal(doc.getElementById('quickIndoorPane').classList.contains('hidden'), false);
    } finally { env.cleanup(); }
  });

  it('Pre-flight regression: btnCheckUpdate catches fast skipWaiting swap and finishIndoorRoomMapping isolates background behind Pre-Start', async () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      doc.getElementById('homeLangSelect').value = 'en';
      doc.getElementById('homeLangSelect').dispatchEvent({ type: 'change', target: doc.getElementById('homeLangSelect') });
      doc.getElementById('btnWelcomeDone').click();

      // 1. Fast Service Worker skipWaiting + clients.claim swap during reg.update() must reload (not falsely report up-to-date)
      let reloadedCount = 0;
      const oldWorker = { state: 'activated', id: 'v1' };
      const newWorker = { state: 'activated', id: 'v2' };
      const swListeners = {};
      const mockReg = {
        active: oldWorker,
        waiting: null,
        installing: null,
        update: async () => {
          mockReg.active = newWorker;
          const handlers = (swListeners.controllerchange || []).slice();
          handlers.forEach((fn) => fn());
        }
      };
      env.window.navigator.onLine = true;
      env.window.navigator.serviceWorker = {
        getRegistration: async () => mockReg,
        addEventListener: (ev, fn) => {
          swListeners[ev] = swListeners[ev] || [];
          swListeners[ev].push(fn);
        },
        removeEventListener: (ev, fn) => {
          if (swListeners[ev]) swListeners[ev] = swListeners[ev].filter((f) => f !== fn);
        }
      };
      env.window.location.reload = () => { reloadedCount++; };

      doc.getElementById('btnCheckUpdate').click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(reloadedCount, 1, 'Fast SW activation during reg.update() must trigger reload');
      assert.ok((doc.getElementById('updateStatusText').textContent || '').includes('New version found'), 'Live update status must announce found update');

      // When already up-to-date (no worker change, no waiting/installing), announces latest via live #updateStatusText even when Screen Reader Only is unchecked
      mockReg.update = async () => {};
      doc.getElementById('btnCheckUpdate').click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(reloadedCount, 1, 'Up-to-date check must not reload');
      assert.equal(doc.getElementById('updateStatusText').getAttribute('role'), 'status');
      assert.equal(doc.getElementById('updateStatusText').getAttribute('aria-live'), 'polite');
      assert.ok((doc.getElementById('updateStatusText').textContent || '').includes('latest version'), 'Live update status must announce up-to-date result');

      // 2. Finishing Indoor Room Mapping opens Pre-Start AND isolates background shell/cards via inert + aria-hidden
      doc.getElementById('btnQuickMapRoom').click();
      await new Promise((r) => setTimeout(r, 15));
      env.dev.sensors.walkIndoorSteps(8, { vertAmp: 2.4, intervalMs: 500 });
      doc.getElementById('btnRoomCorner2').click();
      env.dev.sensors.walkIndoorSteps(6, { vertAmp: 2.4, intervalMs: 500 });
      doc.getElementById('btnRoomFinish').click();
      assert.equal(env.dev.getState().startPromptOpen, true);
      assert.equal(doc.getElementById('appHeader').getAttribute('aria-hidden'), 'true', 'Header must be isolated behind Pre-Start after room mapping');
      assert.equal(doc.getElementById('mainPlayCard').getAttribute('aria-hidden'), 'true', 'Play card must be isolated behind Pre-Start after room mapping');
      assert.equal(doc.getElementById('startPromptCard').getAttribute('aria-hidden'), null, 'Pre-Start dialog itself must stay exposed');
      doc.getElementById('btnStartPromptCancel').click();
      assert.equal(doc.getElementById('appHeader').getAttribute('aria-hidden'), null, 'Closing Pre-Start must restore background');
    } finally { env.cleanup(); }
  });

  it('v1.23.5 whole-repo audit regressions: sparse OSM safety, GPS recording guard, CVI focus/portal, motion menu guard, tutorial mode switch, modal isolation, age profile, and SW resilience', async () => {
    // 1. Sparse suburban OSM Radius fallback stays inside playBound and avoids roads/hazards
    const Geo = require('../engine/spatial-geometry.js');
    const AudioWorld = require('../engine/audio-world.js');
    const sparseOsm = {
      active: true,
      mode: 'parks_paths',
      // Distant footpath 120m away + distant park 150m away + real road 8m east
      paths: [[{ x: 120, y: 0 }, { x: 120, y: 80 }]],
      parks: [[{ x: 140, y: -10 }, { x: 180, y: -10 }, { x: 180, y: 40 }, { x: 140, y: 40 }]],
      streetLines: [[{ x: 8, y: -50 }, { x: 8, y: 50 }]],
      majorStreetLines: [],
      hazards: [],
      barrierLines: [],
      stairPaths: []
    };
    const isPtSafe = (x, y, fs = true, reqPark = true) => Geo.evaluateOsmPointSafety(x, y, {
      osm: sparseOsm,
      useOsm: true,
      forSpawn: fs,
      refPt: { x: 0, y: 0 },
      requireParkOrPath: reqPark
    });
    for (let trial = 0; trial < 12; trial++) {
      let s = 100 + trial * 17;
      const rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
      const pt = AudioWorld.pickOutdoorPosition({ x: 0, y: 0 }, [], {
        rand,
        isPointSafe: isPtSafe,
        isPointHazardSafe: (x, y, fs = true) => isPtSafe(x, y, fs, false),
        outdoorAreaMode: 'radius',
        playRadiusM: 35,
        homeCenter: { x: 0, y: 0 },
        captureRadiusM: 4.2,
        spawnRange: { minM: 15, maxM: 30, exact: false },
        osm: sparseOsm
      });
      assert.ok(Math.hypot(pt.x, pt.y) <= 35, `Sparse OSM radius spawn must stay within 35m playBound, got ${Math.hypot(pt.x, pt.y).toFixed(1)}m`);
      assert.equal(isPtSafe(pt.x, pt.y, true, false), true, 'Sparse OSM fallback must still avoid streets and never cross road at x=8');
    }

    // 2. GPS recording guard (no Klambratún before GPS lock + cancel on start), CVI focus & indoor portal delivery, motion menu guard, mid-tutorial switch, modal isolation, age profiles & emoji-free #movementTitle
    const env = createGameEnv();
    try {
      const doc = env.document;
      doc.getElementById('homeLangSelect').value = 'en';
      doc.getElementById('homeLangSelect').dispatchEvent({ type: 'change', target: doc.getElementById('homeLangSelect') });
      doc.getElementById('btnWelcomeDone').click();

      // Age profile previewing Under-6 then choosing Adult must restore 15–30m outdoor spawn range
      doc.getElementById('ageProfileSelect').value = 'under6';
      doc.getElementById('ageProfileSelect').dispatchEvent({ type: 'change', target: doc.getElementById('ageProfileSelect') });
      assert.equal(env.dev.getState().outdoorSpawnMinM, 8);
      assert.equal(env.dev.getState().outdoorSpawnMaxM, 15);
      doc.getElementById('ageProfileSelect').value = 'adult';
      doc.getElementById('ageProfileSelect').dispatchEvent({ type: 'change', target: doc.getElementById('ageProfileSelect') });
      assert.equal(env.dev.getState().outdoorSpawnMinM, 15, 'Switching from Under-6 to Adult must restore 15m min spawn');
      assert.equal(env.dev.getState().outdoorSpawnMaxM, 30, 'Switching from Under-6 to Adult must restore 30m max spawn');

      // Outdoor Custom Zone must refuse corner marking before first GPS lock
      env.dev.permissions.set({ geolocation: 'granted' });
      await env.dev.actions.enableGps();
      doc.getElementById('btnZoneStart').click();
      doc.getElementById('btnZoneMarkCorner').click();
      assert.equal(env.dev.getState().customZone.draftCount, 0, 'Must not record fake Klambratún corner before GPS lock');
      // Starting play must cancel active Custom Zone recording cleanly
      env.dev.actions.start();
      assert.equal(env.dev.getState().customZone.phase, 'idle', 'Starting play must cancel unfinished Custom Zone recording');
      env.dev.actions.pause();

      // Indoor CVI focus handoff, portal delivery with drift, movement title emoji stripping, and motion menu guard
      await env.dev.actions.enableIndoor(true);
      const chkCvi = doc.getElementById('chkCviFocus');
      chkCvi.checked = true;
      chkCvi.dispatchEvent({ type: 'change', target: chkCvi });
      assert.equal(doc.getElementById('cviFocusCard').classList.contains('hidden'), false);
      assert.equal(doc.getElementById('mainPlayCard').classList.contains('hidden'), true);

      // Opening Movement Challenge isolates #cviFocusCard and strips both trailing icons from #movementTitle
      const mvStarted = env.dev.actions.startMovementChallenge();
      assert.equal(mvStarted, true);
      assert.equal(doc.getElementById('cviFocusCard').getAttribute('aria-hidden'), 'true', 'Background must be isolated behind Movement Challenge');
      const mvTitleText = env.computeAccessibleName(doc.getElementById('movementTitle'));
      assert.equal(/[\u{1F300}-\u{1FAFF}]/u.test(mvTitleText), false, `Movement title must not leak emojis into accessible name: "${mvTitleText}"`);
      doc.getElementById('btnMovementSkip').click();
      assert.equal(doc.getElementById('cviFocusCard').getAttribute('aria-hidden'), null, 'Closing Movement Challenge must restore background');

      // Device motion while Quick Setup is open must NOT advance indoor steps
      const posBeforeMenu = { x: env.dev.getState().player.x, y: env.dev.getState().player.y };
      doc.getElementById('btnQuickSettings').click();
      env.dev.sensors.walkIndoorSteps(5, { vertAmp: 2.5, intervalMs: 500 });
      assert.equal(env.dev.getState().player.x, posBeforeMenu.x, 'Indoor steps must not advance while Quick Setup is open');
      assert.equal(env.dev.getState().player.y, posBeforeMenu.y, 'Indoor steps must not advance while Quick Setup is open');
      doc.getElementById('btnCloseQuickSettings').click();

      // Switching Indoor -> Outdoor mid-tutorial cleanly exits tutorial instead of deadlocking
      doc.getElementById('btnTutorial').click();
      assert.equal(env.dev.getState().tutorialStep, 1);
      await env.dev.actions.enableGps();
      assert.equal(env.dev.getState().tutorialStep, 0, 'Switching mode mid-tutorial must cleanly exit tutorial');

      // Storage safeSet evicts soundseekers_osm_cache_v1 on QuotaExceededError
      const StorageMod = require('../game/storage.js');
      let evictedOsm = false;
      const quotaStore = {
        _data: { soundseekers_osm_cache_v1: '{"big":1}' },
        getItem(k) { return Object.prototype.hasOwnProperty.call(this._data, k) ? this._data[k] : null; },
        removeItem(k) { if (k === 'soundseekers_osm_cache_v1') evictedOsm = true; delete this._data[k]; },
        setItem(k, v) {
          if (!evictedOsm) throw new Error('QuotaExceededError');
          this._data[k] = String(v);
        }
      };
      const stApi = StorageMod.createStorage(quotaStore);
      assert.equal(stApi.savePrefsRaw({ lang: 'en' }), true, 'safeSet must retry after evicting OSM cache on quota overflow');
      assert.equal(evictedOsm, true);

      // FAQ Q16 across is/en/da must point to safe Check for Update (never removed General Settings)
      const { HELP_CONTENT } = require('../game/i18n.js');
      for (const lang of ['is', 'en', 'da']) {
        const allFaq = HELP_CONTENT[lang].faq.map((pair) => pair.join(' ')).join('\n');
        assert.equal(allFaq.includes('General Settings'), false, `FAQ (${lang}) must not reference removed General Settings`);
        assert.equal(allFaq.includes('Almennar stillingar'), false, `FAQ (${lang}) must not reference removed Almennar stillingar`);
        assert.equal(allFaq.includes('Generelle indstillinger'), false, `FAQ (${lang}) must not reference removed Generelle indstillinger`);
      }
    } finally { env.cleanup(); }
  });

  it('v1.23.6 audit regressions: non-blocking level-up banner, Welcome age re-tap preservation, paths_only radius cap, and ghost tutorial cricket cleanup', async () => {
    // 1. paths_only in Radius mode (35m) must NOT escape outside playBound when only path is 120m away
    const Geo = require('../engine/spatial-geometry.js');
    const AudioWorld = require('../engine/audio-world.js');
    const farPathOsm = {
      active: true,
      mode: 'paths_only',
      isOfflinePack: false,
      paths: [[{ x: 120, y: -40 }, { x: 120, y: 40 }]],
      parks: [],
      streetLines: [],
      majorStreetLines: [],
      hazards: [],
      barrierLines: [],
      stairPaths: []
    };
    const isSafe = (x, y, fs = true, reqPark = true) => Geo.evaluateOsmPointSafety(x, y, {
      osm: farPathOsm, useOsm: true, forSpawn: fs, refPt: { x: 0, y: 0 }, requireParkOrPath: reqPark
    });
    const pt = AudioWorld.pickOutdoorPosition({ x: 0, y: 0 }, [], {
      rand: () => 0.4,
      isPointSafe: isSafe,
      isPointHazardSafe: (x, y, fs = true) => isSafe(x, y, fs, false),
      outdoorAreaMode: 'radius',
      playRadiusM: 35,
      homeCenter: { x: 0, y: 0 },
      captureRadiusM: 4.2,
      spawnRange: { minM: 15, maxM: 30, exact: false },
      osm: farPathOsm
    });
    // WP3 Section 5: paths_only restriction is binding — when no footpath exists inside the 35m radius, return null rather than spawning off-path.
    assert.equal(pt, null, 'paths_only Radius must return null instead of falling back off-path when nearest path is 85m away');

    // 2. Welcome age re-tap must preserve custom spawn distance and stride; mid-tutorial GPS switch clears ghost cricket; level-up banner stays non-blocking during active play
    const env = createGameEnv();
    try {
      const doc = env.document;
      doc.getElementById('btnWelcomeAgeAdult').click();
      doc.getElementById('btnWelcomeDone').click();

      // Customize spawn preset to Long (25-50m) and stride to 0.72m
      const spSel = doc.getElementById('spawnPresetSelect');
      spSel.value = 'long';
      spSel.dispatchEvent({ type: 'change', target: spSel });
      const strideEl = doc.getElementById('strideSlider');
      strideEl.value = '0.72';
      strideEl.dispatchEvent({ type: 'input', target: strideEl });
      strideEl.dispatchEvent({ type: 'change', target: strideEl });
      assert.equal(env.dev.getState().outdoorSpawnMinM, 25);
      assert.equal(env.dev.getState().outdoorSpawnMaxM, 50);

      // Reopen Welcome and re-tap Adult (already active) -> must NOT wipe custom 25-50m or 0.72m stride
      doc.getElementById('btnReopenWelcome').click();
      doc.getElementById('btnWelcomeAgeAdult').click();
      doc.getElementById('btnWelcomeDone').click();
      assert.equal(env.dev.getState().outdoorSpawnMinM, 25, 'Re-tapping already-active Adult must preserve custom min spawn');
      assert.equal(env.dev.getState().outdoorSpawnMaxM, 50, 'Re-tapping already-active Adult must preserve custom max spawn');
      assert.ok(Math.abs(env.dev.getState().strideM - 0.72) < 1e-6, 'Re-tapping already-active Adult must preserve calibrated stride');

      // Mid-tutorial switch to Outdoor GPS must clear the ghost tutorial cricket immediately
      env.dev.permissions.set({ geolocation: 'granted' });
      doc.getElementById('btnTutorial').click();
      assert.equal(env.dev.getState().tutorialStep, 1);
      assert.equal(env.dev.getState().targets.length, 1);
      await env.dev.actions.enableGps();
      assert.equal(env.dev.getState().tutorialStep, 0);
      assert.equal(env.dev.getState().targets.length, 0, 'Switching to GPS mid-tutorial must clear ghost tutorial cricket until GPS locks');

      // Mid-play level-up banner must NOT mark mainPlayCard inert/aria-hidden while game is running
      await env.dev.actions.enableIndoor(true);
      const stBefore = env.dev.getState();
      assert.equal(stBefore.running, true);
      doc.getElementById('victoryCard').classList.remove('hidden');
      // Force level-up state via catches or check syncModalIsolation when victoryCard is shown during running
      env.dev.advanceTime(100);
      assert.equal(doc.getElementById('mainPlayCard').getAttribute('aria-hidden'), null, 'mainPlayCard must remain accessible during active play');
    } finally { env.cleanup(); }
  });

  it('one-tap error reporter scrubs coordinates, sends online, queues offline, and retries queued report', async () => {
    const sentPayloads = [];
    const env = createGameEnv({
      fetch: async (url, opts) => {
        if (String(url).includes('/report')) {
          sentPayloads.push(JSON.parse(opts.body));
          return {
            ok: true,
            status: 201,
            json: async () => ({ ok: true, id: 'rpt-test-123' })
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      }
    });
    try {
      const doc = env.document;
      const noteEl = doc.getElementById('bugReportNoteInput');
      const sendBtn = doc.getElementById('btnSendReport');
      const statusEl = doc.getElementById('reportStatusText');
      assert.ok(noteEl && sendBtn && statusEl, 'Error report UI elements must exist');

      // 1. Online send transmits strict structured category (never raw coordinates or unrestricted free text) and clears input
      noteEl.value = 'Audio dropped near 64.1466, -21.9426';
      sendBtn.click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(sentPayloads.length, 1, 'Should POST report to Worker endpoint');
      assert.ok(!sentPayloads[0].note.includes('64.1466'), 'Coordinates must never appear in outgoing report');
      assert.equal(sentPayloads[0].note, 'category:sound', 'Outgoing report must use strict structured category instead of unrestricted free text');
      assert.equal(noteEl.value, '', 'Note input must clear after successful send');
      assert.ok(statusEl.textContent.includes('rpt-test-123'), 'Status readout must include report reference ID');

      // 2. Offline send queues safe structured report in localStorage, keeps free-text note strictly local, and updates Beta banner label
      env.window.navigator.onLine = false;
      noteEl.value = 'Offline audio glitch';
      sendBtn.click();
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(sentPayloads.length, 1, 'Must not attempt network send while offline');
      const queued = env.window.localStorage.getItem('soundseekers_pending_report_v1');
      assert.ok(queued && queued.includes('category:sound') && !queued.includes('Offline audio glitch'), 'Offline queue must store only allowlisted structured category');
      const localNotes = env.window.localStorage.getItem('soundseekers_local_notes_v1');
      assert.ok(localNotes && localNotes.includes('Offline audio glitch'), 'Unrestricted note must be retained strictly locally');
      const betaSum = doc.getElementById('betaBannerSummary');
      assert.ok(betaSum && /1\s+(ósend|unsent|usendt)/i.test(betaSum.textContent), 'Beta banner summary must indicate 1 queued report');

      // 3. Back online: firing window online event auto-flushes queued offline report
      env.window.navigator.onLine = true;
      env.window.dispatchEvent({ type: 'online' });
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(sentPayloads.length, 2, 'Queued offline report must auto-flush on online event');
      assert.equal(sentPayloads[1].note, 'category:sound');
      assert.equal(env.window.localStorage.getItem('soundseekers_pending_report_v1'), null, 'Pending queue must clear after auto-flush');
      assert.ok(betaSum && !/1\s+(ósend|unsent|usendt)/i.test(betaSum.textContent), 'Beta banner summary must clear pending badge after auto-flush');

      // 4. Homepage collapsible Beta banner sends reports and hides during active play
      const betaWrap = doc.getElementById('betaBannerWrap');
      const betaNote = doc.getElementById('betaReportNoteInput');
      const betaBtn = doc.getElementById('btnBetaSendReport');
      const betaStatus = doc.getElementById('betaReportStatusText');
      assert.ok(betaWrap && betaNote && betaBtn && betaStatus, 'Homepage Beta banner elements must exist');
      assert.equal(betaWrap.classList.contains('hidden'), false, 'Beta banner should be visible when not actively playing');
      betaNote.value = 'Homepage beta report';
      betaBtn.click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(sentPayloads.length, 3, 'Homepage Beta banner must submit via shared reporter');
      assert.equal(sentPayloads[2].note, 'category:other');
      assert.equal(betaNote.value, '', 'Homepage Beta note input must clear after send');
      assert.ok(betaStatus.textContent.includes('rpt-test-123'), 'Homepage Beta status must include reference ID');

      // Starting active play hides the Beta banner; pausing brings it back
      await env.dev.actions.enableIndoor(true);
      assert.equal(env.dev.getState().running, true);
      assert.equal(betaWrap.classList.contains('hidden'), true, 'Beta banner must hide during active play');
      env.dev.actions.pause();
      assert.equal(betaWrap.classList.contains('hidden'), false, 'Beta banner must reappear when paused');
    } finally { env.cleanup(); }
  });

  it('embeds all 48 offline Piper tutorial voice clips across is/en/da in audio_bundle.json', () => {
    const bundle = loadAudioBundle();
    const tutKeys = [
      'tut_s1_indoor', 'tut_s1_outdoor', 'tut_s1_phone',
      'tut_s2', 'tut_s2_outdoor',
      'tut_s3_indoor', 'tut_s3_outdoor', 'tut_s3_phone',
      'tut_s4', 'tut_s4_outdoor', 'tut_s4_noriddle',
      'tut_s5_portal', 'tut_s5_portal_home',
      'tut_done_indoor', 'tut_done_outdoor', 'tut_done_phone',
      'start_round', 'resume_round', 'paused_hint',
      'gps_wait', 'gps_denied', 'motion_denied',
      'all_found', 'report_sent', 'report_offline'
    ];
    for (const lang of ['is', 'en', 'da']) {
      for (const k of tutKeys) {
        const id = `${lang}|sys|${k}`;
        assert.ok(bundle.tts[id] && bundle.tts[id].length > 500, `Missing offline tutorial clip ${id}`);
      }
    }
  });

  it('v1.23.13 field-test fixes: steeper outdoor volume, 60Hz smooth turn puzzles, riddles-off persistence, area-mode hop, and rich diagnostics', async () => {
    const sent = [];
    const env = createGameEnv({
      fetch: async (url, opts) => {
        if (String(url).includes('/report')) {
          sent.push(JSON.parse(opts.body));
          return { ok: true, status: 201, json: async () => ({ ok: true, id: 'rpt-rich-1' }) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      }
    });
    try {
      const doc = env.document;
      // 1. Steeper outdoor volume curve: 60m must be clearly quieter than 15m (and <= 0.045)
      const out5 = env.dev.audio.computeDistanceCues(5, 35, false).atten;
      const out15 = env.dev.audio.computeDistanceCues(15, 35, false).atten;
      const out60 = env.dev.audio.computeDistanceCues(60, 35, false).atten;
      assert.ok(out5 > out15 * 2.5, `Expected 5m (${out5}) >> 15m (${out15})`);
      assert.ok(out60 < out15 * 0.4 && out60 >= 0.03, `Expected 60m (${out60}) much quieter than 15m (${out15}) while >= 0.03`);

      // 2. Explicit riddles OFF stays OFF even when re-selecting age6to12
      const chkRid = doc.getElementById('chkRiddlesEnabled');
      chkRid.checked = false;
      chkRid.dispatchEvent({ type: 'change', target: chkRid });
      const ageSel = doc.getElementById('ageProfileSelect');
      ageSel.value = 'age6to12';
      ageSel.dispatchEvent({ type: 'change', target: ageSel });
      assert.equal(chkRid.checked, false, 'Re-selecting age6to12 must preserve explicit riddles OFF');

      // 3. Outdoor area mode: 60 Hz smooth compass turns (0.6 deg/tick) must complete turn_right movement puzzle
      env.dev.permissions.set({ geolocation: 'granted', motion: 'granted', orientation: 'granted' });
      const areaSel = doc.getElementById('outdoorAreaModeSelect');
      areaSel.value = 'area';
      areaSel.dispatchEvent({ type: 'change', target: areaSel });
      await env.dev.actions.enableGps();
      env.dev.gps.emitLocalMeters({ x: 0, y: 0, accuracy: 4 });
      env.dev.actions.start();
      env.dev.spawnEncounter({ creatureId: 'cricket', distM: 2.0, bearingRelDeg: 0 });
      // Trigger a turn_right movement challenge via dev helper and verify smooth 0.6deg turns
      env.dev.actions.startMovementChallenge('mv_e_r1');
      assert.ok(env.dev.getState().activeMovement, 'Movement challenge must be active');
      for (let step = 1; step <= 130; step++) {
        // Simulate 60 Hz iPhone compass turning smoothly by 0.6 deg per frame (total 78 deg)
        env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: (step * 0.6) % 360 });
        env.dev.advanceTime(16);
      }
      assert.equal(env.dev.getState().activeMovement, null, 'Smooth 60 Hz turns must accumulate and complete outdoor movement puzzle');

      // 4. Outdoor area mode: walking 65m away from creature for >4s relocates it closer
      env.dev.spawnEncounter({ creatureId: 'owl', distM: 65, bearingRelDeg: 180 });
      for (let i = 0; i < 25; i++) env.dev.advanceTime(250);
      const owls = env.dev.getState().targets.filter((t) => !t.found && t.id === 'owl');
      assert.ok(owls.length > 0);
      const p = env.dev.getState().player;
      const newDist = Math.hypot(owls[0].x - p.x, owls[0].y - p.y);
      assert.ok(newDist < 45, `Stranded 65m creature in area mode must relocate closer, got ${newDist.toFixed(1)}m`);

      // 5. Structured safe-v2 diagnostics payload transmits allowlisted technical metadata without raw map/location text
      doc.getElementById('btnSendReport').click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(sent.length, 1);
      const diagObj = JSON.parse(sent[0].diagnostics);
      assert.equal(diagObj.schema, 'safe-v2', 'Diagnostics must use strict safe-v2 allowlist schema');
      assert.ok(diagObj.mode && diagObj.lang && diagObj.perms, 'Diagnostics must include mode, lang, and permissions');
      assert.ok('gpsAccuracyBucket' in diagObj && 'catchesTotal' in diagObj && 'level' in diagObj, 'Diagnostics must include coarse GPS bucket and counters');
      assert.ok(typeof diagObj.eventCounts === 'object', 'Diagnostics must include approved event category counts');
    } finally { env.cleanup(); }
  });
});

describe('21. v1.24.0 Independent Review Remediation (Privacy, GPS, Boundaries, Accessibility & Sensors)', () => {
  it('enforces zero live-GPS network transmission, relative-meter share links, comma/DMS scrubbing, and multi-report offline queue', async () => {
    const fetchUrls = [];
    const sentPayloads = [];
    const env = createGameEnv({
      fetch: async (url, opts) => {
        const u = String(url || '');
        fetchUrls.push(u);
        if (u.includes('/report')) {
          sentPayloads.push(JSON.parse(opts.body));
          return { ok: true, status: 201, json: async () => ({ ok: true, id: `rpt-${sentPayloads.length}` }) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      }
    });
    try {
      const doc = env.document;
      env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });
      await env.dev.gps.start();
      env.dev.gps.emitFix({ lat: 64.146612, lon: -21.942634, accuracy: 5 });
      await new Promise((r) => setTimeout(r, 25));

      const leakedUrls = fetchUrls.filter((u) => u.includes('overpass') || u.includes('openstreetmap') || u.includes('64.14'));
      assert.equal(leakedUrls.length, 0, `Live GPS coordinates must never be transmitted to Overpass/OSM, got: ${leakedUrls.join(', ')}`);

      // Multi-report offline queue + comma/semicolon/DMS coordinate scrubbing
      env.navigator.onLine = false;
      const noteEl = doc.getElementById('bugReportNoteInput');
      noteEl.value = 'Stuck near 64,1466; -21,9426 and 64°08\'47"N';
      doc.getElementById('btnSendReport').click();
      await new Promise((r) => setTimeout(r, 15));
      noteEl.value = 'Second offline issue latitude: 64.1500';
      doc.getElementById('btnSendReport').click();
      await new Promise((r) => setTimeout(r, 15));

      const queuedRaw = env.storage.getItem('soundseekers_pending_report_v1');
      const queued = JSON.parse(queuedRaw);
      assert.equal(Array.isArray(queued), true);
      assert.equal(queued.length, 2, 'Two offline reports must both be preserved in queue');
      assert.ok(!queued[0].note.includes('64,1466'), 'Decimal-comma coordinates must be scrubbed');
      assert.ok(!queued[0].note.includes('64°08'), 'DMS coordinates must be scrubbed');
      assert.ok(!queued[1].note.includes('64.1500'), 'Labeled latitude must be scrubbed');

      // Reconnecting flushes both reports without overwriting
      env.navigator.onLine = true;
      env.window.dispatchEvent({ type: 'online' });
      await new Promise((r) => setTimeout(r, 35));
      assert.equal(sentPayloads.length, 2, 'Online reconnect must flush both queued reports');
    } finally { env.cleanup(); }
  });

  it('preserves outdoor north on calibration, rejects 900m origin & standing-still spikes, keeps Home Base on level-up, and aligns Call Home Hint', async () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      env.dev.permissions.set({ geolocation: 'granted', orientation: 'granted', motion: 'granted' });

      // Indoor creature before switching to GPS must be cleared so it cannot be caught before GPS lock
      env.dev.actions.start();
      env.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.5, bearingRelDeg: 0 });
      await env.dev.gps.start();
      assert.equal(env.dev.getState().targets.length, 0, 'Switching to GPS must clear old indoor targets');

      // Initial 900m GPS fix must be rejected and NOT set origin
      env.dev.gps.emitFix({ lat: 64.1466, lon: -21.9426, accuracy: 900 });
      assert.equal(env.dev.getState().gpsOrigin, null, '900m accuracy initial fix must not establish playable GPS origin');

      // Valid GPS lock
      env.dev.gps.emitFix({ lat: 64.1466, lon: -21.9426, accuracy: 5 });
      assert.ok(env.dev.getState().gpsOrigin, 'Valid 5m GPS fix must establish playable GPS origin');

      // Standing still for 17 readings must NOT expire spike protection (100m jump rejected)
      for (let i = 0; i < 17; i++) {
        env.dev.advanceTime(1200);
        env.dev.gps.emitFix({ lat: 64.1466, lon: -21.9426, accuracy: 6 });
      }
      env.dev.advanceTime(1200);
      env.dev.gps.emitFix({ lat: 64.1475, lon: -21.9426, accuracy: 18 }); // ~100m spike
      const pAfterSpike = env.dev.getState().player;
      assert.ok(Math.hypot(pAfterSpike.x, pAfterSpike.y) < 5, `Standing-still 100m spike must be rejected, player moved to (${pAfterSpike.x.toFixed(1)}, ${pAfterSpike.y.toFixed(1)})`);

      // Outdoor Calibrate Forward must preserve geographic north (facing east -> heading converges to ~90, never resets to 0)
      for (let i = 0; i < 12; i++) env.dev.sensors.setCompass(90);
      doc.getElementById('btnCalibrateHeading').click();
      for (let i = 0; i < 12; i++) env.dev.sensors.setCompass(90);
      assert.ok(Math.abs(env.dev.getState().player.heading - 90) < 5, `Outdoor calibration must preserve geographic north, got heading ${env.dev.getState().player.heading}`);

      // Call Home overrides touchscreen Hint so Hint points Home (behind player) instead of creature ahead
      env.dev.setPlayer({ x: 0, y: 20, heading: 0 });
      env.dev.spawnEncounter({ creatureId: 'cricket', distM: 10, bearingRelDeg: 0 });
      doc.getElementById('btnCallHome').click();
      doc.getElementById('btnAnnounce').click();
      const hintSpoken = (env.dev.audio.inspect().lastSpokenText || '').toLowerCase();
      assert.ok(hintSpoken.includes('home') || hintSpoken.includes('behind') || hintSpoken.includes('6'), `Call Home hint must point Home, got: ${hintSpoken}`);
    } finally { env.cleanup(); }
  });

  it('enforces SR portal carry announcement, paused encounter controls, single-skip exemption, focusable Interact, slow gyro turns, and translated regions', async () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      doc.getElementById('chkSrMode').click();

      // Translated accessible region names (no hardcoded Icelandic aria-label)
      assert.equal(doc.getElementById('movementCard').getAttribute('aria-label'), null);
      assert.equal(doc.getElementById('movementCard').getAttribute('aria-labelledby'), 'movementTitle');
      assert.equal(doc.getElementById('portalBanner').getAttribute('aria-label'), null);
      assert.equal(doc.getElementById('portalBanner').getAttribute('aria-labelledby'), 'portalBannerTitle');

      // Disable riddles + movement to test SR first indoor catch portal announcement
      if (doc.getElementById('chkRiddlesEnabled').checked) doc.getElementById('chkRiddlesEnabled').click();
      if (doc.getElementById('chkMovementChallenges').checked) doc.getElementById('chkMovementChallenges').click();
      env.dev.actions.start();
      env.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.4, bearingRelDeg: 0 });
      doc.getElementById('btnInteract').click();
      const srText = (doc.getElementById('srLive').textContent || '').toLowerCase();
      assert.ok(srText.includes('portal') || srText.includes('home'), `SR first catch must include return-home instruction, got: ${srText}`);

      // Deliver carried creature, then test Skip Movement Challenge exemption + paused movement button
      doc.getElementById('btnInteract').click();
      doc.getElementById('chkMovementChallenges').click();
      env.dev.spawnEncounter({ creatureId: 'fox', distM: 0.4, bearingRelDeg: 0 });
      env.dev.actions.startMovementChallenge('mv_e_l1');
      assert.ok(env.dev.getState().activeMovement);

      // Pause/Resume inside movement card (#15)
      doc.getElementById('btnMovementPause').click();
      assert.equal(env.dev.getState().running, false, 'Movement card Pause button must pause game');
      doc.getElementById('btnMovementPause').click();
      assert.equal(env.dev.getState().running, true, 'Movement card Pause button must resume game');

      // 65-degree turn must NOT complete turn_left challenge (#23)
      env.dev.sensors.setCompass(0);
      env.dev.advanceTime(600);
      env.dev.sensors.setCompass(295); // -65 deg
      assert.ok(env.dev.getState().activeMovement, '65-degree turn must not complete turn challenge');

      // Skip marks creature exempt so re-interacting catches instead of looping into another challenge (#25)
      doc.getElementById('btnMovementSkip').click();
      assert.equal(env.dev.getState().activeMovement, null);
      doc.getElementById('btnInteract').click();
      assert.equal(env.dev.getState().activeMovement, null, 'Skipped creature must not immediately trigger another movement challenge');

      // Slow 3 deg/s gyro turn over 10 seconds in IndoorPdrEngine must track smoothly (~30 deg, not eaten as drift) (#21)
      const { IndoorPdrEngine } = require('../engine/pdr-motion.js');
      const pdr = new IndoorPdrEngine({ gravityPolarity: 1 });
      for (let i = 0; i < 500; i++) {
        pdr.update({
          nowMs: 1000 + i * 20,
          accWithGrav: { x: 0, y: 0, z: 9.81 },
          rotationRate: { alpha: -3.0, beta: 0, gamma: 0 }
        });
      }
      assert.ok(pdr.headingDeg >= 20 && pdr.headingDeg <= 40, `Slow 3 deg/s turn over 10s must track ~30 deg, got ${pdr.headingDeg.toFixed(1)} deg`);
    } finally { env.cleanup(); }
  });

  it('enforces menu accessibility review fixes: reload modal isolation, safe menu exploration, route bounds, Call Home reset, Cancel rollback, and empty collection', async () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      doc.getElementById('btnWelcomeLangEn').click();
      doc.getElementById('btnWelcomeDone').click();
      env.dev.actions.start();

      // 1. Critical #0: Reloading after completing Welcome must NOT leave #mainPlayCard inert or aria-hidden
      const saved = Object.fromEntries(env.storage._map.entries());
      const reloaded = createGameEnv({ initialStorage: saved });
      try {
        const rDoc = reloaded.document;
        assert.equal(rDoc.getElementById('welcomeCard').classList.contains('hidden'), true);
        assert.equal(rDoc.getElementById('mainPlayCard').getAttribute('aria-hidden'), null, 'Reloaded Play card must NOT be aria-hidden');
        assert.equal(rDoc.getElementById('mainPlayCard').hasAttribute('inert'), false, 'Reloaded Play card must NOT be inert');
        assert.equal(rDoc.getElementById('btnStart').disabled, false, 'Reloaded Start button must be accessible');

        // 2. High 4: Pre-Start Cancel rolls back slider and room preset changes without saving
        rDoc.getElementById('btnStart').click();
        assert.equal(reloaded.dev.getState().startPromptOpen, true);
        rDoc.getElementById('btnPresetRoom2').click();
        assert.equal(reloaded.dev.getState().indoorRadiusM, 2);
        rDoc.getElementById('btnStartPromptCancel').click();
        assert.equal(reloaded.dev.getState().indoorRadiusM, 5, 'Cancelling Pre-Start must roll back indoor radius');

        // 3. Critical #4: Call Home hidden before play starts
        assert.equal(rDoc.getElementById('btnCallHomeWrap').classList.contains('hidden'), true, 'Call Home must be hidden before gameplay starts');

        // 4. Medium 3: Empty Collection shows friendly welcome message
        rDoc.getElementById('tabCollection').click();
        assert.ok(rDoc.getElementById('collectionStats').textContent.toLowerCase().includes('empty'), 'Empty collection should display welcoming empty message');
        rDoc.getElementById('btnBackFromCollection').click();
        assert.equal(reloaded.dev.getState().activeTab, 'play');
      } finally { reloaded.cleanup(); }

      // 5. Critical #1: Opening Outdoor Quick Settings during an indoor escort preserves indoor mode, position, and carried creature
      if (doc.getElementById('chkRiddlesEnabled').checked) doc.getElementById('chkRiddlesEnabled').click();
      if (doc.getElementById('chkMovementChallenges').checked) doc.getElementById('chkMovementChallenges').click();
      env.dev.setPlayer({ x: 0, y: 2.5, heading: 0 });
      env.dev.spawnEncounter({ creatureId: 'cricket', distM: 0.4, bearingRelDeg: 0 });
      env.dev.actions.interact();
      assert.equal(env.dev.getState().carriedCreatures.length, 1);
      doc.getElementById('btnOpenOutdoorQuick').click();
      assert.equal(env.dev.getState().mode, 'indoor', 'Opening Outdoor Quick Setup must keep indoor mode');
      assert.equal(env.dev.getState().carriedCreatures.length, 1, 'Opening Outdoor Quick Setup must preserve carried creature');
      doc.getElementById('btnCloseQuickSettingsBottom').click();

      // 6. Critical #5: Reopening Welcome during an active movement challenge is blocked cleanly
      doc.getElementById('chkMovementChallenges').click();
      env.dev.spawnEncounter({ creatureId: 'fox', distM: 0.4, bearingRelDeg: 0 });
      env.dev.actions.startMovementChallenge('mv_e_l1');
      doc.getElementById('btnReopenWelcome').click();
      assert.equal(doc.getElementById('welcomeCard').classList.contains('hidden'), true, 'Welcome must not open over an active movement challenge');
      assert.ok(env.dev.getState().activeMovement, 'Active movement challenge must remain intact');
    } finally { env.cleanup(); }
  });
});

describe('22. Learn the Sounds, Practise a Skill & What Did I Just Hear?', () => {
  it('opens Learn to Play hub, verifies all 27 sound lessons, creature spatial L/R & Near/Far previews, cleanup, and missing-audio fallback', async () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      doc.getElementById('btnWelcomeLangEn').click();
      doc.getElementById('btnWelcomeDone').click();

      // Open Learn to Play hub -> isolates Play card, Back restores cleanly
      doc.getElementById('btnLearnToPlay').click();
      assert.equal(env.dev.learning.getState().open, true);
      assert.equal(doc.getElementById('mainPlayCard').getAttribute('aria-hidden'), 'true');
      doc.getElementById('btnLearningClose').click();
      assert.equal(env.dev.learning.getState().open, false);
      assert.equal(doc.getElementById('mainPlayCard').getAttribute('aria-hidden'), null);

      // Open Learn the Sounds -> verify every lesson resolves cleanly
      doc.getElementById('btnLearnToPlay').click();
      doc.getElementById('btnLearningOpenSounds').click();
      assert.equal(env.dev.learning.getState().view, 'learningViewSoundCats');
      const { SOUND_LESSONS } = require('../game/content.js');
      for (const lesson of SOUND_LESSONS) {
        const ok = await env.dev.learning.playLesson(lesson.id);
        assert.equal(ok, true, `Sound lesson ${lesson.id} must resolve to a real playable sound`);
      }

      // Creature spatial previews: Left vs Right and Near vs Far use real HeadShadowPanner without unlocking Collection
      await env.dev.learning.playCreaturePreview('cricket', { distM: 2.2, relDeg: -90 });
      const leftP = env.dev.learning.getState().lastPreviewPanner;
      await env.dev.learning.playCreaturePreview('cricket', { distM: 2.2, relDeg: 90 });
      const rightP = env.dev.learning.getState().lastPreviewPanner;
      assert.ok(leftP && rightP, 'Creature previews must record spatial panner state');
      assert.ok(leftP.leftGain > leftP.rightGain, 'Left preview must be louder in left ear');
      assert.ok(rightP.rightGain > rightP.leftGain, 'Right preview must be louder in right ear');
      assert.ok(env.dev.learning.getState().activeSources <= 1, 'Repeated previews must not accumulate audio sources');

      await env.dev.learning.playCreaturePreview('cricket', { distM: 1.2, relDeg: 0 });
      const nearP = env.dev.learning.getState().lastPreviewPanner;
      await env.dev.learning.playCreaturePreview('cricket', { distM: 8.5, relDeg: 0 });
      const farP = env.dev.learning.getState().lastPreviewPanner;
      assert.ok(nearP.distGain > farP.distGain, `Near preview must be louder than far preview (near=${nearP.distGain}, far=${farP.distGain})`);
      assert.ok(farP.wetGain >= nearP.wetGain, 'Far preview must have equal or higher reverb send');

      // Collection remains completely untouched (0 discoveries)
      assert.equal(env.storage.getItem('soundseekers_collection_v1'), null, 'Creature previews must never unlock Collection');

      // Missing audio buffer produces graceful fallback message
      env.dev.audio.setClipData('sfx', 'owl', null);
      const missOk = await env.dev.learning.playCreaturePreview('owl', { distM: 2.0, relDeg: 0 });
      assert.equal(missOk, false);
      assert.ok(env.dev.audio.inspect().lastSpokenText.toLowerCase().includes('unavailable'), 'Missing audio must speak graceful recovery message');

      // Exiting cancels all pending timers and active sources
      env.dev.learning.exit();
      assert.equal(env.dev.learning.getState().scheduledTimers, 0);
      assert.equal(env.dev.learning.getState().activeSources, 0);
    } finally { env.cleanup(); }
  });

  it('drives sensor exercises (wraparound turn, pause/resume, insufficient space), enforces full gameplay isolation, and supports What Did I Just Hear', async () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      doc.getElementById('btnWelcomeLangEn').click();
      doc.getElementById('btnWelcomeDone').click();

      const scoreBefore = env.dev.getState().score;
      const levelBefore = env.dev.getState().level;

      // 1. Start turn_to_sound exercise -> pause blocks progress -> resume + real orientation wraparound completes!
      env.dev.sensors.setCompass(350);
      env.dev.learning.startExercise('turn_to_sound', 'learn');
      assert.equal(env.dev.learning.getState().active, true);
      const targetDeg = env.dev.learning.getState().targetDirectionDeg;

      // Pausing prevents heading updates from completing the exercise
      env.dev.learning.pause();
      assert.equal(env.dev.learning.getState().paused, true);
      for (let i = 0; i < 15; i++) {
        env.dev.sensors.setCompass(targetDeg);
        env.dev.advanceTime(100);
      }
      assert.equal(env.dev.learning.getState().phase, 'active', 'Paused exercise must not complete');

      // Resuming + holding target direction for >450ms completes exercise cleanly
      env.dev.learning.resume();
      await new Promise((r) => setTimeout(r, 25));
      for (let i = 0; i < 15; i++) {
        env.dev.sensors.setCompass(targetDeg);
        env.dev.advanceTime(100);
      }
      assert.equal(env.dev.learning.getState().phase, 'done', 'Holding aligned direction must complete turn_to_sound');

      // 2. Strict isolation: score, level, Collection, and regular game running state untouched!
      assert.equal(env.dev.getState().score, scoreBefore, 'Practice must never modify game score');
      assert.equal(env.dev.getState().level, levelBefore, 'Practice must never modify game level');
      assert.equal(env.dev.getState().running, false, 'Completing practice must never auto-start a regular game');
      assert.equal(env.storage.getItem('soundseekers_collection_v1'), null, 'Practice must never unlock Collection');

      // Practice progress persisted under its own versioned key
      const progRaw = env.storage.getItem('soundseekers_practice_progress_v1');
      assert.ok(progRaw && JSON.parse(progRaw).turn_to_sound.completed >= 1, 'Practice progress must persist separately');

      // 3. Insufficient space check on walk_to_sound redirects safely to turn_to_sound
      env.dev.learning.exit();
      doc.getElementById('indoorRadiusSlider').value = '1.5'; // below captureRadius + 0.8m if clamped -> test with tight catch radius
      doc.getElementById('indoorCatchSlider').value = '1.5';
      doc.getElementById('indoorCatchSlider').dispatchEvent({ type: 'input', target: doc.getElementById('indoorCatchSlider') });
      doc.getElementById('indoorRadiusSlider').value = '2.0';
      doc.getElementById('indoorRadiusSlider').dispatchEvent({ type: 'input', target: doc.getElementById('indoorRadiusSlider') });
      const startedWalk = env.dev.learning.startExercise('walk_to_sound', 'learn');
      assert.equal(startedWalk, false, 'Insufficient play space must refuse walking exercise');
      assert.equal(env.dev.learning.getState().exerciseId, 'turn_to_sound', 'Insufficient space must offer turning exercise instead');
      env.dev.learning.exit();

      // 4. "What did I just hear?" records up to 5 meaningful sounds, explains the latest, and jumps to Sound Library
      env.dev.learning.recordSound('alignment_chime');
      env.dev.learning.recordSound('near_chirp');
      assert.equal(env.dev.learning.getState().soundHistory.slice(0, 2).join(','), 'near_chirp,alignment_chime');
      env.dev.learning.openWhatHeard();
      assert.equal(env.dev.learning.getState().view, 'learningViewWhatHeard');
      assert.ok(doc.getElementById('learningWhatBody').textContent.toLowerCase().includes('close'), 'What Did I Just Hear must explain the latest sound');
      doc.getElementById('btnWhatPrev').click();
      assert.ok(doc.getElementById('learningWhatBody').textContent.toLowerCase().includes('direction'), 'Previous button must explain the prior sound');
      doc.getElementById('btnWhatLearnMore').click();
      assert.equal(env.dev.learning.getState().view, 'learningViewSoundLesson', 'Learn related sounds must jump to the matching lesson');
      env.dev.learning.exit();
    } finally { env.cleanup(); }
  });

  it('repairs Practise a Skill safety: real devicemotion steps register & stay isolated from gameplay, blocks zero-step false completion, spatializes Home Base, enforces boundaries, varies answers, and keeps selective listening loops alive', async () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      doc.getElementById('indoorRadiusSlider').value = '5';
      doc.getElementById('indoorRadiusSlider').dispatchEvent({ type: 'input', target: doc.getElementById('indoorRadiusSlider') });

      // Realistic 60 Hz walking step generator through real devicemotion events (never bypassing handleDeviceMotionEvent)
      const emitRealSteps = (count) => {
        for (let s = 0; s < count; s++) {
          for (let f = 0; f < 30; f++) {
            env.dev.advanceTime(17);
            const az = 9.81 + (f < 10 ? 3.8 * Math.sin((f / 10) * Math.PI) : (f < 20 ? -2.2 * Math.sin(((f - 10) / 10) * Math.PI) : 0));
            env.window.dispatchEvent({
              type: 'devicemotion',
              accelerationIncludingGravity: { x: 0, y: 0, z: az },
              rotationRate: { alpha: 0, beta: 0, gamma: 0 }
            });
          }
        }
      };

      // 1. Six simulated steps register during find_home practice AND do NOT move ordinary gameplay player
      env.dev.learning.openHub();
      assert.equal(env.dev.learning.startExercise('find_home', 'learn'), true);
      // Establish initial compass reference at 0 deg (north)
      env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: 0, _forceSimGyro: true });
      // Zero-step confirmation cannot complete find_home
      assert.equal(env.dev.learning.evaluateAttempt({ confirmHome: true }), false, 'Zero-step confirmation must not complete find_home');
      assert.equal(env.dev.learning.getState().phase, 'walk_out');

      emitRealSteps(6);
      const after6 = env.dev.learning.getState();
      assert.ok(after6.stepCount >= 4, `Real devicemotion steps must register during practice (got ${after6.stepCount})`);
      assert.ok(Math.hypot(after6.practicePlayer.x, after6.practicePlayer.y) >= 1.2, 'Practice player must advance physically from real steps');
      assert.equal(after6.phase, 'return_home', 'Walking >=1.2m away from Home Base must activate return_home phase');
      assert.equal(env.dev.getState().player.x, 0, 'Practice steps must never change ordinary gameplay X');
      assert.equal(env.dev.getState().player.y, 0, 'Practice steps must never change ordinary gameplay Y');

      // Spatial Home Base bearing: player walked north (heading 0) away from (0,0), so Home Base is ~180 deg behind!
      await new Promise((r) => setTimeout(r, 15));
      const after6Spatial = env.dev.learning.getState();
      assert.ok(after6Spatial.lastHomePanner && Math.abs(after6Spatial.lastHomePanner.relDeg) >= 150, `Home Base must sound behind player when walking away (got ${after6Spatial.lastHomePanner && after6Spatial.lastHomePanner.relDeg})`);

      // Pause prevents additional progress
      const stepsBeforePause = after6.stepCount;
      env.dev.learning.pause();
      emitRealSteps(3);
      assert.equal(env.dev.learning.getState().stepCount, stepsBeforePause, 'Paused practice must ignore further steps');

      // Turn south (heading 180) and resume -> Home Base is now straight ahead (~0 deg)
      env.dev.learning.resume();
      env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: 180, _forceSimGyro: true });
      env.dev.learning.triggerLoopTick();
      await new Promise((r) => setTimeout(r, 15));
      const facingHome = env.dev.learning.getState();
      assert.ok(facingHome.lastHomePanner && Math.abs(facingHome.lastHomePanner.relDeg) <= 25, `Facing Home Base must bring relative bearing near 0 deg (got ${facingHome.lastHomePanner && facingHome.lastHomePanner.relDeg})`);

      // 2. Boundary protection suspends walking exercise if player walks past configured radius
      env.dev.learning.exit(); // start fresh session at confirmed safe origin for independent boundary test
      env.dev.learning.openHub();
      doc.getElementById('indoorRadiusSlider').value = '2.5';
      doc.getElementById('indoorRadiusSlider').dispatchEvent({ type: 'input', target: doc.getElementById('indoorRadiusSlider') });
      env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: 0, _forceSimGyro: true });
      env.dev.learning.startExercise('walk_to_sound', 'learn');
      // Zero-step confirmation cannot complete walk_to_sound
      assert.equal(env.dev.learning.evaluateAttempt({ confirmArrival: true }), false, 'Zero-step confirmation must not complete walk_to_sound');
      // Walk 8 steps past 2.5m radius (away from target if needed or through boundary)
      env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: 180, _forceSimGyro: true });
      emitRealSteps(7);
      const bSt = env.dev.learning.getState();
      assert.equal(bSt.boundaryWarned, true, 'Walking near/past practice radius must trigger boundary warning');
      assert.equal(bSt.boundarySuspended, true, 'Exceeding practice radius must suspend walking exercise');

      // 3. Repeated confirmation after completion records strictly 1 result, and Practise Again produces varied answers
      env.dev.learning.startExercise('find_direction', 'practise');
      const seenDirs = new Set();
      for (let i = 0; i < 8; i++) {
        seenDirs.add(env.dev.learning.getState().targetDirKey);
        env.dev.learning.nextAttempt();
      }
      assert.ok(seenDirs.size >= 2, 'Repeated attempts must vary answers across the pool');
      await new Promise((r) => setTimeout(r, 25));
      const curDir = env.dev.learning.getState().targetDirKey;
      assert.equal(env.dev.learning.evaluateAttempt({ selectedDir: curDir }), true);
      assert.equal(env.dev.learning.evaluateAttempt({ selectedDir: curDir }), false, 'Repeated confirmation after completion must be rejected');
      assert.equal(env.dev.learning.getState().completedAttempts, 1, 'Repeated confirmation must record exactly one result');

      // 4. Selective listening continues beyond 3 audio cycles, Replay preserves loop timers, and Exit cancels all timers
      env.dev.learning.startExercise('selective_listening', 'challenge');
      await new Promise((r) => setTimeout(r, 15));
      for (let c = 0; c < 3; c++) {
        env.dev.learning.triggerLoopTick();
        await new Promise((r) => setTimeout(r, 10));
      }
      assert.ok(env.dev.learning.getState().loopCycles >= 4, 'Selective listening must continue beyond 3 complete cycles');
      assert.ok(env.dev.learning.getState().scheduledTimers > 0, 'Selective listening must retain active loop timers');
      doc.getElementById('btnExReplay').click();
      await new Promise((r) => setTimeout(r, 10));
      assert.ok(env.dev.learning.getState().scheduledTimers > 0, 'Replay must not destroy the exercise loop');
      env.dev.learning.exit();
      assert.equal(env.dev.learning.getState().scheduledTimers, 0, 'Exiting an exercise must cancel all delayed audio timers');

      // 5. Sensor unavailability & permission denial redirect sensor exercises gracefully to find_direction
      env.dev.sensors.setUnavailable(true);
      assert.equal(env.dev.learning.startExercise('walk_to_sound', 'learn'), false);
      assert.equal(env.dev.learning.getState().exerciseId, 'find_direction', 'Unavailable sensors must redirect to listening exercise');
      env.dev.sensors.setUnavailable(false);
      env.dev.permissions.set({ motion: 'denied' });
      env.dev.learning.startExercise('walk_to_sound', 'learn');
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(env.dev.learning.getState().exerciseId, 'find_direction', 'Denied motion permission must redirect to listening exercise');
      env.dev.permissions.set({ motion: 'granted' });
      env.dev.learning.exit();

      // 6. Movement practice turn overshoot rejection (170 deg overshoot for 90 deg turn must NOT match)
      const HljodleitRules = require(path.join(path.resolve(__dirname, '..'), 'game', 'rules.js'));
      const overshoot = HljodleitRules.evaluatePracticeTurn(170, 90, 20);
      assert.equal(overshoot.overshot, true);
      assert.equal(overshoot.matched, false, 'Large turn overshoot must not be accepted as an accurate turn');
    } finally { env.cleanup(); }
  });
});

// ============================================================================
// SUITE 23: Phase 1 — Interactive Fairytale Story & Character Audio
// ============================================================================
describe('23. Phase 1 Interactive Fairytale Story, Branching & Character Audio', () => {
  it('validates full story bank integrity (171 trilingual clips across intro + ch1-ch5), 100% is/en/da parity, all 513 story clips in audio_bundle.json, 37 acoustic score cues, and preserves 1344 existing TTS + 7 SFX', () => {
    const repoRoot = path.resolve(__dirname, '..');
    const bank = JSON.parse(fs.readFileSync(path.join(repoRoot, 'scripts', 'story_content_bank.json'), 'utf8'));
    const bundle = loadAudioBundle();
    assert.ok(bank.characters && bank.clips && bank.scenes, 'Story bank must define characters, clips, and scenes');
    const validSpeakers = new Set(Object.keys(bank.characters));
    assert.deepEqual([...validSpeakers].sort(), ['bubbles', 'granny', 'narrator', 'pip']);

    const clipList = Array.isArray(bank.clips) ? bank.clips : Object.values(bank.clips);
    assert.equal(clipList.length, 171, 'Full story bank must contain 171 trilingual story clips (57 Phase 1 + 114 Ch2-Ch5)');

    const perSceneCounts = {};
    const seenIds = new Set();
    const expectedStoryKeys = new Set();
    for (const c of clipList) {
      assert.ok(c.id && !seenIds.has(c.id), `Duplicate or missing clip id: ${c.id}`);
      seenIds.add(c.id);
      perSceneCounts[c.scene] = (perSceneCounts[c.scene] || 0) + 1;
      assert.ok(validSpeakers.has(c.speaker), `Invalid speaker ${c.speaker} on ${c.id}`);
      for (const lang of ['is', 'en', 'da']) {
        assert.ok(typeof c[lang] === 'string' && c[lang].trim().length > 0, `Missing ${lang} text for ${c.id}`);
        const bundleKey = `${lang}|story|${c.id}`;
        expectedStoryKeys.add(bundleKey);
        assert.ok(typeof bundle.tts[bundleKey] === 'string' && bundle.tts[bundleKey].length > 100, `Missing synthesized MP3 for ${bundleKey}`);
      }
    }
    assert.equal(perSceneCounts.ch2, 28, 'ch2 must define 28 new clips');
    assert.equal(perSceneCounts.ch3, 28, 'ch3 must define 28 new clips');
    assert.equal(perSceneCounts.ch4, 26, 'ch4 must define 26 new clips');
    assert.equal(perSceneCounts.ch5, 32, 'ch5 must define 32 new clips');
    assert.equal(clipList.length - (perSceneCounts.ch2 + perSceneCounts.ch3 + perSceneCounts.ch4 + perSceneCounts.ch5), 57, 'Original 57 Phase 1 clips must remain intact');

    // Verify every dialogue event in every scene references a valid clip ID
    for (const [sid, sc] of Object.entries(bank.scenes)) {
      const checkEvs = (evs) => {
        for (const ev of (evs || [])) {
          if (ev.type === 'dialogue') assert.ok(seenIds.has(ev.clip), `Scene ${sid} references unknown clip ${ev.clip}`);
          if (ev.type === 'choice') for (const opt of (ev.options || [])) checkEvs(opt.events);
        }
      };
      checkEvs(sc.events);
      if (sc.openings) for (const o of Object.values(sc.openings)) checkEvs(o);
    }

    const legacyStorySummaryRe = /^(is|en|da)\|story\|ch[1-5]$/;
    const actualStoryKeys = Object.keys(bundle.tts).filter((k) => k.includes('|story|') && !legacyStorySummaryRe.test(k));
    assert.equal(actualStoryKeys.length, expectedStoryKeys.size, 'audio_bundle.json story key set must match bank.clips * 3 (513)');
    for (const k of actualStoryKeys) assert.ok(expectedStoryKeys.has(k), `Unexpected story key in audio_bundle.json: ${k}`);

    assert.equal(Object.keys(bundle.sfx).length, 7, 'All 7 SFX clips must remain intact');
    assert.equal(Object.keys(bundle.tts).length, 1857, '1344 existing TTS + 513 story TTS = 1857 total keys');

    // Verify 37 acoustic story score cues are packaged in game/story-score.js
    const scoreMod = fs.readFileSync(path.join(repoRoot, 'game', 'story-score.js'), 'utf8');
    const scoreSandbox = { globalThis: {} };
    require('node:vm').runInNewContext(scoreMod, scoreSandbox);
    assert.equal(Object.keys(scoreSandbox.globalThis.HljodleitStoryScore || {}).length, 37, 'game/story-score.js must contain all 37 acoustic cues');
  });

  it('exercises all 36 Chapter 2-5 routes (is/en/da x ch2-ch5 x 3 choices) including mid-branch close and checkpoint resume', () => {
    const repoRoot = path.resolve(__dirname, '..');
    const bank = JSON.parse(fs.readFileSync(path.join(repoRoot, 'scripts', 'story_content_bank.json'), 'utf8'));
    const lookup = new Map(bank.clips.map((c) => [c.id, c]));
    const newClipIds = new Set(bank.clips.filter((c) => ['ch2', 'ch3', 'ch4', 'ch5'].includes(c.scene)).map((c) => c.id));
    const reached = new Set();
    let routes = 0;

    for (const lang of ['is', 'en', 'da']) {
      const env = createGameEnv();
      try {
        const d = env.dev;
        const s = d.story;
        const state = () => s.getState();
        const el = (id) => env.document.getElementById(id);
        el('langSelect').value = lang;
        el('langSelect').dispatchEvent({ type: 'change', target: el('langSelect') });
        d.advanceTime(50);
        s.recordHomecoming(Array(75).fill('cricket'), { fromTutorial: false });
        d.actions.switchTab('collection');

        const advanceUntil = (pred) => {
          for (let i = 0; i < 95 && !pred(state()); i++) s.stepForward();
          assert.ok(pred(state()), `Failed to reach target state in ${lang}: ${JSON.stringify(state())}`);
        };

        for (const sid of ['ch2', 'ch3', 'ch4', 'ch5']) {
          const sc = bank.scenes[sid];
          const choices = sc.events.filter((e) => e.type === 'choice');
          assert.equal(choices.length, 1, `${sid} must have exactly 1 choice`);
          const choice = choices[0];
          assert.equal(choice.options.length, 3, `${sid} choice must have 3 options`);
          assert.ok(s.getProgress().unlockedChapters.includes(sid), `${sid} must be unlocked after 75 homecomings`);

          for (const opt of choice.options) {
            const seq = s.buildSequence(sid, 'cricket', opt.id);
            assert.equal(seq.length, sc.events.length + opt.events.length);
            assert.equal(new Set(seq.map((e) => e.eventId)).size, seq.length);
            for (const e of seq) {
              assert.ok(e.eventId.length <= 48, `Event ID too long: ${e.eventId}`);
              if (e.type === 'dialogue') {
                assert.ok(lookup.get(e.clip) && lookup.get(e.clip)[lang].trim().length > 0, `Missing ${lang} text for ${e.clip}`);
                reached.add(e.clip);
              }
            }
            s.openScene(sid, { resumeFromCheckpoint: false });
            assert.equal(state().sceneId, sid);
            assert.equal(el('storyPlayerTitle').textContent, sc.titles[lang]);
            advanceUntil((st) => st.waitingChoice);
            assert.equal(el('storyChoicePrompt').textContent, choice.prompt[lang]);
            const btns = Array.from(el('storyChoiceButtons').children);
            assert.deepEqual(btns.map((b) => b.textContent), choice.options.map((o) => o.labels[lang]));
            btns[choice.options.indexOf(opt)].click();
            assert.equal(state().selectedBranchId, opt.id);
            s.stepForward();
            const midEvt = state().eventId;
            assert.ok(midEvt.startsWith('branch_' + opt.id + '_'), `Expected branch event, got ${midEvt}`);
            s.close();
            s.openScene(sid, { resumeFromCheckpoint: true });
            assert.equal(state().selectedBranchId, opt.id);
            assert.equal(state().eventId, midEvt);
            advanceUntil((st) => st.completed);
            assert.ok(s.getProgress().completedChapters.includes(sid));
            s.close();
            routes++;
          }
        }
      } finally { env.cleanup(); }
    }
    assert.equal(routes, 36, 'All 36 Chapter 2-5 routes must pass');
    for (const id of newClipIds) assert.ok(reached.has(id), `New clip ${id} was never reached in any route`);
  });

  it('separates discovery from homecoming, caps tutorial replays, migrates legacy collections, and unlocks Chapter 1 & Chapter 2 Teaser properly', () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });

      // 1. Discovery alone on a fresh installation (portal ON, not delivered) must NOT unlock Chapter 1 or Fairytale Meadow
      env.storage.removeItem('soundseekers_story_progress_v1');
      env.storage.removeItem('soundseekers_collection_v1');
      env.dev.actions.start();
      // Simulate fresh discovery without portal delivery via storage.recordDiscovery path
      env.storage.setItem('soundseekers_story_progress_v1', JSON.stringify({ schemaVersion: 1, migrationVersion: 2, totalHomecomings: 0, homecomingsByCreature: {}, unlockedChapters: [] }));
      env.storage.setItem('soundseekers_collection_v1', JSON.stringify({ counts: { cricket: 1 }, total: 1, portalDelivered: 0 }));
      env.dev.actions.pause();
      env.dev.actions.switchTab('collection');
      assert.equal(doc.getElementById('storybookGrid').querySelectorAll('.unlocked').length, 0, 'Discovery without homecoming on fresh install must not unlock Chapter 1');
      assert.equal(doc.getElementById('btnFairytaleChorus').disabled, true, 'Discovery without homecoming on fresh install must keep Fairytale Meadow locked');

      // 2. Tutorial first rescue unlocks Chapter 1 once, and replaying tutorial does not farm homecomings
      env.dev.story.recordHomecoming(['cricket'], { fromTutorial: true });
      const p1 = env.dev.story.getProgress();
      assert.equal(p1.totalHomecomings, 1);
      assert.equal(p1.firstHomecomingCreature, 'cricket');
      assert.ok(p1.unlockedChapters.includes('ch1'));
      env.dev.story.recordHomecoming(['cricket'], { fromTutorial: true });
      const p2 = env.dev.story.getProgress();
      assert.equal(p2.totalHomecomings, 1, 'Replaying tutorial must not farm additional homecomings');

      // 3. Normal multiple delivery counts all delivered creatures
      env.dev.story.recordHomecoming(['frog', 'owl'], { fromTutorial: false });
      const p3 = env.dev.story.getProgress();
      assert.equal(p3.totalHomecomings, 3);
      assert.equal(p3.homecomingsByCreature.frog, 1);
      assert.equal(p3.homecomingsByCreature.owl, 1);

      // 4. Legacy migration preserves unlocked chapters without inventing creature rescue histories
      env.storage.removeItem('soundseekers_story_progress_v1');
      env.storage.setItem('soundseekers_collection_v1', JSON.stringify({ counts: { owl: 4 }, total: 4, portalDelivered: 3 }));
      const migrated = env.dev.story.getProgress();
      assert.ok(migrated.unlockedChapters.includes('ch1') && migrated.unlockedChapters.includes('ch2'), 'Legacy collection must preserve unlocked chapters');
      assert.equal(migrated.firstHomecomingCreature, null, 'Legacy migration must not invent a false first creature history');

      // 5. Age-scaled chapter unlocks: Ch1 stays 1 rescue across all profiles; Ch2+ scale by ageProfile and never re-lock
      assert.equal(env.dev.story.getMilestones('under6').map((m) => m.need).join(','), '1,3,5,8,12');
      assert.equal(env.dev.story.getMilestones('age6to12').map((m) => m.need).join(','), '1,8,18,30,45');
      assert.equal(env.dev.story.getMilestones('adult').map((m) => m.need).join(','), '1,12,25,45,70');

      env.storage.removeItem('soundseekers_story_progress_v1');
      env.storage.setItem('soundseekers_collection_v1', JSON.stringify({ counts: {}, total: 0, portalDelivered: 0 }));
      // Default age6to12: 3 homecomings unlocks ch1 only (ch2 needs 8)
      env.dev.story.recordHomecoming(['cricket', 'frog', 'owl'], { fromTutorial: false, ageProfile: 'age6to12' });
      const mid3 = env.dev.story.getProgress();
      assert.ok(mid3.unlockedChapters.includes('ch1'), 'age6to12 must unlock Ch1 on first homecoming');
      assert.ok(!mid3.unlockedChapters.includes('ch2'), 'age6to12 must keep Ch2 locked at 3 homecomings (needs 8)');
      // Reaching 8 unlocks ch2 in age6to12
      env.dev.story.recordHomecoming(['cricket', 'frog', 'owl', 'fox', 'bee'], { fromTutorial: false, ageProfile: 'age6to12' });
      assert.ok(env.dev.story.getProgress().unlockedChapters.includes('ch2'), 'age6to12 must unlock Ch2 at 8 homecomings');
      // Switching to adult (where Ch2 needs 12) must never re-lock already-unlocked Ch2
      doc.getElementById('ageProfileSelect').value = 'adult';
      doc.getElementById('ageProfileSelect').dispatchEvent({ type: 'change', target: doc.getElementById('ageProfileSelect') });
      assert.ok(env.dev.story.getProgress().unlockedChapters.includes('ch2'), 'Switching to adult profile must never re-lock already unlocked chapters');
    } finally { env.cleanup(); }
  });

  it('plays intro without starting gameplay, supports Ch1 Pip-first & alternative openings, all 3 door choices, pause/resume/back/lang-switch, SR-only silence, and Fairytale Meadow cleanup', async () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });

      // 1. Intro opens without starting gameplay or timers and sets introStatus to in_progress (not completed)
      assert.equal(env.dev.story.openScene('intro', { autoPlay: false }), true);
      assert.equal(env.dev.getState().running, false, 'Opening intro must never start active gameplay');
      assert.equal(env.dev.story.getProgress().introStatus, 'in_progress', 'Opening intro must set introStatus to in_progress, not completed');
      assert.equal(env.dev.story.close({ skipped: true }), true);
      assert.equal(env.dev.story.getProgress().introStatus, 'skipped', 'Skipping intro must record skipped status');

      // 2. Alternative opening when Frog returned first (never falsely claims Pip was rescued first)
      env.dev.story.recordHomecoming(['frog'], { fromTutorial: false });
      assert.equal(env.dev.story.openScene('ch1', { autoPlay: false }), true);
      const altTranscript = doc.getElementById('storyTranscriptBody').textContent;
      assert.ok(altTranscript.toLowerCase().includes('friend') || altTranscript.toLowerCase().includes('message') || altTranscript.toLowerCase().includes('portal'), 'Non-Pip first opening must use alternative opening');
      assert.ok(!altTranscript.toLowerCase().includes('inside a sock'), 'Alternative opening must not falsely claim Pip was rescued first');
      env.dev.story.close();

      // 3. Pip-first opening + all 3 interactive door choices reach shared ending and unlock ch2_teaser
      for (const choiceId of ['knock_back', 'ask_who', 'let_pip']) {
        env.storage.removeItem('soundseekers_story_progress_v1');
        env.dev.story.recordHomecoming(['cricket'], { fromTutorial: false });
        assert.equal(env.dev.story.openScene('ch1', { autoPlay: false }), true);
        const pipTranscript = doc.getElementById('storyTranscriptBody').textContent;
        assert.ok(pipTranscript.toLowerCase().includes('sock'), 'Pip-first opening must use the sock opening');

        // Pause, resume, stepBack, restart, and language switch all clean up without errors
        env.dev.story.resume();
        env.dev.story.pause();
        assert.equal(env.dev.story.getState().paused, true);
        assert.equal(env.dev.story.getState().activeTimers, 0, 'Pause must clear all pending story timers');
        env.dev.story.stepBack();
        env.dev.story.restart();

        // Step through events until waitingChoice
        const st = env.dev.story.getState();
        assert.ok(st.totalEvents > 10);
        let guard = 0;
        while (!env.dev.story.getState().waitingChoice && guard < 120) {
          env.dev.story.stepForward();
          guard++;
        }
        assert.equal(env.dev.story.getState().waitingChoice, true, `Ch1 must pause at interactive door choice (${choiceId})`);
        assert.equal(env.dev.story.getState().activeTimers, 0, 'Choice screen must wait indefinitely with zero countdown timers');
        assert.equal(doc.getElementById('storyChoiceButtons').querySelectorAll('button').length, 3, 'Door choice must render 3 native buttons');

        // Choose branch and step to completion
        assert.equal(env.dev.story.choose(choiceId), true);
        guard = 0;
        while (!env.dev.story.getState().completed && guard < 120) {
          env.dev.story.stepForward();
          guard++;
        }
        assert.equal(env.dev.story.getState().completed, true, `Branch ${choiceId} must merge into shared ending and complete`);
        assert.ok(env.dev.story.getProgress().completedChapters.includes('ch1'), 'Completing ch1 must persist completion');
        assert.equal(doc.getElementById('btnStoryNextPreviewWrap').classList.contains('hidden'), false, 'Completing ch1 must offer Chapter 2 preview');
        env.dev.story.close();
      }

      // 4. Screen Reader Only mode plays recorded story without dumping dialogue text into #srLive
      doc.getElementById('chkSrMode').checked = true;
      doc.getElementById('chkSrMode').dispatchEvent({ type: 'change', target: doc.getElementById('chkSrMode') });
      doc.getElementById('srLive').textContent = '';
      env.dev.story.openScene('ch2_teaser', { autoPlay: true });
      env.dev.story.stepForward();
      await new Promise((r) => setTimeout(r, 15));
      assert.ok(!doc.getElementById('srLive').textContent.includes('brook'), 'SR-only mode must not double-speak story lines into #srLive');
      assert.ok(env.dev.getState().ttsBufferCount <= 40, 'Story playback must respect the 40-clip ttsBuffers LRU cap');
      env.dev.story.close();

      // 5. Character reactions respect Explorer tone and SR mode
      doc.getElementById('chkSrMode').checked = false;
      doc.getElementById('chkSrMode').dispatchEvent({ type: 'change', target: doc.getElementById('chkSrMode') });
      assert.equal(env.dev.story.playReaction('cricket', 'greet'), true);
      doc.getElementById('toneStyleSelect').value = 'explorer';
      doc.getElementById('toneStyleSelect').dispatchEvent({ type: 'change', target: doc.getElementById('toneStyleSelect') });
      assert.equal(env.dev.story.playReaction('frog', 'greet'), false, 'Explorer tone must suppress fairytale character reactions');
    } finally { env.cleanup(); }
  });

  it('enforces complete storyUi translation contract (is/en/da), canonical rewind across choices, checkpoint recovery, focus management, missing-audio UI, and legacy 5-discovery migration', async () => {
    const env = createGameEnv();
    try {
      const doc = env.document;

      // 1. Legacy migration: 5 discoveries + 0 portal deliveries retains 3 historically unlocked chapters (ch1, ch2, ch3)
      env.storage.removeItem('soundseekers_story_progress_v1');
      env.storage.setItem('soundseekers_collection_v1', JSON.stringify({ counts: { cricket: 2, frog: 2, owl: 1 }, total: 5, portalDelivered: 0 }));
      const legacy5 = env.dev.story.getProgress();
      assert.equal(legacy5.unlockedChapters.length, 3, '5 legacy discoveries with 0 deliveries must retain 3 unlocked chapters');
      assert.ok(legacy5.unlockedChapters.includes('ch1') && legacy5.unlockedChapters.includes('ch2') && legacy5.unlockedChapters.includes('ch3'));
      assert.equal(legacy5.totalHomecomings, 0, 'Legacy migration must keep confirmed homecomings separate from discoveries');
      assert.equal(legacy5.firstHomecomingCreature, null, 'Legacy migration must not invent creature rescue history');

      // 2. Complete translation contract in English and Danish (zero Icelandic control leaks)
      env.storage.removeItem('soundseekers_story_progress_v1');
      env.dev.story.recordHomecoming(['cricket'], { fromTutorial: false });
      for (const [lang, expected] of [
        ['en', { back: 'Previous dialogue', pause: 'Pause', close: 'Close story', transcript: 'Read transcript', retry: 'Retry recording' }],
        ['da', { back: 'Forrige replik', pause: 'Pause', close: 'Luk historie', transcript: 'Læs tekstversion', retry: 'Prøv optagelse igen' }],
        ['is', { back: 'Fyrri setning', pause: 'Gera hlé', close: 'Loka sögu', transcript: 'Lesa handrit', retry: 'Reyna upptöku aftur' }]
      ]) {
        doc.getElementById('langSelect').value = lang;
        doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
        env.dev.story.openScene('ch1', { autoPlay: true });
        assert.equal(doc.getElementById('btnStoryBack10').textContent, expected.back, `${lang} rewind button must be localized`);
        assert.equal(doc.getElementById('btnStoryPlayPause').textContent, expected.pause, `${lang} pause button must be localized`);
        assert.equal(doc.getElementById('btnStoryClose').textContent, expected.close, `${lang} close button must be localized`);
        assert.equal(doc.getElementById('btnStoryTranscript').textContent, expected.transcript, `${lang} transcript button must be localized`);
        assert.equal(doc.getElementById('btnStoryRetry').textContent, expected.retry, `${lang} retry button must be localized`);
        env.dev.story.close();
      }

      // 3. Canonical branching: rewind across choice and select a different branch without duplicating events
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      env.dev.story.openScene('ch1', { autoPlay: false });
      const baseLen = env.dev.story.getState().totalEvents;
      let guard = 0;
      while (!env.dev.story.getState().waitingChoice && guard < 120) { env.dev.story.stepForward(); guard++; }
      assert.equal(env.dev.story.getState().waitingChoice, true);
      assert.equal(doc.activeElement, doc.getElementById('storyChoicePrompt'), 'Choice start must focus question heading');

      // Select knock_back, check focus moved off hidden choice wrap onto surviving element
      assert.equal(env.dev.story.choose('knock_back'), true);
      assert.notEqual(doc.activeElement, doc.body, 'Selecting choice must never leave focus on document.body');
      const knockLen = env.dev.story.getState().totalEvents;
      assert.ok(knockLen > baseLen);

      // Rewind across choice: must clear selectedBranchId and shrink back to baseLen
      let backGuard = 0;
      while (!env.dev.story.getState().waitingChoice && backGuard < 15) { env.dev.story.stepBack(); backGuard++; }
      assert.equal(env.dev.story.getState().selectedBranchId, null, 'Rewinding across choice must clear previous branch');
      assert.equal(env.dev.story.getState().totalEvents, baseLen, 'Rewinding across choice must reconstruct base sequence without leftover branch');

      // Select ask_who: previous knock_back branch must not remain in sequence
      assert.equal(env.dev.story.choose('ask_who'), true);
      assert.equal(env.dev.story.getState().selectedBranchId, 'ask_who');
      assert.ok(!doc.getElementById('storyTranscriptBody').textContent.includes('better musician'), 'Previous branch must not remain after switching choice');

      // 4. Checkpoint persists branchId & eventId, and broken v1.26.0 out-of-bounds checkpoint falls back safely to choice (never silently completes)
      const cp = env.dev.story.getProgress().checkpoint;
      assert.equal(cp.sceneId, 'ch1');
      assert.equal(cp.branchId, 'ask_who');
      assert.ok(cp.eventId, 'Checkpoint must persist stable eventId');
      env.dev.story.close();

      // Inject broken v1.26.0 checkpoint with out-of-bounds eventIdx and no branchId
      const brokenProg = env.dev.story.getProgress();
      brokenProg.checkpoint = { sceneId: 'ch1', eventIdx: 999, branchId: null };
      env.storage.setItem('soundseekers_story_progress_v1', JSON.stringify(brokenProg));
      env.dev.story.openScene('ch1', { autoPlay: false, resumeFromCheckpoint: true });
      assert.equal(env.dev.story.getState().completed, false, 'Out-of-bounds v1.26.0 checkpoint must never silently complete chapter');
      env.dev.story.close();

      // 5. Missing-audio recovery UI: missing clip pauses with Retry/Read/Continue/Close instead of silently advancing
      // (Default createGameEnv has empty EMBEDDED_AUDIO.tts, so ch2_teaser dialogue naturally exercises missing-audio recovery)
      env.dev.story.openScene('ch2_teaser', { autoPlay: true });
      let missGuard = 0;
      while (!env.dev.story.getState().missingAudio && missGuard < 10) {
        env.dev.story.stepForward();
        await new Promise((r) => setTimeout(r, 15));
        missGuard++;
      }
      assert.equal(env.dev.story.getState().missingAudio, true, 'Missing recording must show recovery UI instead of silently advancing');
      assert.equal(doc.getElementById('storyMissingWrap').classList.contains('hidden'), false);
      assert.equal(env.dev.story.continueMissing(), true, 'Continue button must advance past missing clip cleanly');
      env.dev.story.close();

      // 6. Fairytale Meadow excludes escorted-only creatures and includes verified returned creatures
      assert.deepEqual(Array.from(env.dev.story.getMeadowCreatures()), ['cricket'], 'Meadow must only include verified returned creatures');
    } finally { env.cleanup(); }
  });

  it('triggers Pip and Bubbles reactions through real gameplay events (discovery, escort, portal homecoming, portal-disabled homecoming) with story consistency and Explorer suppression', async () => {
    const env = createGameEnv();
    try {
      env.dev.setSeed(20261214);
      const doc = env.document;
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      env.storage.removeItem('soundseekers_story_progress_v1');
      env.storage.removeItem('soundseekers_collection_v1');
      doc.getElementById('chkSpeech').checked = true;
      doc.getElementById('chkSrMode').checked = false;
      doc.getElementById('chkHomePortal').checked = true;
      doc.getElementById('chkHomePortal').dispatchEvent({ type: 'change', target: doc.getElementById('chkHomePortal') });
      env.dev.actions.start();
      env.dev.story.clearReactionHistory();

      const flushVoice = async () => {
        for (let pass = 0; pass < 8; pass++) {
          await new Promise((r) => setTimeout(r, 15));
          if (env.speechSynthesis.speaking) {
            env.speechSynthesis.finishLatest();
          }
          for (const ctx of env.audioContexts) {
            for (const src of ctx.activeBufferSources.slice()) {
              if (src._isVoice && typeof src.finishPlayback === 'function') {
                src.finishPlayback();
              }
            }
          }
        }
      };

      // 1. Real discovery: place Pip (cricket) within 3.5m of player (no direct playReaction call)
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      env.dev.spawnEncounter({ creatureId: 'cricket', distM: 2.5, bearingRelDeg: 0 });
      await flushVoice();
      env.dev.story.clearReactionHistory();
      for (let t = 0; t < 10000; t += 500) {
        env.window.dispatchEvent({ type: 'devicemotion', accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
        env.dev.advanceTime(500);
      }
      await flushVoice();
      for (let t = 0; t < 4000; t += 500) {
        env.window.dispatchEvent({ type: 'devicemotion', accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
        env.dev.advanceTime(500);
      }
      let hist = env.dev.story.getReactionHistory();
      assert.ok(hist.some((r) => r.creatureId === 'cricket' && r.phase === 'discovery' && r.clip.startsWith('pip_disc_')),
        `Expected Pip discovery reaction via tick(), got ${JSON.stringify(hist)}`);

      // 2. Real escort: walk up to Pip and press Say Hello -> fills portal bag -> chains pip_escort_01
      const pipTarget = env.dev.getState().targets[0];
      env.dev.setPlayer({ x: pipTarget.x, y: pipTarget.y - 0.2, heading: 0 });
      await flushVoice();
      env.dev.actions.interact();
      await flushVoice();
      await flushVoice();
      hist = env.dev.story.getReactionHistory();
      assert.ok(hist.some((r) => r.creatureId === 'cricket' && r.phase === 'escort' && r.clip === 'pip_escort_01'),
        `Expected Pip escort reaction after Say Hello, got ${JSON.stringify(hist)}`);

      // 3. Real portal homecoming: return to Home Base (0,0) and deliver -> chains pip_home_01
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      await flushVoice();
      for (let t = 0; t < 10000; t += 500) {
        env.window.dispatchEvent({ type: 'devicemotion', accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
        env.dev.advanceTime(500);
      }
      env.dev.actions.interact();
      await flushVoice();
      await flushVoice();
      hist = env.dev.story.getReactionHistory();
      assert.ok(hist.some((r) => r.creatureId === 'cricket' && r.phase === 'homecoming' && r.clip === 'pip_home_01'),
        `Expected Pip homecoming reaction after portal delivery, got ${JSON.stringify(hist)}`);

      // 4. Story consistency: already-rescued Pip must NOT trigger discovery ("newly lost") again
      env.dev.story.clearReactionHistory();
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      await flushVoice();
      for (let t = 0; t < 10000; t += 500) {
        env.window.dispatchEvent({ type: 'devicemotion', accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
        env.dev.advanceTime(500);
      }
      env.dev.spawnEncounter({ creatureId: 'cricket', distM: 2.5, bearingRelDeg: 0 });
      await flushVoice();
      for (let t = 0; t < 10000; t += 500) {
        env.window.dispatchEvent({ type: 'devicemotion', accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
        env.dev.advanceTime(500);
      }
      hist = env.dev.story.getReactionHistory();
      assert.equal(hist.some((r) => r.creatureId === 'cricket' && r.phase === 'discovery'), false,
        'Already-rescued Pip must not replay newly-lost discovery reaction');

      // 5. Bubbles (frog) with Portal DISABLED: discovery via tick() + automatic homecoming via interact()
      doc.getElementById('chkHomePortal').checked = false;
      doc.getElementById('chkHomePortal').dispatchEvent({ type: 'change', target: doc.getElementById('chkHomePortal') });
      env.dev.story.clearReactionHistory();
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      await flushVoice();
      for (let t = 0; t < 10000; t += 500) {
        env.window.dispatchEvent({ type: 'devicemotion', accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
        env.dev.advanceTime(500);
      }
      env.dev.spawnEncounter({ creatureId: 'frog', distM: 2.5, bearingRelDeg: 0 });
      await flushVoice();
      for (let t = 0; t < 10000; t += 500) {
        env.window.dispatchEvent({ type: 'devicemotion', accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
        env.dev.advanceTime(500);
      }
      const frogTarget = env.dev.getState().targets[0];
      env.dev.setPlayer({ x: frogTarget.x, y: frogTarget.y - 0.2, heading: 0 });
      await flushVoice();
      env.dev.actions.interact();
      let mvGuard = 0;
      while (!doc.getElementById('movementCard').classList.contains('hidden') && mvGuard < 20) {
        doc.getElementById('btnMovementStep').click();
        mvGuard++;
      }
      const activeRiddle = env.dev.getState().activeRiddle;
      if (activeRiddle) {
        env.dev.actions.answerRiddle(activeRiddle.correct);
      }
      await flushVoice();
      await flushVoice();
      hist = env.dev.story.getReactionHistory();
      // Verify actual Web Audio playback started for Pip and Bubbles reactions (not merely recorded)
      const histAll = env.dev.story.getReactionHistory();
      assert.ok(hist.some((r) => r.creatureId === 'frog' && r.phase === 'discovery' && r.clip.startsWith('bubbles_disc_') && r.playbackStarted),
        `Expected Bubbles discovery reaction to actually start audio playback, got ${JSON.stringify(hist)}`);
      assert.ok(hist.some((r) => r.creatureId === 'frog' && r.phase === 'homecoming' && r.clip === 'bubbles_home_01' && r.playbackStarted),
        `Expected Bubbles automatic homecoming reaction to actually start audio playback, got ${JSON.stringify(hist)}`);

      // 6. Explorer tone suppresses character reactions during real gameplay
      doc.getElementById('toneStyleSelect').value = 'explorer';
      doc.getElementById('toneStyleSelect').dispatchEvent({ type: 'change', target: doc.getElementById('toneStyleSelect') });
      env.dev.story.clearReactionHistory();
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      for (let t = 0; t < 4000; t += 500) {
        env.window.dispatchEvent({ type: 'devicemotion', accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
        env.dev.advanceTime(500);
      }
      env.dev.spawnEncounter({ creatureId: 'frog', distM: 2.5, bearingRelDeg: 0 });
      const frogExp = env.dev.getState().targets[0];
      env.dev.setPlayer({ x: frogExp.x, y: frogExp.y - 0.2, heading: 0 });
      env.dev.actions.interact();
      if (env.dev.getState().activeRiddle) env.dev.actions.answerRiddle(env.dev.getState().activeRiddle.correct);
      await flushVoice();
      assert.equal(env.dev.story.getReactionHistory().length, 0, 'Explorer tone must suppress all fairytale character reactions');
    } finally { env.cleanup(); }
  });

  it('enforces zero-GPS privacy allowlist and scrubs compass-letter, URL, DMS, comma, and labelled coordinates on both client and Cloudflare Worker', () => {
    const env = createGameEnv();
    try {
      const samples = [
        'Stuck at 64.1466° N, 21.9426° W near park',
        'Loc N 64.1466, W 21.9426',
        'DDM 64° 08.796\' N, 21° 56.556\' W',
        'Icelandic DDM N 64° 08,796\' V 21° 56,556\'',
        'Icelandic DD 64.1466° N, 21.9426° V',
        'geo:64.1466,-21.9426',
        'https://maps.google.com/?q=64.1466,-21.9426',
        'https://www.google.com/maps/@64.1466,-21.9426,15z',
        '64°08\'47.8"N 21°56\'33.4"W',
        '64,1466; -21,9426',
        'lat: 64.1466, lon: -21.9426'
      ];
      for (const s of samples) {
        const scrubbed = env.dev.privacy.scrubReportCoords(s);
        assert.ok(!/64[.,]1466|21[.,]9426|64°\s*08|21°\s*56/.test(scrubbed), `Client scrubReportCoords leaked coordinates from "${s}" -> "${scrubbed}"`);
      }
      const sanitized = env.dev.privacy.sanitizeBugReportPayload({
        version: 'v1.26.2',
        lang: 'en',
        mode: 'outdoor',
        note: 'Bug at 64° 08.796\' N, 21° 56.556\' W',
        lat: 64.1466,
        lon: -21.9426,
        coords: [64.1466, -21.9426],
        extraSecret: 'must-be-dropped'
      });
      assert.equal('lat' in sanitized, false, 'Raw lat field must be stripped by allowlist');
      assert.equal('lon' in sanitized, false, 'Raw lon field must be stripped by allowlist');
      assert.equal('coords' in sanitized, false, 'Raw coords field must be stripped by allowlist');
      assert.equal('extraSecret' in sanitized, false, 'Unknown fields must be stripped by allowlist');
      assert.ok(!/64°\s*08|21°\s*56/.test(sanitized.note), 'DDM coordinates inside allowlisted payload must be scrubbed');

      // Verify Cloudflare Worker scrubCoordinates matches the same guarantees
      const workerSrc = fs.readFileSync(path.resolve(__dirname, '..', 'cloudflare', 'bug-report-worker.js'), 'utf8');
      const fnMatch = workerSrc.match(/function scrubCoordinates\(text\)\s*\{[\s\S]*?\n\}/);
      assert.ok(fnMatch, 'Worker must define scrubCoordinates');
      const workerScrub = new Function(`${fnMatch[0]}; return scrubCoordinates;`)();
      for (const s of samples) {
        const wScrubbed = workerScrub(s);
        assert.ok(!/64[.,]1466|21[.,]9426|64°\s*08|21°\s*56/.test(wScrubbed), `Worker scrubCoordinates leaked coordinates from "${s}" -> "${wScrubbed}"`);
      }
    } finally { env.cleanup(); }
  });

  it('replaces sw.js offline audio packs per-pack without deleting valid older language packs and rejects corrupt JSON replacements', async () => {
    const vm = require('node:vm');
    const swSrc = fs.readFileSync(path.resolve(__dirname, '..', 'sw.js'), 'utf8');
    const store = new Map();
    const getOrCreateCache = (name) => {
      if (!store.has(name)) store.set(name, new Map());
      const bucket = store.get(name);
      return {
        put: async (req, res) => { bucket.set(typeof req === 'string' ? req : req.url, res); },
        match: async (req) => {
          const key = typeof req === 'string' ? req : req.url;
          if (bucket.has(key)) return bucket.get(key);
          for (const [k, v] of bucket.entries()) {
            if (k.endsWith(key.replace(/^\./, '')) || key.endsWith(k.replace(/^\./, ''))) return v;
          }
          return undefined;
        },
        delete: async (req) => {
          const key = typeof req === 'string' ? req : req.url;
          if (bucket.delete(key)) return true;
          for (const k of Array.from(bucket.keys())) {
            if (k.endsWith(key.replace(/^\./, '')) || key.endsWith(k.replace(/^\./, ''))) { bucket.delete(k); return true; }
          }
          return false;
        },
        keys: async () => Array.from(bucket.keys()).map((u) => ({ url: u })),
        addAll: async () => {}
      };
    };
    const makeResp = (body, status = 200) => ({
      ok: status >= 200 && status < 300,
      status,
      clone() { return makeResp(body, status); },
      json: async () => JSON.parse(body),
      text: async () => body
    });
    const listeners = {};
    let fetchImpl = async () => makeResp('{}', 500);
    const swCtx = {
      self: {
        location: { origin: 'https://kelipeli.github.io', href: 'https://kelipeli.github.io/hljodleit/sw.js' },
        addEventListener: (ev, fn) => { listeners[ev] = fn; },
        skipWaiting: async () => {},
        clients: { claim: async () => {} }
      },
      caches: {
        open: async (n) => getOrCreateCache(n),
        keys: async () => Array.from(store.keys()),
        delete: async (n) => store.delete(n),
        match: async (req) => {
          for (const name of store.keys()) {
            const hit = await getOrCreateCache(name).match(req);
            if (hit) return hit;
          }
          return undefined;
        }
      },
      fetch: (req) => fetchImpl(req),
      URL,
      Response: function (b, init) { return makeResp(b, (init && init.status) || 200); }
    };
    vm.runInNewContext(swSrc, swCtx);

    // Seed an older audio cache with valid sfx + valid Icelandic language pack
    const oldCacheName = 'hljodleit-audio-v0';
    const oldCache = getOrCreateCache(oldCacheName);
    await oldCache.put('https://kelipeli.github.io/hljodleit/audio_sfx.json', makeResp(JSON.stringify({ sfx: { cricket: 'AAA' } })));
    await oldCache.put('https://kelipeli.github.io/hljodleit/audio_is.json', makeResp(JSON.stringify({ tts: { 'is|sys|start': 'BBB' } })));

    const dispatchFetch = async (url) => {
      let respPromise = null;
      listeners.fetch({
        request: { url, method: 'GET', mode: 'cors' },
        respondWith: (p) => { respPromise = p; }
      });
      return respPromise;
    };

    // 1. Fetching new audio_sfx.json must NOT delete audio_is.json from the older audio cache
    fetchImpl = async () => makeResp(JSON.stringify({ sfx: { cricket: 'NEW_SFX' } }));
    const sfxRes = await dispatchFetch('https://kelipeli.github.io/hljodleit/audio_sfx.json');
    assert.equal((await sfxRes.json()).sfx.cricket, 'NEW_SFX');
    assert.ok(store.has(oldCacheName), 'Older audio cache must remain while audio_is.json is still needed');
    const keptIs = await oldCache.match('https://kelipeli.github.io/hljodleit/audio_is.json');
    assert.ok(keptIs, 'Updating audio_sfx.json must NEVER delete the older valid audio_is.json pack');

    // 2. Corrupt/wrong-language OR empty-clip network replacement for audio_is.json must be rejected and fall back to valid cached audio_is.json
    fetchImpl = async () => makeResp(JSON.stringify({ tts: { 'en|sys|start': 'WRONG_LANG' } }));
    const fallbackIs = await dispatchFetch('https://kelipeli.github.io/hljodleit/audio_is.json');
    assert.equal((await fallbackIs.json()).tts['is|sys|start'], 'BBB', 'Corrupt/wrong-language replacement must fall back to valid cached pack');

    fetchImpl = async () => makeResp(JSON.stringify({ tts: { 'is|sys|start': '' } }));
    const fallbackEmpty = await dispatchFetch('https://kelipeli.github.io/hljodleit/audio_is.json');
    assert.equal((await fallbackEmpty.json()).tts['is|sys|start'], 'BBB', 'Empty-recording language pack must be rejected and retain valid cached pack');

    // 3. Valid replacement for audio_is.json replaces old entry and cleans up empty older cache
    fetchImpl = async () => makeResp(JSON.stringify({ tts: { 'is|sys|start': 'NEW_IS' } }));
    const newIs = await dispatchFetch('https://kelipeli.github.io/hljodleit/audio_is.json');
    assert.equal((await newIs.json()).tts['is|sys|start'], 'NEW_IS');
    assert.equal(store.has(oldCacheName), false, 'Older audio cache should be deleted once all of its packs are replaced');
  });

  it('stabilisation audit: enforces practice boundary safety (is/en/da), authoritative objective agreement, Adventure multi-stage, Movement walking bounds, Spatial Memory recall, Selective Listening solo, Near/Far replay, and generalised Ch2-Ch5 Storybook', async () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      const emitSteps = (count) => {
        for (let s = 0; s < count; s++) {
          for (let f = 0; f < 30; f++) {
            env.dev.advanceTime(17);
            const az = 9.81 + (f < 10 ? 3.8 * Math.sin((f / 10) * Math.PI) : (f < 20 ? -2.2 * Math.sin(((f - 10) / 10) * Math.PI) : 0));
            env.window.dispatchEvent({
              type: 'devicemotion',
              accelerationIncludingGravity: { x: 0, y: 0, z: az },
              rotationRate: { alpha: 0, beta: 0, gamma: 0 }
            });
          }
        }
      };

      // 1. Practice boundary safety across all 3 languages (no JS source code, Resume blocked until safe restart)
      doc.getElementById('chkSrMode').checked = true;
      doc.getElementById('chkSrMode').dispatchEvent({ type: 'change', target: doc.getElementById('chkSrMode') });
      for (const lang of ['is', 'en', 'da']) {
        doc.getElementById('langSelect').value = lang;
        doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
        doc.getElementById('indoorRadiusSlider').value = '5';
        doc.getElementById('indoorRadiusSlider').dispatchEvent({ type: 'input', target: doc.getElementById('indoorRadiusSlider') });
        env.dev.learning.openHub();
        assert.equal(env.dev.learning.startExercise('find_home', 'learn'), true);
        env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: 0, _forceSimGyro: true });
        emitSteps(12); // ~6.2m > 5m boundary
        const st = env.dev.learning.getState();
        assert.equal(st.boundarySuspended, true, `${lang}: exceeding 5m boundary must suspend exercise`);
        assert.equal(st.paused, true);
        const srText = doc.getElementById('srLive').textContent;
        assert.ok(srText.length > 10 && !/=>|\$\{|function\b|undefined/.test(srText), `${lang}: #srLive must announce clean localized safety message, got "${srText}"`);
        // Resume must NOT bypass boundary safety recovery
        env.dev.learning.resume();
        assert.equal(env.dev.learning.getState().paused, true, `${lang}: Resume must never bypass boundary recovery`);
        assert.equal(env.dev.learning.getState().boundarySuspended, true);
        // Safe restart button clears boundary and restarts cleanly
        const btnSafe = doc.getElementById('btnExBoundarySafeRestart');
        assert.ok(btnSafe, `${lang}: safe restart recovery button must exist`);
        btnSafe.click();
        assert.equal(env.dev.learning.getState().boundarySuspended, false);
        assert.equal(env.dev.learning.getState().paused, false);
        env.dev.learning.exit();
        assert.equal(env.dev.learning.getState().scheduledTimers, 0, `${lang}: exiting must leave 0 active timers`);
      }

      // 2. Authoritative getCurrentPracticeObjective agreement across turns (find_home & near_far)
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      env.dev.learning.openHub();
      env.dev.learning.startExercise('find_home', 'learn');
      env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: 0, _forceSimGyro: true });
      emitSteps(3); // walked north -> Home Base is behind (~180 deg)
      let obj = env.dev.learning.getObjective();
      assert.ok(Math.abs(obj.relDeg) >= 150, `Facing north after walking north, Home Base must be behind (got ${obj.relDeg})`);
      doc.getElementById('btnExHint').click();
      assert.ok(/behind|6 o'clock/i.test(doc.getElementById('srLive').textContent), `Hint must agree Home Base is behind, got "${doc.getElementById('srLive').textContent}"`);
      // Turn 180 deg -> Home Base is straight ahead
      env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: 180, _forceSimGyro: true });
      obj = env.dev.learning.getObjective();
      assert.ok(Math.abs(obj.relDeg) <= 20, `Facing south after walking north, Home Base must be ahead (got ${obj.relDeg})`);
      env.dev.learning.exit();

      // Near/Far hint gives distance cue explanation rather than clock direction
      env.dev.learning.openHub();
      env.dev.learning.startExercise('near_far', 'learn');
      doc.getElementById('btnExHint').click();
      assert.ok(/closer|louder|reverb/i.test(doc.getElementById('srLive').textContent), `Near/Far hint must explain distance cues, got "${doc.getElementById('srLive').textContent}"`);
      // Rapid Replay cancels previous comparison timer (no accumulation)
      doc.getElementById('btnExReplay').click();
      doc.getElementById('btnExReplay').click();
      await new Promise((r) => setTimeout(r, 20));
      assert.ok(env.dev.learning.getState().scheduledTimers <= 1, 'Repeated Near/Far Replay must cancel prior timer instead of accumulating');
      env.dev.learning.exit();

      // 3. Practice Adventure blocks 0-step and 1-short-step false completion at 2m minimum room size
      doc.getElementById('indoorRadiusSlider').value = '2.0';
      doc.getElementById('indoorRadiusSlider').dispatchEvent({ type: 'input', target: doc.getElementById('indoorRadiusSlider') });
      env.dev.learning.openHub();
      assert.equal(env.dev.learning.startExercise('practice_adventure', 'learn'), true);
      env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: 0, _forceSimGyro: true });
      assert.equal(env.dev.learning.evaluateAttempt({ confirmAdventure: true }), false, '0-step Confirm must not complete adventure');
      emitSteps(1); // ~0.52m
      assert.equal(env.dev.learning.evaluateAttempt({ confirmAdventure: true }), false, '1 short step must not complete full rescue');
      assert.equal(env.dev.learning.getState().phase === 'done', false);
      env.dev.learning.exit();

      // 4. Spatial Memory blocks early Confirm during memorize, rejects 110-deg error, and completes when aligned
      doc.getElementById('indoorRadiusSlider').value = '5.0';
      doc.getElementById('indoorRadiusSlider').dispatchEvent({ type: 'input', target: doc.getElementById('indoorRadiusSlider') });
      env.dev.learning.openHub();
      env.dev.learning.startExercise('spatial_memory', 'learn');
      assert.equal(env.dev.learning.getState().phase, 'memorize');
      assert.equal(env.dev.learning.evaluateAttempt({ confirmMemory: true }), false, 'Confirm during memorize must be rejected');
      // Pause during memorize and resume -> must re-arm recall timer cleanly (wait for 2.2s audio + 1.2s silent delay)
      env.dev.learning.pause();
      env.dev.learning.resume();
      await new Promise((r) => setTimeout(r, 20));
      env.dev.advanceTime(4200);
      assert.equal(env.dev.learning.getState().phase, 'recall', 'Resuming memorize must transition to recall after audio finishes + memory delay');
      // Confirm while misaligned by ~110 deg -> must NOT complete
      const targetDeg = env.dev.learning.getState().targetDirectionDeg;
      env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: (targetDeg + 110) % 360, _forceSimGyro: true });
      assert.equal(env.dev.learning.evaluateAttempt({ confirmMemory: true }), false, '110-deg error must not mark Spatial Memory completed');
      // Align accurately -> completes
      env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: targetDeg, _forceSimGyro: true });
      assert.equal(env.dev.learning.evaluateAttempt({ confirmMemory: true }), true, 'Aligned recall must complete Spatial Memory');
      env.dev.learning.exit();

      // 5. Selective Listening solo cancels distractor timers so ONLY target plays
      env.dev.learning.openHub();
      env.dev.learning.startExercise('selective_listening', 'learn');
      env.dev.learning.clearPlayedSounds();
      const soloBtn = Array.from(doc.getElementById('learningExActions').children).find((b) => /alone/i.test(b.textContent));
      assert.ok(soloBtn, 'Hear target creature alone button must exist');
      soloBtn.click();
      env.dev.advanceTime(1200); // before 1600ms mixed-loop resume
      const soloPlayed = env.dev.learning.getPlayedSounds();
      assert.equal(soloPlayed.some((p) => p.creatureId !== 'cricket'), false, `Solo window must not play distractors, got ${JSON.stringify(soloPlayed)}`);
      env.dev.learning.exit();

      // 6. Generalised Interactive Storybook for Chapters 2-5 (temp fixture, not published)
      env.dev.story.recordHomecoming(['cricket', 'frog', 'owl', 'fox', 'puffin'], { fromTutorial: false });
      const ch2Fixture = {
        id: 'ch2',
        titles: { is: 'Kafli 2 prufa', en: 'Chapter 2 Fixture', da: 'Kapitel 2 test' },
        descriptions: { is: 'Lýsing 2', en: 'Interactive Ch2 desc', da: 'Beskrivelse 2' },
        events: [
          { type: 'dialogue', clip: 'ch1_narr_01' },
          { type: 'choice', id: 'ch2_choice', prompt: { is: 'Veldu', en: 'Pick a path', da: 'Vælg' }, options: [
            { id: 'opt_a', label: { is: 'A', en: 'Path A', da: 'Vej A' }, events: [{ type: 'dialogue', clip: 'intro_pip_01' }] },
            { id: 'opt_b', label: { is: 'B', en: 'Path B', da: 'Vej B' }, events: [{ type: 'dialogue', clip: 'intro_pip_02' }] }
          ] },
          { type: 'end' }
        ]
      };
      env.dev.story.setTempScene('ch2', ch2Fixture);
      assert.equal(env.dev.story.openScene('ch2', { autoPlay: false }), true, 'Generalised story player must open interactive Chapter 2');
      let cg = 0;
      while (!env.dev.story.getState().waitingChoice && cg < 20) { env.dev.story.stepForward(); cg++; }
      assert.equal(env.dev.story.getState().waitingChoice, true, 'Interactive Chapter 2 must pause at choice');
      assert.equal(env.dev.story.choose('opt_a'), true);
      while (!env.dev.story.getState().completed && cg < 40) { env.dev.story.stepForward(); cg++; }
      assert.equal(env.dev.story.getState().completed, true);
      assert.ok(env.dev.story.getProgress().completedChapters.includes('ch2'), 'Completing ch2 must persist ch2 completion');
      env.dev.story.close();
      env.dev.story.setTempScene('ch2', null); // clean up temp fixture
    } finally { env.cleanup(); }
  });

  it('v1.26.4 audit: verifies stationary hold, consecutive reference headings, authoritative boundary Repeat, cumulative displacement, sensor watchdog, audio-completion timing, Web Crypto SW SHA check, independent story bookmarks, strict privacy payload, and 30-session leak freedom', async () => {
    const env = createGameEnv();
    try {
      const doc = env.document;
      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      doc.getElementById('chkSrMode').checked = true;
      doc.getElementById('chkSrMode').dispatchEvent({ type: 'change', target: doc.getElementById('chkSrMode') });

      const emitStationaryPackets = (count, dtMs = 100) => {
        for (let i = 0; i < count; i++) {
          env.dev.advanceTime(dtMs);
          env.window.dispatchEvent({
            type: 'devicemotion',
            accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 },
            rotationRate: { alpha: 0, beta: 0, gamma: 0 }
          });
        }
      };

      // Journey 1: Stationary hold detection (turn accurately, then send purely stationary packets -> completes!)
      env.dev.learning.openHub();
      env.dev.learning.startExercise('turn_to_sound', 'learn');
      await new Promise((r) => setTimeout(r, 25));
      const tDeg1 = env.dev.learning.getState().targetDirectionDeg;
      env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: 0, _forceSimGyro: true });
      env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: tDeg1, _forceSimGyro: true });
      emitStationaryPackets(16, 100); // 1.6s of purely stationary packets (0 rotation!)
      assert.equal(env.dev.learning.getState().phase, 'done', 'Stationary valid sensor packets while aligned must complete Turn to Sound');
      // Practise Again must focus a surviving element (never document.body) and reset Pause button label
      doc.getElementById('btnExDoneAgain').click();
      assert.notEqual(doc.activeElement, doc.body, 'Practise Again must not leave focus on document.body');
      assert.equal(doc.getElementById('btnExPause').textContent, 'Pause practice', 'Pause button must read Pause practice when running');

      // Journey 2: Reference heading consistency between consecutive attempts (6 o'clock -> turn 180 -> next attempt uses 180 as reference!)
      env.dev.learning.exit();
      env.dev.learning.openHub();
      env.dev.learning.startExercise('clock_directions', 'learn');
      env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: 180, _forceSimGyro: true });
      env.dev.learning.nextAttempt();
      const clockSt = env.dev.learning.getState();
      const expectedTarget = (180 + (clockSt.targetClock === 12 ? 0 : (clockSt.targetClock * 30 <= 180 ? clockSt.targetClock * 30 : clockSt.targetClock * 30 - 360)) + 360) % 360;
      assert.equal(Math.round(clockSt.targetDirectionDeg), Math.round(expectedTarget), 'Subsequent Clock Directions attempt must reference current practice heading (180), not frozen 0');
      env.dev.learning.exit();

      // Journey 3: Boundary recovery authoritative Repeat Instructions (never repeats walking instructions)
      doc.getElementById('indoorRadiusSlider').value = '5';
      doc.getElementById('indoorRadiusSlider').dispatchEvent({ type: 'input', target: doc.getElementById('indoorRadiusSlider') });
      env.dev.learning.openHub();
      env.dev.learning.startExercise('find_home', 'learn');
      env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: 0, _forceSimGyro: true });
      for (let s = 0; s < 12; s++) {
        for (let f = 0; f < 30; f++) {
          env.dev.advanceTime(17);
          const az = 9.81 + (f < 10 ? 3.8 * Math.sin((f / 10) * Math.PI) : (f < 20 ? -2.2 * Math.sin(((f - 10) / 10) * Math.PI) : 0));
          env.window.dispatchEvent({ type: 'devicemotion', accelerationIncludingGravity: { x: 0, y: 0, z: az }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
        }
      }
      assert.equal(env.dev.learning.getState().boundarySuspended, true);
      doc.getElementById('btnExRepeat').click();
      assert.ok(/safety|boundary|paused/i.test(doc.getElementById('srLive').textContent), `Repeat during boundary recovery must repeat safety message, got "${doc.getElementById('srLive').textContent}"`);
      doc.getElementById('btnExBoundarySafeRestart').click();
      assert.notEqual(doc.activeElement, doc.body, 'Boundary safe restart must move focus to a surviving element');
      env.dev.learning.exit();

      // Journey 4: Cumulative physical displacement preserved across walking challenges
      doc.getElementById('indoorRadiusSlider').value = '2.5';
      doc.getElementById('indoorRadiusSlider').dispatchEvent({ type: 'input', target: doc.getElementById('indoorRadiusSlider') });
      env.dev.learning.openHub();
      env.dev.learning.startExercise('find_home', 'learn');
      env.window.dispatchEvent({ type: 'deviceorientation', webkitCompassHeading: 0, _forceSimGyro: true });
      // Walk 3 steps (~1.6m) without returning home
      for (let s = 0; s < 3; s++) {
        for (let f = 0; f < 30; f++) {
          env.dev.advanceTime(17);
          const az = 9.81 + (f < 10 ? 3.8 * Math.sin((f / 10) * Math.PI) : (f < 20 ? -2.2 * Math.sin(((f - 10) / 10) * Math.PI) : 0));
          env.window.dispatchEvent({ type: 'devicemotion', accelerationIncludingGravity: { x: 0, y: 0, z: az }, rotationRate: { alpha: 0, beta: 0, gamma: 0 } });
        }
      }
      const displacedBefore = Math.hypot(env.dev.learning.getState().practicePlayer.x, env.dev.learning.getState().practicePlayer.y);
      assert.ok(displacedBefore >= 1.2);
      // Starting another walking attempt without returning home must NOT silently reset (x, y) to (0, 0)
      env.dev.learning.nextAttempt();
      assert.equal(env.dev.learning.getState().phase, 'need_safe_origin', 'Attempting another walking exercise while displaced near edge must prompt for confirmed safe origin');
      env.dev.learning.exit();

      // Journey 7: Near or Far blocks answering before both recordings finish
      env.dev.learning.openHub();
      env.dev.learning.startExercise('near_far', 'learn');
      assert.equal(env.dev.learning.evaluateAttempt({ nearChoiceIdx: 0 }), false, 'Near or Far must reject immediate answer before both sounds complete');
      env.dev.learning.exit();

      // Journey 8: Independent Storybook bookmarks (teaser/intro never overwrites unfinished Chapter 1 checkpoint)
      env.dev.story.recordHomecoming(['cricket'], { fromTutorial: false });
      env.dev.story.openScene('ch1', { autoPlay: false });
      let g = 0;
      while (!env.dev.story.getState().waitingChoice && g < 120) { env.dev.story.stepForward(); g++; }
      env.dev.story.choose('knock_back');
      env.dev.story.close();
      // Now listen to Chapter 2 teaser to completion
      env.dev.story.openScene('ch2_teaser', { autoPlay: false });
      let tg = 0;
      while (!env.dev.story.getState().completed && tg < 40) { env.dev.story.stepForward(); tg++; }
      env.dev.story.close();
      const progAfterTeaser = env.dev.story.getProgress();
      assert.equal(progAfterTeaser.checkpoint && progAfterTeaser.checkpoint.sceneId, 'ch1', 'Listening to teaser must NOT overwrite unfinished Chapter 1 bookmark');
      assert.equal(progAfterTeaser.checkpoint && progAfterTeaser.checkpoint.branchId, 'knock_back', 'Chapter 1 branch bookmark must survive teaser playback');

      // Journey 10: Strict reporting privacy allowlist (zero private room names, zero encoded share URLs, zero raw coordinates)
      const sanitizedShare = env.dev.privacy.sanitizeBugReportPayload({
        version: 'v1.26.4',
        lang: 'en',
        mode: 'indoor',
        note: 'Room "Keli Living Room" https://kelipeli.github.io/hljodleit/?share=eyJsYXQiOjY0LjE0LCJsb24iOi0yMS45NH0=',
        diagnostics: 'room: saved "Keli Living Room" 3.0x4.0m'
      });
      const outJson = JSON.stringify(sanitizedShare);
      assert.equal(outJson.includes('Keli Living Room'), false, 'Private room name must never appear in outgoing report payload');
      assert.equal(outJson.includes('eyJsYXQi'), false, 'Encoded map-sharing token must never appear in outgoing report payload');
      assert.equal(outJson.includes('https://'), false, 'Unrestricted URLs must never appear in outgoing report payload');

      // Section 12: Web Crypto SHA-256 verification in sw.js rejects outdated pack with same key count
      const vm = require('node:vm');
      const cryptoNode = require('node:crypto');
      const swSrcBase = fs.readFileSync(path.resolve(__dirname, '..', 'sw.js'), 'utf8');
      const goodPackBody = JSON.stringify({ tts: { 'en|story|ch1_pip_09': 'G'.repeat(80) } });
      const badPackBody = JSON.stringify({ tts: { 'en|story|ch1_pip_09': 'B'.repeat(80) } });
      const goodSha = cryptoNode.createHash('sha256').update(goodPackBody).digest('hex');
      const swWithMeta = swSrcBase.replace(
        'const AUDIO_PACK_META = {};',
        `const AUDIO_PACK_META = ${JSON.stringify({ 'audio_en.json': { minKeys: 1, sha256: goodSha } })};`
      );
      const swStore = new Map();
      const getCache = (n) => {
        if (!swStore.has(n)) swStore.set(n, new Map());
        const b = swStore.get(n);
        return {
          put: async (req, res) => b.set(typeof req === 'string' ? req : req.url, res),
          match: async (req) => b.get(typeof req === 'string' ? req : req.url),
          delete: async (req) => b.delete(typeof req === 'string' ? req : req.url),
          keys: async () => Array.from(b.keys()).map((u) => ({ url: u })),
          addAll: async () => {}
        };
      };
      const mkResp = (body, status = 200) => ({
        ok: status >= 200 && status < 300,
        status,
        clone() { return mkResp(body, status); },
        json: async () => JSON.parse(body),
        text: async () => body,
        arrayBuffer: async () => new TextEncoder().encode(body).buffer
      });
      const swListeners = {};
      let swFetch = async () => mkResp(badPackBody);
      vm.runInNewContext(swWithMeta, {
        self: { location: { origin: 'https://kelipeli.github.io', href: 'https://kelipeli.github.io/hljodleit/sw.js' }, addEventListener: (e, f) => { swListeners[e] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {} } },
        caches: { open: async (n) => getCache(n), keys: async () => Array.from(swStore.keys()), delete: async (n) => swStore.delete(n) },
        fetch: (r) => swFetch(r),
        crypto: cryptoNode.webcrypto,
        TextEncoder,
        URL,
        Response: function (b, init) { return mkResp(b, (init && init.status) || 200); }
      });
      await getCache('hljodleit-audio-old').put('https://kelipeli.github.io/hljodleit/audio_en.json', mkResp(goodPackBody));
      let pRes = null;
      swListeners.fetch({ request: { url: 'https://kelipeli.github.io/hljodleit/audio_en.json', method: 'GET', mode: 'cors' }, respondWith: (p) => { pRes = p; } });
      const delivered = await (await pRes).json();
      assert.equal(delivered.tts['en|story|ch1_pip_09'], 'G'.repeat(80), 'SW Web Crypto SHA-256 check must reject stale pack with same key count and serve valid cached pack');

      // Section 18: 30 consecutive practice sessions must leave 0 leaked timers, audio sources, or panners
      for (let i = 0; i < 30; i++) {
        env.dev.learning.openHub();
        env.dev.learning.startExercise(i % 2 === 0 ? 'turn_to_sound' : 'near_far', 'learn');
        env.dev.learning.exit();
      }
      const after30 = env.dev.learning.getState();
      assert.equal(after30.scheduledTimers, 0, '30 consecutive practice sessions must leave 0 leaked timers');
      assert.equal(after30.activeSources, 0, '30 consecutive practice sessions must leave 0 leaked audio sources');
      assert.equal(after30.activePanners, 0, '30 consecutive practice sessions must leave 0 leaked panners');
    } finally { env.cleanup(); }
  });
});

'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness');
const SpatialAudio = require('../engine/spatial-audio');
const VALID_MP3_B64 = Buffer.from([0xFF, 0xFB, 0x90, 0x64, 0x00, 0x00, 0x00, 0x00, 0x49, 0x6E, 0x66, 0x6F]).toString('base64');

function setLang(env, lang) {
  const sel = env.document.getElementById('langSelect');
  sel.value = lang;
  sel.dispatchEvent({ type: 'change', target: sel });
}

describe('SoundSeekers 2.0 — Assignment 6B: Audio Playback Reliability & Gameplay Integrity', () => {
  it('1, 2, 6, 8, 9 & 20. Blocks find_direction completion when audio is missing or before playback begins, provides accessible Retry/Exit recovery, and works in en, is, da', async () => {
    for (const lang of ['en', 'is', 'da']) {
      const env = createGameEnv({ devSim: true });
      try {
        const doc = env.document;
        setLang(env, lang);
        env.dev.learning.openHub();

        // Defect 1 reproduction: remove cricket recording -> start find_direction -> submit correct answer -> MUST NOT complete!
        env.dev.audio.setClipData('sfx', 'cricket', null);
        env.dev.learning.startExercise('find_direction', 'learn');
        await new Promise((r) => setTimeout(r, 25));

        const stMissing = env.dev.learning.getState();
        const correctKey = stMissing.targetDirKey;
        const evalBlocked = env.dev.learning.evaluateAttempt({ selectedDir: correctKey });
        assert.equal(evalBlocked, false, `[${lang}] Missing cricket audio must block evaluatePracticeAttempt`);
        assert.notEqual(env.dev.learning.getState().phase, 'done', `[${lang}] Exercise must not complete without audio`);
        assert.equal(env.dev.learning.getState().completedAttempts, 0);

        // Accessible Retry and Exit controls must be available during audio failure recovery
        const retryBtn = doc.getElementById('btnExRetryAudio');
        const exitBtn = doc.getElementById('btnExFinish');
        assert.ok(retryBtn, `[${lang}] Retry audio button must be present when required audio fails`);
        assert.ok(exitBtn, `[${lang}] Exit button (#btnExFinish) must remain available during audio recovery`);

        // 9. Repeated unsuccessful retry while audio is still missing keeps exercise blocked
        retryBtn.click();
        await new Promise((r) => setTimeout(r, 25));
        assert.equal(env.dev.learning.evaluateAttempt({ selectedDir: correctKey }), false);
        assert.notEqual(env.dev.learning.getState().phase, 'done');

        // 8 & 6. Restore cricket audio -> Retry -> playback succeeds -> correct answer now completes!
        env.dev.audio.setClipData('sfx', 'cricket', VALID_MP3_B64);
        doc.getElementById('btnExRetryAudio').click();
        await new Promise((r) => setTimeout(r, 30));
        assert.equal(env.dev.learning.evaluateAttempt({ selectedDir: env.dev.learning.getState().targetDirKey }), true, `[${lang}] After successful audio retry, valid answer must succeed`);
        assert.equal(env.dev.learning.getState().phase, 'done');
        assert.equal(env.dev.learning.getState().completedAttempts, 1);

        // Defect 2 reproduction: start a fresh attempt and submit correct answer IMMEDIATELY (synchronously, before async playback starts!)
        env.dev.learning.nextAttempt();
        const immediateKey = env.dev.learning.getState().targetDirKey;
        const immediateEval = env.dev.learning.evaluateAttempt({ selectedDir: immediateKey });
        assert.equal(immediateEval, false, `[${lang}] Submitting answer before audio playback begins must be rejected`);
        assert.notEqual(env.dev.learning.getState().phase, 'done');

        // Once playback starts asynchronously, answering succeeds
        await new Promise((r) => setTimeout(r, 30));
        assert.equal(env.dev.learning.evaluateAttempt({ selectedDir: immediateKey }), true);
        assert.equal(env.dev.learning.getState().phase, 'done');
      } finally {
        env.cleanup();
      }
    }
  });

  it('3, 4, 5 & 7. Blocks completion on failed decoding, interrupted/suspended AudioContext, and missing second sound in near_far comparison', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      env.dev.learning.openHub();

      // 3. Failed audio decoding
      const corruptB64 = Buffer.from('BAD!corrupt_sfx_payload').toString('base64');
      env.dev.audio.setClipData('sfx', 'cricket', corruptB64);
      env.dev.learning.startExercise('find_direction', 'learn');
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.learning.evaluateAttempt({ selectedDir: env.dev.learning.getState().targetDirKey }), false, 'Failed decoding must block completion');
      assert.notEqual(env.dev.learning.getState().phase, 'done');
      env.dev.audio.setClipData('sfx', 'cricket', VALID_MP3_B64);

      // 4. Interrupted AudioContext (cannot resume)
      const ctx = env.audioContexts[0];
      const origResume = ctx.resume.bind(ctx);
      ctx.state = 'interrupted';
      ctx.resume = async () => { ctx.state = 'interrupted'; };
      env.dev.learning.startExercise('find_direction', 'learn');
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.learning.evaluateAttempt({ selectedDir: env.dev.learning.getState().targetDirKey }), false, 'Interrupted AudioContext must block completion');

      // 5. Suspended AudioContext (cannot resume)
      ctx.state = 'suspended';
      ctx.resume = async () => { ctx.state = 'suspended'; };
      env.dev.learning.startExercise('find_direction', 'learn');
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(env.dev.learning.evaluateAttempt({ selectedDir: env.dev.learning.getState().targetDirKey }), false, 'Suspended AudioContext must block completion');

      // Restore AudioContext
      ctx.resume = origResume;
      ctx.state = 'running';

      // 7. Missing second sound in near_far comparison: first sound plays, then audio breaks before second sound
      env.dev.learning.startExercise('near_far', 'learn');
      await new Promise((r) => setTimeout(r, 30));
      // Break AudioContext before second sound fires (~2.6s later)
      ctx.state = 'interrupted';
      ctx.resume = async () => { ctx.state = 'interrupted'; };
      env.dev.advanceTime(3200, 200);
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(env.dev.learning.evaluateAttempt({ nearChoiceIdx: 0 }), false, 'Missing second sound in near_far must block choice 0');
      assert.equal(env.dev.learning.evaluateAttempt({ nearChoiceIdx: 1 }), false, 'Missing second sound in near_far must block choice 1');
      assert.notEqual(env.dev.learning.getState().phase, 'done');
      assert.ok(doc.getElementById('btnExRetryAudio') || doc.getElementById('btnExRetrySound'), 'near_far must expose Retry control on second-sound failure');
    } finally {
      env.cleanup();
    }
  });

  it('10, 11, 12, 13, 14, 15 & 16. Prevents duplicate sources, stale callbacks, leaks on exit/switch, and handles pause/resume & background/foreground cleanly', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      env.dev.learning.openHub();

      // 15. Rapid repeated playback requests must not accumulate duplicate active sources/panners
      const p1 = env.dev.learning.playCreaturePreview('cricket', { distM: 2.0, relDeg: 45, keepTimers: true });
      const p2 = env.dev.learning.playCreaturePreview('cricket', { distM: 2.0, relDeg: -45, keepTimers: true });
      const p3 = env.dev.learning.playCreaturePreview('cricket', { distM: 2.0, relDeg: 0, keepTimers: true });
      await Promise.all([p1, p2, p3]);
      assert.ok(env.dev.learning.getState().activeSources <= 1, `Rapid repeated playback must keep <=1 active source, got ${env.dev.learning.getState().activeSources}`);
      assert.ok(env.dev.learning.getState().activePanners <= 1, `Rapid repeated playback must keep <=1 active panner, got ${env.dev.learning.getState().activePanners}`);

      // 10 & 16. Cancellation during loading & cleanup on exit
      env.dev.learning.startExercise('find_direction', 'learn');
      env.dev.learning.exit();
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(env.dev.learning.getState().activeSources, 0, 'Exit must stop and clean up all active audio sources');
      assert.equal(env.dev.learning.getState().activePanners, 0, 'Exit must disconnect and clean up all active panners');
      assert.equal(env.dev.learning.getState().scheduledTimers, 0, 'Exit must clear all scheduled learning timers');

      // 11 & 12. Changing exercises during playback & stale callbacks from earlier attempts
      env.dev.learning.startExercise('near_far', 'learn');
      env.dev.learning.startExercise('find_direction', 'learn');
      // Advance time past when near_far's second sound would have fired
      env.dev.advanceTime(3000, 200);
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(env.dev.learning.getState().exerciseId, 'find_direction');
      assert.notEqual(env.dev.learning.getState().phase, 'done');

      // 13 & 14. Pause/resume and background/foreground recovery
      env.dev.learning.pause();
      assert.equal(env.dev.learning.getState().paused, true);
      assert.equal(env.dev.learning.evaluateAttempt({ selectedDir: env.dev.learning.getState().targetDirKey }), false, 'Paused exercise must reject answers');
      env.dev.learning.resume();
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(env.dev.learning.getState().paused, false);

      doc.hidden = true;
      doc.dispatchEvent({ type: 'visibilitychange' });
      assert.equal(env.dev.learning.getState().paused, true, 'Backgrounding must pause active practice exercise');
      doc.hidden = false;
      doc.dispatchEvent({ type: 'visibilitychange' });
      env.dev.learning.resume();
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(env.dev.learning.evaluateAttempt({ selectedDir: env.dev.learning.getState().targetDirKey }), true);
    } finally {
      env.cleanup();
    }
  });

  it('17, 18 & 19. Ducks both sfxBus and reverbBus consistently during speech, restores cleanly without accumulation, preserves boundary priority and spatial audio math', async () => {
    const env = createGameEnv({ devSim: true });
    try {
      const doc = env.document;
      // Start an indoor hunt so audio graph (sfxBus + reverbBus) is initialized
      const langSel = doc.getElementById('langSelect');
      langSel.value = 'en';
      langSel.dispatchEvent({ type: 'change', target: langSel });
      doc.getElementById('btnWelcomePlayNow').click();
      doc.getElementById('btnPresetRoom3').click();
      doc.getElementById('btnStartPromptIndoorGo').click();
      await new Promise((r) => setTimeout(r, 25));
      if (doc.getElementById('chkAutoAnnounce').checked) doc.getElementById('chkAutoAnnounce').click();

      const before = env.dev.audio.inspect();
      assert.ok(before.sfxBusGain > 0.9 || before.sfxBusGain === 0.28, 'Audio graph must be active');

      // Trigger speech and inspect both sfxBusGain and reverbBusGain
      doc.getElementById('btnAnnounce').click();
      env.dev.advanceTime(60, 20);
      const during = env.dev.audio.inspect();
      assert.ok(during.sfxBusGain <= 0.35, `Expected sfxBusGain ducked during speech, got ${during.sfxBusGain}`);
      assert.ok(
        typeof during.reverbBusGain === 'number' && during.reverbBusGain <= 0.35,
        `Expected reverbBusGain ducked consistently with sfxBusGain during speech, got ${during.reverbBusGain}`
      );

      // Repeated announcements must NOT accumulate attenuation
      doc.getElementById('btnAnnounce').click();
      env.dev.advanceTime(60, 20);
      const duringRepeat = env.dev.audio.inspect();
      assert.ok(Math.abs(duringRepeat.sfxBusGain - 0.28) < 0.05, `Repeated speech must not accumulate sfx ducking; got ${duringRepeat.sfxBusGain}`);
      assert.ok(Math.abs(duringRepeat.reverbBusGain - 0.28) < 0.05, `Repeated speech must not accumulate reverb ducking; got ${duringRepeat.reverbBusGain}`);

      // Finish speech (both recorded Web Audio TTS sources and SpeechSynthesis) -> both sfxBus and reverbBus restore smoothly to 1.0
      for (let pass = 0; pass < 4; pass++) {
        await new Promise((r) => setTimeout(r, 110));
        for (const ctx of env.audioContexts) {
          (ctx.activeBufferSources || []).slice().forEach((s) => s.finishPlayback());
        }
      }
      await new Promise((r) => setTimeout(r, 115));
      env.speechSynthesis.finishLatest();
      env.dev.advanceTime(800, 100);
      const after = env.dev.audio.inspect();
      assert.ok(after.sfxBusGain >= 0.95, `sfxBusGain must restore to ~1.0 after speech, got ${after.sfxBusGain}`);
      assert.ok(after.reverbBusGain >= 0.95, `reverbBusGain must restore to ~1.0 after speech, got ${after.reverbBusGain}`);

      // 18. Boundary crossing still triggers boundary warning priority
      env.dev.advanceTime(4500, 500);
      env.dev.sensors.walkIndoorSteps(7); // cross 3m boundary
      assert.equal(doc.getElementById('indoorBoundaryBanner').classList.contains('hidden'), false, 'Indoor boundary protection banner must remain operational');

      // 19. Existing spatial audio distance/head-shadow math remains unchanged
      const cues2m = SpatialAudio.computeDistanceCues(2.0, 3.0, true);
      assert.ok(Math.abs(cues2m.atten - 0.425) < 0.005);
      assert.ok(Math.abs(cues2m.airHz - 14346.7) < 5);
    } finally {
      env.cleanup();
    }
  });
});

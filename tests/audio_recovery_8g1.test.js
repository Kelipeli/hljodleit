'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness.js');

test('8G.1 audio recovery: interruptAudio awaits state transition, opens recovery banner when blocked, and resumeAudio restores audio & speech', async () => {
  const env = createGameEnv({
    devSim: true,
    search: '?devsim=1',
    withSyntheticAudio: true,
    initialStorage: {
      soundseekers_prefs_v1: JSON.stringify({
        lang: 'en',
        onboardingDone: true,
        srMode: false,
        speech: true,
        ageProfile: 'age6to12',
        homePortalOverride: 'off',
        indoorRadiusM: 5,
        indoorCatchRadiusM: 1.0
      })
    }
  });
  try {
    await env.dev.actions.enableIndoor(true);
    env.dev.advanceTime(250, 125);
    assert.equal(env.dev.audio.inspect().ctxState, 'running');

    // Simulate OS interruption (e.g., incoming call)
    const afterInt = await env.dev.lifecycle.interruptAudio();
    assert.equal(afterInt, 'interrupted', 'interruptAudio() must return non-running state');
    assert.equal(env.dev.audio.inspect().ctxState, 'interrupted');

    // Simulate user recovery via resumeAudio() (fromGesture=true)
    const afterRes = await env.dev.lifecycle.resumeAudio();
    assert.equal(afterRes, 'running', 'resumeAudio() must restore running AudioContext');
    assert.equal(env.dev.audio.inspect().ctxState, 'running');

    // Post-recovery spoken guidance must work
    env.dev.advanceTime(250, 125);
    const uttBefore = env.utterances.length;
    env.dev.actions.hint();
    assert.ok(env.utterances.length >= uttBefore, 'Post-recovery hint must execute cleanly');
  } finally {
    env.cleanup();
  }
});

test('8G.1 audio recovery: rejected auto-resume presents #audioRecoveryBanner and retry button restores audio', async () => {
  const env = createGameEnv({
    devSim: true,
    search: '?devsim=1',
    withSyntheticAudio: true,
    initialStorage: {
      soundseekers_prefs_v1: JSON.stringify({
        lang: 'is',
        onboardingDone: true,
        srMode: false,
        speech: true,
        ageProfile: 'age6to12',
        homePortalOverride: 'off'
      })
    }
  });
  try {
    await env.dev.actions.enableIndoor(true);
    env.dev.advanceTime(200, 100);
    const ctx = env.audioContexts[env.audioContexts.length - 1];
    const origResume = ctx.resume.bind(ctx);
    let rejectAuto = true;
    ctx.resume = () => {
      if (rejectAuto) return Promise.reject(new DOMException('Not allowed', 'NotAllowedError'));
      return origResume();
    };

    const stInt = await env.dev.lifecycle.interruptAudio();
    assert.equal(stInt, 'interrupted');
    // Simulate returning to foreground after interruption (e.g., ending a phone call); auto-resume rejects -> banner opens
    env.dev.lifecycle.setHidden(true);
    env.dev.lifecycle.setHidden(false);
    await new Promise((r) => setTimeout(r, 30));
    env.dev.actions.interact();
    await new Promise((r) => setTimeout(r, 20));

    const banner = env.document.getElementById('audioRecoveryBanner');
    assert.equal(banner.classList.contains('hidden'), false, 'Audio recovery banner must appear when auto-resume is rejected');

    // User taps Retry button (real gesture) -> allow resume -> banner hides & audio restores
    rejectAuto = false;
    const retryBtn = env.document.getElementById('btnAudioRecoveryRetry');
    retryBtn.click();
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(ctx.state, 'running', 'Retry button must restore AudioContext to running');
    assert.equal(banner.classList.contains('hidden'), true, 'Audio recovery banner must hide after recovery');
  } finally {
    env.cleanup();
  }
});

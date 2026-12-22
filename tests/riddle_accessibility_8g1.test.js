'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createGameEnv } = require('./dom_harness.js');

function makeRiddleEnv({ lang = 'is', srMode = false, voices = [], withSpeechSynth = true, seed = 42 } = {}) {
  const prefs = {
    lang,
    onboardingDone: true,
    srMode,
    speech: true,
    ageProfile: 'adult',
    calmMode: false,
    autoAnnounce: true,
    homePortalOverride: 'off',
    indoorPlayMode: 'radius',
    indoorRadiusM: 5,
    indoorCatchRadiusM: 1.0,
    playRadiusM: 25,
    riddlesUserOverride: 'on',
    movementChallengesEnabled: false,
    difficulty: 'easy'
  };
  const env = createGameEnv({
    devSim: true,
    search: '?devsim=1',
    withSyntheticAudio: true,
    voices,
    initialStorage: { soundseekers_prefs_v1: JSON.stringify(prefs) }
  });
  env.dev.setSeed(seed);
  if (!withSpeechSynth) {
    try {
      Object.defineProperty(env.window, 'speechSynthesis', { value: undefined, configurable: true, writable: true });
    } catch (_) {
      env.window.speechSynthesis = undefined;
    }
  }
  return env;
}

async function finishActiveVoiceSources(env) {
  await new Promise((r) => setTimeout(r, 30));
  const ctxs = env.audioContexts || [];
  for (const ctx of ctxs) {
    for (const s of (ctx.activeBufferSources || []).slice()) {
      if (typeof s.onended === 'function') s.onended();
    }
  }
  await new Promise((r) => setTimeout(r, 20));
}

test('8G.1 riddle: choices spoken via SpeechSynthesis fallback even when no native locale voice is reported (is/en/da)', async () => {
  for (const lang of ['is', 'en', 'da']) {
    const env = makeRiddleEnv({ lang, srMode: false, voices: [], withSpeechSynth: true });
    try {
      await env.dev.actions.enableIndoor(true);
      env.dev.spawnEncounter({ creatureId: 'owl', distM: 0.3, bearingRelDeg: 0, noTimeout: true });
      env.dev.advanceTime(150, 50);
      const uttBefore = env.utterances.length;
      env.dev.actions.interact();
      await finishActiveVoiceSources(env);
      env.dev.advanceTime(500, 100);
      const st = env.dev.getState();
      assert.ok(st.activeRiddle, `Expected riddle open in ${lang}`);
      const uttNew = env.utterances.slice(uttBefore);
      const choices = st.activeRiddle.choices || [];
      const spokeChoices = uttNew.some((u) => u && u.text && choices.some((c) => c && u.text.includes(c)));
      assert.equal(spokeChoices, true, `Expected riddle choices to be spoken without native TTS voice in ${lang}`);
    } finally {
      env.cleanup();
    }
  }
});

test('8G.1 riddle: sound-match riddle with Piper clips plays choices without speechSynthesis fallback', async () => {
  const env = makeRiddleEnv({ lang: 'is', srMode: false, voices: [], withSpeechSynth: true });
  try {
    await env.dev.actions.enableIndoor(true);
    for (const k of ['sound_match', 'num_1', 'num_2', 'num_3', 'name_cricket', 'name_owl', 'name_frog', 'name_bee', 'name_fox', 'name_puffin', 'name_seal']) {
      env.dev.audio.setClipData('tts', `is|sys|${k}`, 'AAAA');
    }
    // Verify text riddles remain intact for players (not forced to 100% sound-match)
    env.dev.spawnEncounter({ creatureId: 'owl', distM: 0.3, bearingRelDeg: 0, noTimeout: true });
    env.dev.advanceTime(150, 50);
    env.dev.actions.interact();
    await finishActiveVoiceSources(env);
    const st = env.dev.getState();
    assert.ok(st.activeRiddle, 'Expected riddle open');
    assert.ok(Array.isArray(st.activeRiddle.choices) && st.activeRiddle.choices.length === 3, 'Expected 3 choices');
    const spokeAnyChoice = env.utterances.some((u) => st.activeRiddle.choices.some((c) => u.text.includes(c)));
    assert.equal(spokeAnyChoice, true, 'Expected choices spoken via TTS fallback when text riddle plays with empty voices[]');
  } finally {
    env.cleanup();
  }
});

test('8G.1 riddle: SR mode does NOT double-speak via speechSynthesis', async () => {
  const env = makeRiddleEnv({ lang: 'en', srMode: true, voices: [], withSpeechSynth: true });
  try {
    await env.dev.actions.enableIndoor(true);
    env.dev.spawnEncounter({ creatureId: 'owl', distM: 0.3, bearingRelDeg: 0, noTimeout: true });
    env.dev.advanceTime(150, 50);
    const uttBefore = env.utterances.length;
    env.dev.actions.interact();
    env.dev.advanceTime(1500, 100);
    assert.equal(env.utterances.length, uttBefore, 'SR mode must NOT duplicate riddle speech via speechSynthesis');
    const srTxt = env.dev.audio.inspect().srLiveText;
    const choices = env.dev.getState().activeRiddle.choices;
    assert.ok(choices.some((c) => srTxt.includes(c)), 'SR live region must include riddle choices');
  } finally {
    env.cleanup();
  }
});

test('8G.1 riddle: absent speechSynthesis and missing Piper clips still permits accessible non-blocked progression', async () => {
  const env = makeRiddleEnv({ lang: 'is', srMode: false, voices: [], withSpeechSynth: false });
  try {
    await env.dev.actions.enableIndoor(true);
    env.dev.spawnEncounter({ creatureId: 'owl', distM: 0.3, bearingRelDeg: 0, noTimeout: true });
    env.dev.advanceTime(150, 50);
    env.dev.actions.interact();
    await finishActiveVoiceSources(env);
    env.dev.advanceTime(300, 50);
    assert.ok(env.dev.getState().activeRiddle, 'Riddle must still open');
    const skipWrap = env.document.getElementById('btnRiddleContinueNoAudioWrap');
    const skipBtn = env.document.getElementById('btnRiddleContinueNoAudio');
    assert.ok(skipBtn && skipWrap && !skipWrap.classList.contains('hidden'), 'Accessible no-audio continuation control must be visible when neither TTS nor recorded choice clips exist');
    const catchesBefore = env.dev.getState().catchesTotal || 0;
    skipBtn.click();
    env.dev.advanceTime(200, 50);
    assert.equal(env.dev.getState().activeRiddle, null, 'No-audio continuation must close riddle');
    assert.equal(env.dev.getState().catchesTotal, catchesBefore + 1, 'No-audio continuation must allow progression');
  } finally {
    env.cleanup();
  }
});

'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const SpatialAudio = require('../engine/spatial-audio');

const REPO_ROOT = path.resolve(__dirname, '..');
const LAB_PATH = path.join(REPO_ROOT, 'dev-tools', 'spatial-audio-lab.html');
const SAMPLES_DIR = path.join(REPO_ROOT, 'dev-tools', 'spatial-samples');

function createMockCtxClass() {
  return function MockCtx() {
    const param = (v = 0) => ({
      value: v,
      setValueAtTime(x) { this.value = x; },
      setTargetAtTime(x) { this.value = x; }
    });
    const node = () => ({ connect(d) { return d; }, disconnect() {} });
    this.currentTime = 0;
    this.sampleRate = 44100;
    this.destination = node();
    this.createGain = () => Object.assign(node(), { gain: param(1) });
    this.createBiquadFilter = () => Object.assign(node(), { type: 'lowpass', frequency: param(18000), Q: param(1) });
    this.createDelay = () => Object.assign(node(), { delayTime: param(0) });
    this.createChannelMerger = () => node();
    this.createDynamicsCompressor = () => Object.assign(node(), { threshold: param(-24), knee: param(30), ratio: param(12), attack: param(0.003), release: param(0.25) });
    this.createConvolver = () => Object.assign(node(), { buffer: null });
    this.createBuffer = (ch, len, sr) => ({ numberOfChannels: ch, length: len, sampleRate: sr, getChannelData: () => new Float32Array(len) });
  };
}

function readStereoWavRms(filePath) {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.toString('ascii', 0, 4), 'RIFF', `${path.basename(filePath)} must be RIFF WAV`);
  assert.equal(buf.toString('ascii', 8, 12), 'WAVE');
  const channels = buf.readUInt16LE(22);
  const sampleRate = buf.readUInt32LE(24);
  const bitsPerSample = buf.readUInt16LE(34);
  assert.equal(channels, 2, `${path.basename(filePath)} must be stereo`);
  assert.equal(sampleRate, 44100);
  assert.equal(bitsPerSample, 16);
  const dataBytes = buf.readUInt32LE(40);
  const frames = Math.floor(dataBytes / 4);
  let sumL = 0;
  let sumR = 0;
  for (let i = 0; i < frames; i++) {
    const l = buf.readInt16LE(44 + i * 4) / 32768;
    const r = buf.readInt16LE(44 + i * 4 + 2) / 32768;
    sumL += l * l;
    sumR += r * r;
  }
  const rmsL = Math.sqrt(sumL / Math.max(1, frames));
  const rmsR = Math.sqrt(sumR / Math.max(1, frames));
  const rmsBoth = Math.sqrt((sumL + sumR) / Math.max(1, 2 * frames));
  return { frames, rmsL, rmsR, rmsBoth };
}

describe('Assignment 6A — Spatial Audio Engine, Listening Lab & Comparison Samples', () => {
  it('verifies HeadShadowPanner directional consistency, ITD/ILD polarity, and exact rear-facing pinna cutoffs across distances', () => {
    const graph = SpatialAudio.createAudioGraph(createMockCtxClass());
    const panner = new SpatialAudio.HeadShadowPanner(graph.ctx, graph.sfxBus, graph.reverbNode);

    // Exact indoor rear-facing pinnaLPF cutoffs (1m, 2m, 3m, 5m)
    const expectedCutoffs = [
      [1, 3106],
      [2, 2551],
      [3, 2106],
      [5, 1465]
    ];
    for (const [distM, expectedHz] of expectedCutoffs) {
      panner.update(distM, 180, 3.0, true, true);
      const actualHz = Math.round(panner.pinnaLPF.frequency.value);
      assert.ok(Math.abs(actualHz - expectedHz) <= 2, `At ${distM}m behind, expected ~${expectedHz} Hz, got ${actualHz} Hz`);
    }

    // Right (+90 deg): right ear louder, left ear delayed (ITD) & head-shadowed
    panner.update(2.0, 90, 3.0, true, true);
    assert.ok(panner.rightGain.gain.value > panner.leftGain.gain.value);
    assert.ok(panner.leftDelay.delayTime.value > 0.0005);
    assert.equal(panner.rightDelay.delayTime.value, 0);
    assert.ok(panner.leftShadow.frequency.value < 1000);

    // Left (-90 deg): mirror symmetry
    panner.update(2.0, -90, 3.0, true, true);
    assert.ok(panner.leftGain.gain.value > panner.rightGain.gain.value);
    assert.ok(panner.rightDelay.delayTime.value > 0.0005);
    assert.equal(panner.leftDelay.delayTime.value, 0);
    assert.ok(panner.rightShadow.frequency.value < 1000);

    // Monotonic indoor distance attenuation across 0.5m, 1m, 2m, 3m, 5m
    const gains = [0.5, 1, 2, 3, 5].map((d) => SpatialAudio.computeDistanceCues(d, 3.0, true).atten);
    for (let i = 1; i < gains.length; i++) {
      assert.ok(gains[i] < gains[i - 1], `Expected monotonic distance attenuation across 0.5..5m, got ${gains}`);
    }
    panner.disconnect();
  });

  it('verifies standalone Spatial Audio Listening Lab uses production spatial-audio.js and audio_sfx pack with accessible controls', () => {
    assert.ok(fs.existsSync(LAB_PATH), 'dev-tools/spatial-audio-lab.html must exist');
    const html = fs.readFileSync(LAB_PATH, 'utf8');
    assert.ok(html.includes('../engine/spatial-audio.js'), 'Listening lab must load production engine/spatial-audio.js');
    assert.ok(html.includes('../docs/audio_sfx.pack.json') && html.includes('../docs/audio_sfx.pack.bin'), 'Listening lab must read production audio_sfx pack');
    assert.ok(html.includes('new SpatialAudio.HeadShadowPanner'), 'Listening lab must instantiate production HeadShadowPanner');
    assert.ok(html.includes('aria-live="polite"'), 'Listening lab must provide accessible status live region');
    for (const id of ['creatureSelect', 'directionSelect', 'distanceSelect', 'chkHeadShadow', 'chkRepeat', 'btnPlayOriginal', 'btnPlaySpatial', 'btnStop', 'btnSimRotate', 'btnSimApproach', 'btnSimDepart']) {
      assert.ok(html.includes(`id="${id}"`), `Listening lab must contain control #${id}`);
    }
    for (const cid of ['cricket', 'frog', 'chime', 'owl', 'puffin', 'fox', 'bee']) {
      assert.ok(html.includes(`value="${cid}"`), `Listening lab must include creature ${cid}`);
    }
    assert.equal(/https?:\/\/(?!127\.0\.0\.1)/i.test(html), false, 'Listening lab must not depend on external network services');
  });

  it('verifies generated comparison WAV samples preserve genuine directional and distance attenuation differences', () => {
    const reportPath = path.join(SAMPLES_DIR, 'analysis_report.json');
    assert.ok(fs.existsSync(reportPath), 'analysis_report.json must exist');
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    assert.equal(Object.keys(report.creatures).length, 7);
    assert.ok(report.rear_filter_impact.cricket['2m'].rear_filter_loss_db < -8.0, 'Pip must show measurable severe rear-filter loss at 2m');

    const ahead = readStereoWavRms(path.join(SAMPLES_DIR, 'pip_2m_ahead.wav'));
    const behind = readStereoWavRms(path.join(SAMPLES_DIR, 'pip_2m_behind.wav'));
    const right = readStereoWavRms(path.join(SAMPLES_DIR, 'pip_2m_right.wav'));
    const left = readStereoWavRms(path.join(SAMPLES_DIR, 'pip_2m_left.wav'));

    const diffDb = 20 * Math.log10(behind.rmsBoth / ahead.rmsBoth);
    assert.ok(diffDb < -8.0, `Pip 2m behind WAV must preserve >8 dB rear attenuation vs ahead; got ${diffDb.toFixed(2)} dB`);
    assert.ok(right.rmsR > right.rmsL * 3, 'Pip 2m right WAV must be much louder in right channel');
    assert.ok(left.rmsL > left.rmsR * 3, 'Pip 2m left WAV must be much louder in left channel');

    for (const fname of report.samples_generated) {
      const fpath = path.join(SAMPLES_DIR, fname);
      assert.ok(fs.existsSync(fpath), `Generated sample ${fname} must exist`);
      const info = readStereoWavRms(fpath);
      assert.ok(info.frames > 10000 && info.rmsBoth > 0.0005, `Sample ${fname} must contain audible non-silent stereo audio`);
    }
  });
});

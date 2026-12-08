'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Diagnostics = require('../game/diagnostics.js');
const RadarRenderer = require('../game/radar-renderer.js');
const Storage = require('../game/storage.js');
const Sounds = require('../game/sounds.js');
const SpatialAudio = require('../engine/spatial-audio.js');

function makeMemStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k)
  };
}

function makeMockCanvasCtx() {
  const ops = [];
  return {
    ops,
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: '',
    globalAlpha: 1,
    clearRect: () => ops.push('clearRect'),
    beginPath: () => ops.push('beginPath'),
    closePath: () => ops.push('closePath'),
    moveTo: () => {},
    lineTo: () => {},
    arc: () => ops.push('arc'),
    stroke: () => ops.push('stroke'),
    fill: () => ops.push('fill'),
    fillText: (t) => ops.push(`text:${t}`),
    strokeRect: () => ops.push('strokeRect'),
    setLineDash: () => {},
    save: () => {},
    restore: () => {},
    translate: () => {},
    rotate: () => {}
  };
}

test.describe('Game Layer Unit Tests: diagnostics, radar-renderer, indoor rooms & new sounds', () => {
  test('DiagnosticsLogger caps ring buffer and formats local report cleanly', () => {
    let now = 1500;
    const d = Diagnostics.createDiagnosticsLogger({ maxEntries: 6, nowPerf: () => now });
    for (let i = 1; i <= 10; i++) {
      now += 1000;
      d.record('gps', `fix#${i}`);
    }
    const evs = d.getEvents();
    assert.equal(evs.length, 6);
    assert.ok(evs[0].includes('fix#5'));
    assert.ok(evs[5].includes('fix#10'));
    const report = d.formatReport({
      version: 'v1.19.0', lang: 'is', ageProfile: 'adult', mode: 'gps', subMode: 'linear',
      running: true, audioState: 'running', gpsAccuracy: 6, stepGateActive: true
    });
    assert.ok(report.includes('Version: v1.19.0'));
    assert.ok(report.includes('Mode: gps (linear)'));
    assert.ok(report.includes('stepGate=true'));
    assert.ok(report.includes('Recent events (6):'));
  });

  test('RadarRenderer draws indoor mapped room, linear route, and targets onto mock 2D context', () => {
    const ctx = makeMockCanvasCtx();
    const ok = RadarRenderer.drawRadarFrame({
      radarCtx: ctx,
      radarCanvas: { width: 260, height: 260 },
      state: {
        lang: 'en',
        mode: 'indoor',
        outdoorAreaMode: 'radius',
        tutorialStep: 0,
        player: { x: 0, y: 0, heading: 0 },
        parkCenter: { x: 0, y: 0 },
        indoorRoom: { halfW: 2.5, halfL: 4.0 },
        carriedCreatures: [],
        safeSpots: [{ name: 'Rug', x: 1, y: 1, radius: 1.5 }],
        targets: [{
          x: 0, y: 2, found: false, noTimeout: true, lastRippleAt: 900,
          arch: { color: '#4ade80', icon: '', names: { en: 'Giggle Cricket' } }
        }]
      },
      nearest: null,
      activeRadiusM: 4.7,
      captureRadiusM: 1.0,
      portalRadiusM: 1.1,
      isIndoorRoomActive: true,
      isHomePortalActive: true,
      nowMs: 1000,
      cardinals: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
    });
    assert.equal(ok, true);
    assert.ok(ctx.ops.includes('clearRect'));
    assert.ok(ctx.ops.includes('strokeRect'), 'Mapped indoor room must draw rectangular outline');
    assert.ok(ctx.ops.includes('text:Giggle'));
  });

  test('Storage persists, clamps, caps (max 8), and deletes named indoor rooms', () => {
    const st = Storage.createStorage(makeMemStorage());
    for (let i = 1; i <= 10; i++) {
      st.saveIndoorRoomRecord({ id: `r${i}`, name: `Room ${i}`, widthM: 3.24, lengthM: 6.78 });
    }
    const list = st.loadSavedIndoorRooms();
    assert.equal(list.length, 8);
    assert.equal(list[0].name, 'Room 10');
    assert.equal(list[0].widthM, 3.2);
    assert.equal(list[0].lengthM, 6.8);
    st.deleteIndoorRoomRecord('r10');
    assert.equal(st.loadSavedIndoorRooms().length, 7);
  });

  test('SoundPack plays distance-reactive near chirp and optional ambient meadow breeze cleanly', () => {
    const started = [];
    const mockCtx = {
      currentTime: 0,
      sampleRate: 44100,
      createOscillator: () => ({
        type: 'sine',
        frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() { return this; },
        start() { started.push('osc'); },
        stop() {}
      }),
      createGain: () => ({
        gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() { return this; }
      }),
      createBuffer: (ch, len) => ({ getChannelData: () => new Float32Array(len) }),
      createBufferSource: () => ({
        buffer: null,
        connect() { return this; },
        start() { started.push('noise'); },
        stop() {}
      }),
      createBiquadFilter: () => ({
        type: 'bandpass',
        frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        Q: { value: 1 },
        connect() { return this; }
      })
    };
    const bus = {};
    const pack = Sounds.createSoundPack({
      audio: SpatialAudio,
      getCtx: () => mockCtx,
      getSfxBus: () => bus,
      getVoiceBus: () => bus
    });
    pack.playNearExcitementChirp(bus, 0.8);
    pack.playAmbientBreezePulse(0.5);
    assert.ok(started.includes('osc'));
    assert.ok(started.includes('noise'));
  });
});

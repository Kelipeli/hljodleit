'use strict';

/**
 * Development-only proof-of-concept demonstrating independent reuse of
 * SoundSeekers engine modules WITHOUT loading index.html, game/app.js,
 * game/content.js, game/story-content.js, game/i18n.js, or tests/dom_harness.js.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const PdrMotion = require('../engine/pdr-motion');
const TrackingConf = require('../engine/tracking-confidence');
const SpatialGeom = require('../engine/spatial-geometry');
const GpsNav = require('../engine/gps-navigator');
const AudioWorld = require('../engine/audio-world');
const SpatialAudio = require('../engine/spatial-audio');

/** Minimal Web Audio API mock constructor for headless Node.js spatial audio verification. */
function createMockAudioContextClass() {
  return function MockAudioContext() {
    const createdNodes = [];
    function makeParam(initial = 0) {
      return {
        value: initial,
        setValueAtTime(v) { this.value = v; },
        setTargetAtTime(v) { this.value = v; },
        linearRampToValueAtTime(v) { this.value = v; },
        exponentialRampToValueAtTime(v) { this.value = v; },
        cancelScheduledValues() {}
      };
    }
    function makeNode(type) {
      const node = {
        type,
        connectedTo: [],
        disconnected: false,
        connect(dest) { this.connectedTo.push(dest); return dest; },
        disconnect() { this.disconnected = true; this.connectedTo = []; }
      };
      createdNodes.push(node);
      return node;
    }
    this.state = 'running';
    this.currentTime = 0;
    this.sampleRate = 44100;
    this.destination = makeNode('destination');
    this.createdNodes = createdNodes;
    this.createGain = () => { const n = makeNode('gain'); n.gain = makeParam(1); return n; };
    this.createStereoPanner = () => { const n = makeNode('stereoPanner'); n.pan = makeParam(0); return n; };
    this.createBiquadFilter = () => {
      const n = makeNode('biquadFilter');
      n.filterType = 'lowpass';
      n.frequency = makeParam(20000);
      n.Q = makeParam(1);
      n.gain = makeParam(0);
      return n;
    };
    this.createDelay = () => { const n = makeNode('delay'); n.delayTime = makeParam(0); return n; };
    this.createChannelSplitter = () => makeNode('splitter');
    this.createChannelMerger = () => makeNode('merger');
    this.createDynamicsCompressor = () => {
      const n = makeNode('compressor');
      n.threshold = makeParam(-24);
      n.knee = makeParam(30);
      n.ratio = makeParam(12);
      n.attack = makeParam(0.003);
      n.release = makeParam(0.25);
      return n;
    };
    this.createConvolver = () => { const n = makeNode('convolver'); n.buffer = null; return n; };
    this.createBuffer = (channels, length, sampleRate) => {
      const chs = Array.from({ length: channels }, () => new Float32Array(length));
      return { numberOfChannels: channels, length, sampleRate, getChannelData(i) { return chs[i]; } };
    };
    this.createOscillator = () => {
      const n = makeNode('oscillator');
      n.frequency = makeParam(440);
      n.started = false;
      n.stopped = false;
      n.start = () => { n.started = true; };
      n.stop = () => { n.stopped = true; };
      return n;
    };
  };
}

function localMetersToSyntheticGps(x, y, origin) {
  const lat = origin.lat + (y / 111320);
  const lon = origin.lon + (x / (111320 * Math.cos((origin.lat * Math.PI) / 180)));
  return { lat, lon };
}

/** Synthesize rhythmic 60 Hz walking accelerometer samples into IndoorPdrEngine. */
function simulateWalkingSteps(pdr, { stepCount, startMs, baseStrideM = 0.50, adaptiveStride = false, headingDeg = null }) {
  const dtMs = 16.67;
  const stepPeriodMs = 560;
  let now = startMs;
  let detected = 0;
  if (typeof headingDeg === 'number') pdr.headingDeg = headingDeg;

  // Prime gravity quaternion while stationary for 120ms
  for (let i = 0; i < 8; i++) {
    now += dtMs;
    pdr.update({
      nowMs: now,
      accWithGrav: { x: 0, y: 0, z: 9.81 },
      linAcc: { x: 0, y: 0, z: 0 },
      rotationRate: { alpha: 0, beta: 0, gamma: 0 },
      polaritySign: 1,
      sensMode: 'medium',
      baseStrideM,
      adaptiveStride,
      allowGyroHeading: true
    });
  }

  const totalMs = (stepCount + 1) * stepPeriodMs + 250;
  const frames = Math.ceil(totalMs / dtMs);
  for (let i = 0; i < frames && detected < stepCount; i++) {
    now += dtMs;
    const phase = ((i * dtMs) % stepPeriodMs) / stepPeriodMs;
    const verticalBounce = Math.sin(phase * 2 * Math.PI) * 2.4;
    const res = pdr.update({
      nowMs: now,
      accWithGrav: { x: 0, y: 0, z: 9.81 + verticalBounce },
      linAcc: { x: 0, y: 0, z: verticalBounce },
      rotationRate: { alpha: 0, beta: 0, gamma: 0 },
      polaritySign: 1,
      sensMode: 'medium',
      baseStrideM,
      adaptiveStride,
      allowGyroHeading: true
    });
    if (res.step) detected += res.stepCount || 1;
  }
  return { detected, endMs: now };
}

/** Synthesize a smooth upright gyro yaw turn (deg/s) into IndoorPdrEngine. */
function simulateTurn(pdr, { deltaDeg, startMs, durationMs = 1000 }) {
  const dtMs = 20;
  const frames = Math.ceil(durationMs / dtMs);
  const rateDegPerSec = deltaDeg / (durationMs / 1000);
  let now = startMs;
  for (let i = 0; i < frames; i++) {
    now += dtMs;
    pdr.update({
      nowMs: now,
      accWithGrav: { x: 0, y: 0, z: 9.81 },
      linAcc: { x: 0, y: 0, z: 0 },
      rotationRate: { alpha: -rateDegPerSec, beta: 0, gamma: 0 },
      polaritySign: 1,
      sensMode: 'medium',
      baseStrideM: 0.50,
      adaptiveStride: false,
      allowGyroHeading: true
    });
  }
  return now;
}

describe('Assignment 5D — Independent Engine Proof-of-Concept (Zero SoundSeekers Game Dependencies)', () => {
  it('1. Indoor positioning: establishes reference, applies personal stride, walks, turns, returns, and evaluates tracking confidence', () => {
    const pdr = new PdrMotion.IndoorPdrEngine();
    const tracker = new TrackingConf.IndoorTrackingController();

    const ref0 = { x: 0, y: 0, heading: 0, parkCenter: { x: 0, y: 0 }, roomGeometry: { playMode: 'radius', radiusM: 4, room: null } };
    assert.equal(tracker.establishSession(ref0, 1000).confidence, 'reliable');

    // Walk 4 steps North at personal stride 0.50m -> ~2.0m
    const leg1 = simulateWalkingSteps(pdr, { stepCount: 4, startMs: 1000, baseStrideM: 0.50, adaptiveStride: false, headingDeg: 0 });
    assert.equal(leg1.detected, 4);
    assert.ok(Math.abs(pdr.y - 2.0) < 0.05, `Expected ~2.0m North after 4 steps of 0.50m, got y=${pdr.y}`);
    tracker.updateLiveReference({ ...ref0, x: pdr.x, y: pdr.y, heading: pdr.headingDeg });

    // Perform a 180-degree turn and walk 4 steps South back toward origin
    const afterTurnMs = simulateTurn(pdr, { deltaDeg: 180, startMs: leg1.endMs, durationMs: 1200 });
    const headingErr = Math.abs(((pdr.headingDeg - 180 + 540) % 360) - 180);
    assert.ok(headingErr < 15, `Expected heading near 180 deg after turn, got ${pdr.headingDeg}`);

    const leg2 = simulateWalkingSteps(pdr, { stepCount: 4, startMs: afterTurnMs + 200, baseStrideM: 0.50, adaptiveStride: false });
    assert.equal(leg2.detected, 4);
    assert.ok(Math.hypot(pdr.x, pdr.y) < 0.6, `Expected return near origin, got (${pdr.x.toFixed(2)}, ${pdr.y.toFixed(2)})`);

    // Pause + unobserved motion -> confirm_required -> explicit stationary confirmation
    tracker.onPause(leg2.endMs, { ...ref0, x: pdr.x, y: pdr.y, heading: pdr.headingDeg });
    tracker.onObservedMotionWhileSuspended(leg2.endMs + 500);
    assert.equal(tracker.onResume(leg2.endMs + 1000).confidence, 'confirm_required');
    assert.equal(tracker.confirmStationary(leg2.endMs + 1500).ok, true);
    assert.equal(tracker.getConfidence(), 'reliable');
  });

  it('2. Outdoor positioning: establishes GPS origin, converts lat/lon <-> local meters, filters accuracy/spikes, and follows a synthetic route', () => {
    const origin = { lat: 64.1466, lon: -21.9426 };
    const dest = localMetersToSyntheticGps(20, 15, origin);
    const back = SpatialGeom.gpsToMeters(dest.lat, dest.lon, origin);
    assert.ok(Math.abs(back.x - 20) < 0.25 && Math.abs(back.y - 15) < 0.25, 'Geographic-to-local meter projection must be accurate');

    // Lock origin
    const lock = GpsNav.filterGpsPosition({
      lat: origin.lat, lon: origin.lon, acc: 5, origin: null, originAccuracy: Infinity,
      playerX: 0, playerY: 0, playerHeading: 0, lastMoveAtMs: 0, lastTrustedObsAtMs: 0, nowMs: 1000
    });
    assert.equal(lock.action, 'lock');

    // Reject low accuracy fix (acc 95m)
    const poor = GpsNav.filterGpsPosition({
      lat: dest.lat, lon: dest.lon, acc: 95, origin: lock.origin, originAccuracy: 5,
      playerX: 0, playerY: 0, playerHeading: 0, lastMoveAtMs: 1000, lastTrustedObsAtMs: 1000, nowMs: 2500
    });
    assert.equal(poor.action, 'low_accuracy');

    // Accept valid step along synthetic linear route (North 30m, then East 30m)
    const ptNorth = localMetersToSyntheticGps(0, 8, lock.origin);
    const moved = GpsNav.filterGpsPosition({
      lat: ptNorth.lat, lon: ptNorth.lon, acc: 5, origin: lock.origin, originAccuracy: 5,
      playerX: 0, playerY: 0, playerHeading: 0, lastMoveAtMs: 1000, lastTrustedObsAtMs: 1000, nowMs: 6000,
      gateBySpeed: true, motionActive: true, recentStep: true
    });
    assert.equal(moved.action, 'move');
    assert.ok(moved.y > 0, 'Filtered GPS move must advance northward');

    const routePts = [{ x: 0, y: 0 }, { x: 0, y: 30 }, { x: 30, y: 30 }];
    const turnVertices = SpatialGeom.getPolylineTurnVertices(routePts);
    const guidance = GpsNav.evaluateLinearTrailGuidance({
      localLine: routePts, turnVertices, playerX: 0, playerY: 22, playerHeading: 0, nowMs: 8000
    });
    assert.equal(guidance.offTrail, null, 'Player on synthetic route must not trigger offTrail');
    assert.ok(guidance.upcomingTurn && guidance.upcomingTurn.isRight === true, 'Must detect upcoming right turn on synthetic route');
  });

  it('3. Spatial geometry: circular & rectangular bounds, bearing/relative angle, boundary detection, and target placement constraints', () => {
    // Bearing & relative direction: target due East (x=3, y=0), listener facing North (0 deg) -> +90 deg (right)
    const relRight = SpatialGeom.relativeAngleDeg(3, 0, 0);
    assert.equal(Math.round(relRight), 90);
    // Listener turns to face East (90 deg) -> 0 deg (straight ahead)
    assert.equal(Math.round(SpatialGeom.relativeAngleDeg(3, 0, 90)), 0);

    // Rectangular bounds check (4m x 3m room -> halfW=2.0, halfL=1.5)
    assert.equal(SpatialGeom.isInsideRectBounds(1.2, 0.8, { x: 0, y: 0 }, 2.0, 1.5, 0), true);
    assert.equal(SpatialGeom.isInsideRectBounds(2.1, 0.0, { x: 0, y: 0 }, 2.0, 1.5, 0), false);

    // Boundary evaluation via AudioWorld
    const indoorRoom = { widthM: 4, lengthM: 3, halfW: 2.0, halfL: 1.5, calibrated: true };
    assert.equal(AudioWorld.evaluatePlayerBoundary({ mode: 'indoor', indoorRoom, homeCenter: { x: 0, y: 0 }, playerX: 0.5, playerY: 0.5, activeRadiusM: 2.0 }), false);
    assert.equal(AudioWorld.evaluatePlayerBoundary({ mode: 'indoor', indoorRoom, homeCenter: { x: 0, y: 0 }, playerX: 2.2, playerY: 0.0, activeRadiusM: 2.0 }), true);

    // Spread placement stays strictly inside 3m circular play area
    const protocol = AudioWorld.computeSpreadProtocol({
      isIndoor: true, radiusM: 3.0, captureRadiusM: 1.0, count: 3
    });
    const placed = AudioWorld.computeSpreadPositions(3, { x: 0, y: 0 }, protocol, {
      isIndoor: true, activeRadiusM: 3.0, playerPos: { x: 0, y: 0 }
    });
    assert.equal(placed.length, 3);
    for (const pt of placed) {
      const d = Math.hypot(pt.x, pt.y);
      assert.ok(d <= 3.0, `Placed point (${pt.x}, ${pt.y}) must stay inside 3.0m circle`);
    }
  });

  it('4. Spatial audio: positions arbitrary sound source, updates listener position & heading, verifies directional/distance cues, and cleans up nodes', () => {
    const graph = SpatialAudio.createAudioGraph(createMockAudioContextClass());
    const ctx = graph.ctx;
    const panner = new SpatialAudio.HeadShadowPanner(ctx, graph.sfxBus, graph.reverbNode);

    // Source 2m to the listener's right (+90 deg): right ear louder & brighter than shadowed left ear
    panner.update(2.0, 90, 4.0, true, true);
    const rightGainR = panner.rightGain.gain.value;
    const rightGainL = panner.leftGain.gain.value;
    const farDistGain = panner.distGain.gain.value;
    assert.ok(rightGainR > rightGainL, `Expected right ear (${rightGainR}) louder than left ear (${rightGainL}) at +90 deg`);

    // Listener rotates to face the source (0 deg) and moves closer (0.5m)
    panner.update(0.5, 0, 4.0, true, true);
    assert.ok(Math.abs(panner.rightGain.gain.value - panner.leftGain.gain.value) < 0.05, 'Centered source must balance left and right ear gains');
    assert.ok(panner.distGain.gain.value > farDistGain, 'Closer source must have higher distance gain');

    // Source directly behind (180 deg) activates pinna low-pass filtering
    const frontPinnaHz = panner.pinnaLPF.frequency.value;
    panner.update(2.0, 180, 4.0, true, true);
    assert.ok(panner.pinnaLPF.frequency.value < frontPinnaHz, 'Behind-head source must apply lower pinna LPF cutoff');

    // Emit synthetic tone into panner input and verify clean disconnect
    SpatialAudio.playTone(ctx, panner.input, 880, 0.15, 0.25, 'sine', 0);
    panner.disconnect();
    assert.equal(panner.input.disconnected, true);
    assert.equal(panner.merger.disconnected, true);
  });

  it('5. Minimal independent application: Virtual Bell Orientation Exercise (locate bell, turn, approach, reach, return to start) with zero SoundSeekers content', () => {
    // Purely generic O&M exercise: 4m x 3m room, virtual bell at (1.5, 0.0) (due East)
    const indoorRoom = { widthM: 4, lengthM: 3, halfW: 2.0, halfL: 1.5, calibrated: true };
    const bell = { x: 1.5, y: 0.0, reachRadiusM: 0.65, reached: false };
    const pdr = new PdrMotion.IndoorPdrEngine();
    const tracker = new TrackingConf.IndoorTrackingController();
    const graph = SpatialAudio.createAudioGraph(createMockAudioContextClass());
    const ctx = graph.ctx;
    const bellPanner = new SpatialAudio.HeadShadowPanner(ctx, graph.sfxBus, graph.reverbNode);

    const startRef = {
      x: 0, y: 0, heading: 0, parkCenter: { x: 0, y: 0 },
      roomGeometry: { playMode: 'room', radiusM: 2.0, room: indoorRoom }
    };
    tracker.establishSession(startRef, 1000);

    // Step 1: Listen from origin facing North (0 deg) -> bell is at +90 deg (right ear stronger)
    let relAngle = SpatialGeom.relativeAngleDeg(bell.x - pdr.x, bell.y - pdr.y, pdr.headingDeg);
    let dist = Math.hypot(bell.x - pdr.x, bell.y - pdr.y);
    bellPanner.update(dist, relAngle, 2.5, true, true);
    assert.ok(bellPanner.rightGain.gain.value > bellPanner.leftGain.gain.value, 'Bell due East should be stronger in right ear when facing North');

    // Step 2: Turn 90 deg right (East) toward the bell
    const afterTurn1 = simulateTurn(pdr, { deltaDeg: 90, startMs: 1000, durationMs: 800 });
    relAngle = SpatialGeom.relativeAngleDeg(bell.x - pdr.x, bell.y - pdr.y, pdr.headingDeg);
    bellPanner.update(dist, relAngle, 2.5, true, true);
    assert.ok(Math.abs(relAngle) < 15, `After turning right, bell should be straight ahead; got ${relAngle.toFixed(1)} deg`);
    assert.ok(Math.abs(bellPanner.rightGain.gain.value - bellPanner.leftGain.gain.value) < 0.25, 'Left/right ear balance should center when facing the bell');

    // Step 3: Walk 3 steps (personal stride 0.50m -> ~1.5m) toward the bell while checking boundaries & confidence
    const approach = simulateWalkingSteps(pdr, { stepCount: 3, startMs: afterTurn1 + 150, baseStrideM: 0.50, adaptiveStride: false });
    assert.equal(approach.detected, 3);
    assert.equal(tracker.isMovementAllowed(), true);
    assert.equal(AudioWorld.evaluatePlayerBoundary({ mode: 'indoor', indoorRoom, homeCenter: { x: 0, y: 0 }, playerX: pdr.x, playerY: pdr.y, activeRadiusM: 2.0 }), false);
    dist = Math.hypot(bell.x - pdr.x, bell.y - pdr.y);
    assert.ok(dist <= bell.reachRadiusM, `Expected to reach virtual bell within ${bell.reachRadiusM}m, got ${dist.toFixed(2)}m`);
    bell.reached = true;
    SpatialAudio.playTone(ctx, bellPanner.input, 1046.5, 0.2, 0.3, 'sine', 0); // Virtual bell chime

    // Step 4: Turn 180 deg (West) and walk 3 steps back to the starting point (0, 0)
    const afterTurn2 = simulateTurn(pdr, { deltaDeg: 180, startMs: approach.endMs + 200, durationMs: 1200 });
    const ret = simulateWalkingSteps(pdr, { stepCount: 3, startMs: afterTurn2 + 150, baseStrideM: 0.50, adaptiveStride: false });
    assert.equal(ret.detected, 3);
    const distFromStart = Math.hypot(pdr.x, pdr.y);
    assert.ok(distFromStart <= 0.65, `Expected to return to starting point within 0.65m, got ${distFromStart.toFixed(2)}m`);

    // Step 5: Clean up audio graph and terminate session
    bellPanner.disconnect();
    tracker.terminateSession();
    assert.equal(bell.reached, true);
    assert.equal(bellPanner.merger.disconnected, true);
    assert.equal(tracker.getSnapshot().sessionActive, false);
  });
});

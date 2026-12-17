'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_PROLONGED_BACKGROUND_CONFIRM_MS,
  IndoorTrackingController
} = require('../engine/tracking-confidence');

function makeRef(x = 0, y = 0, heading = 0, radiusM = 3) {
  return {
    x,
    y,
    heading,
    parkCenter: { x: 0, y: 0 },
    roomGeometry: { playMode: 'radius', radiusM, room: null }
  };
}

describe('AudioGameEngine.TrackingConfidence — Pure State-Transition Unit Tests', () => {
  it('enforces session establishment, pause/resume, and prolonged backgrounding while paused', () => {
    const tc = new IndoorTrackingController();
    assert.equal(tc.establishSession(makeRef(0, 0, 0), 1000).confidence, 'reliable');
    assert.equal(tc.isMovementAllowed(), true);

    // Move and pause
    assert.equal(tc.updateLiveReference(makeRef(0.6, 0.8, 30)), true);
    tc.onPause(2000, makeRef(0.6, 0.8, 30));
    assert.equal(tc.getConfidence(), 'interrupted');
    assert.equal(tc.isMovementAllowed(), false);

    // Background while already paused + 120s with no sensor samples
    tc.onBackgroundEntry(3000);
    const fg = tc.onForegroundReturn(3000 + 120000);
    assert.equal(fg.hiddenDurMs, 120000);
    assert.equal(fg.state.confidence, 'confirm_required');
    assert.equal(fg.state.missingSensorCoverage, true);

    // Resuming preserves confirm_required
    const res = tc.onResume(124000);
    assert.equal(res.confidence, 'confirm_required');
    assert.equal(res.confirmationRequired, true);
    assert.equal(res.movementAllowed, false);

    // Stationary confirmation succeeds and returns preserved reference
    const confirmed = tc.confirmStationary(125000);
    assert.equal(confirmed.ok, true);
    assert.equal(confirmed.reference.x, 0.6);
    assert.equal(confirmed.reference.y, 0.8);
    assert.equal(confirmed.state.confidence, 'reliable');
    assert.equal(confirmed.state.movementAllowed, true);
  });

  it('preserves hidden movement while paused and evaluates unresolved pause movement on Restart', () => {
    const tc = new IndoorTrackingController();
    tc.establishSession(makeRef(0, 0, 0), 1000);
    tc.updateLiveReference(makeRef(0.4, 0.5, 45));

    // Pause -> unobserved motion -> direct Restart without resuming
    tc.onPause(2000, makeRef(0.4, 0.5, 45));
    tc.onObservedMotionWhileSuspended(2500);
    const rst = tc.onRestart(3000);
    assert.equal(rst.enteredConfirmation, true);
    assert.equal(rst.state.confidence, 'confirm_required');
    assert.equal(rst.state.movementAllowed, false);

    // Overlapping pause/background/foreground/restart cannot clear confirm_required
    tc.onPause(3500);
    tc.onBackgroundEntry(4000);
    tc.onForegroundReturn(5000);
    tc.onRestart(5500);
    assert.equal(tc.getConfidence(), 'confirm_required');

    // Clean pause (no motion, short duration) -> Restart restores reliable
    tc.confirmStationary(6000);
    tc.onPause(7000, makeRef(0.4, 0.5, 45));
    const cleanRst = tc.onRestart(8000);
    assert.equal(cleanRst.enteredConfirmation, false);
    assert.equal(cleanRst.state.confidence, 'reliable');
    assert.equal(cleanRst.state.movementAllowed, true);
  });

  it('preserves indoor reference across mode deactivation/restoration and rejects stationary confirmation without a valid reference', () => {
    const tc = new IndoorTrackingController();
    tc.establishSession(makeRef(0, 0, 0), 1000);
    tc.updateLiveReference(makeRef(0.65, 0.82, 55, 3));

    // Deactivate indoor mode (e.g. switch to outdoor GPS)
    tc.onModeDeactivated(2000, makeRef(0.65, 0.82, 55, 3));
    assert.equal(tc.isConfirmationRequired(), false, 'Confirmation UI must not be active outside indoor mode');
    assert.equal(tc.confirmStationary(2500).ok, false, 'Stationary confirmation must reject when mode is inactive');
    assert.equal(tc.recenterExplicit(makeRef(0, 0, 0), 2500).ok, false, 'Recenter must reject when mode is inactive');

    // Restore indoor mode without fresh center start -> restores saved reference & requires confirmation
    const restored = tc.onModeRestored(4000, {
      freshCenterStart: false,
      currentRoomGeometry: { playMode: 'radius', radiusM: 3, room: null }
    });
    assert.equal(restored.requiresConfirmation, true);
    assert.equal(restored.canConfirmStationary, true);
    assert.equal(restored.restoredReference.x, 0.65);
    assert.equal(restored.restoredReference.y, 0.82);
    assert.equal(restored.restoredReference.heading, 55);

    // If room geometry changed while away, reference is invalidated and stationary confirmation is rejected
    tc.onModeDeactivated(5000);
    const incompatible = tc.onModeRestored(6000, {
      freshCenterStart: false,
      currentRoomGeometry: { playMode: 'radius', radiusM: 5, room: null }
    });
    assert.equal(incompatible.requiresConfirmation, true);
    assert.equal(incompatible.canConfirmStationary, false);
    assert.equal(incompatible.restoredReference, null);
    assert.equal(tc.confirmStationary(6500).ok, false, 'Stationary confirmation must be rejected when reference was discarded');

    // Explicit recenter re-establishes valid reference
    const rec = tc.recenterExplicit(makeRef(0, 0, 15, 5), 7000);
    assert.equal(rec.ok, true);
    assert.equal(rec.state.confidence, 'reliable');
    assert.equal(rec.reference.x, 0);
    assert.equal(rec.reference.y, 0);
  });

  it('handles brief clean backgrounding without false prompts and terminates session cleanly', () => {
    const tc = new IndoorTrackingController();
    assert.equal(tc.prolongedBackgroundMs, DEFAULT_PROLONGED_BACKGROUND_CONFIRM_MS);
    tc.establishSession(makeRef(0, 0, 0), 1000);
    tc.onBackgroundEntry(2000, makeRef(0.2, 0.3, 10));
    const fg = tc.onForegroundReturn(4000); // 2s < 15s, no motion
    assert.equal(fg.enteredConfirmation, false);
    assert.equal(fg.state.confidence, 'reliable');

    tc.terminateSession();
    assert.equal(tc.getSnapshot().sessionActive, false);
    assert.equal(tc.getSnapshot().hasValidReference, false);
    assert.equal(tc.canConfirmStationary(), false);
  });
});

# Sensor Lifecycle

SoundSeekers 2.0 supports indoor pedestrian dead reckoning (PDR), outdoor GPS positioning, and deterministic simulation mode with strict cross-mode isolation.

## Important Safety Distinction

The game estimates movement from phone sensors. It cannot detect physical obstacles, walls, stairs, traffic, or drop-offs, and cannot guarantee physical safety. UI copy and audio prompts preserve this distinction across all three languages.

## Permission Flow (`game/play-sensors.js`)

- On iOS Safari, `DeviceMotionEvent.requestPermission()` and `DeviceOrientationEvent.requestPermission()` share a single system dialog and are therefore requested sequentially, never concurrently via `Promise.all`.
- Once both permissions are granted in a session, redundant permission awaits are skipped so subsequent Start taps keep Web Audio unlock synchronous inside the user gesture.
- If motion or orientation permissions are denied or unsupported, the game provides accessible on-screen fallback controls without stranding the player.

## Listener Ownership (`engine/sensor-provider.js` and `game/play-sensors.js`)

- `game/play-sensors.js` attaches and detaches `deviceorientationabsolute`, `deviceorientation`, and `devicemotion` through the live `SensorProvider` abstraction (`engine/sensor-provider.js`) using identity-preserved forwarder references so `removeEventListener` always matches `addEventListener`.
- Orientation listeners attach with `capture = true`, while `devicemotion` attaches with `capture = false`.
- Ownership note for injected providers: when a test or host injects a custom `deps.sensorProvider` into `PlaySensorsController`, the caller retains ownership of that provider's `dispose()` lifecycle, and handlers must be wired explicitly rather than assumed to auto-bind.
- Tilt-compensated heading updates are cached and smoothed before feeding spatial audio panning and relative-angle announcements.
- Hidden-page `devicemotion` events never move the player, advance calibration, or award steps; instead they record unobserved motion evidence in `engine/tracking-confidence.js`.

## Indoor Tracking Confidence (`engine/tracking-confidence.js`)

- Tracks whether the indoor physical reference is reliable, interrupted, or requires confirmation (`confirm_required`).
- Preserves uncertainty across overlapping interruptions (pause + backgrounding, pause + direct restart, outdoor switch + return to indoor).
- Never silently resets the physical center or marks an unresolved position reliable during mode transitions.
- While position confirmation is pending, `game/play-tick.js` suppresses misleading hunt/movement instructions, focuses the recovery heading, and blocks movement until the player explicitly confirms stationary or recenters.
- Pure watchdog patch helpers live in `engine/indoor-session.js` and are applied cleanly by `game/app.js`.
- Sensor watchdogs detect missing first samples, motion stalls, heading stalls, and cumulative gap windows.

## Outdoor GPS Positioning (`engine/gps-navigator.js` and `game/play-modes.js`)

- Outdoor mode converts WGS-84 coordinates to local meter offsets around a refined origin and applies spike rejection, speed gating, and post-interruption confirmation (requiring genuinely newer, spaced corroborating observations).
- Duplicate, stale, out-of-order, or rapid correlated bursts (such as 20 ms apart) cannot confirm large post-gap relocations.
- Uninterrupted GPS tracking rejects consecutive erroneous spikes without letting a false cluster self-promote by persisting.
- `gpsSessionSeq` and `gpsRecoveryAnnounceSeq` (fixed in Wave B/Phase 2 so increments use a getter/setter instead of `++function` producing `NaN`) guard asynchronous callbacks against stale sessions after mode changes or restarts.
- Indoor position recovery controls are strictly isolated from outdoor GPS state and dismissed whenever leaving indoor mode.

## Calibration Independence (`engine/calibration-controller.js` and `game/ui-settings.js`)

- Five-metre walking calibration measures personal stride and stores `personalStrideM` and `personalStrideSource` independently of the active preset or age profile.
- Returning to Custom restores the saved personal measurement; changing age profiles updates only automatic `age_default` strides.

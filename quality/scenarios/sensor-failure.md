# Scenario: Sensor Failure and Fallback

## Purpose
Verify safe degradation when gyroscope, accelerometer, or compass streams are noisy, missing, empty, or interrupted.

## Scenarios Covered Automatically (Simulated)
1. 0.2 deg/s gyro noise with valid 90-degree compass turn: orientation fallback drives heading accurately.
2. Stale absolute orientation (>2.5 s) with active relative orientation: smooth rebase with zero artificial heading jump.
3. Null, undefined, NaN, or dead-zero acceleration vectors: ignored without refreshing sensor health or triggering false jumps.
4. No initial sensor packets on walking or turning exercise: watchdog pauses safely after 8 s with Retry Sensors and stationary listening option.
5. Compass-only stream during walking exercise: watchdog detects missing acceleration and pauses safely.
6. Accel-only stream during turning exercise: watchdog detects missing heading and pauses safely.
7. Unsupported DeviceMotionEvent during stride calibration or room mapping: cleanly rejected without walking instructions.

## Physical-Device Verification Required
Verify iOS permission denial, Safari tab backgrounding, and real hardware gyro/compass transitions on iPhone Safari and Android Chrome.

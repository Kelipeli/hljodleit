# Audit 04: Movement Reliability and Sensor Integrity

Baseline audited: GitHub v1.26.4 (commit 4f7e3af).
Current engineering build: v1.27.2 (local, awaiting physical-device verification).

## Scope

Covers MOV-001 through MOV-011 across engine/pdr-motion.js, game/app.js, game/rules.js, and motion-lab.html.

## Summary of Findings and Resolutions

- MOV-001 (P1): Fixed gyro noise locking out orientation fallback in engine/pdr-motion.js, game/app.js, and motion-lab.html.
- MOV-002 (P1): Established authoritative session heading so stationary fallback never resets practice heading to stale main-game heading.
- MOV-003 (P1): Added freshness timeouts and smooth rebasing for absolute-to-relative orientation and orientation-to-gyro fallback.
- MOV-004 (P1): Eliminated double-counting of combined 2-step distances in updatePracticeSession and documented the strideM contract.
- MOV-005 (P1): Replaced walking-only watchdog with exercise-specific independent heading and acceleration health monitoring.
- MOV-006 (P1): Blocked motion and calibration processing while document.hidden and fixed paused_after_permission recovery.
- MOV-007 (P1): Rejected null/non-finite acceleration vectors and cleared free-fall state on invalid packets.
- MOV-008 (P1): Accepted both left and right 180-degree half-turns while preserving direction checks for 90-degree turns.
- MOV-009 (P1): Isolated practice sensor heading from outdoor GPS course-heading mode.
- MOV-010 (P2): Reset alignment hold timers on pause, backgrounding, safety recovery, and sensor loss.
- MOV-011 (P1): Rejected implausible stride calibration results before clamping and preserved previous stride.

## Automated Verification Summary (Simulated Only)

- 144/144 Turning Matrix scenarios passed with 0 false steps.
- 12/12 Walking Control Matrix scenarios passed with exact distances (1.56 m, 2.60 m, 5.20 m).
- All MOV-001 through MOV-011 integration tests passed in Node.

## Physical-Device Verification

Pending Sessions 1, 2, and 3 on real iPhone Safari and Android Chrome devices.

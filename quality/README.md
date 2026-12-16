# Hljodleit / SoundSeekers Quality Register

This directory is the permanent engineering quality register for Hljodleit / SoundSeekers.
All documents use plain screen-reader-friendly text without markdown tables or decorative symbols.

## Contents

- TESTING-PLAN.md: Automated and physical-device test strategy.
- RELEASE-READINESS.md: Current release gate status and physical-device sign-off requirements.
- KNOWN-ISSUES.md: Full register of SAF-001 through SAF-005 and MOV-001 through MOV-011 with root causes, corrections, regression tests, and remaining physical-device checks.
- PROGRESS.md: Work Package 1 completion tracker.
- DEVICE-TESTING.md: Three 10 to 15 minute physical phone testing sessions with an accessible reporting template.
- CHANGE-LOG.md: Summary of verified engineering changes by version.
- audits/04-movement.md: Movement reliability and sensor integrity audit record (MOV-001 through MOV-011).
- audits/09-indoor-safety.md: Indoor physical safety audit record (SAF-001 through SAF-005).
- scenarios/sensor-failure.md: Sensor failure and fallback test scenarios.
- scenarios/safety-recovery.md: Boundary warning and safe-origin recovery scenarios.
- scenarios/interrupted-session.md: Permission, pause, and backgrounding recovery scenarios.

## Verification Principle

Automated simulation in Node and Python verifies deterministic logic, sensor fusion math, event handlers, and state machines. Automated simulation does not constitute physical phone testing. Physical iPhone Safari and Android Chrome testing is required before Work Package 1 is marked fully accepted.

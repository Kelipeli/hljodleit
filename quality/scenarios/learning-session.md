# Scenario: Complete Learn to Play Session

Purpose: Verify that Learn the Sounds, Creature Sound Explorer, Sound Recognition Quiz, What Did I Hear, and Practise a Skill work together reliably with centralized movement readiness and screen reader safety.

Steps:
1. Open Learn to Play -> Learn the Sounds -> Essential Sounds -> Alignment chime. Verify Play, Meaning, When, and What should I do? controls all speak localized text.
2. Open Boundary warning lesson. Confirm it is clearly marked as a practice example and does not show a misleading walking practice button.
3. Open Creature Sounds -> select Melody Owl. Confirm focus stays on Melody Owl with aria-pressed="true", then press Practise Finding It. Confirm movement readiness runs first, and once turning is verified, Turn Towards a Sound uses Melody Owl (not cricket).
4. Return to Skills menu and open Turn Towards a Sound directly. Confirm Melody Owl does not leak and cricket is used cleanly.
5. Open Sound Recognition Quiz, complete all 10 questions using Next Question (no forced 1.5s auto-advance), verify locked answers and completion summary.
6. Verify What Did I Hear -> Learn More -> Back returns to What Did I Hear at the same entry.

Automated coverage: tests/wp2_learning_experience.test.js (Tests 1-40).
Physical-device verification: Pending (see quality/DEVICE-TESTING.md, WP2 Sessions 1 and 2).

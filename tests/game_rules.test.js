'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Rules = require('../game/rules.js');

test.describe('Game Layer Unit Tests: game/rules.js', () => {
  test('computes smooth Level 1..10 progression and score-to-level mapping', () => {
    const c1 = Rules.getLevelConfig(1);
    const c5 = Rules.getLevelConfig(5);
    const c6 = Rules.getLevelConfig(6);
    const c10 = Rules.getLevelConfig(10);
    assert.equal(c1.pointsRequired, 0);
    assert.equal(c5.pointsRequired, 2450);
    assert.equal(c6.pointsRequired, 3450);
    assert.ok(c10.basePoints <= 250);
    assert.equal(Rules.getLevelForScore(0), 1);
    assert.equal(Rules.getLevelForScore(350), 2);
    assert.equal(Rules.getLevelForScore(2450), 5);
    assert.equal(Rules.getLevelForScore(3450), 6);
  });

  test('adapts scoring across Under-6 (Star Tokens), 6-12 (Adventure Points), and Adult (O&M Precision)', () => {
    const rules = Rules.computeActiveLevelRules({ level: 2, difficulty: 'easy', ageProfile: 'age6to12', riddlesActive: true });
    const u6 = Rules.calculateCatchScore({ target: { elapsedSec: 10, timeLimitSec: 45 }, rules, ageProfile: 'under6' });
    assert.equal(u6.total, 0);
    assert.equal(u6.starsEarned, 1);

    const kid = Rules.calculateCatchScore({
      target: { elapsedSec: 10, timeLimitSec: 45, wrongTries: 0 },
      rules, ageProfile: 'age6to12', isFirstSpeciesDiscovery: true, effRatio: 0.95, hintsSinceLastCatch: 0, streak: 1
    });
    assert.ok(kid.total > rules.basePoints);
    assert.equal(kid.nextStreak, 2);
    assert.equal(kid.newSpeciesBonus, 50);

    const adultRules = Rules.computeActiveLevelRules({ level: 3, difficulty: 'easy', ageProfile: 'adult' });
    assert.equal(adultRules.latePolicy, 'full');
    const adult = Rules.calculateCatchScore({
      target: { elapsedSec: 99, timeLimitSec: 30, wrongTries: 0 },
      rules: adultRules, ageProfile: 'adult', difficulty: 'easy', effRatio: 0.92, hintsSinceLastCatch: 0, streak: 1
    });
    assert.equal(adult.onTime, true);
    assert.equal(adult.speedBonus, 0);
    assert.equal(adult.effPct, 92);
  });

  test('maps movement challenge hints, outdoor timers, and escapes O&M CSV reports cleanly', () => {
    assert.equal(Rules.getMismatchHintId('turn_left', 'turn_right'), 'mv_hint_left');
    assert.equal(Rules.getStallHintId('jump', 1), 'mv_hint_more_jumps');
    const gpsTime = Rules.computeTargetTimeLimit({ baseTimeSec: 25, timeScale: 1.0 }, 32, 'gps');
    assert.ok(gpsTime >= 50);

    const csv = Rules.buildOmCsv([{
      time: '12:00', level: 2, creatureId: 'owl', side: 'left', distStart: 10,
      walkedM: 11, efficiencyPct: 91, elapsedSec: 8, points: 150, mode: 'gps'
    }]);
    assert.ok(csv.includes('timestamp,level,creature_id'));
    assert.ok(csv.includes('12:00,2,owl,left,10,11,91,8,150,gps'));
    assert.equal(Rules.csvCell('a, "b"'), '"a, ""b"""');
  });
});

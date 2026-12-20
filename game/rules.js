/**
 * @module game/rules
 * Pure gameplay progression, level rules, scoring, and difficulty configuration table.
 */
(function (root) {
  'use strict';

  var LEVEL_CONFIGS = [
    { level: 1, pointsRequired: 0,    maxActive: 1, riddlesOnLevel: false, basePoints: 100, speedBonusMax: 50,  baseTimeSec: 55, graceSec: 0,  latePolicy: 'full',              respawnDelaySec: 2.5, wanderSpeed: 0,    captureScale: 1.0,  riddleTier: 'easy' },
    { level: 2, pointsRequired: 350,  maxActive: 2, riddlesOnLevel: true,  basePoints: 120, speedBonusMax: 80,  baseTimeSec: 45, graceSec: 0,  latePolicy: 'half',              respawnDelaySec: 2.5, wanderSpeed: 0.35, captureScale: 1.0,  riddleTier: 'easy' },
    { level: 3, pointsRequired: 850,  maxActive: 3, riddlesOnLevel: true,  basePoints: 150, speedBonusMax: 110, baseTimeSec: 34, graceSec: 12, latePolicy: 'grace_then_escape', respawnDelaySec: 2.2, wanderSpeed: 0.60, captureScale: 0.95, riddleTier: 'medium' },
    { level: 4, pointsRequired: 1550, maxActive: 4, riddlesOnLevel: true,  basePoints: 180, speedBonusMax: 140, baseTimeSec: 25, graceSec: 0,  latePolicy: 'escape',            respawnDelaySec: 1.6, wanderSpeed: 0.85, captureScale: 0.90, riddleTier: 'medium' },
    { level: 5, pointsRequired: 2450, maxActive: 5, riddlesOnLevel: true,  basePoints: 220, speedBonusMax: 180, baseTimeSec: 19, graceSec: 0,  latePolicy: 'escape',            respawnDelaySec: 1.2, wanderSpeed: 1.10, captureScale: 0.85, riddleTier: 'hard' }
  ];

  function getLevelConfig(lvl) {
    var levelNum = Math.max(1, Math.floor(lvl || 1));
    if (levelNum <= LEVEL_CONFIGS.length) {
      var base = LEVEL_CONFIGS[levelNum - 1];
      var next = LEVEL_CONFIGS[levelNum] ? LEVEL_CONFIGS[levelNum].pointsRequired : (2450 + (levelNum - 4) * 1000);
      return Object.assign({}, base, { nextPoints: next });
    }
    var extra = levelNum - 5;
    var pointsRequired = 2450 + extra * 1000 + Math.round((extra * (extra - 1) / 2) * 250);
    var nextExtra = extra + 1;
    var nextPoints = 2450 + nextExtra * 1000 + Math.round((nextExtra * (nextExtra - 1) / 2) * 250);
    return {
      level: levelNum,
      pointsRequired: pointsRequired,
      nextPoints: nextPoints,
      maxActive: 5,
      riddlesOnLevel: true,
      basePoints: Math.min(250, 220 + extra * 10),
      speedBonusMax: Math.min(200, 180 + extra * 5),
      baseTimeSec: Math.max(12, 19 - extra * 2),
      graceSec: 0,
      latePolicy: 'escape',
      respawnDelaySec: 1.0,
      wanderSpeed: Math.min(1.35, 1.10 + extra * 0.08),
      captureScale: 0.82,
      riddleTier: 'hard'
    };
  }

  function getLevelForScore(score) {
    var s = (typeof score === 'number' && Number.isFinite(score)) ? Math.max(0, score) : 0;
    var lvl = 1;
    while (s >= getLevelConfig(lvl).nextPoints) {
      lvl++;
    }
    return lvl;
  }

  // Provisional beta difficulty profiles — centralized for easy post-testing balancing.
  var DIFFICULTY_ORDER = Object.freeze(['easy', 'medium', 'hard']);
  var DIFFICULTY_PROFILES = {
    easy:   { wanderSpeed: 0,    maxActiveCap: 2, allowEscape: false, timeScale: 1.0  },
    medium: { wanderFloor: 0.55, maxActiveCap: 5, allowEscape: true,  timeScale: 0.90 },
    hard:   { wanderFloor: 1.05, maxActiveCap: 5, allowEscape: true,  timeScale: 0.80, captureCap: 0.80, forceEscape: true }
  };

  function isValidDifficultyId(id) {
    return typeof id === 'string' && Object.prototype.hasOwnProperty.call(DIFFICULTY_PROFILES, id);
  }

  function getDifficultyIds() {
    return DIFFICULTY_ORDER.slice();
  }

  function getDifficultyConfig(id) {
    var key = isValidDifficultyId(id) ? id : 'easy';
    return Object.assign({ id: key }, DIFFICULTY_PROFILES[key]);
  }

  function resolveRiddleDifficulty(state) {
    var s = (state && typeof state === 'object') ? state : {};
    if (isValidDifficultyId(s.riddleDifficulty)) return s.riddleDifficulty;
    return isValidDifficultyId(s.difficulty) ? s.difficulty : 'easy';
  }

  function computeActiveLevelRules(opts) {
    var o = opts || {};
    var cfg = getLevelConfig(o.level);
    var tierRank = { easy: 0, medium: 1, hard: 2 };
    var diff = isValidDifficultyId(o.difficulty) ? o.difficulty : 'easy';
    var riddleDiff = resolveRiddleDifficulty(o);
    var profile = DIFFICULTY_PROFILES[diff];
    var riddleTier = cfg.riddleTier;
    var wanderSpeed = cfg.wanderSpeed;
    var captureScale = cfg.captureScale;
    var latePolicy = cfg.latePolicy;
    var graceSec = cfg.graceSec;
    var timeScale = profile.timeScale;

    if (profile.allowEscape === false) {
      // Easy beta rules: stationary creatures, no time-based escapes, and max 2 simultaneous unless overridden.
      wanderSpeed = typeof profile.wanderSpeed === 'number' ? profile.wanderSpeed : 0;
      latePolicy = 'full';
      graceSec = 0;
    } else {
      if (typeof profile.wanderFloor === 'number') wanderSpeed = Math.max(wanderSpeed, profile.wanderFloor);
      if (typeof profile.captureCap === 'number') captureScale = Math.min(captureScale, profile.captureCap);
      if (profile.forceEscape) {
        latePolicy = 'escape';
        graceSec = 0;
      }
    }

    if (typeof profile.riddleTier === 'string' && Object.prototype.hasOwnProperty.call(tierRank, profile.riddleTier)) {
      if (tierRank[riddleTier] < tierRank[profile.riddleTier]) riddleTier = profile.riddleTier;
    }
    if (riddleDiff === 'medium') {
      if (tierRank[riddleTier] < tierRank.medium) riddleTier = 'medium';
    } else if (riddleDiff === 'hard') {
      riddleTier = 'hard';
    }

    if (o.ageProfile === 'adult' && !profile.forceEscape) {
      latePolicy = 'full';
      graceSec = 0;
    }
    var calmMode = Boolean(o.calmMode) || o.ageProfile === 'under6';
    if (calmMode) {
      latePolicy = 'full';
      graceSec = 0;
    }

    var fixedCount = (o.activeCountPref && o.activeCountPref !== 'auto') ? parseInt(o.activeCountPref, 10) : 0;
    var maxActive = (fixedCount >= 1 && fixedCount <= 5) ? fixedCount : Math.min(cfg.maxActive, profile.maxActiveCap);
    var riddlesActive = Boolean(o.riddlesActive);

    return Object.assign({}, cfg, {
      maxActive: maxActive,
      riddlesActive: riddlesActive,
      calmMode: calmMode,
      riddleTier: riddleTier,
      wanderSpeed: wanderSpeed,
      captureScale: captureScale,
      latePolicy: latePolicy,
      graceSec: graceSec,
      timeScale: timeScale
    });
  }

  function computeTargetTimeLimit(rules, distFromPlayerM, mode) {
    var d = Math.max(0, distFromPlayerM || 0);
    var travelAllowance = (mode === 'gps' || mode === 'sim')
      ? Math.round(d / 0.55) + 15
      : Math.round(Math.min(18, d * 0.12));
    return Math.max(10, Math.round(rules.baseTimeSec * rules.timeScale) + travelAllowance);
  }

  function calculateUnder6Score(effPct, noHint) {
    return {
      ageMode: 'under6',
      total: 0,
      starsEarned: 1,
      earnedBase: 0,
      speedBonus: 0,
      streakBonus: 0,
      noHintBonus: 0,
      newSpeciesBonus: 0,
      onTime: true,
      nextStreak: 0,
      effPct: effPct,
      noHint: noHint,
      calmMode: true
    };
  }

  function calculateAdultScore(target, rules, difficulty, ctx) {
    var onTimeAdult = (difficulty === 'hard' && target.timeLimitSec > 0)
      ? ((target.elapsedSec || 0) / target.timeLimitSec <= 1.0)
      : true;
    var nextStreakAdult = (onTimeAdult && ctx.firstTry) ? ctx.curStreak + 1 : 0;
    var directPts = Math.round(rules.basePoints * (0.6 + 0.6 * (ctx.effPct / 100)));
    var noHintBonusAdult = ctx.noHint ? 30 : 0;
    var streakBonusAdult = nextStreakAdult >= 2 ? Math.min(100, (nextStreakAdult - 1) * 15) : 0;
    var newSpeciesBonusAdult = ctx.isFirstSpeciesDiscovery ? 40 : 0;
    return {
      ageMode: 'adult',
      total: directPts + noHintBonusAdult + streakBonusAdult + newSpeciesBonusAdult,
      earnedBase: directPts,
      speedBonus: 0,
      streakBonus: streakBonusAdult,
      noHintBonus: noHintBonusAdult,
      newSpeciesBonus: newSpeciesBonusAdult,
      onTime: onTimeAdult,
      nextStreak: nextStreakAdult,
      effPct: ctx.effPct,
      noHint: ctx.noHint,
      calmMode: Boolean(rules.calmMode)
    };
  }

  function computeChildBaseAndSpeed(rules, onTime, ratio, effFrac) {
    if (rules.calmMode) {
      return { earnedBase: rules.basePoints, speedBonus: Math.round(rules.speedBonusMax * effFrac) };
    }
    if (onTime) {
      var timeFrac = Math.max(0, Math.min(1, 1 - ratio));
      return { earnedBase: rules.basePoints, speedBonus: Math.round(rules.speedBonusMax * Math.max(effFrac, timeFrac)) };
    }
    if (rules.latePolicy === 'full') return { earnedBase: rules.basePoints, speedBonus: 0 };
    if (rules.latePolicy === 'half') return { earnedBase: Math.round(rules.basePoints * 0.5), speedBonus: 0 };
    if (rules.latePolicy === 'grace_then_escape') return { earnedBase: Math.round(rules.basePoints * 0.4), speedBonus: 0 };
    return { earnedBase: 0, speedBonus: 0 };
  }

  function calculateChild6to12Score(target, rules, ctx) {
    var ratio = target.timeLimitSec > 0 ? (target.elapsedSec || 0) / target.timeLimitSec : 0;
    var onTime = rules.calmMode ? true : (ratio <= 1.0);
    var effFrac = Math.max(0, Math.min(1, (ctx.effRatio - 0.5) / 0.45));
    var bs = computeChildBaseAndSpeed(rules, onTime, ratio, effFrac);

    var nextStreak = 0;
    var streakBonus = 0;
    if (onTime && ctx.firstTry) {
      nextStreak = ctx.curStreak + 1;
      streakBonus = nextStreak >= 2 ? Math.min(120, (nextStreak - 1) * 20) : 0;
    }

    var firstTryRiddleBonus = (rules.riddlesActive && ctx.firstTry) ? 25 : 0;
    var noHintBonus = (onTime && ctx.noHint) ? 25 : 0;
    var newSpeciesBonus = ctx.isFirstSpeciesDiscovery ? 50 : 0;
    var total = bs.earnedBase + bs.speedBonus + streakBonus + firstTryRiddleBonus + noHintBonus + newSpeciesBonus;

    return {
      ageMode: 'age6to12',
      total: total,
      earnedBase: bs.earnedBase,
      speedBonus: bs.speedBonus,
      streakBonus: streakBonus,
      noHintBonus: noHintBonus,
      firstTryRiddleBonus: firstTryRiddleBonus,
      newSpeciesBonus: newSpeciesBonus,
      onTime: onTime,
      nextStreak: nextStreak,
      effPct: ctx.effPct,
      noHint: ctx.noHint,
      calmMode: Boolean(rules.calmMode)
    };
  }

  function calculateCatchScore(params) {
    var p = params || {};
    var target = p.target || {};
    var rules = p.rules || getLevelConfig(1);
    var effRatio = p.effRatio === undefined ? 1.0 : (p.effRatio === null ? 0.5 : p.effRatio);
    var ctx = {
      isFirstSpeciesDiscovery: Boolean(p.isFirstSpeciesDiscovery),
      effRatio: effRatio,
      effPct: Math.round(Math.max(0.2, Math.min(1.0, effRatio)) * 100),
      noHint: (p.hintsSinceLastCatch || 0) === 0,
      firstTry: (target.wrongTries || 0) === 0,
      curStreak: Number(p.streak) || 0
    };
    var ageProfile = p.ageProfile || 'age6to12';
    if (ageProfile === 'under6') return calculateUnder6Score(ctx.effPct, ctx.noHint);
    if (ageProfile === 'adult') return calculateAdultScore(target, rules, p.difficulty, ctx);
    return calculateChild6to12Score(target, rules, ctx);
  }

  function getStallHintId(action, progress) {
    if (progress > 0) {
      if (action === 'jump') return 'mv_hint_more_jumps';
      if (action === 'steps') return 'mv_hint_more_steps';
      if (action === 'turn_left') return 'mv_hint_more_left';
      return 'mv_hint_more_right';
    }
    if (action === 'jump') return 'mv_hint_jump';
    if (action === 'steps') return 'mv_hint_steps';
    if (action === 'turn_left') return 'mv_hint_try_left';
    return 'mv_hint_try_right';
  }

  function getMismatchHintId(expectedAction, actualAction) {
    if (expectedAction === 'turn_left' && actualAction === 'turn_right') return 'mv_hint_left';
    if (expectedAction === 'turn_right' && actualAction === 'turn_left') return 'mv_hint_right';
    if (expectedAction === 'jump') return 'mv_hint_jump';
    if (expectedAction === 'steps') return 'mv_hint_steps';
    if (expectedAction === 'turn_left') return 'mv_hint_try_left';
    return 'mv_hint_try_right';
  }

  function avgEfficiencyPct(efficiencies) {
    if (!Array.isArray(efficiencies) || !efficiencies.length) return 100;
    var sum = 0;
    for (var i = 0; i < efficiencies.length; i++) sum += efficiencies[i];
    return Math.round((sum / efficiencies.length) * 100);
  }

  function csvCell(v) {
    var s = String(v === null || v === undefined ? '' : v);
    return /[,"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function buildOmReportText(summaryHeader, events) {
    var lines = [String(summaryHeader || '')];
    var list = Array.isArray(events) ? events.slice(-15) : [];
    for (var i = 0; i < list.length; i++) {
      var ev = list[i];
      lines.push(ev.time + ' | L' + ev.level + ' | ' + ev.creature + ' | side=' + ev.side + ' | dist=' + ev.distStart + 'm | walked=' + ev.walkedM + 'm | eff=' + ev.efficiencyPct + '% | ' + ev.elapsedSec + 's | +' + ev.points + 'pts');
    }
    return lines.join('\n');
  }

  function buildOmCsv(events) {
    var header = 'timestamp,level,creature_id,start_side,start_dist_m,walked_m,path_efficiency_pct,elapsed_sec,points,mode';
    var list = Array.isArray(events) ? events : [];
    var rows = list.map(function (ev) {
      return [ev.time, ev.level, ev.creatureId, ev.side, ev.distStart, ev.walkedM, ev.efficiencyPct, ev.elapsedSec, ev.points, ev.mode].map(csvCell).join(',');
    });
    return [header].concat(rows).join('\n');
  }

  var PRACTICE_DIFFICULTIES = {
    learn: { id: 'learn', turnTolDeg: 30, holdMs: 450, memoryDelayMs: 1200, distractors: 1, clockPool: [12, 3, 6, 9], dirPool: ['left', 'right'] },
    practise: { id: 'practise', turnTolDeg: 20, holdMs: 500, memoryDelayMs: 2200, distractors: 1, clockPool: [12, 3, 6, 9, 2, 10], dirPool: ['left', 'right', 'ahead', 'behind'] },
    challenge: { id: 'challenge', turnTolDeg: 15, holdMs: 550, memoryDelayMs: 3200, distractors: 2, clockPool: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], dirPool: ['left', 'right', 'ahead', 'behind', 'front_left', 'front_right'] }
  };

  function getPracticeDifficultyConfig(level) {
    return PRACTICE_DIFFICULTIES[level] || PRACTICE_DIFFICULTIES.learn;
  }

  function evaluateAngularErrorDeg(currentDeg, targetDeg) {
    var cur = Number(currentDeg) || 0;
    var tgt = Number(targetDeg) || 0;
    var signed = ((tgt - cur + 540) % 360) - 180;
    return { signedDeg: signed, absDeg: Math.abs(signed) };
  }

  function evaluatePracticeTurn(accumDeg, targetDeg, tolDeg) {
    var acc = Number(accumDeg) || 0;
    var tgt = Number(targetDeg) || 90;
    var tol = Math.max(8, Number(tolDeg) || 20);
    if (Math.abs(tgt) === 180) {
      // Unspecified half-turn (180 deg) succeeds in either direction while still guarding against excessive overshoot.
      var absAcc = Math.abs(acc);
      var err180 = Math.abs(absAcc - 180);
      var overshot180 = absAcc > 180 + tol * 1.5;
      return {
        matched: Boolean(!overshot180 && absAcc >= 180 - tol),
        overshot: overshot180,
        errorDeg: Math.round(err180)
      };
    }
    var err = Math.abs(acc - tgt);
    var sameSign = (tgt > 0 && acc > 0) || (tgt < 0 && acc < 0);
    var overshot = Boolean(sameSign && Math.abs(acc) > Math.abs(tgt) + tol * 1.5);
    return {
      matched: Boolean(sameSign && !overshot && Math.abs(acc) >= Math.abs(tgt) - tol),
      overshot: overshot,
      errorDeg: Math.round(err)
    };
  }

  function evaluateNearFarChoice(choiceIdx, distA, distB) {
    var closerIdx = distA <= distB ? 0 : 1;
    return { correct: choiceIdx === closerIdx, closerIdx: closerIdx };
  }

  function summarizePracticeProgress(progressMap, exercises) {
    var map = (progressMap && typeof progressMap === 'object') ? progressMap : {};
    var list = Array.isArray(exercises) ? exercises : [];
    var tried = [];
    var completed = [];
    var totalAttempts = 0;
    var totalCompleted = 0;
    list.forEach(function (ex) {
      var rec = map[ex.id];
      if (!rec) return;
      if ((rec.attempts || 0) > 0) {
        tried.push(ex.id);
        totalAttempts += rec.attempts || 0;
      }
      if ((rec.completed || 0) > 0) {
        completed.push(ex.id);
        totalCompleted += rec.completed || 0;
      }
    });
    return {
      triedIds: tried,
      completedIds: completed,
      totalSkills: list.length,
      totalAttempts: totalAttempts,
      totalCompleted: totalCompleted
    };
  }

  function pickNextRecommendedSkill(progressMap, exercises) {
    var map = (progressMap && typeof progressMap === 'object') ? progressMap : {};
    var list = Array.isArray(exercises) ? exercises.slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); }) : [];
    for (var i = 0; i < list.length; i++) {
      var rec = map[list[i].id];
      if (!rec || !(rec.completed > 0)) return list[i].id;
    }
    return list.length ? list[0].id : null;
  }

  var api = {
    LEVEL_CONFIGS: LEVEL_CONFIGS,
    DIFFICULTY_ORDER: DIFFICULTY_ORDER,
    DIFFICULTY_PROFILES: DIFFICULTY_PROFILES,
    isValidDifficultyId: isValidDifficultyId,
    getDifficultyIds: getDifficultyIds,
    getDifficultyConfig: getDifficultyConfig,
    resolveRiddleDifficulty: resolveRiddleDifficulty,
    getLevelConfig: getLevelConfig,
    getLevelForScore: getLevelForScore,
    computeActiveLevelRules: computeActiveLevelRules,
    computeTargetTimeLimit: computeTargetTimeLimit,
    calculateCatchScore: calculateCatchScore,
    getStallHintId: getStallHintId,
    getMismatchHintId: getMismatchHintId,
    avgEfficiencyPct: avgEfficiencyPct,
    csvCell: csvCell,
    buildOmReportText: buildOmReportText,
    buildOmCsv: buildOmCsv,
    PRACTICE_DIFFICULTIES: PRACTICE_DIFFICULTIES,
    getPracticeDifficultyConfig: getPracticeDifficultyConfig,
    evaluateAngularErrorDeg: evaluateAngularErrorDeg,
    evaluatePracticeTurn: evaluatePracticeTurn,
    evaluateNearFarChoice: evaluateNearFarChoice,
    summarizePracticeProgress: summarizePracticeProgress,
    pickNextRecommendedSkill: pickNextRecommendedSkill
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.HljodleitRules = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

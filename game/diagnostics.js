// =========================================================================
// HljodleitDiagnostics
// Bounded 100% local diagnostics ring buffer & plain-text field report builder.
// Zero external dependencies, zero network access, zero DOM coupling.
// =========================================================================
(function (root) {
  'use strict';

  function createDiagnosticsLogger(opts) {
    var cfg = (opts && typeof opts === 'object') ? opts : {};
    var maxEntries = (typeof cfg.maxEntries === 'number' && Number.isFinite(cfg.maxEntries) && cfg.maxEntries >= 5)
      ? Math.floor(cfg.maxEntries)
      : 120;
    var nowPerf = typeof cfg.nowPerf === 'function'
      ? cfg.nowPerf
      : function () { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); };
    var events = [];
    var tagCounts = {};

    function record(tag, detail) {
      var cleanTag = String(tag || 'info').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24) || 'info';
      var tSec = (nowPerf() / 1000).toFixed(1);
      events.push('[' + tSec + 's] ' + cleanTag + ': ' + String(detail || ''));
      if (events.length > maxEntries) events.shift();
      tagCounts[cleanTag] = (tagCounts[cleanTag] || 0) + 1;
    }

    function getEvents() {
      return events.slice();
    }

    function getEventCounts() {
      return Object.assign({}, tagCounts);
    }

    function clear() {
      events.length = 0;
      tagCounts = {};
    }

    function formatReport(snapshot) {
      var s = (snapshot && typeof snapshot === 'object') ? snapshot : {};
      var lines = [
        'Hljodleit / SoundSeekers Local Diagnostics',
        'Version: ' + String(s.version || 'unknown') + (s.platform ? (' | Platform: ' + String(s.platform)) : ''),
        'Lang: ' + String(s.lang || 'is') + ' | Age: ' + String(s.ageProfile || 'age6to12') + ' | Mode: ' + String(s.mode || 'indoor') + ' (' + String(s.subMode || 'radius') + ')',
        'Running: ' + Boolean(s.running) + ' | Configured: ' + Boolean(s.sessionConfigured) + ' | StartedOnce: ' + Boolean(s.hasStartedOnce),
        'Audio: ' + String(s.audioState || 'none') + ' | VoiceSpeaking: ' + Boolean(s.voiceSpeaking) + ' | Synth: ' + String(s.synthState || 'n/a'),
        'Perms: geo=' + String(s.permGeo || 'unknown') + ', motion=' + String(s.permMotion || 'unknown') + ', orient=' + String(s.permOrient || 'unknown'),
        'Player: x=' + Number(s.playerX || 0).toFixed(1) + 'm, y=' + Number(s.playerY || 0).toFixed(1) + 'm, h=' + Math.round(Number(s.playerHeading || 0)) + 'deg',
        'Indoor: r=' + String(s.indoorRadiusM) + 'm, catch=' + String(s.indoorCatchRadiusM) + 'm, stride=' + String(s.strideM) + 'm, sens=' + String(s.indoorStepSens || 'medium') + ', steps=' + Number(s.indoorSteps || 0) + ', motionEv=' + Number(s.motionEvents || 0),
        'Outdoor: r=' + String(s.playRadiusM) + 'm, spawn=' + String(s.spawnMinM !== undefined ? s.spawnMinM : '?') + '-' + String(s.spawnMaxM !== undefined ? s.spawnMaxM : '?') + 'm, acc=' + (s.gpsAccuracy !== null && s.gpsAccuracy !== undefined ? (s.gpsAccuracy + 'm') : 'n/a') + ', stepGate=' + Boolean(s.stepGateActive)
      ];
      if (s.level !== undefined) {
        lines.push('Gameplay: lvl=' + s.level + ', score=' + Number(s.score || 0) + ', catches=' + Number(s.catchesTotal || 0) + ', diff=' + String(s.difficulty || 'easy') + ', activePref=' + String(s.activeCountPref || 'auto') + ', tutStep=' + Number(s.tutorialStep || 0));
      }
      if (s.toggles) {
        lines.push('Toggles: ' + String(s.toggles));
      }
      if (s.mapState) {
        lines.push('Map: ' + String(s.mapState));
      }
      if (s.encounterState) {
        lines.push('Encounter: ' + String(s.encounterState));
      }
      if (s.targetsSummary) {
        lines.push('Targets: ' + String(s.targetsSummary));
      }
      lines.push('Recent events (' + events.length + '):');
      for (var i = 0; i < events.length; i++) lines.push(events[i]);
      return lines.join('\n');
    }

    return {
      record: record,
      getEvents: getEvents,
      getEventCounts: getEventCounts,
      clear: clear,
      reset: clear,
      dispose: clear,
      formatReport: formatReport
    };
  }

  var api = { createDiagnosticsLogger: createDiagnosticsLogger };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.HljodleitDiagnostics = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));

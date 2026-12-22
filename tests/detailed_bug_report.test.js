const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createGameEnv } = require('./dom_harness');

const REPO_ROOT = path.resolve(__dirname, '..');

function loadWorkerModule() {
  const src = fs.readFileSync(path.join(REPO_ROOT, 'cloudflare', 'bug-report-worker.js'), 'utf8');
  // Convert ES module `export default { ... }` to CommonJS assignment for isolated VM testing.
  const cjsSrc = src.replace(/export\s+default\s+/, 'module.exports = ');
  const mod = { exports: {} };
  const fakeCrypto = {
    subtle: {
      digest: async () => new Uint8Array(32).buffer
    }
  };
  const ctx = vm.createContext({
    module: mod,
    exports: mod.exports,
    URL,
    Response,
    TextEncoder,
    Uint8Array,
    Set,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    Date,
    crypto: fakeCrypto,
    fetch: async () => ({ ok: false, status: 500, text: async () => '' })
  });
  vm.runInContext(cjsSrc, ctx);
  return mod.exports;
}

describe('Opt-in detailed bug reporting (safe-v2 default + detailed-v1 opt-in)', () => {
  it('defaults to unchecked minimal safe-v2 and sends detailed-v1 with audio/sensor telemetry and scrubbed note when checked', async () => {
    const sent = [];
    const env = createGameEnv({
      fetch: async (url, opts) => {
        if (String(url).includes('/report')) {
          sent.push(JSON.parse(opts.body));
          return { ok: true, status: 201, json: async () => ({ ok: true, id: `rpt-det-${sent.length}` }) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      }
    });
    try {
      const doc = env.document;
      const chkSettings = doc.getElementById('chkDetailedBugReport');
      const chkBeta = doc.getElementById('chkBetaDetailedBugReport');
      const noteEl = doc.getElementById('bugReportNoteInput');
      const sendBtn = doc.getElementById('btnSendReport');
      const betaNoteEl = doc.getElementById('betaReportNoteInput');
      const betaSendBtn = doc.getElementById('btnBetaSendReport');

      assert.ok(chkSettings && chkBeta, 'Both detailed report checkboxes must exist');
      assert.equal(chkSettings.checked, false, 'Detailed reporting must default OFF');
      assert.equal(chkBeta.checked, false, 'Beta detailed reporting must default OFF');

      // 1. Default unchecked send stays strict safe-v2
      noteEl.value = 'Voice cut off near 64.1466, -21.9426';
      sendBtn.click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(sent.length, 1);
      assert.equal(sent[0].detailed, undefined, 'Unchecked report must omit detailed flag');
      assert.equal(sent[0].note, 'category:sound');
      const d0 = JSON.parse(sent[0].diagnostics);
      assert.equal(d0.schema, 'safe-v2');
      assert.equal(d0.sensors, undefined);

      // 2. Sync checkboxes: checking Settings checkbox checks Beta checkbox & persists
      chkSettings.checked = true;
      chkSettings.dispatchEvent({ type: 'change', target: chkSettings });
      assert.equal(chkBeta.checked, true, 'Beta checkbox must sync with Settings checkbox');
      const prefsRaw = JSON.parse(env.window.localStorage.getItem('soundseekers_prefs_v1') || '{}');
      assert.equal(prefsRaw.detailedBugReport, true, 'Detailed preference must persist');

      // 3. Detailed send transmits detailed-v1 with audio + sensor telemetry and scrubbed note
      env.dev.actions.enableIndoor(true);
      await new Promise((r) => setTimeout(r, 20));
      noteEl.value = 'Hint cut off at 64.1466, -21.9426 room:"My House" https://example.com/x';
      sendBtn.click();
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(sent.length, 2);
      assert.equal(sent[1].detailed, true);
      assert.ok(!sent[1].note.includes('64.1466'), 'Coordinates must be scrubbed from detailed note');
      assert.ok(!sent[1].note.includes('My House'), 'Room name must be scrubbed from detailed note');
      assert.ok(!sent[1].note.includes('example.com'), 'URLs must be scrubbed from detailed note');
      assert.ok(sent[1].note.includes('Hint cut off'), 'Non-sensitive description must be preserved');

      const d1 = JSON.parse(sent[1].diagnostics);
      assert.equal(d1.schema, 'detailed-v1');
      assert.ok(d1.audio && typeof d1.audio.langSysKeysCount === 'number' && d1.audio.lastSpeak, 'Audio telemetry required');
      assert.ok(
        d1.sensors &&
        typeof d1.sensors.indoorHeadingMode === 'string' &&
        typeof d1.sensors.hasGyro === 'boolean' &&
        typeof d1.sensors.magTrusted === 'boolean' &&
        typeof d1.sensors.gyroBiasLearned === 'boolean' &&
        typeof d1.sensors.motionEventCount === 'number',
        'Sensor telemetry required'
      );
      assert.ok(Array.isArray(d1.recentEvents), 'recentEvents array required');
      assert.ok(sent[1].diagnostics.length <= 9500, 'Detailed diagnostics must fit size cap');

      // 4. Offline queue preserves detailed flag and scrubbed note across flush
      env.window.navigator.onLine = false;
      betaNoteEl.value = 'Gyro sluggish at 64.1466, -21.9426';
      betaSendBtn.click();
      await new Promise((r) => setTimeout(r, 20));
      const queued = JSON.parse(env.window.localStorage.getItem('soundseekers_pending_report_v1') || '[]');
      assert.equal(queued.length, 1);
      assert.equal(queued[0].detailed, true);
      assert.ok(!queued[0].note.includes('64.1466'));
      assert.ok(queued[0].note.includes('Gyro sluggish'));

      env.window.navigator.onLine = true;
      env.window.dispatchEvent({ type: 'online' });
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(sent.length, 3);
      assert.equal(sent[2].detailed, true);
      assert.equal(JSON.parse(sent[2].diagnostics).schema, 'detailed-v1');
      assert.equal(env.window.localStorage.getItem('soundseekers_pending_report_v1'), null);

      // 5. Unchecking Beta checkbox unchecks Settings checkbox
      chkBeta.checked = false;
      chkBeta.dispatchEvent({ type: 'change', target: chkBeta });
      assert.equal(chkSettings.checked, false);
    } finally {
      env.cleanup();
    }
  });

  it('Cloudflare Worker accepts detailed-v1 with scrubbing and keeps safe-v2 strict when detailed is not true', async () => {
    const worker = loadWorkerModule();
    const rows = [];
    const env = {
      DB: {
        prepare: (sql) => ({
          bind: (...args) => ({
            first: async () => (sql.includes('COUNT(*)') ? { cnt: 0 } : null),
            run: async () => {
              if (sql.includes('INSERT INTO bug_reports')) rows.push(args);
              return { success: true };
            }
          })
        })
      }
    };

    const req = (bodyObj) => ({
      method: 'POST',
      url: 'https://hljodleit-bug-report.hljodleit.workers.dev/report',
      headers: { get: (k) => (k.toLowerCase() === 'origin' ? 'https://kelipeli.github.io' : (k.toLowerCase() === 'cf-connecting-ip' ? '127.0.0.1' : '')) },
      text: async () => JSON.stringify(bodyObj)
    });

    // Minimal safe-v2
    const r1 = await worker.fetch(req({
      clientId: 'wk-safe-1',
      version: 'v1.27.12',
      lang: 'is',
      mode: 'indoor',
      category: 'sound',
      note: 'Secret note 64.1466, -21.9426',
      diagnostics: JSON.stringify({ schema: 'safe-v2', mode: 'indoor', lang: 'is', injectedSecret: 'nope' })
    }), env);
    assert.equal(r1.status, 201);
    assert.equal(rows[0][8], 'category:sound');
    const storedSafe = JSON.parse(rows[0][9]);
    assert.equal(storedSafe.schema, 'safe-v2');
    assert.equal(storedSafe.injectedSecret, undefined);

    // Opt-in detailed-v1
    const r2 = await worker.fetch(req({
      clientId: 'wk-det-1',
      version: 'v1.27.12',
      lang: 'is',
      mode: 'indoor',
      detailed: true,
      category: 'direction',
      note: 'Turn lag near 64.1466, -21.9426 https://evil.example/a',
      diagnostics: JSON.stringify({
        schema: 'detailed-v1',
        platform: 'iOS',
        mode: 'indoor',
        lang: 'is',
        injectedTop: 'strip-me',
        ua: 'iPhone OS 18_7 Safari',
        sw: { controlled: true, version: 'v1.27.12', extra: 'strip' },
        audio: { ctxState: 'running', sampleRate: 48000, langSysKeysCount: 113, lastSpeak: { path: 'speech_synthesis', reason: 'no_sys_keys', error: 'interrupted' } },
        sensors: { indoorHeadingMode: 'gyro', hasGyro: true, magTrusted: false, gyroBiasLearned: true, motionEventCount: 120 },
        recentEvents: ['[10ms] [audio] fail at 64.1466, -21.9426 room:"Secret"']
      })
    }), env);
    assert.equal(r2.status, 201);
    assert.ok(!rows[1][8].includes('64.1466'), 'Worker must scrub coords from detailed note');
    assert.ok(!rows[1][8].includes('evil.example'), 'Worker must scrub URLs from detailed note');
    assert.ok(rows[1][8].includes('Turn lag'));
    const storedDet = JSON.parse(rows[1][9]);
    assert.equal(storedDet.schema, 'detailed-v1');
    assert.equal(storedDet.injectedTop, undefined);
    assert.equal(storedDet.sw.extra, undefined);
    assert.equal(storedDet.audio.langSysKeysCount, 113);
    assert.equal(storedDet.audio.lastSpeak.error, 'interrupted');
    assert.equal(storedDet.sensors.hasGyro, true);
    assert.equal(storedDet.sensors.magTrusted, false);
    assert.ok(!storedDet.recentEvents[0].includes('64.1466'));
    assert.ok(!storedDet.recentEvents[0].includes('Secret'));
  });
});

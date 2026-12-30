'use strict';

/**
 * Lane C1 — startup/sync worker tests.
 *
 * Covers syncLedgerFile parity, listen-first startup, event-loop
 * responsiveness during sync, single-flight + fingerprint skip, settings
 * path-change grace, worker crash/respawn, and close mid-sync.
 * Uses only temp directories, fixture DBs, and ephemeral loopback ports.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { createFixtureDb, localMs } = require('./fixtures.js');
const { makeTempDir, rmDir, sleep } = require('./helpers.js');
const ledgerModule = require('../src/server/ledger.js');
const { Ledger, syncLedgerFile, fingerprintSource } = ledgerModule;
const { startServer } = require('../src/server/server.js');

const FIXED_NOW = localMs(2026, 11, 5, 12, 0, 0);
const REPO_ROOT = path.resolve(__dirname, '..');
const ENV_KEYS = ['LARPCODE_DB', 'LARPCODE_USAGE_DATA_DIR'];

function saveEnv() {
  const saved = new Map();
  for (const key of ENV_KEYS) saved.set(key, process.env[key]);
  return saved;
}

function restoreEnv(saved) {
  for (const [key, value] of saved) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      let port = 0;
      try {
        const addr = srv.address();
        port = addr && typeof addr === 'object' ? addr.port : 0;
      } catch { /* ignore */ }
      srv.close(() => {
        if (port > 0) resolve(port);
        else reject(new Error('could not allocate a free port'));
      });
    });
  });
}

async function httpJson(baseUrl, pathname, { method = 'GET', body, timeoutMs = 3000 } = {}) {
  const started = Date.now();
  const headers = {};
  let payload;
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(baseUrl + pathname, {
    method,
    headers,
    body: payload,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let parsed = null;
  try { parsed = text.length > 0 ? JSON.parse(text) : null; } catch { parsed = null; }
  return { status: res.status, body: parsed, text, ms: Date.now() - started };
}

async function pollUntil(fn, { timeoutMs = 8000, intervalMs = 20, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
      lastError = null;
    } catch (err) {
      lastError = err;
    }
    await sleep(intervalMs);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

// ---------------------------------------------------------------------------
// 1. syncLedgerFile parity
// ---------------------------------------------------------------------------

test('syncLedgerFile matches Ledger.syncNow on the fixture and records failure meta on missing source', () => {
  const saved = saveEnv();
  const rootDir = makeTempDir('lcu-startup-');
  const open = [];
  try {
    delete process.env.LARPCODE_USAGE_DATA_DIR;
    const fx = createFixtureDb(path.join(rootDir, 'fixture'));
    process.env.LARPCODE_DB = fx.dbPath;

    // Baseline: synchronous Ledger.syncNow()
    const dirA = path.join(rootDir, 'data-a');
    const ledgerA = new Ledger({ dataDir: dirA, now: FIXED_NOW });
    open.push(ledgerA);
    assert.equal(ledgerA.getSourceFingerprint(), '', 'fresh ledger has no fingerprint');
    ledgerA.init();
    const statusA = ledgerA.syncNow();
    assert.equal(statusA.source.readable, true);

    // Worker path: syncLedgerFile() against an initialized ledger file
    const dirB = path.join(rootDir, 'data-b');
    const seedB = new Ledger({ dataDir: dirB, now: FIXED_NOW });
    seedB.init();
    seedB.close();
    const ledgerBPath = path.join(dirB, 'ledger.sqlite');

    const res = syncLedgerFile({ ledgerPath: ledgerBPath, srcPath: fx.dbPath, syncAt: FIXED_NOW });
    assert.equal(res.failure, null);

    const ledgerB = new Ledger({ dataDir: dirB, now: FIXED_NOW });
    open.push(ledgerB);
    ledgerB.init();
    const statusB = ledgerB.getStatus();

    // getStatus parity (ledger dirs differ; source + counts must match)
    assert.equal(statusB.source.path, statusA.source.path);
    assert.equal(statusB.source.exists, true);
    assert.equal(statusB.source.readable, true);
    assert.equal(statusB.source.error, null);
    assert.equal(statusB.source.lastSyncError, null);
    assert.equal(statusB.source.lastSyncAt, FIXED_NOW);
    assert.equal(statusB.source.recordCount, 9);
    assert.equal(statusB.source.sessionCount, 4);
    assert.equal(statusB.source.promptCount, 4);
    assert.equal(statusB.source.firstEventAt, statusA.source.firstEventAt);
    assert.equal(statusB.source.lastEventAt, statusA.source.lastEventAt);
    assert.equal(typeof statusB.source.lastSyncDurationMs, 'number');
    assert.ok(statusB.source.lastSyncDurationMs >= 0);
    assert.equal(statusB.ledger.records, 9);
    assert.equal(statusB.ledger.sessions, 4);
    assert.equal(statusB.ledger.prompts, 4);
    assert.equal(statusB.ledger.records, statusA.ledger.records);

    // Table rows and token totals are identical
    for (const table of ['sessions', 'records', 'prompts']) {
      const rowsA = ledgerA.db.prepare(`SELECT * FROM ${table} ORDER BY id`).all();
      const rowsB = ledgerB.db.prepare(`SELECT * FROM ${table} ORDER BY id`).all();
      assert.deepEqual(rowsB, rowsA, `${table} rows must match between syncNow and syncLedgerFile`);
    }
    const sumTokens = (l) => l.db.prepare('SELECT SUM(tokens_total) AS s FROM records').get().s;
    assert.equal(sumTokens(ledgerB), 50265);
    assert.equal(sumTokens(ledgerB), sumTokens(ledgerA));

    // Meta parity except timing; fingerprint stored and non-empty
    const metaOf = (l) => Object.fromEntries(l.db.prepare('SELECT key, value FROM meta').all().map((r) => [r.key, r.value]));
    const metaA = metaOf(ledgerA);
    const metaB = metaOf(ledgerB);
    delete metaA.last_sync_duration_ms;
    delete metaB.last_sync_duration_ms;
    assert.deepEqual(metaB, metaA);
    assert.ok(metaB.source_fingerprint && metaB.source_fingerprint.length > 0);
    assert.equal(metaB.source_fingerprint, fingerprintSource(fx.dbPath));
    assert.equal(ledgerB.getSourceFingerprint(), metaB.source_fingerprint);
    assert.equal(fingerprintSource(path.join(rootDir, 'nope.db')), '');

    // Failure parity: missing source records the error, keeps history + lastSyncAt + fingerprint
    ledgerB.close();
    const missingPath = path.join(rootDir, 'missing-source.db');
    const failedAt = FIXED_NOW + 60000;
    process.env.LARPCODE_DB = missingPath;
    const failRes = syncLedgerFile({ ledgerPath: ledgerBPath, srcPath: missingPath, syncAt: failedAt });
    assert.ok(failRes.failure instanceof Error, 'missing source must yield an Error failure');
    assert.match(failRes.failure.message, /Source database not found/);

    const afterFail = new Ledger({ dataDir: dirB, now: FIXED_NOW });
    open.push(afterFail);
    afterFail.init();
    const failStatus = afterFail.getStatus();
    assert.equal(failStatus.source.readable, false);
    assert.equal(failStatus.source.exists, false);
    assert.equal(failStatus.source.path, path.resolve(missingPath));
    assert.equal(typeof failStatus.source.lastSyncError, 'string');
    assert.ok(failStatus.source.lastSyncError.includes('Source database not found'));
    assert.equal(failStatus.source.lastSyncAt, FIXED_NOW, 'lastSyncAt must be retained on failure');
    assert.equal(failStatus.ledger.records, 9);
    assert.equal(failStatus.ledger.sessions, 4);
    assert.equal(failStatus.ledger.prompts, 4);
    const failMeta = metaOf(afterFail);
    assert.equal(failMeta.last_sync_at, String(FIXED_NOW));
    assert.ok(String(failMeta.last_sync_error).length > 0);
    assert.equal(failMeta.last_sync_attempt_at, String(failedAt));
    assert.equal(failMeta.source_path, missingPath);
    assert.equal(failMeta.source_fingerprint, metaB.source_fingerprint, 'fingerprint from last success must be kept on failure');
    assert.equal(afterFail.getSourceFingerprint(), metaB.source_fingerprint);

    // Recovery with the fixture source clears the error and updates lastSyncAt
    afterFail.close();
    process.env.LARPCODE_DB = fx.dbPath;
    const recoveredAt = FIXED_NOW + 120000;
    const recRes = syncLedgerFile({ ledgerPath: ledgerBPath, srcPath: fx.dbPath, syncAt: recoveredAt });
    assert.equal(recRes.failure, null);
    const recovered = new Ledger({ dataDir: dirB, now: FIXED_NOW });
    open.push(recovered);
    recovered.init();
    const recStatus = recovered.getStatus();
    assert.equal(recStatus.source.readable, true);
    assert.equal(recStatus.source.lastSyncError, null);
    assert.equal(recStatus.source.lastSyncAt, recoveredAt);
    assert.equal(recStatus.ledger.records, 9);
  } finally {
    for (const l of open) {
      try { l.close(); } catch { /* ignore */ }
    }
    restoreEnv(saved);
    rmDir(rootDir);
  }
});

// ---------------------------------------------------------------------------
// 2. Listen before first sync completes
// ---------------------------------------------------------------------------

test('startServer listens and answers /api/status before the initial sync completes', async () => {
  const saved = saveEnv();
  const rootDir = makeTempDir('lcu-startup-');
  let handle = null;
  let startPromise = null;
  try {
    delete process.env.LARPCODE_USAGE_DATA_DIR;
    const fx = createFixtureDb(path.join(rootDir, 'fixture'));
    const dataDir = path.join(rootDir, 'data');
    process.env.LARPCODE_DB = fx.dbPath;
    const port = await getFreePort();
    assert.ok(port < 4319 || port > 4339, `test port ${port} must stay outside the app port range`);

    let resolved = false;
    startPromise = startServer({ dataDir, port, now: FIXED_NOW, syncDelayMs: 800 });
    startPromise.then(() => { resolved = true; }, () => { resolved = true; });

    const base = `http://127.0.0.1:${port}`;
    let early = null;
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`${base}/api/status`, { signal: AbortSignal.timeout(1000) });
        const body = await res.json();
        if (res.status === 200) {
          early = { body, resolvedAtResponse: resolved };
          break;
        }
      } catch { /* not listening yet */ }
      await sleep(15);
    }
    assert.ok(early, 'expected GET /api/status 200 before startServer resolved');
    assert.equal(early.resolvedAtResponse, false, 'startServer must not resolve while the initial sync is delayed');
    assert.equal(early.body.ok, true);
    assert.equal(early.body.source.syncing, true);
    assert.equal(typeof early.body.source.syncStartedAt, 'number');
    assert.equal(early.body.ledger.records, 0);
    assert.equal(early.body.source.readable, false);
    assert.match(early.body.signature, /^0:/);

    handle = await startPromise;
    assert.equal(handle.port, port);
    assert.equal(handle.url, base);
    const after = await httpJson(handle.url, '/api/status');
    assert.equal(after.status, 200);
    assert.equal(after.body.ok, true);
    assert.equal(after.body.source.readable, true);
    assert.equal(after.body.source.syncing, false);
    assert.equal(after.body.source.syncStartedAt, null);
    assert.equal(after.body.source.recordCount, 9);
    assert.equal(after.body.source.lastSyncAt, FIXED_NOW);
    assert.equal(after.body.ledger.records, 9);
    assert.equal(after.body.ledger.sessions, 4);
    assert.equal(after.body.ledger.prompts, 4);
    assert.match(after.body.signature, /^9:/);
    assert.equal(handle.sync.isSyncing(), false);
    assert.equal(handle.sync.startedAt(), null);
    assert.equal(handle.sync.stats.started, 1);
    assert.equal(handle.sync.stats.completed, 1);
    assert.equal(handle.sync.stats.failed, 0);
    assert.equal(handle.sync.stats.crashed, 0);
  } finally {
    if (!handle && startPromise) {
      try { handle = await startPromise; } catch { handle = null; }
    }
    if (handle) {
      try { await handle.close(); } catch { /* ignore */ }
    }
    restoreEnv(saved);
    rmDir(rootDir);
  }
});

// ---------------------------------------------------------------------------
// 3. Event loop responsiveness during sync
// ---------------------------------------------------------------------------

test('event loop stays responsive while a sync is in flight', async () => {
  const saved = saveEnv();
  const rootDir = makeTempDir('lcu-startup-');
  let handle = null;
  try {
    delete process.env.LARPCODE_USAGE_DATA_DIR;
    const fx = createFixtureDb(path.join(rootDir, 'fixture'));
    const dataDir = path.join(rootDir, 'data');
    process.env.LARPCODE_DB = fx.dbPath;
    handle = await startServer({ dataDir, port: 0, now: FIXED_NOW, syncDelayMs: 1200 });
    assert.equal(handle.ledger.records, 9);
    assert.equal(handle.sync.isSyncing(), false);

    const postPromise = httpJson(handle.url, '/api/sync', { method: 'POST', timeoutMs: 6000 });
    await pollUntil(() => handle.sync.isSyncing(), { timeoutMs: 2000, intervalMs: 10, label: 'manual sync to start' });
    await sleep(60);

    const probes = [];
    for (let i = 0; i < 6; i += 1) {
      probes.push((async () => {
        const t0 = Date.now();
        const res = await httpJson(handle.url, '/api/status', { timeoutMs: 2000 });
        return { kind: 'status', ms: Date.now() - t0, res };
      })());
    }
    for (let i = 0; i < 2; i += 1) {
      probes.push((async () => {
        const t0 = Date.now();
        const res = await httpJson(handle.url, '/api/overview', { timeoutMs: 2000 });
        return { kind: 'overview', ms: Date.now() - t0, res };
      })());
    }
    const probeResults = await Promise.all(probes);
    const syncRes = await postPromise;

    for (const p of probeResults) {
      assert.equal(p.res.status, 200, `${p.kind} should return 200 while syncing`);
      assert.ok(p.ms < 600, `${p.kind} took ${p.ms}ms while syncing (must stay < 600ms)`);
      if (p.kind === 'status') {
        assert.equal(p.res.body.source.syncing, true, 'status should report syncing:true while the job is in flight');
        assert.equal(typeof p.res.body.source.syncStartedAt, 'number');
      } else {
        assert.ok(p.res.body && typeof p.res.body === 'object');
      }
    }

    assert.equal(syncRes.status, 200);
    assert.equal(syncRes.ms < 1500, true, `manual POST should complete after its ~1200ms job (took ${syncRes.ms}ms)`);
    assert.equal(syncRes.body.ok, true);
    assert.equal(syncRes.body.status.ledger.records, 9);
    assert.equal(syncRes.body.status.source.syncing, false);
    assert.equal(syncRes.body.status.source.readable, true);
    assert.equal(handle.sync.isSyncing(), false);
    assert.equal(handle.sync.stats.completed, 2);
  } finally {
    if (handle) {
      try { await handle.close(); } catch { /* ignore */ }
    }
    restoreEnv(saved);
    rmDir(rootDir);
  }
});

// ---------------------------------------------------------------------------
// 4. Single-flight / coalescing + fingerprint skip
// ---------------------------------------------------------------------------

test('concurrent manual syncs coalesce and unchanged periodic triggers skip via fingerprint', async () => {
  const saved = saveEnv();
  const rootDir = makeTempDir('lcu-startup-');
  let handle = null;
  try {
    delete process.env.LARPCODE_USAGE_DATA_DIR;
    const fx = createFixtureDb(path.join(rootDir, 'fixture'));
    const dataDir = path.join(rootDir, 'data');
    process.env.LARPCODE_DB = fx.dbPath;
    handle = await startServer({ dataDir, port: 0, now: FIXED_NOW, syncDelayMs: 300 });

    const before = { ...handle.sync.stats };
    assert.equal(before.started, 1);
    assert.equal(before.completed, 1);

    const posts = await Promise.all([
      httpJson(handle.url, '/api/sync', { method: 'POST', timeoutMs: 5000 }),
      httpJson(handle.url, '/api/sync', { method: 'POST', timeoutMs: 5000 }),
      httpJson(handle.url, '/api/sync', { method: 'POST', timeoutMs: 5000 }),
    ]);
    for (const r of posts) {
      assert.equal(r.status, 200);
      assert.equal(r.body.ok, true);
      assert.equal(r.body.status.ledger.records, 9);
      assert.equal(r.body.status.ledger.sessions, 4);
      assert.equal(r.body.status.source.readable, true);
      assert.equal(r.body.status.source.syncing, false);
    }
    assert.equal(handle.sync.stats.started - before.started, 1, 'three concurrent manual syncs must run one worker job');
    assert.ok(
      handle.sync.stats.joined - before.joined >= 2,
      `expected >= 2 joined triggers, got ${handle.sync.stats.joined - before.joined}`
    );
    assert.equal(handle.sync.stats.completed - before.completed, 1);
    assert.equal(handle.sync.isSyncing(), false);

    // Unchanged source: periodic auto trigger skips via stored fingerprint
    const preSkip = { ...handle.sync.stats };
    const skipped = await handle.sync.trigger({ kind: 'auto', force: false });
    assert.equal(skipped.skipped, true);
    assert.equal(handle.sync.stats.skipped - preSkip.skipped, 1);
    assert.equal(handle.sync.stats.started, preSkip.started, 'fingerprint skip must not start a worker job');

    // Forced trigger bypasses the fingerprint skip
    const forced = await handle.sync.trigger({ kind: 'auto', force: true });
    assert.equal(forced.ok, true);
    assert.equal(handle.sync.stats.started - preSkip.started, 1);
    assert.equal(handle.sync.stats.completed - preSkip.completed, 1);
    assert.equal(handle.sync.isSyncing(), false);

    // A changed source fingerprint (mtime bump) invalidates the skip
    const stat = fs.statSync(fx.dbPath);
    const bumped = new Date(stat.mtimeMs + 5000);
    fs.utimesSync(fx.dbPath, bumped, bumped);
    const preChanged = { ...handle.sync.stats };
    const changed = await handle.sync.trigger({ kind: 'auto', force: false });
    assert.equal(changed.ok, true);
    assert.equal(handle.sync.stats.started - preChanged.started, 1, 'changed source must bypass fingerprint skip');
    assert.equal(handle.sync.stats.skipped, preChanged.skipped);
    assert.equal(handle.sync.isSyncing(), false);
    assert.equal(handle.sync.stats.completed - preChanged.completed, 1);
  } finally {
    if (handle) {
      try { await handle.close(); } catch { /* ignore */ }
    }
    restoreEnv(saved);
    rmDir(rootDir);
  }
});

// ---------------------------------------------------------------------------
// 5. Settings path-change grace
// ---------------------------------------------------------------------------

test('settings dataSourcePath change returns within the grace window while the sync continues in the background', async () => {
  const saved = saveEnv();
  const rootDir = makeTempDir('lcu-startup-');
  let handle = null;
  try {
    delete process.env.LARPCODE_USAGE_DATA_DIR;
    const fx = createFixtureDb(path.join(rootDir, 'fixture'));
    const dataDir = path.join(rootDir, 'data');
    const goodPath = fx.dbPath;
    process.env.LARPCODE_DB = goodPath;
    handle = await startServer({
      dataDir,
      port: 0,
      now: FIXED_NOW,
      syncDelayMs: 600,
      settingsSyncWaitMs: 100,
    });

    const initial = await httpJson(handle.url, '/api/status');
    assert.equal(initial.body.ledger.records, 9);
    assert.equal(initial.body.source.readable, true);

    const missingPath = path.join(rootDir, 'missing-source.db');
    delete process.env.LARPCODE_DB;
    const t0 = Date.now();
    const put = await httpJson(handle.url, '/api/settings', {
      method: 'PUT',
      body: { dataSourcePath: missingPath },
      timeoutMs: 5000,
    });
    const putMs = Date.now() - t0;
    assert.equal(put.status, 200);
    assert.equal(put.body.dataSourcePath, missingPath);
    assert.equal(put.body.resolvedSourcePath, path.resolve(missingPath));
    assert.ok(putMs < 1500, `PUT /api/settings should respect the 100ms grace (took ${putMs}ms)`);

    let sawSyncing = false;
    const immediate = await httpJson(handle.url, '/api/status');
    assert.equal(immediate.body.source.syncing, true, 'path-change sync should still be in flight right after the graced PUT');
    if (immediate.body.source.syncing === true) sawSyncing = true;

    const finalStatus = await pollUntil(async () => {
      const r = await httpJson(handle.url, '/api/status');
      if (r.body.source.syncing === true) sawSyncing = true;
      return r.body.source.syncing === false ? r.body : null;
    }, { timeoutMs: 5000, intervalMs: 20, label: 'path-change sync to finish' });
    assert.equal(sawSyncing, true);
    assert.equal(finalStatus.source.readable, false);
    assert.equal(finalStatus.source.exists, false);
    assert.equal(typeof finalStatus.source.lastSyncError, 'string');
    assert.ok(finalStatus.source.lastSyncError.length > 0);
    assert.match(finalStatus.source.lastSyncError, /Source database not found/);
    assert.equal(finalStatus.ledger.records, 9, 'history must be retained');
    assert.equal(finalStatus.ledger.sessions, 4);
    assert.equal(finalStatus.source.lastSyncAt, FIXED_NOW, 'lastSyncAt must be retained');
    assert.equal(finalStatus.source.syncStartedAt, null);
    assert.equal(handle.sync.isSyncing(), false);

    // Restore the env source and reset dataSourcePath -> readable again
    process.env.LARPCODE_DB = goodPath;
    const put2 = await httpJson(handle.url, '/api/settings', {
      method: 'PUT',
      body: { dataSourcePath: '' },
      timeoutMs: 5000,
    });
    assert.equal(put2.status, 200);
    assert.equal(put2.body.dataSourcePath, '');
    assert.equal(put2.body.resolvedSourcePath, path.resolve(goodPath));
    const recovered = await pollUntil(async () => {
      const r = await httpJson(handle.url, '/api/status');
      return (r.body.source.syncing === false && r.body.source.readable === true) ? r.body : null;
    }, { timeoutMs: 5000, intervalMs: 20, label: 'recovery sync to finish' });
    assert.equal(recovered.source.lastSyncError, null);
    assert.equal(recovered.source.exists, true);
    assert.equal(recovered.ledger.records, 9);
    assert.equal(handle.sync.isSyncing(), false);
  } finally {
    if (handle) {
      try { await handle.close(); } catch { /* ignore */ }
    }
    restoreEnv(saved);
    rmDir(rootDir);
  }
});

// ---------------------------------------------------------------------------
// 6. Worker crash + respawn recovery
// ---------------------------------------------------------------------------

test('worker crash is recorded as a sync failure and the next trigger respawns a healthy worker', async () => {
  const saved = saveEnv();
  const rootDir = makeTempDir('lcu-startup-');
  let handle = null;
  try {
    delete process.env.LARPCODE_USAGE_DATA_DIR;
    const fx = createFixtureDb(path.join(rootDir, 'fixture'));
    const dataDir = path.join(rootDir, 'data');
    process.env.LARPCODE_DB = fx.dbPath;

    const workerDir = path.join(rootDir, 'worker');
    fs.mkdirSync(workerDir, { recursive: true });
    const marker = path.join(workerDir, 'crashed-once.marker');
    const crashWorker = path.join(workerDir, 'crash-once-worker.js');
    const realWorker = path.join(REPO_ROOT, 'src', 'server', 'sync-worker.js');
    fs.writeFileSync(crashWorker, [
      "'use strict';",
      "const fs = require('node:fs');",
      `const marker = ${JSON.stringify(marker)};`,
      'if (!fs.existsSync(marker)) {',
      "  fs.writeFileSync(marker, 'crashed');",
      "  throw new Error('boom');",
      '}',
      `require(${JSON.stringify(realWorker)});`,
      '',
    ].join('\n'), 'utf8');

    handle = await startServer({ dataDir, port: 0, now: FIXED_NOW, workerPath: crashWorker });

    const st1 = await httpJson(handle.url, '/api/status');
    assert.equal(st1.status, 200);
    assert.equal(st1.body.ok, true);
    assert.equal(st1.body.source.readable, false);
    assert.equal(typeof st1.body.source.lastSyncError, 'string');
    assert.match(st1.body.source.lastSyncError, /boom/);
    assert.equal(st1.body.ledger.records, 0);
    assert.equal(st1.body.source.syncing, false);
    assert.ok(handle.sync.stats.crashed >= 1, 'crash should be counted');
    assert.equal(handle.sync.stats.failed, 0, 'crashes are not counted as normal failures');
    assert.equal(fs.existsSync(marker), true, 'crash worker should have run once');

    const syncRes = await httpJson(handle.url, '/api/sync', { method: 'POST', timeoutMs: 8000 });
    assert.equal(syncRes.status, 200);
    assert.equal(syncRes.body.ok, true);
    assert.equal(syncRes.body.status.source.readable, true);
    assert.equal(syncRes.body.status.source.lastSyncError, null);
    assert.equal(syncRes.body.status.source.syncing, false);
    assert.equal(syncRes.body.status.ledger.records, 9);
    assert.equal(syncRes.body.status.ledger.sessions, 4);
    assert.equal(syncRes.body.status.source.lastSyncAt, FIXED_NOW);
    assert.equal(handle.ledger.records, 9);
    assert.ok(handle.sync.stats.crashed >= 1);
    assert.ok(handle.sync.stats.completed >= 1);
    assert.equal(handle.sync.isSyncing(), false);
  } finally {
    if (handle) {
      try { await handle.close(); } catch { /* ignore */ }
    }
    restoreEnv(saved);
    rmDir(rootDir);
  }
});

// ---------------------------------------------------------------------------
// 7. Close mid-sync
// ---------------------------------------------------------------------------

test('closing the server mid-sync resolves promptly, leaves no unhandled rejection, and the ledger reopens cleanly', async () => {
  const saved = saveEnv();
  const rootDir = makeTempDir('lcu-startup-');
  let handle = null;
  let handle2 = null;
  try {
    delete process.env.LARPCODE_USAGE_DATA_DIR;
    const fx = createFixtureDb(path.join(rootDir, 'fixture'));
    const dataDir = path.join(rootDir, 'data');
    process.env.LARPCODE_DB = fx.dbPath;
    handle = await startServer({ dataDir, port: 0, now: FIXED_NOW, syncDelayMs: 1500 });

    // Fire a slow manual sync and close while it is in flight.
    const pendingPost = httpJson(handle.url, '/api/sync', { method: 'POST', timeoutMs: 4000 })
      .catch((err) => ({ error: err }));
    await pollUntil(() => handle.sync.isSyncing(), { timeoutMs: 2000, intervalMs: 10, label: 'manual sync to start' });
    assert.equal(handle.sync.stats.started, 2);
    await sleep(100);

    const t0 = Date.now();
    await handle.close();
    const closeMs = Date.now() - t0;
    assert.ok(closeMs < 1000, `handle.close() mid-sync should resolve promptly (took ${closeMs}ms)`);
    await handle.close(); // idempotent
    const outcome = await pendingPost; // HTTP response or network abort both acceptable
    assert.ok(outcome, 'in-flight POST should settle');
    if (outcome.status !== undefined) assert.equal(outcome.status, 200);
    handle = null;

    // Reopen on the same dataDir: WAL recovers and the ledger is intact.
    handle2 = await startServer({ dataDir, port: 0, now: FIXED_NOW });
    const st = await httpJson(handle2.url, '/api/status');
    assert.equal(st.status, 200);
    assert.equal(st.body.source.readable, true);
    assert.equal(st.body.source.recordCount, 9);
    assert.equal(st.body.ledger.records, 9);
    assert.equal(st.body.ledger.sessions, 4);
    assert.equal(st.body.ledger.prompts, 4);
    assert.match(st.body.signature, /^9:/);
    await handle2.close();
    handle2 = null;

    // No lingering sockets/timers prevent removing the temp tree.
    const removed = rmDir(rootDir);
    assert.equal(removed, true, 'temp dir should be removable after close');
  } finally {
    if (handle) {
      try { await handle.close(); } catch { /* ignore */ }
    }
    if (handle2) {
      try { await handle2.close(); } catch { /* ignore */ }
    }
    restoreEnv(saved);
    rmDir(rootDir);
  }
});

// ---------------------------------------------------------------------------
// 8. Superseded queued source change (A in flight, B then C queued)
// ---------------------------------------------------------------------------

test('latest queued source wins: superseded path B never starts and B/C settle with C success', async () => {
  const saved = saveEnv();
  const rootDir = makeTempDir('lcu-startup-');
  let handle = null;
  const unhandled = [];
  const onUnhandled = (reason) => { unhandled.push(reason); };
  process.on('unhandledRejection', onUnhandled);
  try {
    delete process.env.LARPCODE_USAGE_DATA_DIR;
    const fx = createFixtureDb(path.join(rootDir, 'fixture'));
    const dataDir = path.join(rootDir, 'data');
    process.env.LARPCODE_DB = fx.dbPath;
    handle = await startServer({ dataDir, port: 0, now: FIXED_NOW, syncDelayMs: 350 });

    const before = { ...handle.sync.stats };
    assert.equal(before.started, 1);
    assert.equal(before.completed, 1);
    assert.equal(before.failed, 0);
    assert.equal(handle.sync.isSyncing(), false);

    const missingPathA = path.join(rootDir, 'missing-a', 'opencode.db');
    const missingPathB = path.join(rootDir, 'missing-b', 'opencode.db');

    // A (missing source) starts immediately and stays in flight for the worker
    // delay. B then C are requested while A is still running, with no awaits
    // between the three triggers.
    const pA = handle.sync.trigger({ kind: 'settings', force: true, srcPath: missingPathA });
    assert.equal(handle.sync.isSyncing(), true, 'A should be in flight');
    assert.equal(handle.sync.stats.started - before.started, 1);
    const pB = handle.sync.trigger({ kind: 'settings', force: true, srcPath: missingPathB });
    const pC = handle.sync.trigger({ kind: 'settings', force: true, srcPath: fx.dbPath });
    assert.equal(handle.sync.stats.started - before.started, 1, 'B and C must not start while A is in flight');

    const [rA, rB, rC] = await Promise.all([pA, pB, pC]);

    // A ran and failed on its missing source; the follow-up triggers never reject.
    assert.equal(rA.ok, false);
    assert.equal(typeof rA.error, 'string');
    // B was superseded before starting; B and C both settle with C's success.
    assert.equal(rB.ok, true);
    assert.equal(rC.ok, true);
    assert.equal(rB.error, undefined);
    assert.equal(rC.error, undefined);

    assert.equal(handle.sync.stats.started - before.started, 2, 'only A and C should start (B never runs)');
    assert.equal(handle.sync.stats.failed - before.failed, 1, 'only A should fail');
    assert.equal(handle.sync.stats.completed - before.completed, 1, 'only C should complete');
    assert.equal(handle.sync.stats.crashed, before.crashed);
    assert.equal(handle.sync.stats.joined, before.joined);
    assert.equal(handle.sync.isSyncing(), false);

    const st = await httpJson(handle.url, '/api/status');
    assert.equal(st.status, 200);
    assert.equal(st.body.source.readable, true);
    assert.equal(st.body.source.syncing, false);
    assert.equal(st.body.source.lastSyncError, null);
    assert.equal(st.body.source.path, fx.dbPath);
    assert.equal(st.body.source.path, handle.ledger.resolvedSourcePath());
    assert.equal(st.body.ledger.records, 9);
    assert.equal(st.body.ledger.sessions, 4);
    assert.match(st.body.signature, /^9:/);

    // Let any stray unhandled rejection surface before asserting.
    await sleep(50);
    assert.deepEqual(unhandled, [], 'no unhandled rejections should occur');
  } finally {
    process.removeListener('unhandledRejection', onUnhandled);
    if (handle) {
      try { await handle.close(); } catch { /* ignore */ }
    }
    restoreEnv(saved);
    rmDir(rootDir);
  }
});

// ---------------------------------------------------------------------------
// 9. Join of the in-flight source cancels a queued follow-up (A -> B -> A)
// ---------------------------------------------------------------------------

test('joining the in-flight source cancels a queued follow-up for another path (A->B->A)', async () => {
  const saved = saveEnv();
  const rootDir = makeTempDir('lcu-startup-');
  let handle = null;
  const unhandled = [];
  const onUnhandled = (reason) => { unhandled.push(reason); };
  process.on('unhandledRejection', onUnhandled);
  try {
    delete process.env.LARPCODE_USAGE_DATA_DIR;
    const fx = createFixtureDb(path.join(rootDir, 'fixture'));
    const dataDir = path.join(rootDir, 'data');
    process.env.LARPCODE_DB = fx.dbPath;
    handle = await startServer({ dataDir, port: 0, now: FIXED_NOW, syncDelayMs: 350 });

    const before = { ...handle.sync.stats };
    assert.equal(before.started, 1);
    assert.equal(before.completed, 1);
    assert.equal(before.failed, 0);
    assert.equal(handle.sync.isSyncing(), false);

    const missingPathB = path.join(rootDir, 'missing-b', 'opencode.db');

    // A valid fixture sync starts; B queues behind it, then A joins the
    // in-flight job and must drop the queued B follow-up (latest path wins).
    const pA = handle.sync.trigger({ kind: 'settings', force: true, srcPath: fx.dbPath });
    assert.equal(handle.sync.isSyncing(), true, 'A should be in flight');
    assert.equal(handle.sync.stats.started - before.started, 1);
    const pB = handle.sync.trigger({ kind: 'settings', force: true, srcPath: missingPathB });
    const pA2 = handle.sync.trigger({ kind: 'settings', force: true, srcPath: fx.dbPath });
    assert.equal(handle.sync.stats.started - before.started, 1, 'B and A2 must not start while A is in flight');

    const [rA, rB, rA2] = await Promise.all([pA, pB, pA2]);

    assert.equal(rA.ok, true);
    assert.equal(rA2.ok, true);
    assert.deepEqual(rB, { cancelled: true });

    assert.equal(handle.sync.stats.started - before.started, 1, 'only the in-flight A job should run; B never starts');
    assert.equal(handle.sync.stats.failed - before.failed, 0, 'cancelled B must not run or fail');
    assert.equal(handle.sync.stats.completed - before.completed, 1);
    assert.equal(handle.sync.stats.crashed, before.crashed);
    assert.equal(handle.sync.stats.skipped, before.skipped);
    assert.equal(handle.sync.stats.joined - before.joined, 1);
    assert.equal(handle.sync.isSyncing(), false);

    const st = await httpJson(handle.url, '/api/status');
    assert.equal(st.status, 200);
    assert.equal(st.body.source.syncing, false);
    assert.equal(st.body.source.readable, true);
    assert.equal(st.body.source.path, fx.dbPath);
    assert.equal(st.body.source.lastSyncError, null);
    assert.equal(st.body.source.recordCount, 9);
    assert.equal(st.body.ledger.records, 9);
    assert.equal(handle.ledger.getSourceFingerprint(), fingerprintSource(fx.dbPath), 'stored fingerprint must match fixture A');

    // Let any stray unhandled rejection surface before asserting.
    await sleep(50);
    assert.deepEqual(unhandled, [], 'no unhandled rejections should occur');
  } finally {
    process.removeListener('unhandledRejection', onUnhandled);
    if (handle) {
      try { await handle.close(); } catch { /* ignore */ }
    }
    restoreEnv(saved);
    rmDir(rootDir);
  }
});

'use strict';

/**
 * Lane F — ledger unit tests against a deterministic fixture source DB.
 * Uses only temp directories and a fixed injected clock; never touches real app data.
 */

const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { createFixtureDb, localMs } = require('./fixtures.js');
const { makeTempDir, rmDir, writeJsonFile, findCanary } = require('./helpers.js');
const ledgerModule = require('../src/server/ledger.js');

const { Ledger, DEFAULTS } = ledgerModule;
const FIXED_NOW = localMs(2026, 11, 5, 12, 0, 0);
const EXPECTED_DEFAULTS = {
  dataSourcePath: '',
  budgets: { sessionTokens: 250000000, weeklyTokens: 1000000000, dailyTokens: 0 },
  weeklyResetDay: 1,
  weeklyResetHour: 0,
  theme: 'light',
  refreshSeconds: 20,
};

let rootDir;
let fx;
let savedDbEnv;
let savedDataDirEnv;
const openLedgers = [];

function newLedger(dataDir, now = FIXED_NOW) {
  const l = new Ledger({ dataDir, now });
  openLedgers.push(l);
  return l;
}

function closeAndForget(l) {
  try { l.close(); } catch { /* ignore */ }
  const i = openLedgers.indexOf(l);
  if (i >= 0) openLedgers.splice(i, 1);
}

function withDbEnv(value, fn) {
  const prev = process.env.LARPCODE_DB;
  if (value === undefined) delete process.env.LARPCODE_DB;
  else process.env.LARPCODE_DB = value;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.LARPCODE_DB;
    else process.env.LARPCODE_DB = prev;
  }
}

before(() => {
  savedDbEnv = process.env.LARPCODE_DB;
  savedDataDirEnv = process.env.LARPCODE_USAGE_DATA_DIR;
  delete process.env.LARPCODE_USAGE_DATA_DIR;
  delete process.env.LARPCODE_DB;
  rootDir = makeTempDir('lcu-ledger-');
  fx = createFixtureDb(path.join(rootDir, 'fixture'));
});

after(() => {
  for (const l of openLedgers.splice(0)) {
    try { l.close(); } catch { /* ignore */ }
  }
  if (savedDataDirEnv === undefined) delete process.env.LARPCODE_USAGE_DATA_DIR;
  else process.env.LARPCODE_USAGE_DATA_DIR = savedDataDirEnv;
  if (savedDbEnv === undefined) delete process.env.LARPCODE_DB;
  else process.env.LARPCODE_DB = savedDbEnv;
  rmDir(rootDir);
});

describe('module exports and defaults', () => {
  test('exports a Ledger constructor with .Ledger and .DEFAULTS', () => {
    assert.equal(typeof ledgerModule, 'function');
    assert.equal(ledgerModule.Ledger, Ledger);
    assert.equal(typeof Ledger, 'function');
    assert.equal(typeof Ledger.prototype.init, 'function');
    assert.equal(typeof Ledger.prototype.syncNow, 'function');
    assert.equal(typeof Ledger.prototype.getStatus, 'function');
    assert.equal(typeof Ledger.prototype.getSettings, 'function');
    assert.equal(typeof Ledger.prototype.updateSettings, 'function');
    assert.equal(typeof Ledger.prototype.resolvedSourcePath, 'function');
    assert.equal(typeof Ledger.prototype.autoDetectedPath, 'function');
    assert.equal(typeof Ledger.prototype.close, 'function');
    assert.deepEqual(DEFAULTS, EXPECTED_DEFAULTS);
    assert.equal(ledgerModule.DEFAULTS.budgets.sessionTokens, 250000000);
    assert.equal(ledgerModule.DEFAULTS.budgets.weeklyTokens, 1000000000);
    assert.equal(ledgerModule.DEFAULTS.budgets.dailyTokens, 0);
    assert.equal(ledgerModule.DEFAULTS.weeklyResetDay, 1);
    assert.equal(ledgerModule.DEFAULTS.weeklyResetHour, 0);
    assert.equal(ledgerModule.DEFAULTS.theme, 'light');
    assert.equal(ledgerModule.DEFAULTS.refreshSeconds, 20);
  });
});

describe('fresh ledger sync on fixture', () => {
  let dataDir;
  let ledger;
  let status;

  function sumTokens(l) {
    return l.db.prepare('SELECT SUM(tokens_total) AS s FROM records').get().s;
  }

  before(() => {
    dataDir = path.join(rootDir, 'shared-data');
    process.env.LARPCODE_DB = fx.dbPath;
    ledger = newLedger(dataDir);
    ledger.init();
    status = ledger.syncNow();
  });

  after(() => {
    closeAndForget(ledger);
    if (savedDbEnv === undefined) delete process.env.LARPCODE_DB;
    else process.env.LARPCODE_DB = savedDbEnv;
  });

  test('status reports readable source, counts and ledger totals', () => {
    assert.equal(status.source.readable, true);
    assert.equal(status.source.exists, true);
    assert.equal(status.source.error, null);
    assert.equal(status.source.lastSyncError, null);
    assert.equal(status.source.lastSyncAt, FIXED_NOW);
    assert.equal(status.source.path, path.resolve(fx.dbPath));
    assert.equal(status.source.recordCount, 9);
    assert.equal(status.source.sessionCount, 4);
    assert.equal(status.source.promptCount, 4);
    assert.equal(status.source.firstEventAt, localMs(2026, 11, 2, 9, 0, 0));
    assert.equal(status.source.lastEventAt, localMs(2026, 11, 5, 11, 0, 0));
    assert.equal(typeof status.source.lastSyncDurationMs, 'number');
    assert.ok(status.source.lastSyncDurationMs >= 0);

    assert.equal(status.ledger.path, ledger.ledgerPath);
    assert.equal(status.ledger.records, 9);
    assert.equal(status.ledger.sessions, 4);
    assert.equal(status.ledger.prompts, 4);
    assert.ok(status.ledger.sizeBytes > 0);

    assert.equal(ledger.db.prepare('SELECT COUNT(*) AS c FROM records').get().c, 9);
    assert.equal(ledger.db.prepare('SELECT COUNT(*) AS c FROM sessions').get().c, 4);
    assert.equal(ledger.db.prepare('SELECT COUNT(*) AS c FROM prompts').get().c, 4);
    const meta = Object.fromEntries(ledger.db.prepare('SELECT key, value FROM meta').all().map((r) => [r.key, r.value]));
    assert.equal(meta.last_sync_at, String(FIXED_NOW));
    assert.equal(meta.last_sync_error, '');
    assert.equal(meta.source_record_count, '9');
    assert.equal(meta.source_session_count, '4');
    assert.equal(meta.source_prompt_count, '4');
    assert.equal(meta.schema_version, '1');
  });

  test('sums record tokens and per-bucket totals from message-level rows', () => {
    const sums = ledger.db.prepare(`SELECT COUNT(*) AS n,
      SUM(tokens_input) AS input, SUM(tokens_output) AS output, SUM(tokens_reasoning) AS reasoning,
      SUM(tokens_cache_read) AS cacheRead, SUM(tokens_cache_write) AS cacheWrite,
      SUM(tokens_total) AS total, SUM(cost) AS cost, SUM(has_error) AS errors FROM records`).get();
    assert.equal(sums.n, fx.summary.records);
    assert.equal(sums.total, 50265);
    assert.equal(sums.total, fx.summary.totalTokens);
    assert.equal(sums.input, fx.summary.tokens.input);
    assert.equal(sums.input, 8600);
    assert.equal(sums.output, fx.summary.tokens.output);
    assert.equal(sums.output, 1900);
    assert.equal(sums.reasoning, fx.summary.tokens.reasoning);
    assert.equal(sums.reasoning, 1100);
    assert.equal(sums.cacheRead, fx.summary.tokens.cacheRead);
    assert.equal(sums.cacheRead, 38200);
    assert.equal(sums.cacheWrite, fx.summary.tokens.cacheWrite);
    assert.equal(sums.cacheWrite, 465);
    assert.ok(Math.abs(sums.cost - fx.summary.cost) < 1e-9);
    assert.equal(sums.errors, 1);

    // Sample record mapping: timing, model, agent, project and session metadata.
    const root1 = ledger.db.prepare('SELECT * FROM records WHERE id = ?').get('msg_a1000_root1');
    assert.equal(root1.session_id, 'ses_root1');
    assert.equal(root1.project_id, 'prj_home');
    assert.equal(root1.project_name, 'Home');
    assert.equal(root1.session_parent_id, null);
    assert.equal(root1.agent, 'build');
    assert.equal(root1.model, 'model-a');
    assert.equal(root1.provider, 'prov');
    assert.equal(root1.variant, 'default');
    assert.equal(root1.created_at, localMs(2026, 11, 2, 10, 0, 0));
    assert.equal(root1.completed_at, localMs(2026, 11, 2, 10, 0, 0) + 5000);
    assert.equal(root1.first_token_at, localMs(2026, 11, 2, 10, 0, 0) + 500);
    assert.equal(root1.duration_ms, 5000);
    assert.equal(root1.ttft_ms, 500);
    assert.equal(root1.finish, 'tool-calls');
    assert.equal(root1.has_error, 0);
    assert.equal(root1.cost, 0.03125);
    assert.equal(root1.synced_at, FIXED_NOW);

    const child1 = ledger.db.prepare('SELECT * FROM records WHERE id = ?').get('msg_a1610_child1');
    assert.equal(child1.session_parent_id, 'ses_root1');
    assert.equal(child1.project_id, 'prj_home');
    assert.equal(child1.agent, 'explore');
    assert.equal(child1.model, 'model-b');
    assert.equal(child1.variant, 'max');
    assert.equal(child1.finish, 'stop');

    const root2 = ledger.db.prepare('SELECT * FROM records WHERE id = ?').get('msg_c1100_root2');
    assert.equal(root2.session_parent_id, null);
    assert.equal(root2.project_id, 'prj_work');
    assert.equal(root2.project_name, 'alpha');
    assert.equal(root2.model, 'model-c');
    assert.equal(root2.provider, 'prov2');
    assert.equal(root2.variant, 'default');
    assert.equal(root2.agent, 'general');
    assert.equal(root2.duration_ms, 4350);
    assert.equal(root2.ttft_ms, 350);
    assert.equal(root2.finish, 'stop');
  });

  test('sessions store parent links and per-session prompts_count', () => {
    const rows = ledger.db.prepare(
      'SELECT id, prompts_count, parent_id, project_name, project_path, title, agent, archived FROM sessions'
    ).all();
    assert.equal(rows.length, fx.summary.sessions);
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const id of fx.summary.sessionIds) {
      const s = byId.get(id);
      assert.ok(s, `missing session ${id}`);
      assert.equal(s.prompts_count, fx.summary.promptsBySession[id], `prompts_count for ${id}`);
      const count = ledger.db.prepare('SELECT COUNT(*) AS c FROM records WHERE session_id = ?').get(id).c;
      assert.equal(count, fx.summary.recordsBySession[id], `record count for ${id}`);
    }
    assert.equal(byId.get('ses_root1').prompts_count, 2);
    assert.equal(byId.get('ses_child1').prompts_count, 1);
    assert.equal(byId.get('ses_root2').prompts_count, 1);
    assert.equal(byId.get('ses_child2').prompts_count, 0);
    assert.equal(byId.get('ses_root1').parent_id, null);
    assert.equal(byId.get('ses_root2').parent_id, null);
    assert.equal(byId.get('ses_child1').parent_id, 'ses_root1');
    assert.equal(byId.get('ses_child2').parent_id, 'ses_root2');
    assert.equal(byId.get('ses_root1').project_name, 'Home');
    assert.equal(byId.get('ses_root2').project_name, 'alpha');
    assert.equal(byId.get('ses_root1').title, 'Fixture root');
    assert.equal(byId.get('ses_child2').agent, 'general');
    assert.equal(byId.get('ses_root1').archived, 0);
    // Prompts table stores ids/timestamps and session links only.
    const promptCols = ledger.db.prepare('PRAGMA table_info(prompts)').all().map((c) => c.name).sort();
    assert.deepEqual(promptCols, ['created_at', 'id', 'session_id']);
    assert.equal(ledger.db.prepare('SELECT COUNT(*) AS c FROM prompts WHERE session_id = ?').get('ses_root1').c, 2);
    assert.equal(ledger.db.prepare('SELECT COUNT(*) AS c FROM prompts WHERE session_id = ?').get('ses_child2').c, 0);
  });

  test('tool_calls extraction: 17 calls across 8 categories with skill/mcp/agents details', () => {
    const recRows = ledger.db.prepare('SELECT id, tool_calls FROM records').all();
    const allTools = [];
    for (const r of recRows) {
      const tools = JSON.parse(r.tool_calls);
      assert.ok(Array.isArray(tools), `tool_calls for ${r.id} must be a JSON array`);
      for (const t of tools) {
        for (const k of Object.keys(t)) {
          assert.ok(['name', 'status', 'category', 'skill'].includes(k), `unexpected tool key ${k} in ${r.id}`);
        }
        allTools.push(t);
      }
    }
    assert.equal(allTools.length, 17);
    assert.equal(allTools.length, fx.summary.toolCalls);

    const catCalls = {};
    for (const t of allTools) catCalls[t.category] = (catCalls[t.category] || 0) + 1;
    assert.deepEqual(catCalls, fx.summary.categoryCalls);
    assert.deepEqual(Object.keys(catCalls).sort(), ['agents', 'code', 'files', 'mcp', 'other', 'shell', 'skills', 'web']);
    assert.equal(catCalls.shell, 4);
    assert.equal(catCalls.files, 7);
    assert.ok(catCalls.skills >= 1 && catCalls.mcp >= 1 && catCalls.agents >= 1);

    const nameCalls = {};
    for (const t of allTools) nameCalls[t.name] = (nameCalls[t.name] || 0) + 1;
    assert.deepEqual(nameCalls, Object.fromEntries(fx.summary.tools.map((t) => [t.name, t.calls])));
    assert.equal(nameCalls.shell, 4);
    assert.equal(nameCalls.read, 4);

    const skillTools = allTools.filter((t) => t.name === 'skill');
    assert.equal(skillTools.length, 1);
    assert.equal(skillTools[0].category, 'skills');
    assert.equal(skillTools[0].skill, 'impeccable');
    assert.equal(skillTools[0].status, 'completed');

    const mcpTool = allTools.find((t) => t.name === 'second-brain_search');
    assert.ok(mcpTool);
    assert.equal(mcpTool.category, 'mcp');

    const sub = allTools.find((t) => t.name === 'subagent');
    assert.ok(sub);
    assert.equal(sub.category, 'agents');
    assert.equal(sub.status, 'running');

    const question = allTools.find((t) => t.name === 'question');
    assert.ok(question);
    assert.equal(question.category, 'other');
    const webfetch = allTools.find((t) => t.name === 'webfetch');
    assert.ok(webfetch);
    assert.equal(webfetch.category, 'web');
    const execute = allTools.find((t) => t.name === 'execute');
    assert.ok(execute);
    assert.equal(execute.category, 'code');

    for (const t of allTools) {
      if (t.name !== 'skill') assert.ok(!('skill' in t), `non-skill tool ${t.name} must not carry skill`);
    }
  });

  test('error record stored with error metadata and zero tokens', () => {
    const err = ledger.db.prepare('SELECT * FROM records WHERE id = ?').get('msg_a1700_root2_err');
    assert.ok(err);
    assert.equal(err.session_id, 'ses_root2');
    assert.equal(err.has_error, 1);
    assert.equal(err.error_type, 'provider.free-limit');
    assert.equal(err.error_status, 429);
    assert.equal(err.tokens_total, 0);
    assert.equal(err.tokens_input, 0);
    assert.equal(err.tokens_output, 0);
    assert.equal(err.tokens_reasoning, 0);
    assert.equal(err.tokens_cache_read, 0);
    assert.equal(err.tokens_cache_write, 0);
    assert.equal(err.finish, 'error');
    assert.equal(err.agent, 'general');
    assert.equal(err.model, 'model-a');
    assert.equal(err.tool_calls, '[]');
    assert.equal(err.cost, 0);

    const totalErrors = ledger.db.prepare('SELECT COUNT(*) AS c FROM records WHERE has_error = 1').get().c;
    assert.equal(totalErrors, 1);
    assert.equal(totalErrors, fx.summary.errors);
    const stray = ledger.db.prepare(
      'SELECT COUNT(*) AS c FROM records WHERE id <> ? AND (has_error <> 0 OR error_type IS NOT NULL OR error_status IS NOT NULL)'
    ).get('msg_a1700_root2_err').c;
    assert.equal(stray, 0);
  });

  test('only qualifying assistant rows are imported', () => {
    const ids = ledger.db.prepare('SELECT id FROM records ORDER BY id').all().map((r) => r.id);
    assert.equal(ids.length, 9);
    assert.deepEqual(ids, [...fx.summary.recordIds].sort());
    assert.ok(fx.summary.nonQualifyingMessageIds.length > 0);
    for (const bad of fx.summary.nonQualifyingMessageIds) {
      assert.ok(!ids.includes(bad), `non-qualifying row imported: ${bad}`);
    }
    assert.ok(!ids.includes('msg_a1705_root2_empty'));
    assert.ok(!ids.includes('syn_a1710_root2'));
    assert.ok(!ids.includes('sys_a1715_root2'));
  });

  test('invalid JSON and non-qualifying assistant rows on a fixture copy are skipped', () => {
    const dir = path.join(rootDir, 'garbage-fixture');
    const fx2 = createFixtureDb(dir);
    const ts = localMs(2026, 11, 2, 12, 0, 0);
    const extra = [
      ['msg_x_invalid_json', 'ses_root1', 'assistant', 900, ts, ts, '{not valid json'],
      ['msg_x_array_json', 'ses_root1', 'assistant', 901, ts + 1, ts + 1, '[1,2,3]'],
      ['msg_x_null_json', 'ses_root1', 'assistant', 902, ts + 2, ts + 2, 'null'],
      ['msg_x_empty_obj', 'ses_root1', 'assistant', 903, ts + 3, ts + 3, '{"agent":"build","content":[]}'],
      ['msg_x_string_json', 'ses_root1', 'assistant', 904, ts + 4, ts + 4, '"just a string"'],
    ];
    const src = new DatabaseSync(fx2.dbPath);
    try {
      const ins = src.prepare(
        'INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)'
      );
      for (const e of extra) ins.run(...e);
    } finally {
      src.close();
    }

    const l = newLedger(path.join(rootDir, 'garbage-data'));
    l.init();
    const st = withDbEnv(fx2.dbPath, () => l.syncNow());
    assert.equal(st.source.readable, true);
    assert.equal(st.ledger.records, 9);
    assert.equal(l.records, 9);
    assert.equal(sumTokens(l), fx2.summary.totalTokens);
    const ids = l.db.prepare('SELECT id FROM records ORDER BY id').all().map((r) => r.id);
    assert.deepEqual(ids, [...fx2.summary.recordIds].sort());
    for (const e of extra) assert.ok(!ids.includes(e[0]), `garbage row imported: ${e[0]}`);
    closeAndForget(l);
  });

  test('second syncNow is idempotent and keeps counts, tokens and lastSyncAt', () => {
    const st = ledger.syncNow();
    assert.equal(st.source.readable, true);
    assert.equal(st.source.error, null);
    assert.equal(st.source.lastSyncAt, FIXED_NOW);
    assert.equal(st.ledger.records, 9);
    assert.equal(st.ledger.sessions, 4);
    assert.equal(st.ledger.prompts, 4);
    assert.equal(st.source.recordCount, 9);
    assert.equal(st.source.sessionCount, 4);
    assert.equal(st.source.promptCount, 4);
    assert.equal(ledger.db.prepare('SELECT COUNT(*) AS c FROM records').get().c, 9);
    assert.equal(ledger.db.prepare('SELECT COUNT(*) AS c FROM sessions').get().c, 4);
    assert.equal(ledger.db.prepare('SELECT COUNT(*) AS c FROM prompts').get().c, 4);
    assert.equal(sumTokens(ledger), 50265);
    const tools = ledger.db.prepare('SELECT tool_calls FROM records').all()
      .reduce((n, r) => n + JSON.parse(r.tool_calls).length, 0);
    assert.equal(tools, 17);
    const ids = ledger.db.prepare('SELECT id FROM records ORDER BY id').all().map((r) => r.id);
    assert.deepEqual(ids, [...fx.summary.recordIds].sort());
  });

  test('ledger DB bytes (plus -wal/-shm when present) and rows are canary-free', () => {
    assert.ok(fs.existsSync(ledger.ledgerPath));
    const files = [ledger.ledgerPath, ledger.ledgerPath + '-wal', ledger.ledgerPath + '-shm'];
    for (const f of files) {
      if (!fs.existsSync(f)) continue;
      const buf = fs.readFileSync(f);
      assert.equal(findCanary(buf.toString('latin1'), fx.summary.canaries), null, `canary in ${path.basename(f)} (latin1)`);
      assert.equal(findCanary(buf.toString('utf8'), fx.summary.canaries), null, `canary in ${path.basename(f)} (utf8)`);
    }
    for (const table of ['records', 'sessions', 'prompts', 'meta']) {
      const rows = ledger.db.prepare(`SELECT * FROM ${table}`).all();
      assert.equal(findCanary(JSON.stringify(rows), fx.summary.canaries), null, `canary in table ${table}`);
    }
  });

  test('getters and WAL journal mode', () => {
    assert.equal(ledger.records, 9);
    assert.equal(ledger.sessions, 4);
    assert.equal(ledger.prompts, 4);
    assert.equal(ledger.records, fx.summary.records);
    assert.equal(ledger.sessions, fx.summary.sessions);
    assert.equal(ledger.prompts, fx.summary.prompts);
    const jm = ledger.db.prepare('PRAGMA journal_mode').get();
    assert.equal(String(jm.journal_mode).toLowerCase(), 'wal');
  });
});

describe('settings', () => {
  let dataDir;
  let ledger;

  before(() => {
    dataDir = path.join(rootDir, 'settings-data');
    ledger = newLedger(dataDir);
    ledger.init();
  });

  after(() => {
    closeAndForget(ledger);
  });

  test('fresh init creates dataDir and returns exact defaults (also on disk)', () => {
    assert.ok(fs.existsSync(dataDir));
    const s = ledger.getSettings();
    assert.deepEqual(s, EXPECTED_DEFAULTS);
    assert.deepEqual(s, DEFAULTS);
    // Returned settings are a copy: mutating them must not affect the ledger.
    s.budgets.dailyTokens = 999;
    s.theme = 'dark';
    assert.deepEqual(ledger.getSettings(), EXPECTED_DEFAULTS);
    const onDisk = JSON.parse(fs.readFileSync(ledger.settingsPath, 'utf8'));
    assert.deepEqual(onDisk, EXPECTED_DEFAULTS);
    assert.ok(fs.existsSync(path.join(dataDir, 'ledger.sqlite')));
  });

  test('updateSettings deep-merges budgets and persists atomically', () => {
    const r1 = ledger.updateSettings({ budgets: { weeklyTokens: 500000000 } });
    assert.deepEqual(r1.budgets, { sessionTokens: 250000000, weeklyTokens: 500000000, dailyTokens: 0 });
    assert.equal(r1.theme, 'light');
    assert.deepEqual(ledger.getSettings(), r1);
    assert.deepEqual(JSON.parse(fs.readFileSync(ledger.settingsPath, 'utf8')), r1);
    assert.equal(DEFAULTS.budgets.weeklyTokens, 1000000000, 'DEFAULTS must not be mutated');

    const r2 = ledger.updateSettings({
      budgets: { dailyTokens: 5000 },
      theme: 'system',
      weeklyResetDay: 0,
      weeklyResetHour: 23,
      refreshSeconds: 3600,
      dataSourcePath: 'C:\\data\\custom.db',
    });
    assert.deepEqual(r2, {
      dataSourcePath: 'C:\\data\\custom.db',
      budgets: { sessionTokens: 250000000, weeklyTokens: 500000000, dailyTokens: 5000 },
      weeklyResetDay: 0,
      weeklyResetHour: 23,
      theme: 'system',
      refreshSeconds: 3600,
    });
    assert.deepEqual(ledger.getSettings(), r2);
    assert.deepEqual(JSON.parse(fs.readFileSync(ledger.settingsPath, 'utf8')), r2);

    // Boundary values accepted (0 budgets, day 6, hour 0, refresh 5, dark, empty source).
    const r3 = ledger.updateSettings({
      budgets: { sessionTokens: 0, dailyTokens: 0 },
      theme: 'dark',
      weeklyResetDay: 6,
      weeklyResetHour: 0,
      refreshSeconds: 5,
      dataSourcePath: '',
    });
    assert.equal(r3.budgets.sessionTokens, 0);
    assert.equal(r3.budgets.dailyTokens, 0);
    assert.equal(r3.budgets.weeklyTokens, 500000000);
    assert.equal(r3.weeklyResetDay, 6);
    assert.equal(r3.weeklyResetHour, 0);
    assert.equal(r3.theme, 'dark');
    assert.equal(r3.refreshSeconds, 5);
    assert.equal(r3.dataSourcePath, '');
    assert.deepEqual(ledger.getSettings(), r3);
    assert.equal(DEFAULTS.theme, 'light');
    assert.equal(DEFAULTS.budgets.sessionTokens, 250000000);
    assert.equal(DEFAULTS.refreshSeconds, 20);
  });

  test('new Ledger instance on the same dataDir re-reads persisted settings', () => {
    const custom = ledger.updateSettings({
      dataSourcePath: path.join(rootDir, 'persisted-source.db'),
      budgets: { sessionTokens: 123456, weeklyTokens: 654321, dailyTokens: 777 },
      weeklyResetDay: 3,
      weeklyResetHour: 9,
      theme: 'dark',
      refreshSeconds: 45,
    });
    const reopened = newLedger(dataDir);
    reopened.init();
    assert.deepEqual(reopened.getSettings(), custom);
    assert.equal(reopened.getSettings().budgets.sessionTokens, 123456);
    assert.equal(reopened.getSettings().weeklyResetDay, 3);
    assert.equal(reopened.getSettings().weeklyResetHour, 9);
    assert.equal(reopened.getSettings().theme, 'dark');
    assert.equal(reopened.getSettings().refreshSeconds, 45);
    closeAndForget(reopened);
  });

  test('invalid settings throw Error with code BAD_REQUEST and change nothing', () => {
    const cases = [
      ['dailyTokens -1', { budgets: { dailyTokens: -1 } }],
      ['sessionTokens 1.5', { budgets: { sessionTokens: 1.5 } }],
      ['weeklyTokens NaN', { budgets: { weeklyTokens: NaN } }],
      ['weeklyTokens Infinity', { budgets: { weeklyTokens: Infinity } }],
      ['weeklyTokens string', { budgets: { weeklyTokens: '100' } }],
      ['budgets null', { budgets: null }],
      ['budgets array', { budgets: [] }],
      ['weeklyResetDay 7', { weeklyResetDay: 7 }],
      ['weeklyResetDay -1', { weeklyResetDay: -1 }],
      ['weeklyResetDay 1.5', { weeklyResetDay: 1.5 }],
      ['weeklyResetHour 24', { weeklyResetHour: 24 }],
      ['weeklyResetHour -1', { weeklyResetHour: -1 }],
      ['theme neon', { theme: 'neon' }],
      ['theme number', { theme: 123 }],
      ['refreshSeconds 1', { refreshSeconds: 1 }],
      ['refreshSeconds 4', { refreshSeconds: 4 }],
      ['refreshSeconds 4000', { refreshSeconds: 4000 }],
      ['refreshSeconds 3601', { refreshSeconds: 3601 }],
      ['refreshSeconds 10.5', { refreshSeconds: 10.5 }],
      ['dataSourcePath number', { dataSourcePath: 123 }],
      ['dataSourcePath null', { dataSourcePath: null }],
      ['dataSourcePath array', { dataSourcePath: ['x'] }],
      ['payload null', null],
      ['payload string', 'nope'],
      ['payload array', []],
      ['payload number', 42],
    ];
    const snapshot = ledger.getSettings();
    const diskBefore = fs.readFileSync(ledger.settingsPath, 'utf8');
    for (const [label, payload] of cases) {
      assert.throws(
        () => ledger.updateSettings(payload),
        (err) => {
          assert.ok(err instanceof Error, `${label}: expected Error`);
          assert.equal(err.code, 'BAD_REQUEST', `${label}: expected BAD_REQUEST`);
          assert.equal(typeof err.message, 'string', `${label}: message must be a string`);
          assert.ok(err.message.length > 0, `${label}: message must not be empty`);
          return true;
        },
        `${label}: expected updateSettings to throw`
      );
      assert.deepEqual(ledger.getSettings(), snapshot, `${label}: in-memory settings changed`);
      assert.equal(fs.readFileSync(ledger.settingsPath, 'utf8'), diskBefore, `${label}: settings.json changed`);
    }
  });
});

describe('settings healing', () => {
  test('corrupt or non-object settings.json is healed to defaults on init', () => {
    const samples = [
      ['invalid-json', '{ this is not valid json'],
      ['array-json', '[1,2,3]'],
      ['string-json', '"hello"'],
      ['empty-file', ''],
      ['all-invalid-fields', JSON.stringify({
        dataSourcePath: 42,
        budgets: { sessionTokens: -1, weeklyTokens: 'x', dailyTokens: 1.5 },
        weeklyResetDay: 9,
        weeklyResetHour: 99,
        theme: 'neon',
        refreshSeconds: 1,
      })],
    ];
    for (const [label, raw] of samples) {
      const dir = path.join(rootDir, `heal-${label}`);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'settings.json'), raw, 'utf8');
      const l = newLedger(dir);
      l.init();
      assert.deepEqual(l.getSettings(), EXPECTED_DEFAULTS, `${label}: healed settings`);
      const onDisk = JSON.parse(fs.readFileSync(l.settingsPath, 'utf8'));
      assert.deepEqual(onDisk, EXPECTED_DEFAULTS, `${label}: healed settings.json`);
      closeAndForget(l);
    }
  });

  test('valid fields survive while invalid fields are healed to defaults', () => {
    const dir = path.join(rootDir, 'heal-partial');
    fs.mkdirSync(dir, { recursive: true });
    writeJsonFile(path.join(dir, 'settings.json'), {
      dataSourcePath: 'keep-me.db',
      budgets: { weeklyTokens: 500, dailyTokens: -2, sessionTokens: 1.5 },
      weeklyResetDay: 2,
      weeklyResetHour: 99,
      theme: 'neon',
      refreshSeconds: 99999,
    });
    const l = newLedger(dir);
    l.init();
    const healed = {
      dataSourcePath: 'keep-me.db',
      budgets: { sessionTokens: 250000000, weeklyTokens: 500, dailyTokens: 0 },
      weeklyResetDay: 2,
      weeklyResetHour: 0,
      theme: 'light',
      refreshSeconds: 20,
    };
    assert.deepEqual(l.getSettings(), healed);
    assert.deepEqual(JSON.parse(fs.readFileSync(l.settingsPath, 'utf8')), healed);
    closeAndForget(l);
  });
});

describe('source resolution and failure path', () => {
  let dataDir;
  let ledger;

  before(() => {
    dataDir = path.join(rootDir, 'failure-data');
    ledger = newLedger(dataDir);
    ledger.init();
  });

  after(() => {
    closeAndForget(ledger);
  });

  test('resolvedSourcePath precedence is env > settings > autoDetectedPath', () => {
    const settingsPath = path.join(rootDir, 'from-settings.db');
    ledger.updateSettings({ dataSourcePath: settingsPath });
    withDbEnv(undefined, () => {
      assert.equal(ledger.resolvedSourcePath(), path.resolve(settingsPath));
    });
    withDbEnv(fx.dbPath, () => {
      assert.equal(ledger.resolvedSourcePath(), path.resolve(fx.dbPath));
    });
    ledger.updateSettings({ dataSourcePath: '' });
    withDbEnv(undefined, () => {
      const auto = ledger.autoDetectedPath();
      assert.equal(typeof auto, 'string');
      assert.ok(path.isAbsolute(auto));
      assert.ok(auto.endsWith('opencode.db'));
      assert.equal(ledger.resolvedSourcePath(), auto);
    });
  });

  test('missing source: readable=false, error set, ledger history and lastSyncAt retained', () => {
    withDbEnv(undefined, () => {
      ledger.updateSettings({ dataSourcePath: fx.dbPath });
      const ok = ledger.syncNow();
      assert.equal(ok.source.readable, true);
      assert.equal(ok.ledger.records, 9);
      assert.equal(ok.source.lastSyncAt, FIXED_NOW);

      const missing = path.join(rootDir, 'does-not-exist.db');
      ledger.updateSettings({ dataSourcePath: missing });
      const fail = ledger.syncNow();

      assert.equal(fail.source.readable, false);
      assert.equal(fail.source.exists, false);
      assert.equal(fail.source.path, path.resolve(missing));
      assert.equal(typeof fail.source.error, 'string');
      assert.ok(fail.source.error.length > 0);
      assert.equal(typeof fail.source.lastSyncError, 'string');
      assert.ok(fail.source.lastSyncError.length > 0);
      assert.equal(fail.source.error, fail.source.lastSyncError);
      // Durable history stays intact.
      assert.equal(fail.source.lastSyncAt, FIXED_NOW);
      assert.equal(fail.ledger.records, 9);
      assert.equal(fail.ledger.sessions, 4);
      assert.equal(fail.ledger.prompts, 4);
      assert.equal(ledger.records, 9);
      assert.equal(ledger.db.prepare('SELECT SUM(tokens_total) AS s FROM records').get().s, 50265);
      assert.equal(ledger.db.prepare('SELECT COUNT(*) AS c FROM records WHERE has_error = 1').get().c, 1);
      assert.equal(ledger.getStatus().source.readable, false);

      // Restoring a readable source clears the error.
      ledger.updateSettings({ dataSourcePath: fx.dbPath });
      const restored = ledger.syncNow();
      assert.equal(restored.source.readable, true);
      assert.equal(restored.source.exists, true);
      assert.equal(restored.source.error, null);
      assert.equal(restored.source.lastSyncError, null);
      assert.equal(restored.source.lastSyncAt, FIXED_NOW);
      assert.equal(restored.ledger.records, 9);
      assert.equal(ledger.db.prepare('SELECT SUM(tokens_total) AS s FROM records').get().s, 50265);
    });
  });

  test('broken source (not a database / missing tables): readable=false, history retained, recovers', () => {
    withDbEnv(undefined, () => {
      ledger.updateSettings({ dataSourcePath: fx.dbPath });
      assert.equal(ledger.syncNow().source.readable, true);

      const broken = path.join(rootDir, 'broken-source.db');
      fs.writeFileSync(broken, 'this is definitely not a sqlite database');
      ledger.updateSettings({ dataSourcePath: broken });
      const st = ledger.syncNow();
      assert.equal(st.source.readable, false);
      assert.equal(st.source.exists, true);
      assert.equal(typeof st.source.error, 'string');
      assert.ok(st.source.error.length > 0);
      assert.equal(st.ledger.records, 9);
      assert.equal(st.source.lastSyncAt, FIXED_NOW);
      assert.equal(ledger.db.prepare('SELECT SUM(tokens_total) AS s FROM records').get().s, 50265);

      const emptyDbPath = path.join(rootDir, 'empty-schema.db');
      const raw = new DatabaseSync(emptyDbPath);
      try { raw.exec('CREATE TABLE unrelated (x INTEGER)'); } finally { raw.close(); }
      ledger.updateSettings({ dataSourcePath: emptyDbPath });
      const st2 = ledger.syncNow();
      assert.equal(st2.source.readable, false);
      assert.equal(st2.source.exists, true);
      assert.equal(typeof st2.source.lastSyncError, 'string');
      assert.ok(st2.source.lastSyncError.length > 0);
      assert.equal(st2.ledger.records, 9);
      assert.equal(ledger.db.prepare('SELECT SUM(tokens_total) AS s FROM records').get().s, 50265);
      assert.equal(st2.source.lastSyncAt, FIXED_NOW);

      ledger.updateSettings({ dataSourcePath: fx.dbPath });
      const restored = ledger.syncNow();
      assert.equal(restored.source.readable, true);
      assert.equal(restored.source.error, null);
      assert.equal(restored.source.lastSyncError, null);
      assert.equal(restored.ledger.records, 9);
      assert.equal(ledger.db.prepare('SELECT SUM(tokens_total) AS s FROM records').get().s, 50265);
    });
  });

  test('missing source on a never-synced ledger reports unreadable without throwing', () => {
    const l = newLedger(path.join(rootDir, 'never-synced-data'));
    l.init();
    withDbEnv(undefined, () => {
      l.updateSettings({ dataSourcePath: path.join(rootDir, 'nope.db') });
      const before = l.getStatus();
      assert.equal(before.source.readable, false);
      assert.equal(before.source.exists, false);
      assert.equal(before.source.lastSyncAt, null);
      assert.equal(before.ledger.records, 0);
      const st = l.syncNow();
      assert.equal(st.source.readable, false);
      assert.equal(typeof st.source.lastSyncError, 'string');
      assert.ok(st.source.lastSyncError.length > 0);
      assert.equal(st.source.lastSyncAt, null);
      assert.equal(st.ledger.records, 0);
      assert.equal(st.ledger.sessions, 0);
      assert.equal(st.ledger.prompts, 0);
      // Pointing at the fixture recovers cleanly.
      l.updateSettings({ dataSourcePath: fx.dbPath });
      const ok = l.syncNow();
      assert.equal(ok.source.readable, true);
      assert.equal(ok.source.error, null);
      assert.equal(ok.ledger.records, 9);
    });
    closeAndForget(l);
  });
});

describe('close, clock injection and final state', () => {
  test('close() is idempotent', () => {
    const l = newLedger(path.join(rootDir, 'close-data'));
    l.init();
    withDbEnv(fx.dbPath, () => {
      const st = l.syncNow();
      assert.equal(st.ledger.records, 9);
    });
    l.close();
    assert.equal(l.db, null);
    assert.doesNotThrow(() => l.close());
    assert.doesNotThrow(() => l.close());
    assert.equal(l.db, null);
    assert.equal(l.records, 0);
    closeAndForget(l);
  });

  test('now injection: syncNow uses injected clock and re-sync updates lastSyncAt', () => {
    const l = newLedger(path.join(rootDir, 'clock-data'));
    const clock = { t: FIXED_NOW };
    const clocked = new Ledger({ dataDir: path.join(rootDir, 'clock-data'), now: () => clock.t });
    openLedgers.push(clocked);
    closeAndForget(l); // only use the clocked instance for this dataDir

    withDbEnv(fx.dbPath, () => {
      clocked.init();
      const first = clocked.syncNow();
      assert.equal(first.source.readable, true);
      assert.equal(first.source.lastSyncAt, FIXED_NOW);
      assert.equal(clocked.db.prepare('SELECT synced_at FROM records LIMIT 1').get().synced_at, FIXED_NOW);
      const idsFirst = clocked.db.prepare('SELECT id FROM records ORDER BY id').all().map((r) => r.id);

      clock.t = FIXED_NOW + 5 * 60 * 1000;
      const second = clocked.syncNow();
      assert.equal(second.source.readable, true);
      assert.equal(second.source.lastSyncAt, FIXED_NOW + 5 * 60 * 1000);
      assert.equal(second.source.lastSyncError, null);
      assert.equal(second.ledger.records, 9);
      assert.equal(second.ledger.sessions, 4);
      assert.equal(second.ledger.prompts, 4);
      assert.equal(clocked.db.prepare('SELECT COUNT(*) AS c FROM records').get().c, 9);
      assert.equal(clocked.db.prepare('SELECT SUM(tokens_total) AS s FROM records').get().s, 50265);
      assert.equal(clocked.db.prepare('SELECT MIN(synced_at) AS a FROM records').get().a, FIXED_NOW + 5 * 60 * 1000);
      assert.equal(clocked.db.prepare('SELECT MAX(synced_at) AS a FROM records').get().a, FIXED_NOW + 5 * 60 * 1000);
      const idsSecond = clocked.db.prepare('SELECT id FROM records ORDER BY id').all().map((r) => r.id);
      assert.deepEqual(idsSecond, idsFirst);
      const meta = Object.fromEntries(clocked.db.prepare('SELECT key, value FROM meta').all().map((r) => [r.key, r.value]));
      assert.equal(meta.last_sync_at, String(FIXED_NOW + 5 * 60 * 1000));
      // Original created_at timestamps are untouched by re-sync.
      const rec = clocked.db.prepare('SELECT created_at FROM records WHERE id = ?').get('msg_a1000_root1');
      assert.equal(rec.created_at, localMs(2026, 11, 2, 10, 0, 0));
    });
    closeAndForget(clocked);
  });

  test('numeric now injection and syncNow auto-init', () => {
    const injected = FIXED_NOW + 12345;
    const l = new Ledger({ dataDir: path.join(rootDir, 'numeric-now-data'), now: injected });
    openLedgers.push(l);
    assert.equal(l.db, null);
    withDbEnv(fx.dbPath, () => {
      const st = l.syncNow();
      assert.ok(l.db, 'syncNow should auto-init the ledger DB');
      assert.equal(st.source.readable, true);
      assert.equal(st.source.lastSyncAt, injected);
      assert.equal(st.ledger.records, 9);
      assert.equal(l.db.prepare('SELECT SUM(tokens_total) AS s FROM records').get().s, 50265);
    });
    closeAndForget(l);
  });
});

'use strict';

/**
 * Lane F — HTTP API integration tests against a deterministic fixture ledger.
 * Covers happy paths, filters, validation, exports, settings, and sync using
 * only temp directories and an ephemeral loopback port.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createFixtureDb, localMs } = require('./fixtures');
const {
  makeTempDir,
  rmDir,
  startTestServer,
  fetchJson,
  findCanary,
} = require('./helpers');

const FIXED_NOW = localMs(2026, 11, 5, 12, 0, 0);
const GAP_DAY = '2026-11-03';

let fixtureDir;
let fx;
let srv;

function assertApiError(res, status, code, label = '') {
  const prefix = label ? `${label}: ` : '';
  assert.equal(res.status, status, `${prefix}expected HTTP ${status}, got ${res.status} (${res.text.slice(0, 200)})`);
  assert.ok(res.body && typeof res.body === 'object', `${prefix}expected JSON error body`);
  assert.ok(res.body.error && typeof res.body.error === 'object', `${prefix}expected { error: { code, message } } shape`);
  assert.equal(res.body.error.code, code, `${prefix}unexpected error code`);
  assert.equal(typeof res.body.error.message, 'string', `${prefix}error.message must be a string`);
  assert.ok(res.body.error.message.length > 0, `${prefix}error.message must not be empty`);
}

function assertNoCanary(serialized, label = '') {
  const found = findCanary(serialized, fx.summary.canaries);
  assert.equal(found, null, `${label ? `${label}: ` : ''}canary leaked: ${found}`);
}

function csvLogicalLines(text) {
  assert.equal(typeof text, 'string', 'CSV body must be text');
  assert.ok(text.length > 0, 'CSV body must not be empty');
  const stripped = text.replace(/\r\n/g, '');
  assert.ok(!stripped.includes('\r'), 'CSV must not contain lone CR line endings');
  assert.ok(!stripped.includes('\n'), 'CSV must use CRLF line endings');
  const withoutTrailing = text.endsWith('\r\n') ? text.slice(0, -2) : text;
  return withoutTrailing.split('\r\n');
}

before(async () => {
  fixtureDir = makeTempDir('lcu-test-');
  fx = createFixtureDb(fixtureDir);
  srv = await startTestServer({ fixtureDb: fx, now: FIXED_NOW });
});

after(async () => {
  try {
    if (srv) {
      const dataDir = srv.dataDir;
      await srv.close();
      if (dataDir) rmDir(dataDir);
    }
  } finally {
    if (fixtureDir) rmDir(fixtureDir);
  }
});

// ---------------------------------------------------------------------------
// Status + static basics
// ---------------------------------------------------------------------------

test('GET /api/status returns the contract status shape with fixture counts', async () => {
  const res = await fetchJson(srv.url, '/api/status');
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /^application\/json/i);
  const body = res.body;
  assert.equal(body.ok, true);
  assert.equal(body.app.name, 'LarpCode Usage');
  assert.equal(body.app.version, '1.0.0');
  assert.equal(typeof body.timezone, 'string');
  assert.ok(body.timezone.length > 0, 'timezone must be non-empty');
  assert.equal(body.source.readable, true);
  assert.equal(body.source.recordCount, 9);
  assert.equal(body.ledger.records, 9);
  assert.equal(body.ledger.sessions, 4);
  assert.equal(body.ledger.prompts, 4);
  assert.equal(typeof body.ledger.sizeBytes, 'number');
  assert.ok(body.ledger.sizeBytes > 0, 'ledger.sizeBytes should be > 0');
  assert.equal(typeof body.signature, 'string');
  assert.match(body.signature, /^9:/);
  assert.equal(body.settings.budgets.sessionTokens, 250000000);
  assert.equal(body.settings.weeklyResetDay, 1);
  assertNoCanary(JSON.stringify(body), '/api/status');
  assertNoCanary(res.text, '/api/status raw');
});

test('static files, SPA fallback, and missing assets are served correctly', async () => {
  const root = await fetch(`${srv.url}/`);
  assert.equal(root.status, 200);
  assert.match(root.headers.get('content-type') || '', /^text\/html/i);
  const html = await root.text();
  assert.ok(html.includes('LarpCode Usage'));
  assert.ok(html.includes('<div id="app"'));

  const mimeCases = [
    ['/js/core.js', /^text\/javascript/i],
    ['/styles/tokens.css', /^text\/css/i],
    ['/assets/logo.svg', /^image\/svg\+xml/i],
    ['/assets/icon.ico', /^image\/x-icon/i],
  ];
  for (const [pathname, expectedType] of mimeCases) {
    const res = await fetch(srv.url + pathname);
    assert.equal(res.status, 200, `${pathname} should be 200`);
    assert.match(res.headers.get('content-type') || '', expectedType, `${pathname} content-type`);
    await res.arrayBuffer();
  }

  const spa = await fetch(`${srv.url}/sessions`);
  assert.equal(spa.status, 200);
  assert.match(spa.headers.get('content-type') || '', /^text\/html/i);
  const spaHtml = await spa.text();
  assert.ok(spaHtml.includes('<div id="app"'));

  const missing = await fetch(`${srv.url}/js/nope.js`);
  assert.equal(missing.status, 404);
  await missing.arrayBuffer();
});

// ---------------------------------------------------------------------------
// Analytics endpoints
// ---------------------------------------------------------------------------

test('GET /api/overview returns fixture totals, ranges, and attribution shape', async () => {
  const res = await fetchJson(srv.url, '/api/overview?range=all');
  assert.equal(res.status, 200);
  const body = res.body;
  assert.equal(body.range, 'all');
  assert.equal(body.totals.messages, 9);
  assert.deepEqual(body.totals.tokens, {
    input: 8600,
    output: 1900,
    reasoning: 1100,
    cacheRead: 38200,
    cacheWrite: 465,
    total: 50265,
  });
  assert.equal(body.totals.prompts, 4);
  assert.equal(body.totals.cost, 0.3046875);
  assert.equal(body.totals.toolCalls, 17);
  assert.equal(body.totals.errors, 1);
  assert.ok(body.attribution && typeof body.attribution === 'object');
  for (const key of ['models', 'agents', 'superagents', 'projects']) {
    assert.ok(Array.isArray(body.attribution[key]), `overview attribution.${key} should be an array`);
  }
  assert.ok(Array.isArray(body.insights), 'overview insights should be an array');
  assertNoCanary(res.text, '/api/overview?range=all');

  const def = await fetchJson(srv.url, '/api/overview');
  assert.equal(def.status, 200);
  assert.equal(def.body.range, 'all');
  assert.equal(def.body.totals.tokens.total, 50265);

  const today = await fetchJson(srv.url, '/api/overview?range=today');
  assert.equal(today.status, 200);
  assert.equal(today.body.range, 'today');
  assert.equal(today.body.totals.tokens.total, 10820);
  assert.equal(today.body.totals.messages, 1);
  assert.equal(today.body.totals.mostActiveDay.date, fx.summary.dayKeys.C);

  assertApiError(await fetchJson(srv.url, '/api/overview?range=bogus'), 400, 'bad_request', 'overview range');
});

test('GET /api/usage returns ordered categories, limits, periods, and validates period', async () => {
  const categoryOrder = ['subagent', 'skill', 'mcp', 'other'];
  for (const period of ['24h', '7d', 'all']) {
    const res = await fetchJson(srv.url, `/api/usage?period=${period}`);
    assert.equal(res.status, 200, `usage period=${period}`);
    assert.equal(res.body.period, period);
    const categories = res.body.attribution.categories;
    assert.equal(categories.length, 4, 'usage categories length');
    assert.deepEqual(categories.map((c) => c.key), categoryOrder);
    for (const row of categories) {
      assert.equal(typeof row.tokens, 'number');
      assert.equal(typeof row.records, 'number');
      assert.equal(typeof row.share, 'number');
      assert.ok(Number.isFinite(row.tokens) && Number.isFinite(row.records) && Number.isFinite(row.share));
    }
    for (const key of ['session', 'week', 'day']) {
      const row = res.body.limits[key];
      assert.ok(row && typeof row === 'object', `limits.${key} object`);
      assert.equal(typeof row.used, 'number', `limits.${key}.used`);
      assert.equal(typeof row.budget, 'number', `limits.${key}.budget`);
      assert.equal(typeof row.active, 'boolean', `limits.${key}.active`);
    }
    assertNoCanary(res.text, `/api/usage?period=${period}`);
  }

  const all = await fetchJson(srv.url, '/api/usage?period=all');
  assert.equal(all.body.totalTokens, 50265);
  assert.deepEqual(
    all.body.attribution.categories.map((c) => ({ key: c.key, tokens: c.tokens, records: c.records })),
    [
      { key: 'subagent', tokens: 6265, records: 2 },
      { key: 'skill', tokens: 2025, records: 1 },
      { key: 'mcp', tokens: 2025, records: 1 },
      { key: 'other', tokens: 44000, records: 7 },
    ],
  );

  const day = await fetchJson(srv.url, '/api/usage?period=24h');
  assert.equal(day.body.totalTokens, 18600);

  assertApiError(await fetchJson(srv.url, '/api/usage?period=bogus'), 400, 'bad_request', 'usage period');
});

test('GET /api/activity and /api/activity/day return daily buckets, gaps, and date validation', async () => {
  const res = await fetchJson(srv.url, '/api/activity');
  assert.equal(res.status, 200);
  const body = res.body;
  assert.ok(Array.isArray(body.daily));
  assert.equal(body.hours.length, 24);
  assert.equal(body.weekdayHour.length, 168);
  assert.ok(body.streaks && typeof body.streaks === 'object');
  const { A, B, C } = fx.summary.dayKeys;
  const dates = body.daily.map((d) => d.date);
  assert.ok(dates.includes(A) && dates.includes(B) && dates.includes(C), 'daily should include days A, B, C');
  const activeDates = body.daily.filter((d) => d.records > 0).map((d) => d.date);
  assert.deepEqual(activeDates, [A, B, C], 'exactly three active fixture days');
  assertNoCanary(res.text, '/api/activity');

  for (const [label, pathname] of [
    ['invalid calendar date', '/api/activity/day?date=2026-02-31'],
    ['non-date value', '/api/activity/day?date=nope'],
    ['missing date', '/api/activity/day'],
  ]) {
    assertApiError(await fetchJson(srv.url, pathname), 400, 'bad_request', label);
  }

  const dayA = await fetchJson(srv.url, `/api/activity/day?date=${A}`);
  assert.equal(dayA.status, 200);
  assert.equal(dayA.body.date, A);
  assert.equal(dayA.body.totals.tokens.total, 27425);
  assert.equal(dayA.body.totals.records, 6);
  assert.equal(dayA.body.totals.errors, 1);
  assert.ok(Array.isArray(dayA.body.sessions) && dayA.body.sessions.length > 0, 'day A sessions');
  for (const key of ['models', 'agents', 'tools', 'projects']) {
    assert.ok(Array.isArray(dayA.body[key]), `day A ${key} should be an array`);
  }
  assert.equal(dayA.body.hourly.length, 24);
  assertNoCanary(dayA.text, '/api/activity/day A');

  assert.ok(!Object.values(fx.summary.dayKeys).includes(GAP_DAY), 'gap day should not be a fixture day');
  const gap = await fetchJson(srv.url, `/api/activity/day?date=${GAP_DAY}`);
  assert.equal(gap.status, 200);
  assert.equal(gap.body.date, GAP_DAY);
  assert.equal(gap.body.totals.tokens.total, 0);
  assert.equal(gap.body.totals.records, 0);
  assert.equal(gap.body.totals.sessions, 0);
  assert.equal(gap.body.totals.prompts, 0);
  assert.equal(gap.body.totals.errors, 0);
});

test('GET /api/sessions supports filters, search, sorting, and detail lookup', async () => {
  const all = await fetchJson(srv.url, '/api/sessions?range=all');
  assert.equal(all.status, 200);
  assert.equal(all.body.total, 4);
  assert.equal(all.body.sessions.length, 4);
  assertNoCanary(all.text, '/api/sessions?range=all');

  const roots = await fetchJson(srv.url, '/api/sessions?range=all&filter=root');
  assert.equal(roots.status, 200);
  assert.equal(roots.body.total, 2);
  assert.ok(roots.body.sessions.every((s) => s.isSubagent === false));

  const subs = await fetchJson(srv.url, '/api/sessions?range=all&filter=subagent');
  assert.equal(subs.status, 200);
  assert.equal(subs.body.total, 2);
  assert.ok(subs.body.sessions.every((s) => s.isSubagent === true));

  const search = await fetchJson(srv.url, '/api/sessions?range=all&q=child');
  assert.equal(search.status, 200);
  assert.ok(search.body.total >= 1, 'q=child should match at least one session');
  assert.ok(search.body.sessions.some((s) => s.title === 'Child explorer'), 'q=child should find Child explorer');

  const sorted = await fetchJson(srv.url, '/api/sessions?range=all&sort=tokens');
  assert.equal(sorted.status, 200);
  assert.equal(sorted.body.total, 4);
  assert.equal(sorted.body.sessions.length, 4);
  for (let i = 1; i < sorted.body.sessions.length; i += 1) {
    assert.ok(
      sorted.body.sessions[i - 1].total >= sorted.body.sessions[i].total,
      'sort=tokens must be descending by total tokens',
    );
  }

  const project = await fetchJson(srv.url, '/api/sessions?range=all&project=prj_work');
  assert.equal(project.status, 200);
  assert.equal(project.body.total, 2);
  assert.ok(project.body.sessions.every((s) => s.projectId === 'prj_work'));

  for (const [label, query] of [
    ['invalid sort', 'sort=bogus'],
    ['invalid filter', 'filter=bogus'],
    ['invalid range', 'range=bogus'],
  ]) {
    assertApiError(await fetchJson(srv.url, `/api/sessions?${query}`), 400, 'bad_request', label);
  }

  const detail = await fetchJson(srv.url, '/api/sessions/ses_root1');
  assert.equal(detail.status, 200);
  assert.equal(detail.body.session.id, 'ses_root1');
  assert.equal(detail.body.records.length, 5);
  assert.equal(detail.body.promptTimes.length, 2);
  assertNoCanary(detail.text, '/api/sessions/ses_root1');

  const zero = await fetchJson(srv.url, '/api/sessions/ses_child2');
  assert.equal(zero.status, 200);
  assert.equal(zero.body.session.id, 'ses_child2');
  assert.equal(zero.body.records.length, 0);

  assertApiError(await fetchJson(srv.url, '/api/sessions/does-not-exist'), 404, 'not_found', 'missing session');
});

test('GET /api/models returns three models whose tokens sum to the ledger total', async () => {
  const res = await fetchJson(srv.url, '/api/models?range=all');
  assert.equal(res.status, 200);
  assert.equal(res.body.models.length, 3);
  const sum = res.body.models.reduce((acc, m) => acc + m.total, 0);
  assert.equal(sum, 50265);
  assert.deepEqual(
    res.body.models.map((m) => m.id).sort(),
    ['model-a', 'model-b', 'model-c'],
  );
  assertApiError(await fetchJson(srv.url, '/api/models?range=bogus'), 400, 'bad_request', 'models range');
});

test('GET /api/tools returns 11 tools, 17 calls, 8 categories, skill and MCP attribution', async () => {
  const res = await fetchJson(srv.url, '/api/tools?range=all');
  assert.equal(res.status, 200);
  const body = res.body;
  assert.equal(body.tools.length, 11);
  assert.equal(body.totals.toolCalls, 17);
  assert.equal(body.tools.reduce((acc, t) => acc + t.calls, 0), 17);
  assert.equal(body.categories.length, 8);

  const skill = body.skills.find((s) => s.name === 'impeccable');
  assert.ok(skill, 'skills should include impeccable');
  assert.equal(skill.calls, 1);

  const mcp = body.mcp.find((m) => m.name === 'second-brain_search');
  assert.ok(mcp, 'mcp should include second-brain_search');
  assert.equal(mcp.calls, 1);

  assertApiError(await fetchJson(srv.url, '/api/tools?range=bogus'), 400, 'bad_request', 'tools range');
});

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------

test('GET /api/records default response and filters match the fixture', async () => {
  const def = await fetchJson(srv.url, '/api/records');
  assert.equal(def.status, 200);
  assert.equal(def.body.total, 9);
  assert.equal(def.body.page, 1);
  assert.equal(def.body.pageSize, 50);
  assert.equal(def.body.totalPages, 1);
  assert.equal(def.body.records.length, 9);
  assert.ok(def.body.filteredTotals && typeof def.body.filteredTotals === 'object', 'filteredTotals present');
  assert.equal(def.body.filteredTotals.records, 9);
  assert.equal(def.body.filteredTotals.tokens.total, 50265);
  assertNoCanary(def.text, '/api/records default');

  const errors = await fetchJson(srv.url, '/api/records?errors=1');
  assert.equal(errors.status, 200);
  assert.equal(errors.body.total, 1);
  assert.equal(errors.body.records.length, 1);
  assert.equal(errors.body.records[0].hasError, true);
  assert.equal(errors.body.records[0].errorType, 'provider.free-limit');

  const qShell = await fetchJson(srv.url, '/api/records?q=shell');
  assert.equal(qShell.status, 200);
  assert.equal(qShell.body.total, 4);

  const agent = await fetchJson(srv.url, '/api/records?agent=explore');
  assert.equal(agent.status, 200);
  assert.equal(agent.body.total, 2);
  assert.ok(agent.body.records.every((r) => r.agent === 'explore'));

  const project = await fetchJson(srv.url, '/api/records?project=prj_work');
  assert.equal(project.status, 200);
  assert.equal(project.body.total, 2);
  assert.ok(project.body.records.every((r) => r.projectId === 'prj_work'));

  const model = await fetchJson(srv.url, '/api/records?model=model-c');
  assert.equal(model.status, 200);
  assert.equal(model.body.total, 1);
  assert.equal(model.body.records[0].model, 'model-c');

  const finish = await fetchJson(srv.url, '/api/records?finish=stop');
  assert.equal(finish.status, 200);
  assert.equal(finish.body.total, 3);
  assert.ok(finish.body.records.every((r) => r.finish === 'stop'));

  const session = await fetchJson(srv.url, '/api/records?session=ses_root1');
  assert.equal(session.status, 200);
  assert.equal(session.body.total, 5);
  assert.ok(session.body.records.every((r) => r.sessionId === 'ses_root1'));

  const dateB = await fetchJson(srv.url, `/api/records?date=${fx.summary.dayKeys.B}`);
  assert.equal(dateB.status, 200);
  assert.equal(dateB.body.total, 2);
});

test('GET /api/records sorting, pagination, clamping, and validation work', async () => {
  const sorted = await fetchJson(srv.url, '/api/records?sort=tokens&dir=desc');
  assert.equal(sorted.status, 200);
  assert.equal(sorted.body.total, 9);
  assert.equal(sorted.body.records.length, 9);
  assert.equal(sorted.body.records[0].tokens.total, 10820);
  for (let i = 1; i < sorted.body.records.length; i += 1) {
    assert.ok(sorted.body.records[i - 1].tokens.total >= sorted.body.records[i].tokens.total);
  }

  const page2 = await fetchJson(srv.url, '/api/records?pageSize=4&page=2');
  assert.equal(page2.status, 200);
  assert.equal(page2.body.total, 9);
  assert.equal(page2.body.page, 2);
  assert.equal(page2.body.pageSize, 4);
  assert.equal(page2.body.totalPages, 3);
  assert.equal(page2.body.records.length, 4);

  const clamped = await fetchJson(srv.url, '/api/records?pageSize=999');
  assert.equal(clamped.status, 200);
  assert.equal(clamped.body.pageSize, 200);
  assert.equal(clamped.body.records.length, 9);

  for (const [label, query] of [
    ['page=0', 'page=0'],
    ['invalid calendar date', 'date=2026-02-31'],
    ['invalid sort', 'sort=bogus'],
    ['invalid dir', 'dir=sideways'],
    ['non-numeric pageSize', 'pageSize=abc'],
  ]) {
    assertApiError(await fetchJson(srv.url, `/api/records?${query}`), 400, 'bad_request', label);
  }
});

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

test('GET /api/export returns CSV/JSON downloads with filters and validates enums', async () => {
  const csv = await fetchJson(srv.url, '/api/export?type=records&format=csv');
  assert.equal(csv.status, 200);
  assert.match(csv.headers['content-type'], /^text\/csv/i);
  assert.equal(
    csv.headers['content-disposition'],
    `attachment; filename="larpcode-usage-records-${fx.summary.dayKeys.C}.csv"`,
  );
  const csvLines = csvLogicalLines(csv.text);
  assert.equal(csvLines.length, 10, 'records CSV should have header + 9 rows');
  assert.ok(csvLines[0].startsWith('id,session_id,session_title,'), 'records CSV header');
  assertNoCanary(csv.text, '/api/export records csv');

  const json = await fetchJson(srv.url, '/api/export?type=records&format=json');
  assert.equal(json.status, 200);
  assert.match(json.headers['content-type'], /^application\/json/i);
  assert.ok(json.body && typeof json.body === 'object', 'records JSON export should parse');
  assert.equal(json.body.count, 9);
  assert.ok(Array.isArray(json.body.rows));
  assert.equal(json.body.rows.length, 9);
  assertNoCanary(json.text, '/api/export records json');

  const dailyCsv = await fetchJson(srv.url, '/api/export?type=daily&format=csv');
  assert.equal(dailyCsv.status, 200);
  assert.match(dailyCsv.headers['content-type'], /^text\/csv/i);
  const dailyLines = csvLogicalLines(dailyCsv.text);
  assert.ok(dailyLines.length >= 4, 'daily CSV should have a header and at least 3 rows');
  assert.ok(dailyLines[0].startsWith('date,tokens_input,'), 'daily CSV header');
  assertNoCanary(dailyCsv.text, '/api/export daily csv');

  const sessionsJson = await fetchJson(srv.url, '/api/export?type=sessions&format=json');
  assert.equal(sessionsJson.status, 200);
  assert.ok(sessionsJson.body && typeof sessionsJson.body === 'object', 'sessions JSON export should parse');
  assert.equal(sessionsJson.body.count, 4);
  assert.ok(Array.isArray(sessionsJson.body.rows));
  assert.equal(sessionsJson.body.rows.length, 4);
  assertNoCanary(sessionsJson.text, '/api/export sessions json');

  const errorsCsv = await fetchJson(srv.url, '/api/export?type=records&errors=1&format=csv');
  assert.equal(errorsCsv.status, 200);
  const errorLines = csvLogicalLines(errorsCsv.text);
  assert.equal(errorLines.length, 2, 'errors=1 CSV should have header + 1 row');
  assert.ok(errorsCsv.text.includes('provider.free-limit'), 'error row should include error_type');
  assertNoCanary(errorsCsv.text, '/api/export errors csv');

  assertApiError(await fetchJson(srv.url, '/api/export?type=bogus'), 400, 'bad_request', 'export type');
  assertApiError(await fetchJson(srv.url, '/api/export?format=xml'), 400, 'bad_request', 'export format');
});

// ---------------------------------------------------------------------------
// Settings + sync (mutating tests; each restores sane values)
// ---------------------------------------------------------------------------

test('GET/PUT /api/settings returns all keys, merges partial updates, and persists', async () => {
  const expectedKeys = [
    'dataSourcePath',
    'resolvedSourcePath',
    'autoDetectedPath',
    'budgets',
    'weeklyResetDay',
    'weeklyResetHour',
    'theme',
    'refreshSeconds',
    'ledgerPath',
  ];

  const initial = await fetchJson(srv.url, '/api/settings');
  assert.equal(initial.status, 200);
  for (const key of expectedKeys) {
    assert.ok(Object.hasOwn(initial.body, key), `GET /api/settings should include ${key}`);
  }
  assert.deepEqual(initial.body.budgets, {
    sessionTokens: 250000000,
    weeklyTokens: 1000000000,
    dailyTokens: 0,
  });

  try {
    const partial = await fetchJson(srv.url, '/api/settings', {
      method: 'PUT',
      body: { budgets: { dailyTokens: 5000 } },
    });
    assert.equal(partial.status, 200);
    assert.deepEqual(partial.body.budgets, {
      sessionTokens: 250000000,
      weeklyTokens: 1000000000,
      dailyTokens: 5000,
    }, 'partial budget update must preserve other budget keys');
    assert.equal(partial.body.theme, 'light');
    for (const key of expectedKeys) assert.ok(Object.hasOwn(partial.body, key), `PUT /api/settings should return ${key}`);

    const reread = await fetchJson(srv.url, '/api/settings');
    assert.equal(reread.status, 200);
    assert.equal(reread.body.budgets.dailyTokens, 5000, 'budget update should persist');

    const updated = await fetchJson(srv.url, '/api/settings', {
      method: 'PUT',
      body: { theme: 'dark', refreshSeconds: 30, weeklyResetDay: 0, weeklyResetHour: 23 },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.theme, 'dark');
    assert.equal(updated.body.refreshSeconds, 30);
    assert.equal(updated.body.weeklyResetDay, 0);
    assert.equal(updated.body.weeklyResetHour, 23);
    assert.equal(updated.body.budgets.dailyTokens, 5000, 'earlier budget update must remain');

    const persisted = await fetchJson(srv.url, '/api/settings');
    assert.equal(persisted.status, 200);
    assert.equal(persisted.body.theme, 'dark');
    assert.equal(persisted.body.refreshSeconds, 30);
    assert.equal(persisted.body.weeklyResetDay, 0);
    assert.equal(persisted.body.weeklyResetHour, 23);
    assert.equal(persisted.body.budgets.dailyTokens, 5000);
    assert.equal(persisted.body.budgets.sessionTokens, 250000000);
    assert.equal(persisted.body.budgets.weeklyTokens, 1000000000);
  } finally {
    const restored = await fetchJson(srv.url, '/api/settings', {
      method: 'PUT',
      body: {
        budgets: { dailyTokens: 0 },
        theme: 'light',
        refreshSeconds: 20,
        weeklyResetDay: 1,
        weeklyResetHour: 0,
      },
    });
    assert.equal(restored.status, 200, 'settings restore should succeed');
  }
});

test('PUT /api/settings rejects invalid values, non-object bodies, and malformed JSON', async () => {
  const cases = [
    ['negative dailyTokens', { budgets: { dailyTokens: -1 } }],
    ['fractional sessionTokens', { budgets: { sessionTokens: 1.5 } }],
    ['weeklyResetDay out of range', { weeklyResetDay: 7 }],
    ['weeklyResetHour out of range', { weeklyResetHour: 24 }],
    ['invalid theme', { theme: 'neon' }],
    ['refreshSeconds too small', { refreshSeconds: 1 }],
    ['array body', []],
    ['invalid JSON', '{not-json', { 'content-type': 'application/json' }],
  ];

  for (const [label, body, headers] of cases) {
    const res = await fetchJson(srv.url, '/api/settings', { method: 'PUT', body, headers });
    assertApiError(res, 400, 'bad_request', label);
  }

  const after = await fetchJson(srv.url, '/api/settings');
  assert.equal(after.status, 200);
  assert.equal(after.body.theme, 'light');
  assert.equal(after.body.refreshSeconds, 20);
  assert.equal(after.body.weeklyResetDay, 1);
  assert.equal(after.body.weeklyResetHour, 0);
  assert.deepEqual(after.body.budgets, {
    sessionTokens: 250000000,
    weeklyTokens: 1000000000,
    dailyTokens: 0,
  });
});

test('POST /api/sync succeeds and is idempotent', async () => {
  const first = await fetchJson(srv.url, '/api/sync', { method: 'POST' });
  assert.equal(first.status, 200);
  assert.equal(first.body.ok, true);
  assert.equal(first.body.status.ok, true);
  assert.equal(first.body.status.ledger.records, 9);
  assert.equal(first.body.status.ledger.sessions, 4);
  assert.equal(first.body.status.ledger.prompts, 4);

  const second = await fetchJson(srv.url, '/api/sync', { method: 'POST' });
  assert.equal(second.status, 200);
  assert.equal(second.body.ok, true);
  assert.equal(second.body.status.ledger.records, 9);
  assert.equal(second.body.status.ledger.sessions, 4);
  assert.equal(second.body.status.ledger.prompts, 4);

  const status = await fetchJson(srv.url, '/api/status');
  assert.equal(status.status, 200);
  assert.equal(status.body.source.recordCount, 9);
  assert.equal(status.body.ledger.records, 9);
});

test('missing dataSourcePath keeps ledger history readable and reports source unreadable', async () => {
  // LARPCODE_DB overrides dataSourcePath, so briefly clear it to exercise the
  // settings-source branch. Restore it before resetting the path to '' so the
  // ledger never falls through to auto-detection.
  const savedEnv = process.env.LARPCODE_DB;
  const missingPath = path.join(fixtureDir, 'missing-source.db');

  try {
    delete process.env.LARPCODE_DB;
    const put = await fetchJson(srv.url, '/api/settings', {
      method: 'PUT',
      body: { dataSourcePath: missingPath },
    });
    assert.equal(put.status, 200);
    assert.equal(put.body.dataSourcePath, missingPath);
    assert.equal(put.body.resolvedSourcePath, missingPath);

    const status = await fetchJson(srv.url, '/api/status');
    assert.equal(status.status, 200);
    assert.equal(status.body.source.readable, false);
    assert.equal(status.body.ledger.records, 9);
    assert.equal(status.body.ledger.sessions, 4);

    const sync = await fetchJson(srv.url, '/api/sync', { method: 'POST' });
    assert.equal(sync.status, 200);
    assert.equal(sync.body.ok, true);
    assert.equal(sync.body.status.source.readable, false);
    assert.equal(sync.body.status.ledger.records, 9);
  } finally {
    if (savedEnv === undefined) delete process.env.LARPCODE_DB;
    else process.env.LARPCODE_DB = savedEnv;
    const reset = await fetchJson(srv.url, '/api/settings', {
      method: 'PUT',
      body: { dataSourcePath: '' },
    });
    assert.equal(reset.status, 200, 'resetting dataSourcePath should succeed');
  }

  const recovered = await fetchJson(srv.url, '/api/status');
  assert.equal(recovered.status, 200);
  assert.equal(recovered.body.source.readable, true);
  assert.equal(recovered.body.ledger.records, 9);
});

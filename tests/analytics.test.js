'use strict';

/**
 * Lane F — analytics unit tests against the real ledger synced from the deterministic fixture.
 * Fixed clock: 2026-11-05 12:00:00 local. Uses only temp directories.
 */

const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createFixtureDb, localMs } = require('./fixtures.js');
const { makeTempDir, rmDir, findCanary } = require('./helpers.js');
const { Ledger } = require('../src/server/ledger.js');
const analytics = require('../src/server/analytics.js');

const NOW = localMs(2026, 11, 5, 12, 0, 0);
const GAP_DAY = '2026-11-03';
const EXPECTED_TOKENS = { input: 8600, output: 1900, reasoning: 1100, cacheRead: 38200, cacheWrite: 465, total: 50265 };
const ZERO_TOKENS = { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
const SETTINGS = {
  dataSourcePath: '',
  budgets: { sessionTokens: 250000000, weeklyTokens: 1000000000, dailyTokens: 0 },
  weeklyResetDay: 1,
  weeklyResetHour: 0,
  theme: 'light',
  refreshSeconds: 20,
};
const LIMIT_KEYS = [
  'key', 'label', 'budget', 'used', 'pct', 'active', 'startedAt', 'resetsAt', 'remainingMs',
  'requests', 'tokens', 'burnPerHour', 'projected', 'projectedPct', 'exhaustsAt', 'paceDeltaPct',
];
const RECORD_KEYS = [
  'id', 'sessionId', 'sessionTitle', 'projectId', 'project', 'path', 'sessionAgent', 'agent', 'isSubagent',
  'model', 'variant', 'provider', 'createdAt', 'completedAt', 'durationMs', 'ttftMs', 'tokens', 'total',
  'cost', 'finish', 'hasError', 'errorType', 'tools', 'outputTps',
];
const SESSION_KEYS = [
  'id', 'title', 'slug', 'projectId', 'project', 'path', 'parentId', 'isSubagent', 'agent', 'model',
  'createdAt', 'updatedAt', 'archived', 'startedAt', 'endedAt', 'durationMs', 'records', 'prompts',
  'tokens', 'total', 'cost', 'errors', 'toolCalls', 'models', 'agents', 'active',
];

let rootDir;
let fx;
let ledger;
let db;
let emptyLedger;
let emptyDb;
let savedDbEnv;
const ledgers = [];

function relApprox(actual, expected, msg = '') {
  assert.equal(typeof actual, 'number', `${msg}: expected number, got ${typeof actual}`);
  const tol = 1e-9 * Math.max(1, Math.abs(actual), Math.abs(expected));
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: expected ${actual} ≈ ${expected}`);
}

function absApprox(actual, expected, eps = 1e-9, msg = '') {
  assert.equal(typeof actual, 'number', `${msg}: expected number, got ${typeof actual}`);
  assert.ok(Math.abs(actual - expected) <= eps, `${msg}: expected ${actual} ≈ ${expected}`);
}

function assertLimitRowShape(row, key, label) {
  assert.ok(row && typeof row === 'object', `${key}: row missing`);
  for (const f of LIMIT_KEYS) assert.ok(f in row, `${key}.${f} missing`);
  assert.equal(row.key, key);
  assert.equal(row.label, label);
  assert.equal(typeof row.budget, 'number');
  assert.equal(typeof row.used, 'number');
  assert.equal(typeof row.active, 'boolean');
  assert.ok(row.tokens && typeof row.tokens === 'object');
  for (const f of ['input', 'output', 'reasoning', 'cacheRead', 'cacheWrite', 'total']) {
    assert.equal(typeof row.tokens[f], 'number', `${key}.tokens.${f} must be a number`);
  }
}

function csvLogicalLines(text) {
  assert.equal(typeof text, 'string');
  assert.ok(text.length > 0);
  assert.ok(text.endsWith('\r\n'), 'CSV must end with CRLF');
  const stripped = text.replace(/\r\n/g, '');
  assert.ok(!stripped.includes('\r'), 'CSV must not contain lone CR');
  assert.ok(!stripped.includes('\n'), 'CSV must use CRLF line endings');
  return text.slice(0, -2).split('\r\n');
}

function parseCsvLine(line) {
  const cells = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else { inQuotes = false; }
      } else cur += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(cur); cur = '';
    } else {
      cur += ch;
    }
  }
  assert.equal(inQuotes, false, 'unbalanced quotes in CSV line');
  cells.push(cur);
  return cells;
}

function csvToObjects(text) {
  const lines = csvLogicalLines(text);
  const header = parseCsvLine(lines[0]);
  const rows = lines.slice(1).map((ln) => {
    const cells = parseCsvLine(ln);
    assert.equal(cells.length, header.length, 'CSV row must match header column count');
    const obj = {};
    header.forEach((h, i) => { obj[h] = cells[i]; });
    return obj;
  });
  return { header, rows };
}

function dayKeys() {
  return fx.summary.dayKeys;
}

before(() => {
  savedDbEnv = process.env.LARPCODE_DB;
  rootDir = makeTempDir('lcu-analytics-');
  fx = createFixtureDb(path.join(rootDir, 'fixture'));
  process.env.LARPCODE_DB = fx.dbPath;
  ledger = new Ledger({ dataDir: path.join(rootDir, 'data'), now: NOW });
  ledger.init();
  const st = ledger.syncNow();
  assert.equal(st.source.readable, true);
  assert.equal(st.ledger.records, 9);
  ledgers.push(ledger);
  db = ledger.db;
  emptyLedger = new Ledger({ dataDir: path.join(rootDir, 'empty-data'), now: NOW });
  emptyLedger.init();
  ledgers.push(emptyLedger);
  emptyDb = emptyLedger.db;
});

after(() => {
  for (const l of ledgers.splice(0)) {
    try { l.close(); } catch { /* ignore */ }
  }
  if (savedDbEnv === undefined) delete process.env.LARPCODE_DB;
  else process.env.LARPCODE_DB = savedDbEnv;
  rmDir(rootDir);
});

describe('rangeBounds, buildWindows and limitRows', () => {
  test('rangeBounds resolves local calendar bounds for all/today/7d/30d', () => {
    assert.deepEqual(analytics.rangeBounds('all', NOW), { range: 'all', from: null, toExclusive: null });
    assert.deepEqual(analytics.rangeBounds('today', NOW), {
      range: 'today', from: localMs(2026, 11, 5), toExclusive: localMs(2026, 11, 6),
    });
    assert.deepEqual(analytics.rangeBounds('7d', NOW), {
      range: '7d', from: localMs(2026, 10, 30), toExclusive: localMs(2026, 11, 6),
    });
    assert.deepEqual(analytics.rangeBounds('30d', NOW), {
      range: '30d', from: localMs(2026, 10, 7), toExclusive: localMs(2026, 11, 6),
    });
    assert.deepEqual(analytics.rangeBounds('bogus', NOW), { range: 'all', from: null, toExclusive: null });
    assert.deepEqual(analytics.rangeBounds(undefined, NOW), { range: 'all', from: null, toExclusive: null });
  });

  test('buildWindows chains fixture records into 5 windows matching the fixture summary', () => {
    const rows = db.prepare('SELECT * FROM records ORDER BY created_at ASC, id ASC').all();
    assert.equal(rows.length, 9);
    const windows = analytics.buildWindows(rows, SETTINGS, NOW);
    assert.equal(windows.length, 5);
    assert.equal(windows.length, fx.summary.expectedWindows.length);
    for (let i = 0; i < windows.length; i++) {
      const w = windows[i];
      const e = fx.summary.expectedWindows[i];
      assert.equal(w.id, e.id);
      assert.equal(w.start, e.start);
      assert.equal(w.end, e.end);
      assert.equal(w.tokens, e.tokens.total);
      assert.equal(w.requests, e.requests);
      assert.ok(w.sessions instanceof Set, 'sessions must be a Set');
      assert.equal(w.sessions.size, e.sessions);
      assert.deepEqual([...w.sessions].sort(), [...e.sessionIds].sort());
      assert.equal(w.rootSessions, e.rootSessions);
      assert.ok(w.models instanceof Map, 'models must be a Map');
      assert.deepEqual(
        [...w.models.entries()].map(([id, t]) => ({ id, tokens: t })).filter((x) => x.tokens > 0)
          .sort((a, b) => b.tokens - a.tokens || a.id.localeCompare(b.id)),
        e.models
      );
      assert.ok(w.agents instanceof Map, 'agents must be a Map');
      assert.deepEqual(
        [...w.agents.entries()].map(([agent, t]) => ({ agent, tokens: t })).filter((x) => x.tokens > 0)
          .sort((a, b) => b.tokens - a.tokens || a.agent.localeCompare(b.agent)),
        e.agents
      );
      assert.equal(w.active, NOW >= e.start && NOW < e.end);
    }
    assert.deepEqual(windows.map((w) => w.tokens), [19050, 8375, 4240, 7780, 10820]);
    assert.deepEqual(windows.map((w) => w.active), [false, false, false, false, true]);
    assert.equal(windows.reduce((s, w) => s + w.tokens, 0), 50265);
  });

  test('limitRows returns contract LimitRows for default budgets at NOW', () => {
    const rows = analytics.limitRows(db, SETTINGS, NOW);
    assert.deepEqual(Object.keys(rows).sort(), ['day', 'session', 'week']);
    assertLimitRowShape(rows.session, 'session', 'Session');
    assertLimitRowShape(rows.week, 'week', 'Week');
    assertLimitRowShape(rows.day, 'day', 'Day');

    // Session: latest 5h window [11:00, 16:00) on 2026-11-05, active at 12:00.
    const s = rows.session;
    assert.equal(s.budget, 250000000);
    assert.equal(s.active, true);
    assert.equal(s.used, 10820);
    assert.equal(s.pct, (10820 / 250000000) * 100);
    assert.equal(s.startedAt, localMs(2026, 11, 5, 11, 0));
    assert.equal(s.resetsAt, localMs(2026, 11, 5, 16, 0));
    assert.equal(s.remainingMs, localMs(2026, 11, 5, 16, 0) - NOW);
    assert.equal(s.requests, 1);
    assert.deepEqual(s.tokens, { input: 2000, output: 400, reasoning: 300, cacheRead: 8000, cacheWrite: 120, total: 10820 });
    relApprox(s.burnPerHour, 10820, 'session burnPerHour');
    relApprox(s.projected, 10820 * 5, 'session projected');
    assert.equal(s.projectedPct, (54100 / 250000000) * 100);
    assert.equal(s.exhaustsAt, null);
    relApprox(s.paceDeltaPct, (10820 / 250000000) * 100 - 20, 'session paceDeltaPct');

    // Week: Mon 2026-11-02 00:00 -> Mon 2026-11-09 00:00 (weeklyResetDay 1, hour 0).
    const w = rows.week;
    assert.equal(w.budget, 1000000000);
    assert.equal(w.active, true);
    assert.equal(w.used, 50265);
    assert.equal(w.pct, (50265 / 1000000000) * 100);
    assert.equal(w.startedAt, localMs(2026, 11, 2, 0, 0));
    assert.equal(w.resetsAt, localMs(2026, 11, 9, 0, 0));
    assert.equal(w.remainingMs, localMs(2026, 11, 9, 0, 0) - NOW);
    assert.equal(w.requests, 9);
    assert.deepEqual(w.tokens, EXPECTED_TOKENS);
    const wkElapsed = (NOW - w.startedAt) / 3600000;
    const wkBurn = 50265 / Math.max(wkElapsed, 1 / 60);
    relApprox(w.burnPerHour, wkBurn, 'week burnPerHour');
    relApprox(w.projected, wkBurn * ((w.resetsAt - w.startedAt) / 3600000), 'week projected');
    relApprox(w.paceDeltaPct, (50265 / 1000000000) * 100 - ((NOW - w.startedAt) / (w.resetsAt - w.startedAt)) * 100, 'week paceDeltaPct');
    assert.equal(w.exhaustsAt, null);
    assert.equal(w.projectedPct, (w.projected / 1000000000) * 100);

    // Day: local midnight -> next midnight; dailyTokens 0 disables pct/projection math.
    const d = rows.day;
    assert.equal(d.budget, 0);
    assert.equal(d.used, 10820);
    assert.equal(d.pct, null);
    assert.equal(d.projectedPct, null);
    assert.equal(d.paceDeltaPct, null);
    assert.equal(d.exhaustsAt, null);
    assert.equal(d.active, true);
    assert.equal(d.startedAt, localMs(2026, 11, 5, 0, 0));
    assert.equal(d.resetsAt, localMs(2026, 11, 6, 0, 0));
    assert.equal(d.remainingMs, 12 * 3600000);
    assert.equal(d.requests, 1);
    assert.deepEqual(d.tokens, { input: 2000, output: 400, reasoning: 300, cacheRead: 8000, cacheWrite: 120, total: 10820 });
    relApprox(d.burnPerHour, 10820 / 12, 'day burnPerHour');
    relApprox(d.projected, (10820 / 12) * 24, 'day projected');
  });

  test('limitRows marks the session row inactive when now is outside the latest window', () => {
    const after = localMs(2026, 11, 5, 17, 0);
    const rows = analytics.limitRows(db, SETTINGS, after);
    const s = rows.session;
    assert.equal(s.active, false);
    assert.equal(s.used, 0);
    assert.equal(s.startedAt, null);
    assert.equal(s.resetsAt, null);
    assert.equal(s.remainingMs, null);
    assert.equal(s.requests, 0);
    assert.deepEqual(s.tokens, ZERO_TOKENS);
    assert.equal(s.burnPerHour, 0);
    assert.equal(s.projected, 0);
    assert.equal(s.exhaustsAt, null);
    assert.equal(s.pct, 0);
    assert.equal(s.projectedPct, 0);
    assert.equal(s.paceDeltaPct, null);
    assert.equal(rows.week.active, true);
    assert.equal(rows.week.used, 50265);
    assert.equal(rows.day.active, true);
    assert.equal(rows.day.used, 10820);
  });

  test('limitRows computes pct, pace and exhaustsAt with custom budgets', () => {
    const custom = {
      ...SETTINGS,
      budgets: { sessionTokens: 20000, weeklyTokens: 100000, dailyTokens: 50000 },
    };
    const lim = analytics.limitRows(db, custom, NOW);
    // Session: used 10820, budget 20000, projected 54100 > budget.
    const s = lim.session;
    assert.equal(s.budget, 20000);
    assert.equal(s.used, 10820);
    assert.equal(s.pct, (10820 / 20000) * 100);
    relApprox(s.burnPerHour, 10820);
    relApprox(s.projected, 54100);
    assert.ok(s.projected > s.budget);
    relApprox(s.exhaustsAt, s.startedAt + (20000 / 10820) * 3600000);
    assert.ok(s.exhaustsAt > s.startedAt && s.exhaustsAt < s.resetsAt);
    relApprox(s.paceDeltaPct, (10820 / 20000) * 100 - ((NOW - s.startedAt) / (s.resetsAt - s.startedAt)) * 100);

    // Week: used 50265, budget 100000, projected slightly over budget.
    const w = lim.week;
    assert.equal(w.budget, 100000);
    assert.equal(w.used, 50265);
    assert.equal(w.pct, (50265 / 100000) * 100);
    const wkElapsed = (NOW - w.startedAt) / 3600000;
    const wkBurn = 50265 / Math.max(wkElapsed, 1 / 60);
    relApprox(w.burnPerHour, wkBurn);
    relApprox(w.projected, wkBurn * ((w.resetsAt - w.startedAt) / 3600000));
    assert.ok(w.projected > w.budget);
    relApprox(w.exhaustsAt, w.startedAt + (100000 / wkBurn) * 3600000);
    assert.ok(w.exhaustsAt > w.startedAt && w.exhaustsAt < w.resetsAt);
    relApprox(w.paceDeltaPct, (50265 / 100000) * 100 - ((NOW - w.startedAt) / (w.resetsAt - w.startedAt)) * 100);

    // Day: used 10820, budget 50000, projected 21640 < budget.
    const d = lim.day;
    assert.equal(d.budget, 50000);
    assert.equal(d.used, 10820);
    assert.equal(d.pct, (10820 / 50000) * 100);
    relApprox(d.burnPerHour, 10820 / 12);
    relApprox(d.projected, (10820 / 12) * 24);
    assert.equal(d.exhaustsAt, null);
    relApprox(d.paceDeltaPct, (10820 / 50000) * 100 - ((NOW - d.startedAt) / (d.resetsAt - d.startedAt)) * 100);
  });
});

describe('overview', () => {
  test('getOverview(all) returns exact totals, series, activity, attribution and insights', () => {
    const res = analytics.getOverview(db, { range: 'all', now: NOW, settings: SETTINGS });
    const { A: dayA, B: dayB, C: dayC } = dayKeys();
    assert.equal(res.range, 'all');
    assert.equal(res.now, NOW);

    const t = res.totals;
    assert.deepEqual(t.tokens, EXPECTED_TOKENS);
    assert.equal(t.tokens.total, 50265);
    assert.equal(t.tokens.input, 8600);
    assert.equal(t.tokens.output, 1900);
    assert.equal(t.tokens.reasoning, 1100);
    assert.equal(t.tokens.cacheRead, 38200);
    assert.equal(t.tokens.cacheWrite, 465);
    assert.equal(t.messages, 9);
    assert.equal(t.messages, fx.summary.records);
    assert.equal(t.prompts, 4);
    assert.equal(t.rootSessions, 2);
    assert.equal(t.subagentSessions, 1);
    assert.equal(t.sessions, 3);
    assert.equal(t.toolCalls, 17);
    assert.equal(t.errors, 1);
    assert.equal(t.errorRate, 1 / 9);
    assert.equal(t.cacheHitRate, 38200 / 50265);
    assert.equal(t.activeDays, 3);
    absApprox(t.cost, fx.summary.cost);
    assert.equal(t.longestStreak, 2);
    assert.equal(t.currentStreak, 2);
    assert.deepEqual(t.mostActiveDay, { date: dayA, tokens: 27425, records: 6 });
    assert.deepEqual(t.peakHour, { hour: 10, tokens: 12700, records: 2 });
    assert.deepEqual(t.favoriteModel, { id: 'model-a', tokens: 37420, records: 7, share: 37420 / 50265 });
    assert.equal(t.longestSessionMs, localMs(2026, 11, 5, 11, 0) - localMs(2026, 11, 2, 17, 0));
    relApprox(t.avgResponseMs, 40850 / 9, 'avgResponseMs');
    assert.equal(t.medianResponseMs, 4600);
    relApprox(t.avgTtftMs, 3750 / 9, 'avgTtftMs');
    relApprox(t.outputTps, 3000 / (40850 / 1000), 'outputTps');

    // series.daily: contiguous local days from first record date (day A) through today (day C).
    const daily = res.series.daily;
    assert.deepEqual(daily.map((d) => d.date), [dayA, GAP_DAY, dayB, dayC]);
    assert.deepEqual(daily.map((d) => d.total), [27425, 0, 12020, 10820]);
    assert.deepEqual(daily.map((d) => d.records), [6, 0, 2, 1]);
    assert.deepEqual(daily.map((d) => d.prompts), [3, 0, 0, 1]);
    assert.deepEqual(daily.map((d) => d.sessions), [3, 0, 2, 1]);
    assert.deepEqual(daily.map((d) => d.errors), [1, 0, 0, 0]);
    assert.deepEqual(daily.map((d) => d.toolCalls), [11, 0, 3, 3]);
    for (const d of daily) {
      for (const f of ['date', 'total', 'tokens', 'records', 'prompts', 'sessions', 'cost', 'errors', 'toolCalls']) {
        assert.ok(f in d, `series.daily[].${f} missing`);
      }
    }
    assert.deepEqual(daily[0].tokens, { input: 4600, output: 950, reasoning: 450, cacheRead: 21200, cacheWrite: 225, total: 27425 });
    assert.deepEqual(daily[1].tokens, ZERO_TOKENS);
    assert.deepEqual(daily[3].tokens, { input: 2000, output: 400, reasoning: 300, cacheRead: 8000, cacheWrite: 120, total: 10820 });
    absApprox(daily[0].cost, 0.1015625);
    assert.equal(daily.reduce((s, d) => s + d.total, 0), 50265);

    // series.hourly (24) and weekdayHour (168).
    const hourly = res.series.hourly;
    assert.equal(hourly.length, 24);
    assert.deepEqual(hourly.map((h) => h.hour), Array.from({ length: 24 }, (_, i) => i));
    assert.equal(hourly.reduce((s, h) => s + h.total, 0), 50265);
    assert.equal(hourly.reduce((s, h) => s + h.records, 0), 9);
    assert.equal(hourly.reduce((s, h) => s + h.prompts, 0), 4);
    assert.deepEqual(hourly[9], { hour: 9, total: 4240, records: 1, prompts: 1 });
    assert.deepEqual(hourly[10], { hour: 10, total: 12700, records: 2, prompts: 1 });
    assert.deepEqual(hourly[11], { hour: 11, total: 10820, records: 1, prompts: 0 });
    assert.deepEqual(hourly[17], { hour: 17, total: 0, records: 1, prompts: 0 });
    const wh = res.series.weekdayHour;
    assert.equal(wh.length, 168);
    for (let i = 0; i < wh.length; i++) {
      assert.equal(wh[i].weekday, Math.floor(i / 24));
      assert.equal(wh[i].hour, i % 24);
    }
    assert.equal(wh.reduce((s, h) => s + h.total, 0), 50265);
    // 2026-11-05 is a Thursday (weekday 4); 11:00 record is the 10820-token response.
    assert.deepEqual(wh[4 * 24 + 11], { weekday: 4, hour: 11, total: 10820, records: 1 });

    // activity (all history, contiguous firstDate..today).
    const act = res.activity;
    assert.deepEqual(act.days.map((d) => d.date), [dayA, GAP_DAY, dayB, dayC]);
    assert.ok(act.days.some((d) => d.date === dayA));
    assert.ok(act.days.some((d) => d.date === dayB));
    assert.ok(act.days.some((d) => d.date === dayC));
    assert.deepEqual(act.days[0], { date: dayA, total: 27425, records: 6, sessions: 3, prompts: 3 });
    assert.deepEqual(act.days[1], { date: GAP_DAY, total: 0, records: 0, sessions: 0, prompts: 0 });
    assert.deepEqual(act.days[2], { date: dayB, total: 12020, records: 2, sessions: 2, prompts: 0 });
    assert.deepEqual(act.days[3], { date: dayC, total: 10820, records: 1, sessions: 1, prompts: 1 });
    assert.equal(act.firstDate, dayA);
    assert.equal(act.lastDate, dayC);
    assert.equal(act.currentStreak, 2);
    assert.equal(act.longestStreak, 2);
    assert.equal(act.activeDays, 3);
    assert.equal(act.spanDays, 4);
    assert.deepEqual(act.peakDay, { date: dayA, total: 27425, records: 6 });
    assert.deepEqual(act.busiestWeekday, { weekday: 1, total: 27425, records: 6 });

    // windows mirrors limitRows(db, settings, now).
    assert.deepEqual(res.windows, analytics.limitRows(db, SETTINGS, NOW));
    assert.equal(res.windows.session.used, 10820);
    assert.equal(res.windows.week.used, 50265);
    assert.equal(res.windows.day.budget, 0);

    // attribution: models, agents, superagents, projects (categories belong to /api/usage).
    const attr = res.attribution;
    assert.equal(attr.models.length, 3);
    assert.deepEqual(attr.models.map((m) => m.id), ['model-a', 'model-c', 'model-b']);
    assert.deepEqual(attr.models.map((m) => m.tokens), [37420, 10820, 2025]);
    assert.deepEqual(attr.models.map((m) => m.records), [7, 1, 1]);
    for (const m of attr.models) assert.equal(m.share, m.tokens / 50265);
    assert.deepEqual(attr.agents.map((a) => a.agent), ['build', 'general', 'explore']);
    assert.deepEqual(attr.agents.map((a) => a.tokens), [33180, 10820, 6265]);
    assert.deepEqual(attr.agents.map((a) => a.records), [5, 2, 2]);
    for (const a of attr.agents) assert.equal(a.share, a.tokens / 50265);
    assert.deepEqual(attr.superagents.map((s) => s.key), ['main', 'subagent']);
    assert.deepEqual(attr.superagents.map((s) => [s.key, s.tokens, s.records]), [['main', 44000, 7], ['subagent', 6265, 2]]);
    assert.deepEqual(attr.superagents.map((s) => s.share), [44000 / 50265, 6265 / 50265]);
    assert.deepEqual(attr.projects.map((p) => p.projectId), ['prj_home', 'prj_work']);
    assert.deepEqual(attr.projects.map((p) => p.label), ['Home', 'alpha']);
    assert.deepEqual(attr.projects.map((p) => p.tokens), [39445, 10820]);
    assert.deepEqual(attr.projects.map((p) => p.records), [7, 2]);
    assert.deepEqual(attr.projects.map((p) => p.sessions), [2, 1]);
    assert.equal(attr.projects[0].path, fx.summary.projects.prj_home.path);
    assert.equal(attr.projects[1].path, fx.summary.projects.prj_work.path);
    for (const p of attr.projects) assert.equal(p.share, p.tokens / 50265);
    assert.equal(attr.categories, undefined, 'categories are a usage attribution field, not overview');

    // insights: 3-5 data-driven objects.
    assert.ok(Array.isArray(res.insights));
    assert.ok(res.insights.length >= 3 && res.insights.length <= 5, `insights length ${res.insights.length}`);
    for (const ins of res.insights) {
      assert.equal(typeof ins.id, 'string');
      assert.ok(['neutral', 'good', 'warn'].includes(ins.tone), `bad tone ${ins.tone}`);
      assert.equal(typeof ins.title, 'string');
      assert.equal(typeof ins.detail, 'string');
      assert.ok(ins.detail.length > 0);
    }
    const ids = res.insights.map((i) => i.id);
    for (const want of ['cache', 'subagents', 'errors', 'peak-hour', 'top-model']) {
      assert.ok(ids.includes(want), `expected insight ${want} in [${ids.join(', ')}]`);
    }
  });

  test('getOverview today uses local day bounds and matches fixture day C tokens', () => {
    const { A: dayA, C: dayC } = dayKeys();
    const today = analytics.getOverview(db, { range: 'today', now: NOW, settings: SETTINGS });
    assert.equal(today.range, 'today');
    assert.equal(today.now, NOW);
    assert.equal(today.totals.tokens.total, 10820);
    assert.deepEqual(today.totals.tokens, { input: 2000, output: 400, reasoning: 300, cacheRead: 8000, cacheWrite: 120, total: 10820 });
    assert.equal(today.totals.messages, 1);
    assert.equal(today.totals.prompts, 1);
    assert.equal(today.totals.sessions, 1);
    assert.equal(today.totals.rootSessions, 1);
    assert.equal(today.totals.subagentSessions, 0);
    assert.equal(today.totals.errors, 0);
    assert.equal(today.totals.toolCalls, 3);
    assert.equal(today.series.daily.length, 1);
    assert.equal(today.series.daily[0].date, dayC);
    assert.equal(today.series.daily[0].total, 10820);
    // activity stays all-history regardless of range.
    assert.deepEqual(today.activity.days.map((d) => d.date), [dayA, GAP_DAY, dayKeys().B, dayC]);
    assert.equal(today.activity.firstDate, dayA);
    assert.deepEqual(today.attribution.models.map((m) => [m.id, m.tokens]), [['model-c', 10820]]);
    assert.deepEqual(today.attribution.agents.map((a) => [a.agent, a.tokens]), [['general', 10820]]);
    assert.deepEqual(today.attribution.superagents.map((s) => [s.key, s.tokens]), [['main', 10820]]);
    assert.deepEqual(today.attribution.projects.map((p) => [p.projectId, p.tokens]), [['prj_work', 10820]]);
    assert.ok(today.insights.length >= 3 && today.insights.length <= 5);

    // 7d covers 7 local days (Oct 30 .. Nov 5); all fixture records fall inside.
    const d7 = analytics.getOverview(db, { range: '7d', now: NOW, settings: SETTINGS });
    assert.equal(d7.totals.tokens.total, 50265);
    assert.equal(d7.series.daily.length, 7);
    assert.equal(d7.series.daily[0].date, '2026-10-30');
    assert.equal(d7.series.daily[6].date, dayC);
    assert.ok(d7.series.daily.slice(0, 3).every((d) => d.total === 0));
    assert.deepEqual(d7.series.daily.slice(3).map((d) => d.total), [27425, 0, 12020, 10820]);

    // 30d covers 30 local days (Oct 7 .. Nov 5).
    const d30 = analytics.getOverview(db, { range: '30d', now: NOW, settings: SETTINGS });
    assert.equal(d30.totals.tokens.total, 50265);
    assert.equal(d30.series.daily.length, 30);
    assert.equal(d30.series.daily[0].date, '2026-10-07');
    assert.equal(d30.series.daily[29].date, dayC);
    assert.equal(d30.series.daily.slice(0, 26).every((d) => d.total === 0), true);

    // Unknown range normalizes to all.
    const bogus = analytics.getOverview(db, { range: 'nope', now: NOW, settings: SETTINGS });
    assert.equal(bogus.range, 'all');
    assert.equal(bogus.totals.tokens.total, 50265);
  });
});

describe('usage', () => {
  test('getUsage(all) returns totals, limits, categories, windows, weeks, topTools and insights', () => {
    const res = analytics.getUsage(db, { period: 'all', now: NOW, settings: SETTINGS });
    assert.equal(res.period, 'all');
    assert.equal(res.now, NOW);
    assert.equal(res.totalTokens, 50265);
    absApprox(res.recordedCost, fx.summary.cost, 1e-9, 'recordedCost');
    assert.deepEqual(res.limits, analytics.limitRows(db, SETTINGS, NOW));
    for (const k of ['session', 'week', 'day']) {
      assertLimitRowShape(res.limits[k], k, k[0].toUpperCase() + k.slice(1));
    }

    // categories: always 4 rows in fixed order.
    const cats = res.attribution.categories;
    assert.equal(cats.length, 4);
    assert.deepEqual(cats.map((c) => c.key), ['subagent', 'skill', 'mcp', 'other']);
    assert.deepEqual(cats.map((c) => c.label), ['Subagents', 'Skills', 'MCP tools', 'Other responses']);
    assert.deepEqual(cats.map((c) => c.tokens), [6265, 2025, 2025, 44000]);
    assert.deepEqual(cats.map((c) => c.records), [2, 1, 1, 7]);
    for (const c of cats) assert.equal(c.share, c.tokens / 50265);

    // windows: all 5-hour windows ever, newest first.
    assert.equal(res.windows.length, 5);
    const expectedWin = fx.summary.expectedWindows.slice().reverse();
    assert.deepEqual(res.windows.map((w) => w.id), expectedWin.map((w) => w.id));
    assert.deepEqual(res.windows.map((w) => w.start), expectedWin.map((w) => w.start));
    assert.deepEqual(res.windows.map((w) => w.end), expectedWin.map((w) => w.end));
    assert.deepEqual(res.windows.map((w) => w.tokens), [10820, 7780, 4240, 8375, 19050]);
    assert.deepEqual(res.windows.map((w) => w.requests), [1, 1, 1, 3, 3]);
    assert.deepEqual(res.windows.map((w) => w.sessions), [1, 1, 1, 3, 1]);
    assert.deepEqual(res.windows.map((w) => w.rootSessions), [1, 1, 0, 2, 1]);
    assert.deepEqual(res.windows.map((w) => w.active), [true, false, false, false, false]);
    assert.deepEqual(res.windows.map((w) => w.topModel), ['model-c', 'model-a', 'model-a', 'model-a', 'model-a']);
    for (const w of res.windows) {
      for (const f of ['id', 'start', 'end', 'tokens', 'requests', 'sessions', 'rootSessions', 'active', 'topModel', 'models', 'agents']) {
        assert.ok(f in w, `window.${f} missing`);
      }
    }
    const w0 = res.windows[0];
    assert.equal(w0.id, `5h-${localMs(2026, 11, 5, 11, 0)}`);
    assert.equal(w0.start, localMs(2026, 11, 5, 11, 0));
    assert.equal(w0.end, localMs(2026, 11, 5, 16, 0));
    assert.deepEqual(w0.models, [{ id: 'model-c', tokens: 10820 }]);
    assert.deepEqual(w0.agents, [{ agent: 'general', tokens: 10820 }]);
    const wLast = res.windows[4];
    assert.equal(wLast.id, `5h-${localMs(2026, 11, 2, 10, 0)}`);
    assert.deepEqual(wLast.models, [{ id: 'model-a', tokens: 19050 }]);
    assert.deepEqual(wLast.agents, [{ agent: 'build', tokens: 19050 }]);
    assert.deepEqual(res.windows[3].models, [{ id: 'model-a', tokens: 6350 }, { id: 'model-b', tokens: 2025 }]);
    assert.deepEqual(res.windows[3].agents, [
      { agent: 'build', tokens: 6350 }, { agent: 'explore', tokens: 2025 }, { agent: 'general', tokens: 0 },
    ]);
    assert.equal(res.windows.reduce((s, w) => s + w.tokens, 0), 50265);

    // weeks: one weekly bucket (Mon Nov 2 00:00 -> Mon Nov 9 00:00).
    assert.equal(res.weeks.length, 1);
    const wk = res.weeks[0];
    for (const f of ['start', 'end', 'tokens', 'requests', 'sessions', 'active', 'topModel']) {
      assert.ok(f in wk, `week.${f} missing`);
    }
    assert.equal(wk.start, localMs(2026, 11, 2, 0, 0));
    assert.equal(wk.end, localMs(2026, 11, 9, 0, 0));
    assert.equal(wk.tokens, 50265);
    assert.equal(wk.requests, 9);
    assert.equal(wk.sessions, 3);
    assert.equal(wk.active, true);
    assert.equal(wk.topModel, 'model-a');

    // attribution: models, agents, projects, topTools.
    assert.deepEqual(res.attribution.models.map((m) => [m.id, m.tokens, m.records]), [
      ['model-a', 37420, 7], ['model-c', 10820, 1], ['model-b', 2025, 1],
    ]);
    assert.deepEqual(res.attribution.agents.map((a) => [a.agent, a.tokens, a.records]), [
      ['build', 33180, 5], ['general', 10820, 2], ['explore', 6265, 2],
    ]);
    assert.deepEqual(res.attribution.projects.map((p) => [p.projectId, p.tokens, p.records]), [
      ['prj_home', 39445, 7], ['prj_work', 10820, 2],
    ]);
    for (const p of res.attribution.projects) {
      assert.deepEqual(Object.keys(p).sort(), ['label', 'projectId', 'records', 'share', 'tokens']);
      assert.equal(p.share, p.tokens / 50265);
    }
    const tt = res.attribution.topTools;
    assert.equal(tt.length, 8);
    assert.deepEqual(tt.map((t) => t.name), [
      'read', 'shell', 'edit', 'execute', 'glob', 'grep', 'question', 'second-brain_search',
    ]);
    assert.deepEqual(tt[0], { name: 'read', calls: 4, records: 4, tokens: 25400, share: 25400 / 50265 });
    assert.deepEqual(tt[1], { name: 'shell', calls: 4, records: 4, tokens: 25400, share: 25400 / 50265 });
    assert.deepEqual(tt[2], { name: 'edit', calls: 1, records: 1, tokens: 4240, share: 4240 / 50265 });
    assert.deepEqual(tt[3], { name: 'execute', calls: 1, records: 1, tokens: 10820, share: 10820 / 50265 });
    for (const t of tt) {
      for (const f of ['name', 'calls', 'records', 'tokens', 'share']) assert.ok(f in t, `topTools.${f} missing`);
    }

    // insights: 3-5 objects.
    assert.ok(Array.isArray(res.insights));
    assert.ok(res.insights.length >= 3 && res.insights.length <= 5, `insights length ${res.insights.length}`);
    for (const ins of res.insights) {
      assert.equal(typeof ins.id, 'string');
      assert.ok(['neutral', 'good', 'warn'].includes(ins.tone), `bad tone ${ins.tone}`);
      assert.equal(typeof ins.title, 'string');
      assert.equal(typeof ins.detail, 'string');
      assert.ok(ins.detail.length > 0);
    }
  });

  test('getUsage 24h is rolling; 7d covers all fixture records; windows/weeks stay global', () => {
    const all = analytics.getUsage(db, { period: 'all', now: NOW, settings: SETTINGS });
    const u24 = analytics.getUsage(db, { period: '24h', now: NOW, settings: SETTINGS });
    assert.equal(u24.period, '24h');
    assert.equal(u24.now, NOW);
    // Records at/after 2026-11-04 12:00: msg_b2310_root1 (7780) + msg_c1100_root2 (10820) = 18600.
    assert.equal(u24.totalTokens, 18600);
    absApprox(u24.recordedCost, 0.0625 + 0.125);
    assert.equal(u24.windows.length, 5, 'windows are global, not period-filtered');
    assert.equal(u24.weeks.length, 1, 'weeks are global, not period-filtered');
    assert.deepEqual(u24.limits, all.limits);
    assert.deepEqual(u24.attribution.categories.map((c) => [c.key, c.tokens, c.records]), [
      ['subagent', 0, 0], ['skill', 0, 0], ['mcp', 0, 0], ['other', 18600, 2],
    ]);
    assert.deepEqual(u24.attribution.models.map((m) => [m.id, m.tokens, m.records]), [['model-c', 10820, 1], ['model-a', 7780, 1]]);
    assert.deepEqual(u24.attribution.agents.map((a) => [a.agent, a.tokens, a.records]), [['general', 10820, 1], ['build', 7780, 1]]);
    assert.ok(u24.insights.length >= 3 && u24.insights.length <= 5);

    const u7 = analytics.getUsage(db, { period: '7d', now: NOW, settings: SETTINGS });
    assert.equal(u7.period, '7d');
    assert.equal(u7.totalTokens, 50265);
    assert.equal(u7.windows.length, 5);

    // Unknown period falls back to 24h.
    const ubad = analytics.getUsage(db, { period: 'nope', now: NOW, settings: SETTINGS });
    assert.equal(ubad.period, '24h');
    assert.equal(ubad.totalTokens, 18600);
  });

  test('dailyTokens 0 keeps day budget math disabled; custom budgets drive pace and exhaustsAt', () => {
    const u = analytics.getUsage(db, { period: 'all', now: NOW, settings: SETTINGS });
    const day = u.limits.day;
    assert.equal(day.budget, 0);
    assert.equal(day.used, 10820);
    assert.equal(day.pct, null);
    assert.equal(day.projectedPct, null);
    assert.equal(day.paceDeltaPct, null);
    assert.equal(day.exhaustsAt, null);
    // Contract §4.3: active means now lies inside the local-day window; budget 0 only disables pct/projection math.
    assert.equal(day.active, true);
    assert.equal(day.startedAt, localMs(2026, 11, 5, 0, 0));
    assert.equal(day.resetsAt, localMs(2026, 11, 6, 0, 0));

    const custom = {
      ...SETTINGS,
      budgets: { sessionTokens: 20000, weeklyTokens: 100000, dailyTokens: 50000 },
    };
    const cu = analytics.getUsage(db, { period: 'all', now: NOW, settings: custom });
    const cday = cu.limits.day;
    const cweek = cu.limits.week;
    const csess = cu.limits.session;

    assert.equal(cday.budget, 50000);
    assert.equal(cday.used, 10820);
    assert.equal(cday.pct, (10820 / 50000) * 100);
    const dayElapsedH = (NOW - cday.startedAt) / 3600000;
    const dayBurn = 10820 / Math.max(dayElapsedH, 1 / 60);
    relApprox(cday.burnPerHour, dayBurn);
    relApprox(cday.projected, dayBurn * ((cday.resetsAt - cday.startedAt) / 3600000));
    relApprox(cday.paceDeltaPct, (10820 / 50000) * 100 - ((NOW - cday.startedAt) / (cday.resetsAt - cday.startedAt)) * 100);
    assert.equal(cday.exhaustsAt, null);

    assert.equal(cweek.budget, 100000);
    assert.equal(cweek.used, 50265);
    const wkElapsedH = (NOW - cweek.startedAt) / 3600000;
    const wkBurn = 50265 / Math.max(wkElapsedH, 1 / 60);
    relApprox(cweek.burnPerHour, wkBurn);
    relApprox(cweek.projected, wkBurn * ((cweek.resetsAt - cweek.startedAt) / 3600000));
    assert.ok(cweek.projected > cweek.budget);
    relApprox(cweek.exhaustsAt, cweek.startedAt + (100000 / wkBurn) * 3600000);
    assert.ok(cweek.exhaustsAt > cweek.startedAt && cweek.exhaustsAt < cweek.resetsAt);

    assert.equal(csess.budget, 20000);
    assert.equal(csess.used, 10820);
    assert.equal(csess.pct, (10820 / 20000) * 100);
    relApprox(csess.exhaustsAt, csess.startedAt + (20000 / 10820) * 3600000);
    assert.ok(csess.exhaustsAt > csess.startedAt && csess.exhaustsAt < csess.resetsAt);
    relApprox(csess.paceDeltaPct, (10820 / 20000) * 100 - ((NOW - csess.startedAt) / (csess.resetsAt - csess.startedAt)) * 100);
  });
});

describe('activity', () => {
  test('getActivity(all) returns contiguous daily series, hour heatmaps, streaks, peaks and totals', () => {
    const res = analytics.getActivity(db, { now: NOW });
    const { A: dayA, B: dayB, C: dayC } = dayKeys();
    assert.equal(res.now, NOW);

    assert.deepEqual(res.daily.map((d) => d.date), [dayA, GAP_DAY, dayB, dayC]);
    assert.deepEqual(res.daily.map((d) => d.total), [27425, 0, 12020, 10820]);
    assert.deepEqual(res.daily.map((d) => d.records), [6, 0, 2, 1]);
    assert.deepEqual(res.daily.map((d) => d.sessions), [3, 0, 2, 1]);
    assert.deepEqual(res.daily.map((d) => d.prompts), [3, 0, 0, 1]);
    assert.deepEqual(res.daily.map((d) => d.errors), [1, 0, 0, 0]);
    assert.deepEqual(res.daily.map((d) => d.toolCalls), [11, 0, 3, 3]);
    assert.deepEqual(res.daily.map((d) => d.tokens.total), [27425, 0, 12020, 10820]);
    assert.deepEqual(
      Object.keys(res.daily[0]).sort(),
      ['cost', 'date', 'errors', 'prompts', 'records', 'sessions', 'tokens', 'toolCalls', 'total']
    );
    assert.deepEqual(res.daily[0].tokens, { input: 4600, output: 950, reasoning: 450, cacheRead: 21200, cacheWrite: 225, total: 27425 });
    assert.deepEqual(res.daily[1].tokens, ZERO_TOKENS);
    assert.deepEqual(res.daily[2].tokens, { input: 2000, output: 550, reasoning: 350, cacheRead: 9000, cacheWrite: 120, total: 12020 });
    assert.deepEqual(res.daily[3].tokens, { input: 2000, output: 400, reasoning: 300, cacheRead: 8000, cacheWrite: 120, total: 10820 });
    absApprox(res.daily[0].cost, 0.1015625);
    absApprox(res.daily[2].cost, 0.078125);
    absApprox(res.daily[3].cost, 0.125);
    assert.equal(res.daily.reduce((s, d) => s + d.total, 0), 50265);

    assert.equal(res.hours.length, 24);
    for (let h = 0; h < 24; h++) {
      assert.equal(res.hours[h].hour, h);
      for (const f of ['total', 'records', 'prompts']) assert.equal(typeof res.hours[h][f], 'number');
    }
    assert.deepEqual(res.hours[9], { hour: 9, total: 4240, records: 1, prompts: 1 });
    assert.deepEqual(res.hours[10], { hour: 10, total: 12700, records: 2, prompts: 1 });
    assert.deepEqual(res.hours[11], { hour: 11, total: 10820, records: 1, prompts: 0 });
    assert.deepEqual(res.hours[13], { hour: 13, total: 0, records: 0, prompts: 1 });
    assert.deepEqual(res.hours[14], { hour: 14, total: 6350, records: 1, prompts: 0 });
    assert.deepEqual(res.hours[15], { hour: 15, total: 6350, records: 1, prompts: 0 });
    assert.deepEqual(res.hours[16], { hour: 16, total: 2025, records: 1, prompts: 1 });
    assert.deepEqual(res.hours[17], { hour: 17, total: 0, records: 1, prompts: 0 });
    assert.deepEqual(res.hours[23], { hour: 23, total: 7780, records: 1, prompts: 0 });
    assert.equal(res.hours.reduce((s, h) => s + h.total, 0), 50265);
    assert.equal(res.hours.reduce((s, h) => s + h.records, 0), 9);
    assert.equal(res.hours.reduce((s, h) => s + h.prompts, 0), 4);

    assert.equal(res.weekdayHour.length, 168);
    for (let i = 0; i < res.weekdayHour.length; i++) {
      assert.equal(res.weekdayHour[i].weekday, Math.floor(i / 24));
      assert.equal(res.weekdayHour[i].hour, i % 24);
    }
    assert.deepEqual(res.weekdayHour[4 * 24 + 11], { weekday: 4, hour: 11, total: 10820, records: 1 });
    assert.equal(res.weekdayHour.reduce((s, h) => s + h.total, 0), 50265);
    assert.equal(res.weekdayHour.reduce((s, h) => s + h.records, 0), 9);

    assert.deepEqual(res.streaks, {
      current: 2, longest: 2, activeDays: 3, spanDays: 4, firstDate: dayA, lastDate: dayC,
    });
    assert.deepEqual(res.peaks, {
      busiestDay: { date: dayA, total: 27425, records: 6 },
      busiestHour: { hour: 10, total: 12700, records: 2 },
      busiestWeekday: { weekday: 1, total: 27425, records: 6 },
    });
    assert.deepEqual(res.totals.tokens, EXPECTED_TOKENS);
    assert.equal(res.totals.total, 50265);
    assert.equal(res.totals.records, 9);
    assert.equal(res.totals.sessions, 3);
    assert.equal(res.totals.prompts, 4);
    assert.equal(res.totals.activeDays, 3);
    assert.equal(res.totals.toolCalls, 17);
    assert.equal(res.totals.errors, 1);
    absApprox(res.totals.cost, fx.summary.cost);
  });

  test('getActivityDay(all dates) breaks down day A, gap day, day B and day C', () => {
    const { A: dayA, B: dayB, C: dayC } = dayKeys();
    const a = analytics.getActivityDay(db, { date: dayA, now: NOW });
    assert.equal(a.date, dayA);
    assert.equal(a.now, NOW);
    assert.deepEqual(a.totals.tokens, { input: 4600, output: 950, reasoning: 450, cacheRead: 21200, cacheWrite: 225, total: 27425 });
    assert.deepEqual(
      { total: a.totals.total, records: a.totals.records, sessions: a.totals.sessions, prompts: a.totals.prompts, errors: a.totals.errors, toolCalls: a.totals.toolCalls },
      { total: 27425, records: 6, sessions: 3, prompts: 3, errors: 1, toolCalls: 11 }
    );
    absApprox(a.totals.cost, 0.1015625);

    assert.deepEqual(a.models, [
      { id: 'model-a', tokens: 25400, records: 5, share: 25400 / 27425 },
      { id: 'model-b', tokens: 2025, records: 1, share: 2025 / 27425 },
    ]);
    assert.deepEqual(a.agents, [
      { agent: 'build', tokens: 25400, records: 4, share: 25400 / 27425 },
      { agent: 'explore', tokens: 2025, records: 1, share: 2025 / 27425 },
      { agent: 'general', tokens: 0, records: 1, share: 0 },
    ]);
    assert.deepEqual(a.projects, [
      { projectId: 'prj_home', label: 'Home', tokens: 27425, records: 5, share: 1 },
      { projectId: 'prj_work', label: 'alpha', tokens: 0, records: 1, share: 0 },
    ]);
    assert.deepEqual(a.tools, [
      { name: 'read', calls: 4, tokens: 25400, records: 4 },
      { name: 'shell', calls: 4, tokens: 25400, records: 4 },
      { name: 'second-brain_search', calls: 1, tokens: 2025, records: 1 },
      { name: 'skill', calls: 1, tokens: 2025, records: 1 },
      { name: 'subagent', calls: 1, tokens: 2025, records: 1 },
    ]);

    const root1Tokens = { input: 4000, output: 800, reasoning: 400, cacheRead: 20000, cacheWrite: 200, total: 25400 };
    assert.deepEqual(a.sessions, [
      {
        id: 'ses_root1', title: 'Fixture root', agent: 'build', parentId: null, isSubagent: false, project: 'Home',
        tokens: root1Tokens, total: 25400, records: 4,
        startedAt: localMs(2026, 11, 2, 10, 0), endedAt: localMs(2026, 11, 2, 15, 0),
      },
      {
        id: 'ses_child1', title: 'Child explorer', agent: 'explore', parentId: 'ses_root1', isSubagent: true, project: 'Home',
        tokens: { input: 600, output: 150, reasoning: 50, cacheRead: 1200, cacheWrite: 25, total: 2025 },
        total: 2025, records: 1,
        startedAt: localMs(2026, 11, 2, 16, 10), endedAt: localMs(2026, 11, 2, 16, 10),
      },
      {
        id: 'ses_root2', title: 'Second root', agent: 'general', parentId: null, isSubagent: false, project: 'alpha',
        tokens: ZERO_TOKENS, total: 0, records: 1,
        startedAt: localMs(2026, 11, 2, 17, 0), endedAt: localMs(2026, 11, 2, 17, 0),
      },
    ]);
    assert.equal(a.hourly.length, 24);
    assert.deepEqual(a.hourly[10], { hour: 10, total: 12700, records: 2 });
    assert.deepEqual(a.hourly[14], { hour: 14, total: 6350, records: 1 });
    assert.deepEqual(a.hourly[15], { hour: 15, total: 6350, records: 1 });
    assert.deepEqual(a.hourly[16], { hour: 16, total: 2025, records: 1 });
    assert.deepEqual(a.hourly[17], { hour: 17, total: 0, records: 1 });
    assert.deepEqual(a.hourly[9], { hour: 9, total: 0, records: 0 });
    assert.deepEqual(a.hourly[11], { hour: 11, total: 0, records: 0 });
    assert.equal(a.hourly.reduce((s, h) => s + h.total, 0), 27425);
    assert.equal(a.hourly.reduce((s, h) => s + h.records, 0), 6);

    const gap = analytics.getActivityDay(db, { date: GAP_DAY, now: NOW });
    assert.equal(gap.date, GAP_DAY);
    assert.deepEqual(gap.totals.tokens, ZERO_TOKENS);
    assert.deepEqual(
      { total: gap.totals.total, records: gap.totals.records, sessions: gap.totals.sessions, prompts: gap.totals.prompts, cost: gap.totals.cost, errors: gap.totals.errors, toolCalls: gap.totals.toolCalls },
      { total: 0, records: 0, sessions: 0, prompts: 0, cost: 0, errors: 0, toolCalls: 0 }
    );
    for (const f of ['models', 'agents', 'projects', 'tools', 'sessions']) assert.deepEqual(gap[f], []);
    assert.equal(gap.hourly.length, 24);
    assert.deepEqual(gap.hourly, Array.from({ length: 24 }, (_, h) => ({ hour: h, total: 0, records: 0 })));

    const b = analytics.getActivityDay(db, { date: dayB, now: NOW });
    assert.equal(b.totals.total, 12020);
    assert.equal(b.totals.records, 2);
    assert.equal(b.totals.sessions, 2);
    assert.equal(b.totals.prompts, 0);
    assert.equal(b.totals.errors, 0);
    assert.equal(b.totals.toolCalls, 3);
    const c = analytics.getActivityDay(db, { date: dayC, now: NOW });
    assert.equal(c.totals.total, 10820);
    assert.equal(c.totals.records, 1);
    assert.equal(c.totals.sessions, 1);
    assert.equal(c.totals.prompts, 1);
    assert.equal(c.totals.errors, 0);
    assert.equal(c.totals.toolCalls, 3);
    assert.deepEqual(c.models, [{ id: 'model-c', tokens: 10820, records: 1, share: 1 }]);
    assert.deepEqual(c.agents, [{ agent: 'general', tokens: 10820, records: 1, share: 1 }]);
    assert.deepEqual(c.tools, [
      { name: 'execute', calls: 1, tokens: 10820, records: 1 },
      { name: 'question', calls: 1, tokens: 10820, records: 1 },
      { name: 'webfetch', calls: 1, tokens: 10820, records: 1 },
    ]);
  });

  test('getActivityDay rejects invalid date values with BAD_REQUEST', () => {
    const invalid = [
      'banana', '2026-13-01', '2026-02-30', '2026-11-31', '2026-1-1', '', '2026-00-10',
      null, undefined, '2026-11-02T00:00:00Z',
    ];
    for (const d of invalid) {
      assert.throws(
        () => analytics.getActivityDay(db, { date: d, now: NOW }),
        (err) => {
          assert.ok(err instanceof Error, `date=${String(d)}`);
          assert.equal(err.code, 'BAD_REQUEST', `date=${String(d)}`);
          return true;
        },
        `expected BAD_REQUEST for date=${String(d)}`
      );
    }
  });
});

describe('sessions', () => {
  test('getSessions(all) returns four enriched sessions in default recent order', () => {
    const res = analytics.getSessions(db, { range: 'all', now: NOW });
    assert.equal(res.now, NOW);
    assert.equal(res.range, 'all');
    assert.equal(res.total, 4);
    assert.equal(res.sessions.length, 4);
    assert.deepEqual(res.sessions.map((s) => s.id), ['ses_root2', 'ses_root1', 'ses_child1', 'ses_child2']);
    for (const s of res.sessions) {
      assert.deepEqual(Object.keys(s).sort(), [...SESSION_KEYS].sort(), `session keys for ${s.id}`);
    }
    const byId = new Map(res.sessions.map((s) => [s.id, s]));

    const root1 = byId.get('ses_root1');
    assert.equal(root1.title, 'Fixture root');
    assert.equal(root1.slug, 'fixture-root');
    assert.equal(root1.projectId, 'prj_home');
    assert.equal(root1.project, 'Home');
    assert.equal(root1.path, fx.summary.projects.prj_home.path);
    assert.equal(root1.parentId, null);
    assert.equal(root1.isSubagent, false);
    assert.equal(root1.agent, 'build');
    assert.equal(root1.model, JSON.stringify({ id: 'model-a', providerID: 'prov', variant: 'default' }));
    assert.equal(root1.createdAt, localMs(2026, 11, 2, 8, 55));
    assert.equal(root1.updatedAt, localMs(2026, 11, 4, 23, 10) + 6200);
    assert.equal(root1.archived, false);
    assert.equal(root1.records, 5);
    assert.equal(root1.prompts, 2);
    assert.equal(root1.total, 33180);
    assert.deepEqual(root1.tokens, { input: 5200, output: 1100, reasoning: 600, cacheRead: 26000, cacheWrite: 280, total: 33180 });
    absApprox(root1.cost, 0.15625);
    assert.equal(root1.errors, 0);
    assert.equal(root1.toolCalls, 8);
    assert.deepEqual(root1.models, ['model-a']);
    assert.deepEqual(root1.agents, ['build']);
    assert.equal(root1.startedAt, localMs(2026, 11, 2, 10, 0));
    assert.equal(root1.endedAt, localMs(2026, 11, 4, 23, 10));
    assert.equal(root1.durationMs, localMs(2026, 11, 4, 23, 10) - localMs(2026, 11, 2, 10, 0));
    assert.equal(root1.active, false);

    const root2 = byId.get('ses_root2');
    assert.equal(root2.title, 'Second root');
    assert.equal(root2.slug, 'second-root');
    assert.equal(root2.projectId, 'prj_work');
    assert.equal(root2.project, 'alpha');
    assert.equal(root2.path, fx.summary.projects.prj_work.path);
    assert.equal(root2.parentId, null);
    assert.equal(root2.isSubagent, false);
    assert.equal(root2.agent, 'general');
    assert.equal(root2.model, JSON.stringify({ id: 'model-c', providerID: 'prov2', variant: 'default' }));
    assert.equal(root2.createdAt, localMs(2026, 11, 2, 16, 55));
    assert.equal(root2.updatedAt, localMs(2026, 11, 5, 11, 0) + 4350);
    assert.equal(root2.records, 2);
    assert.equal(root2.prompts, 1);
    assert.equal(root2.total, 10820);
    assert.deepEqual(root2.tokens, { input: 2000, output: 400, reasoning: 300, cacheRead: 8000, cacheWrite: 120, total: 10820 });
    absApprox(root2.cost, 0.125);
    assert.equal(root2.errors, 1);
    assert.equal(root2.toolCalls, 3);
    assert.deepEqual(root2.models, ['model-c', 'model-a']);
    assert.deepEqual(root2.agents, ['general']);
    assert.equal(root2.startedAt, localMs(2026, 11, 2, 17, 0));
    assert.equal(root2.endedAt, localMs(2026, 11, 5, 11, 0));
    assert.equal(root2.durationMs, localMs(2026, 11, 5, 11, 0) - localMs(2026, 11, 2, 17, 0));
    assert.equal(root2.active, false);

    const child1 = byId.get('ses_child1');
    assert.equal(child1.title, 'Child explorer');
    assert.equal(child1.slug, 'child-explorer');
    assert.equal(child1.projectId, 'prj_home');
    assert.equal(child1.project, 'Home');
    assert.equal(child1.parentId, 'ses_root1');
    assert.equal(child1.isSubagent, true);
    assert.equal(child1.agent, 'explore');
    assert.equal(child1.model, JSON.stringify({ id: 'model-b', providerID: 'prov', variant: 'max' }));
    assert.equal(child1.createdAt, localMs(2026, 11, 2, 16, 0));
    assert.equal(child1.updatedAt, localMs(2026, 11, 4, 9, 30) + 7700);
    assert.equal(child1.records, 2);
    assert.equal(child1.prompts, 1);
    assert.equal(child1.total, 6265);
    assert.deepEqual(child1.tokens, { input: 1400, output: 400, reasoning: 200, cacheRead: 4200, cacheWrite: 65, total: 6265 });
    absApprox(child1.cost, 0.0234375);
    assert.equal(child1.errors, 0);
    assert.equal(child1.toolCalls, 6);
    assert.deepEqual(child1.models, ['model-a', 'model-b']);
    assert.deepEqual(child1.agents, ['explore']);
    assert.equal(child1.startedAt, localMs(2026, 11, 2, 16, 10));
    assert.equal(child1.endedAt, localMs(2026, 11, 4, 9, 30));
    assert.equal(child1.durationMs, localMs(2026, 11, 4, 9, 30) - localMs(2026, 11, 2, 16, 10));
    assert.equal(child1.active, false);

    const child2 = byId.get('ses_child2');
    assert.equal(child2.title, 'Zero-record child');
    assert.equal(child2.slug, 'zero-record-child');
    assert.equal(child2.projectId, 'prj_work');
    assert.equal(child2.project, 'alpha');
    assert.equal(child2.path, fx.summary.projects.prj_work.path);
    assert.equal(child2.parentId, 'ses_root2');
    assert.equal(child2.isSubagent, true);
    assert.equal(child2.agent, 'general');
    assert.equal(child2.model, null);
    assert.equal(child2.createdAt, localMs(2026, 11, 2, 16, 30));
    assert.equal(child2.updatedAt, localMs(2026, 11, 2, 16, 30));
    assert.equal(child2.archived, false);
    assert.equal(child2.startedAt, null);
    assert.equal(child2.endedAt, null);
    assert.equal(child2.durationMs, null);
    assert.equal(child2.records, 0);
    assert.equal(child2.prompts, 0);
    assert.equal(child2.total, 0);
    assert.deepEqual(child2.tokens, ZERO_TOKENS);
    assert.equal(child2.cost, 0);
    assert.equal(child2.errors, 0);
    assert.equal(child2.toolCalls, 0);
    assert.deepEqual(child2.models, []);
    assert.deepEqual(child2.agents, []);
    assert.equal(child2.active, false);
  });

  test('getSessions filters, searches, sorts, projects and ranges', () => {
    const ids = (opts) => analytics.getSessions(db, { range: 'all', now: NOW, ...opts }).sessions.map((s) => s.id).sort();

    const roots = analytics.getSessions(db, { range: 'all', now: NOW, filter: 'root' });
    assert.equal(roots.total, 2);
    assert.deepEqual(roots.sessions.map((s) => s.id), ['ses_root2', 'ses_root1']);
    const subs = analytics.getSessions(db, { range: 'all', now: NOW, filter: 'subagent' });
    assert.equal(subs.total, 2);
    assert.deepEqual(subs.sessions.map((s) => s.id), ['ses_child1', 'ses_child2']);
    assert.deepEqual(ids({ filter: 'bogus' }), ['ses_child1', 'ses_child2', 'ses_root1', 'ses_root2']);

    const qChild = analytics.getSessions(db, { range: 'all', now: NOW, q: 'child' });
    assert.equal(qChild.total, 2);
    assert.deepEqual(qChild.sessions.map((s) => s.id).sort(), ['ses_child1', 'ses_child2']);
    const qUpper = analytics.getSessions(db, { range: 'all', now: NOW, q: 'CHILD' });
    assert.equal(qUpper.total, 2);
    assert.deepEqual(ids({ q: 'explore' }), ['ses_child1']);
    assert.deepEqual(ids({ q: 'model-c' }), ['ses_root2']);
    assert.deepEqual(ids({ q: 'no-such-thing' }), []);

    const byTokens = analytics.getSessions(db, { range: 'all', now: NOW, sort: 'tokens' });
    assert.deepEqual(byTokens.sessions.map((s) => s.id), ['ses_root1', 'ses_root2', 'ses_child1', 'ses_child2']);
    assert.deepEqual(byTokens.sessions.map((s) => s.total), [33180, 10820, 6265, 0]);
    const byTitle = analytics.getSessions(db, { range: 'all', now: NOW, sort: 'title' });
    assert.deepEqual(byTitle.sessions.map((s) => s.title), ['Child explorer', 'Fixture root', 'Second root', 'Zero-record child']);
    assert.deepEqual(byTitle.sessions.map((s) => s.id), ['ses_child1', 'ses_root1', 'ses_root2', 'ses_child2']);

    const work = analytics.getSessions(db, { range: 'all', now: NOW, project: 'prj_work' });
    assert.equal(work.total, 2);
    assert.deepEqual(work.sessions.map((s) => s.id), ['ses_root2', 'ses_child2']);
    assert.equal(analytics.getSessions(db, { range: 'all', now: NOW, project: 'all' }).total, 4);

    const today = analytics.getSessions(db, { range: 'today', now: NOW });
    assert.equal(today.range, 'today');
    assert.equal(today.total, 1);
    const s = today.sessions[0];
    assert.equal(s.id, 'ses_root2');
    assert.equal(s.records, 1);
    assert.equal(s.prompts, 1);
    assert.equal(s.total, 10820);
    assert.equal(s.errors, 0);
    assert.equal(s.toolCalls, 3);
    assert.equal(s.startedAt, localMs(2026, 11, 5, 11, 0));
    assert.equal(s.endedAt, localMs(2026, 11, 5, 11, 0));
  });

  test('getSessionDetail returns root1 detail with child, chronological records and attribution', () => {
    const d = analytics.getSessionDetail(db, { id: 'ses_root1', now: NOW });
    assert.equal(d.now, NOW);
    assert.equal(d.parent, null);
    assert.equal(d.session.id, 'ses_root1');
    assert.deepEqual(d.session.children, [{
      id: 'ses_child1', title: 'Child explorer', agent: 'explore', total: 6265, records: 2,
      startedAt: localMs(2026, 11, 2, 16, 10), endedAt: localMs(2026, 11, 4, 9, 30),
    }]);
    assert.deepEqual(d.records.map((r) => r.id), [
      'msg_a1000_root1', 'msg_a1005_root1', 'msg_a1459_root1', 'msg_a1500_root1', 'msg_b2310_root1',
    ]);
    const detailRecordKeys = [
      'id', 'createdAt', 'completedAt', 'durationMs', 'ttftMs', 'agent', 'model', 'variant', 'provider',
      'tokens', 'total', 'cost', 'finish', 'hasError', 'errorType', 'tools', 'outputTps',
    ];
    for (const r of d.records) assert.deepEqual(Object.keys(r).sort(), [...detailRecordKeys].sort());

    const r0 = d.records[0];
    assert.equal(r0.createdAt, localMs(2026, 11, 2, 10, 0));
    assert.equal(r0.completedAt, localMs(2026, 11, 2, 10, 0) + 5000);
    assert.equal(r0.durationMs, 5000);
    assert.equal(r0.ttftMs, 500);
    assert.equal(r0.agent, 'build');
    assert.equal(r0.model, 'model-a');
    assert.equal(r0.variant, 'default');
    assert.equal(r0.provider, 'prov');
    assert.deepEqual(r0.tokens, { input: 1000, output: 200, reasoning: 100, cacheRead: 5000, cacheWrite: 50, total: 6350 });
    assert.equal(r0.total, 6350);
    assert.equal(r0.cost, 0.03125);
    assert.equal(r0.finish, 'tool-calls');
    assert.equal(r0.hasError, false);
    assert.equal(r0.errorType, null);
    assert.deepEqual(r0.tools, [
      { name: 'shell', status: 'completed', category: 'shell' },
      { name: 'read', status: 'completed', category: 'files' },
    ]);
    relApprox(r0.outputTps, (200 + 100) / (5000 / 1000));

    const r4 = d.records[4];
    assert.equal(r4.id, 'msg_b2310_root1');
    assert.equal(r4.variant, 'max');
    assert.equal(r4.total, 7780);
    assert.deepEqual(r4.tools, []);
    relApprox(r4.outputTps, (300 + 200) / (6200 / 1000));

    assert.deepEqual(d.promptTimes, [localMs(2026, 11, 2, 9, 0), localMs(2026, 11, 2, 13, 0)]);
    assert.deepEqual(d.totals.tokens, { input: 5200, output: 1100, reasoning: 600, cacheRead: 26000, cacheWrite: 280, total: 33180 });
    assert.equal(d.totals.total, 33180);
    assert.equal(d.totals.records, 5);
    assert.equal(d.totals.prompts, 2);
    assert.equal(d.totals.errors, 0);
    assert.equal(d.totals.toolCalls, 8);
    absApprox(d.totals.cost, 0.15625);
    assert.deepEqual(d.models, [{ id: 'model-a', tokens: 33180, records: 5, share: 1 }]);
    assert.deepEqual(d.agents, [{ agent: 'build', tokens: 33180, records: 5, share: 1 }]);
    assert.deepEqual(d.tools, [{ name: 'read', calls: 4 }, { name: 'shell', calls: 4 }]);
  });

  test('getSessionDetail returns subagent detail and zero-record child detail', () => {
    const c1 = analytics.getSessionDetail(db, { id: 'ses_child1', now: NOW });
    assert.deepEqual(c1.parent, { id: 'ses_root1', title: 'Fixture root' });
    assert.deepEqual(c1.session.children, []);
    assert.equal(c1.session.parentId, 'ses_root1');
    assert.equal(c1.session.isSubagent, true);
    assert.deepEqual(c1.records.map((r) => r.id), ['msg_a1610_child1', 'msg_b0930_child1']);
    assert.deepEqual(c1.promptTimes, [localMs(2026, 11, 2, 16, 5)]);
    assert.deepEqual(c1.totals.tokens, { input: 1400, output: 400, reasoning: 200, cacheRead: 4200, cacheWrite: 65, total: 6265 });
    assert.equal(c1.totals.total, 6265);
    assert.equal(c1.totals.records, 2);
    assert.equal(c1.totals.prompts, 1);
    assert.equal(c1.totals.errors, 0);
    assert.equal(c1.totals.toolCalls, 6);
    absApprox(c1.totals.cost, 0.0234375);
    assert.deepEqual(c1.models, [
      { id: 'model-a', tokens: 4240, records: 1, share: 4240 / 6265 },
      { id: 'model-b', tokens: 2025, records: 1, share: 2025 / 6265 },
    ]);
    assert.deepEqual(c1.agents, [{ agent: 'explore', tokens: 6265, records: 2, share: 1 }]);
    assert.deepEqual(c1.tools, [
      { name: 'edit', calls: 1 }, { name: 'glob', calls: 1 }, { name: 'grep', calls: 1 },
      { name: 'second-brain_search', calls: 1 }, { name: 'skill', calls: 1 }, { name: 'subagent', calls: 1 },
    ]);

    const r0 = c1.records[0];
    assert.equal(r0.id, 'msg_a1610_child1');
    assert.equal(r0.variant, 'max');
    assert.equal(r0.total, 2025);
    assert.deepEqual(r0.tokens, { input: 600, output: 150, reasoning: 50, cacheRead: 1200, cacheWrite: 25, total: 2025 });
    assert.equal(r0.provider, 'prov');
    assert.equal(r0.agent, 'explore');
    assert.equal(r0.model, 'model-b');
    assert.equal(r0.finish, 'stop');
    assert.equal(r0.hasError, false);
    assert.equal(r0.errorType, null);
    assert.deepEqual(r0.tools, [
      { name: 'skill', status: 'completed', category: 'skills' },
      { name: 'second-brain_search', status: 'completed', category: 'mcp' },
      { name: 'subagent', status: 'running', category: 'agents' },
    ]);
    assert.equal('skill' in r0.tools[0], false, 'detail tool public shape strips skill name');
    relApprox(r0.outputTps, (150 + 50) / (5300 / 1000));

    const c2 = analytics.getSessionDetail(db, { id: 'ses_child2', now: NOW });
    assert.deepEqual(c2.parent, { id: 'ses_root2', title: 'Second root' });
    assert.equal(c2.session.id, 'ses_child2');
    assert.equal(c2.session.parentId, 'ses_root2');
    assert.equal(c2.session.isSubagent, true);
    assert.deepEqual(c2.session.children, []);
    assert.equal(c2.session.records, 0);
    assert.equal(c2.session.model, null);
    assert.deepEqual(c2.session.models, []);
    assert.deepEqual(c2.session.agents, []);
    assert.equal(c2.session.startedAt, null);
    assert.equal(c2.session.endedAt, null);
    assert.deepEqual(c2.records, []);
    assert.deepEqual(c2.promptTimes, []);
    assert.deepEqual(c2.models, []);
    assert.deepEqual(c2.agents, []);
    assert.deepEqual(c2.tools, []);
    assert.deepEqual(c2.totals, {
      tokens: ZERO_TOKENS, total: 0, records: 0, prompts: 0, cost: 0, errors: 0, toolCalls: 0,
    });
  });

  test('getSessionDetail returns root2 detail with zero-record child and error record', () => {
    const d = analytics.getSessionDetail(db, { id: 'ses_root2', now: NOW });
    assert.equal(d.parent, null);
    assert.deepEqual(d.session.children, [{
      id: 'ses_child2', title: 'Zero-record child', agent: 'general', total: 0, records: 0,
      startedAt: null, endedAt: null,
    }]);
    assert.deepEqual(d.records.map((r) => r.id), ['msg_a1700_root2_err', 'msg_c1100_root2']);
    assert.deepEqual(d.promptTimes, [localMs(2026, 11, 5, 10, 50)]);
    assert.deepEqual(d.totals.tokens, { input: 2000, output: 400, reasoning: 300, cacheRead: 8000, cacheWrite: 120, total: 10820 });
    assert.equal(d.totals.total, 10820);
    assert.equal(d.totals.records, 2);
    assert.equal(d.totals.prompts, 1);
    assert.equal(d.totals.errors, 1);
    assert.equal(d.totals.toolCalls, 3);
    absApprox(d.totals.cost, 0.125);

    const err = d.records[0];
    assert.equal(err.id, 'msg_a1700_root2_err');
    assert.equal(err.createdAt, localMs(2026, 11, 2, 17, 0));
    assert.equal(err.completedAt, localMs(2026, 11, 2, 17, 0) + 1250);
    assert.equal(err.durationMs, 1250);
    assert.equal(err.ttftMs, 250);
    assert.equal(err.agent, 'general');
    assert.equal(err.model, 'model-a');
    assert.equal(err.variant, 'default');
    assert.equal(err.provider, 'prov');
    assert.equal(err.finish, 'error');
    assert.equal(err.hasError, true);
    assert.equal(err.errorType, 'provider.free-limit');
    assert.equal(err.total, 0);
    assert.deepEqual(err.tokens, ZERO_TOKENS);
    assert.equal(err.cost, 0);
    assert.deepEqual(err.tools, []);
    assert.equal(err.outputTps, 0);

    const ok = d.records[1];
    assert.equal(ok.id, 'msg_c1100_root2');
    assert.equal(ok.model, 'model-c');
    assert.equal(ok.variant, 'default');
    assert.equal(ok.provider, 'prov2');
    assert.equal(ok.total, 10820);
    assert.equal(ok.cost, 0.125);
    assert.equal(ok.finish, 'stop');
    assert.equal(ok.hasError, false);
    assert.equal(ok.errorType, null);
    assert.deepEqual(ok.tools, [
      { name: 'execute', status: 'completed', category: 'code' },
      { name: 'webfetch', status: 'completed', category: 'web' },
      { name: 'question', status: 'completed', category: 'other' },
    ]);
    relApprox(ok.outputTps, (400 + 300) / (4350 / 1000));

    assert.equal(analytics.getSessionDetail(db, { id: 'ses_missing', now: NOW }), null);
    assert.equal(analytics.getSessionDetail(db, { id: '', now: NOW }), null);
    assert.equal(analytics.getSessionDetail(db, { now: NOW }), null);
  });
});

describe('models', () => {
  test('getModels(all) returns model totals, variants, token mix, finishes, daily split and attribution', () => {
    const res = analytics.getModels(db, { range: 'all', now: NOW });
    const { A: dayA, B: dayB, C: dayC } = dayKeys();
    assert.equal(res.range, 'all');
    assert.equal(res.now, NOW);
    assert.deepEqual(res.models.map((m) => m.id), ['model-a', 'model-c', 'model-b']);
    assert.deepEqual(res.models.map((m) => m.total), [37420, 10820, 2025]);
    assert.deepEqual(res.models.map((m) => m.records), [7, 1, 1]);
    assert.deepEqual(res.models.map((m) => m.sessions), [3, 1, 1]);
    assert.deepEqual(res.models.map((m) => m.provider), ['prov', 'prov2', 'prov']);
    assert.equal(res.models.reduce((s, m) => s + m.total, 0), 50265);
    for (const m of res.models) {
      assert.equal(m.share, m.total / 50265);
      for (const f of ['id', 'provider', 'tokens', 'total', 'share', 'records', 'sessions', 'cost', 'avgDurationMs', 'avgTtftMs', 'outputTps', 'cacheHitRate', 'firstAt', 'lastAt', 'variants']) {
        assert.ok(f in m, `model.${f} missing`);
      }
    }
    const byId = new Map(res.models.map((m) => [m.id, m]));

    const a = byId.get('model-a');
    assert.deepEqual(a.tokens, { input: 6000, output: 1350, reasoning: 750, cacheRead: 29000, cacheWrite: 320, total: 37420 });
    assert.equal(a.cacheHitRate, 29000 / 37420);
    absApprox(a.cost, 0.171875);
    relApprox(a.avgDurationMs, 31200 / 7);
    relApprox(a.avgTtftMs, 3100 / 7);
    relApprox(a.outputTps, 2100 / 31.2);
    assert.equal(a.firstAt, localMs(2026, 11, 2, 10, 0));
    assert.equal(a.lastAt, localMs(2026, 11, 4, 23, 10));
    assert.deepEqual(a.variants, [
      { variant: 'default', total: 29640, records: 6, share: 29640 / 37420 },
      { variant: 'max', total: 7780, records: 1, share: 7780 / 37420 },
    ]);

    const c = byId.get('model-c');
    assert.deepEqual(c.tokens, { input: 2000, output: 400, reasoning: 300, cacheRead: 8000, cacheWrite: 120, total: 10820 });
    assert.equal(c.cacheHitRate, 8000 / 10820);
    absApprox(c.cost, 0.125);
    assert.equal(c.avgDurationMs, 4350);
    assert.equal(c.avgTtftMs, 350);
    relApprox(c.outputTps, 700 / 4.35);
    assert.equal(c.firstAt, localMs(2026, 11, 5, 11, 0));
    assert.equal(c.lastAt, localMs(2026, 11, 5, 11, 0));
    assert.deepEqual(c.variants, [{ variant: 'default', total: 10820, records: 1, share: 1 }]);

    const b = byId.get('model-b');
    assert.deepEqual(b.tokens, { input: 600, output: 150, reasoning: 50, cacheRead: 1200, cacheWrite: 25, total: 2025 });
    assert.equal(b.cacheHitRate, 1200 / 2025);
    absApprox(b.cost, 0.0078125);
    assert.equal(b.avgDurationMs, 5300);
    assert.equal(b.avgTtftMs, 300);
    relApprox(b.outputTps, 200 / 5.3);
    assert.equal(b.firstAt, localMs(2026, 11, 2, 16, 10));
    assert.equal(b.lastAt, localMs(2026, 11, 2, 16, 10));
    assert.deepEqual(b.variants, [{ variant: 'max', total: 2025, records: 1, share: 1 }]);

    assert.deepEqual(res.tokenMix, { input: 8600, output: 1900, reasoning: 1100, cacheRead: 38200, cacheWrite: 465 });
    assert.equal(Object.keys(res.tokenMix).length, 5);
    assert.equal('total' in res.tokenMix, false);

    assert.deepEqual(res.finishReasons, [
      { finish: 'tool-calls', count: 4, total: 25400, errors: 0 },
      { finish: 'stop', count: 3, total: 20625, errors: 0 },
      { finish: 'error', count: 1, total: 0, errors: 1 },
      { finish: 'length', count: 1, total: 4240, errors: 0 },
    ]);
    assert.deepEqual(res.dailyByModel, [
      { date: dayA, total: 27425, byModel: { 'model-a': 25400, 'model-b': 2025 } },
      { date: GAP_DAY, total: 0, byModel: {} },
      { date: dayB, total: 12020, byModel: { 'model-a': 12020 } },
      { date: dayC, total: 10820, byModel: { 'model-c': 10820 } },
    ]);
    assert.equal(res.dailyByModel.reduce((s, d) => s + d.total, 0), 50265);

    assert.deepEqual(res.byAgent.map((x) => [x.agent, x.total, x.records, x.errors, x.sessions]), [
      ['build', 33180, 5, 0, 1],
      ['general', 10820, 2, 1, 1],
      ['explore', 6265, 2, 0, 1],
    ]);
    const agentKeys = ['agent', 'avgDurationMs', 'avgTtftMs', 'errors', 'outputTps', 'records', 'sessions', 'share', 'tokens', 'total'];
    for (const x of res.byAgent) {
      assert.deepEqual(Object.keys(x).sort(), [...agentKeys].sort());
      assert.equal(x.share, x.total / 50265);
    }
    const build = res.byAgent[0];
    assert.deepEqual(build.tokens, { input: 5200, output: 1100, reasoning: 600, cacheRead: 26000, cacheWrite: 280, total: 33180 });
    assert.equal(build.avgDurationMs, 4450);
    assert.equal(build.avgTtftMs, 430);
    relApprox(build.outputTps, 1700 / 22.25);

    const byVariantKeys = ['id', 'variant', 'total', 'records', 'share'];
    for (const v of res.byVariant) assert.deepEqual(Object.keys(v).sort(), [...byVariantKeys].sort());
    assert.deepEqual(res.byVariant, [
      { id: 'model-a', variant: 'default', total: 29640, records: 6, share: 29640 / 50265 },
      { id: 'model-c', variant: 'default', total: 10820, records: 1, share: 10820 / 50265 },
      { id: 'model-a', variant: 'max', total: 7780, records: 1, share: 7780 / 50265 },
      { id: 'model-b', variant: 'max', total: 2025, records: 1, share: 2025 / 50265 },
    ]);
    assert.deepEqual(res.totals.tokens, EXPECTED_TOKENS);
    assert.equal(res.totals.total, 50265);
    assert.equal(res.totals.records, 9);
    assert.equal(res.totals.errors, 1);
    absApprox(res.totals.cost, fx.summary.cost);
  });

  test('getModels(today) narrows to day C model-c', () => {
    const { C: dayC } = dayKeys();
    const res = analytics.getModels(db, { range: 'today', now: NOW });
    assert.equal(res.range, 'today');
    assert.equal(res.models.length, 1);
    assert.equal(res.models[0].id, 'model-c');
    assert.equal(res.models[0].total, 10820);
    assert.equal(res.models[0].share, 1);
    assert.deepEqual(res.totals.tokens, { input: 2000, output: 400, reasoning: 300, cacheRead: 8000, cacheWrite: 120, total: 10820 });
    assert.equal(res.totals.total, 10820);
    assert.equal(res.totals.records, 1);
    assert.equal(res.totals.errors, 0);
    assert.deepEqual(res.dailyByModel, [{ date: dayC, total: 10820, byModel: { 'model-c': 10820 } }]);
    assert.deepEqual(res.tokenMix, { input: 2000, output: 400, reasoning: 300, cacheRead: 8000, cacheWrite: 120 });
    assert.deepEqual(res.finishReasons, [{ finish: 'stop', count: 1, total: 10820, errors: 0 }]);
    assert.deepEqual(res.byAgent.map((x) => [x.agent, x.total, x.records, x.errors]), [['general', 10820, 1, 0]]);
    assert.deepEqual(res.byVariant, [{ id: 'model-c', variant: 'default', total: 10820, records: 1, share: 1 }]);
  });
});

describe('tools', () => {
  test('getTools(all) returns tool, category, agent, superagent, skill, mcp and daily breakdowns', () => {
    const res = analytics.getTools(db, { range: 'all', now: NOW });
    const { A: dayA, B: dayB, C: dayC } = dayKeys();
    assert.equal(res.range, 'all');
    assert.equal(res.now, NOW);
    assert.deepEqual(res.totals, {
      toolCalls: 17, records: 9, recordsWithTools: 7, avgToolsPerRecord: 17 / 9, errors: 1,
    });

    assert.equal(res.tools.length, 11);
    assert.deepEqual(res.tools.map((t) => t.name), [
      'read', 'shell', 'edit', 'execute', 'glob', 'grep', 'question', 'second-brain_search', 'skill', 'subagent', 'webfetch',
    ]);
    const toolKeys = ['name', 'category', 'calls', 'errors', 'running', 'records', 'tokens', 'shareCalls', 'shareTokens', 'sessions'];
    for (const t of res.tools) {
      assert.deepEqual(Object.keys(t).sort(), [...toolKeys].sort(), `tool keys ${t.name}`);
      assert.equal(t.errors, 0, `${t.name} errors`);
      assert.equal(t.shareCalls, t.calls / 17);
      assert.equal(t.shareTokens, t.tokens / 50265);
    }
    const byName = new Map(res.tools.map((t) => [t.name, t]));
    for (const name of ['read', 'shell']) {
      const t = byName.get(name);
      assert.equal(t.calls, 4);
      assert.equal(t.records, 4);
      assert.equal(t.tokens, 25400);
      assert.equal(t.sessions, 1);
      assert.equal(t.category, name === 'read' ? 'files' : 'shell');
      assert.equal(t.running, 0);
    }
    const subagent = byName.get('subagent');
    assert.equal(subagent.category, 'agents');
    assert.equal(subagent.calls, 1);
    assert.equal(subagent.running, 1);
    assert.equal(subagent.records, 1);
    assert.equal(subagent.tokens, 2025);
    assert.equal(subagent.sessions, 1);
    assert.deepEqual([byName.get('skill').category, byName.get('skill').tokens, byName.get('skill').records], ['skills', 2025, 1]);
    assert.deepEqual([byName.get('second-brain_search').category, byName.get('second-brain_search').tokens, byName.get('second-brain_search').records], ['mcp', 2025, 1]);
    for (const name of ['edit', 'glob', 'grep']) {
      const t = byName.get(name);
      assert.deepEqual([t.category, t.calls, t.tokens, t.records], ['files', 1, 4240, 1]);
    }
    for (const [name, cat] of [['execute', 'code'], ['webfetch', 'web'], ['question', 'other']]) {
      const t = byName.get(name);
      assert.deepEqual([t.category, t.calls, t.tokens, t.records], [cat, 1, 10820, 1]);
    }
    assert.equal(res.tools.reduce((s, t) => s + t.calls, 0), 17);
    relApprox(res.tools.reduce((s, t) => s + t.shareCalls, 0), 1);

    assert.deepEqual(res.categories.map((c) => [c.category, c.calls, c.share]), [
      ['files', 7, 7 / 17], ['shell', 4, 4 / 17], ['agents', 1, 1 / 17], ['code', 1, 1 / 17],
      ['mcp', 1, 1 / 17], ['other', 1, 1 / 17], ['skills', 1, 1 / 17], ['web', 1, 1 / 17],
    ]);

    assert.deepEqual(res.agents.map((x) => [x.agent, x.total, x.records, x.errors, x.sessions]), [
      ['build', 33180, 5, 0, 1],
      ['general', 10820, 2, 1, 1],
      ['explore', 6265, 2, 0, 1],
    ]);
    const agentKeys = ['agent', 'tokens', 'total', 'records', 'share', 'avgDurationMs', 'avgTtftMs', 'outputTps', 'errors', 'toolsPerRecord', 'sessions'];
    for (const x of res.agents) {
      assert.deepEqual(Object.keys(x).sort(), [...agentKeys].sort());
      assert.equal(x.share, x.total / 50265);
    }
    const ag = new Map(res.agents.map((x) => [x.agent, x]));
    const build = ag.get('build');
    assert.deepEqual(build.tokens, { input: 5200, output: 1100, reasoning: 600, cacheRead: 26000, cacheWrite: 280, total: 33180 });
    assert.equal(build.toolsPerRecord, 8 / 5);
    assert.equal(build.avgDurationMs, 4450);
    assert.equal(build.avgTtftMs, 430);
    relApprox(build.outputTps, 1700 / 22.25);
    const general = ag.get('general');
    assert.deepEqual(general.tokens, { input: 2000, output: 400, reasoning: 300, cacheRead: 8000, cacheWrite: 120, total: 10820 });
    assert.equal(general.toolsPerRecord, 3 / 2);
    assert.equal(general.avgDurationMs, 2800);
    assert.equal(general.avgTtftMs, 300);
    relApprox(general.outputTps, 700 / 5.6);
    const explore = ag.get('explore');
    assert.equal(explore.toolsPerRecord, 3);
    assert.equal(explore.avgDurationMs, 6500);
    assert.equal(explore.avgTtftMs, 500);
    relApprox(explore.outputTps, 600 / 13);

    assert.equal(res.superagents.length, 2);
    const superKeys = ['key', 'total', 'records', 'share', 'avgDurationMs', 'outputTps', 'sessions', 'toolsPerRecord'];
    for (const s of res.superagents) {
      assert.deepEqual(Object.keys(s).sort(), [...superKeys].sort());
      assert.equal('tokens' in s, false, 'superagent rows have no tokens field');
    }
    assert.deepEqual(res.superagents.map((s) => [s.key, s.total, s.records, s.share, s.sessions, s.toolsPerRecord]), [
      ['main', 44000, 7, 44000 / 50265, 2, 11 / 7],
      ['subagent', 6265, 2, 6265 / 50265, 1, 3],
    ]);
    relApprox(res.superagents[0].avgDurationMs, 27850 / 7);
    relApprox(res.superagents[0].outputTps, 2400 / 27.85);
    relApprox(res.superagents[1].avgDurationMs, 6500);
    relApprox(res.superagents[1].outputTps, 600 / 13);

    assert.deepEqual(res.skills, [{ name: 'impeccable', calls: 1, tokens: 2025, records: 1 }]);
    assert.deepEqual(res.mcp, [{ name: 'second-brain_search', calls: 1, tokens: 2025, records: 1 }]);
    assert.deepEqual(res.dailyCalls, [
      { date: dayA, calls: 11, errors: 0 },
      { date: GAP_DAY, calls: 0, errors: 0 },
      { date: dayB, calls: 3, errors: 0 },
      { date: dayC, calls: 3, errors: 0 },
    ]);
  });

  test('getTools(today) narrows to day C tools, categories, agents and superagents', () => {
    const { C: dayC } = dayKeys();
    const res = analytics.getTools(db, { range: 'today', now: NOW });
    assert.equal(res.range, 'today');
    assert.deepEqual(res.totals, {
      toolCalls: 3, records: 1, recordsWithTools: 1, avgToolsPerRecord: 3, errors: 0,
    });
    assert.deepEqual(res.tools.map((t) => t.name), ['execute', 'question', 'webfetch']);
    for (const t of res.tools) {
      assert.equal(t.calls, 1);
      assert.equal(t.records, 1);
      assert.equal(t.tokens, 10820);
      assert.equal(t.sessions, 1);
      assert.equal(t.errors, 0);
      assert.equal(t.running, 0);
      assert.equal(t.shareCalls, 1 / 3);
      assert.equal(t.shareTokens, 1);
    }
    assert.deepEqual(res.tools.map((t) => [t.name, t.category]), [
      ['execute', 'code'], ['question', 'other'], ['webfetch', 'web'],
    ]);
    assert.deepEqual(res.categories, [
      { category: 'code', calls: 1, share: 1 / 3 },
      { category: 'other', calls: 1, share: 1 / 3 },
      { category: 'web', calls: 1, share: 1 / 3 },
    ]);
    assert.equal(res.agents.length, 1);
    assert.equal(res.agents[0].agent, 'general');
    assert.equal(res.agents[0].total, 10820);
    assert.equal(res.agents[0].records, 1);
    assert.equal(res.agents[0].share, 1);
    assert.equal(res.agents[0].toolsPerRecord, 3);
    assert.equal(res.superagents.length, 1);
    assert.equal(res.superagents[0].key, 'main');
    assert.equal(res.superagents[0].total, 10820);
    assert.equal(res.superagents[0].records, 1);
    assert.equal(res.superagents[0].sessions, 1);
    assert.equal(res.superagents[0].toolsPerRecord, 3);
    assert.deepEqual(res.skills, []);
    assert.deepEqual(res.mcp, []);
    assert.deepEqual(res.dailyCalls, [{ date: dayC, calls: 3, errors: 0 }]);
  });
});

describe('records', () => {
  test('getRecords default returns all 9 rows, totals, record shape and whole-ledger facets', () => {
    const res = analytics.getRecords(db, { now: NOW, query: {} });
    assert.equal(res.now, NOW);
    assert.equal(res.page, 1);
    assert.equal(res.pageSize, 50);
    assert.equal(res.total, 9);
    assert.equal(res.totalPages, 1);
    assert.deepEqual(res.records.map((r) => r.id), [
      'msg_c1100_root2', 'msg_b2310_root1', 'msg_b0930_child1', 'msg_a1700_root2_err', 'msg_a1610_child1',
      'msg_a1500_root1', 'msg_a1459_root1', 'msg_a1005_root1', 'msg_a1000_root1',
    ]);
    for (const r of res.records) {
      assert.deepEqual(Object.keys(r).sort(), [...RECORD_KEYS].sort(), `record keys ${r.id}`);
    }
    assert.deepEqual(res.filteredTotals.tokens, EXPECTED_TOKENS);
    assert.equal(res.filteredTotals.total, 50265);
    assert.equal(res.filteredTotals.records, 9);
    absApprox(res.filteredTotals.cost, fx.summary.cost);
    assert.equal(res.filteredTotals.errors, 1);
    relApprox(res.filteredTotals.avgDurationMs, 40850 / 9);

    const r0 = res.records[0];
    assert.equal(r0.id, 'msg_c1100_root2');
    assert.equal(r0.sessionId, 'ses_root2');
    assert.equal(r0.sessionTitle, 'Second root');
    assert.equal(r0.projectId, 'prj_work');
    assert.equal(r0.project, 'alpha');
    assert.equal(r0.path, fx.summary.projects.prj_work.path);
    assert.equal(r0.sessionAgent, 'general');
    assert.equal(r0.agent, 'general');
    assert.equal(r0.isSubagent, false);
    assert.equal(r0.model, 'model-c');
    assert.equal(r0.variant, 'default');
    assert.equal(r0.provider, 'prov2');
    assert.equal(r0.createdAt, localMs(2026, 11, 5, 11, 0));
    assert.equal(r0.completedAt, localMs(2026, 11, 5, 11, 0) + 4350);
    assert.equal(r0.durationMs, 4350);
    assert.equal(r0.ttftMs, 350);
    assert.deepEqual(r0.tokens, { input: 2000, output: 400, reasoning: 300, cacheRead: 8000, cacheWrite: 120, total: 10820 });
    assert.equal(r0.total, 10820);
    assert.equal(r0.cost, 0.125);
    assert.equal(r0.finish, 'stop');
    assert.equal(r0.hasError, false);
    assert.equal(r0.errorType, null);
    assert.deepEqual(r0.tools, [
      { name: 'execute', status: 'completed', category: 'code' },
      { name: 'webfetch', status: 'completed', category: 'web' },
      { name: 'question', status: 'completed', category: 'other' },
    ]);
    relApprox(r0.outputTps, (400 + 300) / (4350 / 1000));

    const child = res.records.find((r) => r.id === 'msg_a1610_child1');
    assert.equal(child.isSubagent, true);
    assert.deepEqual(child.tools[0], { name: 'skill', status: 'completed', category: 'skills', skill: 'impeccable' });

    assert.deepEqual(res.facets, {
      agents: [
        { value: 'build', count: 5 }, { value: 'explore', count: 2 }, { value: 'general', count: 2 },
      ],
      projects: [
        { value: 'prj_home', label: 'Home', count: 7 },
        { value: 'prj_work', label: 'alpha', count: 2 },
      ],
      models: [
        { value: 'model-a', count: 7 }, { value: 'model-b', count: 1 }, { value: 'model-c', count: 1 },
      ],
      finishes: [
        { value: 'tool-calls', count: 4 }, { value: 'stop', count: 3 },
        { value: 'error', count: 1 }, { value: 'length', count: 1 },
      ],
    });
  });

  test('getRecords filters by errors, q, agent, project, model, finish, session and date; facets stay global', () => {
    const baseFacets = analytics.getRecords(db, { now: NOW, query: {} }).facets;
    const { B: dayB } = dayKeys();

    const err = analytics.getRecords(db, { now: NOW, query: { errors: '1' } });
    assert.equal(err.total, 1);
    assert.equal(err.totalPages, 1);
    assert.equal(err.records.length, 1);
    const er = err.records[0];
    assert.equal(er.id, 'msg_a1700_root2_err');
    assert.equal(er.hasError, true);
    assert.equal(er.errorType, 'provider.free-limit');
    assert.equal(er.finish, 'error');
    assert.equal(er.total, 0);
    assert.deepEqual(er.tokens, ZERO_TOKENS);
    assert.deepEqual(er.tools, []);
    assert.equal(er.cost, 0);
    assert.equal(er.durationMs, 1250);
    assert.equal(er.outputTps, 0);
    assert.equal(er.createdAt, localMs(2026, 11, 2, 17, 0));
    assert.equal(er.completedAt, localMs(2026, 11, 2, 17, 0) + 1250);
    assert.equal(er.ttftMs, 250);
    assert.equal(er.agent, 'general');
    assert.equal(er.model, 'model-a');
    assert.equal(er.variant, 'default');
    assert.equal(er.provider, 'prov');
    assert.deepEqual(err.filteredTotals, {
      tokens: ZERO_TOKENS, total: 0, records: 1, cost: 0, errors: 1, avgDurationMs: 1250,
    });
    assert.deepEqual(err.facets, baseFacets);
    assert.deepEqual(analytics.getRecords(db, { now: NOW, query: { errors: true } }).records.map((r) => r.id), ['msg_a1700_root2_err']);

    const qShell = analytics.getRecords(db, { now: NOW, query: { q: 'shell' } });
    assert.equal(qShell.total, 4);
    assert.equal(qShell.filteredTotals.total, 25400);
    const qAgent = analytics.getRecords(db, { now: NOW, query: { agent: 'explore' } });
    assert.equal(qAgent.total, 2);
    const qProject = analytics.getRecords(db, { now: NOW, query: { project: 'prj_work' } });
    assert.equal(qProject.total, 2);
    assert.equal(analytics.getRecords(db, { now: NOW, query: { model: 'model-c' } }).total, 1);
    assert.equal(analytics.getRecords(db, { now: NOW, query: { finish: 'stop' } }).total, 3);
    assert.equal(analytics.getRecords(db, { now: NOW, query: { session: 'ses_root1' } }).total, 5);

    const day = analytics.getRecords(db, { now: NOW, query: { date: dayB } });
    assert.equal(day.total, 2);
    assert.equal(day.filteredTotals.total, 12020);
    assert.equal(day.filteredTotals.avgDurationMs, 6950);
    assert.deepEqual(day.records.map((r) => r.id), ['msg_b2310_root1', 'msg_b0930_child1']);

    const gap = analytics.getRecords(db, { now: NOW, query: { date: GAP_DAY } });
    assert.equal(gap.total, 0);
    assert.equal(gap.totalPages, 1);
    assert.deepEqual(gap.records, []);
    assert.deepEqual(gap.filteredTotals, {
      tokens: ZERO_TOKENS, total: 0, records: 0, cost: 0, errors: 0, avgDurationMs: null,
    });
    assert.deepEqual(gap.facets, baseFacets);
  });

  test('getRecords sorts and clamps pagination', () => {
    const byTokens = analytics.getRecords(db, { now: NOW, query: { sort: 'tokens', dir: 'desc' } });
    assert.equal(byTokens.records[0].id, 'msg_c1100_root2');
    assert.deepEqual(byTokens.records.map((r) => r.total), [10820, 7780, 6350, 6350, 6350, 6350, 4240, 2025, 0]);
    assert.deepEqual(byTokens.records.filter((r) => r.total === 6350).map((r) => r.id), [
      'msg_a1500_root1', 'msg_a1459_root1', 'msg_a1005_root1', 'msg_a1000_root1',
    ]);
    const byDurAsc = analytics.getRecords(db, { now: NOW, query: { sort: 'duration', dir: 'asc' } });
    assert.equal(byDurAsc.records[0].id, 'msg_a1700_root2_err');
    assert.equal(byDurAsc.records[byDurAsc.records.length - 1].id, 'msg_b0930_child1');

    const p2 = analytics.getRecords(db, { now: NOW, query: { pageSize: '4', page: '2' } });
    assert.equal(p2.page, 2);
    assert.equal(p2.pageSize, 4);
    assert.equal(p2.total, 9);
    assert.equal(p2.totalPages, 3);
    assert.equal(p2.records.length, 4);
    assert.deepEqual(p2.records.map((r) => r.id), [
      'msg_a1610_child1', 'msg_a1500_root1', 'msg_a1459_root1', 'msg_a1005_root1',
    ]);

    const bigSize = analytics.getRecords(db, { now: NOW, query: { pageSize: '999' } });
    assert.equal(bigSize.pageSize, 200);
    assert.equal(bigSize.page, 1);
    assert.equal(bigSize.totalPages, 1);
    assert.equal(bigSize.records.length, 9);
    const bigPage = analytics.getRecords(db, { now: NOW, query: { page: '999' } });
    assert.equal(bigPage.page, 1);
    assert.equal(bigPage.totalPages, 1);
    assert.equal(bigPage.records.length, 9);
    const lastPage = analytics.getRecords(db, { now: NOW, query: { page: '999', pageSize: '4' } });
    assert.equal(lastPage.page, 3);
    assert.equal(lastPage.totalPages, 3);
    assert.equal(lastPage.records.length, 1);
    assert.equal(lastPage.records[0].id, 'msg_a1000_root1');
    const zeroPage = analytics.getRecords(db, { now: NOW, query: { page: '0', pageSize: '4' } });
    assert.equal(zeroPage.page, 1);
    assert.equal(zeroPage.records.length, 4);
    const zeroSize = analytics.getRecords(db, { now: NOW, query: { pageSize: '0' } });
    assert.equal(zeroSize.pageSize, 1);
    assert.equal(zeroSize.totalPages, 9);
    assert.equal(zeroSize.records.length, 1);
    assert.equal(zeroSize.records[0].id, 'msg_c1100_root2');
  });

  test('getRecords on empty ledger returns empty page with zero totals and empty facets', () => {
    const res = analytics.getRecords(emptyDb, { now: NOW, query: {} });
    assert.equal(res.now, NOW);
    assert.equal(res.page, 1);
    assert.equal(res.pageSize, 50);
    assert.equal(res.total, 0);
    assert.equal(res.totalPages, 1);
    assert.deepEqual(res.records, []);
    assert.deepEqual(res.filteredTotals, {
      tokens: ZERO_TOKENS, total: 0, records: 0, cost: 0, errors: 0, avgDurationMs: null,
    });
    assert.deepEqual(res.facets, { agents: [], projects: [], models: [], finishes: [] });
  });
});

describe('export', () => {
  const RECORDS_HEADER = 'id,session_id,session_title,project,path,agent,session_agent,is_subagent,model,variant,provider,created_at,completed_at,duration_ms,ttft_ms,tokens_input,tokens_output,tokens_reasoning,tokens_cache_read,tokens_cache_write,tokens_total,cost,finish,has_error,error_type,tool_count,tools,output_tps';
  const DAILY_HEADER = 'date,tokens_input,tokens_output,tokens_reasoning,tokens_cache_read,tokens_cache_write,tokens_total,records,sessions,prompts,cost,errors,tool_calls';
  const SESSIONS_HEADER = 'id,title,project,path,parent_id,is_subagent,agent,models,records,prompts,tokens_input,tokens_output,tokens_reasoning,tokens_cache_read,tokens_cache_write,tokens_total,cost,errors,tool_calls,started_at,ended_at,duration_ms,created_at,updated_at,archived';
  const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

  test('records CSV export: CRLF, exact header, 9 rows, tool JSON, filtering and zero-match', () => {
    const res = analytics.getExport(db, { now: NOW, type: 'records', format: 'csv', query: {} });
    assert.equal(res.contentType, 'text/csv; charset=utf-8');
    assert.equal(res.filename, 'larpcode-usage-records-2026-11-05.csv');
    const lines = csvLogicalLines(res.body);
    assert.equal(lines.length, 10);
    const { header, rows } = csvToObjects(res.body);
    assert.deepEqual(header, RECORDS_HEADER.split(','));
    assert.equal(header.length, 28);
    assert.equal(rows.length, 9);
    for (const row of rows) {
      assert.equal(Object.keys(row).length, 28);
      assert.ok(ISO_RE.test(row.created_at), `created_at ISO for ${row.id}`);
      assert.ok(ISO_RE.test(row.completed_at), `completed_at ISO for ${row.id}`);
      const parsedTools = JSON.parse(row.tools);
      assert.ok(Array.isArray(parsedTools), `tools JSON array for ${row.id}`);
      assert.equal(Number(row.tool_count), parsedTools.length);
    }
    assert.equal(rows[0].id, 'msg_c1100_root2');
    assert.equal(rows[0].session_id, 'ses_root2');
    assert.equal(rows[0].session_title, 'Second root');
    assert.equal(rows[0].project, 'alpha');
    assert.equal(rows[0].agent, 'general');
    assert.equal(rows[0].session_agent, 'general');
    assert.equal(rows[0].is_subagent, '0');
    assert.equal(rows[0].has_error, '0');
    assert.equal(rows[0].error_type, '');
    assert.equal(rows[0].tokens_total, '10820');
    assert.equal(rows[0].finish, 'stop');
    const r0Tools = JSON.parse(rows[0].tools);
    assert.deepEqual(r0Tools.map((t) => t.name), ['execute', 'webfetch', 'question']);
    assert.equal(rows.reduce((s, r) => s + Number(r.tokens_total), 0), 50265);
    const child = rows.find((r) => r.id === 'msg_a1610_child1');
    assert.equal(child.is_subagent, '1');
    assert.equal(child.has_error, '0');
    const childTools = JSON.parse(child.tools);
    assert.equal(childTools.length, 3);
    assert.deepEqual(childTools[0], { name: 'skill', status: 'completed', category: 'skills', skill: 'impeccable' });

    const err = analytics.getExport(db, { now: NOW, type: 'records', format: 'csv', query: { errors: '1' } });
    assert.equal(csvLogicalLines(err.body).length, 2);
    const errRows = csvToObjects(err.body).rows;
    assert.equal(errRows.length, 1);
    assert.equal(errRows[0].id, 'msg_a1700_root2_err');
    assert.equal(errRows[0].has_error, '1');
    assert.equal(errRows[0].error_type, 'provider.free-limit');
    assert.equal(errRows[0].finish, 'error');
    assert.equal(errRows[0].tokens_total, '0');
    assert.deepEqual(JSON.parse(errRows[0].tools), []);

    const empty = analytics.getExport(db, { now: NOW, type: 'records', format: 'csv', query: { agent: 'nobody' } });
    assert.equal(empty.body, RECORDS_HEADER + '\r\n');
    assert.equal(csvLogicalLines(empty.body).length, 1);
  });

  test('records JSON export: metadata, ISO timestamps, filters shape and row order', () => {
    const res = analytics.getExport(db, { now: NOW, type: 'records', format: 'json', query: {} });
    assert.equal(res.contentType, 'application/json; charset=utf-8');
    assert.equal(res.filename, 'larpcode-usage-records-2026-11-05.json');
    const j = JSON.parse(res.body);
    assert.deepEqual(Object.keys(j).sort(), ['count', 'exportedAt', 'filters', 'range', 'rows', 'type']);
    assert.equal(j.exportedAt, NOW);
    assert.equal(j.type, 'records');
    assert.equal(j.range, 'all');
    assert.equal(j.count, 9);
    assert.equal(j.rows.length, 9);
    assert.deepEqual(j.filters, {
      range: 'all', date: null, q: '', agent: '', project: '', model: '', finish: '', errors: false, session: '',
    });
    assert.deepEqual(Object.keys(j.filters).sort(), ['agent', 'date', 'errors', 'finish', 'model', 'project', 'q', 'range', 'session']);
    assert.equal(j.rows[0].id, 'msg_c1100_root2');
    assert.ok(ISO_RE.test(j.rows[0].createdAt));
    assert.ok(ISO_RE.test(j.rows[0].completedAt));
    assert.equal(typeof j.rows[0].createdAt, 'string');
    assert.equal(typeof j.rows[0].completedAt, 'string');
    assert.equal(j.rows[0].sessionId, 'ses_root2');
    assert.equal(j.rows[0].projectId, 'prj_work');
    assert.equal(j.rows[0].project, 'alpha');
    assert.deepEqual(j.rows[0].tokens, { input: 2000, output: 400, reasoning: 300, cacheRead: 8000, cacheWrite: 120, total: 10820 });
    assert.equal(j.rows[0].total, 10820);
    assert.equal(j.rows[0].cost, 0.125);
    assert.equal(j.rows[0].toolCount, 3);
    assert.ok(Array.isArray(j.rows[0].tools));
    assert.equal(j.rows.reduce((s, r) => s + r.total, 0), 50265);
    const child = j.rows.find((r) => r.id === 'msg_a1610_child1');
    assert.equal(child.projectId, 'prj_home');
    assert.equal(child.agent, 'explore');
    assert.equal(child.tools[0].skill, 'impeccable');

    const err = analytics.getExport(db, { now: NOW, type: 'records', format: 'json', query: { errors: '1' } });
    const ej = JSON.parse(err.body);
    assert.equal(ej.count, 1);
    assert.equal(ej.filters.errors, true);
    assert.equal(ej.rows[0].id, 'msg_a1700_root2_err');
    assert.equal(ej.rows[0].hasError, true);
    assert.equal(ej.rows[0].errorType, 'provider.free-limit');
    assert.equal(ej.rows[0].completedAt, new Date(localMs(2026, 11, 2, 17, 0) + 1250).toISOString());
  });

  test('daily CSV and JSON exports cover contiguous days including the zero-activity gap', () => {
    const { A: dayA, B: dayB, C: dayC } = dayKeys();
    const csv = analytics.getExport(db, { now: NOW, type: 'daily', format: 'csv' });
    assert.equal(csv.filename, 'larpcode-usage-daily-2026-11-05.csv');
    assert.equal(csv.contentType, 'text/csv; charset=utf-8');
    const lines = csvLogicalLines(csv.body);
    assert.equal(lines.length, 5);
    const { header, rows } = csvToObjects(csv.body);
    assert.deepEqual(header, DAILY_HEADER.split(','));
    assert.deepEqual(rows.map((r) => r.date), [dayA, GAP_DAY, dayB, dayC]);
    assert.deepEqual(rows.map((r) => Number(r.tokens_total)), [27425, 0, 12020, 10820]);
    assert.deepEqual(rows.map((r) => Number(r.records)), [6, 0, 2, 1]);
    assert.deepEqual(rows.map((r) => Number(r.sessions)), [3, 0, 2, 1]);
    assert.deepEqual(rows.map((r) => Number(r.prompts)), [3, 0, 0, 1]);
    assert.deepEqual(rows.map((r) => Number(r.errors)), [1, 0, 0, 0]);
    assert.deepEqual(rows.map((r) => Number(r.tool_calls)), [11, 0, 3, 3]);
    assert.equal(rows.reduce((s, r) => s + Number(r.tokens_total), 0), 50265);
    absApprox(Number(rows[0].cost), 0.1015625);

    const json = analytics.getExport(db, { now: NOW, type: 'daily', format: 'json' });
    assert.equal(json.filename, 'larpcode-usage-daily-2026-11-05.json');
    assert.equal(json.contentType, 'application/json; charset=utf-8');
    const j = JSON.parse(json.body);
    assert.equal(j.exportedAt, NOW);
    assert.equal(j.type, 'daily');
    assert.equal(j.range, 'all');
    assert.deepEqual(j.filters, {});
    assert.equal(j.count, 4);
    assert.equal(j.rows.length, 4);
    assert.deepEqual(j.rows.map((r) => r.date), [dayA, GAP_DAY, dayB, dayC]);
    assert.deepEqual(j.rows[0].tokens, { input: 4600, output: 950, reasoning: 450, cacheRead: 21200, cacheWrite: 225, total: 27425 });
    assert.equal(j.rows[0].total, 27425);
    assert.equal(j.rows[0].records, 6);
    assert.equal(j.rows[0].sessions, 3);
    assert.equal(j.rows[0].prompts, 3);
    assert.equal(j.rows[0].errors, 1);
    assert.equal(j.rows[0].toolCalls, 11);
    absApprox(j.rows[0].cost, 0.1015625);
    assert.deepEqual(j.rows[1].tokens, ZERO_TOKENS);
    assert.equal(j.rows[1].total, 0);
    assert.equal(j.rows[1].records, 0);
    assert.equal(j.rows[1].sessions, 0);
    assert.equal(j.rows[1].prompts, 0);
    assert.equal(j.rows[1].cost, 0);
    assert.equal(j.rows[1].errors, 0);
    assert.equal(j.rows[1].toolCalls, 0);
    assert.equal(j.rows.reduce((s, r) => s + r.tokens.total, 0), 50265);
  });

  test('sessions CSV and JSON exports: recent order, parent/model fields, JSON types', () => {
    const { A: dayA, B: dayB, C: dayC } = dayKeys();
    const csv = analytics.getExport(db, { now: NOW, type: 'sessions', format: 'csv' });
    assert.equal(csv.filename, 'larpcode-usage-sessions-2026-11-05.csv');
    assert.equal(csv.contentType, 'text/csv; charset=utf-8');
    const lines = csvLogicalLines(csv.body);
    assert.equal(lines.length, 5);
    const { header, rows } = csvToObjects(csv.body);
    assert.deepEqual(header, SESSIONS_HEADER.split(','));
    assert.deepEqual(rows.map((r) => r.id), ['ses_root2', 'ses_root1', 'ses_child1', 'ses_child2']);
    const byId = new Map(rows.map((r) => [r.id, r]));
    assert.equal(byId.get('ses_root2').parent_id, '');
    assert.equal(byId.get('ses_root2').is_subagent, '0');
    assert.equal(byId.get('ses_root2').models, 'model-c|model-a');
    assert.equal(byId.get('ses_root2').records, '2');
    assert.equal(byId.get('ses_root2').prompts, '1');
    assert.equal(byId.get('ses_root2').tokens_total, '10820');
    assert.equal(byId.get('ses_root2').errors, '1');
    assert.equal(byId.get('ses_root2').tool_calls, '3');
    assert.ok(ISO_RE.test(byId.get('ses_root2').started_at));
    assert.ok(ISO_RE.test(byId.get('ses_root2').ended_at));
    assert.equal(byId.get('ses_root1').parent_id, '');
    assert.equal(byId.get('ses_root1').is_subagent, '0');
    assert.equal(byId.get('ses_root1').models, 'model-a');
    assert.equal(byId.get('ses_root1').tokens_total, '33180');
    assert.equal(byId.get('ses_root1').records, '5');
    assert.equal(byId.get('ses_root1').prompts, '2');
    assert.equal(byId.get('ses_root1').errors, '0');
    assert.equal(byId.get('ses_root1').tool_calls, '8');
    assert.equal(byId.get('ses_root1').started_at, new Date(localMs(2026, 11, 2, 10, 0)).toISOString());
    assert.equal(byId.get('ses_root1').ended_at, new Date(localMs(2026, 11, 4, 23, 10)).toISOString());
    assert.equal(byId.get('ses_child1').parent_id, 'ses_root1');
    assert.equal(byId.get('ses_child1').is_subagent, '1');
    assert.equal(byId.get('ses_child1').models, 'model-a|model-b');
    assert.equal(byId.get('ses_child1').tokens_total, '6265');
    assert.equal(byId.get('ses_child1').tool_calls, '6');
    const child2 = byId.get('ses_child2');
    assert.equal(child2.parent_id, 'ses_root2');
    assert.equal(child2.is_subagent, '1');
    assert.equal(child2.agent, 'general');
    assert.equal(child2.models, '');
    assert.equal(child2.records, '0');
    assert.equal(child2.prompts, '0');
    assert.equal(child2.tokens_total, '0');
    assert.equal(child2.errors, '0');
    assert.equal(child2.tool_calls, '0');
    assert.equal(child2.started_at, '');
    assert.equal(child2.ended_at, '');
    assert.equal(child2.duration_ms, '');
    assert.ok(ISO_RE.test(child2.created_at));
    assert.ok(ISO_RE.test(child2.updated_at));
    assert.equal(child2.archived, '0');
    assert.equal(rows.reduce((s, r) => s + Number(r.tokens_total), 0), 50265);

    const json = analytics.getExport(db, { now: NOW, type: 'sessions', format: 'json' });
    assert.equal(json.filename, 'larpcode-usage-sessions-2026-11-05.json');
    assert.equal(json.contentType, 'application/json; charset=utf-8');
    const j = JSON.parse(json.body);
    assert.equal(j.exportedAt, NOW);
    assert.equal(j.type, 'sessions');
    assert.equal(j.range, 'all');
    assert.deepEqual(j.filters, { range: 'all' });
    assert.equal(j.count, 4);
    assert.equal(j.rows.length, 4);
    assert.deepEqual(j.rows.map((r) => r.id), ['ses_root2', 'ses_root1', 'ses_child1', 'ses_child2']);
    const sessionKeys = [
      'id', 'title', 'projectId', 'project', 'path', 'parentId', 'isSubagent', 'agent', 'model', 'models',
      'records', 'prompts', 'tokens', 'total', 'cost', 'errors', 'toolCalls', 'startedAt', 'endedAt',
      'durationMs', 'createdAt', 'updatedAt', 'archived',
    ];
    for (const r of j.rows) assert.deepEqual(Object.keys(r).sort(), [...sessionKeys].sort());
    const jRoot2 = j.rows[0];
    assert.equal(jRoot2.projectId, 'prj_work');
    assert.equal(jRoot2.parentId, null);
    assert.equal(jRoot2.isSubagent, false);
    assert.deepEqual(jRoot2.models, ['model-c', 'model-a']);
    assert.deepEqual(jRoot2.tokens, { input: 2000, output: 400, reasoning: 300, cacheRead: 8000, cacheWrite: 120, total: 10820 });
    assert.equal(jRoot2.total, 10820);
    assert.equal(jRoot2.cost, 0.125);
    assert.equal(jRoot2.errors, 1);
    assert.equal(jRoot2.toolCalls, 3);
    assert.equal(jRoot2.startedAt, new Date(localMs(2026, 11, 2, 17, 0)).toISOString());
    assert.equal(jRoot2.endedAt, new Date(localMs(2026, 11, 5, 11, 0)).toISOString());
    assert.equal(jRoot2.durationMs, localMs(2026, 11, 5, 11, 0) - localMs(2026, 11, 2, 17, 0));
    assert.ok(ISO_RE.test(jRoot2.createdAt));
    assert.ok(ISO_RE.test(jRoot2.updatedAt));
    const jRoot1 = j.rows[1];
    assert.equal(jRoot1.parentId, null);
    assert.equal(jRoot1.model, JSON.stringify({ id: 'model-a', providerID: 'prov', variant: 'default' }));
    assert.deepEqual(jRoot1.models, ['model-a']);
    assert.equal(jRoot1.durationMs, localMs(2026, 11, 4, 23, 10) - localMs(2026, 11, 2, 10, 0));
    const jChild1 = j.rows[2];
    assert.equal(jChild1.parentId, 'ses_root1');
    assert.equal(jChild1.isSubagent, true);
    assert.deepEqual(jChild1.models, ['model-a', 'model-b']);
    const jChild2 = j.rows[3];
    assert.equal(jChild2.parentId, 'ses_root2');
    assert.equal(jChild2.isSubagent, true);
    assert.equal(jChild2.model, null);
    assert.deepEqual(jChild2.models, []);
    assert.equal(jChild2.records, 0);
    assert.equal(jChild2.prompts, 0);
    assert.deepEqual(jChild2.tokens, ZERO_TOKENS);
    assert.equal(jChild2.total, 0);
    assert.equal(jChild2.cost, 0);
    assert.equal(jChild2.errors, 0);
    assert.equal(jChild2.toolCalls, 0);
    assert.equal(jChild2.startedAt, null);
    assert.equal(jChild2.endedAt, null);
    assert.equal(jChild2.durationMs, null);
    assert.equal(jChild2.createdAt, new Date(localMs(2026, 11, 2, 16, 30)).toISOString());
    assert.equal(jChild2.updatedAt, new Date(localMs(2026, 11, 2, 16, 30)).toISOString());
    assert.equal(jChild2.archived, false);
    assert.equal(j.rows.reduce((s, r) => s + r.tokens.total, 0), 50265);
  });

  test('export filenames/content types and query-supplied type/format', () => {
    const combos = [
      ['records', 'csv', 'text/csv; charset=utf-8'],
      ['records', 'json', 'application/json; charset=utf-8'],
      ['daily', 'csv', 'text/csv; charset=utf-8'],
      ['daily', 'json', 'application/json; charset=utf-8'],
      ['sessions', 'csv', 'text/csv; charset=utf-8'],
      ['sessions', 'json', 'application/json; charset=utf-8'],
    ];
    for (const [type, format, contentType] of combos) {
      const res = analytics.getExport(db, { now: NOW, type, format, query: {} });
      assert.equal(res.filename, `larpcode-usage-${type}-2026-11-05.${format}`);
      assert.match(res.filename, /^larpcode-usage-(records|daily|sessions)-\d{4}-\d{2}-\d{2}\.(csv|json)$/);
      assert.equal(res.contentType, contentType);
      assert.equal(typeof res.body, 'string');
      assert.ok(res.body.length > 0);
    }
    const def = analytics.getExport(db, { now: NOW });
    assert.equal(def.filename, 'larpcode-usage-records-2026-11-05.csv');
    assert.equal(def.contentType, 'text/csv; charset=utf-8');
    assert.ok(def.body.startsWith(RECORDS_HEADER + '\r\n'));

    const viaQuery = analytics.getExport(db, { now: NOW, query: { type: 'sessions', format: 'json', range: 'today' } });
    assert.equal(viaQuery.filename, 'larpcode-usage-sessions-2026-11-05.json');
    assert.equal(viaQuery.contentType, 'application/json; charset=utf-8');
    const qj = JSON.parse(viaQuery.body);
    assert.equal(qj.type, 'sessions');
    assert.equal(qj.range, 'today');
    assert.deepEqual(qj.filters, { range: 'today' });
    assert.equal(qj.count, 1);
    assert.equal(qj.rows[0].id, 'ses_root2');
    assert.equal(qj.rows[0].records, 1);
    assert.equal(qj.rows[0].prompts, 1);
    assert.equal(qj.rows[0].total, 10820);
  });

  test('analytics responses and all export bodies are canary-free', () => {
    const texts = [];
    const add = (label, value) => texts.push([label, typeof value === 'string' ? value : JSON.stringify(value)]);
    add('records', analytics.getRecords(db, { now: NOW, query: {} }));
    add('records-errors', analytics.getRecords(db, { now: NOW, query: { errors: '1' } }));
    add('overview', analytics.getOverview(db, { range: 'all', now: NOW, settings: SETTINGS }));
    add('usage', analytics.getUsage(db, { period: 'all', now: NOW, settings: SETTINGS }));
    add('activity', analytics.getActivity(db, { now: NOW }));
    add('sessions', analytics.getSessions(db, { range: 'all', now: NOW }));
    add('models', analytics.getModels(db, { range: 'all', now: NOW }));
    add('tools', analytics.getTools(db, { range: 'all', now: NOW }));
    for (const type of ['records', 'daily', 'sessions']) {
      for (const format of ['csv', 'json']) {
        const res = analytics.getExport(db, { now: NOW, type, format, query: {} });
        add(`export-${type}-${format}`, res.body);
      }
    }
    add('export-records-errors', analytics.getExport(db, { now: NOW, type: 'records', format: 'csv', query: { errors: '1' } }).body);
    for (const [label, text] of texts) {
      assert.equal(findCanary(text, fx.summary.canaries), null, `canary leaked in ${label}`);
    }
  });
});

describe('determinism', () => {
  test('repeated analytics calls return deep-equal results', () => {
    const calls = [
      () => analytics.getOverview(db, { range: 'all', now: NOW, settings: SETTINGS }),
      () => analytics.getUsage(db, { period: 'all', now: NOW, settings: SETTINGS }),
      () => analytics.getActivity(db, { now: NOW }),
      () => analytics.getActivityDay(db, { date: dayKeys().A, now: NOW }),
      () => analytics.getSessions(db, { range: 'all', now: NOW }),
      () => analytics.getSessionDetail(db, { id: 'ses_child1', now: NOW }),
      () => analytics.getModels(db, { range: 'all', now: NOW }),
      () => analytics.getTools(db, { range: 'all', now: NOW }),
      () => analytics.getRecords(db, { now: NOW, query: { sort: 'tokens', pageSize: '5' } }),
      () => analytics.getExport(db, { now: NOW, type: 'records', format: 'csv', query: {} }),
      () => analytics.getExport(db, { now: NOW, type: 'daily', format: 'json' }),
      () => analytics.getExport(db, { now: NOW, type: 'sessions', format: 'json' }),
    ];
    for (let i = 0; i < calls.length; i++) {
      assert.deepStrictEqual(calls[i](), calls[i](), `call ${i} deterministic`);
    }
  });
});

describe('empty ledger', () => {
  test('analytics endpoints handle an empty ledger without throwing', () => {
    const { C: dayC } = dayKeys();
    const ov = analytics.getOverview(emptyDb, { range: 'all', now: NOW, settings: SETTINGS });
    assert.equal(ov.range, 'all');
    assert.equal(ov.now, NOW);
    assert.equal(ov.totals.messages, 0);
    assert.deepEqual(ov.totals.tokens, ZERO_TOKENS);
    assert.equal(ov.totals.tokens.total, 0);
    assert.equal(ov.totals.prompts, 0);
    assert.equal(ov.totals.sessions, 0);
    assert.equal(ov.totals.rootSessions, 0);
    assert.equal(ov.totals.subagentSessions, 0);
    assert.equal(ov.totals.toolCalls, 0);
    assert.equal(ov.totals.errors, 0);
    assert.equal(ov.totals.cost, 0);
    assert.equal(ov.totals.activeDays, 0);
    assert.equal(ov.totals.errorRate, 0);
    assert.equal(ov.totals.cacheHitRate, 0);
    assert.equal(ov.totals.avgResponseMs, null);
    assert.equal(ov.totals.medianResponseMs, null);
    assert.equal(ov.totals.avgTtftMs, null);
    assert.equal(ov.totals.outputTps, null);
    assert.equal(ov.totals.peakHour, null);
    assert.equal(ov.totals.favoriteModel, null);
    assert.equal(ov.totals.longestSessionMs, null);
    assert.equal(ov.totals.mostActiveDay, null);
    assert.equal(ov.totals.currentStreak, 0);
    assert.equal(ov.totals.longestStreak, 0);
    assert.deepEqual(ov.series.daily, []);
    assert.equal(ov.series.hourly.length, 24);
    assert.equal(ov.series.weekdayHour.length, 168);
    assert.deepEqual(ov.activity.days, []);
    assert.equal(ov.activity.firstDate, null);
    assert.equal(ov.activity.lastDate, dayC);
    assert.equal(ov.activity.currentStreak, 0);
    assert.equal(ov.activity.longestStreak, 0);
    assert.equal(ov.activity.activeDays, 0);
    assert.equal(ov.activity.spanDays, 0);
    assert.equal(ov.activity.peakDay, null);
    assert.equal(ov.activity.busiestWeekday, null);
    assert.deepEqual(ov.attribution, { models: [], agents: [], superagents: [], projects: [] });
    assert.deepEqual(ov.insights, []);
    assert.equal(ov.windows.day.used, 0);
    assert.equal(ov.windows.week.used, 0);
    assert.equal(ov.windows.session.used, 0);

    const us = analytics.getUsage(emptyDb, { period: 'all', now: NOW, settings: SETTINGS });
    assert.equal(us.totalTokens, 0);
    assert.equal(us.recordedCost, 0);
    assert.deepEqual(us.windows, []);
    assert.deepEqual(us.weeks, []);
    assert.equal(us.attribution.categories.length, 4);
    assert.deepEqual(us.attribution.categories.map((c) => [c.key, c.tokens, c.records, c.share]), [
      ['subagent', 0, 0, 0], ['skill', 0, 0, 0], ['mcp', 0, 0, 0], ['other', 0, 0, 0],
    ]);
    assert.deepEqual(us.attribution.models, []);
    assert.deepEqual(us.attribution.agents, []);
    assert.deepEqual(us.attribution.projects, []);
    assert.deepEqual(us.attribution.topTools, []);
    assert.deepEqual(us.insights, []);

    const act = analytics.getActivity(emptyDb, { now: NOW });
    assert.deepEqual(act.daily, []);
    assert.deepEqual(act.hours, Array.from({ length: 24 }, (_, h) => ({ hour: h, total: 0, records: 0, prompts: 0 })));
    assert.deepEqual(act.weekdayHour, Array.from({ length: 168 }, (_, i) => ({ weekday: Math.floor(i / 24), hour: i % 24, total: 0, records: 0 })));
    assert.deepEqual(act.streaks, { current: 0, longest: 0, activeDays: 0, spanDays: 0, firstDate: null, lastDate: dayC });
    assert.deepEqual(act.peaks, { busiestDay: null, busiestHour: null, busiestWeekday: null });
    assert.deepEqual(act.totals, {
      tokens: ZERO_TOKENS, total: 0, records: 0, sessions: 0, prompts: 0, activeDays: 0, toolCalls: 0, cost: 0, errors: 0,
    });

    const day = analytics.getActivityDay(emptyDb, { date: dayC, now: NOW });
    assert.equal(day.date, dayC);
    assert.deepEqual(day.totals, {
      tokens: ZERO_TOKENS, total: 0, records: 0, sessions: 0, prompts: 0, cost: 0, errors: 0, toolCalls: 0,
    });
    for (const f of ['models', 'agents', 'projects', 'tools', 'sessions']) assert.deepEqual(day[f], []);
    assert.deepEqual(day.hourly, Array.from({ length: 24 }, (_, h) => ({ hour: h, total: 0, records: 0 })));

    const sess = analytics.getSessions(emptyDb, { range: 'all', now: NOW });
    assert.equal(sess.total, 0);
    assert.deepEqual(sess.sessions, []);
    assert.equal(analytics.getSessionDetail(emptyDb, { id: 'ses_root1', now: NOW }), null);

    const mods = analytics.getModels(emptyDb, { range: 'all', now: NOW });
    assert.deepEqual(mods.models, []);
    assert.deepEqual(mods.dailyByModel, []);
    assert.deepEqual(mods.tokenMix, { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 });
    assert.deepEqual(mods.byAgent, []);
    assert.deepEqual(mods.byVariant, []);
    assert.deepEqual(mods.finishReasons, []);
    assert.deepEqual(mods.totals, { tokens: ZERO_TOKENS, total: 0, records: 0, cost: 0, errors: 0 });

    const tools = analytics.getTools(emptyDb, { range: 'all', now: NOW });
    assert.deepEqual(tools.totals, {
      toolCalls: 0, records: 0, recordsWithTools: 0, avgToolsPerRecord: 0, errors: 0,
    });
    for (const f of ['tools', 'categories', 'agents', 'superagents', 'skills', 'mcp', 'dailyCalls']) {
      assert.deepEqual(tools[f], [], `empty tools.${f}`);
    }
  });
});

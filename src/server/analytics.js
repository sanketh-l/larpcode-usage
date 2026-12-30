'use strict';

// LarpCode Usage — analytics module.
// Reads only the ledger tables (records, sessions, prompts) through the supplied
// node:sqlite DatabaseSync handle. All functions are synchronous.

const os = require('node:os');

const HOUR_MS = 60 * 60 * 1000;
const FIVE_HOURS_MS = 5 * HOUR_MS;
const SESSION_WINDOW_HOURS = 5;
const ACTIVE_WINDOW_MS = 120000;

const DEFAULT_BUDGETS = { sessionTokens: 250000000, weeklyTokens: 1000000000, dailyTokens: 0 };
const RANGES = new Set(['all', '30d', '7d', 'today']);
const PERIODS = new Set(['24h', '7d', 'all']);
const SORTS = new Set(['recent', 'tokens', 'duration', 'messages', 'prompts', 'errors', 'title']);

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function int(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

function resolveNow(now) {
  return now === undefined || now === null ? Date.now() : num(now);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function str(v) {
  return v === undefined || v === null ? '' : String(v);
}

function normParentId(v) {
  if (v === undefined || v === null || v === '') return null;
  return String(v);
}

function zeroTokens() {
  return { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
}

function addTokens(acc, t) {
  acc.input += t.input;
  acc.output += t.output;
  acc.reasoning += t.reasoning;
  acc.cacheRead += t.cacheRead;
  acc.cacheWrite += t.cacheWrite;
  acc.total += t.total;
}

function tokensFromRow(row) {
  const input = int(row.tokens_input);
  const output = int(row.tokens_output);
  const reasoning = int(row.tokens_reasoning);
  const cacheRead = int(row.tokens_cache_read);
  const cacheWrite = int(row.tokens_cache_write);
  return { input, output, reasoning, cacheRead, cacheWrite, total: input + output + reasoning + cacheRead + cacheWrite };
}

function mean(values) {
  if (!values.length) return null;
  let s = 0;
  for (const v of values) s += v;
  return s / values.length;
}

function median(values) {
  if (!values.length) return null;
  const a = values.slice().sort((x, y) => x - y);
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

function recordOutputTps(r) {
  return r.durationMs != null && r.durationMs > 0 ? (r.tokens.output + r.tokens.reasoning) / (r.durationMs / 1000) : null;
}

// ---------------------------------------------------------------------------
// Local-time date helpers (DST-safe: always construct local dates by parts)
// ---------------------------------------------------------------------------

function makeLocal(year, monthIndex, day, hour = 0) {
  const dt = new Date(2000, 0, 1, 0, 0, 0, 0);
  dt.setFullYear(year, monthIndex, day);
  dt.setHours(hour, 0, 0, 0);
  return dt;
}

function startOfLocalDay(ms) {
  const d = new Date(ms);
  return makeLocal(d.getFullYear(), d.getMonth(), d.getDate(), 0).getTime();
}

function addLocalDays(ms, delta) {
  const d = new Date(ms);
  return makeLocal(d.getFullYear(), d.getMonth(), d.getDate() + delta, 0).getTime();
}

function dateKeyLocal(ms) {
  const d = new Date(ms);
  return `${String(d.getFullYear()).padStart(4, '0')}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function parseDateKey(key) {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const y = Number(key.slice(0, 4));
  const m = Number(key.slice(5, 7));
  const d = Number(key.slice(8, 10));
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const start = makeLocal(y, m - 1, d, 0);
  if (start.getFullYear() !== y || start.getMonth() !== m - 1 || start.getDate() !== d) return null;
  const end = makeLocal(y, m - 1, d + 1, 0);
  return { year: y, month: m, day: d, start: start.getTime(), end: end.getTime() };
}

function normalizeRange(range) {
  return typeof range === 'string' && RANGES.has(range) ? range : 'all';
}

function rangeBounds(range, now) {
  const r = normalizeRange(range);
  if (r === 'all') return { range: 'all', from: null, toExclusive: null };
  const nowMs = resolveNow(now);
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = d.getMonth();
  const day = d.getDate();
  const back = r === 'today' ? 0 : r === '7d' ? 6 : 29;
  return {
    range: r,
    from: makeLocal(y, m, day - back, 0).getTime(),
    toExclusive: makeLocal(y, m, day + 1, 0).getTime(),
  };
}

function localMidnightBounds(nowMs) {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = d.getMonth();
  const day = d.getDate();
  return { start: makeLocal(y, m, day, 0).getTime(), end: makeLocal(y, m, day + 1, 0).getTime() };
}

function resolveWeeklySettings(settings) {
  const s = settings || {};
  const budgets = Object.assign({}, DEFAULT_BUDGETS, s.budgets || {});
  let resetDay = Number(s.weeklyResetDay);
  if (!Number.isInteger(resetDay) || resetDay < 0 || resetDay > 6) resetDay = 1;
  let resetHour = Number(s.weeklyResetHour);
  if (!Number.isInteger(resetHour) || resetHour < 0 || resetHour > 23) resetHour = 0;
  return {
    budgets: {
      sessionTokens: Math.max(0, int(budgets.sessionTokens)),
      weeklyTokens: Math.max(0, int(budgets.weeklyTokens)),
      dailyTokens: Math.max(0, int(budgets.dailyTokens)),
    },
    weeklyResetDay: resetDay,
    weeklyResetHour: resetHour,
  };
}

const weekBoundsCache = new Map();
function weekBounds(nowMs, resetDay, resetHour) {
  const key = `${dateKeyLocal(nowMs)}|${resetDay}|${resetHour}`;
  const cached = weekBoundsCache.get(key);
  if (cached) return cached;
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = d.getMonth();
  const day = d.getDate();
  const dow = d.getDay();
  let diff = ((dow - resetDay) % 7 + 7) % 7;
  let startDt = makeLocal(y, m, day - diff, resetHour);
  if (startDt.getTime() > nowMs) {
    diff += 7;
    startDt = makeLocal(y, m, day - diff, resetHour);
  }
  const endDt = makeLocal(y, m, day - diff + 7, resetHour);
  const res = { start: startDt.getTime(), end: endDt.getTime() };
  if (weekBoundsCache.size > 2000) weekBoundsCache.clear();
  weekBoundsCache.set(key, res);
  return res;
}

// ---------------------------------------------------------------------------
// Project label + tool parsing
// ---------------------------------------------------------------------------

const HOME_DIR = (() => {
  try { return os.homedir() || ''; } catch { return ''; }
})();

function trimTrailingSep(p) {
  let s = String(p || '').trim();
  if (s.length > 1) s = s.replace(/[\\/]+$/, '');
  return s;
}

function samePath(a, b) {
  if (!a || !b) return false;
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

const projectLabelCache = new Map();
function projectLabel(projectName, projectPath) {
  const path = trimTrailingSep(projectPath);
  const name = str(projectName).trim();
  const key = `${path}\u0000${name}`;
  if (projectLabelCache.has(key)) return projectLabelCache.get(key);
  let label;
  if (path) {
    const home = trimTrailingSep(HOME_DIR);
    if (home && samePath(path, home)) {
      label = 'Home';
    } else {
      const segs = path.split(/[\\/]+/).filter(Boolean);
      label = segs.length ? segs[segs.length - 1] : '';
      if (!label) label = name || 'Unknown project';
    }
  } else {
    label = name || 'Unknown project';
  }
  if (projectLabelCache.size > 500) projectLabelCache.clear();
  projectLabelCache.set(key, label);
  return label;
}

function parseTools(raw) {
  let arr = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) return [];
    try { arr = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const t of arr) {
    if (!t || typeof t !== 'object') continue;
    const tool = {
      name: typeof t.name === 'string' && t.name ? t.name : 'unknown',
      status: typeof t.status === 'string' && t.status ? t.status : 'unknown',
      category: typeof t.category === 'string' && t.category ? t.category : 'other',
    };
    if (typeof t.skill === 'string' && t.skill) tool.skill = t.skill;
    out.push(tool);
  }
  return out;
}

function publicTool(t) {
  return { name: t.name, status: t.status, category: t.category };
}

// ---------------------------------------------------------------------------
// Ledger loaders
// ---------------------------------------------------------------------------

const tableCache = new WeakMap();
function hasTable(db, name) {
  try {
    let cache = tableCache.get(db);
    if (!cache) { cache = new Map(); tableCache.set(db, cache); }
    if (cache.has(name)) return cache.get(name);
    const row = db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
    const ok = !!row;
    cache.set(name, ok);
    return ok;
  } catch {
    return false;
  }
}

function mapRecordRow(row) {
  const tokens = tokensFromRow(row);
  const tools = parseTools(row.tool_calls);
  const createdAt = int(row.created_at);
  const completedAt = row.completed_at === null || row.completed_at === undefined ? null : int(row.completed_at);
  const firstTokenAt = row.first_token_at === null || row.first_token_at === undefined ? null : int(row.first_token_at);
  const durationMs = row.duration_ms === null || row.duration_ms === undefined ? null : int(row.duration_ms);
  const ttftMs = row.ttft_ms === null || row.ttft_ms === undefined ? null : int(row.ttft_ms);
  const projectId = str(row.m_project_id);
  const projectName = str(row.m_project_name);
  const projectPath = str(row.m_project_path);
  const parentId = normParentId(row.m_parent_id);
  const hasError = !!int(row.has_error);
  const finish = row.finish ? String(row.finish) : (hasError ? 'error' : 'incomplete');
  return {
    id: String(row.id),
    sessionId: str(row.session_id),
    sessionTitle: str(row.m_title),
    projectId,
    projectName,
    projectPath,
    project: projectLabel(projectName, projectPath),
    parentId,
    isSubagent: parentId !== null,
    sessionAgent: str(row.m_session_agent),
    agent: row.r_agent ? String(row.r_agent) : 'unknown',
    model: row.r_model ? String(row.r_model) : 'unknown',
    provider: row.r_provider ? String(row.r_provider) : 'unknown',
    variant: row.r_variant ? String(row.r_variant) : 'default',
    createdAt,
    completedAt,
    firstTokenAt,
    durationMs,
    ttftMs,
    tokens,
    total: tokens.total,
    cost: num(row.cost),
    finish,
    hasError,
    errorType: row.error_type === undefined || row.error_type === null ? null : String(row.error_type),
    tools,
  };
}

function loadRecords(db, from, to) {
  const where = [];
  const params = [];
  if (from !== null && from !== undefined) { where.push('r.created_at >= ?'); params.push(from); }
  if (to !== null && to !== undefined) { where.push('r.created_at < ?'); params.push(to); }
  const baseCols = `r.id, r.session_id, r.agent AS r_agent, r.model AS r_model, r.provider AS r_provider, r.variant AS r_variant,
    r.created_at, r.completed_at, r.first_token_at,
    r.tokens_input, r.tokens_output, r.tokens_reasoning, r.tokens_cache_read, r.tokens_cache_write,
    r.cost, r.duration_ms, r.ttft_ms, r.finish, r.has_error, r.error_type, r.tool_calls`;
  let sql;
  if (hasTable(db, 'sessions')) {
    sql = `SELECT ${baseCols},
      COALESCE(s.title, r.session_title) AS m_title,
      COALESCE(s.parent_id, r.session_parent_id) AS m_parent_id,
      COALESCE(s.project_id, r.project_id) AS m_project_id,
      COALESCE(s.project_name, r.project_name) AS m_project_name,
      COALESCE(s.project_path, r.project_path) AS m_project_path,
      COALESCE(s.agent, r.session_agent) AS m_session_agent
      FROM records r LEFT JOIN sessions s ON s.id = r.session_id`;
  } else {
    sql = `SELECT ${baseCols},
      r.session_title AS m_title, r.session_parent_id AS m_parent_id, r.project_id AS m_project_id,
      r.project_name AS m_project_name, r.project_path AS m_project_path, r.session_agent AS m_session_agent
      FROM records r`;
  }
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY r.created_at ASC, r.id ASC';
  const rows = db.prepare(sql).all(...params);
  const out = new Array(rows.length);
  for (let i = 0; i < rows.length; i++) out[i] = mapRecordRow(rows[i]);
  return out;
}

function loadPrompts(db, from, to) {
  if (!hasTable(db, 'prompts')) return [];
  const where = [];
  const params = [];
  if (from !== null && from !== undefined) { where.push('created_at >= ?'); params.push(from); }
  if (to !== null && to !== undefined) { where.push('created_at < ?'); params.push(to); }
  const sql = 'SELECT id, session_id, created_at FROM prompts' + (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY created_at ASC, id ASC';
  let rows;
  try { rows = db.prepare(sql).all(...params); } catch { return []; }
  return rows.map((r) => ({ id: r.id, sessionId: str(r.session_id), createdAt: int(r.created_at) }));
}

function loadSessionRows(db) {
  if (!hasTable(db, 'sessions')) return [];
  try {
    return db.prepare(`SELECT id, project_id, project_name, project_path, parent_id, title, slug, agent, model, directory,
      created_at, updated_at, archived, prompts_count FROM sessions`).all();
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// 5-hour chained session windows
// ---------------------------------------------------------------------------

// Accepts resolved records (`createdAt`, `tokens`, `total`, `sessionId`, `parentId`/`isSubagent`,
// `model`, `agent`, optional `buckets`) or raw-ish rows (`created_at`, `tokens_*`, `session_id`,
// `session_parent_id`). Any order is fine; returns windows sorted by start ascending.
function normalizeWindowRecord(r) {
  const src = r || {};
  const createdAt = int(src.createdAt !== undefined ? src.createdAt : src.created_at);
  const t = src.tokens && typeof src.tokens === 'object' ? src.tokens : null;
  const buckets = {
    input: t ? int(t.input) : int(src.tokens_input),
    output: t ? int(t.output) : int(src.tokens_output),
    reasoning: t ? int(t.reasoning) : int(src.tokens_reasoning),
    cacheRead: t ? int(t.cacheRead) : int(src.tokens_cache_read),
    cacheWrite: t ? int(t.cacheWrite) : int(src.tokens_cache_write),
  };
  let total = buckets.input + buckets.output + buckets.reasoning + buckets.cacheRead + buckets.cacheWrite;
  if (total === 0) {
    const fallback = t && t.total !== undefined ? t.total : (src.total !== undefined ? src.total : (src.tokens_total !== undefined ? src.tokens_total : src.tokens));
    if (typeof fallback === 'number' || (typeof fallback === 'string' && fallback.trim() !== '' && Number.isFinite(Number(fallback)))) {
      total = int(fallback);
    }
  }
  const parentRaw = src.parentId !== undefined ? src.parentId : (src.parent_id !== undefined ? src.parent_id : src.session_parent_id);
  const parentId = normParentId(parentRaw);
  const isSubagent = src.isSubagent !== undefined ? !!src.isSubagent : parentId !== null;
  return {
    createdAt,
    total,
    buckets,
    sessionId: str(src.sessionId !== undefined ? src.sessionId : src.session_id),
    isSubagent,
    model: str(src.model) || 'unknown',
    agent: str(src.agent) || 'unknown',
  };
}

// Internal: returns windows with bucket sums and Set/Map accumulators.
function computeWindows(records) {
  const list = (Array.isArray(records) ? records : []).map(normalizeWindowRecord);
  list.sort((a, b) => a.createdAt - b.createdAt);
  const windows = [];
  let cur = null;
  const newWindow = (start) => ({
    id: `5h-${start}`,
    start,
    end: start + FIVE_HOURS_MS,
    tokens: 0,
    requests: 0,
    buckets: zeroTokens(),
    sessionSet: new Set(),
    rootSet: new Set(),
    models: new Map(),
    agents: new Map(),
  });
  for (const rec of list) {
    if (!cur || rec.createdAt >= cur.end) {
      cur = newWindow(rec.createdAt);
      windows.push(cur);
    }
    cur.tokens += rec.total;
    cur.requests += 1;
    addTokens(cur.buckets, rec.buckets);
    if (cur.buckets.total === 0 && cur.tokens !== 0) cur.buckets.total = cur.tokens - (cur.buckets.input + cur.buckets.output + cur.buckets.reasoning + cur.buckets.cacheRead + cur.buckets.cacheWrite);
    cur.sessionSet.add(rec.sessionId);
    if (!rec.isSubagent) cur.rootSet.add(rec.sessionId);
    cur.models.set(rec.model, (cur.models.get(rec.model) || 0) + rec.total);
    cur.agents.set(rec.agent, (cur.agents.get(rec.agent) || 0) + rec.total);
  }
  return windows;
}

// Public helper: array of 5-hour chained windows.
// Each window: { id:'5h-<start>', start, end, tokens (number), requests, sessions:Set<string>,
//   rootSessions (number of distinct root sessions), active, models:Map<string,number>,
//   agents:Map<string,number> }.
function buildWindows(records, settings, now) {
  const nowMs = resolveNow(now);
  return computeWindows(records).map((w) => ({
    id: w.id,
    start: w.start,
    end: w.end,
    tokens: w.tokens,
    requests: w.requests,
    sessions: w.sessionSet,
    rootSessions: w.rootSet.size,
    active: nowMs >= w.start && nowMs < w.end,
    models: w.models,
    agents: w.agents,
  }));
}

// ---------------------------------------------------------------------------
// Limit rows (session / week / day budgets)
// ---------------------------------------------------------------------------

function buildLimitRow({ key, label, budget, active, used, tokens, requests, startedAt, resetsAt, nowMs, totalWindowHours }) {
  if (!active) {
    return {
      key,
      label,
      budget,
      used: 0,
      pct: budget > 0 ? 0 : null,
      active: false,
      startedAt: null,
      resetsAt: null,
      remainingMs: null,
      requests: 0,
      tokens: zeroTokens(),
      burnPerHour: 0,
      projected: 0,
      projectedPct: budget > 0 ? 0 : null,
      exhaustsAt: null,
      paceDeltaPct: null,
    };
  }
  const windowMs = resetsAt - startedAt;
  const elapsedMs = Math.max(0, Math.min(nowMs - startedAt, windowMs));
  const elapsedHours = elapsedMs / HOUR_MS;
  const burnPerHour = used / Math.max(elapsedHours, 1 / 60);
  const projected = burnPerHour * totalWindowHours;
  const pct = budget > 0 ? (used / budget) * 100 : null;
  const projectedPct = budget > 0 ? (projected / budget) * 100 : null;
  const exhaustsAt = budget > 0 && burnPerHour > 0 && projected > budget ? startedAt + (budget / burnPerHour) * 3600000 : null;
  const elapsedPct = windowMs > 0 ? (elapsedMs / windowMs) * 100 : 0;
  const paceDeltaPct = budget > 0 ? pct - elapsedPct : null;
  return {
    key,
    label,
    budget,
    used,
    pct,
    active: true,
    startedAt,
    resetsAt,
    remainingMs: resetsAt - nowMs,
    requests,
    tokens,
    burnPerHour,
    projected,
    projectedPct,
    exhaustsAt,
    paceDeltaPct,
  };
}

function limitSourceRecords(db) {
  const base = `SELECT r.created_at, r.session_id, r.model, r.agent,
    r.tokens_input, r.tokens_output, r.tokens_reasoning, r.tokens_cache_read, r.tokens_cache_write, r.tokens_total`;
  let sql;
  if (hasTable(db, 'sessions')) {
    sql = `${base}, COALESCE(s.parent_id, r.session_parent_id) AS parent_id
      FROM records r LEFT JOIN sessions s ON s.id = r.session_id ORDER BY r.created_at ASC, r.id ASC`;
  } else {
    sql = `${base}, r.session_parent_id AS parent_id FROM records r ORDER BY r.created_at ASC, r.id ASC`;
  }
  let rows;
  try { rows = db.prepare(sql).all(); } catch { return []; }
  return rows.map((row) => {
    const t = tokensFromRow(row);
    const parentId = normParentId(row.parent_id);
    return {
      createdAt: int(row.created_at),
      sessionId: str(row.session_id),
      parentId,
      isSubagent: parentId !== null,
      model: str(row.model) || 'unknown',
      agent: str(row.agent) || 'unknown',
      tokens: t,
      total: t.total,
    };
  });
}

function limitRows(db, settings, now) {
  const nowMs = resolveNow(now);
  const cfg = resolveWeeklySettings(settings);
  const recs = limitSourceRecords(db);

  // Session window (latest chained 5-hour window)
  let sessionRow;
  const windows = computeWindows(recs);
  const latest = windows.length ? windows[windows.length - 1] : null;
  const sessionActive = !!latest && nowMs >= latest.start && nowMs < latest.end;
  if (sessionActive) {
    sessionRow = buildLimitRow({
      key: 'session',
      label: 'Session',
      budget: cfg.budgets.sessionTokens,
      active: true,
      used: latest.tokens,
      tokens: Object.assign({}, latest.buckets, { total: latest.tokens }),
      requests: latest.requests,
      startedAt: latest.start,
      resetsAt: latest.end,
      nowMs,
      totalWindowHours: SESSION_WINDOW_HOURS,
    });
  } else {
    sessionRow = buildLimitRow({
      key: 'session',
      label: 'Session',
      budget: cfg.budgets.sessionTokens,
      active: false,
      used: 0,
      tokens: zeroTokens(),
      requests: 0,
      startedAt: null,
      resetsAt: null,
      nowMs,
      totalWindowHours: SESSION_WINDOW_HOURS,
    });
  }

  // Week window
  const wb = weekBounds(nowMs, cfg.weeklyResetDay, cfg.weeklyResetHour);
  // Day window
  const db2 = localMidnightBounds(nowMs);

  const weekAcc = { tokens: zeroTokens(), requests: 0 };
  const dayAcc = { tokens: zeroTokens(), requests: 0 };
  for (const r of recs) {
    if (r.createdAt >= wb.start && r.createdAt < wb.end) {
      addTokens(weekAcc.tokens, r.tokens);
      weekAcc.requests += 1;
    }
    if (r.createdAt >= db2.start && r.createdAt < db2.end) {
      addTokens(dayAcc.tokens, r.tokens);
      dayAcc.requests += 1;
    }
  }

  const weekRow = buildLimitRow({
    key: 'week',
    label: 'Week',
    budget: cfg.budgets.weeklyTokens,
    active: nowMs >= wb.start && nowMs < wb.end,
    used: weekAcc.tokens.total,
    tokens: weekAcc.tokens,
    requests: weekAcc.requests,
    startedAt: wb.start,
    resetsAt: wb.end,
    nowMs,
    totalWindowHours: (wb.end - wb.start) / HOUR_MS,
  });

  const dayRow = buildLimitRow({
    key: 'day',
    label: 'Day',
    budget: cfg.budgets.dailyTokens,
    active: nowMs >= db2.start && nowMs < db2.end,
    used: dayAcc.tokens.total,
    tokens: dayAcc.tokens,
    requests: dayAcc.requests,
    startedAt: db2.start,
    resetsAt: db2.end,
    nowMs,
    totalWindowHours: (db2.end - db2.start) / HOUR_MS,
  });

  return { session: sessionRow, week: weekRow, day: dayRow };
}

// ---------------------------------------------------------------------------
// Shared aggregation helpers
// ---------------------------------------------------------------------------

function enumerateDays(range, nowMs, firstRecordAt) {
  const today = startOfLocalDay(nowMs);
  let startMs;
  if (range === 'all') {
    if (firstRecordAt === null || firstRecordAt === undefined) return [];
    startMs = startOfLocalDay(firstRecordAt);
  } else {
    startMs = startOfLocalDay(rangeBounds(range, nowMs).from);
  }
  const out = [];
  if (startMs > today) return out;
  let cur = startMs;
  let guard = 0;
  while (cur <= today && guard < 200000) {
    const next = addLocalDays(cur, 1);
    out.push({ start: cur, end: next, key: dateKeyLocal(cur) });
    cur = next;
    guard++;
  }
  return out;
}

function computeStreaks(activeKeySet, dayKeys) {
  let longest = 0;
  let run = 0;
  for (const k of dayKeys) {
    if (activeKeySet.has(k)) { run += 1; if (run > longest) longest = run; } else { run = 0; }
  }
  let current = 0;
  for (let i = dayKeys.length - 1; i >= 0; i--) {
    if (activeKeySet.has(dayKeys[i])) current += 1; else break;
  }
  return { current, longest };
}

// Distinct days with >=1 record, contiguous firstDate..today, plus streaks.
function buildAllHistoryActivity(allRecs, allPrompts, nowMs) {
  const todayKey = dateKeyLocal(nowMs);
  const map = new Map();
  const ensure = (key) => {
    let acc = map.get(key);
    if (!acc) { acc = { tokens: zeroTokens(), records: 0, sessions: new Set(), prompts: 0 }; map.set(key, acc); }
    return acc;
  };
  const weekday = new Map();
  for (const r of allRecs) {
    const key = dateKeyLocal(r.createdAt);
    const acc = ensure(key);
    addTokens(acc.tokens, r.tokens);
    acc.records += 1;
    acc.sessions.add(r.sessionId);
    const wd = new Date(r.createdAt).getDay();
    let w = weekday.get(wd);
    if (!w) { w = { weekday: wd, total: 0, records: 0 }; weekday.set(wd, w); }
    w.total += r.total;
    w.records += 1;
  }
  for (const p of allPrompts) {
    const key = dateKeyLocal(p.createdAt);
    if (map.has(key)) map.get(key).prompts += 1;
  }
  const firstRecord = allRecs.length ? allRecs[0].createdAt : null;
  if (firstRecord === null) {
    return { days: [], dayKeys: [], firstDate: null, lastDate: todayKey, activeKeySet: new Set(), streaks: { current: 0, longest: 0 }, firstAt: null };
  }
  // find earliest record (allRecs is sorted ascending, but be defensive)
  let earliest = firstRecord;
  for (const r of allRecs) if (r.createdAt < earliest) earliest = r.createdAt;
  const dayList = enumerateDays('all', nowMs, earliest);
  const activeKeySet = new Set();
  const days = dayList.map((d) => {
    const acc = map.get(d.key);
    if (acc && acc.records > 0) activeKeySet.add(d.key);
    return {
      date: d.key,
      total: acc ? acc.tokens.total : 0,
      records: acc ? acc.records : 0,
      sessions: acc ? acc.sessions.size : 0,
      prompts: acc ? acc.prompts : 0,
    };
  });
  const dayKeys = dayList.map((d) => d.key);
  const streaks = computeStreaks(activeKeySet, dayKeys);
  return {
    days,
    dayKeys,
    firstDate: dayList.length ? dayList[0].key : null,
    lastDate: todayKey,
    activeKeySet,
    streaks,
    firstAt: earliest,
    weekdayTotals: weekday,
  };
}

function attributionModels(records, grandTotal) {
  const map = new Map();
  for (const r of records) {
    let e = map.get(r.model);
    if (!e) { e = { id: r.model, tokens: 0, records: 0 }; map.set(r.model, e); }
    e.tokens += r.total;
    e.records += 1;
  }
  return [...map.values()]
    .sort((a, b) => b.tokens - a.tokens || b.records - a.records || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((e) => ({ id: e.id, tokens: e.tokens, records: e.records, share: grandTotal > 0 ? e.tokens / grandTotal : 0 }));
}

function attributionAgents(records, grandTotal) {
  const map = new Map();
  for (const r of records) {
    const key = r.agent || 'unknown';
    let e = map.get(key);
    if (!e) { e = { agent: key, tokens: 0, records: 0 }; map.set(key, e); }
    e.tokens += r.total;
    e.records += 1;
  }
  return [...map.values()]
    .sort((a, b) => b.tokens - a.tokens || b.records - a.records || (a.agent < b.agent ? -1 : a.agent > b.agent ? 1 : 0))
    .map((e) => ({ agent: e.agent, tokens: e.tokens, records: e.records, share: grandTotal > 0 ? e.tokens / grandTotal : 0 }));
}

function projectMapFor(records) {
  const map = new Map();
  for (const r of records) {
    const key = r.projectId || (r.projectPath ? `path:${r.projectPath}` : `label:${r.project}`);
    let e = map.get(key);
    if (!e) {
      e = { projectId: r.projectId || '', label: r.project, path: r.projectPath || '', tokens: 0, records: 0, sessions: new Set() };
      map.set(key, e);
    }
    e.tokens += r.total;
    e.records += 1;
    e.sessions.add(r.sessionId);
  }
  return map;
}

function worstPaceRow(limits) {
  if (!limits) return null;
  let worst = null;
  for (const k of ['session', 'week', 'day']) {
    const row = limits[k];
    if (!row || !row.active || row.paceDeltaPct === null || row.paceDeltaPct === undefined) continue;
    if (row.paceDeltaPct > 0 && (!worst || row.paceDeltaPct > worst.paceDeltaPct)) worst = row;
  }
  return worst;
}

function fmtN(n) {
  return Math.round(num(n)).toLocaleString('en-US');
}
function fmtPct1(fraction) {
  return `${(num(fraction) * 100).toFixed(1)}%`;
}
function fmtUsd(n) {
  return `$${num(n).toFixed(2)}`;
}

function paceInsight(row) {
  const pct = num(row.pct);
  const elapsedPct = Math.max(0, pct - num(row.paceDeltaPct));
  return {
    id: 'budget-pace',
    tone: 'warn',
    title: `${row.label} budget ahead of pace`,
    detail: `${fmtPct1(pct / 100)} of the ${row.label.toLowerCase()} budget is used with ${fmtPct1(elapsedPct / 100)} of the window elapsed.`,
  };
}

function finalizeInsights(out) {
  if (!out.length) return [];
  if (out.length < 3) {
    // Caller already appended fallbacks; keep guard so we never return fewer than 3 with data.
    while (out.length < 3) out.push({ id: `note-${out.length}`, tone: 'neutral', title: 'Usage recorded', detail: 'Token usage was recorded in this range.' });
  }
  return out.slice(0, 5);
}

// ---------------------------------------------------------------------------
// §4.2 Overview
// ---------------------------------------------------------------------------

function getOverview(db, opts) {
  const o = opts || {};
  const nowMs = resolveNow(o.now);
  const range = normalizeRange(o.range);
  const b = rangeBounds(range, nowMs);
  const allRecs = loadRecords(db);
  const allPrompts = loadPrompts(db);
  const inRange = (b.from === null && b.toExclusive === null)
    ? allRecs
    : allRecs.filter((r) => r.createdAt >= b.from && r.createdAt < b.toExclusive);
  const inRangePrompts = (b.from === null && b.toExclusive === null)
    ? allPrompts
    : allPrompts.filter((p) => p.createdAt >= b.from && p.createdAt < b.toExclusive);

  // ---- totals (in range) ----
  const tokens = zeroTokens();
  let cost = 0;
  let toolCalls = 0;
  let errors = 0;
  const rootSessions = new Set();
  const subSessions = new Set();
  const durationVals = [];
  const ttftVals = [];
  let outNum = 0;
  let durPosSum = 0;
  let durPosCount = 0;
  const sessionSpan = new Map();
  const activeDaySet = new Set();
  const subagentTokens = { v: 0 };
  let subagentRecords = 0;

  for (const r of inRange) {
    addTokens(tokens, r.tokens);
    cost += r.cost;
    toolCalls += r.tools.length;
    if (r.hasError) errors += 1;
    if (r.isSubagent) { subSessions.add(r.sessionId); subagentTokens.v += r.total; subagentRecords += 1; } else { rootSessions.add(r.sessionId); }
    if (r.durationMs !== null) {
      durationVals.push(r.durationMs);
      if (r.durationMs > 0) { durPosSum += r.durationMs; durPosCount += 1; outNum += r.tokens.output + r.tokens.reasoning; }
    }
    if (r.ttftMs !== null) ttftVals.push(r.ttftMs);
    activeDaySet.add(dateKeyLocal(r.createdAt));
    let sp = sessionSpan.get(r.sessionId);
    if (!sp) { sp = { first: r.createdAt, last: r.createdAt }; sessionSpan.set(r.sessionId, sp); }
    else { if (r.createdAt < sp.first) sp.first = r.createdAt; if (r.createdAt > sp.last) sp.last = r.createdAt; }
  }
  let longestSessionMs = null;
  for (const sp of sessionSpan.values()) {
    const d = sp.last - sp.first;
    if (longestSessionMs === null || d > longestSessionMs) longestSessionMs = d;
  }
  const recordsCount = inRange.length;

  // ---- series.daily ----
  const dayAcc = new Map();
  const ensureDay = (key) => {
    let acc = dayAcc.get(key);
    if (!acc) { acc = { tokens: zeroTokens(), records: 0, sessions: new Set(), prompts: 0, cost: 0, errors: 0, toolCalls: 0 }; dayAcc.set(key, acc); }
    return acc;
  };
  for (const r of inRange) {
    const acc = ensureDay(dateKeyLocal(r.createdAt));
    addTokens(acc.tokens, r.tokens);
    acc.records += 1;
    acc.sessions.add(r.sessionId);
    acc.cost += r.cost;
    if (r.hasError) acc.errors += 1;
    acc.toolCalls += r.tools.length;
  }
  for (const p of inRangePrompts) ensureDay(dateKeyLocal(p.createdAt)).prompts += 1;

  const dailyDays = enumerateDays(range, nowMs, recordsCount ? inRange[0].createdAt : null);
  const daily = dailyDays.map((d) => {
    const acc = dayAcc.get(d.key);
    return {
      date: d.key,
      total: acc ? acc.tokens.total : 0,
      tokens: acc ? Object.assign({}, acc.tokens) : zeroTokens(),
      records: acc ? acc.records : 0,
      prompts: acc ? acc.prompts : 0,
      sessions: acc ? acc.sessions.size : 0,
      cost: acc ? acc.cost : 0,
      errors: acc ? acc.errors : 0,
      toolCalls: acc ? acc.toolCalls : 0,
    };
  });

  // ---- series.hourly (24) / weekdayHour (168) ----
  const hourly = [];
  for (let h = 0; h < 24; h++) hourly.push({ hour: h, total: 0, records: 0, prompts: 0 });
  const weekdayHour = [];
  for (let wd = 0; wd < 7; wd++) for (let h = 0; h < 24; h++) weekdayHour.push({ weekday: wd, hour: h, total: 0, records: 0 });
  for (const r of inRange) {
    const d = new Date(r.createdAt);
    const h = d.getHours();
    hourly[h].total += r.total;
    hourly[h].records += 1;
    weekdayHour[d.getDay() * 24 + h].total += r.total;
    weekdayHour[d.getDay() * 24 + h].records += 1;
  }
  for (const p of inRangePrompts) hourly[new Date(p.createdAt).getHours()].prompts += 1;

  // ---- activity (all history, independent of range) ----
  const allAct = buildAllHistoryActivity(allRecs, allPrompts, nowMs);
  let peakDay = null;
  for (const d of allAct.days) {
    if (d.records <= 0) continue;
    if (!peakDay || d.total > peakDay.total || (d.total === peakDay.total && (d.records > peakDay.records || (d.records === peakDay.records && d.date < peakDay.date)))) {
      peakDay = { date: d.date, total: d.total, records: d.records };
    }
  }
  let busiestWeekday = null;
  if (allAct.weekdayTotals) {
    for (const w of allAct.weekdayTotals.values()) {
      if (!busiestWeekday || w.total > busiestWeekday.total || (w.total === busiestWeekday.total && (w.records > busiestWeekday.records || (w.records === busiestWeekday.records && w.weekday < busiestWeekday.weekday)))) {
        busiestWeekday = { weekday: w.weekday, total: w.total, records: w.records };
      }
    }
  }
  const activity = {
    days: allAct.days,
    firstDate: allAct.firstDate,
    lastDate: allAct.lastDate,
    currentStreak: allAct.streaks.current,
    longestStreak: allAct.streaks.longest,
    activeDays: allAct.activeKeySet.size,
    spanDays: allAct.days.length,
    peakDay,
    busiestWeekday,
  };

  // ---- peaks / favorites (in range) ----
  let peakHour = null;
  for (const h of hourly) {
    if (h.records <= 0) continue;
    if (!peakHour || h.total > peakHour.tokens || (h.total === peakHour.tokens && (h.records > peakHour.records || (h.records === peakHour.records && h.hour < peakHour.hour)))) {
      peakHour = { hour: h.hour, tokens: h.total, records: h.records };
    }
  }
  const modelsAttr = attributionModels(inRange, tokens.total);
  let favoriteModel = null;
  if (modelsAttr.length) {
    const top = inRange.length ? [...inRange.reduce((m, r) => { const e = m.get(r.model) || { tokens: 0, records: 0 }; e.tokens += r.total; e.records += 1; m.set(r.model, e); return m; }, new Map()).entries()]
      .map(([id, e]) => ({ id, tokens: e.tokens, records: e.records }))
      .sort((a, b2) => b2.tokens - a.tokens || b2.records - a.records || (a.id < b2.id ? -1 : a.id > b2.id ? 1 : 0))[0] : null;
    if (top) favoriteModel = { id: top.id, tokens: top.tokens, records: top.records, share: tokens.total > 0 ? top.tokens / tokens.total : 0 };
  }
  let mostActiveDay = null;
  for (const d of daily) {
    if (d.records <= 0) continue;
    if (!mostActiveDay || d.total > mostActiveDay.tokens || (d.total === mostActiveDay.tokens && (d.records > mostActiveDay.records || (d.records === mostActiveDay.records && d.date < mostActiveDay.date)))) {
      mostActiveDay = { date: d.date, tokens: d.total, records: d.records };
    }
  }

  const totals = {
    rootSessions: rootSessions.size,
    subagentSessions: subSessions.size,
    sessions: rootSessions.size + subSessions.size,
    prompts: inRangePrompts.length,
    messages: recordsCount,
    tokens,
    cost,
    toolCalls,
    errors,
    errorRate: recordsCount > 0 ? errors / recordsCount : 0,
    cacheHitRate: tokens.total > 0 ? tokens.cacheRead / tokens.total : 0,
    activeDays: activeDaySet.size,
    avgResponseMs: mean(durationVals),
    medianResponseMs: median(durationVals),
    avgTtftMs: mean(ttftVals),
    outputTps: durPosSum > 0 ? outNum / (durPosSum / 1000) : null,
    peakHour,
    favoriteModel,
    longestSessionMs,
    mostActiveDay,
    longestStreak: allAct.streaks.longest,
    currentStreak: allAct.streaks.current,
  };

  // ---- windows ----
  const windows = limitRows(db, o.settings, nowMs);

  // ---- attribution ----
  const agentsAttr = attributionAgents(inRange, tokens.total);
  const superMap = { main: { key: 'main', tokens: 0, records: 0 }, subagent: { key: 'subagent', tokens: 0, records: 0 } };
  for (const r of inRange) {
    const e = r.isSubagent ? superMap.subagent : superMap.main;
    e.tokens += r.total;
    e.records += 1;
  }
  const superagents = [superMap.main, superMap.subagent]
    .filter((e) => e.records > 0)
    .sort((a, b2) => b2.tokens - a.tokens || (a.key < b2.key ? -1 : a.key > b2.key ? 1 : 0))
    .map((e) => ({ key: e.key, tokens: e.tokens, records: e.records, share: tokens.total > 0 ? e.tokens / tokens.total : 0 }));
  const projMap = projectMapFor(inRange);
  const projects = [...projMap.values()]
    .sort((a, b2) => b2.tokens - a.tokens || b2.records - a.records || (String(a.projectId) < String(b2.projectId) ? -1 : String(a.projectId) > String(b2.projectId) ? 1 : a.label.localeCompare(b2.label)))
    .map((e) => ({ projectId: e.projectId, label: e.label, path: e.path, tokens: e.tokens, records: e.records, sessions: e.sessions.size, share: tokens.total > 0 ? e.tokens / tokens.total : 0 }));
  const attribution = { models: modelsAttr, agents: agentsAttr, superagents, projects };

  // ---- insights (3-5, [] when no data) ----
  const insights = [];
  if (recordsCount > 0) {
    if (tokens.total > 0) {
      const share = tokens.cacheRead / tokens.total;
      insights.push({ id: 'cache', tone: share >= 0.5 ? 'good' : 'neutral', title: 'Cache reuse', detail: `${fmtPct1(share)} of tokens in this range were cache reads (${fmtN(tokens.cacheRead)} of ${fmtN(tokens.total)}).` });
    }
    if (subagentRecords > 0) {
      insights.push({ id: 'subagents', tone: 'neutral', title: 'Subagent share', detail: `Subagent sessions produced ${fmtPct1(tokens.total > 0 ? subagentTokens.v / tokens.total : 0)} of tokens across ${fmtN(subagentRecords)} of ${fmtN(recordsCount)} responses.` });
    }
    if (errors > 0) {
      insights.push({ id: 'errors', tone: 'warn', title: 'Error responses', detail: `${fmtN(errors)} of ${fmtN(recordsCount)} responses errored (${fmtPct1(errors / recordsCount)}).` });
    }
    if (peakHour) {
      insights.push({ id: 'peak-hour', tone: 'neutral', title: 'Peak hour', detail: `${pad2(peakHour.hour)}:00 is the busiest hour with ${fmtN(peakHour.tokens)} tokens from ${fmtN(peakHour.records)} responses.` });
    }
    if (favoriteModel) {
      insights.push({ id: 'top-model', tone: 'neutral', title: 'Top model', detail: `${favoriteModel.id} accounts for ${fmtPct1(favoriteModel.share)} of tokens (${fmtN(favoriteModel.records)} responses).` });
    }
    const pace = worstPaceRow(windows);
    if (pace && insights.length < 4) insights.push(paceInsight(pace));
    if (insights.length < 5) {
      insights.push(cost === 0
        ? { id: 'cost', tone: 'neutral', title: 'Recorded cost', detail: `$0.00 recorded across ${fmtN(recordsCount)} responses (free or unpriced models).` }
        : { id: 'cost', tone: 'neutral', title: 'Recorded cost', detail: `${fmtUsd(cost)} recorded across ${fmtN(recordsCount)} responses.` });
    }
    if (insights.length < 3) {
      insights.push({ id: 'responses', tone: 'neutral', title: 'Responses', detail: `${fmtN(recordsCount)} responses across ${fmtN(activeDaySet.size)} active days.` });
    }
    if (insights.length < 3) {
      insights.push({ id: 'tokens', tone: 'neutral', title: 'Token total', detail: `${fmtN(tokens.total)} tokens recorded in this range.` });
    }
  }
  const finalInsights = finalizeInsights(recordsCount > 0 ? insights : []);

  return {
    range,
    now: nowMs,
    totals,
    series: { daily, hourly, weekdayHour },
    activity,
    windows,
    attribution,
    insights: finalInsights,
  };
}

// ---------------------------------------------------------------------------
// §4.3 Usage
// ---------------------------------------------------------------------------

function getUsage(db, opts) {
  const o = opts || {};
  const nowMs = resolveNow(o.now);
  const period = typeof o.period === 'string' && PERIODS.has(o.period) ? o.period : '24h';
  const from = period === 'all' ? null : nowMs - (period === '24h' ? 24 : 7 * 24) * HOUR_MS;
  const cfg = resolveWeeklySettings(o.settings);

  const allRecs = loadRecords(db);
  const periodRecs = from === null ? allRecs : allRecs.filter((r) => r.createdAt >= from);

  const limits = limitRows(db, o.settings, nowMs);

  // ---- all 5-hour windows ever, newest first ----
  const computed = computeWindows(allRecs);
  const windows = computed.slice().reverse().map((w) => {
    const models = [...w.models.entries()]
      .map(([id, tk]) => ({ id, tokens: tk }))
      .sort((a, b) => b.tokens - a.tokens || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const agents = [...w.agents.entries()]
      .map(([agent, tk]) => ({ agent, tokens: tk }))
      .sort((a, b) => b.tokens - a.tokens || (a.agent < b.agent ? -1 : a.agent > b.agent ? 1 : 0));
    return {
      id: w.id,
      start: w.start,
      end: w.end,
      tokens: w.tokens,
      requests: w.requests,
      sessions: w.sessionSet.size,
      rootSessions: w.rootSet.size,
      active: nowMs >= w.start && nowMs < w.end,
      topModel: models.length ? models[0].id : '',
      models,
      agents,
    };
  });

  // ---- weekly buckets ever with >=1 record, newest first ----
  const weekMap = new Map();
  for (const r of allRecs) {
    const wb = weekBounds(r.createdAt, cfg.weeklyResetDay, cfg.weeklyResetHour);
    let e = weekMap.get(wb.start);
    if (!e) { e = { start: wb.start, end: wb.end, tokens: 0, requests: 0, sessionSet: new Set(), models: new Map() }; weekMap.set(wb.start, e); }
    e.tokens += r.total;
    e.requests += 1;
    e.sessionSet.add(r.sessionId);
    e.models.set(r.model, (e.models.get(r.model) || 0) + r.total);
  }
  const weeks = [...weekMap.values()]
    .sort((a, b) => b.start - a.start)
    .map((e) => {
      let topModel = '';
      let topTokens = -1;
      for (const [id, tk] of e.models.entries()) {
        if (tk > topTokens || (tk === topTokens && (topModel === '' || id < topModel))) { topModel = id; topTokens = tk; }
      }
      return {
        start: e.start,
        end: e.end,
        tokens: e.tokens,
        requests: e.requests,
        sessions: e.sessionSet.size,
        active: nowMs >= e.start && nowMs < e.end,
        topModel,
      };
    });

  // ---- period attribution ----
  const tokens = zeroTokens();
  let recordedCost = 0;
  let errors = 0;
  for (const r of periodRecs) {
    addTokens(tokens, r.tokens);
    recordedCost += r.cost;
    if (r.hasError) errors += 1;
  }
  const totalTokens = tokens.total;

  // categories: always 4 rows in fixed order
  const cats = {
    subagent: { key: 'subagent', label: 'Subagents', tokens: 0, records: 0 },
    skill: { key: 'skill', label: 'Skills', tokens: 0, records: 0 },
    mcp: { key: 'mcp', label: 'MCP tools', tokens: 0, records: 0 },
    other: { key: 'other', label: 'Other responses', tokens: 0, records: 0 },
  };
  const toolAgg = new Map();
  for (const r of periodRecs) {
    const hasSkill = r.tools.some((t) => t.name === 'skill');
    const hasMcp = r.tools.some((t) => t.category === 'mcp');
    const hit = (c) => { c.tokens += r.total; c.records += 1; };
    if (r.isSubagent) hit(cats.subagent);
    if (hasSkill) hit(cats.skill);
    if (hasMcp) hit(cats.mcp);
    if (!r.isSubagent && !hasSkill && !hasMcp) hit(cats.other);
    const seenInRecord = new Set();
    for (const t of r.tools) {
      let e = toolAgg.get(t.name);
      if (!e) { e = { name: t.name, calls: 0, records: 0, tokens: 0 }; toolAgg.set(t.name, e); }
      e.calls += 1;
      seenInRecord.add(t.name);
    }
    for (const name of seenInRecord) {
      const e = toolAgg.get(name);
      e.records += 1;
      e.tokens += r.total;
    }
  }
  const categories = ['subagent', 'skill', 'mcp', 'other'].map((k) => ({
    key: cats[k].key,
    label: cats[k].label,
    tokens: cats[k].tokens,
    records: cats[k].records,
    share: totalTokens > 0 ? cats[k].tokens / totalTokens : 0,
  }));
  const modelsAttr = attributionModels(periodRecs, totalTokens);
  const agentsAttr = attributionAgents(periodRecs, totalTokens);
  const projMap = projectMapFor(periodRecs);
  const projects = [...projMap.values()]
    .sort((a, b) => b.tokens - a.tokens || b.records - a.records || (String(a.projectId) < String(b.projectId) ? -1 : String(a.projectId) > String(b.projectId) ? 1 : a.label.localeCompare(b.label)))
    .map((e) => ({ projectId: e.projectId, label: e.label, tokens: e.tokens, records: e.records, share: totalTokens > 0 ? e.tokens / totalTokens : 0 }));
  const topTools = [...toolAgg.values()]
    .sort((a, b) => b.records - a.records || b.calls - a.calls || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .slice(0, 8)
    .map((e) => ({ name: e.name, calls: e.calls, records: e.records, tokens: e.tokens, share: totalTokens > 0 ? e.tokens / totalTokens : 0 }));

  const attribution = { categories, agents: agentsAttr, models: modelsAttr, projects, topTools };

  // ---- insights ----
  const insights = [];
  if (periodRecs.length > 0) {
    const pace = worstPaceRow(limits);
    if (pace) insights.push(paceInsight(pace));
    else {
      const row = [limits.day, limits.week, limits.session].find((r) => r && r.budget > 0 && r.pct !== null && r.used > 0);
      if (row) insights.push({ id: 'budget-use', tone: 'neutral', title: `${row.label} budget`, detail: `${fmtPct1(row.pct / 100)} of the ${row.label.toLowerCase()} budget is used (${fmtN(row.used)} of ${fmtN(row.budget)} tokens).` });
    }
    if (topTools.length) {
      const t = topTools[0];
      insights.push({ id: 'top-tool', tone: 'neutral', title: 'Top tool', detail: `${t.name} made ${fmtN(t.calls)} calls across ${fmtN(t.records)} responses (${fmtPct1(totalTokens > 0 ? t.tokens / totalTokens : 0)} of tokens).` });
    }
    if (cats.mcp.records > 0 || cats.skill.records > 0 || cats.subagent.records > 0) {
      insights.push({
        id: 'tooling-mix',
        tone: 'neutral',
        title: 'Tooling mix',
        detail: `Subagents ran in ${fmtN(cats.subagent.records)} responses, MCP tools in ${fmtN(cats.mcp.records)}, and skills in ${fmtN(cats.skill.records)}.`,
      });
    }
    if (totalTokens > 0) {
      const share = tokens.cacheRead / totalTokens;
      insights.push({ id: 'cache', tone: share >= 0.5 ? 'good' : 'neutral', title: 'Cache reuse', detail: `${fmtPct1(share)} of tokens in this period were cache reads (${fmtN(tokens.cacheRead)} of ${fmtN(totalTokens)}).` });
    }
    if (errors > 0) {
      insights.push({ id: 'errors', tone: 'warn', title: 'Error responses', detail: `${fmtN(errors)} of ${fmtN(periodRecs.length)} responses errored (${fmtPct1(errors / periodRecs.length)}).` });
    }
    insights.push(recordedCost === 0
      ? { id: 'cost', tone: 'neutral', title: 'Recorded cost', detail: `$0.00 recorded across ${fmtN(periodRecs.length)} responses (free or unpriced models).` }
      : { id: 'cost', tone: 'neutral', title: 'Recorded cost', detail: `${fmtUsd(recordedCost)} recorded across ${fmtN(periodRecs.length)} responses.` });
    if (insights.length < 3) {
      insights.push({ id: 'responses', tone: 'neutral', title: 'Responses', detail: `${fmtN(periodRecs.length)} responses and ${fmtN(totalTokens)} tokens in this period.` });
    }
  }
  const finalInsights = finalizeInsights(periodRecs.length > 0 ? insights.slice(0, 5) : []);
  if (periodRecs.length > 0 && finalInsights.length > 5) finalInsights.length = 5;

  return {
    period,
    now: nowMs,
    limits,
    windows,
    weeks,
    attribution,
    insights: finalInsights,
    totalTokens,
    recordedCost,
  };
}

// ---------------------------------------------------------------------------
// §4.4 Activity
// ---------------------------------------------------------------------------

function getActivity(db, opts) {
  const o = opts || {};
  const nowMs = resolveNow(o.now);
  const allRecs = loadRecords(db);
  const allPrompts = loadPrompts(db);
  const allAct = buildAllHistoryActivity(allRecs, allPrompts, nowMs);

  const dayMap = new Map();
  const ensureDay = (key) => {
    let acc = dayMap.get(key);
    if (!acc) { acc = { tokens: zeroTokens(), records: 0, sessions: new Set(), prompts: 0, cost: 0, errors: 0, toolCalls: 0 }; dayMap.set(key, acc); }
    return acc;
  };
  for (const r of allRecs) {
    const acc = ensureDay(dateKeyLocal(r.createdAt));
    addTokens(acc.tokens, r.tokens);
    acc.records += 1;
    acc.sessions.add(r.sessionId);
    acc.cost += r.cost;
    if (r.hasError) acc.errors += 1;
    acc.toolCalls += r.tools.length;
  }
  for (const p of allPrompts) ensureDay(dateKeyLocal(p.createdAt)).prompts += 1;

  const daily = allAct.days.map((d) => {
    const acc = dayMap.get(d.date);
    return {
      date: d.date,
      total: acc ? acc.tokens.total : 0,
      tokens: acc ? Object.assign({}, acc.tokens) : zeroTokens(),
      records: acc ? acc.records : 0,
      sessions: acc ? acc.sessions.size : 0,
      prompts: acc ? acc.prompts : 0,
      cost: acc ? acc.cost : 0,
      errors: acc ? acc.errors : 0,
      toolCalls: acc ? acc.toolCalls : 0,
    };
  });

  const hours = [];
  for (let h = 0; h < 24; h++) hours.push({ hour: h, total: 0, records: 0, prompts: 0 });
  const weekdayHour = [];
  for (let wd = 0; wd < 7; wd++) for (let h = 0; h < 24; h++) weekdayHour.push({ weekday: wd, hour: h, total: 0, records: 0 });

  const tokens = zeroTokens();
  let cost = 0;
  let errors = 0;
  let toolCalls = 0;
  const sessionsSet = new Set();
  for (const r of allRecs) {
    addTokens(tokens, r.tokens);
    cost += r.cost;
    if (r.hasError) errors += 1;
    toolCalls += r.tools.length;
    sessionsSet.add(r.sessionId);
    const d = new Date(r.createdAt);
    const h = d.getHours();
    hours[h].total += r.total;
    hours[h].records += 1;
    weekdayHour[d.getDay() * 24 + h].total += r.total;
    weekdayHour[d.getDay() * 24 + h].records += 1;
  }
  for (const p of allPrompts) hours[new Date(p.createdAt).getHours()].prompts += 1;

  let busiestDay = null;
  for (const d of daily) {
    if (d.records <= 0) continue;
    if (!busiestDay || d.total > busiestDay.total || (d.total === busiestDay.total && (d.records > busiestDay.records || (d.records === busiestDay.records && d.date < busiestDay.date)))) {
      busiestDay = { date: d.date, total: d.total, records: d.records };
    }
  }
  let busiestHour = null;
  for (const h of hours) {
    if (h.records <= 0) continue;
    if (!busiestHour || h.total > busiestHour.total || (h.total === busiestHour.total && (h.records > busiestHour.records || (h.records === busiestHour.records && h.hour < busiestHour.hour)))) {
      busiestHour = { hour: h.hour, total: h.total, records: h.records };
    }
  }
  const wdAgg = new Map();
  for (const wh of weekdayHour) {
    if (wh.records <= 0) continue;
    let e = wdAgg.get(wh.weekday);
    if (!e) { e = { weekday: wh.weekday, total: 0, records: 0 }; wdAgg.set(wh.weekday, e); }
    e.total += wh.total;
    e.records += wh.records;
  }
  let busiestWeekday = null;
  for (const w of wdAgg.values()) {
    if (!busiestWeekday || w.total > busiestWeekday.total || (w.total === busiestWeekday.total && (w.records > busiestWeekday.records || (w.records === busiestWeekday.records && w.weekday < busiestWeekday.weekday)))) {
      busiestWeekday = { weekday: w.weekday, total: w.total, records: w.records };
    }
  }

  return {
    now: nowMs,
    daily,
    hours,
    weekdayHour,
    streaks: {
      current: allAct.streaks.current,
      longest: allAct.streaks.longest,
      activeDays: allAct.activeKeySet.size,
      spanDays: allAct.days.length,
      firstDate: allAct.firstDate,
      lastDate: allAct.lastDate,
    },
    peaks: { busiestDay, busiestHour, busiestWeekday },
    totals: {
      tokens,
      total: tokens.total,
      records: allRecs.length,
      sessions: sessionsSet.size,
      prompts: allPrompts.length,
      activeDays: allAct.activeKeySet.size,
      toolCalls,
      cost,
      errors,
    },
  };
}

// ---------------------------------------------------------------------------
// §4.5 Activity day
// ---------------------------------------------------------------------------

function badRequest(message) {
  const err = new Error(message);
  err.code = 'BAD_REQUEST';
  return err;
}

function getActivityDay(db, opts) {
  const o = opts || {};
  const nowMs = resolveNow(o.now);
  const date = o.date;
  const parsed = parseDateKey(date);
  if (!parsed) throw badRequest('Invalid date: expected YYYY-MM-DD');

  const recs = loadRecords(db, parsed.start, parsed.end);
  const prompts = loadPrompts(db, parsed.start, parsed.end);

  const tokens = zeroTokens();
  let cost = 0;
  let errors = 0;
  let toolCalls = 0;
  const sessionsSet = new Set();
  const hourly = [];
  for (let h = 0; h < 24; h++) hourly.push({ hour: h, total: 0, records: 0 });
  const toolAgg = new Map();
  const sessAgg = new Map();

  for (const r of recs) {
    addTokens(tokens, r.tokens);
    cost += r.cost;
    if (r.hasError) errors += 1;
    toolCalls += r.tools.length;
    sessionsSet.add(r.sessionId);
    const h = new Date(r.createdAt).getHours();
    hourly[h].total += r.total;
    hourly[h].records += 1;
    const seen = new Set();
    for (const t of r.tools) {
      let e = toolAgg.get(t.name);
      if (!e) { e = { name: t.name, calls: 0, tokens: 0, records: 0 }; toolAgg.set(t.name, e); }
      e.calls += 1;
      if (!seen.has(t.name)) { seen.add(t.name); e.tokens += r.total; e.records += 1; }
    }
    let s = sessAgg.get(r.sessionId);
    if (!s) {
      s = {
        id: r.sessionId,
        title: r.sessionTitle,
        agent: r.sessionAgent || r.agent || '',
        parentId: r.parentId,
        isSubagent: r.isSubagent,
        project: r.project,
        tokens: zeroTokens(),
        total: 0,
        records: 0,
        startedAt: r.createdAt,
        endedAt: r.createdAt,
      };
      sessAgg.set(r.sessionId, s);
    }
    addTokens(s.tokens, r.tokens);
    s.total += r.total;
    s.records += 1;
    if (r.createdAt < s.startedAt) s.startedAt = r.createdAt;
    if (r.createdAt > s.endedAt) s.endedAt = r.createdAt;
  }

  const totalTokens = tokens.total;
  const models = attributionModels(recs, totalTokens);
  const agents = attributionAgents(recs, totalTokens);
  const projMap = projectMapFor(recs);
  const projects = [...projMap.values()]
    .sort((a, b) => b.tokens - a.tokens || b.records - a.records || a.label.localeCompare(b.label))
    .map((e) => ({ projectId: e.projectId, label: e.label, tokens: e.tokens, records: e.records, share: totalTokens > 0 ? e.tokens / totalTokens : 0 }));
  const tools = [...toolAgg.values()]
    .sort((a, b) => b.calls - a.calls || b.records - a.records || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .slice(0, 8)
    .map((e) => ({ name: e.name, calls: e.calls, tokens: e.tokens, records: e.records }));
  const sessions = [...sessAgg.values()].sort((a, b) => b.total - a.total || b.records - a.records || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  return {
    date,
    now: nowMs,
    totals: {
      tokens,
      total: tokens.total,
      records: recs.length,
      sessions: sessionsSet.size,
      prompts: prompts.length,
      cost,
      errors,
      toolCalls,
    },
    models,
    agents,
    projects,
    tools,
    sessions,
    hourly,
  };
}

// ---------------------------------------------------------------------------
// §4.6 Sessions list / §4.7 Session detail
// ---------------------------------------------------------------------------

function firstNonEmpty(...vals) {
  for (const v of vals) {
    if (v !== null && v !== undefined && String(v) !== '') return String(v);
  }
  return '';
}

function buildSessionsList(db, range, nowMs) {
  const normRange = normalizeRange(range);
  const b = rangeBounds(normRange, nowMs);
  const allRecs = loadRecords(db);
  const inRange = (b.from === null && b.toExclusive === null)
    ? allRecs
    : allRecs.filter((r) => r.createdAt >= b.from && r.createdAt < b.toExclusive);
  const prompts = loadPrompts(db, b.from, b.toExclusive);
  const sessRows = loadSessionRows(db);

  const entries = new Map();
  for (const s of sessRows) {
    const id = String(s.id);
    entries.set(id, {
      id,
      sTitle: s.title === undefined ? null : s.title,
      sSlug: s.slug === undefined ? null : s.slug,
      sProjectId: s.project_id === undefined ? null : s.project_id,
      sProjectName: s.project_name === undefined ? null : s.project_name,
      sProjectPath: s.project_path === undefined ? null : s.project_path,
      sParentId: normParentId(s.parent_id),
      sAgent: s.agent === undefined ? null : s.agent,
      sModel: s.model === undefined ? null : s.model,
      sCreatedAt: s.created_at === null || s.created_at === undefined ? null : int(s.created_at),
      sUpdatedAt: s.updated_at === null || s.updated_at === undefined ? null : int(s.updated_at),
      archived: !!int(s.archived),
      fb: null,
    });
  }
  // Fallback metadata from records (durable history when session rows are missing / sparse)
  for (const r of allRecs) {
    let e = entries.get(r.sessionId);
    if (!e) {
      e = {
        id: r.sessionId,
        sTitle: null, sSlug: null, sProjectId: null, sProjectName: null, sProjectPath: null,
        sParentId: null, sAgent: null, sModel: null, sCreatedAt: null, sUpdatedAt: null, archived: false,
        fb: { title: r.sessionTitle, projectId: r.projectId, projectName: r.projectName, projectPath: r.projectPath, parentId: r.parentId, sessionAgent: r.sessionAgent, firstAgent: r.agent, firstAt: r.createdAt, lastAt: r.createdAt },
      };
      entries.set(r.sessionId, e);
    } else if (!e.fb) {
      e.fb = { title: r.sessionTitle, projectId: r.projectId, projectName: r.projectName, projectPath: r.projectPath, parentId: r.parentId, sessionAgent: r.sessionAgent, firstAgent: r.agent, firstAt: r.createdAt, lastAt: r.createdAt };
    } else {
      e.fb.lastAt = r.createdAt;
    }
  }

  const metrics = new Map();
  for (const r of inRange) {
    let m = metrics.get(r.sessionId);
    if (!m) {
      m = { records: 0, tokens: zeroTokens(), cost: 0, errors: 0, toolCalls: 0, startedAt: r.createdAt, endedAt: r.createdAt, modelTokens: new Map(), agentTokens: new Map() };
      metrics.set(r.sessionId, m);
    }
    m.records += 1;
    addTokens(m.tokens, r.tokens);
    m.cost += r.cost;
    if (r.hasError) m.errors += 1;
    m.toolCalls += r.tools.length;
    if (r.createdAt < m.startedAt) m.startedAt = r.createdAt;
    if (r.createdAt > m.endedAt) m.endedAt = r.createdAt;
    m.modelTokens.set(r.model, (m.modelTokens.get(r.model) || 0) + r.total);
    m.agentTokens.set(r.agent, (m.agentTokens.get(r.agent) || 0) + r.total);
  }

  const promptCounts = new Map();
  for (const p of prompts) {
    if (!p.sessionId) continue;
    promptCounts.set(p.sessionId, (promptCounts.get(p.sessionId) || 0) + 1);
  }

  const list = [];
  for (const e of entries.values()) {
    const m = metrics.get(e.id);
    const hasMetrics = !!m && m.records > 0;
    if (normRange !== 'all' && !hasMetrics) continue;
    const fb = e.fb || {};
    const title = e.sTitle ?? fb.title ?? '';
    const projectId = e.sProjectId ?? fb.projectId ?? '';
    const projectPath = e.sProjectPath ?? fb.projectPath ?? '';
    const projectName = e.sProjectName ?? fb.projectName ?? '';
    const parentId = e.sParentId ?? fb.parentId ?? null;
    const agent = firstNonEmpty(e.sAgent, fb.sessionAgent, fb.firstAgent);
    const createdAt = e.sCreatedAt ?? fb.firstAt ?? 0;
    const updatedAt = e.sUpdatedAt ?? fb.lastAt ?? createdAt;
    const startedAt = hasMetrics ? m.startedAt : null;
    const endedAt = hasMetrics ? m.endedAt : null;
    const models = hasMetrics
      ? [...m.modelTokens.entries()].sort((a, b2) => b2[1] - a[1] || (a[0] < b2[0] ? -1 : a[0] > b2[0] ? 1 : 0)).map((x) => x[0])
      : [];
    const agents = hasMetrics
      ? [...m.agentTokens.entries()].sort((a, b2) => b2[1] - a[1] || (a[0] < b2[0] ? -1 : a[0] > b2[0] ? 1 : 0)).map((x) => x[0])
      : [];
    list.push({
      id: e.id,
      title: String(title),
      slug: e.sSlug === null || e.sSlug === undefined ? '' : String(e.sSlug),
      projectId: String(projectId),
      project: projectLabel(projectName, projectPath),
      path: String(projectPath),
      parentId: parentId === null ? null : String(parentId),
      isSubagent: parentId !== null,
      agent,
      model: e.sModel === null || e.sModel === undefined ? null : String(e.sModel),
      createdAt,
      updatedAt,
      archived: !!e.archived,
      startedAt,
      endedAt,
      durationMs: hasMetrics ? m.endedAt - m.startedAt : null,
      records: hasMetrics ? m.records : 0,
      prompts: promptCounts.get(e.id) || 0,
      tokens: hasMetrics ? Object.assign({}, m.tokens) : zeroTokens(),
      total: hasMetrics ? m.tokens.total : 0,
      cost: hasMetrics ? m.cost : 0,
      errors: hasMetrics ? m.errors : 0,
      toolCalls: hasMetrics ? m.toolCalls : 0,
      models,
      agents,
      active: endedAt !== null && (nowMs - endedAt) < ACTIVE_WINDOW_MS,
    });
  }
  return list;
}

function sortSessionList(list, sort) {
  const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  if (sort === 'title') {
    list.sort((a, b) => cmpStr(a.title.toLowerCase(), b.title.toLowerCase()) || cmpStr(a.id, b.id));
    return;
  }
  const numVal = (s) => {
    switch (sort) {
      case 'tokens': return s.total;
      case 'duration': return s.durationMs;
      case 'messages': return s.records;
      case 'prompts': return s.prompts;
      case 'errors': return s.errors;
      default: return s.endedAt ?? s.updatedAt ?? s.createdAt ?? 0;
    }
  };
  list.sort((a, b) => {
    const va = numVal(a);
    const vb = numVal(b);
    const na = va === null || va === undefined;
    const nb = vb === null || vb === undefined;
    if (na && !nb) return 1;
    if (!na && nb) return -1;
    if (!na && !nb && va !== vb) return vb - va;
    if (sort === 'messages' && a.total !== b.total) return b.total - a.total;
    return cmpStr(a.id, b.id);
  });
}

function getSessions(db, opts) {
  const o = opts || {};
  const nowMs = resolveNow(o.now);
  const range = normalizeRange(o.range);
  const sort = typeof o.sort === 'string' && SORTS.has(o.sort) ? o.sort : 'recent';
  const filter = o.filter === 'root' || o.filter === 'subagent' ? o.filter : 'all';
  const project = o.project === undefined || o.project === null ? 'all' : String(o.project);
  const q = str(o.q).trim().toLowerCase();

  let list = buildSessionsList(db, range, nowMs);
  if (filter === 'root') list = list.filter((s) => !s.isSubagent);
  else if (filter === 'subagent') list = list.filter((s) => s.isSubagent);
  if (project !== '' && project !== 'all') list = list.filter((s) => s.projectId === project);
  if (q) {
    list = list.filter((s) => {
      const hay = [s.title, s.id, s.agent, s.project, ...s.models].join('\n').toLowerCase();
      return hay.includes(q);
    });
  }
  sortSessionList(list, sort);
  return { now: nowMs, range, total: list.length, sessions: list };
}

function getSessionDetail(db, opts) {
  const o = opts || {};
  const nowMs = resolveNow(o.now);
  const id = o.id === undefined || o.id === null ? '' : String(o.id);
  if (!id) return null;
  const all = buildSessionsList(db, 'all', nowMs);
  const found = all.find((s) => s.id === id);
  if (!found) return null;

  const children = all
    .filter((s) => s.parentId === id)
    .map((s) => ({ id: s.id, title: s.title, agent: s.agent, total: s.total, records: s.records, startedAt: s.startedAt, endedAt: s.endedAt }))
    .sort((a, b) => b.total - a.total || b.records - a.records || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const session = Object.assign({}, found, { children });

  let parent = null;
  if (found.parentId !== null) {
    const p = all.find((s) => s.id === found.parentId);
    parent = { id: found.parentId, title: p ? p.title : '' };
  }

  const recs = loadRecords(db).filter((r) => r.sessionId === id);
  const records = recs.map((r) => ({
    id: r.id,
    createdAt: r.createdAt,
    completedAt: r.completedAt,
    durationMs: r.durationMs,
    ttftMs: r.ttftMs,
    agent: r.agent,
    model: r.model,
    variant: r.variant,
    provider: r.provider,
    tokens: Object.assign({}, r.tokens),
    total: r.total,
    cost: r.cost,
    finish: r.finish,
    hasError: r.hasError,
    errorType: r.errorType,
    tools: r.tools.map(publicTool),
    outputTps: recordOutputTps(r),
  }));

  const promptTimes = loadPrompts(db).filter((p) => p.sessionId === id).map((p) => p.createdAt);
  const models = attributionModels(recs, found.total);
  const agents = attributionAgents(recs, found.total);
  const toolMap = new Map();
  for (const r of recs) {
    for (const t of r.tools) toolMap.set(t.name, (toolMap.get(t.name) || 0) + 1);
  }
  const tools = [...toolMap.entries()]
    .map(([name, calls]) => ({ name, calls }))
    .sort((a, b) => b.calls - a.calls || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  return {
    now: nowMs,
    session,
    parent,
    records,
    models,
    agents,
    tools,
    totals: {
      tokens: Object.assign({}, found.tokens),
      total: found.total,
      records: found.records,
      prompts: promptTimes.length,
      cost: found.cost,
      errors: found.errors,
      toolCalls: found.toolCalls,
    },
    promptTimes,
  };
}

// ---------------------------------------------------------------------------
// §4.8 Models
// ---------------------------------------------------------------------------

function getModels(db, opts) {
  const o = opts || {};
  const nowMs = resolveNow(o.now);
  const range = normalizeRange(o.range);
  const b = rangeBounds(range, nowMs);
  const recs = loadRecords(db, b.from, b.toExclusive);
  const hasBounds = b.from !== null || b.toExclusive !== null;
  const rangeRecs = hasBounds ? recs : recs;

  const tokens = zeroTokens();
  let cost = 0;
  let errors = 0;
  const modelMap = new Map();
  const agentMap = new Map();
  const variantMap = new Map();
  const finishMap = new Map();
  const dailyMap = new Map();

  for (const r of recs) {
    addTokens(tokens, r.tokens);
    cost += r.cost;
    if (r.hasError) errors += 1;

    let m = modelMap.get(r.model);
    if (!m) {
      m = {
        id: r.model, providerCounts: new Map(), tokens: zeroTokens(), records: 0, sessions: new Set(), cost: 0,
        durationSum: 0, durationCount: 0, ttftSum: 0, ttftCount: 0, outNum: 0, durPosSum: 0, cacheRead: 0,
        firstAt: r.createdAt, lastAt: r.createdAt, variants: new Map(),
      };
      modelMap.set(r.model, m);
    }
    addTokens(m.tokens, r.tokens);
    m.records += 1;
    m.sessions.add(r.sessionId);
    m.cost += r.cost;
    m.providerCounts.set(r.provider, (m.providerCounts.get(r.provider) || 0) + 1);
    if (r.durationMs !== null) {
      m.durationSum += r.durationMs;
      m.durationCount += 1;
      if (r.durationMs > 0) { m.durPosSum += r.durationMs; m.outNum += r.tokens.output + r.tokens.reasoning; }
    }
    if (r.ttftMs !== null) { m.ttftSum += r.ttftMs; m.ttftCount += 1; }
    m.cacheRead += r.tokens.cacheRead;
    if (r.createdAt < m.firstAt) m.firstAt = r.createdAt;
    if (r.createdAt > m.lastAt) m.lastAt = r.createdAt;
    let v = m.variants.get(r.variant);
    if (!v) { v = { variant: r.variant, total: 0, records: 0 }; m.variants.set(r.variant, v); }
    v.total += r.total;
    v.records += 1;

    let a = agentMap.get(r.agent);
    if (!a) { a = { agent: r.agent, tokens: zeroTokens(), records: 0, durationSum: 0, durationCount: 0, ttftSum: 0, ttftCount: 0, outNum: 0, durPosSum: 0, errors: 0, sessions: new Set() }; agentMap.set(r.agent, a); }
    addTokens(a.tokens, r.tokens);
    a.records += 1;
    a.sessions.add(r.sessionId);
    if (r.durationMs !== null) { a.durationSum += r.durationMs; a.durationCount += 1; if (r.durationMs > 0) { a.durPosSum += r.durationMs; a.outNum += r.tokens.output + r.tokens.reasoning; } }
    if (r.ttftMs !== null) { a.ttftSum += r.ttftMs; a.ttftCount += 1; }
    if (r.hasError) a.errors += 1;

    const vkey = `${r.model}\u0000${r.variant}`;
    let vv = variantMap.get(vkey);
    if (!vv) { vv = { id: r.model, variant: r.variant, total: 0, records: 0 }; variantMap.set(vkey, vv); }
    vv.total += r.total;
    vv.records += 1;

    let f = finishMap.get(r.finish);
    if (!f) { f = { finish: r.finish, count: 0, total: 0, errors: 0 }; finishMap.set(r.finish, f); }
    f.count += 1;
    f.total += r.total;
    if (r.hasError) f.errors += 1;

    const dkey = dateKeyLocal(r.createdAt);
    let d = dailyMap.get(dkey);
    if (!d) { d = { total: 0, byModel: new Map() }; dailyMap.set(dkey, d); }
    d.total += r.total;
    d.byModel.set(r.model, (d.byModel.get(r.model) || 0) + r.total);
  }

  const grandTotal = tokens.total;
  const models = [...modelMap.values()]
    .sort((a, b2) => b2.tokens.total - a.tokens.total || b2.records - a.records || (a.id < b2.id ? -1 : a.id > b2.id ? 1 : 0))
    .map((m) => {
      let provider = 'unknown';
      let best = -1;
      for (const [p2, c] of m.providerCounts.entries()) {
        if (c > best || (c === best && (p2 < provider || provider === 'unknown'))) { provider = p2; best = c; }
      }
      const variants = [...m.variants.values()]
        .sort((a, b2) => b2.total - a.total || b2.records - a.records || (a.variant < b2.variant ? -1 : a.variant > b2.variant ? 1 : 0))
        .map((v) => ({ variant: v.variant, total: v.total, records: v.records, share: m.tokens.total > 0 ? v.total / m.tokens.total : 0 }));
      return {
        id: m.id,
        provider,
        tokens: Object.assign({}, m.tokens),
        total: m.tokens.total,
        share: grandTotal > 0 ? m.tokens.total / grandTotal : 0,
        records: m.records,
        sessions: m.sessions.size,
        cost: m.cost,
        avgDurationMs: m.durationCount ? m.durationSum / m.durationCount : null,
        avgTtftMs: m.ttftCount ? m.ttftSum / m.ttftCount : null,
        outputTps: m.durPosSum > 0 ? m.outNum / (m.durPosSum / 1000) : null,
        cacheHitRate: m.tokens.total > 0 ? m.cacheRead / m.tokens.total : 0,
        firstAt: m.firstAt,
        lastAt: m.lastAt,
        variants,
      };
    });

  const dayList = enumerateDays(range, nowMs, recs.length ? recs[0].createdAt : null);
  const dailyByModel = dayList.map((d) => {
    const acc = dailyMap.get(d.key);
    const byModel = {};
    if (acc) {
      for (const [id, tk] of acc.byModel.entries()) byModel[id] = tk;
    }
    return { date: d.key, total: acc ? acc.total : 0, byModel };
  });

  const tokenMix = {
    input: tokens.input,
    output: tokens.output,
    reasoning: tokens.reasoning,
    cacheRead: tokens.cacheRead,
    cacheWrite: tokens.cacheWrite,
  };

  const agents = [...agentMap.values()]
    .sort((a, b2) => b2.tokens.total - a.tokens.total || b2.records - a.records || (a.agent < b2.agent ? -1 : a.agent > b2.agent ? 1 : 0))
    .map((a) => ({
      agent: a.agent,
      tokens: Object.assign({}, a.tokens),
      total: a.tokens.total,
      records: a.records,
      share: grandTotal > 0 ? a.tokens.total / grandTotal : 0,
      avgDurationMs: a.durationCount ? a.durationSum / a.durationCount : null,
      avgTtftMs: a.ttftCount ? a.ttftSum / a.ttftCount : null,
      outputTps: a.durPosSum > 0 ? a.outNum / (a.durPosSum / 1000) : null,
      errors: a.errors,
      sessions: a.sessions.size,
    }));

  const byVariant = [...variantMap.values()]
    .sort((a, b2) => b2.total - a.total || b2.records - a.records || (a.id < b2.id ? -1 : a.id > b2.id ? 1 : a.variant < b2.variant ? -1 : a.variant > b2.variant ? 1 : 0))
    .map((v) => ({ id: v.id, variant: v.variant, total: v.total, records: v.records, share: grandTotal > 0 ? v.total / grandTotal : 0 }));

  const finishReasons = [...finishMap.values()]
    .sort((a, b2) => b2.count - a.count || (a.finish < b2.finish ? -1 : a.finish > b2.finish ? 1 : 0))
    .map((f) => ({ finish: f.finish, count: f.count, total: f.total, errors: f.errors }));

  return {
    range,
    now: nowMs,
    models,
    dailyByModel,
    tokenMix,
    byAgent: agents,
    byVariant,
    finishReasons,
    totals: { tokens: Object.assign({}, tokens), total: tokens.total, records: rangeRecs.length, cost, errors },
  };
}

// ---------------------------------------------------------------------------
// §4.9 Tools
// ---------------------------------------------------------------------------

function getTools(db, opts) {
  const o = opts || {};
  const nowMs = resolveNow(o.now);
  const range = normalizeRange(o.range);
  const b = rangeBounds(range, nowMs);
  const recs = loadRecords(db, b.from, b.toExclusive);

  let toolCalls = 0;
  let recordsWithTools = 0;
  let recErrors = 0;
  let totalTokens = 0;
  const toolMap = new Map();
  const catCalls = new Map();
  const skillMap = new Map();
  const mcpMap = new Map();
  const agentMap = new Map();
  const superMap = new Map();
  const dayCallMap = new Map();

  for (const r of recs) {
    totalTokens += r.total;
    const dkey = dateKeyLocal(r.createdAt);
    let dc = dayCallMap.get(dkey);
    if (!dc) { dc = { calls: 0, errors: 0 }; dayCallMap.set(dkey, dc); }
    if (r.hasError) recErrors += 1;
    const n = r.tools.length;
    toolCalls += n;
    dc.calls += n;
    if (n > 0) recordsWithTools += 1;

    const seenNames = new Set();
    const seenSkills = new Set();
    const seenMcp = new Set();
    for (const t of r.tools) {
      let te = toolMap.get(t.name);
      if (!te) { te = { name: t.name, catCounts: new Map(), calls: 0, errors: 0, running: 0, records: 0, tokens: 0, sessions: new Set() }; toolMap.set(t.name, te); }
      te.calls += 1;
      if (t.status === 'error') { te.errors += 1; dc.errors += 1; }
      if (t.status === 'running') te.running += 1;
      te.catCounts.set(t.category, (te.catCounts.get(t.category) || 0) + 1);
      catCalls.set(t.category, (catCalls.get(t.category) || 0) + 1);
      seenNames.add(t.name);
      if (t.name === 'skill' && typeof t.skill === 'string' && t.skill) {
        seenSkills.add(t.skill);
        let se = skillMap.get(t.skill);
        if (!se) { se = { name: t.skill, calls: 0, tokens: 0, records: 0 }; skillMap.set(t.skill, se); }
        se.calls += 1;
      }
      if (t.category === 'mcp') {
        seenMcp.add(t.name);
        let me = mcpMap.get(t.name);
        if (!me) { me = { name: t.name, calls: 0, tokens: 0, records: 0 }; mcpMap.set(t.name, me); }
        me.calls += 1;
      }
    }
    for (const name of seenNames) { const te = toolMap.get(name); te.records += 1; te.tokens += r.total; te.sessions.add(r.sessionId); }
    for (const sk of seenSkills) { const se = skillMap.get(sk); se.records += 1; se.tokens += r.total; }
    for (const nm of seenMcp) { const me = mcpMap.get(nm); me.records += 1; me.tokens += r.total; }

    const agentKey = r.agent || 'unknown';
    let ae = agentMap.get(agentKey);
    if (!ae) {
      ae = { agent: agentKey, tokens: zeroTokens(), records: 0, durationSum: 0, durationCount: 0, ttftSum: 0, ttftCount: 0, outNum: 0, durPosSum: 0, errors: 0, toolCalls: 0, sessions: new Set() };
      agentMap.set(agentKey, ae);
    }
    addTokens(ae.tokens, r.tokens);
    ae.records += 1;
    ae.toolCalls += n;
    ae.sessions.add(r.sessionId);
    if (r.hasError) ae.errors += 1;
    if (r.durationMs !== null) {
      ae.durationSum += r.durationMs;
      ae.durationCount += 1;
      if (r.durationMs > 0) { ae.durPosSum += r.durationMs; ae.outNum += r.tokens.output + r.tokens.reasoning; }
    }
    if (r.ttftMs !== null) { ae.ttftSum += r.ttftMs; ae.ttftCount += 1; }

    const sk = r.isSubagent ? 'subagent' : 'main';
    let su = superMap.get(sk);
    if (!su) {
      su = { key: sk, total: 0, records: 0, durationSum: 0, durationCount: 0, outNum: 0, durPosSum: 0, toolCalls: 0, sessions: new Set() };
      superMap.set(sk, su);
    }
    su.total += r.total;
    su.records += 1;
    su.toolCalls += n;
    su.sessions.add(r.sessionId);
    if (r.durationMs !== null) {
      su.durationSum += r.durationMs;
      su.durationCount += 1;
      if (r.durationMs > 0) { su.durPosSum += r.durationMs; su.outNum += r.tokens.output + r.tokens.reasoning; }
    }
  }

  const tools = [...toolMap.values()]
    .map((te) => {
      let category = 'other';
      let best = -1;
      for (const [c, cnt] of te.catCounts.entries()) {
        if (cnt > best || (cnt === best && c < category)) { category = c; best = cnt; }
      }
      return {
        name: te.name,
        category,
        calls: te.calls,
        errors: te.errors,
        running: te.running,
        records: te.records,
        tokens: te.tokens,
        shareCalls: toolCalls > 0 ? te.calls / toolCalls : 0,
        shareTokens: totalTokens > 0 ? te.tokens / totalTokens : 0,
        sessions: te.sessions.size,
      };
    })
    .sort((a, b2) => b2.calls - a.calls || (a.name < b2.name ? -1 : a.name > b2.name ? 1 : 0));

  const categories = [...catCalls.entries()]
    .filter(([, calls]) => calls > 0)
    .map(([category, calls]) => ({ category, calls, share: toolCalls > 0 ? calls / toolCalls : 0 }))
    .sort((a, b2) => b2.calls - a.calls || (a.category < b2.category ? -1 : a.category > b2.category ? 1 : 0));

  const agents = [...agentMap.values()]
    .sort((a, b2) => b2.tokens.total - a.tokens.total || b2.records - a.records || (a.agent < b2.agent ? -1 : a.agent > b2.agent ? 1 : 0))
    .map((a) => ({
      agent: a.agent,
      tokens: Object.assign({}, a.tokens),
      total: a.tokens.total,
      records: a.records,
      share: totalTokens > 0 ? a.tokens.total / totalTokens : 0,
      avgDurationMs: a.durationCount ? a.durationSum / a.durationCount : null,
      avgTtftMs: a.ttftCount ? a.ttftSum / a.ttftCount : null,
      outputTps: a.durPosSum > 0 ? a.outNum / (a.durPosSum / 1000) : null,
      errors: a.errors,
      toolsPerRecord: a.records > 0 ? a.toolCalls / a.records : 0,
      sessions: a.sessions.size,
    }));

  const superagents = [...superMap.values()]
    .sort((a, b2) => b2.total - a.total || (a.key < b2.key ? -1 : a.key > b2.key ? 1 : 0))
    .map((s) => ({
      key: s.key,
      total: s.total,
      records: s.records,
      share: totalTokens > 0 ? s.total / totalTokens : 0,
      avgDurationMs: s.durationCount ? s.durationSum / s.durationCount : null,
      outputTps: s.durPosSum > 0 ? s.outNum / (s.durPosSum / 1000) : null,
      sessions: s.sessions.size,
      toolsPerRecord: s.records > 0 ? s.toolCalls / s.records : 0,
    }));

  const skills = [...skillMap.values()]
    .sort((a, b2) => b2.calls - a.calls || (a.name < b2.name ? -1 : a.name > b2.name ? 1 : 0))
    .map((s) => ({ name: s.name, calls: s.calls, tokens: s.tokens, records: s.records }));
  const mcp = [...mcpMap.values()]
    .sort((a, b2) => b2.calls - a.calls || (a.name < b2.name ? -1 : a.name > b2.name ? 1 : 0))
    .map((s) => ({ name: s.name, calls: s.calls, tokens: s.tokens, records: s.records }));

  const days = enumerateDays(range, nowMs, recs.length ? recs[0].createdAt : null);
  const dailyCalls = days.map((d) => {
    const acc = dayCallMap.get(d.key);
    return { date: d.key, calls: acc ? acc.calls : 0, errors: acc ? acc.errors : 0 };
  });

  return {
    range,
    now: nowMs,
    totals: {
      toolCalls,
      records: recs.length,
      recordsWithTools,
      avgToolsPerRecord: recs.length > 0 ? toolCalls / recs.length : 0,
      errors: recErrors,
    },
    tools,
    categories,
    agents,
    superagents,
    skills,
    mcp,
    dailyCalls,
  };
}

// ---------------------------------------------------------------------------
// §4.10 Records explorer
// ---------------------------------------------------------------------------

const RECORD_SORTS = new Set(['createdAt', 'tokens', 'duration', 'output', 'ttft', 'tools']);

function clampInt(v, min, max, dflt) {
  if (v === undefined || v === null || String(v).trim() === '') return dflt;
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function normalizeRecordsQuery(query) {
  const qq = query && typeof query === 'object' ? query : {};
  const rawDate = typeof qq.date === 'string' ? qq.date.trim() : '';
  const dateInfo = rawDate ? parseDateKey(rawDate) : null; // invalid date is ignored (falls back to range)
  const range = normalizeRange(typeof qq.range === 'string' ? qq.range.trim() : qq.range);
  const errorsRaw = qq.errors;
  const errorsOnly = errorsRaw === true || errorsRaw === 1 || errorsRaw === '1' ||
    (typeof errorsRaw === 'string' && errorsRaw.trim().toLowerCase() === 'true');
  const sortRaw = typeof qq.sort === 'string' ? qq.sort.trim() : '';
  const sort = RECORD_SORTS.has(sortRaw) ? sortRaw : 'createdAt';
  const dirRaw = typeof qq.dir === 'string' ? qq.dir.trim().toLowerCase() : '';
  const dir = dirRaw === 'asc' ? 'asc' : 'desc';
  return {
    range,
    dateInfo,
    dateKey: dateInfo ? rawDate : null,
    q: str(qq.q).trim().toLowerCase(),
    agent: str(qq.agent).trim(),
    project: str(qq.project).trim(),
    model: str(qq.model).trim(),
    finish: str(qq.finish).trim(),
    errorsOnly,
    session: str(qq.session).trim(),
    sort,
    dir,
    pageRaw: clampInt(qq.page, 1, Number.MAX_SAFE_INTEGER, 1),
    pageSize: clampInt(qq.pageSize, 1, 200, 50),
  };
}

function recordBounds(f, nowMs) {
  if (f.dateInfo) return { from: f.dateInfo.start, toExclusive: f.dateInfo.end };
  const b = rangeBounds(f.range, nowMs);
  return { from: b.from, toExclusive: b.toExclusive };
}

function applyRecordFilters(recs, f) {
  const q = f.q;
  return recs.filter((r) => {
    if (f.errorsOnly && !r.hasError) return false;
    if (f.agent && r.agent !== f.agent) return false;
    if (f.project && r.projectId !== f.project) return false;
    if (f.model && r.model !== f.model) return false;
    if (f.finish && r.finish !== f.finish) return false;
    if (f.session && r.sessionId !== f.session) return false;
    if (q) {
      const hay = [
        r.id, r.sessionId, r.sessionTitle, r.project, r.agent, r.sessionAgent,
        r.model, r.finish, ...r.tools.map((t) => t.name),
      ].join('\n').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function recordSortValue(r, sort) {
  switch (sort) {
    case 'tokens': return r.total;
    case 'duration': return r.durationMs;
    case 'output': return r.tokens.output + r.tokens.reasoning;
    case 'ttft': return r.ttftMs;
    case 'tools': return r.tools.length;
    default: return r.createdAt;
  }
}

function compareRecordRows(a, b, sort, dir) {
  const av = recordSortValue(a, sort);
  const bv = recordSortValue(b, sort);
  const an = av === null || av === undefined;
  const bn = bv === null || bv === undefined;
  if (an !== bn) return an ? 1 : -1; // NULLs last in both directions
  if (!an && av !== bv) return dir === 'asc' ? av - bv : bv - av;
  if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// Facets are computed over the whole ledger (unfiltered) per CONTRACT §4.10.
function computeRecordFacets(db) {
  const agents = new Map();
  const projects = new Map();
  const models = new Map();
  const finishes = new Map();
  let rows = [];
  try {
    if (hasTable(db, 'records')) {
      const sql = hasTable(db, 'sessions')
        ? `SELECT CASE WHEN r.agent IS NOT NULL AND r.agent <> '' THEN r.agent ELSE 'unknown' END AS agent,
             COALESCE(s.project_id, r.project_id) AS project_id,
             COALESCE(s.project_name, r.project_name) AS project_name,
             COALESCE(s.project_path, r.project_path) AS project_path,
             CASE WHEN r.model IS NOT NULL AND r.model <> '' THEN r.model ELSE 'unknown' END AS model,
             CASE WHEN r.finish IS NOT NULL AND r.finish <> '' THEN r.finish WHEN r.has_error = 1 THEN 'error' ELSE 'incomplete' END AS finish
           FROM records r LEFT JOIN sessions s ON s.id = r.session_id`
        : `SELECT CASE WHEN agent IS NOT NULL AND agent <> '' THEN agent ELSE 'unknown' END AS agent,
             project_id, project_name, project_path,
             CASE WHEN model IS NOT NULL AND model <> '' THEN model ELSE 'unknown' END AS model,
             CASE WHEN finish IS NOT NULL AND finish <> '' THEN finish WHEN has_error = 1 THEN 'error' ELSE 'incomplete' END AS finish
           FROM records`;
      rows = db.prepare(sql).all();
    }
  } catch {
    rows = [];
  }
  for (const row of rows) {
    const agent = str(row.agent) || 'unknown';
    agents.set(agent, (agents.get(agent) || 0) + 1);
    const model = str(row.model) || 'unknown';
    models.set(model, (models.get(model) || 0) + 1);
    const finish = str(row.finish) || 'incomplete';
    finishes.set(finish, (finishes.get(finish) || 0) + 1);
    const pid = str(row.project_id);
    let p = projects.get(pid);
    if (!p) {
      p = { value: pid, label: projectLabel(row.project_name, row.project_path), count: 0 };
      projects.set(pid, p);
    } else if (!p.label) {
      p.label = projectLabel(row.project_name, row.project_path);
    }
    p.count += 1;
  }
  const byCount = (a, b) => b.count - a.count || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0);
  return {
    agents: [...agents.entries()].filter(([, c]) => c > 0).map(([value, count]) => ({ value, count })).sort(byCount),
    projects: [...projects.values()].filter((p) => p.count > 0).sort(byCount),
    models: [...models.entries()].filter(([, c]) => c > 0).map(([value, count]) => ({ value, count })).sort(byCount),
    finishes: [...finishes.entries()].filter(([, c]) => c > 0).map(([value, count]) => ({ value, count })).sort(byCount),
  };
}

function toRecordRow(r) {
  return {
    id: r.id,
    sessionId: r.sessionId,
    sessionTitle: r.sessionTitle,
    projectId: r.projectId,
    project: r.project,
    path: r.projectPath,
    sessionAgent: r.sessionAgent,
    agent: r.agent,
    isSubagent: r.isSubagent,
    model: r.model,
    variant: r.variant,
    provider: r.provider,
    createdAt: r.createdAt,
    completedAt: r.completedAt,
    durationMs: r.durationMs,
    ttftMs: r.ttftMs,
    tokens: Object.assign({}, r.tokens),
    total: r.total,
    cost: r.cost,
    finish: r.finish,
    hasError: r.hasError,
    errorType: r.errorType,
    tools: r.tools.map((t) => {
      const o = { name: t.name, status: t.status, category: t.category };
      if (t.skill) o.skill = t.skill;
      return o;
    }),
    outputTps: recordOutputTps(r),
  };
}

function getRecords(db, opts) {
  const o = opts || {};
  const nowMs = resolveNow(o.now);
  const f = normalizeRecordsQuery(o.query);
  const bounds = recordBounds(f, nowMs);
  const inBounds = loadRecords(db, bounds.from, bounds.toExclusive);
  const matched = applyRecordFilters(inBounds, f);

  const tokens = zeroTokens();
  let cost = 0;
  let errors = 0;
  const durationVals = [];
  for (const r of matched) {
    addTokens(tokens, r.tokens);
    cost += r.cost;
    if (r.hasError) errors += 1;
    if (r.durationMs !== null) durationVals.push(r.durationMs);
  }
  const filteredTotals = {
    tokens,
    total: tokens.total,
    records: matched.length,
    cost,
    errors,
    avgDurationMs: mean(durationVals),
  };

  matched.sort((a, b) => compareRecordRows(a, b, f.sort, f.dir));
  const total = matched.length;
  const totalPages = Math.max(1, Math.ceil(total / f.pageSize));
  const page = Math.min(Math.max(1, f.pageRaw), totalPages);
  const start = (page - 1) * f.pageSize;
  const records = matched.slice(start, start + f.pageSize).map(toRecordRow);

  return {
    now: nowMs,
    page,
    pageSize: f.pageSize,
    total,
    totalPages,
    filteredTotals,
    records,
    facets: computeRecordFacets(db),
  };
}

// ---------------------------------------------------------------------------
// §4.11 Export (CSV / JSON)
// ---------------------------------------------------------------------------

const EXPORT_TYPES = new Set(['records', 'daily', 'sessions']);

const RECORDS_EXPORT_COLUMNS = [
  'id', 'session_id', 'session_title', 'project', 'path', 'agent', 'session_agent', 'is_subagent',
  'model', 'variant', 'provider', 'created_at', 'completed_at', 'duration_ms', 'ttft_ms',
  'tokens_input', 'tokens_output', 'tokens_reasoning', 'tokens_cache_read', 'tokens_cache_write', 'tokens_total',
  'cost', 'finish', 'has_error', 'error_type', 'tool_count', 'tools', 'output_tps',
];
const DAILY_EXPORT_COLUMNS = [
  'date', 'tokens_input', 'tokens_output', 'tokens_reasoning', 'tokens_cache_read', 'tokens_cache_write',
  'tokens_total', 'records', 'sessions', 'prompts', 'cost', 'errors', 'tool_calls',
];
const SESSIONS_EXPORT_COLUMNS = [
  'id', 'title', 'project', 'path', 'parent_id', 'is_subagent', 'agent', 'models', 'records', 'prompts',
  'tokens_input', 'tokens_output', 'tokens_reasoning', 'tokens_cache_read', 'tokens_cache_write', 'tokens_total',
  'cost', 'errors', 'tool_calls', 'started_at', 'ended_at', 'duration_ms', 'created_at', 'updated_at', 'archived',
];

function round6(n) {
  return Number.isFinite(n) ? Math.round(n * 1e6) / 1e6 : null;
}

function isoMs(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n)) return '';
  return new Date(Math.trunc(n)).toISOString();
}

function isoNullable(ms) {
  if (ms === null || ms === undefined) return null;
  const n = Number(ms);
  if (!Number.isFinite(n)) return null;
  return new Date(Math.trunc(n)).toISOString();
}

function csvEscape(v) {
  if (v === null || v === undefined) return '';
  let s;
  if (typeof v === 'boolean') s = v ? '1' : '0';
  else if (typeof v === 'number') {
    if (!Number.isFinite(v)) return '';
    s = String(v);
  } else s = String(v);
  if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function toCsv(columns, rows) {
  const lines = [columns.join(',')];
  for (const row of rows) lines.push(columns.map((c) => csvEscape(row[c])).join(','));
  return lines.join('\r\n') + '\r\n';
}

function exportRecordRow(r) {
  const tps = recordOutputTps(r);
  return {
    id: r.id,
    sessionId: r.sessionId,
    sessionTitle: r.sessionTitle,
    projectId: r.projectId,
    project: r.project,
    path: r.projectPath,
    sessionAgent: r.sessionAgent,
    agent: r.agent,
    isSubagent: r.isSubagent,
    model: r.model,
    variant: r.variant,
    provider: r.provider,
    createdAt: isoMs(r.createdAt),
    completedAt: isoNullable(r.completedAt),
    durationMs: r.durationMs,
    ttftMs: r.ttftMs,
    tokens: Object.assign({}, r.tokens),
    total: r.total,
    cost: r.cost,
    finish: r.finish,
    hasError: r.hasError,
    errorType: r.errorType,
    toolCount: r.tools.length,
    tools: r.tools.map((t) => {
      const o = { name: t.name, status: t.status, category: t.category };
      if (t.skill) o.skill = t.skill;
      return o;
    }),
    outputTps: tps === null ? null : round6(tps),
  };
}

function recordCsvRow(j) {
  return {
    id: j.id,
    session_id: j.sessionId,
    session_title: j.sessionTitle,
    project: j.project,
    path: j.path,
    agent: j.agent,
    session_agent: j.sessionAgent,
    is_subagent: j.isSubagent ? 1 : 0,
    model: j.model,
    variant: j.variant,
    provider: j.provider,
    created_at: j.createdAt,
    completed_at: j.completedAt,
    duration_ms: j.durationMs,
    ttft_ms: j.ttftMs,
    tokens_input: j.tokens.input,
    tokens_output: j.tokens.output,
    tokens_reasoning: j.tokens.reasoning,
    tokens_cache_read: j.tokens.cacheRead,
    tokens_cache_write: j.tokens.cacheWrite,
    tokens_total: j.tokens.total,
    cost: j.cost,
    finish: j.finish,
    has_error: j.hasError ? 1 : 0,
    error_type: j.errorType,
    tool_count: j.toolCount,
    tools: JSON.stringify(j.tools),
    output_tps: j.outputTps,
  };
}

// Daily export ignores all filters: contiguous local days from first activity through today.
function buildDailyExportRows(db, nowMs) {
  const allRecs = loadRecords(db);
  const allPrompts = loadPrompts(db);
  if (!allRecs.length && !allPrompts.length) return [];
  let earliest = null;
  for (const r of allRecs) if (earliest === null || r.createdAt < earliest) earliest = r.createdAt;
  for (const p of allPrompts) if (earliest === null || p.createdAt < earliest) earliest = p.createdAt;
  const acc = new Map();
  const ensure = (key) => {
    let a = acc.get(key);
    if (!a) {
      a = { tokens: zeroTokens(), records: 0, sessions: new Set(), prompts: 0, cost: 0, errors: 0, toolCalls: 0 };
      acc.set(key, a);
    }
    return a;
  };
  for (const r of allRecs) {
    const a = ensure(dateKeyLocal(r.createdAt));
    addTokens(a.tokens, r.tokens);
    a.records += 1;
    a.sessions.add(r.sessionId);
    a.cost += r.cost;
    if (r.hasError) a.errors += 1;
    a.toolCalls += r.tools.length;
  }
  for (const p of allPrompts) ensure(dateKeyLocal(p.createdAt)).prompts += 1;
  const days = enumerateDays('all', nowMs, earliest);
  return days.map((d) => {
    const a = acc.get(d.key);
    const tokens = a ? a.tokens : zeroTokens();
    return {
      date: d.key,
      tokens: Object.assign({}, tokens),
      total: tokens.total,
      records: a ? a.records : 0,
      sessions: a ? a.sessions.size : 0,
      prompts: a ? a.prompts : 0,
      cost: a ? a.cost : 0,
      errors: a ? a.errors : 0,
      toolCalls: a ? a.toolCalls : 0,
    };
  });
}

function dailyCsvRow(j) {
  return {
    date: j.date,
    tokens_input: j.tokens.input,
    tokens_output: j.tokens.output,
    tokens_reasoning: j.tokens.reasoning,
    tokens_cache_read: j.tokens.cacheRead,
    tokens_cache_write: j.tokens.cacheWrite,
    tokens_total: j.tokens.total,
    records: j.records,
    sessions: j.sessions,
    prompts: j.prompts,
    cost: j.cost,
    errors: j.errors,
    tool_calls: j.toolCalls,
  };
}

function buildSessionsExportRows(db, range, nowMs) {
  const list = buildSessionsList(db, range, nowMs);
  sortSessionList(list, 'recent');
  return list.map((s) => ({
    id: s.id,
    title: s.title,
    projectId: s.projectId,
    project: s.project,
    path: s.path,
    parentId: s.parentId,
    isSubagent: s.isSubagent,
    agent: s.agent,
    model: s.model,
    models: s.models.slice(),
    records: s.records,
    prompts: s.prompts,
    tokens: Object.assign({}, s.tokens),
    total: s.total,
    cost: s.cost,
    errors: s.errors,
    toolCalls: s.toolCalls,
    startedAt: isoNullable(s.startedAt),
    endedAt: isoNullable(s.endedAt),
    durationMs: s.durationMs,
    createdAt: isoMs(s.createdAt),
    updatedAt: isoMs(s.updatedAt),
    archived: s.archived,
  }));
}

function sessionCsvRow(j) {
  return {
    id: j.id,
    title: j.title,
    project: j.project,
    path: j.path,
    parent_id: j.parentId,
    is_subagent: j.isSubagent ? 1 : 0,
    agent: j.agent,
    models: j.models.join('|'),
    records: j.records,
    prompts: j.prompts,
    tokens_input: j.tokens.input,
    tokens_output: j.tokens.output,
    tokens_reasoning: j.tokens.reasoning,
    tokens_cache_read: j.tokens.cacheRead,
    tokens_cache_write: j.tokens.cacheWrite,
    tokens_total: j.tokens.total,
    cost: j.cost,
    errors: j.errors,
    tool_calls: j.toolCalls,
    started_at: j.startedAt,
    ended_at: j.endedAt,
    duration_ms: j.durationMs,
    created_at: j.createdAt,
    updated_at: j.updatedAt,
    archived: j.archived ? 1 : 0,
  };
}

function getExport(db, opts) {
  const o = opts || {};
  const qq = o.query && typeof o.query === 'object' ? o.query : {};
  const nowMs = resolveNow(o.now);
  const typeRaw = o.type !== undefined && o.type !== null ? o.type : qq.type;
  const type = EXPORT_TYPES.has(str(typeRaw)) ? str(typeRaw) : 'records';
  const formatRaw = o.format !== undefined && o.format !== null ? o.format : qq.format;
  const format = str(formatRaw).trim().toLowerCase() === 'json' ? 'json' : 'csv';
  const todayKey = dateKeyLocal(nowMs);
  const filename = `larpcode-usage-${type}-${todayKey}.${format}`;
  const contentType = format === 'json' ? 'application/json; charset=utf-8' : 'text/csv; charset=utf-8';

  let range;
  let filters;
  let rows;
  let csvRows;
  if (type === 'daily') {
    range = 'all';
    filters = {};
    rows = buildDailyExportRows(db, nowMs);
    csvRows = rows.map(dailyCsvRow);
  } else if (type === 'sessions') {
    range = normalizeRange(str(qq.range).trim());
    filters = { range };
    rows = buildSessionsExportRows(db, range, nowMs);
    csvRows = rows.map(sessionCsvRow);
  } else {
    const f = normalizeRecordsQuery(qq);
    range = f.range;
    filters = {
      range: f.range,
      date: f.dateKey,
      q: f.q,
      agent: f.agent,
      project: f.project,
      model: f.model,
      finish: f.finish,
      errors: f.errorsOnly,
      session: f.session,
    };
    const bounds = recordBounds(f, nowMs);
    const inBounds = loadRecords(db, bounds.from, bounds.toExclusive);
    const matched = applyRecordFilters(inBounds, f);
    matched.sort((a, b) => compareRecordRows(a, b, f.sort, f.dir));
    rows = matched.map(exportRecordRow);
    csvRows = rows.map(recordCsvRow);
  }

  let body;
  if (format === 'json') {
    body = JSON.stringify({ exportedAt: nowMs, type, range, filters, count: rows.length, rows }, null, 2);
  } else {
    const columns = type === 'daily' ? DAILY_EXPORT_COLUMNS : type === 'sessions' ? SESSIONS_EXPORT_COLUMNS : RECORDS_EXPORT_COLUMNS;
    body = toCsv(columns, csvRows);
  }
  return { filename, contentType, body };
}

module.exports = {
  rangeBounds,
  buildWindows,
  limitRows,
  getOverview,
  getUsage,
  getActivity,
  getActivityDay,
  getSessions,
  getSessionDetail,
  getModels,
  getTools,
  getRecords,
  getExport,
};

'use strict';

/**
 * Deterministic fixture source DB and expected-value summary for LarpCode Usage tests.
 * All timestamps are local-time based so ledger/analytics local bucketing is exercised.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const HOUR_MS = 60 * 60 * 1000;
const FIVE_HOURS_MS = 5 * HOUR_MS;
const WRONG_SESSION_TOKENS = 999999999;

/** Source-only canary strings that must never reach the ledger or API. */
const CANARIES = Object.freeze({
  prompt: 'CANARY_PROMPT_DO_NOT_LEAK',
  toolInput: 'CANARY_TOOL_INPUT_DO_NOT_LEAK',
  toolOutput: 'CANARY_TOOL_OUTPUT_DO_NOT_LEAK',
  reasoning: 'CANARY_REASONING_DO_NOT_LEAK',
  assistantText: 'CANARY_ASSISTANT_TEXT_DO_NOT_LEAK',
});

/** Ordered list of all source-only canary strings. */
const CANARY_STRINGS = Object.freeze([
  CANARIES.prompt,
  CANARIES.toolInput,
  CANARIES.toolOutput,
  CANARIES.reasoning,
  CANARIES.assistantText,
]);

const FILES_TOOLS = new Set([
  'read', 'write', 'edit', 'multiedit', 'glob', 'grep', 'apply_patch', 'patch',
  'lsp', 'todowrite', 'todoread', 'list', 'ls',
]);
const WEB_TOOLS = new Set(['webfetch', 'websearch', 'fetch', 'browser']);

/**
 * Convert local calendar components to epoch milliseconds (month is 1-based).
 * @param {number} y Full year.
 * @param {number} m Month, 1-12.
 * @param {number} d Day of month.
 * @param {number} [h=0] Hour, 0-23.
 * @param {number} [mi=0] Minute, 0-59.
 * @param {number} [s=0] Second, 0-59.
 * @returns {number} Milliseconds since Unix epoch.
 */
function localMs(y, m, d, h = 0, mi = 0, s = 0) {
  return new Date(y, m - 1, d, h, mi, s, 0).getTime();
}

/**
 * Format an epoch-ms timestamp as a local YYYY-MM-DD date key.
 * @param {number} ms Milliseconds since Unix epoch.
 * @returns {string} Local date key in YYYY-MM-DD form.
 */
function localDateKey(ms) {
  const dt = new Date(ms);
  const y = String(dt.getFullYear()).padStart(4, '0');
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function toolCategory(name) {
  const n = String(name || 'unknown');
  if (n === 'shell' || n === 'bash') return 'shell';
  if (FILES_TOOLS.has(n)) return 'files';
  if (n === 'subagent' || n === 'task') return 'agents';
  if (n === 'skill') return 'skills';
  if (WEB_TOOLS.has(n)) return 'web';
  if (n === 'execute') return 'code';
  if (n.includes('_') || n.startsWith('mcp__')) return 'mcp';
  return 'other';
}

function normalizeStatus(status) {
  if (typeof status !== 'string' || !status) return 'unknown';
  const s = status.toLowerCase();
  return s === 'pending' || s === 'streaming' ? 'running' : s;
}

function extractTools(content) {
  if (!Array.isArray(content)) return [];
  const out = [];
  for (const part of content) {
    if (!part || part.type !== 'tool') continue;
    const tool = {
      name: part.name || 'unknown',
      status: normalizeStatus(part.state && part.state.status),
      category: toolCategory(part.name || 'unknown'),
    };
    if (tool.name === 'skill' && part.state && part.state.input &&
        typeof part.state.input.name === 'string') {
      tool.skill = part.state.input.name;
    }
    out.push(tool);
  }
  return out;
}

function readTokens(data) {
  const src = data && data.tokens && typeof data.tokens === 'object' ? data.tokens : {};
  const cache = src.cache && typeof src.cache === 'object' ? src.cache : {};
  const input = Number(src.input) || 0;
  const output = Number(src.output) || 0;
  const reasoning = Number(src.reasoning) || 0;
  const cacheRead = Number(cache.read) || 0;
  const cacheWrite = Number(cache.write) || 0;
  return {
    input, output, reasoning, cacheRead, cacheWrite,
    total: input + output + reasoning + cacheRead + cacheWrite,
  };
}

/**
 * Create a deterministic source.db fixture inside `dir` and close it before returning.
 * @param {string} dir Directory in which source.db is created.
 * @param {object} [opts={}] Reserved for future options; currently unused.
 * @returns {{dbPath: string, dir: string, summary: object}} Fixture paths and computed expectations.
 */
function createFixtureDb(dir, opts = {}) { // eslint-disable-line no-unused-vars
  if (typeof dir !== 'string' || !dir) throw new TypeError('createFixtureDb(dir) requires a directory path');
  const outDir = path.resolve(dir);
  fs.mkdirSync(outDir, { recursive: true });
  const dbPath = path.join(outDir, 'source.db');
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    try { fs.rmSync(dbPath + suffix, { force: true }); } catch { /* best effort */ }
  }

  const homeDir = os.homedir();
  const workDir = 'C:\\work\\alpha';
  const projects = [
    { id: 'prj_home', worktree: homeDir, name: 'Home', label: 'Home' },
    { id: 'prj_work', worktree: workDir, name: 'alpha', label: 'alpha' },
  ];

  const sessions = [
    {
      id: 'ses_root1', project_id: 'prj_home', parent_id: null, title: 'Fixture root',
      slug: 'fixture-root', directory: homeDir, agent: 'build',
      model: JSON.stringify({ id: 'model-a', providerID: 'prov', variant: 'default' }),
      time_created: localMs(2026, 11, 2, 8, 55), time_archived: null,
    },
    {
      id: 'ses_root2', project_id: 'prj_work', parent_id: null, title: 'Second root',
      slug: 'second-root', directory: workDir, agent: 'general',
      model: JSON.stringify({ id: 'model-c', providerID: 'prov2', variant: 'default' }),
      time_created: localMs(2026, 11, 2, 16, 55), time_archived: null,
    },
    {
      id: 'ses_child1', project_id: 'prj_home', parent_id: 'ses_root1', title: 'Child explorer',
      slug: 'child-explorer', directory: homeDir, agent: 'explore',
      model: JSON.stringify({ id: 'model-b', providerID: 'prov', variant: 'max' }),
      time_created: localMs(2026, 11, 2, 16, 0), time_archived: null,
    },
    {
      id: 'ses_child2', project_id: 'prj_work', parent_id: 'ses_root2', title: 'Zero-record child',
      slug: 'zero-record-child', directory: workDir, agent: 'general',
      model: null, time_created: localMs(2026, 11, 2, 16, 30), time_archived: null,
    },
  ];
  const sessionUpdated = {
    ses_root1: localMs(2026, 11, 4, 23, 10) + 6200,
    ses_root2: localMs(2026, 11, 5, 11, 0) + 4350,
    ses_child1: localMs(2026, 11, 4, 9, 30) + 7700,
    ses_child2: localMs(2026, 11, 2, 16, 30),
  };
  const sessionById = new Map(sessions.map((s) => [s.id, s]));

  const rows = [];
  let seq = 0;
  function addRow(id, sessionId, type, timeCreated, timeUpdated, data) {
    rows.push({
      id, session_id: sessionId, type, seq: ++seq,
      time_created: timeCreated, time_updated: timeUpdated,
      data: JSON.stringify(data),
    });
  }

  function makeTool(name, extra = {}) {
    const status = extra.status || 'completed';
    const input = { ...(extra.input || {}), canary: CANARIES.toolInput };
    const state = { status, input };
    if (status !== 'running') state.output = `${CANARIES.toolOutput} :: ${name} output`;
    return { type: 'tool', name, state };
  }
  const shellTool = () => makeTool('shell', { input: { command: `echo ${CANARIES.toolInput}` } });
  const readTool = () => makeTool('read', { input: { filePath: `${CANARIES.toolInput}/read.txt` } });

  function addUser(id, sessionId, created) {
    addRow(id, sessionId, 'user', created, created, {
      text: `${CANARIES.prompt} fixture user prompt ${id}`,
    });
  }

  function addAssistant(spec) {
    const {
      id, sessionId, created, ttftMs, durationMs, agent, model, provider = 'prov',
      variant = 'default', tokens, finish, tools = [], error, cost = 0,
    } = spec;
    const time = { created, firstToken: created + ttftMs, completed: created + durationMs };
    const content = [
      { type: 'reasoning', text: `${CANARIES.reasoning} fixture reasoning for ${id}` },
      ...tools,
      { type: 'text', text: `${CANARIES.assistantText} fixture answer for ${id}` },
    ];
    const data = {
      time, agent,
      model: { id: model, providerID: provider, variant },
      content, cost,
    };
    if (tokens) data.tokens = tokens;
    if (finish !== undefined) data.finish = finish;
    if (error !== undefined) data.error = error;
    addRow(id, sessionId, 'assistant', created, time.completed, data);
  }

  const baseTokens = () => ({ input: 1000, output: 200, reasoning: 100, cache: { read: 5000, write: 50 } });
  const dayA = (h, mi = 0) => localMs(2026, 11, 2, h, mi);
  const dayB = (h, mi = 0) => localMs(2026, 11, 4, h, mi);
  const dayC = (h, mi = 0) => localMs(2026, 11, 5, h, mi);

  // --- 2026-11-02 (Day A) ---
  addUser('prm_a0900_root1', 'ses_root1', dayA(9, 0));
  addAssistant({ id: 'msg_a1000_root1', sessionId: 'ses_root1', created: dayA(10, 0), ttftMs: 500, durationMs: 5000,
    agent: 'build', model: 'model-a', tokens: baseTokens(), finish: 'tool-calls', cost: 0.03125,
    tools: [shellTool(), readTool()] });
  addAssistant({ id: 'msg_a1005_root1', sessionId: 'ses_root1', created: dayA(10, 5), ttftMs: 400, durationMs: 3000,
    agent: 'build', model: 'model-a', tokens: baseTokens(), finish: 'tool-calls', cost: 0.015625,
    tools: [shellTool(), readTool()] });
  addUser('prm_a1300_root1', 'ses_root1', dayA(13, 0));
  addAssistant({ id: 'msg_a1459_root1', sessionId: 'ses_root1', created: dayA(14, 59), ttftMs: 600, durationMs: 4600,
    agent: 'build', model: 'model-a', tokens: baseTokens(), finish: 'tool-calls', cost: 0.03125,
    tools: [shellTool(), readTool()] });
  addAssistant({ id: 'msg_a1500_root1', sessionId: 'ses_root1', created: dayA(15, 0), ttftMs: 450, durationMs: 3450,
    agent: 'build', model: 'model-a', tokens: baseTokens(), finish: 'tool-calls', cost: 0.015625,
    tools: [shellTool(), readTool()] });
  addUser('prm_a1605_child1', 'ses_child1', dayA(16, 5));
  addAssistant({ id: 'msg_a1610_child1', sessionId: 'ses_child1', created: dayA(16, 10), ttftMs: 300, durationMs: 5300,
    agent: 'explore', model: 'model-b', variant: 'max',
    tokens: { input: 600, output: 150, reasoning: 50, cache: { read: 1200, write: 25 } },
    finish: 'stop', cost: 0.0078125,
    tools: [
      makeTool('skill', { input: { name: 'impeccable' } }),
      makeTool('second-brain_search', { input: { query: CANARIES.toolInput } }),
      makeTool('subagent', { status: 'running', input: { prompt: CANARIES.toolInput } }),
    ] });
  addAssistant({ id: 'msg_a1700_root2_err', sessionId: 'ses_root2', created: dayA(17, 0), ttftMs: 250, durationMs: 1250,
    agent: 'general', model: 'model-a', tokens: null, cost: 0,
    error: { type: 'provider.free-limit', status: 429 } });
  // Non-qualifying session_message rows.
  addRow('msg_a1705_root2_empty', 'ses_root2', 'assistant', dayA(17, 5), dayA(17, 5), { agent: 'general' });
  addRow('syn_a1710_root2', 'ses_root2', 'synthetic', dayA(17, 10), dayA(17, 10), { note: 'synthetic row' });
  addRow('sys_a1715_root2', 'ses_root2', 'system', dayA(17, 15), dayA(17, 15), { note: 'system row' });

  // --- 2026-11-04 (Day B) ---
  addAssistant({ id: 'msg_b0930_child1', sessionId: 'ses_child1', created: dayB(9, 30), ttftMs: 700, durationMs: 7700,
    agent: 'explore', model: 'model-a', variant: 'default',
    tokens: { input: 800, output: 250, reasoning: 150, cache: { read: 3000, write: 40 } },
    finish: 'length', cost: 0.015625,
    tools: [
      makeTool('grep', { input: { pattern: CANARIES.toolInput } }),
      makeTool('edit', { input: { filePath: `${CANARIES.toolInput}/edit.txt` } }),
      makeTool('glob', { input: { pattern: `${CANARIES.toolInput}/**/*.js` } }),
    ] });
  addAssistant({ id: 'msg_b2310_root1', sessionId: 'ses_root1', created: dayB(23, 10), ttftMs: 200, durationMs: 6200,
    agent: 'build', model: 'model-a', variant: 'max',
    tokens: { input: 1200, output: 300, reasoning: 200, cache: { read: 6000, write: 80 } },
    finish: 'stop', cost: 0.0625 });

  // --- 2026-11-05 (Day C) ---
  addUser('prm_c1050_root2', 'ses_root2', dayC(10, 50));
  addAssistant({ id: 'msg_c1100_root2', sessionId: 'ses_root2', created: dayC(11, 0), ttftMs: 350, durationMs: 4350,
    agent: 'general', model: 'model-c', provider: 'prov2',
    tokens: { input: 2000, output: 400, reasoning: 300, cache: { read: 8000, write: 120 } },
    finish: 'stop', cost: 0.125,
    tools: [
      makeTool('execute', { input: { code: `console.log("${CANARIES.toolInput}")` } }),
      makeTool('webfetch', { input: { url: `https://example.invalid/${CANARIES.toolInput}` } }),
      makeTool('question', { input: { question: `${CANARIES.toolInput}?` } }),
    ] });

  // --- Write source DB ---
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`
      CREATE TABLE project(id TEXT PRIMARY KEY, worktree TEXT, name TEXT);
      CREATE TABLE session_v2(id TEXT PRIMARY KEY, project_id TEXT, parent_id TEXT, title TEXT, slug TEXT, directory TEXT, agent TEXT, model TEXT, time_created INTEGER, time_updated INTEGER, time_archived INTEGER, tokens_input INTEGER, tokens_output INTEGER, tokens_reasoning INTEGER, tokens_cache_read INTEGER, tokens_cache_write INTEGER);
      CREATE TABLE session_message(id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, time_updated INTEGER, data TEXT);
    `);
    const insProject = db.prepare('INSERT INTO project (id, worktree, name) VALUES (?, ?, ?)');
    const insSession = db.prepare(`INSERT INTO session_v2
      (id, project_id, parent_id, title, slug, directory, agent, model, time_created, time_updated, time_archived,
       tokens_input, tokens_output, tokens_reasoning, tokens_cache_read, tokens_cache_write)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const insMessage = db.prepare(`INSERT INTO session_message
      (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)`);
    db.exec('BEGIN');
    try {
      for (const p of projects) insProject.run(p.id, p.worktree, p.name);
      for (const s of sessions) {
        insSession.run(s.id, s.project_id, s.parent_id, s.title, s.slug, s.directory, s.agent, s.model,
          s.time_created, sessionUpdated[s.id], s.time_archived,
          WRONG_SESSION_TOKENS, WRONG_SESSION_TOKENS, WRONG_SESSION_TOKENS,
          WRONG_SESSION_TOKENS, WRONG_SESSION_TOKENS);
      }
      for (const r of rows) {
        insMessage.run(r.id, r.session_id, r.type, r.seq, r.time_created, r.time_updated, r.data);
      }
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw err;
    }
  } finally {
    db.close();
  }

  // --- Compute expected values from the rows themselves ---
  const parsedRows = rows.map((r) => ({ ...r, parsed: JSON.parse(r.data) }));
  const userRows = parsedRows.filter((r) => r.type === 'user');
  const qualifying = parsedRows.filter((r) => r.type === 'assistant' && r.parsed && (
    Object.prototype.hasOwnProperty.call(r.parsed, 'tokens') ||
    Object.prototype.hasOwnProperty.call(r.parsed, 'finish') ||
    Object.prototype.hasOwnProperty.call(r.parsed, 'error')
  )).map((r) => {
    const data = r.parsed;
    const session = sessionById.get(r.session_id);
    const tokens = readTokens(data);
    const tools = extractTools(data.content);
    const createdAt = data.time && data.time.created !== undefined ? data.time.created : r.time_created;
    return {
      id: r.id, sessionId: r.session_id,
      projectId: session.project_id, parentId: session.parent_id,
      createdAt, tokens, tools,
      model: (data.model && data.model.id) || 'unknown',
      agent: data.agent || session.agent || 'unknown',
      hasError: !!(data.error || data.finish === 'error'),
      cost: Number(data.cost) || 0,
    };
  }).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));

  const totals = { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
  for (const rec of qualifying) {
    totals.input += rec.tokens.input;
    totals.output += rec.tokens.output;
    totals.reasoning += rec.tokens.reasoning;
    totals.cacheRead += rec.tokens.cacheRead;
    totals.cacheWrite += rec.tokens.cacheWrite;
    totals.total += rec.tokens.total;
  }
  const totalCost = qualifying.reduce((sum, rec) => sum + rec.cost, 0);

  // 5-hour chained windows, oldest first. A record at/after window end starts a new window.
  const windows = [];
  for (const rec of qualifying) {
    let win = windows[windows.length - 1];
    if (!win || rec.createdAt >= win.end) {
      win = {
        id: `5h-${rec.createdAt}`, start: rec.createdAt, end: rec.createdAt + FIVE_HOURS_MS,
        recordIds: [], requests: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        _sessions: new Set(), _roots: new Set(), errors: 0, toolCalls: 0,
        _models: new Map(), _agents: new Map(),
      };
      windows.push(win);
    }
    win.recordIds.push(rec.id);
    win.requests += 1;
    for (const key of ['input', 'output', 'reasoning', 'cacheRead', 'cacheWrite', 'total']) {
      win.tokens[key] += rec.tokens[key];
    }
    win._sessions.add(rec.sessionId);
    if (rec.parentId == null) win._roots.add(rec.sessionId);
    if (rec.hasError) win.errors += 1;
    win.toolCalls += rec.tools.length;
    win._models.set(rec.model, (win._models.get(rec.model) || 0) + rec.tokens.total);
    win._agents.set(rec.agent, (win._agents.get(rec.agent) || 0) + rec.tokens.total);
  }
  const expectedWindows = windows.map((w) => ({
    id: w.id, start: w.start, end: w.end,
    recordIds: w.recordIds, requests: w.requests,
    tokens: w.tokens, total: w.tokens.total,
    sessions: w._sessions.size, sessionIds: [...w._sessions],
    rootSessions: w._roots.size,
    errors: w.errors, toolCalls: w.toolCalls,
    models: [...w._models.entries()].filter(([, t]) => t > 0)
      .map(([id, tokens]) => ({ id, tokens })).sort((a, b) => b.tokens - a.tokens || a.id.localeCompare(b.id)),
    agents: [...w._agents.entries()].filter(([, t]) => t > 0)
      .map(([agent, tokens]) => ({ agent, tokens })).sort((a, b) => b.tokens - a.tokens || a.agent.localeCompare(b.agent)),
  }));

  const toolMap = new Map();
  for (const rec of qualifying) {
    for (const tool of rec.tools) {
      let entry = toolMap.get(tool.name);
      if (!entry) {
        entry = { name: tool.name, category: tool.category, calls: 0, _records: new Set() };
        toolMap.set(tool.name, entry);
      }
      entry.calls += 1;
      entry._records.add(rec.id);
    }
  }
  const tools = [...toolMap.values()].sort((a, b) => a.name.localeCompare(b.name)).map((t) => ({
    name: t.name, category: t.category, calls: t.calls, records: t._records.size,
  }));
  const toolCategories = {};
  for (const t of tools) toolCategories[t.name] = t.category;
  const categoryCalls = {};
  for (const t of tools) categoryCalls[t.category] = (categoryCalls[t.category] || 0) + t.calls;

  const recordsBySession = {};
  for (const s of sessions) recordsBySession[s.id] = 0;
  for (const rec of qualifying) recordsBySession[rec.sessionId] += 1;
  const promptsBySession = {};
  for (const s of sessions) promptsBySession[s.id] = 0;
  for (const row of userRows) promptsBySession[row.session_id] += 1;

  const summary = {
    projects: {
      prj_home: { id: 'prj_home', label: 'Home', path: homeDir },
      prj_work: { id: 'prj_work', label: 'alpha', path: workDir },
    },
    sessions: sessions.length,
    sessionIds: sessions.map((s) => s.id),
    rootSessions: sessions.filter((s) => s.parent_id == null).length,
    subagentSessions: sessions.filter((s) => s.parent_id != null).length,
    records: qualifying.length,
    qualifyingRecords: qualifying.length,
    recordIds: qualifying.map((r) => r.id),
    recordsBySession,
    prompts: userRows.length,
    promptCount: userRows.length,
    promptIds: userRows.map((r) => r.id),
    promptTimes: userRows.map((r) => r.time_created).sort((a, b) => a - b),
    promptsBySession,
    sourceMessageCount: rows.length,
    nonQualifyingMessageIds: parsedRows.filter((r) => r.type !== 'user' && !qualifying.some((q) => q.id === r.id)).map((r) => r.id),
    dayKeys: {
      A: localDateKey(localMs(2026, 11, 2)),
      B: localDateKey(localMs(2026, 11, 4)),
      C: localDateKey(localMs(2026, 11, 5)),
    },
    tokens: totals,
    totalTokens: totals.total,
    cost: totalCost,
    errors: qualifying.filter((r) => r.hasError).length,
    toolCalls: qualifying.reduce((sum, r) => sum + r.tools.length, 0),
    toolNames: tools.map((t) => t.name),
    tools,
    toolCategories,
    categoryCalls,
    expectedWindows,
    canaries: [...CANARY_STRINGS],
  };

  return { dbPath, dir: outDir, summary };
}

module.exports = {
  localMs,
  localDateKey,
  createFixtureDb,
  CANARIES,
  CANARY_STRINGS,
};

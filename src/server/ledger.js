'use strict';

/**
 * LarpCode Usage — ledger module (CONTRACT.md §2, §3, §4.1).
 *
 * - Owns data/ledger.sqlite (WAL) and data/settings.json.
 * - Syncs read-only from the LarpCode / OpenCode source DB (message-level assistant responses).
 * - Never stores prompt text, reasoning text, assistant text, tool input or tool output.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

const DEFAULTS = {
  dataSourcePath: '',
  budgets: { sessionTokens: 250000000, weeklyTokens: 1000000000, dailyTokens: 0 },
  weeklyResetDay: 1,
  weeklyResetHour: 0,
  theme: 'light',
  refreshSeconds: 20,
};

const BUDGET_KEYS = ['sessionTokens', 'weeklyTokens', 'dailyTokens'];
const THEMES = new Set(['light', 'dark', 'system']);

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, project_id TEXT, project_name TEXT, project_path TEXT, parent_id TEXT,
  title TEXT, slug TEXT, agent TEXT, model TEXT, directory TEXT,
  created_at INTEGER, updated_at INTEGER, archived INTEGER DEFAULT 0, prompts_count INTEGER DEFAULT 0, synced_at INTEGER
);
CREATE TABLE IF NOT EXISTS records (
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL, project_id TEXT, project_name TEXT, project_path TEXT,
  session_title TEXT, session_agent TEXT, session_parent_id TEXT,
  agent TEXT, model TEXT, provider TEXT, variant TEXT,
  created_at INTEGER NOT NULL, completed_at INTEGER, first_token_at INTEGER,
  tokens_input INTEGER DEFAULT 0, tokens_output INTEGER DEFAULT 0, tokens_reasoning INTEGER DEFAULT 0,
  tokens_cache_read INTEGER DEFAULT 0, tokens_cache_write INTEGER DEFAULT 0, tokens_total INTEGER DEFAULT 0,
  cost REAL DEFAULT 0, duration_ms INTEGER, ttft_ms INTEGER,
  finish TEXT, has_error INTEGER DEFAULT 0, error_type TEXT, error_status INTEGER,
  tool_calls TEXT DEFAULT '[]', synced_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_records_created ON records(created_at);
CREATE INDEX IF NOT EXISTS idx_records_session ON records(session_id);
CREATE TABLE IF NOT EXISTS prompts (id TEXT PRIMARY KEY, session_id TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_prompts_session ON prompts(session_id);
CREATE INDEX IF NOT EXISTS idx_prompts_created ON prompts(created_at);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
`;

const SESSION_COLUMNS = [
  'id', 'project_id', 'project_name', 'project_path', 'parent_id',
  'title', 'slug', 'agent', 'model', 'directory',
  'created_at', 'updated_at', 'archived', 'synced_at',
];

const RECORD_COLUMNS = [
  'id', 'session_id', 'project_id', 'project_name', 'project_path',
  'session_title', 'session_agent', 'session_parent_id',
  'agent', 'model', 'provider', 'variant',
  'created_at', 'completed_at', 'first_token_at',
  'tokens_input', 'tokens_output', 'tokens_reasoning',
  'tokens_cache_read', 'tokens_cache_write', 'tokens_total',
  'cost', 'duration_ms', 'ttft_ms',
  'finish', 'has_error', 'error_type', 'error_status',
  'tool_calls', 'synced_at',
];

const SESSION_UPSERT_SQL = `INSERT INTO sessions (${SESSION_COLUMNS.join(', ')}, prompts_count)
VALUES (${SESSION_COLUMNS.map(() => '?').join(', ')}, 0)
ON CONFLICT(id) DO UPDATE SET ${SESSION_COLUMNS.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ')}`;

const RECORD_UPSERT_SQL = `INSERT INTO records (${RECORD_COLUMNS.join(', ')})
VALUES (${RECORD_COLUMNS.map(() => '?').join(', ')})
ON CONFLICT(id) DO UPDATE SET ${RECORD_COLUMNS.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ')}`;

const PROMPT_UPSERT_SQL = `INSERT INTO prompts (id, session_id, created_at) VALUES (?, ?, ?)
ON CONFLICT(id) DO UPDATE SET session_id = excluded.session_id, created_at = excluded.created_at`;

const META_UPSERT_SQL = `INSERT INTO meta (key, value) VALUES (?, ?)
ON CONFLICT(key) DO UPDATE SET value = excluded.value`;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function hasOwn(obj, key) {
  return obj !== null && obj !== undefined && Object.prototype.hasOwnProperty.call(obj, key);
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function cloneSettings(s) {
  return {
    dataSourcePath: s.dataSourcePath,
    budgets: {
      sessionTokens: s.budgets.sessionTokens,
      weeklyTokens: s.budgets.weeklyTokens,
      dailyTokens: s.budgets.dailyTokens,
    },
    weeklyResetDay: s.weeklyResetDay,
    weeklyResetHour: s.weeklyResetHour,
    theme: s.theme,
    refreshSeconds: s.refreshSeconds,
  };
}

function badRequest(message) {
  const err = new Error(message);
  err.code = 'BAD_REQUEST';
  return err;
}

function isValidBudget(v) {
  return typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v) && v >= 0;
}

function isIntInRange(v, min, max) {
  return typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v) && v >= min && v <= max;
}

function normZero(v) {
  return v === 0 ? 0 : v;
}

function isExistingFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function toText(v, fallback) {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return fallback;
}

function tokenNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function metaIntOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function metaIntOrZero(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function normalizeFsKey(p) {
  if (typeof p !== 'string' || !p.trim()) return '';
  let n = path.resolve(p.trim());
  if (process.platform === 'win32') n = n.toLowerCase();
  n = n.replace(/[\\/]+$/, '');
  return n;
}

function lastPathSegment(p) {
  if (typeof p !== 'string') return '';
  const parts = p.split(/[\\/]+/).filter((seg) => seg.length > 0);
  return parts.length ? parts[parts.length - 1] : '';
}

// ---------------------------------------------------------------------------
// Tool extraction (§2.1)
// ---------------------------------------------------------------------------

const SHELL_TOOLS = new Set(['shell', 'bash']);
const FILE_TOOLS = new Set([
  'read', 'write', 'edit', 'multiedit', 'glob', 'grep', 'apply_patch', 'patch',
  'lsp', 'todowrite', 'todoread', 'list', 'ls',
]);
const AGENT_TOOLS = new Set(['subagent', 'task']);
const WEB_TOOLS = new Set(['webfetch', 'websearch', 'fetch', 'browser']);

function toolCategory(name) {
  if (SHELL_TOOLS.has(name)) return 'shell';
  if (FILE_TOOLS.has(name)) return 'files';
  if (AGENT_TOOLS.has(name)) return 'agents';
  if (name === 'skill') return 'skills';
  if (WEB_TOOLS.has(name)) return 'web';
  if (name === 'execute') return 'code';
  if (name.startsWith('mcp__') || name.includes('_')) return 'mcp';
  return 'other';
}

function normalizeToolStatus(status) {
  if (typeof status !== 'string' || !status) return 'unknown';
  const s = status.toLowerCase();
  return s === 'pending' || s === 'streaming' ? 'running' : s;
}

function extractTools(content) {
  if (!Array.isArray(content)) return [];
  const out = [];
  for (const part of content) {
    if (!part || typeof part !== 'object' || part.type !== 'tool') continue;
    const name = toText(part.name, '') || 'unknown';
    const state = part.state && typeof part.state === 'object' ? part.state : {};
    const tool = {
      name,
      status: normalizeToolStatus(state.status),
      category: toolCategory(name),
    };
    if (name === 'skill' && state.input && typeof state.input === 'object' &&
        typeof state.input.name === 'string') {
      tool.skill = state.input.name;
    }
    out.push(tool);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Source message parsing
// ---------------------------------------------------------------------------

function parseMessageData(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'object' && !(raw instanceof Uint8Array)) {
    return Array.isArray(raw) ? null : raw;
  }
  let text;
  if (typeof raw === 'string') text = raw;
  else if (raw instanceof Uint8Array) text = Buffer.from(raw).toString('utf8');
  else return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Extract one ledger record (all columns of `records`) from a qualifying assistant message.
 */
function extractRecord(row, data, session, info, syncAt) {
  const time = data.time && typeof data.time === 'object' ? data.time : {};
  const createdAt = numOrNull(time.created) ?? numOrNull(row.time_created) ?? 0;
  const completedAt = numOrNull(time.completed);
  const firstTokenAt = numOrNull(time.firstToken);
  const durationMs = completedAt !== null && completedAt >= createdAt ? completedAt - createdAt : null;
  const ttftMs = firstTokenAt !== null && firstTokenAt >= createdAt ? firstTokenAt - createdAt : null;

  const tk = data.tokens && typeof data.tokens === 'object' ? data.tokens : {};
  const cache = tk.cache && typeof tk.cache === 'object' ? tk.cache : {};
  const input = tokenNum(tk.input);
  const output = tokenNum(tk.output);
  const reasoning = tokenNum(tk.reasoning);
  const cacheRead = tokenNum(cache.read);
  const cacheWrite = tokenNum(cache.write);
  const total = input + output + reasoning + cacheRead + cacheWrite;

  const rawModel = data.model && typeof data.model === 'object' ? data.model : {};
  const agent = toText(data.agent, '') || toText(session && session.agent, '') || 'unknown';
  const model = toText(rawModel.id, '') || 'unknown';
  const provider = toText(rawModel.providerID, '') || 'unknown';
  const variant = toText(rawModel.variant, '') || 'default';

  const finish = toText(data.finish, '') || (data.error ? 'error' : 'incomplete');
  const hasError = data.error || data.finish === 'error' ? 1 : 0;
  let errorType = null;
  if (data.error && typeof data.error === 'object' && data.error.type !== null &&
      data.error.type !== undefined && data.error.type !== '') {
    errorType = toText(data.error.type, '') || String(data.error.type);
  } else if (data.finish === 'error') {
    errorType = 'error';
  }
  let errorStatus = null;
  if (data.error && typeof data.error === 'object' && data.error.status !== null &&
      data.error.status !== undefined) {
    const st = Number(data.error.status);
    if (Number.isFinite(st)) errorStatus = Math.trunc(st);
  }

  const costNum = Number(data.cost);
  const cost = Number.isFinite(costNum) ? costNum : 0;
  const tools = extractTools(data.content);

  const sessionId = toText(row.session_id, '') || 'unknown';
  return {
    id: row.id,
    session_id: sessionId,
    project_id: session ? (session.project_id ?? null) : null,
    project_name: info ? info.projectName : 'Unknown project',
    project_path: info ? info.projectPath : null,
    session_title: session ? (session.title ?? null) : null,
    session_agent: session ? (session.agent ?? null) : null,
    session_parent_id: session ? (session.parent_id ?? null) : null,
    agent,
    model,
    provider,
    variant,
    created_at: createdAt,
    completed_at: completedAt,
    first_token_at: firstTokenAt,
    tokens_input: input,
    tokens_output: output,
    tokens_reasoning: reasoning,
    tokens_cache_read: cacheRead,
    tokens_cache_write: cacheWrite,
    tokens_total: total,
    cost,
    duration_ms: durationMs,
    ttft_ms: ttftMs,
    finish,
    has_error: hasError,
    error_type: errorType,
    error_status: errorStatus,
    tool_calls: JSON.stringify(tools),
    synced_at: syncAt,
  };
}

// ---------------------------------------------------------------------------
// Sync core (shared by Ledger.prototype.syncNow and the sync worker)
// ---------------------------------------------------------------------------

/**
 * Cheap change detector for the source DB (+ its WAL). Returns '' when the
 * source file cannot be stat'ed. Never throws.
 */
function fingerprintSource(srcPath) {
  try {
    const db = fs.statSync(srcPath);
    let walPart = '-';
    try {
      const wal = fs.statSync(srcPath + '-wal');
      walPart = `${wal.size}:${wal.mtimeMs}`;
    } catch { /* no WAL file */ }
    return `${srcPath}|${db.size}:${db.mtimeMs}|${walPart}`;
  } catch {
    return '';
  }
}

/**
 * Record a failed sync attempt in meta. Swallows meta bookkeeping errors so
 * the ledger stays intact. Never throws.
 */
function recordSyncFailureIn(db, srcPath, err, attemptAt) {
  if (!db) return;
  const message = err && err.message ? String(err.message) : String(err);
  try {
    const stmt = db.prepare(META_UPSERT_SQL);
    db.exec('BEGIN IMMEDIATE');
    try {
      stmt.run('last_sync_error', message);
      stmt.run('last_sync_attempt_at', String(attemptAt));
      stmt.run('source_path', srcPath);
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw e;
    }
  } catch {
    /* Keep the ledger intact even if meta bookkeeping fails. */
  }
}

/**
 * Read the source DB read-only, extract metrics, and upsert them into `db`
 * in a single transaction. Returns { failure } (Error or null); the caller
 * is responsible for recording the failure metadata. The source messages are
 * streamed with iterate() so assistant `data` JSON is never materialized all
 * at once.
 */
function runSyncCore(db, { srcPath, syncAt, wallStart } = {}) {
  const wallStartMs = typeof wallStart === 'number' && Number.isFinite(wallStart) ? wallStart : Date.now();
  let src = null;
  let failure = null;
  let fp = '';

  try {
    // Capture the fingerprint BEFORE reading so any write during/after the
    // sync leaves the stored value stale (next periodic sync will not skip).
    fp = fingerprintSource(srcPath);

    if (!fs.existsSync(srcPath)) {
      throw new Error(`Source database not found: ${srcPath}`);
    }
    src = new DatabaseSync(srcPath, { readOnly: true });
    src.exec('PRAGMA busy_timeout = 5000');

    // ---- read source (read-only; missing table/column throws -> failure path)
    const projectRows = src.prepare('SELECT id, worktree, name FROM project').all();
    const sessionRows = src.prepare(
      'SELECT id, project_id, parent_id, title, slug, directory, agent, model, time_created, time_updated, time_archived FROM session_v2'
    ).all();
    const promptStmt = src.prepare(
      "SELECT id, session_id, time_created FROM session_message WHERE type = 'user'"
    );
    const assistantStmt = src.prepare(
      "SELECT id, session_id, time_created, data FROM session_message WHERE type = 'assistant'"
    );

    // ---- projects & sessions
    const projects = new Map();
    for (const p of projectRows) {
      if (p && p.id !== null && p.id !== undefined) projects.set(p.id, p);
    }
    const sessionById = new Map();
    for (const s of sessionRows) {
      if (s && s.id !== null && s.id !== undefined) sessionById.set(s.id, s);
    }

    const homeKey = normalizeFsKey(os.homedir());
    const isHomePath = (p) => {
      const k = normalizeFsKey(p);
      return k !== '' && k === homeKey;
    };

    const sessionInfo = new Map();
    const sessionsToWrite = [];
    for (const s of sessionById.values()) {
      const projectId = s.project_id ?? null;
      const project = projectId !== null ? projects.get(projectId) : undefined;
      const worktree = project && typeof project.worktree === 'string' && project.worktree.trim() ? project.worktree : '';
      const directory = typeof s.directory === 'string' ? s.directory : '';
      const hasDir = directory.trim() !== '';

      let projectName = '';
      if (worktree) {
        projectName = isHomePath(worktree) ? 'Home' : (lastPathSegment(worktree) || '');
      }
      if (!projectName && hasDir) {
        projectName = isHomePath(directory) ? 'Home' : (lastPathSegment(directory) || '');
      }
      if (!projectName && project && typeof project.name === 'string' && project.name.trim()) {
        projectName = project.name.trim();
      }
      if (!projectName) projectName = 'Unknown project';

      const projectPath = worktree || (hasDir ? directory : null);
      sessionInfo.set(s.id, { projectName, projectPath });
      sessionsToWrite.push({
        id: s.id,
        project_id: projectId,
        project_name: projectName,
        project_path: projectPath,
        parent_id: s.parent_id ?? null,
        title: s.title ?? null,
        slug: s.slug ?? null,
        agent: s.agent ?? null,
        model: s.model ?? null,
        directory: s.directory ?? null,
        created_at: numOrNull(s.time_created),
        updated_at: numOrNull(s.time_updated),
        archived: s.time_archived ? 1 : 0,
        synced_at: syncAt,
      });
    }

    // ---- prompts (ids/timestamps only; never data/text)
    let firstEventAt = null;
    let lastEventAt = null;
    const noteEvent = (ts) => {
      if (ts === null || ts === undefined) return;
      if (firstEventAt === null || ts < firstEventAt) firstEventAt = ts;
      if (lastEventAt === null || ts > lastEventAt) lastEventAt = ts;
    };

    const promptsToWrite = [];
    for (const row of promptStmt.iterate()) {
      if (!row || row.id === null || row.id === undefined) continue;
      const createdAt = numOrNull(row.time_created);
      if (createdAt === null) continue;
      promptsToWrite.push({ id: row.id, session_id: row.session_id ?? null, created_at: createdAt });
      noteEvent(createdAt);
    }

    // ---- assistant records (streamed row-by-row; iterator finishes before the write txn)
    const recordsToWrite = [];
    for (const row of assistantStmt.iterate()) {
      if (!row || row.id === null || row.id === undefined) continue;
      const data = parseMessageData(row.data);
      if (!data) continue;
      if (!hasOwn(data, 'tokens') && !hasOwn(data, 'finish') && !hasOwn(data, 'error')) continue;
      const session = sessionById.get(row.session_id) || null;
      const info = session ? sessionInfo.get(session.id) : null;
      const rec = extractRecord(row, data, session, info, syncAt);
      recordsToWrite.push(rec);
      noteEvent(rec.created_at);
    }

    // ---- write ledger: one transaction, upserts only (never delete)
    db.exec('BEGIN IMMEDIATE');
    try {
      const sessStmt = db.prepare(SESSION_UPSERT_SQL);
      for (const s of sessionsToWrite) {
        sessStmt.run(...SESSION_COLUMNS.map((c) => (s[c] === undefined ? null : s[c])));
      }

      const promptStmt2 = db.prepare(PROMPT_UPSERT_SQL);
      for (const p of promptsToWrite) promptStmt2.run(p.id, p.session_id, p.created_at);

      const recStmt = db.prepare(RECORD_UPSERT_SQL);
      for (const r of recordsToWrite) {
        recStmt.run(...RECORD_COLUMNS.map((c) => (r[c] === undefined ? null : r[c])));
      }

      // prompts_count recomputed from the ledger prompts table
      db.exec('UPDATE sessions SET prompts_count = (SELECT COUNT(*) FROM prompts p WHERE p.session_id = sessions.id)');

      const durationMs = Math.max(0, Math.round(Date.now() - wallStartMs));
      const metaStmt = db.prepare(META_UPSERT_SQL);
      const metaPairs = [
        ['schema_version', '1'],
        ['last_sync_at', String(syncAt)],
        ['last_sync_duration_ms', String(durationMs)],
        ['last_sync_error', ''],
        ['last_sync_attempt_at', String(syncAt)],
        ['source_path', srcPath],
        ['source_record_count', String(recordsToWrite.length)],
        ['source_session_count', String(sessionsToWrite.length)],
        ['source_prompt_count', String(promptsToWrite.length)],
        ['source_first_event_at', firstEventAt === null ? '' : String(firstEventAt)],
        ['source_last_event_at', lastEventAt === null ? '' : String(lastEventAt)],
        ['source_fingerprint', fp],
      ];
      for (const [k, v] of metaPairs) metaStmt.run(k, v);

      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw err;
    }
  } catch (err) {
    failure = err;
  } finally {
    if (src) {
      try { src.close(); } catch { /* ignore */ }
    }
  }

  return { failure };
}

/**
 * Worker-safe entry point: opens the existing ledger file directly (no schema
 * init, no journal_mode change, no settings access), runs the sync core, and
 * records failure metadata on the worker's own connection. Throws only if the
 * ledger file itself cannot be opened/configured (caller treats that as a
 * crashed worker).
 */
function syncLedgerFile({ ledgerPath, srcPath, syncAt, wallStart } = {}) {
  const db = new DatabaseSync(ledgerPath);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    const { failure } = runSyncCore(db, { srcPath, syncAt, wallStart });
    if (failure) recordSyncFailureIn(db, srcPath, failure, syncAt);
    return { failure };
  } finally {
    try { db.close(); } catch { /* ignore */ }
  }
}

// ---------------------------------------------------------------------------
// Ledger
// ---------------------------------------------------------------------------

class Ledger {
  constructor({ dataDir, now } = {}) {
    const envDir = process.env.LARPCODE_USAGE_DATA_DIR;
    const dir = dataDir || (typeof envDir === 'string' && envDir.trim() !== '' ? envDir.trim() : path.join(PROJECT_ROOT, 'data'));
    this.dataDir = path.resolve(dir);
    this.ledgerPath = path.join(this.dataDir, 'ledger.sqlite');
    this.settingsPath = path.join(this.dataDir, 'settings.json');
    this.db = null;
    this._settings = null;
    if (typeof now === 'function') this._now = now;
    else if (typeof now === 'number' && Number.isFinite(now)) this._now = now;
    else this._now = Date.now;
  }

  // ---- lifecycle ----------------------------------------------------------

  init() {
    if (this.db) return this;
    fs.mkdirSync(this.dataDir, { recursive: true });
    const db = new DatabaseSync(this.ledgerPath);
    try {
      db.exec('PRAGMA busy_timeout = 5000');
      db.exec('PRAGMA journal_mode = WAL');
      db.exec(SCHEMA_SQL);
      db.exec("INSERT INTO meta (key, value) VALUES ('schema_version', '1') ON CONFLICT(key) DO UPDATE SET value = excluded.value");
    } catch (err) {
      try { db.close(); } catch { /* ignore */ }
      throw err;
    }
    this.db = db;
    try {
      this._loadSettings();
    } catch (err) {
      try { db.close(); } catch { /* ignore */ }
      this.db = null;
      throw err;
    }
    return this;
  }

  close() {
    const db = this.db;
    this.db = null;
    if (db) {
      try { db.close(); } catch { /* ignore */ }
    }
  }

  // ---- now ----------------------------------------------------------------

  _nowMs() {
    let v;
    if (typeof this._now === 'function') v = this._now();
    else v = this._now;
    const n = Number(v);
    if (!Number.isFinite(n)) return Date.now();
    return Math.trunc(n);
  }

  // ---- settings -----------------------------------------------------------

  _persistSettings(settings) {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const tmpPath = this.settingsPath + '.tmp';
    const json = JSON.stringify(settings, null, 2) + '\n';
    try {
      fs.writeFileSync(tmpPath, json, 'utf8');
      fs.renameSync(tmpPath, this.settingsPath);
    } catch (err) {
      try { fs.rmSync(tmpPath, { force: true }); } catch { /* ignore */ }
      throw err;
    }
  }

  /**
   * Read settings.json, deep-merge with DEFAULTS, validate field by field.
   * Returns { settings, needsWrite } where needsWrite is true when the file is
   * missing, unreadable, corrupt, or contains invalid fields (healed in memory).
   */
  _readSettingsFile() {
    const base = cloneSettings(DEFAULTS);
    let raw;
    try {
      raw = fs.readFileSync(this.settingsPath, 'utf8');
    } catch {
      return { settings: base, needsWrite: true };
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { settings: base, needsWrite: true };
    }
    if (!isPlainObject(parsed)) return { settings: base, needsWrite: true };

    const out = base;
    let needsWrite = false;

    if (hasOwn(parsed, 'dataSourcePath')) {
      if (typeof parsed.dataSourcePath === 'string') out.dataSourcePath = parsed.dataSourcePath;
      else needsWrite = true;
    }
    if (hasOwn(parsed, 'budgets')) {
      if (isPlainObject(parsed.budgets)) {
        for (const key of BUDGET_KEYS) {
          if (!hasOwn(parsed.budgets, key)) continue;
          const v = parsed.budgets[key];
          if (isValidBudget(v)) out.budgets[key] = normZero(v);
          else needsWrite = true;
        }
      } else {
        needsWrite = true;
      }
    }
    if (hasOwn(parsed, 'weeklyResetDay')) {
      if (isIntInRange(parsed.weeklyResetDay, 0, 6)) out.weeklyResetDay = normZero(parsed.weeklyResetDay);
      else needsWrite = true;
    }
    if (hasOwn(parsed, 'weeklyResetHour')) {
      if (isIntInRange(parsed.weeklyResetHour, 0, 23)) out.weeklyResetHour = normZero(parsed.weeklyResetHour);
      else needsWrite = true;
    }
    if (hasOwn(parsed, 'theme')) {
      if (typeof parsed.theme === 'string' && THEMES.has(parsed.theme)) out.theme = parsed.theme;
      else needsWrite = true;
    }
    if (hasOwn(parsed, 'refreshSeconds')) {
      if (isIntInRange(parsed.refreshSeconds, 5, 3600)) out.refreshSeconds = normZero(parsed.refreshSeconds);
      else needsWrite = true;
    }
    return { settings: out, needsWrite };
  }

  _loadSettings() {
    const { settings, needsWrite } = this._readSettingsFile();
    if (needsWrite) this._persistSettings(settings);
    this._settings = settings;
  }

  getSettings() {
    if (!this._settings) {
      const { settings } = this._readSettingsFile();
      this._settings = settings;
    }
    return cloneSettings(this._settings);
  }

  updateSettings(partial) {
    if (!isPlainObject(partial)) throw badRequest('Settings payload must be an object');
    const next = cloneSettings(this.getSettings());

    if (hasOwn(partial, 'dataSourcePath')) {
      if (typeof partial.dataSourcePath !== 'string') {
        throw badRequest('dataSourcePath must be a string');
      }
      next.dataSourcePath = partial.dataSourcePath;
    }
    if (hasOwn(partial, 'budgets')) {
      if (!isPlainObject(partial.budgets)) throw badRequest('budgets must be an object');
      for (const key of BUDGET_KEYS) {
        if (!hasOwn(partial.budgets, key)) continue;
        const v = partial.budgets[key];
        if (!isValidBudget(v)) {
          throw badRequest(`budgets.${key} must be a finite integer >= 0`);
        }
        next.budgets[key] = normZero(v);
      }
    }
    if (hasOwn(partial, 'weeklyResetDay')) {
      if (!isIntInRange(partial.weeklyResetDay, 0, 6)) {
        throw badRequest('weeklyResetDay must be an integer between 0 and 6');
      }
      next.weeklyResetDay = normZero(partial.weeklyResetDay);
    }
    if (hasOwn(partial, 'weeklyResetHour')) {
      if (!isIntInRange(partial.weeklyResetHour, 0, 23)) {
        throw badRequest('weeklyResetHour must be an integer between 0 and 23');
      }
      next.weeklyResetHour = normZero(partial.weeklyResetHour);
    }
    if (hasOwn(partial, 'theme')) {
      if (typeof partial.theme !== 'string' || !THEMES.has(partial.theme)) {
        throw badRequest('theme must be one of: light, dark, system');
      }
      next.theme = partial.theme;
    }
    if (hasOwn(partial, 'refreshSeconds')) {
      if (!isIntInRange(partial.refreshSeconds, 5, 3600)) {
        throw badRequest('refreshSeconds must be an integer between 5 and 3600');
      }
      next.refreshSeconds = normZero(partial.refreshSeconds);
    }

    this._persistSettings(next);
    this._settings = next;
    return cloneSettings(next);
  }

  // ---- source resolution --------------------------------------------------

  autoDetectedPath() {
    const home = os.homedir();
    const env = process.env;
    const appData = typeof env.APPDATA === 'string' && env.APPDATA.trim() ? env.APPDATA.trim() : path.join(home, 'AppData', 'Roaming');
    const localAppData = typeof env.LOCALAPPDATA === 'string' && env.LOCALAPPDATA.trim() ? env.LOCALAPPDATA.trim() : path.join(home, 'AppData', 'Local');
    const xdgData = typeof env.XDG_DATA_HOME === 'string' && env.XDG_DATA_HOME.trim() ? env.XDG_DATA_HOME.trim() : path.join(home, '.local', 'share');

    const raw = [
      path.join(appData, 'ai.larpcode.desktop', 'xdg', 'data', 'opencode', 'opencode.db'),
      path.join(xdgData, 'opencode', 'opencode.db'),
      path.join(appData, 'opencode', 'opencode.db'),
      path.join(localAppData, 'opencode', 'opencode.db'),
      path.join(home, '.local', 'share', 'opencode', 'opencode.db'),
    ];
    const candidates = [];
    const seen = new Set();
    for (const c of raw) {
      const p = path.resolve(c);
      const key = process.platform === 'win32' ? p.toLowerCase() : p;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push(p);
    }
    for (const p of candidates) {
      if (isExistingFile(p)) return p;
    }
    return candidates[0];
  }

  resolvedSourcePath() {
    const envPath = process.env.LARPCODE_DB;
    if (typeof envPath === 'string' && envPath.trim() !== '') return path.resolve(envPath.trim());
    const settings = this.getSettings();
    if (typeof settings.dataSourcePath === 'string' && settings.dataSourcePath.trim() !== '') {
      return path.resolve(settings.dataSourcePath.trim());
    }
    return this.autoDetectedPath();
  }

  // ---- sync ---------------------------------------------------------------

  _recordSyncFailure(srcPath, err, attemptAt) {
    const message = err && err.message ? String(err.message) : String(err);
    this._lastFailureMessage = message;
    recordSyncFailureIn(this.db, srcPath, err, attemptAt);
  }

  /** Public, never-throwing failure recorder for the server coordinator. */
  recordSyncFailure(srcPath, err, attemptAt) {
    try {
      this._recordSyncFailure(srcPath, err, attemptAt);
    } catch {
      /* never throw */
    }
  }

  /** Fingerprint stored by the last successful sync ('' when absent). */
  getSourceFingerprint() {
    try {
      return String(this._readMeta().source_fingerprint || '');
    } catch {
      return '';
    }
  }

  syncNow() {
    if (!this.db) this.init();
    const srcPath = this.resolvedSourcePath();
    const syncAt = this._nowMs();
    const wallStart = Date.now();
    const { failure } = runSyncCore(this.db, { srcPath, syncAt, wallStart });
    if (failure) this._recordSyncFailure(srcPath, failure, syncAt);
    return this.getStatus();
  }

  // ---- status / counts ----------------------------------------------------

  _tableCount(table) {
    if (!this.db) return 0;
    try {
      const row = this.db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get();
      return row ? metaIntOrZero(row.c) : 0;
    } catch {
      return 0;
    }
  }

  get records() {
    return this._tableCount('records');
  }

  get sessions() {
    return this._tableCount('sessions');
  }

  get prompts() {
    return this._tableCount('prompts');
  }

  _readMeta() {
    if (!this.db) return {};
    try {
      const rows = this.db.prepare('SELECT key, value FROM meta').all();
      const out = {};
      for (const row of rows) {
        if (row && row.key !== null && row.key !== undefined) out[row.key] = row.value;
      }
      return out;
    } catch {
      return {};
    }
  }

  getStatus() {
    const meta = this._readMeta();
    const sourcePath = this.resolvedSourcePath();
    const exists = isExistingFile(sourcePath);

    const rawErr = meta.last_sync_error;
    const errText = rawErr === null || rawErr === undefined ? '' : String(rawErr);
    const lastSyncError = errText.trim() === '' ? null : errText;
    const lastSyncAt = metaIntOrNull(meta.last_sync_at);
    const lastSyncDurationMs = metaIntOrNull(meta.last_sync_duration_ms);
    const readable = lastSyncError === null && lastSyncAt !== null;

    const counts = {
      records: this._tableCount('records'),
      sessions: this._tableCount('sessions'),
      prompts: this._tableCount('prompts'),
    };
    let sizeBytes = 0;
    try {
      const st = fs.statSync(this.ledgerPath);
      if (st && Number.isFinite(st.size)) sizeBytes = st.size;
    } catch {
      sizeBytes = 0;
    }

    return {
      source: {
        path: sourcePath,
        exists,
        readable,
        error: lastSyncError,
        recordCount: metaIntOrZero(meta.source_record_count),
        sessionCount: metaIntOrZero(meta.source_session_count),
        promptCount: metaIntOrZero(meta.source_prompt_count),
        firstEventAt: metaIntOrNull(meta.source_first_event_at),
        lastEventAt: metaIntOrNull(meta.source_last_event_at),
        lastSyncAt,
        lastSyncDurationMs,
        lastSyncError,
      },
      ledger: {
        path: this.ledgerPath,
        records: counts.records,
        sessions: counts.sessions,
        prompts: counts.prompts,
        sizeBytes,
      },
    };
  }
}

module.exports = Ledger;
module.exports.Ledger = Ledger;
module.exports.DEFAULTS = DEFAULTS;
module.exports.syncLedgerFile = syncLedgerFile;
module.exports.fingerprintSource = fingerprintSource;

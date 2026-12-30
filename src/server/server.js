'use strict';

/**
 * LarpCode Usage — HTTP API + static file server (CONTRACT.md §4).
 * CommonJS, Node built-ins only. Loopback only; no CORS; no network calls.
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { Ledger, fingerprintSource } = require('./ledger');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const PUBLIC_DIR = path.resolve(PROJECT_ROOT, 'public');
const DEFAULT_WORKER_PATH = path.join(__dirname, 'sync-worker.js');
const DEFAULT_PORT = 4319;
const DEFAULT_REFRESH_SECONDS = 20;
const MIN_REFRESH_SECONDS = 5;
const MAX_REFRESH_SECONDS = 3600;
const MAX_BODY_BYTES = 64 * 1024;

const RANGES = ['all', '30d', '7d', 'today'];
const PERIODS = ['24h', '7d', 'all'];
const SESSION_SORTS = ['recent', 'tokens', 'duration', 'messages', 'prompts', 'errors', 'title'];
const SESSION_FILTERS = ['all', 'root', 'subagent'];
const RECORD_SORTS = ['createdAt', 'tokens', 'duration', 'output', 'ttft', 'tools'];
const DIRECTIONS = ['desc', 'asc'];
const ERROR_FILTERS = ['1', 'true', '0', 'false'];
const EXPORT_TYPES = ['records', 'daily', 'sessions'];
const EXPORT_FORMATS = ['csv', 'json'];

const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self' data:";

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

let analyticsModule = null;
function getAnalytics() {
  if (!analyticsModule) analyticsModule = require('./analytics');
  return analyticsModule;
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function errorBody(code, message) {
  return { error: { code, message } };
}

function badRequest(message) {
  const err = new Error(message);
  err.code = 'BAD_REQUEST';
  return err;
}

function httpError(statusCode, errorCode, message) {
  const err = new Error(message);
  err.httpStatus = statusCode;
  err.errorCode = errorCode;
  err.expose = true;
  return err;
}

function normalizeNow(now) {
  if (typeof now === 'function') {
    return () => {
      try {
        const value = Number(now());
        if (Number.isFinite(value)) return Math.trunc(value);
      } catch { /* fall through */ }
      return Date.now();
    };
  }
  if (typeof now === 'number' && Number.isFinite(now)) {
    const fixed = Math.trunc(now);
    return () => fixed;
  }
  return () => Date.now();
}

/**
 * Await `promise` for at most `ms` milliseconds. Always clears its timer so no
 * handle leaks; resolves either way (never rejects).
 */
function waitUpTo(promise, ms) {
  const limit = Number.isFinite(Number(ms)) ? Math.max(0, Math.trunc(Number(ms))) : 0;
  let timer = null;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      timer = null;
      resolve({ timedOut: true });
    }, limit);
    if (timer && typeof timer.unref === 'function') timer.unref();
  });
  const target = Promise.resolve(promise).catch(() => null);
  return Promise.race([target, timeout]).finally(() => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  });
}

function clampRefreshSeconds(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_REFRESH_SECONDS;
  return Math.min(MAX_REFRESH_SECONDS, Math.max(MIN_REFRESH_SECONDS, Math.trunc(n)));
}

function normalizePort(port) {
  if (port === undefined || port === null || port === '') return 0;
  const n = Number(port);
  if (!Number.isInteger(n) || n < 0 || n > 65535) throw new RangeError(`Invalid port: ${port}`);
  return n;
}

function resolveDataDir(dataDir) {
  const envDir = process.env.LARPCODE_USAGE_DATA_DIR;
  let chosen;
  if (typeof dataDir === 'string' && dataDir.trim() !== '') chosen = dataDir.trim();
  else if (typeof envDir === 'string' && envDir.trim() !== '') chosen = envDir.trim();
  else chosen = path.join(PROJECT_ROOT, 'data');
  return path.resolve(chosen);
}

function localDateKey(ms) {
  const d = new Date(ms);
  const y = String(d.getFullYear()).padStart(4, '0');
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isValidDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(0);
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCFullYear(year, month - 1, day);
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function validateEnum(value, allowed, name) {
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw badRequest(`Invalid ${name}: expected one of ${allowed.join(', ')}`);
  }
  return value;
}

function getEnum(query, name, allowed, defaultValue) {
  if (!hasOwn(query, name)) return defaultValue;
  return validateEnum(query[name], allowed, name);
}

function validatePositiveInt(value, name) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw badRequest(`Invalid ${name}: must be a positive integer`);
  }
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) {
    throw badRequest(`Invalid ${name}: must be a positive integer`);
  }
  return n;
}

function validateDateValue(value) {
  if (typeof value !== 'string' || !isValidDateKey(value)) {
    throw badRequest('Invalid date: expected a real calendar date in YYYY-MM-DD format');
  }
  return value;
}

function validateRecordsQuery(query) {
  if (hasOwn(query, 'range')) validateEnum(query.range, RANGES, 'range');
  if (hasOwn(query, 'date')) {
    const date = query.date;
    if (typeof date !== 'string' || (date !== '' && !isValidDateKey(date))) {
      throw badRequest('Invalid date: expected a real calendar date in YYYY-MM-DD format');
    }
  }
  if (hasOwn(query, 'page')) validatePositiveInt(query.page, 'page');
  if (hasOwn(query, 'pageSize')) validatePositiveInt(query.pageSize, 'pageSize');
  if (hasOwn(query, 'sort')) validateEnum(query.sort, RECORD_SORTS, 'sort');
  if (hasOwn(query, 'dir')) validateEnum(query.dir, DIRECTIONS, 'dir');
  if (hasOwn(query, 'errors')) validateEnum(query.errors, ERROR_FILTERS, 'errors');
}

function validateExportQuery(query) {
  if (hasOwn(query, 'range')) validateEnum(query.range, RANGES, 'range');
  if (hasOwn(query, 'date')) {
    const date = query.date;
    if (typeof date !== 'string' || (date !== '' && !isValidDateKey(date))) {
      throw badRequest('Invalid date: expected a real calendar date in YYYY-MM-DD format');
    }
  }
  if (hasOwn(query, 'sort')) validateEnum(query.sort, RECORD_SORTS, 'sort');
  if (hasOwn(query, 'dir')) validateEnum(query.dir, DIRECTIONS, 'dir');
}

// ---------------------------------------------------------------------------
// Response helpers (every response carries security headers)
// ---------------------------------------------------------------------------

function securityHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': CSP,
  };
}

function destroyQuietly(res) {
  try { if (res && typeof res.destroy === 'function') res.destroy(); } catch { /* ignore */ }
}

function sendJson(req, res, status, payload, extraHeaders) {
  if (res.headersSent || res.writableEnded) return;
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  const headers = Object.assign(securityHeaders(), {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(body.length),
    'Cache-Control': 'no-store',
  }, extraHeaders || {});
  res.writeHead(status, headers);
  if (req && req.method === 'HEAD') res.end();
  else res.end(body);
}

function sendText(req, res, status, message, opts) {
  if (res.headersSent || res.writableEnded) return;
  const options = opts || {};
  const body = Buffer.from(String(message), 'utf8');
  const headers = Object.assign(securityHeaders(), {
    'Content-Type': options.contentType || 'text/plain; charset=utf-8',
    'Content-Length': String(body.length),
    'Cache-Control': options.cacheControl || 'no-cache',
  }, options.extraHeaders || {});
  res.writeHead(status, headers);
  if (req && req.method === 'HEAD') res.end();
  else res.end(body);
}

function sendStaticBuffer(req, res, buffer, contentType) {
  if (res.headersSent || res.writableEnded) return;
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const headers = Object.assign(securityHeaders(), {
    'Content-Type': contentType,
    'Content-Length': String(buf.length),
    'Cache-Control': 'no-cache',
  });
  res.writeHead(200, headers);
  if (req.method === 'HEAD') res.end();
  else res.end(buf);
}

function sendDownload(req, res, result, type, format) {
  if (res.headersSent || res.writableEnded) return;
  const body = Buffer.isBuffer(result.body) ? result.body : Buffer.from(String(result.body == null ? '' : result.body), 'utf8');
  const ext = format === 'json' ? 'json' : 'csv';
  const fallbackName = `larpcode-usage-${type}-${localDateKey(Date.now())}.${ext}`;
  let filename = result && typeof result.filename === 'string' && result.filename.trim() !== ''
    ? result.filename.trim() : fallbackName;
  filename = filename.replace(/[\r\n"]/g, '_');
  const fallbackType = format === 'json' ? 'application/json; charset=utf-8' : 'text/csv; charset=utf-8';
  const contentType = result && typeof result.contentType === 'string' && result.contentType.trim() !== ''
    ? result.contentType : fallbackType;
  const headers = Object.assign(securityHeaders(), {
    'Content-Type': contentType,
    'Content-Length': String(body.length),
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'no-store',
  });
  res.writeHead(200, headers);
  if (req.method === 'HEAD') res.end();
  else res.end(body);
}

function methodNotAllowed(req, res, allowed) {
  return sendJson(req, res, 405, errorBody('bad_request', 'Method not allowed'), { Allow: allowed.join(', ') });
}

function apiNotFound(req, res) {
  return sendJson(req, res, 404, errorBody('not_found', 'Not found'));
}

// ---------------------------------------------------------------------------
// JSON body reader (64 KB limit)
// ---------------------------------------------------------------------------

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const chunks = [];
    let total = 0;

    const rejectOnce = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const contentLength = Number(req.headers && req.headers['content-length']);
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      settled = true;
      try { req.resume(); } catch { /* ignore */ }
      reject(httpError(413, 'bad_request', 'Request body too large'));
      return;
    }

    req.on('data', (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > MAX_BODY_BYTES) {
        chunks.length = 0;
        settled = true;
        try { req.resume(); } catch { /* ignore */ }
        reject(httpError(413, 'bad_request', 'Request body too large'));
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      if (total === 0) {
        resolve({});
        return;
      }
      try {
        const text = Buffer.concat(chunks, total).toString('utf8');
        resolve(JSON.parse(text));
      } catch {
        reject(badRequest('Invalid JSON'));
      }
    });

    req.on('error', (err) => rejectOnce(err));
    req.on('aborted', () => rejectOnce(badRequest('Request aborted')));
  });
}

// ---------------------------------------------------------------------------
// Static file serving
// ---------------------------------------------------------------------------

async function tryReadRegularFile(filePath) {
  try {
    const st = await fs.promises.stat(filePath);
    if (!st.isFile()) return null;
    return await fs.promises.readFile(filePath);
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR' || err.code === 'EISDIR')) return null;
    throw err;
  }
}

async function routeStatic(req, res, method, pathname) {
  if (method !== 'GET' && method !== 'HEAD') {
    return sendText(req, res, 405, 'Method not allowed', { extraHeaders: { Allow: 'GET, HEAD' } });
  }

  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return sendText(req, res, 400, 'Bad request');
  }
  if (decoded.includes('\0') || decoded.includes('\\')) {
    return sendText(req, res, 400, 'Bad request');
  }

  const rel = decoded.replace(/^\/+/, '') || 'index.html';
  const target = path.resolve(PUBLIC_DIR, rel);
  if (target !== PUBLIC_DIR && !target.startsWith(PUBLIC_DIR + path.sep)) {
    return sendText(req, res, 404, 'Not found');
  }

  const buf = await tryReadRegularFile(target);
  if (buf) {
    const mime = MIME_TYPES[path.extname(target).toLowerCase()] || 'application/octet-stream';
    return sendStaticBuffer(req, res, buf, mime);
  }

  const trimmed = rel.replace(/\/+$/, '');
  const lastSegment = trimmed.slice(trimmed.lastIndexOf('/') + 1);
  const hasExtension = lastSegment.includes('.');
  if (hasExtension) return sendText(req, res, 404, 'Not found');

  // SPA fallback for extensionless routes
  const indexBuf = await tryReadRegularFile(path.join(PUBLIC_DIR, 'index.html'));
  if (!indexBuf) return sendText(req, res, 404, 'Not found');
  return sendStaticBuffer(req, res, indexBuf, MIME_TYPES['.html']);
}

// ---------------------------------------------------------------------------
// createApp
// ---------------------------------------------------------------------------

async function createApp({ dataDir, now, onSettingsChanged, syncRuntime } = {}) {
  const nowFn = normalizeNow(now);
  const nowMs = () => nowFn();
  const resolvedDataDir = resolveDataDir(dataDir);
  const ledger = new Ledger({ dataDir: resolvedDataDir, now: nowFn });
  await ledger.init();

  const runtime = syncRuntime && typeof syncRuntime === 'object' ? syncRuntime : null;
  const getCoordinator = () => (runtime && runtime.coordinator ? runtime.coordinator : null);
  const getSettingsSyncWaitMs = () => {
    if (!runtime) return 0;
    const v = Number(runtime.settingsSyncWaitMs);
    return Number.isFinite(v) && v >= 0 ? Math.trunc(v) : 3000;
  };

  function getFullSettings() {
    const s = ledger.getSettings();
    return {
      ...s,
      resolvedSourcePath: ledger.resolvedSourcePath(),
      autoDetectedPath: ledger.autoDetectedPath(),
      ledgerPath: ledger.ledgerPath,
    };
  }

  function getStatusPayload() {
    const status = ledger.getStatus();
    const source = status.source;
    const ledgerInfo = status.ledger;
    const settings = getFullSettings();
    const coordinator = getCoordinator();
    const syncing = !!(coordinator && coordinator.isSyncing());
    const syncStartedAt = coordinator ? coordinator.startedAt() : null;
    return {
      ok: true,
      app: { name: 'LarpCode Usage', version: '1.0.0', now: nowMs() },
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      source: { ...source, syncing, syncStartedAt },
      ledger: ledgerInfo,
      signature: `${ledgerInfo.records}:${source.lastSyncAt}:${source.lastEventAt}:${syncing ? 1 : 0}`,
      settings,
    };
  }

  async function routeApi(req, res, method, pathname, url) {
    const query = Object.fromEntries(url.searchParams);
    const qNow = () => nowMs();

    if (pathname === '/api/status') {
      if (method !== 'GET') return methodNotAllowed(req, res, ['GET']);
      return sendJson(req, res, 200, getStatusPayload());
    }

    if (pathname === '/api/settings') {
      if (method === 'GET') return sendJson(req, res, 200, getFullSettings());
      if (method === 'PUT') {
        const previous = ledger.getSettings();
        const parsed = await readJsonBody(req);
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw badRequest('Settings payload must be an object');
        }
        const updated = ledger.updateSettings(parsed);
        if (updated.dataSourcePath !== previous.dataSourcePath) {
          const coordinator = getCoordinator();
          if (coordinator) {
            const p = coordinator.trigger({ kind: 'settings', force: true });
            await waitUpTo(p, getSettingsSyncWaitMs());
          } else {
            try { ledger.syncNow(); } catch { /* sync failure is recorded by ledger */ }
          }
        }
        if (typeof onSettingsChanged === 'function') {
          try {
            onSettingsChanged(updated, previous);
          } catch (err) {
            console.error('[larpcode-usage]', err && err.message ? err.message : String(err));
          }
        }
        return sendJson(req, res, 200, getFullSettings());
      }
      return methodNotAllowed(req, res, ['GET', 'PUT']);
    }

    if (pathname === '/api/sync') {
      if (method !== 'POST') return methodNotAllowed(req, res, ['POST']);
      await readJsonBody(req); // enforces size limit + valid JSON; empty body -> {}
      const coordinator = getCoordinator();
      if (coordinator) {
        try { await coordinator.trigger({ kind: 'manual', force: true }); } catch { /* sync failure is recorded by ledger */ }
      } else {
        try { ledger.syncNow(); } catch { /* sync failure is recorded by ledger */ }
      }
      return sendJson(req, res, 200, { ok: true, status: getStatusPayload() });
    }

    if (pathname === '/api/overview') {
      if (method !== 'GET') return methodNotAllowed(req, res, ['GET']);
      const range = getEnum(query, 'range', RANGES, 'all');
      const result = getAnalytics().getOverview(ledger.db, {
        range, now: qNow(), settings: ledger.getSettings(),
      });
      return sendJson(req, res, 200, result);
    }

    if (pathname === '/api/usage') {
      if (method !== 'GET') return methodNotAllowed(req, res, ['GET']);
      const period = getEnum(query, 'period', PERIODS, '24h');
      const result = getAnalytics().getUsage(ledger.db, {
        period, now: qNow(), settings: ledger.getSettings(),
      });
      return sendJson(req, res, 200, result);
    }

    if (pathname === '/api/activity') {
      if (method !== 'GET') return methodNotAllowed(req, res, ['GET']);
      const result = getAnalytics().getActivity(ledger.db, { now: qNow() });
      return sendJson(req, res, 200, result);
    }

    if (pathname === '/api/activity/day') {
      if (method !== 'GET') return methodNotAllowed(req, res, ['GET']);
      const date = hasOwn(query, 'date') ? validateDateValue(query.date) : validateDateValue('');
      const result = getAnalytics().getActivityDay(ledger.db, { date, now: qNow() });
      return sendJson(req, res, 200, result);
    }

    if (pathname === '/api/sessions') {
      if (method !== 'GET') return methodNotAllowed(req, res, ['GET']);
      const range = getEnum(query, 'range', RANGES, 'all');
      const sort = getEnum(query, 'sort', SESSION_SORTS, 'recent');
      const filter = getEnum(query, 'filter', SESSION_FILTERS, 'all');
      const q = hasOwn(query, 'q') ? query.q : '';
      const project = hasOwn(query, 'project') ? query.project : 'all';
      const result = getAnalytics().getSessions(ledger.db, {
        range, q, sort, filter, project, now: qNow(),
      });
      return sendJson(req, res, 200, result);
    }

    if (pathname.startsWith('/api/sessions/')) {
      const rawId = pathname.slice('/api/sessions/'.length);
      if (rawId === '') return apiNotFound(req, res);
      if (method !== 'GET') return methodNotAllowed(req, res, ['GET']);
      let id;
      try {
        id = decodeURIComponent(rawId);
      } catch {
        throw badRequest('Invalid session id');
      }
      const detail = getAnalytics().getSessionDetail(ledger.db, { id, now: qNow() });
      if (detail === null || detail === undefined) {
        return sendJson(req, res, 404, errorBody('not_found', 'Session not found'));
      }
      return sendJson(req, res, 200, detail);
    }

    if (pathname === '/api/models') {
      if (method !== 'GET') return methodNotAllowed(req, res, ['GET']);
      const range = getEnum(query, 'range', RANGES, 'all');
      const result = getAnalytics().getModels(ledger.db, { range, now: qNow() });
      return sendJson(req, res, 200, result);
    }

    if (pathname === '/api/tools') {
      if (method !== 'GET') return methodNotAllowed(req, res, ['GET']);
      const range = getEnum(query, 'range', RANGES, 'all');
      const result = getAnalytics().getTools(ledger.db, { range, now: qNow() });
      return sendJson(req, res, 200, result);
    }

    if (pathname === '/api/records') {
      if (method !== 'GET') return methodNotAllowed(req, res, ['GET']);
      validateRecordsQuery(query);
      const result = getAnalytics().getRecords(ledger.db, { query, now: qNow() });
      return sendJson(req, res, 200, result);
    }

    if (pathname === '/api/export') {
      if (method !== 'GET') return methodNotAllowed(req, res, ['GET']);
      const type = getEnum(query, 'type', EXPORT_TYPES, 'records');
      const format = getEnum(query, 'format', EXPORT_FORMATS, 'csv');
      validateExportQuery(query);
      const result = getAnalytics().getExport(ledger.db, { type, query, now: qNow() });
      return sendDownload(req, res, result || {}, type, format);
    }

    return apiNotFound(req, res);
  }

  async function route(req, res) {
    const method = String(req.method || 'GET').toUpperCase();
    let url;
    try {
      url = new URL(req.url || '/', 'http://127.0.0.1');
    } catch {
      sendJson(req, res, 400, errorBody('bad_request', 'Invalid request URL'));
      return;
    }
    const pathname = url.pathname;
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      await routeApi(req, res, method, pathname, url);
      return;
    }
    await routeStatic(req, res, method, pathname);
  }

  function handleError(err, req, res) {
    const isBad = !!(err && err.code === 'BAD_REQUEST');
    const isHttp = !!(err && err.expose && Number.isInteger(err.httpStatus) && err.httpStatus >= 400 && err.httpStatus < 600);
    if (!isBad && !isHttp) {
      console.error('[larpcode-usage]', err && err.message ? err.message : String(err));
    }
    if (res.headersSent || res.writableEnded) {
      destroyQuietly(res);
      return;
    }
    if (isBad) {
      sendJson(req, res, 400, errorBody('bad_request', err.message || 'Bad request'));
      return;
    }
    if (isHttp) {
      sendJson(req, res, err.httpStatus, errorBody(err.errorCode || 'bad_request', err.message || 'Bad request'));
      return;
    }
    sendJson(req, res, 500, errorBody('internal', 'Internal server error'));
  }

  async function handle(req, res) {
    if (req && typeof req.on === 'function') req.on('error', () => {});
    if (res && typeof res.on === 'function') res.on('error', () => {});
    try {
      await route(req, res);
    } catch (err) {
      try {
        handleError(err, req, res);
      } catch {
        destroyQuietly(res);
      }
    }
  }

  let closePromise = null;
  async function close() {
    if (!closePromise) {
      closePromise = (async () => {
        try { ledger.close(); } catch { /* ignore */ }
      })();
    }
    return closePromise;
  }

  return { handle, ledger, close };
}

// ---------------------------------------------------------------------------
// SyncCoordinator — single-flight sync on a worker thread
// ---------------------------------------------------------------------------

/**
 * Owns the sync worker and serializes sync requests. Every trigger() promise
 * resolves (never rejects) to one of:
 *   { ok: true } | { ok: false, error, crashed } | { skipped: true } | { cancelled: true }
 */
function createSyncCoordinator({ ledger, nowMs, workerPath, delayMs = 0 } = {}) {
  const workerScript = typeof workerPath === 'string' && workerPath.trim() !== ''
    ? workerPath
    : DEFAULT_WORKER_PATH;
  const delayNum = Number(delayMs);
  const delay = Number.isFinite(delayNum) && delayNum > 0 ? Math.trunc(delayNum) : 0;

  function clock() {
    let value;
    try {
      value = typeof nowMs === 'function' ? nowMs() : nowMs;
    } catch {
      value = Date.now();
    }
    const n = Number(value);
    return Number.isFinite(n) ? Math.trunc(n) : Date.now();
  }

  let worker = null;
  let nextId = 1;
  const pending = new Map(); // id -> { id, resolve, srcPath, syncAt }
  let current = null; // { promise, srcPath, startedAt, kind } — in-flight job only
  let queued = null; // { srcPath, kind, promise } — follow-up for a different source path
  let closing = false;
  let closePromise = null;
  const stats = { started: 0, completed: 0, failed: 0, skipped: 0, joined: 0, crashed: 0 };

  function resolvePendingCrashed(message) {
    const entries = Array.from(pending.values());
    pending.clear();
    for (const entry of entries) {
      try {
        entry.resolve({ type: 'result', id: entry.id, ok: false, crashed: true, error: message });
      } catch { /* ignore */ }
    }
  }

  function failWorker(w, err, fallbackMessage) {
    if (w !== worker) return;
    if (closing) {
      worker = null;
      return;
    }
    worker = null;
    let message;
    if (err && err.message) message = String(err.message);
    else if (err) message = String(err);
    else message = String(fallbackMessage || 'Sync worker failed');
    resolvePendingCrashed(message);
    try {
      const p = w.terminate();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch { /* ignore */ }
  }

  function ensureWorker() {
    if (worker) return worker;
    const w = new Worker(workerScript);
    worker = w;
    try { if (typeof w.unref === 'function') w.unref(); } catch { /* ignore */ }
    w.on('message', (msg) => {
      if (w !== worker) return;
      if (!msg || msg.type !== 'result') return;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      entry.resolve(msg);
    });
    w.on('messageerror', (err) => {
      failWorker(w, err, 'Sync worker message error');
    });
    w.on('error', (err) => {
      failWorker(w, err, 'Sync worker error');
    });
    w.on('exit', (code) => {
      if (w !== worker) return; // stale worker's exit after error/crash or close
      if (closing) {
        worker = null;
        return;
      }
      if (code !== 0 || pending.size > 0) {
        failWorker(w, null, `Sync worker exited unexpectedly (code ${code})`);
      } else {
        worker = null;
      }
    });
    return w;
  }

  function startJob({ kind, force, srcPath }) {
    if (closing) return Promise.resolve({ cancelled: true });

    if (!force) {
      try {
        const lastSyncError = ledger.getStatus().source.lastSyncError;
        const stored = ledger.getSourceFingerprint();
        if (lastSyncError === null && stored !== '' && stored === fingerprintSource(srcPath)) {
          stats.skipped += 1;
          return Promise.resolve({ skipped: true });
        }
      } catch { /* fall through to a full sync */ }
    }

    const syncAt = clock();
    const startedAt = Date.now();

    let w;
    try {
      w = ensureWorker();
    } catch (err) {
      stats.crashed += 1;
      const message = String((err && err.message) || err || 'Failed to start sync worker');
      try { ledger.recordSyncFailure(srcPath, new Error(message), syncAt); } catch { /* ignore */ }
      return Promise.resolve({ ok: false, error: message, crashed: true });
    }

    const id = nextId++;
    let resolveJob;
    const jobPromise = new Promise((resolve) => { resolveJob = resolve; });
    pending.set(id, { id, resolve: resolveJob, srcPath, syncAt });

    let wrapped;
    wrapped = jobPromise.then((r) => {
      try {
        if (r && r.cancelled) return { cancelled: true };
        if (r && r.ok) {
          stats.completed += 1;
          return { ok: true };
        }
        if (r && r.crashed) {
          stats.crashed += 1;
          const message = String(r.error || 'Sync worker crashed');
          try { ledger.recordSyncFailure(srcPath, new Error(message), syncAt); } catch { /* ignore */ }
          return { ok: false, error: message, crashed: true };
        }
        stats.failed += 1;
        return { ok: false, error: String((r && r.error) || 'Sync failed'), crashed: false };
      } catch (err) {
        return { ok: false, error: String((err && err.message) || err), crashed: false };
      }
    }).finally(() => {
      if (current && current.promise === wrapped) current = null;
    });

    current = { promise: wrapped, srcPath, startedAt, kind };
    let posted = false;
    try {
      w.postMessage({ type: 'sync', id, ledgerPath: ledger.ledgerPath, srcPath, syncAt, delayMs: delay });
      posted = true;
    } catch (err) {
      pending.delete(id);
      try {
        resolveJob({ type: 'result', id, ok: false, crashed: true, error: String((err && err.message) || err) });
      } catch { /* ignore */ }
    }
    if (posted) stats.started += 1;
    return wrapped;
  }

  function trigger({ kind = 'auto', force = false, srcPath } = {}) {
    if (closing) return Promise.resolve({ cancelled: true });
    let src;
    try {
      src = srcPath || ledger.resolvedSourcePath();
    } catch {
      src = srcPath || '';
    }

    if (current) {
      if (current.srcPath === src) {
        // Latest path wins: joining the in-flight source supersedes any queued
        // follow-up for a different path.
        if (queued && queued.srcPath !== src) queued = null;
        stats.joined += 1;
        return current.promise;
      }
      if (queued && queued.srcPath === src) {
        return queued.promise;
      }
      // Different source (settings path change while an old-path sync runs):
      // chain a forced follow-up after the current job; latest path wins.
      const entry = { srcPath: src, kind, promise: null };
      const prev = current.promise;
      const p = prev.then(() => {
        if (queued !== entry) {
          // Superseded by a newer path: do not start this one; settle with the
          // newest queued entry's outcome instead.
          return queued ? queued.promise : { cancelled: true };
        }
        queued = null;
        if (closing) return { cancelled: true };
        return trigger({ kind: entry.kind, force: true, srcPath: entry.srcPath });
      });
      entry.promise = p;
      p.finally(() => {
        if (queued === entry) queued = null;
      }).catch(() => {});
      queued = entry;
      return p;
    }
    return startJob({ kind, force, srcPath: src });
  }

  function close() {
    if (closePromise) return closePromise;
    closing = true;
    const entries = Array.from(pending.values());
    pending.clear();
    for (const entry of entries) {
      try { entry.resolve({ cancelled: true }); } catch { /* ignore */ }
    }
    const w = worker;
    worker = null;
    closePromise = (async () => {
      if (w) {
        try { await w.terminate(); } catch { /* ignore */ }
      }
    })();
    return closePromise;
  }

  return {
    trigger,
    close,
    isSyncing: () => current !== null,
    startedAt: () => (current ? current.startedAt : null),
    kind: () => (current ? current.kind : null),
    stats,
  };
}

// ---------------------------------------------------------------------------
// startServer
// ---------------------------------------------------------------------------

async function startServer({
  dataDir,
  port = 0,
  now,
  workerPath,
  syncDelayMs = 0,
  settingsSyncWaitMs = 3000,
} = {}) {
  const listenPort = normalizePort(port);
  const resolvedWorkerPath = typeof workerPath === 'string' && workerPath.trim() !== ''
    ? workerPath
    : DEFAULT_WORKER_PATH;
  const delayNum = Number(syncDelayMs);
  if (!Number.isFinite(delayNum) || delayNum < 0) {
    throw new RangeError(`Invalid syncDelayMs: ${syncDelayMs}`);
  }
  const settingsWaitNum = Number(settingsSyncWaitMs);
  if (!Number.isFinite(settingsWaitNum) || settingsWaitNum < 0) {
    throw new RangeError(`Invalid settingsSyncWaitMs: ${settingsSyncWaitMs}`);
  }

  let closing = false;
  let closePromise = null;
  let app = null;
  let ledger = null;
  let coordinator = null;
  const timer = { handle: null, stopped: false };

  function clearTimer() {
    if (timer.handle) {
      clearTimeout(timer.handle);
      timer.handle = null;
    }
  }

  function scheduleNextSync() {
    clearTimer();
    if (timer.stopped || closing) return;
    let seconds = DEFAULT_REFRESH_SECONDS;
    try { seconds = clampRefreshSeconds(ledger.getSettings().refreshSeconds); } catch { seconds = DEFAULT_REFRESH_SECONDS; }
    timer.handle = setTimeout(() => {
      timer.handle = null;
      if (timer.stopped || closing) return;
      try {
        coordinator.trigger({ kind: 'auto', force: false }).catch(() => {}).finally(() => {
          if (!timer.stopped && !closing) scheduleNextSync();
        }).catch(() => {});
      } catch {
        if (!timer.stopped && !closing) scheduleNextSync();
      }
    }, seconds * 1000);
    if (timer.handle && typeof timer.handle.unref === 'function') timer.handle.unref();
  }

  const nowFn = normalizeNow(now);
  const syncRuntime = { coordinator: null, settingsSyncWaitMs: Math.trunc(settingsWaitNum) };

  app = await createApp({
    dataDir,
    now: nowFn,
    onSettingsChanged: () => { scheduleNextSync(); },
    syncRuntime,
  });
  ledger = app.ledger;

  coordinator = createSyncCoordinator({
    ledger,
    nowMs: () => nowFn(),
    workerPath: resolvedWorkerPath,
    delayMs: Math.trunc(delayNum),
  });
  syncRuntime.coordinator = coordinator;

  const server = http.createServer((req, res) => {
    Promise.resolve(app.handle(req, res)).catch(() => destroyQuietly(res));
  });

  try {
    await new Promise((resolve, reject) => {
      const onError = (err) => {
        server.removeListener('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.removeListener('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(listenPort, '127.0.0.1');
    });
  } catch (err) {
    timer.stopped = true;
    clearTimer();
    try { await coordinator.close(); } catch { /* ignore */ }
    try { await app.close(); } catch { /* ignore */ }
    try { server.close(); } catch { /* ignore */ }
    throw err;
  }

  server.on('error', (err) => {
    console.error('[larpcode-usage]', err && err.message ? err.message : String(err));
  });

  const address = server.address();
  const actualPort = address && typeof address === 'object' ? address.port : listenPort;
  const url = `http://127.0.0.1:${actualPort}`;

  // Listen first, then sync off the event loop. startServer() still resolves
  // only after the initial sync commits so callers see synced data, while
  // /api/status already answers during the initial sync.
  const initial = coordinator.trigger({ kind: 'initial', force: true });
  scheduleNextSync();
  await initial;

  async function close() {
    if (closePromise) return closePromise;
    closePromise = (async () => {
      closing = true;
      timer.stopped = true;
      clearTimer();
      try { await coordinator.close(); } catch { /* ignore */ }
      await new Promise((resolve) => {
        let done = false;
        let fallback = null;
        const finish = () => {
          if (done) return;
          done = true;
          if (fallback) {
            clearTimeout(fallback);
            fallback = null;
          }
          resolve();
        };
        try {
          if (typeof server.closeIdleConnections === 'function') server.closeIdleConnections();
        } catch { /* ignore */ }
        fallback = setTimeout(() => {
          fallback = null;
          try {
            if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
          } catch { /* ignore */ }
        }, 300);
        if (fallback && typeof fallback.unref === 'function') fallback.unref();
        try {
          server.close((err) => {
            if (err && err.code !== 'ERR_SERVER_NOT_RUNNING') { /* ignore */ }
            finish();
          });
        } catch (err) {
          if (!err || err.code !== 'ERR_SERVER_NOT_RUNNING') { /* ignore */ }
          finish();
        }
      });
      try { await app.close(); } catch { /* ignore */ }
    })();
    return closePromise;
  }

  return { url, port: actualPort, close, ledger, server, sync: coordinator };
}

// ---------------------------------------------------------------------------
// CLI entry point
// ---------------------------------------------------------------------------

if (require.main === module) {
  const cliPort = Number(process.env.PORT) || DEFAULT_PORT;
  startServer({ port: cliPort }).then((running) => {
    console.log('LarpCode Usage server listening on ' + running.url);
    let stopping = false;
    const shutdown = () => {
      if (stopping) return;
      stopping = true;
      running.close().then(() => process.exit(0), () => process.exit(0));
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  }).catch((err) => {
    const message = err && err.message ? err.message : String(err);
    if (err && err.code === 'EADDRINUSE') {
      console.error(`[larpcode-usage] Failed to start: port ${cliPort} is already in use. Set PORT to a different port. (${message})`);
    } else {
      console.error(`[larpcode-usage] Failed to start server: ${message}`);
    }
    process.exit(1);
  });
}

module.exports = { createApp, startServer, createSyncCoordinator };

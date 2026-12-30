'use strict';

/**
 * Shared test helpers for LarpCode Usage tests. CommonJS, Node built-ins only.
 * Loading this module never touches user data and never loads server.js.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function restoreEnv(saved) {
  for (const [key, value] of saved) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function sleepSync(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    /* ignore */
  }
}

/**
 * Create a unique temporary directory under the OS temp directory.
 * @param {string} [prefix='larpcode-usage-'] Directory name prefix.
 * @returns {string} Absolute path of the created directory.
 */
function makeTempDir(prefix = 'larpcode-usage-') {
  const raw = typeof prefix === 'string' && prefix.length > 0 ? prefix : 'larpcode-usage-';
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]+/g, '-');
  const base = cleaned.endsWith('-') || cleaned.endsWith('_') ? cleaned : `${cleaned}-`;
  return fs.mkdtempSync(path.join(os.tmpdir(), base));
}

/**
 * Recursively remove a directory, retrying transient Windows locks; never throws.
 * @param {string} dir Directory path to remove.
 * @returns {boolean} True when the directory no longer exists.
 */
function rmDir(dir) {
  if (typeof dir !== 'string' || dir.length === 0) return true;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 30 });
    } catch {
      /* retry below */
    }
    let exists = true;
    try { exists = fs.existsSync(dir); } catch { exists = false; }
    if (!exists) return true;
    if (attempt < 3) sleepSync(50 * (attempt + 1));
  }
  try { return !fs.existsSync(dir); } catch { return false; }
}

/**
 * Write an object as pretty-printed JSON, creating parent directories as needed.
 * @param {string} filePath Destination file path.
 * @param {*} obj JSON-serializable value.
 * @returns {string} The file path written.
 */
function writeJsonFile(filePath, obj) {
  if (typeof filePath !== 'string' || !filePath) throw new TypeError('writeJsonFile requires a file path');
  const text = JSON.stringify(obj, null, 2);
  if (text === undefined) throw new TypeError('writeJsonFile value is not JSON-serializable');
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${text}\n`, 'utf8');
  return filePath;
}

/**
 * Resolve after a delay.
 * @param {number} ms Delay in milliseconds.
 * @returns {Promise<void>}
 */
function sleep(ms) {
  const delay = Math.max(0, Number(ms) || 0);
  return new Promise((resolve) => setTimeout(resolve, delay));
}

/**
 * Find the first canary present in a serialized string.
 * @param {string} serializedText Text to scan (e.g. JSON.stringify of a response or DB rows).
 * @param {string[]|object|string} canaries Canary strings, or an object whose values are canaries.
 * @returns {string|null} The offending canary string, or null when none is found.
 */
function findCanary(serializedText, canaries) {
  const text = typeof serializedText === 'string' ? serializedText : String(serializedText ?? '');
  let list;
  if (Array.isArray(canaries)) list = canaries;
  else if (typeof canaries === 'string') list = [canaries];
  else if (canaries && typeof canaries === 'object') list = Object.values(canaries);
  else list = [];
  for (const item of list) {
    if (typeof item === 'string' && item.length > 0 && text.includes(item)) return item;
  }
  return null;
}

/**
 * Start the real backend against a fixture DB and a temp data dir, restoring env on close.
 * `settings`, when given, is written to `<dataDir>/settings.json` before boot.
 * @param {object} [options={}] Options.
 * @param {{dbPath: string}|string} options.fixtureDb Fixture result from createFixtureDb (or DB path).
 * @param {object} [options.settings] Initial settings.json content.
 * @param {number|Function} [options.now] Fixed clock passed to startServer.
 * @param {object} [options.env] Extra env vars set for the server (undefined values unset).
 * @returns {Promise<object>} `{ ...handle, url, dataDir, dbPath, close }`.
 */
async function startTestServer({ fixtureDb, settings, now, env } = {}) {
  const dbPath = typeof fixtureDb === 'string' ? fixtureDb : fixtureDb && fixtureDb.dbPath;
  if (typeof dbPath !== 'string' || !dbPath) {
    throw new TypeError('startTestServer requires fixtureDb with a dbPath');
  }

  const saved = new Map();
  const extraEnv = env && typeof env === 'object' ? env : {};
  const keys = new Set(['LARPCODE_DB', 'LARPCODE_USAGE_DATA_DIR', ...Object.keys(extraEnv)]);
  for (const key of keys) saved.set(key, process.env[key]);

  let dataDir = null;
  let handle = null;
  try {
    dataDir = makeTempDir('larpcode-usage-data-');
    for (const [key, value] of Object.entries(extraEnv)) {
      if (value === undefined || value === null) delete process.env[key];
      else process.env[key] = String(value);
    }
    process.env.LARPCODE_DB = dbPath;
    process.env.LARPCODE_USAGE_DATA_DIR = dataDir;
    if (settings !== undefined) writeJsonFile(path.join(dataDir, 'settings.json'), settings);

    // Lazy require: requiring helpers.js alone must work even while server.js is absent.
    const serverModule = require('../src/server/server.js');
    if (!serverModule || typeof serverModule.startServer !== 'function') {
      throw new Error('src/server/server.js does not export startServer()');
    }
    handle = await serverModule.startServer({ dataDir, port: 0, now });
    if (!handle || typeof handle !== 'object') {
      throw new Error('startServer() did not return a handle object');
    }
  } catch (err) {
    restoreEnv(saved);
    if (dataDir) rmDir(dataDir);
    throw err;
  }

  let address = null;
  try {
    if (handle.server && typeof handle.server.address === 'function') address = handle.server.address();
  } catch { address = null; }
  const url = handle.url || (address && typeof address === 'object' && address.port
    ? `http://127.0.0.1:${address.port}` : '');

  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    try {
      if (typeof handle.close === 'function') await handle.close();
    } finally {
      restoreEnv(saved);
    }
  }

  return { ...handle, url, dataDir, dbPath, close };
}

/**
 * Fetch JSON from the test server without throwing on HTTP 4xx/5xx.
 * @param {string} baseUrl Server origin, e.g. http://127.0.0.1:12345.
 * @param {string} pathname Request path (and optional query string).
 * @param {object} [options={}] Request options.
 * @param {string} [options.method='GET'] HTTP method.
 * @param {*} [options.body] Request body; plain objects/arrays are JSON-stringified.
 * @param {Headers|object} [options.headers] Extra request headers.
 * @returns {Promise<{status:number, headers:Object<string,string>, body:*, text:string}>}
 */
async function fetchJson(baseUrl, pathname, { method = 'GET', body, headers } = {}) {
  const base = String(baseUrl || '');
  const target = new URL(String(pathname ?? ''), base.endsWith('/') ? base : `${base}/`).toString();
  const requestHeaders = new Headers(headers || {});
  let requestBody = body;
  const isJsonBody = body !== null && typeof body === 'object' &&
    !(body instanceof ArrayBuffer) && !ArrayBuffer.isView(body) &&
    !(body instanceof URLSearchParams) &&
    !(typeof FormData !== 'undefined' && body instanceof FormData) &&
    !(typeof Blob !== 'undefined' && body instanceof Blob);
  if (isJsonBody) {
    if (!requestHeaders.has('content-type')) requestHeaders.set('content-type', 'application/json');
    requestBody = JSON.stringify(body);
  } else if (body === null || body === undefined) {
    requestBody = undefined;
  }

  const response = await fetch(target, { method, headers: requestHeaders, body: requestBody });
  const text = await response.text();
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  let parsed = null;
  if (text.length > 0 && (contentType.includes('application/json') || contentType.includes('+json') || contentType.includes('json'))) {
    try { parsed = JSON.parse(text); } catch { parsed = null; }
  }
  return {
    status: response.status,
    headers: Object.fromEntries(response.headers.entries()),
    body: parsed,
    text,
  };
}

module.exports = {
  makeTempDir,
  rmDir,
  startTestServer,
  fetchJson,
  writeJsonFile,
  sleep,
  findCanary,
};

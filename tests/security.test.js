'use strict';

/**
 * Lane F — Security and static-integrity tests against the real server with a
 * deterministic fixture ledger. Uses only temp directories and an ephemeral
 * loopback port; no external network access.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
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
const PROJECT_ROOT = path.resolve(__dirname, '..');

let fixtureDir;
let fx;
let srv;

function assertSecurityHeaders(headers, { noStore = false, label = '' } = {}) {
  const prefix = label ? `${label}: ` : '';
  assert.equal(headers.get('x-content-type-options'), 'nosniff', `${prefix}x-content-type-options`);
  assert.equal(headers.get('referrer-policy'), 'no-referrer', `${prefix}referrer-policy`);
  assert.equal(headers.get('x-frame-options'), 'DENY', `${prefix}x-frame-options`);
  const csp = headers.get('content-security-policy') || '';
  assert.ok(csp.includes("default-src 'self'"), `${prefix}CSP should contain default-src 'self' (got: ${csp})`);
  assert.ok(csp.includes("script-src 'self'"), `${prefix}CSP should contain script-src 'self' (got: ${csp})`);
  if (noStore) {
    assert.equal(headers.get('cache-control'), 'no-store', `${prefix}cache-control`);
  }
}

function assertApiError(res, status, code, label = '') {
  const prefix = label ? `${label}: ` : '';
  assert.equal(res.status, status, `${prefix}expected HTTP ${status}, got ${res.status} (${res.text.slice(0, 200)})`);
  assert.ok(res.body && typeof res.body === 'object', `${prefix}expected JSON error body`);
  assert.ok(res.body.error && typeof res.body.error === 'object', `${prefix}expected { error: { code, message } } shape`);
  assert.equal(res.body.error.code, code, `${prefix}unexpected error code`);
  assert.equal(typeof res.body.error.message, 'string', `${prefix}error.message must be a string`);
  assert.ok(res.body.error.message.length > 0, `${prefix}error.message must not be empty`);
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
// Headers + routing
// ---------------------------------------------------------------------------

test('API, static, 404, and export responses carry required security headers', async () => {
  const probes = [
    { pathname: '/api/status', expected: 200, noStore: true },
    { pathname: '/', expected: 200, noStore: false },
    { pathname: '/js/core.js', expected: 200, noStore: false },
    { pathname: '/api/nope', expected: 404, noStore: true },
    { pathname: '/api/export?type=records&format=csv', expected: 200, noStore: true },
  ];

  for (const probe of probes) {
    const res = await fetch(srv.url + probe.pathname, { redirect: 'manual' });
    assert.equal(res.status, probe.expected, `${probe.pathname} status`);
    assertSecurityHeaders(res.headers, { noStore: probe.noStore, label: probe.pathname });
    await res.arrayBuffer();
  }
});

test('unknown API paths return 404 JSON and unsupported methods return 405 JSON', async () => {
  for (const pathname of ['/api/nope', '/api', '/api/']) {
    const res = await fetchJson(srv.url, pathname);
    assertApiError(res, 404, 'not_found', pathname);
  }

  const methodCases = [
    ['DELETE', '/api/status'],
    ['POST', '/api/overview'],
    ['PUT', '/api/records'],
    ['GET', '/api/sync'],
  ];
  for (const [method, pathname] of methodCases) {
    const res = await fetchJson(srv.url, pathname, { method });
    assert.equal(res.status, 405, `${method} ${pathname} should be 405`);
    assert.match(res.headers['content-type'] || '', /^application\/json/i, `${method} ${pathname} should be JSON`);
    assert.ok(res.body && res.body.error && typeof res.body.error === 'object', `${method} ${pathname} error shape`);
    assert.equal(typeof res.body.error.code, 'string', `${method} ${pathname} error.code`);
    assert.ok(res.body.error.code.length > 0);
    assert.equal(typeof res.body.error.message, 'string', `${method} ${pathname} error.message`);
    assert.ok(res.body.error.message.length > 0);
  }

  const sync = await fetchJson(srv.url, '/api/sync', { method: 'POST' });
  assert.equal(sync.status, 200);
  assert.equal(sync.body.ok, true);
});

// ---------------------------------------------------------------------------
// Path traversal + static method handling
// ---------------------------------------------------------------------------

test('static path traversal probes are rejected and never expose project files', async () => {
  const probes = [
    '/%2e%2e/package.json',
    '/..%2fpackage.json',
    '/..%5cpackage.json',
    '/%2e%2e%5cpackage.json',
    '/js/%2e%2e/%2e%2e/package.json',
    '/%00',
    '/js/core.js%00.txt',
  ];

  for (const probe of probes) {
    const res = await fetch(srv.url + probe, { redirect: 'manual' });
    const body = await res.text();
    assert.notEqual(res.status, 200, `${probe} must not return 200`);
    assert.ok(res.status >= 400 && res.status < 500, `${probe} should be a 4xx rejection, got ${res.status}`);
    assert.ok(!body.includes('"larpcode-usage"'), `${probe} leaked package.json name`);
    assert.ok(!body.includes('devDependencies'), `${probe} leaked package.json devDependencies`);
  }

  const post = await fetch(`${srv.url}/`, { method: 'POST', redirect: 'manual' });
  const postBody = await post.text();
  assert.equal(post.status, 405, 'POST / should be 405');
  assert.match(post.headers.get('allow') || '', /GET/i, 'POST / Allow header should include GET');
  assert.ok(postBody.length > 0);

  const head = await fetch(`${srv.url}/`, { method: 'HEAD', redirect: 'manual' });
  const headBody = await head.text();
  assert.equal(head.status, 200, 'HEAD / should be 200');
  assert.equal(headBody, '', 'HEAD / response body must be empty');
  assert.match(head.headers.get('content-type') || '', /^text\/html/i);

  const valid = await fetch(`${srv.url}/js/core.js`, { redirect: 'manual' });
  assert.equal(valid.status, 200, 'valid static file should still be served after probes');
  await valid.arrayBuffer();
});

// ---------------------------------------------------------------------------
// Malformed request targets
// ---------------------------------------------------------------------------

test('malformed session ids return 400 and encoded traversal returns sanitized 404 JSON', async () => {
  const malformed = await fetchJson(srv.url, '/api/sessions/%E0%A4%A');
  assertApiError(malformed, 400, 'bad_request', 'malformed percent-encoding session id');

  const traversal = await fetchJson(srv.url, '/api/sessions/..%2f..%2fetc');
  assertApiError(traversal, 404, 'not_found', 'encoded traversal session id');
  assert.ok(!/etc/i.test(JSON.stringify(traversal.body)), '404 body must not reflect path fragments');
  assert.equal('stack' in traversal.body.error, false, '404 body must not include a stack trace');
});

// ---------------------------------------------------------------------------
// Body size limit
// ---------------------------------------------------------------------------

test('oversized PUT /api/settings body returns 413 JSON and leaves the server healthy', async () => {
  const bigBody = JSON.stringify({ theme: 'light', padding: 'x'.repeat(71 * 1024) });
  assert.ok(Buffer.byteLength(bigBody, 'utf8') > 70 * 1024, 'test body should exceed 70 KB');

  const res = await fetchJson(srv.url, '/api/settings', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: bigBody,
  });
  assertApiError(res, 413, 'bad_request', 'oversized settings body');

  const after = await fetchJson(srv.url, '/api/status');
  assert.equal(after.status, 200, 'server should still answer after oversized body');
  assert.equal(after.body.ok, true);
  assert.equal(after.body.ledger.records, 9);
});

// ---------------------------------------------------------------------------
// Static integrity
// ---------------------------------------------------------------------------

test('every asset referenced by public/index.html exists and has the right content type', async () => {
  const indexPath = path.join(PROJECT_ROOT, 'public', 'index.html');
  const html = fs.readFileSync(indexPath, 'utf8');

  const refs = [];
  const attrRe = /<(?:link|script)\b[^>]*?\b(?:href|src)\s*=\s*"([^"]+)"/gi;
  let match;
  while ((match = attrRe.exec(html)) !== null) refs.push(match[1]);
  assert.ok(refs.length > 0, 'index.html should reference local assets');

  const requiredRefs = [
    'assets/favicon.svg',
    'styles/tokens.css',
    'styles/base.css',
    'styles/shell.css',
    'styles/charts.css',
    'styles/pages/overview.css',
    'styles/pages/usage.css',
    'styles/pages/activity.css',
    'styles/pages/sessions.css',
    'styles/pages/models.css',
    'styles/pages/tools.css',
    'styles/pages/records.css',
    'styles/pages/settings.css',
    'js/core.js',
  ];
  for (const ref of requiredRefs) {
    assert.ok(refs.includes(ref), `index.html should reference ${ref}`);
  }

  for (const ref of refs) {
    assert.ok(!/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(ref), `asset reference must be local: ${ref}`);
    const assetPath = `/${ref.replace(/^\.\//, '').replace(/^\/+/, '')}`;
    const res = await fetch(srv.url + assetPath, { redirect: 'manual' });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    assert.equal(res.status, 200, `${assetPath} referenced by index.html should return 200`);
    if (assetPath.endsWith('.css')) {
      assert.match(contentType, /^text\/css/i, `${assetPath} content-type`);
    } else if (assetPath.endsWith('.js')) {
      assert.match(contentType, /^text\/javascript/i, `${assetPath} content-type`);
    } else if (assetPath.endsWith('.svg')) {
      assert.match(contentType, /^image\/svg\+xml/i, `${assetPath} content-type`);
    }
    await res.arrayBuffer();
  }
});

// ---------------------------------------------------------------------------
// Canary leakage
// ---------------------------------------------------------------------------

test('no canary leaks in API/export responses or raw ledger SQLite files', async () => {
  const dayA = fx.summary.dayKeys.A;
  const paths = [
    '/api/overview?range=all',
    '/api/usage?period=all',
    '/api/activity',
    `/api/activity/day?date=${dayA}`,
    '/api/sessions?range=all',
    '/api/sessions/ses_root1',
    '/api/sessions/ses_child1',
    '/api/models?range=all',
    '/api/tools?range=all',
    '/api/records?pageSize=200',
    '/api/export?type=records&format=csv',
    '/api/export?type=records&format=json',
    '/api/export?type=daily&format=json',
    '/api/export?type=sessions&format=json',
    '/api/status',
    '/api/settings',
  ];

  const bodies = [];
  for (const pathname of paths) {
    const res = await fetchJson(srv.url, pathname);
    assert.equal(res.status, 200, `${pathname} should return 200`);
    const found = findCanary(res.text, fx.summary.canaries);
    assert.equal(found, null, `${pathname} leaked canary: ${found}`);
    bodies.push(res.text);
  }
  assert.equal(findCanary(bodies.join('\n'), fx.summary.canaries), null, 'combined API bodies leaked a canary');

  const ledgerPath = path.join(srv.dataDir, 'ledger.sqlite');
  assert.ok(fs.existsSync(ledgerPath), `ledger should exist at ${ledgerPath}`);
  const filesToScan = [ledgerPath];
  const walPath = `${ledgerPath}-wal`;
  if (fs.existsSync(walPath)) filesToScan.push(walPath);

  for (const file of filesToScan) {
    const buf = fs.readFileSync(file);
    for (const canary of fx.summary.canaries) {
      assert.equal(
        buf.includes(Buffer.from(canary, 'utf8')),
        false,
        `${path.basename(file)} leaked canary bytes: ${canary}`,
      );
    }
    assert.equal(findCanary(buf.toString('utf8'), fx.summary.canaries), null, `${path.basename(file)} leaked a canary`);
  }
});

// ---------------------------------------------------------------------------
// Binding + export header injection
// ---------------------------------------------------------------------------

test('server is bound to loopback 127.0.0.1 only', () => {
  assert.ok(srv.url.startsWith('http://127.0.0.1:'), `srv.url should use 127.0.0.1, got ${srv.url}`);
  const address = srv.server.address();
  assert.equal(address.address, '127.0.0.1');
  assert.ok(address.port > 0);
  assert.equal(srv.url, `http://127.0.0.1:${address.port}`);
});

test('export enum parameters reject CRLF header-injection attempts', async () => {
  const attempts = [
    '/api/export?type=records&format=csv%0d%0aX-Injected:1',
    '/api/export?type=records%0d%0aX-Injected:1&format=csv',
  ];

  for (const pathname of attempts) {
    const res = await fetchJson(srv.url, pathname);
    assertApiError(res, 400, 'bad_request', pathname);
    assert.equal(res.headers['x-injected'], undefined, `${pathname} must not inject X-Injected header`);
    assert.ok(
      !(res.headers['content-disposition'] || '').includes('X-Injected'),
      `${pathname} must not reflect injection text into Content-Disposition`,
    );
  }
});

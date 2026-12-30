'use strict';

/**
 * Lane F — Frontend static integrity tests.
 *
 * Pure static/Node checks: no browser, no server spawn, no network, no real
 * data directories. Covers index.html, the 8 page modules, CSS tokens/scoping,
 * page class usage, icons, charts (minimal DOM stub), core.js exports/hooks,
 * and prompt-text leaks.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const JS_DIR = path.join(PUBLIC_DIR, 'js');
const PAGES_DIR = path.join(JS_DIR, 'pages');
const STYLES_DIR = path.join(PUBLIC_DIR, 'styles');
const PAGES_STYLES_DIR = path.join(STYLES_DIR, 'pages');

const PAGES = ['overview', 'usage', 'activity', 'sessions', 'models', 'tools', 'records', 'settings'];
const PAGE_PREFIX = {
  overview: 'ov',
  usage: 'us',
  activity: 'ac',
  sessions: 'se',
  models: 'mo',
  tools: 'tl',
  records: 'rc',
  settings: 'st',
};
const SHARED_STYLESHEETS = ['base.css', 'shell.css', 'charts.css'];
const STATIC_MOUNTS = ['app', 'skip-link', 'rail', 'topbar', 'view', 'statusbar', 'drawer-root', 'toasts'];

// Structural classes used only as JS query hooks / row markers / class-list
// markers. They are not styled themselves; surrounding table rules,
// `.stat__value` + `.us-stat__value--text`, and `.is-clickable` do the visual
// work. Each entry is asserted to have class/selector evidence in its page.
const STRUCTURAL_CLASS_ALLOWLIST = new Set([
  'us-week-row',
  'us-week-row--extra',
  'us-window-row',
  'us-window-row--extra',
  'us-stat__value',
]);

const REQUIRED_CORE_EXPORTS = [
  // State / format
  'fmtTokens', 'fmtTokensFull', 'fmtFull', 'fmtInt', 'fmtCost', 'fmtPct', 'fmtMs', 'fmtDuration',
  'fmtDate', 'fmtDateShort', 'fmtTime', 'fmtDateTime', 'fmtRelative', 'fmtCountdown', 'fmtNumber',
  'pluralize',
  // Dates
  'isoDate', 'todayKey', 'parseDateKey', 'addDaysKey', 'formatDateKey',
  // Escaping / presentation
  'esc', 'icon', 'badge', 'splitTokenMix',
  // State / network / navigation
  'toast', 'getState', 'navigate', 'refresh', 'api', 'ApiError', 'withParams', 'getJSON', 'downloadUrl',
  // DOM builders
  'skeleton', 'emptyState', 'errorState', 'segmented', 'rangeSegment', 'copyText', 'clamp',
];

const EXPECTED_CHART_EXPORTS = [
  'dotCalendar', 'hourDots', 'heatGrid', 'columnChart', 'stackedBar', 'barRows', 'lineChart', 'sparkline',
];

function abs(rel) {
  return path.join(ROOT, rel);
}

function read(rel) {
  return fs.readFileSync(abs(rel), 'utf8');
}

function relOf(file) {
  return path.relative(ROOT, file).replace(/\\/g, '/');
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function listFiles(dir, predicate = () => true) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, predicate));
    else if (entry.isFile() && predicate(full)) out.push(full);
  }
  return out.sort();
}

/* -------------------------------------------------------------------------- */
/* CSS helpers (comment/string aware, no external dependencies)               */
/* -------------------------------------------------------------------------- */

function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '));
}

function stripCssStrings(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      out += ' ';
      i += 1;
      while (i < text.length) {
        const c = text[i];
        i += 1;
        if (c === '\\') {
          if (i < text.length) i += 1;
          continue;
        }
        if (c === quote) break;
      }
    } else {
      out += ch;
      i += 1;
    }
  }
  return out;
}

function checkCssBalance(raw) {
  const stack = [];
  let i = 0;
  function lineAt(index) {
    return raw.slice(0, index).split('\n').length;
  }
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === '/' && raw[i + 1] === '*') {
      const end = raw.indexOf('*/', i + 2);
      if (end === -1) return { ok: false, error: `unclosed comment at line ${lineAt(i)}` };
      i = end + 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      i += 1;
      let closed = false;
      while (i < raw.length) {
        const c = raw[i];
        if (c === '\\') {
          i += 2;
          continue;
        }
        if (c === '\n') break;
        i += 1;
        if (c === quote) {
          closed = true;
          break;
        }
      }
      if (!closed) return { ok: false, error: `unterminated string at line ${lineAt(start)}` };
      continue;
    }
    if (ch === '{' || ch === '(' || ch === '[') {
      stack.push({ ch, index: i });
    } else if (ch === '}' || ch === ')' || ch === ']') {
      const expected = ch === '}' ? '{' : ch === ')' ? '(' : '[';
      const top = stack.pop();
      if (!top || top.ch !== expected) {
        return { ok: false, error: `unmatched ${ch} at line ${lineAt(i)}` };
      }
    }
    i += 1;
  }
  if (stack.length > 0) {
    const top = stack[stack.length - 1];
    return { ok: false, error: `unclosed ${top.ch} opened at line ${lineAt(top.index)}` };
  }
  return { ok: true };
}

function parseStylesheet(raw) {
  const s = stripCssComments(raw);
  const AT_NESTED = /^@(?:media|supports|keyframes|-webkit-keyframes|layer|container|document|scope|starting-style)\b/i;
  let i = 0;

  function readString() {
    const quote = s[i];
    let out = s[i];
    i += 1;
    while (i < s.length) {
      const ch = s[i];
      out += ch;
      i += 1;
      if (ch === '\\' && i < s.length) {
        out += s[i];
        i += 1;
        continue;
      }
      if (ch === quote) break;
    }
    return out;
  }

  function readRawBlock() {
    let depth = 1;
    let out = '';
    while (i < s.length) {
      const ch = s[i];
      if (ch === '"' || ch === "'") {
        out += readString();
        continue;
      }
      if (ch === '{') {
        depth += 1;
        out += ch;
        i += 1;
        continue;
      }
      if (ch === '}') {
        depth -= 1;
        i += 1;
        if (depth === 0) break;
        out += ch;
        continue;
      }
      out += ch;
      i += 1;
    }
    return out;
  }

  function readRules(nested) {
    const list = [];
    let buf = '';
    while (i < s.length) {
      const ch = s[i];
      if (ch === '"' || ch === "'") {
        buf += readString();
        continue;
      }
      if (ch === '{') {
        const prelude = buf.trim();
        buf = '';
        i += 1;
        if (AT_NESTED.test(prelude)) {
          list.push({ type: 'at', prelude, children: readRules(true) });
        } else if (prelude.startsWith('@')) {
          list.push({ type: 'at-decl', prelude, body: readRawBlock() });
        } else {
          list.push({ type: 'rule', prelude, body: readRawBlock() });
        }
        continue;
      }
      if (ch === '}') {
        i += 1;
        buf = '';
        if (nested) return list;
        continue;
      }
      if (ch === ';' && buf.trim().startsWith('@')) {
        list.push({ type: 'at-stmt', prelude: buf.trim() });
        buf = '';
        i += 1;
        continue;
      }
      buf += ch;
      i += 1;
    }
    return list;
  }

  return readRules(false);
}

function splitTopLevelSelectors(prelude) {
  const parts = [];
  let parens = 0;
  let brackets = 0;
  let quote = null;
  let cur = '';
  for (let i = 0; i < prelude.length; i += 1) {
    const ch = prelude[i];
    if (quote) {
      cur += ch;
      if (ch === '\\' && i + 1 < prelude.length) {
        cur += prelude[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '(') parens += 1;
    else if (ch === ')') parens -= 1;
    else if (ch === '[') brackets += 1;
    else if (ch === ']') brackets -= 1;
    if (ch === ',' && parens === 0 && brackets === 0) {
      parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  parts.push(cur.trim());
  return parts.filter(Boolean);
}

function collectDeclarationBodies(rules, out = []) {
  for (const rule of rules) {
    if (rule.type === 'rule' || rule.type === 'at-decl') out.push(rule.body);
    else if (rule.type === 'at') collectDeclarationBodies(rule.children, out);
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* 1. index.html                                                              */
/* -------------------------------------------------------------------------- */

test('index.html: local refs resolve, exactly 8 page stylesheets, core.js loaded as module', () => {
  const html = read('public/index.html');
  const refs = [...html.matchAll(/\b(?:href|src)\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]);
  const localRefs = refs.filter((ref) => !/^(?:#|https?:|data:|mailto:|javascript:)/i.test(ref));

  for (const ref of localRefs) {
    const clean = ref.split(/[?#]/)[0];
    const resolved = path.resolve(PUBLIC_DIR, clean);
    assert.ok(
      resolved === PUBLIC_DIR || resolved.startsWith(PUBLIC_DIR + path.sep),
      `index.html ref escapes public/: ${ref}`
    );
    assert.ok(fs.existsSync(resolved) && fs.statSync(resolved).isFile(), `index.html ref does not exist: ${ref}`);
  }

  const pageSheets = localRefs
    .filter((ref) => /^styles\/pages\/[^/]+\.css$/i.test(ref.split(/[?#]/)[0]))
    .map((ref) => path.basename(ref.split(/[?#]/)[0]).toLowerCase())
    .sort();
  assert.deepEqual(
    pageSheets,
    PAGES.map((name) => `${name}.css`).sort(),
    'index.html must link exactly the 8 page stylesheets'
  );

  const scripts = [...html.matchAll(/<script\b[^>]*>/gi)].map((m) => m[0]);
  assert.equal(scripts.length, 1, 'index.html should load exactly one script');
  assert.match(scripts[0], /\bsrc=["']js\/core\.js["']/i);
  assert.match(scripts[0], /\btype=["']module["']/i);
});

test('index.html: app shell mounts exist and every core.js id lookup is defined statically or created by core', (t) => {
  const html = read('public/index.html');
  const htmlIds = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map((m) => m[1]);
  assert.equal(new Set(htmlIds).size, htmlIds.length, 'index.html must not contain duplicate ids');

  for (const id of STATIC_MOUNTS) {
    assert.ok(htmlIds.includes(id), `index.html is missing app shell mount #${id}`);
  }

  const core = read('public/js/core.js');
  const lookedUp = new Set(
    [...core.matchAll(/\b(?:byId|getElementById)\(\s*['"]([A-Za-z][\w-]*)['"]\s*\)/g)].map((m) => m[1])
  );

  // Core looks up the static shell mounts.
  for (const id of ['skip-link', 'rail', 'topbar', 'view', 'statusbar', 'drawer-root', 'toasts']) {
    assert.ok(lookedUp.has(id), `core.js no longer looks up shell mount #${id}`);
  }

  // Topbar internals are created at runtime by core.renderTopbar(); collect
  // every id literal core can create so the static-vs-dynamic split is exact.
  const createdByCore = new Set();
  for (const m of core.matchAll(/\bid\s*:\s*['"]([A-Za-z][\w-]*)['"]/g)) createdByCore.add(m[1]);
  for (const m of core.matchAll(/\.id\s*=\s*['"]([A-Za-z][\w-]*)['"]/g)) createdByCore.add(m[1]);
  for (const m of core.matchAll(/\bid=["']([A-Za-z][\w-]*)["']/g)) createdByCore.add(m[1]);

  const missing = [...lookedUp].filter((id) => !htmlIds.includes(id) && !createdByCore.has(id));
  const dynamicOnly = [...lookedUp].filter((id) => !htmlIds.includes(id));

  t.diagnostic(
    `shell ids: ${STATIC_MOUNTS.length} static mounts; core lookups: ${lookedUp.size}; ` +
    `created dynamically by core: ${dynamicOnly.sort().join(', ') || '(none)'}`
  );
  assert.deepEqual(
    missing,
    [],
    `core.js looks up ids that are neither in index.html nor created by core.js: ${missing.join(', ')}`
  );
});

/* -------------------------------------------------------------------------- */
/* 2. Page modules                                                            */
/* -------------------------------------------------------------------------- */

test('page modules: 8 files, syntax-check as ESM, export render, allowed imports only, no console.log/raw fetch', () => {
  const files = fs.readdirSync(PAGES_DIR).filter((name) => name.endsWith('.js')).sort();
  assert.deepEqual(files, PAGES.map((name) => `${name}.js`).sort(), 'public/js/pages must contain exactly the 8 page modules');

  for (const name of PAGES) {
    const rel = `public/js/pages/${name}.js`;
    const src = read(rel);

    const syntax = spawnSync(process.execPath, ['--input-type=module', '--check'], {
      input: src,
      encoding: 'utf8',
      timeout: 10000,
      windowsHide: true,
    });
    assert.equal(
      syntax.status,
      0,
      `${rel} fails node --input-type=module --check:\n${syntax.stderr || syntax.error || ''}`
    );

    assert.match(src, /export\s+(?:async\s+)?function\s+render\s*\(/, `${rel} must export render()`);
    assert.doesNotMatch(src, /\bconsole\.log\s*\(/, `${rel} must not contain console.log(`);

    const imports = [...src.matchAll(/^\s*import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gm)].map((m) => m[1]);
    assert.ok(imports.length >= 1, `${rel} must import core.js`);
    for (const spec of imports) {
      assert.ok(
        spec === '../core.js' || spec === '../charts.js',
        `${rel} has disallowed import '${spec}' (only ../core.js and ../charts.js are allowed)`
      );
    }
    assert.ok(imports.includes('../core.js'), `${rel} must import ../core.js`);

    assert.doesNotMatch(src, /\bfetch\s*\(/, `${rel} must use ctx.api(), not raw fetch(`);
    assert.match(src, /\bctx\.api\s*\(/, `${rel} should fetch via ctx.api()`);
    assert.match(src, /readable\s*===\s*false/, `${rel} is missing the offline-source banner guard (readable === false)`);

    const pageMarker = new RegExp(
      `(?:data-page\\s*=\\s*["']${name}["']|dataset\\.page\\s*=\\s*["']${name}["'])`
    );
    assert.match(src, pageMarker, `${rel} is missing the page root marker for '${name}'`);
  }
});

test('page modules: offline banner is suppressed while source.syncing is true; settings explains first import', () => {
  for (const name of PAGES) {
    const rel = `public/js/pages/${name}.js`;
    const src = read(rel);
    assert.match(
      src,
      /readable\s*===\s*false\s*&&\s*status\.source\.syncing\s*!==\s*true/,
      `${rel} must suppress the offline banner while a sync is in progress`
    );
  }
  const settings = read('public/js/pages/settings.js');
  assert.ok(
    settings.includes('Reading the LarpCode database for the first time\u2026'),
    'settings must show the first-import status note while syncing without a readable source'
  );
  assert.ok(settings.includes('Syncing\u2026'), 'settings must show a syncing state while not readable');
});

test('page modules: innerHTML assignments do not interpolate prompt/reasoning content fields (soft rule)', (t) => {
  let totalAssignments = 0;
  let totalMentions = 0;
  const violations = [];
  const forbiddenField = /\.(?:prompt_text|reasoning_text|promptText|reasoningText|prompt|reasoning|parts)\b/;

  for (const name of PAGES) {
    const rel = `public/js/pages/${name}.js`;
    const src = read(rel);
    const lines = src.split(/\r?\n/);
    totalMentions += (src.match(/\.innerHTML\b/g) || []).length;

    for (let i = 0; i < lines.length; i += 1) {
      if (!/\.innerHTML\s*=/.test(lines[i])) continue;
      totalAssignments += 1;
      let j = i;
      let chunk = lines[i];
      // innerHTML assignments are template literals or helper-return calls that
      // end with a semicolon; accumulate until the statement terminator.
      while (!/;\s*$/.test(lines[j].trim()) && j + 1 < lines.length && j - i < 120) {
        j += 1;
        chunk += `\n${lines[j]}`;
      }
      const hit = chunk.match(forbiddenField);
      if (hit) violations.push(`${rel}:${i + 1} assigns innerHTML containing '${hit[0]}'`);
      i = j;
    }
  }

  t.diagnostic(`innerHTML: ${totalAssignments} assignments counted (${totalMentions} .innerHTML mentions); forbidden field assignments: ${violations.length}`);
  assert.ok(totalAssignments > 0, 'expected page modules to contain innerHTML assignments');
  assert.deepEqual(violations, [], 'innerHTML must not assign prompt/reasoning content fields');
});

/* -------------------------------------------------------------------------- */
/* 3. CSS: balance, raw colors, @import, page scoping                         */
/* -------------------------------------------------------------------------- */

test('CSS: all stylesheets have balanced braces/parens/brackets, no @import, and no raw hex colors outside tokens.css', (t) => {
  const cssFiles = listFiles(STYLES_DIR, (file) => file.endsWith('.css'));
  const pageFiles = cssFiles.filter((file) => path.dirname(file) === PAGES_STYLES_DIR).map((file) => path.basename(file)).sort();
  assert.deepEqual(pageFiles, PAGES.map((name) => `${name}.css`).sort(), 'styles/pages must contain exactly 8 stylesheets');
  assert.equal(cssFiles.length, 12, 'expected 4 shared stylesheets + 8 page stylesheets');

  const hexByFile = {};
  for (const file of cssFiles) {
    const rel = relOf(file);
    const raw = fs.readFileSync(file, 'utf8');

    const balance = checkCssBalance(raw);
    assert.ok(balance.ok, `${rel}: ${balance.error || 'unbalanced CSS'}`);

    const uncommented = stripCssComments(raw);
    assert.doesNotMatch(uncommented, /@import\b/i, `${rel} must not use @import`);

    const bodies = collectDeclarationBodies(parseStylesheet(raw)).map(stripCssStrings);
    const hexes = (bodies.join('\n').match(/#[0-9a-fA-F]{3,8}\b/g) || []);
    hexByFile[rel] = hexes.length;
    if (rel === 'public/styles/tokens.css') {
      assert.ok(hexes.length > 0, 'tokens.css should be the single source of raw color literals');
    } else {
      assert.equal(hexes.length, 0, `${rel} contains raw hex colors outside tokens.css: ${[...new Set(hexes)].join(', ')}`);
    }
  }
  t.diagnostic(`CSS files: ${cssFiles.length}; hex literals: tokens.css=${hexByFile['public/styles/tokens.css'] || 0}, all others=0`);
});

test('CSS: page stylesheets are scoped to their page prefix (or [data-page="<route>"])', (t) => {
  for (const name of PAGES) {
    const rel = `public/styles/pages/${name}.css`;
    const prefix = PAGE_PREFIX[name];
    const rules = parseStylesheet(read(rel));
    const topRules = rules.filter((rule) => rule.type === 'rule');
    assert.ok(topRules.length > 0, `${rel} has no top-level style rules`);

    const prefixRe = new RegExp(`\\.${prefix}-`);
    const pageAttrRe = new RegExp(`\\[data-page\\s*=\\s*["']?${name}["']?\\]`);
    const offenders = [];
    let selectorCount = 0;

    for (const rule of topRules) {
      for (const selector of splitTopLevelSelectors(rule.prelude)) {
        selectorCount += 1;
        if (!prefixRe.test(selector) && !pageAttrRe.test(selector)) {
          offenders.push(selector.replace(/\s+/g, ' ').slice(0, 160));
        }
      }
    }

    t.diagnostic(`${name}.css: ${topRules.length} top-level rules, ${selectorCount} selectors, ${offenders.length} out-of-scope`);
    assert.deepEqual(
      offenders,
      [],
      `${rel} has top-level selectors without .${prefix}- or [data-page="${name}"]: ${offenders.join(' | ')}`
    );
  }
});

/* -------------------------------------------------------------------------- */
/* 4. Page class tokens                                                       */
/* -------------------------------------------------------------------------- */

function hasClassDefinition(cssText, token) {
  return new RegExp(`\\.${escapeRegExp(token)}(?![\\w-])`).test(cssText);
}

function isIdOrAttributeReference(token, src) {
  const t = escapeRegExp(token);
  const bounded = `(?<![\\w-])${t}(?![\\w-])`;
  const patterns = [
    // id="...", for="...", htmlFor="..." (single exact id).
    new RegExp(`\\b(?:id|for|htmlFor)\\s*=\\s*["']${t}["']`),
    // Space-separated id lists on aria-* / list / headers attributes.
    new RegExp(`\\b(?:aria-labelledby|aria-describedby|aria-controls|aria-owns|list|headers)\\s*=\\s*["'][^"']*${bounded}[^"']*["']`),
    // setAttribute('aria-labelledby', '<token>') and similar two-argument calls.
    new RegExp(`\\b(?:aria-labelledby|aria-describedby|aria-controls|aria-owns)["']\\s*,\\s*["']${t}["']`),
    new RegExp(`\\b(?:id|htmlFor)\\s*:\\s*["']${t}["']`),
    new RegExp(`\\.(?:id|htmlFor)\\s*=\\s*["']${t}["']`),
    new RegExp(`\\b(?:byId|getElementById)\\(\\s*["']${t}["']\\s*\\)`),
    new RegExp(`\\bdata-${t}(?![\\w-])`),
  ];
  return patterns.some((re) => re.test(src));
}

function hasClassOrSelectorEvidence(token, src) {
  const t = escapeRegExp(token);
  const lines = src.split(/\r?\n/);
  for (const line of lines) {
    if (!new RegExp(`(?:^|[^\\w-])${t}(?![\\w-])`).test(line)) continue;
    if (
      /\bclass(?:Name)?\s*=/.test(line) ||
      /\bclassList\.(?:add|remove|toggle)\s*\(/.test(line) ||
      /\bquerySelector(?:All)?\s*\(/.test(line)
    ) {
      return true;
    }
    // Class-list template/string stored in a variable and later interpolated
    // into a class attribute, e.g. `const valueCls = `... us-stat__value...`;
    // <span class="${valueCls}">`.
    const assign = line.match(/\b([A-Za-z_$][\w$]*)\s*=\s*(.+)$/);
    if (assign) {
      const varName = escapeRegExp(assign[1]);
      if (new RegExp(`class=["'\`][^"'\`\\n]*\\$\\{${varName}\\}`).test(src)) return true;
    }
  }
  return false;
}

test('page JS: emitted page-prefixed class tokens exist in that page CSS/shared CSS (or are id/data/structural tokens)', (t) => {
  const sharedCss = SHARED_STYLESHEETS.map((file) => stripCssComments(fs.readFileSync(path.join(STYLES_DIR, file), 'utf8'))).join('\n');

  for (const name of PAGES) {
    const prefix = PAGE_PREFIX[name];
    const jsRel = `public/js/pages/${name}.js`;
    const cssRel = `public/styles/pages/${name}.css`;
    const js = read(jsRel);
    const css = stripCssComments(read(cssRel));

    const tokens = [...new Set(
      [...js.matchAll(new RegExp(`\\b(${prefix}-[a-z0-9_-]+)\\b`, 'g'))].map((m) => m[1])
    )].sort();

    const missingFromCss = tokens.filter((token) => !hasClassDefinition(css, token) && !hasClassDefinition(sharedCss, token));
    const unexpected = [];

    for (const token of missingFromCss) {
      if (isIdOrAttributeReference(token, js)) continue;
      if (STRUCTURAL_CLASS_ALLOWLIST.has(token)) {
        assert.ok(
          hasClassOrSelectorEvidence(token, js),
          `structural allowlist token '${token}' has no class/selector evidence in ${jsRel}`
        );
        continue;
      }
      unexpected.push(token);
    }

    const nonClass = missingFromCss.filter((token) => isIdOrAttributeReference(token, js));
    const structural = missingFromCss.filter((token) => !isIdOrAttributeReference(token, js) && STRUCTURAL_CLASS_ALLOWLIST.has(token));

    t.diagnostic(
      `${name}: ${tokens.length} prefixed tokens; ${missingFromCss.length} not in CSS ` +
      `(${nonClass.length} id/data-attr, ${structural.length} structural allowlist, ${unexpected.length} unexpected)`
    );
    assert.deepEqual(
      unexpected,
      [],
      `${jsRel} uses page-prefixed classes missing from CSS: ${unexpected.join(', ')}`
    );
  }
});

/* -------------------------------------------------------------------------- */
/* 5. Icons                                                                   */
/* -------------------------------------------------------------------------- */

test('icons: every literal icon(...) name used under public/js exists in ICON_NAMES', async () => {
  const icons = await import(pathToFileURL(path.join(JS_DIR, 'icons.js')).href);
  assert.ok(Array.isArray(icons.ICON_NAMES), 'icons.js must export ICON_NAMES array');
  assert.equal(typeof icons.icon, 'function', 'icons.js must export icon()');
  const names = new Set(icons.ICON_NAMES);

  const files = listFiles(JS_DIR, (file) => file.endsWith('.js'));
  const unknown = [];
  let occurrences = 0;
  const used = new Set();

  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(/\bicon\(\s*(['"])([A-Za-z0-9_]+)\1/g)) {
      occurrences += 1;
      const name = m[2];
      used.add(name);
      if (!names.has(name)) unknown.push(`${relOf(file)}: icon('${name}')`);
    }
  }

  assert.ok(occurrences > 0, 'expected literal icon() usages in frontend JS');
  assert.deepEqual(unknown, [], `icon names missing from ICON_NAMES: ${unknown.join(', ')}`);
  assert.ok(used.size > 0);
  // touch used so lint/debug output stays explicit in the test name/count
  assert.ok(used.size <= names.size);
});

/* -------------------------------------------------------------------------- */
/* 6. charts.js                                                               */
/* -------------------------------------------------------------------------- */

function makeStubNode(tag, ns) {
  const node = {
    nodeType: 1,
    tagName: String(tag).toUpperCase(),
    namespaceURI: ns || null,
    className: '',
    textContent: '',
    title: '',
    hidden: false,
    disabled: false,
    type: '',
    tabIndex: -1,
    attributes: Object.create(null),
    dataset: {},
    children: [],
    childNodes: [],
    parentNode: null,
    _listeners: Object.create(null),
    style: {
      _props: Object.create(null),
      setProperty(name, value) { this._props[name] = String(value); },
      getPropertyValue(name) { return this._props[name] || ''; },
    },
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute(name, value) {
      this.attributes[name] = String(value);
      if (name === 'class') this.className = String(value);
    },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null;
    },
    removeAttribute(name) { delete this.attributes[name]; },
    appendChild(child) {
      this.children.push(child);
      this.childNodes.push(child);
      if (child && typeof child === 'object') child.parentNode = this;
      return child;
    },
    append(...children) { for (const child of children) this.appendChild(child); },
    replaceChildren(...children) {
      this.children = [];
      this.childNodes = [];
      for (const child of children) this.appendChild(child);
    },
    addEventListener(type, fn) { (this._listeners[type] || (this._listeners[type] = [])).push(fn); },
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    remove() {},
    focus() {},
    click() {},
  };
  Object.defineProperty(node, 'innerHTML', {
    enumerable: false,
    get() { return ''; },
    set() { throw new Error('charts.js must not use innerHTML'); },
  });
  return node;
}

test('charts.js: exports exactly the 8 required chart functions', async () => {
  const charts = await import(pathToFileURL(path.join(JS_DIR, 'charts.js')).href);
  assert.deepEqual(Object.keys(charts).sort(), EXPECTED_CHART_EXPORTS.slice().sort());
  for (const name of EXPECTED_CHART_EXPORTS) {
    assert.equal(typeof charts[name], 'function', `charts.js export '${name}' must be a function`);
  }
});

test('charts.js: empty and sample inputs render via a minimal DOM stub without throwing', async () => {
  const charts = await import(pathToFileURL(path.join(JS_DIR, 'charts.js')).href);
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const fakeDocument = {
    createElement(tag) { return makeStubNode(tag, null); },
    createElementNS(ns, tag) { return makeStubNode(tag, ns); },
    createTextNode(text) { return { nodeType: 3, textContent: String(text) }; },
  };

  const emptyOptions = {
    dotCalendar: {},
    hourDots: {},
    heatGrid: {},
    columnChart: {},
    stackedBar: {},
    barRows: {},
    lineChart: {},
    sparkline: {},
  };
  const sampleOptions = {
    dotCalendar: {
      days: [
        { date: '2026-12-20', total: 1200, records: 3 },
        { date: '2026-12-27', total: 4000, records: 9 },
      ],
      endDate: '2026-12-27',
      selectedDate: '2026-12-27',
      onSelectDay() {},
    },
    hourDots: {
      hours: [
        { hour: 0, total: 0, records: 0 },
        { hour: 9, total: 500, records: 2 },
        { hour: 17, total: 1200, records: 4 },
      ],
      selectedHour: 17,
      onSelectHour() {},
    },
    heatGrid: {
      rows: [{ key: 'mon', label: 'Mon' }, { key: 'tue', label: 'Tue' }],
      cols: [{ key: '09', label: '09' }, { key: '17', label: '17' }],
      cells: [
        { row: 'mon', col: '09', value: 10, records: 1 },
        { row: 'tue', col: '17', value: 30, records: 5 },
      ],
      selectedKey: 'mon:09',
      onSelect() {},
    },
    columnChart: {
      items: [
        { key: 'a', label: 'Mon', value: 10 },
        { key: 'b', label: 'Tue', value: 30, segments: [{ value: 20, tone: 'clay' }, { value: 10, tone: 'indigo' }] },
      ],
      selectedKey: 'b',
      onSelect() {},
    },
    stackedBar: {
      segments: [
        { label: 'Input', value: 10, tone: 'clay' },
        { label: 'Output', value: 5, tone: 'clay-deep' },
      ],
    },
    barRows: {
      items: [{ label: 'Model A', value: 100, share: 0.5, meta: '50%', onClick() {} }],
    },
    lineChart: {
      series: [
        { name: 'Input', tone: 'clay', points: [1, 2, null, 4, 3] },
        { name: 'Output', tone: 'indigo', points: [0, 1, 2, 3, 4] },
      ],
      xLabels: ['a', 'b', 'c', 'd', 'e'],
    },
    sparkline: { values: [1, 2, 2, 4, 3, 5] },
  };

  function renderCase(name, options, label) {
    const container = fakeDocument.createElement('div');
    const before = container.children.length;
    let root;
    assert.doesNotThrow(() => {
      root = charts[name](container, options);
    }, `${name} threw for ${label}`);
    assert.ok(root && typeof root === 'object' && typeof root.tagName === 'string', `${name} (${label}) must return a root node`);
    assert.equal(container.children.length, before + 1, `${name} (${label}) must append its root to the container`);
    assert.equal(container.children[container.children.length - 1], root, `${name} (${label}) returned a different node than it appended`);
    return root;
  }

  try {
    globalThis.document = fakeDocument;
    for (const name of EXPECTED_CHART_EXPORTS) {
      renderCase(name, {}, 'empty options');
      renderCase(name, emptyOptions[name], 'empty input');
      renderCase(name, sampleOptions[name], 'sample input');
    }
  } finally {
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else delete globalThis.document;
  }
});

/* -------------------------------------------------------------------------- */
/* 7. core.js                                                                 */
/* -------------------------------------------------------------------------- */

function extractExports(src) {
  const stripped = src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  const names = [];

  for (const m of stripped.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)) {
    names.push(m[1]);
  }
  for (const m of stripped.matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const piece of m[1].split(',')) {
      const entry = piece.trim();
      if (!entry) continue;
      const asMatch = entry.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
      if (asMatch) names.push(asMatch[2]);
      else if (/^[A-Za-z_$][\w$]*$/.test(entry)) names.push(entry);
    }
  }
  return names;
}

test('core.js: every UI-KIT §3.3 export exists with no duplicate export names', (t) => {
  const core = read('public/js/core.js');
  const names = extractExports(core);

  const seen = new Set();
  const duplicates = [];
  for (const name of names) {
    if (seen.has(name)) duplicates.push(name);
    seen.add(name);
  }
  assert.deepEqual(duplicates, [], `core.js has duplicate exports: ${duplicates.join(', ')}`);

  const missing = REQUIRED_CORE_EXPORTS.filter((name) => !seen.has(name));
  const extra = [...seen].filter((name) => !REQUIRED_CORE_EXPORTS.includes(name)).sort();
  t.diagnostic(`core.js exports: ${seen.size} unique; required: ${REQUIRED_CORE_EXPORTS.length}; extra: ${extra.join(', ') || '(none)'}`);
  assert.deepEqual(missing, [], `core.js is missing required exports: ${missing.join(', ')}`);
});

test('core.js: global hook, boot, hashchange, data-copy delegation, skip-link, and page-state hooks are wired', () => {
  const core = read('public/js/core.js');

  const hookMatch = core.match(/window\.__larpcodeUsage\s*=\s*\{([\s\S]*?)\}/);
  assert.ok(hookMatch, 'core.js must assign window.__larpcodeUsage = { ... }');
  for (const key of ['navigate', 'refresh', 'getState']) {
    assert.ok(new RegExp(`\\b${key}\\b`).test(hookMatch[1]), `window.__larpcodeUsage must expose ${key}`);
  }

  assert.match(core, /^(?:async\s+)?function\s+boot\s*\(/m, 'core.js must define boot()');
  assert.match(core, /addEventListener\(\s*['"]DOMContentLoaded['"]/, 'boot must be scheduled on DOMContentLoaded');
  assert.match(core, /addEventListener\(\s*['"]hashchange['"]/, 'core.js must handle hashchange');
  assert.match(core, /closest\(\s*['"]\[data-copy\]['"]\s*\)/, 'core.js must delegate clicks via closest([data-copy])');
  assert.match(core, /getAttribute\(\s*['"]data-copy['"]\s*\)/, 'data-copy handler must read the data-copy attribute');
  assert.match(core, /skip-link/, 'core.js must wire the skip link');
  assert.match(core, /dataset\.pageState\s*=\s*['"]loading['"]/, 'core must set [data-page-state] to loading');
  assert.match(core, /dataset\.pageState\s*=\s*['"]ready['"]/, 'core must set [data-page-state] to ready');
  assert.match(core, /dataset\.pageState\s*=\s*['"]error['"]/, 'core must set [data-page-state] to error');
});

test('core.js: syncing status labels, tooltip, and fast auto-refresh poll are wired', () => {
  const core = read('public/js/core.js');

  assert.ok(core.includes('Syncing first time\u2026'), 'rail sync footer must label a never-synced first sync');
  assert.ok(core.includes('Syncing\u2026'), 'core must contain the Syncing\u2026 label');
  assert.ok(core.includes('Reading the LarpCode database (read-only)\u2026'), 'rail sync tooltip must describe the read-only source read');
  assert.ok(core.includes('Importing LarpCode DB\u2026'), 'status bar must label a first import');
  assert.match(core, /source\.syncing\s*===\s*true/, 'core must branch on status.source.syncing === true');
  assert.match(core, /syncing\s*\?\s*Math\.min\(\s*seconds\s*,\s*2\s*\)\s*:\s*seconds/, 'auto-refresh must clamp to 2 seconds while syncing and resume normal cadence otherwise');
});

/* -------------------------------------------------------------------------- */
/* 8. No prompt-text leaks in frontend source                                 */
/* -------------------------------------------------------------------------- */

test('frontend source contains no prompt_text / reasoning_text / .parts field references', (t) => {
  const files = [path.join(PUBLIC_DIR, 'index.html'), ...listFiles(JS_DIR, (file) => file.endsWith('.js'))];
  const leakRe = /\b(?:prompt_text|reasoning_text)\b|\.parts\b/g;
  const violations = [];

  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    const lines = src.split(/\r?\n/);
    lines.forEach((line, index) => {
      leakRe.lastIndex = 0;
      if (leakRe.test(line)) violations.push(`${relOf(file)}:${index + 1}: ${line.trim().slice(0, 140)}`);
    });
  }

  t.diagnostic(`prompt-leak scan: ${files.length} files; violations: ${violations.length}`);
  assert.deepEqual(violations, [], `prompt-text field references found in frontend source:\n${violations.join('\n')}`);
});

import * as UI from '../core.js';

const RANGE_OPTIONS = Object.freeze([
  { value: 'all', label: 'All time' },
  { value: '30d', label: '30 days' },
  { value: '7d', label: '7 days' },
  { value: 'today', label: 'Today' }
]);
const RANGE_VALUES = RANGE_OPTIONS.map((o) => o.value);
const SORT_OPTIONS = Object.freeze([
  { value: 'createdAt', label: 'Time' },
  { value: 'tokens', label: 'Tokens' },
  { value: 'duration', label: 'Duration' },
  { value: 'output', label: 'Output tokens' },
  { value: 'ttft', label: 'TTFT' },
  { value: 'tools', label: 'Tool count' }
]);
const SORT_VALUES = SORT_OPTIONS.map((o) => o.value);
const PAGE_SIZES = Object.freeze([25, 50, 100, 200]);
const KNOWN_KEYS = Object.freeze([
  'range', 'date', 'q', 'agent', 'project', 'model', 'finish', 'errors',
  'session', 'sort', 'dir', 'page', 'pageSize', 'record'
]);
const FILTER_KEYS = Object.freeze([
  'range', 'date', 'q', 'agent', 'project', 'model', 'finish', 'errorsOnly',
  'session', 'sort', 'dir', 'pageSize'
]);
const BUCKETS = Object.freeze([
  { key: 'input', label: 'Input', tone: 'clay' },
  { key: 'output', label: 'Output', tone: 'clay-mid' },
  { key: 'reasoning', label: 'Reasoning', tone: 'indigo-soft' },
  { key: 'cacheRead', label: 'Cache read', tone: 'clay-light' },
  { key: 'cacheWrite', label: 'Cache write', tone: 'neutral' }
]);

/* Module-level focus handoff across core's re-render. */
let refocusSearch = false;
let refocusCaret = null;
let refocusSelector = null;

/* ------------------------------------------------------------------ */
/* Small value helpers                                                 */
/* ------------------------------------------------------------------ */

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function numOrNull(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function num0(value) {
  const n = numOrNull(value);
  return n === null || n < 0 ? 0 : n;
}

function cleanText(value) {
  return String(value ?? '').trim();
}

function isAbortError(err) {
  return !!(err && (err.name === 'AbortError' || err.code === 'ABORT_ERR'));
}

function isoAttr(ms) {
  const n = numOrNull(ms);
  if (n === null) return '';
  const d = new Date(n);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

function fmtTps(value) {
  const n = numOrNull(value);
  if (n === null || n < 0) return '—';
  const rounded = n >= 100 ? String(Math.round(n)) : n.toFixed(1).replace(/\.0$/, '');
  return `${rounded} tok/s`;
}

/* ------------------------------------------------------------------ */
/* Token helpers                                                       */
/* ------------------------------------------------------------------ */

function tokenParts(tokens) {
  const t = isObject(tokens) ? tokens : {};
  return BUCKETS.map((b) => ({ ...b, value: num0(t[b.key]) }));
}

function tokenTotalOf(rec) {
  const r = isObject(rec) ? rec : {};
  const explicit = numOrNull(r.total);
  if (explicit !== null) return Math.max(0, explicit);
  const t = isObject(r.tokens) ? r.tokens : {};
  return tokenParts(t).reduce((sum, b) => sum + b.value, 0);
}

function bucketBarHtml(tokens, total) {
  const parts = tokenParts(tokens);
  const denom = total > 0 ? total : 0;
  const described = parts.filter((b) => b.value > 0)
    .map((b) => `${b.label} ${UI.fmtTokensFull(b.value)}`)
    .join(' · ');
  const label = described ? `Token mix: ${described}` : 'Token mix: no tokens recorded';
  const segs = parts.map((b) => {
    const pct = denom > 0 ? (b.value / denom) * 100 : 0;
    return `<span class="rc-buckets__seg rc-buckets__seg--${b.tone}" style="width:${pct.toFixed(3)}%"></span>`;
  }).join('');
  return `<span class="rc-buckets" role="img" aria-label="${UI.esc(label)}" title="${UI.esc(label)}">${segs}</span>`;
}

/* ------------------------------------------------------------------ */
/* Badges, chips, tool rows                                            */
/* ------------------------------------------------------------------ */

function dotClassForStatus(status) {
  const s = cleanText(status).toLowerCase();
  if (s === 'error' || s === 'failed') return 'dot dot--danger';
  if (s === 'running' || s === 'pending' || s === 'streaming') return 'dot dot--warn';
  if (s === 'completed' || s === 'complete' || s === 'done' || s === 'success') return 'dot dot--good';
  return 'dot';
}

function finishBadgeHtml(finish, hasError) {
  const raw = cleanText(finish) || (hasError ? 'error' : '');
  if (!raw) return '<span class="badge badge--neutral rc-finish rc-finish--muted">—</span>';
  const key = raw.toLowerCase();
  let cls = 'badge badge--neutral rc-finish';
  if (key === 'length') cls = 'badge badge--warn rc-finish';
  else if (key === 'error' || key.includes('error')) cls = 'badge badge--danger rc-finish';
  else if (key !== 'stop' && key !== 'tool-calls') cls = 'badge badge--neutral rc-finish rc-finish--muted';
  return `<span class="${cls}" title="${UI.esc(raw)}">${UI.esc(raw)}</span>`;
}

function errorBadgesHtml(rec) {
  if (!rec || rec.hasError !== true) return '';
  const type = cleanText(rec.errorType) || 'error';
  let html = `<span class="badge badge--danger rc-errbadge" title="${UI.esc(`Error type: ${type}`)}">${UI.icon('alert', 11)}<span>${UI.esc(type)}</span></span>`;
  if (rec.errorStatus !== null && rec.errorStatus !== undefined && rec.errorStatus !== '') {
    html += `<span class="rc-errstatus mono" title="${UI.esc(`Error status: ${rec.errorStatus}`)}">${UI.esc(String(rec.errorStatus))}</span>`;
  }
  return html;
}

function toolChipHtml(tool) {
  const t = isObject(tool) ? tool : {};
  const name = cleanText(t.name) || 'unknown';
  const status = cleanText(t.status) || 'unknown';
  const skill = cleanText(t.skill);
  const title = `${name} · ${status}${skill ? ` · skill ${skill}` : ''}`;
  return `<span class="chip rc-toolchip" title="${UI.esc(title)}"><span class="${dotClassForStatus(status)}" aria-hidden="true"></span><span class="rc-toolchip__name">${UI.esc(name)}</span></span>`;
}

/* ------------------------------------------------------------------ */
/* URL state                                                           */
/* ------------------------------------------------------------------ */

function normalizeState(raw) {
  const p = isObject(raw) ? raw : {};
  const rangeRaw = cleanText(p.range);
  const dateRaw = cleanText(p.date);
  const sortRaw = cleanText(p.sort);
  const dirRaw = cleanText(p.dir).toLowerCase();
  const sizeRaw = numOrNull(cleanText(p.pageSize));
  const pageRaw = numOrNull(cleanText(p.page));
  // Accept both the URL param name ("errors") and the state property name ("errorsOnly").
  const errorsRaw = p.errors !== undefined ? p.errors : p.errorsOnly;
  const errorsOnly = errorsRaw === true || errorsRaw === 1 || cleanText(errorsRaw).toLowerCase() === '1' ||
    cleanText(errorsRaw).toLowerCase() === 'true';
  return {
    range: RANGE_VALUES.includes(rangeRaw) ? rangeRaw : 'all',
    date: UI.parseDateKey(dateRaw) ? dateRaw : '',
    q: cleanText(p.q),
    agent: cleanText(p.agent) && cleanText(p.agent) !== 'all' ? cleanText(p.agent) : 'all',
    project: cleanText(p.project) && cleanText(p.project) !== 'all' ? cleanText(p.project) : 'all',
    model: cleanText(p.model) && cleanText(p.model) !== 'all' ? cleanText(p.model) : 'all',
    finish: cleanText(p.finish) && cleanText(p.finish) !== 'all' ? cleanText(p.finish) : 'all',
    errorsOnly,
    session: cleanText(p.session),
    sort: SORT_VALUES.includes(sortRaw) ? sortRaw : 'createdAt',
    dir: dirRaw === 'asc' ? 'asc' : 'desc',
    page: pageRaw !== null && pageRaw >= 1 ? Math.trunc(pageRaw) : 1,
    pageSize: sizeRaw !== null && PAGE_SIZES.includes(Math.trunc(sizeRaw)) ? Math.trunc(sizeRaw) : 50,
    record: cleanText(p.record)
  };
}

function stateToUrlMap(state, recordId) {
  const out = {};
  if (state.range !== 'all') out.range = state.range;
  if (state.date) out.date = state.date;
  if (state.q) out.q = state.q;
  if (state.agent !== 'all') out.agent = state.agent;
  if (state.project !== 'all') out.project = state.project;
  if (state.model !== 'all') out.model = state.model;
  if (state.finish !== 'all') out.finish = state.finish;
  if (state.errorsOnly) out.errors = '1';
  if (state.session) out.session = state.session;
  if (state.sort !== 'createdAt') out.sort = state.sort;
  if (state.dir !== 'desc') out.dir = state.dir;
  if (state.page > 1) out.page = String(state.page);
  if (state.pageSize !== 50) out.pageSize = String(state.pageSize);
  if (recordId) out.record = String(recordId);
  return out;
}

function sortedQuery(map) {
  const usp = new URLSearchParams();
  if (isObject(map)) {
    for (const k of Object.keys(map).sort()) {
      const v = map[k];
      if (v === null || v === undefined || v === '') continue;
      usp.append(k, String(v));
    }
  }
  return usp.toString();
}

function canonicalHash(map) {
  const qs = sortedQuery(map);
  return `#/records${qs ? `?${qs}` : ''}`;
}

function isRecordsLocation() {
  const raw = String(location.hash || '').replace(/^#/, '');
  const routePart = raw.split('?')[0].replace(/\/+$/, '');
  return routePart === '/records' || routePart === 'records';
}

function currentHashParams() {
  const raw = String(location.hash || '');
  const qi = raw.indexOf('?');
  const out = {};
  if (qi < 0) return out;
  const usp = new URLSearchParams(raw.slice(qi + 1));
  for (const [k, v] of usp.entries()) out[k] = v;
  return out;
}

function syncRecordParam(state, recordId) {
  if (!isRecordsLocation()) return;
  const hash = canonicalHash(stateToUrlMap(state, recordId));
  try {
    if (String(location.hash || '') !== hash) history.replaceState(null, '', hash);
  } catch { /* URL stays as-is; the drawer still works */ }
}

function clearRecordParamIf(recordId) {
  if (!isRecordsLocation()) return;
  const cur = currentHashParams();
  const expected = cleanText(recordId);
  if (expected && cleanText(cur.record) !== expected) return;
  if (!Object.prototype.hasOwnProperty.call(cur, 'record')) return;
  delete cur.record;
  try { history.replaceState(null, '', canonicalHash(cur)); } catch { /* ignore */ }
}

function buildApiQuery(state) {
  const usp = new URLSearchParams();
  if (state.date) {
    usp.set('date', state.date);
  } else if (state.range !== 'all') {
    usp.set('range', state.range);
  }
  if (state.q) usp.set('q', state.q);
  if (state.agent !== 'all') usp.set('agent', state.agent);
  if (state.project !== 'all') usp.set('project', state.project);
  if (state.model !== 'all') usp.set('model', state.model);
  if (state.finish !== 'all') usp.set('finish', state.finish);
  if (state.errorsOnly) usp.set('errors', '1');
  if (state.session) usp.set('session', state.session);
  usp.set('page', String(state.page));
  usp.set('pageSize', String(state.pageSize));
  usp.set('sort', state.sort);
  usp.set('dir', state.dir);
  return usp.toString();
}

function buildExportHref(type, format, state) {
  const usp = new URLSearchParams();
  usp.set('type', type);
  usp.set('format', format);
  if (type === 'records') {
    usp.set('range', state.range);
    if (state.date) usp.set('date', state.date);
    if (state.q) usp.set('q', state.q);
    if (state.agent !== 'all') usp.set('agent', state.agent);
    if (state.project !== 'all') usp.set('project', state.project);
    if (state.model !== 'all') usp.set('model', state.model);
    if (state.finish !== 'all') usp.set('finish', state.finish);
    if (state.errorsOnly) usp.set('errors', '1');
    if (state.session) usp.set('session', state.session);
  } else {
    usp.set('range', state.range);
  }
  return `/api/export?${usp.toString()}`;
}

function hasActiveFilters(state) {
  return state.range !== 'all' || !!state.date || !!state.q || state.agent !== 'all' ||
    state.project !== 'all' || state.model !== 'all' || state.finish !== 'all' ||
    state.errorsOnly === true || !!state.session;
}

/* ------------------------------------------------------------------ */
/* Response normalization                                              */
/* ------------------------------------------------------------------ */

function normalizeFacets(raw) {
  const f = isObject(raw) ? raw : {};
  const list = (v) => (Array.isArray(v) ? v.filter(isObject).map((item) => ({
    value: cleanText(item.value),
    label: cleanText(item.label),
    count: Math.max(0, Math.trunc(num0(item.count)))
  })).filter((item) => item.value !== '') : []);
  return {
    agents: list(f.agents),
    projects: list(f.projects),
    models: list(f.models),
    finishes: list(f.finishes)
  };
}

/* ------------------------------------------------------------------ */
/* Offline, loading, root                                              */
/* ------------------------------------------------------------------ */

function readOffline(ctx) {
  const status = typeof ctx.getStatus === 'function' ? ctx.getStatus() : null;
  return !!(status && status.source && status.source.readable === false && status.source.syncing !== true);
}

function buildOfflineBanner(ctx) {
  const banner = document.createElement('div');
  banner.className = 'banner banner--warn';
  banner.setAttribute('role', 'status');
  banner.innerHTML = `${UI.icon('alert', 16)}<span>LarpCode source is offline — showing the saved ledger.</span><button type="button" class="link">Open Settings</button>`;
  const btn = banner.querySelector('button');
  if (btn) btn.addEventListener('click', () => ctx.navigate('settings'));
  return banner;
}

function createRoot() {
  const root = document.createElement('div');
  root.className = 'page-stack';
  root.dataset.page = 'records';
  return root;
}

function buildLoading(offline, ctx) {
  const root = createRoot();
  if (offline) root.appendChild(buildOfflineBanner(ctx));
  root.appendChild(UI.skeleton('table'));
  return root;
}

/* ------------------------------------------------------------------ */
/* Filter bar — the printed query strip                                */
/* ------------------------------------------------------------------ */

function facetOptionsHtml(items, selected, allLabel) {
  const seen = new Set();
  let html = `<option value="all"${selected === 'all' ? ' selected' : ''}>${UI.esc(allLabel)}</option>`;
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || !item.value || seen.has(item.value)) continue;
    seen.add(item.value);
    const label = `${item.value} (${UI.fmtInt(item.count)})`;
    html += `<option value="${UI.esc(item.value)}"${item.value === selected ? ' selected' : ''}>${UI.esc(label)}</option>`;
  }
  if (selected !== 'all' && !seen.has(selected)) {
    html += `<option value="${UI.esc(selected)}" selected>${UI.esc(selected)}</option>`;
  }
  return html;
}

function projectOptionsHtml(items, selected, fallbackLabel) {
  const seen = new Set();
  let html = `<option value="all"${selected === 'all' ? ' selected' : ''}>All projects</option>`;
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || !item.value || seen.has(item.value)) continue;
    seen.add(item.value);
    const label = item.label || item.value;
    html += `<option value="${UI.esc(item.value)}"${item.value === selected ? ' selected' : ''}>${UI.esc(`${label} (${UI.fmtInt(item.count)})`)}</option>`;
  }
  if (selected !== 'all' && !seen.has(selected)) {
    html += `<option value="${UI.esc(selected)}" selected>${UI.esc(fallbackLabel || selected)}</option>`;
  }
  return html;
}

function activeChipsHtml(state, sessionLabel, projectLabel) {
  const chips = [];
  const push = (key, focus, label, clearLabel) => {
    chips.push(`<button type="button" class="chip chip--button rc-filterchip" data-clear-filter="${UI.esc(key)}" data-rc-focus="${UI.esc(focus)}" aria-label="${UI.esc(`Clear ${clearLabel} filter`)}" title="${UI.esc(`Remove ${clearLabel} filter`)}"><span class="truncate">${UI.esc(label)}</span>${UI.icon('x', 12)}</button>`);
  };
  if (state.q) push('q', 'search', `Search: "${state.q}"`, 'search');
  if (state.range !== 'all') {
    const rangeOpt = RANGE_OPTIONS.find((o) => o.value === state.range);
    push('range', 'range', `Range: ${rangeOpt ? rangeOpt.label : state.range}`, 'range');
  }
  if (state.date) push('date', 'date', `Exact day: ${state.date}`, 'exact day');
  if (state.agent !== 'all') push('agent', 'agent', `Agent: ${state.agent}`, 'agent');
  if (state.project !== 'all') push('project', 'project', `Project: ${projectLabel || state.project}`, 'project');
  if (state.model !== 'all') push('model', 'model', `Model: ${state.model}`, 'model');
  if (state.finish !== 'all') push('finish', 'finish', `Finish: ${state.finish}`, 'finish');
  if (state.errorsOnly) push('errorsOnly', 'errors', 'Errors only', 'errors only');
  if (state.session) {
    chips.push(`<button type="button" class="chip chip--button rc-sessionchip rc-filterchip" data-clear-session data-rc-focus="session" aria-label="${UI.esc(`Clear session filter: ${sessionLabel}`)}" title="Remove session filter"><span class="rc-sessionchip__text truncate">Session: ${UI.esc(sessionLabel)}</span>${UI.icon('x', 12)}</button>`);
  }
  if (!chips.length) return '';
  return `<div class="rc-filters__active"><span class="rc-active__label">Active filters</span>${chips.join('')}</div>`;
}

function buildFiltersHtml(state, facets, records) {
  const rangeOpts = RANGE_OPTIONS.map((o) => `<option value="${o.value}"${state.range === o.value ? ' selected' : ''}>${UI.esc(o.label)}</option>`).join('');
  const sortOpts = SORT_OPTIONS.map((o) => `<option value="${o.value}"${state.sort === o.value ? ' selected' : ''}>${UI.esc(o.label)}</option>`).join('');
  const sizeOpts = PAGE_SIZES.map((n) => `<option value="${n}"${state.pageSize === n ? ' selected' : ''}>${n}</option>`).join('');
  const agentOpts = facetOptionsHtml(facets.agents, state.agent, 'All agents');
  const modelOpts = facetOptionsHtml(facets.models, state.model, 'All models');
  const finishOpts = facetOptionsHtml(facets.finishes, state.finish, 'All finishes');
  const selectedProject = state.project !== 'all'
    ? (records.find((r) => cleanText(r.projectId) === state.project && cleanText(r.project)) || {}).project || state.project
    : '';
  const projectOpts = projectOptionsHtml(facets.projects, state.project, selectedProject);
  const projectLabel = state.project !== 'all'
    ? ((facets.projects || []).find((p) => p.value === state.project) || {}).label || selectedProject || state.project
    : '';
  const sessionTitle = state.session
    ? (records.find((r) => cleanText(r.sessionId) === state.session && cleanText(r.sessionTitle)) || {}).sessionTitle || ''
    : '';
  const sessionLabel = cleanText(sessionTitle) || state.session;
  const dirTitle = state.dir === 'asc'
    ? 'Sort direction: ascending — click to sort descending'
    : 'Sort direction: descending — click to sort ascending';
  const dateClear = state.date
    ? `<button type="button" class="btn btn--ghost btn--icon btn--sm rc-dateclear" data-clear-date aria-label="Clear exact day" title="Clear exact day">${UI.icon('x', 14)}</button>`
    : '';
  const activeRow = activeChipsHtml(state, sessionLabel, projectLabel);

  return `
    <section class="rc-filters" aria-label="Record filters">
      <div class="rc-filters__row rc-filters__row--top">
        <div class="rc-field rc-field--search">
          <label class="rc-field__label" for="rc-search">Search</label>
          <div class="rc-search">
            <span class="rc-search__icon" aria-hidden="true">${UI.icon('search', 16)}</span>
            <input id="rc-search" type="search" class="input rc-search__input" name="q" value="${UI.esc(state.q)}" placeholder="Search id, session, project, agent, model, finish, tool…" aria-label="Search records" autocomplete="off" spellcheck="false" enterkeyhint="search">
          </div>
        </div>
        <div class="rc-field rc-field--range">
          <label class="rc-field__label" for="rc-range">Range</label>
          <select id="rc-range" class="select rc-select" data-rc-filter="range" data-rc-focus="range">${rangeOpts}</select>
        </div>
        <div class="rc-field rc-field--date">
          <label class="rc-field__label" for="rc-date">Exact day</label>
          <div class="rc-date">
            <input id="rc-date" type="date" class="input rc-date__input" value="${UI.esc(state.date)}" data-rc-filter="date" data-rc-focus="date" aria-label="Exact day">
            ${dateClear}
          </div>
        </div>
        <div class="rc-field rc-field--errors">
          <span class="rc-field__label">Status</span>
          <button type="button" class="chip chip--button rc-toggle" data-errors-toggle data-rc-focus="errors" aria-pressed="${state.errorsOnly ? 'true' : 'false'}" title="Show only responses that ended with an error">${UI.icon('alert', 14)}<span>Errors only</span></button>
        </div>
      </div>
      <div class="rc-filters__row rc-filters__row--facets">
        <div class="rc-field rc-field--agent">
          <label class="rc-field__label" for="rc-agent">Agent</label>
          <select id="rc-agent" class="select rc-select" data-rc-filter="agent" data-rc-focus="agent">${agentOpts}</select>
        </div>
        <div class="rc-field rc-field--project">
          <label class="rc-field__label" for="rc-project">Project</label>
          <select id="rc-project" class="select rc-select" data-rc-filter="project" data-rc-focus="project">${projectOpts}</select>
        </div>
        <div class="rc-field rc-field--model">
          <label class="rc-field__label" for="rc-model">Model</label>
          <select id="rc-model" class="select rc-select" data-rc-filter="model" data-rc-focus="model">${modelOpts}</select>
        </div>
        <div class="rc-field rc-field--finish">
          <label class="rc-field__label" for="rc-finish">Finish</label>
          <select id="rc-finish" class="select rc-select" data-rc-filter="finish" data-rc-focus="finish">${finishOpts}</select>
        </div>
        <div class="rc-field rc-field--sort">
          <label class="rc-field__label" for="rc-sort">Sort by</label>
          <select id="rc-sort" class="select rc-select" data-rc-filter="sort" data-rc-focus="sort">${sortOpts}</select>
        </div>
        <div class="rc-field rc-field--dir">
          <span class="rc-field__label">Direction</span>
          <button type="button" class="btn btn--icon rc-dir" data-dir-toggle data-rc-focus="dir" aria-label="Sort direction" title="${UI.esc(dirTitle)}">${UI.icon(state.dir === 'asc' ? 'arrowUp' : 'arrowDown', 16)}</button>
        </div>
        <div class="rc-field rc-field--size">
          <label class="rc-field__label" for="rc-size">Per page</label>
          <select id="rc-size" class="select rc-select" data-rc-filter="pageSize" data-rc-focus="pageSize">${sizeOpts}</select>
        </div>
        <div class="rc-field rc-field--reset">
          <button type="button" class="rc-reset" data-reset data-rc-focus="reset">Reset</button>
        </div>
      </div>
      ${activeRow}
    </section>`;
}

/* ------------------------------------------------------------------ */
/* Summary line, table, pager                                          */
/* ------------------------------------------------------------------ */

function buildSummaryHtml(state, data) {
  const total = Math.max(0, Math.trunc(numOrNull(data.total) ?? 0));
  const totals = isObject(data.filteredTotals) ? data.filteredTotals : {};
  const tokensObj = isObject(totals.tokens) ? totals.tokens : {};
  const tokensTotal = Math.max(0, numOrNull(tokensObj.total) ?? numOrNull(totals.total) ?? 0);
  const errors = Math.max(0, Math.trunc(numOrNull(totals.errors) ?? 0));
  const avgMs = numOrNull(totals.avgDurationMs);
  const verb = total === 1 ? 'matches' : 'match';
  const csv = buildExportHref('records', 'csv', state);
  const json = buildExportHref('records', 'json', state);
  const dailyCsv = buildExportHref('daily', 'csv', state);
  const sessionsCsv = buildExportHref('sessions', 'csv', state);
  return `
    <div class="rc-summary">
      <p class="rc-summary__line" aria-live="polite">
        <span class="rc-summary__count">${UI.esc(`${UI.fmtInt(total)} ${UI.pluralize(total, 'response')} ${verb}`)}</span>
        <span class="rc-summary__sep" aria-hidden="true">·</span>
        <span title="${UI.esc(`${UI.fmtTokensFull(tokensTotal)} tokens`)}">${UI.esc(UI.fmtTokens(tokensTotal))} tokens</span>
        <span class="rc-summary__sep" aria-hidden="true">·</span>
        <span>${UI.esc(`${UI.fmtInt(errors)} errors`)}</span>
        <span class="rc-summary__sep" aria-hidden="true">·</span>
        <span${avgMs !== null ? ` title="${UI.esc(`${UI.fmtTokensFull(avgMs)} ms average duration`)}"` : ''}>${UI.esc(`avg response ${UI.fmtMs(avgMs)}`)}</span>
      </p>
      <div class="rc-summary__actions" aria-label="Export records">
        <a class="btn btn--sm rc-exportghost" href="${UI.esc(csv)}" download title="Export matching responses as CSV">${UI.icon('download', 14)}<span>Export CSV</span></a>
        <a class="btn btn--sm rc-exportghost" href="${UI.esc(json)}" download title="Export matching responses as JSON">${UI.icon('export', 14)}<span>Export JSON</span></a>
        <a class="btn btn--sm rc-exportghost" href="${UI.esc(dailyCsv)}" download title="Daily totals as CSV for the selected range">Daily CSV</a>
        <a class="btn btn--sm rc-exportghost" href="${UI.esc(sessionsCsv)}" download title="Session totals as CSV for the selected range">Sessions CSV</a>
      </div>
    </div>`;
}

function buildRowHtml(rec, maxTotal) {
  const r = isObject(rec) ? rec : {};
  const id = cleanText(r.id);
  const sid = cleanText(r.sessionId);
  const title = cleanText(r.sessionTitle) || 'Untitled session';
  const isSub = r.isSubagent === true;
  const agent = cleanText(r.agent) || 'unknown';
  const sessionAgent = cleanText(r.sessionAgent);
  const agentTitle = sessionAgent && sessionAgent !== agent ? `Session agent: ${sessionAgent}` : `Agent: ${agent}`;
  const model = cleanText(r.model) || 'unknown';
  const provider = cleanText(r.provider);
  const variant = cleanText(r.variant);
  const modelTitle = provider && provider !== 'unknown' ? `${model} · ${provider}` : model;
  const t = isObject(r.tokens) ? r.tokens : {};
  const outTokens = num0(t.output);
  const reasoningTokens = num0(t.reasoning);
  const out = outTokens + reasoningTokens;
  const tokensTotal = tokenTotalOf(r);
  const share = maxTotal > 0 ? Math.min(100, Math.max(0, (tokensTotal / maxTotal) * 100)) : 0;
  const meterTitle = maxTotal > 0
    ? `${UI.fmtPct(share, 0)} of the largest response on this page (${UI.fmtTokensFull(maxTotal)} tokens)`
    : 'No tokens recorded';
  const outputTitle = `Output ${UI.fmtTokensFull(outTokens)} tokens · Reasoning ${UI.fmtTokensFull(reasoningTokens)} tokens`;
  const dur = numOrNull(r.durationMs);
  const ttft = numOrNull(r.ttftMs);
  const durTitle = dur !== null && dur >= 0 ? `${UI.fmtTokensFull(dur)} ms` : '';
  const ttftTitle = ttft !== null && ttft >= 0 ? `${UI.fmtTokensFull(ttft)} ms` : '';
  const iso = isoAttr(r.createdAt);
  const time = UI.fmtDateTime(r.createdAt);

  const tools = Array.isArray(r.tools) ? r.tools.filter(isObject) : [];
  let toolsHtml = '<span class="u-muted">—</span>';
  if (tools.length) {
    const chips = tools.slice(0, 3).map(toolChipHtml).join('');
    const rest = tools.slice(3);
    const more = rest.length
      ? `<span class="chip rc-toolchip rc-toolchip--more" title="${UI.esc(rest.map((x) => cleanText(x.name) || 'unknown').join(', '))}">+${UI.fmtInt(rest.length)}</span>`
      : '';
    toolsHtml = `<div class="rc-tools">${chips}${more}</div>`;
  }

  const sessionInner = `<span class="rc-sessionrow"><span class="rc-sessiontitle truncate" title="${UI.esc(title)}">${UI.esc(title)}</span>${isSub ? '<span class="badge badge--clay rc-sub" title="Subagent session">Sub</span>' : ''}</span><span class="rc-sessionid mono truncate" title="${UI.esc(sid)}">${UI.esc(sid || '—')}</span>`;
  const sessionCell = sid
    ? `<button type="button" class="rc-sessionlink" data-session-link="${UI.esc(sid)}" aria-label="${UI.esc(`Open session ${title}`)}" title="Open session in Sessions">${sessionInner}</button>`
    : `<div class="rc-sessionlink rc-sessionlink--static">${sessionInner}</div>`;

  const rowClass = `rc-row${r.hasError ? ' rc-row--error' : ''}${tokensTotal === 0 ? ' rc-row--zero' : ''}`;
  const aria = `Open response details: ${title}, ${time}, ${model}`;

  return `
    <tr class="${rowClass}" data-record-id="${UI.esc(id)}">
      <td class="rc-td-time"><button type="button" class="rc-rowopen" aria-haspopup="dialog" aria-label="${UI.esc(aria)}"${iso ? ` title="${UI.esc(iso)}"` : ''}><span class="rc-time">${UI.esc(time)}</span></button></td>
      <td class="rc-td-session">${sessionCell}</td>
      <td class="rc-td-agent"><span class="rc-agent" title="${UI.esc(agentTitle)}">${UI.esc(agent)}</span></td>
      <td class="rc-td-model"><div class="rc-model"><span class="mono rc-modelid" title="${UI.esc(modelTitle)}">${UI.esc(model)}</span>${variant && variant !== 'default' ? `<span class="badge badge--neutral rc-variant" title="Model variant">${UI.esc(variant)}</span>` : ''}</div></td>
      <td class="num rc-td-tokens"><div class="rc-tokens"><span class="rc-tokennum" title="${UI.esc(`${UI.fmtTokensFull(tokensTotal)} tokens`)}">${UI.esc(UI.fmtTokens(tokensTotal))}</span><span class="meter rc-meter" role="img" aria-label="${UI.esc(meterTitle)}" title="${UI.esc(meterTitle)}"><span class="meter__fill" style="width:${share.toFixed(2)}%"></span></span>${bucketBarHtml(r.tokens, tokensTotal)}</div></td>
      <td class="num rc-td-output"><span title="${UI.esc(outputTitle)}">${UI.esc(UI.fmtTokens(out))}</span></td>
      <td class="num rc-td-duration"><span${durTitle ? ` title="${UI.esc(durTitle)}"` : ''}>${UI.esc(UI.fmtMs(r.durationMs))}</span></td>
      <td class="num rc-td-ttft"><span${ttftTitle ? ` title="${UI.esc(ttftTitle)}"` : ''}>${UI.esc(UI.fmtMs(r.ttftMs))}</span></td>
      <td class="rc-td-tools">${toolsHtml}</td>
      <td class="rc-td-finish"><div class="rc-finishcell">${finishBadgeHtml(r.finish, r.hasError === true)}${errorBadgesHtml(r)}</div></td>
    </tr>`;
}

function buildTableHtml(records, maxTotal) {
  const rows = records.map((r) => buildRowHtml(r, maxTotal)).join('');
  return `
    <div class="rc-tableframe">
      <div class="table-wrap" role="region" aria-label="Records table" tabindex="0">
        <table class="table rc-table">
          <caption class="sr-only">Assistant responses matching the current filters</caption>
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Session</th>
              <th scope="col">Agent</th>
              <th scope="col">Model</th>
              <th scope="col" class="num">Tokens</th>
              <th scope="col" class="num">Output</th>
              <th scope="col" class="num">Duration</th>
              <th scope="col" class="num">TTFT</th>
              <th scope="col">Tools</th>
              <th scope="col">Finish</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>`;
}

function wireScrollFrame(frame, wrap, prefix) {
  if (!frame || !wrap) return () => {};
  let raf = 0;
  const update = () => {
    raf = 0;
    const maxScroll = Math.max(0, wrap.scrollWidth - wrap.clientWidth);
    const scrollable = maxScroll > 1;
    frame.classList.toggle('is-scrollable', scrollable);
    frame.classList.toggle('is-at-start', !scrollable || wrap.scrollLeft <= 1);
    frame.classList.toggle('is-at-end', !scrollable || wrap.scrollLeft >= maxScroll - 1);
    frame.style.setProperty(`--${prefix}-edge-r`, `${Math.max(0, wrap.offsetWidth - wrap.clientWidth)}px`);
    frame.style.setProperty(`--${prefix}-edge-b`, `${Math.max(0, wrap.offsetHeight - wrap.clientHeight)}px`);
  };
  const schedule = () => {
    if (raf) return;
    raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(update) : 0;
    if (!raf) update();
  };
  wrap.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  update();
  schedule();
  return () => {
    if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
    raf = 0;
    wrap.removeEventListener('scroll', schedule);
    window.removeEventListener('resize', schedule);
  };
}

function pageItems(page, totalPages) {
  if (totalPages <= 1) return [1];
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const wanted = new Set([1, totalPages, page - 1, page, page + 1]);
  const nums = [...wanted].filter((n) => n >= 1 && n <= totalPages).sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < nums.length; i += 1) {
    if (i > 0 && nums[i] - nums[i - 1] > 1) out.push('ellipsis');
    out.push(nums[i]);
  }
  return out;
}

function buildPagerHtml(page, totalPages, pageSize, total) {
  const t = Math.max(0, Math.trunc(total || 0));
  if (t === 0) {
    return '<nav class="rc-pager" aria-label="Records pagination"><p class="rc-pager__info">0 responses</p></nav>';
  }
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(t, from + pageSize - 1);
  const info = `Showing ${UI.fmtInt(from)}–${UI.fmtInt(to)} of ${UI.fmtInt(t)}`;
  const nums = pageItems(page, totalPages).map((item) => {
    if (item === 'ellipsis') return '<span class="rc-pagegap" aria-hidden="true">…</span>';
    if (item === page) {
      return `<button type="button" class="btn btn--sm rc-pagenum" data-page-target="${item}" aria-current="page" aria-label="Page ${item}, current page">${item}</button>`;
    }
    return `<button type="button" class="btn btn--sm rc-pagenum" data-page-target="${item}" aria-label="Go to page ${item}">${item}</button>`;
  }).join('');
  return `
    <nav class="rc-pager" aria-label="Records pagination">
      <p class="rc-pager__info">${UI.esc(info)}</p>
      <div class="rc-pager__nav">
        <button type="button" class="btn btn--sm rc-pageprev" data-page-target="${page - 1}"${page <= 1 ? ' disabled' : ''} aria-label="Previous page">${UI.icon('chevronLeft', 14)}<span>Prev</span></button>
        <div class="rc-pager__nums">${nums}</div>
        <button type="button" class="btn btn--sm rc-pagenext" data-page-target="${page + 1}"${page >= totalPages ? ' disabled' : ''} aria-label="Next page"><span>Next</span>${UI.icon('chevronRight', 14)}</button>
      </div>
    </nav>`;
}

/* ------------------------------------------------------------------ */
/* Record drawer                                                       */
/* ------------------------------------------------------------------ */

function kvHtml(label, value, title = '', valueClass = '') {
  const t = title ? ` title="${UI.esc(title)}"` : '';
  const c = valueClass ? ` ${valueClass}` : '';
  return `<div class="rc-kv__row"><dt class="rc-kv__k">${UI.esc(label)}</dt><dd class="rc-kv__v${c}"${t}>${UI.esc(value)}</dd></div>`;
}

function buildRecordDrawer(record, ctx) {
  const r = isObject(record) ? record : {};
  const wrap = document.createElement('div');
  wrap.className = 'rc-drawer';
  const rid = cleanText(r.id);
  const sid = cleanText(r.sessionId);
  const sessionTitle = cleanText(r.sessionTitle) || 'Untitled session';
  const isSub = r.isSubagent === true;
  const tokens = isObject(r.tokens) ? r.tokens : {};
  const total = tokenTotalOf(r);
  const b = (k) => num0(tokens[k]);
  const createdAt = numOrNull(r.createdAt);
  const completedAt = numOrNull(r.completedAt);
  const ttft = numOrNull(r.ttftMs);
  const firstAt = createdAt !== null && ttft !== null ? createdAt + ttft : null;
  const dayKey = createdAt !== null ? UI.isoDate(createdAt) : '';
  const dur = numOrNull(r.durationMs);
  const project = cleanText(r.project);
  const projectPath = cleanText(r.path);
  const hasStatus = r.hasError === true && r.errorStatus !== null && r.errorStatus !== undefined && r.errorStatus !== '';

  const tokenRows = [
    ['Input', b('input')],
    ['Output', b('output')],
    ['Reasoning', b('reasoning')],
    ['Cache read', b('cacheRead')],
    ['Cache write', b('cacheWrite')]
  ];
  const tokBody = tokenRows.map(([label, val]) => `<tr><th scope="row">${UI.esc(label)}</th><td class="num">${UI.esc(UI.fmtTokensFull(val))}</td><td class="num">${UI.esc(UI.fmtTokens(val))}</td></tr>`).join('');
  const tokTable = `<table class="rc-tok-table"><thead><tr><th scope="col">Bucket</th><th scope="col" class="num">Exact tokens</th><th scope="col" class="num">Compact</th></tr></thead><tbody>${tokBody}<tr class="rc-tok-table__total"><th scope="row">Total</th><td class="num">${UI.esc(UI.fmtTokensFull(total))}</td><td class="num">${UI.esc(UI.fmtTokens(total))}</td></tr></tbody></table>`;

  const tools = Array.isArray(r.tools) ? r.tools.filter(isObject) : [];
  const toolsHtml = tools.length
    ? `<ul class="rc-drawer__tools">${tools.map((tool) => {
      const name = cleanText(tool.name) || 'unknown';
      const status = cleanText(tool.status) || 'unknown';
      const category = cleanText(tool.category) || 'other';
      const skill = cleanText(tool.skill);
      const skillChip = skill ? `<span class="chip rc-toolchip rc-toolchip--skill" title="${UI.esc(`Skill: ${skill}`)}">${UI.esc(skill)}</span>` : '';
      return `<li class="rc-toolrow"><span class="rc-toolrow__main"><span class="${dotClassForStatus(status)}" aria-hidden="true"></span><span class="rc-toolrow__name mono">${UI.esc(name)}</span>${skillChip}</span><span class="rc-toolrow__meta">${UI.esc(category)} · ${UI.esc(status)}</span></li>`;
    }).join('')}</ul>`
    : '<p class="rc-drawer__empty u-small u-muted">No tool calls in this response.</p>';

  const finish = finishBadgeHtml(r.finish, r.hasError === true);
  const errTypeBadge = r.hasError === true
    ? `<span class="badge badge--danger rc-errbadge" title="${UI.esc(`Error type: ${cleanText(r.errorType) || 'error'}`)}">${UI.icon('alert', 11)}<span>${UI.esc(cleanText(r.errorType) || 'error')}</span></span>`
    : '';
  const timingKv = [
    kvHtml('Created', UI.fmtDateTime(createdAt), isoAttr(createdAt)),
    kvHtml('Completed', UI.fmtDateTime(completedAt), isoAttr(completedAt)),
    kvHtml('First token', UI.fmtDateTime(firstAt), firstAt !== null ? `${isoAttr(firstAt)} (created + TTFT)` : ''),
    kvHtml('Duration', UI.fmtMs(r.durationMs), dur !== null && dur >= 0 ? `${UI.fmtTokensFull(dur)} ms` : ''),
    kvHtml('Time to first token', UI.fmtMs(r.ttftMs), ttft !== null && ttft >= 0 ? `${UI.fmtTokensFull(ttft)} ms` : ''),
    kvHtml('Output speed', fmtTps(r.outputTps))
  ].join('');
  const modelKv = [
    kvHtml('Model', cleanText(r.model) || 'unknown', '', 'mono'),
    kvHtml('Provider', cleanText(r.provider) || 'unknown'),
    kvHtml('Variant', cleanText(r.variant) || 'default'),
    kvHtml('Agent', cleanText(r.agent) || 'unknown'),
    kvHtml('Session agent', cleanText(r.sessionAgent) || '—')
  ].join('');

  const pathLine = projectPath ? ` · <span class="mono rc-sessionbox__path">${UI.esc(projectPath)}</span>` : '';
  wrap.innerHTML = `
    <section class="rc-drawer__section" aria-label="Identifiers">
      <h3 class="eyebrow rc-drawer__h">Identifiers</h3>
      <div class="rc-ids">
        <div class="rc-idrow"><span class="rc-idrow__label">Record</span><code class="rc-idrow__value mono" title="${UI.esc(rid)}">${UI.esc(rid)}</code><button type="button" class="btn btn--ghost btn--icon btn--sm rc-copy" data-copy="${UI.esc(rid)}" aria-label="Copy record ID" title="Copy record ID">${UI.icon('copy', 13)}</button></div>
        <div class="rc-idrow"><span class="rc-idrow__label">Session</span><code class="rc-idrow__value mono" title="${UI.esc(sid)}">${UI.esc(sid)}</code><button type="button" class="btn btn--ghost btn--icon btn--sm rc-copy" data-copy="${UI.esc(sid)}" aria-label="Copy session ID" title="Copy session ID">${UI.icon('copy', 13)}</button></div>
      </div>
    </section>
    <section class="rc-drawer__section" aria-label="Session">
      <h3 class="eyebrow rc-drawer__h">Session</h3>
      <div class="rc-sessionbox">
        <div class="rc-sessionbox__top"><span class="rc-sessionbox__title">${UI.esc(sessionTitle)}</span>${isSub ? '<span class="badge badge--clay rc-sub" title="Subagent session">Sub</span>' : ''}</div>
        <p class="rc-sessionbox__meta">${UI.esc(project || 'Unknown project')}${pathLine}</p>
        ${sid ? `<button type="button" class="btn btn--sm rc-drawer__open" data-rc-action="open-session">${UI.icon('arrowUpRight', 14)}<span>Open session</span></button>` : ''}
      </div>
    </section>
    <section class="rc-drawer__section" aria-label="Tokens">
      <h3 class="eyebrow rc-drawer__h">Tokens</h3>
      ${bucketBarHtml(r.tokens, total)}
      ${tokTable}
    </section>
    <section class="rc-drawer__section" aria-label="Timing">
      <h3 class="eyebrow rc-drawer__h">Timing</h3>
      <dl class="rc-kv">${timingKv}</dl>
    </section>
    <section class="rc-drawer__section" aria-label="Model and agent">
      <h3 class="eyebrow rc-drawer__h">Model &amp; agent</h3>
      <dl class="rc-kv">${modelKv}</dl>
    </section>
    <section class="rc-drawer__section" aria-label="Outcome">
      <h3 class="eyebrow rc-drawer__h">Outcome</h3>
      <dl class="rc-kv">
        <div class="rc-kv__row"><dt class="rc-kv__k">Finish</dt><dd class="rc-kv__v">${finish}</dd></div>
        ${errTypeBadge ? `<div class="rc-kv__row"><dt class="rc-kv__k">Error type</dt><dd class="rc-kv__v">${errTypeBadge}</dd></div>` : ''}
        ${hasStatus ? kvHtml('Error status', String(r.errorStatus), 'Status reported with the provider error', 'mono') : ''}
        ${kvHtml('Recorded cost', UI.fmtCost(r.cost))}
      </dl>
    </section>
    <section class="rc-drawer__section" aria-label="Tools">
      <h3 class="eyebrow rc-drawer__h">Tools <span class="rc-drawer__count">${UI.esc(UI.fmtInt(tools.length))}</span></h3>
      ${toolsHtml}
    </section>
    <div class="rc-drawer__actions">
      ${sid ? `<button type="button" class="btn btn--sm" data-rc-action="records-session">${UI.icon('list', 14)}<span>Records for this session</span></button>` : ''}
      ${dayKey ? `<button type="button" class="btn btn--sm" data-rc-action="records-day">${UI.icon('calendar', 14)}<span>Records for this day</span></button>` : ''}
      ${dayKey ? `<a class="btn btn--ghost btn--sm rc-drawer__export" href="/api/export?type=records&amp;date=${encodeURIComponent(dayKey)}&amp;format=csv" download>Export this day CSV</a>` : ''}
    </div>
    <p class="rc-drawer__note u-small u-muted">This ledger stores counts and metadata only — never prompt text, reasoning, or tool output.</p>`;

  wrap.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-rc-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-rc-action');
    if (action === 'open-session') {
      ctx.closeDrawer();
      if (sid) ctx.navigate('sessions', { session: sid });
    } else if (action === 'records-session') {
      ctx.closeDrawer();
      if (sid) ctx.updateParams({ session: sid, record: null });
    } else if (action === 'records-day') {
      ctx.closeDrawer();
      if (dayKey) ctx.updateParams({ date: dayKey, record: null });
    }
  });
  return wrap;
}

function openRecordDrawer(record, ctx, state) {
  if (!isObject(record)) return;
  const id = cleanText(record.id);
  if (!id) return;
  syncRecordParam(state, id);
  ctx.openDrawer({
    kicker: 'Response',
    title: 'Response detail',
    subtitle: UI.fmtDateTime(record.createdAt),
    width: 480,
    content: buildRecordDrawer(record, ctx),
    onClose: () => clearRecordParamIf(id)
  });
}

/* ------------------------------------------------------------------ */
/* Focus restore                                                       */
/* ------------------------------------------------------------------ */

function restoreFocus(root) {
  if (refocusSearch) {
    refocusSearch = false;
    const caret = refocusCaret;
    refocusCaret = null;
    refocusSelector = null;
    const input = root.querySelector('.rc-search__input');
    if (input) {
      try { input.focus({ preventScroll: true }); } catch { try { input.focus(); } catch { /* ignore */ } }
      const len = input.value.length;
      if (caret) {
        const s = Math.min(Math.max(0, Number(caret[0]) || 0), len);
        const e = Math.min(Math.max(s, Number(caret[1]) || s), len);
        try { input.setSelectionRange(s, e); } catch { /* ignore */ }
      }
    }
    return;
  }
  if (refocusSelector) {
    const sel = refocusSelector;
    refocusSelector = null;
    const el = root.querySelector(sel);
    if (el && typeof el.focus === 'function') {
      try { el.focus({ preventScroll: true }); } catch { try { el.focus(); } catch { /* ignore */ } }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Page render                                                         */
/* ------------------------------------------------------------------ */

export async function render(container, ctx) {
  const state = normalizeState(ctx.params || {});
  const offline = readOffline(ctx);
  let searchTimer = null;
  if (typeof ctx.onCleanup === 'function') {
    ctx.onCleanup(() => {
      if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
    });
  }

  container.replaceChildren(buildLoading(offline, ctx));

  let data = null;
  let autoRecord = null;
  try {
    data = await ctx.api(`/api/records?${buildApiQuery(state)}`, { signal: ctx.signal });
    if (!ctx.isCurrent()) return;
    if (!isObject(data)) data = {};
    const records = Array.isArray(data.records) ? data.records.filter(isObject) : [];
    if (state.record) {
      autoRecord = records.find((r) => cleanText(r.id) === state.record) || null;
      if (!autoRecord) {
        try {
          const usp = new URLSearchParams();
          usp.set('q', state.record);
          usp.set('page', '1');
          usp.set('pageSize', '10');
          usp.set('sort', 'createdAt');
          usp.set('dir', 'desc');
          const found = await ctx.api(`/api/records?${usp.toString()}`, { signal: ctx.signal });
          if (!ctx.isCurrent()) return;
          const list = Array.isArray(found && found.records) ? found.records : [];
          autoRecord = list.find((r) => isObject(r) && cleanText(r.id) === state.record) || null;
        } catch (err) {
          if (isAbortError(err) || !ctx.isCurrent()) return;
          autoRecord = null;
        }
      }
    }
  } catch (err) {
    if (isAbortError(err) || !ctx.isCurrent()) {
      if (!ctx.isCurrent()) { refocusSearch = false; refocusCaret = null; refocusSelector = null; }
      return;
    }
    const root = createRoot();
    if (offline) root.appendChild(buildOfflineBanner(ctx));
    root.appendChild(UI.errorState(err, () => ctx.refresh()));
    container.replaceChildren(root);
    return;
  }

  const records = Array.isArray(data.records) ? data.records.filter(isObject) : [];
  const facets = normalizeFacets(data.facets);
  const total = Math.max(0, Math.trunc(numOrNull(data.total) ?? records.length));
  const pageSize = numOrNull(data.pageSize) !== null && numOrNull(data.pageSize) > 0 ? Math.trunc(numOrNull(data.pageSize)) : state.pageSize;
  const totalPages = Math.max(1, Math.trunc(numOrNull(data.totalPages) ?? Math.max(1, Math.ceil(total / pageSize))));
  const page = Math.min(totalPages, Math.max(1, Math.trunc(numOrNull(data.page) ?? state.page)));
  const maxTotal = records.reduce((m, r) => Math.max(m, tokenTotalOf(r)), 0);
  const recordMap = new Map();
  for (const r of records) {
    const id = cleanText(r.id);
    if (id) recordMap.set(id, r);
  }

  /* Compute the next canonical URL params and call core's updateParams. */
  function updateFilters(patch) {
    const next = normalizeState({ ...state, ...(isObject(patch) ? patch : {}) });
    const filterChanged = FILTER_KEYS.some((k) => next[k] !== state[k]);
    if (filterChanged) next.page = 1;
    const nextMap = stateToUrlMap(next, '');
    const currentMap = isRecordsLocation() ? currentHashParams() : {};
    if (sortedQuery(currentMap) === sortedQuery(nextMap)) return false;
    const urlPatch = {};
    for (const k of KNOWN_KEYS) urlPatch[k] = Object.prototype.hasOwnProperty.call(nextMap, k) ? nextMap[k] : null;
    for (const k of Object.keys(ctx.params || {})) {
      if (!KNOWN_KEYS.includes(k)) urlPatch[k] = null;
    }
    ctx.updateParams(urlPatch, { replace: true });
    return true;
  }

  function applyFilters(patch, focusKey = '', caret = null) {
    if (focusKey === 'search') {
      refocusSearch = true;
      refocusCaret = caret || null;
      refocusSelector = null;
    } else if (focusKey) {
      refocusSearch = false;
      refocusCaret = null;
      refocusSelector = `[data-rc-focus="${focusKey}"]`;
    } else {
      refocusSearch = false;
      refocusCaret = null;
      refocusSelector = null;
    }
    const changed = updateFilters(patch);
    if (!changed) {
      refocusSearch = false;
      refocusCaret = null;
      refocusSelector = null;
    }
    return changed;
  }

  function resetAllFilters() {
    if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
    applyFilters({
      range: 'all', date: '', q: '', agent: 'all', project: 'all', model: 'all', finish: 'all',
      errorsOnly: false, session: '', sort: 'createdAt', dir: 'desc', page: 1, pageSize: 50
    }, 'reset');
  }

  const root = createRoot();
  if (offline) root.appendChild(buildOfflineBanner(ctx));
  root.insertAdjacentHTML('beforeend', buildFiltersHtml(state, facets, records) + buildSummaryHtml(state, data));

  if (total === 0) {
    const filtered = hasActiveFilters(state);
    root.appendChild(filtered
      ? UI.emptyState({
        icon: 'filter',
        title: 'No responses match these filters',
        message: 'Clear a filter or widen the range to see more responses.',
        actionLabel: 'Reset filters',
        onAction: () => { resetAllFilters(); }
      })
      : UI.emptyState({
        icon: 'records',
        title: 'No responses recorded yet',
        message: 'Once LarpCode records assistant responses, they will appear here after the next sync.',
        actionLabel: 'Sync now',
        onAction: () => { ctx.refresh({ sync: true }); }
      }));
  } else {
    const results = document.createElement('div');
    results.className = 'rc-results';
    results.innerHTML = buildTableHtml(records, maxTotal) + buildPagerHtml(page, totalPages, pageSize, total);
    root.appendChild(results);
  }

  function wirePage() {
    const searchInput = root.querySelector('.rc-search__input');
    const mergeLiveSearch = (patch) => {
      if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
      const next = { ...patch };
      if (!Object.prototype.hasOwnProperty.call(next, 'q') && searchInput) {
        const liveQ = searchInput.value.trim();
        if (liveQ !== state.q) next.q = liveQ;
      }
      return next;
    };
    const filterChange = (patch, focusKey) => {
      applyFilters(mergeLiveSearch(patch), focusKey || '');
    };
    if (searchInput) {
      const commitSearch = () => {
        if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
        const nextQ = searchInput.value.trim();
        if (nextQ === state.q) return;
        const start = searchInput.selectionStart;
        const end = searchInput.selectionEnd;
        const caret = [typeof start === 'number' ? start : nextQ.length, typeof end === 'number' ? end : nextQ.length];
        applyFilters({ q: nextQ }, 'search', caret);
      };
      searchInput.addEventListener('input', () => {
        if (searchTimer) clearTimeout(searchTimer);
        searchTimer = setTimeout(() => { searchTimer = null; commitSearch(); }, 300);
      });
      searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); commitSearch(); }
      });
    }

    for (const sel of root.querySelectorAll('select[data-rc-filter]')) {
      sel.addEventListener('change', () => {
        const key = sel.getAttribute('data-rc-filter');
        if (key === 'range') filterChange({ range: sel.value, date: '' }, 'range');
        else if (key === 'pageSize') filterChange({ pageSize: Number(sel.value) }, 'pageSize');
        else filterChange({ [key]: sel.value }, key);
      });
    }

    const dateInput = root.querySelector('.rc-date__input');
    if (dateInput) dateInput.addEventListener('change', () => filterChange({ date: dateInput.value }, 'date'));
    const dateClear = root.querySelector('[data-clear-date]');
    if (dateClear) dateClear.addEventListener('click', () => filterChange({ date: '' }, 'date'));
    const errorsToggle = root.querySelector('[data-errors-toggle]');
    if (errorsToggle) errorsToggle.addEventListener('click', () => filterChange({ errorsOnly: state.errorsOnly !== true }, 'errors'));
    const dirToggle = root.querySelector('[data-dir-toggle]');
    if (dirToggle) dirToggle.addEventListener('click', () => filterChange({ dir: state.dir === 'asc' ? 'desc' : 'asc' }, 'dir'));
    const resetBtn = root.querySelector('[data-reset]');
    if (resetBtn) resetBtn.addEventListener('click', resetAllFilters);
    const sessionChip = root.querySelector('[data-clear-session]');
    if (sessionChip) sessionChip.addEventListener('click', () => filterChange({ session: '' }, 'search'));
    for (const chip of root.querySelectorAll('[data-clear-filter]')) {
      chip.addEventListener('click', () => {
        const key = chip.getAttribute('data-clear-filter');
        if (key === 'q') filterChange({ q: '' }, 'search');
        else if (key === 'range') filterChange({ range: 'all' }, 'range');
        else if (key === 'date') filterChange({ date: '' }, 'date');
        else if (key === 'errorsOnly') filterChange({ errorsOnly: false }, 'errors');
        else if (key) filterChange({ [key]: 'all' }, key);
      });
    }

    const tbody = root.querySelector('.rc-table tbody');
    if (tbody) {
      tbody.addEventListener('click', (e) => {
        const sessionBtn = e.target.closest('[data-session-link]');
        if (sessionBtn) {
          e.stopPropagation();
          const sid = sessionBtn.getAttribute('data-session-link') || '';
          if (sid) ctx.navigate('sessions', { session: sid });
          return;
        }
        const row = e.target.closest('tr[data-record-id]');
        if (!row) return;
        const rec = recordMap.get(row.getAttribute('data-record-id'));
        if (rec) openRecordDrawer(rec, ctx, state);
      });
    }

    const frame = root.querySelector('.rc-tableframe');
    if (frame) {
      const cleanupEdges = wireScrollFrame(frame, frame.querySelector('.table-wrap'), 'rc');
      if (typeof ctx.onCleanup === 'function') ctx.onCleanup(cleanupEdges);
    }

    const pager = root.querySelector('.rc-pager');
    if (pager) {
      pager.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-page-target]');
        if (!btn || btn.disabled) return;
        const target = Number(btn.getAttribute('data-page-target'));
        if (!Number.isInteger(target) || target < 1) return;
        filterChange({ page: target }, '');
      });
    }
  }

  container.replaceChildren(root);
  wirePage();
  restoreFocus(root);

  if (autoRecord) {
    openRecordDrawer(autoRecord, ctx, state);
  } else if (state.record) {
    clearRecordParamIf(state.record);
  }
}
